-- Material audit: actual vs estimated usage per order
-- Tracks real material consumption after production, creates stock & journal corrections

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS material_audited_at timestamptz;

CREATE TABLE IF NOT EXISTS public.order_material_actuals (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  material_id   uuid REFERENCES public.materials(id) ON DELETE SET NULL,
  material_nama text NOT NULL,
  satuan        text,
  estimated_qty numeric NOT NULL DEFAULT 0,
  actual_qty    numeric NOT NULL DEFAULT 0,
  harga_beli    numeric NOT NULL DEFAULT 0,
  created_at    timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_material_actuals_order_id
  ON public.order_material_actuals(order_id);

ALTER TABLE public.order_material_actuals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated_all" ON public.order_material_actuals
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Extend journal_entries.source_type constraint
ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment', 'purchase', 'hutang_payment', 'transfer', 'manual',
    'order_done', 'order_ppn', 'order_pph', 'closing', 'order_vendor_jasa',
    'opening_balance', 'order_material_audit'
  ));
