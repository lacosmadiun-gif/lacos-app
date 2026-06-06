# Modul Pengadaan — Audit & Implementasi (2026-05-20)

## Arsitektur

- **Page HTML**: `id="page-pengadaan"` — satu page berisi PO list + Hutang Dagang
- **Data**: `PURCHASES` array (PO), `HUTANG` array (hutang dagang)
- **Key functions**: `loadPurchases()`, `rPengadaan()`, `openAddPO()`, `confirmPO()`, `openGR()`, `saveGR()`, `loadHutang()`, `rHutang()`, `openBayar()`, `saveBayar()`
- **Status PO**: `draft → confirmed → partial → closed`
- **Status Hutang**: `unpaid → partial → paid`

## Fitur Yang Sudah Berjalan

**Purchase Order:**
- List PO: tabs (Semua/Draft/Confirmed/Sebagian Diterima/Selesai) + search supplier/catatan + **filter tanggal (po-from, po-to)**
- Buat PO: supplier, tipe cash/kredit, **nomor faktur supplier**, catatan, items
- Edit PO: atomic diff/patch (update existing, delete removed, insert new)
- Konfirmasi PO cash → pilih akun → outflow `pembelian_bahan_baku`
- Konfirmasi PO kredit → hutang dagang otomatis
- GR: checklist item, input qty (partial OK), **validasi over-receipt (qty ≤ qty dipesan)**
- Delete PO: pakai `showConfirm()` custom dialog

**Hutang Dagang:**
- List hutang + link ke **No. PO sumber** (clickable → buka openPODetail)
- Filter: Semua/Belum Lunas/Sebagian/Lunas
- Bayar hutang: pilih akun → outflow `bayar_hutang`

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| PO1 | HIGH | Edit PO atomic diff/patch (bukan delete-all-recreate) | ✅ DONE |
| PO2 | MEDIUM | Nomor faktur supplier di form PO | ✅ DONE |
| PO3 | MEDIUM | Hutang terhubung ke nomor PO + link klik ke detail PO | ✅ DONE |
| PO4 | MEDIUM | GR over-receipt validation | ✅ DONE |
| PO5 | MEDIUM | Filter tanggal di list PO | ✅ DONE |
| PO6 | LOW | deletePO pakai `showConfirm()` bukan native `confirm()` | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| PO7 | LOW | Export Excel untuk list PO / hutang dagang |

## Rencana Lifecycle Fix - Step 1 (2026-06-05)

Tujuan: modul Pengadaan harus memakai lifecycle eksplisit. Hard delete hanya untuk data yang belum berdampak ke stok, hutang, atau pembukuan. Setelah PO dikonfirmasi, koreksi harus memakai flow void/reversal, bukan delete permanen.

### Status Purchase Order

| Status | Arti | Operasi yang boleh |
|---|---|---|
| `draft` | PO baru, belum berdampak ke kas/hutang/stok | edit metadata, edit item, delete permanen, confirm |
| `confirmed` | PO sudah disetujui; cash sudah membuat outflow, credit sudah membuat hutang | goods receipt, void PO jika belum ada GR aktif dan belum ada pembayaran hutang |
| `partial` | Sebagian item sudah diterima dan stok sudah bertambah | goods receipt lanjutan, void GR; PO tidak boleh dihapus |
| `closed` | Semua item sudah diterima | void GR untuk koreksi; PO tidak boleh dihapus |
| `voided` | PO dibatalkan sebagai audit trail | read-only, tidak masuk PO aktif, nomor PO tidak dipakai ulang |

### Rule Hard Delete

- `DELETE /purchases/:id` hanya valid untuk `draft`.
- Delete permanen tidak boleh tersedia untuk `confirmed`, `partial`, `closed`, atau `voided`.
- Alasan: PO non-draft bisa sudah punya `outflow`, `hutang`, `goods_receipts`, `goods_receipt_items`, dan `stok_mutasi`.

### Rule Confirm

- Confirm hanya valid dari `draft` ke `confirmed`.
- PO wajib punya minimal 1 item valid dan `total_amount > 0`.
- Cash PO wajib punya `account_id`.
- Efek keuangan/hutang harus berhasil dulu sebelum status PO menjadi `confirmed`:
  - cash: buat outflow `kategori = pembelian_bahan_baku`, `ref_id = purchase_id`
  - credit: buat hutang dengan `purchase_id`
- Jika efek keuangan/hutang gagal, status PO tetap `draft`.

### Rule Edit Item dan Metadata

- Edit metadata PO dan POST/PUT/DELETE item PO hanya valid saat `draft`.
- `partial` dan `closed` tidak boleh berubah melalui edit item; koreksi stok harus lewat void GR.
- Client tidak boleh mengubah status PO ke `partial` atau `closed`; status itu hanya hasil proses GR internal.

