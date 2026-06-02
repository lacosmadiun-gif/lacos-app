
-- ============================================================
-- Phase 2: Task Assignment + Stage Deadline
-- Migration: phase2_staff_tasks_and_stage_deadlines
-- ============================================================

-- ── 1. STAFF TASKS ──────────────────────────────────────────
create table if not exists staff_tasks (
  id               uuid primary key default gen_random_uuid(),
  entity_type      text not null,
  entity_id        uuid not null,
  title            text not null,
  description      text,
  assigned_role    text,
  assigned_user_id uuid references app_users(id) on delete set null,
  priority         text not null default 'normal'
                     check (priority in ('low', 'normal', 'high')),
  status           text not null default 'todo'
                     check (status in ('todo', 'in_progress', 'blocked', 'done')),
  due_at           timestamptz,
  completed_at     timestamptz,
  blocked_reason   text,
  created_by       uuid references app_users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists idx_staff_tasks_entity
  on staff_tasks(entity_type, entity_id);

create index if not exists idx_staff_tasks_assigned_role
  on staff_tasks(assigned_role);

create index if not exists idx_staff_tasks_assigned_user
  on staff_tasks(assigned_user_id);

create index if not exists idx_staff_tasks_status_due
  on staff_tasks(status, due_at);

-- RLS — worker pakai service_role (bypass RLS), policies ini untuk keamanan layer DB
alter table staff_tasks enable row level security;

do $$
begin
  if not exists (
    select from pg_policies
    where schemaname = 'public' and tablename = 'staff_tasks' and policyname = 'staff_tasks_all'
  ) then
    create policy "staff_tasks_all"
      on staff_tasks for all
      using (true)
      with check (true);
  end if;
end $$;

-- ── 2. ORDER STAGE DEADLINES ────────────────────────────────
create table if not exists order_stage_deadlines (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references orders(id) on delete cascade,
  stage        text not null
                 check (stage in ('design', 'production', 'delivery')),
  due_at       timestamptz not null,
  warning_at   timestamptz,
  completed_at timestamptz,
  status       text not null default 'active'
                 check (status in ('active', 'warning', 'overdue', 'completed')),
  created_by   uuid references app_users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique(order_id, stage)
);

create index if not exists idx_order_stage_deadlines_order
  on order_stage_deadlines(order_id);

create index if not exists idx_order_stage_deadlines_due
  on order_stage_deadlines(status, due_at);

alter table order_stage_deadlines enable row level security;

do $$
begin
  if not exists (
    select from pg_policies
    where schemaname = 'public' and tablename = 'order_stage_deadlines' and policyname = 'order_stage_deadlines_all'
  ) then
    create policy "order_stage_deadlines_all"
      on order_stage_deadlines for all
      using (true)
      with check (true);
  end if;
end $$;

-- ── 3. AUTO-UPDATE updated_at ────────────────────────────────
create or replace function update_updated_at_column()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists staff_tasks_updated_at on staff_tasks;
create trigger staff_tasks_updated_at
  before update on staff_tasks
  for each row execute function update_updated_at_column();

drop trigger if exists order_stage_deadlines_updated_at on order_stage_deadlines;
create trigger order_stage_deadlines_updated_at
  before update on order_stage_deadlines
  for each row execute function update_updated_at_column();
;
