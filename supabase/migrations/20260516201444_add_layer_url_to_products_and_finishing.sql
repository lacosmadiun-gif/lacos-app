
ALTER TABLE products ADD COLUMN IF NOT EXISTS layer_url TEXT;
ALTER TABLE finishing_options ADD COLUMN IF NOT EXISTS layer_url TEXT;
;
