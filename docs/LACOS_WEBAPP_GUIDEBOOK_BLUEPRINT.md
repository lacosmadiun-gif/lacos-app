# LACOS WebApp Guidebook Blueprint

Status: Fondasi pertama
Target output akhir: HTML interactive guidebook + PDF guidebook + curriculum training
Last updated: 2026-06-09

Dokumen ini adalah blueprint sebelum menulis guidebook final. Tujuannya supaya materi WebApp LACOS tidak sekadar menjadi rangkuman fitur, tetapi menjadi buku panduan yang bisa dipakai untuk training, SOP harian, dan pegangan operasional.

Referensi penyajian/tampilan dikunci di `docs/LACOS_WEBAPP_GUIDEBOOK_PRESENTATION_PLAN.md`.

---

## 1. Tujuan Dokumen Final

Guidebook final harus menjawab tiga kebutuhan:

1. User baru bisa belajar memakai webapp tanpa perlu didampingi terus-menerus.
2. Tim operasional punya SOP yang sama untuk menjalankan order, produksi, pengadaan, stok, pembayaran, dan laporan.
3. Owner/admin punya acuan untuk memahami alur sistem, risiko operasional, dan batasan fitur.

Dokumen final bukan dokumentasi developer utama. Appendix teknis boleh ada, tetapi fokus utamanya adalah user dan operasional bisnis.

---

## 2. Bentuk Akhir yang Disarankan

Judul kerja:

**LACOS WebApp Guidebook: SOP, User Manual, dan Training Curriculum**

Format akhir dibuat dengan pendekatan **HTML-first**:

- HTML interactive guidebook menjadi source utama untuk penyajian visual dan latihan.
- PDF guidebook dibuat dari versi HTML yang dirender menjadi halaman statis.
- Markdown tetap dipakai sebagai draft konten agar penulisan SOP mudah direvisi.
- Versi awal tidak perlu banyak screenshot.
- Visual modul/modal dibuat sebagai mock UI HTML/CSS yang menyerupai WebApp LACOS.
- PDF menampilkan state penting dari mock UI, misalnya sebelum klik, modal terbuka, field terisi, dan hasil akhir.

Rekomendasi format:
- **HTML desktop-first responsive** untuk guide interaktif.
- **Portrait A4** untuk PDF manual dan training.
- Cover + daftar isi + section numbering untuk PDF.
- Sidebar/top navigation untuk HTML.
- Header: nama dokumen + bab.
- Footer PDF berisi nomor halaman + versi dokumen.
- Tabel dan checklist dibuat ringkas agar tetap terbaca saat dicetak.

Alasan HTML-first:
- Bisa menampilkan modul/modal interaktif tanpa bergantung pada screenshot.
- Bisa menjadi latihan onboarding yang lebih hidup untuk user.
- PDF tetap bisa dibuat sebagai dokumen resmi/printable.
- Konten SOP bisa dirawat satu kali, lalu dipakai untuk HTML dan PDF.

---

## 3. Target Pembaca

### 3.1 Owner / Admin

Perlu memahami:
- Kondisi bisnis dari Dashboard.
- Order aktif dan backlog produksi.
- Piutang, hutang, kas, dan laporan.
- Produk, HPP, margin, dan stok bahan.
- Cara mengaudit data jika ada selisih.

Tidak perlu memahami:
- Detail kode Worker/frontend.
- SQL migration, kecuali di appendix maintenance.

### 3.2 Customer Service / Admin Penjualan

Perlu memahami:
- Membuat order baru.
- Mengisi pelanggan, telepon, deadline, item, diskon, dan catatan.
- Menggunakan Calculator untuk estimasi dan membuat order.
- Mengelola pembayaran DP/pelunasan.
- Menggerakkan status order sesuai role.
- Menggunakan checklist dan lampiran.

### 3.3 Tim Design

Perlu memahami:
- Membaca order dari Timeline.
- Mengubah status design.
- Upload lampiran.
- Menandai review, revisi, dan approved.
- Membaca checklist order.

