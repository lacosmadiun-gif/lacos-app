export function createLabelsHandler({ sbFetch, ok, err }) {
  return async function handleLabels(request, env, origin, orderId, labelId, user) {
    const method = request.method;
    const isAdmin = user?.role === 'admin' || user?.permissions?.includes('all');

    // ── GET /labels ──
    if (!orderId && method === 'GET') {
      const { ok: q, data } = await sbFetch(env, '/labels?order=created_at.asc');
      if (!q) return err('Gagal ambil labels', 500, origin);
      return ok(data, origin);
    }

    // ── POST /labels — buat label baru (admin only) ──
    if (!orderId && method === 'POST') {
      if (!isAdmin) return err('Forbidden', 403, origin);
      const body = await request.json();
      if (!body.text?.trim()) return err('text wajib diisi', 400, origin);
      const payload = { text: body.text.trim(), color: body.color || '#6366f1' };
      const { ok: q, data } = await sbFetch(env, '/labels', { method: 'POST', body: JSON.stringify(payload) });
      if (!q) return err('Gagal buat label', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }

    // ── PUT /labels/:id — edit (admin only) ──
    if (!orderId && labelId && method === 'PUT') {
      if (!isAdmin) return err('Forbidden', 403, origin);
      const body = await request.json();
      const payload = {};
      if (body.text !== undefined) payload.text = body.text.trim();
      if (body.color !== undefined) payload.color = body.color;
      const { ok: q, data } = await sbFetch(env, `/labels?id=eq.${labelId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      if (!q) return err('Gagal update label', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }

    // ── DELETE /labels/:id (admin only) ──
    if (!orderId && labelId && method === 'DELETE') {
      if (!isAdmin) return err('Forbidden', 403, origin);
      const { ok: q } = await sbFetch(env, `/labels?id=eq.${labelId}`, { method: 'DELETE' });
      if (!q) return err('Gagal hapus label', 500, origin);
      return ok({ deleted: true }, origin);
    }

    // ── GET /orders/:orderId/labels ──
    if (orderId && !labelId && method === 'GET') {
      const { ok: q, data } = await sbFetch(env, `/order_labels?order_id=eq.${orderId}&select=label_id,labels(id,text,color)`);
      if (!q) return err('Gagal ambil labels order', 500, origin);
      const labels = Array.isArray(data) ? data.map(r => r.labels).filter(Boolean) : [];
      return ok(labels, origin);
    }

    // ── POST /orders/:orderId/labels — assign ──
    if (orderId && !labelId && method === 'POST') {
      const body = await request.json();
      if (!body.label_id) return err('label_id wajib', 400, origin);
      const payload = { order_id: orderId, label_id: body.label_id };
      const { ok: q } = await sbFetch(env, '/order_labels', {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: { 'Prefer': 'resolution=ignore-duplicates' },
      });
      if (!q) return err('Gagal assign label', 500, origin);
      return ok({ assigned: true }, origin);
    }

    // ── DELETE /orders/:orderId/labels/:labelId — remove ──
    if (orderId && labelId && method === 'DELETE') {
      const { ok: q } = await sbFetch(env, `/order_labels?order_id=eq.${orderId}&label_id=eq.${labelId}`, { method: 'DELETE' });
      if (!q) return err('Gagal hapus label dari order', 500, origin);
      return ok({ removed: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
