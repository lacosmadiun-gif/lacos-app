# Rencana Teknis: Biaya Bahan Metode Periodik (Opname Bulanan)

> Disusun 2026-10-08 di branch `claude/focused-mayer-67mjmk`, HEAD `0ca4da2`. Riset kode
> read-only + query BACA ke DB produksi (tidak ada yang ditulis). Nomor baris mengacu ke
> kondisi saat itu — cek ulang sebelum mengedit.
> **Status (2026-10-08): F1–F3 SELESAI di branch, belum dirilis. F4 (transisi) menunggu keputusan §9.**
> - B1 (lookup resep `mat_id`) diperbaiki — `worker/modules/bom-cost.js`. Jurnal Agt–Okt yang
>   terlanjur memuat jasa belum dikoreksi (§7 langkah 0).
> - B2 dipulihkan di migrasi `20261008160000_hpp_periodik_expand.sql`.
> - Semua di belakang `settings.hpp_method='perpetual'`. Saklarnya ada di halaman Stok Opname
>   (izin `settings:manage`) dan hanya bisa dinyalakan sehari sesudah opname terposting.
> - Bergeser dari rancangan: saklar tidak di Pengaturan (syaratnya ada di halaman opname);
>   rasio bahan tampil di halaman Stok Opname, bukan tab Laporan; anggaran belum dipecah per
>   kategori; `pl-orders` belum diganti (§5.5) — masih hitung ulang dari resep.
> - Laporan Penjualan & Expenses sekarang MENGHITUNG jurnal manual ke 5-1001 (belanja tunai
>   cetak stiker/box/print UV; Sep 2026 Rp 698 rb) — dulu ikut terbuang bersama HPP resep.
>
> **Urutan rilis:** migrasi `20261008160000` → Worker → frontend. Worker baru tahan kalau
> migrasinya belum ada (fitur opname gagal, sisanya jalan), tapi jangan dibalik.
> - **Migrasi `20261008160000` SUDAH di produksi** (2026-10-08 16:48 UTC), ikut
>   `20261008140500_keuangan_hapus_policy_mati` (16:46 UTC). Keduanya dijalankan manual di
>   SQL Editor — alat MCP Supabase menahan `DROP POLICY`/blok `DO` sampai dikonfirmasi — lalu
>   dicatat ke `supabase_migrations.schema_migrations` (kolom `statements` berisi rujukan ke
>   file, bukan salinan SQL). Diverifikasi: tabel + RLS tanpa hak anon/authenticated, 4 fungsi
>   hanya `service_role`, `source_type` memuat `stock_count`, `hpp_method='perpetual'`, log
>   Postgres tanpa error. Tinggal Worker + frontend (merge PR).
>
> **Bug lain yang ketemu saat implementasi (belum diperbaiki):**
> - Void penerimaan barang (GR) memasang `status='voided'`, padahal `goods_receipts_status_check`
>   hanya mengizinkan draft/confirmed/partial/completed — void GR selalu gagal.
> - B3: form "kerugian material" mengirim `stok_mutasi` bertipe `kerugian` yang ditolak
>   `stok_mutasi_tipe_check`, setelah jurnal kas-nya terlanjur dibuat.

## 1. Ringkasan

**Masalah.** HPP per order dihitung dari resep (BOM) di kalkulator, padahal tim fabrikasi
memakai bahan di luar resep, lebih banyak, atau lebih sedikit. Fitur audit material per order
ada, tapi terlalu repot — dipakai di **1 dari 258** order selesai sejak 1 Agustus.

**Keputusan arah.** Biaya bahan diakui **per bulan dari hitung fisik**, bukan per order dari resep:

```
biaya bahan bulan ini = stok awal + pembelian − stok akhir (hasil opname)
```

Resep tetap dipakai untuk **menetapkan harga jual** dan sebagai **anggaran pembanding**.

**Hasil yang dituju.**
1. Satu angka laba — Dashboard, Laporan, dan Laba Rugi memakai dasar yang sama.
2. Persediaan di neraca = nilai hitung fisik terakhir (sekarang −Rp 43,5 jt).
3. Rasio bulanan **biaya bahan aktual ÷ HPP anggaran** sebagai umpan balik ke margin kalkulator.
4. Tim lapangan tidak mencatat pemakaian per order.

