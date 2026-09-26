import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  buildAttendanceLedger,
  calculateAttendanceCompensation,
  summarizeAttendance,
  workDates,
} from '../worker/modules/attendance-policy.js';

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
  configured: true,
});
assert.equal(compensation.unpaidAbsentDays, 1);
assert.equal(compensation.absenceDeduction, 100000);
assert.equal(compensation.lateDeduction, 5000);
assert.equal(compensation.attendanceDeduction, 105000);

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

console.log('Attendance policy and ZKTeco XLS parser tests passed.');
