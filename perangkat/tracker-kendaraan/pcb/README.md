# PCB pembawa modul — GPS Tracker v0.1 (dikunci)

**Status: DIKUNCI 29 Okt 2026 dari foto penjual** (lihat "Dikunci dari foto penjual") — tata **ringkas**
siap dipesan ke JLCPCB sebelum modul datang (kupon membuat PCB gratis, ongkir UPS $9,88). **Pemilik memilih
tata ringkas dan langsung PCB tanpa perfboard (29 Okt)** — standar tetap dibangun sebagai cadangan.
Hasil ukur sensor bensin (Fase 4) tidak mengubah PCB — hanya nilai resistor & kapasitor yang dipasang. ESP32 = **DevKitC V4 38 pin,
modul WROOM-32U** (antena luar u.FL), dipilih pemilik 29 Okt.

Papan 2 lapis: ESP32, modul microSD, dan modul GPS **ditancap ke header
female** (bisa dicabut), ditambah 3 kanal input tegangan, terminal sekrup untuk kabel dari motor,
tombol, kapasitor penahan daya (opsional), dan 4 lubang baut M3. GND dicor di kedua lapis. Ada **dua
tata letak dengan rangkaian yang sama persis** — pilih satu sesudah ruang di bawah jok diukur:

| | Standar | Ringkas |
|---|---|---|
| Papan | 100 × 70 mm | 58 × 64 mm (53% luas standar) |
| Modul microSD & GPS | sisi atas, di kanan ESP32 | **sisi bawah**, headernya di bawah badan ESP32 |
| Kotak (dalam, perkiraan) | ±11 × 8 × 4 cm | ±7 × 7,5 × 4,5 cm |
| Spacer baut | bebas | 20 mm, di sisi modul (modul GPS + antenanya ±17 mm dari papan) |
| Merakit & memeriksa | semua terlihat dari atas | modul bawah baru terlihat kalau papan dibalik |
| Harga JLCPCB | sama (keduanya ≤ 10 × 10 cm) | sama |

| File | Isi |
|---|---|
| `buat_pcb.py` | Perintah: rute, cor GND, empat pemeriksaan, Gerber, gambar — untuk kedua tata letak |
| `papan.py` | Bagian bersama: urutan pin, net, batas JLCPCB, pembangun komponen, **netlist yang seharusnya** |
| `tata_standar.py`, `tata_ringkas.py` | Posisi, label, dan **rute manual** (`daftar_rute`) tiap tata letak |
| `gps-tracker-v0.1.kicad_pcb`, `gps-tracker-v0.1-compact.kicad_pcb` (+ `.kicad_pro`) | Papan jadi (standar, ringkas), bisa dibuka di KiCad 7+ |
| `keluaran/` (tidak di-commit) | Gerber zip untuk JLCPCB, laporan DRC, gambar tinjauan `tinjau[-compact]-atas/bawah.svg` |

```bash
python3 buat_pcb.py              # kedua tata letak: tata letak, rute, cor GND, pemeriksaan, Gerber, gambar
python3 buat_pcb.py ringkas      # satu tata letak saja (standar | ringkas)
python3 buat_pcb.py --tanpa-rute # tata letak saja
```

Hanya butuh KiCad 7 — **tanpa autorouter**. Jalur ditulis tangan di `daftar_rute()` dengan rencana
lajur (lihat komentar di sana) supaya tidak ada jalur satu lapis yang bersilangan. Skrip menolak papan
yang salah lewat empat pemeriksaan, sama untuk kedua tata letak:

1. **Ujung rute** (`cek_rute`): tiap ujung jalur harus di tengah pad bernet sama, atau percabangan di
   jalur bernet sama. Menangkap salah koordinat dan salah urutan pin modul.
2. **Netlist maksud** (`cek_netlist`): isi tiap net dibandingkan dengan tabel yang ditulis per fungsi
   (VSPI 18/19/23/5, Serial2 16/17 bersilang, ADC1 34/35/32, …) — bukan diturunkan dari tabel yang sama.
   Satu tabel untuk kedua tata letak: rangkaiannya terbukti identik.
