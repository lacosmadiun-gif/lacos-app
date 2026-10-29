import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  attendancePolicyDefaults,
  buildAttendanceLedger,
  calculateAttendanceCompensation,
  datesWithTaps,
  effectiveTaps,
  employmentRange,
  overtimeFromPunches,
  summarizeAttendance,
  trackedSince,
  trackedSinceMap,
  wibDay,
  workDates,
} from '../worker/modules/attendance-policy.js';

// ── Skenario dasar (sebelum audit 30 Sep 2026) ───────────────────────────

const employee = { id: 'employee-1', user_id: null, nama: 'Tester' };
const settings = {
  workdaysPerWeek: 5,
  startTime: '08:00',
  graceMinutes: 0,
  lateRate: 1000,
  punctualReward: 50000,
  punctualMinDays: 1,
};

const ledger = buildAttendanceLedger({
  employees: [employee],
  from: '2026-09-21',
  to: '2026-09-25',
  settings,
  today: '2026-09-30',
  logs: [
    { employee_id: employee.id, punch_time: '2026-09-21T01:05:00.000Z' },
    { employee_id: employee.id, punch_time: '2026-09-21T10:00:00.000Z' },
    { employee_id: employee.id, punch_time: '2026-09-22T00:50:00.000Z' },
  ],
  leaves: [{ employee_id: employee.id, status: 'approved', leave_type: 'sick', start_date: '2026-09-23', end_date: '2026-09-23' }],
  adjustments: [{ employee_id: employee.id, attendance_date: '2026-09-24', status: 'duty', note: 'Dinas luar' }],
});
const summary = summarizeAttendance(ledger, [employee], settings).get(employee.id);
assert.equal(workDates('2026-09-21', '2026-09-27', settings).length, 5);
assert.equal(summary.present_days, 3, 'late, incomplete, dan dinas tetap dihitung hadir');
assert.equal(summary.leave_days, 1);
assert.equal(summary.absent_days, 1);
assert.equal(summary.late_days, 1);
assert.equal(summary.late_minutes, 5);
assert.equal(summary.attendance_reward, 0, 'telat membatalkan reward bulanan');
const compensation = calculateAttendanceCompensation({
  summary,
  settings,
  grossSalary: 2200000,
  workdays: 22,
  leaveQuota: 0,
});
assert.equal(compensation.unpaidAbsentDays, 1);
assert.equal(compensation.absenceDeduction, 100000);
assert.equal(compensation.lateDeduction, 5000);
assert.equal(compensation.attendanceDeduction, 105000);

// ── Aturan baru (audit HR 30 Sep 2026) ───────────────────────────────────

const S6 = { workdaysPerWeek: 6, startTime: '08:00', graceMinutes: 10, lateRate: 1000, punctualReward: 100000, punctualMinDays: 1 };
const TODAY = '2026-09-30';
const wib = (date, hhmm) => new Date(`${date}T${hhmm}:00+07:00`).toISOString();
const emp = (over = {}) => ({ id: 'e1', user_id: null, nama: 'Uji', ...over });
const day = (rows, date) => rows.find(r => r.date === date);
const ledgerOf = (opts) => buildAttendanceLedger({ employees: [emp()], settings: S6, today: TODAY, ...opts });

// 21 Sep 2026 = Senin, 26 = Sabtu, 27 = Minggu.

