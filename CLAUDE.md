# Lacos WebApp — CLAUDE.md

> Baca `AGENTS.md`, `README.md`, dan `PROJECT_STATE.md` sebelum mulai task apapun.
> Baca `PROJECT_CONTEXT.md` sebelum mulai task apapun.
> Memory ada di `memory/` (dalam repo ini) — baca `memory/MEMORY.md` untuk index lengkap.
> Untuk task mobile (folder `mobile/`) — baca `memory/project_mobile.md` terlebih dahulu.

## Rule: Mobile Design System — WAJIB DIIKUTI

Semua UI di folder `mobile/` harus konsisten dengan design system berikut. Acuan utama: `OrderDetailPage.vue`.

> **Pengecualian:** Kalau ada task perombakan desain / design overhaul secara eksplisit, Claude boleh improve dan establish design baru — tapi harus konsisten dalam satu sesi perombakan tersebut, dan token/class baru yang dibuat harus didokumentasikan di sini.

### Larangan keras
- **DILARANG KERAS pakai emoji** di UI (template, label, teks, placeholder, apapun)
- Dilarang pakai inline style untuk spacing/color yang sudah ada class-nya
- Dilarang buat class CSS baru kalau sudah ada yang equivalent di file yang sama atau di OrderDetailPage.vue

### Token warna
- Teks utama: `var(--text)`
- Teks sekunder: `var(--text2)`, `var(--text3)`
- Background: `var(--bg)`, `var(--bg2)`, `var(--card)`, `var(--surface)`, `var(--surface2)`
- Border: `var(--border)`, `var(--border2)`
- Aksen utama: `var(--acc)`, `var(--acc-dim)`
- Status: `var(--blue)`, `var(--green)`, `var(--orange)`, `var(--err)`

### Komponen standar
| Komponen | Class |
|---|---|
| Bottom sheet wrapper | `.sheet-wrap` |
| Sheet handle bar | `.sheet-handle` |
| Sheet title | `.sheet-title` |
| Sheet action row | `.sheet-actions` |
| Tombol batal | `.sheet-cancel` |
| Tombol konfirmasi | `.sheet-confirm .sheet-confirm--blue` / `--green` |
| Input field | `.field-input` |
| Textarea | `.field-textarea` |
| Label field | `.field-label` |
| Section block (card) | `.section-block` |
| Section title | `.section-title` |
| Empty state mini | `.mini-empty` |

### Tombol aksi
- **Batal**: `background: var(--surface)`, `border: 1px solid var(--border2)`, `color: var(--text2)`, padding 14px, `flex:1`
- **Konfirmasi**: `background: var(--blue)` atau `var(--green)`, `color: #fff`, padding 14px, `flex:2`
- Selalu dalam wrapper `.sheet-actions` (`display:flex; gap:10px`)

### Typography
- Label section: 11px, font-weight 700, uppercase, `color: var(--text3)`
- Body text: 13–14px, `color: var(--text)`
- Meta/sub text: 11–12px, `color: var(--text3)`
- Nominal/angka penting: font-weight 700–800

---

## Rule: Mobile Dev — Tool Check

Setiap sesi di device baru yang menyentuh folder `mobile/` dan butuh menjalankan build/dev, Claude WAJIB tanya user terlebih dahulu:
"Sudah ada Node.js, Quasar CLI (`npm i -g @quasar/cli`), dan Java JDK 17 di device ini?"

- Jika semua sudah ada → langsung lanjut, skip instruksi install
- Jika ada yang kurang → flag hanya yang kurang, sebutkan cara install-nya saja

Catatan: Claude tidak bisa detect tools di mesin user — harus tanya langsung.

---

## Rule: Mobile Debugging — Chrome Remote DevTools (bukan simulasi)

Untuk debug mobile app di HP fisik, workflow yang benar adalah:

1. Sambung HP ke PC via USB, aktifkan USB Debugging di HP
2. Jalankan dev server dengan hot reload:
   ```powershell
   cd mobile
   quasar dev -m capacitor -T android
   ```
3. Buka `chrome://inspect/#devices` di Chrome desktop → klik **inspect** di bawah nama app
4. DevTools lengkap tersedia: Console, Network, Elements, Breakpoints