3. **Konektivitas KiCad**: 0 sambungan terputus setelah cor GND.
4. **DRC KiCad**: 0 pelanggaran (celah, lebar, tepi papan, thermal GND, sablon, courtyard) di luar
   peringatan konfigurasi pustaka.

Pemeriksaan 1 dan 2 diuji dengan sengaja merusak papan (TX/RX GPS ditukar, SCK diarahkan ke pad CS,
RX GPS diarahkan ke pad TX di tata ringkas): semuanya ditolak. Saat generator dipecah jadi dua tata
letak, papan standar dibuktikan identik dengan sebelumnya (posisi & net tiap pad, jalur, via, teks).

## Dikunci dari foto penjual (29 Okt 2026)

Dari foto jelas kedua sisi modul (CNC Store) dan deskripsinya:

| Modul | Yang terbaca di foto | Akibatnya di papan |
|---|---|---|
| microSD "MicroSD Card Adapter" (MH) | 42 × 24 mm, header 6 pin di tengah tepi pendek, urutan `CS SCK MOSI MISO VCC GND`, **header siku (90°)** terpasang | cocok dengan `SD_PINS` **asal header siku diganti header lurus** dengan kaki keluar di sisi TANPA komponen (sisi bertulisan "MicroSD Card Adapter") |
| GPS GY-GPS6MV2 (NEO-6M) | 25 × 35 mm, 4 lubang di tengah tepi pendek tanpa header, urutan `GND TX RX VCC` (dibaca dari sisi komponen, lubang di bawah), **antena keramik ditempel di punggung modul**, baterai cadangan ada | cocok dengan `GPS_PINS` **asal kaki header keluar di sisi KOMPONEN** — antena tetap di punggung, menjauhi papan |
| ESP32 DevKitC V4 WROOM-32U | urutan sablon sama dengan tabel di bawah (foto pemilik) | papan menyediakan kedua jarak baris |

Diperiksa di papan ringkas: badan modul (garis User.2) tidak menyentuh spacer 20 mm di keempat sudut —
celah microSD 2,7 mm, GPS 4,5 mm; antarbadan 3,4 mm. **Kalau header modul dipasang terbalik, urutan pin
ikut terbalik** — modul tidak bisa ditancap dengan badan di tempatnya. Saat modul datang tetap
dicocokkan sekali dengan foto (penjual kadang mengirim revisi lain); kalau beda, beri tahu Claude
sebelum menyolder header.

## Saat ESP32 (clone, DevKitC V4 WROOM-32U) datang

Chip USB-nya (CP2102 atau CH340) hanya untuk memprogram dari laptop dan tidak tersambung ke rangkaian
PCB ini. Yang dicek:

1. Tulisan di kaleng modul **ESP32-WROOM-32U** (bukan WROVER: GPIO16/17 dipakai PSRAM). Tidak ada
   antena zig-zag di modul; ada colokan u.FL kecil.
2. Urutan pin sama dengan PCB: kiri atas **3V3**, kiri bawah **5V**, kanan atas **GND**, kanan bawah
   **CLK**. Ukur jarak baris (22,86 atau 25,4 mm).
3. **Antena terpasang sebelum WiFi dinyalakan.** Tanpa antena sinyalnya nyaris nol, dan pemancar
   bekerja tanpa beban.
4. Regulator 3,3 V tahan beban WiFi: jalankan program uji WiFi, ukur pin 3V3 — harus ≥ 3,2 V, tanpa
   restart (brownout). Regulator lemah sering ada di board clone.
5. Tegangan pin 5V saat dicolok USB (±4,7 V = ada dioda USB→5V; ±5,0 V = tanpa dioda) — menentukan
   apakah C4 ikut menahan keluaran charger.
6. Upload macet di "Connecting…" → tahan tombol BOOT (rangkaian reset otomatis clone sering lemah).

## ESP32: dua jarak baris

Board ESP32 38 pin di pasaran ada yang jarak barisnya 25,4 mm (1", DevKitC asli) dan 22,86 mm (0,9").
Baris kiri satu; baris kanan punya **dua kolom lubang** (label `22.86` di atas kolom dalam, `25.4` di
bawah/samping kolom luar), tersambung satu sama lain. **Solder header female 1×19 hanya di kolom yang
cocok** dengan board Anda.

