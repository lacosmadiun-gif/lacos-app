create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  telp text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  telp text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  supplier text,
  jenis text,
  unit text default 'pcs',
  vol_1 numeric,
  unit_1 text,
  vol_2 numeric,
  unit_2 text,
  stok_qty numeric not null default 0,
  stok_min numeric not null default 0,
  harga_beli numeric not null default 0,
  harga_jual numeric,
  harga_jual_1 numeric,
  harga_jual_2 numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.material_price_history (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  harga_lama numeric,
  harga_baru numeric,
  created_at timestamptz not null default now()
);

create table if not exists public.stok_mutasi (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  tipe text not null default 'opname',
  qty_delta numeric not null,
  stok_qty_baru numeric not null,
  keterangan text,
  ref_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.data_dump (
  id uuid primary key default gen_random_uuid(),
  tipe text not null,
  nilai text not null,
  icon text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  id integer primary key default 1,
  margin numeric not null default 20,
  pembulatan numeric not null default 1,
  margin_1 numeric not null default 30,
  margin_2 numeric not null default 40,
  margin_3 numeric not null default 50,
  hero_video_url text,
  hero_video_mobile_url text,
  hero_poster_url text,
  neon_font_divisors jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settings_singleton check (id = 1)
);

create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  lebar numeric,
  tinggi numeric,
  jumlah_pcs numeric,
  satuan text,
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  kategori text,
  hpp numeric not null default 0,
  harga_jual numeric not null default 0,
  items jsonb not null default '[]'::jsonb,
  lebar numeric,
  tinggi numeric,
  jumlah_pcs numeric,
  satuan text,
  foto_url text,
  diskon numeric not null default 0,
  pricing_model text not null default 'area',
  shop_enabled boolean not null default false,
  public_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete cascade,
  nama text not null,
  harga_delta numeric not null default 0,
  active boolean not null default true,
  urutan integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finishing_options (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete cascade,
  nama text not null,
  harga_per_m2 numeric not null default 0,
  price_flat numeric not null default 0,
  urutan integer not null default 0,
  group_name text not null default 'Finishing',
  group_order integer not null default 0,
  display_type text not null default 'cards',
  color_hex text,
  icon text,
  is_none_option boolean not null default false,
  active boolean not null default true,
  thumbnail_url text,
  description text,
  layer_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  tipe text not null default 'kas',
  saldo_awal numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.account_transfers (
  id uuid primary key default gen_random_uuid(),
  from_account_id uuid references public.accounts(id) on delete set null,
  to_account_id uuid references public.accounts(id) on delete set null,
  nominal numeric not null,
  tanggal date not null default current_date,
  keterangan text,
  created_at timestamptz not null default now()
);

create table if not exists public.inflow (
  id uuid primary key default gen_random_uuid(),
  tanggal timestamptz not null default now(),
  nominal numeric not null,
  keterangan text,
  account_id uuid references public.accounts(id) on delete set null,
  ref_id uuid,
  qty numeric,
  satuan text,
  harga_per_unit numeric,
  created_at timestamptz not null default now()
);

create table if not exists public.outflow (
  id uuid primary key default gen_random_uuid(),
  tanggal timestamptz not null default now(),
  nominal numeric not null,
  keterangan text,
  kategori text,
  account_id uuid references public.accounts(id) on delete set null,
  ref_id uuid,
  qty numeric,
  satuan text,
  harga_per_unit numeric,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  nomor_order text not null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_nama text,
  customer_telp text,
  order_type text not null default 'design_prod',
  status text not null default 'draft',
  deadline date,
  diskon numeric not null default 0,
  catatan text,
  trello_card_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  tipe text not null default 'produk',
  nama text,
  ref_id uuid,
  qty numeric not null default 1,
  satuan text default 'pcs',
  panjang numeric,
  lebar numeric,
  jumlah numeric,
  harga_satuan numeric not null default 0,
  hpp numeric,
  h numeric,
  material_id uuid references public.materials(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  tipe text not null default 'dp',
  nominal numeric not null,
  tanggal timestamptz not null default now(),
  catatan text,
  created_at timestamptz not null default now()
);

create table if not exists public.order_timeline (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid,
  user_nama text,
  action text not null,
  status_from text,
  status_to text,
  catatan text,
  created_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  nomor_purchase text not null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  tipe text not null default 'cash',
  status text not null default 'draft',
  total_amount numeric not null default 0,
  catatan text,
  nomor_faktur_supplier text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  material_id uuid references public.materials(id) on delete set null,
  qty numeric not null default 0,
  unit_cost numeric not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  status text not null default 'confirmed',
  received_date date not null default current_date,
  catatan text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.goods_receipt_items (
  id uuid primary key default gen_random_uuid(),
  goods_receipt_id uuid not null references public.goods_receipts(id) on delete cascade,
  material_id uuid references public.materials(id) on delete set null,
  qty_received numeric not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.hutang (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid references public.purchases(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  total_amount numeric not null default 0,
  paid_amount numeric not null default 0,
  status text not null default 'unpaid',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hutang_payments (
  id uuid primary key default gen_random_uuid(),
  hutang_id uuid not null references public.hutang(id) on delete cascade,
  outflow_id uuid references public.outflow(id) on delete set null,
  amount numeric not null,
  paid_date date not null default current_date,
  catatan text,
  created_at timestamptz not null default now()
);

create index if not exists inflow_tanggal_idx on public.inflow (tanggal desc);
create index if not exists outflow_tanggal_idx on public.outflow (tanggal desc);
create index if not exists inflow_account_idx on public.inflow (account_id);
create index if not exists outflow_account_idx on public.outflow (account_id);
create index if not exists account_transfers_tanggal_idx on public.account_transfers (tanggal desc, created_at desc);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists orders_updated_at_idx on public.orders (updated_at desc);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists material_price_history_material_idx on public.material_price_history (material_id, created_at desc);
create index if not exists stok_mutasi_material_idx on public.stok_mutasi (material_id, created_at desc);
create index if not exists stok_mutasi_ref_idx on public.stok_mutasi (ref_id);
create index if not exists order_payments_order_idx on public.order_payments (order_id);
create index if not exists order_timeline_order_idx on public.order_timeline (order_id, created_at desc);
create index if not exists purchase_items_purchase_idx on public.purchase_items (purchase_id);
create index if not exists goods_receipts_purchase_idx on public.goods_receipts (purchase_id, created_at desc);
create index if not exists goods_receipt_items_receipt_idx on public.goods_receipt_items (goods_receipt_id);
create index if not exists data_dump_tipe_idx on public.data_dump (tipe, nilai);
create index if not exists products_created_at_idx on public.products (created_at desc);
create index if not exists product_variants_product_idx on public.product_variants (product_id, urutan);
create index if not exists finishing_options_product_idx on public.finishing_options (product_id, urutan);

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

-- Phase 3 additions (2026-05-25): missing columns + new tables

alter table public.orders
  add column if not exists revision_count integer not null default 0;

alter table public.order_payments
  add column if not exists inflow_id uuid references public.inflow(id) on delete set null;

create table if not exists public.order_attachments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  trello_card_id text,
  trello_attachment_id text,
  file_name text,
  file_size bigint,
  mime_type text,
  trello_url text,
  uploaded_by_user_id uuid,
  uploaded_by_name text,
  is_deleted boolean not null default false,
  filename text,
  url text,
  created_at timestamptz not null default now()
);

alter table public.order_attachments
  add column if not exists file_name text,
  add column if not exists file_size bigint,
  add column if not exists mime_type text,
  add column if not exists trello_url text,
  add column if not exists uploaded_by_user_id uuid,
  add column if not exists uploaded_by_name text,
  add column if not exists is_deleted boolean not null default false,
  add column if not exists filename text,
  add column if not exists url text;

create table if not exists public.order_stage_deadlines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  stage text not null check (stage in ('design','production','delivery')),
  due_at timestamptz,
  warning_at timestamptz,
  completed_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, stage)
);

create table if not exists public.staff_tasks (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null default 'order',
  entity_id uuid,
  title text not null,
  description text,
  assigned_role text,
  assigned_user_id uuid,
  created_by uuid,
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','done')),
  priority text not null default 'normal' check (priority in ('high','normal','low')),
  due_at timestamptz,
  blocked_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists order_attachments_order_idx on public.order_attachments (order_id);
create index if not exists order_stage_deadlines_order_idx on public.order_stage_deadlines (order_id);
create index if not exists staff_tasks_entity_idx on public.staff_tasks (entity_type, entity_id);
create index if not exists staff_tasks_status_idx on public.staff_tasks (status, due_at);

grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
