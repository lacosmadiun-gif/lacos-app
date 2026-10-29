-- Data sintetis untuk uji mandiri backup (job uji-mandiri di .github/workflows/backup.yml):
-- dimuat ke Supabase lokal kosong, di-dump dengan dump.sh, dipulihkan dengan uji-pulih.sh ke
-- Supabase lokal kosong lain, lalu checksum setiap tabel harus identik dengan sumbernya.
--
-- Meniru bagian skema ERP yang membuat pemulihan rawan: FK ke auth.users, CHECK, trigger,
-- fungsi jsonb, RLS dengan auth.uid(), identity dan sequence, peran buatan sendiri, buku
-- besar berimbang, riwayat migrasi, dan teks yang menyulitkan COPY (tab, baris baru, "\.",
-- garis miring terbalik, kutip, huruf non-Latin).
begin;

create role pembaca_laporan nologin;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_super_admin,
  confirmation_token, email_change, email_change_token_new, recovery_token)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'admin@uji.test', 'bukan-hash-asli', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}', false, '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'cs@uji.test', 'bukan-hash-asli', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}', false, '', '', '', '');

create table public.app_users (
  id uuid primary key references auth.users (id),
  nama text not null,
  role text not null default 'cs' check (role in ('admin', 'cs', 'design', 'production'))
);

create table public.journal_entries (
  id bigint generated always as identity primary key,
  nomor text unique,
  tanggal date not null,
  memo text,
  created_by uuid references auth.users (id)
);

create table public.journal_lines (
  id bigint generated always as identity primary key,
  journal_entry_id bigint not null references public.journal_entries (id) on delete cascade,
  coa text not null,
  debit numeric(18, 2) not null default 0 check (debit >= 0),
  kredit numeric(18, 2) not null default 0 check (kredit >= 0)
);

create sequence public.nomor_order_seq;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  nomor text not null default 'INV-' || nextval('public.nomor_order_seq'),
  status text not null check (status in ('draft', 'done', 'cancelled')),
  data jsonb,
  catatan text,
  diubah timestamptz
);

create table public.kosong (id int primary key);

-- Trigger yang MENGUBAH data kalau ikut jalan saat pemulihan: tanpa
-- session_replication_role = replica, kolom diubah berganti waktu dan checksum gagal.
create function public.isi_diubah() returns trigger language plpgsql as $$
begin
  new.diubah := clock_timestamp();
  return new;
end $$;
create trigger trg_orders_diubah before insert or update on public.orders
  for each row execute function public.isi_diubah();

create function public.ringkas_order(p uuid) returns jsonb language sql stable as $$
  select to_jsonb(o) || jsonb_build_object('jumlah_jurnal', (select count(*) from public.journal_entries))
  from public.orders o where o.id = p
$$;

alter table public.orders enable row level security;
create policy "staf login" on public.orders for select to authenticated using (auth.uid() is not null);
grant select on public.orders to pembaca_laporan;

insert into public.app_users values
  ('11111111-1111-4111-8111-111111111111', 'Admin Uji', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'CS Uji', 'cs');

insert into public.orders (status, data, catatan) values
  ('draft', '{"item": ["Neon box", "Akrilik 3mm"], "catatan": "baris\nbaru"}', E'kolom\tber-tab\nbaris kedua\\.\n\\.'),
  ('done', '{"total": 1500000.50}', 'Rp 1.500.000 — "kutip" ''tunggal'' é 日本語'),
  ('cancelled', null, null);

insert into public.journal_entries (nomor, tanggal, memo, created_by) values
  ('JE-202610-001', '2026-10-01', 'Pembayaran DP', '11111111-1111-4111-8111-111111111111'),
  ('JE-202610-002', '2026-10-02', 'Pengakuan pendapatan', '22222222-2222-4222-8222-222222222222');

insert into public.journal_lines (journal_entry_id, coa, debit, kredit) values
  (1, '1-1102', 500000, 0), (1, '2-1001', 0, 500000),
  (2, '2-1001', 500000, 0), (2, '1-1200', 1000000, 0), (2, '4-1002', 0, 1500000);

-- Riwayat migrasi seperti di produksi (dibuat CLI saat migrasi pertama diterapkan).
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261028000000', 'uji_backup', array['select 1']) on conflict do nothing;

commit;
