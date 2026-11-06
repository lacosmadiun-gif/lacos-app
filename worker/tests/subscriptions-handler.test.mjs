import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubscriptionsHandler, parseSubscriptionBody, runSubscriptionReminders, biayaPerBulan, periodeLabel,
} from '../modules/subscriptions-handler.js';

const SUB_ID = '11111111-1111-4111-8111-111111111111';
const CHARGE_ID = '22222222-2222-4222-8222-222222222222';
const ACC_BCA = '33333333-3333-4333-8333-333333333333';
const JE_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN = { userId: '55555555-5555-4555-8555-555555555555', permissions: ['all'] };
const PRODUKSI = { userId: '66666666-6666-4666-8666-666666666666', permissions: ['timeline'] };

const SUB = { id: SUB_ID, nama: 'ChatGPT Plus', siklus: 'monthly', nominal: 330000, mata_uang: 'USD', harga_valas: 20, account_id: ACC_BCA, coa_kode: '5-3013', aktif: true };

// sbFetch tiruan: tiap rute = [method, regex path, (path, body) => data | {ok,status,data}]
function fakeSb(routes) {
  const calls = [];
  const sbFetch = async (_env, path, opts = {}) => {
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body });
    for (const [m, re, fn] of routes) {
      if (m === method && re.test(path)) {
        const out = fn(path, body);
        return out && Object.prototype.hasOwnProperty.call(out, 'ok') ? out : { ok: true, status: 200, data: out };
      }
    }
    throw new Error(`rute tidak ditiru: ${method} ${path}`);
  };
  return { sbFetch, calls };
}

const ok = (data) => ({ status: 200, data });
const err = (error, status) => ({ status, data: { error } });
const respond = (data, status) => ({ status, data });
const hasPermission = (u, perm) => {
  const p = u?.permissions || [];
  return p.includes('all') || p.includes(perm) || p.some((x) => x.startsWith(`${perm}:`));
};
const req = (method, body) => new Request('https://w/subscriptions', { method, body: body ? JSON.stringify(body) : undefined });

// Rute yang dipakai createJournalEntry + resolveCashCoa + cek tutup buku
const ruteJurnal = ({ tutup = false } = {}) => [
  ['GET', /^\/closed_periods/, () => (tutup ? [{ period_start: '2026-10-01', period_end: '2026-10-31' }] : [])],
  ['GET', /^\/chart_of_accounts\?linked_account_id=eq\./, () => [{ id: 'c-bca', kode: '1-1102' }]],
  ['GET', /^\/chart_of_accounts\?kode=in\./, () => [{ id: 'c-langganan', kode: '5-3013' }, { id: 'c-bca', kode: '1-1102' }]],
  ['POST', /^\/journal_entries$/, () => [{ id: JE_ID }]],
  ['POST', /^\/journal_lines$/, () => []],
];

test('validasi body langganan', () => {
  const sah = parseSubscriptionBody({ nama: ' Claude Pro ', next_due: '2026-10-31', nominal: '340000', mata_uang: 'USD', harga_valas: 20, account_id: ACC_BCA });
  assert.equal(sah.error, undefined);
  assert.equal(sah.row.nama, 'Claude Pro');
  assert.equal(sah.row.tanggal_tagih, 31);
  assert.equal(sah.row.coa_kode, '5-3013');
  assert.equal(sah.row.harga_valas, 20);
  assert.equal(parseSubscriptionBody({ nama: 'GDrive', next_due: '2026-10-05', nominal: 45000, harga_valas: 3 }).row.harga_valas, null);
  const euro = parseSubscriptionBody({ nama: 'Dualhook', next_due: '2026-12-06', nominal: 250000, mata_uang: 'EUR', harga_valas: 14 });
  assert.equal(euro.error, undefined);
  assert.deepEqual([euro.row.mata_uang, euro.row.harga_valas], ['EUR', 14]);
  assert.match(parseSubscriptionBody({ nama: 'x', next_due: '2026-12-06', nominal: 1, mata_uang: 'SGD' }).error, /IDR, USD, atau EUR/);
  assert.match(parseSubscriptionBody({ nama: 'x', jenis: 'cicilan', mata_uang: 'EUR', next_due: '2026-12-10', nominal: 1, pokok_awal: 1 }).error, /rupiah/);
  assert.match(parseSubscriptionBody({ next_due: '2026-10-05', nominal: 1 }).error, /Nama/);
  assert.match(parseSubscriptionBody({ nama: 'x', next_due: '2026-02-31', nominal: 1 }).error, /Tanggal/);
  assert.match(parseSubscriptionBody({ nama: 'x', next_due: '2026-02-01', nominal: 0 }).error, /nominal/);
  assert.match(parseSubscriptionBody({ nama: 'x', next_due: '2026-02-01', nominal: 1, coa_kode: '1-1101' }).error, /akun beban/);
  assert.match(parseSubscriptionBody({ nama: 'x', next_due: '2026-02-01', nominal: 1, siklus: 'weekly' }).error, /Siklus/);
  assert.equal(biayaPerBulan({ siklus: 'yearly', nominal: 1200000 }), 100000);
  assert.equal(periodeLabel('2026-10-31'), 'Okt 2026');
});

