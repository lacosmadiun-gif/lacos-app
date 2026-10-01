// Uji perhitungan payroll murni (tanpa DB).
//   node scripts/test-payroll-compute.mjs
import assert from 'node:assert/strict';
import { computePayrollItems, payrollAccrualLines } from '../worker/modules/payroll-compute.js';
import {
  buildPayrollSettingsPatch,
  countWorkdays,
  isRoutineWorkday,
  mapPayrollSettings,
  prorateMonthly,
  resolvePeriod,
} from '../worker/modules/payroll-helper.js';
import { workDates } from '../worker/modules/attendance-policy.js';

// September 2026: 1 Sep = Selasa, Minggu = 6/13/20/27 → 26 hari kerja (Senin–Sabtu).
const settings = mapPayrollSettings({
  overtime_rate_per_hour: 20000,
  payroll_workdays_per_week: 6,
  attendance_start_time: '08:00',
  attendance_grace_minutes: 0,
  attendance_late_deduction_per_minute: 1000,
  attendance_absence_consumes_leave: true,
  attendance_punctual_reward: 0,
  attendance_punctual_min_days: 1,
  payroll_max_deduction_pct: 50,
  overtime_max_hours_per_day: 4,
});
const SEP = { pay_cycle: 'monthly', period_start: '2026-09-01', period_end: '2026-09-30' };
const TODAY = '2026-10-01';
const wib = (d, t) => new Date(`${d}T${t}:00+07:00`).toISOString();
const attend = (id, from, to, { inTime = '07:55', outTime = '17:00', skip = [], s = settings } = {}) =>
  workDates(from, to, s).filter(d => !skip.includes(d)).flatMap(d => [
    { employee_id: id, punch_time: wib(d, inTime) },
    { employee_id: id, punch_time: wib(d, outTime) },
  ]);
const staff = (id, over = {}) => ({ id, nama: `Karyawan ${id}`, basic_salary: 2600000, allowance: 0, pay_cycle: 'monthly', leave_quota: 0, ...over });
const run = ({ tracked = [], period = SEP, s = settings, ...rest }) =>
  computePayrollItems({ period, settings: s, today: TODAY, trackedEmployeeIds: new Set(tracked), ...rest });
const item = (res, id) => res.items.find(i => i.employee_id === id);

// ── Parameter ────────────────────────────────────────────────────────────
assert.equal(mapPayrollSettings({ overtime_rate_per_hour: 0 }).overtimeRate, 0, 'tarif lembur 0 yang disengaja tidak berubah jadi default');
assert.equal(mapPayrollSettings({}).overtimeRate, 25000);
assert.equal(mapPayrollSettings({ payroll_max_deduction_pct: 150 }).maxDeductionPct, 100);
assert.equal(mapPayrollSettings({ payroll_workdays_per_week: 9 }).workdaysPerWeek, 7);

// ── Hadir penuh ──────────────────────────────────────────────────────────
{
  const res = run({ employees: [staff('a')], logs: attend('a', '2026-09-01', '2026-09-30'), tracked: ['a'] });
  assert.equal(res.workdays, 26);
  const a = item(res, 'a');
  assert.equal(a.present_days, 26);
  assert.equal(a.absent_days, 0);
  assert.equal(a.net_salary, 2600000);
  assert.equal(a.prorate_ratio, 1);
  assert.equal(res.total, 2600000);
  assert.equal(res.warnings.length, 0);
}

// ── Masuk di tengah bulan: proporsional, hari sebelum masuk bukan mangkir ─
{
  const res = run({
    employees: [staff('b', { join_date: '2026-09-15', leave_quota: 12 })],
    logs: attend('b', '2026-09-15', '2026-09-30'),
    tracked: ['b'],
  });
  const b = item(res, 'b');
  assert.equal(b.expected_workdays, 14);
  assert.equal(b.absent_days, 0);
  assert.equal(b.leave_quota_used, 0, 'kuota cuti tidak termakan oleh hari sebelum masuk');
  assert.equal(b.basic_salary, 1400000);
  assert.equal(b.net_salary, 1400000);
  assert.match(b.notes, /proporsional 14 dari 26/);
}

// ── Keluar sebelum periode: tidak ikut. Keluar di tengah: proporsional ────
{
  const res = run({
    employees: [staff('x', { exit_date: '2026-08-31' }), staff('y', { exit_date: '2026-09-10' })],
    logs: attend('y', '2026-09-01', '2026-09-10'),
    tracked: ['x', 'y'],
  });
  assert.equal(item(res, 'x'), undefined, 'karyawan yang sudah keluar tidak digaji');
  const y = item(res, 'y');
  assert.equal(y.expected_workdays, 9);
  assert.equal(y.basic_salary, 900000);
}

