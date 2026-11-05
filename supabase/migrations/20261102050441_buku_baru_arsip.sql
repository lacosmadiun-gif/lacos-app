-- Buku keuangan baru per 1 Nov 2026 (keputusan pemilik 2 Nov 2026).
--
-- Saldo kas/bank aplikasi tidak lagi sama dengan uang riil, dan persediaan di buku minus ±Rp51 jt
-- karena HPP resep per order. Mulai November:
--   1. Jurnal sebelum 1 Nov 2026 (+ transfer, Closing Harian, rincian gaji manual) DIARSIP ke tabel
--      *_arsip_20261101 — hanya bisa dibuka lewat database (RLS, tanpa rute aplikasi).
--   2. Saldo awal per 1 Nov 2026:
--        Kas Kecil (1-1101) & Bank BCA (1-1102) = saldo riil (parameter di bawah)
--        Piutang Usaha (1-1200) & Uang Muka (2-1001) = dihitung ulang dari order & pembayaran
--        PPh dibayar dimuka (1-1400), Piutang Kasbon (1-1500), Hutang Usaha (2-1002), PPN (2-1003),
--        Hutang Gaji (2-1004) = saldo per 31 Okt, dicocokkan dengan data kasbon/hutang/payroll
--        Persediaan (1-1300) = 0; selisihnya ke 3-3001 (ekuitas pembuka)
--   3. Agustus–Oktober ditutup (closed_periods) — tidak bisa lagi dijurnal mundur.
--   4. settings.hpp_method = 'beban' sejak 1 Nov 2026: pembelian bahan baku langsung 5-1002, tanpa
--      HPP per order (worker/modules/hpp-method.js). Jurnal November yang terlanjur menyentuh 1-1300
--      direklas (pembelian → 5-1002) atau diarsip (HPP / koreksi audit bahan).
--   5. SEMUA Closing Harian yang sudah ada (termasuk yang bertanggal November) + jurnal selisih kasnya
--      ikut diarsip: closing itu dihitung dari saldo buku lama (5 Nov 2026: selisih Rp7,7 jt dari saldo
--      kas lama yang tidak valid). Dibiarkan = saldo kas terkoreksi dua kali (saldo awal + selisih).
--      Sesudah ini, closing hari itu diulang di atas buku baru.
--
-- DIJALANKAN PEMILIK DI SQL EDITOR — memuat DROP CONSTRAINT & DELETE (apply_migration menggantung).
-- Isi dua angka saldo riil di bawah; kosong → dibatalkan. Gagal di langkah mana pun → seluruh blok
-- batal (BEGIN … COMMIT + RAISE EXCEPTION). Sudah pernah dijalankan → ditolak.
-- Angka saldo tidak disimpan di repo; blok yang dijalankan (berisi angka) dikirim lewat chat.

BEGIN;

CREATE TEMP TABLE _bb_param ON COMMIT DROP AS
SELECT DATE '2026-11-01' AS cutoff,
       NULL::numeric AS saldo_bca,   -- ISI: saldo riil Bank BCA per akhir 31 Okt 2026
       NULL::numeric AS saldo_kas;   -- ISI: saldo riil Kas Kecil per akhir 31 Okt 2026

DO $$
DECLARE
  p record;
  n int;
