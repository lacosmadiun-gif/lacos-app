# Backup database ERP

Supabase paket **Free tidak punya backup otomatis** (backup harian hanya paket Pro ke atas).
Backup ini mengisi kekosongan itu: setiap hari database produksi disalin utuh, diuji bisa
dipulihkan, dienkripsi, lalu disimpan di Google Drive.

| | |
|---|---|
| **Isi** | Seluruh database: order, jurnal & laporan keuangan, stok, HR & payroll, CRM, pengaturan, **akun login** (beserta kata sandinya), riwayat migrasi |
| **Tidak termasuk** | Foto & lampiran (disimpan di Cloudflare R2, terpisah dari database) |
| **Kapan** | Setiap hari pukul 01.43 WIB — GitHub Actions, workflow **Backup** (`.github/workflows/backup.yml`). Cadangan 04.43 WIB: hanya membuat backup kalau hari itu belum ada |
| **Di mana** | Google Drive, folder **Backup ERP Lacos**: `harian/` = 30 hari terakhir, `bulanan/` = satu backup per bulan, disimpan 12 bulan |
| **Bentuk** | Satu berkas `lacos-erp-YYYY-MM-DD-HHMM.7z`, dienkripsi kata sandi (AES-256) |
| **Diuji** | Setiap backup langsung dipulihkan ke database kosong di GitHub, lalu jumlah baris setiap tabel dicocokkan dan buku besar dicek seimbang |
| **Kalau gagal** | GitHub mengirim email (run merah). Kalau yang gagal uji pulihnya, berkas tetap diunggah dengan akhiran `-gagal-uji` |

Data yang dicatat sesudah backup terakhir (paling lama ±24 jam) tidak ada di backup.

---

## Setup — sekali saja

### 1. Izin Google Drive (rclone)

