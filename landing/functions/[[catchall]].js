/**
 * Cloudflare Pages Function — catch-all middleware
 *
 * Sejak 2026-11-25 SEMUA pengunjung — manusia maupun bot — menerima HTML yang sama. Dulu bot
 * (deteksi User-Agent) mendapat halaman prerender terpisah dengan title/H1/canonical berbeda,
 * tanpa alamat/telepon dan tanpa tautan ke halaman layanan (33 dari 43 URL sitemap). Itu
 * berisiko dianggap cloaking oleh Google dan membuang sinyal. Sekarang:
 *   - /media/:slug  → article.html diisi di server (title, meta, canonical, JSON-LD, isi artikel,
 *                     layanan terkait, artikel terkait) + data artikel untuk skrip halaman
 *                     (window.__ARTICLE__) sehingga tidak ada fetch kedua;
 *   - /media        → media/index.html + arsip semua artikel (tautan yang bisa di-crawl);
 *   - /             → index.html + 4 kartu artikel terbaru;
 *   - halaman lain  → berkas statis apa adanya.
 * Markup yang diisi server SAMA dengan yang dirender skrip halaman (lihat komentar `SAMA DENGAN`).
 */

const WORKER_API = 'https://api.lacosindonesia.com';
const BASE       = 'https://lacosindonesia.com';
const MEREK      = 'LACOS Advertising';

const ROUTE_META = {
  // Beranda & /media: applySpaMeta MENIMPA tag di HTML dengan nilai ini — samakan dengan index.html / media/index.html.
  '/': {
    title: 'Jasa Neon Box, Papan Nama & Huruf Timbul Madiun | LACOS',
    desc: 'Membantu bisnis tampil profesional, mudah dikenali, dan dipercaya lewat visual branding di Madiun: neon box, papan nama toko, hingga huruf timbul.',
  },
  '/portfolio': {
    title: 'Portfolio Neon Box, Huruf Timbul & Signage | LACOS Madiun',
    desc: 'Lihat koleksi karya signage, neon box, huruf timbul, banner, dan branding visual yang telah dikerjakan LACOS Advertising Madiun untuk berbagai klien.',
  },
  '/media': {
    title: 'Artikel Signage & Inspirasi Branding | LACOS Madiun',
    desc: 'Artikel edukasi, inspirasi desain, dan tips signage dari LACOS Advertising Madiun. Informasi seputar neon box, huruf timbul, banner, dan visual branding.',
  },
  '/shop': {
    title: 'Shop Material Signage & Lighting | LACOS Madiun',
    desc: 'Beli material signage, LED neon flex, akrilik, dan komponen advertising di LACOS Shop Madiun. Produk terpilih dengan pengiriman ke seluruh Indonesia.',
  },
  '/kontak': {
    title: 'Kontak LACOS Indonesia | Konsultasi Signage & Neon Box Madiun',
    desc: 'Hubungi LACOS Indonesia untuk konsultasi neon box, papan nama toko, huruf timbul, signage, dan branding visual di Madiun.',
  },
  '/estimasi': {
    title: 'Estimasi Harga Neon Box & Huruf Timbul Online | LACOS',
    desc: 'Hitung estimasi harga neon box, huruf timbul, banner, dan akrilik secara instan. Pilih produk, masukkan ukuran, dapatkan estimasi dan brief PDF.',
  },
};

// Slug lama → tujuan. HANYA dipakai kalau slug lama sudah tidak ada (404) — jadi aman dipasang
// sebelum artikelnya diganti slug / dihapus di CMS: selama artikel lama masih ada, ia tetap tayang.
// Ganti slug di CMS persis ke tujuan di bawah, lalu URL lama otomatis 301.
const SLUG_LAMA = {
  // slug cacat (awalan "media", tanda hubung di akhir, cap waktu)
  'mediakenapa-papan-nama-toko-cepat-rusak': '/media/kenapa-papan-nama-toko-cepat-rusak',
  'mediagoogle-maps-saja-tidak-cukup-untuk-toko': '/media/google-maps-saja-tidak-cukup-untuk-toko',
  'mediakenapa-toko-baru-di-madiun-sering-sepi': '/media/kenapa-toko-baru-di-madiun-sering-sepi',
  'neon-box-murah-terbaik-madiun-': '/media/neon-box-coffee-shop-iconic',
  'letter-sign-dari-lacos-membuat-lokasi-anda-mudah-ditemukan-1785723755094': '/media/letter-sign-membuat-lokasi-mudah-ditemukan',
  'papan-nama-di-2026-sudah-menjadi-bagian-dari-estetika-bangunan-1784958218772': '/media/papan-nama-bagian-dari-estetika-bangunan',
  // artikel yang bersaing dengan halaman layanannya sendiri — kalau dihapus di CMS, digabung ke layanan
  'jasa-neon-box-madiun-murah-dan-berkualitas': '/layanan/neon-box',
  'neon-box-led-madiun-untuk-toko-cafe-dan-tempat-usaha': '/layanan/neon-box',
  'jasa-pembuatan-neon-box-madiun': '/layanan/neon-box',
  'jasa-huruf-timbul-madiun-murah-dan-berkualitas': '/layanan/huruf-timbul',
  'huruf-timbul-untuk-toko-modern-madiun': '/layanan/huruf-timbul',
};

