import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { unsafePath, unsafeQuery, unsafeBody, guardRequest } from '../modules/input-guard.js';
import { createTrelloProxyImage, TRELLO_ATTACHMENT_URL } from '../modules/trello-proxy.js';

// Audit keamanan 26 Nov 2026 (PR 1). Lewat fetch Worker yang ASLI: token, router, penjaga input,
// handler. Supabase/Trello diganti fetch palsu yang mencatat setiap URL — permintaan yang ditolak
// penjaga tidak boleh menghasilkan satu pun panggilan ke database.
register('../../scripts/ts-resolve-hooks.mjs', import.meta.url);
const { default: worker } = await import('../index.js');

const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'kunci-tes', APP_SECRET: 'rahasia-tes', TRELLO_API_KEY: 'tk', TRELLO_API_TOKEN: 'tt' };
const ORIGIN = 'https://app.lacosindonesia.com';
const U1 = '00000000-0000-4000-8000-000000000001';
const ADMIN_ROLE = '00000000-0000-4000-8000-0000000000aa';
const CS_ROLE = '00000000-0000-4000-8000-0000000000cc';
const PERAN = {
  admin: { role: 'Admin', roleCategory: 'admin', permissions: ['all'] },
  designer: { role: 'Designer', roleCategory: 'design', permissions: ['timeline:view', 'timeline:design_actions'] },
};

