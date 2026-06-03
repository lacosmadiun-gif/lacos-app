# Webapp Local Proof of State

Tanggal: 2026-06-03  
Folder: `lacos-app/`  
Scope: web-app desktop, Worker, dan Supabase DB. Landing page dan mobile tidak termasuk.

## Tujuan Dokumen

Dokumen ini dibuat sebagai proof of state lokal agar jejak kondisi `lacos-app` tidak hilang.

Konteks:

- `app.lacosindonesia.com` sempat down/404 karena Cloudflare Pages terdeploy dari output/folder yang salah.
- Live berhasil dipulihkan dengan deploy ulang dari root `frontend/`.
- Setelah itu ditemukan bahwa folder `lacos-app/` berisi versi web-app yang lebih advanced daripada source live/root saat ini.
- Versi advanced ini tidak boleh langsung dideploy parsial karena butuh Worker dan DB schema yang cocok.

## Status Singkat

`lacos-app` adalah kandidat source advanced untuk web-app desktop, tetapi belum boleh dianggap siap production tanpa audit.

Alasan:

- `lacos-app/frontend/index.html` lebih maju daripada root `frontend/index.html`.
- `lacos-app/worker` punya route dan handler yang dibutuhkan frontend advanced.
- `lacos-app/supabase` punya schema/dummy lokal yang tidak boleh langsung di-apply ke production.
- Working tree `lacos-app` saat audit masih punya modified/untracked files.

## Perbandingan Dengan Root Live Source

Saat audit:

| Layer | Root live-compatible | lacos-app advanced | Catatan |
|---|---|---|---|
| Frontend | `frontend/index.html` | `lacos-app/frontend/index.html` | lacos-app punya halaman Tugas/Deadline dan integrasi modal order |
| Worker | `worker/` | `lacos-app/worker/` | lacos-app punya task/deadline handler dan fix correctness order |
| Supabase | `supabase/` | `lacos-app/supabase/` | lacos-app punya schema lokal/dummy yang perlu dikurasi sebelum production |

Ukuran file saat audit:

- Root `frontend/index.html`: 17,561 lines
- `lacos-app/frontend/index.html`: 18,963 lines
- Root `worker/index.js`: 2,264 lines
- `lacos-app/worker/index.js`: 2,293 lines

## Fitur Advanced di lacos-app Frontend

Fitur yang ada di `lacos-app/frontend/index.html` dan belum sepenuhnya aman jika frontend dideploy sendirian:

- Sidebar `Tugas`
- Sidebar `Deadline`
- Halaman `page-tasks`
- Halaman `page-deadlines`
- Permission key baru `tasks`
- Order list overdue badge dari `/deadlines`
- Modal order fetch:
  - `/tasks?entity_type=order&entity_id=...`
  - `/orders/:id/stage-deadlines`
- Section baru di modal order:
  - Stage Deadline
  - Tugas pending
- Modal untuk create/edit task
- Modal untuk block task
- Modal untuk edit stage deadline

## Worker Dependency

Frontend advanced membutuhkan Worker advanced.

File penting:

- `worker/modules/task-handler.js`
- `worker/modules/deadline-handler.js`
- `worker/modules/router-compose.js`
- `worker/index.js`
- `worker/modules/orders-core-handler.js`
- `worker/modules/order-payment-handler.js`
- `worker/modules/purchase-handler.js`
- `worker/modules/finance/handler.ts`
- `worker/modules/finance/engine.ts`
- `worker/modules/hutang-handler.js`

Endpoint yang harus tersedia:

- `GET /tasks`
- `POST /tasks`
- `GET /tasks/:id`
- `PATCH /tasks/:id`
- `DELETE /tasks/:id`
- `POST /tasks/:id/complete`
- `POST /tasks/:id/block`
- `POST /tasks/:id/unblock`
- `GET /deadlines`
- `GET /orders/:id/stage-deadlines`
- `PATCH /orders/:id/stage-deadlines`
- `POST /orders/:id/stage-deadlines?action=complete&stage=...`

Fix Worker advanced yang perlu dipahami sebelum deploy:

- Guard transisi status order.
- Direct order tidak boleh bypass workflow sembarangan.
- Payment harus nominal positif.
- Payment disinkronkan dengan inflow lewat `order_payments.inflow_id`.
- Cancel/delete order ditolak jika stok sudah keluar.
- Stok/HPP diproses sebelum order berubah ke `production_done`.
- Rollback manual jika potong stok/mutasi gagal sebagian.
- Wajib ada foto/lampiran sebelum `production_done`.
- `revision_count` naik saat revisi.
- Item order final/done/cancelled dikunci dari perubahan.

