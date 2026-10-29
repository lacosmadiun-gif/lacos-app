# Telemetri Kendaraan (ESP32 + GPS) — RENCANA

> **DIHENTIKAN 29 Okt 2026 (keputusan pemilik):** tidak sepadan dengan waktu & biaya — bensin motor
> ±Rp145 rb/bulan; prioritas pindah ke analisis masalah kantor. Rancangan, PCB, dan panduan disimpan apa
> adanya. Dibuka lagi hanya kalau pemilik memintanya (kandidat paling bernilai: pickup, bagian 11).

**Status 29 Okt 2026: rencana, kode ERP BELUM dibangun** (keputusan pemilik). Tahap pertama adalah
membuktikan perangkatnya: uji di motor pribadi **Yamaha Jupiter Z1 (injeksi)** sampai akurat, baru
dipindah ke motor logistik kantor **Yamaha Nuvo (karburator)** dan ERP-nya dibangun. Satu desain harus
cocok untuk kedua motor (bagian 1a).

**PCB pembawa modul v0.1 (dikunci 29 Okt dari foto modul penjual, tata ringkas): `perangkat/tracker-kendaraan/pcb/`** — dibangun dari
kode (KiCad 7, rute manual tanpa autorouter) dalam dua tata letak berangkaian sama: standar 100 × 70 mm
dan ringkas 58 × 64 mm (microSD & GPS di sisi bawah). Urutan pin berlaku dengan arah header modul di
`pcb/README.md` (header microSD diganti lurus; kaki header GPS di sisi komponen). ESP32 = DevKitC V4 38 pin bermodul WROOM-32U + antena WiFi SMA (pemilik 29 Okt).
Temuan logika rangkaian & sistem (16 butir): `pcb/README.md`.

**Perakitan untuk pemula: `perangkat/tracker-kendaraan/README.md`** (pemilik bisa menyolder, rangkaian
disiapkan Claude, 29 Okt): modul diuji di meja dulu, PCB custom dipesan sekali sesudah pin modul dicocokkan
dan sensor kedua motor diukur. Versi pertama hidup
hanya saat kunci ON (charger USB motor dari bengkel), dan mengirim data saat kunci ON di WiFi kantor
(pagi sebelum berangkat) — tanpa deep sleep, deteksi kunci, maupun aliran aki terus. Akibatnya trip
yang berakhir di kantor baru terkirim saat kunci ON berikutnya di kantor; **jeda ini diterima pemilik
(29 Okt)**, PCB v0.1 tanpa cadangan daya. Bagian "Daya" dan
"Kunci kontak" di 1a berlaku untuk PCB nanti.

Keputusan pemilik (29 Okt 2026):

| Hal | Keputusan |
|---|---|
| Isi bensin | Dicatat lewat **Kas Keluar** yang sudah ada (akun 5-3004 "Biaya BBM, Tol & Parkir") + isian kendaraan & liter. Satu kali input. |
| Pengemudi | **Pengemudi tetap per kendaraan** (berperiode), admin bisa mengganti per trip. |
| Titik rute | Dikirim **tiap 30 detik + titik belok** (arah berubah ≥ 30° atau tiap 300 m, disetujui 29 Okt), disimpan **12 bulan**. microSD tetap menyimpan versi rapat (1 detik). Pelacakan langsung **tidak dibutuhkan** — yang penting rute tiap trip terlihat di peta sesudah terkirim. |
| Peta | **OpenStreetMap** lewat Leaflet (gratis, tanpa akun/deposit). Google Maps tidak dipakai (butuh billing). |

Fakta dari ERP per 29 Okt 2026 (dicek baca-saja):
- Stack: Cloudflare Worker (JS) di `api.lacosindonesia.com` + Supabase Postgres (paket Free, batas
  500 MB; terpakai 53 MB) + frontend JS biasa. Bukan Laravel/MySQL.
- **Belum ada master kendaraan.** `fixed_assets` (aset tetap) masih kosong — pickup cicilan pun belum
  dicatat. Master kendaraan dibuat baru, boleh ditautkan ke aset tetap.
- Bensin sudah tercatat lewat Kas Keluar (85 baris jurnal ke 5-3004 sejak Agustus), tetapi tanpa
  kendaraan, tanpa liter, dan bercampur tol & parkir.

## 0. Urutan kerja

1. **PCB dipesan begitu modul datang dan pin & ukurannya dicek** (Fase 2–3 panduan) — tanpa perfboard
   (keputusan pemilik 29 Okt: langsung PCB, tata ringkas). **Ukur sensor bensin KEDUA motor** (bagian 1a,
   ±15 menit per motor) sambil menunggu PCB: injeksi dan karburator bisa beda cara menyalakan sensornya,
   tetapi PCB menampung keduanya — hasil ukur hanya menentukan nilai resistor & kapasitor saat merakit.
