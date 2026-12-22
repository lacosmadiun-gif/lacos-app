# Lacos WebApp — CLAUDE.md

> Baca `AGENTS.md`, `README.md`, dan `PROJECT_CONTEXT.md` sebelum mulai task apapun.
> Memory ada di `memory/` (dalam repo ini) — baca `memory/MEMORY.md` untuk index lengkap.

## Finance Scope — ACCRUAL ACCOUNTING (Live 2026-06-14)

**Status:** Phase 1-4 complete & deployed. Investor-ready financial reporting.

### Buku baru per 1 Nov 2026 (keputusan pemilik 2 Nov 2026)

Saldo kas/bank aplikasi tidak lagi sama dengan uang riil dan 1-1300 minus ±Rp51 jt (HPP resep per
order). Migrasi `20261102050441_buku_baru_arsip` (**SQL Editor pemilik**, SESUDAH Worker ini online):
- **Arsip**: jurnal < 1 Nov 2026 + `account_transfers`/`closing_harian` < 1 Nov + rincian gaji manualnya →
  `journal_entries_arsip_20261101`, `journal_lines_arsip_20261101`, `account_transfers_arsip_20261101`,
  `closing_harian_arsip_20261101`, `payroll_manual_entries_arsip_20261101` (RLS, tanpa rute aplikasi —
  **dibaca lewat SQL Editor**). FK `je_id` (payroll, kasbon, langganan) jadi NULL; jejaknya di arsip
  (`source_type`/`source_id`). Order, pelanggan, pembayaran order, HR, stok tidak diarsip.
- **Saldo awal 1 Nov** (`source_type='opening_balance'`, tanggal 2026-11-01): Kas Kecil & BCA = saldo riil
  31 Okt (`accounts.saldo_awal` + jurnal per akun, konvensi edit akun); piutang & uang muka dihitung ulang
  dari order/pembayaran (rumus pengakuan pendapatan), kasbon/hutang/hutang gaji/PPN/PPh = buku besar 31 Okt
  yang wajib cocok dengan datanya (meleset → SQL batal); persediaan 0; selisih → 3-3001.
- **Semua Closing Harian yang sudah ada** (juga yang bertanggal November) + jurnal `selisih_kas`-nya ikut
  diarsip: closing 5 Nov 2026 membukukan selisih Rp7,7 jt dari saldo kas lama — dibiarkan, saldo kas
  terkoreksi dua kali (saldo awal + selisih). Closing hari itu diulang sesudah buku baru jalan.
- **Agt–Okt ditutup** (`closed_periods`, catatan "Buku lama"). `findMissingJournals` (repost) melewati
  transaksi di periode tertutup, dan `PUT /orders/:id {repost_journals}` untuk order yang selesai di
  periode tertutup → 422 — tanpa itu seluruh transaksi lama terlihat "belum dijurnal" lalu dijurnal ulang.
- **`settings.hpp_method = 'beban'`** (sejak `hpp_periodic_since` = 2026-11-01; `hpp-method.js`): pembelian
  bahan baku → **Dr 5-1002** (`coaPembelianBahan`), tanpa jurnal HPP per order dan tanpa koreksi 1-1300
  audit bahan (`tanpaJurnalBahanOrder`); potong stok bahan (jumlah) tetap jalan; `hpp_anggaran` tetap
  disimpan. Opname tidak bisa diposting (422) dan saklar metode di aplikasi ditolak (422) — mengubahnya
  butuh saldo awal persediaan, lewat database. Jurnal November yang terlanjur memakai 1-1300 direklas/diarsip.
- Angka saldo riil TIDAK disimpan di repo (file memakai `NULL` + guard); blok berisi angka dikirim lewat
  chat. Tes: `buku-baru-beban.test.mjs`, `buku-baru-migration.test.mjs` (PGlite, data sintetis) di `test:hpp`.
- **Diterapkan 6 Nov 2026.** Saldo awal kas/bank = saldo riil di AWAL 1 Nov, sebelum transaksi November
  yang tercatat di aplikasi — bukan saldo sesudah pemilik mengambil uang lama (3 Nov) atau hasil hitung
  2 Nov: angka itu sudah memuat transaksi November yang juga dijurnal, jadi terhitung dua kali. BCA =
  sisa sesudah pengambilan pemilik (rekening koran) − mutasi bank November sebelum pengambilan itu.
- **Koreksi dari rekening koran BCA 2–5 Nov** (satu blok dengan migrasi, lewat chat; data asal di
  `koreksi_nov_arsip_20261101` + jurnalnya di `journal_*_arsip_20261101`): satu order project dikeluarkan
  dari ERP (ERP khusus retail; kartu Trello-nya dibiarkan), satu pembayaran yang tercatat dua kali
  dihapus, dan pembayaran yang masuk ke rekening pribadi pemilik (QRIS/transfer) dipindah dari 1-1102 ke
  akun baru **1-1104** (`accounts` tipe `bank`, penampung QRIS). Saldo 1-1104 = uang perusahaan yang masih
  di rekening pemilik; diteruskan ke BCA → **Transfer 1-1104 → BCA**. Sesudah QRIS pindah ke rekening
  perusahaan dan saldonya 0, akun ini tidak dipakai lagi. Pengeluaran bank yang belum tercatat (bahan
  project → 1-1600, admin bank → 5-7001) dijurnal manual; sesudahnya BCA aplikasi = rekening koran.
- Ekuitas pembuka (3-3001) bersaldo DEBIT ±Rp2,9 jt: uang yang diambil pemilik ikut memuat uang muka
  pelanggan untuk order yang belum selesai (2-1001 ±Rp5,3 jt) — saat order itu selesai, pendapatan diakui
  tanpa uang masuk. Bukan salah hitung.

### Architecture Overview
- **Journal-only system** — `journal_entries` + `journal_lines` adalah single source of truth
- **Perpetual inventory** — material cost: purchase → asset (1-1300), order done → COGS (5-1001)
- **Accrual revenue** — semua pembayaran → Uang Muka (2-1001), recognized full DPP saat order done + piutang usaha untuk yang belum lunas
- **Auto-journal triggers** — purchase, order done (revenue+COGS+tax), payment, transfer, hutang payment → all via `createJournalEntry()` dengan `ctx.waitUntil()`
- **Inventory reconciliation** — `/finance/inventory-reconciliation?as_of=YYYY-MM-DD` compare journal vs operational stock value

### Key Endpoints
- `GET /finance/trial-balance?from=X&to=Y` — per akun: `saldo_awal`, mutasi periode (`debit`/`kredit`,
  totalnya debit=kredit), `saldo_akhir` (kumulatif, positif = sisi normal) dan `normal_balance`; akun
  bersaldo tanpa mutasi periode ikut
- `GET /finance/general-ledger?coa_id=X&from=X&to=Y` — per-COA running balance; saldo bertanda
  menurut saldo normal akun (positif = sisi normal), `keterangan` kosong → memo jurnal
- `GET /finance/general-ledger?all=1&from=X&to=Y` — semua akun non-header yang punya saldo awal
  atau mutasi → `{period, accounts:[…], total_debit, total_kredit}` (sumber "Excel semua akun")
- `GET /finance/pl-comparative?period1=YYYY-MM&period2=YYYY-MM` — total dua bulan + `rows` per akun
  (`kelompok` pendapatan/hpp/beban), `label1/label2` ("September 2026"), `ada_data` per bulan
- `GET /finance/pl-aggregate?from=X&to=Y` — laba-rugi bulanan
- `GET /finance/neraca?to=YYYY-MM-DD` — balance sheet per-COA (`from` diabaikan)
- `GET /finance/cashflow?from=X&to=Y` — monthly inflow/outflow
- `GET /finance/inventory-reconciliation?as_of=X` — journal vs operational reconciliation
- `GET /finance/order/:id/journal-trail` — audit journal per order
- `POST /finance/close-period?period_end=YYYY-MM-DD` — lock periode + auto-closing entry
- `POST /finance/reopen-period?period_id=X` — unlock (admin)
- `GET /pembukuan?from&to&limit=all` — Mutasi Kas lengkap; tanpa `limit` dipotong ke 500 baris
  terbaru (klien lama)

### Laporan & ekspor Excel (2026-10-10)

Builder per tab di `frontend/modules/pages/finance-export-excel.js` (`_XLS_BUILDER`, ExcelJS).
Angka ditulis sebagai angka, subtotal dijumlah dari barisnya sendiri, persen sebagai pecahan.

- **Buku Besar**: "Excel akun ini" (tombol Export Excel) dan "Excel semua akun" (`?all=1` →
  sheet Ringkasan + Buku Besar berkelompok). Sisi saldo D/K dibaca dari saldo normal akun —
  dulu UI menganggap positif = Dr, sehingga hutang/modal/pendapatan yang normal tampil "salah sisi".
  Pemilih akun = seluruh COA non-header, bukan hanya akun bermutasi.
- **Mutasi Kas**: mengekspor PERSIS baris yang tampil (`_pbBarisTersaring()`, fungsi yang sama dengan
  layar) tanpa kolom saldo — saldo berjalan dari baris tersaring/sebagian tidak bermakna.
- **Komparasi**: bawaan vs bulan sebelumnya; "vs bulan sama tahun lalu" memberi tahu kalau bulan
  pembandingnya belum punya jurnal (data dimulai Agt 2026).
- `/finance/pl` tidak lagi membuang akun beban bersaldo kredit (ikut mengurangi) — sama dengan
  `/pl-aggregate`. Tanggal "Dicetak" di Excel = WIB.
- **Sisi normal = kolom `chart_of_accounts.normal_balance`**, bukan tebakan dari `tipe`
  (`isDebitNormalCoa` di `engine.ts`, `glSisiNormal` di UI). Satu-satunya pengecualian per Okt 2026:
  **3-2001 Prive** — ekuitas bersaldo normal debit; dulu buku besar/Saldo Akun menandainya "sisi salah".
- **Saldo Akun**: kolom Saldo Awal | Debit | Kredit | Saldo Akhir (saldo dengan tanda Dr/Kr; dulu satu
  kolom "Saldo" berisi selisih mutasi bulan itu). "Sisi tidak biasa" = saldo akhir di seberang saldo
  normalnya — dulu dinilai dari mutasi bulan itu, sehingga bank yang sebulan lebih banyak keluar atau
  Uang Muka yang pengakuannya melebihi DP baru ditandai "sisi salah" (2 palsu per bulan, Sep–Okt 2026).
  Akun pendapatan/beban bersaldo kumulatif sejak tutup buku terakhir (per Okt 2026: Juli). Catatan
  Uang Muka = saldo akhir, bukan total kredit periode.

### COA Kode Penting
- `1-1101` Kas Kecil, `1-1102` Bank, `1-1300` Persediaan, `1-1400` PPh Dibayar Dimuka
- `1-1600` **Dana ke Project** (pemilik 5 Nov 2026): uang yang diminta tim project — ERP ini untuk
  retail, jadi dicatat sebagai ASET lewat Kas Keluar (`Dr 1-1600 / Cr kas`), bukan beban; laba rugi
  retail tidak terpotong, saldonya = uang project yang belum kembali. Uang kembali lewat Kas Masuk.
  Ditawarkan di form Kas Keluar/Masuk (`COA_DANA_PROJECT`, `finance-transactions.js`); migrasi
  `20261105093041_akun_dana_ke_project` (sudah diterapkan). Tes: check-erp §13.
- `1-2001` Kendaraan, `1-2091` Akumulasi Penyusutan Kendaraan (aset bersaldo normal kredit)
- `2-1001` Uang Muka Customer, `2-1002` Hutang Usaha, `2-1003` PPN Keluaran, `2-2003` Hutang Leasing
- `3-3001` Laba Ditahan
- `4-1001` Pendapatan Retail (direct orders), `4-1002` Pendapatan Project (design_prod/file_prod)
- `5-1001` HPP Penjualan, `5-1002` Biaya Material, `5-3004` Beban Operasional, `5-3013` Biaya Langganan Software, `5-3014` Selisih Kas (closing harian), `5-7004` Beban Bunga Pinjaman, `5-8001` Beban Penyusutan Kendaraan, `5-9001` Beban PPh

### HPP Calculation & COGS Accuracy
- **HPP is snapshot** — `order_items.hpp` copied from product/material master saat item ditambah
- **Re-snapshot at order done** — uses live material `harga_beli` untuk COGS accuracy (C3 fix)
- **Zero-hpp fallback** — jika hpp=0, fallback ke material cost + warning (C1 fix)
- **Journal & report aligned** — both use same fallback logic (C2 fix)
- **Auto-warning** — jika material cost berubah sejak item add, warning emitted on order done
- **Resep → bahan: satu implementasi** di `worker/modules/bom-cost.js` (potong stok, jurnal HPP, laporan per order). Kalkulator menyimpan bahan resep di field `mat_id` — bukan `material_id`/`ref_id`; lookup yang salah field membuat jasa ikut jadi HPP (Agt–Okt 2026)

### Metode HPP Bahan — perpetual / periodik / beban (periodik dibangun 2026-10-08, belum aktif; beban berlaku 1 Nov 2026 — lihat Buku baru di atas)

`settings.hpp_method` = `perpetual` (default, perilaku lama: HPP per order dari resep) |
`periodic` (HPP bahan sebulan sekali dari opname: saldo 1-1300 − nilai fisik − barang
dalam perjalanan). Rancangan, keputusan terbuka, dan urutan rilis: `docs/HPP_PERIODIK_PLAN.md`.

- Posting/void opname = fungsi DB `post_stock_count` / `void_stock_count` (satu transaksi);
  pratinjau & posting memakai rumus yang sama (`stock_count_hitung`).
- Order selesai selalu menyimpan `orders.hpp_anggaran` (HPP resep, bahan saja) sebagai
  pembanding; di mode periodik jurnal HPP per order dilewati.
- Saklar hanya bisa dinyalakan sehari sesudah opname terposting (saldo awal persediaan).
- Tutup periode di bulan periodik menolak kalau belum ada opname, kecuali `tanpa_opname=1`.

### HR & Payroll — Beban Gaji (Live 2026-08-25)

**Jasa in-house TIDAK dibebankan ke HPP.** Biaya tenaga kerja masuk laporan lewat
payroll, bukan lewat COGS per order. Dua sisi ini saling bergantung — kalau salah
satu dimatikan, biaya tenaga kerja hilang sama sekali dari laba rugi:

- `orders-core-handler.js` Bucket D → HPP material-only dari BOM (jasa di-skip)
- `payroll-handler.js` finalize → `Dr 5-4001 Biaya Gaji`

Jasa di BOM adalah **komponen penetapan harga** (boleh di-markup), bukan cerminan
gaji per job. Membebankannya ke `5-1001` berarti dobel hitung dengan payroll dan
membuat `1-1300 Persediaan` terkredit melebihi nilai material sebenarnya.

**Siklus akuntansi dua langkah:**

```
finalize → Dr 5-4001 Biaya Gaji
             Cr 1-1500 Piutang Kasbon Karyawan   (potongan kasbon)
             Cr 2-1004 Hutang Gaji               (sisa yang harus dibayar)

pay      → Dr 2-1004 Hutang Gaji
             Cr 1-1101/1-1102 Kas/Bank
```

Pencairan kasbon = `Dr 1-1500 / Cr Kas` — kasbon itu **piutang**, bukan beban.
Bebannya baru muncul saat gaji diakui.

**Aturan kasbon (keputusan pemilik 31 Okt 2026)** — karyawan mingguan dulu mencicil lalu kasbon lagi
tiap minggu, sisanya menumpuk. `worker/modules/kasbon-aturan.js`:
- **Plafon** = `settings.payroll_kasbon_plafon_pct` (bawaan 50, Parameter Payroll) % gaji SATU periode
  bayar: mingguan = gaji seminggu (harian: tarif × hari kerja seminggu; bulanan ÷ 52/12), bulanan = gaji
  sebulan (pokok + tunjangan tetap; harian × 26) — tanpa lembur/tunjangan absensi/potongan. Sama dengan
  batas potongan per gajian, jadi kasbon setinggi plafon lunas di gajian berikutnya kalau periodenya penuh.
- **Kasbon lama wajib lunas** — kasbon aktif bersisa > 0 (termasuk baris lama tanpa `employee_id`, lewat
  akunnya) → kasbon baru 422. Setelan/kasbon aktif gagal dibaca → 503.
- **Admin** (`all`) boleh melewati keduanya dengan `lewati_aturan: true` + `alasan_lewati` (≥ 5 huruf) →
  `hr_audit_log` `after.lewati_aturan` + peringatan; pengelola lain 403.
- **Potongan bawaan = lunas di gajian berikutnya** (`potongan: 'lunas'` → `monthly_deduction` = total);
  karyawan keberatan → `potongan: 'cicil'` + `employee_loans.potongan_per_gajian` (per payroll: mingguan
  per minggu). `potonganKasbonPerGajian` (`payroll-compute.js`): per gajian → nominal itu; cicilan = total →
  seluruh sisa (mingguan juga — dulu dibagi proporsional ±4 minggu); cicilan < total (kasbon lama) →
  cicilan bulanan, mingguan proporsional. Batas potongan % tetap; sisanya ke gajian berikutnya.
- `GET /hr/loans/plafon?employee_id=` (`hr:loan_manage`) → plafon, sisa kasbon aktif, pelanggaran,
  `bisa_lewati` — untuk form; angka gaji tidak dikirim (plafon sendiri tetap = % gaji). Form lama yang
  mengirim `monthly_deduction` tetap jalan (cicilan bulanan).
- Migrasi `20261031083229_kasbon_plafon` (expand, sudah diterapkan). Tes: `test-payroll-compute.mjs` (blok
  kasbon), `test-hr-handlers.mjs` (aturan kasbon), `test:hr`, check-erp §6a2.

**Tagihan ganti rugi ke karyawan (pemilik 25 Nov 2026)** — barang rusak dibebankan ke karyawan (pertama:
sticker cetak vendor rusak). Dulu satu-satunya jalan = kasbon, yang selalu menjurnal uang keluar dari kas.
`employee_loans.jenis` = `kasbon` (bawaan) | `ganti_rugi` (CHECK `employee_loans_jenis_check`; migrasi
`20261125055554_tagihan_ganti_rugi_karyawan`, expand, sudah diterapkan). HR → Kasbon → **Tagih Ganti Rugi**
(`openAddGantiRugiModal`, `hr.js`) → `POST /hr/loans {jenis: 'ganti_rugi', coa_kode, notes, total_amount,
potongan}`:
- **Tanpa uang keluar**: `Dr 1-1500 / Cr coa_kode` (biaya yang dipulihkan — pilih akun tempat biaya barang
  itu dulu dicatat, mis. sticker vendor = 5-2004), memo `Tagihan ganti rugi karyawan` (tanpa nama, seperti
  kasbon). Daftar akun = `GET /hr/loans/akun-ganti-rugi` (`hr:loan_manage`): akun non-header 5-* kecuali
  5-4001/5-4002 (SDM), 5-7002/5-7003 (pajak), 5-8001 (penyusutan), ditambah 4-9001 Pendapatan Lain-lain.
- **Alasan wajib** (≥ 5 huruf) — ikut ke catatan payroll: `Potongan ganti rugi Rp X — <alasan>` (+ sisanya
  kalau tidak muat batas potongan). Payroll membaca `jenis, notes` di query kasbon aktif.
