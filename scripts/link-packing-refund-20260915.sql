-- Data repair approved by user: link the existing refund; never post new cash lines.
-- Original order items/payments remain unchanged as the original sales history.
BEGIN;
DO $$
DECLARE
  refund_id uuid := '3f3c2338-8f3c-451e-8782-3807922ca187';
  order_id uuid := '791df3f6-59c0-4afa-ab83-517050aaba8a';
BEGIN
  PERFORM 1 FROM journal_entries WHERE id = refund_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM orders WHERE id = order_id AND nomor_order = 'INV-20260910-002' AND status = 'done') THEN
    RAISE EXCEPTION 'Target order mismatch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE id = refund_id AND nomor = 'JE-202609-251'
    AND source_type = 'manual' AND (source_id IS NULL OR source_id = order_id)
    AND tanggal = '2026-09-15') THEN
    RAISE EXCEPTION 'Refund header mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM closed_periods WHERE period_start <= '2026-09-15' AND period_end >= '2026-09-15') THEN
    RAISE EXCEPTION 'Refund period is closed';
  END IF;
  IF (SELECT count(*) FROM journal_lines WHERE journal_entry_id = refund_id) <> 2
    OR NOT EXISTS (SELECT 1 FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id
      WHERE l.journal_entry_id = refund_id AND c.kode = '4-1005' AND l.debit = 50000 AND l.kredit = 0)
    OR NOT EXISTS (SELECT 1 FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id
      WHERE l.journal_entry_id = refund_id AND c.kode = '1-1101' AND l.debit = 0 AND l.kredit = 50000) THEN
    RAISE EXCEPTION 'Refund journal lines mismatch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM journal_entries e JOIN journal_lines l ON l.journal_entry_id = e.id
    JOIN chart_of_accounts c ON c.id = l.coa_id WHERE e.source_type = 'order_done'
    AND e.source_id = order_id AND c.kode = '4-1005' AND l.kredit = 50000) THEN
    RAISE EXCEPTION 'Original service revenue not found';
  END IF;
  UPDATE journal_entries SET source_id = order_id,
    memo = 'Refund jasa packing & pengiriman — INV-20260910-002 (Kas Kecil)'
    WHERE id = refund_id;
END $$;
COMMIT;

SELECT e.nomor, e.tanggal, e.memo, e.source_id, c.kode, l.debit, l.kredit
FROM journal_entries e JOIN journal_lines l ON l.journal_entry_id = e.id
JOIN chart_of_accounts c ON c.id = l.coa_id
WHERE e.id = '3f3c2338-8f3c-451e-8782-3807922ca187';
