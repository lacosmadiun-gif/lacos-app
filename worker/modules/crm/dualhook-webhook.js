// Dualhook's standard Embedded Signup uses Meta's app. Meta signs POST events
// with Dualhook's app secret, which is not available to this Worker. The random
// callback path is therefore a bearer secret; until WABA/phone IDs are known,
// payloads are only quarantined in private R2 and never shown in the Inbox.
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const RAW_PREFIX = 'crm-webhooks/quarantine/';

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

function validEnvelope(payload, env) {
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

export async function handleCrmDualhookWebhook(request, env) {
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
  try {
    const digest = await crypto.subtle.digest('SHA-256', body);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    await env.CRM_PRIVATE_BUCKET.put(`${RAW_PREFIX}${hash}.json`, body, {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: { received_at: new Date().toISOString(), status: 'quarantined' },
    });
  } catch {
    return plain('Storage unavailable', 503);
  }
  return plain('OK', 200);
}
