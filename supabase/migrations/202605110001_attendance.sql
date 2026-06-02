create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  permissions jsonb not null default '[]'::jsonb,
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.app_users (
  id uuid primary key,
  email text,
  nama text,
  role text not null default 'cs',
  role_id uuid references public.roles(id) on delete set null,
  role_permissions jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_devices (
  id uuid primary key default gen_random_uuid(),
  agent_device_id text not null unique,
  name text not null default 'ZKTeco Device',
  connection_type text not null default 'lan' check (connection_type in ('lan', 'wlan')),
  ip text not null,
  port integer not null default 4370,
  status text not null default 'unknown',
  last_sync_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_device_users (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.attendance_devices(id) on delete cascade,
  agent_device_id text not null,
  device_user_id text not null,
  uid text,
  name text,
  card_no text,
  role text,
  app_user_id uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_device_id, device_user_id)
);

create table if not exists public.attendance_logs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.attendance_devices(id) on delete cascade,
  agent_device_id text not null,
  device_user_id text not null,
  app_user_id uuid references public.app_users(id) on delete set null,
  punch_time timestamptz not null,
  punch text not null default '',
  status text not null default '',
  verify_type text,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (agent_device_id, device_user_id, punch_time, punch, status)
);

create table if not exists public.attendance_sync_runs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid references public.attendance_devices(id) on delete set null,
  agent_device_id text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  log_count integer not null default 0,
  inserted_count integer not null default 0,
  duplicate_count integer not null default 0,
  status text not null default 'success',
  error text,
  created_at timestamptz not null default now()
);

create index if not exists attendance_logs_punch_time_idx on public.attendance_logs (punch_time desc);
create index if not exists attendance_logs_device_user_idx on public.attendance_logs (agent_device_id, device_user_id);
create index if not exists attendance_device_users_app_user_idx on public.attendance_device_users (app_user_id);

alter table public.attendance_devices enable row level security;
alter table public.attendance_device_users enable row level security;
alter table public.attendance_logs enable row level security;
alter table public.attendance_sync_runs enable row level security;

grant usage on schema public to authenticated;
grant select on public.attendance_devices to authenticated;
grant select, update on public.attendance_device_users to authenticated;
grant select on public.attendance_logs to authenticated;
grant select on public.attendance_sync_runs to authenticated;
