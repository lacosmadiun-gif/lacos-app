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

const EMP_A = uid(101);
const EMP_B = uid(102);

/** `intercept(method, path, tables)` dijalankan sebelum tiap request — meniru perubahan bersamaan. */
function setup({ failOn, intercept } = {}) {
  let nomor = 0;
  const tables = {
    chart_of_accounts: COA.map(([kode, tipe, akun]) => ({ id: coaId(kode), kode, tipe, is_header: false, linked_account_id: akun || null })),
    journal_entries: [], journal_lines: [], closed_periods: [], payroll_manual_entries: [], hr_audit_log: [],
    employee_profiles: [{ id: EMP_A, nama: 'Karyawan Sintetis A' }, { id: EMP_B, nama: 'Karyawan Sintetis B' }],
  };
  const emu = createPostgrestEmulator({
    tables,
    failOn,
    relations: {
      journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
      journal_lines: { chart_of_accounts: { table: 'chart_of_accounts', many: false, local: 'coa_id' } },
      payroll_manual_entries: {
        journal_entries: { table: 'journal_entries', many: false, local: 'je_id' },
        employee_profiles: { table: 'employee_profiles', many: false, local: 'employee_id' },
      },
    },
    cascades: { journal_entries: [['journal_lines', 'journal_entry_id'], ['payroll_manual_entries', 'je_id']] },
    beforeWrite: ({ method, table, row }) => {
      const tolak = (m) => { throw Object.assign(new Error(m), { code: '23514' }); };
      if (table === 'journal_entries' && method === 'POST') row.nomor = `JU-${String(++nomor).padStart(5, '0')}`;
      if (table === 'payroll_manual_entries') {
        // CHECK di migrasi 20261010041527_gaji_manual_hr.sql
        if (!['5-4001', '1-1500', '2-1004'].includes(row.coa_kode)) tolak('payroll_manual_entries_coa_kode_check');
        if (!(Number(row.nominal) !== 0)) tolak('payroll_manual_entries_nominal_check');
        if (!['kas_keluar', 'kas_masuk', 'jurnal_manual', 'migrasi'].includes(row.sumber)) tolak('payroll_manual_entries_sumber_check');
        if (!tables.journal_entries.some(j => j.id === row.je_id)) tolak('payroll_manual_entries_je_id_fkey');
        // FK migrasi 20261010084545_gaji_manual_karyawan.sql
        if (row.employee_id && !tables.employee_profiles.some(e => e.id === row.employee_id)) tolak('payroll_manual_entries_employee_id_fkey');
      }
    },
  });
  const base = {
    sbFetch: async (env, path, opts = {}) => {
      await intercept?.(String(opts.method || 'GET').toUpperCase(), path, tables);
      return emu.sbFetch(env, path, opts);
    },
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
    tautkan: (id, rincian, user = ADMIN) => handlePayroll(req('PUT', `/hr/payroll/manual/${id}`, { rincian }), {}, '', `manual/${id}`, user),
    tulis: () => emu.calls.filter(c => c.method !== 'GET'),
  };
}

// Jalur teks bebas = penerima ditandai belum punya profil karyawan (tanpa_profil).
const GAJI = { tipe: 'outflow', nominal: 1500000.4, coa_kode: '5-4001', keterangan: 'Gaji Karyawan A minggu 2', tanggal: '2026-10-09', account_id: 'acc-bca', tanpa_profil: true };
// Jalur utama sejak 10 Okt 2026: penerima dipilih dari profil karyawan.
const GAJI_KARYAWAN = {
  tipe: 'outflow', nominal: 1500000, coa_kode: '5-4001', keterangan: 'Minggu 2 Oktober', tanggal: '2026-10-09', account_id: 'acc-bca',
  karyawan: [{ employee_id: EMP_A, nominal: 1000000 }, { employee_id: EMP_B, nominal: 500000 }],
};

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

// ── Per karyawan (10 Okt 2026): penerima dipilih dari profil, wajib kecuali ditandai ──────

test('akun gaji tanpa karyawan & tanpa tanda "belum punya profil" → 422, tidak menulis apa pun', async () => {
  const s = setup();
  const { tanpa_profil, ...lama } = GAJI;
  const r = await s.pembukuan('POST', { body: lama });
  assert.equal(r.status, 422);
  assert.match(r.data.error, /Pilih karyawan penerima/);
  assert.equal(s.tulis().length, 0);
});

