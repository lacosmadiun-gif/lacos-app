// Webhook WABA Kirimi (nomor kantor, Coexistence). Bentuk event mengikuti
// "Contoh Payload" di dashboard Kirimi → Akun WhatsApp → WABA → Webhook.
// Kirimi tidak menandatangani event; path acak ber-entropi tinggi = rahasia.
//   message (pelanggan → kantor)          → Inbox: teks, media, atau penanda jenis lain
//   message.sent / .ack / .failed          → status pesan yang dikirim CRM
//   account.* / phone_number.* / template.* → crm_audit + notifikasi admin bila perlu
// Pesan yang diketik di HP kantor (isFromMe) belum ada di contoh Kirimi: yang dicatat
// hanya BENTUKNYA (kirimi_waba_event_shape) + arsip privat, belum masuk Inbox.
// Pesan & status yang ditangani tidak diarsip ke R2 (isinya sudah di crm_messages);
// yang tidak dikenali / gagal disimpan diarsip supaya bisa ditelusuri.
import { wabaReady, wabaProviderId } from './kirimi-waba.js';
import { readWebhookJson, archiveWebhook, equalSecret, webhookText as plain, ingestKirimiMessage, attachInboundMedia,
  rememberWaName, eventShape, ACK_STATUS, ALLOWED_FROM } from './kirimi-webhook.js';
import { onInbound, CRM_URL } from './inbound.js';
import { sendPushToMany } from '../web-push.js';

const PREFIX = 'crm-webhooks/kirimi-waba/';
const PHONE = /^62\d{8,13}$/;
// Tombol "Test" di dashboard Kirimi mengirim contoh ini apa adanya; jangan jadi chat "Budi (Test)".
export const KIRIMI_SAMPLE_WAMID = 'wamid.HBgMNjI4MTIzNDU2Nzg5MBUCABIYIDFGOEM3RjFFMTIzNDU2Nzg5MEFCQ0RFRkc=';
const MEDIA_TYPES = new Set(['image','video','audio','voice','ptt','document','sticker']);
// Jenis yang tidak bisa ditampilkan CRM tetap dicatat, supaya tidak ada pesan pelanggan yang hilang diam-diam.
const TYPE_LABEL = { location:'Lokasi', contacts:'Kontak', contact:'Kontak', interactive:'Jawaban tombol', button:'Jawaban tombol',
  reaction:'Reaksi', order:'Pesanan katalog', poll:'Polling', unsupported:'Pesan jenis baru', image:'Gambar', video:'Video',
  audio:'Pesan suara', voice:'Pesan suara', ptt:'Pesan suara', document:'Dokumen', sticker:'Stiker' };
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const httpsUrl = (value) => {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try { return new URL(value).protocol === 'https:' ? value : null; } catch { return null; }
};

export function wabaInboundMessage(payload, env) {
  // isFromMe=true = pesan yang diketik di HP kantor (bukan dari pelanggan) — ditangani terpisah.
  if (payload.event !== 'message' || payload.deviceId !== env.CRM_KIRIMI_WABA_PHONE_ID ||
      payload.isFromMe === true || payload.isFromGroup === true) return null;
  if (!PHONE.test(String(payload.from || '')) || payload.from === env.CRM_WHATSAPP_PRODUCTION_NUMBER) return null;
  const providerId = wabaProviderId(payload.msgId);
  if (!providerId) return null;
  const text = clean(payload.message, 4096);
  const type = clean(payload.messageType, 30).toLowerCase() || 'text';
  const base = { phone:payload.from, providerId, name:clean(payload.name, 80).replace(/\s+/g, ' ') || null };
  if (type === 'text') return { ...base, kind:'text', body:text || '(pesan kosong)', providerPayload:{ provider:'kirimi_waba' } };
  if (MEDIA_TYPES.has(type)) {
    const url = httpsUrl(payload.mediaUrl);
    const fileName = clean(payload.fileName, 180);
    return { ...base, kind:'media', body:text || null, providerPayload:{ provider:'kirimi_waba', media_type:type },
      media:url ? { url, type, fileName:fileName || `whatsapp-${payload.msgId.slice(6, 46).replace(/[^A-Za-z0-9]/g, '')}`, anyDocument:true } : null };
  }
  // Lokasi, kartu kontak, jawaban tombol, reaksi, dsb.: teks Kirimi kalau ada, kalau
  // tidak penanda jenisnya — CS membuka WA Business di HP untuk melihat isinya.
  const label = TYPE_LABEL[type] || `Pesan ${type}`;
  return { ...base, kind:'text', body:text ? `[${label}] ${text}` : `[${label} — buka WhatsApp di HP untuk melihat]`,
    providerPayload:{ provider:'kirimi_waba', wa_type:type } };
}

