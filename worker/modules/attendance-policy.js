import { eachDay, dayOfWeek, isRoutineWorkday } from './payroll-helper.js';
import { todayWib, WIB_OFFSET_MS } from './hr-common.js';

const PRESENT_STATUSES = new Set(['present', 'late', 'incomplete', 'duty']);
/** Cuti/izin berbayar — tidak memotong gaji */
const LEAVE_STATUSES = new Set(['leave', 'sick', 'permission']);

/** Tap berselang ≤ 5 menit dianggap satu tap (jari ditempel dua kali, sync ganda) */
export const TAP_DEDUP_MINUTES = 5;
/** Tap pertama & terakhir harus berjarak ≥ 60 menit untuk dianggap masuk + pulang */
export const MIN_SHIFT_MINUTES = 60;
/** Satu-satunya tap dianggap tap MASUK hanya bila terjadi ≤ 4 jam setelah batas telat */
export const SINGLE_TAP_CHECKIN_WINDOW_MINUTES = 240;
/**
 * Tap 00.00–04.00 WIB milik hari SEBELUMNYA kalau hari itu punya tap (pulang lembur lewat
 * tengah malam). Dulu tap pulang 01.30 menjadi tap masuk hari berikutnya: hari lembur jadi
 * `incomplete` dan telat hari berikutnya hilang.
 */
export const ROLLOVER_MINUTES = 240;
/**
 * Kode tombol mesin ZKTeco untuk lembur: 4 = Lembur Masuk (OT-In), 5 = Lembur Pulang (OT-Out).
 * 0 = Masuk, 1 = Pulang. Disimpan di `attendance_logs.status` oleh ADMS (kolom ke-3 ATTLOG) dan
 * agent (pyzk `punch`).
 */
const OVERTIME_PUNCH_STATES = new Set(['4', '5']);

