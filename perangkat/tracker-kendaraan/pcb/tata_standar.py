"""
Tata letak standar 100 × 70 mm: semua modul di sisi atas, badan microSD & GPS ke kanan headernya.
Paling mudah dirakit, diukur, dan diperbaiki.
"""
import pcbnew

from papan import (JARAK_A, JARAK_B, KANAL, KANAL_P, VERSI, ESP_KIRI, GPS_PINS, NET_GPS, NET_SD, SD_PINS,
                   ASAL, kanan_ke, kiri_ke, mm, titik)

NAMA = ''                        # akhiran nama file (standar = tanpa akhiran)
LEBAR, TINGGI = 100.0, 70.0
ESP_X, ESP_Y = 10.0, 6.0         # pin 1 baris kiri (3V3)
SD_X, SD_Y = 46.0, 6.0
GPS_X, GPS_Y = 46.0, 34.0
# ESP32 38 pin panjang → kanal turun ke bawah header.
KANAL_X0, KANAL_Y, KANAL_DX = 40.0, 57.5, 15.0
TERM_X, TERM_Y = 95.0, 66.0      # pin 1 terminal (GND), pin berikutnya ke atas
TOMBOL_XY = (84.0, 37.5)         # di atas terminal (courtyard), di kanan badan GPS
LUBANG = [(3.5, 3.5), (96.5, 3.5), (3.5, 66.5), (96.5, 44.0)]
C_TAHAN_XY = (92.0, 20.0)        # kapasitor penahan daya +5V (pad +), pad - 5 mm ke kanan


def bangun(P):
    b = P.b
    P.tepi(LEBAR, TINGGI)

    n = len(ESP_KIRI)
    P.esp32(ESP_X, ESP_Y)
    # Dua kolom kanan: label di atas kolom dalam, di bawah kolom luar (berjarak 2,54 mm, tidak muat berdampingan).
    P.teks('22,86', ESP_X + JARAK_A, ESP_Y - 2.6, 0.8)
    P.teks('25,4', ESP_X + JARAK_B, ESP_Y + 2.54 * (n - 1) + 2.6, 0.8)
    P.teks('ESP32 DevKitC V4 38 pin', ESP_X + JARAK_B / 2, ESP_Y + 2.54 * (n + 0.6), 1.0)
    P.teks('USB', ESP_X + JARAK_B / 2, ESP_Y + 2.54 * (n + 1.7), 1.0)
    P.teks('ANTENA u.FL', ESP_X + JARAK_B / 2, 1.4, 0.9)
    # WROOM-32U tidak punya antena PCB (antena luar lewat u.FL) → tidak perlu area bebas tembaga.

    # microSD & GPS: header 1xN, pin 1 di atas, badan modul ke kanan
    P.modul('J3', 'modul microSD', SD_PINS, NET_SD, SD_X, SD_Y)
    P.teks('microSD', SD_X + 2.2, SD_Y - 2.4, 1.0, rata='kiri')
    P.modul('J4', 'modul GPS', GPS_PINS, NET_GPS, GPS_X, GPS_Y)
    P.teks('GPS', GPS_X + 2.2, GPS_Y - 2.4, 1.0, rata='kiri')

    for k in range(len(KANAL)):
        P.kanal(k, KANAL_X0 + KANAL_DX * k, KANAL_Y)

    P.c_tahan(*C_TAHAN_XY)
    P.teks('C4 opsional', C_TAHAN_XY[0] + 2.5, C_TAHAN_XY[1] + 6.4, 0.8)

    # Terminal sekrup di tepi kanan, lubang kabel menghadap keluar
    P.terminal(TERM_X, TERM_Y, 90)
    for i, n in enumerate(['GND', 'BENSIN', 'AKI', 'CAD']):
        P.teks(n, TERM_X - 6.4, TERM_Y - 5.08 * i, 0.9, rata='kanan')

    P.tombol(*TOMBOL_XY)
    P.lubang(LUBANG)

    P.teks(f'LACOS TRACKER {VERSI}', 60.0, 68.4, 1.2, tebal=0.2)
    P.teks(f'LACOS TRACKER {VERSI}', 68.0, 28.0, 1.2, lapis=pcbnew.B_SilkS)
    P.teks('pcb pembawa modul', 68.0, 30.4, 1.0, lapis=pcbnew.B_SilkS)
    # Tempat nomor order JLCPCB (pilih "Specify a location" saat memesan): tidak dicetak di sisi depan.
    P.teks('JLCJLCJLCJLC', 68.0, 33.2, 1.0, lapis=pcbnew.B_SilkS)

    # Referensi R/C/D: satu baris di bawah kanalnya, tegak lurus dengan komponennya, supaya urutan solder
    # terbaca (R1 = R atas, R2 = R bawah).
    P.rapikan_sablon()
    for f in b.GetFootprints():
        r = f.Reference()
        ref = r.GetText()
        if ref[0] in 'JSH':
            continue
        if ref == 'C4':
            r.SetPosition(titik(C_TAHAN_XY[0] - 4.4, C_TAHAN_XY[1]))
            continue
        r.SetTextAngleDegrees(0)
        pos = f.GetPosition()
        r.SetPosition(pcbnew.VECTOR2I(pos.x, mm(ASAL[1] + KANAL_Y + 8.8)))


