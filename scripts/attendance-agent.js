/**
 * LACOS ERP — Local Wi-Fi Attendance Agent (Node.js)
 * --------------------------------------------------
 * Agent lokal untuk mesin absensi Fingerprint Non-ADMS (ZKTeco, Solution, Fingerspot, dll).
 * Menghubungkan mesin absensi IP Wi-Fi lokal (TCP/UDP Port 4370) dan mengirim log absensi ke Cloud ERP.
 *
 * Cara Jalankan:
 *   node scripts/attendance-agent.js 192.168.1.10
 */

const http = require('http');
const https = require('https');
const net = require('net');
const dgram = require('dgram');
const fs = require('fs');
const path = require('path');

const cliIp = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null;

const CONFIG = {
  DEVICE_IP: cliIp || process.env.DEVICE_IP || '192.168.1.10',
  DEVICE_PORT: Number(process.env.DEVICE_PORT) || 4370,
  DEVICE_SN: process.env.DEVICE_SN || 'ZKT-LOCAL-01',
  DEVICE_NAME: process.env.DEVICE_NAME || 'ZKTeco Wi-Fi Kantor',
  SERVER_URL: process.env.SERVER_URL || 'https://db-app-worker.lacosmadiun.workers.dev',
  // WAJIB diisi dan sama dengan secret ATTENDANCE_AGENT_TOKEN di Worker. Dulu ada
  // nilai default yang tertulis di repo ini dan selalu diterima server.
  AGENT_SECRET: process.env.AGENT_SECRET || '',
  INTERVAL_SECONDS: Number(process.env.INTERVAL_SECONDS) || 30,
  // Log terakhir yang sudah terkirim — supaya tiap siklus hanya mengirim log baru.
  STATE_FILE: process.env.STATE_FILE || path.join(__dirname, '.attendance-agent-state.json'),
};

if (!CONFIG.AGENT_SECRET || CONFIG.AGENT_SECRET.length < 16) {
  console.error('AGENT_SECRET belum di-set (minimal 16 karakter, sama dengan ATTENDANCE_AGENT_TOKEN di Worker).');
  process.exit(1);
}

// Log yang dikirim ulang: 1 hari sebelum log terakhir yang tercatat, untuk
// berjaga kalau jam mesin sempat mundur. Duplikat dilewati server.
const RESEND_OVERLAP_MS = 24 * 60 * 60 * 1000;

function loadState() {
  try { return JSON.parse(fs.readFileSync(CONFIG.STATE_FILE, 'utf8')); } catch { return {}; }
}

function saveState(state) {
  try { fs.writeFileSync(CONFIG.STATE_FILE, JSON.stringify(state)); } catch (e) {
    console.error(`Gagal menyimpan state agent: ${e.message}`);
  }
}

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

// ── ZKPROTOCOL PACKET BUILDER & PARSER ──
function createZKPacket(command, sessionCode = 0, replyNumber = 0, data = Buffer.alloc(0)) {
  const buf = Buffer.alloc(8 + data.length);
  buf.writeUInt16LE(command, 0);
  buf.writeUInt16LE(0, 2);
  buf.writeUInt16LE(sessionCode, 4);
  buf.writeUInt16LE(replyNumber, 6);
  data.copy(buf, 8);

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

function createZKUDPPacket(command, sessionCode = 0, replyNumber = 0, data = Buffer.alloc(0)) {
  const buf = Buffer.alloc(8 + data.length);
  buf.writeUInt16LE(command, 0);
  buf.writeUInt16LE(0, 2);
  buf.writeUInt16LE(sessionCode, 4);
  buf.writeUInt16LE(replyNumber, 6);
  data.copy(buf, 8);

  let checksum = 0;
  for (let i = 0; i < buf.length; i += 2) {
    if (i === 2) continue;
    checksum += buf.readUInt16LE(i);
    if (checksum > 0xffff) checksum = (checksum & 0xffff) + 1;
  }
  checksum = (~checksum) & 0xffff;
  buf.writeUInt16LE(checksum, 2);
  return buf;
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
    const d = new Date(Date.UTC(year, month, day, hour - 7, minute, second));
    return d.toISOString();
  } catch {
    return null;
  }
}