2. **Uji perangkat di Jupiter Z1** (bagian 1) sampai semua kriteria lolos.
3. Pindah ke Nuvo kantor, **ulangi kalibrasi bensin & konsumsi** — angka kalibrasi tidak bisa dipindah
   antar motor; yang terbukti dari Jupiter Z1 adalah *caranya*.
4. Bangun ERP (bagian 2–10). Karena ERP menyimpan pembacaan **mentah** dan menghitung liter sendiri,
   kalibrasi yang diperbaiki belakangan otomatis memperbaiki laporan lama.

---

## 1a. Satu PCB untuk injeksi & karburator

### Ukur dua motor sebelum merakit kanal

Untuk Jupiter Z1 dan Nuvo masing-masing (cukup multimeter):

1. Cari konektor sensor bensin; kenali kabel sinyal dan massa (buku servis / warna kabel).
2. Kunci ON, mesin mati: ukur tegangan sinyal–massa dan tegangan aki.
3. Mesin hidup: ukur keduanya lagi.
   - Sinyal **ikut naik** sebanding aki → sensor dialiri aki lewat meter → mode **`rasio`**
     (`sender_mv / vbat_mv`). Perkiraan untuk Nuvo.
   - Sinyal **tetap** walau aki naik → meter/ECU memberi referensi sendiri (sering 5 V) → mode
     **`tegangan`** (`sender_mv` saja). Kemungkinan untuk motor injeksi seperti Jupiter Z1 — dipastikan
     dari hasil ukur, bukan ditebak.
4. Ulangi sesudah isi bensin → rentang tegangan terendah–tertinggi tiap motor.
5. Angka multimeter melompat-lompat teratur → meter membaca sensor secara berdenyut; butuh kapasitor
   filter lebih besar (footprint di PCB muat keramik sampai ±10 µF; catat, kirim ke sesi ini).

Firmware dan ERP sudah menampung keduanya: perangkat **selalu mengirim `sender_mv` dan `vbat_mv`**,
mode dipilih per kendaraan di kalibrasi ERP (`calibration.mode` di bagian 10). Pindah motor = ganti
kalibrasi di ERP, bukan ganti firmware atau PCB.

### Supaya PCB tidak perlu revisi

| Bagian | Isi |
|---|---|
| Input sensor bensin | Pembagi tegangan; rentang (±0–5,5 V untuk sensor berreferensi 5 V, ±0–16 V untuk sensor dialiri aki) dipilih lewat **R atas di kabel tetap tiap motor** (R bawah sama di semua kotak; kotak dipindah antarmotor lewat konektor GX12, pemilik 29 Okt). Kapasitor filter (footprint kaki 5 mm, nilai sesuai hasil ukur langkah 5), dioda Schottky penjepit ke +3V3 (bukan zener ke GND — zener 3,3 V bocor dan menggeser pembacaan). Pin ADC1. |
| Input aki | Pembagi 0–16 V, RC filter, klem. Pin ADC1. |
| Input analog cadangan | Rangkaian sama dengan input sensor, belum dipakai (kalau kabel referensi meter ternyata bisa diambil, atau sensor lain). |
| Kunci kontak (ACC) | Optocoupler ke GPIO yang **bisa membangunkan dari deep sleep** (RTC GPIO). |
| Daya | Langsung dari aki (selalu hidup): sekring 1 A, pelindung polaritas terbalik, TVS untuk sistem 12 V, buck converter otomotif dengan **arus diam rendah**. GPS diputus lewat MOSFET saat tidur, tapi pin baterai cadangan GPS tetap dialiri (hot start). |
| ESP32 | **Modul** (mis. WROOM-32E) langsung di PCB, bukan board dev — board dev menyedot beberapa mA saat tidur (chip USB & regulatornya) dan bisa menguras aki saat libur panjang. Header UART 6 pin untuk flash. |
| GPS | Konektor u.FL untuk antena aktif (dipasang di bawah plastik yang menghadap langit, bukan di bawah logam). M8N lebih baik dari 6M di jalan kota. Jauhkan jalur antena dari buck converter. |
| microSD, LED status, tombol | Tombol untuk "catat titik kalibrasi" dan memaksa kirim saat di WiFi kantor. |
| Konektor & casing | Konektor kabel kedap air, bukan pin header; casing tertutup. |

---

## 1. Uji kalibrasi di Jupiter Z1

### Yang bisa dan tidak bisa dibuktikan di motor lain

| Terbukti di Jupiter Z1 (berlaku juga untuk Nuvo) | Harus diulang di Nuvo |
|---|---|
| Akurasi jarak GPS & filter drift | Kurva pelampung → liter (bentuk tangki beda) |
| Cara membaca sensor bensin (median saat diam, filter guncangan) | Konsumsi km/liter |
| Ketahanan log microSD saat listrik putus | Mode sensor (`rasio`/`tegangan`) — kalau beda, uji P2 mesin mati vs hidup |
| PCB, daya, deteksi kunci, kirim ulang data | Sensor Nuvo yang sudah tua bisa aus — pembacaan melompat saat P2 = sensornya |
| Konsumsi daya saat kunci OFF | |

