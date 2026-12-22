// Uji handler HR, payroll, dan absensi terhadap PostgREST palsu.
//   node scripts/test-hr-handlers.mjs
//
// Fokusnya jalur yang tidak bisa dibuktikan oleh tes perhitungan murni:
// gate izin, pemisahan tugas, klaim status bersyarat, dan KOMPENSASI saat
// langkah di tengah gagal (jurnal, RPC). Setiap balasan DB dikendalikan
// per tes, jadi kegagalan bisa disuntikkan di titik mana pun.
import assert from 'node:assert/strict';
import { createPayrollHandler } from '../worker/modules/payroll-handler.js';
import { createHrHandler } from '../worker/modules/hr-handler.js';
import { createAttendanceHandler, createAdmsPushHandler } from '../worker/modules/attendance-handler.js';
import { runLeaveQuotaReset, findPayrollsCovering } from '../worker/modules/hr-common.js';
import { liburNasional, TAHUN_LIBUR_NASIONAL } from '../worker/modules/libur-nasional.js';

// ── Perlengkapan ─────────────────────────────────────────────────────────

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ORIGIN = 'https://app.test';
const ENV = {};
const LOCK_MS = 5 * 60 * 1000;

/**
 * PostgREST palsu. `routes` = [method, awalan path, balasan | fn(call)].
 * Rute dicocokkan berurutan — taruh awalan yang lebih panjang lebih dulu.
 * Balasan fn yang mengembalikan undefined diteruskan ke rute berikutnya.
 * Tanpa rute yang cocok: sukses dengan data kosong.
 */
function fakeDb(routes = []) {
  const calls = [];
  async function sbFetch(_env, path, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    let body;
    try { body = opts.body ? JSON.parse(opts.body) : undefined; } catch { body = opts.body; }
    const call = { method, path, body };
    calls.push(call);
    for (const [m, prefix, reply] of routes) {
      if (m !== method || !path.startsWith(prefix)) continue;
      const out = typeof reply === 'function' ? await reply(call) : reply;
      if (out === undefined) continue;
      return { ok: true, status: 200, headers: new Headers(), data: [], ...out };
    }
    return { ok: true, status: 200, headers: new Headers(), data: [] };
  }
  const find = (method, prefix) => calls.filter(c => c.method === method && c.path.startsWith(prefix));
  const exact = (method, path) => calls.filter(c => c.method === method && c.path === path);
  return { sbFetch, calls, find, exact };
}

const deps = (sbFetch) => ({
  sbFetch,
  ok: (data) => ({ status: 200, data }),
  err: (message, status = 400) => ({ status, message }),
  respond: (data, status = 200) => ({ status, data }),
});

function req(method, body, { path = '/', headers = {} } = {}) {
  return {
    method,
    url: `https://api.test${path}`,
    headers: new Headers(headers),
    json: async () => {
      if (body === undefined) throw new SyntaxError('Unexpected end of JSON input');
      return JSON.parse(JSON.stringify(body));
    },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body ?? '')),
  };
}

const fail = (message = 'db down', status = 500) => ({ ok: false, status, data: { message } });

const ADMIN = { userId: uid(1), permissions: ['all'] };
const PAYROLL_MGR = { userId: uid(2), permissions: ['hr:payroll_process'] };
const PAYROLL_VIEWER = { userId: uid(3), permissions: ['hr:payroll_view'] };
const LEAVE_MGR = { userId: uid(4), permissions: ['hr:leave_manage'] };
const LEAVE_MGR_2 = { userId: uid(14), permissions: ['hr:leave_manage'] };
const LOAN_MGR = { userId: uid(5), permissions: ['hr:loan_manage'] };
const STAFF = { userId: uid(6), permissions: ['absensi:view'] };
const CS_NO_PERM = { userId: uid(7), role: 'cs', permissions: [] };
const ATT_MGR = { userId: uid(8), permissions: ['absensi:manage_all'] };

const P = uid(100);
const JE_OLD = uid(200);
const JE_NEW = uid(201);
const JE_PAY = uid(202);
const EMP = uid(300);
const EMP_2 = uid(301);
const ACC = uid(400);
const LEAVE = uid(500);

const COA = { '5-4001': uid(901), '2-1004': uid(902), '1-1500': uid(903), '1-1002': uid(904), '5-2004': uid(905) };
const coaByKode = ({ path }) => {
  const m = path.match(/kode=in\.\(([^)]*)\)/);
  const kodes = m ? m[1].split(',') : [];
  return { data: kodes.filter(k => COA[k]).map(k => ({ id: COA[k], kode: k })) };
};

const SETTINGS_ROW = {
  id: 1,
  overtime_rate_per_hour: 20000,
  payroll_workdays_per_week: 6,
  attendance_start_time: '08:00',
  attendance_grace_minutes: 0,
  attendance_late_deduction_per_minute: 0,
  attendance_absence_consumes_leave: true,
  attendance_punctual_reward: 0,
  attendance_punctual_min_days: 1,
  payroll_max_deduction_pct: 50,
  overtime_max_hours_per_day: 4,
};
// Periode lampau supaya tes tidak bergantung tanggal hari ini.
const JAN_2020 = { pay_cycle: 'monthly', month: 1, year: 2020 };
const EMPLOYEE = {
  id: EMP, user_id: null, nama: 'Karyawan Uji', basic_salary: 3000000, allowance: 0,
  pay_cycle: 'monthly', join_date: '2019-01-01', exit_date: null, leave_quota: 12,
};
const PREV_FINALIZED = { id: P, status: 'finalized', je_id: JE_OLD, paid_je_id: null, updated_at: '2020-02-01T00:00:00.000Z' };

/** Rute yang dibutuhkan loadInputs + jurnal; sisanya (kasbon, log, dll.) kosong. */
const payrollInputRoutes = () => [
  ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
  ['GET', '/employee_profiles?select=*', { data: [EMPLOYEE] }],
  ['GET', '/chart_of_accounts?kode=in.', coaByKode],
  ['POST', '/payroll_items', { data: [{ id: uid(600), employee_id: EMP }] }],
];

// ── Payroll: finalisasi ──────────────────────────────────────────────────

{
  // Periode baru, semua lancar → terjurnal & terkunci
  const db = fakeDb([
    ...payrollInputRoutes(),
    ['POST', '/payrolls', { data: [{ id: P, status: 'draft' }] }],
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, { data: [{ id: P, status: 'finalized', je_id: JE_NEW }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 201, res.message);
  assert.equal(res.data.journal_entry_id, JE_NEW);
  const lines = db.find('POST', '/journal_lines')[0].body;
  assert.deepEqual(lines.map(l => [l.coa_id, l.debit, l.kredit]), [
    [COA['5-4001'], 3000000, 0],
    [COA['2-1004'], 0, 3000000],
  ], 'beban gaji diakui: Dr Biaya Gaji / Cr Hutang Gaji');
  const fin = db.find('PATCH', `/payrolls?id=eq.${P}&status=eq.draft`)[0].body;
  assert.equal(fin.status, 'finalized');
  assert.equal(fin.je_id, JE_NEW);
  assert.equal(fin.finalized_by, PAYROLL_MGR.userId);
  assert.equal(db.find('POST', '/rpc/hr_payroll_restore_deductions').length, 0, 'run baru tidak perlu memulihkan apa pun');
  assert.ok(res.data.items.every(it => !('_loan_plan' in it) && !('attendance_details' in it)), 'field internal tidak bocor ke respons');
  const created = db.find('POST', '/payrolls')[0].body;
  assert.equal(created.status, 'draft', 'header baru dibuat sebagai kunci proses');
}

{
  // Periode baru, jurnal gagal → rollback penuh, tidak pernah 'finalized'
  const db = fakeDb([
    ...payrollInputRoutes(),
    ['POST', '/payrolls', { data: [{ id: P, status: 'draft' }] }],
    ['POST', '/journal_entries', fail('journal down')],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 500);
  assert.match(res.message, /Jurnal payroll gagal dibuat/);
  assert.doesNotMatch(res.message, /Pembersihan tidak tuntas/);
  assert.equal(db.find('POST', '/rpc/hr_payroll_restore_deductions').length, 1, 'potongan run ini dipulihkan');
  assert.equal(db.exact('DELETE', `/payroll_items?payroll_id=eq.${P}`).length, 1, 'rincian dihapus');
  assert.equal(db.exact('DELETE', `/payrolls?id=eq.${P}`).length, 1, 'header baru dihapus');
  assert.ok(!db.calls.some(c => c.method === 'PATCH' && c.body?.status === 'finalized'), 'tidak pernah terkunci tanpa jurnal');
}

{
  // Finalisasi ulang lancar → run lama dibongkar (potongan, jurnal, rincian) lalu dibangun ulang
  const db = fakeDb([
    ['GET', '/payrolls?pay_cycle=', { data: [PREV_FINALIZED] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...PREV_FINALIZED, status: 'draft' }] }],
    ...payrollInputRoutes(),
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, { data: [{ id: P, status: 'finalized', je_id: JE_NEW }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 201, res.message);
  assert.equal(db.find('POST', '/rpc/hr_payroll_restore_deductions').length, 1);
  assert.equal(db.exact('DELETE', `/journal_entries?id=eq.${JE_OLD}`).length, 1, 'jurnal lama dihapus');
  assert.equal(db.exact('DELETE', `/payroll_items?payroll_id=eq.${P}`).length, 1, 'rincian lama dihapus');
  const audit = db.find('POST', '/hr_audit_log').map(c => c.body.action);
  assert.ok(audit.includes('refinalize'));
}

{
  // Finalisasi ulang, pemulihan potongan run lama gagal → run lama tetap utuh
  const db = fakeDb([
    ['GET', '/payrolls?pay_cycle=', { data: [PREV_FINALIZED] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...PREV_FINALIZED, status: 'draft' }] }],
    ['POST', '/rpc/hr_payroll_restore_deductions', fail('could not obtain lock')],
    ...payrollInputRoutes(),
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 500);
  assert.equal(db.find('POST', '/rpc/hr_payroll_restore_deductions').length, 1,
    'kompensasi tidak boleh memanggil restore lagi — itu membongkar potongan run lama yang masih sah');
  assert.equal(db.find('DELETE', '/journal_').length, 0, 'jurnal lama tidak disentuh');
  const back = db.exact('PATCH', `/payrolls?id=eq.${P}&status=eq.draft`).at(-1)?.body;
  assert.equal(back?.status, 'finalized', 'status dikembalikan ke semula');
  assert.ok(!db.calls.some(c => c.method === 'PATCH' && c.path.startsWith('/payrolls') && c.body && 'je_id' in c.body && c.body.je_id === null),
    'tautan jurnal lama tidak diputus');
}

{
  // Finalisasi ulang, jurnal lama gagal dihapus → tetap tertaut supaya percobaan berikutnya menghapusnya
  const db = fakeDb([
    ['GET', '/payrolls?pay_cycle=', { data: [PREV_FINALIZED] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...PREV_FINALIZED, status: 'draft' }] }],
    ['DELETE', `/journal_entries?id=eq.${JE_OLD}`, fail('locked')],
    ...payrollInputRoutes(),
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 500);
  assert.match(res.message, /jurnal payroll lama/);
  const mark = db.exact('PATCH', `/payrolls?id=eq.${P}`).at(-1)?.body;
  assert.equal(mark?.status, 'draft');
  assert.equal(mark?.je_id, JE_OLD, 'jurnal lama yang masih ada tidak boleh jadi yatim');
  assert.ok(new Date(mark.updated_at).getTime() < Date.now() - LOCK_MS, 'kunci dilepas supaya bisa langsung diulang');
}

{
  // Periode yang sedang diproses request lain (draft segar) → 409, tidak menyentuh apa pun
  const db = fakeDb([
    ['GET', '/payrolls?pay_cycle=', { data: [{ ...PREV_FINALIZED, status: 'draft', je_id: null, updated_at: new Date().toISOString() }] }],
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 409);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

// ── Payroll: izin ────────────────────────────────────────────────────────

{
  const db = fakeDb();
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  assert.equal((await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_VIEWER)).status, 403,
    'lihat rekap gaji tidak otomatis boleh mengunci gaji');
  assert.equal((await handlePayroll(req('POST', { account_id: ACC }), ENV, ORIGIN, `${P}/pay`, PAYROLL_VIEWER)).status, 403);
  assert.equal((await handlePayroll(req('PUT', { overtime_rate: 1 }), ENV, ORIGIN, 'settings', PAYROLL_VIEWER)).status, 403);
  assert.equal((await handlePayroll(req('GET'), ENV, ORIGIN, 'periods', STAFF)).status, 403);
  assert.equal(db.calls.length, 0, 'ditolak sebelum menyentuh DB');
}

{
  // Slip Saya: hanya slip milik profil sendiri, hanya yang sudah final
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, nama: 'Saya' }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('GET'), ENV, ORIGIN, 'my', STAFF);
  assert.equal(res.status, 200);
  const q = db.find('GET', '/payroll_items')[0].path;
  assert.match(q, new RegExp(`employee_id=eq\\.${EMP}`));
  assert.match(q, /payrolls\.status=in\.\(finalized,paid\)/);
}

// ── Payroll: bayar ───────────────────────────────────────────────────────

const FINALIZED_ROW = {
  id: P, status: 'finalized', total_amount: 3000000, period_start: '2020-01-01', period_end: '2020-01-31',
  pay_cycle: 'monthly', je_id: JE_OLD, paid_je_id: null, paid_at: null, updated_at: '2020-02-01T00:00:00.000Z',
};
const payRoutes = (extra = []) => [
  ['GET', `/payrolls?id=eq.${P}&select=`, { data: [FINALIZED_ROW] }],
  ...extra,
];
const PAY_BODY = { account_id: ACC, tanggal: '2020-02-05' };

{
  // Tanpa akun sumber dana → ditolak, tidak ada fallback ke "akun pertama"
  const db = fakeDb(payRoutes());
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', { tanggal: '2020-02-05' }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 400);
  assert.match(res.message, /akun kas\/bank/i);
  assert.equal(db.find('PATCH', '/payrolls').length, 0);
  assert.equal(db.find('GET', '/chart_of_accounts').length, 0);
}

{
  // Akun belum tertaut ke COA → ditolak
  const db = fakeDb(payRoutes());
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 400);
  assert.match(res.message, /belum tertaut/);
  assert.equal(db.find('PATCH', '/payrolls').length, 0);
}

{
  // Klaim finalized → paid kalah balapan → 409 tanpa jurnal
  const db = fakeDb(payRoutes([
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [] }],
  ]));
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 409);
  assert.equal(db.find('POST', '/journal_entries').length, 0, 'bayar dobel tidak membuat jurnal kedua');
}

{
  // Bayar lancar → Dr Hutang Gaji / Cr akun yang dipilih, jurnal tertaut
  const db = fakeDb(payRoutes([
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...FINALIZED_ROW, status: 'paid' }] }],
    ['POST', '/journal_entries', { data: [{ id: JE_PAY }] }],
    ['PATCH', `/payrolls?id=eq.${P}`, { data: [{ ...FINALIZED_ROW, status: 'paid', paid_je_id: JE_PAY }] }],
  ]));
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.journal_entry_id, JE_PAY);
  const lines = db.find('POST', '/journal_lines')[0].body;
  assert.deepEqual(lines.map(l => [l.coa_id, l.debit, l.kredit]), [
    [COA['2-1004'], 3000000, 0],
    [COA['1-1002'], 0, 3000000],
  ]);
  assert.equal(db.find('POST', '/journal_entries')[0].body.tanggal, '2020-02-05');
  const claim = db.find('PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`)[0].body;
  assert.equal(claim.paid_account_id, ACC);
  assert.equal(claim.paid_by, PAYROLL_MGR.userId);
  assert.equal(claim.paid_at, '2020-02-05T05:00:00.000Z', 'paid_at = tanggal bayar yang dipilih (12.00 WIB), bukan waktu klik');
  assert.equal(db.exact('PATCH', `/payrolls?id=eq.${P}`)[0].body.paid_je_id, JE_PAY);
}

{
  // Jurnal pembayaran gagal → status kembali 'finalized'
  const db = fakeDb(payRoutes([
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...FINALIZED_ROW, status: 'paid' }] }],
    ['POST', '/journal_entries', fail()],
  ]));
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 500);
  const revert = db.find('PATCH', `/payrolls?id=eq.${P}&status=eq.paid`)[0]?.body;
  assert.equal(revert?.status, 'finalized');
  assert.equal(revert?.paid_account_id, null);
}