export function wabaStatusEvent(payload, env) {
  if (payload.deviceId !== env.CRM_KIRIMI_WABA_PHONE_ID) return null;
  const status = payload.event === 'message.sent' ? 'sent'
    : payload.event === 'message.failed' ? 'failed'
    : payload.event === 'message.ack' ? ACK_STATUS[String(payload.status || '').toLowerCase()] : null;
  if (!status) return null;
  const providerId = wabaProviderId(payload.msgId);
  const to = PHONE.test(String(payload.to || '')) ? payload.to : null;
  if (!providerId && !to) return null;
  return { event:payload.event, status, providerId, to,
    error:status === 'failed' ? (clean(payload.error, 160) || clean(payload.message, 160) || 'failed') : null,
    errorCode:status === 'failed' ? clean(String(payload.errorCode ?? ''), 20) || null : null };
}

async function db(env, sbFetch, path, options) {
  const result = await sbFetch(env, path, options);
  if (!result.ok || !Array.isArray(result.data)) throw new Error('CRM database unavailable');
  return result.data;
}

// Cocokkan lewat wamid. Jawaban API Kirimi belum tentu memuat wamid, jadi kalau belum
// ketemu: pesan CRM ke nomor itu yang belum punya wamid (terlama dulu, 15 menit terakhir)
// — wamid-nya ditempel supaya ack berikutnya cocok langsung. message.failed tanpa msgId:
// pesan CRM terbaru ke nomor itu yang masih antre/terkirim (30 menit terakhir).
export async function applyWabaStatus(env, sbFetch, ev, nowMs = Date.now()) {
  const base = '/crm_messages?direction=eq.outbound&provider_payload->>provider=eq.kirimi_waba&select=id,status,provider_message_id,provider_payload';
  const failed = ev.status === 'failed';
  let [row] = ev.providerId ? await db(env, sbFetch, `${base}&provider_message_id=eq.${encodeURIComponent(ev.providerId)}&limit=1`) : [];
  if (!row && ev.to) {
    const [conv] = await db(env, sbFetch, `/crm_conversations?phone_norm=eq.${ev.to}&select=id&limit=1`);
    if (conv) {
      const since = new Date(nowMs - (failed ? 30 : 15) * 60e3).toISOString();
      [row] = await db(env, sbFetch, `${base}&conversation_id=eq.${conv.id}&status=in.(${failed ? 'queued,sent' : 'queued,sent,delivered,failed'})` +
        `${failed ? '' : '&provider_message_id=is.null'}&created_at=gte.${encodeURIComponent(since)}&order=created_at.${failed ? 'desc' : 'asc'}&limit=1`);
    }
  }
  if (!row) return false;
  // Status hanya naik; wamid tetap ditempel walau statusnya sudah sama/lebih maju.
  const advance = ALLOWED_FROM[ev.status].includes(row.status);
  const update = {};
  if (advance) update.status = ev.status;
  if (ev.providerId && !row.provider_message_id) update.provider_message_id = ev.providerId;
  if (advance && failed) update.provider_payload = { ...(row.provider_payload || {}), error:ev.error, ...(ev.errorCode ? { error_code:ev.errorCode } : {}) };
  if (!Object.keys(update).length) return false;
  const path = `/crm_messages?id=eq.${row.id}&${advance ? `status=in.(${ALLOWED_FROM[ev.status].join(',')})` : 'provider_message_id=is.null'}`;
  try { await db(env, sbFetch, path, { method:'PATCH', body:JSON.stringify(update) }); }
  catch (e) {
    if (!update.provider_message_id || !advance) throw e;   // wamid bentrok (UNIQUE) tidak boleh menahan status
    delete update.provider_message_id;
    await db(env, sbFetch, path, { method:'PATCH', body:JSON.stringify(update) });
  }
  return true;
}

