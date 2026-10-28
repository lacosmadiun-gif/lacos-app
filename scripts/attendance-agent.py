# -*- coding: utf-8 -*-
"""
LACOS ERP — Local Wi-Fi Attendance Agent (Python + PyZK)
--------------------------------------------------------
Agent lokal Python menggunakan library pyzk untuk menarik log dari Mesin Absensi
Non-ADMS (ZKTeco, Solution, Fingerspot, dll) via Wi-Fi / IP Lokal Port 4370.
Satu-satunya agent yang didukung — agent Node.js (attendance-agent.js) dihentikan
karena tidak bisa men-decode semua format record mesin.

Prasyarat:
    pip install pyzk requests

Jalankan (Windows PowerShell):
    $env:AGENT_SECRET="<sama dengan ATTENDANCE_AGENT_TOKEN di Worker>"; python scripts/attendance-agent.py 192.168.1.10
Windows CMD:
    set AGENT_SECRET=<secret> && python scripts/attendance-agent.py 192.168.1.10
Linux/macOS:
    AGENT_SECRET=<secret> python3 scripts/attendance-agent.py 192.168.1.10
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


PUNCH_LABEL = {"0": "check_in", "1": "check_out", "4": "ot_in", "5": "ot_out"}


def read_records(force_udp):
    zk = ZK(DEVICE_IP, port=DEVICE_PORT, timeout=5, password=0, force_udp=force_udp, ommit_ping=False)
    conn = zk.connect()
    print(f"✅ Terhubung ke mesin absensi{' UDP' if force_udp else ''} ({DEVICE_IP})!")
    try:
        # pyzk: `punch` = tombol yang ditekan (0 Masuk, 1 Pulang, 4 Lembur Masuk, 5 Lembur Pulang),
        # `status` = cara verifikasi (sidik jari, wajah, ...). ERP membaca tombol dari kolom
        # `status` — sama dengan ADMS — untuk lembur. Dulu `status` berisi cara verifikasi.
        return [{
            "device_user_id": str(rec.user_id),
            "punch_time": to_wib_iso(rec.timestamp),
            "status": str(rec.punch),
            "punch": PUNCH_LABEL.get(str(rec.punch), str(rec.punch)),
            "verify_type": str(rec.status),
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
            return
        if res.status_code != 200:
            print(f"❌ Response Error ({res.status_code}): {res.text}")
            return
        if not reachable:
            print("📴 Mesin tidak terbaca — status OFFLINE dilaporkan ke ERP.")
            return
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


if __name__ == "__main__":
    while True:
        sync_logs()
        time.sleep(INTERVAL_SECONDS)