- **Bukan kasbon untuk aturan kasbon**: tidak dibatasi plafon dan tidak menahan kasbon baru (`aturanKasbon`
  menyaring `jenis = ganti_rugi`); batas potongan % per gajian tetap berlaku. Potong gaji, Pelunasan, Batalkan
  memakai jalur kasbon (pembalik dibentuk dari baris jurnal aslinya → `Dr akun biaya / Cr 1-1500`), memo
  `Pembatalan/Pelunasan tagihan ganti rugi karyawan`. Audit `hr_audit_log` action `charge`.
- Pertama dipakai: Ari Rp178.500, sticker UV 200×80 rusak (order INV-20261118-001, PO-20261123-001 JET PRINT),
  dicatat lewat SQL 25 Nov dengan bentuk data yang sama (JE-202611-330), dipotong di payroll mingguan 22–28 Nov.
- Tes: `test-hr-handlers.mjs` (blok ganti rugi), `test-payroll-compute.mjs` (catatan ganti rugi), `test:hr`
  (`ganti-rugi-migration.test.mjs`), check-erp §6a2 "ganti rugi".

**Bayar gaji sebagian (pemilik 26 Nov 2026)** — kas belum cukup untuk semua karyawan → sebagian dibayar
dulu. Modal **Bayar Gaji** (`openPayPayrollModal`, `hr.js`) mencentang karyawan (bawaan: semua yang belum
dibayar) → `POST /hr/payroll/:id/pay {account_id, tanggal, item_ids}`; tanpa `item_ids` pada payroll yang
belum mulai dibayar = pembayaran penuh seperti dulu.
- Kolom (migrasi `…_bayar_gaji_sebagian`, expand): `payroll_items.paid_at` + `paid_je_id` (FK jurnal, SET
  NULL) per slip, `payrolls.mulai_dibayar_at` = pembayaran sebagian pertama. Slip diklaim atomik
  (`PATCH …paid_at=is.null`, jumlah meleset → dilepas, 409); satu jurnal per pembayaran `Dr 2-1004 / Cr kas`
  sebesar slip terpilih, memo `Pembayaran gaji … (n dari N karyawan)`; jurnal gagal → slip dilepas (500).
- Status `paid` baru saat SEMUA slip terbayar (`sinkronStatusBayar`); sebelumnya `finalized` +
  `mulai_dibayar_at` = **terkunci seperti paid**: `findPayrollsCovering` memetakannya ke `paid` (koreksi
  absensi/cuti/kalender di rentangnya 409, tidak dibasikan), finalisasi ulang & hapus 422. Kartu: lencana
  "Dibayar sebagian n/N" + sisa, tombol **Bayar Sisa** (payroll yang mulai dibayar tanpa `item_ids` = semua
  sisa slip) dan Batalkan Pembayaran. Slip & cetak slip menyebut status bayar per karyawan
  (`hrSlipPaidAt`: `it.paid_at`, payroll lama = `payrolls.paid_at`).
- **Batal bayar membatalkan SEMUA pembayaran** periode itu (semua jurnal `paid_je_id` slip dihapus, slip
  dikosongkan); periode buku tertutup ditolak. Pembayaran penuh juga menandai tiap slip.
- Tes: `test-hr-handlers.mjs` (blok bayar sebagian), `test:hr` (`bayar-sebagian-migration.test.mjs`),
  check-erp §12b2.

**Kirim slip gaji ke WhatsApp (pemilik 26 Nov 2026)** — kartu payroll final/dibayar → **Kirim Slip WA**
(`openSlipWaModal`, `hr.js`) → `POST /hr/payroll/:id/slip-wa {item_ids, ulang?}` (`hr:payroll_process`).
Panduan & pembuatan template: `docs/SLIP_GAJI_WA.md`.
- Dikirim dari nomor kantor (Dualhook) sebagai **template Meta** (bebas jendela 24 jam): bawaan
  `slip_gaji` bahasa `id` (env `HR_SLIP_WA_TEMPLATE`/`HR_SLIP_WA_LANG`), **header Dokumen + 2 variabel**
  (`{{1}}` nama, `{{2}}` periode). Template dibuat pemilik di WhatsApp Manager; sebelum disetujui Meta
  pengiriman gagal dengan alasan jelas (`slipErrorText`, kode 132001). Nominal gaji hanya di PDF.
- PDF slip dibuat Worker tanpa library (`slip-gaji.js`: Helvetica standar, A5 melintang) — isinya sama
  dengan Cetak Slip (`slipParts`/`slipSummary` = `hrSlipParts`/`hrSlipSummary`, tes membandingkan langsung
  dengan hr.js). Ubah salah satu → ubah keduanya. Disimpan di `CRM_PRIVATE_BUCKET` `hr-slip/…`, diunduh Meta
  lewat `GET /hr/slip-media/:id?exp&sig` (publik, HMAC `APP_SECRET` awalan `hr-slip-link:v1`, 1 jam).
- Riwayat `payroll_slip_sends` (migrasi `20261126121839_slip_gaji_wa`, expand, sudah diterapkan 26 Nov; service_role saja):
  `queued` (indeks unik per slip = kunci klik ganda) → `sent`/`failed`/`uncertain`; webhook Meta →
  `delivered`/`read`/`failed` (`slip-wa-status.js`, dipanggil `applyMetaStatus` kalau wamid bukan pesan
  CRM). **Slip tidak masuk `crm_messages`** — Inbox CRM dibaca CS & Desainer. Slip yang sudah terkirim
  dilewati kecuali `ulang`; payroll basi 409, draft 422. Audit `hr_audit_log` action `slip_wa`.
- Nomor tujuan: `employee_profiles.whatsapp` (62…, `normalizeWhatsapp`; CHECK format), form HR **No.
  WhatsApp**, kolom sensitif (`SENSITIVE_FIELDS`). Kartu slip menampilkan status WA terakhir (embed
  `payroll_slip_sends` di daftar payroll; tabel belum ada → daftar tanpa riwayat).
- Tes: `test:hr` (`slip-gaji-wa.test.mjs`, `slip-gaji-wa-migration.test.mjs`), check-erp §12b2b.

**Periode fleksibel:** `payrolls.pay_cycle` = `monthly` | `weekly`, dengan
`period_start`/`period_end`. `UNIQUE(pay_cycle, period_start, period_end)` —
constraint lama `UNIQUE(period_month, period_year)` sengaja dibuang karena
memblokir 4-5 run mingguan dalam satu bulan. Trigger `trg_payrolls_fill_period`
mengisi periode dari `period_month`/`period_year` kalau NULL (toleransi kode lama).
Karyawan bersiklus `weekly` digaji proporsional per hari kerja — `basic_salary`
tetap disimpan sebagai angka BULANAN.

**Pekerja harian (2026-10-28)** — `employee_profiles.daily_rate` (Rp per hari kerja; NULL = gaji
bulanan). CHECK `employee_profiles_daily_rate_check`: terisi → `basic_salary` = 0, jadi `basic_salary`
tidak pernah bermakna harian. Upah = tarif × hari kerja periode (kalender ikut: libur tidak dibayar),
potongan per hari mangkir = tarif (juga saat rentang absensi 26–25 ≠ periode gaji), lembur mesin =
tarif ÷ `payroll_hours_per_day`; tunjangan absensi mingguan ¼ tetap. Dulu satu-satunya cara gaji
bulanan ÷ hari kerja bulan itu → tarif bergeser (Nov 25 hari vs Okt 27). Form HR: "Dasar Gaji" (Gaji
bulanan / Tarif harian) mengisi salah satu dan mengosongkan yang lain (`buildEmployeePatch`); form lama
yang mengirim `basic_salary: 0` saja tidak menyentuh tarif. Snapshot finalisasi memuat `daily_rate`;
snapshot lama tanpa kolom itu = bulanan. Migrasi `20261028095452_tarif_harian_karyawan` (expand, sudah
diterapkan). Tes: `test-payroll-compute.mjs` (blok tarif harian), `test-hr-handlers.mjs`, `test:hr`,
check-erp "Tarif harian".
- **No work no pay** (keputusan pemilik, 28 Okt): pekerja harian dipotong satu tarif untuk SEMUA hari
  tidak masuk — cuti/sakit/izin yang disetujui juga (`payroll-compute.js`, `cutiDisetujui`); kuota cuti
  tidak menutup mangkirnya; hari tidak masuk apa pun menghapus tunjangan absensi periode itu (jatah
  mingguan 25rb). Kuotanya 0 → cuti tahunan ditolak saat disetujui, jadi ajukan "di luar tanggungan"
  (modal cuti memberitahu). Hari `no_data` (mesin mati) tetap dibayar.

**Kuota cuti (keputusan pemilik, 28 Okt 2026)** = 1 hari per bulan, 12 setahun, aturan mulai Oktober
2026 (kuota 2026 = 3, diisi manual untuk semua karyawan). `kuotaCutiAwal` (`hr-common.js`): profil
baru tanpa kuota = sisa bulan tahun itu sejak bulan masuk (Nov = 2), pekerja harian 0; form HR
mengirim kuota kosong supaya Worker menghitungnya. Tiap Januari (mulai 2027) cron `runLeaveQuotaReset`
→ fungsi DB `hr_leave_quota_annual_reset(tahun)`: aktif = 12, sisa tahun lalu **hangus**, masuk tengah
tahun = sisa bulannya, harian 0, yang keluar sebelum 1 Jan tidak disentuh; sekali per tahun lewat
`hr_leave_quota_resets(year)`, audit `leave_quota`/`annual_reset`. Migrasi
`20261028104220_kuota_cuti_tahunan` (expand, sudah diterapkan). Tes: `test:hr` (fungsi di PGlite),
`test-hr-handlers.mjs` (kuota awal + cron).

**Potongan absen** dihitung dari `attendance_logs` PER HARI: hari kerja yang lewat tanpa
satu pun tap dari SIAPA PUN (termasuk PIN belum dimapping) = `no_data` (mesin/agent mati) —
tidak mangkir, tidak menggugurkan reward, disebut di peringatan payroll. Cuti disetujui
bertipe `annual`/`sick`/`permission` menahan potongan; hanya `unpaid` yang memotong — kecuali
pekerja harian (no work no pay, lihat di atas).

**Parameter di settings** (bukan hardcode): `overtime_rate_per_hour` (default
25000), `payroll_workdays_per_week` (default 6 = Senin–Sabtu), `payroll_cutoff_day`
(default 25, lihat di bawah). Diubah lewat `GET/PUT /hr/payroll/settings`.

**Idempotensi:** finalisasi ulang MEMULIHKAN sisa kasbon dari
`employee_loan_deductions` sebelum menghitung ulang — tanpa itu, kasbon terpotong
lagi dari saldo yang sudah berkurang. Periode berstatus `paid` tidak bisa
difinalisasi ulang.

**Periode gaji bulanan 26 bulan lalu – 25 (keputusan pemilik, 2026-10-31).** Periode GAJI bulanan =
tgl `payroll_cutoff_day`+1 bulan lalu s/d tgl itu (`monthlyPeriod` di `payroll-helper.js`; gaji
Oktober = 26 Sep–25 Okt, 26–31 Okt masuk November); rentang ABSENSI = periodenya. Gaji, prorata
karyawan masuk/keluar, potongan, lembur, reward, dan cuti tak dibayar semuanya dari rentang itu.
NULL = bulan kalender. Bulan gaji (`period_month/year`, label "Payroll Bulanan Oktober 2026") = bulan
tanggal akhir periode. `resolvePeriod(body, cutoff)` menolak rentang lain (dulu 1–10 Okt membayar gaji
sebulan); `{month, year}` (dikirim UI) dan bulan kalender dari klien lama → periode bulan itu;
periode bertanggal tutup lain tetap diterima (payroll tersimpan). Dulu (10–31 Okt) periode gaji =
bulan kalender dengan absensi 26–25 ("dibayar di muka") — `attendanceWindow` masih menurunkan
absensi 26–25 untuk payroll lama berbentuk bulan kalender (di produksi tidak ada: per 31 Okt hanya
satu payroll mingguan). Mingguan tidak berubah (rentang absensi = periode).
- **Payroll custom** (pemilik 22 Des 2026): tombol "Custom Payroll" (HR → Payroll) = hitungan yang sama, Dari/Sampai Tanggal
  boleh diubah, dikirim `{period_start, period_end, custom: true}` (tanpa `custom` aturan lama berlaku).
  Bulan gaji = bulan tanggal akhir. Gaji pokok tetap SEBULAN penuh, jadi server menolak payroll bulanan
  kedua di bulan gaji yang sama (`cekSatuPerBulan`, 409) dan memperingatkan periode <25 / >35 hari.
  Isian awal menyambung akhir payroll bulan sebelumnya (Desember s/d 23 → Januari mulai 24 Des).
  Tanggalnya satu kalender rentang (`dpInitFromEl(id, { range: true })`, nilai "dari/sampai"), dan ada
  Simulasi PDF (tab baru, tidak menyimpan apa pun) di popup dan di hasil hitungan. Tanggal juga bisa
  diketik (`hrBacaTanggal`: 26/11/2026, 26112026, "26 Nov 2026").
  Dikirim dengan `lebih_awal: true` = boleh dihitung sebelum periode selesai (maks 31 hari ke depan);
  hari yang belum lewat tidak dipotong, ada peringatan untuk hitung ulang.
- Selain Custom Payroll, hitung/finalisasi baru boleh saat `att_end ≤ hari ini`; jurnal beban bertanggal
  `min(period_end, hari ini)` (bulanan: tgl 25) dan tutup buku dicek di tanggal itu.
- Finalisasi menyimpan `payrolls.att_start/att_end` dan `snapshot` (setelan + gaji/tunjangan/
  siklus per karyawan). Hitung ulang periode lama memakai keduanya — mengubah tanggal tutup
  atau gaji di profil tidak menggeser payroll yang sudah final (koreksi salah input: hapus
  payroll, finalisasi lagi).
- **Payroll basi** (`stale_since`/`stale_reason`, `markPayrollsStale` di `hr-common.js`): cuti/SPKL
  diputuskan, koreksi absensi, kalender, log mesin baru, mapping PIN, dan edit masa kerja/akun/
  kuota sesudah finalisasi menandai payroll `finalized` yang rentang absensinya (kalender & masa
  kerja: juga periode gajinya) kena — SEBELUM perubahannya disimpan, gagal menandai = ditolak.
  `POST /:id/pay` → 409 sampai difinalisasi ulang (finalisasi ulang membersihkannya). Payroll
  `paid` tetap menolak perubahan absensi (409); edit tanggal keluar ke periode yang sudah dibayar
  hanya diperingatkan (selisihnya manual).
- Bayar: total nol → lunas tanpa jurnal; `paid_at` = tanggal bayar yang dipilih (12.00 WIB).
- Karyawan keluar di periode itu: seluruh sisa kasbon ditagih (sampai batas potongan, sisanya
  diperingatkan "tagih langsung"); kasbon yang dicairkan sesudah periode tidak dipotong.
- Ledger: hari ini yang sudah ada tap = sedang berjalan (telat dihitung, tanpa incomplete/pulang
  cepat); tap pertama sesudah batas jam masuk = `incomplete`; tap 00.00–04.00 WIB ikut hari
  sebelumnya kalau hari itu ada tap (shift malam).

### Aturan telat, tunjangan absensi & lembur mesin (keputusan pemilik, 2026-10-28)

Semuanya parameter `settings` (diubah lewat Absensi → Kebijakan dan HR → Parameter Payroll), nilai
produksi per 28 Okt: hari kerja Senin–Sabtu, **masuk maks 08.15** (`attendance_start_time` 08:15,
toleransi 0) — 08.16 = telat 1 menit.
- **Potongan telat = porsi gaji pokok per menit** (keputusan pemilik 5 Nov 2026,
  `settings.attendance_late_deduction_basis = 'gaji_pokok'`): bulanan = gaji pokok ÷ (hari kerja
  bulan tanggal telat × `payroll_hours_per_day` × 60) — pembagi yang sama dengan tarif lembur mesin;
  harian = tarif ÷ (jam kerja × 60), mis. Rp85.000 telat 240 menit = Rp42.500. Tunjangan di profil
  (`allowance`) tidak ikut. Dihitung per hari di `payroll-compute.js` (`lateFromBasic`). `'per_menit'`
  (bawaan kolom = cara lama) = menit × `attendance_late_deduction_per_minute` (dulu Rp300 untuk
  semua orang). Diubah di Absensi → Kebijakan ("Potongan Telat"). Snapshot payroll sebelum 5 Nov
  tanpa `lateBasis` dihitung ulang dengan `per_menit`. Migrasi `20261105011809_potongan_telat_gaji_pokok`
  (expand, sudah diterapkan). Tes: `test-payroll-compute.mjs` (blok potongan telat), `test:hr`, check-erp §12c.
- **Tunjangan absensi** = `attendance_punctual_reward` 100rb − `attendance_punctual_late_cut` 25rb per
  HARI telat (4× telat = 0, tidak minus). Hilang seluruhnya kalau mangkir, tap tidak lengkap (lupa
  tap — kalau tidak, telat bisa disiasati dengan tidak tap masuk), atau pulang cepat; cuti/sakit/
  izin disetujui tidak menghilangkan (pekerja harian: menghilangkan — no work no pay). **Karyawan mingguan: ¼ per payroll mingguan** (25rb/minggu,
  `WEEKLY_REWARD_SHARE` di `payroll-compute.js`; potongan per telat tidak diskala → telat sekali
  dalam seminggu = 0). `late_cut` 0 = cara lama.
  **Per karyawan (pemilik 7 Nov 2026):** `employee_profiles.tunjangan_absensi` (bawaan true; form HR
  "Tunjangan Absensi" → Dapat / Tidak dapat) — false = Rp0 + catatan (karyawan training). Terpisah dari
  `allowance` (tunjangan tetap di profil): menghapus tunjangan di profil tidak menghapus tunjangan absensi.
  Snapshot finalisasi menyimpannya; snapshot lama tanpa kolom = true. Migrasi
  `20261107111933_tunjangan_absensi_per_karyawan` (expand, sudah diterapkan).
- **Lembur dari tombol Lembur di mesin** (`overtime_start_time` 17:00; NULL = cara lama: SPKL ×
  `overtime_rate_per_hour`). Tap Lembur (kode ZKTeco **4/5** di `attendance_logs.status`) TERAKHIR
  sesudah jam itu; tap Pulang (1) tidak dihitung. Menit dibulatkan ke jam terdekat (17.29 → 0, 17.30
  → 1, 18.10 → 1, 18.45 → 2), dibatasi `overtime_max_hours_per_day`. Tarif = gaji pokok BULANAN ÷
  (hari kerja bulan tanggal lembur × `payroll_hours_per_day` 8), harian = tarif ÷ jam kerja, semua jam
  sama (`overtimeFromPunches` di `attendance-policy.js`, uangnya di `payroll-compute.js`). Hanya hari
  kerja di ledger; lembur Minggu/libur belum dihitung. `overtime_rate_per_hour` (Rp25.000) TIDAK dipakai
  di mode ini — kepala hasil Hitung payroll dulu tetap menulis "lembur Rp 25.000/jam" (menyesatkan),
  kini menyebut rumus gaji pokok (`overtime_mesin`, `hours_per_day` di respons calculate).
