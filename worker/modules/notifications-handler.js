// Notifikasi in-app (bell ERP + CRM).
//
// Siapa melihat apa:
//   - baris pribadi (user_id = saya)                               → semua user
//   - broadcast peran (user_id NULL, role_tag = roles.kind saya)   → user ber-kind itu
//   - Admin: semua broadcast + semua event order (termasuk yang ditujukan ke satu orang)
// role_tag dicocokkan dengan roles.kind (JWT `roleCategory`), BUKAN roles.nama (`role`):
// nama peran bebas diubah admin ("Designer", "Customer Service"), kind tidak.
//
// Status dibaca:
//   - baris milik saya         → kolom notifications.read
//   - baris lain yang terlihat → ada (notification_id, saya) di notification_reads
// Dulu satu flag `read` dipakai bersama: bacaan Admin menghapus "belum dibaca" milik peran lain.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND_RE = /^[a-z_]+$/;
const LIST_LIMIT = 50;
// "Tandai semua dibaca" mencakup lebih dari yang tampil di list, tapi tetap dibatasi.
const READ_ALL_LIMIT = 500;

export function isNotifAdmin(user) {
  const perms = Array.isArray(user?.permissions) ? user.permissions.map(String) : [];
  return user?.role === 'admin' || user?.roleCategory === 'admin' || perms.includes('all') || perms.includes('admin');
}

export function notifRoleKind(user) {
  const kind = String(user?.roleCategory || '').toLowerCase();
  return KIND_RE.test(kind) ? kind : null;
}

// Filter PostgREST untuk baris yang terlihat oleh user.
export function visibleFilter(user) {
  const parts = [`user_id.eq.${user.userId}`];
  if (isNotifAdmin(user)) parts.push('user_id.is.null', 'type.eq.order');
  else {
    const kind = notifRoleKind(user);
    if (kind) parts.push(`and(user_id.is.null,role_tag.eq.${kind})`);
  }
  return `or=(${parts.join(',')})`;
}

export function isVisibleTo(row, user) {
  if (!row) return false;
  if (row.user_id === user.userId) return true;
  if (isNotifAdmin(user)) return row.user_id == null || row.type === 'order';
  const kind = notifRoleKind(user);
  return row.user_id == null && !!kind && row.role_tag === kind;
}

// Satukan bentuk respons: `read` sudah per user, embed notification_reads dibuang.
export function withReadState(row, userId) {
  const { notification_reads: reads, ...rest } = row;
  const read = row.user_id === userId ? row.read === true : Array.isArray(reads) && reads.length > 0;
  return { ...rest, read };
}

const listQuery = (user, { select = '*', limit = LIST_LIMIT } = {}) =>
  `/notifications?select=${select},notification_reads(user_id)&notification_reads.user_id=eq.${user.userId}`
  + `&${visibleFilter(user)}&order=created_at.desc&limit=${limit}`;

export function createNotificationsHandler({ sbFetch, ok, err, corsHeaders }) {
  const authed = user => user && UUID_RE.test(String(user.userId || ''));

  async function handleNotifications(request, env, origin, mode, user) {
    const cors = corsHeaders(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!authed(user)) return err('Unauthorized', 401, origin);

    if (mode === 'read-all') {
      if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      return readAll(env, origin, user);
    }
    if (mode) return err('Not found', 404, origin);
    if (request.method !== 'GET') return err('Method tidak diizinkan', 405, origin);

    const { ok: o, data } = await sbFetch(env, listQuery(user));
    if (!o) return err('Gagal ambil notifikasi', 500, origin);
    return ok((Array.isArray(data) ? data : []).map(r => withReadState(r, user.userId)), origin);
  }

  async function readAll(env, origin, user) {
    const uid = user.userId;
    const own = await sbFetch(env, `/notifications?user_id=eq.${uid}&or=(read.eq.false,read.is.null)`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ read: true }),
    });
    if (!own.ok) return err('Gagal tandai dibaca', 500, origin);

    const { ok: o, data } = await sbFetch(env, listQuery(user, { select: 'id,user_id', limit: READ_ALL_LIMIT }));
    if (!o) return err('Gagal tandai dibaca', 500, origin);
    const unread = (Array.isArray(data) ? data : [])
      .filter(r => r.user_id !== uid && !(Array.isArray(r.notification_reads) && r.notification_reads.length));
    if (unread.length) {
      const ins = await sbFetch(env, '/notification_reads?on_conflict=notification_id,user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(unread.map(r => ({ notification_id: r.id, user_id: uid }))),
      });
      if (!ins.ok) return err('Gagal tandai dibaca', 500, origin);
    }
    return ok({ ok: true, marked: unread.length }, origin);
  }

  async function handleNotificationRead(request, env, origin, id, user) {
    const cors = corsHeaders(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!authed(user)) return err('Unauthorized', 401, origin);
    if (!id || !UUID_RE.test(id)) return err('ID notifikasi tidak valid', 400, origin);

    if (request.method === 'POST') {
      const { ok: o, data } = await sbFetch(env, `/notifications?id=eq.${id}&select=id,user_id,role_tag,type&limit=1`);
      if (!o) return err('Gagal tandai dibaca', 500, origin);
      const row = Array.isArray(data) ? data[0] : null;
      if (!isVisibleTo(row, user)) return err('Notifikasi tidak ditemukan', 404, origin);

      const res = row.user_id === user.userId
        ? await sbFetch(env, `/notifications?id=eq.${id}&user_id=eq.${user.userId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ read: true }),
        })
        : await sbFetch(env, '/notification_reads?on_conflict=notification_id,user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify({ notification_id: id, user_id: user.userId }),
        });
      if (!res.ok) return err('Gagal tandai dibaca', 500, origin);
      return ok({ id, read: true }, origin);
    }
    if (request.method === 'DELETE') {
      if (!isNotifAdmin(user)) return err('Forbidden', 403, origin);
      const res = await sbFetch(env, `/notifications?id=eq.${id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      if (!res.ok) return err('Gagal hapus notifikasi', 500, origin);
      return ok({ ok: true }, origin);
    }
    return err('Method tidak diizinkan', 405, origin);
  }

  return { handleNotifications, handleNotificationRead };
}