// Hari kerja per minggu = N hari pertama mulai Senin (dulu 1–4 dianggap 5)
assert.deepEqual(workDates('2026-09-21', '2026-09-27', { workdaysPerWeek: 4 }),
  ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24']);
assert.equal(workDates('2026-09-21', '2026-09-27', { workdaysPerWeek: 6 }).length, 6);
assert.equal(workDates('2026-09-21', '2026-09-27', { workdaysPerWeek: 7 }).length, 7);
assert.deepEqual(
  workDates('2026-09-26', '2026-09-27', S6, [
    { calendar_date: '2026-09-26', day_type: 'holiday' },
    { calendar_date: '2026-09-27', day_type: 'workday' },
  ]),
  ['2026-09-27'],
  'kalender perusahaan menimpa minggu kerja',
);

// Satu tap sore = tap pulang. Dulu tercatat telat 540 menit.
{
  const [r] = ledgerOf({ from: '2026-09-21', to: '2026-09-21', logs: [{ employee_id: 'e1', punch_time: wib('2026-09-21', '17:00') }] });
  assert.equal(r.status, 'incomplete');
  assert.equal(r.late_minutes, 0);
  assert.equal(r.check_in, null);
  assert.ok(r.check_out);
}

// Satu tap pagi yang terlambat tetap dihitung telat dari tap itu (batas 08:10)
{
  const [r] = ledgerOf({ from: '2026-09-21', to: '2026-09-21', logs: [{ employee_id: 'e1', punch_time: wib('2026-09-21', '08:25') }] });
  assert.equal(r.status, 'incomplete');
  assert.equal(r.late_minutes, 15);
}

// Dua tap berdekatan (≤ 5 menit) = satu tap, bukan masuk + pulang
{
  assert.equal(effectiveTaps([{ punch_time: wib('2026-09-21', '07:55') }, { punch_time: wib('2026-09-21', '07:57') }]).length, 1);
  const [r] = ledgerOf({ from: '2026-09-21', to: '2026-09-21', logs: [
    { employee_id: 'e1', punch_time: wib('2026-09-21', '07:55') },
    { employee_id: 'e1', punch_time: wib('2026-09-21', '07:57') },
  ] });
  assert.equal(r.status, 'incomplete', 'tap ganda tidak menutupi lupa tap pulang');
}

// Tap berselang < 60 menit juga belum dianggap shift lengkap
{
  const [r] = ledgerOf({ from: '2026-09-21', to: '2026-09-21', logs: [
    { employee_id: 'e1', punch_time: wib('2026-09-21', '07:55') },
    { employee_id: 'e1', punch_time: wib('2026-09-21', '08:30') },
  ] });
  assert.equal(r.status, 'incomplete');
}

// Masuk + pulang normal, dengan toleransi 10 menit
{
  const tepat = ledgerOf({ from: '2026-09-21', to: '2026-09-21', logs: [
    { employee_id: 'e1', punch_time: wib('2026-09-21', '08:09') },
    { employee_id: 'e1', punch_time: wib('2026-09-21', '17:00') },
  ] })[0];
  assert.equal(tepat.status, 'present');
  const telat = ledgerOf({ from: '2026-09-21', to: '2026-09-21', logs: [
    { employee_id: 'e1', punch_time: wib('2026-09-21', '08:12') },
    { employee_id: 'e1', punch_time: wib('2026-09-21', '17:00') },
  ] })[0];
  assert.equal(telat.status, 'late');
  assert.equal(telat.late_minutes, 2);
}

// Batas hari WIB: tap 23:30 WIB tetap di hari itu, 00:30 WIB masuk hari berikutnya
assert.equal(wibDay(wib('2026-09-21', '23:30')), '2026-09-21');
assert.equal(wibDay('2026-09-21T17:30:00.000Z'), '2026-09-22');

// Masa kerja: hari sebelum masuk / sesudah keluar tidak punya baris (bukan mangkir)
{
  const rows = buildAttendanceLedger({
    employees: [emp({ join_date: '2026-09-23', exit_date: '2026-09-24' })],
    from: '2026-09-21', to: '2026-09-25', settings: S6, today: TODAY,
  });
  assert.deepEqual(rows.map(r => r.date), ['2026-09-23', '2026-09-24']);
  assert.equal(employmentRange({ exit_date: '2026-08-31' }, '2026-09-01', '2026-09-30'), null);
  assert.deepEqual(employmentRange({ join_date: '2026-09-15' }, '2026-09-01', '2026-09-30'), { start: '2026-09-15', end: '2026-09-30' });
}

// Karyawan belum dimapping ke mesin: bukan mangkir, tidak dapat reward otomatis
{
  const rows = ledgerOf({ from: '2026-09-21', to: '2026-09-22', trackedEmployeeIds: new Set() });
  assert.ok(rows.every(r => r.status === 'untracked'));
  const s = summarizeAttendance(rows, [emp()], S6).get('e1');
  assert.equal(s.absent_days, 0);
  assert.equal(s.attendance_reward, 0);

  // Satu koreksi HR tidak lagi menyalakan mangkir di hari lain
  const rows2 = ledgerOf({
    from: '2026-09-21', to: '2026-09-22', trackedEmployeeIds: new Set(),
    adjustments: [{ employee_id: 'e1', attendance_date: '2026-09-21', status: 'sick' }],
  });
  assert.equal(day(rows2, '2026-09-21').status, 'sick');
  assert.equal(day(rows2, '2026-09-22').status, 'untracked');
}

// Hari ini / hari depan tanpa tap = belum tap, bukan mangkir
assert.deepEqual(ledgerOf({ from: '2026-09-29', to: '2026-10-01' }).map(r => r.status), ['absent', 'upcoming', 'upcoming']);

// Cuti di luar tanggungan: dipotong dari gaji tanpa memakan kuota
{
  const rows = ledgerOf({
    from: '2026-09-21', to: '2026-09-22',
    leaves: [{ employee_id: 'e1', status: 'approved', leave_type: 'unpaid', start_date: '2026-09-21', end_date: '2026-09-22' }],
  });
  const s = summarizeAttendance(rows, [emp()], S6).get('e1');
  assert.equal(s.unpaid_leave_days, 2);
  assert.equal(s.absent_days, 0);
  const c = calculateAttendanceCompensation({ summary: s, settings: S6, grossSalary: 2600000, workdays: 26, leaveQuota: 12 });
  assert.equal(c.leaveQuotaUsed, 0);
  assert.equal(c.absenceDeduction, 200000);
}

// Cuti yang belum disetujui tidak dihitung
{
  const rows = ledgerOf({
    from: '2026-09-21', to: '2026-09-21',
    leaves: [{ employee_id: 'e1', status: 'pending', leave_type: 'annual', start_date: '2026-09-21', end_date: '2026-09-21' }],
  });
  assert.equal(rows[0].status, 'absent');
}

// Mangkir memakai kuota lebih dulu; kebijakan itu bisa dimatikan
{
  const a = calculateAttendanceCompensation({ summary: { absent_days: 3 }, settings: S6, grossSalary: 2600000, workdays: 26, leaveQuota: 2 });
  assert.equal(a.leaveQuotaUsed, 2);
  assert.equal(a.unpaidAbsentDays, 1);
  assert.equal(a.absenceDeduction, 100000);
  const b = calculateAttendanceCompensation({
    summary: { absent_days: 3 }, settings: { ...S6, absenceConsumesLeave: false }, grossSalary: 2600000, workdays: 26, leaveQuota: 2,
  });
  assert.equal(b.leaveQuotaUsed, 0);
  assert.equal(b.absenceDeduction, 300000);
}

// Reward: hadir lengkap & tepat waktu dapat; tap belum lengkap menggugurkan
{
  const full = ['2026-09-21', '2026-09-22'].flatMap(d => [
    { employee_id: 'e1', punch_time: wib(d, '07:55') },
    { employee_id: 'e1', punch_time: wib(d, '17:00') },
  ]);
  const ok = summarizeAttendance(ledgerOf({ from: '2026-09-21', to: '2026-09-22', logs: full }), [emp()], S6).get('e1');
  assert.equal(ok.attendance_reward, 100000);
  const noReward = summarizeAttendance(ledgerOf({ from: '2026-09-21', to: '2026-09-22', logs: full }), [emp()], S6, { rewardEnabled: false }).get('e1');
  assert.equal(noReward.attendance_reward, 0, 'rewardEnabled false = tanpa reward');
  const quarter = summarizeAttendance(ledgerOf({ from: '2026-09-21', to: '2026-09-22', logs: full }), [emp()], S6, { rewardScale: 0.25 }).get('e1');
  assert.equal(quarter.attendance_reward, 25000, 'payroll mingguan: ¼ reward bulanan');
  const partial = summarizeAttendance(ledgerOf({
    from: '2026-09-21', to: '2026-09-23',
    logs: [...full, { employee_id: 'e1', punch_time: wib('2026-09-23', '07:50') }],
  }), [emp()], S6).get('e1');
  assert.equal(partial.incomplete_days, 1);
  assert.equal(partial.attendance_reward, 0);
}

// Log tanpa employee_id dicocokkan lewat app_user_id
{
  const rows = buildAttendanceLedger({
    employees: [emp({ user_id: 'u1' })], from: '2026-09-21', to: '2026-09-21', settings: S6, today: TODAY,
    logs: [
      { app_user_id: 'u1', punch_time: wib('2026-09-21', '07:58') },
      { app_user_id: 'u1', punch_time: wib('2026-09-21', '16:05') },
    ],
  });
  assert.equal(rows[0].status, 'present');
}

// Koreksi: 'late' dengan jam masuk dihitung telat; 'off' dan 'holiday' tetap tampil (bisa
// dibatalkan dari layar) tapi bukan hari kerja
{
  const rows = ledgerOf({
    from: '2026-09-21', to: '2026-09-23',
    adjustments: [
      { employee_id: 'e1', attendance_date: '2026-09-21', status: 'late', check_in: wib('2026-09-21', '08:40') },
      { employee_id: 'e1', attendance_date: '2026-09-22', status: 'off' },
      { employee_id: 'e1', attendance_date: '2026-09-23', status: 'holiday' },
    ],
  });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].late_minutes, 30);
  assert.equal(rows[0].source, 'adjustment');
  assert.deepEqual(rows.slice(1).map(r => [r.status, r.excluded]), [['off', true], ['holiday', true]]);
  const sum = summarizeAttendance(rows, [emp()], S6).get('e1');
  assert.equal(sum.expected_days, 1, 'hari libur koreksi bukan hari kerja');
  assert.equal(sum.absent_days, 0);
}

