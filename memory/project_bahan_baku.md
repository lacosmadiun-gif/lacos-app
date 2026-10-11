# Modul Bahan Baku — Audit & Implementasi (2026-05-20)

## Arsitektur

- **Page HTML**: `id="page-database"` — tabel dengan pills filter + search
- **Data**: `M` array (materials), `S` array (suppliers) — dimuat via `loadAll()`
- **Key functions**: `rDB()`, `openAddMat()`, `doStokOpname()`, `ctxStokMutasi()`, `getStockAgeBadge()`
- **Context menu**: Edit, Riwayat Harga, Stok Opname, Riwayat Mutasi, Hapus

## Struktur Data Material (array `M`)

Field yang dipakai di frontend: `id`, `n` (nama), `j` (jenis), `s` (supplier nama), `h` (harga beli), `u` (unit), `sq` (stok qty), `sm` (stok minimum), `v1/u1`, `v2/u2` (konversi unit), `created_at`, `updated_at`

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| BB1 | MEDIUM | Stock aging pakai `created_at` → fix ke `updated_at \|\| created_at` (updated_at berubah saat stok bergerak via GR/opname) | ✅ DONE |
| BB2 | MEDIUM | Tambah summary card "Nilai Stok" (`Σ qty × harga_beli`) + card material count di atas tabel | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| BB3 | LOW | Konversi unit terbatas 2 pair (v1/u1, v2/u2 hard-coded) — butuh ubah ke array JSONB di DB |

## Catatan Implementasi BB1

`updated_at` di materials diupdate saat:
- GR (goods receipt) → Worker update `stok_qty`
- Stok Opname → frontend PUT `/materials/:id` dengan `stok_qty` baru

Tidak pakai `stok_mutasi` langsung (tabel itu guarded di Worker, frontend tidak boleh akses langsung).

## Update 2026-06-23

- BB12 DONE: Sort by stok ditambahkan ke tabel Bahan Baku. Header `Stok` menjadi sortable via `sortDB('q')`. `getSV()` handle `col === 'q'` dengan fallback `-1` untuk item null/jasa (sort ke bawah). `sortDB()` extend kolom ke `['n', 'j', 's', 'h', 'q']`.

## Batasan Yang Tidak Boleh Diubah

- **`M` array structure** — dipakai di kalkulasi produk, PO item picker, dan order item picker
- **`loadAll()`** — memuat M sekaligus; jangan pisah tanpa pertimbangan
- **`stok_mutasi` table** — guard di Worker, tidak boleh diakses langsung dari frontend

## Update Debug Lokal 2026-05-25

Selesai:

- BB4 HIGH: schema/seed lokal dilengkapi untuk `material_price_history`, `stok_mutasi`, `purchase_items`, `goods_receipts`, `goods_receipt_items`, `order_timeline`, dan kolom order item yang dipakai Worker/frontend.
- BB5 HIGH: order produk sekarang mengurangi stok material BOM saat status selesai; direct material tetap didukung.
- BB6 HIGH: stok negatif ditolak dari `/stok-mutasi` dan status order tidak berubah kalau stok BOM kurang.
- BB7 MEDIUM: UI riwayat mutasi memperbaiki hitungan stok sebelum/sesudah, unit material, dan link order.
- BB8 MEDIUM: edit material frontend tidak lagi menghapus `sq`, `sm`, `created_at`, `updated_at` lokal; supplier disimpan sebagai nama, bukan id dropdown.
- BB9 MEDIUM: emoji di label/pesan persediaan diganti teks netral.
- BB11 HIGH: HPP keuangan untuk jual material proporsi diperbaiki. Item material sekarang dihitung ke unit dasar dulu sebelum outflow HPP dicatat.

Catatan sisa:

- BB10 HIGH: update stok masih read-then-patch di Worker, belum atomic lintas request. Guard negatif sudah ada, tetapi concurrency penuh sebaiknya dipindah ke RPC/Postgres function.

## Update 2026-07-21 — Supplier jadi single source of truth (material_suppliers)

**Konteks / akar masalah:** dulu ada DUA tempat input supplier yang tabrakan — dropdown "Supplier" tunggal di modal Edit Material (nyimpen ke kolom `materials.supplier`, string nama) DAN modal "Harga Supplier" (`material_suppliers`, multi-supplier, dikubur di context menu). Karena guard rail anti-duplikat nama material, CS yang mau nambah supplier kedua (mis. LOGAM di samping Adi Fortune) malah **overwrite** field supplier baris existing → data supplier lama ketiban.

**Keputusan:** kolom `materials.supplier` DI-DEPRECATE. Supplier per-material sekarang single source of truth di `material_suppliers` (baris `is_default` = supplier utama). Sudah di-backfill dari data lama (36 material → 36 baris default; nama supplier semua ketemu di tabel `suppliers`).

**Yang berubah (commit 5762a4a):**
- Worker `GET /materials`: field `supplier` DITURUNKAN dari `material_suppliers` (embed PostgREST, `is_default || baris pertama`). Shape response TIDAK berubah — `.s` di frontend & mobile tetap dapat string. Kolom `materials.supplier` tidak dibaca lagi (tapi belum di-drop dari schema).
- Worker `POST /materials/:id/suppliers`: supplier PERTAMA otomatis `is_default=true`.
- Worker generator PO reorder (`restock-needs`, `quick-buy-needs`): `supplier_id` + `harga` dari `material_suppliers` default. FIX bug lama yang isi `supplier_id` pakai `m.supplier` (string nama, bukan id).
- Frontend Edit Material: dropdown Supplier DIHAPUS; label "Harga Beli" → "Harga Acuan (Quoting)"; tombol "Kelola Harga Supplier" (fungsi `suppPricesFromMatModal()`, muncul saat edit material tersimpan). `svMat`/import berhenti kirim field `supplier`. `.s` disinkron dari default via `_syncMatDefaultSupplier()`.

