import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';
import { todayWib } from '../modules/hr-common.js';

register('../../scripts/ts-resolve-hooks.mjs', import.meta.url);
const { createFinanceHandler } = await import('../modules/finance/handler.ts');
const { createJournalEntry } = await import('../modules/journal-helper.js');
const { postOrderPaymentJournal } = await import('../modules/journal-repost.js');

// Audit keuangan 9 Okt 2026: laporan membaca 1000 jurnal pertama saja (max_rows
// PostgREST), tutup buku gagal untuk akun bersaldo kontra, neraca dobel hitung
// setelah ada periode ditutup, dan rute tulis keuangan hanya menuntut login.

const COA = [
  ['1-1101', 'Kas Kecil', 'asset', 'A1'], ['1-1102', 'Bank BCA', 'asset', 'A2'],
  ['1-1200', 'Piutang Usaha', 'asset'], ['1-1300', 'Persediaan', 'asset'],
  ['2-1001', 'Uang Muka Customer', 'liability'], ['3-2001', 'Prive', 'equity', null, 'debit'],
  ['3-3001', 'Laba Ditahan', 'equity'],
  ['4-1003', 'Penjualan Produk', 'revenue'], ['4-1006', 'Retur Penjualan', 'revenue'],
  ['5-1001', 'HPP Penjualan', 'expense'], ['5-3005', 'Beban Lain', 'expense'],
];
const coaId = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ADMIN = { userId: 'u-admin', permissions: ['all'] };
const CS = { userId: 'u-cs', permissions: ['keuangan', 'penjualan'] };
const VIEWER = { userId: 'u-view', permissions: ['keuangan:view'] };

