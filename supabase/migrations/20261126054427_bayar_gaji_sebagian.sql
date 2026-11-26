-- Bayar gaji sebagian per karyawan (pemilik 26 Nov 2026: kas belum cukup untuk semua, sebagian karyawan
-- dibayar dulu).
--
-- payroll_items.paid_at / paid_je_id = slip itu sudah dibayar dan jurnal pembayarannya. Satu pembayaran
-- (satu jurnal Dr 2-1004 / Cr kas) boleh mencakup beberapa slip. payrolls.mulai_dibayar_at = waktu
-- pembayaran sebagian pertama: payroll yang mulai dibayar diperlakukan seperti 'paid' untuk penguncian
-- (koreksi absensi/cuti di rentangnya ditolak, finalisasi ulang & hapus ditolak) — status 'paid' baru
-- dipasang saat semua slip terbayar.
--
-- Expand saja: kolom baru nullable. Worker lama tidak membaca/menulisnya; payroll yang dibayar penuh
-- lewat Worker lama tetap ditandai di payrolls.status/paid_at seperti dulu.

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_je_id uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL;

ALTER TABLE public.payrolls
  ADD COLUMN IF NOT EXISTS mulai_dibayar_at timestamptz;

COMMENT ON COLUMN public.payroll_items.paid_at IS 'Slip ini sudah dibayar (tanggal bayar yang dipilih, 12.00 WIB); NULL = belum, kecuali payroll lama ber-status paid';
COMMENT ON COLUMN public.payroll_items.paid_je_id IS 'Jurnal pembayaran (Dr 2-1004 / Cr kas) yang memuat slip ini';
COMMENT ON COLUMN public.payrolls.mulai_dibayar_at IS 'Pembayaran sebagian pertama — payroll terkunci seperti paid walau status masih finalized';

DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'payroll_items' AND column_name IN ('paid_at', 'paid_je_id')) <> 2
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'payrolls' AND column_name = 'mulai_dibayar_at') THEN
    RAISE EXCEPTION 'Kolom bayar sebagian tidak terbentuk sesuai rencana';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_items WHERE paid_at IS NOT NULL OR paid_je_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.payrolls WHERE mulai_dibayar_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Kolom baru wajib kosong untuk data yang sudah ada';
  END IF;
END $$;