- **SPKL disetujui = lembur asli (pemilik 7 Nov 2026)** — dulu tidak dibayar di mode mesin (hanya
  peringatan). Kini jamnya dibayar dengan tarif gaji pokok yang sama (tanggal SPKL; tanpa tanggal =
  akhir rentang absensi). Hari yang punya tap Lembur DAN SPKL = yang TERBESAR, tidak dijumlah (pekerjaan
  yang sama dicatat dua kali), batas per hari tetap. Catatan per karyawan: "Lembur N jam (mesin A jam +
  SPKL B jam)". Setelan `spklMesin` (`payroll-helper.js`) = true; snapshot payroll lama tanpa
  `spklMesin` = false (perilaku lama, tidak bergeser saat dihitung ulang).
- Sumber kode tombol: ADMS (kolom ke-3 ATTLOG) dan agent (byte "status tombol" record mesin, dikirim
  sebagai `status`; cara verifikasi terpisah di `verify_type` — dulu agent mengirim verifikasi di `status`). **Impor XLS "Lap. Log Absen" tidak membawa tombol** (status
  '0') → tidak pernah lembur; perlu parser laporan mesin yang memuat kolom tombol.
- Kolom baru: migrasi `20261028052628_payroll_lembur_mesin_tunjangan` (expand, sudah diterapkan).
  Tes: `scripts/test-attendance-policy.mjs`, `scripts/test-payroll-compute.mjs`, `test:hr`, check-erp §12b.

### Gaji manual → HR (2026-10-10)

Sampai Okt 2026 gaji dicatat lewat Keuangan → Kas Keluar (Dr 5-4001 / Cr kas), satu
jurnal per orang dengan nama di memo — terbaca SEMUA akun yang login (Mutasi Kas, Jurnal,
Buku Besar, ekspor), dan CS (modul `keuangan`) bisa mencatat/menghapusnya. Keputusan
pemilik: Keuangan cukup tahu TOTAL; untuk siapa berapa ada di HR.

- **Akun dijaga** (`worker/modules/gaji-manual.js`, `AKUN_GAJI`): `5-4001` Biaya Gaji,
  `1-1500` Piutang Kasbon, `2-1004` Hutang Gaji. Menulis/menghapus jurnal yang
  menyentuhnya lewat `/pembukuan` (Kas Keluar/Masuk) atau `/finance/journal` butuh izin
  EKSAK `hr:payroll_process` — modul `keuangan` saja TIDAK cukup. Langganan tidak boleh
  memakai akun ini. Upah harian/borongan **5-2001/5-2002 tidak termasuk** (tetap di Keuangan).
- **Memo generik:** jurnalnya bermemo `Gaji karyawan — rincian di HR`, keterangan baris
  dikosongkan. Rinciannya disimpan di `payroll_manual_entries` (service_role saja;
  `nominal` = debit − kredit di akun itu), sinkron: rincian gagal → jurnalnya dibatalkan.
  Jurnal dihapus → rincian ikut (FK CASCADE).
- **Penerima per karyawan** (keputusan pemilik, PR sesudah 10 Okt): Kas Keluar/Masuk akun gaji
  wajib membawa `karyawan: [{employee_id, nominal}]` (bulat > 0, tidak dobel, Σ = nominal,
  profil ada — `validasiRincianKaryawan`) → satu jurnal, satu baris rincian per orang
  (`payroll_manual_entries.employee_id`, FK `employee_profiles` ON DELETE SET NULL); keterangan
  jadi catatan opsional. Kecuali `tanpa_profil: true` ("penerima belum punya profil") →
  keterangan (nama) wajib seperti dulu. Keduanya kosong → 422. Jurnal Manual tetap teks bebas.
- **Dibaca** lewat `GET /hr/payroll/manual?from&to&employee_id` (`hr:payroll_view`) → tab HR
  **Gaji Manual** (kolom Karyawan) dan "Riwayat gaji" di riwayat karyawan.
- **Tautkan / pecah baris lama** — `PUT /hr/payroll/manual/:id` (`hr:payroll_process`),
  `{rincian: [{employee_id|null, nominal}]}`: 1 baris = tautkan/ganti/lepas, > 1 = pecah
  (Σ = |nominal asal|, tanda ikut baris asal). Klaim bersyarat pada `nominal` + `employee_id`
  yang dibaca (0 baris → 409); insert pecahan gagal → baris asal dipulihkan. Jurnal tidak
  disentuh. Audit `hr_audit_log` entity `payroll_manual`, satu baris per karyawan terlibat.
- **Bayar dobel:** hitung/finalisasi payroll memberi peringatan (tidak memblokir) kalau
  karyawannya sudah punya gaji manual `5-4001` bertanggal di rentang gaji ∪ absensi periode itu.
- **Memo kasbon** dari HR juga tanpa nama (`Pencairan/Pembatalan/Pelunasan kasbon karyawan`);
  orangnya ada di `employee_loans` (`source_id` jurnal).
- **Data lama:** migrasi `…_gaji_manual_ke_hr.sql` (dijalankan pemilik di SQL Editor, SESUDAH
  Worker ini online) menggabung jurnal per orang jadi satu jurnal per tanggal bayar,
  memindahkan memo asli ke rincian HR (`sumber='migrasi'`), mengarsip jurnal asal ke
  `journal_gaji_arsip_20261010`, dan membatalkan diri kalau saldo (akun, tanggal) mana pun
  bergeser. Repo ini tidak memuat nama/angka gaji — tes memakai data sintetis.
- **Profil dari keterangan (10 Okt):** migrasi `20261010130000_profil_dari_gaji_manual.sql`
  (dijalankan pemilik di SQL Editor) membuat 9 profil karyawan dari keterangan 31 rincian lama
  (kata baku GAJI/KASBON/MINGGUAN/BULANAN/MAS/MBAH/bagian dibuang, cocok per kata utuh;
  MINGGUAN → weekly) dan menautkan semuanya; arsip `gaji_manual_tautan_arsip_20261010`. Profil
  baru: gaji pokok 0 (payroll melewatinya sampai diisi), status kontrak, tanpa tanggal masuk/akun.
  Baris KASBON ditautkan sebagai bagian gaji (sudah dibukukan ke 5-4001), bukan kasbon HR.

### Langganan — pengeluaran berulang (2026-10-08)

Keuangan → tab **Langganan**: Google Drive, ChatGPT, Claude, CapCut, domain, dsb.
Worker `worker/modules/subscriptions-handler.js`, UI `frontend/modules/pages/finance-langganan.js`,
skema `supabase/migrations/20261008140852_langganan.sql`.

- `subscriptions` (jadwal: `siklus` monthly/yearly, `tanggal_tagih` jangkar 1–31,
  `next_due`) → saat jatuh tempo terbentuk **tagihan** `subscription_charges` berstatus
  `pending`. Pembentuknya fungsi DB `subscription_generate_due(hari_ini)` — dipanggil
  cron worker tiap 5 menit DAN saat `GET /subscriptions`; idempoten lewat
  `UNIQUE(subscription_id, jatuh_tempo)`.
- **Mata uang** `IDR` | `USD` | `EUR` (EUR sejak 6 Nov 2026, langganan Dualhook — CHECK
  `subscriptions_mata_uang_check`, migrasi `20261106081429_langganan_euro`, SQL Editor pemilik).
  Selain IDR, `harga_valas` = harga di mata uang itu (catatan saja; label & pengingat
  "EUR 14"); jurnal tetap rupiah yang terpotong saat bayar. Cicilan wajib IDR.
- **Tagihan tidak dijurnal otomatis.** Langganan berdolar (ChatGPT/Claude) beda rupiahnya
  tiap bulan (kurs + biaya kartu), jadi jurnal baru dibentuk saat tagihan dibayar dengan
  nominal yang benar-benar terpotong: `Dr 5-3013 (atau coa_kode langganan) / Cr kas-bank`,
  `source_type='subscription'`, `source_id` = id tagihan. Jurnalnya **sinkron** — kalau
  gagal, tagihan tidak ditandai lunas (bukan `ctx.waitUntil` + catch yang diam-diam).
- Jurnal `subscription` tidak bisa dihapus dari menu Jurnal; batalkan lewat Riwayat
  (`POST /subscription-charges/:id/reset` — hapus jurnal dulu, baru tagihan dibuka lagi).
  Periode tutup buku ditolak untuk bayar maupun batal.
- Pengingat: notifikasi `type='subscription_due'` + push ke admin & pemegang izin
  `keuangan`, hanya 08.00–20.59 WIB dan hanya tagihan ≤ 3 hari (tagihan susulan dari
  tanggal mulai di masa lalu tidak diingatkan).
- Rute butuh izin modul `keuangan`. Langganan yang pernah dibayar tidak bisa dihapus
  (409) — nonaktifkan.

| Rute | Fungsi |
|---|---|
| `GET/POST /subscriptions`, `PUT/DELETE /subscriptions/:id` | daftar + tagihan + ringkasan / kelola |
| `POST /subscriptions/:id/pay` | bayar tagihan (`charge_id`) atau catat pembayaran di luar jadwal |
| `POST /subscription-charges/:id/skip` · `/reset` | lewati / batalkan bayar-lewati |

### Cicilan & aset tetap (pemilik 29 Okt 2026)

Cicilan pickup (angsuran tetap s/d Nov 2027, dibayar dari BCA). **Angsuran bukan beban**: pokok
mengurangi hutang, hanya bunga yang beban; kendaraannya aset yang disusutkan. Migrasi
`20261029062940_cicilan_aset_tetap` (expand, sudah diterapkan) + `20261029063000_penyusutan_source_type`
(CHECK `source_type` + `'penyusutan'`, dijalankan pemilik di SQL Editor SEBELUM aset pertama dicatat).

- **Langganan `jenis = 'cicilan'`** (form Langganan → Jenis): bulanan & rupiah saja (CHECK), `pokok_awal`
  = sisa pokok saat mulai dicatat, `berakhir` = angsuran terakhir (generator tagihan berhenti di situ;
  boleh juga untuk biaya rutin), `hutang_coa_kode` (bawaan 2-2003), `coa_kode` = akun BUNGA (bawaan 5-7004).
  Sisa pokok = `pokok_awal` − Σ `subscription_charges.pokok` lunas (tidak disimpan dobel).
- **Bayar** → `Dr hutang (pokok) + Dr bunga / Cr kas`, `source_type='subscription'`. Pecahan bawaan =
  anuitas (`statusCicilan`/`bungaEfektif`/`pecahAngsuran` di `subscriptions-handler.js`: bunga efektif dari
  sisa pokok, angsuran, dan jumlah angsuran tersisa; angsuran terakhir melunasi sisa). `bunga` dari bukti
  bayar leasing (termasuk denda) boleh menggantinya; pokok > sisa → 422. CHECK `pokok + bunga = nominal`.
  `GET /subscriptions` menambah `subscriptions[].cicilan` (sisa_pokok, angsuran_tersisa, bunga_bulanan,
  selesai), `charges[].saran`, dan `ringkasan.cicilan_per_bulan`/`sisa_hutang`; `per_bulan` = biaya saja.
- **Aset tetap** — `fixed_assets` (harga, nilai sisa, umur bulan, `mulai_susut`, `jurnal_mulai`) tanpa UI
  (dicatat lewat SQL). Cron 5 menit `runPenyusutan` (`aset-tetap.js`) → fungsi DB
  `fixed_asset_depreciate_due`: satu jurnal `Dr 5-8001 / Cr 1-2091` per bulan yang SUDAH berakhir,
  bertanggal akhir bulan, `source_type='penyusutan'`, idempoten lewat `UNIQUE(asset_id, bulan)`; garis
  lurus, sisa pembulatan di bulan terakhir; bulan di periode tutup buku ditahan (`tertahan`). Penyusutan
  sebelum `jurnal_mulai` = saldo awal akumulasi (`fixed_asset_akumulasi`, jurnal `opening_balance`).
- Tes: `npm --prefix worker run test:langganan` (anuitas, bayar, migrasi + penyusutan di PGlite),
  check-erp §15c (fixture dari handler asli, angka sintetis).

### Closing Harian — tutup kas & rekap harian (2026-10-10)

Menu **Closing Harian** (sidebar Keuangan & "Lainnya" di HP): rekap hari itu (order baru/
selesai/batal, pembayaran per akun — tunai didaftar, PO, barang diterima, bayar hutang, kas
masuk/keluar manual, transfer, gaji/kasbon **total tanpa nama**) + cocokkan uang per akun
kas/bank. Worker `worker/modules/closing-harian-handler.js`, UI
`frontend/modules/pages/closing-harian.js` + `styles/_closing.css`, skema
`supabase/migrations/20261010143052_closing_harian.sql` (Bagian B `…143100_…selisih_kas.sql`
= CHECK `source_type`, dijalankan pemilik di SQL Editor).

- **Saldo seharusnya = menu Akun**: satu helper `worker/modules/saldo-kas.js`
  (`accounts.saldo_awal` + jurnal COA kas 1-11* tertaut, tanpa `opening_balance`);
  `computeAccountBalances` (`/finance/accounts`) memanggilnya juga. Akun tanpa COA tertaut
  tidak ikut closing.
- **Hanya hari ini (WIB)** — uang yang dihitung = uang sekarang. Tanggal lalu baca-saja; hari
  yang terlewat tercakup closing berikutnya (saldo kumulatif). Riwayat per bulan: "tidak
  di-closing" = hari beraktivitas tanpa closing.
- **Selisih KAS dibukukan** saat simpan, sinkron: kurang `Dr 5-3014 / Cr kas`, lebih
  `Dr kas / Cr 5-3014`, `source_type='selisih_kas'`, `source_id` = id closing. Sesudahnya saldo
  kas aplikasi = uang fisik. Jurnal ini tidak bisa dihapus dari Jurnal/Mutasi Kas (hanya
  `manual` yang bisa) — koreksi lewat closing ulang. Selisih **BANK hanya dicatat**
  (penyebabnya dicatat sebagai transaksi). Admin (selain yang closing) diberi tahu tiap selisih
  kas yang dibukukan: bell `type='closing_selisih'`, `ref_id` = tanggal, push `/?closing=D`.
- **Closing ulang = revisi baru** (`UNIQUE(tanggal, revisi)`, append-only). Saldo sudah memuat
  jurnal selisih revisi sebelumnya → hanya selisih BARU yang dibukukan.
- **POST** `{tanggal, revisi_dasar, akun:[{account_id, saldo_sistem, saldo_fisik}], catatan}`:
  server menghitung ulang; saldo/revisi yang dilihat pengguna sudah bergeser atau tekan dobel
  (23505) → 409 + jurnal yang sudah dibuat dihapus; 422 kalau bukan hari ini, kas kosong, atau
  ada selisih tanpa catatan; periode tutup buku ditolak. UI memuat ulang angka tanpa
  menghapus ketikan.
- **"Berubah sesudah closing"**: snapshot `ringkasan.baris` ([je_id, akun, nominal] baris kas
  hari itu, tanpa `selisih_kas`) + saldo per akun dibandingkan saat dibuka — menangkap
  tambahan (termasuk backdate), hapus, edit, dan `saldo_awal` akun yang diubah.
- **Pengingat**: cron 5 menit, sejak `settings.closing_reminder_time` (bawaan 16.30, ubah
  Admin di halaman itu — `PUT /settings` menolak kolom `closing_*`) s/d 21.00 WIB, sekali per
  hari, hanya kalau hari ini ada aktivitas dan belum di-closing. Penerima: pengguna aktif
  ber-`all` / `keuangan` / kunci eksak. Bell `type='closing_harian'`.
- **Izin EKSAK `keuangan:closing_harian`** (Admin lewat `all`, CS lewat modul `keuangan`).
  Sengaja TIDAK di `CHILD_IMPLIES_PARENT`: pemegang `keuangan:view` tidak melihat menunya.
- Tanggal "hari ini" di jurnal balik void PO, terima barang, dan bayar hutang kini `todayWib()`
  (dulu UTC — transaksi 00.00–06.59 WIB tercatat kemarin, jatuh ke closing hari yang salah).
- **Hitung per lembar (pemilik 29 Okt 2026)**: kartu kas menampilkan GAMBAR uang kertas & koin
  (`frontend/modules/pages/closing-pecahan.js`; uang kertas = ilustrasi dari pemilik,
  `frontend/assets/uang/<kunci>.webp` 360px dipotong dari satu lembar gambarnya; koin = SVG seri 2016
  dari pemilik, warnanya diganti ke logam asli — aluminium 100/200/500, nikel 1000 — dirender 192px,
  tinggi petak mengikuti diameter asli lewat `--koin`: 500 > 200 > 1000 > 100), ketuk = +1 lembar,
  −/+/ketik di bawahnya — sengaja tanpa subtotal per baris (angka bertumpuk = noise). Petak
  `auto-fill` ≥ 104px, layar sentuh ≥ 112px (HP 2 kolom) supaya jumlah 3 digit muat di antara dua
  tombol 40px. Total otomatis jadi "Uang dihitung" (terkunci; Kosongkan = kembali ketik
  total). POST `akun[].pecahan` `{k100000: n, …, c100: n}` (kunci `PECAHAN_RUPIAH` di
  `closing-harian-handler.js` — daftar frontend wajib sama), hanya kas, Σ wajib = `saldo_fisik` (422),
  tersimpan di `closing_harian.akun[]` dan tampil sebagai gambar kecil ×n di closing tersimpan.
- **Modal laci**: `settings.closing_modal_laci` `{account_id: rupiah}` per akun kas (migrasi
  `20261029022053_closing_modal_laci`), diubah Admin di kartu kas (`PUT /closing-harian/pengaturan
  {modal_laci}`; 0 menghapus, bukan kas → 422). Closing menampilkan "bisa disetor" = uang dihitung −
  modal + saran lembar yang diambil (pecahan terbesar dulu, `saranSetor`; tidak pas → disebut sisanya).
  **Tidak ada jurnal setoran otomatis** — dicatat sebagai Transfer saat uangnya disetor. Modal saat itu
  ikut tersimpan di `akun[].modal_laci`. Tes: `closing-harian.test.mjs`, check-erp §15b.
- **Tata letak (pemilik 6 Nov 2026)** — urutan = kerja closing: kepala satu baris (tanggal · status ·
  pengingat) → Perlu dicek → Uang → Catatan → **Rekap hari ini** (`<details id="clo-rekap">`: terbuka dari
  tablet, terlipat di HP; isinya Penjualan, Pengadaan, Pengeluaran & lainnya) → Riwayat. Tombol simpan di
  **bilah bawah yang menempel** (`#clo-bar`, `position: sticky` di akhir `#clo-root`; di HP berhenti di atas
  bottom-nav karena padding `.content`) beserta ringkasan per akun (belum dihitung / cocok / kurang-lebih);
  dulu tombolnya di dasar halaman, di bawah seluruh rekap. Kartu kas ≥ 900px: petak uang di kiri, angka &
  "Uang dihitung" di kanan (grid area). HP: gambar uang 56px (dulu rasio 2:1 ±75px). "Lainnya" tidak lagi
  mengulang `purchase`/`hutang_payment` (sudah di Pengadaan; kas untuk PO ditulis di Pengadaan). Teks
  bawaan di bawah kolom uang dihapus (label sudah menyebut wajib/opsional). Panel DEV MODE (Admin) naik di
  atas bilah selama bilah tampil. Tes: check-erp "Closing tata letak/rekap/bilah", "[390] Closing".

| Rute | Fungsi |
|---|---|
| `GET /closing-harian?tanggal=` | rekap + saldo per akun (+ `modal_laci` kas) + closing terakhir & perubahannya |
| `POST /closing-harian` | simpan closing hari ini (revisi berikutnya; kas boleh membawa `pecahan`) |
| `GET /closing-harian/riwayat?from&to` | per hari: closing terakhir / tidak di-closing |
| `GET/PUT /closing-harian/pengaturan` | jam pengingat + modal laci per akun kas (PUT: Admin) |

