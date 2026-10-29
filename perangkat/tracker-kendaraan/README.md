# Perakitan Tracker Kendaraan — panduan langkah demi langkah

> **DIHENTIKAN 29 Okt 2026 (keputusan pemilik)** — lihat `docs/TELEMETRI_KENDARAAN_PLAN.md`. Jangan
> dilanjutkan tanpa permintaan pemilik.

Untuk perakit yang bisa menyolder dan pernah memakai ESP32, tapi tidak mendesain rangkaian sendiri:
rangkaian, perhitungan, dan program disiapkan di sesi Claude; perakit menyolder, mengukur, dan menguji.
Desain lengkap (data, ERP, kriteria uji): `docs/TELEMETRI_KENDARAAN_PLAN.md`.

## Prinsipnya

1. **Langsung PCB custom, tanpa perfboard** (pemilik 29 Okt, tata ringkas 5,8 × 6,4 cm). PCB dikunci
   dari foto modul penjual (29 Okt) dan dipesan sebelum modul datang. Modul diuji di meja dengan kabel
   jumper (Fase 2–3) dan dicocokkan sekali lagi dengan fotonya; sensor bensin diukur (Fase 4) sambil
   menunggu PCB, karena hasil ukur hanya menentukan nilai resistor yang dipasang, bukan PCB-nya.
   Modul (ESP32, GPS, microSD) ditancap ke **header female yang disolder di PCB** — bisa dicabut
   untuk diganti, dan tidak goyang. **Kabel dupont hanya untuk uji di meja**: di motor getaran melepasnya.
2. **Fase 1–3 dan 5 di meja, dialiri USB laptop (5 V).** Tidak ada risiko apa pun ke motor maupun diri.
3. **Listrik dari motor lewat charger USB motor yang dipasang bengkel** (ambil dari kabel kontak,
   bersekring). Tracker cukup dicolok USB — tidak ada rangkaian daya yang dirakit sendiri.
4. **Yang disambung sendiri ke kabel motor hanya 2 kabel sinyal + massa**, masing-masing lewat resistor
   (±100 kΩ, nilainya per motor) yang dipasang di ujung kabel motor. Kalau kabel ke kotak tergencet atau
   korsleting, arusnya kecil sekali (±0,1 mA) — tidak bisa merusak motor.
5. **Kotak bisa dipindah antarmotor** (pemilik 29 Okt). Tiap motor punya kabel tetap: step-down 5 V +
   kabel 3 inti dari titik sambung (dengan R atas motor itu) yang berakhir di colokan GX12 4 pin. Kotak
   tracker identik: soket GX12 di dindingnya + kabel USB. Pindah = putar lepas GX12, cabut USB, lepas
   strap, pasang di motor lain, lalu "Pindahkan perangkat" di ERP. Kabel tetap per motor ±Rp110 ribu.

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
| ESP32 DevKitC V4 38 pin, modul **WROOM-32U** | 2 (1 cadangan) | CNC Store Bandung, varian "Board + Kabel" — antena luar lewat u.FL |
| Antena WiFi 2,4 GHz SMA + pigtail u.FL (IPEX) | 2 | toko yang sama; pastikan kabel pigtail ikut |
| Header female 2,54 mm 40 pin | 3 | "female header 1x40" — dipotong: ESP32 2× 1×19, microSD 1×6, GPS 1×4 |
| Terminal block sekrup 4 pin, pitch 5,08 mm | 2 | "terminal block 5.08mm 4 pin" — kabel dari motor ke PCB |
| Modul GPS GY-NEO6MV2 + antena keramik | 1 | "GPS NEO-6M GY-NEO6MV2" — pin `VCC RX TX GND`; cek ada baterai koin kecil di papan |
| Modul microSD SPI biru 42 × 24 mm | 2 (1 cadangan) | "micro SD card module SPI" — pin `GND VCC MISO MOSI SCK CS`, ada regulator 3,3 V; bukan versi mini/3.3V |
| Kartu microSD 8–32 GB | 1 | Merek jelas; diformat FAT32. Dipilih pemilik 29 Okt: SanDisk Ultra 16 GB (EAONLINE, garansi resmi) — hindari kartu yang jauh lebih murah dari toko resmi (palsu) |
| Paket resistor 1% (assortment) | 1 | "resistor kit 1% 1/4W" — nilai pasti dipilih dari paket sesudah Fase 4 |
| Kapasitor keramik 100 nF (104) | 10 | "kapasitor 104 100nF" |
| Tombol tactile 6 × 6 mm, kaki 4 (THT) | 3 | "push button 6x6 4 kaki" — SW1 (BUTTON) |
| Dioda Schottky BAT85 (atau BAT43) | 10 | "dioda BAT85" — penjepit ke 3,3 V, bukan zener (lihat `pcb/README.md`) |
| Elco 2200 µF 10 V, diameter ≤ 10 mm | 1 | opsional, penahan daya saat kunci OFF |
| Potensiometer 10 kΩ | 1 | untuk mensimulasikan sensor bensin di meja |
| Adaptor 12 V 1–2 A | 1 | adaptor CCTV/LED biasa — mensimulasikan aki di meja |
| Kabel jumper dupont female-female | 1 set | hanya untuk uji di meja |
| Kabel serabut 2–3 inti, 2 m | 1 | |
| Selongsong bakar (heat shrink), cable ties, lem tembak | secukupnya | |
| Kotak proyek plastik | 1 | "box project plastik" — dalam ±11×8×4 cm (PCB standar) atau ±7×7,5×4,5 cm (ringkas) |
| Konektor GX12 4 pin "4P-Complete" (soket + colokan) | 2 set | Innovtronic ±Rp11.000/set — satu set per motor |
| Strap velcro / pengikat kotak | 2 | kotak dilepas-pasang saat pindah motor |
| Rumah sekring inline + sekring 2 A (atau *fuse tap*) | 2 | "fuse holder inline" / "fuse tap" — dipasang di **pangkal** kabel step-down, di titik sambung ACC, bukan di PCB (lihat `pcb/README.md`) |
| Baut M3 + spacer kuningan 20 mm | 4 set | penyangga PCB di kotak, dibaut di sisi modul |
| Header male lurus 1×40, 2,54 mm | 1 | "pin header male 1x40" — GPS 1×4 + pengganti header siku modul microSD 1×6 (lihat `pcb/README.md`) |
| PCB dari JLCPCB | 5 lembar | dipesan sesudah Fase 2–4, lihat `pcb/README.md` |
| Modul step-down 12 V → 5 V USB kedap air (atau charger USB motor) | 1 | "step down 12v 5v 3a usb waterproof" — kotak hitam dicor resin berkabel (mis. merek CPT), bukan papan telanjang; keluaran 5 V (bukan 6 V); disembunyikan di bawah jok dekat kotak; **tanpa saklar** (saklar lupa ON = trip tidak tercatat), keluaran USB-A ≥ 2 A, input mulai ≤ 8 V (tahan saat starter). Bengkel menyambungnya **ke kabel kontak (ACC) + sekring 2 A**, bukan langsung ke aki. Bukan colokan pemantik mobil. Dipilih pemilik 29 Okt: DM (diymore) 15 W dual USB, 46 × 26 × 14 mm, My Aladin |

