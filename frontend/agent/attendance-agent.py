# -*- coding: utf-8 -*-
"""
LACOS ERP — Agent Absensi Lokal (Python)
----------------------------------------
Menarik log mesin absensi ZKTeco lewat Wi-Fi / IP lokal port 4370 (TCP) dan mengirimnya ke ERP.
Protokol ZK dibaca sendiri (lihat ZKMesin) — pyzk tidak lagi dipakai: di mesin kantor (WL20,
firmware 6.60) pyzk membaca 0 log karena mesin menjawab permintaan ukuran dengan 4 byte nol,
membatasi chunk 4.096 byte, dan memakai record 22 byte. Detail: docs/ABSENSI_MESIN_DIAGNOSA.md.

Cara biasa (Windows): pemasang sekali tempel — Python, tes baca mesin, lalu agent menyala sendiri
tiap Windows login (Task Scheduler, tanpa jendela):
    irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex
Pemasang menulis agent-config.json di samping file ini; variabel lingkungan dengan nama yang
sama (huruf besar) menimpanya.

Manual:
    pip install requests
    $env:AGENT_SECRET="<sama dengan ATTENDANCE_AGENT_TOKEN di Worker>"; python attendance-agent.py 192.168.1.10
    python attendance-agent.py --sekali       # satu kali sinkron lalu keluar (exit 0 = berhasil)
    python attendance-agent.py --uji          # baca mesin, tampilkan yang AKAN dikirim, tanpa kirim
    python attendance-agent.py --arsip DIR    # simpan log ke DIR (per bulan & per minggu), tanpa ERP
"""

import argparse
import io
import json
import os
import socket
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from struct import pack, unpack

HERE = os.path.dirname(os.path.abspath(__file__))

PARSER = argparse.ArgumentParser(add_help=True)
PARSER.add_argument('ip', nargs='?', help='IP mesin (bawaan dari agent-config.json / 192.168.1.10)')
PARSER.add_argument('--sekali', action='store_true', help='satu kali sinkron ke ERP lalu keluar')
PARSER.add_argument('--uji', action='store_true', help='baca mesin dan tampilkan yang akan dikirim, tanpa kirim')
PARSER.add_argument('--arsip', metavar='DIR', help='tarik log ke folder arsip (per bulan & minggu), tanpa ERP')
OPSI = PARSER.parse_args()


def arahkan_keluaran():
    """pythonw (dipakai Task Scheduler supaya tidak ada jendela) tidak punya stdout/stderr:
    keluaran ditulis ke berkas log, digulir di 2 MB."""
    if sys.stdout is not None and sys.stderr is not None:
        # Windows UTF-8 stdout fix
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace', line_buffering=True)
        return
    log_path = os.path.join(OPSI.arsip, 'arsip.log') if OPSI.arsip else os.path.join(HERE, 'agent.log')
    try:
        os.makedirs(os.path.dirname(log_path), exist_ok=True)
        if os.path.getsize(log_path) > 2 * 1024 * 1024:
            os.replace(log_path, log_path + '.1')
    except OSError:
        pass
    sys.stdout = sys.stderr = open(log_path, 'a', encoding='utf-8', errors='replace', buffering=1)


arahkan_keluaran()

try:
    import requests
except ImportError:
    requests = None

# Mesin absensi menyimpan jam lokal kantor (WIB) tanpa zona waktu. Offset ini
# ditempelkan ke setiap timestamp supaya server tidak perlu menebak — dulu waktu
# terkirim tanpa zona dan terbaca sebagai UTC, sehingga semua tap bergeser 7 jam.
WIB = timezone(timedelta(hours=7))


def load_config():
    path = os.getenv('AGENT_CONFIG', os.path.join(HERE, 'agent-config.json'))
    try:
        # utf-8-sig: berkas tulisan PowerShell 5 bisa ber-BOM.
        with open(path, 'r', encoding='utf-8-sig') as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except FileNotFoundError:
        return {}
    except Exception as e:
        print(f"⚠️ agent-config.json tidak terbaca ({e}) — memakai variabel lingkungan saja.")
        return {}


CONFIG = load_config()


def setting(name, default=''):
    """Variabel lingkungan NAMA_BESAR menimpa kunci nama_kecil di agent-config.json."""
    env = os.getenv(name.upper())
    if env not in (None, ''):
        return env
    val = CONFIG.get(name.lower())
    return default if val in (None, '') else str(val)