## 2. Kondisi sekarang

### 2.1 Angka produksi (per 8 Okt 2026)

| Temuan | Angka | Sumber |
|---|---|---|
| Saldo `1-1300 Persediaan` di buku besar | **−Rp 43.451.177** | `journal_lines` |
| Jurnal saldo awal 1 Agt | hanya Kas & Bank ↔ `3-3001`; **persediaan tidak pernah dibuka** | `source_type='opening_balance'` |
| HPP dari order selesai (1 Agt–8 Okt) | Rp 73,7 jt (178 order) | `5-1001`, `order_done` |
| Bahan masuk lewat pembelian | Rp 30,3 jt (42 jurnal; seluruh 70 PO bertipe tunai, 2 masih `confirmed` belum GR) | `1-1300`, `purchase` |
| Pendapatan diakui | Rp 153,3 jt | `4-1*` |
| `stok_mutasi` | 413 `penjualan`, 77 `pembelian`, **0 opname** | |
| Material stok minus | 73 dari 260 (−Rp 36,2 jt) | `materials.stok_qty` |
| Periode tertutup | hanya Juli 2026 — **Agt, Sep, Okt masih terbuka** | `closed_periods` |

Per bulan, versi "beli bahan" vs versi resep:

| Bulan | Pendapatan | Beli bahan | HPP resep |
|---|---|---|---|
| Agt | 56,8 jt | 5,8 jt (10%) | 30,3 jt (53%) |
| Sep | 73,4 jt | 19,5 jt (27%) | 33,7 jt (46%) |
| Okt (s.d. 8) | 22,8 jt | 5,0 jt | 9,7 jt |

**Pareto** (nilai beli + nilai pakai): 77 material bergerak; **18 material = 80%**, 20 = 82%, 30 = 91%.
Opname cukup untuk ±20 material.

### 2.2 Bug yang ditemukan saat riset — memengaruhi transisi

**B1 — Jasa di dalam resep produk ikut jadi HPP dan mengkredit persediaan.**
`orders-core-handler.js:715` dan `finance/engine.ts:168` mencari bahan resep lewat
`row.material_id || row.ref_id`. Kalkulator menyimpan **`mat_id`** (1.472 dari 1.946 baris);
`material_id`, `ref_id`, dan `item_type` **tidak pernah ada** di `products.items`. Lookup selalu
gagal → `bomMaterialHpp = 0` → fallback ke `order_items.hpp` agregat, yang **termasuk jasa**.
Deduksi stok (`orders-core-handler.js:435`) sudah benar memakai `mat_id`, jadi hanya jurnal HPP dan
laporan per order yang kena.

Perkiraan jasa yang masuk `5-1001` (dan keluar dari `1-1300`), dihitung dari proporsi `snap_prop`
baris jasa di resep: **Agt 5,2 jt · Sep 5,6 jt · Okt 2,3 jt ≈ Rp 13,1 jt.** Ini dobel dengan
payroll (`5-4001`). Migrasi `20260825010000_hitung_ulang_agustus_pendapatan_hpp.sql` hanya
mengeluarkan jasa yang berupa baris order `tipe='material'`, bukan jasa di dalam resep produk.

**B2 — Jurnal audit material selalu ditolak DB.** Constraint `journal_entries_source_type_check` di
produksi tidak memuat `order_material_audit`. Nilai itu ditambahkan `20260626100000_add_material_audit.sql`,
lalu hilang saat `20260825130000_hr_payroll_hardening.sql` menulis ulang daftarnya. Sebaliknya,
(`subscription` di produksi berasal dari `20261008140852_langganan.sql`, yang masuk `main` belakangan — bukan drift.)

**B3 — Kerugian material mengurangi kas.** Centang "kerugian" di form Pengeluaran
(`finance-transactions.js:355`) memposting `/pembukuan` outflow: `Dr beban / Cr Kas`. Tidak ada uang
yang keluar; yang berkurang persediaan.

**B4 — Stok opname tidak menjurnal.** `POST /stok-mutasi` (`worker/index.js:1926`) hanya mengubah
`stok_qty`. Buku besar tidak ikut.

