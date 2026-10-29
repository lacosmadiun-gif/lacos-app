# Modul Keuangan — Audit & Implementasi (2026-05-20)

## Audit keuangan 9 Okt 2026

Aturan lengkapnya di CLAUDE.md ("Audit keuangan — aturan sejak 2026-10-09"). Ringkasnya:

- **Laporan terpotong 1000 jurnal** (max_rows PostgREST) — produksi 1.072 jurnal, ledger
  sendiri berimbang (selisih 0, tanpa jurnal timpang/tanpa baris). Semua pembacaan jurnal
  kini dipaging; repost tidak lagi menggandakan jurnal ke-1001+.
- **Keputusan pemilik:** tulis keuangan butuh izin keuangan (Admin & CS); buka kembali
  periode = Admin; laporan tetap terbuka untuk semua yang login.
- **Koreksi saldo** (migrasi `20261010004331`, diterapkan 10 Okt 2026 — 21 jurnal): (a) 13 pembayaran / 12 order Rp2.110.000
  dibukukan repost 20 Agt ke Piutang padahal dibayar sebelum order selesai → reklas ke Uang
  Muka, satu jurnal manual per order bertanggal 20 Agt; (b) 13 order Juli yang sudah dihapus
  meninggalkan Uang Muka −Rp16.851.063 & Piutang −Rp751.797 (pembayaran Juli tidak pernah
  dijurnal ke Uang Muka saat cutover akrual) → jurnal `opening_balance` 1 Agt per INV,
  lawan Laba Ditahan (net Dr Rp16.099.266). Sesudahnya tidak ada order bersaldo minus.
- **Refund** = baris `order_payments` tipe `refund` bernilai negatif, jurnal Dr Uang Muka /
  Cr kas-bank, izin eksak `penjualan:refund`. CHECK DB-nya (migrasi `20261009150000`)
  dijalankan pemilik di SQL Editor (butuh DROP CONSTRAINT).
- Juli 2026 sudah ditutup (tanpa closing entry — tidak ada pendapatan/beban di jurnal Juli).
  Agustus & September belum ditutup; tutup buku dulu gagal karena akun bersaldo kontra.
- Sisa yang BUKAN kode: stok persediaan negatif di beberapa bahan → perlu stock opname
  sebelum angka 1-1300 bisa dipercaya.

## Gaji manual → HR (2026-10-10)

- Pemicu: gaji dicatat per orang lewat Kas Keluar dengan nama di memo jurnal (terbaca semua
  akun yang login); CS bisa mencatat/menghapusnya. Keputusan pemilik: (1) gabung per tanggal
  bayar, rincian ke HR; (2) upah harian 5-2001/5-2002 tetap di Keuangan; (3) akun gaji/kasbon/
  hutang gaji (5-4001, 1-1500, 2-1004) hanya untuk pemegang `hr:payroll_process`.
- Kode: `worker/modules/gaji-manual.js` (dipakai pembukuan, finance journal, langganan),
  tabel `payroll_manual_entries`, `GET /hr/payroll/manual`, tab HR **Gaji Manual**. Detail di
  CLAUDE.md ("Gaji manual → HR").
- Data lama: 31 jurnal per orang di 14 tanggal (13 Agt – 3 Okt) → 14 jurnal gabungan lewat
  migrasi `…_gaji_manual_ke_hr.sql` (dijalankan pemilik; arsip `journal_gaji_arsip_20261010`).
- Lanjutan (PR `claude/gaji-manual-karyawan`, migrasi `…_gaji_manual_karyawan.sql`): penerima
  dipilih dari profil karyawan di Kas Keluar/Masuk akun gaji — wajib, kecuali dicentang "belum
  punya profil" (nama diketik). `payroll_manual_entries.employee_id`; baris lama ditautkan/dipecah
  lewat tombol Tautkan di HR → Gaji Manual (`PUT /hr/payroll/manual/:id`). 31 baris lama sudah
  ditautkan ke 9 profil yang dibuat dari keterangannya (migrasi `…_profil_dari_gaji_manual.sql`,
  dijalankan pemilik 10 Okt; arsip `gaji_manual_tautan_arsip_20261010`).
