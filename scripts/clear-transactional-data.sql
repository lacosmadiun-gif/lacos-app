-- ============================================================
-- CLEAR TRANSACTIONAL DATA — PRODUCTION
-- Jalankan di Supabase Dashboard > SQL Editor
-- Master data (materials, products, suppliers, customers, users, COA, accounts) TIDAK tersentuh
-- Saldo awal akun (accounts.saldo_awal) DIPERTAHANKAN — jurnal opening_balance di-regenerate di bawah
-- ============================================================

BEGIN;

-- 1. Laporan keuangan (jurnal)
TRUNCATE TABLE journal_lines        RESTART IDENTITY CASCADE;
TRUNCATE TABLE journal_entries      RESTART IDENTITY CASCADE;
TRUNCATE TABLE closed_periods       RESTART IDENTITY CASCADE;

-- 2. Buku kas / cashflow ledger
TRUNCATE TABLE inflow               RESTART IDENTITY CASCADE;
TRUNCATE TABLE outflow              RESTART IDENTITY CASCADE;
TRUNCATE TABLE account_transfers    RESTART IDENTITY CASCADE;
TRUNCATE TABLE pembukuan            RESTART IDENTITY CASCADE;

-- 3. Penjualan (urutan: child dulu sebelum parent)
TRUNCATE TABLE order_material_actuals RESTART IDENTITY CASCADE;
TRUNCATE TABLE order_payments         RESTART IDENTITY CASCADE;
TRUNCATE TABLE order_timeline         RESTART IDENTITY CASCADE;
TRUNCATE TABLE order_attachments      RESTART IDENTITY CASCADE;
TRUNCATE TABLE order_documents        RESTART IDENTITY CASCADE;
TRUNCATE TABLE order_items            RESTART IDENTITY CASCADE;
TRUNCATE TABLE orders                 RESTART IDENTITY CASCADE;
-- (order_stage_deadlines ikut ke-truncate via FK cascade dari orders)

-- 4. Task tim (transaksional, entity_id menunjuk ke order yang sudah dihapus)
TRUNCATE TABLE staff_tasks            RESTART IDENTITY CASCADE;

-- 5. Pengadaan (urutan: child dulu)
TRUNCATE TABLE hutang_payments        RESTART IDENTITY CASCADE;
TRUNCATE TABLE hutang                 RESTART IDENTITY CASCADE;
TRUNCATE TABLE goods_receipt_items    RESTART IDENTITY CASCADE;
TRUNCATE TABLE goods_receipts         RESTART IDENTITY CASCADE;
TRUNCATE TABLE purchase_items         RESTART IDENTITY CASCADE;
TRUNCATE TABLE purchases              RESTART IDENTITY CASCADE;

-- 6. Stok — hapus riwayat, reset qty ke 0
TRUNCATE TABLE stok_mutasi            RESTART IDENTITY CASCADE;
UPDATE materials SET stok_qty = 0, updated_at = NOW();

-- 7. Regenerate jurnal SALDO AWAL akun (saldo_awal dipertahankan)
--    Tanpa ini, Neraca/Trial Balance kehilangan saldo awal kas/bank.
--    Replikasi logika worker: Dr COA akun / Cr 3-3001 (Ekuitas pembuka).
WITH new_je AS (
  INSERT INTO journal_entries (nomor, tanggal, memo, source_type, source_id)
  SELECT
    'JE-' || to_char(now(), 'YYYYMM') || '-' ||
      lpad((row_number() OVER (ORDER BY a.created_at))::text, 3, '0'),
    CURRENT_DATE,
    'Saldo Awal — ' || a.nama,
    'opening_balance',
    a.id
  FROM accounts a
  WHERE COALESCE(a.saldo_awal, 0) > 0
    AND EXISTS (SELECT 1 FROM chart_of_accounts c WHERE c.linked_account_id = a.id)
  RETURNING id, source_id
)
INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
SELECT je.id, c.id, a.saldo_awal, 0, 'Saldo awal akun'
FROM new_je je
JOIN accounts a           ON a.id = je.source_id
JOIN chart_of_accounts c  ON c.linked_account_id = a.id
UNION ALL
SELECT je.id, eq.id, 0, a.saldo_awal, 'Ekuitas pembuka'
FROM new_je je
JOIN accounts a           ON a.id = je.source_id
JOIN chart_of_accounts eq ON eq.kode = '3-3001';

COMMIT;

-- Verifikasi
SELECT
  (SELECT COUNT(*) FROM orders)              AS orders,
  (SELECT COUNT(*) FROM order_items)         AS order_items,
  (SELECT COUNT(*) FROM order_payments)      AS order_payments,
  (SELECT COUNT(*) FROM staff_tasks)         AS staff_tasks,
  (SELECT COUNT(*) FROM purchases)           AS purchases,
  (SELECT COUNT(*) FROM hutang)              AS hutang,
  (SELECT COUNT(*) FROM stok_mutasi)         AS stok_mutasi,
  (SELECT COUNT(*) FROM inflow)              AS inflow,
  (SELECT COUNT(*) FROM outflow)             AS outflow,
  (SELECT COUNT(*) FROM account_transfers)   AS account_transfers,
  (SELECT COUNT(*) FROM pembukuan)           AS pembukuan,
  (SELECT COUNT(*) FROM journal_entries)     AS journal_entries,   -- = jumlah akun ber-saldo_awal
  (SELECT COUNT(*) FROM closed_periods)      AS closed_periods,
  (SELECT COUNT(*) FROM materials WHERE stok_qty != 0) AS materials_with_stok;

-- Cek balance jurnal saldo awal (debit harus = kredit)
SELECT
  COALESCE(SUM(debit), 0)  AS total_debit,
  COALESCE(SUM(kredit), 0) AS total_kredit
FROM journal_lines;
