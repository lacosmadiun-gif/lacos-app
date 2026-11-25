import test from 'node:test';
import assert from 'node:assert/strict';
import { tautanInternal, crawl, ringkasCrawl } from './crawl.mjs';
import { periksaHtml } from './laporan-mingguan.mjs';

const S = 'https://lacosindonesia.com';

test('periksaHtml: skrip yang memuat teks "application/ld+json" bukan JSON-LD (H1 di templatnya tidak dihitung)', () => {
  const html = `<html><head><title>Judul halaman yang cukup panjang</title>
    <script type="application/ld+json">{"@type":"Article"}</script></head><body>
    <h1>Satu</h1>
    <script>const t = '<script type="application/ld+json">'; const tpl = \`<h1 class="x">\${a}</h1>\`;</script>
    <script>document.body.innerHTML = '<h1>Artikel tidak ditemukan.</h1>';</script></body></html>`;
  const r = periksaHtml(html);
  assert.equal(r.h1, 1);
  assert.deepEqual(r.jsonld.map((j) => j.ok), [true]);
});

test('tautanInternal: relatif & absolut host sendiri, tanpa fragmen/berkas/cdn-cgi/skrip', () => {
  const html = `<a href="/layanan/neon-box">a</a><a href="https://lacosindonesia.com/kontak#peta">b</a>
    <a href='media/x'>c</a><a href="https://wa.me/62">wa</a><a href="tel:0818">t</a><a href="#atas">#</a>
    <a href="/assets/v2/logo.svg">svg</a><a href="/cdn-cgi/l/email-protection#abc">e</a>
    <script>x = '<a href="/hanya-di-skrip">'</script>`;
  assert.deepEqual(tautanInternal(html, `${S}/media`).sort(), [`${S}/kontak`, `${S}/layanan/neon-box`, `${S}/media/x`].sort());
});

function situsPalsu(halaman) {
  return async (url) => {
    const p = new URL(url).pathname;
    if (p === '/sitemap.xml') {
      const locs = Object.keys(halaman).filter((k) => halaman[k].diSitemap !== false).map((k) => `<url><loc>${S}${k}</loc></url>`).join('');
      return { ok: true, status: 200, headers: new Headers(), text: async () => `<urlset>${locs}</urlset>` };
    }
    const h = halaman[p];
    if (!h) return { ok: false, status: 404, headers: new Headers(), text: async () => '' };
    return { ok: h.status === 200, status: h.status || 200, headers: new Headers(h.headers || {}), text: async () => h.html || '' };
  };
}
const SEHAT = (judul, tautan = '') => `<html><head><title>${judul} — LACOS Advertising Madiun</title>
  <meta name="description" content="Deskripsi halaman yang cukup panjang untuk lolos batas minimal tujuh puluh karakter di laporan.">
  <link rel="canonical" href="${S}__JALUR__"></head><body><h1>${judul}</h1>${tautan}</body></html>`;

test('crawl: halaman sehat, tautan rusak dilaporkan dengan asalnya, halaman sitemap bermasalah', async () => {
  const situs = {
    '/': { html: SEHAT('Beranda', '<a href="/layanan/tidak-ada">x</a><a href="/media">m</a>').replace('__JALUR__', '/') },
    '/media': { html: SEHAT('Artikel', '<a href="/layanan/tidak-ada">x</a><a href="/lama">l</a>').replace('__JALUR__', '/media') },
    '/kontak': { html: '<html><head><title>Kontak</title></head><body><h1>a</h1><h1>b</h1></body></html>' },
    '/lama': { status: 301, headers: { location: `${S}/media` }, diSitemap: false },
  };
  const c = await crawl({ situs: S, fetchFn: situsPalsu(situs), paralel: 2 });
  assert.equal(c.total, 3);
  assert.equal(c.sitemapStatus, 200);
  const kontak = c.bermasalah.find((x) => x.url === `${S}/kontak`);
  assert.ok(kontak.masalah.includes('2 H1') && kontak.masalah.includes('tanpa canonical') && kontak.masalah.includes('tanpa meta description'));
  assert.equal(c.bermasalah.length, 1, 'beranda & /media sehat');
  assert.equal(c.tautanRusak.length, 1, '301 bukan tautan rusak');
  assert.deepEqual(c.tautanRusak[0], { url: `${S}/layanan/tidak-ada`, status: 404, dari: [`${S}/`, `${S}/media`], jumlahHalaman: 2 });
  assert.match(ringkasCrawl(c), /Tautan internal rusak \(1\)/);
});

test('crawl: sitemap gagal → dilaporkan sebagai masalah, tanpa melempar', async () => {
  const c = await crawl({ situs: S, fetchFn: async () => ({ ok: false, status: 503, headers: new Headers(), text: async () => '' }) });
  assert.equal(c.total, 0);
  assert.deepEqual(c.bermasalah[0], { url: `${S}/sitemap.xml`, masalah: ['status 503'] });
});