# ── Rute manual ──────────────────────────────────────────────────────────
# Tiap baris: (net, lapis, [titik...]) dalam mm papan. Ujung setiap rute WAJIB di tengah pad bernet sama
# (cek_rute). Semua ujung adalah pad THT; via hanya penjahit GND (via_gnd). Rancangan lajur:
#   F.Cu  sambungan pendek di sisi modul: kolom ESP32 kanan → microSD/GPS, +3V3, baris ADC kanal.
#   B.Cu  jalur panjang: ADC ke baris kiri ESP32 (lajur x=4,6/5,8/7,0), +5V, MOSI, tombol, IN ke terminal.
# Urutan lajur dipilih supaya tidak ada jalur satu lapis yang bersilangan (lihat README).
def _baris(r):
    return ESP_Y + 2.54 * (r - 1)


def daftar_rute():
    A, B = ESP_X + JARAK_A, ESP_X + JARAK_B
    R = []
    # Kolom kanan ESP32: dua kolom pilihan disambung per baris yang dipakai.
    for r, net in ((kanan_ke('GND'), 'GND'), (kanan_ke('23'), 'SD_MOSI'), (kanan_ke('GND', 1), 'GND'), (kanan_ke('19'), 'SD_MISO'),
                   (kanan_ke('18'), 'SD_SCK'), (kanan_ke('5'), 'SD_CS'), (kanan_ke('17'), 'GPS_RX'), (kanan_ke('16'), 'GPS_TX'),
                   (kanan_ke('4'), 'TOMBOL')):
        R.append((net, 'F', [(A, _baris(r)), (B, _baris(r))]))
    sd = {n: SD_Y + 2.54 * i for i, n in enumerate(SD_PINS)}
    gp = {n: GPS_Y + 2.54 * i for i, n in enumerate(GPS_PINS)}
    y = lambda nama: _baris(kanan_ke(nama))
    # microSD (F.Cu kecuali MOSI: urutan MISO/MOSI di modul terbalik dari ESP32 → MOSI di B.Cu)
    R.append(('SD_MISO', 'F', [(B, y('19')), (40.0, y('19')), (40.0, sd['MISO']), (SD_X, sd['MISO'])]))
    R.append(('SD_SCK', 'F', [(B, y('18')), (41.2, y('18')), (41.2, sd['SCK']), (SD_X, sd['SCK'])]))
    R.append(('SD_CS', 'F', [(B, y('5')), (42.4, y('5')), (42.4, sd['CS']), (SD_X, sd['CS'])]))
    R.append(('SD_MOSI', 'B', [(B, y('23')), (38.8, y('23')), (38.8, sd['MOSI']), (SD_X, sd['MOSI'])]))
    # GPS: TX2 (17) ESP32 → RX GPS, RX2 (16) ESP32 ← TX GPS
    R.append(('GPS_RX', 'F', [(B, y('17')), (39.2, y('17')), (39.2, gp['RX']), (GPS_X, gp['RX'])]))
    R.append(('GPS_TX', 'F', [(B, y('16')), (37.8, y('16')), (37.8, gp['TX']), (GPS_X, gp['TX'])]))
    # +3V3 (F.Cu): pin 3V3 kiri atas → memutari atas header ESP32 → turun di kanan header microSD/GPS →
    # VCC GPS → di antara kanal 1 & 2 → bus katoda dioda penjepit di bawah kanal.
    y_atas, x_turun, x_sela = 3.2, 48.5, 52.75
    y_bus = KANAL_Y + KANAL_P + 1.82
    kat = [(KANAL_X0 + KANAL_DX * k + 10.5, KANAL_Y + KANAL_P) for k in range(3)]
    R.append(('+3V3', 'F', [(ESP_X, _baris(kiri_ke('3V3'))), (ESP_X, y_atas), (x_turun, y_atas), (x_turun, KANAL_Y - 2.5),
                            (x_sela, KANAL_Y - 2.5), (x_sela, y_bus)]))
    R.append(('+3V3', 'F', [(x_turun, gp['VCC']), (GPS_X, gp['VCC'])]))
    R.append(('+3V3', 'F', [(kat[0][0], y_bus), (kat[2][0], y_bus)]))
    for kx, ky in kat:
        R.append(('+3V3', 'F', [(kx, ky), (kx, y_bus)]))
    # +5V (B.Cu): pin 5V kiri bawah → naik di tengah (di bawah badan ESP32) → atas → VCC microSD → C4
    R.append(('+5V', 'B', [(ESP_X, _baris(kiri_ke('5V'))), (21.0, _baris(kiri_ke('5V'))), (21.0, y_atas), (44.0, y_atas),
                           (44.0, sd['VCC']), (SD_X, sd['VCC'])]))
    R.append(('+5V', 'B', [(SD_X, sd['VCC']), (C_TAHAN_XY[0], sd['VCC']), C_TAHAN_XY]))
    # Baris ADC tiap kanal (R atas, R bawah, C, anoda dioda) di y = KANAL_Y
    for k in range(3):
        bx = KANAL_X0 + KANAL_DX * k
        R.append((f'ADC_{KANAL[k][0]}', 'F', [(bx, KANAL_Y), (bx + 10.5, KANAL_Y)]))
    # ADC → baris kiri ESP32 lewat B.Cu, di bawah ujung header lalu naik di tepi kiri:
    # CAD paling atas/dalam, BENSIN paling bawah/luar — tidak ada yang bersilangan.
    for k, (nama, pin) in enumerate(KANAL):
        bx = KANAL_X0 + KANAL_DX * k
        y_lajur = {'BENSIN': KANAL_Y - 1.7, 'AKI': KANAL_Y - 2.9, 'CAD': KANAL_Y - 4.1}[nama]
        # 1,9 mm dari pad J1: cor GND masih bisa menyentuh pad GND J1 dari kiri (thermal ≥ 2 sisi).
        x_lajur = {'BENSIN': 4.6, 'AKI': 5.8, 'CAD': 7.0}[nama]
        y_pin = _baris(kiri_ke(pin))
        R.append((f'ADC_{nama}', 'B', [(bx, KANAL_Y), (bx, y_lajur), (x_lajur, y_lajur), (x_lajur, y_pin), (ESP_X, y_pin)]))
    # IN dari kaki bawah R atas ke terminal, B.Cu: lajur CAD paling atas, BENSIN paling bawah
    for k, (nama, _) in enumerate(KANAL):
        bx = KANAL_X0 + KANAL_DX * k
        y_lajur = {'CAD': y_bus + 0.2, 'AKI': y_bus + 1.4, 'BENSIN': y_bus + 2.6}[nama]
        x_naik = {'CAD': 89.0, 'AKI': 90.2, 'BENSIN': 91.4}[nama]
        y_term = TERM_Y - 5.08 * {'BENSIN': 1, 'AKI': 2, 'CAD': 3}[nama]
        R.append((f'IN_{nama}', 'B', [(bx, KANAL_Y + KANAL_P), (bx, y_lajur), (x_naik, y_lajur), (x_naik, y_term), (TERM_X, y_term)]))
    # Tombol → GPIO4 (kolom kanan), B.Cu: ke kanan header GPS, lewat bawah badan GPS
    y4 = _baris(kanan_ke('4'))
    R.append(('TOMBOL', 'F', [TOMBOL_XY, (TOMBOL_XY[0] + 6.5, TOMBOL_XY[1])]))
    R.append(('TOMBOL', 'B', [(B, y4), (37.3, y4), (37.3, 44.5), (80.0, 44.5), (80.0, TOMBOL_XY[1]), TOMBOL_XY]))
    return R


def via_gnd():
    """Via penjahit GND (menyambung cor atas & bawah). Yang pertama wajib: lajur ADC di tepi kiri +
    deretan pin J1 mengurung sepotong cor GND bawah; tanpa via itu potongan tsb terhapus sebagai pulau
    dan pad GND J1 hanya tersambung dari satu sisi (DRC starved_thermal)."""
    return [(8.4, _baris(kiri_ke('GND'))), (27.0, 60.0), (65.0, 30.0), (85.0, 52.0)]
