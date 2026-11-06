import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SKEMA = await readFile(new URL('../../supabase/migrations/20261008140852_langganan.sql', import.meta.url), 'utf8');
const REKLAS = await readFile(new URL('../../supabase/migrations/20261008143134_langganan_reklasifikasi_jurnal_lama.sql', import.meta.url), 'utf8');
const EURO = await readFile(new URL('../../supabase/migrations/20261106081429_langganan_euro.sql', import.meta.url), 'utf8');

const LINE_CAPCUT = '357b94de-e1f8-46c3-a7b8-d4a812733d77';
const LINE_GDRIVE = '19ae3f86-0f01-4f49-abf7-76d76891a891';

// Skema minimum yang dirujuk migrasi, disalin dari bentuk produksi.
async function dbDasar({ jurnalLama = true, tutupAgustus = false, capcutNominal = 144000 } = {}) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text, tipe text, saldo_awal numeric DEFAULT 0, created_at timestamptz DEFAULT now());
    CREATE TABLE public.chart_of_accounts(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kode text NOT NULL UNIQUE, nama text NOT NULL, tipe text NOT NULL,
      normal_balance text NOT NULL, parent_id uuid REFERENCES public.chart_of_accounts(id), linked_account_id uuid REFERENCES public.accounts(id),
      urutan integer DEFAULT 0, is_system boolean DEFAULT false, is_header boolean DEFAULT false, created_at timestamptz DEFAULT now());
    INSERT INTO public.chart_of_accounts(kode,nama,tipe,normal_balance,is_header) VALUES ('5-3000','Beban Overhead','expense','debit',true);
    INSERT INTO public.chart_of_accounts(kode,nama,tipe,normal_balance,parent_id)
      SELECT k, n, 'expense', 'debit', (SELECT id FROM public.chart_of_accounts WHERE kode='5-3000')
      FROM (VALUES ('5-3002','Keperluan Kantor'),('5-3007','Biaya Internet')) v(k,n);
    INSERT INTO public.chart_of_accounts(kode,nama,tipe,normal_balance) VALUES ('1-1102','Bank BCA','asset','debit');
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor text, tanggal date NOT NULL, memo text,
      source_type text, source_id uuid, created_by uuid, created_at timestamptz DEFAULT now(),
      CONSTRAINT journal_entries_source_type_check CHECK (source_type IN ('manual','payroll')));
    CREATE TABLE public.journal_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE CASCADE,
      coa_id uuid REFERENCES public.chart_of_accounts(id), debit numeric DEFAULT 0, kredit numeric DEFAULT 0, keterangan text, kategori text, created_at timestamptz DEFAULT now());
    CREATE TABLE public.closed_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date, closed_at timestamptz, closed_by uuid, je_id uuid);
    INSERT INTO public.closed_periods(period_start,period_end) VALUES ('2026-07-01','2026-07-31');
  `);
  if (tutupAgustus) await db.exec(`INSERT INTO public.closed_periods(period_start,period_end) VALUES ('2026-08-01','2026-08-31')`);
  if (jurnalLama) {
    const je = async (tanggal, memo, kode, lineId, nominal) => {
      const { rows } = await db.query(`INSERT INTO public.journal_entries(tanggal,memo,source_type) VALUES ($1,$2,'manual') RETURNING id`, [tanggal, memo]);
      await db.query(`INSERT INTO public.journal_lines(id,journal_entry_id,coa_id,debit,kredit) VALUES ($1,$2,(SELECT id FROM public.chart_of_accounts WHERE kode=$3),$4,0)`, [lineId, rows[0].id, kode, nominal]);
      await db.query(`INSERT INTO public.journal_lines(journal_entry_id,coa_id,debit,kredit) VALUES ($1,(SELECT id FROM public.chart_of_accounts WHERE kode='1-1102'),0,$2)`, [rows[0].id, nominal]);
    };
    await je('2026-08-26', 'BERLANGGANAN CAPCUT', '5-3002', LINE_CAPCUT, capcutNominal);
    await je('2026-09-22', 'BERLANGGANAN GOOGLE DRIVE & CHAT GPT', '5-3007', LINE_GDRIVE, 416000);
  }
  return db;
}

const kodeBaris = async (db, id) =>
  (await db.query('SELECT c.kode FROM public.journal_lines jl JOIN public.chart_of_accounts c ON c.id = jl.coa_id WHERE jl.id = $1', [id])).rows[0]?.kode;

test('migrasi langganan: COA, akses, jadwal tagihan idempoten', async () => {
  const db = await dbDasar({ jurnalLama: false });
  try {
    await db.exec(SKEMA);

    const coa = await db.query(`SELECT c.nama, p.kode AS induk FROM public.chart_of_accounts c JOIN public.chart_of_accounts p ON p.id = c.parent_id WHERE c.kode = '5-3013'`);
    assert.equal(coa.rows[0].nama, 'Biaya Langganan Software');
    assert.equal(coa.rows[0].induk, '5-3000');

    const akses = await db.query(`SELECT has_table_privilege('anon','public.subscriptions','SELECT') a, has_table_privilege('authenticated','public.subscription_charges','INSERT') b, has_function_privilege('anon','public.subscription_generate_due(date)','EXECUTE') c`);
    assert.deepEqual(akses.rows[0], { a: false, b: false, c: false });

    // source_type baru diterima, yang lama tetap diterima
    await db.exec(`INSERT INTO public.journal_entries(tanggal, source_type) VALUES ('2026-10-01','subscription'), ('2026-10-01','manual')`);

    // Tertinggal 3 siklus: tagihan 31 Jul, 31 Agu, 30 Sep → next_due 31 Okt
    const { rows: [s] } = await db.query(`INSERT INTO public.subscriptions(nama, tanggal_tagih, next_due, nominal) VALUES ('ChatGPT Plus', 31, '2026-07-31', 330000) RETURNING id`);
    await db.query(`INSERT INTO public.subscriptions(nama, tanggal_tagih, next_due, nominal, aktif) VALUES ('Berhenti', 1, '2026-01-01', 1000, false)`);
    await db.query(`INSERT INTO public.subscriptions(nama, siklus, tanggal_tagih, next_due, nominal) VALUES ('Domain', 'yearly', 5, '2026-10-05', 200000)`);

    const pertama = await db.query(`SELECT public.subscription_generate_due('2026-10-08') AS n`);
    assert.equal(pertama.rows[0].n, 4); // 3 ChatGPT + 1 Domain; yang nonaktif tidak
    const kedua = await db.query(`SELECT public.subscription_generate_due('2026-10-08') AS n`);
    assert.equal(kedua.rows[0].n, 0);

    const tagihan = await db.query(`SELECT jatuh_tempo::text FROM public.subscription_charges WHERE subscription_id = $1 ORDER BY 1`, [s.id]);
    assert.deepEqual(tagihan.rows.map(r => r.jatuh_tempo), ['2026-07-31', '2026-08-31', '2026-09-30']);
    const next = await db.query(`SELECT nama, next_due::text FROM public.subscriptions ORDER BY nama`);
    assert.deepEqual(next.rows, [
      { nama: 'Berhenti', next_due: '2026-01-01' },
      { nama: 'ChatGPT Plus', next_due: '2026-10-31' },
      { nama: 'Domain', next_due: '2027-10-05' },
    ]);

    // Tagihan dibayar wajib punya nominal & tanggal
    await assert.rejects(db.query(`UPDATE public.subscription_charges SET status='paid' WHERE subscription_id=$1`, [s.id]), /subscription_charges_paid_lengkap/);
    // Langganan yang punya tagihan tidak bisa dihapus begitu saja
    await assert.rejects(db.query(`DELETE FROM public.subscriptions WHERE id=$1`, [s.id]), /foreign key/);
  } finally {
    await db.close();
  }
});

test('reklasifikasi: dua jurnal lama pindah ke 5-3013, kas & balance tetap', async () => {
  const db = await dbDasar();
  try {
    await db.exec(SKEMA);
    await db.exec(REKLAS);
    assert.equal(await kodeBaris(db, LINE_CAPCUT), '5-3013');
    assert.equal(await kodeBaris(db, LINE_GDRIVE), '5-3013');
    const arsip = await db.query('SELECT coa_kode_lama, debit::int FROM public.journal_langganan_arsip_20261008 ORDER BY debit');
    assert.deepEqual(arsip.rows, [{ coa_kode_lama: '5-3002', debit: 144000 }, { coa_kode_lama: '5-3007', debit: 416000 }]);
    const bank = await db.query(`SELECT sum(kredit)::int AS k FROM public.journal_lines jl JOIN public.chart_of_accounts c ON c.id = jl.coa_id WHERE c.kode = '1-1102'`);
    assert.equal(bank.rows[0].k, 560000);
    const rls = await db.query(`SELECT has_table_privilege('anon','public.journal_langganan_arsip_20261008','SELECT') a`);
    assert.equal(rls.rows[0].a, false);
  } finally {
    await db.close();
  }
});

test('reklasifikasi: database tanpa data produksi tidak diubah', async () => {
  const db = await dbDasar({ jurnalLama: false });
  try {
    await db.exec(SKEMA);
    await db.exec(REKLAS);
    const n = await db.query('SELECT count(*)::int AS n FROM public.journal_langganan_arsip_20261008');
    assert.equal(n.rows[0].n, 0);
  } finally {
    await db.close();
  }
});

test('reklasifikasi: batal kalau baris sudah berubah atau periodenya ditutup', async () => {
  for (const opsi of [{ capcutNominal: 150000 }, { tutupAgustus: true }]) {
    const db = await dbDasar(opsi);
    try {
      await db.exec(SKEMA);
      await assert.rejects(db.exec(REKLAS), /berubah sejak diperiksa|ditutup buku/);
      assert.equal(await kodeBaris(db, LINE_CAPCUT), '5-3002');
      assert.equal(await kodeBaris(db, LINE_GDRIVE), '5-3007');
    } finally {
      await db.close();
    }
  }
});

test('langganan Euro: CHECK mata_uang menerima EUR sesudah migrasi, nilai lain tetap ditolak', async () => {
  const db = await dbDasar({ jurnalLama: false });
  try {
    await db.exec(SKEMA);
    const tambah = (mu) => db.query(
      `INSERT INTO public.subscriptions(nama, tanggal_tagih, next_due, nominal, mata_uang, harga_valas) VALUES ('Dualhook', 6, '2026-12-06', 250000, $1, 14)`, [mu]);
    await assert.rejects(tambah('EUR'), /subscriptions_mata_uang_check/);
    await db.exec(`BEGIN; ${EURO} COMMIT;`);
    await tambah('EUR');
    await tambah('USD');
    await assert.rejects(tambah('SGD'), /subscriptions_mata_uang_check/);
    const { rows } = await db.query(`SELECT mata_uang, harga_valas FROM public.subscriptions WHERE nama = 'Dualhook' ORDER BY mata_uang`);
    assert.deepEqual(rows.map((r) => [r.mata_uang, Number(r.harga_valas)]), [['EUR', 14], ['USD', 14]]);
  } finally {
    await db.close();
  }
});
