# -*- coding: utf-8 -*-
"""
LACOS ERP — Local Wi-Fi Attendance Agent (Python + PyZK)
--------------------------------------------------------
Agent lokal Python menggunakan library pyzk untuk menarik log dari Mesin Absensi
Non-ADMS (ZKTeco, Solution, Fingerspot, dll) via Wi-Fi / IP Lokal Port 4370.
Satu-satunya agent yang didukung — agent Node.js (scripts/attendance-agent.js) dihentikan
karena tidak bisa men-decode semua format record mesin.

Cara biasa (Windows): pemasang sekali tempel — Python, pyzk, tes baca mesin, lalu agent
menyala sendiri tiap Windows login (Task Scheduler, tanpa jendela):
    irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex
Pemasang menulis agent-config.json di samping file ini; variabel lingkungan dengan nama
yang sama (huruf besar) menimpanya.

Manual:
    pip install pyzk requests
    $env:AGENT_SECRET="<sama dengan ATTENDANCE_AGENT_TOKEN di Worker>"; python attendance-agent.py 192.168.1.10
    python attendance-agent.py --sekali     # satu kali sinkron lalu keluar (exit 0 = berhasil)
"""

import sys
import io
import json
import time
import os
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))

# pythonw (dipakai Task Scheduler supaya tidak ada jendela) tidak punya stdout/stderr:
# keluaran ditulis ke agent.log di samping agent, digulir di 2 MB.
if sys.stdout is None or sys.stderr is None:
    log_path = os.path.join(HERE, 'agent.log')
    try:
        if os.path.getsize(log_path) > 2 * 1024 * 1024:
            os.replace(log_path, log_path + '.1')
    except OSError:
        pass
    sys.stdout = sys.stderr = open(log_path, 'a', encoding='utf-8', errors='replace', buffering=1)
else:
    # Windows UTF-8 stdout fix
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace', line_buffering=True)

try:
    import requests
except ImportError:
    requests = None

try:
    from zk import ZK, const
except ImportError:
    ZK = None

# Mesin absensi menyimpan jam lokal kantor (WIB) tanpa zona waktu. Offset ini
# ditempelkan ke setiap timestamp supaya server tidak perlu menebak — dulu waktu
# terkirim tanpa zona dan terbaca sebagai UTC, sehingga semua tap bergeser 7 jam.
WIB = timezone(timedelta(hours=7))

ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
SEKALI = '--sekali' in sys.argv[1:]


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
DEVICE_IP = (ARGS[0] if ARGS else None) or setting('device_ip', '192.168.1.10')
DEVICE_PORT = int(setting('device_port', '4370'))
# Comm Key (Komunikasi → Kunci/Comm Key di mesin). 0 = tanpa kunci, bawaan pabrik.
COMM_KEY = int(setting('comm_key', '0'))
DEVICE_SN = setting('device_sn', 'ZKT-LOCAL-01')
DEVICE_NAME = setting('device_name', 'ZKTeco Wi-Fi Kantor')
SERVER_URL = setting('server_url', 'https://api.lacosindonesia.com').rstrip('/')
# WAJIB diisi — tidak ada nilai default. Dulu nilai default tertulis di repo dan
# selalu diterima server.
AGENT_SECRET = setting('agent_secret', '')
INTERVAL_SECONDS = int(setting('interval_seconds', '30'))
STATE_FILE = setting('state_file', os.path.join(HERE, '.attendance-agent-state.json'))
# Log dikirim ulang mulai 1 hari sebelum log terakhir yang tercatat (jaga-jaga
# jam mesin mundur). Duplikat dilewati server.
RESEND_OVERLAP = timedelta(days=1)
# Server menolak kiriman > 20.000 log (413). Kiriman pertama = seluruh isi mesin, jadi dikirim
# per 5.000 dan state maju per batch yang DITERIMA — batch yang gagal diulang siklus berikutnya.
BATCH_SIZE = 5000
# Sama dengan batas server (attendance-handler.js): tap > 10 menit di masa depan atau > 400 hari
# lalu ditolak di sana. Tap "masa depan" (jam mesin salah) juga tidak boleh menjadi lastPunchTime:
# dulu satu tap bertahun 2030 membuat semua tap sesudahnya tidak pernah terkirim lagi.
MAX_FUTURE = timedelta(minutes=10)
MAX_PAST = timedelta(days=400)

if len(AGENT_SECRET) < 16:
    print("AGENT_SECRET belum di-set (minimal 16 karakter, sama dengan ATTENDANCE_AGENT_TOKEN di Worker).")
    sys.exit(1)

# Tanpa pyzk agent tidak bisa membaca mesin sama sekali. Dulu kondisi ini diam-diam
# menghasilkan log kosong yang dilaporkan "online" — 278 sinkron tanpa satu tap pun.
if ZK is None or requests is None:
    print("Pustaka pyzk/requests belum terpasang. Jalankan: pip install pyzk requests")
    sys.exit(1)

print("====================================================")
print(f"🚀 LACOS ERP - Python Wi-Fi Attendance Agent Running ({datetime.now(WIB):%Y-%m-%d %H:%M} WIB)")
print(f"📡 IP Mesin      : {DEVICE_IP}:{DEVICE_PORT}")
print(f"🌐 ERP Server   : {SERVER_URL}")
print(f"⏱️ Interval Pull : {'sekali' if SEKALI else f'Tiap {INTERVAL_SECONDS} detik'}")
print("====================================================")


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


def to_wib_iso(ts):
    """datetime dari mesin (naif, jam WIB) → ISO 8601 dengan offset +07:00."""
    if not ts:
        return None
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=WIB)
    return ts.isoformat()


