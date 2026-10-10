-- Gaji per orang pindah ke HR (2026-10-10) — pindahkan jurnal LAMA.
--
-- Sampai 3 Okt 2026 gaji dicatat lewat Kas Keluar: satu jurnal per orang,
-- Dr 5-4001 / Cr kas-bank, dengan nama penerima di memo. Memo jurnal terbaca
-- semua akun yang login. Keputusan pemilik: di Keuangan cukup TOTAL per tanggal
-- bayar; untuk siapa berapa disimpan di HR (payroll_manual_entries, izin payroll).
--
-- JALANKAN SESUDAH Worker rilis "gaji manual → HR" online — Worker lama masih
-- menulis nama di memo, jadi jurnal yang dicatatnya sesudah migrasi ini lolos.
-- Dijalankan pemilik di SQL Editor (alat apply_migration menggantung pada DELETE),
-- dibungkus BEGIN … COMMIT + INSERT ke supabase_migrations.schema_migrations.
--
-- Urutan: snapshot saldo → pilih & periksa jurnal → arsip → jurnal gabungan per
-- tanggal → rincian HR per jurnal asal → hapus jurnal asal → verifikasi.
-- File ini sengaja TIDAK memuat nama atau angka gaji: hanya kriteria & invarian.
-- Periode tertutup aman — saldo tiap (akun, tanggal) dijamin tidak berubah.
-- Dijalankan kedua kali: gagal di CREATE TABLE arsip, tanpa mengubah apa pun.

-- 1. Saldo seluruh buku per (akun, tanggal) sebelum ada yang berubah.
CREATE TEMP TABLE gaji_saldo_sebelum ON COMMIT DROP AS
SELECT jl.coa_id, je.tanggal, sum(jl.debit) AS debit, sum(jl.kredit) AS kredit
FROM public.journal_lines jl
JOIN public.journal_entries je ON je.id = jl.journal_entry_id
GROUP BY jl.coa_id, je.tanggal;

-- 2. Jurnal gaji per orang: manual, menyentuh 5-4001, belum punya rincian HR.
--    (Jurnal yang dicatat Worker baru sudah bermemo generik + punya rincian.)
CREATE TEMP TABLE gaji_asal ON COMMIT DROP AS
SELECT je.id, je.tanggal
FROM public.journal_entries je
WHERE je.source_type = 'manual'
  AND EXISTS (SELECT 1 FROM public.journal_lines jl JOIN public.chart_of_accounts c ON c.id = jl.coa_id
              WHERE jl.journal_entry_id = je.id AND c.kode = '5-4001')
  AND NOT EXISTS (SELECT 1 FROM public.payroll_manual_entries p WHERE p.je_id = je.id);

DO $$
DECLARE
  v_n     int;
  v_buruk int;
BEGIN
  SELECT count(*) INTO v_n FROM gaji_asal;
  IF v_n = 0 THEN
    RAISE NOTICE 'Tidak ada jurnal gaji per orang — migrasi tidak mengubah apa pun';
  END IF;

  -- Hanya bentuk yang dipahami migrasi ini: tepat 2 baris, Dr 5-4001 dan Cr satu
  -- akun kas/bank (1-11xx) bernilai sama. Bentuk lain dipindahkan manual.
  SELECT count(*) INTO v_buruk
  FROM gaji_asal g
  WHERE (SELECT count(*) FROM public.journal_lines l WHERE l.journal_entry_id = g.id) <> 2
     OR NOT EXISTS (
       SELECT 1
       FROM public.journal_lines a
       JOIN public.chart_of_accounts ca ON ca.id = a.coa_id
       JOIN public.journal_lines b ON b.journal_entry_id = a.journal_entry_id AND b.id <> a.id
       JOIN public.chart_of_accounts cb ON cb.id = b.coa_id
       WHERE a.journal_entry_id = g.id
         AND ca.kode = '5-4001' AND a.debit > 0 AND a.kredit = 0
         AND cb.kode LIKE '1-11%' AND b.kredit = a.debit AND b.debit = 0);
  IF v_buruk > 0 THEN
    RAISE EXCEPTION '% jurnal gaji tidak berbentuk Dr 5-4001 / Cr kas-bank — pindahkan manual dulu', v_buruk;
  END IF;

  -- Piutang kasbon & hutang gaji belum pernah dicatat manual (Okt 2026). Kalau
  -- sekarang ada, migrasi ini tidak tahu cara memindahkannya.
  IF EXISTS (
    SELECT 1
    FROM public.journal_entries je
    JOIN public.journal_lines jl ON jl.journal_entry_id = je.id
    JOIN public.chart_of_accounts c ON c.id = jl.coa_id
    WHERE je.source_type = 'manual' AND c.kode IN ('1-1500', '2-1004')
      AND NOT EXISTS (SELECT 1 FROM public.payroll_manual_entries p WHERE p.je_id = je.id)
  ) THEN
    RAISE EXCEPTION 'Ada jurnal manual ke 1-1500/2-1004 tanpa rincian HR — belum ditangani migrasi ini';
  END IF;
