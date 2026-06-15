-- Add missing columns for DPP tracking and customer communication

-- Store calculated DPP (net before tax) at order creation for faster reporting & audit trail
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS dpp_nominal numeric DEFAULT 0;

-- Add customer email for communication templates (complements existing customer_telp)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_email text DEFAULT NULL;

-- Add comments documenting columns
COMMENT ON COLUMN public.orders.dpp_nominal IS 'Calculated DPP (Dasar Pengenaan Pajak) = subtotal * (1 - diskon/100); snapshot at order creation';
COMMENT ON COLUMN public.orders.customer_email IS 'Customer email for communication templates and invoices';;
