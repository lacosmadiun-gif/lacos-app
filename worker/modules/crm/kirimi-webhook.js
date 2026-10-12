// Kirimi's public docs do not specify an event signature. The high-entropy
// callback path is a bearer secret. Only the explicitly allowlisted text event
// from the test device and a listed test number is eligible for Inbox; everything
// is archived privately so unexpected payloads can be reviewed without guessing a schema.
import { kirimiPilotReady, kirimiTestNumbers, kirimiProviderId } from './kirimi-pilot.js';
import { onInbound } from './inbound.js';
const MAX_BODY_BYTES = 256 * 1024;
const PREFIX = 'crm-webhooks/kirimi-quarantine/';
const plain = (message, status) => new Response(message, { status, headers: { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store' } });

function testTextMessage(payload, env) {
  if (!kirimiPilotReady(env) || payload.event !== 'message' ||
      payload.deviceId !== env.CRM_KIRIMI_DEVICE_ID ||
      !kirimiTestNumbers(env).includes(payload.from) ||
      payload.isFromGroup !== false || payload.isFromMe !== false ||
      payload.messageType !== 'text' || payload.mediaUrl !== '') return null;
  if (typeof payload.msgId !== 'string' || !/^[A-Za-z0-9_-]{8,160}$/.test(payload.msgId)) return null;
  if (typeof payload.message !== 'string' || !payload.message.trim() || payload.message.length > 4096) return null;
  return { phone:payload.from, providerId:kirimiProviderId(env, payload.msgId), body:payload.message.trim() };
}

async function db(env, sbFetch, path, options) {
  const result = await sbFetch(env, path, options);
  if (!result.ok || !Array.isArray(result.data)) throw new Error('CRM database unavailable');
  return result.data;
}

async function ingestTestText(env, sbFetch, message) {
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
      direction:'inbound', kind:'text', body:message.body, status:'received',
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

function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = new TextEncoder().encode(a), right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

export async function handleCrmKirimiWebhook(request, env, sbFetch, ctx = null) {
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
  let payload;
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(body));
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
  const message = testTextMessage(payload, env);
  if (message) {
    if (typeof sbFetch !== 'function') return plain('CRM database unavailable', 503);
    let stored;
    try { stored = await ingestTestText(env, sbFetch, message); }
    catch { return plain('CRM database unavailable', 503); }
    // Pesan baru (bukan duplikat retry): buka lagi chat, tugaskan, beri tahu —
    // sesudah respons, supaya Kirimi tidak menunggu dan tidak mengulang kirim.
    if (stored.inserted && ctx?.waitUntil)
      ctx.waitUntil(onInbound({ env, sbFetch, conversationId:stored.conversationId, messageAt:stored.inserted.created_at }));
  }
  return plain('OK', 200);
}
