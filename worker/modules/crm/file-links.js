// Link unduhan pendek untuk pelanggan: <origin>/f/<kode>. Dipakai saat CRM mengirim file yang
// tidak diterima WhatsApp resmi (CorelDraw, AI, ZIP, WebP, gambar > 5 MB): pelanggan menerima
// pesan teks berisi link ini. Kode acak 10 karakter base62 disimpan di crm_file_links
// (migrasi 20261013135330) bersama waktu kedaluwarsanya — bukan tanda tangan di URL, supaya
// link-nya pendek (±41 karakter).
export const FILE_LINK_DAYS = 7;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const FILE_CODE = /^[A-Za-z0-9]{10}$/;

// Acak tanpa bias: byte ≥ 248 (= 62·4) dibuang.
export function fileCode() {
  let code = '';
  while (code.length < 10) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < 248 && code.length < 10) code += ALPHABET[b % 62];
    }
  }
  return code;
}

// Simpan link baru → URL-nya. Kode bentrok (23505) dicoba sekali lagi; gagal lain dilempar.
export async function createFileLink(env, sbFetch, origin, attachmentId, userId, nowMs = Date.now()) {
  const expires_at = new Date(nowMs + FILE_LINK_DAYS * 86400e3).toISOString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const code = fileCode();
    const res = await sbFetch(env, '/crm_file_links', { method:'POST', headers:{ Prefer:'return=minimal' },
      body:JSON.stringify({ code, attachment_id:attachmentId, expires_at, created_by:userId || null }) });
    if (res?.ok) return `${origin}/f/${code}`;
    if (res?.status !== 409 && res?.data?.code !== '23505') break;
  }
  throw new Error('Link unduhan gagal dibuat');
}

// GET /f/:kode — publik (pelanggan). Selalu unduhan: application/octet-stream + attachment +
// nosniff, jenis apa pun. Kedaluwarsa = 410 dengan kalimat untuk pelanggan; selain itu 404 polos.
export async function handleCrmShortFile(request, env, sbFetch, nowMs = Date.now()) {
  const plain = (text, status) => new Response(text, { status, headers:{ 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex' } });
  const notFound = () => plain('Not found', 404);
  if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', { status:405 });
  const code = new URL(request.url).pathname.slice('/f/'.length);
  if (!FILE_CODE.test(code) || !env.CRM_PRIVATE_BUCKET || typeof sbFetch !== 'function') return notFound();
  const found = await sbFetch(env, `/crm_file_links?code=eq.${code}&select=expires_at,attachment:crm_attachments(object_key,filename)&limit=1`).catch(() => null);
  const row = found?.ok && Array.isArray(found.data) ? found.data[0] : null;
  if (!row?.attachment) return notFound();
  if (!(Date.parse(row.expires_at) > nowMs)) return plain('Tautan unduhan ini sudah kedaluwarsa. Minta Lacos Indonesia mengirim ulang file-nya lewat WhatsApp.', 410);
  const object = await env.CRM_PRIVATE_BUCKET.get(row.attachment.object_key);
  if (!object) return notFound();
  const filename = row.attachment.filename || 'lampiran';
  const asciiName = filename.replace(/[^\x20-\x7e]|["\\]/g,'_');
  return new Response(request.method === 'HEAD' ? null : object.body, { headers:{
    'Content-Type':'application/octet-stream',
    ...(object.size ? { 'Content-Length':String(object.size) } : {}),
    'Content-Disposition':`attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'X-Robots-Tag':'noindex' } });
}
