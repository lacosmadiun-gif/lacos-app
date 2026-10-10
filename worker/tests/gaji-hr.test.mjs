import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';
import { createPembukuanHandler } from '../modules/pembukuan-handler.js';
import { createPayrollHandler } from '../modules/payroll-handler.js';
import { MEMO_GAJI } from '../modules/gaji-manual.js';

register('../../scripts/ts-resolve-hooks.mjs', import.meta.url);
const { createFinanceHandler } = await import('../modules/finance/handler.ts');

// Gaji per orang pindah dari Keuangan ke HR (10 Okt 2026). Memo jurnal terbaca
// semua akun yang login; gaji yang dicatat lewat Kas Keluar dulu menulis nama
// penerima di situ, dan CS (modul keuangan) bisa mencatat maupun menghapusnya.
// Semua nama & angka di sini sintetis.

const COA = [
  ['1-1101', 'asset', 'acc-kas'], ['1-1102', 'asset', 'acc-bca'], ['1-1500', 'asset'], ['2-1004', 'liability'],
  ['5-2001', 'expense'], ['5-3004', 'expense'], ['5-4001', 'expense'],
];
const coaId = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ADMIN = { userId: uid(1), permissions: ['all'] };
const CS = { userId: uid(2), permissions: ['keuangan', 'penjualan'] };
const PAYROLL = { userId: uid(3), permissions: ['hr:payroll_process', 'keuangan:cash_out', 'keuangan:journal_manage'] };
const PAYROLL_VIEW = { userId: uid(4), permissions: ['hr:payroll_view'] };
const STAF = { userId: uid(5), permissions: ['dashboard'] };

function setup({ failOn } = {}) {
  let nomor = 0;
  const tables = {
    chart_of_accounts: COA.map(([kode, tipe, akun]) => ({ id: coaId(kode), kode, tipe, is_header: false, linked_account_id: akun || null })),
    journal_entries: [], journal_lines: [], closed_periods: [], payroll_manual_entries: [],
  };
  const emu = createPostgrestEmulator({
    tables,
    failOn,
    relations: {
      journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
      journal_lines: { chart_of_accounts: { table: 'chart_of_accounts', many: false, local: 'coa_id' } },
      payroll_manual_entries: { journal_entries: { table: 'journal_entries', many: false, local: 'je_id' } },
    },
    cascades: { journal_entries: [['journal_lines', 'journal_entry_id'], ['payroll_manual_entries', 'je_id']] },
    beforeWrite: ({ method, table, row }) => {
      const tolak = (m) => { throw Object.assign(new Error(m), { code: '23514' }); };
      if (table === 'journal_entries' && method === 'POST') row.nomor = `JU-${String(++nomor).padStart(5, '0')}`;
      if (table === 'payroll_manual_entries') {
        // CHECK di migrasi 20261010100000_gaji_manual_hr.sql
        if (!['5-4001', '1-1500', '2-1004'].includes(row.coa_kode)) tolak('payroll_manual_entries_coa_kode_check');
        if (!(Number(row.nominal) !== 0)) tolak('payroll_manual_entries_nominal_check');
        if (!['kas_keluar', 'kas_masuk', 'jurnal_manual', 'migrasi'].includes(row.sumber)) tolak('payroll_manual_entries_sumber_check');
        if (!tables.journal_entries.some(j => j.id === row.je_id)) tolak('payroll_manual_entries_je_id_fkey');
      }
    },
  });
  const base = {
    sbFetch: emu.sbFetch,
    ok: (data) => ({ status: 200, data }),
    err: (message, status) => ({ status, data: { error: message } }),
    respond: (data, status) => ({ status, data }),
  };
  const kas = createPembukuanHandler({ ...base, hasPermission: () => true });
  const finance = createFinanceHandler({ ...base, hasPermission: () => true });
  const { handlePayroll } = createPayrollHandler(base);
  const req = (method, path, body) => new Request(`https://api.test${path}`, body === undefined ? { method } : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return {
    tables,
    emu,
    pembukuan: (method, { id = null, body, user = ADMIN } = {}) => kas(req(method, `/pembukuan${id ? `/${id}` : ''}`, body), {}, '', id, user),
    jurnal: (method, { id = null, body, user = ADMIN } = {}) => finance(req(method, `/finance/journal${id ? `/${id}` : ''}`, body), {}, '', id ? `journal/${id}` : 'journal', user),
    rincian: (user, query = '') => handlePayroll(req('GET', `/hr/payroll/manual${query}`), {}, '', 'manual', user),
    tulis: () => emu.calls.filter(c => c.method !== 'GET'),
  };
}

const GAJI = { tipe: 'outflow', nominal: 1500000.4, coa_kode: '5-4001', keterangan: 'Gaji Karyawan A minggu 2', tanggal: '2026-10-09', account_id: 'acc-bca' };

test('CS tidak bisa mencatat gaji lewat Kas Keluar / Kas Masuk — ditolak sebelum menulis apa pun', async () => {
  const s = setup();
  const keluar = await s.pembukuan('POST', { body: GAJI, user: CS });
  assert.equal(keluar.status, 403);
  assert.match(keluar.data.error, /izin payroll/);
  assert.equal((await s.pembukuan('POST', { body: { ...GAJI, tipe: 'inflow' }, user: CS })).status, 403);
  assert.equal((await s.pembukuan('POST', { body: { ...GAJI, coa_kode: '1-1500' }, user: CS })).status, 403);
  assert.equal(s.tulis().length, 0);
});

test('Admin mencatat gaji: memo jurnal generik, nama penerima hanya di rincian HR', async () => {
  const s = setup();
  const r = await s.pembukuan('POST', { body: GAJI });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.keterangan, MEMO_GAJI);
  assert.equal(r.data.rincian_hr, true);
  assert.equal(r.data.nominal, 1500000);

  const je = s.tables.journal_entries.find(j => j.id === r.data.id);
  assert.equal(je.memo, MEMO_GAJI);
  assert.deepEqual(s.tables.payroll_manual_entries.map(({ id, created_at, ...x }) => x), [{
    je_id: r.data.id, tanggal: '2026-10-09', coa_kode: '5-4001', nominal: 1500000, kas_kode: '1-1102',
    keterangan: 'Gaji Karyawan A minggu 2', sumber: 'kas_keluar', created_by: ADMIN.userId,
  }]);

  // Yang dibaca Keuangan (Mutasi Kas & Jurnal) tidak memuat nama sama sekali
  const mutasi = await s.pembukuan('GET', { user: CS });
  assert.equal(mutasi.status, 200);
  assert.equal(mutasi.data.length, 1);
  const daftar = await s.jurnal('GET', { user: CS });
  for (const bacaan of [mutasi.data, daftar.data]) assert.doesNotMatch(JSON.stringify(bacaan), /Karyawan A/);

  // Pemegang izin payroll tanpa 'all' juga boleh
  assert.equal((await s.pembukuan('POST', { body: GAJI, user: PAYROLL })).status, 201);
});