### Rangkaian & keamanan

- **Sekring 1 A** di kabel 12 V ke perangkat; buck converter yang tahan lonjakan listrik kendaraan.
  Perangkat dekat tangki bensin — korsleting di sini berbahaya.
- Sambung kabel dengan **T-tap / colokan paralel, jangan memotong kabel motor**, supaya bisa dikembalikan.
  Jauhkan dari selang bensin dan knalpot.
- ADC pakai pin **ADC1 (GPIO32–39)**: ADC2 tidak bisa dibaca saat WiFi aktif, padahal pembacaan
  terakhir terjadi saat masuk WiFi kantor.
- Tiap input analog: pembagi tegangan supaya puncaknya (≈14,4 V untuk aki) di bawah ±2,4 V pada
  atenuasi 11 dB, kapasitor 100 nF, dan dioda Schottky penjepit ke +3V3. Baca dengan
  `analogReadMilliVolts()` dan rata-rata ±64 sampel.
- Baca **dua** tegangan: kabel sensor (`sender_mv`) dan aki (`vbat_mv`). Mode `rasio` memakai
  `sender_mv / vbat_mv` — tegangan aki yang berubah saat mesin hidup tidak lagi menggeser pembacaan;
  mode `tegangan` memakai `sender_mv` saja (bagian 1a).
- Deteksi kunci kontak lewat pembagi/optocoupler dari kabel ACC. Perangkat dialiri aki terus (supaya
  bisa mengirim data setelah motor dimatikan di kantor) dan tidur (deep sleep) saat kunci OFF.
- GPS: pertahankan baterai cadangan modul (hot start ±1 detik; tanpa itu awal trip tanpa posisi).

### Format log microSD selama uji

Satu file CSV per trip, 1 baris per detik — ini yang saya butuhkan untuk analisa:

```
utc,lat,lon,speed_kmh,hdop,sats,fix,sender_mv,vbat_mv,ign
2026-11-02T01:12:25Z,-7.62981,111.52390,0.0,1.1,9,1,1834,12640,1
```

Ditambah catatan tangan `catatan-uji.csv` (boleh dari HP):

```
waktu_wib,jenis,liter,odometer_km,penuh,catatan
2026-11-02 08:10,isi,1.00,12345,n,SPBU langkah 1
2026-11-02 08:40,rute,,12352,,Rute A selesai
```

### Percobaan dan kriteria lolos

| # | Percobaan | Cara | Lolos kalau |
|---|---|---|---|
| P1 | Drift GPS diam | Motor diam di luar 30 menit, kunci ON. Jarak dihitung hanya saat `fix=1`, `hdop ≤ 2,5`, kecepatan ≥ 3 km/jam, dan lompatan posisi masuk akal untuk kecepatannya. | Jarak hantu ≤ 50 m per 30 menit |
| P2a | Kurva bensin bertahap | Mulai dekat reserve, standar tengah. Isi **bertahap** (mis. 1 L per langkah, angka liter di layar pompa SPBU), tiap langkah tunggu 60 detik, ambil median rasio 30 detik. Ulangi mesin MATI dan HIDUP. Ulangi di hari lain. | Hari berbeda: selisih ≤ 3% skala penuh untuk liter yang sama. Mesin mati vs hidup: ≤ 3%. |
| P2b | Kurva pasif (alternatif P2a) | Tiap isi bensin normal catat liter + "penuh?"; perangkat mencatat rasio sebelum & sesudah. 2–3 minggu memberi banyak titik kurva tanpa repot di SPBU. | Sama dengan P2a |
| P3 | Guncangan | Jalan 20 menit campur jalan rusak. Bandingkan pembacaan saat jalan vs median saat berhenti (kecepatan 0 ≥ 20 detik). | Median saat diam masuk ±3% dari kurva P2. Pembacaan saat jalan TIDAK dipakai. |
| P4 | Jarak | ≥ 5 trip ≥ 3 km di rute yang jaraknya diketahui (Google Maps) + catat odometer. | GPS vs peta ≤ 3%. Odometer motor sering lebih tinggi beberapa persen — pembanding, bukan acuan. Titik yang akan dikirim (30 dtk + belok) digambar di OpenStreetMap: garis mengikuti jalan, tidak memotong blok di tikungan. |
| P5 | Konsumsi | 3× isi penuh → jalan → isi penuh lagi. km GPS ÷ liter isi = km/L nyata. Bandingkan dengan liter terpakai menurut sensor. | km/L konsisten antar putaran ±10%. Sensor dipakai untuk deteksi isi ulang & kejanggalan (selisih ≥ ¼ tangki), bukan bensin per trip. |
| P6 | Ketahanan | 10× matikan kunci saat sedang menulis; cabut kartu; hitung arus saat kunci OFF. | 0 trip hilang/rusak. Arus OFF × 72 jam (libur akhir pekan) jauh di bawah kapasitas aki. |
| P7 | Sinyal WiFi di parkiran | Tracker di dalam kotak, terpasang di motor, diparkir di tempat biasa; program uji mencatat kekuatan sinyal (RSSI) dan waktu kirim 1 trip + 600 titik, 10× di jam berbeda. | RSSI ≥ −75 dBm dan kirim berhasil 10/10. −75 s/d −85 dBm: antena luar atau penguat WiFi dulu. |

