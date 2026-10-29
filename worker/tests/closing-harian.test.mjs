import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';
import { createClosingHarianHandler, runClosingReminders, jamValid, penerimaClosing, bacaPecahan, PECAHAN_RUPIAH } from '../modules/closing-harian-handler.js';
import { saldoKasPerAkun } from '../modules/saldo-kas.js';

// Closing Harian (10 Okt 2026): saldo seharusnya = definisi menu Akun, closing hanya hari
// ini, selisih kas dibukukan ke 5-3014, bank hanya dicatat, revisi append-only, perubahan
// sesudah closing ditandai, privasi gaji, pengingat sekali sehari. Data sintetis.

const D = '2026-10-10';
const KEMARIN = '2026-10-09';
const JAM = (tgl, hhmm) => Date.parse(`${tgl}T${hhmm}:00+07:00`);
const wib = (tgl, hhmm) => new Date(JAM(tgl, hhmm)).toISOString();
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const coaId = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;
const AKUN = { kas: 'a0000000-0000-4000-8000-000000000001', bca: 'a0000000-0000-4000-8000-000000000002' };
const U = { admin: uid(11), admin2: uid(12), cs: uid(13), closing: uid(14), view: uid(15), desain: uid(16), lama: uid(17) };
const USER = {
  admin: { userId: U.admin, nama: 'Admin Satu', permissions: ['all'] },
  cs: { userId: U.cs, nama: 'CS Toko', permissions: ['keuangan', 'penjualan'] },
  closing: { userId: U.closing, nama: 'Kasir', permissions: ['keuangan:closing_harian'] },
  view: { userId: U.view, nama: 'Viewer', permissions: ['keuangan:view'] },
  desain: { userId: U.desain, nama: 'Desainer', permissions: ['timeline', 'penjualan'] },
};
const ORD = { A: uid(101), B: uid(102), C: uid(103), D: uid(104), E: uid(105), F: uid(106), G: uid(107) };
const PAY = { A: uid(201), B: uid(202), C: uid(203), D: uid(204) };
const PO = { satu: uid(301), dua: uid(302) };
const SUP = uid(401);

const COA = [
  ['1-1101', 'Kas Kecil', 'asset', AKUN.kas], ['1-1102', 'Bank BCA', 'asset', AKUN.bca], ['1-1103', 'Bank BRI', 'asset', null],
  ['1-1300', 'Persediaan Bahan Baku', 'asset'], ['2-1001', 'Uang Muka Customer', 'liability'], ['2-1002', 'Hutang Usaha', 'liability'],
  ['2-1004', 'Hutang Gaji', 'liability'], ['3-3001', 'Laba Ditahan', 'equity'], ['4-1003', 'Penjualan Produk', 'revenue'],
  ['4-9001', 'Pendapatan Lain-lain', 'revenue'], ['5-1001', 'HPP Penjualan', 'expense'], ['5-3004', 'Biaya BBM', 'expense'],
  ['5-3014', 'Selisih Kas', 'expense'],
];
const SOURCE_TYPES = ['order_payment', 'purchase', 'hutang_payment', 'transfer', 'manual', 'order_done', 'order_ppn', 'order_pph',
  'closing', 'order_vendor_jasa', 'opening_balance', 'payroll', 'employee_loan', 'subscription', 'order_material_audit', 'stock_count', 'selisih_kas'];

