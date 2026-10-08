import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Aturan: opname yang diposting membuat saldo 1-1300 = nilai fisik + barang dalam
// perjalanan, selisihnya jadi HPP bahan; stok sistem mengikuti hitungan fisik
// tanpa menghapus pemakaian sesudah barang dihitung; semuanya atomik.

const MIGRATION = new URL('../../supabase/migrations/20261008160000_hpp_periodik_expand.sql', import.meta.url);

const SCHEMA = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
  CREATE TABLE auth.users(id uuid PRIMARY KEY);
  CREATE TABLE public.settings(id integer PRIMARY KEY, ppn_rate integer);
  INSERT INTO public.settings VALUES (1, 12);
  CREATE TABLE public.chart_of_accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kode text UNIQUE, nama text, tipe text, is_header boolean DEFAULT false);
  INSERT INTO public.chart_of_accounts(kode,nama,tipe) VALUES
    ('1-1101','Kas Kecil','asset'),('1-1300','Persediaan','asset'),
    ('3-3001','Laba Ditahan','equity'),('5-1001','HPP Penjualan','expense');
  CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor text, tanggal date NOT NULL, memo text,
    source_type text, source_id uuid, created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
  ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
    'order_payment','purchase','hutang_payment','transfer','manual','order_done','order_ppn','order_pph','closing',
    'order_vendor_jasa','opening_balance','payroll','employee_loan','subscription'));
  CREATE TABLE public.journal_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
    coa_id uuid NOT NULL REFERENCES public.chart_of_accounts(id), debit numeric NOT NULL CHECK (debit >= 0), kredit numeric NOT NULL CHECK (kredit >= 0),
    keterangan text, kategori text, created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_debit_xor_kredit CHECK ((debit > 0 AND kredit = 0) OR (debit = 0 AND kredit > 0) OR (debit = 0 AND kredit = 0)));
  CREATE TABLE public.materials(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, jenis text, unit text,
    harga_beli numeric, avg_cost numeric, stok_qty numeric, updated_at timestamptz);
  CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text, status text);
  CREATE TABLE public.closed_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date NOT NULL, period_end date NOT NULL,
    closed_at timestamptz NOT NULL DEFAULT now(), closed_by uuid, je_id uuid);
  CREATE TABLE public.stok_mutasi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), material_id uuid NOT NULL REFERENCES public.materials(id) ON DELETE CASCADE,
    tipe text NOT NULL CHECK (tipe IN ('opname','penjualan','pembelian','koreksi')), qty_delta numeric NOT NULL, keterangan text, ref_id uuid,
    created_at timestamptz DEFAULT now(), stok_qty_baru numeric);
  CREATE TABLE public.purchases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_purchase text, status text, tipe text, kategori text, created_at timestamptz DEFAULT now());
  CREATE TABLE public.purchase_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_id uuid, material_id uuid, qty numeric, unit_cost numeric);
  CREATE TABLE public.goods_receipts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_id uuid, received_date date, status text,
    created_at timestamptz DEFAULT now(), voided_at timestamptz);
  CREATE TABLE public.goods_receipt_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), goods_receipt_id uuid, material_id uuid, qty_received numeric);
