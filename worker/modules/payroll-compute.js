/**
 * payroll-compute.js — perhitungan payroll murni (tanpa DB).
 *
 * Dipakai bersama oleh preview (`calculate`) dan posting (`finalize`), dan
 * diuji langsung oleh scripts/test-payroll-compute.mjs.
 *
 * Aturan yang dijaga di sini (gap audit HR 30 Sep 2026):
 *   - Hanya karyawan yang masa kerjanya (join_date … exit_date) beririsan
 *     dengan periode. Masuk/keluar di tengah periode → gaji proporsional hari
 *     kerja; hari sebelum masuk / sesudah keluar bukan mangkir.
 *   - Profil bergaji 0 (mis. hasil "Buat & Mapping Otomatis") dilewati.
 *   - Karyawan yang sudah ada di payroll lain yang periodenya beririsan
 *     dilewati — mencegah dibayar dua kali saat siklus bayar diganti.
 *   - Cicilan kasbon adalah angka BULANAN; run mingguan memotong proporsinya
 *     (dulu dipotong penuh tiap minggu = 4–5× sebulan). Sejak 31 Okt 2026 kasbon bawaan
 *     (cicilan = total) lunas di gajian berikutnya dan potongan_per_gajian berlaku per payroll —
 *     lihat potonganKasbonPerGajian.
 *   - Batas total potongan per pembayaran (default 50% — PP 36/2021 ps. 65,
 *     cek ulang ke Disnaker). Denda telat didahulukan; kelebihannya dibebaskan.
 *     Cicilan kasbon yang tidak muat ditunda ke periode berikutnya.
 *
 * Audit 10 Okt 2026:
 *   - Rentang ABSENSI (`attendance`) terpisah dari periode GAJI. Sejak 31 Okt 2026 keduanya sama
 *     untuk payroll baru (bulanan: 26 bulan lalu s/d 25, monthlyPeriod); payroll bulanan lama
 *     berperiode bulan kalender dengan absensi 26–25 (attendanceWindow).
 *     Potongan, lembur, reward, cuti tak dibayar, dan tarif harian dari rentang absensi.
 *   - Hari tanpa tap dari siapa pun = no_data (mesin/agent mati), bukan mangkir.
 *   - Kasbon yang dicairkan sesudah akhir periode tidak dipotong di periode itu.
 *   - Karyawan keluar di periode ini: seluruh sisa kasbon dipotong (dalam batas %), SPKL
 *     sesudah tanggal keluar tidak dibayar.
 *
 * Aturan pemilik 28 Okt 2026 (aktif kalau `settings.overtimeStart` diisi):
 *   - Lembur dari tombol Lembur di mesin (ledger `overtime_hours`, attendance-policy), bukan SPKL.
 *     Tarif per jam = gaji pokok BULANAN ÷ (hari kerja bulan tanggal lembur × hoursPerDay); semua
 *     jam dibayar sama.
 *   - Pekerja harian (`daily_rate`): upah = tarif × hari kerja (kalender perusahaan ikut — libur
 *     tidak dibayar), potongan per hari mangkir = tarif, lembur per jam = tarif ÷ hoursPerDay.
 *     Dulu hanya gaji bulanan ÷ hari kerja bulan itu, sehingga tarif hariannya bergeser tiap bulan.
 *   - Pekerja harian = no work no pay: cuti/sakit/izin yang disetujui juga dipotong, mangkir tidak
 *     ditutup kuota cuti, dan hari tidak masuk apa pun menghapus tunjangan absensi periode itu.
 */

import {
  buildAttendanceLedger, calculateAttendanceCompensation, datesWithTaps, employmentRange,
  summarizeAttendance, trackedSince, workDates,
} from './attendance-policy.js';
import { prorateMonthly } from './payroll-helper.js';

