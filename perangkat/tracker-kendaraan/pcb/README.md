# PCB pembawa modul — Lacos Tracker v0.1 (DRAF)

**Status: DRAF — jangan dipesan dulu.** Desain dimulai sebelum modul datang (keputusan pemilik
29 Okt 2026); dikunci setelah urutan pin modul yang dibeli dicocokkan.

Papan 2 lapis 100 × 70 mm yang menggantikan perfboard: ESP32 DevKit V1 30 pin, modul microSD, dan
modul GPS **ditancap ke header female** (bisa dicabut), ditambah 3 kanal input tegangan, terminal
sekrup untuk kabel dari motor, tombol, dan 4 lubang baut M3. GND dicor di kedua lapis; tidak ada
tembaga di bawah antena ESP32.

| File | Isi |
|---|---|
| `buat_pcb.py` | Membangun seluruh papan dari kode (posisi, net, label, cor GND, DRC, Gerber, gambar) |
| `rute.ses` | Hasil autorouter Freerouting untuk tata letak ini — dipakai ulang tanpa menjalankan Freerouting |
| `lacos-tracker-v0.1.kicad_pcb` | Papan jadi, bisa dibuka di KiCad 7+ |
| `keluaran/` (tidak di-commit) | Gerber zip, laporan DRC, gambar tinjauan |

```bash
python3 buat_pcb.py --ses rute.ses   # bangun ulang dengan rute yang ada (posisi pad tidak berubah)
python3 buat_pcb.py --tanpa-rute     # tata letak saja
python3 buat_pcb.py                  # rute baru: butuh alat/freerouting.jar (Freerouting 1.9.0) + Java
```

Rute baru wajib dibuat kalau **posisi pad** berubah (mis. urutan pin GPS/SD diganti). Label dan
teks tidak memengaruhi rute. Di sesi cloud 29 Okt, menjalankan Freerouting kedua kali diblokir
pengaman sesi (program unduhan dari luar) — rute ulang butuh izin pemilik, atau dijalankan di
laptop dengan KiCad + Freerouting.

## Yang dikunci setelah modul datang

1. **Urutan pin GPS & microSD** — `GPS_PINS`, `SD_PINS` di `buat_pcb.py`. Sementara: GPS
   `VCC RX TX GND` (GY-NEO6MV2), microSD `GND VCC MISO MOSI SCK CS` (modul SPI umum). Foto sisi modul
   yang ada tulisan pinnya.
2. **Badan modul tidak bertabrakan.** Modul berdiri ±8,5 mm di atas PCB; badan microSD & GPS menjorok
   ke kanan dari headernya. Ukur panjang & lebar kedua modul (mm) dan letak headernya.
3. **ESP32**: urutan pin cocok dengan tabel di bawah (DOIT DevKit V1), dan jarak baris diukur.

## ESP32: dua jarak baris

Board ESP32 30 pin di pasaran ada yang jarak barisnya 22,86 mm (0,9") dan 25,4 mm (1"). Baris kiri
satu; baris kanan punya **dua kolom lubang** (label `22,86` di atas kolom dalam, `25,4` di bawah kolom
luar), tersambung satu sama lain. **Solder header female 1×15 hanya di kolom yang cocok** dengan
board Anda.

Urutan pin (antena di atas, USB di bawah):
kiri `EN VP VN D34 D35 D32 D33 D25 D26 D27 D14 D12 D13 GND VIN`,
kanan `D23 D22 TX0 RX0 D21 D19 D18 D5 TX2 RX2 D4 D2 D15 GND 3V3`.

## Kanal input (BENSIN → D34, AKI → D35, CADANGAN → D32)

Per kanal: **R atas** (R1/R3/R5), **R bawah** (R2/R4/R6), kapasitor filter C1–C3, zener 3,3 V D1–D3
(garis di badan zener = kaki K, ke kotak bertanda K). Tidak ada jumper rentang: **satu PCB per motor,
nilai R bawah dipilih saat merakit** dari hasil ukur sensor (PCB dipesan minimal 5 lembar). Nilai
pasti dihitung Claude dari tab "Ukur sensor" di halaman panduan.

**R atas boleh dipasang di ujung kabel motor** (dibungkus selongsong bakar) dan di PCB diganti kawat:
kabel dari motor ke kotak lalu hanya membawa arus ±0,1 mA kalau tergencet. Nilainya tetap dipakai
dalam perhitungan.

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
| D1–D3 | Zener 3,3 V DO-35 (BZX55C3V3) | 3 | |
| SW1 | Tombol tactile 6 × 6 mm THT | 1 | |
| H1–H4 | Baut M3 + spacer | 4 | |

Listrik: ESP32 dialiri lewat colokan USB-nya (charger USB motor). VIN = 5 V ke microSD, 3V3 ke GPS.

## Saat memesan (sesudah dikunci)

JLCPCB / PCBWay: upload `keluaran/lacos-tracker-v0.1-gerber.zip`, 2 lapis, tebal 1,6 mm, 100 × 70 mm,
jumlah minimum (5), warna bebas. Lubang THT saja — tidak perlu jasa pasang komponen.
