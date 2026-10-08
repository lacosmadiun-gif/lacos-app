-- Migration: pindahkan jurnal langganan lama ke 5-3013 Biaya Langganan Software
--
-- KENAPA: sebelum ada akun langganan, dua pembayaran langganan dicatat manual
-- ke akun yang berbeda:
--
--   JE-202608-307  26 Agu 2026  BERLANGGANAN CAPCUT                    Rp144.000  5-3002 Keperluan Kantor
--   JE-202609-421  22 Sep 2026  BERLANGGANAN GOOGLE DRIVE & CHAT GPT   Rp416.000  5-3007 Biaya Internet
--
-- Hanya baris DEBIT bebannya yang dipindah; baris kredit Bank BCA tidak
-- berubah. Total beban, kas, dan laba per bulan tetap sama — yang bergeser
-- hanya pembagian antar-akun di dalam 5-3000 Beban Overhead.
--
-- Baris dipatok lewat id-nya (bukan pencarian teks memo) DAN dicocokkan dengan
-- akun + nominal yang diperiksa saat migrasi ini ditulis. Kalau barisnya sudah
-- berubah sejak itu, migrasi dibatalkan, bukan menebak. Di database tanpa data
-- produksi (replay dari nol) kedua baris tidak ada dan migrasi tidak mengubah
-- apa pun.
--
-- Agustus dan September belum ditutup buku (yang ditutup baru Juli). Kalau
-- saat migrasi diterapkan periodenya sudah ditutup, migrasi dibatalkan —
-- membuka periode adalah keputusan tersendiri.
--
-- Arsip: journal_langganan_arsip_20261008 (isi baris sebelum dipindah).

SET LOCAL lock_timeout = '10s';

-- Sengaja tanpa IF NOT EXISTS: migrasi ini jalan sekali; kalau arsipnya sudah
-- ada, lebih baik gagal daripada memakai arsip lama tanpa sadar.
CREATE TABLE public.journal_langganan_arsip_20261008 AS
SELECT jl.*, c.kode AS coa_kode_lama, now() AS diarsipkan_at
FROM public.journal_lines jl
JOIN public.chart_of_accounts c ON c.id = jl.coa_id
WHERE jl.id IN ('357b94de-e1f8-46c3-a7b8-d4a812733d77', '19ae3f86-0f01-4f49-abf7-76d76891a891');

-- Tabel CREATE TABLE AS tidak mewarisi RLS — kunci seperti arsip lain
-- (20260930100000_rls_tabel_arsip.sql).
ALTER TABLE public.journal_langganan_arsip_20261008 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.journal_langganan_arsip_20261008 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.journal_langganan_arsip_20261008 TO service_role;
CREATE POLICY "service_role_all" ON public.journal_langganan_arsip_20261008
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DO $$
DECLARE
  v_target    uuid;
  v_ada       integer;
  v_cocok     integer;
  v_tutup     integer;
  v_pindah    integer;
  v_timpang   integer;
BEGIN
  SELECT id INTO v_target FROM public.chart_of_accounts WHERE kode = '5-3013';
  IF v_target IS NULL THEN
    RAISE EXCEPTION 'COA 5-3013 belum ada — jalankan 20261008140852_langganan.sql dulu';
  END IF;

  SELECT count(*) INTO v_ada
  FROM public.journal_lines
  WHERE id IN ('357b94de-e1f8-46c3-a7b8-d4a812733d77', '19ae3f86-0f01-4f49-abf7-76d76891a891');

  IF v_ada = 0 THEN
    RAISE NOTICE 'Jurnal langganan lama tidak ada di database ini — tidak ada yang dipindah';
    RETURN;
  END IF;

  -- Persis seperti saat diperiksa: akun lama, nominal, dan memo.
  SELECT count(*) INTO v_cocok
  FROM public.journal_lines jl
  JOIN public.chart_of_accounts c ON c.id = jl.coa_id
  JOIN public.journal_entries  je ON je.id = jl.journal_entry_id
  WHERE (jl.id = '357b94de-e1f8-46c3-a7b8-d4a812733d77' AND c.kode = '5-3002'
         AND jl.debit = 144000 AND jl.kredit = 0 AND je.memo ILIKE 'BERLANGGANAN CAPCUT%')
     OR (jl.id = '19ae3f86-0f01-4f49-abf7-76d76891a891' AND c.kode = '5-3007'
         AND jl.debit = 416000 AND jl.kredit = 0 AND je.memo ILIKE 'BERLANGGANAN GOOGLE DRIVE%');
  IF v_cocok <> 2 THEN
    RAISE EXCEPTION 'Baris jurnal langganan lama sudah berubah sejak diperiksa (cocok %/2) — periksa ulang sebelum memindah', v_cocok;
  END IF;

  SELECT count(*) INTO v_tutup
  FROM public.journal_lines jl
  JOIN public.journal_entries je ON je.id = jl.journal_entry_id
  JOIN public.closed_periods  cp ON je.tanggal BETWEEN cp.period_start AND cp.period_end
  WHERE jl.id IN ('357b94de-e1f8-46c3-a7b8-d4a812733d77', '19ae3f86-0f01-4f49-abf7-76d76891a891');
  IF v_tutup > 0 THEN
    RAISE EXCEPTION 'Periode jurnal langganan lama sudah ditutup buku — buka periodenya dulu kalau memang ingin dipindah';
  END IF;

  IF (SELECT count(*) FROM public.journal_langganan_arsip_20261008) <> 2 THEN
    RAISE EXCEPTION 'Arsip tidak memuat 2 baris — pemindahan dibatalkan';
  END IF;

  UPDATE public.journal_lines
  SET coa_id = v_target
  WHERE id IN ('357b94de-e1f8-46c3-a7b8-d4a812733d77', '19ae3f86-0f01-4f49-abf7-76d76891a891');
  GET DIAGNOSTICS v_pindah = ROW_COUNT;

  -- Verifikasi
  IF v_pindah <> 2 THEN
    RAISE EXCEPTION 'Yang terpindah % baris, seharusnya 2', v_pindah;
  END IF;

  IF (SELECT coalesce(sum(debit), 0) FROM public.journal_lines
      WHERE coa_id = v_target
        AND id IN ('357b94de-e1f8-46c3-a7b8-d4a812733d77', '19ae3f86-0f01-4f49-abf7-76d76891a891')) <> 560000 THEN
    RAISE EXCEPTION 'Total yang terpindah ke 5-3013 bukan Rp560.000';
  END IF;

  SELECT count(*) INTO v_timpang
  FROM (
    SELECT jl.journal_entry_id
    FROM public.journal_lines jl
    WHERE jl.journal_entry_id IN (SELECT journal_entry_id FROM public.journal_langganan_arsip_20261008)
    GROUP BY jl.journal_entry_id
    HAVING sum(jl.debit) <> sum(jl.kredit)
  ) t;
  IF v_timpang > 0 THEN
    RAISE EXCEPTION 'Jurnal tidak balance setelah dipindah';
  END IF;

  RAISE NOTICE 'Dipindah ke 5-3013: % baris, Rp560.000', v_pindah;
END $$;
