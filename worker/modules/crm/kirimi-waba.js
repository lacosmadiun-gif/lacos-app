// Kanal resmi CRM: nomor kantor sebagai WABA Coexistence lewat Kirimi (Meta Tech
// Provider). Nomornya tetap dipakai di WA Business HP; CRM memakai jalur API-nya.
// Aturan Meta yang berlaku di sini:
//   - balasan bebas (teks/media) hanya dalam 24 jam sejak pesan terakhir pelanggan;
//     di luar itu wajib template yang disetujui Meta (belum dipakai CRM);
//   - media dikirim sebagai URL (media_url), bukan unggahan — lihat signedMediaUrl.
// Pilot QR (kirimi-pilot.js) tetap terpisah dan tetap menolak nomor kantor.
import { KirimiSendError, kirimiReason } from './kirimi-pilot.js';

const PHONE = /^62\d{8,13}$/;
const META_ID = /^\d{5,30}$/;
export const WAMID = /^wamid\.[A-Za-z0-9+/=_-]{10,200}$/;
// Batas Cloud API: teks 4096, caption media 1024.
export const WABA_MAX_TEXT = 4096;
export const WABA_MAX_CAPTION = 1024;
export const WABA_WINDOW_MS = 24 * 3600e3;
// Cloud API hanya menerima gambar JPEG/PNG (WebP = stiker) dan dokumen PDF, TXT, Word, Excel,
// PowerPoint (daftar resmi Meta). Jenis lain (CorelDraw, AI, PSD, ZIP…) ditolak Meta (131053) —
// CRM mengirimnya sebagai link unduhan (signedFileUrl).
export const WABA_SEND_MIME = /^(image\/(jpeg|png)|application\/(pdf|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))|text\/plain)$/;
export const WABA_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
// Link media untuk Meta: cukup lama untuk unduhan asinkron Meta, pendek untuk bocor.
export const MEDIA_LINK_SECONDS = 3600;
// Link unduhan untuk pelanggan (file yang tidak bisa dikirim lewat WhatsApp resmi).
export const FILE_LINK_SECONDS = 7 * 86400;

// Saklar + kredensial + id. Id Meta dan nomor kantor bukan kredensial, tapi
// disimpan sebagai Secret supaya tidak terhapus deploy (Worker ini tanpa keep_vars).
export function wabaReady(env) {
  return env.CRM_KIRIMI_WABA_ENABLED === 'true' &&
    Boolean(env.CRM_KIRIMI_USER_CODE && env.CRM_KIRIMI_SECRET && env.APP_SECRET) &&
    META_ID.test(String(env.CRM_KIRIMI_WABA_ID || '')) &&
    META_ID.test(String(env.CRM_KIRIMI_WABA_PHONE_ID || '')) &&
    PHONE.test(String(env.CRM_WHATSAPP_PRODUCTION_NUMBER || ''));
}

// Id pesan WhatsApp (wamid) unik global; satu awalan untuk pesan masuk & keluar
// supaya UNIQUE(provider_message_id) mendedup retry webhook.
export const wabaProviderId = (wamid) => WAMID.test(String(wamid || '')) ? `kirimi-waba:${wamid}` : null;

// Jawaban Kirimi untuk balasan WABA belum terdokumentasi; wamid dicari di tempat
// yang lazim. Tidak ketemu → null, dan webhook message.sent mencocokkan lewat nomor.
export function wabaMessageId(data) {
  const candidates = [data?.message_id, data?.messageId, data?.wamid, data?.id,
    data?.messages?.[0]?.id, data?.response?.messages?.[0]?.id, data?.data?.messages?.[0]?.id];
  return candidates.find(v => typeof v === 'string' && WAMID.test(v)) || null;
}

