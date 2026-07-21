# Calculator Baru — Channel Letter, Neonbox, Box Akrilik (2026-07-21)

## Arsitektur

Satu atap dengan Calculator lama (`#page-calc`) via tab switcher, bukan halaman terpisah.

- **Tab**: `Umum` (default, bahan×area lama, tidak berubah) | `Channel Letter` | `Neonbox` | `Box Akrilik`
- `calcSetTab(tab)` di `calculator.js` — toggle `#calc-tab-<key>`, hero/breakdown card di kanan **di-share** lintas tab (bukan duplikat markup) via `updateCalcHero()`/`updateCalcStats()`
- Field "Nama Produk" (`#calc-nama`) shared di atas semua tab
- File per tab (lazy-load via `APP_PAGE_MODULES.calc`):
  - `calculator-configs.js` — loader `CALC_CONFIGS` dari `/calc-configs` + `materialCostPerCm2()` helper
  - `calculator-channel-letter.js`
  - `calculator-neonbox.js`
  - `calculator-box.js`
- Save-as-product di-refactor jadi tab-agnostic: `window._calcTabSaveBuilders[tab]()` mengembalikan `{nama,satuan,lebar,tinggi,hpp,defaultHargaJual,jumlah_pcs,items}`, dipakai `saveAsProduct()`/`doSaveProduct()` di `products.js` — modal `mo-save-prod` sama untuk semua tab.
- **Scope cut v1**: `editProdInCalc()` (edit produk dari modul Produk) hanya jalan utk produk dari tab Umum. Produk dari 3 tab baru — item snapshot-nya bukan bahan-row, jadi belum bisa di-load balik ke form kalkulator aslinya. Kalau butuh, redirect ke tab Umum seperti sekarang (default fallback).

## Data model — `calc_price_configs`

Tabel baru (`supabase/migrations/20260721150000_create_calc_price_configs.sql`), admin-editable via Settings (bukan hardcode):

```
calc_price_configs: id, calc_type ('channel_letter'|'neonbox'|'box_tebal'|'box_fabrikasi'),
  nama, harga, meta jsonb, material_id (nullable, fk materials), aktif, sort_order
```

RLS: pola sama dgn tabel backend-owned lain (`service_role_all`, worker pakai service key). Write digate **admin-only** di worker (`hasPermission(user,'all')`), GET terbuka semua authed user (Calculator perlu baca harga).

- `settings.calc_box_params` (jsonb) — `{cutting_rate:4000, round_minutes:5, round_price:1000}`, parameter global Box (bukan per-jenis)
- `settings.calc_letter_bucket_map` — disiapkan sbg fallback lama, **tidak dipakai** karena v1 langsung pakai font-metrics asli (lihat di bawah), bukan bucket heuristic

## Worker endpoints

- `GET/POST/PUT/DELETE /calc-configs(/:id)` — `handleCalcConfigs()` di `worker/index.js`, route di `worker/modules/router-compose.js`
- `POST /calc/letter-width` — `handleCalcLetterWidth()`, reuse mesin opentype yang sama dgn simulator neon landing page (`_loadNeonFontServer`, `_neonCapHeight`, `_NEON_FONT_MAP`) utk hitung lebar teks asli (cm) dari `advanceWidth` glyph, bukan tabel width per-huruf hardcode. Default font `Montserrat`.

## Formula per tab

### Channel Letter
- **Sell** (fixed, tidak berubah — konvensi bisnis existing): `charCount(exclude spasi/koma/dash/titik/titik-dua) × tinggi(cm) × harga_jual_per_cm(jenis)`
- **HPP** — masalah: "I" sempit vs "W" lebar dikenakan harga sama ke customer, tapi biayanya beda nyata. Solusi: **font-metrics ASLI** (bukan bucket heuristic) via `POST /calc/letter-width` (debounce 450ms per baris saat teks/tinggi berubah) → `widthCm` real dari font Montserrat.
  - `area ≈ widthCm × tinggi`
  - kalau jenis punya `material_id`: `hpp = area × Rp/cm²(material) × meta.loading_factor`
  - kalau tidak (default semua seed row v1, admin bisa link nanti via Settings): `hpp = sell × meta.fallback_cost_ratio`
  - **Verified**: "III" vs "WWW" tinggi 30cm sama-sama sell Rp1.800.000, tapi HPP beda 2.71× setelah material ditautkan (jsdom test) — sell-side tetap flat sesuai bisnis, cost-side sekarang proporsional ke lebar asli.

