// Nomor kantor lewat Dualhook (WABA Coexistence, sejak 2026-10-13; menggantikan Kirimi).
// Dualhook hanya lapisan konfigurasi: Meta mengirim webhook LANGSUNG ke Worker
// (Webhook Override → /crm/webhook/<token>, dualhook-webhook.js) dalam format Cloud API
// asli, termasuk yang tidak diteruskan Kirimi:
//   messages            → pesan pelanggan (+ contacts = nama profil) dan status pesan CRM
//   smb_message_echoes  → pesan yang diketik CS di WA Business HP kantor (keluar)
//   history / smb_app_state_sync → riwayat ≤ 180 hari & kontak HP (sekali, saat sambung;
//                                   disimpan di R2 pending/ sampai impornya dibangun)
// Kirim & unduh media lewat Runtime API Dualhook (Graph-compatible, kunci dh_live_
// yang terikat ke satu nomor): https://api.dualhook.com/v25.0/…
import { KirimiSendError } from './kirimi-pilot.js';
import { attachInboundMedia, rememberWaName, ACK_STATUS, ALLOWED_FROM } from './kirimi-webhook.js';
import { onInbound } from './inbound.js';
import { notifyWabaAdmins } from './kirimi-waba-webhook.js';
import { normalizeWhatsapp } from '../whatsapp-phone.js';

export const DUALHOOK_API = 'https://api.dualhook.com/v25.0';
const PHONE = /^62\d{8,13}$/;
const META_ID = /^\d{5,30}$/;
const WAMID = /^wamid\.[A-Za-z0-9+/=_-]{10,200}$/;
const MEDIA_ID = /^\d{5,40}$/;
export const QUARANTINE = 'crm-webhooks/quarantine/';
export const PENDING = 'crm-webhooks/meta/pending/';
const MEDIA_TYPES = new Set(['image','video','audio','document','sticker']);
const TYPE_LABEL = { location:'Lokasi', contacts:'Kontak', interactive:'Jawaban tombol', button:'Jawaban tombol',
  reaction:'Reaksi', order:'Pesanan katalog', unsupported:'Pesan jenis baru', media_placeholder:'Media' };
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';

// Terima pesan ke Inbox: saklar + id nomor & WABA (penyaring envelope) + nomor kantor
// (arah echo). Kirim & unduh media: ditambah kunci Runtime API dan APP_SECRET (link media).
export function dualhookInboundReady(env) {
  return env?.CRM_DUALHOOK_ENABLED === 'true' && META_ID.test(String(env.CRM_WABA_ID || '')) &&
    META_ID.test(String(env.CRM_PHONE_NUMBER_ID || '')) && PHONE.test(String(env.CRM_WHATSAPP_PRODUCTION_NUMBER || ''));
}
const apiKey = (env) => String(env?.CRM_DUALHOOK_API_KEY || '').trim();
export const dualhookReady = (env) => dualhookInboundReady(env) && /^dh_live_\S{8,}$/.test(apiKey(env)) && Boolean(env.APP_SECRET);
export const dualhookProviderId = (wamid) => WAMID.test(String(wamid || '')) ? `wa:${wamid}` : null;

export const dualhookKey = apiKey;