Catatan penting:
- Claude TIDAK bisa akses ADB langsung (Bash berjalan di sandbox Claude, bukan di Windows user)
- Workflow debug: user copy-paste error/log dari Chrome DevTools → Claude analisa → fix kode → hot reload langsung kelihatan di HP
- Tidak perlu rebuild APK untuk setiap perubahan saat mode dev

---

## Rule: Worker Changes → Mobile Impact Check

Setiap kali ada task yang **mengubah `worker/`** (endpoint baru, perubahan response format, path berubah, auth diubah, CORS diubah), Claude WAJIB:
1. Cek `memory/project_mobile.md` section 12 (daftar endpoint yang dipakai mobile)
2. Jika ada endpoint yang terpengaruh → **flagging eksplisit** ke user sebelum atau sesudah implementasi: "⚠️ Perubahan ini mempengaruhi mobile app di endpoint X — perlu update `OrderDetailPage.vue` / `useApi.js` / dll"
3. Jika tidak ada endpoint mobile yang terpengaruh → cukup konfirmasi singkat "Mobile tidak terpengaruh"

Ini berlaku otomatis — user tidak perlu mengingatkan setiap saat.

---

## Finance Scope — ACCRUAL ACCOUNTING (Live 2026-06-14)

**Status:** Phase 1-4 complete & deployed. Investor-ready financial reporting.

### Architecture Overview
- **Journal-only system** — `journal_entries` + `journal_lines` adalah single source of truth
- **Perpetual inventory** — material cost: purchase → asset (1-1300), order done → COGS (5-1001)
- **Accrual revenue** — semua pembayaran → Uang Muka (2-1001), recognized full DPP saat order done + piutang usaha untuk yang belum lunas
- **Auto-journal triggers** — purchase, order done (revenue+COGS+tax), payment, transfer, hutang payment → all via `createJournalEntry()` dengan `ctx.waitUntil()`
- **Inventory reconciliation** — `/finance/inventory-reconciliation?as_of=YYYY-MM-DD` compare journal vs operational stock value

### Key Endpoints
- `GET /finance/trial-balance?from=X&to=Y` — debit=kredit proof per period
- `GET /finance/general-ledger?coa_id=X&from=X&to=Y` — per-COA running balance
- `GET /finance/pl-comparative?period1=YYYY-MM&period2=YYYY-MM` — month-to-month variance
- `GET /finance/pl-aggregate?from=X&to=Y` — laba-rugi bulanan
- `GET /finance/neraca?as_of=YYYY-MM-DD` — balance sheet per-COA
- `GET /finance/cashflow?from=X&to=Y` — monthly inflow/outflow
- `GET /finance/inventory-reconciliation?as_of=X` — journal vs operational reconciliation
- `GET /finance/order/:id/journal-trail` — audit journal per order
- `POST /finance/close-period?period_end=YYYY-MM-DD` — lock periode + auto-closing entry
- `POST /finance/reopen-period?period_id=X` — unlock (admin)

### COA Kode Penting
- `1-1101` Kas Kecil, `1-1102` Bank, `1-1300` Persediaan, `1-1400` PPh Dibayar Dimuka
- `2-1001` Uang Muka Customer, `2-1002` Hutang Usaha, `2-1003` PPN Keluaran
- `3-3001` Laba Ditahan
- `4-1001` Pendapatan Retail (direct orders), `4-1002` Pendapatan Project (design_prod/file_prod)
- `5-1001` HPP Penjualan, `5-1002` Biaya Material, `5-3004` Beban Operasional, `5-9001` Beban PPh

### HPP Calculation & COGS Accuracy
- **HPP is snapshot** — `order_items.hpp` copied from product/material master saat item ditambah
- **Re-snapshot at order done** — uses live material `harga_beli` untuk COGS accuracy (C3 fix)
- **Zero-hpp fallback** — jika hpp=0, fallback ke material cost + warning (C1 fix)
- **Journal & report aligned** — both use same fallback logic (C2 fix)
- **Auto-warning** — jika material cost berubah sejak item add, warning emitted on order done

### RLS & Permissions
- Finance endpoints memerlukan auth (diperlindungi)
- Trial balance, general ledger, reconciliation = sensitive data — hanya authenticated user
- No per-role restriction saat ini (semua auth user bisa akses); dapat ditambah later jika perlu

### Order Status Lifecycle & Cancellation Safety