END $$;

-- 3. Arsip jurnal asal (header + baris). Memonya memuat nama, jadi hanya service_role.
--    Sengaja tanpa IF NOT EXISTS: arsip yang sudah ada berarti migrasi ini sudah jalan.
CREATE TABLE public.journal_gaji_arsip_20261010 AS
SELECT je.id         AS je_id,
       je.nomor,
       je.tanggal,
       je.memo,
       je.source_type,
       je.source_id,
       je.created_by,
       je.created_at AS je_created_at,
       jl.id         AS line_id,
       jl.coa_id,
       c.kode        AS coa_kode,
       jl.debit,
       jl.kredit,
       jl.keterangan,
       jl.kategori,
       now()         AS diarsipkan_at
FROM public.journal_entries je
JOIN public.journal_lines jl ON jl.journal_entry_id = je.id
JOIN public.chart_of_accounts c ON c.id = jl.coa_id
WHERE je.id IN (SELECT id FROM gaji_asal);

ALTER TABLE public.journal_gaji_arsip_20261010 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.journal_gaji_arsip_20261010 FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.journal_gaji_arsip_20261010 TO service_role;
CREATE POLICY "service_role_all" ON public.journal_gaji_arsip_20261010
  FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMENT ON TABLE public.journal_gaji_arsip_20261010 IS
  'Arsip audit — jurnal gaji per orang sebelum digabung per tanggal (migrasi gaji_manual_ke_hr). Memo memuat nama. Jangan dihapus.';

-- 4. Satu jurnal gabungan per tanggal bayar: Dr 5-4001 total / Cr tiap akun kas-bank.
CREATE TEMP TABLE gaji_gabungan (tanggal date PRIMARY KEY, je_id uuid NOT NULL, n int NOT NULL) ON COMMIT DROP;

WITH per_tgl AS (
  SELECT tanggal, count(*)::int AS n FROM gaji_asal GROUP BY tanggal
), baru AS (
  INSERT INTO public.journal_entries (tanggal, memo, source_type)
  SELECT tanggal, format('Gaji karyawan — %s pembayaran (rincian di HR)', n), 'manual'
  FROM per_tgl
  ORDER BY tanggal
  RETURNING id, tanggal
)
INSERT INTO gaji_gabungan (tanggal, je_id, n)
SELECT b.tanggal, b.id, p.n FROM baru b JOIN per_tgl p USING (tanggal);

INSERT INTO public.journal_lines (journal_entry_id, coa_id, debit, kredit)
SELECT g.je_id, a.coa_id, sum(a.debit), sum(a.kredit)
FROM public.journal_gaji_arsip_20261010 a
JOIN gaji_gabungan g ON g.tanggal = a.tanggal
GROUP BY g.je_id, a.coa_id;

-- 5. Rincian HR: satu baris per jurnal asal, menunjuk ke jurnal gabungannya.
INSERT INTO public.payroll_manual_entries
  (je_id, tanggal, coa_kode, nominal, kas_kode, keterangan, sumber, sumber_je_id, created_by, created_at)
SELECT g.je_id, a.tanggal, '5-4001', a.debit, k.coa_kode,
       concat_ws(' · ', nullif(btrim(a.memo), ''), nullif(btrim(a.keterangan), ''), nullif(btrim(k.keterangan), '')),
       'migrasi', a.je_id, a.created_by, a.je_created_at
FROM public.journal_gaji_arsip_20261010 a
JOIN public.journal_gaji_arsip_20261010 k ON k.je_id = a.je_id AND k.line_id <> a.line_id
JOIN gaji_gabungan g ON g.tanggal = a.tanggal
WHERE a.coa_kode = '5-4001';

