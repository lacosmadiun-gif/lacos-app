
CREATE TABLE IF NOT EXISTS account_transfers (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  from_account_id UUID        REFERENCES accounts(id) ON DELETE SET NULL,
  to_account_id   UUID        REFERENCES accounts(id) ON DELETE SET NULL,
  nominal         NUMERIC     NOT NULL,
  tanggal         DATE        NOT NULL DEFAULT CURRENT_DATE,
  keterangan      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE account_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth_only" ON account_transfers USING (auth.role() = 'authenticated');
;
