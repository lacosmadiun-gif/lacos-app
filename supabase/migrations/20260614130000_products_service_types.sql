-- Migration: add is_service + service_type to products table
-- Supports mixed jasa model: in-house salaried vs vendor borongan
-- is_service=true skips the COGS/inventory journal at order-done.
-- service_type='in-house'  → cost already in payroll (5-2001), no per-order journal
-- service_type='vendor'    → real cost, journaled to 5-2004 / 2-1002 at order-done

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_service  boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS service_type text
    CHECK (service_type IN ('in-house', 'vendor'));

-- Constraint: service_type is required when is_service=true, must be null when is_service=false
ALTER TABLE public.products
  ADD CONSTRAINT products_service_type_required
    CHECK (
      (is_service = false AND service_type IS NULL)
      OR
      (is_service = true  AND service_type IS NOT NULL)
    );

-- Backfill: products that look like design or installation services → in-house
-- These are salaried-team services; cost is already in monthly payroll (5-2001).
UPDATE public.products
SET
  is_service   = true,
  service_type = 'in-house'
WHERE
  (kategori ILIKE '%design%' OR kategori ILIKE '%desain%' OR kategori ILIKE '%installation%' OR kategori ILIKE '%instalasi%')
  OR (nama ILIKE '%Design%' OR nama ILIKE '%Desain%' OR nama ILIKE '%Install%' OR nama ILIKE '%Instalasi%')
  OR (satuan = 'job' AND (
        nama ILIKE '%Design%' OR nama ILIKE '%Desain%'
     OR nama ILIKE '%Install%' OR nama ILIKE '%Instalasi%'
  ));
