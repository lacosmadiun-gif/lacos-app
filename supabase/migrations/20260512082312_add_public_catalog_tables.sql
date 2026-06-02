
-- 1. public_enabled flag on products
ALTER TABLE products ADD COLUMN public_enabled BOOLEAN DEFAULT false;

-- 2. finishing_options table
CREATE TABLE finishing_options (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama         TEXT NOT NULL,
  harga_per_m2 NUMERIC DEFAULT 0,
  active       BOOLEAN DEFAULT true,
  urutan       INT DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT now()
);

-- 3. product_variants table
CREATE TABLE product_variants (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  nama         TEXT NOT NULL,
  harga_per_m2 NUMERIC NOT NULL DEFAULT 0,
  active       BOOLEAN DEFAULT true,
  urutan       INT DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT now()
);
;
