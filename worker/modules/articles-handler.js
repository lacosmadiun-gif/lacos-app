import { validateDeps } from './contracts.js';

export function createArticlesHandler({ sbFetch, ok, err }) {
  validateDeps('createArticlesHandler', { sbFetch, ok, err }, ['sbFetch', 'ok', 'err']);

  function toSlug(str) {
    return str.toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
  }

  async function handleArticles(request, env, origin, id) {
    const method = request.method;

    if (method === 'GET' && !id) {
      const { ok: o, data } = await sbFetch(env, '/articles?order=created_at.desc&select=id,judul,slug,ringkasan,foto_cover,kategori,published,published_at,created_at,meta_title,meta_description');
      if (!o) return err('Gagal ambil artikel', 500, origin);
      return ok(data, origin);
    }

    if (method === 'GET' && id) {
      const { ok: o, data } = await sbFetch(env, `/articles?id=eq.${id}&limit=1`);
      if (!o || !data?.length) return err('Tidak ditemukan', 404, origin);
      return ok(data[0], origin);
    }

    if (method === 'POST') {
      const body = await request.json();
      if (!body.judul) return err('Judul wajib ada', 400, origin);
      const baseSlug = toSlug(body.judul);
      const slug = body.slug || `${baseSlug}-${Date.now()}`;
      const payload = {
        judul:            body.judul,
        slug,
        ringkasan:        body.ringkasan        || null,
        konten:           body.konten           || null,
        foto_cover:       body.foto_cover       || null,
        kategori:         body.kategori         || null,
        meta_title:       body.meta_title       || null,
        meta_description: body.meta_description || null,
        published:        body.published        ?? false,
        published_at:     body.published ? new Date().toISOString() : null,
      };
      const r = await sbFetch(env, '/articles', {
        method: 'POST',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) return err('Gagal simpan', 500, origin);
      return ok(r.data?.[0] || {}, origin);
    }

    if ((method === 'PUT' || method === 'PATCH') && id) {
      const body = await request.json();
      const payload = {};
      if (body.judul      !== undefined) payload.judul      = body.judul;
      if (body.slug       !== undefined) payload.slug       = body.slug;
      if (body.ringkasan  !== undefined) payload.ringkasan  = body.ringkasan;
      if (body.konten     !== undefined) payload.konten     = body.konten;
      if (body.foto_cover       !== undefined) payload.foto_cover       = body.foto_cover;
      if (body.kategori         !== undefined) payload.kategori         = body.kategori;
      if (body.meta_title       !== undefined) payload.meta_title       = body.meta_title;
      if (body.meta_description !== undefined) payload.meta_description = body.meta_description;
      if (body.published  !== undefined) {
        payload.published = body.published;
        if (body.published && body.setPublishedAt) payload.published_at = new Date().toISOString();
      }
      const r = await sbFetch(env, `/articles?id=eq.${id}`, {
        method: 'PATCH',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) return err('Gagal update', 500, origin);
      return ok(r.data?.[0] || {}, origin);
    }

    if (method === 'DELETE' && id) {
      const r = await sbFetch(env, `/articles?id=eq.${id}`, { method: 'DELETE' });
      if (!r.ok) return err('Gagal hapus', 500, origin);
      return ok({ deleted: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  }

  return { handleArticles };
}
