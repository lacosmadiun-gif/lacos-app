# Lacos Mobile App — Project Memory

> Dibuat: 2026-05-21. Baca ini sebelum menyentuh folder `mobile/`.

---

## 1. Gambaran Umum

Mobile PWA + Android APK untuk staff Lacos Indonesia (printing/signage, Madiun).  
**Bukan untuk customer** — hanya internal staff.  
Framework: **Quasar v2 (Vue 3 + Composition API) + Capacitor v7**.  
Backend sama persis dengan webapp desktop — Worker yang sama, Supabase yang sama. **Tidak ada perubahan Worker untuk mobile** (kecuali CORS fix awal).

Folder project: `mobile/` di root repo.

---

## 2. Tech Stack

| | |
|---|---|
| Framework | Quasar v2 (`@quasar/app-vite 2.4.1`) |
| UI | Vue 3 Composition API (`<script setup>`) |
| State | Pinia |
| Mobile | Capacitor v7 |
| Build | `quasar build -m capacitor -T android` |
| Dev | `quasar dev` (browser) / `quasar dev -m capacitor -T android` (HP) |

---

## 3. Konfigurasi Kritis

### capacitor.config.ts
```ts
appId: 'com.lacosmadiun.mobile'
appName: 'Lacos'
webDir: 'dist/capacitor'
server: { androidScheme: 'https' }  // → request sebagai https://localhost
```

### CORS di Worker
Sudah ditambahkan ke `ALLOWED_ORIGINS` di `worker/index.js`:
```js
'https://localhost',       // Capacitor Android
'capacitor://localhost',   // Capacitor iOS (precaution)
'http://localhost:9000',   // quasar dev
'http://localhost:9001',   // quasar dev alt port
```

### WORKER_URL
```js
const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';
```
Didefinisikan hardcode di setiap file yang butuh raw fetch (untuk FormData/upload).

---

## 4. Auth Flow

Sama dengan desktop:
1. App start → `GET /auth/me` dengan `credentials: 'include'`
2. Gagal (401) → `POST /auth/refresh` → `GET /auth/me` lagi
3. Tetap gagal → redirect ke `/login`
4. Sukses → `useAuthStore().setUser(data)` → load app

Cookie: `access_token` (8h) + `refresh_token` (7d), `HttpOnly; Secure; SameSite=None`.

Boot file: `mobile/src/boot/auth.js`  
Auth store: `mobile/src/stores/auth.js` (Pinia)

### useApi composable
`mobile/src/composables/useApi.js` — wrapper fetch dengan:
- `credentials: 'include'` selalu
- Auto-retry sekali setelah refresh saat response 401
- Selalu set `Content-Type: application/json`

⚠️ **GOTCHA KRITIS**: `useApi` TIDAK BISA dipakai untuk upload file/FormData karena paksa `Content-Type: application/json`. Untuk upload, pakai raw `fetch()` langsung:
```js
const fd = new FormData();
fd.append('file', file);
await fetch(`${WORKER_URL}/orders/${orderId}/attachments`, {
  method: 'POST',
  credentials: 'include',
  body: fd,
  // JANGAN set Content-Type — browser atur multipart boundary otomatis
});
```

---

## 5. Struktur Folder

```
mobile/src/
├── boot/
│   └── auth.js               ← cek auth saat app start
├── composables/
│   ├── useApi.js             ← fetch wrapper (JSON only, credentials:include)
│   └── useOrderStatus.js     ← STATUS_CONFIG, getStatus(), getType(), formatRupiah(), formatDeadline()
├── stores/
│   ├── auth.js               ← Pinia: userId, email, role, nama, permissions
│   └── counts.js             ← Pinia: badge counts (aktif orders, deadline hari ini)
├── layouts/
│   ├── MainLayout.vue        ← bottom nav 5 tab + badge counter
│   └── AuthLayout.vue        ← centered card untuk login
├── pages/
│   ├── LoginPage.vue
│   ├── BerandaPage.vue       ← dashboard (hero stats, deadline today, recent orders)
│   ├── OrderPage.vue         ← list order + search + FAB (+)
│   ├── OrderBaruPage.vue     ← form buat order baru
│   ├── OrderDetailPage.vue   ← detail order + update status + bayar + lampiran
│   ├── TimelinePage.vue      ← antrian produksi aktif, grouped by status
│   ├── KeuanganPage.vue      ← saldo, akun kas/bank, transaksi terakhir
│   ├── LebihPage.vue         ← menu sub-halaman
│   ├── PelangganPage.vue     ← list pelanggan + search + WA link
│   ├── BahanBakuPage.vue     ← list bahan baku + filter stok
│   ├── PengadaanPage.vue     ← list purchase orders + filter status
│   └── ProdukPage.vue        ← list produk + search + kategori
├── router/
│   └── routes.js             ← route definitions + auth guard
└── css/
    ├── app.scss              ← global resets, font import
    ├── tokens.scss           ← CSS vars (dark theme)
    ├── page.scss             ← global page styles (skeleton, empty state, dll)
    └── _subpage.scss         ← shared styles untuk sub-pages
```