// message: { text } atau { media:{ url, type:'image'|'document', filename }, text = caption }.
export async function sendWabaReply(env, to, { text = '', media = null } = {}, { fetchImpl = fetch } = {}) {
  if (!wabaReady(env)) throw new Error('Kanal WABA belum siap');
  if (!PHONE.test(String(to || '')) || to === env.CRM_WHATSAPP_PRODUCTION_NUMBER) throw new Error('Nomor tujuan tidak valid');
  const body = String(text || '').trim();
  if (media) {
    if (!['image','document'].includes(media.type) || !/^https:\/\//.test(String(media.url || ''))) throw new Error('Lampiran tidak valid');
    if (body.length > WABA_MAX_CAPTION) throw new Error(`Keterangan lampiran maksimal ${WABA_MAX_CAPTION} karakter`);
  } else if (!body || body.length > WABA_MAX_TEXT) throw new Error(`Pesan wajib 1–${WABA_MAX_TEXT} karakter`);
  const message = media
    ? { type:media.type, media_url:media.url, ...(body ? { caption:body } : {}), ...(media.type === 'document' ? { filename:media.filename } : {}) }
    : { type:'text', text:body };
  const seconds = media ? 30 : 20;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), seconds * 1000);
  let response, result;
  try {
    response = await fetchImpl('https://api.kirimi.id/v1/waba/messages/reply', { method:'POST', signal:controller.signal,
      headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ user_code:env.CRM_KIRIMI_USER_CODE, secret:env.CRM_KIRIMI_SECRET, waba_id:env.CRM_KIRIMI_WABA_ID, to, message }) });
    result = await response.json().catch(() => null);
  } catch (e) {
    throw new KirimiSendError(true, e?.name === 'AbortError' ? `tidak ada jawaban dalam ${seconds} detik` : 'jaringan ke Kirimi gagal');
  } finally {
    clearTimeout(timer);
  }
  // Sama dengan jalur QR: 4xx / success:false = pasti ditolak; 5xx / 2xx tak terbaca = belum pasti.
  // Sukses berarti Meta MENERIMA pesan, belum tentu sampai — itu dari webhook.
  if (response.ok && result?.success === true) {
    const data = result.data && typeof result.data === 'object' ? result.data : {};
    return { wamid:wabaMessageId(data), data_keys:Object.keys(data).filter(k => /^[A-Za-z0-9_]{1,40}$/.test(k)).slice(0,20) };
  }
  throw new KirimiSendError(response.status >= 500 || (response.ok && result === null), kirimiReason(response, result));
}

