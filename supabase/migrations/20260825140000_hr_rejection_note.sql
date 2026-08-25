-- Alasan penolakan cuti & lembur.
--
-- Kolom `reason` yang sudah ada adalah alasan PEMOHON — dipakai ulang untuk
-- catatan penolakan berarti menimpa keterangan karyawan. Penolak butuh
-- kolomnya sendiri supaya karyawan tahu kenapa pengajuannya ditolak.

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS rejection_note TEXT;

ALTER TABLE public.overtime_requests
  ADD COLUMN IF NOT EXISTS rejection_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='leave_requests' AND column_name='rejection_note'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='overtime_requests' AND column_name='rejection_note'
  ) THEN
    RAISE EXCEPTION 'Kolom rejection_note gagal ditambahkan';
  END IF;
END $$;
