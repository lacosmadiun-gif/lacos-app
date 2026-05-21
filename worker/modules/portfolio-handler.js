import { validateDeps } from './contracts.js';

export function createPortfolioHandler({ sbFetch, ok, err }) {
  validateDeps('createPortfolioHandler', { sbFetch, ok, err }, ['sbFetch', 'ok', 'err']);

  async function handlePortfolio(request, env, origin, id) {
    const method = request.method;

    const SELECT = 'select=id,judul,deskripsi,foto_url,foto_urls,kategori,urutan,published,created_at,brand_slugs,highlighted_brands';

    if (method === 'GET' && !id) {
      const { ok: o, data } = await sbFetch(env, `/portfolio?order=urutan.asc,created_at.desc&${SELECT}`);
      if (!o) return err('Gagal ambil portfolio', 500, origin);
      return ok(data, origin);
    }

    if (method === 'GET' && id) {
      const { ok: o, data } = await sbFetch(env, `/portfolio?id=eq.${id}&limit=1&${SELECT}`);
      if (!o || !data?.length) return err('Tidak ditemukan', 404, origin);
      return ok(data[0], origin);
    }

    if (method === 'POST') {
      const body = await request.json();
      const fotoUrls = Array.isArray(body.foto_urls) ? body.foto_urls : [];
      const payload = {
        judul:              body.judul,
        deskripsi:          body.deskripsi || null,
        foto_url:           fotoUrls[0] || body.foto_url || null,
        foto_urls:          fotoUrls,
        kategori:           body.kategori  || null,
        urutan:             body.urutan    ?? 0,
        published:          body.published ?? false,
        brand_slugs:        Array.isArray(body.brand_slugs) ? body.brand_slugs : [],
        highlighted_brands: Array.isArray(body.highlighted_brands) ? body.highlighted_brands : [],
      };
      const r = await sbFetch(env, '/portfolio', {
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
      if (body.judul              !== undefined) payload.judul              = body.judul;
      if (body.deskripsi          !== undefined) payload.deskripsi          = body.deskripsi;
      if (body.kategori           !== undefined) payload.kategori           = body.kategori;
      if (body.urutan             !== undefined) payload.urutan             = body.urutan;
      if (body.published          !== undefined) payload.published          = body.published;
      if (body.brand_slugs        !== undefined) payload.brand_slugs        = Array.isArray(body.brand_slugs) ? body.brand_slugs : [];
      if (body.highlighted_brands !== undefined) payload.highlighted_brands = Array.isArray(body.highlighted_brands) ? body.highlighted_brands : [];
      if (body.foto_urls !== undefined) {
        const fotoUrls = Array.isArray(body.foto_urls) ? body.foto_urls : [];
        payload.foto_urls = fotoUrls;
        payload.foto_url  = fotoUrls[0] || null;
      } else if (body.foto_url !== undefined) {
        payload.foto_url = body.foto_url;
      }
      const r = await sbFetch(env, `/portfolio?id=eq.${id}`, {
        method: 'PATCH',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) return err('Gagal update', 500, origin);
      return ok(r.data?.[0] || {}, origin);
    }

    if (method === 'DELETE' && id) {
      const r = await sbFetch(env, `/portfolio?id=eq.${id}`, { method: 'DELETE' });
      if (!r.ok) return err('Gagal hapus', 500, origin);
      return ok({ deleted: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  }

  return { handlePortfolio };
}