Urutan pin (antena u.FL di atas, USB di bawah):
kiri `3V3 EN VP VN 34 35 32 33 25 26 27 14 12 GND 13 SD2 SD3 CMD 5V`,
kanan `GND 23 22 TX RX 21 GND 19 18 5 17 16 4 0 2 15 SD1 SD0 CLK`.

Yang dipakai: 34/35/32 (kanal ADC1), 23/19/18/5 (microSD, VSPI), 17/16 (GPS, Serial2), 4 (tombol),
3V3, 5V, GND. Pin flash `SD0–SD3 CMD CLK`, pin strapping `0 2 12 15`, dan `TX RX` (USB) tidak
tersambung ke apa pun di PCB.

## Tulisan di papan

Bahasa Inggris dan tanpa nama perusahaan (pemilik 29 Okt), juga nama file Gerber (`gps-tracker-v0.1…`):

| Di papan | Artinya |
|---|---|
| `FUEL` | sensor bensin (kanal 1, GPIO34) |
| `BATT` | tegangan aki (kanal 2, GPIO35) |
| `AUX` | kanal cadangan (GPIO32) |
| `BUTTON` | tombol (GPIO4) |
| `C4 optional` | kapasitor penahan daya, boleh tidak dipasang |
| `22.86` / `25.4` | kolom header kanan ESP32 sesuai jarak baris board |
| `microSD + GPS on bottom` | (ringkas) header modul ada di sisi bawah |

## Kanal input (BENSIN → GPIO34, AKI → GPIO35, CADANGAN → GPIO32)

Per kanal: **R atas** (R1/R3/R5), **R bawah** (R2/R4/R6), kapasitor filter C1–C3, dan **dioda
penjepit Schottky** D1–D3 dari pin ADC ke +3V3 (garis di badan dioda = kaki K, ke kotak bertanda K).
**Kotak bisa dipindah antarmotor (keputusan pemilik 29 Okt):** semua kotak dirakit sama — **R bawah
satu nilai untuk semua**, posisi **R1 dan R3 (R atas) diganti kawat**. R atas dipasang di **kabel tetap
tiap motor**, di titik sambung, dan nilainya dipilih per motor dari hasil ukur sensor, sehingga rentang
sensor tiap motor jatuh di rentang baca ADC. Faktor pembagi tiap kendaraan dicatat di kalibrasi ERP
(ERP menyimpan pembacaan mentah). Nilai pasti dihitung Claude dari tab "Ukur sensor" di halaman panduan.

**R atas di ujung kabel motor itu juga pengaman:** kalau R atas di PCB, kabel dari motor ke kotak
membawa tegangan aki tanpa pembatas — tergencet ke rangka = korsleting. Dengan R atas di titik
sambung, kabel itu hanya membawa arus ±0,1 mA. Pilih salah satu tempat — jangan dua-duanya, nilai
pembagi jadi salah.

**Sambungan kotak ↔ motor: GX12 4 pin** (konektor "aviasi" bulat, dikunci putar, sepasang ±Rp11.000).
Soket (kaki jantan) dibaut di dinding kotak, disolder ke terminal J5; colokan (lubang betina) di ujung
kabel motor. Urutan pin 1 GND, 2 FUEL, 3 BATT, 4 AUX — sama dengan J5. GX12 tidak kedap air: letakkan
sambungannya di ruang bawah jok, jangan di tempat kena cipratan. Cabut-pasang dengan kunci OFF.

## Daftar komponen (BOM)

