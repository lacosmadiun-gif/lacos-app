CREATE TABLE IF NOT EXISTS labels (
  id         UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
  text       TEXT        NOT NULL,
  color      TEXT        NOT NULL DEFAULT '#6366f1',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_labels (
  order_id   UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  label_id   UUID NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (order_id, label_id)
);

CREATE INDEX IF NOT EXISTS order_labels_order_id_idx ON order_labels(order_id);
CREATE INDEX IF NOT EXISTS order_labels_label_id_idx ON order_labels(label_id);

ALTER TABLE labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_labels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "no public access" ON labels USING (false);
CREATE POLICY "no public access" ON order_labels USING (false);
