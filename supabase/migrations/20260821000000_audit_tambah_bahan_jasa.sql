-- ═══════════════════════════════════════════════════════════════════════════
-- Audit produksi: dukung penambahan bahan & jasa di luar komposisi awal
-- ═══════════════════════════════════════════════════════════════════════════
--
-- MASALAH
-- Audit hanya bisa mengoreksi qty material yang SUDAH ada di komposisi order
-- (item order + BOM produk). Padahal biaya bisa bertambah dari hal yang tidak
-- pernah masuk resep: bahan pengganti karena rusak saat produksi, atau jasa
-- tambahan seperti cutting ulang. Pendapatan sudah terkunci (barang sudah
-- terjual & dibayar), jadi kenaikan biaya ini harus menekan margin — bukan
-- ditagihkan ke customer.
--
-- JASA: VENDOR vs IN-HOUSE TIDAK SAMA
-- - vendor   → Dr 5-2004 Biaya Jasa Vendor / Cr 2-1002 Hutang Usaha
-- - in-house → TIDAK dijurnal sama sekali; biayanya sudah ada di payroll
--              bulanan (5-2001). Menjurnalnya berarti menghitung dua kali.
-- Sejalan dengan bucket B & C di orders-core-handler.js saat order selesai.

ALTER TABLE order_material_actuals
  ADD COLUMN IF NOT EXISTS tipe text NOT NULL DEFAULT 'material',
  ADD COLUMN IF NOT EXISTS service_type text,
  ADD COLUMN IF NOT EXISTS keterangan text,
  -- Baris tambahan tidak berasal dari komposisi awal; ditandai supaya laporan
  -- bisa memisahkan "meleset dari estimasi" vs "memang biaya baru".
  ADD COLUMN IF NOT EXISTS is_tambahan boolean NOT NULL DEFAULT false;

ALTER TABLE order_material_actuals
  DROP CONSTRAINT IF EXISTS order_material_actuals_tipe_check;
ALTER TABLE order_material_actuals
  ADD CONSTRAINT order_material_actuals_tipe_check
  CHECK (tipe IN ('material', 'jasa'));

ALTER TABLE order_material_actuals
  DROP CONSTRAINT IF EXISTS order_material_actuals_service_type_check;
ALTER TABLE order_material_actuals
  ADD CONSTRAINT order_material_actuals_service_type_check
  CHECK (service_type IS NULL OR service_type IN ('vendor', 'in-house'));

-- Jasa wajib punya service_type (menentukan dijurnal atau tidak); material
-- tidak boleh punya. Tanpa ini, jasa bisa masuk tanpa arah perlakuan yang
-- jelas dan diam-diam tidak terjurnal.
ALTER TABLE order_material_actuals
  DROP CONSTRAINT IF EXISTS order_material_actuals_jasa_service_type_check;
ALTER TABLE order_material_actuals
  ADD CONSTRAINT order_material_actuals_jasa_service_type_check
  CHECK (
    (tipe = 'jasa'     AND service_type IS NOT NULL) OR
    (tipe = 'material' AND service_type IS NULL)
  );

COMMENT ON COLUMN order_material_actuals.tipe IS
  'material = bahan fisik (gerakkan stok + 1-1300); jasa = tenaga/vendor (tanpa stok)';
COMMENT ON COLUMN order_material_actuals.service_type IS
  'vendor = Dr 5-2004 / Cr 2-1002; in-house = TIDAK dijurnal (sudah di payroll 5-2001)';
COMMENT ON COLUMN order_material_actuals.is_tambahan IS
  'true = baris ditambahkan saat audit, bukan dari komposisi order/BOM awal';

DO $blk$
DECLARE v_bad int;
BEGIN
  SELECT count(*) INTO v_bad FROM order_material_actuals
  WHERE tipe NOT IN ('material', 'jasa');
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'Migrasi dibatalkan: % baris punya tipe tidak valid', v_bad;
  END IF;
END $blk$;
