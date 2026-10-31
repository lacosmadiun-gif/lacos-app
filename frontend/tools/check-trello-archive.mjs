// Uji pencarian halaman Trello Archive (frontend/trello-archive.html) dengan SELURUH
// https://api.lacosindonesia.com/** dicegat data sintetis — tidak ada request ke Trello / API produksi.
//
//   PW=$(npm root -g)/playwright node frontend/tools/check-trello-archive.mjs [folder-screenshot]
//
// Kasus pemilik 30 Okt 2026: card order bernama "<nomor> - KENANGA", pelanggannya dikenal sebagai
// "Ny. Rina Kenanga" — mencari "rina kenanga" dengan filter 1 Okt dulu kosong. Memeriksa: data order
// ERP dimuat otomatis (/customers + /orders per 200), cocok per kata, nama file lampiran, pelanggan
// mirip, no. WA (0812… / +62 …), catatan order, nomor order, alasan cocok di card, filter tanggal awal
// yang dulu bergeser 7 jam — dan tampilan (31 Okt): judul card = pelanggan + nomor & status, board
// tunggal tidak diulang, periode cepat, jumlah filter & Reset kondisional, panel Order ERP + Buka di
// ERP di detail tanpa kotak komentar palsu, HP 390 (tanpa scroll samping, Daftar & Statistik utuh).
// Jam browser dikunci 31 Okt 2026 10.00 WIB supaya "Bulan ini" tidak bergeser.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const API = 'https://api.lacosindonesia.com';
const card = (id, name, date, extra = {}) => ({ id, name, desc: extra.desc || '', url: `https://trello.com/c/${id}`, dateLastActivity: date, labels: [], badges: {}, cover: {}, attachments: extra.attachments || [] });
const CARDS = [
  card('c-okt-1', 'INV-20261027-007 - KENANGA', '2026-10-30T02:06:00.000Z', { desc: 'Customer: KENANGA' }),
  card('c-okt-2', 'INV-20261011-004 - KENANGA', '2026-10-13T09:09:00.000Z'),
  card('c-sep', 'INV-20260928-002 - KENANGA', '2026-09-30T03:44:00.000Z', { attachments: [{ id: 'a1', name: 'rina kenanga 29 sep.dxf', url: 'https://x/a1', bytes: 10, mimeType: 'application/dxf' }] }),
  card('c-rina', 'INV-20261005-002 - RINA SARI', '2026-10-06T05:00:00.000Z'),
  card('c-pagi', 'Desain logo Toko Budi', '2026-09-30T20:30:00.000Z'), // 1 Okt 03.30 WIB
  card('c-neon', 'INV-20261020-004 - CV CONTOH JAYA', '2026-10-21T04:00:00.000Z'),
];
const CUST = [
  { id: 'k1', nama: 'KENANGA', telepon: '6281399990001' },
  { id: 'm1', nama: 'Ny. RINA KENANGA', telepon: null },
  { id: 'ms', nama: 'RINA SARI', telepon: '6281200001111' },
  { id: 'bm', nama: 'CV CONTOH JAYA', telepon: '6285600002222' },
];
const ORDERS = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', nomor_order: 'INV-20261027-007', customer_nama: 'KENANGA', customer_id: 'k1', customer_telp: '081399990001', status: 'done', trello_card_id: 'c-okt-1', catatan: null },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', nomor_order: 'INV-20261011-004', customer_nama: 'KENANGA', customer_id: 'k1', customer_telp: '6281399990001', status: 'done', trello_card_id: 'c-okt-2', catatan: null },
  // tanpa trello_card_id: ditautkan lewat nomor di nama card
  { id: 'aaaaaaaa-0000-4000-8000-000000000003', nomor_order: 'INV-20260928-002', customer_nama: 'KENANGA', customer_id: 'k1', customer_telp: '6281399990001', status: 'done', trello_card_id: null, catatan: null },
  { id: 'aaaaaaaa-0000-4000-8000-000000000004', nomor_order: 'INV-20261005-002', customer_nama: 'RINA SARI', customer_id: 'ms', customer_telp: '6281200001111', status: 'done', trello_card_id: 'c-rina', catatan: null },
  { id: 'aaaaaaaa-0000-4000-8000-000000000006', nomor_order: 'INV-20261020-004', customer_nama: 'CV CONTOH JAYA', customer_id: 'bm', customer_telp: null, status: 'done', trello_card_id: 'c-neon', catatan: 'Neon box 2 sisi, kabel 3 m' },
];
const checks = [], errors = [], hits = [];
const check = (n, c, d = '') => checks.push(`${c ? 'PASS' : 'FAIL'} ${n}${!c && d ? ' — ' + d : ''}`);
const b = await chromium.launch();
// Rute yang sama untuk konteks desktop & HP
async function pasangRute(c) {
  await c.route('https://erp.test/**', r => {
    const p = new URL(r.request().url()).pathname;
    const f = path.join(REPO, 'frontend', p === '/' ? 'index.html' : p);
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  });
  await c.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await c.route(`${API}/**`, r => {
    const u = new URL(r.request().url()); hits.push(u.pathname + u.search);
    const json = (d, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': 'https://erp.test', 'access-control-allow-credentials': 'true' }, body: JSON.stringify(d) });
    if (r.request().method() === 'OPTIONS') return json({});
    if (u.pathname === '/trello/boards') return json([{ id: 'b1', name: 'Produksi', url: 'https://trello.com/b/b1' }]);
    if (u.pathname === '/trello/boards/b1/closed-cards') return json(u.searchParams.get('before') ? [] : CARDS);
    if (u.pathname === '/customers') return json(CUST);
    if (u.pathname === '/orders') return json({ data: u.searchParams.get('page') === '1' ? ORDERS : [], total: ORDERS.length });
    if (/^\/trello\/cards\/.+\/actions$/.test(u.pathname)) return json([]);
    return json({ error: 'tidak ditiru ' + u.pathname }, 404);
  });
}
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Jakarta', locale: 'id-ID' });
await pasangRute(ctx);
const NOW = new Date('2026-10-31T10:00:00+07:00');
const page = await ctx.newPage();
await page.clock.setFixedTime(NOW);
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.goto('https://erp.test/trello-archive.html');
await page.waitForTimeout(2500); // dimuat otomatis — tanpa klik "Muat Arsip"
const NAMA = Object.fromEntries(CARDS.map(c => [c.id, c.name]));
// Hasil dibaca per id card (judul card kini nama pelanggan, bukan nama card Trello)
const nama = () => page.$$eval('#res .ac', els => els.map(e => e.dataset.id)).then(ids => ids.map(id => NAMA[id]));
const why = () => page.$$eval('#res .ac', els => els.map(e => [e.dataset.id, e.querySelector('.why')?.textContent || ''])).then(r => r.map(([id, w]) => [NAMA[id], w]));
const cari = async (q) => { await page.fill('#qi', q); await page.evaluate(() => doFilter()); await page.waitForTimeout(150); };
const note = () => page.$eval('#res', el => el.querySelector('.rh-note')?.textContent || '');
const kartu = () => page.$$eval('#res .ac', els => els.map(e => ({ id: e.dataset.id, judul: e.querySelector('.act').textContent, sub: e.querySelector('.ac-sub')?.textContent || '', board: !!e.querySelector('.bpill'), desc: e.querySelector('.acd')?.textContent || '' })));
let k = await kartu();
const kOkt = k.find(x => x.id === 'c-okt-1'), kNeon = k.find(x => x.id === 'c-neon'), kLain = k.find(x => x.id === 'c-pagi');
check('Dimuat otomatis tanpa klik; card order berjudul pelanggan + nomor · status, board tunggal tidak diulang',
  k.length === 6 && kOkt.judul === 'KENANGA' && kOkt.sub === 'INV-20261027-007Selesai' && !k.some(x => x.board) && kLain.judul === 'Desain logo Toko Budi' && !kLain.sub, JSON.stringify(k));
check('Card order menampilkan catatan order ERP, bukan deskripsi Trello yang mengulang nomor & pelanggan',
  kNeon.desc === 'Neon box 2 sisi, kabel 3 m' && kOkt.desc === '', JSON.stringify([kNeon, kOkt]));
check('Tanpa filter: tombol Reset tersembunyi, jumlah filter kosong',
  await page.locator('#resetBtn').isHidden() && await page.locator('#fCount').isHidden());
check('ERP dimuat: /customers + /orders tab=all per 200', hits.some(h => h === '/customers') && hits.some(h => h.startsWith('/orders?tab=all&limit=200&page=1')), hits.join(' '));

await cari('rina kenanga');
let n = await nama(), w = await why();
check('"rina kenanga": card Sep (lampiran) dulu, lalu 2 card Okt pelanggan mirip KENANGA; RINA SARI tidak',
  JSON.stringify(n) === JSON.stringify(['INV-20260928-002 - KENANGA', 'INV-20261027-007 - KENANGA', 'INV-20261011-004 - KENANGA']), JSON.stringify(n));
check('"rina kenanga": alasan — lampiran untuk Sep, "Pelanggan mirip" untuk Okt (judulnya sudah KENANGA)',
  w[0][1] === 'Cocok di lampiran: rina kenanga 29 sep.dxf' && w[1][1] === 'Pelanggan mirip — tidak memuat semua kata' && w[2][1] === 'Pelanggan mirip — tidak memuat semua kata', JSON.stringify(w));
check('"rina kenanga": catatan hasil menyebut card penuh + pelanggan mirip', (await note()) === '1 card memuat semua kata, ditambah 2 card dari pelanggan bernama mirip (KENANGA).', await note());

// Filter 1 Okt – sekarang (kasus pemilik): hanya 2 card Okt, catatan "tidak ada card yang memuat semua kata"
await page.click('#fbox-collapse-btn');
check('Tombol Filter membuka panel (aria-expanded) berlabel Periode/Urutkan/Isi card; grup Board tersembunyi (1 board)',
  await page.locator('#fpanel').isVisible() && (await page.getAttribute('#fbox-collapse-btn', 'aria-expanded')) === 'true'
  && await page.locator('#fgBoard').isHidden() && (await page.locator('#fpanel .fgroup-l').allTextContents()).join('|') === 'Periode|Board|Urutkan|Isi card');
await page.click('[data-periode="bulan-ini"]');
await page.waitForTimeout(150);
check('Periode "Bulan ini" → 1 Okt s/d kosong, chip aktif, Filter (1), Reset muncul',
  await page.evaluate(() => [dpVal('dpFrom'), dpVal('dpTo')].join('|')) === '2026-10-01|' && await page.locator('[data-periode="bulan-ini"].on').count() === 1
  && (await page.textContent('#fCount')) === '1' && await page.locator('#resetBtn').isVisible());
n = await nama();
check('"rina kenanga" + filter 1 Okt: 2 card Okt KENANGA muncul (dulu kosong)', JSON.stringify(n) === JSON.stringify(['INV-20261027-007 - KENANGA', 'INV-20261011-004 - KENANGA']), JSON.stringify(n));
check('catatan: tidak ada yang memuat semua kata → pelanggan mirip', (await note()).startsWith('Tidak ada card yang memuat semua kata. Menampilkan 2 card dari pelanggan bernama mirip: KENANGA'), await note());

await cari('');
n = await nama();
check('Filter mulai 1 Okt menyertakan card 1 Okt 03.30 WIB (dulu terbuang 7 jam pertama)', n.includes('Desain logo Toko Budi') && !n.includes('INV-20260928-002 - KENANGA'), JSON.stringify(n));
await page.click('[data-periode="bulan-lalu"]');
await page.waitForTimeout(100);
check('Periode "Bulan lalu" → 1–30 Sep', await page.evaluate(() => [dpVal('dpFrom'), dpVal('dpTo')].join('|')) === '2026-09-01|2026-09-30');
await page.click('[data-periode="semua"]');
await page.waitForTimeout(100);

await cari('0813 9999 0001');
w = await why();
check('No. WA "0813 9999 0001" → 3 card KENANGA (termasuk yang tertaut lewat nomor order), alasan no. WA',
  w.length === 3 && w.every(([nm, y]) => nm.endsWith('KENANGA') && y === 'Cocok di no. WA pelanggan'), JSON.stringify(w));
await cari('+62 812-0000-1111');
n = await nama();
check('No. WA format +62 → RINA SARI', JSON.stringify(n) === JSON.stringify(['INV-20261005-002 - RINA SARI']), JSON.stringify(n));

await cari('neon box');
w = await why();
check('"neon box" → card Contoh Jaya lewat catatan order ERP', w.length === 1 && w[0][0] === 'INV-20261020-004 - CV CONTOH JAYA' && w[0][1] === 'Cocok di catatan order: Neon box 2 sisi, kabel 3 m', JSON.stringify(w));

await cari('rina');
n = await nama();
check('"rina" (satu kata): lampiran Sep + RINA SARI, tanpa pelanggan mirip', n.length === 2 && n.includes('INV-20261005-002 - RINA SARI') && n.includes('INV-20260928-002 - KENANGA') && !(await note()), JSON.stringify(n));

await cari('kenanga 20261027');
n = await nama();
check('Urutan bebas, nomor order: "kenanga 20261027" → INV-20261027-007', JSON.stringify(n) === JSON.stringify(['INV-20261027-007 - KENANGA']), JSON.stringify(n));

await cari('rina kenanga');
await page.locator('#res .ac').nth(1).click();
await page.waitForTimeout(300);
const panel = await page.$eval('#mQuick', el => [...el.querySelectorAll('.erp-grid > div')].map(d => d.textContent));
const buka = await page.getAttribute('#mQuick a', 'href').catch(() => null);
check('Detail: judul pelanggan, panel Order ERP (nomor, status, pelanggan, no. WA) + Buka di ERP',
  (await page.textContent('#mTitle')) === 'KENANGA' && (await page.textContent('#mBoard')) === 'INV-20261027-007 - KENANGA'
  && JSON.stringify(panel) === JSON.stringify(['Nomor orderINV-20261027-007', 'StatusSelesai', 'PelangganKENANGA', 'No. WA081399990001'])
  && buka === '/?order=aaaaaaaa-0000-4000-8000-000000000001#penjualan', JSON.stringify([panel, buka]));
check('Detail: tanpa tombol "..." dan tanpa kotak "Tulis komentar" (arsip hanya baca)',
  !(await page.locator('#ov .micon', { hasText: '...' }).count()) && !(await page.locator('#mCommentBox').count()));
if (OUT) { await page.screenshot({ path: path.join(OUT, 'arsip-detail.png') }); await page.evaluate(() => closeM()); await page.waitForTimeout(200); await page.screenshot({ path: path.join(OUT, 'arsip-cari.png') }); }
if (OUT) { // semua tampilan desktop, dua tema
  await cari('');
  for (const tema of ['gelap', 'terang']) {
    await page.evaluate(t => document.body.classList.toggle('light', t === 'terang'), tema);
    for (const v of ['grid', 'list', 'timeline', 'stats']) {
      await page.evaluate(v => setView(v), v); await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, `arsip-${tema}-${v}.png`), fullPage: true });
    }
  }
  await page.evaluate(() => setView('grid')); await page.locator('#res .ac').first().click(); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'arsip-terang-detail.png') });
}
await ctx.close();