Kesimpulan yang diharapkan: bensin per trip = km ÷ konsumsi (dari P5). Sensor pelampung terlalu kasar
untuk trip pendek (5 km ≈ ±0,1–0,15 L), tapi cukup untuk mendeteksi isi ulang dan penurunan besar.

Hasil uji (CSV + catatan) bisa dikirim ke sesi ini untuk dianalisa: kurva, galat jarak, ambang
penanda. Ambang di bagian 6 (mis. 15% kapasitas) ditetapkan dari hasil P2/P3, bukan ditebak.

---

## 2. Prinsip desain ERP

1. **Perangkat mengirim mentah, ERP yang menghitung.** `sender_mv`, `vbat_mv`, jarak — liter dan persen
   dihitung ERP dengan kalibrasi yang berlaku **saat trip**. Persen dari perangkat hanya untuk debug.
2. **Simpan dulu, tandai, jangan buang.** Data yang ganjil tetap disimpan dengan penanda (`flags`);
   hanya data rusak (format/waktu mustahil) yang ditolak permanen.
3. **Trip → kendaraan menurut waktu trip**, bukan penugasan yang aktif saat data diterima.
4. **Hari & bulan laporan = WIB** (pelajaran jurnal ERP: tanggal UTC menggeser transaksi 00.00–06.59).
5. Perangkat diautentikasi kunci per perangkat, **tidak pernah mendaftar sendiri** (pelajaran ADMS
   absensi: endpoint tanpa autentikasi yang menerima perangkat baru bisa dibanjiri data palsu).

## 3. Endpoint API

Basis `https://api.lacosindonesia.com`, HTTPS wajib. Di ESP32 pakai **bundel sertifikat root**
(`setCACertBundle`), bukan satu sertifikat yang dipaku — sertifikat Cloudflare berganti.

**Autentikasi:** `Authorization: Bearer <kunci>` (format `lkd_` + 32 karakter acak). Kunci dibuat
admin di ERP, **tampil sekali**, disimpan di `config.txt` microSD bersama `device_id`, SSID & sandi
WiFi kantor — ganti WiFi atau kunci tanpa flash ulang. ERP hanya menyimpan hash SHA-256-nya. Kartu
hilang → admin "Buat ulang kunci", kunci lama mati.

| Method & URL | Fungsi |
|---|---|
| `GET /kendaraan/perangkat/config` | kalibrasi kendaraan yang sedang ditugaskan + jam server |
| `POST /kendaraan/perangkat/trips` | kirim ringkasan trip (≤ 20 per request) |
| `POST /kendaraan/perangkat/trips/{trip_id}/points` | kirim titik rute satu trip (≤ 600 titik per request) |
| `POST /kendaraan/perangkat/heartbeat` | opsional: pembacaan langsung saat di WiFi kantor (untuk kalibrasi di kantor & status "terakhir terlihat") |

**Kode status & aturan kirim ulang** (kontrak dengan firmware):

| Balasan | Arti | Perangkat |
|---|---|---|
| 200 + `results[]` per trip | body diproses | tandai terkirim tiap trip yang berstatus `created`, `duplicate`, `rejected`, atau `conflict` — semuanya final |
| 400 / 413 / 422 | body rusak / terlalu besar (> 256 KB) / `device_id` ≠ pemilik kunci | jangan kirim ulang apa adanya; catat error, perkecil batch untuk 413 |
| 401 | kunci salah / perangkat dinonaktifkan | berhenti, tunggu konfigurasi baru |
| 409 `trip_belum_ada` (points) | titik dikirim sebelum tripnya | kirim trip dulu, lalu titik |
| 5xx / timeout | gangguan server | kirim ulang nanti, jeda bertambah (1, 2, 4 … maks 30 menit) |

Trip yang ditolak permanen tetap dijawab 200 dengan `status: rejected` — kalau dijawab error,
perangkat akan mengirimnya selamanya (pelajaran ADMS: balasan menghitung baris yang ditolak juga).

## 4. Tabel database

Semua terhubung ke tabel baru `vehicles`. Hubungan ke tabel lama: `employee_profiles` (pengemudi),
`journal_entries` (isi bensin), `fixed_assets` (opsional).

