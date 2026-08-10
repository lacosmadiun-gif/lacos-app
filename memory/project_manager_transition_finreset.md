# Transisi Manager & Reset Data Keuangan (mulai 2026-08-10)

> Dipindah dari auto-memory Claude (lokal, tidak portable) ke sini supaya ikut ter-sync
> lewat git ke device manapun. Baca ini di awal sesi kalau lanjut kerja soal transisi
> manager / cutover keuangan.

## Konteks

User jadi manager perusahaan ~2026-08-17 (seminggu dari 2026-08-10). Cutover data
keuangan **dikonfirmasi tanggal 2026-08-25** (bukan "bulan depan" seperti awalnya —
dimajukan begitu tanggal pastinya diputuskan; dipilih karena itu hari payroll cair,
supaya cutover tidak memotong satu siklus gajian jadi dua sisi buku). Data non-keuangan
(bahan baku, dll) tidak terpengaruh — ini scope-nya "soal uang" saja.

**Why:** Data keuangan di DB sekarang tidak valid dijadikan basis laporan bulanan —
buku tidak balance, belum pernah diaudit, belum pernah stock opname. Begitu user take
over, dia pegang semua planning/management; owner cuma terima laba bersih bulanan.

**Keputusan:** BUKAN wipe total. Data lama (semua yang masuk dari penjualan/order
sampai tanggal cutover) jadi **legacy/historical saja** — tetap disimpan, bisa dilihat,
tapi tidak lagi dianggap valid untuk laporan berjalan. Ini pendekatan opening-balance-
cutover, dikonfirmasi user dengan istilah itu sendiri. Infrastruktur yang sudah ada di
kode dan relevan: endpoint `close-period`/`reopen-period`, `trial-balance` (bukti
debit=kredit), `inventory-reconciliation` (jurnal vs stok operasional).

## Temuan trial balance (snapshot 2026-08-10, read-only)

Double-entry sendiri balance (total debit=kredit di 303 journal entries), tapi
`1-1300 Persediaan Bahan Baku` **negatif** (jurnal: -Rp39,1jt, hitungan operasional
stok×harga_beli: -Rp28,2jt; 54 material dengan stok_qty negatif total -Rp30,6jt) —
tanda klasik stok fisik pra-launch tidak pernah dimasukkan sebagai saldo awal, jadi
COGS narik dari "persediaan hantu" sejak go-live (2026-06-14). Ini bikin Laba Ditahan
(saat itu ~Rp13,4jt akumulasi) ikut dicurigai, karena dibangun dari matematika COGS
yang sama-sama rusak itu.

**Keputusan user:** TIDAK melakukan proyek stock opname/rekonsiliasi sebelum cutover —
belum ada role yang ditugaskan untuk hitung fisik, jadi itu di luar scope sekarang.
Requirement untuk 2026-08-25 sebagai gantinya: **disiplin proses** — setiap transaksi,
sekecil apapun, wajib ter-entry ke ERP mulai saat itu, supaya buku pasca-cutover
lengkap & bisa dipercaya walau tanpa hitung fisik retroaktif. User secara eksplisit
framing ini sebagai **KPI** yang jadi pertimbangan evaluasi lebih besar — bukan sekadar
kerapian pembukuan.

Kalau diminta bantu lagi soal ini: langkah alami berikutnya adalah audit titik-titik di
ERP yang sekarang punya gap/friksi yang bikin transaksi riil bisa tidak ke-entry (kas
keluar informal, adjustment manual yang bypass `pembukuan`, langkah pembelian/goods-
receipt yang bisa di-skip) — belum pernah ditawarkan, relevan kalau topik ini muncul lagi.

## Analisa spreadsheet cashflow manual (2026-08-10)

User kasih 3 bulan Excel cashflow manual (`CASHFLOW LACOS - APRIL/MEI/JULI 2026.xlsx`,
dari folder Downloads user, bukan bagian repo) — workbook per bulan dengan sheet
`CASHFLOW BCA`, `CASHFLOW BRI`, `PIUTANG`, `REKAP PER POS AKUN`, `LAPORAN LABA RUGI`,
`PLN TOTEM NEON BOX`, `HUTANG KOH ACEK`. Temuan:

- Sheet `LAPORAN LABA RUGI` dan `REKAP PER POS AKUN` **tidak dipakai** di ketiga file —
  masih placeholder template ("DESEMBER 2025", semua nilai 0). Data transaksi riil cuma
  hidup di sheet ledger mentah `CASHFLOW BCA`/`BRI`.
- Entri April "+ BIAYA ADMIN BANK" Rp9.002.500 di baris terakhir bulan dengan kolom item
  kosong, muncul tepat setelah entri "SUNTIKAN DANA" dan beberapa baris sebelum entri
  "SELISIH BANK". Polanya konsisten dengan **penyesuaian penyeimbang akhir bulan**, bukan
  biaya administrasi berulang — karena itu **dikeluarkan dari perhitungan biaya tetap**
  supaya tidak menggelembungkan baseline. Perlu dikonfirmasi ke penyusun ledger sebelum
  disimpulkan lebih jauh.