// ── Audit 10 Okt 2026 ────────────────────────────────────────────────────

// Mesin/agent mati: hari tanpa tap dari SIAPA PUN = no_data, bukan mangkir; reward tidak gugur
{
  const logs = [
    { employee_id: 'e1', punch_time: wib('2026-09-21', '07:55') }, { employee_id: 'e1', punch_time: wib('2026-09-21', '17:01') },
    { employee_id: null, punch_time: wib('2026-09-22', '07:40') }, // PIN belum dimapping — mesin hidup
  ];
  const rows = ledgerOf({ from: '2026-09-21', to: '2026-09-23', logs, daysWithData: datesWithTaps(logs) });
  assert.deepEqual(rows.map(r => r.status), ['present', 'absent', 'no_data']);
  const sum = summarizeAttendance(rows, [emp()], S6).get('e1');
  assert.equal(sum.absent_days, 1);
  assert.equal(sum.no_data_days, 1);
  // Tanpa penjaga (daysWithData null) perilaku lama: mangkir
  assert.equal(ledgerOf({ from: '2026-09-23', to: '2026-09-23', logs }).at(-1).status, 'absent');
  // Seluruh periode tanpa data: tidak ada mangkir, reward tidak gugur karenanya
  const kosong = ledgerOf({ from: '2026-09-24', to: '2026-09-26', logs, daysWithData: datesWithTaps(logs) });
  assert.ok(kosong.every(r => r.status === 'no_data'));
}

