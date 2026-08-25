-- Perbaiki transaksi SURYA JAYA UTAMA (INV-20260805-003)
--
-- Gejalanya: laporan laba rugi Agustus memunculkan baris ganjil
-- "Pendapatan Retail  Rp -179.222" — satu-satunya isi akun 4-1001, negatif,
-- tanpa pendapatan pembanding.
--
-- Sebabnya bukan akun yang usang, tapi transaksi yang badannya hilang.
-- Order SJU dikerjakan, ditagih lengkap dengan PPN, dan DIBAYAR LUNAS
-- 2.758.899 pada 8 Agustus (terlihat di cashflow bank, tidak pernah diinput
-- ke aplikasi). Lalu SJU minta korting 179.222 karena hasilnya tidak sesuai.
-- Yang masuk ke pembukuan hanya kortingnya.
--
-- Angkanya mengunci sendiri — DPP order = 2.531.100, dan:
--
--     DPP              2.531.100
--   + PPN 11%            278.421
--   - PPh 23 2%           50.622
--   ─────────────────────────────
--   = 2.758.899   persis penerimaan bank 8 Agustus
--
-- Itu membuktikan harga order BELUM termasuk pajak: PPN dipungut di atas DPP.
-- Pendapatan karena itu diakui penuh 2.531.100; PPN adalah uang titipan yang
-- jadi kewajiban ke negara, bukan pengurang pendapatan.
--
-- Order ini satu-satunya yang pernah memakai tax_ppn, dan belum pernah ada
-- order PKP yang selesai — jadi 2-1003 PPN Keluaran nol baris seumur hidup
-- database ini. PPN 278.421 yang dipungut dari SJU belum pernah tercatat.
--
-- Status order dikembalikan ke 'done': pekerjaannya nyata dikerjakan dan
-- dibayar. `cancelled` sengaja terminal di VALID_TRANSITIONS, jadi ini tidak
-- bisa dibetulkan lewat UI.
--
-- Jurnalnya dibuat dengan source_type/source_id yang sama persis dengan yang
-- dipakai worker, supaya penjaga idempotensi di orders-core-handler mengenalinya
-- dan tidak pernah membuat duplikat kalau order ini di-repost.
--
-- KORTING: diperlakukan sebagai potongan bersih yang hanya mengurangi
-- pendapatan, TANPA mengoreksi PPN. Ini pilihan konservatif dan disengaja —
-- menurunkan PPN Keluaran berarti mengurangi pajak yang disetor, dan itu hanya
-- sah kalau ada nota retur / faktur pajak pengganti. Belum ada buktinya, jadi
-- PPN yang sudah difakturkan dibiarkan utuh. Kalau nota returnya nanti terbit,
-- koreksinya jadi jurnal tersendiri.
--
-- Kortingnya dipindah dari 4-1001 ke 4-1005 Pendapatan Jasa: pekerjaan SJU
-- (cutting & bending) seluruhnya jasa.

DO $$
DECLARE
  v_order   uuid;
  v_pay     uuid;
  v_je      uuid;
  v_dpp     numeric := 2531100;
  v_ppn     numeric := 278421;   -- 11% dari DPP, sesuai faktur
  v_pph     numeric := 50622;    -- 2% dari DPP, dipotong customer
  v_bayar   numeric := 2758899;  -- DPP + PPN - PPh
  v_korting numeric := 179222;
  n_lama    int;
  cek       numeric;
