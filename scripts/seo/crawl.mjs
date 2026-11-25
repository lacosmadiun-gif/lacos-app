// Crawl SEO lacosindonesia.com: semua URL di sitemap diambil sebagai Googlebot (status, noindex, canonical,
// title/description, H1, JSON-LD — aturan yang sama dengan laporan mingguan), lalu setiap tautan internal di
// halaman-halaman itu diperiksa supaya tautan rusak (404/5xx) ketahuan sebelum Google menemukannya.
//
// Dipakai oleh:
//   - agent cloud penjaga harian (memory/otomasi_jadwal.md): node scripts/seo/crawl.mjs --json
//   - laporan mingguan (laporan-mingguan.mjs → kumpulkan) — bagian "Kesehatan teknis" & PDF.
// Hanya membaca; tidak mengubah apa pun.
import { periksaHtml, masalahHalaman, urlDariSitemap } from './laporan-mingguan.mjs';

export const SITUS = 'https://lacosindonesia.com';
const UA_GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const BERKAS = /\.(css|js|mjs|json|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|mp4|webm|pdf|txt|xml)$/i;

const tanpaGaris = (u) => u.replace(/\/+$/, '') || u;

// <a href> di luar <script>, dibaca relatif terhadap halamannya; hanya host sendiri, tanpa #fragmen.
export function tautanInternal(html, dariUrl, situs = SITUS) {
  const host = new URL(situs).host;
  const bersih = String(html || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const hasil = new Set();
  for (const m of bersih.matchAll(/<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const href = (m[2] ?? m[3] ?? '').replace(/&amp;/g, '&').trim();
    if (!href || /^(mailto:|tel:|javascript:|#|data:)/i.test(href)) continue;
    let u;
    try { u = new URL(href, dariUrl); } catch { continue; }
    if (u.host !== host || !/^https?:$/.test(u.protocol)) continue;
    u.hash = '';
    // /cdn-cgi/l/email-protection = penyamaran email Cloudflare (bekerja lewat JS) — bukan tautan rusak.
    if (BERKAS.test(u.pathname) || u.pathname.startsWith('/cdn-cgi/')) continue;
    hasil.add(u.toString());
  }
  return [...hasil];
}

async function batasPararel(item, n, fn) {
  const hasil = new Array(item.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, item.length) }, async () => {
    while (i < item.length) { const k = i++; hasil[k] = await fn(item[k]); }
  }));
  return hasil;
}

export async function crawl({ situs = SITUS, fetchFn = fetch, paralel = 4, maksTautan = 300, timeout = 30_000 } = {}) {
  const ambil = (url) => fetchFn(url, { headers: { 'User-Agent': UA_GOOGLEBOT }, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  const mulai = Date.now();
  let sitemapStatus = 0;
  let urls = [];
  try {
    const sm = await ambil(`${situs}/sitemap.xml`);
    sitemapStatus = sm.status;
    if (sm.ok) urls = urlDariSitemap(await sm.text());
  } catch (e) { sitemapStatus = 0; }

  const dari = new Map(); // tautan → halaman yang memuatnya
  const halaman = await batasPararel(urls, paralel, async (url) => {
    try {
      const res = await ambil(url);
      const teks = res.status === 200 ? await res.text() : '';
      const r = { url, status: res.status, lokasi: res.headers.get('location'), xRobots: res.headers.get('x-robots-tag'), html: periksaHtml(teks) };
      for (const t of tautanInternal(teks, url, situs)) { if (!dari.has(t)) dari.set(t, []); dari.get(t).push(url); }
      return { url, status: res.status, masalah: masalahHalaman(url, r) };
    } catch (e) {
      return { url, status: 0, masalah: [`gagal diambil: ${e.message}`] };
    }
  });

  const diSitemap = new Set(urls.map(tanpaGaris));
  const statusSitemap = new Map(halaman.map((h) => [tanpaGaris(h.url), h.status]));
  const target = [...dari.keys()].filter((t) => !diSitemap.has(tanpaGaris(t))).slice(0, maksTautan);
  const cekTautan = await batasPararel(target, paralel, async (url) => {
    try { const res = await ambil(url); return { url, status: res.status, lokasi: res.headers.get('location') }; }
    catch (e) { return { url, status: 0, galat: e.message }; }
  });
  const rusak = [];
  for (const t of cekTautan) if (t.status === 0 || t.status >= 400) rusak.push({ url: t.url, status: t.status, dari: dari.get(t.url).slice(0, 3), jumlahHalaman: dari.get(t.url).length });
  // Tautan ke URL sitemap yang sendirinya rusak juga dihitung.
  for (const [t, asal] of dari) {
    const s = statusSitemap.get(tanpaGaris(t));
    if (s !== undefined && (s === 0 || s >= 400)) rusak.push({ url: t, status: s, dari: asal.slice(0, 3), jumlahHalaman: asal.length });
  }
  const bermasalah = halaman.filter((h) => h.masalah.length).map(({ url, masalah }) => ({ url, masalah }));
  if (sitemapStatus !== 200) bermasalah.unshift({ url: `${situs}/sitemap.xml`, masalah: [`status ${sitemapStatus}`] });

  return {
    waktu: new Date().toISOString(),
    detik: Math.round((Date.now() - mulai) / 1000),
    sitemapStatus,
    total: urls.length,
    bermasalah,
    tautanDiperiksa: target.length,
    tautanRusak: rusak.sort((a, b) => b.jumlahHalaman - a.jumlahHalaman),
  };
}

export function ringkasCrawl(c) {
  const b = [`Crawl ${c.waktu.slice(0, 16).replace('T', ' ')} UTC — ${c.total} URL sitemap (status ${c.sitemapStatus}), ${c.tautanDiperiksa} tautan internal lain, ${c.detik} dtk.`];
  b.push(c.bermasalah.length ? `Halaman bermasalah (${c.bermasalah.length}):` : 'Semua halaman sitemap sehat.');
  for (const x of c.bermasalah) b.push(`- ${x.url.replace(SITUS, '') || '/'}: ${x.masalah.join('; ')}`);
  b.push(c.tautanRusak.length ? `Tautan internal rusak (${c.tautanRusak.length}):` : 'Tidak ada tautan internal rusak.');
  for (const t of c.tautanRusak) b.push(`- ${t.url.replace(SITUS, '')} (status ${t.status}) — dari ${t.dari.map((d) => d.replace(SITUS, '') || '/').join(', ')}${t.jumlahHalaman > 3 ? ` +${t.jumlahHalaman - 3}` : ''}`);
  return b.join('\n');
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/crawl.mjs')) {
  crawl().then((c) => console.log(process.argv.includes('--json') ? JSON.stringify(c, null, 2) : ringkasCrawl(c)))
    .catch((e) => { console.error(e); process.exit(1); });
}
