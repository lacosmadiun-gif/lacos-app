# LACOS WebApp Guidebook

SOP, User Manual, dan Training Curriculum

Status: Draft konten awal
Versi: v0.1
Last updated: 2026-06-09

---

## Cara Membaca Dokumen Ini

Dokumen ini disusun untuk membantu user LACOS memahami cara kerja WebApp dari sisi operasional harian. Versi ini masih draft konten awal; isi final akan dikembangkan bertahap dari blueprint di `docs/LACOS_WEBAPP_GUIDEBOOK_BLUEPRINT.md`.

Format penyajian HTML interaktif dan PDF mengikuti `docs/LACOS_WEBAPP_GUIDEBOOK_PRESENTATION_PLAN.md`.

Prototype HTML interaktif ada di `docs/guidebook/index.html`. PDF final akan dibuat dari versi HTML setelah isi, visual state, dan layout selesai direview.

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

### Dipakai Oleh

Semua role. Bab ini menjadi peta utama sebelum user belajar modul satu per satu.

### Kapan Dipakai

- Saat onboarding user baru.
- Saat mengecek kenapa order belum bergerak.
- Saat audit order yang datanya tidak lengkap.
- Saat menyamakan cara kerja CS/Admin, Design, Production, Finance, dan Owner.

### Konsep Utama

| Konsep | Penjelasan |
|---|---|
| Order adalah pusat alur | Semua pekerjaan customer sebaiknya berujung ke order agar status, deadline, pembayaran, HPP, dan laporan terbaca. |
| Calculator adalah alat estimasi | Calculator dipakai untuk menghitung HPP, jasa luar, margin, harga jual, dan bisa menjadi sumber awal produk/order. |
| Timeline adalah kontrol produksi | Setelah order dikonfirmasi, progress design, produksi, dan finalisasi dipantau dari Timeline. |
| Keuangan membaca dampak bisnis | Pembayaran, piutang, HPP, hutang, dan laba harus konsisten agar laporan owner akurat. |
| `done` bukan berarti lunas | `done` berarti pekerjaan operasional selesai. Jika pembayaran belum lunas, order tetap perlu follow-up finance. |

### Workflow End-to-End

1. Customer meminta harga, produksi, atau jasa tertentu.
2. CS/Admin mengumpulkan kebutuhan minimum: nama customer, item, ukuran, jumlah, deadline, dan catatan khusus.
3. CS/Admin membuka Calculator jika harga/HPP perlu dihitung.
4. Estimasi dari Calculator dipakai untuk menentukan harga jual.
5. Jika item akan dipakai berulang, estimasi disimpan menjadi produk.
6. Jika item langsung dipesan customer, estimasi dibuat menjadi order draft atau dimasukkan ke order.
7. CS/Admin melengkapi order: customer, item, deadline, catatan, lampiran, diskon, dan pembayaran awal jika ada.
8. CS/Admin mengecek ulang ringkasan total, HPP, dan sisa pembayaran.
9. Order dikonfirmasi setelah data minimum aman.
10. Design menerima pekerjaan dari Timeline jika order membutuhkan proses design.
11. Design mengunggah atau memperbarui lampiran, lalu memindahkan status sesuai progress.
12. Production menjalankan pekerjaan setelah file/design siap atau order siap produksi.
13. Production memperbarui status produksi sampai finalisasi, pickup, pemasangan, atau pengiriman selesai.
14. CS/Admin atau Production menutup order sebagai `done` ketika pekerjaan operasional selesai.
15. Finance mengecek pembayaran, piutang, transaksi, HPP, hutang, dan laporan.
16. Owner/Admin membaca dashboard dan laporan untuk monitoring bisnis.

### Handoff Antar Role

| Dari | Ke | Syarat Handoff |
|---|---|---|
| Customer | CS/Admin | Kebutuhan customer sudah dicatat dengan jelas. |
| CS/Admin | Design | Order sudah dikonfirmasi dan file/catatan design tersedia jika dibutuhkan. |
| Design | Production | Design sudah approved atau status internal sudah siap produksi. |
| Production | CS/Admin | Produksi selesai dan order siap pickup, pasang, atau kirim. |
| CS/Admin | Finance | Pembayaran, sisa tagihan, dan status order sudah jelas. |
| Finance | Owner/Admin | Laporan pembayaran, piutang, hutang, dan laba sudah bisa dibaca. |

