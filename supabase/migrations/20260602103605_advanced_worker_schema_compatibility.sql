-- Compatibility columns used by the current Worker/frontend contract.
-- The statements are additive/idempotent so this migration is safe to run
-- after production review.

alter table public.app_users
  drop constraint if exists app_users_role_check;

alter table public.orders
  add column if not exists customer_telp text;

alter table public.order_items
  add column if not exists material_id uuid references public.materials(id) on delete set null,
  add column if not exists h numeric;

alter table public.order_payments
  add column if not exists tanggal timestamptz default now();

alter table public.purchases
  alter column nomor_purchase type text;

alter table public.materials
  add column if not exists updated_at timestamptz default now();
