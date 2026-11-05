-- Akun Dana ke Project (keputusan pemilik 5 Nov 2026). Tim project meminta uang dari kas retail,
-- padahal ERP ini untuk manajemen retail. Uangnya dicatat sebagai ASET (Dr 1-1600 / Cr kas lewat
-- Kas Keluar), bukan beban, jadi laba rugi retail tidak terpotong; saldonya = uang yang sudah
-- diambil project dan belum kembali/dipertanggungjawabkan. Uang kembali lewat Kas Masuk (Cr 1-1600).
--
-- Hanya INSERT satu akun baru; Worker yang sedang online tidak membatasi akun lawan Kas Keluar,
-- dan form lama hanya tidak menawarkannya.

INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, parent_id, urutan, is_system, is_header)
SELECT '1-1600', 'Dana ke Project', 'asset', 'debit', p.id, 160, false, false
FROM public.chart_of_accounts p
WHERE p.kode = '1-1000'
ON CONFLICT (kode) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts c JOIN public.chart_of_accounts p ON p.id = c.parent_id
    WHERE c.kode = '1-1600' AND c.tipe = 'asset' AND c.normal_balance = 'debit' AND NOT c.is_header AND p.kode = '1-1000'
  ) THEN
    RAISE EXCEPTION 'Akun 1-1600 Dana ke Project tidak terbentuk di bawah 1-1000 Aset Lancar';
  END IF;
END $$;
