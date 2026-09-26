import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import {
  resolvePeriod,
  getPayrollSettings,
  prorateForPeriod,
} from './payroll-helper.js';
import {
  buildAttendanceLedger,
  calculateAttendanceCompensation,
  summarizeAttendance,
  workDates,
} from './attendance-policy.js';

/**
 * Payroll — hitung, finalisasi (akui beban), bayar (keluarkan kas).
 *
 * Alur akuntansi sengaja dipecah dua langkah supaya "sudah dihitung tapi belum
 * dibayar" punya tempat berdiri di neraca:
 *
 *   finalize → Dr 5-4001 Biaya Gaji
 *                Cr 1-1500 Piutang Kasbon Karyawan   (potongan kasbon)
 *                Cr 2-1004 Hutang Gaji               (sisa yang harus dibayar)
 *
 *   pay      → Dr 2-1004 Hutang Gaji
 *                Cr 1-1101/1-1102 Kas/Bank
 *
 * Beban gaji WAJIB masuk jurnal: modul order sengaja tidak membebankan jasa
 * in-house ke HPP karena biayanya dianggap sudah tercakup di payroll. Kalau
 * payroll tidak menjurnal, biaya tenaga kerja hilang dari laba rugi dan laba
 * jadi terlalu tinggi.
 */
