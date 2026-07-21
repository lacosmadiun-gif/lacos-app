-- Calculator baru: Channel Letter, Neonbox, Box Akrilik.
-- calc_price_configs = tabel lookup harga generik dipakai ketiga kalkulator baru,
-- admin-editable via Settings (bukan hardcode) — lihat CLAUDE.md rule finance/calc.
create table if not exists public.calc_price_configs (
  id uuid primary key default gen_random_uuid(),
  calc_type text not null check (calc_type in ('channel_letter', 'neonbox', 'box_tebal', 'box_fabrikasi')),
  nama text not null,
  harga numeric not null default 0,
  meta jsonb not null default '{}'::jsonb,
  material_id uuid references public.materials(id) on delete set null,
  aktif boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_calc_price_configs_type on public.calc_price_configs(calc_type, sort_order);

alter table public.calc_price_configs enable row level security;
revoke all privileges on table public.calc_price_configs from anon, authenticated;
grant all privileges on table public.calc_price_configs to service_role;
drop policy if exists "service_role_all" on public.calc_price_configs;
create policy "service_role_all"
  on public.calc_price_configs
  for all
  to service_role
  using (true)
  with check (true);

-- Parameter global (bukan per-jenis) untuk Box: rate jasa cutting, pembulatan durasi/harga.
alter table public.settings add column if not exists calc_box_params jsonb not null default
  '{"cutting_rate": 4000, "round_minutes": 5, "round_price": 1000}'::jsonb;

-- Bucket lebar karakter untuk estimasi HPP Channel Letter (fallback kalau font-metrics
-- server-side tidak tersedia). Admin-editable, bukan hardcode di kode.
alter table public.settings add column if not exists calc_letter_bucket_map jsonb not null default
  $${"narrow": "IiLlJjTtFf1.,-", "wide": "WMmwOQ@GD"}$$::jsonb;

-- Seed dari Excel referensi (Letter Sign Calculator v1.0.0, calculator box mahar).
-- harga = harga jual/rate; meta menyimpan parameter tambahan per jenis (lihat memory
-- project_calculator_baru.md untuk penjelasan tiap field).
insert into public.calc_price_configs (calc_type, nama, harga, meta, sort_order) values
  ('channel_letter', 'Akrilik Front light', 20000, '{"loading_factor": 2.5, "fallback_cost_ratio": 0.45}', 1),
  ('channel_letter', 'Akrilik Back light', 20000, '{"loading_factor": 2.5, "fallback_cost_ratio": 0.45}', 2),
  ('channel_letter', 'Akrilik Front light-Penebalan Galvanis', 21250, '{"loading_factor": 2.7, "fallback_cost_ratio": 0.45}', 3),
  ('channel_letter', 'PVC 5mm', 3000, '{"loading_factor": 1.3, "fallback_cost_ratio": 0.5}', 4),
  ('channel_letter', 'PVC 10mm', 4000, '{"loading_factor": 1.3, "fallback_cost_ratio": 0.5}', 5),
  ('channel_letter', 'PVC 12mm', 4500, '{"loading_factor": 1.3, "fallback_cost_ratio": 0.5}', 6),
  ('channel_letter', 'PVC 18mm', 5000, '{"loading_factor": 1.3, "fallback_cost_ratio": 0.5}', 7),
  ('channel_letter', 'Stainless Steel', 20000, '{"loading_factor": 2.5, "fallback_cost_ratio": 0.4}', 8),
  ('channel_letter', 'Stainless Steel Back light', 22500, '{"loading_factor": 2.5, "fallback_cost_ratio": 0.4}', 9),
  ('channel_letter', 'Akrilik Spons', 7500, '{"loading_factor": 1.8, "fallback_cost_ratio": 0.5}', 10),
  ('channel_letter', 'Akrilik Gold Spons', 8750, '{"loading_factor": 1.8, "fallback_cost_ratio": 0.5}', 11),
  ('channel_letter', 'Spons Stainless', 10000, '{"loading_factor": 1.8, "fallback_cost_ratio": 0.5}', 12),
  ('channel_letter', 'Acrylic Non-Lighted', 12500, '{"loading_factor": 2.0, "fallback_cost_ratio": 0.5}', 13),
  ('channel_letter', 'Galanized Duco Backlight', 21250, '{"loading_factor": 2.5, "fallback_cost_ratio": 0.4}', 14),
  ('channel_letter', 'Galanized Duco', 17500, '{"loading_factor": 2.2, "fallback_cost_ratio": 0.45}', 15)
on conflict do nothing;

insert into public.calc_price_configs (calc_type, nama, harga, meta, sort_order) values
  ('neonbox', 'Akrilik Front light (Sticker Cutting)', 380, '{"recipe_product_id": null}', 1),
  ('neonbox', 'Akrilik Front light (Sticker UV Print)', 350, '{"recipe_product_id": null}', 2),
  ('neonbox', 'Akrilik Spons (Sticker Cutting)', 280, '{"recipe_product_id": null}', 3),
  ('neonbox', 'Akrilik Spons (Sticker UV Print)', 250, '{"recipe_product_id": null}', 4)
on conflict do nothing;

insert into public.calc_price_configs (calc_type, nama, harga, meta, sort_order) values
  ('box_tebal', 'Bening 2mm', 35, '{"durasi_cut_factor": 0.57}', 1),
  ('box_tebal', 'Bening 3mm', 45, '{"durasi_cut_factor": 0.78}', 2),
  ('box_tebal', 'Bening 5mm', 65, '{"durasi_cut_factor": 1.6}', 3),
  ('box_tebal', 'Bening 8mm', 105, '{"durasi_cut_factor": 4.85}', 4)
on conflict do nothing;

insert into public.calc_price_configs (calc_type, nama, harga, meta, sort_order) values
  ('box_fabrikasi', 'Bending', 0, '{"flat_fee": 50000, "margin_pct": 0.3}', 1),
  ('box_fabrikasi', 'Lem', 0, '{"flat_fee": 30000, "margin_pct": 0.2}', 2),
  ('box_fabrikasi', 'None', 0, '{"flat_fee": 0, "margin_pct": 0.1}', 3)
on conflict do nothing;
