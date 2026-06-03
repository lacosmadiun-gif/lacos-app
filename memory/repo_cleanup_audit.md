# Repo Cleanup Audit

Last updated: 2026-06-03

Branch kerja: `main`  
Base terakhir sebelum audit: `c4f2452 chore: restore local supabase reset`  
Scope: repo `lacos-app`, khusus pemetaan state dan urutan cleanup. Tidak ada perubahan fitur di dokumen ini.

Update: Supabase migration history sudah direkonsiliasi di branch `chore/supabase-migration-history`. Active `supabase/migrations/` sekarang berisi history production yang match remote; legacy local-only migrations dipindah ke `supabase/local-only-migrations/`.

Update RLS: migration `20260603045412_harden_exposed_public_tables_rls.sql` sudah applied ke production untuk `products`, `product_variants`, `finishing_options`, `roles`, dan `stok_mutasi`. Migration `20260603050837_harden_newsletter_subscribers_rls.sql` juga sudah applied untuk `newsletter_subscribers`. Migration `20260603061428_harden_backend_owned_public_tables.sql` sudah applied untuk backend-owned public tables. Direct `anon`/`authenticated` table grants sudah dicabut untuk jalur Worker-backed; Worker tetap jalan lewat `service_role`. Linked advisor saat ini tidak lagi melaporkan SQL advisor warning selain setting Auth `auth_leaked_password_protection`.

Update DB cleanup: remote migration `20260603052703_fix_orders_order_type_check_constraint.sql` sudah di-fetch ke repo agar local history match production. Migration `20260603052838_drop_duplicate_task_deadline_indexes.sql` sudah applied ke production untuk menghapus duplicate indexes di `order_stage_deadlines` dan `staff_tasks`; linked advisor tidak lagi melaporkan `duplicate_index`. Migration `20260603054630_fix_update_updated_at_search_path.sql` juga sudah applied; linked advisor tidak lagi melaporkan `function_search_path_mutable`. Migration `20260603055458_fix_finance_rls_initplan.sql` sudah applied untuk mengganti policy lama `auth.role()` pada `accounts` dan `account_transfers`; linked advisor tidak lagi melaporkan `auth_rls_initplan`.

Update scope: mobile project sedang dipending. Jangan sentuh `mobile/` dalam cleanup repo saat ini kecuali project mobile dibuka lagi secara eksplisit.

## Kesimpulan Singkat

Repo ini bukan rusak total, tetapi sedang berada di state "banyak jalur kerja bercampur".

Struktur monorepo masih masuk akal:

- `landing/` untuk website publik.
- `frontend/` untuk webapp desktop.
- `worker/` untuk Cloudflare Worker API.
- `mobile/` untuk app Quasar/Capacitor.
- `supabase/` untuk local DB/dev schema.
- `memory/` untuk catatan project.

Yang membuat repo terasa berantakan adalah working tree yang belum dipisah per topik, plus beberapa artifact lokal yang sudah masuk tracking Git.

## Status Working Tree Saat Audit

Tracked modified:

- `frontend/index.html`
- `memory/project_bahan_baku.md`
- `memory/project_keuangan.md`
- `memory/project_penjualan.md`
- `supabase/local-only-migrations/202605110001_attendance.sql`
- `worker/index.js`
- `worker/modules/articles-handler.js`
- `worker/modules/contracts.js`
- `worker/modules/finance/engine.ts`
- `worker/modules/finance/handler.ts`
- `worker/modules/finance/types.ts`
- `worker/modules/http.js`
- `worker/modules/hutang-handler.js`
- `worker/modules/order-payment-handler.js`
- `worker/modules/orders-core-handler.js`
- `worker/modules/purchase-handler.js`

Untracked:

- `WEBAPP_PROOF_OF_STATE.md`
- `memory/local_dev_supabase.md`
- `memory/local_dummy_expected.md`
- `memory/project_penjualan_bugfix_plan.md`
- `memory/project_user_manager_permission_plan.md`
- `supabase/.gitignore`
- `supabase/config.toml`
- `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`
- `supabase/seed.sql`
- `worker/.dev.vars.example`

Tracked local artifacts yang perlu dibereskan terpisah:

- `.npm-cache/_cacache/tmp/probe.txt`
- `backups/supabase-fullsql/roles.sql`

Catatan: `.wrangler/` dan `logs/*.log` sudah ter-ignore, tetapi `.npm-cache/` dan `backups/` belum tercakup dengan jelas.

## Kelompok Perubahan

### 1. Documentation dan Proof of State

File:

- `WEBAPP_PROOF_OF_STATE.md`
- `memory/local_dev_supabase.md`
- `memory/local_dummy_expected.md`
- `memory/project_penjualan_bugfix_plan.md`
- `memory/project_user_manager_permission_plan.md`
- update `memory/project_bahan_baku.md`
- update `memory/project_keuangan.md`
- update `memory/project_penjualan.md`

