// Dualhook's standard Embedded Signup uses Meta's app. Meta signs POST events
// with Dualhook's app secret, which is not available to this Worker. The random
// callback path is therefore a bearer secret.
// Every valid envelope is first stored in private R2 quarantine (so the one-time
// history/contact sync can never be lost), then — once dualhookInboundReady (switch +
// WABA/phone IDs + office number) — processed into the Inbox after the response
// (dualhook.js). Processed → quarantine copy deleted; fields not processed (account and
// template events) → kept under meta/pending/<field>/. A failure leaves the object in
// quarantine; later webhooks drain a few at a time, and admins can drain more — including
// large history chunks and envelopes once stored as invalid — via POST /crm/channel/replay.
import { dualhookInboundReady, dualhookReady, processMetaPayload, QUARANTINE, PENDING } from './dualhook.js';

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const RAW_PREFIX = QUARANTINE;
const DRAIN_PER_WEBHOOK = 3;
// Pesan & status Meta berukuran beberapa KB; potongan riwayat bisa megabyte. Yang besar
// dipindah ke pending/large/ tanpa di-parse, supaya batas CPU paket gratis (10 ms) tidak
// membunuh putaran yang sama berulang-ulang dan menyumbat antrean.
const DRAIN_MAX_BYTES = 512 * 1024;

function plain(message, status) {
  return new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] || 0) ^ (right[i] || 0);
  }
  return diff === 0;
}

async function readBoundedBody(request) {
  const length = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

// Struktur Cloud API yang sah (tanpa melihat id) …
export function envelopeShape(payload) {
  if (!payload || payload.object !== 'whatsapp_business_account' ||
      !Array.isArray(payload.entry) || payload.entry.length === 0) return false;
  return payload.entry.every(entry => typeof entry.id === 'string' && /^\d{5,30}$/.test(entry.id) &&
    Array.isArray(entry.changes) && entry.changes.length > 0 &&
    entry.changes.every(change => typeof change.field === 'string' && /^[a-z_]{1,64}$/.test(change.field) &&
      change.value && typeof change.value === 'object' && !Array.isArray(change.value)));
}
// … dan milik WABA/nomor yang dikonfigurasi. These message-path fields carry
// metadata.phone_number_id; management fields can have a different schema.
export function envelopeIdentity(payload, env) {
  return payload.entry.every(entry => (!env.CRM_WABA_ID || entry.id === env.CRM_WABA_ID) &&
    entry.changes.every(change => !env.CRM_PHONE_NUMBER_ID ||
      !['messages', 'history', 'message_echoes', 'smb_message_echoes'].includes(change.field) ||
      change.value.metadata?.phone_number_id === env.CRM_PHONE_NUMBER_ID));
}
export const validEnvelope = (payload, env) => envelopeShape(payload) && envelopeIdentity(payload, env);

const hexOf = async (body) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');

// One stored envelope → CRM. DB failure throws and leaves it in quarantine.
export async function settleWebhook(env, sbFetch, key, body, payload, { fetchImpl = fetch } = {}) {
  const jobs = [];
  const later = (job) => { if (job) jobs.push(Promise.resolve(job).catch(e => console.warn('[dualhook] lanjutan gagal', String(e?.message || e).slice(0,160)))); };
  const { pending } = await processMetaPayload(env, sbFetch, payload, { later, fetchImpl });
  const target = pending.length ? `${PENDING}${pending.sort().join('+').slice(0,120)}/${key.split('/').pop()}` : null;
  // Sumbernya bisa sudah di pending/ (penguras riwayat): jangan menghapus berkas yang sama.
  if (target && target !== key) await env.CRM_PRIVATE_BUCKET.put(target, body, {
    httpMetadata:{ contentType:'application/json' }, customMetadata:{ received_at:new Date().toISOString(), status:'pending' } });
  if (target !== key) await env.CRM_PRIVATE_BUCKET.delete(key);
  await Promise.all(jobs);
  return { pending };
}

// Yang dikuras tiap webhook: karantina + riwayat/kontak yang menunggu sejak sebelum impornya ada.
export const DRAIN_PREFIXES = [RAW_PREFIX, `${PENDING}history`, `${PENDING}smb_app_state_sync`];
// Admin (POST /crm/channel/replay): ditambah potongan besar & event yang dulu id-nya tidak cocok.
export const REPLAY_PREFIXES = [...DRAIN_PREFIXES, `${PENDING}large/`, `${PENDING}invalid/`];
const REPLAY_MAX_BYTES = 8 * 1024 * 1024;

// Envelope lama (diterima saat saklar mati, gagal diproses, atau menunggu impor riwayat).
// Id yang tidak cocok → pending/invalid/; terlalu besar untuk putaran webhook → pending/large/.
export async function drainQuarantine(env, sbFetch, { limit = DRAIN_PER_WEBHOOK, skip = null, fetchImpl = fetch,
  prefixes = [RAW_PREFIX], maxBytes = DRAIN_MAX_BYTES } = {}) {
  const result = { done:0, failed:0, invalid:0, more:false };
  // Potongan > 512 KB (hanya lewat replay admin): satu per panggilan — tombol mengulang sendiri.
  let heavy = false;
  const busy = () => heavy || result.done + result.failed + result.invalid >= limit;
  const move = async (from, to, body) => {
    if (from === to) return;
    await env.CRM_PRIVATE_BUCKET.put(to, body, { httpMetadata:{ contentType:'application/json' } });
    await env.CRM_PRIVATE_BUCKET.delete(from);
  };
  for (const prefix of prefixes) {
    const listed = await env.CRM_PRIVATE_BUCKET.list({ prefix, limit:limit + 1 });
    for (const item of listed.objects || []) {
      if (item.key === skip) continue;
      if (busy()) { result.more = true; break; }
      const object = await env.CRM_PRIVATE_BUCKET.get(item.key);
      if (!object) continue;
      const body = new Uint8Array(await object.arrayBuffer());
      const name = item.key.split('/').pop();
      if (body.byteLength > maxBytes) {
        await move(item.key, `${PENDING}large/${name}`, body);   // sudah di large/ → tetap di tempat
        result.invalid += 1;
        continue;
      }
      let payload = null;
      try { payload = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(body)); } catch { /* invalid below */ }
      if (!validEnvelope(payload, env)) {
        await move(item.key, `${PENDING}invalid/${name}`, body);
        result.invalid += 1;
        continue;
      }
      heavy = body.byteLength > DRAIN_MAX_BYTES;
      try { await settleWebhook(env, sbFetch, item.key, body, payload, { fetchImpl }); result.done += 1; }
      catch { result.failed += 1; }
    }
    if (listed.truncated) result.more = true;
    if (busy()) { if (prefix !== prefixes[prefixes.length - 1]) result.more = true; break; }
  }
  return result;
}
export const replayStored = (env, sbFetch, { limit = 5, fetchImpl = fetch } = {}) =>
  drainQuarantine(env, sbFetch, { limit, fetchImpl, prefixes:REPLAY_PREFIXES, maxBytes:REPLAY_MAX_BYTES });