const b64url = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
async function token(peran) {
  const data = b64url(JSON.stringify({ userId: `u-${peran}`, email: `${peran}@contoh.test`, nama: peran, ...PERAN[peran], type: 'access', exp: Math.floor(Date.now() / 1000) + 3600, jti: crypto.randomUUID() }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(ENV.APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return `${data}.${b64url(String.fromCharCode(...sig))}`;
}

// Fetch palsu: catat URL; jawab dari `db` (fungsi url → data) atau [].
let keluar = [];
let db = () => [];
const asli = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith(ENV.SUPABASE_URL) || url.includes('trello.com')) {
    keluar.push({ url, method: init.method || 'GET', body: init.body ? String(init.body) : null });
    const data = db(url, init);
    if (data instanceof Response) return data;
    return new Response(JSON.stringify(data ?? []), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return asli(input, init);
};

async function panggil(peran, method, path, body, { origin = ORIGIN } = {}) {
  keluar = [];
  const headers = { Origin: origin };
  if (peran) headers.Authorization = `Bearer ${await token(peran)}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), ENV, { waitUntil() {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* bukan JSON */ }
  return { status: res.status, body: json, headers: res.headers };
}
const keDb = () => keluar.filter(x => x.url.startsWith(`${ENV.SUPABASE_URL}/rest/v1`));

test('penjaga: karakter yang mengubah URL PostgREST ditolak di path, query, dan id/tanggal di body', () => {
  assert.equal(unsafePath(`/customers/${U1}`), false);
  for (const p of [`/customers/${U1}&select=*`, '/tools/x(1)', '/hutang/a,b', '/materials/*', "/x/'", '/x/a=b']) assert.equal(unsafePath(p), true, p);
  const q = (s) => unsafeQuery(new URL(`https://x${s}`).searchParams);
  assert.equal(q('?status=todo&due=today&from=2026-11-01'), null);
  assert.equal(q('?status=todo%26select%3Did'), 'status');
  assert.equal(q('?tool_id=x%23'), 'tool_id');
  assert.equal(q('?material_id=a,b'), 'material_id');
  assert.equal(q('?search=CV%20Maju%20%26%20Jaya%20(Madiun)%20%23'), null, 'teks bebas: tujuannya meng-encode');
  assert.equal(q('?filter=commentCard,updateCard'), null, 'daftar Trello boleh berkoma');
  assert.equal(q('?filter=a%26b'), 'filter');
  assert.equal(unsafeQuery(new URL('https://x/?pushver=2.4.1(build)').searchParams, { loose: true }), null, 'ADMS: tanpa & dan #');
  assert.equal(unsafeBody({ id: U1, nama: 'PT A & B (Madiun)', catatan: 'a,b*', items: [{ material_id: U1 }] }), null);
  assert.equal(unsafeBody({ items: [{ material_id: `${U1}&select=*` }] }), 'items.0.material_id');
  assert.equal(unsafeBody({ ids: [U1, 'x)'] }), 'ids.1');
  assert.equal(unsafeBody({ tanggal: '2026-11-01#' }), 'tanggal');
  assert.equal(unsafeBody({ kode: '1-1101,1-1102' }), 'kode');
});

test('injeksi select= dari rute yang hanya butuh login ditolak sebelum menyentuh database', async () => {
  const kasus = [
    // Audit: Designer membaca gaji lewat relasi staff_tasks → app_users → employee_profiles/payrolls.
    ['GET', '/tasks?status=todo%26select%3Did,app_users!assigned_user_id(nama,employee_profiles(*))'],
    // Audit: uang order lewat pelanggan, melewati sensor uang.
    ['PUT', `/customers/${U1}&select=id,orders(*,order_payments(*))`, { nama: 'x' }],
    ['GET', `/tool-maintenances?tool_id=${U1}%26select%3D*,tools(*,tool_loans(*,employee_profiles(*)))`],
    ['GET', `/product-variants?product_id=${U1}%26select%3D*`],
    ['GET', `/stok-mutasi?material_id=${U1}%26select%3D*`],
    ['POST', '/stok-mutasi', { material_id: `${U1}&select=*`, qty_delta: 1 }],
  ];
  for (const [method, path, body] of kasus) {
    const r = await panggil('designer', method, path, body);
    assert.equal(r.status, 400, `${method} ${path}`);
    assert.equal(keDb().length, 0, `${method} ${path}: tidak ada panggilan database`);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN, 'jawaban 400 tetap ber-CORS');
  }
  // Permintaan biasa tetap lewat (tidak ada yang dirusak penjaga).
  const biasa = await panggil('designer', 'GET', '/tasks?status=todo&due=today');
  assert.equal(biasa.status, 200);
  assert.ok(keDb().some(x => x.url.includes('/staff_tasks?') && x.url.includes('status=eq.todo')));
});

test('estimasi harga publik: id produk/varian/finishing wajib UUID; injeksi ditolak tanpa login', async () => {
  const inj = await panggil(null, 'POST', '/public/estimate', { product_id: `${U1}&select=id,harga_jual,nama:items#`, variant_id: `default:${U1}` });
  assert.equal(inj.status, 400);
  assert.equal(keDb().length, 0);
  // Lolos penjaga router (tanpa & # dsb.) tapi bukan UUID → handler menolak.
  const bukanUuid = await panggil(null, 'POST', '/public/estimate', { product_id: 'abc"', variant_id: `default:${U1}` });
  assert.equal(bukanUuid.status, 400);
  assert.equal(keDb().length, 0);
  db = (url) => url.includes('/products?') ? [{ id: U1, nama: 'Neon', lebar: 1, tinggi: 1, harga_jual: 100000, pricing_model: 'pcs' }] : [];
  const sah = await panggil(null, 'POST', '/public/estimate', { product_id: U1, variant_id: `default:${U1}`, qty: 1 });
  db = () => [];
  assert.equal(sah.status, 200, JSON.stringify(sah.body));
  assert.ok(keDb().some(x => x.url.includes(`/products?id=eq.${U1}&public_enabled=eq.true&select=`)));
  const brand = await panggil(null, 'GET', '/public/portfolio?brand=BRI%7D');
  assert.equal(brand.status, 400, 'slug merek: huruf, angka, - dan _');
  assert.equal((await panggil(null, 'GET', '/public/portfolio?brand=BRI')).status, 200);
});

test('pendaftaran: peran kiriman pendaftar diabaikan; akun baru tidak bisa diaktifkan tanpa peran', async () => {
  db = (url, init) => url.includes('/auth/v1/admin/users') ? new Response(JSON.stringify({ id: U1 }), { status: 200 }) : [{ id: U1 }];
  const daftar = await panggil(null, 'POST', '/auth/register', { email: 'baru@contoh.test', password: 'rahasia123', nama: 'Budi', role_id: ADMIN_ROLE });
  assert.equal(daftar.status, 200, JSON.stringify(daftar.body));
  const insert = keluar.find(x => x.url === `${ENV.SUPABASE_URL}/rest/v1/app_users` && x.method === 'POST');
  assert.equal(JSON.parse(insert.body).role_id, null);
  assert.equal(JSON.parse(insert.body).active, false);
  assert.ok(!keluar.some(x => x.url.includes('/roles?')), 'peran Admin tidak pernah dibaca');
  const roles = await panggil(null, 'GET', '/auth/roles');
  assert.deepEqual(roles.body, [], 'daftar peran (dengan id Admin) tidak lagi publik');

  // Admin menyetujui: tanpa peran → 422; dengan peran → aktif.
  db = (url) => url.includes(`/app_users?id=eq.${U1}&select=role_id`) ? [{ role_id: null }]
    : url.includes(`/roles?id=eq.${CS_ROLE}`) ? [{ nama: 'Customer Service' }] : [{ id: U1 }];
  const tanpaPeran = await panggil('admin', 'PUT', `/users/${U1}`, { active: true });
  assert.equal(tanpaPeran.status, 422);
  assert.ok(!keluar.some(x => x.method === 'PATCH'), 'tidak ada yang diubah');
  const denganPeran = await panggil('admin', 'PUT', `/users/${U1}`, { active: true, role_id: CS_ROLE });
  assert.equal(denganPeran.status, 200, JSON.stringify(denganPeran.body));
  const patch = keluar.find(x => x.method === 'PATCH');
  assert.deepEqual(JSON.parse(patch.body), { role_id: CS_ROLE, role: 'Customer Service', active: true });
  assert.equal((await panggil('admin', 'PUT', `/users/${U1}`, { role_id: 'admin' })).status, 400, 'role_id wajib UUID');
  db = () => [];
});

test('proxy Trello: hanya unduhan lampiran kartu, tanpa query; API Trello lain ditolak tanpa memanggil Trello', async () => {
  const card = '5f1a2b3c4d5e6f7a8b9c0d1e', att = '6a1b2c3d4e5f6a7b8c9d0e1f', prev = '7b1c2d3e4f5a6b7c8d9e0f1a';
  for (const ok of [`https://trello.com/1/cards/${card}/attachments/${att}/download/logo%20(1).png`,
    `https://api.trello.com/1/cards/${card}/attachments/${att}/previews/${prev}/download/logo.png`]) assert.ok(TRELLO_ATTACHMENT_URL.test(ok), ok);
  const ditolak = [
    'https://api.trello.com/1/members/me/boards?fields=name,desc&cards=open',
    `https://api.trello.com/1/cards/${card}?fields=all`,
    `https://trello.com/1/cards/${card}/attachments/${att}/download/x.png?fields=all`,
    `https://trello.com/1/cards/${card}/attachments`,
    'https://trello.com/b/abc/papan',
    'https://trello.com.evil.test/1/cards/x',
  ];
  for (const u of ditolak) {
    const r = await panggil(null, 'GET', `/trello/proxy-image?url=${encodeURIComponent(u)}`);
    assert.equal(r.status, 400, u);
    assert.equal(keluar.length, 0, `${u}: Trello tidak dipanggil`);
  }
  // Lampiran sah: key/token ditempel, gambar tampil, HTML/SVG dipaksa unduh + nosniff + sandbox.
  const calls = [];
  const err = (msg, status) => new Response(JSON.stringify({ error: msg }), { status });
  const proxy = (type) => createTrelloProxyImage({ err, fetchImpl: async (u) => { calls.push(u); return new Response('isi', { status: 200, headers: { 'Content-Type': type } }); } });
  const url = `https://trello.com/1/cards/${card}/attachments/${att}/download/logo.png`;
  const req = new Request(`https://api.test/trello/proxy-image?url=${encodeURIComponent(url)}`);
  const png = await proxy('image/png')(req, ENV, ORIGIN);
  assert.equal(png.status, 200);
  assert.equal(calls[0], `https://api.trello.com/1/cards/${card}/attachments/${att}/download/logo.png?key=tk&token=tt`);
  assert.equal(png.headers.get('Content-Type'), 'image/png');
  assert.equal(png.headers.get('X-Content-Type-Options'), 'nosniff');
  for (const type of ['text/html; charset=utf-8', 'image/svg+xml']) {
    const r = await proxy(type)(req, ENV, ORIGIN);
    assert.equal(r.headers.get('Content-Type'), 'application/octet-stream', type);
    assert.equal(r.headers.get('Content-Disposition'), 'attachment', type);
    assert.match(r.headers.get('Content-Security-Policy'), /sandbox/);
  }
});

test('guardRequest tidak memakan body: handler tetap bisa membaca JSON aslinya', async () => {
  const req = new Request('https://api.test/stok-mutasi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ material_id: U1, qty_delta: 2 }) });
  assert.equal(await guardRequest(req, new URL(req.url)), null);
  assert.deepEqual(await req.json(), { material_id: U1, qty_delta: 2 });
  const webhook = new Request('https://api.test/crm/webhook/token?hub.challenge=a%26b', { method: 'GET' });
  assert.equal(await guardRequest(webhook, new URL(webhook.url)), null, 'webhook memvalidasi sendiri');
});