export function wibDay(value) {
  if (!value) return '';
  return new Date(new Date(value).getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function wibMinuteOfDay(value) {
  const iso = new Date(new Date(value).getTime() + WIB_OFFSET_MS).toISOString();
  return Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
}

function timeToMinutes(value, fallback = '08:00') {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/) || String(fallback).match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 480;
}

function leaveStatus(type) {
  if (type === 'sick') return 'sick';
  if (type === 'permission') return 'permission';
  // Cuti di luar tanggungan: bukan mangkir. Dipotong langsung dari gaji dan
  // TIDAK memakan kuota cuti (dulu diperlakukan sebagai mangkir sehingga
  // kuota habis dulu sebelum gaji dipotong).
  if (type === 'unpaid') return 'unpaid';
  return 'leave';
}

export function attendancePolicyDefaults(settings = {}) {
  const wpw = Math.round(Number(settings.workdaysPerWeek ?? settings.payroll_workdays_per_week) || 6);
  return {
    workdaysPerWeek: Math.min(7, Math.max(1, wpw)),
    startTime: String(settings.startTime ?? settings.attendance_start_time ?? '08:00').slice(0, 5),
    graceMinutes: Math.max(0, Number(settings.graceMinutes ?? settings.attendance_grace_minutes) || 0),
    lateRate: Math.max(0, Number(settings.lateRate ?? settings.attendance_late_deduction_per_minute) || 0),
    absenceConsumesLeave: settings.absenceConsumesLeave ?? settings.attendance_absence_consumes_leave ?? true,
    punctualReward: Math.max(0, Number(settings.punctualReward ?? settings.attendance_punctual_reward) || 0),
    punctualMinDays: Math.max(1, Number(settings.punctualMinDays ?? settings.attendance_punctual_min_days) || 1),
    // Jam pulang (HH:MM) atau null = aturan pulang cepat mati.
    endTime: normalizeClock(settings.endTime ?? settings.attendance_end_time),
    // Potongan reward per hari telat; 0 = telat sekali, reward hangus (cara lama).
    punctualLateCut: Math.max(0, Number(settings.punctualLateCut ?? settings.attendance_punctual_late_cut) || 0),
    // Lembur dari tombol Lembur mesin mulai jam ini; null = lembur dari SPKL.
    overtimeStart: normalizeClock(settings.overtimeStart ?? settings.overtime_start_time),
    // Batas jam lembur per hari; 0 = tanpa batas.
    overtimeMaxHours: Math.max(0, Number(settings.overtimeMaxHoursPerDay ?? settings.overtime_max_hours_per_day ?? 4) || 0),
  };
}

function normalizeClock(value) {
  const v = String(value ?? '').slice(0, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;
}

/**
 * Tap pertama per karyawan (RPC hr_attendance_first_tap: { employees: {id: tgl},
 * users: {app_user_id: tgl} }) → Map(employee_id → 'YYYY-MM-DD'). Karyawan tanpa tap sama
 * sekali tidak masuk Map: belum ada bukti ia memakai mesin, jadi hari kosongnya bukan mangkir.
 */
export function trackedSinceMap(firstTap, employees = []) {
  const byEmployee = firstTap?.employees || {};
  const byUser = firstTap?.users || {};
  const out = new Map();
  for (const e of employees) {
    const dates = [byEmployee[e.id], e.user_id ? byUser[e.user_id] : null].filter(Boolean).sort();
    if (dates.length) out.set(e.id, String(dates[0]).slice(0, 10));
  }
  return out;
}

/**
 * Sejak kapan karyawan dilacak mesin: '' = seluruh periode, 'YYYY-MM-DD' = sejak tanggal
 * itu, null = tidak dilacak. `tracked`: null (semua — dipakai tes), Set (lama: punya mapping
 * PIN), atau Map dari trackedSinceMap.
 */
export function trackedSince(tracked, employeeId) {
  if (!tracked) return '';
  if (tracked instanceof Map) return tracked.has(employeeId) ? (tracked.get(employeeId) || '') : null;
  return tracked.has(employeeId) ? '' : null;
}

export function workDates(from, to, settings = {}, calendar = []) {
  const policy = attendancePolicyDefaults(settings);
  const overrides = new Map((calendar || []).map(row => [String(row.calendar_date).slice(0, 10), row.day_type]));
  return eachDay(from, to).filter(date => {
    const override = overrides.get(date);
    if (override === 'holiday') return false;
    if (override === 'workday') return true;
    return isRoutineWorkday(dayOfWeek(date), policy.workdaysPerWeek);
  });
}

/**
 * Irisan periode dengan masa kerja karyawan (join_date … exit_date).
 * null = karyawan tidak bekerja sama sekali di periode ini.
 */
export function employmentRange(employee, from, to) {
  const join = employee?.join_date ? String(employee.join_date).slice(0, 10) : null;
  const exit = employee?.exit_date ? String(employee.exit_date).slice(0, 10) : null;
  const start = join && join > from ? join : from;
  const end = exit && exit < to ? exit : to;
  return start <= end ? { start, end } : null;
}

/**
 * Tap bertanda Lembur (tombol 4/5). Impor XLS "Lap. Log Absen" tidak membawa tombol yang
 * ditekan (status '0'), jadi tidak pernah dihitung lembur.
 */
export function isOvertimePunch(log) {
  return OVERTIME_PUNCH_STATES.has(String(log?.status ?? '').trim());
}

/**
 * Lembur satu hari dari tombol Lembur di mesin (aturan pemilik 28 Okt 2026): tap Lembur
 * TERAKHIR sesudah jam mulai lembur; tap Pulang — sesudah jam itu pun — tidak dihitung.
 * Menit dibulatkan ke jam terdekat (17.29 → 0, 17.30 → 1, 18.10 → 1, 18.45 → 2), lalu
 * dibatasi `overtimeMaxHours` per hari. `date` = tanggal baris ledger: tap lewat tengah
 * malam yang ikut hari sebelumnya (rollOverMidnight) dihitung +24 jam.
 */
export function overtimeFromPunches(dayLogs = [], date, policy = {}) {
  const none = { minutes: 0, hours: 0, end: null };
  if (!policy.overtimeStart) return none;
  const start = timeToMinutes(policy.overtimeStart);
  let endMinute = -1;
  let endLog = null;
  for (const log of dayLogs) {
    if (!log?.punch_time || !isOvertimePunch(log)) continue;
    const minute = wibMinuteOfDay(log.punch_time) + (wibDay(log.punch_time) > date ? 1440 : 0);
    if (minute > endMinute) { endMinute = minute; endLog = log; }
  }
  if (!endLog || endMinute <= start) return none;
  const minutes = endMinute - start;
  let hours = Math.floor((minutes + 30) / 60);
  if (policy.overtimeMaxHours > 0) hours = Math.min(hours, policy.overtimeMaxHours);
  return { minutes, hours, end: new Date(endLog.punch_time).toISOString() };
}

/** Waktu tap (ms) terurut, tap yang berdekatan digabung */
export function effectiveTaps(dayLogs = []) {
  const times = dayLogs
    .map(l => new Date(l.punch_time).getTime())
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const out = [];
  for (const t of times) {
    if (!out.length || t - out[out.length - 1] > TAP_DEDUP_MINUTES * 60000) out.push(t);
  }
  return out;
}

/**
 * Pindahkan tap 00.00–04.00 WIB ke hari sebelumnya bila hari itu punya tap sebelum tengah
 * malam (pulang lembur). `logsBy`: Map(`${employee_id}:${tanggal}` → log[]), dimutasi.
 */
function rollOverMidnight(logsBy) {
  const moves = [];
  for (const [key, list] of logsBy) {
    const early = list.filter(l => wibMinuteOfDay(l.punch_time) < ROLLOVER_MINUTES);
    if (!early.length) continue;
    const employeeId = key.slice(0, key.lastIndexOf(':'));
    const prevKey = `${employeeId}:${wibDay(new Date(early[0].punch_time).getTime() - 86400000)}`;
    const prev = logsBy.get(prevKey);
    if (prev && prev.some(l => wibMinuteOfDay(l.punch_time) >= ROLLOVER_MINUTES)) moves.push([key, prevKey, early]);
  }
  for (const [key, prevKey, early] of moves) {
    logsBy.get(prevKey).push(...early);
    const rest = logsBy.get(key).filter(l => !early.includes(l));
    if (rest.length) logsBy.set(key, rest); else logsBy.delete(key);
  }
}

/**
 * Tanggal WIB yang punya minimal satu tap dari siapa pun (termasuk PIN yang belum dimapping)
 * — bukti mesin/agent hidup hari itu. Dipakai penjaga `no_data` di buildAttendanceLedger:
 * dulu mesin mati = semua karyawan mangkir (kuota cuti & gaji terpotong tanpa peringatan).
 */
export function datesWithTaps(logs = []) {
  const out = new Set();
  for (const l of logs) if (l?.punch_time) out.add(wibDay(l.punch_time));
  return out;
}

/**
 * Satu baris per karyawan per hari kerja. Log mentah tetap utuh; cuti yang
 * disetujui dan koreksi HR hanya mengubah ledger turunan.
 *
 * Status:
 *   present / late    — tap masuk & pulang
 *   incomplete        — hanya satu tap efektif (lupa tap masuk atau pulang)
 *   duty              — dinas (koreksi HR)
 *   leave/sick/permission — cuti/izin berbayar
 *   unpaid            — cuti di luar tanggungan (dipotong, tidak memakan kuota)
 *   absent            — tidak ada tap & tidak ada alasan
 *   untracked         — belum ada bukti karyawan memakai mesin pada hari itu:
 *                       belum dimapping, atau hari sebelum tap pertamanya. Tidak
 *                       bisa dibuktikan mangkir (dulu hari sebelum mesin/mapping
 *                       dipakai terhitung mangkir dan memotong gaji)
 *   upcoming          — hari ini / hari depan yang belum ada tap-nya. Hari ini yang SUDAH
 *                       ada tap-nya dihitung sedang berjalan: present/late dari tap masuk,
 *                       tanpa incomplete & pulang cepat (payroll difinalisasi tgl 25 siang).
 *   no_data           — hari kerja yang lewat tanpa satu pun tap dari SIAPA PUN (`daysWithData`):
 *                       mesin/agent mati, bukan mangkir. Tidak memotong, tidak menggugurkan reward.
 *   holiday / off     — koreksi HR "libur": baris `excluded`, bukan hari kerja.
 *
 * Pulang cepat (jam pulang diisi): hari hadir/telat yang tap pulangnya sebelum jam pulang
 * diberi `early_leave_minutes`. Hanya penanda — tidak memotong gaji — tapi menggugurkan
 * reward kehadiran seperti telat (summarizeAttendance).
 *
 * @param {Map<string,string>|Set<string>|null} trackedEmployeeIds  lihat trackedSince.
 *   null = anggap semua ter-track (dipakai tes).
 */
export function buildAttendanceLedger({
  employees = [], logs = [], leaves = [], adjustments = [], calendar = [],
  settings = {}, from, to, today = todayWib(), trackedEmployeeIds = null, daysWithData = null,
}) {
  const policy = attendancePolicyDefaults(settings);
  const dates = workDates(from, to, policy, calendar);
  const byId = new Map(employees.map(e => [e.id, e]));
  const employeeByUser = new Map(employees.filter(e => e.user_id).map(e => [e.user_id, e]));
  const logsBy = new Map();

  for (const log of logs) {
    // Log yang sudah bertaut ke profil dicocokkan lewat profil itu saja; akun login hanya
    // untuk log lama tanpa employee_id (akun bisa dipindah ke karyawan lain).
    const employee = log.employee_id
      ? byId.get(log.employee_id)
      : (log.app_user_id && employeeByUser.get(log.app_user_id));
    if (!employee || !log.punch_time) continue;
    const key = `${employee.id}:${wibDay(log.punch_time)}`;
    if (!logsBy.has(key)) logsBy.set(key, []);
    logsBy.get(key).push(log);
  }
  rollOverMidnight(logsBy);

  const adjustmentsBy = new Map((adjustments || []).map(a => [
    `${a.employee_id}:${String(a.attendance_date).slice(0, 10)}`,
    a,
  ]));

  const rows = [];
  const threshold = timeToMinutes(policy.startTime) + policy.graceMinutes;
  const checkinCutoff = threshold + SINGLE_TAP_CHECKIN_WINDOW_MINUTES;
  const endMinute = policy.endTime ? timeToMinutes(policy.endTime) : null;

  for (const employee of employees) {
    const range = employmentRange(employee, from, to);
    if (!range) continue;
    const since = trackedSince(trackedEmployeeIds, employee.id);

    for (const date of dates) {
      if (date < range.start || date > range.end) continue;
      const tracked = since !== null && date >= since;
      const key = `${employee.id}:${date}`;
      const adjustment = adjustmentsBy.get(key);
      if (adjustment?.status === 'holiday' || adjustment?.status === 'off') {
        // Tetap tampil (dulu barisnya hilang, koreksinya tidak bisa dibatalkan dari layar),
        // tapi bukan hari kerja: summarizeAttendance melewatinya.
        rows.push({
          employee_id: employee.id, app_user_id: employee.user_id || null,
          employee_name: employee.nama || employee.app_users?.nama || employee.nik || 'Karyawan',
          date, status: adjustment.status, check_in: null, check_out: null,
          punch_count: (logsBy.get(key) || []).length, late_minutes: 0, early_leave_minutes: 0,
          overtime_minutes: 0, overtime_hours: 0, overtime_end: null,
          source: 'adjustment', tracked, excluded: true, note: adjustment.note || null,
        });
        continue;
      }

      const dayLogs = logsBy.get(key) || [];
      const taps = effectiveTaps(dayLogs);
      const leave = leaves.find(l => {
        if (l.status !== 'approved') return false;
        const matches = l.employee_id === employee.id
          || (!l.employee_id && employee.user_id && l.user_id === employee.user_id);
        return matches && String(l.start_date).slice(0, 10) <= date && String(l.end_date).slice(0, 10) >= date;
      });

      let status = 'absent';
      let checkIn = null;
      let checkOut = null;
      let lateMinutes = 0;
      let earlyLeaveMinutes = 0;
      let source = 'system';

      if (taps.length) {
        source = 'machine';
        const first = taps[0];
        const last = taps[taps.length - 1];
        const firstMinute = wibMinuteOfDay(first);
        const fullShift = taps.length >= 2 && last - first >= MIN_SHIFT_MINUTES * 60000;
        if (date === today) {
          // Hari ini belum selesai: payroll bulanan difinalisasi tanggal 25 siang. Dulu satu tap
          // masuk hari ini = `incomplete` (reward gugur) sementara yang tidak masuk = `upcoming`.
          if (firstMinute <= checkinCutoff) {
            checkIn = new Date(first).toISOString();
            lateMinutes = Math.max(0, firstMinute - threshold);
          }
          if (fullShift) checkOut = new Date(last).toISOString();
          status = lateMinutes > 0 ? 'late' : 'present';
        } else if (fullShift && firstMinute > checkinCutoff) {
          // Dua tap sore (lupa tap masuk): jam masuk tidak diketahui. Dulu tap 16.00 dihitung
          // sebagai tap masuk — telat 480 menit.
          status = 'incomplete';
          checkOut = new Date(last).toISOString();
        } else if (fullShift) {
          checkIn = new Date(first).toISOString();
          checkOut = new Date(last).toISOString();
          lateMinutes = Math.max(0, firstMinute - threshold);
          status = lateMinutes > 0 ? 'late' : 'present';
          // Pulang lewat tengah malam (ROLLOVER_MINUTES) bukan pulang cepat.
          if (endMinute !== null && wibDay(last) === date) earlyLeaveMinutes = Math.max(0, endMinute - wibMinuteOfDay(checkOut));
        } else {
          // Satu tap efektif. Tap pagi = tap masuk (telat dihitung darinya);
          // tap sore = tap pulang, jam masuk tidak diketahui. Dulu satu tap
          // pulang pukul 17:00 tercatat telat 540 menit.
          status = 'incomplete';
          const minute = wibMinuteOfDay(first);
          if (minute <= checkinCutoff) {
            checkIn = new Date(first).toISOString();
            lateMinutes = Math.max(0, minute - threshold);
          } else {
            checkOut = new Date(last).toISOString();
          }
        }
      } else if (leave) {
        status = leaveStatus(leave.leave_type);
        source = 'leave';
      } else if (!tracked) {
        status = 'untracked';
        source = 'none';
      } else if (date >= today) {
        status = 'upcoming';
        source = 'none';
      } else if (daysWithData && !daysWithData.has(date)) {
        status = 'no_data';
        source = 'none';
      }

      if (adjustment) {
        status = adjustment.status;
        checkIn = adjustment.check_in || checkIn;
        checkOut = adjustment.check_out || checkOut;
        lateMinutes = status === 'late' && checkIn
          ? Math.max(0, wibMinuteOfDay(checkIn) - threshold)
          : 0;
        // Koreksi HR = keputusan HR atas hari itu; penanda pulang cepat dari mesin tidak dibawa.
        earlyLeaveMinutes = 0;
        source = 'adjustment';
      }

      const overtime = overtimeFromPunches(dayLogs, date, policy);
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
        early_leave_minutes: earlyLeaveMinutes,
        overtime_minutes: overtime.minutes,
        overtime_hours: overtime.hours,
        overtime_end: overtime.end,
        source,
        tracked,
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
    expected_days: 0,
    present_days: 0,
    absent_days: 0,
    leave_days: 0,
    unpaid_leave_days: 0,
    incomplete_days: 0,
    untracked_days: 0,
    upcoming_days: 0,
    no_data_days: 0,
    late_days: 0,
    late_minutes: 0,
    early_leave_days: 0,
    early_leave_minutes: 0,
    overtime_hours: 0,
    attendance_reward: 0,
    details: [],
  }]));

  for (const row of ledger) {
    const summary = byEmployee.get(row.employee_id);
    if (!summary) continue;
    summary.details.push(row);
    if (row.excluded) continue; // koreksi libur — bukan hari kerja
    summary.expected_days += 1;
    if (PRESENT_STATUSES.has(row.status)) summary.present_days += 1;
    if (row.status === 'incomplete') summary.incomplete_days += 1;
    if (row.status === 'absent') summary.absent_days += 1;
    if (LEAVE_STATUSES.has(row.status)) summary.leave_days += 1;
    if (row.status === 'unpaid') summary.unpaid_leave_days += 1;
    if (row.status === 'untracked') summary.untracked_days += 1;
    if (row.status === 'upcoming') summary.upcoming_days += 1;
    if (row.status === 'no_data') summary.no_data_days += 1;
    if (row.status === 'late' || Number(row.late_minutes) > 0) summary.late_days += 1;
    summary.late_minutes += Number(row.late_minutes) || 0;
    summary.overtime_hours += Number(row.overtime_hours) || 0;
    if (Number(row.early_leave_minutes) > 0) {
      summary.early_leave_days += 1;
      summary.early_leave_minutes += Number(row.early_leave_minutes);
    }
  }

  for (const summary of byEmployee.values()) {
    // Reward = hadir lengkap & tepat waktu yang BISA dibuktikan. Hari
    // incomplete ikut menggugurkan: kalau tidak, lupa tap masuk saat telat
    // justru menyelamatkan reward. Karyawan tanpa mapping mesin tidak bisa
    // dibuktikan tepat waktu, jadi tidak otomatis dapat reward. Pulang cepat
    // menggugurkan reward seperti telat (keputusan pemilik, 9 Okt 2026).
    // Cuti/sakit/izin yang disetujui tidak menggugurkan; mangkir menggugurkan (28 Okt 2026).
    const eligible = options.rewardEnabled !== false
      && summary.expected_days > 0
      && summary.present_days >= policy.punctualMinDays
      && summary.early_leave_days === 0
      && summary.absent_days === 0
      && summary.incomplete_days === 0
      && summary.untracked_days === 0;
    // Dengan potongan per telat (aturan 28 Okt 2026: 100rb − 25rb per telat, 4× telat = 0);
    // tanpa itu telat sekali menggugurkan seluruhnya seperti dulu. `rewardScale` = bagian reward
    // bulanan untuk rentang ini (payroll mingguan ¼); potongan per telat tidak ikut diskala.
    const scale = Number.isFinite(options.rewardScale) ? Math.max(0, options.rewardScale) : 1;
    const base = policy.punctualReward * scale;
    const reward = policy.punctualLateCut > 0
      ? Math.max(0, base - summary.late_days * policy.punctualLateCut)
      : (summary.late_days === 0 ? base : 0);
    summary.attendance_reward = eligible ? reward : 0;
  }
  return byEmployee;
}

