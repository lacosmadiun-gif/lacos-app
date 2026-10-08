// Pemeriksa halaman landing: error konsol, scroll samping, gambar rusak, screenshot penuh desktop (1440) & mobile (390).
// Pakai: PW=$(npm root -g)/playwright node landing/tools/check-page.cjs /kontak out/kontak   → out/kontak_d.png, out/kontak_m.png
const { chromium } = require(process.env.PW);
const [, , pagePath = '/index.html', prefix = 'chk'] = process.argv;
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', proxy: { server: process.env.HTTPS_PROXY, } });
  const fs = require('fs'), path = require('path'), ROOT = '/home/user/lacos-app/landing';
  const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
  for (const [W, n] of [[1440, 'd'], [390, 'm']]) {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 } });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('lacos-loader-seen', '1'); } catch (e) {} });
    await ctx.route('https://lacos.test/**', route => {
      let u = new URL(route.request().url()).pathname;
      if (u.endsWith('/') || (fs.existsSync(path.join(ROOT, u)) && fs.statSync(path.join(ROOT, u)).isDirectory())) u = u.replace(/\/?$/, '/index.html');
      let f = path.join(ROOT, u);
      if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
      if (!fs.existsSync(f) && /^\/media\/[^/]+$/.test(u)) f = path.join(ROOT, 'media/article.html');
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' } });
    });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    p.on('response', r => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
    await p.goto('https://lacos.test' + pagePath, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => errs.push('GOTO ' + e.message));
    await p.waitForTimeout(1500);
    const H = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < H; y += 450) { await p.mouse.wheel(0, 450); await p.waitForTimeout(90); }
    await p.waitForTimeout(1800);
    await p.evaluate(() => window.__lenis ? 0 : 0);
    const info = await p.evaluate(() => ({
      hscroll: document.documentElement.scrollWidth > innerWidth,
      wide: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 && !e.closest('.marquee,.menu,.drawer,[data-allow-overflow]'); }).slice(0, 4).map(e => e.tagName + '.' + String(e.className).slice(0, 40)),
      broken: [...document.images].filter(i => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).map(i => i.src).slice(0, 5),
      hiddenAfterScroll: [...document.querySelectorAll('[fade-block],[split-text]')].filter(e => getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).opacity === '0').length,
      h1: [...document.querySelectorAll('h1')].map(h => h.textContent.trim().slice(0, 60)),
    }));
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400);
    await p.screenshot({ path: `${prefix}_${n}.png`, fullPage: true });
    console.log(n, 'H', H, JSON.stringify(info), 'errors:', errs.filter(e => !/favicon|net::ERR_FILE/.test(e)).slice(0, 6).join(' | ') || 'none');
    await ctx.close();
  }
  await b.close();
})();