test('rincian karyawan tidak valid → 422 sebelum jurnal dibuat', async () => {
  const s = setup();
  const salah = [
    [{ employee_id: EMP_A, nominal: 1000000 }],                                               // Σ ≠ nominal
    [{ employee_id: EMP_A, nominal: 1000000 }, { employee_id: EMP_A, nominal: 500000 }],       // dobel
    [{ employee_id: uid(999), nominal: 1500000 }],                                            // profil tidak ada
    [{ employee_id: EMP_A, nominal: 1499999.5 }, { employee_id: EMP_B, nominal: 0.5 }],        // bukan bilangan bulat
    [{ employee_id: 'bukan-uuid', nominal: 1500000 }],
  ];
  for (const karyawan of salah) {
    const r = await s.pembukuan('POST', { body: { ...GAJI_KARYAWAN, karyawan } });
    assert.equal(r.status, 422, JSON.stringify(karyawan));
  }
  assert.equal(s.tulis().length, 0);
});

test('gaji per karyawan: satu jurnal bermemo generik, satu rincian per karyawan, tanpa nama di Keuangan', async () => {
  const s = setup();
  const r = await s.pembukuan('POST', { body: GAJI_KARYAWAN });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.rincian_hr, true);
  assert.equal(s.tables.journal_entries.length, 1);
  assert.equal(s.tables.journal_entries[0].memo, MEMO_GAJI);
  const lines = s.tables.journal_lines.map(l => [l.coa_id, l.debit, l.kredit]);
  assert.deepEqual(lines, [[coaId('5-4001'), 1500000, 0], [coaId('1-1102'), 0, 1500000]]);
  assert.deepEqual(s.tables.payroll_manual_entries.map(x => [x.employee_id, x.nominal, x.keterangan, x.sumber]), [
    [EMP_A, 1000000, 'Minggu 2 Oktober', 'kas_keluar'],
    [EMP_B, 500000, 'Minggu 2 Oktober', 'kas_keluar'],
  ]);
  const mutasi = await s.pembukuan('GET', { user: CS });
  assert.doesNotMatch(JSON.stringify(mutasi.data), /Sintetis/);

  // Catatan periode opsional saat karyawan dipilih
  const tanpaCatatan = await s.pembukuan('POST', { body: { ...GAJI_KARYAWAN, keterangan: '' } });
  assert.equal(tanpaCatatan.status, 201);
  assert.equal(s.tables.payroll_manual_entries.at(-1).keterangan, null);
});

test('Kas Masuk per karyawan (gaji dikembalikan) → rincian negatif per orang', async () => {
  const s = setup();
  const r = await s.pembukuan('POST', { body: { ...GAJI_KARYAWAN, tipe: 'inflow', nominal: 300000, karyawan: [{ employee_id: EMP_B, nominal: 300000 }] } });
  assert.equal(r.status, 201);
  assert.deepEqual(s.tables.payroll_manual_entries.map(x => [x.employee_id, x.nominal, x.sumber]), [[EMP_B, -300000, 'kas_masuk']]);
});

test('rincian per karyawan gagal tersimpan → jurnalnya dibatalkan', async () => {
  const s = setup({ failOn: (method, path) => method === 'POST' && path === '/payroll_manual_entries' });
  const r = await s.pembukuan('POST', { body: GAJI_KARYAWAN });
  assert.equal(r.status, 500);
  assert.equal(s.tables.journal_entries.length, 0);
});

test('GET /hr/payroll/manual: nama karyawan tertaut + filter per karyawan', async () => {
  const s = setup();
  await s.pembukuan('POST', { body: GAJI_KARYAWAN });
  await s.pembukuan('POST', { body: { ...GAJI, tanggal: '2026-10-08' } });
  const semua = await s.rincian(PAYROLL_VIEW);
  assert.equal(semua.status, 200);
  // Dua baris satu jurnal bertanggal & berwaktu sama — urutan di antara keduanya tidak dijamin
  assert.deepEqual(semua.data.map(x => x.employee_profiles?.nama || '(belum ditautkan)').sort(),
    ['(belum ditautkan)', 'Karyawan Sintetis A', 'Karyawan Sintetis B']);
  assert.equal(semua.data.at(-1).employee_id, null, 'tanggal lebih awal di bawah');
  const b = await s.rincian(PAYROLL_VIEW, `?employee_id=${EMP_B}`);
  assert.deepEqual(b.data.map(x => x.nominal), [500000]);
  assert.equal((await s.rincian(PAYROLL_VIEW, '?employee_id=bukan')).status, 400);
});