function parseZKAttLogBuffer(buf) {
  const logs = [];
  let offset = 0;

  if (buf.length > 16 && buf.readUInt32LE(0) === 0x7d825050) {
    offset = 16;
  }

  while (offset + 14 <= buf.length) {
    let userId = '';
    let punchTime = null;
    let status = '0';
    let recordSize = 14;

    if (offset + 40 <= buf.length && buf[offset + 1] !== 0) {
      recordSize = 40;
      userId = buf.toString('ascii', offset, offset + 24).replace(/\0/g, '').trim();
      status = String(buf[offset + 26]);
      const rawTime = buf.readUInt32LE(offset + 28);
      punchTime = decodeZKTimestamp(rawTime);
    } else {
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

// ── FETCH VIA TCP ──
function fetchLogsTCP() {
  return new Promise((resolve) => {
    const client = new net.Socket();
    let dataBuffers = [];
    let sessionId = 0;
    let step = 0;

    client.setTimeout(4000);

    client.connect(CONFIG.DEVICE_PORT, CONFIG.DEVICE_IP, () => {
      client.write(createZKPacket(1000)); // CMD_CONNECT
    });

    client.on('data', (chunk) => {
      dataBuffers.push(chunk);

      if (step === 0 && chunk.length >= 12) {
        // Extract Session ID from CONNECT ACK (Offset 12 in TCP framing)
        sessionId = chunk.readUInt16LE(12) || 0;
        step = 1;
        // Send CMD_ATTLOG_RRQ with valid Session ID
        client.write(createZKPacket(13, sessionId));
      }
    });

    // null = mesin tidak menjawab sama sekali (beda dengan [] = menjawab, tanpa log).
    client.on('timeout', () => { client.destroy(); });
    client.on('close', () => {
      if (!dataBuffers.length) return resolve(null);
      const fullBuf = Buffer.concat(dataBuffers);
      const logs = parseZKAttLogBuffer(fullBuf);
      resolve(logs);
    });
    client.on('error', () => { client.destroy(); resolve(null); });
  });
}

// ── FETCH VIA UDP (FALLBACK) ──
function fetchLogsUDP() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    let dataBuffers = [];
    let sessionId = 0;
    let timer = null;

    socket.on('message', (msg) => {
      dataBuffers.push(msg);
      if (dataBuffers.length === 1 && msg.length >= 6) {
        sessionId = msg.readUInt16LE(4) || 0;
        const req = createZKUDPPacket(13, sessionId);
        socket.send(req, CONFIG.DEVICE_PORT, CONFIG.DEVICE_IP);
      }
    });

    socket.send(createZKUDPPacket(1000), CONFIG.DEVICE_PORT, CONFIG.DEVICE_IP, (err) => {
      if (err) { clearTimeout(timer); socket.close(); resolve(null); }
    });

    timer = setTimeout(() => {
      socket.close();
      if (!dataBuffers.length) return resolve(null);
      const fullBuf = Buffer.concat(dataBuffers);
      resolve(parseZKAttLogBuffer(fullBuf));
    }, 3000);
  });
}

// Loop Utama Sync Attendance
async function syncCycle() {
  const now = new Date().toISOString();
  console.log(`[${new Date().toLocaleTimeString()}] Menghubungkan ke mesin absensi Wi-Fi (${CONFIG.DEVICE_IP})...`);

  const tcp = await fetchLogsTCP();
  let logs = tcp || [];
  let udp = null;
  if (!logs.length) {
    console.log(`🔄 Mengabaikan TCP kosong, mencoba koneksi UDP ZKProtocol...`);
    udp = await fetchLogsUDP();
    if (udp && udp.length) logs = udp;
  }
  // Mesin tidak menjawab lewat TCP maupun UDP → laporkan OFFLINE. Dulu agent tetap
  // mengirim 'online' + log kosong, sehingga ERP menampilkan "baru sinkron" padahal
  // tidak ada satu tap pun yang terbaca.
  const reachable = tcp !== null || udp !== null;

  if (reachable) console.log(`📡 Log ditarik dari mesin (${CONFIG.DEVICE_IP}): ${logs.length} record.`);
  else console.log(`📴 Mesin ${CONFIG.DEVICE_IP}:${CONFIG.DEVICE_PORT} tidak menjawab (TCP & UDP).`);

  // Kirim hanya log baru (sinkronisasi inkremental). Mesin menyimpan seluruh
  // riwayat, dan dulu seluruhnya dikirim ulang tiap 30 detik.
  const state = loadState();
  const lastMs = state.lastPunchTime ? Date.parse(state.lastPunchTime) : NaN;
  const sinceMs = Number.isFinite(lastMs) ? lastMs - RESEND_OVERLAP_MS : -Infinity;
  const fresh = logs.filter(l => l.punch_time && Date.parse(l.punch_time) >= sinceMs);
  const newest = logs.reduce((max, l) => (l.punch_time && l.punch_time > max ? l.punch_time : max), state.lastPunchTime || '');

  // Nama user mesin sengaja tidak dikirim di sini: agent tidak membaca nama
  // dari mesin, dan nama placeholder "User 12" dulu menimpa nama asli.
  const payload = {
    device: {
      agent_device_id: CONFIG.DEVICE_SN,
      name: CONFIG.DEVICE_NAME,
      connection_type: 'wlan',
      ip: CONFIG.DEVICE_IP,
      port: CONFIG.DEVICE_PORT,
      status: reachable ? 'online' : 'offline',
      error: reachable ? null : `Mesin ${CONFIG.DEVICE_IP}:${CONFIG.DEVICE_PORT} tidak menjawab (TCP & UDP)`,
    },
    sync_started_at: now,
    sync_finished_at: new Date().toISOString(),
    logs: fresh,
  };

  try {
    const result = await postToErp('/attendance/agent/sync-logs', payload);
    if (!reachable) return console.log('📴 Status OFFLINE dilaporkan ke ERP.');
    if (newest) saveState({ ...state, lastPunchTime: newest });
    console.log(`🎉 Sync berhasil! ${fresh.length} log dikirim, ${result.inserted || 0} log baru tersimpan di ERP${result.rejected ? `, ${result.rejected} ditolak (waktu tidak wajar)` : ''}.`);
  } catch (err) {
    console.error(`❌ Gagal kirim data ke ERP Server: ${err.message}`);
  }
}

// Jalankan siklus pertama & interval berkala
syncCycle();
setInterval(syncCycle, CONFIG.INTERVAL_SECONDS * 1000);
