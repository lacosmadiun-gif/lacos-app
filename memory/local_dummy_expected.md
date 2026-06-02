# Local Dummy Expected Results

Scope: audit data lokal ber-prefix `AUDIT` untuk periode 2026-03-01 sampai 2026-05-25.

Catatan:
- Transaksi kas hanya inflow/outflow nyata. HPP tidak muncul sebagai outflow transaksi.
- `P&L per Order` adalah patokan utama margin/HPP order.
- `P&L aggregate` saat ini memakai inflow sebagai pendapatan, jadi DP untuk order belum selesai ikut terbaca sebagai pendapatan kas. Ini sengaja dicatat agar mudah diaudit.

## Order Audit

| Order | Status | Pendapatan | HPP | Laba Kotor | Mutasi Stok |
|---|---:|---:|---:|---:|---|
| INV-AUDIT-2026-03-MAT-001 | done | 34.200 | 15.750 | 18.450 | Akrilik -0,09 lembar |
| INV-AUDIT-2026-03-PROD-001 | done | 3.500.000 | 1.800.000 | 1.700.000 | Akrilik -0,60; LED -3 |
| INV-AUDIT-2026-03-DP-001 | confirmed | 500.000 DP | 0 di P&L per Order | - | Tidak potong stok |
| INV-AUDIT-2026-04-MAT-001 | done | 60.800 | 28.000 | 32.800 | Akrilik -0,16 lembar |
| INV-AUDIT-2026-04-PROD-001 | done | 7.000.000 | 3.600.000 | 3.400.000 | Akrilik -1,20; LED -6 |
| INV-AUDIT-2026-04-DP-001 | confirmed | 750.000 DP | 0 di P&L per Order | - | Tidak potong stok |
| INV-AUDIT-2026-05-MAT-001 | done | 95.000 | 43.750 | 51.250 | Akrilik -0,25 lembar |
| INV-AUDIT-2026-05-PROD-001 | done | 3.500.000 | 1.800.000 | 1.700.000 | Akrilik -0,60; LED -3 |
| INV-AUDIT-2026-05-DP-001 | confirmed | 1.000.000 DP | 0 di P&L per Order | - | Tidak potong stok |

## Audit Per Bulan

Angka ini hanya untuk transaksi `AUDIT`, tidak termasuk `ORD-DUMMY-*` lama.

| Bulan | Inflow Kas | Outflow Kas Nyata | HPP Done Orders | Beban Operasional | P&L Per Order Laba Kotor |
|---|---:|---:|---:|---:|---:|
| 2026-03 | 4.034.200 | 1.020.000 | 1.815.750 | 120.000 | 1.718.450 |
| 2026-04 | 7.810.800 | 1.385.000 | 3.628.000 | 150.000 | 3.432.800 |
| 2026-05 | 4.595.000 | 1.225.000 | 1.843.750 | 180.000 | 1.751.250 |

Outflow kas nyata berisi pembelian cash, pembayaran hutang, dan expense operasional. Transfer antar akun tidak dihitung sebagai outflow net.

## Hutang Audit

| PO | Total | Dibayar | Sisa | Status |
|---|---:|---:|---:|---|
| PO-AUDIT-2026-03-CREDIT-001 | 540.000 | 200.000 | 340.000 | partial |
| PO-AUDIT-2026-04-CREDIT-001 | 720.000 | 360.000 | 360.000 | partial |
| PO-AUDIT-2026-05-CREDIT-001 | 520.000 | 520.000 | 0 | paid |

Total sisa hutang audit: 700.000.

## Stok Akhir Audit

Stok awal audit:
- Akrilik Susu 3mm: 12 lembar
- LED Strip 12V: 80 meter
- Adaptor 12V 5A: 15 pcs

Mutasi audit:
- Akrilik masuk +12 lembar, keluar -2,90 lembar, akhir 21,10 lembar.
- LED masuk +70 meter, keluar -12 meter, akhir 138 meter.
- Adaptor masuk +8 pcs, akhir 23 pcs.

Expected `materials.stok_qty` setelah seed:
- Akrilik Susu 3mm: 21,10
- LED Strip 12V: 138
- Adaptor 12V 5A: 23

## Kode Yang Dipakai

- Order: `INV-AUDIT-YYYY-MM-*`
- Purchase: `PO-AUDIT-YYYY-MM-*`
- Expense: `EXP-AUDIT-YYYY-MM-OPS-001`
- Transfer: `TRF-AUDIT-YYYY-MM-001`