```
vehicles                     id, nama, jenis ('motor'|'mobil'), plat, fixed_asset_id NULL → fixed_assets,
                             kecepatan_maks_kmh (penanda, motor 100 / mobil 130), aktif, catatan

vehicle_devices              id, device_uid UNIQUE ('LCS-GPS-01', ditulis di casing), key_hash,
                             key_dibuat_at, aktif, firmware, last_seen_at, last_ip, last_error,
                             last_reading jsonb (heartbeat terakhir)

vehicle_device_assignments   id, device_id → vehicle_devices, vehicle_id → vehicles,
                             mulai timestamptz, selesai timestamptz NULL (= masih terpasang),
                             created_by → app_users
                             tidak boleh tumpang tindih per perangkat MAUPUN per kendaraan

vehicle_calibrations         id, vehicle_id, berlaku_mulai timestamptz, kapasitas_liter,
                             konsumsi_km_per_liter, titik jsonb [[rasio, liter], …] (≥ 2, rasio
                             naik monoton), sumber ('manual'|'uji_isi'|'saran_fill'), created_by
                             UNIQUE(vehicle_id, berlaku_mulai) — berversi, tidak ditimpa

vehicle_driver_assignments   id, vehicle_id, employee_id → employee_profiles, mulai date,
                             selesai date NULL — pengemudi utama, tidak tumpang tindih per kendaraan

vehicle_trips                id, device_id, trip_uid, UNIQUE(device_id, trip_uid),
                             vehicle_id NULL, assignment_id NULL (hasil pencocokan waktu),
                             started_at, ended_at, distance_km, moving_seconds, max_speed_kmh,
                             start_lat/lon, end_lat/lon, start_fix, end_fix,
                             fuel_start jsonb, fuel_end jsonb ({sender_mv, vbat_mv, samples}),
                             points_expected, driver_tag NULL (cadangan RFID),
                             driver_employee_id NULL (koreksi admin; NULL = pengemudi utama),
                             flags text[], payload_hash, received_at

vehicle_trip_points          trip_id → vehicle_trips ON DELETE CASCADE, t timestamptz,
                             lat, lon, speed_kmh — PRIMARY KEY (trip_id, t); dihapus cron > 12 bulan

vehicle_fuel_fills           id, journal_entry_id → journal_entries ON DELETE CASCADE, vehicle_id,
                             waktu timestamptz, liter (> 0), penuh bool, odometer_km NULL
                             rupiah dibaca dari jurnalnya (tidak disimpan dobel)
```

Catatan desain:
- **Tumpang tindih penugasan dicegah trigger**, bukan `EXCLUDE … USING gist`: gist butuh ekstensi
  `btree_gist`, dan ekstensi non-bawaan harus dicatat di prosedur pemulihan backup (`docs/BACKUP.md`).
- Liter, persen, bensin estimasi **tidak disimpan** — dihitung saat dibaca dari kalibrasi yang berlaku
  di `started_at`. Kalibrasi baru dengan `berlaku_mulai` lampau langsung memperbaiki laporan lama.
- `vehicle_fuel_fills` meniru `payroll_manual_entries`: rincian menempel di jurnal Kas Keluar, jurnal
  dihapus → rinciannya ikut. Kas Keluar gagal menyimpan rincian → jurnalnya dibatalkan.
- Ukuran: titik 30 detik ≈ 110 byte/baris termasuk indeks; motor jalan ±3 jam/hari → ±15 MB/tahun,
  ±25–30 MB/tahun per motor dengan titik belok.
- Izin baru `kendaraan:view` / `kendaraan:manage` (izin EKSAK seperti HR). Rute perangkat memakai
  kunci perangkat, bukan login.

## 5. Data dobel (idempotensi)

- **`trip_uid` ditentukan perangkat** dan tidak pernah berubah: `<device_id>-<epoch UTC mulai>`, mis.
  `LCS-GPS-01-1793581945`. Disimpan di file trip microSD; reboot tidak membuat id baru.
- Trip: insert `ON CONFLICT (device_id, trip_uid) DO NOTHING`. Sudah ada dengan `payload_hash` sama →
  `duplicate`; isi berbeda → `conflict` (yang pertama dipertahankan, ditandai untuk admin). Perangkat
  hanya mengirim trip yang **sudah selesai**, jadi isi trip tidak berubah.
- Titik: kunci `(trip_id, t)`, `DO NOTHING` — batch yang dikirim ulang sebagian aman.
- Isi bensin: ikut penjaga Kas Keluar yang sudah ada.

## 5b. Koneksi putus & WiFi tidak menjangkau

Kontrak firmware: **microSD adalah sumber kebenaran; WiFi hanya jalur kirim yang boleh gagal kapan saja.**

**Kirim terputus di tengah jalan**
- Satuan kirim kecil: 1 request = ringkasan ≤ 20 trip (±1–2 KB) atau 1 batch titik (≤ 600 titik ±27 KB;
  turunkan ke 200 kalau sinyal lemah). Putus di tengah = hanya request itu yang diulang.
- Trip ditandai terkirim **hanya sesudah HTTP 200** dengan status per trip (`created`/`duplicate`/
  `rejected`/`conflict`). Penandanya baris `trip_uid` yang ditambahkan ke `terkirim.log` di microSD
  (append + flush), bukan menghapus file trip. Titik: nomor batch terakhir yang diterima per trip.
