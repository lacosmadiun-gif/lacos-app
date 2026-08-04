# GBP Posts Queue — LACOS Advertising

> Antrian caption Google Business Profile Posts, rotasi mingguan per produk.
> Voice & aturan penulisan ikut `landing/CONTENT_PROMPT.md`. Draft awal oleh Fable, 2026-08-04.
> Format tiap entri didesain rata (`product`, `cta_button`, `photo_hint`, `caption`) supaya gampang di-parse script/cron — jangan ubah urutan field.

---

## post: 1
product: Neon Box
cta_button: Kirim pesan
photo_hint: Neon box menyala malam hari, difoto dari sisi jalan agar terlihat rata cahayanya.
caption: |
  Neon box dari LACOS Madiun kami rakit dengan LED module yang disusun mengikuti hitungan jarak ke muka akrilik — supaya cahayanya rata, tidak blentong terang di satu titik dan redup di titik lain. Anda bisa pilih sistem frontlight atau backlight, menyesuaikan posisi toko dan arah pandang dari jalan. Kirimkan ukuran dan desain logo Anda, tim kami buatkan estimasi neon box lengkap dengan simulasi ukurannya.

---

## post: 2
product: Akrilik Custom (Papan Nama / Plakat)
cta_button: Kirim pesan
photo_hint: Close-up papan nama akrilik dengan lis, diambil miring agar ketebalan dan finishing-nya kelihatan.
caption: |
  Papan nama akrilik custom di LACOS Madiun tersedia dalam pilihan akrilik bening, susu, sampai santan — masing-masing memberi kesan berbeda saat kena cahaya ruangan. Finishing bisa sticker, cat, atau gravir, ditambah lis di tepian kalau Anda ingin tampilan lebih rapi dan berbingkai. Kirimkan teks dan logo yang ingin dipasang, kami bantu buatkan pratinjau desain akriliknya dulu sebelum Anda putuskan.

---

## post: 3
product: Huruf Timbul
cta_button: Pesan
photo_hint: Detail samping huruf timbul terpasang di fasad, memperlihatkan bibiran dan titik baut.
caption: |
  Huruf timbul produksi LACOS Madiun dipasang dengan dibaut atau disekrup ke dinding — bukan cuma dilem seperti kebanyakan — jadi tidak gampang lepas saat kena panas-hujan bertahun-tahun. Bibiran tiap huruf kami kerjakan rapi dan konsisten ketebalannya, karena bagian sisi inilah yang paling kelihatan saat dilihat dari samping. Bawa desain logo usaha Anda, kami hitungkan ukuran huruf yang proporsional untuk fasad toko Anda.

---

## post: 4
product: Papan Nama / Papan Informasi (APD, Denah, Petunjuk Arah)
cta_button: Telepon
photo_hint: Deretan papan nama ruangan seragam terpasang di koridor klinik/kantor (tanpa logo brand terlihat).
caption: |
  LACOS Madiun rutin mengerjakan papan nama ruangan, papan APD, dan papan denah untuk klinik cabang nasional maupun instansi pemerintah — biasanya satu paket banyak titik sekaligus supaya ukuran, font, dan warnanya seragam di seluruh gedung. Layanan pemasangan menjangkau Madiun, Ponorogo, Ngawi, Magetan, sampai Pacitan. Kirimkan daftar ruangan atau titik papan yang Anda butuhkan, kami susunkan rekapan ukuran dan materialnya.

---

## post: 5
product: Stiker Cutting / Vinyl
cta_button: Kirim pesan
photo_hint: Proses aplikasi stiker cutting di kaca toko (tangan sedang merakel), hasil setengah jadi terlihat.
caption: |
  Butuh stiker cutting untuk kaca toko, kendaraan, atau label usaha di Madiun? Kami pakai vinyl sesuai peruntukannya — outdoor untuk yang kena matahari langsung, indoor untuk kaca dan dinding dalam — supaya tidak cepat pudar atau mengelupas. LACOS juga melayani nunut cutting: Anda bawa bahan sendiri, kami yang potong sesuai file desain Anda. Kirimkan file desain atau foto bidang yang mau ditempel, kami cek dulu jenis vinyl yang cocok.

---

## Catatan pemakaian cron

- Urutan post 1→5 lalu ulang dari 1 lagi (loop mingguan). Kalau stok foto real belum ada untuk suatu produk minggu itu, skip ke produk berikutnya yang fotonya sudah siap — jangan post tanpa foto asli/relevan.
- `cta_button` harus salah satu dari opsi resmi GBP: `Pesan`, `Pelajari lebih lanjut`, `Telepon`, `Kirim pesan`.
- Field `caption` dibiarkan apa adanya (termasuk em dash `—`) — jangan di-strip saat parsing, itu bagian dari voice LACOS.
- Kalau butuh caption baru di luar 5 ini, generate lewat `landing/CONTENT_PROMPT.md` sebagai basis voice, bukan nulis generik dari nol.
