// Bundle finance/handler.ts as CJS, then pass the bundle path to this script.
const assert = require('node:assert/strict');
const path = require('node:path');
const { createFinanceHandler } = require(path.resolve(process.argv[2]));

async function report(corrections, failCorrections = false) {
  const handler = createFinanceHandler({
    ok: data => data,
    err: message => { throw new Error(message); },
    sbFetch: async (_env, query) => {
      let data = [];
      if (query.startsWith('/orders?')) data = [{ id: 'o1', nomor_order: 'INV-TEST', updated_at: '2026-09-15' }];
      if (query.startsWith('/order_items?')) data = [{ order_id: 'o1', tipe: 'produk', qty: 1, hpp: 30000 }];
      if (query.startsWith('/order_payments?')) data = [{ order_id: 'o1', nominal: 230000 }];
      if (query.includes('source_type=eq.manual')) {
        assert(query.includes('source_id=in.(o1)'));
        assert(query.includes('tanggal=lte.2026-09-30T23:59:59'));
        return { ok: !failCorrections, data: corrections };
      }
      return { ok: true, data };
    },
  });
  return handler(new Request('https://test/finance/pl-orders?from=2026-09-01&to=2026-09-30'), {}, '', 'pl-orders');
}

(async () => {
  const line = (tipe, debit, kredit) => ({ chart_of_accounts: { tipe }, debit, kredit });
  const original = await report([]);
  assert.equal(original.totalPendapatan, 230000);
  const refund = await report([{ source_id: 'o1', journal_lines: [line('revenue', 50000, 0), line('asset', 0, 50000)] }]);
  assert.equal(refund.totalPendapatan, 180000);
  assert.equal(refund.totalHpp, original.totalHpp);
  assert.equal(refund.totalLabaKotor, original.totalLabaKotor - 50000);
  assert.equal(refund.orders[0].marginPct, refund.orders[0].labaKotor / 180000 * 100);
  const equity = await report([{ source_id: 'o1', journal_lines: [line('equity', 50000, 0), line('asset', 0, 50000)] }]);
  assert.equal(equity.totalPendapatan, original.totalPendapatan);
  const credit = await report([{ source_id: 'o1', journal_lines: [line('revenue', 0, 10000)] }]);
  assert.equal(credit.totalPendapatan, 240000);
  await assert.rejects(report([], true), /Gagal memuat koreksi/);
  console.log('PASS: linked refund, unchanged HPP, non-revenue ignored, credit correction, query failure');
})().catch(error => { console.error(error); process.exitCode = 1; });
