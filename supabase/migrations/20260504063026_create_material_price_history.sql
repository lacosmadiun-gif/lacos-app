
CREATE TABLE IF NOT EXISTS material_price_history (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id  uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  harga_lama   numeric,
  harga_baru   numeric NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mph_material_id ON material_price_history(material_id);
CREATE INDEX IF NOT EXISTS idx_mph_created_at  ON material_price_history(created_at DESC);

ALTER TABLE material_price_history ENABLE ROW LEVEL SECURITY;

-- Worker pakai service_role key → bypass RLS, jadi tidak perlu policy tambahan
;
