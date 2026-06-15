-- Add tax and customer columns to orders table for PKP processing and audit trail

-- Tax flags for automatic journal entries (PPN Keluaran & PPh 23)
ALTER TABLE public.orders
  ADD COLUMN tax_ppn boolean NOT NULL DEFAULT false,
  ADD COLUMN tax_pph boolean NOT NULL DEFAULT false;

-- Store calculated DPP (net before tax) at order creation for faster reporting & audit trail
ALTER TABLE public.orders
  ADD COLUMN dpp_nominal numeric DEFAULT 0;

-- Add customer email for communication templates (complements existing customer_telp)
ALTER TABLE public.orders
  ADD COLUMN customer_email text DEFAULT NULL;

-- Add comment documenting tax flow
COMMENT ON COLUMN public.orders.tax_ppn IS 'PPN Keluaran flag: when true, auto-journal 11% PPN at order done to COA 2-1003';
COMMENT ON COLUMN public.orders.tax_pph IS 'PPh 23 flag: when true, auto-journal 2% PPh at order done to COA 1-1400';
COMMENT ON COLUMN public.orders.dpp_nominal IS 'Calculated DPP (Dasar Pengenaan Pajak) = subtotal * (1 - diskon/100); snapshot at order creation';
COMMENT ON COLUMN public.orders.customer_email IS 'Customer email for communication templates and invoices';
