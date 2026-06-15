-- Phase 2 Finance — Period Closing
--
-- Membuat tabel closed_periods untuk menandai periode yang sudah ditutup.
-- Periode yang ditutup tidak bisa menerima backdated journal entry baru.
-- Closing entry (Dr Revenue/Expense → Cr Laba Ditahan) dibuat otomatis
-- saat memanggil POST /finance/close-period.
--
-- source_type 'closing' ditambahkan ke constraint agar closing entry bisa
-- tersimpan di journal_entries.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Tabel closed_periods
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE closed_periods (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  period_start DATE        NOT NULL,
  period_end   DATE        NOT NULL,
  closed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_by    UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  je_id        UUID        REFERENCES journal_entries(id) ON DELETE SET NULL,
  CONSTRAINT closed_periods_no_overlap
    EXCLUDE USING gist (daterange(period_start, period_end, '[]') WITH &&)
);

CREATE INDEX ON closed_periods (period_end);

ALTER TABLE closed_periods ENABLE ROW LEVEL SECURITY;

-- Hanya authenticated dapat melihat; anon tidak bisa insert/delete/update
CREATE POLICY "auth_read" ON closed_periods
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "service_all" ON closed_periods
  FOR ALL TO service_role USING (true);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Extend source_type constraint — tambahkan 'closing'
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment',
    'purchase',
    'hutang_payment',
    'transfer',
    'manual',
    'order_done',
    'order_ppn',
    'order_pph',
    'closing'
  ));

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Ensure COA Laba Ditahan (3-3001) exists
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header)
VALUES ('3-3001', 'Laba Ditahan', 'equity', 'kredit', 331, true, false)
ON CONFLICT (kode) DO NOTHING;

-- Set parent ke Ekuitas (3-0000) jika belum ada
UPDATE chart_of_accounts
   SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '3-0000')
 WHERE kode = '3-3001' AND parent_id IS NULL;
