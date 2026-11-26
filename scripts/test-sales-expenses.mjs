import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { buildSalesExpensesReport, bulanPeriodik, fetchSalesExpensesReport, validScreeningPeriod } from '../worker/modules/finance/sales-expenses.ts';

const period = { from: '2026-09-01', to: '2026-09-18' };
let sequence = 0;
const line = (kode, tipe, debit, kredit = 0, nama = kode) => ({
  id: `line-${++sequence}`, debit, kredit, keterangan: null,
  chart_of_accounts: { kode, nama, tipe, is_header: false },
});
const journal = (lines, source_type = 'manual') => ({
  id: `je-${++sequence}`, nomor: `JE-${sequence}`, tanggal: period.from,
  memo: 'test', source_type, source_id: null, journal_lines: lines,
});
const source = [
  journal([line('4-1003', 'revenue', 0, 1000)]),
  journal([line('4-1004', 'revenue', 0, 500)]),
  journal([line('4-1005', 'revenue', 20)]),
  journal([line('4-1001', 'revenue', 10)]),
  journal([line('4-9001', 'revenue', 30)]),
  journal([line('5-1002', 'expense', 100)]),
  journal([line('5-2004', 'expense', 200)]),
  journal([line('1-1300', 'asset', 300), line('1-1101', 'asset', 0, 300)], 'purchase'),
  journal([line('1-1300', 'asset', 0, 50), line('1-1101', 'asset', 50)], 'purchase'),
  journal([line('1-1300', 'asset', 900), line('2-1002', 'liability', 0, 900)], 'purchase'),
  journal([line('5-1001', 'expense', 900), line('1-1300', 'asset', 0, 900)], 'order_done'),
  journal([line('5-1001', 'expense', 100), line('1-1101', 'asset', 0, 100)]),
  journal([line('5-3001', 'expense', 40)]),
  journal([line('5-3001', 'expense', 0, 60)]),
  journal([line('2-1002', 'liability', 400), line('1-1101', 'asset', 0, 400)], 'hutang_payment'),
  journal([line('4-1003', 'revenue', 1000), line('5-2004', 'expense', 0, 200)], 'closing'),
  journal([line('5-1002', 'expense', 777)], 'opening_balance'),
];
const report = buildSalesExpensesReport(period, source);
assert.equal(report.pendapatan, 1470);
// Jurnal manual ke 5-1001 (dibayar kas) adalah belanja nyata dan dihitung;
// yang dibuang hanya HPP resep per order (order_done).
assert.equal(report.totalBeban, 630);
assert.equal(report.labaBersih, 840);
assert.equal(report.nonpenjualan, -30);
assert.equal(report.hasilSetelahPenyesuaian, 810);
assert.equal(report.hppDikecualikan, 900);
assert.equal(report.akun.find(a => a.kode === 'BB-MAT').nilai, 650);
assert.deepEqual(report.akun.find(a => a.kode === 'BB-MAT').kodeSumber.sort(), ['1-1300', '5-1001', '5-1002', '5-2004']);
assert(!report.transaksi.some(t => t.kodeSumber === '5-1001' && t.sourceType === 'order_done'));
assert.equal(report.transaksi.filter(t => t.kode === 'BB-MAT').length, 5);
assert.deepEqual(report.bulanTanpaOpname, []);
assert.equal(report.periodikSejak, null);

