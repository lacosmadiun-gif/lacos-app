export function createNotificationsHandler({ sbFetch, ok, err, corsHeaders }) {
  function decodeUser(request) {
    const token = (() => {
      const cookies = request.headers.get('Cookie') || '';
      const m = cookies.match(new RegExp(`(?:^|;\\s*)access_token=([^;]*)`));
      return m ? decodeURIComponent(m[1]) : null;
    })();
    if (!token) return null;
    try {
      const [data, sig] = token.split('.');
      if (!data || !sig) return null;
      const pad = (s) => s.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice((s.length + 2) % 4 || 4);
      const payload = JSON.parse(atob(pad(data)));
      return payload.type === 'access' ? payload : null;
    } catch {
      return null;
    }
  }

  async function handleNotifications(request, env, origin, mode, user) {
    const cors = corsHeaders(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return err('Method tidak diizinkan', 405, origin);
    if (!user) return err('Unauthorized', 401, origin);
    let q = '/notifications?order=created_at.desc&limit=50';
    if (!_isAdmin(user)) {
      const uid = user.userId || user.sub || '';
      const role = user.role || '';
      const roleClause = role ? `,and(user_id.is.null,role_tag.eq.${encodeURIComponent(role)})` : '';
      q += `&or=(user_id.eq.${uid}${roleClause})`;
    }
    const { ok: o, data } = await sbFetch(env, q);
    if (!o) return err('Gagal ambil notifikasi', 500, origin);
    return ok(Array.isArray(data) ? data : [], origin);
  }

  async function handleNotificationRead(request, env, origin, id, user) {
    const cors = corsHeaders(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!id) return err('Not found', 404, origin);
    if (!user) return err('Unauthorized', 401, origin);
    if (request.method === 'POST') {
      const { ok: o, data } = await sbFetch(env, `/notifications?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ read: true }),
      });
      if (!o) return err('Gagal tandai dibaca', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }
    if (request.method === 'DELETE') {
      if (!_isAdmin(user)) return err('Forbidden', 403, origin);
      await sbFetch(env, `/notifications?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      return ok({ ok: true }, origin);
    }
    return err('Method tidak diizinkan', 405, origin);
  }

  function _isAdmin(user) {
    const perms = [];
    const raw = user?.permissions || user?.permissions || [];
    if (Array.isArray(raw)) raw.forEach(p => perms.push(String(p)));
    if (user?.role === 'admin') return true;
    if (perms.includes('all') || perms.includes('admin')) return true;
    return false;
  }

  return { handleNotifications, handleNotificationRead };
}