# ── KONFIGURASI ──
DEVICE_IP = OPSI.ip or setting('device_ip', '192.168.1.10')
DEVICE_PORT = int(setting('device_port', '4370'))
# Comm Key (Komunikasi → Kunci/Comm Key di mesin). 0 = tanpa kunci, bawaan pabrik.
COMM_KEY = int(setting('comm_key', '0'))
# Alamat mesin bisa berubah (DHCP ruter): 23 Nov 2026 mesin kantor pindah dari .10 ke .20 karena
# alamat lamanya dipakai HP, dan agent putus 3 hari. Alamat terakhir yang berhasil disimpan di
# LOKASI_FILE; kalau alamat terakhir & DEVICE_IP tidak menjawab, agent memindai subnet yang sama
# (port 4370) dan memakai perangkat yang NOMOR SERINYA cocok — bukan sembarang mesin ZKTeco.
SERI_MESIN = setting('device_serial', '')   # kosong = dipelajari dari koneksi pertama yang berhasil
CARI_OTOMATIS = setting('cari_otomatis', '1').lower() not in ('0', 'false', 'tidak')
LOKASI_FILE = setting('lokasi_file', os.path.join(HERE, '.lokasi-mesin.json'))
ip_aktif = DEVICE_IP                         # alamat sesi terakhir — dilaporkan ke ERP
DEVICE_SN = setting('device_sn', 'ZKT-LOCAL-01')
DEVICE_NAME = setting('device_name', 'ZKTeco Wi-Fi Kantor')
SERVER_URL = setting('server_url', 'https://api.lacosindonesia.com').rstrip('/')
# WAJIB diisi untuk kirim ke ERP — tidak ada nilai default. Dulu nilai default tertulis di repo
# dan selalu diterima server.
AGENT_SECRET = setting('agent_secret', '')
# Selama PC membaca, mesin menampilkan "Bekerja" dan menolak sidik jari. Satu siklus menahan WL20
# kantor ±2 detik (1,5 detik untuk menyiapkan buffer log) — dulu tiap 30 detik, karyawan sampai tidak
# bisa tap (29 Okt 2026). Maka mesin dibaca pada menit tetap tiap jam, bukan per selang: :20 dan :50
# jatuh SESUDAH antrean tap terpadat (08.05–08.15 menjelang batas telat, 17.00–17.10). Batas
# "Agent tidak terdengar" di tab Device (STALE_MS, attendance.js) harus > selang terlama di sini.
def _menit_baca(teks):
    menit = sorted({int(x) for x in str(teks).replace(' ', '').split(',') if x != ''})
    if not menit or any(m < 0 or m > 59 for m in menit):
        raise ValueError(f'menit_baca tidak valid: {teks!r} (contoh "20,50")')
    return menit


MENIT_BACA = _menit_baca(setting('menit_baca', '20,50'))
# Daftar user mesin jarang berubah; dibaca paling sering sekali per periode ini.
USERS_INTERVAL = timedelta(hours=1)
STATE_FILE = setting('state_file', os.path.join(HERE, '.attendance-agent-state.json'))
# Tap sebelum tanggal ini tidak dikirim ke ERP (keputusan pemilik 29 Okt 2026: mulai rentang
# absensi gaji Oktober). Mesin menyimpan riwayat sejak 2021, dan beberapa PIN pernah dipakai
# dua orang — riwayat lamanya akan tertaut ke pemegang PIN sekarang.
KIRIM_SEJAK = date.fromisoformat(setting('kirim_sejak', '2026-09-26'))
# Server menolak kiriman > 20.000 log (413) — dikirim per 5.000.
BATCH_SIZE = 5000
# Sama dengan batas server (attendance-handler.js): tap > 10 menit di masa depan atau > 400 hari
# lalu ditolak di sana.
MAX_FUTURE = timedelta(minutes=10)
MAX_PAST = timedelta(days=400)

# Kode tombol ZKTeco (byte "status" record). attendance-policy.js membaca 4/5 sebagai lembur.
PUNCH_LABEL = {0: "check_in", 1: "check_out", 4: "ot_in", 5: "ot_out"}
STATUS_ARSIP = {0: 'masuk', 1: 'pulang', 2: 'istirahat keluar', 3: 'istirahat masuk',
                4: 'lembur masuk', 5: 'lembur pulang'}


# ── PROTOKOL ZK (TCP) ────────────────────────────────────────────────────────

CMD_OPTIONS_RRQ = 11
CMD_ATTLOG_RRQ = 13
CMD_USERTEMP_RRQ = 9
FCT_USER = 5
CMD_GET_TIME = 201
CMD_CONNECT = 1000
CMD_EXIT = 1001
CMD_AUTH = 1102
CMD_PREPARE_DATA = 1500
CMD_DATA = 1501
CMD_FREE_DATA = 1502
CMD_PREPARE_BUFFER = 1503   # siapkan buffer baca (pyzk: read_with_buffer)
CMD_READ_BUFFER = 1504      # baca sepotong buffer: offset + panjang
CMD_ACK_OK = 2000
CMD_ACK_UNAUTH = 2005
USHRT_MAX = 65535
TCP_MAGIC = (0x5050, 0x7D82)
# Diminta sebesar ini; mesin boleh menjawab lebih pendek (WL20 kantor: 4.096 byte).
CHUNK_REQUEST = 0xFFC0
ATT_RECORD = 22


class ZKError(Exception):
    pass


def _checksum(buf):
    """Salinan zkemsdk.c / pyzk — termasuk keanehannya (USHRT_MAX, bukan 65536)."""
    c = 0
    for i in range(0, len(buf) - 1, 2):
        c += buf[i] | (buf[i + 1] << 8)
        if c > USHRT_MAX:
            c -= USHRT_MAX
    if len(buf) % 2:
        c += buf[-1]
    while c > USHRT_MAX:
        c -= USHRT_MAX
    c = ~c
    while c < 0:
        c += USHRT_MAX
    return c


