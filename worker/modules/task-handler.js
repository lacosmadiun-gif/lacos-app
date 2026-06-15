import { validateDeps } from './contracts.js';

export function createTaskHandler({ sbFetch, ok, err, respond, trelloEnsureChecklist, trelloAddCheckItem, trelloSetCheckItemState, trelloDeleteCheckItem }) {
  validateDeps('createTaskHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  // ── ENRICH: tambah info entity + user ke task list ─────────
  async function enrichTasks(env, tasks) {
    if (!tasks.length) return tasks;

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

  async function getOrderTrelloCard(env, entityType, entityId) {
    if (entityType !== 'order' || !entityId) return null;
    const { data } = await sbFetch(env, `/orders?id=eq.${entityId}&select=id,trello_card_id`);
    const order = Array.isArray(data) ? data[0] : null;
    return order?.trello_card_id || null;
  }

  function syncTrelloAdd(env, task) {
    if (!trelloEnsureChecklist || !trelloAddCheckItem) return Promise.resolve();
    return (async () => {
      try {
        const cardId = await getOrderTrelloCard(env, task.entity_type, task.entity_id);
        if (!cardId) return;
        const { ok: clOk, checklistId } = await trelloEnsureChecklist(env, cardId);
        if (!clOk) return;
        const { ok: itemOk, itemId } = await trelloAddCheckItem(env, checklistId, task.title);
        if (!itemOk || !itemId) return;
        await sbFetch(env, `/staff_tasks?id=eq.${task.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ trello_checklist_id: checklistId, trello_item_id: itemId }),
        });
      } catch (e) {
        console.error('[Trello] syncTrelloAdd failed:', e?.message);
      }
    })();
  }

  function syncTrelloState(env, task, state) {
    if (!trelloSetCheckItemState || !task.trello_item_id) return Promise.resolve();
    return (async () => {
      try {
        const cardId = await getOrderTrelloCard(env, task.entity_type, task.entity_id);
        if (cardId) await trelloSetCheckItemState(env, cardId, task.trello_item_id, state);
      } catch (e) {
        console.error('[Trello] syncTrelloState failed:', e?.message);
      }
    })();
  }

  function syncTrelloDelete(env, task) {
    if (!trelloDeleteCheckItem || !task.trello_checklist_id || !task.trello_item_id) return Promise.resolve();
    return (async () => {
      try {
        await trelloDeleteCheckItem(env, task.trello_checklist_id, task.trello_item_id);
      } catch (e) {
        console.error('[Trello] syncTrelloDelete failed:', e?.message);
      }
    })();
  }

  // ── MAIN HANDLER ───────────────────────────────────────────
  return async function handleTasks(request, env, origin, id, sub, user, ctx) {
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
        if (task?.id) ctx?.waitUntil(syncTrelloAdd(env, task));
        return respond(task, 201, origin);
      }

      return err('Method tidak diizinkan', 405, origin);
    }

    // ── SUB-ROUTES (/tasks/:id/complete, /block, /unblock) ──
    if (sub) {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);

      const { data: td } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      const task = Array.isArray(td) ? td[0] : null;
      if (!task) return err('Task tidak ditemukan', 404, origin);

      // POST /tasks/:id/complete
      if (sub === 'complete') {
        if (task.status === 'done') return ok({ ...task, message: 'Task sudah selesai' }, origin);
        await sbFetch(env, `/staff_tasks?id=eq.${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'done', completed_at: nowIso(), blocked_reason: null }),
        });
        ctx?.waitUntil(syncTrelloState(env, task, 'complete'));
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

      // Ambil task sekarang untuk Trello sync
      const { data: currentData } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      const currentTask = Array.isArray(currentData) ? currentData[0] : null;
      if (!currentTask) return err('Task tidak ditemukan', 404, origin);

      const allowed = ['title', 'description', 'assigned_role', 'assigned_user_id', 'priority', 'status', 'due_at'];
      const patch   = {};
      for (const key of allowed) {
        if (key in body) patch[key] = body[key];
      }

      if (patch.status && !['todo', 'in_progress', 'blocked', 'done'].includes(patch.status)) {
        return err('Status tidak valid', 400, origin);
      }
      if (patch.status === 'done') patch.completed_at = nowIso();
      if (patch.status && patch.status !== 'done') patch.completed_at = null;

      if (!Object.keys(patch).length) return err('Tidak ada field yang diubah', 400, origin);

      const { ok: patchOk } = await sbFetch(env, `/staff_tasks?id=eq.${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (!patchOk) return err('Gagal update task', 500, origin);

      // Trello state sync ketika status berubah
      if (patch.status && currentTask.trello_item_id) {
        const trelloState = patch.status === 'done' ? 'complete' : 'incomplete';
        ctx?.waitUntil(syncTrelloState(env, currentTask, trelloState));
      }

      const { data: updated } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      if (!Array.isArray(updated) || !updated.length) return err('Task tidak ditemukan', 404, origin);
      const [enriched] = await enrichTasks(env, [updated[0]]);
      return ok(enriched, origin);
    }

    // DELETE /tasks/:id
    if (method === 'DELETE') {
      const { data: td } = await sbFetch(env, `/staff_tasks?id=eq.${id}&select=*`);
      const task = Array.isArray(td) ? td[0] : null;
      if (!task) return err('Task tidak ditemukan', 404, origin);
      await sbFetch(env, `/staff_tasks?id=eq.${id}`, { method: 'DELETE' });
      ctx?.waitUntil(syncTrelloDelete(env, task));
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
