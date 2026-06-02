# Modul Penjualan — Audit & Implementasi (2026-05-20)

## Arsitektur

- **File utama**: `frontend/index.html` (monolith)
- **Modules**: `frontend/modules/order-workflow.js` (STATUS_META, NEXT_MAP), `frontend/modules/orders/modal-domain.js` (computeOrderTotals), `frontend/modules/orders/render.js` (renderSummaryRows)
- **Page HTML**: `id="page-penjualan"` — tabs + `#ord-list`
- **Modal HTML**: `id="mo-ord"` — fullscreen, 720px wide
- **Key functions**: `loadOrders()`, `rOrd()`, `openAddOrder()`, `openOrd()`, `renderOrdModal()`, `advOrdStatus()`

## Fitur Yang Sudah Berjalan

- List order: tab filter (Semua/Draft/Dikonfirmasi/Design/Produksi/Selesai/Dibatalkan) + search by nomor/customer
- Buat order baru → auto draft, langsung buka modal
- Modal order: tipe (Produksi/Direct), customer autocomplete dari CUSTOMERS + **tambah pelanggan inline**, catatan, deadline, items (produk atau material), pembayaran, lampiran, riwayat timeline
- Status workflow role-aware + `cs_direct` shortcut untuk direct order (skip design/production)
- Edit item: CS bisa ubah qty **dan harga_satuan**
- Export Excel list order via SheetJS (`exportOrderExcel()`)
- Customer phone input di modal (`saveOrdTelp`)
- Deadline/target selesai input di modal (`saveOrdDeadline`)
- Finance toggle (eye icon): tampilkan HPP + margin per item — via `hasPermission('keuangan')`

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| P1 | HIGH | Direct order workflow (cs_direct) | ✅ DONE |
| P2 | HIGH | Edit item harga_satuan | ✅ DONE |
| P3 | MEDIUM | Deadline field (DB + modal input) | ✅ DONE |
| P4 | MEDIUM | Customer phone input di modal | ✅ DONE |
| P5 | MEDIUM | Tab filter Design + Produksi | ✅ DONE |
| P6 | LOW | Export Excel list order | ✅ DONE |
| P7 | LOW | Tambah pelanggan baru dari modal | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| P8 | DONE | `order_type` DB mismatch utama sudah dirapikan: create order dan tombol Produksi web memakai `design_prod`, Direct tetap `direct`. `file_prod/retail` belum menjadi pilihan UI web. |

## Batasan Yang Tidak Boleh Diubah

- **Signature `generatePdf('invoice', data, filename, fallbackFn)`** — dipakai `printNota()`
- **`ORDER_STATUS_META` & `ORDER_NEXT_MAP`** di `order-workflow.js` — dipakai Timeline juga
- **`openOrdFromPembukuan(id)` & `openOrdFromTimeline(id)`** — dipanggil dari Keuangan & Timeline
- **`_ordModalSource` flag** — `'penjualan' | 'timeline' | 'pembukuan'`
- **`harga_satuan` di order_items** — snapshot saat dibuat, independent dari harga_jual produk saat ini
