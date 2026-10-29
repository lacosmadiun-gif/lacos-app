# PCB pembawa modul — Lacos Tracker v0.1 (DRAF)

**Status: DRAF — jangan dipesan dulu.** Desain dimulai sebelum modul datang (keputusan pemilik
29 Okt 2026); dikunci setelah urutan pin modul yang dibeli dicocokkan.

Papan 2 lapis 100 × 70 mm yang menggantikan perfboard: ESP32 DevKit V1 30 pin, modul microSD, dan
modul GPS **ditancap ke header female** (bisa dicabut), ditambah 3 kanal input tegangan, terminal
sekrup untuk kabel dari motor, tombol, kapasitor penahan daya (opsional), dan 4 lubang baut M3. GND
dicor di kedua lapis; tidak ada tembaga di bawah antena ESP32.

| File | Isi |
|---|---|
| `buat_pcb.py` | Membangun seluruh papan dari kode: posisi, net, label, **rute manual** (`daftar_rute`), cor GND, pemeriksaan, Gerber, gambar |
| `lacos-tracker-v0.1.kicad_pcb` / `.kicad_pro` | Papan jadi + aturan desain, bisa dibuka di KiCad 7+ |
| `keluaran/` (tidak di-commit) | Gerber zip untuk JLCPCB, laporan DRC, gambar tinjauan |

```bash
python3 buat_pcb.py              # semua: tata letak, rute, cor GND, pemeriksaan, Gerber, gambar
python3 buat_pcb.py --tanpa-rute # tata letak saja
```

Hanya butuh KiCad 7 — **tanpa autorouter**. Jalur ditulis tangan di `daftar_rute()` dengan rencana
lajur (lihat komentar di sana) supaya tidak ada jalur satu lapis yang bersilangan. Skrip menolak papan
yang salah lewat empat pemeriksaan:

1. **Ujung rute** (`cek_rute`): tiap ujung jalur harus di tengah pad bernet sama, atau percabangan di
   jalur bernet sama. Menangkap salah koordinat dan salah urutan pin modul.
2. **Netlist maksud** (`cek_netlist`): isi tiap net dibandingkan dengan tabel yang ditulis per fungsi
   (VSPI 18/19/23/5, Serial2 16/17 bersilang, ADC1 34/35/32, …) — bukan diturunkan dari tabel yang sama.
3. **Konektivitas KiCad**: 0 sambungan terputus setelah cor GND.
4. **DRC KiCad**: 0 pelanggaran (celah, lebar, tepi papan, thermal GND) di luar peringatan konfigurasi
   pustaka.

Pemeriksaan 1 dan 2 diuji dengan sengaja merusak papan (TX/RX GPS ditukar, SCK diarahkan ke pad CS):
keduanya ditolak.

## Yang dikunci setelah modul datang

1. **Urutan pin GPS & microSD** — `GPS_PINS`, `SD_PINS` di `buat_pcb.py`. Sementara: GPS
   `VCC RX TX GND` (GY-NEO6MV2), microSD `GND VCC MISO MOSI SCK CS` (modul SPI umum). Foto sisi modul
   yang ada tulisan pinnya. Kalau berbeda, rute ke J3/J4 disesuaikan — pemeriksaan 1 & 2 menolak
   papan sampai cocok.
2. **Badan modul tidak bertabrakan.** Modul berdiri ±8,5 mm di atas PCB; badan microSD & GPS menjorok
   ke kanan dari headernya. Ukur panjang & lebar kedua modul (mm) dan letak headernya.
3. **ESP32**: urutan pin cocok dengan tabel di bawah (DOIT DevKit V1), dan jarak baris diukur.

## Saat ESP32 (clone CP2102) datang

Board yang dibeli: ESP32 DevKit 30 pin, USB CP2102, bukan original. CP2102 hanya untuk memprogram dari
laptop (driver CP210x Silicon Labs) dan tidak tersambung ke rangkaian PCB ini. Yang dicek:

