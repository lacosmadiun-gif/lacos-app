// Dualhook's standard Embedded Signup uses Meta's app. Meta signs POST events
// with Dualhook's app secret, which is not available to this Worker. The random
// callback path is therefore a bearer secret.
// Every valid envelope is first stored in private R2 quarantine (so the one-time
// history/contact sync can never be lost), then — once dualhookInboundReady (switch +
// WABA/phone IDs + office number) — processed into the Inbox after the response
// (dualhook.js). Processed → quarantine copy deleted; fields not imported yet (history,
// smb_app_state_sync, account events) → kept under meta/pending/<field>/. A failure
// leaves the object in quarantine; later webhooks drain a few at a time, and admins can
// drain more via POST /crm/channel/replay.
import { dualhookInboundReady, processMetaPayload, QUARANTINE, PENDING } from './dualhook.js';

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

export function validEnvelope(payload, env) {
  if (!payload || payload.object !== 'whatsapp_business_account' ||
      !Array.isArray(payload.entry) || payload.entry.length === 0) return false;
  return payload.entry.every(entry => {
    if (typeof entry.id !== 'string' || !/^\d{5,30}$/.test(entry.id) ||
        !Array.isArray(entry.changes) || entry.changes.length === 0) return false;
    if (env.CRM_WABA_ID && entry.id !== env.CRM_WABA_ID) return false;
    return entry.changes.every(change => {
      if (typeof change.field !== 'string' || !/^[a-z_]{1,64}$/.test(change.field) ||
          !change.value || typeof change.value !== 'object' || Array.isArray(change.value)) return false;
      // These message-path fields carry metadata.phone_number_id. Management
      // fields can have a different schema and must not be rejected for that.
      if (env.CRM_PHONE_NUMBER_ID && ['messages', 'history', 'message_echoes', 'smb_message_echoes'].includes(change.field)) {
        return change.value.metadata?.phone_number_id === env.CRM_PHONE_NUMBER_ID;
      }
      return true;
    });
  });
}

const hexOf = async (body) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');

// One stored envelope → CRM. DB failure throws and leaves it in quarantine.
export async function settleWebhook(env, sbFetch, key, body, payload, { fetchImpl = fetch } = {}) {
  const jobs = [];
  const later = (job) => { if (job) jobs.push(Promise.resolve(job).catch(e => console.warn('[dualhook] lanjutan gagal', String(e?.message || e).slice(0,160)))); };
  const { pending } = await processMetaPayload(env, sbFetch, payload, { later, fetchImpl });
  if (pending.length) await env.CRM_PRIVATE_BUCKET.put(`${PENDING}${pending.sort().join('+').slice(0,120)}/${key.split('/').pop()}`, body, {
    httpMetadata:{ contentType:'application/json' }, customMetadata:{ received_at:new Date().toISOString(), status:'pending' } });
  await env.CRM_PRIVATE_BUCKET.delete(key);
  await Promise.all(jobs);
  return { pending };
}

// Older quarantined envelopes (missed while the switch was off, or a failed attempt).
// Envelopes that no longer match the configured WABA/phone are moved to pending/invalid/.
export async function drainQuarantine(env, sbFetch, { limit = DRAIN_PER_WEBHOOK, skip = null, fetchImpl = fetch } = {}) {
  const listed = await env.CRM_PRIVATE_BUCKET.list({ prefix:RAW_PREFIX, limit:limit + 1 });
  const result = { done:0, failed:0, invalid:0, more:false };
  for (const item of listed.objects || []) {
    if (item.key === skip) continue;
    if (result.done + result.failed + result.invalid >= limit) { result.more = true; break; }
    const object = await env.CRM_PRIVATE_BUCKET.get(item.key);
    if (!object) continue;
    const body = new Uint8Array(await object.arrayBuffer());
    if (body.byteLength > DRAIN_MAX_BYTES) {
      await env.CRM_PRIVATE_BUCKET.put(`${PENDING}large/${item.key.split('/').pop()}`, body, { httpMetadata:{ contentType:'application/json' } });
      await env.CRM_PRIVATE_BUCKET.delete(item.key);
      result.invalid += 1;
      continue;
    }
    let payload = null;
    try { payload = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(body)); } catch { /* invalid below */ }
    if (!validEnvelope(payload, env)) {
      await env.CRM_PRIVATE_BUCKET.put(`${PENDING}invalid/${item.key.split('/').pop()}`, body, { httpMetadata:{ contentType:'application/json' } });
      await env.CRM_PRIVATE_BUCKET.delete(item.key);
      result.invalid += 1;
      continue;
    }
    try { await settleWebhook(env, sbFetch, item.key, body, payload, { fetchImpl }); result.done += 1; }
    catch { result.failed += 1; }
  }
  if (listed.truncated) result.more = true;
  return result;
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
  if (!validEnvelope(payload, env)) return plain('Invalid webhook', 403);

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
      await drainQuarantine(env, sbFetch, { skip:key, fetchImpl }).catch(() => {});
    })());
  }
  return plain('OK', 200);
}
