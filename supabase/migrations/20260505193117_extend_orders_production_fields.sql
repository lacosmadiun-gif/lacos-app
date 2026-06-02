
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS order_type TEXT DEFAULT 'needs_design'
    CHECK (order_type IN ('needs_design','file_check')),
  ADD COLUMN IF NOT EXISTS revision_count INT DEFAULT 0;
;