Valid transitions:
- draft → confirmed → design_in_progress → ... → done
- design_in_progress → design_review → design_approved → ready_for_production → in_production → production_done → handover_pending → (picked_up | installation_scheduled) → (done | installation_done → done)
- Any status → cancelled (except done is terminal — cannot cancel done order)

**Safety note:** Order status is immutable once 'done'. If post-done cancellation becomes a business requirement, implement journal reversal logic in `orders-core-handler.js` before allowing that transition.

**Why terminal:** Journals are created at 'done' status. Reversing requires complex GL reconciliation. Current design prevents that complexity by making done irreversible.

### Order Types Reference

Current schema allows: design_prod, file_prod, retail, direct

**In use:**
- `design_prod` (Produksi) → Revenue COA 4-1002 (Pendapatan Project)
- `direct` (Direct order) → Revenue COA 4-1001 (Pendapatan Retail)

**Deprecated/unused (kept for backward compat):**
- `file_prod` (was: file-based production) — not exposed in UI, no active orders
- `retail` (was: retail/small orders) — not exposed in UI, no active orders

**Action if reviving:** Update UI + handler if these types become needed; no schema changes required.

### Tax Columns (PKP Processing)

- `tax_ppn` (boolean, default false) — when true, auto-journal 11% PPN Keluaran (2-1003) at order done
- `tax_pph` (boolean, default false) — when true, auto-journal 2% PPh 23 (1-1400) at order done
- Journals fire via `ctx.waitUntil()` in `orders-core-handler.js:599-623` when order status → done

See: `worker/modules/orders-core-handler.js:600-602, 599-623`

### Referensi Files
- `worker/modules/journal-helper.js` — `createJournalEntry()` helper
- `worker/modules/orders-core-handler.js` — revenue+COGS+tax journal + hpp fallback logic (line 467-625)
- `worker/modules/finance/handler.ts` — semua endpoints
- `worker/modules/finance/engine.ts` — report builders
- `supabase/migrations/20260614*` — journal extend + COA seed + closed_periods table + tax/customer columns

## GitHub Repository

```
Repo  : https://github.com/lacosmadiun-gif/lacos-app (Private)
Branch: main
```

Git config yang benar (jalankan sekali di device baru setelah clone):
```powershell
git config user.name "lacosmadiun-gif"
git config user.email "lacosmadiun@gmail.com"
```

Clone di device baru:
```powershell
git clone https://github.com/lacosmadiun-gif/lacos-app.git
cd lacos-app/mobile && npm install
```

---

## Deploy

### Procedure Umum

```powershell
# 1. Worker (wajib npm install dulu jika baru clone)
cd worker ; npm install ; wrangler deploy

# 2. Frontend — VERIFY CF Pages config DULU sebelum push
#    (Jangan asumsi auto-deploy — config pernah bermasalah)
git push origin main
#    Monitor: https://dash.cloudflare.com → database-app-csk → Deployments
#    Tunggu deployment selesai sebelum lanjut ke step lain

# 3. Jika manual deploy diperlukan (emergencies only):
#    Pastikan local state BERSIH dan SYNC dengan remote
wrangler pages deploy frontend/ --project-name database-app-csk
git add SEMUA_CHANGES && git commit && git push  # sync state kembali ke GitHub
```

### CF Pages Configuration Check (SEBELUM PUSH)

**Sebelum `git push` untuk frontend changes, WAJIB verify:**

```powershell
# Dashboard: https://dash.cloudflare.com → database-app-csk
# Cek:
# 1. Root directory: "frontend" (bukan "." atau root)
# 2. Build output: (kosong/blank)
# 3. Production branch: "main"
# 4. Build watch paths (Include): "frontend/**"
# 5. Automatic deployments: Enabled
```

**Jika config salah:**
- Jangan push dulu
- Fix config di Cloudflare dashboard
- Tunggu ~2 menit untuk sinkronisasi
- Kemudian push

**Catatan:** CF Pages config pernah meleset publish repo root (bukan hanya `frontend/`). Kalau Pages terdeteksi salah setelan, **jangan assume auto-deploy**. Manual check setiap kali ada perubahan frontend yang critical.

### Worker Deployment

- Manual via `wrangler deploy` dari folder `worker/`
- CI/CD belum ada (TODO: setup automatic deploy on git push)
- Dry-run: `wrangler deploy --dry-run` untuk verify sebelum actual deploy

