import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { getPayrollSettings } from './payroll-helper.js';
import { employmentRange, workDates } from './attendance-policy.js';
import {
  asArray, hrCaps, isUuid, isIsoDate, cleanText, toAmount, todayWib, addDays,
  sbFetchAll, sbRpc, sbErrorMessage, logHrAudit, findClosedPeriod, closedPeriodMessage,
  resolveCashCoa, findPayrollsCovering, payrollPeriodLabel,
} from './hr-common.js';

/**
 * HR — profil karyawan, cuti, lembur, kasbon.
 *
 * MODEL IZIN (lihat hr-common.js — pengecekan eksak, bukan hasPermission)
 *   - hr:employee_manage → kelola profil + lihat data sensitif (KTP, alamat,
 *                          rekening, gaji)
 *   - hr:view            → lihat modul HR tanpa data sensitif
 *   - pengelola cuti/lembur/kasbon/payroll → daftar nama karyawan (tanpa data
 *                          sensitif) untuk memilih karyawan di form
 *   - tanpa izin         → hanya data milik sendiri (self-service)
 *
 * PEMISAHAN TUGAS
 *   - Pengelola tidak bisa menyetujui cuti/lembur miliknya sendiri, mencairkan
 *     kasbon untuk dirinya sendiri, atau mengubah gaji/rekening/kuota profilnya
 *     sendiri. Admin ('all') dikecualikan — pemilik usaha.
 *   - Semua perubahan yang menggerakkan uang atau kuota tercatat di hr_audit_log.
 */

const EMPLOYMENT_STATUSES = ['permanent', 'contract', 'freelance', 'intern'];
const LEAVE_TYPES = ['annual', 'sick', 'permission', 'unpaid'];
const MAX_LEAVE_SPAN_DAYS = 90;
const MAX_OVERTIME_AHEAD_DAYS = 31;
const PAY_BASES = ['salary', 'piece'];
const MAX_PIECE_QTY = 1000000;
const MAX_PIECE_TARIF = 1000000000;
/** Batas satu catatan borongan — angka di atas ini hampir pasti salah ketik */
const MAX_PIECE_TOTAL = 1000000000;
const PIECE_WORK_SELECT = '*,employee_profiles!employee_id(id,nama,nik,user_id,pay_basis,pay_cycle),orders(nomor_order),payrolls(id,status,pay_cycle,period_start,period_end)';

/** Volume: angka > 0, maksimal dua desimal */
function parsePieceQty(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_PIECE_QTY) return null;
  return Math.round(n * 100) / 100 === n ? n : null;
}

/** Kolom sensitif yang hanya dilihat pengelola data karyawan (dan pemiliknya) */
const SENSITIVE_FIELDS = ['ktp_no', 'address', 'emergency_contact', 'bank_name', 'bank_account', 'basic_salary', 'allowance', 'exit_reason'];
/**
 * Kolom yang tidak boleh diubah pengelola pada profilnya sendiri. Masa kerja
 * ikut dikunci karena menentukan proporsi gaji di periode masuk/keluar.
 */
const SELF_LOCKED_FIELDS = [
  'basic_salary', 'allowance', 'bank_name', 'bank_account', 'leave_quota', 'pay_cycle', 'pay_basis',
  'employment_status', 'join_date', 'contract_end_date', 'exit_date', 'user_id',
];

const DIRECTORY_SELECT = 'id,user_id,nama,nik,employment_status,join_date,contract_end_date,exit_date,pay_cycle,pay_basis,leave_quota,created_at,app_users!user_id(id,nama,role)';
const EMPLOYEE_CORE = 'id,user_id,nama,join_date,exit_date,pay_cycle,pay_basis,leave_quota';