// ── Kirim ────────────────────────────────────────────────────────────────
// message: { text } atau { media:{ url, type:'image'|'document', filename }, text = caption }.
// Sama dengan Kirimi: 4xx = pasti ditolak (tidak terkirim); 5xx/timeout = belum pasti.
export async function sendDualhookReply(env, to, { text = '', media = null } = {}, { fetchImpl = fetch } = {}) {
  if (!dualhookReady(env)) throw new Error('Kanal WhatsApp belum siap');
  if (!PHONE.test(String(to || '')) || to === env.CRM_WHATSAPP_PRODUCTION_NUMBER) throw new Error('Nomor tujuan tidak valid');
  const body = String(text || '').trim();
  if (media) {
    if (!['image','document'].includes(media.type) || !/^https:\/\//.test(String(media.url || ''))) throw new Error('Lampiran tidak valid');
    if (body.length > 1024) throw new Error('Keterangan lampiran maksimal 1024 karakter');
  } else if (!body || body.length > 4096) throw new Error('Pesan wajib 1–4096 karakter');
  const message = media
    ? { type:media.type, [media.type]:{ link:media.url, ...(body ? { caption:body } : {}), ...(media.type === 'document' ? { filename:media.filename } : {}) } }
    : { type:'text', text:{ body, preview_url:false } };
  return postMessage(env, to, message, media ? 30 : 20, fetchImpl);
}

// Template yang disetujui Meta — satu-satunya pesan yang boleh dikirim di luar jendela 24 jam.
// template: { name, language:{ code }, components? } (disusun wa-templates.js buildTemplateMessage).
// Berbayar per pesan terkirim (tarif Meta), ditagih ke metode pembayaran akun WhatsApp kantor.
export async function sendDualhookTemplate(env, to, template, { fetchImpl = fetch } = {}) {
  if (!dualhookReady(env)) throw new Error('Kanal WhatsApp belum siap');
  if (!PHONE.test(String(to || '')) || to === env.CRM_WHATSAPP_PRODUCTION_NUMBER) throw new Error('Nomor tujuan tidak valid');
  if (!/^[a-z0-9_]{1,512}$/.test(String(template?.name || '')) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(String(template?.language?.code || '')))
    throw new Error('Template tidak valid');
  return postMessage(env, to, { type:'template', template }, 20, fetchImpl);
}

async function postMessage(env, to, message, seconds, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), seconds * 1000);
  let response, result;
  try {
    response = await fetchImpl(`${DUALHOOK_API}/${env.CRM_PHONE_NUMBER_ID}/messages`, { method:'POST', signal:controller.signal,
      headers:{ Authorization:`Bearer ${apiKey(env)}`, 'Content-Type':'application/json' },
      body:JSON.stringify({ messaging_product:'whatsapp', recipient_type:'individual', to, ...message }) });
    result = await response.json().catch(() => null);
  } catch (e) {
    throw new KirimiSendError(true, e?.name === 'AbortError' ? `tidak ada jawaban dalam ${seconds} detik` : 'jaringan ke Dualhook gagal');
  } finally {
    clearTimeout(timer);
  }
  const wamid = result?.messages?.[0]?.id;
  if (response.ok && WAMID.test(String(wamid || ''))) return { wamid };
  const e = result?.error;
  const reason = [clean(e?.error_data?.details || e?.message || '', 160), e?.code ? `kode ${e.code}` : '', `HTTP ${response.status}`].filter(Boolean).join(' · ');
  throw new KirimiSendError(response.status >= 500 || response.ok, reason);
}

// ── Payload Meta → baris CRM ─────────────────────────────────────────────
const isoAt = (ts) => { const n = Number(ts); return Number.isFinite(n) && n > 1e9 ? new Date(n * 1000).toISOString() : null; };

// Isi satu pesan Cloud API (masuk, echo, riwayat) → { kind, body, payload, media? }.
export function metaContent(m) {
  const type = clean(m?.type, 30).toLowerCase();
  if (type === 'text') return { kind:'text', body:clean(m.text?.body, 4096) || '(pesan kosong)', payload:{} };
  if (MEDIA_TYPES.has(type)) {
    const part = m[type] || {};
    const mediaType = type === 'audio' && part.voice ? 'voice' : type;
    const caption = clean(part.caption, 1024);
    return { kind:'media', body:caption || null, payload:{ media_type:mediaType },
      media:MEDIA_ID.test(String(part.id || '')) ? { id:part.id, type, fileName:clean(part.filename, 180) || `whatsapp-${part.id}` } : null };
  }
  let detail = '';
  if (type === 'location') {
    const l = m.location || {}, at = Number.isFinite(l.latitude) && Number.isFinite(l.longitude) ? `https://maps.google.com/?q=${l.latitude},${l.longitude}` : '';
    detail = [clean(l.name, 120), clean(l.address, 200), at].filter(Boolean).join(' · ');
  } else if (type === 'contacts') {
    detail = (Array.isArray(m.contacts) ? m.contacts : []).slice(0, 5)
      .map(c => [clean(c?.name?.formatted_name, 80), ...(Array.isArray(c?.phones) ? c.phones.slice(0, 2).map(p => clean(p?.phone || p?.wa_id, 30)) : [])].filter(Boolean).join(' ')).join('; ');
  } else if (type === 'interactive') detail = clean(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title, 200);
  else if (type === 'button') detail = clean(m.button?.text, 200);
  else if (type === 'reaction') detail = clean(m.reaction?.emoji, 16) || 'dihapus';
  const label = TYPE_LABEL[type] || `Pesan ${type || 'tanpa jenis'}`;
  return { kind:'text', body:detail ? `[${label}] ${detail}` : `[${label} — buka WhatsApp di HP untuk melihat]`, payload:{ wa_type:type || null } };
}

