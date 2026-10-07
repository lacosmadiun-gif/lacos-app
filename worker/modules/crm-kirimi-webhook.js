// Kirimi's public docs do not specify an event signature or stable payload
// schema. A high-entropy callback path is a bearer secret. Until a real test
// payload is verified, all events are private quarantine data, never Inbox data.
const MAX_BODY_BYTES = 256 * 1024;
const PREFIX = 'crm-webhooks/kirimi-quarantine/';
const plain = (message, status) => new Response(message, { status, headers: { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store' } });

function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = new TextEncoder().encode(a), right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

export async function handleCrmKirimiWebhook(request, env) {
  const token = String(env.CRM_KIRIMI_WEBHOOK_PATH_TOKEN || '');
  if (env.CRM_KIRIMI_PILOT_ENABLED !== 'true' || token.length < 32 || !env.CRM_PRIVATE_BUCKET) return plain('Webhook belum siap', 503);
  const supplied = new URL(request.url).pathname.slice('/crm/kirimi-webhook/'.length);
  if (!equalSecret(supplied, token)) return plain('Not found', 404);
  if (request.method !== 'POST') return plain('Method not allowed', 405);
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type') || '')) return plain('Unsupported media type', 415);
  const reader = request.body?.getReader();
  if (!reader) return plain('Invalid body', 400);
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) { await reader.cancel(); return plain('Payload too large', 413); }
      chunks.push(value);
    }
  } catch { return plain('Invalid body', 400); }
  const body = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(body));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return plain('Invalid JSON', 400);
  } catch { return plain('Invalid JSON', 400); }
  try {
    const digest = await crypto.subtle.digest('SHA-256', body);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    await env.CRM_PRIVATE_BUCKET.put(`${PREFIX}${hash}.json`, body, {
      httpMetadata: { contentType:'application/json' },
      customMetadata: { received_at:new Date().toISOString(), status:'quarantined' },
    });
  } catch { return plain('Storage unavailable', 503); }
  return plain('OK', 200);
}
