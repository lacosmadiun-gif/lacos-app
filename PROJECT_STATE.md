# Project State

Last updated: 2026-06-24

This file captures the latest project state in the repo root so new agents do not need to discover it from `memory/` first.

## Perubahan Sesi 2026-06-23/24

### Auth Rate Limit Fixes (Commits f03af03, 5beb444, 916cd59)
- Rate limit countdown 5 menit setelah 5 gagal login — timer survive browser refresh via localStorage
- Countdown resume setelah `/auth/refresh` via `showLogin()` di boot
- Bug A/B/C fixed (detail di commit messages)

### Frontend Modularization + Performance Optimization (Commits 1bd86d6, 3c4df18)
- **`frontend/index.html`** bukan lagi monolith — sekarang shell document; semua logic ada di `frontend/modules/`
- **Module loader parallelized**: `loadScripts` pakai `Promise.all` bukan `for+await` sequential — hemat 52×RTT
- **CDN lazy-loading**: 11 CDN scripts (~2.2 MB) dihapus dari `<head>`, diganti `AppModuleLoader.ensureLib(url)` / `ensureCss(url)` yang load on-demand saat fitur pertama kali dipakai
- **`APP_CDN_LIBS`** global constants object di `module-manifest.js` — URL CDN terpusat
- **Route-split**: finance (11 file), pengadaan (2 file), settings (1 file) pindah ke `APP_PAGE_MODULES` → lazy-loaded hanya saat halaman dibuka
- **Preconnect hints** ditambah ke worker domain dan CDN domains
- **Lighthouse score**: 56 → 94 (FCP 4.2s→0.5s, LCP 6.8s→1.6s, TTI 6.8s→1.6s)
- `APP_MODULE_VERSION = '20260623-perf-lazy-cdn'`

### Sort by Stok pada Tabel Bahan Baku (Commit 3c4df18)
- Header `Stok` di tabel Database menjadi sortable — klik untuk sort ascending/descending
- `getSV()` menambah `if (col === 'q') return m.sq != null ? m.sq : -1` (item tanpa stok sort ke bawah)
- `sortDB()` extend kolom yang di-support: tambah `'q'`
- Header HTML: `<th class="sortable" onclick="sortDB('q')">Stok <span class="sort-arrow"></span></th>`

### Referensi Files
- `frontend/modules/module-manifest.js` — `APP_CDN_LIBS`, `APP_MODULE_SCRIPTS`, `APP_PAGE_MODULES`
- `frontend/modules/module-loader.js` — `ensureLib`, `ensureCss`, parallel loader
- `frontend/modules/README.md` — boot rules, load order, domain map

---

## Perubahan Sesi 2026-06-14: Finance Overhaul Complete ✅

### Phase 1: Critical Accounting (Commit a841f88)
- Revenue Recognition (accrual-basis): semua pembayaran → 2-1001 (Uang Muka), recognize penuh saat order done + piutang usaha (1-1200) untuk sisa
- Perpetual Inventory: purchase → Dr 1-1300 (Persediaan), order done → Dr 5-1001 HPP / Cr 1-1300 (dari order_items.hpp)
- Tax Journal Support (PKP): extend constraint untuk order_ppn + order_pph, auto-journal 2-1003 (PPN) + 1-1400 (PPh)
- Trial Balance Endpoint: GET /finance/trial-balance?from=X&to=Y (debit=kredit proof)
- Fire-and-Forget Fix: ctx.waitUntil() untuk semua journal entry creation (aman dari CF Workers kill)
- Audit Drill-Down: GET /finance/order/:id/journal-trail (trace semua journal per order)
- Migration: `20260614100000_journal_extend_tax_source_types.sql` (extend source_type constraint)

### Phase 2: Bonus Reports (Commit bd38ef2)
- Period Closing: POST /finance/close-period (auto-create closing JE, lock periode), POST /finance/reopen-period (unlock)
- General Ledger: GET /finance/general-ledger?coa_id=X (per-COA running balance)
- PL Comparative: GET /finance/pl-comparative?period1=YYYY-MM&period2=YYYY-MM (month-to-month variance)
- Cashflow Fix: exclude transfer dari gross count (tidak double-count inter-account)
- Migration: `20260614110000_create_closed_periods.sql` (GIST overlap exclusion, RLS)

### Phase 3: Inventory Audit (Commit 5d2c438)
- Inventory Reconciliation: GET /finance/inventory-reconciliation?as_of=YYYY-MM-DD (journal 1-1300 vs operational stock value)
- Per-material allocation via purchase/order journal proportional split
- Status flags: ok (<1% variance), warning (1-5% or material >5%), critical (>5% or material >10%)

### Phase 4: COGS Accuracy Fixes (Commit 368e31b)
- **C1 Fixed**: Zero-hpp items now fallback ke material cost + warning (tidak silent drop lagi)
- **C2 Fixed**: Journal & P&L report aligned gunakan same fallback logic
- **C3 Fixed**: HPP re-snapshot ke live material cost saat order done (transparent logging jika cost changed)
- All warnings returned dalam response.warnings → frontend toast notification

### Investor-Ready Features
- ✅ Accrual-basis revenue recognition (audit-ready)
- ✅ Perpetual inventory dengan COGS matching
- ✅ Trial balance proof (debit = kredit per period)
- ✅ Inventory reconciliation (journal vs operational)
- ✅ General ledger drill-down (per-akun mutasi)
- ✅ PL comparative (trend analysis)
- ✅ Period closing + lock (reproducible reports)
- ✅ COGS accuracy dengan fallback + audit warnings

