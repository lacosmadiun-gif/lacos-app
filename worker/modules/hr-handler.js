import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';

/**
 * HR — profil karyawan, cuti, lembur, kasbon.
 *
 * MODEL IZIN
 * Data HR memuat gaji pokok, nomor KTP, alamat, dan rekening bank. Sebelumnya
 * seluruh endpoint di sini hanya menuntut "sudah login", sehingga operator mana
 * pun bisa membaca gaji dan KTP seluruh karyawan. Sekarang tiap rute dijaga:
 *
 *   - Rute pengelolaan  → butuh izin eksplisit (hr:employee_manage dsb.)
 *   - Rute baca         → tanpa izin, hasilnya dipersempit ke data diri sendiri
 *   - Pengajuan sendiri → cuti & lembur boleh diajukan siapa saja, tapi user_id
 *                         dipaksa ke pemilik sesi (tidak bisa mengatasnamakan)
 *   - Kasbon            → hanya pengelola; pencairan uang bukan self-service
 */
/** Kolom profil karyawan yang boleh ditulis dari client */
const EMPLOYEE_FIELDS = [
  'nama', 'nik', 'ktp_no', 'address', 'emergency_contact',
  'bank_name', 'bank_account', 'employment_status',
  'join_date', 'contract_end_date', 'leave_quota',
  'basic_salary', 'allowance', 'pay_cycle', 'user_id',
];

/** Tanggal opsional: '' dari <input type="date"> kosong harus jadi NULL, bukan '' */
function nullableDate(v) {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
}

