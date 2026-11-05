import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// SQL Editor "buku baru 1 Nov 2026" di PGlite — skema minimal, data sintetis.
const SQL_ASLI = await readFile(new URL('../../supabase/migrations/20261102050441_buku_baru_arsip.sql', import.meta.url), 'utf8');
const isi = (bca, kas) => SQL_ASLI
  .replace('NULL::numeric AS saldo_bca', `${bca}::numeric AS saldo_bca`)
  .replace('NULL::numeric AS saldo_kas', `${kas}::numeric AS saldo_kas`);

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AKUN_BCA = U(1), AKUN_KAS = U(2);
const ORD_A = U(10), ORD_B = U(11), ORD_C = U(12);

async function siapkan() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
    CREATE TABLE settings (id int PRIMARY KEY, ppn_rate int DEFAULT 12, hpp_method text NOT NULL DEFAULT 'perpetual', hpp_periodic_since date,
      CONSTRAINT settings_hpp_method_check CHECK (hpp_method IN ('perpetual','periodic')),
      CONSTRAINT settings_hpp_periodic_since_check CHECK (hpp_method = 'perpetual' OR hpp_periodic_since IS NOT NULL));
    INSERT INTO settings (id) VALUES (1);
    CREATE TABLE accounts (id uuid PRIMARY KEY, nama text, tipe text, saldo_awal numeric DEFAULT 0);
    CREATE TABLE chart_of_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kode text UNIQUE, nama text, tipe text, linked_account_id uuid);
    CREATE TABLE journal_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor text, tanggal date NOT NULL, memo text, source_type text, source_id uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE journal_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), journal_entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
      coa_id uuid NOT NULL REFERENCES chart_of_accounts(id), debit numeric NOT NULL DEFAULT 0 CHECK (debit >= 0), kredit numeric NOT NULL DEFAULT 0 CHECK (kredit >= 0),
      keterangan text, created_at timestamptz NOT NULL DEFAULT now(), kategori text);
    CREATE TABLE payroll_manual_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), je_id uuid REFERENCES journal_entries(id) ON DELETE CASCADE, nominal numeric);
    CREATE TABLE payrolls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, total_amount numeric, je_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL);
    CREATE TABLE account_transfers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tanggal date, nominal numeric);
    CREATE TABLE closing_harian (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tanggal date, revisi int);
    CREATE TABLE closed_periods (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date, je_id uuid, catatan text);
    CREATE TABLE orders (id uuid PRIMARY KEY, status text, diskon numeric DEFAULT 0, diskon_flat numeric DEFAULT 0, tax_ppn boolean DEFAULT false, tax_pph boolean DEFAULT false, updated_at timestamptz DEFAULT now());
    CREATE TABLE order_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, qty numeric, harga_satuan numeric);
    CREATE TABLE order_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, nominal numeric, tanggal date, created_at timestamptz DEFAULT now());
    CREATE TABLE order_timeline (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status_to text, created_at timestamptz);
    CREATE TABLE employee_loans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, remaining_amount numeric);
    CREATE TABLE hutang (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, total_amount numeric, paid_amount numeric);

    INSERT INTO accounts VALUES ('${AKUN_BCA}', 'Bank BCA', 'bank', 5000000), ('${AKUN_KAS}', 'Kas Kecil', 'kas', 0);
    INSERT INTO chart_of_accounts (kode, nama, tipe, linked_account_id) VALUES
      ('1-1101','Kas Kecil','asset','${AKUN_KAS}'), ('1-1102','Bank BCA','asset','${AKUN_BCA}'),
      ('1-1200','Piutang','asset',NULL), ('1-1300','Persediaan','asset',NULL), ('1-1400','PPh','asset',NULL), ('1-1500','Kasbon','asset',NULL),
      ('2-1001','Uang Muka','liability',NULL), ('2-1002','Hutang Usaha','liability',NULL), ('2-1003','PPN','liability',NULL), ('2-1004','Hutang Gaji','liability',NULL),
      ('3-3001','Laba Ditahan','equity',NULL), ('4-1003','Penjualan','revenue',NULL), ('5-1001','HPP','expense',NULL), ('5-1002','Biaya Material','expense',NULL), ('5-4001','Gaji','expense',NULL),
      ('5-3014','Selisih Kas','expense',NULL);

    -- Order A selesai 20 Okt: DPP 1,5 jt, DP 1 jt (Okt), pelunasan 500 rb (Nov). Order B belum selesai: DP 200 rb.
    INSERT INTO orders (id, status) VALUES ('${ORD_A}','done'), ('${ORD_B}','confirmed'), ('${ORD_C}','done');
    INSERT INTO order_items (order_id, qty, harga_satuan) VALUES ('${ORD_A}', 1, 1500000), ('${ORD_B}', 1, 400000), ('${ORD_C}', 1, 90000);
    INSERT INTO order_payments (order_id, nominal, tanggal) VALUES ('${ORD_A}', 1000000, '2026-10-05'), ('${ORD_B}', 200000, '2026-10-28'), ('${ORD_A}', 500000, '2026-11-02'), ('${ORD_C}', 90000, '2026-11-02');
    INSERT INTO order_timeline (order_id, status_to, created_at) VALUES ('${ORD_A}','done','2026-10-20T03:00:00Z'), ('${ORD_C}','done','2026-11-02T03:00:00Z');
    INSERT INTO employee_loans (status, remaining_amount) VALUES ('active', 100000);
    INSERT INTO account_transfers (tanggal, nominal) VALUES ('2026-10-10', 50000), ('2026-11-02', 10000);
    INSERT INTO closing_harian (tanggal, revisi) VALUES ('2026-10-31', 1);
    -- Closing November yang dibuat SEBELUM buku baru: selisihnya dihitung dari saldo kas lama
    INSERT INTO closing_harian (id, tanggal, revisi) VALUES ('${U(30)}', '2026-11-02', 1);
    INSERT INTO closed_periods (period_start, period_end) VALUES ('2026-07-01', '2026-07-31');
  `);
  const je = async (tanggal, memo, source_type, lines, source_id = null) => {
    const { rows } = await d.query('INSERT INTO journal_entries (tanggal, memo, source_type, source_id) VALUES ($1,$2,$3,$4) RETURNING id', [tanggal, memo, source_type, source_id]);
    for (const [kode, debit, kredit] of lines) {
      await d.query('INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit) SELECT $1, id, $2, $3 FROM chart_of_accounts WHERE kode = $4', [rows[0].id, debit, kredit, kode]);
    }
    return rows[0].id;
  };
  await je('2026-08-01', 'Saldo Awal — Bank BCA', 'opening_balance', [['1-1102', 5000000, 0], ['3-3001', 0, 5000000]], AKUN_BCA);
  await je('2026-10-05', 'DP A', 'order_payment', [['1-1102', 1000000, 0], ['2-1001', 0, 1000000]]);
  await je('2026-10-20', 'Pengakuan Pendapatan — A', 'order_done', [['2-1001', 1000000, 0], ['1-1200', 500000, 0], ['4-1003', 0, 1500000]], ORD_A);
  await je('2026-10-20', 'HPP Penjualan — A', 'order_done', [['5-1001', 300000, 0], ['1-1300', 0, 300000]], ORD_A);
  await je('2026-10-28', 'DP B', 'order_payment', [['1-1101', 200000, 0], ['2-1001', 0, 200000]]);
  await je('2026-10-19', 'Pencairan kasbon karyawan', 'employee_loan', [['1-1500', 100000, 0], ['1-1101', 0, 100000]]);
  const gaji = await je('2026-10-15', 'Gaji karyawan — rincian di HR', 'manual', [['5-4001', 250000, 0], ['1-1101', 0, 250000]]);
  await d.query('INSERT INTO payroll_manual_entries (je_id, nominal) VALUES ($1, 250000)', [gaji]);
  // November: pelunasan A, order C selesai + HPP (diarsip), pembelian bahan ke persediaan (direklas)
  await je('2026-11-02', 'Lunas A', 'order_payment', [['1-1102', 500000, 0], ['1-1200', 0, 500000]]);
  await je('2026-11-02', 'HPP Penjualan — C', 'order_done', [['5-1001', 40000, 0], ['1-1300', 0, 40000]], ORD_C);
  await je('2026-11-02', 'Pembelian Bahan Baku – Toko', 'purchase', [['1-1300', 80000, 0], ['1-1102', 0, 80000]], U(20));
  await je('2026-11-02', 'Selisih kas Kas Kecil — closing 2026-11-02', 'selisih_kas', [['5-3014', 7000000, 0], ['1-1101', 0, 7000000]], U(30));
  return d;
}

const saldo = async (d, kode, where = '') => Number((await d.query(
  `SELECT coalesce(sum(l.debit - l.kredit), 0) s FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id JOIN journal_entries e ON e.id = l.journal_entry_id WHERE c.kode = $1 ${where}`, [kode])).rows[0].s);

test('buku baru: arsip, saldo awal riil + operasional, reklas November, kunci Agt–Okt', async () => {
  const d = await siapkan();
  try {
    await d.exec(isi(7000000, 300000));

    assert.equal(Number((await d.query("SELECT count(*) n FROM journal_entries WHERE tanggal < '2026-11-01'")).rows[0].n), 0);
    assert.equal(Number((await d.query("SELECT count(*) n FROM journal_entries_arsip_20261101 WHERE tanggal < '2026-11-01'")).rows[0].n), 7);
    // 15 baris jurnal lama + 2 baris HPP November + 2 baris selisih kas closing November
    // + salinan asli baris pembelian 1-1300 yang direklas
    assert.equal(Number((await d.query('SELECT count(*) n FROM journal_lines_arsip_20261101')).rows[0].n), 20);
    assert.equal(Number((await d.query("SELECT count(*) n FROM journal_entries WHERE source_type = 'selisih_kas'")).rows[0].n), 0,
      'selisih closing November dari saldo lama tidak ikut ke buku baru (kas terkoreksi dua kali)');
    assert.equal(Number((await d.query('SELECT count(*) n FROM closing_harian_arsip_20261101')).rows[0].n), 2, 'closing Oktober + November diarsip');
    assert.equal(Number((await d.query('SELECT count(*) n FROM payroll_manual_entries_arsip_20261101')).rows[0].n), 1, 'rincian gaji manual ikut diarsip, bukan hilang lewat CASCADE');
    assert.equal(Number((await d.query('SELECT count(*) n FROM payroll_manual_entries')).rows[0].n), 0);
    assert.deepEqual((await d.query('SELECT tanggal::text FROM account_transfers')).rows.map(r => r.tanggal), ['2026-11-02']);
    assert.equal(Number((await d.query('SELECT count(*) n FROM closing_harian')).rows[0].n), 0);

    // Saldo awal
    assert.equal(Number((await d.query(`SELECT saldo_awal FROM accounts WHERE id = '${AKUN_BCA}'`)).rows[0].saldo_awal), 7000000);
    assert.equal(Number((await d.query(`SELECT saldo_awal FROM accounts WHERE id = '${AKUN_KAS}'`)).rows[0].saldo_awal), 300000);
    const awal = "AND e.source_type = 'opening_balance'";
    assert.equal(await saldo(d, '1-1102', awal), 7000000);
    assert.equal(await saldo(d, '1-1101', awal), 300000);
    assert.equal(await saldo(d, '1-1200', awal), 500000, 'piutang order A dari data order');
    assert.equal(await saldo(d, '2-1001', awal), -200000, 'DP order B yang belum selesai');
    assert.equal(await saldo(d, '1-1500', awal), 100000);
    assert.equal(await saldo(d, '3-3001', awal), -(7000000 + 300000 + 500000 - 200000 + 100000));
    const { rows: jbca } = await d.query("SELECT source_id::text FROM journal_entries WHERE source_type = 'opening_balance' AND memo LIKE 'Saldo Awal — Bank%'");
    assert.deepEqual(jbca.map(r => r.source_id), [AKUN_BCA], 'jurnal saldo awal per akun (konvensi edit akun)');

    // November: piutang A lunas, HPP C diarsip, pembelian jadi beban
    assert.equal(await saldo(d, '1-1200'), 0);
    assert.equal(await saldo(d, '1-1300'), 0);
    assert.equal(await saldo(d, '5-1002'), 80000);
    assert.equal(await saldo(d, '5-1001'), 0);
    assert.equal(await saldo(d, '1-1102'), 7000000 + 500000 - 80000);
    assert.equal(await saldo(d, '1-1101'), 300000, 'Kas Kecil = saldo awal, tanpa selisih closing buku lama');
    assert.equal(await saldo(d, '5-3014'), 0);
    const tb = (await d.query('SELECT sum(debit) d, sum(kredit) k FROM journal_lines')).rows[0];
    assert.equal(Number(tb.d), Number(tb.k));

    assert.deepEqual((await d.query('SELECT period_start::text s FROM closed_periods ORDER BY 1')).rows.map(r => r.s), ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01']);
    const st = (await d.query('SELECT hpp_method, hpp_periodic_since::text since FROM settings')).rows[0];
    assert.deepEqual(st, { hpp_method: 'beban', since: '2026-11-01' });
    assert.equal((await d.query('SELECT relrowsecurity FROM pg_class WHERE relname = $1', ['journal_entries_arsip_20261101'])).rows[0].relrowsecurity, true);
    assert.equal((await d.query("SELECT name FROM supabase_migrations.schema_migrations")).rows[0].name, 'buku_baru_arsip');

    // Jalan ulang ditolak
    await assert.rejects(d.exec(isi(7000000, 300000)), /sudah pernah dijalankan/);
    await d.exec('ROLLBACK');
  } finally {
    await d.close();
  }
});

test('buku baru: tanpa angka saldo riil, atau data order ≠ buku besar → batal tanpa perubahan', async () => {
  const d = await siapkan();
  try {
    await assert.rejects(d.exec(SQL_ASLI), /Isi saldo riil/);
    await d.exec('ROLLBACK');
    assert.equal(Number((await d.query("SELECT count(*) n FROM journal_entries WHERE tanggal < '2026-11-01'")).rows[0].n), 7);

    // Piutang di buku besar meleset dari data order → berhenti, tidak ada yang berubah
    await d.exec("UPDATE order_items SET harga_satuan = 1600000 WHERE harga_satuan = 1500000");
    await assert.rejects(d.exec(isi(7000000, 300000)), /Piutang dari order/);
    await d.exec('ROLLBACK');
    assert.equal(Number((await d.query("SELECT count(*) n FROM journal_entries WHERE tanggal < '2026-11-01'")).rows[0].n), 7);
    assert.equal((await d.query("SELECT to_regclass('public.journal_entries_arsip_20261101') t")).rows[0].t, null);
    assert.equal((await d.query('SELECT hpp_method FROM settings')).rows[0].hpp_method, 'perpetual');
  } finally {
    await d.close();
  }
});