- Jangan menulis nama atau nominal gaji per orang ke repo/memory — tes memakai data sintetis.

## Closing Harian (2026-10-10)

- Pemicu: saran atasan pemilik — closing tiap hari supaya tahu hari itu ada order, penjualan,
  dan pengadaan apa; pemilik juga belum yakin saldo Kas Kecil di aplikasi sama dengan uang laci
  (kedisiplinan setor tunai belum diawasi). Sistem imprest/petty cash bulanan: **belum dulu**
  (keputusan pemilik 10 Okt).
- Data Sep–Okt (baca-saja): ±5 order baru, 4–5 pembayaran, ±6 mutasi Kas Kecil & ±6 BCA per
  hari; transaksi dicatat ±08.50–16.40 WIB; akun pembayaran dipilih manual tanpa bawaan
  (mayoritas BCA, sebagian tunai) — sumber selisih kas yang paling mungkin.
- Keputusan pemilik: selisih KAS dibukukan otomatis ke COA baru `5-3014 Selisih Kas`
  (bank hanya dicatat); pengingat 16.30 WIB (Admin bisa ubah); closing oleh Admin + CS
  (izin eksak `keuangan:closing_harian`); sesudah closing transaksi boleh berubah tapi ditandai.
- Desain & aturan: CLAUDE.md "Closing Harian". Closing hanya hari ini, closing ulang = revisi
  baru, saldo = definisi menu Akun (`saldo-kas.js`), Admin diberi tahu tiap selisih kas.
- Migrasi: Bagian A `20261010143052_closing_harian.sql` (tabel, COA 5-3014, jam pengingat);
  Bagian B `20261010143100_closing_harian_selisih_kas.sql` (CHECK `source_type` + `selisih_kas`,
  dijalankan pemilik di SQL Editor — wajib sebelum Worker baru online).
- **Closing pertama** membukukan selisih yang terkumpul sejak Agustus ke 5-3014 di hari itu.
- **29 Okt 2026 — hitung per lembar + modal laci** (permintaan pemilik): uang laci dihitung lewat
  gambar uang kertas/koin, bukan deretan angka ("angka bertumpuk jadi noise dalam satu modal");
  uang kertas memakai ilustrasi yang dikirim pemilik (satu lembar berisi 100rb–1rb + 75rb; 75rb
  tidak dipakai), dipotong per pecahan ke `frontend/assets/uang/*.webp`. Koin = SVG set 4 koin 2016
  buatan AI dari pemilik (aslinya berwarna uang kertas: 1000 kuning, 500 biru, 200 oranye, 100 merah
  muda) — "warnanya sesuaikan" → logam asli (aluminium, 1000 nikel), juga webp.
  Modal laci per akun kas diatur Admin; closing hanya menyarankan yang bisa disetor, setoran tetap
  dicatat sebagai Transfer. Per 29 Okt Closing Harian belum pernah dipakai di produksi (0 closing).
  Kalau penyebabnya diketahui (mis. diambil pemilik), Admin memindahkannya lewat Jurnal Manual
  (mis. ke 3-2001 Prive).

## Langganan (2026-10-08)

- Tab Keuangan → Langganan (`finance-langganan.js`, worker `subscriptions-handler.js`).
  Detail desain: bagian "Langganan" di CLAUDE.md.
- COA baru `5-3013 Biaya Langganan Software` di bawah `5-3000`. Dua jurnal manual lama
  dipindah ke sana (CapCut Agu Rp144.000 dari 5-3002; Google Drive & ChatGPT Sep
  Rp416.000 dari 5-3007) — arsip `journal_langganan_arsip_20261008`.
- Tab baru disembunyikan lewat atribut `hidden` (bukan style inline). `switchKeuTab`
  kini men-set `hidden` dan `style.display` sekaligus; elemen ber-`display` di CSS butuh
  aturan `[hidden] { display: none }` sendiri (lihat `.keu-nav-actions[hidden]`).
- Notifikasi/push membuka tab lewat `window.__keuTabAwal` (dibaca `go('keuangan')`).

## Cicilan & aset tetap (2026-10-29)

