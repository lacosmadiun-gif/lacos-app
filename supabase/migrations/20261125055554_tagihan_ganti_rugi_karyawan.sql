-- Tagihan ganti rugi ke karyawan (pemilik 25 Nov 2026: sticker rusak dibebankan ke karyawan, dipotong
-- di payroll berikutnya).
--
-- employee_loans dipakai bersama: jenis 'kasbon' (uang keluar dari kas, Dr 1-1500 / Cr kas) atau
-- 'ganti_rugi' (TANPA uang keluar: Dr 1-1500 / Cr akun biaya yang dipulihkan, mis. 5-2004). Potong gaji,
-- pelunasan, dan pembatalan memakai jalur kasbon yang sama. Bawaan 'kasbon', jadi baris lama dan Worker
-- lama (insert tanpa kolom ini) tidak berubah.
--
-- Expand saja: kolom baru ber-default + CHECK pada kolom baru itu.

ALTER TABLE public.employee_loans
  ADD COLUMN IF NOT EXISTS jenis text NOT NULL DEFAULT 'kasbon';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_loans_jenis_check') THEN
    ALTER TABLE public.employee_loans
      ADD CONSTRAINT employee_loans_jenis_check CHECK (jenis IN ('kasbon', 'ganti_rugi'));
  END IF;
END $$;

COMMENT ON COLUMN public.employee_loans.jenis IS
  'kasbon = uang dicairkan dari kas; ganti_rugi = tagihan ke karyawan tanpa uang keluar (Cr akun biaya), dipotong payroll seperti kasbon';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'employee_loans' AND column_name = 'jenis'
       AND is_nullable = 'NO' AND column_default LIKE '''kasbon''%'
  ) THEN
    RAISE EXCEPTION 'Kolom employee_loans.jenis tidak terbentuk sesuai rencana';
  END IF;
  IF EXISTS (SELECT 1 FROM public.employee_loans WHERE jenis IS DISTINCT FROM 'kasbon') THEN
    RAISE EXCEPTION 'Kasbon yang sudah ada wajib tetap berjenis kasbon';
  END IF;
END $$;
