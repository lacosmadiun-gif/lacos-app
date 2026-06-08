# LACOS WebApp Guidebook Presentation Plan

Status: Step 1 revised and locked
Target: Menentukan penyajian/tampilan HTML interaktif dan PDF sebelum isi guidebook ditulis penuh
Last updated: 2026-06-09

Dokumen ini mengunci arah penyajian visual dan struktur output untuk guidebook WebApp LACOS. Referensi diambil dari contoh operations manual, SOP template, training manual, interactive training material, dan documentation style guide publik.

---

## 1. Keputusan Utama

Guidebook LACOS tidak akan dibuat seperti brosur marketing. Format konten yang dipilih tetap:

**Operations Manual + SOP Module + Training Workbook**

Artinya:
- Bagian awal menjelaskan sistem dan alur bisnis.
- Tiap modul punya SOP yang jelas, step-by-step, dan bisa dipakai kerja harian.
- Bagian akhir punya kurikulum training, latihan, checklist, dan evaluasi role.

Format ini paling cocok karena WebApp LACOS bukan hanya aplikasi input data. WebApp ini mengatur alur kerja bisnis dari estimasi, order, produksi, pengadaan, stok, pembayaran, sampai laporan.

Keputusan output:

**HTML interactive guidebook dulu, PDF guidebook sebagai export/resmi.**

Artinya:
- HTML menjadi media utama untuk menjelaskan modul, modal, field, dan latihan interaktif.
- PDF tetap dibuat untuk kebutuhan resmi, arsip, print, dan user yang butuh dokumen statis.
- Visual modul/modal dibuat sebagai mock UI HTML/CSS, bukan screenshot manual.
- PDF mengambil state visual penting dari HTML, misalnya state awal, modal terbuka, field terisi, dan output akhir.
- Screenshot aktual tetap boleh dipakai nanti, tetapi bukan fondasi utama.

---

## 2. Referensi Penyajian

### 2.1 Operations Manual

Referensi:
- Glitter AI — Operations Manual Template
  - URL: https://www.glitter.io/blog/process-documentation/operations-manual-template

Pelajaran yang dipakai:
- Operations manual adalah dokumen induk yang menjelaskan bagaimana bisnis berjalan sehari-hari.
- SOP adalah instruksi detail untuk tugas tertentu.
- Untuk LACOS, guidebook harus menjadi payung besar yang berisi beberapa SOP modul.

Yang cocok untuk LACOS:
- Bab "Alur Bisnis Utama" wajib ada sebelum bab fitur.
- Tiap modul ditulis sebagai bagian dari alur bisnis, bukan fitur berdiri sendiri.
- Role dan tanggung jawab harus muncul di awal.

Yang tidak dipakai:
- Format terlalu general seperti handbook perusahaan.
- Bagian emergency/procurement legal yang tidak relevan untuk webapp.

### 2.2 SOP Template

Referensi:
- WorkProcedures — SOP Templates
  - URL: https://www.workprocedures.com/sop-templates

Pelajaran yang dipakai:
- SOP yang baik memakai pola: purpose, scope, responsibilities, step-by-step instructions, notes, revision history.
- Untuk proses linear, numbered steps lebih mudah diikuti.
- Untuk proses yang bercabang, flowchart atau decision note lebih cocok.

Yang cocok untuk LACOS:
- Setiap bab modul memakai format:
  1. Tujuan modul
  2. Dipakai oleh role apa
  3. Kapan dipakai
  4. Langkah kerja
  5. Checklist
  6. Kesalahan umum
  7. Output yang benar

Yang tidak dipakai:
- Format audit/legal yang terlalu kaku.
- Nomor dokumen SOP terpisah per proses untuk versi pertama.

### 2.3 Training Manual

Referensi:
- TalentLMS — Creating an Employee Training Manual
  - URL: https://www.talentlms.com/wp-content/uploads/documents/TalentLMS-eBook-Creating-An-Employee-Training-Manual.pdf
- Flipsnack — Editable Employee Training Manual Template
  - URL: https://www.flipsnack.com/templates/interactive-employee-training-manual-template

Pelajaran yang dipakai:
- Training manual bukan dokumen statis; harus bisa bertambah saat proses dan fitur berubah.
- Training manual perlu table of contents, onboarding path, course/module list, dan learning outcomes.
- Visual dan navigasi penting agar manual tidak terasa seperti tumpukan halaman.

