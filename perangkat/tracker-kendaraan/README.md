# Perakitan Tracker Kendaraan — panduan langkah demi langkah

Untuk perakit yang bisa menyolder dan pernah memakai ESP32, tapi tidak mendesain rangkaian sendiri:
rangkaian, perhitungan, dan program disiapkan di sesi Claude; perakit menyolder, mengukur, dan menguji.
Desain lengkap (data, ERP, kriteria uji): `docs/TELEMETRI_KENDARAAN_PLAN.md`.

## Prinsipnya

1. **Prototipe dari modul jadi di perfboard dulu, PCB custom belakangan.** Bukan soal kemampuan
   menyolder: tegangan sensor bensin tiap motor, letak antena GPS, dan gangguan listrik motor baru
   ketahuan saat prototipe dipasang. PCB custom dipesan dari rangkaian yang sudah terbukti di Jupiter Z1
   — memesannya lebih dulu hampir pasti berakhir revisi. Perfboard yang rapi bisa saja cukup untuk
   dipakai seterusnya.
   Modul (ESP32, GPS, microSD) ditancap ke **header female yang disolder di perfboard** — bisa dicabut
   untuk diganti, dan tidak goyang. **Kabel dupont jangan dipakai di motor**: getaran melepasnya.
2. **Fase 1–3 dan 5 di meja, dialiri USB laptop (5 V).** Tidak ada risiko apa pun ke motor maupun diri.
3. **Listrik dari motor lewat charger USB motor yang dipasang bengkel** (ambil dari kabel kontak,
   bersekring). Tracker cukup dicolok USB — tidak ada rangkaian daya yang dirakit sendiri.
4. **Yang disambung sendiri ke kabel motor hanya 2 kabel sinyal + massa**, masing-masing lewat resistor
   100 kΩ yang dipasang di ujung kabel motor. Kalau kabel ke kotak tergencet atau korsleting, arusnya
   kecil sekali (±0,1 mA) — tidak bisa merusak motor.

### Cara kerja versi pertama (lebih sederhana dari desain awal)

- Tracker hidup **hanya saat kunci kontak ON** (dari charger USB). Kunci ON = trip mulai, OFF = trip selesai.
  Tidak menyedot aki saat motor parkir.
- Data dicatat terus ke microSD tiap detik. Listrik putus mendadak saat kunci OFF itu wajar — saat hidup
  lagi, trip terakhir ditutup dari file CSV-nya.
- **Kirim ke ERP saat kunci ON di area WiFi kantor** — mis. pagi sebelum berangkat. Data trip kemarin
  sampai di ERP pagi berikutnya; untuk laporan logistik itu cukup.
- Deteksi kunci kontak, deep sleep, dan baterai cadangan tidak dibutuhkan di versi ini.

## Belanja

### Alat (sekali beli)

| Alat | Catatan |
|---|---|
| **Multimeter digital** | Wajib. Yang ada mode DC Volt (V⎓) dan bunyi sambung (continuity). |
| Laptop/PC Windows | Untuk memasang program ke ESP32 (Arduino IDE, gratis). |
| **Kabel USB DATA** | Sesuai colokan board (micro-USB / USB-C). Banyak kabel murah hanya untuk mengisi daya — tidak bisa dipakai memprogram. |
| Solder 40–60 W + timah + penyedot timah | Untuk menyambung resistor. Bisa ditunda kalau minta tolong tukang servis. |
| Tang potong, tang kupas kabel, obeng kecil | |

### Komponen

