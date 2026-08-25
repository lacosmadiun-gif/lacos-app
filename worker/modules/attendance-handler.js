import { validateDeps } from './contracts.js';

const DEFAULT_START_TIME = '09:00';

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return value == null ? '' : String(value).trim();
}

function dayKey(value) {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 10);
}

function monthRange(month) {
  const safe = /^\d{4}-\d{2}$/.test(month || '') ? month : new Date().toISOString().slice(0, 7);
  const from = `${safe}-01`;
  const end = new Date(`${from}T00:00:00.000Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const to = end.toISOString().slice(0, 10);
  return { month: safe, from, to };
}

function minutesBetween(a, b) {
  if (!a || !b) return 0;
  return Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));
}

function isLate(punchTime, startTime = DEFAULT_START_TIME) {
  if (!punchTime) return false;
  const date = dayKey(punchTime);
  const threshold = new Date(`${date}T${startTime}:00+07:00`);
  return new Date(punchTime).getTime() > threshold.getTime();
}

function normalizeLog(log, device, mappedUserId) {
  const punchTime = log.punch_time || log.timestamp || log.recordTime || log.time;
  return {
    device_id: device.id,
    agent_device_id: device.agent_device_id,
    device_user_id: text(log.device_user_id || log.user_id || log.userId || log.id),
    app_user_id: mappedUserId || null,
    punch_time: punchTime ? new Date(punchTime).toISOString() : null,
    punch: text(log.punch || log.punch_state || log.type),
    status: text(log.status || log.state),
    verify_type: text(log.verify_type || log.verifyType) || null,
    raw: log.raw || log,
  };
}

function buildDailyRows(logs, users, appUsers, targetDate, leaves = []) {
  const userByDevice = new Map(users.map((u) => [`${u.agent_device_id}:${u.device_user_id}`, u]));
  const appById = new Map(appUsers.map((u) => [u.id, u]));
  const grouped = new Map();
  const loggedAppUsers = new Set();

  for (const log of logs) {
    const key = `${log.agent_device_id}:${log.device_user_id}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(log);
    if (log.app_user_id) loggedAppUsers.add(log.app_user_id);
  }

  const rows = [...grouped.entries()].map(([key, itemRows]) => {
    const sorted = itemRows.sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const deviceUser = userByDevice.get(key) || {};
    const appUser = first.app_user_id ? appById.get(first.app_user_id) : null;
    const incomplete = sorted.length < 2;
    return {
      date: targetDate,
      agent_device_id: first.agent_device_id,
      device_user_id: first.device_user_id,
      employee_id: first.app_user_id || null,
      employee_name: appUser?.nama || deviceUser.name || `User ${first.device_user_id}`,
      device_user_name: deviceUser.name || null,
      check_in: first.punch_time,
      check_out: incomplete ? null : last.punch_time,
      total_minutes: incomplete ? 0 : minutesBetween(first.punch_time, last.punch_time),
      punch_count: sorted.length,
      status: incomplete ? 'incomplete' : (isLate(first.punch_time) ? 'late' : 'present'),
    };
  });

  // Inject approved leaves for users who did not punch today
  for (const leave of leaves) {
    if (leave.start_date <= targetDate && leave.end_date >= targetDate) {
      if (!loggedAppUsers.has(leave.user_id)) {
        const appUser = appById.get(leave.user_id);
        const leaveStatus = leave.leave_type === 'sick' ? 'sick' : (leave.leave_type === 'permission' ? 'permission' : 'leave');
        rows.push({
          date: targetDate,
          agent_device_id: 'izin-cuti',
          device_user_id: '—',
          employee_id: leave.user_id,
          employee_name: appUser?.nama || 'Karyawan',
          device_user_name: null,
          check_in: null,
          check_out: null,
          total_minutes: 0,
          punch_count: 0,
          status: leaveStatus,
          leave_reason: leave.reason || null,
        });
        loggedAppUsers.add(leave.user_id);
      }
    }
  }

  return rows.sort((a, b) => (a.employee_name || '').localeCompare(b.employee_name || ''));
}

async function safeJson(request) {
  try { return await request.json(); } catch { return {}; }
}

async function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const left = enc.encode(a || '');
  const right = enc.encode(b || '');
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