- **Server sudah menyimpan tapi jawabannya hilang** (putus tepat sesudah server selesai): perangkat
  mengirim ulang → server menjawab `duplicate` (UNIQUE `device_id, trip_uid` / `trip_id, t`) → baru
  ditandai. Listrik putus antara jawaban 200 dan menulis `terkirim.log` berakhir sama.
- Urutan: semua ringkasan trip dulu, baru titik rute — jendela WiFi pendek tetap membawa data yang
  dipakai laporan. Satu sambungan HTTPS dipakai untuk banyak request (handshake TLS ESP32 ±1–2 dtk).
- Batas waktu 15 dtk per request; gagal → berhenti untuk sesi itu, coba lagi saat WiFi terlihat lagi
  (jeda bertambah 1, 2, 4… maks 30 menit selama kunci ON).

**WiFi tidak menjangkau**
- Data aman menunggu: 1 baris/detik ≈ 250 KB per jam jalan; kartu 16 GB cukup bertahun-tahun. Data
  yang belum terkirim tidak pernah dihapus; yang sudah terkirim boleh dibuang sesudah 12 bulan.
- Kirim kapan pun dalam jangkauan dengan kunci ON — termasuk saat lewat depan kantor. `config` bisa
  memuat lebih dari satu SSID (mis. kantor + gudang).
- Uji P7 sebelum mengandalkannya. Kalau lemah: (1) penguat/titik akses WiFi murah dekat parkiran — sekali
  pasang untuk semua kendaraan; (2) ESP32 berantena luar — **sudah dipilih** (WROOM-32U + antena SMA di
  dinding kotak, 29 Okt), jadi (1) hanya kalau P7 tetap lemah.
- **Cadangan manual**: halaman ERP "Unggah dari kartu" — cabut microSD, pilih file trip, ERP mengirimnya
  ke endpoint yang sama (aturan dobel sama). Dipakai kalau perangkat lama tidak masuk jangkauan.
- **ERP memberi tahu**: perangkat yang tidak mengirim apa pun > 2 hari kerja (dari `last_seen_at`) →
  notifikasi bell ke admin, supaya masalah jangkauan ketahuan sebelum datanya menumpuk berminggu-minggu.

## 6. Validasi

**Ditolak permanen** (`rejected` + alasan): `ended_at ≤ started_at`; durasi > 24 jam; mulai > 10 menit
di masa depan atau > 400 hari lalu (aturan sama dengan log absensi); jarak < 0 atau > 1.000 km;
koordinat di luar rentang; `sender_mv`/`vbat_mv` di luar rentang listrik yang mungkin.

**Disimpan + penanda** (muncul di daftar "Perlu dicek"):

| Penanda | Kapan |
|---|---|
| `tanpa_penugasan` | waktu trip tidak masuk periode penugasan mana pun — dicocokkan ulang otomatis saat admin membuat/memperbaiki penugasan |
| `kecepatan_tidak_wajar` | max > `kecepatan_maks_kmh` atau rata-rata saat bergerak > 90 km/jam (motor) |
| `jarak_tanpa_gerak` / `diam_lama` | jarak > 0,5 km tapi bergerak < 60 dtk / kunci ON > 30 menit dengan jarak < 0,2 km |
| `tanpa_fix` | posisi awal/akhir tanpa fix GPS |
| `isi_saat_trip` | bensin akhir − awal ≥ 15% kapasitas (isi ulang di tengah trip) |
| `bensin_turun_tidak_wajar` | turun ≥ 15% kapasitas DAN > 2× perkiraan dari km |
| `tumpang_tindih` | bertumpuk dengan trip lain perangkat yang sama |
| `luar_jam_kerja` | hari libur / Minggu (Kalender Libur absensi) atau di luar jam kerja |
| `pengemudi_tidak_hadir` | pengemudi utama cuti/mangkir hari itu menurut absensi — kemungkinan orang lain yang membawa |

Antar trip (dihitung di laporan): **turun saat parkir** (akhir trip N vs awal trip N+1), **naik tanpa
catatan** (kenaikan level tanpa isi bensin di Kas Keluar ±12 jam), **isi tanpa kenaikan** (Kas Keluar
mencatat isi bensin tapi sensor tidak melihat kenaikan). Ambang 15% sementara — ditetapkan dari P2/P3.

## 7. Alur & tampilan admin

Menu **Kendaraan** dengan tab Kendaraan · Perangkat · Trip · Laporan.

- **Daftarkan perangkat**: isi `device_uid` → kunci tampil sekali + tombol salin → simpan ke
  `config.txt` microSD. "Buat ulang kunci" mematikan yang lama.
- **Pasang / pindahkan perangkat**: kartu perangkat menulis "Terpasang di Nuvo sejak 2 Nov 2026 08.00".
  Tombol **Pindahkan…** → pilih kendaraan (atau "Lepas") → waktu berlaku (bawaan: sekarang; boleh
  mundur) → pratinjau: *"7 trip sejak 5 Nov 10.00 akan pindah dari Nuvo ke Pickup"* → konfirmasi. Satu
  fungsi DB menutup penugasan lama, membuka yang baru, dan mencocokkan ulang trip di rentang itu —
  sekaligus, atau tidak sama sekali.
