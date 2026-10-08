-- HPP bahan metode periodik — langkah EXPAND (docs/HPP_PERIODIK_PLAN.md §4–§5)
--
-- Biaya bahan diakui per bulan dari hitung fisik:
--   saldo_buku (1-1300 s.d. tanggal opname) − nilai akhir (fisik + barang dalam
--   perjalanan) = HPP bahan bulan itu.
-- HPP resep kalkulator tetap disimpan per order sebagai ANGGARAN pembanding.
--
-- Aman untuk worker yang sedang online: semua kolom baru punya default atau
-- nullable, tabel baru tidak dibaca kode lama, dan constraint source_type hanya
-- DILEBARKAN. Metode default 'perpetual' = perilaku hari ini tidak berubah sampai
-- saklarnya dibalik dengan sengaja.
--
-- Tidak ada data lama yang diubah, jadi tidak perlu tabel arsip. Blok verifikasi
-- di akhir membatalkan seluruh migrasi kalau hasilnya meleset.

-- ── 1. Saklar metode (settings satu baris, id = 1) ───────────────────────────
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS hpp_method text NOT NULL DEFAULT 'perpetual',
  ADD COLUMN IF NOT EXISTS hpp_periodic_since date;

ALTER TABLE public.settings DROP CONSTRAINT IF EXISTS settings_hpp_method_check;
ALTER TABLE public.settings ADD CONSTRAINT settings_hpp_method_check
  CHECK (hpp_method IN ('perpetual', 'periodic'));
-- Mode periodik tanpa tanggal mulai tidak bermakna: order mana yang masih
-- menjurnal HPP per order jadi tidak bisa ditentukan.
ALTER TABLE public.settings DROP CONSTRAINT IF EXISTS settings_hpp_periodic_since_check;
ALTER TABLE public.settings ADD CONSTRAINT settings_hpp_periodic_since_check
  CHECK (hpp_method = 'perpetual' OR hpp_periodic_since IS NOT NULL);

-- ── 2. Material yang dihitung saat opname ────────────────────────────────────
-- Material tanpa flag tetap masuk 1-1300 saat dibeli, tapi nilainya 0 di opname,
-- jadi seluruh pembeliannya menjadi HPP di bulan dibeli (habis pakai).
ALTER TABLE public.materials
  ADD COLUMN IF NOT EXISTS ikut_opname boolean NOT NULL DEFAULT false;

-- ── 3. HPP resep sebagai anggaran per order (BUKAN jurnal) ───────────────────
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS hpp_anggaran numeric,
  ADD COLUMN IF NOT EXISTS hpp_anggaran_tanggal date;  -- tanggal bahan dipotong dari stok

-- ── 4. Catatan saat tutup periode tanpa opname ───────────────────────────────
ALTER TABLE public.closed_periods ADD COLUMN IF NOT EXISTS catatan text;

-- ── 5. Opname ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.stock_counts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_end    date NOT NULL,
  mode          text NOT NULL DEFAULT 'rutin' CHECK (mode IN ('rutin', 'transisi')),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'void')),
  lawan_kode    text,                -- akun lawan selisih untuk mode transisi
  saldo_buku    numeric,             -- snapshot saat posting
  nilai_fisik   numeric,
  nilai_transit numeric,
  selisih       numeric,
  je_id         uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  catatan       text,
  created_by    uuid,                -- id sesi, sama dengan journal_entries.created_by
  posted_by     uuid,
  posted_at     timestamptz,
  voided_by     uuid,
  voided_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_counts_satu_per_periode
  ON public.stock_counts (period_end) WHERE status <> 'void';