Isi utama:

- State local webapp advanced.
- Setup local Supabase + Worker.
- Expected dummy data.
- Plan bugfix Penjualan.
- Plan RBAC/User Manager.
- Catatan debug Bahan Baku, Keuangan, Penjualan.

Risiko: rendah. Ini kandidat commit pertama karena memperjelas jejak kerja.

### 2. Supabase Local Dev

File:

- `supabase/config.toml`
- `supabase/.gitignore`
- `supabase/seed.sql`
- `supabase/local-only-migrations/202605110001_attendance.sql`
- `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`

Isi utama:

- Supabase local CLI config.
- Seed dummy `admin@local.test / password123`.
- Dummy materials, suppliers, customers, orders, finance, hutang, purchase, stock.
- Local schema besar untuk finance/order debug.
- `roles` dan `app_users` ditambahkan ke migration attendance agar local reset tidak gagal.

Risiko: tinggi jika disalahpakai ke production.

Aturan:

- `supabase/seed.sql` hanya untuk lokal.
- `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql` jangan di-apply mentah ke production.
- Untuk production, pecah menjadi migration kecil dan eksplisit sesuai delta yang benar-benar dibutuhkan.

### 3. Worker Backend Correctness

File:

- `worker/index.js`
- `worker/modules/http.js`
- `worker/modules/contracts.js`
- `worker/modules/order-payment-handler.js`
- `worker/modules/orders-core-handler.js`
- `worker/modules/finance/engine.ts`
- `worker/modules/finance/handler.ts`
- `worker/modules/finance/types.ts`
- `worker/modules/hutang-handler.js`
- `worker/modules/purchase-handler.js`
- `worker/modules/articles-handler.js`

Isi utama:

- Cookie local dev tidak memakai `Secure`; production tetap `Secure; SameSite=None`.
- `Set-Cookie` multi-header diperbaiki lewat `Headers.append`.
- Debug `fetch()` di `contracts.js` dihapus.
- Order item tidak boleh diedit setelah `done`, `cancelled`, atau `production_done`.
- Status transition guard order.
- Validasi order harus lunas sebelum `done`.
- Cancel/delete order ditolak jika stok sudah keluar.
- Stok/HPP diproses sebelum status order dipatch.
- Payment order ditautkan deterministik ke `inflow_id`.
- Hutang payment ditautkan ke `outflow_id`.
- Cashflow/P&L dibedakan antara transaksi kas nyata dan HPP order.
- HPP material proporsi dihitung dengan konversi unit.
- Purchase/goods receipt update `updated_at`.
- Article list membawa `meta_title` dan `meta_description`.
- AI article generator punya fallback Groq jika Anthropic tidak tersedia.

Risiko: tinggi. Ini menyentuh stok, pembayaran, HPP, hutang, auth cookie, dan CMS marketing.

Catatan:

- Masih ada read-then-patch untuk stok. Guard negatif sudah membantu, tetapi atomic penuh sebaiknya pindah ke RPC/Postgres function.
- Ada dead block di `orders-core-handler.js` berbentuk `if (false && ...)`; bersihkan setelah behavior utama lolos test.
- Mobile project sedang dipending; jangan masukkan regression mobile ke cleanup saat ini. Jika project mobile dibuka lagi, cek kembali endpoint order/payment/status karena Worker dipakai bersama.

### 4. Frontend Webapp Desktop

File utama:

- `frontend/index.html`

Isi utama:

- Localhost memakai `http://localhost:8787`; production tetap Worker live.
- Custom select dipindah ke body portal agar tidak terpotong modal.
- Modal stacking memakai z-index incremental.
- Modal order direstruktur menjadi summary strip dan accordion.
- HPP modal order material dimensi diperbaiki.
- Edit item dimensi mengirim ulang panjang, lebar, jumlah, dan qty.
- Payment form punya tombol `Isi Sisa`.
- Danger action order dipindah ke area risiko.
- Read-only banner untuk modal dari Timeline/Keuangan.
- Material edit menjaga field stok/timestamp lokal.
- Opname stok menolak nilai negatif dan tidak membuat mutasi jika delta 0.
- Finance tab transaksi preload akun sebelum render.
- CMS article slug berubah ke `/media/`, validasi meta title/description agar tidak berupa daftar keyword.
- Beberapa icon/emoji diganti teks.

Risiko: sedang sampai tinggi. UI-nya besar dan satu file, jadi perlu test manual dengan banyak jalur.

### 5. Cleanup Teknis

Temuan:

