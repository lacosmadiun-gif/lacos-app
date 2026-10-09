# -*- coding: utf-8 -*-
"""
LACOS ERP — Local Wi-Fi Attendance Agent (Python + PyZK)
--------------------------------------------------------
Agent lokal Python menggunakan library pyzk untuk menarik log dari Mesin Absensi
Non-ADMS (ZKTeco, Solution, Fingerspot, dll) via Wi-Fi / IP Lokal Port 4370.

Prasyarat:
    pip install pyzk requests

Jalankan:
    AGENT_SECRET=<sama dengan ATTENDANCE_AGENT_TOKEN di Worker> python scripts/attendance-agent.py 192.168.1.10
"""

import sys
import io
import json
import time
import os
import requests
from datetime import datetime, timedelta, timezone

# Windows UTF-8 stdout fix
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

try:
    from zk import ZK, const
except ImportError:
    ZK = None

# Mesin absensi menyimpan jam lokal kantor (WIB) tanpa zona waktu. Offset ini
# ditempelkan ke setiap timestamp supaya server tidak perlu menebak — dulu waktu
# terkirim tanpa zona dan terbaca sebagai UTC, sehingga semua tap bergeser 7 jam.
WIB = timezone(timedelta(hours=7))

# Ambil IP dari Argumen CLI atau Environment (Default IP kantor user: 192.168.1.10)
cli_ip = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('-') else None

# ── KONFIGURASI ──
DEVICE_IP = cli_ip or os.getenv('DEVICE_IP', '192.168.1.10')
DEVICE_PORT = int(os.getenv('DEVICE_PORT', '4370'))
DEVICE_SN = os.getenv('DEVICE_SN', 'ZKT-LOCAL-01')
DEVICE_NAME = os.getenv('DEVICE_NAME', 'ZKTeco Wi-Fi Kantor')
SERVER_URL = os.getenv('SERVER_URL', 'https://db-app-worker.lacosmadiun.workers.dev')
# WAJIB diisi — tidak ada nilai default. Dulu nilai default tertulis di repo dan
# selalu diterima server.
AGENT_SECRET = os.getenv('AGENT_SECRET', '')
INTERVAL_SECONDS = int(os.getenv('INTERVAL_SECONDS', '30'))
STATE_FILE = os.getenv('STATE_FILE', os.path.join(os.path.dirname(os.path.abspath(__file__)), '.attendance-agent-state.json'))
# Log dikirim ulang mulai 1 hari sebelum log terakhir yang tercatat (jaga-jaga
# jam mesin mundur). Duplikat dilewati server.
RESEND_OVERLAP = timedelta(days=1)

if len(AGENT_SECRET) < 16:
    print("AGENT_SECRET belum di-set (minimal 16 karakter, sama dengan ATTENDANCE_AGENT_TOKEN di Worker).")
    sys.exit(1)

# Tanpa pyzk agent tidak bisa membaca mesin sama sekali. Dulu kondisi ini diam-diam
# menghasilkan log kosong yang dilaporkan "online" — 278 sinkron tanpa satu tap pun.
if ZK is None:
    print("Pustaka pyzk belum terpasang. Jalankan: pip install pyzk requests")
    sys.exit(1)

print("====================================================")
print("🚀 LACOS ERP - Python Wi-Fi Attendance Agent Running")
print(f"📡 IP Mesin      : {DEVICE_IP}:{DEVICE_PORT}")
print(f"🌐 ERP Server   : {SERVER_URL}")
print(f"⏱️ Interval Pull : Tiap {INTERVAL_SECONDS} detik")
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


def read_records(force_udp):
    zk = ZK(DEVICE_IP, port=DEVICE_PORT, timeout=5, password=0, force_udp=force_udp, ommit_ping=False)
    conn = zk.connect()
    print(f"✅ Terhubung ke mesin absensi{' UDP' if force_udp else ''} ({DEVICE_IP})!")
    try:
        return [{
            "device_user_id": str(rec.user_id),
            "punch_time": to_wib_iso(rec.timestamp),
            "status": str(rec.status),
            "punch": "check_out" if str(rec.status) == "1" else "check_in",
        } for rec in conn.get_attendance()]
    finally:
        conn.disconnect()


def sync_logs():
    now_str = datetime.now(WIB).isoformat()
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Menghubungkan ke mesin fingerprint ({DEVICE_IP})...")

    # None = mesin tidak terbaca (beda dengan [] = terbaca, memang belum ada log).
    logs = None
    error = None
    try:
        logs = read_records(False)
    except Exception as e:
        print(f"⚠️ Gagal komunikasi ZKProtocol ({DEVICE_IP}): {e}")
        try:
            logs = read_records(True)
        except Exception as e2:
            print(f"⚠️ Gagal komunikasi UDP ZKProtocol ({DEVICE_IP}): {e2}")
            error = f"Mesin {DEVICE_IP}:{DEVICE_PORT} tidak terjangkau: {e2}"
    reachable = logs is not None
    logs = logs or []

    # Sinkronisasi inkremental: hanya log sejak log terakhir yang sudah terkirim.
    state = load_state()
    fresh = logs
    last = state.get('lastPunchTime')
    if last:
        try:
            since = datetime.fromisoformat(last) - RESEND_OVERLAP
            fresh = [l for l in logs if l["punch_time"] and datetime.fromisoformat(l["punch_time"]) >= since]
        except ValueError:
            fresh = logs
    stamps = [l["punch_time"] for l in logs if l["punch_time"]]
    newest = max(stamps, key=lambda s: datetime.fromisoformat(s)) if stamps else last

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
        "logs": fresh
    }

    try:
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {AGENT_SECRET}",
            "x-agent-secret": AGENT_SECRET
        }
        res = requests.post(f"{SERVER_URL}/attendance/agent/sync-logs", json=payload, headers=headers, timeout=30)
        if res.status_code == 200:
            data = res.json()
            if not reachable:
                print("📴 Mesin tidak terbaca — status OFFLINE dilaporkan ke ERP.")
                return
            if newest:
                state['lastPunchTime'] = newest
                save_state(state)
            print(f"🎉 Sync Berhasil! {len(logs)} log di mesin, {len(fresh)} dikirim, {data.get('inserted', 0)} log baru tersimpan di ERP.")
        else:
            print(f"❌ Response Error ({res.status_code}): {res.text}")
    except Exception as err:
        print(f"❌ HTTP Error ke ERP Server: {err}")


if __name__ == "__main__":
    while True:
        sync_logs()
        time.sleep(INTERVAL_SECONDS)