### Checklist Sebelum Order Masuk Produksi

- Customer sudah dipilih atau dibuat.
- Nomor kontak customer valid.
- Item order sudah jelas.
- Ukuran, jumlah, dan satuan sudah benar.
- Deadline sudah terisi.
- Catatan produksi/design sudah masuk jika ada.
- Lampiran sudah masuk jika dibutuhkan.
- Harga jual sudah disetujui.
- Pembayaran awal sudah dicatat jika customer membayar DP.
- Order sudah dikonfirmasi.

### Kesalahan Umum

| Kesalahan | Dampak | Cara Menghindari |
|---|---|---|
| Order dibuat tanpa deadline | Timeline sulit diprioritaskan. | Isi deadline sebelum order dikonfirmasi. |
| Item belum detail | Design/produksi perlu tanya ulang. | Catat ukuran, jumlah, satuan, bahan, dan catatan khusus. |
| HPP belum dicek | Margin bisa salah. | Gunakan Calculator untuk item yang perlu estimasi biaya. |
| Pembayaran tidak dicatat | Piutang dan cashflow tidak akurat. | Catat DP/pelunasan saat pembayaran diterima. |
| Order ditutup padahal belum selesai | Laporan operasional bias. | Gunakan `done` hanya ketika pekerjaan benar-benar selesai. |

### Output yang Benar

Di akhir alur, sistem harus menampilkan order dengan status yang benar, item lengkap, pembayaran terbaca, HPP masuk akal, dan laporan finance/owner bisa dipakai tanpa rekonsiliasi manual besar.

### Latihan Training

Buat satu simulasi order dari customer baru: mulai dari estimasi harga di Calculator, buat order draft, catat DP, konfirmasi order, pindahkan status di Timeline, lalu tutup order sebagai `done`.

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

### Tujuan Bab

Membantu CS/Admin membuat order yang rapi, bisa diproses tim produksi, dan bisa dibaca oleh finance.

### Dipakai Oleh

CS/Admin, Owner/Admin, Finance, dan role lain yang perlu membaca detail order.

### Kapan Dipakai

- Saat ada customer melakukan pemesanan.
- Saat customer membayar DP atau pelunasan.
- Saat order perlu dikonfirmasi agar masuk workflow.
- Saat tim perlu mengecek detail item, deadline, status, atau sisa pembayaran.

### Istilah Penting

| Istilah | Arti Praktis |
|---|---|
| Draft | Order sudah dibuat tetapi belum resmi masuk workflow produksi. |
| Confirmed | Order sudah dikonfirmasi dan siap masuk Timeline. |
| Direct | Order langsung tanpa workflow produksi kompleks. |
| Produksi | Order membutuhkan proses design/produksi/finalisasi. |
| DP | Pembayaran awal customer. |
| Pelunasan | Pembayaran akhir untuk menutup sisa tagihan. |
| Diskon | Potongan harga pada order. |
| Item | Produk, material, jasa, atau custom line yang dijual ke customer. |
| Lampiran | File referensi, bukti, desain, atau dokumen pendukung order. |

### SOP Membuat Order Draft

1. Buka modul Penjualan.
2. Pilih tombol untuk membuat order baru.
3. Pilih customer yang sudah ada atau buat customer baru.
4. Isi nomor kontak customer jika belum tersedia.
5. Isi deadline order.
6. Pilih tipe order sesuai kebutuhan: produksi atau direct.
7. Tambahkan item order.
8. Isi nama item, jumlah, satuan, harga, dan catatan jika dibutuhkan.
9. Tambahkan lampiran jika customer memberi file referensi.
10. Cek ringkasan subtotal, diskon, total, pembayaran, dan sisa tagihan.
11. Simpan order sebagai draft jika data belum final.

### SOP Menambah Item Order

1. Buka order yang sedang dibuat atau diedit.
2. Pilih jenis item yang sesuai: produk, material, jasa, atau custom.
3. Isi jumlah dan satuan.
4. Pastikan harga jual sesuai kesepakatan.
5. Isi catatan item jika ada detail produksi penting.
6. Cek ulang total order setelah item ditambahkan.

### SOP Mencatat Pembayaran

1. Buka order terkait.
2. Pilih bagian pembayaran.
3. Pilih tipe pembayaran: DP, pelunasan, atau pembayaran lain yang tersedia.
4. Isi nominal sesuai uang yang benar-benar diterima.
5. Pilih akun/metode pembayaran jika tersedia.
6. Simpan pembayaran.
7. Cek apakah total terbayar dan sisa tagihan sudah berubah sesuai transaksi.

