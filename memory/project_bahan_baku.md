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

## Batasan Yang Tidak Boleh Diubah

- **`M` array structure** — dipakai di kalkulasi produk, PO item picker, dan order item picker
- **`loadAll()`** — memuat M sekaligus; jangan pisah tanpa pertimbangan
- **`stok_mutasi` table** — guard di Worker, tidak boleh diakses langsung dari frontend