CREATE TABLE IF NOT EXISTS public.stock_count_lines (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_count_id uuid NOT NULL REFERENCES public.stock_counts(id) ON DELETE CASCADE,
  material_id    uuid NOT NULL REFERENCES public.materials(id),
  -- stok_qty saat qty_fisik diisi. Posting menerapkan (qty_fisik − qty_sistem) ke
  -- stok saat itu, supaya produksi yang memotong stok SESUDAH barang dihitung
  -- tidak ikut terhapus.
  qty_sistem     numeric,
  qty_fisik      numeric CHECK (qty_fisik IS NULL OR qty_fisik >= 0),  -- NULL = belum dihitung
  harga_satuan   numeric,            -- snapshot saat posting
  catatan        text,
  dihitung_oleh  uuid,
  dihitung_pada  timestamptz,
  UNIQUE (stock_count_id, material_id)
);
CREATE INDEX IF NOT EXISTS stock_count_lines_material ON public.stock_count_lines (material_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stock_counts', 'stock_count_lines'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', t);
    EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- ── 6. source_type ───────────────────────────────────────────────────────────
-- + 'stock_count'
-- + 'order_material_audit' DIPULIHKAN: ditambahkan 20260626100000, lalu hilang saat
--   20260825130000_hr_payroll_hardening menulis ulang daftarnya — sejak itu jurnal
--   audit material selalu ditolak.
-- + 'subscription' DIPERTAHANKAN: ada di produksi, tidak ada di file migrasi mana pun.
ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment', 'purchase', 'hutang_payment', 'transfer', 'manual',
    'order_done', 'order_ppn', 'order_pph', 'closing', 'order_vendor_jasa',
    'opening_balance', 'payroll', 'employee_loan', 'subscription',
    'order_material_audit', 'stock_count'
  ));