**Cut-off.** Jurnal pembelian dibuat saat PO **dikonfirmasi** (`purchase-handler.js:733-770`),
stok fisik bertambah saat **GR**. PO yang dikonfirmasi 30 Okt tapi barangnya datang 2 Nov sudah
menambah `1-1300` Oktober, tapi belum ada di gudang saat dihitung 31 Okt. Rancangan menangani ini
lewat "barang dalam perjalanan" (§3.3).

## 3. Model akuntansi baru

### 3.1 Alur jurnal

```
Selama bulan
  PO dikonfirmasi     Dr 1-1300 Persediaan      / Cr Kas | Hutang Usaha     (tidak berubah)
  Order selesai       pendapatan, pajak, jasa vendor saja — TIDAK ada jurnal HPP
                      HPP resep disimpan ke orders.hpp_anggaran (bukan jurnal)

Akhir bulan — opname diposting
  saldo_buku  = Σ 1-1300 (debit − kredit) s.d. tanggal opname
  nilai_akhir = Σ qty_fisik × harga_satuan (material utama) + barang dalam perjalanan
  selisih     = saldo_buku − nilai_akhir
    selisih > 0   Dr 5-1001 HPP / Cr 1-1300
    selisih < 0   Dr 1-1300 / Cr 5-1001   (jarang — tanda ada pembelian tak tercatat)

Sesudahnya: saldo 1-1300 = nilai_akhir
```

Ini sama dengan rumus "stok awal + pembelian − stok akhir": `saldo_buku` adalah stok awal (hasil
opname lalu) ditambah pembelian bulan ini.

### 3.2 Material utama vs habis pakai

- Flag baru `materials.ikut_opname`. Hanya material ber-flag yang dihitung.
- Material tanpa flag tetap didebit ke `1-1300` saat dibeli, tapi nilainya **0 di opname**, jadi
  seluruh pembeliannya otomatis menjadi HPP di bulan dibeli. Tidak perlu jalur jurnal kedua.
- Pembelian di luar PO (outflow manual ke `5-1002`) tetap beban langsung. Kalau barangnya material
  utama dan masih ada di gudang saat opname, selisih mengoreksinya otomatis. Total biaya bahan tetap
  benar; hanya pembagian `5-1001`/`5-1002` yang bergeser — keduanya tetap dalam kelompok bahan.

### 3.3 Valuasi & barang dalam perjalanan

- **Harga satuan** = `materials.avg_cost` (rata-rata tertimbang GR, `purchase-handler.js:138`),
  fallback `harga_beli`. Disnapshot ke baris opname saat posting supaya angkanya tidak bergeser.
- **Barang dalam perjalanan** = untuk material `ikut_opname` di PO yang sudah dikonfirmasi ≤ tanggal
  opname: `qty PO − qty GR`, dikali `unit_cost` PO. Hanya GR berstatus `confirmed` dengan
  `goods_receipts.created_at` ≤ tanggal opname yang dihitung. `purchases` tidak punya kolom tanggal
  konfirmasi, jadi tanggalnya diambil dari jurnal `purchase` PO itu. Dihitung otomatis dan tampil
  sebagai baris terpisah. Tanpa ini, setiap PO yang belum datang di akhir bulan membengkakkan HPP bulan
  itu. Material habis pakai tidak dihitung di sini — sesuai §3.2, nilainya sudah jadi HPP saat dibeli.

### 3.4 Bulan tanpa opname

Tidak ada jurnal HPP → biaya bahan bulan itu 0, tertumpuk ke opname berikutnya. Karena itu tutup
periode diblok sampai opname bulan itu diposting, kecuali dipilih "tutup tanpa opname" secara eksplisit
(tercatat di `closed_periods.catatan`).

## 4. Skema — migrasi expand

Semua aditif, default aman, constraint hanya **dilebarkan**. Jawaban untuk "kalau kode yang sekarang
online menabrak aturan ini?": tidak ada yang ditabrak — worker lama tidak membaca kolom/tabel baru dan
semua `source_type` lama tetap diizinkan.

