-- Baseline for tables that existed before the linked project's migration
-- history started. Keep this minimal so later fetched migrations can build
-- the production schema from scratch during local reset.

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  alamat text,
  pic text,
  kontak text,
  created_at timestamptz default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  supplier text,
  jenis text,
  harga_beli numeric,
  unit text,
  vol_1 numeric,
  unit_1 text,
  vol_2 numeric,
  unit_2 text,
  created_at timestamptz default now()
);

create table if not exists public.data_dump (
  id uuid primary key default gen_random_uuid(),
  tipe text not null,
  nilai text not null,
  icon text,
  created_at timestamptz default now()
);

create table if not exists public.settings (
  id integer primary key default 1,
  margin numeric,
  pembulatan numeric,
  margin1 numeric,
  margin2 numeric,
  margin3 numeric,
  hero_video_url text
);

create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  lebar numeric,
  tinggi numeric,
  jumlah_pcs numeric,
  items jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers(id) on delete restrict,
  tipe text not null default 'cash' check (tipe = any (array['cash'::text, 'credit'::text])),
  status text not null default 'draft' check (status = any (array[
    'draft'::text,
    'confirmed'::text,
    'received'::text,
    'partial'::text,
    'closed'::text
  ])),
  total_amount numeric,
  catatan text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  material_id uuid references public.materials(id) on delete set null,
  qty numeric not null default 0,
  unit_cost numeric not null default 0,
  created_at timestamptz default now()
);

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  received_date date not null default current_date,
  status text not null default 'confirmed',
  catatan text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.goods_receipt_items (
  id uuid primary key default gen_random_uuid(),
  goods_receipt_id uuid not null references public.goods_receipts(id) on delete cascade,
  material_id uuid references public.materials(id) on delete set null,
  qty_received numeric not null default 0,
  created_at timestamptz default now()
);

alter table public.suppliers enable row level security;
alter table public.materials enable row level security;
alter table public.data_dump enable row level security;
alter table public.settings enable row level security;
alter table public.templates enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_items enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
