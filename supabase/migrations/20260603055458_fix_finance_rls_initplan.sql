-- Replace deprecated auth.role() policies and wrap auth.uid() in SELECT so
-- Postgres can evaluate the auth helper once per statement instead of per row.
drop policy if exists "auth_only" on public.accounts;
create policy "auth_only"
  on public.accounts
  for all
  to authenticated
  using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);

drop policy if exists "auth_only" on public.account_transfers;
create policy "auth_only"
  on public.account_transfers
  for all
  to authenticated
  using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);
