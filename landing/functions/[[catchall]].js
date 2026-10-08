/**
 * Cloudflare Pages Function — catch-all middleware
 *
 * Bot (Googlebot, dll) → pre-render HTML statis berisi konten lengkap
 * Human → serve SPA (index.html) seperti biasa
 */

const WORKER_API = 'https://db-app-worker.lacosmadiun.workers.dev';
const BASE       = 'https://lacosindonesia.com';

// Catatan: GPTBot, Google-Extended, ClaudeBot, dll (training scraper) SENGAJA
// tidak dimasukkan sini — mereka sudah diblokir total lewat robots.txt.
// Yang ditambahkan di bawah ini khusus AI live-fetch/search agent (dipanggil
// saat user nanya AI assistant buat baca/ringkas halaman ini secara langsung)
// — beda dari training crawler, dan justru perlu dikasih HTML lengkap.
const BOT_RE = /googlebot|google-inspectiontool|google-extended|bingbot|yandexbot|duckduckbot|slurp|baiduspider|facebookexternalhit|twitterbot|rogerbot|semrushbot|linkedinbot|embedly|quora.link.preview|showyoubot|outbrain|pinterest|slackbot|vkshare|w3c_validator|whatsapp|telegrambot|applebot|msnbot|ia_archiver|chatgpt-user|oai-searchbot|perplexitybot|perplexity-user|claude-user|claude-searchbot/i;

function isBot(ua) { return BOT_RE.test(ua || ''); }

const ROUTE_META = {
  '/': {
    title: 'LACOS Advertising Madiun | Jasa Neon Box, Papan Nama Toko & Huruf Timbul',
    desc: 'Membantu bisnis tampil lebih profesional, mudah dikenali, dan dipercaya lewat solusi visual branding di Madiun, mulai dari neon box, papan nama toko, hingga huruf timbul.',
  },
  '/portfolio': {
    title: 'Portfolio Karya LACOS Indonesia | Signage & Branding Madiun',
    desc: 'Koleksi karya signage, neon sign, CNC, booth, dan branding premium oleh LACOS Indonesia di Madiun, Jawa Timur.',
  },
  '/media': {
    title: 'Media LACOS Indonesia | Artikel Signage, Neon Sign & Material',
    desc: 'Artikel dan insight LACOS Indonesia tentang signage, neon sign, material produksi, CNC, dan branding visual untuk bisnis.',
  },
  '/shop': {
    title: 'Shop Supply LACOS Indonesia | Material Signage & Lighting',
    desc: 'Material produksi, komponen lighting, dan perlengkapan signage pilihan untuk kebutuhan workshop kreatif.',
  },
  '/kontak': {
    title: 'Kontak LACOS Indonesia | Konsultasi Signage & Neon Box Madiun',
    desc: 'Hubungi LACOS Indonesia untuk konsultasi neon box, papan nama toko, huruf timbul, signage, dan branding visual di Madiun.',
  },
  '/estimasi': {
    title: 'Estimasi Harga Neon Box, Huruf Timbul & Signage Online | LACOS Madiun',
    desc: 'Hitung estimasi harga neon box, huruf timbul, banner, dan akrilik secara instan. Pilih produk, masukkan ukuran, dapatkan estimasi harga dan brief PDF.',
  },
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
  'plakat-vandel', 'laser-cutting', 'papan-nama',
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

function applySpaMeta(html, pathname) {
  const path = canonicalPath(pathname);
  const meta = routeMeta(path);
  const url = pageUrl(path);
  let out = html;

  out = replaceOrInsertHeadTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${esc(meta.title)}</title>`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']description["'][^>]*>/i, `<meta name="description" content="${esc(meta.desc)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:url["'][^>]*>/i, `<meta property="og:url" content="${esc(url)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:title["'][^>]*>/i, `<meta property="og:title" content="${esc(meta.title)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:description["'][^>]*>/i, `<meta property="og:description" content="${esc(meta.desc)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:title["'][^>]*>/i, `<meta name="twitter:title" content="${esc(meta.title)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:description["'][^>]*>/i, `<meta name="twitter:description" content="${esc(meta.desc)}">`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']robots["'][^>]*>/i, `<meta name="robots" content="index, follow">`);
  out = replaceOrInsertHeadTag(out, /<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" id="canonical-tag" href="${esc(url)}">`);
  out = out.replace('href="https://db-app-worker.lacosmadiun.workers.dev/sitemap.xml"', 'href="https://lacosindonesia.com/sitemap.xml"');
  return out;
}

