-- Closing Harian — jurnal selisih kas (lanjutan 20261010143052_closing_harian.sql).
--
-- CHECK source_type diperluas dengan 'selisih_kas': jurnal yang dibentuk Worker saat
-- closing harian menemukan uang kas fisik ≠ saldo kas aplikasi. Daftar lain disalin
-- persis dari 20261008160000_hpp_periodik_expand.sql (dicek sama dengan produksi
-- 10 Okt 2026).
--
-- Jurnal bertipe ini otomatis tidak bisa dihapus dari menu Jurnal / Mutasi Kas
-- (keduanya hanya menghapus source_type 'manual'); koreksi lewat closing ulang.
--
-- Backward-compatible dengan worker yang sedang online: hanya menambah nilai yang
-- boleh. WAJIB jalan sebelum Worker Closing Harian online — tanpa ini jurnal selisih
-- ditolak dan closing yang berselisih gagal disimpan.
--
-- Mengganti CHECK butuh menghapus constraint lama dulu, dan alat migrasi Supabase
-- menggantung pada perintah itu — file ini dijalankan pemilik di SQL Editor
-- (BEGIN … COMMIT + catatan ke supabase_migrations.schema_migrations).

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment', 'purchase', 'hutang_payment', 'transfer', 'manual',
    'order_done', 'order_ppn', 'order_pph', 'closing', 'order_vendor_jasa',
    'opening_balance', 'payroll', 'employee_loan', 'subscription',
    'order_material_audit', 'stock_count', 'selisih_kas'
  ));

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE
  def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname = 'journal_entries_source_type_check';
  IF def IS NULL OR position('selisih_kas' IN def) = 0 OR position('stock_count' IN def) = 0 OR position('subscription' IN def) = 0 THEN
    RAISE EXCEPTION 'CHECK source_type tidak memuat daftar lengkap + selisih_kas: %', def;
  END IF;
END $$;