1. Tulisan modul **ESP32-WROOM-32 / 32D / 32E**, bukan WROVER (GPIO16/17 dipakai PSRAM).
2. Urutan pin sama dengan PCB: kiri atas EN, kiri bawah VIN, kanan atas D23, kanan bawah 3V3. Ukur
   jarak baris (22,86 atau 25,4 mm).
3. Regulator 3,3 V tahan beban WiFi: jalankan program uji WiFi, ukur pin 3V3 — harus ≥ 3,2 V, tanpa
   restart (brownout). Regulator lemah sering ada di board clone.
4. Tegangan pin VIN saat dicolok USB (±4,7 V = ada dioda USB→VIN; ±5,0 V = tanpa dioda) — menentukan
   apakah C4 ikut menahan keluaran charger.
5. Upload macet di "Connecting…" → tahan tombol BOOT (rangkaian reset otomatis clone sering lemah).

## ESP32: dua jarak baris

Board ESP32 30 pin di pasaran ada yang jarak barisnya 22,86 mm (0,9") dan 25,4 mm (1"). Baris kiri
satu; baris kanan punya **dua kolom lubang** (label `22,86` di atas kolom dalam, `25,4` di bawah kolom
luar), tersambung satu sama lain. **Solder header female 1×15 hanya di kolom yang cocok** dengan
board Anda.

Urutan pin (antena di atas, USB di bawah):
kiri `EN VP VN D34 D35 D32 D33 D25 D26 D27 D14 D12 D13 GND VIN`,
kanan `D23 D22 TX0 RX0 D21 D19 D18 D5 TX2 RX2 D4 D2 D15 GND 3V3`.

## Kanal input (BENSIN → D34, AKI → D35, CADANGAN → D32)

Per kanal: **R atas** (R1/R3/R5), **R bawah** (R2/R4/R6), kapasitor filter C1–C3, dan **dioda
penjepit Schottky** D1–D3 dari pin ADC ke +3V3 (garis di badan dioda = kaki K, ke kotak bertanda K).
Tidak ada jumper rentang: **satu PCB per motor, nilai R bawah dipilih saat merakit** dari hasil ukur
sensor (PCB dipesan minimal 5 lembar). Nilai pasti dihitung Claude dari tab "Ukur sensor" di halaman
panduan.

**R atas untuk AKI WAJIB dipasang di ujung kabel motor** (di titik sambung, dibungkus selongsong
bakar), dan di PCB posisi R3 diganti kawat. Kalau R atas di PCB, kabel dari motor ke kotak membawa
tegangan aki tanpa pembatas: tergencet ke rangka = korsleting. Untuk BENSIN dan CADANGAN dianjurkan
sama. Pilih salah satu tempat — jangan dua-duanya, nilai pembagi jadi salah.

## Daftar komponen (BOM)

| Ref | Barang | Jml | Catatan |
|---|---|---|---|
| J1 | Header female 1×15, 2,54 mm | 1 | baris kiri ESP32 |
| J2 | Header female 1×15, 2,54 mm | 1 | baris kanan ESP32 — kolom 22,86 ATAU 25,4 |
| J3 | Header female 1×6, 2,54 mm | 1 | modul microSD |
| J4 | Header female 1×4, 2,54 mm | 1 | modul GPS (jumlah pin dikunci setelah modul datang) |
| J5 | Terminal sekrup 4 pin, pitch 5,08 mm | 1 | GND, BENSIN, AKI, CAD dari motor |
| R1–R6 | Resistor 1/4 W 1% | 6 | nilai dari hasil ukur |
| C1–C3 | Kapasitor keramik, kaki 5 mm | 3 | 100 nF; lebih besar kalau sinyal berdenyut |
| D1–D3 | Dioda Schottky DO-35: BAT85 (atau BAT43) | 3 | penjepit ke +3V3 — bukan zener |
| C4 | Elco 2200 µF 10 V, kaki 5 mm, diameter ≤ 10 mm | 1 | opsional, lihat temuan 5 |
| SW1 | Tombol tactile 6 × 6 mm THT | 1 | |
| H1–H4 | Baut M3 + spacer | 4 | |

