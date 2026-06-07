# Modul Penjualan - Planning Bug Fix Code & UI/UX

Tanggal: 2026-05-25
Update terakhir: 2026-05-25

Scope: modul Penjualan webapp desktop, dampak Worker/API yang dipakai mobile, schema lokal Supabase, dan data dummy audit lokal. Semua pekerjaan harus dilakukan di lokal dulu dan tidak menyentuh Worker/DB live.

## Status Ringkas

| Fase | Status |
|---|---|
| Fase 0 — Baseline & Test Matrix | DONE |
| Fase 1.1 — Status Workflow Guard | DONE |
| Fase 1.2 — Lock Item Mutation | DONE |
| Fase 1.3 — Payment Atomic & Inflow Link | DONE |
| Fase 1.4 — Stock Reversal Policy | DONE (Opsi A: larang cancel/delete jika stok sudah keluar) |
| Fase 1.5 — HPP/Stock Atomicity | DONE |
| Fase 2.1 — Fix HPP & Margin Modal | DONE |
| Fase 2.2 — Fix Edit Item Dimensi | DONE |
| Fase 2.3 — Payment Form UX | DONE (tombol "Isi Sisa", disable guard) |
| Fase 2.4 — Status Stepper | SKIP (defer) |
| Fase 2.5 — Read-only Snapshot Banner | DONE |
| Fase 2.6 — Danger Action Separation | DONE |
| Fase 2.7 — Responsive Layout | DONE (header target diperbaiki ke `.ph`) |
| Fase 2.8 — Modal Order UX Restructure | DONE |
| Fase 2.9 — Modal Stacking / Z-Index | DONE |
| Fase 2.10 — Modal Order Dropdown Clipping | DONE |
| Fase 2.11 — Modal Order Accordion Alignment | DONE |
| Fase 3 — Schema Lokal & Dummy Data | DONE |
| Fase 4 — Cleanup Teknis | PENDING |

## Prinsip Eksekusi

- Baca dokumen memory terkait sebelum mulai edit: `project_penjualan.md`, `project_mobile.md`, `local_dev_supabase.md`, dan `local_dummy_expected.md`.
- Jangan deploy atau mengubah resource production.
- Jika menyentuh Worker endpoint order, cek dampak mobile karena mobile memakai endpoint yang sama.
- Prioritaskan bug yang bisa merusak stok, pembayaran, HPP, dan laporan keuangan.
- Setelah tiap fase, lakukan test dummy lokal dengan order material proporsi, order produk BOM, DP/pelunasan, cancel/delete, dan laporan keuangan Per Order.

## Target Akhir

- Alur Penjualan tidak bisa menghasilkan stok atau keuangan yang tidak sinkron.
- HPP dan margin di UI modal order konsisten dengan laporan `P&L per Order`.
- Status workflow tidak bisa dibypass dari API.
- Item/payment tidak bisa diedit sembarangan setelah order final.
- UI Penjualan lebih jelas untuk CS: status, item, pembayaran, stok/HPP, dan danger action.
- Local dummy DB cukup lengkap untuk test end-to-end tanpa menyentuh live.

## Fase 0 - Baseline & Test Matrix [DONE]

Tujuan: punya patokan sebelum fix.

- Catat kondisi seed lokal terbaru.
- Siapkan daftar order dummy yang wajib dites:
  - Material proporsi done.
  - Produk BOM done.
  - Order confirmed dengan DP saja.
  - Order dengan dua payment nominal sama.
  - Order direct.
  - Order produksi full timeline.
  - Order cancel sebelum stok keluar.
  - Order cancel/delete setelah stok keluar, untuk menentukan expected behavior.
- Endpoint yang perlu dicek:
  - `GET /orders`
  - `POST /orders`
  - `PUT /orders/:id`
  - `GET/POST/PUT/DELETE /orders/:id/items`
  - `GET/POST/DELETE /orders/:id/payments`
  - `GET /orders/:id/timeline`
  - `GET/POST/DELETE /orders/:id/attachments`
  - `GET /finance/pl-orders`
  - `GET /pembukuan`

Deliverable:
- Catatan hasil baseline lokal, termasuk mismatch angka HPP UI vs backend jika ada.

## Fase 1 - Data Correctness Backend

Prioritas tertinggi karena ini menjaga stok dan keuangan.

### 1.1 Status Workflow Guard [DONE]