// Hari ini sedang berjalan: tap masuk saja = hadir/telat, bukan incomplete; tanpa tap = upcoming
{
  const rows = ledgerOf({
    from: '2026-09-29', to: '2026-09-30',
    logs: [{ employee_id: 'e1', punch_time: wib('2026-09-29', '08:20') }, { employee_id: 'e1', punch_time: wib('2026-09-30', '07:50') }],
  });
  assert.deepEqual(rows.map(r => [r.date, r.status]), [['2026-09-29', 'incomplete'], ['2026-09-30', 'present']]);
  const telat = ledgerOf({ from: '2026-09-30', to: '2026-09-30', logs: [{ employee_id: 'e1', punch_time: wib('2026-09-30', '08:25') }] });
  assert.equal(telat[0].status, 'late');
  assert.equal(telat[0].late_minutes, 15);
  const sum = summarizeAttendance(rows.slice(1), [emp()], S6).get('e1');
  assert.equal(sum.incomplete_days, 0);
  assert.equal(sum.attendance_reward, 100000, 'hari ini yang belum selesai tidak menggugurkan reward');
}

// Dua tap sore (lupa tap masuk): incomplete tanpa telat — dulu telat 480 menit
{
  const rows = ledgerOf({
    from: '2026-09-21', to: '2026-09-21',
    logs: [{ employee_id: 'e1', punch_time: wib('2026-09-21', '16:00') }, { employee_id: 'e1', punch_time: wib('2026-09-21', '17:30') }],
  });
  assert.equal(rows[0].status, 'incomplete');
  assert.equal(rows[0].late_minutes, 0);
  assert.equal(rows[0].check_in, null);
}

