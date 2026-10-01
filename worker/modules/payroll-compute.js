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
 *     (dulu dipotong penuh tiap minggu = 4–5× sebulan).
 *   - Batas total potongan per pembayaran (default 50% — PP 36/2021 ps. 65,
 *     cek ulang ke Disnaker). Denda telat didahulukan; kelebihannya dibebaskan.
 *     Cicilan kasbon yang tidak muat ditunda ke periode berikutnya.
 *
 * Tenaga borongan (migrasi 20261001100000):
 *   - Pekerjaan borongan yang DISETUJUI dan belum masuk payroll mana pun,
 *     bertanggal s/d akhir periode, masuk sebagai `spk_incentives` — termasuk
 *     susulan dari periode lalu. Yang sudah ditandai payroll lain tidak ikut.
 *   - pay_basis 'piece': tanpa gaji pokok/tunjangan, tanpa potongan maupun
 *     reward kehadiran. Upahnya = borongan + lembur yang disetujui. Pekerja
 *     borongan tanpa pekerjaan di periode itu tidak dibuatkan slip.
 *   - pay_basis 'salary': borongan menambah gaji (ikut basis batas potongan).
 */

import {
  buildAttendanceLedger, calculateAttendanceCompensation, employmentRange,
  summarizeAttendance, workDates,
} from './attendance-policy.js';
import { prorateMonthly } from './payroll-helper.js';

const rupiah = (n) => Math.round(Number(n) || 0);

function displayName(emp) {
  return emp.nama || emp.app_users?.nama || emp.nik || 'Karyawan';
}

function periodLabel(p) {
  return `${p.pay_cycle === 'weekly' ? 'mingguan' : 'bulanan'} ${p.period_start} s/d ${p.period_end}`;
}

function formatIdr(n) {
  return `Rp${rupiah(n).toLocaleString('id-ID')}`;
}

/** Angka volume tanpa nol berlebih: 12, 12.5, 0.25 */
function formatQty(n) {
  return String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',');
}

export const MAX_PIECE_NOTE_LINES = 20;

