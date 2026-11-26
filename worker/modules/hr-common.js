/**
 * Helper bersama modul HR, payroll, dan absensi.
 *
 * MODEL IZIN (eksak)
 * `hasPermission` di worker/index.js memberi izin anak kepada pemegang izin
 * induknya (satu level), mengikuti peta CHILD_IMPLIES_PARENT. Untuk HR itu
 * berbahaya: `hr:payroll_view` (lihat rekap) dulu otomatis memberi
 * `hr:payroll_process` (kunci & bayar gaji), dan `absensi:view` (lihat absensi
 * diri) memberi `absensi:manage_all`. Modul HR karena itu memakai pengecekan
 * eksak di sini:
 *
 *   - 'all'                 → admin, semua boleh
 *   - kunci persis          → boleh
 *   - kunci modul polos     → boleh ('hr', 'absensi' = akses penuh model izin
 *                             lama; pohon User Manager sekarang tidak bisa lagi
 *                             menghasilkan kunci polos, jadi ini murni warisan)
 *
 * Nama role TIDAK pernah dipakai sebagai izin. Dulu `user.role === 'cs'`
 * meloloskan akun apa pun yang role-nya bernama cs — termasuk akun tanpa role,
 * karena nama role jatuh ke 'cs' sebagai default.
 */

export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const MS_PER_DAY = 86400000;

// ── Izin ──────────────────────────────────────────────────────────────────

export function permList(user) {
  return Array.isArray(user?.permissions) ? user.permissions : [];
}

export function isAdmin(user) {
  return permList(user).includes('all');
}

export function hasExactPerm(user, key) {
  const perms = permList(user);
  if (perms.includes('all') || perms.includes(key)) return true;
  const idx = key.indexOf(':');
  return idx > 0 && perms.includes(key.slice(0, idx));
}

/** Kapabilitas HR & payroll untuk satu sesi */
export function hrCaps(user) {
  const employeeManage = hasExactPerm(user, 'hr:employee_manage');
  const payrollProcess = hasExactPerm(user, 'hr:payroll_process');
  // Memproses payroll tanpa bisa melihatnya tidak masuk akal — process ⇒ view.
  const payrollView = payrollProcess || hasExactPerm(user, 'hr:payroll_view');
  const leaveManage = hasExactPerm(user, 'hr:leave_manage');
  const overtimeManage = hasExactPerm(user, 'hr:overtime_manage');
  const loanManage = hasExactPerm(user, 'hr:loan_manage');
  const view = employeeManage || hasExactPerm(user, 'hr:view');
  return {
    admin: isAdmin(user),
    selfId: user?.userId || null,
    // Data sensitif profil (KTP, alamat, rekening, gaji) hanya untuk pengelola data karyawan.
    sensitive: employeeManage,
    view,
    employeeManage,
    payrollView,
    payrollProcess,
    leaveManage,
    overtimeManage,
    loanManage,
    // Daftar nama karyawan (tanpa data sensitif) dibutuhkan semua pengelola HR
    // untuk memilih karyawan di form cuti, SPKL, kasbon.
    directory: view || payrollView || leaveManage || overtimeManage || loanManage,
  };
}

/** Kapabilitas absensi untuk satu sesi */
export function attendanceCaps(user) {
  const editClock = hasExactPerm(user, 'absensi:edit_clock');
  const manage = editClock || hasExactPerm(user, 'absensi:manage_all');
  return {
    admin: isAdmin(user),
    selfId: user?.userId || null,
    manage,
    editClock,
    // Impor XLS mesin saja — tanpa koreksi, mapping, kalender (keputusan pemilik 9 Okt 2026).
    import: manage || hasExactPerm(user, 'absensi:import'),
    self: manage || hasExactPerm(user, 'absensi:view'),
  };
}

// ── Validasi input ────────────────────────────────────────────────────────

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === 'string' && RE_UUID.test(value);
}

/** 'YYYY-MM-DD' yang benar-benar ada di kalender (menolak 2026-02-31) */
export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** '' / null / undefined / spasi → null; selain itu string yang sudah di-trim */
export function cleanText(value, maxLength = 500) {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.length > maxLength ? s.slice(0, maxLength) : s;
}

/** Angka finite ≥ min, atau null kalau tidak valid */
export function toAmount(value, { min = 0, allowZero = true } = {}) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min) return null;
  if (!allowZero && n === 0) return null;
  return n;
}