Yang cocok untuk LACOS:
- Guidebook final punya section "Training Curriculum".
- Tiap role punya learning path.
- Setiap modul training punya:
  - tujuan belajar,
  - materi,
  - latihan,
  - checklist kelulusan.

Yang tidak dipakai:
- Format flipbook interaktif sebagai requirement utama.
- Modal/tabs interaktif langsung di PDF sebagai requirement utama.
- Video/quiz interaktif di PDF v1.

### 2.4 Technical Writing Style

Referensi:
- Google Developer Documentation Style Guide — Procedures
  - URL: https://developers.google.com/style/procedures
- Google Developer Documentation Style Guide — UI elements
  - URL: https://developers.google.com/style/ui-elements
- Microsoft Style Guide — Procedures and instructions
  - URL: https://learn.microsoft.com/en-us/style-guide/procedures-instructions/
- SUSE Documentation Style Guide
  - URL: https://documentation.suse.com/style/current/pdf/style-guide_en.pdf

Pelajaran yang dipakai:
- Prosedur harus memakai numbered steps yang jelas.
- Tulis lokasi aksi sebelum aksi jika perlu, misalnya: "Di halaman Penjualan, klik ..."
- Gunakan istilah UI yang konsisten.
- Jangan mengandalkan kata arah seperti "di sebelah kanan" jika screenshot/layout bisa berubah.
- Screenshot, tabel, callout, glossary, dan cross-reference membantu dokumen besar tetap mudah dipakai.

Yang cocok untuk LACOS:
- Langkah kerja ditulis dengan pola:
  - "Di [modul/halaman], klik [tombol/field]."
  - "Isi [field] dengan [data]."
  - "Klik [aksi] untuk menyimpan."
- Nama tombol/field mengikuti UI LACOS.
- Gunakan callout:
  - Catatan
  - Perhatian
  - Tips
  - Output yang benar

Yang tidak dipakai:
- Dokumentasi developer yang terlalu formal untuk user operasional.
- Detail markup/DocBook/AsciiDoc.

---

## 3. Gaya Visual Output yang Dipilih

### 3.1 Karakter Visual

Karakter visual:
- Profesional.
- Operasional.
- Rapi dan mudah discan.
- Tidak terlalu ramai.
- Tetap membawa identitas LACOS.

Palet:
- Putih / off-white sebagai background halaman PDF.
- Hitam/abu gelap untuk teks utama.
- Merah LACOS sebagai aksen.
- Abu muda untuk tabel, callout, dan divider.
- Hijau hanya untuk status sukses/checklist.
- Oranye hanya untuk warning.

Tidak disarankan:
- Background gelap penuh seperti UI webapp.
- Terlalu banyak gradient.
- Layout majalah yang dekoratif.
- Banyak card besar tanpa fungsi.

### 3.2 Format HTML Interaktif

Rekomendasi:
- Layout desktop-first dengan sidebar daftar bab.
- Konten utama memakai lebar baca yang nyaman.
- Area demo modul/modal berada di dalam section terkait.
- Setiap demo punya kontrol sederhana: step, tab, tombol, atau accordion.
- Demo tidak perlu connect ke database; cukup memakai dummy state yang realistis.
- Field dan label mengikuti istilah UI LACOS.
- Versi mobile boleh menyederhanakan demo menjadi accordion/stepper.

Struktur HTML umum:

```text
Sidebar bab
────────────────────────────────
Header dokumen
Judul bab
Ringkasan singkat

Tujuan
Role terkait
Kapan dipakai

Demo interaktif / mock module
Langkah kerja
Checklist
Kesalahan umum
Output yang benar
Latihan
```

Komponen interaktif yang disarankan:
- Module preview.
- Modal demo.
- Field highlight.
- Stepper workflow.
- Accordion common mistakes.
- Toggle state sebelum/sesudah.
- Tooltip istilah.
- Checklist latihan yang bisa dicentang lokal.

### 3.3 Format PDF

Rekomendasi:
- A4 portrait.
- Margin luar cukup besar agar aman saat dicetak.
- Header kecil berisi nama dokumen dan bab.
- Footer berisi nomor halaman dan versi.

Struktur halaman umum:

```text
Header kecil
────────────────────────────────
Judul bab
Ringkasan singkat

Tujuan
Role terkait
Kapan dipakai

Langkah kerja
Checklist
Kesalahan umum
Output yang benar
────────────────────────────────
Footer kecil
```

PDF harus menjadi versi statis dari HTML:
- Demo interaktif dirender menjadi beberapa state visual.
- Tombol interaktif diganti label state, misalnya "State 1: Order Draft" dan "State 2: Modal Pembayaran".
- Link ke versi HTML interaktif boleh ditaruh di cover atau awal bab.

### 3.4 Hierarki Tipografi

Rekomendasi:
- H1 bab: besar, tebal, jelas.
- H2 section: medium-bold.
- H3 subsection: kecil-bold.
- Body: ukuran nyaman dibaca cetak.
- Label/callout: uppercase kecil atau bold pendek.

Contoh:

```text
Bab 5
Penjualan dan Order

Tujuan
Mengelola order dari draft sampai masuk workflow produksi.

Langkah Membuat Order
1. Di halaman Penjualan, klik Buat Order.
2. Isi nama pelanggan dan nomor telepon.
3. Pilih deadline.
```

### 3.5 Komponen Halaman

Komponen wajib:
- Chapter opener.
- Module overview box.
- Role badge.
- Step-by-step block.
- Checklist block.
- Common mistakes block.
- Expected output block.
- Interactive demo placeholder untuk HTML.
- Static visual state untuk PDF.
- Table.
- Callout note/warning/tip.

Komponen opsional:
- Flowchart.
- Mini glossary per bab.
- Training exercise.
- Competency checklist.

---

## 4. Template Bab Modul

Setiap modul utama memakai format ini:

```text
Bab X — Nama Modul

Tujuan Modul
1 paragraf singkat.

Dipakai Oleh
- Role A
- Role B

Kapan Dipakai
- Situasi 1
- Situasi 2

Istilah Penting
| Istilah | Arti |

Workflow Utama
1. Langkah pertama.
2. Langkah kedua.
3. Langkah ketiga.

Checklist Sebelum Selesai
- [ ] Data wajib sudah lengkap.
- [ ] Status sudah benar.
- [ ] Output sudah dicek.

Kesalahan Umum
| Kesalahan | Dampak | Cara Menghindari |

Output yang Benar
Deskripsi hasil akhir yang harus terlihat di sistem.

Latihan Training
Skenario latihan untuk user baru.
```

---

## 5. Template SOP Ringkas

Dipakai untuk proses kecil di dalam bab.

```text
SOP: Nama Proses

Tujuan:
Apa hasil proses ini.

Prasyarat:
Apa yang harus tersedia sebelum mulai.

Langkah:
1. ...
2. ...
3. ...

Validasi:
- Cek A.
- Cek B.

Jika Gagal:
- Penyebab umum.
- Langkah koreksi.
```

Contoh SOP yang perlu dibuat:
- Membuat order baru.
- Membuat estimasi di Calculator.
- Membuat order dari Calculator.
- Mencatat DP.
- Mengubah status design.
- Mengubah status produksi.
- Membayar hutang.
- Membuat outflow.
- Upload media.
- Save template dokumen.

---

## 6. Template Training Module

```text
Training Module: Nama Modul

Target Role:
CS / Design / Production / Finance / Owner

Durasi:
30-60 menit.

Tujuan Belajar:
- Peserta mampu ...
- Peserta memahami ...

Materi:
1. Konsep utama.
2. Demo.
3. Latihan.

Latihan:
Skenario kerja nyata.

Checklist Kelulusan:
- [ ] Bisa melakukan A.
- [ ] Bisa menjelaskan B.
- [ ] Bisa memperbaiki kesalahan C.
```

---

## 7. Rekomendasi Urutan Final

Urutan final HTML dan PDF yang dikunci:

1. Cover
2. Version history
3. Cara membaca dokumen
4. Daftar isi
5. Gambaran sistem
6. Role dan hak akses
7. Alur bisnis utama
8. Quick start per role
9. Dashboard
10. Penjualan dan Order
11. Timeline Produksi
12. Calculator
13. Produk
14. Bahan Baku dan Stok
15. Pengadaan dan Hutang
16. Keuangan
17. Pelanggan
18. Media, Portfolio, Blog
19. Template Dokumen / PDF Designer
20. SOP harian per role
21. Training curriculum
22. Troubleshooting
23. Glossary
24. Appendix maintenance dan deploy