export function isPieceWorker(emp) {
  return emp?.pay_basis === 'piece';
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
  pieceWorks = [],
  pendingPieceWorks = 0,
}) {
  const { period_start: from, period_end: to, pay_cycle: cycle } = period;
  const warnings = [];

  // Pekerjaan borongan per karyawan. Pemanggil hanya mengirim yang disetujui
  // dan belum dimiliki payroll lain; pagar tanggal dijaga lagi di sini.
  const piecesByEmployee = new Map();
  for (const w of pieceWorks) {
    if (!w?.employee_id || w.status !== 'approved' || String(w.work_date || '') > to) continue;
    if (!piecesByEmployee.has(w.employee_id)) piecesByEmployee.set(w.employee_id, []);
    piecesByEmployee.get(w.employee_id).push(w);
  }
  for (const list of piecesByEmployee.values()) {
    list.sort((a, b) => String(a.work_date).localeCompare(String(b.work_date)) || String(a.id).localeCompare(String(b.id)));
  }
  const pieceTotalOf = (empId) => (piecesByEmployee.get(empId) || []).reduce((s, w) => s + rupiah(w.total), 0);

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
  const pct = Math.min(100, Math.max(0, Number(settings.maxDeductionPct ?? 50)));

  const idByUser = new Map(employees.filter(e => e.user_id).map(e => [e.user_id, e.id]));
  const employeeIdOf = (row) => row.employee_id || (row.user_id ? idByUser.get(row.user_id) : null) || null;

  if (!employees.some(e => (e.pay_cycle || 'monthly') === cycle)) {
    warnings.push(`Tidak ada karyawan dengan siklus bayar "${cycle}"`);
  }

  const scoped = [];
  for (const emp of employees) {
    if ((emp.pay_cycle || 'monthly') !== cycle) continue;
    const name = displayName(emp);
    const pieceTotal = pieceTotalOf(emp.id);
    const range = employmentRange(emp, from, to);
    if (!range) {
      if (pieceTotal > 0) warnings.push(`${name}: ada borongan disetujui ${formatIdr(pieceTotal)} tetapi tidak aktif di periode ini — belum terbayar`);
      continue;
    }
    if (paidElsewhere.has(emp.id)) {
      warnings.push(`${name}: sudah masuk payroll ${periodLabel(paidElsewhere.get(emp.id))} — dilewati supaya tidak dibayar dua kali`);
      continue;
    }
    if (isPieceWorker(emp)) {
      // Tanpa pekerjaan & tanpa lembur = tidak ada yang dibayar; bukan kesalahan.
      scoped.push({ emp, range });
      continue;
    }
    if ((Number(emp.basic_salary) || 0) + (Number(emp.allowance) || 0) <= 0) {
      warnings.push(pieceTotal > 0
        ? `${name}: gaji pokok belum diisi — borongan ${formatIdr(pieceTotal)} tidak ikut. Ubah dasar upah ke Borongan di profil karyawan.`
        : `${name}: gaji pokok & tunjangan belum diisi — dilewati`);
      continue;
    }
    scoped.push({ emp, range });
  }
  if (pendingPieceWorks > 0) {
    warnings.push(`${pendingPieceWorks} pekerjaan borongan s/d ${to} masih menunggu persetujuan — belum ikut dihitung`);
  }

  // Kehadiran hanya relevan untuk pekerja bergaji.
  const scopedEmployees = scoped.map(s => s.emp).filter(e => !isPieceWorker(e));
  const ledger = buildAttendanceLedger({
    employees: scopedEmployees, logs, leaves, adjustments, calendar, settings,
    from, to, today, trackedEmployeeIds,
  });
  const summaries = summarizeAttendance(ledger, scopedEmployees, settings, { rewardEnabled: cycle === 'monthly' });

  const loansByEmployee = new Map();
  for (const loan of [...loans].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))) {
    const emp = employeeIdOf(loan);
    if (!emp) continue;
    if (!loansByEmployee.has(emp)) loansByEmployee.set(emp, []);
    loansByEmployee.get(emp).push(loan);
  }

  const otHoursByEmployee = new Map();
  for (const ot of overtimes) {
    const emp = employeeIdOf(ot);
    if (!emp) continue;
    otHoursByEmployee.set(emp, (otHoursByEmployee.get(emp) || 0) + (Number(ot.duration_hours) || 0));
  }

  const NO_ATTENDANCE = {
    absentDays: 0, leaveQuotaUsed: 0, unpaidAbsentDays: 0, unpaidLeaveDays: 0, lateMinutes: 0,
    lateDeduction: 0, absenceDeduction: 0, attendanceReward: 0,
  };

  const items = scoped.map(({ emp, range }) => {
    const name = displayName(emp);
    const notes = [];
    const piece = isPieceWorker(emp);
    const tracked = piece || !trackedEmployeeIds || trackedEmployeeIds.has(emp.id);

    // Nominal di profil adalah angka BULANAN. Pekerja borongan tidak bergaji pokok.
    const fullBasic = piece ? 0 : cycle === 'weekly'
      ? prorateMonthly(emp.basic_salary, from, to, workdayCount)
      : Number(emp.basic_salary) || 0;
    const fullAllow = piece ? 0 : cycle === 'weekly'
      ? prorateMonthly(emp.allowance, from, to, workdayCount)
      : Number(emp.allowance) || 0;

    let basic = fullBasic;
    let allow = fullAllow;
    let ratio = 1;
    if (!piece && (range.start !== from || range.end !== to)) {
      if (cycle === 'weekly') {
        basic = prorateMonthly(emp.basic_salary, range.start, range.end, workdayCount);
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

    const summary = summaries.get(emp.id) || {};
    const quota = Math.max(0, Number(emp.leave_quota) || 0) + (restoredQuota.get(emp.id) || 0);
    // Tarif harian dari gaji PENUH periode ÷ hari kerja periode — sama untuk
    // karyawan penuh maupun proporsional, jadi potongan per hari konsisten.
    const comp = piece ? NO_ATTENDANCE : calculateAttendanceCompensation({
      summary, settings, grossSalary: fullBasic + fullAllow, workdays: periodWorkdays, leaveQuota: quota,
    });

    const works = piecesByEmployee.get(emp.id) || [];
    const rPiece = works.reduce((s, w) => s + rupiah(w.total), 0);
    if (works.length) {
      const early = works.filter(w => String(w.work_date) < from).length;
      notes.push(`Borongan ${works.length} pekerjaan ${formatIdr(rPiece)}${early ? ` (${early} susulan sebelum ${from})` : ''}:`);
      for (const w of works.slice(0, MAX_PIECE_NOTE_LINES)) {
        notes.push(`· ${w.work_date} ${w.pekerjaan} — ${formatQty(w.qty)} ${w.satuan} × ${formatIdr(w.tarif)} = ${formatIdr(w.total)}`);
      }
      if (works.length > MAX_PIECE_NOTE_LINES) notes.push(`· +${works.length - MAX_PIECE_NOTE_LINES} pekerjaan lainnya`);
    }

    const otHours = otHoursByEmployee.get(emp.id) || 0;
    const rBasic = rupiah(basic);
    const rAllow = rupiah(allow);
    const rOt = rupiah(otHours * (Number(settings.overtimeRate) || 0));
    const rReward = rupiah(comp.attendanceReward);
    // Potongan mangkir tidak boleh melebihi upah pokok periode itu sendiri.
    const rAbsence = Math.min(rupiah(comp.absenceDeduction), rBasic + rAllow);
    const wage = Math.max(0, rBasic + rAllow + rOt + rPiece + rReward - rAbsence);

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
      const perRun = cycle === 'weekly'
        ? prorateMonthly(loan.monthly_deduction, from, to, workdayCount)
        : Number(loan.monthly_deduction) || 0;
      const due = rupiah(Math.min(perRun, remaining));
      if (due <= 0) continue;
      const take = Math.max(0, Math.min(due, budget));
      if (take < due) deferred += due - take;
      if (take <= 0) continue;
      loanPlan.push({ loan_id: loan.id, amount: take });
      loanDeduction += take;
      budget -= take;
    }
    if (deferred > 0) {
      notes.push(`Cicilan kasbon ${formatIdr(deferred)} ditunda ke periode berikutnya (batas potongan ${pct}%)`);
      warnings.push(`${name}: cicilan kasbon ${formatIdr(deferred)} ditunda karena batas potongan ${pct}%`);
    }
    if (lateWaived > 0) warnings.push(`${name}: potongan telat ${formatIdr(lateWaived)} dibebaskan (batas potongan ${pct}%)`);
    if (!tracked) {
      notes.push('Belum dimapping ke mesin absensi — hari tanpa data tidak dihitung mangkir, reward tidak otomatis');
      warnings.push(`${name}: belum dimapping ke ID mesin — hari tanpa data tidak dihitung mangkir`);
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
      spk_incentives: rPiece,
      expected_workdays: piece ? 0 : summary.expected_days ?? 0,
      present_days: piece ? 0 : summary.present_days || 0,
      absent_days: comp.absentDays,
      leave_quota_used: comp.leaveQuotaUsed,
      unpaid_absent_days: comp.unpaidAbsentDays,
      unpaid_leave_days: comp.unpaidLeaveDays,
      late_minutes: comp.lateMinutes,
      late_deduction: late,
      absence_deduction: rAbsence,
      attendance_reward: rReward,
      attendance_deduction: rAbsence + late,
      attendance_details: {
        days: piece ? [] : summary.details || [],
        pay_basis: piece ? 'piece' : 'salary',
        piece_works: works.map(w => ({
          id: w.id, work_date: w.work_date, pekerjaan: w.pekerjaan, satuan: w.satuan,
          qty: Number(w.qty) || 0, tarif: rupiah(w.tarif), total: rupiah(w.total), order_id: w.order_id || null,
        })),
      },
      loan_deduction: loanDeduction,
      net_salary: net,
      prorate_ratio: Math.round(ratio * 1e6) / 1e6,
      deduction_cap_waived: lateWaived,
      notes: notes.length ? notes.join('\n') : null,
      _loan_plan: loanPlan,
      _leave_quota_days: comp.leaveQuotaUsed,
      _tracked: tracked,
      _piece_work_ids: works.map(w => w.id),
      _piece: piece,
      _wage: wage,
    };
  }).filter(it => !(it._piece && it._wage <= 0)).map(({ _piece, _wage, ...it }) => it);

  const total = items.reduce((s, it) => s + it.net_salary, 0);
  return { items, total, warnings, workdays: periodWorkdays };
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
