import { validateDeps } from './contracts.js';
import { getPayrollSettings, buildPayrollSettingsPatch, clockOrderError, payrollSettingsResponse } from './payroll-helper.js';
import {
  buildAttendanceLedger, datesWithTaps, employmentRange, summarizeAttendance, trackedSinceMap, wibDay, workDates,
} from './attendance-policy.js';
import {
  asArray, attendanceCaps, hrCaps, isUuid, isIsoDate, isMonth, todayWib, monthWib, kuotaCutiAwal,
  wibDayStartUtc, addDays, monthBounds, parseWibTimestamp, cleanText, sbFetchAll,
  sbErrorMessage, logHrAudit, findPayrollsCovering, markPayrollsStale, payrollPeriodLabel,
} from './hr-common.js';
import { liburNasional, TAHUN_LIBUR_NASIONAL } from './libur-nasional.js';
import { createSelfieRoutes, catatJaringanAgent } from './absen-selfie.js';

/** Namespace device untuk import XLS. Yang pertama dikirim frontend saat ini. */
const XLS_DEVICE_IDS = new Set(['zkteco-xls-import', 'xls-import']);
const MAX_IMPORT_ROWS = 20000;
const MAX_AGENT_LOGS = 20000;
const MAX_ADMS_BODY_BYTES = 1024 * 1024;
/** Tap lebih dari 10 menit di masa depan ditolak (jam mesin salah / tap palsu) */
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;
/** Tap lebih tua dari ±13 bulan ditolak — di luar periode payroll mana pun yang masuk akal */
const MAX_PAST_MS = 400 * 86400000;
/** Batas device 'pending' baru dari ADMS — mencegah tabel dibanjiri SN acak */
const MAX_PENDING_DEVICES = 20;
const MAX_RANGE_DAYS = 62;
const RE_SN = /^[A-Za-z0-9._-]{3,64}$/;
const RE_PIN = /^[A-Za-z0-9._-]{1,32}$/;
const LOG_CONFLICT = 'agent_device_id,device_user_id,punch_time,punch,status';
const EMPLOYEE_SELECT = 'id,user_id,nama,nik,join_date,exit_date,pay_cycle,app_users!user_id(id,nama)';
// 'leave' sengaja tidak ada: cuti lewat menu Cuti & Izin (potong kuota, persetujuan). Dulu koreksi
// berstatus cuti membebaskan mangkir tanpa memotong kuota siapa pun.
const ADJUSTMENT_STATUSES = new Set(['present', 'late', 'incomplete', 'sick', 'permission', 'duty', 'absent', 'holiday', 'off']);
/** Koreksi yang membebaskan hari kerja seperti izin/sakit — keputusan pengelola cuti */
const LEAVE_LIKE_ADJUSTMENTS = new Set(['sick', 'permission']);

function text(value) {
  return value == null ? '' : String(value).trim();
}

function minutesBetween(a, b) {
  if (!a || !b) return 0;
  return Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));
}