Alasan:
- User dikenalkan konteks dulu.
- Setelah konteks, user belajar alur bisnis.
- Setelah alur bisnis, baru masuk modul.
- Training dan troubleshooting ditempatkan setelah user memahami modul.
- Appendix teknis dipisah agar tidak mengganggu user non-teknis.

---

## 8. Format Callout

### Catatan

Untuk informasi tambahan yang membantu, tetapi bukan risiko.

```text
Catatan
Order `done` berarti pekerjaan operasional selesai, bukan berarti pembayaran sudah lunas.
```

### Perhatian

Untuk risiko operasional atau data.

```text
Perhatian
Jangan menghapus order yang sudah masuk produksi. Sistem bisa menolak jika stok sudah dipotong.
```

### Tips

Untuk cara kerja yang lebih efisien.

```text
Tips
Gunakan Calculator untuk produk hybrid agar jasa luar dan HPP bahan tercatat sejak awal.
```

### Output yang Benar

Untuk validasi setelah prosedur selesai.

```text
Output yang Benar
Order tampil di tab Aktif dan memiliki customer, deadline, minimal satu item, dan status draft.
```

---

## 9. Gaya Screenshot

Screenshot bukan fondasi utama v1. Visual utama sebaiknya berupa mock UI HTML/CSS yang bisa interaktif di HTML dan dirender statis ke PDF.

Screenshot dipakai untuk:
- Halaman utama tiap modul.
- Modal penting.
- Workflow yang rawan salah.
- Visual Designer.

Aturan screenshot:
- Ambil dari UI yang sudah production-ready.
- Crop fokus ke area yang dijelaskan.
- Jangan tampilkan data sensitif customer asli.
- Gunakan highlight kotak/angka jika perlu.
- Maksimal 1-3 screenshot per bab besar di v1.

Tidak perlu screenshot untuk setiap tombol kecil. Terlalu banyak screenshot akan membuat PDF berat dan cepat basi.

## 10. Gaya Demo Interaktif

Demo interaktif dipakai untuk:
- Menjelaskan struktur modul.
- Menjelaskan modal penting.
- Melatih user membaca field.
- Memperlihatkan perubahan state setelah aksi.

Aturan demo:
- Dummy data harus realistis, tetapi tidak memakai data customer asli.
- Demo tidak perlu menyimpan data.
- Demo harus jelas menyatakan output yang benar.
- Jangan membuat demo terlalu bebas seperti aplikasi penuh; fokus ke learning path.
- Komponen demo mengikuti visual WebApp LACOS secukupnya: field, select, modal, table, card, badge, dan button.

Contoh demo prioritas:
- Penjualan: order draft, modal pembayaran, konfirmasi order.
- Timeline: pindah status design/produksi/finalisasi.
- Calculator: tambah bahan, tambah jasa luar, hitung HPP, buat order.
- Produk: simpan produk dari Calculator dan lihat produk tersimpan.
- Bahan/Stok: lihat material, satuan, harga beli, stok minimum.

---

## 11. Keputusan Final Step 1

Keputusan yang dikunci:

- Format akhir adalah **SOP + User Manual + Training Curriculum**.
- Output utama adalah **HTML interactive guidebook**.
- Output resmi/print adalah **PDF A4 portrait** hasil export dari HTML.
- Gaya visual putih/off-white dengan aksen merah LACOS.
- Struktur bab tetap mengikuti alur bisnis, bukan hanya daftar fitur.
- Setiap modul memakai template bab yang sama.
- Setiap proses penting memakai SOP ringkas.
- Training per role memakai learning objectives, latihan, dan checklist kelulusan.
- Visual modul/modal dibuat sebagai mock UI HTML/CSS, bukan screenshot manual.
- PDF memakai static state dari demo interaktif.
- Appendix teknis dipisah dari manual user.

Next step setelah ini:

1. Buat skeleton HTML guidebook berdasarkan draft konten.
2. Buat design token sederhana: warna, type, spacing, card, table, callout, button, modal.
3. Buat demo interaktif pertama untuk Penjualan dan Calculator.
4. Lanjut isi bab inti: Timeline, Produk, Bahan/Stok, Keuangan.
5. Setelah HTML stabil, render static PDF preview.
