import { validateDeps } from './contracts.js';

export function createTaskHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createTaskHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  // ── ENRICH: tambah info entity + user ke task list ─────────
  async function enrichTasks(env, tasks) {
    if (!tasks.length) return tasks;

    // Kumpulkan order IDs dan user IDs unik
    const orderIds = [...new Set(tasks.filter(t => t.entity_type === 'order').map(t => t.entity_id))];
    const userIds  = [...new Set([
      ...tasks.map(t => t.assigned_user_id),
      ...tasks.map(t => t.created_by),
    ].filter(Boolean))];

    const orderMap = {};
    const userMap  = {};

    if (orderIds.length) {
      const { data: orders } = await sbFetch(
        env,
        `/orders?id=in.(${orderIds.join(',')})&select=id,nomor_order,customer_nama,status`,
      );
      (Array.isArray(orders) ? orders : []).forEach(o => { orderMap[o.id] = o; });
    }

    if (userIds.length) {
      const { data: users } = await sbFetch(
        env,
        `/app_users?id=in.(${userIds.join(',')})&select=id,nama,role`,
      );
      (Array.isArray(users) ? users : []).forEach(u => { userMap[u.id] = u; });
    }

    return tasks.map(t => ({
      ...t,
      entity_data: t.entity_type === 'order' ? (orderMap[t.entity_id] || null) : null,
      assigned_user: t.assigned_user_id ? (userMap[t.assigned_user_id] || null) : null,
      created_by_user: t.created_by ? (userMap[t.created_by] || null) : null,
    }));
  }

  // ── HELPERS ────────────────────────────────────────────────
  function todayRange() {
    const now   = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const end   = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
    return { start, end };
  }

  function nowIso() {
    return new Date().toISOString();
  }

  // ── MAIN HANDLER ───────────────────────────────────────────
  return async function handleTasks(request, env, origin, id, sub, user) {
    const method = request.method;

    // ── LIST + CREATE (/tasks) ─────────────────────────────
    if (!id) {
      // GET /tasks
      if (method === 'GET') {
        const url    = new URL(request.url);
        const status = url.searchParams.get('status');
        const role   = url.searchParams.get('role');
        const userId = url.searchParams.get('assigned_user_id');
        const due    = url.searchParams.get('due');
        const entityType = url.searchParams.get('entity_type');
        const entityId   = url.searchParams.get('entity_id');

        let q = '/staff_tasks?order=due_at.asc.nullslast,created_at.desc';

        if (status)     q += `&status=eq.${status}`;
        if (role)       q += `&assigned_role=eq.${encodeURIComponent(role)}`;
        if (userId)     q += `&assigned_user_id=eq.${userId}`;
        if (entityType) q += `&entity_type=eq.${entityType}`;
        if (entityId)   q += `&entity_id=eq.${entityId}`;

        // Filter due date
        if (due === 'today') {
          const { start, end } = todayRange();
          q += `&due_at=gte.${start}&due_at=lt.${end}`;
        } else if (due === 'overdue') {
          q += `&due_at=lt.${nowIso()}&status=neq.done`;
        } else if (due === 'week') {
          const { start } = todayRange();
          const weekEnd = new Date(new Date(start).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
          q += `&due_at=gte.${start}&due_at=lt.${weekEnd}`;
        }

        const { data } = await sbFetch(env, q);
        const tasks    = Array.isArray(data) ? data : [];
        const enriched = await enrichTasks(env, tasks);
        return ok(enriched, origin);
      }

      // POST /tasks
      if (method === 'POST') {
        const body = await request.json();

        if (!body.entity_type) return err('entity_type wajib diisi', 400, origin);
        if (!body.entity_id)   return err('entity_id wajib diisi', 400, origin);
        if (!body.title?.trim()) return err('title wajib diisi', 400, origin);

        const payload = {
          entity_type:      body.entity_type,
          entity_id:        body.entity_id,
          title:            body.title.trim(),
          description:      body.description || null,
          assigned_role:    body.assigned_role || null,
          assigned_user_id: body.assigned_user_id || null,
          priority:         ['low', 'normal', 'high'].includes(body.priority) ? body.priority : 'normal',
          status:           'todo',
          due_at:           body.due_at || null,
          created_by:       user?.userId || null,
        };

        const { ok: saveOk, data: saved } = await sbFetch(env, '/staff_tasks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (!saveOk) return err('Gagal membuat task', 500, origin);

        const task = Array.isArray(saved) ? saved[0] : saved;
        return respond(task, 201, origin);
      }

      return err('Method tidak diizinkan', 405, origin);
    }

    // ── SUB-ROUTES (/tasks/:id/complete, /block, /unblock) ──
    if (sub) {
      // GET /tasks/:id/* — bukan route valid
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);

      // Ambil task dulu
      const { data: td } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      const task = Array.isArray(td) ? td[0] : null;
      if (!task) return err('Task tidak ditemukan', 404, origin);

      // POST /tasks/:id/complete
      if (sub === 'complete') {
        if (task.status === 'done') return ok({ ...task, message: 'Task sudah selesai' }, origin);
        await sbFetch(env, `/staff_tasks?id=eq.${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status:       'done',
            completed_at: nowIso(),
            blocked_reason: null,
          }),
        });
        const { data: updated } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
        return ok(Array.isArray(updated) ? updated[0] : updated, origin);
      }

      // POST /tasks/:id/block
      if (sub === 'block') {
        const body   = await request.json().catch(() => ({}));
        const reason = body.reason?.trim() || null;
        if (!reason) return err('blocked_reason wajib diisi', 400, origin);
        await sbFetch(env, `/staff_tasks?id=eq.${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'blocked', blocked_reason: reason }),
        });
        const { data: updated } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
        return ok(Array.isArray(updated) ? updated[0] : updated, origin);
      }

      // POST /tasks/:id/unblock
      if (sub === 'unblock') {
        await sbFetch(env, `/staff_tasks?id=eq.${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'todo', blocked_reason: null }),
        });
        const { data: updated } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
        return ok(Array.isArray(updated) ? updated[0] : updated, origin);
      }

      return err('Sub-route tidak dikenal', 404, origin);
    }

    // ── SINGLE TASK (/tasks/:id) ───────────────────────────
    // GET /tasks/:id
    if (method === 'GET') {
      const { data } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      if (!Array.isArray(data) || !data.length) return err('Task tidak ditemukan', 404, origin);
      const [enriched] = await enrichTasks(env, [data[0]]);
      return ok(enriched, origin);
    }

    // PATCH /tasks/:id
    if (method === 'PATCH') {
      const body = await request.json();

      const allowed = ['title', 'description', 'assigned_role', 'assigned_user_id', 'priority', 'status', 'due_at'];
      const patch   = {};

      for (const key of allowed) {
        if (key in body) {
          patch[key] = body[key];
        }
      }

      // Validasi status kalau diubah langsung via PATCH
      if (patch.status && !['todo', 'in_progress', 'blocked', 'done'].includes(patch.status)) {
        return err('Status tidak valid', 400, origin);
      }
      // Kalau mark done via PATCH, set completed_at juga
      if (patch.status === 'done') patch.completed_at = nowIso();
      // Kalau kembali dari done, clear completed_at
      if (patch.status && patch.status !== 'done') patch.completed_at = null;

      if (!Object.keys(patch).length) return err('Tidak ada field yang diubah', 400, origin);

      const { ok: patchOk } = await sbFetch(env, `/staff_tasks?id=eq.${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (!patchOk) return err('Gagal update task', 500, origin);

      const { data: updated } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      if (!Array.isArray(updated) || !updated.length) return err('Task tidak ditemukan', 404, origin);
      const [enriched] = await enrichTasks(env, [updated[0]]);
      return ok(enriched, origin);
    }

    // DELETE /tasks/:id
    if (method === 'DELETE') {
      const { data: td } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=id`);
      if (!Array.isArray(td) || !td.length) return err('Task tidak ditemukan', 404, origin);
      await sbFetch(env, `/staff_tasks?id=eq.${id}`, { method: 'DELETE' });
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