function buatDb({ maxRows = 1000, failOn } = {}) {
  let nomor = 0;
  const tables = {
    chart_of_accounts: COA.map(([kode, nama, tipe, akun, normal], i) => ({
      id: coaId(kode), kode, nama, tipe, normal_balance: normal || (['asset', 'expense'].includes(tipe) ? 'debit' : 'kredit'),
      is_header: false, is_system: true, urutan: i, linked_account_id: akun ? `acc-${akun}` : null,
    })),
    accounts: [
      { id: 'acc-A1', nama: 'Kas Kecil', tipe: 'kas', saldo_awal: 0, created_at: '2026-06-01T00:00:00Z' },
      { id: 'acc-A2', nama: 'BCA', tipe: 'bank', saldo_awal: 0, created_at: '2026-06-01T00:00:01Z' },
    ],
    journal_entries: [], journal_lines: [], closed_periods: [], account_transfers: [],
    order_payments: [], purchases: [], orders: [], order_items: [], order_timeline: [],
    settings: [{ id: 1, hpp_method: 'perpetual', hpp_periodic_since: null, ppn_rate: 12 }], stock_counts: [],
  };
  const emu = createPostgrestEmulator({
    tables,
    maxRows,
    failOn,
    relations: {
      journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
      journal_lines: { chart_of_accounts: { table: 'chart_of_accounts', many: false, local: 'coa_id' } },
    },
    cascades: { journal_entries: [['journal_lines', 'journal_entry_id']] },
    beforeWrite: ({ method, table, row }) => {
      if (table === 'journal_entries' && method === 'POST') row.nomor = `JU-${String(++nomor).padStart(5, '0')}`;
      // CHECK (debit >= 0) / (kredit >= 0) di DB
      if (table === 'journal_lines' && (row.debit < 0 || row.kredit < 0)) {
        throw Object.assign(new Error('violates check constraint journal_lines_debit_check'), { code: '23514' });
      }
    },
  });
  const handler = createFinanceHandler({
    sbFetch: emu.sbFetch,
    ok: (data) => ({ status: 200, data }),
    err: (message, status) => ({ status, data: { error: message } }),
    hasPermission: () => true, // penjaga tulis memakai izin eksak dari user.permissions
  });
  const call = (method, sub, query = '', body, user = ADMIN) => handler(
    new Request(`https://api.test/finance/${sub}${query ? `?${query}` : ''}`, body === undefined ? { method } : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    {}, '', sub, user,
  );
  // Jurnal langsung ke tabel (data sintetis), tanpa lewat handler
  let seq = 0;
  const je = (tanggal, lines, extra = {}) => {
    const id = uid(++seq);
    tables.journal_entries.push({ id, tanggal, nomor: `JU-S${seq}`, memo: extra.memo || `Jurnal ${seq}`, source_type: extra.source_type || 'manual', source_id: extra.source_id || null, created_at: `${tanggal}T03:00:00Z` });
    for (const [kode, debit, kredit] of lines) tables.journal_lines.push({ id: `${id}-${kode}-${debit}-${kredit}`, journal_entry_id: id, coa_id: coaId(kode), debit, kredit, keterangan: null });
    return id;
  };
  return { ...emu, tables, call, je };
}

const saldoAkun = (rows, id) => rows.find(a => a.id === id)?.saldo;

test('emulator memang memotong di 1000 baris seperti max_rows Supabase', async () => {
  const db = buatDb();
  for (let i = 0; i < 1100; i++) db.je('2026-09-15', [['1-1101', 1000, 0], ['2-1001', 0, 1000]]);
  const { data } = await db.sbFetch({}, '/journal_entries?select=id&limit=5000');
  assert.equal(data.length, 1000);
});

test('>1000 jurnal: saldo akun, neraca, arus kas, buku besar, dan trial balance tetap lengkap', async () => {
  const db = buatDb();
  for (let i = 0; i < 1100; i++) {
    const payId = uid(50000 + i);
    db.tables.order_payments.push({ id: payId, order_id: 'o1', tipe: 'dp', nominal: 1000, created_at: '2026-09-15T03:00:00Z', tanggal: '2026-09-15T03:00:00Z' });
    db.je(`2026-09-${String(1 + (i % 28)).padStart(2, '0')}`, [['1-1101', 1000, 0], ['2-1001', 0, 1000]], { source_type: 'order_payment', source_id: payId });
  }

  const akun = await db.call('GET', 'accounts');
  assert.equal(akun.status, 200);
  assert.equal(saldoAkun(akun.data, 'acc-A1'), 1100000, 'jurnal ke-1001 dst ikut terhitung');

  const nr = await db.call('GET', 'neraca', 'to=2026-09-30');
  assert.equal(nr.data.aset.find(a => a.kode === '1-1101').saldo, 1100000);
  assert.equal(nr.data.liabilitas.find(a => a.kode === '2-1001').saldo, 1100000);
  assert.equal(nr.data.selisih, 0);

  const cf = await db.call('GET', 'cashflow', 'from=2026-09-01&to=2026-09-30');
  assert.equal(cf.data.totalInflow, 1100000);

  const gl = await db.call('GET', 'general-ledger', `coa_id=${coaId('1-1101')}&from=2026-09-01&to=2026-09-30`);
  assert.equal(gl.data.transaksi.length, 1100);
  assert.equal(gl.data.saldo_akhir, 1100000);

  const tb = await db.call('GET', 'trial-balance', 'from=2026-09-01&to=2026-09-30');
  assert.equal(tb.data.totalDebit, 1100000);
  assert.equal(tb.data.balanced, true);

  // Dulu jurnal ke-1001+ dianggap belum ada → POST repost membentuknya LAGI.
  const missing = await db.call('GET', 'repost-missing-journals');
  assert.equal(missing.data.ringkas.order_payment, 0);
});

test('halaman jurnal gagal dimuat → error 502 lewat err(), bukan saldo yang terpotong', async () => {
  const db = buatDb({ failOn: (method, path) => method === 'GET' && path.startsWith('/journal_entries') && path.includes('offset=1000') });
  for (let i = 0; i < 1100; i++) db.je('2026-09-15', [['1-1101', 1000, 0], ['2-1001', 0, 1000]]);
  const r = await db.call('GET', 'accounts');
  assert.equal(r.status, 502);
  assert.match(r.data.error, /Gagal memuat jurnal/);
});

test('tutup buku: akun bersaldo kontra dibalik ke sisi seberang, closing entry berimbang', async () => {
  const db = buatDb();
  db.je('2026-09-10', [['1-1101', 1000000, 0], ['4-1003', 0, 1000000]]);
  db.je('2026-09-11', [['4-1006', 50000, 0], ['1-1101', 0, 50000]]);    // retur: pendapatan bersaldo debit
  db.je('2026-09-12', [['5-1001', 300000, 0], ['1-1300', 0, 300000]]);
  db.je('2026-09-13', [['1-1300', 20000, 0], ['5-3005', 0, 20000]]);    // koreksi: beban bersaldo kredit

  const r = await db.call('POST', 'close-period', 'period_end=2026-09-30', {}, CS);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.net_income, 670000);
  const baris = db.tables.journal_lines.filter(l => l.journal_entry_id === r.data.closing_je_id);
  const sisi = (kode) => { const l = baris.find(x => x.coa_id === coaId(kode)); return [l.debit, l.kredit]; };
  assert.deepEqual(sisi('4-1003'), [1000000, 0]);
  assert.deepEqual(sisi('4-1006'), [0, 50000]);
  assert.deepEqual(sisi('5-1001'), [0, 300000]);
  assert.deepEqual(sisi('5-3005'), [20000, 0]);
  assert.deepEqual(sisi('3-3001'), [0, 670000]);
  assert.equal(baris.reduce((s, l) => s + l.debit - l.kredit, 0), 0);

  // Neraca sesudah tutup buku: UI lama mengirim from=1 Jan → laba September dulu
  // terhitung dua kali (di Laba Ditahan dan di laba periode). Kini 'from' diabaikan.
  const nr = await db.call('GET', 'neraca', 'to=2026-10-31&from=2026-01-01');
  assert.equal(nr.data.selisih, 0);
  assert.equal(nr.data.laba_periode, 0);
  assert.equal(nr.data.ekuitas.find(e => e.kode === '3-3001').saldo, 670000);
});

