import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertQtyToBase, resolveBomRow, bomMaterialCostPerUnit,
} from '../modules/bom-cost.js';
import { buildOrderPL } from '../modules/finance/engine.ts';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';

// Aturan: HPP order dari resep produk hanya memuat BAHAN. Jasa in-house dibayar
// lewat payroll; membebankannya ke 5-1001 berarti dobel hitung dan mengkredit
// 1-1300 untuk barang yang tidak pernah ada. Bentuk data di bawah mengikuti apa
// yang benar-benar ditulis kalkulator ke `products.items` (field `mat_id`).

const AKRILIK = { id: 'm-akrilik', nama: 'Akrilik 3mm', jenis: 'Akrilik', unit: 'lbr', unit_1: 'cm²', vol_1: 28000, harga_beli: 500000, avg_cost: null };
const JASA    = { id: 'm-jasa', nama: 'Jasa Fabrikasi', jenis: 'Jasa', unit: 'pcs', harga_beli: 100000 };
const TALANG  = { id: 'm-talang', nama: 'Talang', jenis: 'Plat', unit: 'mtr¹', unit_1: 'mtr¹', vol_1: 100, unit_2: 'cm¹', vol_2: 10000, harga_beli: 20000 };
const MATS = new Map([AKRILIK, JASA, TALANG].map(m => [m.id, m]));

const BOM = [
  { mat_id: AKRILIK.id, nama: AKRILIK.nama, qty: 2800, satuan: 'cm²', snap_prop: 50000 },
  { mat_id: JASA.id, nama: JASA.nama, qty: 1, satuan: 'pcs', snap_prop: 100000 },
];

test('bahan resep ditemukan lewat mat_id — field yang ditulis kalkulator', () => {
  assert.equal(resolveBomRow({ mat_id: AKRILIK.id }, MATS).mat, AKRILIK);
  assert.equal(resolveBomRow({ material_id: AKRILIK.id }, MATS).mat, AKRILIK, 'data lama tetap terbaca');
});

test('resep lama tanpa mat_id dicocokkan lewat nama', () => {
  assert.equal(resolveBomRow({ nama: 'akrilik 3MM' }, MATS).mat, AKRILIK);
});

test('jasa dikenali dari jenis material (huruf besar di DB) maupun satuan', () => {
  assert.equal(resolveBomRow({ mat_id: JASA.id }, MATS).jasa, true);
  assert.equal(resolveBomRow({ nama: 'apa saja', satuan: 'job' }, MATS).jasa, true);
  assert.equal(resolveBomRow({ mat_id: AKRILIK.id, satuan: 'cm²' }, MATS).jasa, false);
});

test('satuan dasar tidak dikonversi walau unit_1 bernama sama', () => {
  assert.equal(convertQtyToBase(5, 'mtr¹', TALANG), 5);
  assert.equal(convertQtyToBase(250, 'cm¹', TALANG), 0.025);
  assert.equal(convertQtyToBase(2800, 'cm²', AKRILIK), 0.1);
});

test('HPP per unit resep = bahan saja, avg_cost didahulukan', () => {
  assert.deepEqual(bomMaterialCostPerUnit(BOM, MATS), { cost: 50000, materialRows: 1, fallbackRows: 0 });
  const mats = new Map(MATS);
  mats.set(AKRILIK.id, { ...AKRILIK, avg_cost: 400000 });
  assert.equal(bomMaterialCostPerUnit(BOM, mats).cost, 40000);
});

test('baris tanpa material di master memakai biaya kalkulator (snap_prop)', () => {
  const bom = [
    ...BOM,
    { tipe: 'calc_channel_letter', qty: 3, snap_prop: 75000 },        // memang tanpa material
    { nama: 'Bahan yang sudah diganti namanya', qty: 1, satuan: 'pcs', snap_prop: 20000 },
  ];
  assert.deepEqual(bomMaterialCostPerUnit(bom, MATS), { cost: 145000, materialRows: 3, fallbackRows: 1 });
});

test('resep yang isinya jasa semua → HPP bahan 0, tanpa baris bahan', () => {
  assert.deepEqual(bomMaterialCostPerUnit([BOM[1]], MATS), { cost: 0, materialRows: 0, fallbackRows: 0 });
});

test('laporan per order: resep jasa-saja tidak jatuh ke hpp agregat', () => {
  const order = { id: 'o1', nomor_order: 'X', customer_nama: 'C', updated_at: null };
  const items = [
    { order_id: 'o1', tipe: 'produk', ref_id: 'p1', qty: 2, hpp: 150000 },
    { order_id: 'o1', tipe: 'produk', ref_id: 'p-jasa', qty: 1, hpp: 100000 },
    { order_id: 'o1', tipe: 'produk', ref_id: 'p-tanpa-resep', qty: 1, hpp: 30000 },
  ];
  const products = new Map([['p1', BOM], ['p-jasa', [BOM[1]]]]);
  const pl = buildOrderPL(order, items, [], MATS, products);
  assert.equal(pl.hpp, 2 * 50000 + 0 + 30000);
});

// ── Ujung ke ujung: order selesai → jurnal HPP ────────────────────────────────

const ORDER = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';

