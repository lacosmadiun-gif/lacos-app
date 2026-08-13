import { validateDeps } from './contracts.js';

export function createPayrollHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createPayrollHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  async function handlePayroll(request, env, origin, subPath, user) {
    const method = request.method;

    // ── LIST / GET PAYROLL PERIODS ──
    if (method === 'GET' && (!subPath || subPath === 'periods')) {
      const { ok: o, data } = await sbFetch(env, `/payrolls?select=*,payroll_items(*,app_users!user_id(id,nama))&order=period_year.desc,period_month.desc`);
      if (!o) {
        const fbRes = await sbFetch(env, `/payrolls?order=period_year.desc,period_month.desc`);
        return ok(fbRes.data || [], origin);
      }
      return ok(data || [], origin);
    }

    // ── CALCULATE / GENERATE PAYROLL: POST /hr/payroll/calculate ──
    if (method === 'POST' && subPath === 'calculate') {
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      const month = Number(body?.month) || new Date().getMonth() + 1;
      const year = Number(body?.year) || new Date().getFullYear();

      // 1. Ambil semua employee profiles
      const { ok: oEmp, data: employees } = await sbFetch(env, `/employee_profiles?select=*,app_users!user_id(id,nama)`);
      const empList = (oEmp && Array.isArray(employees)) ? employees : [];

      // 2. Ambil data kasbon aktif untuk dipotong
      const { ok: oLoan, data: loans } = await sbFetch(env, `/employee_loans?status=eq.active`);
      const loanMap = {};
      if (oLoan && Array.isArray(loans)) {
        for (const l of loans) loanMap[l.user_id] = Number(l.monthly_deduction) || 0;
      }

      // 3. Ambil data SPKL lembur disetujui bulan ini
      const { ok: oOt, data: ots } = await sbFetch(env, `/overtime_requests?status=eq.approved`);
      const otMap = {};
      if (oOt && Array.isArray(ots)) {
        for (const ot of ots) {
          const d = new Date(ot.date);
          if (d.getMonth() + 1 === month && d.getFullYear() === year) {
            otMap[ot.user_id] = (otMap[ot.user_id] || 0) + (Number(ot.duration_hours) || 0) * 25000; // Flat Rp 25.000 / jam
          }
        }
      }

      // 4. Hitung rincian per karyawan
      let totalPayroll = 0;
      const items = empList.map(emp => {
        const basic = Number(emp.basic_salary) || 0;
        const allow = Number(emp.allowance) || 0;
        const otPay = otMap[emp.user_id] || 0;
        const loanDed = Math.min(basic + allow, loanMap[emp.user_id] || 0);
        const net = Math.max(0, basic + allow + otPay - loanDed);
        totalPayroll += net;
        return {
          user_id: emp.user_id,
          nama: emp.app_users?.nama || 'Karyawan',
          basic_salary: basic,
          allowance: allow,
          overtime_pay: otPay,
          spk_incentives: 0,
          attendance_deduction: 0,
          loan_deduction: loanDed,
          net_salary: net,
        };
      });

      return ok({ month, year, total_amount: totalPayroll, items }, origin);
    }

    // ── FINALIZE / LOCK PAYROLL: POST /hr/payroll/finalize ──
    if (method === 'POST' && subPath === 'finalize') {
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      const { month, year, items } = body;
      if (!month || !year || !Array.isArray(items)) return err('Data payroll tidak lengkap', 400, origin);

      // Cek/Upsert payroll header
      const { ok: oH, data: header } = await sbFetch(env, '/payrolls', {
        method: 'POST',
        headers: { 'Prefer': 'return=representation,resolution=merge-duplicates' },
        body: JSON.stringify({
          period_month: month,
          period_year: year,
          status: 'finalized',
          total_amount: items.reduce((acc, it) => acc + (Number(it.net_salary) || 0), 0),
          created_by: user?.userId || null,
        }),
      });
      if (!oH) return err('Gagal simpan header payroll', 500, origin);

      const payrollHeader = Array.isArray(header) ? header[0] : header;

      // Hapus item lama jika re-finalize
      await sbFetch(env, `/payroll_items?payroll_id=eq.${payrollHeader.id}`, { method: 'DELETE' });

      // Insert payroll items
      const insertItems = items.map(it => ({
        payroll_id: payrollHeader.id,
        user_id: it.user_id,
        basic_salary: Number(it.basic_salary) || 0,
        allowance: Number(it.allowance) || 0,
        overtime_pay: Number(it.overtime_pay) || 0,
        spk_incentives: Number(it.spk_incentives) || 0,
        attendance_deduction: Number(it.attendance_deduction) || 0,
        loan_deduction: Number(it.loan_deduction) || 0,
        net_salary: Number(it.net_salary) || 0,
        notes: it.notes || null,
      }));

      const { ok: oIt, data: savedItems } = await sbFetch(env, '/payroll_items', {
        method: 'POST',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify(insertItems),
      });

      if (!oIt) return err('Gagal simpan rincian item payroll', 500, origin);
      return respond({ payroll: payrollHeader, items: savedItems }, 201, origin);
    }

    return err('Endpoint payroll tidak ditemukan', 404, origin);
  }

  return { handlePayroll };
}