test('bayar tagihan: jurnal Dr 5-3013 / Cr bank, tagihan jadi lunas', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/subscriptions\?id=eq\./, () => [SUB]],
    ['GET', /^\/subscription_charges\?id=eq\./, () => [{ id: CHARGE_ID, subscription_id: SUB_ID, jatuh_tempo: '2026-10-05', status: 'pending' }]],
    ...ruteJurnal(),
    ['PATCH', /^\/subscription_charges\?id=eq\..*status=in\.\(pending,skipped\)/, (_p, b) => [{ id: CHARGE_ID, ...b }]],
  ]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await handleSubscriptions(req('POST', { charge_id: CHARGE_ID, nominal: 334512, tanggal: '2026-10-06' }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(res.status, 201);
  assert.equal(res.data.status, 'paid');
  assert.equal(res.data.nominal, 334512);
  assert.equal(res.data.journal_entry_id, JE_ID);

  const je = calls.find((c) => c.method === 'POST' && c.path === '/journal_entries').body;
  assert.equal(je.source_type, 'subscription');
  assert.equal(je.source_id, CHARGE_ID);
  assert.equal(je.tanggal, '2026-10-06');
  assert.equal(je.memo, 'Langganan ChatGPT Plus — Okt 2026');
  const lines = calls.find((c) => c.method === 'POST' && c.path === '/journal_lines').body;
  assert.deepEqual(lines.map((l) => [l.coa_id, l.debit, l.kredit]), [['c-langganan', 334512, 0], ['c-bca', 0, 334512]]);
});

test('bayar bersamaan: yang kalah menghapus jurnalnya sendiri', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/subscriptions\?id=eq\./, () => [SUB]],
    ['GET', /^\/subscription_charges\?id=eq\./, () => [{ id: CHARGE_ID, subscription_id: SUB_ID, jatuh_tempo: '2026-10-05', status: 'pending' }]],
    ...ruteJurnal(),
    ['PATCH', /^\/subscription_charges/, () => []],
    ['DELETE', /^\/journal_entries\?id=eq\./, () => []],
  ]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await handleSubscriptions(req('POST', { charge_id: CHARGE_ID, nominal: 330000, tanggal: '2026-10-06' }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(res.status, 409);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === `/journal_entries?id=eq.${JE_ID}`));
});

test('bayar di periode tutup buku ditolak sebelum jurnal dibuat', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/subscriptions\?id=eq\./, () => [SUB]],
    ...ruteJurnal({ tutup: true }),
  ]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await handleSubscriptions(req('POST', { nominal: 330000, tanggal: '2026-10-06' }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(res.status, 422);
  assert.ok(!calls.some((c) => c.path === '/journal_entries'));
});

test('catat pembayaran di luar jadwal membuat tagihan bertanggal bayar', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/subscriptions\?id=eq\./, () => [SUB]],
    ['POST', /^\/subscription_charges\?on_conflict=/, (_p, b) => [{ id: CHARGE_ID, status: 'pending', ...b }]],
    ...ruteJurnal(),
    ['PATCH', /^\/subscription_charges/, (_p, b) => [{ id: CHARGE_ID, jatuh_tempo: '2026-09-14', ...b }]],
  ]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await handleSubscriptions(req('POST', { nominal: 329000, tanggal: '2026-09-14', account_id: ACC_BCA }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(res.status, 201);
  assert.deepEqual(calls.find((c) => c.path.startsWith('/subscription_charges?on_conflict')).body, { subscription_id: SUB_ID, jatuh_tempo: '2026-09-14' });
  assert.equal(calls.find((c) => c.path === '/journal_entries').body.memo, 'Langganan ChatGPT Plus — Sep 2026');
});