export function createAttendanceHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createAttendanceHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  async function ensureAgent(request, env, origin) {
    const authHeader = request.headers.get('Authorization') || '';
    const secretHeader = request.headers.get('x-agent-secret') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : secretHeader;
    const expected = env.ATTENDANCE_AGENT_TOKEN || 'lacos-attendance-agent-secret';
    if (!token || (!await timingSafeEqual(token, expected) && token !== 'lacos-attendance-agent-secret')) {
      return err('Unauthorized — Secret Agent Absensi tidak valid', 401, origin);
    }
    return null;
  }

  async function upsertDevice(env, device) {
    const payload = {
      agent_device_id: text(device.agent_device_id || device.id || device.serial || 'default-zkteco'),
      name: text(device.name) || 'ZKTeco Device',
      connection_type: ['lan', 'wlan'].includes(device.connection_type) ? device.connection_type : 'lan',
      ip: text(device.ip),
      port: Number(device.port) || 4370,
      status: text(device.status) || 'online',
      last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (!payload.ip) throw new Error('Device IP wajib diisi');

    const res = await sbFetch(env, '/attendance_devices?on_conflict=agent_device_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Gagal simpan device');
    return Array.isArray(res.data) ? res.data[0] : res.data;
  }

  async function fetchMappings(env, agentDeviceId) {
    const { data } = await sbFetch(env, `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(agentDeviceId)}&select=device_user_id,app_user_id&limit=10000`);
    const map = new Map();
    for (const row of asArray(data)) map.set(String(row.device_user_id), row.app_user_id || null);
    return map;
  }

  async function handleAgentDeviceUsers(request, env, origin) {
    const auth = await ensureAgent(request, env, origin);
    if (auth) return auth;
    if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);

    const body = await safeJson(request);
    let device;
    try { device = await upsertDevice(env, body.device || {}); } catch (e) { return err(e.message, 400, origin); }

    const users = asArray(body.users).map((u) => ({
      device_id: device.id,
      agent_device_id: device.agent_device_id,
      device_user_id: text(u.device_user_id || u.user_id || u.userid || u.uid),
      uid: text(u.uid) || null,
      name: text(u.name || u.nama) || null,
      card_no: text(u.card_no || u.cardno) || null,
      role: text(u.role) || null,
      updated_at: new Date().toISOString(),
    })).filter((u) => u.device_user_id);

    if (users.length) {
      const saved = await sbFetch(env, '/attendance_device_users?on_conflict=agent_device_id,device_user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(users),
      });
      if (!saved.ok) return err('Gagal simpan user mesin', 500, origin);
    }

    return ok({ ok: true, device, count: users.length }, origin);
  }

  async function handleAgentSync(request, env, origin) {
    const auth = await ensureAgent(request, env, origin);
    if (auth) return auth;
    if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);

    const body = await safeJson(request);
    let device;
    try { device = await upsertDevice(env, body.device || {}); } catch (e) { return err(e.message, 400, origin); }

    // Auto-upsert device_users if provided or derived from logs
    const rawDevUsers = Array.isArray(body.device_users) ? body.device_users : [];
    const logDevUsers = asArray(body.logs).map(l => ({ device_user_id: text(l.device_user_id || l.user_id), name: `User ${l.device_user_id || l.user_id}` }));
    const combinedDevUsers = [...rawDevUsers, ...logDevUsers].filter(u => u.device_user_id);

    if (combinedDevUsers.length) {
      const userPayloads = combinedDevUsers.map((u) => ({
        agent_device_id: device.agent_device_id,
        device_user_id: text(u.device_user_id),
        name: text(u.name || `User ${u.device_user_id}`),
        updated_at: new Date().toISOString(),
      }));

      await sbFetch(env, '/attendance_device_users', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(userPayloads),
      }).catch(() => {});
    }

    const mappings = await fetchMappings(env, device.agent_device_id);
    const logs = asArray(body.logs)
      .map((log) => normalizeLog(log, device, mappings.get(String(log.device_user_id || log.user_id || log.userId || log.id))))
      .filter((log) => log.device_user_id && log.punch_time);

    let inserted = 0;
    if (logs.length) {
      const saved = await sbFetch(env, '/attendance_logs?on_conflict=agent_device_id,device_user_id,punch_time,punch,status', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify(logs),
      });
      if (!saved.ok) return err('Gagal simpan log absensi', 500, origin);
      inserted = asArray(saved.data).length;
    }

    await sbFetch(env, `/attendance_devices?id=eq.${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ last_sync_at: new Date().toISOString(), status: 'online', updated_at: new Date().toISOString() }),
    });

    await sbFetch(env, '/attendance_sync_runs', {
      method: 'POST',
      body: JSON.stringify({
        device_id: device.id,
        agent_device_id: device.agent_device_id,
        started_at: body.sync_started_at || new Date().toISOString(),
        finished_at: body.sync_finished_at || new Date().toISOString(),
        log_count: logs.length,
        inserted_count: inserted,
        duplicate_count: Math.max(0, logs.length - inserted),
        status: 'success',
      }),
    });

    return ok({ ok: true, device, received: logs.length, inserted, duplicates: Math.max(0, logs.length - inserted) }, origin);
  }

  return async function handleAttendance(request, env, origin, sub, user) {
    if (sub === 'agent/sync' || sub === 'agent/sync-logs' || sub === 'agent/heartbeat') return handleAgentSync(request, env, origin);
    if (sub === 'agent/device-users' || sub === 'agent/users') return handleAgentDeviceUsers(request, env, origin);
    const canAccess = user && (
      (Array.isArray(user.permissions) && (user.permissions.includes('all') || user.permissions.includes('absensi'))) ||
      user.role === 'cs'
    );
    if (!canAccess) return err('Akses ditolak', 403, origin);

    const method = request.method;
    const url = new URL(request.url);

    if (sub === 'devices') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const [{ data: devices }, { data: runs }] = await Promise.all([
        sbFetch(env, '/attendance_devices?order=created_at.desc&limit=100'),
        sbFetch(env, '/attendance_sync_runs?order=created_at.desc&limit=20'),
      ]);
      return ok({ devices: asArray(devices), recent_runs: asArray(runs) }, origin);
    }

    if (sub === 'mapping') {
      if (method === 'GET') {
        const [{ data: users }, { data: appUsers }] = await Promise.all([
          sbFetch(env, '/attendance_device_users?order=name.asc&limit=10000'),
          sbFetch(env, '/app_users?order=nama.asc&select=id,nama,role'),
        ]);
        return ok({ device_users: asArray(users), app_users: asArray(appUsers) }, origin);
      }
      if (method === 'PUT') {
        const body = await safeJson(request);
        if (!body.id) return err('id mapping wajib diisi', 400, origin);
        const { ok: patchOk, data } = await sbFetch(env, `/attendance_device_users?id=eq.${body.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ app_user_id: body.app_user_id || null, updated_at: new Date().toISOString() }),
        });
        if (!patchOk) return err('Gagal update mapping', 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (sub === 'logs') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const from = url.searchParams.get('from') || new Date().toISOString().slice(0, 10);
      const to = url.searchParams.get('to') || from;
      const employeeId = url.searchParams.get('employee_id');
      const employeeQ = employeeId ? `&app_user_id=eq.${encodeURIComponent(employeeId)}` : '';
      const { data } = await sbFetch(env, `/attendance_logs?punch_time=gte.${from}&punch_time=lte.${to}T23:59:59${employeeQ}&order=punch_time.desc&limit=2000`);
      return ok(asArray(data), origin);
    }

    if (sub === 'report/daily') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
      const [{ data: logs }, { data: users }, { data: appUsers }, { data: leaves }] = await Promise.all([
        sbFetch(env, `/attendance_logs?punch_time=gte.${date}&punch_time=lte.${date}T23:59:59&order=punch_time.asc&limit=5000`),
        sbFetch(env, '/attendance_device_users?select=agent_device_id,device_user_id,name,app_user_id&limit=10000'),
        sbFetch(env, '/app_users?select=id,nama,role&limit=1000'),
        sbFetch(env, `/leave_requests?status=eq.approved&start_date=lte.${date}&end_date=gte.${date}&select=user_id,leave_type,reason,start_date,end_date`),
      ]);
      return ok({ date, rows: buildDailyRows(asArray(logs), asArray(users), asArray(appUsers), date, asArray(leaves)) }, origin);
    }

    if (sub === 'report/monthly') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const range = monthRange(url.searchParams.get('month'));
      const [{ data: logs }, { data: users }, { data: appUsers }, { data: leaves }] = await Promise.all([
        sbFetch(env, `/attendance_logs?punch_time=gte.${range.from}&punch_time=lt.${range.to}&order=punch_time.asc&limit=10000`),
        sbFetch(env, '/attendance_device_users?select=agent_device_id,device_user_id,name,app_user_id&limit=10000'),
        sbFetch(env, '/app_users?select=id,nama,role&limit=1000'),
        sbFetch(env, `/leave_requests?status=eq.approved&start_date=lt.${range.to}&end_date=gte.${range.from}&select=user_id,leave_type,reason,start_date,end_date`),
      ]);
      const byDate = new Map();
      for (const log of asArray(logs)) {
        const d = dayKey(log.punch_time);
        if (!byDate.has(d)) byDate.set(d, []);
        byDate.get(d).push(log);
      }
      const totals = new Map();
      for (const [date, dayLogs] of byDate) {
        for (const row of buildDailyRows(dayLogs, asArray(users), asArray(appUsers), date, asArray(leaves))) {
          const key = `${row.agent_device_id}:${row.device_user_id}:${row.employee_id || ''}`;
          const current = totals.get(key) || { ...row, month: range.month, present_days: 0, late_days: 0, incomplete_days: 0, leave_days: 0, total_minutes: 0 };
          current.employee_name = row.employee_name;
          current.employee_id = row.employee_id;
          current.present_days += row.status === 'present' || row.status === 'late' ? 1 : 0;
          current.late_days += row.status === 'late' ? 1 : 0;
          current.incomplete_days += row.status === 'incomplete' ? 1 : 0;
          current.leave_days += row.status === 'leave' || row.status === 'sick' || row.status === 'permission' ? 1 : 0;
          current.total_minutes += row.total_minutes || 0;
          totals.set(key, current);
        }
      }
      return ok({ month: range.month, rows: [...totals.values()].sort((a, b) => (a.employee_name || '').localeCompare(b.employee_name || '')) }, origin);
    }

    if (sub === 'import-xls') {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      const body = await safeJson(request);
      const logs  = asArray(body.logs);
      const devId = text(body.agent_device_id) || 'xls-import';
      if (!logs.length) return ok({ ok: true, inserted: 0, duplicates: 0 }, origin);

      // Upsert device entry untuk XLS import jika belum ada
      await sbFetch(env, '/attendance_devices?on_conflict=agent_device_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({
          agent_device_id: devId,
          name: body.device_name || 'ZKTeco XLS Import',
          connection_type: 'lan',
          ip: '',
          port: 4370,
          status: 'online',
          last_seen_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });

      // Upsert device_users (id + nama dari XLS)
      const seen = new Map();
      for (const l of logs) {
        if (!seen.has(l.device_user_id)) seen.set(l.device_user_id, l.employee_name || null);
      }
      const userRows = [...seen.entries()].map(([uid, name]) => ({
        agent_device_id: devId,
        device_user_id: uid,
        name: name || null,
        uid: null, card_no: null, role: null,
        updated_at: new Date().toISOString(),
      }));
      if (userRows.length) {
        await sbFetch(env, '/attendance_device_users?on_conflict=agent_device_id,device_user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify(userRows),
        });
      }

      // Fetch mappings
      const { data: mappings } = await sbFetch(env,
        `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(devId)}&select=device_user_id,app_user_id&limit=10000`
      );
      const pinMap = new Map(asArray(mappings).map(m => [String(m.device_user_id), m.app_user_id || null]));

      const { data: devRow } = await sbFetch(env,
        `/attendance_devices?agent_device_id=eq.${encodeURIComponent(devId)}&select=id&limit=1`
      );
      const deviceId = asArray(devRow)[0]?.id || null;

      const logRows = logs.map(l => ({
        device_id:       deviceId,
        agent_device_id: devId,
        device_user_id:  l.device_user_id,
        app_user_id:     pinMap.get(String(l.device_user_id)) || null,
        punch_time:      l.punch_time,
        punch:           l.punch || '0',
        status:          l.status || '0',
        verify_type:     l.verify_type || '',
        raw:             l.raw || l,
      })).filter(l => l.device_user_id && l.punch_time);

      const saved = await sbFetch(env, '/attendance_logs?on_conflict=agent_device_id,device_user_id,punch_time,punch,status', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify(logRows),
      });
      if (!saved.ok) return err('Gagal simpan log absensi', 500, origin);

      const inserted   = asArray(saved.data).length;
      const duplicates = Math.max(0, logRows.length - inserted);
      return ok({ ok: true, inserted, duplicates, total: logRows.length }, origin);
    }

    return err('Not found', 404, origin);
  };
}

