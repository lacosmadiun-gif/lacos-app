# Order Cost Model — Keputusan Desain & Rencana Implementasi

> Status: DIIMPLEMENTASIKAN LOKAL (2026-06-08)
> Referensi: percakapan sesi 2026-06-07 s/d 2026-06-08

---

## Latar Belakang

Lacos sering kekurangan SDM, sehingga ada 3 model produksi/bisnis yang berjalan bersamaan:

| Model | Bahan | Tenaga | Contoh |
|---|---|---|---|
| **In-house** | Lacos | Internal semua | Neonbox standar |
| **Hybrid** | Lacos | Internal + outsource per-step | Huruf timbul: bahan Lacos, cutting laser fiber ke vendor |
| **Makelar** | Vendor | Vendor (beli jadi, kasih margin) | Project besar, full dioutsource ke vendor lain |

Untuk makelar: Lacos dapat harga dari vendor → kasih margin (bukan markup) → harga jual ke klien.

---

## Keputusan: Input Lewat Calculator, Bukan Order Detail

Daripada menambah field jasa/vendor di dalam order detail, input cost model dilakukan di **modul Calculator** (`#page-calc`). Alasan:

- Calculator adalah tempat "berpikir soal biaya" — cocok untuk breakdown detail
- Order detail adalah tempat "operasional" — status, payment, checklist, timeline
- Hasil kalkulasi (HPP total) di-carry ke order sebagai snapshot
- Jasa luar yang berulang bisa disimpan sebagai bagian dari product template

---

## Scope Implementasi

### 1. Tambah section "Jasa Luar" di Calculator

Row-based input di bawah section Bahan:
- Kolom: deskripsi + nominal (flat, tidak pakai qty/satuan kompleks)
- Bisa tambah multiple baris (laser cutting, finishing, powder coat, dll)
- Mode makelar = materials dikosongkan, jasa luar diisi satu baris = harga beli vendor

Status implementasi lokal:
- `frontend/index.html` menambahkan state `calcJasaRows`, renderer `rCalcJasa()`, helper `getCalcTotals()`, dan serializer `serializeCalcItems()`.
- HPP baris bahan update langsung saat qty diketik via `updateCalcRowCost()`.
- Input `Jumlah` menentukan total HPP dan jumlah item saat membuat order.

Display output calculator:
```
HPP Bahan       Rp 820.000
HPP Jasa Luar   Rp 400.000
─────────────────────────
HPP Total       Rp 1.220.000
Margin 35%      Rp 658.000
Harga Jual      Rp 1.878.000
```

### 2. Update kalkulasi HPP

`HPP Total = HPP Bahan + HPP Jasa Luar`

Margin dan harga jual dihitung dari HPP Total (sudah include jasa).

### 3. Tombol "Buat Order" di Calculator

Saat ini calculator hanya punya "Simpan Produk". Tambah tombol **"Buat Order"** yang:
- Membuka modal order dengan HPP pre-filled dari hasil kalkulasi
- Tidak wajib simpan ke produk dulu (untuk one-off / makelar)
- HPP field di modal order bisa di-override kalau perlu

### 4. Storage: UI differentiation, bukan financial reporting

Untuk `products.items` (JSONB): tambah field `item_type: 'jasa'` pada jasa items.
- Tujuan: supaya UI bisa render section Bahan vs Jasa Luar secara terpisah
- Tidak untuk keperluan cross-module financial reporting

Untuk `order_items.tipe`: kolom sudah ada (existing values: `'produk'`, `'material'`).
- Untuk jasa items dari calculator: gunakan `tipe = 'jasa_vendor'`
- Update implementasi: migration aktif lama masih punya CHECK constraint `order_items.tipe IN ('produk','material','custom')`, jadi perlu migration kecil untuk allow `jasa_vendor`.

---

## Yang Sengaja Tidak Diimplementasi (dan Alasannya)

### Diferensiasi di financial reporting

**Keputusan: skip untuk sekarang.**

Supaya diferensiasi jasa berguna di modul keuangan, dibutuhkan:
- JOIN antara `order_items` (jasa) dan `outflow` (pembayaran ke vendor) per order
- Laporan "total outsource spend per periode" yang cross-module
- Dashboard breakdown: margin real = revenue - HPP bahan - HPP jasa

Ini over-engineering untuk skala Lacos sekarang. Modul keuangan saat ini melihat HPP sebagai satu angka — tidak query `order_items` untuk laporannya. Profit sudah akurat (pembayaran masuk - HPP total).

**Kapan ini worth dibangun:** kalau Lacos sudah butuh analisis "berapa persen dari total HPP adalah outsource cost?" secara periodik. Fondasi DB sudah siap (`item_type` di JSONB + `order_items.tipe`), tinggal bangun laporan di atasnya.

---

## Temuan DB (dari query langsung 2026-06-08)

### `products.items` — JSONB array
Komposisi produk disimpan sebagai JSONB di kolom `items`, bukan tabel join terpisah.
Struktur tiap elemen:
```json
{
  "qty": 4500,
  "mode": "auto",
  "nama": "MAG Acrylic Transparan 4x8 | 3mm",
  "satuan": "cm²",
  "snap_beli": 591928.26,
  "snap_prop": 94056.40,
  "snap_qty_beli": "1 lbr"
}
```
Field `item_type` belum ada — perlu ditambahkan saat save dari calculator.

Catatan: user sudah input jasa seperti "Jasa Fabrikasi", "Cutting CNC", "Cutting Laser CO2" sebagai manual items di JSONB — tapi belum ada tanda pembeda dari bahan.

### `order_items.tipe` — perlu migration constraint
- Nilai existing: `'produk'` (4 rows), `'material'` (1 row)
- Untuk jasa: tambah nilai `'jasa_vendor'`
- Migration lokal: `supabase/migrations/20260608163000_allow_jasa_vendor_order_items.sql`

---

## File yang Akan Diubah (saat implementasi)

| File | Scope |
|---|---|
| `frontend/index.html` | Calculator: tambah section Jasa Luar, update HPP calc, tombol Buat Order |
| `worker/modules/orders-core-handler.js` | Terima HPP pre-filled dari calculator saat POST order |
| `supabase/migrations/20260608163000_allow_jasa_vendor_order_items.sql` | Allow `order_items.tipe = 'jasa_vendor'` |

Tidak ada perubahan modul keuangan.

---

## Referensi

- Calculator saat ini: `frontend/index.html` line ~2986 (`#page-calc`)
- `products.items` JSONB: Supabase table `products`, kolom `items`
- `order_items.tipe`: kolom existing, nilai baru `'jasa_vendor'`