// ── Profil bergaji 0 dilewati dengan peringatan ──────────────────────────
{
  const res = run({ employees: [staff('z', { basic_salary: 0 })], tracked: ['z'] });
  assert.equal(res.items.length, 0);
  assert.ok(res.warnings.some(w => w.includes('belum diisi')));
}

// ── Tumpang tindih periode ───────────────────────────────────────────────
assert.throws(
  () => run({ employees: [staff('a')], overlapping: [{ id: 'P0', pay_cycle: 'monthly', period_start: '2026-09-15', period_end: '2026-10-14', payroll_items: [] }] }),
  (e) => e.status === 409,
  'periode bulanan yang beririsan ditolak',
);
{
  const res = run({
    employees: [staff('a'), staff('b')],
    overlapping: [{ id: 'P1', pay_cycle: 'weekly', period_start: '2026-09-20', period_end: '2026-09-26', payroll_items: [{ employee_id: 'b' }] }],
    logs: attend('a', '2026-09-01', '2026-09-30'),
    tracked: ['a', 'b'],
  });
  assert.ok(item(res, 'a'));
  assert.equal(item(res, 'b'), undefined, 'karyawan di payroll lain yang beririsan tidak dibayar dua kali');
  assert.ok(res.warnings.some(w => w.includes('tidak dibayar dua kali')));
}

// ── Mingguan: gaji & cicilan kasbon dibagi per minggu ─────────────────────
{
  const WEEK = { pay_cycle: 'weekly', period_start: '2026-09-20', period_end: '2026-09-26' };
  const res = run({
    period: WEEK,
    employees: [staff('w', { pay_cycle: 'weekly' })],
    logs: attend('w', '2026-09-20', '2026-09-26'),
    loans: [{ id: 'L1', employee_id: 'w', monthly_deduction: 260000, remaining_amount: 1000000 }],
    tracked: ['w'],
  });
  const w = item(res, 'w');
  assert.equal(w.basic_salary, 600000, '6 dari 26 hari kerja September');
  assert.equal(w.loan_deduction, 60000, 'cicilan BULANAN dipotong proporsional, bukan penuh tiap minggu');
  assert.deepEqual(w._loan_plan, [{ loan_id: 'L1', amount: 60000 }]);
  assert.equal(w.net_salary, 540000);
}

// ── Batas potongan 50%: telat didahulukan, kasbon yang tidak muat ditunda ──
{
  const res = run({
    employees: [staff('c')],
    logs: attend('c', '2026-09-01', '2026-09-30', { inTime: '08:25' }),
    loans: [{ id: 'L2', employee_id: 'c', monthly_deduction: 1000000, remaining_amount: 3000000 }],
    tracked: ['c'],
  });
  const c = item(res, 'c');
  assert.equal(c.late_minutes, 650);
  assert.equal(c.late_deduction, 650000);
  assert.equal(c.loan_deduction, 650000);
  assert.equal(c.late_deduction + c.loan_deduction, 1300000, 'total potongan = 50% upah');
  assert.equal(c.net_salary, 1300000);
  assert.ok(res.warnings.some(w => w.includes('ditunda')));
}
{
  const res = run({
    s: { ...settings, lateRate: 5000 },
    employees: [staff('c')],
    logs: attend('c', '2026-09-01', '2026-09-30', { inTime: '08:25' }),
    loans: [{ id: 'L2', employee_id: 'c', monthly_deduction: 1000000, remaining_amount: 3000000 }],
    tracked: ['c'],
  });
  const c = item(res, 'c');
  assert.equal(c.late_deduction, 1300000);
  assert.equal(c.deduction_cap_waived, 1950000, 'kelebihan denda telat dibebaskan');
  assert.equal(c.loan_deduction, 0);
  assert.equal(c._loan_plan.length, 0);
  assert.equal(c.net_salary, 1300000);
}

// ── Mangkir: kuota dipakai dulu, sisanya dipotong per hari ────────────────
{
  const logs = attend('d', '2026-09-01', '2026-09-30', { skip: ['2026-09-01', '2026-09-02'] });
  const res = run({ employees: [staff('d', { leave_quota: 1 })], logs, tracked: ['d'] });
  const d = item(res, 'd');
  assert.equal(d.absent_days, 2);
  assert.equal(d.leave_quota_used, 1);
  assert.equal(d._leave_quota_days, 1);
  assert.equal(d.unpaid_absent_days, 1);
  assert.equal(d.absence_deduction, 100000);
  assert.equal(d.net_salary, 2500000);

  // Preview periode yang sudah difinalisasi: kuota yang dipakai run lama dihitung kembali
  const again = run({ employees: [staff('d', { leave_quota: 0 })], logs, tracked: ['d'], restoredQuota: new Map([['d', 1]]) });
  assert.equal(item(again, 'd').leave_quota_used, 1);
}

