import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const M1 = await readFile(new URL('../../supabase/migrations/20261010100000_gaji_manual_hr.sql', import.meta.url), 'utf8');
const M2 = await readFile(new URL('../../supabase/migrations/20261010120000_gaji_manual_ke_hr.sql', import.meta.url), 'utf8');

const KODE = ['1-1101', '1-1102', '1-1500', '2-1001', '2-1004', '5-2001', '5-3004', '5-4001'];
const coa = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;

// Bentuk data produksi per 10 Okt 2026: 31 jurnal gaji per orang di 14 tanggal
// bayar, tiap tanggal satu akun kas. Jumlah per tanggal & akun mengikuti produksi;
// nama dan nominal SINTETIS.
const TANGGAL_BAYAR = [
  ['2026-08-13', 1, '1-1102'], ['2026-08-15', 2, '1-1102'], ['2026-08-19', 1, '1-1101'],
  ['2026-08-21', 1, '1-1101'], ['2026-08-22', 2, '1-1102'], ['2026-08-24', 1, '1-1101'],
  ['2026-08-25', 7, '1-1102'], ['2026-08-29', 3, '1-1102'], ['2026-09-05', 2, '1-1102'],
  ['2026-09-12', 2, '1-1102'], ['2026-09-19', 1, '1-1102'], ['2026-09-25', 6, '1-1102'],
  ['2026-09-26', 1, '1-1102'], ['2026-10-03', 1, '1-1102'],
];
const GAJI = TANGGAL_BAYAR.flatMap(([tanggal, n, kas], i) => Array.from({ length: n }, (_, j) => ({
  tanggal, kas, memo: `Gaji Karyawan ${String.fromCharCode(65 + j)}${i} minggu ini`, nominal: 400000 + 12345 * (i + j),
})));