-- 6. Jurnal per orang dihapus (barisnya ikut lewat ON DELETE CASCADE).
DELETE FROM public.journal_entries WHERE id IN (SELECT id FROM gaji_asal);

-- 7. Verifikasi — meleset sedikit pun, seluruh migrasi batal.
DO $$
DECLARE
  v_asal    int;
  v_selisih int;
BEGIN
  SELECT count(*) INTO v_asal FROM gaji_asal;

  -- Saldo tiap (akun, tanggal) di SELURUH buku identik dengan sebelum migrasi:
  -- laba rugi, neraca, arus kas, dan buku besar per tanggal tidak bergeser.
  WITH sesudah AS (
    SELECT jl.coa_id, je.tanggal, sum(jl.debit) AS debit, sum(jl.kredit) AS kredit
    FROM public.journal_lines jl
    JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    GROUP BY jl.coa_id, je.tanggal
  )
  SELECT count(*) INTO v_selisih
  FROM gaji_saldo_sebelum s
  FULL JOIN sesudah t USING (coa_id, tanggal)
  WHERE coalesce(s.debit, 0) <> coalesce(t.debit, 0) OR coalesce(s.kredit, 0) <> coalesce(t.kredit, 0);
  IF v_selisih > 0 THEN
    RAISE EXCEPTION 'Saldo % pasangan (akun, tanggal) berubah', v_selisih;
  END IF;

  IF EXISTS (SELECT 1 FROM public.journal_entries WHERE id IN (SELECT id FROM gaji_asal)) THEN
    RAISE EXCEPTION 'Masih ada jurnal gaji per orang yang belum terhapus';
  END IF;

  IF (SELECT count(*) FROM public.journal_gaji_arsip_20261010) <> 2 * v_asal THEN
    RAISE EXCEPTION 'Arsip tidak lengkap: % baris untuk % jurnal', (SELECT count(*) FROM public.journal_gaji_arsip_20261010), v_asal;
  END IF;

  IF (SELECT count(*) FROM public.payroll_manual_entries WHERE sumber = 'migrasi'
        AND sumber_je_id IN (SELECT je_id FROM public.journal_gaji_arsip_20261010)) <> v_asal THEN
    RAISE EXCEPTION 'Rincian HR tidak satu per jurnal asal';
  END IF;

  -- Tiap jurnal gabungan berimbang, dan rincian HR-nya berjumlah persis debit 5-4001-nya.
  IF EXISTS (
    SELECT 1
    FROM gaji_gabungan g
    WHERE (SELECT coalesce(sum(debit - kredit), 0) FROM public.journal_lines WHERE journal_entry_id = g.je_id) <> 0
       OR (SELECT coalesce(sum(p.nominal), 0) FROM public.payroll_manual_entries p WHERE p.je_id = g.je_id)
          <> (SELECT coalesce(sum(l.debit), 0) FROM public.journal_lines l
              JOIN public.chart_of_accounts c ON c.id = l.coa_id
              WHERE l.journal_entry_id = g.je_id AND c.kode = '5-4001')
       OR (SELECT count(*) FROM public.payroll_manual_entries p WHERE p.je_id = g.je_id) <> g.n
  ) THEN
    RAISE EXCEPTION 'Jurnal gabungan tidak cocok dengan rincian HR-nya';
  END IF;

  -- Tidak tersisa jurnal manual gaji tanpa rincian HR.
  IF EXISTS (
    SELECT 1
    FROM public.journal_entries je
    JOIN public.journal_lines jl ON jl.journal_entry_id = je.id
    JOIN public.chart_of_accounts c ON c.id = jl.coa_id
    WHERE je.source_type = 'manual' AND c.kode = '5-4001'
      AND NOT EXISTS (SELECT 1 FROM public.payroll_manual_entries p WHERE p.je_id = je.id)
  ) THEN
    RAISE EXCEPTION 'Masih ada jurnal gaji manual tanpa rincian HR';
  END IF;

  RAISE NOTICE 'Gaji manual → HR: % jurnal per orang digabung jadi % jurnal per tanggal', v_asal, (SELECT count(*) FROM gaji_gabungan);
END $$;
