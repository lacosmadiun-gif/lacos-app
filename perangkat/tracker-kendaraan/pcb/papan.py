"""
Bagian bersama kedua tata letak PCB tracker: urutan pin, net, batas produksi JLCPCB, pembangun komponen,
dan netlist yang SEHARUSNYA. Tata letaknya sendiri ada di tata_standar.py dan tata_ringkas.py.
"""
import os

import pcbnew

VERSI = 'v0.1'
# Dikunci 29 Okt 2026 dari foto penjual (CNC Store: microSD "MicroSD Card Adapter"; GY-GPS6MV2): urutan
# pin, ukuran, dan letak header cocok — lihat README "Dikunci dari foto penjual". False = nama zip memuat
# "DRAF" supaya tidak terpesan tidak sengaja; set False lagi kalau papan diubah sebelum dicek ulang.
TERKUNCI = True
FP = '/usr/share/kicad/footprints'

# ── Urutan pin modul (dari pin 1 = paling atas di papan, badan modul menjauhi ESP32) ──
# Dicocokkan dengan foto modul yang dibeli (29 Okt), BERLAKU dengan arah header di README: microSD = header
# lurus, kaki keluar di sisi tanpa komponen; GPS = kaki keluar di sisi komponen (antena di sisi satunya).
GPS_PINS = ['VCC', 'RX', 'TX', 'GND']                      # GY-NEO6MV2 umum
SD_PINS = ['GND', 'VCC', 'MISO', 'MOSI', 'SCK', 'CS']      # modul microSD SPI 42 × 24 mm (Catalex)

# Urutan pin ESP32-DevKitC V4 38 pin (header J1 kiri, J2 kanan; antena/u.FL di atas, USB di bawah),
# ditulis seperti sablon di board. SD0–SD3/CMD/CLK = pin flash, JANGAN dipakai.
ESP_KIRI = ['3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', 'GND', '13', 'SD2', 'SD3', 'CMD', '5V']
ESP_KANAN = ['GND', '23', '22', 'TX', 'RX', '21', 'GND', '19', '18', '5', '17', '16', '4', '0', '2', '15', 'SD1', 'SD0', 'CLK']

# Pin ESP32 → net. Sama dengan tabel Sambungan di panduan.
NET_ESP = {
    '34': 'ADC_BENSIN', '35': 'ADC_AKI', '32': 'ADC_CAD', '4': 'TOMBOL',
    'GND': 'GND', '5V': '+5V', '3V3': '+3V3',
    '23': 'SD_MOSI', '19': 'SD_MISO', '18': 'SD_SCK', '5': 'SD_CS',
    '17': 'GPS_RX', '16': 'GPS_TX',      # Serial2: TX2 = 17 ke RX GPS, RX2 = 16 dari TX GPS
}
NET_GPS = {'VCC': '+3V3', 'GND': 'GND', 'TX': 'GPS_TX', 'RX': 'GPS_RX'}
NET_SD = {'VCC': '+5V', 'GND': 'GND', 'MISO': 'SD_MISO', 'MOSI': 'SD_MOSI', 'SCK': 'SD_SCK', 'CS': 'SD_CS'}
KANAL = [('BENSIN', '34'), ('AKI', '35'), ('CAD', '32')]
# Tulisan di papan berbahasa Inggris (pemilik 29 Okt): FUEL = bensin, BATT = aki, AUX = cadangan.
NAMA_KANAL = {'BENSIN': 'FUEL', 'AKI': 'BATT', 'CAD': 'AUX'}
LABEL_TERMINAL = ['GND'] + [NAMA_KANAL[k] for k, _ in KANAL]   # urutan pin J5

JARAK_A, JARAK_B = 22.86, 25.40  # dua pilihan jarak baris ESP32
KANAL_P = 5.08                   # komponen kanal berdiri, kaki 5,08 mm
ASAL = (100.0, 100.0)            # geser di kanvas KiCad supaya koordinat positif

