-- Phase 1 Finance Scope Fix — Gap #3: Extend journal_entries.source_type for tax
--
-- orders-core-handler.js menulis source_type 'order_ppn' & 'order_pph' saat order
-- done untuk mencatat PPN Keluaran & PPh 23 yang dipungut. Constraint lama hanya
-- mengizinkan sampai 'order_done', sehingga insert tax journal DITOLAK silently
-- (jurnal pajak hilang, neraca kehilangan liabilitas PPN & aset kredit PPh).
--
-- Migration ini:
--   1. Extend CHECK constraint untuk menerima 'order_ppn' & 'order_pph'
--   2. Pastikan COA pajak ada (idempotent — tidak menimpa nama yang sudah dipakai)
--
-- Catatan COA (live DB 2026-06-14): 2-1003 = "Hutang PPN" (liability),
-- 1-1400 = "Kredit Pajak PPh 23" (asset). Keduanya sudah ada di produksi;
-- INSERT di bawah hanya untuk fresh DB yang dibangun dari migrations.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Extend source_type constraint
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
    'order_pph'
  ));

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Ensure tax COA exist (idempotent; skips if kode already present)
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header)
VALUES
  ('2-1003', 'Hutang PPN',          'liability', 'kredit', 213, true, false),
  ('1-1400', 'Kredit Pajak PPh 23', 'asset',     'debit',  140, true, false)
ON CONFLICT (kode) DO NOTHING;

-- Set parent untuk COA pajak yang baru di-insert (hanya yang belum punya parent)
UPDATE chart_of_accounts
   SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '2-1000')
 WHERE kode = '2-1003' AND parent_id IS NULL;

UPDATE chart_of_accounts
   SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '1-1000')
 WHERE kode = '1-1400' AND parent_id IS NULL;