// ── Kuota cuti (keputusan pemilik 28 Okt 2026) ───────────────────────────
// 1 hari per bulan = 12 setahun. Aturannya mulai Oktober 2026, jadi kuota 2026 paling banyak 3
// (Okt–Des). Tiap Januari semua kembali 12 dan sisa tahun lalu hangus (fungsi DB
// hr_leave_quota_annual_reset, dipanggil cron). Pekerja harian (no work no pay): 0.
export const KUOTA_CUTI_SETAHUN = 12;
const KUOTA_CUTI_MULAI = '2026-10';

/**
 * Kuota awal profil baru: sisa bulan tahun berjalan sejak bulan masuk (masuk November = 2).
 * Tanpa tanggal masuk = mulai bulan ini; masuk sebelum tahun ini = setahun penuh.
 */
export function kuotaCutiAwal({ joinDate = null, today, harian = false } = {}) {
  if (harian) return 0;
  const tahun = String(today).slice(0, 4);
  const masuk = joinDate ? String(joinDate).slice(0, 7) : String(today).slice(0, 7);
  let mulai = masuk > `${tahun}-01` ? masuk : `${tahun}-01`;
  if (mulai < KUOTA_CUTI_MULAI) mulai = KUOTA_CUTI_MULAI;
  return Math.max(0, 13 - Number(mulai.slice(5, 7)));
}

/**
 * Cron (tiap 5 menit, `scheduled` di index.js): sepanjang Januari WIB, mulai 2027, isi ulang kuota
 * cuti tahun itu. Fungsi DB mengklaim tahunnya sekali — panggilan berikutnya dilewati, jadi
 * kegagalan satu putaran diulang putaran berikutnya. Tidak pernah melempar.
 */
export async function runLeaveQuotaReset({ sbFetch, env, today = todayWib() }) {
  if (today < '2027-01-01' || today.slice(5, 7) !== '01') return null;
  const res = await sbFetch(env, '/rpc/hr_leave_quota_annual_reset', {
    method: 'POST',
    body: JSON.stringify({ p_year: Number(today.slice(0, 4)), p_quota: KUOTA_CUTI_SETAHUN }),
  }).catch(e => ({ ok: false, error: e?.message || String(e) }));
  if (!res.ok) console.warn('[kuota-cuti] reset tahunan gagal', res.status || '', res.error || '');
  return res.ok ? res.data : null;
}

// ── Tanggal WIB ───────────────────────────────────────────────────────────

export function todayWib(now = Date.now()) {
  return new Date(now + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export function monthWib(now = Date.now()) {
  return todayWib(now).slice(0, 7);
}

/** Awal hari WIB dalam ISO UTC — batas bawah filter punch_time */
export function wibDayStartUtc(date) {
  return new Date(`${date}T00:00:00+07:00`).toISOString();
}

export function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Bulan 'YYYY-MM' → { from, to (inklusif), toExclusive } */
export function monthBounds(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(last).padStart(2, '0')}`;
  return { from, to, toExclusive: addDays(to, 1) };
}

/**
 * Terima 'HH:MM' (dipasangkan dengan tanggal, dianggap WIB) atau ISO lengkap.
 * Mengembalikan ISO UTC, atau null kalau tidak valid. String tanpa zona waktu
 * selalu dibaca sebagai WIB — Worker berjalan di UTC, jadi tanpa ini jam
 * bergeser 7 jam.
 */
export function parseWibTimestamp(value, date) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  let iso;
  if (/^\d{1,2}:\d{2}$/.test(s)) {
    if (!isIsoDate(date)) return null;
    const [h, mi] = s.split(':').map(Number);
    if (h > 23 || mi > 59) return null;
    iso = `${date}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00+07:00`;
  } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
    iso = `${s.replace(' ', 'T')}+07:00`;
  } else {
    iso = s;
  }
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

// ── PostgREST ─────────────────────────────────────────────────────────────

export function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/** Pesan error PostgREST yang aman ditampilkan */
export function sbErrorMessage(res, fallback) {
  const d = res?.data;
  const msg = d && typeof d === 'object' ? (d.message || d.hint || d.details) : null;
  return msg ? String(msg).slice(0, 300) : fallback;
}

/**
 * Ambil SEMUA baris, melewati batas `max_rows` PostgREST (default Supabase 1000).
 *
 * Tanpa ini query `limit=20000` diam-diam terpotong di 1000 baris, dan untuk
 * payroll itu berarti hari yang lognya terpotong terbaca sebagai mangkir.
 * `path` WAJIB memuat `order=` dengan penentu unik (mis. `,id.asc`) supaya
 * halaman tidak saling tumpang tindih. Offset dimajukan sebanyak baris yang
 * benar-benar diterima, jadi tetap benar walaupun max_rows server < pageSize.
 */
export async function sbFetchAll(sbFetch, env, path, { pageSize = 1000, maxRows = 200000 } = {}) {
  if (!/[?&]order=/.test(path)) throw new Error('sbFetchAll butuh order= yang stabil');
  const rows = [];
  let offset = 0;
  while (offset < maxRows) {
    const sep = path.includes('?') ? '&' : '?';
    const res = await sbFetch(env, `${path}${sep}offset=${offset}&limit=${pageSize}`, {
      headers: { Prefer: 'count=exact' },
    });
    if (!res.ok) return { ok: false, status: res.status, data: rows, error: sbErrorMessage(res, 'Gagal memuat data') };
    const page = asArray(res.data);
    rows.push(...page);
    if (!page.length) break;
    offset += page.length;
    const range = typeof res.headers?.get === 'function' ? res.headers.get('content-range') : null;
    const total = range && range.includes('/') ? Number(range.split('/')[1]) : NaN;
    if (Number.isFinite(total) ? offset >= total : page.length < pageSize) break;
  }
  return { ok: true, data: rows, truncated: offset >= maxRows };
}

/** Panggil fungsi RPC; lempar Error berisi pesan dari Postgres kalau gagal */
export async function sbRpc(sbFetch, env, fn, args) {
  const res = await sbFetch(env, `/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args || {}) });
  if (!res.ok) {
    const e = new Error(sbErrorMessage(res, `RPC ${fn} gagal`));
    e.status = res.status;
    e.code = res.data?.code || null;
    throw e;
  }
  return res.data;
}

