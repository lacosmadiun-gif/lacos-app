// QR-device pilot for development numbers only. It is NOT the CRM channel
// adapter: campaigns and Inbox replies to anyone outside the test list stay
// disconnected. The test list is the only gate between Inbox and Kirimi.
const PHONE = /^62\d{8,13}$/;
const MAX_TEST_NUMBERS = 5;
// Batas teks perangkat QR menurut SDK resmi Kirimi (sendMessage: "max 1200 chars").
export const KIRIMI_MAX_TEXT = 1200;

// CRM_KIRIMI_TEST_RECIPIENT: satu nomor, atau beberapa dipisah koma/spasi.
export function kirimiTestNumbers(env) {
  return [...new Set(String(env.CRM_KIRIMI_TEST_RECIPIENT || '').split(/[\s,]+/).filter(Boolean))];
}

export function kirimiPilotReady(env) {
  const sender = String(env.CRM_KIRIMI_TEST_SENDER || '');
  const production = String(env.CRM_WHATSAPP_PRODUCTION_NUMBER || '');
  const numbers = kirimiTestNumbers(env);
  return env.CRM_KIRIMI_PILOT_ENABLED === 'true' &&
    Boolean(env.CRM_KIRIMI_USER_CODE && env.CRM_KIRIMI_SECRET && env.CRM_KIRIMI_DEVICE_ID) &&
    PHONE.test(sender) && PHONE.test(production) && sender !== production &&
    numbers.length > 0 && numbers.length <= MAX_TEST_NUMBERS &&
    numbers.every(n => PHONE.test(n) && n !== sender && n !== production);
}

export const isKirimiTestNumber = (env, phone) => kirimiPilotReady(env) && kirimiTestNumbers(env).includes(phone);

// Kirimi menjawab dengan provider_message_id `kirimi:<device>:<id>`, sama dengan
// pesan masuk dari webhook, supaya keduanya bisa didedup oleh UNIQUE yang sama.
export const kirimiProviderId = (env, id) => id ? `kirimi:${env.CRM_KIRIMI_DEVICE_ID}:${String(id).slice(0,160)}` : null;

export class KirimiSendError extends Error {
  // uncertain: jaringan putus / 5xx / jawaban tak terbaca — pesan mungkin sudah terkirim.
  // reason: alasan dari Kirimi (field `message`, mis. "User not found") + kode HTTP,
  // supaya penyebabnya terlihat di CRM tanpa membuka dashboard Kirimi.
  constructor(uncertain, reason = '') {
    super(uncertain ? 'Hasil kirim Kirimi belum pasti' : 'Kirimi menolak pesan');
    this.uncertain = uncertain;
    this.reason = reason;
  }
}
export const kirimiReason = (response, result) => {
  const text = typeof result?.message === 'string' ? result.message.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0,160) : '';
  return [text, response ? `HTTP ${response.status}` : ''].filter(Boolean).join(' · ');
};

// Berkas yang boleh dikirim ke WhatsApp dari Inbox (subset daftar media Kirimi).
export const KIRIMI_SEND_MIME = /^(image\/(jpeg|png|webp)|application\/pdf)$/;

// clientMsgId (id baris crm_messages) di-echo Kirimi di webhook message.sent /
// message.ack / message.failed — dari situ status pesan di Inbox diperbarui.
// file: { bytes, mime, filename } → /v1/send-message-file (multipart); message = caption (boleh kosong).
export async function sendKirimiMessage(env, receiver, message, { fetchImpl = fetch, clientMsgId = null, file = null } = {}) {
  if (!isKirimiTestNumber(env, receiver)) throw new Error('Bukan nomor uji Kirimi');
  const body = String(message || '').trim();
  if ((!body && !file) || body.length > KIRIMI_MAX_TEXT) throw new Error(`Pesan wajib 1–${KIRIMI_MAX_TEXT} karakter`);
  if (file && (!KIRIMI_SEND_MIME.test(file.mime || '') || !file.bytes?.byteLength)) throw new Error('Jenis berkas tidak bisa dikirim');
  const auth = { user_code: env.CRM_KIRIMI_USER_CODE, secret: env.CRM_KIRIMI_SECRET, device_id: env.CRM_KIRIMI_DEVICE_ID, receiver };
  let request;
  if (file) {
    const form = new FormData();
    for (const [k, v] of Object.entries(auth)) form.append(k, v);
    if (body) form.append('message', body);
    form.append('fileName', file.filename);
    if (clientMsgId) form.append('clientMsgId', clientMsgId);
    form.append('file', new Blob([file.bytes], { type: file.mime }), file.filename);
    request = { url: 'https://api.kirimi.id/v1/send-message-file', init: { method: 'POST', body: form } };
  } else {
    request = { url: 'https://api.kirimi.id/v1/send-message', init: { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...auth, message: body, ...(clientMsgId ? { clientMsgId } : {}) }) } };
  }
  const seconds = file ? 30 : 15;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), seconds * 1000);
  let response, result;
  try {
    response = await fetchImpl(request.url, { ...request.init, signal: controller.signal });
    result = await response.json().catch(() => null);
  } catch (e) {
    throw new KirimiSendError(true, e?.name === 'AbortError' ? `tidak ada jawaban dalam ${seconds} detik` : 'jaringan ke Kirimi gagal');
  } finally {
    clearTimeout(timer);
  }
  // Kirimi can return HTTP 200 with success:false. No automatic retry: an
  // uncertain network result may already have sent the message.
  if (response.ok && result?.success === true)
    return { provider_message_id: String(result.data?.message_id || '').slice(0,160), status: String(result.data?.status || 'accepted').slice(0,40) };
  // 4xx atau success:false = pasti ditolak; 5xx atau 2xx tak terbaca = belum pasti.
  throw new KirimiSendError(response.status >= 500 || (response.ok && result === null), kirimiReason(response, result));
}
