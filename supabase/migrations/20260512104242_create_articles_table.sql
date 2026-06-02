
CREATE TABLE articles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul        TEXT NOT NULL,
  slug         TEXT UNIQUE NOT NULL,
  ringkasan    TEXT,
  konten       TEXT,
  foto_cover   TEXT,
  kategori     TEXT,
  published    BOOLEAN DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE articles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_all" ON articles
  FOR ALL TO service_role USING (true) WITH CHECK (true);
;
