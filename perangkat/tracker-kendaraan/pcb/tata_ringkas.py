"""
Tata letak ringkas 58 × 64 mm (±53% luas standar): rangkaian sama persis, tetapi modul microSD & GPS
ditancap di SISI BAWAH papan, headernya di bawah badan ESP32 (sisi atas di situ kosong — ESP32
melayang 8,5 mm di atas papan). Sisi atas: ESP32, lalu di kirinya terminal, 3 kanal, C4, tombol.

Harga: kotak lebih tinggi (modul di dua sisi, ±4,5 cm), modul bawah baru terlihat kalau papan dibalik,
header bawah disolder SEBELUM ESP32 ditancap. Spacer di sisi modul; di motor sisi modul menghadap ke atas
(antena GPS di punggung modul GPS menghadap langit). Garis bantu di lapis User.1 (badan ESP32, atas) dan User.2
(badan modul bawah + baut penyangga) hanya untuk gambar tinjauan, tidak ikut Gerber.
"""
import pcbnew

from papan import (ASAL, JARAK_A, JARAK_B, KANAL, KANAL_P, LABEL_TERMINAL, VERSI, ESP_KIRI, GPS_PINS, NET_GPS, NET_SD, SD_PINS,
                   kanan_ke, kiri_ke, titik)

NAMA = 'compact'                 # akhiran nama file (dibaca JLCPCB, jadi bahasa Inggris)
LEBAR, TINGGI = 58.0, 64.0
ESP_X, ESP_Y = 28.6, 10.0        # pin 1 baris kiri (3V3)
# Header modul di sisi bawah, 7,46 mm kiri dari kolom dalam ESP32: lajur sinyal lewat di celahnya.
SD_X, SD_Y = 44.0, 15.08
GPS_X, GPS_Y = 44.0, 45.52
# Badan modul dari foto & deskripsi penjual (29 Okt): (panjang, lebar, jarak deretan pin ke tepi), mm.
# Header di tepi pendek, di tengah. GPS GY-GPS6MV2 25 × 35; microSD "MicroSD Card Adapter" 42 × 24.
SD_BADAN, GPS_BADAN = (42.0, 24.0, 2.0), (35.0, 25.0, 2.2)
KANAL_X, KANAL_Y = 13.8, (10.5, 22.0, 33.5)
TERM_X, TERM_Y = 5.0, 10.5       # pin 1 terminal (GND), pin berikutnya ke bawah, lubang kabel ke kiri
TOMBOL_XY = (14.0, 47.5)
C_TAHAN_XY = (3.6, 46.5)         # pad + C4; pad - 5 mm ke kanan
LUBANG = [(3.5, 3.5), (54.5, 3.5), (3.5, 61.0), (54.5, 61.0)]
R_PENYANGGA = 3.2                # spacer M3 heksagonal 5,5 mm (sudut ke sudut 6,4), 20 mm, di sisi modul


def _baris(r):
    return ESP_Y + 2.54 * (r - 1)


