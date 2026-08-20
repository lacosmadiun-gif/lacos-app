-- ═══════════════════════════════════════════════════════════════════════════
-- Jurnal: penomoran atomik + UNIQUE(nomor) + pembulatan rupiah
-- ═══════════════════════════════════════════════════════════════════════════
--
-- MASALAH
-- Nomor JE dihitung di worker dengan `count(*) + 1` atas entry yang sudah ada
-- (journal-helper.js & finance/handler.ts). Dua kelemahan, keduanya sudah
-- terwujud di produksi:
--
--   1. Penghapusan JE (transfer di-replace, opening_balance di-replace, jurnal
--      manual dihapus) menurunkan count → nomor dipakai ulang.
--   2. Dua posting bersamaan (order_done + order_payment lewat ctx.waitUntil)
--      membaca count yang sama → nomor kembar.
--
-- Per 2026-08-14: 7 nomor duplikat dan 7 nomor bolong dari 349 entry.
--
-- SOLUSI
-- Penomoran dipindah ke DB lewat trigger BEFORE INSERT yang mengambil nomor
-- dari tabel counter secara atomik (INSERT .. ON CONFLICT DO UPDATE mengunci
-- baris counter, jadi dua transaksi paralel tidak mungkin dapat nomor sama).
-- Worker tidak lagi mengirim `nomor` sama sekali.
--
-- UNIQUE(nomor) dipasang sebagai jaring pengaman terakhir: kalau suatu saat
-- ada jalur lain yang menulis nomor manual dan bentrok, insert-nya gagal
-- terang-terangan, bukan diam-diam menghasilkan nomor kembar.
--
-- Seluruh isi file ini harus berjalan dalam satu transaksi (supabase db push
-- dan apply_migration sudah membungkusnya) — blok verifikasi di bagian akhir
-- baru berguna kalau kegagalannya bisa membatalkan langkah-langkah sebelumnya.

-- ── 1. Tabel counter ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS journal_nomor_seq (
  ym       text    PRIMARY KEY,          -- 'YYYYMM'
  last_seq integer NOT NULL DEFAULT 0
);

ALTER TABLE journal_nomor_seq ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE journal_nomor_seq IS
  'Counter nomor jurnal per bulan. Hanya disentuh lewat next_journal_nomor(); '
  'jangan di-reset — nomor jurnal tidak boleh dipakai ulang.';

-- ── 2. Pengambil nomor berikutnya ──────────────────────────────────────────
--
-- lpad() MEMOTONG kalau string lebih panjang dari target: lpad('1000',3,'0')
-- menghasilkan '100' — yang akan bentrok dengan seq 100. greatest() menjaga
-- lebar minimal 3 digit tanpa pernah memotong saat tembus 999/bulan.

CREATE OR REPLACE FUNCTION next_journal_nomor(p_tanggal date)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ym  text := to_char(coalesce(p_tanggal, current_date), 'YYYYMM');
  v_seq integer;
BEGIN
  INSERT INTO journal_nomor_seq AS s (ym, last_seq)
  VALUES (v_ym, 1)
  ON CONFLICT (ym) DO UPDATE SET last_seq = s.last_seq + 1
  RETURNING s.last_seq INTO v_seq;

  RETURN 'JE-' || v_ym || '-' || lpad(v_seq::text, greatest(3, length(v_seq::text)), '0');
END;
$$;

-- ── 3. Trigger penomoran ───────────────────────────────────────────────────
--
-- Hanya mengisi kalau nomor dikosongkan. Nomor eksplisit tetap dihormati agar
-- migrasi/backfill bisa menulis nomor tertentu.

CREATE OR REPLACE FUNCTION journal_entries_assign_nomor()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.nomor IS NULL OR btrim(NEW.nomor) = '' THEN
    NEW.nomor := next_journal_nomor(NEW.tanggal);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_journal_entries_assign_nomor ON journal_entries;
CREATE TRIGGER trg_journal_entries_assign_nomor
  BEFORE INSERT ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entries_assign_nomor();

-- ── 4. Renumber entry lama, kronologis per bulan ───────────────────────────
--
-- Bulan diambil dari `tanggal` (sama seperti logika worker lama), urutan dari
-- (tanggal, created_at, id) supaya deterministik. Hasilnya rapat 001..N tanpa
-- duplikat dan tanpa bolong.
--
-- Nomor lama diarsipkan lebih dulu. Menomori ulang catatan keuangan yang sudah
-- diposting harus bisa ditelusuri balik — tabel ini yang menjawab "dulu entry
-- ini nomornya berapa?" kalau ada dokumen/cetakan lama yang menyebut nomor
-- versi sebelumnya.

CREATE TABLE IF NOT EXISTS journal_nomor_arsip_20260815 AS
SELECT id, nomor AS nomor_lama, tanggal, source_type, now() AS diarsipkan_pada
FROM journal_entries;