async function db(env, sbFetch, path, options) {
  const result = await sbFetch(env, path, options);
  if (!result.ok || !Array.isArray(result.data)) throw new Error('CRM database unavailable');
  return result.data;
}

// Satu pesan (masuk/keluar) ke chat nomornya, idempoten lewat provider_message_id.
// created_at = waktu WhatsApp, supaya replay yang terlambat tetap di urutan yang benar.
export async function storeWaMessage(env, sbFetch, m) {
  await db(env, sbFetch, '/crm_conversations?on_conflict=phone_norm', { method:'POST',
    headers:{ Prefer:'resolution=ignore-duplicates,return=representation' }, body:JSON.stringify({ phone_norm:m.phone }) });
  const [conv] = await db(env, sbFetch, `/crm_conversations?phone_norm=eq.${m.phone}&select=id,updated_at&limit=1`);
  if (!conv?.id) throw new Error('CRM conversation missing');
  const inserted = await db(env, sbFetch, '/crm_messages?on_conflict=provider_message_id', { method:'POST',
    headers:{ Prefer:'resolution=ignore-duplicates,return=representation' },
    body:JSON.stringify({ conversation_id:conv.id, provider_message_id:m.providerId, direction:m.direction, kind:m.kind, body:m.body,
      status:m.direction === 'inbound' ? 'received' : 'sent', provider_payload:m.providerPayload, ...(m.createdAt ? { created_at:m.createdAt } : {}) }) });
  const at = inserted[0]?.created_at || m.createdAt;
  if (at) await db(env, sbFetch, `/crm_conversations?id=eq.${conv.id}&or=(last_message_at.is.null,last_message_at.lt.${encodeURIComponent(at)})`, {
    method:'PATCH', body:JSON.stringify({ last_message_at:at, updated_at:new Date().toISOString() }) });
  return { conversationId:conv.id, inserted:inserted[0] || null };
}

// Status pesan yang dikirim CRM (dan echo HP): hanya naik, dicocokkan lewat wamid.
export async function applyMetaStatus(env, sbFetch, s) {
  const status = s?.status === 'failed' ? 'failed' : ACK_STATUS[String(s?.status || '').toLowerCase()];
  const providerId = dualhookProviderId(s?.id);
  if (!status || !providerId) return false;
  const [row] = await db(env, sbFetch, `/crm_messages?provider_message_id=eq.${encodeURIComponent(providerId)}&direction=eq.outbound&select=id,status,provider_payload&limit=1`);
  if (!row || !ALLOWED_FROM[status].includes(row.status)) return false;
  const update = { status };
  if (status === 'failed') {
    const e = Array.isArray(s.errors) ? s.errors[0] : null;
    update.provider_payload = { ...(row.provider_payload || {}), error:clean(e?.error_data?.details || e?.title || e?.message || 'failed', 160),
      ...(e?.code ? { error_code:clean(String(e.code), 20) } : {}) };
  }
  await db(env, sbFetch, `/crm_messages?id=eq.${row.id}&status=in.(${ALLOWED_FROM[status].join(',')})`, { method:'PATCH', body:JSON.stringify(update) });
  return true;
}

// ── Template: status & kategori dari Meta ────────────────────────────────
// Event manajemen (message_template_status_update, template_category_update) tidak bisa
// di-override; Meta mengirimnya ke Dualhook, yang meneruskannya ke endpoint kita dalam
// envelope Meta yang sama (satu change per request). Status Meta → crm_templates.provider_status.
const TEMPLATE_STATUS = { APPROVED:'approved', PENDING:'pending', IN_APPEAL:'pending', REINSTATED:'approved', UNARCHIVED:'approved',
  REJECTED:'rejected', PAUSED:'paused', DISABLED:'disabled', FLAGGED:'flagged', LOCKED:'locked', ARCHIVED:'archived',
  DELETED:'deleted', PENDING_DELETION:'deleted', LIMIT_EXCEEDED:'limit_exceeded' };
