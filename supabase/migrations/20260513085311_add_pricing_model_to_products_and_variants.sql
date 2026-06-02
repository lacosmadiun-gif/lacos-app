
-- products: tambah pricing_model
ALTER TABLE products ADD COLUMN IF NOT EXISTS pricing_model TEXT NOT NULL DEFAULT 'area' CHECK (pricing_model IN ('area', 'pcs'));

-- product_variants: tambah harga_per_pcs dan min_order
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS harga_per_pcs NUMERIC DEFAULT 0;
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS min_order INT DEFAULT 1;
;