export function createHrHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps(
    'createHrHandler',
    { sbFetch, ok, err, respond, hasPermission },
    ['sbFetch', 'ok', 'err', 'respond', 'hasPermission'],
  );

  const deny = (origin, perm) => err(`Forbidden — butuh izin ${perm}`, 403, origin);

  async function resolveEmployee(env, employeeId, appUserId) {
    const filter = employeeId
      ? `id=eq.${employeeId}`
      : `user_id=eq.${appUserId}`;
    const { data } = await sbFetch(env, `/employee_profiles?${filter}&select=id,user_id,nama&limit=1`);
    return Array.isArray(data) ? data[0] || null : null;
  }

  /** Pencairan kasbon = uang perusahaan berpindah ke karyawan → piutang, bukan beban */
  async function journalLoanDisbursement(env, loan, user, accountId) {
    const { data: coaData } = await sbFetch(
      env,
      '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=kode,linked_account_id&limit=50',
    );
    const coas = Array.isArray(coaData) ? coaData : [];
    const matched = accountId ? coas.find(c => c.linked_account_id === accountId) : null;
    const kasKode = matched?.kode || coas.find(c => c.linked_account_id)?.kode || '1-1101';

    return createJournalEntry(sbFetch, env, {
      tanggal: new Date().toISOString().slice(0, 10),
      memo: `Pencairan kasbon karyawan`,
      source_type: 'employee_loan',
      source_id: loan.id,
      created_by: user?.userId || null,
      lines: [
        { coa_kode: '1-1500', debit: Number(loan.total_amount) || 0, kredit: 0, keterangan: 'Piutang kasbon karyawan' },
        { coa_kode: kasKode,  debit: 0, kredit: Number(loan.total_amount) || 0, keterangan: 'Pencairan kasbon' },
      ],
    });
  }

  async function handleHr(request, env, origin, subPath, user) {
    const method = request.method;
    const selfId = user?.userId || null;

    const normalizeEmp = e => ({
      ...e,
      nama: e.nama || e.app_users?.nama || e.nik || 'Karyawan',
    });

    // ── EMPLOYEES ────────────────────────────────────────────────────────────
    if (subPath === 'employees' || subPath.startsWith('employees/')) {
      const empId = subPath.split('/')[1] || null;
      const canManage = hasPermission(user, 'hr:employee_manage');

      if (method === 'GET') {
        // Tanpa izin kelola, hasil dipersempit ke profil sendiri — gaji dan KTP
        // rekan kerja bukan konsumsi umum.
        if (!canManage && !hasPermission(user, 'hr:view')) {
          if (!selfId) return deny(origin, 'hr:view');
          const { ok: oSelf, data } = await sbFetch(
            env,
            `/employee_profiles?user_id=eq.${selfId}&select=*,app_users!user_id(id,nama,role)`,
          );
          if (!oSelf) {
            const fb = await sbFetch(env, `/employee_profiles?user_id=eq.${selfId}`);
            return ok(Array.isArray(fb.data) ? fb.data.map(normalizeEmp) : [], origin);
          }
          return ok(Array.isArray(data) ? data.map(normalizeEmp) : [], origin);
        }

        const query = empId
          ? `/employee_profiles?id=eq.${empId}&select=*,app_users!user_id(id,nama,role)`
          : `/employee_profiles?select=*,app_users!user_id(id,nama,role)&order=created_at.desc`;
        const { ok: o, data } = await sbFetch(env, query);
        let list = [];
        if (!o) {
          const fb = await sbFetch(env, empId ? `/employee_profiles?id=eq.${empId}` : '/employee_profiles?order=created_at.desc');
          list = fb.data || [];
        } else {
          list = data || [];
        }
        if (empId) {
          const item = Array.isArray(list) ? list[0] : list;
          return ok(item ? normalizeEmp(item) : null, origin);
        }
        return ok(Array.isArray(list) ? list.map(normalizeEmp) : [], origin);
      }

      if (method === 'POST') {
        if (!canManage) return deny(origin, 'hr:employee_manage');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        if (!body.nama && !body.user_id) return err('Nama karyawan atau Akun User wajib diisi', 400, origin);

        let nama = body.nama ? String(body.nama).trim() : null;
        if (!nama && body.user_id) {
          const { data: ud } = await sbFetch(env, `/app_users?id=eq.${body.user_id}&select=nama&limit=1`);
          if (Array.isArray(ud) && ud[0]?.nama) nama = ud[0].nama;
        }

        const payload = {
          user_id: body.user_id || null,
          nama: nama || 'Karyawan',
          nik: body.nik,
          ktp_no: body.ktp_no,
          address: body.address,
          emergency_contact: body.emergency_contact,
          bank_name: body.bank_name,
          bank_account: body.bank_account,
          employment_status: body.employment_status || 'contract',
          join_date: nullableDate(body.join_date),
          contract_end_date: nullableDate(body.contract_end_date),
          leave_quota: body.leave_quota === undefined ? 12 : Number(body.leave_quota) || 0,
          basic_salary: body.basic_salary,
          allowance: body.allowance,
          pay_cycle: body.pay_cycle === 'weekly' ? 'weekly' : 'monthly',
        };

        const { ok: o, data, status } = await sbFetch(env, '/employee_profiles', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(payload),
        });
        if (!o) {
          const msg = data?.message || data?.hint || data?.details || 'Gagal buat profil karyawan';
          return err(msg, status || 500, origin);
        }
        const resEmp = Array.isArray(data) ? data[0] : data;
        return respond(normalizeEmp(resEmp), 201, origin);
      }

      if (method === 'PUT' && empId) {
        if (!canManage) return deny(origin, 'hr:employee_manage');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        if (body.pay_cycle && !['monthly', 'weekly'].includes(body.pay_cycle)) {
          return err('pay_cycle harus "monthly" atau "weekly"', 400, origin);
        }

        // Whitelist: menyebar ...body apa adanya membuat kolom apa pun bisa
        // ditimpa dari sisi client — termasuk id dan created_at.
        const patch = { updated_at: new Date().toISOString() };
        for (const f of EMPLOYEE_FIELDS) {
          if (body[f] === undefined) continue;
          patch[f] = (f === 'join_date' || f === 'contract_end_date')
            ? nullableDate(body[f])
            : body[f];
        }

        const { ok: o, data, status } = await sbFetch(env, `/employee_profiles?id=eq.${empId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patch),
        });
        if (!o) {
          const msg = data?.message || data?.hint || data?.details || 'Gagal update profil karyawan';
          return err(msg, status || 500, origin);
        }
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
    }

    // ── LEAVES ───────────────────────────────────────────────────────────────
    if (subPath === 'leaves' || subPath.startsWith('leaves/')) {
      const leaveId = subPath.split('/')[1] || null;
      const canManage = hasPermission(user, 'hr:leave_manage');

      if (method === 'GET') {
        const scope = canManage || hasPermission(user, 'hr:view')
          ? ''
          : (selfId ? `&user_id=eq.${selfId}` : null);
        if (scope === null) return deny(origin, 'hr:view');

        const query = leaveId
          ? `/leave_requests?id=eq.${leaveId}${scope}&select=*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik)`
          : `/leave_requests?select=*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik)${scope}&order=created_at.desc`;
        const { ok: o, data } = await sbFetch(env, query);
        if (!o) {
          const fb = await sbFetch(env, `/leave_requests?order=created_at.desc${scope}`);
          return ok(fb.data || [], origin);
        }
        return ok(data || [], origin);
      }

      // Pengajuan cuti terbuka untuk semua karyawan — tapi atas nama diri sendiri
      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { leave_type, start_date, end_date, duration_days, reason, attachment_url } = body;
        if (!leave_type || !start_date || !end_date) return err('Tipe dan tanggal cuti wajib diisi', 400, origin);
        if (end_date < start_date) return err('Tanggal selesai tidak boleh sebelum tanggal mulai', 400, origin);

        const targetUser = canManage ? (body.user_id || null) : selfId;
        const employee = await resolveEmployee(env, canManage ? body.employee_id : null, targetUser);
        if (!employee) return err('Profil karyawan tidak ditemukan', 400, origin);

        const { ok: o, data, status } = await sbFetch(env, '/leave_requests', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            leave_type, start_date, end_date,
            duration_days: Number(duration_days) || 1,
            reason, attachment_url, status: 'pending',
          }),
        });
        if (!o) return err('Gagal ajukan cuti', status || 500, origin);
        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }

      // Approve/reject + penyesuaian kuota cuti tahunan
      if (method === 'PUT' && leaveId) {
        if (!canManage) return deny(origin, 'hr:leave_manage');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }

        const { data: curRows } = await sbFetch(
          env,
          `/leave_requests?id=eq.${leaveId}&select=id,user_id,employee_id,leave_type,duration_days,status,quota_deducted&limit=1`,
        );
        const cur = Array.isArray(curRows) && curRows.length ? curRows[0] : null;
        if (!cur) return err('Pengajuan cuti tidak ditemukan', 404, origin);

        const nextStatus = body.status || cur.status;
        if (!['pending', 'approved', 'rejected'].includes(nextStatus)) {
          return err('Status cuti tidak valid', 400, origin);
        }
        const warnings = [];
        let quotaDeducted = cur.quota_deducted;

        // Kuota hanya bergerak untuk cuti tahunan, dan hanya sekali per pengajuan
        if (cur.leave_type === 'annual') {
          const days = Number(cur.duration_days) || 0;
          const shouldDeduct = nextStatus === 'approved';

          if (shouldDeduct && !cur.quota_deducted && days > 0) {
            const { data: profRows } = await sbFetch(
              env,
              cur.employee_id
                ? `/employee_profiles?id=eq.${cur.employee_id}&select=id,leave_quota&limit=1`
                : `/employee_profiles?user_id=eq.${cur.user_id}&select=id,leave_quota&limit=1`,
            );
            const prof = Array.isArray(profRows) && profRows.length ? profRows[0] : null;
            if (!prof) {
              warnings.push('Profil karyawan tidak ditemukan — kuota cuti tidak dipotong');
            } else {
              const sisa = Number(prof.leave_quota) || 0;
              if (sisa < days) {
                return err(`Kuota cuti hanya tersisa ${sisa} hari. Ubah pengajuan menjadi cuti tanpa gaji atau kurangi durasinya.`, 422, origin);
              }
              const patched = await sbFetch(env, `/employee_profiles?id=eq.${prof.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ leave_quota: sisa - days, updated_at: new Date().toISOString() }),
              });
              if (patched.ok) quotaDeducted = true;
              else warnings.push('Gagal memotong kuota cuti');
            }
          }

          // Approval dicabut → kembalikan kuotanya
          if (!shouldDeduct && cur.quota_deducted && days > 0) {
            const { data: profRows } = await sbFetch(
              env,
              cur.employee_id
                ? `/employee_profiles?id=eq.${cur.employee_id}&select=id,leave_quota&limit=1`
                : `/employee_profiles?user_id=eq.${cur.user_id}&select=id,leave_quota&limit=1`,
            );
            const prof = Array.isArray(profRows) && profRows.length ? profRows[0] : null;
            if (prof) {
              const restored = await sbFetch(env, `/employee_profiles?id=eq.${prof.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  leave_quota: (Number(prof.leave_quota) || 0) + days,
                  updated_at: new Date().toISOString(),
                }),
              });
              if (restored.ok) quotaDeducted = false;
              else warnings.push('Gagal mengembalikan kuota cuti');
            }
          }
        }

        // Whitelist — approver hanya boleh mengubah keputusan dan catatannya,
        // bukan tanggal, durasi, atau pemilik pengajuan.
        const { ok: o, data, status } = await sbFetch(env, `/leave_requests?id=eq.${leaveId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            status: nextStatus,
            rejection_note: nextStatus === 'rejected' ? (body.rejection_note || null) : null,
            quota_deducted: quotaDeducted,
            approved_by: selfId,
            updated_at: new Date().toISOString(),
          }),
        });
        if (!o) return err('Gagal update status cuti', status || 500, origin);
        const row = Array.isArray(data) ? data[0] : data;
        return ok(warnings.length ? { ...row, warnings } : row, origin);
      }
    }

    // ── OVERTIME (SPKL) ──────────────────────────────────────────────────────
    if (subPath === 'overtime' || subPath.startsWith('overtime/')) {
      const otId = subPath.split('/')[1] || null;
      const canManage = hasPermission(user, 'hr:overtime_manage');

      if (method === 'GET') {
        const scope = canManage || hasPermission(user, 'hr:view')
          ? ''
          : (selfId ? `&user_id=eq.${selfId}` : null);
        if (scope === null) return deny(origin, 'hr:view');

        const { ok: o, data } = await sbFetch(
          env,
          `/overtime_requests?select=*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik),orders(nomor_order)${scope}&order=created_at.desc`,
        );
        if (!o) {
          const fb = await sbFetch(env, `/overtime_requests?order=created_at.desc${scope}`);
          return ok(fb.data || [], origin);
        }
        return ok(data || [], origin);
      }

      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { order_id, date, duration_hours, reason } = body;
        if (!date || !duration_hours) return err('Tanggal dan durasi lembur wajib diisi', 400, origin);

        const targetUser = canManage ? (body.user_id || null) : selfId;
        const employee = await resolveEmployee(env, canManage ? body.employee_id : null, targetUser);
        if (!employee) return err('Profil karyawan tidak ditemukan', 400, origin);

        const { ok: o, data, status } = await sbFetch(env, '/overtime_requests', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            order_id: order_id || null,
            date,
            duration_hours: Number(duration_hours) || 1,
            reason,
            status: 'pending',
          }),
        });
        if (!o) return err('Gagal ajukan SPKL lembur', status || 500, origin);
        return respond(Array.isArray(data) ? data[0] : data, 201, origin);
      }

      if (method === 'PUT' && otId) {
        if (!canManage) return deny(origin, 'hr:overtime_manage');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        if (body.status && !['pending', 'approved', 'rejected'].includes(body.status)) {
          return err('Status lembur tidak valid', 400, origin);
        }
        // Whitelist — lembur yang sudah disetujui langsung menambah gaji, jadi
        // durasi tidak boleh ikut berubah lewat rute approval.
        const { ok: o, data, status } = await sbFetch(env, `/overtime_requests?id=eq.${otId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            status: body.status,
            rejection_note: body.status === 'rejected' ? (body.rejection_note || null) : null,
            approved_by: selfId,
          }),
        });
        if (!o) return err('Gagal update SPKL lembur', status || 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
    }

    // ── LOANS (KASBON) ───────────────────────────────────────────────────────
    if (subPath === 'loans' || subPath.startsWith('loans/')) {
      const canManage = hasPermission(user, 'hr:loan_manage');

      if (method === 'GET') {
        const scope = canManage || hasPermission(user, 'hr:view')
          ? ''
          : (selfId ? `&user_id=eq.${selfId}` : null);
        if (scope === null) return deny(origin, 'hr:view');

        const { ok: o, data } = await sbFetch(
          env,
          `/employee_loans?select=*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik)${scope}&order=created_at.desc`,
        );
        if (!o) {
          const fb = await sbFetch(env, `/employee_loans?order=created_at.desc${scope}`);
          return ok(fb.data || [], origin);
        }
        return ok(data || [], origin);
      }

      // Pencairan kasbon menggerakkan kas — bukan self-service
      if (method === 'POST') {
        if (!canManage) return deny(origin, 'hr:loan_manage');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { user_id, employee_id, total_amount, monthly_deduction, notes, account_id } = body;
        if ((!employee_id && !user_id) || !total_amount) return err('Karyawan & nominal kasbon wajib diisi', 400, origin);
        const employee = await resolveEmployee(env, employee_id, user_id);
        if (!employee) return err('Profil karyawan tidak ditemukan', 400, origin);

        const amt = Number(total_amount) || 0;
        if (amt <= 0) return err('Nominal kasbon harus lebih dari nol', 400, origin);
        const ded = Number(monthly_deduction) || amt;

        const { ok: o, data, status } = await sbFetch(env, '/employee_loans', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            total_amount: amt,
            monthly_deduction: ded,
            remaining_amount: amt,
            notes,
            status: 'active',
          }),
        });
        if (!o) return err('Gagal buat pengajuan kasbon', status || 500, origin);
        const loan = Array.isArray(data) ? data[0] : data;

        const warnings = [];
        let jeId = null;
        try {
          jeId = await journalLoanDisbursement(env, loan, user, account_id || null);
          await sbFetch(env, `/employee_loans?id=eq.${loan.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ je_id: jeId }),
          }).catch(() => {});
        } catch (e) {
          warnings.push(`Jurnal pencairan kasbon gagal: ${e.message}`);
        }

        return respond({ ...loan, je_id: jeId, warnings }, 201, origin);
      }
    }

    return err('Endpoint HR tidak ditemukan', 404, origin);
  }

  return { handleHr };
}
