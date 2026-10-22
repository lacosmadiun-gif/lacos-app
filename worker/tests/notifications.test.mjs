import test from 'node:test';
import assert from 'node:assert/strict';
import { createNotificationsHandler, visibleFilter, isVisibleTo, withReadState } from '../modules/notifications-handler.js';
import { notifyOrderStatus } from '../modules/order-notifications.js';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const DESAIN_ID = '22222222-2222-4222-8222-222222222222';
const PROD_ID = '33333333-3333-4333-8333-333333333333';
const N1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const N2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const N3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ORDER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

// Bentuk JWT produksi: `role` = roles.nama (bebas), `roleCategory` = roles.kind.
const ADMIN = { userId: ADMIN_ID, role: 'Admin', roleCategory: 'admin', permissions: ['all'] };
const DESAINER = { userId: DESAIN_ID, role: 'Designer', roleCategory: 'design', permissions: ['timeline:view'] };
const MARKETING = { userId: PROD_ID, role: 'Digital Marketing', roleCategory: null, permissions: ['marketing:view'] };

function fakeSb(routes) {
  const calls = [];
  const sbFetch = async (_env, path, opts = {}) => {
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body, headers: opts.headers || {} });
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

const helpers = {
  ok: (data) => new Response(JSON.stringify(data ?? null), { status: 200 }),
  err: (msg, status) => new Response(JSON.stringify({ error: msg }), { status }),
  corsHeaders: () => ({}),
};
const req = (method) => new Request('https://api.test/notifications', { method });
const json = async (res) => ({ status: res.status, body: await res.json() });

test('filter: non-admin memakai roles.kind, bukan nama peran', () => {
  assert.equal(visibleFilter(DESAINER), `or=(user_id.eq.${DESAIN_ID},and(user_id.is.null,role_tag.eq.design))`);
  assert.equal(visibleFilter(ADMIN), `or=(user_id.eq.${ADMIN_ID},user_id.is.null,type.eq.order)`);
  // Tanpa kind → hanya baris pribadi (nama peran bebas tidak pernah masuk ke filter).
  assert.equal(visibleFilter(MARKETING), `or=(user_id.eq.${PROD_ID})`);
  assert.equal(visibleFilter({ ...DESAINER, roleCategory: 'design),(x' }), `or=(user_id.eq.${DESAIN_ID})`);
});

test('terlihat: broadcast peran lain & baris pribadi orang lain tersembunyi; admin lihat semua event order', () => {
  const broadcast = { user_id: null, role_tag: 'design', type: 'order' };
  const produksi = { user_id: null, role_tag: 'production', type: 'order' };
  const orderPribadiDesainer = { user_id: DESAIN_ID, role_tag: null, type: 'order' };
  const crmOrangLain = { user_id: DESAIN_ID, role_tag: null, type: 'crm_followup' };
  assert.equal(isVisibleTo(broadcast, DESAINER), true);
  assert.equal(isVisibleTo(produksi, DESAINER), false);
  assert.equal(isVisibleTo(orderPribadiDesainer, ADMIN), true);
  assert.equal(isVisibleTo(crmOrangLain, ADMIN), false);
  assert.equal(isVisibleTo(broadcast, MARKETING), false);
});

test('status dibaca: milik sendiri dari kolom read, lainnya dari notification_reads', () => {
  assert.deepEqual(withReadState({ id: N1, user_id: DESAIN_ID, read: true, notification_reads: [] }, DESAIN_ID), { id: N1, user_id: DESAIN_ID, read: true });
  // Flag `read` bersama pada broadcast diabaikan — Admin pernah membacanya, desainer belum.
  assert.deepEqual(withReadState({ id: N2, user_id: null, read: true, notification_reads: [] }, DESAIN_ID), { id: N2, user_id: null, read: false });
  assert.deepEqual(withReadState({ id: N3, user_id: null, read: false, notification_reads: [{ user_id: DESAIN_ID }] }, DESAIN_ID), { id: N3, user_id: null, read: true });
});

