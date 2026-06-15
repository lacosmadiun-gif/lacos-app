-- Journal Entries (header) + Journal Lines (debit/kredit rows)

CREATE TABLE journal_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor       text,
  tanggal     date NOT NULL DEFAULT CURRENT_DATE,
  memo        text,
  source_type text CHECK (source_type IN ('order_payment','purchase','hutang_payment','transfer','manual')),
  source_id   uuid,
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE journal_lines (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  coa_id           uuid NOT NULL REFERENCES chart_of_accounts(id),
  debit            numeric NOT NULL DEFAULT 0 CHECK (debit >= 0),
  kredit           numeric NOT NULL DEFAULT 0 CHECK (kredit >= 0),
  keterangan       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_debit_xor_kredit CHECK (
    (debit > 0 AND kredit = 0) OR
    (debit = 0 AND kredit > 0) OR
    (debit = 0 AND kredit = 0)
  )
);

-- Indexes
CREATE INDEX ON journal_entries (tanggal);
CREATE INDEX ON journal_entries (source_type, source_id);
CREATE INDEX ON journal_entries (created_at);
CREATE INDEX ON journal_lines (journal_entry_id);
CREATE INDEX ON journal_lines (coa_id);

-- RLS
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth_only" ON journal_entries FOR ALL TO authenticated USING (true);
CREATE POLICY "service_all" ON journal_entries FOR ALL TO service_role USING (true);
CREATE POLICY "auth_only" ON journal_lines FOR ALL TO authenticated USING (true);
CREATE POLICY "service_all" ON journal_lines FOR ALL TO service_role USING (true);