| Ref | Barang | Jml | Catatan |
|---|---|---|---|
| J1 | Header female 1×19, 2,54 mm | 1 | baris kiri ESP32 |
| J2 | Header female 1×19, 2,54 mm | 1 | baris kanan ESP32 — kolom 22,86 ATAU 25,4 |
| J3 | Header female 1×6, 2,54 mm | 1 | modul microSD (ringkas: di sisi bawah) |
| J4 | Header female 1×4, 2,54 mm | 1 | modul GPS (ringkas: di sisi bawah) |
| J5 | Terminal sekrup 4 pin, pitch 5,08 mm | 1 | GND, BENSIN, AKI, CAD dari motor |
| R1–R6 | Resistor 1/4 W 1% | 6 | nilai dari hasil ukur |
| C1–C3 | Kapasitor keramik, kaki 5 mm | 3 | 100 nF; lebih besar kalau sinyal berdenyut |
| D1–D3 | Dioda Schottky DO-35: BAT85 (atau BAT43) | 3 | penjepit ke +3V3 — bukan zener |
| C4 | Elco 2200 µF 10 V, kaki 5 mm, diameter ≤ 10 mm | 1 | opsional, lihat temuan 5 |
| SW1 | Tombol tactile 6 × 6 mm THT | 1 | |
| H1–H4 | Baut M3 + spacer kuningan 20 mm | 4 | ringkas: spacer di sisi modul |
| — | Header male lurus 1×40, 2,54 mm | 1 | GPS 1×4 + pengganti header siku microSD 1×6 |

Header female dibeli 1×40 lalu dipotong (2× 19 + 6 + 4 = 48 pin → 2 batang).

**Sekring tidak di PCB, dan memang tidak boleh.** Sekring melindungi KABEL, jadi dipasang di pangkal
kabel baru — di titik sambung ACC, sebelum step-down. Sekring di ujung kabel (di PCB) membiarkan seluruh
kabel dari motor ke kotak tanpa pengaman: tergencet ke rangka = korsleting yang hanya diputus sekring
utama motor (10–15 A) atau kabelnya terbakar. PCB ini juga tidak dilewati 12 V: listrik masuk lewat USB
ESP32 (5 V dari step-down), dan FUEL/BATT dibatasi R atas di titik sambung (±0,1 mA).

Listrik: ESP32 dialiri lewat colokan USB-nya (charger USB motor). Pin 5V ke microSD dan C4, 3V3 ke
GPS dan katoda dioda penjepit.

## Tata letak ringkas — yang berbeda

- Header female J3/J4 **disolder di sisi bawah** (kaki menembus ke atas, disolder dari sisi atas di
  bawah badan ESP32 — sebelum ESP32 ditancap). Labelnya di sablon bawah; tancapkan modul dengan
  mencocokkan tulisan pin di modul dengan label itu — badan modul menutupi garis "badan" di gambar bawah.
- **Header di modul** (male, lurus): microSD — cabut header siku bawaan (potong plastiknya, lepas kaki
  satu per satu dengan solder + penyedot), pasang header lurus dengan kaki keluar di sisi TANPA
  komponen. GPS — kaki keluar di sisi KOMPONEN (sisi chip NEO-6M), antena keramik tetap di punggung.
- **Antena GPS menghadap langit.** Spacer dibaut di sisi modul, jadi saat di motor **sisi modul
  menghadap ke atas** (kotak dipasang dengan dasarnya menghadap jok); antena di punggung modul GPS
  menjauhi papan, menghadap ke atas.
- Kabel motor masuk dari tepi kiri, USB ESP32 di tepi bawah, antena WiFi dari atas. Sisi ESP32
  ±16 mm tinggi (C4 tegak 2200 µF ±20 mm — pilih yang pendek atau rebahkan kalau kotaknya mepet).

## Temuan saat menelusuri logika rangkaian (29 Okt 2026)

**Sudah diperbaiki di papan ini**

1. **Zener 3,3 V ke GND diganti Schottky ke +3V3.** Zener bertegangan rendah sudah bocor beberapa µA
   jauh di bawah 3,3 V. Lewat R atas 100 kΩ, kebocoran 5 µA = ±65 mV di pin ADC (±3%), berubah dengan
   suhu di bawah jok. Schottky ke +3V3 hampir tidak bocor pada 2 V dan baru menjepit di ±3,5 V; arusnya
   dibatasi R atas (±0,4 mA pada lonjakan 40 V).
2. **R atas yang kakinya ke terminal dipindah ke bawah**, supaya semua pad ADC sekanal satu baris dan
   jalur IN ke terminal tidak memotong kanal lain.
