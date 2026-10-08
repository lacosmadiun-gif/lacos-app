# PROJECT_CONTEXT — Lacos WebApp

> Baca ini sebelum mulai task. Jika docs konflik dengan code: **ikuti code**.

## 0. Root Documentation Contract

Root docs are mandatory entrypoints for agents. Read these before touching code:

1. `AGENTS.md`
2. `README.md`
3. `PROJECT_CONTEXT.md`
4. `memory/MEMORY.md` for detailed module docs

Current critical state:

- Landing deploy is GitHub auto deploy from `main` to Cloudflare Pages `lacos-landing`.
- Webapp frontend deploy is GitHub auto deploy from `main` to Cloudflare Pages `database-app-csk`.
- Manual Pages deploy with Wrangler is emergency-only.
- Worker deploy is GitHub Actions auto deploy from `main` (`.github/workflows/worker.yml`), gated by a `wrangler deploy --dry-run` bundle check. Manual `npm run deploy` from `worker/` is a fallback only.
- CRM deploy is GitHub Actions auto deploy from `main` (`.github/workflows/crm.yml`) to `crm.lacosindonesia.com`. The canonical Worker API is `api.lacosindonesia.com`; the old `workers.dev` address stays enabled during migration.
- CMS deploy is GitHub Actions auto deploy from `main` (`.github/workflows/cms.yml`) to `cms.lacosindonesia.com` (Pages `lacos-cms`). Same Worker API and session as ERP/CRM.
- Advanced desktop webapp must not be deployed without matching Worker and DB schema.
- `supabase/seed.sql` and local dummy migration are local-only.

---

## 1. Stack & Files

| Layer | File | Deploy |
|---|---|---|
| Webapp frontend | `frontend/index.html` | Cloudflare Pages `database-app-csk` |
| CRM frontend | `crm/index.html` | Cloudflare Pages `lacos-crm` |
| CMS frontend | `cms/index.html` | Cloudflare Pages `lacos-cms` |
| Landing page | `landing/index.html` | Cloudflare Pages `lacos-landing` |
| Backend | `worker/index.js` | Cloudflare Worker `db-app-worker` |
| Database | Supabase PostgreSQL | `bliujbwzqyhiedqmcdnl.supabase.co` |

Worker pakai modular handlers di `worker/modules/`. Deploy worker wajib `npm install` dulu (ada dependency `opentype.js`).

CRM memakai skema `20261007021037_crm_core.sql` yang hanya diakses Worker, modul `worker/modules/crm-handler.js`, dan private R2 `lacos-crm-private`. UI memakai token ERP yang disinkronkan lewat `node crm/tools/sync-erp-tokens.mjs`. Kanal WhatsApp sengaja nonaktif; jangan mengaktifkan send atau webhook tanpa adapter resmi dan uji nomor nyata. Detail di `memory/project_crm.md`.

CMS konten (`cms/`) memindahkan Portofolio, Artikel, Media Library, hero beranda, dan logo klien dari menu ERP ke `cms.lacosindonesia.com`. Kode halaman di-port dari `frontend/modules/pages/*` (perbedaan ditandai `CMS:`), memakai rute Worker yang sama, tanpa tabel baru. Sejak 2026-10-08 halaman itu **dicabut dari ERP** (Fase 2): sidebar ERP hanya punya tautan "CMS Konten" yang membuka tab baru. Rencana: `docs/CMS_SPLIT_PLAN.md`; catatan: `memory/project_cms.md`.

---

## 2. Auth

- httpOnly cookie: `access_token` (8 jam) + `refresh_token` (30 hari) — `ACCESS_TOKEN_TTL`/`REFRESH_TOKEN_TTL` di `worker/index.js`. Cookie host-only di `api.lacosindonesia.com`, `Secure; SameSite=Lax` → dipakai bersama ERP, CRM, dan CMS
- KV namespace `SESSIONS` untuk revocation
- Auto-refresh di jam ke-7 (`startRefreshTimer()`); refresh membaca ulang role & izin dari database
- Login flow: `/auth/me` → gagal → `/auth/refresh` → `/auth/me` lagi → boot app
- Rate limit: 5 gagal/5 menit per email, bukan IP (`LOGIN_WINDOW_SEC`). TTL di-set sekali (attempt pertama), window tidak reset
- Response 429: header `Retry-After: 300`. Response 401: "Sisa percobaan: N"

---

## 3. Frontend Webapp (`frontend/index.html` + `frontend/modules/`)

`index.html` adalah shell document (markup + CDN hints + head scripts). Semua logic ada di `frontend/modules/`.

