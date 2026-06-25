-- Extend source_type constraint to include 'opening_balance'
-- Used when accounts are created/updated with saldo_awal > 0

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
    'closing',
    'order_vendor_jasa',
    'opening_balance'
  ));