test('neraca tetap seimbang walau ada bulan yang belum ditutup di antara periode tertutup', async () => {
  const db = buatDb();
  db.je('2026-07-10', [['1-1101', 400000, 0], ['4-1003', 0, 400000]]);   // Juli dibiarkan terbuka
  db.je('2026-08-10', [['1-1101', 250000, 0], ['4-1003', 0, 250000]]);
  assert.equal((await db.call('POST', 'close-period', 'period_end=2026-08-31', {}, CS)).status, 200);
  const nr = await db.call('GET', 'neraca', 'to=2026-10-31');
  assert.equal(nr.data.selisih, 0);
  assert.equal(nr.data.laba_periode, 400000, 'laba Juli yang belum ditutup tetap muncul');
});

test('tutup buku: periode yang belum berakhir ditolak; buka kembali hanya Admin', async () => {
  const db = buatDb();
  db.je('2026-09-10', [['1-1101', 1000, 0], ['4-1003', 0, 1000]]);
  const hariIni = todayWib();
  assert.equal((await db.call('POST', 'close-period', `period_end=${hariIni}`, {}, CS)).status, 422);
  assert.equal((await db.call('POST', 'close-period', 'period_end=2026-09-30', {}, VIEWER)).status, 403);

  const tutup = await db.call('POST', 'close-period', 'period_end=2026-09-30', {}, CS);
  assert.equal(tutup.status, 200);
  const periodId = tutup.data.closed_period.id;
  const ditolak = await db.call('POST', 'reopen-period', `period_id=${periodId}`, {}, CS);
  assert.equal(ditolak.status, 403);
  assert.match(ditolak.data.error, /Admin/);
  assert.equal((await db.call('POST', 'reopen-period', `period_id=${periodId}`, {}, ADMIN)).status, 200);
  assert.equal(db.tables.closed_periods.length, 0);
  assert.equal(db.tables.journal_entries.filter(j => j.source_type === 'closing').length, 0, 'closing entry ikut terhapus');
  assert.equal(db.tables.journal_lines.filter(l => l.journal_entry_id === tutup.data.closing_je_id).length, 0);
});

