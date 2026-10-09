-- Hapus mutasi stok yang tercatat dobel oleh "Produksi selesai" kembar.
--
-- 12 Sep 2026, INV-20260827-002: dua PUT status in_production → production_done tiba
-- bersamaan (±40 ms). Keduanya membaca stok yang sama, menulis nilai stok baru yang SAMA
-- ke materials (stok sungguhan hanya berkurang sekali), tapi masing-masing menulis baris
-- stok_mutasi sendiri — log mutasi kelebihan satu potongan untuk 3 bahan:
--   Pen Iklan Akrilik −8, MAG Acrylic 3 mm −0,1402, MAG Acrylic 2 mm −0,0561.
-- Penyebabnya ditutup di worker (klaim status atomik, orders-core-handler.js).
--
-- Salinan PERTAMA tiap bahan dipertahankan; salinan kedua diarsip lalu dihapus.
-- materials.stok_qty TIDAK disentuh — nilainya sudah benar.
-- Ciri dobel: ref_id & bahan & tipe & qty_delta & stok_qty_baru identik, ≤ 5 detik.

SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.stok_mutasi_dobel_arsip_20261009 (
  LIKE public.stok_mutasi INCLUDING DEFAULTS,
  diarsip_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.stok_mutasi_dobel_arsip_20261009 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.stok_mutasi_dobel_arsip_20261009 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.stok_mutasi_dobel_arsip_20261009 TO service_role;

CREATE TEMP TABLE _dobel AS
SELECT id FROM (
  SELECT m.id,
         row_number() OVER (PARTITION BY m.ref_id, m.material_id, m.tipe, m.qty_delta, m.stok_qty_baru
                            ORDER BY m.created_at, m.id) AS urut,
         max(m.created_at) OVER (PARTITION BY m.ref_id, m.material_id, m.tipe, m.qty_delta, m.stok_qty_baru)
           - min(m.created_at) OVER (PARTITION BY m.ref_id, m.material_id, m.tipe, m.qty_delta, m.stok_qty_baru) AS rentang
  FROM public.stok_mutasi m
  WHERE m.ref_id = '42ee6650-f3bb-43af-ab69-78287b7a57e0'
    AND m.tipe = 'penjualan'
) x
WHERE urut > 1 AND rentang < interval '5 seconds';

INSERT INTO public.stok_mutasi_dobel_arsip_20261009
SELECT m.*, now() FROM public.stok_mutasi m JOIN _dobel d USING (id)
WHERE NOT EXISTS (SELECT 1 FROM public.stok_mutasi_dobel_arsip_20261009 a WHERE a.id = m.id);

DELETE FROM public.stok_mutasi m USING _dobel d WHERE m.id = d.id;

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE dihapus int; diarsip int; sisa_dobel int; sisa_order int;
BEGIN
  SELECT count(*) INTO dihapus FROM _dobel;
  SELECT count(*) INTO diarsip FROM public.stok_mutasi_dobel_arsip_20261009;
  SELECT count(*) INTO sisa_order FROM public.stok_mutasi
   WHERE ref_id = '42ee6650-f3bb-43af-ab69-78287b7a57e0' AND tipe = 'penjualan';
  SELECT count(*) INTO sisa_dobel FROM (
    SELECT 1 FROM public.stok_mutasi
    WHERE ref_id IS NOT NULL
    GROUP BY ref_id, material_id, tipe, qty_delta, stok_qty_baru
    HAVING count(*) > 1 AND max(created_at) - min(created_at) < interval '5 seconds'
  ) g;
  IF dihapus <> 3 THEN RAISE EXCEPTION 'diharapkan 3 baris dobel, ketemu %', dihapus; END IF;
  IF diarsip <> 3 THEN RAISE EXCEPTION 'arsip berisi % baris, diharapkan 3', diarsip; END IF;
  IF sisa_order <> 3 THEN RAISE EXCEPTION 'mutasi order tersisa % baris, diharapkan 3 (satu per bahan)', sisa_order; END IF;
  IF sisa_dobel <> 0 THEN RAISE EXCEPTION 'masih ada % grup mutasi dobel', sisa_dobel; END IF;
  IF has_table_privilege('anon', 'public.stok_mutasi_dobel_arsip_20261009', 'SELECT') THEN
    RAISE EXCEPTION 'arsip terbaca oleh anon';
  END IF;
END $$;

DROP TABLE _dobel;