async function serveSpa(request, env, pathname) {
  const clean    = normalizedPath(pathname);
  // Apply canonical/meta injection for homepage AND article pages.
  // Article pages have a wrong hardcoded canonical in article.html (/media instead of /media/:slug).
  // applySpaMeta replaces it with the correct URL before the page reaches any crawler.
  const isSpa    = clean === '/' || /^\/media\/[^/]+$/.test(clean);
  const filePath = staticPathForRoute(pathname);

  const fileRequest = new Request(new URL(filePath, request.url).toString(), {
    headers: request.headers,
    method: request.method,
  });
  const res  = await env.ASSETS.fetch(fileRequest);
  const html = await res.text();

  return new Response(isSpa ? applySpaMeta(html, pathname) : html, {
    status: res.status,
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': isSpa ? 'public,max-age=300' : 'no-store',
      'X-Robots-Tag': 'index, follow',
    },
  });
}

async function serveSitemap() {
  const staticPages = [
    { loc: BASE + '/',                        changefreq: 'weekly',  priority: '1.0' },
    { loc: BASE + '/portfolio',               changefreq: 'weekly',  priority: '0.9' },
    { loc: BASE + '/media',                   changefreq: 'daily',   priority: '0.8' },
    { loc: BASE + '/shop',                    changefreq: 'weekly',  priority: '0.9' },
    { loc: BASE + '/kontak',                  changefreq: 'monthly', priority: '0.7' },
    { loc: BASE + '/estimasi',                changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/neon-box',        changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/huruf-timbul',    changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/banner-spanduk',  changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/stiker-cutting',  changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/akrilik',         changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/plakat-vandel',   changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/laser-cutting',   changefreq: 'monthly', priority: '0.8' },
    { loc: BASE + '/layanan/papan-nama',      changefreq: 'monthly', priority: '0.8' },
  ];

  let articles = [];
  try {
    const res = await fetch(`${WORKER_API}/public/articles`);
    if (res.ok) articles = await res.json();
  } catch (e) {}

  const urlEntries = [
    ...staticPages.map(p =>
      `  <url>\n    <loc>${p.loc}</loc>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`
    ),
    ...articles
      .filter(a => a.slug)
      .map(a => {
        const lastmod = (a.published_at || '').substring(0, 10);
        return `  <url>\n    <loc>${BASE}/media/${a.slug}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`;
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

// Escape HTML entities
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

// Basic Markdown → HTML (untuk konten artikel).
// PENTING: konten artikel adalah markdown MURNI (bukan HTML) — jadi teks tiap
// baris di-escape DULU sebelum transform markdown, supaya raw HTML apa pun
// (mis. <script>, <img onerror>) jadi teks inert, bukan tag yang dieksekusi.
function md2html(md) {
  if (!md) return '';
  const lines = md.split('\n');
  const out = [];
  let inList = false;

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      if (inList) { out.push('</ul>'); inList = false; }
      continue;
    }
    const p = esc(t)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\[(.+?)\]\((.+?)\)/g, (m, text, href) => `<a href="${safeHref(href)}" rel="noopener">${text}</a>`);

    if (/^### /.test(t)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h3>${p.slice(4)}</h3>`);
    } else if (/^## /.test(t)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h2>${p.slice(3)}</h2>`);
    } else if (/^# /.test(t)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h2>${p.slice(2)}</h2>`);
    } else if (/^[-*] /.test(t)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${p.slice(2)}</li>`);
    } else {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<p>${p}</p>`);
    }
  }
  if (inList) out.push('</ul>');
  return out.join('\n');
}

// Deteksi keyword-stuffed string (≥2 koma = kemungkinan daftar keyword)
function isKeywordList(s) {
  return !s || (s.match(/,/g) || []).length >= 2;
}

function withBrandSuffix(title) {
  const clean = String(title || '').trim();
  if (!clean) return 'LACOS Indonesia';
  return /lacos/i.test(clean) ? clean : `${clean} - LACOS Indonesia`;
}

// Base HTML shell untuk semua pre-rendered pages
function baseHtml({ title, desc, image, url, schemas = [], bodyHtml, ogType = 'website' }) {
  const schemaScripts = schemas
    // Escape `<` jadi < supaya nilai user-controlled (mis. judul artikel yang
    // memuat `</script>`) tidak bisa breakout dari tag <script type=ld+json>.
    .map(s => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`)
    .join('\n');
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image || BASE + '/favicon.png')}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="${ogType}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image || BASE + '/favicon.png')}">
<link rel="canonical" href="${esc(url)}">
<link rel="sitemap" type="application/xml" href="${BASE}/sitemap.xml">
<link rel="icon" href="${BASE}/favicon.png">
${schemaScripts}
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:0 auto;padding:20px 16px;color:#111;line-height:1.75;font-size:16px}
header{padding:14px 0;border-bottom:2px solid #111;margin-bottom:36px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
.logo{font-weight:800;font-size:18px;text-decoration:none;color:#111}
nav{font-size:13px;color:#666}
nav a{color:#666;text-decoration:none}
nav a:hover{color:#e5a800}
h1{font-size:clamp(1.6rem,4vw,2.4rem);font-weight:800;margin-bottom:14px;line-height:1.2}
h2{font-size:1.3rem;font-weight:700;margin:28px 0 10px}
h3{font-size:1.1rem;font-weight:600;margin:20px 0 8px}
p{margin:10px 0}
img{max-width:100%;border-radius:8px;display:block;margin:16px 0}
.cover{width:100%;height:400px;object-fit:cover;border-radius:10px;margin-bottom:24px}
.meta{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:20px;font-size:13px;color:#666}
.cat{background:#f0f0f0;padding:3px 12px;border-radius:20px;font-weight:600;color:#333}
.lead{font-size:1.1rem;color:#444;margin-bottom:24px;line-height:1.7;font-style:italic}
ul{padding-left:22px;margin:12px 0}
li{margin:5px 0}
strong{font-weight:700}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:18px;list-style:none;padding:0;margin-top:24px}
.grid li{border:1px solid #e5e5e5;border-radius:10px;overflow:hidden}
.grid li img{width:100%;height:170px;object-fit:cover;display:block}
.grid li div{padding:12px}
.grid li strong{font-size:14px}
.grid li small{color:#888;font-size:12px;display:block;margin-top:2px}
footer{margin-top:60px;padding:20px 0;border-top:1px solid #e5e5e5;font-size:13px;color:#888;text-align:center}
footer a{color:#666;text-decoration:none;margin:0 6px}
footer a:hover{color:#111}
</style>
</head>
<body>
<header>
  <a class="logo" href="${BASE}">▲ LACOS</a>
  <nav>${bodyHtml._nav || ''}</nav>
</header>
<main>${bodyHtml._main || bodyHtml}</main>
<footer>
  <p><strong>LACOS Indonesia</strong> — Signage, Neon Sign &amp; Branding Premium Madiun</p>
  <p style="margin-top:6px">
    <a href="${BASE}">Beranda</a>
    <a href="${BASE}/portfolio">Portfolio</a>
    <a href="${BASE}/media">Media &amp; Blog</a>
    <a href="${BASE}/kontak">Kontak</a>
  </p>
</footer>
</body>
</html>`;
}

// ── PRE-RENDER: ARTIKEL ───────────────────────────────────────────────────────
async function renderArticle(slug) {
  const res = await fetch(`${WORKER_API}/public/articles/${encodeURIComponent(slug)}`);
  if (!res.ok) return null;
  const a = await res.json();
  if (!a?.judul) return null;

  const url   = `${BASE}/media/${slug}`;
  const title = withBrandSuffix(!isKeywordList(a.meta_title) ? a.meta_title : a.judul);
  const desc  = (!isKeywordList(a.meta_description) ? a.meta_description : null) || a.ringkasan || '';
  const image = a.foto_cover || `${BASE}/favicon.png`;
  const dateStr = a.published_at
    ? new Date(a.published_at).toLocaleDateString('id-ID', { day:'numeric', month:'long', year:'numeric' })
    : '';

  const schemas = [
    {
      '@context': 'https://schema.org', '@type': 'Article',
      '@id': url + '#article',
      'headline': a.judul,
      'description': desc,
      'image': { '@type': 'ImageObject', 'url': image, 'width': 1200, 'height': 630 },
      'url': url,
      'datePublished': a.published_at || '',
      'dateModified':  a.updated_at   || a.published_at || '',
      'author':    { '@type': 'Organization', '@id': BASE + '/#business', 'name': 'LACOS Indonesia', 'url': BASE },
      'publisher': { '@type': 'Organization', '@id': BASE + '/#business', 'name': 'LACOS Indonesia', 'url': BASE, 'logo': { '@type': 'ImageObject', 'url': BASE + '/favicon.png' } },
      'mainEntityOfPage': { '@type': 'WebPage', '@id': url },
      'inLanguage': 'id-ID',
      'articleSection': a.kategori || 'Artikel',
      'keywords': [a.kategori, 'LACOS', 'Madiun', 'signage'].filter(Boolean).join(', '),
      'wordCount': ((a.konten || '') + ' ' + (a.ringkasan || '')).trim().split(/\s+/).filter(Boolean).length,
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Beranda',     'item': BASE + '/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Media & Blog','item': BASE + '/media' },
        { '@type': 'ListItem', 'position': 3, 'name': a.judul,       'item': url },
      ],
    },
  ];

  const nav  = `<a href="${BASE}">Beranda</a> › <a href="${BASE}/media">Media</a> › ${esc(a.judul)}`;
  const main = `
    ${a.foto_cover ? `<img class="cover" src="${esc(a.foto_cover)}" alt="${esc(a.judul)}">` : ''}
    <h1>${esc(a.judul)}</h1>
    <div class="meta">
      ${a.kategori ? `<span class="cat">${esc(a.kategori)}</span>` : ''}
      ${dateStr    ? `<span>📅 ${dateStr}</span>` : ''}
    </div>
    ${a.ringkasan ? `<p class="lead">${esc(a.ringkasan)}</p>` : ''}
    <div class="content">${md2html(a.konten || '')}</div>`;

  const html = baseHtml({ title, desc, image, url, schemas, bodyHtml: { _nav: nav, _main: main }, ogType: 'article' });
  return html;
}

// Suntik 4 kartu artikel terbaru ke section "Media & Updates" di homepage
// (id="home-media-featured" / "home-media-sidebar") — section ini normalnya
// diisi client-JS (renderMediaHome() di index.html), jadi bot yang gak
// nunggu render JS gak pernah lihat link ke artikel dari homepage sama
// sekali. Homepage itu halaman paling sering di-crawl, jadi link artikel
// baru di sini bantu dia lebih cepat "ditemukan" Google dibanding cuma
// numpang lewat /media.
async function injectHomeMediaCards(html) {
  try {
    const res = await fetch(`${WORKER_API}/public/articles`);
    if (!res.ok) return html;
    const items = await res.json();
    if (!Array.isArray(items) || !items.length) return html;

    const f = items[0];
    const featuredHtml = `<a class="media-feat-card" href="${BASE}/media/${esc(f.slug)}">
      ${f.foto_cover ? `<img src="${esc(f.foto_cover)}" alt="${esc(f.judul)}" loading="lazy" decoding="async">` : ''}
      <div class="media-feat-info">
        <span class="media-cat">${esc(f.kategori || 'News')}</span>
        <h3>${esc(f.judul)}</h3>
        <p>${esc(f.ringkasan || '')}</p>
      </div>
    </a>`;

    const sidebarHtml = items.slice(1, 4).map(a => `
      <a class="side-news-item" href="${BASE}/media/${esc(a.slug)}">
        ${a.foto_cover ? `<img src="${esc(a.foto_cover)}" alt="${esc(a.judul)}" loading="lazy" decoding="async">` : ''}
        <div class="side-news-info">
          <h4>${esc(a.judul)}</h4>
          <span>${esc(a.kategori || 'Artikel')}</span>
        </div>
      </a>`).join('');

    return html
      .replace('<div id="home-media-featured"></div>', `<div id="home-media-featured">${featuredHtml}</div>`)
      .replace('<div class="side-news" id="home-media-sidebar"></div>', `<div class="side-news" id="home-media-sidebar">${sidebarHtml}</div>`);
  } catch (e) {
    return html;
  }
}

// ── PRE-RENDER: MEDIA LISTING ────────────────────────────────────────────────
async function renderMedia() {
  const res = await fetch(`${WORKER_API}/public/articles`);
  if (!res.ok) return null;
  const items = await res.json();
  if (!Array.isArray(items)) return null;

  const url   = `${BASE}/media`;
  const title = 'Media & Blog LACOS Indonesia | Artikel Signage, Neon Sign & Material';
  const desc  = 'Artikel dan insight LACOS Indonesia tentang signage, neon sign, material produksi, CNC, dan branding visual untuk bisnis di Madiun & Jawa Timur.';

  const schemas = [
    {
      '@context': 'https://schema.org', '@type': 'Blog',
      '@id': url + '#blog',
      'name': title,
      'description': desc,
      'url': url,
      'publisher': { '@type': 'Organization', '@id': BASE + '/#business', 'name': 'LACOS Indonesia', 'url': BASE },
      'blogPost': items.slice(0, 20).map(a => ({
        '@type': 'BlogPosting',
        'headline': a.judul,
        'url': `${BASE}/media/${a.slug}`,
        'description': a.ringkasan || '',
        'image': a.foto_cover || '',
        'datePublished': a.published_at || '',
        'author': { '@id': BASE + '/#business' },
      })),
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Beranda', 'item': BASE + '/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Media & Blog', 'item': url },
      ],
    },
  ];

  const itemsHtml = items.slice(0, 30).map(a => {
    const dateStr = a.published_at
      ? new Date(a.published_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
      : '';
    return `<li>
      ${a.foto_cover ? `<img src="${esc(a.foto_cover)}" alt="${esc(a.judul)}" loading="lazy">` : ''}
      <div>
        <strong><a href="${BASE}/media/${esc(a.slug)}" style="text-decoration:none;color:inherit">${esc(a.judul)}</a></strong>
        ${a.kategori ? `<small>${esc(a.kategori)}</small>` : ''}
        ${dateStr    ? `<small>${dateStr}</small>` : ''}
        ${a.ringkasan ? `<small style="display:block;margin-top:4px;color:#555">${esc(a.ringkasan)}</small>` : ''}
      </div>
    </li>`;
  }).join('');

  const nav  = `<a href="${BASE}">Beranda</a> › Media & Blog`;
  const main = `
    <h1>${esc(title)}</h1>
    <p>${esc(desc)}</p>
    ${items.length ? `<ul class="grid">${itemsHtml}</ul>` : '<p>Belum ada artikel yang dipublikasikan.</p>'}`;

  return baseHtml({ title, desc, url, schemas, bodyHtml: { _nav: nav, _main: main } });
}

// ── PRE-RENDER: PORTFOLIO ─────────────────────────────────────────────────────
async function renderPortfolio(brandSlug) {
  if (brandSlug && !/^[a-z0-9-]+$/i.test(brandSlug)) return null;

  let apiUrl = `${WORKER_API}/public/portfolio`;
  if (brandSlug) apiUrl += `?brand=${encodeURIComponent(brandSlug)}`;

  const res = await fetch(apiUrl);
  if (!res.ok) return null;
  const items = await res.json();
  if (!Array.isArray(items)) return null;
  if (brandSlug && items.length === 0) return null;

  const url   = brandSlug ? `${BASE}/portfolio?brand=${encodeURIComponent(brandSlug)}` : `${BASE}/portfolio`;
  const title = brandSlug
    ? `Portfolio LACOS untuk ${brandSlug} — Signage & Branding Madiun`
    : 'Portfolio Karya LACOS Indonesia — Signage & Branding Madiun';
  const desc  = brandSlug
    ? `Karya signage dan branding LACOS Indonesia untuk ${brandSlug}. Neon sign, signage, CNC, dan interior premium.`
    : 'Koleksi karya signage, neon sign, CNC, dan branding premium oleh LACOS Indonesia di Madiun, Jawa Timur.';

  const crumbs = [
    { '@type': 'ListItem', 'position': 1, 'name': 'Beranda',   'item': BASE + '/' },
    { '@type': 'ListItem', 'position': 2, 'name': 'Portfolio', 'item': BASE + '/portfolio' },
  ];
  if (brandSlug) crumbs.push({ '@type': 'ListItem', 'position': 3, 'name': brandSlug, 'item': url });

  const schemas = [
    {
      '@context': 'https://schema.org', '@type': 'CollectionPage',
      'name': title, 'description': desc, 'url': url,
      'publisher': { '@id': BASE + '/#business' },
      'hasPart': items.slice(0, 20).map(p => ({
        '@type': 'CreativeWork',
        'name': p.judul,
        'description': p.deskripsi || p.kategori || '',
        'image': (Array.isArray(p.foto_urls) && p.foto_urls[0]) || p.foto_url || '',
        'creator': { '@id': BASE + '/#business' },
      })),
    },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': crumbs },
  ];

  const itemsHtml = items.slice(0, 24).map(p => {
    const cover = (Array.isArray(p.foto_urls) && p.foto_urls[0]) || p.foto_url || '';
    return `<li>
      ${cover ? `<img src="${esc(cover)}" alt="${esc(p.judul)}" loading="lazy">` : ''}
      <div>
        <strong>${esc(p.judul)}</strong>
        ${p.kategori  ? `<small>${esc(p.kategori)}</small>`  : ''}
        ${p.deskripsi ? `<small>${esc(p.deskripsi)}</small>` : ''}
      </div>
    </li>`;
  }).join('');

  const nav  = brandSlug
    ? `<a href="${BASE}">Beranda</a> › <a href="${BASE}/portfolio">Portfolio</a> › ${esc(brandSlug)}`
    : `<a href="${BASE}">Beranda</a> › Portfolio`;
  const main = `
    <h1>${esc(title)}</h1>
    <p>${esc(desc)}</p>
    ${items.length ? `<ul class="grid">${itemsHtml}</ul>` : '<p>Belum ada karya yang dipublikasikan.</p>'}`;

  return baseHtml({ title, desc, url, schemas, bodyHtml: { _nav: nav, _main: main } });
}

// ── MAIN HANDLER ──────────────────────────────────────────────────────────────
// Pre-render shop supaya Googlebot tidak melihat shell SPA homepage untuk /shop.
async function renderShop() {
  let items = [];
  try {
    const res = await fetch(`${WORKER_API}/public/shop`);
    if (res.ok) items = await res.json();
  } catch (e) {}
  if (!Array.isArray(items)) items = [];

  const url = `${BASE}/shop`;
  const title = ROUTE_META['/shop'].title;
  const desc = ROUTE_META['/shop'].desc;
  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      'name': title,
      'description': desc,
      'url': url,
      'publisher': { '@id': BASE + '/#business' },
      'hasPart': items.slice(0, 24).map(p => ({
        '@type': 'Product',
        'name': p.nama,
        'image': p.foto_url || '',
        'description': p.kategori || 'Material signage LACOS Indonesia',
        'offers': {
          '@type': 'Offer',
          'priceCurrency': 'IDR',
          'price': Number(p.harga_jual || 0),
          'availability': 'https://schema.org/InStock',
          'url': url,
        },
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Beranda', 'item': BASE + '/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Shop', 'item': url },
      ],
    },
  ];

  const itemsHtml = items.slice(0, 24).map(p => `<li>
    ${p.foto_url ? `<img src="${esc(p.foto_url)}" alt="${esc(p.nama)}" loading="lazy">` : ''}
    <div>
      <strong>${esc(p.nama)}</strong>
      ${p.kategori ? `<small>${esc(p.kategori)}</small>` : ''}
      ${p.harga_jual ? `<small>Rp ${Number(p.harga_jual).toLocaleString('id-ID')}</small>` : ''}
    </div>
  </li>`).join('');

  const nav = `<a href="${BASE}">Beranda</a> &rsaquo; Shop`;
  const main = `
    <h1>${esc(title)}</h1>
    <p>${esc(desc)}</p>
    ${items.length ? `<ul class="grid">${itemsHtml}</ul>` : '<p>Katalog shop sedang diperbarui.</p>'}`;

  return baseHtml({ title, desc, url, schemas, bodyHtml: { _nav: nav, _main: main } });
}

// Pre-render kontak supaya /kontak punya konten utama unik untuk crawler.
async function renderKontak() {
  const url = `${BASE}/kontak`;
  const title = ROUTE_META['/kontak'].title;
  const desc = ROUTE_META['/kontak'].desc;
  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'ContactPage',
      'name': title,
      'description': desc,
      'url': url,
      'mainEntity': { '@id': BASE + '/#business' },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Beranda', 'item': BASE + '/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Kontak', 'item': url },
      ],
    },
  ];
  const nav = `<a href="${BASE}">Beranda</a> &rsaquo; Kontak`;
  const main = `
    <h1>${esc(title)}</h1>
    <p>${esc(desc)}</p>
    <h2>Konsultasi project signage dan branding</h2>
    <p>LACOS Indonesia melayani konsultasi neon box, papan nama toko, huruf timbul, signage, CNC, dan kebutuhan branding visual untuk area Madiun serta Jawa Timur.</p>
    <p>Gunakan halaman kontak utama untuk mengirim detail kebutuhan project, ukuran, lokasi pemasangan, dan estimasi timeline produksi.</p>`;

  return baseHtml({ title, desc, url, schemas, bodyHtml: { _nav: nav, _main: main } });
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

