// Deliberately narrow QR-device pilot. It is NOT the CRM channel adapter:
// campaigns and ordinary Inbox sending remain disconnected.
const PHONE = /^62\d{8,13}$/;

export function kirimiPilotReady(env) {
  const sender = String(env.CRM_KIRIMI_TEST_SENDER || '');
  const production = String(env.CRM_WHATSAPP_PRODUCTION_NUMBER || '');
  const recipient = String(env.CRM_KIRIMI_TEST_RECIPIENT || '');
  return env.CRM_KIRIMI_PILOT_ENABLED === 'true' &&
    Boolean(env.CRM_KIRIMI_USER_CODE && env.CRM_KIRIMI_SECRET && env.CRM_KIRIMI_DEVICE_ID) &&
    PHONE.test(sender) && PHONE.test(production) && PHONE.test(recipient) &&
    sender !== production && recipient !== production && recipient !== sender;
}

export async function sendKirimiPilotMessage(env, message, fetchImpl = fetch) {
  if (!kirimiPilotReady(env)) throw new Error('Pilot Kirimi belum siap');
  const body = String(message || '').trim();
  if (!body || body.length > 1000) throw new Error('Pesan uji wajib 1–1000 karakter');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response, result;
  try {
    response = await fetchImpl('https://api.kirimi.id/v1/send-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_code: env.CRM_KIRIMI_USER_CODE,
        secret: env.CRM_KIRIMI_SECRET,
        device_id: env.CRM_KIRIMI_DEVICE_ID,
        receiver: env.CRM_KIRIMI_TEST_RECIPIENT,
        message: body,
      }),
      signal: controller.signal,
    });
    result = await response.json().catch(() => null);
  } finally {
    clearTimeout(timer);
  }
  // Kirimi can return HTTP 200 with success:false. No automatic retry: an
  // uncertain network result may already have sent the message.
  if (!response.ok || result?.success !== true) throw new Error('Kirimi menolak pesan uji atau hasil tidak pasti');
  return { provider_message_id: String(result.data?.message_id || '').slice(0,160), status: String(result.data?.status || 'accepted').slice(0,40) };
}
