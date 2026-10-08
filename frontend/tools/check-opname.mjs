// Uji UI halaman Stok Opname dengan SELURUH https://api.lacosindonesia.com/**
// dicegat fixture — tidak ada request ke API produksi.
//
//   PW=$(npm root -g)/playwright node frontend/tools/check-opname.mjs [folder-screenshot]
//
// File frontend/ disajikan dari disk lewat ctx.route di https://erp.test.
// Memeriksa: gudang bisa menghitung tapi tidak melihat rupiah / tombol posting,
// angka koma dibaca sebagai desimal, stok sistem tersembunyi sampai diminta,
// keuangan melihat pratinjau jurnal dan memposting, saklar metode HPP dan tabel
// rasio bahan, pemilihan bahan utama, tanpa scroll samping di 375 dan 1280 px,
// dua tema.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const ORIGIN = 'https://erp.test';
const API = 'https://api.lacosindonesia.com';
const SC = '11111111-1111-4111-8111-111111111111';
const M = ['a', 'b', 'c'].map(x => `${x.repeat(8)}-${x.repeat(4)}-4${x.repeat(3)}-8${x.repeat(3)}-${x.repeat(12)}`);

const GUDANG = { email: 'gudang@test', nama: 'Gudang', role: 'production', permissions: ['database', 'database:view', 'database:stock_adjust', 'database:edit'] };
const ADMIN = { email: 'admin@test', nama: 'Admin', role: 'admin', permissions: ['all'] };

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++; };

function fixture() {
  const mats = [
    { id: M[0], nama: 'Akrilik 3mm', unit: 'lbr', stok: 12, harga: 500000 },
    { id: M[1], nama: 'ACP Seven', unit: 'lbr', stok: -3, harga: 250000 },
    { id: M[2], nama: 'LED Modul', unit: 'pcs', stok: 40, harga: 3500 },
  ];
  return {
    mats,
    ikut: new Set(),
    counts: [],
    lines: new Map(),   // material_id -> qty_fisik
    puts: [],
    matPuts: [],
    metode: { method: 'perpetual', since: null },
    metodePuts: [],
  };
}

async function setupApi(ctx, user, fx) {
  await ctx.route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const method = req.method();
    const body = req.postDataJSON?.() ?? null;
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const nilai = user === ADMIN;

    if (p === '/auth/me') return json(user);
    if (p === '/stock-counts' && method === 'GET') {
      return json({ metode: fx.metode, opname: fx.counts.map(c => ({ ...c, baris: fx.ikut.size, dihitung: fx.lines.size })) });
    }
    if (p === '/stock-counts' && method === 'POST') {
      const c = { id: SC, period_end: body.period_end, mode: body.mode, status: 'draft' };
      fx.counts = [c];
      return json({ ...c, baris: fx.ikut.size, dihitung: 0 }, 201);
    }
    if (p === '/stock-counts/materials' && method === 'GET') {
      return json(fx.mats.map((m, i) => ({ id: m.id, nama: m.nama, unit: m.unit, stok_qty: m.stok, ikut_opname: fx.ikut.has(m.id), peringkat: i + 1, usulan: i < 2, dibeli_sebagai_beban: false })));
    }
    if (p === '/stock-counts/materials' && method === 'PUT') {
      fx.matPuts.push(body);
      body.ikut.forEach(id => fx.ikut.add(id));
      body.lepas.forEach(id => fx.ikut.delete(id));
      return json({ ikut: body.ikut.length, lepas: body.lepas.length });
    }
    if (p === `/stock-counts/${SC}` && method === 'GET') {
      const c = fx.counts[0];
      const baris = fx.mats.filter(m => fx.ikut.has(m.id)).map(m => ({
        material_id: m.id, nama: m.nama, unit: m.unit, stok_sistem: m.stok,
        qty_fisik: fx.lines.has(m.id) ? fx.lines.get(m.id) : null,
        ...(nilai ? { harga_satuan: m.harga, nilai: fx.lines.has(m.id) ? fx.lines.get(m.id) * m.harga : null } : {}),
      }));
      const fisik = baris.reduce((s, b) => s + (b.qty_fisik || 0) * (fx.mats.find(m => m.id === b.material_id).harga), 0);
      const out = { ...c, baris };
      if (nilai && c.status === 'draft') {
        out.pratinjau = { saldo_buku: -43451177, nilai_fisik: fisik, nilai_transit: 20000, selisih: -43451177 - fisik - 20000, lawan_kode: '5-1001' };
        out.transit = [{ nomor_purchase: 'PO-2026-10-001', material_id: M[0], qty_sisa: 1, nilai: 20000 }];
      }
      if (c.status === 'posted') Object.assign(out, { saldo_buku: 1, nilai_fisik: 1, nilai_transit: 0, selisih: 0, jurnal: { nomor: 'JU-2026-10-0099' } });
      return json(out);
    }
    if (p === `/stock-counts/${SC}/lines` && method === 'PUT') {
      fx.puts.push(body);
      for (const l of body.lines) {
        if (l.qty_fisik === null) fx.lines.delete(l.material_id); else fx.lines.set(l.material_id, l.qty_fisik);
      }
      return json({ disimpan: body.lines.length });
    }
    if (p === `/stock-counts/${SC}/post` && method === 'POST') {
      fx.counts[0].status = 'posted';
      return json({ selisih: 123 });
    }
    if (p === '/finance/material-ratio') {
      return json({ bulan: [
        { bulan: '2026-10', anggaran: 1000000, aktual: 1250000, vendor: 90000, order: 4, opname: true, rasio: 1.25 },
        { bulan: '2026-11', anggaran: 500000, aktual: 0, vendor: 0, order: 2, opname: false, rasio: null },
      ] });
    }
    if (p === '/finance/settings/hpp' && method === 'PUT') {
      fx.metodePuts.push(body);
      fx.metode = { method: body.method, since: body.since || null };
      return json(fx.metode);
    }
    // Endpoint boot lain tidak relevan untuk halaman ini
    if (method === 'GET') return json(p === '/settings' ? {} : []);
    return json({});
  });
}