// ── Kasbon yang lunas oleh run lama tetap terhitung saat preview ulang ────
{
  const res = run({
    employees: [staff('a')],
    logs: attend('a', '2026-09-01', '2026-09-30'),
    loans: [{ id: 'L3', employee_id: 'a', monthly_deduction: 200000, remaining_amount: 0 }],
    restoredLoan: new Map([['L3', 200000]]),
    tracked: ['a'],
  });
  assert.equal(item(res, 'a').loan_deduction, 200000);
}

// ── Lembur, potongan mangkir tidak melebihi upah, karyawan belum dimapping ─
{
  const res = run({
    employees: [staff('a'), staff('m'), staff('u')],
    logs: attend('a', '2026-09-01', '2026-09-30'),
    overtimes: [{ employee_id: 'a', duration_hours: 3 }],
    tracked: ['a', 'm'],
  });
  const a = item(res, 'a');
  assert.equal(a.overtime_pay, 60000);
  assert.equal(a.net_salary, 2660000);
  const m = item(res, 'm');
  assert.equal(m.absent_days, 26);
  assert.equal(m.absence_deduction, 2600000, 'potongan mangkir dibatasi upah pokok');
  assert.equal(m.net_salary, 0);
  const u = item(res, 'u');
  assert.equal(u.absent_days, 0, 'tanpa mapping mesin tidak bisa dibuktikan mangkir');
  assert.equal(u.net_salary, 2600000);
  assert.ok(res.warnings.some(w => w.includes('belum dimapping')));
}

// ── Tenaga borongan ──────────────────────────────────────────────────────
{
  const pw = (id, emp, date, qty, tarif, extra = {}) => ({
    id, employee_id: emp, work_date: date, pekerjaan: 'Pasang neonbox', satuan: 'unit',
    qty, tarif, total: Math.round(qty * tarif), status: 'approved', ...extra,
  });
  const piece = (id, over = {}) => staff(id, { pay_basis: 'piece', basic_salary: 5000000, allowance: 300000, ...over });
  const res = run({
    employees: [piece('p'), piece('q'), staff('s')],
    pieceWorks: [
      pw('W1', 'p', '2026-09-03', 4, 150000),
      pw('W2', 'p', '2026-08-28', 2.5, 100000), // susulan periode lalu
      pw('W3', 'p', '2026-10-02', 1, 999999),   // setelah periode: tidak ikut
      pw('W4', 's', '2026-09-10', 1, 200000),   // karyawan bergaji: ditambahkan
      pw('W5', 'p', '2026-09-05', 1, 50000, { status: 'pending' }),
    ],
    pendingPieceWorks: 1,
    logs: attend('s', '2026-09-01', '2026-09-30'),
    overtimes: [{ employee_id: 'p', duration_hours: 2 }],
    loans: [{ id: 'LP', employee_id: 'p', monthly_deduction: 1000000, remaining_amount: 1000000 }],
    tracked: ['s'],
  });
  const p = item(res, 'p');
  assert.equal(p.basic_salary, 0, 'pekerja borongan tidak dibayar gaji pokok');
  assert.equal(p.allowance, 0);
  assert.equal(p.spk_incentives, 850000, '4×150rb + 2,5×100rb; pending & sesudah periode tidak ikut');
  assert.equal(p.overtime_pay, 40000);
  assert.equal(p.absent_days, 0, 'tidak ada mangkir untuk borongan walau tanpa log');
  assert.equal(p.absence_deduction, 0);
  assert.equal(p.attendance_reward, 0);
  assert.deepEqual(p._piece_work_ids, ['W2', 'W1']);
  assert.equal(p.loan_deduction, 445000, 'kasbon tetap kena batas potongan 50% dari upah borongan');
  assert.equal(p.net_salary, 445000);
  assert.match(p.notes, /Borongan 2 pekerjaan Rp850\.000 \(1 susulan sebelum 2026-09-01\)/);
  assert.match(p.notes, /2026-08-28 Pasang neonbox — 2,5 unit × Rp100\.000 = Rp250\.000/);
  assert.equal(p.attendance_details.pay_basis, 'piece');
  assert.equal(p.attendance_details.piece_works.length, 2);
  assert.equal(item(res, 'q'), undefined, 'pekerja borongan tanpa pekerjaan tidak dibuatkan slip');
  const s = item(res, 's');
  assert.equal(s.basic_salary, 2600000);
  assert.equal(s.spk_incentives, 200000);
  assert.equal(s.net_salary, 2800000);
  assert.ok(res.warnings.some(w => /1 pekerjaan borongan .* menunggu persetujuan/.test(w)));

  const jurnal = payrollAccrualLines(res.items, SEP);
  assert.equal(jurnal.reduce((t, l) => t + l.debit, 0), jurnal.reduce((t, l) => t + l.kredit, 0));
}
{
  // Bergaji 0 + punya borongan → diingatkan mengubah dasar upah
  const res = run({
    employees: [staff('z', { basic_salary: 0 })],
    pieceWorks: [{ id: 'WZ', employee_id: 'z', work_date: '2026-09-02', pekerjaan: 'Las', satuan: 'titik', qty: 3, tarif: 10000, total: 30000, status: 'approved' }],
  });
  assert.equal(res.items.length, 0);
  assert.ok(res.warnings.some(w => w.includes('Ubah dasar upah ke Borongan')));
}
{
  // Sudah keluar sebelum periode tapi masih punya borongan disetujui → diperingatkan
  const res = run({
    employees: [staff('k', { pay_basis: 'piece', exit_date: '2026-08-20' })],
    pieceWorks: [{ id: 'WK', employee_id: 'k', work_date: '2026-08-15', pekerjaan: 'Las', satuan: 'titik', qty: 1, tarif: 10000, total: 10000, status: 'approved' }],
  });
  assert.equal(res.items.length, 0);
  assert.ok(res.warnings.some(w => w.includes('belum terbayar')));
}

