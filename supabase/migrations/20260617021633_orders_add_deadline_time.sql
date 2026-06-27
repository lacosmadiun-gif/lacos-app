alter table public.orders
  add column if not exists deadline_time time without time zone;

comment on column public.orders.deadline_time is
  'Optional order deadline time in local business time, paired with orders.deadline.';;
