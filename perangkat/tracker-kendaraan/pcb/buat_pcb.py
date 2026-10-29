#!/usr/bin/env python3
"""
PCB pembawa modul tracker kendaraan — v0.1 (dikunci 29 Okt 2026 dari foto modul penjual).

Membangun papan 2 lapis dari kode: ESP32 DevKitC V4 38 pin (WROOM-32U), modul microSD, modul GPS (semuanya
ditancap ke header female), 3 kanal input tegangan (sensor bensin, aki, cadangan), terminal sekrup,
tombol, kapasitor penahan daya (opsional), 4 lubang M3. Jalur dirutekan MANUAL (tanpa autorouter),
GND dicor di kedua lapis. Dua tata letak dengan rangkaian yang sama persis:

    standar  100 × 70 mm, semua modul di sisi atas          (tata_standar.py)
    ringkas   58 × 64 mm, microSD & GPS di sisi bawah papan  (tata_ringkas.py)

    python3 buat_pcb.py                  # keduanya: tata letak + rute + cor GND + pemeriksaan + Gerber + gambar
    python3 buat_pcb.py ringkas          # satu tata letak saja
    python3 buat_pcb.py --tanpa-rute     # tata letak saja

Butuh: KiCad 7 (modul python pcbnew + kicad-cli + footprint bawaan).

DIKUNCI DARI FOTO PENJUAL (lihat README.md di folder ini):
  - URUTAN PIN GPS & microSD (GPS_PINS, SD_PINS di papan.py) — berlaku dengan arah header di README. Kalau
    modul lain dipakai, rute ke J3/J4 ikut disesuaikan (cek_rute() menolak rute yang ujungnya tidak di pad
    bernet sama) dan TERKUNCI di papan.py dikembalikan ke False sampai dicek.
  - Jarak baris ESP32: papan menyediakan dua (22,86 & 25,4 mm); cukup solder satu.
  - Badan modul tidak menabrak (garis User.2 di gambar bawah).
"""
import os
import shutil
import subprocess
import sys
import zipfile

import pcbnew

import tata_ringkas
import tata_standar
from papan import ASAL, LEBAR_JALUR, TERKUNCI, VERSI, VIA_BOR, VIA_D, Papan, mm, netlist_seharusnya, titik

SINI = os.path.dirname(os.path.abspath(__file__))
KELUAR = os.path.join(SINI, 'keluaran')
TATA = {'standar': tata_standar, 'ringkas': tata_ringkas}


def nama_berkas(tata):
    # Nama netral (tanpa nama perusahaan): ikut terbaca di halaman order & komentar file Gerber.
    return f'gps-tracker-{VERSI}' + (f'-{tata.NAMA}' if tata.NAMA else '')


def pasang_rute(P, tata):
    lapis = {'F': pcbnew.F_Cu, 'B': pcbnew.B_Cu}
    for x, y in tata.via_gnd():
        v = pcbnew.PCB_VIA(P.b)
        v.SetPosition(titik(x, y))
        v.SetWidth(mm(VIA_D))
        v.SetDrill(mm(VIA_BOR))
        v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu)
        v.SetNet(P.net('GND'))
        P.b.Add(v)
    n = 0
    for net, ly, pts in tata.daftar_rute():
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            t = pcbnew.PCB_TRACK(P.b)
            t.SetStart(titik(x1, y1))
            t.SetEnd(titik(x2, y2))
            t.SetWidth(mm(LEBAR_JALUR))
            t.SetLayer(lapis[ly])
            t.SetNet(P.net(net))
            P.b.Add(t)
            n += 1
    print(f'  rute manual: {n} segmen, {len(tata.via_gnd())} via GND')


def cek_rute(P, tata):
    """Ujung tiap rute harus jatuh di tengah pad yang netnya sama. Menangkap salah urutan pin modul,
    salah koordinat, dan rute yang menyambung ke net lain lewat pad."""
    pads = {}
    for f in P.b.GetFootprints():
        for p in f.Pads():
            pos = p.GetPosition()
            key = (round(pcbnew.ToMM(pos.x) - ASAL[0], 2), round(pcbnew.ToMM(pos.y) - ASAL[1], 2))
            pads.setdefault(key, []).append((f.GetReference(), p.GetNumber(), p.GetNetname()))
    rute = tata.daftar_rute()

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


def tuang_gnd(papan_file, lebar, tinggi):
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
        for x, y in ((m, m), (lebar - m, m), (lebar - m, tinggi - m), (m, tinggi - m)):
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