/**
 * Potongan kehadiran.
 *
 * Mangkir memakai sisa kuota cuti lebih dulu (kalau kebijakannya begitu),
 * sisanya dipotong per hari = gaji periode ÷ hari kerja periode. Cuti di luar
 * tanggungan langsung dipotong tanpa menyentuh kuota. Telat dipotong per menit.
 */
export function calculateAttendanceCompensation({
  summary = {}, settings = {}, grossSalary = 0, workdays = 0, leaveQuota = 0, lateDeduction: lateGiven = null,
}) {
  const policy = attendancePolicyDefaults(settings);
  const absentDays = Math.max(0, Number(summary.absent_days) || 0);
  const unpaidLeaveDays = Math.max(0, Number(summary.unpaid_leave_days) || 0);
  const lateMinutes = Math.max(0, Number(summary.late_minutes) || 0);
  const leaveQuotaUsed = policy.absenceConsumesLeave
    ? Math.min(absentDays, Math.max(0, Number(leaveQuota) || 0))
    : 0;
  const unpaidAbsentDays = Math.max(0, absentDays - leaveQuotaUsed);
  const dailyRate = workdays > 0 ? Math.max(0, Number(grossSalary) || 0) / workdays : 0;
  const absenceDeduction = dailyRate * (unpaidAbsentDays + unpaidLeaveDays);
  // `lateGiven`: potongan telat yang sudah dihitung pemanggil (dasar gaji pokok, per hari — payroll-compute).
  const lateDeduction = lateGiven == null ? lateMinutes * policy.lateRate : Math.max(0, Number(lateGiven) || 0);
  return {
    absentDays,
    unpaidLeaveDays,
    leaveQuotaUsed,
    unpaidAbsentDays,
    lateMinutes,
    dailyRate,
    lateDeduction,
    absenceDeduction,
    attendanceDeduction: absenceDeduction + lateDeduction,
    attendanceReward: Math.max(0, Number(summary.attendance_reward) || 0),
  };
}

export { PRESENT_STATUSES, LEAVE_STATUSES };
