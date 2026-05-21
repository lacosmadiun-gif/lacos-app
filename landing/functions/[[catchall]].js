/**
 * Cloudflare Pages Function — catch-all middleware
 *
 * Bot (Googlebot, dll) → pre-render HTML statis berisi konten lengkap
 * Human → serve SPA (index.html) seperti biasa
 */

const WORKER_API = 'https://db-app-worker.lacosmadiun.workers.dev';
const BASE       = 'https://lacosindonesia.com';

const BOT_RE = /googlebot|google-inspectiontool|google-extended|bingbot|yandexbot|duckduckbot|slurp|baiduspider|facebookexternalhit|twitterbot|rogerbot|linkedinbot|embedly|quora.link.preview|showyoubot|outbrain|pinterest|slackbot|vkshare|w3c_validator|whatsapp|telegrambot|applebot|msnbot|ia_archiver/i;

function isBot(ua) { return BOT_RE.test(ua || ''); }

// Escape HTML entities
function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Basic Markdown → HTML (untuk konten artikel)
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
    const p = t
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" rel="noopener">$1</a>');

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

// Base HTML shell untuk semua pre-rendered pages
function baseHtml({ title, desc, image, url, schemas = [], bodyHtml }) {
  const schemaScripts = schemas
    .map(s => `<script type="application/ld+json">${JSON.stringify(s)}</script>`)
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
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image || BASE + '/favicon.png')}">
<link rel="canonical" href="${esc(url)}">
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
  const title = (a.meta_title || a.judul) + ' — LACOS Indonesia';
  const desc  = a.meta_description || a.ringkasan || '';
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

  const html = baseHtml({ title, desc, image, url, schemas, bodyHtml: { _nav: nav, _main: main } });
  return html;
}

// ── PRE-RENDER: PORTFOLIO ─────────────────────────────────────────────────────
async function renderPortfolio(brandSlug) {
  let apiUrl = `${WORKER_API}/public/portfolio`;
  if (brandSlug) apiUrl += `?brand=${encodeURIComponent(brandSlug)}`;

  const res = await fetch(apiUrl);
  if (!res.ok) return null;
  const items = await res.json();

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
export async function onRequest({ request, env }) {
  const url  = new URL(request.url);
  const path = url.pathname;

  // Sitemap → 301 redirect ke worker
  if (path === '/sitemap.xml') {
    return Response.redirect('https://db-app-worker.lacosmadiun.workers.dev/sitemap.xml', 301);
  }

  // Static assets → serve langsung dari ASSETS
  if (/\.(js|css|png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|otf|map|txt|json|xml)$/i.test(path)) {
    return env.ASSETS.fetch(request);
  }

  // Deteksi bot
  const ua = request.headers.get('User-Agent') || '';
  if (isBot(ua)) {
    try {
      // Artikel: /media/:slug
      const articleMatch = path.match(/^\/media\/([^/]+)$/);
      if (articleMatch) {
        const html = await renderArticle(articleMatch[1]);
        if (html) return new Response(html, {
          headers: {
            'Content-Type': 'text/html;charset=utf-8',
            'X-Prerendered': 'article',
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
            'Cache-Control': 'public,max-age=3600,stale-while-revalidate=86400',
          },
        });
      }
    } catch (e) {
      // Pre-render gagal → fallback SPA
      console.error('[prerender]', e);
    }
  }

  // Default: serve SPA
  return env.ASSETS.fetch(new Request(new URL('/index.html', request.url).toString(), {
    headers: request.headers,
    method: request.method,
  }));
}