def _commkey(key, session_id, ticks=50):
    """commpro.c MakeKey — dipakai hanya kalau mesin meminta Comm Key."""
    k = 0
    for i in range(32):
        k = (k << 1 | 1) if key & (1 << i) else k << 1
    b = pack('<I', (k + session_id) & 0xFFFFFFFF)
    b = bytes([b[0] ^ ord('Z'), b[1] ^ ord('K'), b[2] ^ ord('S'), b[3] ^ ord('O')])
    lo, hi = unpack('<HH', b)
    b = pack('<HH', hi, lo)
    t = ticks & 0xFF
    return bytes([b[0] ^ t, b[1] ^ t, t, b[3] ^ t])


def decode_time(t):
    """zkemsdk DecodeTime — jam lokal mesin (WIB), tanpa zona."""
    second = t % 60; t //= 60
    minute = t % 60; t //= 60
    hour = t % 24; t //= 24
    day = t % 31 + 1; t //= 31
    month = t % 12 + 1; t //= 12
    return datetime(t + 2000, month, day, hour, minute, second)


class ZKMesin:
    """
    Klien protokol ZK lewat TCP, hanya perintah baca. Setiap penerimaan dibatasi timeout dan
    berhenti kalau mesin memutus koneksi — pembaca pyzk bisa berputar selamanya di recv kosong.
    Mesin hanya melayani satu sesi: selalu tutup lewat `with`.
    """

    def __init__(self, ip, port=4370, comm_key=0, timeout=10):
        self.addr = (ip, port)
        self.comm_key = comm_key
        self.timeout = timeout
        self.sock = None
        self.session = 0
        self.hdr_session = 0
        self.reply = USHRT_MAX - 1

    def __enter__(self):
        self.sock = socket.create_connection(self.addr, timeout=self.timeout)
        self.sock.settimeout(self.timeout)
        code, _ = self._send(CMD_CONNECT)
        # Nomor sesi dari header balasan CONNECT — juga saat mesin meminta Comm Key.
        self.session = self.hdr_session
        if code == CMD_ACK_UNAUTH:
            code, _ = self._send(CMD_AUTH, _commkey(self.comm_key, self.session))
            if code == CMD_ACK_UNAUTH:
                raise ZKError('Comm Key mesin salah (Unauthenticated)')
        if code != CMD_ACK_OK:
            raise ZKError(f'mesin menolak koneksi (kode {code})')
        return self

    def __exit__(self, *exc):
        try:
            self._send(CMD_EXIT)
        except Exception:
            pass
        try:
            self.sock.close()
        except Exception:
            pass

    def _recv_exact(self, n):
        buf = bytearray()
        while len(buf) < n:
            part = self.sock.recv(n - len(buf))
            if not part:
                raise ZKError('koneksi diputus mesin')
            buf += part
        return bytes(buf)

    def _read_packet(self):
        top = self._recv_exact(8)
        m1, m2, length = unpack('<HHI', top)
        if (m1, m2) != TCP_MAGIC or not 8 <= length <= 1 << 20:
            raise ZKError(f'paket TCP tidak dikenal: {top.hex()}')
        body = self._recv_exact(length)
        code, _chk, self.hdr_session, self.reply = unpack('<4H', body[:8])
        return code, body[8:]

    def _send(self, command, data=b''):
        reply = self.reply
        chk = _checksum(pack('<4H', command, 0, self.session, reply) + data)
        reply = reply + 1 - USHRT_MAX if reply + 1 >= USHRT_MAX else reply + 1
        buf = pack('<4H', command, chk, self.session, reply) + data
        self.sock.sendall(pack('<HHI', TCP_MAGIC[0], TCP_MAGIC[1], len(buf)) + buf)
        return self._read_packet()

    def get_time(self):
        code, data = self._send(CMD_GET_TIME)
        if code != CMD_ACK_OK:
            raise ZKError(f'jam mesin tidak terbaca (kode {code})')
        return decode_time(unpack('<I', data[:4])[0])

    def option(self, key):
        code, data = self._send(CMD_OPTIONS_RRQ, key.encode() + b'\x00')
        if code != CMD_ACK_OK:
            return None
        return data.split(b'\x00')[0].decode(errors='replace').split('=', 1)[-1]

    def free_data(self):
        self._send(CMD_FREE_DATA)

    def prepare(self, command, fct=0):
        """Siapkan buffer baca → (ukuran, data_langsung). Mesin bisa menjawab datanya sekaligus."""
        code, data = self._send(CMD_PREPARE_BUFFER, pack('<bhii', 1, command, fct, 0))
        if code == CMD_DATA:
            return len(data), data
        if code != CMD_ACK_OK or len(data) < 5:
            raise ZKError(f'mesin menolak baca buffer (kode {code})')
        return unpack('<I', data[1:5])[0], None

    def _read_range(self, start, size):
        code, data = self._send(CMD_READ_BUFFER, pack('<ii', start, size))
        if code == CMD_DATA:
            return data
        if code == CMD_PREPARE_DATA:
            total = unpack('<I', data[:4])[0]
            out = bytearray()
            while len(out) < total:
                c, part = self._read_packet()
                if c != CMD_DATA:
                    raise ZKError(f'potongan data terputus (kode {c})')
                out += part
            c, _ = self._read_packet()
            if c != CMD_ACK_OK:
                raise ZKError(f'akhir potongan data tidak dikonfirmasi (kode {c})')
            return bytes(out)
        raise ZKError(f'mesin menolak baca potongan {start}+{size} (kode {code})')

    def read_from(self, start, end):
        """
        Isi buffer [start, end). Maju sebesar yang DITERIMA — pyzk maju sebesar yang diminta,
        jadi chunk yang dijawab lebih pendek oleh mesin hilang tanpa error.
        """
        out = bytearray()
        while start + len(out) < end:
            part = self._read_range(start + len(out), min(CHUNK_REQUEST, end - start - len(out)))
            if not part:
                raise ZKError(f'mesin mengirim potongan kosong di offset {start + len(out)}')
            out += part
        return bytes(out[:end - start])

    def read_buffer(self, command, fct=0):
        size, inline = self.prepare(command, fct)
        if inline is not None:
            return inline
        try:
            return self.read_from(0, size)
        finally:
            self.free_data()

    def attlog_baru(self, ukuran_lama=None, ekor_lama=None):
        """
        Log absensi sejak pembacaan sebelumnya.

        Buffer ATTLOG = [u32 total][record 22 byte …], urut waktu, record baru di belakang.
        Ukurannya diumumkan saat buffer disiapkan, jadi cukup baca dari ukuran lama — record
        terakhir yang sudah diketahui (`ekor_lama`) dibaca ulang sebagai bukti bahwa isi mesin
        tidak dihapus/diganti; tidak cocok = baca penuh.

        → (byte record baru, ukuran, ekor hex, penuh?)
        """
        size, inline = self.prepare(CMD_ATTLOG_RRQ)
        try:
            data = None
            penuh = True
            if inline is None and ukuran_lama and ekor_lama and size >= ukuran_lama >= 4 + ATT_RECORD:
                awal = ukuran_lama - ATT_RECORD
                potong = self.read_from(awal, size)
                if potong[:ATT_RECORD].hex() == ekor_lama:
                    data, penuh = potong[ATT_RECORD:], False
            if data is None:
                buf = inline if inline is not None else self.read_from(0, size)
                total = unpack('<I', buf[:4])[0] if len(buf) >= 4 else 0
                if total != len(buf) - 4:
                    raise ZKError(f'buffer log tidak utuh ({len(buf)} byte, header {total})')
                data = buf[4:]
        finally:
            if inline is None:
                self.free_data()
        if len(data) % ATT_RECORD:
            raise ZKError(f'format record log bukan {ATT_RECORD} byte ({len(data)} byte) — '
                          'jalankan scripts/absensi/diagnosa-mesin.py')
        if penuh:
            ekor = data[-ATT_RECORD:].hex() if data else None
        else:
            ekor = data[-ATT_RECORD:].hex() if data else ekor_lama
        return data, size, ekor, penuh

    def users(self):
        buf = self.read_buffer(CMD_USERTEMP_RRQ, FCT_USER)
        return parse_users(buf)


