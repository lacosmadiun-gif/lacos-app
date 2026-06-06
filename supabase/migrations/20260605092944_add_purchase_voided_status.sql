alter table public.purchases
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

alter table public.purchases
  drop constraint if exists purchases_status_check;

alter table public.purchases
  add constraint purchases_status_check
  check (status in ('draft', 'confirmed', 'received', 'partial', 'closed', 'voided'));