- Pemilik: cicilan pickup, angsuran tetap per bulan s/d Nov 2027, dibayar dari BCA (Lacos tidak punya
  rekening BRI — COA 1-1103/2-2002 ada tapi tak terpakai). Pemilik memilih pencatatan yang benar
  (aset + hutang leasing + penyusutan), bukan angsuran sebagai beban.
- Per 29 Okt: buku belum punya aset tetap; 2-2003 Hutang Leasing kosong; tidak ada angsuran yang
  pernah tercatat keluar dari BCA (Agt–Okt). Pickup hanya muncul di solar/parkir/servis.
- Dibangun: Langganan jenis cicilan (pokok/bunga), `fixed_assets` + penyusutan otomatis, COA
  1-2000/1-2001/1-2091/5-7004/5-8000/5-8001. Detail: bagian "Cicilan & aset tetap" di CLAUDE.md.
- Menunggu data pemilik: harga + DP (atau pokok kontrak), angsuran pertama & tanggal jatuh tempo,
  apakah Agt–Okt dibayar dari BCA. Sesudah itu: aset pickup + jurnal saldo awal (Kendaraan,
  akumulasi, Hutang Leasing, selisih ke Modal) + langganan cicilan dicatat lewat SQL. Umur 8 tahun
  garis lurus (kelompok 2 pajak) = asumsi yang disampaikan ke pemilik.

## Screening Penjualan & Expenses (2026-09-18)

- Laporan default dan summary keuangan menggunakan `/finance/sales-expenses`, bukan P&L akuntansi.
- `BB-MAT Bahan Baku dan Material` menggabungkan biaya sumber `5-1002`, vendor `5-2004`, dan pembelian bahan baku tunai `1-1300` pada jurnal `purchase` yang memiliki mutasi kas/bank. Reversal tetap diperhitungkan.
- Seluruh jurnal penjualan `4-1*` masuk omzet neto; pendapatan/koreksi di luar penjualan dipisahkan sebagai penyesuaian.
- `5-1001 HPP Penjualan` dari resep (`order_done`, `order_material_audit`) dikecualikan. **Sejak 2026-10-08** jurnal MANUAL ke 5-1001 dihitung sebagai BB-MAT — isinya belanja tunai nyata (cetak stiker, box, print UV; Sep 2026 Rp 698 rb) yang dulu ikut terbuang. Perubahan stok, uang muka, transfer, opening balance, closing, dan pembayaran hutang tidak menjadi expenses screening.
- **Metode HPP periodik** (`settings.hpp_method`, docs/HPP_PERIODIK_PLAN.md): untuk jurnal bertanggal ≥ `hpp_periodic_since`, biaya bahan = seluruh 5-1001 (HPP dari opname) dan pembelian 1-1300 tidak dihitung lagi. Bulan periodik tanpa opname terposting dikembalikan di `bulanTanpaOpname` dan ditampilkan sebagai peringatan.
- Nilai debit/kredit, jurnal historis, COA sumber, dan mekanisme stok tidak diubah. Ini laporan manajemen dengan pembelian bahan baku tunai, bukan pengganti neraca/closing/P&L akuntansi.
- Pencarian rincian dan export Excel memakai kategori laporan yang sama; kode dan nama akun sumber tetap tersedia untuk audit.
- Jurnal dipaginasi; kegagalan query tidak boleh berubah menjadi laporan kosong yang tampak valid.

## Arsitektur

- **Page HTML**: `id="page-keuangan"`
- **3 Tab utama** (setelah redesign 2026-06-08): Transaksi, Akun, Laporan
  - Sub-tab Laporan: Laba Rugi, Rekap, Per Order, Arus Kas, Neraca
  - Contextual action buttons di kanan nav
- **Period filter**: date range + shortcut (Bulan Ini, Bulan Lalu, 30 Hari, Kuartal Ini, Tahun Ini)
- **Data**: `PEMBUKUAN` array (period-filtered), `ACCOUNTS` array, `_finData` object (per tab laporan)
- **Key functions**:
  - `loadPembukuan(from, to)`, `rPembukuan()`
  - `switchKeuTab()`, `switchLaporanTab()`, `loadKeuangan()`, `rKeuangan()`
  - `rFinPL()`, `rFinRekap()`, `rFinPLOrders()`, `rFinCashFlow()`, `rFinNeraca()`
  - `loadAkun()`, `rAkun()`, `saveTransfer()`
  - `openAddInflow()`, `openAddOutflow()`
  - `exportLaporanPDF()` → `generatePdf('laporan_keuangan', data, ...)`
