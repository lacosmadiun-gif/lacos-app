// Pengingat CRM yang dijalankan cron (wrangler.toml: */5 menit).
// Memakai tabel notifications + push_subscriptions ERP yang sudah ada; tidak ada
// tabel baru. Tiap langkah berdiri sendiri: kegagalan satu langkah dicatat dan
// langkah lain tetap jalan, dan fungsi ini TIDAK PERNAH melempar error supaya
// publikasi artikel di cron yang sama tidak ikut gagal.
import { sendPushToMany } from '../web-push.js';
import { crmDb, loadPolicy, inboxUsers, autoAssign, notifyConversation } from './inbound.js';
import { slaFor, triageState, calendarRange } from './sla.js';

const CRM_TASK_TYPES = ['crm_opportunity', 'crm_conversation', 'crm_lead', 'crm_customer'];
const CRM_URL = 'https://crm.lacosindonesia.com/';
const WIB_MS = 7 * 3600e3;

export async function runCrmReminders({ sbFetch, env, now = new Date(), push = sendPushToMany, sync = null }) {
  const result = { synced: 0, due_sent: 0, digests_sent: 0, leads_sent: 0, assigned: 0, sla_sent: 0, snooze_sent: 0, errors: [] };
  const get = async (path) => {
    const r = await sbFetch(env, path);
    if (!r.ok) throw new Error(typeof r.data === 'object' ? (r.data?.message || JSON.stringify(r.data)) : String(r.data));
    return Array.isArray(r.data) ? r.data : [];
  };
  const insert = async (rows) => {
    const r = await sbFetch(env, '/notifications', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error('Gagal menyimpan notifikasi');
  };
  const quoted = (values) => values.map((v) => `"${String(v).replace(/"/g, '')}"`).join(',');
  // Notifikasi yang sudah pernah dibuat (per type + ref_id) tidak dibuat lagi.
  const alreadySent = async (type, refs) => refs.length
    ? new Set((await get(`/notifications?type=eq.${type}&ref_id=in.(${quoted(refs)})&select=ref_id`)).map((n) => n.ref_id))
    : new Set();
  const pushTo = async (userIds, payload) => {
    if (!userIds.length) return;
    const subs = await get(`/push_subscriptions?user_id=in.(${userIds.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`);
    if (subs.length) await push(subs, payload, env, sbFetch, { app: 'crm' });
  };
  const step = async (name, fn) => {
    try { await fn(); } catch (e) {
      result.errors.push(`${name}: ${e?.message || e}`);
      console.warn('[crm-reminders]', name, e?.message || e);
    }
  };

  // 0. Status order ERP -> tahap peluang (Deal/Gagal), supaya laporan tetap segar.
  await step('sync', async () => { if (sync) result.synced = await sync(env); });

  // 1. Follow-up yang jatuh tempo dalam 10 menit ke depan (atau sudah lewat < 24 jam).
  await step('due', async () => {
    const from = new Date(now.getTime() - 24 * 3600e3).toISOString();
    const to = new Date(now.getTime() + 10 * 60e3).toISOString();
    const tasks = await get(`/staff_tasks?entity_type=in.(${CRM_TASK_TYPES.join(',')})&status=neq.done&assigned_user_id=not.is.null&due_at=gte.${from}&due_at=lte.${to}&select=id,title,assigned_user_id,due_at&order=due_at.asc&limit=200`);
    const seen = await alreadySent('crm_followup', tasks.map((t) => t.id));
    for (const t of tasks.filter((x) => !seen.has(x.id))) {
      const title = Date.parse(t.due_at) < now.getTime() ? 'Follow-up terlambat' : 'Follow-up jatuh tempo';
      await insert([{ user_id: t.assigned_user_id, title, body: t.title, type: 'crm_followup', ref_id: t.id, read: false }]);
      await pushTo([t.assigned_user_id], { title, body: t.title, tag: `crm-task-${t.id}`, url: `${CRM_URL}#tasks` }).catch(() => {});
      result.due_sent++;
    }
  });

  // 2. Ringkasan pagi 08.00–08.09 WIB, sekali per orang per hari.
  await step('digest', async () => {
    const wib = new Date(now.getTime() + WIB_MS);
    if (wib.getUTCHours() !== 8 || wib.getUTCMinutes() >= 10) return;
    const day = wib.toISOString().slice(0, 10);
    const endOfDay = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate() + 1) - WIB_MS).toISOString();
    const tasks = await get(`/staff_tasks?entity_type=in.(${CRM_TASK_TYPES.join(',')})&status=neq.done&assigned_user_id=not.is.null&due_at=lt.${endOfDay}&select=assigned_user_id,due_at&limit=2000`);
    const byUser = new Map();
    for (const t of tasks) {
      const c = byUser.get(t.assigned_user_id) || { overdue: 0, today: 0 };
      if (Date.parse(t.due_at) < now.getTime()) c.overdue++; else c.today++;
      byUser.set(t.assigned_user_id, c);
    }
    const refs = [...byUser.keys()].map((u) => `${u}:${day}`);
    const seen = await alreadySent('crm_digest', refs);
    for (const [userId, c] of byUser) {
      const ref = `${userId}:${day}`;
      if (seen.has(ref)) continue;
      const body = [c.overdue ? `${c.overdue} terlambat` : null, c.today ? `${c.today} jatuh tempo hari ini` : null].filter(Boolean).join(', ');
      await insert([{ user_id: userId, title: 'Follow-up hari ini', body, type: 'crm_digest', ref_id: ref, read: false }]);
      await pushTo([userId], { title: 'Follow-up hari ini', body, tag: `crm-digest-${day}`, url: `${CRM_URL}#tasks` }).catch(() => {});
      result.digests_sent++;
    }
  });

  // 3. Lead baru dari website (15 menit terakhir; cron 5 menit, jadi ada tumpang
  //    tindih yang ditangani alreadySent). Penerima: user CS / pemegang izin inbox.
  //    Disimpan per user (bukan role_tag) supaya tidak bergantung pada string role.
  await step('leads', async () => {
    const since = new Date(now.getTime() - 15 * 60e3).toISOString();
    const leads = await get(`/leads?status=eq.new&created_at=gte.${since}&select=id,nama,whatsapp,brief&order=created_at.asc&limit=50`);
    if (!leads.length) return;
    const seen = await alreadySent('crm_lead', leads.map((l) => l.id));
    const fresh = leads.filter((l) => !seen.has(l.id));
    if (!fresh.length) return;
    const users = await get('/app_users?active=eq.true&select=id,roles(kind,permissions)');
    const recipients = users
      .filter((u) => u.roles?.kind === 'cs' || (Array.isArray(u.roles?.permissions) && u.roles.permissions.includes('crm:inbox_manage')))
      .map((u) => u.id);
    if (!recipients.length) return;
    for (const l of fresh) {
      const body = `${l.nama} · ${l.whatsapp}${l.brief ? ` · ${String(l.brief).slice(0, 60)}` : ''}`;
      await insert(recipients.map((uid) => ({ user_id: uid, title: 'Lead baru dari website', body, type: 'crm_lead', ref_id: l.id, read: false })));
      await pushTo(recipients, { title: 'Lead baru dari website', body, tag: `crm-lead-${l.id}`, url: `${CRM_URL}#contacts?filter=new` }).catch(() => {});
      result.leads_sent++;
    }
  });

  // 4–6. Inbox (migrasi crm_inbox_triase). Peringatan utama "chat baru" dikirim
  //      webhook saat pesan masuk; cron ini cadangan untuk yang bergantung WAKTU
  //      (SLA, tunda habis) dan penampung penugasan yang gagal saat itu.
  let inbox = null;
  await step('inbox_load', async () => {
    const probe = await sbFetch(env, '/crm_assignment?select=user_id&limit=1');
    if (!probe.ok) return;                       // migrasi belum diterapkan: diam
    const db = crmDb(env, sbFetch);
    const [rows, policy, users] = await Promise.all([db.rpc('crm_inbox_list_v2', { p_user: null, p_closed: 0 }), loadPolicy(db), inboxUsers(db)]);
    const open = (Array.isArray(rows) ? rows : []).filter((c) => c.status === 'open');
    const since = open.map((c) => c.waiting_since).filter(Boolean);
    const range = calendarRange(since, now.getTime());
    const calendar = since.length ? await db.get(`/attendance_calendar?calendar_date=gte.${range.from}&calendar_date=lte.${range.to}&select=calendar_date,day_type`) : [];
    inbox = { db, open, policy, users, calendar };
  });
  if (inbox) {
    const { db, open, policy, users, calendar } = inbox;
    const ctx = { db, env, sbFetch, push };
    const tracked = (c) => Boolean(slaFor(c.waiting_since, policy, calendar));
    const awaiting = open.filter((c) => triageState(c, now.getTime()).awaiting && tracked(c));
    await step('inbox_assign', async () => {
      if (!policy.auto_assign) return;
      const ok = new Set(users.map((u) => u.id));
      for (const c of awaiting.filter((x) => !x.assignee_id || !ok.has(x.assignee_id))) {
        const pick = await autoAssign(db, c, users, now);
        if (pick && pick.reason !== 'kept') result.assigned++;
      }
    });
    await step('inbox_sla', async () => {
      for (const c of awaiting) {
        const sla = slaFor(c.waiting_since, policy, calendar);
        if (Date.parse(sla.sla_warn_at) > now.getTime()) continue;
        const late = Date.parse(sla.sla_due_at) <= now.getTime();
        const clock = new Date(Date.parse(c.waiting_since) + WIB_MS).toISOString().slice(11, 16).replace(':', '.');
        result.sla_sent += await notifyConversation(ctx, c, users, { type: 'crm_sla', ref: `${c.id}@${c.waiting_since}`,
          title: late ? 'Chat lewat SLA' : 'Chat hampir lewat SLA', body: `${c.phone_norm} menunggu balasan sejak ${clock} WIB` }) ? 1 : 0;
      }
    });
    await step('inbox_snooze', async () => {
      const from = now.getTime() - 30 * 60e3;
      for (const c of open) {
        const until = Date.parse(c.snoozed_until);
        if (!(until <= now.getTime() && until > from)) continue;
        if (Date.parse(c.last_inbound_at) > Date.parse(c.snoozed_at)) continue;   // pelanggan menulis: sudah diberi tahu webhook
        result.snooze_sent += await notifyConversation(ctx, c, users, { type: 'crm_snooze', ref: `${c.id}@${c.snoozed_until}`,
          title: 'Chat yang ditunda kembali', body: `${c.phone_norm} — waktunya ditindaklanjuti` }) ? 1 : 0;
      }
    });
  }

  return result;
}
