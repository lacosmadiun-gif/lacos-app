-- Koreksi potong stok ganda order direct (7 Agt – 10 Okt 2026).
--
-- Sampai Worker "Finalisasi satu langkah" (Okt 2026), PUT /orders memotong stok bahan order
-- DIRECT dua kali: saat produksi selesai (production_done) dan sekali lagi saat order selesai
-- (done). Terukur 10 Okt 2026: 79 baris stok_mutasi 'penjualan' kelebihan — 46 order, 31 bahan,
-- tiap (order, bahan) tepat dua potongan, potongan kedua ≤ 60 detik dari riwayat `done`.
-- Jurnal HPP tidak terdampak (dibentuk sekali saat done); yang salah hanya materials.stok_qty.
--
-- Cara koreksi — baris asal TIDAK diubah, jejak audit tetap utuh:
--   1. potongan ke-2 dst. per (order, bahan) dicatat di arsip, yang sekaligus daftar kerja;
--   2. tiap baris arsip dikompensasi satu baris 'koreksi' (+qty, ref_id = order), lalu
--      materials.stok_qty dinaikkan sebesar totalnya per bahan;
--   3. potongan yang sudah TERSERAP opname sesudahnya dilewati: opname menyetel stok ke hitungan
--      fisik, jadi menambah lagi = kelebihan. Opname dari stock count yang dibatalkan tidak dihitung.
--
-- Urutan rilis: SESUDAH Worker baru online — order direct yang selesai lewat Worker lama masih
-- menambah potongan ganda. Konstanta di blok DO diukur ulang (SELECT baca-saja) tepat sebelum
-- diterapkan; meleset → seluruh migrasi batal. Dijalankan ulang → batal (arsip sudah lengkap).
-- Sengaja tanpa perintah hapus/buang: alat apply_migration menggantung pada migrasi yang memuatnya.

SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.stok_potong_ganda_arsip_20261011 (
  mutasi_id      uuid PRIMARY KEY,         -- baris stok_mutasi potongan ganda (tidak diubah)
  order_id       uuid NOT NULL,
  nomor_order    text,
  material_id    uuid NOT NULL,
  qty_delta      numeric NOT NULL,         -- negatif (potongan)
  mutasi_at      timestamptz NOT NULL,
  pertama_id     uuid NOT NULL,            -- potongan pertama yang dipertahankan
  pertama_at     timestamptz NOT NULL,
  diserap_opname boolean NOT NULL,
  stok_sebelum   numeric,                  -- materials.stok_qty sebelum kompensasi
  koreksi_id     uuid,                     -- baris 'koreksi' kompensasinya; NULL = terserap opname
  diarsip_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.stok_potong_ganda_arsip_20261011 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.stok_potong_ganda_arsip_20261011 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.stok_potong_ganda_arsip_20261011 TO service_role;

DO $$
DECLARE
  -- Hasil SELECT identifikasi baca-saja tepat sebelum diterapkan.
  c_baris   CONSTANT int     := 79;          -- potongan ganda
  c_order   CONSTANT int     := 46;
  c_bahan   CONSTANT int     := 31;
  c_diserap CONSTANT int     := 0;           -- potongan yang terserap opname sesudahnya
  c_qty     CONSTANT numeric := -373.134049; -- Σ qty_delta potongan ganda, 6 desimal (satuan campur)
  v_baris int; v_order int; v_bahan int; v_diserap int; v_qty numeric; v_n int;
BEGIN
  -- ── 1. Identifikasi → arsip ─────────────────────────────────────────────
  INSERT INTO public.stok_potong_ganda_arsip_20261011
    (mutasi_id, order_id, nomor_order, material_id, qty_delta, mutasi_at, pertama_id, pertama_at, diserap_opname)
  SELECT p.id, p.ref_id, o.nomor_order, p.material_id, p.qty_delta, p.created_at, p.pertama_id, p.pertama_at,
         EXISTS (
           SELECT 1 FROM public.stok_mutasi x
           WHERE x.material_id = p.material_id AND x.tipe = 'opname' AND x.created_at > p.created_at
             AND NOT EXISTS (SELECT 1 FROM public.stock_counts sc WHERE sc.id = x.ref_id AND sc.status = 'void')
         )
  FROM (
    SELECT m.id, m.ref_id, m.material_id, m.qty_delta, m.created_at,
           row_number() OVER w AS urut,
           first_value(m.id) OVER w AS pertama_id,
           first_value(m.created_at) OVER w AS pertama_at
    FROM public.stok_mutasi m
    WHERE m.tipe = 'penjualan' AND m.ref_id IS NOT NULL
    WINDOW w AS (PARTITION BY m.ref_id, m.material_id ORDER BY m.created_at, m.id)
  ) p
  JOIN public.orders o ON o.id = p.ref_id
  WHERE p.urut > 1 AND o.order_type = 'direct' AND o.status = 'done'
    AND NOT EXISTS (SELECT 1 FROM public.stok_potong_ganda_arsip_20261011 a WHERE a.mutasi_id = p.id);

  -- ── 2. Kunci bahan, catat stok sebelum, siapkan id baris koreksi ─────────
  PERFORM 1 FROM public.materials m
  WHERE m.id IN (SELECT material_id FROM public.stok_potong_ganda_arsip_20261011 WHERE diarsip_at = now())
  FOR UPDATE;

  UPDATE public.stok_potong_ganda_arsip_20261011 a
  SET stok_sebelum = coalesce(m.stok_qty, 0),
      koreksi_id = CASE WHEN a.diserap_opname THEN NULL ELSE gen_random_uuid() END
  FROM public.materials m
  WHERE m.id = a.material_id AND a.diarsip_at = now();

  -- ── 3. Kompensasi: satu baris 'koreksi' per potongan, stok berjalan per bahan ──
  INSERT INTO public.stok_mutasi (id, material_id, tipe, qty_delta, keterangan, ref_id, stok_qty_baru)
  SELECT a.koreksi_id, a.material_id, 'koreksi', -a.qty_delta,
         'Koreksi potong stok ganda — ' || coalesce(a.nomor_order, a.order_id::text),
         a.order_id,
         a.stok_sebelum + sum(-a.qty_delta) OVER (PARTITION BY a.material_id ORDER BY a.mutasi_at, a.mutasi_id)
  FROM public.stok_potong_ganda_arsip_20261011 a
  WHERE a.diarsip_at = now() AND a.koreksi_id IS NOT NULL;

  UPDATE public.materials m
  SET stok_qty = coalesce(m.stok_qty, 0) + k.tambah, updated_at = now()
  FROM (
    SELECT material_id, sum(-qty_delta) AS tambah
    FROM public.stok_potong_ganda_arsip_20261011
    WHERE diarsip_at = now() AND koreksi_id IS NOT NULL
    GROUP BY material_id
  ) k
  WHERE m.id = k.material_id;

  -- ── 4. Verifikasi — meleset → seluruh migrasi batal ──────────────────────
  SELECT count(*), count(DISTINCT order_id), count(DISTINCT material_id),
         count(*) FILTER (WHERE diserap_opname), coalesce(round(sum(qty_delta), 6), 0)
  INTO v_baris, v_order, v_bahan, v_diserap, v_qty
  FROM public.stok_potong_ganda_arsip_20261011 WHERE diarsip_at = now();
  IF v_baris <> c_baris OR v_order <> c_order OR v_bahan <> c_bahan THEN
    RAISE EXCEPTION 'diharapkan % baris / % order / % bahan potong ganda, ketemu % / % / %',
      c_baris, c_order, c_bahan, v_baris, v_order, v_bahan;
  END IF;
  IF v_diserap <> c_diserap THEN
    RAISE EXCEPTION 'diharapkan % potongan terserap opname, ketemu %', c_diserap, v_diserap;
  END IF;
  IF v_qty <> c_qty THEN
    RAISE EXCEPTION 'jumlah qty potongan ganda diharapkan %, ketemu %', c_qty, v_qty;
  END IF;

  -- a. tidak ada potongan ketiga
  SELECT count(*) INTO v_n FROM (
    SELECT 1 FROM public.stok_potong_ganda_arsip_20261011 WHERE diarsip_at = now()
    GROUP BY order_id, material_id HAVING count(*) > 1
  ) g;
  IF v_n > 0 THEN RAISE EXCEPTION '% pasangan (order, bahan) terpotong lebih dari dua kali', v_n; END IF;

  -- b. bukan pola kembar tap ganda (≤ 5 detik) — itu urusan migrasi 20261009020000
  SELECT count(*) INTO v_n FROM public.stok_potong_ganda_arsip_20261011
  WHERE diarsip_at = now() AND mutasi_at - pertama_at <= interval '5 seconds';
  IF v_n > 0 THEN RAISE EXCEPTION '% potongan berjarak ≤ 5 detik dari potongan pertama (pola kembar)', v_n; END IF;

  -- c. potongan pertama sesudah produksi selesai, potongan ganda saat order diselesaikan
  SELECT count(*) INTO v_n FROM public.stok_potong_ganda_arsip_20261011 a
  WHERE a.diarsip_at = now() AND (
    NOT EXISTS (SELECT 1 FROM public.order_timeline t
                WHERE t.order_id = a.order_id AND t.status_to = 'production_done' AND t.created_at < a.mutasi_at)
    OR NOT EXISTS (SELECT 1 FROM public.order_timeline t
                   WHERE t.order_id = a.order_id AND t.status_to = 'done'
                     AND abs(extract(epoch FROM t.created_at - a.mutasi_at)) <= 300)
  );
  IF v_n > 0 THEN
    RAISE EXCEPTION '% potongan tidak cocok dengan riwayat (produksi selesai sebelumnya, selesai ≤ 5 menit)', v_n;
  END IF;

  -- d. tidak ada potong ganda di luar order direct yang sudah selesai
  SELECT count(*) INTO v_n FROM (
    SELECT m.ref_id, row_number() OVER (PARTITION BY m.ref_id, m.material_id ORDER BY m.created_at, m.id) AS urut
    FROM public.stok_mutasi m WHERE m.tipe = 'penjualan' AND m.ref_id IS NOT NULL
  ) p
  LEFT JOIN public.orders o ON o.id = p.ref_id
  WHERE p.urut > 1 AND NOT (coalesce(o.order_type, '') = 'direct' AND coalesce(o.status, '') = 'done');
  IF v_n > 0 THEN RAISE EXCEPTION '% potongan ganda di luar order direct selesai — periksa manual', v_n; END IF;

  -- e. semua potongan ganda order direct selesai sudah di arsip
  SELECT count(*) INTO v_n FROM (
    SELECT m.id, m.ref_id, row_number() OVER (PARTITION BY m.ref_id, m.material_id ORDER BY m.created_at, m.id) AS urut
    FROM public.stok_mutasi m WHERE m.tipe = 'penjualan' AND m.ref_id IS NOT NULL
  ) p
  WHERE p.urut > 1 AND NOT EXISTS (SELECT 1 FROM public.stok_potong_ganda_arsip_20261011 a WHERE a.mutasi_id = p.id);
  IF v_n > 0 THEN RAISE EXCEPTION '% potongan ganda belum tercakup arsip', v_n; END IF;

  -- f. satu kompensasi per potongan yang tidak terserap, nilainya cocok
  SELECT count(*) INTO v_n
  FROM public.stok_potong_ganda_arsip_20261011 a
  LEFT JOIN public.stok_mutasi k ON k.id = a.koreksi_id
  WHERE a.diarsip_at = now() AND (
    (a.koreksi_id IS NULL) <> a.diserap_opname
    OR (a.koreksi_id IS NOT NULL AND (k.id IS NULL OR k.tipe <> 'koreksi' OR k.qty_delta <> -a.qty_delta
                                      OR k.material_id <> a.material_id OR k.ref_id <> a.order_id))
  );
  IF v_n > 0 THEN RAISE EXCEPTION '% baris kompensasi hilang atau tidak cocok', v_n; END IF;

  -- g. stok akhir = stok sebelum + kompensasi, per bahan; koreksi terakhir mencatat stok akhir
  SELECT count(*) INTO v_n FROM (
    SELECT a.material_id, min(a.stok_sebelum) AS sebelum, max(a.stok_sebelum) AS sebelum_maks,
           coalesce(sum(-a.qty_delta) FILTER (WHERE a.koreksi_id IS NOT NULL), 0) AS tambah
    FROM public.stok_potong_ganda_arsip_20261011 a
    WHERE a.diarsip_at = now()
    GROUP BY a.material_id
  ) s
  JOIN public.materials m ON m.id = s.material_id
  WHERE s.sebelum IS DISTINCT FROM s.sebelum_maks
     OR coalesce(m.stok_qty, 0) <> s.sebelum + s.tambah
     OR (s.tambah <> 0 AND coalesce(m.stok_qty, 0) <> (
          SELECT k.stok_qty_baru FROM public.stok_mutasi k
          JOIN public.stok_potong_ganda_arsip_20261011 a ON a.koreksi_id = k.id
          WHERE a.material_id = s.material_id AND a.diarsip_at = now()
          ORDER BY a.mutasi_at DESC, a.mutasi_id DESC LIMIT 1));
  IF v_n > 0 THEN RAISE EXCEPTION 'stok % bahan tidak sama dengan stok sebelum + kompensasi', v_n; END IF;

  -- h. arsip tidak terbaca klien
  IF has_table_privilege('anon', 'public.stok_potong_ganda_arsip_20261011', 'SELECT')
     OR has_table_privilege('authenticated', 'public.stok_potong_ganda_arsip_20261011', 'SELECT') THEN
    RAISE EXCEPTION 'arsip terbaca oleh anon/authenticated';
  END IF;
END $$;