test('izin tulis: keuangan:view hanya membaca; modul keuangan boleh menulis', async () => {
  const db = buatDb();
  const jurnal = { tanggal: '2026-10-05', memo: 'Uji', lines: [{ coa_id: coaId('5-3005'), debit: 5000 }, { coa_id: coaId('1-1101'), kredit: 5000 }] };
  assert.equal((await db.call('GET', 'pl', 'from=2026-10-01&to=2026-10-31', undefined, VIEWER)).status, 200);
  assert.equal((await db.call('POST', 'journal', '', jurnal, VIEWER)).status, 403);
  assert.equal((await db.call('POST', 'journal', '', jurnal, { userId: 'x', permissions: [] })).status, 403);
  assert.equal((await db.call('PUT', 'settings/ppn', '', { ppn_rate: 11 }, VIEWER)).status, 403);
  assert.equal((await db.call('POST', 'accounts/transfers', '', { from_account_id: 'acc-A1', to_account_id: 'acc-A2', nominal: 1000 }, VIEWER)).status, 403);
  assert.equal((await db.call('POST', 'journal', '', jurnal, CS)).status, 200);
  // Izin granular dari editor peran juga dihormati
  assert.equal((await db.call('POST', 'journal', '', jurnal, { userId: 'f', permissions: ['keuangan:view', 'keuangan:journal_post'] })).status, 200);
  assert.equal((await db.call('POST', 'accounts/transfers', '', { from_account_id: 'acc-A1', to_account_id: 'acc-A2', nominal: 1000 }, { userId: 'k', permissions: ['keuangan:cash_out'] })).status, 200);
  assert.equal((await db.call('POST', 'repost-missing-journals', '', {}, CS)).status, 403);
});

test('ganti nama akun tidak menggeser jurnal saldo awal; ubah saldo mempertahankan tanggalnya', async () => {
  const db = buatDb();
  db.tables.accounts[1].saldo_awal = 5000000;
  const awal = db.je('2026-06-01', [['1-1102', 5000000, 0], ['3-3001', 0, 5000000]], { source_type: 'opening_balance', source_id: 'acc-A2' });

  const r1 = await db.call('PUT', 'accounts/acc-A2', '', { nama: 'BCA Utama', tipe: 'bank', saldo_awal: 5000000 }, CS);
  assert.equal(r1.status, 200);
  const ob = () => db.tables.journal_entries.filter(j => j.source_type === 'opening_balance');
  assert.deepEqual(ob().map(j => [j.id, j.tanggal]), [[awal, '2026-06-01']], 'jurnal saldo awal tidak disentuh');

  const r2 = await db.call('PUT', 'accounts/acc-A2', '', { nama: 'BCA Utama', tipe: 'bank', saldo_awal: 6000000 }, CS);
  assert.equal(r2.status, 200);
  assert.equal(ob().length, 1);
  assert.notEqual(ob()[0].id, awal);
  assert.equal(ob()[0].tanggal, '2026-06-01', 'tanggal asli dipertahankan, bukan hari ini');
  assert.equal(db.tables.journal_lines.find(l => l.journal_entry_id === ob()[0].id && l.coa_id === coaId('1-1102')).debit, 6000000);

  db.tables.closed_periods.push({ id: 'cp-jun', period_start: '2026-06-01', period_end: '2026-06-30' });
  assert.equal((await db.call('PUT', 'accounts/acc-A2', '', { saldo_awal: 7000000 }, CS)).status, 422);
  assert.equal(db.tables.accounts[1].saldo_awal, 6000000);
});