### Notifikasi (bell) — siapa melihat apa (2026-10-08)

`worker/modules/notifications-handler.js` + `order-notifications.js`; UI di
`frontend/modules/core/app-runtime.js` (bell) & `app-bootstrap.js` (push).

- **`role_tag` = `roles.kind`** (`design`/`cutting`/`production`/`cs`), dicocokkan dengan JWT
  `roleCategory` — **bukan** `role` (= `roles.nama`, bebas diubah admin). Sebelum
  2026-10-08 filter memakai nama peran, sehingga bell Designer/Production/CS selalu kosong.
  Penerima push order juga dicari lewat `roles(kind)`, bukan kolom teks `app_users.role`
  (isinya campuran: `design`, `Production`, `Admin`).
- **Terlihat:** `user_id = saya` ∨ broadcast (`user_id NULL`) dengan `role_tag` = kind saya.
  Admin: semua broadcast + semua `type='order'` (keputusan user) + baris pribadinya.
- **Dibaca:** baris milik saya → kolom `notifications.read` (CRM bergantung padanya);
  baris lain → `notification_reads(notification_id, user_id)`. Flag `read` pada baris
  broadcast **tidak dipakai lagi** — dulu bacaan Admin menghapus "belum dibaca" peran lain.
- `POST /notifications/read-all` (satu request), `POST /notifications/:id/read` (404 kalau
  tidak terlihat). Baris in-app ditulis sebelum push.
- Izin push hanya diminta dari tombol di panel bell (tidak otomatis saat boot). Langganan
  push dikirim ulang tiap boot (mengikat endpoint ke user yang login) dan dilepas saat logout.
- **Push per aplikasi (2026-10-09).** ERP & CRM berbagi `push_subscriptions`; kolom `app`
  (`erp`/`crm`, NULL = klien lama) diisi saat subscribe/kirim ulang tiap boot. Pengirim
  memanggil `sendPushToMany(…, { app })` → `choosePushTargets` per user: langganan aplikasi
  tujuan → baris NULL → aplikasi lain (push tidak hilang; `app` ikut di payload supaya SW
  aplikasi lain membuka URL yang benar). Tanpa ini user yang memasang ERP+CRM menerima
  tiap push dua kali. Rute push di `worker/modules/push-handler.js`.
- **Kartu melayang di dekat lonceng (pemilik 6 Nov 2026)** — `popNotifikasiBaru` di `app-runtime.js`
  (dipanggil `setNotifications`), CSS `.notif-pop*` di `_core.css`. Hanya notifikasi yang masuk
  SESUDAH pengambilan pertama (yang sudah ada saat aplikasi dibuka tidak dimunculkan); klik = buka
  tujuan + tandai dibaca. Hilang sendiri sesudah `NOTIF_POP_MS` (6 dtk) — garis tipis di bawah kartu
  mundur (animasi CSS, durasi `--notif-pop-ms`, bukan token `--dur-*` yang dinolkan reduced-motion;
  kartu ditutup di `animationend`). Lebih dari satu = tumpukan (maks 3, `data-urut`, kartu belakang
  setinggi kartu depan): hanya kartu depan yang menghitung mundur. Hitungan berhenti saat kursor di
  atas tumpukan (terbuka jadi daftar, silang muncul di kartu yang ditunjuk; HP: silang selalu tampil)
  dan saat tab ERP tidak difokus (`.is-jeda`). Tab tersembunyi: belum dimunculkan sampai tab dibuka
  lagi; panel lonceng terbuka: tidak dimunculkan dan kartu yang ada ditutup. Push yang tiba saat tab
  terbuka → SW `postMessage({type:'PUSH_RECEIVED'})` → `refreshNotifications()` (tanpa menunggu
  polling 60 dtk). Tes: check-erp "kartu melayang".
- Panel bell: iPhone di tab Safari (tanpa `PushManager`) → petunjuk *Tambah ke Layar
  Utama*; izin aktif → tombol **Kirim notifikasi uji** (`POST /push/test {endpoint, app}`,
  hanya ke perangkat itu; 404 belum terdaftar, 410 kedaluwarsa, 502 + sebab kalau VAPID /
  layanan push menolak).

### Audit keuangan — aturan sejak 2026-10-09

- **Semua pembacaan jurnal dipaging.** PostgREST memotong hasil top-level di `max_rows`
  (Supabase 1000) berapa pun `limit` yang diminta; menyematkan `journal_lines` tidak
  menolong. Per Okt 2026 jurnal sudah 1.072. Di `finance/handler.ts` pakai `ambilSemua()`
  (membungkus `sbFetchAll` dari `hr-common.js`, wajib `order=` stabil, gagal/terpotong →
  error, bukan laporan separuh); di modul lain pakai `sbFetchAll`. Jangan menulis
  `limit=5000` lagi. `findMissingJournals` yang dulu terpotong membuat repost menggandakan
  jurnal ke-1001 dst. Filter `source_type=neq.x` membuang baris NULL → pakai
  `or=(source_type.is.null,source_type.neq.x)`.
- **Neraca:** laba berjalan = saldo kumulatif semua akun pendapatan/beban sampai `to`,
  closing entry IKUT dihitung — selalu balance, berapa pun (dan bolong pun) periode yang
  ditutup. Param `from` diabaikan (UI dulu mengirim 1 Jan → laba periode tertutup dobel).
- **Tutup buku:** baris closing mengikuti TANDA saldo (akun kontra ke sisi seberang — dulu
  ditaruh negatif dan ditolak CHECK, Sep/Okt tidak bisa ditutup); periode yang belum
  berakhir ditolak; buka kembali = Admin saja dan closing entry wajib terhapus dulu.
- **`roundLinesToRupiah` hanya menyerap sisa pembulatan** (|selisih asal| ≤ jumlah baris);
  jurnal yang memang timpang ditolak, bukan dibengkokkan diam-diam.
- **Tanggal jurnal = WIB** (`todayWib()` / `tanggalWib()` di `journal-repost.js`).
  `toISOString().slice(0,10)` memberi tanggal UTC: pukul 00.00–06.59 WIB jatuh ke kemarin.
- **Jurnal pembayaran:** lawan 1-1200 hanya kalau order SUDAH selesai SAAT pembayaran.
  Repost membaca waktu selesai dari `order_timeline` — repost 20 Agt memakai status
  sekarang dan salah membukukan 13 pembayaran (dikoreksi migrasi `…004331_keuangan_koreksi_saldo`).
- **Order → done di periode tertutup** ditolak SEBELUM klaim status (dulu sesudah klaim
  + potong stok → order 'done' tanpa jurnal). Idempotensi pendapatan memeriksa memo
  `Pengakuan Pendapatan*`, bukan sembarang `order_done`. PPN+PPh: piutang terbuka = DPP +
  PPN − dibayar.
- **Konfirmasi PO** diklaim atomik (`PATCH …&status=eq.draft`) sebelum hutang & jurnal;
  jurnalnya di-await, gagal → PO kembali draft.
- **Transfer & saldo awal akun:** transfer/akun di periode tertutup ditolak; edit transfer
  tanpa `tanggal` mempertahankan tanggal lama; jurnal saldo awal hanya disentuh kalau
  `saldo_awal` benar-benar berubah dan tanggal aslinya dipertahankan (dulu tiap simpan
  akun memindahkannya ke hari ini).
- **Hapus pembayaran order:** order done ditolak (pakai Refund), periode tertutup ditolak,
  total bersih tidak boleh jadi negatif, jurnal dihapus lebih dulu dan wajib berhasil.
  Item order PUT/DELETE disaring `order_id` dari URL.

**Refund** (`order-payment-handler.js`, tombol "Refund ke pelanggan" di modal order):
baris `order_payments` `tipe='refund'` bernilai NEGATIF — semua penjumlahan `nominal`
(sisa tagihan, CRM, P&L per order, pengakuan pendapatan) otomatis bersih. Jurnal sinkron
`Dr 2-1001 / Cr kas-bank`; gagal → baris refund dibatalkan. Batas: uang yang sudah
diterima; order selesai hanya kelebihan bayar yang tersisa di Uang Muka order itu. Izin
EKSAK `penjualan:refund` (modul `penjualan` ikut memberi) — pemegang `penjualan:payments`
saja tidak bisa. DB: CHECK `order_payments_tipe_check` + `order_payments_nominal_tanda_check`
(migrasi `20261009150000`, dijalankan pemilik di SQL Editor karena butuh DROP CONSTRAINT).
Jangan lagi mencatat refund sebagai jurnal manual ke akun pendapatan yang ditautkan ke
order — `pl-orders` akan menghitungnya dua kali.

**Pembayaran tunai — uang diterima & kembalian (2026-10-27)** (`orders-items-payments.js`
`hitungKembalian`, hanya UI): form Catat Pembayaran dengan akun ber-`accounts.tipe = 'kas'` menampilkan
"Uang dari pelanggan" + pilihan cepat (Uang pas, pecahan di atas tagihan) → kembalian. **Nominal yang
dicatat tetap tagihan** (jurnal & saldo kas = uang yang tinggal di laci); uang diterima & kembalian
hanya di `order_payments.catatan` (`Tunai — diterima Rp X, kembalian Rp Y`, tampil di Riwayat Bayar).
Nominal tunai > sisa tagihan tanpa uang diterima → tawaran "Hitung kembalian" + konfirmasi sebelum
POST — uang pelanggan yang diketik sebagai nominal dulu menggelembungkan kas sebesar kembaliannya
(selisih di Closing Harian). Worker tidak berubah. Tes: check-erp §11b.

Tes: `npm --prefix worker run test:keuangan` — memakai emulator PostgREST bersama
`scripts/postgrest-emulator.mjs` (baca + tulis + `maxRows` 1000) yang juga dipakai
`scripts/gen-erp-fixtures.mjs`.

### RLS & Permissions

**Penjaga input di depan router (audit keamanan 26 Nov 2026)** — `worker/modules/input-guard.js`.
Worker merangkai id/filter dari path, query, dan body ke URL PostgREST tanpa escape di ±750 tempat,
lalu memanggilnya dengan service_role. Dulu `GET /tasks?status=todo%26select%3D…app_users(employee_profiles(*))`
dari akun Desainer membaca gaji/KTP/rekening, dan `PUT /customers/<id>&select=…orders(…)` membaca uang
order. Sekarang, untuk SEMUA rute (kecuali webhook CRM yang memvalidasi sendiri):
- path hanya `A-Z a-z 0-9 / _ . ~ % : @ + -` → selain itu 400;
- nilai query tanpa `& # ( ) , *` — kecuali teks bebas `search`/`q` (tujuannya WAJIB `encodeURIComponent`)
  dan `filter`/`with`/`cursor`/`url`/`jaringan`/`folder` (boleh koma/kurung, tetap tanpa `&`/`#`);
  `/iclock` cukup tanpa `&`/`#`;
- body JSON ≤ 256 KB: string di kunci id/tanggal/kode (`id`, `*_id(s)`, `tanggal`, `*_date`, `start`,
  `end`, `from`, `to`, `period_*`, `jatuh_tempo`, `as_of`, `kode`, `coa_kode`) tanpa `& # ( ) , *`.
Kunci body baru yang dirangkai ke URL tapi tidak cocok pola itu: validasi di handler (`isUuid`, `isIsoDate`)
atau `encodeURIComponent`. Tes: `tests/keamanan-input.test.mjs` (di `test:akses`).

- **Proxy Trello** (`/trello/proxy-image`, publik karena `<img src>`) hanya menerima unduhan lampiran kartu
  `…/1/cards/<id>/attachments/<id>/(previews/<id>/)download/…` tanpa query, plus bucket S3/CDN lama —
  dulu prefiks `https://trello.com/` cukup, sehingga seluruh workspace terbaca tanpa login. Gambar & PDF
  tampil; jenis lain diunduh, `nosniff` + CSP sandbox (`worker/modules/trello-proxy.js`).
- **Pendaftaran mandiri tidak memilih peran**: `role_id` kiriman diabaikan, `/auth/roles` publik = `[]`.
  `PUT /users/:id` menolak `active: true` tanpa peran (422) — tanpa peran, login memberi izin bawaan CS.
  Di User Manager, "Setujui" membuka form Edit untuk memilih peran.
- `/public/estimate`: `product_id`/`finishing_ids` wajib UUID, `variant_id` UUID atau `default:<uuid>`;
  `/public/portfolio?brand=` hanya `A-Za-z0-9_-`.

**Izin tulis per rute (audit 26 Nov 2026, PR 2)** — `worker/modules/izin-tulis.js`, dipanggil `index.js`
sebelum `composeProtectedRoutes`. Dulu rute ini cukup "sudah login": Desainer/Produksi bisa mengonfirmasi
PO tunai, membayar/menghapus pembayaran hutang (kas keluar), mengubah stok & harga bahan, menghapus order
selesai beserta jurnalnya, mengubah harga katalog publik & rekening di template invoice. Tulis = izin
EKSAK (`hasExactPerm`: `all`, modul utuh, atau kuncinya); baca = `hasPermission` (kunci `:view` cukup).

| Rute (selain GET kecuali disebut) | Izin |
|---|---|
| `/purchases` buat/ubah draft/item/terima barang | `pengadaan:create` |
| `/purchases` konfirmasi (`status: confirmed`), `/void`, batal penerimaan | `pengadaan:approve`; PO **tunai** + `keuangan:cash_out`/`transactions_create` (di `purchase-handler`) |
| `GET /purchases` | `pengadaan` atau `keuangan` |
| `/hutang/:id/payments` bayar & hapus | `keuangan:cash_out` / `transactions_create` |
| `/stok-mutasi` POST · GET | `database:stock_adjust` · `database`/`produk`/`keuangan` |
| `/materials` POST · PUT/DELETE · `/materials/:id/suppliers` | `database:create` · `database:edit` · `database:edit`/`supplier:prices` |
| `/suppliers` | `supplier:manage` |
| `/data-dump` (jenis bahan) | `database:edit` |
| `/templates` (template kalkulator) | modul `calc` (hierarkis — tidak ada kunci tulis) |
| `/products` POST · PUT · DELETE | `produk:create` · `produk:edit`/`katalog:edit_price` · `produk:delete` |
| `/product-variants`, `/finishing-options` | `katalog:edit_price` / `produk:edit` |
| `/customers` POST/PUT · DELETE | `pelanggan:manage`/`penjualan:create`/`penjualan:edit` · `pelanggan:manage` |
| `/leads` tulis · GET | `marketing:leads_manage` · `marketing` |
| `/pdf-templates` | `settings:print_format` |
| `/tools`, `/tool-loans`, `/tool-maintenances` (baca juga) | `tools` |
| `/orders/:id/material-audit` | `timeline:material_audit` |
| `DELETE /orders/:id` | `penjualan:delete` + hanya draft/penawaran/batal **tanpa pembayaran & tanpa potong stok** (422; order selesai = koreksi lewat Refund/jurnal). UI: tombol Hapus hanya di order batal |
| `PUT /orders/:id {repost_journals}` | `keuangan:journal_manage` |
| `/subscriptions`, `/subscription-charges` | `keuangan:cash_out` / `transactions_create` |
| `/portfolio`, `/brand-logos` · `/articles`, `/ai/generate-*` | `portfolio:manage` · `blog:manage` (dulu `marketing` hierarkis: `leads:view` cukup) |
| `/media/upload` | folder `avatars` (JPG/PNG/WebP) semua akun; folder lain `media:upload`/`produk:create`/`produk:edit`/`settings:manage`; folder `[a-z0-9_-]`; Content-Type dari ekstensi |
| `/media/delete`, `/media/reindex-ocr` | `media:upload` |
| `PUT /settings` | `settings-guard.js` kini eksak: `neon_font_divisors` = `katalog:edit_price`, hero = `media:upload` |
| `/stock-counts` tulis | eksak (`database:edit`/`stock_adjust`, `keuangan:journal_post`/`period_closing`) |

Peran produksi 26 Nov 2026 tetap lolos untuk pekerjaannya (CS memegang modul pengadaan/supplier/database/
produk/pelanggan/penjualan/keuangan; Produksi & Cetak modul `database`; Desainer `timeline:material_audit`
+ kunci calc; Marketing `marketing:leads_manage`, `portfolio:manage`, `blog:manage`, `media:upload`).
Tes: `tests/izin-tulis.test.mjs` (di `test:akses`) — izin peran disalin dari tabel `roles` produksi.
Belum dijaga (usul berikutnya): `GET /settings` mengirim baris utuh (termasuk titik kantor absen selfie),
izin tulis status order, `/tasks`.
- Tabel order & keuangan hanya bisa dibaca `service_role` (anon/authenticated tanpa SELECT) —
  **Worker satu-satunya pintu**, jadi izin baca ditegakkan di sana, bukan di layar.
- **Membaca** (sejak 2026-10-11; dulu semua yang login), lewat `hasPermission` modul Worker:

| Data | Izin | Tanpa izin |
|---|---|---|
| `GET /finance/*` (laporan, jurnal, buku besar, transfer, `settings/hpp`) | `keuangan` | 403 |
| `GET /finance/settings/ppn` | semua yang login | — |
| `GET /finance/accounts` | `keuangan` = dengan saldo; `penjualan` / `pengadaan` / `hr:payroll_process` / `hr:loan_manage` = `{id, nama, tipe}` | `[]` (200) |
| `GET /pembukuan` | `keuangan` | 403 |
| `GET /hutang*` | `keuangan` atau `pengadaan` | 403 |
| uang order — lihat **Izin data penjualan** di bawah | `penjualan` atau `keuangan` | disensor (200) |

- **Menulis** (`/finance/*` selain GET) memakai izin EKSAK (`hasExactPerm`: `all`, modul
  `keuangan`, atau kuncinya) — bukan `hasPermission` Worker, yang meloloskan pemegang
  `keuangan:view` sebagai `keuangan:journal_manage` (2026-10-09):

| Rute tulis | Izin |
|---|---|
| journal, coa, settings/ppn, CRUD akun kas/bank | `keuangan:journal_manage` / `journal_post` / `journal_edit` |
| accounts/transfers | `keuangan:transactions_create` / `cash_in` / `cash_out` |
| close-period | `keuangan:period_closing` |
| reopen-period, POST repost-missing-journals | Admin (`all`) |
| settings/hpp (PUT) | `settings:manage` (tetap) |
| `/pembukuan` POST inflow / outflow, DELETE | `cash_in` / `cash_out` (atau `transactions_create`) |
| …dan jurnal yang menyentuh 5-4001 / 1-1500 / 2-1004 (pembukuan & journal) | **ditambah** `hr:payroll_process` (2026-10-10) |
| `/orders/:id/payments` bayar / refund | `penjualan:payments` / `penjualan:refund` |
| `/closing-harian` (semua rute, baca juga) | `keuangan:closing_harian`; ubah jam pengingat = Admin |

  Per 9 Okt 2026: Admin (`all`) dan Customer Service (modul `keuangan` + `penjualan`) bisa
  semuanya — kecuali akun gaji/kasbon/hutang gaji sejak 10 Okt (CS tidak punya
  `hr:payroll_process`); Designer, Production, Digital Marketing tidak punya izin keuangan.