BEGIN
  SELECT * INTO p FROM _bb_param;
  IF p.saldo_bca IS NULL OR p.saldo_kas IS NULL THEN
    RAISE EXCEPTION 'Isi saldo riil Bank BCA dan Kas Kecil per 31 Okt 2026 di _bb_param dulu';
  END IF;
  IF to_regclass('public.journal_entries_arsip_20261101') IS NOT NULL THEN
    RAISE EXCEPTION 'Buku baru 1 Nov 2026 sudah pernah dijalankan (tabel arsip sudah ada)';
  END IF;
  IF EXISTS (SELECT 1 FROM closed_periods WHERE period_start <= DATE '2026-10-31' AND period_end >= DATE '2026-08-01') THEN
    RAISE EXCEPTION 'Sudah ada periode tertutup di Agustus–Oktober 2026 — periksa dulu';
  END IF;
  -- Hanya dua akun kas/bank yang diketahui; akun baru harus diberi saldo riil juga.
  SELECT count(*) INTO n FROM accounts a JOIN chart_of_accounts c ON c.linked_account_id = a.id;
  IF n <> 2 OR NOT EXISTS (SELECT 1 FROM chart_of_accounts WHERE kode = '1-1102' AND linked_account_id IS NOT NULL)
            OR NOT EXISTS (SELECT 1 FROM chart_of_accounts WHERE kode = '1-1101' AND linked_account_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Akun kas/bank tidak lagi persis Kas Kecil (1-1101) + Bank BCA (1-1102) — tambahkan saldo riil akun lain dulu';
  END IF;
END $$;

-- ── 1. Metode bahan "beban" (perlu DROP CONSTRAINT) ─────────────────────────
ALTER TABLE public.settings DROP CONSTRAINT IF EXISTS settings_hpp_method_check;
ALTER TABLE public.settings ADD CONSTRAINT settings_hpp_method_check
  CHECK (hpp_method IN ('perpetual', 'periodic', 'beban'));

-- ── 2. Saldo per 31 Okt (sebelum diarsip) ────────────────────────────────────
CREATE TEMP TABLE _bb_gl ON COMMIT DROP AS
SELECT c.kode, sum(l.debit - l.kredit) AS saldo_dr
FROM journal_lines l
JOIN journal_entries je ON je.id = l.journal_entry_id
JOIN chart_of_accounts c ON c.id = l.coa_id
WHERE je.tanggal < (SELECT cutoff FROM _bb_param)
GROUP BY c.kode;

-- Posisi tiap order per 1 Nov 00.00 WIB — rumus sama dengan pengakuan pendapatan
-- (orders-core-handler.js): tagihan = DPP + PPN − PPh 23.
CREATE TEMP TABLE _bb_order ON COMMIT DROP AS
WITH ppn AS (SELECT coalesce(ppn_rate, 12)::numeric AS r FROM settings WHERE id = 1),
items AS (
  SELECT order_id, sum(coalesce(qty, 0) * coalesce(harga_satuan, 0)) AS sub FROM order_items GROUP BY 1
),
bayar AS (
  SELECT order_id, sum(nominal) AS paid
  FROM order_payments
  WHERE coalesce(tanggal, (created_at AT TIME ZONE 'Asia/Jakarta')::date) < (SELECT cutoff FROM _bb_param)
  GROUP BY 1
),
selesai AS (SELECT order_id, max(created_at) AS t FROM order_timeline WHERE status_to = 'done' GROUP BY 1),
o AS (
  SELECT o.id,
    (o.status = 'done' AND coalesce(s.t, o.updated_at) < ((SELECT cutoff FROM _bb_param)::timestamp AT TIME ZONE 'Asia/Jakarta')) AS done_lama,
    CASE WHEN coalesce(o.diskon_flat, 0) > 0 THEN greatest(0, coalesce(i.sub, 0) - o.diskon_flat)
         ELSE coalesce(i.sub, 0) * (1 - coalesce(o.diskon, 0) / 100.0) END AS dpp,
    coalesce(b.paid, 0) AS paid, o.tax_ppn, o.tax_pph
  FROM orders o
  LEFT JOIN items i ON i.order_id = o.id
  LEFT JOIN bayar b ON b.order_id = o.id
  LEFT JOIN selesai s ON s.order_id = o.id
)
SELECT id, done_lama, paid,
  dpp * (1 + CASE WHEN tax_ppn THEN (SELECT r FROM ppn) / 100.0 ELSE 0 END)
    - CASE WHEN tax_pph THEN dpp * 0.02 ELSE 0 END AS tagihan
FROM o;

CREATE TEMP TABLE _bb_awal (kode text PRIMARY KEY, saldo_dr numeric NOT NULL) ON COMMIT DROP;

DO $$
DECLARE
  v_piutang numeric;
  v_uang_muka numeric;
  v_kasbon numeric;
  v_hutang numeric;
  v_gaji numeric;
  gl numeric;
  liar text;
BEGIN
  SELECT round(coalesce(sum(greatest(0, tagihan - paid)) FILTER (WHERE done_lama), 0)),
         round(coalesce(sum(greatest(0, paid - tagihan)) FILTER (WHERE done_lama), 0)
             + coalesce(sum(paid) FILTER (WHERE NOT done_lama), 0))
    INTO v_piutang, v_uang_muka
  FROM _bb_order;

  -- Cocokkan dengan buku besar per 31 Okt (selisih pembulatan ≤ Rp100). Meleset = ada yang tidak
  -- dipahami — jangan lanjut.
  SELECT coalesce((SELECT saldo_dr FROM _bb_gl WHERE kode = '1-1200'), 0) INTO gl;
  IF abs(v_piutang - gl) > 100 THEN
    RAISE EXCEPTION 'Piutang dari order (%) ≠ buku besar 31 Okt (%)', v_piutang, gl;
  END IF;
  SELECT -coalesce((SELECT saldo_dr FROM _bb_gl WHERE kode = '2-1001'), 0) INTO gl;
  IF abs(v_uang_muka - gl) > 100 THEN
    RAISE EXCEPTION 'Uang muka dari pembayaran order (%) ≠ buku besar 31 Okt (%)', v_uang_muka, gl;
  END IF;

  -- Kasbon, hutang supplier, hutang gaji: buku besar (semua jurnal) harus sama dengan datanya.
  SELECT coalesce(sum(remaining_amount), 0) INTO v_kasbon FROM employee_loans WHERE status = 'active';
  SELECT coalesce(sum(l.debit - l.kredit), 0) INTO gl
    FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id WHERE c.kode = '1-1500';
  IF abs(v_kasbon - gl) > 1 THEN
    RAISE EXCEPTION 'Sisa kasbon aktif (%) ≠ buku besar Piutang Kasbon (%)', v_kasbon, gl;
  END IF;
  SELECT coalesce(sum(total_amount - paid_amount), 0) INTO v_hutang FROM hutang WHERE status <> 'paid';
  SELECT -coalesce(sum(l.debit - l.kredit), 0) INTO gl
    FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id WHERE c.kode = '2-1002';
  IF abs(v_hutang - gl) > 1 THEN
    RAISE EXCEPTION 'Hutang supplier terbuka (%) ≠ buku besar Hutang Usaha (%)', v_hutang, gl;
  END IF;
  SELECT coalesce(sum(total_amount), 0) INTO v_gaji FROM payrolls WHERE status = 'finalized';
  SELECT -coalesce(sum(l.debit - l.kredit), 0) INTO gl
    FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id WHERE c.kode = '2-1004';
  IF abs(v_gaji - gl) > 1 THEN
    RAISE EXCEPTION 'Payroll belum dibayar (%) ≠ buku besar Hutang Gaji (%)', v_gaji, gl;
  END IF;

  -- Akun neraca lain yang bersaldo per 31 Okt dan tidak ditangani di sini → berhenti.
  SELECT string_agg(g.kode || ' (' || g.saldo_dr || ')', ', ') INTO liar
  FROM _bb_gl g JOIN chart_of_accounts c ON c.kode = g.kode
  WHERE c.tipe IN ('asset', 'liability') AND abs(g.saldo_dr) > 0.5
    AND g.kode NOT IN ('1-1101', '1-1102', '1-1200', '1-1300', '1-1400', '1-1500', '2-1001', '2-1002', '2-1003', '2-1004');
  IF liar IS NOT NULL THEN
    RAISE EXCEPTION 'Akun neraca bersaldo yang belum ditangani buku baru: %', liar;
  END IF;

  INSERT INTO _bb_awal (kode, saldo_dr) VALUES
    ('1-1200', v_piutang),
    ('2-1001', -v_uang_muka);
  INSERT INTO _bb_awal (kode, saldo_dr)
    SELECT kode, round(saldo_dr) FROM _bb_gl WHERE kode IN ('1-1400', '1-1500', '2-1002', '2-1003', '2-1004') AND abs(saldo_dr) > 0.5;
END $$;

-- ── 3. Arsip ─────────────────────────────────────────────────────────────────
CREATE TEMP TABLE _bb_hitung ON COMMIT DROP AS
SELECT (SELECT count(*) FROM journal_entries WHERE tanggal < (SELECT cutoff FROM _bb_param)) AS je,
       (SELECT count(*) FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
         WHERE e.tanggal < (SELECT cutoff FROM _bb_param)) AS jl,
       (SELECT count(*) FROM account_transfers WHERE tanggal < (SELECT cutoff FROM _bb_param)) AS trf,
       (SELECT count(*) FROM closing_harian) AS closing;

CREATE TABLE public.journal_entries_arsip_20261101 AS
  SELECT * FROM journal_entries WHERE tanggal < (SELECT cutoff FROM _bb_param);
CREATE TABLE public.journal_lines_arsip_20261101 AS
  SELECT l.* FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
  WHERE e.tanggal < (SELECT cutoff FROM _bb_param);
CREATE TABLE public.account_transfers_arsip_20261101 AS
  SELECT * FROM account_transfers WHERE tanggal < (SELECT cutoff FROM _bb_param);
CREATE TABLE public.closing_harian_arsip_20261101 AS
  SELECT * FROM closing_harian;   -- semua: closing November yang sudah ada dihitung dari buku lama
CREATE TABLE public.payroll_manual_entries_arsip_20261101 AS
  SELECT p.* FROM payroll_manual_entries p JOIN journal_entries e ON e.id = p.je_id
  WHERE e.tanggal < (SELECT cutoff FROM _bb_param);

-- Jurnal November yang terlanjur memakai persediaan: HPP per order & koreksi audit bahan
-- diarsip lalu dihapus; baris 1-1300 pembelian direklas ke 5-1002 (salinan aslinya ikut diarsip).
CREATE TEMP TABLE _bb_nov_hapus ON COMMIT DROP AS
SELECT DISTINCT e.id FROM journal_entries e
JOIN journal_lines l ON l.journal_entry_id = e.id
JOIN chart_of_accounts c ON c.id = l.coa_id
WHERE e.tanggal >= (SELECT cutoff FROM _bb_param) AND c.kode = '1-1300'
  AND (e.source_type = 'order_material_audit' OR (e.source_type = 'order_done' AND e.memo LIKE 'HPP%'))
UNION
SELECT e.id FROM journal_entries e
WHERE e.tanggal >= (SELECT cutoff FROM _bb_param) AND e.source_type = 'selisih_kas';
INSERT INTO public.journal_entries_arsip_20261101 SELECT e.* FROM journal_entries e WHERE e.id IN (SELECT id FROM _bb_nov_hapus);
INSERT INTO public.journal_lines_arsip_20261101 SELECT l.* FROM journal_lines l WHERE l.journal_entry_id IN (SELECT id FROM _bb_nov_hapus);
INSERT INTO public.journal_lines_arsip_20261101
  SELECT l.* FROM journal_lines l
  JOIN journal_entries e ON e.id = l.journal_entry_id
  JOIN chart_of_accounts c ON c.id = l.coa_id
  WHERE e.tanggal >= (SELECT cutoff FROM _bb_param) AND e.source_type = 'purchase' AND c.kode = '1-1300';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['journal_entries_arsip_20261101', 'journal_lines_arsip_20261101',
    'account_transfers_arsip_20261101', 'closing_harian_arsip_20261101', 'payroll_manual_entries_arsip_20261101']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
COMMENT ON TABLE public.journal_entries_arsip_20261101 IS
  'Jurnal sebelum buku baru 1 Nov 2026 (Agt–Okt 2026) + jurnal HPP/koreksi bahan November yang diganti metode beban. Baca lewat SQL Editor.';

-- ── 4. Hapus dari buku aktif ─────────────────────────────────────────────────
DELETE FROM payroll_manual_entries WHERE je_id IN (SELECT id FROM journal_entries WHERE tanggal < (SELECT cutoff FROM _bb_param));
DELETE FROM journal_entries WHERE tanggal < (SELECT cutoff FROM _bb_param);   -- baris ikut (CASCADE)
DELETE FROM journal_entries WHERE id IN (SELECT id FROM _bb_nov_hapus);
UPDATE journal_lines l SET coa_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-1002')
  FROM journal_entries e, chart_of_accounts c
  WHERE e.id = l.journal_entry_id AND c.id = l.coa_id
    AND e.tanggal >= (SELECT cutoff FROM _bb_param) AND e.source_type = 'purchase' AND c.kode = '1-1300';
DELETE FROM account_transfers WHERE tanggal < (SELECT cutoff FROM _bb_param);
DELETE FROM closing_harian;

-- ── 5. Saldo awal 1 Nov 2026 ─────────────────────────────────────────────────
DO $$
DECLARE
  p record;
  a record;
  v_saldo numeric;
  v_je uuid;
  v_ekuitas uuid := (SELECT id FROM chart_of_accounts WHERE kode = '3-3001');
  v_sisa numeric;
BEGIN
  SELECT * INTO p FROM _bb_param;
  -- Kas & bank: accounts.saldo_awal + jurnal saldo awal per akun (konvensi finance/handler.ts:
  -- source_type opening_balance, source_id = id akun, Dr kas / Cr 3-3001).
  FOR a IN
    SELECT ac.id, ac.nama, c.id AS coa_id, c.kode
    FROM accounts ac JOIN chart_of_accounts c ON c.linked_account_id = ac.id
  LOOP
    v_saldo := CASE a.kode WHEN '1-1102' THEN p.saldo_bca WHEN '1-1101' THEN p.saldo_kas END;
    UPDATE accounts SET saldo_awal = v_saldo WHERE id = a.id;
    IF v_saldo <> 0 THEN
      INSERT INTO journal_entries (tanggal, memo, source_type, source_id)
        VALUES (p.cutoff, 'Saldo Awal — ' || a.nama, 'opening_balance', a.id) RETURNING id INTO v_je;
      INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan) VALUES
        (v_je, a.coa_id, greatest(v_saldo, 0), greatest(-v_saldo, 0), 'Saldo riil per 31 Okt 2026'),
        (v_je, v_ekuitas, greatest(-v_saldo, 0), greatest(v_saldo, 0), 'Ekuitas pembuka buku baru');
    END IF;
  END LOOP;

  -- Piutang, uang muka, kasbon, hutang, pajak — satu jurnal, selisihnya ke 3-3001.
  IF EXISTS (SELECT 1 FROM _bb_awal WHERE saldo_dr <> 0) THEN
    INSERT INTO journal_entries (tanggal, memo, source_type, source_id)
      VALUES (p.cutoff, 'Saldo Awal Buku Baru 1 Nov 2026 — piutang, uang muka, kasbon, hutang, pajak', 'opening_balance', NULL)
      RETURNING id INTO v_je;
    INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
      SELECT v_je, c.id, greatest(b.saldo_dr, 0), greatest(-b.saldo_dr, 0), 'Saldo per 31 Okt 2026'
      FROM _bb_awal b JOIN chart_of_accounts c ON c.kode = b.kode WHERE b.saldo_dr <> 0;
    SELECT sum(saldo_dr) INTO v_sisa FROM _bb_awal;
    INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
      VALUES (v_je, v_ekuitas, greatest(-v_sisa, 0), greatest(v_sisa, 0), 'Ekuitas pembuka buku baru');
  END IF;