- **Modul file**: 11 file lazy-loaded ke `APP_PAGE_MODULES.keuangan` (finance-transactions.js, finance-trial-balance.js, finance-pl-aggregate.js, finance-general-ledger.js, finance-pl-comparative.js, finance-period-closing.js, finance-inventory-reconciliation.js, finance-keuangan.js, finance-jurnal-coa.js, finance-laporan.js, finance-modals.js)
- **Accrual accounting** (2026-06-14): journal-based SOT, trial balance, general ledger, PL comparative, inventory reconciliation, period closing — lihat CLAUDE.md section "Finance Scope"

## Koneksi ke Modul Lain

| Event | Trigger | Tipe | Kategori | ref_id |
|---|---|---|---|---|
| Order payment | Penjualan `addOrdPay` | inflow | — | order_id |
| PO cash confirmed | Pengadaan `confirmPO` | outflow | pembelian_bahan_baku | purchase_id |
| Bayar hutang | Pengadaan `saveBayar` | outflow | bayar_hutang | hutang_id |
| HPP order done | Worker (auto) | outflow | hpp_penjualan | order_id |
| Transfer antar akun | Keuangan | — | — | tabel `account_transfers` |

## P&L Categories (Worker Engine)

- `pembelian_bahan_baku` → **SKIP** (asset purchase, bukan beban P&L)
- `bayar_hutang` → **SKIP** (liability payment, bukan beban P&L)
- `hpp_penjualan` → `bebanHPP`
- `null` (tanpa kategori) → `bebanLain`

**Hanya `bebanHPP` dan `bebanLain` yang masuk Laba Rugi.** Ini BENAR secara akuntansi.

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| K1 | CRITICAL | `openPbSnapshot` untuk `bayar_hutang` — drilldown ke PO via `openPODetail(hutang.purchase_id)` | ✅ DONE |
| K2 | HIGH | Bayar hutang & pembelian bahan baku masuk beban P&L — fix di engine.ts (sudah exclude) + frontend (hapus baris misleading Rp 0) | ✅ DONE |
| K3 | MEDIUM | Shortcut "Tahun Ini" dan "Bulan Lalu" di period filter | ✅ DONE |
| K4 | MEDIUM | Transfer antar akun edit/delete — worker: `PUT/DELETE /finance/accounts/transfers/:id`; frontend: `openEditTransfer()`, `deleteTransfer()` | ✅ DONE |
| K5 | MEDIUM | Rekap "Pengeluaran Lainnya" drilldown — klik progress bar toggle inline list transaksi | ✅ DONE |
| K9 | HIGH | Edit akun bisa mereset `saldo_awal` ke 0 — fix: `/finance/accounts` return `saldo_awal` + `saldo` computed | ✅ DONE 2026-05-25 |
| K10 | HIGH | Hapus pembayaran hutang tidak menghapus outflow `bayar_hutang` — fix: `hutang_payments.outflow_id` + delete linked outflow | ✅ DONE 2026-05-25 |
| K12 | MEDIUM | Filter akun tab Transaksi tidak populate jika `ACCOUNTS` belum diload — fix: preload `loadAkun()` saat buka/apply Transaksi | ✅ DONE 2026-05-25 |
| K14 | LOW | `PUT /finance/accounts/transfers/:id` kurang validasi server-side — fix: validasi wajib akun, akun beda, nominal > 0 | ✅ DONE 2026-05-25 |
| CF1 | HIGH | Arus Kas menghitung outflow non-kas (`hpp_penjualan`) dan inflow tanpa akun, sehingga tidak selaras dengan mutasi kas/bank | ✅ DONE 2026-05-25 |
| K6 | MEDIUM | Export Excel buku besar — Laporan → Buku Besar: "Excel akun ini" + "Excel semua akun" (`GET /finance/general-ledger?all=1`, sheet Ringkasan + Buku Besar); Mutasi Kas (tab Transaksi) Excel sesuai filter layar + `GET /pembukuan?limit=all` (dulu diam-diam 500 baris); sisi saldo D/K buku besar mengikuti saldo normal akun | ✅ DONE 2026-10-10 |
| K8 | LOW | Komparasi laba rugi per akun: vs bulan sebelumnya (bawaan) / vs bulan sama tahun lalu (spanduk kalau bulan pembanding belum ada jurnal — data mulai Agt 2026), label bulan Indonesia, Excel | ✅ DONE 2026-10-10 |
| K16 | MEDIUM | Peringatan "sisi salah" palsu: Saldo Akun menilai dari mutasi bulan itu (bank yang lebih banyak keluar, Uang Muka yang pengakuannya > DP baru) dan buku besar/Saldo Akun menebak sisi normal dari `tipe` (Prive = ekuitas tapi normal debit). Kini sisi normal dari `normal_balance`, sisi saldo dari `saldo_akhir` kumulatif; Saldo Akun berkolom Saldo Awal \| Debit \| Kredit \| Saldo Akhir dan memuat akun bersaldo tanpa mutasi (`/finance/trial-balance`) | ✅ DONE 2026-10-10 |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| K7 | LOW | `deleteAkun` pakai `confirmAction()` bukan `showConfirm()` — inkonsisten |