function daysInclusive(from, to) {
  return Math.round((new Date(`${to}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 86400000) + 1;
}

/**
 * Waktu tap dari mesin/agent → ISO UTC. String TANPA zona waktu dibaca WIB:
 * mesin ZKTeco dan agent Python mengirim waktu lokal tanpa offset, sedangkan
 * Worker berjalan di UTC — tanpa ini semua tap bergeser 7 jam.
 */
export function parseDeviceTime(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const s = String(value).trim().replace(/^(\d{4}-\d{2}-\d{2}) +/, '$1T');
  const hasZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const d = new Date(hasZone ? s : `${s}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function plausiblePunch(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t <= now + MAX_FUTURE_SKEW_MS && t >= now - MAX_PAST_MS;
}

/** Perbandingan waktu-konstan; panjang berbeda tetap diproses sampai habis */
function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const left = enc.encode(String(a || ''));
  const right = enc.encode(String(b || ''));
  let diff = left.length ^ right.length;
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

async function safeJson(request) {
  try { return await request.json(); } catch { return {}; }
}

/**
 * Tap pertama per karyawan (RPC hr_attendance_first_tap). Hari sebelum tap pertama tidak
 * dihitung mangkir — dulu cukup "punya mapping PIN", sehingga hari sebelum mesin dipakai
 * memotong gaji. Gagal dibaca → laporan gagal (bukan diam-diam "tidak ada yang dilacak").
 */
async function fetchFirstTaps(sbFetch, env) {
  const res = await sbFetch(env, '/rpc/hr_attendance_first_tap', { method: 'POST', body: '{}' });
  return res.ok && res.data && typeof res.data === 'object'
    ? { ok: true, data: res.data }
    : { ok: false, error: 'Gagal memuat tap pertama mesin absensi' };
}

/**
 * PIN → mapping untuk satu device, atau null kalau gagal dibaca. Pemanggil
 * WAJIB menolak batch-nya: log yang tersimpan tanpa employee_id tidak pernah
 * diperbaiki oleh kiriman ulang (duplikat dilewati), sehingga hari kerja
 * karyawan itu terbaca mangkir di payroll.
 */
async function fetchPinMap(sbFetch, env, agentDeviceId) {
  const res = await sbFetchAll(
    sbFetch,
    env,
    `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(agentDeviceId)}&select=device_user_id,app_user_id,employee_id,valid_from&order=id.asc`,
  );
  if (!res.ok) return null;
  return new Map(asArray(res.data).map(m => [String(m.device_user_id), m]));
}

/**
 * Pemilik log menurut mapping PIN. PIN yang dipindah ke karyawan lain punya `valid_from`:
 * log bertanggal sebelum itu yang datang belakangan (impor XLS lama, agent yang lama mati)
 * TIDAK ditautkan ke pemegang baru — dulu karyawan baru mewarisi tap pemilik lama.
 */
export function linkLog(pinMap, pin, punchTime) {
  const m = pinMap.get(pin);
  if (!m) return { employee_id: null, app_user_id: null, beforeValid: false };
  const from = m.valid_from ? String(m.valid_from).slice(0, 10) : null;
  if (from && wibDay(punchTime) < from) return { employee_id: null, app_user_id: null, beforeValid: true };
  return { employee_id: m.employee_id || null, app_user_id: m.app_user_id || null, beforeValid: false };
}

/**
 * Simpan user mesin tanpa menimpa data yang sudah ada.
 * `named` = sumber yang memang membawa nama (agent / XLS) → nama diperbarui.
 * PIN tanpa nama (turunan dari log, ADMS) hanya ditambahkan kalau belum ada;
 * dulu merge-duplicates dengan name=null menghapus nama yang sudah benar.
 */
async function upsertDeviceUsers(sbFetch, env, { deviceId = null, agentDeviceId, named = [], pinsOnly = [], withMeta = false }) {
  const now = new Date().toISOString();
  const seen = new Set();
  const namedRows = [];
  const leftover = [];
  for (const u of named) {
    const pin = text(u.device_user_id);
    const name = cleanText(u.name, 120);
    if (!RE_PIN.test(pin) || seen.has(pin)) continue;
    // PIN tanpa nama (atau nama placeholder "User 12" buatan agent lama) tidak
    // boleh menimpa nama yang sudah ada.
    if (!name || /^user\s+\S+$/i.test(name)) { leftover.push(pin); continue; }
    seen.add(pin);
    // PostgREST menuntut semua objek dalam satu bulk insert punya kunci yang
    // sama, dan merge-duplicates menimpa SEMUA kolom yang dikirim — jadi kolom
    // metadata hanya ikut kalau sumbernya memang membawanya (endpoint user agent).
    const row = { device_id: deviceId, agent_device_id: agentDeviceId, device_user_id: pin, name, updated_at: now };
    if (withMeta) {
      row.uid = cleanText(u.uid, 32);
      row.card_no = cleanText(u.card_no, 32);
      row.role = cleanText(u.role, 32);
    }
    namedRows.push(row);
  }
  const bareRows = [];
  for (const raw of [...leftover, ...pinsOnly]) {
    const pin = text(raw);
    if (!RE_PIN.test(pin) || seen.has(pin)) continue;
    seen.add(pin);
    bareRows.push({ device_id: deviceId, agent_device_id: agentDeviceId, device_user_id: pin, updated_at: now });
  }

  const conflict = '/attendance_device_users?on_conflict=agent_device_id,device_user_id';
  if (namedRows.length) {
    const res = await sbFetch(env, conflict, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(namedRows),
    });
    if (!res.ok) return { ok: false, error: sbErrorMessage(res, 'Gagal menyimpan user mesin') };
  }
  if (bareRows.length) {
    const res = await sbFetch(env, conflict, {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(bareRows),
    });
    if (!res.ok) return { ok: false, error: sbErrorMessage(res, 'Gagal menyimpan user mesin') };
  }
  return { ok: true, count: namedRows.length + bareRows.length };
}

/**
 * Insert log per potongan 1000 baris; duplikat persis diabaikan. `dates` = tanggal WIB log yang
 * BENAR-BENAR baru (bukan duplikat) — dasar penanda payroll basi.
 */
async function insertLogs(sbFetch, env, rows) {
  let inserted = 0;
  const dates = new Set();
  for (let i = 0; i < rows.length; i += 1000) {
    const chunk = rows.slice(i, i + 1000);
    const res = await sbFetch(env, `/attendance_logs?on_conflict=${LOG_CONFLICT}&select=id,punch_time`, {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) return { ok: false, inserted, dates, error: sbErrorMessage(res, 'Gagal simpan log absensi') };
    for (const r of asArray(res.data)) if (r.punch_time) dates.add(wibDay(r.punch_time));
    inserted += asArray(res.data).length;
  }
  return { ok: true, inserted, dates };
}

/**
 * Log baru yang masuk ke rentang absensi payroll 'finalized' (agent yang lama mati, impor XLS
 * susulan) → payroll itu basi; bayar ditolak sampai dihitung ulang. Best effort: lognya sudah
 * tersimpan, dan kiriman ulang = duplikat yang tidak akan menandai lagi — jadi kegagalan
 * dikembalikan sebagai peringatan, bukan error.
 */
async function markStaleForNewLogs(sbFetch, env, dates) {
  const sorted = [...dates].filter(Boolean).sort();
  if (!sorted.length) return [];
  const found = await findPayrollsCovering(sbFetch, env, { from: sorted[0], to: sorted.at(-1), statuses: ['finalized'] });
  if (!found.ok) return ['Gagal memeriksa payroll yang sudah final untuk log baru ini — periksa dan hitung ulang payroll periode terkait.'];
  const hit = found.rows.filter(p => {
    const a = String(p.att_start || p.period_start).slice(0, 10);
    const b = String(p.att_end || p.period_end).slice(0, 10);
    return sorted.some(d => d >= a && d <= b);
  });
  if (!hit.length) return [];
  const marked = await markPayrollsStale(sbFetch, env, hit, 'Log mesin absensi baru masuk sesudah finalisasi');
  if (!marked.ok) return ['Log baru masuk ke periode payroll yang sudah final, tetapi penandanya gagal — hitung ulang payroll periode terkait.'];
  return hit.map(p => `Log baru masuk ke payroll ${payrollPeriodLabel(p)} yang sudah final — hitung ulang sebelum dibayar.`);
}

export function createAttendanceHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createAttendanceHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  const deny = (origin, what) => err(`Forbidden — butuh izin ${what}`, 403, origin);
  const handleSelfie = createSelfieRoutes({ sbFetch, ok, err, respond });

  // ── AGENT (secret bersama) ───────────────────────────────────────────────

  async function ensureAgent(request, env, origin) {
    const expected = env.ATTENDANCE_AGENT_TOKEN;
    // Fail-closed. Dulu ada string default yang di-hardcode (juga tertulis di
    // script agent di repo) dan SELALU diterima, bahkan saat secret asli sudah
    // di-set — siapa pun yang membaca repo bisa memasukkan tap palsu.
    if (!expected || String(expected).length < 16) {
      return err('Agent absensi belum dikonfigurasi di server (secret ATTENDANCE_AGENT_TOKEN)', 503, origin);
    }
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : (request.headers.get('x-agent-secret') || '');
    if (!token || !timingSafeEqual(token, expected)) {
      return err('Unauthorized — Secret Agent Absensi tidak valid', 401, origin);
    }
    return null;
  }

  /**
   * Device agent: terautentikasi secret, boleh mendaftar sendiri — kecuali diblokir admin.
   * `device.status === 'offline'` = agent jalan tapi TIDAK bisa membaca mesin (mesin mati,
   * IP salah, pustaka pyzk tidak terpasang). Dulu agent tetap mengirim 'online' + log
   * kosong, sehingga perangkat tampak "online, baru sinkron" padahal tak satu tap pun masuk.
   */
  async function upsertAgentDevice(env, device) {
    const agentDeviceId = text(device.agent_device_id || device.id || device.serial || 'default-zkteco');
    if (!RE_SN.test(agentDeviceId)) throw Object.assign(new Error('ID device tidak valid'), { status: 400 });
    if (XLS_DEVICE_IDS.has(agentDeviceId)) throw Object.assign(new Error('ID device dipakai impor XLS'), { status: 400 });
    const ip = text(device.ip);
    if (!ip) throw Object.assign(new Error('Device IP wajib diisi'), { status: 400 });
    const now = new Date().toISOString();

    const { data: rows } = await sbFetch(
      env,
      `/attendance_devices?agent_device_id=eq.${encodeURIComponent(agentDeviceId)}&select=id,agent_device_id,status,source&limit=1`,
    );
    const existing = asArray(rows)[0];
    if (existing?.status === 'blocked') throw Object.assign(new Error('Device diblokir admin'), { status: 403 });
    const reachable = text(device.status) !== 'offline';

    const payload = {
      name: cleanText(device.name, 120) || 'ZKTeco Device',
      connection_type: ['lan', 'wlan'].includes(device.connection_type) ? device.connection_type : 'lan',
      ip,
      port: Number(device.port) || 4370,
      status: reachable ? 'online' : 'offline',
      last_error: reachable ? null : (cleanText(device.error, 300) || 'Agent tidak bisa membaca mesin absensi'),
      last_seen_at: now,
      updated_at: now,
    };
    // Sumber yang sudah tercatat tidak ditimpa (mis. mesin ADMS yang juga dibaca agent) —
    // KECUALI pendaftaran ADMS yang belum pernah disetujui: siapa pun bisa membuatnya lewat
    // /iclock tanpa autentikasi. Kalau dibiarkan 'adms', agent menyetel statusnya online dan
    // /iclock ikut menerima SN itu tanpa persetujuan admin.
    const keepSource = existing?.source && !(existing.source === 'adms' && existing.status === 'pending');
    const res = existing
      ? await sbFetch(env, `/attendance_devices?id=eq.${existing.id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ ...payload, ...(keepSource ? {} : { source: 'agent' }) }),
      })
      : await sbFetch(env, '/attendance_devices', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ ...payload, agent_device_id: agentDeviceId, source: 'agent' }),
      });
    const row = res.ok ? asArray(res.data)[0] : null;
    if (!row?.id) throw new Error('Gagal simpan device');
    return { ...row, reachable };
  }

  async function handleAgentDeviceUsers(request, env, origin) {
    const auth = await ensureAgent(request, env, origin);
    if (auth) return auth;
    if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);
    // PC agent ada di jaringan kantor → jaringan itu sah untuk absen selfie (absen-selfie.js).
    await catatJaringanAgent(sbFetch, env, request);

    const body = await safeJson(request);
    let device;
    try { device = await upsertAgentDevice(env, body.device || {}); } catch (e) { return err(e.message, e.status || 400, origin); }

    const users = asArray(body.users).map(u => ({
      device_user_id: text(u.device_user_id || u.user_id || u.userid || u.uid),
      uid: u.uid,
      name: u.name || u.nama,
      card_no: u.card_no || u.cardno,
      role: u.role,
    }));
    const saved = await upsertDeviceUsers(sbFetch, env, { deviceId: device.id, agentDeviceId: device.agent_device_id, named: users, withMeta: true });
    if (!saved.ok) return err(saved.error, 500, origin);
    return ok({ ok: true, device, users: saved.count }, origin);
  }

  /** Catat sebab gagal di perangkat — dulu 413/500 hanya terlihat di konsol agent */
  async function deviceError(env, filter, message) {
    await sbFetch(env, `/attendance_devices?${filter}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_error: String(message).slice(0, 300), updated_at: new Date().toISOString() }),
    }).catch(() => {});
  }

  async function handleAgentSync(request, env, origin) {
    const auth = await ensureAgent(request, env, origin);
    if (auth) return auth;
    if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);
    // PC agent ada di jaringan kantor → jaringan itu sah untuk absen selfie (absen-selfie.js).
    await catatJaringanAgent(sbFetch, env, request);

    const body = await safeJson(request);
    const rawLogs = asArray(body.logs);
    // Ukuran dicek SEBELUM perangkat ditandai online/baru terlihat — dulu batch yang ditolak 413
    // tetap membuat perangkat tampak sehat.
    if (rawLogs.length > MAX_AGENT_LOGS) {
      const sn = text(body.device?.agent_device_id || body.device?.id || body.device?.serial);
      const msg = `Kiriman ${rawLogs.length} log ditolak (maksimal ${MAX_AGENT_LOGS}) — perbarui agent (kirim per 5.000 log)`;
      if (RE_SN.test(sn) && !XLS_DEVICE_IDS.has(sn)) await deviceError(env, `agent_device_id=eq.${encodeURIComponent(sn)}&status=neq.blocked`, msg);
      return err(msg, 413, origin);
    }

    let device;
    try { device = await upsertAgentDevice(env, body.device || {}); } catch (e) { return err(e.message, e.status || 400, origin); }
    const failed = async (message) => {
      await deviceError(env, `id=eq.${device.id}`, `Server gagal menyimpan: ${message}`);
      return err(message, 500, origin);
    };

    const pinOf = (l) => text(l.device_user_id || l.user_id || l.userId || l.id);
    const users = await upsertDeviceUsers(sbFetch, env, {
      deviceId: device?.id || null,
      agentDeviceId: device.agent_device_id,
      named: asArray(body.device_users).map(u => ({ ...u, device_user_id: text(u.device_user_id || u.user_id) })),
      pinsOnly: rawLogs.map(pinOf),
    });
    if (!users.ok) return failed(users.error);

    const mappings = await fetchPinMap(sbFetch, env, device.agent_device_id);
    if (!mappings) return failed('Gagal memuat mapping ID mesin — sinkronisasi diulang siklus berikutnya');
    const now = Date.now();
    let rejected = 0;
    let beforeValid = 0;
    const logs = [];
    for (const log of rawLogs) {
      const pin = pinOf(log);
      const punchTime = parseDeviceTime(log.punch_time ?? log.timestamp ?? log.recordTime ?? log.time);
      if (!RE_PIN.test(pin) || !punchTime || !plausiblePunch(punchTime, now)) { rejected += 1; continue; }
      const link = linkLog(mappings, pin, punchTime);
      if (link.beforeValid) beforeValid += 1;
      logs.push({
        device_id: device.id,
        agent_device_id: device.agent_device_id,
        device_user_id: pin,
        app_user_id: link.app_user_id,
        employee_id: link.employee_id,
        punch_time: punchTime,
        punch: text(log.punch ?? log.punch_state ?? log.type).slice(0, 8),
        status: text(log.status ?? log.state).slice(0, 8),
        verify_type: text(log.verify_type ?? log.verifyType).slice(0, 8) || null,
        raw: { pin, time: log.punch_time ?? log.timestamp ?? log.recordTime ?? log.time ?? null },
      });
    }

    const saved = await insertLogs(sbFetch, env, logs);
    if (!saved.ok) return failed(saved.error);
    const inserted = saved.inserted;
    const warnings = await markStaleForNewLogs(sbFetch, env, saved.dates);
    if (beforeValid) warnings.push(`${beforeValid} log bertanggal sebelum mapping ID mesinnya berlaku — tidak ditautkan ke karyawan mana pun; tautkan lewat Mapping (berlaku sejak).`);

    const nowIso = new Date().toISOString();
    // Mesin tak terbaca → jangan catat "baru sinkron" (status offline sudah ditulis upsert).
    if (device.reachable) {
      await sbFetch(env, `/attendance_devices?id=eq.${device.id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ last_sync_at: nowIso, status: 'online', last_error: null, updated_at: nowIso }),
      });
    }

    // Satu baris riwayat hanya bila ada data baru. Agent menarik ulang semua log
    // tiap 30 detik; mencatat setiap siklus menghasilkan ±2.880 baris/hari.
    if (inserted > 0 || rejected > 0) {
      await sbFetch(env, '/attendance_sync_runs', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          device_id: device.id,
          agent_device_id: device.agent_device_id,
          started_at: parseDeviceTime(body.sync_started_at) || nowIso,
          finished_at: parseDeviceTime(body.sync_finished_at) || nowIso,
          log_count: logs.length,
          inserted_count: inserted,
          duplicate_count: Math.max(0, logs.length - inserted),
          status: rejected > 0 ? 'partial' : 'success',
        }),
      });
    }

    return ok({
      ok: true, device, reachable: device.reachable, received: rawLogs.length, accepted: logs.length, rejected, inserted,
      duplicates: Math.max(0, logs.length - inserted), warnings,
    }, origin);
  }

  // ── RUTE PENGGUNA ────────────────────────────────────────────────────────

  /**
   * Kalender mengubah hari kerja seluruh karyawan: payroll yang sudah dibayar menolak, yang
   * sudah final ditandai basi. Rentang absensi ATAU periode gaji — jumlah hari kerja bulan gaji
   * ikut menentukan prorata. Dulu hanya payroll 'paid' yang dicek; payroll final dibayar dengan
   * hari kerja lama tanpa peringatan.
   */
  async function calendarLock(env, dates) {
    const list = [...new Set([].concat(dates))].sort();
    const from = list[0];
    const to = list[list.length - 1];
    // Satu kueri untuk seluruh rentang, lalu disaring per tanggal: libur nasional setahun tidak
    // boleh menjadi 25 kueri (batas subrequest Worker).
    const found = await findPayrollsCovering(sbFetch, env, { from, to, statuses: ['paid', 'finalized'], by: 'any', semua: list.length > 1 });
    if (!found.ok) return { error: 'Gagal memeriksa periode payroll', status: 500 };
    const covers = (p, d) => (p.period_start <= d && d <= p.period_end) || (!!p.att_start && p.att_start <= d && d <= p.att_end);
    const rows = found.rows.filter(p => list.some(d => covers(p, d)));
    const paid = rows.find(p => p.status === 'paid');
    if (paid) {
      const kena = list.filter(d => covers(paid, d));
      const siapa = list.length > 1 ? `Tanggal ${kena.join(', ')}` : 'Tanggal ini';
      return { error: `${siapa} masuk payroll ${payrollPeriodLabel(paid)} yang sudah dibayar`, status: 409, dates: kena };
    }
    const finalized = rows.filter(p => p.status === 'finalized');
    const marked = await markPayrollsStale(sbFetch, env, finalized, 'Kalender kerja diubah sesudah finalisasi');
    if (!marked.ok) return { error: 'Gagal menandai payroll yang perlu dihitung ulang — coba lagi', status: 500 };
    return { warnings: finalized.map(p => `Payroll ${payrollPeriodLabel(p)} sudah difinalisasi — hitung ulang sebelum dibayar.`) };
  }

  async function loadMonthLedger(env, { month, employeeFilter = null }) {
    const { from, to, toExclusive } = monthBounds(month);
    const today = todayWib();
    const reportEnd = from > today ? null : (to > today ? today : to);
    const empPath = employeeFilter
      ? `/employee_profiles?id=eq.${employeeFilter}&select=${EMPLOYEE_SELECT}&order=id.asc`
      : `/employee_profiles?select=${EMPLOYEE_SELECT}&order=nama.asc.nullslast,id.asc`;
    const logFilter = employeeFilter ? `&employee_id=eq.${employeeFilter}` : '';
    const leaveFilter = employeeFilter ? `&employee_id=eq.${employeeFilter}` : '';
    const adjFilter = employeeFilter ? `&employee_id=eq.${employeeFilter}` : '';

    const logRange = `punch_time=gte.${encodeURIComponent(wibDayStartUtc(from))}&punch_time=lt.${encodeURIComponent(wibDayStartUtc(toExclusive))}`;
    const [empRes, logRes, leaveRes, adjRes, calRes, firstTaps, settings, usersRes, allTaps] = await Promise.all([
      sbFetchAll(sbFetch, env, empPath),
      sbFetchAll(sbFetch, env, `/attendance_logs?${logRange}${logFilter}&select=id,employee_id,app_user_id,punch_time,status&order=punch_time.asc,id.asc`),
      sbFetchAll(sbFetch, env, `/leave_requests?status=eq.approved&start_date=lte.${to}&end_date=gte.${from}${leaveFilter}&select=id,user_id,employee_id,leave_type,reason,start_date,end_date,status&order=id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_day_adjustments?attendance_date=gte.${from}&attendance_date=lte.${to}${adjFilter}&select=*&order=id.asc`),
      sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=gte.${from}&calendar_date=lte.${to}&select=*&order=calendar_date.asc`),
      fetchFirstTaps(sbFetch, env),
      getPayrollSettings(sbFetch, env),
      sbFetchAll(sbFetch, env, '/attendance_device_users?employee_id=not.is.null&select=agent_device_id,device_user_id,name,employee_id&order=id.asc'),
      // Hari tanpa satu pun tap dari siapa pun (mesin/agent mati) = no_data, bukan mangkir.
      // Absensi Saya hanya memuat log sendiri, jadi bukti "mesin hidup" diambil terpisah.
      employeeFilter
        ? sbFetchAll(sbFetch, env, `/attendance_logs?${logRange}&select=punch_time&order=punch_time.asc,id.asc`)
        : Promise.resolve(null),
    ]);
    for (const r of [empRes, logRes, leaveRes, adjRes, calRes, firstTaps, ...(allTaps ? [allTaps] : [])]) {
      if (!r.ok) throw new Error(r.error || 'Gagal memuat data absensi');
    }
    const employees = asArray(empRes.data);
    const tracked = trackedSinceMap(firstTaps.data, employees);
    const calendar = asArray(calRes.data);
    const ledger = reportEnd
      ? buildAttendanceLedger({
        employees, logs: asArray(logRes.data), leaves: asArray(leaveRes.data), adjustments: asArray(adjRes.data),
        calendar, settings, from, to: reportEnd, today, trackedEmployeeIds: tracked,
        daysWithData: datesWithTaps(asArray((allTaps || logRes).data)),
      })
      : [];
    return {
      from, to, reportEnd, today, employees, calendar, settings, ledger, tracked,
      userByEmployee: new Map(asArray(usersRes.data).map(u => [u.employee_id, u])),
    };
  }

  return async function handleAttendance(request, env, origin, sub, user) {
    if (sub === 'agent/sync' || sub === 'agent/sync-logs' || sub === 'agent/heartbeat') return handleAgentSync(request, env, origin);
    if (sub === 'agent/device-users' || sub === 'agent/users') return handleAgentDeviceUsers(request, env, origin);
    if (sub.startsWith('agent/')) return err('Not found', 404, origin);
    if (!user) return err('Unauthorized', 401, origin);

    const caps = attendanceCaps(user);
    const hr = hrCaps(user);
    const method = request.method;
    const url = new URL(request.url);

    // ── Absen selfie: karyawan dengan profil tertaut (tanpa izin absensi), pengelolaan = manage_all
    if (sub === 'selfie' || sub.startsWith('selfie/')) return handleSelfie(request, env, origin, sub, user, caps);

    // ── Absensi Saya (self-service) ─────────────────────────────────────────
    if (sub === 'me') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      if (!caps.self) return deny(origin, 'absensi:view');
      if (!isUuid(caps.selfId)) return err('Sesi tidak valid', 401, origin);
      const q = url.searchParams.get('month');
      const month = isMonth(q) ? q : monthWib();
      const prof = await sbFetch(env, `/employee_profiles?user_id=eq.${caps.selfId}&select=id&limit=1`);
      if (!prof.ok) return err('Gagal memuat profil karyawan — coba lagi', 503, origin);
      const profile = asArray(prof.data)[0];
      if (!profile) return err('Akun kamu belum terhubung ke profil karyawan. Hubungi HR.', 404, origin);
      let data;
      try { data = await loadMonthLedger(env, { month, employeeFilter: profile.id }); } catch (e) { return err(e.message, 500, origin); }
      const employee = data.employees[0] || { id: profile.id };
      // Rekap bulanan hanya menghitung reward gaji bulanan. Karyawan mingguan mendapat ¼ per minggu
      // (payroll-compute WEEKLY_REWARD_SHARE) — tampil di slip mingguannya, bukan dijumlah di sini.
      const summaries = summarizeAttendance(data.ledger, data.employees, data.settings, { rewardEnabled: (employee.pay_cycle || 'monthly') === 'monthly' });
      const { details, ...summary } = summaries.get(employee.id) || {};
      return ok({
        month,
        employee: { id: employee.id, nama: employee.nama || employee.app_users?.nama || 'Karyawan' },
        tracked: data.tracked.has(employee.id),
        workdays: data.reportEnd ? workDates(data.from, data.reportEnd, data.settings, data.calendar).length : 0,
        summary,
        rows: asArray(details).map(d => ({ ...d, total_minutes: d.check_in && d.check_out ? minutesBetween(d.check_in, d.check_out) : 0 })),
      }, origin);
    }

    // ── Libur nasional (SKB): daftar + tanda yang sudah ada di kalender ─────
    if (sub === 'calendar/nasional') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      if (!caps.manage) return deny(origin, 'absensi:manage_all');
      const tahun = Number(url.searchParams.get('year') || todayWib().slice(0, 4));
      if (!Number.isInteger(tahun) || tahun < 2000 || tahun > 2100) return err('Tahun tidak valid', 400, origin);
      const data = liburNasional(tahun);
      if (!data) {
        return ok({ tahun, tersedia: false, tahun_tersedia: TAHUN_LIBUR_NASIONAL, sumber: null, hari: [] }, origin);
      }
      const res = await sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=gte.${tahun}-01-01&calendar_date=lte.${tahun}-12-31&order=calendar_date.asc`);
      if (!res.ok) return err(res.error, 500, origin);
      const ada = new Map(asArray(res.data).map(r => [String(r.calendar_date).slice(0, 10), r]));
      const hari = data.hari.map(h => {
        const row = ada.get(h.tanggal);
        return { ...h, kalender: row ? { day_type: row.day_type, name: row.name || null } : null };
      });
      return ok({ ...data, tersedia: true, tahun_tersedia: TAHUN_LIBUR_NASIONAL, hari }, origin);
    }

    // ── Kalender kerja massal: libur nasional terpilih / libur perusahaan beberapa hari ──
    if (sub === 'calendar/bulk') {
      if (method !== 'PUT') return err('Method tidak diizinkan', 405, origin);
      if (!caps.manage) return deny(origin, 'absensi:manage_all');
      const body = await safeJson(request);
      const days = Array.isArray(body.days) ? body.days : [];
      if (!days.length) return err('Pilih minimal satu tanggal', 400, origin);
      if (days.length > MAX_RANGE_DAYS) return err(`Maksimal ${MAX_RANGE_DAYS} tanggal sekali simpan`, 400, origin);
      const seen = new Set();
      const payload = [];
      for (const d of days) {
        if (!isIsoDate(d?.calendar_date)) return err('Tanggal kalender tidak valid', 400, origin);
        if (!['holiday', 'workday'].includes(d.day_type)) return err('Tipe hari tidak valid', 400, origin);
        if (seen.has(d.calendar_date)) return err(`Tanggal ${d.calendar_date} dikirim dua kali`, 400, origin);
        seen.add(d.calendar_date);
        payload.push({ calendar_date: d.calendar_date, day_type: d.day_type, name: cleanText(d.name, 120), created_by: caps.selfId });
      }
      // Tanggal yang isinya sudah sama dilewati — tidak menandai payroll basi tanpa perubahan.
      const existing = await sbFetch(env, `/attendance_calendar?calendar_date=in.(${payload.map(p => p.calendar_date).join(',')})&select=calendar_date,day_type,name`);
      if (!existing.ok) return err('Gagal membaca kalender kerja', 500, origin);
      const lama = new Map(asArray(existing.data).map(r => [String(r.calendar_date).slice(0, 10), r]));
      const changed = payload.filter(p => {
        const r = lama.get(p.calendar_date);
        return !r || r.day_type !== p.day_type || (r.name || null) !== (p.name || null);
      });
      if (!changed.length) return ok({ saved: [], skipped: payload.length, warnings: [] }, origin);
      const lock = await calendarLock(env, changed.map(p => p.calendar_date));
      if (lock.error) return err(lock.error, lock.status, origin);
      const saved = await sbFetch(env, '/attendance_calendar?on_conflict=calendar_date', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(changed),
      });
      if (!saved.ok) return err('Gagal menyimpan kalender kerja', 500, origin);
      await logHrAudit(sbFetch, env, {
        entity: 'attendance_calendar', action: 'bulk_upsert', actorId: caps.selfId,
        before: changed.map(p => lama.get(p.calendar_date)).filter(Boolean),
        after: changed.map(({ created_by, ...p }) => p),
      });
      return ok({ saved: asArray(saved.data), skipped: payload.length - changed.length, warnings: lock.warnings }, origin);
    }

    // ── Kalender kerja: baca boleh untuk semua pemakai absensi/HR ───────────
    if (sub === 'calendar') {
      if (method === 'GET') {
        if (!caps.self && !hr.directory) return deny(origin, 'absensi:view');
        const year = todayWib().slice(0, 4);
        const from = url.searchParams.get('from') || `${year}-01-01`;
        const to = url.searchParams.get('to') || `${year}-12-31`;
        if (!isIsoDate(from) || !isIsoDate(to) || to < from) return err('Rentang tanggal tidak valid', 400, origin);
        const res = await sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=gte.${from}&calendar_date=lte.${to}&order=calendar_date.asc`);
        if (!res.ok) return err(res.error, 500, origin);
        return ok(res.data, origin);
      }
      if (!caps.manage) return deny(origin, 'absensi:manage_all');
      if (method === 'PUT') {
        const body = await safeJson(request);
        if (!isIsoDate(body.calendar_date)) return err('Tanggal kalender wajib diisi', 400, origin);
        if (!['holiday', 'workday'].includes(body.day_type)) return err('Tipe hari tidak valid', 400, origin);
        const lock = await calendarLock(env, body.calendar_date);
        if (lock.error) return err(lock.error, lock.status, origin);
        const payload = {
          calendar_date: body.calendar_date,
          day_type: body.day_type,
          name: cleanText(body.name, 120),
          created_by: caps.selfId,
        };
        const saved = await sbFetch(env, '/attendance_calendar?on_conflict=calendar_date', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify(payload),
        });
        if (!saved.ok) return err('Gagal menyimpan kalender kerja', 500, origin);
        await logHrAudit(sbFetch, env, { entity: 'attendance_calendar', action: 'upsert', actorId: caps.selfId, after: payload });
        return ok({ ...(asArray(saved.data)[0] || payload), warnings: lock.warnings }, origin);
      }
      if (method === 'DELETE') {
        const date = url.searchParams.get('date');
        if (!isIsoDate(date)) return err('Tanggal wajib diisi', 400, origin);
        const lock = await calendarLock(env, date);
        if (lock.error) return err(lock.error, lock.status, origin);
        const deleted = await sbFetch(env, `/attendance_calendar?calendar_date=eq.${date}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
        if (!deleted.ok) return err('Gagal menghapus kalender kerja', 500, origin);
        await logHrAudit(sbFetch, env, { entity: 'attendance_calendar', action: 'delete', actorId: caps.selfId, before: asArray(deleted.data)[0] || { calendar_date: date } });
        return ok({ deleted: true, warnings: lock.warnings }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── Kebijakan: baca untuk pengelola absensi/payroll, ubah = izin payroll ─
    // Satu pintu dengan PUT /hr/payroll/settings. Dulu rute ini hanya dijaga
    // gate absensi, jadi siapa pun yang bisa membuka Absensi bisa mengubah
    // potongan telat dan reward — artinya mengubah gaji.
    if (sub === 'policy') {
      if (method === 'GET') {
        if (!caps.manage && !hr.payrollView) return deny(origin, 'absensi:manage_all');
        const s = await getPayrollSettings(sbFetch, env);
        return ok({ ...payrollSettingsResponse(s), can_edit: hr.payrollProcess }, origin);
      }
      if (method === 'PUT') {
        if (!hr.payrollProcess) return deny(origin, 'hr:payroll_process');
        const body = await safeJson(request);
        const { patch, error } = buildPayrollSettingsPatch(body);
        if (error) return err(error, 400, origin);
        const before = payrollSettingsResponse(await getPayrollSettings(sbFetch, env));
        const order = clockOrderError(patch, before);
        if (order) return err(order, 400, origin);
        const saved = await sbFetch(env, '/settings?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
        if (!saved.ok) return err('Gagal menyimpan kebijakan absensi', 500, origin);
        await logHrAudit(sbFetch, env, { entity: 'payroll_settings', action: 'update', actorId: caps.selfId, before, after: patch });
        return ok(payrollSettingsResponse(await getPayrollSettings(sbFetch, env)), origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── Import XLS ZKTeco ──────────────────────────────────────────────────
    // Boleh untuk absensi:import (CS) — rute ini hanya MENAMBAH log mentah dari file mesin;
    // koreksi, mapping, dan kalender tetap butuh absensi:manage_all di bawah.
    if (sub === 'import-xls') {
      if (!caps.import) return deny(origin, 'absensi:import');
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      const body = await safeJson(request);
      const logs = asArray(body.logs);
      // Namespace device dikunci ke nama import. Dulu klien bebas memilih
      // agent_device_id, sehingga import bisa menimpa metadata device asli dan
      // mencampur log XLS ke namespace mesin ADMS.
      const devId = text(body.agent_device_id) || 'zkteco-xls-import';
      if (!XLS_DEVICE_IDS.has(devId)) return err('Namespace import tidak valid', 400, origin);
      if (!logs.length) return ok({ ok: true, inserted: 0, duplicates: 0, total: 0, rejected: 0 }, origin);
      if (logs.length > MAX_IMPORT_ROWS) return err(`Maksimal ${MAX_IMPORT_ROWS} baris per import`, 413, origin);

      const now = Date.now();
      let rejected = 0;
      const clean = [];
      for (const l of logs) {
        const pin = text(l.device_user_id);
        const punchTime = parseDeviceTime(l.punch_time);
        if (!RE_PIN.test(pin) || !punchTime || !plausiblePunch(punchTime, now)) { rejected += 1; continue; }
        clean.push({
          pin,
          name: cleanText(l.employee_name, 120),
          punchTime,
          punch: text(l.punch || '0').slice(0, 8),
          status: text(l.status || '0').slice(0, 8),
          verify: text(l.verify_type).slice(0, 8),
          raw: {
            uid: pin,
            name: cleanText(l.raw?.name ?? l.employee_name, 120),
            date: isIsoDate(l.raw?.date) ? l.raw.date : null,
            time: /^\d{2}:\d{2}$/.test(String(l.raw?.time || '')) ? l.raw.time : null,
            punch_index: Number.isInteger(l.raw?.punch_index) ? l.raw.punch_index : null,
          },
        });
      }
      if (!clean.length) return err('Tidak ada baris import yang valid', 400, origin);

      // Device import: dibuat sekali, metadata tidak pernah ditimpa.
      const devRes = await sbFetch(env, '/attendance_devices?on_conflict=agent_device_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({
          agent_device_id: devId, name: 'ZKTeco XLS Import', connection_type: 'lan', ip: '', port: 4370,
          status: 'online', source: 'xls', last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        }),
      });
      if (!devRes.ok) return err('Gagal menyiapkan device import', 500, origin);
      const { data: devRow } = await sbFetch(env, `/attendance_devices?agent_device_id=eq.${encodeURIComponent(devId)}&select=id,source,status&limit=1`);
      const deviceId = asArray(devRow)[0]?.id || null;
      // Baris lama dengan ID impor tapi sumber lain (mis. didaftarkan lewat /iclock sebelum
      // impor pertama) diluruskan jadi 'xls' — supaya tidak pernah bisa disetujui sebagai ADMS.
      if (deviceId && asArray(devRow)[0]?.source !== 'xls') {
        await sbFetch(env, `/attendance_devices?id=eq.${deviceId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ source: 'xls', status: 'online', name: 'ZKTeco XLS Import', updated_at: new Date().toISOString() }),
        });
      }

      const namesByPin = new Map();
      for (const l of clean) if (l.name && !namesByPin.has(l.pin)) namesByPin.set(l.pin, l.name);
      const users = await upsertDeviceUsers(sbFetch, env, {
        deviceId,
        agentDeviceId: devId,
        named: [...namesByPin.entries()].map(([pin, name]) => ({ device_user_id: pin, name })),
        pinsOnly: clean.map(l => l.pin),
      });
      if (!users.ok) return err(users.error, 500, origin);

      const pinMap = await fetchPinMap(sbFetch, env, devId);
      if (!pinMap) return err('Gagal memuat mapping ID mesin — import dibatalkan, coba lagi', 500, origin);
      // Pemisahan tugas: file XLS bisa disunting sebelum diimpor, jadi tap untuk ID mesin milik
      // pengimpor sendiri dilewati (admin dikecualikan) — sama dengan larangan koreksi diri sendiri.
      const ownPins = new Set();
      if (!caps.admin) {
        const me = await sbFetch(env, `/employee_profiles?user_id=eq.${caps.selfId}&select=id&limit=1`);
        if (!me.ok) return err('Gagal memeriksa profil pengimpor — import dibatalkan, coba lagi', 503, origin);
        const myId = asArray(me.data)[0]?.id || null;
        for (const [pin, m] of pinMap) {
          if ((m.app_user_id && m.app_user_id === caps.selfId) || (myId && m.employee_id === myId)) ownPins.add(pin);
        }
      }
      const warnings = [];
      const perPin = {};
      let ownSkipped = 0;
      let beforeValid = 0;
      const logRows = [];
      for (const l of clean) {
        if (ownPins.has(l.pin)) { ownSkipped += 1; continue; }
        const link = linkLog(pinMap, l.pin, l.punchTime);
        if (link.beforeValid) beforeValid += 1;
        perPin[l.pin] = (perPin[l.pin] || 0) + 1;
        logRows.push({
          device_id: deviceId,
          agent_device_id: devId,
          device_user_id: l.pin,
          app_user_id: link.app_user_id,
          employee_id: link.employee_id,
          punch_time: l.punchTime,
          punch: l.punch,
          status: l.status,
          verify_type: l.verify || null,
          raw: l.raw,
        });
      }
      if (ownSkipped) warnings.push(`${ownSkipped} baris milik ID mesin kamu sendiri dilewati — minta pengelola lain mengimpornya.`);
      if (beforeValid) warnings.push(`${beforeValid} baris bertanggal sebelum mapping ID mesinnya berlaku — disimpan tanpa karyawan; tautkan lewat Mapping (berlaku sejak).`);

      const saved = await insertLogs(sbFetch, env, logRows);
      if (!saved.ok) return err(`${saved.error} (${saved.inserted} baris pertama sudah tersimpan; import ulang aman karena duplikat dilewati)`, 500, origin);
      const inserted = saved.inserted;
      const duplicates = Math.max(0, logRows.length - inserted);
      warnings.push(...await markStaleForNewLogs(sbFetch, env, saved.dates));

      const nowIso = new Date().toISOString();
      await sbFetch(env, '/attendance_sync_runs', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          device_id: deviceId, agent_device_id: devId, started_at: nowIso, finished_at: nowIso,
          log_count: logRows.length, inserted_count: inserted, duplicate_count: duplicates,
          status: rejected ? 'partial' : 'success',
        }),
      });
      // Jumlah baris per ID mesin: jejak siapa yang tapnya ditambahkan lewat file.
      await logHrAudit(sbFetch, env, {
        entity: 'attendance_import', action: 'import_xls', actorId: caps.selfId,
        after: { total: logs.length, valid: logRows.length, inserted, duplicates, rejected, own_skipped: ownSkipped, before_valid: beforeValid, per_pin: perPin },
      });
      return ok({ ok: true, inserted, duplicates, rejected, total: logRows.length, own_skipped: ownSkipped, warnings }, origin);
    }

    // Semua rute di bawah = pengelolaan absensi seluruh karyawan.
    if (!caps.manage) return deny(origin, 'absensi:manage_all');

    // ── Device ───────────────────────────────────────────────────────────────
    if (sub === 'devices') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const [{ data: devices }, { data: runs }] = await Promise.all([
        sbFetch(env, '/attendance_devices?order=created_at.desc&limit=100'),
        sbFetch(env, '/attendance_sync_runs?order=created_at.desc&limit=20'),
      ]);
      return ok({ devices: asArray(devices), recent_runs: asArray(runs) }, origin);
    }

    const deviceMatch = sub.match(/^devices\/([^/]+)$/);
    if (deviceMatch) {
      if (method !== 'PATCH') return err('Method tidak diizinkan', 405, origin);
      const id = deviceMatch[1];
      if (!isUuid(id)) return err('ID device tidak valid', 400, origin);
      const body = await safeJson(request);
      // 'online' = disetujui. Device ADMS baru masuk sebagai 'pending' dan
      // lognya ditolak sampai disetujui di sini.
      if (!['online', 'blocked'].includes(body.status)) return err('Status device harus online (setujui) atau blocked', 400, origin);
      const { data: cur } = await sbFetch(env, `/attendance_devices?id=eq.${id}&select=*&limit=1`);
      const before = asArray(cur)[0];
      if (!before) return err('Device tidak ditemukan', 404, origin);
      const patch = { status: body.status, updated_at: new Date().toISOString() };
      // Perangkat lama tanpa sumber yang DISETUJUI admin = mesin ADMS (satu-satunya jalur yang
      // butuh persetujuan). Sumber agent/xls tidak pernah diubah dari sini.
      // ID namespace impor tidak pernah jadi ADMS — dulu menyetujuinya membuka /iclock untuk tap
      // palsu atas nama impor XLS.
      if (XLS_DEVICE_IDS.has(before.agent_device_id) || before.source === 'xls') {
        if (before.source !== 'xls') patch.source = 'xls';
      } else if (body.status === 'online' && !before.source) {
        patch.source = 'adms';
      }
      const name = cleanText(body.name, 120);
      if (name) patch.name = name;
      const saved = await sbFetch(env, `/attendance_devices?id=eq.${id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      });
      if (!saved.ok) return err('Gagal memperbarui device', 500, origin);
      await logHrAudit(sbFetch, env, {
        entity: 'attendance_device', entityId: id, action: body.status === 'blocked' ? 'block' : 'approve',
        actorId: caps.selfId, before: { status: before.status, name: before.name }, after: patch,
      });
      // Selalu objek: body JSON `null` dibaca api() di frontend sebagai sesi habis.
      return ok({ device: asArray(saved.data)[0] || null }, origin);
    }

    // ── Mapping PIN → profil karyawan ──────────────────────────────────────
    if (sub === 'mapping') {
      if (method === 'GET') {
        const [usersRes, appUsersRes, employeesRes] = await Promise.all([
          sbFetchAll(sbFetch, env, '/attendance_device_users?select=*&order=name.asc.nullslast,id.asc'),
          sbFetch(env, '/app_users?order=nama.asc&select=id,nama,role'),
          sbFetchAll(sbFetch, env, '/employee_profiles?select=id,user_id,nama,nik,exit_date,app_users!user_id(id,nama,role)&order=nama.asc.nullslast,id.asc'),
        ]);
        if (!usersRes.ok || !employeesRes.ok) return err('Gagal memuat mapping', 500, origin);
        return ok({ device_users: usersRes.data, app_users: asArray(appUsersRes.data), employees: employeesRes.data }, origin);
      }
      if (method === 'PUT') {
        const body = await safeJson(request);
        if (!isUuid(body.id)) return err('id mapping wajib diisi', 400, origin);
        if (body.employee_id && !isUuid(body.employee_id)) return err('ID karyawan tidak valid', 400, origin);
        if (body.app_user_id && !isUuid(body.app_user_id)) return err('ID akun tidak valid', 400, origin);
        const backfillFrom = body.backfill_from || null;
        if (backfillFrom && !isIsoDate(backfillFrom)) return err('Tanggal berlaku mapping tidak valid', 400, origin);

        const mappingRes = await sbFetch(
          env,
          `/attendance_device_users?id=eq.${body.id}&select=id,agent_device_id,device_user_id,employee_id,app_user_id,valid_from&limit=1`,
        );
        if (!mappingRes.ok) return err('Gagal memuat mapping — coba lagi', 503, origin);
        const mapping = asArray(mappingRes.data)[0];
        if (!mapping) return err('User mesin tidak ditemukan', 404, origin);

        let employeeId = body.employee_id || null;
        let appUserId = body.app_user_id || null;
        if (employeeId) {
          const { data: employeeRows } = await sbFetch(env, `/employee_profiles?id=eq.${employeeId}&select=id,user_id&limit=1`);
          const employee = asArray(employeeRows)[0];
          if (!employee) return err('Profil karyawan tidak ditemukan', 404, origin);
          appUserId = employee.user_id || null;
        } else if (appUserId) {
          const { data: employeeRows } = await sbFetch(env, `/employee_profiles?user_id=eq.${appUserId}&select=id,user_id&limit=1`);
          employeeId = asArray(employeeRows)[0]?.id || null;
        }

        // Pemisahan tugas: memindahkan PIN (dan log lamanya) ke/dari profil
        // sendiri sama dengan mengoreksi absensi sendiri — mengubah gaji.
        if (!caps.admin && caps.selfId && [appUserId, mapping.app_user_id].includes(caps.selfId)) {
          return err('Mapping ID mesin milik sendiri harus diubah pengelola lain', 403, origin);
        }

        // Masa berlaku: PIN yang pernah dipegang orang lain (dipindah, atau dilepas lalu dipakai
        // lagi) berlaku sejak tanggal backfill / hari ini — log lama yang datang belakangan tidak
        // ikut ke pemegang baru. Mapping pertama berlaku untuk semua tanggal. Menyimpan ulang ke
        // karyawan yang sama tidak menggeser tanggalnya.
        const sameHolder = (mapping.employee_id || null) === employeeId;
        const hadHolder = Boolean(mapping.employee_id || mapping.valid_from);
        const curFrom = mapping.valid_from ? String(mapping.valid_from).slice(0, 10) : null;
        const validFrom = sameHolder
          ? (curFrom && backfillFrom && backfillFrom < curFrom ? backfillFrom : curFrom)
          : (hadHolder ? (backfillFrom || todayWib()) : null);

        // Log yang akan ditautkan ulang (lihat backfill di bawah) dan tanggal paling awalnya:
        // dengan tanggal backfill = sejak tanggal itu; tanpa tanggal = log yang belum dimapping
        // (sejak masa berlaku). Menyimpan ulang mapping tanpa log menggantung tidak menyentuh payroll.
        const base = `/attendance_logs?agent_device_id=eq.${encodeURIComponent(mapping.agent_device_id)}&device_user_id=eq.${encodeURIComponent(mapping.device_user_id)}`;
        const unmappedSince = validFrom ? `&punch_time=gte.${encodeURIComponent(wibDayStartUtc(validFrom))}` : '';
        let relinkFrom = backfillFrom || null;
        if (!backfillFrom && employeeId) {
          const first = await sbFetch(env, `${base}&employee_id=is.null${unmappedSince}&select=punch_time&order=punch_time.asc&limit=1`);
          if (!first.ok) return err('Gagal memeriksa log yang belum dimapping — mapping tidak disimpan', 500, origin);
          const t = asArray(first.data)[0]?.punch_time;
          relinkFrom = t ? wibDay(t) : null;
        }

        // Periksa payroll yang terdampak SEBELUM menulis apa pun (fail-closed): yang sudah
        // dibayar cukup diberi tahu (slipnya tidak berubah), yang sudah final ditandai basi.
        const warnings = [];
        if (relinkFrom) {
          const found = await findPayrollsCovering(sbFetch, env, { from: relinkFrom, to: todayWib(), statuses: ['paid', 'finalized'] });
          if (!found.ok) return err('Gagal memeriksa periode payroll — mapping tidak disimpan', 500, origin);
          if (found.rows.some(p => p.status === 'paid')) warnings.push(`Log sejak ${relinkFrom} ikut periode payroll yang sudah dibayar; slip yang sudah dibayar tidak berubah.`);
          const finalized = found.rows.filter(p => p.status === 'finalized');
          const marked = await markPayrollsStale(sbFetch, env, finalized, 'Mapping ID mesin diubah sesudah finalisasi');
          if (!marked.ok) return err('Gagal menandai payroll yang perlu dihitung ulang — mapping tidak disimpan', 500, origin);
          for (const p of finalized) warnings.push(`Payroll ${payrollPeriodLabel(p)} sudah difinalisasi — hitung ulang sebelum dibayar.`);
        }

        const patched = await sbFetch(env, `/attendance_device_users?id=eq.${body.id}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ employee_id: employeeId, app_user_id: appUserId, valid_from: validFrom, updated_at: new Date().toISOString() }),
        });
        if (!patched.ok) return err('Gagal update mapping', 500, origin);

        // Backfill log lama. Dulu SELURUH riwayat PIN ditulis ulang, sehingga PIN
        // yang dipakai ulang membuat karyawan baru mewarisi absensi karyawan lama.
        //   - tanpa tanggal: hanya log yang belum pernah dimapping (sejak masa berlaku, kalau ada)
        //   - dengan tanggal: log sejak tanggal itu (koreksi mapping yang salah)
        //   - melepas mapping tanpa tanggal: riwayat lama dibiarkan
        let backfill = 'none';
        let logPatch = null;
        if (backfillFrom) {
          backfill = 'from_date';
          logPatch = await sbFetch(env, `${base}&punch_time=gte.${encodeURIComponent(wibDayStartUtc(backfillFrom))}`, {
            method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ employee_id: employeeId, app_user_id: appUserId }),
          });
        } else if (employeeId) {
          backfill = 'unmapped_only';
          if (relinkFrom) {
            logPatch = await sbFetch(env, `${base}&employee_id=is.null${unmappedSince}`, {
              method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ employee_id: employeeId, app_user_id: appUserId }),
            });
          }
        }
        if (logPatch && !logPatch.ok) return err('Mapping tersimpan, tetapi pembaruan log lama gagal — ulangi simpan', 500, origin);

        await logHrAudit(sbFetch, env, {
          entity: 'attendance_mapping', entityId: mapping.id, employeeId: employeeId || mapping.employee_id,
          action: employeeId ? 'map' : 'unmap', actorId: caps.selfId,
          before: { employee_id: mapping.employee_id, app_user_id: mapping.app_user_id },
          after: { employee_id: employeeId, app_user_id: appUserId, backfill, backfill_from: backfillFrom, valid_from: validFrom },
        });
        return ok({ mapping: asArray(patched.data)[0] || null, backfill, warnings }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── Buat & mapping otomatis dari nama di mesin ─────────────────────────
    if (sub === 'bootstrap-employees') {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      const [usersRes, profilesRes] = await Promise.all([
        sbFetchAll(sbFetch, env, '/attendance_device_users?employee_id=is.null&select=id,agent_device_id,device_user_id,name&order=id.asc'),
        sbFetchAll(sbFetch, env, '/employee_profiles?select=id,user_id,nama&order=id.asc'),
      ]);
      if (!usersRes.ok || !profilesRes.ok) return err('Gagal memuat data mapping', 500, origin);

      const key = (s) => text(s).replace(/\s+/g, ' ').toLocaleLowerCase('id-ID');
      // Nama dobel = tebakan. Dulu profil kedua bernama sama menimpa yang pertama di peta, dan dua
      // orang bernama sama di satu mesin ikut dimapping ke satu profil — tap dua orang jadi satu.
      const profileCount = new Map();
      for (const p of profilesRes.data) if (text(p.nama)) profileCount.set(key(p.nama), (profileCount.get(key(p.nama)) || 0) + 1);
      const profilesByName = new Map(profilesRes.data.filter(p => text(p.nama) && profileCount.get(key(p.nama)) === 1).map(p => [key(p.nama), p]));
      const named = usersRes.data.filter(u => text(u.name) && !/^user\s+\d+$/i.test(text(u.name)));
      // Satu orang boleh terdaftar di beberapa mesin (nama sama, mesin beda); yang dobel adalah
      // nama sama untuk PIN berbeda di SATU mesin.
      const pinsPerName = new Map();
      for (const u of named) {
        const k = `${u.agent_device_id}\u0000${key(u.name)}`;
        if (!pinsPerName.has(k)) pinsPerName.set(k, new Set());
        pinsPerName.get(k).add(String(u.device_user_id));
      }
      const dupOnDevice = new Set();
      for (const [k, pins] of pinsPerName) if (pins.size > 1) dupOnDevice.add(k.split('\u0000')[1]);
      const ambiguousNames = new Set([...dupOnDevice, ...[...profileCount].filter(([, n]) => n > 1).map(([k]) => k)]);
      const candidates = named.filter(u => !ambiguousNames.has(key(u.name)));
      const ambiguous = named.length - candidates.length;
      const skipped = usersRes.data.length - named.length;

      // Satu request untuk semua profil baru (dulu satu request per orang).
      // Membuat profil karyawan = data HR, jadi butuh izin HR yang sama dengan
      // POST /hr/employees. Tanpa izin itu, yang dikerjakan hanya mapping ke
      // profil yang sudah ada.
      const missing = [...new Set(candidates.map(u => key(u.name)).filter(k => !profilesByName.has(k)))];
      const toCreate = hr.employeeManage ? missing : [];
      const notCreated = missing.length - toCreate.length;
      let created = 0;
      if (toCreate.length) {
        const nameByKey = new Map(candidates.map(u => [key(u.name), text(u.name).replace(/\s+/g, ' ')]));
        const inserted = await sbFetch(env, '/employee_profiles', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(toCreate.map(k => ({
            // Nama dari mesin = karyawan yang sudah bekerja → kuota setahun penuh (2026: sisa sejak Oktober)
            nama: nameByKey.get(k), leave_quota: kuotaCutiAwal({ joinDate: '2000-01-01', today: todayWib() }), basic_salary: 0, allowance: 0, pay_cycle: 'monthly',
          }))),
        });
        if (!inserted.ok) return err(sbErrorMessage(inserted, 'Gagal membuat profil karyawan'), 500, origin);
        for (const p of asArray(inserted.data)) profilesByName.set(key(p.nama), p);
        created = asArray(inserted.data).length;
      }

      const now = new Date().toISOString();
      const matched = candidates
        .map(u => ({ u, p: profilesByName.get(key(u.name)) }))
        .filter(x => x.p?.id);
      // Pemisahan tugas: profil milik sendiri tidak dimapping otomatis.
      const ownSkipped = caps.admin ? 0 : matched.filter(x => x.p.user_id && x.p.user_id === caps.selfId).length;
      const mapRows = matched
        .filter(x => caps.admin || !(x.p.user_id && x.p.user_id === caps.selfId))
        .map(({ u, p }) => ({
          id: u.id, agent_device_id: u.agent_device_id, device_user_id: u.device_user_id,
          employee_id: p.id, app_user_id: p.user_id || null, updated_at: now,
        }));
      if (mapRows.length) {
        const upd = await sbFetch(env, '/attendance_device_users?on_conflict=id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(mapRows),
        });
        if (!upd.ok) return err('Profil dibuat, tetapi mapping gagal disimpan — ulangi', 500, origin);
      }

      const warnings = [];
      for (const row of mapRows) {
        const res = await sbFetch(
          env,
          `/attendance_logs?agent_device_id=eq.${encodeURIComponent(row.agent_device_id)}&device_user_id=eq.${encodeURIComponent(row.device_user_id)}&employee_id=is.null`,
          { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ employee_id: row.employee_id, app_user_id: row.app_user_id }) },
        );
        if (!res.ok) warnings.push(`Log lama ID mesin ${row.device_user_id} belum ikut diperbarui`);
      }
      if (created) warnings.push(`${created} profil baru bergaji 0 — lengkapi gaji, NIK, dan tanggal masuk di HR; profil bergaji 0 dilewati payroll.`);
      if (notCreated) warnings.push(`${notCreated} nama di mesin belum punya profil karyawan — pembuatan profil butuh izin kelola data karyawan (hr:employee_manage).`);
      if (ownSkipped) warnings.push('ID mesin yang cocok dengan profil kamu sendiri tidak dimapping — minta pengelola lain.');
      if (ambiguous) warnings.push(`${ambiguous} ID mesin bernama sama dengan orang lain (di mesin atau di profil karyawan) — tidak dimapping otomatis; mapping manual di tabel ini.`);

      await logHrAudit(sbFetch, env, {
        entity: 'attendance_mapping', action: 'bootstrap', actorId: caps.selfId,
        after: { created, mapped: mapRows.length, skipped, ambiguous, not_created: notCreated, own_skipped: ownSkipped },
      });
      return ok({ created, mapped: mapRows.length, skipped, ambiguous, not_created: notCreated, warnings }, origin);
    }

    // ── Koreksi harian ─────────────────────────────────────────────────────
    if (sub === 'adjustments') {
      const body = method === 'PUT' ? await safeJson(request) : {};
      const employeeId = method === 'PUT' ? body.employee_id : url.searchParams.get('employee_id');
      const date = method === 'PUT' ? body.attendance_date : url.searchParams.get('date');
      if (!['PUT', 'DELETE'].includes(method)) return err('Method tidak diizinkan', 405, origin);
      if (!isUuid(employeeId) || !isIsoDate(date)) return err('Karyawan dan tanggal wajib diisi', 400, origin);

      const empRes = await sbFetch(env, `/employee_profiles?id=eq.${employeeId}&select=id,user_id,nama,pay_cycle&limit=1`);
      if (!empRes.ok) return err('Gagal memuat profil karyawan — coba lagi', 503, origin);
      const employee = asArray(empRes.data)[0];
      if (!employee) return err('Profil karyawan tidak ditemukan', 404, origin);
      // Pemisahan tugas: koreksi absensi mengubah gaji, jadi tidak boleh untuk diri sendiri.
      if (employee.user_id && employee.user_id === caps.selfId && !caps.admin) {
        return err('Koreksi absensi untuk diri sendiri harus dilakukan pengelola lain', 403, origin);
      }

      const curRes = await sbFetch(env, `/attendance_day_adjustments?employee_id=eq.${employeeId}&attendance_date=eq.${date}&select=*&limit=1`);
      if (!curRes.ok) return err('Gagal memuat koreksi absensi — coba lagi', 503, origin);
      const current = asArray(curRes.data)[0] || null;
      // Sakit/izin membebaskan hari kerja seperti cuti — keputusan pengelola cuti, bukan pengelola
      // absensi saja. Berlaku juga untuk mengubah/menghapus koreksi sakit/izin yang sudah ada.
      const leaveLike = LEAVE_LIKE_ADJUSTMENTS.has(current?.status) || (method === 'PUT' && LEAVE_LIKE_ADJUSTMENTS.has(body.status));
      if (leaveLike && !hr.leaveManage) return deny(origin, 'hr:leave_manage');

      if (method === 'DELETE' && !current) return ok({ deleted: false, warnings: [] }, origin);

      let fields = null;
      if (method === 'PUT') {
        if (!ADJUSTMENT_STATUSES.has(body.status)) {
          return err(body.status === 'leave' ? 'Cuti dicatat lewat menu Cuti & Izin (memotong kuota), bukan koreksi absensi' : 'Status koreksi tidak valid', 400, origin);
        }
        const note = cleanText(body.note, 500);
        if (!note) return err('Catatan koreksi wajib diisi', 400, origin);
        const wantsClock = (body.check_in != null && body.check_in !== '') || (body.check_out != null && body.check_out !== '');
        if (wantsClock && !caps.editClock) return deny(origin, 'absensi:edit_clock');
        const checkIn = wantsClock ? parseWibTimestamp(body.check_in, date) : (current?.check_in || null);
        let checkOut = wantsClock ? parseWibTimestamp(body.check_out, date) : (current?.check_out || null);
        if (wantsClock && body.check_in && !checkIn) return err('Jam masuk tidak valid', 400, origin);
        if (wantsClock && body.check_out && !checkOut) return err('Jam pulang tidak valid', 400, origin);
        // Shift lewat tengah malam: jam pulang lebih awal dari jam masuk DAN sebelum 06.00 = besok
        // paginya. Dulu ditolak "jam pulang sebelum jam masuk".
        if (wantsClock && checkIn && checkOut && checkOut < checkIn && /^0?[0-5]:\d{2}$/.test(String(body.check_out).trim())) {
          checkOut = parseWibTimestamp(body.check_out, addDays(date, 1));
        }
        if (checkIn && checkOut && checkOut < checkIn) return err('Jam pulang tidak boleh sebelum jam masuk', 400, origin);
        fields = { status: body.status, check_in: checkIn, check_out: checkOut, note, updated_at: new Date().toISOString() };
      }

      // Payroll dibayar → tolak; final → tandai basi SEBELUM koreksinya disimpan.
      const lock = await findPayrollsCovering(sbFetch, env, { from: date, to: date, employeeId, statuses: ['paid', 'finalized'] });
      if (!lock.ok) return err('Gagal memeriksa periode payroll', 500, origin);
      const paid = lock.rows.find(p => p.status === 'paid');
      if (paid) return err(`Tanggal ini masuk payroll ${payrollPeriodLabel(paid)} yang sudah dibayar`, 409, origin);
      const finalized = lock.rows.filter(p => p.status === 'finalized');
      const marked = await markPayrollsStale(sbFetch, env, finalized, 'Koreksi absensi sesudah finalisasi');
      if (!marked.ok) return err('Gagal menandai payroll yang perlu dihitung ulang — coba lagi', 500, origin);
      const warnings = finalized.map(p => `Payroll ${payrollPeriodLabel(p)} sudah difinalisasi — hitung ulang sebelum dibayar supaya koreksi ini ikut terhitung.`);

      if (method === 'DELETE') {
        const deleted = await sbFetch(env, `/attendance_day_adjustments?id=eq.${current.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        if (!deleted.ok) return err('Gagal menghapus koreksi absensi', 500, origin);
        await logHrAudit(sbFetch, env, {
          entity: 'attendance_adjustment', entityId: current.id, employeeId, action: 'delete', actorId: caps.selfId, before: current,
        });
        return ok({ deleted: true, warnings }, origin);
      }

      // created_by tetap milik pembuat pertama; perubahan berikutnya ada di hr_audit_log.
      const saved = current
        ? await sbFetch(env, `/attendance_day_adjustments?id=eq.${current.id}`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(fields),
        })
        : await sbFetch(env, '/attendance_day_adjustments', {
          method: 'POST', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ ...fields, employee_id: employeeId, attendance_date: date, created_by: caps.selfId }),
        });
      if (!saved.ok) return err('Gagal menyimpan koreksi absensi', 500, origin);
      const row = asArray(saved.data)[0] || null;
      await logHrAudit(sbFetch, env, {
        entity: 'attendance_adjustment', entityId: row?.id || current?.id, employeeId,
        action: current ? 'update' : 'create', actorId: caps.selfId, before: current, after: fields,
      });
      return ok({ ...(row || fields), warnings }, origin);
    }

    // ── Log mentah ─────────────────────────────────────────────────────────
    if (sub === 'logs') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const from = url.searchParams.get('from') || todayWib();
      const to = url.searchParams.get('to') || from;
      if (!isIsoDate(from) || !isIsoDate(to) || to < from) return err('Rentang tanggal tidak valid', 400, origin);
      if (daysInclusive(from, to) > MAX_RANGE_DAYS) return err(`Rentang log maksimal ${MAX_RANGE_DAYS} hari`, 400, origin);
      const employeeId = url.searchParams.get('employee_id');
      if (employeeId && !isUuid(employeeId)) return err('ID karyawan tidak valid', 400, origin);
      // Batas hari WIB, bukan UTC — dulu tap 00:00–06:59 WIB muncul di tanggal kemarin.
      const res = await sbFetchAll(
        sbFetch,
        env,
        `/attendance_logs?punch_time=gte.${encodeURIComponent(wibDayStartUtc(from))}&punch_time=lt.${encodeURIComponent(wibDayStartUtc(addDays(to, 1)))}`
          + `${employeeId ? `&employee_id=eq.${employeeId}` : ''}&order=punch_time.desc,id.desc`,
        { maxRows: 5000 },
      );
      if (!res.ok) return err(res.error, 500, origin);
      return ok(res.data, origin);
    }

    // ── Laporan harian ─────────────────────────────────────────────────────
    if (sub === 'report/daily') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const date = url.searchParams.get('date') || todayWib();
      if (!isIsoDate(date)) return err('Tanggal tidak valid', 400, origin);
      const today = todayWib();
      const [empRes, logRes, leaveRes, adjRes, calRes, firstTaps, settings, usersRes] = await Promise.all([
        sbFetchAll(sbFetch, env, `/employee_profiles?select=${EMPLOYEE_SELECT}&order=nama.asc.nullslast,id.asc`),
        sbFetchAll(sbFetch, env, `/attendance_logs?punch_time=gte.${encodeURIComponent(wibDayStartUtc(date))}&punch_time=lt.${encodeURIComponent(wibDayStartUtc(addDays(date, 1)))}&select=id,employee_id,app_user_id,punch_time,status&order=punch_time.asc,id.asc`),
        sbFetchAll(sbFetch, env, `/leave_requests?status=eq.approved&start_date=lte.${date}&end_date=gte.${date}&select=id,user_id,employee_id,leave_type,reason,start_date,end_date,status&order=id.asc`),
        sbFetchAll(sbFetch, env, `/attendance_day_adjustments?attendance_date=eq.${date}&select=*&order=id.asc`),
        sbFetchAll(sbFetch, env, `/attendance_calendar?calendar_date=eq.${date}&select=*&order=calendar_date.asc`),
        fetchFirstTaps(sbFetch, env),
        getPayrollSettings(sbFetch, env),
        sbFetchAll(sbFetch, env, '/attendance_device_users?employee_id=not.is.null&select=agent_device_id,device_user_id,name,employee_id&order=id.asc'),
      ]);
      for (const r of [empRes, logRes, leaveRes, adjRes, calRes, firstTaps]) if (!r.ok) return err(r.error || 'Gagal memuat laporan', 500, origin);
      const calendar = asArray(calRes.data);
      const tracked = trackedSinceMap(firstTaps.data, asArray(empRes.data));
      const ledger = buildAttendanceLedger({
        employees: empRes.data, logs: logRes.data, leaves: leaveRes.data, adjustments: adjRes.data,
        calendar, settings, from: date, to: date, today, trackedEmployeeIds: tracked,
        daysWithData: datesWithTaps(asArray(logRes.data)),
      });
      const userByEmployee = new Map(asArray(usersRes.data).map(u => [u.employee_id, u]));
      const rows = ledger.map(row => {
        const deviceUser = userByEmployee.get(row.employee_id) || {};
        return {
          ...row,
          agent_device_id: deviceUser.agent_device_id || null,
          device_user_id: deviceUser.device_user_id || '—',
          device_user_name: deviceUser.name || null,
          total_minutes: row.check_in && row.check_out ? minutesBetween(row.check_in, row.check_out) : 0,
        };
      });
      const workday = workDates(date, date, settings, calendar).length > 0;
      // Nama liburnya untuk layar: dulu tanggal libur tampil "Belum Ada Data Presensi".
      const cal = calendar.find(c => c.day_type === 'holiday');
      const libur = workday ? null : { nama: cal ? (cal.name || 'Libur perusahaan') : null, kalender: !!cal };
      return ok({ date, workday, libur, rows }, origin);
    }

    // ── Rekap bulanan ──────────────────────────────────────────────────────
    if (sub === 'report/monthly') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const q = url.searchParams.get('month');
      if (q && !isMonth(q)) return err('Bulan tidak valid (YYYY-MM)', 400, origin);
      const month = q || monthWib();
      let data;
      try { data = await loadMonthLedger(env, { month }); } catch (e) { return err(e.message, 500, origin); }
      const summaries = summarizeAttendance(data.ledger, data.employees, data.settings);
      const rows = data.employees
        .filter(employee => employmentRange(employee, data.from, data.to))
        .map(employee => {
          const summary = summaries.get(employee.id) || {};
          const deviceUser = data.userByEmployee.get(employee.id) || {};
          const details = summary.details || [];
          return {
            month,
            employee_id: employee.id,
            employee_name: employee.nama || employee.app_users?.nama || employee.nik || 'Karyawan',
            agent_device_id: deviceUser.agent_device_id || null,
            device_user_id: deviceUser.device_user_id || '—',
            tracked: data.tracked.has(employee.id),
            present_days: summary.present_days || 0,
            absent_days: summary.absent_days || 0,
            late_days: summary.late_days || 0,
            late_minutes: summary.late_minutes || 0,
            early_leave_days: summary.early_leave_days || 0,
            early_leave_minutes: summary.early_leave_minutes || 0,
            overtime_hours: summary.overtime_hours || 0,
            incomplete_days: summary.incomplete_days || 0,
            leave_days: summary.leave_days || 0,
            unpaid_leave_days: summary.unpaid_leave_days || 0,
            untracked_days: summary.untracked_days || 0,
            total_minutes: details.reduce((total, d) => total + (d.check_in && d.check_out ? minutesBetween(d.check_in, d.check_out) : 0), 0),
          };
        });
      return ok({
        month,
        workdays: data.reportEnd ? workDates(data.from, data.reportEnd, data.settings, data.calendar).length : 0,
        rows: rows.sort((a, b) => a.employee_name.localeCompare(b.employee_name)),
      }, origin);
    }

    return err('Not found', 404, origin);
  };
}

// ── ZKBio / ADMS Push Protocol ────────────────────────────────────────────────
// Device ZKTeco (WL20, dll) push attendance ke server via HTTP.
//
// Endpoint yang device panggil:
//   GET  /iclock/cdata?SN=<serial>&options=all  → kirim config ke device
//   POST /iclock/cdata?SN=<serial>&table=ATTLOG → terima data absensi
//   GET  /iclock/getrequest?SN=<serial>          → device polling command (balas OK)
//   POST /iclock/deviceinfo?SN=<serial>          → device kirim info (balas OK)
//
// KEAMANAN: protokol ADMS tidak punya autentikasi — identitas device hanya SN
// di query string. Karena itu:
//   - SN baru didaftarkan sebagai 'pending' dan lognya DITOLAK (HTTP 403, mesin
//     menyimpan datanya dan mencoba lagi) sampai admin menyetujui device di tab
//     Device.
//   - Hanya perangkat ber-source 'adms' yang diterima. ID agent (didaftarkan
//     lewat jalur bersecret) dan namespace impor XLS selalu ditolak di sini —
//     dulu keduanya lolos karena statusnya 'online'. Source NULL ditolak.
//   - Device 'blocked' selalu ditolak.
//   - Tap di masa depan / terlalu lama ditolak, body dibatasi 1 MB.
// SN tertera di bodi mesin, jadi SN yang disetujui tetap bisa dipalsukan oleh
// orang yang mengetahuinya. Pantau tab Log dan riwayat sync.

/** Balasan handshake: protokol PUSH mengawali opsi dengan `GET OPTION FROM: <SN>` — sebagian
 *  firmware mengabaikan seluruh balasan tanpa baris itu. */
const admsConfig = (sn) => [
  `GET OPTION FROM: ${sn}`,
  'ATTLOGStamp=0',
  'OPERLOGStamp=9999999999',
  'ATTPHOTOStamp=0',
  'ErrorDelay=30',
  'Delay=10',
  'TransTimes=00:00;23:59',
  'TransInterval=1',
  'TransFlag=1000000000',
  'TimeZone=7',
  'Realtime=1',
  'Encrypt=0',
  'ServerVer=2.2',
  'PushProtVer=2.2',
].join('\r\n');

const RE_DEVICE_DATETIME = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

/**
 * Baris ATTLOG. Urutan resmi protokol PUSH ZKTeco:
 *   PIN \t Waktu \t Status \t Verify \t WorkCode \t Reserved \t Reserved
 * Parser lama mengira `PIN \t Verify \t Waktu \t Status` — baris mesin asli (waktu di kolom
 * ke-2) selalu ditolak, sehingga ADMS tidak pernah memasukkan satu tap pun. Urutan lama tetap
 * diterima; urutannya dikenali dari kolom mana yang berupa tanggal-jam.
 * Baris rusak dilewati satu per satu (dulu satu datetime rusak menggagalkan seluruh batch) dan
 * contohnya dikembalikan supaya bisa dicatat di perangkat.
 */
export function parseAttlog(body, now = Date.now()) {
  const records = [];
  const samples = [];
  let rejected = 0;
  const reject = (line) => {
    rejected += 1;
    if (samples.length < 3) samples.push(line.slice(0, 80));
  };
  for (const line of String(body || '').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('ATTLOG') || t.startsWith('=')) continue;
    const parts = t.split('\t').map(p => p.trim());
    let pin; let datetime; let status; let verify; let workcode;
    if (parts.length >= 2 && RE_DEVICE_DATETIME.test(parts[1])) {
      [pin, datetime, status = '0', verify = '', workcode = '0'] = parts;
    } else if (parts.length >= 4 && RE_DEVICE_DATETIME.test(parts[2])) {
      [pin, verify, datetime, status, workcode = '0'] = parts;
    } else { reject(t); continue; }
    const punchTime = parseDeviceTime(datetime);
    if (!RE_PIN.test(pin) || !punchTime || !plausiblePunch(punchTime, now)) { reject(t); continue; }
    records.push({
      pin,
      verify: verify.slice(0, 8),
      punchTime,
      status: status.slice(0, 8),
      workcode: workcode.slice(0, 8),
    });
  }
  return { records, rejected, samples };
}

export function createAdmsPushHandler({ sbFetch }) {
  const reply = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

  async function findDevice(env, sn) {
    const { data } = await sbFetch(env, `/attendance_devices?agent_device_id=eq.${encodeURIComponent(sn)}&select=id,status,source&limit=1`);
    return asArray(data)[0] || null;
  }

  async function registerPending(env, sn, ip) {
    const pending = await sbFetch(env, '/attendance_devices?status=eq.pending&select=id&limit=' + MAX_PENDING_DEVICES);
    // Batas antrean tidak terbaca → jangan menambah baris dari request tanpa autentikasi.
    if (!pending.ok || asArray(pending.data).length >= MAX_PENDING_DEVICES) return;
    const now = new Date().toISOString();
    await sbFetch(env, '/attendance_devices?on_conflict=agent_device_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({
        agent_device_id: sn, name: `ZKTeco ${sn}`, connection_type: 'wlan', ip: ip || '', port: 4370,
        status: 'pending', source: 'adms', last_seen_at: now, updated_at: now,
      }),
    }).catch(() => {});
  }

  async function touch(env, device, ip, extra = {}) {
    const now = new Date().toISOString();
    await sbFetch(env, `/attendance_devices?id=eq.${device.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_seen_at: now, updated_at: now, ...(ip ? { ip } : {}), ...extra }),
    }).catch(() => {});
  }

  // Hanya perangkat yang MENDAFTAR lewat ADMS lalu disetujui admin. Dulu cukup "bukan pending/
  // blocked" — ID agent (ZKT-LOCAL-01 ada di repo) dan namespace impor XLS ikut diterima, jadi
  // siapa pun bisa mengirim tap palsu tanpa autentikasi. Sumber NULL (data lama) ditolak.
  const approved = (device) => device && device.source === 'adms' && device.status !== 'pending' && device.status !== 'blocked';

  return async function handleAdmsPush(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const sn = text(url.searchParams.get('SN') || url.searchParams.get('sn'));
    const table = (url.searchParams.get('table') || '').toUpperCase();
    const method = request.method;
    const ip = text(request.headers.get('CF-Connecting-IP')).slice(0, 64);

    if (!RE_SN.test(sn)) return reply('ERROR: SN tidak valid', 400);
    // Namespace impor XLS bukan mesin: tidak didaftarkan, tidak disentuh, selalu ditolak.
    if (XLS_DEVICE_IDS.has(sn)) return reply('ERROR: device bukan perangkat ADMS', 403);

    const device = await findDevice(env, sn);
    if (!device) {
      await registerPending(env, sn, ip);
      return reply('ERROR: device belum disetujui', 403);
    }
    if (device.source && device.source !== 'adms') return reply('ERROR: device bukan perangkat ADMS', 403);
    if (!approved(device)) return reply('ERROR: device belum disetujui', 403);

    // Device polling command — tidak ada command, balas OK
    if (path.endsWith('/getrequest')) {
      await touch(env, device, ip);
      return reply('OK');
    }

    // Device kirim info (model, firmware, dll) — acknowledge saja
    if (path.endsWith('/deviceinfo') || path.endsWith('/ping')) {
      await touch(env, device, ip, { status: 'online' });
      return reply('OK');
    }

    // /iclock/cdata — GET: device check-in & minta config
    if (method === 'GET') {
      await touch(env, device, ip, { status: 'online' });
      return reply(admsConfig(sn));
    }

    if (method !== 'POST') return reply('OK');

    // Hanya ATTLOG yang dibaca. Tabel lain (OPERLOG, ATTPHOTO, USERINFO) — dan kiriman tanpa
    // table= — cukup diakui; dulu kiriman tanpa table= ikut diparse sebagai log absensi.
    if (table !== 'ATTLOG') return reply('OK');

    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_ADMS_BODY_BYTES) return reply('ERROR: body terlalu besar', 413);
    const body = await request.text().catch(() => '');
    if (body.length > MAX_ADMS_BODY_BYTES) return reply('ERROR: body terlalu besar', 413);

    const { records, rejected, samples } = parseAttlog(body);
    // Balasan = jumlah baris yang SELESAI diproses (tersimpan, duplikat, atau ditolak permanen):
    // baris yang ditolak tidak akan lolos kalau dikirim ulang, jadi jangan memancing kirim ulang.
    const processed = records.length + rejected;
    const rejectNote = rejected
      ? `${rejected} baris ATTLOG ditolak (format atau jam mesin tidak masuk akal), contoh: ${samples.join(' | ')}`.slice(0, 300)
      : null;
    if (!records.length) {
      if (rejectNote) await touch(env, device, ip, { last_error: rejectNote });
      return reply(`OK: ${processed}`);
    }

    // Mapping PIN → profil karyawan / akun aplikasi. Gagal dibaca → error
    // supaya mesin mengirim ulang batch yang sama nanti.
    const pinMap = await fetchPinMap(sbFetch, env, sn);
    if (!pinMap) return reply('ERROR: gagal memuat mapping', 500);
    const users = await upsertDeviceUsers(sbFetch, env, { deviceId: device.id, agentDeviceId: sn, pinsOnly: records.map(r => r.pin) });
    // Gagal mencatat user mesin tidak boleh menahan log — lanjutkan.
    void users;

    const logs = records.map(r => {
      const link = linkLog(pinMap, r.pin, r.punchTime);
      return {
        device_id: device.id,
        agent_device_id: sn,
        device_user_id: r.pin,
        app_user_id: link.app_user_id,
        employee_id: link.employee_id,
        punch_time: r.punchTime,
        punch: r.status,
        status: r.status,
        verify_type: r.verify,
        raw: r,
      };
    });

    const saved = await insertLogs(sbFetch, env, logs);
    // Gagal simpan → balas error supaya mesin mengirim ulang. Dulu dibalas
    // "OK: 0", sehingga mesin menganggap data sudah terkirim.
    if (!saved.ok) {
      await touch(env, device, ip, { last_error: `Server gagal menyimpan log: ${saved.error}`.slice(0, 300) });
      return reply('ERROR: gagal menyimpan', 500);
    }
    // Payroll final yang kemasukan log baru ditandai basi (lencana di kartu payroll).
    await markStaleForNewLogs(sbFetch, env, saved.dates);

    await touch(env, device, ip, { last_sync_at: new Date().toISOString(), status: 'online', last_error: rejectNote });
    return reply(`OK: ${processed}`);
  };
}