### Rule Goods Receipt

- GR hanya valid untuk PO `confirmed` atau `partial`.
- Qty received tidak boleh melebihi sisa qty per material.
- GR menambah `materials.stok_qty` dan membuat `stok_mutasi` tipe `pembelian`.
- Void GR harus membalik stok dengan `stok_mutasi` tipe `koreksi`.
- Target berikutnya: GR sebaiknya disimpan sebagai status `voided`, bukan hard-delete, supaya audit trail tetap ada.

### Rule Void PO

- Endpoint target: `POST /purchases/:id/void`.
- PO `confirmed` cash boleh void jika belum ada GR aktif; outflow sumber PO harus direverse/dihapus lewat source flow.
- PO `confirmed` credit boleh void jika belum ada GR aktif dan hutang belum dibayar.
- PO `partial`/`closed` tidak boleh void langsung; semua GR aktif harus di-void dulu.
- Hutang yang sudah punya pembayaran tidak boleh dibatalkan langsung; perlu reversal pembayaran terlebih dahulu.

### Implikasi UI

- Tombol `Hapus` tetap hanya untuk `draft`.
- Tombol baru yang dibutuhkan: `Void PO` untuk PO non-draft yang eligible.
- PO `voided` read-only dan harus tampil jelas sebagai batal/void.
- Copy konfirmasi harus menjelaskan dampak ke outflow, hutang, dan stok.

## Lifecycle Fix - Step 2 Worker Guard (2026-06-05)

Status: dikerjakan di `worker/modules/purchase-handler.js`.

Yang sudah dikunci di Worker:

- POST/PUT/DELETE `/purchases/:id/items` hanya boleh saat PO `draft`.
- Edit metadata `PUT /purchases/:id` tanpa perubahan status hanya boleh saat PO `draft`.
- Status update dari client hanya boleh `status = confirmed`.
- Confirm hanya boleh untuk PO `draft`.
- Confirm wajib punya minimal 1 item dan total item aktual harus lebih dari 0.
- Confirm PO cash wajib `account_id`.
- Outflow cash atau hutang credit dibuat sebelum status PO diubah ke `confirmed`.
- Jika outflow/hutang gagal dibuat, status PO tetap `draft`.
- Jika patch status gagal setelah efek baru dibuat, Worker mencoba rollback outflow/hutang yang baru dibuat.

Catatan tersisa untuk step berikutnya:

- Ubah void GR agar mempertahankan audit trail receipt sebagai `voided`, bukan hard-delete.

## Lifecycle Fix - Step 3 Void PO Backend (2026-06-05)

Status: dikerjakan di Worker route pengadaan dan migration Supabase.

Yang sudah ditambahkan:

- Migration `supabase/migrations/20260605092944_add_purchase_voided_status.sql`:
  - tambah `purchases.voided_at`
  - tambah `purchases.void_reason`
  - perluas `purchases_status_check` agar menerima `voided`
- Router menerima route `POST /purchases/:id/void`.
- Endpoint void PO hanya menerima method `POST`.
- PO `draft` tetap tidak boleh di-void; draft dihapus lewat hard delete biasa.
- PO `confirmed` boleh di-void hanya jika belum ada GR aktif.
- PO `partial` dan `closed` tidak boleh void langsung; GR aktif harus di-void dulu.
- PO cash yang di-void akan menghapus outflow `pembelian_bahan_baku` sumber PO.
- PO credit yang di-void akan menghapus hutang dagang sumber PO jika belum ada pembayaran.
- Hutang dengan `paid_amount > 0` atau baris `hutang_payments` tidak boleh di-void langsung.
- Jika update status PO gagal setelah efek cash/credit dibatalkan, Worker mencoba rollback outflow/hutang yang tadi dihapus.

Validasi yang sudah dijalankan:

- `node --check worker\modules\purchase-handler.js`
- `node --check worker\modules\router-compose.js`
- `node scripts\smoke-modularization-check.mjs`

Catatan validasi:

- Sebelum local stack dinyalakan, `npx.cmd supabase migration list --local` sempat gagal karena Postgres lokal di `127.0.0.1:54322` tidak aktif.
- Pada sesi verifikasi lokal berikutnya, migration sudah diaplikasikan ke DB lokal. Migration belum diaplikasikan ke production.

## Lifecycle Fix - Step 4 Void PO UI (2026-06-05)

Status: dikerjakan di `frontend/index.html`.

Yang sudah ditambahkan:

- Status PO `voided` tampil sebagai label `Dibatalkan`.
- Tab filter PO baru: `Dibatalkan`.
- Dot-menu PO `confirmed` menampilkan action `Void PO`.
- Modal detail PO punya tombol footer `Void PO` saat PO masih `confirmed`.
- Modal detail PO menampilkan banner batal untuk PO `voided`, termasuk waktu dan alasan jika ada.
- Tombol void receipt di detail PO tidak dirender ketika PO sudah `voided`.
- Setelah void PO berhasil, UI refresh daftar PO dan Hutang Dagang.