`;

async function setup() {
  const db = new PGlite();
  await db.exec(SCHEMA);
  // Data lama dengan source_type yang hanya ada di produksi harus tetap lolos.
  await db.exec(`INSERT INTO journal_entries(tanggal, memo, source_type) VALUES ('2026-08-01', 'langganan', 'subscription')`);
  await db.exec(await readFile(MIGRATION, 'utf8'));

  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const coa = async (kode) => (await one('SELECT id FROM chart_of_accounts WHERE kode=$1', [kode])).id;
  const jurnal = async (tanggal, source_type, source_id, dr, cr, nilai) => {
    const je = await one('INSERT INTO journal_entries(tanggal, source_type, source_id) VALUES ($1,$2,$3) RETURNING id', [tanggal, source_type, source_id]);
    await db.query('INSERT INTO journal_lines(journal_entry_id, coa_id, debit, kredit) VALUES ($1,$2,$3,0),($1,$4,0,$3)',
      [je.id, await coa(dr), nilai, await coa(cr)]);
    return je.id;
  };
  const saldo1300 = async () => Number((await one(`SELECT coalesce(sum(l.debit-l.kredit),0) s FROM journal_lines l
    JOIN chart_of_accounts c ON c.id=l.coa_id WHERE c.kode='1-1300'`)).s);
  const stok = async (id) => Number((await one('SELECT stok_qty FROM materials WHERE id=$1', [id])).stok_qty);
  return { db, one, coa, jurnal, saldo1300, stok };
}

// Skenario Oktober: beli bahan 1.000.000 (sudah datang semua) + PO 20.000 yang
// dikonfirmasi 30 Okt tapi baru datang 2 Nov, HPP resep 300.000.
async function skenarioOktober(h) {
  const A = await h.one(`INSERT INTO materials(nama, unit, avg_cost, harga_beli, stok_qty, ikut_opname) VALUES ('Akrilik','lbr',1000,1200,100,true) RETURNING id`);
  const B = await h.one(`INSERT INTO materials(nama, unit, harga_beli, stok_qty, ikut_opname) VALUES ('ACP','lbr',500,50,true) RETURNING id`);
  const p0 = await h.one(`INSERT INTO purchases(nomor_purchase, status, kategori) VALUES ('PO-0','closed','bahan_baku') RETURNING id`);
  await h.jurnal('2026-10-05', 'purchase', p0.id, '1-1300', '1-1101', 1000000);
  const p1 = await h.one(`INSERT INTO purchases(nomor_purchase, status, kategori) VALUES ('PO-1','confirmed','bahan_baku') RETURNING id`);
  await h.db.query('INSERT INTO purchase_items(purchase_id, material_id, qty, unit_cost) VALUES ($1,$2,20,1000)', [p1.id, A.id]);
  await h.jurnal('2026-10-30', 'purchase', p1.id, '1-1300', '1-1101', 20000);
  const gr = await h.one(`INSERT INTO goods_receipts(purchase_id, received_date, status) VALUES ($1,'2026-11-02','confirmed') RETURNING id`, [p1.id]);
  await h.db.query('INSERT INTO goods_receipt_items(goods_receipt_id, material_id, qty_received) VALUES ($1,$2,20)', [gr.id, A.id]);
  // PO subkon tidak pernah masuk 1-1300 → bukan barang dalam perjalanan
  const ps = await h.one(`INSERT INTO purchases(nomor_purchase, status, kategori) VALUES ('PO-S','confirmed','subkon') RETURNING id`);
  await h.db.query('INSERT INTO purchase_items(purchase_id, material_id, qty, unit_cost) VALUES ($1,$2,5,9999)', [ps.id, A.id]);
  await h.jurnal('2026-10-10', 'order_done', null, '5-1001', '1-1300', 300000);

  const sc = await h.one(`INSERT INTO stock_counts(period_end) VALUES ('2026-10-31') RETURNING id`);
  await h.db.query(`INSERT INTO stock_count_lines(stock_count_id, material_id, qty_sistem, qty_fisik) VALUES ($1,$2,100,80),($1,$3,50,60)`, [sc.id, A.id, B.id]);
  return { A: A.id, B: B.id, sc: sc.id };
}

test('posting: selisih jadi HPP bahan, saldo persediaan = fisik + perjalanan', async () => {
  const h = await setup();
  try {
    const s = await skenarioOktober(h);
    // 5 lembar akrilik terpakai produksi SESUDAH gudang menghitung
    await h.db.query('UPDATE materials SET stok_qty = 95 WHERE id=$1', [s.A]);

    const pratinjau = await h.one('SELECT * FROM stock_count_hitung($1)', [s.sc]);
    const r = (await h.one('SELECT post_stock_count($1) AS r', [s.sc])).r;
    assert.deepEqual(
      [pratinjau.saldo_buku, pratinjau.nilai_fisik, pratinjau.nilai_transit, pratinjau.selisih].map(Number),
      [r.saldo_buku, r.nilai_fisik, r.nilai_transit, r.selisih].map(Number),
      'pratinjau = hasil posting',
    );
    assert.equal(Number(r.saldo_buku), 720000);
    assert.equal(Number(r.nilai_fisik), 80 * 1000 + 60 * 500, 'avg_cost didahulukan, fallback harga_beli');
    assert.equal(Number(r.nilai_transit), 20000, 'PO 30 Okt yang datang 2 Nov; subkon tidak dihitung');
    assert.equal(Number(r.selisih), 590000);

    const lines = (await h.db.query(`SELECT c.kode, l.debit::int, l.kredit::int FROM journal_lines l JOIN chart_of_accounts c ON c.id=l.coa_id
      WHERE l.journal_entry_id=$1 ORDER BY c.kode`, [r.je_id])).rows;
    assert.deepEqual(lines, [{ kode: '1-1300', debit: 0, kredit: 590000 }, { kode: '5-1001', debit: 590000, kredit: 0 }]);
    const je = await h.one('SELECT tanggal::text, source_type FROM journal_entries WHERE id=$1', [r.je_id]);
    assert.deepEqual(je, { tanggal: '2026-10-31', source_type: 'stock_count' });
    assert.equal(await h.saldo1300(), 130000, '= nilai fisik 110.000 + perjalanan 20.000');

    assert.equal(await h.stok(s.A), 75, 'fisik 80 dikurangi 5 yang dipakai sesudah dihitung');
    assert.equal(await h.stok(s.B), 60);
    const mut = (await h.db.query(`SELECT qty_delta::int FROM stok_mutasi WHERE ref_id=$1 AND tipe='opname' ORDER BY qty_delta`, [s.sc])).rows;
    assert.deepEqual(mut.map(m => m.qty_delta), [-20, 10]);

    await assert.rejects(h.db.query('SELECT post_stock_count($1)', [s.sc]), /sudah berstatus posted/);
  } finally { await h.db.close(); }
});

test('void: jurnal dihapus, stok dibalik, periode bisa diopname ulang', async () => {
  const h = await setup();
  try {
    const s = await skenarioOktober(h);
    await h.db.query('SELECT post_stock_count($1)', [s.sc]);
    await h.db.query('SELECT void_stock_count($1)', [s.sc]);
    assert.equal(await h.saldo1300(), 720000);
    assert.equal(await h.stok(s.A), 100);
    assert.equal(await h.stok(s.B), 50);
    assert.equal((await h.one(`SELECT count(*)::int n FROM journal_entries WHERE source_type='stock_count'`)).n, 0);
    await h.db.query(`INSERT INTO stock_counts(period_end) VALUES ('2026-10-31')`);
    await assert.rejects(h.db.query(`INSERT INTO stock_counts(period_end) VALUES ('2026-10-31')`), /stock_counts_satu_per_periode/);
  } finally { await h.db.close(); }
});

test('ditolak: belum semua dihitung, periode tertutup, akun lawan transisi salah', async () => {
  const h = await setup();
  try {
    const s = await skenarioOktober(h);
    await h.db.query('UPDATE stock_count_lines SET qty_fisik = NULL WHERE material_id=$1', [s.B]);
    await assert.rejects(h.db.query('SELECT post_stock_count($1)', [s.sc]), /1 bahan yang belum dihitung/);
    await h.db.query('UPDATE stock_count_lines SET qty_fisik = 0 WHERE material_id=$1', [s.B]);

    await h.db.query(`INSERT INTO closed_periods(period_start, period_end) VALUES ('2026-10-01','2026-10-31')`);
    await assert.rejects(h.db.query('SELECT post_stock_count($1)', [s.sc]), /sudah ditutup/);
    await h.db.query('DELETE FROM closed_periods');

    await h.db.query(`UPDATE stock_counts SET mode='transisi', lawan_kode='1-1101' WHERE id=$1`, [s.sc]);
    await assert.rejects(h.db.query('SELECT post_stock_count($1)', [s.sc]), /tidak valid/);
    assert.equal(await h.stok(s.A), 100, 'kegagalan tidak meninggalkan perubahan apa pun');
    assert.equal((await h.one(`SELECT status FROM stock_counts WHERE id=$1`, [s.sc])).status, 'draft');
  } finally { await h.db.close(); }
});

test('transisi: persediaan minus dinaikkan ke nilai fisik, lawannya Laba Ditahan', async () => {
  const h = await setup();
  try {
    const m = await h.one(`INSERT INTO materials(nama, avg_cost, stok_qty, ikut_opname) VALUES ('Akrilik',1000,-30,true) RETURNING id`);
    await h.jurnal('2026-10-10', 'order_done', null, '5-1001', '1-1300', 500000);      // saldo −500.000
    const sc = await h.one(`INSERT INTO stock_counts(period_end, mode, lawan_kode) VALUES ('2026-10-31','transisi','3-3001') RETURNING id`);
    await h.db.query('INSERT INTO stock_count_lines(stock_count_id, material_id, qty_sistem, qty_fisik) VALUES ($1,$2,-30,200)', [sc.id, m.id]);
    const r = (await h.one('SELECT post_stock_count($1) AS r', [sc.id])).r;
    assert.equal(Number(r.selisih), -700000);
    const lines = (await h.db.query(`SELECT c.kode, l.debit::int, l.kredit::int FROM journal_lines l JOIN chart_of_accounts c ON c.id=l.coa_id
      WHERE l.journal_entry_id=$1 ORDER BY c.kode`, [r.je_id])).rows;
    assert.deepEqual(lines, [{ kode: '1-1300', debit: 700000, kredit: 0 }, { kode: '3-3001', debit: 0, kredit: 700000 }]);
    assert.equal(await h.saldo1300(), 200000);
    assert.equal(await h.stok(m.id), 200);
  } finally { await h.db.close(); }
});

test('skema: source_type dipulihkan, saklar metode wajib bertanggal', async () => {
  const h = await setup();
  try {
    await h.db.query(`INSERT INTO journal_entries(tanggal, source_type) VALUES ('2026-10-01','order_material_audit')`);
    assert.equal((await h.one('SELECT hpp_method FROM settings WHERE id=1')).hpp_method, 'perpetual');
    await assert.rejects(h.db.query(`UPDATE settings SET hpp_method='periodic' WHERE id=1`), /settings_hpp_periodic_since_check/);
    await h.db.query(`UPDATE settings SET hpp_method='periodic', hpp_periodic_since='2026-11-01' WHERE id=1`);
    const grant = await h.one(`SELECT has_function_privilege('authenticated','public.post_stock_count(uuid,uuid)','EXECUTE') AS boleh`);
    assert.equal(grant.boleh, false);
  } finally { await h.db.close(); }
});