-- ── 7. Barang dalam perjalanan per tanggal ───────────────────────────────────
-- PO bahan baku (satu-satunya kategori yang mendebit 1-1300, lihat
-- journal-repost.js postPurchaseJournal) yang sudah dikonfirmasi ≤ p_tanggal tapi
-- barangnya belum diterima per p_tanggal. Tanpa ini, PO yang sudah menambah 1-1300
-- tapi belum ada di gudang saat dihitung akan membengkakkan HPP bulan itu.
-- Tanggal konfirmasi = tanggal jurnal pembelian (purchases tidak menyimpannya).
CREATE OR REPLACE FUNCTION public.stock_in_transit(p_tanggal date, p_material_ids uuid[])
RETURNS TABLE (purchase_id uuid, nomor_purchase text, material_id uuid, qty_sisa numeric, unit_cost numeric, nilai numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH po AS (
    SELECT p.id, p.nomor_purchase,
           coalesce(
             (SELECT min(e.tanggal) FROM journal_entries e
               WHERE e.source_type = 'purchase' AND e.source_id = p.id),
             p.created_at::date
           ) AS tgl_konfirmasi
    FROM purchases p
    WHERE p.status NOT IN ('draft', 'voided')
      AND coalesce(p.kategori, 'bahan_baku') = 'bahan_baku'
  ),
  diterima AS (
    SELECT gr.purchase_id, gri.material_id, sum(gri.qty_received) AS qty
    FROM goods_receipts gr
    JOIN goods_receipt_items gri ON gri.goods_receipt_id = gr.id
    WHERE gr.status <> 'draft' AND gr.voided_at IS NULL
      AND coalesce(gr.received_date, gr.created_at::date) <= p_tanggal
    GROUP BY 1, 2
  ),
  dipesan AS (
    SELECT pi.purchase_id, pi.material_id, sum(pi.qty) AS qty,
           sum(pi.qty * pi.unit_cost) / nullif(sum(pi.qty), 0) AS unit_cost
    FROM purchase_items pi
    WHERE pi.material_id = ANY (p_material_ids)
    GROUP BY 1, 2
  )
  SELECT po.id, po.nomor_purchase, d.material_id,
         d.qty - coalesce(r.qty, 0) AS qty_sisa,
         d.unit_cost,
         round((d.qty - coalesce(r.qty, 0)) * coalesce(d.unit_cost, 0)) AS nilai
  FROM po
  JOIN dipesan d ON d.purchase_id = po.id
  LEFT JOIN diterima r ON r.purchase_id = po.id AND r.material_id = d.material_id
  WHERE po.tgl_konfirmasi <= p_tanggal
    AND d.qty - coalesce(r.qty, 0) > 0;
$$;

-- ── 8. Hitungan opname — SATU rumus untuk pratinjau dan posting ─────────────
-- Harga per baris: snapshot posting kalau sudah ada, kalau belum harga hidup
-- (avg_cost rata-rata GR → harga_beli). Baris yang belum dihitung bernilai 0.
-- Untuk opname yang sudah diposting pakai angka snapshot di header: saldo_buku
-- hari ini sudah memuat jurnal opname itu sendiri.
CREATE OR REPLACE FUNCTION public.stock_count_hitung(p_id uuid)
RETURNS TABLE (saldo_buku numeric, nilai_fisik numeric, nilai_transit numeric, selisih numeric,
               baris integer, belum_dihitung integer)
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
DECLARE
  v_end     date;
  v_mat_ids uuid[];
BEGIN
  SELECT period_end INTO v_end FROM stock_counts WHERE id = p_id;
  IF v_end IS NULL THEN
    RAISE EXCEPTION 'Opname tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*)::integer, (count(*) FILTER (WHERE l.qty_fisik IS NULL))::integer,
         coalesce(round(sum(coalesce(l.qty_fisik, 0)
           * coalesce(l.harga_satuan, nullif(m.avg_cost, 0), nullif(m.harga_beli, 0), 0))), 0),
         array_agg(l.material_id)
    INTO baris, belum_dihitung, nilai_fisik, v_mat_ids
  FROM stock_count_lines l JOIN materials m ON m.id = l.material_id
  WHERE l.stock_count_id = p_id;

  SELECT coalesce(sum(t.nilai), 0) INTO nilai_transit
  FROM stock_in_transit(v_end, coalesce(v_mat_ids, ARRAY[]::uuid[])) t;

  SELECT coalesce(sum(jl.debit - jl.kredit), 0) INTO saldo_buku
  FROM journal_lines jl
  JOIN journal_entries e ON e.id = jl.journal_entry_id
  JOIN chart_of_accounts c ON c.id = jl.coa_id
  WHERE c.kode = '1-1300' AND e.tanggal <= v_end;

  selisih := round(saldo_buku - nilai_fisik - nilai_transit);
  RETURN NEXT;
END;
$$;

-- ── 9. Posting opname — satu transaksi ───────────────────────────────────────
-- Dipanggil worker lewat RPC. Semua langkah di sini berhasil bersama atau gagal
-- bersama: tidak ada lagi "stok sudah bergerak tapi jurnalnya gagal".
CREATE OR REPLACE FUNCTION public.post_stock_count(p_id uuid, p_actor uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_sc          stock_counts%ROWTYPE;
  v_belum       integer;
  v_lines       integer;
  v_saldo_buku  numeric;
  v_fisik       numeric;
  v_transit     numeric;
  v_selisih     numeric;
  v_lawan       text;
  v_lawan_tipe  text;
  v_coa_1300    uuid;
  v_coa_lawan   uuid;
  v_je          uuid;
  r             record;
  v_delta       numeric;
  v_stok_baru   numeric;
BEGIN
  SELECT * INTO v_sc FROM stock_counts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Opname tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  IF v_sc.status <> 'draft' THEN
    RAISE EXCEPTION 'Opname ini sudah berstatus %, tidak bisa diposting lagi', v_sc.status USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM stock_count_lines WHERE stock_count_id = p_id FOR UPDATE;
  SELECT count(*), count(*) FILTER (WHERE qty_fisik IS NULL) INTO v_lines, v_belum
  FROM stock_count_lines WHERE stock_count_id = p_id;
  IF v_lines = 0 THEN
    RAISE EXCEPTION 'Belum ada bahan di opname ini' USING ERRCODE = 'P0001';
  END IF;
  IF v_belum > 0 THEN
    RAISE EXCEPTION 'Masih ada % bahan yang belum dihitung (isi 0 kalau memang habis)', v_belum USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM closed_periods
             WHERE v_sc.period_end BETWEEN period_start AND period_end) THEN
    RAISE EXCEPTION 'Periode % sudah ditutup', v_sc.period_end USING ERRCODE = 'P0001';
  END IF;

  -- Akun lawan selisih
  IF v_sc.mode = 'rutin' THEN
    v_lawan := '5-1001';
  ELSE
    v_lawan := v_sc.lawan_kode;
    IF v_lawan IS NULL THEN
      RAISE EXCEPTION 'Opname transisi butuh akun lawan selisih' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  SELECT id, tipe INTO v_coa_lawan, v_lawan_tipe FROM chart_of_accounts WHERE kode = v_lawan;
  IF v_coa_lawan IS NULL OR v_lawan_tipe NOT IN ('expense', 'equity') THEN
    RAISE EXCEPTION 'Akun lawan % tidak valid (harus akun beban atau ekuitas)', v_lawan USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO v_coa_1300 FROM chart_of_accounts WHERE kode = '1-1300';
  IF v_coa_1300 IS NULL THEN
    RAISE EXCEPTION 'COA 1-1300 tidak ditemukan' USING ERRCODE = 'P0001';
  END IF;

  -- Harga satuan disnapshot sekarang: avg_cost (rata-rata GR) → harga_beli
  UPDATE stock_count_lines l
  SET harga_satuan = coalesce(nullif(m.avg_cost, 0), nullif(m.harga_beli, 0), 0)
  FROM materials m
  WHERE l.stock_count_id = p_id AND m.id = l.material_id;

  SELECT h.saldo_buku, h.nilai_fisik, h.nilai_transit, h.selisih
    INTO v_saldo_buku, v_fisik, v_transit, v_selisih
  FROM stock_count_hitung(p_id) h;

  IF v_selisih <> 0 THEN
    INSERT INTO journal_entries (tanggal, memo, source_type, source_id, created_by)
    VALUES (
      v_sc.period_end,
      CASE WHEN v_sc.mode = 'rutin'
        THEN 'HPP bahan dari opname — ' || to_char(v_sc.period_end, 'YYYY-MM-DD')
        ELSE 'Penyesuaian persediaan (opname transisi) — ' || to_char(v_sc.period_end, 'YYYY-MM-DD')
      END,
      'stock_count', p_id, p_actor
    )
    RETURNING id INTO v_je;

    -- selisih > 0: persediaan di buku lebih besar dari fisik → keluar jadi HPP / lawan
    INSERT INTO journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan) VALUES
      (v_je, v_coa_lawan, greatest(v_selisih, 0),  greatest(-v_selisih, 0), 'Opname persediaan'),
      (v_je, v_coa_1300,  greatest(-v_selisih, 0), greatest(v_selisih, 0),  'Opname persediaan');
  END IF;

  -- Stok sistem mengikuti hitungan fisik
  FOR r IN
    SELECT l.material_id, l.qty_fisik, l.qty_sistem, m.stok_qty
    FROM stock_count_lines l JOIN materials m ON m.id = l.material_id
    WHERE l.stock_count_id = p_id
    FOR UPDATE OF m
  LOOP
    v_delta := r.qty_fisik - coalesce(r.qty_sistem, r.stok_qty, 0);
    IF v_delta <> 0 THEN
      v_stok_baru := coalesce(r.stok_qty, 0) + v_delta;
      UPDATE materials SET stok_qty = v_stok_baru, updated_at = now() WHERE id = r.material_id;
      INSERT INTO stok_mutasi (material_id, tipe, qty_delta, keterangan, ref_id, stok_qty_baru)
      VALUES (r.material_id, 'opname', v_delta, 'Opname ' || to_char(v_sc.period_end, 'YYYY-MM-DD'), p_id, v_stok_baru);
    END IF;
  END LOOP;

  UPDATE stock_counts
  SET status = 'posted', saldo_buku = v_saldo_buku, nilai_fisik = v_fisik,
      nilai_transit = v_transit, selisih = v_selisih, je_id = v_je,
      posted_by = p_actor, posted_at = now()
  WHERE id = p_id;

  RETURN jsonb_build_object(
    'id', p_id, 'period_end', v_sc.period_end, 'mode', v_sc.mode,
    'saldo_buku', v_saldo_buku, 'nilai_fisik', v_fisik, 'nilai_transit', v_transit,
    'selisih', v_selisih, 'lawan_kode', v_lawan, 'je_id', v_je
  );