// Untuk admin (GET /crm/channel/status): secret mana yang belum lengkap, isi karantina &
// pending, dan id WABA/nomor yang benar-benar dikirim Meta (dari event terbaru; bukan rahasia).
const SECRET_CHECKS = {
  CRM_DUALHOOK_ENABLED:(v) => v === 'true', CRM_WABA_ID:(v) => /^\d{5,30}$/.test(v), CRM_PHONE_NUMBER_ID:(v) => /^\d{5,30}$/.test(v),
  CRM_WHATSAPP_PRODUCTION_NUMBER:(v) => /^62\d{8,13}$/.test(v), CRM_DUALHOOK_API_KEY:(v) => /^dh_live_\S{8,}$/.test(v.trim()),
  APP_SECRET:(v) => v.length > 0, CRM_WEBHOOK_PATH_TOKEN:(v) => v.length >= 32, CRM_WEBHOOK_VERIFY_TOKEN:(v) => v.length >= 16 };
export async function channelStatus(env) {
  const missing = Object.keys(SECRET_CHECKS).filter(k => !SECRET_CHECKS[k](String(env?.[k] ?? '')));
  const storage = {};
  let newestKey = null, newestAt = '';
  for (const prefix of [RAW_PREFIX, PENDING]) {
    let cursor;
    for (let page = 0; page < 3; page++) {
      const listed = await env.CRM_PRIVATE_BUCKET.list({ prefix, limit:1000, ...(cursor ? { cursor } : {}) });
      for (const o of listed.objects || []) {
        const group = prefix === RAW_PREFIX ? 'quarantine' : `pending/${o.key.slice(PENDING.length).split('/')[0]}`;
        const at = o.uploaded ? new Date(o.uploaded).toISOString() : null;
        const g = storage[group] ||= { count:0, newest:null };
        g.count += 1;
        if (at && (!g.newest || at > g.newest)) g.newest = at;
        if (at && at > newestAt) { newestAt = at; newestKey = o.key; }
      }
      if (!listed.truncated) break;
      cursor = listed.cursor;
    }
  }
  let seen = null;
  const object = newestKey ? await env.CRM_PRIVATE_BUCKET.get(newestKey) : null;
  if (object) {
    try {
      const p = JSON.parse(new TextDecoder().decode(await object.arrayBuffer()));
      const change = p.entry?.[0]?.changes?.find(c => c?.value?.metadata) || p.entry?.[0]?.changes?.[0];
      seen = { at:newestAt, field:change?.field || null, waba_id:p.entry?.[0]?.id || null, phone_number_id:change?.value?.metadata?.phone_number_id || null };
    } catch { /* bukan JSON Meta */ }
  }
  return { inbound_ready:dualhookInboundReady(env), send_ready:dualhookReady(env), missing, storage, seen,
    ids_match:seen ? seen.waba_id === env.CRM_WABA_ID && (!seen.phone_number_id || seen.phone_number_id === env.CRM_PHONE_NUMBER_ID) : null };
}