### SOP Mengonfirmasi Order

1. Pastikan customer, kontak, item, harga, deadline, dan catatan sudah benar.
2. Pastikan DP sudah dicatat jika order mensyaratkan DP.
3. Pastikan lampiran masuk jika diperlukan untuk design/produksi.
4. Pilih aksi konfirmasi order.
5. Cek status order setelah konfirmasi.
6. Buka Timeline untuk memastikan order muncul pada workflow yang sesuai.

### Checklist Sebelum Order Dikonfirmasi

- Customer benar.
- Kontak customer bisa dihubungi.
- Deadline terisi.
- Semua item order lengkap.
- Jumlah dan satuan tidak tertukar.
- Harga jual sudah disetujui.
- Diskon benar jika ada.
- DP sudah dicatat jika ada.
- Catatan produksi/design jelas.
- Lampiran sudah masuk jika dibutuhkan.

### Kesalahan Umum

| Kesalahan | Dampak | Cara Menghindari |
|---|---|---|
| Salah pilih customer | Riwayat order dan piutang bisa tercampur. | Cek nama dan kontak sebelum simpan. |
| Deadline kosong | Order tidak bisa diprioritaskan. | Isi deadline sebelum konfirmasi. |
| Jumlah item salah | Harga, HPP, dan produksi ikut salah. | Cek jumlah dan satuan di ringkasan. |
| DP tidak dicatat | Sisa tagihan tidak akurat. | Catat pembayaran segera setelah uang diterima. |
| Konfirmasi terlalu cepat | Design/produksi menerima data belum lengkap. | Pakai checklist sebelum konfirmasi. |

### Output yang Benar

Order yang benar harus punya customer, item, deadline, total harga, status pembayaran, dan status workflow yang jelas. Setelah dikonfirmasi, order harus bisa dibaca oleh Timeline dan Finance tanpa perlu tanya ulang data dasar.

### Latihan Training

Buat order draft untuk customer simulasi dengan dua item berbeda. Tambahkan DP, cek sisa pembayaran, konfirmasi order, lalu pastikan order muncul di Timeline.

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

### Tujuan Bab

Membantu user menghitung HPP, modal keluar, jasa luar, margin, dan harga jual sebelum menyimpan produk atau membuat order.

### Dipakai Oleh

CS/Admin, Owner/Admin, dan user yang bertanggung jawab membuat estimasi harga.

### Kapan Dipakai

- Saat customer meminta harga produk custom.
- Saat produk baru belum punya template harga.
- Saat item memakai kombinasi bahan internal dan jasa vendor.
- Saat ingin menyimpan hasil kalkulasi menjadi produk.
- Saat ingin langsung membuat order dari estimasi.

### Istilah Penting

| Istilah | Arti Praktis |
|---|---|
| HPP Bahan | Biaya bahan internal yang dipakai untuk item. |
| HPP Jasa | Biaya jasa luar/vendor untuk item. |
| HPP Total | Total HPP bahan dan jasa. |
| Modal Keluar | Uang/biaya yang perlu keluar untuk menjalankan item. |
| Manual | Qty bahan diisi sendiri oleh user. |
| Auto | Qty bahan dihitung otomatis dari ukuran/konfigurasi jika formula tersedia. |
| Jasa Luar | Biaya vendor/outsource/beli jadi yang masuk ke HPP tetapi tidak mengurangi stok bahan internal. |
| Margin | Selisih target keuntungan di atas HPP. |
| Simpan Produk | Menyimpan kalkulasi menjadi template produk. |
| Buat Order | Membuat order draft dari hasil kalkulasi. |

### SOP Estimasi In-House

1. Buka modul Calculator.
2. Isi nama produk atau nama pekerjaan.
3. Isi satuan jual, ukuran, dimensi, dan jumlah pcs sesuai kebutuhan.
4. Tambahkan bahan pada Daftar Bahan.
5. Pilih bahan dari data material yang tersedia.
6. Pilih mode qty: Manual atau Auto.
7. Jika Manual, isi qty dan satuan pakai dengan teliti.
8. Jika Auto, pastikan ukuran/dimensi produk sudah benar agar formula tidak salah.
9. Cek HPP per baris pada Daftar Bahan.
10. Cek HPP Bahan, HPP Total, dan Modal Keluar.
11. Pilih atau isi margin.
12. Cek harga jual akhir sebelum menyimpan atau membuat order.