// Pulang lembur lewat tengah malam: 01.30 milik hari sebelumnya; telat besoknya tetap terhitung
{
  const rows = ledgerOf({
    from: '2026-09-21', to: '2026-09-22',
    settings: { ...S6, endTime: '17:00' },
    logs: [
      { employee_id: 'e1', punch_time: wib('2026-09-21', '07:55') },
      { employee_id: 'e1', punch_time: wib('2026-09-22', '01:30') },
      { employee_id: 'e1', punch_time: wib('2026-09-22', '09:40') },
      { employee_id: 'e1', punch_time: wib('2026-09-22', '17:05') },
    ],
  });
  assert.deepEqual(rows.map(r => [r.date, r.status, r.late_minutes, r.early_leave_minutes]),
    [['2026-09-21', 'present', 0, 0], ['2026-09-22', 'late', 90, 0]]);
  assert.equal(wibDay(rows[0].check_out), '2026-09-22');
  // Tap dini hari tanpa tap malam sebelumnya tetap milik harinya sendiri
  const pagi = ledgerOf({ from: '2026-09-22', to: '2026-09-22', logs: [{ employee_id: 'e1', punch_time: wib('2026-09-22', '03:30') }] });
  assert.equal(pagi[0].status, 'incomplete');
}

// Log yang sudah bertaut ke profil lain tidak ikut ke pemegang akun sekarang
{
  const rows = buildAttendanceLedger({
    employees: [emp({ id: 'baru', user_id: 'akun-1' })], settings: S6, today: TODAY, from: '2026-09-21', to: '2026-09-21',
    logs: [
      { employee_id: 'lama', app_user_id: 'akun-1', punch_time: wib('2026-09-21', '07:55') },
      { employee_id: 'lama', app_user_id: 'akun-1', punch_time: wib('2026-09-21', '17:00') },
    ],
  });
  assert.equal(rows[0].status, 'absent', 'tap karyawan lama tidak dihitung milik karyawan baru');
}

// ── Parser XLS ZKTeco (frontend) ─────────────────────────────────────────

const attendanceSource = fs.readFileSync(new URL('../frontend/modules/pages/attendance.js', import.meta.url), 'utf8');
const browserContext = vm.createContext({ window: {}, console, Date, Set, Map, Blob, URL });
vm.runInContext(attendanceSource, browserContext, { filename: 'attendance.js' });

const synthetic = Array.from({ length: 6 }, () => []);
synthetic[2][2] = '2026-09-01 ~ 2026-09-26';
synthetic[3] = Array.from({ length: 26 }, (_, index) => index + 1);
synthetic[4][0] = 'ID:';
synthetic[4][2] = '1';
synthetic[4][10] = 'Tester';
synthetic[5] = Array.from({ length: 26 }, () => '07:5017:00');
const syntheticResult = browserContext.parseZktecoAttendanceRows(synthetic);
assert.equal(syntheticResult.dateColumns, 26);
assert.equal(syntheticResult.logs.length, 52);

