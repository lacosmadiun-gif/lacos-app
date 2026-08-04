---
name: project-tax-module
description: Desain lengkap Taxation Module Lacos — schema DB, API routes, workflow, permission roles, integrasi Coretax. Sumber: FigJam board user (2026-06-08).
metadata:
  type: project
---

# Taxation Module — Desain & Rencana Implementasi

> Status: DESAIN SELESAI DI FIGJAM, BELUM DIIMPLEMENTASI (2026-06-08)
> Sumber: FigJam board user (https://www.figma.com/board/KdNl5x5k5maXEnS3qYYZoR/)

**Why:** Lacos bekerja dengan instansi pemerintah → kewajiban pajak PPN + PPh 23 (witholding jasa).
Regulasi DJP sekarang wajib lapor via **Coretax** (sistem baru DJP 2025).

---

## Konteks Pajak Lacos (CV UMKM)

- **PPN (11% atau 12%, toggle di Pengaturan)**: kena kalau Lacos PKP atau transaksi dengan instansi yang minta faktur pajak. Rate disimpan di `settings.ppn_rate`, bisa di-switch admin lewat toggle di halaman Settings (`GET/PUT /finance/settings/ppn`) — implementasi sudah jalan (2026-08-04), terpisah dari Taxation Module besar di bawah yang masih desain.
- **PPh 23 (2%)**: dipotong oleh instansi saat bayar ke Lacos untuk jasa
- **SPT Tahunan Badan**: laporan tahunan CV ke DJP
- **Coretax**: platform baru DJP untuk e-Faktur, upload XML/Excel, validasi NPWP/NIK
- Lacos tidak wajib PKP kalau omzet < Rp 4.8M/tahun, tapi kalau kerja sama instansi biasanya diminta

---

## Permission Roles

| Role | Akses |
|---|---|
| **CS Sales** | Enable tax toggle + isi basic fields (NPWP/NIK, NTKKU, price mode, tax type) sebelum review |
| **Finance** | View payment impact dan billing proof |
| **Owner Admin** | Override, unlock period, edit settings |
| **Tax Staff** | Review, correct tax fields, export, mark canceled, lock period |

---

## Workflow

### A. Sales Order Flow (PPN)

1. CS buka Sales Order Modal
2. Tax toggle ON?
   - **No** → simpan order sebagai non-taxable (`tax_status = no_tax`)
   - **Yes** → tampilkan Tax Detail Section
3. CS isi basic tax fields: customer NPWP atau NIK, NTKKU, tax address, price mode, tax type
4. System kalkulasi DPP, PPN, total_after_tax dari `tax_settings`
5. Simpan draft order → `tax_status = draft`
6. Order confirmed atau invoice dibuat → `tax_status = need_review`
7. Tax Staff buka `/tax/sales`
8. Validasi:
   - Customer tax identity: NPWP/NIK, NTKKU, address, PKP status
   - Invoice tax fields: period, transaction_code, DPP, PPN, rounding

### B. Export & Lock Flow (Coretax upload)

1. Need correction?
   - **No** → Tax Staff mark reviewed → tambah ke export batch
   - **Yes** → Tax Staff mark correction_needed + correction note → CS/Finance fix allowed fields → kembali ke review
2. System buat `tax_export_batch` dan `tax_export_items`
3. Download file Excel atau XML (preparation file)
4. Tax Staff upload manual ke Coretax
5. Coretax result?
   - **Accepted** → mark uploaded/approved, simpan upload date + reference → Period review complete → Tax Staff lock tax period → semua tax records jadi read-only (Owner Admin bisa unlock dengan audit log)
   - **Rejected** → mark rejected + error message → CS/Finance fix allowed fields

---

## Database Schema

### New Tables (belum ada di Supabase)

#### `tax_settings`
```
tax_enabled, company_npwp, company_nttku, pkp_status,
default_ppn_rate, default_price_mode, default_transaction_code,
export_format_version
```

#### `tax_withholding` (PPh Draft Records)
```
source_type, source_id, recipient_type, recipient_id,
tax_period, object_code, dpp_amount, withhold_amount,
rate, status, notes
```

#### `tax_export_batches` (Export Center)
```
period, export_type, format, status, created_by,
uploaded_at, result_status, result_notes
```

#### `tax_export_items` (Export Center)
```
batch_id, source_type, uploaded_at, source_id,
item_status, error_message
```

#### `tax_periods` (Period Lock)
```
period, status, locked_by, locked_at,
unlocked_by, unlocked_at, unlock_reason
```

#### `audit_logs`
```
entity_type, entity_id, action,
before_json, after_json, item_status, actor_id, created_at
```

### Modified Tables (tambah kolom — perlu migration)

#### `orders` (ADD COLUMNS — Sales Tax Records)
```
tax_enabled, tax_status, tax_type, tax_period, price_mode,
dpp_amount, ppn_amount, total_after_tax, tax_transaction_code,
tax_reviewed_by, tax_reviewed_at, tax_locked_at
```
`tax_status` values: `no_tax | draft | need_review | reviewed | locked`

#### `purchase_orders` (ADD COLUMNS — Purchase Tax Records)
```
tax_enabled, source_id, input_tax_status, tax_period,
supplier_invoice_no, supplier_invoice_date, dpp_amount,
ppn_input_amount, creditable_status, reviewed_by, reviewed_at, locked_at
```

#### `customers` (ADD COLUMNS — Master Tax Identity)
```
tax_name, npwp_or_nik, nttku, tax_address,
tax_email, pkp_status, customer_tax_type
```

#### `suppliers` (ADD COLUMNS — Master Tax Identity)
```
tax_name, npwp_or_nik, nttku, tax_address,
pkp_status, default_withholding_code
```

---

## Worker API Routes

```
GET    /tax/dashboard
POST   /tax/perioda/period/batch
GET    /tax/settings
POST   /tax/perioda/period/lock
PUT    /tax/settings
GET    /tax/sales?period=&status=&customer=
PATCH  /tax/sales/{id}                        → update tax fields
POST   /tax/sales/{order}/review
POST   /tax/sales/{order}/lock
GET    /tax/purchases?period=&status=&supplier=
PATCH  /tax/purchases/{id}                    → update input tax fields
POST   /tax/purchases/{order}/review
POST   /tax/withholding
GET    /tax/withholding?period=&status=
PATCH  /tax/withholding/{id}
GET    /tax/export-batches/{id}
POST   /tax/export-batches/{id}/upload
POST   /tax/export-batches
POST   /tax/export-batches/{id}/check-result
```

---

## Backend Implementation Architecture

```
Router (complex proxy)
  → Permission Guard (role: Tax, Finance, Owner, Admin)
  → worker/tax/router/service.js (route dispatcher + validator)
  → worker/tax/router/service.js (business rules + calculations)
  → audit_log helper (write immutable changes)
```

Side effects: `orders.tax_columns`, `customers.tax_fields`

---

## Frontend Webapp Pages

| Route | Deskripsi |
|---|---|
| Sales Order Modal | Tax toggle section + Tax Detail Section |
| `/tax/dashboard` | Tax summary cards, auto-fill prompts |
| `/tax/settings` | NPWP, NTKKU, PKP, rates, transaction codes |
| `/tax/sales` | Finance: filter orders dari sales, review |
| `/tax/purchases` | Filter/receipt prep dari purchase invoices |
| `/tax/withholding` | PPh records, Excel/XML preparation |
| `/tax/exports` | Export batches, download, check Coretax result |

---

## Catatan Implementasi

- Coretax = platform DJP baru (2025) untuk e-Faktur upload via XML/Excel. Upload masih **manual** (Tax Staff upload ke portal Coretax), sistem Lacos hanya generate file.
- `audit_logs` table immutable — Tax Staff tidak bisa edit, hanya Owner Admin bisa unlock dengan trace di audit log.
- PPh 23 (withholding) ditrack terpisah di `tax_withholding` — berbeda dari PPN di `orders`.
- `purchase_orders` tabel belum ada di Supabase (yang ada: `purchases` + `goods_receipts`). Perlu konfirmasi apakah `purchase_orders` = `purchases` atau tabel baru.
