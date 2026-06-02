
CREATE TABLE portfolio (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul       TEXT NOT NULL,
  deskripsi   TEXT,
  foto_url    TEXT,
  kategori    TEXT,
  urutan      INT DEFAULT 0,
  published   BOOLEAN DEFAULT false,
  created_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE portfolio ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_all" ON portfolio
  FOR ALL TO service_role USING (true) WITH CHECK (true);
;