// Rentang lintas bulan: 29 Sep – 2 Okt
{
  const rows = Array.from({ length: 6 }, () => []);
  rows[2][2] = '2026-09-29 ~ 2026-10-02';
  rows[3] = [29, 30, 1, 2];
  rows[4][0] = 'ID:';
  rows[4][2] = '7';
  rows[4][10] = 'Lintas';
  rows[5] = ['08:00', '', '7:5516:30', '08:10'];
  const result = browserContext.parseZktecoAttendanceRows(rows);
  assert.equal(result.dateColumns, 4);
  assert.deepEqual(
    [...new Set(result.logs.map(l => l.raw.date))],
    ['2026-09-29', '2026-10-01', '2026-10-02'],
  );
  // Jam satu digit dinormalkan ke WIB yang benar
  assert.ok(result.logs.some(l => l.punch_time === '2026-10-01T00:55:00.000Z'));
}

// Sel jam berupa angka pecahan hari Excel dan format AM/PM (dulu dibuang / salah 12 jam)
{
  const rows = Array.from({ length: 6 }, () => []);
  rows[2][2] = '2026-10-05 ~ 2026-10-07';
  rows[3] = [5, 6, 7];
  rows[4][0] = 'ID:';
  rows[4][2] = '9';
  rows[4][10] = 'Format';
  rows[5] = [7 / 24 + 55 / 1440, '7:55 AM 5:05 PM', '12:10AM07:58:3012:30PM'];
  const result = browserContext.parseZktecoAttendanceRows(rows);
  assert.deepEqual([...result.logs.map(l => `${l.raw.date} ${l.raw.time}`)], [
    '2026-10-05 07:55',
    '2026-10-06 07:55', '2026-10-06 17:05',
    '2026-10-07 00:10', '2026-10-07 07:58', '2026-10-07 12:30',
  ]);
  assert.deepEqual([...browserContext.attXlsPunches(46000)], [], 'bilangan bulat = tanggal tanpa jam');
}

// ── Tap pertama per karyawan (audit 9 Okt 2026) ─────────────────────────
{
  const map = trackedSinceMap(
    { employees: { e1: '2026-09-15' }, users: { u2: '2026-09-03', u1: '2026-09-10' } },
    [{ id: 'e1', user_id: 'u1' }, { id: 'e2', user_id: 'u2' }, { id: 'e3', user_id: null }],
  );
  assert.deepEqual([...map], [['e1', '2026-09-10'], ['e2', '2026-09-03']], 'tanggal paling awal dari employee_id / app_user_id');
  assert.equal(trackedSince(map, 'e1'), '2026-09-10');
  assert.equal(trackedSince(map, 'e3'), null);
  assert.equal(trackedSince(new Set(['e3']), 'e3'), '', 'Set lama = dilacak penuh');
  assert.equal(trackedSince(null, 'x'), '');

  const rows = buildAttendanceLedger({
    employees: [{ id: 'e1', user_id: null, nama: 'Baru' }],
    from: '2026-09-21', to: '2026-09-25', settings, today: '2026-09-30',
    logs: [
      { employee_id: 'e1', punch_time: '2026-09-23T00:55:00.000Z' },
      { employee_id: 'e1', punch_time: '2026-09-23T10:00:00.000Z' },
    ],
    trackedEmployeeIds: new Map([['e1', '2026-09-23']]),
  });
  assert.deepEqual(rows.map(r => [r.date, r.status]), [
    ['2026-09-21', 'untracked'], ['2026-09-22', 'untracked'],
    ['2026-09-23', 'present'], ['2026-09-24', 'absent'], ['2026-09-25', 'absent'],
  ]);
}

