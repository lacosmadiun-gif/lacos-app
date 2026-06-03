-- Harden public Data API exposure for tables that are accessed through the
-- Cloudflare Worker service-role backend, not directly from browser clients.

alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.finishing_options enable row level security;
alter table public.roles enable row level security;
alter table public.stok_mutasi enable row level security;

revoke all privileges on table public.products from anon, authenticated;
revoke all privileges on table public.product_variants from anon, authenticated;
revoke all privileges on table public.finishing_options from anon, authenticated;
revoke all privileges on table public.roles from anon, authenticated;
revoke all privileges on table public.stok_mutasi from anon, authenticated;

grant all privileges on table public.products to service_role;
grant all privileges on table public.product_variants to service_role;
grant all privileges on table public.finishing_options to service_role;
grant all privileges on table public.roles to service_role;
grant all privileges on table public.stok_mutasi to service_role;
