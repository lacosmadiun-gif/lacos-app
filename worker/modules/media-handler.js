import { validateDeps } from './contracts.js';

export function createMediaHandler({ ok, err }) {
  validateDeps('createMediaHandler', { ok, err }, ['ok', 'err']);

  // opsi.bolehSitus = izin media situs/produk/pengaturan (index.js). Tanpa itu hanya foto profil
  // (folder avatars, gambar raster) — dulu akun mana pun bisa mengunggah apa saja ke domain media publik.
  async function handleMediaUpload(request, env, origin, ctx, opsi = { bolehSitus: true }) {
    if (!env.MEDIA_BUCKET) return err('R2 bucket tidak tersedia', 500, origin);
    const R2_PUBLIC_URL = (env.R2_PUBLIC_URL || '').replace(/\/$/, '');
    if (!R2_PUBLIC_URL) return err('R2_PUBLIC_URL belum di-set', 500, origin);

    let formData;
    try { formData = await request.formData(); }
    catch { return err('Request harus multipart/form-data', 400, origin); }

    const file = formData.get('file');
    if (!file || typeof file === 'string') return err('Field "file" wajib ada', 400, origin);

    const ext = (file.name || '').split('.').pop().toLowerCase();
    const allowedImg   = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'];
    const allowedVideo = ['mp4', 'webm', 'mov', 'avi', 'mkv'];
    const allowed = [...allowedImg, ...allowedVideo];
    if (!allowed.includes(ext)) return err('Tipe file tidak didukung (jpg/png/webp/gif/svg/mp4/webm/mov)', 400, origin);

    const mimeMap = {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
      mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
    };

    const folder = String(formData.get('folder') || 'uploads');
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(folder)) return err('Folder tidak valid', 400, origin);
    if (folder === 'avatars') {
      if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return err('Foto profil harus JPG, PNG, atau WebP', 400, origin);
    } else if (!opsi.bolehSitus) {
      return err('Forbidden — mengunggah media situs butuh izin media:upload', 403, origin);
    }
    const baseName = (file.name || 'file')
      .replace(/\.[^.]+$/, '')                // hapus ekstensi
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')            // spasi & karakter aneh → '-'
      .replace(/^-+|-+$/g, '')                // trim '-' di awal/akhir
      .slice(0, 60) || 'file';                // max 60 char
    const hash = crypto.randomUUID().replace(/-/g, '').slice(0, 6);
    const key = `${folder}/${baseName}-${hash}.${ext}`;
    const buffer = await file.arrayBuffer();
    // Dari ekstensi yang sudah diizinkan, bukan `file.type` kiriman browser (dulu `x.svg` bisa disimpan
    // sebagai text/html di domain media).
    const contentType = mimeMap[ext] || 'application/octet-stream';
    // Nama berkas selalu unik (hash acak) → aman di-cache setahun. Dulu tanpa Cache-Control, sehingga
    // media.lacosindonesia.com menyajikan max-age 4 jam dan video beranda (±19–33 MB) diunduh ulang
    // (audit SEO/PageSpeed 25 Nov 2026). Berkas lama tetap 4 jam sampai diunggah ulang / Cache Rule.
    const cacheControl = 'public, max-age=31536000, immutable';

    await env.MEDIA_BUCKET.put(key, buffer, {
      httpMetadata: { contentType, cacheControl },
    });

    // Background OCR extraction via Cloudflare Workers AI if AI binding is active
    const ocrSupported = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
    if (env.AI && ocrSupported && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil((async () => {
        try {
          const aiRes = await env.AI.run('@cf/baidu/duocr', { image: Array.from(new Uint8Array(buffer)) });
          const lines = Array.isArray(aiRes?.lines) ? aiRes.lines.map(l => l.text) : (aiRes?.text ? [aiRes.text] : []);
          const ocrText = lines.join(' ').trim();
          if (ocrText) {
            await env.MEDIA_BUCKET.put(key, buffer, {
              httpMetadata: { contentType, cacheControl },
              customMetadata: { ocr: ocrText.slice(0, 1024) },
            });
          }
        } catch (e) {
          console.error('Cloudflare Workers AI OCR background error:', e);
        }
      })());
    }

    const url = `${R2_PUBLIC_URL}/${key}`;
    return ok({ url, key }, origin);
  }

  async function handleMediaDelete(request, env, origin) {
    if (!env.MEDIA_BUCKET) return err('R2 bucket tidak tersedia', 500, origin);
    const R2_PUBLIC_URL = (env.R2_PUBLIC_URL || '').replace(/\/$/, '');
    let body;
    try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
    const urls = Array.isArray(body.urls) ? body.urls : (body.url ? [body.url] : []);
    if (!urls.length) return ok({ deleted: 0 }, origin);
    let deleted = 0;
    for (const url of urls) {
      const key = url.replace(R2_PUBLIC_URL + '/', '');
      if (!key || key === url) continue;
      try { await env.MEDIA_BUCKET.delete(key); deleted++; } catch {}
    }
    return ok({ deleted }, origin);
  }

  async function handleMediaList(request, env, origin) {
    if (!env.MEDIA_BUCKET) return err('R2 bucket tidak tersedia', 500, origin);
    const R2_PUBLIC_URL = (env.R2_PUBLIC_URL || '').replace(/\/$/, '');
    const url = new URL(request.url);
    const cursor = url.searchParams.get('cursor') || undefined;
    const prefix = url.searchParams.get('folder') || undefined;
    const listed = await env.MEDIA_BUCKET.list({ limit: 100, cursor, prefix, include: ['customMetadata'] });
    const files = listed.objects.map(o => ({
      key:      o.key,
      url:      `${R2_PUBLIC_URL}/${o.key}`,
      size:     o.size,
      uploaded: o.uploaded,
      ocr_text: o.customMetadata?.ocr || '',
    }));

    // Sort files by uploaded date descending (terbaru paling atas)
    files.sort((a, b) => new Date(b.uploaded || 0) - new Date(a.uploaded || 0));

    return ok({ files, truncated: listed.truncated, cursor: listed.cursor || null }, origin);
  }

  async function handleMediaReindexOcr(request, env, origin, ctx) {
    if (!env.MEDIA_BUCKET || !env.AI) return err('MEDIA_BUCKET atau Workers AI tidak tersedia', 500, origin);
    const listed = await env.MEDIA_BUCKET.list({ limit: 100, include: ['customMetadata'] });
    const targets = listed.objects.filter(o => {
      const ext = o.key.split('.').pop().toLowerCase();
      return ['jpg', 'jpeg', 'png', 'webp'].includes(ext) && !o.customMetadata?.ocr;
    });

    const runReindex = async () => {
      let indexedCount = 0;
      for (const o of targets) {
        try {
          const obj = await env.MEDIA_BUCKET.get(o.key);
          if (!obj) continue;
          const buffer = await obj.arrayBuffer();
          const aiRes = await env.AI.run('@cf/baidu/duocr', { image: Array.from(new Uint8Array(buffer)) });
          const lines = Array.isArray(aiRes?.lines) ? aiRes.lines.map(l => l.text) : (aiRes?.text ? [aiRes.text] : []);
          const ocrText = lines.join(' ').trim();
          if (ocrText) {
            await env.MEDIA_BUCKET.put(o.key, buffer, {
              httpMetadata: o.httpMetadata,
              customMetadata: { ...(o.customMetadata || {}), ocr: ocrText.slice(0, 1024) },
            });
            indexedCount++;
          }
        } catch (e) {
          console.error('OCR reindex error:', o.key, e);
        }
      }
      return indexedCount;
    };

    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(runReindex());
      return ok({ message: `Proses OCR media lama (${targets.length} gambar) berjalan di background`, total: targets.length }, origin);
    } else {
      const indexed = await runReindex();
      return ok({ total: targets.length, indexed }, origin);
    }
  }

  return { handleMediaUpload, handleMediaDelete, handleMediaList, handleMediaReindexOcr };
}
