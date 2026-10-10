-- Refund pembayaran order (tombol "Refund ke pelanggan" di panel pembayaran order).
--
-- Refund disimpan sebagai baris order_payments bertipe 'refund' dengan nominal
-- NEGATIF. Semua yang menjumlah nominal — total dibayar, sisa tagihan, CRM,
-- P&L per order, pengakuan pendapatan saat order selesai — otomatis bersih.
-- Jurnalnya (Dr Uang Muka 2-1001 / Cr kas-bank) dibentuk Worker di
-- worker/modules/order-payment-handler.js, bukan di sini.
--
-- 1. CHECK tipe diperluas dengan 'refund'.
-- 2. Tanda nominal dikunci: refund selalu < 0, tipe lain tidak pernah < 0.
--
-- Backward-compatible dengan worker yang sedang online: kode lama tidak pernah
-- menulis 'refund' dan menolak nominal <= 0 untuk dp/pelunasan/lunas.
--
-- Mengganti CHECK butuh menghapus constraint lama dulu, dan alat migrasi Supabase
-- menggantung pada perintah itu — file ini dijalankan pemilik di SQL Editor
-- (BEGIN … COMMIT + catatan ke supabase_migrations.schema_migrations).

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.order_payments DROP CONSTRAINT IF EXISTS order_payments_tipe_check;
ALTER TABLE public.order_payments ADD CONSTRAINT order_payments_tipe_check
  CHECK (tipe IN ('dp', 'pelunasan', 'lunas', 'refund'));

ALTER TABLE public.order_payments DROP CONSTRAINT IF EXISTS order_payments_nominal_tanda_check;
ALTER TABLE public.order_payments ADD CONSTRAINT order_payments_nominal_tanda_check
  CHECK ((tipe = 'refund') = (nominal < 0));

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE def_tipe text; def_tanda text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def_tipe FROM pg_constraint
   WHERE conrelid = 'public.order_payments'::regclass AND conname = 'order_payments_tipe_check';
  SELECT pg_get_constraintdef(oid) INTO def_tanda FROM pg_constraint
   WHERE conrelid = 'public.order_payments'::regclass AND conname = 'order_payments_nominal_tanda_check';
  IF def_tipe IS NULL OR def_tipe NOT LIKE '%refund%' THEN
    RAISE EXCEPTION 'order_payments_tipe_check belum memuat refund: %', def_tipe;
  END IF;
  IF def_tanda IS NULL THEN
    RAISE EXCEPTION 'order_payments_nominal_tanda_check tidak terbentuk';
  END IF;
END $$;