# JLCPCB: tulisan sablon minimal 1 mm, garis minimal 0,153 mm — lebih kecil bisa tidak terbaca.
SABLON_MIN, SABLON_GARIS = 1.0, 0.16
LEBAR_JALUR = 0.5
CELAH = 0.25
VIA_D, VIA_BOR = 0.8, 0.4


def mm(v):
    return pcbnew.FromMM(v)


def titik(x, y):
    return pcbnew.VECTOR2I(mm(ASAL[0] + x), mm(ASAL[1] + y))


def kiri_ke(nama):
    """Nomor baris (1 = paling atas) pin di header kiri ESP32."""
    return ESP_KIRI.index(nama) + 1


def kanan_ke(nama, ke=0):
    """Nomor baris pin di header kanan ESP32 (GND ada dua: ke=0 atas, ke=1 bawah)."""
    return [i + 1 for i, n in enumerate(ESP_KANAN) if n == nama][ke]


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

    def kotak(self, x1, y1, x2, y2, lapis, lebar=0.15):
        s = pcbnew.PCB_SHAPE(self.b)
        s.SetShape(pcbnew.SHAPE_T_RECT)
        s.SetStart(titik(x1, y1))
        s.SetEnd(titik(x2, y2))
        s.SetLayer(lapis)
        s.SetWidth(mm(lebar))
        self.b.Add(s)

    def lingkaran(self, x, y, r, lapis, lebar=0.15):
        s = pcbnew.PCB_SHAPE(self.b)
        s.SetShape(pcbnew.SHAPE_T_CIRCLE)
        s.SetCenter(titik(x, y))
        s.SetEnd(titik(x + r, y))
        s.SetLayer(lapis)
        s.SetWidth(mm(lebar))
        self.b.Add(s)

    # ── Pembangun komponen (posisi dari tata letak) ──────────────────────

    def tepi(self, lebar, tinggi):
        s = pcbnew.PCB_SHAPE(self.b)
        s.SetShape(pcbnew.SHAPE_T_RECT)
        s.SetStart(titik(0, 0))
        s.SetEnd(titik(lebar, tinggi))
        s.SetLayer(pcbnew.Edge_Cuts)
        s.SetWidth(mm(0.1))
        self.b.Add(s)

    def esp32(self, x, y):
        """Baris kiri 1xN di x; baris kanan 2xN: kolom luar 25,4 mm, kolom dalam 22,86 mm dari baris kiri.
        Label pin di antara kedua baris (terlihat saat ESP32 dicabut)."""
        n = len(ESP_KIRI)
        kiri = self.fp('Connector_PinSocket_2.54mm', f'PinSocket_1x{n:02d}_P2.54mm_Vertical', 'J1', 'ESP32 kiri', x, y)
        self.pasang_net(kiri, {str(i + 1): NET_ESP.get(nm) for i, nm in enumerate(ESP_KIRI)})
        # Footprint 2xN: pin ganjil di x=0 (kolom 25,4), pin genap di x=-2,54 (kolom 22,86).
        kanan = self.fp('Connector_PinSocket_2.54mm', f'PinSocket_2x{n:02d}_P2.54mm_Vertical', 'J2', 'ESP32 kanan (pilih kolom)', x + JARAK_B, y)
        peta = {}
        for i, nm in enumerate(ESP_KANAN):
            peta[str(2 * i + 1)] = NET_ESP.get(nm)
            peta[str(2 * i + 2)] = NET_ESP.get(nm)
        self.pasang_net(kanan, peta)
        for i, nm in enumerate(ESP_KIRI):
            self.teks(nm, x + 1.8, y + 2.54 * i, 0.8, rata='kiri')
        for i, nm in enumerate(ESP_KANAN):
            self.teks(nm, x + JARAK_A - 1.8, y + 2.54 * i, 0.8, rata='kanan')

    def modul(self, ref, nilai, pins, peta, x, y, bawah=False):
        """Header female 1xN untuk modul, pin 1 paling atas. Label pin di sisi kiri header.
        bawah=True: header di sisi bawah papan (modul menggantung di bawah, badannya ke KIRI header bila
        dilihat dari atas); label di sablon bawah, di sisi kanan header, terbaca dari bawah."""
        f = self.fp('Connector_PinSocket_2.54mm', f'PinSocket_1x{len(pins):02d}_P2.54mm_Vertical', ref, nilai, x, y)
        if bawah:
            f.Flip(f.GetPosition(), True)
        self.pasang_net(f, {str(i + 1): peta[n] for i, n in enumerate(pins)})
        for i, n in enumerate(pins):
            if bawah:
                self.teks(n, x + 1.8, y + 2.54 * i, 0.8, lapis=pcbnew.B_SilkS, rata='kanan')
            else:
                self.teks(n, x - 1.8, y + 2.54 * i, 0.8, rata='kanan')
        return f

    def kanal(self, k, bx, by):
        """Satu kanal input tegangan: R atas, R bawah, kapasitor, dioda penjepit — tegak, pad ADC di y=by.
        Penjepit = Schottky dari ADC ke +3V3 (anoda di ADC), BUKAN zener ke GND: zener 3,3 V sudah bocor
        beberapa µA pada 2 V, dan lewat resistor 100 kΩ kebocoran itu menggeser pembacaan."""
        nama = KANAL[k][0]
        n_in, n_adc = f'IN_{nama}', f'ADC_{nama}'
        ra = self.fp('Resistor_THT', 'R_Axial_DIN0207_L6.3mm_D2.5mm_P5.08mm_Vertical', f'R{2 * k + 1}', 'R atas', bx, by, -90)
        self.pasang_net(ra, {'1': n_adc, '2': n_in})
        rb = self.fp('Resistor_THT', 'R_Axial_DIN0207_L6.3mm_D2.5mm_P5.08mm_Vertical', f'R{2 * k + 2}', 'R bawah', bx + 3.5, by, -90)
        self.pasang_net(rb, {'1': n_adc, '2': 'GND'})
        c = self.fp('Capacitor_THT', 'C_Disc_D5.0mm_W2.5mm_P5.00mm', f'C{k + 1}', '100n', bx + 7.0, by, -90)
        self.pasang_net(c, {'1': n_adc, '2': 'GND'})
        d = self.fp('Diode_THT', 'D_DO-35_SOD27_P5.08mm_Vertical_AnodeUp', f'D{k + 1}', 'BAT85', bx + 10.5, by + KANAL_P, 90)
        self.pasang_net(d, {'1': '+3V3', '2': n_adc})
        self.teks(NAMA_KANAL[nama], bx + 5.2, by - 2.6, 1.0)

    def c_tahan(self, x, y):
        """Kapasitor penahan daya (opsional): ESP32 sempat menutup file saat kunci OFF. Pad + di (x, y)."""
        ct = self.fp('Capacitor_THT', 'CP_Radial_D10.0mm_P5.00mm', 'C4', '2200u 10V', x, y)
        self.pasang_net(ct, {'1': '+5V', '2': 'GND'})

    def terminal(self, x, y, sudut):
        """Terminal sekrup kabel dari motor: pin 1 GND, lalu BENSIN, AKI, CAD.
        sudut 90 = lubang kabel ke kanan, pin berikutnya ke atas; -90 = ke kiri, pin berikutnya ke bawah."""
        term = self.fp('TerminalBlock_Phoenix', 'TerminalBlock_Phoenix_MKDS-1,5-4-5.08_1x04_P5.08mm_Horizontal', 'J5', 'dari motor', x, y, sudut)
        self.pasang_net(term, {'1': 'GND', '2': 'IN_BENSIN', '3': 'IN_AKI', '4': 'IN_CAD'})

    def tombol(self, x, y):
        sw = self.fp('Button_Switch_THT', 'SW_PUSH_6mm', 'SW1', 'tombol', x, y)
        self.pasang_net(sw, {'1': 'TOMBOL', '2': 'GND'})
        self.teks('BUTTON', x + 3.25, y - 2.6, 0.9)

    def lubang(self, daftar):
        for i, (x, y) in enumerate(daftar):
            self.fp('MountingHole', 'MountingHole_3.2mm_M3', f'H{i + 1}', 'M3', x, y)

    def rapikan_sablon(self):
        """Garis sablon footprint pustaka KiCad 0,12 mm → dipertebal ke batas JLCPCB. Nilai disembunyikan;
        referensi konektor, tombol, lubang (sudah berlabel) disembunyikan; sisanya ukuran minimal JLCPCB.
        Posisi referensi R/C/D diatur tata letak."""
        for f in self.b.GetFootprints():
            for g in f.GraphicalItems():
                if g.GetLayer() in (pcbnew.F_SilkS, pcbnew.B_SilkS) and hasattr(g, 'GetWidth') and g.GetWidth() < mm(SABLON_GARIS):
                    g.SetWidth(mm(SABLON_GARIS))
            r = f.Reference()
            f.Value().SetVisible(False)
            if r.GetText()[0] in 'JSH':
                r.SetVisible(False)
                continue
            r.SetTextSize(pcbnew.VECTOR2I(mm(SABLON_MIN), mm(SABLON_MIN)))
            r.SetTextThickness(mm(SABLON_GARIS))


