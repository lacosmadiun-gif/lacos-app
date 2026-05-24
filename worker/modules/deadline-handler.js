import { validateDeps } from './contracts.js';

const VALID_STAGES = ['design', 'production', 'delivery'];

export function createDeadlineHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createDeadlineHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  // ── STATUS: hitung dinamis dari timestamps ─────────────────
  function computeStatus(deadline) {
    if (deadline.completed_at) return 'completed';
    const now = new Date();
    const due = new Date(deadline.due_at);
    if (due < now) return 'overdue';
    if (deadline.warning_at) {
      const warn = new Date(deadline.warning_at);
      if (warn <= now) return 'warning';
    }
    return 'active';
  }

  // ── ENRICH: tambah order context ke deadline list ──────────
  async function enrichDeadlines(env, deadlines) {
    if (!deadlines.length) return deadlines;

    const orderIds = [...new Set(deadlines.map(d => d.order_id).filter(Boolean))];
    const orderMap = {};

    if (orderIds.length) {
      const { data: orders } = await sbFetch(
        env,
        `/orders?id=in.(${orderIds.join(',')})&select=id,nomor_order,customer_nama,status,deadline`,
      );
      (Array.isArray(orders) ? orders : []).forEach(o => { orderMap[o.id] = o; });
    }

    return deadlines.map(d => {
      const computed = computeStatus(d);
      return {
        ...d,
        computed_status: computed,
        order: orderMap[d.order_id] || null,
        days_left: d.due_at
          ? Math.ceil((new Date(d.due_at) - new Date()) / (1000 * 60 * 60 * 24))
          : null,
      };
    });
  }

  // ── UPSERT helper per-stage ────────────────────────────────
  async function upsertStage(env, orderId, stageData, createdBy) {
    const { stage, due_at, warning_at } = stageData;

    if (!VALID_STAGES.includes(stage)) return { ok: false, error: `Stage '${stage}' tidak valid` };
    if (!due_at) return { ok: false, error: `due_at wajib untuk stage '${stage}'` };

    const computed = computeStatus({ completed_at: null, due_at, warning_at: warning_at || null });
    const payload = {
      order_id:    orderId,
      stage,
      due_at,
      warning_at:  warning_at || null,
      status:      computed,
      created_by:  createdBy || null,
    };

    // Upsert via PostgREST: POST dengan on_conflict
    const { ok: saveOk, data: saved } = await sbFetch(
      env,
      '/order_stage_deadlines?on_conflict=order_id,stage',
      {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(payload),
      },
    );
    return { ok: saveOk, data: saved };
  }

  // ── MAIN HANDLER ───────────────────────────────────────────
  return async function handleDeadlines(request, env, origin, orderId, mode, user) {
    const method = request.method;

    // ── /deadlines (global list) ───────────────────────────
    if (mode === 'list') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);

      const url    = new URL(request.url);
      const filter = url.searchParams.get('status'); // overdue|today|warning|active|completed
      const stage  = url.searchParams.get('stage');

      let q = '/order_stage_deadlines?order=due_at.asc';
      if (stage && VALID_STAGES.includes(stage)) q += `&stage=eq.${stage}`;

      const { data: raw } = await sbFetch(env, q);
      let deadlines = Array.isArray(raw) ? raw : [];

      // Enrich + compute status
      deadlines = await enrichDeadlines(env, deadlines);

      // Filter by computed_status (tidak bisa di DB karena computed)
      if (filter) {
        if (filter === 'today') {
          // Due hari ini (days_left = 0 atau 1)
          const now   = new Date();
          const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          const end   = start + 24 * 60 * 60 * 1000;
          deadlines = deadlines.filter(d => {
            if (!d.due_at || d.computed_status === 'completed') return false;
            const due = new Date(d.due_at).getTime();
            return due >= start && due < end;
          });
        } else {
          deadlines = deadlines.filter(d => d.computed_status === filter);
        }
      }

      // Summary counts
      const summary = {
        total:     deadlines.length,
        overdue:   deadlines.filter(d => d.computed_status === 'overdue').length,
        warning:   deadlines.filter(d => d.computed_status === 'warning').length,
        today:     deadlines.filter(d => d.days_left !== null && d.days_left <= 1 && d.computed_status !== 'completed' && d.computed_status !== 'overdue').length,
        active:    deadlines.filter(d => d.computed_status === 'active').length,
        completed: deadlines.filter(d => d.computed_status === 'completed').length,
      };

      return ok({ summary, deadlines }, origin);
    }

    // ── /orders/:id/stage-deadlines ────────────────────────
    if (!orderId) return err('order_id wajib', 400, origin);

    // Pastikan order ada
    const { data: od } = await sbFetch(env, `/orders?id=eq.${orderId}&select=id,nomor_order,customer_nama,status`);
    const order = Array.isArray(od) ? od[0] : null;
    if (!order) return err('Order tidak ditemukan', 404, origin);

    // GET /orders/:id/stage-deadlines
    if (method === 'GET') {
      const { data: raw } = await sbFetch(
        env,
        `/order_stage_deadlines?order_id=eq.${orderId}&order=stage.asc`,
      );
      const deadlines = Array.isArray(raw) ? raw : [];

      // Compute status + days_left untuk tiap stage
      const enriched = deadlines.map(d => ({
        ...d,
        computed_status: computeStatus(d),
        days_left: d.due_at
          ? Math.ceil((new Date(d.due_at) - new Date()) / (1000 * 60 * 60 * 24))
          : null,
      }));

      // Scaffold: kembalikan semua 3 stages (ada maupun belum di-set)
      const stageMap = {};
      enriched.forEach(d => { stageMap[d.stage] = d; });

      const scaffold = VALID_STAGES.map(s => stageMap[s] || {
        stage:          s,
        order_id:       orderId,
        due_at:         null,
        warning_at:     null,
        completed_at:   null,
        status:         null,
        computed_status: null,
        days_left:      null,
      });

      return ok({ order, stages: scaffold }, origin);
    }

    // PATCH /orders/:id/stage-deadlines
    if (method === 'PATCH') {
      const body = await request.json();

      // Support single stage object atau array of stages
      const stagesInput = Array.isArray(body.stages) ? body.stages
        : Array.isArray(body)                          ? body
        : (body.stage && body.due_at)                  ? [body]
        : null;

      if (!stagesInput || !stagesInput.length) {
        return err('Wajib sertakan stages: [{stage, due_at}]', 400, origin);
      }

      // Validasi tiap stage
      for (const s of stagesInput) {
        if (!VALID_STAGES.includes(s.stage)) {
          return err(`Stage '${s.stage}' tidak valid. Pilihan: ${VALID_STAGES.join(', ')}`, 400, origin);
        }
        if (!s.due_at) {
          return err(`due_at wajib untuk stage '${s.stage}'`, 400, origin);
        }
      }

      // Upsert tiap stage
      const results = [];
      const errors  = [];

      for (const stageData of stagesInput) {
        const res = await upsertStage(env, orderId, stageData, user?.userId);
        if (!res.ok) {
          errors.push(`Stage '${stageData.stage}': ${res.error || 'gagal disimpan'}`);
        } else {
          const saved = Array.isArray(res.data) ? res.data[0] : res.data;
          if (saved) results.push({
            ...saved,
            computed_status: computeStatus(saved),
            days_left: saved.due_at
              ? Math.ceil((new Date(saved.due_at) - new Date()) / (1000 * 60 * 60 * 24))
              : null,
          });
        }
      }

      if (errors.length && !results.length) {
        return err(errors.join('; '), 400, origin);
      }

      // Fetch final state (semua stages untuk order ini)
      const { data: finalRaw } = await sbFetch(
        env,
        `/order_stage_deadlines?order_id=eq.${orderId}&order=stage.asc`,
      );
      const finalDeadlines = (Array.isArray(finalRaw) ? finalRaw : []).map(d => ({
        ...d,
        computed_status: computeStatus(d),
        days_left: d.due_at
          ? Math.ceil((new Date(d.due_at) - new Date()) / (1000 * 60 * 60 * 24))
          : null,
      }));

      return ok({
        order,
        stages: finalDeadlines,
        ...(errors.length ? { warnings: errors } : {}),
      }, origin);
    }

    // POST /orders/:id/stage-deadlines/:stageId/complete
    if (method === 'POST') {
      const url     = new URL(request.url);
      const stage   = url.searchParams.get('stage');
      const action  = url.searchParams.get('action');

      if (action === 'complete' && stage) {
        if (!VALID_STAGES.includes(stage)) return err('Stage tidak valid', 400, origin);
        const { data: sd } = await sbFetch(
          env,
          `/order_stage_deadlines?order_id=eq.${orderId}&stage=eq.${stage}&select=id`,
        );
        const existing = Array.isArray(sd) ? sd[0] : null;
        if (!existing) return err(`Stage '${stage}' belum diset untuk order ini`, 404, origin);

        await sbFetch(env, `/order_stage_deadlines?id=eq.${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'completed', completed_at: new Date().toISOString() }),
        });
        return ok({ ok: true, stage, status: 'completed' }, origin);
      }

      return err('Gunakan ?action=complete&stage=design|production|delivery', 400, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