### Deployment Order
1. Apply migrations (Supabase): `20260614100000` → `20260614110000`
2. Deploy worker: `wrangler deploy` dari folder `worker/`
3. **VERIFY CF Pages config** (jangan asumsi auto-deploy):
   - Check root directory = "frontend" (bukan "." atau root)
   - Check build watch paths include "frontend/**"
   - Pastikan config correct sebelum push (Pages config pernah meleset publish repo root)
4. Push frontend: `git push origin main`
5. Monitor CF Pages dashboard untuk deployment status (jangan assume instant)

### Reference
- Baca `CLAUDE.md` section "Finance Scope — ACCRUAL ACCOUNTING" untuk details
- Baca `CLAUDE.md` section "Deploy" untuk procedure & safety checks
- Baca `FINANCE_ARCHITECTURE.md` untuk technical deep-dive
- Baca `memory/project_journal_sot.md` + `memory/project_coa_doubleentry.md` untuk akuntansi context

---

## Perubahan Sesi 2026-06-12

### SPH Draft Generation
- Modal order Penjualan menambahkan tombol `Buat SPH vN` di rail action, terpisah dari `Cetak Nota`.
- SPH dibuat manual dari order saat ini, bukan otomatis saat draft dibuat.
- Setiap generate SPH menyimpan snapshot/version di tabel baru `order_documents` melalui endpoint Worker `GET/POST /orders/:id/documents`.
- Nomor dokumen dibuat Worker dengan format `SPH-{nomor_order}-V{version}` agar versi tidak bergantung pada data order terbaru.
- Visual Designer/PDF Template menambahkan tipe `sph`, sample data, variable list, icon, dan fallback template bawaan.
- Migration baru: `supabase/migrations/20260612075842_add_order_documents_for_sph.sql`.
- Scope: `frontend/index.html`, `worker/index.js`, `worker/modules/router-compose.js`, `worker/modules/order-documents-handler.js`, dan migration Supabase.
- Promotion note: apply migration terlebih dahulu, lalu deploy Worker, baru deploy/push frontend.

## Perubahan Sesi 2026-06-08

### Calculator Cost Model
- Calculator menambahkan input `Jumlah`, section `Jasa Luar`, dan ringkasan HPP terpisah: HPP Bahan, HPP Jasa, HPP Total, serta Modal Keluar.
- HPP pada baris `Daftar Bahan` sekarang update langsung saat qty diketik; tidak perlu pindah modul/page untuk memicu render ulang.
- Simpan Produk dari Calculator menyimpan bahan dengan `item_type: 'material'` dan jasa dengan `item_type: 'jasa'` di `products.items`.
- Modal Simpan Produk dari Calculator menambahkan Kategori, Model Harga, toggle Shop, dan toggle Simulator.
- Calculator menambahkan tombol `Buat Order` yang membuat draft order dari kalkulasi: satu item custom untuk harga jual, item material untuk kebutuhan stok/HPP, dan item `jasa_vendor` untuk biaya jasa luar.
- Migration baru: `supabase/migrations/20260608163000_allow_jasa_vendor_order_items.sql` untuk memperbolehkan `order_items.tipe = 'jasa_vendor'`.
- Worker stock deduction melewati item jasa di BOM produk agar jasa luar tidak dianggap material stok.
- Promotion note: apply migration sebelum frontend/Worker yang membuat `jasa_vendor` dipromote.
- Current device note: environment ini tidak punya `npm`, `npx`, `supabase`, atau `wrangler`, jadi production deploy perlu dilakukan dari device lain yang punya CLI/auth.
- Deploy from other device:
  1. Pull commit terbaru dari `main`.
  2. Apply migration `supabase/migrations/20260608163000_allow_jasa_vendor_order_items.sql` ke linked Supabase production.
  3. Deploy Worker dari folder `worker/`.
  4. Push `main` jika belum dipush agar Cloudflare Pages auto-deploy frontend.

### Pengadaan Redesign
- Halaman Pengadaan memakai KPI strip 4 kartu: Total PO, Nilai PO, Hutang Aktif, dan Total Lunas.
- Purchase Order dan Hutang Dagang dipisah menjadi section tab; keduanya tidak lagi tampil sebagai dua card bertumpuk.
- Filter status, month picker, dan search shared dipindah ke filter bar baru.
- Tabel PO menambahkan row count, nomor urut, badge tipe cash/kredit, dan action cell valid tanpa `display:flex` langsung pada `<td>`.
- Tabel Hutang menambahkan alert outstanding, row count, dan progress bar pembayaran.
- `HUTANG_STATUS` memakai CSS vars, bukan hardcoded hex, agar aman untuk dark/light mode.
- Export Pengadaan mengikuti view aktif: PO atau Hutang.
- Scope frontend-only di `frontend/index.html`; tidak ada Worker, DB schema, atau migration baru.

### Keuangan Redesign
- Halaman Keuangan memakai KPI strip 4 kartu yang selalu visible: Pemasukan, Pengeluaran, Net Bulan Ini, dan Total Saldo Akun.
- Navigasi lama 7 tab flat diganti menjadi 3 tab utama: Transaksi, Akun, dan Laporan.
- Tombol action dipindah menjadi contextual actions di kanan nav.
- Transaksi memakai filter bar satu baris: period chip, tipe chip, account dropdown, dan search.
- Laporan memakai sub-tabs: Laba Rugi, Rekap, Per Order, Arus Kas, Neraca.
- `switchKeuTab()` mengatur view utama dan `switchLaporanTab()` mengatur sub-tab laporan.
- Scope frontend-only di `frontend/index.html`; tidak ada Worker, DB schema, atau migration baru.