Validasi yang sudah dijalankan:

- `node scripts\smoke-runtime-sanity.mjs`
- `node scripts\smoke-modularization-check.mjs`

Catatan tersisa untuk step berikutnya:

- Ubah void GR agar mempertahankan audit trail receipt sebagai `voided`, bukan hard-delete.

## Lifecycle Fix - Step 5 Void GR Audit Trail (2026-06-05)

Status: dikerjakan di Worker, frontend, dan migration Supabase.

Yang sudah ditambahkan:

- Migration `supabase/migrations/20260605094755_add_goods_receipt_void_metadata.sql`:
  - tambah `goods_receipts.voided_at`
  - tambah `goods_receipts.void_reason`
- `DELETE /purchases/:id/receipts/:receiptId` sekarang berperan sebagai void action, bukan hard-delete.
- Receipt hanya bisa di-void jika status masih `confirmed`.
- Receipt yang sudah `voided` idempotent dan tidak membalik stok lagi.
- Saat void GR:
  - Worker membalik `materials.stok_qty`
  - Worker mencatat `stok_mutasi` tipe `koreksi`
  - Worker patch `goods_receipts.status = voided`
  - `goods_receipt_items` tetap disimpan sebagai audit trail
- Jika update status receipt gagal setelah stok sempat dibalik, Worker mencoba rollback stok dan mutasi koreksi yang dibuat pada proses itu.
- Perhitungan remaining qty di frontend hanya menghitung receipt `confirmed`; receipt `voided` tidak lagi mengurangi sisa penerimaan.
- Detail PO menampilkan receipt `voided` dengan label `Void`, waktu void, dan alasan jika ada.

Validasi yang sudah dijalankan:

- `node --check worker\modules\purchase-handler.js`
- `node scripts\smoke-runtime-sanity.mjs`
- `node scripts\smoke-modularization-check.mjs`
- HTTP static server `http://localhost:8788/` return `200` dan HTML memuat copy audit trail GR.

Catatan validasi:

- Sebelum local stack dinyalakan, `npx.cmd supabase migration list --local` sempat gagal karena Postgres lokal di `127.0.0.1:54322` tidak aktif.
- Pada sesi verifikasi lokal berikutnya, migration sudah diaplikasikan ke DB lokal. Migration belum diaplikasikan ke production.

## Lifecycle Fix - Local E2E Verification (2026-06-05)

Status: verifikasi lokal berhasil.

Setup yang dijalankan:

- Docker Desktop dinyalakan.
- Supabase lokal dinyalakan dengan `npx.cmd supabase start`.
- Migration lokal diaplikasikan dengan `npx.cmd supabase migration up --local`:
  - `20260605092944_add_purchase_voided_status.sql`
  - `20260605094755_add_goods_receipt_void_metadata.sql`
- Dependency Worker diinstall dengan `npm.cmd install` dari folder `worker/`.
- Worker lokal dijalankan di `http://localhost:8787`.
- Frontend static server tetap berjalan di `http://localhost:8788`.

E2E run:

- Run ID: `20260605100912`
- Login dummy `admin@local.test / password123` berhasil.
- Fixture dummy yang dipakai:
  - supplier: `Supplier Akrilik Dummy`
  - material: `Akrilik Susu 3mm`
  - account: `Kas Kecil Dummy`

Skenario yang lulus:

- PO cash draft -> confirmed membuat outflow pembelian -> void PO mengubah status ke `voided` dan outflow pembelian terhapus.
- PO credit draft -> confirmed membuat hutang dagang -> void PO mengubah status ke `voided` dan hutang dagang terhapus.
- PO credit dengan hutang yang sudah punya payment ditolak saat void PO; setelah payment dibatalkan, void PO berhasil.
- PO cash confirmed -> GR menaikkan stok -> void PO ditolak selama GR aktif.
- Void GR membalik stok, mempertahankan row `goods_receipts`, mempertahankan `goods_receipt_items`, dan mengubah receipt ke status `voided`.
- Setelah semua GR aktif di-void, status PO kembali `confirmed`, active receipt menjadi 0, lalu void PO berhasil.

Catatan:

- E2E meninggalkan data test lokal dengan prefix catatan `E2E-20260605100912`.
- Migration belum diaplikasikan ke production.

## Batasan Yang Tidak Boleh Diubah

- **`nomor_purchase` auto-generated** di worker — jangan ubah format/logika
- **Outflow ref_id** dari PO confirm & bayar hutang — entry ini protected dari delete
- **`stok_mutasi` di-insert oleh worker saat GR** — frontend tidak boleh insert langsung
