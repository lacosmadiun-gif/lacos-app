import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import {
  resolvePeriod, getPayrollSettings, payrollSettingsResponse, buildPayrollSettingsPatch,
} from './payroll-helper.js';
import { computePayrollItems, payrollAccrualLines } from './payroll-compute.js';
import {
  asArray, hrCaps, isUuid, isIsoDate, todayWib, wibDayStartUtc, addDays, monthBounds,
  sbFetchAll, sbRpc, sbErrorMessage, logHrAudit, findClosedPeriod, closedPeriodMessage,
  resolveCashCoa, payrollPeriodLabel,
} from './hr-common.js';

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
 *                Cr kas/bank yang DIPILIH (tanpa fallback "akun pertama")
 *
 * Beban gaji WAJIB masuk jurnal: modul order sengaja tidak membebankan jasa
 * in-house ke HPP karena biayanya dianggap sudah tercakup di payroll. Karena
 * itu finalisasi sekarang GAGAL (dan seluruh potongannya dibatalkan) kalau
 * jurnalnya gagal — dulu hanya jadi warning dan status tetap 'finalized'.
 *
 * Konkurensi: status 'draft' dipakai sebagai kunci selama finalisasi berjalan.
 * Klaim status dilakukan dengan PATCH bersyarat (`status=eq.<lama>`), jadi dua
 * klik/request paralel tidak bisa memproses periode yang sama bersamaan. Semua
 * mutasi saldo (kuota cuti, sisa kasbon) lewat RPC atomik di database.
 */

const LOCK_STALE_MS = 5 * 60 * 1000;

/** Jumlah baris dari header Content-Range (Prefer: count=exact), fallback panjang data */
function countFromRange(res) {
  const range = typeof res?.headers?.get === 'function' ? res.headers.get('content-range') : null;
  const total = range && range.includes('/') ? Number(range.split('/')[1]) : NaN;
  return Number.isFinite(total) ? total : asArray(res?.data).length;
}

/** Field internal hasil compute yang tidak boleh keluar ke respons */
function publicItem({ _loan_plan, _leave_quota_days, _tracked, _piece_work_ids, ...rest }) {
  return rest;
}

const ITEM_COLUMNS = [
  'id', 'payroll_id', 'employee_id', 'user_id', 'nama', 'basic_salary', 'allowance',
  'overtime_hours', 'overtime_pay', 'spk_incentives', 'attendance_deduction', 'absence_deduction',
  'late_deduction', 'loan_deduction', 'net_salary', 'expected_workdays', 'present_days', 'absent_days',
  'leave_quota_used', 'unpaid_absent_days', 'unpaid_leave_days', 'late_minutes', 'attendance_reward',
  'prorate_ratio', 'deduction_cap_waived', 'notes', 'created_at',
].join(',');

const DB_ITEM_FIELDS = [
  'employee_id', 'user_id', 'nama', 'basic_salary', 'allowance', 'overtime_hours', 'overtime_pay',
  'spk_incentives', 'expected_workdays', 'present_days', 'absent_days', 'leave_quota_used',
  'unpaid_absent_days', 'unpaid_leave_days', 'late_minutes', 'late_deduction', 'absence_deduction',
  'attendance_reward', 'attendance_details', 'attendance_deduction', 'loan_deduction', 'net_salary',
  'prorate_ratio', 'deduction_cap_waived', 'notes',
];