- `frontend/index.html` masih sangat besar, jadi perubahan kecil mudah bercampur.
- Ada mojibake/encoding seperti `cmÂ²` pada seed/diff dan beberapa memory lama.
- Ada dead block `if (false && ...)` di `worker/modules/orders-core-handler.js`.
- `.npm-cache/_cacache/tmp/probe.txt` dan `backups/supabase-fullsql/roles.sql` sudah tracked.
- `.npm-cache/` belum ada di `.gitignore`; `backups/` juga belum jelas apakah memang harus tracked.

Cleanup ini jangan dicampur dengan logic fix.

## Urutan Cleanup Yang Disarankan

1. Commit dokumentasi dulu.
   - File `memory/*` dan `WEBAPP_PROOF_OF_STATE.md`.
   - Tujuan: state project aman sebelum kode dipilah.

2. Commit local dev scaffold.
   - `supabase/config.toml`
   - `supabase/.gitignore`
   - `worker/.dev.vars.example`
   - Dokumen local Supabase jika belum ikut commit pertama.

3. Commit Supabase local dummy schema/seed.
   - `supabase/seed.sql`
   - `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`
   - `supabase/local-only-migrations/202605110001_attendance.sql`
   - Pesan commit harus jelas: local-only, bukan production migration.

4. Commit Worker infra kecil.
   - `worker/modules/http.js`
   - bagian cookie di `worker/index.js`
   - `worker/modules/contracts.js`

5. Commit payment/finance/hutang linkage.
   - `worker/modules/order-payment-handler.js`
   - `worker/modules/hutang-handler.js`
   - `worker/modules/finance/*`

6. Commit order/stock correctness.
   - `worker/modules/orders-core-handler.js`
   - lock item mutation di `worker/index.js`
   - `worker/modules/purchase-handler.js`

7. Commit frontend order modal dan material/finance UI.
   - Pecah dengan `git add -p`; jangan commit semua `frontend/index.html` sekaligus kalau masih bisa dipisah.

8. Commit CMS article SEO helper.
   - Article slug `/media/`.
   - Meta field load/save/warnings.
   - `worker/modules/articles-handler.js`.
   - AI generator change di `worker/index.js` sebaiknya commit sendiri karena bukan hanya frontend.

9. Cleanup artifact dan encoding.
   - Tambah ignore untuk `.npm-cache/`.
   - Putuskan apakah `backups/` perlu di-ignore.
   - Untrack artifact lokal dengan hati-hati.
   - Bersihkan mojibake dan dead code setelah behavior sudah aman.

10. DB security residual.
   - SQL advisor warnings sudah bersih di local; linked tinggal `auth_leaked_password_protection`, yang harus ditangani lewat Supabase Auth dashboard settings.
   - Jangan campur cleanup warning DB dengan artifact cleanup repo.

## Aturan Staging

Jangan pakai:

```powershell
git add .
```

Pakai:

```powershell
git status -sb
git diff --stat
git add -p
git diff --cached --stat
```

Untuk file besar seperti `frontend/index.html`, staging harus per hunk atau dipisah lewat commit yang sangat jelas.

## Test Wajib Sebelum Promote Webapp Advanced

Local:

- `npx supabase db reset`
- frontend local `http://localhost:8788`
- worker local `http://localhost:8787`
- login `admin@local.test / password123`

Smoke test:

- `/auth/login` dan `/auth/me`
- `/finance/accounts`
- `/pembukuan?from=2026-05-01&to=2026-05-31`
- order material proporsi sampai `done`
- order produk BOM sampai stok kepotong
- payment duplicate nominal lalu hapus salah satu
- cancel/delete sebelum stok keluar
- cancel/delete setelah stok keluar harus ditolak
- modal order dari Penjualan, Timeline, dan Keuangan
- mobile regression tidak masuk scope saat ini karena project mobile dipending

Production promote:

- Audit DB live dulu.
- Buat migration production kecil.
- Deploy Worker dulu.
- Smoke test Worker.
- Baru deploy `frontend/` ke Pages webapp.
- Jangan deploy dari root `lacos-app/`.
- Jangan apply seed ke production.

## Branching Recommendation

Pola ringan:

- `main`: production-ready.
- `repo/cleanup-state-audit`: audit state saat ini.
- `docs/state-*`: dokumentasi/proof state.
- `local-dev/supabase-*`: Supabase local tooling.
- `fix/worker-order-finance-*`: Worker correctness.
- `fix/frontend-order-modal-*`: frontend order modal.
- `chore/repo-hygiene-*`: gitignore/artifact/encoding cleanup.

Jangan push langsung ke `main` untuk cleanup besar. Gunakan branch, review diff, lalu merge saat sudah jelas.

## Next Best Step

Langkah paling aman setelah dokumen ini:

1. Tambah ignore untuk `.npm-cache/`.
2. Putuskan apakah `backups/` harus keluar dari Git.
3. Mulai pecah perubahan Worker dan frontend dengan `git add -p`, bukan `git add .`.
4. Tangani warning DB non-error di branch/migration terpisah.