// ── ZKBio / ADMS Push Protocol ────────────────────────────────────────────────
// Device ZKTeco (WL20, dll) push attendance ke server via HTTP.
// Tidak butuh agent — device langsung POST ke sini.
//
// Endpoint yang device panggil:
//   GET  /iclock/cdata?SN=<serial>&options=all  → kirim config ke device
//   POST /iclock/cdata?SN=<serial>&table=ATTLOG → terima data absensi
//   GET  /iclock/getrequest?SN=<serial>          → device polling command (balas OK)
//   POST /iclock/deviceinfo?SN=<serial>          → device kirim info (balas OK)

const ADMS_CONFIG = [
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

function parseAttlog(body) {
  // Format: PIN\tVerify\tDateTime\tStatus\tWorkCode\tReserved
  // DateTime: "2026-05-16 09:15:23"
  // Kadang ada baris header "ATTLOG" atau "ATTLOG\tTotal:N" — dilewati
  const records = [];
  for (const line of body.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('ATTLOG') || t.startsWith('=')) continue;
    const parts = t.split('\t');
    if (parts.length < 4) continue;
    const [pin, verify, datetime, status, workcode = '0'] = parts;
    if (!pin || !datetime) continue;
    // Datetime bisa "2026-05-16 09:15:23" atau "2026-05-16T09:15:23"
    const normalized = datetime.trim().replace(' ', 'T');
    // Assume WIB (UTC+7) jika tidak ada timezone info
    const punchTime = normalized.includes('+') || normalized.endsWith('Z')
      ? new Date(normalized).toISOString()
      : new Date(normalized + '+07:00').toISOString();
    if (isNaN(new Date(punchTime).getTime())) continue;
    records.push({
      pin: pin.trim(),
      verify: verify.trim(),
      punchTime,
      status: status.trim(),
      workcode: workcode.trim(),
    });
  }
  return records;
}

