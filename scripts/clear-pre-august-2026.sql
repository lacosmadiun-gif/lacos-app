-- ============================================================
-- CLEANSING DATA TRANSAKSI PRE-AGUSTUS 2026 (SEBELUM 1 AGUSTUS 2026)
-- Jalankan di Supabase Dashboard > SQL Editor SETELAH backup selesai
-- Master data (materials, products, suppliers, customers, users, COA, accounts) TIDAK tersentuh
-- Saldo awal akun (accounts.saldo_awal) per 1 Agustus 2026 DIPERTAHANKAN & REGENERATED
-- ============================================================

BEGIN;

-- 1. Hapus Jurnal Sebelum 1 Agustus 2026
DELETE FROM journal_lines WHERE journal_entry_id IN (
  SELECT id FROM journal_entries WHERE tanggal < '2026-08-01' OR source_type = 'opening_balance'
);
DELETE FROM journal_entries WHERE tanggal < '2026-08-01' OR source_type = 'opening_balance';

-- 2. Hapus Buku Kas / Cashflow Ledger Sebelum 1 Agustus 2026
DELETE FROM inflow WHERE tanggal < '2026-08-01' OR created_at < '2026-08-01';
DELETE FROM outflow WHERE tanggal < '2026-08-01' OR created_at < '2026-08-01';
DELETE FROM account_transfers WHERE tanggal < '2026-08-01' OR created_at < '2026-08-01';

-- 3. Hapus Order & Pembayaran Sebelum 1 Agustus 2026
DELETE FROM order_material_actuals WHERE created_at < '2026-08-01';
DELETE FROM order_payments WHERE tanggal < '2026-08-01' OR created_at < '2026-08-01';
DELETE FROM order_attachments WHERE created_at < '2026-08-01';
DELETE FROM order_documents WHERE created_at < '2026-08-01';

-- Hapus order_items dan orders yang dibuat sebelum 1 Agustus 2026
DELETE FROM order_items WHERE order_id IN (
  SELECT id FROM orders WHERE created_at < '2026-08-01'
);
DELETE FROM orders WHERE created_at < '2026-08-01';

-- 4. Pengadaan (Purchases & Hutang) Sebelum 1 Agustus 2026
DELETE FROM hutang_payments WHERE paid_date < '2026-08-01' OR created_at < '2026-08-01';
DELETE FROM hutang WHERE created_at < '2026-08-01';
DELETE FROM goods_receipt_items WHERE created_at < '2026-08-01';
DELETE FROM goods_receipts WHERE created_at < '2026-08-01';
DELETE FROM purchase_items WHERE purchase_id IN (
  SELECT id FROM purchases WHERE created_at < '2026-08-01'
);
DELETE FROM purchases WHERE created_at < '2026-08-01';

-- 5. Mutasi Stok Sebelum 1 Agustus 2026
DELETE FROM stok_mutasi WHERE created_at < '2026-08-01';

-- 6. Regenerate Jurnal SALDO AWAL (opening_balance) per 1 Agustus 2026
--    Menggunakan saldo_awal dari tabel accounts
WITH new_je AS (
  INSERT INTO journal_entries (nomor, tanggal, memo, source_type, source_id)
  SELECT
    'JE-202608-' || lpad((row_number() OVER (ORDER BY a.created_at))::text, 3, '0'),
    '2026-08-01'::date,
    'Saldo Awal 1 Agustus 2026 — ' || a.nama,
    'opening_balance',
    a.id
  FROM accounts a
  WHERE COALESCE(a.saldo_awal, 0) > 0
    AND EXISTS (SELECT 1 FROM chart_of_accounts c WHERE c.linked_account_id = a.id)
  RETURNING id, source_id
)
INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
SELECT je.id, c.id, a.saldo_awal, 0, 'Saldo awal akun 1 Agustus 2026'
FROM new_je je
JOIN accounts a           ON a.id = je.source_id
JOIN chart_of_accounts c  ON c.linked_account_id = a.id
UNION ALL
SELECT je.id, eq.id, 0, a.saldo_awal, 'Ekuitas pembuka 1 Agustus 2026'
FROM new_je je
JOIN accounts a           ON a.id = je.source_id
JOIN chart_of_accounts eq ON eq.kode = '3-3001';

COMMIT;

-- ── VERIFIKASI SETELAH CLEANSING ──────────────────────────────
SELECT
  (SELECT COUNT(*) FROM orders WHERE created_at < '2026-08-01')          AS orders_juli_sisa,
  (SELECT COUNT(*) FROM orders WHERE created_at >= '2026-08-01')         AS orders_agustus,
  (SELECT COUNT(*) FROM order_payments WHERE created_at < '2026-08-01')  AS payments_juli_sisa,
  (SELECT COUNT(*) FROM order_payments WHERE created_at >= '2026-08-01') AS payments_agustus,
  (SELECT COUNT(*) FROM journal_entries WHERE source_type = 'opening_balance') AS journal_opening_balance;

-- Cek Balance Jurnal Saldo Awal (Debit Harus Sama Dengan Kredit)
SELECT
  COALESCE(SUM(debit), 0)  AS total_debit,
  COALESCE(SUM(kredit), 0) AS total_kredit
FROM journal_lines l
JOIN journal_entries e ON e.id = l.journal_entry_id
WHERE e.source_type = 'opening_balance';