## Debug Session 2026-05-25 - Sisa Temuan

Local dummy environment sudah tersedia untuk debug tanpa menyentuh data live. Baca `memory/local_dev_supabase.md`.

Sudah diverifikasi lokal dengan dummy data:
- `/finance/accounts`: `saldo_awal` dan `saldo` keluar; Kas Kecil `2.500.000 → 4.885.000`.
- `/finance/cashflow?from=2026-05-01&to=2026-05-31`: hanya transaksi dengan `account_id`; total masuk `5.310.000`, keluar `1.925.000`, net `3.385.000`.
- `/finance/pl?from=2026-05-01&to=2026-05-31`: tetap accrual/P&L; pendapatan `5.560.000`, HPP `2.150.000`, beban lain `175.000`, laba `3.235.000`.
- Delete hutang payment menghapus outflow terkait dan recalc hutang ke `unpaid` jika tidak ada payment.

Sisa kandidat bug:

| ID | Prioritas | Deskripsi |
|---|---|---|
| K11 | MEDIUM | Hapus pembayaran order menghapus inflow by `ref_id=order_id + nominal`, rawan salah kalau satu order punya dua payment nominal sama. Perlu linkage deterministik payment->inflow. |
| K13 | MEDIUM | Summary Transaksi dan laporan bisa terpotong oleh limit hardcoded (`/pembukuan` default 500, finance ledger 2000). |
| K15 | LOW | Beberapa render finance belum escape string user-controlled, misalnya keterangan transfer/laporan. |

## Batasan Yang Tidak Boleh Diubah

- **`ref_id` di `pembukuan`** — dipakai untuk drilldown; jangan ubah schema
- **`openOrdFromPembukuan(id)`** — dipanggil dari `rPembukuan` saat klik inflow
- **`generatePdf('laporan_keuangan', data, filename, fallbackFn)`** — signature tetap
- **Entry ber-ref_id protected dari delete** — hapus dari sumbernya
- **Worker `finance/handler.ts`** pakai `sub0/sub1/sub2` routing: `sub = parts.split('/')`

## Update Debug Lokal 2026-05-25

- K16 DONE: `/finance/pl-orders` memperbaiki HPP material proporsi. Report sekarang membawa `ref_id/material_id/satuan`, fetch konversi material, lalu hitung HPP material dari qty unit dasar.
- Verifikasi lokal pada `INV-20260525-001`: material Akrilik `900 cm²`, pendapatan `34.200`, HPP `15.750`, laba kotor `18.450`.
- K17 DONE: order selesai tidak lagi membuat `outflow` HPP di tab Transaksi. `/finance/pl` mengambil HPP dari per-order, sedangkan Transaksi hanya mencatat kas/bank nyata.