### Produk Redesign
- Halaman Produk memakai KPI strip 4 kartu: Total Produk, Aktif di Shop, Avg Margin, dan Kategori.
- Filter bar baru menambahkan chip kategori, grid/list toggle, dan search by nama atau SKU.
- Grid card menampilkan SKU, kategori, badge Shop/Simulator, HPP, Harga Jual, margin bar, serta action Duplikat/Edit Bahan/Detail.
- List view menampilkan kolom Kode, Kategori, Dimensi, HPP, Harga Jual, Margin, dan Status.
- Export Excel daftar produk ditambahkan via SheetJS.
- Modal edit info dan save dari Calculator menambahkan `kode_produk`.
- Duplikat produk mengosongkan SKU dan mematikan Shop/Simulator agar copy tidak langsung tampil publik.
- Migration baru: `supabase/migrations/20260608140000_add_kode_produk_kode_material.sql`.
- Worker tidak berubah; `/products` pass-through otomatis menerima field baru setelah migration.
- Promotion note: apply migration sebelum frontend yang mengirim `kode_produk` dipromote.

### Template Dokumen / Visual Designer
- Halaman Template Dokumen memakai summary/filter/list baru dan tombol Refresh + Template Baru.
- Visual Designer memakai layout full-screen tiga panel: Library, Canvas, dan Properties.
- Properties panel memakai input layout/band/page baru dengan tab Elemen/Band/Page, layer tree, data tree, undo/redo, snap, fit screen, dan save design JSON.
- Fix input angka di Visual Designer: field seperti Width, Height, Font Size, dan Snap tidak lagi terkena overlay formatter angka global yang membuat angka terlihat dobel/membayang.
- Worker `GET /pdf-templates` menambahkan metadata `has_html` dan `has_design_json` tanpa mengirim isi `html`/`design_json` ke list response.
- Scope: `frontend/index.html`, `worker/modules/pdf-templates-handler.js`; tidak ada DB schema atau migration baru.

### Timeline Label Polish
- Kolom Kanban tahap akhir memakai label `Finalisasi`, bukan `Serah Terima` atau `Serah / Pasang`.
- Status internal tetap sama: `handover_pending`, `picked_up`, `installation_scheduled`, `installation_done`; hanya copy UI frontend yang diganti.
- Penjualan tab `serah` juga tampil sebagai `Finalisasi`.
- Stage rail order detail mengganti label tahap `Kirim/Pengiriman` menjadi `Finalisasi`.
- Scope frontend-only di `frontend/index.html` dan `frontend/modules/order-workflow.js`; tidak ada DB schema atau migration baru.

## Perubahan Sesi 2026-06-07

### Timeline Finalisasi + Pemasangan
- Flow produksi tidak lagi langsung `production_done -> done`.
- Status baru: `handover_pending`, `picked_up`, `installation_scheduled`, `installation_done`.
- Flow normal: `production_done -> handover_pending -> picked_up -> done`.
- Flow pemasangan: `production_done -> handover_pending -> installation_scheduled -> installation_done -> done`.
- `done` sekarang berarti operational close, bukan syarat lunas. Order `done` yang belum lunas tetap dihitung sebagai piutang/tagihan follow-up.
- Migration baru: `20260607120000_add_handover_installation_order_statuses.sql`.
- Worker deploy diperlukan setelah migration apply; frontend auto-deploy setelah push ke `main`.

### Penjualan Redesign
- Halaman Penjualan memakai server-side pagination/filter/search/sort via `GET /orders?tab=...&page=...&limit=...`.
- Worker menyertakan `_total` dan `_paid` per order dari batch `order_items` + `order_payments`, sehingga N+1 request lama di `loadOrders()` tidak dipakai untuk tabel Penjualan.
- Frontend menjaga `ORDERS` sebagai cache global untuk dashboard/modal lama, sedangkan tabel Penjualan memakai `_ordRows` per halaman.
- Default tab Penjualan: `Aktif`; tab `Finalisasi` mencakup `handover_pending`, `picked_up`, `installation_scheduled`, `installation_done`.
- Tidak ada migration DB khusus untuk redesign Penjualan.

### Bahan Baku Redesign
- Halaman Bahan Baku memakai summary `.g4`: Total Material, Tanpa Harga, Nilai Stok, dan Stok Rendah.
- Search dipindah ke baris filter bersama pills jenis material.
- Tabel menghapus kolom `Harga Jual`; badge stok `LOW`, `Lama`, dan `Tua` digabung ke cell stok.
- Perubahan frontend-only; tidak ada Worker, DB, atau migration baru.

## Perubahan Sesi 2026-06-06 (Sesi 2)

### Checklist Per-Order + Trello Sync
- **Tugas & Deadline dihapus dari navbar** — tidak lagi muncul di sidebar, flyout nav, page title map
- **Checklist inline di order detail modal** — tiap order punya checklist section di rail, semua role bisa tambah/centang/hapus item
- **Trello sync (app → Trello, fire-and-forget)** — saat item ditambah/dicentang/dihapus, worker sync ke checklist "Checklist Tim" di Trello card order
- **Migration baru (belum di-apply ke production):** `20260606120000_staff_tasks_add_trello_fields.sql`
  - Tambah `trello_checklist_id TEXT` dan `trello_item_id TEXT` ke `staff_tasks`
  - Harus di-apply sebelum Worker deploy: `npx supabase db query --linked --file supabase/migrations/20260606120000_staff_tasks_add_trello_fields.sql`
- **Worker deploy diperlukan** setelah migration apply (`cd worker && wrangler deploy`)
- **Frontend auto-deploy** setelah push ke `main`

