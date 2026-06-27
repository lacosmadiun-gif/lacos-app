# Modul Bahan Baku — Audit & Implementasi (2026-05-20)

## Arsitektur

- **Page HTML**: `id="page-database"` — tabel dengan pills filter + search
- **Data**: `M` array (materials), `S` array (suppliers) — dimuat via `loadAll()`
- **Key functions**: `rDB()`, `openAddMat()`, `doStokOpname()`, `ctxStokMutasi()`, `getStockAgeBadge()`
- **Context menu**: Edit, Riwayat Harga, Stok Opname, Riwayat Mutasi, Hapus

## Struktur Data Material (array `M`)

Field yang dipakai di frontend: `id`, `n` (nama), `j` (jenis), `s` (supplier nama), `h` (harga beli), `u` (unit), `sq` (stok qty), `sm` (stok minimum), `v1/u1`, `v2/u2` (konversi unit), `created_at`, `updated_at`

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| BB1 | MEDIUM | Stock aging pakai `created_at` → fix ke `updated_at \|\| created_at` (updated_at berubah saat stok bergerak via GR/opname) | ✅ DONE |
| BB2 | MEDIUM | Tambah summary card "Nilai Stok" (`Σ qty × harga_beli`) + card material count di atas tabel | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| BB3 | LOW | Konversi unit terbatas 2 pair (v1/u1, v2/u2 hard-coded) — butuh ubah ke array JSONB di DB |

## Catatan Implementasi BB1

`updated_at` di materials diupdate saat:
- GR (goods receipt) → Worker update `stok_qty`
- Stok Opname → frontend PUT `/materials/:id` dengan `stok_qty` baru

Tidak pakai `stok_mutasi` langsung (tabel itu guarded di Worker, frontend tidak boleh akses langsung).

## Update 2026-06-23

- BB12 DONE: Sort by stok ditambahkan ke tabel Bahan Baku. Header `Stok` menjadi sortable via `sortDB('q')`. `getSV()` handle `col === 'q'` dengan fallback `-1` untuk item null/jasa (sort ke bawah). `sortDB()` extend kolom ke `['n', 'j', 's', 'h', 'q']`.

## Batasan Yang Tidak Boleh Diubah

- **`M` array structure** — dipakai di kalkulasi produk, PO item picker, dan order item picker
- **`loadAll()`** — memuat M sekaligus; jangan pisah tanpa pertimbangan
- **`stok_mutasi` table** — guard di Worker, tidak boleh diakses langsung dari frontend

## Update Debug Lokal 2026-05-25

Selesai:

- BB4 HIGH: schema/seed lokal dilengkapi untuk `material_price_history`, `stok_mutasi`, `purchase_items`, `goods_receipts`, `goods_receipt_items`, `order_timeline`, dan kolom order item yang dipakai Worker/frontend.
- BB5 HIGH: order produk sekarang mengurangi stok material BOM saat status selesai; direct material tetap didukung.
- BB6 HIGH: stok negatif ditolak dari `/stok-mutasi` dan status order tidak berubah kalau stok BOM kurang.
- BB7 MEDIUM: UI riwayat mutasi memperbaiki hitungan stok sebelum/sesudah, unit material, dan link order.
- BB8 MEDIUM: edit material frontend tidak lagi menghapus `sq`, `sm`, `created_at`, `updated_at` lokal; supplier disimpan sebagai nama, bukan id dropdown.
- BB9 MEDIUM: emoji di label/pesan persediaan diganti teks netral.
- BB11 HIGH: HPP keuangan untuk jual material proporsi diperbaiki. Item material sekarang dihitung ke unit dasar dulu sebelum outflow HPP dicatat.

Catatan sisa:

- BB10 HIGH: update stok masih read-then-patch di Worker, belum atomic lintas request. Guard negatif sudah ada, tetapi concurrency penuh sebaiknya dipindah ke RPC/Postgres function.
