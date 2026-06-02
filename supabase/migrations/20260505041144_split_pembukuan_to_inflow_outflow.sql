
-- Drop tabel lama
DROP TABLE IF EXISTS pembukuan;

-- ── INFLOW ──────────────────────────────────────────────────────────────────
CREATE TABLE inflow (
  id          uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  nominal     numeric     NOT NULL,
  hpp         numeric     NOT NULL DEFAULT 0,
  profit      numeric     GENERATED ALWAYS AS (nominal - hpp) STORED,
  keterangan  text,
  ref_id      uuid,
  tanggal     timestamptz DEFAULT now(),
  created_at  timestamptz DEFAULT now()
);

ALTER TABLE inflow ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON inflow
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ── OUTFLOW ─────────────────────────────────────────────────────────────────
CREATE TABLE outflow (
  id          uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  nominal     numeric     NOT NULL,
  kategori    text,
  keterangan  text,
  ref_id      uuid,
  tanggal     timestamptz DEFAULT now(),
  created_at  timestamptz DEFAULT now()
);

ALTER TABLE outflow ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON outflow
  FOR ALL TO service_role USING (true) WITH CHECK (true);
;