### Emergency Manual Deploy (Terakhir Resort)

**Hanya jika auto-deploy benar-benar gagal dan urgent:**

```powershell
# Verify local state BERSIH
git status
# Pastikan semua changes sudah commit

# Manual deploy
wrangler pages deploy frontend/ --project-name database-app-csk

# SEGERA push state ke GitHub agar GitHub tetap source of truth
git add . && git commit -m "chore: sync after manual CF Pages deploy" && git push origin main
```

> ⚠️ **JANGAN:** 
> - Deploy dari local tree yang tidak sync dengan remote (overwrite risk)
> - Assume auto-deploy tanpa verify Pages config
> - Lupa push state kembali ke GitHub setelah manual deploy

### Catatan: "0 files uploaded (N already uploaded)"

Pesan ini dari Cloudflare Pages **normal dan bisa diabaikan**. CF pakai content-addressed storage — file diidentifikasi by hash, bukan nama. Kalau hash sudah ada di CF (dari deploy sebelumnya), tidak perlu upload ulang tapi deployment tetap dibuat dan valid.

Deploy berhasil selama ada:
- `✨ Deployment complete!` dengan URL baru (misal `abc123.database-app-csk-dt8.pages.dev`)
- Environment: **Production**, Branch: **production** di deployment list

Jangan investigate atau retry hanya karena pesan ini.

## URLs
| | URL |
|---|---|
| Webapp | https://database-app-csk-dt8.pages.dev |
| Landing | https://lacosindonesia.com |
| Worker | https://db-app-worker.lacosmadiun.workers.dev |
| Supabase | https://bliujbwzqyhiedqmcdnl.supabase.co |

## Supabase Tables & RLS

| Tabel | RLS | Catatan |
|---|---|---|
| `materials` | ✅ | |
| `suppliers` | ✅ | |
| `data_dump` | ✅ | |
| `settings` | ✅ | `neon_font_divisors` JSONB untuk kalibrasi neon per font |
| `templates` | ✅ | |
| `products` | ❌ | guard di Worker |
| `material_price_history` | ✅ | |
| `customers` | ✅ | |
| `orders` | ✅ | `order_type`: design_prod / file_prod / retail / direct (DB constraint); **UI hanya expose 2: `design_prod` (Produksi) dan `direct`** — file_prod/retail ada di DB tapi tidak bisa dipilih dari modal order; kolom `deadline` DATE, `customer_telp` TEXT |
| `order_items` | ✅ | kolom `hpp` snapshot |
| `order_payments` | ✅ | |
| `pembukuan` | ✅ | `ref_id` links ke source, protected dari delete |
| `stok_mutasi` | ❌ | guard di Worker — by design |
| `order_attachments` | ❌ | guard di Worker + Trello |
| `purchases` | ✅ | tipe: cash/credit, status: draft/confirmed/partial/closed |
| `purchase_items` | ✅ | |
| `goods_receipts` | ✅ | |
| `goods_receipt_items` | ✅ | |
| `hutang` | ✅ | status: unpaid/partial/paid |
| `hutang_payments` | ✅ | creates outflow ref_id entry |
| `accounts` | ✅ | kas/bank: id, nama, tipe, saldo_awal |
| `account_transfers` | ✅ | from_account_id, to_account_id; CRUD via `PUT/DELETE /finance/accounts/transfers/:id` |
| `inflow` | ✅ | account_id nullable; kolom opsional: qty, satuan, harga_per_unit |
| `outflow` | ✅ | account_id nullable; kategori: pembelian_bahan_baku/bayar_hutang/hpp_penjualan/null |
| `portfolio` | ✅ | foto_urls JSONB array |
| `articles` | ✅ | slug, published_at, meta SEO |
| `staff_tasks` | ✅ | entity_type/entity_id, status: todo/in_progress/blocked/done, assigned_role, assigned_user_id, priority, due_at, blocked_reason |
| `order_stage_deadlines` | ✅ | unique(order_id, stage), stage: design/production/delivery, computed_status dari timestamps (overdue/warning/active/completed) |

## CDN (frontend/index.html)
- SheetJS v0.18.5 — export/import Excel
- jsPDF v2.5.1 + jspdf-autotable v3.5.31 — export PDF