async function open(browser, user, fx, { width = 1280, light = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route(`${ORIGIN}/**`, async (route) => {
    const u = new URL(route.request().url());
    const file = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    const ext = path.extname(file);
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/json' }[ext] || 'application/octet-stream';
    return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(file) });
  });
  // Pustaka CDN diganti stub minimal: halaman ini tidak memakainya, dan uji
  // tidak boleh bergantung pada jaringan luar.
  await ctx.route(/^https:\/\/(?!erp\.test|api\.lacosindonesia\.com)/, (r) => {
    const u = r.request().url();
    if (/apexcharts/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: 'window.ApexCharts=function(){return{render:()=>Promise.resolve(),updateOptions(){},updateSeries(){},destroy(){}}};' });
    if (/supabase/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient:()=>({channel:()=>{const c={on:()=>c,subscribe:()=>c,send:()=>Promise.resolve()};return c;},removeChannel(){},removeAllChannels(){}})};' });
    if (/\.js(\?|$)/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: '' });
    if (/\.css(\?|$)|fonts\.googleapis/.test(u)) return r.fulfill({ contentType: 'text/css', body: '' });
    return r.abort();
  });
  await setupApi(ctx, user, fx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  if (light) await page.addInitScript(() => { try { localStorage.setItem('theme', 'light'); } catch {} });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => typeof go === 'function' && document.getElementById('app-loader')?.classList.contains('hide'), null, { timeout: 20000 });
  if (light) await page.evaluate(() => document.body.classList.add('light'));
  errors.length = 0; // yang diuji halaman ini, bukan sisa boot dashboard dengan data kosong
  await page.evaluate(() => go('opname'));
  await page.waitForSelector('#opn-root .opn-bar, #opn-root .opn-list', { timeout: 10000 });
  return { ctx, page, errors };
}