Listrik: ESP32 dialiri lewat colokan USB-nya (charger USB motor). VIN = 5 V ke microSD dan C4,
3V3 ke GPS dan katoda dioda penjepit.

## Temuan saat menelusuri logika rangkaian (29 Okt 2026)

**Sudah diperbaiki di papan ini**

1. **Zener 3,3 V ke GND diganti Schottky ke +3V3.** Zener bertegangan rendah sudah bocor beberapa µA
   jauh di bawah 3,3 V. Lewat R atas 100 kΩ, kebocoran 5 µA = ±65 mV di pin ADC (±3%), berubah dengan
   suhu di bawah jok. Schottky ke +3V3 hampir tidak bocor pada 2 V dan baru menjepit di ±3,5 V; arusnya
   dibatasi R atas (±0,4 mA pada lonjakan 40 V).
2. **R atas yang kakinya ke terminal dipindah ke bawah**, supaya semua pad ADC sekanal satu baris dan
   jalur IN ke terminal tidak memotong kanal lain.
3. **Pad GND GPS terkurung jalur +3V3** (cor GND hanya menyentuh satu sisi). Jalur +3V3 ke GPS
   dipindah ke lapis bawah.
4. **Dua kaki tombol** yang tersambung di dalam tombol tetap diberi jalur — tanpa itu KiCad
   menganggap net TOMBOL putus.
5. **Kapasitor penahan daya C4 (opsional).** Tracker mati mendadak saat kunci OFF; kalau sedang menulis,
   bukan hanya baris terakhir yang hilang — tabel FAT kartu bisa rusak. 2200 µF memberi ±20 ms
   (ESP32 ±60–80 mA tanpa WiFi) untuk menutup file. Pemicunya ada tanpa komponen tambahan: AKI diambil
   dari kabel kontak (ACC), jadi tegangannya jatuh lebih dulu saat kunci OFF; firmware memantaunya.
   Pasang kalau uji P6 menemukan kartu rusak.

**Diperiksa saat menghitung resistor (sesudah hasil ukur)**

6. **Rentang ADC ESP32 ±0,15–2,45 V** (atenuasi 11 dB). Pembacaan di bawah ±0,15 V tidak terbaca.
   Kalau sinyal sensor di satu ujung (tangki penuh/kosong) mendekati 0 V, R bawah dipilih supaya
   ujung itu tetap ≥ 0,2 V di pin — atau rentang 5,5 V tanpa pembagi.
7. **Mode rasio butuh tegangan yang sama dengan yang memberi makan meter bensin.** Ambil AKI dari kabel
   catu meter (konektor speedometer), bukan dari aki langsung — jatuh tegangan kunci kontak & sekring
   (±0,1–0,3 V) menggeser rasio ±2%.

**Diperhatikan saat merakit & memasang**

8. **ESP32 terbalik 180° = 5 V masuk ke pin GPIO.** Sisi ANTENA di atas, USB di bawah, sesuai tulisan
   di PCB.
9. **Board ESP32 harus bermodul WROOM-32, bukan WROVER**: di WROVER, GPIO16/17 (GPS) dipakai PSRAM.
   Lihat tulisan di kaleng modulnya (daftar cek clone di atas).
10. **GND terminal tetap disambung** walau USB sudah membawa GND: charger USB berisolasi tidak menyambung
    GND keluaran ke rangka, dan pembacaan sensor butuh acuan yang sama dengan motor.
11. **Modul GPS dengan baterai cadangan** (bukan kapasitor kecil): tracker mati setiap kunci OFF, dan
    tanpa cadangan tiap trip mulai dengan pencarian satelit dari nol (±30 dtk–beberapa menit tanpa posisi
    & jam).

**Logika sistem (firmware & pemasangan)**

12. **Starter motor memutus tracker.** Saat starter, tegangan aki turun (±8–10 V) dan charger USB bisa
    mati sesaat → ESP32 restart → satu perjalanan terpecah dua. Firmware menggabungkan trip yang
    terpisah < 1 menit; C4 juga membantu.