test('transfer: periode tertutup ditolak, tanggal lama dipertahankan, hapus jurnal wajib berhasil', async () => {
  const db = buatDb();
  db.tables.closed_periods.push({ id: 'cp-aug', period_start: '2026-08-01', period_end: '2026-08-31' });
  const body = { from_account_id: 'acc-A1', to_account_id: 'acc-A2', nominal: 250000 };
  assert.equal((await db.call('POST', 'accounts/transfers', '', { ...body, tanggal: '2026-08-20' }, CS)).status, 422);

  const baru = await db.call('POST', 'accounts/transfers', '', { ...body, tanggal: '2026-09-20' }, CS);
  assert.equal(baru.status, 200);
  const id = baru.data.id;
  const ubah = await db.call('PUT', `accounts/transfers/${id}`, '', { ...body, nominal: 300000, keterangan: 'revisi' }, CS);
  assert.equal(ubah.status, 200);
  assert.equal(db.tables.account_transfers[0].tanggal, '2026-09-20');
  const jurnal = db.tables.journal_entries.filter(j => j.source_type === 'transfer');
  assert.equal(jurnal.length, 1, 'jurnal lama diganti, bukan ditambah');
  assert.equal(jurnal[0].tanggal, '2026-09-20');

  const gagalHapus = buatDb({ failOn: (method, path) => method === 'DELETE' && path.startsWith('/journal_entries') });
  gagalHapus.tables.account_transfers.push({ id: 't1', tanggal: '2026-09-20', from_account_id: 'acc-A1', to_account_id: 'acc-A2', nominal: 1000, keterangan: null });
  assert.equal((await gagalHapus.call('DELETE', 'accounts/transfers/t1', '', undefined, CS)).status, 500);
  assert.equal(gagalHapus.tables.account_transfers.length, 1, 'transfer tidak dihapus kalau jurnalnya gagal dihapus');
});

test('jurnal timpang ditolak; hanya sisa pembulatan yang diserap', async () => {
  const db = buatDb();
  await assert.rejects(createJournalEntry(db.sbFetch, {}, {
    tanggal: '2026-10-01', memo: 'timpang', source_type: 'manual',
    lines: [{ coa_kode: '5-3005', debit: 10000, kredit: 0 }, { coa_kode: '1-1101', debit: 0, kredit: 4000 }],
  }), /tidak balance/);
  const id = await createJournalEntry(db.sbFetch, {}, {
    tanggal: '2026-10-01', memo: 'pembulatan', source_type: 'manual',
    lines: [{ coa_kode: '5-3005', debit: 100.4, kredit: 0 }, { coa_kode: '5-1001', debit: 100.4, kredit: 0 }, { coa_kode: '1-1101', debit: 0, kredit: 200.8 }],
  });
  const baris = db.tables.journal_lines.filter(l => l.journal_entry_id === id);
  assert.equal(baris.reduce((s, l) => s + l.debit - l.kredit, 0), 0);
});

