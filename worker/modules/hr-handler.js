import { validateDeps } from './contracts.js';

export function createHrHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createHrHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  async function handleHr(request, env, origin, subPath, user) {
    const method = request.method;

    // ── EMPLOYEES: GET/POST/PUT /hr/employees ──
    if (subPath === 'employees' || subPath.startsWith('employees/')) {
      const parts = subPath.split('/');
      const empId = parts[1] || null;

      if (method === 'GET') {
        const query = empId
          ? `/employee_profiles?id=eq.${empId}&select=*,app_users!user_id(id,nama,email,role)`
          : `/employee_profiles?select=*,app_users!user_id(id,nama,email,role)&order=created_at.desc`;
        const { ok: o, data } = await sbFetch(env, query);
        if (!o) {
          // Fallback tanpa JOIN jika relasi belum di-cache oleh PostgREST
          const fbQuery = empId ? `/employee_profiles?id=eq.${empId}` : `/employee_profiles?order=created_at.desc`;
          const fbRes = await sbFetch(env, fbQuery);
          return ok(fbRes.data || [], origin);
        }
        return ok(data || [], origin);
      }

      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { user_id, nik, ktp_no, address, emergency_contact, bank_name, bank_account, employment_status, join_date, contract_end_date, basic_salary, allowance } = body;
        if (!user_id) return err('user_id wajib diisi', 400, origin);

        const { ok: o, data, status } = await sbFetch(env, '/employee_profiles', {
          method: 'POST',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify({ user_id, nik, ktp_no, address, emergency_contact, bank_name, bank_account, employment_status, join_date, contract_end_date, basic_salary, allowance }),
        });
        if (!o) return err('Gagal buat profil karyawan', status || 500, origin);
        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }

      if (method === 'PUT' && empId) {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { ok: o, data, status } = await sbFetch(env, `/employee_profiles?id=eq.${empId}`, {
          method: 'PATCH',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify({ ...body, updated_at: new Date().toISOString() }),
        });
        if (!o) return err('Gagal update profil karyawan', status || 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
    }

    // ── LEAVES: GET/POST/PUT /hr/leaves ──
    if (subPath === 'leaves' || subPath.startsWith('leaves/')) {
      const parts = subPath.split('/');
      const leaveId = parts[1] || null;

      if (method === 'GET') {
        const query = leaveId
          ? `/leave_requests?id=eq.${leaveId}&select=*,app_users!user_id(id,nama)`
          : `/leave_requests?select=*,app_users!user_id(id,nama)&order=created_at.desc`;
        const { ok: o, data } = await sbFetch(env, query);
        if (!o) {
          const fbRes = await sbFetch(env, leaveId ? `/leave_requests?id=eq.${leaveId}` : `/leave_requests?order=created_at.desc`);
          return ok(fbRes.data || [], origin);
        }
        return ok(data || [], origin);
      }

      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { leave_type, start_date, end_date, duration_days, reason, attachment_url } = body;
        if (!leave_type || !start_date || !end_date) return err('Tipe dan tanggal cuti wajib diisi', 400, origin);

        const { ok: o, data, status } = await sbFetch(env, '/leave_requests', {
          method: 'POST',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify({
            user_id: user?.userId || body.user_id,
            leave_type, start_date, end_date,
            duration_days: duration_days || 1,
            reason, attachment_url, status: 'pending'
          }),
        });
        if (!o) return err('Gagal ajukan cuti', status || 500, origin);
        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }

      if (method === 'PUT' && leaveId) {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const patch = { ...body, approved_by: user?.userId || null, updated_at: new Date().toISOString() };
        const { ok: o, data, status } = await sbFetch(env, `/leave_requests?id=eq.${leaveId}`, {
          method: 'PATCH',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify(patch),
        });
        if (!o) return err('Gagal update status cuti', status || 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
    }

    // ── OVERTIME (SPKL): GET/POST/PUT /hr/overtime ──
    if (subPath === 'overtime' || subPath.startsWith('overtime/')) {
      const parts = subPath.split('/');
      const otId = parts[1] || null;

      if (method === 'GET') {
        const { ok: o, data } = await sbFetch(env, `/overtime_requests?select=*,app_users!user_id(id,nama),orders(nomor_order)&order=created_at.desc`);
        if (!o) {
          const fbRes = await sbFetch(env, `/overtime_requests?order=created_at.desc`);
          return ok(fbRes.data || [], origin);
        }
        return ok(data || [], origin);
      }

      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { order_id, date, duration_hours, reason } = body;
        if (!date || !duration_hours) return err('Tanggal dan durasi lembur wajib diisi', 400, origin);

        const { ok: o, data, status } = await sbFetch(env, '/overtime_requests', {
          method: 'POST',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify({
            user_id: user?.userId || body.user_id,
            order_id: order_id || null, date,
            duration_hours: Number(duration_hours) || 1,
            reason, status: 'pending'
          }),
        });
        if (!o) return err('Gagal ajukan SPKL lembur', status || 500, origin);
        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }

      if (method === 'PUT' && otId) {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { ok: o, data, status } = await sbFetch(env, `/overtime_requests?id=eq.${otId}`, {
          method: 'PATCH',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify({ ...body, approved_by: user?.userId || null }),
        });
        if (!o) return err('Gagal update SPKL lembur', status || 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
    }

    // ── LOANS (KASBON): GET/POST /hr/loans ──
    if (subPath === 'loans' || subPath.startsWith('loans/')) {
      const parts = subPath.split('/');
      const loanId = parts[1] || null;

      if (method === 'GET') {
        const { ok: o, data } = await sbFetch(env, `/employee_loans?select=*,app_users!user_id(id,nama)&order=created_at.desc`);
        if (!o) {
          const fbRes = await sbFetch(env, `/employee_loans?order=created_at.desc`);
          return ok(fbRes.data || [], origin);
        }
        return ok(data || [], origin);
      }

      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { user_id, total_amount, monthly_deduction, notes } = body;
        if (!user_id || !total_amount) return err('User & nominal kasbon wajib diisi', 400, origin);

        const amt = Number(total_amount) || 0;
        const ded = Number(monthly_deduction) || amt;

        const { ok: o, data, status } = await sbFetch(env, '/employee_loans', {
          method: 'POST',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify({ user_id, total_amount: amt, monthly_deduction: ded, remaining_amount: amt, notes, status: 'active' }),
        });
        if (!o) return err('Gagal buat pengajuan kasbon', status || 500, origin);
        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }
    }

    return err('Endpoint HR tidak ditemukan', 404, origin);
  }

  return { handleHr };
}