def gambar(papan_file, lapis, keluar, cermin):
    """SVG tinjauan, lapis ditumpuk sesuai urutan daftar (pertama = paling bawah). Diekspor per lapis lalu
    digabung: kicad-cli menumpuk sendiri, dan pada gambar --mirror tembaga menutupi sablon bawah."""
    isi, kepala = [], None
    for lap in lapis:
        tmp = keluar + '.tmp.svg'
        cmd = ['kicad-cli', 'pcb', 'export', 'svg', '--output', tmp, '--layers', lap,
               '--page-size-mode', '2', '--exclude-drawing-sheet'] + (['--mirror'] if cermin else []) + [papan_file]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
        teks = open(tmp, encoding='utf-8').read()
        os.remove(tmp)
        awal = teks.index('</desc>') + len('</desc>')
        akhir = teks.rindex('</svg>')
        k = teks[:awal]
        k = k[:k.index('viewBox')] + k[k.index('viewBox'):].split('>', 1)[0]
        if kepala is None:
            kepala = (teks[:awal], k)
        elif k != kepala[1]:
            raise SystemExit(f'ukuran gambar lapis {lap} berbeda')
        isi.append(teks[awal:akhir])
    with open(keluar, 'w', encoding='utf-8') as f:
        f.write(kepala[0] + ''.join(isi) + '</svg>\n')


def ekspor(papan_file, tata):
    akhiran = f'-{tata.NAMA}' if tata.NAMA else ''
    gdir = os.path.join(KELUAR, 'gerber' + akhiran)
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
    nama_zip = os.path.join(KELUAR, nama_berkas(tata) + ('-gerber.zip' if TERKUNCI else '-DRAF-gerber.zip'))
    with zipfile.ZipFile(nama_zip, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in sorted(os.listdir(gdir)):
            if not f.endswith('.gbrjob'):
                z.write(os.path.join(gdir, f), f)
    # Gambar tinjauan: atas & bawah (bawah dicerminkan = seperti dilihat dari bawah). User.1/User.2 = garis
    # bantu badan modul (tata ringkas), tidak ikut Gerber.
    for sisi, lap in (('atas', ['F.Cu', 'F.Mask', 'F.SilkS', 'User.1', 'Edge.Cuts']),
                      ('bawah', ['B.Cu', 'B.Mask', 'B.SilkS', 'User.2', 'Edge.Cuts'])):
        gambar(papan_file, lap, os.path.join(KELUAR, f'tinjau{akhiran}-{sisi}.svg'), cermin=sisi == 'bawah')
    return nama_zip


def buat(tata, tanpa_rute):
    print(f'{tata.__name__}: {tata.LEBAR:g} × {tata.TINGGI:g} mm')
    P = Papan()
    tata.bangun(P)
    papan_file = os.path.join(SINI, nama_berkas(tata) + '.kicad_pcb')
    if not tanpa_rute:
        cek_rute(P, tata)
        pasang_rute(P, tata)
    pcbnew.SaveBoard(papan_file, P.b)
    b = pcbnew.LoadBoard(papan_file) if tanpa_rute else tuang_gnd(papan_file, tata.LEBAR, tata.TINGGI)
    cek_netlist(b)
    sisa = tak_tersambung(b)
    print(f'  belum tersambung: {sisa}')
    laporan = os.path.join(KELUAR, 'drc' + (f'-{tata.NAMA}' if tata.NAMA else '') + '.txt')
    pcbnew.WriteDRCReport(b, laporan, pcbnew.EDA_UNITS_MILLIMETRES, True)
    pelanggaran = [l for l in open(laporan, encoding='utf-8') if l.startswith('[') and 'lib_footprint' not in l]
    print(f'  DRC: {len(pelanggaran)} pelanggaran desain (di luar peringatan pustaka) — {laporan}')
    for l in pelanggaran[:20]:
        print('   ', l.rstrip())
    if not tanpa_rute:
        print('  gerber:', ekspor(papan_file, tata))
    return tanpa_rute or (sisa == 0 and not pelanggaran)


def main():
    tanpa_rute = '--tanpa-rute' in sys.argv
    pilih = [a for a in sys.argv[1:] if not a.startswith('--')] or list(TATA)
    os.makedirs(KELUAR, exist_ok=True)
    hasil = [buat(TATA[n], tanpa_rute) for n in pilih]
    return 0 if all(hasil) else 1


if __name__ == '__main__':
    sys.exit(main())
