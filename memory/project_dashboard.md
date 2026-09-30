# Dashboard — Arsitektur & Dokumentasi

## Update 2026-09-18

Omzet dan kartu `Neto Tanpa HPP` menggunakan `/finance/sales-expenses`, sama dengan summary Keuangan dan laporan screening. Material, vendor, serta pembelian bahan baku tunai digabung; HPP dikecualikan. Laporan akuntansi dan jurnal sumber tidak diubah. Grafik arus kas tetap menggunakan `/finance/cashflow`.

> Status: SELESAI 2026-06-06 (commit f943db9)
> File utama: `frontend/index.html` — section `#page-dash`
> Mockup referensi: `design-system/dashboard-mockup.html`

---

## Layout Structure

```
[PAGE HEADER] ptitle "Dashboard" + date-pill (#dstr)

[HERO KPI ROW] .g3
  Card 1: Order Aktif  →  go('penjualan')
  Card 2: Omzet        →  go('keuangan')
  Card 3: Laba Bersih  →  go('keuangan')

[HEALTH ROW] .g3
  Card 1: Hutang Belum Lunas  →  go('pengadaan')   [async fetch]
  Card 2: Piutang Outstanding →  go('penjualan')   [dari ORDERS lokal]
  Card 3: Deadline Terlewat   →  go('deadlines')   [dari _ordOverdueSet]

[CHARTS ROW] .g-chart (3fr / 2fr)
  Left:  SVG area chart 30 hari  (#d-area-chart)
  Right: Order Pipeline list     (#d-pipeline)

[ORDER TERBARU] .card full-width  (#d-orders)
  Header .d-ord-hd + rows .d-ord-row (5 order terakhir)

[BOTTOM ROW] .g2
  Left:  Perlu Perhatian — material tanpa harga  (#d-noprice)
  Right: Data Ringkas — 4 stat rows              (#d-stats)
```

---

## Data Sources

| Widget | Sumber | Sync/Async |
|---|---|---|
| Order Aktif + mini bar | `ORDERS` in-memory | Sync |
| Order Pipeline | `ORDERS` in-memory | Sync |
| Piutang | `ORDERS` in-memory — `o._total - o._paid` | Sync |
| Deadline Terlewat | `_ordOverdueSet` (Set of order_id, diisi saat `loadOrders()`) | Sync |
| Hutang Belum Lunas | `GET /hutang` (filter status unpaid/partial) | Async |
| Omzet / Laba | `GET /finance/pl?from=&to=` | Async |
| Area chart | `GET /finance/cashflow?from=&to=` — selalu 30 hari | Async |
| Material tanpa harga | `M` in-memory filter `!m.h` | Sync |
| Data Ringkas | `CUSTOMERS`, `M`, `PRODUCTS`, `TEMPLATES` | Sync |

### Catatan `o._total` dan `o._paid`

Dihitung di `loadOrders()` (~line 8639 di index.html):
- `o._total` = sum(qty × harga_satuan per item) × (1 - diskon%)
- `o._paid`  = sum(nominal dari order_payments)

Keduanya di-attach ke setiap order object saat load awal. Tidak butuh fetch tambahan untuk piutang.

---

## JS Functions

| Fungsi | Deskripsi |
|---|---|
| `rDash()` | Entry point — render semua bagian sync, trigger async |
| `rDashMinBar()` | Render mini pipeline bar 4px di dalam hero Order Aktif card |
| `rDashPipeline()` | Render `.ps` rows di `#d-pipeline` |
| `rDashHealth()` | Render piutang + overdue dari data lokal, lalu panggil `rDashHutang()` |
| `rDashHutang()` | Async fetch `/hutang`, render ke `#d-hutang-*` |
| `rDashFinance()` | Async fetch `/finance/pl` + `/finance/cashflow`, render omzet/laba/chart |

### Period State

```js
const _dashPeriod = 'this_month'; // dikunci — picker Bulan Ini/Lalu/30 Hari sudah DIHAPUS
```

**Picker period sudah dihapus dari UI** (tidak ada lagi `.period-bar`/`setDashPeriod`) — `_dashPeriod` sekarang `const` yang selalu `'this_month'`. Alasan: tiap ganti period dulu nembak `/finance/pl` + `/finance/cashflow` (2 query berat) ke Supabase gratisan; sekarang cukup 1× fetch bulan ini saat dashboard dibuka (lihat komentar `dashboard.js:1-5`). Area chart tetap selalu 30 hari terakhir (independen dari `_dashPeriod`).

---

## CSS Classes Baru (ditambah di blok global)

