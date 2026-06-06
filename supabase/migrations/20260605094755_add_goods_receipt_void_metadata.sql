alter table public.goods_receipts
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;
