# Local Dev Supabase + Worker

Last updated: 2026-06-03

Tujuan: debug webapp tanpa menyentuh Supabase/Worker production.

## Status Setup Terakhir

- Frontend lokal: `http://localhost:8788`
- Worker lokal: `http://localhost:8787`
- Supabase API lokal: `http://127.0.0.1:54321`
- Supabase Studio lokal: `http://127.0.0.1:54323`
- Supabase DB lokal: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`

Login dummy:

```text
email: admin@local.test
password: password123
```

Seed lokal membuat user ini di `auth.users` dan `public.app_users`, role admin, plus data dummy untuk tabel boot frontend:
`data_dump`, `settings`, `templates`, `products`, `product_variants`, `finishing_options`, materials, suppliers, customers, orders, finance, purchases, hutang, dan tabel persediaan pendukung.

Seed juga berisi data audit 3 bulan (`2026-03-01` sampai `2026-05-25`) dengan prefix:
`INV-AUDIT-*`, `PO-AUDIT-*`, `EXP-AUDIT-*`, dan `TRF-AUDIT-*`.
Expected result audit ada di `memory/local_dummy_expected.md`.

## Cara Start di Device Baru

Pastikan Docker Desktop jalan.

```powershell
# 1. Install worker dependency
cd worker
npm install

# 2. Start Supabase local dari root repo
cd ..
npx supabase start

# 3. Jalankan frontend static server
python -m http.server 8788 --directory frontend

# 4. Jalankan worker lokal
cd worker
wrangler dev --port 8787 --local
```

Jika `wrangler` belum global, pakai:

```powershell
npx wrangler dev --port 8787 --local
```

## File Penting

- `supabase/config.toml`: config Supabase local.
- `supabase/migrations/`: active migration history aligned with the linked production Supabase project.
- `supabase/local-only-migrations/202605110001_attendance.sql`: archived legacy local-only attendance/app user helper.
- `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`: archived legacy local-only finance/persediaan schema helper.
- `supabase/seed.sql`: seed dummy akun, transaksi, order, payment, material, supplier, hutang, PO items, mutasi stok, dan riwayat harga.
- `memory/local_dummy_expected.md`: angka patokan untuk audit dummy 3 bulan.
- `supabase/seed.sql`: juga seed `admin@local.test/password123` dan tabel lama yang dipakai boot frontend (`data_dump`, `settings`, `templates`, `products`, variants, finishing).
- `worker/.dev.vars`: local-only, gitignored, berisi Supabase local URL/key dan `APP_SECRET`.
- `worker/.dev.vars.example`: template env lokal.

## Catatan Worker/Frontend Local

- `frontend/index.html` memilih `WORKER_URL = http://localhost:8787` hanya saat hostname `localhost` atau `127.0.0.1`. Production tetap pakai worker live.
- `worker/modules/contracts.js` pernah punya debug `fetch()` di `validateDeps()` yang membuat `wrangler dev` gagal start karena I/O di global scope. Debug fetch itu sudah dihapus.
- `worker/modules/http.js` sekarang bisa append multiple `Set-Cookie` header. Jangan gabungkan dua cookie dengan `.join(', ')`.
- `worker/index.js` pakai cookie attribute berbeda untuk local:
  - localhost: `HttpOnly; SameSite=Lax`
  - production HTTPS: `HttpOnly; Secure; SameSite=None`

## Verifikasi Cepat

```powershell
# Login via worker lokal
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$headers = @{ Origin='http://localhost:8788' }
$body = @{ email='admin@local.test'; password='password123' } | ConvertTo-Json
Invoke-WebRequest -Method Post -Uri 'http://localhost:8787/auth/login' -Headers ($headers + @{ 'Content-Type'='application/json' }) -Body $body -WebSession $session
Invoke-WebRequest -Method Get -Uri 'http://localhost:8787/auth/me' -Headers $headers -WebSession $session
Invoke-WebRequest -Method Get -Uri 'http://localhost:8787/finance/accounts' -Headers $headers -WebSession $session
Invoke-WebRequest -Method Get -Uri 'http://localhost:8787/pembukuan?from=2026-05-01&to=2026-05-31' -Headers $headers -WebSession $session
```

Expected terakhir:

- `/auth/login`: 200
- `/auth/me`: 200
- `/finance/accounts`: return akun dummy
- `/pembukuan?...`: return 10 transaksi dummy

## Reset Data Dummy

```powershell
npx supabase db reset
```

Ini hanya reset Supabase lokal Docker, bukan production.

Catatan: sejak rekonsiliasi migration history, reset lokal memakai active production-aligned migrations di `supabase/migrations/` lalu `supabase/seed.sql`. Jangan pindahkan archive `supabase/local-only-migrations/` kembali ke folder aktif kecuali sedang menguji legacy local-only path secara sadar.

Update 2026-06-03:

- `npx.cmd supabase db reset` sukses di `main`.
- Active migrations memakai `20260501000000_pre_history_manual_baseline.sql` untuk tabel manual sebelum history remote, `20260602103605_advanced_worker_schema_compatibility.sql` untuk kolom yang dipakai Worker advanced, `20260603045412_harden_exposed_public_tables_rls.sql` untuk RLS hardening table publik yang dipakai via Worker, `20260603050837_harden_newsletter_subscribers_rls.sql` untuk newsletter signup, `20260603052703_fix_orders_order_type_check_constraint.sql` untuk constraint order type production, `20260603052838_drop_duplicate_task_deadline_indexes.sql` untuk duplicate index cleanup, `20260603054630_fix_update_updated_at_search_path.sql` untuk mengunci `search_path` trigger `updated_at`, `20260603055458_fix_finance_rls_initplan.sql` untuk policy RLS finance, dan `20260603061428_harden_backend_owned_public_tables.sql` untuk backend-owned table hardening.
- Seed lokal disesuaikan ke schema production (`telepon`, `kontak`, `margin1/margin2/margin3`, order type `design_prod/direct`, purchase status `closed`).
- Local smoke query setelah reset: orders `14`, materials `3`, purchases `7`, payments `13`, tasks `2`, design-prod orders `9`.
- Supabase advisor local tidak lagi melaporkan RLS disabled pada `finishing_options`, `product_variants`, `products`, `roles`, dan `stok_mutasi`.
- Supabase advisor local dan linked production tidak lagi melaporkan `rls_disabled_in_public`; `newsletter_subscribers` sudah dikunci dan Worker `/public/newsletter` tetap lolos smoke test.
- Supabase advisor local dan linked production tidak lagi melaporkan duplicate indexes untuk `order_stage_deadlines` dan `staff_tasks`.
- Supabase advisor local dan linked production tidak lagi melaporkan `function_search_path_mutable` untuk `update_updated_at_column`; linked function config sekarang `search_path=""`.
- Supabase advisor local dan linked production tidak lagi melaporkan `auth_rls_initplan` untuk `accounts` dan `account_transfers`.
- Supabase advisor local sekarang `No issues found`.
- Supabase advisor linked production tinggal `auth_leaked_password_protection`; itu setting Supabase Auth dashboard, bukan SQL migration.
- Backend-owned table hardening mencabut direct grant `anon`/`authenticated` dari table Worker-backed; contoh verifikasi linked: `orders` punya `anon_select=false`, `authenticated_select=false`, `service_role_select=true`.

## Stop Local Stack

```powershell
npx supabase stop
```

Untuk worker/frontend yang dijalankan manual, stop terminal prosesnya.