// ── Jurnal pengakuan beban selalu seimbang ───────────────────────────────
{
  const lines = payrollAccrualLines([
    { net_salary: 1300000, loan_deduction: 650000 },
    { net_salary: 2600000, loan_deduction: 0 },
  ], SEP);
  const debit = lines.reduce((s, l) => s + l.debit, 0);
  const kredit = lines.reduce((s, l) => s + l.kredit, 0);
  assert.equal(debit, kredit);
  assert.equal(debit, 4550000);
  assert.deepEqual(lines.map(l => l.coa_kode), ['5-4001', '1-1500', '2-1004']);
  assert.deepEqual(payrollAccrualLines([{ net_salary: 0, loan_deduction: 0 }], SEP), []);
}

// ── Helper periode & hari kerja ──────────────────────────────────────────
{
  const workdayCount = (a, b) => workDates(a, b, settings).length;
  // Minggu 30 Agu – Sabtu 5 Sep: 1/26 hari kerja Agustus + 5/26 September
  assert.equal(Math.round(prorateMonthly(2600000, '2026-08-30', '2026-09-05', workdayCount)), 600000);
  assert.equal(prorateMonthly(0, '2026-09-01', '2026-09-30', workdayCount), 0);

  assert.equal(countWorkdays('2026-09-01', '2026-09-30', 6), 26);
  assert.equal(isRoutineWorkday(0, 6), false);
  assert.equal(isRoutineWorkday(6, 6), true);
  assert.equal(isRoutineWorkday(6, 5), false);
  assert.equal(isRoutineWorkday(4, 4), true);
  assert.equal(isRoutineWorkday(5, 4), false);
  assert.equal(isRoutineWorkday(0, 7), true);

  assert.deepEqual(
    resolvePeriod({ pay_cycle: 'weekly', period_start: '2026-09-20', period_end: '2026-09-26' }),
    { pay_cycle: 'weekly', period_start: '2026-09-20', period_end: '2026-09-26' },
  );
  assert.throws(() => resolvePeriod({ period_start: '2026-09-31', period_end: '2026-10-01' }), /tidak valid/);
  assert.throws(() => resolvePeriod({ period_start: '2026-09-10', period_end: '2026-09-01' }), /sebelum/);
  assert.throws(() => resolvePeriod({ period_start: '2026-01-01', period_end: '2026-12-31' }), /maksimal/);
  assert.deepEqual(resolvePeriod({ month: 2, year: 2026 }), { pay_cycle: 'monthly', period_start: '2026-02-01', period_end: '2026-02-28' });
  assert.throws(() => resolvePeriod({ month: 13, year: 2026 }), /Bulan/);
}

// ── Patch parameter: hanya field yang dikirim ─────────────────────────────
{
  assert.deepEqual(buildPayrollSettingsPatch({ attendance_grace_minutes: 15 }), { patch: { attendance_grace_minutes: 15 } });
  assert.deepEqual(buildPayrollSettingsPatch({ attendance_absence_consumes_leave: false }).patch, { attendance_absence_consumes_leave: false });
  assert.equal(buildPayrollSettingsPatch({ overtime_max_hours_per_day: 3.25 }).patch.overtime_max_hours_per_day, 3.3);
  assert.ok(buildPayrollSettingsPatch({}).error);
  assert.ok(buildPayrollSettingsPatch({ attendance_absence_consumes_leave: 'ya' }).error, 'boolean harus boolean, bukan string');
  assert.ok(buildPayrollSettingsPatch({ payroll_workdays_per_week: 8 }).error);
  assert.ok(buildPayrollSettingsPatch({ payroll_max_deduction_pct: 101 }).error);
  assert.ok(buildPayrollSettingsPatch({ attendance_start_time: '8:00' }).error);
}

console.log('Payroll compute tests passed.');
