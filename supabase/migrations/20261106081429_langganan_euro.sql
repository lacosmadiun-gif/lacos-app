-- Langganan ditagih dalam Euro (pemilik 6 Nov 2026: langganan Dualhook dibayar EUR).
--
-- CHECK subscriptions.mata_uang diperluas dari ('IDR', 'USD') menjadi ('IDR', 'USD', 'EUR').
-- Seperti USD, harga EUR hanya catatan (`harga_valas`); jurnalnya tetap rupiah yang benar-benar
-- terpotong saat tagihan dibayar. Cicilan tetap wajib rupiah (subscriptions_cicilan_check).
--
-- Backward-compatible: hanya menambah nilai yang boleh — Worker lama tidak pernah mengirim EUR.
-- Jalankan SEBELUM Worker yang menawarkan EUR online (kalau sesudahnya, menyimpan langganan EUR
-- ditolak CHECK sampai file ini jalan; data lain tidak terganggu).
--
-- Mengganti CHECK butuh menghapus constraint lama dulu, dan alat migrasi Supabase menggantung
-- pada perintah itu — file ini dijalankan pemilik di SQL Editor (BEGIN … COMMIT + catatan ke
-- supabase_migrations.schema_migrations).

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_mata_uang_check;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_mata_uang_check
  CHECK (mata_uang IN ('IDR', 'USD', 'EUR'));

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE
  def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conname = 'subscriptions_mata_uang_check' AND conrelid = 'public.subscriptions'::regclass;
  IF def IS NULL OR position('EUR' IN def) = 0 OR position('USD' IN def) = 0 OR position('IDR' IN def) = 0 THEN
    RAISE EXCEPTION 'CHECK mata_uang tidak memuat IDR, USD, dan EUR: %', def;
  END IF;
END $$;