// Metode periodik: sejak tanggal mulai, biaya bahan = HPP opname; pembelian
// tunai 1-1300 tidak dihitung lagi. Sebelum tanggal mulai tetap aturan lama.
{
  const j = (tanggal, lines, source_type) => ({ ...journal(lines, source_type), tanggal });
  const periodSource = [
    j('2026-10-20', [line('1-1300', 'asset', 300), line('1-1101', 'asset', 0, 300)], 'purchase'),
    j('2026-10-31', [line('5-1001', 'expense', 999), line('1-1300', 'asset', 0, 999)], 'stock_count'),
    j('2026-11-05', [line('1-1300', 'asset', 400), line('1-1101', 'asset', 0, 400)], 'purchase'),
    j('2026-11-10', [line('5-1001', 'expense', 50), line('1-1300', 'asset', 0, 50)], 'order_done'),
    j('2026-11-30', [line('5-1001', 'expense', 700), line('1-1300', 'asset', 0, 700)], 'stock_count'),
  ];
  const p = { from: '2026-10-01', to: '2026-11-30' };
  const r = buildSalesExpensesReport(p, periodSource, { periodicSince: '2026-11-01', bulanTanpaOpname: [] });
  const bahan = r.transaksi.filter(t => t.kode === 'BB-MAT');
  assert.deepEqual(bahan.map(t => [t.tanggal, t.kodeSumber, t.nilai]), [
    ['2026-10-20', '1-1300', 300],   // perpetual: pembelian tunai
    ['2026-11-10', '5-1001', 50],    // periodik: HPP per order hari transisi ikut
    ['2026-11-30', '5-1001', 700],   // periodik: HPP dari opname
  ]);
  assert.equal(r.hppDikecualikan, 999, 'opname di masa perpetual dibuang; pembelian November tidak dihitung');
  assert.equal(r.periodikSejak, '2026-11-01');
  assert.deepEqual(bulanPeriodik(p, '2026-11-01'), ['2026-11']);
  assert.deepEqual(bulanPeriodik({ from: '2026-11-15', to: '2027-02-03' }, '2026-11-01'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(bulanPeriodik(p, null), []);
}
assert.equal(report.transaksi.filter(t => t.kelompok === 'Expenses').reduce((sum, t) => sum + t.nilai, 0), report.totalBeban);
assert.deepEqual(source[5].journal_lines[0].chart_of_accounts.kode, '5-1002');
assert.equal(validScreeningPeriod(period), true);
for (const invalid of [
  { from: '2026-09-19', to: period.to },
  { from: '2026-02-30', to: period.to },
  { from: '2026-9-01', to: period.to },
  { from: 'invalid', to: period.to },
]) assert.equal(validScreeningPeriod(invalid), false);
assert.throws(() => buildSalesExpensesReport(period, [journal([{ ...line('5-2004', 'expense', 1), chart_of_accounts: null }])]), /tidak ditemukan/);
assert.throws(() => buildSalesExpensesReport(period, [journal([line('5-2004', 'expense', 'bad')])]), /tidak valid/);

const paths = [];
const paginated = await fetchSalesExpensesReport(async (_env, path) => {
  if (path.startsWith('/settings')) return { ok: true, data: [{ hpp_method: 'perpetual' }] };
  paths.push(path);
  return { ok: true, data: path.endsWith('offset=0')
    ? Array.from({ length: 500 }, () => journal([line('5-2004', 'expense', 1)]))
    : [journal([line('5-1002', 'expense', 2)])] };
}, {}, period);
assert.equal(paginated.totalBeban, 502);
assert.equal(paths.length, 2);
assert(paths[0].includes('tanggal=lte.2026-09-18T23:59:59'));
assert(paths[1].endsWith('offset=500'));
await assert.rejects(fetchSalesExpensesReport(async () => ({ ok: false, data: [] }), {}, period), /Gagal/);

// Periodik: bulan tanpa opname terposting ditandai supaya laba bulan berjalan
// tidak terbaca lengkap.
{
  const r = await fetchSalesExpensesReport(async (_env, path) => {
    if (path.startsWith('/settings')) return { ok: true, data: [{ hpp_method: 'periodic', hpp_periodic_since: '2026-11-01' }] };
    if (path.startsWith('/stock_counts')) return { ok: true, data: [{ period_end: '2026-11-30' }] };
    return { ok: true, data: [] };
  }, {}, { from: '2026-11-01', to: '2026-12-15' });
  assert.deepEqual(r.bulanTanpaOpname, ['2026-12']);
  assert.equal(r.periodikSejak, '2026-11-01');
}

// Test the classic-script render/export contract without booting the whole app.
const elements = new Map();
const context = vm.createContext({
  _finData: report,
  document: { getElementById: id => elements.get(id) },
  esc: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  finRp: value => 'Rp ' + Number(value).toLocaleString('id-ID'),
});
vm.runInContext(await fs.readFile(new URL('../frontend/modules/pages/finance-sales-expenses.js', import.meta.url), 'utf8'), context);
assert(vm.runInContext('rFinSalesExpenses(_finData)', context).includes('Bahan Baku dan Material'));
elements.set('sales-expense-category', { value: 'BB-MAT' });
elements.set('sales-expense-search', { value: '5-2004' });
const target = { innerHTML: '' };
elements.set('sales-expense-transactions', target);
vm.runInContext('rSalesExpenseTransactions()', context);
assert(target.innerHTML.includes('1 baris transaksi'));
assert(!target.innerHTML.includes('5-1002'));

const dashRequests = [];
const dashElements = new Map(['d-omzet', 'd-laba', 'd-omzet-sub', 'd-laba-sub'].map(id => [id, { textContent: '', style: {} }]));
const dashContext = vm.createContext({
  document: { getElementById: id => dashElements.get(id) },
  api: async (_method, path) => {
    dashRequests.push(path);
    return path.includes('sales-expenses') ? { pendapatan: 100, labaBersih: -50 } : { months: [] };
  },
  idrK: value => String(value),
  AppChartTheme: { categorical: () => '#000' },
  // dashboard.js (tampilan HP, PR #95) membaca media query saat dimuat; layar lebar di tes ini.
  window: { matchMedia: () => ({ matches: false, addEventListener() {} }) },
});
vm.runInContext(await fs.readFile(new URL('../frontend/modules/pages/dashboard.js', import.meta.url), 'utf8'), dashContext);
vm.runInContext('drawDashArea = () => {}; drawDashCashflow = () => {};', dashContext);
await vm.runInContext('rDashFinance()', dashContext);
assert(dashRequests.some(path => path.includes('/finance/sales-expenses?')));
assert.equal(dashElements.get('d-omzet').textContent, '100');
assert.equal(dashElements.get('d-laba').textContent, '-50');

if (process.argv.includes('--september-snapshot')) {
  const dir = new URL('../outputs/september-2026-0918/', import.meta.url);
  const data = JSON.parse(await fs.readFile(new URL('source.json', dir)));
  const purchases = JSON.parse(await fs.readFile(new URL('raw-material-purchases.json', dir)));
  const journals = new Map();
  for (const row of data.detail) {
    if (!journals.has(row.nomor)) journals.set(row.nomor, {
      ...journal([], row.source_type), nomor: row.nomor, tanggal: row.tanggal, memo: row.memo,
    });
    journals.get(row.nomor).journal_lines.push(line(row.kode, row.tipe, row.debit, row.kredit, row.nama));
  }
  for (const row of purchases.pembelian) journals.set(row.nomor, {
    ...journal([
      line('1-1300', 'asset', row.debit, row.kredit, 'Persediaan Bahan Baku'),
      line('1-1101', 'asset', row.kredit, row.debit),
    ], 'purchase'), nomor: row.nomor, tanggal: row.tanggal, memo: row.memo,
  });
  const snapshot = buildSalesExpensesReport(period, [...journals.values()]);
  assert.equal(snapshot.pendapatan, 32271001);
  assert.equal(snapshot.totalBeban, 23873352);
  assert.equal(snapshot.labaBersih, 8397649);
  assert.equal(snapshot.hasilSetelahPenyesuaian, 8127649);
  assert.equal(snapshot.akun.find(a => a.kode === 'BB-MAT').nilai, 15804553);
  assert.equal(snapshot.transaksi.length, 205);
  assert.equal(snapshot.transaksi.filter(t => t.kode === 'BB-MAT').length, 31);
  console.log('September snapshot matches Excel: sales 32,271,001; expenses 23,873,352; net 8,397,649; BB-MAT 15,804,553.');
}
console.log('sales-expenses: classification, reversals, exclusions, pagination, validation, search: OK');
