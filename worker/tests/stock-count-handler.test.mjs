import test from 'node:test';
import assert from 'node:assert/strict';
import { createStockCountHandler } from '../modules/stock-count-handler.js';

// Aturan: gudang menghitung, keuangan memposting — dicek di Worker, bukan di menu.
// Angka rupiah hanya untuk yang berhak melihat HPP. Jumlah stok sistem dibekukan
// saat barang pertama kali dihitung.

const SC = '11111111-1111-4111-8111-111111111111';
const MAT = '22222222-2222-4222-8222-222222222222';

// hasPermission sederhana: cocok persis atau 'all'
const hasPermission = (u, p) => !!u?.permissions && (u.permissions.includes('all') || u.permissions.includes(p));
const GUDANG = { userId: 'u-gudang', permissions: ['database:view', 'database:stock_adjust'] };
const ADMIN = { userId: 'u-admin', permissions: ['all'] };

function setup({ header = { id: SC, status: 'draft', period_end: '2026-10-31', mode: 'rutin' }, lines = [], stok = 40, rpc = {}, extra = () => null } = {}) {
  const calls = [];
  const sbFetch = async (_env, path, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, method, body, headers: options.headers || {} });
    const x = extra(path, method);
    if (x) return x;
    if (path.startsWith('/rpc/')) {
      const fn = path.slice(5);
      const r = rpc[fn];
      if (r instanceof Error) return { ok: false, status: 400, data: { message: r.message, code: r.code } };
      return { ok: true, data: r ?? [] };
    }
    if (path.startsWith('/stock_counts?id=eq.')) return { ok: true, data: header ? [header] : [] };
    if (path.startsWith('/stock_count_lines?stock_count_id=eq.') && method === 'GET') {
      if (path.includes('select=*,materials')) return { ok: true, data: lines, headers: new Headers({ 'content-range': `0-${lines.length}/${lines.length}` }) };
      return { ok: true, data: lines };
    }
    if (path.startsWith('/materials?id=in.')) return { ok: true, data: [{ id: MAT, stok_qty: stok }] };
    if (path.startsWith('/materials?ikut_opname=is.true')) return { ok: true, data: [] };
    return { ok: true, data: [] };
  };
  const handler = createStockCountHandler({
    sbFetch,
    ok: (b) => ({ status: 200, body: b }),
    err: (message, status) => ({ status, body: { error: message } }),
    respond: (b, status) => ({ status, body: b }),
    hasPermission,
  });
  const call = (method, segs, body, user = GUDANG) => handler(
    new Request(`https://api.test/${segs.filter(Boolean).join('/')}`, { method, body: body ? JSON.stringify(body) : undefined }),
    {}, '', ['stock-counts', ...segs], user,
  );
  return { call, calls };
}

test('gudang boleh menghitung, tapi tidak boleh memposting atau membatalkan', async () => {
  const { call, calls } = setup();
  assert.equal((await call('POST', [SC, 'post'])).status, 403);
  assert.equal((await call('POST', [SC, 'void'])).status, 403);
  assert.ok(!calls.some(c => c.path.startsWith('/rpc/')), 'fungsi DB tidak tersentuh');
  assert.equal((await call('PUT', [SC, 'lines'], { lines: [{ material_id: MAT, qty_fisik: 12 }] })).status, 200);
});

test('tanpa izin Database sama sekali, opname tidak bisa dibuka', async () => {
  const { call } = setup();
  assert.equal((await call('GET', [SC], null, { permissions: ['penjualan:view'] })).status, 403);
});

test('hitungan pertama membekukan stok sistem; koreksi sesudahnya tidak mengubahnya', async () => {
  const pertama = setup({ stok: 40 });
  await pertama.call('PUT', [SC, 'lines'], { lines: [{ material_id: MAT, qty_fisik: 35 }] });
  const up1 = pertama.calls.find(c => c.path.startsWith('/stock_count_lines?on_conflict')).body[0];
  assert.equal(up1.qty_sistem, 40);
  assert.equal(up1.qty_fisik, 35);
  assert.equal(up1.dihitung_oleh, 'u-gudang');

  const koreksi = setup({ stok: 33, lines: [{ material_id: MAT, qty_sistem: 40, qty_fisik: 35, dihitung_oleh: 'u-gudang', dihitung_pada: '2026-10-31T10:00:00Z' }] });
  await koreksi.call('PUT', [SC, 'lines'], { lines: [{ material_id: MAT, qty_fisik: 36 }] });
  const up2 = koreksi.calls.find(c => c.path.startsWith('/stock_count_lines?on_conflict')).body[0];
  assert.equal(up2.qty_sistem, 40, 'tetap stok saat pertama dihitung, bukan stok sekarang (33)');
  assert.equal(up2.qty_fisik, 36);
});