END $$;

-- ── 6. Kunci Agustus–Oktober & metode bahan ──────────────────────────────────
INSERT INTO closed_periods (period_start, period_end, catatan) VALUES
  ('2026-08-01', '2026-08-31', 'Buku lama — jurnal diarsip ke *_arsip_20261101 (buku baru 1 Nov 2026)'),
  ('2026-09-01', '2026-09-30', 'Buku lama — jurnal diarsip ke *_arsip_20261101 (buku baru 1 Nov 2026)'),
  ('2026-10-01', '2026-10-31', 'Buku lama — jurnal diarsip ke *_arsip_20261101 (buku baru 1 Nov 2026)');
UPDATE settings SET hpp_method = 'beban', hpp_periodic_since = (SELECT cutoff FROM _bb_param) WHERE id = 1;

-- ── 7. Verifikasi — meleset = seluruh blok batal ─────────────────────────────
DO $$
DECLARE
  h record;
  d numeric;
  k numeric;
  r record;
BEGIN
  SELECT * INTO h FROM _bb_hitung;
  IF EXISTS (SELECT 1 FROM journal_entries WHERE tanggal < (SELECT cutoff FROM _bb_param)) THEN
    RAISE EXCEPTION 'Masih ada jurnal sebelum 1 Nov di buku aktif';
  END IF;
  IF (SELECT count(*) FROM journal_entries_arsip_20261101 WHERE tanggal < (SELECT cutoff FROM _bb_param)) <> h.je
     OR (SELECT count(*) FROM journal_lines_arsip_20261101 a JOIN journal_entries_arsip_20261101 e ON e.id = a.journal_entry_id
          WHERE e.tanggal < (SELECT cutoff FROM _bb_param)) <> h.jl
     OR (SELECT count(*) FROM account_transfers_arsip_20261101) <> h.trf
     OR (SELECT count(*) FROM closing_harian_arsip_20261101) <> h.closing THEN
    RAISE EXCEPTION 'Jumlah baris arsip tidak sama dengan yang dipindah';
  END IF;
  SELECT coalesce(sum(debit), 0), coalesce(sum(kredit), 0) INTO d, k FROM journal_lines;
  IF d <> k THEN RAISE EXCEPTION 'Buku besar baru tidak seimbang: debit % ≠ kredit %', d, k; END IF;
  IF EXISTS (SELECT 1 FROM journal_entries WHERE source_type = 'selisih_kas') OR EXISTS (SELECT 1 FROM closing_harian) THEN
    RAISE EXCEPTION 'Closing Harian / jurnal selisih kas buku lama masih ada di buku baru';
  END IF;
  IF EXISTS (SELECT 1 FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id WHERE c.kode = '1-1300') THEN
    RAISE EXCEPTION 'Masih ada jurnal persediaan (1-1300) di buku baru';
  END IF;
  IF (SELECT hpp_method FROM settings WHERE id = 1) <> 'beban' THEN RAISE EXCEPTION 'Metode bahan belum beban'; END IF;
  IF (SELECT count(*) FROM closed_periods WHERE period_start >= '2026-08-01' AND period_end <= '2026-10-31') <> 3 THEN
    RAISE EXCEPTION 'Periode Agt–Okt belum terkunci';
  END IF;
  FOR r IN
    SELECT ac.nama, ac.saldo_awal,
      ac.saldo_awal + coalesce((SELECT sum(l.debit - l.kredit) FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
        WHERE l.coa_id = c.id AND e.source_type IS DISTINCT FROM 'opening_balance'), 0) AS sekarang
    FROM accounts ac JOIN chart_of_accounts c ON c.linked_account_id = ac.id
  LOOP
    RAISE NOTICE 'Saldo % : awal 1 Nov % → sekarang di aplikasi %', r.nama, r.saldo_awal, r.sekarang;
  END LOOP;
END $$;

INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261102050441', 'buku_baru_arsip')
ON CONFLICT (version) DO NOTHING;

COMMIT;
