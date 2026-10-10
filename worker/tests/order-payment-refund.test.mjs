import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';
import { createOrderPaymentHandler } from '../modules/order-payment-handler.js';

// Refund = baris order_payments tipe 'refund' bernilai negatif, dijurnal
// Dr Uang Muka / Cr kas-bank. Hapus pembayaran dijaga: order selesai, periode
// tertutup, dan total bersih yang jadi negatif ditolak.

const coaId = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;
const ORDER = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';
const CS = { userId: 'u-cs', permissions: ['penjualan', 'keuangan'] };
const KASIR = { userId: 'u-k', permissions: ['penjualan:payments'] };   // input bayar, tanpa refund
const REFUNDER = { userId: 'u-r', permissions: ['penjualan:refund'] };

function setup({ status = 'confirmed', pays = [], failOn, refundSiap = true } = {}) {
  const tables = {
    orders: [{ id: ORDER, nomor_order: 'INV-20261001-001', status, order_type: 'direct' }],
    order_items: [{ id: 'it1', order_id: ORDER, qty: 1, harga_satuan: 500000 }],
    order_payments: [],
    journal_entries: [], journal_lines: [], closed_periods: [],
    chart_of_accounts: ['1-1101', '1-1102', '1-1200', '2-1001', '4-1003'].map(kode => ({
      id: coaId(kode), kode, linked_account_id: kode === '1-1102' ? 'acc-bca' : null,
    })),
  };
  const emu = createPostgrestEmulator({
    tables,
    failOn,
    relations: { journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } } },
    cascades: { journal_entries: [['journal_lines', 'journal_entry_id']] },
    beforeWrite: ({ table, row }) => {
      const tolak = (m) => { throw Object.assign(new Error(m), { code: '23514' }); };
      if (table === 'order_payments') {
        const tipeOk = ['dp', 'pelunasan', 'lunas', ...(refundSiap ? ['refund'] : [])];
        if (!tipeOk.includes(row.tipe)) tolak('order_payments_tipe_check');
        if (refundSiap && (row.tipe === 'refund') !== (Number(row.nominal) < 0)) tolak('order_payments_nominal_tanda_check');
      }
      if (table === 'journal_lines' && (row.debit < 0 || row.kredit < 0)) tolak('journal_lines_debit_check');
    },
  });
  // Pembayaran yang sudah ada + jurnalnya (Dr BCA / Cr Uang Muka)
  let n = 0;
  for (const p of pays) {
    const id = `pay-${++n}`;
    tables.order_payments.push({ id, order_id: ORDER, tipe: p.tipe || 'dp', nominal: p.nominal, created_at: p.at || '2026-09-10T03:00:00Z', tanggal: p.at || '2026-09-10T03:00:00Z' });
    const je = `je-${n}`;
    tables.journal_entries.push({ id: je, tanggal: '2026-09-10', source_type: 'order_payment', source_id: id, memo: `DP - INV` });
    tables.journal_lines.push(
      { id: `${je}-d`, journal_entry_id: je, coa_id: coaId('1-1102'), debit: p.nominal, kredit: 0 },
      { id: `${je}-k`, journal_entry_id: je, coa_id: coaId(p.lawan || '2-1001'), debit: 0, kredit: p.nominal },
    );
  }
  const handler = createOrderPaymentHandler({
    sbFetch: emu.sbFetch,
    ok: (data) => ({ status: 200, data }),
    err: (message, status) => ({ status, data: { error: message } }),
    respond: (data, status) => ({ status, data }),
    hasPermission: () => true,
  });
  const call = (method, { body, query = '', user = CS } = {}) => handler(
    new Request(`https://api.test/orders/${ORDER}/payments${query}`, body === undefined ? { method } : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    {}, '', ORDER, { waitUntil: () => {} }, user,
  );
  const saldo = (kode) => tables.journal_lines.filter(l => l.coa_id === coaId(kode)).reduce((s, l) => s + l.debit - l.kredit, 0);
  return { tables, call, saldo };
}

