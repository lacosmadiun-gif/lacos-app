-- ═══════════════════════════════════════════════════════════════════════════
-- Rekonsiliasi: kolom dari 20260825140000_enhance_purchases_categories hilang
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Migrasi 20260825140000 TERCATAT sudah diterapkan di
-- supabase_migrations.schema_migrations, tapi kolomnya tidak pernah ada di
-- database. Akibatnya POST /purchases gagal: frontend mengirim `kategori` dan
-- `order_id`, handler mengirim `item_name`, PostgREST menolak dengan 400
-- karena kolomnya tidak dikenal, lalu worker menerjemahkannya jadi 500.
-- Tidak muncul di postgres_logs karena PostgREST menolak sebelum menyentuh SQL.
--
-- Isinya identik dengan file migrasi aslinya (idempotent, murni aditif, aman
-- terhadap worker yang sedang online — hanya menambah kolom ber-default).

DO $blk$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'purchases' AND column_name = 'kategori'
  ) THEN
    ALTER TABLE public.purchases
      ADD COLUMN kategori TEXT NOT NULL DEFAULT 'bahan_baku'
      CHECK (kategori IN ('bahan_baku', 'bahan_penolong', 'subkon', 'perlengkapan'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'purchases' AND column_name = 'order_id'
  ) THEN
    ALTER TABLE public.purchases
      ADD COLUMN order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'purchase_items' AND column_name = 'item_name'
  ) THEN
    ALTER TABLE public.purchase_items
      ADD COLUMN item_name TEXT;
  END IF;
END $blk$;

CREATE INDEX IF NOT EXISTS idx_purchases_kategori ON public.purchases(kategori);
CREATE INDEX IF NOT EXISTS idx_purchases_order_id ON public.purchases(order_id);

-- Verifikasi: gagalkan migrasi kalau ada yang meleset
DO $blk$
DECLARE v_kurang int;
BEGIN
  SELECT 3
    - (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='purchases' AND column_name='kategori')
    - (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='purchases' AND column_name='order_id')
    - (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='purchase_items' AND column_name='item_name')
  INTO v_kurang;
  IF v_kurang <> 0 THEN
    RAISE EXCEPTION 'Migrasi dibatalkan: % kolom masih hilang', v_kurang;
  END IF;
END $blk$;;