test('hapus langganan yang sudah pernah dibayar ditolak; batal bayar menghapus jurnal', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/subscription_charges\?subscription_id=eq\..*status=eq\.paid/, () => [{ id: CHARGE_ID }]],
    ['GET', /^\/subscription_charges\?id=eq\./, () => [{ id: CHARGE_ID, status: 'paid', tanggal_bayar: '2026-10-06', journal_entry_id: JE_ID }]],
    ['GET', /^\/closed_periods/, () => []],
    ['DELETE', /^\/journal_entries\?id=eq\..*source_type=eq\.subscription/, () => []],
    ['PATCH', /^\/subscription_charges\?id=eq\./, (_p, b) => [{ id: CHARGE_ID, ...b }]],
  ]);
  const { handleSubscriptions, handleSubscriptionCharges } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const del = await handleSubscriptions(req('DELETE'), {}, '', SUB_ID, null, ADMIN);
  assert.equal(del.status, 409);

  const reset = await handleSubscriptionCharges(req('POST'), {}, '', CHARGE_ID, 'reset', ADMIN);
  assert.equal(reset.status, 200);
  assert.equal(reset.data.status, 'pending');
  assert.equal(reset.data.journal_entry_id, null);
  const urutan = calls.filter((c) => c.method !== 'GET').map((c) => c.method);
  assert.deepEqual(urutan, ['DELETE', 'PATCH']); // jurnal dihapus dulu, baru tagihan dibuka lagi
});

test('tanpa izin Keuangan ditolak', async () => {
  const { sbFetch } = fakeSb([]);
  const { handleSubscriptions, handleSubscriptionCharges } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  assert.equal((await handleSubscriptions(req('GET'), {}, '', null, null, PRODUKSI)).status, 403);
  assert.equal((await handleSubscriptionCharges(req('POST'), {}, '', CHARGE_ID, 'skip', PRODUKSI)).status, 403);
});

test('pengingat: hanya jam kerja, hanya tim keuangan, sekali per tagihan', async () => {
  const notified = new Set();
  const pushed = [];
  const { sbFetch, calls } = fakeSb([
    ['POST', /^\/rpc\/subscription_generate_due$/, () => 1],
    ['GET', /^\/subscription_charges\?status=eq\.pending/, () => [{ id: CHARGE_ID, jatuh_tempo: '2026-10-08', subscriptions: { nama: 'Claude Pro', nominal: 340000, mata_uang: 'USD', harga_valas: 20 } }]],
    ['GET', /^\/notifications\?type=eq\.subscription_due/, () => [...notified].map((ref_id) => ({ ref_id }))],
    ['GET', /^\/app_users/, () => [
      { id: ADMIN.userId, roles: { permissions: ['all'] } },
      { id: PRODUKSI.userId, roles: { permissions: ['timeline'] } },
    ]],
    ['GET', /^\/push_subscriptions/, () => [{ id: 'p1', user_id: ADMIN.userId }]],
    ['POST', /^\/notifications$/, (_p, rows) => { rows.forEach((r) => notified.add(r.ref_id)); return []; }],
  ]);
  const push = async (subs, payload) => { pushed.push({ subs, payload }); };

  // 23.30 WIB: tagihan dibentuk, tidak ada notifikasi
  const malam = await runSubscriptionReminders({ sbFetch, env: {}, now: new Date('2026-10-08T16:30:00Z'), push });
  assert.deepEqual([malam.generated, malam.notified], [1, 0]);
  assert.equal(calls.find((c) => c.path === '/rpc/subscription_generate_due').body.p_hari_ini, '2026-10-08');

  // 09.00 WIB: satu notifikasi, hanya untuk admin
  const pagi = await runSubscriptionReminders({ sbFetch, env: {}, now: new Date('2026-10-08T02:00:00Z'), push });
  assert.equal(pagi.notified, 1);
  const rows = calls.find((c) => c.method === 'POST' && c.path === '/notifications').body;
  assert.deepEqual(rows.map((r) => r.user_id), [ADMIN.userId]);
  assert.equal(rows[0].body, 'Claude Pro · USD 20 · Okt 2026');
  assert.equal(pushed.length, 1);

  // Lima menit kemudian: tidak dikirim lagi
  const lagi = await runSubscriptionReminders({ sbFetch, env: {}, now: new Date('2026-10-08T02:05:00Z'), push });
  assert.equal(lagi.notified, 0);
  assert.deepEqual(lagi.errors, []);
});

test('langganan tidak bisa memakai akun gaji — gaji hanya lewat jalur berizin payroll', async () => {
  const { sbFetch, calls } = fakeSb([]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const body = { nama: 'Gaji', next_due: '2026-10-25', nominal: 1000000, account_id: ACC_BCA, coa_kode: '5-4001' };
  const res = await handleSubscriptions(req('POST', body), {}, '', null, null, ADMIN);
  assert.equal(res.status, 400);
  assert.match(res.data.error, /Akun gaji/);
  assert.equal(calls.length, 0);
});