3. **Pad GND ESP32 tersambung ke cor hanya dari satu sisi** (DRC "starved thermal"). Standar: lajur ADC
   di tepi kiri mengurung cor bawah → via penjahit GND di sebelahnya. Ringkas: jalur +3V3 terlalu dekat
   pad GND J1 → digeser supaya cor masuk dari kanan juga.
4. **Dua kaki tombol** yang tersambung di dalam tombol tetap diberi jalur — tanpa itu KiCad
   menganggap net TOMBOL putus.
5. **Kapasitor penahan daya C4 (opsional).** Tracker mati mendadak saat kunci OFF; kalau sedang menulis,
   bukan hanya baris terakhir yang hilang — tabel FAT kartu bisa rusak. 2200 µF memberi ±20 ms
   (ESP32 ±60–80 mA tanpa WiFi) untuk menutup file. Pemicunya ada tanpa komponen tambahan: AKI diambil
   dari kabel kontak (ACC), jadi tegangannya jatuh lebih dulu saat kunci OFF; firmware memantaunya.
   Pasang kalau uji P6 menemukan kartu rusak.
6. **Tombol pindah dari GPIO27 (30 pin) ke GPIO4** saat ganti ke board 38 pin: dekat Serial2 di kolom
   kanan sehingga jalurnya tidak menyilang lajur ADC; bukan pin strapping, punya pull-up internal.

**Diperiksa saat menghitung resistor (sesudah hasil ukur)**

7. **Rentang ADC ESP32 ±0,15–2,45 V** (atenuasi 11 dB). Pembacaan di bawah ±0,15 V tidak terbaca.
   Kalau sinyal sensor di satu ujung (tangki penuh/kosong) mendekati 0 V, R bawah dipilih supaya
   ujung itu tetap ≥ 0,2 V di pin — atau rentang 5,5 V tanpa pembagi.
8. **Mode rasio butuh tegangan yang sama dengan yang memberi makan meter bensin.** Ambil AKI dari kabel
   catu meter (konektor speedometer), bukan dari aki langsung — jatuh tegangan kunci kontak & sekring
   (±0,1–0,3 V) menggeser rasio ±2%.

**Diperhatikan saat merakit & memasang**

9. **ESP32 terbalik 180° = pin 5V board masuk lubang GND: USB terhubung singkat.** Sisi antena u.FL ke
   tulisan `ANTENNA u.FL`, USB ke `ESP32 USB this side` (ringkas) / `USB` (standar).
10. **Board ESP32 harus bermodul WROOM-32U, bukan WROVER**: di WROVER, GPIO16/17 (GPS) dipakai PSRAM.
11. **GND terminal tetap disambung** walau USB sudah membawa GND: charger USB berisolasi tidak menyambung
    GND keluaran ke rangka, dan pembacaan sensor butuh acuan yang sama dengan motor.
12. **Modul GPS dengan baterai cadangan** (bukan kapasitor kecil): tracker mati setiap kunci OFF, dan
    tanpa cadangan tiap trip mulai dengan pencarian satelit dari nol (±30 dtk–beberapa menit tanpa posisi
    & jam). Cek di GY-NEO6MV2 yang datang.

**Logika sistem (firmware & pemasangan)**

13. **Starter motor memutus tracker.** Saat starter, tegangan aki turun (±8–10 V) dan charger USB bisa
    mati sesaat → ESP32 restart → satu perjalanan terpecah dua. Firmware menggabungkan trip yang
    terpisah < 1 menit; C4 juga membantu.
14. **WiFi dari kotak di bawah jok bisa tidak sampai** — rangka & mesin mengelilingi antena. Karena itu
    dipilih WROOM-32U + antena SMA di dinding kotak (pemilik 29 Okt). Tetap uji kekuatan sinyal (P7)
    sebelum mengandalkan kirim otomatis.
15. **Tanpa RTC, jam berasal dari GPS** (dan NTP saat di WiFi kantor). Modul GPS dengan baterai
    cadangan mengirim jam beberapa detik setelah hidup; trip tanpa jam sama sekali ditandai firmware.