// ── Event akun: kualitas, review, pembatasan ─────────────────────────────
const ACCOUNT_EVENTS = new Set(['template.status_update','template.quality_update','account.review_update',
  'account.alerts','account.banned','phone_number.quality_update']);
const ACCOUNT_FIELDS = ['templateName','language','status','reason','qualityScore','reviewStatus','alertSeverity','alertType',
  'alertMessage','banState','restrictionType','appealUrl','qualityRating','messagingLimitTier','datetime_wib'];

// → { event, details, alert:{title, body}|null }. alert = perlu diketahui admin sekarang.
export function wabaAccountEvent(payload, env) {
  if (!ACCOUNT_EVENTS.has(payload.event) || String(payload.wabaId || '') !== env.CRM_KIRIMI_WABA_ID) return null;
  const d = {};
  for (const k of ACCOUNT_FIELDS) {
    const v = payload[k];
    if (typeof v === 'string' && v.trim()) d[k] = k === 'appealUrl' ? httpsUrl(v) : clean(v, 200);
    if (d[k] === null) delete d[k];
  }
  const up = (v) => String(v || '').toUpperCase();
  let alert = null;
  if (payload.event === 'account.banned')
    alert = { title:'WhatsApp kantor dibatasi Meta', body:[d.banState, d.restrictionType, 'Buka Kirimi/Meta Business untuk banding.'].filter(Boolean).join(' · ') };
  else if (payload.event === 'account.alerts')
    alert = { title:'Peringatan akun WhatsApp kantor', body:d.alertMessage || d.alertType || 'Lihat dashboard Kirimi.' };
  else if (payload.event === 'phone_number.quality_update' && up(d.qualityRating) && up(d.qualityRating) !== 'GREEN')
    alert = { title:`Kualitas nomor WhatsApp kantor: ${up(d.qualityRating)}`, body:'Kurangi pesan yang tidak diharapkan pelanggan; kualitas rendah bisa membatasi pengiriman.' };
  else if (payload.event === 'account.review_update' && up(d.reviewStatus) && up(d.reviewStatus) !== 'APPROVED')
    alert = { title:'Review akun WhatsApp kantor', body:`Status review: ${up(d.reviewStatus)}` };
  else if (payload.event === 'template.status_update' && ['REJECTED','PAUSED','DISABLED'].includes(up(d.status)))
    alert = { title:`Template WhatsApp ${up(d.status)}`, body:[d.templateName, d.reason].filter(Boolean).join(' · ') };
  else if (payload.event === 'template.quality_update' && ['RED','YELLOW'].includes(up(d.qualityScore)))
    alert = { title:`Kualitas template turun: ${up(d.qualityScore)}`, body:d.templateName || '' };
  return { event:payload.event, details:d, alert };
}

// Bell + push ke admin (izin `all`). Satu notifikasi per (event, waktu event).
export async function notifyWabaAdmins(env, sbFetch, ev, push = sendPushToMany) {
  const ref = `${ev.event}@${ev.details.datetime_wib || new Date().toISOString().slice(0, 16)}`;
  const seen = await db(env, sbFetch, `/notifications?type=eq.crm_channel&ref_id=eq.${encodeURIComponent(ref)}&select=id&limit=1`);
  if (seen.length) return 0;
  const admins = (await db(env, sbFetch, '/app_users?active=eq.true&select=id,roles(permissions)'))
    .filter(u => Array.isArray(u.roles?.permissions) && u.roles.permissions.includes('all')).map(u => u.id);
  if (!admins.length) return 0;
  await db(env, sbFetch, '/notifications', { method:'POST', body:JSON.stringify(admins.map(user_id => ({
    user_id, title:ev.alert.title, body:ev.alert.body, type:'crm_channel', ref_id:ref, read:false }))) });
  const subs = await db(env, sbFetch, `/push_subscriptions?user_id=in.(${admins.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`).catch(() => []);
  if (subs.length) await push(subs, { title:ev.alert.title, body:ev.alert.body, tag:`crm-channel-${ev.event}`, url:CRM_URL }, env, sbFetch, { app:'crm' }).catch(() => {});
  return admins.length;
}