/**
 * Catat riwayat perubahan HR. Gagal mencatat tidak membatalkan aksi utama
 * (datanya sudah tersimpan), tapi pemanggil diberi tahu lewat nilai balik
 * supaya bisa menampilkan warning.
 */
export async function logHrAudit(sbFetch, env, {
  entity, entityId = null, employeeId = null, action, actorId = null,
  before = null, after = null, note = null,
}) {
  const res = await sbFetch(env, '/hr_audit_log', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      entity,
      entity_id: isUuid(entityId) ? entityId : null,
      employee_id: isUuid(employeeId) ? employeeId : null,
      action,
      actor_id: isUuid(actorId) ? actorId : null,
      before,
      after,
      note: cleanText(note, 1000),
    }),
  }).catch(() => ({ ok: false }));
  return Boolean(res?.ok);
}

/**
 * Payroll dengan status tertentu yang beririsan dengan [from, to].
 *
 * `by: 'attendance'` (bawaan) mencocokkan RENTANG ABSENSI yang tersimpan (`att_start/att_end`,
 * gaji bulanan dibayar tgl 25: 26 bulan lalu s/d 25 bulan ini); payroll tanpa rentang itu
 * (lama/draft) memakai periodenya. Dipakai untuk cuti, SPKL, koreksi, log mesin.
 * `by: 'any'` = rentang absensi ATAU periode gaji — untuk perubahan yang juga menggeser
 * prorata gaji (kalender, tanggal masuk/keluar).
 * Dengan `employeeId`, hanya payroll yang memuat slip karyawan itu.
 * `semua: true` = tanpa batas 50 baris (rentang panjang, mis. libur nasional setahun: payroll
 * mingguan saja 52).
 * `ok: false` berarti pengecekan gagal — pemanggil harus menolak aksinya
 * (fail-closed), bukan menganggap tidak ada payroll.
 */
