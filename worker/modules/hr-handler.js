import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { getPayrollSettings } from './payroll-helper.js';
import { cekKasbonBaru, caraPotong } from './kasbon-aturan.js';
import { employmentRange, workDates, wibDay } from './attendance-policy.js';
import { normalizeWhatsapp } from './whatsapp-phone.js';
import {
  asArray, hrCaps, isUuid, isIsoDate, cleanText, toAmount, todayWib, addDays, kuotaCutiAwal,
  sbFetchAll, sbRpc, sbErrorMessage, logHrAudit, findClosedPeriod, closedPeriodMessage,
  resolveCashCoa, findPayrollsCovering, markPayrollsStale, payrollPeriodLabel,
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
 *   - Pengelola non-admin yang memutuskan cuti/SPKL atau mengurus kasbon WAJIB punya
 *     profil yang tertaut ke akunnya; "milik sendiri" dicocokkan lewat akun DAN id profil.
 *     Dulu pengelola tanpa profil tertaut bisa mengajukan cuti atas profil dirinya yang
 *     belum tertaut (form boleh memilih karyawan mana pun) lalu menyetujuinya sendiri.
 *   - Semua perubahan yang menggerakkan uang atau kuota tercatat di hr_audit_log.
 *
 * PAYROLL BASI
 *   Keputusan cuti/SPKL dan edit profil yang menggeser hitungan payroll 'finalized'
 *   menandainya basi (markPayrollsStale) SEBELUM perubahannya disimpan; bayar ditolak
 *   sampai dihitung ulang. Payroll 'paid' menolak perubahan absensi (409).
 */

const EMPLOYMENT_STATUSES = ['permanent', 'contract', 'freelance', 'intern'];
const LEAVE_TYPES = ['annual', 'sick', 'permission', 'unpaid'];
const MAX_LEAVE_SPAN_DAYS = 90;
const MAX_OVERTIME_AHEAD_DAYS = 31;

// Memo jurnal kasbon sengaja TANPA nama: memo jurnal terbaca semua akun yang
// login di Keuangan. Siapa orangnya ada di employee_loans (source_id jurnal).
const MEMO_KASBON = {
  cair:  'Pencairan kasbon karyawan',
  batal: 'Pembatalan kasbon karyawan',
  lunas: 'Pelunasan kasbon karyawan',
  ganti_rugi: 'Tagihan ganti rugi karyawan',
  batal_ganti_rugi: 'Pembatalan tagihan ganti rugi karyawan',
  lunas_ganti_rugi: 'Pelunasan tagihan ganti rugi karyawan',
};

/**
 * Tagihan ganti rugi (pemilik 25 Nov 2026): barang rusak dibebankan ke karyawan, TANPA uang keluar —
 * Dr 1-1500 / Cr akun biaya yang dipulihkan, lalu dipotong payroll seperti kasbon. Akun lawannya:
 * biaya (5-*) kecuali beban SDM, pajak, dan penyusutan, atau Pendapatan Lain-lain (kerugian yang
 * biayanya tidak tercatat sebagai beban, mis. alat rusak).
 */
const GANTI_RUGI_AKUN_KECUALI = new Set(['5-4001', '5-4002', '5-7002', '5-7003', '5-8001']);
const GANTI_RUGI_AKUN_LAIN = new Set(['4-9001']);
const isGantiRugi = (loan) => loan?.jenis === 'ganti_rugi';

/** Kolom sensitif yang hanya dilihat pengelola data karyawan (dan pemiliknya) */
const SENSITIVE_FIELDS = ['ktp_no', 'address', 'emergency_contact', 'whatsapp', 'bank_name', 'bank_account', 'basic_salary', 'allowance', 'daily_rate', 'tunjangan_absensi', 'exit_reason'];
/**
 * Kolom yang tidak boleh diubah pengelola pada profilnya sendiri. Masa kerja
 * ikut dikunci karena menentukan proporsi gaji di periode masuk/keluar.
 */
const SELF_LOCKED_FIELDS = [
  'basic_salary', 'allowance', 'daily_rate', 'tunjangan_absensi', 'bank_name', 'bank_account', 'leave_quota', 'pay_cycle',
  'employment_status', 'join_date', 'contract_end_date', 'exit_date', 'user_id',
];

const DIRECTORY_SELECT = 'id,user_id,nama,nik,employment_status,join_date,contract_end_date,exit_date,pay_cycle,leave_quota,created_at,app_users!user_id(id,nama,role)';
const EMPLOYEE_CORE = 'id,user_id,nama,join_date,exit_date,pay_cycle,leave_quota';
/** Profil + gaji — hanya untuk menghitung plafon kasbon (angkanya tidak dikirim ke klien) */
const EMPLOYEE_GAJI = `${EMPLOYEE_CORE},basic_salary,allowance,daily_rate`;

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
export function buildEmployeePatch(body, { partial }) {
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
  // Nomor WA tujuan slip gaji (26 Nov 2026) — aturan nomor sama dengan order & CRM (whatsapp-phone.js).
  if (has('whatsapp')) {
    const raw = String(body.whatsapp ?? '').trim();
    const wa = raw ? normalizeWhatsapp(raw) : null;
    if (raw && !wa) return { error: 'Nomor WhatsApp tidak valid — tulis 08… atau 62…' };
    patch.whatsapp = wa;
  }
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
  for (const f of ['basic_salary', 'allowance']) {
    if (!has(f) && partial) continue;
    const v = body[f] === undefined || body[f] === '' || body[f] === null ? 0 : toAmount(body[f]);
    if (v === null) return { error: `${f === 'basic_salary' ? 'Gaji pokok' : 'Tunjangan'} harus angka ≥ 0` };
    patch[f] = Math.round(v);
  }
  // Tarif harian (28 Okt 2026): basic_salary tetap angka BULANAN, jadi profil hanya boleh punya
  // salah satu (CHECK employee_profiles_daily_rate_check). Mengisi salah satu mengosongkan yang lain;
  // gaji pokok 0 saja (form lama yang belum mengenal tarif harian) tidak menyentuh tarifnya.
  if (has('daily_rate')) {
    const raw = body.daily_rate;
    const v = raw === '' || raw === null ? 0 : toAmount(raw);
    if (v === null) return { error: 'Tarif harian harus angka ≥ 0' };
    patch.daily_rate = Math.round(v) > 0 ? Math.round(v) : null;
  }
  if (patch.daily_rate && patch.basic_salary > 0) return { error: 'Isi gaji pokok bulanan ATAU tarif harian, bukan keduanya' };
  if (patch.daily_rate) patch.basic_salary = 0;
  else if (patch.basic_salary > 0 && !has('daily_rate')) patch.daily_rate = null;
  // Kuota kosong = otomatis: sisa bulan tahun ini sejak bulan masuk, pekerja harian 0 (28 Okt 2026).
  if (has('leave_quota') || !partial) {
    const kosong = body.leave_quota === undefined || body.leave_quota === '' || body.leave_quota === null;
    const q = kosong
      ? kuotaCutiAwal({ joinDate: isIsoDate(body.join_date) ? body.join_date : null, today: todayWib(), harian: Boolean(patch.daily_rate) })
      : Number(body.leave_quota);
    if (!Number.isInteger(q) || q < 0 || q > 365) return { error: 'Kuota cuti harus bilangan bulat 0–365' };
    patch.leave_quota = q;
  }
  // Tunjangan absensi per karyawan (pemilik 7 Nov 2026). Tidak dikirim = tidak diubah (bawaan DB true).
  if (has('tunjangan_absensi')) {
    if (typeof body.tunjangan_absensi !== 'boolean') return { error: 'tunjangan_absensi harus true atau false' };
    patch.tunjangan_absensi = body.tunjangan_absensi;
  }
  if (has('pay_cycle') || !partial) {
    const c = body.pay_cycle || 'monthly';
    if (!['monthly', 'weekly'].includes(c)) return { error: 'pay_cycle harus "monthly" atau "weekly"' };
    patch.pay_cycle = c;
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

  /**
   * Profil milik akun yang login. `{ error }` kalau gagal dibaca — bukan "belum tertaut":
   * dulu keduanya sama-sama null, sehingga gangguan DB terbaca sebagai akun tanpa profil.
   */
  async function myProfile(env, hr) {
    if (!isUuid(hr.selfId)) return { profile: null };
    const res = await sbFetch(env, `/employee_profiles?user_id=eq.${hr.selfId}&select=${EMPLOYEE_CORE}&limit=1`);
    if (!res.ok) return { error: 'Gagal membaca profil akun kamu — coba lagi', status: 503 };
    return { profile: asArray(res.data)[0] || null };
  }

  /** Pengelola non-admin wajib punya profil tertaut (lihat PEMISAHAN TUGAS di atas) */
  async function deciderProfile(env, hr) {
    if (hr.admin) return { profile: null };
    const me = await myProfile(env, hr);
    if (me.error) return me;
    if (!me.profile) {
      return {
        error: 'Akun kamu belum tertaut ke profil karyawan — minta pengelola data karyawan menautkannya dulu. '
          + 'Pengelola HR wajib punya profil supaya pengajuan & kasbon miliknya sendiri dikenali.',
        status: 403,
      };
    }
    return me;
  }

  /**
   * Filter "milik sendiri" untuk tabel cuti/lembur/kasbon: baris profil sendiri, plus baris
   * lama tanpa employee_id yang user_id-nya akun ini. Dulu `user_id = saya` saja sudah cukup —
   * akun yang dipindah ke karyawan lain ikut melihat cuti & kasbon pemilik lamanya.
   */
  async function selfScope(env, hr) {
    if (!isUuid(hr.selfId)) return { denied: true };
    const me = await myProfile(env, hr);
    if (me.error) return me;
    const legacy = `and(employee_id.is.null,user_id.eq.${hr.selfId})`;
    return {
      scope: me.profile ? `&or=(employee_id.eq.${me.profile.id},${legacy})` : `&employee_id=is.null&user_id=eq.${hr.selfId}`,
      profile: me.profile,
    };
  }

  const isSelf = (employee, hr, myProfileId = null) => Boolean(
    (employee?.user_id && employee.user_id === hr.selfId) || (myProfileId && employee?.id && employee.id === myProfileId),
  );

  /** Karyawan target pengajuan: pengelola boleh memilih, selain itu profil sendiri */
  async function resolveTarget(env, body, canManage, hr) {
    if (canManage && body.employee_id) {
      const e = await getEmployee(env, body.employee_id);
      return e ? { employee: e } : { error: 'Profil karyawan tidak ditemukan', status: 404 };
    }
    const me = await myProfile(env, hr);
    if (me.error) return me;
    return me.profile ? { employee: me.profile } : { error: 'Akun kamu belum terhubung ke profil karyawan. Hubungi HR.', status: 400 };
  }

  /**
   * Payroll yang memuat [from, to] (rentang absensinya): yang sudah dibayar menolak perubahan,
   * yang sudah final ditandai basi — bayar ditolak sampai dihitung ulang. Dulu cukup warning
   * (toast 2,5 detik ke penyetuju), lalu payroll dibayar dengan angka lama.
   */
  async function payrollLock(env, { from, to, employeeId, reason }) {
    const res = await findPayrollsCovering(sbFetch, env, { from, to, employeeId, statuses: ['paid', 'finalized'] });
    if (!res.ok) return { error: 'Gagal memeriksa periode payroll', status: 500 };
    const paid = res.rows.find(p => p.status === 'paid');
    if (paid) return { error: `Tanggal ini masuk payroll ${payrollPeriodLabel(paid)} yang sudah dibayar`, status: 409 };
    const finalized = res.rows.filter(p => p.status === 'finalized');
    const marked = await markPayrollsStale(sbFetch, env, finalized, reason);
    if (!marked.ok) return { error: 'Gagal menandai payroll yang perlu dihitung ulang — coba lagi', status: 500 };
    return {
      warnings: finalized.map(p => `Payroll ${payrollPeriodLabel(p)} sudah difinalisasi — hitung ulang (finalisasi ulang) sebelum dibayar supaya perubahan ini ikut terhitung.`),
    };
  }

  /**
   * Edit profil yang menggeser hitungan payroll final: masa kerja (prorata), akun login (log
   * lama tanpa employee_id), kuota cuti (potong kuota saat mangkir). Gaji/tunjangan/siklus TIDAK
   * — hitung ulang periode lama memakai snapshot finalisasi. Dipanggil SEBELUM disimpan.
   */
  async function staleForEmployeeEdit(env, current, patch, quotaChanged) {
    const warnings = [];
    const day = (v, fallback) => (v ? String(v).slice(0, 10) : fallback);
    const bounds = [];
    if ('join_date' in patch) bounds.push(day(current.join_date, '2000-01-01'), day(patch.join_date, '2000-01-01'));
    if ('exit_date' in patch) bounds.push(day(current.exit_date, '9999-12-31'), day(patch.exit_date, '9999-12-31'));
    if (bounds.length) {
      bounds.sort();
      const res = await findPayrollsCovering(sbFetch, env, { from: bounds[0], to: bounds.at(-1), statuses: ['paid', 'finalized'], by: 'any' });
      if (!res.ok) return { error: 'Gagal memeriksa payroll yang terdampak — coba lagi' };
      const finalized = res.rows.filter(p => p.status === 'finalized');
      const marked = await markPayrollsStale(sbFetch, env, finalized, 'Tanggal masuk/keluar karyawan diubah');
      if (!marked.ok) return { error: 'Gagal menandai payroll yang perlu dihitung ulang — coba lagi' };
      for (const p of finalized) warnings.push(`Payroll ${payrollPeriodLabel(p)} sudah difinalisasi — hitung ulang sebelum dibayar.`);
      const paid = res.rows.filter(p => p.status === 'paid');
      for (const p of paid.slice(0, 3)) {
        warnings.push(`Payroll ${payrollPeriodLabel(p)} sudah dibayar — perubahan masa kerja tidak ikut; selesaikan selisih gajinya manual.`);
      }
      if (paid.length > 3) warnings.push(`…dan ${paid.length - 3} payroll lain yang sudah dibayar.`);
    }
    if ('user_id' in patch || quotaChanged) {
      // Akun login: log lama yang hanya ber-app_user_id berpindah pemilik — dua karyawan terdampak.
      const res = await findPayrollsCovering(sbFetch, env, {
        from: '2000-01-01', to: '9999-12-31', statuses: ['finalized'], by: 'any', employeeId: 'user_id' in patch ? null : current.id,
      });
      if (!res.ok) return { error: 'Gagal memeriksa payroll yang terdampak — coba lagi' };
      const marked = await markPayrollsStale(sbFetch, env, res.rows, 'user_id' in patch ? 'Akun login karyawan diubah' : 'Kuota cuti karyawan diubah');
      if (!marked.ok) return { error: 'Gagal menandai payroll yang perlu dihitung ulang — coba lagi' };
      for (const p of marked.rows) warnings.push(`Payroll ${payrollPeriodLabel(p)} ditandai perlu dihitung ulang.`);
    }
    return { warnings };
  }

  /** Pengingat saat tanggal keluar diisi — kasbon, pengajuan menggantung, akun login */
  async function exitWarnings(env, employee) {
    const empty = Promise.resolve({ ok: true, data: [] });
    const [loans, leaves, ots, acct] = await Promise.all([
      sbFetch(env, `/employee_loans?employee_id=eq.${employee.id}&status=eq.active&select=remaining_amount`),
      sbFetch(env, `/leave_requests?employee_id=eq.${employee.id}&status=eq.pending&select=id`),
      sbFetch(env, `/overtime_requests?employee_id=eq.${employee.id}&status=eq.pending&select=id`),
      employee.user_id ? sbFetch(env, `/app_users?id=eq.${employee.user_id}&select=active&limit=1`) : empty,
    ]);
    const out = [];
    if (![loans, leaves, ots, acct].every(r => r.ok)) out.push('Sebagian pemeriksaan gagal dibaca — cek kasbon, cuti/SPKL, dan akun login karyawan ini manual.');
    const sisa = asArray(loans.data).reduce((s, l) => s + (Number(l.remaining_amount) || 0), 0);
    if (sisa > 0) out.push(`Masih ada kasbon aktif sisa Rp${Math.round(sisa).toLocaleString('id-ID')} — dipotong di payroll terakhirnya sampai batas potongan; sisanya tagih langsung lewat Pelunasan.`);
    const nLeave = asArray(leaves.data).length;
    const nOt = asArray(ots.data).length;
    if (nLeave || nOt) out.push(`Masih ada ${[nLeave ? `${nLeave} cuti` : '', nOt ? `${nOt} SPKL` : ''].filter(Boolean).join(' dan ')} berstatus pending — putuskan dulu.`);
    if (asArray(acct.data)[0]?.active) out.push('Akun login karyawan ini masih aktif — nonaktifkan di Pengaturan → Pengguna kalau sudah tidak bekerja.');
    return out;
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

  /**
   * Batas total jam SPKL satu karyawan di satu tanggal: hari kerja = batas di parameter payroll
   * (PP 35/2021: 4 jam; 0 = tanpa batas), hari libur/istirahat tetap ≤ 24 jam. Dulu hari libur
   * tanpa batas sama sekali — dua SPKL 24 jam di hari Minggu yang sama lolos.
   */
  async function overtimeCap(env, date) {
    const wd = await workdaysBetween(env, date, date);
    if (wd.error) return { error: wd.error };
    const limit = Number(wd.settings.overtimeMaxHoursPerDay) || 0;
    if (limit > 0 && limit < 24 && wd.count > 0) return { hours: limit, label: `Maksimal ${limit} jam lembur per hari kerja` };
    return { hours: 24, label: 'Total lembur satu hari maksimal 24 jam' };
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
        const curRes = await sbFetch(env, `/employee_profiles?id=eq.${id}&select=*&limit=1`);
        if (!curRes.ok) return err('Gagal memuat profil karyawan — coba lagi', 503, origin);
        const current = asArray(curRes.data)[0];
        if (!current) return err('Profil karyawan tidak ditemukan', 404, origin);
        // Kunci optimistis: form membawa updated_at saat dibuka. Dulu dua pengelola yang
        // menyimpan bergantian saling menimpa tanpa tahu (gaji, tanggal keluar).
        const conflict = 'Profil ini sudah diubah orang lain sejak kamu membukanya — tutup, buka ulang, lalu simpan lagi';
        if (body._updated_at !== undefined && body._updated_at !== null) {
          const sent = new Date(body._updated_at).getTime();
          if (!Number.isFinite(sent) || sent !== new Date(current.updated_at || 0).getTime()) return err(conflict, 409, origin);
        }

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

        const stale = await staleForEmployeeEdit(env, current, patch, Boolean(quotaDelta));
        if (stale.error) return err(stale.error, 500, origin);
        const warnings = [...stale.warnings];

        const before = {};
        for (const k of Object.keys(patch)) before[k] = current[k] ?? null;
        let updated = current;
        if (Object.keys(patch).length) {
          // Bersyarat pada updated_at yang dibaca di atas: penyimpan kedua yang tiba bersamaan kalah.
          const guard = current.updated_at ? `updated_at=eq.${encodeURIComponent(current.updated_at)}` : 'updated_at=is.null';
          const res = await sbFetch(env, `/employee_profiles?id=eq.${id}&${guard}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
          });
          if (!res.ok) {
            const msg = res.status === 409 ? 'NIK atau akun user sudah dipakai profil lain' : sbErrorMessage(res, 'Gagal update profil karyawan');
            return err(msg, res.status === 409 ? 409 : 400, origin);
          }
          if (!asArray(res.data).length) return err(conflict, 409, origin);
          updated = asArray(res.data)[0];
          await logHrAudit(sbFetch, env, { entity: 'employee', entityId: id, employeeId: id, action: 'update', actorId: actor, before, after: patch });
        }
        if (quotaDelta) {
          try {
            const q = await sbRpc(sbFetch, env, 'hr_leave_quota_adjust', {
              p_employee_id: id, p_delta: quotaDelta, p_reason: 'manual_edit', p_ref_type: 'employee', p_ref_id: id, p_actor: actor, p_allow_negative: false,
            });
            updated = { ...updated, leave_quota: Number(q) };
            // RPC kuota ikut menggeser updated_at — kembalikan baris terbaru supaya simpan
            // berikutnya dari form yang sama tidak tertolak kunci optimistis.
            const fresh = await sbFetch(env, `/employee_profiles?id=eq.${id}&select=*&limit=1`);
            if (fresh.ok && asArray(fresh.data)[0]) updated = asArray(fresh.data)[0];
          } catch (e) {
            return err(`Profil tersimpan, tetapi kuota cuti gagal diubah: ${e.message}`, 422, origin);
          }
        }
        if (patch.exit_date) warnings.push(...await exitWarnings(env, updated));
        return ok({ ...normalizeEmp(updated), warnings }, origin);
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
          const own = await selfScope(env, hr);
          if (own.denied) return deny(origin, 'hr:view');
          if (own.error) return err(own.error, own.status, origin);
          scope = own.scope;
        }
        if (id && !isUuid(id)) return err('ID cuti tidak valid', 400, origin);
        const res = id
          ? await sbFetch(env, `/leave_requests?id=eq.${id}${scope}&select=${select}&limit=1`)
          : await sbFetchAll(sbFetch, env, `/leave_requests?select=${select}${scope}&order=created_at.desc,id.asc`, { maxRows: 2000 });
        if (!res.ok) return err('Gagal memuat cuti', 500, origin);
        let rows = asArray(res.data);
        // hr:view tanpa izin kelola cuti melihat SIAPA cuti kapan — bukan alasan & surat
        // dokternya. Dulu alasan dan lampiran semua karyawan ikut terkirim.
        if (!canManage && hr.view) {
          const me = await myProfile(env, hr);
          const myId = me.profile?.id || null;
          rows = rows.map(r => {
            const mine = (myId && r.employee_id === myId) || (!r.employee_id && r.user_id && r.user_id === hr.selfId);
            return mine ? r : { ...r, reason: null, attachment_url: null };
          });
        }
        return ok(id ? rows[0] || null : rows, origin);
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

        const decider = await deciderProfile(env, hr);
        if (decider.error) return err(decider.error, decider.status, origin);
        const employee = cur.employee_profiles || (cur.employee_id ? await getEmployee(env, cur.employee_id) : await ownProfile(env, cur.user_id));
        if (isSelf(employee || { id: cur.employee_id, user_id: cur.user_id }, hr, decider.profile?.id) && !hr.admin) {
          return err('Pengajuan milik sendiri harus diputuskan pengelola lain', 403, origin);
        }

        // Cuti tahunan lama yang hanya punya user_id: kalau profilnya tidak
        // terbaca, menyetujuinya berarti cuti tanpa potong kuota.
        const quotaTarget = employee?.id || cur.employee_id;
        if (next === 'approved' && cur.leave_type === 'annual' && !cur.quota_deducted && Number(cur.duration_days) > 0 && !quotaTarget) {
          return err('Pengajuan ini belum tertaut ke profil karyawan — kuota cutinya tidak bisa dipotong. Muat ulang atau tautkan akun ke profil dulu.', 409, origin);
        }

        // Menolak pengajuan yang masih pending tidak mengubah gaji siapa pun.
        const warnings = [];
        if (!(cur.status === 'pending' && next === 'rejected')) {
          const lock = await payrollLock(env, {
            from: cur.start_date, to: cur.end_date, employeeId: quotaTarget,
            reason: next === 'approved' ? 'Cuti disetujui sesudah finalisasi' : 'Cuti dibatalkan sesudah finalisasi',
          });
          if (lock.error) return err(lock.error, lock.status, origin);
          warnings.push(...lock.warnings);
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
              const back = await sbFetch(env, `/leave_requests?id=eq.${id}&status=eq.approved`, {
                method: 'PATCH', headers: { Prefer: 'return=minimal' },
                body: JSON.stringify({ status: 'pending', approved_by: null, updated_at: new Date().toISOString() }),
              });
              const stuck = back.ok ? '' : ' Status pengajuan GAGAL dikembalikan ke pending (tercatat disetujui tanpa potong kuota) — tolak lalu ajukan ulang.';
              return err(`${e.message}. Ubah pengajuan menjadi cuti di luar tanggungan atau kurangi durasinya.${stuck}`, 422, origin);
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
          const own = await selfScope(env, hr);
          if (own.denied) return deny(origin, 'hr:view');
          if (own.error) return err(own.error, own.status, origin);
          scope = own.scope;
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

        const cap = await overtimeCap(env, date);
        if (cap.error) return err(cap.error, 500, origin);
        const same = await sbFetch(env, `/overtime_requests?employee_id=eq.${employee.id}&date=eq.${date}&status=in.(pending,approved)&select=duration_hours`);
        // Gagal membaca SPKL lain ≠ belum ada SPKL: batasnya jadi tidak berlaku.
        if (!same.ok) return err('Gagal memeriksa SPKL lain di tanggal ini — coba lagi', 500, origin);
        const used = asArray(same.data).reduce((s, r) => s + (Number(r.duration_hours) || 0), 0);
        if (used + hours > cap.hours) return err(`${cap.label} — sudah diajukan ${used} jam untuk tanggal ini`, 400, origin);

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
        const decider = await deciderProfile(env, hr);
        if (decider.error) return err(decider.error, decider.status, origin);
        const employee = cur.employee_profiles || null;
        if (isSelf(employee || { id: cur.employee_id, user_id: cur.user_id }, hr, decider.profile?.id) && !hr.admin) {
          return err('SPKL milik sendiri harus diputuskan pengelola lain', 403, origin);
        }
        const employeeId = employee?.id || cur.employee_id;

        // Batas dicek ulang saat disetujui: SPKL pending lain bisa sudah disetujui lebih dulu,
        // atau batasnya diubah sesudah pengajuan.
        if (next === 'approved' && employeeId) {
          const cap = await overtimeCap(env, cur.date);
          if (cap.error) return err(cap.error, 500, origin);
          const others = await sbFetch(env, `/overtime_requests?employee_id=eq.${employeeId}&date=eq.${cur.date}&status=eq.approved&id=neq.${id}&select=duration_hours`);
          if (!others.ok) return err('Gagal memeriksa SPKL lain di tanggal ini — coba lagi', 500, origin);
          const used = asArray(others.data).reduce((sum, r) => sum + (Number(r.duration_hours) || 0), 0);
          if (used + (Number(cur.duration_hours) || 0) > cap.hours) {
            return err(`${cap.label} — SPKL lain yang sudah disetujui di tanggal ini ${used} jam. Tolak, atau minta karyawan mengajukan ulang dengan durasi lebih pendek.`, 409, origin);
          }
        }

        const lock = (cur.status === 'pending' && next === 'rejected')
          ? { warnings: [] }
          : await payrollLock(env, {
            from: cur.date, to: cur.date, employeeId,
            reason: next === 'approved' ? 'SPKL disetujui sesudah finalisasi' : 'SPKL dibatalkan sesudah finalisasi',
          });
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
          entity: 'overtime', entityId: id, employeeId,
          action: next === 'approved' ? 'approve' : (cur.status === 'approved' ? 'revoke' : 'reject'), actorId: actor,
          before: { status: cur.status }, after: { status: next, hours: cur.duration_hours, date: cur.date },
        });
        return ok({ ...asArray(claim.data)[0], warnings: lock.warnings }, origin);
      }
      return err('Endpoint lembur tidak ditemukan', 404, origin);
    }

    // ── LOANS (KASBON) ───────────────────────────────────────────────────────
    if (resource === 'loans') {
      const canManage = hr.loanManage;
      // journal_entries!je_id: tanggal pencairan = tanggal jurnal kas keluar (created_at = saat
      // diinput, UTC — bisa beda hari dengan tanggal yang dipilih).
      const select = '*,app_users!user_id(id,nama),employee_profiles!employee_id(id,nama,nik,user_id),journal_entries!je_id(tanggal)';

      if (method === 'GET' && !id) {
        // Kasbon orang lain hanya untuk hr:loan_manage. Dulu hr:view (direktori tanpa data
        // sensitif) ikut melihat nominal & sisa kasbon semua karyawan.
        let scope = '';
        if (!canManage) {
          const own = await selfScope(env, hr);
          if (own.denied) return deny(origin, 'hr:loan_manage');
          if (own.error) return err(own.error, own.status, origin);
          scope = own.scope;
        }
        const res = await sbFetchAll(sbFetch, env, `/employee_loans?select=${select}${scope}&order=created_at.desc,id.asc`, { maxRows: 2000 });
        if (!res.ok) return err('Gagal memuat kasbon', 500, origin);
        return ok(res.data, origin);
      }

      if (!canManage) return deny(origin, 'hr:loan_manage');
      const decider = await deciderProfile(env, hr);
      if (decider.error) return err(decider.error, decider.status, origin);
      const myProfileId = decider.profile?.id || null;

      /**
       * Aturan kasbon (kasbon-aturan.js): plafon % gaji satu periode + kasbon lama wajib lunas.
       * Setelan atau kasbon aktif gagal dibaca → tolak (503), bukan dianggap "tidak ada kasbon".
       */
      async function aturanKasbon(employee, amount) {
        // Baris lama tanpa employee_id dikenali lewat akunnya (sama dengan payroll).
        const pemilik = employee.user_id
          ? `or=(employee_id.eq.${employee.id},and(employee_id.is.null,user_id.eq.${employee.user_id}))`
          : `employee_id=eq.${employee.id}`;
        const [settings, aktifRes] = await Promise.all([
          getPayrollSettings(sbFetch, env),
          sbFetch(env, `/employee_loans?status=eq.active&remaining_amount=gt.0&${pemilik}&select=id,remaining_amount,jenis`),
        ]);
        if (settings.fallback) return { error: 'Gagal membaca parameter payroll — coba lagi', status: 503 };
        if (!aktifRes.ok) return { error: 'Gagal memeriksa kasbon yang masih berjalan — coba lagi', status: 503 };
        // Tagihan ganti rugi bukan kasbon: tidak menghalangi kasbon baru (tetap dipotong payroll).
        const aktif = asArray(aktifRes.data).filter(l => !isGantiRugi(l));
        return { aturan: cekKasbonBaru({ emp: employee, settings, amount, aktif }), settings };
      }

      /** Akun yang boleh dikredit tagihan ganti rugi — untuk form dan validasi POST */
      async function akunGantiRugi() {
        const res = await sbFetch(env, '/chart_of_accounts?is_header=eq.false&or=(kode.like.5-*,kode.eq.4-9001)&select=kode,nama&order=kode.asc');
        if (!res.ok) return null;
        return asArray(res.data).filter(a => (String(a.kode).startsWith('5-') && !GANTI_RUGI_AKUN_KECUALI.has(a.kode)) || GANTI_RUGI_AKUN_LAIN.has(a.kode));
      }

      if (method === 'GET' && id === 'akun-ganti-rugi') {
        const akun = await akunGantiRugi();
        if (!akun) return err('Gagal memuat daftar akun — coba lagi', 503, origin);
        return ok(akun, origin);
      }

      // Status aturan untuk form pencairan (sebelum nominal diketik)
      if (method === 'GET' && id === 'plafon') {
        const empId = new URL(request.url).searchParams.get('employee_id');
        const employee = await getEmployee(env, empId, EMPLOYEE_GAJI);
        if (!employee) return err('Karyawan tidak ditemukan', 404, origin);
        const cek = await aturanKasbon(employee, null);
        if (cek.error) return err(cek.error, cek.status, origin);
        const { aturan, settings } = cek;
        return ok({
          employee_id: employee.id,
          siklus: aturan.siklus,
          pct: aturan.pct,
          plafon: aturan.plafon,
          sisa_aktif: aturan.sisa_aktif,
          kasbon_aktif: aturan.kasbon_aktif,
          pelanggaran: aturan.pelanggaran,
          batas_potong_pct: settings.maxDeductionPct,
          bisa_lewati: Boolean(hr.admin),
        }, origin);
      }

      // Pencairan kasbon menggerakkan kas — bukan self-service
      if (method === 'POST' && !id) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        // client_ref: uuid dari modal, sama untuk tiap percobaan ulang. Respons yang hilang di HP
        // lalu dikirim ulang dulu mencairkan kasbon (dan kas keluar) dua kali.
        const clientRef = body.client_ref ?? null;
        if (clientRef !== null && !isUuid(clientRef)) return err('client_ref tidak valid', 400, origin);
        if (clientRef) {
          const dup = await sbFetch(env, `/employee_loans?client_ref=eq.${clientRef}&select=*&limit=1`);
          if (!dup.ok) return err('Gagal memeriksa kasbon yang sama — coba lagi', 503, origin);
          if (asArray(dup.data)[0]) return ok({ ...asArray(dup.data)[0], duplicate: true, warnings: [] }, origin);
        }
        // jenis: 'kasbon' (bawaan, klien lama) atau 'ganti_rugi' (tagihan tanpa uang keluar).
        const jenis = body.jenis == null || body.jenis === '' ? 'kasbon' : body.jenis;
        if (jenis !== 'kasbon' && jenis !== 'ganti_rugi') return err('Jenis harus kasbon atau ganti_rugi', 400, origin);
        const gantiRugi = jenis === 'ganti_rugi';
        const sebutan = gantiRugi ? 'tagihan ganti rugi' : 'kasbon';
        const employee = await getEmployee(env, body.employee_id, EMPLOYEE_GAJI);
        if (!employee) return err(gantiRugi ? 'Pilih karyawan yang ditagih' : 'Pilih karyawan penerima kasbon', 400, origin);
        if (isSelf(employee, hr, myProfileId) && !hr.admin) {
          return err(gantiRugi ? 'Tagihan ganti rugi untuk diri sendiri harus dicatat pengelola lain' : 'Kasbon untuk diri sendiri harus dicairkan pengelola lain', 403, origin);
        }
        const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
        if (!isIsoDate(tanggal) || tanggal > todayWib()) return err(gantiRugi ? 'Tanggal tagihan tidak valid' : 'Tanggal pencairan tidak valid', 400, origin);
        if (!employmentRange(employee, tanggal, tanggal)) return err(`Karyawan ini tidak aktif pada tanggal ${gantiRugi ? 'tagihan' : 'pencairan'}`, 400, origin);

        const amount = toAmount(body.total_amount, { allowZero: false });
        if (amount === null) return err(`Nominal ${sebutan} harus lebih dari nol`, 400, origin);
        const potong = caraPotong(body, amount, toAmount);
        if (potong.error) return err(potong.error, 400, origin);
        const notes = cleanText(body.notes, 500);
        // Alasan wajib: muncul di catatan payroll saat dipotong — karyawan perlu tahu untuk apa.
        if (gantiRugi && (!notes || notes.length < 5)) return err('Tulis alasan tagihan ganti rugi (minimal 5 huruf), mis. barang yang rusak dan nomor order', 422, origin);

        // Plafon & kasbon lama wajib lunas (pemilik 31 Okt 2026) hanya untuk kasbon: tagihan ganti rugi
        // tagihan perusahaan, bukan pinjaman — tidak dibatasi plafon dan tidak tertahan kasbon lama.
        const cek = gantiRugi ? null : await aturanKasbon(employee, amount);
        if (cek?.error) return err(cek.error, cek.status, origin);
        let lewati = null;
        if (cek && cek.aturan.pelanggaran.length) {
          const pesan = cek.aturan.pelanggaran.map(p => p.pesan).join('. ');
          if (body.lewati_aturan !== true) return err(pesan, 422, origin);
          if (!hr.admin) return err('Hanya Admin yang boleh melewati aturan kasbon', 403, origin);
          const alasan = cleanText(body.alasan_lewati, 300);
          if (!alasan || alasan.length < 5) return err('Tulis alasan melewati aturan kasbon (minimal 5 huruf)', 422, origin);
          lewati = {
            alasan,
            pelanggaran: cek.aturan.pelanggaran.map(p => p.kode),
            plafon: cek.aturan.plafon,
            sisa_aktif: cek.aturan.sisa_aktif,
          };
        }

        const closed = await findClosedPeriod(sbFetch, env, tanggal);
        if (closed) return err(closedPeriodMessage(closed, gantiRugi ? 'mencatat tagihan ganti rugi' : 'mencairkan kasbon'), 422, origin);
        // Kasbon: akun kas/bank sumber dana. Ganti rugi: akun biaya yang dipulihkan (tanpa kas).
        let kasKode = null;
        let lawanKode = null;
        if (gantiRugi) {
          const akun = await akunGantiRugi();
          if (!akun) return err('Gagal memeriksa akun — coba lagi', 503, origin);
          lawanKode = String(body.coa_kode || '');
          if (!akun.some(a => a.kode === lawanKode)) return err('Pilih akun biaya yang dikurangi tagihan ini', 400, origin);
        } else {
          try { kasKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }
        }

        const res = await sbFetch(env, '/employee_loans', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: employee.user_id || null,
            employee_id: employee.id,
            total_amount: Math.round(amount),
            monthly_deduction: potong.monthly_deduction,
            // Hanya dikirim kalau terisi: tetap bisa menyimpan selama kolomnya belum ada.
            ...(potong.potongan_per_gajian ? { potongan_per_gajian: potong.potongan_per_gajian } : {}),
            remaining_amount: Math.round(amount),
            notes,
            status: 'active',
            // Kasbon tidak mengirim jenis (bawaan kolom 'kasbon'): tetap bisa menyimpan tanpa migrasinya.
            ...(gantiRugi ? { jenis: 'ganti_rugi' } : {}),
            ...(clientRef ? { client_ref: clientRef } : {}),
          }),
        });
        if (!res.ok && res.status === 409 && clientRef) {
          // Kiriman kembar yang tiba bersamaan: yang kalah mengembalikan kasbon pemenangnya.
          const dup = await sbFetch(env, `/employee_loans?client_ref=eq.${clientRef}&select=*&limit=1`);
          if (dup.ok && asArray(dup.data)[0]) return ok({ ...asArray(dup.data)[0], duplicate: true, warnings: [] }, origin);
        }
        if (!res.ok) return err(sbErrorMessage(res, `Gagal membuat ${sebutan}`), 400, origin);
        const loan = asArray(res.data)[0];

        // Kas keluar WAJIB terjurnal. Dulu kegagalan jurnal hanya warning, lalu
        // potong gaji berikutnya mengkredit 1-1500 yang tidak pernah didebit.
        let jeId;
        try {
          jeId = await createJournalEntry(sbFetch, env, {
            tanggal,
            memo: gantiRugi ? MEMO_KASBON.ganti_rugi : MEMO_KASBON.cair,
            source_type: 'employee_loan',
            source_id: loan.id,
            created_by: actor,
            lines: gantiRugi
              ? [
                { coa_kode: '1-1500', debit: Math.round(amount), kredit: 0, keterangan: 'Tagihan ganti rugi karyawan' },
                { coa_kode: lawanKode, debit: 0, kredit: Math.round(amount), keterangan: 'Ganti rugi ditagih ke karyawan' },
              ]
              : [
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
          return err(gantiRugi
            ? `Jurnal tagihan ganti rugi gagal (${e.message}) — tagihan dibatalkan`
            : `Jurnal pencairan kasbon gagal (${e.message}) — kasbon dibatalkan`, 500, origin);
        }
        const warnings = [];
        const link = await sbFetch(env, `/employee_loans?id=eq.${loan.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ je_id: jeId }) });
        if (!link.ok) warnings.push(`Jurnal ${gantiRugi ? 'tagihan' : 'pencairan'} terbentuk tetapi belum tertaut ke ${sebutan}`);
        if (lewati) warnings.push(`Aturan kasbon dilewati Admin: ${lewati.alasan}`);
        await logHrAudit(sbFetch, env, {
          entity: 'loan', entityId: loan.id, employeeId: employee.id, action: gantiRugi ? 'charge' : 'disburse', actorId: actor,
          after: {
            ...(gantiRugi ? { jenis: 'ganti_rugi', coa_kode: lawanKode } : { account_id: body.account_id }),
            total_amount: Math.round(amount), monthly_deduction: potong.monthly_deduction,
            potongan_per_gajian: potong.potongan_per_gajian, tanggal, je_id: jeId,
            ...(lewati ? { lewati_aturan: lewati } : {}),
          },
          note: lewati ? `Aturan kasbon dilewati: ${lewati.alasan}` : null,
        });
        return respond({ ...loan, je_id: jeId, warnings }, 201, origin);
      }

      if (!isUuid(id)) return err('ID kasbon tidak valid', 400, origin);
      const loanRes = await sbFetch(env, `/employee_loans?id=eq.${id}&select=*,employee_profiles!employee_id(id,user_id,nama),journal_entries!je_id(tanggal)&limit=1`);
      if (!loanRes.ok) return err('Gagal memuat kasbon — coba lagi', 503, origin);
      const loan = asArray(loanRes.data)[0];
      if (!loan) return err('Kasbon tidak ditemukan', 404, origin);
      const loanEmployee = loan.employee_profiles || null;
      // Pemisahan tugas: mengubah cicilan, mencatat pelunasan, atau membatalkan
      // kasbon MILIK SENDIRI harus dilakukan pengelola lain. Pelunasan palsu
      // atas kasbon sendiri = kas tercatat masuk padahal tidak ada uangnya.
      const ownLoan = isSelf(loanEmployee || { id: loan.employee_id }, hr, myProfileId)
        || (!loanEmployee && loan.user_id && loan.user_id === hr.selfId);
      if (ownLoan && !hr.admin) return err('Kasbon milik sendiri harus dikelola pengelola lain', 403, origin);

      // Ubah cicilan / catatan
      if (method === 'PUT' && !action) {
        const { body, error: bad } = await readJson(request);
        if (bad) return err('Body tidak valid', 400, origin);
        if (loan.status !== 'active') return err('Hanya kasbon aktif yang bisa diubah', 409, origin);
        const patch = {};
        // Cara potong: { potongan: 'lunas' | 'cicil', potongan_per_gajian } — atau form lama
        // { monthly_deduction } (cicilan bulanan; potongan_per_gajian dikosongkan supaya terbaca).
        if (body.potongan !== undefined || body.monthly_deduction !== undefined) {
          const potong = caraPotong(body, Number(loan.total_amount) || 0, toAmount);
          if (potong.error) return err(potong.error, 400, origin);
          patch.monthly_deduction = potong.monthly_deduction;
          patch.potongan_per_gajian = potong.potongan_per_gajian;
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
          before: { monthly_deduction: loan.monthly_deduction, potongan_per_gajian: loan.potongan_per_gajian ?? null, notes: loan.notes }, after: patch,
        });
        return ok(asArray(res.data)[0], origin);
      }

      // Batalkan kasbon salah input — hanya kalau belum pernah dipotong/dilunasi
      if (method === 'POST' && action === 'cancel') {
        if (loan.status !== 'active') return err('Hanya kasbon aktif yang bisa dibatalkan', 409, origin);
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

        // Jurnal pembalik (bukan menghapus jurnal yang sudah terposting). Tautan je_id bisa
        // kosong kalau gagal disimpan saat pencairan (warning waktu itu) — cari lewat sumbernya.
        // Dulu kasbon tanpa je_id dibatalkan TANPA jurnal pembalik: kas & piutang kasbon selisih.
        let disburseJe = loan.je_id || null;
        if (!disburseJe) {
          const found = await sbFetch(env, `/journal_entries?source_type=eq.employee_loan&source_id=eq.${id}&select=id&order=created_at.asc,id.asc&limit=1`);
          if (!found.ok) return err('Gagal mencari jurnal pencairan — coba lagi', 503, origin);
          disburseJe = asArray(found.data)[0]?.id || null;
          if (!disburseJe) return err('Jurnal pencairan kasbon ini tidak ditemukan — batalkan manual di Keuangan', 422, origin);
        }
        const { data: lines, ok: linesOk } = await sbFetch(env, `/journal_lines?journal_entry_id=eq.${disburseJe}&select=coa_id,debit,kredit`);
        if (!linesOk || !asArray(lines).length) return err('Jurnal pencairan kasbon tidak ditemukan — batalkan manual di Keuangan', 422, origin);
        let reversalJe;
        try {
          reversalJe = await createJournalEntry(sbFetch, env, {
            tanggal,
            memo: isGantiRugi(loan) ? MEMO_KASBON.batal_ganti_rugi : MEMO_KASBON.batal,
            source_type: 'employee_loan',
            source_id: id,
            created_by: actor,
            // Pembalik dari baris jurnal aslinya — kasbon: Dr kas / Cr 1-1500; ganti rugi: Dr akun biaya / Cr 1-1500.
            lines: asArray(lines).map(l => ({
              coa_id: l.coa_id, debit: Number(l.kredit) || 0, kredit: Number(l.debit) || 0,
              keterangan: isGantiRugi(loan) ? 'Pembatalan tagihan ganti rugi' : 'Pembatalan kasbon',
            })),
          });
        } catch (e) {
          return err(`Jurnal pembatalan gagal: ${e.message}`, 500, origin);
        }
        const res = await sbFetch(env, `/employee_loans?id=eq.${id}&status=eq.active`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ status: 'cancelled', remaining_amount: 0, updated_at: new Date().toISOString() }),
        });
        if (!res.ok || !asArray(res.data).length) {
          // Baris jurnal ikut terhapus (ON DELETE CASCADE).
          const del = await sbFetch(env, `/journal_entries?id=eq.${reversalJe}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          const leftover = del.ok ? '' : ` Jurnal pembalik (${isGantiRugi(loan) ? MEMO_KASBON.batal_ganti_rugi : MEMO_KASBON.batal}, ${tanggal}) GAGAL dihapus — hapus manual di Keuangan → Jurnal.`;
          return err(`Gagal membatalkan kasbon — kasbon baru saja berubah.${leftover}`, 409, origin);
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
        // Kiriman ulang (respons hilang) dicek PALING DULU: pelunasan penuh membuat kasbon
        // 'paid_off', dan kiriman ulangnya tidak boleh terbaca "Kasbon tidak aktif".
        const clientRef = body.client_ref ?? null;
        if (clientRef !== null && !isUuid(clientRef)) return err('client_ref tidak valid', 400, origin);
        const findRepayment = async () => {
          const r = await sbFetch(env, `/employee_loan_repayments?client_ref=eq.${clientRef}&select=id,loan_id,je_id,employee_loans(remaining_amount)&limit=1`);
          return r.ok ? { row: asArray(r.data)[0] || null } : { error: true };
        };
        const asDuplicate = (row, warnings = []) => ok({
          loan_id: row.loan_id, remaining_amount: Number(row.employee_loans?.remaining_amount ?? loan.remaining_amount),
          journal_entry_id: row.je_id, duplicate: true, warnings,
        }, origin);
        if (clientRef) {
          const dup = await findRepayment();
          if (dup.error) return err('Gagal memeriksa pelunasan yang sama — coba lagi', 503, origin);
          if (dup.row) return asDuplicate(dup.row);
        }
        if (loan.status !== 'active') return err('Kasbon tidak aktif', 409, origin);
        const amount = toAmount(body.amount, { allowZero: false });
        if (amount === null || Math.round(amount) > Number(loan.remaining_amount)) {
          return err(`Nominal pelunasan harus 1 sampai ${Number(loan.remaining_amount)}`, 400, origin);
        }
        const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
        if (!isIsoDate(tanggal) || tanggal > todayWib()) return err('Tanggal pelunasan tidak valid', 400, origin);
        // Pelunasan sebelum uangnya dicairkan = piutang kasbon minus di neraca tanggal itu.
        const disbursedOn = String(loan.journal_entries?.tanggal || wibDay(loan.created_at) || '').slice(0, 10);
        if (disbursedOn && tanggal < disbursedOn) return err(`Tanggal pelunasan tidak boleh sebelum tanggal pencairan (${disbursedOn})`, 400, origin);
        const closed = await findClosedPeriod(sbFetch, env, tanggal);
        if (closed) return err(closedPeriodMessage(closed, 'mencatat pelunasan'), 422, origin);
        let kasKode;
        try { kasKode = await resolveCashCoa(sbFetch, env, body.account_id); } catch (e) { return err(e.message, 400, origin); }

        let jeId;
        try {
          jeId = await createJournalEntry(sbFetch, env, {
            tanggal,
            memo: isGantiRugi(loan) ? MEMO_KASBON.lunas_ganti_rugi : MEMO_KASBON.lunas,
            source_type: 'employee_loan',
            source_id: id,
            created_by: actor,
            lines: [
              { coa_kode: kasKode, debit: Math.round(amount), kredit: 0, keterangan: isGantiRugi(loan) ? 'Pelunasan tagihan ganti rugi' : 'Pelunasan kasbon' },
              { coa_kode: '1-1500', debit: 0, kredit: Math.round(amount), keterangan: isGantiRugi(loan) ? 'Tagihan ganti rugi karyawan' : 'Piutang kasbon karyawan' },
            ],
          });
        } catch (e) {
          return err(`Jurnal pelunasan gagal: ${e.message}`, 500, origin);
        }
        const args = {
          p_loan_id: id, p_amount: Math.round(amount), p_tanggal: tanggal, p_account_id: body.account_id,
          p_je_id: jeId, p_note: cleanText(body.note, 300), p_actor: actor,
        };
        // Overload 8 argumen (migrasi 20261010070157): client_ref dobel ditolak di transaksi yang
        // sama dengan pemotongan sisa. Tanpa client_ref (klien lama) → versi 7 argumen.
        if (clientRef) args.p_client_ref = clientRef;
        try {
          const sisa = await sbRpc(sbFetch, env, 'hr_loan_apply_repayment', args);
          return ok({ loan_id: id, remaining_amount: Number(sisa), journal_entry_id: jeId }, origin);
        } catch (e) {
          // Baris jurnal ikut terhapus (ON DELETE CASCADE).
          const del = await sbFetch(env, `/journal_entries?id=eq.${jeId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
          const leftover = del.ok ? '' : `Jurnal pelunasan (${isGantiRugi(loan) ? MEMO_KASBON.lunas_ganti_rugi : MEMO_KASBON.lunas}, ${tanggal}) GAGAL dihapus — hapus manual di Keuangan → Jurnal.`;
          if (e.code === '23505' && clientRef) {
            const dup = await findRepayment();
            if (dup.row) return asDuplicate(dup.row, leftover ? [leftover] : []);
          }
          return err(`Pelunasan gagal dicatat: ${e.message}${leftover ? ` ${leftover}` : ''}`, 422, origin);
        }
      }
      return err('Endpoint kasbon tidak ditemukan', 404, origin);
    }

    return err('Endpoint HR tidak ditemukan', 404, origin);
  }

  return { handleHr };
}
