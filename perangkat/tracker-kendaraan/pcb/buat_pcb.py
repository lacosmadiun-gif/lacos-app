#!/usr/bin/env python3
"""
PCB pembawa modul tracker kendaraan — v0.1 (DRAF, belum untuk dipesan).

Membangun papan 2 lapis dari kode: ESP32 DevKit V1 30 pin, modul microSD, modul GPS (semuanya
ditancap ke header female), 3 kanal input tegangan (sensor bensin, aki, cadangan), terminal sekrup,
tombol, kapasitor penahan daya (opsional), 4 lubang M3. Jalur dirutekan MANUAL di RUTE (tanpa
autorouter), GND dicor di kedua lapis.

    python3 buat_pcb.py              # tata letak + rute + cor GND + DRC + Gerber + gambar
    python3 buat_pcb.py --tanpa-rute # tata letak saja

Butuh: KiCad 7 (modul python pcbnew + kicad-cli + footprint bawaan).

YANG DIKUNCI SETELAH MODUL DATANG (lihat README.md di folder ini):
  - URUTAN PIN GPS & microSD (GPS_PINS, SD_PINS) — beda per penjual. Kalau berubah, RUTE ke J3/J4
    ikut disesuaikan (cek_rute() menolak rute yang ujungnya tidak di pad bernet sama).
  - Jarak baris ESP32: papan menyediakan dua (22,86 & 25,4 mm); cukup solder satu.
  - Badan modul tidak menabrak (posisi header).
"""
import os
import shutil
import subprocess
import sys
import zipfile

import pcbnew

VERSI = 'v0.1'
# True setelah urutan pin GPS/microSD & ukuran modul dicocokkan dengan modul yang dibeli.
# Selama False, nama zip memuat "DRAF" supaya tidak terpesan tidak sengaja.
TERKUNCI = False
SINI = os.path.dirname(os.path.abspath(__file__))
KELUAR = os.path.join(SINI, 'keluaran')
FP = '/usr/share/kicad/footprints'

# ── Urutan pin modul (dari pin 1 = paling atas di papan) ─────────────────
# Sementara: urutan modul yang paling umum. WAJIB dicocokkan dengan tulisan di modul yang dibeli.
GPS_PINS = ['VCC', 'RX', 'TX', 'GND']                      # GY-NEO6MV2 umum
SD_PINS = ['GND', 'VCC', 'MISO', 'MOSI', 'SCK', 'CS']      # modul microSD SPI umum (Catalex)