export const templateStatus = (s) => TEMPLATE_STATUS[String(s || '').toUpperCase()] || (clean(String(s || ''), 30).toLowerCase().replace(/[^a-z_]/g, '') || 'unknown');
export const templateCategory = (c) => ({ MARKETING:'marketing', UTILITY:'utility', AUTHENTICATION:'authentication' })[String(c || '').toUpperCase()] || null;
const TEMPLATE_ID = /^\d{5,30}$/;
// Admin perlu tahu sekarang: template baru bisa dipakai, atau berhenti bisa dipakai.
const TEMPLATE_ALERT = { approved:'disetujui Meta — sudah bisa dikirim dari Inbox', rejected:'ditolak Meta', paused:'dijeda Meta (kualitas rendah)',
  disabled:'dinonaktifkan Meta' };

// → { templateId, status?, category?, alert? } untuk satu change, null kalau bukan event template.
export function templateEvent(field, v) {
  const templateId = String(v?.message_template_id ?? '');
  if (!TEMPLATE_ID.test(templateId)) return null;
  const name = clean(v.message_template_name, 120), language = clean(v.message_template_language, 10);
  if (field === 'message_template_status_update') {
    const status = templateStatus(v.event);
    const reason = clean(v.reason, 200);
    const why = reason && reason.toUpperCase() !== 'NONE' ? reason : null;
    return { templateId, name, language, status, reason:why,
      alert:TEMPLATE_ALERT[status] ? { title:`Template WhatsApp ${TEMPLATE_ALERT[status]}`, body:[name, language, why].filter(Boolean).join(' · ') } : null };
  }
  if (field === 'template_category_update') {
    const category = templateCategory(v.new_category);
    return category ? { templateId, name, language, category, alert:null } : null;
  }
  return null;
}

// Template yang belum ada di crm_templates (dibuat sesudah sinkron terakhir) tidak disisipkan
// di sini — event tidak membawa isi template; sinkron berikutnya mengambilnya utuh.
async function applyTemplateEvent(env, sbFetch, ev, at, later) {
  const update = { updated_at:new Date().toISOString(),
    ...(ev.status ? { provider_status:ev.status, provider_reason:ev.reason } : {}), ...(ev.category ? { category:ev.category } : {}) };
  await db(env, sbFetch, `/crm_templates?provider_template_id=eq.${ev.templateId}`, { method:'PATCH', body:JSON.stringify(update) });
  later(db(env, sbFetch, '/crm_audit', { method:'POST', body:JSON.stringify({ actor_id:null, action:'wa_template_event', entity_type:'template', entity_id:null,
    details:{ template_id:ev.templateId, name:ev.name, language:ev.language, ...(ev.status ? { status:ev.status, reason:ev.reason } : { category:ev.category }) } }) }));
  if (ev.alert) later(notifyWabaAdmins(env, sbFetch, { event:`template:${ev.templateId}:${ev.status}`, details:{ datetime_wib:at }, alert:ev.alert }));
}

// Media lewat Runtime API (URL CDN Meta tidak pernah dibuka langsung). Gagal → alasannya
// dicatat di provider_payload.media_error (tanpa kunci: 'no_api_key'), supaya terlihat dari DB.
const mediaJob = (env, sbFetch, stored, content, providerPayload, fetchImpl) => {
  if (!content.media || !stored.inserted) return null;
  const markFailed = (reason) => db(env, sbFetch, `/crm_messages?id=eq.${stored.inserted.id}`, { method:'PATCH',
    body:JSON.stringify({ provider_payload:{ ...providerPayload, media_error:String(reason).slice(0,80) } }) }).catch(() => {});
  if (!apiKey(env)) return markFailed('no_api_key');
  let reason = null;
  return attachInboundMedia(env, sbFetch, stored.conversationId, stored.inserted.id, {
    url:`${DUALHOOK_API}/${content.media.id}/content`, headers:{ Authorization:`Bearer ${apiKey(env)}` },
    type:content.media.type, fileName:content.media.fileName, anyDocument:true, onFail:(r) => { reason = r; } }, fetchImpl, providerPayload)
    .then(att => att?.id ? att : markFailed(reason || 'unknown'));
};