### 3.4 Tim Produksi

Perlu memahami:
- Membaca Timeline produksi.
- Mengubah status produksi.
- Memahami finalisasi/pickup/pemasangan.
- Checklist order.
- Dampak status terhadap stok/HPP.

### 3.5 Finance

Perlu memahami:
- Mencatat dan memeriksa pembayaran order.
- Mengelola akun/kas.
- Membaca transaksi, Laba Rugi, Arus Kas, Neraca, dan P&L per order.
- Mengelola hutang dagang.
- Memahami kategori outflow yang tidak masuk beban.

### 3.6 Admin Konten

Perlu memahami:
- Media Library.
- Portfolio.
- Blog/artikel.
- Template dokumen/PDF Designer.

---

## 4. Prinsip Penulisan

Guidebook harus ditulis dengan prinsip ini:

- Bahasa sederhana, operasional, dan langsung ke tugas.
- Setiap bab punya tujuan, kapan dipakai, langkah kerja, hasil yang diharapkan, dan kesalahan umum.
- Istilah internal harus konsisten: Order, Timeline, Finalisasi, HPP, Modal Keluar, Jasa Luar, Hutang, Piutang.
- Jangan menjelaskan fitur sebagai promosi. Jelaskan sebagai cara kerja.
- Jangan terlalu teknis di bab user. Detail teknis masuk appendix.
- Tiap workflow penting harus punya checklist.
- Tiap role harus punya learning path.

---

## 5. Struktur Guidebook Final

### Cover

Isi:
- Judul dokumen.
- Subjudul: SOP, User Manual, dan Training Curriculum.
- Versi dokumen.
- Tanggal update.
- Logo/brand LACOS jika tersedia.

### Daftar Isi

Wajib ada untuk PDF final.

### Bab 1 — Gambaran Sistem

Tujuan:
- Menjelaskan WebApp LACOS sebagai pusat operasional bisnis.

Isi:
- Apa itu WebApp LACOS.
- Hubungan antara order, produksi, stok, pengadaan, dan keuangan.
- Modul utama:
  - Dashboard
  - Penjualan
  - Timeline
  - Calculator
  - Produk
  - Bahan Baku
  - Pengadaan
  - Keuangan
  - Pelanggan
  - Media / Portfolio / Blog
  - Template Dokumen

Visual yang disarankan:
- Diagram alur besar dari order sampai laporan.
- Mini interactive module map di HTML.

### Bab 2 — Role dan Hak Akses

Tujuan:
- Menjelaskan siapa melakukan apa.

Isi:
- Role: Admin, CS, Design, Production, Finance, Owner/Admin.
- Modul yang relevan per role.
- Tanggung jawab utama.
- Batasan akses.

Output:
- Tabel role vs modul.
- Tabel role vs aksi penting.

### Bab 3 — Alur Bisnis Utama

Tujuan:
- Menjelaskan alur kerja bisnis dari awal sampai selesai.

Workflow utama:
1. Customer masuk / request harga.
2. Estimasi dibuat di Calculator.
3. Order dibuat di Penjualan.
4. DP/pembayaran dicatat.
5. Order masuk Timeline.
6. Design dikerjakan.
7. Produksi berjalan.
8. Finalisasi, pickup, atau pemasangan.
9. Order selesai.
10. Finance membaca piutang/laba/HPP.

Visual yang disarankan:
- Flowchart order.
- Status timeline order.
- Simulasi order bergerak dari draft sampai `done` di HTML.

### Bab 4 — Dashboard

Tujuan:
- Membaca kondisi bisnis secara cepat.

Isi:
- KPI utama.
- Order aktif.
- Piutang/hutang.
- Pipeline.
- Cara membaca indikator.
- Kapan perlu follow-up.

Checklist:
- Cek order aktif.
- Cek piutang.
- Cek deadline mendekat.
- Cek masalah stok/hutang jika tersedia.

### Bab 5 — Penjualan dan Order

Tujuan:
- Mengelola order dari draft sampai siap masuk workflow.