## Tahapan

Tiap fase punya tanda selesai. Jangan lanjut sebelum tanda selesainya tercapai — kirim foto/hasilnya ke
sesi Claude, program untuk fase itu disiapkan di folder ini.

| Fase | Di mana | Apa | Selesai kalau |
|---|---|---|---|
| 0 | — | Belanja; Arduino IDE + paket ESP32 + driver USB (lewati kalau sudah ada) | ESP32 muncul sebagai port COM di laptop |
| 1 | Meja | Program pertama ke ESP32 (lewati kalau sudah pernah; board "ESP32 Dev Module") | Lampu di board berkedip |
| 2 | Meja, dekat jendela | Sambung GPS (4 kabel jumper) | Layar menampilkan lokasi, satelit ≥ 6; modul cocok dengan foto penjual |
| 3 | Meja | Sambung modul microSD (6 kabel jumper), catat GPS ke file | File CSV terbaca di laptop; modul cocok dengan foto penjual (pin & ukuran) |
| 4 | Motor (multimeter saja) | Sambil menunggu PCB, ukur sensor bensin & aki **Jupiter Z1 dan Nuvo** | Angka & foto konektor dikirim; nilai resistor ditentukan |
| 5 | Meja | Rakit PCB; uji pakai adaptor 12 V + potensiometer | Angka di layar = angka multimeter (selisih ≤ 2%) |
| 6 | Bengkel + motor | Charger USB dipasang; kotak, antena GPS, 2 kabel sinyal ke Jupiter | Satu perjalanan tercatat lengkap di microSD |
| 7 | Jalan | Uji P1–P6 (`docs/TELEMETRI_KENDARAAN_PLAN.md` bagian 1) | Semua kriteria lolos |
| 8 | Nuvo | Pindah, kalibrasi ulang bensin & konsumsi | Uji P2 & P5 lolos di Nuvo |
| 9 | — | (Opsional) PCB terintegrasi: chip ESP32 & rangkaian daya langsung di papan | — |

Fase 4 cukup multimeter — bisa dikerjakan sambil menunggu komponen atau PCB datang.

## Sambungan kabel (tetap untuk semua fase)

| Modul | Pin modul | Pin ESP32 DevKit |
|---|---|---|
| GPS | VCC | 3V3 |
| | GND | GND |
| | TX | 16 (RX2) |
| | RX | 17 (TX2) |
| microSD | VCC | 5V (dari USB) |
| | GND | GND |
| | CS | 5 |
| | SCK | 18 |
| | MOSI | 23 |
| | MISO | 19 |
| Sensor bensin (lewat rangkaian Fase 5) | — | 34 |
| Tegangan aki (lewat rangkaian Fase 5) | — | 35 |
| Cadangan analog | — | 32 |
| Tombol (ke GND) | — | 4 |

Nama pin = tulisan di board ESP32 DevKitC V4 38 pin (antena u.FL di atas, USB di bawah).
34/35/32 dipilih karena termasuk ADC1 — pin ADC2 tidak bisa dibaca saat WiFi menyala.
Jangan sambung apa pun ke 0, 2, 12, 15 (menentukan cara ESP32 menyala), SD0–SD3, CMD, CLK (memori
flash di dalam modul), atau TX/RX (dipakai USB).

## Keselamatan

- Fase 1–5: hanya USB laptop dan adaptor 12 V. Aman.
- Di motor: **jangan menyentuh selang bensin, pompa bensin, atau kabel busi.** Kerja dengan kunci OFF.
- Sambung ke kabel motor **tanpa memotongnya** dan selalu lewat resistor 100 kΩ di ujung kabel motor.
  Konektor tusuk (T-tap / "kabel tusuk") menembus isolasi tanpa dikupas — boleh untuk uji di Jupiter
  karena mudah dilepas, tetapi ukurannya harus pas dengan kabel motor yang kecil, dan kena air & getaran
  bisa berkarat → pembacaan putus-putus. Pemasangan tetap (Nuvo): kupas "jendela" kecil tanpa memotong
  kabel, lilit & solder, tutup selongsong/isolasi karet; atau colokan paralel di konektor speedometer.
- Kotak dipasang jauh dari knalpot, terikat kuat, tidak kena cipratan air langsung.
