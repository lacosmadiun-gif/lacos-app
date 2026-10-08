import test from 'node:test';
import assert from 'node:assert/strict';
import { simpanPengaturanHpp, cekOpnameTutupPeriode, rasioBahan, hariSebelum } from '../modules/finance/hpp-periodik.ts';

// Aturan: periodik hanya boleh dimulai sehari sesudah opname terposting (saldo
// awal persediaan); bulan periodik tidak bisa ditutup diam-diam tanpa opname;
// rasio bahan hanya dihitung untuk bulan yang sudah diopname.

function fakeSb(routes) {
  const calls = [];
  const sbFetch = async (_env, path, options = {}) => {
    calls.push({ path, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    for (const [prefix, data] of routes) if (path.startsWith(prefix)) return { ok: true, data: typeof data === 'function' ? data(path) : data };
    return { ok: true, data: [] };
  };
  return { sbFetch, calls };
}

test('hariSebelum melewati batas bulan dan tahun', () => {
  assert.equal(hariSebelum('2026-11-01'), '2026-10-31');
  assert.equal(hariSebelum('2027-01-01'), '2026-12-31');
});

test('mulai periodik tanpa opname saldo awal ditolak', async () => {
  const { sbFetch, calls } = fakeSb([['/stock_counts?status=eq.posted&period_end=eq.', []]]);
  const r = await simpanPengaturanHpp(sbFetch, {}, { method: 'periodic', since: '2026-11-01' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 422);
  assert.match(r.error, /opname terposting per 2026-10-31/);
  assert.ok(!calls.some(c => c.method === 'PATCH'), 'settings tidak berubah');
});

test('mulai periodik sehari sesudah opname transisi diterima', async () => {
  const { sbFetch, calls } = fakeSb([
    ['/stock_counts?status=eq.posted&period_end=eq.2026-10-31', [{ id: 'sc' }]],
    ['/closed_periods', []],
    ['/settings?id=eq.1&select=', [{ hpp_method: 'periodic', hpp_periodic_since: '2026-11-01' }]],
  ]);
  const r = await simpanPengaturanHpp(sbFetch, {}, { method: 'periodic', since: '2026-11-01' });
  assert.equal(r.ok, true);
  assert.deepEqual(calls.find(c => c.method === 'PATCH').body, { hpp_method: 'periodic', hpp_periodic_since: '2026-11-01' });
  assert.equal(r.data.method, 'periodic');
});

test('kembali ke perpetual selalu boleh', async () => {
  const { sbFetch, calls } = fakeSb([]);
  const r = await simpanPengaturanHpp(sbFetch, {}, { method: 'perpetual' });
  assert.equal(r.ok, true);
  assert.deepEqual(calls.find(c => c.method === 'PATCH').body, { hpp_method: 'perpetual' });
});

test('tutup periode bulan periodik: tanpa opname ditolak, kecuali disengaja dan tercatat', async () => {
  const periodik = ['/settings', [{ hpp_method: 'periodic', hpp_periodic_since: '2026-11-01' }]];
  const tanpa = fakeSb([periodik, ['/stock_counts', []]]);
  const tolak = await cekOpnameTutupPeriode(tanpa.sbFetch, {}, '2026-11-01', '2026-11-30', false);
  assert.equal(tolak.ok, false);
  assert.match(tolak.error, /Belum ada opname terposting/);
  const paksa = await cekOpnameTutupPeriode(tanpa.sbFetch, {}, '2026-11-01', '2026-11-30', true);
  assert.equal(paksa.ok, true);
  assert.match(paksa.data.catatan, /tanpa opname/);

  const ada = fakeSb([periodik, ['/stock_counts', [{ id: 'sc' }]]]);
  assert.deepEqual((await cekOpnameTutupPeriode(ada.sbFetch, {}, '2026-11-01', '2026-11-30', false)).data, { catatan: null });

  const sebelum = fakeSb([periodik]);
  assert.deepEqual((await cekOpnameTutupPeriode(sebelum.sbFetch, {}, '2026-10-01', '2026-10-31', false)).data, { catatan: null }, 'bulan sebelum periodik tidak diperiksa');
});

test('rasio bahan: aktual ÷ anggaran, hanya untuk bulan yang sudah diopname', async () => {
  const { sbFetch } = fakeSb([
    ['/orders?', [
      { hpp_anggaran: 400000, hpp_anggaran_tanggal: '2026-11-05' },
      { hpp_anggaran: 600000, hpp_anggaran_tanggal: '2026-11-20' },
      { hpp_anggaran: 500000, hpp_anggaran_tanggal: '2026-12-03' },
    ]],
    ['/journal_lines?', [
      { debit: 1100000, kredit: 0, chart_of_accounts: { kode: '5-1001' }, journal_entries: { tanggal: '2026-11-30', source_type: 'stock_count' } },
      { debit: 150000, kredit: 0, chart_of_accounts: { kode: '5-1002' }, journal_entries: { tanggal: '2026-11-12', source_type: 'manual' } },
      { debit: 90000, kredit: 0, chart_of_accounts: { kode: '5-2004' }, journal_entries: { tanggal: '2026-11-14', source_type: 'purchase' } },
      { debit: 80000, kredit: 0, chart_of_accounts: { kode: '5-1002' }, journal_entries: { tanggal: '2026-12-02', source_type: 'manual' } },
    ]],
    ['/stock_counts?', [{ period_end: '2026-11-30' }]],
  ]);
  const [nov, des] = await rasioBahan(sbFetch, {}, '2026-11-01', '2026-12-31');
  assert.deepEqual(nov, { bulan: '2026-11', anggaran: 1000000, aktual: 1250000, vendor: 90000, order: 2, opname: true, rasio: 1.25 });
  assert.equal(des.rasio, null, 'Desember belum diopname');
  assert.equal(des.anggaran, 500000);
});