def bangun(P):
    b = P.b
    P.tepi(LEBAR, TINGGI)

    n = len(ESP_KIRI)
    P.esp32(ESP_X, ESP_Y)
    A, B = ESP_X + JARAK_A, ESP_X + JARAK_B
    P.teks('22.86', A, ESP_Y - 2.6, 0.8)
    P.teks('25.4', B + 2.9, _baris(5), 0.8, sudut=90)
    # Di bawah badan ESP32 hanya muat satu baris (badan sampai y=60, lubang baut di kedua ujung)
    P.teks('ESP32 USB this side', ESP_X + JARAK_B / 2, 62.0, 1.0)
    P.teks('ANTENNA u.FL', ESP_X + JARAK_B / 2, 1.6, 0.9)
    P.teks('microSD + GPS on bottom', 40.0, 3.8, 0.9)
    # Badan ESP32 DevKitC (54,4 × 27,9 mm) — garis bantu
    tengah = ESP_Y + 2.54 * (n - 1) / 2
    P.kotak(ESP_X - 1.25, tengah - 27.2, B + 1.25, tengah + 27.2, pcbnew.User_1)

    # microSD & GPS di sisi bawah; badan modul ke kiri header (dilihat dari atas)
    for ref, nilai, pins, peta, x, y, badan, nama in (('J3', 'modul microSD', SD_PINS, NET_SD, SD_X, SD_Y, SD_BADAN, 'microSD'),
                                                       ('J4', 'modul GPS', GPS_PINS, NET_GPS, GPS_X, GPS_Y, GPS_BADAN, 'GPS')):
        P.modul(ref, nilai, pins, peta, x, y, bawah=True)
        P.teks(nama, x - 2.0, y - 2.6, 1.0, lapis=pcbnew.B_SilkS)
        tengah = y + 2.54 * (len(pins) - 1) / 2
        P.kotak(x + badan[2] - badan[0], tengah - badan[1] / 2, x + badan[2], tengah + badan[1] / 2, pcbnew.User_2)

    for k in range(len(KANAL)):
        P.kanal(k, KANAL_X, KANAL_Y[k])

    P.c_tahan(*C_TAHAN_XY)
    P.teks('C4 optional', C_TAHAN_XY[0] + 2.5, C_TAHAN_XY[1] + 6.7, 0.8)

    # Terminal sekrup di tepi kiri; label tegak di antara badan terminal dan kanal
    P.terminal(TERM_X, TERM_Y, -90)
    for i, nm in enumerate(LABEL_TERMINAL):
        P.teks(nm, TERM_X + 6.4, TERM_Y + 5.08 * i, 0.9, sudut=90)

    P.tombol(*TOMBOL_XY)
    P.lubang(LUBANG)
    for x, y in LUBANG:
        P.lingkaran(x, y, R_PENYANGGA, pcbnew.User_2)

    # Tanpa nama perusahaan (pemilik 29 Okt). Order JLCPCB memakai "Remove Mark": tanpa tempat nomor order.
    P.teks(f'GPS TRACKER {VERSI}', 16.5, 61.6, 1.2, tebal=0.2)
    P.teks(f'GPS TRACKER {VERSI} compact', 28.0, 3.4, 1.2, lapis=pcbnew.B_SilkS)

    # Referensi R/C/D mendatar, satu baris di bawah kanalnya. C4 cukup label "C4 optional".
    P.rapikan_sablon()
    for f in b.GetFootprints():
        r = f.Reference()
        ref = r.GetText()
        if ref[0] in 'JSH':
            continue
        if ref == 'C4':
            r.SetVisible(False)
            continue
        nomor = int(ref[1:])
        k = (nomor - 1) // 2 if ref[0] == 'R' else nomor - 1
        r.SetTextAngleDegrees(-f.GetOrientationDegrees())   # sudut teks relatif terhadap footprint
        r.SetPosition(titik(pcbnew.ToMM(f.GetPosition().x) - ASAL[0], KANAL_Y[k] + 7.2))