---

## 6. Routes

⚠️ **Route order kritis**: `order/baru` HARUS sebelum `order/:id` di routes.js.

```js
{ path: 'order',      name: 'order',       component: OrderPage }
{ path: 'order/baru', name: 'order-baru',  component: OrderBaruPage }   // ← sebelum :id
{ path: 'order/:id',  name: 'order-detail',component: OrderDetailPage }
{ path: 'beranda',    name: 'beranda',     component: BerandaPage }
{ path: 'timeline',   name: 'timeline',    component: TimelinePage }
{ path: 'keuangan',   name: 'keuangan',    component: KeuanganPage }
{ path: 'lebih',      name: 'lebih',       component: LebihPage }
{ path: 'pelanggan',  name: 'pelanggan',   component: PelangganPage }
{ path: 'bahan-baku', name: 'bahan-baku',  component: BahanBakuPage }
{ path: 'pengadaan',  name: 'pengadaan',   component: PengadaanPage }
{ path: 'produk',     name: 'produk',      component: ProdukPage }
```

Semua route kecuali `/login` ada di bawah MainLayout dengan `meta: { requiresAuth: true }`.

---

## 7. Design Tokens (Dark Theme)

Didefinisikan di `mobile/src/css/tokens.scss`. Semua komponen pakai CSS vars ini:

```
--bg: #0e0e12        --bg2: #13131a       --card: #17171f
--card2: #202030     --surface: #1c1c27   --surface2: #22223a
--acc: #e8293a       --acc-dim: rgba(232,41,58,0.13)
--text: #f0f0f5      --text2: #8b8b9e     --text3: #6b6b82
--green: #22c55e     --green-dim: rgba(34,197,94,0.13)
--blue: #3b82f6      --blue-dim: rgba(59,130,246,0.13)
--purple: #8b5cf6    --purple-dim: rgba(139,92,246,0.13)
--orange: #f97316    --orange-dim: rgba(249,115,22,0.13)
--warn: #f59e0b      --warn-dim: rgba(245,158,11,0.13)
--err: #e8293a
--border: rgba(255,255,255,0.08)   --border2: rgba(255,255,255,0.13)
--r-sm: 8px   --r: 12px   --r2: 18px
--font: 'Plus Jakarta Sans', sans-serif
--safe-top: env(safe-area-inset-top, 0px)
--safe-bottom: env(safe-area-inset-bottom, 0px)
```

---

## 8. Status Order

### Status Keys (DB values — BUKAN label display)
```js
draft | confirmed | design_in_progress | design_review | revision_requested |
design_approved | ready_for_production | in_production | production_done | done | cancelled
```

### Workflow
```
draft → confirmed → design_in_progress → design_review →
  [revision_requested → design_in_progress →]
  design_approved → ready_for_production → in_production → production_done → done
```

### useOrderStatus.js exports
- `getStatus(key)` → `{ label, color, dim, icon }` (gunakan CSS var string, e.g. `'var(--green)'`)
- `getType(key)` → `{ label, short }` untuk order_type
- `formatRupiah(n)` → `'Rp 1.500.000'`
- `formatDeadline(dateStr)` → `{ text, urgent }` atau null
- `isAktif(status)` → true untuk semua status antara confirmed–production_done
- `isSelesai(status)` → true hanya `done`
- `isBatal(status)` → true hanya `cancelled`

⚠️ **GOTCHA**: Status keys di DB pakai underscore (`design_in_progress`), bukan camelCase atau kata lain. Jangan sampai salah mapping.

---

## 9. Bottom Nav & Badge Counts

5 tab: Beranda · Order · Timeline · Keuangan · Lebih

Badge counts dikelola oleh `useCountStore` (`stores/counts.js`):
- **Order tab badge**: jumlah order dengan status aktif (confirmed → production_done)
- **Lebih tab badge**: jumlah order deadline hari ini yang belum selesai