const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }); };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  const fx = fixture();

  // ── 1. Gudang memilih bahan utama ─────────────────────────────────────────
  {
    const { ctx, page, errors } = await open(browser, GUDANG, fx, { width: 375 });
    check(await page.isVisible('text=Atur bahan utama'), 'gudang melihat "Atur bahan utama"');
    await page.click('text=Atur bahan utama');
    await page.waitForSelector('.opn-mat');
    check(await page.locator('.opn-mat .badge.ba').count() === 2, 'dua bahan ditandai Usulan');
    await page.click('text=Pilih sesuai usulan');
    check((await page.textContent('#opn-mat-count')).includes('2 bahan'), 'pilih sesuai usulan → 2 bahan');
    await page.click('#opn-mat-save');
    await page.waitForTimeout(200);
    check(fx.matPuts.length === 1 && fx.matPuts[0].ikut.length === 2 && fx.matPuts[0].lepas.length === 0, 'simpan mengirim 2 bahan ikut, 0 lepas');
    check(await noHScroll(page), 'bahan utama: tanpa scroll samping di 375 px');
    await shot(page, '1-bahan-utama-375');
    check(!errors.length, `tanpa error JS (${errors.join(' | ')})`);
    await ctx.close();
  }

  // ── 2. Gudang membuat opname dan menghitung ──────────────────────────────
  {
    const { ctx, page, errors } = await open(browser, GUDANG, fx, { width: 375 });
    await page.click('text=+ Opname baru');
    check(await page.locator('#opn-new-mode').count() === 0, 'gudang tidak bisa memilih opname transisi');
    await page.fill('#opn-new-date', '2026-10-31');
    await page.click('#opn-new-btn');
    await page.waitForSelector('.opn-line');
    check(await page.locator('.opn-line').count() === 2, 'daftar hitung berisi 2 bahan utama');
    check(!(await page.textContent('#opn-lines')).includes('sistem'), 'stok sistem tersembunyi secara default (blind count)');
    await page.check('.opn-check input');
    check((await page.textContent('#opn-lines')).includes('sistem 12'), 'stok sistem tampil setelah diminta');

    const qty = page.locator(`.opn-line[data-mat="${M[0]}"] .opn-qty`);
    await qty.fill('12,5');
    await qty.press('Tab');
    await page.waitForSelector(`#opn-st-${M[0]}.is-saved`);
    check(fx.puts.at(-1)?.lines[0]?.qty_fisik === 12.5, '"12,5" disimpan sebagai 12.5');
    check((await page.textContent('#opn-progress-text')).startsWith('1 dari 2'), 'progres naik ke 1 dari 2');

    const qty2 = page.locator(`.opn-line[data-mat="${M[1]}"] .opn-qty`);
    await qty2.fill('-2');
    await qty2.press('Tab');
    check((await page.textContent(`#opn-st-${M[1]}`)).includes('tidak valid'), 'angka negatif ditolak di layar');
    check(fx.puts.length === 1, 'angka tidak valid tidak dikirim');
    await qty2.fill('0');
    await qty2.press('Tab');
    await page.waitForSelector(`#opn-st-${M[1]}.is-saved`);
    check(fx.puts.at(-1)?.lines[0]?.qty_fisik === 0, '0 (habis) tersimpan sebagai 0, bukan kosong');

    check(await page.locator('.opn-sum').count() === 0, 'gudang tidak melihat pratinjau jurnal / rupiah');
    check(await page.locator('text=Posting jurnal').count() === 0, 'gudang tidak melihat tombol posting');
    await page.fill('.opn-search', 'acp');
    check(await page.locator('.opn-line:not([hidden])').count() === 1, 'pencarian menyaring baris');
    check(await noHScroll(page), 'layar hitung: tanpa scroll samping di 375 px');
    await shot(page, '2-hitung-gudang-375');
    check(!errors.length, `tanpa error JS (${errors.join(' | ')})`);
    await ctx.close();
  }

  // ── 3. Keuangan melihat pratinjau dan memposting ─────────────────────────
  for (const [width, light] of [[1280, false], [375, true]]) {
    const { ctx, page, errors } = await open(browser, ADMIN, fx, { width, light });
    await page.click('.opn-card');
    await page.waitForSelector('.opn-sum');
    const sum = await page.textContent('.opn-sum');
    check(sum.includes('Saldo persediaan di buku') && sum.includes('Barang dalam perjalanan'), `keuangan melihat pratinjau (${width}px${light ? ', terang' : ''})`);
    check(sum.includes('Dr 1-1300 Persediaan'), 'selisih negatif → persediaan didebit');
    check(sum.includes('PO-2026-10-001'), 'barang dalam perjalanan terdaftar');
    check(await page.isEnabled('text=Posting jurnal'), 'posting aktif setelah semua bahan dihitung');
    check(await noHScroll(page), `pratinjau: tanpa scroll samping di ${width} px`);
    await shot(page, `3-pratinjau-${width}${light ? '-terang' : ''}`);
    if (width === 1280) {
      await page.click('text=Posting jurnal');
      await page.click('#conf-ok-btn');
      await page.waitForSelector('.opn-head-title .badge.ba');
      check((await page.textContent('.opn-head-title')).includes('Diposting'), 'status berubah jadi Diposting');
      check(await page.locator('.opn-qty').count() === 0, 'opname terposting tidak bisa diubah');
      check((await page.textContent('.opn-sum')).includes('JU-2026-10-0099'), 'nomor jurnal tampil');
      await shot(page, '4-terposting-1280');

      // Saklar metode: tersedia setelah ada opname terposting (saldo awal persediaan)
      await page.click('text=Kembali');
      await page.waitForSelector('.opn-metode .btn-acc');
      check((await page.textContent('.opn-metode .btn-acc')).includes('1 Nov 2026'), 'tombol mulai periodik = sehari sesudah opname terakhir');
      await page.waitForSelector('.opn-rasio');
      const rasio = await page.textContent('.opn-rasio');
      check(rasio.includes('1,25') && rasio.includes('belum diopname'), 'tabel rasio: 1,25 untuk bulan diopname, "belum diopname" untuk yang belum');
      await page.click('.opn-metode .btn-acc');
      await page.click('#conf-ok-btn');
      await page.waitForSelector('.opn-metode.is-periodik');
      check(fx.metodePuts[0]?.method === 'periodic' && fx.metodePuts[0]?.since === '2026-11-01', 'saklar mengirim periodik sejak 2026-11-01');
      check(await page.isVisible('text=Kembali ke perpetual'), 'saklar balik ke perpetual tersedia');
      await shot(page, '5-metode-periodik-1280');
      fx.counts[0].status = 'draft';
      fx.metode = { method: 'perpetual', since: null };
    }
    check(!errors.length, `tanpa error JS (${errors.join(' | ')})`);
    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(fails ? `\n${fails} FAIL` : '\nSemua PASS');
process.exit(fails ? 1 : 0);