```sql
-- 4.1 Saklar metode (settings satu baris, id = 1)
ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS hpp_method text NOT NULL DEFAULT 'perpetual'
    CHECK (hpp_method IN ('perpetual', 'periodic')),
  ADD COLUMN IF NOT EXISTS hpp_periodic_since date;

-- 4.2 Material yang dihitung saat opname
ALTER TABLE materials ADD COLUMN IF NOT EXISTS ikut_opname boolean NOT NULL DEFAULT false;

-- 4.3 HPP resep sebagai anggaran (bukan jurnal)
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS hpp_anggaran numeric,
  ADD COLUMN IF NOT EXISTS hpp_anggaran_tanggal date;   -- tanggal bahan dipotong dari stok

-- 4.4 Catatan saat tutup periode tanpa opname
ALTER TABLE closed_periods ADD COLUMN IF NOT EXISTS catatan text;

-- 4.5 Opname
CREATE TABLE stock_counts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_end    date NOT NULL,
  mode          text NOT NULL DEFAULT 'rutin' CHECK (mode IN ('rutin', 'transisi')),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'void')),
  saldo_buku    numeric,           -- snapshot saat posting
  nilai_fisik   numeric,
  nilai_transit numeric,
  selisih       numeric,
  je_id         uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  catatan       text,
  created_by    uuid,              -- id sesi, sama dengan journal_entries.created_by
  posted_by     uuid,
  posted_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX stock_counts_satu_per_periode ON stock_counts (period_end) WHERE status <> 'void';

CREATE TABLE stock_count_lines (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_count_id uuid NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  material_id    uuid NOT NULL REFERENCES materials(id),
  qty_sistem     numeric,          -- stok_qty saat qty_fisik diisi (lihat §5.2 langkah 9)
  qty_fisik      numeric,          -- NULL = belum dihitung
  harga_satuan   numeric,          -- snapshot saat posting
  catatan        text,
  dihitung_oleh  uuid,
  dihitung_pada  timestamptz,
  UNIQUE (stock_count_id, material_id)
);
-- RLS: ENABLE + policy service_role ALL (pola closed_periods). Diakses hanya lewat Worker.

-- 4.6 source_type: tambah 'stock_count', PULIHKAN 'order_material_audit' (B2),
--     PERTAHANKAN 'subscription' (dari 20261008140852_langganan).
ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'order_payment','purchase','hutang_payment','transfer','manual','order_done','order_ppn','order_pph',
  'closing','order_vendor_jasa','opening_balance','payroll','employee_loan','subscription',
  'order_material_audit','stock_count'));
```

Blok verifikasi di akhir `RAISE EXCEPTION` kalau kolom/tabel tidak terbentuk atau ada `source_type`
di data yang tidak lolos constraint baru. Lolos `node scripts/migration-gate.js`: semua tabel yang
dirujuk (`materials`, `orders`, `settings`, `journal_entries`, `closed_periods`) lahir di riwayat migrasi.

Fungsi Postgres `post_stock_count` (§5.2) ikut di migrasi yang sama.

## 5. Worker

### 5.1 Modul baru `worker/modules/stock-count-handler.js`

Izin dicek **di Worker sejak hari pertama** — `hasPermission` dioper dari `index.js` seperti
`createToolsHandler`. Ini sekaligus preseden untuk rute keuangan lain yang sekarang cuma `requireAuth`.

| Rute | Izin | Fungsi |
|---|---|---|
| `GET /stock-counts` | `database:view` | daftar opname + status |
| `POST /stock-counts` `{period_end, mode}` | `database:stock_adjust` | buat draft; baris = semua material `ikut_opname` |
| `GET /stock-counts/:id` | `database:view` | baris + barang dalam perjalanan + pratinjau selisih (nilai rupiah hanya bila `database:see_hpp`) |
| `PUT /stock-counts/:id/lines` | `database:stock_adjust` | simpan `qty_fisik` per baris (batch, autosave, bisa beberapa orang) |
| `POST /stock-counts/:id/post` | `keuangan:journal_post` | posting — RPC atomik §5.2 |
| `POST /stock-counts/:id/void` | `keuangan:period_closing` | batalkan; hanya bila periodenya masih terbuka |
| `GET /materials/opname-suggest` | `database:view` | usulan material utama: Pareto nilai beli + pakai 90 hari |

