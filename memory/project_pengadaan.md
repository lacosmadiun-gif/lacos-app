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

## Batasan Yang Tidak Boleh Diubah

- **`nomor_purchase` auto-generated** di worker — jangan ubah format/logika
- **Outflow ref_id** dari PO confirm & bayar hutang — entry ini protected dari delete
- **`stok_mutasi` di-insert oleh worker saat GR** — frontend tidak boleh insert langsung