function daysInclusive(from, to) {
  return Math.round((new Date(`${to}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 86400000) + 1;
}

function normalizeEmp(e, { sensitive = true } = {}) {
  const out = { ...e, nama: e.nama || e.app_users?.nama || e.nik || 'Karyawan' };
  if (!sensitive) for (const f of SENSITIVE_FIELDS) delete out[f];
  return out;
}

async function readJson(request) {
  try { return { body: await request.json() }; } catch { return { error: true }; }
}

/**
 * Validasi & normalisasi field profil. `partial` = PUT (hanya field yang dikirim).
 * @returns {{patch?: object, error?: string}}
 */
function buildEmployeePatch(body, { partial }) {
  const patch = {};
  const has = (k) => body[k] !== undefined;

  if (!partial || has('nama')) {
    const nama = cleanText(body.nama, 120);
    if (!nama && !partial && !body.user_id) return { error: 'Nama karyawan atau akun user wajib diisi' };
    if (partial && !nama) return { error: 'Nama karyawan tidak boleh kosong' };
    if (nama) patch.nama = nama;
  }
  if (has('nik')) patch.nik = cleanText(body.nik, 40);
  for (const f of ['ktp_no', 'address', 'emergency_contact', 'bank_name', 'bank_account', 'exit_reason']) {
    if (has(f)) patch[f] = cleanText(body[f], f === 'address' ? 300 : 120);
  }
  if (patch.ktp_no) patch.ktp_no = patch.ktp_no.replace(/[\s.-]+/g, '');
  if (has('employment_status') || !partial) {
    const s = body.employment_status || 'contract';
    if (!EMPLOYMENT_STATUSES.includes(s)) return { error: 'Status kerja tidak valid' };
    patch.employment_status = s;
  }
  for (const f of ['join_date', 'contract_end_date', 'exit_date']) {
    if (!has(f)) continue;
    const v = String(body[f] ?? '').trim();
    if (v && !isIsoDate(v)) return { error: `Tanggal ${f} tidak valid` };
    patch[f] = v || null;
  }
  if (has('leave_quota') || !partial) {
    const q = body.leave_quota === undefined || body.leave_quota === '' ? 12 : Number(body.leave_quota);
    if (!Number.isInteger(q) || q < 0 || q > 365) return { error: 'Kuota cuti harus bilangan bulat 0–365' };
    patch.leave_quota = q;
  }
  for (const f of ['basic_salary', 'allowance']) {
    if (!has(f) && partial) continue;
    const v = body[f] === undefined || body[f] === '' || body[f] === null ? 0 : toAmount(body[f]);
    if (v === null) return { error: `${f === 'basic_salary' ? 'Gaji pokok' : 'Tunjangan'} harus angka ≥ 0` };
    patch[f] = Math.round(v);
  }
  if (has('pay_cycle') || !partial) {
    const c = body.pay_cycle || 'monthly';
    if (!['monthly', 'weekly'].includes(c)) return { error: 'pay_cycle harus "monthly" atau "weekly"' };
    patch.pay_cycle = c;
  }
  if (has('pay_basis') || !partial) {
    const b = body.pay_basis || 'salary';
    if (!PAY_BASES.includes(b)) return { error: 'Dasar upah harus "salary" (gaji) atau "piece" (borongan)' };
    patch.pay_basis = b;
  }
  if (has('user_id')) {
    if (body.user_id && !isUuid(body.user_id)) return { error: 'ID akun tidak valid' };
    patch.user_id = body.user_id || null;
  }
  return { patch };
}

/** Dicek hanya bila KTP ikut diubah — data lama yang belum rapi tidak memblokir edit lain */
function checkKtp(patch) {
  return patch.ktp_no && !/^\d{16}$/.test(patch.ktp_no) ? 'No. KTP harus 16 digit angka' : null;
}

function checkEmployeeDates(merged) {
  if (merged.exit_date && merged.join_date && merged.exit_date < merged.join_date) return 'Tanggal keluar tidak boleh sebelum tanggal masuk';
  if (merged.contract_end_date && merged.join_date && merged.contract_end_date < merged.join_date) return 'Akhir kontrak tidak boleh sebelum tanggal masuk';
  return null;
}

export function createHrHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createHrHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  const deny = (origin, perm) => err(`Forbidden — butuh izin ${perm}`, 403, origin);

  async function getEmployee(env, id, select = EMPLOYEE_CORE) {
    if (!isUuid(id)) return null;
    const { data } = await sbFetch(env, `/employee_profiles?id=eq.${id}&select=${select}&limit=1`);
    return asArray(data)[0] || null;
  }

  async function ownProfile(env, selfId, select = EMPLOYEE_CORE) {
    if (!isUuid(selfId)) return null;
    const { data } = await sbFetch(env, `/employee_profiles?user_id=eq.${selfId}&select=${select}&limit=1`);
    return asArray(data)[0] || null;
  }

  /** Filter "milik sendiri" untuk tabel cuti/lembur/kasbon */
  async function selfScope(env, selfId) {
    if (!isUuid(selfId)) return null;
    const me = await ownProfile(env, selfId, 'id');
    return me ? `&or=(employee_id.eq.${me.id},user_id.eq.${selfId})` : `&user_id=eq.${selfId}`;
  }

  const isSelf = (employee, hr) => Boolean(employee?.user_id && employee.user_id === hr.selfId);

  /** Karyawan target pengajuan: pengelola boleh memilih, selain itu profil sendiri */
  async function resolveTarget(env, body, canManage, hr) {
    if (canManage && body.employee_id) {
      const e = await getEmployee(env, body.employee_id);
      return e ? { employee: e } : { error: 'Profil karyawan tidak ditemukan', status: 404 };
    }
    const me = await ownProfile(env, hr.selfId);
    return me ? { employee: me } : { error: 'Akun kamu belum terhubung ke profil karyawan. Hubungi HR.', status: 400 };
  }

  /** Tolak perubahan yang menyentuh payroll yang sudah dibayar; warning untuk yang final */
  async function payrollLock(env, { from, to, employeeId }) {
    const res = await findPayrollsCovering(sbFetch, env, { from, to, employeeId, statuses: ['paid', 'finalized'] });
    if (!res.ok) return { error: 'Gagal memeriksa periode payroll', status: 500 };
    const paid = res.rows.find(p => p.status === 'paid');
    if (paid) return { error: `Tanggal ini masuk payroll ${payrollPeriodLabel(paid)} yang sudah dibayar`, status: 409 };
    return {
      warnings: res.rows.filter(p => p.status === 'finalized')
        .map(p => `Payroll ${payrollPeriodLabel(p)} sudah difinalisasi — finalisasi ulang supaya perubahan ini ikut terhitung.`),
    };
  }

  /**
   * Hari kerja dalam rentang. Gagal membaca kalender/parameter → `error`:
   * angka ini dipakai memotong kuota cuti dan membatasi jam lembur, jadi
   * libur yang tidak terbaca tidak boleh diam-diam dihitung hari kerja.
   */
  async function workdaysBetween(env, from, to) {
    const [settings, cal] = await Promise.all([
      getPayrollSettings(sbFetch, env),
      sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=gte.${from}&calendar_date=lte.${to}&select=calendar_date,day_type&order=calendar_date.asc`),
    ]);
    if (!cal.ok || settings.fallback) return { error: 'Gagal membaca kalender kerja / parameter payroll — coba lagi' };
    return { count: workDates(from, to, settings, cal.data).length, settings, calendar: cal.data };
  }

  async function handleHr(request, env, origin, subPath, user) {
    const method = request.method;
    const hr = hrCaps(user);
    const actor = isUuid(hr.selfId) ? hr.selfId : null;
    const parts = String(subPath || '').replace(/\/+$/, '').split('/');
    const resource = parts[0];
    const id = parts[1] || null;
    const action = parts[2] || null;

    // ── EMPLOYEES ────────────────────────────────────────────────────────────
    if (resource === 'employees') {
      // Daftar akun login untuk ditautkan ke profil (GET /users khusus admin).
      if (id === 'accounts' && method === 'GET') {
        if (!hr.employeeManage) return deny(origin, 'hr:employee_manage');
        const { ok: o, data } = await sbFetch(env, '/app_users?select=id,nama,role,active&order=nama.asc');
        if (!o) return err('Gagal memuat akun', 500, origin);
        return ok(asArray(data), origin);
      }

      if (method === 'GET' && id && action === 'history') {
        if (!hr.employeeManage) return deny(origin, 'hr:employee_manage');
        if (!isUuid(id)) return err('ID karyawan tidak valid', 400, origin);
        const res = await sbFetch(env, `/hr_audit_log?employee_id=eq.${id}&select=id,entity,action,before,after,note,created_at,actor_id,app_users!actor_id(nama)&order=created_at.desc&limit=100`);
        if (!res.ok) return err('Gagal memuat riwayat', 500, origin);
        return ok(asArray(res.data), origin);
      }

      if (method === 'GET') {
        if (id && !isUuid(id)) return err('ID karyawan tidak valid', 400, origin);
        if (hr.sensitive) {
          const res = id
            ? await sbFetch(env, `/employee_profiles?id=eq.${id}&select=*,app_users!user_id(id,nama,role)&limit=1`)
            : await sbFetchAll(sbFetch, env, '/employee_profiles?select=*,app_users!user_id(id,nama,role)&order=created_at.desc,id.asc');
          if (!res.ok) return err('Gagal memuat karyawan', 500, origin);
          const list = asArray(res.data).map(e => normalizeEmp(e));
          return ok(id ? list[0] || null : list, origin);
        }
        if (hr.directory) {
          const res = id
            ? await sbFetch(env, `/employee_profiles?id=eq.${id}&select=${DIRECTORY_SELECT}&limit=1`)
            : await sbFetchAll(sbFetch, env, `/employee_profiles?select=${DIRECTORY_SELECT}&order=created_at.desc,id.asc`);
          if (!res.ok) return err('Gagal memuat karyawan', 500, origin);
          const list = asArray(res.data).map(e => normalizeEmp(e, { sensitive: false }));
          return ok(id ? list[0] || null : list, origin);
        }
        // Self-service: profil sendiri, lengkap (data milik sendiri).
        if (!actor) return deny(origin, 'hr:view');
        const { ok: o, data } = await sbFetch(env, `/employee_profiles?user_id=eq.${actor}&select=*,app_users!user_id(id,nama,role)`);
        if (!o) return err('Gagal memuat profil', 500, origin);
        const list = asArray(data).map(e => normalizeEmp(e));
        if (id) return ok(list.find(e => e.id === id) || null, origin);
        return ok(list, origin);
      }

      if (method === 'POST' && !id) {
        if (!hr.employeeManage) return deny(origin, 'hr:employee_manage');
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        const { patch, error } = buildEmployeePatch(body, { partial: false });
        if (error) return err(error, 400, origin);
        if (!patch.nama && patch.user_id) {
          const { data: ud } = await sbFetch(env, `/app_users?id=eq.${patch.user_id}&select=nama&limit=1`);
          patch.nama = asArray(ud)[0]?.nama || 'Karyawan';
        }
        const dateErr = checkEmployeeDates(patch) || checkKtp(patch);
        if (dateErr) return err(dateErr, 400, origin);
        if (patch.user_id && patch.user_id === actor && !hr.admin) return err('Profil untuk akun sendiri harus dibuat pengelola lain', 403, origin);

        const res = await sbFetch(env, '/employee_profiles', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          const msg = res.status === 409 ? 'NIK atau akun user sudah dipakai profil lain' : sbErrorMessage(res, 'Gagal buat profil karyawan');
          return err(msg, res.status === 409 ? 409 : 400, origin);
        }
        const created = asArray(res.data)[0];
        await logHrAudit(sbFetch, env, { entity: 'employee', entityId: created?.id, employeeId: created?.id, action: 'create', actorId: actor, after: patch });
        return respond(normalizeEmp(created), 201, origin);
      }

      if (method === 'PUT' && id && !action) {
        if (!hr.employeeManage) return deny(origin, 'hr:employee_manage');
        if (!isUuid(id)) return err('ID karyawan tidak valid', 400, origin);
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        const { data: curRows } = await sbFetch(env, `/employee_profiles?id=eq.${id}&select=*&limit=1`);
        const current = asArray(curRows)[0];
        if (!current) return err('Profil karyawan tidak ditemukan', 404, origin);

        const { patch, error } = buildEmployeePatch(body, { partial: true });
        if (error) return err(error, 400, origin);
        // Hanya field yang benar-benar berubah yang dicatat & ditulis. KTP lama
        // yang tersimpan dengan spasi/titik tidak dianggap berubah.
        const same = (k, v) => {
          const cur = k === 'ktp_no' ? String(current[k] ?? '').replace(/[\s.-]+/g, '') : String(current[k] ?? '');
          return String(v ?? '') === cur;
        };
        for (const k of Object.keys(patch)) {
          if (same(k, patch[k])) delete patch[k];
        }
        if (!Object.keys(patch).length) return ok(normalizeEmp(current), origin);

        if (isSelf(current, hr) && !hr.admin) {
          const locked = Object.keys(patch).filter(k => SELF_LOCKED_FIELDS.includes(k));
          if (locked.length) return err('Gaji, rekening, kuota, dan status kerja milik sendiri harus diubah pengelola lain', 403, origin);
        }
        if (patch.user_id && patch.user_id === actor && !hr.admin) return err('Menautkan akun sendiri harus dilakukan pengelola lain', 403, origin);
        const dateErr = checkEmployeeDates({ ...current, ...patch }) || checkKtp(patch);
        if (dateErr) return err(dateErr, 400, origin);

        // Kuota lewat RPC supaya tercatat sebagai mutasi kuota (bukan tertimpa).
        const quotaDelta = patch.leave_quota !== undefined ? patch.leave_quota - (Number(current.leave_quota) || 0) : 0;
        delete patch.leave_quota;

        const before = {};
        for (const k of Object.keys(patch)) before[k] = current[k] ?? null;
        let updated = current;
        if (Object.keys(patch).length) {
          const res = await sbFetch(env, `/employee_profiles?id=eq.${id}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
          });
          if (!res.ok) {
            const msg = res.status === 409 ? 'NIK atau akun user sudah dipakai profil lain' : sbErrorMessage(res, 'Gagal update profil karyawan');
            return err(msg, res.status === 409 ? 409 : 400, origin);
          }
          updated = asArray(res.data)[0] || current;
          await logHrAudit(sbFetch, env, { entity: 'employee', entityId: id, employeeId: id, action: 'update', actorId: actor, before, after: patch });
        }
        if (quotaDelta) {
          try {
            const q = await sbRpc(sbFetch, env, 'hr_leave_quota_adjust', {
              p_employee_id: id, p_delta: quotaDelta, p_reason: 'manual_edit', p_ref_type: 'employee', p_ref_id: id, p_actor: actor, p_allow_negative: false,
            });
            updated = { ...updated, leave_quota: Number(q) };
          } catch (e) {
            return err(`Profil tersimpan, tetapi kuota cuti gagal diubah: ${e.message}`, 422, origin);
          }
        }
        return ok(normalizeEmp(updated), origin);
      }
      return err('Endpoint karyawan tidak ditemukan', 404, origin);
    }

    // ── LEAVES ───────────────────────────────────────────────────────────────
    if (resource === 'leaves') {
      const canManage = hr.leaveManage;
      const select = '*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik,user_id)';

      if (method === 'GET') {
        let scope = '';
        if (!canManage && !hr.view) {
          scope = await selfScope(env, hr.selfId);
          if (scope === null) return deny(origin, 'hr:view');
        }
        if (id && !isUuid(id)) return err('ID cuti tidak valid', 400, origin);
        const res = id
          ? await sbFetch(env, `/leave_requests?id=eq.${id}${scope}&select=${select}&limit=1`)
          : await sbFetchAll(sbFetch, env, `/leave_requests?select=${select}${scope}&order=created_at.desc,id.asc`, { maxRows: 2000 });
        if (!res.ok) return err('Gagal memuat cuti', 500, origin);
        return ok(id ? asArray(res.data)[0] || null : asArray(res.data), origin);
      }

      if (method === 'POST' && !id) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        const { leave_type: leaveType, start_date: start, end_date: end } = body;
        if (!LEAVE_TYPES.includes(leaveType)) return err('Jenis cuti tidak valid', 400, origin);
        if (!isIsoDate(start) || !isIsoDate(end)) return err('Tanggal cuti wajib diisi (YYYY-MM-DD)', 400, origin);
        if (end < start) return err('Tanggal selesai tidak boleh sebelum tanggal mulai', 400, origin);
        if (daysInclusive(start, end) > MAX_LEAVE_SPAN_DAYS) return err(`Satu pengajuan maksimal ${MAX_LEAVE_SPAN_DAYS} hari kalender`, 400, origin);

        const target = await resolveTarget(env, body, canManage, hr);
        if (target.error) return err(target.error, target.status, origin);
        const employee = target.employee;
        if (!employmentRange(employee, start, end)) return err('Tanggal cuti di luar masa kerja karyawan ini', 400, origin);

        // Durasi = hari kerja (tanpa Minggu/libur), dihitung server. Dulu angka
        // dari klien (hari kalender) dipakai langsung untuk memotong kuota.
        const wd = await workdaysBetween(env, start, end);
        if (wd.error) return err(wd.error, 500, origin);
        const { count } = wd;
        if (count <= 0) return err('Rentang tanggal ini tidak mengandung hari kerja', 400, origin);

        const overlap = await sbFetch(env, `/leave_requests?employee_id=eq.${employee.id}&status=in.(pending,approved)&start_date=lte.${end}&end_date=gte.${start}&select=id&limit=1`);
        if (!overlap.ok) return err('Gagal memeriksa pengajuan lain', 500, origin);
        if (asArray(overlap.data).length) return err('Sudah ada pengajuan cuti lain di tanggal yang sama', 409, origin);

        const attachment = cleanText(body.attachment_url, 500);
        if (attachment && !/^https:\/\//i.test(attachment)) return err('Lampiran harus berupa URL https', 400, origin);

        const res = await sbFetch(env, '/leave_requests', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            leave_type: leaveType,
            start_date: start,
            end_date: end,
            duration_days: count,
            reason: cleanText(body.reason, 500),
            attachment_url: attachment,
            status: 'pending',
          }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal ajukan cuti'), 400, origin);
        return respond(asArray(res.data)[0], 201, origin);
      }

      if (method === 'PUT' && id) {
        if (!canManage) return deny(origin, 'hr:leave_manage');
        if (!isUuid(id)) return err('ID cuti tidak valid', 400, origin);
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);

        const { data: curRows } = await sbFetch(
          env,
          `/leave_requests?id=eq.${id}&select=id,user_id,employee_id,leave_type,start_date,end_date,duration_days,status,quota_deducted,employee_profiles!employee_id(id,user_id,nama)&limit=1`,
        );
        const cur = asArray(curRows)[0];
        if (!cur) return err('Pengajuan cuti tidak ditemukan', 404, origin);

        const next = body.status;
        if (!['approved', 'rejected'].includes(next)) return err('Status cuti harus approved atau rejected', 400, origin);
        const allowed = (cur.status === 'pending') || (cur.status === 'approved' && next === 'rejected');
        if (!allowed) return err(`Cuti berstatus ${cur.status} tidak bisa diubah menjadi ${next}`, 409, origin);

        const employee = cur.employee_profiles || (cur.employee_id ? await getEmployee(env, cur.employee_id) : await ownProfile(env, cur.user_id));
        if (isSelf(employee || { user_id: cur.user_id }, hr) && !hr.admin) return err('Pengajuan milik sendiri harus diputuskan pengelola lain', 403, origin);

        const lock = await payrollLock(env, { from: cur.start_date, to: cur.end_date, employeeId: employee?.id || cur.employee_id });
        if (lock.error) return err(lock.error, lock.status, origin);
        const warnings = [...lock.warnings];

        // Cuti tahunan lama yang hanya punya user_id: kalau profilnya tidak
        // terbaca, menyetujuinya berarti cuti tanpa potong kuota.
        const quotaTarget = employee?.id || cur.employee_id;
        if (next === 'approved' && cur.leave_type === 'annual' && !cur.quota_deducted && Number(cur.duration_days) > 0 && !quotaTarget) {
          return err('Pengajuan ini belum tertaut ke profil karyawan — kuota cutinya tidak bisa dipotong. Muat ulang atau tautkan akun ke profil dulu.', 409, origin);
        }

        // Klaim status dulu (bersyarat) supaya dua approver paralel tidak
        // memotong kuota dua kali.
        const nowIso = new Date().toISOString();
        const claim = await sbFetch(env, `/leave_requests?id=eq.${id}&status=eq.${cur.status}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            status: next,
            rejection_note: next === 'rejected' ? cleanText(body.rejection_note, 500) : null,
            approved_by: actor,
            updated_at: nowIso,
          }),
        });
        if (!claim.ok || !asArray(claim.data).length) return err('Pengajuan ini baru saja diputuskan orang lain — muat ulang', 409, origin);
        let row = asArray(claim.data)[0];

        const days = Number(cur.duration_days) || 0;
        const employeeId = employee?.id || cur.employee_id;
        if (cur.leave_type === 'annual' && days > 0 && employeeId) {
          if (next === 'approved' && !cur.quota_deducted) {
            try {
              await sbRpc(sbFetch, env, 'hr_leave_quota_adjust', {
                p_employee_id: employeeId, p_delta: -days, p_reason: 'leave_approved', p_ref_type: 'leave', p_ref_id: id, p_actor: actor, p_allow_negative: false,
              });
            } catch (e) {
              // Kuota tidak cukup → kembalikan status ke pending.
              await sbFetch(env, `/leave_requests?id=eq.${id}`, {
                method: 'PATCH', headers: { Prefer: 'return=minimal' },
                body: JSON.stringify({ status: 'pending', approved_by: null, updated_at: new Date().toISOString() }),
              });
              return err(`${e.message}. Ubah pengajuan menjadi cuti di luar tanggungan atau kurangi durasinya.`, 422, origin);
            }
            const upd = await sbFetch(env, `/leave_requests?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ quota_deducted: true }) });
            if (upd.ok) row = asArray(upd.data)[0] || row;
            // Tanpa penanda ini, pembatalan nanti tidak mengembalikan kuotanya.
            else warnings.push(`Kuota sudah dipotong ${days} hari tetapi penandanya gagal disimpan — kalau cuti ini dibatalkan, kembalikan kuotanya manual di profil karyawan.`);
          }
          if (next === 'rejected' && cur.quota_deducted) {
            try {
              await sbRpc(sbFetch, env, 'hr_leave_quota_adjust', {
                p_employee_id: employeeId, p_delta: days, p_reason: 'leave_revoked', p_ref_type: 'leave', p_ref_id: id, p_actor: actor, p_allow_negative: false,
              });
              const upd = await sbFetch(env, `/leave_requests?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ quota_deducted: false }) });
              if (upd.ok) row = asArray(upd.data)[0] || row;
              else warnings.push('Kuota sudah dikembalikan tetapi penanda potongannya gagal diperbarui.');
            } catch (e) {
              warnings.push(`Kuota cuti gagal dikembalikan: ${e.message}`);
            }
          }
        }

        await logHrAudit(sbFetch, env, {
          entity: 'leave', entityId: id, employeeId, action: next === 'approved' ? 'approve' : (cur.status === 'approved' ? 'revoke' : 'reject'),
          actorId: actor, before: { status: cur.status }, after: { status: next, days, leave_type: cur.leave_type },
        });
        return ok({ ...row, warnings }, origin);
      }
      return err('Endpoint cuti tidak ditemukan', 404, origin);
    }

    // ── OVERTIME (SPKL) ──────────────────────────────────────────────────────
    if (resource === 'overtime') {
      const canManage = hr.overtimeManage;
      const select = '*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik,user_id),orders(nomor_order)';

      if (method === 'GET') {
        let scope = '';
        if (!canManage && !hr.view) {
          scope = await selfScope(env, hr.selfId);
          if (scope === null) return deny(origin, 'hr:view');
        }
        const res = await sbFetchAll(sbFetch, env, `/overtime_requests?select=${select}${scope}&order=created_at.desc,id.asc`, { maxRows: 2000 });
        if (!res.ok) return err('Gagal memuat lembur', 500, origin);
        return ok(res.data, origin);
      }

      if (method === 'POST' && !id) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        const date = body.date;
        const hours = Number(body.duration_hours);
        if (!isIsoDate(date)) return err('Tanggal lembur wajib diisi (YYYY-MM-DD)', 400, origin);
        if (date > addDays(todayWib(), MAX_OVERTIME_AHEAD_DAYS)) return err(`SPKL paling jauh ${MAX_OVERTIME_AHEAD_DAYS} hari ke depan`, 400, origin);
        if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return err('Durasi lembur harus lebih dari 0 dan maksimal 24 jam', 400, origin);
        if (Math.round(hours * 10) / 10 !== hours) return err('Durasi lembur maksimal satu angka desimal', 400, origin);
        if (body.order_id && !isUuid(body.order_id)) return err('Order tidak valid', 400, origin);

        const target = await resolveTarget(env, body, canManage, hr);
        if (target.error) return err(target.error, target.status, origin);
        const employee = target.employee;
        if (!employmentRange(employee, date, date)) return err('Tanggal lembur di luar masa kerja karyawan ini', 400, origin);

        // Batas jam lembur per HARI KERJA (PP 35/2021: 4 jam/hari; lembur di
        // hari istirahat/libur resmi tidak termasuk). 0 = tanpa batas.
        const wd = await workdaysBetween(env, date, date);
        if (wd.error) return err(wd.error, 500, origin);
        const { count, settings } = wd;
        const limit = Number(settings.overtimeMaxHoursPerDay) || 0;
        if (limit > 0 && count > 0) {
          const same = await sbFetch(env, `/overtime_requests?employee_id=eq.${employee.id}&date=eq.${date}&status=in.(pending,approved)&select=duration_hours`);
          // Gagal membaca SPKL lain ≠ belum ada SPKL: batasnya jadi tidak berlaku.
          if (!same.ok) return err('Gagal memeriksa SPKL lain di tanggal ini — coba lagi', 500, origin);
          const used = asArray(same.data).reduce((s, r) => s + (Number(r.duration_hours) || 0), 0);
          if (used + hours > limit) return err(`Maksimal ${limit} jam lembur per hari kerja — sudah diajukan ${used} jam untuk tanggal ini`, 400, origin);
        }

        const res = await sbFetch(env, '/overtime_requests', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            order_id: body.order_id || null,
            date,
            duration_hours: hours,
            reason: cleanText(body.reason, 500),
            status: 'pending',
          }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal ajukan SPKL lembur'), 400, origin);
        return respond(asArray(res.data)[0], 201, origin);
      }

      if (method === 'PUT' && id) {
        if (!canManage) return deny(origin, 'hr:overtime_manage');
        if (!isUuid(id)) return err('ID SPKL tidak valid', 400, origin);
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        const next = body.status;
        // Dulu status null lolos validasi lalu tertulis NULL — SPKL hilang dari
        // antrean maupun payroll.
        if (!['approved', 'rejected'].includes(next)) return err('Status lembur harus approved atau rejected', 400, origin);

        const { data: curRows } = await sbFetch(env, `/overtime_requests?id=eq.${id}&select=id,user_id,employee_id,date,duration_hours,status,employee_profiles!employee_id(id,user_id,nama)&limit=1`);
        const cur = asArray(curRows)[0];
        if (!cur) return err('SPKL tidak ditemukan', 404, origin);
        const allowed = (cur.status === 'pending') || (cur.status === 'approved' && next === 'rejected');
        if (!allowed) return err(`SPKL berstatus ${cur.status} tidak bisa diubah menjadi ${next}`, 409, origin);
        const employee = cur.employee_profiles || null;
        if (isSelf(employee || { user_id: cur.user_id }, hr) && !hr.admin) return err('SPKL milik sendiri harus diputuskan pengelola lain', 403, origin);

        const lock = await payrollLock(env, { from: cur.date, to: cur.date, employeeId: employee?.id || cur.employee_id });
        if (lock.error) return err(lock.error, lock.status, origin);

        const claim = await sbFetch(env, `/overtime_requests?id=eq.${id}&status=eq.${cur.status}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            status: next,
            rejection_note: next === 'rejected' ? cleanText(body.rejection_note, 500) : null,
            approved_by: actor,
            updated_at: new Date().toISOString(),
          }),
        });
        if (!claim.ok || !asArray(claim.data).length) return err('SPKL ini baru saja diputuskan orang lain — muat ulang', 409, origin);
        await logHrAudit(sbFetch, env, {
          entity: 'overtime', entityId: id, employeeId: employee?.id || cur.employee_id,
          action: next === 'approved' ? 'approve' : (cur.status === 'approved' ? 'revoke' : 'reject'), actorId: actor,
          before: { status: cur.status }, after: { status: next, hours: cur.duration_hours, date: cur.date },
        });
        return ok({ ...asArray(claim.data)[0], warnings: lock.warnings }, origin);
      }
      return err('Endpoint lembur tidak ditemukan', 404, origin);
    }

    // ── BORONGAN: KATALOG TARIF ──────────────────────────────────────────────
    if (resource === 'piece-rates') {
      if (method === 'GET' && !id) {
        // Semua user login boleh membaca tarif aktif (dipakai form lapor
        // pekerjaan sendiri). Pengelola melihat juga yang nonaktif.
        if (!actor) return err('Unauthorized', 401, origin);
        const filter = hr.pieceManage ? '' : '&active=eq.true';
        const res = await sbFetchAll(sbFetch, env, `/hr_piece_rates?select=id,nama,satuan,tarif,catatan,active,updated_at${filter}&order=nama.asc,id.asc`, { maxRows: 2000 });
        if (!res.ok) return err('Gagal memuat tarif borongan', 500, origin);
        return ok(res.data, origin);
      }
      if (!hr.pieceManage) return deny(origin, 'hr:piece_manage');
      if (!['POST', 'PUT'].includes(method) || (method === 'POST' && id) || (method === 'PUT' && !id)) {
        return err('Endpoint tarif borongan tidak ditemukan', 404, origin);
      }
      if (id && !isUuid(id)) return err('ID tarif tidak valid', 400, origin);
      const { body, error: bad } = await readJson(request);
      if (bad) return err('Body tidak valid', 400, origin);

      const patch = {};
      const has = (k) => body[k] !== undefined;
      if (method === 'POST' || has('nama')) {
        patch.nama = cleanText(body.nama, 120);
        if (!patch.nama) return err('Nama pekerjaan wajib diisi', 400, origin);
      }
      if (method === 'POST' || has('satuan')) {
        patch.satuan = cleanText(body.satuan, 30);
        if (!patch.satuan) return err('Satuan wajib diisi (mis. m², unit, titik)', 400, origin);
      }
      if (method === 'POST' || has('tarif')) {
        const t = toAmount(body.tarif);
        if (t === null || t > MAX_PIECE_TARIF) return err('Tarif harus angka ≥ 0', 400, origin);
        patch.tarif = Math.round(t);
      }
      if (has('catatan')) patch.catatan = cleanText(body.catatan, 300);
      if (has('active')) patch.active = body.active !== false;

      if (method === 'POST') {
        const res = await sbFetch(env, '/hr_piece_rates', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ ...patch, created_by: actor }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal menyimpan tarif'), 400, origin);
        const row = asArray(res.data)[0];
        await logHrAudit(sbFetch, env, { entity: 'piece_rate', entityId: row?.id, action: 'create', actorId: actor, after: patch });
        return respond(row, 201, origin);
      }

      const { data: curRows } = await sbFetch(env, `/hr_piece_rates?id=eq.${id}&select=*&limit=1`);
      const cur = asArray(curRows)[0];
      if (!cur) return err('Tarif tidak ditemukan', 404, origin);
      if (!Object.keys(patch).length) return ok(cur, origin);
      const res = await sbFetch(env, `/hr_piece_rates?id=eq.${id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
      });
      if (!res.ok) return err(sbErrorMessage(res, 'Gagal mengubah tarif'), 400, origin);
      // Mengubah tarif TIDAK mengubah pekerjaan yang sudah tercatat — tarifnya
      // disalin ke tiap catatan saat dibuat.
      await logHrAudit(sbFetch, env, {
        entity: 'piece_rate', entityId: id, action: 'update', actorId: actor,
        before: { nama: cur.nama, satuan: cur.satuan, tarif: cur.tarif, active: cur.active }, after: patch,
      });
      return ok(asArray(res.data)[0] || { ...cur, ...patch }, origin);
    }

    // ── BORONGAN: CATATAN PEKERJAAN ──────────────────────────────────────────
    if (resource === 'piece-works') {
      const canManage = hr.pieceManage;

      /** Payroll pemilik catatan: dibayar → kunci; final → warning */
      const pieceLock = async (work) => {
        if (!work.payroll_id) return { warnings: [] };
        const p = work.payrolls || null;
        if (!p) return { error: 'Gagal memeriksa payroll pekerjaan ini', status: 500 };
        if (p.status === 'paid') return { error: `Pekerjaan ini sudah dibayar di payroll ${payrollPeriodLabel(p)}`, status: 409 };
        return { warnings: [`Pekerjaan ini sudah masuk payroll ${payrollPeriodLabel(p)} yang difinalisasi — finalisasi ulang supaya perubahannya ikut terhitung.`] };
      };

      const loadWork = async (workId) => {
        const res = await sbFetch(env, `/hr_piece_works?id=eq.${workId}&select=${PIECE_WORK_SELECT}&limit=1`);
        if (!res.ok) return { error: 'Gagal memuat pekerjaan borongan', status: 500 };
        const work = asArray(res.data)[0];
        return work ? { work } : { error: 'Pekerjaan borongan tidak ditemukan', status: 404 };
      };

      /** Validasi field pekerjaan; `base` = nilai lama untuk PUT */
      const buildWork = async (body, base = {}) => {
        const out = {};
        let rate = null;
        if (body.rate_id !== undefined && body.rate_id !== null && body.rate_id !== '') {
          if (!isUuid(body.rate_id)) return { error: 'Tarif tidak valid' };
          const { ok: o, data } = await sbFetch(env, `/hr_piece_rates?id=eq.${body.rate_id}&select=id,nama,satuan,tarif,active&limit=1`);
          if (!o) return { error: 'Gagal membaca tarif borongan', status: 500 };
          rate = asArray(data)[0];
          if (!rate) return { error: 'Tarif borongan tidak ditemukan' };
          if (!rate.active && rate.id !== base.rate_id) return { error: 'Tarif ini sudah nonaktif' };
          out.rate_id = rate.id;
        } else if (body.rate_id === null || body.rate_id === '') {
          out.rate_id = null;
        }

        const pick = (k, fallback) => (body[k] !== undefined ? body[k] : fallback);
        out.pekerjaan = cleanText(pick('pekerjaan', base.pekerjaan ?? rate?.nama), 160);
        if (!out.pekerjaan) return { error: 'Nama pekerjaan wajib diisi' };
        out.satuan = cleanText(pick('satuan', base.satuan ?? rate?.satuan), 30);
        if (!out.satuan) return { error: 'Satuan wajib diisi (mis. m², unit, titik)' };
        out.qty = parsePieceQty(pick('qty', base.qty));
        if (out.qty === null) return { error: 'Volume harus lebih dari 0 (maksimal dua desimal)' };
        // Tarif dari katalog kecuali diisi lain — angka disalin ke catatan supaya
        // mengubah katalog tidak mengubah pekerjaan yang sudah tercatat.
        const rawTarif = pick('tarif', base.tarif ?? rate?.tarif);
        const tarif = toAmount(rawTarif);
        if (tarif === null || tarif > MAX_PIECE_TARIF) return { error: 'Tarif harus angka ≥ 0' };
        out.tarif = Math.round(tarif);
        out.total = Math.round(out.qty * out.tarif);
        if (out.total > MAX_PIECE_TOTAL) return { error: 'Total pekerjaan terlalu besar — periksa volume dan tarif' };

        const date = pick('work_date', base.work_date);
        if (!isIsoDate(date)) return { error: 'Tanggal pekerjaan wajib diisi (YYYY-MM-DD)' };
        if (date > todayWib()) return { error: 'Tanggal pekerjaan tidak boleh di masa depan' };
        out.work_date = date;

        const orderId = pick('order_id', base.order_id ?? null);
        if (orderId && !isUuid(orderId)) return { error: 'Order tidak valid' };
        out.order_id = orderId || null;
        if (body.notes !== undefined || base.notes === undefined) out.notes = cleanText(pick('notes', base.notes), 500);
        return { out };
      };

      if (method === 'GET') {
        let scope = '';
        if (!canManage && !hr.view) {
          scope = await selfScope(env, hr.selfId);
          if (scope === null) return deny(origin, 'hr:view');
        }
        if (id) {
          if (!isUuid(id)) return err('ID pekerjaan tidak valid', 400, origin);
          const res = await sbFetch(env, `/hr_piece_works?id=eq.${id}${scope}&select=${PIECE_WORK_SELECT}&limit=1`);
          if (!res.ok) return err('Gagal memuat pekerjaan borongan', 500, origin);
          return ok(asArray(res.data)[0] || null, origin);
        }
        const res = await sbFetchAll(sbFetch, env, `/hr_piece_works?select=${PIECE_WORK_SELECT}${scope}&order=work_date.desc,created_at.desc,id.asc`, { maxRows: 5000 });
        if (!res.ok) return err('Gagal memuat pekerjaan borongan', 500, origin);
        return ok(res.data, origin);
      }

      if (method === 'POST' && !id) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        // Pengelola mencatat untuk siapa pun; karyawan melaporkan pekerjaannya sendiri.
        const target = await resolveTarget(env, body, canManage, hr);
        if (target.error) return err(target.error, target.status, origin);
        const employee = target.employee;
        const built = await buildWork(body);
        if (built.error) return err(built.error, built.status || 400, origin);
        if (!employmentRange(employee, built.out.work_date, built.out.work_date)) {
          return err('Tanggal pekerjaan di luar masa kerja karyawan ini', 400, origin);
        }
        const res = await sbFetch(env, '/hr_piece_works', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            ...built.out,
            employee_id: employee.id,
            user_id: employee.user_id || null,
            status: 'pending',
            created_by: actor,
          }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal mencatat pekerjaan borongan'), 400, origin);
        const row = asArray(res.data)[0];
        await logHrAudit(sbFetch, env, {
          entity: 'piece_work', entityId: row?.id, employeeId: employee.id, action: 'create', actorId: actor,
          after: { work_date: built.out.work_date, pekerjaan: built.out.pekerjaan, qty: built.out.qty, tarif: built.out.tarif, total: built.out.total },
        });
        const warnings = [];
        if (employee.pay_basis !== 'piece' && employee.pay_basis !== undefined) {
          warnings.push('Karyawan ini bergaji pokok — borongan ditambahkan ke gajinya di payroll.');
        }
        return respond({ ...row, warnings }, 201, origin);
      }

      if (!id || !isUuid(id)) return err('ID pekerjaan tidak valid', 400, origin);
      const loaded = await loadWork(id);
      if (loaded.error) return err(loaded.error, loaded.status, origin);
      const work = loaded.work;
      const owner = work.employee_profiles || { user_id: work.user_id };
      const own = isSelf(owner, hr) || (!owner.user_id && work.user_id && work.user_id === hr.selfId);
      const isCreator = Boolean(actor && work.created_by === actor);

      if (method === 'PUT') {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);

        // ── Keputusan: setujui / tolak / cabut persetujuan ──
        if (body.status !== undefined) {
          if (!canManage) return deny(origin, 'hr:piece_manage');
          const next = body.status;
          if (!['approved', 'rejected'].includes(next)) return err('Status harus approved atau rejected', 400, origin);
          const allowed = work.status === 'pending' || (work.status === 'approved' && next === 'rejected');
          if (!allowed) return err(`Pekerjaan berstatus ${work.status} tidak bisa diubah menjadi ${next}`, 409, origin);
          if (own && !hr.admin) return err('Pekerjaan borongan milik sendiri harus diputuskan pengelola lain', 403, origin);
          const lock = await pieceLock(work);
          if (lock.error) return err(lock.error, lock.status, origin);
          const nowIso = new Date().toISOString();
          const claim = await sbFetch(env, `/hr_piece_works?id=eq.${id}&status=eq.${work.status}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({
              status: next,
              rejection_note: next === 'rejected' ? cleanText(body.rejection_note, 500) : null,
              approved_by: actor,
              approved_at: next === 'approved' ? nowIso : null,
              // Dicabut dari payroll final: lepas tandanya (CHECK DB mewajibkan
              // payroll_id hanya pada yang disetujui). Payroll itu perlu
              // difinalisasi ulang — warning dari pieceLock.
              ...(next === 'rejected' ? { payroll_id: null } : {}),
              updated_at: nowIso,
            }),
          });
          if (!claim.ok || !asArray(claim.data).length) return err('Pekerjaan ini baru saja diubah orang lain — muat ulang', 409, origin);
          await logHrAudit(sbFetch, env, {
            entity: 'piece_work', entityId: id, employeeId: work.employee_id,
            action: next === 'approved' ? 'approve' : (work.status === 'approved' ? 'revoke' : 'reject'), actorId: actor,
            before: { status: work.status, payroll_id: work.payroll_id || null },
            after: { status: next, total: work.total, note: next === 'rejected' ? cleanText(body.rejection_note, 500) : null },
          });
          return ok({ ...asArray(claim.data)[0], warnings: lock.warnings }, origin);
        }

        // ── Ubah isi: hanya yang masih menunggu ──
        if (work.status !== 'pending') return err('Hanya pekerjaan yang masih menunggu persetujuan yang bisa diubah', 409, origin);
        if (!canManage && !(own && isCreator)) return deny(origin, 'hr:piece_manage');
        const built = await buildWork(body, work);
        if (built.error) return err(built.error, built.status || 400, origin);
        const employee = await getEmployee(env, work.employee_id);
        if (!employee) return err('Profil karyawan tidak ditemukan', 404, origin);
        if (!employmentRange(employee, built.out.work_date, built.out.work_date)) {
          return err('Tanggal pekerjaan di luar masa kerja karyawan ini', 400, origin);
        }
        const res = await sbFetch(env, `/hr_piece_works?id=eq.${id}&status=eq.pending`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ ...built.out, updated_at: new Date().toISOString() }),
        });
        if (!res.ok || !asArray(res.data).length) return err('Pekerjaan ini baru saja diputuskan — muat ulang', 409, origin);
        await logHrAudit(sbFetch, env, {
          entity: 'piece_work', entityId: id, employeeId: work.employee_id, action: 'update', actorId: actor,
          before: { work_date: work.work_date, pekerjaan: work.pekerjaan, qty: work.qty, tarif: work.tarif, total: work.total },
          after: { work_date: built.out.work_date, pekerjaan: built.out.pekerjaan, qty: built.out.qty, tarif: built.out.tarif, total: built.out.total },
        });
        return ok(asArray(res.data)[0], origin);
      }

      if (method === 'DELETE') {
        if (work.status === 'approved') return err('Pekerjaan yang sudah disetujui harus dicabut dulu (Batalkan) sebelum dihapus', 409, origin);
        if (!canManage && !(own && isCreator && work.status === 'pending')) return deny(origin, 'hr:piece_manage');
        const res = await sbFetch(env, `/hr_piece_works?id=eq.${id}&status=in.(pending,rejected)&payroll_id=is.null`, {
          method: 'DELETE',
          headers: { Prefer: 'return=representation' },
        });
        if (!res.ok || !asArray(res.data).length) return err('Pekerjaan ini baru saja diubah — muat ulang', 409, origin);
        await logHrAudit(sbFetch, env, {
          entity: 'piece_work', entityId: id, employeeId: work.employee_id, action: 'delete', actorId: actor,
          before: { status: work.status, work_date: work.work_date, pekerjaan: work.pekerjaan, total: work.total },
        });
        return ok({ deleted: true }, origin);
      }
      return err('Endpoint borongan tidak ditemukan', 404, origin);
    }

    // ── LOANS (KASBON) ───────────────────────────────────────────────────────
    if (resource === 'loans') {
      const canManage = hr.loanManage;
      const select = '*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik,user_id)';

      if (method === 'GET' && !id) {
        let scope = '';
        if (!canManage && !hr.view) {
          scope = await selfScope(env, hr.selfId);
          if (scope === null) return deny(origin, 'hr:view');
        }
        const res = await sbFetchAll(sbFetch, env, `/employee_loans?select=${select}${scope}&order=created_at.desc,id.asc`, { maxRows: 2000 });
        if (!res.ok) return err('Gagal memuat kasbon', 500, origin);
        return ok(res.data, origin);
      }

      if (!canManage) return deny(origin, 'hr:loan_manage');

      // Pencairan kasbon menggerakkan kas — bukan self-service
      if (method === 'POST' && !id) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        const employee = await getEmployee(env, body.employee_id);
        if (!employee) return err('Pilih karyawan penerima kasbon', 400, origin);
        if (isSelf(employee, hr) && !hr.admin) return err('Kasbon untuk diri sendiri harus dicairkan pengelola lain', 403, origin);
        const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
        if (!isIsoDate(tanggal) || tanggal > todayWib()) return err('Tanggal pencairan tidak valid', 400, origin);
        if (!employmentRange(employee, tanggal, tanggal)) return err('Karyawan ini tidak aktif pada tanggal pencairan', 400, origin);

        const amount = toAmount(body.total_amount, { allowZero: false });
        if (amount === null) return err('Nominal kasbon harus lebih dari nol', 400, origin);
        const installment = body.monthly_deduction === undefined || body.monthly_deduction === '' ? amount : toAmount(body.monthly_deduction, { allowZero: false });
        if (installment === null) return err('Cicilan per bulan harus lebih dari nol', 400, origin);
        if (installment > amount) return err('Cicilan per bulan tidak boleh melebihi total kasbon', 400, origin);

        const closed = await findClosedPeriod(sbFetch, env, tanggal);
        if (closed) return err(closedPeriodMessage(closed, 'mencairkan kasbon'), 422, origin);
        let kasKode;
        try { kasKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }

        const res = await sbFetch(env, '/employee_loans', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            total_amount: Math.round(amount),
            monthly_deduction: Math.round(installment),
            remaining_amount: Math.round(amount),
            notes: cleanText(body.notes, 500),
            status: 'active',
          }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal membuat kasbon'), 400, origin);
        const loan = asArray(res.data)[0];

        // Kas keluar WAJIB terjurnal. Dulu kegagalan jurnal hanya warning, lalu
        // potong gaji berikutnya mengkredit 1-1500 yang tidak pernah didebit.
        let jeId;
        try {
          jeId = await createJournalEntry(sbFetch, env, {
            tanggal,
            memo: `Pencairan kasbon ${employee.nama || 'karyawan'}`,
            source_type: 'employee_loan',
            source_id: loan.id,
            created_by: actor,
            lines: [
              { coa_kode: '1-1500', debit: Math.round(amount), kredit: 0, keterangan: 'Piutang kasbon karyawan' },
              { coa_kode: kasKode, debit: 0, kredit: Math.round(amount), keterangan: 'Pencairan kasbon' },
            ],
          });
        } catch (e) {
          const del = await sbFetch(env, `/employee_loans?id=eq.${loan.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          if (!del.ok) {
            // Kasbon tanpa jurnal pencairan tidak boleh ikut dipotong payroll.
            await sbFetch(env, `/employee_loans?id=eq.${loan.id}`, {
              method: 'PATCH', headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({ status: 'cancelled', remaining_amount: 0, updated_at: new Date().toISOString() }),
            });
          }
          return err(`Jurnal pencairan kasbon gagal (${e.message}) — kasbon dibatalkan`, 500, origin);
        }
        const warnings = [];
        const link = await sbFetch(env, `/employee_loans?id=eq.${loan.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ je_id: jeId }) });
        if (!link.ok) warnings.push('Jurnal pencairan terbentuk tetapi belum tertaut ke kasbon');
        await logHrAudit(sbFetch, env, {
          entity: 'loan', entityId: loan.id, employeeId: employee.id, action: 'disburse', actorId: actor,
          after: { total_amount: Math.round(amount), monthly_deduction: Math.round(installment), tanggal, account_id: body.account_id, je_id: jeId },
        });
        return respond({ ...loan, je_id: jeId, warnings }, 201, origin);
      }

      if (!isUuid(id)) return err('ID kasbon tidak valid', 400, origin);
      const { data: loanRows } = await sbFetch(env, `/employee_loans?id=eq.${id}&select=*,employee_profiles!employee_id(id,user_id,nama)&limit=1`);
      const loan = asArray(loanRows)[0];
      if (!loan) return err('Kasbon tidak ditemukan', 404, origin);
      const loanEmployee = loan.employee_profiles || null;
      // Pemisahan tugas: mengubah cicilan, mencatat pelunasan, atau membatalkan
      // kasbon MILIK SENDIRI harus dilakukan pengelola lain. Pelunasan palsu
      // atas kasbon sendiri = kas tercatat masuk padahal tidak ada uangnya.
      if ((isSelf(loanEmployee, hr) || (!loanEmployee && loan.user_id && loan.user_id === hr.selfId)) && !hr.admin) {
        return err('Kasbon milik sendiri harus dikelola pengelola lain', 403, origin);
      }

      // Ubah cicilan / catatan
      if (method === 'PUT' && !action) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        if (loan.status !== 'active') return err('Hanya kasbon aktif yang bisa diubah', 409, origin);
        const patch = {};
        if (body.monthly_deduction !== undefined) {
          const v = toAmount(body.monthly_deduction, { allowZero: false });
          if (v === null) return err('Cicilan per bulan harus lebih dari nol', 400, origin);
          if (v > Number(loan.total_amount)) return err('Cicilan tidak boleh melebihi total kasbon', 400, origin);
          patch.monthly_deduction = Math.round(v);
        }
        if (body.notes !== undefined) patch.notes = cleanText(body.notes, 500);
        if (!Object.keys(patch).length) return err('Tidak ada perubahan', 400, origin);
        const res = await sbFetch(env, `/employee_loans?id=eq.${id}&status=eq.active`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
        });
        if (!res.ok || !asArray(res.data).length) return err('Gagal mengubah kasbon', 500, origin);
        await logHrAudit(sbFetch, env, {
          entity: 'loan', entityId: id, employeeId: loan.employee_id, action: 'update', actorId: actor,
          before: { monthly_deduction: loan.monthly_deduction, notes: loan.notes }, after: patch,
        });
        return ok(asArray(res.data)[0], origin);
      }

      // Batalkan kasbon salah input — hanya kalau belum pernah dipotong/dilunasi
      if (method === 'POST' && action === 'cancel') {
        if (loan.status !== 'active') return err('Hanya kasbon aktif yang bisa dibatalkan', 409, origin);
        if (isSelf(loanEmployee, hr) && !hr.admin) return err('Kasbon milik sendiri harus dibatalkan pengelola lain', 403, origin);
        const [deds, reps] = await Promise.all([
          sbFetch(env, `/employee_loan_deductions?loan_id=eq.${id}&select=id&limit=1`),
          sbFetch(env, `/employee_loan_repayments?loan_id=eq.${id}&select=id&limit=1`),
        ]);
        if (!deds.ok || !reps.ok) return err('Gagal memeriksa riwayat kasbon', 500, origin);
        if (asArray(deds.data).length || asArray(reps.data).length || Number(loan.remaining_amount) !== Number(loan.total_amount)) {
          return err('Kasbon ini sudah pernah dipotong atau dilunasi sebagian — pakai pelunasan, bukan pembatalan', 409, origin);
        }
        const tanggal = todayWib();
        const closed = await findClosedPeriod(sbFetch, env, tanggal);
        if (closed) return err(closedPeriodMessage(closed, 'membatalkan kasbon'), 422, origin);

        // Jurnal pembalik (bukan menghapus jurnal yang sudah terposting).
        let reversalJe = null;
        if (loan.je_id) {
          const { data: lines, ok: linesOk } = await sbFetch(env, `/journal_lines?journal_entry_id=eq.${loan.je_id}&select=coa_id,debit,kredit`);
          if (!linesOk || !asArray(lines).length) return err('Jurnal pencairan kasbon tidak ditemukan — batalkan manual di Keuangan', 422, origin);
          try {
            reversalJe = await createJournalEntry(sbFetch, env, {
              tanggal,
              memo: `Pembatalan kasbon ${loanEmployee?.nama || 'karyawan'}`,
              source_type: 'employee_loan',
              source_id: id,
              created_by: actor,
              lines: asArray(lines).map(l => ({ coa_id: l.coa_id, debit: Number(l.kredit) || 0, kredit: Number(l.debit) || 0, keterangan: 'Pembatalan kasbon' })),
            });
          } catch (e) {
            return err(`Jurnal pembatalan gagal: ${e.message}`, 500, origin);
          }
        }
        const res = await sbFetch(env, `/employee_loans?id=eq.${id}&status=eq.active`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ status: 'cancelled', remaining_amount: 0, updated_at: new Date().toISOString() }),
        });
        if (!res.ok || !asArray(res.data).length) {
          if (reversalJe) {
            await sbFetch(env, `/journal_lines?journal_entry_id=eq.${reversalJe}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
            await sbFetch(env, `/journal_entries?id=eq.${reversalJe}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          }
          return err('Gagal membatalkan kasbon — kasbon baru saja berubah', 409, origin);
        }
        await logHrAudit(sbFetch, env, {
          entity: 'loan', entityId: id, employeeId: loan.employee_id, action: 'cancel', actorId: actor,
          before: { status: loan.status, remaining_amount: loan.remaining_amount }, after: { status: 'cancelled', reversal_je_id: reversalJe },
        });
        return ok({ ...asArray(res.data)[0], reversal_je_id: reversalJe }, origin);
      }

      // Pelunasan tunai/transfer di luar potong gaji
      if (method === 'POST' && action === 'repay') {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        if (loan.status !== 'active') return err('Kasbon tidak aktif', 409, origin);
        const amount = toAmount(body.amount, { allowZero: false });
        if (amount === null || Math.round(amount) > Number(loan.remaining_amount)) {
          return err(`Nominal pelunasan harus 1 sampai ${Number(loan.remaining_amount)}`, 400, origin);
        }
        const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
        if (!isIsoDate(tanggal) || tanggal > todayWib()) return err('Tanggal pelunasan tidak valid', 400, origin);
        const closed = await findClosedPeriod(sbFetch, env, tanggal);
        if (closed) return err(closedPeriodMessage(closed, 'mencatat pelunasan'), 422, origin);
        let kasKode;
        try { kasKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }

        let jeId;
        try {
          jeId = await createJournalEntry(sbFetch, env, {
            tanggal,
            memo: `Pelunasan kasbon ${loanEmployee?.nama || 'karyawan'}`,
            source_type: 'employee_loan',
            source_id: id,
            created_by: actor,
            lines: [
              { coa_kode: kasKode, debit: Math.round(amount), kredit: 0, keterangan: 'Pelunasan kasbon' },
              { coa_kode: '1-1500', debit: 0, kredit: Math.round(amount), keterangan: 'Piutang kasbon karyawan' },
            ],
          });
        } catch (e) {
          return err(`Jurnal pelunasan gagal: ${e.message}`, 500, origin);
        }
        try {
          const sisa = await sbRpc(sbFetch, env, 'hr_loan_apply_repayment', {
            p_loan_id: id, p_amount: Math.round(amount), p_tanggal: tanggal, p_account_id: body.account_id,
            p_je_id: jeId, p_note: cleanText(body.note, 300), p_actor: actor,
          });
          return ok({ loan_id: id, remaining_amount: Number(sisa), journal_entry_id: jeId }, origin);
        } catch (e) {
          await sbFetch(env, `/journal_lines?journal_entry_id=eq.${jeId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          await sbFetch(env, `/journal_entries?id=eq.${jeId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          return err(`Pelunasan gagal dicatat: ${e.message}`, 422, origin);
        }
      }
      return err('Endpoint kasbon tidak ditemukan', 404, origin);
    }

    return err('Endpoint HR tidak ditemukan', 404, origin);
  }

  return { handleHr };
}