END;
$$;

-- ── 10. Batalkan opname ───────────────────────────────────────────────────────
-- Draft: cukup ditandai void. Posted: jurnalnya dihapus dan perubahan stoknya
-- dibalik — hanya selama periodenya masih terbuka.
CREATE OR REPLACE FUNCTION public.void_stock_count(p_id uuid, p_actor uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_sc        stock_counts%ROWTYPE;
  r           record;
  v_stok_baru numeric;
BEGIN
  SELECT * INTO v_sc FROM stock_counts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Opname tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  IF v_sc.status = 'void' THEN
    RAISE EXCEPTION 'Opname ini sudah dibatalkan' USING ERRCODE = 'P0001';
  END IF;

  IF v_sc.status = 'posted' THEN
    IF EXISTS (SELECT 1 FROM closed_periods
               WHERE v_sc.period_end BETWEEN period_start AND period_end) THEN
      RAISE EXCEPTION 'Periode % sudah ditutup — buka periodenya dulu', v_sc.period_end USING ERRCODE = 'P0001';
    END IF;

    FOR r IN
      SELECT m.material_id, m.qty_delta, mat.stok_qty
      FROM stok_mutasi m JOIN materials mat ON mat.id = m.material_id
      WHERE m.ref_id = p_id AND m.tipe = 'opname'
      FOR UPDATE OF mat
    LOOP
      v_stok_baru := coalesce(r.stok_qty, 0) - r.qty_delta;
      UPDATE materials SET stok_qty = v_stok_baru, updated_at = now() WHERE id = r.material_id;
      INSERT INTO stok_mutasi (material_id, tipe, qty_delta, keterangan, ref_id, stok_qty_baru)
      VALUES (r.material_id, 'koreksi', -r.qty_delta,
              'Batal opname ' || to_char(v_sc.period_end, 'YYYY-MM-DD'), p_id, v_stok_baru);
    END LOOP;

    IF v_sc.je_id IS NOT NULL THEN
      DELETE FROM journal_entries WHERE id = v_sc.je_id;
    END IF;
  END IF;

  UPDATE stock_counts
  SET status = 'void', voided_by = p_actor, voided_at = now(), je_id = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'void', 'dari', v_sc.status);
