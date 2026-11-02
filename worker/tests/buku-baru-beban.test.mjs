import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';
import { createStockCountHandler } from '../modules/stock-count-handler.js';
import { getHppMethod, isBebanOn, tanpaJurnalBahanOrder, coaPembelianBahan } from '../modules/hpp-method.js';
import { postPurchaseJournal, findMissingJournals } from '../modules/journal-repost.js';
import { simpanPengaturanHpp } from '../modules/finance/hpp-periodik.ts';

// Buku baru 1 Nov 2026 (pemilik 2 Nov 2026): jurnal sebelum 1 Nov diarsip, Agt–Okt ditutup,
// bahan baku dibebankan saat dibeli (settings.hpp_method = 'beban') — tanpa HPP per order dan
// tanpa persediaan di buku. Data sintetis.

const BEBAN = { method: 'beban', since: '2026-11-01' };
const ORDER = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';
const tick = () => new Promise(r => setImmediate(r));

function coaRoute(path) {
  if (!path.startsWith('/chart_of_accounts?kode=in.(')) return null;
  const kodes = decodeURIComponent(path.match(/in\.\(([^)]*)\)/)[1]).split(',');
  return { ok: true, data: kodes.map(kode => ({ id: `coa-${kode}`, kode })) };
}

test('metode beban: dibaca dari settings, berlaku mulai tanggalnya', async () => {
  const sbFetch = async () => ({ ok: true, data: [{ hpp_method: 'beban', hpp_periodic_since: '2026-11-01' }] });
  const m = await getHppMethod(sbFetch, {});
  assert.deepEqual(m, BEBAN);
  assert.equal(isBebanOn(m, '2026-10-31'), false);
  assert.equal(isBebanOn(m, '2026-11-01'), true);
  assert.equal(tanpaJurnalBahanOrder(m, '2026-11-02'), true);
  assert.equal(tanpaJurnalBahanOrder({ method: 'periodic', since: '2026-11-01' }, '2026-11-02'), true, 'periodik juga tanpa HPP per order');
  assert.equal(tanpaJurnalBahanOrder({ method: 'perpetual', since: null }, '2026-11-02'), false);
  assert.equal(coaPembelianBahan(m, '2026-11-02'), '5-1002');
  assert.equal(coaPembelianBahan(m, '2026-10-31'), '1-1300');
  // Tanpa tanggal mulai = perpetual (CHECK di DB mewajibkannya)
  const tanpaSejak = async () => ({ ok: true, data: [{ hpp_method: 'beban', hpp_periodic_since: null }] });
  assert.equal((await getHppMethod(tanpaSejak, {})).method, 'perpetual');
});

function purchaseDb(method) {
  const journals = [];
  const sbFetch = async (_env, path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    if (path.startsWith('/settings?')) return { ok: true, data: [method] };
    if (path.startsWith('/chart_of_accounts?linked_account_id=')) return { ok: true, data: [{ kode: '1-1102' }] };
    const coa = coaRoute(path); if (coa) return coa;
    if (path === '/journal_entries' && options.method === 'POST') { journals.push({ ...body, lines: [] }); return { ok: true, data: [{ id: `je-${journals.length}` }] }; }
    if (path === '/journal_lines' && options.method === 'POST') { journals.at(-1).lines.push(...body); return { ok: true, data: body }; }
    return { ok: true, data: [] };
  };
  return { sbFetch, journals };
}