**Izin data penjualan (2026-10-11)** — `worker/modules/order-money.js`, ditegakkan di
`router-compose.js`. Uang order (`_total`, `_paid`, `diskon`, `diskon_flat`, `dpp_nominal`,
`hpp_anggaran*`; item `harga_satuan`, `hpp`, `h`; pembayaran; SPH) hanya untuk `penjualan` atau
`keuangan` (Admin lewat `all`; token lama lewat `resolveDefaultPermissions`). Dulu hanya
disembunyikan di layar — respons Worker memuatnya untuk Desainer, Produksi, dan Marketing.
- Rute yang dipanggil klien SEMUA peran **disensor (200), bukan 403** — tab lama tidak memunculkan
  toast: `/orders` (paged & lama), `/orders/:id`, `/timeline-orders`, items, payments (→ `[]`),
  documents (SPH dibuang; SPK tanpa angka uang — spesifikasi, material, catatan produksi tetap).
  Respons POST/PUT order & item ikut disensor.
- **Penjaga tulis:** kolom uang di body PUT/POST order & item dari peran tanpa izin uang dibuang
  sebelum ke handler (klien tersensor tidak boleh mengirim balik nol ke harga). POST SPH → 403;
  SPK boleh, angka uangnya tidak disimpan.
- Id order/item/dokumen di path wajib UUID dan `?status=` wajib nama status (`workflow.js`) — 400,
  untuk semua peran. Keduanya dirangkai ke query PostgREST tanpa escape: id berisi `&` dulu bisa
  menyelipkan `select=*,order_payments(*)`.
- Pemanggil internal CRM (`erp.orders` di `index.js`) memakai handler langsung, tidak tersensor.
- UI: `bolehLihatUangOrder()` (`app-runtime.js`, aturan sama). Tanpa izin `penjualan`, `openOrd`
  SELALU mode Timeline baca-saja (Dashboard, Ctrl+K, Pelanggan) dan tidak meminta payments/SPH/akun.
  Dashboard "ops" tanpa izin uang: kartu hitungan, tanpa piutang & `/hutang`.
- Tes: `npm --prefix worker run test:akses` (lewat `fetch` Worker asli + emulator, izin persis
  peran produksi); harness ERP menyensor mock dengan modul yang sama; `check-erp.mjs` §17.
- Di luar cakupan (usul berikutnya): izin TULIS order (batal/hapus/status cukup login),
  `harga_beli` di audit material, harga `/purchases` & katalog.
- **CRM ikut aturan ini (2026-10-12):** nilai pelanggan, estimasi peluang, harga order ERP, SPH, dan
  Laporan CRM hanya untuk `penjualan`/`keuangan` (`moneyOk` di `worker/modules/crm/handler.js`) —
  Desainer yang membantu CS di Inbox melihat kontak/peluang/order tanpa angka. Detail: `crm/README.md`.

**`PUT /settings` dijaga per kolom (2026-10-09)** — `worker/modules/settings-guard.js`.
Sebelumnya cukup "sudah login": akun mana pun bisa mengubah margin harga, PPN, metode
HPP, aturan absensi/payroll, atau `crm_policy`. Kini hanya kolom yang punya penulis di UI:

| Kolom | Izin | Penulis |
|---|---|---|
| `margin`, `margin1–3`, `pembulatan` | `settings:manage` | Pengaturan ERP |
| `neon_font_divisors` | `katalog` | Katalog Publik → Neon Fonts |
| `hero_video_url`, `hero_video_mobile_url`, `hero_poster_url` | `marketing` | CMS |

Kolom lain **ditolak 422, juga untuk admin** — ubah lewat endpointnya (`/finance/settings/ppn`,
Metode HPP di Keuangan, `/hr/payroll/settings`, `/crm/settings`); endpoint itu memvalidasi
dan mengunci (mis. saklar HPP periodik). Kolom yang nilainya sama dengan yang tersimpan
dilewati, jadi klien yang mengirim balik objek GET utuh tetap jalan. Kolom baru yang
ditulis lewat `PUT /settings` wajib didaftarkan di `SETTINGS_WRITABLE` beserta izinnya.

**HR adalah pengecualian** — `hr-handler.js`, `payroll-handler.js`, dan
`attendance-handler.js` menjaga izin per-rute lewat `hrCaps` / `attendanceCaps`
(`hr-common.js`, izin EKSAK — izin induk tidak memberi izin anak), bukan
`hasPermission` Worker. Data HR memuat gaji pokok, KTP, alamat, dan rekening bank;
sebelumnya seluruh rute `/hr/*` hanya menuntut "sudah login", sehingga operator
mana pun bisa membacanya.

| Rute | Izin |
|---|---|
| `POST/PUT /hr/employees` | `hr:employee_manage` |
| `GET /hr/employees` | `hr:view` — tanpa izin, dipersempit ke profil sendiri |
| `POST /hr/leaves`, `/hr/overtime` | siapa saja, tapi `user_id` **dipaksa** ke pemilik sesi |
| `GET /hr/leaves` | `hr:leave_manage` / `hr:view` — `hr:view` saja: alasan & lampiran cuti orang lain dikosongkan (2026-10-10) |
| `PUT /hr/leaves/:id`, `/hr/overtime/:id` | `hr:leave_manage` / `hr:overtime_manage` — non-admin wajib punya profil tertaut (403) |
| `GET/POST /hr/loans` | `hr:loan_manage` — pencairan uang bukan self-service; tanpa izin GET = kasbon sendiri (`hr:view` saja TIDAK cukup, 2026-10-09); non-admin wajib punya profil tertaut |
| `GET /hr/loans/plafon` | `hr:loan_manage` — status aturan kasbon untuk form (plafon, kasbon belum lunas) |
| `/hr/payroll/calculate`, `/settings` (GET), `GET /hr/payroll/manual` | `hr:payroll_view` |
| `/hr/payroll/finalize`, `/:id/pay`, `/settings` (PUT) | `hr:payroll_process` |
| `POST /attendance/import-xls` | `absensi:import` (CS) atau `absensi:manage_all` — PIN milik pengimpor dilewati (kecuali admin) |
| koreksi absensi berstatus `sick`/`permission` (buat, ubah, hapus) | `absensi:manage_all` **dan** `hr:leave_manage` |
| rute `/attendance/*` lain (device, mapping, koreksi, kalender, laporan) | `absensi:manage_all` |

"Milik sendiri" (pemisahan tugas) dicocokkan lewat akun DAN id profil; daftar milik sendiri
(cuti/SPKL/kasbon tanpa izin) disaring per `employee_id` — `user_id` hanya untuk baris lama tanpa
`employee_id`, supaya akun yang dipindah ke karyawan lain tidak membawa data pemilik lamanya.
Edit karyawan memakai kunci optimistis (`_updated_at` dari form → 409); kasbon & pelunasan
idempoten lewat `client_ref` (overload RPC `hr_loan_apply_repayment` 8 argumen); SPKL total
≤ 24 jam per hari di semua hari, batas hari kerja dicek ulang saat disetujui.

**Absensi — aturan sejak audit 2026-10-09** (HR belum dipakai di produksi per tanggal
itu: 0 karyawan, 0 payroll, 0 log absensi):

- **ADMS hanya untuk perangkat ber-`attendance_devices.source = 'adms'`.** `/iclock/*` tidak
  berautentikasi; dulu perangkat apa pun berstatus `online` diterima — termasuk ID agent
  (`ZKT-LOCAL-01` ada di repo) dan namespace impor XLS — jadi siapa pun bisa mengirim tap
  palsu yang masuk payroll. `source`: `adms` (daftar sendiri → pending → disetujui),
  `agent` (jalur bersecret), `xls` (impor). NULL ditolak; menyetujui perangkat NULL di tab
  Device menjadikannya `adms` — kecuali ID impor (`zkteco-xls-import`/`xls-import`), yang selalu
  `xls` dan ditolak `/iclock` tanpa didaftarkan. Agent yang memakai SN berstatus pendaftaran ADMS
  `pending` (belum pernah disetujui) mengambil alih sumbernya jadi `agent`.
- **Jangan mem-probe `/iclock` di produksi** untuk verifikasi: endpoint itu MENULIS — SN baru
  terdaftar `pending`, SN yang ada di-*touch* (`ip`, `last_seen_at` tertimpa IP pemanggil).
  Pernah terjadi 2026-10-09 (IP agent kantor tertimpa, baris pending ID impor terbentuk).
  Verifikasi lewat tes handler + SQL baca saja.
- **Dilacak mulai tap pertama.** Hari sebelum tap mesin pertama karyawan (RPC
  `hr_attendance_first_tap`, `attendance-policy.js` `trackedSince`) = `untracked`, bukan
  mangkir. Dulu cukup "punya mapping PIN", sehingga hari sebelum mesin dipakai memotong
  gaji/kuota. Karyawan yang belum pernah tap tidak dilacak sama sekali.
- **Pulang cepat** (`settings.attendance_end_time`, NULL = mati): tap pulang sebelum jam
  pulang → `early_leave_minutes`; hanya penanda + menggugurkan reward kehadiran seperti
  telat. **Tidak memotong gaji** (keputusan pemilik). Koreksi HR menghapus penandanya.
- **Agent melapor `offline`** (+ `last_error`) saat tidak bisa membaca mesin; server tidak
  menulis `last_sync_at`. Dulu agent mengirim `online` + log kosong — 278 sinkron "sukses"
  tanpa satu tap (Mei & Agu 2026) — penyebab sebenarnya ternyata pyzk, lihat di bawah.

**Absensi — audit 2026-10-10:**

- **Pemasang sekali tempel (29 Okt 2026)** — mesin kantor (ZKTeco Wi-Fi, 192.168.1.10) tidak punya
  menu ADMS/Cloud Server, tetapi port 4370 terjangkau dari PC kantor. Di PowerShell PC kantor:
  `irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex` → Python (winget) +
  requests, `%LOCALAPPDATA%\LacosAbsensi\agent-config.json` (IP, secret, Comm Key), tes `--sekali`
  (gagal = tidak dipasang), lalu Task Scheduler "Lacos ERP - Agent Absensi" (pythonw saat login +
  dinyalakan lagi tiap 10 menit, `agent.log`). Jalankan lagi = perbarui/ganti IP/hapus. Agent &
  pemasang ada di `frontend/agent/` supaya bisa diunduh (repo privat) — jangan taruh rahasia di
  folder itu. Agent ikut mengirim daftar user mesin (`/attendance/agent/device-users`) saat berubah,
  untuk mapping PIN → karyawan per nama.
- **Agent membaca mesin di menit tetap: :20 & :50 tiap jam** (`menit_baca`, bawaan `20,50`; keputusan
  pemilik 29 Okt 2026). Selama dibaca, mesin menampilkan "Bekerja" dan menolak sidik jari — satu siklus
  menahan WL20 ±2 detik (1,5 dtk menyiapkan buffer 17 rb log). Dulu tiap 30 detik, lalu 5 menit:
  karyawan tidak bisa tap (29 Okt: 0 tap 08.46–17.07). Menit tetap, bukan selang, supaya bacaan jatuh
  SESUDAH antrean terpadat (08.05–08.15, 17.00–17.10); agent yang baru menyala menunggu jadwal, tidak
  langsung membaca. `STALE_MS` tab Device ("Agent tidak terdengar") = 70 menit — wajib lebih besar dari
  selang terlama `menit_baca`. Daftar user dibaca maks sejam sekali. Tugas arsip: 12.35 & 18.35.
- **Mesin dicari lewat nomor seri kalau alamatnya pindah (26 Nov 2026).** IP mesin dari DHCP ruter:
  23 Nov mesin pindah .10 → .20 (alamat lamanya dipakai HP), agent putus 3 hari ("actively refused").
  `buka_mesin()` kini: alamat terakhir yang berhasil (`.lokasi-mesin.json` di samping agent,
  gitignored) → `device_ip` → pindai /24 PC (port 4370, batas 1,5 lalu 3 dtk — 0,6 dtk terbukti
  melewatkan mesin Wi-Fi) dan pakai perangkat yang `~SerialNumber`-nya cocok. Seri = `device_serial`
  di config, atau dipelajari dari koneksi pertama yang berhasil; tanpa seri hanya diterima kalau tepat
  satu mesin ZKTeco menjawab. Tiap sesi memverifikasi seri. IP yang dikirim ke ERP = alamat sesi
  sebenarnya. `cari_otomatis=0` mematikan pemindaian. Tetap disarankan: DHCP binding MAC mesin
  (`60:01:94:0D:51:21`, modul Wi-Fi) → 192.168.1.20 di ruter ZTE F670L.
- **Agent hanya Python** (`frontend/agent/attendance-agent.py`): kirim per 5.000 log, tap > 10 menit
  di masa depan / > 400 hari lalu dilewati, **tap sebelum `kirim_sejak` (bawaan 2026-09-26) tidak
  dikirim** — mesin menyimpan riwayat sejak 2021 dan PIN 13/15 pernah dipakai dua orang. Agent Node
  dihentikan. 413/500 di server ditulis ke `last_error` perangkat; ukuran batch dicek sebelum
  perangkat ditandai online.
- **Protokol mesin dibaca sendiri, BUKAN pyzk (29 Okt 2026).** Mesin kantor = ZKTeco WL20, firmware
  6.60, hanya TCP. pyzk 0.9 membaca 0 log: `CMD_GET_FREE_SIZES` dijawab 4 byte nol (pyzk berhenti di
  `records == 0`), chunk dibatasi 4.096 byte (pyzk maju sebesar yang diminta → terpotong diam-diam),
  record ATTLOG 22 byte tidak dikenalnya. `ZKMesin` di agent: chunk maju sebesar yang diterima,
  `recv` kosong = error (pyzk bisa berputar selamanya), satu sesi per `with` (mesin melayani satu
  sesi; sesi berikutnya yang terlalu cepat bisa timeout — arsip mencoba ulang 3×). Baca inkremental:
  ukuran buffer diumumkan di 1503 → baca dari ukuran lama, record terakhir yang diketahui dibaca
  ulang sebagai bukti isi mesin tidak diganti (state `attlogSize`/`attlogTail`, maju hanya kalau
  semua batch diterima). Baca penuh ±25 dtk, inkremental < 1 dtk. Diagnosa:
  `scripts/absensi/diagnosa-mesin.py`, temuan: `docs/ABSENSI_MESIN_DIAGNOSA.md`.
- **Arsip lokal** — `attendance-agent.py --arsip data/absensi-mesin` (tanpa ERP, tanpa secret):
  `mentah/attlog.bin` (salinan record, ditambah di belakang; isi mesin berubah → salinan lama
  diarsipkan, bukan ditimpa), `bulanan/YYYY-MM.json`, `mingguan/YYYY-Www.json` (ISO), `user-mesin.json`,
  `status.json`, `arsip.log`. Task Scheduler PC kantor "Lacos - Arsip Absensi Mesin" (12.35 & 18.35 —
  dulu tiap jam di menit :05, termasuk 08.05 dan 17.05 di tengah antrean tap). **`data/absensi-mesin/` di-.gitignore** — nama + jam kerja. Nama di arsip hanya untuk slot
  mesin yang PIN-nya masih sama; tap PIN yang sudah dipindah bernama kosong. `--uji` = baca &
  tampilkan yang akan dikirim tanpa kirim.
- **ADMS**: urutan kolom resmi protokol PUSH `PIN, waktu, status, verify, workcode` (dulu parser
  mengira `PIN, verify, waktu` — baris mesin asli selalu ditolak; urutan lama tetap diterima).
  Hanya `table=ATTLOG` yang diparse, handshake diawali `GET OPTION FROM: <SN>`, balasan
  `OK: <baris diproses>`, baris yang ditolak dicatat di `last_error`.
- **PIN dipindah ke karyawan lain** → `attendance_device_users.valid_from` = tanggal backfill /
  hari ini; log bertanggal sebelumnya yang datang belakangan tidak ditautkan ke pemegang baru
  (`linkLog`). Mapping pertama berlaku untuk semua tanggal.
- Bootstrap mapping melewati nama dobel (dua PIN satu nama di satu mesin, atau dua profil
  bernama sama). Koreksi: status `leave` dihapus (cuti lewat menu Cuti & Izin); jam pulang
  sebelum 06.00 yang lebih awal dari jam masuk = besok paginya.

### Absen selfie — HP karyawan + Wi-Fi kantor (pemilik 26 Nov 2026)

Sensor sidik jari mesin kantor sering tidak merespons (layar normal). Karyawan absen dari HP-nya: kartu
**Absen Hari Ini** di atas halaman HR (`frontend/modules/pages/absen-selfie.js`, tampil kalau aktif & akun
tertaut profil — tanpa izin absensi) → kamera depan (`getUserMedia`, cadangan `<input capture="user">`) +
lokasi → `POST /attendance/selfie` multipart `{jenis: masuk|pulang|lembur, foto, lat, lng, akurasi, client_ref}`.
Worker `worker/modules/absen-selfie.js` (dirangkai di `attendance-handler.js` rute `selfie*`).
- **Tap = `attendance_logs`** biasa: `agent_device_id 'selfie'`, `device_user_id` = id profil, `employee_id`
  terisi, `verify_type 'selfie'`, status ZKTeco `0` masuk / `1` pulang / `5` lembur (dibaca aturan lembur
  mesin). Jam = jam SERVER. Buku absensi, telat, tunjangan, payroll tidak berubah; payroll final yang kena
  ditandai basi (`Absen selfie masuk sesudah finalisasi`).
- **Wi-Fi kantor wajib** (bawaan): IP permintaan (`CF-Connecting-IP`; IPv4 utuh, IPv6 prefiks /64,
  `normalisasiJaringan`) harus ada di `attendance_office_networks`. Jaringan dipelajari otomatis dari PC agent
  absensi tiap melapor (`catatJaringanAgent` di sync & device-users, `agent_seen_at`, berlaku 3 hari — IP
  IndiHome bisa berubah) atau didaftarkan admin dari HP di kantor (`admin_at`, 30 hari). Belum ada jaringan
  dikenal sama sekali → diterima hanya kalau GPS di area (peringatan). Fake GPS tidak menembus ini.
- **Lokasi** dicatat & ditandai (`jarak_m`, `lokasi_ok`, toleransi = akurasi GPS maks 200 m; akurasi > 1 km =
  "nyalakan Lokasi Tepat"); memblokir hanya kalau `lokasi_wajib`. Ditolak → 403/503 + `hr_audit_log`
  `attendance_selfie/ditolak` (tanpa foto).
- **Foto** di bucket R2 PRIVAT `CRM_PRIVATE_BUCKET` (`absensi-selfie/YYYY-MM/<id>.jpg`, jenis dicek dari byte
  awal, 3 KB–2 MB), dibaca lewat `GET /attendance/selfie/:id/foto` (pengelola absensi atau pemiliknya), dihapus
  sesudah 60 hari oleh cron `runSelfieRetensi` (03.00 WIB; baris absen tetap, `foto_key` NULL).
- Tekan dobel: `client_ref` unik + jenis sama < 2 menit → absen yang sama (`duplicate: true`). Gagal simpan
  baris selfie → log & foto dibatalkan.
- **Pengelola** (`absensi:manage_all`): Absensi → tab **Selfie** (per tanggal: foto, Wi-Fi, jarak, peringatan) →
  **Atur Absen Selfie**: aktif, Wi-Fi wajib, lokasi wajib, titik kantor ("Pakai lokasi saya sekarang"), radius
  (bawaan 150 m), daftar jaringan kantor + "Daftarkan jaringan perangkat ini". `settings.attendance_selfie`
  (`GET/PUT /attendance/selfie/config`, `POST/DELETE /attendance/selfie/networks`); `PUT /settings` tetap menolak
  kolomnya.
