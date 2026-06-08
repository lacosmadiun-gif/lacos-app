# LACOS WebApp Guidebook

SOP, User Manual, dan Training Curriculum

Status: Draft awal
Versi: v0.1
Last updated: 2026-06-08

---

## Cara Membaca Dokumen Ini

Dokumen ini disusun untuk membantu user LACOS memahami cara kerja WebApp dari sisi operasional harian. Versi ini masih draft awal; isi final akan dikembangkan bertahap dari blueprint di `docs/LACOS_WEBAPP_GUIDEBOOK_BLUEPRINT.md`.

Format penyajian PDF mengikuti `docs/LACOS_WEBAPP_GUIDEBOOK_PRESENTATION_PLAN.md`.

Dokumen final akan dibuat menjadi PDF setelah isi, screenshot, dan layout selesai direview.

---

## Daftar Isi Draft

1. Gambaran Sistem
2. Role dan Hak Akses
3. Alur Bisnis Utama
4. Dashboard
5. Penjualan dan Order
6. Timeline Produksi
7. Calculator
8. Produk
9. Bahan Baku dan Stok
10. Pengadaan dan Hutang
11. Keuangan
12. Pelanggan
13. Media, Portfolio, dan Blog
14. Template Dokumen / PDF Designer
15. SOP Harian per Role
16. Training Curriculum
17. Troubleshooting
18. Glossary
19. Appendix Maintenance dan Deploy

---

## 1. Gambaran Sistem

### Tujuan Bab

Menjelaskan WebApp LACOS sebagai pusat kerja operasional: dari estimasi harga, order, produksi, stok, pengadaan, pembayaran, sampai laporan.

### Ringkasan

WebApp LACOS dipakai untuk menghubungkan pekerjaan harian tim penjualan, design, produksi, finance, dan owner/admin. Setiap order sebaiknya masuk ke sistem agar status, deadline, pembayaran, HPP, dan laporan bisa dilacak.

### Modul Utama

| Modul | Fungsi Utama |
|---|---|
| Dashboard | Melihat ringkasan kondisi bisnis |
| Penjualan | Membuat dan mengelola order |
| Timeline | Mengontrol status design, produksi, dan finalisasi |
| Calculator | Menghitung HPP, jasa luar, margin, dan harga jual |
| Produk | Mengelola template produk, SKU, HPP, harga, dan katalog |
| Bahan Baku | Mengelola material, satuan, harga beli, dan stok |
| Pengadaan | Mengelola PO, penerimaan barang, dan hutang supplier |
| Keuangan | Mencatat transaksi dan membaca laporan |
| Pelanggan | Mengelola data customer |
| Media/Portfolio/Blog | Mengelola aset dan konten publik |
| Template Dokumen | Mengatur desain PDF/dokumen |

### Checklist Pemahaman

- User tahu modul mana yang dipakai untuk pekerjaannya.
- User tahu order adalah pusat alur kerja.
- User tahu Calculator dipakai sebelum/selama membuat estimasi atau produk.
- User tahu Keuangan membaca data dari pembayaran, hutang, dan transaksi.

---

## 2. Role dan Hak Akses

### Tujuan Bab

Menjelaskan peran masing-masing user dan batasan kerja di dalam sistem.

### Draft Tabel Role

| Role | Fokus Kerja | Modul Utama |
|---|---|---|
| Admin / Owner | Monitoring, audit, konfigurasi, laporan | Semua modul |
| CS / Admin Penjualan | Customer, order, pembayaran, follow-up | Dashboard, Penjualan, Timeline, Pelanggan, Calculator |
| Design | Proses design dan revisi | Timeline, Order Detail |
| Production | Proses produksi dan finalisasi | Timeline, Order Detail |
| Finance | Pembayaran, transaksi, hutang, laporan | Keuangan, Pengadaan, Penjualan |
| Content Admin | Media, portfolio, artikel, template | Media, Portfolio, Blog, Template Dokumen |

### Checklist Pemahaman

- User tahu role miliknya.
- User tahu modul yang harus dipakai setiap hari.
- User tahu kapan perlu eskalasi ke admin/owner.

---

## 3. Alur Bisnis Utama

### Tujuan Bab

Menjelaskan alur kerja end-to-end dari customer minta harga sampai order selesai dan terbaca di laporan.

### Alur Ringkas

1. Customer meminta estimasi.
2. CS/Admin membuat kalkulasi di Calculator.
3. Estimasi disimpan sebagai produk atau langsung dibuat menjadi order.
4. Order dilengkapi dengan customer, deadline, item, catatan, dan pembayaran.
5. Order dikonfirmasi.
6. Design memproses order.
7. Produksi menjalankan order.
8. Order masuk finalisasi.
9. Customer pickup atau pemasangan selesai.
10. Order ditutup sebagai `done`.
11. Finance membaca pembayaran, piutang, HPP, dan laba.

### Catatan Penting

`done` berarti pekerjaan operasional sudah selesai. Order yang sudah `done` tetapi belum lunas tetap menjadi piutang untuk follow-up finance.

---

## 4. Dashboard