{
  // Tanggal bayar di masa depan / sebelum periode → ditolak
  const db = fakeDb(payRoutes());
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const early = await handlePayroll(req('POST', { ...PAY_BODY, tanggal: '2019-12-31' }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(early.status, 400);
  const future = await handlePayroll(req('POST', { ...PAY_BODY, tanggal: '2999-01-01' }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(future.status, 400);
}

{
  // Payroll basi (ada perubahan sesudah finalisasi) → bayar ditolak sampai dihitung ulang
  const db = fakeDb([
    ['GET', `/payrolls?id=eq.${P}&select=`, { data: [{ ...FINALIZED_ROW, stale_since: '2020-02-03T01:00:00.000Z', stale_reason: 'Cuti disetujui' }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 409);
  assert.match(res.message, /Hitung Ulang/);
  assert.match(res.message, /Cuti disetujui/, 'alasannya disebut');
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0, 'tidak ada klaim maupun jurnal');
}

{
  // Total nol (semua terpotong kasbon) → lunas tanpa kas keluar & tanpa jurnal, akun tidak wajib
  const db = fakeDb([
    ['GET', `/payrolls?id=eq.${P}&select=`, { data: [{ ...FINALIZED_ROW, total_amount: 0 }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, ({ body }) => ({ data: [{ ...FINALIZED_ROW, total_amount: 0, ...body }] })],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', { tanggal: '2020-02-05' }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.journal_entry_id, null);
  assert.equal(db.find('POST', '/journal_entries').length, 0);
  assert.equal(db.find('GET', '/chart_of_accounts').length, 0);
  const claim = db.find('PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`)[0].body;
  assert.equal(claim.status, 'paid');
  assert.equal(claim.paid_at, '2020-02-05T05:00:00.000Z');
}

// ── Payroll: bayar sebagian per karyawan (pemilik 26 Nov 2026) ───────────

/** Slip palsu yang bisa ditulis: klaim paid_at, tautan jurnal, dan pembacaan ulang memakai satu state. */
function slipDb(slips, payrollRow, extra = []) {
  const items = slips.map(s => ({ paid_at: null, paid_je_id: null, ...s }));
  let pr = { ...payrollRow };
  let jeCount = 0;
  const idsOf = (path) => ((path.match(/id=in\.\(([^)]*)\)/) || [])[1] || '').split(',').filter(Boolean);
  const db = fakeDb([
    ...extra,
    ['GET', `/payrolls?id=eq.${P}&select=`, () => ({ data: [pr] })],
    ['GET', `/payroll_items?payroll_id=eq.${P}`, () => ({ data: items.map(i => ({ ...i })) })],
    ['PATCH', '/payroll_items?', ({ path, body }) => {
      const ids = idsOf(path);
      let rows = path.includes('payroll_id=eq.') && !ids.length ? items : items.filter(i => ids.includes(i.id));
      if (path.includes('paid_at=is.null')) rows = rows.filter(i => !i.paid_at);
      rows.forEach(i => Object.assign(i, body));
      return { data: rows.map(i => ({ ...i })) };
    }],
    ['PATCH', `/payrolls?id=eq.${P}`, ({ path, body }) => {
      if (path.includes('mulai_dibayar_at=is.null') && pr.mulai_dibayar_at) return { data: [] };
      pr = { ...pr, ...body };
      return { data: [pr] };
    }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/journal_entries', () => ({ data: [{ id: uid(950 + ++jeCount) }] })],
  ]);
  return { db, items, payroll: () => pr };
}
const S1 = uid(901 + 60), S2 = uid(902 + 60), S3 = uid(903 + 60);
const SLIPS = [
  { id: S1, employee_id: uid(311), net_salary: 1872778 },
  { id: S2, employee_id: uid(312), net_salary: 1800000 },
  { id: S3, employee_id: uid(313), net_salary: 8147124 },
];

{
  // Bayar 2 dari 3 slip → satu jurnal sebesar dua slip itu, payroll tetap menunggu + terkunci
  const { db, items, payroll } = slipDb(SLIPS, FINALIZED_ROW);
  const res = await createPayrollHandler(deps(db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: [S1, S2] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.nominal, 3672778);
  assert.equal(res.data.sisa_slip, 1);
  assert.equal(res.data.lunas, false);
  const je = db.exact('POST', '/journal_entries')[0].body;
  assert.match(je.memo, /\(2 dari 3 karyawan\)$/);
  assert.equal(je.tanggal, '2020-02-05');
  assert.deepEqual(db.find('POST', '/journal_lines')[0].body.map(l => [l.coa_id, l.debit, l.kredit]), [
    [COA['2-1004'], 3672778, 0], [COA['1-1002'], 0, 3672778],
  ]);
  assert.deepEqual(items.map(i => Boolean(i.paid_at)), [true, true, false]);
  assert.equal(items[0].paid_je_id, uid(951));
  assert.equal(items[0].paid_at, '2020-02-05T05:00:00.000Z');
  assert.equal(payroll().status, 'finalized', 'belum lunas semua');
  assert.ok(payroll().mulai_dibayar_at, 'terkunci seperti paid');
  assert.equal(db.find('POST', '/hr_audit_log')[0].body.action, 'pay_partial');

  // Bayar sisanya (tanpa item_ids) → jurnal kedua sebesar sisa, payroll lunas
  const res2 = await createPayrollHandler(deps(db.sbFetch)).handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res2.status, 200, res2.message);
  assert.equal(res2.data.nominal, 8147124);
  assert.equal(res2.data.lunas, true);
  assert.match(db.exact('POST', '/journal_entries')[1].body.memo, /\(1 dari 3 karyawan\)$/);
  assert.equal(payroll().status, 'paid');
  assert.equal(payroll().paid_je_id, uid(952));
  assert.equal(payroll().paid_account_id, ACC);
  assert.ok(items.every(i => i.paid_at));
  assert.equal(db.find('POST', '/hr_audit_log')[1].body.action, 'pay');

  // Batal bayar → kedua jurnal dihapus, slip kembali belum dibayar, kunci dilepas
  const res3 = await createPayrollHandler(deps(db.sbFetch)).handlePayroll(req('POST', {}), ENV, ORIGIN, `${P}/unpay`, PAYROLL_MGR);
  assert.equal(res3.status, 200, res3.message);
  assert.deepEqual(db.find('DELETE', '/journal_entries?id=eq.').map(c => c.path).sort(), [`/journal_entries?id=eq.${uid(951)}`, `/journal_entries?id=eq.${uid(952)}`]);
  assert.ok(items.every(i => !i.paid_at && !i.paid_je_id));
  assert.equal(payroll().status, 'finalized');
  assert.equal(payroll().mulai_dibayar_at, null);
  assert.equal(payroll().paid_je_id, null);
}

{
  // Item tidak valid / sudah dibayar / balapan klaim
  const bad = slipDb(SLIPS, FINALIZED_ROW);
  const r1 = await createPayrollHandler(deps(bad.db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: [] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(r1.status, 400);
  const r2 = await createPayrollHandler(deps(bad.db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: ['bukan-uuid'] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(r2.status, 400);
  const sudah = slipDb([{ ...SLIPS[0], paid_at: '2020-02-04T05:00:00.000Z' }, SLIPS[1], SLIPS[2]], { ...FINALIZED_ROW, mulai_dibayar_at: '2020-02-04T05:00:00.000Z' });
  const r3 = await createPayrollHandler(deps(sudah.db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: [S1] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(r3.status, 409);
  assert.equal(sudah.db.find('POST', '/journal_entries').length, 0);

  // Klaim hanya dapat sebagian (request lain lebih dulu) → dilepas lagi, tanpa jurnal
  const race = slipDb(SLIPS, FINALIZED_ROW, [
    ['PATCH', '/payroll_items?id=in.', ({ path, body }) => (body.paid_at ? { data: [{ id: S1 }] } : undefined)],
  ]);
  const r4 = await createPayrollHandler(deps(race.db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: [S1, S2] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(r4.status, 409);
  assert.equal(race.db.find('POST', '/journal_entries').length, 0);
  const lepas = race.db.find('PATCH', '/payroll_items?id=in.').map(c => c.body).find(b => b.paid_at === null);
  assert.ok(lepas, 'slip yang terlanjur diklaim dilepas lagi');
}

{
  // Finalisasi ulang sedang berjalan (status jadi 'draft') saat slip diklaim → kunci 0 baris → 409, slip dilepas
  const drafting = slipDb(SLIPS, FINALIZED_ROW, [
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized&mulai_dibayar_at=is.null`, { data: [] }],
    ['GET', `/payrolls?id=eq.${P}&select=status`, { data: [{ status: 'draft', mulai_dibayar_at: null }] }],
  ]);
  const res = await createPayrollHandler(deps(drafting.db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: [S1] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 409);
  assert.ok(drafting.items.every(i => !i.paid_at), 'slip dilepas');
  assert.equal(drafting.db.find('POST', '/journal_entries').length, 0);
}

{
  // Jurnal gagal → slip dilepas, payroll kembali tanpa kunci
  const fails = slipDb(SLIPS, FINALIZED_ROW, [['POST', '/journal_entries', fail()]]);
  const res = await createPayrollHandler(deps(fails.db.sbFetch)).handlePayroll(req('POST', { ...PAY_BODY, item_ids: [S1] }), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 500);
  assert.ok(fails.items.every(i => !i.paid_at));
  assert.equal(fails.payroll().mulai_dibayar_at, null);
  assert.equal(fails.payroll().status, 'finalized');
}

{
  // Payroll yang mulai dibayar: finalisasi ulang & hapus ditolak
  const LOCKED = { ...FINALIZED_ROW, mulai_dibayar_at: '2020-02-04T05:00:00.000Z' };
  const del = fakeDb([['GET', `/payrolls?id=eq.${P}&select=`, { data: [LOCKED] }]]);
  const rd = await createPayrollHandler(deps(del.sbFetch)).handlePayroll(req('DELETE'), ENV, ORIGIN, P, PAYROLL_MGR);
  assert.equal(rd.status, 422);
  assert.match(rd.message, /sudah dibayar/);
  const fin = fakeDb([
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
    ['GET', '/payrolls?pay_cycle=', { data: [{ ...PREV_FINALIZED, mulai_dibayar_at: '2020-02-04T05:00:00.000Z' }] }],
  ]);
  const rf = await createPayrollHandler(deps(fin.sbFetch)).handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(rf.status, 422);
  assert.match(rf.message, /Sebagian karyawan/);
  assert.equal(fin.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Penguncian: payroll finalized yang mulai dibayar terbaca 'paid' (koreksi/cuti ditolak, tidak dibasikan)
  const ROW = { id: P, status: 'finalized', pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31', mulai_dibayar_at: '2020-02-04T05:00:00.000Z' };
  const db = fakeDb([['GET', '/payrolls?status=in.', { data: [ROW, { ...ROW, id: uid(101), mulai_dibayar_at: null }] }]]);
  const both = await findPayrollsCovering(db.sbFetch, ENV, { from: '2020-01-10', to: '2020-01-10', statuses: ['paid', 'finalized'] });
  assert.deepEqual(both.rows.map(r => r.status), ['paid', 'finalized']);
  const onlyPaid = await findPayrollsCovering(db.sbFetch, ENV, { from: '2020-01-10', to: '2020-01-10' });
  assert.deepEqual(onlyPaid.rows.map(r => r.id), [P], 'pencarian "paid" ikut menemukan yang dibayar sebagian');
  assert.match(db.calls[1].path, /status=in\.\(paid,finalized\)/);
  const onlyFinal = await findPayrollsCovering(db.sbFetch, ENV, { from: '2020-01-10', to: '2020-01-10', statuses: ['finalized'] });
  assert.deepEqual(onlyFinal.rows.map(r => r.id), [uid(101)], 'log mesin baru tidak membasikan payroll yang mulai dibayar');
}

// ── Payroll bulanan berperiode 26 bulan lalu – 25 (pemilik 31 Okt 2026) ──

/** Jalankan fn dengan jam dikunci (Date.now) — handler membaca "hari ini" WIB dari situ. */
async function atTime(iso, fn) {
  const real = Date.now;
  Date.now = () => new Date(iso).getTime();
  try { return await fn(); } finally { Date.now = real; }
}
const OKT_2026 = { pay_cycle: 'monthly', month: 10, year: 2026 };
const SETTINGS_CUTOFF = { ...SETTINGS_ROW, payroll_cutoff_day: 25 };
const cutoffRoutes = () => [
  ['GET', '/settings?id=eq.1', { data: [SETTINGS_CUTOFF] }],
  ['GET', '/employee_profiles?select=*', { data: [EMPLOYEE] }],
  ['GET', '/chart_of_accounts?kode=in.', coaByKode],
  ['POST', '/payroll_items', { data: [{ id: uid(600), employee_id: EMP }] }],
];

{
  // 24 Okt: absensi Oktober (26 Sep–25 Okt) belum lengkap → hitung & finalisasi ditolak tanpa menulis
  const db = fakeDb(cutoffRoutes());
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  await atTime('2026-10-24T03:00:00Z', async () => {
    const calc = await handlePayroll(req('POST', OKT_2026), ENV, ORIGIN, 'calculate', PAYROLL_VIEWER);
    assert.equal(calc.status, 400);
    assert.match(calc.message, /2026-10-25/);
    const fin = await handlePayroll(req('POST', OKT_2026), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
    assert.equal(fin.status, 400);
  });
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // 25 Okt: gaji Oktober = periode 26 Sep–25 Okt, absensi sama dengan periodenya
  const db = fakeDb(cutoffRoutes());
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await atTime('2026-10-25T03:00:00Z', () => handlePayroll(req('POST', OKT_2026), ENV, ORIGIN, 'calculate', PAYROLL_VIEWER));
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.period_start, '2026-09-26');
  assert.equal(res.data.period_end, '2026-10-25');
  assert.equal(res.data.month, 10, 'bulan gaji = bulan akhir periode');
  assert.equal(res.data.att_start, '2026-09-26');
  assert.equal(res.data.att_end, '2026-10-25');
  assert.equal(res.data.cutoff_day, 25);
  assert.equal(res.data.items[0].basic_salary, 3000000, 'gaji sebulan penuh, bukan prorata');
  // Klien lama yang masih mengirim bulan kalender mendapat periode yang sama
  const lama = await atTime('2026-10-25T03:00:00Z', () => handlePayroll(
    req('POST', { pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' }), ENV, ORIGIN, 'calculate', PAYROLL_VIEWER));
  assert.equal(lama.status, 200, lama.message);
  assert.equal(lama.data.period_start, '2026-09-26');
  assert.equal(lama.data.period_end, '2026-10-25');
  assert.match(db.find('GET', '/overtime_requests')[0].path, /date=gte\.2026-09-26&date=lte\.2026-10-25/, 'SPKL dari rentang absensi');
  assert.match(db.find('GET', '/attendance_logs')[0].path, /punch_time=gte\.2026-09-25T17%3A00%3A00\.000Z/, 'log mulai 26 Sep 00.00 WIB');
}

{
  // Payroll custom 26 Nov–23 Des: 22 Des ditolak, 23 Des dihitung & difinalisasi
  const DES = { pay_cycle: 'monthly', period_start: '2026-11-26', period_end: '2026-12-23', custom: true };
  const tulis = [
    ['POST', '/payrolls', { data: [{ id: P, status: 'draft' }] }],
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ];
  const db = fakeDb([...cutoffRoutes(), ...tulis]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const jalan = (h, tgl, sub, body = DES) => atTime(`${tgl}T03:00:00Z`, () => h(req('POST', body), ENV, ORIGIN, sub, PAYROLL_MGR));
  const belum = await jalan(handlePayroll, '2026-12-22', 'calculate');
  assert.equal(belum.status, 400);
  assert.match(belum.message, /2026-12-23/);
  // lebih_awal: 22 Des boleh; 23 Des = hari yang belum lewat, tidak menambah potongan
  const AWAL = { ...DES, lebih_awal: true };
  const awal = await jalan(handlePayroll, '2026-12-22', 'calculate', AWAL);
  assert.equal(awal.status, 200, awal.message);
  assert.match(awal.data.warnings.join('|'), /sebelum periode selesai/);
  assert.equal((await jalan(handlePayroll, '2026-11-20', 'calculate', AWAL)).status, 400, 'lebih dari 31 hari ke depan ditolak');
  const dbAwal = fakeDb([...cutoffRoutes(), ...tulis]);
  const finAwal = await jalan(createPayrollHandler(deps(dbAwal.sbFetch)).handlePayroll, '2026-12-22', 'finalize', AWAL);
  assert.equal(finAwal.status, 201, finAwal.message);
  assert.equal(dbAwal.find('POST', '/journal_entries')[0].body.tanggal, '2026-12-22', 'jurnal tidak bertanggal masa depan');
  const res = await jalan(handlePayroll, '2026-12-23', 'calculate');
  assert.equal(res.status, 200, res.message);
  assert.deepEqual([res.data.period_start, res.data.period_end, res.data.att_start, res.data.att_end, res.data.month],
    ['2026-11-26', '2026-12-23', '2026-11-26', '2026-12-23', 12]);
  assert.equal(res.data.items[0].basic_salary, 3000000, 'gaji sebulan penuh');
  assert.ok(!res.data.warnings.some(w => /sebulan penuh/.test(w)), '28 hari = wajar');
  const pendek = await jalan(handlePayroll, '2026-12-23', 'calculate', { ...DES, period_start: '2026-12-14' });
  assert.ok(pendek.data.warnings.some(w => /10 hari.*sebulan penuh/.test(w)), 'periode pendek diperingatkan');
  const fin = await jalan(handlePayroll, '2026-12-23', 'finalize');
  assert.equal(fin.status, 201, fin.message);
  assert.equal(db.find('POST', '/journal_entries')[0].body.tanggal, '2026-12-23');
  const header = db.find('POST', '/payrolls')[0].body;
  assert.deepEqual([header.period_start, header.period_end, header.period_month, header.period_year], ['2026-11-26', '2026-12-23', 12, 2026]);

  // Desember sudah punya payroll lain yang tidak beririsan → gaji sebulan tidak dibayar dua kali
  const db2 = fakeDb([...cutoffRoutes(), ...tulis,
    ['GET', '/payrolls?pay_cycle=eq.monthly&period_end=gte.2026-12-01&period_end=lte.2026-12-31', { data: [{ id: uid(700), period_start: '2026-11-26', period_end: '2026-12-10' }] }]]);
  const h2 = createPayrollHandler(deps(db2.sbFetch)).handlePayroll;
  for (const sub of ['calculate', 'finalize']) {
    const dua = await jalan(h2, '2026-12-23', sub, { ...DES, period_start: '2026-12-11' });
    assert.equal(dua.status, 409, sub);
    assert.match(dua.message, /2026-11-26 s\/d 2026-12-10/);
  }
  assert.equal(db2.calls.filter(c => c.method !== 'GET' && !c.path.startsWith('/rpc/hr_attendance_first_tap')).length, 0, 'ditolak tanpa menulis');
}

{
  // Masa transisi: karyawan yang sudah dibayar manual (Kas Keluar, per karyawan) di periode
  // itu → peringatan sebelum finalisasi (tidak memblokir)
  const db = fakeDb([
    ...cutoffRoutes(),
    ['GET', '/payroll_manual_entries?employee_id=in.', { data: [
      { id: uid(610), employee_id: EMP, tanggal: '2026-10-04', nominal: 1000000 },
      { id: uid(611), employee_id: EMP, tanggal: '2026-10-11', nominal: 500000 },
    ] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await atTime('2026-10-25T03:00:00Z', () => handlePayroll(req('POST', OKT_2026), ENV, ORIGIN, 'calculate', PAYROLL_VIEWER));
  assert.equal(res.status, 200, res.message);
  const q = db.find('GET', '/payroll_manual_entries')[0].path;
  assert.match(q, new RegExp(`employee_id=in\\.\\(${EMP}\\)&coa_kode=eq\\.5-4001&tanggal=gte\\.2026-09-26&tanggal=lte\\.2026-10-25`),
    'rentang = periode gaji 26 Sep–25 Okt');
  const w = res.data.warnings.find(x => /sudah dibayar manual/.test(x));
  assert.ok(w, res.data.warnings.join(' | '));
  assert.match(w, /Rp1\.500\.000/);
  assert.match(w, /2026-10-04, 2026-10-11/);
}

{
  // 25 Okt: finalisasi → jurnal beban bertanggal akhir periode (25 Okt), rentang absensi & snapshot disimpan
  const db = fakeDb([
    ...cutoffRoutes(),
    ['POST', '/payrolls', { data: [{ id: P, status: 'draft' }] }],
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await atTime('2026-10-25T03:00:00Z', () => handlePayroll(req('POST', OKT_2026), ENV, ORIGIN, 'finalize', PAYROLL_MGR));
  assert.equal(res.status, 201, res.message);
  assert.equal(db.find('POST', '/journal_entries')[0].body.tanggal, '2026-10-25');
  const header = db.find('POST', '/payrolls')[0].body;
  assert.deepEqual([header.period_start, header.period_end, header.period_month, header.period_year], ['2026-09-26', '2026-10-25', 10, 2026]);
  assert.match(db.find('GET', '/closed_periods')[0].path, /period_start=lte\.2026-10-25&period_end=gte\.2026-10-25/,
    'tutup buku dicek di tanggal jurnalnya');
  const fin = db.find('PATCH', `/payrolls?id=eq.${P}&status=eq.draft`).at(-1).body;
  assert.equal(fin.status, 'finalized');
  assert.equal(fin.att_start, '2026-09-26');
  assert.equal(fin.att_end, '2026-10-25');
  assert.equal(fin.stale_since, null);
  assert.deepEqual(fin.snapshot.employees[EMP], { basic_salary: 3000000, allowance: 0, daily_rate: null, pay_cycle: 'monthly', tunjangan_absensi: true });
  assert.equal(fin.snapshot.settings.overtimeRate, 20000);
}

{
  // Finalisasi ulang periode lama: gaji dari snapshot (bukan gaji baru di profil), rentang absensi
  // tersimpan dipakai walau tanggal tutup sudah diubah, penanda basi dibersihkan
  const SNAP = {
    settings: { overtimeRate: 20000 },
    employees: { [EMP]: { basic_salary: 2500000, allowance: 0, pay_cycle: 'monthly' } },
    taken_at: '2020-01-25T03:00:00.000Z',
  };
  const prev = { ...PREV_FINALIZED, att_start: '2019-12-26', att_end: '2020-01-25', snapshot: SNAP, stale_since: '2020-01-28T00:00:00.000Z' };
  const db = fakeDb([
    ['GET', '/payrolls?pay_cycle=', { data: [prev] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...prev, status: 'draft' }] }],
    ['GET', '/settings?id=eq.1', { data: [{ ...SETTINGS_ROW, overtime_rate_per_hour: 99000, payroll_cutoff_day: null }] }],
    ['GET', '/employee_profiles?select=*', { data: [EMPLOYEE] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/payroll_items', { data: [{ id: uid(600), employee_id: EMP }] }],
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 201, res.message);
  const lines = db.find('POST', '/journal_lines')[0].body;
  assert.equal(lines[0].debit, 2500000, 'gaji saat finalisasi pertama, bukan 3 jt di profil sekarang');
  assert.ok(res.data.warnings.some(w => /sudah berubah sejak finalisasi pertama/.test(w)));
  assert.match(db.find('GET', '/overtime_requests')[0].path, /date=gte\.2019-12-26&date=lte\.2020-01-25/);
  const fin = db.find('PATCH', `/payrolls?id=eq.${P}&status=eq.draft`).at(-1).body;
  assert.equal(fin.att_start, '2019-12-26');
  assert.equal(fin.stale_since, null, 'hitung ulang membersihkan penanda basi');
  assert.equal(fin.snapshot.taken_at, SNAP.taken_at, 'snapshot pertama dipertahankan');
  assert.equal(fin.snapshot.employees[EMP].basic_salary, 2500000);
}

{
  // Snapshot sebelum tarif harian (tanpa daily_rate) + profil yang kini bertarif harian:
  // periode lama tetap gaji bulanan saat itu — tarif harian profil tidak ikut menyusup.
  const SNAP = {
    settings: { overtimeRate: 20000 },
    employees: { [EMP]: { basic_salary: 2500000, allowance: 0, pay_cycle: 'monthly' } },
    taken_at: '2020-01-25T03:00:00.000Z',
  };
  const prev = { ...PREV_FINALIZED, att_start: '2019-12-26', att_end: '2020-01-25', snapshot: SNAP };
  const db = fakeDb([
    ['GET', '/payrolls?pay_cycle=', { data: [prev] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...prev, status: 'draft' }] }],
    ['GET', '/settings?id=eq.1', { data: [{ ...SETTINGS_ROW, payroll_cutoff_day: null }] }],
    ['GET', '/employee_profiles?select=*', { data: [{ ...EMPLOYEE, basic_salary: 0, daily_rate: 75000 }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/payroll_items', { data: [{ id: uid(600), employee_id: EMP }] }],
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 201, res.message);
  assert.equal(db.find('POST', '/journal_lines')[0].body[0].debit, 2500000, 'bukan 75.000 × hari kerja');
  assert.ok(res.data.warnings.some(w => /sudah berubah sejak finalisasi pertama/.test(w)));
}

// ── Payroll: hapus ───────────────────────────────────────────────────────

{
  // Draft yang kuncinya masih segar = finalisasi sedang berjalan → 409
  const db = fakeDb([
    ['GET', `/payrolls?id=eq.${P}&select=`, { data: [{ ...FINALIZED_ROW, status: 'draft', je_id: null, updated_at: new Date().toISOString() }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('DELETE'), ENV, ORIGIN, P, PAYROLL_MGR);
  assert.equal(res.status, 409);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Hapus finalized: pulihkan potongan → hapus jurnal → hapus header
  const db = fakeDb([
    ['GET', `/payrolls?id=eq.${P}&select=`, { data: [FINALIZED_ROW] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...FINALIZED_ROW, status: 'draft' }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('DELETE'), ENV, ORIGIN, P, PAYROLL_MGR);
  assert.equal(res.status, 200, res.message);
  const order = db.calls.filter(c => c.method !== 'GET').map(c => `${c.method} ${c.path.split('?')[0]}`);
  assert.deepEqual(order.slice(0, 4), [
    'PATCH /payrolls',
    'POST /rpc/hr_payroll_restore_deductions',
    'DELETE /journal_entries', // baris jurnal ikut terhapus (FK ON DELETE CASCADE)
    'DELETE /payrolls',
  ]);
}

{
  // Hapus: pemulihan gagal → status dikembalikan, jurnal tidak disentuh
  const db = fakeDb([
    ['GET', `/payrolls?id=eq.${P}&select=`, { data: [FINALIZED_ROW] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.finalized`, { data: [{ ...FINALIZED_ROW, status: 'draft' }] }],
    ['POST', '/rpc/hr_payroll_restore_deductions', fail()],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('DELETE'), ENV, ORIGIN, P, PAYROLL_MGR);
  assert.equal(res.status, 500);
  assert.equal(db.find('DELETE', '/').length, 0);
  assert.equal(db.exact('PATCH', `/payrolls?id=eq.${P}&status=eq.draft`).at(-1)?.body.status, 'finalized');
}

// ── HR: cuti ─────────────────────────────────────────────────────────────

/** Profil milik akun pengelola — pengelola non-admin wajib punya (pemisahan tugas). */
const MGR_PROFILE = { [LEAVE_MGR.userId]: uid(310), [LEAVE_MGR_2.userId]: uid(311), [LOAN_MGR.userId]: uid(312) };
const mgr = (user, id = MGR_PROFILE[user.userId]) => ['GET', `/employee_profiles?user_id=eq.${user.userId}`, {
  data: [{ id, user_id: user.userId, nama: 'Pengelola', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly', leave_quota: 12 }],
}];

const leaveRow = (owner) => ({
  id: LEAVE, user_id: owner, employee_id: EMP, leave_type: 'annual', start_date: '2020-01-06', end_date: '2020-01-07',
  duration_days: 2, status: 'pending', quota_deducted: false, employee_profiles: { id: EMP, user_id: owner, nama: 'Pemohon' },
});

{
  // Pengelola cuti tidak boleh memutuskan cutinya sendiri
  const db = fakeDb([mgr(LEAVE_MGR, EMP), ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(LEAVE_MGR.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR);
  assert.equal(res.status, 403);
  assert.match(res.message, /milik sendiri/);
  assert.equal(db.find('PATCH', '/leave_requests').length, 0);
  assert.equal(db.find('POST', '/rpc/').length, 0);
}

{
  // Admin (pemilik usaha) dikecualikan dari pemisahan tugas
  const db = fakeDb([
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(ADMIN.userId)] }],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`, { data: [{ ...leaveRow(ADMIN.userId), status: 'approved' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, ADMIN);
  assert.equal(res.status, 200, res.message);
}

{
  // Disetujui pengelola lain → kuota dipotong lewat RPC atomik (hari kerja dari server)
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`, { data: [{ ...leaveRow(STAFF.userId), status: 'approved' }] }],
    ['POST', '/rpc/hr_leave_quota_adjust', { data: 10 }],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}`, { data: [{ ...leaveRow(STAFF.userId), status: 'approved', quota_deducted: true }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 200, res.message);
  const rpc = db.find('POST', '/rpc/hr_leave_quota_adjust')[0].body;
  assert.equal(rpc.p_delta, -2);
  assert.equal(rpc.p_allow_negative, false);
  assert.equal(rpc.p_employee_id, EMP);
  assert.deepEqual(res.data.warnings, []);
  assert.equal(db.find('PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`)[0].body.approved_by, LEAVE_MGR_2.userId);
}

{
  // Kuota tidak cukup → status kembali pending
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`, { data: [{ ...leaveRow(STAFF.userId), status: 'approved' }] }],
    ['POST', '/rpc/hr_leave_quota_adjust', fail('Kuota cuti tidak cukup', 400)],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 422);
  assert.equal(db.exact('PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.approved`).at(-1)?.body.status, 'pending');
  assert.doesNotMatch(res.message, /GAGAL dikembalikan/);
}

{
  // Cuti sudah masuk payroll yang dibayar → dikunci
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [{ id: P, status: 'paid', pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 409);
  assert.equal(db.find('PATCH', '/leave_requests').length, 0);
}

{
  // Pengajuan karyawan: durasi = hari kerja versi server, target selalu profil sendiri
  // 3–6 Jan 2020 = Jum, Sab, Min, Sen → 3 hari kerja (Senin–Sabtu)
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, user_id: STAFF.userId, nama: 'Saya', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly', leave_quota: 12 }] }],
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
    ['POST', '/leave_requests', ({ body }) => ({ data: [{ id: LEAVE, ...body }] })],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', {
    leave_type: 'annual', start_date: '2020-01-03', end_date: '2020-01-06', duration_days: 30, employee_id: EMP_2,
  }), ENV, ORIGIN, 'leaves', STAFF);
  assert.equal(res.status, 201, res.message);
  const saved = db.find('POST', '/leave_requests')[0].body;
  assert.equal(saved.duration_days, 3, 'angka durasi dari klien diabaikan');
  assert.equal(saved.employee_id, EMP, 'karyawan biasa tidak bisa mengajukan atas nama orang lain');
  assert.equal(saved.status, 'pending');
}

// ── HR: data karyawan ────────────────────────────────────────────────────

{
  // Direktori untuk pengelola cuti: tanpa data sensitif
  const db = fakeDb([
    ['GET', '/employee_profiles?select=', { data: [{ id: EMP, nama: 'A', basic_salary: 5000000, ktp_no: '1234567890123456', bank_account: '999' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('GET'), ENV, ORIGIN, 'employees', LEAVE_MGR);
  assert.equal(res.status, 200);
  assert.equal(res.data.length, 1);
  for (const f of ['basic_salary', 'ktp_no', 'bank_account']) assert.ok(!(f in res.data[0]), `${f} tidak ikut ke direktori`);
  assert.doesNotMatch(db.find('GET', '/employee_profiles')[0].path, /select=\*/);
}

{
  // Karyawan tanpa izin HR hanya melihat profilnya sendiri
  const db = fakeDb();
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('GET'), ENV, ORIGIN, 'employees', STAFF);
  assert.equal(res.status, 200);
  assert.match(db.calls[0].path, new RegExp(`user_id=eq\\.${STAFF.userId}`));
}

// ── HR: kasbon ───────────────────────────────────────────────────────────

// Gaji Rp3jt → plafon kasbon 50% = Rp1,5jt (kasbon-aturan.js)
const loanEmployee = (owner, over = {}) => ({ id: EMP, user_id: owner, nama: 'Penerima', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly', leave_quota: 0, basic_salary: 3000000, allowance: 0, daily_rate: null, ...over });
const LOAN_SETTINGS = ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }];

{
  // Pengelola kasbon tidak boleh mencairkan kasbon untuk dirinya sendiri
  const db = fakeDb([mgr(LOAN_MGR, EMP), ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(LOAN_MGR.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 403);
  assert.equal(db.find('POST', '/employee_loans').length, 0);
}

{
  // Tanpa akun sumber dana → ditolak sebelum kasbon dibuat
  const db = fakeDb([mgr(LOAN_MGR), LOAN_SETTINGS, ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 400);
  assert.equal(db.find('POST', '/employee_loans').length, 0);
}

{
  // Jurnal pencairan gagal dan kasbon gagal dihapus → dinonaktifkan supaya tidak dipotong payroll
  const db = fakeDb([
    mgr(LOAN_MGR),
    LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/employee_loans', { data: [{ id: uid(700), status: 'active' }] }],
    ['POST', '/journal_entries', fail()],
    ['DELETE', `/employee_loans?id=eq.${uid(700)}`, fail()],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 500);
  const patch = db.exact('PATCH', `/employee_loans?id=eq.${uid(700)}`)[0]?.body;
  assert.equal(patch?.status, 'cancelled');
  assert.equal(patch?.remaining_amount, 0);
}

{
  // Memo jurnal kasbon TANPA nama karyawan — memo jurnal terbaca semua akun di Keuangan
  const db = fakeDb([
    mgr(LOAN_MGR),
    LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/employee_loans', { data: [{ id: uid(701), status: 'active' }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(702) }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 201, res.message);
  assert.equal(db.exact('POST', '/journal_entries')[0].body.memo, 'Pencairan kasbon karyawan');
  assert.doesNotMatch(JSON.stringify(db.find('POST', '/journal_')), /Penerima/);
}

{
  // Daftar kasbon: hr:view saja = kasbon sendiri; hr:loan_manage = semua (CLAUDE.md)
  const HR_VIEWER = { userId: uid(10), permissions: ['hr:view'] };
  const db = fakeDb([['GET', `/employee_profiles?user_id=eq.${HR_VIEWER.userId}`, { data: [{ id: EMP_2 }] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  assert.equal((await handleHr(req('GET'), ENV, ORIGIN, 'loans', HR_VIEWER)).status, 200);
  assert.equal((await handleHr(req('GET'), ENV, ORIGIN, 'loans', LOAN_MGR)).status, 200);
  const [mine, all] = db.find('GET', '/employee_loans?').map(c => c.path);
  assert.match(mine, new RegExp(`or=\\(employee_id\\.eq\\.${EMP_2},and\\(employee_id\\.is\\.null,user_id\\.eq\\.${HR_VIEWER.userId}\\)\\)`),
    'akun yang dipindah ke karyawan lain tidak ikut melihat kasbon pemilik lamanya');
  assert.doesNotMatch(all, /or=\(/);
  assert.match(all, /journal_entries!je_id\(tanggal\)/, 'tanggal pencairan dari jurnal');
}

// ── HR: audit 10 Okt 2026 ────────────────────────────────────────────────

{
  // Pengelola non-admin tanpa profil tertaut tidak bisa memutuskan / mengurus kasbon
  const db = fakeDb([
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['GET', `/overtime_requests?id=eq.${uid(520)}`, { data: [{ id: uid(520), employee_id: EMP, date: '2020-01-06', duration_hours: 2, status: 'pending' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const leave = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(leave.status, 403);
  assert.match(leave.message, /belum tertaut ke profil/);
  const ot = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `overtime/${uid(520)}`, { userId: uid(15), permissions: ['hr:overtime_manage'] });
  assert.equal(ot.status, 403);
  const loan = await handleHr(req('POST', { employee_id: EMP, total_amount: 1, account_id: ACC }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(loan.status, 403);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Pengajuan atas profil pengelola sendiri dikenali lewat id profil, walau barisnya tanpa user_id
  const own = { ...leaveRow(null), employee_id: MGR_PROFILE[LEAVE_MGR_2.userId], employee_profiles: null };
  const db = fakeDb([mgr(LEAVE_MGR_2), ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [own] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 403);
  assert.match(res.message, /milik sendiri/);
}

{
  // Disetujui sesudah finalisasi → payroll final ditandai basi (bayar ditolak sampai dihitung ulang)
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [{ id: P, status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31' }] }],
    ['PATCH', `/payrolls?id=in.(${P})`, ({ body }) => ({ data: [{ id: P, status: 'finalized', ...body }] })],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`, { data: [{ ...leaveRow(STAFF.userId), status: 'approved' }] }],
    ['POST', '/rpc/hr_leave_quota_adjust', { data: 10 }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 200, res.message);
  const lookup = db.find('GET', '/payrolls?status=in.(paid,finalized)')[0].path;
  assert.match(lookup, /or=\(and\(att_start\.is\.null,period_start\.lte\.2020-01-07,period_end\.gte\.2020-01-06\),and\(att_start\.lte\.2020-01-07,att_end\.gte\.2020-01-06\)\)/,
    'dicocokkan dengan rentang absensi payroll (26–25), cadangan periode untuk payroll lama');
  const stale = db.find('PATCH', `/payrolls?id=in.(${P})`)[0];
  assert.match(stale.path, /status=eq\.finalized&stale_since=is\.null/);
  assert.ok(stale.body.stale_since);
  assert.match(stale.body.stale_reason, /Cuti disetujui/);
  const order = db.calls.filter(c => c.method === 'PATCH').map(c => c.path.split('?')[0]);
  assert.deepEqual(order.slice(0, 2), ['/payrolls', '/leave_requests'], 'ditandai basi SEBELUM keputusannya disimpan');
  assert.ok(res.data.warnings.some(w => /hitung ulang/.test(w)));
}

{
  // Menolak pengajuan yang masih pending tidak menyentuh payroll — juga di periode yang sudah dibayar
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [{ id: P, status: 'paid', pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31' }] }],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`, { data: [{ ...leaveRow(STAFF.userId), status: 'rejected' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'rejected' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 200, res.message);
  assert.equal(db.find('GET', '/payrolls').length, 0);
}

{
  // Gagal menandai payroll basi → keputusan ditolak (fail-closed)
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [{ id: P, status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31' }] }],
    ['PATCH', '/payrolls?id=in.', fail()],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 500);
  assert.equal(db.find('PATCH', '/leave_requests').length, 0);
}

{
  // Daftar cuti: tanpa izin = milik sendiri (baris lama tanpa employee_id lewat akun);
  // hr:view = semua, tetapi alasan & lampiran orang lain dikosongkan
  const HR_VIEWER = { userId: uid(10), permissions: ['hr:view'] };
  const rows = [
    { id: uid(530), employee_id: EMP_2, user_id: HR_VIEWER.userId, reason: 'acara keluarga', attachment_url: 'https://x/a' },
    { id: uid(531), employee_id: EMP, user_id: uid(99), reason: 'sakit', attachment_url: 'https://x/surat-dokter' },
    { id: uid(532), employee_id: null, user_id: HR_VIEWER.userId, reason: 'lama', attachment_url: null },
  ];
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${HR_VIEWER.userId}`, { data: [{ id: EMP_2, user_id: HR_VIEWER.userId }] }],
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, user_id: STAFF.userId }] }],
    ['GET', '/leave_requests?select=', { data: rows }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const mine = await handleHr(req('GET'), ENV, ORIGIN, 'leaves', STAFF);
  assert.equal(mine.status, 200);
  assert.match(db.find('GET', '/leave_requests?select=')[0].path, new RegExp(`or=\\(employee_id\\.eq\\.${EMP},and\\(employee_id\\.is\\.null,user_id\\.eq\\.${STAFF.userId}\\)\\)`));
  const viewer = await handleHr(req('GET'), ENV, ORIGIN, 'leaves', HR_VIEWER);
  assert.equal(viewer.status, 200);
  const byId = new Map(viewer.data.map(r => [r.id, r]));
  assert.equal(byId.get(uid(530)).reason, 'acara keluarga', 'milik sendiri tetap utuh');
  assert.equal(byId.get(uid(532)).reason, 'lama', 'baris lama milik akun sendiri tetap utuh');
  assert.equal(byId.get(uid(531)).reason, null);
  assert.equal(byId.get(uid(531)).attachment_url, null, 'surat dokter orang lain tidak terkirim');
  const mgrView = await handleHr(req('GET'), ENV, ORIGIN, 'leaves', LEAVE_MGR);
  assert.equal(mgrView.data.find(r => r.id === uid(531)).reason, 'sakit', 'pengelola cuti melihat alasan');
}

{
  // SPKL: hari libur tetap dibatasi 24 jam total (dulu tanpa batas sama sekali)
  // 5 Jan 2020 = Minggu
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, user_id: STAFF.userId, nama: 'Saya', join_date: '2019-01-01', exit_date: null }] }],
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
    ['GET', `/overtime_requests?employee_id=eq.${EMP}&date=eq.2020-01-05`, { data: [{ duration_hours: 20 }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { date: '2020-01-05', duration_hours: 5 }), ENV, ORIGIN, 'overtime', STAFF);
  assert.equal(res.status, 400);
  assert.match(res.message, /24 jam/);
  assert.equal(db.find('POST', '/overtime_requests').length, 0);
}

{
  // SPKL: batas hari kerja dicek ulang saat disetujui (SPKL lain sudah disetujui lebih dulu)
  const OT = uid(521);
  const db = fakeDb([
    mgr(LEAVE_MGR_2),
    ['GET', `/overtime_requests?id=eq.${OT}`, { data: [{ id: OT, employee_id: EMP, user_id: STAFF.userId, date: '2020-01-06', duration_hours: 2, status: 'pending', employee_profiles: { id: EMP, user_id: STAFF.userId } }] }],
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
    ['GET', `/overtime_requests?employee_id=eq.${EMP}&date=eq.2020-01-06&status=eq.approved`, { data: [{ duration_hours: 3 }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const OT_MGR = { userId: LEAVE_MGR_2.userId, permissions: ['hr:overtime_manage'] };
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `overtime/${OT}`, OT_MGR);
  assert.equal(res.status, 409);
  assert.match(res.message, /Maksimal 4 jam/);
  assert.equal(db.find('PATCH', '/overtime_requests').length, 0);
}

// ── HR: edit karyawan ────────────────────────────────────────────────────

const EMP_ROW = {
  id: EMP, user_id: uid(98), nama: 'Karyawan Uji', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly',
  leave_quota: 12, basic_salary: 3000000, allowance: 0, updated_at: '2026-10-01T02:00:00.123456+00:00',
};
const EMP_MGR = { userId: uid(16), permissions: ['hr:employee_manage'] };

{
  // Form yang dibuka sebelum perubahan orang lain → 409, tidak menimpa
  const db = fakeDb([['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [EMP_ROW] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { basic_salary: 3500000, _updated_at: '2026-09-30T00:00:00.000Z' }), ENV, ORIGIN, `employees/${EMP}`, EMP_MGR);
  assert.equal(res.status, 409);
  assert.match(res.message, /diubah orang lain/);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Simpan bersamaan: PATCH bersyarat updated_at → yang kalah 409
  const db = fakeDb([
    ['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [EMP_ROW] }],
    ['PATCH', `/employee_profiles?id=eq.${EMP}`, { data: [] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { basic_salary: 3500000, _updated_at: '2026-10-01T02:00:00.123Z' }), ENV, ORIGIN, `employees/${EMP}`, EMP_MGR);
  assert.equal(res.status, 409);
  const patch = db.find('PATCH', '/employee_profiles')[0];
  assert.match(patch.path, /updated_at=eq\.2026-10-01T02%3A00%3A00\.123456%2B00%3A00/, 'syaratnya updated_at yang dibaca');
  assert.equal(db.find('GET', '/payrolls').length, 0, 'gaji pokok tidak menandai payroll basi (snapshot finalisasi)');
}

{
  // Tarif harian (28 Okt 2026): gaji bulanan XOR tarif harian — mengisi salah satu mengosongkan yang lain
  const put = async (row, body) => {
    const db = fakeDb([
      ['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [row] }],
      ['PATCH', `/employee_profiles?id=eq.${EMP}`, ({ body: b }) => ({ data: [{ ...row, ...b }] })],
    ]);
    const { handleHr } = createHrHandler(deps(db.sbFetch));
    const res = await handleHr(req('PUT', body), ENV, ORIGIN, `employees/${EMP}`, EMP_MGR);
    return { res, patch: db.find('PATCH', '/employee_profiles')[0]?.body, audit: db.find('POST', '/hr_audit_log')[0]?.body };
  };
  const HARIAN = { ...EMP_ROW, basic_salary: 0, daily_rate: 75000 };

  const keHarian = await put(EMP_ROW, { basic_salary: 0, daily_rate: 75000 });
  assert.equal(keHarian.res.status, 200, keHarian.res.message);
  assert.equal(keHarian.patch.daily_rate, 75000);
  assert.equal(keHarian.patch.basic_salary, 0);

  const dua = await put(EMP_ROW, { basic_salary: 3500000, daily_rate: 75000 });
  assert.equal(dua.res.status, 400);
  assert.match(dua.res.message, /bukan keduanya/);
  assert.equal(dua.patch, undefined);

  // Form lama (belum mengenal tarif harian) mengirim gaji pokok 0 → tarif tidak tersentuh
  const formLama = await put(HARIAN, { basic_salary: 0, allowance: 0 });
  assert.equal(formLama.res.status, 200, formLama.res.message);
  assert.equal(formLama.patch, undefined, 'tidak ada yang berubah');

  // Kembali ke gaji bulanan: tarif dikosongkan di PATCH yang sama (CHECK daily_rate_check)
  const keBulanan = await put(HARIAN, { basic_salary: 1950000 });
  assert.equal(keBulanan.patch.basic_salary, 1950000);
  assert.equal(keBulanan.patch.daily_rate, null);
  const keBulanan2 = await put(HARIAN, { basic_salary: 1950000, daily_rate: null });
  assert.deepEqual([keBulanan2.patch.basic_salary, keBulanan2.patch.daily_rate], [1950000, null]);

  const negatif = await put(EMP_ROW, { daily_rate: -1 });
  assert.equal(negatif.res.status, 400);
  assert.match(negatif.res.message, /Tarif harian/);
}

{
  // Tunjangan absensi per karyawan (pemilik 7 Nov 2026): boolean, tidak dikirim = tidak diubah
  const put = async (row, body) => {
    const db = fakeDb([
      ['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [row] }],
      ['PATCH', `/employee_profiles?id=eq.${EMP}`, ({ body: b }) => ({ data: [{ ...row, ...b }] })],
    ]);
    const { handleHr } = createHrHandler(deps(db.sbFetch));
    const res = await handleHr(req('PUT', body), ENV, ORIGIN, `employees/${EMP}`, EMP_MGR);
    return { res, patch: db.find('PATCH', '/employee_profiles')[0]?.body };
  };
  const mati = await put({ ...EMP_ROW, tunjangan_absensi: true }, { tunjangan_absensi: false });
  assert.equal(mati.res.status, 200, mati.res.message);
  assert.equal(mati.patch.tunjangan_absensi, false);
  const salah = await put({ ...EMP_ROW, tunjangan_absensi: true }, { tunjangan_absensi: 'tidak' });
  assert.equal(salah.res.status, 400);
  assert.match(salah.res.message, /tunjangan_absensi/);
  const tetap = await put({ ...EMP_ROW, tunjangan_absensi: false }, { allowance: 50000 });
  assert.equal(tetap.patch.tunjangan_absensi, undefined, 'form tanpa field ini tidak menyalakan lagi');
}

{
  // Kuota cuti otomatis (28 Okt 2026): kosong = sisa bulan tahun ini sejak bulan masuk; harian 0
  const buat = async (body) => {
    const db = fakeDb([['POST', '/employee_profiles', ({ body: b }) => ({ data: [{ id: uid(950), ...b }] })]]);
    const { handleHr } = createHrHandler(deps(db.sbFetch));
    const res = await atTime('2026-10-28T03:00:00Z', () => handleHr(req('POST', body), ENV, ORIGIN, 'employees', EMP_MGR));
    assert.equal(res.status, 201, res.message);
    return db.find('POST', '/employee_profiles')[0].body;
  };
  assert.equal((await buat({ nama: 'Baru Okt', join_date: '2026-10-23', basic_salary: 1500000 })).leave_quota, 3);
  assert.equal((await buat({ nama: 'Baru Nov', join_date: '2026-11-02', basic_salary: 1500000 })).leave_quota, 2);
  assert.equal((await buat({ nama: 'Tanpa tanggal', basic_salary: 1500000 })).leave_quota, 3, 'mulai bulan ini');
  assert.equal((await buat({ nama: 'Lama', join_date: '2019-01-01', basic_salary: 1500000 })).leave_quota, 3, 'aturan mulai Okt 2026');
  const harianBaru = await buat({ nama: 'Harian', daily_rate: 75000, leave_quota: '' });
  assert.deepEqual([harianBaru.leave_quota, harianBaru.basic_salary, harianBaru.daily_rate], [0, 0, 75000]);
  assert.equal((await buat({ nama: 'Diisi HR', leave_quota: 5 })).leave_quota, 5, 'angka dari HR dipakai apa adanya');
}

{
  // Cron reset kuota: hanya Januari, mulai 2027; RPC gagal tidak melempar
  const calls = [];
  const sbFetch = async (_env, path, opts = {}) => { calls.push({ path, body: JSON.parse(opts.body || '{}') }); return { ok: true, data: { year: 2027, changed: 3 } }; };
  for (const today of ['2026-10-28', '2026-12-31', '2027-02-01', '2026-01-15']) assert.equal(await runLeaveQuotaReset({ sbFetch, env: ENV, today }), null);
  assert.equal(calls.length, 0, 'di luar Januari ≥ 2027 tidak memanggil apa pun');
  assert.deepEqual(await runLeaveQuotaReset({ sbFetch, env: ENV, today: '2027-01-01' }), { year: 2027, changed: 3 });
  assert.deepEqual(calls[0], { path: '/rpc/hr_leave_quota_annual_reset', body: { p_year: 2027, p_quota: 12 } });
  const gagal = await runLeaveQuotaReset({ sbFetch: async () => { throw new Error('jaringan'); }, env: ENV, today: '2027-01-02' });
  assert.equal(gagal, null);
}

{
  // Isi tanggal keluar → payroll final ditandai basi, payroll lunas diberi peringatan,
  // plus pengingat kasbon / pengajuan pending / akun login
  const db = fakeDb([
    ['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [EMP_ROW] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [
      { id: P, status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: '2026-11-01', period_end: '2026-11-30' },
      { id: uid(101), status: 'paid', pay_cycle: 'monthly', period_start: '2026-10-01', period_end: '2026-10-31' },
    ] }],
    ['PATCH', `/payrolls?id=in.(${P})`, ({ body }) => ({ data: [{ id: P, status: 'finalized', ...body }] })],
    ['PATCH', `/employee_profiles?id=eq.${EMP}`, ({ body }) => ({ data: [{ ...EMP_ROW, ...body }] })],
    ['GET', `/employee_loans?employee_id=eq.${EMP}&status=eq.active`, { data: [{ remaining_amount: 750000 }] }],
    ['GET', `/leave_requests?employee_id=eq.${EMP}&status=eq.pending`, { data: [{ id: uid(1) }] }],
    ['GET', `/app_users?id=eq.${uid(98)}`, { data: [{ active: true }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { exit_date: '2026-10-28', _updated_at: EMP_ROW.updated_at }), ENV, ORIGIN, `employees/${EMP}`, EMP_MGR);
  assert.equal(res.status, 200, res.message);
  assert.match(db.find('GET', '/payrolls?status=in.(paid,finalized)')[0].path,
    /or=\(and\(period_start\.lte\.9999-12-31,period_end\.gte\.2026-10-28\),and\(att_start\.lte\.9999-12-31,att_end\.gte\.2026-10-28\)\)/,
    'periode gaji ATAU rentang absensi yang beririsan dengan hari yang berubah');
  assert.equal(db.find('PATCH', `/payrolls?id=in.(${P})`)[0].body.stale_reason, 'Tanggal masuk/keluar karyawan diubah');
  const w = res.data.warnings.join('\n');
  assert.match(w, /2026-10-01 s\/d 2026-10-31 sudah dibayar/, 'gaji Oktober sudah dibayar di muka');
  assert.match(w, /kasbon aktif sisa Rp750\.000/);
  assert.match(w, /1 cuti berstatus pending/);
  assert.match(w, /Akun login karyawan ini masih aktif/);
}

// ── HR: kasbon idempoten, pelunasan, pembatalan ──────────────────────────

{
  // Pencairan dikirim ulang (respons hilang) → kasbon yang sudah ada, tanpa jurnal kedua
  const REF = uid(880);
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?client_ref=eq.${REF}`, { data: [{ id: uid(701), status: 'active', je_id: uid(702) }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, account_id: ACC, tanggal: '2020-01-10', client_ref: REF }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.duplicate, true);
  assert.equal(res.data.id, uid(701));
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Kiriman kembar bersamaan: INSERT kalah unik (409) → kembalikan kasbon pemenang, tanpa jurnal
  const REF = uid(881);
  let lookups = 0;
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?client_ref=eq.${REF}`, () => ({ data: lookups++ ? [{ id: uid(703), status: 'active' }] : [] })],
    LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['POST', '/employee_loans', { ok: false, status: 409, data: { code: '23505', message: 'duplicate key value violates unique constraint "employee_loans_client_ref_key"' } }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, account_id: ACC, tanggal: '2020-01-10', client_ref: REF }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.id, uid(703));
  assert.equal(db.find('POST', '/employee_loans')[0].body.client_ref, REF);
  assert.equal(db.find('POST', '/journal_entries').length, 0);
}

const LOAN_ID = uid(710);
const LOAN_ROW = {
  id: LOAN_ID, employee_id: EMP, user_id: STAFF.userId, status: 'active', total_amount: 1000000, remaining_amount: 1000000,
  je_id: uid(711), created_at: '2020-01-09T20:00:00.000Z', employee_profiles: { id: EMP, user_id: STAFF.userId, nama: 'Penerima' },
  journal_entries: { tanggal: '2020-01-10' },
};

// ── HR: aturan kasbon (pemilik 31 Okt 2026) ──────────────────────────────

{
  // Kasbon lama belum lunas → kasbon baru ditolak sebelum apa pun ditulis
  const db = fakeDb([
    mgr(LOAN_MGR), LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', '/employee_loans?status=eq.active', { data: [{ id: uid(720), remaining_amount: 100000 }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 200000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 422);
  assert.match(res.message, /belum lunas \(sisa Rp100\.000\)/);
  const q = db.find('GET', '/employee_loans?status=eq.active')[0].path;
  assert.match(q, /remaining_amount=gt\.0/);
  assert.match(q, new RegExp(`or=\\(employee_id\\.eq\\.${EMP},and\\(employee_id\\.is\\.null,user_id\\.eq\\.${STAFF.userId}\\)\\)`), 'baris lama tanpa employee_id ikut');
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Melebihi plafon: mingguan harian Rp85rb × 6 = 510rb → maks 255rb
  const db = fakeDb([
    mgr(LOAN_MGR), LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId, { pay_cycle: 'weekly', basic_salary: 0, daily_rate: 85000 })] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 300000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 422);
  assert.equal(res.message, 'Melebihi plafon kasbon Rp255.000 (50% gaji seminggu)');
  // Pengelola non-admin tidak bisa melewati
  const bypass = await handleHr(req('POST', { employee_id: EMP, total_amount: 300000, account_id: ACC, tanggal: '2020-01-10', lewati_aturan: true, alasan_lewati: 'darurat keluarga' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(bypass.status, 403);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Setelan gagal dibaca → 503, bukan "tidak ada aturan"
  const db = fakeDb([
    mgr(LOAN_MGR), ['GET', '/settings?id=eq.1', fail()],
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 100000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 503);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Admin melewati aturan: alasan wajib; dengan alasan → tercatat di audit + peringatan
  const routes = () => [
    LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', '/employee_loans?status=eq.active', { data: [{ id: uid(720), remaining_amount: 100000 }] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/employee_loans', { data: [{ id: uid(721), status: 'active' }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(722) }] }],
  ];
  const body = { employee_id: EMP, total_amount: 200000, account_id: ACC, tanggal: '2020-01-10', lewati_aturan: true };
  const tanpa = fakeDb(routes());
  const r1 = await createHrHandler(deps(tanpa.sbFetch)).handleHr(req('POST', body), ENV, ORIGIN, 'loans', ADMIN);
  assert.equal(r1.status, 422);
  assert.match(r1.message, /alasan/);
  assert.equal(tanpa.calls.filter(c => c.method !== 'GET').length, 0);

  const db = fakeDb(routes());
  const r2 = await createHrHandler(deps(db.sbFetch)).handleHr(req('POST', { ...body, alasan_lewati: 'biaya rumah sakit anak' }), ENV, ORIGIN, 'loans', ADMIN);
  assert.equal(r2.status, 201, r2.message);
  assert.ok(r2.data.warnings.some(w => /dilewati Admin: biaya rumah sakit anak/.test(w)));
  const audit = db.find('POST', '/hr_audit_log')[0].body;
  assert.deepEqual(audit.after.lewati_aturan, { alasan: 'biaya rumah sakit anak', pelanggaran: ['belum_lunas'], plafon: 1500000, sisa_aktif: 100000 });
  assert.match(audit.note, /dilewati/);
}

{
  // Cara potong: bawaan lunas (cicilan = total, tanpa potongan_per_gajian); cicil → nominal per gajian
  const routes = () => [
    mgr(LOAN_MGR), LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/employee_loans', { data: [{ id: uid(723), status: 'active' }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(724) }] }],
  ];
  const base = { employee_id: EMP, total_amount: 400000, account_id: ACC, tanggal: '2020-01-10' };
  const lunas = fakeDb(routes());
  assert.equal((await createHrHandler(deps(lunas.sbFetch)).handleHr(req('POST', { ...base, potongan: 'lunas' }), ENV, ORIGIN, 'loans', LOAN_MGR)).status, 201);
  const b1 = lunas.find('POST', '/employee_loans')[0].body;
  assert.equal(b1.monthly_deduction, 400000);
  assert.equal('potongan_per_gajian' in b1, false, 'kolom baru hanya dikirim kalau terisi');

  const cicil = fakeDb(routes());
  assert.equal((await createHrHandler(deps(cicil.sbFetch)).handleHr(req('POST', { ...base, potongan: 'cicil', potongan_per_gajian: 100000 }), ENV, ORIGIN, 'loans', LOAN_MGR)).status, 201);
  const b2 = cicil.find('POST', '/employee_loans')[0].body;
  assert.equal(b2.potongan_per_gajian, 100000);
  assert.equal(b2.monthly_deduction, 100000);

  const salah = fakeDb(routes());
  const r = await createHrHandler(deps(salah.sbFetch)).handleHr(req('POST', { ...base, potongan: 'cicil', potongan_per_gajian: 500000 }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(r.status, 400);
  assert.equal(salah.find('POST', '/employee_loans').length, 0);
}

{
  // GET /hr/loans/plafon: status aturan untuk form — tanpa angka gaji di respons
  const db = fakeDb([
    mgr(LOAN_MGR), LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId, { pay_cycle: 'weekly', basic_salary: 0, daily_rate: 85000 })] }],
    ['GET', '/employee_loans?status=eq.active', { data: [{ id: uid(720), remaining_amount: 100000 }, { id: uid(725), remaining_amount: 200000 }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('GET', undefined, { path: `/hr/loans/plafon?employee_id=${EMP}` }), ENV, ORIGIN, 'loans/plafon', LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.plafon, 255000);
  assert.equal(res.data.siklus, 'weekly');
  assert.equal(res.data.sisa_aktif, 300000);
  assert.equal(res.data.kasbon_aktif, 2);
  assert.deepEqual(res.data.pelanggaran.map(p => p.kode), ['belum_lunas']);
  assert.equal(res.data.bisa_lewati, false);
  assert.doesNotMatch(JSON.stringify(res.data), /85000|510000|daily_rate|basic_salary/);
  // Tanpa izin kasbon → ditolak
  const staff = await handleHr(req('GET', undefined, { path: `/hr/loans/plafon?employee_id=${EMP}` }), ENV, ORIGIN, 'loans/plafon', STAFF);
  assert.equal(staff.status, 403);
}

{
  // Ubah cara potong: lunas ↔ cicil; form lama (monthly_deduction) mengosongkan potongan_per_gajian
  const routes = () => [mgr(LOAN_MGR), ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [LOAN_ROW] }], ['PATCH', `/employee_loans?id=eq.${LOAN_ID}`, { data: [{ id: LOAN_ID }] }]];
  const cicil = fakeDb(routes());
  assert.equal((await createHrHandler(deps(cicil.sbFetch)).handleHr(req('PUT', { potongan: 'cicil', potongan_per_gajian: 150000 }), ENV, ORIGIN, `loans/${LOAN_ID}`, LOAN_MGR)).status, 200);
  assert.deepEqual(
    (({ monthly_deduction, potongan_per_gajian }) => ({ monthly_deduction, potongan_per_gajian }))(cicil.find('PATCH', '/employee_loans')[0].body),
    { monthly_deduction: 150000, potongan_per_gajian: 150000 },
  );
  const lunas = fakeDb(routes());
  await createHrHandler(deps(lunas.sbFetch)).handleHr(req('PUT', { potongan: 'lunas' }), ENV, ORIGIN, `loans/${LOAN_ID}`, LOAN_MGR);
  const pl = lunas.find('PATCH', '/employee_loans')[0].body;
  assert.equal(pl.monthly_deduction, 1000000, 'lunas = cicilan seluruh kasbon');
  assert.equal(pl.potongan_per_gajian, null);
  const lama = fakeDb(routes());
  await createHrHandler(deps(lama.sbFetch)).handleHr(req('PUT', { monthly_deduction: 250000 }), ENV, ORIGIN, `loans/${LOAN_ID}`, LOAN_MGR);
  assert.equal(lama.find('PATCH', '/employee_loans')[0].body.potongan_per_gajian, null);
}

{
  // Pelunasan bertanggal sebelum pencairan → ditolak sebelum jurnal
  const db = fakeDb([mgr(LOAN_MGR), ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [LOAN_ROW] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { amount: 100000, tanggal: '2020-01-09', account_id: ACC }), ENV, ORIGIN, `loans/${LOAN_ID}/repay`, LOAN_MGR);
  assert.equal(res.status, 400);
  assert.match(res.message, /sebelum tanggal pencairan \(2020-01-10\)/);
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Pelunasan dikirim ulang sesudah kasbon lunas → pelunasan yang sudah ada, bukan "tidak aktif"
  const REF = uid(882);
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [{ ...LOAN_ROW, status: 'paid_off', remaining_amount: 0 }] }],
    ['GET', `/employee_loan_repayments?client_ref=eq.${REF}`, { data: [{ id: uid(712), loan_id: LOAN_ID, je_id: uid(713), employee_loans: { remaining_amount: 0 } }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { amount: 1000000, tanggal: '2020-01-20', account_id: ACC, client_ref: REF }), ENV, ORIGIN, `loans/${LOAN_ID}/repay`, LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.duplicate, true);
  assert.equal(res.data.journal_entry_id, uid(713));
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // Kembar bersamaan: RPC menolak client_ref (23505) → jurnal milik request ini dihapus, pemenang dikembalikan
  const REF = uid(883);
  const JE_REPAY = uid(714);
  let lookups = 0;
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [LOAN_ROW] }],
    ['GET', `/employee_loan_repayments?client_ref=eq.${REF}`, () => ({ data: lookups++ ? [{ id: uid(715), loan_id: LOAN_ID, je_id: uid(716), employee_loans: { remaining_amount: 900000 } }] : [] })],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/journal_entries', { data: [{ id: JE_REPAY }] }],
    ['POST', '/rpc/hr_loan_apply_repayment', { ok: false, status: 409, data: { code: '23505', message: 'Pelunasan ini sudah tercatat' } }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { amount: 100000, tanggal: '2020-01-20', account_id: ACC, client_ref: REF }), ENV, ORIGIN, `loans/${LOAN_ID}/repay`, LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.journal_entry_id, uid(716));
  assert.equal(res.data.remaining_amount, 900000);
  assert.equal(db.find('POST', '/rpc/hr_loan_apply_repayment')[0].body.p_client_ref, REF, 'overload 8 argumen');
  assert.equal(db.exact('DELETE', `/journal_entries?id=eq.${JE_REPAY}`).length, 1, 'jurnal dobel dihapus');
}

{
  // Pelunasan tanpa client_ref (klien lama) → versi 7 argumen
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [LOAN_ROW] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/journal_entries', { data: [{ id: uid(717) }] }],
    ['POST', '/rpc/hr_loan_apply_repayment', { data: 900000 }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { amount: 100000, tanggal: '2020-01-20', account_id: ACC }), ENV, ORIGIN, `loans/${LOAN_ID}/repay`, LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal('p_client_ref' in db.find('POST', '/rpc/hr_loan_apply_repayment')[0].body, false);
}

{
  // Batal kasbon yang tautan jurnalnya kosong: jurnal dicari lewat sumbernya; tidak ada → 422
  // (dulu dibatalkan TANPA jurnal pembalik)
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [{ ...LOAN_ROW, je_id: null }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', {}), ENV, ORIGIN, `loans/${LOAN_ID}/cancel`, LOAN_MGR);
  assert.equal(res.status, 422);
  assert.match(db.find('GET', '/journal_entries?source_type=eq.employee_loan')[0].path, new RegExp(`source_id=eq\\.${LOAN_ID}`));
  assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
}

{
  // ...ketemu → dibalik dari jurnal itu
  const FOUND = uid(718);
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [{ ...LOAN_ROW, je_id: null }] }],
    ['GET', '/journal_entries?source_type=eq.employee_loan', { data: [{ id: FOUND }] }],
    ['GET', `/journal_lines?journal_entry_id=eq.${FOUND}`, { data: [{ coa_id: COA['1-1500'], debit: 1000000, kredit: 0 }, { coa_id: COA['1-1002'], debit: 0, kredit: 1000000 }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(719) }] }],
    ['PATCH', `/employee_loans?id=eq.${LOAN_ID}&status=eq.active`, { data: [{ ...LOAN_ROW, status: 'cancelled' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', {}), ENV, ORIGIN, `loans/${LOAN_ID}/cancel`, LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  const lines = db.find('POST', '/journal_lines')[0].body;
  assert.deepEqual(lines.map(l => [l.coa_id, l.debit, l.kredit]), [[COA['1-1500'], 0, 1000000], [COA['1-1002'], 1000000, 0]]);
}

// ── HR: tagihan ganti rugi (pemilik 25 Nov 2026) ─────────────────────────

const AKUN_GR = ['GET', '/chart_of_accounts?is_header=eq.false', { data: [
  { kode: '4-9001', nama: 'Pendapatan Lain-lain' }, { kode: '5-1002', nama: 'Biaya Material Lacos' },
  { kode: '5-2004', nama: 'Biaya Jasa Vendor' }, { kode: '5-4001', nama: 'Biaya Gaji' }, { kode: '5-8001', nama: 'Beban Penyusutan Kendaraan' },
] }];

{
  // Daftar akun: biaya + Pendapatan Lain-lain, tanpa beban SDM/penyusutan
  const db = fakeDb([mgr(LOAN_MGR), AKUN_GR]);
  const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('GET'), ENV, ORIGIN, 'loans/akun-ganti-rugi', LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.deepEqual(res.data.map(a => a.kode), ['4-9001', '5-1002', '5-2004']);
  assert.match(db.find('GET', '/chart_of_accounts?is_header=eq.false')[0].path, /or=\(kode\.like\.5-\*,kode\.eq\.4-9001\)/);
  // Tanpa hr:loan_manage → 403
  assert.equal((await createHrHandler(deps(fakeDb().sbFetch)).handleHr(req('GET'), ENV, ORIGIN, 'loans/akun-ganti-rugi', STAFF)).status, 403);
}

{
  // Tagihan tanpa uang keluar: Dr 1-1500 / Cr akun biaya; tanpa akun kas, tanpa aturan kasbon
  // (kasbon lama belum lunas tidak menghalangi, nominal di atas plafon tetap boleh)
  const db = fakeDb([
    mgr(LOAN_MGR), LOAN_SETTINGS, AKUN_GR,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId, { pay_cycle: 'weekly', basic_salary: 0, daily_rate: 85000 })] }],
    ['GET', '/employee_loans?status=eq.active', { data: [{ id: uid(720), remaining_amount: 100000, jenis: 'kasbon' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/employee_loans', { data: [{ id: uid(730), status: 'active', jenis: 'ganti_rugi' }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(731) }] }],
  ]);
  const body = { jenis: 'ganti_rugi', employee_id: EMP, total_amount: 300000, coa_kode: '5-2004', tanggal: '2020-01-10', notes: 'Sticker rusak INV-1' };
  const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('POST', body), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 201, res.message);
  const loan = db.find('POST', '/employee_loans')[0].body;
  assert.equal(loan.jenis, 'ganti_rugi');
  assert.equal(loan.notes, 'Sticker rusak INV-1');
  assert.equal(loan.monthly_deduction, 300000, 'bawaan: lunas di gajian berikutnya');
  const je = db.exact('POST', '/journal_entries')[0].body;
  assert.equal(je.memo, 'Tagihan ganti rugi karyawan');
  assert.equal(je.source_type, 'employee_loan');
  const lines = db.find('POST', '/journal_lines')[0].body;
  assert.deepEqual(lines.map(l => [l.coa_id, l.debit, l.kredit]), [[COA['1-1500'], 300000, 0], [COA['5-2004'], 0, 300000]]);
  assert.equal(db.find('GET', '/employee_loans?status=eq.active').length, 0, 'aturan kasbon tidak dibaca');
  assert.equal(db.find('GET', '/chart_of_accounts?linked_account_id').length, 0, 'tanpa akun kas');
  const audit = db.find('POST', '/hr_audit_log')[0].body;
  assert.equal(audit.action, 'charge');
  assert.equal(audit.after.jenis, 'ganti_rugi');
  assert.equal(audit.after.coa_kode, '5-2004');
  assert.doesNotMatch(JSON.stringify(db.find('POST', '/journal_')), /Penerima|Sticker/, 'memo & keterangan jurnal tanpa nama/alasan');
}

{
  // Alasan wajib, akun di luar daftar ditolak, jenis lain ditolak — tidak ada yang ditulis
  const routes = () => [mgr(LOAN_MGR), LOAN_SETTINGS, AKUN_GR, ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }]];
  const base = { jenis: 'ganti_rugi', employee_id: EMP, total_amount: 178500, coa_kode: '5-2004', tanggal: '2020-01-10', notes: 'Sticker rusak' };
  for (const [over, status, pola] of [
    [{ notes: '' }, 422, /alasan/],
    [{ notes: 'abc' }, 422, /alasan/],
    [{ coa_kode: '5-4001' }, 400, /akun biaya/],
    [{ coa_kode: undefined }, 400, /akun biaya/],
    [{ jenis: 'denda' }, 400, /Jenis/],
  ]) {
    const db = fakeDb(routes());
    const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('POST', { ...base, ...over }), ENV, ORIGIN, 'loans', LOAN_MGR);
    assert.equal(res.status, status, JSON.stringify(over));
    assert.match(res.message, pola);
    assert.equal(db.calls.filter(c => c.method !== 'GET').length, 0);
  }
  // Untuk diri sendiri → pengelola lain
  const self = fakeDb([mgr(LOAN_MGR, EMP), ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(LOAN_MGR.userId)] }]]);
  const rs = await createHrHandler(deps(self.sbFetch)).handleHr(req('POST', base), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(rs.status, 403);
  assert.match(rs.message, /ganti rugi/);
}

{
  // Kasbon baru: tagihan ganti rugi yang belum lunas tidak dihitung "kasbon lama belum lunas"
  const db = fakeDb([
    mgr(LOAN_MGR), LOAN_SETTINGS,
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }],
    ['GET', '/employee_loans?status=eq.active', { data: [{ id: uid(732), remaining_amount: 178500, jenis: 'ganti_rugi' }] }],
    ['GET', `/chart_of_accounts?linked_account_id=eq.${ACC}`, { data: [{ id: COA['1-1002'], kode: '1-1002' }] }],
    ['GET', '/chart_of_accounts?kode=in.', coaByKode],
    ['POST', '/employee_loans', { data: [{ id: uid(733), status: 'active' }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(734) }] }],
  ]);
  const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('POST', { employee_id: EMP, total_amount: 200000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 201, res.message);
  assert.equal('jenis' in db.find('POST', '/employee_loans')[0].body, false, 'kasbon tidak mengirim jenis (bawaan kolom)');
  assert.equal(db.exact('POST', '/journal_entries')[0].body.memo, 'Pencairan kasbon karyawan');
}

{
  // Batal tagihan ganti rugi → pembalik dari jurnal aslinya (Dr akun biaya / Cr 1-1500), memo sendiri
  const db = fakeDb([
    mgr(LOAN_MGR),
    ['GET', `/employee_loans?id=eq.${LOAN_ID}`, { data: [{ ...LOAN_ROW, jenis: 'ganti_rugi' }] }],
    ['GET', `/journal_lines?journal_entry_id=eq.${LOAN_ROW.je_id}`, { data: [{ coa_id: COA['1-1500'], debit: 1000000, kredit: 0 }, { coa_id: COA['5-2004'], debit: 0, kredit: 1000000 }] }],
    ['POST', '/journal_entries', { data: [{ id: uid(735) }] }],
    ['PATCH', `/employee_loans?id=eq.${LOAN_ID}&status=eq.active`, { data: [{ ...LOAN_ROW, status: 'cancelled' }] }],
  ]);
  const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('POST', {}), ENV, ORIGIN, `loans/${LOAN_ID}/cancel`, LOAN_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(db.exact('POST', '/journal_entries')[0].body.memo, 'Pembatalan tagihan ganti rugi karyawan');
  assert.deepEqual(db.find('POST', '/journal_lines')[0].body.map(l => [l.coa_id, l.debit, l.kredit]), [[COA['1-1500'], 0, 1000000], [COA['5-2004'], 1000000, 0]]);
}

// ── Absensi: agent & izin ────────────────────────────────────────────────

{
  const db = fakeDb();
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const secret = 's'.repeat(32);
  const sync = (env, headers) => handleAttendance(req('POST', { device: {}, logs: [] }, { headers }), env, ORIGIN, 'agent/sync', null);

  assert.equal((await sync({}, { Authorization: `Bearer ${secret}` })).status, 503, 'tanpa secret di server = fail-closed');
  assert.equal((await sync({ ATTENDANCE_AGENT_TOKEN: 'pendek' }, { Authorization: 'Bearer pendek' })).status, 503, 'secret pendek ditolak');
  assert.equal((await sync({ ATTENDANCE_AGENT_TOKEN: secret }, {})).status, 401);
  assert.equal((await sync({ ATTENDANCE_AGENT_TOKEN: secret }, { Authorization: `Bearer ${secret}x` })).status, 401);
  assert.equal(db.calls.length, 0, 'request tanpa secret valid tidak menyentuh DB');
  const passed = await sync({ ATTENDANCE_AGENT_TOKEN: secret }, { 'x-agent-secret': secret });
  assert.equal(passed.status, 400, 'lolos autentikasi, lalu validasi device berjalan');
  assert.match(passed.message, /IP/);
}

{
  // Device yang diblokir admin tidak bisa mendaftar ulang lewat agent
  const secret = 's'.repeat(32);
  const db = fakeDb([['GET', '/attendance_devices?agent_device_id=eq.ZK001', { data: [{ id: uid(800), agent_device_id: 'ZK001', status: 'blocked' }] }]]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('POST', { device: { agent_device_id: 'ZK001', ip: '192.168.1.20' }, logs: [] }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal(res.status, 403);
  assert.equal(db.find('PATCH', '/attendance_devices').length + db.find('POST', '/attendance_').length, 0);
}

{
  const db = fakeDb();
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const call = (method, sub, user, body) => handleAttendance(req(method, body, { path: `/attendance/${sub}` }), ENV, ORIGIN, sub, user);

  // Nama role 'cs' bukan izin
  assert.equal((await call('GET', 'me', CS_NO_PERM)).status, 403);
  assert.equal((await call('GET', 'devices', CS_NO_PERM)).status, 403);
  assert.equal((await call('POST', 'import-xls', CS_NO_PERM, { rows: [] })).status, 403);
  // absensi:view = absensi diri sendiri saja
  assert.equal((await call('GET', 'mapping', STAFF)).status, 403);
  assert.equal((await call('GET', 'devices', STAFF)).status, 403);
  assert.equal((await call('GET', 'policy', STAFF)).status, 403);
  // Kebijakan potongan = gaji → butuh hr:payroll_process, bukan izin absensi
  assert.equal((await call('PUT', 'policy', ATT_MGR, { attendance_late_deduction_per_minute: 0 })).status, 403);
  assert.equal(db.calls.length, 0);
  assert.equal((await call('GET', 'me', undefined)).status, 401);
}

{
  // Koreksi absensi diri sendiri → ditolak; jam masuk/pulang butuh edit_clock
  const db = fakeDb([
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [{ id: EMP, user_id: ATT_MGR.userId, nama: 'Saya' }] }],
    ['GET', `/employee_profiles?id=eq.${EMP_2}`, { data: [{ id: EMP_2, user_id: uid(99), nama: 'Orang Lain' }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const adjust = (employeeId, extra = {}) => handleAttendance(
    req('PUT', { employee_id: employeeId, attendance_date: '2020-01-06', status: 'present', note: 'lupa tap', ...extra }, { path: '/attendance/adjustments' }),
    ENV, ORIGIN, 'adjustments', ATT_MGR,
  );
  assert.equal((await adjust(EMP)).status, 403);
  const clock = await adjust(EMP_2, { check_in: '08:00', check_out: '17:00' });
  assert.equal(clock.status, 403);
  assert.match(clock.message, /edit_clock/);
  assert.equal(db.find('POST', '/attendance_day_adjustments').length + db.find('PATCH', '/attendance_day_adjustments').length, 0);
}

{
  // Agent tidak bisa membaca mesin → status offline + alasan, BUKAN "online, baru sinkron"
  const secret = 's'.repeat(32);
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.ZK002', { data: [{ id: uid(860), agent_device_id: 'ZK002', status: 'online', source: 'agent' }] }],
    ['PATCH', `/attendance_devices?id=eq.${uid(860)}`, ({ body }) => ({ data: [{ id: uid(860), agent_device_id: 'ZK002', ...body }] })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('POST', { device: { agent_device_id: 'ZK002', ip: '192.168.1.10', status: 'offline', error: 'timed out' }, logs: [] }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal(res.status, 200);
  assert.equal(res.data.reachable, false);
  const patches = db.find('PATCH', '/attendance_devices');
  assert.equal(patches.length, 1, 'tidak ada PATCH last_sync_at');
  assert.equal(patches[0].body.status, 'offline');
  assert.equal(patches[0].body.last_error, 'timed out');
  assert.equal('source' in patches[0].body, false, 'sumber yang sudah ada tidak ditimpa');
  assert.equal(db.find('POST', '/attendance_sync_runs').length, 0);
}

{
  // Agent baru → sumber 'agent'; terbaca → last_sync_at + status online + last_error dihapus
  const secret = 's'.repeat(32);
  const db = fakeDb([
    ['POST', '/attendance_devices', ({ body }) => ({ data: [{ id: uid(861), ...body }] })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('POST', { device: { agent_device_id: 'ZK003', ip: '192.168.1.11', status: 'online' }, logs: [] }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal(res.status, 200);
  const created = db.find('POST', '/attendance_devices')[0].body;
  assert.equal(created.source, 'agent');
  assert.equal(created.status, 'online');
  const sync = db.find('PATCH', `/attendance_devices?id=eq.${uid(861)}`)[0]?.body;
  assert.ok(sync?.last_sync_at);
  assert.equal(sync.last_error, null);
  // Namespace impor XLS tidak bisa dipakai agent
  const xls = await handleAttendance(
    req('POST', { device: { agent_device_id: 'zkteco-xls-import', ip: '1.1.1.1' }, logs: [] }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal(xls.status, 400);
}

{
  // absensi:import (CS): impor XLS boleh, pengelolaan lain tidak
  const IMPORTER = { userId: uid(9), permissions: ['absensi:import'] };
  const db = fakeDb();
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const call = (method, sub, body) => handleAttendance(req(method, body, { path: `/attendance/${sub}` }), ENV, ORIGIN, sub, IMPORTER);
  const imp = await call('POST', 'import-xls', { agent_device_id: 'zkteco-xls-import', logs: [] });
  assert.equal(imp.status, 200, imp.message);
  for (const [m, sub] of [['GET', 'devices'], ['GET', 'mapping'], ['GET', 'logs'], ['PUT', 'adjustments'], ['PUT', 'calendar'], ['GET', 'me']]) {
    assert.equal((await call(m, sub, {})).status, 403, `${m} ${sub}`);
  }
}

{
  // Setujui perangkat lama tanpa sumber → jadi ADMS; perangkat agent tidak diubah sumbernya
  const db = fakeDb([
    ['GET', `/attendance_devices?id=eq.${uid(870)}`, { data: [{ id: uid(870), status: 'online', source: null, name: 'Lama' }] }],
    ['GET', `/attendance_devices?id=eq.${uid(871)}`, { data: [{ id: uid(871), status: 'blocked', source: 'agent', name: 'Agent' }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const approve = (id) => handleAttendance(req('PATCH', { status: 'online' }, { path: `/attendance/devices/${id}` }), ENV, ORIGIN, `devices/${id}`, ATT_MGR);
  assert.equal((await approve(uid(870))).status, 200);
  assert.equal((await approve(uid(871))).status, 200);
  const [legacy, agent] = db.find('PATCH', '/attendance_devices').map(c => c.body);
  assert.equal(legacy.source, 'adms');
  assert.equal('source' in agent, false);
}

{
  // Jam pulang harus setelah jam masuk (yang dikirim atau yang tersimpan)
  const db = fakeDb([['GET', '/settings?id=eq.1', { data: [{ ...SETTINGS_ROW, attendance_start_time: '08:00:00' }] }]]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const put = (body) => handleAttendance(req('PUT', body, { path: '/attendance/policy' }), ENV, ORIGIN, 'policy', PAYROLL_MGR);
  assert.equal((await put({ attendance_end_time: '07:30' })).status, 400);
  assert.equal((await put({ attendance_start_time: '09:00', attendance_end_time: '08:30' })).status, 400);
  assert.equal((await put({ attendance_end_time: '25:00' })).status, 400);
  assert.equal(db.find('PATCH', '/settings').length, 0);
  assert.equal((await put({ attendance_end_time: '17:00' })).status, 200);
  assert.deepEqual(db.find('PATCH', '/settings')[0].body, { attendance_end_time: '17:00' });
  assert.equal((await put({ attendance_end_time: '' })).status, 200);
  assert.deepEqual(db.find('PATCH', '/settings')[1].body, { attendance_end_time: null }, 'kosong = aturan mati');
  // Jalur yang dipakai form kebijakan di UI (PUT /hr/payroll/settings) memakai aturan yang sama
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const viaPayroll = await handlePayroll(req('PUT', { attendance_end_time: '07:00' }), ENV, ORIGIN, 'settings', PAYROLL_MGR);
  assert.equal(viaPayroll.status, 400);
  assert.match(viaPayroll.message, /Jam pulang/);
  assert.equal(db.find('PATCH', '/settings').length, 2);
}

{
  // Agent mengklaim pendaftaran ADMS yang belum disetujui (bisa dibuat siapa pun lewat /iclock):
  // sumber jadi 'agent'. ADMS yang SUDAH disetujui admin tetap 'adms'.
  const secret = 's'.repeat(32);
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.ZK-PEND', { data: [{ id: uid(880), agent_device_id: 'ZK-PEND', status: 'pending', source: 'adms' }] }],
    ['GET', '/attendance_devices?agent_device_id=eq.ZK-ADMS', { data: [{ id: uid(881), agent_device_id: 'ZK-ADMS', status: 'online', source: 'adms' }] }],
    ['PATCH', '/attendance_devices?id=eq.', ({ path, body }) => ({ data: [{ id: path.split('eq.')[1], ...body }] })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const sync = (sn) => handleAttendance(
    req('POST', { device: { agent_device_id: sn, ip: '192.168.1.30' }, logs: [] }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal((await sync('ZK-PEND')).status, 200);
  assert.equal((await sync('ZK-ADMS')).status, 200);
  const first = (id) => db.find('PATCH', `/attendance_devices?id=eq.${id}`)[0].body;
  assert.equal(first(uid(880)).source, 'agent', 'pendaftaran pending diklaim agent');
  assert.equal('source' in first(uid(881)), false, 'ADMS yang disetujui tidak diubah');
}

{
  // Setujui baris ber-ID impor XLS (mis. terdaftar lewat /iclock sebelum impor pertama) →
  // sumbernya 'xls', TIDAK PERNAH 'adms'
  const db = fakeDb([
    ['GET', `/attendance_devices?id=eq.${uid(882)}`, { data: [{ id: uid(882), agent_device_id: 'zkteco-xls-import', status: 'pending', source: null, name: 'x' }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('PATCH', { status: 'online' }, { path: `/attendance/devices/${uid(882)}` }), ENV, ORIGIN, `devices/${uid(882)}`, ATT_MGR);
  assert.equal(res.status, 200);
  assert.equal(db.find('PATCH', '/attendance_devices')[0].body.source, 'xls');
}

{
  // Impor XLS meluruskan baris perangkat impor yang sumbernya bukan 'xls'
  const local = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.zkteco-xls-import', { data: [{ id: uid(883), source: null, status: 'pending' }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('POST', { agent_device_id: 'zkteco-xls-import', logs: [{ device_user_id: '7', punch_time: local }] }, { path: '/attendance/import-xls' }),
    ENV, ORIGIN, 'import-xls', ATT_MGR,
  );
  assert.equal(res.status, 200, res.message);
  const fix = db.find('PATCH', `/attendance_devices?id=eq.${uid(883)}`)[0]?.body;
  assert.equal(fix?.source, 'xls');
  assert.equal(fix?.status, 'online');
}

// ── ADMS (push mesin) ────────────────────────────────────────────────────

const adms = (sbFetch) => createAdmsPushHandler({ sbFetch });
const admsReq = (query, { method = 'GET', body, path = '/iclock/cdata' } = {}) =>
  new Request(`https://api.test${path}?${query}`, { method, body });

{
  // SN tidak dikenal → didaftarkan 'pending', lognya ditolak
  const db = fakeDb();
  const res = await adms(db.sbFetch)(admsReq('SN=NEWSN01&options=all'), ENV);
  assert.equal(res.status, 403);
  const reg = db.find('POST', '/attendance_devices')[0]?.body;
  assert.equal(reg?.agent_device_id, 'NEWSN01');
  assert.equal(reg?.status, 'pending');
  assert.equal(reg?.source, 'adms');
}

{
  // Tap palsu lewat ADMS memakai ID agent / namespace impor XLS / perangkat lama tanpa sumber:
  // statusnya 'online', tapi bukan perangkat ADMS → ditolak, tidak ada log (audit 9 Okt 2026)
  const local = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.ZKT-LOCAL-01', { data: [{ id: uid(850), status: 'online', source: 'agent' }] }],
    ['GET', '/attendance_devices?agent_device_id=eq.zkteco-xls-import', { data: [{ id: uid(851), status: 'online', source: 'xls' }] }],
    ['GET', '/attendance_devices?agent_device_id=eq.LAMA001', { data: [{ id: uid(852), status: 'online', source: null }] }],
  ]);
  const handle = adms(db.sbFetch);
  for (const sn of ['ZKT-LOCAL-01', 'zkteco-xls-import', 'LAMA001']) {
    const res = await handle(admsReq(`SN=${sn}&table=ATTLOG`, { method: 'POST', body: `7\t1\t${local}\t0\t0\n` }), ENV);
    assert.equal(res.status, 403, sn);
  }
  assert.equal(db.find('POST', '/attendance_logs').length, 0);
  assert.equal(db.find('POST', '/attendance_devices').length, 0, 'perangkat yang sudah ada tidak didaftarkan ulang');
  assert.equal(db.find('PATCH', '/attendance_devices').length, 0);
}

{
  // ID impor XLS yang BELUM ada di DB → tidak didaftarkan pending (dulu terdaftar, dan kalau
  // disetujui admin jadi pintu tap palsu). Tidak menyentuh DB sama sekali.
  const db = fakeDb();
  const res = await adms(db.sbFetch)(admsReq('SN=zkteco-xls-import&options=all'), ENV);
  assert.equal(res.status, 403);
  assert.equal(db.calls.length, 0);
}

{
  // Antrean pending penuh → tidak menambah baris baru
  const db = fakeDb([['GET', '/attendance_devices?status=eq.pending', { data: Array.from({ length: 20 }, (_, i) => ({ id: uid(810 + i) })) }]]);
  const res = await adms(db.sbFetch)(admsReq('SN=FLOOD99'), ENV);
  assert.equal(res.status, 403);
  assert.equal(db.find('POST', '/attendance_devices').length, 0);
}

{
  // SN tidak valid / device pending / diblokir → ditolak tanpa menyimpan log
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.PEND001', { data: [{ id: uid(820), status: 'pending' }] }],
    ['GET', '/attendance_devices?agent_device_id=eq.BLOCK01', { data: [{ id: uid(821), status: 'blocked' }] }],
  ]);
  const handle = adms(db.sbFetch);
  assert.equal((await handle(admsReq('SN=a%20b'), ENV)).status, 400);
  const body = '7\t1\t2020-01-06 08:00:00\t0\t0\n';
  assert.equal((await handle(admsReq('SN=PEND001&table=ATTLOG', { method: 'POST', body }), ENV)).status, 403);
  assert.equal((await handle(admsReq('SN=BLOCK01&table=ATTLOG', { method: 'POST', body }), ENV)).status, 403);
  assert.equal(db.find('POST', '/attendance_logs').length, 0);
}

{
  // Device disetujui → log tersimpan, waktu tanpa zona dibaca WIB. Urutan resmi protokol PUSH
  // (PIN, waktu, status, verify, workcode — dulu selalu ditolak) dan urutan lama sama-sama diterima.
  const wibStamp = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const local = wibStamp(Date.now() - 3600000);
  const local2 = wibStamp(Date.now() - 1800000);
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online', source: 'adms' }] }],
    ['GET', '/attendance_device_users?agent_device_id=eq.OK00001', { data: [{ device_user_id: '7', employee_id: EMP, app_user_id: null }] }],
    ['POST', '/attendance_logs', ({ body }) => ({ data: body.map((r, i) => ({ id: uid(840 + i), punch_time: r.punch_time })) })],
  ]);
  const body = `7\t${local}\t0\t15\t0\t0\t0\r\n8\t1\t${local2}\t1\t0\r\nrusak\r\n`;
  const res = await adms(db.sbFetch)(admsReq('SN=OK00001&table=ATTLOG', { method: 'POST', body }), ENV);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'OK: 3', 'jumlah baris yang selesai diproses — baris rusak tidak memancing kirim ulang');
  const [official, legacy] = db.find('POST', '/attendance_logs')[0].body;
  assert.equal(official.punch_time, new Date(`${local.replace(' ', 'T')}+07:00`).toISOString());
  assert.equal(official.employee_id, EMP);
  assert.equal(official.device_id, uid(830));
  assert.equal(official.status, '0');
  assert.equal(official.verify_type, '15');
  assert.equal(legacy.device_user_id, '8');
  assert.equal(legacy.punch_time, new Date(`${local2.replace(' ', 'T')}+07:00`).toISOString());
  assert.equal(legacy.status, '1');
  const touched = db.find('PATCH', `/attendance_devices?id=eq.${uid(830)}`).at(-1).body;
  assert.match(touched.last_error, /1 baris ATTLOG ditolak.*rusak/, 'baris yang ditolak terlihat di tab Device');
  assert.ok(touched.last_sync_at);
}

{
  // Handshake: opsi diawali "GET OPTION FROM: <SN>"; kiriman tanpa table=ATTLOG tidak diparse
  const local = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online', source: 'adms' }] }]]);
  const handle = adms(db.sbFetch);
  const hello = await handle(admsReq('SN=OK00001&options=all'), ENV);
  assert.equal(hello.status, 200);
  assert.match(await hello.text(), /^GET OPTION FROM: OK00001\r\nATTLOGStamp=/);
  for (const q of ['SN=OK00001', 'SN=OK00001&table=OPERLOG']) {
    const r = await handle(admsReq(q, { method: 'POST', body: `7\t${local}\t0\t1\t0\n` }), ENV);
    assert.equal(await r.text(), 'OK', q);
  }
  assert.equal(db.find('POST', '/attendance_logs').length, 0);
}

{
  // PIN yang dipindah ke karyawan lain: log bertanggal sebelum masa berlaku mappingnya tidak
  // ditautkan ke pemegang baru (datang belakangan, mis. mesin lama offline)
  const wibStamp = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const old = wibStamp(Date.now() - 3 * 86400000);
  const fresh = wibStamp(Date.now() - 3600000);
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online', source: 'adms' }] }],
    ['GET', '/attendance_device_users?agent_device_id=eq.OK00001', { data: [{ device_user_id: '7', employee_id: EMP_2, app_user_id: null, valid_from: fresh.slice(0, 10) }] }],
    ['POST', '/attendance_logs', ({ body }) => ({ data: body.map((r, i) => ({ id: uid(845 + i), punch_time: r.punch_time })) })],
  ]);
  const res = await adms(db.sbFetch)(admsReq('SN=OK00001&table=ATTLOG', { method: 'POST', body: `7\t${old}\t0\t1\n7\t${fresh}\t0\t1\n` }), ENV);
  assert.equal(res.status, 200);
  const [before, after] = db.find('POST', '/attendance_logs')[0].body;
  assert.equal(before.employee_id, null, 'tap pemilik lama tidak diwarisi');
  assert.equal(after.employee_id, EMP_2);
}

{
  // Log baru masuk ke rentang absensi payroll yang sudah final → payroll ditandai basi
  const wibStamp = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const local = wibStamp(Date.now() - 3600000);
  const day = local.slice(0, 10);
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online', source: 'adms' }] }],
    ['POST', '/attendance_logs', ({ body }) => ({ data: body.map((r, i) => ({ id: uid(846 + i), punch_time: r.punch_time })) })],
    ['GET', '/payrolls?status=in.(finalized)', { data: [{ id: P, status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: day, period_end: day, att_start: day, att_end: day }] }],
    ['PATCH', `/payrolls?id=in.(${P})`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ]);
  const res = await adms(db.sbFetch)(admsReq('SN=OK00001&table=ATTLOG', { method: 'POST', body: `7\t${local}\t0\t1\n` }), ENV);
  assert.equal(res.status, 200);
  assert.match(db.find('PATCH', `/payrolls?id=in.(${P})`)[0].body.stale_reason, /Log mesin absensi baru/);
}

{
  // Gagal simpan → error supaya mesin mengirim ulang (dulu dibalas "OK: 0")
  const wibStamp = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online', source: 'adms' }] }],
    ['POST', '/attendance_logs', fail()],
  ]);
  const res = await adms(db.sbFetch)(admsReq('SN=OK00001&table=ATTLOG', { method: 'POST', body: `7\t1\t${wibStamp}\t0\t0\n` }), ENV);
  assert.equal(res.status, 500);
}

// ── Fail-closed: pengecekan yang gagal tidak boleh dibaca "tidak ada" ─────

{
  // Cek tutup buku gagal → pembayaran ditolak (dulu dianggap periode terbuka)
  const db = fakeDb(payRoutes([['GET', '/closed_periods', fail()]]));
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', PAY_BODY), ENV, ORIGIN, `${P}/pay`, PAYROLL_MGR);
  assert.equal(res.status, 422);
  assert.match(res.message, /Gagal memeriksa periode tutup buku/);
  assert.equal(db.find('PATCH', '/payrolls').length, 0);
}

{
  // Batal bayar: pencarian jurnal pembayaran gagal → tidak dibatalkan
  // (dulu status kembali finalized tanpa jurnalnya dihapus → bayar ulang = kas keluar dua kali)
  const db = fakeDb([
    ['GET', `/payrolls?id=eq.${P}&select=`, { data: [{ ...FINALIZED_ROW, status: 'paid', paid_je_id: null, paid_at: '2020-02-05T03:00:00.000Z' }] }],
    ['GET', '/journal_entries?source_type=eq.payroll', fail()],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', {}), ENV, ORIGIN, `${P}/unpay`, PAYROLL_MGR);
  assert.equal(res.status, 500);
  assert.equal(db.find('PATCH', '/payrolls').length, 0);
}

{
  // Pengajuan cuti: kalender gagal dibaca → ditolak, bukan libur dihitung hari kerja
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, user_id: STAFF.userId, nama: 'Saya', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly', leave_quota: 12 }] }],
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
    ['GET', '/attendance_calendar', fail()],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { leave_type: 'annual', start_date: '2020-01-03', end_date: '2020-01-06' }), ENV, ORIGIN, 'leaves', STAFF);
  assert.equal(res.status, 500);
  assert.match(res.message, /kalender kerja/);
  assert.equal(db.find('POST', '/leave_requests').length, 0);
}

{
  // SPKL: gagal membaca SPKL lain di tanggal itu → ditolak, batas jam tetap berlaku
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, user_id: STAFF.userId, nama: 'Saya', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly', leave_quota: 12 }] }],
    ['GET', '/settings?id=eq.1', { data: [SETTINGS_ROW] }],
    ['GET', '/overtime_requests?employee_id=', fail()],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { date: '2020-01-06', duration_hours: 3, reason: 'deadline' }), ENV, ORIGIN, 'overtime', STAFF);
  assert.equal(res.status, 500, res.message);
  assert.match(res.message, /SPKL lain/);
  assert.equal(db.find('POST', '/overtime_requests').length, 0);
}

{
  // ADMS: mapping PIN gagal dibaca → mesin diminta kirim ulang, log tidak disimpan tanpa karyawan
  const local = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online', source: 'adms' }] }],
    ['GET', '/attendance_device_users?agent_device_id=eq.OK00001', fail()],
  ]);
  const res = await adms(db.sbFetch)(admsReq('SN=OK00001&table=ATTLOG', { method: 'POST', body: `7\t1\t${local}\t0\t0\n` }), ENV);
  assert.equal(res.status, 500);
  assert.equal(db.find('POST', '/attendance_logs').length, 0);
}

// ── Absensi: mapping & bootstrap ─────────────────────────────────────────

{
  // Memindahkan PIN (dan log lamanya) ke profil sendiri = koreksi absensi sendiri
  const MAP_ID = uid(850);
  const db = fakeDb([
    ['GET', `/attendance_device_users?id=eq.${MAP_ID}`, { data: [{ id: MAP_ID, agent_device_id: 'OK00001', device_user_id: '7', employee_id: EMP_2, app_user_id: uid(99) }] }],
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [{ id: EMP, user_id: ATT_MGR.userId }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('PUT', { id: MAP_ID, employee_id: EMP, backfill_from: '2020-01-01' }, { path: '/attendance/mapping' }),
    ENV, ORIGIN, 'mapping', ATT_MGR,
  );
  assert.equal(res.status, 403);
  assert.equal(db.find('PATCH', '/attendance_').length, 0);
}

{
  // Mapping ke orang lain dengan tanggal: pengecekan payroll dulu, gagal = tidak menulis apa pun
  const MAP_ID = uid(851);
  const db = fakeDb([
    ['GET', `/attendance_device_users?id=eq.${MAP_ID}`, { data: [{ id: MAP_ID, agent_device_id: 'OK00001', device_user_id: '8', employee_id: null, app_user_id: null }] }],
    ['GET', `/employee_profiles?id=eq.${EMP_2}`, { data: [{ id: EMP_2, user_id: uid(99) }] }],
    ['GET', '/payrolls?status=in.', fail()],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('PUT', { id: MAP_ID, employee_id: EMP_2, backfill_from: '2020-01-01' }, { path: '/attendance/mapping' }),
    ENV, ORIGIN, 'mapping', ATT_MGR,
  );
  assert.equal(res.status, 500);
  assert.equal(db.find('PATCH', '/attendance_').length, 0);
}

{
  // Bootstrap tanpa hr:employee_manage: hanya mapping ke profil yang sudah ada, tidak membuat profil
  const db = fakeDb([
    ['GET', '/attendance_device_users?employee_id=is.null', { data: [
      { id: uid(860), agent_device_id: 'OK00001', device_user_id: '1', name: 'Budi Santoso' },
      { id: uid(861), agent_device_id: 'OK00001', device_user_id: '2', name: 'Orang Baru' },
      { id: uid(862), agent_device_id: 'OK00001', device_user_id: '3', name: 'Pengelola Absensi' },
    ] }],
    ['GET', '/employee_profiles?select=id,user_id,nama', { data: [
      { id: EMP, user_id: null, nama: 'Budi Santoso' },
      { id: EMP_2, user_id: ATT_MGR.userId, nama: 'Pengelola Absensi' },
    ] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('POST', {}, { path: '/attendance/bootstrap-employees' }), ENV, ORIGIN, 'bootstrap-employees', ATT_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(db.find('POST', '/employee_profiles').length, 0, 'membuat profil karyawan butuh izin HR');
  assert.equal(res.data.created, 0);
  assert.equal(res.data.not_created, 1);
  const mapped = db.find('POST', '/attendance_device_users?on_conflict=id')[0]?.body || [];
  assert.deepEqual(mapped.map(r => r.employee_id), [EMP], 'profil milik sendiri tidak dimapping otomatis');
  assert.ok(res.data.warnings.some(w => /hr:employee_manage/.test(w)));
}

{
  // PATCH device selalu mengembalikan objek (JSON null = "sesi habis" di frontend)
  const DEV = uid(870);
  const db = fakeDb([
    ['GET', `/attendance_devices?id=eq.${DEV}`, { data: [{ id: DEV, status: 'pending', name: 'ZKTeco X' }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('PATCH', { status: 'online' }, { path: `/attendance/devices/${DEV}` }), ENV, ORIGIN, `devices/${DEV}`, ATT_MGR);
  assert.equal(res.status, 200);
  assert.ok(res.data && typeof res.data === 'object');
}

// ── Absensi: audit 10 Okt 2026 ───────────────────────────────────────────

{
  // Kiriman agent terlalu besar → 413 TANPA menandai perangkat online; sebabnya tercatat
  const secret = 's'.repeat(32);
  const db = fakeDb();
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const logs = Array.from({ length: 20001 }, () => ({ device_user_id: '1', punch_time: '2020-01-06 08:00:00' }));
  const res = await handleAttendance(
    req('POST', { device: { agent_device_id: 'ZK009', ip: '192.168.1.9', status: 'online' }, logs }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal(res.status, 413);
  assert.equal(db.find('POST', '/attendance_devices').length, 0);
  const patches = db.find('PATCH', '/attendance_devices');
  assert.equal(patches.length, 1);
  assert.match(patches[0].path, /agent_device_id=eq\.ZK009&status=neq\.blocked/);
  assert.deepEqual(Object.keys(patches[0].body).sort(), ['last_error', 'updated_at'], 'status & last_seen tidak disentuh');
  assert.match(patches[0].body.last_error, /5\.000/);
}

{
  // Server gagal menyimpan log agent → last_error di perangkat (dulu hanya di konsol agent)
  const secret = 's'.repeat(32);
  const db = fakeDb([
    ['POST', '/attendance_devices', ({ body }) => ({ data: [{ id: uid(862), ...body }] })],
    ['POST', '/attendance_logs', fail('disk full')],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const local = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const res = await handleAttendance(
    req('POST', { device: { agent_device_id: 'ZK010', ip: '192.168.1.10' }, logs: [{ device_user_id: '1', punch_time: local }] }, { headers: { Authorization: `Bearer ${secret}` } }),
    { ATTENDANCE_AGENT_TOKEN: secret }, ORIGIN, 'agent/sync', null,
  );
  assert.equal(res.status, 500);
  const last = db.find('PATCH', `/attendance_devices?id=eq.${uid(862)}`).at(-1)?.body;
  assert.match(last?.last_error, /Server gagal menyimpan: disk full/);
  assert.equal(last?.last_sync_at, undefined, 'tidak tercatat "baru sinkron"');
}

{
  // Impor XLS non-admin: baris untuk ID mesin milik pengimpor sendiri dilewati; jumlah per PIN diaudit
  const IMPORTER = { userId: uid(9), permissions: ['absensi:import'] };
  const local = (h) => new Date(Date.now() - h * 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.zkteco-xls-import', { data: [{ id: uid(863), source: 'xls', status: 'online' }] }],
    ['GET', '/attendance_device_users?agent_device_id=eq.zkteco-xls-import', { data: [
      { device_user_id: '5', employee_id: EMP, app_user_id: IMPORTER.userId },
      { device_user_id: '6', employee_id: EMP_2, app_user_id: null },
    ] }],
    ['GET', `/employee_profiles?user_id=eq.${IMPORTER.userId}`, { data: [{ id: EMP }] }],
    ['POST', '/attendance_logs', ({ body }) => ({ data: body.map((r, i) => ({ id: uid(864 + i), punch_time: r.punch_time })) })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('POST', {
    agent_device_id: 'zkteco-xls-import',
    logs: [
      { device_user_id: '5', punch_time: local(3) }, { device_user_id: '5', punch_time: local(2) },
      { device_user_id: '6', punch_time: local(3) },
    ],
  }, { path: '/attendance/import-xls' }), ENV, ORIGIN, 'import-xls', IMPORTER);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.own_skipped, 2);
  assert.deepEqual(db.find('POST', '/attendance_logs')[0].body.map(r => r.device_user_id), ['6']);
  assert.ok(res.data.warnings.some(w => /ID mesin kamu sendiri/.test(w)));
  const audit = db.find('POST', '/hr_audit_log').find(c => c.body.action === 'import_xls').body.after;
  assert.deepEqual(audit.per_pin, { 6: 1 });
  assert.equal(audit.own_skipped, 2);
}

{
  // Bootstrap: nama yang sama untuk dua PIN di satu mesin, atau dua profil bernama sama → tidak ditebak
  const db = fakeDb([
    ['GET', '/attendance_device_users?employee_id=is.null', { data: [
      { id: uid(870), agent_device_id: 'OK00001', device_user_id: '1', name: 'Budi' },
      { id: uid(871), agent_device_id: 'OK00001', device_user_id: '2', name: 'budi' },
      { id: uid(872), agent_device_id: 'OK00001', device_user_id: '3', name: 'Sari' },
      { id: uid(873), agent_device_id: 'OK00002', device_user_id: '9', name: 'Tono' },
      { id: uid(874), agent_device_id: 'zkteco-xls-import', device_user_id: '9', name: 'Tono' },
    ] }],
    ['GET', '/employee_profiles?select=id,user_id,nama', { data: [
      { id: uid(880), user_id: null, nama: 'Budi' },
      { id: uid(881), user_id: null, nama: 'Sari' },
      { id: uid(882), user_id: null, nama: 'Sari' },
      { id: uid(883), user_id: null, nama: 'Tono' },
    ] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('POST', {}, { path: '/attendance/bootstrap-employees' }), ENV, ORIGIN, 'bootstrap-employees', ADMIN);
  assert.equal(res.status, 200, res.message);
  const mapped = db.find('POST', '/attendance_device_users?on_conflict=id')[0]?.body || [];
  assert.deepEqual(mapped.map(r => [r.device_user_id, r.employee_id]), [['9', uid(883)], ['9', uid(883)]],
    'orang yang sama di dua mesin tetap dimapping; Budi (dua PIN) & Sari (dua profil) dilewati');
  assert.equal(res.data.ambiguous, 3);
  assert.equal(db.find('POST', '/employee_profiles').length, 0, 'nama dobel tidak dibuatkan profil baru');
}

{
  // PIN dipindah ke karyawan lain → berlaku sejak hari ini (atau tanggal backfill);
  // mapping pertama berlaku untuk semua tanggal
  const MAP_ID = uid(852);
  const run = async (mapping, body) => {
    const db = fakeDb([
      ['GET', `/attendance_device_users?id=eq.${MAP_ID}`, { data: [{ id: MAP_ID, agent_device_id: 'OK00001', device_user_id: '8', ...mapping }] }],
      ['GET', `/employee_profiles?id=eq.${EMP_2}`, { data: [{ id: EMP_2, user_id: uid(99) }] }],
      ['GET', '/attendance_logs?agent_device_id=', { data: [{ punch_time: '2020-01-06T01:00:00.000Z' }] }],
    ]);
    const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
    const res = await handleAttendance(req('PUT', { id: MAP_ID, employee_id: EMP_2, ...body }, { path: '/attendance/mapping' }), ENV, ORIGIN, 'mapping', ATT_MGR);
    assert.equal(res.status, 200, res.message);
    return db;
  };
  const first = await run({ employee_id: null, app_user_id: null, valid_from: null }, {});
  assert.equal(first.find('PATCH', `/attendance_device_users?id=eq.${MAP_ID}`)[0].body.valid_from, null);
  assert.doesNotMatch(first.find('PATCH', '/attendance_logs')[0].path, /punch_time=gte/, 'log yang belum dimapping, semua tanggal');

  const moved = await run({ employee_id: EMP, app_user_id: null, valid_from: null }, {});
  const vf = moved.find('PATCH', `/attendance_device_users?id=eq.${MAP_ID}`)[0].body.valid_from;
  assert.match(vf, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(moved.find('PATCH', '/attendance_logs')[0].path, /employee_id=is\.null&punch_time=gte\./,
    'log menggantung milik pemilik lama tidak ikut ke pemegang baru');

  const dated = await run({ employee_id: EMP, app_user_id: null, valid_from: null }, { backfill_from: '2020-01-01' });
  assert.equal(dated.find('PATCH', `/attendance_device_users?id=eq.${MAP_ID}`)[0].body.valid_from, '2020-01-01');
}

{
  // Simpan ulang mapping yang sama tanpa log menggantung → payroll tidak disentuh
  const MAP_ID = uid(853);
  const db = fakeDb([
    ['GET', `/attendance_device_users?id=eq.${MAP_ID}`, { data: [{ id: MAP_ID, agent_device_id: 'OK00001', device_user_id: '8', employee_id: EMP_2, app_user_id: uid(99), valid_from: null }] }],
    ['GET', `/employee_profiles?id=eq.${EMP_2}`, { data: [{ id: EMP_2, user_id: uid(99) }] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('PUT', { id: MAP_ID, employee_id: EMP_2 }, { path: '/attendance/mapping' }), ENV, ORIGIN, 'mapping', ATT_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(db.find('GET', '/payrolls').length, 0);
  assert.equal(db.find('PATCH', '/attendance_logs').length, 0);
}

{
  // Koreksi: 'leave' tidak lagi tersedia; sakit/izin butuh hr:leave_manage; pulang lewat tengah malam
  const db = fakeDb([['GET', `/employee_profiles?id=eq.${EMP_2}`, { data: [{ id: EMP_2, user_id: uid(99), nama: 'Orang Lain' }] }]]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const adjust = (user, extra) => handleAttendance(
    req('PUT', { employee_id: EMP_2, attendance_date: '2020-01-06', note: 'koreksi', ...extra }, { path: '/attendance/adjustments' }),
    ENV, ORIGIN, 'adjustments', user,
  );
  const leave = await adjust(ATT_MGR, { status: 'leave' });
  assert.equal(leave.status, 400);
  assert.match(leave.message, /Cuti & Izin/);
  const sick = await adjust(ATT_MGR, { status: 'sick' });
  assert.equal(sick.status, 403);
  assert.match(sick.message, /hr:leave_manage/);
  const BOTH = { userId: uid(17), permissions: ['absensi:edit_clock', 'hr:leave_manage'] };
  assert.equal((await adjust(BOTH, { status: 'sick' })).status, 200);
  const night = await adjust(BOTH, { status: 'present', check_in: '20:00', check_out: '02:30' });
  assert.equal(night.status, 200, night.message);
  const saved = db.find('POST', '/attendance_day_adjustments').at(-1).body;
  assert.equal(saved.check_in, '2020-01-06T13:00:00.000Z');
  assert.equal(saved.check_out, '2020-01-06T19:30:00.000Z', '02.30 = besok paginya (7 Jan 02.30 WIB)');
  const wrong = await adjust(BOTH, { status: 'present', check_in: '20:00', check_out: '19:00' });
  assert.equal(wrong.status, 400, 'pulang 19.00 sebelum masuk 20.00 bukan shift malam');
}

{
  // Koreksi di periode payroll final → payroll ditandai basi SEBELUM koreksinya disimpan
  const db = fakeDb([
    ['GET', `/employee_profiles?id=eq.${EMP_2}`, { data: [{ id: EMP_2, user_id: uid(99), nama: 'Orang Lain' }] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [{ id: P, status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31' }] }],
    ['PATCH', `/payrolls?id=in.(${P})`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(
    req('PUT', { employee_id: EMP_2, attendance_date: '2020-01-06', status: 'absent', note: 'tidak masuk' }, { path: '/attendance/adjustments' }),
    ENV, ORIGIN, 'adjustments', ATT_MGR,
  );
  assert.equal(res.status, 200, res.message);
  const writes = db.calls.filter(c => c.method !== 'GET').map(c => c.path.split('?')[0]);
  assert.deepEqual(writes.slice(0, 2), ['/payrolls', '/attendance_day_adjustments']);
  assert.ok(res.data.warnings.some(w => /hitung ulang/.test(w)));
}

{
  // Kalender: payroll final ikut dicek (dulu hanya yang dibayar) → ditandai basi
  const db = fakeDb([
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [{ id: P, status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: '2020-01-01', period_end: '2020-01-31' }] }],
    ['PATCH', `/payrolls?id=in.(${P})`, ({ body }) => ({ data: [{ id: P, ...body }] })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('PUT', { calendar_date: '2020-01-06', day_type: 'holiday', name: 'Libur' }, { path: '/attendance/calendar' }), ENV, ORIGIN, 'calendar', ATT_MGR);
  assert.equal(res.status, 200, res.message);
  assert.match(db.find('GET', '/payrolls?status=in.(paid,finalized)')[0].path, /or=\(and\(period_start/, 'periode gaji ATAU rentang absensi');
  assert.equal(db.find('PATCH', `/payrolls?id=in.(${P})`)[0].body.stale_reason, 'Kalender kerja diubah sesudah finalisasi');
  assert.equal(res.data.warnings.length, 1);
}

{
  // Data SKB: urut, unik, di tahunnya sendiri, jenis dikenal
  for (const tahun of TAHUN_LIBUR_NASIONAL) {
    const { hari } = liburNasional(tahun);
    const tanggal = hari.map(h => h.tanggal);
    assert.deepEqual(tanggal, [...tanggal].sort(), `libur ${tahun} urut`);
    assert.equal(new Set(tanggal).size, tanggal.length, `libur ${tahun} unik`);
    assert.ok(tanggal.every(t => t.startsWith(`${tahun}-`) && !Number.isNaN(Date.parse(t))));
    assert.ok(hari.every(h => ['libur', 'cuti_bersama'].includes(h.jenis) && h.nama));
  }
  assert.equal(liburNasional(2026).hari.find(h => h.tanggal === '2026-03-21').nama, 'Idulfitri 1447 H');
  assert.equal(liburNasional(1999), null);
}

{
  // Libur nasional: hanya pengelola absensi, tanggal yang sudah ada di kalender ditandai
  const db = fakeDb([['GET', '/attendance_calendar?calendar_date=gte.2026-01-01', { data: [{ calendar_date: '2026-12-24', day_type: 'workday', name: 'Masuk' }] }]]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const denied = await handleAttendance(req('GET', undefined, { path: '/attendance/calendar/nasional?year=2026' }), ENV, ORIGIN, 'calendar/nasional', STAFF);
  assert.equal(denied.status, 403);
  const res = await handleAttendance(req('GET', undefined, { path: '/attendance/calendar/nasional?year=2026' }), ENV, ORIGIN, 'calendar/nasional', ATT_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.tersedia, true);
  assert.deepEqual(res.data.hari.find(h => h.tanggal === '2026-12-24').kalender, { day_type: 'workday', name: 'Masuk' });
  assert.equal(res.data.hari.find(h => h.tanggal === '2026-12-25').kalender, null);
  const kosong = await handleAttendance(req('GET', undefined, { path: '/attendance/calendar/nasional?year=2031' }), ENV, ORIGIN, 'calendar/nasional', ATT_MGR);
  assert.equal(kosong.data.tersedia, false);
  assert.deepEqual(kosong.data.hari, []);
  const salah = await handleAttendance(req('GET', undefined, { path: '/attendance/calendar/nasional?year=abc' }), ENV, ORIGIN, 'calendar/nasional', ATT_MGR);
  assert.equal(salah.status, 400);
}

{
  // Kalender massal: yang sudah sama dilewati, satu kueri payroll untuk seluruh rentang
  // (tanpa batas 50), payroll yang beririsan rentang tapi tidak memuat tanggal mana pun tidak kena
  const db = fakeDb([
    ['GET', '/attendance_calendar?calendar_date=in.', { data: [{ calendar_date: '2026-01-01', day_type: 'holiday', name: 'Tahun Baru 2026 Masehi' }] }],
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [
      { id: P, status: 'paid', stale_since: null, pay_cycle: 'monthly', period_start: '2026-02-01', period_end: '2026-02-28', att_start: '2026-01-26', att_end: '2026-02-25' },
      { id: uid(101), status: 'finalized', stale_since: null, pay_cycle: 'monthly', period_start: '2026-03-01', period_end: '2026-03-31', att_start: '2026-02-26', att_end: '2026-03-25' },
    ] }],
    ['PATCH', `/payrolls?id=in.(${uid(101)})`, ({ body }) => ({ data: [{ id: uid(101), ...body }] })],
    ['POST', '/attendance_calendar?on_conflict=calendar_date', ({ body }) => ({ data: body })],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const days = [
    { calendar_date: '2026-01-01', day_type: 'holiday', name: 'Tahun Baru 2026 Masehi' },
    { calendar_date: '2026-03-21', day_type: 'holiday', name: 'Idulfitri 1447 H' },
    { calendar_date: '2026-03-22', day_type: 'holiday', name: 'Idulfitri 1447 H' },
  ];
  const res = await handleAttendance(req('PUT', { days }, { path: '/attendance/calendar/bulk' }), ENV, ORIGIN, 'calendar/bulk', ATT_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.skipped, 1);
  assert.deepEqual(db.find('POST', '/attendance_calendar')[0].body.map(d => d.calendar_date), ['2026-03-21', '2026-03-22']);
  const q = db.find('GET', '/payrolls?status=in.(paid,finalized)');
  assert.equal(q.length, 1);
  assert.match(q[0].path, /period_start\.lte\.2026-03-22,period_end\.gte\.2026-03-21/);
  assert.match(q[0].path, /offset=0/, 'dipaging, bukan limit=50');
  assert.equal(db.find('PATCH', `/payrolls?id=in.(${uid(101)})`).length, 1, 'payroll Maret basi');
  assert.equal(res.data.warnings.length, 1);
  const audit = db.find('POST', '/hr_audit_log')[0].body;
  assert.equal(audit.action, 'bulk_upsert');
  assert.equal(audit.after.length, 2);
}

{
  // Kalender massal: satu tanggal di payroll yang sudah dibayar → seluruhnya ditolak, tanggalnya disebut
  const db = fakeDb([
    ['GET', '/payrolls?status=in.(paid,finalized)', { data: [
      { id: P, status: 'paid', stale_since: null, pay_cycle: 'monthly', period_start: '2026-01-01', period_end: '2026-01-31', att_start: '2025-12-26', att_end: '2026-01-25' },
    ] }],
  ]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const days = [
    { calendar_date: '2026-01-16', day_type: 'holiday', name: 'Isra Mikraj' },
    { calendar_date: '2026-02-17', day_type: 'holiday', name: 'Imlek' },
  ];
  const res = await handleAttendance(req('PUT', { days }, { path: '/attendance/calendar/bulk' }), ENV, ORIGIN, 'calendar/bulk', ATT_MGR);
  assert.equal(res.status, 409);
  assert.match(res.message, /2026-01-16/);
  assert.doesNotMatch(res.message, /2026-02-17/);
  assert.equal(db.find('POST', '/attendance_calendar').length, 0);
}

{
  // Kalender massal: validasi & izin
  const handleAttendance = createAttendanceHandler(deps(fakeDb().sbFetch));
  const put = (body, who = ATT_MGR) => handleAttendance(req('PUT', body, { path: '/attendance/calendar/bulk' }), ENV, ORIGIN, 'calendar/bulk', who);
  assert.equal((await put({ days: [{ calendar_date: '2026-01-01', day_type: 'holiday' }] }, STAFF)).status, 403);
  assert.equal((await put({ days: [] })).status, 400);
  assert.equal((await put({ days: [{ calendar_date: '2026-01-01', day_type: 'cuti' }] })).status, 400);
  assert.equal((await put({ days: [{ calendar_date: '2026-1-1', day_type: 'holiday' }] })).status, 400);
  const dobel = await put({ days: [{ calendar_date: '2026-01-01', day_type: 'holiday' }, { calendar_date: '2026-01-01', day_type: 'workday' }] });
  assert.equal(dobel.status, 400);
  const banyak = Array.from({ length: 63 }, (_, i) => ({ calendar_date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, day_type: 'holiday' }));
  assert.equal((await put({ days: banyak })).status, 400);
}

{
  // Absensi Saya: bukti "mesin hidup" diambil dari log semua orang (tanpa filter karyawan)
  const db = fakeDb([['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP }] }]]);
  const handleAttendance = createAttendanceHandler(deps(db.sbFetch));
  const res = await handleAttendance(req('GET', undefined, { path: '/attendance/me?month=2020-01' }), ENV, ORIGIN, 'me', STAFF);
  assert.equal(res.status, 200, res.message);
  const logQueries = db.find('GET', '/attendance_logs?').map(c => c.path);
  assert.equal(logQueries.length, 2);
  assert.ok(logQueries.some(q => q.includes(`employee_id=eq.${EMP}`)));
  assert.ok(logQueries.some(q => !q.includes('employee_id=') && /select=punch_time&/.test(q)));
}

console.log('HR, payroll, and attendance handler tests passed.');