# ── Rute manual ──────────────────────────────────────────────────────────
# Rancangan lajur:
#   kiri ESP32 (sisi atas): ADC F.Cu di lajur x=25,65/26,4/27,15 antara dioda dan J1; bus +3V3 katoda
#     dioda di B.Cu x=25,65; IN ke terminal F.Cu di lajur x=8,5/9,5 (di bawah badan terminal).
#   bawah badan ESP32: +3V3 ke GPS F.Cu x=31,2; +5V ke microSD & C4 B.Cu x=31,5 dan y=55,72.
#   antara header modul (x=44) dan kolom dalam ESP32 (x=51,46): lajur F.Cu x=46/47,25/48,5 dipakai dua
#     kali (SPI di atas, UART di bawah); MOSI di B.Cu.
#   tombol: kolom luar ESP32 → tepi kanan → bawah ujung header → tombol, F.Cu.
def daftar_rute():
    A, B = ESP_X + JARAK_A, ESP_X + JARAK_B
    R = []
    for r, net in ((kanan_ke('GND'), 'GND'), (kanan_ke('23'), 'SD_MOSI'), (kanan_ke('GND', 1), 'GND'), (kanan_ke('19'), 'SD_MISO'),
                   (kanan_ke('18'), 'SD_SCK'), (kanan_ke('5'), 'SD_CS'), (kanan_ke('17'), 'GPS_RX'), (kanan_ke('16'), 'GPS_TX'),
                   (kanan_ke('4'), 'TOMBOL')):
        R.append((net, 'F', [(A, _baris(r)), (B, _baris(r))]))
    sd = {n: SD_Y + 2.54 * i for i, n in enumerate(SD_PINS)}
    gp = {n: GPS_Y + 2.54 * i for i, n in enumerate(GPS_PINS)}
    y = lambda nama: _baris(kanan_ke(nama))
    # microSD: pin modul 3 baris di atas pin ESP32-nya → tangga; lajur paling kanan untuk yang paling atas
    R.append(('SD_MISO', 'F', [(A, y('19')), (48.5, y('19')), (48.5, sd['MISO']), (SD_X, sd['MISO'])]))
    R.append(('SD_SCK', 'F', [(A, y('18')), (47.25, y('18')), (47.25, sd['SCK']), (SD_X, sd['SCK'])]))
    R.append(('SD_CS', 'F', [(A, y('5')), (46.0, y('5')), (46.0, sd['CS']), (SD_X, sd['CS'])]))
    R.append(('SD_MOSI', 'B', [(A, y('23')), (47.25, y('23')), (47.25, sd['MOSI']), (SD_X, sd['MOSI'])]))
    # GPS: TX2 (17) ESP32 → RX GPS, RX2 (16) ESP32 ← TX GPS
    R.append(('GPS_RX', 'F', [(A, y('17')), (46.0, y('17')), (46.0, gp['RX']), (GPS_X, gp['RX'])]))
    R.append(('GPS_TX', 'F', [(A, y('16')), (47.25, y('16')), (47.25, gp['TX']), (GPS_X, gp['TX'])]))
    # +3V3: ke kanan (F.Cu) turun di bawah badan ESP32 ke VCC GPS; ke kiri (B.Cu) jadi bus katoda dioda
    y3 = _baris(kiri_ke('3V3'))
    # x=31,2: cor GND masih muat di antara jalur ini dan pad GND J1 (thermal dari kanan juga)
    R.append(('+3V3', 'F', [(ESP_X, y3), (31.2, y3), (31.2, gp['VCC']), (GPS_X, gp['VCC'])]))
    x_bus = 25.65
    kat = [KANAL_Y[k] + KANAL_P for k in range(3)]
    R.append(('+3V3', 'B', [(ESP_X, y3), (x_bus, y3), (x_bus, kat[2])]))
    for yk in kat[:2]:
        R.append(('+3V3', 'B', [(KANAL_X + 10.5, yk), (x_bus, yk)]))
    R.append(('+3V3', 'B', [(KANAL_X + 10.5, kat[2]), (x_bus, kat[2])]))
    # +5V (B.Cu): pin 5V kiri bawah → naik di bawah badan ESP32 → VCC microSD; ke kiri → C4
    y5 = _baris(kiri_ke('5V'))
    R.append(('+5V', 'B', [(ESP_X, y5), (31.5, y5), (31.5, sd['VCC']), (SD_X, sd['VCC'])]))
    R.append(('+5V', 'B', [(ESP_X, y5), (C_TAHAN_XY[0], y5), C_TAHAN_XY]))
    # Baris ADC tiap kanal (R atas, R bawah, C, anoda dioda), lalu ke J1 lewat lajur:
    # BENSIN (kanal teratas) lajur paling kanan, CAD (terbawah) paling kiri — tidak ada yang bersilangan.
    for k, (nama, pin) in enumerate(KANAL):
        yk = KANAL_Y[k]
        x_lajur = {'BENSIN': 27.15, 'AKI': 26.4, 'CAD': 25.65}[nama]
        y_pin = _baris(kiri_ke(pin))
        R.append((f'ADC_{nama}', 'F', [(KANAL_X, yk), (KANAL_X + 10.5, yk), (x_lajur, yk), (x_lajur, y_pin), (ESP_X, y_pin)]))
    # IN dari kaki bawah R atas ke terminal (F.Cu): BENSIN lurus, AKI lajur x=9,5, CAD lajur x=8,5
    for k, (nama, _) in enumerate(KANAL):
        y_r = KANAL_Y[k] + KANAL_P
        y_term = TERM_Y + 5.08 * (k + 1)
        if abs(y_r - y_term) < 1e-6:
            R.append((f'IN_{nama}', 'F', [(KANAL_X, y_r), (TERM_X, y_term)]))
        else:
            x_lajur = {'AKI': 9.5, 'CAD': 8.5}[nama]
            R.append((f'IN_{nama}', 'F', [(KANAL_X, y_r), (x_lajur, y_r), (x_lajur, y_term), (TERM_X, y_term)]))
    # Tombol → GPIO4: kolom luar → tepi kanan → di bawah ujung header ESP32 → tombol (F.Cu)
    y4 = _baris(kanan_ke('4'))
    tx, ty = TOMBOL_XY
    R.append(('TOMBOL', 'F', [TOMBOL_XY, (tx + 6.5, ty)]))
    R.append(('TOMBOL', 'F', [(B, y4), (55.8, y4), (55.8, 57.5), (22.3, 57.5), (22.3, ty), (tx + 6.5, ty)]))
    return R


def via_gnd():
    """Via penjahit GND: menyambung potongan cor yang dikurung jalur panjang (lajur ADC/IN di kiri,
    +3V3/+5V di bawah badan ESP32, lajur sinyal di kanan)."""
    return [(36.0, 12.5), (37.0, 30.0), (37.0, 50.0), (11.0, 43.0), (56.6, 30.0)]
