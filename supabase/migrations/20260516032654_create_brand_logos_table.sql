
CREATE TABLE brand_logos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL,
  r2_key text NOT NULL,
  nama text,
  portfolio_slug text,
  urutan integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE brand_logos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth_all" ON brand_logos FOR ALL TO authenticated USING (true) WITH CHECK (true);
;