`countStore.refresh()` dipanggil:
- Di `MainLayout.vue` saat mounted dan setiap navigasi (watch route)
- Di `OrderPage.vue` setelah load
- Di `OrderBaruPage.vue` setelah order berhasil dibuat

---

## 10. Fitur Per Halaman

### BerandaPage
- Hero: stats (Aktif, Deadline hari ini, Selesai hari ini)
- Section "Deadline Hari Ini" — order yang deadline = today
- Section "Order Terbaru" — 8 order terbaru by created_at
- Pull-to-refresh
- Tap order → navigate ke detail

### OrderPage
- List semua order, tab filter (Semua / Aktif / Draft / Selesai)
- Search bar: filter by `customer_nama` atau `nomor_order`
- FAB (+) di kanan bawah → `/order/baru`
- Pull-to-refresh
- Tap order → detail

### OrderBaruPage
- Form multi-section: Pelanggan, Detail Order, Item Pesanan, Lampiran
- Customer autocomplete dari `/customers` (min 2 char, max 5 saran)
- Tipe order: D+P / F+P / RTL / LGS (grid 2×2)
- **Item Picker**: chevron button → bottom sheet → pilih dari Produk (auto-fill harga_jual) atau Bahan Baku (harga kosong/manual) atau "Ketik Manual"
- **Satuan Picker**: chevron button → bottom sheet → pilih dari list preset (pcs, meter, m², dll)
- **Upload Lampiran**: pilih file (semua tipe, multiple), preview list, upload ke Trello via `/orders/:id/attachments` setelah order dibuat
- Submit: POST /orders → POST /orders/:id/items (sequential) → upload files → navigate ke detail

### OrderDetailPage
- Status hero strip (warna sesuai status)
- Info order: pelanggan, telp, nomor, deadline, dibuat, catatan
- Item order: nama, qty, satuan, harga, subtotal, total
- Pembayaran: list bayar, terbayar, sisa/lunas
- **Lampiran** (baru):
  - View mode: daftar file sebagai link (buka URL Trello attachment)
  - Edit mode (ikon pensil): tombol delete per file + tombol Upload File
  - Upload via raw fetch FormData → file langsung ke Trello card
  - Delete via `DELETE /orders/:id/attachments/:id`
- Riwayat status timeline
- Action bar fixed: "Catat Bayar" + "Update Status"
- **Update Status sheet**: pilih next status sesuai workflow, catatan opsional
- **Catat Bayar sheet**: tipe (DP/Cicilan/Pelunasan/Lunas), nominal besar, shortcut "Isi Sisa"
- Load parallel: order + items + payments + timeline + attachments

### TimelinePage
- `GET /timeline-orders` — semua order status aktif
- Grouped by status, urutan: production_done → in_production → ... → confirmed
- Sort dalam group: deadline ascending (tanpa deadline paling bawah)
- Tap card → detail

### KeuanganPage
- Total saldo (sum semua akun)
- Pemasukan & pengeluaran bulan ini
- List akun kas/bank
- 30 transaksi terakhir
- Pull-to-refresh

### LebihPage → sub-pages
- Pelanggan: list + search, tap → link WhatsApp
- Bahan Baku: list + filter stok (Aman/Rendah/Habis)
- Pengadaan: list PO + filter status
- Produk: list + search + kategori chip

---

## 11. Trello Integration (Mobile Context)

**Penting**: File upload order TIDAK pakai R2. Upload langsung ke Trello sebagai card attachment.

- **R2** hanya untuk CMS (portfolio foto, artikel, media library) — tidak ada hubungan dengan order
- Endpoint `/orders/:id/attachments`:
  - `GET` → list attachment metadata (id, filename, url Trello CDN, dll)
  - `POST` FormData → Worker upload file ke Trello card → simpan metadata ke `order_attachments` table
  - `DELETE /:attId` → hapus attachment dari Trello + hapus record

Workflow Trello otomatis (tidak perlu diimplementasi di mobile, sudah di Worker):
- Order baru + first attachment → auto-create Trello card di board Design
- Update status → card pindah list sesuai status
- `production_done` → card pindah ke board Produksi
- `done` → card di-archive

`att.url` dari response GET adalah URL Trello CDN — bisa langsung dijadikan href link.

---

## 12. API Endpoints yang Dipakai Mobile