Isi:
- Membuat order baru.
- Mengisi data pelanggan.
- Mengisi deadline.
- Menambah item produk/material/custom.
- Mengatur diskon.
- Menambah catatan dan lampiran.
- Mengelola pembayaran DP/pelunasan.
- Mengonfirmasi order.
- Membatalkan/hapus order jika masih aman.

Kesalahan umum:
- Order dikonfirmasi tanpa pelanggan.
- Item belum lengkap.
- Pembayaran dicatat ke akun yang salah.
- Deadline kosong.

### Bab 6 — Timeline Produksi

Tujuan:
- Mengontrol pekerjaan design dan produksi.

Isi:
- Kanban timeline.
- Kalender/Gantt timeline.
- Status order.
- Finalisasi.
- Pickup.
- Pemasangan.
- Checklist inline.
- Lampiran dan Trello sync jika dipakai.

Status penting:
- draft
- confirmed
- design_in_progress
- design_review
- revision_requested
- design_approved
- ready_for_production
- in_production
- production_done
- handover_pending
- picked_up
- installation_scheduled
- installation_done
- done

Catatan:
- `done` berarti operational close, bukan otomatis lunas.

### Bab 7 — Calculator

Tujuan:
- Membuat estimasi HPP dan harga jual.

Isi:
- Nama produk.
- Satuan dan dimensi.
- Jumlah pcs.
- Daftar Bahan.
- Mode qty Manual vs Auto.
- HPP Bahan.
- Jasa Luar.
- HPP Jasa.
- HPP Total.
- Modal Keluar.
- Margin #1, #2, #3.
- Simpan Produk.
- Buat Order dari Calculator.

Skenario:
- Produk in-house.
- Produk hybrid dengan jasa luar.
- Produk makelar/beli jadi vendor.

Visual interaktif yang disarankan:
- Mock Calculator dengan field nama produk, jumlah, Daftar Bahan, Jasa Luar, HPP, margin, dan harga jual.
- Tombol simulasi untuk menampilkan state: bahan ditambahkan, jasa luar ditambahkan, margin dipilih, order draft dibuat.

Kesalahan umum:
- Salah satuan bahan.
- Lupa isi dimensi untuk mode Auto.
- Mengira Modal Keluar sama dengan HPP.
- Membuat order jasa luar sebelum migration/Worker production siap.

### Bab 8 — Produk

Tujuan:
- Mengelola daftar produk dan template produk.

Isi:
- Grid/list produk.
- SKU/kode produk.
- Kategori.
- HPP dan harga jual.
- Margin.
- Duplicate produk.
- Edit bahan di Calculator.
- Edit info/foto.
- Status Shop dan Simulator.
- Export Excel.

### Bab 9 — Bahan Baku dan Stok

Tujuan:
- Mengelola material dan biaya bahan.

Isi:
- Daftar material.
- Kode material.
- Jenis material.
- Satuan beli dan konversi.
- Harga beli.
- Stok minimum.
- Stok opname.
- Riwayat harga.
- Kerugian material.

Kesalahan umum:
- Salah input satuan konversi.
- Harga beli tidak update.
- Material jasa dianggap stok fisik.

### Bab 10 — Pengadaan dan Hutang

Tujuan:
- Mengelola purchase order dan hutang supplier.

Isi:
- Membuat PO.
- PO cash vs credit.
- Confirm PO.
- Goods receipt.
- Partial/closed.
- Hutang aktif.
- Pembayaran hutang.
- Progress pembayaran.
- Export view PO/Hutang.

Catatan:
- Pembelian bahan baku adalah asset purchase, bukan beban langsung di Laba Rugi.
- Bayar hutang adalah liability payment, bukan beban.

### Bab 11 — Keuangan

Tujuan:
- Mencatat transaksi dan membaca laporan.

Isi:
- KPI Keuangan.
- Tab Transaksi.
- Tab Akun.
- Transfer akun.
- Tab Laporan.
- Laba Rugi.
- Rekap.
- P&L per order.
- Arus Kas.
- Neraca.
- Kategori outflow.