test('jurnal pembayaran: refund membalik sisi, lawan akun ikut waktu selesai order, tanggal WIB', async () => {
  const db = buatDb();
  const order = { nomor_order: 'INV-1', status: 'done', done_at: '2026-08-20T03:07:46Z' };
  const lawan = async (payment, o = order) => {
    const id = await postOrderPaymentJournal(db.sbFetch, {}, { payment, order: o, accountId: 'acc-A2' });
    const je = db.tables.journal_entries.find(j => j.id === id);
    const baris = db.tables.journal_lines.filter(l => l.journal_entry_id === id);
    const kode = (cid) => COA.find(([k]) => coaId(k) === cid)[0];
    return { tanggal: je.tanggal, debit: kode(baris.find(l => l.debit > 0).coa_id), kredit: kode(baris.find(l => l.kredit > 0).coa_id) };
  };
  // Dibayar sebelum order selesai → Uang Muka, walau status sekarang 'done' (bug repost 20 Agt)
  assert.deepEqual(await lawan({ id: 'p1', tipe: 'dp', nominal: 100000, created_at: '2026-08-18T06:46:10Z' }), { tanggal: '2026-08-18', debit: '1-1102', kredit: '2-1001' });
  // Dibayar sesudah selesai → menutup Piutang
  assert.deepEqual(await lawan({ id: 'p2', tipe: 'pelunasan', nominal: 50000, created_at: '2026-08-21T02:00:00Z' }), { tanggal: '2026-08-21', debit: '1-1102', kredit: '1-1200' });
  // Refund: uang keluar dari kas, Uang Muka berkurang
  assert.deepEqual(await lawan({ id: 'p3', tipe: 'refund', nominal: -25000, created_at: '2026-08-22T02:00:00Z' }, { nomor_order: 'INV-2', status: 'confirmed' }), { tanggal: '2026-08-22', debit: '2-1001', kredit: '1-1102' });
  // 01.30 WIB 9 Okt = 18.30 UTC 8 Okt → jurnal bertanggal 9 Okt
  assert.equal((await lawan({ id: 'p4', tipe: 'dp', nominal: 1000, created_at: '2026-10-08T18:30:00Z' }, { nomor_order: 'INV-3', status: 'confirmed' })).tanggal, '2026-10-09');
});

// ── Laporan & ekspor (10 Okt 2026): buku besar semua akun, komparasi per akun ──────────

test('buku besar semua akun: saldo awal kumulatif, akun tanpa saldo/mutasi dilewati, memo jadi keterangan', async () => {
  const db = buatDb();
  db.je('2026-08-01', [['1-1101', 5000000, 0], ['3-3001', 0, 5000000]], { memo: 'Saldo awal' });
  db.je('2026-09-03', [['1-1101', 2000000, 0], ['4-1003', 0, 2000000]], { memo: 'Penjualan INV-1' });
  db.je('2026-09-10', [['5-3005', 300000, 0], ['1-1101', 0, 300000]], { memo: 'Bayar listrik' });
  // >1000 jurnal di periode: semuanya ikut (dibaca berhalaman)
  for (let i = 0; i < 1100; i++) db.je('2026-09-20', [['1-1102', 1000, 0], ['2-1001', 0, 1000]]);

  const r = await db.call('GET', 'general-ledger', 'all=1&from=2026-09-01&to=2026-09-30');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const kode = r.data.accounts.map(a => a.coa.kode);
  assert.deepEqual(kode, ['1-1101', '1-1102', '2-1001', '3-3001', '4-1003', '5-3005'], 'urut kode; tanpa akun kosong (1-1300 dst)');
  const kas = r.data.accounts.find(a => a.coa.kode === '1-1101');
  assert.deepEqual([kas.saldo_awal, kas.saldo_akhir, kas.transaksi.length], [5000000, 6700000, 2]);
  assert.equal(kas.transaksi[0].keterangan, 'Penjualan INV-1', 'keterangan baris kosong → memo jurnal');
  const modal = r.data.accounts.find(a => a.coa.kode === '3-3001');
  assert.deepEqual([modal.saldo_awal, modal.transaksi.length], [5000000, 0], 'hanya saldo awal — tetap ikut');
  assert.equal(r.data.accounts.find(a => a.coa.kode === '1-1102').transaksi.length, 1100);
  assert.equal(r.data.total_debit, r.data.total_kredit);
  assert.equal(r.data.total_debit, 2000000 + 300000 + 1100 * 1000);

  // Mode satu akun ikut memakai memo sebagai keterangan; tanpa coa_id & tanpa all → 400
  const satu = await db.call('GET', 'general-ledger', `coa_id=${coaId('5-3005')}&from=2026-09-01&to=2026-09-30`);
  assert.equal(satu.data.transaksi[0].keterangan, 'Bayar listrik');
  assert.equal((await db.call('GET', 'general-ledger', 'from=2026-09-01&to=2026-09-30')).status, 400);
});

