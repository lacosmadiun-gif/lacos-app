# -*- coding: utf-8 -*-
"""
LACOS ERP — Local Wi-Fi Attendance Agent (Python + PyZK)
--------------------------------------------------------
Agent lokal Python menggunakan library pyzk untuk menarik log dari Mesin Absensi
Non-ADMS (ZKTeco, Solution, Fingerspot, dll) via Wi-Fi / IP Lokal Port 4370.

Prasyarat:
    pip install pyzk requests

Jalankan:
    python scripts/attendance-agent.py 192.168.1.10
"""

import sys
import io
import time
import os
import requests
from datetime import datetime

# Windows UTF-8 stdout fix
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

try:
    from zk import ZK, const
except ImportError:
    ZK = None

# Ambil IP dari Argumen CLI atau Environment (Default IP kantor user: 192.168.1.10)
cli_ip = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('-') else None

# ── KONFIGURASI ──
DEVICE_IP = cli_ip or os.getenv('DEVICE_IP', '192.168.1.10')
DEVICE_PORT = int(os.getenv('DEVICE_PORT', '4370'))
DEVICE_SN = os.getenv('DEVICE_SN', 'ZKT-LOCAL-01')
DEVICE_NAME = os.getenv('DEVICE_NAME', 'ZKTeco Wi-Fi Kantor')
SERVER_URL = os.getenv('SERVER_URL', 'https://db-app-worker.lacosmadiun.workers.dev')
AGENT_SECRET = os.getenv('AGENT_SECRET', 'lacos-attendance-agent-secret')
INTERVAL_SECONDS = int(os.getenv('INTERVAL_SECONDS', '30'))

print("====================================================")
print("🚀 LACOS ERP - Python Wi-Fi Attendance Agent Running")
print(f"📡 IP Mesin      : {DEVICE_IP}:{DEVICE_PORT}")
print(f"🌐 ERP Server   : {SERVER_URL}")
print(f"⏱️ Interval Pull : Tiap {INTERVAL_SECONDS} detik")
print("====================================================")

def sync_logs():
    now_str = datetime.now().isoformat()
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Menghubungkan ke mesin fingerprint ({DEVICE_IP})...")
    
    logs = []
    if ZK is not None:
        zk = ZK(DEVICE_IP, port=DEVICE_PORT, timeout=5, password=0, force_udp=False, ommit_ping=False)
        try:
            conn = zk.connect()
            print(f"✅ Terhubung ke mesin absensi ({DEVICE_IP})!")
            att_records = conn.get_attendance()
            for rec in att_records:
                logs.append({
                    "device_user_id": str(rec.user_id),
                    "punch_time": rec.timestamp.isoformat() if rec.timestamp else None,
                    "status": str(rec.status),
                    "punch": "check_out" if str(rec.status) == "1" else "check_in"
                })
            conn.disconnect()
        except Exception as e:
            print(f"⚠️ Gagal komunikasi ZKProtocol ({DEVICE_IP}): {e}")
            # Try UDP fallback if TCP fails
            try:
                zk_udp = ZK(DEVICE_IP, port=DEVICE_PORT, timeout=5, password=0, force_udp=True, ommit_ping=False)
                conn = zk_udp.connect()
                print(f"✅ Terhubung ke mesin absensi UDP ({DEVICE_IP})!")
                att_records = conn.get_attendance()
                for rec in att_records:
                    logs.append({
                        "device_user_id": str(rec.user_id),
                        "punch_time": rec.timestamp.isoformat() if rec.timestamp else None,
                        "status": str(rec.status),
                        "punch": "check_out" if str(rec.status) == "1" else "check_in"
                    })
                conn.disconnect()
            except Exception as e2:
                print(f"⚠️ Gagal komunikasi UDP ZKProtocol ({DEVICE_IP}): {e2}")

    # Kirim Payload ke Cloud Worker ERP
    payload = {
        "device": {
            "agent_device_id": DEVICE_SN,
            "name": DEVICE_NAME,
            "connection_type": "wlan",
            "ip": DEVICE_IP,
            "port": DEVICE_PORT,
            "status": "online"
        },
        "sync_started_at": now_str,
        "sync_finished_at": datetime.now().isoformat(),
        "logs": logs
    }

    try:
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {AGENT_SECRET}",
            "x-agent-secret": AGENT_SECRET
        }
        res = requests.post(f"{SERVER_URL}/attendance/agent/sync-logs", json=payload, headers=headers, timeout=10)
        if res.status_code == 200:
            data = res.json()
            print(f"🎉 Sync Berhasil! {len(logs)} log diproses, {data.get('inserted', 0)} log baru tersimpan di ERP.")
        else:
            print(f"❌ Response Error ({res.status_code}): {res.text}")
    except Exception as err:
        print(f"❌ HTTP Error ke ERP Server: {err}")

if __name__ == "__main__":
    while True:
        sync_logs()
        time.sleep(INTERVAL_SECONDS)