16. **Menyimpang dari rancangan sistem: kirim saat masuk area kantor.** Versi ini hidup hanya saat kunci
    ON. Trip yang selesai sebelumnya terkirim saat motor masuk WiFi kantor, tetapi trip yang BERAKHIR di
    kantor baru terkirim saat kunci ON berikutnya di kantor. **Diputuskan pemilik 29 Okt: jeda itu
    diterima** — PCB tanpa cadangan daya. Cadangan daya (±30–60 dtk sesudah kunci OFF) baru dipertimbangkan
    di revisi berikutnya, dan hanya berguna kalau uji P7 (sinyal di parkiran) bagus.

## Yang sudah dan belum terbukti (29 Okt 2026)

Terbukti di atas kertas, untuk kedua tata letak: sambungan papan = maksud rangkaian (cek_netlist),
0 terputus, 0 pelanggaran DRC, sesuai batas produksi JLCPCB. **Belum terbukti**: program (belum
ditulis), modul asli (pin & ukuran), ketelitian bensin & jarak, ketahanan di motor — dibuktikan lewat
Fase 2–7 di halaman panduan.

## Memesan di JLCPCB (sesudah dikunci)

File Gerber dibuat dengan setelan panduan KiCad dari JLCPCB (ekstensi Protel, tanpa X2/atribut netlist,
sablon dipotong solder mask, drill Excellon mm desimal). Papan juga diperiksa terhadap batas produksi
mereka: jalur 0,5 mm (batas 0,127), celah 0,25 mm (batas 0,127), via penjahit GND 0,8 mm dengan bor
0,4 mm (batas bor 0,3), tulisan sablon ≥ 1 mm dengan garis ≥ 0,16 mm.

`TERKUNCI = True` di `papan.py` (29 Okt): upload `keluaran/gps-tracker-v0.1-compact-gerber.zip`
(ringkas) atau `keluaran/gps-tracker-v0.1-gerber.zip` (standar). Kalau papan diubah, kembalikan ke
`False` dulu — nama zip memuat `DRAF` supaya versi yang belum dicek tidak terpesan.

Di halaman order (jlcpcb.com → Order now → Add gerber file):

| Pilihan | Isi | Catatan |
|---|---|---|
| Base Material | FR-4 | |
| Layers | 2 | |
| Dimensions | 100 × 70 atau 58 × 64 mm | terisi otomatis dari Gerber; keduanya kelas harga termurah (≤ 100 × 100 mm) |
| PCB Qty | 5 | minimum; cukup untuk Jupiter, Nuvo, dan cadangan |
| Delivery Format | Single PCB | |
| PCB Thickness | 1.6 mm | |
| PCB Color | Green | jalur tembaga masih terlihat di bawah lapisan hijau — memudahkan menelusuri sambungan; hitam menutupinya |
| Silkscreen | White | |
| Surface Finish | HASL (with lead) atau LeadFree HASL | dua-duanya mudah disolder tangan |
| Outer Copper Weight | 1 oz | |
| Via Covering | **Tented** | gratis; via hanya penjahit GND (4–5 buah). Pilihan lain (Plugged, Epoxy Filled) menambah ±$16 |
| Mark on PCB | **Remove Mark** (tampilan order Okt 2026, tanpa biaya) | papan tidak punya tempat nomor order (`JLCJLCJLCJLC`); kalau pilihan ini kelak berbayar, tambahkan tulisan itu di sisi bawah dan pilih "Specify a location" |
| Electrical Test | Flying Probe Fully Test | |
| Kurir | bandingkan semua pilihan di Shipping Estimate | DDP = pajak impor sudah termasuk; kurir murah sering DAP (bea ditagih saat sampai) |
| Gold fingers, Castellated holes, Edge plating | No | |
| PCB Assembly, Stencil | tidak | komponen THT, disolder sendiri |

Ongkos kirim ke Indonesia sering lebih mahal dari PCB-nya, dan paket bisa kena bea masuk & pajak
impor. Cek pratinjau Gerber di halaman order (Gerber Viewer) sebelum bayar: dua kolom lubang ESP32
kanan, terminal di tepi papan, tulisan terbaca (ringkas: label microSD/GPS di sisi bawah).