function canonicalPath(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (/^\/media\/[^/]+$/.test(clean)) return clean;
  return ROUTE_META[clean] ? clean : '/';
}

function pageUrl(pathname) {
  const clean = canonicalPath(pathname);
  return clean === '/' ? `${BASE}/` : `${BASE}${clean}`;
}

function routeMeta(path) {
  if (ROUTE_META[path]) return ROUTE_META[path];
  if (/^\/media\/[^/]+$/.test(path)) {
    return {
      title: 'Artikel LACOS Indonesia | Signage, Neon Sign & Branding Madiun',
      desc: 'Artikel LACOS Indonesia tentang signage, neon sign, huruf timbul, material produksi, dan branding visual untuk bisnis.',
    };
  }
  return ROUTE_META['/'];
}

function normalizedPath(pathname) {
  return (pathname || '/').replace(/\/+$/, '') || '/';
}

const LAYANAN_SLUGS = new Set([
  'neon-box', 'huruf-timbul', 'banner-spanduk', 'stiker-cutting', 'akrilik',
  'plakat-vandel', 'laser-cutting', 'papan-nama', 'cnc-router',
]);

function isLayananRoute(path) {
  const m = path.match(/^\/layanan\/([a-z0-9-]+)$/);
  return !!(m && LAYANAN_SLUGS.has(m[1]));
}

function isKnownRoute(pathname) {
  const clean = normalizedPath(pathname);
  return clean === '/' || Boolean(ROUTE_META[clean]) || /^\/media\/[^/]+$/.test(clean) || isLayananRoute(clean);
}

// Map URL path → static HTML file path in ASSETS
function staticPathForRoute(pathname) {
  const clean = normalizedPath(pathname);
  if (clean === '/')                              return '/index.html';
  if (clean === '/media')                         return '/media/index.html';
  if (/^\/media\/[^/]+$/.test(clean))            return '/media/article.html';
  if (isLayananRoute(clean))                      return `${clean}.html`;
  if (ROUTE_META[clean])                          return `${clean}.html`;
  return '/index.html';
}

function notFoundResponse() {
  return new Response(`<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Halaman Tidak Ditemukan | LACOS Indonesia</title>
<link rel="canonical" href="${BASE}/">
</head>
<body>
<main>
<h1>Halaman Tidak Ditemukan</h1>
<p>Halaman yang dicari tidak tersedia.</p>
<p><a href="${BASE}/">Kembali ke LACOS Indonesia</a></p>
</main>
</body>
</html>`, {
    status: 404,
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'public,max-age=300',
    },
  });
}

function replaceOrInsertHeadTag(html, pattern, replacement) {
  if (pattern.test(html)) return html.replace(pattern, replacement);
  return html.replace('</head>', `${replacement}\n</head>`);
}

function applyMeta(html, { title, desc, url, image }) {
  let out = html;
  out = replaceOrInsertHeadTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']description["'][^>]*>/i, `<meta name="description" content="${esc(desc)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:url["'][^>]*>/i, `<meta property="og:url" content="${esc(url)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:title["'][^>]*>/i, `<meta property="og:title" content="${esc(title)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:description["'][^>]*>/i, `<meta property="og:description" content="${esc(desc)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:title["'][^>]*>/i, `<meta name="twitter:title" content="${esc(title)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:description["'][^>]*>/i, `<meta name="twitter:description" content="${esc(desc)}">`);
  if (image) {
    out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image["'][^>]*>/i, `<meta property="og:image" content="${esc(image)}">`);
    out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:image["'][^>]*>/i, `<meta name="twitter:image" content="${esc(image)}">`);
  }
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']robots["'][^>]*>/i, `<meta name="robots" content="index, follow">`);
  out = replaceOrInsertHeadTag(out, /<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" id="canonical-tag" href="${esc(url)}">`);
  return out.replace('href="https://db-app-worker.lacosmadiun.workers.dev/sitemap.xml"', 'href="https://lacosindonesia.com/sitemap.xml"');
}

function applySpaMeta(html, pathname) {
  const path = canonicalPath(pathname);
  const meta = routeMeta(path);
  return applyMeta(html, { title: meta.title, desc: meta.desc, url: pageUrl(path) });
}

async function fetchAsset(request, env, filePath) {
  const res = await env.ASSETS.fetch(new Request(new URL(filePath, request.url).toString(), {
    headers: request.headers,
    method: 'GET',
  }));
  return { status: res.status, html: await res.text() };
}

const htmlResponse = (html, { status = 200, cache = 'public,max-age=300', robots = 'index, follow', extra = {} } = {}) =>
  new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': cache, 'X-Robots-Tag': robots, ...extra },
  });