### Neonbox
- **Sell**: `panjang(cm) × lebar(cm) × harga_jual_per_cm²(jenis finishing)`
- **HPP**: **dituntun dari Calculator Umum** (bukan tabel terpisah) — sesuai keputusan user. Admin bikin "resep" (bahan akrilik+rangka+LED dst) via tab Umum, simpan sbg Produk, lalu tautkan `product.id` ke `calc_price_configs.meta.recipe_product_id` per jenis (dropdown produk di Settings). `costPerCm2 = recipe.hpp ÷ (recipe.lebar × recipe.tinggi)` — **dihitung ulang tiap kali**, bukan snapshot beku, jadi otomatis ikut kalau harga bahan resep berubah. `hpp = luas × costPerCm2`. Fallback ke `meta.fallback_cost_ratio × sell` kalau belum ditautkan.

### Box Akrilik
Satu-satunya yang HPP-nya bersih (bukan estimasi) — modal, jasa cutting, jasa fabrikasi eksplisit terpisah dari margin.
- `luas = 2×(P×T) + 2×(L×T) + (tutup? 2:1)×(P×L)` — box selalu punya alas, tutup=Ya nambah 1 tutup lagi
- `modal = luas × harga_per_cm2(tebal)`
- `durasi_menit = ROUNDUP(keliling_total_cm × durasi_cut_factor(tebal) / 60, ke kelipatan round_minutes)`, `jasa_cutting = durasi_menit × cutting_rate`
- `jasa_fabrikasi = flat_fee(fabrikasi)`
- `margin% ditentukan fabrikasi` (bukan pilihan bebas staff) → `hpp = modal+cutting+fabrikasi`, `sell = ROUNDUP((hpp × (1+margin%)) / round_price) × round_price`
- **Verified exact match** vs Excel referensi (P=40,L=35,T=20, Bening 2mm, Lem, tutup=Tidak → HPP Rp204.000, sell Rp245.000, cross-checked cell-by-cell).

## Seed data (dari Excel referensi user)

15 jenis Channel Letter, 4 jenis Neonbox, 4 tebal Box, 3 fabrikasi Box — lihat migration utk angka persis. Semua `material_id`/`recipe_product_id` masih `null` di seed (fallback ratio aktif) — **follow-up**: admin perlu link material/resep produk yang sesuai via Settings > Konfigurasi Kalkulator supaya HPP pakai cost basis asli, bukan fallback ratio.

## Admin UI

Settings page (`pages/settings.js` + card `#calc-cfg-admin-card` di `index.html`), gated `isAdmin()` client-side (dan worker gate admin-only di layer API). Per calc_type: list inline-editable (nama, harga, field meta spesifik per tipe, toggle aktif), tombol "+ Tambah Jenis" (pakai `prompt()` sederhana, ada precedent di `pdf-visual-designer.js`).

## Follow-up yang belum dikerjakan (v1 scope cut)

1. Admin belum link `material_id` (Channel Letter) / `recipe_product_id` (Neonbox) — HPP masih pakai fallback_cost_ratio sampai ditautkan manual
2. `editProdInCalc()` belum support round-trip produk dari 3 tab baru
3. `products.pricing_model`/`calc_type` belum di-set saat save dari tab baru — COGS di `orders-core-handler.js` akan fallback ke `order_items.hpp` aggregate dgn warning "BOM kosong" (perilaku existing yang sudah ada, bukan bug baru — snapshot hpp sudah akurat by design jadi fallback-nya valid)
4. Neonbox multi-row belum tervalidasi lebar (cuma 1 baris tested), Box masih single-form (bukan multi-row) — sesuai scope MVP
