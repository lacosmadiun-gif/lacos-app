import { validateDeps } from './contracts.js';

export function createPdfTemplatesHandler({ sbFetch, ok, err }) {
  validateDeps('createPdfTemplatesHandler', { sbFetch, ok, err }, ['sbFetch', 'ok', 'err']);

  function stripScripts(html) {
    return html.replace(/<script[\s\S]*?<\/script>/gi, '');
  }

  async function handlePdfTemplates(request, env, origin, sub) {
    const method = request.method;

    // GET /pdf-templates/active/:type
    const activeMatch = typeof sub === 'string' && sub.match(/^active\/(.+)$/);
    if (activeMatch && method === 'GET') {
      const type = activeMatch[1];
      const { ok: o, data } = await sbFetch(env, `/pdf_templates?type=eq.${encodeURIComponent(type)}&is_active=eq.true&limit=1`);
      if (!o || !data?.length) return err('Template tidak ditemukan', 404, origin);
      return ok(data[0], origin);
    }

    // POST /pdf-templates/:id/activate
    const activateMatch = typeof sub === 'string' && sub.match(/^([^/]+)\/activate$/);
    if (activateMatch && method === 'POST') {
      const id = activateMatch[1];
      // Get type of this template
      const { ok: o1, data: d1 } = await sbFetch(env, `/pdf_templates?id=eq.${id}&limit=1`);
      if (!o1 || !d1?.length) return err('Template tidak ditemukan', 404, origin);
      const type = d1[0].type;
      // Deactivate all of same type
      await sbFetch(env, `/pdf_templates?type=eq.${encodeURIComponent(type)}`, {
        method: 'PATCH',
        headers: { 'Prefer': 'return=minimal' },
        body: JSON.stringify({ is_active: false }),
      });
      // Activate this one
      const { ok: o2, data: d2 } = await sbFetch(env, `/pdf_templates?id=eq.${id}`, {
        method: 'PATCH',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify({ is_active: true, updated_at: new Date().toISOString() }),
      });
      if (!o2) return err('Gagal aktifkan template', 500, origin);
      return ok(Array.isArray(d2) ? d2[0] : d2, origin);
    }

    // GET /pdf-templates (list all)
    if (!sub && method === 'GET') {
      const { ok: o, data } = await sbFetch(env, '/pdf_templates?order=type.asc,created_at.asc&select=id,type,name,is_active,created_at,updated_at,html,design_json');
      if (!o) return err('Gagal ambil templates', 500, origin);
      return ok((data || []).map(({ html, design_json, ...row }) => ({
        ...row,
        has_html: !!String(html || '').trim(),
        has_design_json: !!design_json,
      })), origin);
    }

    // POST /pdf-templates (create)
    if (!sub && method === 'POST') {
      const body = await request.json();
      if (!body.name) return err('Nama template wajib ada', 400, origin);
      if (!body.type) return err('Type template wajib ada', 400, origin);
      const payload = {
        type:        body.type,
        name:        body.name,
        html:        stripScripts(body.html || ''),
        css:         body.css  || '',
        sample_data: body.sample_data || null,
        design_json: body.design_json || null,
        is_active:   false,
      };
      const { ok: o, data } = await sbFetch(env, '/pdf_templates', {
        method: 'POST',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify(payload),
      });
      if (!o) return err('Gagal simpan template', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }

    // GET /pdf-templates/:id
    if (sub && method === 'GET') {
      const { ok: o, data } = await sbFetch(env, `/pdf_templates?id=eq.${sub}&limit=1`);
      if (!o || !data?.length) return err('Template tidak ditemukan', 404, origin);
      return ok(data[0], origin);
    }

    // PUT /pdf-templates/:id
    if (sub && method === 'PUT') {
      const body = await request.json();
      const payload = { updated_at: new Date().toISOString() };
      if (body.name        !== undefined) payload.name        = body.name;
      if (body.html        !== undefined) payload.html        = stripScripts(body.html);
      if (body.css         !== undefined) payload.css         = body.css;
      if (body.sample_data !== undefined) payload.sample_data = body.sample_data;
      if (body.design_json !== undefined) payload.design_json = body.design_json;
      const { ok: o, data } = await sbFetch(env, `/pdf_templates?id=eq.${sub}`, {
        method: 'PATCH',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify(payload),
      });
      if (!o) return err('Gagal update template', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }

    // DELETE /pdf-templates/:id
    if (sub && method === 'DELETE') {
      // Jangan hapus active template
      const { ok: o1, data: d1 } = await sbFetch(env, `/pdf_templates?id=eq.${sub}&limit=1`);
      if (!o1 || !d1?.length) return err('Template tidak ditemukan', 404, origin);
      if (d1[0].is_active) return err('Nonaktifkan template terlebih dahulu sebelum menghapus', 400, origin);
      const { ok: o2 } = await sbFetch(env, `/pdf_templates?id=eq.${sub}`, { method: 'DELETE' });
      if (!o2) return err('Gagal hapus template', 500, origin);
      return ok({ deleted: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  }

  return { handlePdfTemplates };
}
