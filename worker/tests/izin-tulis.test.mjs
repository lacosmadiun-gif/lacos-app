import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Audit 26 Nov 2026, PR 2 — izin tulis. Lewat fetch Worker yang ASLI (token, penjaga, router,
// handler); Supabase diganti fetch palsu yang mencatat tiap panggilan. Izin peran = salinan
// persis tabel roles produksi 26 Nov 2026 (nama & angka lain sintetis).
register('../../scripts/ts-resolve-hooks.mjs', import.meta.url);
const { default: worker } = await import('../index.js');

const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'kunci-tes', APP_SECRET: 'rahasia-tes', R2_PUBLIC_URL: 'https://media.test' };
const ORIGIN = 'https://app.lacosindonesia.com';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PERAN = {
  admin: ['all'],
  designer: ['calc:edit_margin', 'calc:see_hpp', 'crm:inbox_manage', 'crm:view', 'timeline:approve_design', 'timeline:checklist_edit', 'timeline:cs_actions', 'timeline:design_actions', 'timeline:material_audit', 'timeline:print_spk', 'timeline:production_actions', 'timeline:production_photo', 'timeline:reopen', 'timeline:revision_request', 'timeline:set_deadline', 'timeline:spk_manage', 'timeline:upload_attachment', 'timeline:upload_proof', 'timeline:view'],
  production: ['dashboard', 'timeline', 'timeline_production_actions', 'database'],
  cs: ['calc', 'crm:campaign_manage', 'crm:inbox_manage', 'crm:pipeline_manage', 'crm:view', 'dashboard', 'database', 'keuangan', 'pelanggan', 'pengadaan', 'penjualan', 'produk', 'supplier', 'timeline', 'timeline_cs_actions', 'absensi:import'],
  marketing: ['on', 'marketing:view', 'marketing:see_budget', 'marketing:leads_manage', 'portfolio:view', 'portfolio:manage', 'blog:view', 'blog:manage', 'media:view', 'media:upload'],
  // Sintetis: kunci lihat saja, dan peran pengadaan tanpa kas.
  keuanganView: ['dashboard', 'keuangan:view'],
  leadsView: ['leads:view'],
  pengadaan: ['dashboard', 'pengadaan', 'supplier'],
  pembuatPo: ['pengadaan:view', 'pengadaan:create'],
};

