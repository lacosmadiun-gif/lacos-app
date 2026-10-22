import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';
import { VALID_TRANSITIONS, TIMELINE_ACTIVE_STATUSES, ORDER_TABS } from '../modules/workflow.js';
import { statusSah } from '../modules/order-money.js';
import { getTrelloStatusConfig } from '../modules/trello-workflow.js';

// Tahap produksi dua tim (2026-10-22): operator mesin (cetak/cutting) lalu tim fabrikasi
// (rakit/finishing). Dulu satu status "Sedang Diproduksi" untuk keduanya — kartu tidak bisa
// bilang apakah cutting sudah beres.
const ORDER = '0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e';
const MAT = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const helpers = { ok: (body) => ({ status: 200, body }), err: (message, status) => ({ status, body: { error: message } }), respond: (body, status) => ({ status, body }) };
const stubs = { syncTrelloByOrderStatus: async () => ({}), trelloRenameCard: async () => ({}), trelloDeleteCard: async () => ({}), ensureTrelloCard: async () => ({}) };
const USERS = [
  { id: 'u-cut', roles: { kind: 'cutting' } },
  { id: 'u-fab', roles: { kind: 'production' } },
  { id: 'u-cs', roles: { kind: 'cs' } },
];

function setup(status) {
  const row = { id: ORDER, status, order_type: 'design_prod', nomor_order: 'INV-20261022-001', customer_nama: 'Toko', customer_id: null, customer_telp: '6281234567890', trello_card_id: null };
  const writes = [];
  const sbFetch = async (_env, path, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (method !== 'GET') writes.push({ path, method, body });
    const claim = path.match(/^\/orders\?id=eq\.[^&]+&status=eq\.([a-z_]+)$/);
    if (claim && method === 'PATCH') {
      if (row.status !== decodeURIComponent(claim[1])) return { ok: true, data: [] };
      Object.assign(row, body);
      return { ok: true, data: [{ ...row }] };
    }
    if (path === `/orders?id=eq.${ORDER}` && method === 'PATCH') { Object.assign(row, body); return { ok: true, data: [{ ...row }] }; }
    if (path.startsWith(`/orders?id=eq.${ORDER}`)) return { ok: true, data: [{ ...row }] };
    // Tanpa satu lampiran pun: aturan "wajib foto" sudah dihapus, produksi tetap bisa selesai.
    if (path.startsWith('/order_attachments?')) return { ok: true, data: [] };
    if (path.startsWith('/order_items?')) return { ok: true, data: [{ id: 'i1', tipe: 'material', ref_id: MAT, qty: 2, satuan: 'pcs' }] };
    if (path.startsWith('/materials?select=')) return { ok: true, data: [{ id: MAT, nama: 'Akrilik 3mm', jenis: 'bahan', unit: 'pcs', stok_qty: 10 }] };
    if (path.startsWith('/materials?id=eq.') && method === 'PATCH') return { ok: true, data: [] };
    if (path === '/stok_mutasi' && method === 'POST') return { ok: true, data: [{ id: `m${writes.length}` }] };
    if (path.startsWith('/app_users?')) return { ok: true, data: USERS };
    return { ok: true, data: [] };
  };
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const handler = createOrdersCoreHandler({ sbFetch, ...helpers, ...stubs });
  const put = async (body) => {
    const r = await handler(new Request(`https://api.test/orders/${ORDER}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), {}, '', ORDER, { userId: 'u-op', nama: 'Operator' }, ctx);
    await Promise.allSettled(pending.splice(0));
    return r;
  };
  const tulis = (pred) => writes.filter(pred);
  return { row, put, tulis };
}

const riwayat = (s) => s.tulis(w => w.path === '/order_timeline').map(w => w.body.action);
const notif = (s) => s.tulis(w => w.path === '/notifications').map(w => [w.body.role_tag, w.body.title]);
const stokDipotong = (s) => s.tulis(w => w.path === '/stok_mutasi').length;

test('cetak/cutting selesai → siap dirakit → dirakit → selesai: stok dipotong sekali, di akhir', async () => {
  const s = setup('design_approved');
  assert.equal((await s.put({ status: 'ready_for_production' })).status, 200);
  assert.equal((await s.put({ status: 'ready_for_assembly' })).status, 200);
  assert.equal(stokDipotong(s), 0, 'bahan belum dipotong saat cutting selesai');
  assert.equal((await s.put({ status: 'in_production' })).status, 200);
  const r = await s.put({ status: 'production_done' });
  assert.equal(r.status, 200, 'tanpa foto dokumentasi pun boleh selesai');
  assert.equal(s.row.status, 'production_done');
  assert.equal(stokDipotong(s), 1);
  assert.deepEqual(riwayat(s), ['File dikirim ke cetak/cutting', 'Cetak/cutting selesai, lanjut rakit', 'Mulai dirakit', 'Produksi selesai']);
  assert.deepEqual(notif(s), [['cutting', 'File Siap Dicetak/Cutting'], ['production', 'Siap Dirakit'], ['cs', 'Produksi Selesai']]);
});

test('pekerjaan cuma cetak/cutting (jasa cutting, gravir) langsung selesai tanpa rakit', async () => {
  const s = setup('ready_for_production');
  const r = await s.put({ status: 'production_done' });
  assert.equal(r.status, 200);
  assert.equal(stokDipotong(s), 1);
  assert.deepEqual(riwayat(s), ['Cetak/cutting selesai, tanpa rakit']);
  assert.deepEqual(notif(s), [['cs', 'Produksi Selesai']]);
});

test('order tanpa cutting: desain → langsung siap dirakit; rakit bisa diselesaikan tanpa "Mulai"', async () => {
  const s = setup('design_approved');
  assert.equal((await s.put({ status: 'ready_for_assembly' })).status, 200);
  assert.equal((await s.put({ status: 'production_done' })).status, 200);
  assert.deepEqual(riwayat(s), ['File dikirim langsung ke rakit (tanpa cetak/cutting)', 'Rakit selesai']);
});

test('klien lama: "Mulai Produksi" dari antrean tetap sah; lompatan mundur ditolak', async () => {
  const lama = setup('ready_for_production');
  assert.equal((await lama.put({ status: 'in_production' })).status, 200);
  const mundur = setup('ready_for_assembly');
  const r = await mundur.put({ status: 'ready_for_production' });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /Transisi status tidak valid: ready_for_assembly → ready_for_production/);
  assert.equal(mundur.row.status, 'ready_for_assembly');
});

test('siap dirakit bisa dibatalkan (stok belum dipotong), tampil di Timeline & tab Produksi', async () => {
  const s = setup('ready_for_assembly');
  assert.equal((await s.put({ status: 'cancelled' })).status, 200);
  assert.ok(VALID_TRANSITIONS.ready_for_assembly.includes('cancelled'));
  assert.ok(TIMELINE_ACTIVE_STATUSES.includes('ready_for_assembly'));
  assert.deepEqual(ORDER_TABS.produksi, ['ready_for_production', 'ready_for_assembly', 'in_production']);
  assert.ok(statusSah('ready_for_assembly'), '?status=ready_for_assembly diterima filter daftar order');
});

test('Trello: siap dirakit pindah ke papan produksi; list rakit bisa dipisah lewat env', () => {
  const env = { TRELLO_BOARD_NAME_PRODUCTION: 'Produksi', TRELLO_BOARD_NAME_DESIGN: 'Desain' };
  assert.deepEqual(getTrelloStatusConfig(env, 'ready_for_assembly'), { boardName: 'Produksi', listName: 'Cutting Order List' });
  assert.deepEqual(getTrelloStatusConfig(env, 'in_production'), { boardName: 'Produksi', listName: 'Cutting Order List' });
  const pisah = { ...env, TRELLO_LIST_ASSEMBLY: 'Rakit' };
  assert.equal(getTrelloStatusConfig(pisah, 'ready_for_assembly').listName, 'Rakit');
  assert.equal(getTrelloStatusConfig(pisah, 'ready_for_production').listName, 'Done', 'antrean cutting tidak berubah');
});