```
GET  /auth/me
POST /auth/refresh
POST /auth/login
POST /auth/logout

GET  /orders                    ← list semua order
GET  /orders/:id                ← detail order
POST /orders                    ← buat order baru
PUT  /orders/:id                ← update order (termasuk status)
GET  /orders/:id/items
POST /orders/:id/items
GET  /orders/:id/payments
POST /orders/:id/payments
GET  /orders/:id/timeline
GET  /orders/:id/attachments
POST /orders/:id/attachments    ← FormData, raw fetch (bukan useApi)
DELETE /orders/:id/attachments/:id

GET  /timeline-orders           ← order aktif untuk Timeline page

GET  /customers
GET  /materials
GET  /products

GET  /finance/accounts
GET  /pembukuan?limit=30
GET  /pembukuan?tipe=inflow&from=YYYY-MM-DD&to=YYYY-MM-DD&limit=1000
GET  /pembukuan?tipe=outflow&from=YYYY-MM-DD&to=YYYY-MM-DD&limit=1000

GET  /purchases
```

---

## 13. Build & Deploy APK

```powershell
cd "G:\Lacos WebApp - Codex\mobile"

# Dev di browser
quasar dev

# Dev di HP (USB debug)
quasar dev -m capacitor -T android

# Build APK
quasar build -m capacitor -T android
npx cap sync android
npx cap open android
# Android Studio → Build → Build APK(s)
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## 14. Gotchas & Hal Penting

1. **`useApi` tidak bisa FormData** — selalu set `Content-Type: application/json`. Untuk file upload pakai raw `fetch()` dengan `credentials: 'include'`.

2. **Route order `order/baru` vs `order/:id`** — static segment harus dideclare SEBELUM dynamic segment di `routes.js`. Sudah benar sekarang, jangan diubah urutannya.

3. **`q-pull-to-refresh`** membungkus semua konten halaman — sticky header tetap sticky karena scroll container ada di dalam pull-to-refresh. Ini sudah benar.

4. **Badge `q-badge floating`** diletakkan sebagai child dari `q-tab` — bukan dari `q-tabs`. Quasar `floating` pakai absolute positioning terhadap parent.

5. **`computed` with getter/setter untuk `v-model` dialog** — dipakai di OrderBaruPage untuk `itemPickerOpen` dan `satuanPickerOpen` agar state dialog terhubung ke index item yang aktif. Jangan diubah jadi ref biasa karena akan kehilangan tracking index.

6. **`canSubmit` di OrderBaruPage** — cek `it.harga_satuan >= 0` (bukan `> 0`) karena material bisa harga 0. Item valid = nama tidak kosong + qty > 0 + harga >= 0.

7. **Status keys** — selalu pakai DB format (`design_in_progress`, bukan `designInProgress` atau `design-in-progress`). Sudah difix di `useOrderStatus.js`, jangan balik ke format lama.

8. **`_manual` property di item (OrderBaruPage)** — property internal untuk tracking apakah user pilih dari katalog atau ketik manual. Tidak dikirim ke API. Picker button vs text input bergantung pada `item._manual`.

9. **Attachment URL** — `att.url || att.file_url` di template karena field name belum dipastikan persis. Kalau Worker return field berbeda, update template-nya.

10. **Safe area insets** — semua fixed element pakai `calc(Xpx + var(--safe-bottom))` dan header pakai `calc(var(--safe-top) + Xpx)`. Wajib untuk iPhone notch/dynamic island dan Android gesture nav.

---

## 15. Status Implementasi (2026-05-21)

### ✅ Selesai
- Auth flow (login, auto-refresh, logout)
- Bottom nav dengan badge counts
- Pull-to-refresh di semua halaman utama
- BerandaPage (hero stats, deadline hari ini, recent orders)
- OrderPage (list, search, tab filter, FAB)
- OrderBaruPage (form lengkap, item picker produk/material, satuan picker, upload lampiran)
- OrderDetailPage (semua section, update status sheet, catat bayar sheet, lampiran section)
- TimelinePage (grouped by status, sort by deadline)
- KeuanganPage (saldo, akun, transaksi)
- LebihPage + 4 sub-pages (Pelanggan, Bahan Baku, Pengadaan, Produk)

### ⏳ Belum Dikerjakan
- Build & test APK di device nyata
- Notifikasi push (opsional, fase berikutnya)
- Offline mode / caching (opsional)
- Dark/light mode toggle (sekarang selalu dark)
- Edit data langsung dari mobile (order info, item, dll) — saat ini hanya bisa update status + catat bayar + lampiran
