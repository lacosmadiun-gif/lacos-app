alter table public.order_items
  drop constraint if exists order_items_tipe_check;

alter table public.order_items
  add constraint order_items_tipe_check
  check (tipe in ('produk', 'material', 'custom', 'jasa_vendor'));