// ── Pulang cepat ─────────────────────────────────────────────────────────
{
  const s = { ...settings, endTime: '17:00' };
  const day = (outUtc) => buildAttendanceLedger({
    employees: [employee], from: '2026-09-21', to: '2026-09-21', settings: s, today: '2026-09-30',
    logs: [
      { employee_id: employee.id, punch_time: '2026-09-21T00:55:00.000Z' },
      { employee_id: employee.id, punch_time: outUtc },
    ],
  })[0];
  const early = day('2026-09-21T08:20:00.000Z'); // 15:20 WIB
  assert.equal(early.status, 'present');
  assert.equal(early.early_leave_minutes, 100);
  assert.equal(day('2026-09-21T10:05:00.000Z').early_leave_minutes, 0, '17:05 WIB bukan pulang cepat');
  const sum = summarizeAttendance([early], [employee], s).get(employee.id);
  assert.equal(sum.early_leave_days, 1);
  assert.equal(sum.attendance_reward, 0, 'pulang cepat menggugurkan reward');
  // Koreksi HR atas hari itu menghapus penanda
  const adjusted = buildAttendanceLedger({
    employees: [employee], from: '2026-09-21', to: '2026-09-21', settings: s, today: '2026-09-30',
    logs: [
      { employee_id: employee.id, punch_time: '2026-09-21T00:55:00.000Z' },
      { employee_id: employee.id, punch_time: '2026-09-21T08:20:00.000Z' },
    ],
    adjustments: [{ employee_id: employee.id, attendance_date: '2026-09-21', status: 'duty', note: 'Dinas sore' }],
  })[0];
  assert.equal(adjusted.early_leave_minutes, 0);
  // Tanpa jam pulang: tidak ada penanda
  assert.equal(buildAttendanceLedger({
    employees: [employee], from: '2026-09-21', to: '2026-09-21', settings, today: '2026-09-30',
    logs: [
      { employee_id: employee.id, punch_time: '2026-09-21T00:55:00.000Z' },
      { employee_id: employee.id, punch_time: '2026-09-21T08:20:00.000Z' },
    ],
  })[0].early_leave_minutes, 0);
}