1. Di laptop Windows, buka PowerShell (tidak perlu Administrator), lalu tempel ketiga baris
   ini sekaligus — pasang rclone, perbarui PATH sesi ini (tanpa itu: *"rclone is not
   recognized"* sampai PowerShell dibuka ulang), lalu minta izin Drive:
   ```powershell
   winget install --id Rclone.Rclone -e
   $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
   rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"
   ```
   Tanpa winget ("winget is not recognized" / "No package found"): unduh zip *Windows –
   Intel/AMD 64 Bit* dari https://rclone.org/downloads/, ekstrak, `cd` ke foldernya, lalu
   `.\rclone.exe authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"`.
2. Browser terbuka. Login dengan **akun Google tempat backup akan disimpan**, lalu izinkan.
   Kalau muncul layar "Google hasn't verified this app", pilih *Advanced* → *Go to rclone*.
   Teks aneh di akhir perintah itu berarti `{"scope":"drive.file"}`: rclone hanya bisa
   melihat dan mengubah berkas yang ia buat sendiri, bukan isi Drive Anda yang lain.
3. PowerShell menampilkan `Paste the following into your remote machine --->`, satu baris
   panjang, lalu `<---End paste`. Salin baris panjang itu — di rclone versi baru isinya huruf
   acak (kode base64), di versi lama diawali `{"access_token":`. Keduanya diterima; ikut
   menyalin teks `--->`/`<---End paste` atau baris yang terpatah juga tidak apa-apa.

### 2. Alamat koneksi database

1. Supabase → project **Lacos Webapp** → tombol **Connect** → bagian **Session pooler** →
   salin URI-nya (`postgresql://postgres.bliujbwzqyhiedqmcdnl:[YOUR-PASSWORD]@…pooler.supabase.com:5432/postgres`).
2. Ganti `[YOUR-PASSWORD]` dengan password database. Kalau lupa: **Project Settings →
   Database → Reset database password**. Pilih password huruf dan angka saja (tanpa `@ : / ? #
   %`) supaya URI-nya tidak rusak. Aman di-reset: aplikasi tidak memakai password ini (Worker
   memakai kunci API).

### 3. Kata sandi backup

Buat kata sandi panjang, misalnya 4–5 kata acak. Simpan di luar laptop ini (password manager
atau kertas di tempat aman). **Tanpa kata sandi ini backup tidak bisa dibuka oleh siapa pun.**

### 4. Simpan di GitHub

GitHub → repo **lacos-app** → **Settings → Secrets and variables → Actions → New repository
secret**, tiga kali:

| Name | Secret |
|---|---|
| `SUPABASE_DB_URL` | URI dari langkah 2 (sudah berisi password) |
| `BACKUP_PASSWORD` | kata sandi dari langkah 3 |
| `RCLONE_DRIVE_TOKEN` | baris panjang dari langkah 1 |

### 5. Jalankan pertama kali

GitHub → **Actions → Backup → Run workflow** (branch `main`). Sekitar 5–10 menit. Kalau hijau,
buka Google Drive: folder **Backup ERP Lacos → harian** berisi berkas `.7z` pertama.
Sesudah itu workflow berjalan sendiri setiap malam.

Folder itu dibuat otomatis — jangan membuatnya sendiri. Dengan izin `drive.file`, rclone tidak
bisa melihat folder buatan tangan dan akan membuat folder kedua dengan nama yang sama. Jangan
juga memindahkan atau mengganti nama berkas di dalamnya: retensi dan pemulihan mencarinya di
`harian/` dan `bulanan/` dengan nama aslinya.

---

## Membuka berkas backup

Pasang **7-Zip** (https://7-zip.org). Klik kanan berkas `.7z` → **7-Zip → Extract Here** →
masukkan kata sandi backup. Isinya:

| Berkas | Isi |
|---|---|
| `INFO.txt` | kapan dibuat, hasil uji pulih, jumlah tabel dan baris |
| `UJI-PULIH.txt` | hasil uji pulih: `penuh`, `public` (data ERP teruji, akun login tidak teruji), atau `gagal` |
| `roles.sql`, `schema.sql`, `data.sql` | peran, struktur tabel, dan isi database |
| `history_schema.sql`, `history_data.sql` | riwayat migrasi database |

Berkas `.sql` ini hanya untuk dipulihkan ke database — jangan diedit. Isinya data gaji, KTP,
rekening, dan percakapan pelanggan: jangan dibagikan atau disimpan tanpa kata sandi.

---

## Pemulihan darurat

Untuk keadaan project Supabase rusak, terhapus, atau datanya rusak parah. Pemulihan selalu ke
**project baru** — tidak pernah menimpa project yang ada.

1. Buat project Supabase baru (https://database.new), region **Southeast Asia (Singapore)**.
   Catat password database-nya. Jangan mengisi apa pun di project baru itu.
2. Project baru → **Connect → Session pooler** → salin URI, ganti `[YOUR-PASSWORD]`. Simpan di
   GitHub Secrets sebagai **`RESTORE_DB_URL`**.
3. GitHub → **Actions → Pulihkan backup → Run workflow**:
   - *berkas*: kosongkan untuk backup lolos-uji terbaru, atau tulis nama berkas tertentu dari
     folder `harian/` atau `bulanan/` (mis. `lacos-erp-2026-10-01-0200.7z`);
   - *konfirmasi*: ketik `PULIHKAN`.
4. Hijau = data sudah pulih dan jumlah baris setiap tabel cocok dengan backup.

Pengaman: workflow menolak kalau `RESTORE_DB_URL` menunjuk project produksi atau kalau database
tujuan sudah berisi tabel.

### Sesudah database pulih — sambungkan aplikasi

Aplikasi masih memakai project lama sampai sambungannya diganti:

1. **Worker** (Cloudflare → Workers → `db-app-worker` → Settings → Variables and Secrets):
   `SUPABASE_URL` = `https://<ref-baru>.supabase.co`, `SUPABASE_KEY` = kunci *service_role*
   project baru (Supabase → Project Settings → API Keys).
2. **Frontend ERP**: `frontend/modules/core/runtime-config.js` — ganti `SUPABASE_URL` dan
   `SUPABASE_ANON_KEY` (kunci *anon* project baru), commit, push ke `main`.
3. **GitHub Secrets**: `SUPABASE_DB_URL` diganti URI project baru (supaya backup malam
   berikutnya membackup project baru), lalu hapus `RESTORE_DB_URL`.
4. Supabase project baru → **Authentication → URL Configuration**: samakan dengan project lama.
5. Semua pengguna login ulang (sesi lama tidak berlaku). Kata sandi mereka tetap sama.
6. Cek: login ERP, buka beberapa order, Neraca dan Laba Rugi bulan berjalan, Inbox CRM.

---

## Perawatan

- **Tidak ada run sama sekali.** GitHub kadang menunda atau membuang jadwal cron saat sibuk —
  tanpa run merah dan tanpa email (28 Okt 2026: jadwal 02.00 WIB tidak jalan). Karena itu
  jadwalnya di menit 43, bukan 00, dan ada jadwal cadangan 04.43 WIB yang membuat backup kalau
  hari itu belum ada. Sesekali lihat **Actions → Backup** atau folder `harian/` di Drive; kalau
  kosong untuk hari tertentu, jalankan manual (**Run workflow**).
- **Run merah.** Buka log run-nya. Penyebab yang paling mungkin:
  - langkah *Kirim ke Google Drive*: izin Drive dicabut atau kedaluwarsa → ulangi setup
    langkah 1, ganti secret `RCLONE_DRIVE_TOKEN`;
  - langkah *Dump produksi*: password database diganti → perbarui `SUPABASE_DB_URL`;
  - langkah *Uji pulih*: berkas hari itu berakhiran `-gagal-uji`, backup lain tidak terpengaruh.
    Perlu diperiksa — backup yang tidak bisa dipulihkan tidak berguna.
- **Uji pulih `public`, bukan `penuh`.** Data ERP terbukti pulih, tetapi tabel akun login di
  Supabase lokal (bawaan Supabase CLI) berbeda versi dengan produksi, sehingga akun login tidak
  ikut teruji. Naikkan `SUPABASE_CLI_VERSION` di `backup.yml` ke versi yang rilis ≥ 2 minggu
  lalu.
- **Mengubah skrip backup.** Setiap push ke branch selain `main` yang menyentuh `scripts/backup/**` menjalankan job
  `uji-mandiri`: Supabase lokal + data sintetis (`scripts/backup/uji-mandiri.sql`) → dump →
  pulih → checksum setiap tabel identik → 7z → "Drive" berupa folder lokal → latihan
  pemulihan darurat dari arsip. Tidak butuh secret, tidak menyentuh produksi.
- **Biaya.** GitHub Actions ±5–10 menit per malam dari kuota gratis 2.000 menit/bulan repo
  privat. Google Drive: beberapa MB per berkas.

### Skrip

Semua di `scripts/backup/`, dipakai bersama oleh `backup.yml` dan `pulihkan.yml`:

| Skrip | Fungsi |
|---|---|
| `dump.sh` | `supabase db dump` lima berkas (cara resmi Supabase untuk paket Free) |
| `periksa.mjs` | hitung baris per blok COPY di dump, SQL penghitung, pencocokan, cek tabel produksi |
| `pulihkan.sh` | pulihkan ke database kosong — satu transaksi, trigger dimatikan selama data masuk |
| `uji-pulih.sh` | pulihkan ke Supabase lokal kosong lalu cocokkan; hasil di `UJI-PULIH.txt` |
| `stack-lokal.sh` | Supabase lokal kosong (Postgres + Auth + Storage) |
| `kemas.sh` | 7z AES-256 + nama berkas tersandi, langsung diuji buka |
| `kirim-drive.sh` | unggah via rclone + retensi harian 30 hari / bulanan 12 bulan |
| `pulihkan-dari-arsip.sh`, `cek-tujuan.sh` | pemulihan darurat dari `.7z` + pengamannya |
| `rclone-drive.sh`, `pasang-alat.sh` | konfigurasi rclone dari secret, alat di runner |
| `sudah-ada.sh` | jadwal cadangan: sudah ada backup lolos-uji bertanggal hari ini di `harian/`? |
