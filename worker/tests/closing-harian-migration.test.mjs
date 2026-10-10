import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const mig = (f) => readFile(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8');
const BAGIAN_A = await mig('20261010143052_closing_harian.sql');
const BAGIAN_B = await mig('20261010143100_closing_harian_selisih_kas.sql');

// Skema minimum (kolom sama dengan produksi) — CHECK source_type lama persis seperti
// 20261008160000_hpp_periodik_expand.sql.
async function db({ coa5_3014 = null } = {}) {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.chart_of_accounts(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kode text UNIQUE NOT NULL, nama text NOT NULL,
      tipe text NOT NULL, normal_balance text NOT NULL, parent_id uuid, urutan int,
      is_system boolean DEFAULT false, is_header boolean DEFAULT false, linked_account_id uuid);
    INSERT INTO public.chart_of_accounts(kode, nama, tipe, normal_balance, urutan, is_header)
      VALUES ('5-3000', 'Beban Overhead', 'expense', 'debit', 530, true);
    CREATE TABLE public.app_users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text);
    CREATE TABLE public.settings(id int PRIMARY KEY, ppn_rate int DEFAULT 12);
    INSERT INTO public.settings(id) VALUES (1);
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tanggal date NOT NULL, source_type text);
    ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
      CHECK (source_type IN (
        'order_payment', 'purchase', 'hutang_payment', 'transfer', 'manual',
        'order_done', 'order_ppn', 'order_pph', 'closing', 'order_vendor_jasa',
        'opening_balance', 'payroll', 'employee_loan', 'subscription',
        'order_material_audit', 'stock_count'));
  `);
  if (coa5_3014) {
    await d.query('INSERT INTO public.chart_of_accounts(kode, nama, tipe, normal_balance) VALUES ($1, $2, $3, $4)', ['5-3014', ...coa5_3014]);
  }
  return d;
}
const one = async (d, sql, p) => (await d.query(sql, p)).rows[0];

test('closing harian bagian A: COA Selisih Kas, tabel per revisi (UNIQUE), RLS, jam pengingat 16.30', async () => {
  const d = await db();
  try {
    await d.exec(BAGIAN_A);
    const coa = await one(d, `SELECT c.nama, c.tipe, c.normal_balance, c.is_header, c.is_system, p.kode AS induk
                               FROM public.chart_of_accounts c JOIN public.chart_of_accounts p ON p.id = c.parent_id WHERE c.kode = '5-3014'`);
    assert.deepEqual(coa, { nama: 'Selisih Kas', tipe: 'expense', normal_balance: 'debit', is_header: false, is_system: true, induk: '5-3000' });
    assert.equal((await one(d, `SELECT closing_reminder_time::text AS t FROM public.settings WHERE id = 1`)).t, '16:30:00');
    assert.equal((await one(d, `SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'closing_harian'`)).r, true);
    assert.equal((await one(d, `SELECT has_table_privilege('anon', 'public.closing_harian', 'SELECT') AS p`)).p, false);

    const akun = JSON.stringify([{ account_id: 'a', saldo_sistem: 100, saldo_fisik: 90, selisih: -10 }]);
    await d.query(`INSERT INTO public.closing_harian(tanggal, revisi, akun) VALUES ('2026-10-10', 1, $1)`, [akun]);
    await d.query(`INSERT INTO public.closing_harian(tanggal, revisi, akun) VALUES ('2026-10-10', 2, $1)`, [akun]);
    await assert.rejects(d.query(`INSERT INTO public.closing_harian(tanggal, revisi, akun) VALUES ('2026-10-10', 2, $1)`, [akun]), /duplicate key/,
      'tekan dobel di revisi yang sama ditolak');
    await assert.rejects(d.query(`INSERT INTO public.closing_harian(tanggal, revisi, akun) VALUES ('2026-10-11', 0, $1)`, [akun]), /check/);
    await assert.rejects(d.query(`INSERT INTO public.closing_harian(tanggal, akun) VALUES ('2026-10-11', '{}')`), /check/, 'akun wajib array');

    // Jalan ulang (mis. setelah gagal di tengah) tidak menggandakan apa pun
    await d.exec(BAGIAN_A);
    assert.equal((await one(d, `SELECT count(*)::int AS n FROM public.chart_of_accounts WHERE kode = '5-3014'`)).n, 1);
  } finally {
    await d.close();
  }
});

test('closing harian bagian A: 5-3014 yang sudah ada sebagai akun lain → migrasi batal', async () => {
  const sudahBeban = await db({ coa5_3014: ['Selisih Kas', 'expense', 'debit'] });
  try {
    await sudahBeban.exec(BAGIAN_A);
    assert.equal((await one(sudahBeban, `SELECT count(*)::int AS n FROM public.chart_of_accounts WHERE kode = '5-3014'`)).n, 1);
  } finally {
    await sudahBeban.close();
  }
  const bentrok = await db({ coa5_3014: ['Pendapatan Lain', 'revenue', 'kredit'] });
  try {
    await assert.rejects(bentrok.exec(BAGIAN_A), /bukan akun beban/);
    assert.equal((await one(bentrok, `SELECT to_regclass('public.closing_harian')::text AS t`)).t, null, 'seluruhnya batal');
  } finally {
    await bentrok.close();
  }
});

test('closing harian bagian B: CHECK source_type menerima selisih_kas, tipe lama tetap, tipe asing ditolak', async () => {
  const d = await db();
  try {
    await assert.rejects(d.query(`INSERT INTO public.journal_entries(tanggal, source_type) VALUES ('2026-10-10', 'selisih_kas')`), /check/);
    await d.exec(`BEGIN; ${BAGIAN_B} COMMIT;`);
    for (const t of ['selisih_kas', 'stock_count', 'subscription', 'order_payment', 'manual']) {
      await d.query(`INSERT INTO public.journal_entries(tanggal, source_type) VALUES ('2026-10-10', $1)`, [t]);
    }
    await d.query(`INSERT INTO public.journal_entries(tanggal, source_type) VALUES ('2026-10-10', NULL)`);
    await assert.rejects(d.query(`INSERT INTO public.journal_entries(tanggal, source_type) VALUES ('2026-10-10', 'ngawur')`), /check/);
  } finally {
    await d.close();
  }
});