def parse_attlog(data):
    """Record 22 byte: uid u16 | PIN ascii[10] | verify u8 | waktu u32 | status tombol u8 | workcode u32."""
    rows = []
    for i in range(0, len(data) - ATT_RECORD + 1, ATT_RECORD):
        uid, pin, verify, ts, punch, workcode = unpack('<H10sBIBI', data[i:i + ATT_RECORD])
        rows.append({'uid': uid, 'pin': pin.split(b'\x00')[0].decode('ascii', 'replace'),
                     'verify': verify, 'time': decode_time(ts), 'punch': punch, 'workcode': workcode})
    return rows


def parse_users(buf):
    """Tabel user: [u32 total][record 72 byte] (record 28 byte di firmware lama)."""
    if len(buf) < 4:
        return []
    total = unpack('<I', buf[:4])[0]
    body = buf[4:4 + total]
    users = []
    if total % 72 == 0:
        for i in range(0, total, 72):
            uid, priv, _pw, name, card, _grp, user_id = unpack('<HB8s24sIx7sx24s', body[i:i + 72])
            users.append((uid, user_id.split(b'\x00')[0], name.split(b'\x00')[0], priv, card))
    elif total % 28 == 0:
        for i in range(0, total, 28):
            uid, priv, _pw, name, card, _grp, _tz, user_id = unpack('<HB5s8sIxBhI', body[i:i + 28])
            users.append((uid, str(user_id).encode(), name.split(b'\x00')[0], priv, card))
    else:
        raise ZKError(f'format tabel user tidak dikenal ({total} byte)')
    return [{'uid': uid, 'device_user_id': pin.decode('ascii', 'replace'),
             'name': name.decode('utf-8', 'replace').strip(), 'role': priv, 'card_no': card}
            for uid, pin, name, priv, card in users if uid or pin]


def to_wib_iso(ts):
    """datetime dari mesin (naif, jam WIB) → ISO 8601 dengan offset +07:00."""
    return ts.replace(tzinfo=WIB).isoformat()


def _baca_lokasi():
    try:
        with open(LOKASI_FILE, 'r', encoding='utf-8') as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _simpan_lokasi(ip, serial):
    try:
        with open(LOKASI_FILE, 'w', encoding='utf-8') as fh:
            json.dump({'ip': ip, 'serial': serial, 'sejak': datetime.now(WIB).isoformat(timespec='seconds')}, fh)
    except Exception as e:
        print(f"⚠️ Gagal menyimpan lokasi mesin: {e}")