// ── Link media bertanda tangan ────────────────────────────────────────────
// Meta mengunduh lampiran dari URL publik. Lampiran CRM privat, jadi URL-nya
// berumur pendek dan ditandatangani HMAC (kunci APP_SECRET, dipisah per tujuan
// lewat awalan pesan) — tanpa sesi, tanpa daftar link di DB.
const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2,'0')).join('');
const linkKey = (env) => crypto.subtle.importKey('raw', enc.encode(String(env.APP_SECRET || '')), { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
const LINKS = { media:{ prefix:'crm-media-link:v1', path:'/crm/media/', seconds:MEDIA_LINK_SECONDS },
  file:{ prefix:'crm-file-link:v1', path:'/crm/file/', seconds:FILE_LINK_SECONDS } };
const linkMessage = (kind, id, exp) => enc.encode(`${LINKS[kind].prefix}:${String(id).toLowerCase()}:${exp}`);
const signLink = async (env, kind, id, exp) => hex(await crypto.subtle.sign('HMAC', await linkKey(env), linkMessage(kind, id, exp)));
const signedUrl = async (env, kind, origin, id, nowMs) => {
  const exp = Math.floor(nowMs / 1000) + LINKS[kind].seconds;
  return `${origin}${LINKS[kind].path}${id}?exp=${exp}&sig=${await signLink(env, kind, id, exp)}`;
};
// → 'ok' | 'expired' (tanda tangan asli, waktunya lewat) | false
async function linkState(env, kind, id, exp, sig, nowMs) {
  if (!env.APP_SECRET || !/^\d{9,12}$/.test(String(exp || '')) || !/^[0-9a-f]{64}$/.test(String(sig || ''))) return false;
  const now = Math.floor(nowMs / 1000), e = Number(exp);
  if (e > now + LINKS[kind].seconds + 60) return false;
  const expected = await signLink(env, kind, id, exp);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return false;
  return e < now ? 'expired' : 'ok';
}

export const signedMediaUrl = (env, origin, attachmentId, nowMs = Date.now()) => signedUrl(env, 'media', origin, attachmentId, nowMs);
export const signedFileUrl = (env, origin, attachmentId, nowMs = Date.now()) => signedUrl(env, 'file', origin, attachmentId, nowMs);
export const mediaLinkValid = async (env, attachmentId, exp, sig, nowMs = Date.now()) =>
  (await linkState(env, 'media', attachmentId, exp, sig, nowMs)) === 'ok';

// GET /crm/media/:id?exp&sig — publik (dipanggil Meta), tanpa cookie/CORS.
// Semua kegagalan = 404 polos, tidak membedakan "kedaluwarsa" dari "tidak ada".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function handleCrmMediaLink(request, env, sbFetch, nowMs = Date.now()) {
  const notFound = () => new Response('Not found', { status:404, headers:{ 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store' } });
  if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', { status:405 });
  const url = new URL(request.url);
  const id = url.pathname.slice('/crm/media/'.length);
  if (!UUID.test(id) || !env.CRM_PRIVATE_BUCKET || typeof sbFetch !== 'function') return notFound();
  if (!(await mediaLinkValid(env, id, url.searchParams.get('exp'), url.searchParams.get('sig'), nowMs))) return notFound();
  return serveAttachment(request, env, sbFetch, id, { only:WABA_SEND_MIME, download:false, notFound });
}

// GET /crm/file/:id?exp&sig — link unduhan yang dikirim ke pelanggan (berlaku 7 hari). Selalu
// unduhan (application/octet-stream, attachment), jenis apa pun. Kedaluwarsa = 410 dengan
// penjelasan, karena yang membuka link ini pelanggan; selain itu 404 polos.
export async function handleCrmFileLink(request, env, sbFetch, nowMs = Date.now()) {
  const plain = (text, status) => new Response(text, { status, headers:{ 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex' } });
  const notFound = () => plain('Not found', 404);
  if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', { status:405 });
  const url = new URL(request.url);
  const id = url.pathname.slice('/crm/file/'.length);
  if (!UUID.test(id) || !env.CRM_PRIVATE_BUCKET || typeof sbFetch !== 'function') return notFound();
  const state = await linkState(env, 'file', id, url.searchParams.get('exp'), url.searchParams.get('sig'), nowMs);
  if (state === 'expired') return plain('Tautan unduhan ini sudah kedaluwarsa. Minta Lacos Indonesia mengirim ulang file-nya lewat WhatsApp.', 410);
  if (state !== 'ok') return notFound();
  return serveAttachment(request, env, sbFetch, id, { only:null, download:true, notFound });
}

async function serveAttachment(request, env, sbFetch, id, { only, download, notFound }) {
  const found = await sbFetch(env, `/crm_attachments?id=eq.${id}&select=object_key,filename,mime_type&limit=1`).catch(() => null);
  const row = found?.ok && Array.isArray(found.data) ? found.data[0] : null;
  if (!row || (only && !only.test(row.mime_type))) return notFound();
  const object = await env.CRM_PRIVATE_BUCKET.get(row.object_key);
  if (!object) return notFound();
  const filename = row.filename || 'lampiran';
  const asciiName = filename.replace(/[^\x20-\x7e]|["\\]/g,'_');
  return new Response(request.method === 'HEAD' ? null : object.body, { headers:{
    'Content-Type':download ? 'application/octet-stream' : row.mime_type,
    ...(object.size ? { 'Content-Length':String(object.size) } : {}),
    'Content-Disposition':`${download ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'X-Robots-Tag':'noindex' } });
}

// ── Jendela 24 jam & jalur balas per chat ────────────────────────────────
// latestInbound: { created_at, provider } pesan masuk terakhir di chat ini;
// latestWaba: pesan masuk terakhir lewat WABA (boleh sama). Hasil dipakai rute
// kirim (Worker) dan composer (UI) supaya keduanya menilai dengan aturan yang sama.
// via = kanal resmi yang aktif ('kirimi_waba' | 'dualhook'); latestWaba = pesan masuk
// terakhir lewat kanal resmi mana pun (jendela 24 jam milik nomor, bukan provider).
export function replyRoute({ wabaOn, qrTest, latestInbound = null, latestWaba = null, nowMs = Date.now(), via = 'kirimi_waba' }) {
  // Nomor uji yang terakhir menulis ke perangkat QR dummy dibalas lewat QR.
  if (qrTest && (!wabaOn || (latestInbound && !['kirimi_waba','dualhook'].includes(latestInbound.provider)) || (!latestInbound && !latestWaba)))
    return { via:'kirimi_qr', open:true, until:null, reason:null };
  if (!wabaOn) return { via:null, open:false, until:null, reason:'Kanal WhatsApp belum terhubung' };
  const last = Date.parse(latestWaba?.created_at || '');
  if (!Number.isFinite(last)) return { via, open:false, until:null,
    reason:'Pelanggan belum pernah menulis ke nomor kantor sejak CRM tersambung. Mulai chat dari WA Business di HP.' };
  const until = last + WABA_WINDOW_MS;
  if (until <= nowMs) return { via, open:false, until:new Date(until).toISOString(),
    reason:'Sudah lewat 24 jam sejak pesan terakhir pelanggan. WhatsApp hanya mengizinkan template dari CRM; balas dari WA Business di HP.' };
  return { via, open:true, until:new Date(until).toISOString(), reason:null };
}
