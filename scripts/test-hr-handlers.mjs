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

const COA = { '5-4001': uid(901), '2-1004': uid(902), '1-1500': uid(903), '1-1002': uid(904) };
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
    ['DELETE', `/journal_lines?journal_entry_id=eq.${JE_OLD}`, fail('locked')],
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
  assert.deepEqual(order.slice(0, 5), [
    'PATCH /payrolls',
    'POST /rpc/hr_payroll_restore_deductions',
    'DELETE /journal_lines',
    'DELETE /journal_entries',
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

const leaveRow = (owner) => ({
  id: LEAVE, user_id: owner, employee_id: EMP, leave_type: 'annual', start_date: '2020-01-06', end_date: '2020-01-07',
  duration_days: 2, status: 'pending', quota_deducted: false, employee_profiles: { id: EMP, user_id: owner, nama: 'Pemohon' },
});

{
  // Pengelola cuti tidak boleh memutuskan cutinya sendiri
  const db = fakeDb([['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(LEAVE_MGR.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR);
  assert.equal(res.status, 403);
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
    ['GET', `/leave_requests?id=eq.${LEAVE}`, { data: [leaveRow(STAFF.userId)] }],
    ['PATCH', `/leave_requests?id=eq.${LEAVE}&status=eq.pending`, { data: [{ ...leaveRow(STAFF.userId), status: 'approved' }] }],
    ['POST', '/rpc/hr_leave_quota_adjust', fail('Kuota cuti tidak cukup', 400)],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `leaves/${LEAVE}`, LEAVE_MGR_2);
  assert.equal(res.status, 422);
  assert.equal(db.exact('PATCH', `/leave_requests?id=eq.${LEAVE}`).at(-1)?.body.status, 'pending');
}

{
  // Cuti sudah masuk payroll yang dibayar → dikunci
  const db = fakeDb([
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

const loanEmployee = (owner) => ({ id: EMP, user_id: owner, nama: 'Penerima', join_date: '2019-01-01', exit_date: null, pay_cycle: 'monthly', leave_quota: 0 });

{
  // Pengelola kasbon tidak boleh mencairkan kasbon untuk dirinya sendiri
  const db = fakeDb([['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(LOAN_MGR.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, account_id: ACC, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 403);
  assert.equal(db.find('POST', '/employee_loans').length, 0);
}

{
  // Tanpa akun sumber dana → ditolak sebelum kasbon dibuat
  const db = fakeDb([['GET', `/employee_profiles?id=eq.${EMP}`, { data: [loanEmployee(STAFF.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, total_amount: 500000, tanggal: '2020-01-10' }), ENV, ORIGIN, 'loans', LOAN_MGR);
  assert.equal(res.status, 400);
  assert.equal(db.find('POST', '/employee_loans').length, 0);
}

{
  // Jurnal pencairan gagal dan kasbon gagal dihapus → dinonaktifkan supaya tidak dipotong payroll
  const db = fakeDb([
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
  // Device disetujui → log tersimpan, waktu tanpa zona dibaca WIB
  const wibStamp = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const local = wibStamp(Date.now() - 3600000);
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online' }] }],
    ['GET', '/attendance_device_users?agent_device_id=eq.OK00001', { data: [{ device_user_id: '7', employee_id: EMP, app_user_id: null }] }],
    ['POST', '/attendance_logs', ({ body }) => ({ data: body.map((_, i) => ({ id: uid(840 + i) })) })],
  ]);
  const res = await adms(db.sbFetch)(admsReq('SN=OK00001&table=ATTLOG', { method: 'POST', body: `7\t1\t${local}\t0\t0\nrusak\n` }), ENV);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'OK: 1');
  const [log] = db.find('POST', '/attendance_logs')[0].body;
  assert.equal(log.punch_time, new Date(`${local.replace(' ', 'T')}+07:00`).toISOString());
  assert.equal(log.employee_id, EMP);
  assert.equal(log.device_id, uid(830));
}

{
  // Gagal simpan → error supaya mesin mengirim ulang (dulu dibalas "OK: 0")
  const wibStamp = new Date(Date.now() - 3600000 + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const db = fakeDb([
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online' }] }],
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
    ['GET', '/attendance_devices?agent_device_id=eq.OK00001', { data: [{ id: uid(830), status: 'online' }] }],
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

// ── Borongan ─────────────────────────────────────────────────────────────

const PIECE_MGR = { userId: uid(15), permissions: ['hr:piece_manage'] };
const W = uid(880);
const RATE = uid(881);
const workRow = (owner, extra = {}) => ({
  id: W, employee_id: EMP, user_id: owner, work_date: '2020-01-06', pekerjaan: 'Pasang neonbox', satuan: 'unit',
  qty: '2.00', tarif: '150000.00', total: '300000.00', status: 'pending', payroll_id: null, created_by: owner,
  employee_profiles: { id: EMP, user_id: owner, nama: 'Tukang', pay_basis: 'piece' }, payrolls: null, ...extra,
});

{
  // Finalisasi menandai pekerjaan borongan milik payroll ini
  const db = fakeDb([
    ...payrollInputRoutes(),
    ['GET', '/hr_piece_works?status=eq.approved', { data: [{ id: W, employee_id: EMP, work_date: '2020-01-10', pekerjaan: 'Las', satuan: 'titik', qty: 4, tarif: 50000, total: 200000, status: 'approved' }] }],
    ['POST', '/payrolls', { data: [{ id: P, status: 'draft' }] }],
    ['POST', '/rpc/hr_payroll_claim_piece_works', { data: 1 }],
    ['POST', '/journal_entries', { data: [{ id: JE_NEW }] }],
    ['PATCH', `/payrolls?id=eq.${P}&status=eq.draft`, { data: [{ id: P, status: 'finalized', je_id: JE_NEW }] }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 201, res.message);
  const claim = db.find('POST', '/rpc/hr_payroll_claim_piece_works')[0].body;
  assert.deepEqual(claim, { p_payroll_id: P, p_work_ids: [W] });
  const saved = db.find('POST', '/payroll_items')[0].body[0];
  assert.equal(saved.spk_incentives, 200000);
  assert.equal(saved.net_salary, 3200000, 'gaji pokok + borongan');
  assert.ok(!('_piece_work_ids' in res.data.items[0]), 'field internal tidak bocor');
  const workQuery = db.find('GET', '/hr_piece_works?status=eq.approved')[0].path;
  assert.match(workQuery, new RegExp(`or=\\(payroll_id\\.is\\.null,payroll_id\\.eq\\.${P}\\)`));
}

{
  // Pekerjaan berubah di tengah proses (klaim kurang) → 409, potongan dipulihkan, tanpa jurnal
  const db = fakeDb([
    ...payrollInputRoutes(),
    ['GET', '/hr_piece_works?status=eq.approved', { data: [{ id: W, employee_id: EMP, work_date: '2020-01-10', pekerjaan: 'Las', satuan: 'titik', qty: 4, tarif: 50000, total: 200000, status: 'approved' }] }],
    ['POST', '/payrolls', { data: [{ id: P, status: 'draft' }] }],
    ['POST', '/rpc/hr_payroll_claim_piece_works', { data: 0 }],
  ]);
  const { handlePayroll } = createPayrollHandler(deps(db.sbFetch));
  const res = await handlePayroll(req('POST', JAN_2020), ENV, ORIGIN, 'finalize', PAYROLL_MGR);
  assert.equal(res.status, 409);
  assert.equal(db.find('POST', '/journal_entries').length, 0);
  assert.equal(db.find('POST', '/rpc/hr_payroll_restore_deductions').length, 1, 'tanda pekerjaan & potongan dilepas');
  assert.equal(db.exact('DELETE', `/payrolls?id=eq.${P}`).length, 1);
}

{
  // Karyawan melaporkan pekerjaannya sendiri: selalu pending, total dihitung server, target = profil sendiri
  const db = fakeDb([
    ['GET', `/employee_profiles?user_id=eq.${STAFF.userId}`, { data: [{ id: EMP, user_id: STAFF.userId, nama: 'Tukang', join_date: '2019-01-01', exit_date: null, pay_cycle: 'weekly', pay_basis: 'piece' }] }],
    ['POST', '/hr_piece_works', ({ body }) => ({ data: [{ id: W, ...body }] })],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', {
    employee_id: EMP_2, pekerjaan: 'Pasang neonbox', satuan: 'unit', qty: 2.5, tarif: 100000, total: 9999999,
    work_date: '2020-01-06', status: 'approved',
  }), ENV, ORIGIN, 'piece-works', STAFF);
  assert.equal(res.status, 201, res.message);
  const saved = db.find('POST', '/hr_piece_works')[0].body;
  assert.equal(saved.employee_id, EMP, 'tidak bisa mencatat atas nama orang lain');
  assert.equal(saved.total, 250000, 'total dari volume × tarif, bukan dari klien');
  assert.equal(saved.status, 'pending');
  assert.deepEqual(res.data.warnings, []);
}

{
  // Validasi: volume 0, tiga desimal, tanggal masa depan
  const db = fakeDb([
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [{ id: EMP, user_id: null, nama: 'Tukang', join_date: '2019-01-01', exit_date: null, pay_basis: 'piece' }] }],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const base = { employee_id: EMP, pekerjaan: 'Las', satuan: 'titik', tarif: 10000, work_date: '2020-01-06' };
  for (const bad of [{ qty: 0 }, { qty: 1.234 }, { qty: 1, work_date: '2999-01-01' }, { qty: 1, tarif: -5 }, { qty: 1, pekerjaan: '  ' }]) {
    const res = await handleHr(req('POST', { ...base, ...bad }), ENV, ORIGIN, 'piece-works', PIECE_MGR);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal(db.find('POST', '/hr_piece_works').length, 0);
}

{
  // Tarif dari katalog disalin ke catatan
  const db = fakeDb([
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [{ id: EMP, user_id: null, nama: 'Tukang', join_date: '2019-01-01', exit_date: null, pay_basis: 'piece' }] }],
    ['GET', `/hr_piece_rates?id=eq.${RATE}`, { data: [{ id: RATE, nama: 'Potong akrilik', satuan: 'm²', tarif: '35000.00', active: true }] }],
    ['POST', '/hr_piece_works', ({ body }) => ({ data: [{ id: W, ...body }] })],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('POST', { employee_id: EMP, rate_id: RATE, qty: 3, work_date: '2020-01-06' }), ENV, ORIGIN, 'piece-works', PIECE_MGR);
  assert.equal(res.status, 201, res.message);
  const saved = db.find('POST', '/hr_piece_works')[0].body;
  assert.deepEqual([saved.pekerjaan, saved.satuan, saved.tarif, saved.total], ['Potong akrilik', 'm²', 35000, 105000]);
}

{
  // Pemisahan tugas & izin keputusan
  const db = fakeDb([['GET', `/hr_piece_works?id=eq.${W}`, { data: [workRow(PIECE_MGR.userId)] }]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  assert.equal((await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `piece-works/${W}`, PIECE_MGR)).status, 403,
    'pengelola tidak bisa menyetujui borongan miliknya sendiri');
  assert.equal((await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `piece-works/${W}`, STAFF)).status, 403,
    'karyawan tanpa izin tidak bisa menyetujui');
  assert.equal(db.find('PATCH', '/hr_piece_works').length, 0);
}

{
  // Disetujui pengelola lain → klaim status bersyarat
  const db = fakeDb([
    ['GET', `/hr_piece_works?id=eq.${W}`, { data: [workRow(STAFF.userId)] }],
    ['PATCH', `/hr_piece_works?id=eq.${W}&status=eq.pending`, ({ body }) => ({ data: [{ ...workRow(STAFF.userId), ...body }] })],
  ]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  const res = await handleHr(req('PUT', { status: 'approved' }), ENV, ORIGIN, `piece-works/${W}`, PIECE_MGR);
  assert.equal(res.status, 200, res.message);
  const patch = db.find('PATCH', `/hr_piece_works?id=eq.${W}&status=eq.pending`)[0].body;
  assert.equal(patch.status, 'approved');
  assert.equal(patch.approved_by, PIECE_MGR.userId);
}

{
  // Sudah dibayar → tidak bisa dicabut; masuk payroll final → bisa dicabut dengan warning, tandanya dilepas
  const paidRow = workRow(STAFF.userId, { status: 'approved', payroll_id: P, payrolls: { id: P, status: 'paid', pay_cycle: 'weekly', period_start: '2020-01-05', period_end: '2020-01-11' } });
  let db = fakeDb([['GET', `/hr_piece_works?id=eq.${W}`, { data: [paidRow] }]]);
  let res = await createHrHandler(deps(db.sbFetch)).handleHr(req('PUT', { status: 'rejected', rejection_note: 'salah' }), ENV, ORIGIN, `piece-works/${W}`, PIECE_MGR);
  assert.equal(res.status, 409);
  assert.equal(db.find('PATCH', '/hr_piece_works').length, 0);

  const finRow = { ...paidRow, payrolls: { ...paidRow.payrolls, status: 'finalized' } };
  db = fakeDb([
    ['GET', `/hr_piece_works?id=eq.${W}`, { data: [finRow] }],
    ['PATCH', `/hr_piece_works?id=eq.${W}&status=eq.approved`, ({ body }) => ({ data: [{ ...finRow, ...body }] })],
  ]);
  res = await createHrHandler(deps(db.sbFetch)).handleHr(req('PUT', { status: 'rejected', rejection_note: 'salah' }), ENV, ORIGIN, `piece-works/${W}`, PIECE_MGR);
  assert.equal(res.status, 200, res.message);
  assert.equal(db.find('PATCH', '/hr_piece_works')[0].body.payroll_id, null);
  assert.ok(res.data.warnings.some(w => /finalisasi ulang/.test(w)));
}

{
  // Ubah isi hanya saat pending; pelapor boleh mengubah laporannya sendiri, orang lain tidak
  let db = fakeDb([['GET', `/hr_piece_works?id=eq.${W}`, { data: [workRow(STAFF.userId, { status: 'approved' })] }]]);
  let res = await createHrHandler(deps(db.sbFetch)).handleHr(req('PUT', { qty: 3 }), ENV, ORIGIN, `piece-works/${W}`, PIECE_MGR);
  assert.equal(res.status, 409);

  db = fakeDb([
    ['GET', `/hr_piece_works?id=eq.${W}`, { data: [workRow(STAFF.userId)] }],
    ['GET', `/employee_profiles?id=eq.${EMP}`, { data: [{ id: EMP, user_id: STAFF.userId, join_date: '2019-01-01', exit_date: null }] }],
    ['PATCH', `/hr_piece_works?id=eq.${W}&status=eq.pending`, ({ body }) => ({ data: [{ ...workRow(STAFF.userId), ...body }] })],
  ]);
  res = await createHrHandler(deps(db.sbFetch)).handleHr(req('PUT', { qty: 3 }), ENV, ORIGIN, `piece-works/${W}`, STAFF);
  assert.equal(res.status, 200, res.message);
  assert.equal(db.find('PATCH', '/hr_piece_works')[0].body.total, 450000, 'total dihitung ulang dari tarif yang tersimpan');

  const OTHER = { userId: uid(77), permissions: [] };
  db = fakeDb([['GET', `/hr_piece_works?id=eq.${W}`, { data: [workRow(STAFF.userId)] }]]);
  res = await createHrHandler(deps(db.sbFetch)).handleHr(req('PUT', { qty: 3 }), ENV, ORIGIN, `piece-works/${W}`, OTHER);
  assert.equal(res.status, 403);
}

{
  // Hapus: yang disetujui harus dicabut dulu
  const db = fakeDb([['GET', `/hr_piece_works?id=eq.${W}`, { data: [workRow(STAFF.userId, { status: 'approved' })] }]]);
  const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('DELETE'), ENV, ORIGIN, `piece-works/${W}`, PIECE_MGR);
  assert.equal(res.status, 409);
  assert.equal(db.find('DELETE', '/').length, 0);
}

{
  // Katalog tarif: baca untuk semua (aktif saja), ubah hanya pengelola borongan
  const db = fakeDb([['POST', '/hr_piece_rates', ({ body }) => ({ data: [{ id: RATE, ...body }] })]]);
  const { handleHr } = createHrHandler(deps(db.sbFetch));
  assert.equal((await handleHr(req('POST', { nama: 'Las', satuan: 'titik', tarif: 10000 }), ENV, ORIGIN, 'piece-rates', STAFF)).status, 403);
  const created = await handleHr(req('POST', { nama: 'Las', satuan: 'titik', tarif: 10000.4 }), ENV, ORIGIN, 'piece-rates', PIECE_MGR);
  assert.equal(created.status, 201);
  assert.equal(db.find('POST', '/hr_piece_rates')[0].body.tarif, 10000);
  assert.equal((await handleHr(req('POST', { nama: 'Las', satuan: 'titik', tarif: -1 }), ENV, ORIGIN, 'piece-rates', PIECE_MGR)).status, 400);
  await handleHr(req('GET'), ENV, ORIGIN, 'piece-rates', STAFF);
  assert.match(db.find('GET', '/hr_piece_rates').at(-1).path, /active=eq\.true/);
}

{
  // Profil sendiri: dasar upah ikut terkunci
  const db = fakeDb([['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [{ id: EMP, user_id: PIECE_MGR.userId, nama: 'Saya', pay_basis: 'salary' }] }]]);
  const mgr = { userId: PIECE_MGR.userId, permissions: ['hr:employee_manage'] };
  const res = await createHrHandler(deps(db.sbFetch)).handleHr(req('PUT', { pay_basis: 'piece' }), ENV, ORIGIN, `employees/${EMP}`, mgr);
  assert.equal(res.status, 403);
  const bad = await createHrHandler(deps(fakeDb([['GET', `/employee_profiles?id=eq.${EMP}&select=*`, { data: [{ id: EMP, user_id: null, nama: 'X', pay_basis: 'salary' }] }]]).sbFetch))
    .handleHr(req('PUT', { pay_basis: 'harian' }), ENV, ORIGIN, `employees/${EMP}`, mgr);
  assert.equal(bad.status, 400);
}

console.log('HR, payroll, and attendance handler tests passed.');