test('Tautkan: baris teks bebas → satu karyawan; Pecah: Σ sama, tanda ikut baris asal; Lepas', async () => {
  const s = setup();
  await s.pembukuan('POST', { body: GAJI });                                                    // 1.500.000, belum ditautkan
  await s.pembukuan('POST', { body: { ...GAJI, tipe: 'inflow', nominal: 200000, keterangan: 'Kembalian' } }); // -200.000
  const [gaji, kembali] = s.tables.payroll_manual_entries;

  for (const user of [PAYROLL_VIEW, CS]) assert.equal((await s.tautkan(gaji.id, [{ employee_id: EMP_A, nominal: 1500000 }], user)).status, 403);
  assert.equal((await s.tautkan(gaji.id, [{ employee_id: EMP_A, nominal: 1000000 }])).status, 422, 'Σ harus sama');
  assert.equal((await s.tautkan(gaji.id, [{ employee_id: null, nominal: 1000000 }, { employee_id: EMP_A, nominal: 500000 }])).status, 422,
    'memecah ke "belum ditautkan" tidak berarti');

  const link = await s.tautkan(gaji.id, [{ employee_id: EMP_A, nominal: 1500000 }]);
  assert.equal(link.status, 200, JSON.stringify(link.data));
  assert.equal(s.tables.payroll_manual_entries.find(x => x.id === gaji.id).employee_id, EMP_A);

  const split = await s.tautkan(gaji.id, [{ employee_id: EMP_A, nominal: 900000 }, { employee_id: EMP_B, nominal: 600000 }]);
  assert.equal(split.status, 200, JSON.stringify(split.data));
  const baris = s.tables.payroll_manual_entries.filter(x => x.je_id === gaji.je_id);
  assert.deepEqual(baris.map(x => [x.employee_id, x.nominal, x.keterangan, x.sumber, x.tanggal]), [
    [EMP_A, 900000, 'Gaji Karyawan A minggu 2', 'kas_keluar', '2026-10-09'],
    [EMP_B, 600000, 'Gaji Karyawan A minggu 2', 'kas_keluar', '2026-10-09'],
  ]);
  assert.equal(s.tables.journal_lines.filter(l => l.journal_entry_id === gaji.je_id && l.debit > 0)[0].debit, 1500000, 'jurnal tidak disentuh');

  const neg = await s.tautkan(kembali.id, [{ employee_id: EMP_B, nominal: 200000 }]);
  assert.equal(neg.status, 200);
  assert.equal(s.tables.payroll_manual_entries.find(x => x.id === kembali.id).nominal, -200000);

  const lepas = await s.tautkan(kembali.id, [{ employee_id: null, nominal: 200000 }]);
  assert.equal(lepas.status, 200);
  assert.equal(s.tables.payroll_manual_entries.find(x => x.id === kembali.id).employee_id, null);
  // Satu catatan per karyawan terlibat: tautkan (A), pecah (A & B), tautkan (B), lepas (B)
  assert.deepEqual(s.tables.hr_audit_log.map(x => [x.action, x.employee_id]).sort(), [
    ['link', EMP_A], ['link', EMP_B], ['split', EMP_A], ['split', EMP_B], ['unlink', EMP_B],
  ].sort());
  const pecahB = s.tables.hr_audit_log.find(x => x.action === 'split' && x.employee_id === EMP_B);
  assert.deepEqual([pecahB.before, pecahB.after], [{ employee_id: EMP_A, nominal: 1500000 }, { employee_id: EMP_B, nominal: 600000 }]);
  assert.match(pecahB.note, /dipecah ke 2 karyawan: Rp900\.000 \+ Rp600\.000/);
  assert.doesNotMatch(pecahB.note, /Sintetis/, 'catatan audit tanpa nama');
});

test('Tautkan bersamaan: baris berubah sejak dibaca → 409; pecah gagal → baris asal dipulihkan', async () => {
  let ubah = false;
  const s = setup({
    intercept: (method, path, tables) => {
      // Pengelola lain menautkan baris ini tepat sebelum klaim kita
      if (ubah && method === 'PATCH' && path.startsWith('/payroll_manual_entries?id=eq.')) {
        tables.payroll_manual_entries[0].employee_id = EMP_B;
        ubah = false;
      }
    },
  });
  await s.pembukuan('POST', { body: GAJI });
  const [row] = s.tables.payroll_manual_entries;
  ubah = true;
  const kalah = await s.tautkan(row.id, [{ employee_id: EMP_A, nominal: 1500000 }]);
  assert.equal(kalah.status, 409);
  assert.equal(row.employee_id, EMP_B, 'tautan orang lain tidak ditimpa');

  const s2 = setup({ failOn: (method, path) => method === 'POST' && path === '/payroll_manual_entries' });
  s2.tables.journal_entries.push({ id: uid(500), tanggal: '2026-10-09', memo: MEMO_GAJI });
  s2.tables.payroll_manual_entries.push({ id: uid(501), je_id: uid(500), tanggal: '2026-10-09', coa_kode: '5-4001', nominal: 1500000, kas_kode: '1-1102', keterangan: 'lama', sumber: 'migrasi', employee_id: null });
  const gagal = await s2.tautkan(uid(501), [{ employee_id: EMP_A, nominal: 1000000 }, { employee_id: EMP_B, nominal: 500000 }]);
  assert.equal(gagal.status, 500);
  assert.deepEqual(s2.tables.payroll_manual_entries.map(x => [x.employee_id, x.nominal]), [[null, 1500000]], 'total di HR tetap sama dengan jurnal');
});