### 5.2 Posting atomik — `post_stock_count(p_id uuid, p_actor uuid)`

Satu fungsi Postgres, dipanggil lewat `sbRpc` (pola `hr_payroll_*`). Satu transaksi, jadi tidak ada
lagi "stok sudah bergerak tapi jurnal gagal":

1. `SELECT … FOR UPDATE` header; status harus `draft`.
2. Semua baris harus punya `qty_fisik` (0 harus diisi eksplisit).
3. Tolak kalau `period_end` jatuh di `closed_periods`.
4. `saldo_buku` = Σ `1-1300` dengan `tanggal ≤ period_end`.
5. `nilai_transit` = rumus §3.3.
6. `harga_satuan` per baris = `coalesce(nullif(avg_cost,0), harga_beli, 0)`; `nilai_fisik` = Σ qty × harga.
7. `selisih` = `saldo_buku − (nilai_fisik + nilai_transit)`, dibulatkan ke rupiah.
8. Insert `journal_entries` (`source_type='stock_count'`, `source_id`=id opname, `tanggal`=`period_end`;
   nomor diisi trigger) + 2 baris. Lawan akun: `5-1001` untuk mode `rutin`, akun pilihan §7 untuk
   `transisi`. Selisih 0 → tanpa jurnal.
9. Per baris: `stok_qty = stok_qty_sekarang + (qty_fisik − qty_sistem)` + `stok_mutasi` tipe `opname`.
   Bukan `stok_qty = qty_fisik`: produksi yang memotong stok **sesudah** barang dihitung tidak boleh
   ikut terhapus. Karena itu `qty_sistem` disnapshot saat `qty_fisik` diisi, bukan saat draft dibuat.
10. Header → `posted`, simpan snapshot angka + `je_id`.

Idempotensi: posting kedua kali ditolak oleh langkah 1.

### 5.3 Order selesai — `orders-core-handler.js`

- Hitungan HPP resep dipindah ke fungsi murni baru `worker/modules/hpp-anggaran.js`
  (`computeHppAnggaran(items, matById, prodById)`), dipakai bersama oleh `orders-core-handler.js`,
  `finance/engine.ts`, dan tes. **Perbaiki B1 di sini:** lookup `row.mat_id || row.material_id ||
  row.ref_id` (sama dengan `:435`), jasa dikenali dari `materials.jenis` (case-insensitive) + satuan
  jasa, bukan `row.item_type`.
- `hpp_anggaran` + `hpp_anggaran_tanggal` disimpan saat stok dipotong (`production_done`, atau `done`
  untuk order `direct` — `:445-447`). Bahan dianggap terpakai saat itu, jadi rasio membandingkan bulan
  yang sama. Order yang sampai `done` tanpa potong stok dihitung saat `done`.
- Jurnal COGS (`:878-894`): **dilewati** bila `hpp_method='periodic'` dan `todayDone ≥ hpp_periodic_since`.
  Jurnal pendapatan, PPN/PPh, dan jasa vendor (`5-2004`) tidak berubah.
- Warning re-snapshot harga ("HPP di-update dari X → Y") dihapus di mode periodik — tidak relevan lagi.
  Tersisa satu warning: "order tanpa HPP anggaran — tidak masuk rasio".

### 5.4 Yang ikut berubah

| Tempat | Mode periodik |
|---|---|
| Potong stok dari resep (`:445`) | **tetap jalan**, tapi diperlakukan sebagai *perkiraan* untuk pengingat restock; dikoreksi tiap opname |
| Audit material (`order-material-audit-handler.js`) | catat aktual + koreksi stok perkiraan, **tanpa jurnal** (biaya sudah tertangkap opname). Di mode perpetual, B2 pulih oleh §4.6 |
| Opname per material (`POST /stok-mutasi` tipe `opname`) | tetap untuk koreksi cepat di antara opname, label UI "koreksi stok (tanpa jurnal)" |
| Kerugian material (B3) | hanya `stok_mutasi` tipe `kerugian`, **tanpa jurnal kas**. Di mode perpetual: `Dr beban / Cr 1-1300` |
| `/finance/inventory-reconciliation` | diganti riwayat opname (saldo buku vs nilai fisik per bulan) |