// ── Riwayat (≤ 180 hari, sekali saat sambung) & kontak HP kantor ─────────
const HISTORY_STATUS = { READ:'read', PLAYED:'read', DELIVERED:'delivered', SENT:'sent', ERROR:'failed', FAILED:'failed' };
const IMPORT_BATCH = 500;

// value.history[] → baris untuk crm_import_wa_history. Arah dari pengirim: nomor kantor =
// keluar (diketik di HP, provider 'wa_app'); selain itu masuk ('wa_history' — sengaja bukan
// 'dualhook', supaya pesan lama tidak membuka jendela balas 24 jam). Riwayat yang ditolak
// dibagikan saat sambung → { declined:[kode] }.
export function historyRows(value, office) {
  const rows = [], declined = [];
  for (const chunk of Array.isArray(value?.history) ? value.history : []) {
    if (Array.isArray(chunk?.errors) && chunk.errors.length) { declined.push(...chunk.errors.map(e => clean(String(e?.code ?? e?.title ?? 'error'), 40))); continue; }
    for (const thread of Array.isArray(chunk?.threads) ? chunk.threads : []) {
      const phone = String(thread?.id || '');
      if (!PHONE.test(phone) || phone === office) continue;
      for (const m of Array.isArray(thread.messages) ? thread.messages : []) {
        const wamid = String(m?.id || ''), at = isoAt(m?.timestamp);
        if (!WAMID.test(wamid) || !at) continue;
        const out = String(m.from || '') === office;
        const content = metaContent(m);
        rows.push({ phone, wamid, direction:out ? 'outbound' : 'inbound', kind:content.kind, body:content.body,
          status:out ? (HISTORY_STATUS[String(m.history_context?.status || '').toUpperCase()] || 'sent') : 'received',
          created_at:at, payload:{ provider:out ? 'wa_app' : 'wa_history', history:true, ...content.payload } });
      }
    }
  }
  return { rows, declined };
}

// value.state_sync[] (kontak di HP kantor) → { nomor: nama } untuk chat yang belum bernama.
export function contactNames(value) {
  const names = {};
  for (const item of Array.isArray(value?.state_sync) ? value.state_sync : []) {
    if (item?.type !== 'contact' || item.action === 'remove') continue;
    const phone = normalizeWhatsapp(item.contact?.phone_number);
    const name = clean(item.contact?.full_name || item.contact?.first_name, 80).replace(/\s+/g, ' ');
    if (phone && name) names[phone] = name;
  }
  return names;
}

// User CRM aktif (crm:view / all) = yang diberi penanda dibaca di chat hasil impor.
async function crmReaders(env, sbFetch) {
  const users = await db(env, sbFetch, '/app_users?active=eq.true&select=id,roles(permissions)');
  return users.filter(u => Array.isArray(u.roles?.permissions) && (u.roles.permissions.includes('all') || u.roles.permissions.includes('crm:view'))).map(u => u.id);
}

export async function importWaHistory(env, sbFetch, rows, names = {}) {
  const total = { rows:0, conversations_new:0, messages_inserted:0, names_set:0 };
  const readers = rows.length ? await crmReaders(env, sbFetch) : [];
  const calls = [];
  for (let i = 0; i < rows.length; i += IMPORT_BATCH) calls.push({ p_messages:rows.slice(i, i + IMPORT_BATCH), p_readers:readers, p_names:{} });
  if (Object.keys(names).length) calls.push({ p_messages:[], p_readers:[], p_names:names });
  for (const args of calls) {
    const res = await sbFetch(env, '/rpc/crm_import_wa_history', { method:'POST', body:JSON.stringify(args) });
    if (!res.ok || !res.data || typeof res.data !== 'object') throw new Error('crm_import_wa_history gagal');
    for (const k of Object.keys(total)) total[k] += Number(res.data[k]) || 0;
  }
  return total;
}

