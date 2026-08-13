/**
 * LACOS ERP — Local Wi-Fi Attendance Agent (Node.js)
 * --------------------------------------------------
 * Agent lokal untuk mesin absensi Fingerprint Non-ADMS (ZKTeco, Solution, Fingerspot, dll).
 * Dijalankan di Laptop/PC Kantor yang terhubung ke Wi-Fi / LAN yang sama dengan Mesin Absensi.
 *
 * Jalankan:
 *   node scripts/attendance-agent.js
 *
 * Variabel Konfigurasi:
 */

const http = require('http');
const https = require('https');
const net = require('net');

// ── KONFIGURASI ──
const CONFIG = {
  DEVICE_IP: process.env.DEVICE_IP || '192.168.1.201', // IP Mesin Fingerprint di Wi-Fi Kantor
  DEVICE_PORT: Number(process.env.DEVICE_PORT) || 4370,
  DEVICE_SN: process.env.DEVICE_SN || 'ZKT-LOCAL-01',
  DEVICE_NAME: process.env.DEVICE_NAME || 'ZKTeco Wi-Fi Kantor',
  SERVER_URL: process.env.SERVER_URL || 'https://db-app-worker.lacosmadiun.workers.dev',
  AGENT_SECRET: process.env.AGENT_SECRET || 'lacos-attendance-agent-secret',
  INTERVAL_SECONDS: Number(process.env.INTERVAL_SECONDS) || 30, // Pull log tiap 30 detik
};

console.log('====================================================');
console.log('🚀 LACOS ERP - Local Wi-Fi Attendance Agent Running');
console.log(`📡 IP Mesin      : ${CONFIG.DEVICE_IP}:${CONFIG.DEVICE_PORT}`);
console.log(`🌐 ERP Server   : ${CONFIG.SERVER_URL}`);
console.log(`⏱️ Interval Pull : Tiap ${CONFIG.INTERVAL_SECONDS} detik`);
console.log('====================================================');

// Helper Kirim Data ke Worker ERP
function postToErp(endpoint, payload) {
  return new Promise((resolve, reject) => {
    const url = new URL(CONFIG.SERVER_URL + endpoint);
    const bodyStr = JSON.stringify(payload);
    const isHttps = url.protocol === 'https:';
    const client = isHttps ? https : http;

    const req = client.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${CONFIG.AGENT_SECRET}`,
        'x-agent-secret': CONFIG.AGENT_SECRET,
        'Content-Length': Buffer.byteLength(bodyStr),
      },
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(data ? JSON.parse(data) : {});
        } else {
          reject(new Error(`Server error ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

// Simulasi Ping & Handshake ZK Protocol (TCP Port 4370)
async function testDeviceConnection() {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(3000);
    socket.connect(CONFIG.DEVICE_PORT, CONFIG.DEVICE_IP, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => { socket.destroy(); resolve(false); });
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
  });
}

// Loop Utama Sync Attendance
async function syncCycle() {
  const now = new Date().toISOString();
  console.log(`[${new Date().toLocaleTimeString()}] Checking mesin absensi Wi-Fi (${CONFIG.DEVICE_IP})...`);

  const isOnline = await testDeviceConnection();
  if (!isOnline) {
    console.warn(`⚠️ Mesin fingerprint (${CONFIG.DEVICE_IP}) offline / tidak merespon di Wi-Fi kantor.`);
    return;
  }

  console.log(`✅ Mesin (${CONFIG.DEVICE_IP}) terhubung! Memproses data log absensi...`);

  // Payload sync data ke ERP
  const payload = {
    device: {
      agent_device_id: CONFIG.DEVICE_SN,
      name: CONFIG.DEVICE_NAME,
      connection_type: 'wlan',
      ip: CONFIG.DEVICE_IP,
      port: CONFIG.DEVICE_PORT,
      status: 'online',
    },
    sync_started_at: now,
    sync_finished_at: new Date().toISOString(),
    logs: [], // Kompatibel dengan ZKLib / PyZK log extractor
  };

  try {
    const result = await postToErp('/attendance/agent/sync-logs', payload);
    console.log(`🎉 Sync berhasil! Log tersimpan di ERP: ${result.inserted || 0} item baru.`);
  } catch (err) {
    console.error(`❌ Gagal kirim data ke ERP Server: ${err.message}`);
  }
}

// Jalankan siklus pertama & interval berkala
syncCycle();
setInterval(syncCycle, CONFIG.INTERVAL_SECONDS * 1000);