def read_device(force_udp):
    # ommit_ping: pyzk memanggil ping.exe sebelum konek — di bawah pythonw tiap panggilan
    # memunculkan jendela hitam sekejap (tiap 30 detik). Koneksi TCP/UDP sendiri sudah
    # membuktikan mesin terjangkau.
    zk = ZK(DEVICE_IP, port=DEVICE_PORT, timeout=5, password=COMM_KEY, force_udp=force_udp, ommit_ping=True)
    conn = zk.connect()
    print(f"✅ Terhubung ke mesin absensi{' UDP' if force_udp else ''} ({DEVICE_IP})!")
    try:
        records = [{
            "device_user_id": str(rec.user_id),
            "punch_time": to_wib_iso(rec.timestamp),
            "status": str(rec.status),
            "punch": "check_out" if str(rec.status) == "1" else "check_in",
        } for rec in conn.get_attendance()]
        # Nama user di mesin → ERP menautkan PIN ke karyawan bernama sama (tab Mapping).
        try:
            users = [{
                "device_user_id": str(u.user_id),
                "uid": str(u.uid),
                "name": u.name,
                "card_no": str(u.card or ''),
                "role": str(u.privilege),
            } for u in conn.get_users()]
        except Exception as e:
            print(f"⚠️ Daftar user mesin tidak terbaca: {e}")
            users = None
        return records, users
    finally:
        conn.disconnect()


def kirim_users(users, headers, state):
    """Kirim daftar user mesin hanya kalau berubah sejak kiriman terakhir yang diterima."""
    sidik = json.dumps(sorted((u["device_user_id"], u["name"]) for u in users), ensure_ascii=False)
    if not users or state.get('usersSent') == sidik:
        return
    payload = {
        "device": {"agent_device_id": DEVICE_SN, "name": DEVICE_NAME, "connection_type": "wlan", "ip": DEVICE_IP, "port": DEVICE_PORT},
        "users": users,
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
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Menghubungkan ke mesin fingerprint ({DEVICE_IP})...")

    # None = mesin tidak terbaca (beda dengan [] = terbaca, memang belum ada log).
    logs = None
    users = None
    error = None
    try:
        logs, users = read_device(False)
    except Exception as e:
        print(f"⚠️ Gagal komunikasi ZKProtocol ({DEVICE_IP}): {e}")
        try:
            logs, users = read_device(True)
        except Exception as e2:
            print(f"⚠️ Gagal komunikasi UDP ZKProtocol ({DEVICE_IP}): {e2}")
            error = f"Mesin {DEVICE_IP}:{DEVICE_PORT} tidak terjangkau: {e2}"
    reachable = logs is not None
    logs = logs or []

    # Hanya tap yang akan diterima server, urut waktu (batch & state maju berurutan).
    now = datetime.now(WIB)
    usable = []
    for l in logs:
        try:
            t = datetime.fromisoformat(l["punch_time"]) if l["punch_time"] else None
        except ValueError:
            t = None
        if t is None or t > now + MAX_FUTURE or t < now - MAX_PAST:
            continue
        usable.append((t, l))
    usable.sort(key=lambda x: x[0])
    skipped = len(logs) - len(usable)

    # Sinkronisasi inkremental: hanya log sejak log terakhir yang sudah terkirim.
    state = load_state()
    fresh = usable
    last = state.get('lastPunchTime')
    if last:
        try:
            last_dt = datetime.fromisoformat(last)
            # State dari agent lama bisa berisi tap "masa depan" — abaikan supaya tidak macet.
            if last_dt <= now + MAX_FUTURE:
                since = last_dt - RESEND_OVERLAP
                fresh = [x for x in usable if x[0] >= since]
        except ValueError:
            fresh = usable

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {AGENT_SECRET}",
        "x-agent-secret": AGENT_SECRET
    }
    if users:
        kirim_users(users, headers, state)

    # Mesin tak terbaca → satu kiriman kosong berstatus offline.
    batches = [fresh[i:i + BATCH_SIZE] for i in range(0, len(fresh), BATCH_SIZE)] or [[]]
    inserted = 0
    sent = 0
    for batch in batches:
        payload = {
            "device": {
                "agent_device_id": DEVICE_SN,
                "name": DEVICE_NAME,
                "connection_type": "wlan",
                "ip": DEVICE_IP,
                "port": DEVICE_PORT,
                # 'offline' = agent jalan tapi mesin tidak terbaca — ERP menampilkannya
                # di tab Device, bukan "online, baru sinkron".
                "status": "online" if reachable else "offline",
                "error": None if reachable else error[:300],
            },
            "sync_started_at": now_str,
            "sync_finished_at": datetime.now(WIB).isoformat(),
            "logs": [l for _, l in batch]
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
        data = res.json()
        inserted += data.get('inserted', 0)
        sent += len(batch)
        for w in data.get('warnings') or []:
            print(f"⚠️ {w}")
        if batch:
            state['lastPunchTime'] = batch[-1][0].isoformat()
            save_state(state)

    note = f", {skipped} dilewati (jam di luar batas)" if skipped else ""
    print(f"🎉 Sync Berhasil! {len(logs)} log di mesin, {sent} dikirim, {inserted} log baru tersimpan di ERP{note}.")
    return True


if __name__ == "__main__":
    if SEKALI:
        sys.exit(0 if sync_logs() else 1)
    while True:
        try:
            sync_logs()
        except Exception as e:
            # Satu siklus yang gagal tak terduga tidak boleh menghentikan agent.
            print(f"❌ Siklus gagal: {e}")
        time.sleep(INTERVAL_SECONDS)