test('komparasi laba rugi: rincian per akun, label bulan, bulan tanpa data, beban bersaldo kredit mengurangi', async () => {
  const db = buatDb();
  db.je('2026-09-05', [['1-1101', 2000000, 0], ['4-1003', 0, 2000000]]);
  db.je('2026-09-06', [['4-1006', 100000, 0], ['1-1101', 0, 100000]]);
  db.je('2026-09-07', [['5-1001', 800000, 0], ['1-1300', 0, 800000]]);
  db.je('2026-09-08', [['5-3005', 300000, 0], ['1-1101', 0, 300000]]);
  db.je('2026-10-05', [['1-1101', 3000000, 0], ['4-1003', 0, 3000000]]);
  db.je('2026-10-07', [['5-1001', 1000000, 0], ['1-1300', 0, 1000000]]);
  db.je('2026-10-08', [['1-1101', 50000, 0], ['5-3005', 0, 50000]], { memo: 'Kembalian beban' });

  const r = await db.call('GET', 'pl-comparative', 'period1=2026-09&period2=2026-10');
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.label1, r.data.label2], ['September 2026', 'Oktober 2026']);
  assert.deepEqual(r.data.ada_data, { period1: true, period2: true });
  assert.deepEqual(r.data.rows.map(x => [x.kelompok, x.kode, x.period1, x.period2, x.variance]), [
    ['pendapatan', '4-1003', 2000000, 3000000, 1000000],
    ['pendapatan', '4-1006', -100000, 0, 100000],
    ['hpp', '5-1001', 800000, 1000000, 200000],
    ['beban', '5-3005', 300000, -50000, -350000],
  ]);
  assert.equal(r.data.rows[0].variance_pct, 50);
  assert.equal(r.data.beban.period2, -50000, 'beban bersaldo kredit mengurangi, tidak dibuang');
  assert.equal(r.data.laba_bersih.period2, 3000000 - 1000000 + 50000);

  // /pl dan /pl-aggregate sekarang sama untuk bulan yang sama
  const pl = await db.call('GET', 'pl', 'from=2026-10-01&to=2026-10-31');
  const agg = await db.call('GET', 'pl-aggregate', 'from=2026-10-01&to=2026-10-31');
  const a = agg.data[0];
  assert.equal(pl.data.labaBersih, a.revenue - a.cogs - a.operating_expense);

  // Bulan sebelum buku dimulai: ditandai tanpa data, persen tidak dikarang
  const yoy = await db.call('GET', 'pl-comparative', 'period1=2025-10&period2=2026-10');
  assert.deepEqual(yoy.data.ada_data, { period1: false, period2: true });
  assert.equal(yoy.data.rows.find(x => x.kode === '4-1003').variance_pct, null);
});

test('Mutasi Kas: limit=all memuat semua baris; tanpa limit tetap 500; limit rusak tidak mengosongkan', async () => {
  const { createPembukuanHandler } = await import('../modules/pembukuan-handler.js');
  const db = buatDb();
  for (let i = 0; i < 620; i++) db.je(`2026-09-${String(1 + (i % 28)).padStart(2, '0')}`, [['1-1101', 1000, 0], ['4-1003', 0, 1000]]);
  const kas = createPembukuanHandler({
    sbFetch: db.sbFetch,
    ok: (data) => ({ status: 200, data }),
    err: (message, status) => ({ status, data: { error: message } }),
    respond: (data, status) => ({ status, data }),
  });
  const get = (q) => kas(new Request(`https://api.test/pembukuan?from=2026-09-01&to=2026-09-30${q}`), {}, '', null, ADMIN);
  assert.equal((await get('&limit=all')).data.length, 620);
  assert.equal((await get('')).data.length, 500);
  assert.equal((await get('&limit=abc')).data.length, 500);
  assert.equal((await get('&limit=10')).data.length, 10);
});

