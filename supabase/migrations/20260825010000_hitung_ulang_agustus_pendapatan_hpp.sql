-- Hitung ulang Agustus 2026 — pendapatan per kategori + jasa keluar dari HPP
--
-- Agustus memuat tiga generasi aturan: 1-10 Agt terbagi retail/project, 11-25 Agt
-- semuanya retail, dan sejak worker baru online (25 Agt) per bucket + kategori.
-- Migrasi ini menyeragamkannya ke aturan terbaru.
--
-- PRINSIP 1 — header jurnal TIDAK dihapus. Nomor dan tanggalnya dipertahankan,
-- hanya baris pendapatannya yang diganti. Kalau jurnalnya dibangun ulang dari nol
-- lewat worker, `todayDone` memakai tanggal hari ini dan seluruh jurnal Agustus
-- akan tertanggal 25 Agustus.
--
-- PRINSIP 2 — total yang didistribusikan diambil dari nilai yang SUDAH ADA di
-- jurnal, bukan dihitung ulang dari order_items. Total pendapatan karena itu
-- dijamin tidak berubah sepeser pun; yang berubah hanya sebarannya antar akun.
--
-- PRINSIP 3 — seluruh perubahan ada di SATU blok DO. Satu statement berarti
-- atomik terlepas dari apakah runner migrasinya membuka transaksi sendiri:
-- kalau blok verifikasi di ujung RAISE EXCEPTION, tidak ada yang tersisa
-- setengah jadi. Tabel arsip sengaja di luar blok — kalau isinya batal
-- terpakai, snapshot yang tertinggal tidak merugikan.
--
-- Juli sudah ditutup (closed_periods, 31 Juli); Agustus masih terbuka, jadi tidak
-- ada periode terkunci yang tersentuh.
--
-- Jurnal `manual` (50 entri, termasuk yang menyentuh 4-1001 dan 5-1001) sengaja
-- TIDAK disentuh — itu keputusan manusia, bukan turunan order.

-- ── 1. Arsip: sekaligus jadi catatan jurnal mana yang tersentuh ──────────────
CREATE TABLE IF NOT EXISTS journal_recalc_arsip_20260825 AS
SELECT l.id AS line_id, l.journal_entry_id, l.coa_id, l.debit, l.kredit,
       l.keterangan, l.kategori,
       e.nomor, e.tanggal, e.memo, e.source_type, e.source_id,
       c.kode AS coa_kode, now() AS diarsipkan_pada
FROM journal_lines l
JOIN journal_entries e   ON e.id = l.journal_entry_id
JOIN chart_of_accounts c ON c.id = l.coa_id
WHERE e.tanggal >= '2026-08-01' AND e.tanggal < '2026-09-01'
  AND (
        (e.source_type = 'order_done' AND (e.memo LIKE 'Pengakuan Pendapatan%'
                                        OR e.memo LIKE 'HPP Penjualan%'))
     OR e.source_type IN ('order_ppn', 'order_pph')
  );

-- ── 2. Seluruh perubahan + verifikasi dalam satu statement ───────────────────
DO $$
DECLARE
  rev_arsip    numeric;
  rev_sekarang numeric;
  hpp_sekarang numeric;
  sisa_lama    int;
  tak_balance  int;
  yatim        int;