Masalah:
- `PUT /orders/:id` bisa langsung mengubah status ke status apa pun.
- Frontend punya guard, tapi API/mobile bisa bypass.

Implementasi:
- Tambah `VALID_TRANSITIONS` map di `worker/modules/orders-core-handler.js` (setelah `STATUS_ACTIONS`).
- Pre-flight: pre-confirmed cek minimal 1 item; pre-done cek totalPaid >= totalOrder.
- Pre-cancel: cek `stok_mutasi` — jika ada record keluar untuk order ini, tolak.
- DELETE order: sama, cek `stok_mutasi` sebelum izinkan hapus.

File yang diubah:
- `worker/modules/orders-core-handler.js`

Risiko mobile:
- Mobile `PUT /orders/:id` untuk update status sekarang ikut divalidasi. Pesan error sudah jelas (Bahasa Indonesia).

### 1.2 Lock Item Mutation Pada Order Final [DONE]

Masalah:
- `/orders/:id/items` masih raw CRUD.
- Item bisa diedit/dihapus setelah order `done` atau `cancelled`.

Implementasi:
- Di fungsi legacy `handleOrderItems` di `worker/index.js`, tambah cek status sebelum non-GET.
- Status `done` dan `cancelled` → tolak dengan 422.
- Draft tetap bebas diedit.

File yang diubah:
- `worker/index.js`

### 1.3 Payment Atomic & Link Ke Inflow [DONE]

Masalah:
- Payment dibuat dulu, inflow dibuat async. Jika inflow gagal, data keuangan tidak sinkron.
- Delete payment hapus inflow berdasarkan `ref_id + nominal`, rawan salah saat nominal sama.

Implementasi:
- Validasi `nominal > 0` di POST payment.
- POST payment sekarang synchronous: insert `order_payments` -> insert `inflow` -> patch `order_payments.inflow_id`.
- Jika insert inflow atau patch `inflow_id` gagal, payment/inflow yang sudah dibuat dihapus kembali.
- DELETE payment sekarang menghapus inflow berdasarkan `inflow_id`. Fallback lama `ref_id + nominal` masih ada hanya untuk data legacy tanpa `inflow_id`.
- Kolom `order_payments.inflow_id uuid REFERENCES inflow(id)` sudah ditambah ke migration lokal.
- Seed sudah UPDATE `inflow_id` via subquery join `(ref_id=order_id, nominal=nominal)`.

Catatan:
- `account_id` belum diwajibkan agar mobile tidak patah. Keputusan account wajib/default akun kas masih bisa dibuat di fase berikutnya.

File yang diubah:
- `worker/modules/order-payment-handler.js`
- `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`
- `supabase/seed.sql`

### 1.4 Stock Reversal Policy [DONE]

Keputusan: Opsi A — larang cancel/delete setelah stok keluar.

Implementasi:
- Di `PUT /orders/:id` (status → cancelled): fetch `stok_mutasi?ref_id=eq.{orderId}`, jika ada → 422 dengan pesan jelas.
- Di `DELETE /orders/:id`: cek yang sama sebelum hapus.
- Direct-only transition guard diperketat: `confirmed -> done` hanya valid untuk `order_type = direct`.

File yang diubah:
- `worker/modules/orders-core-handler.js`

### 1.5 HPP/Stock Update Atomicity [DONE]

Masalah:
- Status bisa berubah dulu, lalu stock deduction gagal sebagian.

Implementasi:
- Pindahkan `deductStockNeeds()` call ke SEBELUM `PATCH /orders/:id` (bukan sesudah).
- Jika `warnings.length > 0` → fail hard, jangan lanjut ke PATCH.
- Tambah rollback manual: jika stok material sudah ter-patch tapi insert `stok_mutasi` gagal, stok dikembalikan dan mutasi yang sudah sukses sebelumnya dihapus.

File yang diubah:
- `worker/modules/orders-core-handler.js`

## Fase 2 - UI/UX Correctness

### 2.1 Fix HPP & Margin Di Modal Order [DONE]

Masalah:
- Modal menghitung HPP `qty * hpp`, salah untuk material proporsi.

Implementasi:
- Tambah `computeItemHppAmt(it)` di dalam scope `renderOrdModal` di `frontend/index.html`.
- Untuk material dimensi: konversi qty dari display unit ke base unit pakai `mat.v1/u1` (replikasi `convertQtyToBase` dari `finance/engine.ts`).
- Pakai `computeItemHppAmt` di view row, edit row, dan `totalHpp` sum.

