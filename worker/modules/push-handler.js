// Langganan push per perangkat (ERP & CRM berbagi tabel push_subscriptions).
//
//   POST   /push/subscribe  {endpoint, p256dh, auth, app?}  simpan/ikat ke user yang login
//   DELETE /push/subscribe  {endpoint}                      lepas (hanya milik sendiri)
//   POST   /push/test       {endpoint, app?}                kirim push uji ke perangkat ini
//
// `app` = 'erp' | 'crm' — dipakai pengirim push supaya user yang memasang ERP dan CRM
// berdua tidak menerima tiap push dua kali (web-push.js → choosePushTargets).
import { sendWebPush } from './web-push.js';

const APPS = new Set(['erp', 'crm']);
const URL_UJI = { erp: '/', crm: 'https://crm.lacosindonesia.com/' };

export function createPushHandler({ sbFetch, ok, err, send = sendWebPush }) {
  const readBody = async (request) => { try { return await request.json(); } catch { return null; } };
  const validEndpoint = (e) => typeof e === 'string' && /^https:\/\//.test(e) && e.length <= 2048;

  async function handlePush(request, env, origin, sub, user) {
    if (!user?.userId) return err('Unauthorized', 401, origin);
    const method = request.method;

    if (sub === 'subscribe' && method === 'POST') {
      const body = await readBody(request);
      if (!body) return err('Body tidak valid', 400, origin);
      const { endpoint, p256dh, auth } = body;
      if (!endpoint || !p256dh || !auth) return err('endpoint, p256dh, auth wajib', 400, origin);
      if (!validEndpoint(endpoint)) return err('endpoint tidak valid', 400, origin);
      const row = { user_id: user.userId, endpoint, p256dh, auth };
      // Klien lama tidak mengirim `app` → kolomnya tidak disentuh (merge-duplicates hanya
      // memperbarui kolom yang dikirim).
      if (APPS.has(body.app)) row.app = body.app;
      // Upsert per endpoint: perangkat yang sama berganti user → user_id ikut pindah.
      // on_conflict=endpoint (push_subscriptions_endpoint_idx); tanpa itu merge-duplicates
      // memakai primary key dan subscribe ulang gagal 409 (docs/WEB_PUSH_INVESTIGATION.md).
      const { ok: o } = await sbFetch(env, '/push_subscriptions?on_conflict=endpoint', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(row),
      });
      if (!o) return err('Gagal simpan subscription', 500, origin);
      return ok({ ok: true }, origin);
    }

    if (sub === 'subscribe' && method === 'DELETE') {
      const body = await readBody(request);
      if (!body?.endpoint) return err('endpoint wajib', 400, origin);
      await sbFetch(env, `/push_subscriptions?endpoint=eq.${encodeURIComponent(body.endpoint)}&user_id=eq.${user.userId}`, { method: 'DELETE' });
      return ok({ ok: true }, origin);
    }

    // Push uji ke perangkat ini saja — membuktikan seluruh jalur (kunci VAPID, layanan push
    // browser, service worker, izin di HP) tanpa mengubah data order apa pun.
    if (sub === 'test' && method === 'POST') {
      const body = await readBody(request);
      if (!body?.endpoint || !validEndpoint(body.endpoint)) return err('endpoint wajib', 400, origin);
      const app = APPS.has(body.app) ? body.app : 'erp';
      const { ok: o, data } = await sbFetch(env,
        `/push_subscriptions?endpoint=eq.${encodeURIComponent(body.endpoint)}&user_id=eq.${user.userId}&select=id,endpoint,p256dh,auth&limit=1`);
      if (!o) return err('Gagal membaca langganan', 500, origin);
      const row = Array.isArray(data) ? data[0] : null;
      if (!row) return err('Perangkat ini belum terdaftar untuk notifikasi. Aktifkan ulang notifikasinya.', 404, origin);
      const r = await send(row, {
        title: 'Notifikasi uji',
        body: 'Push di perangkat ini berfungsi.',
        tag: 'push-uji',
        url: URL_UJI[app],
        app,
      }, env);
      if (r?.expired) {
        await sbFetch(env, `/push_subscriptions?id=eq.${row.id}`, { method: 'DELETE' }).catch(() => null);
        return err('Langganan di perangkat ini sudah kedaluwarsa. Aktifkan ulang notifikasinya.', 410, origin);
      }
      if (!r?.ok) {
        const sebab = r?.error === 'VAPID not configured' ? 'kunci push belum diatur di server'
          : r?.status ? `layanan push menolak (HTTP ${r.status})` : (r?.error || 'tidak diketahui');
        return err(`Push uji gagal: ${sebab}`, 502, origin);
      }
      return ok({ ok: true }, origin);
    }

    return err('Not found', 404, origin);
  }

  return { handlePush };
}