function setupDone({ settings = [], potong = [] } = {}) {
  const journals = [];
  const patches = [];
  const tasks = [];
  const row = { id: ORDER, status: 'picked_up', order_type: 'design_prod', nomor_order: 'INV-1', customer_nama: 'Toko', customer_telp: '6281234567890' };
  const items = [{ ref_id: 'p1', qty: 2, satuan: 'pcs', harga_satuan: 300000, hpp: 150000, tipe: 'produk', nama: 'Neonbox' }];
  const products = [{ id: 'p1', is_service: false, service_type: null, items: BOM, kategori: 'Neonbox' }];
  let jeSeq = 0;
  const sbFetch = async (_env, path, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (path.startsWith('/orders?id=eq.') && method === 'PATCH') { patches.push(body); return { ok: true, data: [{ ...row, ...body }] }; }
    if (path.startsWith('/settings?id=eq.1&select=hpp_method')) return { ok: true, data: settings };
    if (path.startsWith('/stok_mutasi?ref_id=')) return { ok: true, data: potong };
    if (path.startsWith('/orders?id=eq.')) return { ok: true, data: [row] };
    if (path.startsWith('/order_items?')) return { ok: true, data: items };
    if (path.startsWith('/materials?')) return { ok: true, data: [...MATS.values()] };
    if (path.startsWith('/products?')) return { ok: true, data: products };
    if (path.startsWith('/chart_of_accounts?kode=in.(')) {
      const kodes = decodeURIComponent(path.match(/in\.\(([^)]*)\)/)[1]).split(',');
      return { ok: true, data: kodes.map(kode => ({ id: `coa-${kode}`, kode })) };
    }
    if (path === '/journal_entries' && method === 'POST') {
      const je = { id: `je-${++jeSeq}`, ...body, lines: [] };
      journals.push(je);
      return { ok: true, data: [je] };
    }
    if (path === '/journal_lines' && method === 'POST') {
      for (const l of body) journals.find(j => j.id === l.journal_entry_id).lines.push(l);
      return { ok: true, data: body };
    }
    return { ok: true, data: [] };
  };
  const handler = createOrdersCoreHandler({
    sbFetch,
    ok: (b) => ({ status: 200, body: b }),
    err: (message, status) => ({ status, body: { error: message } }),
    respond: (b, status) => ({ status, body: b }),
    syncTrelloByOrderStatus: async () => ({}), trelloRenameCard: async () => ({}),
    trelloDeleteCard: async () => ({}), ensureTrelloCard: async () => ({}),
  });
  const call = (body) => handler(
    new Request(`https://api.test/orders/${ORDER}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    {}, '', ORDER, { userId: 'u1', nama: 'CS' }, { waitUntil: (p) => tasks.push(p) },
  );
  return { call, journals, patches, tasks };
}

test('order selesai: jurnal HPP hanya bahan resep, jasa tidak ikut', async () => {
  const { call, journals, tasks } = setupDone();
  const r = await call({ status: 'done' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await Promise.allSettled(tasks);

  const hpp = journals.find(j => j.memo?.startsWith('HPP Penjualan'));
  assert.ok(hpp, 'jurnal HPP terbentuk');
  const line = (kode) => hpp.lines.find(l => l.coa_id === `coa-${kode}`);
  // 2 unit × (2.800 cm² ÷ 28.000 cm²/lbr × Rp 500.000) — bukan 2 × Rp 150.000 (agregat + jasa)
  assert.equal(line('5-1001').debit, 100000);
  assert.equal(line('1-1300').kredit, 100000);
});

test('order selesai: HPP resep disimpan sebagai anggaran, bertanggal saat bahan dipotong', async () => {
  const { call, patches, tasks } = setupDone({ potong: [{ created_at: '2026-10-28T09:00:00Z' }] });
  assert.equal((await call({ status: 'done' })).status, 200);
  await Promise.allSettled(tasks);
  assert.deepEqual(patches.find(p => 'hpp_anggaran' in p), { hpp_anggaran: 100000, hpp_anggaran_tanggal: '2026-10-28' });
});

test('metode periodik: order selesai tidak menjurnal HPP, pendapatan tetap', async () => {
  const { call, journals, patches, tasks } = setupDone({ settings: [{ hpp_method: 'periodic', hpp_periodic_since: '2000-01-01' }] });
  assert.equal((await call({ status: 'done' })).status, 200);
  await Promise.allSettled(tasks);
  assert.equal(journals.find(j => j.memo?.startsWith('HPP Penjualan')), undefined);
  assert.ok(journals.find(j => j.memo?.startsWith('Pengakuan Pendapatan')), 'pendapatan tetap diakui');
  assert.equal(patches.find(p => 'hpp_anggaran' in p).hpp_anggaran, 100000, 'anggaran tetap disimpan');
});

test('metode periodik yang belum mulai: order selesai masih menjurnal HPP', async () => {
  const { call, journals, tasks } = setupDone({ settings: [{ hpp_method: 'periodic', hpp_periodic_since: '2999-01-01' }] });
  assert.equal((await call({ status: 'done' })).status, 200);
  await Promise.allSettled(tasks);
  assert.ok(journals.find(j => j.memo?.startsWith('HPP Penjualan')));
});