Catatan akuntansi penting:
- `hpp_penjualan` masuk beban HPP.
- `pembelian_bahan_baku` tidak masuk beban.
- `bayar_hutang` tidak masuk beban.
- Outflow tanpa kategori masuk beban lain.

### Bab 12 — Pelanggan

Tujuan:
- Mengelola database pelanggan.

Isi:
- Tambah pelanggan.
- Edit data.
- Nomor telepon.
- Alamat.
- Riwayat order jika tersedia.

Future:
- NPWP/PKP akan masuk scope Tax Antisipasi.

### Bab 13 — Media, Portfolio, dan Blog

Tujuan:
- Mengelola aset publik dan konten landing.

Isi:
- Upload media.
- Media Library.
- Portfolio.
- Blog/artikel.
- Foto cover.
- Draft artikel.
- Publish/unpublish.

Kesalahan umum:
- Upload file terlalu besar.
- Foto produk tidak diberi nama jelas.
- Artikel publish sebelum SEO/title dicek.

### Bab 14 — Template Dokumen / PDF Designer

Tujuan:
- Membuat dan mengatur template PDF.

Isi:
- Template list.
- Visual Designer.
- Library panel.
- Canvas.
- Properties panel.
- Elemen, Band, Page.
- Variable/data tree.
- Preview PDF.
- Save design JSON.

Catatan:
- Template aktif bisa mempengaruhi dokumen yang dipakai user/landing.
- Jangan menghapus template lama sebelum template baru dites.

### Bab 15 — SOP Harian per Role

Tujuan:
- Memberi checklist operasional harian.

Isi:
- Checklist CS/Admin.
- Checklist Design.
- Checklist Production.
- Checklist Finance.
- Checklist Owner/Admin.

Contoh CS/Admin:
- Buka Dashboard.
- Cek order aktif.
- Cek pesan/customer baru.
- Buat/lanjutkan order.
- Pastikan deadline dan item lengkap.
- Catat pembayaran.
- Update status sesuai proses.

### Bab 16 — Training Curriculum

Tujuan:
- Menjadi materi onboarding bertahap.

Struktur:
- Hari 1: Gambaran sistem dan login.
- Hari 2: Penjualan dan order.
- Hari 3: Timeline dan produksi.
- Hari 4: Calculator, produk, dan bahan.
- Hari 5: Pengadaan dan keuangan.
- Hari 6: Media, portfolio, blog, template.
- Hari 7: Simulasi end-to-end dan evaluasi.

Output:
- Learning objectives.
- Latihan.
- Checklist kelulusan.

### Bab 17 — Troubleshooting

Tujuan:
- Membantu user menyelesaikan masalah umum.

Isi:
- Tidak bisa login.
- Session expired.
- Data tidak muncul.
- Order tidak bisa dikonfirmasi.
- Stok tidak bisa dipotong.
- Pembayaran salah akun.
- PDF tidak sesuai template.
- Upload gagal.

### Bab 18 — Glossary

Istilah yang perlu dijelaskan:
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
- Shop
- Simulator

### Appendix A — Maintenance dan Deploy

Tujuan:
- Pegangan admin/developer, bukan user harian.

Isi:
- Production URL.
- Worker URL.
- Supabase project.
- Pages auto deploy.
- Worker manual deploy.
- Urutan migration, Worker, frontend.
- Local dev overview.
- Catatan migration Calculator `jasa_vendor`.

---

## 6. Learning Path per Role

### 6.1 CS/Admin Penjualan

Urutan belajar:
1. Login dan navigasi sidebar.
2. Dashboard.
3. Pelanggan.
4. Calculator dasar.
5. Membuat order.
6. Menambah item dan pembayaran.
7. Mengonfirmasi order.
8. Membaca Timeline.
9. Finalisasi order.

Latihan wajib:
- Buat estimasi di Calculator.
- Simpan produk.
- Buat order dari Calculator.
- Tambah pelanggan baru.
- Catat DP.
- Konfirmasi order.

### 6.2 Design

