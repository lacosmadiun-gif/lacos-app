-- Multi-supplier pricing untuk materials + actual weighted-average cost untuk COGS.
--
-- materials.harga_beli tetap jadi acuan quoting (Calculator/HPP) — TIDAK diubah semantiknya.
-- materials.avg_cost adalah rata-rata tertimbang dari harga beli AKTUAL (dihitung dari
-- goods_receipt_items x purchase_items.unit_cost tiap GR confirmed), dipakai untuk COGS
-- journal, P&L per order, dan inventory reconciliation — supaya laporan keuangan reflect
-- harga yang benar-benar dibayar (bisa beda supplier per pembelian), bukan harga acuan quoting.

ALTER TABLE public.materials
  ADD COLUMN IF NOT EXISTS avg_cost numeric;

CREATE TABLE IF NOT EXISTS public.material_suppliers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id  uuid NOT NULL REFERENCES public.materials(id) ON DELETE CASCADE,
  supplier_id  uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  harga        numeric NOT NULL,
  is_default   boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (material_id, supplier_id)
);

CREATE INDEX IF NOT EXISTS idx_material_suppliers_material_id ON public.material_suppliers(material_id);
CREATE INDEX IF NOT EXISTS idx_material_suppliers_supplier_id ON public.material_suppliers(supplier_id);

ALTER TABLE public.material_suppliers ENABLE ROW LEVEL SECURITY;

-- Worker pakai service_role key → bypass RLS, jadi tidak perlu policy tambahan
-- (pola sama seperti material_price_history)