BEGIN
  -- ── 2a. Sebar ulang baris pendapatan ──────────────────────────────────────
  -- Sisa pembulatan dilempar ke baris berbobot terbesar, meniru
  -- roundLinesToRupiah() di journal-helper.js supaya hasilnya identik dengan
  -- yang akan dihasilkan worker untuk order berikutnya.
  WITH target AS (
    SELECT journal_entry_id AS je_id,
           (array_agg(source_id))[1] AS order_id,
           sum(debit)       AS old_debit,
           sum(kredit)      AS old_kredit
    FROM journal_recalc_arsip_20260825
    WHERE coa_kode IN ('4-1001', '4-1002')
    GROUP BY 1
  ),
  item AS (
    SELECT oi.order_id,
           oi.qty * oi.harga_satuan AS bruto,
           CASE
             WHEN oi.tipe = 'material' AND (
                  lower(coalesce(m.jenis, '')) = 'jasa'
               OR lower(trim(replace(coalesce(m.unit, ''),    chr(194), ''))) IN ('jasa','job','ls','mnt')
               OR lower(trim(replace(coalesce(oi.satuan, ''), chr(194), ''))) IN ('jasa','job','ls','mnt')
             ) THEN '4-1005'
             WHEN oi.tipe = 'material' THEN '4-1004'
             ELSE '4-1003'
           END AS coa_kode,
           CASE WHEN oi.tipe = 'material' THEN NULL
                ELSE coalesce(p.kategori, 'Belum Dikategorikan') END AS kategori
    FROM order_items oi
    LEFT JOIN materials m ON m.id = coalesce(oi.ref_id, oi.material_id)
    LEFT JOIN products  p ON p.id = oi.ref_id
    WHERE oi.qty * oi.harga_satuan > 0
  ),
  sub AS (SELECT order_id, sum(bruto) AS s FROM item GROUP BY 1),
  kasar AS (
    SELECT t.je_id, i.coa_kode, i.kategori,
           round(sum(t.old_debit  * i.bruto / s.s)) AS debit,
           round(sum(t.old_kredit * i.bruto / s.s)) AS kredit,
           sum(i.bruto) AS bobot
    FROM target t
    JOIN item i ON i.order_id = t.order_id
    JOIN sub  s ON s.order_id = t.order_id
    GROUP BY 1, 2, 3
  ),
  alok AS (
    SELECT k.je_id, k.coa_kode, k.kategori,
           k.debit  + CASE WHEN rn = 1 THEN t.old_debit
                                            - sum(k.debit)  OVER (PARTITION BY k.je_id)
                           ELSE 0 END AS debit,
           k.kredit + CASE WHEN rn = 1 THEN t.old_kredit
                                            - sum(k.kredit) OVER (PARTITION BY k.je_id)
                           ELSE 0 END AS kredit
    FROM (
      SELECT k2.*,
             row_number() OVER (PARTITION BY k2.je_id ORDER BY k2.bobot DESC, k2.coa_kode) AS rn
      FROM kasar k2
    ) k
    JOIN target t ON t.je_id = k.je_id
  ),
  hapus AS (
    DELETE FROM journal_lines l
    USING chart_of_accounts c
    WHERE c.id = l.coa_id
      AND c.kode IN ('4-1001', '4-1002')
      AND l.journal_entry_id IN (SELECT je_id FROM target)
    RETURNING l.id
  )
  INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan, kategori)
  SELECT a.je_id, c.id, a.debit, a.kredit, a.kategori, a.kategori
  FROM alok a
  JOIN chart_of_accounts c ON c.kode = a.coa_kode
  -- CTE `hapus` tidak dirujuk di sini dan memang tidak perlu: Postgres menjamin
  -- statement pengubah data di dalam WITH selalu dieksekusi sampai tuntas.
  WHERE a.debit <> 0 OR a.kredit <> 0;

  -- ── 2b. Keluarkan jasa dari HPP ───────────────────────────────────────────
  CREATE TEMP TABLE _hpp_baru AS
  WITH hpp_je AS (
    SELECT journal_entry_id AS je_id, (array_agg(source_id))[1] AS order_id, sum(debit) AS hpp_lama
    FROM journal_recalc_arsip_20260825
    WHERE coa_kode = '5-1001'
    GROUP BY 1
  ),
  jasa AS (
    SELECT oi.order_id,
           sum(oi.qty * coalesce(m.avg_cost, m.harga_beli, oi.hpp, 0)) AS hpp_jasa
    FROM order_items oi
    JOIN materials m ON m.id = coalesce(oi.ref_id, oi.material_id)
    WHERE oi.tipe = 'material' AND (
          lower(coalesce(m.jenis, '')) = 'jasa'
       OR lower(trim(replace(coalesce(m.unit, ''),    chr(194), ''))) IN ('jasa','job','ls','mnt')
       OR lower(trim(replace(coalesce(oi.satuan, ''), chr(194), ''))) IN ('jasa','job','ls','mnt'))
    GROUP BY 1
  )
  SELECT h.je_id, h.hpp_lama,
         round(h.hpp_lama - coalesce(j.hpp_jasa, 0)) AS hpp_baru
  FROM hpp_je h LEFT JOIN jasa j ON j.order_id = h.order_id;

  UPDATE journal_lines l SET debit = t.hpp_baru
  FROM _hpp_baru t, chart_of_accounts c
  WHERE l.journal_entry_id = t.je_id AND c.id = l.coa_id
    AND c.kode = '5-1001' AND t.hpp_baru > 0;

  UPDATE journal_lines l SET kredit = t.hpp_baru
  FROM _hpp_baru t, chart_of_accounts c
  WHERE l.journal_entry_id = t.je_id AND c.id = l.coa_id
    AND c.kode = '1-1300' AND t.hpp_baru > 0;

  -- Order yang isinya jasa saja: jurnal HPP-nya tidak punya alasan untuk ada.
  DELETE FROM journal_lines
  WHERE journal_entry_id IN (SELECT je_id FROM _hpp_baru WHERE hpp_baru <= 0);
  DELETE FROM journal_entries
  WHERE id IN (SELECT je_id FROM _hpp_baru WHERE hpp_baru <= 0);

  -- ── 2c. Verifikasi ────────────────────────────────────────────────────────
  -- (a) Tidak boleh ada sisa baris 4-1001/4-1002 di jurnal yang disebar ulang.
  SELECT count(*) INTO sisa_lama
  FROM journal_lines l
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE c.kode IN ('4-1001', '4-1002')
    AND l.journal_entry_id IN (
      SELECT DISTINCT journal_entry_id FROM journal_recalc_arsip_20260825
      WHERE coa_kode IN ('4-1001', '4-1002'));
  IF sisa_lama > 0 THEN
    RAISE EXCEPTION 'Masih ada % baris 4-1001/4-1002 tersisa', sisa_lama;
  END IF;

  -- (b) INVARIAN UTAMA: total pendapatan tidak boleh berubah.
  SELECT sum(kredit - debit) INTO rev_arsip
  FROM journal_recalc_arsip_20260825
  WHERE coa_kode IN ('4-1001', '4-1002');

  SELECT sum(l.kredit - l.debit) INTO rev_sekarang
  FROM journal_lines l
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE c.kode IN ('4-1003', '4-1004', '4-1005')
    AND l.journal_entry_id IN (
      SELECT DISTINCT journal_entry_id FROM journal_recalc_arsip_20260825
      WHERE coa_kode IN ('4-1001', '4-1002'));

  IF coalesce(rev_arsip, 0) <> coalesce(rev_sekarang, 0) THEN
    RAISE EXCEPTION 'Total pendapatan berubah: sebelum % vs sesudah %',
      rev_arsip, rev_sekarang;
  END IF;

  -- (c) Tiap jurnal yang tersentuh wajib tetap balance.
  SELECT count(*) INTO tak_balance
  FROM (
    SELECT l.journal_entry_id
    FROM journal_lines l
    WHERE l.journal_entry_id IN (
            SELECT DISTINCT journal_entry_id FROM journal_recalc_arsip_20260825)
    GROUP BY 1
    HAVING sum(l.debit) <> sum(l.kredit)
  ) x;
  IF tak_balance > 0 THEN
    RAISE EXCEPTION '% jurnal tidak balance setelah recalc', tak_balance;
  END IF;

  -- (d) HPP order Agustus = 31.204.825 - 3.347.500 jasa.
  SELECT sum(l.debit) INTO hpp_sekarang
  FROM journal_lines l
  JOIN journal_entries e   ON e.id = l.journal_entry_id
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE e.source_type = 'order_done' AND e.memo LIKE 'HPP Penjualan%'
    AND e.tanggal >= '2026-08-01' AND e.tanggal < '2026-09-01'
    AND c.kode = '5-1001';
  IF round(coalesce(hpp_sekarang, 0)) <> 27857325 THEN
    RAISE EXCEPTION 'HPP Agustus %, seharusnya 27857325', hpp_sekarang;
  END IF;

  -- (e) Jangan tinggalkan header jurnal tanpa baris.
  SELECT count(*) INTO yatim
  FROM journal_entries e
  WHERE e.tanggal >= '2026-08-01' AND e.tanggal < '2026-09-01'
    AND NOT EXISTS (SELECT 1 FROM journal_lines l WHERE l.journal_entry_id = e.id);
  IF yatim > 0 THEN
    RAISE EXCEPTION '% jurnal Agustus tidak punya baris', yatim;
  END IF;

  DROP TABLE _hpp_baru;
  RAISE NOTICE 'Recalc Agustus OK - pendapatan % tetap, HPP %', rev_sekarang, hpp_sekarang;
END $$;