test('pembelian bahan baku metode beban → Dr 5-1002, bukan persediaan', async () => {
  const purchase = { id: '11111111-1111-4111-8111-111111111111', tipe: 'cash', kategori: 'bahan_baku', created_at: '2026-11-02T03:00:00Z' };
  const beban = purchaseDb({ hpp_method: 'beban', hpp_periodic_since: '2026-11-01' });
  await postPurchaseJournal(beban.sbFetch, {}, { purchase, totalAmount: 750000, supplierNama: 'Toko Akrilik', accountId: 'acc', tanggal: '2026-11-02' });
  const debit = beban.journals[0].lines.find(l => l.debit > 0);
  assert.equal(debit.coa_id, 'coa-5-1002');
  assert.equal(debit.debit, 750000);

  // Sebelum tanggal mulai (dan metode lama) tetap persediaan
  const lama = purchaseDb({ hpp_method: 'perpetual', hpp_periodic_since: null });
  await postPurchaseJournal(lama.sbFetch, {}, { purchase, totalAmount: 750000, supplierNama: 'Toko Akrilik', accountId: 'acc', tanggal: '2026-11-02' });
  assert.equal(lama.journals[0].lines.find(l => l.debit > 0).coa_id, 'coa-1-1300');

  // Kategori lain tidak berubah
  const penolong = purchaseDb({ hpp_method: 'beban', hpp_periodic_since: '2026-11-01' });
  await postPurchaseJournal(penolong.sbFetch, {}, { purchase: { ...purchase, kategori: 'bahan_penolong' }, totalAmount: 1000, supplierNama: 'X', accountId: 'acc', tanggal: '2026-11-02' });
  assert.equal(penolong.journals[0].lines.find(l => l.debit > 0).coa_id, 'coa-5-2003');
});

