
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_pricing_model_check;
ALTER TABLE products ADD CONSTRAINT products_pricing_model_check
  CHECK (pricing_model IN ('area', 'pcs', 'letter'));
;
