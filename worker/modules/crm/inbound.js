// Pesan masuk → buka lagi chat yang selesai, tugaskan, beri tahu.
// Dipanggil webhook sesudah pesan tersimpan (ctx.waitUntil), dan bagian
// penugasan/notifikasinya dipakai ulang cron (reminders.js) sebagai penampung.
// onInbound TIDAK PERNAH melempar: pesannya sudah aman tersimpan, kegagalan di
// sini hanya berarti penugasan/notifikasi tertunda sampai cron berikutnya.
import { sendPushToMany } from '../web-push.js';
import { crmPolicy } from './sla.js';

export const CRM_URL = 'https://crm.lacosindonesia.com/';
// Pesan yang lebih tua dari ini (impor riwayat, retry webhook yang sangat
// terlambat) tidak membuka chat, tidak menugaskan, dan tidak memberi tahu.
export const FRESH_MS = 60 * 60e3;

// Boleh menangani Inbox = ikut penugasan & penerima notifikasi chat.
export const canInbox = (perms) => Array.isArray(perms) &&
  (perms.includes('all') || (perms.includes('crm:view') && perms.includes('crm:inbox_manage')));

export function crmDb(env, sbFetch) {
  const call = async (path, options) => {
    const r = await sbFetch(env, path, options);
    if (!r.ok) throw new Error(typeof r.data === 'object' ? (r.data?.message || JSON.stringify(r.data)) : String(r.data));
    return r.data ?? [];
  };
  return {
    get: (path) => call(path),
    rpc: (name, args) => call(`/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) }),
    patch: (path, body) => call(path, { method: 'PATCH', body: JSON.stringify(body) }),
    insert: (path, rows) => call(path, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(rows) }),
  };
}

export async function loadPolicy(db) {
  const rows = await db.get('/settings?id=eq.1&select=crm_policy');
  return crmPolicy(rows[0]?.crm_policy);
}

export async function inboxUsers(db) {
  const rows = await db.get('/app_users?active=eq.true&select=id,nama,roles(permissions)&order=nama.asc');
  return rows.filter(u => canInbox(u.roles?.permissions)).map(u => ({ id: u.id, nama: u.nama }));
}

// Pesan masuk tertua yang belum dijawab — sama dengan waiting_since di crm_inbox_list_v2.
export async function waitingSince(db, conv) {
  const [out] = await db.get(`/crm_messages?conversation_id=eq.${conv.id}&direction=eq.outbound&select=created_at&order=created_at.desc&limit=1`);
  const floor = [out?.created_at, conv.handled_at].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const [first] = await db.get(`/crm_messages?conversation_id=eq.${conv.id}&direction=eq.inbound${floor ? `&created_at=gt.${encodeURIComponent(floor)}` : ''}&select=created_at&order=created_at.asc&limit=1`);
  return first?.created_at || null;
}

// Pemilik dulu, lalu bergilir: penanggung jawab yang masih boleh menangani Inbox →
// pemilik peluang terbuka nomor ini → giliran tertua di crm_assignment.
export async function pickAssignee(db, conv, users) {
  const ok = new Set(users.map(u => u.id));
  if (conv.assignee_id && ok.has(conv.assignee_id)) return { user_id: conv.assignee_id, reason: 'kept' };
  const opps = await db.get(`/crm_opportunities?phone_norm=eq.${conv.phone_norm}&stage=not.in.(deal,lost)&owner_id=not.is.null&select=owner_id&order=updated_at.desc&limit=10`);
  const owner = opps.find(o => ok.has(o.owner_id));
  if (owner) return { user_id: owner.owner_id, reason: 'owner' };
  const pool = (await db.get('/crm_assignment?enabled=eq.true&select=user_id,last_assigned_at&order=last_assigned_at.asc.nullsfirst&limit=100'))
    .filter(r => ok.has(r.user_id));
  return pool.length ? { user_id: pool[0].user_id, reason: 'round_robin' } : null;
}

// PATCH bersyarat: kalau ada yang menekan "Ambil" lebih dulu, penugasan otomatis mengalah.
export async function autoAssign(db, conv, users, now = new Date()) {
  const pick = await pickAssignee(db, conv, users);
  if (!pick || pick.reason === 'kept') return pick;
  const at = now.toISOString();
  const guard = conv.assignee_id ? `assignee_id=eq.${conv.assignee_id}` : 'assignee_id=is.null';
  const rows = await db.patch(`/crm_conversations?id=eq.${conv.id}&${guard}`, { assignee_id: pick.user_id, assigned_at: at });
  if (!rows.length) return null;
  if (pick.reason === 'round_robin') await db.patch(`/crm_assignment?user_id=eq.${pick.user_id}`, { last_assigned_at: at, updated_at: at });
  await db.insert('/crm_audit', [{ actor_id: null, action: 'conversation_auto_assigned', entity_type: 'conversation', entity_id: conv.id,
    details: { assignee_id: pick.user_id, reason: pick.reason, previous: conv.assignee_id || null } }]).catch(() => {});
  conv.assignee_id = pick.user_id;
  return pick;
}

// Satu notifikasi per (type, ref). Penerima: penanggung jawab; chat yang belum
// ditugaskan → semua yang boleh menangani Inbox.
export async function notifyConversation({ db, env, sbFetch, push = sendPushToMany }, conv, users, { type, ref, title, body }) {
  const seen = await db.get(`/notifications?type=eq.${type}&ref_id=eq.${encodeURIComponent(ref)}&select=id&limit=1`);
  if (seen.length) return 0;
  const to = conv.assignee_id && users.some(u => u.id === conv.assignee_id) ? [conv.assignee_id] : users.map(u => u.id);
  if (!to.length) return 0;
  await db.insert('/notifications', to.map(user_id => ({ user_id, title, body, type, ref_id: ref, read: false })));
  const subs = await db.get(`/push_subscriptions?user_id=in.(${to.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`);
  if (subs.length) await push(subs, { title, body, tag: `crm-chat-${conv.id}`, url: `${CRM_URL}#inbox?c=${conv.id}` }, env, sbFetch, { app: 'crm' }).catch(() => {});
  return to.length;
}

export async function onInbound({ env, sbFetch, conversationId, messageAt, now = new Date(), push = sendPushToMany }) {
  const result = { reopened: false, assigned: null, notified: 0, skipped: null };
  try {
    const db = crmDb(env, sbFetch);
    const [conv] = await db.get(`/crm_conversations?id=eq.${conversationId}&select=*&limit=1`);
    if (!conv) return { ...result, skipped: 'missing' };
    if (!('handled_at' in conv)) return { ...result, skipped: 'migration' };
    const policy = await loadPolicy(db);
    const at = Date.parse(messageAt);
    if (!Number.isFinite(at) || now.getTime() - at > FRESH_MS || (policy.sla_since && at < Date.parse(policy.sla_since)))
      return { ...result, skipped: 'stale' };
    if (conv.status !== 'open') {
      const rows = await db.patch(`/crm_conversations?id=eq.${conv.id}&status=neq.open`, { status: 'open', updated_at: now.toISOString() });
      if (rows.length) {
        result.reopened = true; conv.status = 'open';
        await db.insert('/crm_audit', [{ actor_id: null, action: 'conversation_reopened', entity_type: 'conversation', entity_id: conv.id, details: { by: 'inbound' } }]).catch(() => {});
      }
    }
    const users = await inboxUsers(db);
    if (policy.auto_assign) result.assigned = await autoAssign(db, conv, users, now);
    const since = await waitingSince(db, conv);
    if (!since) return { ...result, skipped: 'answered' };
    const [last] = await db.get(`/crm_messages?conversation_id=eq.${conv.id}&direction=eq.inbound&select=body,kind&order=created_at.desc&limit=1`);
    const preview = last?.body ? String(last.body).slice(0, 100) : (last?.kind === 'media' ? 'Media' : 'Pesan baru');
    result.notified = await notifyConversation({ db, env, sbFetch, push }, conv, users,
      { type: 'crm_message', ref: `${conv.id}@${since}`, title: `Chat dari ${conv.phone_norm}`, body: preview });
  } catch (e) {
    result.error = String(e?.message || e).slice(0, 200);
    console.warn('[crm-inbound]', result.error);
  }
  return result;
}
