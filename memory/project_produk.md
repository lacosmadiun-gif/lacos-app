# Modul Produk — Audit State (2026-05-20)

## Arsitektur

- **Page HTML**: `id="page-produk"` — grid/list view produk
- **Data**: `PRODUCTS` array, `PRODUCT_VARIANTS` object (per id), `FINISHING_OPTIONS` object (per id)
- **Key functions**:
  - `loadProducts()`, `rProd()`: load + render product list
  - `openProdDetail(id)`: buka modal detail produk
  - `_renderProdView()`: mode view — tampilkan HPP, harga_jual, dimensi, items, varian, finishing
  - `_renderProdEdit()`: mode edit — harga_jual editable input (must be > HPP); HPP read-only auto-calc
  - `_renderProdVarianSection()`, `_renderProdFinishingSection()`
  - `onEditHjInput()`: live validate harga_jual > hpp, tampilkan margin %
  - `_recalcEditHpp()`: auto-recalc HPP dari items saat edit bahan
  - `editProdInCalc()`: redirect ke Calculator untuk rebuild items/bahan
  - `exportProdPDF()`: `generatePdf('laporan_produk', data, fname, fallback)`

## Struktur Data PRODUCTS

```
{ id, nama, kategori, hpp (auto dari items), harga_jual (editable, must > hpp),
  items[] (bahan breakdown), lebar, tinggi, jumlah_pcs, shop_enabled, public_enabled,
  diskon, pricing_model ('area'|'pcs'), foto_url, updated_at }
```

- **HPP**: auto-calculated dari `items[]` — TIDAK bisa diedit langsung
- **harga_jual**: editable manual, disimpan ke DB, harus > hpp
- **Edit modes**: "Edit Info & Foto" vs "Edit Bahan" (redirect ke Calculator)

## Koneksi ke Order

Di `oiSearch()`: saat user pilih produk untuk ditambah ke order:
- `harga = it.harga_jual || 0`, `hpp = it.hpp || 0`
- Keduanya jadi **SNAPSHOT** di `order_items.harga_satuan` dan `order_items.hpp`
- **Implikasi**: edit harga_satuan di order (gap P2 Penjualan) = edit `order_items`, bukan `products`

## Koneksi ke Landing Page (Simulator)

- Varian dan finishing dipakai simulator neon landing page
- `shop_enabled` dan `public_enabled` mengontrol visibilitas di landing

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| PROD1 | MEDIUM | Export Excel daftar produk (SheetJS sudah ada di CDN) |
| PROD2 | MEDIUM | Tidak bisa duplicate produk — harus buat dari scratch |
| PROD3 | MEDIUM | `shop_enabled` tidak ada indicator obvious di grid view |
| PROD4 | LOW | Tidak ada sorting/filter by kategori di grid view |

## Batasan Yang Tidak Boleh Diubah

- **`hpp` di PRODUCTS**: auto-calculated dari items, jangan buat editable langsung
- **`harga_satuan` di order_items**: snapshot — independent dari harga_jual produk saat ini
- **`generatePdf('laporan_produk', data, fname, fallbackFn)`** — signature tetap
- **`PRODUCT_VARIANTS[id]` & `FINISHING_OPTIONS[id]`** — dipakai simulator landing, jangan ubah struktur