async function ambilArtikel(path) {
  const res = await fetch(`${WORKER_API}${path}`, { cf: { cacheTtl: 60 } });
  return res;
}

// ── Teks ─────────────────────────────────────────────────────────────────────
function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Hanya izinkan skema URL aman untuk href link — blokir javascript:, data:, dll.
function safeHref(url) {
  const u = String(url || '').trim();
  return /^(https?:\/\/|mailto:|tel:|\/|#)/i.test(u) ? u : '#';
}
const safeSrc = (url) => { const u = String(url || '').trim(); return /^(https?:\/\/|\/)/i.test(u) ? u : ''; };

// Daftar kata kunci = ≥ 2 koma DAN tak satu pun bagiannya memuat kata sambung — SAMA DENGAN
// _isKwList() di cms/pages/blog.js (yang menolak menyimpannya) dan salinannya di media/article.html.
// Dulu cukup "≥ 2 koma": 21 dari 25 meta description artikel (kalimat biasa, mis. "…untuk toko,
// kafe, kantor, dan usaha…") dibuang dan diganti ringkasan (25 Nov 2026). Kosong = tidak dipakai.
const KATA_SAMBUNG = /\b(dengan|untuk|dalam|yang|adalah|agar|karena|sehingga|namun|tetapi|tapi|jika|ketika|saat|oleh|dari|kepada|terhadap|sebagai|secara|sudah|telah|akan|bisa|dapat|harus|perlu|sangat|lebih|juga|masih|dan |atau |and |with |for |the )\b/i;
function isKeywordList(s) {
  if (!s) return true;
  if ((s.match(/,/g) || []).length < 2) return false;
  return s.split(',').map((t) => t.trim()).filter(Boolean).every((seg) => !KATA_SAMBUNG.test(seg));
}

const rapikan = (s) => String(s || '').replace(/\s+/g, ' ').trim();
function potong(s, maks) {
  const t = rapikan(s);
  if (t.length <= maks) return t;
  const p = t.slice(0, maks + 1).replace(/\s+\S*$/, '');
  return (p || t.slice(0, maks)).replace(/[\s,;:–—-]+$/, '');
}

// SAMA DENGAN judulHalaman()/deskripsi() di media/article.html.
// Title: meta_title (kalau bukan daftar kata kunci) atau judul, akhiran merek apa pun dibuang,
// lalu " | LACOS Advertising" hanya kalau totalnya ≤ 60 karakter (batas tampil Google).
// meta_title yang berhenti DI TENGAH kata judul (generator lama memotong di karakter ke-60, mis.
// "…Panduan Memilih yan") diganti judul yang dipotong di batas kata. Meta yang berhenti di batas
// kata ("…Terlihat Sepi") memang sengaja dipendekkan → dipakai apa adanya.
const hurufSaja = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
function potonganJudul(judul, meta) {
  const j = rapikan(judul), target = hurufSaja(meta);
  if (!target || meta.length >= j.length || !hurufSaja(j).startsWith(target)) return false;
  let n = 0, i = 0;
  for (; i < j.length && n < target.length; i++) if (/[a-z0-9]/i.test(j[i])) n++;
  return /[a-z0-9]/i.test(j[i] || '');
}
function judulHalamanArtikel(a) {
  const meta = !isKeywordList(a.meta_title) ? rapikan(a.meta_title) : '';
  const potongan = !!meta && potonganJudul(a.judul, meta);
  const dasar = meta && !potongan ? meta : (potongan ? potong(a.judul, 60) : a.judul);
  let t = rapikan(dasar).replace(/\s*[|—–-]\s*lacos\b.*$/i, '').replace(/[.\s]+$/, '');
  if (!t) t = rapikan(a.judul);
  return t.length + MEREK.length + 3 <= 60 ? `${t} | ${MEREK}` : t;
}
// Description: meta_description atau ringkasan, spasi dirapikan, nomor telepon yang menempel
// ke titik dipisah, dipotong di batas kata ≤ 155 karakter.
function deskripsiArtikel(a) {
  const d = (!isKeywordList(a.meta_description) && a.meta_description) || a.ringkasan || a.judul || '';
  return potong(rapikan(d).replace(/([.!?])(?=\d)/g, '$1 '), 155);
}

// SAMA DENGAN LAYANAN di media/article.html dan worker/modules/auto-post.js.
const LAYANAN = [
  { slug: 'neon-box', nama: 'Neon Box', pola: /neon\s*-?box|neonbox|neon\s*-?(flex|sign)|lightbox|kotak\s+lampu/i },
  { slug: 'huruf-timbul', nama: 'Huruf Timbul', pola: /huruf\s*-?timbul|letter\s*(sign|timbul)/i },
  { slug: 'papan-nama', nama: 'Papan Nama', pola: /papan\s*-?nama|plang|signage|papan\s*-?petunjuk/i },
  { slug: 'plakat-vandel', nama: 'Plakat & Vandel', pola: /plakat|vandel|piala/i },
  { slug: 'akrilik', nama: 'Akrilik Custom', pola: /akrilik|acrylic|gantungan/i },
  { slug: 'banner-spanduk', nama: 'Banner & Spanduk', pola: /banner|spanduk|baliho|billboard/i },
  { slug: 'stiker-cutting', nama: 'Stiker Cutting', pola: /stiker|sticker/i },
  { slug: 'cnc-router', nama: 'CNC Router', pola: /\bcnc\b|router/i },
  { slug: 'laser-cutting', nama: 'Laser Cutting', pola: /laser|gravir/i },
];
function layananArtikel(a) {
  return LAYANAN.find((l) => l.pola.test(a.judul || ''))
    || LAYANAN.find((l) => l.pola.test(String(a.konten || '').slice(0, 800)))
    || null;
}
// Akhir isi artikel: "Layanan terkait" (kecuali isi sudah menautkan halaman itu) + ajakan datang ke
// workshop / WhatsApp — tujuan konversi pemilik (2026-11-25: datang ke lokasi atau kontak).
const PETA = 'https://maps.google.com/?cid=16327824644185725095';
function paragrafLayanan(a) {
  const l = layananArtikel(a);
  const svc = !l || String(a.konten || '').includes(`](/layanan/${l.slug})`) ? ''
    : `<p class="art-svc">Layanan terkait: <a href="/layanan/${l.slug}">${esc(l.nama)} LACOS Madiun</a> · <a href="/estimasi">Hitung estimasi harga</a></p>`;
  return svc + `<p class="art-visit"><strong>Mau lihat contoh bahan dan hasil jadinya langsung?</strong> Datang ke workshop LACOS di Jl. Panti Karya No.11, Mojorejo, Kota Madiun (Senin–Sabtu 08.00–16.00) — <a href="${PETA}" target="_blank" rel="noopener" data-track="arah_artikel">petunjuk arah Google Maps</a> · <a href="https://wa.me/6281803390888" target="_blank" rel="noopener" data-track="whatsapp_artikel">chat WhatsApp</a>.</p>`;
}

const tanggalId = (iso, bulan = 'long') => (iso ? new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: bulan, year: 'numeric', timeZone: 'Asia/Jakarta' }) : '');