| Barang | Jml | Kata kunci di marketplace |
|---|---|---|
| ESP32 DevKit V1 30 pin | 2 (1 cadangan) | "ESP32 DevKit V1 30 pin CP2102" atau "CH340" |
| Header female 2,54 mm 40 pin | 4 | "female header 1x40" — dudukan modul di perfboard |
| Terminal block sekrup 2,54/5 mm, 2–3 pin | 4 | sambungan kabel dari motor ke perfboard |
| Modul GPS + antena | 1 | "GPS NEO-M8N" (lebih bagus di kota) atau "GPS NEO-6M GY-GPS6MV2" (lebih murah, cukup untuk uji) |
| Modul microSD (SPI) | 1 | "micro SD card module SPI Arduino" |
| Kartu microSD 8–32 GB | 1 | Merek jelas; diformat FAT32 |
| Paket resistor 1% (assortment) | 1 | "resistor kit 1% 1/4W" — nilai pasti dipilih dari paket sesudah Fase 4 |
| Kapasitor keramik 100 nF (104) | 10 | "kapasitor 104 100nF" |
| Dioda Schottky BAT85 (atau BAT43) | 10 | "dioda BAT85" — penjepit ke 3,3 V, bukan zener (lihat `pcb/README.md`) |
| Elco 2200 µF 10 V, diameter ≤ 10 mm | 1 | opsional, penahan daya saat kunci OFF |
| Potensiometer 10 kΩ | 1 | untuk mensimulasikan sensor bensin di meja |
| Adaptor 12 V 1–2 A | 1 | adaptor CCTV/LED biasa — mensimulasikan aki di meja |
| Kabel jumper dupont female-female | 1 set | hanya untuk uji di meja |
| PCB lubang (perfboard) 5×7 cm | 2 | |
| Kabel serabut 2–3 inti, 2 m | 1 | |
| Selongsong bakar (heat shrink), cable ties, lem tembak | secukupnya | |
| Kotak proyek plastik ± 10×7×4 cm | 1 | "box project plastik" |
| Charger USB motor | 1 | Dipasang bengkel aksesoris — minta **dari kabel kontak (ACC), pakai sekring** |

## Tahapan

Tiap fase punya tanda selesai. Jangan lanjut sebelum tanda selesainya tercapai — kirim foto/hasilnya ke
sesi Claude, program untuk fase itu disiapkan di folder ini.

| Fase | Di mana | Apa | Selesai kalau |
|---|---|---|---|
| 0 | — | Belanja; Arduino IDE + paket ESP32 + driver USB (lewati kalau sudah ada) | ESP32 muncul sebagai port COM di laptop |
| 1 | Meja | Program pertama ke ESP32 (lewati kalau sudah pernah) | Lampu biru di board berkedip |
| 2 | Meja, dekat jendela | Sambung GPS (4 kabel) | Layar menampilkan lokasi, satelit ≥ 6 |
| 3 | Meja | Sambung modul microSD (6 kabel), catat GPS ke file | File CSV terbaca di laptop |
| 4 | Motor (multimeter saja) | Ukur sensor bensin & aki **Jupiter Z1 dan Nuvo** | Angka & foto konektor dikirim; nilai resistor ditentukan |
| 5 | Meja | Rakit rangkaian pembaca tegangan di perfboard; uji pakai adaptor 12 V + potensiometer | Angka di layar = angka multimeter (selisih ≤ 2%) |
| 6 | Bengkel + motor | Charger USB dipasang; kotak, antena GPS, 2 kabel sinyal ke Jupiter | Satu perjalanan tercatat lengkap di microSD |
| 7 | Jalan | Uji P1–P6 (`docs/TELEMETRI_KENDARAAN_PLAN.md` bagian 1) | Semua kriteria lolos |
| 8 | Nuvo | Pindah, kalibrasi ulang bensin & konsumsi | Uji P2 & P5 lolos di Nuvo |
| 9 | — | (Opsional) PCB custom dari rangkaian yang sudah terbukti | — |

Fase 4 cukup multimeter — bisa dikerjakan sambil menunggu komponen datang.

## Sambungan kabel (tetap untuk semua fase)

| Modul | Pin modul | Pin ESP32 DevKit |
|---|---|---|
| GPS | VCC | 3V3 |
| | GND | GND |
| | TX | GPIO16 (RX2) |
| | RX | GPIO17 (TX2) |
| microSD | VCC | VIN (5 V dari USB) |
| | GND | GND |
| | CS | GPIO5 |
| | SCK | GPIO18 |
| | MOSI | GPIO23 |
| | MISO | GPIO19 |
| Sensor bensin (lewat rangkaian Fase 5) | — | GPIO34 |
| Tegangan aki (lewat rangkaian Fase 5) | — | GPIO35 |
| Cadangan analog | — | GPIO32 |
| Tombol (ke GND) | — | GPIO27 |

GPIO34/35/32 dipilih karena termasuk ADC1 — pin ADC2 tidak bisa dibaca saat WiFi menyala.
Jangan pakai GPIO0, 2, 12, 15 untuk sambungan baru: pin itu menentukan cara ESP32 menyala.

## Keselamatan

- Fase 1–5: hanya USB laptop dan adaptor 12 V. Aman.
- Di motor: **jangan menyentuh selang bensin, pompa bensin, atau kabel busi.** Kerja dengan kunci OFF.
- Sambung ke kabel motor **tanpa memotongnya** dan selalu lewat resistor 100 kΩ di ujung kabel motor.
- Kotak dipasang jauh dari knalpot, terikat kuat, tidak kena cipratan air langsung.