test('GET /notifications: query per user, embed bacaan, respons tanpa embed', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/notifications\?/, () => [
      { id: N1, user_id: null, role_tag: 'design', type: 'order', read: true, notification_reads: [] },
      { id: N2, user_id: DESAIN_ID, role_tag: null, type: 'crm_followup', read: false, notification_reads: [] },
    ]],
  ]);
  const h = createNotificationsHandler({ sbFetch, ...helpers });
  const res = await json(await h.handleNotifications(req('GET'), {}, '', null, DESAINER));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map(n => [n.id, n.read, 'notification_reads' in n]), [[N1, false, false], [N2, false, false]]);
  const q = calls[0].path;
  assert.match(q, /select=\*,notification_reads\(user_id\)/);
  assert.match(q, new RegExp(`notification_reads\\.user_id=eq\\.${DESAIN_ID}`));
  assert.match(q, /role_tag\.eq\.design/);
  assert.doesNotMatch(q, /Designer/);
  assert.match(q, /limit=50/);

  const tanpaSesi = await h.handleNotifications(req('GET'), {}, '', null, null);
  assert.equal(tanpaSesi.status, 401);
  const modeAsing = await h.handleNotifications(req('GET'), {}, '', 'apa', DESAINER);
  assert.equal(modeAsing.status, 404);
});

test('POST /:id/read: milik sendiri → PATCH read; broadcast → notification_reads; tak terlihat → 404; id rusak → 400', async () => {
  const rows = {
    [N1]: { id: N1, user_id: DESAIN_ID, role_tag: null, type: 'crm_followup' },
    [N2]: { id: N2, user_id: null, role_tag: 'design', type: 'order' },
    [N3]: { id: N3, user_id: null, role_tag: 'production', type: 'order' },
  };
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/notifications\?id=eq\./, (p) => [rows[p.match(/id=eq\.([^&]+)/)[1]]].filter(Boolean)],
    ['PATCH', /^\/notifications\?id=eq\./, () => ({ ok: true, status: 204, data: '' })],
    ['POST', /^\/notification_reads\?on_conflict=notification_id,user_id$/, () => ({ ok: true, status: 201, data: '' })],
  ]);
  const h = createNotificationsHandler({ sbFetch, ...helpers });

  assert.equal((await h.handleNotificationRead(req('POST'), {}, '', N1, DESAINER)).status, 200);
  const patch = calls.find(c => c.method === 'PATCH');
  assert.equal(patch.path, `/notifications?id=eq.${N1}&user_id=eq.${DESAIN_ID}`);
  assert.deepEqual(patch.body, { read: true });

  assert.equal((await h.handleNotificationRead(req('POST'), {}, '', N2, DESAINER)).status, 200);
  const ins = calls.find(c => c.method === 'POST');
  assert.deepEqual(ins.body, { notification_id: N2, user_id: DESAIN_ID });
  assert.match(ins.headers.Prefer, /ignore-duplicates/);
  // Broadcast tidak pernah di-PATCH lagi — flag bersama itulah sumber masalahnya.
  assert.equal(calls.filter(c => c.method === 'PATCH').length, 1);

  const before = calls.length;
  assert.equal((await h.handleNotificationRead(req('POST'), {}, '', N3, DESAINER)).status, 404);
  assert.equal(calls.length, before + 1); // hanya lookup, tanpa tulis
  assert.equal((await h.handleNotificationRead(req('POST'), {}, '', 'bukan-uuid', DESAINER)).status, 400);
  assert.equal((await h.handleNotificationRead(req('DELETE'), {}, '', N2, DESAINER)).status, 403);
});