- Akun BRI nyaris tidak dipakai — cuma 1 transaksi riil dalam 3 bulan (Rp25jt dari PT.
  Papan Mapan Karya untuk job "LEBAK BULUS I", dipasangkan dengan bayar subkon Rp10jt ke
  "Pak Junianto" lewat BCA bulan yang sama). Awalnya dikira contoh "project revenue"
  campur di ledger — lihat koreksi user di bawah.
- Saldo akhir BCA April (Rp3.462.000) TIDAK sama dengan saldo awal BCA Mei
  (Rp6.450.778) — ada gap ~Rp3jt antar bulan berurutan yang belum terjelaskan.

**User menolak pakai data ini untuk hitung BEP/margin gabungan** — retail dan project
punya "rumah" biaya sendiri-sendiri (material, operasional, cicilan alat beda-beda per
segmen), jadi mencampur keduanya menyesatkan. Yang dianggap valid dipakai sekarang:
cuma item yang benar-benar flat tiap bulan (gaji karyawan + overhead kecil tetap) —
dari sampel 3 bulan, gaji rata-rata ≈Rp19,58jt/bulan + overhead lain ≈Rp3,50jt/bulan ≈
**Rp23,1 juta/bulan fixed floor**. ERP belum punya sistem anggaran; user berencana
bikin nanti, terikat ke COA tertentu. Untuk sekarang user mau menelusuri sendiri bulan
berjalan, bukan retrofit data lama yang campur.

## Koreksi penting: `design_prod` BUKAN penanda "project" (2026-08-10)

Analisa awal salah menyimpulkan COA `4-1002 Pendapatan Project` sebagai segmen bisnis
riil yang beragam. **User mengoreksi**: `order_type` (`direct` vs `design_prod`) itu tag
**alur kerja operasional** (butuh tahap design+produksi atau tidak) — nyaris semua job
custom akrilik/signage butuh alur ini walau customer-nya retail biasa. Satu-satunya job
yang benar-benar "project" adalah Huruf Timbul BKAD Kota Madiun (Rp24jt, 56% dari total
saldo 4-1002 saat itu) — itupun menurut user seharusnya dicatat di ledger tim project
terpisah, bukan di ERP ini. **ERP ini khusus mengelola retail, bukan project** — user
eksplisit menolak menambah penanda project (checkbox/tag/dsb); tidak akan ada order
project lagi lewat jalur normal ERP ini.

**Fix yang sudah dikerjakan & di-deploy** (commit `aa8eb7f`, worker version
`d09110af`): [`orders-core-handler.js`](../worker/modules/orders-core-handler.js) —
semua order yang jadi `done` sekarang selalu diakui sebagai Pendapatan Retail (`4-1001`),
apapun `order_type`-nya. `4-1002` dibiarkan tetap ada di COA (tidak dihapus) supaya
histori jurnal lama (termasuk BKAD) tetap valid — cuma tidak dipakai lagi untuk order baru.
Data BKAD lama di 4-1002 **sengaja dibiarkan** (bukan dikoreksi manual) — ikut jadi
legacy/historical begitu cutover 25 Agustus berlaku, sesuai rencana reset yang sudah
disepakati.

## Bug Neraca: "Laba Periode" dobel-hitung periode yang sudah ditutup (2026-08-10)

Owner sempat lihat Neraca (screenshot 2026-08-10, per tanggal ~10 Agustus) dengan
selisih Total Aset vs Total Liabilitas+Ekuitas sebesar **persis Rp13.384.232** — angka
merah "ada transaksi yang belum tercatat di jurnal" ternyata salah diagnosis oleh app.

Root cause: Juli 2026 sudah di-`close-period` (1 Agustus), laba bersih Juli
(Rp13.384.231,67) sudah dijurnal masuk `Laba Ditahan` (3-3001). Tapi endpoint
`/finance/neraca` ([`handler.ts:365-384`](../worker/modules/finance/handler.ts))
selalu default `from` ke 1 Januari tahun berjalan untuk hitung `labaPeriode` — jadi laba
Juli yang sudah closed ke-hitung ULANG di `labaPeriode`, dobel dengan yang sudah ada di
`Laba Ditahan`. Total Aset (posisi kumulatif riil) benar; `labaPeriode` yang kegedean.

**Fix sudah di-deploy** (commit `28d2117`, worker version `baceab85`): default `from`
sekarang jadi sehari setelah `period_end` closed_periods terakhir (bukan 1 Januari),
fallback ke 1 Januari kalau belum pernah ada period yang ditutup. Diverifikasi lewat
query read-only ke data produksi sebelum deploy — selisih hilang sampai ke rupiah
setelah fix.

## Status saat ini

- Dua bug jurnal/laporan sudah ditemukan & diperbaiki hari ini (revenue Retail-only,
  Neraca dobel-hitung) — keduanya relevan langsung ke keakuratan laporan yang jadi basis
  cutover 25 Agustus.
- Masih menunggu data spreadsheet lain (kalau ada) sebelum analisa game-plan penuh.
- Mekanisme teknis cutover 25 Agustus itu sendiri (bagaimana persisnya status "legacy"
  diterapkan, apakah pakai `close-period` di tanggal itu, bagaimana saldo awal baru
  ditetapkan) **belum didesain** — baru arah (legacy, bukan hapus) dan tanggal yang fix.
- Belum ada eksekusi destruktif apapun terhadap data.