export function createPayrollHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps(
    'createPayrollHandler',
    { sbFetch, ok, err, respond, hasPermission },
    ['sbFetch', 'ok', 'err', 'respond', 'hasPermission'],
  );

  const deny = (origin, perm) =>
    err(`Forbidden — butuh izin ${perm}`, 403, origin);
  const todayWib = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);

  /** Tolak posting ke periode yang sudah ditutup (sejalan dengan order done) */
  async function assertPeriodOpen(env, tanggal, origin) {
    const { data } = await sbFetch(
      env,
      `/closed_periods?period_start=lte.${tanggal}&period_end=gte.${tanggal}&select=period_start,period_end&limit=1`,
    );
    if (Array.isArray(data) && data.length > 0) {
      const cp = data[0];
      return err(
        `Periode ${cp.period_start} s/d ${cp.period_end} sudah ditutup — tidak bisa posting payroll ke dalamnya. Buka kembali periode dulu dari menu Tutup Buku.`,
        422,
        origin,
      );
    }
    return null;
  }

  /** account_id (tabel accounts) → COA kas/bank yang tertaut */
  async function resolvePaymentCoa(env, accountId) {
    const { data } = await sbFetch(
      env,
      '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=id,kode,linked_account_id&limit=50',
    );
    const coas = Array.isArray(data) ? data : [];
    if (accountId) {
      const match = coas.find(c => c.linked_account_id === accountId);
      if (match) return match.kode;
    }
    const fallback = coas.find(c => c.linked_account_id) || coas[0];
    return fallback?.kode || '1-1101';
  }

  /**
   * Susun rincian payroll untuk satu periode.
   * Dipakai bersama oleh `calculate` (preview) dan `finalize` (posting) supaya
   * angka yang ditampilkan dan angka yang dibukukan tidak bisa berbeda.
   */
  async function buildPayrollItems(env, period) {
    const { period_start: from, period_end: to, pay_cycle } = period;
    const settings = await getPayrollSettings(sbFetch, env);
    const warnings = [];

    const fromUtc = new Date(`${from}T00:00:00+07:00`).toISOString();
    const toExclusive = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86400000).toISOString();
    const [empRes, loanRes, otRes, leaveRes, logRes, adjustmentRes, calendarRes, mappingRes] = await Promise.all([
      sbFetch(env, '/employee_profiles?select=*,app_users!user_id(id,nama)'),
      sbFetch(env, '/employee_loans?status=eq.active&select=id,user_id,employee_id,monthly_deduction,remaining_amount'),
      sbFetch(env, `/overtime_requests?status=eq.approved&date=gte.${from}&date=lte.${to}&select=user_id,employee_id,duration_hours`),
      sbFetch(env, `/leave_requests?status=eq.approved&start_date=lte.${to}&end_date=gte.${from}&select=user_id,employee_id,leave_type,start_date,end_date,status,reason`),
      sbFetch(env, `/attendance_logs?punch_time=gte.${encodeURIComponent(fromUtc)}&punch_time=lt.${encodeURIComponent(toExclusive)}&select=employee_id,app_user_id,punch_time&limit=20000`),
      sbFetch(env, `/attendance_day_adjustments?attendance_date=gte.${from}&attendance_date=lte.${to}&select=*&limit=10000`),
      sbFetch(env, `/attendance_calendar?calendar_date=gte.${from}&calendar_date=lte.${to}&select=*&limit=1000`),
      sbFetch(env, '/attendance_device_users?employee_id=not.is.null&select=employee_id&limit=10000'),
    ]);

    const employees = Array.isArray(empRes.data) ? empRes.data : [];
    const loans     = Array.isArray(loanRes.data) ? loanRes.data : [];
    const overtimes = Array.isArray(otRes.data) ? otRes.data : [];
    const leaves    = Array.isArray(leaveRes.data) ? leaveRes.data : [];
    const logs      = Array.isArray(logRes.data) ? logRes.data : [];
    const adjustments = Array.isArray(adjustmentRes.data) ? adjustmentRes.data : [];
    const calendar = Array.isArray(calendarRes.data) ? calendarRes.data : [];
    const mappings = Array.isArray(mappingRes.data) ? mappingRes.data : [];

    // Karyawan hanya ikut run yang cocok dengan siklus bayarnya
    const scoped = employees.filter(e => (e.pay_cycle || 'monthly') === pay_cycle);
    if (!scoped.length) {
      warnings.push(`Tidak ada karyawan dengan siklus bayar "${pay_cycle}"`);
    }

    // Kasbon: satu karyawan bisa punya lebih dari satu pinjaman aktif
    const loansByEmployee = new Map();
    for (const l of loans) {
      const emp = l.employee_id || employees.find(e => e.user_id && e.user_id === l.user_id)?.id;
      if (!emp) continue;
      if (!loansByEmployee.has(emp)) loansByEmployee.set(emp, []);
      loansByEmployee.get(emp).push(l);
    }

    const otHoursByEmployee = new Map();
    for (const ot of overtimes) {
      const emp = ot.employee_id || employees.find(e => e.user_id && e.user_id === ot.user_id)?.id;
      if (!emp) continue;
      otHoursByEmployee.set(emp, (otHoursByEmployee.get(emp) || 0) + (Number(ot.duration_hours) || 0));
    }

    const ledger = buildAttendanceLedger({ employees: scoped, logs, leaves, adjustments, calendar, settings, from, to });
    const attendanceByEmployee = summarizeAttendance(ledger, scoped, settings, { rewardEnabled: pay_cycle === 'monthly' });
    const workdays = workDates(from, to, settings, calendar).length;
    const mappedEmployees = new Set(mappings.map(m => m.employee_id).filter(Boolean));
    const adjustedEmployees = new Set(adjustments.map(a => a.employee_id).filter(Boolean));

    const items = scoped.map(emp => {
      const uid = emp.user_id;

      const basic = pay_cycle === 'weekly'
        ? prorateForPeriod(emp.basic_salary, from, to, settings.workdaysPerWeek)
        : Number(emp.basic_salary) || 0;
      const allow = pay_cycle === 'weekly'
        ? prorateForPeriod(emp.allowance, from, to, settings.workdaysPerWeek)
        : Number(emp.allowance) || 0;

      const otHours = otHoursByEmployee.get(emp.id) || 0;
      const otPay   = otHours * settings.overtimeRate;

      const attendance = attendanceByEmployee.get(emp.id) || {};
      const attendanceConfigured = mappedEmployees.has(emp.id) || adjustedEmployees.has(emp.id);
      const presentDays = Number(attendance.present_days) || 0;
      const leaveDays = Number(attendance.leave_days) || 0;
      const compensation = calculateAttendanceCompensation({
        summary: attendance,
        settings,
        grossSalary: basic + allow,
        workdays,
        leaveQuota: emp.leave_quota,
        configured: attendanceConfigured,
      });
      const {
        absentDays, leaveQuotaUsed, unpaidAbsentDays, lateMinutes,
        lateDeduction, attendanceDeduction, attendanceReward,
      } = compensation;
      if (!attendanceConfigured) {
        warnings.push(`${emp.nama || emp.app_users?.nama || emp.nik || uid || 'Karyawan'}: belum dimapping ke ID mesin — potongan/reward kehadiran dilewati`);
      }

      const earnings = basic + allow + otPay + attendanceReward;
      const afterAbsence = Math.max(0, earnings - attendanceDeduction);

      // Potongan kasbon tidak boleh melebihi sisa pinjaman maupun sisa gaji
      let loanDeduction = 0;
      const loanPlan = [];
      let budget = afterAbsence;
      for (const loan of (loansByEmployee.get(emp.id) || [])) {
        if (budget <= 0) break;
        const want = Math.min(
          Number(loan.monthly_deduction) || 0,
          Number(loan.remaining_amount) || 0,
          budget,
        );
        if (want <= 0) continue;
        loanPlan.push({ loan_id: loan.id, amount: Math.round(want) });
        loanDeduction += want;
        budget -= want;
      }

      const net = Math.max(0, afterAbsence - loanDeduction);

      return {
        employee_id: emp.id,
        user_id: uid || null,
        nama: emp.nama || emp.app_users?.nama || emp.nik || 'Karyawan',
        basic_salary: Math.round(basic),
        allowance: Math.round(allow),
        overtime_hours: otHours,
        overtime_pay: Math.round(otPay),
        spk_incentives: 0,
        expected_workdays: attendance?.details?.length || workdays,
        present_days: presentDays,
        absent_days: absentDays,
        leave_quota_used: leaveQuotaUsed,
        unpaid_absent_days: unpaidAbsentDays,
        late_minutes: lateMinutes,
        late_deduction: Math.round(lateDeduction),
        attendance_reward: Math.round(attendanceReward),
        attendance_details: { days: attendance.details || [] },
        attendance_deduction: Math.round(attendanceDeduction),
        loan_deduction: Math.round(loanDeduction),
        net_salary: Math.round(net),
        _loan_plan: loanPlan,
        _leave_quota_days: leaveQuotaUsed,
      };
    });

    const total = items.reduce((s, it) => s + it.net_salary, 0);
    return { items, total, warnings, settings, workdays };
  }

  async function handlePayroll(request, env, origin, subPath, user) {
    const method = request.method;
    const sub = String(subPath || '').replace(/\/+$/, '');

    // ── PARAMETER PAYROLL ─────────────────────────────────────────────────────
    // Tarif lembur dulu hardcode Rp 25.000/jam di file ini; naik UMR berarti
    // edit kode + deploy. Sekarang jadi setting yang bisa diubah dari aplikasi.
    if (sub === 'settings') {
      if (method === 'GET') {
        if (!hasPermission(user, 'hr:payroll_view')) return deny(origin, 'hr:payroll_view');
        const s = await getPayrollSettings(sbFetch, env);
        return ok({
          overtime_rate_per_hour: s.overtimeRate,
          payroll_workdays_per_week: s.workdaysPerWeek,
          attendance_start_time: s.startTime,
          attendance_grace_minutes: s.graceMinutes,
          attendance_late_deduction_per_minute: s.lateRate,
          attendance_absence_consumes_leave: s.absenceConsumesLeave,
          attendance_punctual_reward: s.punctualReward,
          attendance_punctual_min_days: s.punctualMinDays,
        }, origin);
      }
      if (method === 'PUT') {
        if (!hasPermission(user, 'hr:payroll_process')) return deny(origin, 'hr:payroll_process');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }

        const patch = {};
        if (body.overtime_rate_per_hour !== undefined) {
          const rate = Number(body.overtime_rate_per_hour);
          if (!Number.isFinite(rate) || rate < 0) return err('Tarif lembur tidak valid', 400, origin);
          patch.overtime_rate_per_hour = Math.round(rate);
        }
        if (body.payroll_workdays_per_week !== undefined) {
          const wd = Number(body.payroll_workdays_per_week);
          if (!Number.isInteger(wd) || wd < 1 || wd > 7) return err('Hari kerja per minggu harus 1–7', 400, origin);
          patch.payroll_workdays_per_week = wd;
        }
        if (body.attendance_start_time !== undefined) {
          const start = String(body.attendance_start_time || '');
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return err('Jam masuk tidak valid', 400, origin);
          patch.attendance_start_time = start;
        }
        if (body.attendance_grace_minutes !== undefined) {
          const grace = Number(body.attendance_grace_minutes);
          if (!Number.isInteger(grace) || grace < 0 || grace > 240) return err('Toleransi telat harus 0–240 menit', 400, origin);
          patch.attendance_grace_minutes = grace;
        }
        if (body.attendance_late_deduction_per_minute !== undefined) {
          const rate = Number(body.attendance_late_deduction_per_minute);
          if (!Number.isFinite(rate) || rate < 0) return err('Potongan telat tidak valid', 400, origin);
          patch.attendance_late_deduction_per_minute = Math.round(rate);
        }
        if (body.attendance_absence_consumes_leave !== undefined) {
          patch.attendance_absence_consumes_leave = Boolean(body.attendance_absence_consumes_leave);
        }
        if (body.attendance_punctual_reward !== undefined) {
          const reward = Number(body.attendance_punctual_reward);
          if (!Number.isFinite(reward) || reward < 0) return err('Reward kehadiran tidak valid', 400, origin);
          patch.attendance_punctual_reward = Math.round(reward);
        }
        if (body.attendance_punctual_min_days !== undefined) {
          const minDays = Number(body.attendance_punctual_min_days);
          if (!Number.isInteger(minDays) || minDays < 1 || minDays > 31) return err('Minimum hari hadir harus 1–31', 400, origin);
          patch.attendance_punctual_min_days = minDays;
        }
        if (!Object.keys(patch).length) return err('Tidak ada perubahan', 400, origin);

        const { ok: saved } = await sbFetch(env, '/settings?id=eq.1', {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        if (!saved) return err('Gagal simpan parameter payroll', 500, origin);
        const s = await getPayrollSettings(sbFetch, env);
        return ok({
          overtime_rate_per_hour: s.overtimeRate,
          payroll_workdays_per_week: s.workdaysPerWeek,
          attendance_start_time: s.startTime,
          attendance_grace_minutes: s.graceMinutes,
          attendance_late_deduction_per_minute: s.lateRate,
          attendance_absence_consumes_leave: s.absenceConsumesLeave,
          attendance_punctual_reward: s.punctualReward,
          attendance_punctual_min_days: s.punctualMinDays,
        }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── LIST PERIODE ──────────────────────────────────────────────────────────
    if (method === 'GET' && (!sub || sub === 'periods')) {
      if (!hasPermission(user, 'hr:payroll_view')) return deny(origin, 'hr:payroll_view');
      const { ok: o, data } = await sbFetch(
        env,
        '/payrolls?select=*,payroll_items(*,app_users!user_id(id,nama))&order=period_start.desc',
      );
      if (!o) {
        const fb = await sbFetch(env, '/payrolls?order=period_start.desc');
        return ok(fb.data || [], origin);
      }
      return ok(data || [], origin);
    }

    // ── HITUNG (preview, tidak menulis apa pun) ───────────────────────────────
    if (method === 'POST' && sub === 'calculate') {
      if (!hasPermission(user, 'hr:payroll_view')) return deny(origin, 'hr:payroll_view');

      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }

      let period;
      try { period = resolvePeriod(body); } catch (e) { return err(e.message, 400, origin); }
      if (period.period_end > todayWib()) return err('Periode payroll tidak boleh melewati hari ini', 400, origin);

      const { items, total, warnings, settings, workdays } = await buildPayrollItems(env, period);

      return ok({
        ...period,
        month: Number(period.period_start.slice(5, 7)),
        year:  Number(period.period_start.slice(0, 4)),
        total_amount: total,
        expected_workdays: workdays,
        overtime_rate: settings.overtimeRate,
        items: items.map(({ _loan_plan, _leave_quota_days, ...rest }) => rest),
        warnings,
      }, origin);
    }

    // ── FINALISASI — kunci periode + akui beban gaji ──────────────────────────
    if (method === 'POST' && sub === 'finalize') {
      if (!hasPermission(user, 'hr:payroll_process')) return deny(origin, 'hr:payroll_process');

      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }

      let period;
      try { period = resolvePeriod(body); } catch (e) { return err(e.message, 400, origin); }
      if (period.period_end > todayWib()) return err('Periode payroll tidak boleh melewati hari ini', 400, origin);

      const closed = await assertPeriodOpen(env, period.period_end, origin);
      if (closed) return closed;

      // Periode yang sudah dibayar tidak boleh ditimpa diam-diam
      const { data: existing } = await sbFetch(
        env,
        `/payrolls?pay_cycle=eq.${period.pay_cycle}&period_start=eq.${period.period_start}&period_end=eq.${period.period_end}&select=id,status,je_id&limit=1`,
      );
      const prev = Array.isArray(existing) && existing.length ? existing[0] : null;
      if (prev && prev.status === 'paid') {
        return err('Periode payroll ini sudah dibayar — tidak bisa difinalisasi ulang.', 422, origin);
      }

      // Finalisasi ulang: KEMBALIKAN dulu sisa kasbon yang dipotong run sebelumnya.
      // Tanpa langkah ini, perhitungan berikutnya membaca saldo yang sudah
      // berkurang lalu memotongnya lagi — kasbon terpotong dua kali untuk satu
      // periode yang sama.
      if (prev) {
        const { data: prevDeds } = await sbFetch(
          env,
          `/employee_loan_deductions?payroll_id=eq.${prev.id}&select=loan_id,amount`,
        );
        for (const ded of (Array.isArray(prevDeds) ? prevDeds : [])) {
          const { data: loanRow } = await sbFetch(
            env,
            `/employee_loans?id=eq.${ded.loan_id}&select=remaining_amount,total_amount&limit=1`,
          );
          const row = Array.isArray(loanRow) ? loanRow[0] : null;
          if (!row) continue;
          const pulih = Math.min(
            Number(row.total_amount) || 0,
            (Number(row.remaining_amount) || 0) + (Number(ded.amount) || 0),
          );
          await sbFetch(env, `/employee_loans?id=eq.${ded.loan_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              remaining_amount: pulih,
              status: pulih > 0 ? 'active' : 'paid_off',
              updated_at: new Date().toISOString(),
            }),
          }).catch(() => {});
        }
        await sbFetch(env, `/employee_loan_deductions?payroll_id=eq.${prev.id}`, { method: 'DELETE' }).catch(() => {});

        const { data: previousLeaveDeductions } = await sbFetch(
          env,
          `/payroll_attendance_leave_deductions?payroll_id=eq.${prev.id}&select=employee_id,days`,
        );
        for (const deduction of (Array.isArray(previousLeaveDeductions) ? previousLeaveDeductions : [])) {
          const { data: employeeRows } = await sbFetch(
            env,
            `/employee_profiles?id=eq.${deduction.employee_id}&select=leave_quota&limit=1`,
          );
          const employee = Array.isArray(employeeRows) ? employeeRows[0] : null;
          if (!employee) continue;
          await sbFetch(env, `/employee_profiles?id=eq.${deduction.employee_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              leave_quota: Math.max(0, Number(employee.leave_quota) || 0) + (Number(deduction.days) || 0),
              updated_at: new Date().toISOString(),
            }),
          }).catch(() => {});
        }
        await sbFetch(env, `/payroll_attendance_leave_deductions?payroll_id=eq.${prev.id}`, { method: 'DELETE' }).catch(() => {});
      }

      // Angka dihitung ulang di server — payload client hanya menentukan periode.
      // Menerima nominal dari client berarti gaji bisa dikarang dari sisi browser.
      const { items, total, warnings } = await buildPayrollItems(env, period);
      if (!items.length) return err('Tidak ada karyawan untuk periode ini', 422, origin);

      const headerPayload = {
        period_month: Number(period.period_start.slice(5, 7)),
        period_year:  Number(period.period_start.slice(0, 4)),
        period_start: period.period_start,
        period_end:   period.period_end,
        pay_cycle:    period.pay_cycle,
        status:       'finalized',
        total_amount: total,
        created_by:   user?.userId || null,
        updated_at:   new Date().toISOString(),
      };

      let header;
      if (prev) {
        const { ok: oU, data: upd } = await sbFetch(env, `/payrolls?id=eq.${prev.id}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(headerPayload),
        });
        if (!oU) return err('Gagal update header payroll', 500, origin);
        header = Array.isArray(upd) ? upd[0] : upd;

        // Jurnal & item lama dibuang; jejak potongan kasbon sudah dibersihkan
        // di atas bersamaan dengan pemulihan saldonya.
        if (prev.je_id) {
          await sbFetch(env, `/journal_lines?journal_entry_id=eq.${prev.je_id}`, { method: 'DELETE' }).catch(() => {});
          await sbFetch(env, `/journal_entries?id=eq.${prev.je_id}`, { method: 'DELETE' }).catch(() => {});
        }
        await sbFetch(env, `/payroll_items?payroll_id=eq.${prev.id}`, { method: 'DELETE' }).catch(() => {});
      } else {
        const { ok: oH, data: ins } = await sbFetch(env, '/payrolls', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(headerPayload),
        });
        if (!oH) return err('Gagal simpan header payroll', 500, origin);
        header = Array.isArray(ins) ? ins[0] : ins;
      }
      if (!header?.id) return err('Header payroll tidak terbentuk', 500, origin);

      const { ok: oIt, data: savedItems } = await sbFetch(env, '/payroll_items', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(items.map(it => ({
          payroll_id:           header.id,
          employee_id:          it.employee_id || null,
          user_id:              it.user_id || null,
          nama:                 it.nama || null,
          basic_salary:         it.basic_salary,
          allowance:            it.allowance,
          overtime_hours:       it.overtime_hours,
          overtime_pay:         it.overtime_pay,
          spk_incentives:       it.spk_incentives,
          expected_workdays:    it.expected_workdays,
          present_days:         it.present_days,
          absent_days:          it.absent_days,
          leave_quota_used:     it.leave_quota_used,
          unpaid_absent_days:   it.unpaid_absent_days,
          late_minutes:         it.late_minutes,
          late_deduction:       it.late_deduction,
          attendance_reward:    it.attendance_reward,
          attendance_details:   it.attendance_details,
          attendance_deduction: it.attendance_deduction,
          loan_deduction:       it.loan_deduction,
          net_salary:           it.net_salary,
        }))),
      });
      if (!oIt) return err('Gagal simpan rincian item payroll', 500, origin);

      // Ketidakhadiran tanpa alasan memakai sisa kuota lebih dulu. Ledger ini
      // membuat finalisasi ulang idempoten karena kuota lama dipulihkan di atas.
      for (const it of items) {
        if (!it._leave_quota_days) continue;
        const { data: employeeRows } = await sbFetch(
          env,
          `/employee_profiles?id=eq.${it.employee_id}&select=leave_quota&limit=1`,
        );
        const employee = Array.isArray(employeeRows) ? employeeRows[0] : null;
        if (!employee) {
          warnings.push(`Profil karyawan ${it.nama} tidak ditemukan saat memotong kuota`);
          continue;
        }
        const days = Math.min(it._leave_quota_days, Math.max(0, Number(employee.leave_quota) || 0));
        if (!days) continue;
        const quotaUpdate = await sbFetch(env, `/employee_profiles?id=eq.${it.employee_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            leave_quota: Math.max(0, Number(employee.leave_quota) - days),
            updated_at: new Date().toISOString(),
          }),
        });
        if (!quotaUpdate.ok) {
          warnings.push(`Kuota cuti ${it.nama} gagal dipotong`);
          continue;
        }
        await sbFetch(env, '/payroll_attendance_leave_deductions', {
          method: 'POST',
          body: JSON.stringify({ payroll_id: header.id, employee_id: it.employee_id, days }),
        }).catch(() => warnings.push(`Jejak potongan kuota ${it.nama} gagal disimpan`));
      }

      // ── Potongan kasbon: kurangi sisa pinjaman + catat jejaknya ─────────────
      const totalLoanDeduction = items.reduce((s, it) => s + it.loan_deduction, 0);
      for (const it of items) {
        for (const plan of it._loan_plan) {
          const { data: loanRow } = await sbFetch(
            env,
            `/employee_loans?id=eq.${plan.loan_id}&select=remaining_amount&limit=1`,
          );
          const remaining = Number(
            (Array.isArray(loanRow) ? loanRow[0]?.remaining_amount : 0) || 0,
          );
          const sisa = Math.max(0, remaining - plan.amount);

          await sbFetch(env, `/employee_loans?id=eq.${plan.loan_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              remaining_amount: sisa,
              status: sisa <= 0 ? 'paid_off' : 'active',
              updated_at: new Date().toISOString(),
            }),
          }).catch(() => warnings.push(`Gagal update sisa kasbon ${plan.loan_id}`));

          await sbFetch(env, '/employee_loan_deductions', {
            method: 'POST',
            body: JSON.stringify({
              loan_id: plan.loan_id,
              payroll_id: header.id,
              amount: plan.amount,
            }),
          }).catch(() => {});
        }
      }

      // ── Jurnal pengakuan beban ─────────────────────────────────────────────
      const totalNet   = items.reduce((s, it) => s + it.net_salary, 0);
      const bebanGaji  = totalNet + totalLoanDeduction;

      let jeId = null;
      if (bebanGaji > 0) {
        const lines = [
          {
            coa_kode: '5-4001',
            debit: bebanGaji,
            kredit: 0,
            keterangan: `Beban gaji ${period.period_start} s/d ${period.period_end}`,
          },
        ];
        if (totalLoanDeduction > 0) {
          lines.push({
            coa_kode: '1-1500',
            debit: 0,
            kredit: totalLoanDeduction,
            keterangan: 'Pelunasan kasbon via potong gaji',
          });
        }
        if (totalNet > 0) {
          lines.push({
            coa_kode: '2-1004',
            debit: 0,
            kredit: totalNet,
            keterangan: 'Gaji terutang — belum dibayar',
          });
        }

        try {
          jeId = await createJournalEntry(sbFetch, env, {
            tanggal: period.period_end,
            memo: `Payroll ${period.pay_cycle === 'weekly' ? 'mingguan' : 'bulanan'} ${period.period_start} s/d ${period.period_end}`,
            source_type: 'payroll',
            source_id: header.id,
            created_by: user?.userId || null,
            lines,
          });
          await sbFetch(env, `/payrolls?id=eq.${header.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ je_id: jeId }),
          }).catch(() => {});
        } catch (e) {
          warnings.push(`Jurnal payroll gagal dibuat: ${e.message}`);
        }
      }

      return respond({
        payroll: { ...header, je_id: jeId },
        items: savedItems,
        journal_entry_id: jeId,
        warnings,
      }, 201, origin);
    }

    // ── BAYAR — keluarkan kas, lunasi hutang gaji ─────────────────────────────
    const payMatch = sub.match(/^([0-9a-f-]{36})\/pay$/i);
    if (method === 'POST' && payMatch) {
      if (!hasPermission(user, 'hr:payroll_process')) return deny(origin, 'hr:payroll_process');

      const payrollId = payMatch[1];
      let body;
      try { body = await request.json(); } catch { body = {}; }

      const { data: rows } = await sbFetch(
        env,
        `/payrolls?id=eq.${payrollId}&select=id,status,total_amount,period_start,period_end,pay_cycle&limit=1`,
      );
      const pr = Array.isArray(rows) && rows.length ? rows[0] : null;
      if (!pr) return err('Periode payroll tidak ditemukan', 404, origin);
      if (pr.status === 'paid') return err('Payroll ini sudah dibayar', 422, origin);
      if (pr.status !== 'finalized') return err('Payroll harus difinalisasi dulu sebelum dibayar', 422, origin);

      const tanggal = String(body.tanggal || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const closed = await assertPeriodOpen(env, tanggal, origin);
      if (closed) return closed;

      const nominal = Number(pr.total_amount) || 0;
      if (nominal <= 0) return err('Nominal payroll nol — tidak ada yang dibayarkan', 422, origin);

      const coaKode = await resolvePaymentCoa(env, body.account_id || null);

      let jeId = null;
      try {
        jeId = await createJournalEntry(sbFetch, env, {
          tanggal,
          memo: `Pembayaran gaji ${pr.period_start} s/d ${pr.period_end}`,
          source_type: 'payroll',
          source_id: pr.id,
          created_by: user?.userId || null,
          lines: [
            { coa_kode: '2-1004', debit: nominal, kredit: 0, keterangan: 'Pelunasan hutang gaji' },
            { coa_kode: coaKode,  debit: 0, kredit: nominal, keterangan: `Pembayaran gaji ${pr.period_start}..${pr.period_end}` },
          ],
        });
      } catch (e) {
        return err(`Jurnal pembayaran gaji gagal: ${e.message}`, 500, origin);
      }

      const { ok: oU, data: upd } = await sbFetch(env, `/payrolls?id=eq.${pr.id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'paid',
          paid_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });
      if (!oU) return err('Jurnal terbentuk tapi status payroll gagal diupdate', 500, origin);

      return ok({
        payroll: Array.isArray(upd) ? upd[0] : upd,
        journal_entry_id: jeId,
      }, origin);
    }

    return err('Endpoint payroll tidak ditemukan', 404, origin);
  }

  return { handlePayroll };
}