test('POST /notifications/read-all: satu request menandai baris pribadi + broadcast yang belum dibaca', async () => {
  const { sbFetch, calls } = fakeSb([
    ['PATCH', /^\/notifications\?user_id=eq\./, () => ({ ok: true, status: 204, data: '' })],
    ['GET', /^\/notifications\?select=id,user_id,/, () => [
      { id: N1, user_id: DESAIN_ID, notification_reads: [] },
      { id: N2, user_id: null, notification_reads: [] },
      { id: N3, user_id: null, notification_reads: [{ user_id: DESAIN_ID }] },
    ]],
    ['POST', /^\/notification_reads\?/, () => ({ ok: true, status: 201, data: '' })],
  ]);
  const h = createNotificationsHandler({ sbFetch, ...helpers });
  const res = await json(await h.handleNotifications(req('POST'), {}, '', 'read-all', DESAINER));
  assert.deepEqual(res, { status: 200, body: { ok: true, marked: 1 } });
  assert.equal(calls[0].path, `/notifications?user_id=eq.${DESAIN_ID}&or=(read.eq.false,read.is.null)`);
  assert.match(calls[1].path, /role_tag\.eq\.design/);
  assert.match(calls[1].path, /limit=500/);
  assert.deepEqual(calls[2].body, [{ notification_id: N2, user_id: DESAIN_ID }]);
  assert.equal((await h.handleNotifications(req('GET'), {}, '', 'read-all', DESAINER)).status, 405);
});

const USERS = [
  { id: ADMIN_ID, roles: { kind: 'admin' } },
  { id: DESAIN_ID, roles: { kind: 'design' } },
  // Produksi: app_users.role = 'Production' di produksi — dulu tidak pernah cocok.
  { id: PROD_ID, roles: { kind: 'production' } },
];

test('order: penerima via roles.kind, baris in-app ditulis sebelum push', async () => {
  const urutan = [];
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/app_users\?active=eq\.true&select=id,roles\(kind\)$/, () => USERS],
    ['POST', /^\/notifications$/, () => { urutan.push('insert'); return { ok: true, status: 201, data: '' }; }],
    ['GET', /^\/push_subscriptions\?/, () => [{ id: 's1', endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a' }]],
  ]);
  const pushed = [];
  const sendPush = async (subs, payload) => { urutan.push('push'); pushed.push({ subs, payload }); };
  const out = await notifyOrderStatus({ sbFetch, env: {}, orderId: ORDER, order: { nomor_order: 'INV-1', customer_nama: 'Kafe' }, newStatus: 'ready_for_production', sendPush });

  assert.deepEqual(out.recipients, [PROD_ID]);
  assert.deepEqual(urutan, ['insert', 'push']);
  const ins = calls.find(c => c.method === 'POST');
  // Belum ada akun berkategori cutting → tim produksi yang menerima antrean cetak/cutting.
  assert.deepEqual(ins.body, { user_id: null, role_tag: 'production', title: 'File Siap Dicetak/Cutting', body: 'INV-1 · Kafe', type: 'order', ref_id: ORDER, read: false });
  assert.match(calls.find(c => c.path.startsWith('/push_subscriptions')).path, new RegExp(`user_id=in\\.\\(${PROD_ID}\\)`));
  assert.deepEqual(pushed[0].payload, { title: 'File Siap Dicetak/Cutting', body: 'INV-1 · Kafe', tag: `order-${ORDER}`, url: `/?order=${ORDER}` });
});

test('order: antrean cetak/cutting ke operator mesin; siap dirakit ke tim fabrikasi', async () => {
  const CUT_ID = '44444444-4444-4444-8444-444444444444';
  const run = async (newStatus, users) => {
    const { sbFetch, calls } = fakeSb([
      ['GET', /^\/app_users\?active=eq\.true/, () => users],
      ['POST', /^\/notifications$/, () => ({ ok: true, status: 201, data: '' })],
      ['GET', /^\/push_subscriptions\?/, () => []],
    ]);
    const out = await notifyOrderStatus({ sbFetch, env: {}, orderId: ORDER, order: { nomor_order: 'INV-2' }, newStatus, sendPush: async () => {} });
    return { out, ins: calls.find(c => c.method === 'POST').body };
  };
  const denganOperator = [...USERS, { id: CUT_ID, roles: { kind: 'cutting' } }];
  const antre = await run('ready_for_production', denganOperator);
  assert.deepEqual([antre.ins.role_tag, antre.ins.title], ['cutting', 'File Siap Dicetak/Cutting']);
  assert.deepEqual(antre.out.recipients, [CUT_ID], 'tim fabrikasi tidak ikut menerima antrean mesin');
  const rakit = await run('ready_for_assembly', denganOperator);
  assert.deepEqual([rakit.ins.role_tag, rakit.ins.title], ['production', 'Siap Dirakit']);
  assert.deepEqual(rakit.out.recipients, [PROD_ID]);
});