### Arsitektur Modul
- **Eager scripts** (dimuat di boot): `order-workflow.js`, `core/app-state.js`, lalu semua `APP_MODULE_SCRIPTS` secara paralel via `module-loader.js`
- **Lazy page modules** (`APP_PAGE_MODULES`): keuangan (11 file), pengadaan (2 file), settings, template, portfolio, blog, dll — dimuat saat halaman pertama kali dibuka
- **CDN lazy-loading**: semua CDN libs (XLSX, jsPDF, CodeMirror, dll) tidak ada di `<head>` — dimuat on-demand via `AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX)` dll
- **`APP_CDN_LIBS`**: constants object di `module-manifest.js` — URL CDN terpusat
- Baca `frontend/modules/README.md` untuk boot rules dan domain map

### Sidebar
Urutan: Dashboard → Penjualan → Timeline → Pengadaan → Keuangan → Pelanggan → Database → Supplier → Produk → Calculator  
Collapse/expand: `toggleSidebar()`, state di `localStorage('sb-expanded')`

### Modul utama
| Modul | Key functions |
|---|---|
| Dashboard | `rDashFinance()` (omzet/laba async), sparkline 30hr, order breakdown |
| Penjualan | `loadAndRenderOrders()`, `loadOrders()`, `openOrd()`, `renderOrdModal()` — tabel Penjualan pakai server-side pagination; `ORDERS` tetap cache global; tipe order UI: `design_prod` (Produksi, full timeline) dan `direct` (langsung selesai); `file_prod`/`retail` ada di DB constraint tapi tidak diekspos di modal |
| Timeline | `loadTimelineOrders()`, `rTimeline()`, `openOrdFromTimeline()` |
| Pengadaan | `loadPurchases()`, `openAddPO()`, `confirmPO()`, `doConfirmPO()`, `openGR()`, `saveGR()` |
| Hutang | `loadHutang()`, `openBayar()`, `saveBayar()` |
| Keuangan | `switchKeuTab()`, `loadPembukuan()`, `loadAkun()`, `loadKeuangan()` |
| Pelanggan | `loadCustomers()`, CRUD standar |
| Database | CRUD material, riwayat harga, stok opname |
| Produk | `loadProducts()`, `rProduk()`, `editProdInCalc()` |
| Calculator | `calcRows[]`, template system, `doSaveProduct()` |
| Settings | `lCfg()` → load config + `rDD()` untuk Jenis & Satuan |
| Portfolio | `loadPortfolio()`, upload-on-save, `_pfFotos[]` state |
| Blog | `loadBlog()`, markdown editor, autosave draft localStorage |
| Media | `loadMedia()`, `rMediaGrid()` group by bulan, scrubber Immich-style |

### Global State penting
```
ACCOUNTS[]        — lazy-load saat openOrd/openBayar/confirmPO
PURCHASES[], HUTANG[], PEMBUKUAN[]
_neonFontKey, _neonCalcAbort  — neon simulator state (landing page)
_editingProdId    — null = new product, set = edit mode di calc
_mcDD, _mcP, _mcR — combobox singleton portal
```

### Custom Dropdown `.csel`
- Semua `<select>` diganti `.csel` component dengan hidden input
- `csToggle()`, `csPick()`, `csSetVal(id,val)`, `csSetOptions(id,opts,val)`, `csVal(id)`
- Position: `fixed` + `getBoundingClientRect` agar tidak ter-clip overflow modal

### Searchable Combobox (Singleton Portal)
- `#mc-portal` permanen di body, `position: absolute`
- `mcToggle(prefix,rowId,e)`, `mcPick(val)` — simpan `_mcP/_mcR` ke lokal sebelum `mcCloseAll()`
- prefix `'c'` = calc, `'e'` = edit produk

### Global Search (Ctrl+K)
- `gsOpen()`, `gsSearch(q)`, `gsSelect(idx)`, `gsKeyNav(e)`
- Cari ORDERS, CUSTOMERS, PRODUCTS, M[], S[] sekaligus

### Edit Produk → Calculator Flow
- "Edit Bahan" → `editProdInCalc(prodId)` → load items ke `calcRows`, navigate ke calc
- "Edit Info & Foto" → `_renderProdEdit()` modal inline (tanpa section bahan)
- `doSaveProduct()`: PUT jika `_editingProdId` set, POST jika null

### UI Rules (wajib diikuti)
- **No emoji** di label, badge, tombol, sidebar — apapun
- **No colored icons** — SVG hanya `stroke="currentColor"` / `fill="currentColor"`
- **Flat SVG** untuk semua ikon, bukan icon font

---

## 4. Backend Worker (`worker/index.js`)