def _sambung(ip, seri):
    """ZKMesin tersambung di `ip` + nomor serinya; ZKError kalau tak menjawab / seri lain."""
    m = ZKMesin(ip, DEVICE_PORT, COMM_KEY)
    try:
        m.__enter__()
        s = m.option('~SerialNumber') or ''
        if seri and s != seri:
            raise ZKError(f'nomor seri {s or "?"} bukan {seri}')
        return m, s
    except Exception:
        m.__exit__(None, None, None)
        raise


def _port_terbuka(ip, timeout):
    try:
        socket.create_connection((ip, DEVICE_PORT), timeout=timeout).close()
        return True
    except OSError:
        return False


def cari_mesin(dasar_ip, seri):
    """
    Pindai /24 tempat PC ini menuju `dasar_ip` untuk port mesin, lalu cocokkan nomor seri.
    Tanpa seri yang diketahui, hanya diterima kalau tepat satu mesin ZKTeco yang menjawab.
    → (ZKMesin yang sudah tersambung, seri) — sesinya diteruskan, tidak dibuka ulang: mesin bisa
    menolak sesi yang menyusul terlalu cepat.
    """
    sk = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sk.connect((dasar_ip, 9))  # UDP connect tidak mengirim paket — hanya memilih antarmuka
        lokal = sk.getsockname()[0]
    finally:
        sk.close()
    prefix = lokal.rsplit('.', 1)[0]
    kandidat = [f'{prefix}.{i}' for i in range(1, 255) if f'{prefix}.{i}' != lokal]
    # Alamat yang belum pernah dihubungi PC butuh ARP dulu, dan mesin Wi-Fi lambat menjawab:
    # 0,6 dtk terbukti melewatkan mesin yang baru pindah. Putaran kedua lebih sabar.
    terbuka = []
    for batas in (1.5, 3.0):
        with ThreadPoolExecutor(max_workers=64) as ex:
            terbuka = [ip for ip, ok in zip(kandidat, ex.map(lambda ip: _port_terbuka(ip, batas), kandidat)) if ok]
        if terbuka:
            break
    temu = []
    for ip in terbuka:
        try:
            m, s_ip = _sambung(ip, seri)
        except Exception:
            continue
        if seri:
            return m, s_ip
        m.__exit__(None, None, None)
        temu.append((ip, s_ip))
    if len(temu) == 1:
        time.sleep(3)
        return _sambung(temu[0][0], temu[0][1])
    rincian = ', '.join(f'{ip} ({s or "?"})' for ip, s in temu) if temu else (', '.join(terbuka) or 'tidak ada')
    raise ZKError(f'mesin{" ber-seri " + seri if seri else ""} tidak ditemukan di {prefix}.x '
                  f'(port {DEVICE_PORT} terbuka: {rincian})')


@contextmanager
def buka_mesin():
    """
    Sesi ke mesin yang nomor serinya cocok: alamat terakhir yang berhasil → DEVICE_IP →
    pindai subnet. Alamat yang ditemukan disimpan dan dipakai lebih dulu di siklus berikutnya.
    """
    global ip_aktif
    lokasi = _baca_lokasi()
    seri = SERI_MESIN or lokasi.get('serial') or ''
    urutan = list(dict.fromkeys(ip for ip in (lokasi.get('ip'), DEVICE_IP) if ip))
    galat = []
    m = None
    for ip in urutan:
        try:
            m, s = _sambung(ip, seri)
            break
        except Exception as e:
            galat.append(f'{ip}: {e}')
    if m is None:
        if not CARI_OTOMATIS:
            raise ZKError('; '.join(galat))
        m, s = cari_mesin(urutan[-1], seri)
        print(f"🔎 Mesin pindah alamat: ditemukan di {m.addr[0]} ({'; '.join(galat)})")
    ip_aktif = m.addr[0]
    if (lokasi.get('ip'), lokasi.get('serial')) != (ip_aktif, s):
        _simpan_lokasi(ip_aktif, s)
    try:
        yield m
    finally:
        m.__exit__(None, None, None)


# ── KIRIM KE ERP ─────────────────────────────────────────────────────────────

