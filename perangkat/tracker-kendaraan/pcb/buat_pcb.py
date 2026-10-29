#!/usr/bin/env python3
"""
PCB pembawa modul tracker kendaraan — v0.1 (DRAF, belum untuk dipesan).

Membangun papan 2 lapis dari kode: ESP32 DevKit V1 30 pin, modul microSD, modul GPS (semuanya
ditancap ke header female), 3 kanal input tegangan (sensor bensin, aki, cadangan), terminal sekrup,
tombol, 4 lubang M3. Rute jalur oleh Freerouting, GND dicor di kedua lapis.

    python3 buat_pcb.py              # tata letak + routing + DRC + Gerber + gambar
    python3 buat_pcb.py --tanpa-rute # tata letak saja (cepat, untuk cek posisi)

Butuh: KiCad 7 (modul python pcbnew + kicad-cli + footprint bawaan), Java, xvfb-run,
freerouting.jar (FREEROUTING_JAR atau ./alat/freerouting.jar).

YANG DIKUNCI SETELAH MODUL DATANG (lihat README.md di folder ini):
  - URUTAN PIN GPS & microSD (GPS_PINS, SD_PINS) — beda per penjual.
  - Jarak baris ESP32: papan menyediakan dua (22,86 & 25,4 mm); cukup solder satu.
  - Badan modul tidak menabrak (posisi header).
"""
import math
import os
import re
import shutil
import subprocess
import sys
import zipfile

import pcbnew

VERSI = 'v0.1'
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
        t.SetTextSize(pcbnew.VECTOR2I(mm(ukuran), mm(ukuran)))
        t.SetTextThickness(mm(tebal if tebal else max(0.12, ukuran * 0.15)))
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

    # ── 3 kanal input: R atas, R bawah, kapasitor, zener — tegak, pin atas di KANAL_Y ──
    for k, (nama, _) in enumerate(KANAL):
        bx = KANAL_X0 + KANAL_DX * k
        n_in, n_adc = f'IN_{nama}', f'ADC_{nama}'
        ra = P.fp('Resistor_THT', 'R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal', f'R{2 * k + 1}', 'R atas', bx, KANAL_Y, -90)
        P.pasang_net(ra, {'1': n_in, '2': n_adc})
        rb = P.fp('Resistor_THT', 'R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal', f'R{2 * k + 2}', 'R bawah', bx + 3.5, KANAL_Y, -90)
        P.pasang_net(rb, {'1': n_adc, '2': 'GND'})
        c = P.fp('Capacitor_THT', 'C_Disc_D5.0mm_W2.5mm_P5.00mm', f'C{k + 1}', '100n', bx + 7.0, KANAL_Y + 2.0, -90)
        P.pasang_net(c, {'1': n_adc, '2': 'GND'})
        d = P.fp('Diode_THT', 'D_DO-35_SOD27_P7.62mm_Horizontal', f'D{k + 1}', 'zener 3V3', bx + 10.5, KANAL_Y + 1.0, -90)
        P.pasang_net(d, {'1': n_adc, '2': 'GND'})
        P.teks(NAMA_KANAL[nama], bx + 5.2, KANAL_Y - 2.6, 1.0)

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

    # Referensi: konektor, tombol, lubang sudah berlabel → disembunyikan. R/C/D: satu baris di bawah
    # kanalnya, tegak lurus dengan komponennya, supaya urutan solder terbaca (R1 = R atas, R2 = R bawah).
    for f in b.GetFootprints():
        r = f.Reference()
        f.Value().SetVisible(False)
        ref = r.GetText()
        if ref[0] in 'JSH':
            r.SetVisible(False)
            continue
        r.SetTextSize(pcbnew.VECTOR2I(mm(0.8), mm(0.8)))
        r.SetTextThickness(mm(0.12))
        r.SetTextAngleDegrees(0)
        pos = f.GetPosition()
        r.SetPosition(pcbnew.VECTOR2I(pos.x, mm(ASAL[1] + KANAL_Y + 12.2)))
    return P


