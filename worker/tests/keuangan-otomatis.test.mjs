import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';
import { createPurchaseHandler } from '../modules/purchase-handler.js';

// Jurnal otomatis — audit keuangan 9 Okt 2026:
// - order → done di periode tertutup dulu ditolak SESUDAH status diklaim & stok
//   dipotong, jadi order tertinggal 'done' tanpa jurnal;
// - order PPN+PPh yang dibayar DPP+PPN−PPh menyisakan Uang Muka & Piutang sebesar PPh;
// - dua konfirmasi PO bersamaan membuat hutang & jurnal ganda.

const ORDER = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';
const tick = () => new Promise(r => setImmediate(r));

function setupDone({ closed = false, row: rowExtra = {}, pays = [], items } = {}) {
  const journals = [];
  const writes = [];
  const tasks = [];
  const row = { id: ORDER, status: 'picked_up', order_type: 'direct', nomor_order: 'INV-1', customer_nama: 'Toko', customer_telp: '6281234567890', ...rowExtra };
  const orderItems = items || [{ ref_id: 'm1', material_id: 'm1', qty: 1, satuan: 'pcs', harga_satuan: 1000000, hpp: 0, tipe: 'material', nama: 'Cetak' }];
  let jeSeq = 0;
  const sbFetch = async (_env, path, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (method !== 'GET') writes.push({ method, path, body });
    if (path.startsWith('/closed_periods?')) return { ok: true, data: closed ? [{ id: 'cp', period_start: '2026-10-01', period_end: '2026-10-31' }] : [] };
    if (path.startsWith('/orders?id=eq.') && method === 'PATCH') { Object.assign(row, body); return { ok: true, data: [{ ...row }] }; }
    if (path.startsWith('/orders?id=eq.')) return { ok: true, data: [{ ...row }] };
    if (path.startsWith('/order_items?')) return { ok: true, data: orderItems };
    if (path.startsWith('/order_payments?')) return { ok: true, data: pays.map(nominal => ({ nominal })) };
    if (path.startsWith('/materials?')) return { ok: true, data: [{ id: 'm1', nama: 'Cetak', jenis: 'bahan', unit: 'pcs', harga_beli: 0, avg_cost: 0 }] };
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
  const saldo = (kode) => journals.flatMap(j => j.lines).filter(l => l.coa_id === `coa-${kode}`).reduce((s, l) => s + l.debit - l.kredit, 0);
  return { call, journals, writes, tasks, row, saldo };
}

test('order selesai di periode tertutup ditolak SEBELUM status diklaim', async () => {
  const s = setupDone({ closed: true });
  const r = await s.call({ status: 'done' });
  assert.equal(r.status, 422);
  assert.equal(s.row.status, 'picked_up');
  assert.equal(s.writes.length, 0, 'tidak ada klaim status, potong stok, atau riwayat');
});

test('order PPN+PPh dibayar DPP+PPN−PPh: Uang Muka & Piutang order habis', async () => {
  // DPP 1.000.000, PPN 12% = 120.000, PPh 23 2% = 20.000 → pelanggan bayar 1.100.000
  const s = setupDone({ row: { tax_ppn: true, tax_pph: true }, pays: [1100000] });
  const r = await s.call({ status: 'done' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await Promise.allSettled(s.tasks);
  assert.ok(s.journals.find(j => j.source_type === 'order_ppn'));
  assert.ok(s.journals.find(j => j.source_type === 'order_pph'));
  // Pembayaran sudah mengkredit Uang Muka 1.100.000; jurnal order harus mendebit persis segitu
  assert.equal(s.saldo('2-1001'), 1100000);
  assert.equal(s.saldo('1-1200'), 0, 'tidak ada piutang tersisa — pelanggan sudah lunas');
  assert.equal(s.saldo('2-1003'), -120000);
  assert.equal(s.saldo('1-1400'), 20000);
});

test('order PPN+PPh belum dibayar: piutang = DPP + PPN − PPh', async () => {
  const s = setupDone({ row: { tax_ppn: true, tax_pph: true }, pays: [] });
  assert.equal((await s.call({ status: 'done' })).status, 200);
  await Promise.allSettled(s.tasks);
  assert.equal(s.saldo('1-1200'), 1100000);
  assert.equal(s.saldo('2-1001'), 0);
});

// ── Konfirmasi PO ──────────────────────────────────────────────────────────────

function setupPo({ tipe = 'credit' } = {}) {
  const po = { id: 'po1', status: 'draft', tipe, total_amount: 0, supplier_id: 's1', kategori: 'bahan_baku', order_id: null, created_at: '2026-10-09T02:00:00Z' };
  const hutang = [];
  const journals = [];
  const sbFetch = async (_env, path, options = {}) => {
    await tick(); // dua request saling menyela, seperti di produksi
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (path.startsWith('/purchases?id=eq.po1&status=eq.draft') && method === 'PATCH') {
      if (po.status !== 'draft') return { ok: true, data: [] };
      Object.assign(po, body);
      return { ok: true, data: [{ ...po }] };
    }
    if (path.startsWith('/purchases?id=eq.po1') && method === 'PATCH') { Object.assign(po, body); return { ok: true, data: [{ ...po }] }; }
    if (path.startsWith('/purchases?id=eq.po1')) return { ok: true, data: [{ ...po }] };
    if (path.startsWith('/purchase_items?')) return { ok: true, data: [{ id: 'pi1', qty: 10, unit_cost: 25000 }] };
    if (path.startsWith('/suppliers?')) return { ok: true, data: [{ nama: 'Supplier A' }] };
    if (path.startsWith('/hutang?purchase_id=')) return { ok: true, data: hutang.filter(h => h.purchase_id === 'po1') };
    if (path === '/hutang' && method === 'POST') { const h = { id: `h${hutang.length + 1}`, ...body }; hutang.push(h); return { ok: true, data: [h] }; }
    if (path.startsWith('/journal_entries?source_type=eq.purchase')) return { ok: true, data: journals.filter(j => j.source_id === 'po1') };
    if (path.startsWith('/chart_of_accounts?')) return { ok: true, data: [{ id: 'c1', kode: '1-1300' }, { id: 'c2', kode: '2-1002' }, { id: 'c3', kode: '1-1102' }] };
    if (path === '/journal_entries' && method === 'POST') { const je = { id: `je${journals.length + 1}`, ...body }; journals.push(je); return { ok: true, data: [je] }; }
    if (path === '/journal_lines' && method === 'POST') return { ok: true, data: body };
    return { ok: true, data: [] };
  };
  const handler = createPurchaseHandler({
    sbFetch,
    ok: (b) => ({ status: 200, body: b }),
    err: (message, status) => ({ status, body: { error: message } }),
    respond: (b, status) => ({ status, body: b }),
  });
  const confirm = (extra = {}) => handler(
    new Request('https://api.test/purchases/po1', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'confirmed', ...extra }) }),
    {}, '', ['purchases', 'po1'], { waitUntil: () => {} },
  );
  return { po, hutang, journals, confirm };
}

test('dua konfirmasi PO kredit bersamaan: hutang & jurnal hanya sekali', async () => {
  const s = setupPo();
  const [a, b] = await Promise.all([s.confirm(), s.confirm()]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal([a, b].filter(r => r.body.duplicate).length, 1);
  assert.equal(s.hutang.length, 1);
  assert.equal(s.journals.length, 1);
  assert.equal(s.po.status, 'confirmed');
});

test('dua konfirmasi PO cash bersamaan: jurnal hanya sekali', async () => {
  const s = setupPo({ tipe: 'cash' });
  const [a, b] = await Promise.all([s.confirm({ account_id: 'acc-bca' }), s.confirm({ account_id: 'acc-bca' })]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(s.journals.length, 1);
});