test('order: assignee ber-kind cocok & aktif → pribadi; assignee nonaktif → broadcast; status lain → tidak ada', async () => {
  const run = async (assignee) => {
    const { sbFetch, calls } = fakeSb([
      ['GET', /^\/app_users\?id=eq\./, () => [assignee]],
      ['GET', /^\/app_users\?active=eq\.true/, () => USERS],
      ['POST', /^\/notifications$/, () => ({ ok: true, status: 201, data: '' })],
      ['GET', /^\/push_subscriptions\?/, () => []],
    ]);
    const out = await notifyOrderStatus({ sbFetch, env: {}, orderId: ORDER, order: { assigned_user_id: assignee.id }, newStatus: 'revision_requested', sendPush: async () => {} });
    return { out, ins: calls.find(c => c.method === 'POST').body };
  };
  const aktif = await run({ id: DESAIN_ID, active: true, roles: { kind: 'design' } });
  assert.deepEqual([aktif.ins.user_id, aktif.ins.role_tag], [DESAIN_ID, null]);
  const nonaktif = await run({ id: DESAIN_ID, active: false, roles: { kind: 'design' } });
  assert.deepEqual([nonaktif.ins.user_id, nonaktif.ins.role_tag], [null, 'design']);
  assert.deepEqual(nonaktif.out.recipients, [DESAIN_ID]);
  const salahPeran = await run({ id: ADMIN_ID, active: true, roles: { kind: 'admin' } });
  assert.equal(salahPeran.ins.role_tag, 'design');

  const { sbFetch, calls } = fakeSb([]);
  assert.equal(await notifyOrderStatus({ sbFetch, env: {}, orderId: ORDER, order: {}, newStatus: 'design_review' }), null);
  assert.equal(calls.length, 0);
});

// ── Push per aplikasi (ERP & CRM berbagi push_subscriptions) ──
import { choosePushTargets } from '../modules/web-push.js';
import { createPushHandler } from '../modules/push-handler.js';

test('choosePushTargets: aplikasi tujuan → baris lama tanpa app → aplikasi lain', () => {
  const subs = [
    { id: 'a-erp', user_id: 'A', app: 'erp' }, { id: 'a-crm', user_id: 'A', app: 'crm' }, // A pasang dua-duanya
    { id: 'b-crm', user_id: 'B', app: 'crm' },                                         // B hanya CRM
    { id: 'c-lama', user_id: 'C', app: null }, { id: 'c-erp', user_id: 'C', app: 'erp' }, // C: baris lama + ERP
    { id: 'd-lama', user_id: 'D', app: null },                                         // D: baris lama saja
    { id: 'e-lama', user_id: 'E', app: null }, { id: 'e-crm', user_id: 'E', app: 'crm' }, // E: ERP lama (belum dibuka ulang) + CRM
  ];
  const ids = (app) => choosePushTargets(subs, app).map(s => s.id).sort();
  assert.deepEqual(ids('erp'), ['a-erp', 'b-crm', 'c-erp', 'd-lama', 'e-lama']);
  assert.deepEqual(ids('crm'), ['a-crm', 'b-crm', 'c-lama', 'd-lama', 'e-crm']);
  assert.equal(choosePushTargets(subs, undefined).length, subs.length, 'tanpa app = perilaku lama');
});

