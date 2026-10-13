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

export const DUALHOOK_API = 'https://api.dualhook.com/v25.0';
const PHONE = /^62\d{8,13}$/;
const META_ID = /^\d{5,30}$/;
const WAMID = /^wamid\.[A-Za-z0-9+/=_-]{10,200}$/;
const MEDIA_ID = /^\d{5,40}$/;
export const QUARANTINE = 'crm-webhooks/quarantine/';
export const PENDING = 'crm-webhooks/meta/pending/';
const MEDIA_TYPES = new Set(['image','video','audio','document','sticker']);
const TYPE_LABEL = { location:'Lokasi', contacts:'Kontak', interactive:'Jawaban tombol', button:'Jawaban tombol',
  reaction:'Reaksi', order:'Pesanan katalog', unsupported:'Pesan jenis baru' };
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
  const seconds = media ? 30 : 20;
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

// Media lewat Runtime API (URL CDN Meta tidak pernah dibuka langsung). Tanpa kunci = penanda saja.
const mediaJob = (env, sbFetch, stored, content, providerPayload, fetchImpl) => {
  if (!content.media || !stored.inserted || !apiKey(env)) return null;
  return attachInboundMedia(env, sbFetch, stored.conversationId, stored.inserted.id, {
    url:`${DUALHOOK_API}/${content.media.id}/content`, headers:{ Authorization:`Bearer ${apiKey(env)}` },
    type:content.media.type, fileName:content.media.fileName, anyDocument:true }, fetchImpl, providerPayload);
};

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
      } else {
        pending.add(change.field);
      }
    }
  }
  return { pending:[...pending] };
}