export async function handleCrmDualhookWebhook(request, env, sbFetch = null, ctx = null, { fetchImpl = fetch } = {}) {
  const secret = String(env.CRM_WEBHOOK_PATH_TOKEN || '');
  const verifyToken = String(env.CRM_WEBHOOK_VERIFY_TOKEN || '');
  if (secret.length < 32 || verifyToken.length < 16 || !env.CRM_PRIVATE_BUCKET) {
    return plain('Webhook belum siap', 503);
  }
  const url = new URL(request.url);
  const suppliedPath = url.pathname.slice('/crm/webhook/'.length);
  if (!equalSecret(suppliedPath, secret)) return plain('Not found', 404);

  if (request.method === 'GET') {
    const challenge = url.searchParams.get('hub.challenge');
    if (url.searchParams.get('hub.mode') !== 'subscribe' ||
        !equalSecret(url.searchParams.get('hub.verify_token'), verifyToken) ||
        !challenge || challenge.length > 256) return plain('Forbidden', 403);
    return plain(challenge, 200);
  }
  if (request.method !== 'POST') return plain('Method not allowed', 405);
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type') || '')) {
    return plain('Unsupported media type', 415);
  }
  let body;
  try { body = await readBoundedBody(request); }
  catch { return plain('Invalid body', 400); }
  if (body === null) return plain('Payload too large', 413);
  let payload;
  try { payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); }
  catch { return plain('Invalid JSON', 400); }

  // Dualhook's synthetic ping is not a Meta webhook and contains no customer
  // data. It proves connectivity, but does not prove Meta routing or trust.
  if (request.headers.get('X-Dualhook-Event') === 'test_ping' &&
      payload?.event === 'dualhook.test_ping' && payload?.source === 'dualhook.com') {
    return plain('OK', 200);
  }
  if (!envelopeShape(payload)) return plain('Invalid webhook', 403);
  // Id WABA/nomor tidak cocok dengan secret (mis. salah ketik saat pindah provider):
  // disimpan di pending/invalid/ — tidak masuk Inbox, tapi juga tidak hilang. Dulu 403,
  // dan event yang ditolak terlalu lama dibuang Meta. /crm/channel/status menunjukkan id-nya.
  if (!envelopeIdentity(payload, env)) {
    try {
      await env.CRM_PRIVATE_BUCKET.put(`${PENDING}invalid/${await hexOf(body)}.json`, body, {
        httpMetadata:{ contentType:'application/json' }, customMetadata:{ received_at:new Date().toISOString(), status:'identity_mismatch' } });
    } catch { return plain('Storage unavailable', 503); }
    return plain('OK (id WABA/nomor tidak cocok; disimpan, tidak diproses)', 200);
  }

  // The first Coexistence history/contact sync is one-time. Persist before
  // acknowledging, so storage failures cause Meta to retry rather than lose it.
  // Hashing the exact body makes retries idempotent without reading message text.
  let key;
  try {
    key = `${RAW_PREFIX}${await hexOf(body)}.json`;
    await env.CRM_PRIVATE_BUCKET.put(key, body, {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: { received_at: new Date().toISOString(), status: 'quarantined' },
    });
  } catch {
    return plain('Storage unavailable', 503);
  }
  // Inbox after the response: Meta only needs to know the payload is safe.
  if (dualhookInboundReady(env) && typeof sbFetch === 'function' && ctx?.waitUntil) {
    ctx.waitUntil((async () => {
      try { await settleWebhook(env, sbFetch, key, body, payload, { fetchImpl }); }
      catch (e) { console.warn('[dualhook] tertahan di karantina', String(e?.message || e).slice(0,160)); return; }
      await drainQuarantine(env, sbFetch, { skip:key, fetchImpl, prefixes:DRAIN_PREFIXES }).catch(() => {});
    })());
  }
  return plain('OK', 200);
}