### Handler modules
| File | Scope |
|---|---|
| `modules/timeline-handlers.js` | Timeline status transitions |
| `modules/order-payment-handler.js` | Order payments |
| `modules/orders-core-handler.js` | Order CRUD |
| `modules/pembukuan-handler.js` | Ledger entries |
| `modules/purchase-handler.js` | PO lifecycle & goods receipt |
| `modules/hutang-handler.js` | Accounts payable |
| `modules/finance/handler.ts` | P&L, cashflow, neraca, accounts |
| `modules/media-handler.js` | Upload/delete/list R2 |
| `modules/portfolio-handler.js` | Portfolio CRUD |
| `modules/articles-handler.js` | Artikel CRUD |

### Calc Engine (TypeScript)
- `modules/calc/engine.ts` — `calcEstimate()`, `calcHargaJualFromMargin()`, `roundHargaJual()`
- `modules/calc/types.ts` — interfaces CalcItem, EstimateInput, EstimateResult, dll

### Route matching — urutan kritis
- `/materials/:id/history` harus sebelum `/materials/:id`
- `/public/*` routes sebelum OPTIONS global handler
- `/finance/` pakai regex `/^\/finance\/(.+)$/` (multi-segment)

### Required Secrets (Cloudflare)
`SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `TRELLO_API_KEY`, `TRELLO_API_TOKEN`, `TRELLO_BOARD_NAME_DESIGN`, `TRELLO_BOARD_NAME_PRODUCTION`, `R2_PUBLIC_URL`

---

## 5. Public Routes (landing page, no auth)

| Route | Keterangan |
|---|---|
| `GET /public/catalog` | Produk + variants + finishing (untuk simulator) |
| `POST /public/estimate` | Kalkulasi harga area-based |
| `GET /public/shop` | Produk shop_enabled |
| `POST /public/leads` | Simpan lead dari landing page |
| `POST /public/neon/calc` | **Hitung panjang LED server-side** (opentype path tracing) |
| `GET /public/font/:key` | Proxy Google Fonts TTF (Android UA) |
| `GET /public/portfolio` | Portfolio published |
| `GET /public/articles` | Artikel published |
| `GET /public/articles/:slug` | Detail artikel |

### Neon Sign LED Calc (`POST /public/neon/calc`)
Body: `{fontKey, text, heightCm}` → returns `{ledCm, wCm, hCm}`  
- Logic ada di Worker (IP protection) — client hanya kirim/terima, tidak tahu algoritmanya
- opentype.js parse TTF glyph → Bezier path length → scale ke cm via cap height
- Divisor per font dari `settings.neon_font_divisors` (Supabase), default 2
- Font di-cache per Worker isolate (`_neonFontCache` Map)
- Landing page: debounce 300ms + AbortController cancel request lama

---

## 6. Workflow: Order Timeline

```
draft → confirmed → design_in_progress → design_review → [revision_requested →
design_in_progress →] design_approved → ready_for_production → in_production →
production_done → handover_pending → picked_up → done
                                      └→ installation_scheduled → installation_done → done
