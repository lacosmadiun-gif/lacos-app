-- Aset tetap — jurnal penyusutan (lanjutan 20261029062940_cicilan_aset_tetap.sql).
--
-- CHECK source_type diperluas dengan 'penyusutan': jurnal Dr beban penyusutan / Cr akumulasi
-- yang dibuat fungsi fixed_asset_depreciate_due tiap akhir bulan. Daftar lain disalin persis
-- dari 20261010143100_closing_harian_selisih_kas.sql (dicek sama dengan produksi 29 Okt 2026).
--
-- Jurnal bertipe ini otomatis tidak bisa dihapus dari menu Jurnal / Mutasi Kas (keduanya hanya
-- menghapus source_type 'manual').
--
-- Backward-compatible: hanya menambah nilai yang boleh. WAJIB jalan sebelum aset tetap pertama
-- dicatat — tanpa ini fungsi penyusutan gagal membuat jurnal.
--
-- Mengganti CHECK butuh menghapus constraint lama dulu, dan alat migrasi Supabase menggantung
-- pada perintah itu — file ini dijalankan pemilik di SQL Editor (BEGIN … COMMIT + catatan ke
-- supabase_migrations.schema_migrations).

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment', 'purchase', 'hutang_payment', 'transfer', 'manual',
    'order_done', 'order_ppn', 'order_pph', 'closing', 'order_vendor_jasa',
    'opening_balance', 'payroll', 'employee_loan', 'subscription',
    'order_material_audit', 'stock_count', 'selisih_kas', 'penyusutan'
  ));

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE
  def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname = 'journal_entries_source_type_check';
  IF def IS NULL OR position('penyusutan' IN def) = 0 OR position('selisih_kas' IN def) = 0
     OR position('stock_count' IN def) = 0 OR position('subscription' IN def) = 0 THEN
    RAISE EXCEPTION 'CHECK source_type tidak memuat daftar lengkap + penyusutan: %', def;
  END IF;
END $$;