### Seed Data Lokal
- `supabase/seed.sql` diperbesar: +8 customers, +4 materials, +23 orders (semua kanban status), payments, inflow/outflow Juni 2026
- Jalankan `npx supabase db reset` di lokal untuk apply

### Kerugian Material
- Outflow modal baru: kategori "Kerugian Material" munculkan field material + qty rusak
- Saat save: outflow dicatat (finansial) + stok_mutasi negatif (fisik) sekaligus

### Lain-lain (sesi sebelumnya, belum terdokumentasi)
- `worker/index.js` CORS whitelist ditambah `localhost:3000` dan `localhost:8788` untuk local dev
- `worker/.dev.vars.example` tersedia; `worker/.dev.vars` gitignored, harus di-copy di device baru
- README.md section "Local Dev" ditulis lengkap (prerequisites, setup, 3 terminal, troubleshooting)
- Kanban `.kanban-col` CSS fix: `width/min-width/max-width: 288px` untuk mencegah stretch
- Worker stok error toast: truncate ke 3 item + count
- Produksi column color: `#fb923c` (bukan `var(--warning)` yang tidak bisa di-concatenate ke hex string)

## Branch And Baseline

- Current branch: `main`
- Production source branch for landing: `main`
- Last known base before cleanup audit: `4329af2 docs: record landing auto deploy workflow`
- GitHub repo: `https://github.com/lacosmadiun-gif/lacos-app`

## Landing Page State

Landing page is live and connected to GitHub auto deploy.

- Domain: `https://lacosindonesia.com`
- Cloudflare Pages project: `lacos-landing`
- Production branch: `main`
- Source folder: `landing/`
- Functional cleanup source observed in production: `8d81bb8`, deployment `https://6e50a479.lacos-landing.pages.dev`
- Doc-only pushes can create newer Pages deployment IDs without changing `landing/`
- Normal deploy: commit and push to `main`
- Manual Wrangler deploy: emergency only

SEO/indexing fixes already handled:

- Canonical fixes for `/media`, `/media/:slug`, `/shop`, and `/kontak`
- `www` to apex redirect
- Bad unit URLs such as `/pcs` redirected
- Unknown routes return `404` plus `noindex`
- Nonexistent article slugs return `404` plus `noindex`
- Googlebot receives prerendered article HTML
- Direct browser article route fixed so Google result clicks do not open a blank SPA shell
- Homepage headline updated to `Branding Dimulai dari yang Dilihat`
- Portfolio `?brand=` invalid/empty query now returns `404/noindex`

Reference: `memory/landing_seo_indexing.md`

## Webapp Pages State

Desktop webapp Pages is also connected to GitHub auto deploy.

- Domain: `https://app.lacosindonesia.com`
- Cloudflare Pages project: `database-app-csk`
- Project domains: `database-app-csk-dt8.pages.dev`, `app.lacosindonesia.com`
- Git Provider: `Yes`
- Production branch observed in latest deployments: `main`
- Functional cleanup source observed in production: `8d81bb8`, deployment `https://fa25f56a.database-app-csk-dt8.pages.dev`
- Doc-only pushes can create newer Pages deployment IDs without changing `frontend/`
- Normal Pages deploy: commit and push to `main`
- Manual Wrangler Pages deploy: emergency only

Worker is not part of this Pages auto deploy. Worker remains manually deployed via `wrangler deploy`.

## Webapp State

`lacos-app` contains a more advanced desktop webapp state than the old live-safe source.

Important:

- Do not deploy `frontend/` advanced source alone.
- Advanced frontend expects matching Worker routes and DB schema.
- Promote advanced webapp in this order: DB audit/migration, Worker deploy, Worker smoke test, push frontend to trigger Pages deploy.
- Do not deploy from repo root.
- Mobile project is currently pending. Do not include `mobile/` in cleanup or compatibility work unless the mobile project is explicitly resumed.

Reference: `WEBAPP_PROOF_OF_STATE.md`

## Production DB And Migration State

Prepared migration: `supabase/migrations/20260602072327_production_webapp_advanced_delta.sql`.

Purpose:

- Bring production DB schema up to the current advanced Worker/frontend contract.
- Keep local dummy data and `supabase/seed.sql` out of production.
- Allow Worker deploy before pushing `frontend/` to `main`, because webapp Pages auto deploys from GitHub.

Included schema:

- `orders.revision_count`
- `order_payments.inflow_id` plus FK to `inflow(id)`
- `hutang_payments.outflow_id` plus FK to `outflow(id)`
- `order_attachments` Trello/file metadata columns
- `order_stage_deadlines`
- `staff_tasks`
- Supporting indexes, service-role grants, and RLS on the new operational tables

Local validation:

- `npx.cmd supabase db reset` succeeded on 2026-06-02 with this migration included.
- `npx.cmd supabase migration list --local` shows local migration `20260602072327`.
- Read-only Worker smoke after reset passed: `/auth/login`, `/orders`, `/finance/accounts`, `/hutang`, and `/hutang/:id/payments` returned `200`; hutang payment rows include `outflow_id`.
- Later local re-reset was not rerun after the production preflight patch because Docker Desktop was not running.

Production preflight status:

- Supabase project linked locally: `bliujbwzqyhiedqmcdnl` / `Lacos Webapp`.
- Core production tables exist: `orders`, `order_payments`, `hutang_payments`, `inflow`, `outflow`, `order_attachments`, `order_stage_deadlines`, `staff_tasks`.
- Existing production delta columns: `orders.revision_count`, several `order_attachments` metadata columns.
- Missing production delta columns/constraints: `order_payments.inflow_id`, `hutang_payments.outflow_id`, attachment compatibility columns such as `trello_card_id`, `filename`, and `url`, plus the two payment FK constraints.
- `orders.revision_count` exists but was nullable in production; migration now backfills nulls, sets default `0`, and sets `not null`.
- Before migration-history reconciliation, `supabase db push --linked --dry-run` was not usable because remote migration history had many versions not present locally.
- Production DB delta was applied with `npx.cmd supabase db query --linked --file supabase/migrations/20260602072327_production_webapp_advanced_delta.sql`.
- Remote migration history was marked with `npx.cmd supabase migration repair --status applied --linked 20260602072327`.
- Post-apply verification passed:
  - `order_payments.inflow_id` exists and has FK `order_payments_inflow_id_fkey` to `inflow`.
  - `hutang_payments.outflow_id` exists and has FK `hutang_payments_outflow_id_fkey` to `outflow`.
  - `order_attachments` has compatibility columns `trello_card_id`, `filename`, and `url`.
  - `orders.revision_count` is `not null` with default `0`.
  - RLS is enabled on `order_attachments`, `order_stage_deadlines`, and `staff_tasks`.

Migration history reconciliation:

- Branch used: `chore/supabase-migration-history`.
- `npx.cmd supabase migration fetch --linked` fetched the missing remote migration files from `supabase_migrations.schema_migrations`.
- Legacy local-only migrations were moved out of active history:
  - `supabase/local-only-migrations/202605110001_attendance.sql`
  - `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`
- Active `supabase/migrations/` now matches the linked remote migration history.
- Added `20260501000000_pre_history_manual_baseline.sql` so local reset can rebuild tables that existed before remote migration history began. This baseline was marked applied in remote history with `supabase migration repair`; its SQL was not run against production.
- Added and applied `20260602103605_advanced_worker_schema_compatibility.sql` to production. It adds Worker/frontend compatibility columns (`orders.customer_telp`, `order_items.material_id`, `order_items.h`, `order_payments.tanggal`, `materials.updated_at`) and widens `purchases.nomor_purchase` to `text`.
- Added and applied `20260603045412_harden_exposed_public_tables_rls.sql` to production. It enables RLS and revokes direct `anon`/`authenticated` table privileges on `products`, `product_variants`, `finishing_options`, `roles`, and `stok_mutasi`; `service_role` remains granted because the Worker uses the service-role backend path.
- Added and applied `20260603050837_harden_newsletter_subscribers_rls.sql` to production. It creates the local-reset-compatible `newsletter_subscribers` table definition if missing, enables RLS, revokes direct `anon`/`authenticated` table privileges, and keeps `service_role` access for Worker `/public/newsletter`.
- Fetched remote migration `20260603052703_fix_orders_order_type_check_constraint.sql`; production now enforces `orders.order_type in ('design_prod', 'file_prod', 'retail', 'direct')`.
- Added and applied `20260603052838_drop_duplicate_task_deadline_indexes.sql` to production. It drops redundant compatibility indexes while keeping the original Phase 2 indexes:
  - keep `idx_order_stage_deadlines_order`, drop `order_stage_deadlines_order_idx`
  - keep `idx_staff_tasks_entity`, drop `staff_tasks_entity_idx`
  - keep `idx_staff_tasks_status_due`, drop `staff_tasks_status_idx`
- Added and applied `20260603054630_fix_update_updated_at_search_path.sql` to production. It replaces `public.update_updated_at_column()` with the same trigger body plus fixed `search_path = ''`.
- Added and applied `20260603055458_fix_finance_rls_initplan.sql` to production. It replaced deprecated `auth.role()` policies on `accounts` and `account_transfers`; the later backend-owned table hardening now keeps those tables on the Worker `service_role` path only.
- Added and applied `20260603061428_harden_backend_owned_public_tables.sql` to production. It revokes direct `anon`/`authenticated` grants from backend-owned public tables, keeps `service_role` grants, and rewrites remaining permissive `public`/`authenticated` policies to `to service_role`.
- `npx.cmd supabase migration list --linked` shows every local version matched to the same remote version.
- `npx.cmd supabase db push --linked --dry-run` returned `Remote database is up to date.` after migration `20260603061428`.
- `npx.cmd supabase db reset` now succeeds locally with the production-aligned history and local seed.
- Local post-reset smoke query returned: orders `14`, materials `3`, purchases `7`, order payments `13`, staff tasks `2`; `design_prod` orders `9`.
- Supabase local advisor no longer reports RLS disabled on `finishing_options`, `product_variants`, `products`, `roles`, or `stok_mutasi`.
- Supabase linked advisor no longer reports `rls_disabled_in_public`.
- Supabase local and linked advisors no longer report duplicate indexes on `order_stage_deadlines` or `staff_tasks`.
- Supabase local and linked advisors no longer report `function_search_path_mutable` for `update_updated_at_column`.
- Supabase local and linked advisors no longer report `auth_rls_initplan` for `accounts` or `account_transfers`.
- Supabase local advisor now returns `No issues found`.
- Supabase linked advisor now only reports `auth_leaked_password_protection`; that is a Supabase Auth dashboard setting, not a SQL migration.
- Public Worker smoke after backend-owned table hardening passed for `/public/articles`, `/public/portfolio`, `/public/catalog`, and `/public/site-settings`.
- Actual production `db push` is no longer blocked by migration-history mismatch, but still requires review plus dry-run immediately before future pushes.

Production Worker deploy status:

- Worker `db-app-worker` deployed manually with Wrangler on 2026-06-03 after source cleanup commit `8d81bb8`.
- Deployed Worker URL: `https://db-app-worker.lacosmadiun.workers.dev`
- Version ID: `d2ab637c-1ac1-4a42-83d3-a47a7c9e41bf`
- `wrangler deploy --dry-run` passed before deploy.
- Live smoke after deploy passed:
  - `GET /public/catalog`: `200`
  - `GET /public/articles`: `200`, count `15`
  - `GET /public/site-settings`: `200`
  - `GET /orders` without session: `401`
  - `OPTIONS /orders`: `204`
- Protected production business endpoint smoke passed with a real production admin session:
  - `POST /auth/login`: `200`
  - `GET /auth/me`: `200`, role `admin`, permissions `all`
  - `GET /orders`: `200`, count `0`
  - `GET /timeline-orders`: `200`, count `0`
  - `GET /finance/accounts`: `200`, count `2`
  - `GET /materials`: `200`, count `105`
  - `GET /products`: `200`, count `41`
  - `GET /purchases`: `200`, count `1`
  - `GET /hutang`: `200`, count `0`
  - `GET /tasks`: `200`, count `0`
  - `GET /deadlines`: `200`
  - `GET /pembukuan?limit=10`: `200`, count `0`
- Production currently has no orders/hutang rows, so order-detail and hutang-payment protected read smoke had no row target.
- Post-RLS-hardening smoke passed:
  - Public `GET /public/catalog`, `/public/site-settings`, and `/public/articles`: `200`
  - Public `POST /public/newsletter`: `200`; test subscriber row was deleted after smoke
  - Protected `POST /auth/login`: `200`
  - Protected `GET /auth/me`, `/products`, `/roles`, and `/stok-mutasi`: `200`
- Post-cleanup source deploy smoke on 2026-06-03 passed:
  - Public `GET /public/articles`, `/public/catalog`, and `/public/site-settings`: `200`
  - Protected `GET /orders` without session: `401`
  - CORS preflight `OPTIONS /orders` from `https://app.lacosindonesia.com`: `204`

Frontend preview smoke status:

- Cloudflare Pages preview for branch `repo/cleanup-state-audit`: `https://00bf3671.database-app-csk-dt8.pages.dev`
- Preview source: `294eeb4`
- Preview HTML fetch passed: `200`, title `Database App`, contains production Worker URL.
- Desktop headless UI smoke passed after login: app visible, dashboard visible, production data loaded, no runtime exception.
- Mobile-width headless UI smoke passed for app visibility, but desktop webapp remains cramped at narrow width; treat mobile app regression as separate from desktop Pages release.
- Preview branch origin is not in Worker CORS allowlist, so browser preview login required a CORS-disabled headless browser. Production origin `https://app.lacosindonesia.com` is the supported release origin.

Frontend production deploy status:

- Branch `repo/cleanup-state-audit` was fast-forward merged into `main`.
- Pushed `main` to GitHub at source `50cf90d`.
- Cloudflare Pages production deployment became active:
  - Project: `database-app-csk`
  - Deployment: `https://e87b9c80.database-app-csk-dt8.pages.dev`
  - Source: `50cf90d`
- Live domain smoke passed for `https://app.lacosindonesia.com`:
  - HTML fetch returned `200`, title `Database App`, production Worker URL present.
  - Headless desktop login passed: app visible, dashboard visible, production data loaded, no runtime exception.
  - Headless mobile-width visibility smoke passed, with same desktop-webapp narrow-width caveat.
  - Console included expected pre-login `401` responses for `/auth/refresh` and `/auth/me` during auth bootstrap.
- Functional cleanup deploy check on 2026-06-03:
  - `lacos-landing` production source `8d81bb8`, deployment `https://6e50a479.lacos-landing.pages.dev`
  - `database-app-csk` production source `8d81bb8`, deployment `https://fa25f56a.database-app-csk-dt8.pages.dev`
  - Custom domain smoke passed for `https://lacosindonesia.com/`, `/shop`, `/kontak`, `/media/neon-box-papan-nama-madiun`, bad unit redirect `/m%C2%B2`, and `https://app.lacosindonesia.com/`
- Doc-only update commit `5a8f09d` also triggered Pages production deployments:
  - `lacos-landing`: `https://13126623.lacos-landing.pages.dev`
  - `database-app-csk`: `https://96a03267.database-app-csk-dt8.pages.dev`
- On 2026-06-05 Asia/Jakarta, `app.lacosindonesia.com/` and `database-app-csk-dt8.pages.dev/` returned `404` while `/frontend/` returned the webapp. Diagnosis: Cloudflare Pages Git deploy was publishing repo root instead of the `frontend/` output directory. Emergency recovery deployed `frontend/` manually to `database-app-csk`, producing deployment `https://9d815683.database-app-csk-dt8.pages.dev` from local source `a6b3199`; root domain smoke returned `200`, title `Database App`, Worker URL present.
- A root `wrangler.toml` attempt with `pages_build_output_dir = "./frontend"` produced Git deployment `https://57df8323.database-app-csk-dt8.pages.dev` from source `2c3781d`, but that deployment still returned `404`; the emergency manual deployment stayed active for the custom domain. Final repo-side guard is root `_redirects` with `/* /frontend/index.html 200`, so if `database-app-csk` publishes repo root again, `/` rewrites to the webapp instead of returning 404. The ideal Cloudflare dashboard setting is still to publish the `frontend/` folder directly.

Production preflight SQL to run before applying:

```sql
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'orders',
    'order_payments',
    'hutang_payments',
    'inflow',
    'outflow',
    'order_attachments',
    'order_stage_deadlines',
    'staff_tasks'
  )
order by table_name;

select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and (table_name, column_name) in (
    ('orders', 'revision_count'),
    ('order_payments', 'inflow_id'),
    ('hutang_payments', 'outflow_id'),
    ('order_attachments', 'trello_card_id'),
    ('order_attachments', 'trello_attachment_id'),
    ('order_attachments', 'file_name'),
    ('order_attachments', 'file_size'),
    ('order_attachments', 'mime_type'),
    ('order_attachments', 'trello_url'),
    ('order_attachments', 'uploaded_by_user_id'),
    ('order_attachments', 'uploaded_by_name'),
    ('order_attachments', 'is_deleted'),
    ('order_attachments', 'filename'),
    ('order_attachments', 'url')
  )
order by table_name, column_name;

select conname, conrelid::regclass as table_name, confrelid::regclass as references_table
from pg_constraint
where contype = 'f'
  and conrelid in (
    to_regclass('public.order_payments'),
    to_regclass('public.hutang_payments')
  )
  and conname in (
    'order_payments_inflow_id_fkey',
    'hutang_payments_outflow_id_fkey'
  )
order by conname;
```

Expected preflight reading:

- Core tables `orders`, `order_payments`, `hutang_payments`, `inflow`, and `outflow` must exist before applying.
- Missing delta columns/tables are expected and are what the migration fills.
- If a core table is missing, stop and inspect production schema before applying anything.

## Recent Frontend UI Changes (2026-06-06)

### Design System Tokens (commits c58f372, 4af59f7, 76759c4)
- `design-system/colors_and_type.css` ditambah sebagai design reference
- CSS tokens diaplikasikan ke seluruh `frontend/index.html`: radius, shadow, typography, color (`--accent-grad`, `--card2`, `--success-bright`, `--danger-soft`, dll)
- Monospace font diterapkan ke elemen relevan

### Sidebar Redesign (commit 098a538 + post-commit fixes)
- Sidebar flat 18 item diganti dengan grouped navigation (Untitled UI style)
- 3 standalone item: Dashboard, Penjualan, Timeline
- 3 collapsible group: Operasional (5 item), Master Data (6 item), Marketing (4 item)
- Collapsed mode (68px): hover flyout + klik untuk pin
- Expanded mode (200px): collapsible children dengan section label style
- Flyout hover bug fixed: `onmouseenter/onmouseleave` ditambah ke flyout portal element, delay 220ms
- Arsitektur lengkap: `memory/project_sidebar.md`

### Dashboard Redesign (commit f943db9)
- 12 stat card flat diganti dengan layout baru: hero KPI row + health row + chart row + orders + bottom row
- Hero KPI: Order Aktif (+ mini pipeline bar), Omzet, Laba Bersih
- Health row: Hutang Belum Lunas (async `/hutang`), Piutang Outstanding (dari `o._total - o._paid`), Deadline Terlewat (dari `_ordOverdueSet`)
- Period picker finance: Bulan Ini / Bulan Lalu / 30 Hari (state `_dashPeriod`, `setDashPeriod()`)
- SVG area chart smooth (cubic bezier) mengganti div-bar sparkline 60px
- Order Pipeline list mengganti progress bar status breakdown
- Tabel order terbaru dengan kolom: Nomor / Pelanggan / Tipe / Tanggal / Status
- Bottom row: Perlu Perhatian (material tanpa harga) + Data Ringkas (4 stat rows dengan icon)
- Helper `idrK()` ditambah: format kompak Rp (jt/rb/M)
- CSS baru: `.g-chart`, `.kpi-card`, `.health-card`, `.hc-*`, `.mini-bar-wrap`, `.pipeline`, `.ps-*`, `.pchip`, `.period-bar`, `.d-ord-row`, `.d-stat-*`
- Mockup referensi: `design-system/dashboard-mockup.html`
- Arsitektur lengkap: `memory/project_dashboard.md`

### Webapp Deploy Workaround (aktif sejak 2026-06-05)
- GitHub auto-deploy `database-app-csk` deploy repo root, bukan subfolder `frontend/`
- Root `_redirects` (`/* /frontend/index.html 200`) mencegah 404
- **Workflow saat ini**: setelah push ke main, wajib manual deploy:
  ```powershell
  cd frontend
  wrangler pages deploy . --project-name database-app-csk --branch main
  ```
- Ideal fix (pending): set "Root directory" ke `frontend` di CF Dashboard → Pages → database-app-csk → Settings → Builds & deployments

## Current Cleanup State

The previous mixed working tree has been consolidated into focused commits. Current repo hygiene notes:

1. Documentation and proof of state
   - Root docs
   - `memory/*`
   - local proof/audit files

2. Supabase local dev
   - `supabase/config.toml`
   - `supabase/seed.sql`
   - local-only migration archive
   - local expected results

3. Worker correctness
   - auth cookie behavior
   - multi `Set-Cookie`
   - order status guards
   - payment/inflow linkage
   - hutang/outflow linkage
   - finance HPP and cashflow logic
   - purchase/stock mutation behavior

4. Frontend desktop webapp
   - order modal UX and correctness
   - material/stok UI fixes
   - finance account preload
   - CMS article SEO helper
   - modal stacking/custom select behavior

5. Repo hygiene
   - `git ls-files .npm-cache backups .wrangler logs dist node_modules` returns no tracked artifact files
   - `.gitignore` covers `.npm-cache/`, `backups/`, `.wrangler/`, logs, build output, and local env files
   - ignored local-only folders still exist in the workspace (`.wrangler/`, `logs/`, worker `node_modules/`, Supabase temp state), but they are not tracked
   - dead `if (false && ...)` order stock/HPP block was removed from `worker/modules/orders-core-handler.js`
   - landing/seed/Worker source mojibake cleanup has been handled; only historical memory notes still mention old mojibake strings
   - remaining hygiene candidates: `frontend/index.html` is still large; one earlier workstation had a user-level Git ignore permission warning outside the repo

