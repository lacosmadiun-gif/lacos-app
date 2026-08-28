-- ============================================================
-- SET SALDO AWAL AKUN KAS & BANK PER 1 AGUSTUS 2026
-- Berdasarkan file Excel: 07.CASHFLOW LACOS - JULI 2026.xlsx
-- ============================================================

BEGIN;

-- 1. Update saldo_awal pada tabel accounts
UPDATE accounts SET saldo_awal = 5854280 WHERE nama = 'Bank BCA';
UPDATE accounts SET saldo_awal = 642715  WHERE nama = 'Kas Kecil';

-- 2. Hapus JE opening_balance lama (jika ada)
DELETE FROM journal_lines WHERE journal_entry_id IN (
  SELECT id FROM journal_entries WHERE source_type = 'opening_balance'
);
DELETE FROM journal_entries WHERE source_type = 'opening_balance';

-- 3. Buat Jurnal Saldo Awal per 1 Agustus 2026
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

-- Verifikasi Balance Jurnal Saldo Awal
SELECT
  a.nama,
  a.saldo_awal,
  c.kode AS coa_kode,
  c.nama AS coa_nama
FROM accounts a
JOIN chart_of_accounts c ON c.linked_account_id = a.id;

SELECT
  COALESCE(SUM(debit), 0)  AS total_debit,
  COALESCE(SUM(kredit), 0) AS total_kredit
FROM journal_lines l
JOIN journal_entries e ON e.id = l.journal_entry_id
WHERE e.source_type = 'opening_balance';