### SOP Estimasi Hybrid dengan Jasa Luar

1. Isi data produk dan jumlah pcs.
2. Tambahkan semua bahan internal yang dipakai LACOS.
3. Tambahkan Jasa Luar untuk biaya vendor/outsource.
4. Isi nama jasa luar dengan jelas, misalnya `Cutting Vendor`, `Print Vendor`, atau `Beli Jadi`.
5. Isi biaya jasa luar sesuai satuan yang dipakai.
6. Cek HPP Bahan, HPP Jasa, HPP Total, dan Modal Keluar.
7. Pastikan margin dihitung dari total biaya yang benar.
8. Simpan produk atau buat order jika estimasi sudah disetujui.

### SOP Estimasi Makelar / Beli Jadi

1. Isi nama item yang akan dijual.
2. Isi jumlah pcs.
3. Kosongkan Daftar Bahan jika tidak memakai bahan internal LACOS.
4. Tambahkan Jasa Luar sebagai biaya beli/vendor.
5. Isi harga beli atau biaya vendor.
6. Tambahkan margin.
7. Cek harga jual akhir.
8. Buat order atau simpan produk jika item akan dipakai lagi.

### SOP Simpan Produk

1. Pastikan nama produk jelas dan tidak ambigu.
2. Pastikan bahan, jasa luar, HPP, dan harga jual sudah benar.
3. Pilih aksi Simpan Produk.
4. Isi SKU/kode produk jika tersedia.
5. Pilih kategori produk.
6. Tentukan apakah produk perlu tampil di Shop atau Simulator jika fitur tersebut dipakai.
7. Simpan.
8. Buka modul Produk untuk mengecek hasil penyimpanan.

### SOP Buat Order dari Calculator

1. Pastikan kalkulasi sudah final.
2. Pilih aksi Buat Order.
3. Setelah order draft terbuka, lengkapi customer.
4. Isi deadline.
5. Cek item hasil Calculator di order.
6. Tambahkan pembayaran jika customer sudah membayar.
7. Konfirmasi order jika semua data sudah siap.

### Catatan Admin

Baris Jasa Luar tidak mengurangi stok bahan internal. Untuk production deploy, fitur item jasa luar perlu didukung schema dan Worker yang sesuai agar order, HPP, dan laporan konsisten.

### Checklist Calculator

- Nama produk sudah jelas.
- Dimensi sudah benar.
- Jumlah pcs sudah benar.
- Semua bahan sudah masuk.
- Jasa luar sudah masuk jika ada vendor/outsource.
- HPP total masuk akal.
- Harga jual lebih besar dari HPP.
- Jika membuat order, customer dan deadline dilengkapi setelah order terbuka.

### Kesalahan Umum

| Kesalahan | Dampak | Cara Menghindari |
|---|---|---|
| Salah input satuan | HPP bahan bisa terlalu kecil atau terlalu besar. | Cek satuan pakai pada setiap baris bahan. |
| Jumlah pcs lupa diubah | HPP total dan harga jual tidak sesuai order. | Isi jumlah pcs sebelum membaca hasil akhir. |
| Jasa luar dimasukkan sebagai bahan | Stok internal bisa ikut terpengaruh. | Masukkan vendor/outsource lewat Jasa Luar. |
| Hanya melihat harga jual, bukan HPP | Margin bisa terlihat aman padahal salah biaya. | Cek HPP Bahan, HPP Jasa, HPP Total, dan Modal Keluar. |
| Langsung buat order tanpa cek customer/deadline | Order masuk workflow dengan data kurang. | Lengkapi order draft sebelum konfirmasi. |

### Output yang Benar

Calculator yang benar harus menghasilkan HPP bahan, HPP jasa, HPP total, modal keluar, margin, dan harga jual yang bisa dijelaskan. Jika dibuat menjadi order, item harus terbawa ke order draft dengan nilai yang konsisten.

### Latihan Training

Buat tiga simulasi kalkulasi: satu produk in-house dengan bahan internal, satu produk hybrid dengan bahan dan jasa luar, dan satu item beli jadi yang hanya memakai jasa luar. Simpan salah satu sebagai produk dan buat satu order draft dari hasil Calculator.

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