function buatDb({ maxRows = 1000, jamClosing = '16:30:00', closed = false } = {}) {
  let nomor = 0;
  const T = {
    chart_of_accounts: COA.map(([kode, nama, tipe, akun]) => ({
      id: coaId(kode), kode, nama, tipe, is_header: false, linked_account_id: akun || null,
      normal_balance: ['asset', 'expense'].includes(tipe) ? 'debit' : 'kredit',
    })),
    accounts: [
      { id: AKUN.kas, nama: 'Kas Kecil', tipe: 'kas', saldo_awal: 500000, created_at: '2026-06-01T00:00:00.000Z' },
      { id: AKUN.bca, nama: 'Bank BCA', tipe: 'bank', saldo_awal: 2000000, created_at: '2026-06-01T00:00:01.000Z' },
    ],
    journal_entries: [], journal_lines: [], orders: [], order_items: [], order_payments: [], order_timeline: [],
    purchases: [], suppliers: [], goods_receipts: [], closing_harian: [], notifications: [], push_subscriptions: [],
    closed_periods: closed ? [{ id: uid(990), period_start: '2026-10-01', period_end: '2026-10-31' }] : [],
    settings: [{ id: 1, closing_reminder_time: jamClosing }],
    roles: [
      { id: 'r-admin', permissions: ['all'] }, { id: 'r-cs', permissions: ['keuangan', 'penjualan'] },
      { id: 'r-closing', permissions: ['keuangan:closing_harian'] }, { id: 'r-view', permissions: ['keuangan:view'] },
      { id: 'r-desain', permissions: ['timeline', 'penjualan'] },
    ],
    app_users: [
      { id: U.admin, nama: 'Admin Satu', active: true, role_id: 'r-admin' },
      { id: U.admin2, nama: 'Admin Dua', active: true, role_id: 'r-admin' },
      { id: U.cs, nama: 'CS Toko', active: true, role_id: 'r-cs' },
      { id: U.closing, nama: 'Kasir', active: true, role_id: 'r-closing' },
      { id: U.view, nama: 'Viewer', active: true, role_id: 'r-view' },
      { id: U.desain, nama: 'Desainer', active: true, role_id: 'r-desain' },
      { id: U.lama, nama: 'Mantan', active: false, role_id: 'r-admin' },
    ],
  };
  T.push_subscriptions.push(
    { id: uid(951), user_id: U.admin, endpoint: 'https://push.test/1', p256dh: 'x', auth: 'y', app: 'erp' },
    { id: uid(952), user_id: U.admin2, endpoint: 'https://push.test/2', p256dh: 'x', auth: 'y', app: 'erp' },
    { id: uid(953), user_id: U.cs, endpoint: 'https://push.test/3', p256dh: 'x', auth: 'y', app: 'erp' },
  );
  const emu = createPostgrestEmulator({
    tables: T,
    maxRows,
    relations: {
      journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
      app_users: { roles: { table: 'roles', many: false, local: 'role_id' } },
    },
    cascades: { journal_entries: [['journal_lines', 'journal_entry_id']] },
    beforeWrite: ({ method, table, row }) => {
      if (table === 'journal_entries' && method === 'POST') {
        if (!SOURCE_TYPES.includes(row.source_type)) throw { code: '23514', message: 'violates check constraint journal_entries_source_type_check' };
        row.nomor = `JU-W${++nomor}`;
      }
      if (table === 'closing_harian' && method === 'POST' && T.closing_harian.some((r) => r.tanggal === row.tanggal && r.revisi === row.revisi)) {
        throw { code: '23505', message: 'duplicate key value violates unique constraint "closing_harian_tanggal_revisi_key"' };
      }
      if (table === 'closing_harian' && method === 'POST') row.closed_at = new Date(clock.now).toISOString();
    },
  });
  const clock = { now: JAM(D, '16:45') };
  const pushes = [];
  const push = async (subs, payload) => { pushes.push({ subs, payload }); return { sent: subs.length }; };
  const handler = createClosingHarianHandler({
    sbFetch: emu.sbFetch,
    ok: (data) => ({ status: 200, data }),
    err: (message, status) => ({ status, data: { error: message } }),
    respond: (data, status) => ({ status, data }),
    now: () => clock.now,
    push,
  });
  const call = (method, sub, { query = '', body, user = USER.admin } = {}) => handler(
    new Request(`https://api.test/closing-harian${sub ? `/${sub}` : ''}${query ? `?${query}` : ''}`, body === undefined ? { method } : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    {}, '', sub || null, user, null,
  );
  let seq = 0;
  const je = (tanggal, jam, source_type, lines, { memo = null, source_id = null, created_by = null } = {}) => {
    const id = uid(5000 + ++seq);
    T.journal_entries.push({ id, nomor: `JU-${seq}`, tanggal, created_at: wib(tanggal, jam), memo, source_type, source_id, created_by });
    for (const [kode, debit, kredit] of lines) {
      T.journal_lines.push({ id: `${id}-${kode}-${debit}-${kredit}`, journal_entry_id: id, coa_id: coaId(kode), debit, kredit });
    }
    return id;
  };
  const order = (key, nomor_order, harga, created, extra = {}) => {
    T.orders.push({ id: ORD[key], nomor_order, customer_nama: `Toko ${key}`, order_type: 'direct', status: 'confirmed', diskon: 0, diskon_flat: 0, created_at: created, ...extra });
    T.order_items.push({ id: uid(1000 + T.order_items.length), order_id: ORD[key], qty: 1, harga_satuan: harga });
  };
  return { T, emu, call, je, order, pushes, push, clock };
}

/** Satu hari sintetis lengkap. Kas Kecil: 750.000 + 200.000 − 700.000 = 250.000; BCA: 2.000.000 + 1.600.000 − 1.000.000. */
function isiHari(db) {
  const { T, je, order } = db;
  // Saldo awal Kas dari kolom akun; jurnal opening_balance-nya WAJIB dilewati (tidak dobel)
  je('2026-08-01', '08:00', 'opening_balance', [['1-1101', 500000, 0], ['3-3001', 0, 500000]], { source_id: AKUN.kas });
  // Kemarin
  order('A', 'INV-A', 300000, wib(KEMARIN, '09:00'), { status: 'done' });
  T.order_payments.push({ id: PAY.A, order_id: ORD.A, tipe: 'dp', nominal: 300000, created_at: wib(KEMARIN, '09:10') });
  je(KEMARIN, '09:10', 'order_payment', [['1-1101', 300000, 0], ['2-1001', 0, 300000]], { source_id: PAY.A, memo: 'DP #1 - INV-A' });
  je(KEMARIN, '15:00', 'manual', [['5-3004', 50000, 0], ['1-1101', 0, 50000]], { memo: 'Bensin motor', created_by: U.cs });
  // Batas hari WIB: 23.30 kemarin bukan hari ini, 00.30 hari ini ikut
  order('F', 'INV-F', 100000, wib(KEMARIN, '23:30'), { status: 'draft' });
  order('G', 'INV-G', 1000000, wib(D, '00:30'), { status: 'draft', diskon: 10 });
  // Pembayaran hari ini: tunai (B), BCA (C), dan satu tanpa jurnal (D)
  order('B', 'INV-B', 200000, wib(KEMARIN, '10:00'), { status: 'handover_pending' });
  T.order_payments.push({ id: PAY.B, order_id: ORD.B, tipe: 'lunas', nominal: 200000, created_at: wib(D, '10:00') });
  je(D, '10:00', 'order_payment', [['1-1101', 200000, 0], ['2-1001', 0, 200000]], { source_id: PAY.B, memo: 'Lunas - INV-B' });
  order('C', 'INV-C', 1500000, wib(KEMARIN, '11:00'));
  T.order_payments.push({ id: PAY.C, order_id: ORD.C, tipe: 'dp', nominal: 1500000, created_at: wib(D, '11:00') });
  je(D, '11:00', 'order_payment', [['1-1102', 1500000, 0], ['2-1001', 0, 1500000]], { source_id: PAY.C, memo: 'DP #1 - INV-C' });
  order('D', 'INV-D', 250000, wib(KEMARIN, '12:00'));
  T.order_payments.push({ id: PAY.D, order_id: ORD.D, tipe: 'dp', nominal: 250000, created_at: wib(D, '11:30') });
  // Kas keluar ke HPP dan ke akun pendapatan (dua-duanya ditandai)
  je(D, '12:00', 'manual', [['5-1001', 75000, 0], ['1-1101', 0, 75000]], { memo: 'Beli lem', created_by: U.cs });
  je(D, '13:00', 'manual', [['4-9001', 405000, 0], ['1-1101', 0, 405000]], { memo: 'Kembalikan uang pelanggan', created_by: U.cs });
  // Setor kas ke BCA
  je(D, '14:00', 'transfer', [['1-1102', 100000, 0], ['1-1101', 0, 100000]], { source_id: uid(601), memo: 'Setor kas' });
  // Gaji — nama di memo lama TIDAK boleh muncul di closing
  je(D, '14:30', 'payroll', [['2-1004', 1000000, 0], ['1-1102', 0, 1000000]], { source_id: uid(701), memo: 'Gaji Oktober — Budi Santoso' });
  // PO-001 tunai dikonfirmasi hari ini + barang datang; PO-002 kredit (dikonfirmasi 8 Okt) di-void hari ini
  T.suppliers.push({ id: SUP, nama: 'CV Akrilik' });
  T.purchases.push({ id: PO.satu, nomor_purchase: 'PO-001', tipe: 'cash', status: 'received', total_amount: 120000, supplier_id: SUP });
  T.purchases.push({ id: PO.dua, nomor_purchase: 'PO-002', tipe: 'credit', status: 'voided', total_amount: 400000, supplier_id: SUP });
  je(D, '15:00', 'purchase', [['1-1300', 120000, 0], ['1-1101', 0, 120000]], { source_id: PO.satu, memo: 'PO-001' });
  je('2026-10-08', '10:00', 'purchase', [['1-1300', 400000, 0], ['2-1002', 0, 400000]], { source_id: PO.dua });
  je(D, '15:30', 'purchase', [['2-1002', 400000, 0], ['1-1300', 0, 400000]], { source_id: PO.dua, memo: 'Reversal Void PO' });
  T.goods_receipts.push({ id: uid(801), purchase_id: PO.satu, status: 'confirmed', received_date: D, created_at: wib(D, '15:10') });
  // Riwayat status: A selesai (baris lampiran status_from = status_to diabaikan), E dibatalkan
  order('E', 'INV-E', 700000, wib('2026-10-05', '10:00'), { status: 'cancelled' });
  T.order_timeline.push({ id: uid(901), order_id: ORD.A, status_from: 'handover_pending', status_to: 'done', created_at: wib(D, '09:30') });
  T.order_timeline.push({ id: uid(902), order_id: ORD.A, status_from: 'done', status_to: 'done', created_at: wib(D, '09:40') });
  T.order_timeline.push({ id: uid(903), order_id: ORD.E, status_from: 'confirmed', status_to: 'cancelled', created_at: wib(D, '10:30') });
}

const bodyClosing = (lap, fisik, extra = {}) => ({
  tanggal: lap.tanggal,
  revisi_dasar: lap.closing?.revisi || 0,
  akun: lap.akun.map((a) => ({ account_id: a.account_id, saldo_sistem: a.saldo_sistem, saldo_fisik: fisik[a.nama] ?? null })),
  catatan: 'Uang kurang, belum ketemu',
  ...extra,
});
const jurnalSelisih = (db) => db.T.journal_entries.filter((j) => j.source_type === 'selisih_kas');
const barisJurnal = (db, jeId) => db.T.journal_lines.filter((l) => l.journal_entry_id === jeId)
  .map((l) => [db.T.chart_of_accounts.find((c) => c.id === l.coa_id).kode, l.debit, l.kredit]);

test('laporan hari ini: saldo = definisi menu Akun, rekap order/pembayaran/PO, perlu dicek, privasi gaji', async () => {
  const db = buatDb();
  isiHari(db);
  const r = await db.call('GET', null, { user: USER.cs });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const lap = r.data;
  assert.equal(lap.tanggal, D);
  assert.equal(lap.bisa_closing, true);
  assert.equal(lap.status, 'belum');

  const ringkas = lap.akun.map((a) => [a.nama, a.tipe, a.saldo_awal, a.masuk, a.keluar, a.saldo_sistem]);
  assert.deepEqual(ringkas, [
    ['Kas Kecil', 'kas', 750000, 200000, 700000, 250000],
    ['Bank BCA', 'bank', 2000000, 1600000, 1000000, 2600000],
  ], 'jurnal opening_balance dilewati, transfer & PO tunai ikut, BRI tak tertaut tidak muncul');
  // Sama dengan menu Akun (helper yang sama, tanpa batas tanggal — tidak ada jurnal masa depan)
  const akunMenu = await saldoKasPerAkun(db.emu.sbFetch, {});
  assert.deepEqual(akunMenu.map((a) => a.saldo), [250000, 2600000]);

  const kas = lap.akun[0];
  assert.deepEqual(kas.mutasi.map((m) => [m.jam, m.sumber, m.masuk, m.keluar]), [
    ['10:00', 'order_payment', 200000, 0], ['12:00', 'manual', 0, 75000], ['13:00', 'manual', 0, 405000],
    ['14:00', 'transfer', 0, 100000], ['15:00', 'purchase', 0, 120000],
  ]);
  assert.equal(kas.mutasi[1].akun_lawan, '5-1001 HPP Penjualan');
  assert.equal(kas.mutasi[1].oleh, 'CS Toko');
  assert.equal(kas.mutasi[3].akun_lawan, 'Bank BCA');
  const gaji = lap.akun[1].mutasi.find((m) => m.sumber === 'payroll');
  assert.equal(gaji.keterangan, 'Gaji karyawan — rincian di HR');
  assert.ok(!JSON.stringify(lap).includes('Budi'), 'nama karyawan dari memo gaji tidak bocor');

  assert.deepEqual(lap.penjualan.order_baru.daftar.map((o) => [o.nomor, o.nilai]), [['INV-G', 900000]], 'order 00.30 WIB hari ini ikut, 23.30 kemarin tidak');
  assert.deepEqual(lap.penjualan.order_selesai.daftar.map((o) => o.nomor), ['INV-A']);
  assert.deepEqual(lap.penjualan.order_batal.daftar.map((o) => o.nomor), ['INV-E']);
  assert.deepEqual(lap.penjualan.pembayaran.map((p) => [p.nomor, p.tipe, p.nominal, p.akun, p.tunai]), [
    ['INV-B', 'lunas', 200000, 'Kas Kecil', true], ['INV-C', 'dp', 1500000, 'Bank BCA', false],
  ]);
  assert.deepEqual(lap.pengadaan.po_dikonfirmasi.map((p) => [p.nomor, p.supplier, p.tipe, p.nilai]), [['PO-001', 'CV Akrilik', 'cash', 120000]]);
  assert.deepEqual(lap.pengadaan.po_dibatalkan.map((p) => p.nomor), ['PO-002']);
  assert.deepEqual(lap.pengadaan.barang_diterima.map((g) => g.nomor), ['PO-001']);
  assert.deepEqual(lap.lainnya.transfer.map((t) => [t.dari, t.ke, t.nominal]), [['Kas Kecil', 'Bank BCA', 100000]]);
  assert.deepEqual(lap.lainnya.kas_manual.map((m) => [m.keterangan, m.keluar]), [['Beli lem', 75000], ['Kembalikan uang pelanggan', 405000]]);

  const cek = lap.perlu_dicek.map((c) => c.jenis);
  assert.deepEqual(cek, ['pembayaran_tanpa_jurnal', 'pembayaran_tunai', 'akun_tidak_lazim', 'akun_tidak_lazim']);
  assert.match(lap.perlu_dicek[0].pesan, /INV-D Rp250\.000/);
  assert.match(lap.perlu_dicek[1].pesan, /1 pembayaran dicatat TUNAI \(Rp200\.000\)/);
  assert.match(lap.perlu_dicek[2].pesan, /5-1001 HPP Penjualan.*HPP sudah dihitung otomatis/);
  assert.match(lap.perlu_dicek[3].pesan, /4-9001 Pendapatan Lain-lain.*fitur Refund/);

  // Tanggal lalu boleh dilihat, tidak boleh di-closing; masa depan ditolak
  const kemarin = await db.call('GET', null, { query: `tanggal=${KEMARIN}` });
  assert.equal(kemarin.data.bisa_closing, false);
  assert.deepEqual(kemarin.data.akun.map((a) => a.saldo_sistem), [750000, 2000000]);
  assert.equal((await db.call('GET', null, { query: 'tanggal=2026-10-11' })).status, 422);
});

test('izin eksak: CS (modul keuangan), kunci closing_harian, Admin boleh; keuangan:view & desain 403', async () => {
  const db = buatDb();
  for (const u of ['admin', 'cs', 'closing']) assert.equal((await db.call('GET', null, { user: USER[u] })).status, 200, u);
  for (const u of ['view', 'desain']) assert.equal((await db.call('GET', null, { user: USER[u] })).status, 403, u);
  assert.equal((await db.call('POST', null, { user: USER.view, body: {} })).status, 403);
});

test('simpan closing: validasi 422/409 tanpa jurnal; kurang kas dibukukan Dr 5-3014 / Cr kas, bank hanya dicatat, Admin diberi tahu', async () => {
  const db = buatDb();
  isiHari(db);
  const lap = (await db.call('GET', null, { user: USER.cs })).data;

  const salah = [
    [{ ...bodyClosing(lap, { 'Kas Kecil': 230000 }), tanggal: KEMARIN }, 422, /hanya bisa untuk hari ini/],
    [bodyClosing(lap, { 'Bank BCA': 2600000 }), 422, /Isi uang yang dihitung untuk Kas Kecil/],
    [bodyClosing(lap, { 'Kas Kecil': 230000 }, { catatan: '  ' }), 422, /tulis catatan/],
    [bodyClosing(lap, { 'Kas Kecil': -5 }), 422, /tidak valid/],
    [{ ...bodyClosing(lap, { 'Kas Kecil': 230000 }), revisi_dasar: 3 }, 409, /sudah di-closing lagi/],
    [{ ...bodyClosing(lap, { 'Kas Kecil': 230000 }), akun: bodyClosing(lap, { 'Kas Kecil': 230000 }).akun.map((a, i) => (i === 0 ? { ...a, saldo_sistem: 260000 } : a)) }, 409, /berubah sejak halaman dibuka/],
  ];
  for (const [body, status, pesan] of salah) {
    const r = await db.call('POST', null, { user: USER.cs, body });
    assert.equal(r.status, status, JSON.stringify(r.data));
    assert.match(r.data.error, pesan);
  }
  assert.equal(jurnalSelisih(db).length, 0);
  assert.equal(db.T.closing_harian.length, 0);

  const r = await db.call('POST', null, { user: USER.cs, body: bodyClosing(lap, { 'Kas Kecil': 230000, 'Bank BCA': 2590000 }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(db.T.closing_harian.length, 1);
  const row = db.T.closing_harian[0];
  assert.deepEqual([row.tanggal, row.revisi, row.closed_by, row.closed_by_nama, row.catatan], [D, 1, U.cs, 'CS Toko', 'Uang kurang, belum ketemu']);
  assert.deepEqual(row.akun.map((a) => [a.nama, a.saldo_sistem, a.saldo_fisik, a.selisih, !!a.je_id]), [
    ['Kas Kecil', 250000, 230000, -20000, true], ['Bank BCA', 2600000, 2590000, -10000, false],
  ]);
  assert.ok(!JSON.stringify(row.ringkasan).includes('Bensin'), 'snapshot tanpa teks memo');

  const sel = jurnalSelisih(db);
  assert.equal(sel.length, 1);
  assert.deepEqual([sel[0].tanggal, sel[0].source_id, sel[0].created_by], [D, row.id, U.cs]);
  assert.deepEqual(barisJurnal(db, sel[0].id), [['5-3014', 20000, 0], ['1-1101', 0, 20000]]);

  // Sesudah closing: kas aplikasi = uang fisik, status sudah
  assert.equal(r.data.status, 'sudah');
  assert.deepEqual(r.data.akun.map((a) => a.saldo_sistem), [230000, 2600000]);
  assert.equal(r.data.closing.revisi, 1);

  // Admin (selain yang closing) diberi tahu selisih kas; bank tidak disebut
  const notif = db.T.notifications.filter((n) => n.type === 'closing_selisih');
  assert.deepEqual(notif.map((n) => n.user_id).sort(), [U.admin, U.admin2].sort());
  assert.match(notif[0].body, /Kas Kecil kurang Rp20\.000 · oleh CS Toko/);
  assert.ok(notif.every((n) => n.ref_id === D), 'ref_id = tanggal closing (tautan bell)');
  assert.ok(!notif[0].body.includes('BCA'));
  assert.equal(db.pushes.length, 1);
  assert.equal(db.pushes[0].payload.url, `/?closing=${D}`);
});

test('closing tanpa selisih: tanpa jurnal & catatan boleh kosong; periode tutup buku ditolak', async () => {
  const db = buatDb();
  isiHari(db);
  const lap = (await db.call('GET', null)).data;
  const r = await db.call('POST', null, { body: bodyClosing(lap, { 'Kas Kecil': 250000 }, { catatan: '' }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(jurnalSelisih(db).length, 0);
  assert.equal(db.T.notifications.length, 0);
  assert.equal(db.T.closing_harian[0].akun[1].saldo_fisik, null, 'bank tidak dicek = null');

  const tutup = buatDb({ closed: true });
  isiHari(tutup);
  const lap2 = (await tutup.call('GET', null)).data;
  const r2 = await tutup.call('POST', null, { body: bodyClosing(lap2, { 'Kas Kecil': 250000 }) });
  assert.equal(r2.status, 422);
  assert.match(r2.data.error, /sudah ditutup/);
});

test('berubah sesudah closing: transaksi baru/dihapus & saldo awal diubah ditandai; closing ulang hanya membukukan selisih baru', async () => {
  const db = buatDb();
  isiHari(db);
  const lap = (await db.call('GET', null)).data;
  await db.call('POST', null, { body: bodyClosing(lap, { 'Kas Kecil': 230000 }) });

  // Biaya yang terlupa dicatat sesudah closing (kas keluar 10.000)
  db.je(D, '17:10', 'manual', [['5-3004', 10000, 0], ['1-1101', 0, 10000]], { memo: 'Parkir', created_by: U.cs });
  const g1 = (await db.call('GET', null)).data;
  assert.equal(g1.status, 'berubah');
  assert.equal(g1.berubah.baris_baru.length, 1);
  assert.equal(g1.berubah.baris_baru[0].keterangan, 'Parkir');
  assert.deepEqual(g1.berubah.akun.map((a) => [a.nama, a.saldo_saat_closing, a.saldo_sekarang]), [['Kas Kecil', 250000, 240000]]);
  assert.ok(g1.perlu_dicek.some((c) => c.jenis === 'berubah_sesudah_closing' && /Closing ulang/.test(c.pesan)));

  // Closing ulang: uang fisik tetap 230.000, saldo kini 220.000 → lebih 10.000 dibukukan balik
  assert.equal(g1.akun[0].saldo_sistem, 220000);
  const r = await db.call('POST', null, { body: bodyClosing(g1, { 'Kas Kecil': 230000 }, { catatan: 'Ternyata bayar parkir' }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.status, 'sudah');
  assert.deepEqual(db.T.closing_harian.map((c) => c.revisi), [1, 2]);
  const sel = jurnalSelisih(db);
  assert.equal(sel.length, 2);
  assert.match(sel[1].memo, /\(revisi 2\)/);
  assert.deepEqual(barisJurnal(db, sel[1].id), [['1-1101', 10000, 0], ['5-3014', 0, 10000]]);
  assert.equal(r.data.akun[0].saldo_sistem, 230000);
  assert.equal(r.data.revisi.length, 2);

  // Pembayaran yang jurnalnya dihapus sesudah closing → baris hilang
  const jeB = db.T.journal_entries.find((j) => j.source_id === PAY.B).id;
  await db.emu.sbFetch({}, `/journal_entries?id=eq.${jeB}`, { method: 'DELETE' });
  const g2 = (await db.call('GET', null)).data;
  assert.equal(g2.status, 'berubah');
  assert.deepEqual(g2.berubah.baris_hilang.map((b) => [b.je_id, b.nominal]), [[jeB, 200000]]);

  // Saldo awal akun diubah sesudah closing → saldo bergeser walau baris hari ini sama
  const db2 = buatDb();
  isiHari(db2);
  const l2 = (await db2.call('GET', null)).data;
  await db2.call('POST', null, { body: bodyClosing(l2, { 'Kas Kecil': 250000 }) });
  db2.T.accounts[1].saldo_awal = 2100000;
  const g3 = (await db2.call('GET', null)).data;
  assert.equal(g3.status, 'berubah');
  assert.deepEqual(g3.berubah.akun.map((a) => a.nama), ['Bank BCA']);
  assert.deepEqual([g3.berubah.baris_baru.length, g3.berubah.baris_hilang.length], [0, 0]);
});

test('tekan dua kali: satu revisi tersimpan, jurnal selisih yang kalah dihapus lagi', async () => {
  const db = buatDb();
  isiHari(db);
  const lap = (await db.call('GET', null)).data;
  const body = bodyClosing(lap, { 'Kas Kecil': 240000 });
  const hasil = await Promise.all([db.call('POST', null, { body }), db.call('POST', null, { body })]);
  assert.deepEqual(hasil.map((h) => h.status).sort(), [201, 409], JSON.stringify(hasil.map((h) => h.data.error)));
  assert.equal(db.T.closing_harian.length, 1);
  assert.equal(jurnalSelisih(db).length, 1);
  assert.equal(jurnalSelisih(db)[0].source_id, db.T.closing_harian[0].id);
});

test('saldoKasPerAkun: >1000 jurnal dibaca berhalaman, opening_balance dilewati, sampai tanggal', async () => {
  const db = buatDb();
  db.je('2026-08-01', '08:00', 'opening_balance', [['1-1101', 500000, 0], ['3-3001', 0, 500000]], { source_id: AKUN.kas });
  for (let i = 0; i < 1100; i++) db.je('2026-10-01', '09:00', 'manual', [['1-1101', 1000, 0], ['4-9001', 0, 1000]]);
  db.je('2026-10-12', '09:00', 'manual', [['5-3004', 5000, 0], ['1-1101', 0, 5000]]);
  const semua = await saldoKasPerAkun(db.emu.sbFetch, {});
  assert.equal(semua[0].saldo, 500000 + 1100000 - 5000, 'menu Akun: semua tanggal');
  const sampai = await saldoKasPerAkun(db.emu.sbFetch, {}, { sampai: '2026-10-01' });
  assert.deepEqual([sampai[0].saldo_sebelum, sampai[0].masuk, sampai[0].keluar, sampai[0].saldo], [500000, 1100000, 0, 1600000]);
  assert.ok(db.emu.calls.some((c) => c.path.includes('offset=1000')), 'halaman kedua dibaca');
});

test('riwayat: hari ber-closing & hari terlewat, total selisih kas dibukukan', async () => {
  const db = buatDb();
  isiHari(db);
  const lap = (await db.call('GET', null)).data;
  await db.call('POST', null, { body: bodyClosing(lap, { 'Kas Kecil': 230000, 'Bank BCA': 2600000 }) });
  const r = await db.call('GET', 'riwayat', { query: 'from=2026-10-01&to=2026-10-10' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.hari.map((h) => [h.tanggal, h.status]), [[D, 'sudah'], [KEMARIN, 'tidak'], ['2026-10-08', 'tidak']]);
  assert.deepEqual([r.data.hari[0].selisih_kas_dibukukan, r.data.hari[0].closed_by_nama], [-20000, 'Admin Satu']);
  assert.deepEqual(r.data.ringkasan, { hari_closing: 1, hari_terlewat: 2, selisih_kas_dibukukan: -20000 });
  assert.equal((await db.call('GET', 'riwayat', { query: 'from=2026-10-10&to=2026-10-01' })).status, 422);
});

test('pengaturan jam pengingat: bawaan 16.30, hanya Admin yang mengubah, 06.00–20.59', async () => {
  const db = buatDb();
  assert.deepEqual((await db.call('GET', 'pengaturan', { user: USER.cs })).data, { jam_pengingat: '16:30', bawaan: '16:30', modal_laci: {} });
  assert.equal((await db.call('PUT', 'pengaturan', { user: USER.cs, body: { jam_pengingat: '17:00' } })).status, 403);
  for (const salah of ['21:00', '05:59', '17.00', 'besok']) {
    assert.equal((await db.call('PUT', 'pengaturan', { body: { jam_pengingat: salah } })).status, 422, salah);
  }
  const r = await db.call('PUT', 'pengaturan', { body: { jam_pengingat: '17:15' } });
  assert.deepEqual([r.status, r.data.jam_pengingat, db.T.settings[0].closing_reminder_time], [200, '17:15', '17:15']);
  assert.equal(jamValid('16:30:00'), '16:30');
  assert.equal(jamValid('24:00'), null);
});

// ── Pecahan & modal laci (pemilik 29 Okt 2026) ─────────────────────────────
test('bacaPecahan: kunci dikenal, lembar bulat, total, nol dibuang', () => {
  assert.equal(bacaPecahan(undefined), null);
  assert.equal(bacaPecahan({ k100000: 0 }), null, 'semua nol = tidak dihitung per lembar');
  assert.deepEqual(bacaPecahan({ c500: 3, k100000: 2, k2000: 0 }), { pecahan: { k100000: 2, c500: 3 }, total: 201500 });
  assert.match(bacaPecahan({ k75000: 1 }).error, /tidak dikenal/);
  assert.match(bacaPecahan({ k50000: 1.5 }).error, /bilangan bulat/);
  assert.match(bacaPecahan({ k50000: -1 }).error, /bilangan bulat/);
  assert.match(bacaPecahan([1]).error, /tidak valid/);
  assert.deepEqual(PECAHAN_RUPIAH.map((p) => p.nilai), [100000, 50000, 20000, 10000, 5000, 2000, 1000, 1000, 500, 200, 100]);
});

test('closing per lembar: pecahan kas tersimpan, wajib sama dengan uang dihitung; pecahan bank diabaikan', async () => {
  const db = buatDb();
  isiHari(db);
  const lap = (await db.call('GET', null, { user: USER.cs })).data;
  const dengan = (pecahanKas, pecahanBca) => {
    const b = bodyClosing(lap, { 'Kas Kecil': 250000, 'Bank BCA': 2600000 }, { catatan: '' });
    b.akun = b.akun.map((a) => ({ ...a, pecahan: a.account_id === AKUN.kas ? pecahanKas : pecahanBca }));
    return b;
  };
  const tolak = [
    [{ k100000: 2, k20000: 2 }, /Jumlah pecahan Kas Kecil \(Rp240\.000\) tidak sama dengan uang dihitung \(Rp250\.000\)/],
    [{ k100000: 2, x50000: 1 }, /Pecahan x50000 tidak dikenal/],
    [{ k100000: 2.5 }, /bilangan bulat/],
  ];
  for (const [pc, pesan] of tolak) {
    const r = await db.call('POST', null, { user: USER.cs, body: dengan(pc) });
    assert.equal(r.status, 422, JSON.stringify(r.data));
    assert.match(r.data.error, pesan);
  }
  assert.equal(db.T.closing_harian.length, 0);

  const r = await db.call('POST', null, { user: USER.cs, body: dengan({ k100000: 2, k20000: 2, k5000: 1, c500: 10, k1000: 0 }, { k100000: 26 }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const akun = db.T.closing_harian[0].akun;
  assert.deepEqual(akun.find((a) => a.nama === 'Kas Kecil').pecahan, { k100000: 2, k20000: 2, k5000: 1, c500: 10 });
  assert.equal(akun.find((a) => a.nama === 'Bank BCA').pecahan, null, 'bank tidak dihitung per lembar');
  assert.equal(r.data.closing.akun.find((a) => a.nama === 'Kas Kecil').pecahan.k100000, 2, 'tampil lagi di closing tersimpan');
});

test('modal laci: Admin mengatur per akun kas, tampil di laporan & ikut snapshot closing; bukan kas / angka salah ditolak', async () => {
  const db = buatDb();
  isiHari(db);
  assert.equal((await db.call('PUT', 'pengaturan', { user: USER.cs, body: { modal_laci: { [AKUN.kas]: 300000 } } })).status, 403);
  const salah = [
    [{ modal_laci: { [AKUN.bca]: 300000 } }, /akun bertipe kas/],
    [{ modal_laci: { [AKUN.kas]: -1 } }, /rupiah bulat/],
    [{ modal_laci: { [AKUN.kas]: 1500.5 } }, /rupiah bulat/],
    [{ modal_laci: { 'bukan-uuid': 1 } }, /tidak valid/],
    [{ modal_laci: [] }, /tidak valid/],
    [{}, /Tidak ada yang diubah/],
  ];
  for (const [body, pesan] of salah) {
    const r = await db.call('PUT', 'pengaturan', { body });
    assert.equal(r.status, 422, JSON.stringify([body, r.data]));
    assert.match(r.data.error, pesan);
  }
  const atur = await db.call('PUT', 'pengaturan', { body: { modal_laci: { [AKUN.kas]: 300000 } } });
  assert.deepEqual([atur.status, atur.data.modal_laci], [200, { [AKUN.kas]: 300000 }]);
  // Ubah jam saja tidak menghapus modal laci
  const jam = await db.call('PUT', 'pengaturan', { body: { jam_pengingat: '17:00' } });
  assert.deepEqual([jam.data.jam_pengingat, jam.data.modal_laci], ['17:00', { [AKUN.kas]: 300000 }]);

  const lap = (await db.call('GET', null, { user: USER.cs })).data;
  assert.deepEqual(lap.akun.map((a) => [a.nama, a.modal_laci]), [['Kas Kecil', 300000], ['Bank BCA', null]]);
  const r = await db.call('POST', null, { user: USER.cs, body: bodyClosing(lap, { 'Kas Kecil': 250000 }, { catatan: '' }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(db.T.closing_harian[0].akun.find((a) => a.nama === 'Kas Kecil').modal_laci, 300000, 'modal saat closing tercatat');
  assert.equal(jurnalSelisih(db).length, 0, 'modal laci tidak membuat jurnal apa pun');

  const hapus = await db.call('PUT', 'pengaturan', { body: { modal_laci: { [AKUN.kas]: 0 } } });
  assert.deepEqual(hapus.data.modal_laci, {});
  assert.equal((await db.call('GET', null, { user: USER.cs })).data.akun[0].modal_laci, null);
});

test('pengingat: sekali sehari sejak jam pengingat, hanya hari beraktivitas & belum closing, penerima izin closing', async () => {
  const db = buatDb();
  isiHari(db);
  const jalan = (hhmm, tgl = D) => runClosingReminders({ sbFetch: db.emu.sbFetch, env: {}, now: new Date(JAM(tgl, hhmm)), push: db.push });

  assert.equal((await jalan('16:25')).skipped, 'belum jamnya');
  assert.equal((await jalan('21:05')).skipped, 'di luar jam');
  const r = await jalan('16:35');
  assert.equal(r.notified, 4, JSON.stringify(r));
  const notif = db.T.notifications.filter((n) => n.type === 'closing_harian');
  assert.deepEqual(notif.map((n) => n.user_id).sort(), [U.admin, U.admin2, U.cs, U.closing].sort(), 'Admin, CS (modul keuangan), kunci closing; bukan viewer/desain/nonaktif');
  assert.ok(notif.every((n) => n.ref_id === D && n.title === 'Closing kas hari ini'));
  assert.ok(!/selesai|desain|revisi|produksi|jadwal/i.test(notif[0].title), 'judul tanpa kata pemicu ikon bell lain');
  assert.equal(db.pushes.at(-1).payload.url, `/?closing=${D}`);
  assert.equal((await jalan('16:40')).skipped, 'sudah diingatkan');

  // Sudah closing → tidak diingatkan
  const db2 = buatDb();
  isiHari(db2);
  const lap = (await db2.call('GET', null)).data;
  await db2.call('POST', null, { body: bodyClosing(lap, { 'Kas Kecil': 250000 }) });
  assert.equal((await runClosingReminders({ sbFetch: db2.emu.sbFetch, env: {}, now: new Date(JAM(D, '17:00')), push: db2.push })).skipped, 'sudah closing');

  // Hari tanpa aktivitas (Minggu libur) → tidak diingatkan; jam pengingat ikut pengaturan
  assert.equal((await jalan('17:00', '2026-10-11')).skipped, 'tanpa aktivitas');
  const db3 = buatDb({ jamClosing: '17:15:00' });
  isiHari(db3);
  assert.equal((await runClosingReminders({ sbFetch: db3.emu.sbFetch, env: {}, now: new Date(JAM(D, '16:45')), push: db3.push })).skipped, 'belum jamnya');

  assert.equal(penerimaClosing(['keuangan:view']), false);
  assert.equal(penerimaClosing(['keuangan']), true);
});

test('tanggal WIB, bukan UTC: bayar hutang jam 05.30 WIB tercatat hari itu (rekap closing per hari)', async (t) => {
  const { createHutangHandler } = await import('../modules/hutang-handler.js');
  t.mock.timers.enable({ apis: ['Date'], now: JAM(D, '05:30') }); // = 9 Okt 22.30 UTC
  const ditulis = [];
  const sbFetch = async (_env, path, opts = {}) => {
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (method !== 'GET') ditulis.push({ method, path, body });
    if (path.startsWith('/hutang?id=eq.') && method === 'GET') return { ok: true, data: [{ id: uid(1), total_amount: 500000, paid_amount: 0, status: 'unpaid', supplier_id: SUP }] };
    if (path.startsWith('/hutang_payments') && method === 'POST') return { ok: true, data: [{ id: uid(2), ...body }] };
    if (path.startsWith('/hutang_payments?')) return { ok: true, data: [{ amount: 100000 }] };
    if (path.startsWith('/suppliers?')) return { ok: true, data: [{ nama: 'CV Akrilik' }] };
    if (path.startsWith('/chart_of_accounts?linked_account_id')) return { ok: true, data: [{ kode: '1-1101' }] };
    if (path.startsWith('/chart_of_accounts?kode=in.(')) return { ok: true, data: [{ id: 'c1', kode: '2-1002' }, { id: 'c2', kode: '1-1101' }] };
    if (path === '/journal_entries' && method === 'POST') return { ok: true, data: [{ id: 'je-1', ...body }] };
    return { ok: true, data: [] };
  };
  const handler = createHutangHandler({
    sbFetch, ok: (d) => ({ status: 200, data: d }), err: (m, s) => ({ status: s, data: { error: m } }), respond: (d, s) => ({ status: s, data: d }),
  });
  const r = await handler(new Request('https://api.test/hutang/x/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: 100000, account_id: AKUN.kas }),
  }), {}, '', uid(1), 'payments', null);
  assert.ok(r.status < 300, JSON.stringify(r.data));
  assert.equal(ditulis.find((w) => w.path.startsWith('/hutang_payments')).body.paid_date, D);
  assert.equal(ditulis.find((w) => w.path === '/journal_entries').body.tanggal, D);
});