// ── Aturan pemilik 28 Okt 2026: masuk maks 08.15 (Rp300/menit), tunjangan 100rb − 25rb per
// telat (hangus kalau mangkir), lembur dari tombol Lembur di mesin sesudah 17.00 ─────────────
{
  const R = {
    workdaysPerWeek: 6, startTime: '08:15', graceMinutes: 0, lateRate: 300, punctualReward: 100000,
    punctualMinDays: 1, punctualLateCut: 25000, overtimeStart: '17:00', overtimeMaxHoursPerDay: 4,
  };
  const policy = attendancePolicyDefaults(R);
  const at = (date, hhmm, status = '0') => ({ employee_id: employee.id, punch_time: new Date(`${date}T${hhmm}:00+07:00`).toISOString(), status });
  const D = '2026-10-05';
  const ot = (logs) => overtimeFromPunches(logs, D, policy).hours;
  assert.equal(ot([at(D, '17:29', '5')]), 0, '29 menit lembur dibulatkan ke 0');
  assert.equal(ot([at(D, '17:30', '5')]), 1, 'selesai 17.30 = 1 jam');
  assert.equal(ot([at(D, '18:10', '5')]), 1, 'selesai 18.10 = 1 jam (dibulatkan terdekat)');
  assert.equal(ot([at(D, '18:45', '5')]), 2, 'selesai 18.45 = 2 jam');
  assert.equal(ot([at(D, '18:45', '4')]), 2, 'Lembur Masuk (4) juga tombol lembur');
  assert.equal(ot([at(D, '19:00', '1')]), 0, 'tap Pulang sesudah 17.00 bukan lembur');
  assert.equal(ot([at(D, '18:45', '5'), at(D, '19:40', '1')]), 2, 'tap Pulang sesudah tap Lembur tidak memperpanjang');
  assert.equal(ot([at(D, '19:00', '0')]), 0, 'impor XLS (status 0) tidak pernah lembur');
  assert.equal(ot([at(D, '16:50', '5')]), 0, 'tombol Lembur sebelum 17.00 = 0');
  assert.equal(ot([at(D, '22:40', '5')]), 4, 'dibatasi 4 jam per hari');
  assert.equal(overtimeFromPunches([at(D, '18:45', '5')], D, attendancePolicyDefaults({ ...R, overtimeStart: null })).hours, 0,
    'tanpa jam mulai lembur = mode SPKL, mesin tidak dihitung');
  // Tap Lembur 01.00 ikut hari sebelumnya (rollover) = 8 jam; batas 0 = tanpa batas
  const night = buildAttendanceLedger({
    employees: [employee], from: D, to: D, settings: { ...R, overtimeMaxHoursPerDay: 0 }, today: '2026-10-30',
    logs: [at(D, '08:10'), at('2026-10-06', '01:00', '5')],
  })[0];
  assert.equal(night.overtime_hours, 8);
  assert.equal(night.status, 'present');

  // Senin 5 – Sabtu 10 Okt 2026 = 6 hari kerja
  const days = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'];
  const week = ({ masuk = {}, skip = [], leaves = [], s = R, pulang = {} } = {}) => {
    const logs = days.filter(d => !skip.includes(d)).flatMap(d => [at(d, masuk[d] || '08:15'), pulang[d] || at(d, '17:00', '1')]);
    const led = buildAttendanceLedger({ employees: [employee], from: days[0], to: days[5], settings: s, today: '2026-10-30', logs, leaves });
    return summarizeAttendance(led, [employee], s).get(employee.id);
  };
  const tepat = week();
  assert.equal(tepat.late_days, 0, 'masuk tepat 08.15 tidak telat');
  assert.equal(tepat.attendance_reward, 100000);
  const sekali = week({ masuk: { '2026-10-06': '08:16' } });
  assert.equal(sekali.late_minutes, 1, '08.16 = telat 1 menit');
  assert.equal(calculateAttendanceCompensation({ summary: sekali, settings: R }).lateDeduction, 300, 'denda Rp300/menit');
  assert.equal(sekali.attendance_reward, 75000, 'telat sekali: tunjangan −25rb');
  const telat20 = week({ masuk: { '2026-10-06': '08:35', '2026-10-07': '08:20' } });
  assert.equal(telat20.late_minutes, 25);
  assert.equal(calculateAttendanceCompensation({ summary: telat20, settings: R }).lateDeduction, 7500);
  assert.equal(telat20.attendance_reward, 50000, 'telat 2× = −50rb');
  const empat = week({ masuk: Object.fromEntries(days.slice(0, 4).map(d => [d, '08:30'])) });
  assert.equal(empat.attendance_reward, 0, 'telat 4× = tunjangan hilang');
  assert.equal(week({ masuk: Object.fromEntries(days.map(d => [d, '08:30'])) }).attendance_reward, 0, 'tidak pernah minus');
  assert.equal(week({ skip: ['2026-10-08'] }).attendance_reward, 0, 'mangkir menghilangkan tunjangan');
  const cuti = week({
    skip: ['2026-10-08'],
    leaves: [{ employee_id: employee.id, status: 'approved', leave_type: 'sick', start_date: '2026-10-08', end_date: '2026-10-08' }],
  });
  assert.equal(cuti.attendance_reward, 100000, 'sakit/cuti yang disetujui tidak menghilangkan tunjangan');
  assert.equal(week({ s: { ...R, punctualLateCut: 0 }, masuk: { '2026-10-06': '08:16' } }).attendance_reward, 0,
    'tanpa potongan per telat: telat sekali tetap menggugurkan (cara lama)');
  const lembur = week({ pulang: { '2026-10-07': at('2026-10-07', '18:45', '5'), '2026-10-08': at('2026-10-08', '19:00', '1') } });
  assert.equal(lembur.overtime_hours, 2, 'hanya hari dengan tombol Lembur yang dihitung');
}

console.log('Attendance policy and ZKTeco XLS parser tests passed.');