def load_state():
    try:
        with open(STATE_FILE, 'r', encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return {}


def save_state(state):
    try:
        with open(STATE_FILE, 'w', encoding='utf-8') as fh:
            json.dump(state, fh)
    except Exception as e:
        print(f"⚠️ Gagal menyimpan state agent: {e}")


def siapkan_kiriman(rows):
    """Hanya tap yang akan diterima server, sejak KIRIM_SEJAK, urut waktu."""
    now = datetime.now(WIB)
    usable = []
    for r in rows:
        t = r['time'].replace(tzinfo=WIB)
        if t.date() < KIRIM_SEJAK or t > now + MAX_FUTURE or t < now - MAX_PAST:
            continue
        usable.append((t, {
            "device_user_id": r['pin'],
            "punch_time": to_wib_iso(r['time']),
            # Kode tombol (0 Masuk, 1 Pulang, 4 Lembur Masuk, 5 Lembur Pulang); cara verifikasi
            # (1 = sidik jari) terpisah — dulu agent mengirim verifikasi sebagai status.
            "status": str(r['punch']),
            "punch": PUNCH_LABEL.get(r['punch'], str(r['punch'])),
            "verify_type": str(r['verify']),
        }))
    usable.sort(key=lambda x: x[0])
    return [l for _, l in usable], len(rows) - len(usable)


def kirim_users(users, headers, state):
    """Kirim daftar user mesin hanya kalau berubah sejak kiriman terakhir yang diterima."""
    sidik = json.dumps(sorted((u["device_user_id"], u["name"]) for u in users), ensure_ascii=False)
    if not users or state.get('usersSent') == sidik:
        return
    payload = {
        "device": {"agent_device_id": DEVICE_SN, "name": DEVICE_NAME, "connection_type": "wlan", "ip": ip_aktif, "port": DEVICE_PORT},
        "users": [{**u, "uid": str(u["uid"]), "role": str(u["role"]), "card_no": str(u["card_no"] or '')} for u in users],
    }
    try:
        res = requests.post(f"{SERVER_URL}/attendance/agent/device-users", json=payload, headers=headers, timeout=60)
    except Exception as err:
        print(f"⚠️ Gagal mengirim daftar user mesin: {err}")
        return
    if res.status_code != 200:
        print(f"⚠️ Daftar user mesin ditolak ({res.status_code}): {res.text[:300]}")
        return
    state['usersSent'] = sidik
    save_state(state)
    print(f"👥 {len(users)} user mesin dikirim ke ERP (untuk mapping karyawan).")


def sync_logs():
    """Satu siklus. True = mesin terbaca dan semua kiriman diterima server."""
    now_str = datetime.now(WIB).isoformat()
    state = load_state()

    # None = mesin tidak terbaca (beda dengan [] = terbaca, memang tidak ada log baru).
    rows = None
    users = None
    error = None
    ukuran = ekor = penuh = None
    try:
        users_lalu = datetime.fromisoformat(state['usersReadAt']) if state.get('usersReadAt') else None
    except ValueError:
        users_lalu = None
    perlu_users = users_lalu is None or datetime.now(WIB) - users_lalu >= USERS_INTERVAL
    try:
        with buka_mesin() as m:
            data, ukuran, ekor, penuh = m.attlog_baru(state.get('attlogSize'), state.get('attlogTail'))
            rows = parse_attlog(data)
            if perlu_users or penuh:
                try:
                    users = m.users()
                    state['usersReadAt'] = datetime.now(WIB).isoformat()
                except Exception as e:
                    print(f"⚠️ Daftar user mesin tidak terbaca: {e}")
    except Exception as e:
        error = f"Mesin tidak terbaca: {e}"
        print(f"⚠️ {error}")
    reachable = rows is not None
    logs, skipped = siapkan_kiriman(rows or [])
    if reachable and (penuh or rows):
        print(f"[{datetime.now(WIB):%H:%M:%S}] {'Baca penuh' if penuh else 'Log baru'}: {len(rows)} tap di mesin, "
              f"{len(logs)} akan dikirim")

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {AGENT_SECRET}",
        "x-agent-secret": AGENT_SECRET
    }
    if users:
        kirim_users(users, headers, state)

    # Mesin tak terbaca → satu kiriman kosong berstatus offline. Tanpa log baru → detak "online".
    batches = [logs[i:i + BATCH_SIZE] for i in range(0, len(logs), BATCH_SIZE)] or [[]]
    inserted = 0
    for batch in batches:
        payload = {
            "device": {
                "agent_device_id": DEVICE_SN,
                "name": DEVICE_NAME,
                "connection_type": "wlan",
                "ip": ip_aktif,
                "port": DEVICE_PORT,
                # 'offline' = agent jalan tapi mesin tidak terbaca — ERP menampilkannya
                # di tab Device, bukan "online, baru sinkron".
                "status": "online" if reachable else "offline",
                "error": None if reachable else error[:300],
            },
            "sync_started_at": now_str,
            "sync_finished_at": datetime.now(WIB).isoformat(),
            "logs": batch,
        }
        try:
            res = requests.post(f"{SERVER_URL}/attendance/agent/sync-logs", json=payload, headers=headers, timeout=60)
        except Exception as err:
            print(f"❌ HTTP Error ke ERP Server: {err}")
            return False
        if res.status_code != 200:
            print(f"❌ Response Error ({res.status_code}): {res.text}")
            return False
        if not reachable:
            print("📴 Mesin tidak terbaca — status OFFLINE dilaporkan ke ERP.")
            return False
        data_res = res.json()
        inserted += data_res.get('inserted', 0)
        for w in data_res.get('warnings') or []:
            print(f"⚠️ {w}")

    # Posisi baca maju hanya kalau SEMUA batch diterima; batch yang gagal dibaca ulang siklus
    # berikutnya (duplikat dilewati server).
    state['attlogSize'] = ukuran
    state['attlogTail'] = ekor
    state.pop('lastPunchTime', None)  # agent pyzk lama
    save_state(state)
    if logs or penuh:
        note = f", {skipped} tidak dikirim (sebelum {KIRIM_SEJAK} / jam di luar batas)" if skipped else ""
        print(f"🎉 Sync Berhasil! {len(logs)} dikirim, {inserted} log baru tersimpan di ERP{note}.")
    return True