## DB Dependency

Frontend dan Worker advanced membutuhkan schema DB yang sesuai.

Tabel/kolom minimal:

- `staff_tasks`
- `order_stage_deadlines`
- `orders.revision_count`
- `order_payments.inflow_id`

File lokal yang relevan:

- `supabase/migrations/`: production-aligned migration history fetched from the linked Supabase project.
- `supabase/migrations/20260602072327_production_webapp_advanced_delta.sql`
- `supabase/migrations/20260602103605_advanced_worker_schema_compatibility.sql`
- `supabase/migrations/20260603045412_harden_exposed_public_tables_rls.sql`
- `supabase/migrations/20260603050837_harden_newsletter_subscribers_rls.sql`
- `supabase/local-only-migrations/202605110001_attendance.sql`
- `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`
- `supabase/seed.sql`
- `supabase/config.toml`

Catatan penting:

- `supabase/seed.sql` hanya untuk lokal/dummy, jangan apply ke production.
- `supabase/local-only-migrations/` adalah archive local-only, jangan apply mentah-mentah ke production.
- Untuk production, buat migration kecil dan eksplisit berdasarkan delta yang benar-benar dibutuhkan, lalu verifikasi dengan `migration list --linked` dan `db push --linked --dry-run`.
- RLS hardening production sudah diterapkan untuk `products`, `product_variants`, `finishing_options`, `roles`, dan `stok_mutasi`: direct `anon`/`authenticated` table grants dicabut, sementara Worker tetap jalan lewat `service_role`.
- RLS hardening production juga sudah diterapkan untuk `newsletter_subscribers`; Worker `/public/newsletter` tetap lolos smoke test.
- Supabase linked advisor saat ini tidak lagi melaporkan `rls_disabled_in_public`.

## Git State Saat Audit

`lacos-app` punya repository Git sendiri.

Commit relevan terakhir:

- `ab45315` feat: Phase 2 - Task Assignment + Stage Deadline
- `4294204` fix(Phase 2.8): refresh order modal setelah save task/deadline
- `db32ce0` docs: update memory + CLAUDE.md untuk Phase 2

Saat audit, `lacos-app` masih memiliki banyak modified/untracked files.

Implikasi:

- Jangan menganggap state advanced sama dengan commit terakhir.
- Sebelum promote, tentukan apakah memakai committed state saja atau juga uncommitted local changes.
- Diff harus dilakukan per layer: frontend, Worker, Supabase.

## Cara Aman Promote ke Production

Urutan aman:

1. Audit DB production.
   - Cek apakah `staff_tasks`, `order_stage_deadlines`, `orders.revision_count`, dan `order_payments.inflow_id` sudah ada.

2. Buat migration production kecil.
   - Jangan apply seed.
   - Jangan apply dummy schema mentah-mentah.

3. Deploy Worker dulu.
   - Pastikan route task/deadline tersedia.
   - Pastikan order/payment/finance flow masih aman.

4. Smoke test Worker.
   - Login.
   - Test `/tasks`.
   - Test `/deadlines`.
   - Test `/orders/:id/stage-deadlines`.
   - Test payment order.
   - Test update status order normal.

5. Deploy frontend dari folder yang benar.
   - Jika memakai advanced source:

```powershell
cd lacos-app\frontend
wrangler pages deploy . --project-name database-app-csk
```

6. Smoke test `https://app.lacosindonesia.com`.
   - HTTP 200.
   - Title `Database App`.
   - Login admin.
   - Halaman Tugas tidak error.
   - Halaman Deadline tidak error.
   - Modal order bisa membuka section task/deadline.

## Hal Yang Tidak Boleh Dilakukan

- Jangan deploy dari root `lacos-app/`.
- Jangan deploy frontend advanced tanpa Worker advanced.
- Jangan deploy frontend advanced tanpa DB schema yang cocok.
- Jangan apply `supabase/seed.sql` ke production.
- Jangan apply schema dummy lokal mentah-mentah ke production.
- Jangan menyentuh landing page untuk scope web-app ini.
- Jangan menyentuh mobile kecuali untuk regression check endpoint Worker bersama.

## Referensi Tambahan

Dokumen root yang mencatat hal sama:

- `../memory/webapp_lacos_app_gap.md`
- `../memory/feedback_deploy_workflow.md`
- `../PROJECT_CONTEXT.md`

Dokumen lokal terkait:

- `memory/project_phase2.md`
- `memory/project_penjualan_bugfix_plan.md`
- `memory/local_dummy_expected.md`
