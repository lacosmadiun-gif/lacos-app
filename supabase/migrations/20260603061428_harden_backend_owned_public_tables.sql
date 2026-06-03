-- Tighten backend-owned public tables so browser Supabase roles cannot access
-- them directly. The Cloudflare Worker uses the service_role backend path.

do $$
declare
  table_name text;
  backend_tables text[] := array[
    'account_transfers',
    'accounts',
    'app_users',
    'articles',
    'attendance_device_users',
    'attendance_devices',
    'attendance_logs',
    'attendance_sync_runs',
    'brand_logos',
    'customers',
    'data_dump',
    'goods_receipt_items',
    'goods_receipts',
    'hutang',
    'hutang_payments',
    'inflow',
    'leads',
    'material_price_history',
    'materials',
    'order_attachments',
    'order_items',
    'order_payments',
    'order_stage_deadlines',
    'order_timeline',
    'orders',
    'outflow',
    'pdf_templates',
    'portfolio',
    'purchase_items',
    'purchases',
    'settings',
    'staff_tasks',
    'suppliers',
    'templates'
  ];
begin
  foreach table_name in array backend_tables loop
    if to_regclass(format('public.%I', table_name)) is not null then
      execute format('alter table public.%I enable row level security', table_name);
      execute format('revoke all privileges on table public.%I from anon, authenticated', table_name);
      execute format('grant all privileges on table public.%I to service_role', table_name);
    end if;
  end loop;
end $$;

drop policy if exists "auth_only" on public.accounts;
create policy "service_role_all"
  on public.accounts
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "auth_only" on public.account_transfers;
create policy "service_role_all"
  on public.account_transfers
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "Service role full access" on public.app_users;
create policy "Service role full access"
  on public.app_users
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_only" on public.attendance_device_users;
create policy "service_only"
  on public.attendance_device_users
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_only" on public.attendance_devices;
create policy "service_only"
  on public.attendance_devices
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_only" on public.attendance_logs;
create policy "service_only"
  on public.attendance_logs
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_only" on public.attendance_sync_runs;
create policy "service_only"
  on public.attendance_sync_runs
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "auth_all" on public.brand_logos;
drop policy if exists "service_role_all" on public.brand_logos;
create policy "service_role_all"
  on public.brand_logos
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_role_all" on public.customers;
create policy "service_role_all"
  on public.customers
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service role full access goods_receipt_items" on public.goods_receipt_items;
create policy "service role full access goods_receipt_items"
  on public.goods_receipt_items
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service role full access goods_receipts" on public.goods_receipts;
create policy "service role full access goods_receipts"
  on public.goods_receipts
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_all_hutang" on public.hutang;
create policy "service_all_hutang"
  on public.hutang
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_all_hutang_payments" on public.hutang_payments;
create policy "service_all_hutang_payments"
  on public.hutang_payments
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_role_all" on public.order_items;
create policy "service_role_all"
  on public.order_items
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_role_all" on public.order_payments;
create policy "service_role_all"
  on public.order_payments
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "order_stage_deadlines_all" on public.order_stage_deadlines;
create policy "order_stage_deadlines_all"
  on public.order_stage_deadlines
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "Service role full access" on public.order_timeline;
create policy "Service role full access"
  on public.order_timeline
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service_role_all" on public.orders;
create policy "service_role_all"
  on public.orders
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service role full access purchase_items" on public.purchase_items;
create policy "service role full access purchase_items"
  on public.purchase_items
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "service role full access purchases" on public.purchases;
create policy "service role full access purchases"
  on public.purchases
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "staff_tasks_all" on public.staff_tasks;
create policy "staff_tasks_all"
  on public.staff_tasks
  for all
  to service_role
  using (true)
  with check (true);