test('Kas Masuk ke akun gaji (gaji dikembalikan) → nominal rincian negatif', async () => {
  const s = setup();
  const r = await s.pembukuan('POST', { body: { ...GAJI, tipe: 'inflow', nominal: 250000, keterangan: 'Kembalian gaji Karyawan A' } });
  assert.equal(r.status, 201);
  const [rinci] = s.tables.payroll_manual_entries;
  assert.equal(rinci.nominal, -250000);
  assert.equal(rinci.sumber, 'kas_masuk');
});

test('gaji tanpa keterangan ditolak — rincian HR harus tahu untuk siapa', async () => {
  const s = setup();
  const r = await s.pembukuan('POST', { body: { ...GAJI, keterangan: '   ' } });
  assert.equal(r.status, 422);
  assert.equal(s.tulis().length, 0);
});

test('rincian HR gagal tersimpan → jurnalnya dibatalkan', async () => {
  const s = setup({ failOn: (method, path) => method === 'POST' && path === '/payroll_manual_entries' });
  const r = await s.pembukuan('POST', { body: GAJI });
  assert.equal(r.status, 500);
  assert.match(r.data.error, /dibatalkan/);
  assert.equal(s.tables.journal_entries.length, 0);
  assert.equal(s.tables.journal_lines.length, 0);
});

test('akun bukan gaji tidak berubah — termasuk upah harian 5-2001 yang tetap di Keuangan', async () => {
  const s = setup();
  for (const coa_kode of ['5-3004', '5-2001']) {
    const r = await s.pembukuan('POST', { body: { ...GAJI, coa_kode, keterangan: `Catatan ${coa_kode}` }, user: CS });
    assert.equal(r.status, 201);
    assert.equal(r.data.rincian_hr, undefined);
    assert.equal(s.tables.journal_entries.at(-1).memo, `Catatan ${coa_kode}`);
  }
  assert.equal(s.tables.payroll_manual_entries.length, 0);
});

