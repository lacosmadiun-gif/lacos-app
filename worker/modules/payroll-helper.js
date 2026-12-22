/**
 * payroll-helper.js
 *
 * Perhitungan murni untuk payroll — periode, hari kerja, parameter, proporsi.
 * Dipisah dari handler supaya logikanya bisa diuji tanpa DB dan tidak
 * terduplikasi antara `calculate` (preview) dan `finalize` (posting).
 *
 * Semua tanggal diperlakukan sebagai string 'YYYY-MM-DD' waktu lokal (WIB).
 * Sengaja TIDAK lewat `new Date()` untuk aritmetika hari: mesin Worker berjalan
 * di UTC, dan `new Date('2026-08-01').getDay()` menggeser tanggal satu hari
 * untuk zona UTC+7 — cukup untuk salah hitung hari kerja di awal/akhir bulan.
 */

import { isIsoDate, todayWib } from './hr-common.js';

const MS_PER_DAY = 86400000;
/** Periode payroll terpanjang yang diterima — mencegah run setahun penuh tak sengaja */
export const MAX_PERIOD_DAYS = 62;

/** 'YYYY-MM-DD' → epoch ms pada tengah hari UTC (aman dari pergeseran zona) */
function dayToMs(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

function msToDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Hari dalam minggu untuk 'YYYY-MM-DD' — 0=Minggu … 6=Sabtu */
export function dayOfWeek(iso) {
  return new Date(dayToMs(iso)).getUTCDay();
}

/** Daftar tanggal 'YYYY-MM-DD' dari `from` s/d `to` (inklusif) */
export function eachDay(from, to) {
  const out = [];
  const end = dayToMs(to);
  for (let ms = dayToMs(from); ms <= end; ms += MS_PER_DAY) out.push(msToDay(ms));
  return out;
}

export function daysBetweenInclusive(from, to) {
  return Math.round((dayToMs(to) - dayToMs(from)) / MS_PER_DAY) + 1;
}

/**
 * Apakah hari-dalam-minggu termasuk hari kerja rutin.
 * N hari kerja per minggu = N hari pertama mulai Senin:
 *   7 → setiap hari, 6 → Senin–Sabtu, 5 → Senin–Jumat, 4 → Senin–Kamis, dst.
 * Dulu nilai 1–4 lolos validasi tapi diperlakukan sama dengan 5.
 */
export function isRoutineWorkday(dow, workdaysPerWeek = 6) {
  const n = Math.min(7, Math.max(1, Math.round(Number(workdaysPerWeek) || 6)));
  const index = dow === 0 ? 6 : dow - 1; // Senin=0 … Minggu=6
  return index < n;
}

/** Jumlah hari kerja rutin dalam rentang (tanpa kalender perusahaan) */
export function countWorkdays(from, to, workdaysPerWeek = 6) {
  return eachDay(from, to).filter(d => isRoutineWorkday(dayOfWeek(d), workdaysPerWeek)).length;
}

/**
 * Tentukan rentang periode payroll.
 *
 * Menerima {month, year} (bulanan: periode bulan itu menurut tanggal tutup) maupun
 * {pay_cycle, period_start, period_end}. Bulan default dihitung dalam WIB.
 *
 * Bulanan dengan tanggal tutup (`cutoffDay`): periode = tanggal tutup+1 bulan lalu s/d tanggal tutup
 * bulan itu (monthlyPeriod). Bulan kalender dari klien lama diubah ke periode bulan itu; periode
 * bertanggal tutup lain tetap diterima (payroll tersimpan sebelum tanggal tutup diubah).
 *
 * `custom: true` (pemilik 22 Des 2026): tanggal dari–sampai bulanan bebas, mis. gaji Desember
 * 26 Nov–23 Des. Gajinya tetap SEBULAN penuh, jadi pemanggil wajib menolak payroll bulanan kedua di
 * bulan gaji yang sama (cekSatuPerBulan di payroll-handler.js).
 */
export function resolvePeriod(body = {}, cutoffDay = null) {
  const cycle = body.pay_cycle === 'weekly' ? 'weekly' : 'monthly';

  if (body.period_start || body.period_end) {
    const start = String(body.period_start || '').slice(0, 10);
    const end   = String(body.period_end || '').slice(0, 10);
    if (!isIsoDate(start) || !isIsoDate(end)) {
      throw new Error('Tanggal periode tidak valid (format YYYY-MM-DD)');
    }
    if (dayToMs(end) < dayToMs(start)) {
      throw new Error('period_end tidak boleh sebelum period_start');
    }
    if (daysBetweenInclusive(start, end) > MAX_PERIOD_DAYS) {
      throw new Error(`Periode payroll maksimal ${MAX_PERIOD_DAYS} hari`);
    }
    // Gaji bulanan = angka BULANAN di profil, jadi periodenya wajib satu bulan penuh.
    // Dulu rentang apa pun diterima: 1–10 Okt membayar gaji sebulan, 11–31 Okt sebulan lagi.
    if (cycle === 'monthly' && body.custom !== true) {
      const own = monthlyPeriod(end, cutoffDay);
      if (start === own.from && end === own.to) return { pay_cycle: cycle, period_start: start, period_end: end };
      if (start === monthStart(start) && end === monthEnd(start)) {
        const p = monthlyPeriod(start, cutoffDay);
        return { pay_cycle: cycle, period_start: p.from, period_end: p.to };
      }
      for (let c = 1; c <= 28; c += 1) {
        const p = monthlyPeriod(end, c);
        if (start === p.from && end === p.to) return { pay_cycle: cycle, period_start: start, period_end: end };
      }
      const c = cutoffOrNull(cutoffDay);
      throw new Error(c === null
        ? 'Payroll bulanan selalu satu bulan kalender penuh (tanggal 1 s/d akhir bulan) — pilih bulannya'
        : `Payroll bulanan selalu satu periode penuh (tanggal ${c + 1} bulan lalu s/d ${c}) — pilih bulannya`);
    }
    return { pay_cycle: cycle, period_start: start, period_end: end };
  }

  const [curYear, curMonth] = todayWib().split('-').map(Number);
  const month = body.month == null || body.month === '' ? curMonth : Number(body.month);
  const year  = body.year == null || body.year === '' ? curYear : Number(body.year);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('Bulan tidak valid');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Tahun tidak valid');

  const p = monthlyPeriod(`${year}-${String(month).padStart(2, '0')}-01`, cycle === 'monthly' ? cutoffDay : null);
  return { pay_cycle: cycle, period_start: p.from, period_end: p.to };
}

function monthStart(iso) {
  return `${String(iso).slice(0, 7)}-01`;
}

function monthEnd(iso) {
  const [y, m] = String(iso).slice(0, 7).split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(iso).slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * Periode gaji bulanan untuk bulan `monthIso` (YYYY-MM…).
 *
 * Dengan tanggal tutup c (settings.payroll_cutoff_day): (c+1) bulan lalu s/d c bulan itu — gaji
 * Oktober = 26 Sep–25 Okt, dibayar tgl 25 (keputusan pemilik 31 Okt 2026). Gaji, prorata
 * masuk/keluar, potongan, lembur, dan reward semuanya dari rentang ini. Dulu (10–31 Okt 2026)
 * periode gajinya bulan kalender dengan absensi 26–25. Tanpa tanggal tutup: bulan kalender.
 */
export function monthlyPeriod(monthIso, cutoffDay) {
  const start = monthStart(monthIso);
  const c = cutoffOrNull(cutoffDay);
  if (c === null) return { from: start, to: monthEnd(start) };
  const prevEnd = msToDay(dayToMs(start) - MS_PER_DAY);
  const prevCutoff = `${prevEnd.slice(0, 7)}-${String(Math.min(c, Number(prevEnd.slice(8)))).padStart(2, '0')}`;
  return {
    from: msToDay(dayToMs(prevCutoff) + MS_PER_DAY),
    to: `${start.slice(0, 7)}-${String(c).padStart(2, '0')}`,
  };
}

/**
 * Rentang ABSENSI sebuah payroll — dasar potongan mangkir/telat, lembur, reward, dan cuti
 * tak dibayar. Sama dengan periode gajinya, kecuali payroll bulanan lama berperiode bulan
 * kalender saat tanggal tutup terisi: absensinya (c+1) bulan lalu s/d c (aturan 10 Okt 2026).
 */
export function attendanceWindow(period, cutoffDay) {
  const start = String(period.period_start).slice(0, 10);
  const end = String(period.period_end).slice(0, 10);
  if (period.pay_cycle === 'monthly' && cutoffOrNull(cutoffDay) !== null
    && start === monthStart(start) && end === monthEnd(start)) {
    return monthlyPeriod(start, cutoffDay);
  }
  return { from: period.period_start, to: period.period_end };
}

function finiteOr(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const PAYROLL_SETTINGS_FALLBACK = Object.freeze({
  overtimeRate: 25000,
  workdaysPerWeek: 6,
  startTime: '08:00',
  endTime: null,
  graceMinutes: 0,
  lateRate: 0,
  lateBasis: 'per_menit',
  absenceConsumesLeave: true,
  punctualReward: 0,
  punctualMinDays: 1,
  maxDeductionPct: 50,
  kasbonPlafonPct: 50,
  overtimeMaxHoursPerDay: 4,
  cutoffDay: null,
  overtimeStart: null,
  hoursPerDay: 8,
  punctualLateCut: 0,
  spklMesin: true,
});

const RE_CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 'HH:MM' (kolom time Postgres 'HH:MM:SS' dipotong) atau null */
function clockOrNull(value) {
  const v = String(value ?? '').slice(0, 5);
  return RE_CLOCK.test(v) ? v : null;
}

/** 1–28 atau null (tanpa tanggal tutup) */
function cutoffOrNull(value) {
  const n = Number(value);
  return value !== null && value !== '' && Number.isInteger(n) && n >= 1 && n <= 28 ? n : null;
}

/** Baris `settings` mentah → parameter payroll */
export function mapPayrollSettings(row = {}) {
  const f = PAYROLL_SETTINGS_FALLBACK;
  return {
    // `|| fallback` dulu mengubah tarif 0 yang disengaja menjadi Rp25.000.
    overtimeRate: Math.max(0, finiteOr(row.overtime_rate_per_hour, f.overtimeRate)),
    workdaysPerWeek: Math.min(7, Math.max(1, Math.round(finiteOr(row.payroll_workdays_per_week, f.workdaysPerWeek)))),
    startTime: String(row.attendance_start_time || f.startTime).slice(0, 5),
    endTime: row.attendance_end_time ? String(row.attendance_end_time).slice(0, 5) : f.endTime,
    graceMinutes: Math.max(0, finiteOr(row.attendance_grace_minutes, f.graceMinutes)),
    lateRate: Math.max(0, finiteOr(row.attendance_late_deduction_per_minute, f.lateRate)),
    // Dasar potongan telat (pemilik 5 Nov 2026): 'gaji_pokok' = porsi gaji pokok per menit (pembagi
    // sama dengan tarif lembur mesin); 'per_menit' = cara lama, menit × lateRate.
    lateBasis: row.attendance_late_deduction_basis === 'gaji_pokok' ? 'gaji_pokok' : f.lateBasis,
    absenceConsumesLeave: row.attendance_absence_consumes_leave !== false,
    punctualReward: Math.max(0, finiteOr(row.attendance_punctual_reward, f.punctualReward)),
    punctualMinDays: Math.max(1, finiteOr(row.attendance_punctual_min_days, f.punctualMinDays)),
    maxDeductionPct: Math.min(100, Math.max(0, finiteOr(row.payroll_max_deduction_pct, f.maxDeductionPct))),
    // Plafon kasbon: % gaji satu periode bayar (kasbon-aturan.js, pemilik 31 Okt 2026).
    kasbonPlafonPct: Math.min(100, Math.max(1, Math.round(finiteOr(row.payroll_kasbon_plafon_pct, f.kasbonPlafonPct)))),
    overtimeMaxHoursPerDay: Math.min(24, Math.max(0, finiteOr(row.overtime_max_hours_per_day, f.overtimeMaxHoursPerDay))),
    cutoffDay: cutoffOrNull(row.payroll_cutoff_day),
    // Lembur dari tombol Lembur di mesin, dihitung mulai jam ini (aturan 28 Okt 2026).
    // null = cara lama: jam SPKL yang disetujui × tarif tetap per jam.
    overtimeStart: clockOrNull(row.overtime_start_time),
    // Pembagi tarif lembur mesin: gaji pokok ÷ (hari kerja bulan itu × jam ini).
    hoursPerDay: Math.min(24, Math.max(1, finiteOr(row.payroll_hours_per_day, f.hoursPerDay))),
    // SPKL yang disetujui ikut dibayar di mode lembur mesin, dengan tarif yang sama (pemilik
    // 7 Nov 2026: lembur di lokasi pemasangan tidak bisa tap mesin). Bukan kolom settings —
    // penanda aturan supaya snapshot payroll sebelum aturan ini (tanpa kunci) tetap seperti dulu.
    spklMesin: true,
    // Potongan reward kehadiran per hari telat. 0 = cara lama: telat sekali, reward hangus.
    punctualLateCut: Math.max(0, finiteOr(row.attendance_punctual_late_cut, f.punctualLateCut)),
  };
}

/**
 * Ambil parameter payroll dari settings.
 *
 * `select=*`, bukan daftar kolom: kalau satu kolom belum ada (migrasi belum
 * diterapkan), daftar kolom membuat SELURUH query gagal lalu jatuh ke nilai
 * default — kebijakan telat/reward yang sudah diisi HR ikut hilang diam-diam.
 */
export async function getPayrollSettings(sbFetch, env) {
  try {
    const { ok, data } = await sbFetch(env, '/settings?id=eq.1&select=*');
    if (!ok || !Array.isArray(data) || !data.length) return { ...PAYROLL_SETTINGS_FALLBACK, fallback: true };
    return mapPayrollSettings(data[0]);
  } catch {
    return { ...PAYROLL_SETTINGS_FALLBACK, fallback: true };
  }
}

/** Parameter payroll → bentuk respons API (nama kolom settings) */
export function payrollSettingsResponse(s) {
  return {
    overtime_rate_per_hour: s.overtimeRate,
    payroll_workdays_per_week: s.workdaysPerWeek,
    attendance_start_time: s.startTime,
    attendance_end_time: s.endTime,
    attendance_grace_minutes: s.graceMinutes,
    attendance_late_deduction_per_minute: s.lateRate,
    attendance_late_deduction_basis: s.lateBasis,
    attendance_absence_consumes_leave: s.absenceConsumesLeave,
    attendance_punctual_reward: s.punctualReward,
    attendance_punctual_min_days: s.punctualMinDays,
    payroll_max_deduction_pct: s.maxDeductionPct,
    payroll_kasbon_plafon_pct: s.kasbonPlafonPct,
    overtime_max_hours_per_day: s.overtimeMaxHoursPerDay,
    payroll_cutoff_day: s.cutoffDay ?? null,
    overtime_start_time: s.overtimeStart ?? null,
    payroll_hours_per_day: s.hoursPerDay,
    attendance_punctual_late_cut: s.punctualLateCut,
  };
}

/**
 * Validasi PATCH parameter payroll/absensi. Hanya field yang dikirim yang
 * diubah — dulu rute absensi menulis semua field sekaligus, sehingga boolean
 * yang tidak dikirim diam-diam menjadi `true`.
 * @returns {{patch?: object, error?: string}}
 */
export function buildPayrollSettingsPatch(body = {}) {
  const patch = {};
  const has = (k) => body[k] !== undefined;

  if (has('overtime_rate_per_hour')) {
    const v = Number(body.overtime_rate_per_hour);
    if (!Number.isFinite(v) || v < 0) return { error: 'Tarif lembur tidak valid' };
    patch.overtime_rate_per_hour = Math.round(v);
  }
  if (has('payroll_workdays_per_week')) {
    const v = Number(body.payroll_workdays_per_week);
    if (!Number.isInteger(v) || v < 1 || v > 7) return { error: 'Hari kerja per minggu harus 1–7' };
    patch.payroll_workdays_per_week = v;
  }
  if (has('attendance_start_time')) {
    const v = String(body.attendance_start_time || '');
    if (!RE_CLOCK.test(v)) return { error: 'Jam masuk tidak valid' };
    patch.attendance_start_time = v;
  }
  if (has('attendance_end_time')) {
    // Kosong/null = aturan pulang cepat dimatikan.
    const v = body.attendance_end_time == null ? '' : String(body.attendance_end_time);
    if (v && !RE_CLOCK.test(v)) return { error: 'Jam pulang tidak valid' };
    patch.attendance_end_time = v || null;
  }
  if (has('attendance_grace_minutes')) {
    const v = Number(body.attendance_grace_minutes);
    if (!Number.isInteger(v) || v < 0 || v > 240) return { error: 'Toleransi telat harus 0–240 menit' };
    patch.attendance_grace_minutes = v;
  }
  if (has('attendance_late_deduction_per_minute')) {
    const v = Number(body.attendance_late_deduction_per_minute);
    if (!Number.isFinite(v) || v < 0) return { error: 'Potongan telat tidak valid' };
    patch.attendance_late_deduction_per_minute = Math.round(v);
  }
  if (has('attendance_late_deduction_basis')) {
    const v = body.attendance_late_deduction_basis;
    if (v !== 'per_menit' && v !== 'gaji_pokok') return { error: 'Dasar potongan telat harus per_menit atau gaji_pokok' };
    patch.attendance_late_deduction_basis = v;
  }
  if (has('attendance_absence_consumes_leave')) {
    if (typeof body.attendance_absence_consumes_leave !== 'boolean') return { error: 'Pilihan kuota untuk mangkir harus ya/tidak' };
    patch.attendance_absence_consumes_leave = body.attendance_absence_consumes_leave;
  }
  if (has('attendance_punctual_reward')) {
    const v = Number(body.attendance_punctual_reward);
    if (!Number.isFinite(v) || v < 0) return { error: 'Reward kehadiran tidak valid' };
    patch.attendance_punctual_reward = Math.round(v);
  }
  if (has('attendance_punctual_min_days')) {
    const v = Number(body.attendance_punctual_min_days);
    if (!Number.isInteger(v) || v < 1 || v > 31) return { error: 'Minimum hari hadir harus 1–31' };
    patch.attendance_punctual_min_days = v;
  }
  if (has('payroll_max_deduction_pct')) {
    const v = Number(body.payroll_max_deduction_pct);
    if (!Number.isInteger(v) || v < 0 || v > 100) return { error: 'Batas potongan harus 0–100%' };
    patch.payroll_max_deduction_pct = v;
  }
  if (has('payroll_kasbon_plafon_pct')) {
    const v = Number(body.payroll_kasbon_plafon_pct);
    if (!Number.isInteger(v) || v < 1 || v > 100) return { error: 'Plafon kasbon harus 1–100%' };
    patch.payroll_kasbon_plafon_pct = v;
  }
  if (has('overtime_max_hours_per_day')) {
    const v = Number(body.overtime_max_hours_per_day);
    if (!Number.isFinite(v) || v < 0 || v > 24) return { error: 'Batas jam lembur harus 0–24 jam' };
    patch.overtime_max_hours_per_day = Math.round(v * 10) / 10;
  }
  if (has('payroll_cutoff_day')) {
    // Kosong = tanpa tanggal tutup: absensi bulanan = bulan kalender, finalisasi sesudah bulan selesai.
    const raw = body.payroll_cutoff_day;
    if (raw === null || raw === '') patch.payroll_cutoff_day = null;
    else {
      const v = cutoffOrNull(raw);
      if (v === null) return { error: 'Tanggal tutup absensi harus 1–28 (kosongkan untuk akhir bulan)' };
      patch.payroll_cutoff_day = v;
    }
  }
  if (has('overtime_start_time')) {
    // Kosong/null = lembur dari SPKL × tarif tetap (cara lama).
    const v = body.overtime_start_time == null ? '' : String(body.overtime_start_time);
    if (v && !RE_CLOCK.test(v)) return { error: 'Jam mulai lembur tidak valid' };
    patch.overtime_start_time = v || null;
  }
  if (has('payroll_hours_per_day')) {
    const v = Number(body.payroll_hours_per_day);
    if (!Number.isFinite(v) || v < 1 || v > 24) return { error: 'Jam kerja per hari harus 1–24' };
    patch.payroll_hours_per_day = Math.round(v * 10) / 10;
  }
  if (has('attendance_punctual_late_cut')) {
    const v = Number(body.attendance_punctual_late_cut);
    if (!Number.isFinite(v) || v < 0) return { error: 'Potongan reward per telat tidak valid' };
    patch.attendance_punctual_late_cut = Math.round(v);
  }
  if (!Object.keys(patch).length) return { error: 'Tidak ada perubahan' };
  return { patch };
}

/**
 * Jam pulang harus setelah jam masuk — yang dikirim atau yang tersimpan (`current` = bentuk
 * payrollSettingsResponse). String HH:MM bisa dibandingkan langsung.
 * @returns {string|null} pesan galat
 */
export function clockOrderError(patch, current = {}) {
  const start = String(patch.attendance_start_time ?? current.attendance_start_time ?? '').slice(0, 5);
  const end = patch.attendance_end_time !== undefined ? patch.attendance_end_time : current.attendance_end_time;
  return end && start && String(end).slice(0, 5) <= start ? 'Jam pulang harus setelah jam masuk' : null;
}

/**
 * Proporsi nominal BULANAN untuk sebuah rentang tanggal.
 *
 * Dipakai untuk siklus mingguan dan untuk karyawan yang masuk/keluar di tengah
 * periode. Rentang yang melintasi dua bulan dihitung per bulan — dulu hanya
 * bulan tanggal awal yang dipakai sebagai pembagi. Hari libur kalender
 * perusahaan ikut dikecualikan.
 *
 * @param {number}   monthlyAmount
 * @param {string}   from, to             rentang yang dibayar (inklusif)
 * @param {Function} workdayCount         (from, to) → jumlah hari kerja
 */
export function prorateMonthly(monthlyAmount, from, to, workdayCount) {
  const amount = Number(monthlyAmount) || 0;
  if (amount <= 0 || !from || !to || to < from) return 0;

  let total = 0;
  let cursor = from;
  while (cursor <= to) {
    const [y, m] = cursor.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const monthFrom = `${y}-${String(m).padStart(2, '0')}-01`;
    const monthTo   = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const segEnd = to < monthTo ? to : monthTo;

    const monthDays = workdayCount(monthFrom, monthTo);
    if (monthDays > 0) total += amount * (workdayCount(cursor, segEnd) / monthDays);

    const next = new Date(dayToMs(monthTo) + MS_PER_DAY);
    cursor = next.toISOString().slice(0, 10);
  }
  return total;
}
