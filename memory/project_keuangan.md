# Modul Keuangan — Audit & Implementasi (2026-05-20)

## Arsitektur

- **Page HTML**: `id="page-keuangan"`
- **7 Tab**: Transaksi, Akun, Rekap, Laba Rugi, Per Order, Arus Kas, Neraca
- **Period filter**: date range + shortcut (Bulan Ini, Bulan Lalu, 30 Hari, Kuartal Ini, Tahun Ini)
- **Data**: `PEMBUKUAN` array (period-filtered), `ACCOUNTS` array, `_finData` object (per tab laporan)
- **Key functions**:
  - `loadPembukuan(from, to)`, `rPembukuan()`
  - `switchKeuTab()`, `loadKeuangan()`, `rKeuangan()`
  - `rFinPL()`, `rFinRekap()`, `rFinPLOrders()`, `rFinCashFlow()`, `rFinNeraca()`
  - `loadAkun()`, `rAkun()`, `saveTransfer()`
  - `openAddInflow()`, `openAddOutflow()`
  - `exportLaporanPDF()` → `generatePdf('laporan_keuangan', data, ...)`

## Koneksi ke Modul Lain

| Event | Trigger | Tipe | Kategori | ref_id |
|---|---|---|---|---|
| Order payment | Penjualan `addOrdPay` | inflow | — | order_id |
| PO cash confirmed | Pengadaan `confirmPO` | outflow | pembelian_bahan_baku | purchase_id |
| Bayar hutang | Pengadaan `saveBayar` | outflow | bayar_hutang | hutang_id |
| HPP order done | Worker (auto) | outflow | hpp_penjualan | order_id |
| Transfer antar akun | Keuangan | — | — | tabel `account_transfers` |

## P&L Categories (Worker Engine)

- `pembelian_bahan_baku` → **SKIP** (asset purchase, bukan beban P&L)
- `bayar_hutang` → **SKIP** (liability payment, bukan beban P&L)
- `hpp_penjualan` → `bebanHPP`
- `null` (tanpa kategori) → `bebanLain`

**Hanya `bebanHPP` dan `bebanLain` yang masuk Laba Rugi.** Ini BENAR secara akuntansi.

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| K1 | CRITICAL | `openPbSnapshot` untuk `bayar_hutang` — drilldown ke PO via `openPODetail(hutang.purchase_id)` | ✅ DONE |
| K2 | HIGH | Bayar hutang & pembelian bahan baku masuk beban P&L — fix di engine.ts (sudah exclude) + frontend (hapus baris misleading Rp 0) | ✅ DONE |
| K3 | MEDIUM | Shortcut "Tahun Ini" dan "Bulan Lalu" di period filter | ✅ DONE |
| K4 | MEDIUM | Transfer antar akun edit/delete — worker: `PUT/DELETE /finance/accounts/transfers/:id`; frontend: `openEditTransfer()`, `deleteTransfer()` | ✅ DONE |
| K5 | MEDIUM | Rekap "Pengeluaran Lainnya" drilldown — klik progress bar toggle inline list transaksi | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| K6 | MEDIUM | Export Excel buku besar (tab Transaksi) |
| K7 | LOW | `deleteAkun` pakai `confirmAction()` bukan `showConfirm()` — inkonsisten |
| K8 | LOW | Tidak ada komparasi YoY |

## Batasan Yang Tidak Boleh Diubah

- **`ref_id` di `pembukuan`** — dipakai untuk drilldown; jangan ubah schema
- **`openOrdFromPembukuan(id)`** — dipanggil dari `rPembukuan` saat klik inflow
- **`generatePdf('laporan_keuangan', data, filename, fallbackFn)`** — signature tetap
- **Entry ber-ref_id protected dari delete** — hapus dari sumbernya
- **Worker `finance/handler.ts`** pakai `sub0/sub1/sub2` routing: `sub = parts.split('/')`
