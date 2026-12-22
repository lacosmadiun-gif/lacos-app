import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import {
  resolvePeriod, getPayrollSettings, payrollSettingsResponse, buildPayrollSettingsPatch, clockOrderError,
  attendanceWindow, daysBetweenInclusive,
} from './payroll-helper.js';
import { computePayrollItems, payrollAccrualLines } from './payroll-compute.js';
import { validasiRincianKaryawan, rupiah } from './gaji-manual.js';
import { trackedSinceMap, wibDay } from './attendance-policy.js';
import { slipWaList, sendSlips } from './slip-wa.js';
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

const ITEM_COLUMNS = [
  'id', 'payroll_id', 'employee_id', 'user_id', 'nama', 'basic_salary', 'allowance',
  'overtime_hours', 'overtime_pay', 'spk_incentives', 'attendance_deduction', 'absence_deduction',
  'late_deduction', 'loan_deduction', 'net_salary', 'expected_workdays', 'present_days', 'absent_days',
  'leave_quota_used', 'unpaid_absent_days', 'unpaid_leave_days', 'late_minutes', 'attendance_reward',
  'prorate_ratio', 'deduction_cap_waived', 'notes', 'created_at', 'paid_at', 'paid_je_id',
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

  /**
   * Hapus jurnal payroll. Barisnya ikut lewat ON DELETE CASCADE — dulu baris dihapus lebih
   * dulu lewat request terpisah, sehingga header gagal-hapus tertinggal tanpa baris.
   */
  async function deleteJournal(env, jeId) {
    if (!jeId) return true;
    const entry = await sbFetch(env, `/journal_entries?id=eq.${jeId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    return entry.ok;
  }

  /**
   * Parameter + rentang absensi sebuah periode. Payroll yang sudah pernah difinalisasi memakai
   * rentang yang tersimpan, supaya mengubah tanggal tutup tidak menggeser periode lama.
   */
  async function payrollWindow(env, period, prev, given = null) {
    const settings = given || await getPayrollSettings(sbFetch, env);
    if (settings.fallback) throw fail('Gagal membaca parameter payroll');
    const attendance = prev?.att_start && prev?.att_end
      ? { from: String(prev.att_start).slice(0, 10), to: String(prev.att_end).slice(0, 10) }
      : attendanceWindow(period, settings.cutoffDay);
    return { settings, attendance };
  }

  /**
   * Custom Payroll (`lebih_awal: true`, pemilik 22 Des 2026) boleh dihitung sebelum periodenya selesai,
   * paling jauh 31 hari ke depan. Hari yang belum lewat = `upcoming` di ledger: tidak dipotong.
   */
  const terlaluAwal = (att, body) => att.to > (body.lebih_awal === true ? addDays(todayWib(), 31) : todayWib());

  const belumLengkap = (att) => `Absensi periode ini baru lengkap tanggal ${att.to} (rentang absensi ${att.from} s/d ${att.to}) — hitung/finalisasi mulai tanggal itu`;

  async function findPayroll(env, period) {
    const { ok: found, data } = await sbFetch(
      env,
      `/payrolls?pay_cycle=eq.${period.pay_cycle}&period_start=eq.${period.period_start}&period_end=eq.${period.period_end}`
        + '&select=id,status,je_id,paid_je_id,updated_at,att_start,att_end,snapshot,stale_since,mulai_dibayar_at&limit=1',
    );
    if (!found) throw fail('Gagal memeriksa payroll periode ini');
    return asArray(data)[0] || null;
  }

  /**
   * Gaji bulanan dibayar sebulan penuh berapa pun panjang periodenya, jadi satu bulan gaji hanya boleh
   * punya SATU payroll bulanan. Periode custom yang tidak beririsan (1–10 lalu 11–23 Des) lolos dari
   * cek tumpang tindih, dan tanpa ini gajinya dibayar dua kali. Payroll yang sudah ada (prev) lewat.
   */
  async function cekSatuPerBulan(env, period, prev) {
    if (period.pay_cycle !== 'monthly' || prev) return;
    const { from, to } = monthBounds(period.period_end.slice(0, 7));
    const { ok: found, data } = await sbFetch(
      env, `/payrolls?pay_cycle=eq.monthly&period_end=gte.${from}&period_end=lte.${to}&select=id,period_start,period_end&limit=1`,
    );
    if (!found) throw fail('Gagal memeriksa payroll bulan ini');
    const lain = asArray(data)[0];
    if (lain) throw fail(`Bulan gaji ini sudah punya payroll ${lain.period_start} s/d ${lain.period_end}. Hapus payroll itu dulu kalau periodenya mau diganti.`, 409);
  }

  /**
   * Status payroll mengikuti slip-slipnya (bayar sebagian, 26 Nov 2026): semua slip terbayar → 'paid';
   * sebagian → 'finalized' + mulai_dibayar_at (terkunci seperti paid); tidak ada → 'finalized' biasa.
   */
  async function sinkronStatusBayar(env, pr, { paidAt = null, accountId = null, jeId = null, actor = null } = {}) {
    const r = await sbFetch(env, `/payroll_items?payroll_id=eq.${pr.id}&select=id,paid_at&order=id.asc`);
    if (!r.ok) return { ok: false, payroll: null, lunas: false, sisa: null };
    const items = asArray(r.data);
    const dibayar = items.filter(i => i.paid_at);
    const nowIso = new Date().toISOString();
    const kosong = { paid_at: null, paid_by: null, paid_account_id: null, paid_je_id: null };
    let patch;
    if (items.length && dibayar.length === items.length) {
      const terakhir = dibayar.map(i => i.paid_at).sort().at(-1);
      patch = {
        status: 'paid', paid_at: paidAt || terakhir, ...(actor ? { paid_by: actor } : {}),
        ...(accountId ? { paid_account_id: accountId } : {}), ...(jeId ? { paid_je_id: jeId } : {}),
        mulai_dibayar_at: pr.mulai_dibayar_at || nowIso,
      };
    } else if (dibayar.length) {
      patch = { status: 'finalized', ...kosong, mulai_dibayar_at: pr.mulai_dibayar_at || nowIso };
    } else {
      patch = { status: 'finalized', ...kosong, mulai_dibayar_at: null };
    }
    const u = await sbFetch(env, `/payrolls?id=eq.${pr.id}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...patch, updated_at: nowIso }),
    });
    return { ok: u.ok, payroll: asArray(u.data)[0] || null, lunas: patch.status === 'paid', sisa: items.length - dibayar.length };
  }

  /**
   * Muat semua input satu periode. Setiap query WAJIB berhasil: dulu kegagalan
   * query log dianggap "tidak ada log", sehingga semua orang terhitung mangkir.
   */
  async function loadInputs(env, period, {
    excludePayrollId = null, previewRestore = null, settings: given = null, attendance = null, snapshot = null,
  } = {}) {
    const { period_start: from, period_end: to } = period;
    const base = given || await getPayrollSettings(sbFetch, env);
    if (base.fallback) throw fail('Gagal membaca parameter payroll');
    // Rentang ABSENSI — sumber SPKL, cuti, log, dan koreksi. Sama dengan periode gaji (bulanan:
    // 26 bulan lalu s/d 25), kecuali payroll lama berperiode bulan kalender (attendanceWindow).
    const att = attendance || attendanceWindow(period, base.cutoffDay);
    const calFrom = monthBounds((att.from < from ? att.from : from).slice(0, 7)).from;
    const calTo = monthBounds((att.to > to ? att.to : to).slice(0, 7)).to;

    const [empRes, loanRes, otRes, leaveRes, logRes, adjRes, calRes, mapRes, overlapRes] = await Promise.all([
      sbFetchAll(sbFetch, env, '/employee_profiles?select=*,app_users!user_id(id,nama)&order=id.asc'),
      sbFetchAll(sbFetch, env, '/employee_loans?status=eq.active&select=id,user_id,employee_id,total_amount,monthly_deduction,potongan_per_gajian,remaining_amount,jenis,notes,created_at,journal_entries!je_id(tanggal)&order=created_at.asc,id.asc'),
      sbFetchAll(sbFetch, env, `/overtime_requests?status=eq.approved&date=gte.${att.from}&date=lte.${att.to}&select=id,user_id,employee_id,duration_hours,date&order=id.asc`),
      sbFetchAll(sbFetch, env, `/leave_requests?status=eq.approved&start_date=lte.${att.to}&end_date=gte.${att.from}&select=id,user_id,employee_id,leave_type,start_date,end_date,status,reason&order=id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_logs?punch_time=gte.${encodeURIComponent(wibDayStartUtc(att.from))}&punch_time=lt.${encodeURIComponent(wibDayStartUtc(addDays(att.to, 1)))}&select=id,employee_id,app_user_id,punch_time,status&order=punch_time.asc,id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_day_adjustments?attendance_date=gte.${att.from}&attendance_date=lte.${att.to}&select=*&order=id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=gte.${calFrom}&calendar_date=lte.${calTo}&select=*&order=calendar_date.asc`),
      // Tap pertama per karyawan — hari sebelumnya bukan mangkir (attendance-policy trackedSince).
      sbFetch(env, '/rpc/hr_attendance_first_tap', { method: 'POST', body: '{}' }),
      sbFetch(env, `/payrolls?period_start=lte.${to}&period_end=gte.${from}&select=id,status,pay_cycle,period_start,period_end,payroll_items(employee_id)&order=period_start.asc`),
    ]);
    for (const r of [empRes, loanRes, otRes, leaveRes, logRes, adjRes, calRes, mapRes]) {
      if (!r.ok) throw fail(r.error || 'Gagal memuat data payroll');
    }
    if (!overlapRes.ok) throw fail('Gagal memeriksa payroll yang periodenya beririsan');

    // Tanggal pencairan = tanggal jurnalnya (cadangan: tanggal input, WIB).
    let loans = loanRes.data.map(({ journal_entries: je, ...l }) => ({ ...l, disbursed_on: je?.tanggal || wibDay(l.created_at) || null }));
    const restoredQuota = new Map();
    const restoredLoan = new Map();
    // Preview periode yang sudah difinalisasi: tambahkan kembali potongan run
    // sebelumnya, supaya angka preview sama dengan angka finalisasi ulang
    // (finalisasi memulihkan saldo dulu sebelum menghitung).
    if (previewRestore) {
      const [quotaRes, loanDedRes] = await Promise.all([
        sbFetch(env, `/payroll_attendance_leave_deductions?payroll_id=eq.${previewRestore}&select=employee_id,days`),
        sbFetch(env, `/employee_loan_deductions?payroll_id=eq.${previewRestore}&select=loan_id,amount,employee_loans(id,user_id,employee_id,total_amount,monthly_deduction,potongan_per_gajian,remaining_amount,jenis,notes,status,created_at)`),
      ]);
      // Gagal dibaca ≠ tidak ada potongan: preview akan berbeda dari hasil finalisasi ulang.
      if (!quotaRes.ok || !loanDedRes.ok) throw fail('Gagal membaca potongan run sebelumnya — coba lagi', 503);
      for (const q of asArray(quotaRes.data)) restoredQuota.set(q.employee_id, (restoredQuota.get(q.employee_id) || 0) + (Number(q.days) || 0));
      const known = new Set(loans.map(l => l.id));
      for (const d of asArray(loanDedRes.data)) {
        restoredLoan.set(d.loan_id, (restoredLoan.get(d.loan_id) || 0) + (Number(d.amount) || 0));
        const loan = d.employee_loans;
        if (loan && !known.has(loan.id) && loan.status !== 'cancelled') { loans = [...loans, loan]; known.add(loan.id); }
      }
    }

    // Snapshot finalisasi pertama: hitung ulang periode lama memakai gaji & setelan saat itu,
    // bukan gaji/tarif yang berlaku hari ini.
    const snapWarnings = [];
    // Snapshot sebelum 5 Nov 2026 tidak memuat lateBasis: saat itu telat selalu menit × tarif tetap.
    // Snapshot sebelum 7 Nov 2026 tidak memuat spklMesin: saat itu SPKL tidak dibayar di mode mesin.
    const settings = snapshot?.settings ? { ...base, lateBasis: 'per_menit', spklMesin: false, ...snapshot.settings } : base;
    const employees = empRes.data.map(e => {
      const snap = snapshot?.employees?.[e.id];
      if (!snap) return e;
      // Snapshot sebelum 28 Okt 2026 tidak memuat daily_rate: saat itu semua karyawan bergaji bulanan.
      // Sebelum 7 Nov 2026 tidak memuat tunjangan_absensi: saat itu semua karyawan mendapatnya.
      const fixed = { daily_rate: null, tunjangan_absensi: true, ...snap };
      const num = (v) => Number(v) || 0;
      const changed = num(e.basic_salary) !== num(fixed.basic_salary) || num(e.allowance) !== num(fixed.allowance)
        || num(e.daily_rate) !== num(fixed.daily_rate) || (e.pay_cycle || 'monthly') !== (fixed.pay_cycle || 'monthly')
        || (e.tunjangan_absensi !== false) !== (fixed.tunjangan_absensi !== false);
      if (changed) snapWarnings.push(`${e.nama || 'Karyawan'}: gaji/siklus di profil sudah berubah sejak finalisasi pertama — periode ini tetap memakai nilai saat itu. Kalau perubahannya koreksi salah input untuk periode ini, hapus payroll periode ini lalu finalisasi lagi.`);
      return { ...e, ...fixed };
    });

    return {
      settings,
      currentSettings: base,
      attendance: att,
      snapWarnings,
      rawEmployees: empRes.data,
      employees,
      loans,
      overtimes: otRes.data,
      leaves: leaveRes.data,
      logs: logRes.data,
      adjustments: adjRes.data,
      calendar: calRes.data,
      trackedEmployeeIds: trackedSinceMap(mapRes.data, empRes.data),
      overlapping: asArray(overlapRes.data).filter(p => p.id !== excludePayrollId),
      restoredQuota,
      restoredLoan,
    };
  }

  async function buildPayrollItems(env, period, opts) {
    const { currentSettings, snapWarnings, rawEmployees, ...inputs } = await loadInputs(env, period, opts);
    const result = computePayrollItems({ period, today: todayWib(), ...inputs });
    if (inputs.attendance.to > todayWib()) {
      result.warnings.unshift(`Dihitung sebelum periode selesai: absensi, telat, dan lembur sesudah hari ini s/d ${inputs.attendance.to} belum terhitung (hari itu dianggap masuk biasa). Hitung ulang sesudah tanggal itu kalau ada yang tidak masuk atau lembur.`);
    }
    const manual = await manualPaymentWarnings(env, period, inputs.attendance, result.items);
    return {
      ...result,
      warnings: [...snapWarnings, ...manual, ...result.warnings],
      settings: inputs.settings, currentSettings, rawEmployees,
    };
  }

  /**
   * Masa transisi dari gaji manual (Kas Keluar akun 5-4001, per karyawan sejak 10 Okt 2026) ke
   * payroll: karyawan yang sudah dibayar manual di rentang gaji ∪ absensi periode ini diberi
   * peringatan — tidak memblokir (bisa saja bonus atau kekurangan bulan lalu).
   */
  async function manualPaymentWarnings(env, period, att, items) {
    const ids = [...new Set(items.map(it => it.employee_id).filter(isUuid))];
    if (!ids.length) return [];
    const from = att?.from && att.from < period.period_start ? att.from : period.period_start;
    const to = att?.to && att.to > period.period_end ? att.to : period.period_end;
    const res = await sbFetchAll(
      sbFetch, env,
      `/payroll_manual_entries?employee_id=in.(${ids.join(',')})&coa_kode=eq.5-4001&tanggal=gte.${from}&tanggal=lte.${to}`
        + '&select=id,employee_id,tanggal,nominal&order=tanggal.asc,id.asc',
    );
    if (!res.ok) return ['Gagal memeriksa gaji yang dicatat manual lewat Kas Keluar — pastikan tidak ada yang dibayar dua kali.'];
    const per = new Map();
    for (const r of res.data) {
      const x = per.get(r.employee_id) || { total: 0, dates: new Set() };
      x.total += Number(r.nominal) || 0;
      x.dates.add(String(r.tanggal).slice(0, 10));
      per.set(r.employee_id, x);
    }
    const nama = new Map(items.map(it => [it.employee_id, it.nama || 'Karyawan']));
    return [...per].filter(([, x]) => x.total > 0).map(([id, x]) =>
      `${nama.get(id)}: sudah dibayar manual ${rupiah(x.total)} lewat Kas Keluar (${[...x.dates].join(', ')}) di rentang ${from} s/d ${to} — pastikan bukan gaji yang sama sebelum finalisasi.`);
  }

  /**
   * Snapshot yang disimpan saat finalisasi: setelan payroll + gaji/tunjangan/tarif harian/siklus per karyawan.
   * Finalisasi ulang mempertahankan snapshot lama dan hanya menambah karyawan yang baru masuk.
   */
  function buildSnapshot(prevSnap, currentSettings, rawEmployees, items) {
    const { fallback, cutoffDay, ...settings } = currentSettings;
    const snap = {
      settings: prevSnap?.settings || settings,
      employees: { ...(prevSnap?.employees || {}) },
      taken_at: prevSnap?.taken_at || new Date().toISOString(),
    };
    const byId = new Map(rawEmployees.map(e => [e.id, e]));
    for (const it of items) {
      if (snap.employees[it.employee_id]) continue;
      const e = byId.get(it.employee_id);
      if (e) {
        snap.employees[e.id] = {
          basic_salary: Number(e.basic_salary) || 0, allowance: Number(e.allowance) || 0,
          daily_rate: Number(e.daily_rate) > 0 ? Number(e.daily_rate) : null, pay_cycle: e.pay_cycle || 'monthly',
          tunjangan_absensi: e.tunjangan_absensi !== false,
        };
      }
    }
    return snap;
  }

  /** Bulan gaji: bulanan = bulan tanggal akhir periode (26 Sep–25 Okt = Oktober) */
  const gajiBulan = (period) => (period.pay_cycle === 'monthly' ? period.period_end : period.period_start);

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
          period_month: Number(gajiBulan(period).slice(5, 7)),
          period_year: Number(gajiBulan(period).slice(0, 4)),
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
        const order = clockOrderError(patch, before);
        if (order) return err(order, 400, origin);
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
      const prof = await sbFetch(env, `/employee_profiles?user_id=eq.${actor}&select=id,nama&limit=1`);
      // Gagal dibaca ≠ akun belum terhubung.
      if (!prof.ok) return err('Gagal memuat profil karyawan — coba lagi', 503, origin);
      const profile = asArray(prof.data)[0];
      if (!profile) return ok({ employee: null, slips: [] }, origin);
      const res = await sbFetchAll(
        sbFetch, env,
        `/payroll_items?employee_id=eq.${profile.id}&select=${ITEM_COLUMNS},payrolls!inner(id,status,pay_cycle,period_start,period_end,paid_at,att_start,att_end)`
          + '&payrolls.status=in.(finalized,paid)&order=created_at.desc,id.desc',
      );
      if (!res.ok) return err('Gagal memuat slip gaji', 500, origin);
      return ok({ employee: profile, slips: res.data }, origin);
    }

    // ── LIST PERIODE ──────────────────────────────────────────────────────────
    if (method === 'GET' && (!sub || sub === 'periods')) {
      if (!hr.payrollView) return deny(origin, 'hr:payroll_view');
      // Semua periode (dulu dibatasi 36 — payroll mingguan lewat ±8 bulan tidak bisa dibuka lagi).
      // Riwayat kirim slip ke WA ikut (status terakhir per slip di kartu). Tabelnya belum ada
      // (migrasi slip_gaji_wa belum diterapkan) → tanpa riwayat, bukan error.
      const kirim = 'payroll_slip_sends(status,created_at,updated_at)';
      const res0 = await sbFetchAll(sbFetch, env, `/payrolls?select=*,payroll_items(${ITEM_COLUMNS},${kirim})&order=period_start.desc,id.desc`);
      if (res0.ok) return ok(res0.data, origin);
      const res = await sbFetchAll(sbFetch, env, `/payrolls?select=*,payroll_items(${ITEM_COLUMNS})&order=period_start.desc,id.desc`);
      if (res.ok) return ok(res.data, origin);
      // Skema belum dimigrasi (kolom rincian baru belum ada) — tetap tampilkan.
      const fb = await sbFetchAll(sbFetch, env, '/payrolls?select=*,payroll_items(*)&order=period_start.desc,id.desc');
      if (!fb.ok) return err('Gagal memuat payroll', 500, origin);
      return ok(fb.data, origin);
    }

    // ── GAJI MANUAL — rincian dari Keuangan (gaji-manual.js) ──────────────────
    // Gaji yang dicatat lewat Kas Keluar / Kas Masuk / Jurnal Manual: jurnalnya
    // bermemo generik, teks aslinya (untuk siapa, periode apa) hanya di sini.
    if (sub === 'manual') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      if (!hr.payrollView) return deny(origin, 'hr:payroll_view');
      const url = new URL(request.url);
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const employeeId = url.searchParams.get('employee_id');
      if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) return err('from/to wajib format YYYY-MM-DD', 400, origin);
      if (employeeId && !isUuid(employeeId)) return err('employee_id tidak valid', 400, origin);
      let q = '/payroll_manual_entries?select=id,tanggal,coa_kode,nominal,kas_kode,keterangan,sumber,je_id,created_at,'
        + 'employee_id,employee_profiles(id,nama),journal_entries(nomor)'
        + '&order=tanggal.desc,created_at.desc,id.desc';
      if (from) q += `&tanggal=gte.${from}`;
      if (to) q += `&tanggal=lte.${to}`;
      if (employeeId) q += `&employee_id=eq.${employeeId}`;
      const res = await sbFetchAll(sbFetch, env, q);
      if (!res.ok) return err(res.error || 'Gagal memuat rincian gaji manual', 502, origin);
      return ok(res.data.map(({ journal_entries: je, ...r }) => ({ ...r, nomor_jurnal: je?.nomor || null })), origin);
    }

    // ── GAJI MANUAL: tautkan / pecah per karyawan ─────────────────────────────
    // Baris lama (teks bebas) ditautkan ke profil karyawan, atau dipecah per orang. Hanya
    // rincian HR yang berubah — jurnalnya (total, tanggal, akun) tidak disentuh, jadi tidak ada
    // pemeriksaan tutup buku. Σ rincian baru = nominal baris asal, tanda sama.
    const manualMatch = sub.match(/^manual\/([0-9a-f-]{36})$/i);
    if (manualMatch) {
      if (method !== 'PUT') return err('Method tidak diizinkan', 405, origin);
      if (!hr.payrollProcess) return deny(origin, 'hr:payroll_process');
      const entryId = manualMatch[1].toLowerCase();
      if (!isUuid(entryId)) return err('ID rincian tidak valid', 400, origin);
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      const curRes = await sbFetch(env, `/payroll_manual_entries?id=eq.${entryId}&select=*&limit=1`);
      if (!curRes.ok) return err('Gagal memuat rincian gaji — coba lagi', 503, origin);
      const cur = asArray(curRes.data)[0];
      if (!cur) return err('Rincian gaji tidak ditemukan', 404, origin);
      const asal = Number(cur.nominal);
      const tanda = asal < 0 ? -1 : 1;
      const v = await validasiRincianKaryawan(sbFetch, env, body?.rincian, Math.abs(asal), { bolehKosong: true });
      if (v.error) return err(v.error, v.status || 422, origin);
      if (v.rows.length > 1 && v.rows.some(r => !r.employee_id)) return err('Saat memecah, setiap baris harus punya karyawan', 422, origin);

      const [first, ...rest] = v.rows;
      // Bersyarat pada nilai yang dibaca: dua pengelola yang memecah bersamaan tidak menggandakan.
      const guard = `id=eq.${entryId}&nominal=eq.${cur.nominal}&employee_id=${cur.employee_id ? `eq.${cur.employee_id}` : 'is.null'}`;
      const claim = await sbFetch(env, `/payroll_manual_entries?${guard}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ employee_id: first.employee_id, nominal: tanda * first.nominal }),
      });
      if (!claim.ok) return err(sbErrorMessage(claim, 'Gagal menyimpan tautan karyawan'), 500, origin);
      if (!asArray(claim.data).length) return err('Rincian ini baru saja diubah orang lain — muat ulang', 409, origin);

      let added = [];
      if (rest.length) {
        const dasar = {
          je_id: cur.je_id, tanggal: cur.tanggal, coa_kode: cur.coa_kode, kas_kode: cur.kas_kode ?? null,
          keterangan: cur.keterangan ?? null, sumber: cur.sumber, sumber_je_id: cur.sumber_je_id ?? null, created_by: cur.created_by ?? null,
        };
        const ins = await sbFetch(env, '/payroll_manual_entries', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(rest.map(r => ({ ...dasar, employee_id: r.employee_id, nominal: tanda * r.nominal }))),
        });
        if (!ins.ok) {
          // Baris asal dikembalikan supaya total di HR tetap sama dengan jurnalnya.
          const back = await sbFetch(env, `/payroll_manual_entries?id=eq.${entryId}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ employee_id: cur.employee_id ?? null, nominal: cur.nominal }),
          });
          const sisa = back.ok ? '' : ' Baris asal GAGAL dikembalikan — total di tab Gaji Manual kini kurang dari jurnalnya, ulangi pemecahan.';
          return err(`${sbErrorMessage(ins, 'Gagal memecah rincian gaji')}.${sisa}`, 500, origin);
        }
        added = asArray(ins.data);
      }
      // Satu catatan audit per karyawan yang terlibat (pemegang lama & penerima baru), supaya
      // muncul di riwayat masing-masing. Tanpa nama di catatan — cukup tanggal & nominal.
      const aksi = rest.length ? 'split' : (first.employee_id ? 'link' : 'unlink');
      const note = `Gaji manual ${String(cur.tanggal).slice(0, 10)} ${rupiah(asal)}`
        + (rest.length ? ` dipecah ke ${v.rows.length} karyawan: ${v.rows.map(r => rupiah(r.nominal)).join(' + ')}` : '')
        + ' — jurnal tidak berubah';
      const terlibat = [...new Set([cur.employee_id, ...v.rows.map(r => r.employee_id)].filter(Boolean))];
      await Promise.all(terlibat.map(employeeId => {
        const bagian = v.rows.find(r => r.employee_id === employeeId);
        return logHrAudit(sbFetch, env, {
          entity: 'payroll_manual', entityId: entryId, employeeId, action: aksi, actorId: actor, note,
          before: { employee_id: cur.employee_id ?? null, nominal: asal },
          after: { employee_id: bagian ? employeeId : null, nominal: bagian ? tanda * bagian.nominal : 0 },
        });
      }));
      return ok({ rows: [...asArray(claim.data), ...added] }, origin);
    }

    // ── HITUNG (preview, tidak menulis apa pun) ───────────────────────────────
    if (method === 'POST' && sub === 'calculate') {
      if (!hr.payrollView) return deny(origin, 'hr:payroll_view');
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      const base = await getPayrollSettings(sbFetch, env);
      if (base.fallback) return err('Gagal membaca parameter payroll', 500, origin);
      let period;
      try { period = resolvePeriod(body, base.cutoffDay); } catch (e) { return err(e.message, 400, origin); }

      try {
        const prev = await findPayroll(env, period);
        await cekSatuPerBulan(env, period, prev);
        const { settings: current, attendance } = await payrollWindow(env, period, prev, base);
        if (terlaluAwal(attendance, body)) return err(belumLengkap(attendance), 400, origin);
        const { items, total, warnings, settings, workdays, att_workdays } = await buildPayrollItems(env, period, {
          excludePayrollId: prev?.id || null,
          previewRestore: prev && prev.status !== 'paid' ? prev.id : null,
          settings: current, attendance, snapshot: prev?.snapshot || null,
        });
        if (prev?.status === 'paid') warnings.unshift('Periode ini sudah dibayar — angka di bawah hanya pembanding, tidak bisa difinalisasi ulang.');
        else if (prev?.mulai_dibayar_at) warnings.unshift('Sebagian karyawan periode ini sudah dibayar — angka di bawah hanya pembanding, tidak bisa difinalisasi ulang.');
        const hari = daysBetweenInclusive(period.period_start, period.period_end);
        if (period.pay_cycle === 'monthly' && (hari < 25 || hari > 35)) {
          warnings.unshift(`Periode ini ${hari} hari, tetapi gaji bulanan tetap dibayar sebulan penuh (tidak diprorata) — pastikan tanggalnya benar.`);
        }
        if (prev?.stale_since) warnings.unshift('Ada perubahan sesudah finalisasi — finalisasi ulang supaya gajinya benar sebelum dibayar.');
        return ok({
          ...period,
          month: Number(gajiBulan(period).slice(5, 7)),
          year: Number(gajiBulan(period).slice(0, 4)),
          att_start: attendance.from,
          att_end: attendance.to,
          att_workdays,
          cutoff_day: current.cutoffDay,
          existing_status: prev?.status || null,
          total_amount: total,
          expected_workdays: workdays,
          overtime_rate: settings.overtimeRate,
          // Mode lembur mesin: tarif per jam dari gaji pokok, bukan overtime_rate (keterangan di UI)
          overtime_mesin: Boolean(settings.overtimeStart),
          hours_per_day: settings.hoursPerDay,
          max_deduction_pct: settings.maxDeductionPct,
          items: items.map(({ _loan_plan, _leave_quota_days, _tracked, ...rest }) => rest),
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
      const base = await getPayrollSettings(sbFetch, env);
      if (base.fallback) return err('Gagal membaca parameter payroll', 500, origin);
      let period;
      try { period = resolvePeriod(body, base.cutoffDay); } catch (e) { return err(e.message, 400, origin); }

      let prev;
      let win;
      try {
        prev = await findPayroll(env, period);
        await cekSatuPerBulan(env, period, prev);
        win = await payrollWindow(env, period, prev, base);
      } catch (e) { return err(e.message, e.status || 500, origin); }
      if (terlaluAwal(win.attendance, body)) return err(belumLengkap(win.attendance), 400, origin);
      // Beban gaji diakui saat finalisasi, paling lambat akhir periode (bulanan: tgl 25) — bukan
      // tanggal di masa depan.
      const tanggalJurnal = period.period_end < todayWib() ? period.period_end : todayWib();

      const closed = await findClosedPeriod(sbFetch, env, tanggalJurnal);
      if (closed) return err(closedPeriodMessage(closed, 'posting payroll'), 422, origin);
      if (prev?.status === 'paid') return err('Periode payroll ini sudah dibayar — batalkan pembayarannya dulu kalau perlu dihitung ulang.', 422, origin);
      if (prev?.mulai_dibayar_at) return err('Sebagian karyawan periode ini sudah dibayar — batalkan pembayarannya dulu kalau perlu dihitung ulang.', 422, origin);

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
        const { items, warnings, currentSettings, rawEmployees } = await buildPayrollItems(env, period, {
          excludePayrollId: header.id, settings: win.settings, attendance: win.attendance, snapshot: prev?.snapshot || null,
        });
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

        const total = items.reduce((s, it) => s + it.net_salary, 0);
        const lines = payrollAccrualLines(items, period);
        if (lines.length) {
          try {
            jeId = await createJournalEntry(sbFetch, env, {
              tanggal: tanggalJurnal,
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
            att_start: win.attendance.from,
            att_end: win.attendance.to,
            snapshot: buildSnapshot(prev?.snapshot, currentSettings, rawEmployees, items),
            // Finalisasi ulang = semua perubahan sudah terhitung.
            stale_since: null,
            stale_reason: null,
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
          items: items.map(({ _loan_plan, _leave_quota_days, _tracked, attendance_details, ...rest }) => rest),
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

    // ── Rute per payroll: :id/pay, :id/unpay, :id/slip-wa, DELETE :id ────────
    const idMatch = sub.match(/^([0-9a-f-]{36})(?:\/(pay|unpay|slip-wa))?$/i);
    if (!idMatch) return err('Endpoint payroll tidak ditemukan', 404, origin);
    const payrollId = idMatch[1];
    const action = idMatch[2] || null;
    if (!isUuid(payrollId)) return err('ID payroll tidak valid', 400, origin);
    if (!hr.payrollProcess) return deny(origin, 'hr:payroll_process');

    const prRes = await sbFetch(
      env,
      `/payrolls?id=eq.${payrollId}&select=id,status,total_amount,period_start,period_end,pay_cycle,je_id,paid_je_id,paid_at,updated_at,stale_since,stale_reason,mulai_dibayar_at,att_start,att_end&limit=1`,
    );
    if (!prRes.ok) return err('Gagal memuat payroll — coba lagi', 503, origin);
    const pr = asArray(prRes.data)[0];
    if (!pr) return err('Periode payroll tidak ditemukan', 404, origin);

    // ── KIRIM SLIP KE WHATSAPP (slip-wa.js) ───────────────────────────────────
    if (action === 'slip-wa') {
      try {
        if (method === 'GET') return ok(await slipWaList({ env, sbFetch, payroll: pr }), origin);
        if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
        let body;
        try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
        const out = await sendSlips({
          env, sbFetch, payroll: pr, itemIds: body?.item_ids, ulang: body?.ulang === true, actor,
          origin: new URL(request.url).origin,
        });
        return ok(out, origin);
      } catch (e) {
        return err(e.message || 'Gagal mengirim slip', e.status || 500, origin);
      }
    }

    // ── BAYAR — keluarkan kas, lunasi hutang gaji ─────────────────────────────
    if (method === 'POST' && action === 'pay') {
      let body;
      try { body = await request.json(); } catch { body = {}; }
      if (pr.status === 'paid') return err('Payroll ini sudah dibayar', 422, origin);
      if (pr.status !== 'finalized') return err('Payroll harus difinalisasi dulu sebelum dibayar', 422, origin);
      // Cuti/SPKL/koreksi/log/data karyawan berubah sesudah finalisasi: dulu hanya toast 2,5 detik
      // ke penyetuju, lalu payroll dibayar dengan angka lama dan perubahannya hilang.
      if (pr.stale_since) {
        return err(`Ada perubahan sesudah finalisasi (${pr.stale_reason || 'data absensi/karyawan'}) — tekan "Hitung Ulang" dulu supaya gajinya benar`, 409, origin);
      }

      const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
      if (!isIsoDate(tanggal)) return err('Tanggal bayar tidak valid', 400, origin);
      if (tanggal > todayWib()) return err('Tanggal bayar tidak boleh di masa depan', 400, origin);
      if (tanggal < pr.period_start) return err('Tanggal bayar tidak boleh sebelum awal periode', 400, origin);
      const closed = await findClosedPeriod(sbFetch, env, tanggal);
      if (closed) return err(closedPeriodMessage(closed, 'posting pembayaran gaji'), 422, origin);

      // Tanggal bayar yang dipilih (bukan waktu klik) — itu yang tercetak di slip.
      const paidAt = new Date(`${tanggal}T12:00:00+07:00`).toISOString();
      const nowIso = new Date().toISOString();

      // ── Bayar sebagian (26 Nov 2026): karyawan terpilih (item_ids), atau sisa slip payroll yang
      // sudah mulai dibayar. Satu jurnal Dr 2-1004 / Cr kas per pembayaran; payroll baru 'paid'
      // saat semua slip terbayar.
      if (body.item_ids !== undefined || pr.mulai_dibayar_at) {
        if (body.item_ids !== undefined && (!Array.isArray(body.item_ids) || !body.item_ids.length || body.item_ids.some(x => !isUuid(x)))) {
          return err('Pilih karyawan yang dibayar', 400, origin);
        }
        const itemsRes = await sbFetch(env, `/payroll_items?payroll_id=eq.${pr.id}&select=id,employee_id,net_salary,paid_at&order=id.asc`);
        if (!itemsRes.ok) return err('Gagal memuat slip payroll — coba lagi', 503, origin);
        const semua = asArray(itemsRes.data);
        const belum = semua.filter(i => !i.paid_at);
        let pilih = belum;
        if (body.item_ids !== undefined) {
          const ids = new Set(body.item_ids);
          pilih = belum.filter(i => ids.has(i.id));
          if (pilih.length !== ids.size) return err('Sebagian karyawan yang dipilih sudah dibayar atau bukan bagian payroll ini — muat ulang', 409, origin);
        }
        if (!pilih.length) return err('Semua karyawan di payroll ini sudah dibayar', 422, origin);
        const nominalBayar = pilih.reduce((s, i) => s + Math.round(Number(i.net_salary) || 0), 0);
        if (nominalBayar > 0 && !pr.je_id) return err('Payroll ini belum terjurnal — finalisasi ulang dulu supaya beban gajinya tercatat', 422, origin);
        let kasKode = null;
        if (nominalBayar > 0) {
          try { kasKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }
        }

        // Klaim per slip (atomik): slip yang sudah dibayar request lain tidak ikut.
        const ids = pilih.map(i => i.id);
        const klaim = await sbFetch(env, `/payroll_items?id=in.(${ids.join(',')})&payroll_id=eq.${pr.id}&paid_at=is.null`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ paid_at: paidAt }),
        });
        const diklaim = klaim.ok ? asArray(klaim.data).map(r => r.id) : [];
        const lepas = async (daftar) => {
          if (!daftar.length) return;
          await sbFetch(env, `/payroll_items?id=in.(${daftar.join(',')})`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_at: null, paid_je_id: null }),
          });
        };
        if (diklaim.length !== ids.length) {
          await lepas(diklaim);
          return err('Sebagian slip baru saja dibayar oleh request lain — muat ulang', 409, origin);
        }
        // Mulai dibayar → terkunci seperti 'paid' (findPayrollsCovering) sebelum kas keluar dicatat.
        if (!pr.mulai_dibayar_at) {
          const kunci = await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.finalized&mulai_dibayar_at=is.null`, {
            method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ mulai_dibayar_at: nowIso, updated_at: nowIso }),
          });
          if (!kunci.ok) { await lepas(ids); return err('Gagal mengunci payroll — coba lagi', 500, origin); }
          if (!asArray(kunci.data).length) {
            // 0 baris: pembayaran sebagian lain baru saja mengunci (boleh), atau statusnya berpindah
            // (finalisasi ulang sedang berjalan → 'draft') — yang kedua tidak boleh dibayar.
            const cek = await sbFetch(env, `/payrolls?id=eq.${pr.id}&select=status,mulai_dibayar_at&limit=1`);
            const kini = cek.ok ? asArray(cek.data)[0] : null;
            if (!kini || kini.status !== 'finalized' || !kini.mulai_dibayar_at) {
              await lepas(ids);
              return err('Payroll ini baru saja berubah — muat ulang lalu bayar lagi', 409, origin);
            }
          }
        }

        let jeIdSebagian = null;
        if (nominalBayar > 0) {
          const semuaSekaligus = pilih.length === semua.length;
          try {
            jeIdSebagian = await createJournalEntry(sbFetch, env, {
              tanggal,
              memo: semuaSekaligus
                ? `Pembayaran gaji ${pr.period_start} s/d ${pr.period_end}`
                : `Pembayaran gaji ${pr.period_start} s/d ${pr.period_end} (${pilih.length} dari ${semua.length} karyawan)`,
              source_type: 'payroll',
              source_id: pr.id,
              created_by: actor,
              lines: [
                { coa_kode: '2-1004', debit: nominalBayar, kredit: 0, keterangan: 'Pelunasan hutang gaji' },
                { coa_kode: kasKode, debit: 0, kredit: nominalBayar, keterangan: `Pembayaran gaji ${pr.period_start}..${pr.period_end}` },
              ],
            });
          } catch (e) {
            await lepas(ids);
            await sinkronStatusBayar(env, pr);
            return err(`Jurnal pembayaran gaji gagal: ${e.message}`, 500, origin);
          }
        }
        const warnings = [];
        if (jeIdSebagian) {
          const tautan = await sbFetch(env, `/payroll_items?id=in.(${ids.join(',')})`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_je_id: jeIdSebagian }),
          });
          if (!tautan.ok) warnings.push('Jurnal pembayaran terbentuk tetapi belum tertaut ke slip — batal bayar mencarinya lewat memo');
        }
        const sync = await sinkronStatusBayar(env, pr, { paidAt, accountId: body.account_id || null, jeId: jeIdSebagian, actor });
        if (!sync.ok) warnings.push('Status payroll gagal diperbarui — muat ulang halaman');
        await logHrAudit(sbFetch, env, {
          entity: 'payroll', entityId: pr.id, action: sync.lunas ? 'pay' : 'pay_partial', actorId: actor,
          after: { tanggal, account_id: body.account_id || null, coa: kasKode, nominal: nominalBayar, je_id: jeIdSebagian, items: ids, employees: pilih.map(i => i.employee_id), sisa_slip: sync.sisa },
        });
        return ok({ payroll: sync.payroll, journal_entry_id: jeIdSebagian, paid_items: ids, nominal: nominalBayar, sisa_slip: sync.sisa, lunas: sync.lunas, warnings }, origin);
      }

      const nominal = Number(pr.total_amount) || 0;
      if (nominal <= 0) {
        // Total nol (semua terpotong): tidak ada kas keluar dan tidak ada jurnal, tapi periodenya
        // harus bisa ditutup — dulu tertahan "Menunggu Pembayaran" selamanya.
        const done = await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.finalized`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ status: 'paid', paid_at: paidAt, paid_by: actor, updated_at: nowIso }),
        });
        if (!done.ok || !asArray(done.data).length) return err('Payroll ini sedang/sudah dibayar oleh request lain', 409, origin);
        return ok({ payroll: asArray(done.data)[0], journal_entry_id: null, warnings: ['Total payroll nol — ditandai lunas tanpa kas keluar'] }, origin);
      }
      if (!pr.je_id) return err('Payroll ini belum terjurnal — finalisasi ulang dulu supaya beban gajinya tercatat', 422, origin);

      let coaKode;
      try { coaKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }

      // Klaim atomik: hanya satu request yang bisa mengubah finalized → paid.
      const claim = await sbFetch(env, `/payrolls?id=eq.${pr.id}&status=eq.finalized`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'paid', paid_at: paidAt, paid_by: actor, paid_account_id: body.account_id, updated_at: nowIso }),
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
      // Semua slip ikut ditandai dibayar (status per slip di layar & cetak).
      const tandai = await sbFetch(env, `/payroll_items?payroll_id=eq.${pr.id}&paid_at=is.null`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_at: paidAt, paid_je_id: jeId }),
      });
      if (!tandai.ok) warnings.push('Status dibayar per slip gagal disimpan — payroll tetap tercatat lunas');
      await logHrAudit(sbFetch, env, {
        entity: 'payroll', entityId: pr.id, action: 'pay', actorId: actor,
        after: { tanggal, account_id: body.account_id, coa: coaKode, nominal, je_id: jeId },
      });
      return ok({ payroll: asArray(link.data)[0] || asArray(claim.data)[0], journal_entry_id: jeId, warnings }, origin);
    }

    // ── BATAL BAYAR — hapus jurnal pembayaran, kembali ke 'finalized' ─────────
    if (method === 'POST' && action === 'unpay') {
      // Payroll yang dibayar bertahap: semua pembayarannya dibatalkan (jurnal per pembayaran dihapus).
      if (pr.mulai_dibayar_at) {
        const itemsRes = await sbFetch(env, `/payroll_items?payroll_id=eq.${pr.id}&select=id,paid_at,paid_je_id&order=id.asc`);
        if (!itemsRes.ok) return err('Gagal memuat slip payroll — pembayaran tidak dibatalkan, coba lagi', 503, origin);
        const items = asArray(itemsRes.data).filter(i => i.paid_at);
        const jurnal = [...new Set([...items.map(i => i.paid_je_id), pr.paid_je_id].filter(Boolean))];
        if (items.some(i => !i.paid_je_id)) {
          // Slip dibayar tanpa tautan jurnal: bisa slip bernilai nol (tanpa jurnal), bisa tautan yang gagal
          // disimpan — cari lewat memo supaya kas keluar tidak tertinggal.
          const found = await sbFetch(env, `/journal_entries?source_type=eq.payroll&source_id=eq.${pr.id}&memo=like.Pembayaran%20gaji*&select=id&order=created_at.asc`);
          if (!found.ok) return err('Gagal mencari jurnal pembayaran — pembayaran tidak dibatalkan, coba lagi', 500, origin);
          for (const j of asArray(found.data)) if (!jurnal.includes(j.id)) jurnal.push(j.id);
        }
        if (jurnal.length) {
          const jeRes = await sbFetch(env, `/journal_entries?id=in.(${jurnal.join(',')})&select=id,tanggal`);
          if (!jeRes.ok) return err('Gagal membaca jurnal pembayaran — pembayaran tidak dibatalkan, coba lagi', 500, origin);
          for (const j of asArray(jeRes.data)) {
            const closed = await findClosedPeriod(sbFetch, env, String(j.tanggal).slice(0, 10));
            if (closed) return err(closedPeriodMessage(closed, 'membatalkan pembayaran'), 422, origin);
          }
        }
        const gagal = [];
        const terhapus = new Set();
        for (const je of jurnal) {
          if (await deleteJournal(env, je)) terhapus.add(je); else gagal.push(je);
        }
        // Slip yang jurnalnya sudah terhapus (atau tanpa jurnal) dikembalikan ke belum dibayar.
        const dibuka = items.filter(i => !i.paid_je_id || terhapus.has(i.paid_je_id)).map(i => i.id);
        if (dibuka.length && !gagal.length) {
          await sbFetch(env, `/payroll_items?payroll_id=eq.${pr.id}`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_at: null, paid_je_id: null }),
          });
        } else if (dibuka.length) {
          await sbFetch(env, `/payroll_items?id=in.(${dibuka.join(',')})`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_at: null, paid_je_id: null }),
          });
        }
        const sync = await sinkronStatusBayar(env, { ...pr, mulai_dibayar_at: gagal.length ? pr.mulai_dibayar_at : null });
        await logHrAudit(sbFetch, env, {
          entity: 'payroll', entityId: pr.id, action: 'unpay', actorId: actor,
          before: { paid_at: pr.paid_at, jurnal, slip_dibayar: items.length }, after: { terhapus: [...terhapus], gagal },
        });
        if (gagal.length) return err(`Sebagian pembayaran gagal dibatalkan (${gagal.length} jurnal) — ulangi Batalkan Pembayaran`, 500, origin);
        return ok({ payroll: sync.payroll, warnings: jurnal.length ? [] : ['Jurnal pembayaran tidak ditemukan — periksa manual di Keuangan'] }, origin);
      }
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
      await sbFetch(env, `/payroll_items?payroll_id=eq.${pr.id}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ paid_at: null, paid_je_id: null }),
      });
      await logHrAudit(sbFetch, env, {
        entity: 'payroll', entityId: pr.id, action: 'unpay', actorId: actor,
        before: { paid_at: pr.paid_at, paid_je_id: paidJe },
      });
      return ok({ payroll: asArray(claim.data)[0], warnings: paidJe ? [] : ['Jurnal pembayaran lama tidak ditemukan — periksa manual di Keuangan'] }, origin);
    }

    // ── HAPUS / BATALKAN FINALISASI ───────────────────────────────────────────
    if (method === 'DELETE' && !action) {
      if (pr.status === 'paid') return err('Payroll yang sudah dibayar tidak bisa dihapus — batalkan pembayarannya dulu', 422, origin);
      if (pr.mulai_dibayar_at) return err('Sebagian karyawan payroll ini sudah dibayar — batalkan pembayarannya dulu', 422, origin);
      // 'draft' yang masih segar = finalisasi sedang berjalan. Menghapusnya
      // sekarang berarti memulihkan potongan yang sedang diterapkan request itu.
      const lockFresh = pr.status === 'draft' && Date.now() - new Date(pr.updated_at || 0).getTime() < LOCK_STALE_MS;
      if (lockFresh) return err('Periode ini sedang diproses — tunggu sebentar lalu muat ulang', 409, origin);
      // Tutup buku dicek di tanggal jurnal bebannya (bulanan: tanggal finalisasi), bukan akhir periode.
      let tanggalBeban = pr.period_end;
      if (pr.je_id) {
        const jeRes = await sbFetch(env, `/journal_entries?id=eq.${pr.je_id}&select=tanggal&limit=1`);
        if (!jeRes.ok) return err('Gagal membaca jurnal payroll — coba lagi', 503, origin);
        tanggalBeban = String(asArray(jeRes.data)[0]?.tanggal || pr.period_end).slice(0, 10);
      }
      const closed = await findClosedPeriod(sbFetch, env, tanggalBeban);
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