Draft isi:
- Tujuan Dashboard.
- KPI yang harus dilihat setiap pagi.
- Cara membaca order aktif.
- Cara membaca hutang/piutang.
- Checklist harian owner/admin.

---

## 5. Penjualan dan Order

Draft isi:
- Membuat order.
- Mengisi customer.
- Menambah item.
- Mengatur deadline.
- Mencatat pembayaran.
- Mengonfirmasi order.
- Membaca ringkasan order.
- Checklist sebelum order dikonfirmasi.

---

## 6. Timeline Produksi

Draft isi:
- Kanban timeline.
- Kalender/Gantt.
- Status order.
- Design workflow.
- Production workflow.
- Finalisasi/pickup/pemasangan.
- Checklist order.
- Lampiran.

---

## 7. Calculator

Draft isi:
- Kapan memakai Calculator.
- Input nama produk, satuan, dimensi, dan jumlah.
- Daftar Bahan.
- Mode Manual vs Auto.
- Jasa Luar.
- HPP Bahan, HPP Jasa, HPP Total.
- Modal Keluar.
- Margin.
- Simpan Produk.
- Buat Order.

### Checklist Calculator

- Nama produk sudah jelas.
- Dimensi sudah benar.
- Jumlah pcs sudah benar.
- Semua bahan sudah masuk.
- Jasa luar sudah masuk jika ada vendor/outsource.
- HPP total masuk akal.
- Harga jual lebih besar dari HPP.
- Jika membuat order, customer dan deadline dilengkapi setelah order terbuka.

---

## 8. Produk

Draft isi:
- Produk sebagai template.
- SKU/kode produk.
- Kategori.
- HPP dan harga jual.
- Duplicate produk.
- Edit bahan via Calculator.
- Shop dan Simulator.

---

## 9. Bahan Baku dan Stok

Draft isi:
- Material.
- Satuan dan konversi.
- Harga beli.
- Stok minimum.
- Stok opname.
- Riwayat harga.
- Kerugian material.

---

## 10. Pengadaan dan Hutang

Draft isi:
- PO cash dan credit.
- Confirm PO.
- Goods receipt.
- Hutang dagang.
- Pembayaran hutang.
- Export.

---

## 11. Keuangan

Draft isi:
- Transaksi.
- Akun.
- Transfer akun.
- Laporan.
- Laba Rugi.
- P&L per order.
- Arus Kas.
- Neraca.
- Kategori outflow penting.

---

## 12. Pelanggan

Draft isi:
- Tambah/edit pelanggan.
- Data minimum pelanggan.
- Hubungan pelanggan dengan order.

---

## 13. Media, Portfolio, dan Blog

Draft isi:
- Upload media.
- Media Library.
- Portfolio.
- Artikel/blog.
- SEO dasar.

---

## 14. Template Dokumen / PDF Designer

Draft isi:
- Template list.
- Visual Designer.
- Canvas.
- Properties.
- Variable.
- Preview dan save.

---

## 15. SOP Harian per Role

### CS/Admin

Checklist draft:
- Cek Dashboard.
- Cek order aktif.
- Follow-up order yang belum lengkap.
- Buat order baru jika ada customer.
- Catat pembayaran.
- Update status.

### Design

Checklist draft:
- Cek Timeline.
- Ambil order design.
- Upload lampiran.
- Update status review/revisi/approved.

### Production

Checklist draft:
- Cek Timeline produksi.
- Update status produksi.
- Jalankan finalisasi.
- Tandai pickup/pemasangan.

### Finance

Checklist draft:
- Cek pembayaran masuk.
- Cek piutang.
- Cek hutang.
- Cek laporan bulan berjalan.

### Owner/Admin

Checklist draft:
- Cek KPI.
- Cek order terlambat.
- Cek piutang/hutang.
- Cek margin/laba.

---

## 16. Training Curriculum

### Rencana 7 Hari

| Hari | Fokus | Output |
|---|---|---|
| 1 | Orientasi sistem | User bisa login dan memahami modul |
| 2 | Penjualan | User bisa membuat order draft |
| 3 | Timeline | User bisa membaca dan update status |
| 4 | Calculator/Produk/Bahan | User bisa membuat estimasi |
| 5 | Pengadaan/Keuangan | User memahami transaksi dasar |
| 6 | Media/Template | User memahami konten dan dokumen |
| 7 | Simulasi end-to-end | User menjalankan workflow lengkap |

---

## 17. Troubleshooting

Draft isi:
- Tidak bisa login.
- Session habis.
- Data tidak muncul.
- Order tidak bisa dikonfirmasi.
- HPP tidak muncul.
- Upload gagal.
- PDF tidak sesuai.

---

## 18. Glossary

Draft istilah:
- HPP
- Modal Keluar
- Jasa Luar
- DP
- Pelunasan
- Piutang
- Hutang
- PO
- Goods Receipt
- Timeline
- Finalisasi
- P&L
- Neraca
- Arus Kas

---

## Appendix A — Maintenance dan Deploy

Draft isi:
- URL production.
- Worker.
- Supabase.
- Pages deploy.
- Worker deploy.
- Migration.
- Catatan Calculator `jasa_vendor`.