File yang diubah:
- `frontend/index.html`

### 2.2 Fix Edit Item Dimensi [DONE]

Masalah:
- Edit item dimensi kirim `qty` tanpa recompute luas total dari panjang/lebar/jumlah.

Implementasi:
- Edit row untuk item dimensi: tampilkan input `ei-p-{id}` dan `ei-l-{id}` (editable).
- `saveEditOrdItem`: deteksi `isDimItem = !!(it.panjang && it.lebar)`, hitung `qty = p * l * jumlah`, kirim `panjang`, `lebar`, `jumlah`, dan `qty` ke API.

File yang diubah:
- `frontend/index.html`

### 2.3 Payment Form UX [DONE]

Masalah:
- Tombol isi sisa hanya icon.
- Nominal bisa lebih dari sisa dari sisi UI.

Implementasi:
- Ganti icon-only menjadi `<button ...>Isi Sisa</button>`.
- Warning jika melebihi sisa sudah ada.

File yang diubah:
- `frontend/index.html`

### 2.4 Status Stepper Di Modal Order [SKIP]

Defer — tidak blocking untuk MVP fix.

### 2.5 Read-only Snapshot State [DONE]

Masalah:
- Tidak ada label mode baca.

Implementasi:
- Banner biru kecil di atas modal body saat `isTimelineSnapshot` atau `_ordModalSource === 'pembukuan'`.
- Copy: "Mode baca dari Timeline — perubahan tidak akan disimpan" / "Mode baca dari Keuangan".

File yang diubah:
- `frontend/index.html`

### 2.6 Danger Action Separation [DONE]

Implementasi:
- Hapus double-toast di catch block `advOrdStatus` dan `delOrder` (karena `api()` sudah toast sendiri).
- Danger action dipindah dari footer sticky modal ke section khusus "Area Risiko" di body modal.
- Confirm copy untuk cancel/delete menjelaskan dampak stok, pembayaran, dan transaksi kas.

File yang diubah:
- `frontend/index.html`

### 2.7 Responsive Layout Penjualan [DONE]

Implementasi:
- `#ord-tabs { overflow-x: auto; scrollbar-width: none; }`
- `@media (max-width: 800px)`: modal near-fullscreen dan header Penjualan wrap dengan target `.ph`.

File yang diubah:
- `frontend/index.html`

### 2.8 Modal Order UX Restructure [DONE]

Implementasi:
- Tambah summary strip di atas modal order: Total, Terbayar, Sisa, Status + tipe order.
- Section modal dibungkus menjadi accordion: Detail Order, Item, Pembayaran, Proses & Lampiran, Riwayat.
- Detail penting tetap terbuka default; section pendukung bisa dibuka saat dibutuhkan.
- Footer tetap hanya untuk close/back dan action status; danger action tetap di "Area Risiko" body modal.

File yang diubah:
- `frontend/index.html`

### 2.9 Modal Stacking / Z-Index [DONE]

Masalah:
- Beberapa modal/overlay punya z-index berbeda (`999`, `1050`, `1100`, `1200`) dan bisa saling menutup saat dibuka berurutan.

Implementasi:
- `oModal(id)` sekarang memberi z-index incremental dari `MODAL_BASE_Z`, sehingga modal terakhir selalu tampil paling atas.
- `cModal(id)` reset counter saat semua overlay sudah tertutup.
- Media picker CMS yang sebelumnya membuka modal via `classList.add('on')` dipindah ke `oModal()` agar ikut stack manager.

File yang diubah:
- `frontend/index.html`

### 2.10 Modal Order Dropdown Clipping [DONE]

Masalah:
- Dropdown item/customer di modal order bisa terpotong karena berada di dalam accordion yang memakai `overflow:hidden`.

Implementasi:
- Accordion order yang sedang terbuka memakai `overflow: visible`.
- Dropdown `.mc-dd` di dalam `#mo-ord` diberi z-index lebih tinggi dari modal stack agar tidak ketutup layer modal.

File yang diubah:
- `frontend/index.html`

### 2.11 Modal Order Accordion Alignment [DONE]

Masalah:
- Metadata accordion seperti nama pelanggan/total item terlihat jatuh ke tengah, kurang rapi saat section collapse.