# ── Netlist yang SEHARUSNYA, ditulis per fungsi (bukan diturunkan dari tabel NET_*) ─────────
# Dipakai kedua tata letak: papan jadi dibandingkan dengan maksud rangkaian.
def netlist_seharusnya():
    kiri = {n: str(i + 1) for i, n in enumerate(ESP_KIRI)}
    kanan = {}
    for i, n in enumerate(ESP_KANAN):
        kanan.setdefault(n, []).extend([str(2 * i + 1), str(2 * i + 2)])   # dua kolom pilihan
    sd = {n: str(i + 1) for i, n in enumerate(SD_PINS)}
    gp = {n: str(i + 1) for i, n in enumerate(GPS_PINS)}
    J2 = lambda n: {('J2', p) for p in kanan[n]}
    E = {
        # Daya: DevKitC — 3V3 di kiri atas, 5V di kiri bawah, GND kiri & dua di kanan
        'GND': {('J1', kiri['GND']), ('J3', sd['GND']), ('J4', gp['GND']), ('J5', '1'), ('SW1', '2'),
                ('R2', '2'), ('R4', '2'), ('R6', '2'), ('C1', '2'), ('C2', '2'), ('C3', '2'), ('C4', '2')} | J2('GND'),
        '+5V': {('J1', kiri['5V']), ('J3', sd['VCC']), ('C4', '1')},
        '+3V3': {('J1', kiri['3V3']), ('J4', gp['VCC']), ('D1', '1'), ('D2', '1'), ('D3', '1')},
        # microSD di VSPI bawaan Arduino-ESP32: SCK 18, MISO 19, MOSI 23, CS 5
        'SD_SCK': {('J3', sd['SCK'])} | J2('18'),
        'SD_MISO': {('J3', sd['MISO'])} | J2('19'),
        'SD_MOSI': {('J3', sd['MOSI'])} | J2('23'),
        'SD_CS': {('J3', sd['CS'])} | J2('5'),
        # GPS di Serial2 bawaan: RX2 = GPIO16 menerima TX GPS, TX2 = GPIO17 ke RX GPS (silang)
        'GPS_TX': {('J4', gp['TX'])} | J2('16'),
        'GPS_RX': {('J4', gp['RX'])} | J2('17'),
        # Kanal: pin ADC1 (aman saat WiFi menyala)
        'ADC_BENSIN': {('J1', kiri['34']), ('R1', '1'), ('R2', '1'), ('C1', '1'), ('D1', '2')},
        'ADC_AKI': {('J1', kiri['35']), ('R3', '1'), ('R4', '1'), ('C2', '1'), ('D2', '2')},
        'ADC_CAD': {('J1', kiri['32']), ('R5', '1'), ('R6', '1'), ('C3', '1'), ('D3', '2')},
        'IN_BENSIN': {('R1', '2'), ('J5', '2')},
        'IN_AKI': {('R3', '2'), ('J5', '3')},
        'IN_CAD': {('R5', '2'), ('J5', '4')},
        # Tombol: GPIO4 (bukan pin strapping, bisa pull-up internal)
        'TOMBOL': {('SW1', '1')} | J2('4'),
    }
    return E