# ── Freerouting: DSN keluar, SES masuk ───────────────────────────────────
def rute(P, dsn, ses):
    if not pcbnew.ExportSpecctraDSN(P.b, dsn):
        raise SystemExit('gagal ekspor DSN')
    jar = os.environ.get('FREEROUTING_JAR') or os.path.join(SINI, 'alat', 'freerouting.jar')
    if not os.path.exists(jar):
        raise SystemExit(f'freerouting.jar tidak ditemukan: {jar}')
    if os.path.exists(ses):
        os.remove(ses)
    cmd = ['java', '-jar', jar, '-de', dsn, '-do', ses, '-mp', '40', '-dl']
    if shutil.which('xvfb-run'):
        cmd = ['xvfb-run', '-a'] + cmd
    subprocess.run(cmd, check=False, timeout=900, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not os.path.exists(ses):
        raise SystemExit('Freerouting tidak menghasilkan SES')
    impor_ses(P, ses)


def sexp(teks):
    """Pembaca s-expression kecil untuk file SES."""
    token = re.findall(r'\(|\)|"[^"]*"|[^\s()]+', teks)
    tumpuk, akar = [], []
    sekarang = akar
    for t in token:
        if t == '(':
            baru = []
            sekarang.append(baru)
            tumpuk.append(sekarang)
            sekarang = baru
        elif t == ')':
            sekarang = tumpuk.pop()
        else:
            sekarang.append(t.strip('"'))
    return akar[0]


def cari(node, kunci):
    return [n for n in node if isinstance(n, list) and n and n[0] == kunci]


def impor_ses(P, ses):
    pohon = sexp(open(ses, encoding='utf-8', errors='replace').read())
    ruteN = cari(pohon, 'routes')[0]
    res = cari(ruteN, 'resolution')[0]
    satuan, skala = res[1], float(res[2])
    ke_mm = {'um': 0.001, 'mm': 1.0, 'mil': 0.0254, 'inch': 25.4}[satuan] / skala
    lapis = {'F.Cu': pcbnew.F_Cu, 'B.Cu': pcbnew.B_Cu}
    jalur = via = 0
    for jaringan in cari(ruteN, 'network_out'):
        for n in cari(jaringan, 'net'):
            net = P.net(n[1])
            for w in cari(n, 'wire'):
                for path in cari(w, 'path'):
                    ly, lebar = path[1], float(path[2]) * ke_mm
                    koord = [float(v) * ke_mm for v in path[3:]]
                    pts = [(koord[i], -koord[i + 1]) for i in range(0, len(koord) - 1, 2)]
                    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
                        t = pcbnew.PCB_TRACK(P.b)
                        t.SetStart(pcbnew.VECTOR2I(mm(x1), mm(y1)))
                        t.SetEnd(pcbnew.VECTOR2I(mm(x2), mm(y2)))
                        t.SetWidth(mm(lebar))
                        t.SetLayer(lapis[ly])
                        t.SetNet(net)
                        P.b.Add(t)
                        jalur += 1
            for v in cari(n, 'via'):
                x, y = float(v[2]) * ke_mm, -float(v[3]) * ke_mm
                vi = pcbnew.PCB_VIA(P.b)
                vi.SetPosition(pcbnew.VECTOR2I(mm(x), mm(y)))
                vi.SetWidth(mm(VIA_D))
                vi.SetDrill(mm(VIA_BOR))
                vi.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu)
                vi.SetNet(net)
                P.b.Add(vi)
                via += 1
    print(f'  rute: {jalur} segmen, {via} via')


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
    lapis = 'F.Cu,B.Cu,F.Paste,B.Paste,F.SilkS,B.SilkS,F.Mask,B.Mask,Edge.Cuts'
    subprocess.run(['kicad-cli', 'pcb', 'export', 'gerbers', '--output', gdir + '/', '--layers', lapis,
                    '--subtract-soldermask', papan_file], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(['kicad-cli', 'pcb', 'export', 'drill', '--output', gdir + '/', '--format', 'excellon',
                    '--excellon-separate-th', '--generate-map', '--map-format', 'gerberx2', papan_file],
                   check=True, stdout=subprocess.DEVNULL)
    nama_zip = os.path.join(KELUAR, f'lacos-tracker-{VERSI}-DRAF-gerber.zip')
    with zipfile.ZipFile(nama_zip, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in sorted(os.listdir(gdir)):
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
    ses_ada = sys.argv[sys.argv.index('--ses') + 1] if '--ses' in sys.argv else None
    os.makedirs(KELUAR, exist_ok=True)
    P = bangun()
    papan_file = os.path.join(SINI, f'lacos-tracker-{VERSI}.kicad_pcb')
    if ses_ada:
        # Pakai hasil Freerouting yang sudah ada (tata letak tidak berubah sejak rute itu dibuat).
        pcbnew.ExportSpecctraDSN(P.b, os.path.join(KELUAR, 'rute.dsn'))
        impor_ses(P, ses_ada)
    elif not tanpa_rute:
        rute(P, os.path.join(KELUAR, 'rute.dsn'), os.path.join(KELUAR, 'rute.ses'))
    pcbnew.SaveBoard(papan_file, P.b)
    b = tuang_gnd(papan_file) if (ses_ada or not tanpa_rute) else pcbnew.LoadBoard(papan_file)
    sisa = tak_tersambung(b)
    print(f'  belum tersambung: {sisa}')
    laporan = os.path.join(KELUAR, 'drc.txt')
    pcbnew.WriteDRCReport(b, laporan, pcbnew.EDA_UNITS_MILLIMETRES, True)
    print('  DRC:', laporan)
    if ses_ada or not tanpa_rute:
        print('  gerber:', ekspor(papan_file))
    return 0 if (tanpa_rute or sisa == 0) else 1


if __name__ == '__main__':
    sys.exit(main())
