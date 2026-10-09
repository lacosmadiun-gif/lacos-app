import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';

// Perubahan status diklaim atomik (PATCH status=eq.<lama>) sebelum efek samping.
// Kasus nyata: INV-20260827-002 (12 Sep 2026) — dua PUT "Produksi selesai" tiba
// bersamaan, keduanya lolos validasi, mutasi stok & riwayat & notifikasi tercatat dua kali.
const ORDER = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';
const MAT = '0d0d0d0d-0d0d-4d0d-8d0d-0d0d0d0d0d0d';
const helpers = { ok: (body) => ({ status: 200, body }), err: (message, status) => ({ status, body: { error: message } }), respond: (body, status) => ({ status, body }) };
const stubs = { syncTrelloByOrderStatus: async () => ({}), trelloRenameCard: async () => ({}), trelloDeleteCard: async () => ({}), ensureTrelloCard: async () => ({}) };
const tick = () => new Promise(r => setImmediate(r));

// Basis data tiruan yang benar-benar menyimpan status, supaya dua request yang
// berjalan bersamaan saling melihat hasil tulis masing-masing.
function setup({ status = 'in_production', failStock = false, movedTo = null } = {}) {
  const row = { id: ORDER, status, order_type: 'design_prod', nomor_order: 'INV-20260827-002', customer_nama: 'Toko', customer_id: null, customer_telp: '6281234567890', trello_card_id: null };
  const writes = [];
  const sbFetch = async (_env, path, options = {}) => {
    await tick(); // sela antar-request: yang satu bisa membaca sebelum yang lain menulis
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (method !== 'GET') writes.push({ path, method, body });
    const claim = path.match(/^\/orders\?id=eq\.[^&]+&status=eq\.([a-z_]+)$/);
    if (claim && method === 'PATCH') {
      if (movedTo) row.status = movedTo; // orang lain sudah memindahkan order lebih dulu
      if (row.status !== decodeURIComponent(claim[1])) return { ok: true, data: [] };
      Object.assign(row, body);
      return { ok: true, data: [{ ...row }] };
    }
    if (path === `/orders?id=eq.${ORDER}` && method === 'PATCH') { Object.assign(row, body); return { ok: true, data: [{ ...row }] }; }
    if (path.startsWith(`/orders?id=eq.${ORDER}`)) return { ok: true, data: [{ ...row }] };
    if (path.startsWith('/order_attachments?')) return { ok: true, data: [{ id: 'a1' }] };
    if (path.startsWith('/order_items?')) return { ok: true, data: [{ id: 'i1', tipe: 'material', ref_id: MAT, qty: 8, satuan: 'pcs' }] };
    if (path.startsWith('/materials?select=')) return { ok: true, data: [{ id: MAT, nama: 'Pen Iklan Akrilik', jenis: 'bahan', unit: 'pcs', stok_qty: -26 }] };
    if (path.startsWith('/materials?id=eq.') && method === 'PATCH') return failStock ? { ok: false, data: { message: 'gagal' } } : { ok: true, data: [] };
    if (path === '/stok_mutasi' && method === 'POST') return { ok: true, data: [{ id: `m${writes.length}` }] };
    if (path.startsWith('/app_users?')) return { ok: true, data: [{ id: 'u-cs', roles: { kind: 'cs' } }] };
    return { ok: true, data: [] };
  };
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const handler = createOrdersCoreHandler({ sbFetch, ...helpers, ...stubs });
  const put = (body) => handler(new Request(`https://api.test/orders/${ORDER}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), {}, '', ORDER, { userId: 'u-op', nama: 'Operator' }, ctx);
  const count = (pred) => writes.filter(pred).length;
  return { row, writes, put, count, settle: () => Promise.allSettled(pending) };
}

test('dua PUT "Produksi selesai" bersamaan: stok, riwayat, notifikasi hanya sekali', async () => {
  const s = setup();
  const [a, b] = await Promise.all([s.put({ status: 'production_done' }), s.put({ status: 'production_done' })]);
  await s.settle();
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal([a, b].filter(r => r.body.duplicate).length, 1, 'request kembar dijawab idempoten');
  assert.equal(s.row.status, 'production_done');
  assert.equal(s.count(w => w.path.startsWith('/materials?id=eq.')), 1, 'stok dipotong sekali');
  assert.equal(s.count(w => w.path === '/stok_mutasi'), 1, 'mutasi stok dicatat sekali');
  assert.equal(s.count(w => w.path === '/order_timeline'), 1, 'riwayat status sekali');
  assert.equal(s.count(w => w.path === '/notifications'), 1, 'notifikasi sekali');
});

test('tiga PUT "Kirim ke produksi" bersamaan (pola 21 Sep): satu yang berjalan', async () => {
  const s = setup({ status: 'design_approved' });
  const rs = await Promise.all([1, 2, 3].map(() => s.put({ status: 'ready_for_production' })));
  await s.settle();
  assert.ok(rs.every(r => r.status === 200));
  assert.equal(rs.filter(r => r.body.duplicate).length, 2);
  assert.equal(s.count(w => w.path === '/order_timeline'), 1);
  assert.equal(s.count(w => w.path === '/notifications'), 1);
});

test('status sudah dipindah orang lain → 409, tanpa efek samping', async () => {
  const s = setup({ movedTo: 'handover_pending' });
  const r = await s.put({ status: 'production_done' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /sudah berubah menjadi handover_pending/);
  assert.equal(s.count(w => w.path.startsWith('/materials') || w.path === '/stok_mutasi' || w.path === '/order_timeline'), 0);
});

test('potong stok gagal sesudah klaim → status dikembalikan', async () => {
  const s = setup({ failStock: true });
  const r = await s.put({ status: 'production_done' });
  assert.equal(r.status, 500);
  assert.equal(s.row.status, 'in_production');
  const revert = s.writes.find(w => w.path === `/orders?id=eq.${ORDER}&status=eq.production_done`);
  assert.deepEqual(revert.body, { status: 'in_production' });
  assert.equal(s.count(w => w.path === '/order_timeline'), 0);
});

test('edit tanpa ganti status tidak mengklaim apa pun', async () => {
  const s = setup();
  const r = await s.put({ catatan: 'catatan baru' });
  assert.equal(r.status, 200);
  assert.equal(s.count(w => /&status=eq\./.test(w.path)), 0);
});