const b64url = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
async function token(peran) {
  const data = b64url(JSON.stringify({ userId: id(900), email: `${peran}@contoh.test`, nama: peran, role: peran, roleCategory: null, permissions: PERAN[peran], type: 'access', exp: Math.floor(Date.now() / 1000) + 3600, jti: crypto.randomUUID() }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(ENV.APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return `${data}.${b64url(String.fromCharCode(...sig))}`;
}

let keluar = [];
let db = () => [];
const asli = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith(ENV.SUPABASE_URL)) {
    keluar.push({ url: url.slice(`${ENV.SUPABASE_URL}/rest/v1`.length), method: init.method || 'GET', body: init.body ? String(init.body) : null });
    const data = db(url.slice(`${ENV.SUPABASE_URL}/rest/v1`.length), init.method || 'GET');
    if (data instanceof Response) return data;
    return new Response(JSON.stringify(data ?? []), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return asli(input, init);
};
const tulisDb = () => keluar.filter((x) => x.method !== 'GET');

async function panggil(peran, method, path, body, { form } = {}) {
  keluar = [];
  const headers = { Origin: ORIGIN, Authorization: `Bearer ${await token(peran)}` };
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(`https://api.test${path}`, { method, headers, body: form || (body === undefined ? undefined : JSON.stringify(body)) }),
    { ...ENV, MEDIA_BUCKET: { put: async () => {} } }, { waitUntil() {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* bukan JSON */ }
  return { status: res.status, body: json };
}

const P1 = id(1), H1 = id(2), M1 = id(3), O1 = id(4), S1 = id(5);

test('peran tanpa izin ditolak 403 sebelum menulis apa pun ke database', async () => {
  const kasus = [
    ['designer', 'POST', '/purchases', { supplier_id: S1, tipe: 'cash' }],
    ['designer', 'PUT', `/purchases/${P1}`, { status: 'confirmed', account_id: id(10) }],
    ['production', 'POST', `/purchases/${P1}/void`, {}],
    ['production', 'POST', `/purchases/${P1}/receipts`, { items: [] }],
    // Pembuat PO boleh membuat & menerima barang, tapi konfirmasi/batal butuh approve.
    ['pembuatPo', 'POST', `/purchases/${P1}/void`, {}],
    ['pembuatPo', 'DELETE', `/purchases/${P1}/receipts/${id(13)}`],
    ['pembuatPo', 'PUT', `/purchases/${P1}`, { status: 'confirmed' }],
    ['designer', 'POST', `/hutang/${H1}/payments`, { amount: 400000, account_id: id(10) }],
    ['production', 'DELETE', `/hutang/${H1}/payments?payment_id=${id(11)}`],
    ['pengadaan', 'POST', `/hutang/${H1}/payments`, { amount: 400000, account_id: id(10) }],
    ['keuanganView', 'POST', `/hutang/${H1}/payments`, { amount: 1, account_id: id(10) }],
    ['designer', 'POST', '/stok-mutasi', { material_id: M1, qty_delta: 5 }],
    ['designer', 'PUT', `/materials/${M1}`, { stok_qty: 999, harga_beli: 1 }],
    ['designer', 'POST', '/suppliers', { nama: 'x' }],
    ['production', 'POST', '/products', { nama: 'x' }],
    ['production', 'PUT', `/products/${M1}`, { harga_jual: 1, public_enabled: true }],
    ['designer', 'DELETE', `/product-variants/${M1}`],
    ['designer', 'DELETE', `/customers/${M1}`],
    ['production', 'PUT', `/customers/${M1}`, { nama: 'x' }],
    ['cs', 'PUT', `/pdf-templates/${M1}`, { config: { rekening: 'lain' } }],
    ['cs', 'GET', '/tools'],
    ['cs', 'GET', `/tool-maintenances?tool_id=${M1}`],
    ['cs', 'GET', '/leads'],
    ['designer', 'DELETE', `/orders/${O1}`],
    ['production', 'PUT', `/orders/${O1}`, { repost_journals: true }],
    ['marketing', 'POST', `/orders/${O1}/material-audit`, { items: [] }],
    ['keuanganView', 'POST', `/subscriptions/${M1}/pay`, { charge_id: id(12), nominal: 1, account_id: id(10) }],
    ['keuanganView', 'POST', `/subscription-charges/${M1}/reset`, {}],
    ['designer', 'POST', '/data-dump', { tipe: 'jenis', nilai: 'x' }],
    ['production', 'POST', '/templates', { nama: 'x' }],
    ['cs', 'POST', '/media/delete', { urls: ['https://media.test/hero/home.mp4'] }],
    ['leadsView', 'DELETE', `/articles/${M1}`],
    ['cs', 'PUT', `/brand-logos/${M1}`, { nama: 'x' }],
  ];
  for (const [peran, method, path, body] of kasus) {
    const r = await panggil(peran, method, path, body);
    assert.equal(r.status, 403, `${peran} ${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
    assert.equal(tulisDb().length, 0, `${peran} ${method} ${path}: tidak ada tulisan ke database`);
  }
});

test('peran yang memang memakai rute itu tetap lolos (tidak ada pekerjaan harian yang terblokir)', async () => {
  const kasus = [
    ['cs', 'POST', '/purchases', { supplier_id: S1, tipe: 'credit' }],
    ['pembuatPo', 'POST', '/purchases', { supplier_id: S1, tipe: 'credit' }],
    ['pembuatPo', 'PUT', `/purchases/${P1}`, { catatan: 'ubah draft' }],
    ['cs', 'POST', `/hutang/${H1}/payments`, { amount: 1000, account_id: id(10), paid_date: '2026-11-26' }],
    ['production', 'POST', '/stok-mutasi', { material_id: M1, qty_delta: 5, tipe: 'opname' }],
    ['production', 'PUT', `/materials/${M1}`, { nama: 'Akrilik 3mm' }],
    ['cs', 'POST', '/suppliers', { nama: 'Supplier Baru' }],
    ['cs', 'PUT', `/products/${M1}`, { nama: 'Neon box' }],
    ['cs', 'POST', '/customers', { nama: 'Pelanggan Baru' }],
    ['marketing', 'PUT', `/leads/${M1}`, { status: 'contacted' }],
    ['admin', 'GET', '/tools'],
    ['admin', 'PUT', `/pdf-templates/${M1}`, { nama: 'Invoice' }],
    ['designer', 'POST', `/orders/${O1}/material-audit/mark-ok`, {}],
    ['production', 'POST', `/orders/${O1}/material-audit/mark-ok`, {}],
    ['cs', 'POST', '/templates', { nama: 'Template neon' }],
    ['designer', 'POST', '/templates', { nama: 'Template neon' }],
    ['marketing', 'DELETE', `/articles/${M1}`],
    ['marketing', 'POST', '/media/delete', { urls: [] }],
  ];
  db = (path) => path.startsWith('/materials?id=eq.') ? [{ id: M1, stok_qty: 10, nama: 'Akrilik' }]
    : path.startsWith('/hutang?id=eq.') ? [{ id: H1, total_amount: 500000, paid_amount: 0, remaining_amount: 500000, status: 'unpaid' }]
    : path.startsWith('/purchases?') ? []
    : [{ id: M1 }];
  for (const [peran, method, path, body] of kasus) {
    const r = await panggil(peran, method, path, body);
    assert.notEqual(r.status, 403, `${peran} ${method} ${path} → 403 ${JSON.stringify(r.body)}`);
  }
  db = () => [];
});

test('konfirmasi PO tunai butuh izin kas keluar; PO kredit cukup izin pengadaan', async () => {
  const po = (tipe) => (path, method) => {
    if (path.startsWith(`/purchases?id=eq.${P1}`) && method === 'GET') return [{ id: P1, status: 'draft', tipe, supplier_id: S1 }];
    if (path.startsWith('/purchase_items?')) return [{ id: id(20), purchase_id: P1, qty: 2, unit_cost: 50000, material_id: M1 }];
    if (method === 'PATCH') return [{ id: P1, status: 'confirmed' }];
    return [];
  };
  db = po('cash');
  const tunai = await panggil('pengadaan', 'PUT', `/purchases/${P1}`, { status: 'confirmed', account_id: id(10) });
  assert.equal(tunai.status, 403, JSON.stringify(tunai.body));
  assert.match(tunai.body.error, /kas keluar/);
  assert.equal(tulisDb().length, 0, 'PO tetap draft');
  db = po('credit');
  const kredit = await panggil('pengadaan', 'PUT', `/purchases/${P1}`, { status: 'confirmed' });
  assert.notEqual(kredit.status, 403, JSON.stringify(kredit.body));
  assert.ok(tulisDb().some((x) => x.method === 'PATCH' && x.url.startsWith(`/purchases?id=eq.${P1}&status=eq.draft`)), 'klaim draft → confirmed');
  db = po('cash');
  const cs = await panggil('cs', 'PUT', `/purchases/${P1}`, { status: 'confirmed', account_id: id(10) });
  assert.notEqual(cs.status, 403, 'CS memegang modul keuangan');
  db = () => [];
});

test('hapus order: hanya draft/penawaran/batal tanpa pembayaran dan tanpa potong stok', async () => {
  const order = (status, { bayar = false, stok = false } = {}) => (path, method) => {
    if (path.startsWith(`/orders?id=eq.${O1}&select=trello_card_id,status`)) return [{ status, trello_card_id: null }];
    if (path.startsWith('/order_payments?')) return bayar ? [{ id: id(30) }] : [];
    if (path.startsWith('/stok_mutasi?')) return stok ? [{ id: id(31) }] : [];
    return [];
  };
  const hapus = async (status, opsi) => { db = order(status, opsi); return panggil('cs', 'DELETE', `/orders/${O1}`); };
  const selesai = await hapus('done');
  assert.equal(selesai.status, 422);
  assert.match(selesai.body.error, /Order selesai tidak bisa dihapus/);
  assert.equal(tulisDb().length, 0, 'jurnal order selesai tidak disentuh');
  assert.equal((await hapus('in_production')).status, 422);
  const berbayar = await hapus('cancelled', { bayar: true });
  assert.equal(berbayar.status, 422);
  assert.match(berbayar.body.error, /pembayaran/);
  assert.equal(tulisDb().length, 0);
  assert.equal((await hapus('cancelled', { stok: true })).status, 422);
  const batal = await hapus('cancelled');
  assert.equal(batal.status, 200, JSON.stringify(batal.body));
  assert.ok(tulisDb().some((x) => x.method === 'DELETE' && x.url === `/orders?id=eq.${O1}`));
  assert.equal((await hapus('draft')).status, 200);
  db = () => [];
});

test('unggah media: foto profil untuk semua akun, media situs hanya untuk izin media/produk', async () => {
  const unggah = (peran, folder, nama = 'foto.png', type = 'image/png') => {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(10)], nama, { type }));
    if (folder) form.append('folder', folder);
    return panggil(peran, 'POST', '/media/upload', undefined, { form });
  };
  assert.equal((await unggah('designer', 'avatars')).status, 200, 'foto profil');
  assert.equal((await unggah('designer', 'avatars', 'x.svg', 'image/svg+xml')).status, 400, 'foto profil: bukan SVG');
  assert.equal((await unggah('designer', 'uploads')).status, 403);
  assert.equal((await unggah('designer', null)).status, 403, 'tanpa folder = uploads');
  assert.equal((await unggah('production', 'portfolio')).status, 403);
  assert.equal((await unggah('cs', null)).status, 200, 'foto produk (izin produk)');
  assert.equal((await unggah('marketing', 'portfolio')).status, 200);
  assert.equal((await unggah('marketing', '../x')).status, 400, 'folder tidak valid');
});