// ── Markdown → HTML. SAMA DENGAN mdToHtml() di media/article.html ────────────
// Konten artikel = markdown MURNI → teks di-escape DULU sebelum transform, supaya raw HTML
// (mis. <script>, <img onerror>) jadi teks inert, bukan tag.
function slugify(s, usedSlugs) {
  let base = String(s || '').toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-');
  if (!base) base = 'bagian';
  let slug = base, n = 2;
  while (usedSlugs.has(slug)) { slug = `${base}-${n}`; n++; }
  usedSlugs.add(slug);
  return slug;
}
function inline(t, alt) {
  return esc(t)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, a, src) => safeSrc(src) ? `<img src="${safeSrc(src)}" alt="${a || esc(alt)}" loading="lazy" decoding="async">` : '')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[(.+?)\]\((.+?)\)/g, (m, text, href) => `<a href="${safeHref(href)}" rel="noopener">${text}</a>`);
}
function mdToHtml(md, headingsOut, title) {
  if (!md) return '';
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [], usedSlugs = new Set();
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  let open = null, seenContent = false;
  const close = () => { if (open) { out.push(`</${open}>`); open = null; } };
  const block = (tag) => { if (open !== tag) { close(); out.push(`<${tag}>`); open = tag; } };
  const isRow = (s) => /^\|.*\|$/.test(s);
  const isSep = (s) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(s);
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) { close(); continue; }
    // Baris pertama "# Judul" yang sama dengan judul artikel sudah tampil sebagai <h1>.
    if (!seenContent) { seenContent = true; if (/^# /.test(t) && norm(t.slice(2)) === norm(title)) continue; }
    if (isRow(t) && isSep((lines[i + 1] || '').trim())) {
      close();
      const rows = [];
      while (i < lines.length && isRow(lines[i].trim())) rows.push(lines[i++].trim());
      i--;
      const cells = (r) => r.slice(1, -1).split('|').map((c) => inline(c.trim(), title));
      const [head, , ...body] = rows;
      out.push(`<div class="art-table"><table><thead><tr>${cells(head).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { close(); out.push('<hr>'); continue; }
    if (/^#{3,6} /.test(t)) { close(); out.push(`<h3>${inline(t.replace(/^#+\s*/, ''), title)}</h3>`); continue; }
    if (/^#{1,2} /.test(t)) {
      close();
      const rawText = t.replace(/^#+\s*/, '');
      const id = slugify(rawText, usedSlugs);
      headingsOut.push({ id, text: rawText.replace(/[*_`]/g, '') });
      out.push(`<h2 id="${id}">${inline(rawText, title)}</h2>`);
      continue;
    }
    if (/^> ?/.test(t)) { block('blockquote'); out.push(`<p>${inline(t.replace(/^> ?/, ''), title)}</p>`); continue; }
    if (/^[-*+] /.test(t)) { block('ul'); out.push(`<li>${inline(t.slice(2), title)}</li>`); continue; }
    if (/^\d+[.)] /.test(t)) { block('ol'); out.push(`<li>${inline(t.replace(/^\d+[.)] /, ''), title)}</li>`); continue; }
    close();
    out.push(/^!\[[^\]]*\]\([^)\s]+\)$/.test(t) ? `<figure>${inline(t, title)}</figure>` : `<p>${inline(t, title)}</p>`);
  }
  close();
  return out.join('\n');
}

const jsonLd = (id, obj) => `<script type="application/ld+json" id="${id}">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
const dataSkrip = (nama, obj) => `<script>window.${nama}=${JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};</script>`;

// ── /media/:slug ─────────────────────────────────────────────────────────────
// Kartu "Artikel terkait" — SAMA DENGAN loadRelatedArticles() di media/article.html.
function artikelTerkait(a, slug, semua) {
  const others = (Array.isArray(semua) ? semua : []).filter((x) => x.slug && x.slug !== slug);
  let related = a.kategori ? others.filter((x) => x.kategori === a.kategori) : [];
  if (related.length < 3) related = related.concat(others.filter((x) => !related.includes(x)).slice(0, 3 - related.length));
  return related.slice(0, 3).map((r) => {
    const d = tanggalId(r.published_at, 'short');
    return `
        <a class="media-feat-card" href="/media/${encodeURIComponent(r.slug)}">
          ${safeSrc(r.foto_cover) ? `<img src="${esc(safeSrc(r.foto_cover))}" alt="${esc(r.judul)}" loading="lazy" decoding="async">` : ''}
          <div class="media-feat-info"><span class="media-cat">${esc(r.kategori || 'Artikel')}</span>${d ? `<span class="m-date">${esc(d)}</span>` : ''}<h3>${esc(r.judul)}</h3>${r.ringkasan ? `<p>${esc(r.ringkasan)}</p>` : ''}</div>
        </a>`;
  }).join('');
}

function renderArticlePage(html, a, slug, semua) {
  const url = `${BASE}/media/${slug}`;
  const title = judulHalamanArtikel(a);
  const desc = deskripsiArtikel(a);
  const cover = safeSrc(a.foto_cover);
  const date = tanggalId(a.published_at);
  const words = ((a.konten || '') + ' ' + (a.ringkasan || '')).trim().split(/\s+/).filter(Boolean).length;
  const readMin = Math.max(1, Math.round(words / 200));
  const headings = [];
  const bodyHtml = mdToHtml(a.konten || '', headings, a.judul) + paragrafLayanan(a);
  const toc = headings.length >= 2 ? `
      <details class="toc" id="articleToc" open>
        <summary><span class="t-mono">Daftar isi</span><svg aria-hidden="true"><use href="#i-plus"/></svg></summary>
        <nav aria-label="Daftar isi"><ol>
          ${headings.map((h) => `<li><a href="#${h.id}" data-toc-target="${h.id}">${esc(h.text)}</a></li>`).join('')}
        </ol></nav>
      </details>` : '';

  // SAMA DENGAN templat content.innerHTML di renderArticle() media/article.html (tanpa tombol
  // bagikan/ringkas AI — skrip halaman menambahkannya saat menyalakan halaman).
  const isi = `
      <header class="page-head art-head">
        <div class="wrap">
          <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Beranda</a><span aria-hidden="true">/</span><a href="/media">Artikel</a><span aria-hidden="true">/</span><span class="cur" aria-current="page">${esc(a.judul)}</span></nav>
          <span class="t-mono pill">${esc(a.kategori || 'Artikel')}</span>
          <h1 class="t-display-s art-title">${esc(a.judul)}</h1>
          <p class="t-mono art-meta">${date ? `<time datetime="${esc(a.published_at)}">${esc(date)}</time><span aria-hidden="true">·</span>` : ''}<span>${readMin} menit baca</span></p>
        </div>
      </header>
      ${cover ? `<figure class="wrap art-cover"><img src="${esc(cover)}" alt="${esc(a.judul)}" fetchpriority="high" decoding="async"></figure>` : ''}
      <div class="wrap grid art-layout">
        ${a.ringkasan ? `<p class="art-lead">${esc(a.ringkasan)}</p>` : ''}
        <aside class="art-aside">${toc}</aside>
        <div class="art-body">${bodyHtml}</div>
        <div class="art-share">
          <a class="arrow-link" href="/media">Semua artikel <svg aria-hidden="true"><use href="#i-arrow"/></svg></a>
        </div>
      </div>`;

  const schemas = [
    jsonLd('schema-article', {
      '@context': 'https://schema.org', '@type': 'Article',
      '@id': url + '#article',
      headline: rapikan(a.judul),
      description: desc,
      ...(cover ? { image: cover } : {}),
      url,
      datePublished: a.published_at || '',
      dateModified: a.updated_at || a.published_at || '',
      author: { '@type': 'Organization', '@id': BASE + '/#business', name: MEREK, url: BASE },
      publisher: { '@type': 'Organization', '@id': BASE + '/#business', name: MEREK, url: BASE, logo: { '@type': 'ImageObject', url: BASE + '/favicon.png' } },
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      inLanguage: 'id-ID',
      articleSection: a.kategori || 'Artikel',
      wordCount: words,
    }),
    jsonLd('schema-breadcrumb', {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Beranda', item: BASE + '/' },
        { '@type': 'ListItem', position: 2, name: 'Artikel', item: BASE + '/media' },
        { '@type': 'ListItem', position: 3, name: rapikan(a.judul), item: url },
      ],
    }),
  ].join('\n');

  const terkait = artikelTerkait(a, slug, semua);
  let out = applyMeta(html, { title, desc, url, image: cover || null });
  out = out.replace('</head>', `${schemas}\n</head>`);
  out = out.replace(/<article id="article-content"[^>]*>[\s\S]*?<\/article>/, `<article id="article-content" data-ssr="1">${isi}\n  </article>`);
  if (terkait) {
    out = out.replace(/(<section class="art-related" id="article-related"[^>]*?)\s+hidden>/, '$1>')
      .replace('<div class="rel-grid" id="rel-grid"></div>', `<div class="rel-grid" id="rel-grid">${terkait}</div>`);
  }
  const data = { ...a, slug };
  return out.replace('<!-- v2:scripts -->', `${dataSkrip('__ARTICLE__', data)}\n<!-- v2:scripts -->`);
}

async function serveArticle(request, env, slug) {
  let res;
  try { res = await ambilArtikel(`/public/articles/${encodeURIComponent(slug)}`); } catch (e) { res = null; }
  if (res && res.status === 404) {
    const tujuan = SLUG_LAMA[slug];
    if (tujuan) return Response.redirect(`${BASE}${tujuan}`, 301);
    return notFoundResponse();
  }
  // API bermasalah (bukan 404): sajikan kerangka halaman; skrip halaman mencoba mengambil sendiri.
  if (!res || !res.ok) return serveSpa(request, env, `/media/${slug}`, { cache: 'no-store' });
  const a = await res.json().catch(() => null);
  if (!a?.judul) return notFoundResponse();
  let semua = [];
  try { const r = await ambilArtikel('/public/articles'); if (r.ok) semua = await r.json(); } catch (e) { /* terkait kosong */ }
  const { html } = await fetchAsset(request, env, '/media/article.html');
  return htmlResponse(renderArticlePage(html, a, slug, semua), { extra: { 'X-Prerendered': 'article' } });
}

// ── /media: arsip semua artikel ─────────────────────────────────────────────
// Daftar kartu di /media dirender skrip dan dibuka 9 per 9 ("Tampilkan lebih banyak"), jadi
// artikel lama tidak punya tautan di halaman mana pun. Arsip ini (server, tidak disentuh skrip)
// menautkan SEMUA artikel.
function arsipArtikel(items) {
  if (!Array.isArray(items) || !items.length) return '';
  const li = items.filter((a) => a.slug && a.judul).map((a) => {
    const d = tanggalId(a.published_at, 'short');
    return `<li><a href="/media/${encodeURIComponent(a.slug)}">${esc(rapikan(a.judul))}</a>${d ? ` <span class="t-muted">· ${esc(d)}</span>` : ''}</li>`;
  }).join('');
  return `<nav class="m-arsip" aria-labelledby="m-arsip-title"><h2 class="t-mono m-sub" id="m-arsip-title">Arsip semua artikel</h2><ul>${li}</ul></nav>`;
}

async function serveMedia(request, env) {
  const { html } = await fetchAsset(request, env, '/media/index.html');
  let items = [];
  try { const r = await ambilArtikel('/public/articles'); if (r.ok) items = await r.json(); } catch (e) { /* arsip kosong */ }
  const out = applySpaMeta(html, '/media').replace(/<!-- ssr:arsip -->[\s\S]*?<!-- \/ssr:arsip -->/, `<!-- ssr:arsip -->${arsipArtikel(items)}<!-- /ssr:arsip -->`);
  return htmlResponse(out, { extra: { 'X-Prerendered': 'media' } });
}

// ── Beranda: 4 kartu artikel terbaru ────────────────────────────────────────
// SAMA DENGAN blok "Artikel terbaru" di index.html (skrip itu melewati fetch kalau kartu sudah ada).
async function injectHomeMediaCards(html) {
  try {
    const res = await ambilArtikel('/public/articles');
    if (!res.ok) return html;
    const items = await res.json();
    if (!Array.isArray(items) || !items.length) return html;
    const img = (u, alt) => (safeSrc(u) ? `<img src="${esc(safeSrc(u))}" alt="${esc(alt)}" loading="lazy" decoding="async">` : '');
    const f = items[0];
    const featuredHtml = `<a class="media-feat-card" href="/media/${esc(f.slug)}">${img(f.foto_cover, f.judul)}<div class="media-feat-info"><span class="media-cat">${esc(f.kategori || 'News')}</span><h3>${esc(f.judul)}</h3><p>${esc(f.ringkasan || '')}</p></div></a>`;
    const sidebarHtml = items.slice(1, 4).map((a) => `<a class="side-news-item" href="/media/${esc(a.slug)}">${img(a.foto_cover, a.judul)}<div class="side-news-info"><h4>${esc(a.judul)}</h4><span>${esc(a.kategori || 'Artikel')}</span></div></a>`).join('');
    return html
      .replace('<div id="home-media-featured"></div>', `<div id="home-media-featured">${featuredHtml}</div>`)
      .replace('<div class="side-news" id="home-media-sidebar"></div>', `<div class="side-news" id="home-media-sidebar">${sidebarHtml}</div>`);
  } catch (e) {
    return html;
  }
}

// ── Halaman statis / SPA ────────────────────────────────────────────────────
async function serveSpa(request, env, pathname, { cache } = {}) {
  const clean = normalizedPath(pathname);
  const { status, html } = await fetchAsset(request, env, staticPathForRoute(pathname));
  if (clean === '/') {
    const out = applySpaMeta(await injectHomeMediaCards(html), '/');
    return htmlResponse(out, { status, cache: cache || 'public,max-age=300', extra: { 'X-Prerendered': 'home' } });
  }
  // Kerangka artikel (API gagal): canonical server-side per slug, isi diambil skrip halaman.
  if (/^\/media\/[^/]+$/.test(clean)) return htmlResponse(applySpaMeta(html, pathname), { status, cache: cache || 'no-store' });
  return htmlResponse(html, { status, cache: cache || 'no-store' });
}

// /shop tanpa produk = halaman tipis: noindex,follow dan keluar dari sitemap sampai ada produk.
async function shopKosong() {
  try {
    const res = await fetch(`${WORKER_API}/public/shop`, { cf: { cacheTtl: 300 } });
    if (!res.ok) return false;
    const items = await res.json();
    return Array.isArray(items) && items.length === 0;
  } catch (e) {
    return false;
  }
}

async function serveSitemap() {
  const staticPages = [
    { loc: BASE + '/',                        changefreq: 'weekly',  priority: '1.0' },
    { loc: BASE + '/portfolio',               changefreq: 'weekly',  priority: '0.9' },
    { loc: BASE + '/media',                   changefreq: 'daily',   priority: '0.8' },
    { loc: BASE + '/shop',                    changefreq: 'weekly',  priority: '0.6' },
    { loc: BASE + '/kontak',                  changefreq: 'monthly', priority: '0.7' },
    { loc: BASE + '/estimasi',                changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/neon-box',        changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/huruf-timbul',    changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/banner-spanduk',  changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/stiker-cutting',  changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/akrilik',         changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/plakat-vandel',   changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/laser-cutting',   changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/cnc-router',      changefreq: 'monthly', priority: '0.9' },
    { loc: BASE + '/layanan/papan-nama',      changefreq: 'monthly', priority: '0.8' },
  ];

  // Artikel gagal diambil → 503, BUKAN sitemap tanpa artikel (dulu begitu, tersimpan cache 1 jam).
  let articles;
  try {
    const res = await fetch(`${WORKER_API}/public/articles`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    articles = await res.json();
    if (!Array.isArray(articles)) throw new Error('bukan array');
  } catch (e) {
    console.error('[sitemap]', e);
    return new Response('Sitemap sementara tidak tersedia', { status: 503, headers: { 'Retry-After': '600', 'Cache-Control': 'no-store' } });
  }
  const tanpaShop = await shopKosong();

  const urlEntries = [
    ...staticPages.filter((p) => !(tanpaShop && p.loc === BASE + '/shop')).map((p) =>
      `  <url>\n    <loc>${p.loc}</loc>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`
    ),
    ...articles
      .filter((a) => a.slug)
      .map((a) => {
        const lastmod = (a.updated_at || a.published_at || '').substring(0, 10);
        return `  <url>\n    <loc>${BASE}/media/${esc(a.slug)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`;
      }),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public,max-age=3600',
    },
  });
}

function pathVariants(path) {
  const variants = new Set([path || '/']);
  for (let i = 0; i < 3; i++) {
    for (const v of [...variants]) {
      try { variants.add(decodeURIComponent(v)); } catch (e) {}
    }
  }
  return [...variants];
}

const KNOWN_BAD_UNIT_PATHS = new Set([
  '/pcs',
  '/m%c2%b2',
  '/m%c3%82%c2%b2',
  '/m%c3%83%c2%82%c3%82%c2%b2',
]);

function isKnownBadUnitPath(path) {
  return pathVariants(path).some(candidate => {
    const raw = String(candidate || '');
    const normalized = raw.toLowerCase();
    const encoded = encodeURI(raw).toLowerCase();
    return KNOWN_BAD_UNIT_PATHS.has(normalized) || KNOWN_BAD_UNIT_PATHS.has(encoded);
  });
}

async function portfolioBrandExists(brandSlug) {
  const slug = String(brandSlug || '').trim();
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return false;
  try {
    const res = await fetch(`${WORKER_API}/public/portfolio?brand=${encodeURIComponent(slug)}`);
    if (!res.ok) return true;
    const items = await res.json();
    return Array.isArray(items) && items.length > 0;
  } catch (e) {
    console.error('[portfolio-brand-exists]', e);
    return true;
  }
}

// Hanya domain produksi yang boleh di-index. Preview branch (*.lacos-landing.pages.dev)
// dan alias pages.dev produksi menyajikan isi yang sama — tanpa ini Google bisa
// mengindeks salinan situs, atau pratinjau desain yang belum dirilis.
const INDEXABLE_HOST = 'lacosindonesia.com';

// `_headers` tidak berlaku untuk respons Function (semua halaman HTML lewat sini), jadi header
// keamanan dipasang di sini. X-Frame-Options sengaja tidak — belum dipastikan tidak ada yang
// menyematkan halaman ini.
const HEADER_KEAMANAN = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000',
};

export async function onRequest(context) {
  const res = await handleRequest(context);
  const out = new Response(res.body, res);
  if ((out.headers.get('Content-Type') || '').includes('text/html')) {
    for (const [k, v] of Object.entries(HEADER_KEAMANAN)) if (!out.headers.has(k)) out.headers.set(k, v);
  }
  if (new URL(context.request.url).hostname !== INDEXABLE_HOST) out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return out;
}

async function handleRequest({ request, env }) {
  const url  = new URL(request.url);
  const path = url.pathname;

  if (url.hostname === 'www.lacosindonesia.com') {
    return Response.redirect(`${BASE}${url.pathname}${url.search}`, 301);
  }

  // Deep link lama (QR di PDF brief) menunjuk ke /?p=... — simulator sekarang di /estimasi
  if (path === '/' && url.searchParams.has('p')) {
    return Response.redirect(`${BASE}/estimasi${url.search}`, 301);
  }

  // Path lama era sebelum rebuild multipage (masih ke-crawl/404 di GSC) —
  // arahkan ke pengganti yang relevan, bukan biarkan 404.
  if (path === '/public/estimate') {
    return Response.redirect(`${BASE}/estimasi`, 301);
  }
  if (path === '/public/newsletter') {
    return Response.redirect(`${BASE}/`, 301);
  }

  if (isKnownBadUnitPath(path)) {
    return Response.redirect(`${BASE}/`, 301);
  }

  // Satu URL per halaman: /kontak/ dan /media/x/ dulu 200 (duplikat), sekarang 301 ke tanpa garis miring.
  if (path.length > 1 && path.endsWith('/') && !/^\/(cdn-cgi|assets)\//.test(path)) {
    return Response.redirect(`${BASE}${path.replace(/\/+$/, '')}${url.search}`, 301);
  }

  // Sitemap disajikan dari domain utama supaya GSC tidak melihat canonical silang host.
  if (path === '/sitemap.xml') {
    return serveSitemap();
  }

  // Berkas kerja yang ikut terunggah ke Pages tidak untuk publik.
  if (/^\/(package(-lock)?\.json|tools\/|functions\/|node_modules\/)/i.test(path)) {
    return notFoundResponse();
  }

  // Static assets → serve langsung dari ASSETS.
  //
  // Kalau filenya tidak ada, CF Pages diam-diam jatuh ke fallback SPA: mengirim
  // index.html dengan status 200, bukan 404. Akibatnya SEMUA path karangan
  // berekstensi statis (/ngawur.txt, /apa-saja.json) tampak sebagai halaman
  // valid berisi duplikat homepage — jumlahnya tak terbatas dan memakan crawl
  // budget, padahal 16 halaman asli masih antre belum pernah di-crawl.
  //
  // Dideteksi lewat Content-Type: tidak ada satu pun ekstensi di daftar ini yang
  // sah menghasilkan text/html, jadi html = pasti fallback.
  if (/\.(js|css|png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|otf|map|txt|json|xml)$/i.test(path)) {
    const assetRes = await env.ASSETS.fetch(request);
    if ((assetRes.headers.get('Content-Type') || '').includes('text/html')) {
      return notFoundResponse();
    }
    return assetRes;
  }

  if (!isKnownRoute(path)) {
    return notFoundResponse();
  }

  if (path === '/portfolio' && url.searchParams.has('brand')) {
    const brand = url.searchParams.get('brand') || '';
    if (!(await portfolioBrandExists(brand))) {
      return notFoundResponse();
    }
  }

  const articleMatch = path.match(/^\/media\/([^/]+)$/);
  if (articleMatch) {
    let slug = articleMatch[1];
    try { slug = decodeURIComponent(slug); } catch (e) { /* biarkan apa adanya */ }
    return serveArticle(request, env, slug);
  }

  if (path === '/media') return serveMedia(request, env);

  if (path === '/shop' && await shopKosong()) {
    const res = await serveSpa(request, env, path);
    res.headers.set('X-Robots-Tag', 'noindex, follow');
    return res;
  }

  return serveSpa(request, env, path);
}
