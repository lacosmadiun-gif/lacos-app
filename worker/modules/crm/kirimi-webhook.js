// Kirimi's public docs do not specify an event signature. The high-entropy
// callback path is a bearer secret. Event shapes follow the "Contoh Payload" in
// the Kirimi dashboard (Webhook tab). Everything is archived privately first, so
// an unexpected payload can be reviewed without guessing a schema. What acts on CRM:
//   message (from the test device and a listed test number) → Inbox, text or media;
//   message.sent / message.ack / message.failed → status of a message CRM sent.
// Other events (connection.*, qr, logged_out, group.*) and messages typed on the
// dummy phone (isFromMe) stay archive-only.
import { kirimiPilotReady, kirimiTestNumbers, kirimiProviderId } from './kirimi-pilot.js';
import { onInbound } from './inbound.js';
const MAX_BODY_BYTES = 256 * 1024;
const PREFIX = 'crm-webhooks/kirimi-quarantine/';
const MSG_ID = /^[A-Za-z0-9_-]{8,160}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // sama dengan CHECK crm_attachments.byte_size
const plain = (message, status) => new Response(message, { status, headers: { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store' } });

const httpsUrl = (value) => {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try { return new URL(value).protocol === 'https:' ? value : null; } catch { return null; }
};

function testInboundMessage(payload, env) {
  if (!kirimiPilotReady(env) || payload.event !== 'message' ||
      payload.deviceId !== env.CRM_KIRIMI_DEVICE_ID ||
      !kirimiTestNumbers(env).includes(payload.from) ||
      payload.isFromGroup !== false || payload.isFromMe !== false) return null;
  if (typeof payload.msgId !== 'string' || !MSG_ID.test(payload.msgId)) return null;
  const text = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (text.length > 4096) return null;
  // name = nama profil WhatsApp pengirim (push name), untuk ditampilkan selama nomornya belum jadi kontak ERP.
  const name = typeof payload.name === 'string' ? payload.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0,80) : '';
  const base = { phone:payload.from, providerId:kirimiProviderId(env, payload.msgId), name:name || null };
  if (payload.messageType === 'text' && payload.mediaUrl === '')
    return text ? { ...base, kind:'text', body:text } : null;
  // Gambar/dokumen/suara: hanya kalau ada mediaUrl https. Reaksi, stiker tanpa URL,
  // dsb. tetap arsip saja. Isi pesan = caption.
  const url = httpsUrl(payload.mediaUrl);
  if (typeof payload.messageType !== 'string' || payload.messageType === 'text' || !url) return null;
  const fileName = typeof payload.fileName === 'string' ? payload.fileName.trim().slice(0,180) : '';
  const type = payload.messageType.slice(0,40);
  return { ...base, kind:'media', body:text || null, providerPayload:{ provider:'kirimi_qr', media_type:type },
    media:{ url, type, fileName:fileName || `whatsapp-${payload.msgId.slice(0,40)}` } };
}

// message.ack: nama status di contoh Kirimi = 'read'; sisanya mengikuti tingkat ack WhatsApp.
export const ACK_STATUS = { sent:'sent', server:'sent', server_ack:'sent', delivered:'delivered', delivery:'delivered',
  delivery_ack:'delivered', read:'read', read_ack:'read', played:'read' };
// Status hanya naik. 'sent' juga membetulkan 'failed' dari hasil kirim yang belum pasti;
// 'failed' tidak menimpa pesan yang sudah sampai/dibaca.
export const ALLOWED_FROM = { sent:['queued','failed'], delivered:['queued','sent','failed'],
  read:['queued','sent','delivered','failed'], failed:['queued','sent'] };

function testStatusEvent(payload, env) {
  if (!kirimiPilotReady(env) || payload.deviceId !== env.CRM_KIRIMI_DEVICE_ID) return null;
  const status = payload.event === 'message.sent' ? 'sent'
    : payload.event === 'message.failed' ? 'failed'
    : payload.event === 'message.ack' ? ACK_STATUS[String(payload.status || '').toLowerCase()] : null;
  if (!status) return null;
  const clientId = typeof payload.clientMsgId === 'string' && UUID.test(payload.clientMsgId) ? payload.clientMsgId.toLowerCase() : null;
  const providerId = typeof payload.msgId === 'string' && MSG_ID.test(payload.msgId) ? kirimiProviderId(env, payload.msgId) : null;
  if (!clientId && !providerId) return null;
  const error = status === 'failed' ? String(payload.errorCode || payload.error || 'failed').slice(0,80) : null;
  return { event:payload.event, status, clientId, providerId, error };
}

async function db(env, sbFetch, path, options) {
  const result = await sbFetch(env, path, options);
  if (!result.ok || !Array.isArray(result.data)) throw new Error('CRM database unavailable');
  return result.data;
}

// Hanya pesan keluar yang dikirim CRM lewat Kirimi yang bisa diubah statusnya.
async function applyStatus(env, sbFetch, ev) {
  const base = '/crm_messages?direction=eq.outbound&provider_payload->>provider=eq.kirimi_qr&select=id,status,provider_message_id,provider_payload&limit=1';
  let [row] = ev.clientId ? await db(env, sbFetch, `${base}&id=eq.${ev.clientId}`) : [];
  if (!row && ev.providerId) [row] = await db(env, sbFetch, `${base}&provider_message_id=eq.${encodeURIComponent(ev.providerId)}`);
  if (!row || !ALLOWED_FROM[ev.status].includes(row.status)) return false;
  const update = { status:ev.status };
  // msgId WhatsApp dari message.sent adalah id yang dipakai message.ack berikutnya.
  if (ev.providerId && (ev.event === 'message.sent' || !row.provider_message_id)) update.provider_message_id = ev.providerId;
  if (ev.error) update.provider_payload = { ...(row.provider_payload || {}), error:ev.error };
  const path = `/crm_messages?id=eq.${row.id}&status=in.(${ALLOWED_FROM[ev.status].join(',')})`;
  try { await db(env, sbFetch, path, { method:'PATCH', body:JSON.stringify(update) }); }
  catch (e) {
    // Id provider bentrok (UNIQUE) tidak boleh menahan status.
    if (!update.provider_message_id) throw e;
    delete update.provider_message_id;
    await db(env, sbFetch, path, { method:'PATCH', body:JSON.stringify(update) });
  }
  return true;
}

// Jenis berkas dari header, atau dari tanda tangan byte kalau header-nya umum
// (application/octet-stream). Yang tidak dikenali tidak disimpan.
const MEDIA_MIME = /^(image\/(png|jpeg|webp|gif)|video\/mp4|audio\/(ogg|mpeg|mp4|aac)|application\/pdf)$/;
function sniffMime(bytes) {
  const at = (i, ...b) => b.every((x, j) => bytes[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (at(0, 0x4f, 0x67, 0x67, 0x53)) return 'audio/ogg';
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return 'video/mp4';
  return null;
}
const EXT = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'image/gif':'gif', 'application/pdf':'pdf',
  'audio/ogg':'ogg', 'audio/mpeg':'mp3', 'audio/mp4':'m4a', 'audio/aac':'aac', 'video/mp4':'mp4' };

async function readCapped(body, max) {
  const reader = body?.getReader();
  if (!reader) return null;
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

// Unduh media pesan masuk ke lampiran privat chat itu (sesudah respons webhook).
// Gagal = pesannya tetap tampil sebagai "Media"; tidak ada yang dilempar.
export async function saveKirimiMedia(env, sbFetch, conversationId, media, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let key = null;
  try {
    // headers: kunci Runtime API Dualhook (media Meta); URL Kirimi tidak butuh.
    const res = await fetchImpl(media.url, { signal:controller.signal, ...(media.headers ? { headers:media.headers } : {}) });
    const fail = (reason) => { media.onFail?.(reason); return null; };
    if (!res.ok) return fail(`http_${res.status}`);
    if (Number(res.headers.get('Content-Length')) > MAX_MEDIA_BYTES) return fail('too_large');
    const bytes = await readCapped(res.body, MAX_MEDIA_BYTES);
    if (!bytes?.byteLength) return fail(bytes ? 'empty' : 'too_large');
    const header = String(res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    // Dokumen lain (Word, Excel, CorelDraw, ZIP…) disimpan sebagai unduhan biasa: jenis
    // aslinya tidak dipercaya, supaya berkasnya tidak pernah dibuka browser sebagai halaman.
    const mime = MEDIA_MIME.test(header) ? header : sniffMime(bytes) || (media.type === 'document' && media.anyDocument ? 'application/octet-stream' : null);
    if (!mime) return fail(`type_${header || 'unknown'}`.slice(0,60));
    const ext = EXT[mime], filename = media.fileName.includes('.') || !ext ? media.fileName : `${media.fileName}.${ext}`;
    key = `crm/${conversationId}/${crypto.randomUUID()}`;
    await env.CRM_PRIVATE_BUCKET.put(key, bytes, { httpMetadata:{ contentType:mime } });
    const [row] = await db(env, sbFetch, '/crm_attachments', { method:'POST', body:JSON.stringify({
      conversation_id:conversationId, object_key:key, filename, mime_type:mime, byte_size:bytes.byteLength, uploaded_by:null }) });
    return row || null;
  } catch (e) {
    if (key) await env.CRM_PRIVATE_BUCKET.delete(key).catch(() => {});
    media.onFail?.(e?.name === 'AbortError' ? 'timeout' : `error_${String(e?.message || e).slice(0,50)}`);
    console.warn('[kirimi] media tidak tersimpan', String(e?.message || e).slice(0,160));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Media masuk → lampiran privat, lalu ditautkan ke pesannya supaya tampil di gelembung.
// payload = provider_payload pesan itu saat disimpan (ditimpa utuh + attachment_id).
export async function attachInboundMedia(env, sbFetch, conversationId, messageId, media, fetchImpl, payload = { provider:'kirimi_qr', media_type:media.type }) {
  const att = await saveKirimiMedia(env, sbFetch, conversationId, media, fetchImpl);
  if (!att?.id || !messageId) return att;
  await db(env, sbFetch, `/crm_messages?id=eq.${messageId}`, { method:'PATCH',
    body:JSON.stringify({ provider_payload:{ ...payload, attachment_id:att.id } }) })
    .catch(e => console.warn('[kirimi] lampiran tidak tertaut', String(e?.message || e).slice(0,160)));
  return att;
}

// Nama WhatsApp pengirim. Best-effort: sebelum migrasi wa_name diterapkan PATCH ini
// ditolak PostgREST dan diabaikan — pesan sudah tersimpan.
export async function rememberWaName(env, sbFetch, conversationId, name) {
  if (!name) return;
  await db(env, sbFetch, `/crm_conversations?id=eq.${conversationId}`, { method:'PATCH', body:JSON.stringify({ wa_name:name }) })
    .catch(() => {});
}

// Pesan yang diketik di HP dummy (isFromMe) belum ada di contoh payload Kirimi.
// Yang dicatat hanya BENTUKNYA — nama field, jenisnya, dan peran nilai yang mirip
// nomor (perangkat/nomor_uji/kantor/lain) — tanpa isi pesan atau nomor, supaya
// formatnya bisa dicocokkan dari crm_audit sebelum pesan HP dimasukkan ke Inbox.
const NUMBERISH = /^\d{8,20}(?:@[a-z.]+)?$/;
// role(nomor) → label peran; nilai aslinya tidak pernah ikut dicatat.
export function eventShape(payload, role) {
  const fields = {}, numbers = {};
  for (const k of Object.keys(payload).filter(k => /^[A-Za-z0-9_]{1,40}$/.test(k)).sort().slice(0,40)) {
    const v = payload[k];
    fields[k] = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    if (typeof v === 'string' && NUMBERISH.test(v)) numbers[k] = v.endsWith('@g.us') ? 'grup' : role(v.replace(/@.*$/, ''));
  }
  return { event:typeof payload.event === 'string' ? payload.event.slice(0,40) : null, isFromMe:payload.isFromMe === true,
    messageType:typeof payload.messageType === 'string' ? payload.messageType.slice(0,20) : null, fields, numbers };
}
export function kirimiEventShape(payload, env) {
  if (!kirimiPilotReady(env) || payload.event !== 'message' || payload.isFromMe !== true ||
      payload.deviceId !== env.CRM_KIRIMI_DEVICE_ID) return null;
  const tests = kirimiTestNumbers(env);
  return eventShape(payload, (n) => n === env.CRM_KIRIMI_TEST_SENDER ? 'perangkat' : tests.includes(n) ? 'nomor_uji'
    : n === env.CRM_WHATSAPP_PRODUCTION_NUMBER ? 'kantor' : 'lain');
}

// message: { phone, providerId, kind, body, providerPayload? } — dipakai pilot QR dan WABA.
export async function ingestKirimiMessage(env, sbFetch, message) {
  // Ignore duplicates without overwriting an existing assignment or status.
  await db(env, sbFetch, '/crm_conversations?on_conflict=phone_norm', {
    method:'POST', headers:{ Prefer:'resolution=ignore-duplicates,return=representation' },
    body:JSON.stringify({ phone_norm:message.phone }),
  });
  const conversations = await db(env, sbFetch,
    `/crm_conversations?phone_norm=eq.${message.phone}&select=id,updated_at&limit=1`);
  const conversationId = conversations[0]?.id;
  if (!conversationId) throw new Error('CRM conversation missing');
  const inserted = await db(env, sbFetch, '/crm_messages?on_conflict=provider_message_id', {
    method:'POST', headers:{ Prefer:'resolution=ignore-duplicates,return=representation' },
    body:JSON.stringify({
      conversation_id:conversationId, provider_message_id:message.providerId,
      direction:'inbound', kind:message.kind, body:message.body, status:'received',
      ...(message.providerPayload ? { provider_payload:message.providerPayload } : {}),
    }),
  });
  // Also repairs a prior attempt that inserted the message but failed before
  // updating the conversation. Use the newest stored message, not retry time.
  const latest = await db(env, sbFetch,
    `/crm_messages?conversation_id=eq.${conversationId}&select=created_at&order=created_at.desc&limit=1`);
  if (!latest[0]?.created_at) throw new Error('CRM message missing');
  const updatedAt = Date.parse(conversations[0].updated_at) > Date.parse(latest[0].created_at)
    ? conversations[0].updated_at : latest[0].created_at;
  await db(env, sbFetch,
    `/crm_conversations?id=eq.${conversationId}&or=(last_message_at.is.null,last_message_at.lt.${encodeURIComponent(latest[0].created_at)})`, {
    method:'PATCH', body:JSON.stringify({ last_message_at:latest[0].created_at, updated_at:updatedAt }),
  });
  return { conversationId, inserted:inserted[0] || null };
}

export function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = new TextEncoder().encode(a), right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

export { plain as webhookText };
// POST JSON (objek) ≤ maxBytes → { payload, body } atau { response } yang siap dikembalikan.
export async function readWebhookJson(request, maxBytes = MAX_BODY_BYTES) {
  if (request.method !== 'POST') return { response:plain('Method not allowed', 405) };
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type') || '')) return { response:plain('Unsupported media type', 415) };
  const reader = request.body?.getReader();
  if (!reader) return { response:plain('Invalid body', 400) };
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return { response:plain('Payload too large', 413) }; }
      chunks.push(value);
    }
  } catch { return { response:plain('Invalid body', 400) }; }
  const body = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(body));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { response:plain('Invalid JSON', 400) };
    return { payload, body };
  } catch { return { response:plain('Invalid JSON', 400) }; }
}

// Arsip privat per isi (sha256) — retry webhook yang sama menimpa berkas yang sama.
export async function archiveWebhook(env, prefix, body, status) {
  const digest = await crypto.subtle.digest('SHA-256', body);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  await env.CRM_PRIVATE_BUCKET.put(`${prefix}${hash}.json`, body, {
    httpMetadata: { contentType:'application/json' },
    customMetadata: { received_at:new Date().toISOString(), status },
  });
}

export async function handleCrmKirimiWebhook(request, env, sbFetch, ctx = null, fetchImpl = fetch) {
  const token = String(env.CRM_KIRIMI_WEBHOOK_PATH_TOKEN || '');
  if (env.CRM_KIRIMI_PILOT_ENABLED !== 'true' || token.length < 32 || !env.CRM_PRIVATE_BUCKET) return plain('Webhook belum siap', 503);
  const supplied = new URL(request.url).pathname.slice('/crm/kirimi-webhook/'.length);
  if (!equalSecret(supplied, token)) return plain('Not found', 404);
  const read = await readWebhookJson(request);
  if (read.response) return read.response;
  const { payload, body } = read;
  try { await archiveWebhook(env, PREFIX, body, 'quarantined'); }
  catch { return plain('Storage unavailable', 503); }
  const message = testInboundMessage(payload, env);
  const status = message ? null : testStatusEvent(payload, env);
  const shape = message || status ? null : kirimiEventShape(payload, env);
  if (shape && typeof sbFetch === 'function' && ctx?.waitUntil)
    ctx.waitUntil(db(env, sbFetch, '/crm_audit', { method:'POST', body:JSON.stringify({ actor_id:null, action:'kirimi_event_shape',
      entity_type:'channel', entity_id:null, details:shape }) }).catch(() => {}));
  if ((message || status) && typeof sbFetch !== 'function') return plain('CRM database unavailable', 503);
  if (status) {
    try { await applyStatus(env, sbFetch, status); }
    catch { return plain('CRM database unavailable', 503); }
  }
  if (message) {
    let stored;
    try { stored = await ingestKirimiMessage(env, sbFetch, message); }
    catch { return plain('CRM database unavailable', 503); }
    // Pesan baru (bukan duplikat retry): buka lagi chat, tugaskan, beri tahu, simpan
    // media — sesudah respons, supaya Kirimi tidak menunggu dan tidak mengulang kirim.
    if (stored.inserted && ctx?.waitUntil) {
      ctx.waitUntil(onInbound({ env, sbFetch, conversationId:stored.conversationId, messageAt:stored.inserted.created_at }));
      if (message.media) ctx.waitUntil(attachInboundMedia(env, sbFetch, stored.conversationId, stored.inserted.id, message.media, fetchImpl));
      if (message.name) ctx.waitUntil(rememberWaName(env, sbFetch, stored.conversationId, message.name));
    }
  }
  return plain('OK', 200);
}