// Satu envelope Meta yang sudah lolos validEnvelope. later(job) = sesudah respons.
// → { pending:[field…] }: field yang belum diproses (riwayat, kontak HP, jenis baru) —
// pemanggil menyimpan payload-nya di R2 pending/ untuk impor berikutnya.
export async function processMetaPayload(env, sbFetch, payload, { later = () => {}, fetchImpl = fetch } = {}) {
  const office = env.CRM_WHATSAPP_PRODUCTION_NUMBER;
  const pending = new Set();
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      const v = change.value || {};
      if (change.field === 'messages') {
        const names = new Map((Array.isArray(v.contacts) ? v.contacts : []).map(c => [String(c?.wa_id || ''), clean(c?.profile?.name, 80).replace(/\s+/g, ' ')]));
        for (const m of Array.isArray(v.messages) ? v.messages : []) {
          const providerId = dualhookProviderId(m?.id), phone = String(m?.from || '');
          if (!providerId || !PHONE.test(phone) || phone === office) continue;   // BSUID tanpa nomor, luar negeri, dsb.
          const content = metaContent(m);
          const providerPayload = { provider:'dualhook', ...content.payload };
          const stored = await storeWaMessage(env, sbFetch, { phone, providerId, direction:'inbound', kind:content.kind, body:content.body,
            providerPayload, createdAt:isoAt(m.timestamp) });
          if (!stored.inserted) continue;
          later(onInbound({ env, sbFetch, conversationId:stored.conversationId, messageAt:stored.inserted.created_at }));
          later(mediaJob(env, sbFetch, stored, content, providerPayload, fetchImpl));
          if (names.get(phone)) later(rememberWaName(env, sbFetch, stored.conversationId, names.get(phone)));
        }
        for (const s of Array.isArray(v.statuses) ? v.statuses : []) await applyMetaStatus(env, sbFetch, s);
      } else if (change.field === 'smb_message_echoes') {
        // Diketik di WA Business HP kantor. Pesan keluar → chat otomatis tidak lagi "Perlu dibalas".
        for (const m of Array.isArray(v.message_echoes) ? v.message_echoes : []) {
          const providerId = dualhookProviderId(m?.id), phone = String(m?.to || '');
          if (!providerId || !PHONE.test(phone) || phone === office) continue;
          const type = clean(m.type, 20);
          if (type === 'revoke' || type === 'edit') {
            const original = dualhookProviderId(m[type]?.original_message_id);
            const body = type === 'revoke' ? '(pesan dihapus di HP)' : m.edit?.message ? metaContent(m.edit.message).body : null;
            if (original && body) await db(env, sbFetch, `/crm_messages?provider_message_id=eq.${encodeURIComponent(original)}&direction=eq.outbound`,
              { method:'PATCH', body:JSON.stringify({ body }) });
            continue;
          }
          const content = metaContent(m);
          const providerPayload = { provider:'wa_app', ...content.payload };
          const stored = await storeWaMessage(env, sbFetch, { phone, providerId, direction:'outbound', kind:content.kind, body:content.body,
            providerPayload, createdAt:isoAt(m.timestamp) });
          later(mediaJob(env, sbFetch, stored, content, providerPayload, fetchImpl));
        }
      } else if (change.field === 'message_echoes') {
        // Echo pesan yang dikirim lewat API = pesan CRM sendiri; sudah tercatat saat dikirim.
      } else if (change.field === 'history') {
        // Tanpa onInbound: pesan lama tidak membuka chat, menugaskan, atau memberi tahu.
        const { rows, declined } = historyRows(v, office);
        if (rows.length) await importWaHistory(env, sbFetch, rows);
        if (declined.length) later(db(env, sbFetch, '/crm_audit', { method:'POST', body:JSON.stringify({ actor_id:null,
          action:'wa_history_declined', entity_type:'channel', entity_id:null, details:{ codes:[...new Set(declined)].slice(0,5) } }) }));
      } else if (change.field === 'smb_app_state_sync') {
        const names = contactNames(v);
        if (Object.keys(names).length) await importWaHistory(env, sbFetch, [], names);
      } else if (change.field === 'message_template_status_update' || change.field === 'template_category_update') {
        // Gagal (mis. migrasi template belum diterapkan) → disimpan di pending/, BUKAN dilempar:
        // envelope gagal tetap di karantina dan dicoba ulang tiap webhook, menyumbat antrean.
        // Statusnya tetap terbaca lewat sinkron template berikutnya.
        const ev = templateEvent(change.field, v);
        try { if (ev) await applyTemplateEvent(env, sbFetch, ev, isoAt(entry.time) || new Date().toISOString().slice(0, 16), later); else pending.add(change.field); }
        catch { pending.add(change.field); }
      } else {
        pending.add(change.field);
      }
    }
  }
  return { pending:[...pending] };
}
