// GET /trello/proxy-image?url=… — publik, karena <img src> di halaman Arsip Trello tidak membawa
// token. Worker menempelkan key+token Trello perusahaan ke permintaan ke Trello.
//
// Dulu syaratnya cukup "berawalan https://trello.com/ atau https://api.trello.com/", sehingga siapa
// pun tanpa login bisa membaca SELURUH workspace lewat API Trello (board, kartu berisi nama pelanggan
// & catatan order, anggota, lampiran desain) — audit 26 Nov 2026. Sekarang hanya unduhan lampiran
// kartu, bentuk yang dipakai frontend/trello-archive.html, tanpa query string.

// /1/cards/<id>/attachments/<id>/download/<nama> atau …/previews/<id>/download/<nama>
export const TRELLO_ATTACHMENT_URL =
  /^https:\/\/(api\.)?trello\.com\/1\/cards\/[0-9a-f]{24}\/attachments\/[0-9a-f]{24}\/(previews\/[0-9a-f]{24}\/)?download(\/[^?#]*)?$/i;
// Bucket lampiran lama Trello (publik tanpa token).
export const TRELLO_PUBLIC_FILE_URL =
  /^https:\/\/(trello-attachments\.s3\.amazonaws\.com|d2k1ftgv7pobq7\.cloudfront\.net)\/[^?#]+$/;

// Gambar & PDF tampil apa adanya; jenis lain (termasuk SVG/HTML) diunduh. nosniff + CSP sandbox:
// berkas dari Trello tidak pernah berjalan sebagai halaman di domain API (yang membawa cookie sesi).
export function trelloFileResponse(res, origin) {
  const type = String(res.headers.get('Content-Type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
  const inline = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(type) || type === 'application/pdf';
  return new Response(res.body, {
    status: 200,
    headers: {
      'Content-Type': inline ? type : 'application/octet-stream',
      ...(inline ? {} : { 'Content-Disposition': 'attachment' }),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, max-age=3600',
      'Access-Control-Allow-Origin': origin || '*',
    },
  });
}

export function createTrelloProxyImage({ err, fetchImpl = (...args) => fetch(...args) }) {
  return async function handleTrelloProxyImage(request, env, origin) {
    const url = new URL(request.url).searchParams.get('url');
    if (!url) return err('Parameter url diperlukan', 400, origin);

    const isTrelloCom = TRELLO_ATTACHMENT_URL.test(url);
    const isTrelloS3  = TRELLO_PUBLIC_FILE_URL.test(url);
    if (!isTrelloCom && !isTrelloS3) return err('URL tidak valid', 400, origin);

    // S3/CDN: publik, tanpa token Trello.
    if (isTrelloS3) {
      const imgRes = await fetchImpl(url).catch(() => null);
      if (!imgRes?.ok) return err('Gagal menghubungi CDN', 502, origin);
      return trelloFileResponse(imgRes, origin);
    }

    const key   = env.TRELLO_API_KEY;
    const token = env.TRELLO_API_TOKEN;
    if (!key || !token) return err('Konfigurasi Trello tidak tersedia', 500, origin);

    const apiUrl = url.replace(/^https:\/\/trello\.com\//i, 'https://api.trello.com/');
    const oauth  = { 'Authorization': `OAuth oauth_consumer_key="${key}", oauth_token="${token}"` };
    let imgRes = null, lastStatus = 0;

    // 1: api.trello.com + key/token di query; 2: URL asli + header OAuth (rute yang tidak ada di
    // api.trello.com); 3: api.trello.com + header OAuth.
    const attempts = [
      () => fetchImpl(`${apiUrl}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`),
      () => fetchImpl(url, { headers: oauth }),
      () => fetchImpl(apiUrl, { headers: oauth }),
    ];
    for (const attempt of attempts) {
      try { imgRes = await attempt(); lastStatus = imgRes.status; } catch { imgRes = null; }
      if (imgRes?.ok) break;
    }

    if (!imgRes?.ok) {
      console.error('[trello-proxy-image]', lastStatus, url.substring(0, 100));
      return err(`Gambar tidak dapat diakses (${lastStatus})`, 502, origin);
    }
    return trelloFileResponse(imgRes, origin);
  };
}
