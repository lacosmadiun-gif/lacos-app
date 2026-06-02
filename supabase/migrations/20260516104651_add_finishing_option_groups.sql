
ALTER TABLE finishing_options
  ADD COLUMN IF NOT EXISTS group_name    TEXT             DEFAULT 'Finishing',
  ADD COLUMN IF NOT EXISTS group_order   INT              DEFAULT 0,
  ADD COLUMN IF NOT EXISTS display_type  TEXT             DEFAULT 'cards',
  ADD COLUMN IF NOT EXISTS color_hex     TEXT,
  ADD COLUMN IF NOT EXISTS icon          TEXT,
  ADD COLUMN IF NOT EXISTS price_flat    NUMERIC(12,2)    DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_none_option BOOLEAN         DEFAULT false;

COMMENT ON COLUMN finishing_options.group_name     IS 'Nama group opsi (misal Trim Cap, Mounting, Backing Board)';
COMMENT ON COLUMN finishing_options.display_type   IS 'cards | swatches | radio';
COMMENT ON COLUMN finishing_options.price_flat     IS 'Harga flat tambahan (bukan per m²), misal Raceway +150000';
COMMENT ON COLUMN finishing_options.is_none_option IS 'True = opsi "tanpa finishing" di group ini (harga 0, default terpilih)';
;