test('hapus jurnal gaji: CS ditolak (Mutasi Kas & menu Jurnal), Admin boleh dan rinciannya ikut hilang', async () => {
  const s = setup();
  const { data: { id } } = await s.pembukuan('POST', { body: GAJI });
  assert.equal((await s.pembukuan('DELETE', { id, user: CS })).status, 403);
  assert.equal((await s.jurnal('DELETE', { id, user: CS })).status, 403);
  assert.equal(s.tables.journal_entries.length, 1);
  assert.equal(s.tables.payroll_manual_entries.length, 1);

  assert.equal((await s.jurnal('DELETE', { id })).status, 200);
  assert.equal(s.tables.journal_entries.length, 0);
  assert.equal(s.tables.payroll_manual_entries.length, 0);

  // Jurnal manual biasa tetap bisa dihapus CS
  const biasa = await s.pembukuan('POST', { body: { ...GAJI, coa_kode: '5-3004' }, user: CS });
  assert.equal((await s.pembukuan('DELETE', { id: biasa.data.id, user: CS })).status, 200);
});

test('jurnal manual dengan akun gaji: memo & keterangan baris generik, rincian per akun gaji', async () => {
  const s = setup();
  const body = {
    tanggal: '2026-10-09',
    memo: 'Gaji Karyawan B September',
    lines: [
      { coa_id: coaId('5-4001'), debit: 1000000, kredit: 0, keterangan: 'Karyawan B' },
      { coa_id: coaId('1-1500'), debit: 0, kredit: 200000, keterangan: 'potong kasbon' },
      { coa_id: coaId('1-1102'), debit: 0, kredit: 800000 },
    ],
  };
  const tolak = await s.jurnal('POST', { body, user: CS });
  assert.equal(tolak.status, 403);
  // UUID huruf besar diterima Postgres — tidak boleh jadi celah melewati penjaga
  const besar = { ...body, lines: body.lines.map(l => ({ ...l, coa_id: l.coa_id.toUpperCase() })) };
  assert.equal((await s.jurnal('POST', { body: besar, user: CS })).status, 403);
  assert.equal(s.tulis().length, 0);

  const r = await s.jurnal('POST', { body });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.rincian_hr, true);
  const je = s.tables.journal_entries[0];
  assert.equal(je.memo, MEMO_GAJI);
  assert.ok(s.tables.journal_lines.every(l => l.keterangan === null));
  const rincian = Object.fromEntries(s.tables.payroll_manual_entries.map(x => [x.coa_kode, x]));
  assert.equal(rincian['5-4001'].nominal, 1000000);
  assert.equal(rincian['1-1500'].nominal, -200000);
  for (const x of Object.values(rincian)) {
    assert.equal(x.keterangan, 'Gaji Karyawan B September · Karyawan B · potong kasbon');
    assert.equal(x.kas_kode, '1-1102');
    assert.equal(x.sumber, 'jurnal_manual');
    assert.equal(x.je_id, je.id);
  }

  // Jurnal manual tanpa akun gaji: CS tetap bisa, memo & keterangan apa adanya
  const biasa = await s.jurnal('POST', { body: {
    tanggal: '2026-10-09', memo: 'Koreksi kas',
    lines: [{ coa_id: coaId('5-3004'), debit: 5000, kredit: 0, keterangan: 'selisih' }, { coa_id: coaId('1-1101'), debit: 0, kredit: 5000 }],
  }, user: CS });
  assert.equal(biasa.status, 200);
  assert.equal(biasa.data.memo, 'Koreksi kas');
  assert.equal(s.tables.payroll_manual_entries.length, 2);
});

test('GET /hr/payroll/manual: hanya pemegang izin payroll, lengkap dengan nomor jurnal', async () => {
  const s = setup();
  await s.pembukuan('POST', { body: GAJI });
  await s.pembukuan('POST', { body: { ...GAJI, tanggal: '2026-09-25', keterangan: 'Gaji Karyawan C' } });

  for (const user of [CS, STAF]) assert.equal((await s.rincian(user)).status, 403);

  const r = await s.rincian(PAYROLL_VIEW);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.map(x => [x.tanggal, x.keterangan, x.nomor_jurnal]), [
    ['2026-10-09', 'Gaji Karyawan A minggu 2', 'JU-00001'],
    ['2026-09-25', 'Gaji Karyawan C', 'JU-00002'],
  ]);
  const okt = await s.rincian(PAYROLL_VIEW, '?from=2026-10-01&to=2026-10-31');
  assert.deepEqual(okt.data.map(x => x.keterangan), ['Gaji Karyawan A minggu 2']);
  assert.equal((await s.rincian(PAYROLL_VIEW, '?from=Oktober')).status, 400);
});