# Urutan pin ESP32 DevKit V1 30 pin (DOIT), antena di atas, USB di bawah.
ESP_KIRI = ['EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'D13', 'GND', 'VIN']
ESP_KANAN = ['D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'TX2', 'RX2', 'D4', 'D2', 'D15', 'GND', '3V3']

# Pin ESP32 → net. Sama dengan tabel Sambungan di panduan.
NET_ESP = {
    'D34': 'ADC_BENSIN', 'D35': 'ADC_AKI', 'D32': 'ADC_CAD', 'D27': 'TOMBOL',
    'GND': 'GND', 'VIN': '+5V', '3V3': '+3V3',
    'D23': 'SD_MOSI', 'D19': 'SD_MISO', 'D18': 'SD_SCK', 'D5': 'SD_CS',
    'TX2': 'GPS_RX', 'RX2': 'GPS_TX',
}
NET_GPS = {'VCC': '+3V3', 'GND': 'GND', 'TX': 'GPS_TX', 'RX': 'GPS_RX'}
NET_SD = {'VCC': '+5V', 'GND': 'GND', 'MISO': 'SD_MISO', 'MOSI': 'SD_MOSI', 'SCK': 'SD_SCK', 'CS': 'SD_CS'}
KANAL = [('BENSIN', 'D34'), ('AKI', 'D35'), ('CAD', 'D32')]
NAMA_KANAL = {'BENSIN': 'BENSIN', 'AKI': 'AKI', 'CAD': 'CADANGAN'}

# ── Ukuran papan & posisi (mm, titik asal = pojok kiri atas papan) ───────
LEBAR, TINGGI = 100.0, 70.0
ASAL = (100.0, 100.0)            # geser di kanvas KiCad supaya koordinat positif
ESP_X, ESP_Y = 10.0, 10.0        # pin 1 baris kiri (EN)
JARAK_A, JARAK_B = 22.86, 25.40  # dua pilihan jarak baris ESP32
SD_X, SD_Y = 46.0, 8.0
GPS_X, GPS_Y = 46.0, 36.0
KANAL_X0, KANAL_Y, KANAL_DX = 40.0, 54.0, 15.0
TERM_X, TERM_Y = 95.0, 66.0      # pin 1 terminal (GND), pin berikutnya ke atas
TOMBOL_XY = (84.0, 32.0)
LUBANG = [(3.5, 3.5), (96.5, 3.5), (3.5, 66.5), (96.5, 44.0)]
C_TAHAN_XY = (92.0, 20.0)        # kapasitor penahan daya +5V (pad +), pad - 5 mm ke kanan

# JLCPCB: tulisan sablon minimal 1 mm, garis minimal 0,153 mm — lebih kecil bisa tidak terbaca.
SABLON_MIN, SABLON_GARIS = 1.0, 0.16
LEBAR_JALUR = 0.5
CELAH = 0.25
VIA_D, VIA_BOR = 0.8, 0.4


def mm(v):
    return pcbnew.FromMM(v)


def titik(x, y):
    return pcbnew.VECTOR2I(mm(ASAL[0] + x), mm(ASAL[1] + y))


class Papan:
    def __init__(self):
        self.b = pcbnew.BOARD()
        self.b.SetCopperLayerCount(2)
        self.nets = {}
        ds = self.b.GetDesignSettings()
        ds.m_TrackMinWidth = mm(0.25)
        ds.m_MinClearance = mm(0.2)
        ds.m_ViasMinSize = mm(0.6)
        ds.m_MinThroughDrill = mm(0.3)
        nc = ds.m_NetSettings.m_DefaultNetClass
        nc.SetTrackWidth(mm(LEBAR_JALUR))
        nc.SetClearance(mm(CELAH))
        nc.SetViaDiameter(mm(VIA_D))
        nc.SetViaDrill(mm(VIA_BOR))

    def net(self, nama):
        if nama not in self.nets:
            n = pcbnew.NETINFO_ITEM(self.b, nama)
            self.b.Add(n)
            self.nets[nama] = n
        return self.nets[nama]

    def fp(self, lib, nama, ref, nilai, x, y, sudut=0.0):
        f = pcbnew.FootprintLoad(os.path.join(FP, lib + '.pretty'), nama)
        if f is None:
            raise SystemExit(f'footprint tidak ada: {lib}:{nama}')
        f.SetFPID(pcbnew.LIB_ID(lib, nama))
        f.SetReference(ref)
        f.SetValue(nilai)
        f.SetPosition(titik(x, y))
        f.SetOrientationDegrees(sudut)
        self.b.Add(f)
        return f

    def pasang_net(self, f, peta):
        for p in f.Pads():
            n = peta.get(p.GetNumber())
            if n:
                p.SetNet(self.net(n))

    def teks(self, isi, x, y, ukuran=1.0, lapis=pcbnew.F_SilkS, rata=None, sudut=0.0, tebal=None):
        t = pcbnew.PCB_TEXT(self.b)
        t.SetText(isi)
        t.SetPosition(titik(x, y))
        t.SetLayer(lapis)
        ukuran = max(ukuran, SABLON_MIN)
        t.SetTextSize(pcbnew.VECTOR2I(mm(ukuran), mm(ukuran)))
        t.SetTextThickness(mm(max(SABLON_GARIS, tebal or ukuran * 0.15)))
        if rata == 'kiri':
            t.SetHorizJustify(pcbnew.GR_TEXT_H_ALIGN_LEFT)
        elif rata == 'kanan':
            t.SetHorizJustify(pcbnew.GR_TEXT_H_ALIGN_RIGHT)
        if lapis == pcbnew.B_SilkS:
            t.SetMirrored(True)
        t.SetTextAngleDegrees(sudut)
        self.b.Add(t)

    def garis(self, x1, y1, x2, y2, lapis=pcbnew.F_SilkS, lebar=0.15):
        s = pcbnew.PCB_SHAPE(self.b)
        s.SetShape(pcbnew.SHAPE_T_SEGMENT)
        s.SetStart(titik(x1, y1))
        s.SetEnd(titik(x2, y2))
        s.SetLayer(lapis)
        s.SetWidth(mm(lebar))
        self.b.Add(s)

    def kotak(self, x1, y1, x2, y2, lapis, lebar=0.15):
        for a, b, c, d in ((x1, y1, x2, y1), (x2, y1, x2, y2), (x2, y2, x1, y2), (x1, y2, x1, y1)):
            self.garis(a, b, c, d, lapis, lebar)

    def zona(self, lapis, nama_net, x1, y1, x2, y2, prioritas=0):
        z = pcbnew.ZONE(self.b)
        z.SetLayer(lapis)
        z.SetNet(self.net(nama_net))
        z.SetAssignedPriority(prioritas)
        z.SetLocalClearance(mm(0.4))
        z.SetMinThickness(mm(0.3))
        z.SetThermalReliefGap(mm(0.4))
        z.SetThermalReliefSpokeWidth(mm(0.5))
        z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
        o = z.Outline()
        o.NewOutline()
        for x, y in ((x1, y1), (x2, y1), (x2, y2), (x1, y2)):
            o.Append(mm(ASAL[0] + x), mm(ASAL[1] + y))
        self.b.Add(z)
        return z

    def larangan(self, x1, y1, x2, y2, nama):
        """Area tanpa tembaga (antena ESP32 tidak boleh di atas tembaga)."""
        z = pcbnew.ZONE(self.b)
        z.SetIsRuleArea(True)
        z.SetZoneName(nama)
        z.SetDoNotAllowCopperPour(True)
        z.SetDoNotAllowTracks(True)
        z.SetDoNotAllowVias(True)
        z.SetDoNotAllowPads(False)
        z.SetDoNotAllowFootprints(False)
        ls = pcbnew.LSET()
        ls.AddLayer(pcbnew.F_Cu)
        ls.AddLayer(pcbnew.B_Cu)
        z.SetLayerSet(ls)
        o = z.Outline()
        o.NewOutline()
        for x, y in ((x1, y1), (x2, y1), (x2, y2), (x1, y2)):
            o.Append(mm(ASAL[0] + x), mm(ASAL[1] + y))
        self.b.Add(z)


def bangun():
    P = Papan()
    b = P.b

    # Tepi papan
    s = pcbnew.PCB_SHAPE(b)
    s.SetShape(pcbnew.SHAPE_T_RECT)
    s.SetStart(titik(0, 0))
    s.SetEnd(titik(LEBAR, TINGGI))
    s.SetLayer(pcbnew.Edge_Cuts)
    s.SetWidth(mm(0.1))
    b.Add(s)

    # ── ESP32: baris kiri 1x15, baris kanan 2x15 (kolom luar 25,4 mm, kolom dalam 22,86 mm) ──
    kiri = P.fp('Connector_PinSocket_2.54mm', 'PinSocket_1x15_P2.54mm_Vertical', 'J1', 'ESP32 kiri', ESP_X, ESP_Y)
    P.pasang_net(kiri, {str(i + 1): NET_ESP.get(n) for i, n in enumerate(ESP_KIRI)})
    # Footprint 2x15: pin ganjil di x=0 (kolom 25,4), pin genap di x=-2,54 (kolom 22,86).
    kanan = P.fp('Connector_PinSocket_2.54mm', 'PinSocket_2x15_P2.54mm_Vertical', 'J2', 'ESP32 kanan (pilih kolom)', ESP_X + JARAK_B, ESP_Y)
    peta = {}
    for i, n in enumerate(ESP_KANAN):
        peta[str(2 * i + 1)] = NET_ESP.get(n)
        peta[str(2 * i + 2)] = NET_ESP.get(n)
    P.pasang_net(kanan, peta)
    for i, n in enumerate(ESP_KIRI):
        P.teks(n, ESP_X + 1.8, ESP_Y + 2.54 * i, 0.8, rata='kiri')
    for i, n in enumerate(ESP_KANAN):
        P.teks(n, ESP_X + JARAK_A - 1.8, ESP_Y + 2.54 * i, 0.8, rata='kanan')
    # Dua kolom kanan: label di atas kolom dalam, di bawah kolom luar (berjarak 2,54 mm, tidak muat berdampingan).
    P.teks('22,86', ESP_X + JARAK_A, ESP_Y - 2.6, 0.8)
    P.teks('25,4', ESP_X + JARAK_B, ESP_Y + 2.54 * 14 + 2.6, 0.8)
    P.teks('ESP32 DevKit V1 30 pin', ESP_X + JARAK_B / 2, ESP_Y + 2.54 * 15.6, 1.0)
    P.teks('USB', ESP_X + JARAK_B / 2, ESP_Y + 2.54 * 16.7, 1.0)
    P.teks('ANTENA', ESP_X + JARAK_B / 2, ESP_Y - 6.0, 0.9)
    # Antena modul ESP32 di atas pin 1: jangan ada tembaga di bawahnya.
    P.larangan(ESP_X - 1.0, 0.6, ESP_X + JARAK_B + 1.0, ESP_Y - 3.4, 'antena_esp32')

    # ── microSD & GPS: header 1xN, pin 1 di atas, badan modul ke kanan ──
    sd = P.fp('Connector_PinSocket_2.54mm', f'PinSocket_1x{len(SD_PINS):02d}_P2.54mm_Vertical', 'J3', 'modul microSD', SD_X, SD_Y)
    P.pasang_net(sd, {str(i + 1): NET_SD[n] for i, n in enumerate(SD_PINS)})
    for i, n in enumerate(SD_PINS):
        P.teks(n, SD_X - 1.8, SD_Y + 2.54 * i, 0.8, rata='kanan')
    P.teks('microSD', SD_X + 2.2, SD_Y - 2.4, 1.0, rata='kiri')

    gps = P.fp('Connector_PinSocket_2.54mm', f'PinSocket_1x{len(GPS_PINS):02d}_P2.54mm_Vertical', 'J4', 'modul GPS', GPS_X, GPS_Y)
    P.pasang_net(gps, {str(i + 1): NET_GPS[n] for i, n in enumerate(GPS_PINS)})
    for i, n in enumerate(GPS_PINS):
        P.teks(n, GPS_X - 1.8, GPS_Y + 2.54 * i, 0.8, rata='kanan')
    P.teks('GPS', GPS_X + 2.2, GPS_Y - 2.4, 1.0, rata='kiri')

    # ── 3 kanal input: R atas, R bawah, kapasitor, dioda penjepit — tegak, semua pad ADC di KANAL_Y ──
    # Penjepit = Schottky dari ADC ke +3V3 (anoda di ADC), BUKAN zener ke GND: zener 3,3 V sudah
    # bocor beberapa µA pada 2 V, dan lewat resistor 100 kΩ kebocoran itu menggeser pembacaan.
    for k, (nama, _) in enumerate(KANAL):
        bx = KANAL_X0 + KANAL_DX * k
        n_in, n_adc = f'IN_{nama}', f'ADC_{nama}'
        ra = P.fp('Resistor_THT', 'R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal', f'R{2 * k + 1}', 'R atas', bx, KANAL_Y, -90)
        P.pasang_net(ra, {'1': n_adc, '2': n_in})
        rb = P.fp('Resistor_THT', 'R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal', f'R{2 * k + 2}', 'R bawah', bx + 3.5, KANAL_Y, -90)
        P.pasang_net(rb, {'1': n_adc, '2': 'GND'})
        c = P.fp('Capacitor_THT', 'C_Disc_D5.0mm_W2.5mm_P5.00mm', f'C{k + 1}', '100n', bx + 7.0, KANAL_Y, -90)
        P.pasang_net(c, {'1': n_adc, '2': 'GND'})
        d = P.fp('Diode_THT', 'D_DO-35_SOD27_P7.62mm_Horizontal', f'D{k + 1}', 'BAT85', bx + 10.5, KANAL_Y + 7.62, 90)
        P.pasang_net(d, {'1': '+3V3', '2': n_adc})
        P.teks(NAMA_KANAL[nama], bx + 5.2, KANAL_Y - 2.6, 1.0)

    # ── Kapasitor penahan daya (opsional): ESP32 sempat menutup file saat kunci OFF ──
    ct = P.fp('Capacitor_THT', 'CP_Radial_D10.0mm_P5.00mm', 'C4', '2200u 10V', C_TAHAN_XY[0], C_TAHAN_XY[1])
    P.pasang_net(ct, {'1': '+5V', '2': 'GND'})
    P.teks('C4 opsional', C_TAHAN_XY[0] + 2.5, C_TAHAN_XY[1] + 6.4, 0.8)

    # ── Terminal sekrup di tepi kanan, lubang kabel menghadap keluar ──
    term = P.fp('TerminalBlock_Phoenix', 'TerminalBlock_Phoenix_MKDS-1,5-4-5.08_1x04_P5.08mm_Horizontal', 'J5', 'dari motor', TERM_X, TERM_Y, 90)
    P.pasang_net(term, {'1': 'GND', '2': 'IN_BENSIN', '3': 'IN_AKI', '4': 'IN_CAD'})
    for i, n in enumerate(['GND', 'BENSIN', 'AKI', 'CAD']):
        P.teks(n, TERM_X - 6.4, TERM_Y - 5.08 * i, 0.9, rata='kanan')

    # ── Tombol ──
    sw = P.fp('Button_Switch_THT', 'SW_PUSH_6mm', 'SW1', 'tombol', TOMBOL_XY[0], TOMBOL_XY[1])
    P.pasang_net(sw, {'1': 'TOMBOL', '2': 'GND'})
    P.teks('TOMBOL', TOMBOL_XY[0] + 3.25, TOMBOL_XY[1] - 2.6, 0.9)

    # ── Lubang M3 ──
    for i, (x, y) in enumerate(LUBANG):
        P.fp('MountingHole', 'MountingHole_3.2mm_M3', f'H{i + 1}', 'M3', x, y)

    # ── Judul ──
    P.teks(f'LACOS TRACKER {VERSI}', 60.0, 68.4, 1.2, tebal=0.2)
    P.teks(f'LACOS TRACKER {VERSI}', 68.0, 28.0, 1.2, lapis=pcbnew.B_SilkS)
    P.teks('pcb pembawa modul', 68.0, 30.4, 1.0, lapis=pcbnew.B_SilkS)
    # Tempat nomor order JLCPCB (pilih "Specify a location" saat memesan): tidak dicetak di sisi depan.
    P.teks('JLCJLCJLCJLC', 68.0, 33.2, 1.0, lapis=pcbnew.B_SilkS)

    # Garis sablon footprint pustaka KiCad 0,12 mm → dipertebal ke batas JLCPCB.
    for f in b.GetFootprints():
        for g in f.GraphicalItems():
            if g.GetLayer() in (pcbnew.F_SilkS, pcbnew.B_SilkS) and hasattr(g, 'GetWidth') and g.GetWidth() < mm(SABLON_GARIS):
                g.SetWidth(mm(SABLON_GARIS))

    # Referensi: konektor, tombol, lubang sudah berlabel → disembunyikan. R/C/D: satu baris di bawah
    # kanalnya, tegak lurus dengan komponennya, supaya urutan solder terbaca (R1 = R atas, R2 = R bawah).
    for f in b.GetFootprints():
        r = f.Reference()
        f.Value().SetVisible(False)
        ref = r.GetText()
        if ref[0] in 'JSH':
            r.SetVisible(False)
            continue
        r.SetTextSize(pcbnew.VECTOR2I(mm(SABLON_MIN), mm(SABLON_MIN)))
        r.SetTextThickness(mm(SABLON_GARIS))
        if ref == 'C4':
            r.SetPosition(titik(C_TAHAN_XY[0] - 4.4, C_TAHAN_XY[1]))
            continue
        r.SetTextAngleDegrees(0)
        pos = f.GetPosition()
        r.SetPosition(pcbnew.VECTOR2I(pos.x, mm(ASAL[1] + KANAL_Y + 12.2)))
    return P


# ── Rute manual ──────────────────────────────────────────────────────────
# Tiap baris: (net, lapis, [titik...]) dalam mm papan. Ujung setiap rute WAJIB di tengah pad bernet sama
# (cek_rute). Semua ujung adalah pad THT, jadi tidak perlu via. Rancangan lajur:
#   F.Cu  sambungan pendek di sisi modul: kolom ESP32 kanan → microSD/GPS, +5V, +3V3, baris ADC kanal.
#   B.Cu  jalur panjang: ADC ke baris kiri ESP32 (lajur x=5,2/6,4/7,6), MOSI, tombol, IN ke terminal.
# Urutan lajur dipilih supaya tidak ada jalur satu lapis yang bersilangan (lihat README).
def _baris(r):
    return ESP_Y + 2.54 * (r - 1)


def daftar_rute():
    A, B = ESP_X + JARAK_A, ESP_X + JARAK_B
    R = []
    # Kolom kanan ESP32: dua kolom pilihan disambung per baris yang dipakai.
    for r, net in ((1, 'SD_MOSI'), (6, 'SD_MISO'), (7, 'SD_SCK'), (8, 'SD_CS'), (9, 'GPS_RX'), (10, 'GPS_TX'), (14, 'GND'), (15, '+3V3')):
        R.append((net, 'F', [(A, _baris(r)), (B, _baris(r))]))
    sd = {n: SD_Y + 2.54 * i for i, n in enumerate(SD_PINS)}
    gp = {n: GPS_Y + 2.54 * i for i, n in enumerate(GPS_PINS)}
    # microSD (F.Cu kecuali MOSI: urutan MISO/MOSI di modul terbalik dari ESP32 → MOSI di B.Cu)
    R.append(('SD_MISO', 'F', [(B, _baris(6)), (40.0, _baris(6)), (40.0, sd['MISO']), (SD_X, sd['MISO'])]))
    R.append(('SD_SCK', 'F', [(B, _baris(7)), (41.2, _baris(7)), (41.2, sd['SCK']), (SD_X, sd['SCK'])]))
    R.append(('SD_CS', 'F', [(B, _baris(8)), (42.4, _baris(8)), (42.4, sd['CS']), (SD_X, sd['CS'])]))
    R.append(('SD_MOSI', 'B', [(B, _baris(1)), (38.8, _baris(1)), (38.8, sd['MOSI']), (SD_X, sd['MOSI'])]))
    # GPS: TX2 ESP32 → RX GPS, RX2 ESP32 ← TX GPS
    R.append(('GPS_RX', 'F', [(B, _baris(9)), (39.2, _baris(9)), (39.2, gp['RX']), (GPS_X, gp['RX'])]))
    R.append(('GPS_TX', 'F', [(B, _baris(10)), (37.8, _baris(10)), (37.8, gp['TX']), (GPS_X, gp['TX'])]))
    # +5V: VIN ESP32 → VCC microSD → kapasitor penahan
    R.append(('+5V', 'F', [(ESP_X, _baris(15)), (21.0, _baris(15)), (21.0, 7.4), (44.0, 7.4), (44.0, sd['VCC']), (SD_X, sd['VCC'])]))
    R.append(('+5V', 'F', [(SD_X, sd['VCC']), (C_TAHAN_XY[0], sd['VCC']), C_TAHAN_XY]))
    # +3V3: 3V3 ESP32 → VCC GPS (masuk dari kanan header) → katoda ketiga dioda penjepit
    kat = [(KANAL_X0 + KANAL_DX * k + 10.5, KANAL_Y + 7.62) for k in range(3)]
    R.append(('+3V3', 'F', [(B, _baris(15)), (52.75, _baris(15))]))
    # Ke VCC GPS lewat B.Cu dari kiri header: di F.Cu jalur ini mengurung pad GND GPS (cor GND hanya
    # menyentuh satu sisi pad itu).
    R.append(('+3V3', 'B', [(B, _baris(15)), (44.0, _baris(15)), (44.0, gp['VCC']), (GPS_X, gp['VCC'])]))
    R.append(('+3V3', 'F', [(52.75, _baris(15)), (52.75, kat[0][1])]))
    R.append(('+3V3', 'F', [kat[0], kat[2]]))
    # Baris ADC tiap kanal (R atas, R bawah, C, anoda dioda) di y = KANAL_Y
    for k in range(3):
        bx = KANAL_X0 + KANAL_DX * k
        R.append((f'ADC_{KANAL[k][0]}', 'F', [(bx, KANAL_Y), (bx + 10.5, KANAL_Y)]))
    # ADC → baris kiri ESP32 lewat B.Cu: CAD paling atas/dalam, BENSIN paling bawah/luar
    for k, (nama, pin) in enumerate(KANAL):
        bx = KANAL_X0 + KANAL_DX * k
        y_lajur = {'BENSIN': 52.0, 'AKI': 50.8, 'CAD': 49.6}[nama]
        x_lajur = {'BENSIN': 5.2, 'AKI': 6.4, 'CAD': 7.6}[nama]
        y_pin = ESP_Y + 2.54 * ESP_KIRI.index(pin)
        R.append((f'ADC_{nama}', 'B', [(bx, KANAL_Y), (bx, y_lajur), (x_lajur, y_lajur), (x_lajur, y_pin), (ESP_X, y_pin)]))
    # IN dari kaki bawah R atas ke terminal, B.Cu: lajur CAD paling atas, BENSIN paling bawah
    for k, (nama, _) in enumerate(KANAL):
        bx = KANAL_X0 + KANAL_DX * k
        y_lajur = {'CAD': 66.2, 'AKI': 67.4, 'BENSIN': 68.6}[nama]
        x_naik = {'CAD': 89.0, 'AKI': 90.2, 'BENSIN': 91.4}[nama]
        y_term = TERM_Y - 5.08 * {'BENSIN': 1, 'AKI': 2, 'CAD': 3}[nama]
        R.append((f'IN_{nama}', 'B', [(bx, KANAL_Y + 10.16), (bx, y_lajur), (x_naik, y_lajur), (x_naik, y_term), (TERM_X, y_term)]))
    # Tombol → D27, B.Cu: memutari bawah header ESP32 kanan, masuk dari tengah
    # Dua kaki '1' tombol sudah tersambung di dalam tombol; jalurnya tetap dibuat supaya DRC tidak menganggapnya putus.
    R.append(('TOMBOL', 'F', [TOMBOL_XY, (TOMBOL_XY[0] + 6.5, TOMBOL_XY[1])]))
    y_d27 = ESP_Y + 2.54 * ESP_KIRI.index('D27')
    R.append(('TOMBOL', 'B', [TOMBOL_XY, (80.0, TOMBOL_XY[1]), (80.0, 47.5), (24.0, 47.5), (24.0, y_d27), (ESP_X, y_d27)]))
    return R


def pasang_rute(P):
    lapis = {'F': pcbnew.F_Cu, 'B': pcbnew.B_Cu}
    n = 0
    for net, ly, pts in daftar_rute():
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            t = pcbnew.PCB_TRACK(P.b)
            t.SetStart(titik(x1, y1))
            t.SetEnd(titik(x2, y2))
            t.SetWidth(mm(LEBAR_JALUR))
            t.SetLayer(lapis[ly])
            t.SetNet(P.net(net))
            P.b.Add(t)
            n += 1
    print(f'  rute manual: {n} segmen')


def cek_rute(P):
    """Ujung tiap rute harus jatuh di tengah pad yang netnya sama. Menangkap salah urutan pin modul,
    salah koordinat, dan rute yang menyambung ke net lain lewat pad."""
    pads = {}
    for f in P.b.GetFootprints():
        for p in f.Pads():
            pos = p.GetPosition()
            key = (round(pcbnew.ToMM(pos.x) - ASAL[0], 2), round(pcbnew.ToMM(pos.y) - ASAL[1], 2))
            pads.setdefault(key, []).append((f.GetReference(), p.GetNumber(), p.GetNetname()))
    rute = daftar_rute()

    def di_segmen(pt, net_cari, kecuali):
        # Percabangan T: ujung boleh jatuh di tengah segmen rute lain yang netnya sama.
        for i, (net, ly, pts) in enumerate(rute):
            if net != net_cari or i == kecuali:
                continue
            for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
                if min(x1, x2) - 1e-6 <= pt[0] <= max(x1, x2) + 1e-6 and min(y1, y2) - 1e-6 <= pt[1] <= max(y1, y2) + 1e-6 \
                        and abs((x2 - x1) * (pt[1] - y1) - (y2 - y1) * (pt[0] - x1)) < 1e-6:
                    return True
        return False

    salah = []
    for i, (net, ly, pts) in enumerate(rute):
        for ujung in (pts[0], pts[-1]):
            key = (round(ujung[0], 2), round(ujung[1], 2))
            ada = pads.get(key)
            if ada and any(nm != net for _, _, nm in ada):
                salah.append(f'{net}: ujung {key} di pad {ada}')
            elif not ada and not di_segmen(ujung, net, i):
                salah.append(f'{net}: ujung {key} tidak di pad maupun jalur bernet sama')
    if salah:
        raise SystemExit('RUTE SALAH:\n  ' + '\n  '.join(salah))
    print('  cek ujung rute: semua di pad atau percabangan bernet sama')


# ── Netlist yang SEHARUSNYA, ditulis per fungsi (bukan diturunkan dari tabel NET_*) ─────────
# Membandingkan papan jadi dengan maksud rangkaian: salah pemetaan pin, pad ekstra/ hilang di net.
def netlist_seharusnya():
    kiri = {n: str(i + 1) for i, n in enumerate(ESP_KIRI)}
    kanan = {}
    for i, n in enumerate(ESP_KANAN):
        kanan.setdefault(n, []).extend([str(2 * i + 1), str(2 * i + 2)])   # dua kolom pilihan
    sd = {n: str(i + 1) for i, n in enumerate(SD_PINS)}
    gp = {n: str(i + 1) for i, n in enumerate(GPS_PINS)}
    J2 = lambda n: {('J2', p) for p in kanan[n]}
    E = {
        # Daya
        'GND': {('J1', kiri['GND']), ('J3', sd['GND']), ('J4', gp['GND']), ('J5', '1'), ('SW1', '2'),
                ('R2', '2'), ('R4', '2'), ('R6', '2'), ('C1', '2'), ('C2', '2'), ('C3', '2'), ('C4', '2')} | J2('GND'),
        '+5V': {('J1', kiri['VIN']), ('J3', sd['VCC']), ('C4', '1')},
        '+3V3': {('J4', gp['VCC']), ('D1', '1'), ('D2', '1'), ('D3', '1')} | J2('3V3'),
        # microSD di VSPI bawaan Arduino-ESP32: SCK 18, MISO 19, MOSI 23, CS 5
        'SD_SCK': {('J3', sd['SCK'])} | J2('D18'),
        'SD_MISO': {('J3', sd['MISO'])} | J2('D19'),
        'SD_MOSI': {('J3', sd['MOSI'])} | J2('D23'),
        'SD_CS': {('J3', sd['CS'])} | J2('D5'),
        # GPS di Serial2 bawaan: RX2 = GPIO16 menerima TX GPS, TX2 = GPIO17 ke RX GPS (silang)
        'GPS_TX': {('J4', gp['TX'])} | J2('RX2'),
        'GPS_RX': {('J4', gp['RX'])} | J2('TX2'),
        # Kanal: pin ADC1 (aman saat WiFi menyala)
        'ADC_BENSIN': {('J1', kiri['D34']), ('R1', '1'), ('R2', '1'), ('C1', '1'), ('D1', '2')},
        'ADC_AKI': {('J1', kiri['D35']), ('R3', '1'), ('R4', '1'), ('C2', '1'), ('D2', '2')},
        'ADC_CAD': {('J1', kiri['D32']), ('R5', '1'), ('R6', '1'), ('C3', '1'), ('D3', '2')},
        'IN_BENSIN': {('R1', '2'), ('J5', '2')},
        'IN_AKI': {('R3', '2'), ('J5', '3')},
        'IN_CAD': {('R5', '2'), ('J5', '4')},
        'TOMBOL': {('J1', kiri['D27']), ('SW1', '1')},
    }
    return E


def cek_netlist(b):
    nyata = {}
    for f in b.GetFootprints():
        for p in f.Pads():
            if p.GetNetname():
                nyata.setdefault(p.GetNetname(), set()).add((f.GetReference(), p.GetNumber()))
    E = netlist_seharusnya()
    salah = []
    for net in sorted(set(E) | set(nyata)):
        a, e = nyata.get(net, set()), E.get(net, set())
        if a != e:
            salah.append(f'{net}: lebih {sorted(a - e)} kurang {sorted(e - a)}')
    if salah:
        raise SystemExit('NETLIST TIDAK SESUAI MAKSUD:\n  ' + '\n  '.join(salah))
    print(f'  netlist: {len(E)} net sesuai maksud rangkaian')


def tuang_gnd(papan_file):
    """Cor GND di kedua lapis. Diisi pada papan yang DIMUAT dari file: ZONE_FILLER pada papan yang
    dibangun di memori (tanpa proyek & konektivitas) membuat KiCad 7 crash."""
    b = pcbnew.LoadBoard(papan_file)
    gnd = b.FindNet('GND')
    m = 0.4
    for lapis in (pcbnew.B_Cu, pcbnew.F_Cu):
        z = pcbnew.ZONE(b)
        z.SetLayer(lapis)
        z.SetNet(gnd)
        z.SetLocalClearance(mm(0.4))
        z.SetMinThickness(mm(0.3))
        z.SetThermalReliefGap(mm(0.4))
        z.SetThermalReliefSpokeWidth(mm(0.5))
        z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
        z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
        o = z.Outline()
        o.NewOutline()
        for x, y in ((m, m), (LEBAR - m, m), (LEBAR - m, TINGGI - m), (m, TINGGI - m)):
            o.Append(mm(ASAL[0] + x), mm(ASAL[1] + y))
        b.Add(z)
    b.BuildConnectivity()
    pcbnew.ZONE_FILLER(b).Fill(b.Zones())
    pcbnew.SaveBoard(papan_file, b)
    return b


def tak_tersambung(b):
    """Jumlah sambungan satu net yang belum tersambung tembaga."""
    b.BuildConnectivity()
    return b.GetConnectivity().GetUnconnectedCount(False)


def ekspor(papan_file):
    gdir = os.path.join(KELUAR, 'gerber')
    shutil.rmtree(gdir, ignore_errors=True)
    os.makedirs(gdir)
    # Setelan mengikuti panduan KiCad JLCPCB: ekstensi Protel, tanpa X2 & atribut netlist, sablon
    # dipotong solder mask; drill Excellon mm desimal, asal absolut, lubang oval "alternate", tanpa peta.
    # Paste tidak ikut (papan THT, tanpa stencil).
    lapis = 'F.Cu,B.Cu,F.SilkS,B.SilkS,F.Mask,B.Mask,Edge.Cuts'
    subprocess.run(['kicad-cli', 'pcb', 'export', 'gerbers', '--output', gdir + '/', '--layers', lapis,
                    '--no-x2', '--no-netlist', '--subtract-soldermask', papan_file], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(['kicad-cli', 'pcb', 'export', 'drill', '--output', gdir + '/', '--format', 'excellon',
                    '--drill-origin', 'absolute', '--excellon-zeros-format', 'decimal', '--excellon-units', 'mm',
                    '--excellon-oval-format', 'alternate', '--excellon-separate-th', papan_file],
                   check=True, stdout=subprocess.DEVNULL)
    nama_zip = os.path.join(KELUAR, f'lacos-tracker-{VERSI}-gerber.zip' if TERKUNCI else f'lacos-tracker-{VERSI}-DRAF-gerber.zip')
    with zipfile.ZipFile(nama_zip, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in sorted(os.listdir(gdir)):
            if not f.endswith('.gbrjob'):
                z.write(os.path.join(gdir, f), f)
    # Gambar tinjauan: atas & bawah
    for sisi, lap in (('atas', 'F.Cu,F.SilkS,F.Mask,Edge.Cuts'), ('bawah', 'B.Cu,B.SilkS,B.Mask,Edge.Cuts')):
        cmd = ['kicad-cli', 'pcb', 'export', 'svg', '--output', os.path.join(KELUAR, f'tinjau-{sisi}.svg'),
               '--layers', lap, '--page-size-mode', '2', '--exclude-drawing-sheet']
        if sisi == 'bawah':
            cmd.append('--mirror')
        subprocess.run(cmd + [papan_file], check=True, stdout=subprocess.DEVNULL)
    return nama_zip


def main():
    tanpa_rute = '--tanpa-rute' in sys.argv
    os.makedirs(KELUAR, exist_ok=True)
    P = bangun()
    papan_file = os.path.join(SINI, f'lacos-tracker-{VERSI}.kicad_pcb')
    if not tanpa_rute:
        cek_rute(P)
        pasang_rute(P)
    pcbnew.SaveBoard(papan_file, P.b)
    b = pcbnew.LoadBoard(papan_file) if tanpa_rute else tuang_gnd(papan_file)
    cek_netlist(b)
    sisa = tak_tersambung(b)
    print(f'  belum tersambung: {sisa}')
    laporan = os.path.join(KELUAR, 'drc.txt')
    pcbnew.WriteDRCReport(b, laporan, pcbnew.EDA_UNITS_MILLIMETRES, True)
    pelanggaran = [l for l in open(laporan, encoding='utf-8') if l.startswith('[') and 'lib_footprint' not in l]
    print(f'  DRC: {len(pelanggaran)} pelanggaran desain (di luar peringatan pustaka) — {laporan}')
    for l in pelanggaran[:20]:
        print('   ', l.rstrip())
    if not tanpa_rute:
        print('  gerber:', ekspor(papan_file))
    return 0 if (tanpa_rute or (sisa == 0 and not pelanggaran)) else 1


if __name__ == '__main__':
    sys.exit(main())