test('saldo normal dari kolom COA (Prive = debit walau ekuitas) & neraca saldo menilai sisi dari saldo akhir', async () => {
  const db = buatDb();
  db.je('2026-08-05', [['1-1102', 10000000, 0], ['3-3001', 0, 10000000]]);
  db.je('2026-08-10', [['1-1102', 3000000, 0], ['2-1001', 0, 3000000]]);   // DP masuk
  db.je('2026-08-20', [['3-2001', 500000, 0], ['1-1102', 0, 500000]]);     // prive
  // September: pendapatan diakui > DP baru (Uang Muka bermutasi bersih debit), bank lebih banyak
  // keluar daripada masuk — saldo akhir keduanya tetap di sisi normal.
  db.je('2026-09-05', [['2-1001', 2500000, 0], ['4-1003', 0, 2500000]]);
  db.je('2026-09-08', [['1-1102', 1000000, 0], ['2-1001', 0, 1000000]]);
  db.je('2026-09-12', [['5-3005', 4000000, 0], ['1-1102', 0, 4000000]]);
  db.je('2026-09-20', [['3-2001', 200000, 0], ['1-1102', 0, 200000]]);

  // Buku besar Prive: saldo debit = positif (sisi normalnya) — dulu negatif ("sisi tidak biasa")
  const gl = await db.call('GET', 'general-ledger', `coa_id=${coaId('3-2001')}&from=2026-09-01&to=2026-09-30`);
  assert.equal(gl.status, 200);
  assert.deepEqual([gl.data.coa.normal_balance, gl.data.saldo_awal, gl.data.saldo_akhir], ['debit', 500000, 700000]);
  const semua = await db.call('GET', 'general-ledger', 'all=1&from=2026-09-01&to=2026-09-30');
  const prive = semua.data.accounts.find(a => a.coa.kode === '3-2001');
  assert.deepEqual([prive.saldo_awal, prive.saldo_akhir], [500000, 700000]);

  // Neraca saldo: debit/kredit = mutasi periode, saldo_awal/saldo_akhir kumulatif (positif = sisi
  // normal); akun bersaldo tanpa mutasi bulan ini (Laba Ditahan) ikut tampil
  const tb = await db.call('GET', 'trial-balance', 'from=2026-09-01&to=2026-09-30');
  assert.equal(tb.status, 200);
  assert.deepEqual([tb.data.totalDebit, tb.data.totalKredit, tb.data.balanced], [7700000, 7700000, true]);
  const baris = Object.fromEntries(tb.data.rows.map(r => [r.coa_kode, [r.saldo_awal, r.debit, r.kredit, r.saldo_akhir, r.normal_balance]]));
  assert.deepEqual(Object.keys(baris), ['1-1102', '2-1001', '3-2001', '3-3001', '4-1003', '5-3005']);
  assert.deepEqual(baris['1-1102'], [12500000, 1000000, 4200000, 9300000, 'debit']);
  assert.deepEqual(baris['2-1001'], [3000000, 2500000, 1000000, 1500000, 'kredit']);
  assert.deepEqual(baris['3-2001'], [500000, 200000, 0, 700000, 'debit']);
  assert.deepEqual(baris['3-3001'], [10000000, 0, 0, 10000000, 'kredit']);
  assert.deepEqual(baris['4-1003'], [0, 0, 2500000, 2500000, 'kredit']);
  assert.deepEqual(baris['5-3005'], [0, 4000000, 0, 4000000, 'debit']);
  // Saldo akhir semua akun berimbang (dijumlah sebagai debit − kredit)
  const netAkhir = tb.data.rows.reduce((t, r) => t + (r.normal_balance === 'debit' ? r.saldo_akhir : -r.saldo_akhir), 0);
  assert.equal(netAkhir, 0);
});