test('jumlah fisik negatif ditolak; opname yang sudah diposting tidak bisa diubah', async () => {
  assert.equal((await setup().call('PUT', [SC, 'lines'], { lines: [{ material_id: MAT, qty_fisik: -1 }] })).status, 400);
  const posted = setup({ header: { id: SC, status: 'posted', period_end: '2026-10-31' } });
  assert.equal((await posted.call('PUT', [SC, 'lines'], { lines: [{ material_id: MAT, qty_fisik: 1 }] })).status, 422);
});

test('nilai rupiah disembunyikan dari yang tidak berhak melihat HPP', async () => {
  const lines = [{ id: 'l1', material_id: MAT, qty_fisik: 2, harga_satuan: null, materials: { nama: 'Akrilik', stok_qty: 3, avg_cost: 1000 } }];
  const rpc = { stock_count_hitung: [{ saldo_buku: 5000, nilai_fisik: 2000, nilai_transit: 0, selisih: 3000 }], stock_in_transit: [] };
  const gudang = await setup({ lines, rpc }).call('GET', [SC]);
  assert.equal(gudang.status, 200);
  assert.equal(gudang.body.baris[0].nilai, undefined);
  assert.equal(gudang.body.pratinjau, undefined);
  assert.equal(gudang.body.baris[0].stok_sistem, 3, 'jumlah stok tetap terlihat');

  const admin = await setup({ lines, rpc }).call('GET', [SC], null, ADMIN);
  assert.equal(admin.body.baris[0].nilai, 2000);
  assert.equal(admin.body.pratinjau.selisih, 3000);
  assert.equal(admin.body.pratinjau.lawan_kode, '5-1001');
});

test('penolakan dari fungsi DB diteruskan sebagai 422 dengan pesannya', async () => {
  const e = Object.assign(new Error('Masih ada 2 bahan yang belum dihitung (isi 0 kalau memang habis)'), { code: 'P0001' });
  const r = await setup({ rpc: { post_stock_count: e } }).call('POST', [SC, 'post'], null, ADMIN);
  assert.equal(r.status, 422);
  assert.match(r.body.error, /2 bahan yang belum dihitung/);
});

test('opname baru butuh material yang ditandai; transisi hanya oleh keuangan', async () => {
  assert.equal((await setup().call('POST', [], { period_end: '2026-10-31' })).status, 422);
  assert.equal((await setup().call('POST', [], { period_end: '2026-10-31', mode: 'transisi', lawan_kode: '3-3001' })).status, 403);
  assert.equal((await setup().call('POST', [], { period_end: '31-10-2026' })).status, 400);
});

test('usulan material utama: Pareto 80%, tanpa jasa dan tanpa barang yang dibeli sebagai beban', async () => {
  const id = (n) => `33333333-3333-4333-8333-33333333333${n}`;
  const mats = [
    { id: id(1), nama: 'Akrilik', unit: 'lbr', avg_cost: 100 },
    { id: id(2), nama: 'Stiker vendor', unit: 'm2', avg_cost: 100 },
    { id: id(3), nama: 'ACP', unit: 'lbr', avg_cost: 10 },
    { id: id(4), nama: 'Lem', unit: 'pcs', avg_cost: 10 },
    { id: id(5), nama: 'Jasa Las', jenis: 'Jasa', unit: 'pcs', avg_cost: 999 },
  ];
  const extra = (path) => {
    if (path.startsWith('/materials?select=')) return { ok: true, data: mats };
    if (path.startsWith('/purchases?created_at=')) return { ok: true, data: [{ id: 'po-bb', kategori: 'bahan_baku' }, { id: 'po-sk', kategori: 'subkon' }] };
    if (path.startsWith('/purchase_items?purchase_id=in.')) return { ok: true, data: [
      { purchase_id: 'po-bb', material_id: id(1), qty: 8, unit_cost: 100 },
      { purchase_id: 'po-sk', material_id: id(2), qty: 5, unit_cost: 100 },
    ] };
    if (path.startsWith('/stok_mutasi?tipe=eq.penjualan')) return { ok: true, data: [
      { material_id: id(2), qty_delta: -4 }, { material_id: id(3), qty_delta: -15 },
      { material_id: id(4), qty_delta: -5 }, { material_id: id(5), qty_delta: -1 },
    ] };
    return null;
  };
  const r = await setup({ extra }).call('GET', ['materials'], null, ADMIN);
  assert.equal(r.status, 200);
  const by = Object.fromEntries(r.body.map(m => [m.nama, m]));
  assert.equal(by['Jasa Las'], undefined, 'jasa tidak pernah ikut opname');
  assert.equal(by['Stiker vendor'].dibeli_sebagai_beban, true);
  assert.equal(by['Stiker vendor'].usulan, false);
  assert.equal(by['Akrilik'].usulan, true, '800 dari 1.000 = 80%');
  assert.equal(by['ACP'].usulan, false);
  assert.equal(by['Akrilik'].peringkat, 1);
});
