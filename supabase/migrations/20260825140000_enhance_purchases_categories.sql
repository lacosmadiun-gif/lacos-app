-- Migration: Enhance Purchases Categories & Subcontracting Support
-- Description: Add kategori ('bahan_baku', 'bahan_penolong', 'subkon', 'perlengkapan'), order_id, and item_name

DO $$
BEGIN
  -- 1. Add kategori column to purchases
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'purchases' AND column_name = 'kategori'
  ) THEN
    ALTER TABLE public.purchases
      ADD COLUMN kategori TEXT NOT NULL DEFAULT 'bahan_baku'
      CHECK (kategori IN ('bahan_baku', 'bahan_penolong', 'subkon', 'perlengkapan'));
  END IF;

  -- 2. Add order_id column to purchases
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'purchases' AND column_name = 'order_id'
  ) THEN
    ALTER TABLE public.purchases
      ADD COLUMN order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL;
  END IF;

  -- 3. Add item_name column to purchase_items
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'purchase_items' AND column_name = 'item_name'
  ) THEN
    ALTER TABLE public.purchase_items
      ADD COLUMN item_name TEXT;
  END IF;
END $$;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_purchases_kategori ON public.purchases(kategori);
CREATE INDEX IF NOT EXISTS idx_purchases_order_id ON public.purchases(order_id);