- Migrasi `…_absen_selfie` (expand): `attendance_selfies`, `attendance_office_networks` (RLS, service_role),
  `settings.attendance_selfie` (bawaan `{"aktif": false}`).
- **UU PDP:** foto wajah = data pribadi (biometrik kalau diproses pengenalan wajah — fitur ini tidak). Minta
  persetujuan tertulis karyawan (tujuan, masa simpan 60 hari).
- Tes: `npm --prefix worker run test:hr` (`absen-selfie.test.mjs`, `absen-selfie-migration.test.mjs`),
  check-erp §12b3 (kamera & GPS palsu Chromium: `launch()` memakai `--use-fake-device-for-media-stream`).

### Kalender Libur — libur nasional & cuti bersama (2026-10-29)

`attendance_calendar` (holiday/workday) menimpa hari kerja rutin untuk SEMUA karyawan (`workDates`):
libur = tidak mangkir/telat, gaji bulanan utuh, pekerja harian tidak dibayar, kuota cuti tidak terpakai.
Sampai 29 Okt tabelnya KOSONG di produksi — Tahun Baru, Idulfitri, dst. dihitung hari kerja (mangkir),
karena satu-satunya cara mengisi = satu per satu di modal Kebijakan, tahun berjalan saja.
- Modal sendiri **Kalender Libur** (tombol di toolbar Absensi; Kebijakan hanya menautkannya), tahun
  berjalan ±1. Data SKB 3 Menteri di `worker/modules/libur-nasional.js` (2026: 1497/2/5 Tahun 2025;
  2027: 1205/3/2 Tahun 2026) — **tahun baru ditambahkan begitu SKB-nya terbit** (± September); tanggal
  hari raya Islam mengikuti SKB, bukan hitungan sendiri. Tahun tanpa data → UI menyuruh isi manual.
- Daftar dicentang per tanggal: bawaan = libur nasional di hari kerja rutin yang belum ada di kalender.
  **Cuti bersama tidak dicentang** (tidak wajib untuk swasta; kalau diterapkan = libur dibayar, tidak
  memotong kuota cuti), hari libur rutin (Minggu) dan tanggal yang sudah "hari kerja tambahan" juga tidak.
- `GET /attendance/calendar/nasional?year=` (pengelola absensi) → daftar SKB + baris kalender yang ada.
  `PUT /attendance/calendar/bulk {days:[{calendar_date, day_type, name}]}` (≤ 62, tanpa tanggal dobel):
  tanggal yang isinya sudah sama dilewati; kunci payroll SATU kueri untuk seluruh rentang
  (`findPayrollsCovering … semua: true`, tanpa batas 50 — payroll mingguan setahun = 52) lalu disaring per
  tanggal — satu tanggal di payroll `paid` → seluruh permintaan 409 dengan tanggalnya disebut; `finalized`
  → basi. Satu audit `bulk_upsert`. Rentang libur perusahaan (mis. libur Lebaran kantor) memakai rute ini.
- Laporan harian di tanggal libur: respons `libur {nama, kalender}` → layar "Libur — Idulfitri 1447 H"
  (dulu "Belum Ada Data Presensi").
- **Belum diputuskan pemilik**: cuti bersama memotong kuota cuti (belum didukung — sekarang pilihannya
  libur dibayar atau hari kerja), dan bayaran masuk di hari libur (tap di hari libur tidak dihitung hadir
  maupun lembur; pekerja harian tidak dibayar).
- Tes: `scripts/test-hr-handlers.mjs` (data SKB, nasional, massal, kunci payroll), check-erp §12c.

### Order Status Lifecycle & Cancellation Safety

Valid transitions (`VALID_TRANSITIONS` di `worker/modules/workflow.js` — satu sumber; mock PUT di
`frontend/tools/erp-harness.mjs` memvalidasi dengannya juga):
- draft → confirmed → design_in_progress → ... → done
- design_in_progress → design_review → design_approved → ready_for_production → in_production → production_done
- Produksi dua tim (2026-10-22): design_approved → (ready_for_production | ready_for_assembly);
  ready_for_production → (ready_for_assembly | production_done | in_production); ready_for_assembly →
  (in_production | production_done) — lihat **Produksi dua tim** di bawah
- Finalisasi: production_done → (done | installation_scheduled | handover_pending); handover_pending →
  (done | installation_scheduled | picked_up); installation_scheduled → (done | installation_done);
  picked_up / installation_done → done. Order direct: confirmed → done (penjualan langsung)
- Any status → cancelled (except done is terminal — cannot cancel done order)

**Produksi dua tim — Cetak & Cutting → Rakit & Finishing (2026-10-22).** Operator mesin (cetak/cutting)
dan tim fabrikasi orang yang berbeda (keputusan pemilik). Dulu satu "Sedang Diproduksi" untuk keduanya:
kartu tidak bisa bilang apakah cutting sudah beres, dan 109/280 "Mulai/Selesai Produksi" (Agt–Okt)
ditekan berselang < 2 menit.
- `ready_for_production` = **Antri Cetak/Cutting** (nama lama dipertahankan: riwayat, CRM, Trello).
  Cutting cukup antre → selesai: **Cetak/Cutting Selesai** → `ready_for_assembly`, atau **Selesai, tanpa
  Rakit** → `production_done` (jasa cutting, gravir, stiker).
- `ready_for_assembly` = **Siap Dirakit** — sesudah cutting, atau dari desain lewat **Langsung ke Rakit**
  (order tanpa cutting). `in_production` = **Sedang Dirakit**. Stok tetap dipotong sekali di `production_done`.
- Timeline 5 kolom: Antrian | Desain | Cetak & Cutting | Rakit & Finishing | Finalisasi. Pilihan kedua
  (`alt` di `ORDER_NEXT_MAP`, `order-workflow.js`) = tombol kecil di kartu + `#mo-ord-act2` di modal.
- Peran `roles.kind = 'cutting'` ("Cetak & Cutting"): tombol antrean mesin saja, tab HP bawaan Cutting.
  `production` (fabrikasi) tetap bisa menandai cutting selesai. Notifikasi "File Siap Dicetak/Cutting" ke
  cutting — cadangan production selama belum ada akun cutting aktif; "Siap Dirakit" ke production.
- **Aturan "wajib foto dokumentasi sebelum produksi selesai" dihapus** (Worker, kartu, modal, dialog
  `#mo-prod-foto`) — pemeriksaannya menghitung file desain; hanya 18/279 order punya foto produksi.
- DB: CHECK `orders_status_check` + `roles_kind_check` (migrasi `20261022061719_produksi_cetak_cutting`,
  dijalankan pemilik di SQL Editor SEBELUM Worker ini online; ikut membuat peran Cetak & Cutting).
- Tes: `npm --prefix worker run test:order` (`order-cetak-cutting`, migrasi di PGlite), check-erp §8c.

**Safety note:** Order status is immutable once 'done'. If post-done cancellation becomes a business requirement, implement journal reversal logic in `orders-core-handler.js` before allowing that transition.

**Why terminal:** Journals are created at 'done' status. Reversing requires complex GL reconciliation. Current design prevents that complexity by making done irreversible.

**Perubahan status diklaim atomik (2026-10-09).** `PUT /orders/:id` dengan status baru
lebih dulu menjalankan `PATCH … ?status=eq.<lama>`; hanya request yang berhasil mengklaim
yang memotong stok, menulis riwayat, dan mengirim notifikasi. Request kembar dijawab
`200 { …order, duplicate: true }` tanpa efek samping (409 kalau status sudah pindah ke
tujuan lain); gagal sesudah klaim → status dikembalikan. Sebelumnya tap ganda di HP
(tombol tidak terkunci) mengirim 2–3 PUT yang tiba bersamaan → riwayat, notifikasi, dan
`stok_mutasi` dobel (INV-20260827-002, dibersihkan `20261009020000_hapus_mutasi_stok_dobel`).
Tombol status di modal order & kartu Timeline kini juga terkunci selama request berjalan.

**Nomor WhatsApp wajib saat konfirmasi (2026-10-09).** `draft/negotiation → confirmed`
(dan `POST /orders` yang langsung melewati tahap penawaran) ditolak 422 tanpa nomor WA
valid — Produksi maupun Direct. Nomor di `customers.telepon` pelanggan yang tertaut
cukup dan disalin ke snapshot `orders.customer_telp`. Nomor yang diketik di order
mengisi `customers.telepon` yang masih kosong (tidak pernah menimpa). Normalisasi
satu tempat: `worker/modules/whatsapp-phone.js` (`0812…`/`+62…` → `62812…`) — CRM
menggabungkan kontak per nomor hasil fungsi ini, jadi jangan menulis aturan kedua.
Alasannya data: per Okt 2026, 0 dari 310 order dan 222 dari 223 pelanggan tanpa nomor,
sehingga CRM tidak tersambung ke pelanggan mana pun.

**Finalisasi satu langkah (2026-10-11).** Data Agt–Okt 2026: klik Finalisasi bertahap (siap
diserahkan → diambil → tutup order) selalu beruntun dalam 2 menit oleh CS; yang benar-benar menunggu
hanya "Produksi selesai" → serah (±21 jam). Sekarang:
- Sheet **Selesaikan** (`frontend/modules/pages/orders-finalisasi.js`, `#mo-finalisasi` — sengaja
  sesudah `#mo-ord` di DOM karena tombol kembali menutup `.overlay.on` terakhir): Diambil pelanggan /
  Sudah dipasang → SATU `PUT {status: 'done', cara_serah}`; "Belum terpasang" → `installation_scheduled`
  + `catatan_timeline` (produksi diberi tahu). Sisa tagihan tampil untuk izin `penjualan` dengan "Catat
  pelunasan" — **tidak memblokir** (piutang diakui saat selesai).
- Worker: `cara_serah` (`diambil`/`dipasang`) WAJIB kalau selesai dari `production_done`/`handover_pending`
  (422), tersirat dari `picked_up`/`installation_*`, dibuang dari body sebelum PATCH, tercatat di
  `order_timeline.action` ("Order selesai — diambil pelanggan / dipasang"). Jurnal, Trello, notifikasi
  tidak berubah. Status bertahap lama tetap sah (klien lama, CRM).
- Tab Penjualan `serah` (Finalisasi) kini memuat `production_done`, sama dengan kolom Timeline (`ORDER_TABS`).
- **Stok bahan dipotong SEKALI per order:** hanya `→ production_done` atau penjualan langsung
  `confirmed → done`. Penjaga sebelum klaim: sudah ada `stok_mutasi` `penjualan` untuk order itu → tidak
  dipotong lagi + peringatan; penjaga gagal dibaca → 503. Dulu order DIRECT dipotong lagi saat `done`
  (79 baris / 46 order / 31 bahan, 7 Agt – 10 Okt 2026; jurnal HPP tidak kena). Dikoreksi migrasi data
  `20261011014822_koreksi_potong_stok_ganda` (diterapkan 11 Okt sesudah Worker ini online): potongan
  ganda diarsip di `stok_potong_ganda_arsip_20261011` dan dikompensasi baris `koreksi` ber-`ref_id`
  order (baris asal utuh); bahan minus 73 → 71 — sisanya butuh opname.
- Timeline: `GET /timeline-orders` mengirim `status_sejak` (riwayat terakhir yang masuk ke status
  sekarang, dipaging melewati `max_rows`) → penanda "Diam N hari" (≥ `STALE_DAYS` 14) + "Telat", chip
  kepala sebagai filter.
- **Satu aturan telat** (`order-workflow.js` `jatuhTempo`/`isOrderOverdue`): deadline dengan jam = telat
  begitu jamnya lewat; tanpa jam = berlaku sampai 23.59. Dipakai Timeline, Penjualan, Dashboard.
  `_ordOverdueSet` = order telat dari SEMUA order (dibaca Dashboard) — Penjualan hanya menyegarkan
  barisnya, tidak lagi menggantinya dengan isi satu halaman.
- Kerugian material (Kas Keluar): `POST /stok-mutasi` kini di `worker/modules/stok-mutasi-handler.js`;
  tipe `kerugian` (klien lama) dicatat `koreksi` — dulu ditolak CHECK SESUDAH stok di-PATCH (stok
  berkurang tanpa catatan); catatan mutasi gagal → stok dikembalikan. UI menutup modal walau langkah
  stok gagal, supaya Simpan ulang tidak membuat jurnal kas keluar kedua.
- Tes: `npm --prefix worker run test:order` (klaim status, Finalisasi, potong stok, `status_sejak`,
  stok-mutasi); skenario UI di `check-erp.mjs` §8b.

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

- `tax_ppn` (boolean, default false) — when true, auto-journal PPN Keluaran (2-1003) at order done, rate from `settings.ppn_rate` (toggle 11%/12%, default 12)
- `tax_pph` (boolean, default false) — when true, auto-journal 2% PPh 23 (1-1400) at order done
- Journals fire via `ctx.waitUntil()` in `orders-core-handler.js:599-623` when order status → done

**PPN Rate Toggle:** `settings.ppn_rate` (INTEGER, default 12) controls the sales PPN percentage app-wide. Admin toggles it in Pengaturan (Settings page) via `GET/PUT /finance/settings/ppn`. Backend reads it through `getPpnRate()` in `worker/modules/tax-settings-helper.js`; frontend reads it through `window.getGlobalPpnRate()` in `frontend/modules/core/app-runtime.js` (60s cache, invalidated on toggle).

See: `worker/modules/orders-core-handler.js:600-602, 599-623`

### Referensi Files
- `worker/modules/journal-helper.js` — `createJournalEntry()` helper
- `worker/modules/orders-core-handler.js` — revenue+COGS+tax journal + hpp fallback logic (line 467-625)
- `worker/modules/finance/handler.ts` — semua endpoints
- `worker/modules/finance/engine.ts` — report builders
- `supabase/migrations/20260614*` — journal extend + COA seed + closed_periods table + tax/customer columns

## Backup database harian (2026-10-28)

Supabase paket **Free = tanpa backup otomatis** (backup harian hanya Pro ke atas). Workflow
`.github/workflows/backup.yml`, tiap 01.43 WIB (cadangan 04.43 WIB, `sudah-ada.sh` — GitHub bisa
membuang jadwal cron tanpa email; 28 Okt jadwal `0 19` tidak jalan): `supabase db dump` (roles, skema, data COPY,
riwayat migrasi) → tiap tabel public produksi wajib ikut → **uji pulih** ke Supabase lokal kosong
(jumlah baris tiap tabel = jumlah baris blok COPY di dump, buku besar seimbang) → 7z AES-256 →
Google Drive "Backup ERP Lacos" lewat rclone (scope `drive.file`; `harian/` 30 hari, `bulanan/`
12 bulan). Uji pulih gagal → berkas `-gagal-uji` tetap diunggah, run merah (email GitHub).
Secret: `SUPABASE_DB_URL` (session pooler), `BACKUP_PASSWORD`, `RCLONE_DRIVE_TOKEN`.

- **Pemulihan darurat** = workflow `pulihkan.yml` (+ secret `RESTORE_DB_URL`) ke project BARU;
  menolak project produksi dan database yang sudah berisi. Setup, cara membuka berkas, dan
  langkah menyambungkan aplikasi sesudah pulih: `docs/BACKUP.md`.
- Skrip di `scripts/backup/` dipakai bersama kedua workflow. Tes: `node --test
  'scripts/backup/*.test.mjs'`; job `uji-mandiri` (push ke branch selain main yang menyentuh
  skrip backup) menjalankan seluruh alur dengan data sintetis, tanpa secret.
- Tabel baru otomatis ikut. Yang TIDAK ikut `supabase db dump`: perubahan buatan sendiri di
  skema `auth`/`storage` (trigger, policy) dan ekstensi non-bawaan — per Okt 2026 tidak ada
  keduanya. Menambahkannya = catat di `docs/BACKUP.md` (project baru harus menyiapkannya).
