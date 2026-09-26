/**
 * payroll-helper.js
 *
 * Perhitungan murni untuk payroll — periode, hari kerja, absensi, kuota cuti.
 * Dipisah dari handler supaya logikanya bisa diuji tanpa DB dan tidak
 * terduplikasi antara `calculate` (preview) dan `finalize` (posting).
 *
 * Semua tanggal diperlakukan sebagai string 'YYYY-MM-DD' waktu lokal (WIB).
 * Sengaja TIDAK lewat `new Date()` untuk aritmetika hari: mesin Worker berjalan
 * di UTC, dan `new Date('2026-08-01').getDay()` menggeser tanggal satu hari
 * untuk zona UTC+7 — cukup untuk salah hitung hari kerja di awal/akhir bulan.
 */

const MS_PER_DAY = 86400000;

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

/**
 * Hari kerja dalam rentang.
 * workdaysPerWeek 6 → Senin–Sabtu (libur Minggu)
 *                 5 → Senin–Jumat
 *                 7 → setiap hari
 */
export function countWorkdays(from, to, workdaysPerWeek = 6) {
  const wpw = Math.min(7, Math.max(1, Number(workdaysPerWeek) || 6));
  return eachDay(from, to).filter(d => {
    const dow = dayOfWeek(d);
    if (wpw >= 7) return true;
    if (dow === 0) return false;               // Minggu selalu libur kecuali wpw=7
    if (wpw <= 5 && dow === 6) return false;   // Sabtu libur kalau 5 hari kerja
    return true;
  }).length;
}

/**
 * Tentukan rentang periode payroll.
 *
 * Menerima bentuk lama {month, year} maupun bentuk baru
 * {pay_cycle, period_start, period_end} supaya request frontend versi lama
 * tetap dilayani selama masa transisi.
 */
export function resolvePeriod(body = {}) {
  const cycle = body.pay_cycle === 'weekly' ? 'weekly' : 'monthly';

  if (body.period_start && body.period_end) {
    const start = String(body.period_start).slice(0, 10);
    const end   = String(body.period_end).slice(0, 10);
    if (dayToMs(end) < dayToMs(start)) {
      throw new Error('period_end tidak boleh sebelum period_start');
    }
    return { pay_cycle: cycle, period_start: start, period_end: end };
  }

  const now   = new Date();
  const month = Number(body.month) || now.getMonth() + 1;
  const year  = Number(body.year)  || now.getFullYear();
  if (month < 1 || month > 12) throw new Error('Bulan tidak valid');

  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return { pay_cycle: cycle, period_start: start, period_end: end };
}

/** Rentang Sabtu–Jumat yang memuat `iso` — periode mingguan default (bayaran Sabtu) */
export function weekOf(iso) {
  const dow = dayOfWeek(iso);
  // Sabtu (6) adalah hari bayar → periode berakhir di Sabtu itu
  const daysSinceSat = (dow + 1) % 7;
  const start = msToDay(dayToMs(iso) - daysSinceSat * MS_PER_DAY);
  const end   = msToDay(dayToMs(start) + 6 * MS_PER_DAY);
  return { pay_cycle: 'weekly', period_start: start, period_end: end };
}

/**
 * Hari hadir per karyawan dari raw punch log.
 * Satu hari dihitung hadir kalau ada MINIMAL satu punch — sengaja longgar:
 * memotong gaji karena karyawan lupa tap pulang bukan keputusan yang boleh
 * diambil diam-diam oleh sistem.
 */
export function presentDaysByUser(logs) {
  const byUser = new Map();
  for (const log of (logs || [])) {
    const uid = log.app_user_id;
    if (!uid || !log.punch_time) continue;
    // punch_time disimpan UTC; konversi ke hari WIB sebelum dikelompokkan
    const wib = new Date(new Date(log.punch_time).getTime() + 7 * 3600000);
    const day = wib.toISOString().slice(0, 10);
    if (!byUser.has(uid)) byUser.set(uid, new Set());
    byUser.get(uid).add(day);
  }
  return byUser;
}