### 5.5 Laporan

**`finance/sales-expenses.ts` (Dashboard + tab default).** Per jurnal, berdasarkan tanggal:
- `tanggal ≥ hpp_periodic_since`: `5-1001` **masuk** `BB-MAT`; pembelian `1-1300` **tidak** dihitung.
- sebelumnya: aturan lama (pembelian tunai `1-1300` masuk, `5-1001` dibuang).

Dengan begitu laporan ini dan Laba Rugi akuntansi bertemu di angka yang sama untuk periode periodik.
Bulan yang belum diopname diberi tanda `biayaBahanMenungguOpname: true` + perkiraan
`Σ hpp_anggaran × rasio rata-rata 3 bulan`. Perkiraan ini **ditampilkan terpisah**, tidak masuk total.

**Baru: `GET /finance/material-ratio?from&to`** (`keuangan:see_laba`) — per bulan:
`aktual` (`5-1001` dari `stock_count` + `5-1002`), `anggaran` (Σ `orders.hpp_anggaran` per
`hpp_anggaran_tanggal`), `rasio`, status opname. Anggaran juga dipecah per `products.kategori`;
aktual hanya total (opname tidak tahu bahan dipakai untuk kategori apa).

**`/finance/pl-orders` → "Margin Anggaran per Order".** Pendapatan dibaca dari jurnal `order_done`
(`4-1*`), bukan pembayaran. HPP = `orders.hpp_anggaran`. Kolom tambahan "perkiraan aktual" =
anggaran × rasio bulan itu. Ini menghapus hitung ulang di `engine.ts:buildOrderPL` yang selama ini
menyimpang dari jurnal (harga beku vs harga hidup, pendapatan = uang diterima).

**`/finance/pl`, neraca, trial balance** — tidak perlu diubah; `5-1001` dan `1-1300` sudah benar
dengan sendirinya.

**`POST /finance/close-period`** (`finance/handler.ts:1287`) — di mode periodik wajib ada opname
`posted` dengan `period_end` yang sama, atau `?tanpa_opname=1` yang disimpan ke `closed_periods.catatan`.

## 6. Frontend

Semua komponen baru ditulis mobile-first dengan kelas di `frontend/styles/`, tanpa `style=` baru
(ratchet `css-debt`).

- **Halaman Stok Opname** — modul lazy `frontend/modules/pages/stock-count.js`, di menu Database.
  - Daftar opname per bulan + status.
  - **Layar hitung, untuk HP di gudang**: satu kartu per material — nama, satuan, input qty fisik,
    catatan; autosave per baris; progres "12/20 dihitung". Perkiraan sistem disembunyikan secara
    default (*blind count*) supaya penghitung tidak sekadar menyalin angka sistem.
  - **Ringkasan untuk Keuangan**: nilai fisik, barang dalam perjalanan, saldo buku, selisih, dan
    pratinjau jurnal yang akan dibuat → tombol Posting.
- **Master material**: toggle "Ikut opname" + tombol "Usulkan dari data" (Pareto).
- **Keuangan › Laporan**: tab baru **Rasio Bahan** (per bulan + anggaran per kategori).
- **Dashboard**: KPI laba diberi sub-label basis; bulan berjalan tanpa opname menampilkan
  "biaya bahan menunggu opname · perkiraan Rp X".
- **Pengaturan**: metode HPP + tanggal mulai (`settings:manage`); terkunci setelah opname periodik
  pertama diposting.

## 7. Transisi (sekali jalan)

| Langkah | Isi | Mode |
|---|---|---|
| 0 | **Koreksi B1 untuk Agt–Okt** (masih terbuka). Migrasi data: per order, `5-1001` & `1-1300` di jurnal HPP diganti nilai material-only yang benar. Ubah baris di tempat, header dipertahankan — preseden `20260825010000`. Arsip + blok verifikasi. Perkiraan ±Rp 13,1 jt kembali ke `1-1300`. | perpetual |
| 1 | Deploy migrasi §4 → Worker → frontend. Perilaku sama, kecuali perbaikan bug + halaman baru. | perpetual |
| 2 | Pilih ±20 material utama (`opname-suggest`). | perpetual |
| 3 | **Opname transisi** di tanggal T (usul: 31 Okt 2026, setelah jam kerja), `mode='transisi'`. Selisih ke akun pilihan §9.1. | perpetual |
| 4 | `hpp_method='periodic'`, `hpp_periodic_since = T+1` (1 Nov). | periodik |
| 5 | 30 Nov: opname rutin pertama → HPP November. | periodik |
| 6 | Tutup periode Agt–Okt setelah angkanya disetujui. | |