- **Kalibrasi** (per kendaraan, berversi): kapasitas tangki, konsumsi km/L, tabel titik rasio → liter,
  faktor pembagi FUEL & BATT (R atas di kabel motor itu, R bawah kotak) — kotak yang dipindah ke motor
  lain otomatis memakai faktor kendaraan barunya.
  **Kalibrasi di halaman kantor**: selama motor di WiFi kantor, heartbeat mengirim rasio tiap 10 detik.
  Admin mengisi bensin bertahap dan menekan "Catat titik" tiap langkah (rasio terbaru + liter yang
  diisi) — prosedur P2a tanpa laptop. Konsumsi disarankan dari median 5 putaran isi-penuh terakhir;
  admin menyetujui sarannya.
- **Peta trip**: Leaflet + ubin OpenStreetMap, atribusi "© OpenStreetMap contributors" wajib tampil.
  Pemakaian internal beberapa admin = pemakaian ringan yang diizinkan kebijakan server ubin OSM (tanpa
  unduh massal/prefetch). Kalau kelak berat: ubin sendiri (Protomaps PMTiles) di R2. Garis rute dari
  titik trip, titik awal/akhir, warna per kecepatan; tombol unduh GPX untuk dibuka di aplikasi lain.
- **Pengemudi utama** per kendaraan dengan tanggal mulai/selesai. Daftar trip menampilkan pengemudi
  (abu-abu = otomatis); klik untuk mengganti per trip.
- **Kas Keluar**: saat akun 5-3004 dipilih, muncul bagian opsional "Isi bensin kendaraan" — Kendaraan,
  Liter, Isi penuh?, Odometer. Liter > kapasitas tangki ditolak. Tol & parkir tetap tanpa isian ini.

## 8. Laporan logistik

1. **Rekap per kendaraan per hari / bulan (WIB)**: jumlah trip, km, jam bergerak, bensin perkiraan
   (km ÷ konsumsi), bensin dibeli (liter & Rp dari Kas Keluar), Rp/km, km/L nyata.
2. **km/L nyata dari isi penuh ke isi penuh** (paling andal): km GPS di antara dua isi "penuh" ÷ liter
   isi yang kedua. Menyimpang > 20% dari konsumsi kalibrasi → tidak wajar.
3. **Bensin dibeli vs bensin terpakai** per bulan: liter Kas Keluar vs km ÷ konsumsi.
4. **Daftar "Perlu dicek"**: semua penanda bagian 6, bisa ditandai "sudah dicek" + catatan.
5. Ekspor Excel dengan builder yang sama dengan laporan keuangan (ExcelJS).

## 9. Pengemudi

Diputuskan: pengemudi utama berperiode + koreksi admin per trip. Pengaman tanpa hardware: penanda
`pengemudi_tidak_hadir` dari data absensi yang sudah ada. Kontrak trip **menyediakan field
`driver_tag`** (kosong sekarang) supaya kalau nanti dipasang pembaca kartu RFID, firmware cukup
mengisinya — ERP lama tetap menerima.

## 10. Contoh payload (kontrak)

**Konfigurasi** — `GET /kendaraan/perangkat/config`

```json
{
  "device_id": "LCS-GPS-01",
  "server_time": "2026-11-02T03:00:12Z",
  "assigned": true,
  "vehicle": { "id": "5b1f…", "nama": "Nuvo Logistik", "sejak": "2026-11-02T01:00:00Z" },
  "config_version": "c7e2a91f",
  "calibration": {
    "mode": "rasio",
    "kapasitas_liter": 4.0,
    "konsumsi_km_per_liter": 38.0,
    "titik": [[0.112, 0.0], [0.168, 1.0], [0.231, 2.0], [0.297, 3.0], [0.351, 4.0]]
  },
  "upload": { "points_interval_s": 30, "max_trips_per_request": 20, "max_points_per_request": 600 }
}
```

`mode`: `rasio` = titik kalibrasi memakai `sender_mv / vbat_mv` (sensor dialiri aki), `tegangan` =
memakai `sender_mv` dalam volt. Angka kalibrasi di atas contoh, bukan data Nuvo. Belum ditugaskan → `"assigned": false` tanpa
`calibration`; perangkat tetap mencatat mentah (ERP yang menghitung liter belakangan).
`config_version` sama dengan yang tersimpan → perangkat tidak perlu menulis ulang `config.json`.

**Trip** — `POST /kendaraan/perangkat/trips`

