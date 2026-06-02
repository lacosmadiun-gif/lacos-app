
CREATE TABLE IF NOT EXISTS accounts (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  nama       TEXT        NOT NULL,
  tipe       TEXT        NOT NULL DEFAULT 'kas',
  saldo_awal NUMERIC     NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth_only" ON accounts USING (auth.role() = 'authenticated');
;