async function db({ ekstra = '' } = {}) {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE TABLE public.chart_of_accounts(id uuid PRIMARY KEY, kode text UNIQUE NOT NULL);
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor text UNIQUE, tanggal date NOT NULL,
      memo text, source_type text, source_id uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.journal_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
      coa_id uuid NOT NULL REFERENCES public.chart_of_accounts(id),
      debit numeric NOT NULL DEFAULT 0 CHECK (debit >= 0), kredit numeric NOT NULL DEFAULT 0 CHECK (kredit >= 0),
      keterangan text, kategori text, created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_debit_xor_kredit CHECK ((debit > 0 AND kredit = 0) OR (debit = 0 AND kredit > 0) OR (debit = 0 AND kredit = 0)));
    CREATE TABLE public.closed_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date, je_id uuid);
    INSERT INTO public.closed_periods(period_start, period_end) VALUES ('2026-07-01', '2026-07-31'), ('2026-08-01', '2026-08-31');
    -- Nomor jurnal diisi trigger, seperti produksi (journal_entries_assign_nomor)
    CREATE SEQUENCE public.jn;
    CREATE FUNCTION public.journal_entries_assign_nomor() RETURNS trigger AS $f$
    BEGIN NEW.nomor := 'JU-' || to_char(NEW.tanggal, 'YYYYMM') || '-' || lpad(nextval('public.jn')::text, 4, '0'); RETURN NEW; END
    $f$ LANGUAGE plpgsql;
    CREATE TRIGGER trg_journal_entries_assign_nomor BEFORE INSERT ON public.journal_entries
      FOR EACH ROW EXECUTE FUNCTION public.journal_entries_assign_nomor();
    ${KODE.map(k => `INSERT INTO public.chart_of_accounts VALUES ('${coa(k)}', '${k}');`).join('\n')}
    CREATE FUNCTION public.je(p_tgl date, p_memo text, p_tipe text, p_baris jsonb) RETURNS uuid AS $f$
    DECLARE v uuid;
    BEGIN
      INSERT INTO public.journal_entries(tanggal, memo, source_type, created_at) VALUES (p_tgl, p_memo, p_tipe, p_tgl + time '10:00')
      RETURNING id INTO v;
      INSERT INTO public.journal_lines(journal_entry_id, coa_id, debit, kredit, keterangan)
      SELECT v, c.id, (b->>1)::numeric, (b->>2)::numeric, b->>3 FROM jsonb_array_elements(p_baris) b JOIN public.chart_of_accounts c ON c.kode = b->>0;
      RETURN v;
    END $f$ LANGUAGE plpgsql;
  `);
  await d.exec(M1);
  const sql = GAJI.map(g => `SELECT public.je('${g.tanggal}', '${g.memo}', 'manual', '[["5-4001",${g.nominal},0],["${g.kas}",0,${g.nominal}]]');`);
  // Bukan gaji: upah harian (tetap di Keuangan), beban lain, pembayaran order
  sql.push(`SELECT public.je('2026-08-25', 'Upah harian Tukang Sintetis', 'manual', '[["5-2001",150000,0],["1-1101",0,150000]]');`);
  sql.push(`SELECT public.je('2026-09-25', 'Beli lem', 'manual', '[["5-3004",25000,0],["1-1101",0,25000]]');`);
  sql.push(`SELECT public.je('2026-09-25', 'DP - INV-1', 'order_payment', '[["1-1102",300000,0],["2-1001",0,300000]]');`);
  // Dicatat Worker baru: memo generik + rincian HR → tidak disentuh migrasi
  sql.push(`DO $x$ DECLARE v uuid; BEGIN
    v := public.je('2026-10-09', 'Gaji karyawan — rincian di HR', 'manual', '[["5-4001",700000,0],["1-1102",0,700000]]');
    INSERT INTO public.payroll_manual_entries(je_id, tanggal, coa_kode, nominal, kas_kode, keterangan, sumber)
    VALUES (v, '2026-10-09', '5-4001', 700000, '1-1102', 'Gaji Karyawan Baru', 'kas_keluar');
  END $x$;`);
  sql.push(ekstra);
  await d.exec(sql.join('\n'));
  return d;
}

const rows = async (d, s) => (await d.query(s)).rows;
const one = async (d, s) => (await rows(d, s))[0];
const angka = async (d, s) => Number(Object.values(await one(d, s))[0]);
const jalankanM2 = (d) => d.exec(`BEGIN;\n${M2}\nCOMMIT;`);
const saldoPerAkunTanggal = (d) => rows(d, `
  SELECT c.kode, je.tanggal::text, sum(l.debit)::bigint AS debit, sum(l.kredit)::bigint AS kredit
  FROM public.journal_lines l JOIN public.journal_entries je ON je.id = l.journal_entry_id
  JOIN public.chart_of_accounts c ON c.id = l.coa_id GROUP BY 1, 2 ORDER BY 1, 2`);

test('gaji lama: 31 jurnal per orang jadi 14 jurnal per tanggal, rincian & nama pindah ke HR', async () => {
  const d = await db();
  try {
    const sebelum = await saldoPerAkunTanggal(d);
    const upah = await one(d, `SELECT id, memo FROM public.journal_entries WHERE memo LIKE 'Upah harian%'`);

    await jalankanM2(d);

    // Saldo tiap (akun, tanggal) identik — laporan apa pun tidak bergeser
    assert.deepEqual(await saldoPerAkunTanggal(d), sebelum);

    const gabungan = await rows(d, `
      SELECT je.tanggal::text, je.memo, je.source_type, count(l.*)::int AS baris
      FROM public.journal_entries je JOIN public.journal_lines l ON l.journal_entry_id = je.id
      WHERE je.memo LIKE '%pembayaran (rincian di HR)' GROUP BY 1, 2, 3 ORDER BY 1`);
    assert.equal(gabungan.length, 14);
    assert.deepEqual(gabungan.map(g => [g.tanggal, g.memo]),
      TANGGAL_BAYAR.map(([t, n]) => [t, `Gaji karyawan — ${n} pembayaran (rincian di HR)`]));
    assert.ok(gabungan.every(g => g.source_type === 'manual' && g.baris === 2));

    // Tidak ada lagi nama di memo/keterangan jurnal mana pun yang menyentuh 5-4001
    const bacaan = await rows(d, `
      SELECT je.memo, l.keterangan FROM public.journal_entries je JOIN public.journal_lines l ON l.journal_entry_id = je.id
      WHERE je.id IN (SELECT journal_entry_id FROM public.journal_lines WHERE coa_id = '${coa('5-4001')}')`);
    assert.doesNotMatch(JSON.stringify(bacaan), /Karyawan [A-Z]/);

    // Rincian HR: satu per jurnal asal, teks & nominal & akun kas asli
    const rinci = await rows(d, `
      SELECT p.tanggal::text, p.keterangan, p.nominal::bigint AS nominal, p.kas_kode, p.sumber, je.memo AS memo_jurnal
      FROM public.payroll_manual_entries p JOIN public.journal_entries je ON je.id = p.je_id
      WHERE p.sumber = 'migrasi' ORDER BY p.tanggal, p.keterangan`);
    assert.equal(rinci.length, 31);
    const harap = GAJI.map(g => ({ tanggal: g.tanggal, keterangan: g.memo, nominal: g.nominal, kas_kode: g.kas }))
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.keterangan.localeCompare(b.keterangan));
    assert.deepEqual(rinci.map(r => ({ tanggal: r.tanggal, keterangan: r.keterangan, nominal: Number(r.nominal), kas_kode: r.kas_kode })), harap);
    assert.ok(rinci.every(r => r.memo_jurnal.startsWith('Gaji karyawan — ')));

    // Yang bukan gaji per orang tidak tersentuh
    assert.deepEqual(await one(d, `SELECT id, memo FROM public.journal_entries WHERE memo LIKE 'Upah harian%'`), upah);
    assert.equal(await angka(d, `SELECT count(*) FROM public.payroll_manual_entries WHERE sumber = 'kas_keluar'`), 1);
    assert.equal(await angka(d, `SELECT count(*) FROM public.journal_entries WHERE memo = 'Gaji karyawan — rincian di HR'`), 1);

    // Arsip lengkap dan terkunci; tabel HR juga hanya untuk service_role
    assert.equal(await angka(d, 'SELECT count(*) FROM public.journal_gaji_arsip_20261010'), 62);
    for (const t of ['payroll_manual_entries', 'journal_gaji_arsip_20261010']) {
      for (const role of ['anon', 'authenticated']) {
        assert.equal((await one(d, `SELECT has_table_privilege('${role}', 'public.${t}', 'SELECT') AS a`)).a, false, `${role} → ${t}`);
      }
      assert.equal((await one(d, `SELECT has_table_privilege('service_role', 'public.${t}', 'SELECT') AS a`)).a, true);
    }

    // Dijalankan kedua kali: gagal tanpa mengubah apa pun
    const nJurnal = await angka(d, 'SELECT count(*) FROM public.journal_entries');
    await assert.rejects(jalankanM2(d), /journal_gaji_arsip_20261010/);
    await d.exec('ROLLBACK');
    assert.equal(await angka(d, 'SELECT count(*) FROM public.journal_entries'), nJurnal);
    assert.equal(await angka(d, 'SELECT count(*) FROM public.payroll_manual_entries'), 32);

    // Jurnal gabungan dihapus → rinciannya ikut hilang (FK CASCADE di M1)
    await d.exec(`DELETE FROM public.journal_entries WHERE tanggal = '2026-08-25' AND memo LIKE 'Gaji karyawan — 7%'`);
    assert.equal(await angka(d, `SELECT count(*) FROM public.payroll_manual_entries WHERE tanggal = '2026-08-25'`), 0);
  } finally {
    await d.close();
  }
});

test('gaji lama berbentuk lain (3 baris) → seluruh migrasi batal, data utuh', async () => {
  const d = await db({ ekstra: `SELECT public.je('2026-09-30', 'Gaji Karyawan Z potong kasbon', 'manual', '[["5-4001",500000,0],["1-1102",0,450000],["1-1500",0,50000]]');` });
  try {
    const sebelum = await saldoPerAkunTanggal(d);
    await assert.rejects(jalankanM2(d), /tidak berbentuk Dr 5-4001/);
    await d.exec('ROLLBACK');
    assert.deepEqual(await saldoPerAkunTanggal(d), sebelum);
    assert.equal(await angka(d, `SELECT count(*) FROM public.journal_entries WHERE memo LIKE 'Gaji Karyawan%'`), 32);
    assert.equal(await angka(d, `SELECT count(*) FROM pg_tables WHERE tablename = 'journal_gaji_arsip_20261010'`), 0);
  } finally {
    await d.close();
  }
});

test('database tanpa jurnal gaji (bangun ulang dari nol) → migrasi tidak mengubah apa pun', async () => {
  const d = await db({ ekstra: `DELETE FROM public.journal_entries WHERE memo LIKE 'Gaji Karyawan%';` });
  try {
    const sebelum = await saldoPerAkunTanggal(d);
    await jalankanM2(d);
    assert.deepEqual(await saldoPerAkunTanggal(d), sebelum);
    assert.equal(await angka(d, 'SELECT count(*) FROM public.journal_gaji_arsip_20261010'), 0);
  } finally {
    await d.close();
  }
});

test('tabel rincian HR menolak akun & nominal di luar aturan', async () => {
  const d = await db();
  try {
    const je = (await one(d, `SELECT id FROM public.journal_entries LIMIT 1`)).id;
    const tulis = (kode, nominal, sumber = 'kas_keluar') => d.query(`
      INSERT INTO public.payroll_manual_entries(je_id, tanggal, coa_kode, nominal, sumber) VALUES ('${je}', '2026-10-01', '${kode}', ${nominal}, '${sumber}')`);
    await assert.rejects(tulis('5-2001', 1000), /coa_kode_check/);
    await assert.rejects(tulis('5-4001', 0), /nominal_check/);
    await assert.rejects(tulis('5-4001', 1000, 'impor'), /sumber_check/);
    await tulis('1-1500', -1000);
  } finally {
    await d.close();
  }
});