COMMENT ON TABLE journal_nomor_arsip_20260815 IS
  'Snapshot nomor jurnal sebelum renumber 2026-08-15 (duplikat + bolong akibat '
  'penomoran count+1 di worker). Arsip audit — jangan dihapus.';

WITH ordered AS (
  SELECT
    id,
    to_char(tanggal, 'YYYYMM') AS ym,
    row_number() OVER (
      PARTITION BY to_char(tanggal, 'YYYYMM')
      ORDER BY tanggal, created_at, id
    ) AS seq
  FROM journal_entries
)
UPDATE journal_entries je
SET nomor = 'JE-' || o.ym || '-' || lpad(o.seq::text, greatest(3, length(o.seq::text)), '0')
FROM ordered o
WHERE je.id = o.id;

-- ── 5. Seed counter dari data yang sudah ada ───────────────────────────────

INSERT INTO journal_nomor_seq (ym, last_seq)
SELECT to_char(tanggal, 'YYYYMM'), count(*)::int
FROM journal_entries
GROUP BY 1
ON CONFLICT (ym) DO UPDATE SET last_seq = greatest(journal_nomor_seq.last_seq, EXCLUDED.last_seq);

-- ── 6. Jaring pengaman ─────────────────────────────────────────────────────

ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_nomor_key;
ALTER TABLE journal_entries ADD  CONSTRAINT journal_entries_nomor_key UNIQUE (nomor);

-- ── 7. Pembulatan rupiah ───────────────────────────────────────────────────
--
-- Perhitungan DPP (nilai ÷ 1,12) meninggalkan pecahan seperti
-- 145553.67231638418. Rupiah tidak punya sen, dan angka berkoma ini bocor ke
-- laporan. Dibulatkan ke rupiah utuh; sisa pembulatan (kalau ada) dilempar ke
-- baris terbesar dalam JE yang sama supaya tetap balance.

UPDATE journal_lines
SET debit  = round(debit),
    kredit = round(kredit)
WHERE debit <> round(debit) OR kredit <> round(kredit);

DO $$
DECLARE
  r          record;
  v_line_id  uuid;
  v_is_debit boolean;
BEGIN
  FOR r IN
    SELECT journal_entry_id, sum(debit) - sum(kredit) AS selisih
    FROM journal_lines
    GROUP BY journal_entry_id
    HAVING sum(debit) <> sum(kredit)
  LOOP
    -- Baris dengan nilai terbesar menyerap sisa pembulatan (dampak relatif
    -- paling kecil). Selisih > 0 berarti debit kelebihan → kurangi sisi debit.
    SELECT id, debit > 0 INTO v_line_id, v_is_debit
    FROM journal_lines
    WHERE journal_entry_id = r.journal_entry_id
      AND ((r.selisih > 0 AND debit > 0) OR (r.selisih < 0 AND kredit > 0))
    ORDER BY greatest(debit, kredit) DESC
    LIMIT 1;

    IF v_line_id IS NULL THEN
      RAISE EXCEPTION 'JE % tidak balance (selisih %) dan tidak ada baris untuk menyerapnya',
        r.journal_entry_id, r.selisih;
    END IF;

    IF v_is_debit THEN
      UPDATE journal_lines SET debit  = debit  - r.selisih WHERE id = v_line_id;
    ELSE
      UPDATE journal_lines SET kredit = kredit + r.selisih WHERE id = v_line_id;
    END IF;
  END LOOP;
END $$;

-- ── 8. Verifikasi — gagalkan migrasi kalau ada yang meleset ────────────────

DO $$
DECLARE
  v_unbalanced int;
  v_dup        int;
  v_pecahan    int;
BEGIN
  SELECT count(*) INTO v_unbalanced FROM (
    SELECT journal_entry_id FROM journal_lines
    GROUP BY journal_entry_id HAVING sum(debit) <> sum(kredit)
  ) x;
  SELECT count(*) INTO v_dup FROM (
    SELECT nomor FROM journal_entries GROUP BY nomor HAVING count(*) > 1
  ) y;
  SELECT count(*) INTO v_pecahan FROM journal_lines
  WHERE debit <> round(debit) OR kredit <> round(kredit);

  IF v_unbalanced > 0 THEN
    RAISE EXCEPTION 'Migrasi dibatalkan: % jurnal tidak balance', v_unbalanced;
  END IF;
  IF v_dup > 0 THEN
    RAISE EXCEPTION 'Migrasi dibatalkan: % nomor jurnal masih duplikat', v_dup;
  END IF;
  IF v_pecahan > 0 THEN
    RAISE EXCEPTION 'Migrasi dibatalkan: % baris masih berpecahan', v_pecahan;
  END IF;
END $$;
