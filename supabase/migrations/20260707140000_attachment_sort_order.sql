-- Tambah sort_order ke order_attachments untuk drag-to-reorder
-- Default 0 = semua existing attachment tidak berubah urutan (tiebreak by created_at)
ALTER TABLE order_attachments
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_order_attachments_sort
  ON order_attachments (order_id, sort_order, created_at);
