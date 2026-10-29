import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const baca = (f) => readFile(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8');
const LANGGANAN = await baca('20261008140852_langganan.sql');
const SKEMA = await baca('20261029062940_cicilan_aset_tetap.sql');
const SOURCE_TYPE = await baca('20261029063000_penyusutan_source_type.sql');

const rows = async (d, s, p) => (await d.query(s, p)).rows;
const one = async (d, s, p) => (await rows(d, s, p))[0];

// Skema minimum yang dirujuk migrasi, bentuknya disalin dari produksi (29 Okt 2026).
async function db({ tutup = [] } = {}) {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text, tipe text, saldo_awal numeric DEFAULT 0);
    CREATE TABLE public.chart_of_accounts(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kode text NOT NULL UNIQUE, nama text NOT NULL, tipe text NOT NULL,
      normal_balance text NOT NULL, parent_id uuid REFERENCES public.chart_of_accounts(id), linked_account_id uuid,
      urutan integer NOT NULL DEFAULT 0, is_system boolean NOT NULL DEFAULT false, is_header boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO public.chart_of_accounts(kode, nama, tipe, normal_balance, is_header) VALUES
      ('1-0000', 'Aset', 'asset', 'debit', true), ('2-0000', 'Liabilitas', 'liability', 'kredit', true),
      ('5-0000', 'Beban', 'expense', 'debit', true);
    INSERT INTO public.chart_of_accounts(kode, nama, tipe, normal_balance, is_header, parent_id)
      SELECT k, n, t, nb, true, (SELECT id FROM public.chart_of_accounts WHERE kode = i)
      FROM (VALUES ('2-2000', 'Hutang Jangka Panjang', 'liability', 'kredit', '2-0000'),
                   ('5-3000', 'Beban Overhead', 'expense', 'debit', '5-0000'),
                   ('5-7000', 'Beban Keuangan', 'expense', 'debit', '5-0000')) v(k, n, t, nb, i);
    INSERT INTO public.chart_of_accounts(kode, nama, tipe, normal_balance, parent_id)
      SELECT '2-2003', 'Hutang Leasing', 'liability', 'kredit', id FROM public.chart_of_accounts WHERE kode = '2-2000';
    INSERT INTO public.chart_of_accounts(kode, nama, tipe, normal_balance) VALUES ('1-1102', 'Bank BCA', 'asset', 'debit');
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor text, tanggal date NOT NULL DEFAULT CURRENT_DATE,
      memo text, source_type text, source_id uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT journal_entries_source_type_check CHECK (source_type IN ('manual', 'opening_balance', 'subscription', 'selisih_kas')));
    CREATE TABLE public.journal_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
      coa_id uuid NOT NULL REFERENCES public.chart_of_accounts(id), debit numeric NOT NULL DEFAULT 0, kredit numeric NOT NULL DEFAULT 0,
      keterangan text, kategori text, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.closed_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date);
  `);
  for (const [a, b] of tutup) await d.query('INSERT INTO public.closed_periods(period_start, period_end) VALUES ($1, $2)', [a, b]);
  await d.exec(LANGGANAN);
  await d.exec(SKEMA);
  return d;
}

async function asetPickup(d, { mulai = '2025-12-01', jurnalMulai = '2026-08-01', harga = 960000, umur = 96 } = {}) {
  return (await one(d, `INSERT INTO public.fixed_assets(nama, coa_aset, coa_akumulasi, coa_beban, tanggal_perolehan, harga_perolehan, umur_bulan, mulai_susut, jurnal_mulai)
    VALUES ('Pickup', '1-2001', '1-2091', '5-8001', $1, $2, $3, $1, $4) RETURNING id`, [mulai, harga, umur, jurnalMulai])).id;
}
const jurnalSusut = (d) => rows(d, `SELECT je.tanggal::text, je.memo, je.source_type, c.kode, l.debit::float AS debit, l.kredit::float AS kredit
  FROM public.journal_entries je JOIN public.journal_lines l ON l.journal_entry_id = je.id JOIN public.chart_of_accounts c ON c.id = l.coa_id
  WHERE je.source_type = 'penyusutan' ORDER BY je.tanggal, c.kode`);

test('migrasi cicilan & aset tetap: COA, akses, idempoten', async () => {
  const d = await db();
  try {
    await d.exec(SKEMA); // dijalankan ulang tidak gagal
    const coa = await rows(d, `SELECT c.kode, p.kode AS induk, c.normal_balance, c.is_header FROM public.chart_of_accounts c
      JOIN public.chart_of_accounts p ON p.id = c.parent_id WHERE c.kode IN ('1-2000','1-2001','1-2091','5-7004','5-8000','5-8001') ORDER BY c.kode`);
    assert.deepEqual(coa, [
      { kode: '1-2000', induk: '1-0000', normal_balance: 'debit', is_header: true },
      { kode: '1-2001', induk: '1-2000', normal_balance: 'debit', is_header: false },
      { kode: '1-2091', induk: '1-2000', normal_balance: 'kredit', is_header: false },
      { kode: '5-7004', induk: '5-7000', normal_balance: 'debit', is_header: false },
      { kode: '5-8000', induk: '5-0000', normal_balance: 'debit', is_header: true },
      { kode: '5-8001', induk: '5-8000', normal_balance: 'debit', is_header: false },
    ]);
    const akses = await one(d, `SELECT has_table_privilege('anon','public.fixed_assets','SELECT') a,
      has_table_privilege('authenticated','public.fixed_asset_depreciations','INSERT') b,
      has_function_privilege('anon','public.fixed_asset_depreciate_due(date)','EXECUTE') c`);
    assert.deepEqual(akses, { a: false, b: false, c: false });
    // Langganan lama tetap jenis biaya
    await d.exec(`INSERT INTO public.subscriptions(nama, tanggal_tagih, next_due, nominal) VALUES ('ChatGPT', 5, '2026-11-05', 330000)`);
    assert.equal((await one(d, 'SELECT jenis FROM public.subscriptions')).jenis, 'biaya');
  } finally {
    await d.close();
  }
});

test('cicilan: wajib lengkap, tagihan berhenti di angsuran terakhir, pokok + bunga = nominal', async () => {
  const d = await db();
  try {
    await assert.rejects(d.exec(`INSERT INTO public.subscriptions(nama, jenis, tanggal_tagih, next_due, nominal, coa_kode, hutang_coa_kode, pokok_awal)
      VALUES ('Pickup', 'cicilan', 10, '2026-11-10', 6000000, '5-7004', '2-2003', 70000000)`), /subscriptions_cicilan_check/);
    await assert.rejects(d.exec(`INSERT INTO public.subscriptions(nama, jenis, siklus, tanggal_tagih, next_due, nominal, coa_kode, hutang_coa_kode, pokok_awal, berakhir)
      VALUES ('Pickup', 'cicilan', 'yearly', 10, '2026-11-10', 6000000, '5-7004', '2-2003', 70000000, '2027-11-10')`), /subscriptions_cicilan_check/);
    const { id } = await one(d, `INSERT INTO public.subscriptions(nama, jenis, tanggal_tagih, next_due, nominal, coa_kode, hutang_coa_kode, pokok_awal, berakhir)
      VALUES ('Pickup', 'cicilan', 10, '2027-09-10', 6000000, '5-7004', '2-2003', 17000000, '2027-11-10') RETURNING id`);
    assert.equal((await one(d, `SELECT public.subscription_generate_due('2028-03-01') AS n`)).n, 3);
    const tagihan = (await rows(d, 'SELECT jatuh_tempo::text AS t FROM public.subscription_charges ORDER BY 1')).map((r) => r.t);
    assert.deepEqual(tagihan, ['2027-09-10', '2027-10-10', '2027-11-10']);
    assert.equal((await one(d, `SELECT public.subscription_generate_due('2028-06-01') AS n`)).n, 0, 'tidak ada tagihan sesudah berakhir');
    assert.equal((await one(d, 'SELECT next_due::text AS t FROM public.subscriptions')).t, '2027-12-10');

    await assert.rejects(d.exec(`UPDATE public.subscription_charges SET status = 'paid', nominal = 6000000, tanggal_bayar = '2027-09-10',
      pokok = 5800000, bunga = 100000 WHERE jatuh_tempo = '2027-09-10'`), /pokok_bunga_check/);
    await d.exec(`UPDATE public.subscription_charges SET status = 'paid', nominal = 6000000, tanggal_bayar = '2027-09-10',
      pokok = 5800000, bunga = 200000 WHERE jatuh_tempo = '2027-09-10'`);
    assert.ok(id);
  } finally {
    await d.close();
  }
});

test('penyusutan: CHECK source_type wajib diperluas dulu, lalu satu jurnal per bulan yang sudah berakhir', async () => {
  const d = await db();
  try {
    await asetPickup(d);
    await assert.rejects(d.query(`SELECT public.fixed_asset_depreciate_due('2026-10-31')`), /source_type_check/);
    await d.exec(SOURCE_TYPE.replace("SET LOCAL lock_timeout = '10s';", ''));

    const hasil = (await one(d, `SELECT public.fixed_asset_depreciate_due('2026-10-30') AS r`)).r;
    assert.deepEqual(hasil, { jurnal: 2, tertahan: [] }, 'Agustus & September saja — Oktober belum berakhir');
    assert.deepEqual(await jurnalSusut(d), [
      { tanggal: '2026-08-31', memo: 'Penyusutan Pickup — Agu 2026', source_type: 'penyusutan', kode: '1-2091', debit: 0, kredit: 10000 },
      { tanggal: '2026-08-31', memo: 'Penyusutan Pickup — Agu 2026', source_type: 'penyusutan', kode: '5-8001', debit: 10000, kredit: 0 },
      { tanggal: '2026-09-30', memo: 'Penyusutan Pickup — Sep 2026', source_type: 'penyusutan', kode: '1-2091', debit: 0, kredit: 10000 },
      { tanggal: '2026-09-30', memo: 'Penyusutan Pickup — Sep 2026', source_type: 'penyusutan', kode: '5-8001', debit: 10000, kredit: 0 },
    ]);
    // Dipanggil lagi (cron tiap 5 menit) — tidak dobel; Oktober masuk di hari terakhirnya
    assert.equal((await one(d, `SELECT public.fixed_asset_depreciate_due('2026-10-30') AS r`)).r.jurnal, 0);
    assert.equal((await one(d, `SELECT public.fixed_asset_depreciate_due('2026-10-31') AS r`)).r.jurnal, 1);
    const tertaut = await one(d, `SELECT count(*)::int AS n FROM public.fixed_asset_depreciations dep
      JOIN public.journal_entries je ON je.id = dep.journal_entry_id AND je.source_id = dep.id`);
    assert.equal(tertaut.n, 3);
  } finally {
    await d.close();
  }
});

test('penyusutan: bulan terakhir menyerap sisa pembulatan, berhenti di akhir umur; periode tutup buku ditahan', async () => {
  const d = await db({ tutup: [['2026-09-01', '2026-09-30']] });
  try {
    await d.exec(SOURCE_TYPE.replace("SET LOCAL lock_timeout = '10s';", ''));
    await asetPickup(d, { mulai: '2026-06-01', jurnalMulai: '2026-08-01', harga: 100000, umur: 3 });
    const r = (await one(d, `SELECT public.fixed_asset_depreciate_due('2027-12-31') AS r`)).r;
    assert.equal(r.jurnal, 1, 'Agustus (bulan terakhir umur 3 bulan sejak Juni)');
    assert.deepEqual(r.tertahan, []);
    assert.equal((await one(d, `SELECT nominal::float AS n FROM public.fixed_asset_depreciations`)).n, 33334);
    assert.equal((await one(d, 'SELECT public.fixed_asset_akumulasi(100000, 0, 3, 2) AS n')).n, '66666', 'saldo awal akumulasi Juni–Juli');

    await asetPickup(d, { mulai: '2026-09-01', jurnalMulai: '2026-09-01', harga: 300000, umur: 12 });
    const r2 = (await one(d, `SELECT public.fixed_asset_depreciate_due('2026-12-31') AS r`)).r;
    assert.equal(r2.jurnal, 0, 'September di periode tutup buku — berhenti, tidak melompat ke Oktober');
    assert.deepEqual(r2.tertahan.map((x) => [x.bulan, x.alasan]), [['2026-09-01', 'periode sudah tutup buku']]);
  } finally {
    await d.close();
  }
});