Urutan belajar:
1. Timeline.
2. Order detail snapshot.
3. Checklist.
4. Lampiran.
5. Status design.
6. Revisi dan approve.

Latihan wajib:
- Ambil order confirmed.
- Ubah status ke design in progress.
- Upload attachment.
- Kirim ke review.

### 6.3 Production

Urutan belajar:
1. Timeline produksi.
2. Ready for production.
3. In production.
4. Production done.
5. Finalisasi pickup/pemasangan.
6. Checklist produksi.

Latihan wajib:
- Ubah order design approved ke ready/in production.
- Tandai production done.
- Jalankan finalisasi.

### 6.4 Finance

Urutan belajar:
1. Dashboard finance.
2. Pembayaran order.
3. Keuangan transaksi.
4. Akun dan transfer.
5. Pengadaan dan hutang.
6. Laporan.

Latihan wajib:
- Catat DP.
- Catat pelunasan.
- Buat outflow manual.
- Bayar hutang.
- Baca Laba Rugi dan Arus Kas.

### 6.5 Owner/Admin

Urutan belajar:
1. Dashboard dan KPI.
2. Penjualan aktif.
3. Timeline semua role.
4. P&L per order.
5. Produk/HPP/margin.
6. Hutang dan piutang.
7. Template dokumen.

Latihan wajib:
- Audit satu order dari dibuat sampai selesai.
- Cek margin produk.
- Cek laporan bulan berjalan.

---

## 7. Rencana Pengerjaan Dokumen

### Phase 1 — Blueprint

Output:
- File blueprint ini.
- Struktur bab final.
- Learning path per role.
- Standar penulisan.

Status: dimulai.

### Phase 2 — Draft Markdown Guidebook

Output:
- `docs/LACOS_WEBAPP_GUIDEBOOK_DRAFT.md`
- Isi per bab versi teks dulu.
- Belum perlu screenshot lengkap.

Kriteria selesai:
- Semua bab punya tujuan, langkah kerja, checklist, dan kesalahan umum.

### Phase 3 — Screenshot dan Visual

Output:
- Folder asset screenshot.
- Screenshot halaman penting.
- Diagram alur.

Kriteria selesai:
- Minimal 1 visual untuk tiap modul besar.

### Phase 4 — PDF Layout

Output:
- PDF preview.
- Cover, daftar isi, header/footer.
- Layout tabel/checklist rapi.

Kriteria selesai:
- PDF terbaca di desktop dan saat dicetak.
- Tidak ada tabel terpotong buruk.

### Phase 5 — Review User

Output:
- Revisi berdasarkan feedback owner/user.
- Final PDF v1.

Kriteria selesai:
- User non-teknis bisa mengikuti minimal workflow order end-to-end.

---

## 8. Checklist Kualitas Guidebook

Sebelum PDF final dianggap layak:

- Setiap modul punya penjelasan "kapan dipakai".
- Setiap workflow utama punya langkah bernomor.
- Setiap role punya checklist training.
- Ada glossary.
- Ada troubleshooting.
- Ada catatan deploy/maintenance terpisah dari user guide.
- Istilah status order konsisten dengan UI.
- Tidak ada instruksi yang meminta user melakukan hal teknis yang bukan tugasnya.
- Screenshot sesuai UI production/current release.
- Semua command teknis hanya ada di appendix.

---

## 9. Catatan Penting untuk Versi Pertama

Versi pertama guidebook sebaiknya fokus ke operasional inti:

1. Penjualan/order.
2. Timeline produksi.
3. Calculator/produk/bahan.
4. Pengadaan/hutang.
5. Keuangan.

Modul media/blog/template bisa tetap ada, tetapi boleh lebih ringkas di v1 jika waktu terbatas.

Untuk training user internal, jangan mulai dari fitur. Mulai dari skenario kerja:

**"Customer datang minta harga, LACOS membuat estimasi, order dibuat, produksi berjalan, order selesai, finance membaca hasilnya."**

Itu menjadi benang merah seluruh guidebook.