Implementasi:
- Header accordion dibuat konsisten: judul rata kiri, metadata rata kanan, ikon plus/minus paling kanan.

File yang diubah:
- `frontend/index.html`

## Fase 3 - Schema Lokal & Dummy Data [DONE]

Yang dulu ditambahkan ke legacy local-only file `supabase/local-only-migrations/20260525043252_local_finance_dummy_schema.sql`:
- `orders.revision_count integer NOT NULL DEFAULT 0`
- `order_payments.inflow_id uuid REFERENCES inflow(id) ON DELETE SET NULL`
- `CREATE TABLE order_attachments` dengan field yang dipakai Worker: `file_name`, `file_size`, `mime_type`, `trello_url`, `uploaded_by_user_id`, `uploaded_by_name`, `is_deleted`, plus legacy `filename/url`
- `CREATE TABLE order_stage_deadlines` (id, order_id, stage check('design','production','delivery'), due_at, warning_at, completed_at, unique(order_id,stage))
- `CREATE TABLE staff_tasks` (id, entity_type, entity_id, title, assigned_role, assigned_user_id, status check, priority check, due_at, blocked_reason)
- Index dan GRANT refresh

Yang ditambahkan ke `supabase/seed.sql`:
- UPDATE `order_payments.inflow_id` via subquery join `(ref_id=order_id, nominal=nominal)`
- ORD-DUMMY-005: order revisi `revision_count=1`, status `design_in_progress`
- `order_stage_deadlines` untuk ORD-DUMMY-002: design (completed), production (aktif, due 2026-05-29)
- `staff_tasks` untuk ORD-DUMMY-002: 2 task (in_progress + todo)
- `order_attachments` untuk ORD-DUMMY-001: 2 attachment dummy

Apply lokal:
```powershell
npx supabase db reset
```

## Fase 4 - Cleanup Teknis [PARTIAL]

Sudah dibersihkan:
- Dead block HPP/stok di `worker/modules/orders-core-handler.js`.
- Mojibake runtime/source di landing, seed, dan Worker unit normalizer.

Masih kandidat:
- Evaluasi apakah `frontend/modules/orders/modal-domain.js` dan `frontend/modules/orders/render.js` masih perlu dipertahankan atau bisa dipadatkan. Catatan terakhir: keduanya masih dipanggil dari `frontend/index.html`.

File kandidat:
- `frontend/index.html`
- `frontend/modules/orders/*.js`

## Sisa Yang Perlu Dikonfirmasi / Dikerjakan

1. **Fase 4** — audit modul frontend order jika ada task frontend berikutnya.
2. **Payment account policy** — putuskan account_id wajib atau default akun kas utama, termasuk dampak mobile.
3. **Deploy** — Setelah test lokal OK, deploy Worker + Frontend ke production.

## Catatan Keputusan Final

- Cancel/delete setelah stok keluar: **Opsi A** (larang langsung, minta flow koreksi manual).
- Payment mobile: belum diputuskan apakah account_id wajib atau boleh default.
- Order type DB constraint: `design_prod / file_prod / retail / direct`. UI modal hanya expose `design_prod` (Produksi) dan `direct` — `file_prod`/`retail` tidak bisa dipilih dari frontend.
- Order `done` tidak menerima payment tambahan — dikunci via status guard.

## Regression Test Wajib

Setelah fix, jalankan di lokal:

1. Login lokal `admin@local.test`.
2. Buat order material proporsi:
   - input panjang/lebar/jumlah
   - confirm sampai done
   - cek stok keluar
   - cek payment masuk inflow
   - cek `P&L per Order`
   - cek HPP modal sama dengan laporan
3. Buat order produk BOM:
   - cek stok semua material BOM keluar
   - cek HPP/laba
4. Buat order DP saja:
   - status confirmed
   - cek tidak masuk `P&L per Order` done
   - cek inflow DP tetap ada di transaksi kas
5. Payment duplicate nominal:
   - tambah dua payment nominal sama
   - hapus salah satu
   - cek inflow yang benar terhapus
6. Coba bypass API:
   - langsung status `done` tanpa lunas harus ditolak
   - edit item order done harus ditolak
   - payment negatif/zero harus ditolak
7. Cancel/delete:
   - sebelum stok keluar boleh sesuai aturan
   - setelah stok keluar harus ditolak (Opsi A)
8. UI responsive:
   - desktop lebar
   - tablet/narrow viewport
   - modal order tidak overlap