test('refund order yang belum selesai: baris negatif + jurnal Dr Uang Muka / Cr bank', async () => {
  const s = setup({ pays: [{ nominal: 300000 }] });
  const r = await s.call('POST', { body: { tipe: 'refund', nominal: 100000, account_id: 'acc-bca', catatan: 'batal sebagian' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.tipe, 'refund');
  assert.equal(r.data.nominal, -100000);
  assert.equal(s.saldo('2-1001'), -200000, 'uang muka tersisa 200 rb (saldo kredit)');
  assert.equal(s.saldo('1-1102'), 200000, 'bank berkurang 100 rb');
  const je = s.tables.journal_entries.find(j => j.source_id === r.data.id);
  assert.match(je.memo, /^Refund - INV-20261001-001/);
});

test('refund melebihi uang yang diterima ditolak', async () => {
  const s = setup({ pays: [{ nominal: 300000 }] });
  const r = await s.call('POST', { body: { tipe: 'refund', nominal: 300001, account_id: 'acc-bca' } });
  assert.equal(r.status, 422);
  assert.equal(s.tables.order_payments.length, 1);
});

test('refund butuh izin eksak penjualan:refund dan akun asal uang', async () => {
  const s = setup({ pays: [{ nominal: 300000 }] });
  assert.equal((await s.call('POST', { body: { tipe: 'refund', nominal: 1000, account_id: 'acc-bca' }, user: KASIR })).status, 403);
  assert.equal((await s.call('POST', { body: { tipe: 'refund', nominal: 1000 }, user: REFUNDER })).status, 422);
  assert.equal((await s.call('POST', { body: { tipe: 'refund', nominal: 1000, account_id: 'acc-bca' }, user: REFUNDER })).status, 201);
  // input bayar biasa tetap bisa untuk kasir
  assert.equal((await s.call('POST', { body: { tipe: 'pelunasan', nominal: 1000, account_id: 'acc-bca' }, user: KASIR })).status, 201);
  assert.equal((await s.call('POST', { body: { tipe: 'pelunasan', nominal: 1000 }, user: REFUNDER })).status, 403);
});

test('order selesai: refund hanya kelebihan bayar yang tersisa di Uang Muka', async () => {
  // Order 500 rb dibayar 520 rb; jurnal pendapatan memakai 500 rb uang muka → sisa 20 rb
  const s = setup({ status: 'done', pays: [{ nominal: 520000 }] });
  s.tables.journal_entries.push({ id: 'je-done', tanggal: '2026-09-20', source_type: 'order_done', source_id: ORDER, memo: 'Pengakuan Pendapatan — INV' });
  s.tables.journal_lines.push(
    { id: 'jd-1', journal_entry_id: 'je-done', coa_id: coaId('2-1001'), debit: 500000, kredit: 0 },
    { id: 'jd-2', journal_entry_id: 'je-done', coa_id: coaId('4-1003'), debit: 0, kredit: 500000 },
  );
  const lebih = await s.call('POST', { body: { tipe: 'refund', nominal: 20001, account_id: 'acc-bca' } });
  assert.equal(lebih.status, 422);
  assert.match(lebih.data.error, /kelebihan bayar/);
  assert.equal((await s.call('POST', { body: { tipe: 'refund', nominal: 20000, account_id: 'acc-bca' } })).status, 201);
  assert.equal(s.saldo('2-1001'), 0);
});

test('jurnal refund gagal → baris refund dibatalkan (tidak ada uang keluar tanpa jurnal)', async () => {
  const s = setup({ pays: [{ nominal: 300000 }], failOn: (method, path) => method === 'POST' && path === '/journal_lines' });
  const r = await s.call('POST', { body: { tipe: 'refund', nominal: 50000, account_id: 'acc-bca' } });
  assert.equal(r.status, 500);
  assert.equal(s.tables.order_payments.length, 1);
  assert.equal(s.tables.journal_entries.length, 1, 'header jurnal yang gagal ikut dibersihkan');
});

test('DB belum dimigrasi (CHECK tipe) → pesan jelas, bukan 500 polos', async () => {
  const s = setup({ pays: [{ nominal: 300000 }], refundSiap: false });
  const r = await s.call('POST', { body: { tipe: 'refund', nominal: 50000, account_id: 'acc-bca' } });
  assert.equal(r.status, 503);
  assert.match(r.data.error, /migrasi order_payments_refund/);
});

test('hapus pembayaran: order selesai ditolak, refund boleh dibatalkan', async () => {
  const s = setup({ status: 'done', pays: [{ nominal: 520000 }, { tipe: 'refund', nominal: -20000 }] });
  const tolak = await s.call('DELETE', { query: '?id=pay-1' });
  assert.equal(tolak.status, 422);
  assert.match(tolak.data.error, /Refund/);
  assert.equal((await s.call('DELETE', { query: '?id=pay-2' })).status, 200);
  assert.deepEqual(s.tables.order_payments.map(p => p.id), ['pay-1']);
  assert.equal(s.tables.journal_entries.some(j => j.source_id === 'pay-2'), false);
});

test('hapus pembayaran: periode tertutup, total negatif, dan id order lain ditolak', async () => {
  const s = setup({ pays: [{ nominal: 100000 }, { nominal: 50000 }, { tipe: 'refund', nominal: -120000 }] });
  s.tables.closed_periods.push({ id: 'cp', period_start: '2026-08-01', period_end: '2026-08-31' });
  const negatif = await s.call('DELETE', { query: '?id=pay-1' });
  assert.equal(negatif.status, 422, 'tanpa DP 100 rb, refund 120 rb melebihi 50 rb');
  assert.equal((await s.call('DELETE', { query: '?id=pay-lain' })).status, 404);

  const t = setup({ pays: [{ nominal: 100000, at: '2026-08-15T03:00:00Z' }] });
  t.tables.closed_periods.push({ id: 'cp', period_start: '2026-08-01', period_end: '2026-08-31' });
  assert.equal((await t.call('DELETE', { query: '?id=pay-1' })).status, 422);
  assert.equal(t.tables.order_payments.length, 1);
});

test('hapus pembayaran: jurnal gagal dihapus → pembayaran tetap ada', async () => {
  const s = setup({ pays: [{ nominal: 100000 }], failOn: (method, path) => method === 'DELETE' && path.startsWith('/journal_entries') });
  assert.equal((await s.call('DELETE', { query: '?id=pay-1' })).status, 500);
  assert.equal(s.tables.order_payments.length, 1);
});