export function createPayrollHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createPayrollHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  const deny = (origin, perm) => err(`Forbidden — butuh izin ${perm}`, 403, origin);
  const fail = (message, status = 500) => Object.assign(new Error(message), { status });

  async function deleteJournal(env, jeId) {
    if (!jeId) return true;
    const lines = await sbFetch(env, `/journal_lines?journal_entry_id=eq.${jeId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (!lines.ok) return false;
    const entry = await sbFetch(env, `/journal_entries?id=eq.${jeId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    return entry.ok;
  }

  async function findPayroll(env, period) {
    const { ok: found, data } = await sbFetch(
      env,
      `/payrolls?pay_cycle=eq.${period.pay_cycle}&period_start=eq.${period.period_start}&period_end=eq.${period.period_end}`
        + '&select=id,status,je_id,paid_je_id,updated_at&limit=1',
    );
    if (!found) throw fail('Gagal memeriksa payroll periode ini');
    return asArray(data)[0] || null;
  }

  /**
   * Muat semua input satu periode. Setiap query WAJIB berhasil: dulu kegagalan
   * query log dianggap "tidak ada log", sehingga semua orang terhitung mangkir.
   */
  async function loadInputs(env, period, { excludePayrollId = null, previewRestore = null } = {}) {
    const { period_start: from, period_end: to } = period;
    const calFrom = monthBounds(from.slice(0, 7)).from;
    const calTo = monthBounds(to.slice(0, 7)).to;

    const [settings, empRes, loanRes, otRes, leaveRes, logRes, adjRes, calRes, mapRes, overlapRes] = await Promise.all([
      getPayrollSettings(sbFetch, env),
      sbFetchAll(sbFetch, env, '/employee_profiles?select=*,app_users!user_id(id,nama)&order=id.asc'),
      sbFetchAll(sbFetch, env, '/employee_loans?status=eq.active&select=id,user_id,employee_id,monthly_deduction,remaining_amount,created_at&order=created_at.asc,id.asc'),
      sbFetchAll(sbFetch, env, `/overtime_requests?status=eq.approved&date=gte.${from}&date=lte.${to}&select=id,user_id,employee_id,duration_hours,date&order=id.asc`),
      sbFetchAll(sbFetch, env, `/leave_requests?status=eq.approved&start_date=lte.${to}&end_date=gte.${from}&select=id,user_id,employee_id,leave_type,start_date,end_date,status,reason&order=id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_logs?punch_time=gte.${encodeURIComponent(wibDayStartUtc(from))}&punch_time=lt.${encodeURIComponent(wibDayStartUtc(addDays(to, 1)))}&select=id,employee_id,app_user_id,punch_time&order=punch_time.asc,id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_day_adjustments?attendance_date=gte.${from}&attendance_date=lte.${to}&select=*&order=id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=gte.${calFrom}&calendar_date=lte.${calTo}&select=*&order=calendar_date.asc`),
      sbFetchAll(sbFetch, env, '/attendance_device_users?employee_id=not.is.null&select=employee_id&order=id.asc'),
      sbFetch(env, `/payrolls?period_start=lte.${to}&period_end=gte.${from}&select=id,status,pay_cycle,period_start,period_end,payroll_items(employee_id)&order=period_start.asc`),
    ]);
    // Borongan: yang disetujui & belum dimiliki payroll lain (payroll ini boleh —
    // preview periode yang sudah final memakai pekerjaan miliknya sendiri).
    const ownerFilter = excludePayrollId
      ? `or=(payroll_id.is.null,payroll_id.eq.${excludePayrollId})`
      : 'payroll_id=is.null';
    const [pieceRes, pendingPieceRes] = await Promise.all([
      sbFetchAll(sbFetch, env, `/hr_piece_works?status=eq.approved&work_date=lte.${to}&${ownerFilter}&select=id,employee_id,work_date,pekerjaan,satuan,qty,tarif,total,status,order_id&order=work_date.asc,id.asc`),
      sbFetch(env, `/hr_piece_works?status=eq.pending&work_date=lte.${to}&select=id`, { headers: { Prefer: 'count=exact' } }),
    ]);
    for (const r of [empRes, loanRes, otRes, leaveRes, logRes, adjRes, calRes, mapRes, pieceRes]) {
      if (!r.ok) throw fail(r.error || 'Gagal memuat data payroll');
    }
    if (!pendingPieceRes.ok) throw fail('Gagal memeriksa pekerjaan borongan yang menunggu persetujuan');
    if (!overlapRes.ok) throw fail('Gagal memeriksa payroll yang periodenya beririsan');
    if (settings.fallback) throw fail('Gagal membaca parameter payroll');

    let loans = loanRes.data;
    const restoredQuota = new Map();
    const restoredLoan = new Map();
    // Preview periode yang sudah difinalisasi: tambahkan kembali potongan run
    // sebelumnya, supaya angka preview sama dengan angka finalisasi ulang
    // (finalisasi memulihkan saldo dulu sebelum menghitung).
    if (previewRestore) {
      const [quotaRes, loanDedRes] = await Promise.all([
        sbFetch(env, `/payroll_attendance_leave_deductions?payroll_id=eq.${previewRestore}&select=employee_id,days`),
        sbFetch(env, `/employee_loan_deductions?payroll_id=eq.${previewRestore}&select=loan_id,amount,employee_loans(id,user_id,employee_id,monthly_deduction,remaining_amount,status,created_at)`),
      ]);
      for (const q of asArray(quotaRes.data)) restoredQuota.set(q.employee_id, (restoredQuota.get(q.employee_id) || 0) + (Number(q.days) || 0));
      const known = new Set(loans.map(l => l.id));
      for (const d of asArray(loanDedRes.data)) {
        restoredLoan.set(d.loan_id, (restoredLoan.get(d.loan_id) || 0) + (Number(d.amount) || 0));
        const loan = d.employee_loans;
        if (loan && !known.has(loan.id) && loan.status !== 'cancelled') { loans = [...loans, loan]; known.add(loan.id); }
      }
    }

    return {
      settings,
      employees: empRes.data,
      loans,
      overtimes: otRes.data,
      leaves: leaveRes.data,
      logs: logRes.data,
      adjustments: adjRes.data,
      calendar: calRes.data,
      trackedEmployeeIds: new Set(mapRes.data.map(m => m.employee_id).filter(Boolean)),
      overlapping: asArray(overlapRes.data).filter(p => p.id !== excludePayrollId),
      restoredQuota,
      restoredLoan,
      pieceWorks: pieceRes.data,
      pendingPieceWorks: countFromRange(pendingPieceRes),
    };
  }

  async function buildPayrollItems(env, period, opts) {
    const inputs = await loadInputs(env, period, opts);
    const result = computePayrollItems({ period, today: todayWib(), ...inputs });
    return { ...result, settings: inputs.settings };
  }

  /**
   * Klaim kunci proses untuk satu periode. Mengembalikan header yang
   * statusnya sudah 'draft' milik request ini.
   */
  async function claimPeriod(env, period, prev, user) {
    const now = new Date().toISOString();
    if (!prev) {
      const ins = await sbFetch(env, '/payrolls', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          period_month: Number(period.period_start.slice(5, 7)),
          period_year: Number(period.period_start.slice(0, 4)),
          period_start: period.period_start,
          period_end: period.period_end,
          pay_cycle: period.pay_cycle,
          status: 'draft',
          total_amount: 0,
          created_by: user?.userId || null,
          updated_at: now,
        }),
      });
      // UNIQUE (pay_cycle, period_start, period_end): request lain lebih dulu.
      if (!ins.ok) throw fail(ins.status === 409 ? 'Periode ini sedang diproses oleh request lain — tunggu sebentar lalu muat ulang' : sbErrorMessage(ins, 'Gagal membuat header payroll'), ins.status === 409 ? 409 : 500);
      return { header: asArray(ins.data)[0], isNew: true };
    }

    if (prev.status === 'draft') {
      const age = Date.now() - new Date(prev.updated_at || 0).getTime();
      if (age < LOCK_STALE_MS) throw fail('Periode ini sedang diproses — tunggu sebentar lalu muat ulang', 409);
    }
    const cond = prev.status === 'draft'
      ? `status=eq.draft&updated_at=lt.${encodeURIComponent(new Date(Date.now() - LOCK_STALE_MS).toISOString())}`
      : `status=eq.${prev.status}`;
    const claimed = await sbFetch(env, `/payrolls?id=eq.${prev.id}&${cond}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'draft', updated_at: now }),
    });
    const header = claimed.ok ? asArray(claimed.data)[0] : null;
    if (!header) throw fail('Periode ini baru saja diubah oleh request lain — muat ulang lalu coba lagi', 409);
    return { header, isNew: false };
  }

  async function handlePayroll(request, env, origin, subPath, user) {
    const method = request.method;
    const sub = String(subPath || '').replace(/\/+$/, '');
    const hr = hrCaps(user);
    const actor = isUuid(user?.userId) ? user.userId : null;

    // ── PARAMETER PAYROLL ─────────────────────────────────────────────────────
    if (sub === 'settings') {
      if (method === 'GET') {
        if (!hr.payrollView) return deny(origin, 'hr:payroll_view');
        return ok({ ...payrollSettingsResponse(await getPayrollSettings(sbFetch, env)), can_edit: hr.payrollProcess }, origin);
      }
      if (method === 'PUT') {
        if (!hr.payrollProcess) return deny(origin, 'hr:payroll_process');
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const { patch, error } = buildPayrollSettingsPatch(body);
        if (error) return err(error, 400, origin);
        const before = payrollSettingsResponse(await getPayrollSettings(sbFetch, env));
        const saved = await sbFetch(env, '/settings?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
        if (!saved.ok) return err('Gagal simpan parameter payroll', 500, origin);
        await logHrAudit(sbFetch, env, { entity: 'payroll_settings', action: 'update', actorId: actor, before, after: patch });
        return ok({ ...payrollSettingsResponse(await getPayrollSettings(sbFetch, env)), can_edit: true }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── SLIP SAYA (self-service) ──────────────────────────────────────────────
    if (method === 'GET' && sub === 'my') {
      if (!actor) return err('Unauthorized', 401, origin);
      const { data: profRows } = await sbFetch(env, `/employee_profiles?user_id=eq.${actor}&select=id,nama&limit=1`);
      const profile = asArray(profRows)[0];
      if (!profile) return ok({ employee: null, slips: [] }, origin);
      const res = await sbFetch(
        env,
        `/payroll_items?employee_id=eq.${profile.id}&select=${ITEM_COLUMNS},payrolls!inner(id,status,pay_cycle,period_start,period_end,paid_at)`
          + '&payrolls.status=in.(finalized,paid)&order=created_at.desc&limit=36',
      );
      if (!res.ok) return err('Gagal memuat slip gaji', 500, origin);
      return ok({ employee: profile, slips: asArray(res.data) }, origin);
    }

    // ── LIST PERIODE ──────────────────────────────────────────────────────────
    if (method === 'GET' && (!sub || sub === 'periods')) {
      if (!hr.payrollView) return deny(origin, 'hr:payroll_view');
      const res = await sbFetch(env, `/payrolls?select=*,payroll_items(${ITEM_COLUMNS})&order=period_start.desc&limit=36`);
      if (res.ok) return ok(asArray(res.data), origin);
      // Skema belum dimigrasi (kolom rincian baru belum ada) — tetap tampilkan.
      const fb = await sbFetch(env, '/payrolls?select=*,payroll_items(*)&order=period_start.desc&limit=36');
      if (!fb.ok) return err('Gagal memuat payroll', 500, origin);
      return ok(asArray(fb.data), origin);
    }

    // ── HITUNG (preview, tidak menulis apa pun) ───────────────────────────────
    if (method === 'POST' && sub === 'calculate') {
      if (!hr.payrollView) return deny(origin, 'hr:payroll_view');
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      let period;
      try { period = resolvePeriod(body); } catch (e) { return err(e.message, 400, origin); }
      if (period.period_end > todayWib()) return err('Periode payroll tidak boleh melewati hari ini', 400, origin);

      try {
        const prev = await findPayroll(env, period);
        const { items, total, warnings, settings, workdays } = await buildPayrollItems(env, period, {
          excludePayrollId: prev?.id || null,
          previewRestore: prev && prev.status !== 'paid' ? prev.id : null,
        });
        if (prev?.status === 'paid') warnings.unshift('Periode ini sudah dibayar — angka di bawah hanya pembanding, tidak bisa difinalisasi ulang.');
        return ok({
          ...period,
          month: Number(period.period_start.slice(5, 7)),
          year: Number(period.period_start.slice(0, 4)),
          existing_status: prev?.status || null,
          total_amount: total,
          expected_workdays: workdays,
          overtime_rate: settings.overtimeRate,
          max_deduction_pct: settings.maxDeductionPct,
          items: items.map(publicItem),
          warnings,
        }, origin);
      } catch (e) {
        return err(e.message, e.status || 500, origin);
      }
    }

    // ── FINALISASI — kunci periode + akui beban gaji ──────────────────────────
    if (method === 'POST' && sub === 'finalize') {
      if (!hr.payrollProcess) return deny(origin, 'hr:payroll_process');
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      let period;
      try { period = resolvePeriod(body); } catch (e) { return err(e.message, 400, origin); }
      if (period.period_end > todayWib()) return err('Periode payroll tidak boleh melewati hari ini', 400, origin);

      const closed = await findClosedPeriod(sbFetch, env, period.period_end);
      if (closed) return err(closedPeriodMessage(closed, 'posting payroll'), 422, origin);

      let prev;
      try { prev = await findPayroll(env, period); } catch (e) { return err(e.message, e.status || 500, origin); }
      if (prev?.status === 'paid') return err('Periode payroll ini sudah dibayar — batalkan pembayarannya dulu kalau perlu dihitung ulang.', 422, origin);

      let header;
      let isNew;
      try { ({ header, isNew } = await claimPeriod(env, period, prev, user)); } catch (e) { return err(e.message, e.status || 500, origin); }

      let jeId = null;
      let itemsInserted = false;
      // Tahap pembongkaran run lama (finalisasi ulang). Kompensasi memakainya
      // supaya kegagalan di tengah jalan tidak meninggalkan jurnal lama tanpa
      // tautan — jurnal yatim = beban gaji terhitung dua kali saat diulang.
      let oldRestored = isNew;
      let oldJournalGone = isNew || !prev?.je_id;
      try {
        if (!isNew) {
          // Pulihkan kuota & kasbon yang dipotong run sebelumnya — atomik di DB.
          await sbRpc(sbFetch, env, 'hr_payroll_restore_deductions', { p_payroll_id: header.id, p_actor: actor });
          oldRestored = true;
          if (prev.je_id) {
            if (!await deleteJournal(env, prev.je_id)) throw fail('Gagal menghapus jurnal payroll lama — finalisasi dibatalkan');
            oldJournalGone = true;
          }
          const delItems = await sbFetch(env, `/payroll_items?payroll_id=eq.${header.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          if (!delItems.ok) throw fail('Gagal menghapus rincian payroll lama — finalisasi dibatalkan');
        }

        // Angka dihitung ulang di server — payload client hanya menentukan periode.
        const { items, warnings } = await buildPayrollItems(env, period, { excludePayrollId: header.id });
        if (!items.length) throw fail('Tidak ada karyawan yang bisa dibayar untuk periode ini', 422);

        const savedItems = await sbFetch(env, '/payroll_items?select=id,employee_id', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(items.map(it => {
            const row = { payroll_id: header.id };
            for (const f of DB_ITEM_FIELDS) row[f] = it[f];
            return row;
          })),
        });
        if (!savedItems.ok) throw fail(sbErrorMessage(savedItems, 'Gagal simpan rincian payroll'));
        itemsInserted = true;
        const itemIdByEmployee = new Map(asArray(savedItems.data).map(r => [r.employee_id, r.id]));

        // Mangkir memakai kuota cuti — atomik & idempoten per payroll.
        for (const it of items) {
          if (!it._leave_quota_days) continue;
          const applied = Number(await sbRpc(sbFetch, env, 'hr_payroll_apply_leave_deduction', {
            p_payroll_id: header.id, p_employee_id: it.employee_id, p_days: it._leave_quota_days, p_actor: actor,
          })) || 0;
          if (applied !== it._leave_quota_days) {
            warnings.push(`${it.nama}: kuota cuti berubah saat diproses — terpakai ${applied} dari ${it._leave_quota_days} hari. Finalisasi ulang untuk menghitung ulang potongannya.`);
          }
        }

        // Potongan kasbon — atomik & idempoten per payroll.
        for (const it of items) {
          let applied = 0;
          for (const plan of it._loan_plan) {
            applied += Number(await sbRpc(sbFetch, env, 'hr_payroll_apply_loan_deduction', {
              p_payroll_id: header.id, p_loan_id: plan.loan_id, p_amount: plan.amount,
            })) || 0;
          }
          if (applied !== it.loan_deduction) {
            // Sisa kasbon berubah di tengah proses: slip & jurnal mengikuti yang
            // benar-benar terpotong.
            it.net_salary += it.loan_deduction - applied;
            it.loan_deduction = applied;
            const id = itemIdByEmployee.get(it.employee_id);
            const upd = await sbFetch(env, `/payroll_items?id=eq.${id}`, {
              method: 'PATCH', headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({ loan_deduction: it.loan_deduction, net_salary: it.net_salary }),
            });
            if (!upd.ok) throw fail('Gagal menyesuaikan potongan kasbon');
            warnings.push(`${it.nama}: potongan kasbon disesuaikan dengan sisa pinjaman terbaru`);
          }
        }

        // Pekerjaan borongan ditandai milik payroll ini — atomik. Jumlah yang
        // berbeda = ada yang dicabut/diambil payroll lain di tengah proses;
        // angka slip sudah tidak cocok, jadi finalisasi dibatalkan.
        const pieceIds = items.flatMap(it => it._piece_work_ids || []);
        if (pieceIds.length) {
          const claimed = Number(await sbRpc(sbFetch, env, 'hr_payroll_claim_piece_works', {
            p_payroll_id: header.id, p_work_ids: pieceIds,
          })) || 0;
          if (claimed !== pieceIds.length) {
            throw fail(`Pekerjaan borongan berubah saat diproses (${claimed} dari ${pieceIds.length} tertandai) — hitung ulang lalu finalisasi lagi`, 409);
          }
        }

        const total = items.reduce((s, it) => s + it.net_salary, 0);
        const lines = payrollAccrualLines(items, period);
        if (lines.length) {
          try {
            jeId = await createJournalEntry(sbFetch, env, {
              tanggal: period.period_end,
              memo: `Payroll ${period.pay_cycle === 'weekly' ? 'mingguan' : 'bulanan'} ${period.period_start} s/d ${period.period_end}`,
              source_type: 'payroll',
              source_id: header.id,
              created_by: actor,
              lines,
            });
          } catch (e) {
            throw fail(`Jurnal payroll gagal dibuat (${e.message}) — finalisasi dibatalkan, tidak ada potongan yang diterapkan`);
          }
        }

        const nowIso = new Date().toISOString();
        const fin = await sbFetch(env, `/payrolls?id=eq.${header.id}&status=eq.draft`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            status: 'finalized',
            total_amount: total,
            je_id: jeId,
            finalized_by: actor,
            finalized_at: nowIso,
            warnings,
            updated_at: nowIso,
          }),
        });
        if (!fin.ok || !asArray(fin.data).length) throw fail('Gagal mengunci status payroll');

        await logHrAudit(sbFetch, env, {
          entity: 'payroll', entityId: header.id, action: isNew ? 'finalize' : 'refinalize', actorId: actor,
          after: { period, total, items: items.length, je_id: jeId, warnings: warnings.length },
        });

        return respond({
          payroll: asArray(fin.data)[0],
          items: items.map(it => { const { attendance_details, ...rest } = publicItem(it); return rest; }),
          journal_entry_id: jeId,
          warnings,
        }, 201, origin);
      } catch (e) {
        // Kompensasi: batalkan semua yang sudah diterapkan request ini.
        const cleanup = [];
        const released = new Date(Date.now() - LOCK_STALE_MS - 1000).toISOString();
        // Restore hanya boleh jalan setelah potongan run lama dipulihkan. Kalau
        // pemulihan awal itu yang gagal, memanggilnya di sini justru membongkar
        // potongan run lama yang masih sah padahal statusnya dikembalikan.
        if (oldRestored) {
          try { await sbRpc(sbFetch, env, 'hr_payroll_restore_deductions', { p_payroll_id: header.id, p_actor: actor }); }
          catch (x) { cleanup.push(`pemulihan saldo: ${x.message}`); }
        }
        let leftoverJe = oldJournalGone ? null : prev.je_id;
        if (jeId && !await deleteJournal(env, jeId)) {
          cleanup.push('hapus jurnal baru');
          leftoverJe = jeId;
        }
        if (itemsInserted) {
          const del = await sbFetch(env, `/payroll_items?payroll_id=eq.${header.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          if (!del.ok) cleanup.push('hapus rincian');
        }
        if (isNew && !leftoverJe) {
          const delHeader = await sbFetch(env, `/payrolls?id=eq.${header.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          if (!delHeader.ok) cleanup.push('hapus header');
        } else if (!oldRestored) {
          // Gagal sebelum apa pun dibongkar: run lama masih utuh, kembalikan statusnya.
          const back = await sbFetch(env, `/payrolls?id=eq.${header.id}&status=eq.draft`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ status: prev.status, updated_at: prev.status === 'draft' ? released : new Date().toISOString() }),
          });
          if (!back.ok) cleanup.push('kembalikan status');
        } else {
          // Run lama sudah (sebagian) dibongkar: periode ditandai belum final dan
          // kuncinya dilepas supaya bisa langsung diulang. Jurnal yang belum
          // terhapus tetap ditautkan — percobaan berikutnya yang menghapusnya.
          // Tanpa tautan itu jurnalnya yatim dan beban gaji tercatat dua kali.
          const mark = await sbFetch(env, `/payrolls?id=eq.${header.id}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              status: 'draft', je_id: leftoverJe, total_amount: 0,
              warnings: [`Finalisasi gagal: ${e.message}`],
              updated_at: released,
            }),
          });
          if (!mark.ok) cleanup.push('tandai status');
        }
        const suffix = cleanup.length ? ` Pembersihan tidak tuntas (${cleanup.join(', ')}) — periksa payroll periode ini.` : '';
        return err(`${e.message}${suffix}`, e.status || 500, origin);
      }
    }

    // ── Rute per payroll: :id/pay, :id/unpay, DELETE :id ─────────────────────
    const idMatch = sub.match(/^([0-9a-f-]{36})(?:\/(pay|unpay))?$/i);
    if (!idMatch) return err('Endpoint payroll tidak ditemukan', 404, origin);
    const payrollId = idMatch[1];
    const action = idMatch[2] || null;
    if (!isUuid(payrollId)) return err('ID payroll tidak valid', 400, origin);
    if (!hr.payrollProcess) return deny(origin, 'hr:payroll_process');

    const { data: rows } = await sbFetch(
      env,
      `/payrolls?id=eq.${payrollId}&select=id,status,total_amount,period_start,period_end,pay_cycle,je_id,paid_je_id,paid_at,updated_at&limit=1`,
    );
    const pr = asArray(rows)[0];
    if (!pr) return err('Periode payroll tidak ditemukan', 404, origin);

    // ── BAYAR — keluarkan kas, lunasi hutang gaji ─────────────────────────────
    if (method === 'POST' && action === 'pay') {
      let body;
      try { body = await request.json(); } catch { body = {}; }
      if (pr.status === 'paid') return err('Payroll ini sudah dibayar', 422, origin);
      if (pr.status !== 'finalized') return err('Payroll harus difinalisasi dulu sebelum dibayar', 422, origin);
      if (!pr.je_id) return err('Payroll ini belum terjurnal — finalisasi ulang dulu supaya beban gajinya tercatat', 422, origin);

      const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
      if (!isIsoDate(tanggal)) return err('Tanggal bayar tidak valid', 400, origin);
      if (tanggal > todayWib()) return err('Tanggal bayar tidak boleh di masa depan', 400, origin);
      if (tanggal < pr.period_start) return err('Tanggal bayar tidak boleh sebelum awal periode', 400, origin);
      const closed = await findClosedPeriod(sbFetch, env, tanggal);
      if (closed) return err(closedPeriodMessage(closed, 'posting pembayaran gaji'), 422, origin);

      const nominal = Number(pr.total_amount) || 0;
      if (nominal <= 0) return err('Nominal payroll nol — tidak ada yang dibayarkan', 422, origin);

      let coaKode;
      try { coaKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }

      // Klaim atomik: hanya satu request yang bisa mengubah finalized → paid.
      const nowIso = new Date().toISOString();
      const claim = await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.finalized`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'paid', paid_at: nowIso, paid_by: actor, paid_account_id: body.account_id, updated_at: nowIso }),
      });
      if (!claim.ok || !asArray(claim.data).length) return err('Payroll ini sedang/sudah dibayar oleh request lain', 409, origin);

      let jeId;
      try {
        jeId = await createJournalEntry(sbFetch, env, {
          tanggal,
          memo: `Pembayaran gaji ${pr.period_start} s/d ${pr.period_end}`,
          source_type: 'payroll',
          source_id: pr.id,
          created_by: actor,
          lines: [
            { coa_kode: '2-1004', debit: nominal, kredit: 0, keterangan: 'Pelunasan hutang gaji' },
            { coa_kode: coaKode, debit: 0, kredit: nominal, keterangan: `Pembayaran gaji ${pr.period_start}..${pr.period_end}` },
          ],
        });
      } catch (e) {
        await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.paid`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'finalized', paid_at: null, paid_by: null, paid_account_id: null, updated_at: new Date().toISOString() }),
        });
        return err(`Jurnal pembayaran gaji gagal: ${e.message}`, 500, origin);
      }

      const warnings = [];
      const link = await sbFetch(env, `/payrolls?id=eq.${pr.id}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ paid_je_id: jeId }),
      });
      if (!link.ok) warnings.push('Jurnal pembayaran terbentuk tetapi belum tertaut ke payroll');
      await logHrAudit(sbFetch, env, {
        entity: 'payroll', entityId: pr.id, action: 'pay', actorId: actor,
        after: { tanggal, account_id: body.account_id, coa: coaKode, nominal, je_id: jeId },
      });
      return ok({ payroll: asArray(link.data)[0] || asArray(claim.data)[0], journal_entry_id: jeId, warnings }, origin);
    }

    // ── BATAL BAYAR — hapus jurnal pembayaran, kembali ke 'finalized' ─────────
    if (method === 'POST' && action === 'unpay') {
      if (pr.status !== 'paid') return err('Payroll ini belum dibayar', 422, origin);
      let paidJe = pr.paid_je_id;
      if (!paidJe) {
        // Pembayaran sebelum perubahan ini (atau yang tautannya gagal disimpan)
        // belum punya paid_je_id. Lookup yang GAGAL tidak boleh dibaca "tidak
        // ada jurnal": status kembali finalized tanpa jurnalnya dihapus, lalu
        // bayar ulang mencatat kas keluar dua kali.
        const found = await sbFetch(env, `/journal_entries?source_type=eq.payroll&source_id=eq.${pr.id}&memo=like.Pembayaran%20gaji*&select=id&order=created_at.desc&limit=1`);
        if (!found.ok) return err('Gagal mencari jurnal pembayaran — pembayaran tidak dibatalkan, coba lagi', 500, origin);
        paidJe = asArray(found.data)[0]?.id || null;
      }
      if (paidJe) {
        const jeRes = await sbFetch(env, `/journal_entries?id=eq.${paidJe}&select=id,tanggal&limit=1`);
        if (!jeRes.ok) return err('Gagal membaca jurnal pembayaran — pembayaran tidak dibatalkan, coba lagi', 500, origin);
        const tanggal = String(asArray(jeRes.data)[0]?.tanggal || '').slice(0, 10);
        const closed = tanggal ? await findClosedPeriod(sbFetch, env, tanggal) : null;
        if (closed) return err(closedPeriodMessage(closed, 'membatalkan pembayaran'), 422, origin);
      }
      const claim = await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.paid`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'finalized', paid_at: null, paid_by: null, paid_account_id: null, paid_je_id: null, updated_at: new Date().toISOString() }),
      });
      if (!claim.ok || !asArray(claim.data).length) return err('Payroll ini baru saja diubah oleh request lain', 409, origin);
      if (paidJe && !await deleteJournal(env, paidJe)) {
        await sbFetch(env, `/payrolls?id=eq.${pr.id}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'paid', paid_at: pr.paid_at, paid_je_id: paidJe }),
        });
        return err('Gagal menghapus jurnal pembayaran — pembayaran tidak dibatalkan', 500, origin);
      }
      await logHrAudit(sbFetch, env, {
        entity: 'payroll', entityId: pr.id, action: 'unpay', actorId: actor,
        before: { paid_at: pr.paid_at, paid_je_id: paidJe },
      });
      return ok({ payroll: asArray(claim.data)[0], warnings: paidJe ? [] : ['Jurnal pembayaran lama tidak ditemukan — periksa manual di Keuangan'] }, origin);
    }

    // ── HAPUS / BATALKAN FINALISASI ───────────────────────────────────────────
    if (method === 'DELETE' && !action) {
      if (pr.status === 'paid') return err('Payroll yang sudah dibayar tidak bisa dihapus — batalkan pembayarannya dulu', 422, origin);
      // 'draft' yang masih segar = finalisasi sedang berjalan. Menghapusnya
      // sekarang berarti memulihkan potongan yang sedang diterapkan request itu.
      const lockFresh = pr.status === 'draft' && Date.now() - new Date(pr.updated_at || 0).getTime() < LOCK_STALE_MS;
      if (lockFresh) return err('Periode ini sedang diproses — tunggu sebentar lalu muat ulang', 409, origin);
      const closed = await findClosedPeriod(sbFetch, env, pr.period_end);
      if (closed) return err(closedPeriodMessage(closed, 'menghapus payroll'), 422, origin);
      const cond = pr.status === 'draft'
        ? `status=eq.draft&updated_at=lt.${encodeURIComponent(new Date(Date.now() - LOCK_STALE_MS).toISOString())}`
        : `status=eq.${pr.status}`;
      const claim = await sbFetch(env, `/payrolls?id=eq.${pr.id}&${cond}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'draft', updated_at: new Date().toISOString() }),
      });
      if (!claim.ok || !asArray(claim.data).length) return err('Payroll ini baru saja diubah oleh request lain', 409, origin);
      const released = () => new Date(Date.now() - LOCK_STALE_MS - 1000).toISOString();
      try {
        await sbRpc(sbFetch, env, 'hr_payroll_restore_deductions', { p_payroll_id: pr.id, p_actor: actor });
      } catch (e) {
        // Belum ada yang dibongkar — kembalikan status semula.
        await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.draft`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: pr.status, updated_at: pr.status === 'draft' ? released() : new Date().toISOString() }),
        });
        return err(`Gagal memulihkan kuota/kasbon: ${e.message}`, 500, origin);
      }
      // Potongan sudah dipulihkan. Kalau langkah berikut gagal, payroll tetap
      // 'draft' (tidak bisa dibayar) dan kuncinya dilepas supaya bisa diulang.
      if (pr.je_id && !await deleteJournal(env, pr.je_id)) {
        await sbFetch(env, `/payrolls?id=eq.${pr.id}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ warnings: ['Penghapusan gagal: jurnal payroll belum terhapus — ulangi Hapus'], updated_at: released() }),
        });
        return err('Gagal menghapus jurnal payroll — ulangi', 500, origin);
      }
      const del = await sbFetch(env, `/payrolls?id=eq.${pr.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      if (!del.ok) {
        await sbFetch(env, `/payrolls?id=eq.${pr.id}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ warnings: ['Penghapusan gagal di langkah terakhir — ulangi Hapus'], updated_at: released() }),
        });
        return err(sbErrorMessage(del, 'Gagal menghapus payroll'), 500, origin);
      }
      await logHrAudit(sbFetch, env, {
        entity: 'payroll', entityId: pr.id, action: 'delete', actorId: actor,
        before: { period_start: pr.period_start, period_end: pr.period_end, pay_cycle: pr.pay_cycle, total_amount: pr.total_amount, status: pr.status },
      });
      return ok({ deleted: true, period: payrollPeriodLabel(pr) }, origin);
    }

    return err('Endpoint payroll tidak ditemukan', 404, origin);
  }

  return { handlePayroll };
}
