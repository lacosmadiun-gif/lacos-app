import { eachDay, dayOfWeek } from './payroll-helper.js';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const PRESENT_STATUSES = new Set(['present', 'late', 'incomplete', 'duty']);
const LEAVE_STATUSES = new Set(['leave', 'sick', 'permission']);

export function wibDay(value) {
  if (!value) return '';
  return new Date(new Date(value).getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function wibMinuteOfDay(value) {
  const iso = new Date(new Date(value).getTime() + WIB_OFFSET_MS).toISOString();
  return Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
}

function timeToMinutes(value, fallback = '08:00') {
  const match = String(value || fallback).match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 480;
}

function leaveStatus(type) {
  if (type === 'sick') return 'sick';
  if (type === 'permission') return 'permission';
  if (type === 'unpaid') return 'absent';
  return 'leave';
}

export function attendancePolicyDefaults(settings = {}) {
  return {
    workdaysPerWeek: Number(settings.workdaysPerWeek ?? settings.payroll_workdays_per_week) || 6,
    startTime: String(settings.startTime ?? settings.attendance_start_time ?? '08:00').slice(0, 5),
    graceMinutes: Math.max(0, Number(settings.graceMinutes ?? settings.attendance_grace_minutes) || 0),
    lateRate: Math.max(0, Number(settings.lateRate ?? settings.attendance_late_deduction_per_minute) || 0),
    absenceConsumesLeave: settings.absenceConsumesLeave ?? settings.attendance_absence_consumes_leave ?? true,
    punctualReward: Math.max(0, Number(settings.punctualReward ?? settings.attendance_punctual_reward) || 0),
    punctualMinDays: Math.max(1, Number(settings.punctualMinDays ?? settings.attendance_punctual_min_days) || 1),
  };
}

export function workDates(from, to, settings = {}, calendar = []) {
  const policy = attendancePolicyDefaults(settings);
  const overrides = new Map((calendar || []).map(row => [String(row.calendar_date).slice(0, 10), row.day_type]));
  return eachDay(from, to).filter(date => {
    const override = overrides.get(date);
    if (override === 'holiday') return false;
    if (override === 'workday') return true;
    const dow = dayOfWeek(date);
    if (policy.workdaysPerWeek >= 7) return true;
    if (dow === 0) return false;
    if (policy.workdaysPerWeek <= 5 && dow === 6) return false;
    return true;
  });
}

/**
 * Build one auditable row per employee/day. Raw logs stay immutable; approved
 * leave and HR adjustments only affect the derived ledger.
 */
export function buildAttendanceLedger({
  employees = [], logs = [], leaves = [], adjustments = [], calendar = [],
  settings = {}, from, to,
}) {
  const policy = attendancePolicyDefaults(settings);
  const dates = workDates(from, to, policy, calendar);
  const employeeByUser = new Map(employees.filter(e => e.user_id).map(e => [e.user_id, e]));
  const logsBy = new Map();

  for (const log of logs) {
    const direct = log.employee_id ? employees.find(e => e.id === log.employee_id) : null;
    const employee = direct || employeeByUser.get(log.app_user_id);
    if (!employee || !log.punch_time) continue;
    const key = `${employee.id}:${wibDay(log.punch_time)}`;
    if (!logsBy.has(key)) logsBy.set(key, []);
    logsBy.get(key).push(log);
  }

  const adjustmentsBy = new Map((adjustments || []).map(a => [
    `${a.employee_id}:${String(a.attendance_date).slice(0, 10)}`,
    a,
  ]));

  const rows = [];
  const threshold = timeToMinutes(policy.startTime) + policy.graceMinutes;
  for (const employee of employees) {
    for (const date of dates) {
      const key = `${employee.id}:${date}`;
      const adjustment = adjustmentsBy.get(key);
      if (adjustment?.status === 'holiday' || adjustment?.status === 'off') continue;

      const dayLogs = (logsBy.get(key) || []).slice().sort(
        (a, b) => new Date(a.punch_time) - new Date(b.punch_time),
      );
      const leave = leaves.find(l => {
        if (l.status !== 'approved') return false;
        const matches = l.employee_id === employee.id || (!l.employee_id && employee.user_id && l.user_id === employee.user_id);
        return matches && l.start_date <= date && l.end_date >= date;
      });

      let status = 'absent';
      let checkIn = null;
      let checkOut = null;
      let lateMinutes = 0;
      let source = 'system';

      if (dayLogs.length) {
        checkIn = dayLogs[0].punch_time;
        checkOut = dayLogs.length > 1 ? dayLogs[dayLogs.length - 1].punch_time : null;
        lateMinutes = Math.max(0, wibMinuteOfDay(checkIn) - threshold);
        status = dayLogs.length < 2 ? 'incomplete' : (lateMinutes > 0 ? 'late' : 'present');
        source = 'machine';
      } else if (leave) {
        status = leaveStatus(leave.leave_type);
        source = 'leave';
      }

      if (adjustment) {
        status = adjustment.status;
        checkIn = adjustment.check_in || checkIn;
        checkOut = adjustment.check_out || checkOut;
        lateMinutes = status === 'late' && checkIn
          ? Math.max(0, wibMinuteOfDay(checkIn) - threshold)
          : 0;
        source = 'adjustment';
      }

      rows.push({
        employee_id: employee.id,
        app_user_id: employee.user_id || null,
        employee_name: employee.nama || employee.app_users?.nama || employee.nik || 'Karyawan',
        date,
        status,
        check_in: checkIn,
        check_out: checkOut,
        punch_count: dayLogs.length,
        late_minutes: lateMinutes,
        source,
        note: adjustment?.note || leave?.reason || null,
      });
    }
  }
  return rows;
}

export function summarizeAttendance(ledger, employees = [], settings = {}, options = {}) {
  const policy = attendancePolicyDefaults(settings);
  const byEmployee = new Map(employees.map(e => [e.id, {
    employee_id: e.id,
    present_days: 0,
    absent_days: 0,
    leave_days: 0,
    late_days: 0,
    late_minutes: 0,
    attendance_reward: 0,
    details: [],
  }]));

  for (const row of ledger) {
    const summary = byEmployee.get(row.employee_id);
    if (!summary) continue;
    summary.details.push(row);
    if (PRESENT_STATUSES.has(row.status)) summary.present_days += 1;
    if (row.status === 'absent') summary.absent_days += 1;
    if (LEAVE_STATUSES.has(row.status)) summary.leave_days += 1;
    if (row.status === 'late' || Number(row.late_minutes) > 0) summary.late_days += 1;
    summary.late_minutes += Number(row.late_minutes) || 0;
  }

  for (const summary of byEmployee.values()) {
    const eligible = options.rewardEnabled !== false
      && summary.present_days >= policy.punctualMinDays
      && summary.late_days === 0
      && summary.absent_days === 0;
    summary.attendance_reward = eligible ? policy.punctualReward : 0;
  }
  return byEmployee;
}

export function calculateAttendanceCompensation({
  summary = {}, settings = {}, grossSalary = 0, workdays = 0,
  leaveQuota = 0, configured = false,
}) {
  const policy = attendancePolicyDefaults(settings);
  if (!configured || workdays <= 0) {
    return {
      absentDays: 0, leaveQuotaUsed: 0, unpaidAbsentDays: 0,
      lateMinutes: 0, lateDeduction: 0, absenceDeduction: 0,
      attendanceDeduction: 0, attendanceReward: 0,
    };
  }
  const absentDays = Math.max(0, Number(summary.absent_days) || 0);
  const lateMinutes = Math.max(0, Number(summary.late_minutes) || 0);
  const leaveQuotaUsed = policy.absenceConsumesLeave
    ? Math.min(absentDays, Math.max(0, Number(leaveQuota) || 0))
    : 0;
  const unpaidAbsentDays = Math.max(0, absentDays - leaveQuotaUsed);
  const absenceDeduction = (Math.max(0, Number(grossSalary) || 0) / workdays) * unpaidAbsentDays;
  const lateDeduction = lateMinutes * policy.lateRate;
  return {
    absentDays,
    leaveQuotaUsed,
    unpaidAbsentDays,
    lateMinutes,
    lateDeduction,
    absenceDeduction,
    attendanceDeduction: absenceDeduction + lateDeduction,
    attendanceReward: Math.max(0, Number(summary.attendance_reward) || 0),
  };
}

export { PRESENT_STATUSES, LEAVE_STATUSES };