const auditRow = (action, details) => ({ actor_id:null, action, entity_type:'channel', entity_id:null, details });

export async function handleCrmKirimiWabaWebhook(request, env, sbFetch, ctx = null, { fetchImpl = fetch, push = sendPushToMany } = {}) {
  const token = String(env.CRM_KIRIMI_WABA_WEBHOOK_PATH_TOKEN || '');
  if (!wabaReady(env) || token.length < 32 || !env.CRM_PRIVATE_BUCKET || typeof sbFetch !== 'function') return plain('Webhook belum siap', 503);
  const supplied = new URL(request.url).pathname.slice('/crm/kirimi-waba-webhook/'.length);
  if (!equalSecret(supplied, token)) return plain('Not found', 404);
  const read = await readWebhookJson(request);
  if (read.response) return read.response;
  const { payload, body } = read;
  const later = (job) => { if (ctx?.waitUntil) ctx.waitUntil(Promise.resolve(job).catch(() => {})); };

  if (payload.msgId === KIRIMI_SAMPLE_WAMID) {
    later(db(env, sbFetch, '/crm_audit', { method:'POST', body:JSON.stringify(auditRow('kirimi_waba_webhook_test', { event:String(payload.event || '').slice(0,40) })) }));
    return plain('OK (contoh Kirimi diterima, tidak disimpan)', 200);
  }
  const message = wabaInboundMessage(payload, env);
  const status = message ? null : wabaStatusEvent(payload, env);
  const account = message || status ? null : wabaAccountEvent(payload, env);
  // Gagal menyimpan → arsip (kalau bisa) + 503, supaya Kirimi mengulang dan isinya tidak hilang.
  const unavailable = async () => { await archiveWebhook(env, `${PREFIX}gagal/`, body, 'db_unavailable').catch(() => {}); return plain('CRM database unavailable', 503); };

  if (message) {
    let stored;
    try { stored = await ingestKirimiMessage(env, sbFetch, message); }
    catch { return unavailable(); }
    if (stored.inserted) {
      later(onInbound({ env, sbFetch, conversationId:stored.conversationId, messageAt:stored.inserted.created_at }));
      if (message.media) later(attachInboundMedia(env, sbFetch, stored.conversationId, stored.inserted.id, message.media, fetchImpl, message.providerPayload));
      if (message.name) later(rememberWaName(env, sbFetch, stored.conversationId, message.name));
    }
    return plain('OK', 200);
  }
  if (status) {
    try { await applyWabaStatus(env, sbFetch, status); }
    catch { return unavailable(); }
    return plain('OK', 200);
  }
  if (account) {
    try { await db(env, sbFetch, '/crm_audit', { method:'POST', body:JSON.stringify(auditRow('waba_account_event', { event:account.event, ...account.details })) }); }
    catch { return unavailable(); }
    if (account.alert) later(notifyWabaAdmins(env, sbFetch, account, push));
    return plain('OK', 200);
  }
  // Tidak dikenali (termasuk pesan yang diketik di HP kantor): arsip + bentuknya saja.
  try { await archiveWebhook(env, `${PREFIX}lain/`, body, 'unhandled'); }
  catch { return plain('Storage unavailable', 503); }
  if (payload.event === 'message' && payload.isFromMe === true) {
    const shape = eventShape(payload, (n) => n === env.CRM_WHATSAPP_PRODUCTION_NUMBER ? 'kantor'
      : n === env.CRM_KIRIMI_WABA_PHONE_ID ? 'phone_number_id' : 'lain');
    later(db(env, sbFetch, '/crm_audit', { method:'POST', body:JSON.stringify(auditRow('kirimi_waba_event_shape', shape)) }));
  }
  return plain('OK', 200);
}