export async function findPayrollsCovering(sbFetch, env, { from, to, employeeId = null, statuses = ['paid'], by = 'attendance', semua = false }) {
  const inner = employeeId
    ? `,payroll_items!inner(employee_id)&payroll_items.employee_id=eq.${employeeId}`
    : '';
  const period = `period_start.lte.${to},period_end.gte.${from}`;
  const overlap = by === 'any'
    ? `or=(and(${period}),and(att_start.lte.${to},att_end.gte.${from}))`
    : `or=(and(att_start.is.null,${period}),and(att_start.lte.${to},att_end.gte.${from}))`;
  // Payroll yang mulai dibayar sebagian (status DB masih 'finalized', mulai_dibayar_at terisi)
  // diperlakukan 'paid': perubahan di rentangnya ditolak, tidak ditandai basi (26 Nov 2026).
  const dbStatuses = statuses.includes('paid') && !statuses.includes('finalized') ? [...statuses, 'finalized'] : statuses;
  const path = `/payrolls?status=in.(${dbStatuses.join(',')})&${overlap}`
    + `&select=id,status,pay_cycle,period_start,period_end,att_start,att_end,stale_since,mulai_dibayar_at${inner}`;
  const rapikan = (rows) => asArray(rows)
    .map(p => (p.status === 'finalized' && p.mulai_dibayar_at ? { ...p, status: 'paid', dibayar_sebagian: true } : p))
    .filter(p => statuses.includes(p.status));
  if (semua) {
    const all = await sbFetchAll(sbFetch, env, `${path}&order=period_start.asc,id.asc`);
    return { ok: all.ok && !all.truncated, rows: all.ok ? rapikan(all.data) : [] };
  }
  const res = await sbFetch(env, `${path}&order=period_start.asc&limit=50`);
  return { ok: res.ok, rows: res.ok ? rapikan(res.data) : [] };
}

/**
 * Tandai payroll 'finalized' sebagai basi: ada perubahan (cuti, SPKL, koreksi, log mesin, data
 * karyawan, kalender) sesudah finalisasi. Bayar ditolak sampai difinalisasi ulang — dulu cukup
 * warning, dan gaji yang dibayar tidak memuat perubahannya. Alasan pertama yang dipertahankan.
 * Mengembalikan payroll yang baru ditandai; `ok: false` = gagal menandai (pemanggil menolak).
 */
export async function markPayrollsStale(sbFetch, env, rows, reason) {
  const ids = asArray(rows).filter(p => p?.status === 'finalized' && !p.stale_since).map(p => p.id).filter(isUuid);
  if (!ids.length) return { ok: true, rows: [] };
  const res = await sbFetch(env, `/payrolls?id=in.(${ids.join(',')})&status=eq.finalized&stale_since=is.null`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ stale_since: new Date().toISOString(), stale_reason: String(reason || 'Ada perubahan data').slice(0, 300) }),
  });
  return { ok: res.ok, rows: res.ok ? asArray(res.data) : [] };
}

export function payrollPeriodLabel(p) {
  return `${p.pay_cycle === 'weekly' ? 'mingguan' : 'bulanan'} ${p.period_start} s/d ${p.period_end}`;
}

// ── Keuangan ──────────────────────────────────────────────────────────────

/**
 * Periode tutup buku yang memuat `tanggal`, atau null.
 *
 * Fail-closed: kalau pengecekannya sendiri gagal, yang dikembalikan objek
 * `{ check_failed: true }` (truthy) sehingga pemanggil — yang semuanya
 * berbentuk `if (closed) return err(...)` — ikut menolak aksinya. Tidak ada
 * trigger DB yang menjaga closed_periods; pengecekan ini satu-satunya pagar
 * sebelum jurnal diposting atau dihapus.
 */
export async function findClosedPeriod(sbFetch, env, tanggal) {
  const { ok, data } = await sbFetch(
    env,
    `/closed_periods?period_start=lte.${tanggal}&period_end=gte.${tanggal}&select=period_start,period_end&limit=1`,
  );
  if (!ok) return { check_failed: true };
  return asArray(data)[0] || null;
}

export function closedPeriodMessage(cp, what = 'posting') {
  if (cp?.check_failed) return `Gagal memeriksa periode tutup buku — ${what} dibatalkan, coba lagi sebentar lagi.`;
  return `Periode ${cp.period_start} s/d ${cp.period_end} sudah ditutup — tidak bisa ${what} ke dalamnya. Buka kembali periode dulu dari menu Tutup Buku.`;
}

/**
 * account_id (tabel accounts) → kode COA kas/bank yang tertaut.
 * TIDAK ada fallback ke "akun pertama": dulu query tanpa order dipakai sebagai
 * cadangan, sehingga gaji yang dibayar dari BCA bisa terbukukan ke Kas Kecil.
 */
export async function resolveCashCoa(sbFetch, env, accountId) {
  if (!isUuid(accountId)) throw new Error('Pilih akun kas/bank sumber dana');
  const { ok, data } = await sbFetch(
    env,
    `/chart_of_accounts?linked_account_id=eq.${accountId}&is_header=eq.false&select=id,kode&order=kode.asc&limit=1`,
  );
  const coa = ok ? asArray(data)[0] : null;
  if (!coa?.kode) throw new Error('Akun kas/bank ini belum tertaut ke COA — tautkan dulu di Keuangan');
  return coa.kode;
}