// HP 390 (layar sentuh): tanpa scroll samping di semua tampilan, judul Daftar utuh, Statistik 1 kolom
const ctxHp = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'Asia/Jakarta', locale: 'id-ID' });
await pasangRute(ctxHp);
const hp = await ctxHp.newPage();
await hp.clock.setFixedTime(NOW);
hp.on('pageerror', e => errors.push(String(e)));
await hp.goto('https://erp.test/trello-archive.html');
await hp.waitForTimeout(2500);
const luber = () => hp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const hasil = {};
for (const v of ['grid', 'list', 'timeline', 'stats']) {
  await hp.evaluate(v => setView(v), v); await hp.waitForTimeout(250);
  hasil[v] = await luber();
  if (OUT) await hp.screenshot({ path: path.join(OUT, `arsip-hp-${v}.png`), fullPage: true });
}
await hp.evaluate(() => setView('list')); await hp.waitForTimeout(200);
const judulUtuh = await hp.$$eval('#res .ac .act', els => els.every(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().width > 150));
await hp.evaluate(() => setView('stats')); await hp.waitForTimeout(200);
const kolomStat = await hp.$$eval('.sgrid > .box', els => new Set(els.map(e => Math.round(e.getBoundingClientRect().left))).size);
check('[390] tanpa scroll samping (kartu/daftar/timeline/statistik), judul Daftar utuh, Statistik 1 kolom',
  Object.values(hasil).every(x => x <= 0) && judulUtuh && kolomStat === 1, JSON.stringify({ ...hasil, judulUtuh, kolomStat }));
await ctxHp.close();
await b.close();
console.log(checks.join('\n'));
console.log(errors.length ? 'ERROR:\n' + errors.join('\n') : 'tanpa error console');
const f = checks.filter(c => c.startsWith('FAIL')).length;
console.log(`${checks.length - f}/${checks.length} lolos`);
process.exitCode = f || errors.length ? 1 : 0;
