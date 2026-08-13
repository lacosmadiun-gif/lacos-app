# -*- coding: utf-8 -*-
"""
LACOS ERP — Local Wi-Fi Attendance Agent (Python + PyZK)
--------------------------------------------------------
Agent lokal Python menggunakan library pyzk untuk menarik log dari Mesin Absensi
Non-ADMS (ZKTeco, Solution, Fingerspot, dll) via Wi-Fi / IP Lokal Port 4370.

Prasyarat (Install di Laptop/PC Kantor):
    pip install zk requests

Jalankan:
    python scripts/attendance-agent.py
"""

import time
import os
import requests
from datetime import datetime

try:
    from zk import ZK, const
except ImportError:
    ZK = None

# ── KONFIGURASI ──
DEVICE_IP = os.getenv('DEVICE_IP', '192.168.1.201')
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
            att_logs = conn.get_attendance()
            for log in att_logs:
                logs.append({
                    "device_user_id": str(log.user_id),
                    "punch_time": log.timestamp.isoformat() + "+07:00",
                    "status": str(log.status),
                    "punch": "check_in" if log.punch == 0 else "check_out"
                })
            conn.disconnect()
        except Exception as e:
            print(f"⚠️ Gagal komunikasi via pyzk: {e}")
    else:
        print("💡 Library 'pyzk' belum terinstall. Menjalankan mode tes koneksi jaringan...")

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
    except Exception as e:
        print(f"❌ Gagal mengirim HTTP request ke ERP: {e}")

if __name__ == '__main__':
    while True:
        try:
            sync_logs()
        except Exception as err:
            print(f"Err: {err}")
        time.sleep(INTERVAL_SECONDS)