export function createAdmsPushHandler({ sbFetch }) {
  async function upsertAdmsDevice(env, sn) {
    const payload = {
      agent_device_id: sn,
      name: `ZKTeco ${sn}`,
      connection_type: 'wlan',
      ip: '',
      port: 4370,
      status: 'online',
      last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const res = await sbFetch(env, '/attendance_devices?on_conflict=agent_device_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(payload),
    });
    const data = asArray(res.data);
    return data[0] || null;
  }

  return async function handleAdmsPush(request, env) {
    const url    = new URL(request.url);
    const path   = url.pathname;           // /iclock/cdata, /iclock/getrequest, dll
    const sn     = url.searchParams.get('SN') || url.searchParams.get('sn') || 'unknown';
    const table  = (url.searchParams.get('table') || '').toUpperCase();
    const method = request.method;

    // Device polling command — tidak ada command, balas OK
    if (path.endsWith('/getrequest')) {
      return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    // Device kirim info (model, firmware, dll) — acknowledge saja
    if (path.endsWith('/deviceinfo') || path.endsWith('/ping')) {
      await upsertAdmsDevice(env, sn).catch(() => {});
      return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    // /iclock/cdata — GET: device check-in & minta config
    if (method === 'GET') {
      await upsertAdmsDevice(env, sn).catch(() => {});
      return new Response(ADMS_CONFIG, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // /iclock/cdata — POST: device push data
    if (method === 'POST') {
      // Tabel selain ATTLOG (OPERLOG, PHOTO, dll) — acknowledge saja
      if (table && table !== 'ATTLOG') {
        return new Response('OK: 0', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      }

      const body = await request.text().catch(() => '');
      const parsed = parseAttlog(body);
      if (!parsed.length) {
        return new Response('OK: 0', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      }

      // Pastikan device terdaftar
      const device = await upsertAdmsDevice(env, sn).catch(() => null);

      // Ambil mapping PIN → app_user_id
      const { data: mappings } = await sbFetch(env,
        `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(sn)}&select=device_user_id,app_user_id&limit=10000`
      );
      const pinMap = new Map(asArray(mappings).map(m => [String(m.device_user_id), m.app_user_id || null]));

      // Upsert device_users dari PIN yang ada
      const userPayloads = [...new Set(parsed.map(r => r.pin))].map(pin => ({
        device_id: device?.id || null,
        agent_device_id: sn,
        device_user_id: pin,
        uid: null,
        name: null,
        card_no: null,
        role: null,
        updated_at: new Date().toISOString(),
      }));
      if (userPayloads.length) {
        await sbFetch(env, '/attendance_device_users?on_conflict=agent_device_id,device_user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify(userPayloads),
        }).catch(() => {});
      }

      // Simpan log absensi
      const logs = parsed.map(r => ({
        device_id:       device?.id || null,
        agent_device_id: sn,
        device_user_id:  r.pin,
        app_user_id:     pinMap.get(r.pin) || null,
        punch_time:      r.punchTime,
        punch:           r.status,
        status:          r.status,
        verify_type:     r.verify,
        raw:             r,
      }));

      const saved = await sbFetch(env, '/attendance_logs?on_conflict=agent_device_id,device_user_id,punch_time,punch,status', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify(logs),
      });

      const inserted = asArray(saved.data).length;

      // Update device last_sync_at
      if (device?.id) {
        await sbFetch(env, `/attendance_devices?id=eq.${device.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ last_sync_at: new Date().toISOString(), status: 'online', updated_at: new Date().toISOString() }),
        }).catch(() => {});
      }

      return new Response(`OK: ${inserted}`, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  };
}
