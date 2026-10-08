// Uji asap UI ERP dengan SELURUH https://api.lacosindonesia.com/** dicegat fixture —
// tidak ada request ke API produksi, tidak ada data nyata yang berubah.
//
//   PW=$(npm root -g)/playwright node frontend/tools/check-erp.mjs [folder-screenshot]
//
// Memeriksa: login, 18 halaman di 390 & 1440 px dua tema (tanpa error, tanpa
// scroll samping), order + penjaga nomor WA saat konfirmasi, laporan keuangan
// (P&L, P&L per order, arus kas, neraca), katalog produk, dan gerbang izin HR.
// Keluar dengan kode 1 kalau ada FAIL atau error console di luar ALLOWED_ERRORS
// (erp-harness.mjs). Kerangka, fixture, dan aturan jaringan ada di erp-harness.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { launch, open as openWith, go, overflowX, text, id, PAGES, USERS, FINANCE } from './erp-harness.mjs';
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const browser = await launch();
const errors = [], checks = [];
const check = (name, cond, detail = '') => checks.push(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && detail ? ` — ${detail}` : ''}`);
const shot = (page, name, opts = {}) => OUT ? page.screenshot({ path: path.join(OUT, name), ...opts }) : null;
const open = opts => openWith(browser, errors, opts);

// 1. Login
{
  const { ctx, page, bodies } = await open({ loggedIn: false, label: 'login' });
  check('tanpa sesi → halaman login', await page.locator('#login-page').isVisible());
  await page.fill('#l-email', 'admin@lacos.test');
  await page.fill('#l-pass', 'rahasia');
  await page.click('#l-btn');
  await page.waitForSelector('#app-loader.hide', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(500);
  const login = bodies.find(b => b.p === '/auth/login');
  check('login mengirim email & sandi', login?.body?.email === 'admin@lacos.test' && login?.body?.password === 'rahasia');
  check('setelah login → halaman login tertutup', !(await page.locator('#login-page').isVisible()));
  await ctx.close();
}

// 2. Semua halaman di 1440 & 390, dua tema
for (const width of [1440, 390]) for (const theme of ['dark', 'light']) {
  const { ctx, page } = await open({ width, theme });
  check(`[${width}/${theme}] tema terpasang`, (await page.evaluate(() => document.body.classList.contains('light'))) === (theme === 'light'));
  for (const name of PAGES) {
    await go(page, name);
    const on = await page.locator(`#page-${name}`).evaluate(el => el.classList.contains('on')).catch(() => false);
    const ox = await overflowX(page);
    check(`[${width}/${theme}] ${name}: tampil, tanpa scroll samping`, on && ox <= 0, `on=${on} lebih ${ox}px`);
    if (theme === 'dark' || name === 'dash') await shot(page, `${name}-${width}-${theme}.png`);
  }
  await ctx.close();
}

// 3. Penjualan: daftar order + penjaga nomor WA saat konfirmasi
{
  const { ctx, page } = await open({ label: 'order' });
  await go(page, 'penjualan', 1200);
  const list = await text(page, '#page-penjualan');
  check('daftar order memuat order bulan ini', list.includes('LCS-2610-0042') && list.includes('LCS-2610-0050'));
  await page.evaluate(i => openOrd(i), id(904)); await page.waitForTimeout(800);
  check('modal order terbuka', await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')));
  check('draft tanpa nomor WA: tombol konfirmasi nonaktif', await page.locator('#mo-ord-act').isDisabled());
  check('draft tanpa nomor WA: ada petunjuk', (await text(page, '#mo-ord-hint')) === 'Isi nomor WhatsApp pelanggan dulu');
  await shot(page, 'order-draft-tanpa-wa.png');
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await page.evaluate(i => openOrd(i), id(905)); await page.waitForTimeout(800);
  check('negosiasi dengan nomor WA: tombol konfirmasi aktif', !(await page.locator('#mo-ord-act').isDisabled()));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(800);
  const det = await text(page, '#mo-ord');
  check('order berjalan: item & total tampil', det.includes('Senja Coffee') && det.includes('6.000.000'));
  await shot(page, 'order-detail-1440.png');
  await ctx.close();
}

// 4. Keuangan: laporan
{
  const { ctx, page } = await open({ label: 'keuangan' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => switchKeuTab('laporan')); await page.waitForTimeout(600);
  for (const tab of ['pl', 'pl-orders', 'cashflow', 'neraca']) {
    await page.evaluate(t => switchLaporanTab(t), tab); await page.waitForTimeout(1200);
    const body = await text(page, '#laporan-body');
    check(`laporan ${tab}: terisi, tanpa "Gagal memuat"`, body.length > 80 && !body.includes('Gagal memuat') && !body.includes('Memuat data'), body.slice(0, 120));
    await shot(page, `laporan-${tab}-1440.png`, { fullPage: true });
  }
  await ctx.close();
}

// 5. Produk
{
  const { ctx, page } = await open({ label: 'produk' });
  await go(page, 'produk', 1200);
  const n = (FINANCE['/products'] || []).length;
  const body = await text(page, '#page-produk');
  check('katalog produk menampilkan fixture', n > 0 && (FINANCE['/products'] || []).slice(0, 3).every(p => body.includes(p.nama)));
  await page.evaluate(i => openProdDetail(i), (FINANCE['/products'] || [])[0]?.id); await page.waitForTimeout(800);
  check('detail produk terbuka', await page.evaluate(() => [...document.querySelectorAll('.overlay.on, .modal.on, [id^="mo-prod"].on')].length > 0));
  await shot(page, 'produk-detail-1440.png');
  await ctx.close();
}

// 6. Gerbang izin HR
for (const [who, expect] of [['admin', ['Karyawan', 'Payroll & Gaji']], ['staf', ['Profil Saya', 'Slip Gaji Saya']], ['gaji', ['Profil Saya', 'Payroll & Gaji']]]) {
  const { ctx, page } = await open({ user: USERS[who], label: `hr-${who}` });
  await go(page, 'hr', 1500);
  const tabs = await page.locator('#hr-tabs .ord-tab').allTextContents().then(t => t.map(s => s.replace(/\d+$/, '').trim()));
  check(`HR ${who}: tab ${expect.join(' + ')}`, expect.every(e => tabs.includes(e)) && !(who !== 'admin' && tabs.includes('Karyawan')), tabs.join(', '));
  await ctx.close();
}

await browser.close();
console.log(checks.join('\n'));
console.log(errors.length ? `ERROR:\n${errors.join('\n')}` : 'tanpa error console, tanpa request keluar');
const failed = checks.filter(c => c.startsWith('FAIL')).length;
console.log(`\n${checks.length - failed}/${checks.length} lolos${errors.length ? `, ${errors.length} error` : ''}`);
process.exitCode = failed || errors.length ? 1 : 0;