test('order: push diberi tanda app erp (satu notifikasi per user walau ERP+CRM terpasang)', async () => {
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/app_users\?active=eq\.true/, () => USERS],
    ['POST', /^\/notifications$/, () => ({ ok: true, status: 201, data: '' })],
    ['GET', /^\/push_subscriptions\?/, () => [
      { id: 's1', user_id: PROD_ID, endpoint: 'https://push.test/erp', p256dh: 'p', auth: 'a', app: 'erp' },
      { id: 's2', user_id: PROD_ID, endpoint: 'https://push.test/crm', p256dh: 'p', auth: 'a', app: 'crm' },
    ]],
  ]);
  let opts;
  await notifyOrderStatus({ sbFetch, env: {}, orderId: ORDER, order: {}, newStatus: 'ready_for_production', sendPush: async (_s, _p, _e, _sb, o) => { opts = o; } });
  assert.deepEqual(opts, { app: 'erp' });
  assert.match(calls.find(c => c.path.startsWith('/push_subscriptions')).path, /select=id,user_id,endpoint,p256dh,auth,app$/);
});

test('POST /push/subscribe menyimpan app; klien lama tanpa app tidak menimpa kolomnya', async () => {
  const { sbFetch, calls } = fakeSb([['POST', /^\/push_subscriptions\?on_conflict=endpoint$/, () => ({ ok: true, status: 201, data: '' })]]);
  const h = createPushHandler({ sbFetch, ...helpers });
  const post = (body) => h.handlePush(new Request('https://api.test/push/subscribe', { method: 'POST', body: JSON.stringify(body) }), {}, '', 'subscribe', DESAINER);
  assert.equal((await post({ endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a', app: 'crm' })).status, 200);
  assert.deepEqual(calls[0].body, { user_id: DESAIN_ID, endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a', app: 'crm' });
  await post({ endpoint: 'https://push.test/2', p256dh: 'p', auth: 'a' });
  assert.equal('app' in calls[1].body, false);
  await post({ endpoint: 'https://push.test/3', p256dh: 'p', auth: 'a', app: 'lain' });
  assert.equal('app' in calls[2].body, false);
  assert.equal((await post({ endpoint: 'http://bukan-https', p256dh: 'p', auth: 'a' })).status, 400);
});

test('POST /push/test: kirim ke perangkat ini saja; belum terdaftar 404; kedaluwarsa dihapus 410', async () => {
  const row = { id: 's1', endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a' };
  const mk = (rows, result) => {
    const sent = [];
    const { sbFetch, calls } = fakeSb([
      ['GET', /^\/push_subscriptions\?endpoint=eq\./, () => rows],
      ['DELETE', /^\/push_subscriptions\?id=eq\./, () => ({ ok: true, status: 204, data: '' })],
    ]);
    const h = createPushHandler({ sbFetch, ...helpers, send: async (sub, payload) => { sent.push({ sub, payload }); return result; } });
    const call = (body) => h.handlePush(new Request('https://api.test/push/test', { method: 'POST', body: JSON.stringify(body) }), {}, '', 'test', DESAINER);
    return { call, sent, calls };
  };
  const okCase = mk([row], { ok: true, status: 201 });
  assert.equal((await okCase.call({ endpoint: row.endpoint, app: 'erp' })).status, 200);
  assert.equal(okCase.sent.length, 1);
  assert.equal(okCase.sent[0].payload.title, 'Notifikasi uji');
  assert.match(okCase.calls[0].path, new RegExp(`user_id=eq\\.${DESAIN_ID}`), 'hanya langganan milik sendiri');

  assert.equal((await mk([], { ok: true }).call({ endpoint: row.endpoint })).status, 404);
  const expired = mk([row], { ok: false, expired: true });
  assert.equal((await expired.call({ endpoint: row.endpoint })).status, 410);
  assert.ok(expired.calls.some(c => c.method === 'DELETE' && c.path === '/push_subscriptions?id=eq.s1'));
  const ditolak = await json(await mk([row], { ok: false, status: 403 }).call({ endpoint: row.endpoint }));
  assert.equal(ditolak.status, 502);
  assert.match(ditolak.body.error, /HTTP 403/);
  assert.equal((await createPushHandler({ sbFetch: async () => ({}), ...helpers }).handlePush(new Request('https://api.test/push/test', { method: 'POST', body: '{}' }), {}, '', 'test', null)).status, 401);
});