export async function onRequest({ request, env }) {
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

  // Sitemap disajikan dari domain utama supaya GSC tidak melihat canonical silang host.
  if (path === '/sitemap.xml') {
    return serveSitemap();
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

  // Prototipe desain baru — sengaja di luar ROUTE_META supaya tidak masuk
  // sitemap/render bot, dan noindex supaya tidak bersaing dengan beranda.
  if (path === '/prototype') {
    const res = await env.ASSETS.fetch(new Request(new URL('/prototype.html', request.url).toString(), {
      headers: request.headers,
      method: request.method,
    }));
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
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

  // Deteksi bot
  const ua = request.headers.get('User-Agent') || '';
  if (isBot(ua)) {
    try {
      // Homepage: suntik link artikel terbaru (lihat injectHomeMediaCards)
      // biar bot dapat link ke artikel langsung dari halaman paling sering
      // di-crawl, tanpa perlu nunggu render JS.
      if (path === '/') {
        const homeRequest = new Request(new URL('/index.html', request.url).toString(), {
          headers: request.headers,
          method: request.method,
        });
        const homeRes = await env.ASSETS.fetch(homeRequest);
        let html = await homeRes.text();
        html = await injectHomeMediaCards(html);
        html = applySpaMeta(html, '/');
        return new Response(html, {
          status: homeRes.status,
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'home',
            'X-Robots-Tag': 'index, follow',
            'Cache-Control': 'public,max-age=1800,stale-while-revalidate=3600',
          },
        });
      }

      // Artikel: /media/:slug
      const articleMatch = path.match(/^\/media\/([^/]+)$/);
      if (articleMatch) {
        const html = await renderArticle(articleMatch[1]);
        if (html) return new Response(html, {
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'article',
            'X-Robots-Tag': 'index, follow',
            'Cache-Control': 'public,max-age=3600,stale-while-revalidate=86400',
          },
        });
        return notFoundResponse();
      }

      // Media listing: /media
      if (path === '/media') {
        const html = await renderMedia();
        if (html) return new Response(html, {
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'media',
            'X-Robots-Tag': 'index, follow',
            'Cache-Control': 'public,max-age=3600,stale-while-revalidate=86400',
          },
        });
      }

      // Portfolio: /portfolio (+ ?brand=)
      if (path === '/portfolio') {
        const brand = url.searchParams.get('brand') || null;
        const html  = await renderPortfolio(brand);
        if (html) return new Response(html, {
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'portfolio',
            'X-Robots-Tag': 'index, follow',
            'Cache-Control': 'public,max-age=3600,stale-while-revalidate=86400',
          },
        });
        if (brand) return notFoundResponse();
      }

      // Shop listing: /shop
      if (path === '/shop') {
        const html = await renderShop();
        if (html) return new Response(html, {
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'shop',
            'X-Robots-Tag': 'index, follow',
            'Cache-Control': 'public,max-age=3600,stale-while-revalidate=86400',
          },
        });
      }

      // Contact page: /kontak
      if (path === '/kontak') {
        const html = await renderKontak();
        if (html) return new Response(html, {
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'kontak',
            'X-Robots-Tag': 'index, follow',
            'Cache-Control': 'public,max-age=3600,stale-while-revalidate=86400',
          },
        });
      }
    } catch (e) {
      // Pre-render gagal → fallback SPA
      console.error('[prerender]', e);
    }
  }

  const articleMatch = path.match(/^\/media\/([^/]+)$/);
  if (articleMatch) {
    try {
      const articleRes = await fetch(`${WORKER_API}/public/articles/${encodeURIComponent(articleMatch[1])}`);
      if (!articleRes.ok) return notFoundResponse();
      const article = await articleRes.json();
      if (!article?.judul) return notFoundResponse();
    } catch (e) {
      console.error('[article-exists]', e);
    }
  }

  // Default: serve SPA dengan canonical server-side sesuai path.
  return serveSpa(request, env, path);
}