- File R2 (foto, lampiran) bukan bagian backup ini.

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
```

---

## Deploy

### Migrasi DB — WAJIB backward-compatible dengan worker yang SEDANG online

**Urutannya expand → deploy → contract. Jangan dibalik.**

1. **Expand** — tambahkan kemampuan baru yang masih ditoleransi kode lama
   (trigger yang mengisi nilai, kolom nullable, default).
2. **Deploy** — worker & frontend memakai jalur baru.
3. **Contract** — baru pasang `UNIQUE` / `NOT NULL` / hapus jalur lama.

Kalau langkah 3 terpaksa lebih dulu, buat **DB-nya yang toleran** terhadap kode
lama — bukan sebaliknya.

Sebelum `apply_migration` ke produksi, jawab dulu satu pertanyaan:

> "Kalau kode yang sekarang online menabrak aturan ini, apa yang terjadi?"

Kalau jawabannya error, migrasinya belum siap.

**Ini pernah terjadi (2026-08-20).** `UNIQUE(nomor)` dipasang di
`journal_entries` sementara worker produksi masih mengarang nomor sendiri lewat
`count(*)+1`. Nomor bentrok → insert ditolak → request gagal 500, dan karena
worker melempar sebelum sempat memasang header CORS, di browser terlihat seperti
masalah CORS. Selama jendela itu **34 jurnal tidak terbentuk** (pembayaran,
pembelian, transfer, pengakuan pendapatan). Perbaikannya justru membuat trigger
DB SELALU menimpa nomor kiriman client — yang seharusnya jadi langkah pertama.

Wajib menyertai tiap migrasi yang mengubah data:
- **arsip** data lama (mis. `journal_nomor_arsip_20260815`) supaya bisa
  ditelusuri balik,
- **blok verifikasi** di akhir yang `RAISE EXCEPTION` kalau hasilnya meleset,
  sehingga seluruh migrasi dibatalkan — bukan setengah jadi.

Sesudah deploy, cek `postgres_logs` untuk constraint violation. Jangan menunggu
user melapor.

**Menerapkan lewat alat Supabase (`apply_migration`):** alat itu menggantung sampai
timeout pada migrasi yang memuat `DROP` (policy, fungsi, constraint) **atau `DELETE`**
(migrasi pembersihan data) — DB tidak tersentuh, tapi migrasinya juga tidak jalan
(2026-10-08, 5× berturut-turut; 2026-10-09 lagi untuk `DELETE` tanpa `DROP`). Pecah
migrasinya: bagian tanpa `DROP`/`DELETE` lewat alat, sisanya dijalankan pemilik di SQL
Editor (dibungkus `BEGIN … COMMIT` + `INSERT INTO supabase_migrations.schema_migrations`). Nama file disamakan dengan versi yang tercatat di `supabase_migrations`
(cek `list_migrations` sesudah menerapkan). Berikan SQL untuk SQL Editor sebagai **satu blok kode
utuh** (termasuk pembungkusnya) untuk disalin lewat tombol copy — salinan dari pratinjau file
pernah terpotong di baris 150 (2026-10-10: `42601 unterminated dollar-quoted string`; karena
kesalahan sintaks, tidak ada yang berubah).

**Fungsi RPC baru yang mengembalikan baris: `RETURNS jsonb`, bukan `RETURNS TABLE`.**
Mengubah kolom `RETURNS TABLE` butuh `DROP FUNCTION` (lihat di atas) atau fungsi
v2; dengan `to_jsonb(row) || jsonb_build_object(...)` kolom baru ikut sendiri.
Contoh: `crm_inbox_list_v2`.

### Penjaga migrasi (otomatis)

```bash
node scripts/migration-gate.js
```

Jalan sendiri di CI (`.github/workflows/db.yml`) untuk tiap PR dan push yang
menyentuh `supabase/migrations/**`, dan ikut di git hook pre-commit kalau
hook-nya sudah dinyalakan.

Yang diperiksa, semuanya tanpa menyentuh database:

| Penjaga | Menangkap |
|---|---|
| `REFERENCES` ke tabel yang tidak pernah dibuat | `public.employees` / `public.users` — insiden modul Perkakas |
| `ALTER TABLE` pada tabel yang tidak pernah dibuat | salah ketik nama tabel yang sama, jalur berbeda |
| penamaan & timestamp bentrok | dua migrasi berstempel sama → urutan penerapannya jadi kebetulan |

Nama tabel yang benar dan sering salah: **`employee_profiles`** (bukan
`employees`), **`app_users`** (bukan `users`).

Tabel yang memang lahir di luar riwayat migrasi didaftarkan di
`scripts/migration-gate-baseline.json`. Daftarnya sekarang **kosong**, dan
sebaiknya tetap begitu — tiap entri di situ adalah bagian skema yang tidak bisa
dibangun ulang dari repo.

**Yang gate ini TIDAK buktikan:** bahwa database produksi sungguh mencerminkan
file-file ini. Ia memeriksa file terhadap file. Migrasi yang tercatat sukses
padahal tidak pernah jalan tetap tak terlihat kalau isinya sendiri masuk akal —
untuk itu perlu gate kedua yang menyambung ke DB dan membandingkan objek nyata
dengan yang dijanjikan file.

### Procedure Umum

```powershell
# 1. Worker — OTOMATIS. Push ke main yang menyentuh worker/** di-deploy oleh
#    .github/workflows/worker.yml. Tidak perlu langkah manual.
#    Fallback kalau Actions down (jangan dipakai sebagai jalur normal):
#    cd worker ; npm install ; npm run deploy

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

**Otomatis lewat GitHub Actions** — `.github/workflows/worker.yml`. Push ke `main`
yang menyentuh `worker/**` → gate (bundle `--dry-run`) → deploy. Tidak perlu lagi
deploy manual dari laptop, dan tidak ada lagi jendela "migrasi sudah mendarat tapi
worker-nya belum".

Setiap PR yang menyentuh `worker/**` juga wajib lolos gate bundle. Ini yang
menangkap import salah / syntax error sebelum masuk main — sebelumnya tidak ada
yang memeriksa worker sampai kebetulan ada yang menjalankan deploy.

Satu secret repo wajib ada (Settings → Secrets → Actions):
`CLOUDFLARE_API_TOKEN` (permission *Edit Cloudflare Workers*). Account ID TIDAK jadi
secret — dia bukan kredensial dan sudah ditulis di `wrangler.toml`.

Versi wrangler **dipin** di `env.WRANGLER_VERSION` workflow, disamakan dengan lokal
(4.87.0). Jangan diganti `latest` — itu membuat versi build berubah sendiri di hari
yang tidak dipilih siapa pun, dan kegagalannya muncul saat deploy produksi.

CI memanggil `wrangler` langsung, **bukan** `npm run deploy`: `actions/checkout`
meninggalkan HEAD detached, jadi `scripts/guard-deploy.js` akan membaca branch
`"HEAD"` lalu memblokir. Guard itu untuk laptop; di CI pembatasnya
`on.push.branches: [main]`.

**Manual masih tersedia** (fallback kalau Actions down):
- `npm run deploy` dari `worker/` — bukan `wrangler deploy` langsung. `wrangler deploy` TIDAK branch-aware; `npm run deploy` menjalankan guard dulu. Override: `ALLOW_NON_MAIN_DEPLOY=1 npm run deploy`
- Dry-run (aman dari branch manapun, tidak kena guard): `wrangler deploy --dry-run`

### Worker dekat database — `[placement]` (2026-10-28)

`wrangler.toml` memaku Worker ke `region = "aws:ap-southeast-1"` (Supabase Lacos Webapp =
Singapura). Sebelumnya Worker berjalan di colo tempat request masuk: log Supabase 24 jam
(28 Okt) — ±45% request ERP dari Hong Kong, Tokyo/Osaka, bahkan Marseille; median per kueri
55–280 ms vs 28 ms dari Singapura, dan satu klik memanggil database 3–15 kali berurutan
(contoh bayar order dari HKG: ±1 detik hanya di sisi database). Cek sesudah deploy:
`request.cf.colo` subrequest ke Supabase (`edge_logs`) harus SIN. Placement hanya untuk fetch
handler — cron tetap berjalan di colo mana saja (wajar, bukan keluhan pengguna).

Prinsip di klien: **jangan menunggu data yang sudah diketahui.** "+ Buat Order" membuka modal
dari respons POST (`openOrd(id, { baru })` — order baru pasti kosong, tidak ada trigger di
`orders`) dan memuat ulang daftar di belakang modal; dulu 3 putaran berurutan. Tarif PPN
(`getGlobalPpnRate`) memakai nilai tersimpan dan menyegarkannya di belakang — render modal
order tidak lagi menunggu server tiap > 60 detik; dokumen cetak memakai `{ segar: true }`.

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

## CSS: `assets/app.css` adalah HASIL BUILD — jangan diedit

Sumbernya `frontend/styles/`. Edit di sana, lalu:

```bash
cd frontend && npm install   # sekali per clone
npm run css                  # styles/ -> assets/app.css
```

**Token di `styles/_tokens.css` berubah?** CRM dan CMS memakai salinannya.
Jalankan juga (dari root repo) — CI `crm.yml`/`cms.yml` menolak deploy kalau basi:

```bash
node crm/tools/sync-erp-tokens.mjs
node cms/tools/sync-erp-tokens.mjs
```

`styles/app.css` cuma daftar isi. Urutan import-nya bermakna: `_media` (kosakata
breakpoint) → `_tokens` (**satu-satunya sumber token**: `:root` gelap + `body.light`)
→ `_core` (seluruh CSS aplikasi) → `_utilities` (kelas `.u-`, **harus terakhir**
supaya menang atas aturan komponen di `_core`).

Token baru ditambahkan di `styles/_tokens.css`, bukan di `_core.css`. Mockup di
`design-system/` me-link file itu langsung, dan Design System artifact
(`tokens.json`) mencerminkannya — perbarui keduanya bersamaan.

**Hasil build di-commit.** Cloudflare Pages menyajikan `frontend/` apa adanya
tanpa build command, dan config Pages di project ini pernah bermasalah — jadi
pipeline deploy sengaja TIDAK diubah. Konsekuensinya: `npm run css` wajib
dijalankan sebelum commit kalau `styles/` berubah.

Breakpoint punya nama di `styles/_media.css` (`@custom-media`), diterjemahkan
saat build. Media query CSS tidak bisa membaca custom property, jadi ini
satu-satunya cara memberi nama tanpa build. **Menamai ≠ menyatukan** — nilai px
sengaja masih persis sama seperti sebelumnya; menyatukan skala adalah langkah
tersendiri yang wajib diverifikasi dengan harness di bawah.

Build ini sengaja tanpa minifier/autoprefixer: keduanya membuat diff
`assets/app.css` mustahil ditinjau.

**Komponen baru / yang direfaktor ditulis mobile-first**: base = keadaan paling
sempit, lalu ditingkatkan dengan `min-width`. Pola desktop-first (base desktop
lalu ditimpa `max-width` berlapis) adalah sumber `!important` di file ini.
Detail & contoh: `frontend/styles/README.md`.

> Saat memasangkan `max-width` dengan `min-width`, epsilon-nya **minimal 0.02px**
> (mis. `max-width: 900px` ↔ `min-width: 900.02px`). Browser mengevaluasi media
> query dalam satuan 1/64px, jadi `900.01px` dibulatkan kembali jadi `900px` dan
> kedua aturan cocok bersamaan.

**Pakai kelas `.u-*` untuk pola `style=` yang berulang**, jangan menulis
atribut `style=` baru. Kodemod memindahkannya per file:

```bash
node frontend/tools/inline-to-utility.js --tulis frontend/modules/pages/nama.js
```

Satu utility = satu nilai PERSIS (`.u-t11` selamanya `font-size: 11px`).
Sama seperti breakpoint: **menamai ≠ menyatukan**. Begitu nilai utility
"dirapikan", migrasi berhenti jadi mekanis dan jaminan nol-selisihnya hilang
untuk semua file. Kodemod menjamin deklarasinya identik, BUKAN hasil akhirnya —
kelas bisa dikalahkan `#id ...` atau `!important` yang sudah ada, jadi tiap file
tetap harus diverifikasi. Prosedur lengkap: `frontend/styles/README.md`.

## Regresi CSS — WAJIB sebelum & sesudah menyentuh app.css

`frontend/tools/css-regression.html` mengukur computed style dari
`frontend/tools/fixture.html` di 5 scene × 2 tema × 12 lebar viewport (lewat
iframe, supaya media query benar-benar dievaluasi), lalu membandingkannya
dengan baseline.

```
Ambil baseline  →  ubah app.css  →  Bandingkan  →  selisih harus 0
```

Kalau perubahannya memang disengaja mengubah tampilan, ambil baseline baru
setelah hasilnya diperiksa. Baseline disimpan di localStorage — artefak lokal,
jangan di-commit (beberapa MB).

**Kenapa ini ada:** analisis statis CSS di repo ini tidak bisa dipercaya.
`index.html` punya 663 inline `style=` dan template JS punya ~2.500 lagi;
inline style mengalahkan aturan CSS apa pun tanpa `!important`, berapa pun
spesifisitasnya. Pernah terjadi: analisis statis menyimpulkan 80 `!important`
aman dihapus, harness ini menemukan 54 regresi nyata.

> **Muat ulang halaman harness setelah `npm run css`.** Token anti-cache-nya
> dibuat sekali saat halaman dimuat, bukan tiap kali tombol Bandingkan
> ditekan — kalau tidak di-reload, ia membandingkan CSS lama dan hasilnya
> terlihat "tidak berubah" padahal sumbernya sudah benar.

**Menambah cakupan:** tambahkan markup ber-`data-probe="nama"` di
`fixture.html`. Jangan menulis CSS di fixture — kalau butuh, berarti markupnya
belum mencerminkan produksi.

**DATANYA juga harus mencerminkan produksi**, bukan cuma markup-nya. Fixture
sempat menulis "Rp 184.500.000" di chip ringkasan penjualan, padahal produksi
merender `idrK()` yang menyingkat jadi "Rp 184,5 jt". Angka karangan itu luber
di 375px, dan hampir memicu "perbaikan" mengecilkan chip untuk masalah yang
tidak ada. Salin format dari fungsi yang merendernya.

**Batasnya:** fixture cuma markup statis. Markup yang dirender JS (baris item
order, tabel laporan, kartu timeline) TIDAK tercakup — untuk itu buktikan
langsung di browser, bandingkan computed style versi lama vs baru.

## Uji asap UI ERP — `frontend/tools/check-erp.mjs`

```bash
PW=$(npm root -g)/playwright node frontend/tools/check-erp.mjs [folder-screenshot]
```

ERP utuh (login, 19 halaman × 390/1440 × dua tema, order + penjaga nomor WA,
laporan keuangan, produk, gerbang izin HR) dengan SELURUH `api.lacosindonesia.com`
dicegat fixture. `frontend/` disajikan dari disk di `https://erp.test`; Supabase
diputus; request ke host selain CDN pustaka = error. Jam browser dikunci ke
2026-10-08 supaya "bulan ini" dan tenggat order tidak bergeser per hari.
Padanannya di app lain: `crm/tools/check-crm.mjs`, `cms/tools/check-cms.cjs`.

Inilah tempat menjalankan perekam computed style untuk markup yang dirender JS
(yang tidak tercakup `css-regression.html`). Fixture keuangan & produk di
`frontend/tools/fixtures/erp-finance.json` — sintetis, dan BUKAN tulisan tangan:
`node --no-warnings scripts/gen-erp-fixtures.mjs` (Node ≥ 22.6) menjalankan
`worker/modules/finance/handler.ts` yang asli di atas buku besar sintetis
berimbang (Jun–Okt 2026) dengan emulator PostgREST di memori — juga
`closing-harian-handler.js`, di salinan tabel yang bisa ditulis (closing 7 Okt berselisih,
8 Okt belum/sudah/berubah, riwayat, notifikasi selisih). Kalau bentuk
respons Worker berubah, jalankan ulang generator itu, lalu `check-erp.mjs`.

`open({ touch: true })` = layar sentuh (hasTouch + isMobile → `pointer: coarse`): aturan input
16px dan target sentuh 40px hanya berlaku di sana, jadi uji HP memakainya (§16).

## Trello Archive — pencarian (2026-10-30)

`frontend/trello-archive.html` (tombol "Trello Archive" di ERP; repo terpisah `trello-archive` = versi
lama, tidak dipakai). Card order bernama `<nomor> - <customer_nama order>` — nama ketikan CS, bukan
daftar Pelanggan (card "… - KENANGA", pelanggan dikenal "Ny. Rina Kenanga" → "rina kenanga" dulu kosong).
Sekarang: cocok per kata (urutan bebas), + nama file lampiran, + order ERP tertaut (`trello_card_id`
atau nomor di nama card; GET `/customers` + `/orders?tab=all` per 200 sekali per muat): nomor, nama di
order & daftar Pelanggan, no. WA (0812… = 62812…), catatan, status. Tak ada yang cocok semua kata →
card yang SEMUA kata inti nama pelanggannya (tanpa Ny./Bpk./CV/…) ada di pencarian tampil sebagai
"Pelanggan mirip" (hanya kalau kata yang tak cocok berupa huruf). Card menyebut di mana kata itu
cocok. Filter tanggal awal = jam lokal (dulu UTC, 7 jam pertama terbuang). Hanya frontend.
**Tampilan (31 Okt 2026):** arsip dimuat sendiri saat dibuka (tanpa kartu statistik/tombol "Muat
Arsip"); card order berjudul nama pelanggan + nomor & status ERP (catatan order menggantikan deskripsi
Trello yang mengulang nomor), board tidak ditulis kalau hanya satu; Filter = panel berlabel (Periode
cepat Semua/Bulan ini/Bulan lalu/3 bulan + tanggal, Board, Urutkan, Isi card), jumlah filter di tombol,
Reset hanya kalau ada filter; detail = panel Order ERP + "Buka di ERP" (`/?order=<uuid>#penjualan`),
tanpa tombol "..." dan kotak komentar (arsip baca-saja); "Kembali ke ERP" di header; HP 390 tanpa
scroll samping.
Tes: `PW=$(npm root -g)/playwright node frontend/tools/check-trello-archive.mjs`.

**Bukti "desktop tidak berubah" untuk markup JS** — `erp-style-dump.mjs`:

```bash
LEBAR=1440,820,390 node frontend/tools/erp-style-dump.mjs rekam sebelum.json - order,penjualan,timeline
# ubah kode, rekam lagi ke sesudah.json, lalu
node frontend/tools/erp-style-dump.mjs banding sebelum.json sesudah.json '-(1440|820)-'
```

Kunci elemen = jalur dari leluhur ber-id terdekat; pembungkus baru tetap menggeser indeks saudara
id-less — cocokkan sisanya lewat gaya + kotak yang identik sebelum menyebutnya selisih. Custom
property baru yang hanya diwarisi (mis. `--tl-cal-label-w`) muncul di computed style semua turunan;
itu bukan perubahan tampilan.

## Rombak tampilan HP (pemilik 26 Nov 2026)

Arah disetujui pemilik lewat prototipe artifact **"Lacos ERP Mobile"** (merah Lacos, Beranda bergrid,
tanpa menu ☰): kartu pembuka + tombol pil, KPI geser, kartu bagian dengan ↗, baris daftar ringkas, detail
meluncur, bottom sheet. Dikerjakan **bertahap, satu PR per tahap**; tiap tahap membuktikan tablet/desktop
tidak berubah (`erp-style-dump` 1440 & 820). CSS rombakan di `frontend/styles/_hp.css` (mobile-first,
diimpor sesudah `_closing.css`).

**Tahap 1 — cangkang** (`frontend/modules/core/beranda-hp.js`):
- **Tab bawah per peran, tanpa "Lainnya"** — Beranda + 3: Admin (`isAdmin`) Penjualan·Timeline·Keuangan;
  izin `penjualan` (CS) Penjualan·Timeline·Pelanggan; lainnya Absen (HR)·Timeline·Bahan. Modul tanpa izin
  diganti cadangan (`TAB_CADANGAN`). Dirender ulang tiap `rSidebarPermissions()` (login, ganti peran DEV).
- **Beranda = pusat menu**: sapaan (WIB) + tanggal + aksi utama (Buat Order → Penjualan + `openAddOrder`;
  peran operasional: Absen Hari Ini → HR) + **grid 7 modul per peran + "Semua"**. "Semua" = sheet
  `#more-menu` berisi SELURUH modul yang diizinkan, per kelompok (`MODUL`; izin dibaca dari
  `PAGE_PERM_MAP` — satu sumber dengan penjaga `go()`). Cuti & Izin / Lembur / Slip Gaji membuka HR di tab
  itu (`window.__hrTabAwal`, dibaca `initHr`).
- Beranda pemegang izin `dashboard` = halaman Dashboard dengan kartu Beranda di atasnya (`#m-hub-dash`,
  HP saja; judul "Dashboard" + tanggal disembunyikan di HP); tanpa izin itu (Desainer, Marketing) =
  `#page-beranda` (`self_service`, paling akhir di `PAGE_PERM_MAP` supaya tidak jadi halaman pertama
  desktop). Di HP tanpa tautan halaman, aplikasi mulai dari Beranda (`berandaHalaman()`).
- Avatar kanan atas tetap menu akun yang lama. Dashboard di bawah grid, halaman lain, dan modal belum
  dirombak (tahap 2: halaman harian — Penjualan, Timeline, Absen/HR, Closing; tahap 3: sisanya).
- Bukti: `erp-style-dump` kelompok baru **`cangkang`** (Dashboard, HR, topbar, sidebar, tab bawah, menu);
  isi grafik ApexCharts (id acak per render) tidak direkam. Tes: check-erp §2b (`[HP admin]`,
  `[HP produksi]`, `[HP desainer]`, `[1440]`), `PAGES` memuat `beranda`.

**Tahap 2a — Penjualan** (`orders-list.js` + `_hp.css`):
- Komponen baris HP **`.hrow`** (dipakai ulang di tahap berikutnya): inisial berwarna status
  (`ORDER_STATUS_META` color/bg), judul + subjudul satu baris, nominal + tag di kanan. Penjualan: pelanggan;
  `nomor · DL tgl · Lunas/DP n%/Belum bayar`; tag status, atau **"Telat · tgl"** merah kalau lewat deadline.
  Hanya di dalam `.mcard-list` (HP). **`.hrow-list` sengaja tanpa `display`** — `display:flex` mengalahkan
  `.mcard-list { display:none }` dan memunculkan daftar HP di bawah tabel desktop (tertangkap dump).
- Kartu pembuka: judul + subjudul + tombol pil "+ Buat Order" SEBARIS (bukan selebar kartu) supaya order
  pertama tetap < 45% tinggi layar (terukur 42%). KPI berdua-dua digeser (label + ikon di atas, angka besar),
  cari 44px + tombol Filter, status jadi chip (aktif = merah Lacos), daftar dalam satu kartu.
- **Detail order meluncur dari kanan** (`hp-push-in`), tutup lewat ‹ atau **geser dari tepi kiri**
  (`initEdgeSwipeBack`, `mobile-shell.js`: sentuhan ≤ 24px dari tepi, > ⅓ lebar = tutup; #mo-ord tidak lagi
  ikut geser-ke-bawah). Isi modal belum dirombak.
- Bukti: dump `penjualan,order` 1440/820 — 0 selisih gaya; 2.160 elemen HP yang diganti semuanya tanpa
  kotak di wadah `display:none`. Tes: check-erp §16 `[HP 2a]` (judul, KPI, chip, baris, Telat, animasi,
  geser panjang menutup / pendek kembali).

**Tahap 2b — Dashboard di bawah grid** (`beranda-hp.js`, `dashboard.js`, `_hp.css`):
- Kartu **"Perlu perhatian"** sesudah grid Beranda: order bukan draft/selesai/batal yang telat
  (`AppWorkflow.isOrderOverdue`) atau tenggatnya ≤ 2 hari (WIB), telat dulu lalu tenggat terdekat, maks 4
  `.hrow` — tag merah "Telat · tgl", kuning "Hari ini"/"Besok"/tgl. Dari `ORDERS` yang sudah dimuat (tanpa
  request baru); `rDash` memanggil `renderBerandaHp()` di akhir supaya kartunya membaca order terbaru.
  Nominal hanya untuk `bolehLihatUangOrder()`; ketuk baris = `openOrd`, panah ↗ = Penjualan (atau
  Timeline tanpa izin penjualan). Hanya untuk izin `penjualan`/`timeline`.
- Ubin KPI & kesehatan: label kalimat biasa (bukan kapital semua), angka tabular, lencana tidak patah.
- **Order Pipeline di HP = daftar status** (`.ps` bergaris tipis), bukan grafik batang: 14 status di
  grafik setinggi kartu saling tumpuk labelnya. `rDashPipeline` memilih lewat `matchMedia` (dan menggambar
  ulang saat lebar melewati batas); tablet/desktop tetap grafik (labelnya juga bertumpuk di sana — belum
  disentuh, di luar tahap ini).
- Bukti: dump `cangkang` 1440/820 — 0 selisih gaya (selain titik simpan yang beranimasi); 40 elemen baru per
  keadaan semuanya di `#m-hub-dash` tersembunyi tanpa kotak. Tes: check-erp §2b `[HP 2b]` (urutan & tag,
  nominal admin vs produksi tanpa nominal, ketuk baris → detail, panah → Penjualan/Timeline, label KPI,
  pipeline daftar di HP / grafik di 1440).

**Tahap 2c — Timeline** (`timeline.js`, `_hp.css`; alur status tidak berubah):
- Kepala halaman = kartu pembuka (judul "Timeline", jumlah order, chip Telat/Diam, Kanban/Kalender + Arsip).
- Tab kolom = chip ber-hitungan (aktif = merah Lacos) dalam bilah selebar layar yang menempel; chip aktif
  digeser masuk layar (`_tlRenderKolomTabs` — Final paling kanan dulu terpotong). Tinggi chip tetap ≥ 40px.
- Satu kolom tanpa bingkai & tanpa judul kolom (sudah di chip); kartu order sejajar kartu pembuka.
- Kartu (grid HP, `.kcard-top` = `display: contents`): pelanggan + penanda Telat/Diam di atas, nomor di
  bawahnya (bukan mono merah), status, tombol aksi selebar kartu (pil lembut `--accent-dim` / `--accent2`;
  tombol kedua bergaris), label tenggat kalimat biasa. Strip warna kolom disembunyikan di HP.
- Dua inline style kartu jadi kelas bernilai persis (`.kcard-meta`, `.kcard-gap` di `_core.css`) supaya bisa
  ditimpa di HP. Bukti: dump `timeline,penjualan,order` 1440/820 — 12.456 elemen, 0 selisih, 0 baru.
  Tes: check-erp `[HP 2c]` (kepala kartu, chip aktif merah & terlihat, kolom tanpa bingkai, urutan kartu &
  lebar tombol, tombol Selesaikan → sheet Selesaikan).

**Tahap 2d — HR & Absensi** (`_hp.css`, `hr.js`):
- Kepala HR & Absensi = kartu pembuka; teks panjang di bawah judul disembunyikan. HR: Refresh = tombol ikon
  40px di samping judul (`#hr-action-area` = `display: contents`), aksi tab selebar kartu di baris kedua.
  Absensi: tujuh aksi sebaris digeser (dulu bertumpuk tiga baris).
- KPI HR & Absensi = ubin berdua-dua yang digeser (seperti Penjualan), label kalimat biasa, angka tanpa mono.
- HR: kartu pembungkus tab & daftar dilepas — tab chip (tab aktif digeser masuk layar, `renderHrTabs`), cari
  44px, chip filter satu baris digeser (aktif = warna teks terbalik, bukan merah — merah sudah dipakai tab),
  kartu karyawan/payroll/kasbon berdiri sendiri; tombol kartu payroll sebaris.
- Kartu **Absen Hari Ini** = kartu fitur merah (gradasi `--accent`): jam Masuk/Pulang besar berdampingan,
  tombol absen utama putih, tombol lain transparan.
- Bukti: dump kelompok baru **`hr`** (tiap tab HR & Absensi) + `cangkang` 1440/820 — 9.160 elemen, 0 selisih
  (selain titik simpan yang beranimasi). Tes: check-erp `[HP 2d]` (9 cek).

**Tahap 2e — Closing Harian** (`_hp.css` saja; logika, bilah simpan, hitung per lembar tidak berubah):
- Judul halaman + baris tanggal/status (`.clo-head`) = satu kartu pembuka (`#page-closing:has(.clo-head) > .ph`
  bersudut atas, `.clo-head` bersudut bawah). Tombol ‹ › dan tanggal 40px.
- Seksi bersudut 18px; seksi "Uang" tanpa bingkai, kartu akun kas/bank berdiri sendiri (dulu kartu di dalam kartu).
- Bukti: dump kelompok baru **`closing`** 1440/820 — 0 selisih. Tes: check-erp `[HP 2e]`.

**Tahap 3a — kerangka halaman sisanya** (`_hp.css` saja): satu kosakata untuk Keuangan, Pengadaan, Alat,
Pelanggan, Bahan, Supplier, Produk, Kalkulator, Katalog, Leads, Pengaturan, Pengguna, Template.
- Kepala = kartu pembuka berjudul (`:is(#page-…) > .ph`; teks panjang disembunyikan, tombol pil 40px).
  Halaman yang sudah dirombak sendiri sengaja TIDAK masuk daftar `:is()` — aturan generik akan bocor ke
  properti yang tidak mereka setel.
- KPI (`.keu-summary`, `.master-summary`, `.peng-summary`, `.prod-summary`, `.tools-summary`, dan
  `#dt-summary-grid` lewat `grid-auto-flow: column` karena `display: grid !important`-nya) = ubin berdua-dua
  yang digeser, label kalimat biasa.
- `.card.has-mcards` tanpa kartu pembungkus; `.mcard` berdiri sendiri (16px), nomor & angka tanpa mono —
  generik di HP (HR punya aturan ber-id sendiri, Penjualan memakai `.hrow`). Pengaturan: `.g2` satu kolom.
- Bukti: dump kelompok baru **`halaman`** (keadaan awal 13 halaman) 1440/820 — 9.860 elemen, 0 selisih.
  Tes: check-erp `[HP 3a]`. Berikutnya: tab & filter per halaman (3b), isi detail order (3c), modal/form (3d).

**Tahap 3b — tab & filter** (`_hp.css`, `index.html`, `_core.css`):
- Tab Keuangan (`.keu-nav-tabs`, pembungkus baru — `display: contents` dari tablet, jadi desktop identik),
  Pengadaan (`.peng-sectab`), Alat (`.tools-tab`) = chip satu baris digeser, aktif merah Lacos; aksi tab
  Keuangan sebaris selebar layar.
- Bilah filter (`#keu-filter-transaksi`, `.peng-filter-bar`, `.prod-filter-bar`, `.tools-filter-bar`) tanpa
  kartu: grid — label kecil di kiri (sengaja tetap ada, dua grup sama-sama punya "Semua"), chip SATU baris
  digeser di kanan, pemisah/pengisi disembunyikan, cari 44px. Keuangan & Pengadaan memakai tiga kolom supaya
  pilihan akun/bulan (±140px) tidak melebarkan kolom label. Daftar transaksi Keuangan tanpa kartu pembungkus.
- **Inline style → kelas bernilai sama** (`_core.css`, "rombak HP 3b"): grup chip, pengisi, kotak cari
  (`.inp.keu-srch-inp`/`.peng-srch-inp`/`.prod-srch-inp` — `.inp.x` supaya tetap mengalahkan `.inp` seperti
  inline dulu), tombol aksi Keuangan → `.keu-act-btn`. Efek samping yang disengaja: kotak cari itu kini 16px di
  layar sentuh (inline 11px dulu mengalahkan aturan 16px → iPhone memperbesar layar saat disentuh).
- Bukti: dump `halaman` 1440/820 — 0 selisih; 68 "hilang/baru" = jalur `#keu-tabs` bergeser karena pembungkus,
  dicocokkan per gaya + kotak: 9 elemen identik + 1 pembungkus tanpa kotak per keadaan. Tes: check-erp
  `[HP 3b]` + `[1440]` (cari tetap 11px/200px, pembungkus `contents`). Anggaran inline style turun (451/1077).

**Tahap 3c — modal biasa = lembar dari bawah** (`_hp.css`, `_core.css`, `mobile-shell.js`):
- Semua modal yang BUKAN sheet layar penuh (form, konfirmasi, Bayar Gaji, Selesaikan, …) di HP menempel di
  dasar selebar layar: sudut atas 22px, pegangan (`::before` dipaku absolut — dialog berpadding dulu
  menaruhnya di atas ikon), meluncur naik (`sheet-in`), `padding-bottom: env(safe-area-inset-bottom)`.
  Lebar inline modal dikalahkan `min-width: 100%`; batas `.overlay .modal` di blok HP `_core.css` jadi
  `max-width: 100vw !important` (dulu 92vw — jumlah `!important` tetap). Sheet `.is-sheet` tidak berubah.
- **Geser ke bawah menutup** dari kepala (`.mhd`) atau pegangan (±24px teratas): `initSheetSwipe` menekan
  tombol Tutup modal itu sendiri (`[aria-label/title="Tutup"]` / `.btn-icon` terakhir di `.mhd`) supaya
  modal dinamis membereskan dirinya; tanpa tombol itu tidak bisa digeser. Waktu gestur pakai
  `performance.now()` (dulu `Date.now()` — dipaku harness, setiap geser terbaca flick).
- Bukti: dump `order,produk` 1440/820 — 0 selisih. Tes: check-erp `[HP 3c]` (geometri lembar, geser pendek
  kembali / panjang menutup, detail order tetap layar penuh) + `[1440]` (dialog tetap di tengah).

**Tahap 3d — isi detail order** (`_hp.css`, `orders-detail-modal.js`):
- Judul seksi (`.od-section-title`, ringkasan akordeon, label kartu Timeline) kalimat biasa di HP.
- Mode Penjualan: seksi kolom kiri berkartu 16px (`var(--bg2)`), seperti kartu info di atasnya.
- **Baris Batalkan/Hapus order di ujung**: di HP rail ditumpuk SESUDAH kolom kiri, jadi baris itu dulu
  terselip di antara Lampiran dan Pembayaran. `dangerHpHtml` = salinan `.od-bahaya--hp` di ujung rail
  (draft & berjalan); CSS memilih: HP mode Penjualan = salinan, tablet+/mode Timeline = baris kolom kiri
  (`.od-bahaya--hp { display: none }` di `_core.css`). Tes yang mengklik tombolnya memakai `:visible`.
- Bukti: dump `order` 1440/820 — 0 selisih; 100 elemen baru = salinan tersembunyi tanpa kotak.
  Tes: check-erp `[HP 3d]` + `[1440]`.
- Catatan tes: `scripts/test-attachment-performance.mjs` membaca `frontend/…` relatif terhadap cwd —
  jalankan dari root repo (dari folder lain: ENOENT, bukan kegagalan kode).

## Tampilan HP layar harian (2026-10-11)

Penjualan, modal order, dan Timeline di ≤ 767.98px. Alur status tidak berubah; tablet/desktop
dibuktikan identik (`erp-style-dump` 1440 & 820: 0 selisih, elemen baru semuanya tanpa kotak).

- **Modal order** (`orders-detail-modal.js`): sheet selebar layar di kedua mode (selektor
  `.overlay.is-sheet#mo-ord > .modal` mengalahkan `#mo-ord .modal { 96vw !important }`).
  Petunjuk + tombol status dibungkus `.od-rail-actions` — di HP dipaku ke dasar layar (dulu mode
  Penjualan harus menggulir seluruh modal), dari tablet `display: contents`; kartu Dokumen tetap di
  alur gulir. Baris item: kelas `.od-items--plain|dim` + `--fin`/`--hpp`, sel `.od-it-*` — HP dua
  tingkat, tablet+ grid px yang sama persis dengan grid inline lama (dulu nama item 0px di HP).
- **Input 16px**: jangan menulis `font-size` inline di input/select — mengalahkan aturan 16px
  `pointer: coarse` (Safari iPhone memperbesar layar). `.modal select.inp` (`_hr.css`) kini ikut 16px
  di layar sentuh.
- **Timeline**: tab kolom `#tl-col-tabs` + `#kanban-board[data-kolom-hp]` → satu kolom selebar
  layar, gulir halaman biasa. Bawaan per `roleCategory` (production → Produksi, design → Desain,
  lainnya → Finalisasi), pilihan diingat di `localStorage` `lacos_tl_kolom_hp:<userId>`. Tombol cepat
  kartu ≥ 40px di layar sentuh. Kalender: lebar kolom label = `--tl-cal-label-w` (JS & CSS satu
  angka; dulu `LABEL_W = 190` di JS vs 125px di HP → garis hari ini meleset 65px).
- **Penjualan**: `.ord-filter-set` (periode, tanggal, tipe, urutan) = `display: contents` di bar;
  di HP `orders-list.js` memindahkan **node yang sama** ke sheet `#mo-ord-filter` (matchMedia, balik
  saat ≥ tablet) — id & handler tetap utuh. Tombol "Filter (n)" = pilihan selain bawaan. Ringkasan
  satu strip, Export pindah ke sheet. `.ord-filter-group[hidden]` — DARI/SAMPAI dulu selalu tampil.
  Kartu order pertama 390×844: 65% → 40% tinggi layar.

**Modal order dirapikan (2026-10-27, semua lebar)** — tidak ada yang tampil dua kali:
- Stepper **"Progres Pengerjaan"** (`#mo-ord-hero`) dibuang di kedua mode — 3 tahap lama, sudah tidak
  cocok dengan Timeline 5 kolom; status = lencana judul. CSS `.od-stage-*` tinggal sebagai komponen
  design system (tidak dipakai aplikasi).
- Rail Penjualan: kartu Status/Deadline (berjalan) dan Ringkasan Total/Status/Terbayar/Sisa (draft)
  dibuang → satu blok **Pembayaran** (`payBlockHtml`: judul + "N% terbayar"/"Lunas"/"Belum dibayar",
  bar, baris ringkasan, Riwayat Bayar) untuk draft & berjalan. Mode Timeline tidak berubah.
- Tipe order terkunci (sesudah konfirmasi) = label `.od-type-tetap`, bukan segmen Produksi/Direct
  yang dipudarkan. Checklist kosong yang tidak bisa diisi (mode Penjualan) tidak ditampilkan. Tanggal
  dibuat berlabel "Dibuat …". Judul HP: nomor tidak dipatah, `.od-hd-judul` gap 6px di HP.
- Kotak merah "Area Risiko" → baris kalem `.od-bahaya` ("Batalkan order" / "Hapus order", garis atas,
  tombol teks merah). Pengamannya tetap dialog konfirmasi `cancelOrder`/`delOrder`.

## Ratchet utang CSS

```bash
node frontend/tools/css-debt.js            # periksa — exit 1 kalau utang naik
node frontend/tools/css-debt.js --update   # kencangkan anggaran setelah utang turun
```

Anggaran ada di `frontend/tools/css-debt-budget.json`. **Angkanya hanya boleh
turun.** Per 2026-08-06:

| metrik | jumlah |
|---|---|
| inline `style=` statis di `index.html` | 663 |
| inline `style=` statis di `modules/**.js` | 1449 |
| `!important` di `app.css` | 90 |
| ambang breakpoint (min/max digabung) | 9 |
| `var()` di template PDF | 9 |
| `var(--x)` ke token yang tak ada | 0 — **harus tetap 0** (tiap rujukan = bug tampilan) |

Migrasi ~2.300 inline style bukan pekerjaan sekali jalan; yang realistis adalah
menahan angkanya lalu menurunkannya sambil merapikan modul satu per satu.
Aturannya: **pakai kelas di `app.css`, bukan atribut `style=`.**

**Metrik ini sudah dua kali didefinisikan ulang** — keduanya karena angkanya
menghukum arah yang benar, bukan karena angkanya tidak enak dilihat:

- *ambang breakpoint* menggantikan "kondisi lebar unik" + "blok `@media`".
  Menulis mobile-first wajib menambah pasangan `min-width`, jadi `max-width:900`
  dan `min-width:900.02` kini dihitung sebagai **satu** ambang. Diverifikasi
  dengan definisi baru pada kode lama: 9 sebelum, 9 sesudah.
- *statis* + pengecualian `pdf-template-defaults.js` (2502 → 1720). Style yang
  nilainya dihitung (`left:${x}px`) tidak bisa jadi kelas, dan template PDF
  memang harus berdiri sendiri. **Ini redefinisi, bukan penurunan utang** —
  penurunan nyatanya 1720 → 1661 (`orders-detail-modal.js`) lalu → 1449
  (pemangkasan tabel).

**Tabel punya tool sendiri.** `_core.css` sudah punya base `table` / `thead th`
/ `tbody td`; kebanyakan inline di tabel cuma mengulangnya:

```bash
node frontend/tools/table-inline-prune.js --tulis frontend/modules/pages/nama.js
```

Hati-hati: nilai yang sama dengan base **belum tentu boleh dibuang** — inline
juga memblokir `tbody tr:last-child td` dan `tbody tr:hover td`. Tool ini sudah
menahan properti yang terkena; jangan longgarkan tanpa membuktikannya di
browser. Detail: `frontend/styles/README.md`.

Penegakan otomatis lewat git hook (opt-in, sekali per clone):

```bash
git config core.hooksPath .githooks
```

Lewati sekali kalau perlu: `SKIP_CSS_DEBT=1 git commit ...`

## URLs
| | URL |
|---|---|
| Webapp (kanonik) | https://app.lacosindonesia.com |
| Webapp (domain Pages) | https://database-app-csk-dt8.pages.dev |
| Landing | https://lacosindonesia.com |
| CRM | https://crm.lacosindonesia.com (Pages `lacos-crm`) |
| CMS konten | https://cms.lacosindonesia.com (Pages `lacos-cms`) |
| Worker (kanonik) | https://api.lacosindonesia.com |
| Worker (lama, masih aktif) | https://db-app-worker.lacosmadiun.workers.dev |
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