BEGIN
  SELECT id INTO v_order FROM orders WHERE nomor_order = 'INV-20260805-003';
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'Order INV-20260805-003 tidak ditemukan';
  END IF;

  -- Aritmetikanya harus mengunci, kalau tidak asumsinya salah sejak awal.
  IF v_dpp + v_ppn - v_pph <> v_bayar THEN
    RAISE EXCEPTION 'DPP+PPN-PPh (%) tidak sama dengan pembayaran (%)',
      v_dpp + v_ppn - v_pph, v_bayar;
  END IF;

  -- Idempotensi: kalau sudah pernah dijalankan, jangan bikin dobel.
  SELECT count(*) INTO n_lama FROM journal_entries
  WHERE source_id = v_order AND source_type IN ('order_done', 'order_ppn', 'order_pph');
  IF n_lama > 0 THEN
    RAISE EXCEPTION 'Order SJU sudah punya % jurnal — migrasi ini sudah pernah jalan', n_lama;
  END IF;

  -- ── 1. Arsip kondisi sebelum diubah ────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS sju_perbaikan_arsip_20260825 AS
  SELECT o.id, o.nomor_order, o.status, o.tax_ppn, o.tax_pph, now() AS diarsipkan_pada
  FROM orders o WHERE o.id = v_order;

  -- ── 2. Status: pekerjaannya nyata dikerjakan dan dibayar ───────────────────
  UPDATE orders SET status = 'done', updated_at = now() WHERE id = v_order;

  -- ── 3. Pembayaran 8 Agustus yang tidak pernah diinput ──────────────────────
  INSERT INTO order_payments (order_id, tipe, nominal, tanggal, catatan)
  VALUES (v_order, 'lunas', v_bayar, '2026-08-08',
          'Backfill: penerimaan tercatat di cashflow bank tapi tidak pernah masuk aplikasi')
  RETURNING id INTO v_pay;

  INSERT INTO journal_entries (tanggal, memo, source_type, source_id)
  VALUES ('2026-08-08', 'Pembayaran Order - INV-20260805-003', 'order_payment', v_pay)
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
  SELECT v_je, c.id, x.d, x.k, x.ket FROM (VALUES
    ('1-1102', v_bayar, 0::numeric, 'Pelunasan SJU (DPP+PPN-PPh)'),
    ('2-1001', 0::numeric, v_bayar, 'Uang muka SJU')
  ) AS x(kode, d, k, ket) JOIN chart_of_accounts c ON c.kode = x.kode;

  -- ── 4. Pengakuan pendapatan — jasa penuh, tanpa dikurangi pajak ────────────
  INSERT INTO journal_entries (tanggal, memo, source_type, source_id)
  VALUES ('2026-08-10', 'Pengakuan Pendapatan - INV-20260805-003', 'order_done', v_order)
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan, kategori)
  SELECT v_je, c.id, x.d, x.k, x.ket, NULL FROM (VALUES
    ('2-1001', v_dpp, 0::numeric, 'Uang muka dipakai'),
    ('4-1005', 0::numeric, v_dpp, 'Jasa cutting & bending')
  ) AS x(kode, d, k, ket) JOIN chart_of_accounts c ON c.kode = x.kode;

  -- ── 5. PPN Keluaran — kewajiban ke negara, BUKAN pengurang pendapatan ──────
  INSERT INTO journal_entries (tanggal, memo, source_type, source_id)
  VALUES ('2026-08-10', 'PPN 11% - INV-20260805-003', 'order_ppn', v_order)
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
  SELECT v_je, c.id, x.d, x.k, x.ket FROM (VALUES
    ('2-1001', v_ppn, 0::numeric, 'PPN dipungut dari customer'),
    ('2-1003', 0::numeric, v_ppn, 'PPN Keluaran wajib setor')
  ) AS x(kode, d, k, ket) JOIN chart_of_accounts c ON c.kode = x.kode;

  -- ── 6. PPh 23 dipotong customer — jadi kredit pajak ───────────────────────
  INSERT INTO journal_entries (tanggal, memo, source_type, source_id)
  VALUES ('2026-08-10', 'PPh 23 2% - INV-20260805-003', 'order_pph', v_order)
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
  SELECT v_je, c.id, x.d, x.k, x.ket FROM (VALUES
    ('1-1400', v_pph, 0::numeric, 'Dipotong SJU'),
    ('2-1001', 0::numeric, v_pph, 'Pelunasan lewat potongan PPh')
  ) AS x(kode, d, k, ket) JOIN chart_of_accounts c ON c.kode = x.kode;

  -- ── 7. Korting pindah dari 4-1001 ke 4-1005 ───────────────────────────────
  UPDATE journal_lines l
  SET coa_id = (SELECT id FROM chart_of_accounts WHERE kode = '4-1005'),
      keterangan = 'Korting SJU - hasil tidak sesuai'
  FROM journal_entries e, chart_of_accounts c
  WHERE e.id = l.journal_entry_id AND c.id = l.coa_id
    AND e.nomor = 'JE-202608-244' AND c.kode = '4-1001';

  UPDATE journal_entries
  SET memo = 'Korting SJU (INV-20260805-003) - hasil tidak sesuai'
  WHERE nomor = 'JE-202608-244';

  -- ── 8. Verifikasi ─────────────────────────────────────────────────────────
  -- (a) Uang muka SJU harus habis persis: masuk 2.758.899, terpakai DPP+PPN,
  --     ditambah pelunasan lewat potongan PPh.
  SELECT sum(l.kredit - l.debit) INTO cek
  FROM journal_lines l
  JOIN journal_entries e ON e.id = l.journal_entry_id
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE c.kode = '2-1001'
    AND (e.source_id = v_order OR e.source_id = v_pay);
  IF cek <> 0 THEN
    RAISE EXCEPTION 'Uang Muka SJU tidak nol setelah perbaikan: %', cek;
  END IF;

  -- (b) Tiap jurnal baru wajib balance.
  SELECT count(*) INTO n_lama FROM (
    SELECT l.journal_entry_id FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE e.source_id IN (v_order, v_pay)
    GROUP BY 1 HAVING sum(l.debit) <> sum(l.kredit)
  ) x;
  IF n_lama > 0 THEN
    RAISE EXCEPTION '% jurnal SJU tidak balance', n_lama;
  END IF;

  -- (c) 4-1001 harus benar-benar kosong di Agustus — itu tujuan seluruh migrasi.
  SELECT coalesce(sum(l.kredit - l.debit), 0) INTO cek
  FROM journal_lines l
  JOIN journal_entries e ON e.id = l.journal_entry_id
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE c.kode = '4-1001'
    AND e.tanggal >= '2026-08-01' AND e.tanggal < '2026-09-01';
  IF cek <> 0 THEN
    RAISE EXCEPTION '4-1001 masih bersaldo % di Agustus', cek;
  END IF;

  -- (d) PPN Keluaran akhirnya tercatat.
  SELECT sum(l.kredit - l.debit) INTO cek
  FROM journal_lines l
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE c.kode = '2-1003';
  IF cek <> v_ppn THEN
    RAISE EXCEPTION 'PPN Keluaran % , seharusnya %', cek, v_ppn;
  END IF;

  -- (e) Pendapatan jasa naik DPP dikurangi korting, tidak dikurangi PPN.
  RAISE NOTICE 'SJU OK - pendapatan jasa +% (korting -%), PPN Keluaran %',
    v_dpp, v_korting, v_ppn;
END $$;