```json
{
  "device_id": "LCS-GPS-01",
  "firmware": "0.3.1",
  "trips": [
    {
      "trip_id": "LCS-GPS-01-1793581945",
      "started_at": "2026-11-02T01:12:25Z",
      "ended_at": "2026-11-02T02:03:10Z",
      "distance_km": 18.42,
      "moving_seconds": 2410,
      "max_speed_kmh": 62.5,
      "start": { "lat": -7.62981, "lon": 111.52390, "fix": true },
      "end": { "lat": -7.63012, "lon": 111.52418, "fix": true },
      "fuel_start": { "sender_mv": 1834, "vbat_mv": 12640, "samples": 30 },
      "fuel_end": { "sender_mv": 1612, "vbat_mv": 12590, "samples": 30 },
      "fuel_percent_device": [62.0, 51.0],
      "points_count": 101,
      "driver_tag": null,
      "config_version": "c7e2a91f"
    }
  ]
}
```

Balasan `200`:

```json
{
  "ok": true,
  "results": [
    { "trip_id": "LCS-GPS-01-1793581945", "status": "created", "flags": [] }
  ]
}
```

`status` lain: `duplicate`, `conflict`, `rejected` (+ `"reason": "ended_at sebelum started_at"`).

**Titik rute** — `POST /kendaraan/perangkat/trips/LCS-GPS-01-1793581945/points`

Larik ringkas `[waktu UTC, lat, lon, km/jam]` supaya JSON kecil di memori ESP32 (600 titik ≈ 27 KB):

```json
{
  "device_id": "LCS-GPS-01",
  "batch": 1,
  "of": 1,
  "points": [
    ["2026-11-02T01:12:55Z", -7.62981, 111.52390, 0.0],
    ["2026-11-02T01:13:25Z", -7.62874, 111.52511, 31.4]
  ]
}
```

**Titik tiap 30 detik + titik belok (disetujui pemilik 29 Okt).** Pada 40 km/jam titik
30 detik berjarak ±330 m, jadi garis di peta memotong tikungan dan menembus blok. Firmware ikut
menyimpan titik kalau arah berubah ≥ 30° dari titik terakhir (hanya saat > 5 km/jam, supaya GPS yang
goyang saat diam tidak ikut), atau sudah ≥ 300 m. Perkiraan jumlah titik naik 1,5–2× (±25–30 MB/tahun
per motor), kontrak dan tabel tidak berubah.

Balasan `200`: `{ "ok": true, "inserted": 2, "duplicates": 0 }`. Titik hanya untuk peta —
**jarak tetap dari perangkat** (dihitung per detik); menghitung ulang dari titik 30 detik akan
memotong tikungan dan mengurangi km.

**Heartbeat** (opsional) — `POST /kendaraan/perangkat/heartbeat` → `204`

```json
{ "device_id": "LCS-GPS-01", "sender_mv": 1610, "vbat_mv": 12600, "ign": 1, "fix": true,
  "pending_trips": 2, "sd_free_mb": 7310, "firmware": "0.3.1" }
```

**Error** (semua rute): `{ "ok": false, "error": "kode_singkat", "message": "penjelasan" }`.

## 11. Masih terbuka (diputuskan sesudah uji)

- Ambang penanda bensin (15%) dan jendela "diam" — dari hasil P2/P3.
- Batas trip: kunci ON→OFF, atau berhenti < N menit digabung ke trip yang sama.
- Pickup (mobil) ikut atau tidak, dan apakah perlu dicatat dulu di aset tetap. **Data 29 Okt** (5-3004
  Agt–Okt 2026, dipilah dari kata di memo, perkiraan): BBM mobil ±Rp2,13 jt (12 baris, ±Rp850 rb/bulan),
  BBM motor ±Rp365 rb (20 baris, ±Rp145 rb/bulan), tol/parkir ±Rp276 rb. Kalau tujuannya kontrol biaya
  bensin, pickup jauh lebih bernilai daripada Nuvo; kotak yang bisa dipindah (GX12) memungkinkan itu.
- **Posisi langsung saat jalan** (dibahas pemilik 29 Okt, belum diputuskan). Firmware tetap sama: semua
  dicatat ke microSD, dikirim lewat jaringan mana pun yang dikenal (daftar SSID di `config`). Pilihan:
  (1) **hotspot HP pengemudi** — tanpa perangkat tambahan, tetapi bergantung pada pengemudi menyalakannya;
  (2) SSID tempat tujuan rutin (gudang, pelanggan tetap); (3) modul 4G LTE Cat-1 (mis. SIMCom A7670) +
  SIM data (butuh colokan UART cadangan di PCB — belum ada, ditambahkan sebelum dikunci kalau dipilih); (4) modem WiFi saku (MiFi) dari port USB kedua step-down —
  baterainya kepanasan di bawah jok. **Bukan WiFi gratisan acak**: kebanyakan berhalaman login (wifi.id,
  kafe; WiFi Pemkot Madiun "Kota Pendekar" = iklan 30 dtk dulu — motor harus diam ±40 dtk di titiknya, dan
  melewati iklan otomatis menyalahi maksud layanannya), motor hanya beberapa detik dalam jangkauan, dan menyambung ke jaringan orang tanpa izin
  bermasalah hukum (UU ITE Pasal 30).
