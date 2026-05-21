import { validateDeps } from './contracts.js';

export function createPembukuanHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createPembukuanHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);
  return async function handlePembukuan(request, env, origin, id) {
    const method = request.method;
    const url = new URL(request.url);
    const tipe = url.searchParams.get('tipe');

    if (method === 'GET') {
      const limit = url.searchParams.get('limit') || '500';
      const from  = url.searchParams.get('from');
      const to    = url.searchParams.get('to');
      const dateQ = from && to ? `&tanggal=gte.${from}&tanggal=lte.${to}T23:59:59` : '';
      if (tipe === 'inflow' || tipe === 'outflow') {
        const { ok: queryOk, data } = await sbFetch(env, `/${tipe}?order=tanggal.desc&limit=${limit}${dateQ}`);
        if (!queryOk) return err('Gagal ambil data', 500, origin);
        return ok((data || []).map((r) => ({ ...r, tipe })), origin);
      }
      const [ri, ro] = await Promise.all([
        sbFetch(env, `/inflow?order=tanggal.desc&limit=${limit}${dateQ}`),
        sbFetch(env, `/outflow?order=tanggal.desc&limit=${limit}${dateQ}`),
      ]);
      const all = [
        ...(Array.isArray(ri.data) ? ri.data.map((r) => ({ ...r, tipe: 'inflow' })) : []),
        ...(Array.isArray(ro.data) ? ro.data.map((r) => ({ ...r, tipe: 'outflow' })) : []),
      ].sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)).slice(0, parseInt(limit));
      return ok(all, origin);
    }

    if (method === 'POST') {
      const body = await request.json();
      const tipeBody = body.tipe || tipe;
      if (!['inflow', 'outflow'].includes(tipeBody)) return err('Tipe wajib: inflow / outflow', 400, origin);
      const payload = { ...body };
      delete payload.tipe;
      const { ok: saveOk, data } = await sbFetch(env, `/${tipeBody}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!saveOk) return err('Gagal tambah', 500, origin);
      const saved = Array.isArray(data) ? data[0] : data;
      return respond({ ...saved, tipe: tipeBody }, 201, origin);
    }

    if (method === 'DELETE' && id) {
      if (!['inflow', 'outflow'].includes(tipe)) return err('Query param tipe wajib untuk hapus', 400, origin);

      // Cek apakah entry punya ref_id (linked to source)
      const { data: entry } = await sbFetch(env, `/${tipe}?id=eq.${id}&select=id,ref_id`);
      const e = Array.isArray(entry) ? entry[0] : null;
      if (!e) return err('Entry tidak ditemukan', 404, origin);

      if (e.ref_id) return err('Entry linked ke sumber – hapus dari sumbernya', 400, origin);

      const { ok: delOk } = await sbFetch(env, `/${tipe}?id=eq.${id}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus', 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}