Setelah langkah 0, saldo `1-1300` per T kira-kira −Rp 30 jt (ditambah aktivitas sisa Oktober). Jurnal
transisi lalu menaikkannya ke nilai fisik X: `Dr 1-1300 (≈30 jt + X) / Cr akun §9.1`.

## 8. Rilis, rollback, tes

**Urutan:** expand (§4) → deploy Worker + frontend dengan `hpp_method='perpetual'` → transisi §7 →
flip ke `periodic`. Tidak ada langkah contract yang mendesak. Kode jurnal COGS perpetual dibiarkan di
balik saklar minimal dua bulan, baru dihapus di PR terpisah.

**Rollback:** `hpp_method='perpetual'` → jurnal HPP per order kembali untuk order **berikutnya**.
Jurnal `stock_count` yang sudah diposting tetap sah sebagai penyesuaian persediaan.

**Tes — masuk gate `.github/workflows/worker.yml`** (jalur uang sekarang belum punya tes di CI):
- `worker/tests/hpp-anggaran.test.mjs` — fungsi murni: lookup `mat_id`, jasa dikeluarkan (`jenis`
  'Jasa' huruf besar/kecil, satuan jasa), konversi satuan `vol_1/vol_2`, fallback.
- `worker/tests/stock-count.test.mjs` — pglite (pola `crm-migration.test.mjs`): migrasi + `post_stock_count`:
  selisih positif/negatif/nol, barang dalam perjalanan, tolak periode tertutup, posting ganda ditolak,
  void, delta stok saat produksi berjalan sesudah dihitung.
- `scripts/test-sales-expenses.mjs` diperluas untuk basis periodik dan **ditambahkan ke CI**.

## 9. Keputusan yang dibutuhkan

1. **Lawan akun selisih transisi.**
   **Rekomendasi: `3-3001 Laba Ditahan`** (koreksi saldo awal) — sebab paling mungkin adalah stok
   sebelum 1 Agt yang tidak pernah dibuka, dan laba Agt–Okt tidak terdistorsi.
   Alternatif: `5-1001` Oktober — seluruh selisih masuk satu bulan, laba Oktober tidak bermakna.
2. **Koreksi B1 Agt–Okt:** ubah baris di tempat (rekomendasi, sesuai preseden 25 Agt) atau jurnal
   koreksi terpisah per bulan.
3. **Tanggal opname transisi** (usul 31 Okt 2026).
4. **Daftar material utama** — usulan 18–20 teratas dari data.
5. **Siapa menghitung** (`database:stock_adjust`) dan **siapa memposting** (`keuangan:journal_post`);
   blind count ya/tidak.
6. **Harga valuasi:** `avg_cost` (rekomendasi) atau harga beli terakhir.
7. **Persetujuan akuntan/konsultan pajak** atas metode periodik, terutama bila laporan dipakai investor.

## 10. Pembagian pekerjaan

| Fase | Isi | Ukuran |
|---|---|---|
| F1 | Migrasi §4, `hpp-anggaran.js` + perbaikan B1/B2/B3, simpan `hpp_anggaran`, tes unit | kecil–sedang |
| F2 | `stock-count-handler.js` + RPC `post_stock_count`, halaman Stok Opname, toggle material, tes pglite | **terbesar** |
| F3 | Basis periodik di `sales-expenses`, `material-ratio`, `pl-orders` baru, guard tutup periode, label Dashboard | sedang |
| F4 | Migrasi koreksi B1 Agt–Okt, opname transisi, flip saklar | kecil, tapi butuh keputusan §9 |

F1 aman dikerjakan dan dirilis lebih dulu: semuanya di belakang `hpp_method='perpetual'`, dan
perbaikan B1 langsung membuat HPP order baru tidak lagi memuat jasa.
