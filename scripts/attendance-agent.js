/**
 * LACOS ERP — Local Wi-Fi Attendance Agent (Node.js)
 * --------------------------------------------------
 * Agent lokal untuk mesin absensi Fingerprint Non-ADMS (ZKTeco, Solution, Fingerspot, dll).
 * Menghubungkan mesin absensi IP Wi-Fi lokal (TCP Port 4370) dan mengirim log absensi ke Cloud ERP.
 *
 * Jalankan:
 *   node scripts/attendance-agent.js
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
  INTERVAL_SECONDS: Number(process.env.INTERVAL_SECONDS) || 30,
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

// ── ZKPROTOCOL TCP PACKET ENGINE ──
function createZKPacket(command, sessionCode = 0, replyNumber = 0, data = Buffer.alloc(0)) {
  const buf = Buffer.alloc(8 + data.length);
  buf.writeUInt16LE(command, 0);
  buf.writeUInt16LE(0, 2); // Checksum placeholder
  buf.writeUInt16LE(sessionCode, 4);
  buf.writeUInt16LE(replyNumber, 6);
  data.copy(buf, 8);

  // Checksum calculation
  let checksum = 0;
  for (let i = 0; i < buf.length; i += 2) {
    if (i === 2) continue;
    checksum += buf.readUInt16LE(i);
    if (checksum > 0xffff) checksum = (checksum & 0xffff) + 1;
  }
  checksum = (~checksum) & 0xffff;
  buf.writeUInt16LE(checksum, 2);

  // ZK TCP Framing Header (Magic 0x5050827d)
  const header = Buffer.alloc(8);
  header.write('PP\x82\x7d', 0, 4, 'ascii');
  header.writeUInt32LE(buf.length, 4);
  return Buffer.concat([header, buf]);
}

function parseZKAttLogBuffer(buf) {
  const logs = [];
  // Standard ZK record size: 40 bytes or 14 bytes
  let offset = 0;

  // Skip TCP header if present
  if (buf.length > 16 && buf.readUInt32LE(0) === 0x7d825050) {
    offset = 16;
  }

  while (offset + 14 <= buf.length) {
    let userId = '';
    let punchTime = null;
    let status = '0';
    let recordSize = 14;

    if (offset + 40 <= buf.length && buf[offset + 1] !== 0) {
      // 40-byte record format
      recordSize = 40;
      userId = buf.toString('ascii', offset, offset + 24).replace(/\0/g, '').trim();
      status = String(buf[offset + 26]);
      const rawTime = buf.readUInt32LE(offset + 28);
      punchTime = decodeZKTimestamp(rawTime);
    } else {
      // 14-byte record format
      const uidNum = buf.readUInt16LE(offset);
      userId = String(uidNum);
      status = String(buf[offset + 2]);
      const rawTime = buf.readUInt32LE(offset + 4);
      punchTime = decodeZKTimestamp(rawTime);
      recordSize = 14;
    }

    if (userId && punchTime) {
      logs.push({
        device_user_id: userId,
        punch_time: punchTime,
        status: status,
        punch: status === '1' ? 'check_out' : 'check_in',
      });
    }
    offset += recordSize;
  }
  return logs;
}

function decodeZKTimestamp(t) {
  if (!t || t === 0) return null;
  const second = t % 60;
  t = Math.floor(t / 60);
  const minute = t % 60;
  t = Math.floor(t / 60);
  const hour = t % 24;
  t = Math.floor(t / 24);
  const day = (t % 31) + 1;
  t = Math.floor(t / 31);
  const month = (t % 12);
  const year = Math.floor(t / 12) + 2000;

  try {
    const d = new Date(Date.UTC(year, month, day, hour - 7, minute, second)); // Adjust to UTC from WIB
    return d.toISOString();
  } catch {
    return null;
  }
}

// Tarik Log dari Mesin via TCP Port 4370
function fetchLogsFromDevice() {
  return new Promise((resolve) => {
    const client = new net.Socket();
    let isConnected = false;
    let dataBuffers = [];

    client.setTimeout(5000);

    client.connect(CONFIG.DEVICE_PORT, CONFIG.DEVICE_IP, () => {
      isConnected = true;
      // Step 1: Connect Command (CMD_CONNECT = 1000)
      client.write(createZKPacket(1000));
    });

    client.on('data', (chunk) => {
      dataBuffers.push(chunk);

      // Kirim CMD_ATTLOG_RRQ (13) setelah handshake
      if (dataBuffers.length === 1) {
        client.write(createZKPacket(13));
      }
    });

    client.on('timeout', () => {
      client.destroy();
    });

    client.on('close', () => {
      if (!dataBuffers.length) {
        resolve([]);
        return;
      }
      const fullBuf = Buffer.concat(dataBuffers);
      const logs = parseZKAttLogBuffer(fullBuf);
      resolve(logs);
    });

    client.on('error', () => {
      client.destroy();
      resolve([]);
    });
  });
}

// Loop Utama Sync Attendance
async function syncCycle() {
  const now = new Date().toISOString();
  console.log(`[${new Date().toLocaleTimeString()}] Menghubungkan ke mesin absensi Wi-Fi (${CONFIG.DEVICE_IP})...`);

  const logs = await fetchLogsFromDevice();
  console.log(`📡 Log berhasil ditarik dari mesin (${CONFIG.DEVICE_IP}): ${logs.length} record.`);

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
    logs: logs,
  };

  try {
    const result = await postToErp('/attendance/agent/sync-logs', payload);
    console.log(`🎉 Sync berhasil! ${logs.length} log dikirim, ${result.inserted || 0} log baru tersimpan di ERP.`);
  } catch (err) {
    console.error(`❌ Gagal kirim data ke ERP Server: ${err.message}`);
  }
}

// Jalankan siklus pertama & interval berkala
syncCycle();
setInterval(syncCycle, CONFIG.INTERVAL_SECONDS * 1000);