# ── UJI & ARSIP ──────────────────────────────────────────────────────────────

def uji():
    """Baca penuh, tampilkan ringkasan yang AKAN dikirim. Tidak mengirim, tidak menulis state."""
    t0 = time.monotonic()
    with buka_mesin() as m:
        jam, jam_pc = m.get_time(), datetime.now(WIB)
        data, ukuran, _, _ = m.attlog_baru()
        users = m.users()
    rows = parse_attlog(data)
    logs, skipped = siapkan_kiriman(rows)
    print(f"Mesin {ip_aktif}: jam {jam:%Y-%m-%d %H:%M:%S} (PC {jam_pc:%H:%M:%S} WIB), "
          f"{len(users)} user, {len(rows)} tap ({ukuran} byte, {time.monotonic() - t0:.1f} dtk)")
    if rows:
        print(f"  tap pertama {rows[0]['time']}, terakhir {rows[-1]['time']}")
    print(f"  akan dikirim sejak {KIRIM_SEJAK}: {len(logs)} tap, {skipped} tidak dikirim")
    hitung = {}
    for l in logs:
        hitung[l['status']] = hitung.get(l['status'], 0) + 1
    print(f"  per kode tombol: {dict(sorted(hitung.items()))}")
    for l in logs[-5:]:
        print(f"  contoh: PIN {l['device_user_id']:>4} {l['punch_time']} status={l['status']} {l['punch']}")
    return True


def tulis_json_jika_berubah(path, isi):
    teks = json.dumps(isi, ensure_ascii=False, indent=1)
    try:
        with open(path, 'r', encoding='utf-8') as fh:
            if fh.read() == teks:
                return False
    except FileNotFoundError:
        pass
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        fh.write(teks)
    os.replace(tmp, path)
    return True


def arsip(folder):
    """
    Tarik log ke folder arsip: mentah/attlog.bin (salinan record mesin, ditambah di belakang),
    lalu bulanan/YYYY-MM.json dan mingguan/YYYY-Www.json (minggu ISO) yang isinya berubah.
    """
    mentah = os.path.join(folder, 'mentah')
    os.makedirs(mentah, exist_ok=True)
    cache_path = os.path.join(mentah, 'attlog.bin')
    try:
        with open(cache_path, 'rb') as fh:
            cache = fh.read()
    except FileNotFoundError:
        cache = b''
    ukuran_lama = 4 + len(cache) if cache else None
    ekor_lama = cache[-ATT_RECORD:].hex() if cache else None

    terakhir = None
    for coba in range(3):
        try:
            with buka_mesin() as m:
                jam = m.get_time()
                sn = m.option('~SerialNumber')
                model = m.option('~DeviceName')
                data, ukuran, _, penuh = m.attlog_baru(ukuran_lama, ekor_lama)
                users = m.users()
            break
        except Exception as e:
            # Mesin melayani satu sesi — bisa sedang dibaca agent ERP.
            terakhir = e
            print(f"⚠️ Percobaan {coba + 1}: mesin tidak terbaca ({e})")
            time.sleep(20)
    else:
        raise ZKError(f'mesin tidak terbaca sesudah 3 percobaan: {terakhir}')

    if penuh and cache and not data.startswith(cache):
        # Isi mesin dihapus/diganti: salinan lama disimpan, tidak ditimpa.
        os.replace(cache_path, os.path.join(mentah, f'attlog-sampai-{datetime.now(WIB):%Y%m%d-%H%M}.bin'))
        cache = b''
        print("⚠️ Isi log mesin tidak lagi menyambung dengan salinan lokal — salinan lama diarsipkan.")
    if penuh:
        cache = data
    else:
        cache = cache + data
    if penuh or data:
        with open(cache_path + '.tmp', 'wb') as fh:
            fh.write(cache)
        os.replace(cache_path + '.tmp', cache_path)

    # Semua salinan (termasuk yang diarsipkan) → satu daftar tap, tanpa duplikat.
    rows, seen = [], set()
    for nama in sorted(os.listdir(mentah)):
        if nama.startswith('attlog') and nama.endswith('.bin'):
            with open(os.path.join(mentah, nama), 'rb') as fh:
                for r in parse_attlog(fh.read()):
                    kunci = (r['uid'], r['pin'], r['time'], r['punch'])
                    if kunci not in seen:
                        seen.add(kunci)
                        rows.append(r)
    rows.sort(key=lambda r: r['time'])

    # Nama hanya untuk slot mesin yang PIN-nya masih sama. PIN pernah dipindah antar slot
    # (lihat docs/ABSENSI_MESIN_DIAGNOSA.md); tap PIN lama tidak ditebak pemiliknya.
    slot = {u['uid']: u for u in users}
    mesin = {'sn': sn, 'model': model, 'ip': ip_aktif}
    keterangan = ('waktu = jam mesin (WIB). status: 0 masuk, 1 pulang, 4 lembur masuk, 5 lembur pulang. '
                  'nama kosong = PIN itu sekarang tidak dipegang slot mesin yang sama (PIN pernah dipindah).')
    periode = {}
    for r in rows:
        u = slot.get(r['uid'])
        tap = {
            'id_mesin': r['pin'],
            'nama': u['name'] if u and u['device_user_id'] == r['pin'] else None,
            'waktu': to_wib_iso(r['time']),
            'status': r['punch'],
            'status_label': STATUS_ARSIP.get(r['punch'], str(r['punch'])),
            'verifikasi': r['verify'],
            'uid': r['uid'],
        }
        y, w, _ = r['time'].isocalendar()
        periode.setdefault(('bulanan', r['time'].strftime('%Y-%m')), []).append(tap)
        periode.setdefault(('mingguan', f'{y}-W{w:02d}'), []).append(tap)

    berubah = []
    for (jenis, kode), taps in sorted(periode.items()):
        os.makedirs(os.path.join(folder, jenis), exist_ok=True)
        isi = {'periode': kode, 'mesin': mesin, 'jumlah': len(taps), 'keterangan': keterangan, 'tap': taps}
        if tulis_json_jika_berubah(os.path.join(folder, jenis, f'{kode}.json'), isi):
            berubah.append(f'{jenis}/{kode}')
    tulis_json_jika_berubah(os.path.join(folder, 'user-mesin.json'), {
        'mesin': mesin,
        'user': [{'uid': u['uid'], 'id_mesin': u['device_user_id'], 'nama': u['name'], 'admin': u['role'] == 14}
                 for u in sorted(users, key=lambda u: u['uid'])],
    })
    tulis_json_jika_berubah(os.path.join(folder, 'status.json'), {
        'ditarik': datetime.now(WIB).isoformat(timespec='seconds'),
        'jam_mesin': jam.isoformat(),
        'mesin': mesin,
        'ukuran_buffer': ukuran,
        'baca': 'penuh' if penuh else 'inkremental',
        'tap_baru': len(data) // ATT_RECORD,
        'tap_total': len(rows),
        'tap_pertama': to_wib_iso(rows[0]['time']) if rows else None,
        'tap_terakhir': to_wib_iso(rows[-1]['time']) if rows else None,
        'berkas_diperbarui': berubah,
    })
    print(f"[{datetime.now(WIB):%Y-%m-%d %H:%M}] Arsip: {len(data) // ATT_RECORD} tap baru "
          f"({'penuh' if penuh else 'inkremental'}), total {len(rows)}, {len(berubah)} berkas diperbarui")
    return True


