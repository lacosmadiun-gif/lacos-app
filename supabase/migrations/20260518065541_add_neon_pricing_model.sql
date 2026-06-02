
ALTER TABLE products DROP CONSTRAINT products_pricing_model_check;
ALTER TABLE products ADD CONSTRAINT products_pricing_model_check CHECK (pricing_model = ANY (ARRAY['area'::text, 'pcs'::text, 'letter'::text, 'neon'::text]));
;