const rupiah = (n) => Math.round(Number(n) || 0);
/**
 * Tunjangan absensi karyawan mingguan = ¼ tunjangan bulanan per payroll mingguan (keputusan
 * pemilik 28 Okt 2026: "dibagi 4 kesempatan" — 100rb/bulan = 25rb/minggu, telat sekali dalam
 * seminggu menghabiskan jatah minggu itu). Dulu karyawan mingguan tidak mendapat tunjangan.
 */
const WEEKLY_REWARD_SHARE = 1 / 4;

/** Tarif per hari kerja; 0 = karyawan bergaji bulanan (basic_salary) */
export function dailyRateOf(emp) {
  const n = Number(emp?.daily_rate);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Potongan satu kasbon di satu payroll, sebelum batas potongan % dan sisa kasbon.
 *   - potongan_per_gajian terisi → nominal itu per payroll (mingguan: per minggu).
 *   - cicilan = total kasbon (bawaan form) → lunas di gajian berikutnya: seluruh sisa, juga untuk
 *     karyawan mingguan (pemilik 31 Okt 2026 — dulu dibagi proporsional ±4 minggu, jadi kasbon
 *     belum lunas waktu karyawan kasbon lagi).
 *   - cicilan < total (kasbon lama) → cicilan BULANAN; mingguan dipotong proporsional hari kerja.
 */
export function potonganKasbonPerGajian(loan, { cycle, from, to, workdayCount, remaining }) {
  const custom = Number(loan.potongan_per_gajian) || 0;
  if (custom > 0) return custom;
  const monthly = Number(loan.monthly_deduction) || 0;
  const total = Number(loan.total_amount) || 0;
  if (total > 0 && monthly >= total) return remaining;
  return cycle === 'weekly' ? prorateMonthly(monthly, from, to, workdayCount) : monthly;
}

function displayName(emp) {
  return emp.nama || emp.app_users?.nama || emp.nik || 'Karyawan';
}

function periodLabel(p) {
  return `${p.pay_cycle === 'weekly' ? 'mingguan' : 'bulanan'} ${p.period_start} s/d ${p.period_end}`;
}

function formatIdr(n) {
  return `Rp${rupiah(n).toLocaleString('id-ID')}`;
}

export function computePayrollItems({
  period,
  settings,
  employees = [],
  loans = [],
  overtimes = [],
  leaves = [],
  logs = [],
  adjustments = [],
  calendar = [],
  trackedEmployeeIds = null,
  overlapping = [],
  today,
  restoredQuota = new Map(),
  restoredLoan = new Map(),
  attendance = null,
}) {
  const { period_start: from, period_end: to, pay_cycle: cycle } = period;
  const att = attendance?.from && attendance?.to ? attendance : { from, to };
  const warnings = [];

  const sameCycle = overlapping.find(p => p.pay_cycle === cycle);
  if (sameCycle) {
    throw Object.assign(
      new Error(`Periode ini tumpang tindih dengan payroll ${periodLabel(sameCycle)}. Hapus atau sesuaikan periode itu dulu.`),
      { status: 409 },
    );
  }
  const paidElsewhere = new Map();
  for (const p of overlapping) {
    for (const it of p.payroll_items || []) if (it.employee_id) paidElsewhere.set(it.employee_id, p);
  }

  const workdayCount = (a, b) => workDates(a, b, settings, calendar).length;
  const periodWorkdays = workdayCount(from, to);
  const attWorkdays = workdayCount(att.from, att.to);
  const pct = Math.min(100, Math.max(0, Number(settings.maxDeductionPct ?? 50)));

  const idByUser = new Map(employees.filter(e => e.user_id).map(e => [e.user_id, e.id]));
  const employeeIdOf = (row) => row.employee_id || (row.user_id ? idByUser.get(row.user_id) : null) || null;

  if (!employees.some(e => (e.pay_cycle || 'monthly') === cycle)) {
    warnings.push(`Tidak ada karyawan dengan siklus bayar "${cycle}"`);
  }

  const scoped = [];
  for (const emp of employees) {
    if ((emp.pay_cycle || 'monthly') !== cycle) continue;
    const range = employmentRange(emp, from, to);
    if (!range) continue;
    const name = displayName(emp);
    if (paidElsewhere.has(emp.id)) {
      warnings.push(`${name}: sudah masuk payroll ${periodLabel(paidElsewhere.get(emp.id))} — dilewati supaya tidak dibayar dua kali`);
      continue;
    }
    if ((Number(emp.basic_salary) || 0) + (Number(emp.allowance) || 0) + dailyRateOf(emp) <= 0) {
      warnings.push(`${name}: gaji pokok & tunjangan belum diisi — dilewati`);
      continue;
    }
    scoped.push({ emp, range });
  }

  const scopedEmployees = scoped.map(s => s.emp);
  // Semua log di rentang absensi (termasuk PIN yang belum dimapping) = bukti mesin hidup.
  const daysWithData = datesWithTaps(logs);
  const ledger = buildAttendanceLedger({
    employees: scopedEmployees, logs, leaves, adjustments, calendar, settings,
    from: att.from, to: att.to, today, trackedEmployeeIds, daysWithData,
  });
  const summaries = summarizeAttendance(ledger, scopedEmployees, settings, { rewardScale: cycle === 'weekly' ? WEEKLY_REWARD_SHARE : 1 });
  const noDataDates = [...new Set(ledger.filter(r => r.status === 'no_data').map(r => r.date))].sort();
  if (noDataDates.length) {
    warnings.push(`Tidak ada satu pun tap mesin pada ${noDataDates.join(', ')} — hari itu tidak dihitung mangkir. Periksa mesin/agent absensi; kalau memang libur, tandai di kalender.`);
  }

  const loansByEmployee = new Map();
  for (const loan of [...loans].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))) {
    const emp = employeeIdOf(loan);
    if (!emp) continue;
    // Kasbon yang dicairkan sesudah periode berakhir bukan urusan periode ini (dulu ikut
    // dipotong saat finalisasi terlambat → piutang kasbon minus di neraca akhir periode).
    if (loan.disbursed_on && String(loan.disbursed_on).slice(0, 10) > to) continue;
    if (!loansByEmployee.has(emp)) loansByEmployee.set(emp, []);
    loansByEmployee.get(emp).push(loan);
  }

  const employeeById = new Map(employees.map(e => [e.id, e]));
  const machineOvertime = Boolean(settings.overtimeStart);
  const hoursPerDay = Math.max(1, Number(settings.hoursPerDay) || 8);
  const monthWorkdays = new Map();
  /** Hari kerja bulan kalender tanggal itu (kalender perusahaan ikut) */
  const workdaysOfMonth = (date) => {
    const ym = String(date).slice(0, 7);
    if (!monthWorkdays.has(ym)) {
      const [y, m] = ym.split('-').map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      monthWorkdays.set(ym, workdayCount(`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`));
    }
    return monthWorkdays.get(ym);
  };
  // SPKL di mode lembur mesin (pemilik 7 Nov 2026): ikut dibayar dengan tarif lembur mesin —
  // lembur di lokasi pemasangan tidak bisa tap mesin. Snapshot payroll sebelum aturan ini
  // (`spklMesin` tidak ada) tetap seperti dulu: SPKL tidak dibayar.
  const spklMesin = machineOvertime && settings.spklMesin === true;
  if (machineOvertime && !spklMesin && overtimes.length) {
    warnings.push(`${overtimes.length} SPKL disetujui di rentang absensi ini tidak dibayar — lembur dihitung dari tombol Lembur di mesin`);
  }
  const otHoursByEmployee = new Map();
  /** karyawan → (tanggal → jam SPKL), hanya mode lembur mesin */
  const spklPerHari = new Map();
  for (const ot of machineOvertime && !spklMesin ? [] : overtimes) {
    const emp = employeeIdOf(ot);
    if (!emp) continue;
    // SPKL di luar masa kerja (mis. sesudah tanggal keluar) tidak dibayar.
    const worked = employmentRange(employeeById.get(emp), att.from, att.to);
    const date = String(ot.date || '').slice(0, 10);
    if (date && (!worked || date < worked.start || date > worked.end)) continue;
    const jam = Number(ot.duration_hours) || 0;
    if (!machineOvertime) {
      otHoursByEmployee.set(emp, (otHoursByEmployee.get(emp) || 0) + jam);
      continue;
    }
    const tgl = date || att.to;
    if (!spklPerHari.has(emp)) spklPerHari.set(emp, new Map());
    const m = spklPerHari.get(emp);
    m.set(tgl, (m.get(tgl) || 0) + jam);
  }

  const items = scoped.map(({ emp, range }) => {
    const name = displayName(emp);
    const notes = [];
    const since = trackedSince(trackedEmployeeIds, emp.id);
    const tracked = since !== null;

    // Nominal di profil adalah angka BULANAN — kecuali tarif harian (× hari kerja periode).
    const daily = dailyRateOf(emp);
    const fullBasic = daily > 0
      ? daily * periodWorkdays
      : cycle === 'weekly'
        ? prorateMonthly(emp.basic_salary, from, to, workdayCount)
        : Number(emp.basic_salary) || 0;
    const fullAllow = cycle === 'weekly'
      ? prorateMonthly(emp.allowance, from, to, workdayCount)
      : Number(emp.allowance) || 0;

    let basic = fullBasic;
    let allow = fullAllow;
    let ratio = 1;
    if (range.start !== from || range.end !== to) {
      if (cycle === 'weekly') {
        basic = daily > 0
          ? daily * workdayCount(range.start, range.end)
          : prorateMonthly(emp.basic_salary, range.start, range.end, workdayCount);
        allow = prorateMonthly(emp.allowance, range.start, range.end, workdayCount);
        ratio = fullBasic + fullAllow > 0 ? (basic + allow) / (fullBasic + fullAllow) : 0;
      } else {
        const employed = workdayCount(range.start, range.end);
        ratio = periodWorkdays > 0 ? employed / periodWorkdays : 0;
        basic = fullBasic * ratio;
        allow = fullAllow * ratio;
      }
      notes.push(`Dibayar proporsional ${workdayCount(range.start, range.end)} dari ${periodWorkdays} hari kerja (${range.start} s/d ${range.end})`);
    }
    if (daily > 0) notes.push(`Upah harian ${formatIdr(daily)} × ${workdayCount(range.start, range.end)} hari kerja`);

    const summary = summaries.get(emp.id) || {};
    // Pekerja harian = no work no pay (pemilik 28 Okt 2026): kuota cuti tidak menutup mangkir, dan
    // cuti/sakit/izin yang disetujui dipotong seperti cuti di luar tanggungan.
    const cutiDisetujui = daily > 0 ? Number(summary.leave_days) || 0 : 0;
    const quota = daily > 0 ? 0 : Math.max(0, Number(emp.leave_quota) || 0) + (restoredQuota.get(emp.id) || 0);
    // Potongan telat dari gaji pokok (pemilik 5 Nov 2026): tiap menit = porsi gaji pokok per menit —
    // harian: tarif ÷ (jam kerja × 60); bulanan: gaji pokok ÷ (hari kerja bulan tanggal itu × jam
    // kerja × 60), pembagi yang sama dengan tarif lembur mesin. Tunjangan profil tidak ikut.
    // Dulu (dan `lateBasis` 'per_menit'): menit × tarif tetap, Rp300 untuk semua orang.
    let lateFromBasic = null;
    if (settings.lateBasis === 'gaji_pokok') {
      lateFromBasic = 0;
      const monthly = Number(emp.basic_salary) || 0;
      for (const d of summary.details || []) {
        const m = Number(d.late_minutes) || 0;
        if (m <= 0 || d.excluded) continue;
        if (daily > 0) {
          lateFromBasic += m * daily / (hoursPerDay * 60);
          continue;
        }
        const days = workdaysOfMonth(d.date);
        lateFromBasic += days > 0 ? m * monthly / (days * hoursPerDay * 60) : 0;
      }
    }
    // Tarif harian dari gaji PENUH periode ÷ hari kerja RENTANG ABSENSI — sama untuk
    // karyawan penuh maupun proporsional, jadi potongan per hari konsisten. Pekerja harian:
    // potongan per hari = tarifnya sendiri, juga saat rentang absensi ≠ periode gaji (bulanan).
    const comp = calculateAttendanceCompensation({
      summary: cutiDisetujui ? { ...summary, unpaid_leave_days: (Number(summary.unpaid_leave_days) || 0) + cutiDisetujui } : summary,
      settings, grossSalary: (daily > 0 ? daily * attWorkdays : fullBasic) + fullAllow, workdays: attWorkdays, leaveQuota: quota,
      lateDeduction: lateFromBasic,
    });
    if (lateFromBasic > 0) {
      notes.push(daily > 0
        ? `Potongan telat ${comp.lateMinutes} menit dari upah — tarif harian ÷ ${hoursPerDay} jam ÷ 60 per menit`
        : `Potongan telat ${comp.lateMinutes} menit dari gaji pokok — gaji pokok ÷ (hari kerja bulan itu × ${hoursPerDay} jam × 60) per menit`);
    }
    if (cutiDisetujui) notes.push(`No work no pay: ${cutiDisetujui} hari cuti/sakit/izin tidak dibayar`);
    // Mangkir sudah menggugurkan tunjangan untuk semua orang; pekerja harian juga karena cuti apa pun.
    const tidakMasuk = daily > 0 && comp.unpaidLeaveDays > 0;
    if (tidakMasuk && comp.attendanceReward > 0) notes.push('Tunjangan absensi periode ini hilang — ada hari tidak masuk (no work no pay)');
    const exit = emp.exit_date ? String(emp.exit_date).slice(0, 10) : null;
    const leaving = Boolean(exit && exit <= to);

    let otHours = otHoursByEmployee.get(emp.id) || 0;
    let otPay = otHours * (Number(settings.overtimeRate) || 0);
    if (machineOvertime) {
      // Per hari: tarif ikut bulan tanggal lembur (rentang absensi bisa melintasi dua bulan).
      // Hari yang punya tap Lembur DAN SPKL dihitung yang terbesar — satu lembur, dua bukti.
      otHours = 0;
      otPay = 0;
      const monthly = Number(emp.basic_salary) || 0;
      const perHari = new Map();
      for (const d of summary.details || []) {
        const h = Number(d.overtime_hours) || 0;
        if (h <= 0 || d.excluded) continue;
        perHari.set(d.date, { mesin: h, spkl: 0 });
      }
      for (const [tgl, jam] of spklPerHari.get(emp.id) || []) {
        const row = perHari.get(tgl) || { mesin: 0, spkl: 0 };
        row.spkl += jam;
        perHari.set(tgl, row);
      }
      let jamMesin = 0;
      let jamSpkl = 0;
      let bertumpuk = 0;
      for (const [tgl, { mesin, spkl }] of perHari) {
        const h = Math.max(mesin, spkl);
        if (h <= 0) continue;
        if (mesin > 0 && spkl > 0) bertumpuk++;
        if (spkl > mesin) jamSpkl += spkl;
        else jamMesin += mesin;
        otHours += h;
        if (daily > 0) {
          otPay += h * daily / hoursPerDay;
          continue;
        }
        const days = workdaysOfMonth(tgl);
        otPay += days > 0 ? h * monthly / (days * hoursPerDay) : 0;
      }
      if (otHours > 0) {
        const sumber = jamSpkl > 0
          ? `Lembur ${otHours} jam (${[jamMesin ? `mesin ${jamMesin} jam` : null, `SPKL ${jamSpkl} jam`].filter(Boolean).join(' + ')})`
          : `Lembur dari mesin ${otHours} jam`;
        notes.push(daily > 0
          ? `${sumber} — tarif harian ÷ ${hoursPerDay} jam`
          : `${sumber} — tarif gaji pokok ÷ (hari kerja bulan itu × ${hoursPerDay} jam)`);
      }
      if (bertumpuk) notes.push(`${bertumpuk} hari ada tap Lembur dan SPKL sekaligus — dihitung yang terbesar, tidak dijumlah`);
    }
    const rBasic = rupiah(basic);
    const rAllow = rupiah(allow);
    const rOt = rupiah(otPay);
    // Saklar per profil (pemilik 7 Nov 2026, mis. masa training). Snapshot lama tanpa kolom = dapat.
    const tanpaTunjangan = emp.tunjangan_absensi === false;
    if (tanpaTunjangan && comp.attendanceReward > 0 && !tidakMasuk) notes.push('Tanpa tunjangan absensi — diatur di profil karyawan');
    const rReward = tidakMasuk || tanpaTunjangan ? 0 : rupiah(comp.attendanceReward);
    // Potongan mangkir tidak boleh melebihi upah pokok periode itu sendiri.
    const rAbsence = Math.min(rupiah(comp.absenceDeduction), rBasic + rAllow);
    const wage = Math.max(0, rBasic + rAllow + rOt + rReward - rAbsence);

    const cap = Math.floor(wage * pct / 100);
    let late = rupiah(comp.lateDeduction);
    let lateWaived = 0;
    if (late > cap) {
      lateWaived = late - cap;
      late = cap;
      notes.push(`Potongan telat ${formatIdr(lateWaived)} dibebaskan karena melebihi batas potongan ${pct}%`);
    }

    let budget = cap - late;
    let loanDeduction = 0;
    let deferred = 0;
    const loanPlan = [];
    for (const loan of loansByEmployee.get(emp.id) || []) {
      const remaining = Math.max(0, Number(loan.remaining_amount) || 0) + (restoredLoan.get(loan.id) || 0);
      // Karyawan keluar: ini gaji terakhirnya — seluruh sisa kasbon ditagih (dalam batas %).
      const perRun = leaving
        ? remaining
        : potonganKasbonPerGajian(loan, { cycle, from, to, workdayCount, remaining });
      const due = rupiah(Math.min(perRun, remaining));
      if (due <= 0) continue;
      const take = Math.max(0, Math.min(due, budget));
      if (take < due) deferred += due - take;
      if (take <= 0) continue;
      loanPlan.push({ loan_id: loan.id, amount: take });
      loanDeduction += take;
      budget -= take;
      // Tagihan ganti rugi ikut kolom potongan kasbon; catatannya menyebut untuk apa (slip karyawan).
      if (loan.jenis === 'ganti_rugi') {
        const sisaSesudah = remaining - take;
        notes.push(`Potongan ganti rugi ${formatIdr(take)}${loan.notes ? ` — ${loan.notes}` : ''}${sisaSesudah > 0 ? ` (sisa ${formatIdr(sisaSesudah)} dipotong berikutnya)` : ''}`);
      }
    }
    if (deferred > 0 && leaving) {
      notes.push(`Sisa kasbon ${formatIdr(deferred)} belum tertagih (batas potongan ${pct}%) — karyawan keluar ${exit}, tagih langsung`);
      warnings.push(`${name}: keluar ${exit} dengan sisa kasbon ${formatIdr(deferred)} yang tidak muat dipotong — tagih langsung (Kasbon → Pelunasan)`);
    } else if (deferred > 0) {
      notes.push(`Cicilan kasbon ${formatIdr(deferred)} ditunda ke periode berikutnya (batas potongan ${pct}%)`);
      warnings.push(`${name}: cicilan kasbon ${formatIdr(deferred)} ditunda karena batas potongan ${pct}%`);
    }
    if (leaving && exit > att.to) {
      warnings.push(`${name}: keluar ${exit} — absensi sesudah ${att.to} belum terhitung di payroll ini; periksa manual`);
    }
    if (lateWaived > 0) warnings.push(`${name}: potongan telat ${formatIdr(lateWaived)} dibebaskan (batas potongan ${pct}%)`);
    if (!tracked) {
      notes.push('Belum ada tap di mesin absensi (belum dimapping atau belum pernah tap) — hari tanpa data tidak dihitung mangkir, reward tidak otomatis');
      warnings.push(`${name}: belum ada tap di mesin absensi — hari tanpa data tidak dihitung mangkir`);
    } else if (since && since > (employmentRange(emp, att.from, att.to)?.start || att.from) && since <= att.to) {
      notes.push(`Tap mesin pertama ${since} — hari kerja sebelumnya tidak dihitung mangkir`);
      warnings.push(`${name}: tap mesin pertama ${since} — hari kerja sebelumnya tidak dihitung mangkir`);
    } else if ((summary.details || []).length && !(summary.details || []).some(d => d.punch_count > 0)) {
      // Dilacak, tapi tidak satu pun tap di rentang ini — hampir selalu mapping PIN yang salah.
      warnings.push(`${name}: tidak ada satu pun tap di rentang absensi ${att.from} s/d ${att.to} — cek mapping PIN sebelum finalisasi`);
    }

    const net = Math.max(0, wage - late - loanDeduction);

    return {
      employee_id: emp.id,
      user_id: emp.user_id || null,
      nama: name,
      basic_salary: rBasic,
      allowance: rAllow,
      overtime_hours: otHours,
      overtime_pay: rOt,
      spk_incentives: 0,
      expected_workdays: summary.expected_days ?? 0,
      present_days: summary.present_days || 0,
      absent_days: comp.absentDays,
      leave_quota_used: comp.leaveQuotaUsed,
      unpaid_absent_days: comp.unpaidAbsentDays,
      unpaid_leave_days: comp.unpaidLeaveDays,
      late_minutes: comp.lateMinutes,
      late_deduction: late,
      absence_deduction: rAbsence,
      attendance_reward: rReward,
      attendance_deduction: rAbsence + late,
      attendance_details: { days: summary.details || [] },
      loan_deduction: loanDeduction,
      net_salary: net,
      prorate_ratio: Math.round(ratio * 1e6) / 1e6,
      deduction_cap_waived: lateWaived,
      notes: notes.length ? notes.join('\n') : null,
      _loan_plan: loanPlan,
      _leave_quota_days: comp.leaveQuotaUsed,
      _tracked: tracked,
    };
  });

  const total = items.reduce((s, it) => s + it.net_salary, 0);
  return { items, total, warnings, workdays: periodWorkdays, attendance: att, att_workdays: attWorkdays };
}

/** Baris jurnal pengakuan beban gaji dari item yang sudah final */
export function payrollAccrualLines(items, period) {
  const totalNet = items.reduce((s, it) => s + (Number(it.net_salary) || 0), 0);
  const totalLoan = items.reduce((s, it) => s + (Number(it.loan_deduction) || 0), 0);
  const expense = totalNet + totalLoan;
  if (expense <= 0) return [];
  const lines = [{
    coa_kode: '5-4001', debit: expense, kredit: 0,
    keterangan: `Beban gaji ${period.period_start} s/d ${period.period_end}`,
  }];
  if (totalLoan > 0) lines.push({ coa_kode: '1-1500', debit: 0, kredit: totalLoan, keterangan: 'Pelunasan kasbon via potong gaji' });
  if (totalNet > 0) lines.push({ coa_kode: '2-1004', debit: 0, kredit: totalNet, keterangan: 'Gaji terutang — belum dibayar' });
  return lines;
}