# ── MAIN ─────────────────────────────────────────────────────────────────────

def main():
    if OPSI.arsip:
        try:
            return 0 if arsip(os.path.abspath(OPSI.arsip)) else 1
        except Exception as e:
            print(f"❌ Arsip gagal: {e}")
            return 1
    if OPSI.uji:
        return 0 if uji() else 1

    if len(AGENT_SECRET) < 16:
        print("AGENT_SECRET belum di-set (minimal 16 karakter, sama dengan ATTENDANCE_AGENT_TOKEN di Worker).")
        return 1
    if requests is None:
        print("Pustaka requests belum terpasang. Jalankan: pip install requests")
        return 1

    print("====================================================")
    print(f"🚀 LACOS ERP - Agent Absensi ({datetime.now(WIB):%Y-%m-%d %H:%M} WIB)")
    lokasi = _baca_lokasi()
    print(f"📡 IP Mesin      : {lokasi.get('ip') or DEVICE_IP}:{DEVICE_PORT}"
          f"{' (dicari otomatis kalau pindah)' if CARI_OTOMATIS else ''}")
    print(f"🌐 ERP Server   : {SERVER_URL}")
    print(f"📅 Kirim sejak   : {KIRIM_SEJAK}")
    jadwal = ', '.join(f':{m:02d}' for m in MENIT_BACA)
    print(f"⏱️ Jadwal baca   : {'sekali' if OPSI.sekali else f'tiap jam menit {jadwal}'}")
    print("====================================================")
    if OPSI.sekali:
        return 0 if sync_logs() else 1
    # Tidak membaca saat baru menyala: agent bisa dinyalakan ulang Task Scheduler kapan saja,
    # termasuk di tengah antrean tap. Tunggu jadwal berikutnya.
    print(f"⏳ Baca pertama {jadwal_berikutnya(datetime.now(WIB)):%H:%M} WIB")
    while True:
        nanti = jadwal_berikutnya(datetime.now(WIB))
        time.sleep(max(1.0, (nanti - datetime.now(WIB)).total_seconds()))
        try:
            sync_logs()
        except Exception as e:
            # Satu siklus yang gagal tak terduga tidak boleh menghentikan agent.
            print(f"❌ Siklus gagal: {e}")


def jadwal_berikutnya(now):
    """Waktu baca berikutnya sesudah `now`: menit MENIT_BACA di jam ini atau jam berikutnya."""
    jam_ini = now.replace(minute=0, second=0, microsecond=0)
    for dasar in (jam_ini, jam_ini + timedelta(hours=1)):
        for menit in MENIT_BACA:
            t = dasar + timedelta(minutes=menit)
            if t > now:
                return t
    raise AssertionError('MENIT_BACA kosong')


if __name__ == "__main__":
    sys.exit(main())