```

Role gates: CS (confirm, approve/revisi, finalisasi/pickup, close), Design (in_progress → review, approved → ready), Production (ready → in_production → production_done, installation_scheduled → installation_done)

`done` is operational close, not a payment gate. Unpaid/partial closed orders remain finance piutang for follow-up.

---

## 7. Workflow: Pengadaan (Purchase Orders)

Status: `draft → confirmed → partial → closed`

- **Cash PO**: confirm → frontend buka modal pilih akun → `doConfirmPO()` → Worker buat outflow
- **Credit PO**: confirm langsung → Worker buat hutang entry (idempotent)
- Goods receipt → update stok_qty material + stok_mutasi entry → recalc PO status

---

## 8. Workflow: Hutang Dagang

Status: `unpaid → partial → paid`

- `POST /hutang/:id/payments` → validasi amount ≤ sisa → buat outflow dengan account_id → recalc status
- `DELETE /hutang/:id/payments?payment_id=X` → hapus payment → recalc

---

## 9. Accounting Auto-Entries

| Trigger | Tabel | Kategori |
|---|---|---|
| Cash PO confirmed | outflow | `pembelian_bahan_baku` |
| Hutang payment | outflow | `bayar_hutang` |
| Order payment received | inflow | — |
| Order → done | outflow | `hpp_penjualan` |

- `ref_id` di semua auto-entry → link ke source (order_id, hutang_id, purchase_id)
- `DELETE /pembukuan/:id` reject jika ada `ref_id`
- **Gotcha**: `fetchLedger` wajib suffix `T23:59:59` pada `to` parameter — tanpa ini transaksi hari terakhir terpotong

### P&L categories (outflow.kategori)
`pembelian_bahan_baku` → **SKIP** (asset purchase, bukan beban), `bayar_hutang` → **SKIP** (liability payment, bukan beban), `hpp_penjualan` → bebanHPP, `null` → bebanLain

**Hanya bebanHPP + bebanLain yang masuk Laba Rugi** — ini benar secara akuntansi.

---

## 10. Keuangan Module

Tabs: `transaksi | akun | rekap | pl | pl-orders | cashflow | neraca`

- `ACCOUNTS[]` lazy-loaded saat tab akun dibuka, atau saat modal butuh pilih akun
- Account balance: `saldo_awal + Σinflow - Σoutflow + Σtransfer_in - Σtransfer_out`
- Neraca: aset lancar (kas, piutang aktif, persediaan), liabilitas (hutang dagang), ekuitas
- `_pbFilter` (tipe) + `_pbQ` (keyword keterangan) untuk filter transaksi
- Transfer antar akun: CRUD lengkap via `PUT/DELETE /finance/accounts/transfers/:id` (worker `finance/handler.ts`, routing `sub0/sub1/sub2`)
- Period shortcuts: Bulan Ini, Bulan Lalu, 30 Hari, Kuartal Ini, Tahun Ini

---

## 11. CMS (Portfolio, Blog, Media)

- R2 bucket `lacos-media`, public URL via env `R2_PUBLIC_URL`
- Upload: `compressImage()` canvas API — max 1200px, quality 0.82, skip GIF
- Portfolio foto: `_pfFotos[]` state `{type:'url'|'pending', url, preview, file?}`, drag-reorder
- Blog: autosave draft ke localStorage, slug auto/manual, SEO fields (60/160 char)
- Media Library: group by bulan upload, search filename, scrubber Immich-style
- **Gotcha**: public routes `/public/*` harus dihandle SEBELUM OPTIONS global handler di Worker
- **Gotcha**: upload API pakai var `WORKER_URL` bukan `API`

---

## 12. Trello Integration

- Auto-create card saat first attachment upload (jika `trello_card_id` null)
- Sync status background (non-blocking)
- Card title: `{nomor_order} - {customer_nama|Walk-in}`, auto-rename saat nama customer berubah
- `done` → archive card. Order delete → hard delete card (best-effort)
- Boards: `TRELLO_BOARD_NAME_DESIGN`, `TRELLO_BOARD_NAME_PRODUCTION`

---

## 13. Role & Permission System

- **`_userRole`**: `'cs' | 'design' | 'production' | 'admin'`
- **`_userPermissions`**: array dari JWT payload. Cek via `hasPermission(perm)` — bukan langsung `_userRole ===`
- **`_DEFAULT_PERMISSIONS`** dan **`resolveDefaultPermissionsClient`** harus selalu sinkron
- Fallback permission per role (token lama tanpa `permissions`) ada di `resolveDefaultPermissions` (Worker), `resolveDefaultPermissionsClient` (app-bootstrap.js), dan `_DEFAULT_PERMISSIONS` (app-runtime.js). CS: `dashboard, penjualan, timeline, timeline_cs_actions, pelanggan, produk, calc, katalog, tasks` — tanpa keuangan/settings/absensi. Izin nyata berasal dari tabel `roles.permissions`.
- **HR, payroll, absensi memakai izin EKSAK** (`hrCaps`/`attendanceCaps` di `worker/modules/hr-common.js`): izin induk tidak memberi izin anak, nama role tidak pernah dipakai sebagai izin. Menu HR terbuka untuk semua user login sebagai self-service. Detail: `memory/project_hr_attendance_payroll.md`.
- **`cs_direct`** key di `ORDER_NEXT_MAP` (`order-workflow.js`): shortcut workflow untuk order `order_type: 'direct'` — draft → confirmed → done (skip design/production)
- `_ordRoleKey` di `renderOrdModal` dan `rTimeline`: `(_userRole === 'cs' && o.order_type === 'direct') ? 'cs_direct' : _userRole`

---

## 14. Gotchas & Known Issues

- `position: fixed` rusak di dalam elemen ber-`transform` → pakai `absolute` + portal di body
- `calcRowCosts()` returns `qtyBeliSat` (bukan `qtyBeliStr` — typo lama, sudah fix)
- HPP snapshot order_items: produk → `it.hpp`, material → `it.h` (harga_beli)
- Calculator `getLuasCm2()` selalu cm² internal
- Neon preview: `updateNeonPreview()` pakai `box.innerHTML = ...` yang wipe SVG → wajib `box.appendChild(svg)` setelah set innerHTML
- Cash PO confirm: tipe=cash buka modal pilih akun dulu, tipe=credit langsung
- Pembukuan trigger bayar hutang: hanya fire jika `oldStatus !== 'paid'`
- Worker deploy: wajib `npm install` di `worker/` karena ada `opentype.js` npm dependency