END;
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.stock_in_transit(date, uuid[])',
    'public.stock_count_hitung(uuid)',
    'public.post_stock_count(uuid, uuid)',
    'public.void_stock_count(uuid, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- ── 11. Verifikasi ───────────────────────────────────────────────────────────
DO $$
DECLARE
  v_method text;
  v_def    text;
BEGIN
  SELECT hpp_method INTO v_method FROM public.settings WHERE id = 1;
  IF EXISTS (SELECT 1 FROM public.settings) AND v_method IS DISTINCT FROM 'perpetual' THEN
    RAISE EXCEPTION 'Verifikasi gagal: hpp_method awal harus perpetual, dapat %', v_method;
  END IF;

  SELECT pg_get_constraintdef(oid) INTO v_def FROM pg_constraint
  WHERE conname = 'journal_entries_source_type_check';
  IF v_def NOT LIKE '%stock_count%' OR v_def NOT LIKE '%order_material_audit%' OR v_def NOT LIKE '%subscription%' THEN
    RAISE EXCEPTION 'Verifikasi gagal: constraint source_type tidak lengkap: %', v_def;
  END IF;

  IF to_regclass('public.stock_counts') IS NULL OR to_regclass('public.stock_count_lines') IS NULL THEN
    RAISE EXCEPTION 'Verifikasi gagal: tabel opname tidak terbentuk';
  END IF;
  IF to_regprocedure('public.post_stock_count(uuid, uuid)') IS NULL
     OR to_regprocedure('public.void_stock_count(uuid, uuid)') IS NULL
     OR to_regprocedure('public.stock_in_transit(date, uuid[])') IS NULL
     OR to_regprocedure('public.stock_count_hitung(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Verifikasi gagal: fungsi opname tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'materials' AND column_name = 'ikut_opname')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'hpp_anggaran') THEN
    RAISE EXCEPTION 'Verifikasi gagal: kolom ikut_opname / hpp_anggaran tidak terbentuk';
  END IF;
END $$;
