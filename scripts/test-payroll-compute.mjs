// Uji perhitungan payroll murni (tanpa DB).
//   node scripts/test-payroll-compute.mjs
import assert from 'node:assert/strict';
import { computePayrollItems, payrollAccrualLines, potonganKasbonPerGajian } from '../worker/modules/payroll-compute.js';
import { caraPotong, cekKasbonBaru, gajiSatuPeriode, plafonKasbon } from '../worker/modules/kasbon-aturan.js';
import { toAmount } from '../worker/modules/hr-common.js';
import {
  attendanceWindow,
  buildPayrollSettingsPatch,
  countWorkdays,
  isRoutineWorkday,
  mapPayrollSettings,
  monthlyPeriod,
  payrollSettingsResponse,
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
// Mesin hidup: tiap hari kerja ada tap dari PIN yang belum dimapping (penjaga no_data).
const machineAlive = (from, to, s = settings) => workDates(from, to, s).map(d => ({ employee_id: null, punch_time: wib(d, '06:30') }));
const run = ({ tracked = [], period = SEP, s = settings, logs = [], machineDown = false, attendance = null, ...rest }) =>
  computePayrollItems({
    period, settings: s, today: TODAY, trackedEmployeeIds: new Set(tracked), attendance,
    logs: machineDown ? logs : [...logs, ...machineAlive(attendance?.from || period.period_start, attendance?.to || period.period_end, s)],
    ...rest,
  });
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

// ── Tagihan ganti rugi (25 Nov 2026): dipotong seperti kasbon + catatan untuk apa ──
{
  const WEEK = { pay_cycle: 'weekly', period_start: '2026-09-20', period_end: '2026-09-26' };
  const res = run({
    period: WEEK,
    employees: [staff('g', { pay_cycle: 'weekly' })],
    logs: attend('g', '2026-09-20', '2026-09-26'),
    loans: [
      { id: 'GR', employee_id: 'g', jenis: 'ganti_rugi', notes: 'Sticker rusak INV-1', total_amount: 178500, monthly_deduction: 178500, remaining_amount: 178500 },
    ],
    tracked: ['g'],
  });
  const g = item(res, 'g');
  assert.equal(g.loan_deduction, 178500, 'lunas di gajian berikutnya, juga mingguan');
  assert.deepEqual(g._loan_plan, [{ loan_id: 'GR', amount: 178500 }]);
  assert.ok(g.notes.includes('Potongan ganti rugi Rp178.500 — Sticker rusak INV-1'), g.notes);
  assert.equal(g.net_salary, 600000 - 178500);
  // Melebihi batas 50%: sisanya disebut di catatan dan dipotong berikutnya
  const besar = run({
    period: WEEK,
    employees: [staff('g', { pay_cycle: 'weekly' })],
    logs: attend('g', '2026-09-20', '2026-09-26'),
    loans: [{ id: 'GR2', employee_id: 'g', jenis: 'ganti_rugi', notes: 'Akrilik pecah', total_amount: 500000, monthly_deduction: 500000, remaining_amount: 500000 }],
    tracked: ['g'],
  });
  const b = item(besar, 'g');
  assert.equal(b.loan_deduction, 300000, 'batas potongan 50% dari 600rb');
  assert.ok(b.notes.includes('Potongan ganti rugi Rp300.000 — Akrilik pecah (sisa Rp200.000 dipotong berikutnya)'), b.notes);
  // Kasbon biasa tidak diberi catatan ganti rugi
  const kasbon = run({
    period: WEEK,
    employees: [staff('g', { pay_cycle: 'weekly' })],
    logs: attend('g', '2026-09-20', '2026-09-26'),
    loans: [{ id: 'K1', employee_id: 'g', total_amount: 100000, monthly_deduction: 100000, remaining_amount: 100000 }],
    tracked: ['g'],
  });
  assert.equal(item(kasbon, 'g').loan_deduction, 100000);
  assert.ok(!String(item(kasbon, 'g').notes || '').includes('ganti rugi'));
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
  assert.ok(res.warnings.some(w => w.includes('belum ada tap')));
}

// ── Tap pertama di tengah periode: hari sebelumnya bukan mangkir (audit 9 Okt 2026) ──
{
  // Mesin mulai dipakai 15 Sep. Dulu cukup "punya mapping PIN" → 1–14 Sep terhitung mangkir
  // (12 hari kerja), potongan menghabiskan setengah gaji.
  const res = computePayrollItems({
    period: SEP, settings, today: TODAY,
    employees: [staff('t'), staff('n')],
    logs: attend('t', '2026-09-15', '2026-09-30'),
    trackedEmployeeIds: new Map([['t', '2026-09-15']]),
  });
  const t = item(res, 't');
  assert.equal(t.absent_days, 0, 'sebelum tap pertama = untracked, bukan mangkir');
  assert.equal(t.absence_deduction, 0);
  assert.equal(t.net_salary, 2600000);
  assert.ok(res.warnings.some(w => w.includes('tap mesin pertama 2026-09-15')));
  // Sesudah tap pertama, hari kosong tetap mangkir
  const gap = computePayrollItems({
    period: SEP, settings, today: TODAY,
    employees: [staff('t')],
    logs: attend('t', '2026-09-15', '2026-09-30', { skip: ['2026-09-21'] }).concat(machineAlive('2026-09-01', '2026-09-30')),
    trackedEmployeeIds: new Map([['t', '2026-09-15']]),
  });
  assert.equal(item(gap, 't').absent_days, 1);
  // Karyawan dengan mapping tapi tanpa tap sama sekali (tidak ada di Map) = tidak dilacak
  const n = item(res, 'n');
  assert.equal(n.absent_days, 0);
  assert.equal(n.net_salary, 2600000);
}

// ── Pulang cepat: ditandai, menggugurkan reward, TIDAK memotong gaji ─────
{
  const s = mapPayrollSettings({
    payroll_workdays_per_week: 6, attendance_start_time: '08:00', attendance_end_time: '17:00',
    attendance_late_deduction_per_minute: 1000, attendance_punctual_reward: 100000, attendance_punctual_min_days: 1,
  });
  const early = attend('e', '2026-09-01', '2026-09-30', { s, skip: ['2026-09-10'] })
    .concat([{ employee_id: 'e', punch_time: wib('2026-09-10', '07:55') }, { employee_id: 'e', punch_time: wib('2026-09-10', '15:30') }]);
  const res = run({ employees: [staff('e'), staff('f')], logs: early.concat(attend('f', '2026-09-01', '2026-09-30', { s })), tracked: ['e', 'f'], s });
  const e = item(res, 'e');
  assert.equal(e.present_days, 26, 'pulang cepat tetap hadir');
  assert.equal(e.attendance_deduction, 0, 'tidak ada potongan');
  assert.equal(e.attendance_reward, 0, 'reward gugur');
  const day = e.attendance_details.days.find(d => d.date === '2026-09-10');
  assert.equal(day.early_leave_minutes, 90);
  assert.equal(item(res, 'f').attendance_reward, 100000, 'pulang tepat waktu tetap dapat reward');
  // Jam pulang kosong = aturan mati
  const off = run({ employees: [staff('e')], logs: early, tracked: ['e'], s: mapPayrollSettings({ attendance_punctual_reward: 100000 }) });
  assert.equal(item(off, 'e').attendance_reward, 100000);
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

// ── Audit 10 Okt 2026 ────────────────────────────────────────────────────

// Bulanan wajib sebulan penuh (dulu 1–10 Okt membayar gaji sebulan)
{
  assert.throws(() => resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-10' }), /satu bulan kalender/);
  assert.throws(() => resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-10' }, 25), /tanggal 26 bulan lalu s\/d 25/);
  assert.throws(() => resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-09-20', period_end: '2026-10-25' }, 25), /periode penuh/);
  assert.deepEqual(resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' }),
    { pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' });
  const OKT = { pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' };
  assert.deepEqual(attendanceWindow(OKT, 25), { from: '2026-09-26', to: '2026-10-25' }, 'payroll lama berperiode bulan kalender');
  assert.deepEqual(attendanceWindow({ ...OKT, period_start: '2026-01-01', period_end: '2026-01-31' }, 25), { from: '2025-12-26', to: '2026-01-25' });
  assert.deepEqual(attendanceWindow(OKT, null), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(attendanceWindow({ pay_cycle: 'weekly', period_start: '2026-10-04', period_end: '2026-10-10' }, 25), { from: '2026-10-04', to: '2026-10-10' });
  assert.equal(mapPayrollSettings({ payroll_cutoff_day: 25 }).cutoffDay, 25);
  assert.equal(mapPayrollSettings({ payroll_cutoff_day: 31 }).cutoffDay, null);
  assert.equal(mapPayrollSettings({}).cutoffDay, null);
  assert.deepEqual(buildPayrollSettingsPatch({ payroll_cutoff_day: 25 }).patch, { payroll_cutoff_day: 25 });
  assert.deepEqual(buildPayrollSettingsPatch({ payroll_cutoff_day: '' }).patch, { payroll_cutoff_day: null });
  assert.ok(buildPayrollSettingsPatch({ payroll_cutoff_day: 29 }).error);
}

// Periode gaji bulanan 26 bulan lalu – 25 (pemilik 31 Okt 2026): gaji Oktober = 26 Sep–25 Okt
{
  assert.deepEqual(monthlyPeriod('2026-10-01', 25), { from: '2026-09-26', to: '2026-10-25' });
  assert.deepEqual(monthlyPeriod('2026-01', 25), { from: '2025-12-26', to: '2026-01-25' });
  assert.deepEqual(monthlyPeriod('2026-03-01', 28), { from: '2026-03-01', to: '2026-03-28' }, 'Feb 28 hari: tidak bolong/tumpang tindih');
  assert.deepEqual(monthlyPeriod('2026-10-01', null), { from: '2026-10-01', to: '2026-10-31' });
  const P = { pay_cycle: 'monthly', period_start: '2026-09-26', period_end: '2026-10-25' };
  assert.deepEqual(resolvePeriod({ pay_cycle: 'monthly', month: 10, year: 2026 }, 25), P);
  assert.deepEqual(resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-09-26', period_end: '2026-10-25' }, 25), P);
  assert.deepEqual(resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' }, 25), P, 'klien lama mengirim bulan kalender');
  assert.deepEqual(resolvePeriod({ pay_cycle: 'monthly', period_start: '2026-09-26', period_end: '2026-10-25' }), P, 'payroll tersimpan tetap dikenali walau tanggal tutup dikosongkan');
  assert.deepEqual(resolvePeriod({ pay_cycle: 'weekly', period_start: '2026-10-25', period_end: '2026-10-31' }, 25),
    { pay_cycle: 'weekly', period_start: '2026-10-25', period_end: '2026-10-31' }, 'mingguan tidak berubah');
  assert.deepEqual(attendanceWindow(P, 25), { from: '2026-09-26', to: '2026-10-25' }, 'absensi = periode gaji');

  // Masuk 23 Okt: gaji Oktober prorata 23–25 Okt (3 hari kerja), bukan 23–31 Okt
  const res = run({
    period: P, today: '2026-10-25', employees: [staff('j', { join_date: '2026-10-23' })],
    logs: attend('j', '2026-10-23', '2026-10-24'), tracked: ['j'],
  });
  const j = item(res, 'j');
  const periodWorkdays = workDates(P.period_start, P.period_end, settings).length;
  assert.equal(res.workdays, periodWorkdays);
  assert.equal(j.expected_workdays, 2, '23 & 24 Okt (25 Okt = Minggu)');
  assert.equal(j.basic_salary, Math.round(2600000 * 2 / periodWorkdays));
  assert.equal(j.absent_days, 0);
}

// Payroll custom (pemilik 22 Des 2026): tanggal dari–sampai bulanan bebas, hanya dengan custom: true
{
  const DES = { pay_cycle: 'monthly', period_start: '2026-11-26', period_end: '2026-12-23' };
  assert.deepEqual(resolvePeriod({ ...DES, custom: true }, 25), DES);
  assert.throws(() => resolvePeriod(DES, 25), /periode penuh/, 'tanpa custom tetap ditolak');
  assert.throws(() => resolvePeriod({ ...DES, custom: 'ya' }, 25), /periode penuh/);
  assert.throws(() => resolvePeriod({ ...DES, period_end: '2026-11-20', custom: true }, 25), /sebelum/);
  assert.throws(() => resolvePeriod({ ...DES, period_end: '2027-03-01', custom: true }, 25), /maksimal/);
}

// Payroll lama (10–31 Okt 2026): gaji = bulan kalender, absensi 26 Agt – 25 Sep
{
  const attendance = { from: '2026-08-26', to: '2026-09-25' };
  const today = '2026-09-25';
  const attWorkdays = workDates(attendance.from, attendance.to, settings).length;
  const logs = attend('m', attendance.from, '2026-09-24', { skip: ['2026-08-27', '2026-09-07'] })
    .concat([{ employee_id: 'm', punch_time: wib('2026-09-25', '07:58') }]); // tgl 25: baru tap masuk
  const res = run({
    attendance, today, logs, tracked: ['m'],
    employees: [staff('m', { leave_quota: 0 })],
    overtimes: [{ employee_id: 'm', date: '2026-08-28', duration_hours: 2 }],   // di rentang absensi → dibayar
  });
  const m = item(res, 'm');
  assert.equal(attWorkdays, 27);
  assert.equal(m.basic_salary, 2600000, 'gaji sebulan penuh (dibayar di muka)');
  assert.equal(m.absent_days, 2, 'mangkir 27 Agt & 7 Sep dari rentang absensi');
  assert.equal(m.absence_deduction, Math.round(2 * 2600000 / attWorkdays), 'tarif harian = gaji ÷ hari kerja rentang absensi');
  assert.equal(m.overtime_pay, 40000);
  assert.equal(m.net_salary, 2600000 - m.absence_deduction + 40000);
  const tgl25 = m.attendance_details.days.find(d => d.date === '2026-09-25');
  assert.equal(tgl25.status, 'present', 'tgl 25 sedang berjalan — bukan incomplete');
  assert.equal(res.attendance.from, '2026-08-26');
}

// Mesin/agent mati: tidak ada mangkir, kuota tidak terpakai, peringatan menyebut tanggalnya
{
  const logs = attend('o', '2026-09-01', '2026-09-30', { skip: ['2026-09-07', '2026-09-08', '2026-09-09'] });
  const res = run({ employees: [staff('o', { leave_quota: 12 })], logs, tracked: ['o'], machineDown: true });
  const o = item(res, 'o');
  assert.equal(o.absent_days, 0);
  assert.equal(o.leave_quota_used, 0);
  assert.equal(o.net_salary, 2600000);
  assert.ok(res.warnings.some(w => w.includes('2026-09-07, 2026-09-08, 2026-09-09')));
  // Mesin hidup (orang lain tap) → tetap mangkir
  const hidup = run({ employees: [staff('o', { leave_quota: 12 })], logs, tracked: ['o'] });
  assert.equal(item(hidup, 'o').absent_days, 3);
  // Dilacak tapi 0 tap di rentang ini (PIN salah) → peringatan
  const nol = run({ employees: [staff('z')], logs: [], tracked: ['z'] });
  assert.ok(nol.warnings.some(w => w.includes('tidak ada satu pun tap')));
}

// Kasbon dicairkan sesudah akhir periode tidak dipotong di periode itu
{
  const res = run({
    employees: [staff('k')], logs: attend('k', '2026-09-01', '2026-09-30'), tracked: ['k'],
    loans: [
      { id: 'L-sep', employee_id: 'k', monthly_deduction: 300000, remaining_amount: 900000, disbursed_on: '2026-09-10', created_at: '2026-09-10T03:00:00Z' },
      { id: 'L-nov', employee_id: 'k', monthly_deduction: 500000, remaining_amount: 1000000, disbursed_on: '2026-10-02', created_at: '2026-10-02T03:00:00Z' },
    ],
  });
  assert.deepEqual(item(res, 'k')._loan_plan, [{ loan_id: 'L-sep', amount: 300000 }]);
}

// Karyawan keluar: sisa kasbon ditagih penuh (dalam batas %), SPKL sesudah keluar tidak dibayar
{
  const res = run({
    employees: [staff('x', { exit_date: '2026-09-20' })],
    logs: attend('x', '2026-09-01', '2026-09-20'), tracked: ['x'],
    loans: [{ id: 'L-x', employee_id: 'x', monthly_deduction: 200000, remaining_amount: 2000000, created_at: '2026-08-01T03:00:00Z' }],
    overtimes: [
      { employee_id: 'x', date: '2026-09-15', duration_hours: 1 },
      { employee_id: 'x', date: '2026-09-25', duration_hours: 5 },   // sesudah keluar
    ],
  });
  const x = item(res, 'x');
  assert.equal(x.overtime_hours, 1);
  const cap = Math.floor((x.basic_salary + x.allowance + x.overtime_pay) * 0.5);
  assert.equal(x.loan_deduction, cap, 'sisa kasbon dipotong sampai batas 50%');
  assert.ok(res.warnings.some(w => w.includes('keluar 2026-09-20') && w.includes('tagih langsung')));
  // Keluar sesudah akhir rentang absensi (bulanan tgl 25): peringatan absensi belum terhitung
  const OKT = { pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' };
  const late = run({
    period: OKT, attendance: { from: '2026-09-26', to: '2026-10-25' }, today: '2026-10-25',
    employees: [staff('y', { exit_date: '2026-10-28' })], logs: attend('y', '2026-09-26', '2026-10-24'), tracked: ['y'],
  });
  assert.ok(late.warnings.some(w => w.includes('keluar 2026-10-28') && w.includes('belum terhitung')));
}

// ── Aturan pemilik 28 Okt 2026: lembur dari tombol Lembur mesin (gaji pokok ÷ hari kerja ×
// 8 jam), tunjangan absensi −25rb per telat, telat dari 08.15 Rp300/menit ───────────────────
{
  const R = mapPayrollSettings({
    overtime_rate_per_hour: 20000, payroll_workdays_per_week: 6, attendance_start_time: '08:15',
    attendance_grace_minutes: 0, attendance_late_deduction_per_minute: 300, attendance_absence_consumes_leave: true,
    attendance_punctual_reward: 100000, attendance_punctual_min_days: 1, attendance_punctual_late_cut: 25000,
    payroll_max_deduction_pct: 50, overtime_max_hours_per_day: 4,
    overtime_start_time: '17:00:00', payroll_hours_per_day: 8,
  });
  assert.equal(R.overtimeStart, '17:00');
  assert.equal(R.hoursPerDay, 8);
  assert.equal(R.punctualLateCut, 25000);
  const special = ['2026-09-07', '2026-09-08', '2026-09-09'];
  const logs = [
    ...attend('m', '2026-09-01', '2026-09-30', { inTime: '08:10', skip: special, s: R }),
    { employee_id: 'm', punch_time: wib('2026-09-07', '08:05') }, { employee_id: 'm', punch_time: wib('2026-09-07', '18:45'), status: '5' },
    { employee_id: 'm', punch_time: wib('2026-09-08', '08:05') }, { employee_id: 'm', punch_time: wib('2026-09-08', '17:30'), status: '5' },
    { employee_id: 'm', punch_time: wib('2026-09-09', '08:16') }, { employee_id: 'm', punch_time: wib('2026-09-09', '19:00'), status: '1' },
  ];
  const res = run({
    s: R, employees: [staff('m')], logs, tracked: ['m'],
    overtimes: [{ id: 'spkl-1', employee_id: 'm', duration_hours: 3, date: '2026-09-10' }],
  });
  const m = item(res, 'm');
  // Pemilik 7 Nov 2026: SPKL yang disetujui ikut dibayar dengan tarif lembur mesin (lembur di
  // lokasi pemasangan tidak bisa tap mesin). 18.45 = 2 jam + 17.30 = 1 jam; Pulang 19.00 bukan
  // lembur; SPKL 10 Sep 3 jam.
  assert.equal(m.overtime_hours, 6, 'mesin 3 jam + SPKL 3 jam');
  assert.equal(m.overtime_pay, 75000, '2.600.000 ÷ (26 hari × 8 jam) = 12.500/jam × 6');
  assert.ok(m.notes.includes('Lembur 6 jam (mesin 3 jam + SPKL 3 jam)'), m.notes);
  assert.equal(m.late_minutes, 1);
  assert.equal(m.late_deduction, 300);
  assert.equal(m.attendance_reward, 75000);
  assert.equal(m.net_salary, 2600000 + 75000 + 75000 - 300);
  assert.ok(!res.warnings.some(w => w.includes('SPKL disetujui')), 'SPKL dibayar → tanpa peringatan "tidak dibayar"');

  // Hari yang punya tap Lembur DAN SPKL: dihitung yang terbesar, tidak dijumlah
  const tumpuk = item(run({
    s: R, employees: [staff('m')], logs, tracked: ['m'],
    overtimes: [{ id: 'spkl-2', employee_id: 'm', duration_hours: 3, date: '2026-09-07' }, { id: 'spkl-3', employee_id: 'm', duration_hours: 1, date: '2026-09-08' }],
  }), 'm');
  assert.equal(tumpuk.overtime_hours, 4, '7 Sep: mesin 2 vs SPKL 3 → 3; 8 Sep: mesin 1 vs SPKL 1 → 1');
  assert.ok(tumpuk.notes.includes('2 hari ada tap Lembur dan SPKL sekaligus'), tumpuk.notes);

  // Snapshot payroll sebelum aturan ini (tanpa spklMesin): SPKL tetap tidak dibayar
  const lama = run({
    s: { ...R, spklMesin: false }, employees: [staff('m')], logs, tracked: ['m'],
    overtimes: [{ id: 'spkl-1', employee_id: 'm', duration_hours: 3, date: '2026-09-10' }],
  });
  assert.equal(item(lama, 'm').overtime_hours, 3);
  assert.equal(item(lama, 'm').overtime_pay, 37500);
  assert.ok(lama.warnings.some(w => w.includes('SPKL disetujui') && w.includes('tidak dibayar')));

  // Tunjangan absensi dimatikan di profil (mis. masa training): reward 0 + catatan
  const training = item(run({ s: R, employees: [staff('m', { tunjangan_absensi: false })], logs, tracked: ['m'] }), 'm');
  assert.equal(training.attendance_reward, 0);
  assert.ok(training.notes.includes('Tanpa tunjangan absensi'), training.notes);
  assert.equal(item(run({ s: R, employees: [staff('m', { tunjangan_absensi: true })], logs, tracked: ['m'] }), 'm').attendance_reward, 75000);

  // Rentang absensi melintasi dua bulan: tarif ikut bulan tanggal lembur
  assert.equal(countWorkdays('2026-10-01', '2026-10-31', 6), 27);
  const OKT = { pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' };
  const att = { from: '2026-09-26', to: '2026-10-25' };
  const cross = run({
    s: R, period: OKT, attendance: att, today: '2026-10-26', employees: [staff('n')], tracked: ['n'],
    logs: [
      ...attend('n', att.from, att.to, { inTime: '08:00', skip: ['2026-09-28', '2026-10-05'], s: R }),
      { employee_id: 'n', punch_time: wib('2026-09-28', '08:00') }, { employee_id: 'n', punch_time: wib('2026-09-28', '17:40'), status: '5' },
      { employee_id: 'n', punch_time: wib('2026-10-05', '08:00') }, { employee_id: 'n', punch_time: wib('2026-10-05', '17:40'), status: '5' },
    ],
  });
  assert.equal(item(cross, 'n').overtime_pay, Math.round(2600000 / (26 * 8) + 2600000 / (27 * 8)));

  // Karyawan mingguan: tunjangan ¼ per minggu (25rb); telat sekali dalam seminggu = 0
  const WEEK = { pay_cycle: 'weekly', period_start: '2026-09-21', period_end: '2026-09-26' };
  const weekly = (masuk) => item(run({
    s: R, period: WEEK, employees: [staff('w', { pay_cycle: 'weekly' })], tracked: ['w'],
    logs: attend('w', WEEK.period_start, WEEK.period_end, { inTime: masuk, s: R }),
  }), 'w');
  assert.equal(weekly('08:10').attendance_reward, 25000);
  assert.equal(weekly('08:20').attendance_reward, 0, 'telat di minggu itu menghabiskan jatahnya');

  // Tanpa jam mulai lembur: cara lama (SPKL × tarif tetap), tombol Lembur di mesin diabaikan
  const old = run({
    s: { ...R, overtimeStart: null }, employees: [staff('m')], logs, tracked: ['m'],
    overtimes: [{ id: 'spkl-1', employee_id: 'm', duration_hours: 3, date: '2026-09-10' }],
  });
  assert.equal(item(old, 'm').overtime_hours, 3);
  assert.equal(item(old, 'm').overtime_pay, 60000);
}

// ── Tarif harian (keputusan pemilik 28 Okt 2026): upah = tarif × hari kerja, pas tiap bulan ──
{
  const R = mapPayrollSettings({
    overtime_rate_per_hour: 20000, payroll_workdays_per_week: 6, attendance_start_time: '08:15',
    attendance_grace_minutes: 0, attendance_late_deduction_per_minute: 300, attendance_absence_consumes_leave: true,
    attendance_punctual_reward: 100000, attendance_punctual_min_days: 1, attendance_punctual_late_cut: 25000,
    payroll_max_deduction_pct: 50, overtime_max_hours_per_day: 4,
    overtime_start_time: '17:00:00', payroll_hours_per_day: 8,
  });
  const harian = (id, over = {}) => staff(id, { basic_salary: 0, daily_rate: 75000, pay_cycle: 'weekly', ...over });
  const week = (from, to) => ({ pay_cycle: 'weekly', period_start: from, period_end: to });
  const runWeek = (p, emp, opts = {}) => run({
    s: R, period: p, employees: [emp], tracked: [emp.id], today: '2026-12-01',
    logs: attend(emp.id, p.period_start, p.period_end, { inTime: '08:10', s: R, skip: opts.skip || [] }), ...opts.rest,
  });

  // November 25 hari kerja, Oktober 27: dulu gaji bulanan ÷ hari kerja → upah seminggu penuh beda tiap bulan
  assert.equal(countWorkdays('2026-11-01', '2026-11-30', 6), 25);
  const nov = item(runWeek(week('2026-11-02', '2026-11-07'), harian('h')), 'h');
  const okt = item(runWeek(week('2026-10-19', '2026-10-24'), harian('h')), 'h');
  assert.equal(nov.basic_salary, 450000, '75.000 × 6 hari');
  assert.equal(okt.basic_salary, 450000, 'tarif harian tidak bergeser per bulan');
  assert.equal(nov.attendance_reward, 25000, 'tunjangan absensi mingguan tetap berlaku');
  assert.equal(nov.net_salary, 475000);
  assert.ok(nov.notes.includes('Upah harian Rp75.000 × 6 hari kerja'), nov.notes);

  // Profil gaji pokok 0 + tarif harian tidak dilewati
  const skip = runWeek(week('2026-11-02', '2026-11-07'), harian('h'));
  assert.ok(!skip.warnings.some(w => w.includes('belum diisi')), skip.warnings.join('\n'));

  // Mangkir: dipotong pas satu tarif
  const bolos = item(runWeek(week('2026-11-02', '2026-11-07'), harian('h'), { skip: ['2026-11-04'] }), 'h');
  assert.equal(bolos.absence_deduction, 75000);
  assert.equal(bolos.attendance_reward, 0, 'mangkir menghapus tunjangan');
  assert.equal(bolos.net_salary, 375000);

  // No work no pay (pemilik 28 Okt 2026): kuota cuti tidak menutup mangkir pekerja harian
  const adaKuota = item(runWeek(week('2026-11-02', '2026-11-07'), harian('h', { leave_quota: 3 }), { skip: ['2026-11-04'] }), 'h');
  assert.equal(adaKuota.leave_quota_used, 0);
  assert.equal(adaKuota.absence_deduction, 75000);

  // …sakit/izin/cuti yang disetujui juga tidak dibayar, dan tunjangan minggu itu hilang
  for (const leave_type of ['sick', 'permission', 'annual', 'unpaid']) {
    const cuti = item(runWeek(week('2026-11-02', '2026-11-07'), harian('h', { leave_quota: 3 }), {
      skip: ['2026-11-04'],
      rest: { leaves: [{ employee_id: 'h', status: 'approved', leave_type, start_date: '2026-11-04', end_date: '2026-11-04' }] },
    }), 'h');
    assert.equal(cuti.absence_deduction, 75000, `${leave_type}: satu tarif dipotong`);
    assert.equal(cuti.attendance_reward, 0, `${leave_type}: tunjangan minggu itu hilang`);
    assert.equal(cuti.leave_quota_used, 0);
    assert.equal(cuti.net_salary, 375000);
    if (leave_type !== 'unpaid') assert.ok(cuti.notes.includes('No work no pay: 1 hari cuti/sakit/izin tidak dibayar'), cuti.notes);
  }
  // Pembanding: karyawan bulanan yang sakit tetap dibayar penuh & tunjangan ¼ tetap
  const bulananSakit = item(runWeek(week('2026-11-02', '2026-11-07'), staff('m2', { pay_cycle: 'weekly', basic_salary: 2500000 }), {
    skip: ['2026-11-04'],
    rest: { leaves: [{ employee_id: 'm2', status: 'approved', leave_type: 'sick', start_date: '2026-11-04', end_date: '2026-11-04' }] },
  }), 'm2');
  assert.equal(bulananSakit.absence_deduction, 0);
  assert.equal(bulananSakit.attendance_reward, 25000);

  // Libur di kalender tidak dibayar (dan bukan mangkir)
  const libur = item(runWeek(week('2026-11-02', '2026-11-07'), harian('h'), {
    rest: { calendar: [{ calendar_date: '2026-11-03', day_type: 'holiday' }] },
  }), 'h');
  assert.equal(libur.basic_salary, 375000);
  assert.equal(libur.absence_deduction, 0);

  // Masuk di tengah minggu: hanya hari sejak tanggal masuk
  const baru = item(runWeek(week('2026-11-02', '2026-11-07'), harian('h', { join_date: '2026-11-04' })), 'h');
  assert.equal(baru.basic_salary, 300000, 'Rabu–Sabtu = 4 hari');

  // Lembur mesin: tarif harian ÷ 8 jam = 9.375/jam
  const lembur = item(run({
    s: R, period: week('2026-11-02', '2026-11-07'), employees: [harian('h')], tracked: ['h'], today: '2026-12-01',
    logs: [
      ...attend('h', '2026-11-02', '2026-11-07', { inTime: '08:10', s: R, skip: ['2026-11-05'] }),
      { employee_id: 'h', punch_time: wib('2026-11-05', '08:00') }, { employee_id: 'h', punch_time: wib('2026-11-05', '18:45'), status: '5' },
    ],
  }), 'h');
  assert.equal(lembur.overtime_hours, 2);
  assert.equal(lembur.overtime_pay, 18750);
  assert.ok(lembur.notes.includes('tarif harian ÷ 8 jam'), lembur.notes);

  // Siklus bulanan + rentang absensi 26–25: upah = tarif × hari kerja BULAN GAJI (Okt 27 hari),
  // potongan per hari tetap pas tarif — bukan upah sebulan ÷ 25 hari kerja rentang absensi.
  const OKT = { pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' };
  const att = { from: '2026-09-26', to: '2026-10-25' };
  const bulanan = item(run({
    s: R, period: OKT, attendance: att, today: '2026-10-26', employees: [harian('b', { pay_cycle: 'monthly' })], tracked: ['b'],
    logs: attend('b', att.from, att.to, { inTime: '08:00', skip: ['2026-10-07'], s: R }),
  }), 'b');
  assert.equal(bulanan.basic_salary, 2025000);
  assert.equal(bulanan.absence_deduction, 75000);
}

// ── Kasbon (keputusan pemilik 31 Okt 2026): lunas di gajian berikutnya, plafon 50% gaji periode ──
{
  const R = mapPayrollSettings({
    overtime_rate_per_hour: 0, payroll_workdays_per_week: 6, attendance_start_time: '08:15',
    attendance_grace_minutes: 0, attendance_late_deduction_per_minute: 0, attendance_absence_consumes_leave: true,
    attendance_punctual_reward: 0, attendance_punctual_min_days: 1, payroll_max_deduction_pct: 50,
    overtime_max_hours_per_day: 4,
  });
  assert.equal(R.kasbonPlafonPct, 50, 'bawaan plafon 50%');
  assert.equal(mapPayrollSettings({ payroll_kasbon_plafon_pct: 40 }).kasbonPlafonPct, 40);
  assert.equal(buildPayrollSettingsPatch({ payroll_kasbon_plafon_pct: 40 }).patch.payroll_kasbon_plafon_pct, 40);
  assert.match(buildPayrollSettingsPatch({ payroll_kasbon_plafon_pct: 0 }).error, /Plafon kasbon/);

  // Pekerja harian mingguan Rp85rb × 6 = Rp510rb seminggu → plafon Rp255rb
  const harian = { id: 'h', nama: 'Harian', pay_cycle: 'weekly', basic_salary: 0, daily_rate: 85000, allowance: 0, leave_quota: 0 };
  assert.equal(gajiSatuPeriode(harian, R), 510000);
  assert.deepEqual(plafonKasbon(harian, R), { plafon: 255000, pct: 50, siklus: 'weekly' });
  // Bulanan: gaji sebulan (pokok + tunjangan tetap); harian bersiklus bulanan = tarif × 26 hari
  assert.equal(plafonKasbon({ pay_cycle: 'monthly', basic_salary: 1000000, allowance: 0 }, R).plafon, 500000);
  assert.equal(plafonKasbon({ pay_cycle: 'monthly', basic_salary: 1800000, allowance: 200000 }, R).plafon, 1000000);
  assert.equal(gajiSatuPeriode({ pay_cycle: 'monthly', basic_salary: 0, daily_rate: 85000 }, R), 2210000);
  // Mingguan bergaji bulanan: gaji sebulan ÷ 52/12 minggu
  assert.equal(gajiSatuPeriode({ pay_cycle: 'weekly', basic_salary: 2600000 }, R), 600000);
  assert.equal(plafonKasbon(harian, { ...R, kasbonPlafonPct: 40 }).plafon, 204000);

  // Aturan pencairan: kasbon lama belum lunas → ditolak; melebihi plafon → ditolak
  const bebas = cekKasbonBaru({ emp: harian, settings: R, amount: 255000, aktif: [] });
  assert.deepEqual(bebas.pelanggaran, [], 'tepat di plafon boleh');
  const lebih = cekKasbonBaru({ emp: harian, settings: R, amount: 300000, aktif: [] });
  assert.deepEqual(lebih.pelanggaran.map(p => p.kode), ['plafon']);
  assert.equal(lebih.pelanggaran[0].pesan, 'Melebihi plafon kasbon Rp255.000 (50% gaji seminggu)');
  const nunggak = cekKasbonBaru({ emp: harian, settings: R, amount: 50000, aktif: [{ remaining_amount: 100000 }, { remaining_amount: 200000 }, { remaining_amount: 0 }] });
  assert.deepEqual(nunggak.pelanggaran.map(p => p.kode), ['belum_lunas']);
  assert.equal(nunggak.sisa_aktif, 300000);
  assert.equal(nunggak.kasbon_aktif, 2, 'kasbon aktif bersisa 0 tidak dihitung');
  assert.match(nunggak.pelanggaran[0].pesan, /belum lunas \(sisa Rp300\.000\)/);
  assert.deepEqual(cekKasbonBaru({ emp: { pay_cycle: 'monthly', basic_salary: 0 }, settings: R, amount: 1, aktif: [] }).pelanggaran.map(p => p.kode), ['gaji_kosong']);
  assert.deepEqual(cekKasbonBaru({ emp: harian, settings: R, amount: null, aktif: [] }).pelanggaran, [], 'status form tanpa nominal');

  // Cara potong dari form
  assert.deepEqual(caraPotong({}, 200000, toAmount), { monthly_deduction: 200000, potongan_per_gajian: null }, 'bawaan = lunas');
  assert.deepEqual(caraPotong({ potongan: 'lunas' }, 200000, toAmount), { monthly_deduction: 200000, potongan_per_gajian: null });
  assert.deepEqual(caraPotong({ potongan: 'cicil', potongan_per_gajian: 50000 }, 200000, toAmount), { monthly_deduction: 50000, potongan_per_gajian: 50000 });
  assert.match(caraPotong({ potongan: 'cicil', potongan_per_gajian: 250000 }, 200000, toAmount).error, /melebihi total/);
  assert.match(caraPotong({ potongan: 'cicil' }, 200000, toAmount).error, /lebih dari nol/);
  assert.match(caraPotong({ potongan: 'semau' }, 200000, toAmount).error, /tidak dikenal/);
  assert.deepEqual(caraPotong({ monthly_deduction: 50000 }, 200000, toAmount), { monthly_deduction: 50000, potongan_per_gajian: null }, 'form lama = cicilan bulanan');

  // Potongan per payroll
  const okt = { cycle: 'weekly', from: '2026-10-25', to: '2026-10-31', workdayCount: (a, b) => countWorkdays(a, b, 6) };
  assert.equal(potonganKasbonPerGajian({ total_amount: 400000, monthly_deduction: 400000 }, { ...okt, remaining: 100000 }), 100000, 'cicilan = total → seluruh sisa');
  assert.equal(potonganKasbonPerGajian({ total_amount: 1000000, monthly_deduction: 270000 }, { ...okt, remaining: 1000000 }), 60000, 'kasbon lama bercicilan bulanan tetap proporsional (6/27)');
  assert.equal(potonganKasbonPerGajian({ total_amount: 400000, monthly_deduction: 400000, potongan_per_gajian: 50000 }, { ...okt, remaining: 400000 }), 50000, 'nominal per gajian yang disepakati');

  // Seminggu penuh 26–31 Okt: sisa 100rb + kasbon 200rb = 300rb, batas 50% × 510rb = 255rb
  const WEEK = { pay_cycle: 'weekly', period_start: '2026-10-25', period_end: '2026-10-31' };
  const res = run({
    s: R, period: WEEK, employees: [harian], tracked: ['h'], today: '2026-11-02',
    logs: attend('h', '2026-10-25', '2026-10-31', { inTime: '08:00', s: R }),
    loans: [
      { id: 'L-lama', employee_id: 'h', total_amount: 400000, monthly_deduction: 400000, remaining_amount: 100000, created_at: '2026-10-24T09:00:00Z', disbursed_on: '2026-10-24' },
      { id: 'L-baru', employee_id: 'h', total_amount: 200000, monthly_deduction: 200000, remaining_amount: 200000, created_at: '2026-10-31T07:25:00Z', disbursed_on: '2026-10-28' },
    ],
  });
  const h = item(res, 'h');
  assert.equal(h.basic_salary, 510000);
  assert.deepEqual(h._loan_plan, [{ loan_id: 'L-lama', amount: 100000 }, { loan_id: 'L-baru', amount: 155000 }], 'yang lama dulu, sisanya sampai batas 50%');
  assert.equal(h.loan_deduction, 255000);
  assert.equal(h.net_salary, 255000);
  assert.ok(res.warnings.some(w => w.includes('Rp45.000') && w.includes('ditunda')), res.warnings);
}

// ── Potongan telat dari gaji pokok (pemilik 5 Nov 2026): menit × porsi gaji pokok per menit ──
{
  const base = {
    overtime_rate_per_hour: 20000, payroll_workdays_per_week: 6, attendance_start_time: '08:15',
    attendance_grace_minutes: 0, attendance_late_deduction_per_minute: 300, attendance_absence_consumes_leave: true,
    attendance_punctual_reward: 0, attendance_punctual_min_days: 1, payroll_max_deduction_pct: 50,
    overtime_max_hours_per_day: 4, payroll_hours_per_day: 8,
  };
  const FLAT = mapPayrollSettings(base);
  const POKOK = mapPayrollSettings({ ...base, attendance_late_deduction_basis: 'gaji_pokok' });
  assert.equal(FLAT.lateBasis, 'per_menit', 'kolom belum ada / per_menit = cara lama');
  assert.equal(POKOK.lateBasis, 'gaji_pokok');
  assert.equal(mapPayrollSettings({ attendance_late_deduction_basis: 'lain' }).lateBasis, 'per_menit');
  assert.equal(payrollSettingsResponse(POKOK).attendance_late_deduction_basis, 'gaji_pokok');
  assert.deepEqual(buildPayrollSettingsPatch({ attendance_late_deduction_basis: 'gaji_pokok' }).patch, { attendance_late_deduction_basis: 'gaji_pokok' });
  assert.ok(buildPayrollSettingsPatch({ attendance_late_deduction_basis: 'gaji' }).error);

  // Bulanan Rp2,7 jt, periode 26 Sep–25 Okt: telat 30 mnt 30 Sep (Sep 26 hari kerja) + 60 mnt 5 Okt
  // (Okt 27 hari kerja) — tarif per menit ikut bulan tanggal telatnya, sama dengan lembur mesin.
  const P = { pay_cycle: 'monthly', period_start: '2026-09-26', period_end: '2026-10-25' };
  const telat = { '2026-09-30': '08:45', '2026-10-05': '09:15' };
  const logs = attend('b', P.period_start, P.period_end, { inTime: '08:10', s: POKOK, skip: Object.keys(telat) })
    .concat(Object.entries(telat).flatMap(([d, t]) => [{ employee_id: 'b', punch_time: wib(d, t) }, { employee_id: 'b', punch_time: wib(d, '17:00') }]));
  const emp = staff('b', { basic_salary: 2700000, allowance: 500000 });
  const bulan = (s) => item(run({ s, period: P, employees: [emp], tracked: ['b'], today: '2026-10-26', logs }), 'b');
  const pokok = bulan(POKOK);
  assert.equal(countWorkdays('2026-10-01', '2026-10-31', 6), 27);
  assert.equal(pokok.late_minutes, 90);
  assert.equal(pokok.late_deduction, Math.round(30 * 2700000 / (26 * 480) + 60 * 2700000 / (27 * 480)), 'tunjangan profil tidak ikut');
  assert.match(String(pokok.notes), /Potongan telat 90 menit dari gaji pokok/);
  assert.equal(bulan(FLAT).late_deduction, 90 * 300, 'per_menit: menit × tarif tetap');

  // Harian Rp85.000, masuk 12.15 (telat 240 menit): 240 × 85.000 ÷ 480 = 42.500 — dulu 240 × 300 = 72.000
  const W = { pay_cycle: 'weekly', period_start: '2026-11-01', period_end: '2026-11-07' };
  const hLogs = attend('h', W.period_start, W.period_end, { inTime: '08:10', s: POKOK, skip: ['2026-11-02'] })
    .concat([{ employee_id: 'h', punch_time: wib('2026-11-02', '12:15') }, { employee_id: 'h', punch_time: wib('2026-11-02', '17:00') }]);
  const harian = staff('h', { basic_salary: 0, daily_rate: 85000, pay_cycle: 'weekly' });
  const minggu = (s) => item(run({ s, period: W, employees: [harian], tracked: ['h'], today: '2026-11-09', logs: hLogs }), 'h');
  const hp = minggu(POKOK);
  assert.equal(hp.late_minutes, 240);
  assert.equal(hp.late_deduction, 42500);
  assert.match(String(hp.notes), /Potongan telat 240 menit dari upah/);
  assert.equal(minggu(FLAT).late_deduction, 72000);
}

// ── Custom Payroll dihitung sebelum periode selesai (22 Des untuk s/d 23 Des) ─
{
  const DES = { pay_cycle: 'monthly', period_start: '2026-11-26', period_end: '2026-12-23' };
  const hitung = (today) => run({
    period: DES, today, employees: [staff('d')], tracked: ['d'], machineDown: true,
    logs: attend('d', '2026-11-26', '2026-12-21'),
  });
  const penuh = item(hitung('2026-12-22'), 'd');
  assert.equal(penuh.net_salary, 2600000, 'hari yang belum lewat tidak dipotong');
  assert.equal(penuh.absent_days, 0);
  const bolos = run({ period: DES, today: '2026-12-22', employees: [staff('d')], tracked: ['d'], logs: attend('d', '2026-11-26', '2026-12-21', { skip: ['2026-12-10'] }) });
  assert.equal(item(bolos, 'd').absent_days, 1, 'mangkir yang sudah lewat tetap dipotong');
  assert.ok(item(bolos, 'd').net_salary < 2600000);
}

console.log('Payroll compute tests passed.');
