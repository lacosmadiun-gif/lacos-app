// Uji asap CMS dengan SELURUH https://api.lacosindonesia.com/** dicegat fixture —
// tidak ada request ke API produksi, tidak ada data nyata yang berubah.
//
//   PW=$(npm root -g)/playwright node cms/tools/check-cms.cjs [folder-screenshot]
//
// Memeriksa: login, layar tanpa izin, CRUD portofolio, artikel terjadwal,
// media upload/hapus, situs (poster + logo), tema, lalu tiap halaman di
// 1440 & 390 px: tanpa error, tanpa scroll samping.
const { chromium } = require(process.env.PW || 'playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || '';
const API = 'https://api.lacosindonesia.com';
const ORIGIN = 'https://cms.test';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
// PNG 1×1 untuk semua gambar fixture
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const IMG = n => `https://media.test/${n}`;

function fixtures() {
  return {
    portfolio: [
      { id: 'p1', judul: 'Neon Kafe Senja', kategori: 'Neon Sign', deskripsi: 'Neon flex 120 cm untuk kafe.', foto_url: IMG('portfolio/a.png'), foto_urls: [IMG('portfolio/a.png'), IMG('portfolio/b.png')], published: true, urutan: 1, brand_slugs: ['bri'], highlighted_brands: [] },
      { id: 'p2', judul: 'Huruf Timbul Toko', kategori: 'Signage', deskripsi: '', foto_url: null, foto_urls: [], published: false, urutan: 2, brand_slugs: [], highlighted_brands: [] },
    ],
    logos: [
      { id: 'l1', url: IMG('brand-logos/bri.png'), nama: 'BRI', portfolio_slug: 'bri' },
      { id: 'l2', url: IMG('brand-logos/juta.png'), nama: 'Juta', portfolio_slug: 'juta' },
    ],
    articles: [
      { id: 'a1', judul: 'Cara Merawat Neon Flex', slug: 'cara-merawat-neon-flex', kategori: 'Tips & Trik', ringkasan: 'Lima langkah.', konten: '## Halo\n\nIsi.', foto_cover: IMG('articles/c.png'), published: true, published_at: '2026-09-01T02:00:00Z', created_at: '2026-08-30T02:00:00Z', updated_at: '2026-09-01T02:00:00Z' },
      { id: 'a2', judul: 'Tren Signage 2027', slug: 'tren-signage-2027', kategori: 'News', ringkasan: '', konten: '', foto_cover: null, published: false, scheduled_at: '2030-01-05T02:00:00Z', created_at: '2026-10-01T02:00:00Z', updated_at: '2026-10-01T02:00:00Z' },
      { id: 'a3', judul: 'Draft BTS', slug: '', kategori: 'Behind the Scenes', ringkasan: '', konten: 'x', foto_cover: null, published: false, created_at: '2026-10-02T02:00:00Z', updated_at: '2026-10-02T02:00:00Z' },
    ],
    media: [
      { key: 'portfolio/a.png', url: IMG('portfolio/a.png'), size: 120000, uploaded: '2026-10-02T02:00:00Z' },
      { key: 'portfolio/b.png', url: IMG('portfolio/b.png'), size: 90000, uploaded: '2026-10-01T02:00:00Z' },
      { key: 'uploads/hero.mp4', url: IMG('uploads/hero.mp4'), size: 9000000, uploaded: '2026-09-12T02:00:00Z' },
      { key: 'produk/foto-produk.png', url: IMG('produk/foto-produk.png'), size: 50000, uploaded: '2026-09-10T02:00:00Z' },
    ],
    settings: { hero_video_url: IMG('uploads/hero.mp4'), hero_video_mobile_url: null, hero_poster_url: null },
  };
}

async function newPage(b, W, { perms = ['marketing'], loggedIn = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: W, height: 900 } });
  const db = fixtures();
  const calls = [];
  let session = loggedIn;
  await ctx.route(`${ORIGIN}/**`, route => {
    let u = new URL(route.request().url()).pathname;
    let f = path.join(ROOT, u);
    if (u === '/' || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'index.html');
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TYPES[path.extname(f)] || 'text/plain' } });
  });
  await ctx.route('https://media.test/**', r => /\.mp4$/.test(r.request().url())
    ? r.fulfill({ status: 200, contentType: 'video/mp4', body: '' })
    : r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname, m = req.method();
    const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET,POST,PUT,DELETE', 'access-control-allow-headers': 'Content-Type' } });
    let body = null;
    const ct = req.headers()['content-type'] || '';
    if (ct.includes('json')) { try { body = JSON.parse(req.postData() || 'null'); } catch { } }
    calls.push({ m, p, body, multipart: ct.includes('multipart') });
    const me = { userId: 'u1', email: 'tim@lacos.test', nama: 'Tim Konten', role: 'marketing', permissions: perms };
    if (p === '/auth/me') return session ? json(me) : json({ error: 'Unauthorized' }, 401);
    if (p === '/auth/refresh') return json({ error: 'Unauthorized' }, 401);
    if (p === '/auth/login') { session = true; return json({ email: me.email, nama: me.nama, role: me.role, permissions: perms }); }
    if (p === '/auth/logout') { session = false; return json({ ok: true }); }
    if (!session) return json({ error: 'Unauthorized' }, 401);
    if (p === '/portfolio' && m === 'GET') return json(db.portfolio);
    if (p === '/portfolio' && m === 'POST') { const c = { id: 'p-new', ...body, foto_url: body.foto_urls[0] || null }; db.portfolio.unshift(c); return json(c); }
    if (p.startsWith('/portfolio/')) return json({ ok: true });
    if (p === '/brand-logos' && m === 'GET') return json(db.logos);
    if (p === '/brand-logos' && m === 'POST') return json({ id: 'l-new', ...body, nama: '' });
    if (p.startsWith('/brand-logos/')) return json({ ok: true });
    if (p === '/articles' && m === 'GET') return json(db.articles);
    if (p === '/articles' && m === 'POST') return json({ id: 'a-new', created_at: new Date().toISOString(), ...body });
    if (p.startsWith('/articles/') && m === 'GET') return json(db.articles.find(a => a.id === p.split('/')[2]) || {});
    if (p.startsWith('/articles/')) return json({ ok: true });
    // Sama dengan Worker: 100 file per halaman, cursor ke halaman berikutnya.
    if (p === '/media/list') {
      const mulai = Number(url.searchParams.get('cursor') || 0), akhir = mulai + 100, lanjut = akhir < db.media.length;
      return json({ files: db.media.slice(mulai, akhir), truncated: lanjut, cursor: lanjut ? String(akhir) : null });
    }
    if (p === '/media/upload') return json({ key: 'uploads/baru.png', url: IMG('uploads/baru.png') });
    if (p === '/media/delete') return json({ ok: true, deleted: (body?.urls || []).length });
    if (p === '/settings' && m === 'GET') return json(db.settings);
    if (p === '/settings' && m === 'PUT') { Object.assign(db.settings, body); return json({ ok: true }); }
    return json({ error: `fixture tidak ada: ${m} ${p}` }, 404);
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  page.on('console', msg => { if (msg.type() === 'error' && !/Failed to load resource.*(401|404)/.test(msg.text())) errs.push(msg.text()); });
  page.on('dialog', d => { errs.push('DIALOG ' + d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/`, { waitUntil: 'networkidle' });
  return { ctx, page, calls, errs, db };
}

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'GAGAL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failed++;
}
const last = (calls, m, p) => [...calls].reverse().find(c => c.m === m && (typeof p === 'string' ? c.p === p : p.test(c.p)));
const overflowX = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Dropdown = .csel (csel.js); <select> asli tersembunyi tapi tetap sumber nilai.
// Pilih lewat UI seperti user: klik trigger, klik item yang teksnya persis sama.
async function pick(page, id, text) {
  await page.click(`#${id}-trigger`);
  await page.locator('.csel-dd.open .csel-item').filter({ hasText: new RegExp(`^${text}$`) }).click();
}
const cselLabel = (page, id) => page.textContent(`#${id}-trigger .csel-val`);
const shot = async (page, name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); } };

(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });

  // 1. Login
  {
    const { ctx, page, calls, errs } = await newPage(b, 1440, { loggedIn: false });
    check('tanpa sesi → layar login', await page.isVisible('#cms-login') && !(await page.isVisible('#cms-app')));
    await page.fill('#l-email', 'tim@lacos.test');
    await page.fill('#l-pass', 'rahasia');
    await page.click('#l-btn');
    await page.waitForSelector('#cms-app:not([hidden])');
    const login = last(calls, 'POST', '/auth/login');
    check('login mengirim email & sandi', login?.body?.email === 'tim@lacos.test' && login?.body?.password === 'rahasia');
    await page.waitForSelector('.pf-card');
    check('setelah login → Portofolio tampil', (await page.$$('.pf-card')).length === 2);
    check('blok akun di sidebar: nama, peran, inisial', (await page.textContent('#cms-user')) === 'Tim Konten'
      && (await page.textContent('#cms-role')) === 'Marketing' && (await page.textContent('#cms-avatar')) === 'TK');
    await page.click('.cms-side-bottom button');
    await page.waitForSelector('#cms-login:not([hidden])');
    check('keluar → kembali ke login', !!last(calls, 'POST', '/auth/logout'));
    check('login: tanpa error', !errs.length, errs.join(' | '));
    await ctx.close();
  }

  // 2. Akun tanpa izin marketing
  {
    const { ctx, page, calls, errs } = await newPage(b, 390, { perms: ['penjualan', 'timeline'] });
    check('tanpa izin → layar "tidak punya izin"', await page.isVisible('#cms-noperm') && !(await page.isVisible('#cms-app')));
    check('tanpa izin → tidak memuat konten', !calls.some(c => /^\/(portfolio|articles|media|settings|brand-logos)/.test(c.p)));
    check('tanpa izin: tanpa scroll samping', (await overflowX(page)) <= 0);
    await shot(page, 'noperm_m');
    check('tanpa izin: tanpa error', !errs.length, errs.join(' | '));
    await ctx.close();
  }

  // 3. Alur konten di desktop
  {
    const { ctx, page, calls, errs } = await newPage(b, 1440);
    await page.waitForSelector('.pf-card');

    // Portofolio: tambah
    await page.click('#page-portfolio .ph .btn-acc');
    await page.waitForSelector('#mo-portfolio.on');
    await page.fill('#portfolio-judul', 'Booth Pameran Uji');
    await pick(page, 'portfolio-kategori', 'Booth');
    check('kategori: label dropdown ikut pilihan', (await cselLabel(page, 'portfolio-kategori')) === 'Booth');
    await page.fill('#portfolio-foto-url-input', IMG('portfolio/a.png'));
    await page.press('#portfolio-foto-url-input', 'Enter');
    await page.click('#btn-portfolio-library');
    await page.waitForSelector('#portfolio-library-grid > div');
    await page.click('#portfolio-library-grid > div:nth-child(2)');
    await page.click('.pf-brand-chip:has-text("BRI")');
    await page.click('.pf-brand-chip.selected .chip-star');
    await page.check('#portfolio-published');
    await shot(page, 'portfolio_modal_d');
    await page.click('#mo-portfolio-btn');
    await page.waitForSelector('#mo-portfolio:not(.on)', { state: 'attached' });
    const post = last(calls, 'POST', '/portfolio')?.body;
    check('portofolio baru: payload benar', post?.judul === 'Booth Pameran Uji' && post.kategori === 'Booth' && post.published === true
      && post.foto_urls.length === 2 && post.brand_slugs.includes('bri') && post.highlighted_brands.includes('bri'), JSON.stringify(post));
    check('portofolio baru muncul di grid', (await page.$$('.pf-card')).length === 3);
    // Edit: kategori terisi dari data
    await page.click('.pf-card:has-text("Neon Kafe Senja") >> text=Edit');
    await page.waitForSelector('#mo-portfolio.on');
    check('edit portofolio: select kategori terisi', (await page.inputValue('#portfolio-kategori')) === 'Neon Sign');
    check('edit portofolio: .value dari kode tampil di label', (await cselLabel(page, 'portfolio-kategori')) === 'Neon Sign');
    check('edit portofolio: 2 foto dimuat', (await page.$$('#portfolio-foto-list > div')).length === 2);
    await page.click('#mo-portfolio .mft .btn-ghost');
    // Hapus
    await page.click('.pf-card:has-text("Huruf Timbul Toko") >> text=Hapus');
    await page.click('#conf-ok-btn');
    await page.waitForTimeout(200);
    check('hapus portofolio → DELETE /portfolio/p2', !!last(calls, 'DELETE', '/portfolio/p2'));

    // Artikel
    await page.click('a[data-route="artikel"]');
    await page.waitForSelector('.bl-row');
    check('artikel: 3 baris + statistik', (await page.$$('.bl-row')).length === 3 && (await page.textContent('#blog-stats')).includes('Terjadwal'));
    await pick(page, 'blog-sort', 'Judul A–Z');
    check('urut judul A–Z', (await page.textContent('.bl-row .bl-title')) === 'Cara Merawat Neon Flex');
    await page.click('#page-blog .ph .btn-acc');
    await page.waitForSelector('#mo-article.on');
    await page.fill('#article-judul', 'Panduan Memilih Neon Box');
    check('slug otomatis dari judul', (await page.inputValue('#article-slug')) === 'panduan-memilih-neon-box');
    await page.click('#article-status-seg button[data-st="scheduled"]');
    await page.click('#mo-article-btn');
    check('terjadwal tanpa tanggal ditolak', !last(calls, 'POST', '/articles'));
    await page.fill('#article-sched-date', '2030-02-03');
    await page.fill('#article-sched-time', '14:30');
    await page.fill('#article-konten', '## Bagian\n\nTeks **tebal**.');
    await page.waitForTimeout(50);
    check('pratinjau markdown dirender', (await page.innerHTML('#article-preview')).includes('<strong>tebal</strong>'));
    await shot(page, 'article_modal_d');
    await page.click('#mo-article-btn');
    await page.waitForSelector('#mo-article:not(.on)', { state: 'attached' });
    const art = last(calls, 'POST', '/articles')?.body;
    const expectIso = await page.evaluate(() => new Date('2030-02-03T14:30').toISOString());
    check('artikel terjadwal: payload benar', art?.scheduled_at === expectIso && art.published === false && art.slug === 'panduan-memilih-neon-box', JSON.stringify(art));
    // Edit artikel terjadwal: tanggal & jam terisi
    await page.click('.bl-row:has-text("Tren Signage 2027") .bl-icon-btn[title="Edit"]');
    await page.waitForSelector('#mo-article.on');
    const sched = await page.evaluate(() => { const d = new Date('2030-01-05T02:00:00Z'); const p = n => String(n).padStart(2, '0'); return [`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, `${p(d.getHours())}:${p(d.getMinutes())}`]; });
    check('edit artikel terjadwal: tanggal & jam terisi', (await page.inputValue('#article-sched-date')) === sched[0] && (await page.inputValue('#article-sched-time')) === sched[1]);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#mo-article:not(.on)', { state: 'attached' });

    // Media
    await page.click('a[data-route="media"]');
    await page.waitForSelector('.media-thumb');
    check('media: 4 file, 2 grup bulan', (await page.$$('.media-thumb')).length === 4 && (await page.$$('.media-date-header')).length === 2);
    await page.setInputFiles('#media-upload-file', { name: 'baru.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForFunction(() => document.querySelectorAll('.media-thumb').length === 5);
    check('upload media → multipart /media/upload', !!calls.find(c => c.p === '/media/upload' && c.m === 'POST'));
    // Filter folder lewat keyboard: ↓ buka, ↓ ↓ sorot "articles", Enter → onchange inline loadMedia().
    const nMedia = calls.filter(c => c.p.startsWith('/media/list')).length;
    await page.focus('#media-folder-filter-trigger');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    check('folder media via keyboard → muat ulang', (await page.inputValue('#media-folder-filter')) === 'articles'
      && calls.filter(c => c.p.startsWith('/media/list')).length > nMedia && (await cselLabel(page, 'media-folder-filter')) === 'articles');
    await pick(page, 'media-folder-filter', 'Semua folder');
    await page.click('.media-thumb:has-text("foto-produk.png") .act-del', { force: true });
    check('hapus file di luar folder konten → peringatan', (await page.textContent('#conf-msg')).includes('PERHATIAN'));
    await page.click('#conf-ok-btn');
    // Tunggu kotak file yang dihapus hilang. Dulu menunggu tepat 4 kotak, padahal sesudah filter folder
    // daftar dimuat ulang dari fixture (unggahan tadi tidak tersimpan) → tersisa 3; uji selalu macet di sini.
    await page.waitForFunction(() => ![...document.querySelectorAll('.media-thumb')].some(e => e.textContent.includes('foto-produk.png')));
    check('hapus media → /media/delete dengan url', last(calls, 'POST', '/media/delete')?.body?.urls?.[0] === IMG('produk/foto-produk.png'));

    // Situs
    await page.click('a[data-route="situs"]');
    await page.waitForSelector('#brand-logos-grid img');
    check('situs: preview hero video tampil', await page.isVisible('#s-hero-video-preview'));
    await page.click('button:has-text("Pilih Gambar")');
    await page.waitForSelector('#mo-media-picker-cms.on .media-thumb');
    check('picker poster hanya gambar', (await page.$$('#media-picker-grid video')).length === 0 && (await page.$$('#media-picker-grid .media-thumb')).length >= 2);
    await page.click('#media-picker-grid .media-thumb >> nth=0');
    await page.waitForTimeout(1100); // debounce 800 ms
    check('poster dipilih → PUT /settings', !!last(calls, 'PUT', '/settings')?.body?.hero_poster_url);
    await page.click('#brand-logos-grid > div >> nth=1');
    await page.waitForSelector('#mo-brand-logo.on');
    await page.fill('#bl-nama', 'Juta Indonesia');
    await page.click('#bl-save-btn');
    await page.waitForTimeout(150);
    check('logo disimpan → PUT /brand-logos/l2', last(calls, 'PUT', '/brand-logos/l2')?.body?.nama === 'Juta Indonesia');

    // Tema
    const before = await page.evaluate(() => document.body.classList.contains('light'));
    await page.click('#theme-toggle');
    check('tombol tema mengganti tema', before !== await page.evaluate(() => document.body.classList.contains('light')));

    const writes = calls.filter(c => c.m !== 'GET' && !c.p.startsWith('/auth'));
    check('semua tulis tertangkap fixture', writes.length > 0, `${writes.length} request tulis, 0 ke produksi`);
    check('alur desktop: tanpa error', !errs.length, errs.join(' | '));
    await ctx.close();
  }

  // 4. Tata letak tiap halaman di 1440 & 390
  for (const [W, n] of [[1440, 'd'], [390, 'm']]) {
    const { ctx, page, errs } = await newPage(b, W);
    for (const route of ['portofolio', 'artikel', 'media', 'situs']) {
      await page.evaluate(r => { location.hash = r; }, route);
      await page.waitForTimeout(500);
      const native = await page.evaluate(() => [...document.querySelectorAll('select')].filter(x => { const r = x.getBoundingClientRect(); return !x.classList.contains('csel-src') && r.width > 2 && r.height > 2; }).length);
      check(`${route} @${W}: tanpa <select> native terlihat`, native === 0);
      const ox = await overflowX(page);
      check(`${route} @${W}: tanpa scroll samping`, ox <= 0, `lebih ${ox}px`);
      await shot(page, `${route}_${n}`);
    }
    await page.evaluate(() => { location.hash = 'portofolio'; });
    await page.waitForSelector('.pf-card');
    await page.click('#page-portfolio .ph .btn-acc');
    await page.click('#btn-portfolio-library');
    await page.waitForSelector('#portfolio-library-grid > div');
    await page.waitForTimeout(400); // tunggu animasi slideInRight panel library selesai
    const modalOverflow = await page.evaluate(() => {
      const els = [document.getElementById('mo-portfolio-form'), document.getElementById('mo-portfolio-library')];
      return Math.max(...els.map(e => e.getBoundingClientRect().right - innerWidth));
    });
    check(`modal portofolio + library @${W}: muat di layar`, modalOverflow <= 0, `lebih ${Math.round(modalOverflow)}px`);
    await shot(page, `portfolio_modal_${n}`);
    await page.click('#portfolio-kategori-trigger');
    const dd = await page.evaluate(() => {
      const d = document.querySelector('.csel-dd.open'), it = d?.querySelector('.csel-item:last-child');
      if (!it) return null;
      const r = d.getBoundingClientRect(), ir = it.getBoundingClientRect();
      it.scrollIntoView({ block: 'nearest' });
      const jr = it.getBoundingClientRect();
      return { left: r.left, right: r.right, top: document.elementFromPoint(jr.left + jr.width / 2, jr.top + jr.height / 2) === it, n: d.querySelectorAll('.csel-item').length };
    });
    check(`dropdown kategori @${W}: di dalam layar & di atas modal`, dd && dd.left >= 0 && dd.right <= W && dd.top && dd.n >= 2, JSON.stringify(dd));
    await page.waitForTimeout(250); // tunggu putaran chevron selesai
    await shot(page, `csel_kategori_${n}`);
    await page.keyboard.press('Escape');
    check(`dropdown kategori @${W}: Escape menutup panel saja`, !(await page.$('.csel-dd.open')) && await page.isVisible('#mo-portfolio.on'));
    await page.click('#mo-portfolio .mft .btn-ghost');
    await page.evaluate(() => { location.hash = 'artikel'; });
    await page.waitForSelector('.bl-row');
    await page.click('#page-blog .ph .btn-acc');
    await page.waitForSelector('#mo-article.on');
    const artOverflow = await page.evaluate(() => document.getElementById('mo-article-form').getBoundingClientRect().right - innerWidth);
    check(`modal artikel @${W}: muat di layar`, artOverflow <= 0, `lebih ${Math.round(artOverflow)}px`);
    await shot(page, `article_modal_${n}`);
    check(`tata letak @${W}: tanpa error`, !errs.length, errs.join(' | '));
    await ctx.close();
  }

  // 5. Sidebar: desktop rata dan tetap tampil; ponsel = laci dari tombol menu
  {
    const { ctx, page, errs } = await newPage(b, 1440);
    await page.waitForSelector('.pf-card');
    check('desktop: sidebar tampil, tombol menu tersembunyi', await page.isVisible('#cms-side') && !(await page.isVisible('#cms-nav-toggle')));
    const xs = await page.evaluate(() => [...document.querySelectorAll('#cms-side .cms-nav-icon')].map(el => Math.round(el.getBoundingClientRect().left)));
    check('desktop: semua ikon menu satu garis kiri', xs.length === 6 && new Set(xs).size === 1, xs.join(','));
    check('desktop: menu aktif ditandai aria-current', (await page.$$('#cms-side [aria-current="page"]')).length === 1);
    await shot(page, 'nav_d');
    check('sidebar desktop: tanpa error', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  for (const theme of ['dark', 'light']) {
    const { ctx, page, errs } = await newPage(b, 390);
    if (theme === 'light') await page.evaluate(() => { document.body.classList.add('light'); });
    await page.waitForSelector('.pf-card');
    check(`ponsel ${theme}: laci tertutup, tombol menu tampil`, !(await page.isVisible('#cms-side')) && await page.isVisible('#cms-nav-toggle'));
    const top = await page.evaluate(() => Math.round(document.querySelector('.cms-page:not([hidden])').getBoundingClientRect().top));
    check(`ponsel ${theme}: konten langsung di bawah satu header`, top <= 90, `${top}px`);
    await page.click('#cms-nav-toggle'); await page.waitForTimeout(350);
    check(`ponsel ${theme}: laci terbuka + latar gelap`, await page.isVisible('#cms-side') && await page.isVisible('#cms-nav-backdrop')
      && (await page.getAttribute('#cms-nav-toggle', 'aria-expanded')) === 'true');
    check(`ponsel ${theme}: fokus pindah ke laci`, await page.evaluate(() => document.getElementById('cms-side').contains(document.activeElement)));
    await shot(page, `nav_drawer_m_${theme}`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(350);
    check(`ponsel ${theme}: Escape menutup`, !(await page.isVisible('#cms-side')));
    await page.click('#cms-nav-toggle'); await page.waitForTimeout(300);
    await page.click('#cms-side .cms-nav-item[data-route="artikel"]'); await page.waitForTimeout(500);
    check(`ponsel ${theme}: pilih menu → pindah halaman & laci tertutup`, await page.isVisible('#page-blog') && !(await page.isVisible('#cms-side')));
    check(`ponsel ${theme}: tanpa scroll samping`, (await overflowX(page)) <= 0);
    check(`ponsel ${theme}: tanpa error`, !errs.length, errs.join(' | '));
    await ctx.close();
  }

  // 6. Pemilih media memuat SELURUH library — Worker memberi 100 file per halaman; dulu pemilih
  //    berhenti di halaman pertama (25 Nov 2026: 34 dari 134 file tak bisa dipilih jadi sampul).
  {
    const { ctx, page, errs, db } = await newPage(b, 1440);
    const nama = i => `uploads/isi-${String(i).padStart(3, '0')}.png`;
    for (let i = 0; i < 120; i++) db.media.push({ key: nama(i), url: IMG(nama(i)), size: 40000, uploaded: '2026-11-20T02:00:00Z' });
    await page.evaluate(() => { location.hash = 'artikel'; });
    await page.waitForSelector('.bl-row');
    await page.click('#page-blog .ph .btn-acc');
    await page.waitForSelector('#mo-article.on');
    await page.click('#btn-article-library');
    await page.waitForSelector('#mo-article-library.on .cms-lib-tile');
    const n = await page.$$eval('#article-library-grid .cms-lib-tile', els => els.length);
    check('pemilih sampul artikel: semua halaman library dimuat', n === db.media.length, `${n}/${db.media.length}`);
    await page.click(`#article-library-grid .cms-lib-tile[title="${nama(119)}"]`);
    check('pemilih sampul artikel: file di halaman ke-2 bisa dipilih', (await page.inputValue('#article-foto')) === IMG(nama(119)));
    check('pemilih media: tanpa error', !errs.length, errs.join(' | '));
    await ctx.close();
  }

  await b.close();
  console.log(failed ? `\n${failed} pemeriksaan GAGAL` : '\nSemua pemeriksaan lolos');
  process.exitCode = failed ? 1 : 0;
})();
