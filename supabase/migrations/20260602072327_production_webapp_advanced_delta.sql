-- Production delta for current webapp Worker/frontend features.
-- This intentionally excludes local dummy data and local-only seed content.

alter table public.orders
  add column if not exists revision_count integer not null default 0;

alter table public.orders
  alter column revision_count set default 0;

update public.orders
set revision_count = 0
where revision_count is null;

alter table public.orders
  alter column revision_count set not null;

alter table public.order_payments
  add column if not exists inflow_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.contype = 'f'
      and c.conrelid = 'public.order_payments'::regclass
      and c.confrelid = 'public.inflow'::regclass
      and a.attname = 'inflow_id'
  ) then
    alter table public.order_payments
      add constraint order_payments_inflow_id_fkey
      foreign key (inflow_id) references public.inflow(id) on delete set null;
  end if;
end $$;

alter table public.hutang_payments
  add column if not exists outflow_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.contype = 'f'
      and c.conrelid = 'public.hutang_payments'::regclass
      and c.confrelid = 'public.outflow'::regclass
      and a.attname = 'outflow_id'
  ) then
    alter table public.hutang_payments
      add constraint hutang_payments_outflow_id_fkey
      foreign key (outflow_id) references public.outflow(id) on delete set null;
  end if;
end $$;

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
  add column if not exists trello_card_id text,
  add column if not exists trello_attachment_id text,
  add column if not exists file_name text,
  add column if not exists file_size bigint,
  add column if not exists mime_type text,
  add column if not exists trello_url text,
  add column if not exists uploaded_by_user_id uuid,
  add column if not exists uploaded_by_name text,
  add column if not exists is_deleted boolean not null default false,
  add column if not exists filename text,
  add column if not exists url text,
  add column if not exists created_at timestamptz not null default now();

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

alter table public.order_attachments enable row level security;
alter table public.order_stage_deadlines enable row level security;
alter table public.staff_tasks enable row level security;

create index if not exists order_payments_inflow_id_idx on public.order_payments (inflow_id);
create index if not exists hutang_payments_outflow_id_idx on public.hutang_payments (outflow_id);
create index if not exists order_attachments_order_idx on public.order_attachments (order_id);
create index if not exists order_stage_deadlines_order_idx on public.order_stage_deadlines (order_id);
create index if not exists staff_tasks_entity_idx on public.staff_tasks (entity_type, entity_id);
create index if not exists staff_tasks_status_idx on public.staff_tasks (status, due_at);

grant usage on schema public to service_role;
grant all on table public.order_attachments to service_role;
grant all on table public.order_stage_deadlines to service_role;
grant all on table public.staff_tasks to service_role;