| Class | Kegunaan |
|---|---|
| `.g-chart` | Grid 3fr/2fr untuk charts row |
| `.kpi-card` | Hero card — hover lift effect |
| `.kpi-val` | Angka besar (30px, weight 800, letter-spacing -1.5px) |
| `.kpi-sub` | Sub-label 11px di bawah nilai |
| `.kpi-badge` | Inline badge dengan icon (laba naik/turun) |
| `.mini-bar-wrap` | Wrapper bar pipeline mini |
| `.mini-bar` | Flex container 4px height untuk segment |
| `.mini-seg` | Satu segment warna |
| `.mini-labels` | Row label di bawah bar |
| `.mini-lbl` | Label 9px per segment |
| `.health-card` | Card health row — hover lift |
| `.hc-top` | Flex row label + badge di health card |
| `.hc-label` | Label 10px uppercase |
| `.hc-badge` | Pill badge kecil |
| `.hc-badge--danger` | Background danger-dim, color danger-soft |
| `.hc-badge--warning` | Background warning-dim, color warning |
| `.hc-val` | Angka utama health card 20px |
| `.hc-sub` | Sub-text 11px |
| `.chart-wrap` | Wrapper SVG chart (width: 100%) |
| `.spark-labels` | Label tanggal di bawah chart |
| `.pipeline` | Flex column container pipeline rows |
| `.ps` | Satu baris pipeline (dot + nama + count) |
| `.ps-left` | Flex row dot + nama |
| `.ps-dot` | Dot 8px bulat |
| `.ps-name` | Nama stage 12px |
| `.ps-count` | Angka 14px bold |
| `.d-ord-hd` | Header row tabel order |
| `.d-ord-row` | Baris tabel order — hover expand |
| `.d-st-badge` | Status badge 10px di tabel order |
| `.d-alert-row` | Baris list "Perlu Perhatian" |
| `.d-stat-row` | Baris Data Ringkas |
| `.d-stat-lbl` | Label + icon wrapper |
| `.d-stat-icon` | Kotak icon 30×30 dengan background warna |
| `.d-stat-val` | Angka 15px bold |

---

## SVG Area Chart

Chart dirender oleh `rDashFinance()` ke `<svg id="d-area-chart">`. Algoritma:

1. Ambil array `months` dari `/finance/cashflow?from=...&to=...`
2. Map tiap titik ke koordinat `(x, y)` dalam viewport 560×120
3. Bangun path smooth dengan cubic bezier: `M x0,y0 C mx,py mx,cy cx,cy ...`
4. Render: gradient fill + stroke line + dot di titik terakhir
5. Grid lines horizontal 3 baris (rgba subtle)

Jika data kosong → fallback `<text>` center "Belum ada data".

---

## Hutang Data Structure

Response dari `GET /hutang` (setelah `enrichHutangList`):
```json
{
  "id": "...",
  "status": "unpaid | partial | paid",
  "total_amount": 1500000,
  "paid_amount": 0,
  "remaining_amount": 1500000,   // computed by worker
  "suppliers": { "id": "...", "nama": "..." }
}
```

Dashboard filter: `status in ('unpaid', 'partial')`. Total = sum of `remaining_amount`.

---

## Helper `idrK()`

Format kompak untuk health card values:
```js
const idrK = (n) => {
  if (n >= 1_000_000_000) return `Rp ${(n/1e9).toFixed(1).replace('.0','').replace('.',',')} M`;
  if (n >= 1_000_000)     return `Rp ${(n/1e6).toFixed(1).replace('.',',')} jt`;
  if (n >= 1_000)         return `Rp ${(n/1e3).toFixed(0)} rb`;
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
};
```

Berbeda dari `idr()` (full format "Rp 1.234.567") dan `idrN()` (tanpa prefix).

---

## Konvensi Warna per Status Order

Dipakai konsisten di pipeline dan tabel:

| Status | Warna dot/text |
|---|---|
| draft | `#6b7280` |
| confirmed | `var(--info)` |
| in_design + design_approved | `#a78bfa` |
| in_production + quality_check | `var(--warning)` |
| ready | `var(--success-bright)` |
| done | `#10b981` |
| cancelled | `var(--danger-soft)` |

> `design_approved` di-merge ke `in_design`, `quality_check` di-merge ke `in_production` di pipeline view.

---

## Hal yang TIDAK Berubah

- Fungsi `rDash()` masih dipanggil dari navigator (saat `go('dash')`)
- Data ORDERS, M, CUSTOMERS, PRODUCTS, TEMPLATES tetap dari sumber yang sama
- `loadOrders()` tetap menghitung `o._total` dan `o._paid` — dashboard tinggal baca
- `_ordOverdueSet` tetap diisi saat `loadOrders()` — dashboard tinggal baca `.size`
- Format periode `/finance/pl?from=&to=` tidak berubah di Worker