Full audit: `memory/repo_cleanup_audit.md`

## Local Smoke Test

Latest local smoke test: 2026-06-02 on branch `chore/supabase-migration-history`.

Local stack:

- Supabase local started at `http://127.0.0.1:54321`.
- Supabase Studio started at `http://127.0.0.1:54323`.
- Worker local started at `http://127.0.0.1:8787`.
- Frontend local started at `http://localhost:8788`.
- `npx.cmd supabase db reset` succeeded.
- Active migrations now include the pre-history baseline, fetched production history, `20260602072327_production_webapp_advanced_delta.sql`, `20260602103605_advanced_worker_schema_compatibility.sql`, `20260603045412_harden_exposed_public_tables_rls.sql`, `20260603050837_harden_newsletter_subscribers_rls.sql`, `20260603052703_fix_orders_order_type_check_constraint.sql`, `20260603052838_drop_duplicate_task_deadline_indexes.sql`, `20260603054630_fix_update_updated_at_search_path.sql`, `20260603055458_fix_finance_rls_initplan.sql`, and `20260603061428_harden_backend_owned_public_tables.sql`.
- After migration-history reconciliation, `202605110001_attendance.sql` and `20260525043252_local_finance_dummy_schema.sql` live under `supabase/local-only-migrations/`, not active `supabase/migrations/`.
- Seed applied: `supabase/seed.sql`.

Static/syntax checks:

- `node --check` passed for changed Worker JS files: `worker/index.js`, `http.js`, `contracts.js`, `articles-handler.js`, `order-payment-handler.js`, `orders-core-handler.js`, `hutang-handler.js`, and `purchase-handler.js`.
- Inline script parse check for `frontend/index.html` passed: `OK scripts=22`.
- `npx tsc --noEmit` did not run because `typescript` is not a Worker dependency; `npx` tried the unrelated deprecated `tsc` package.
- Browser runtime screenshot was not captured because browser tool was unavailable and Playwright is not installed locally.

API smoke results:

- `POST /auth/login`: `200`.
- `GET /auth/me`: `200`.
- `GET /orders`: `200`, count `14`.
- `GET /orders/:id/items`: `200`, count `1`.
- `GET /orders/:id/payments`: `200`, count `0`.
- `GET /orders/:id/timeline`: `200`, count `0`.
- `GET /finance/accounts`: `200`, count `3`.
- `GET /pembukuan?from=2026-05-01&to=2026-05-31`: `200`, count `14`.
- `GET /finance/pl?from=2026-05-01&to=2026-05-31`: `200`.
- `GET /finance/pl-orders?from=2026-05-01&to=2026-05-31`: `200`, order count `4`.

Mobile-used endpoint smoke:

- `GET /timeline-orders`: `200`, count `6`.
- `GET /materials`: `200`, count `3`.
- `GET /products`: `200`, count `2`.
- `GET /purchases`: `200`, count `7`.
- `GET /finance/accounts`: `200`, count `3`.
- `GET /pembukuan?limit=30`: `200`, count `26`.

Guard/mutation smoke:

- Payment with `nominal=0` returned `422`: `Nominal pembayaran harus lebih dari 0.`
- Payment create on `ORD-DUMMY-005` returned `201` and included `inflow_id`.
- Payment delete returned `200`; payment count returned to `0`.
- Direct status jump `design_in_progress -> done` returned `422`.
- Editing item on a `done` order returned `422`: `Item tidak bisa diubah, order sudah selesai.`

Remaining post-release notes:

- Optionally run physical mobile app regression for endpoints touched by Worker changes.
- Rotate/revoke any Supabase access token or production password that was exposed during the deployment session.
- Future `supabase db push` must still be preceded by `migration list --linked` and `db push --linked --dry-run`; the history mismatch itself has been reconciled.

## Recommended Cleanup Order

1. Commit root documentation and memory documentation first.
2. Commit local dev scaffold.
3. Commit Supabase local dummy schema/seed separately and label it local-only.
4. Commit Worker infra fixes.
5. Commit payment/finance/hutang linkage.
6. Commit order/stock correctness.
7. Commit frontend order modal/material/finance UI changes.
8. Commit CMS article SEO helper.
9. Continue repo hygiene in small commits.
   - Optional: remove ignored local folders only when freeing disk space; do not commit them.
   - Remaining source cleanup candidate: large-file refactors only when useful for a real frontend task.

Use `git add -p`. Do not use `git add .`.

## Production Safety Checklist

Before production deploy:

- Confirm whether the change is landing, webapp frontend, Worker, mobile, or DB.
- For landing and webapp frontend, use GitHub auto deploy from `main`.
- For Worker changes, check mobile impact in `memory/project_mobile.md`.
- Worker deploy is still manual via Wrangler.
- For DB changes, create a production-specific migration. Do not use local seed.
- For webapp advanced frontend, verify required Worker endpoints and DB schema first.
- For cleanup commits, avoid mixing behavior changes with formatting, encoding, or artifact removal.

## Local Dev Quick Check

Expected local URLs:

- Frontend local: `http://localhost:8788`
- Worker local: `http://localhost:8787`
- Supabase API local: `http://127.0.0.1:54321`
- Supabase Studio local: `http://127.0.0.1:54323`

Expected local login:

```text
admin@local.test
password123
```

Reference: `memory/local_dev_supabase.md`