/** Tipe cuti yang tetap dibayar — hanya 'unpaid' yang memotong gaji */
const PAID_LEAVE_TYPES = new Set(['annual', 'sick', 'permission']);

/**
 * Hari cuti berbayar per karyawan yang beririsan dengan periode.
 * Dipakai untuk menahan potongan absen: karyawan cuti disetujui bukan mangkir.
 */
export function paidLeaveDaysByUser(leaves, from, to, workdaysPerWeek = 6) {
  const byUser = new Map();
  const inRange = new Set(eachDay(from, to));

  for (const lv of (leaves || [])) {
    if (lv.status !== 'approved') continue;
    if (!PAID_LEAVE_TYPES.has(lv.leave_type)) continue;
    if (!lv.start_date || !lv.end_date) continue;

    const days = eachDay(String(lv.start_date).slice(0, 10), String(lv.end_date).slice(0, 10))
      .filter(d => inRange.has(d))
      .filter(d => {
        const dow = dayOfWeek(d);
        const wpw = Number(workdaysPerWeek) || 6;
        if (wpw >= 7) return true;
        if (dow === 0) return false;
        if (wpw <= 5 && dow === 6) return false;
        return true;
      });

    if (!days.length) continue;
    if (!byUser.has(lv.user_id)) byUser.set(lv.user_id, new Set());
    for (const d of days) byUser.get(lv.user_id).add(d);
  }
  return byUser;
}

/** Ambil parameter payroll dari settings, dengan fallback aman */
export async function getPayrollSettings(sbFetch, env) {
  const fallback = {
    overtimeRate: 25000,
    workdaysPerWeek: 6,
    startTime: '08:00',
    graceMinutes: 0,
    lateRate: 0,
    absenceConsumesLeave: true,
    punctualReward: 0,
    punctualMinDays: 1,
  };
  try {
    const { ok, data } = await sbFetch(
      env,
      '/settings?id=eq.1&select=overtime_rate_per_hour,payroll_workdays_per_week,attendance_start_time,attendance_grace_minutes,attendance_late_deduction_per_minute,attendance_absence_consumes_leave,attendance_punctual_reward,attendance_punctual_min_days',
    );
    if (!ok || !Array.isArray(data) || !data.length) return fallback;
    return {
      overtimeRate:    Number(data[0].overtime_rate_per_hour)    || fallback.overtimeRate,
      workdaysPerWeek: Number(data[0].payroll_workdays_per_week) || fallback.workdaysPerWeek,
      startTime: String(data[0].attendance_start_time || fallback.startTime).slice(0, 5),
      graceMinutes: Number(data[0].attendance_grace_minutes) || 0,
      lateRate: Number(data[0].attendance_late_deduction_per_minute) || 0,
      absenceConsumesLeave: data[0].attendance_absence_consumes_leave !== false,
      punctualReward: Number(data[0].attendance_punctual_reward) || 0,
      punctualMinDays: Number(data[0].attendance_punctual_min_days) || 1,
    };
  } catch {
    return fallback;
  }
}

/**
 * Proporsi gaji untuk karyawan bersiklus mingguan.
 * basic_salary/allowance disimpan sebagai angka BULANAN, jadi run mingguan
 * membayar sebagiannya — dibagi rata berdasar hari kerja, bukan dibagi 4
 * (jumlah minggu per bulan tidak selalu 4).
 */
export function prorateForPeriod(monthlyAmount, from, to, workdaysPerWeek = 6) {
  const amount = Number(monthlyAmount) || 0;
  if (amount <= 0) return 0;

  const [y, m] = from.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthFrom = `${y}-${String(m).padStart(2, '0')}-01`;
  const monthTo   = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const monthWorkdays  = countWorkdays(monthFrom, monthTo, workdaysPerWeek);
  const periodWorkdays = countWorkdays(from, to, workdaysPerWeek);
  if (monthWorkdays <= 0) return 0;

  return amount * (periodWorkdays / monthWorkdays);
}