function setupDone({ settings, closed = null, row: rowExtra = {}, timelineDone = null } = {}) {
  const journals = [];
  const tasks = [];
  const row = { id: ORDER, status: 'picked_up', order_type: 'direct', nomor_order: 'INV-1', customer_nama: 'Toko', customer_telp: '6281234567890', ...rowExtra };
  let jeSeq = 0;
  const sbFetch = async (_env, path, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (path.startsWith('/closed_periods?')) return { ok: true, data: closed ? [closed] : [] };
    if (path.startsWith('/settings?')) return { ok: true, data: [settings] };
    if (path.startsWith('/order_timeline?') && method === 'GET') return { ok: true, data: timelineDone ? [{ created_at: timelineDone }] : [] };
    if (path.startsWith('/orders?id=eq.') && method === 'PATCH') { Object.assign(row, body); return { ok: true, data: [{ ...row }] }; }
    if (path.startsWith('/orders?id=eq.')) return { ok: true, data: [{ ...row }] };
    if (path.startsWith('/order_items?')) return { ok: true, data: [{ ref_id: 'm1', material_id: 'm1', qty: 2, satuan: 'pcs', harga_satuan: 500000, hpp: 60000, tipe: 'material', nama: 'Akrilik' }] };
    if (path.startsWith('/order_payments?')) return { ok: true, data: [{ nominal: 1000000 }] };
    if (path.startsWith('/materials?')) return { ok: true, data: [{ id: 'm1', nama: 'Akrilik', jenis: 'bahan', unit: 'pcs', harga_beli: 60000, avg_cost: 60000 }] };
    const coa = coaRoute(path); if (coa) return coa;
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
  const memo = () => journals.map(j => j.memo);
  return { call, journals, tasks, row, memo };
}

test('order selesai metode beban: pendapatan dijurnal, HPP per order tidak', async () => {
  const perpetual = setupDone({ settings: { hpp_method: 'perpetual', hpp_periodic_since: null } });
  assert.equal((await perpetual.call({ status: 'done' })).status, 200);
  await Promise.all(perpetual.tasks); await tick();
  assert.ok(perpetual.memo().some(m => /^HPP Penjualan/.test(m)), `kontrol: perpetual menjurnal HPP — ${perpetual.memo()}`);

  const beban = setupDone({ settings: { hpp_method: 'beban', hpp_periodic_since: '2026-11-01' } });
  assert.equal((await beban.call({ status: 'done' })).status, 200);
  await Promise.all(beban.tasks); await tick();
  assert.ok(beban.memo().some(m => /^Pengakuan Pendapatan/.test(m)), beban.memo().join(' | '));
  assert.ok(!beban.memo().some(m => /^HPP/.test(m)), `tanpa HPP: ${beban.memo()}`);
  assert.ok(!beban.journals.flatMap(j => j.lines).some(l => l.coa_id === 'coa-1-1300'), 'persediaan tidak disentuh');
});

test('repost jurnal order yang selesai di periode tertutup/diarsip ditolak', async () => {
  const s = setupDone({
    settings: { hpp_method: 'beban', hpp_periodic_since: '2026-11-01' },
    row: { status: 'done' },
    timelineDone: '2026-10-20T03:00:00Z',
    closed: { period_start: '2026-10-01', period_end: '2026-10-31' },
  });
  const res = await s.call({ repost_journals: true });
  assert.equal(res.status, 422);
  assert.match(res.body.error, /selesai 2026-10-20.*ditutup/);
  await Promise.all(s.tasks);
  assert.equal(s.journals.length, 0);
});

test('cari jurnal hilang: transaksi di periode tertutup (diarsip) tidak dianggap hilang', async () => {
  const OKT = 'aaaaaaaa-0000-4000-8000-000000000001';
  const NOV = 'aaaaaaaa-0000-4000-8000-000000000002';
  const sbFetch = async (_env, path) => {
    const data =
      path.startsWith('/order_payments?') ? [
        { id: 'p-okt', order_id: OKT, tanggal: '2026-10-15', created_at: '2026-10-15T03:00:00Z', nominal: 100000 },
        { id: 'p-nov', order_id: NOV, tanggal: '2026-11-02', created_at: '2026-11-02T03:00:00Z', nominal: 100000 },
      ]
      : path.startsWith('/purchases?') ? [{ id: 'po-okt', created_at: '2026-10-30T20:00:00Z' }, { id: 'po-nov', created_at: '2026-10-31T18:00:00Z' }] // 01.00 WIB 1 Nov
      : path.startsWith('/account_transfers?') ? [{ id: 't-okt', tanggal: '2026-10-31' }]
      : path.startsWith('/orders?') ? [{ id: OKT, updated_at: '2026-11-02T03:00:00Z' }, { id: NOV, updated_at: '2026-11-02T03:00:00Z' }]
      : path.startsWith('/closed_periods?') ? [{ period_start: '2026-08-01', period_end: '2026-10-31' }]
      : path.startsWith('/order_timeline?') ? [{ order_id: OKT, created_at: '2026-10-20T03:00:00Z' }, { order_id: NOV, created_at: '2026-11-02T03:00:00Z' }]
      : path.startsWith('/order_items?') ? [{ order_id: OKT, qty: 1, harga_satuan: 100000 }, { order_id: NOV, qty: 1, harga_satuan: 100000 }]
      : [];
    return { ok: true, status: 200, headers: new Headers(), data };
  };
  const m = await findMissingJournals(sbFetch, {});
  assert.deepEqual(m.order_payment.map(p => p.id), ['p-nov']);
  assert.deepEqual(m.purchase.map(p => p.id), ['po-nov'], 'tanggal WIB, bukan UTC');
  assert.deepEqual(m.transfer, []);
  assert.deepEqual(m.order_done.map(o => o.id), [NOV], 'order selesai Oktober (diedit November) tetap dilewati');
});

test('metode beban: opname tidak bisa diposting, saklar metode tidak bisa diubah dari aplikasi', async () => {
  const writes = [];
  const sbFetch = async (_env, path, options = {}) => {
    if (options.method && options.method !== 'GET') writes.push(path);
    if (path.startsWith('/settings?')) return { ok: true, data: [{ hpp_method: 'beban', hpp_periodic_since: '2026-11-01' }] };
    if (path.startsWith('/stock_counts?id=eq.')) return { ok: true, data: [{ period_end: '2026-11-30' }] };
    return { ok: true, data: [] };
  };
  const handle = createStockCountHandler({
    sbFetch,
    ok: (b) => ({ status: 200, body: b }),
    err: (message, status) => ({ status, body: { error: message } }),
    respond: (b, status) => ({ status, body: b }),
    hasPermission: () => true,
  });
  const res = await handle(new Request('https://api.test/stock-counts/5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c/post', { method: 'POST' }), {}, '', ['stock-counts', '5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c', 'post'], { permissions: ['all'] });
  assert.equal(res.status, 422, JSON.stringify(res.body));
  assert.match(res.body.error, /dibebankan saat dibeli/);
  assert.ok(!writes.some(p => p.includes('post_stock_count')), 'RPC posting tidak dipanggil');

  const saklar = await simpanPengaturanHpp(sbFetch, {}, { method: 'perpetual' });
  assert.equal(saklar.ok, false);
  assert.equal(saklar.status, 422);
  assert.ok(!writes.some(p => p.startsWith('/settings')), 'settings tidak diubah');
});
