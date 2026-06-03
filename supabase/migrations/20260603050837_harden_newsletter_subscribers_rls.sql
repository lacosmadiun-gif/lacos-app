-- Keep newsletter signups behind the Worker service-role endpoint.
-- Local reset needs the table because production had it before this
-- repository's fetched migration history included a definition.

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz default now()
);

alter table public.newsletter_subscribers enable row level security;

revoke all privileges on table public.newsletter_subscribers from anon, authenticated;
grant all privileges on table public.newsletter_subscribers to service_role;
