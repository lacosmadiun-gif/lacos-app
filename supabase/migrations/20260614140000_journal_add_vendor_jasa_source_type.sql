-- Migration: extend journal_entries.source_type to allow 'order_vendor_jasa'
-- and ensure COA 5-2004 (Biaya Jasa Vendor) exists.
--
-- This is needed for the mixed jasa model: when an order-done has vendor-borongan
-- service items, the worker posts Dr 5-2004 / Cr 2-1002 with source_type='order_vendor_jasa'.
-- Without this migration that insert would be rejected by the CHECK constraint.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Extend source_type CHECK constraint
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
    'closing',
    'order_vendor_jasa'
  ));

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Ensure COA 5-2004 Biaya Jasa Vendor exists (idempotent)
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header)
VALUES ('5-2004', 'Biaya Jasa Vendor', 'expense', 'debit', 524, false, false)
ON CONFLICT (kode) DO NOTHING;

-- Attach to parent COA 5-2000 (Beban Operasional / Beban Jasa) if it exists
UPDATE chart_of_accounts
   SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-2000')
 WHERE kode = '5-2004'
   AND parent_id IS NULL
   AND EXISTS (SELECT 1 FROM chart_of_accounts WHERE kode = '5-2000');