13. **WiFi dari kotak di bawah jok bisa tidak sampai.** Antena PCB ESP32 dikelilingi rangka & mesin.
    Uji kekuatan sinyal (RSSI) di tempat parkir kantor sebelum mengandalkan kirim otomatis; kalau lemah,
    pakai board ESP32 berantena luar (modul WROOM-32U + antena u.FL).
14. **Tanpa RTC, jam berasal dari GPS** (dan NTP saat di WiFi kantor). Modul GPS dengan baterai
    cadangan mengirim jam beberapa detik setelah hidup; trip tanpa jam sama sekali ditandai firmware.
15. **Menyimpang dari rancangan sistem: kirim saat masuk area kantor.** Versi ini hidup hanya saat kunci
    ON. Trip yang selesai sebelumnya terkirim saat motor masuk WiFi kantor, tetapi trip yang BERAKHIR di
    kantor baru terkirim saat kunci ON berikutnya di kantor. **Diputuskan pemilik 29 Okt: jeda itu
    diterima** — PCB tanpa cadangan daya. Cadangan daya (±30–60 dtk sesudah kunci OFF) baru dipertimbangkan
    di revisi berikutnya, dan hanya berguna kalau uji P7 (sinyal di parkiran) bagus.

## Yang sudah dan belum terbukti (29 Okt 2026)

Terbukti di atas kertas: sambungan papan = maksud rangkaian (cek_netlist), 0 terputus, 0 pelanggaran
DRC, sesuai batas produksi JLCPCB. **Belum terbukti**: program (belum ditulis), modul asli (pin & ukuran),
ketelitian bensin & jarak, ketahanan di motor — dibuktikan lewat Fase 2–7 di halaman panduan.

## Memesan di JLCPCB (sesudah dikunci)

File Gerber dibuat dengan setelan panduan KiCad dari JLCPCB (ekstensi Protel, tanpa X2/atribut netlist,
sablon dipotong solder mask, drill Excellon mm desimal). Papan juga diperiksa terhadap batas produksi
mereka: jalur 0,5 mm (batas 0,127), celah 0,25 mm (batas 0,127), bor terkecil 0,8 mm, cincin tembaga
terkecil 0,35 mm, tulisan sablon ≥ 1 mm dengan garis ≥ 0,16 mm.

Selama `TERKUNCI = False` di `buat_pcb.py`, nama zip memuat `DRAF` — boleh di-upload untuk melihat
pratinjau & harga, **jangan dibayar**. Sesudah dikunci: `TERKUNCI = True`, jalankan ulang, upload
`keluaran/lacos-tracker-v0.1-gerber.zip`.

Di halaman order (jlcpcb.com → Order now → Add gerber file):

| Pilihan | Isi | Catatan |
|---|---|---|
| Base Material | FR-4 | |
| Layers | 2 | |
| Dimensions | 100 × 70 mm | terisi otomatis dari Gerber; masuk kelas harga termurah (≤ 100 × 100 mm) |
| PCB Qty | 5 | minimum; cukup untuk Jupiter, Nuvo, dan cadangan |
| Delivery Format | Single PCB | |
| PCB Thickness | 1.6 mm | |
| PCB Color | Green | paling murah & cepat; warna lain bisa menambah hari |
| Silkscreen | White | |
| Surface Finish | HASL (with lead) atau LeadFree HASL | dua-duanya mudah disolder tangan |
| Outer Copper Weight | 1 oz | |
| Via Covering | Tented | papan ini tanpa via |
| Mark on PCB | **Specify a location** | nomor order dicetak di tulisan `JLCJLCJLCJLC` di sisi bawah, bukan di tengah sisi depan |
| Electrical Test | Flying Probe Fully Test | |
| Gold fingers, Castellated holes, Edge plating | No | |
| PCB Assembly, Stencil | tidak | komponen THT, disolder sendiri |

Ongkos kirim ke Indonesia sering lebih mahal dari PCB-nya, dan paket bisa kena bea masuk & pajak
impor. Cek pratinjau Gerber di halaman order (Gerber Viewer) sebelum bayar: dua kolom lubang ESP32
kanan, terminal di tepi kanan, tulisan terbaca.
