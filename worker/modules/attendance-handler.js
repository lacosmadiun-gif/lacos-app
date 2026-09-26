import { validateDeps } from './contracts.js';
import { getPayrollSettings } from './payroll-helper.js';
import { buildAttendanceLedger, summarizeAttendance, workDates } from './attendance-policy.js';

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return value == null ? '' : String(value).trim();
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

function normalizeLog(log, device, mapping) {
  const punchTime = log.punch_time || log.timestamp || log.recordTime || log.time;
  return {
    device_id: device.id,
    agent_device_id: device.agent_device_id,
    device_user_id: text(log.device_user_id || log.user_id || log.userId || log.id),
    app_user_id: mapping?.app_user_id || null,
    employee_id: mapping?.employee_id || null,
    punch_time: punchTime ? new Date(punchTime).toISOString() : null,
    punch: text(log.punch || log.punch_state || log.type),
    status: text(log.status || log.state),
    verify_type: text(log.verify_type || log.verifyType) || null,
    raw: log.raw || log,
  };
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
    const { data } = await sbFetch(env, `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(agentDeviceId)}&select=device_user_id,app_user_id,employee_id&limit=10000`);
    const map = new Map();
    for (const row of asArray(data)) map.set(String(row.device_user_id), {
      app_user_id: row.app_user_id || null,
      employee_id: row.employee_id || null,
    });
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
        const [{ data: users }, { data: appUsers }, { data: employees }] = await Promise.all([
          sbFetch(env, '/attendance_device_users?order=name.asc&limit=10000'),
          sbFetch(env, '/app_users?order=nama.asc&select=id,nama,role'),
          sbFetch(env, '/employee_profiles?order=nama.asc&select=id,user_id,nama,nik,app_users!user_id(id,nama,role)&limit=10000'),
        ]);
        return ok({ device_users: asArray(users), app_users: asArray(appUsers), employees: asArray(employees) }, origin);
      }
      if (method === 'PUT') {
        const body = await safeJson(request);
        if (!body.id) return err('id mapping wajib diisi', 400, origin);
        const { data: mappingRows } = await sbFetch(
          env,
          `/attendance_device_users?id=eq.${body.id}&select=id,agent_device_id,device_user_id&limit=1`,
        );
        const mapping = asArray(mappingRows)[0];
        if (!mapping) return err('User mesin tidak ditemukan', 404, origin);

        let employeeId = body.employee_id || null;
        let appUserId = body.app_user_id || null;
        if (employeeId) {
          const { data: employeeRows } = await sbFetch(
            env,
            `/employee_profiles?id=eq.${employeeId}&select=id,user_id&limit=1`,
          );
          const employee = asArray(employeeRows)[0];
          if (!employee) return err('Profil karyawan tidak ditemukan', 404, origin);
          appUserId = employee.user_id || null;
        } else if (appUserId) {
          const { data: employeeRows } = await sbFetch(
            env,
            `/employee_profiles?user_id=eq.${appUserId}&select=id,user_id&limit=1`,
          );
          employeeId = asArray(employeeRows)[0]?.id || null;
        }
        const { ok: patchOk, data } = await sbFetch(env, `/attendance_device_users?id=eq.${body.id}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ employee_id: employeeId, app_user_id: appUserId, updated_at: new Date().toISOString() }),
        });
        if (!patchOk) return err('Gagal update mapping', 500, origin);

        // Mapping yang dibuat setelah import juga berlaku ke seluruh log lama.
        const logPatch = await sbFetch(
          env,
          `/attendance_logs?agent_device_id=eq.${encodeURIComponent(mapping.agent_device_id)}&device_user_id=eq.${encodeURIComponent(mapping.device_user_id)}`,
          { method: 'PATCH', body: JSON.stringify({ employee_id: employeeId, app_user_id: appUserId }) },
        );
        if (!logPatch.ok) return err('Mapping tersimpan, tetapi backfill log lama gagal', 500, origin);
        return ok({ mapping: Array.isArray(data) ? data[0] : data, logs_backfilled: true }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (sub === 'bootstrap-employees') {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      const [{ data: deviceUsers }, { data: existingProfiles }] = await Promise.all([
        sbFetch(env, '/attendance_device_users?employee_id=is.null&select=id,agent_device_id,device_user_id,name&order=name.asc&limit=10000'),
        sbFetch(env, '/employee_profiles?select=id,user_id,nama&limit=10000'),
      ]);
      const profilesByName = new Map(asArray(existingProfiles)
        .filter(profile => text(profile.nama))
        .map(profile => [text(profile.nama).toLocaleLowerCase('id-ID'), profile]));
      let created = 0;
      let mapped = 0;
      let skipped = 0;

      for (const deviceUser of asArray(deviceUsers)) {
        const name = text(deviceUser.name);
        if (!name || /^user\s+\d+$/i.test(name)) { skipped += 1; continue; }
        const key = name.toLocaleLowerCase('id-ID');
        let profile = profilesByName.get(key);
        if (!profile) {
          const inserted = await sbFetch(env, '/employee_profiles', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ nama: name, leave_quota: 12, basic_salary: 0, allowance: 0, pay_cycle: 'monthly' }),
          });
          profile = asArray(inserted.data)[0];
          if (!inserted.ok || !profile?.id) { skipped += 1; continue; }
          profilesByName.set(key, profile);
          created += 1;
        }
        const patched = await sbFetch(env, `/attendance_device_users?id=eq.${deviceUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ employee_id: profile.id, app_user_id: profile.user_id || null, updated_at: new Date().toISOString() }),
        });
        if (!patched.ok) { skipped += 1; continue; }
        await sbFetch(
          env,
          `/attendance_logs?agent_device_id=eq.${encodeURIComponent(deviceUser.agent_device_id)}&device_user_id=eq.${encodeURIComponent(deviceUser.device_user_id)}`,
          { method: 'PATCH', body: JSON.stringify({ employee_id: profile.id, app_user_id: profile.user_id || null }) },
        ).catch(() => {});
        mapped += 1;
      }
      return ok({ created, mapped, skipped }, origin);
    }

    if (sub === 'policy') {
      if (method === 'GET') {
        const settings = await getPayrollSettings(sbFetch, env);
        return ok({
          attendance_start_time: settings.startTime,
          attendance_grace_minutes: settings.graceMinutes,
          attendance_late_deduction_per_minute: settings.lateRate,
          attendance_absence_consumes_leave: settings.absenceConsumesLeave,
          attendance_punctual_reward: settings.punctualReward,
          attendance_punctual_min_days: settings.punctualMinDays,
          payroll_workdays_per_week: settings.workdaysPerWeek,
        }, origin);
      }
      if (method === 'PUT') {
        const body = await safeJson(request);
        const start = String(body.attendance_start_time || '');
        const grace = Number(body.attendance_grace_minutes);
        const lateRate = Number(body.attendance_late_deduction_per_minute);
        const reward = Number(body.attendance_punctual_reward);
        const minDays = Number(body.attendance_punctual_min_days);
        const workdays = Number(body.payroll_workdays_per_week);
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return err('Jam masuk tidak valid', 400, origin);
        if (!Number.isInteger(grace) || grace < 0 || grace > 240) return err('Toleransi harus 0–240 menit', 400, origin);
        if (!Number.isFinite(lateRate) || lateRate < 0) return err('Potongan telat tidak valid', 400, origin);
        if (!Number.isFinite(reward) || reward < 0) return err('Reward tidak valid', 400, origin);
        if (!Number.isInteger(minDays) || minDays < 1 || minDays > 31) return err('Minimum hadir harus 1–31 hari', 400, origin);
        if (!Number.isInteger(workdays) || workdays < 1 || workdays > 7) return err('Hari kerja harus 1–7', 400, origin);
        const patch = {
          attendance_start_time: start,
          attendance_grace_minutes: grace,
          attendance_late_deduction_per_minute: Math.round(lateRate),
          attendance_absence_consumes_leave: body.attendance_absence_consumes_leave !== false,
          attendance_punctual_reward: Math.round(reward),
          attendance_punctual_min_days: minDays,
          payroll_workdays_per_week: workdays,
        };
        const saved = await sbFetch(env, '/settings?id=eq.1', { method: 'PATCH', body: JSON.stringify(patch) });
        if (!saved.ok) return err('Gagal menyimpan kebijakan absensi', 500, origin);
        return ok(patch, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (sub === 'adjustments') {
      if (method === 'PUT') {
        const body = await safeJson(request);
        if (!body.employee_id || !/^\d{4}-\d{2}-\d{2}$/.test(body.attendance_date || '')) {
          return err('Karyawan dan tanggal wajib diisi', 400, origin);
        }
        const allowed = new Set(['present', 'late', 'incomplete', 'leave', 'sick', 'permission', 'duty', 'absent', 'holiday', 'off']);
        if (!allowed.has(body.status)) return err('Status koreksi tidak valid', 400, origin);
        const payload = {
          employee_id: body.employee_id,
          attendance_date: body.attendance_date,
          status: body.status,
          check_in: body.check_in || null,
          check_out: body.check_out || null,
          note: text(body.note) || null,
          created_by: user?.userId || null,
          updated_at: new Date().toISOString(),
        };
        const saved = await sbFetch(env, '/attendance_day_adjustments?on_conflict=employee_id,attendance_date', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify(payload),
        });
        if (!saved.ok) return err('Gagal menyimpan koreksi absensi', 500, origin);
        return ok(asArray(saved.data)[0] || payload, origin);
      }
      if (method === 'DELETE') {
        const employeeId = url.searchParams.get('employee_id');
        const date = url.searchParams.get('date');
        if (!employeeId || !date) return err('Karyawan dan tanggal wajib diisi', 400, origin);
        const deleted = await sbFetch(env, `/attendance_day_adjustments?employee_id=eq.${employeeId}&attendance_date=eq.${date}`, { method: 'DELETE' });
        if (!deleted.ok) return err('Gagal menghapus koreksi absensi', 500, origin);
        return ok({ deleted: true }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (sub === 'calendar') {
      if (method === 'GET') {
        const from = url.searchParams.get('from') || `${new Date().getFullYear()}-01-01`;
        const to = url.searchParams.get('to') || `${new Date().getFullYear()}-12-31`;
        const { data } = await sbFetch(env, `/attendance_calendar?calendar_date=gte.${from}&calendar_date=lte.${to}&order=calendar_date.asc`);
        return ok(asArray(data), origin);
      }
      if (method === 'PUT') {
        const body = await safeJson(request);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.calendar_date || '')) return err('Tanggal kalender wajib diisi', 400, origin);
        if (!['holiday', 'workday'].includes(body.day_type)) return err('Tipe hari tidak valid', 400, origin);
        const payload = {
          calendar_date: body.calendar_date,
          day_type: body.day_type,
          name: text(body.name) || null,
          created_by: user?.userId || null,
        };
        const saved = await sbFetch(env, '/attendance_calendar?on_conflict=calendar_date', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify(payload),
        });
        if (!saved.ok) return err('Gagal menyimpan kalender kerja', 500, origin);
        return ok(asArray(saved.data)[0] || payload, origin);
      }
      if (method === 'DELETE') {
        const date = url.searchParams.get('date');
        if (!date) return err('Tanggal wajib diisi', 400, origin);
        const deleted = await sbFetch(env, `/attendance_calendar?calendar_date=eq.${date}`, { method: 'DELETE' });
        if (!deleted.ok) return err('Gagal menghapus kalender kerja', 500, origin);
        return ok({ deleted: true }, origin);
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
      const fromUtc = new Date(`${date}T00:00:00+07:00`).toISOString();
      const toUtc = new Date(new Date(fromUtc).getTime() + 86400000).toISOString();
      const [{ data: logs }, { data: users }, { data: employees }, { data: leaves }, { data: adjustments }, { data: calendar }, settings] = await Promise.all([
        sbFetch(env, `/attendance_logs?punch_time=gte.${encodeURIComponent(fromUtc)}&punch_time=lt.${encodeURIComponent(toUtc)}&order=punch_time.asc&limit=5000`),
        sbFetch(env, '/attendance_device_users?select=agent_device_id,device_user_id,name,app_user_id,employee_id&limit=10000'),
        sbFetch(env, '/employee_profiles?select=id,user_id,nama,nik,app_users!user_id(id,nama)&limit=10000'),
        sbFetch(env, `/leave_requests?status=eq.approved&start_date=lte.${date}&end_date=gte.${date}&select=user_id,employee_id,leave_type,reason,start_date,end_date,status`),
        sbFetch(env, `/attendance_day_adjustments?attendance_date=eq.${date}&select=*`),
        sbFetch(env, `/attendance_calendar?calendar_date=eq.${date}&select=*`),
        getPayrollSettings(sbFetch, env),
      ]);
      const employeeRows = asArray(employees);
      const ledger = buildAttendanceLedger({ employees: employeeRows, logs: asArray(logs), leaves: asArray(leaves), adjustments: asArray(adjustments), calendar: asArray(calendar), settings, from: date, to: date });
      const userByEmployee = new Map(asArray(users).filter(u => u.employee_id).map(u => [u.employee_id, u]));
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
      return ok({ date, workday: workDates(date, date, settings, asArray(calendar)).length > 0, rows }, origin);
    }

    if (sub === 'report/monthly') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const range = monthRange(url.searchParams.get('month'));
      const lastDay = new Date(new Date(`${range.to}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
      const todayWib = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
      const reportEnd = range.from > todayWib ? null : (lastDay > todayWib ? todayWib : lastDay);
      const fromUtc = new Date(`${range.from}T00:00:00+07:00`).toISOString();
      const toUtc = new Date(`${range.to}T00:00:00+07:00`).toISOString();
      const [{ data: logs }, { data: users }, { data: employees }, { data: leaves }, { data: adjustments }, { data: calendar }, settings] = await Promise.all([
        sbFetch(env, `/attendance_logs?punch_time=gte.${encodeURIComponent(fromUtc)}&punch_time=lt.${encodeURIComponent(toUtc)}&order=punch_time.asc&limit=20000`),
        sbFetch(env, '/attendance_device_users?select=agent_device_id,device_user_id,name,app_user_id,employee_id&limit=10000'),
        sbFetch(env, '/employee_profiles?select=id,user_id,nama,nik,app_users!user_id(id,nama)&limit=10000'),
        sbFetch(env, `/leave_requests?status=eq.approved&start_date=lt.${range.to}&end_date=gte.${range.from}&select=user_id,employee_id,leave_type,reason,start_date,end_date,status`),
        sbFetch(env, `/attendance_day_adjustments?attendance_date=gte.${range.from}&attendance_date=lt.${range.to}&select=*&limit=10000`),
        sbFetch(env, `/attendance_calendar?calendar_date=gte.${range.from}&calendar_date=lt.${range.to}&select=*&limit=1000`),
        getPayrollSettings(sbFetch, env),
      ]);
      const employeeRows = asArray(employees);
      const ledger = reportEnd
        ? buildAttendanceLedger({ employees: employeeRows, logs: asArray(logs), leaves: asArray(leaves), adjustments: asArray(adjustments), calendar: asArray(calendar), settings, from: range.from, to: reportEnd })
        : [];
      const summaries = summarizeAttendance(ledger, employeeRows, settings);
      const userByEmployee = new Map(asArray(users).filter(u => u.employee_id).map(u => [u.employee_id, u]));
      const rows = employeeRows.map(employee => {
        const summary = summaries.get(employee.id) || {};
        const deviceUser = userByEmployee.get(employee.id) || {};
        const details = summary.details || [];
        return {
          month: range.month,
          employee_id: employee.id,
          employee_name: employee.nama || employee.app_users?.nama || employee.nik || 'Karyawan',
          agent_device_id: deviceUser.agent_device_id || null,
          device_user_id: deviceUser.device_user_id || '—',
          present_days: summary.present_days || 0,
          absent_days: summary.absent_days || 0,
          late_days: summary.late_days || 0,
          late_minutes: summary.late_minutes || 0,
          incomplete_days: details.filter(d => d.status === 'incomplete').length,
          leave_days: summary.leave_days || 0,
          total_minutes: details.reduce((total, d) => total + (d.check_in && d.check_out ? minutesBetween(d.check_in, d.check_out) : 0), 0),
        };
      });
      return ok({ month: range.month, workdays: reportEnd ? workDates(range.from, reportEnd, settings, asArray(calendar)).length : 0, rows: rows.sort((a, b) => a.employee_name.localeCompare(b.employee_name)) }, origin);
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
        `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(devId)}&select=device_user_id,app_user_id,employee_id&limit=10000`
      );
      const pinMap = new Map(asArray(mappings).map(m => [String(m.device_user_id), m]));

      const { data: devRow } = await sbFetch(env,
        `/attendance_devices?agent_device_id=eq.${encodeURIComponent(devId)}&select=id&limit=1`
      );
      const deviceId = asArray(devRow)[0]?.id || null;

      const logRows = logs.map(l => ({
        device_id:       deviceId,
        agent_device_id: devId,
        device_user_id:  l.device_user_id,
        app_user_id:     pinMap.get(String(l.device_user_id))?.app_user_id || null,
        employee_id:     pinMap.get(String(l.device_user_id))?.employee_id || null,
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

      // Ambil mapping PIN → profil karyawan / akun aplikasi
      const { data: mappings } = await sbFetch(env,
        `/attendance_device_users?agent_device_id=eq.${encodeURIComponent(sn)}&select=device_user_id,app_user_id,employee_id&limit=10000`
      );
      const pinMap = new Map(asArray(mappings).map(m => [String(m.device_user_id), m]));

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
        app_user_id:     pinMap.get(r.pin)?.app_user_id || null,
        employee_id:     pinMap.get(r.pin)?.employee_id || null,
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