**PENTING — deploy:** worker WAJIB di-deploy manual (`cd worker && wrangler deploy`) — belum sempat ke-deploy dari sesi Claude (auth error). Frontend sudah ke-push (auto CF Pages). Frontend baru aman jalan di worker lama (backfill bikin kolom==derive, display identik), tapi fitur derive/auto-default/reorder-fix baru aktif setelah worker deploy.

**Follow-up belum kelar:**
1. **Data Adi Fortune ketiban (2mm & 5mm Transparan):** harga Adi Fortune buat MAG Acrylic Transparan 4x8 2mm & 5mm HILANG (kolom di-overwrite jadi LOGAM). Tidak bisa dipulihkan dari DB — `material_price_history` KOSONG (0 baris, fitur history gak jalan), gak ada PO Adi Fortune buat 2 ketebalan itu. 3mm aman (ada PO Adi Fortune @740k, kebetulan sama dgn LOGAM). Perlu quote ulang ke Adi Fortune, terus isi ke `material_suppliers`.
2. **Drop kolom `materials.supplier`** setelah yakin gak ada pembaca tersisa (Stage 4 — belum dikerjakan; kolom masih ada buat jaga-jaga).
3. **`material_price_history` kosong** — PUT /materials nulis history saat harga_beli berubah tapi tabel tetap 0 baris; kemungkinan write gagal senyap (`.catch(()=>{})`). Perlu diselidiki terpisah.
4. Guard rail duplikat nama material: pesan error sebaiknya arahin ke "pakai Kelola Harga Supplier" biar CS gak overwrite lagi.

Lihat juga [[project_pengadaan]] (avg_cost weighted average dari GR) dan [[project_order_cost_model]] (COGS pakai avg_cost).

## Update 2026-07-21 (lanjutan) — Gap multi-supplier pasca-implementasi

Empat gap dilaporkan setelah fitur multi-supplier live. Perbaikan:

- **Reciprocal view (modul Supplier) buta ke non-default.** `masterSupplierMaterials()` dulu filter `m.s` (nama supplier default tunggal) → material dgn ≥2 supplier cuma muncul di bawah default-nya. FIX: worker `GET /materials` sekarang EXPOSE array lean `suppliers[]` (`{supplier_id, supplier_nama, harga, is_default}`) + `supplier_harga` (harga supplier default) per material — sebelumnya array `material_suppliers` diambil tapi DIBUANG (cuma sisa nama default). Perubahan ADDITIVE (field `supplier` string lama tetap; mobile aman abaikan field baru). Frontend `M` map dapat `.sup[]` + `.sh`; `masterSupplierMaterials` filter by membership di `.sup`.
- **Harga list bahan baku (opsi A, keputusan user).** Kolom Harga tampilkan `.sh` (harga supplier default, aktual) sbg angka utama + `harga_beli` sbg subline "acuan". `harga_beli` TETAP acuan quoting Calculator yang independen — TIDAK di-overwrite saat set default. Fallback ke harga_beli kalau material belum punya supplier.
- **Chevron enrichment.** Expand row (dulu cuma konversi satuan) sekarang juga list harga per-supplier (default ditandai). Chevron muncul kalau ada konversi ATAU ada supplier.
- **`neon-fonts.js` gagal load (Katalog).** BUKAN bug persisten — dicek langsung, produksi serve 200. Transient (race saat CF Pages mid-deploy). Mitigasi: `module-loader.js` `loadScript` sekarang retry 1× (delay 400ms) dgn cache-bust `_r=<ts>` — 1 blip network gak bikin halaman lazy-load rusak permanen sampai reload.

`_syncMatDefaultSupplier()` diperluas: sync `.s`/`.sh`/`.sup` sekaligus dari modal Harga Supplier (list update live tanpa reload penuh).

**Deploy:** worker WAJIB `wrangler deploy` (perubahan GET /materials). Frontend auto CF Pages.

## Potong stok order & kerugian material (2026-10-11)

- Stok bahan order dipotong SEKALI: saat `→ production_done` atau penjualan langsung direct
  `confirmed → done` (orders-core-handler.js 1.46). Dulu order direct dipotong lagi saat `done` —
  79 potongan ganda Agt–Okt 2026, dikoreksi migrasi `20261011014822_koreksi_potong_stok_ganda`
  (diterapkan 11 Okt; arsip `stok_potong_ganda_arsip_20261011`, kompensasi baris `koreksi` ber-`ref_id`
  order; baris asal utuh).
- Mengembalikan potongan ganda hanya membuat 2 bahan tidak minus lagi (bahan minus 73 → 71, 11 Okt
  2026) — sisanya butuh opname pertama.
- `POST /stok-mutasi` (`worker/modules/stok-mutasi-handler.js`): tipe `opname`/`koreksi`/`pembelian`;
  `kerugian` → `koreksi` "Kerugian material: …"; catatan mutasi gagal → stok dikembalikan.

