// Uji pencarian halaman Trello Archive (frontend/trello-archive.html) dengan SELURUH
// https://api.lacosindonesia.com/** dicegat data sintetis — tidak ada request ke Trello / API produksi.
//
//   PW=$(npm root -g)/playwright node frontend/tools/check-trello-archive.mjs [folder-screenshot]
//
// Kasus pemilik 30 Okt 2026: card order bernama "<nomor> - KENANGA", pelanggannya dikenal sebagai
// "Ny. Rina Kenanga" — mencari "rina kenanga" dengan filter 1 Okt dulu kosong. Memeriksa: data order
// ERP dimuat (/customers + /orders per 200), cocok per kata, nama file lampiran, pelanggan mirip,
// no. WA (0812… / +62 …), catatan order, nomor order, alasan cocok di card, chip Order ERP di
// detail, dan filter tanggal awal yang dulu bergeser 7 jam.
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
  { id: 'o1', nomor_order: 'INV-20261027-007', customer_nama: 'KENANGA', customer_id: 'k1', customer_telp: '081399990001', status: 'done', trello_card_id: 'c-okt-1', catatan: null },
  { id: 'o2', nomor_order: 'INV-20261011-004', customer_nama: 'KENANGA', customer_id: 'k1', customer_telp: '6281399990001', status: 'done', trello_card_id: 'c-okt-2', catatan: null },
  // tanpa trello_card_id: ditautkan lewat nomor di nama card
  { id: 'o3', nomor_order: 'INV-20260928-002', customer_nama: 'KENANGA', customer_id: 'k1', customer_telp: '6281399990001', status: 'done', trello_card_id: null, catatan: null },
  { id: 'o4', nomor_order: 'INV-20261005-002', customer_nama: 'RINA SARI', customer_id: 'ms', customer_telp: '6281200001111', status: 'done', trello_card_id: 'c-rina', catatan: null },
  { id: 'o6', nomor_order: 'INV-20261020-004', customer_nama: 'CV CONTOH JAYA', customer_id: 'bm', customer_telp: null, status: 'done', trello_card_id: 'c-neon', catatan: 'Neon box 2 sisi, kabel 3 m' },
];
const checks = [], errors = [], hits = [];
const check = (n, c, d = '') => checks.push(`${c ? 'PASS' : 'FAIL'} ${n}${!c && d ? ' — ' + d : ''}`);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Jakarta', locale: 'id-ID' });
await ctx.route('https://erp.test/**', r => {
  const p = new URL(r.request().url()).pathname;
  const f = path.join(REPO, 'frontend', p === '/' ? 'index.html' : p);
  if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
});
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await ctx.route(`${API}/**`, r => {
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
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.goto('https://erp.test/trello-archive.html');
await page.waitForTimeout(800);
await page.evaluate(() => load());
await page.waitForTimeout(2500);
const nama = () => page.$$eval('#res .ac .act', els => els.map(e => e.textContent));
const why = () => page.$$eval('#res .ac', els => els.map(e => [e.querySelector('.act').textContent, e.querySelector('.why')?.textContent || '']));
const cari = async (q) => { await page.fill('#qi', q); await page.evaluate(() => doFilter()); await page.waitForTimeout(150); };
const note = () => page.$eval('#res', el => el.querySelector('.rh-note')?.textContent || '');
check('ERP dimuat: /customers + /orders tab=all per 200', hits.some(h => h === '/customers') && hits.some(h => h.startsWith('/orders?tab=all&limit=200&page=1')), hits.join(' '));

await cari('rina kenanga');
let n = await nama(), w = await why();
check('"rina kenanga": card Sep (lampiran) dulu, lalu 2 card Okt pelanggan mirip KENANGA; RINA SARI tidak',
  JSON.stringify(n) === JSON.stringify(['INV-20260928-002 - KENANGA', 'INV-20261027-007 - KENANGA', 'INV-20261011-004 - KENANGA']), JSON.stringify(n));
check('"rina kenanga": alasan — lampiran untuk Sep, "Pelanggan mirip: KENANGA" untuk Okt',
  w[0][1] === 'Cocok di lampiran: rina kenanga 29 sep.dxf' && w[1][1] === 'Pelanggan mirip: KENANGA' && w[2][1] === 'Pelanggan mirip: KENANGA', JSON.stringify(w));
check('"rina kenanga": catatan hasil menyebut card penuh + pelanggan mirip', (await note()) === '1 card memuat semua kata, ditambah 2 card dari pelanggan bernama mirip (KENANGA).', await note());

// Filter 1 Okt – sekarang (kasus pemilik): hanya 2 card Okt, catatan "tidak ada card yang memuat semua kata"
await page.evaluate(() => { _DP.dpFrom.sel = '2026-10-01'; doFilter(); });
await page.waitForTimeout(150);
n = await nama();
check('"rina kenanga" + filter 1 Okt: 2 card Okt KENANGA muncul (dulu kosong)', JSON.stringify(n) === JSON.stringify(['INV-20261027-007 - KENANGA', 'INV-20261011-004 - KENANGA']), JSON.stringify(n));
check('catatan: tidak ada yang memuat semua kata → pelanggan mirip', (await note()).startsWith('Tidak ada card yang memuat semua kata. Menampilkan 2 card dari pelanggan bernama mirip: KENANGA'), await note());

await cari('');
n = await nama();
check('Filter mulai 1 Okt menyertakan card 1 Okt 03.30 WIB (dulu terbuang 7 jam pertama)', n.includes('Desain logo Toko Budi') && !n.includes('INV-20260928-002 - KENANGA'), JSON.stringify(n));
await page.evaluate(() => { _DP.dpFrom.sel = null; doFilter(); });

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
const q = await page.$eval('#mQuick', el => el.textContent.replace(/\s+/g, ' '));
check('Detail card Okt: chip Order ERP nomor · Selesai · KENANGA', q.includes('Order ERP INV-20261027-007 · Selesai · KENANGA'), q);
if (OUT) { await page.screenshot({ path: path.join(OUT, 'arsip-detail.png') }); await page.evaluate(() => closeM()); await page.waitForTimeout(200); await page.screenshot({ path: path.join(OUT, 'arsip-cari.png') }); }
await b.close();
console.log(checks.join('\n'));
console.log(errors.length ? 'ERROR:\n' + errors.join('\n') : 'tanpa error console');
const f = checks.filter(c => c.startsWith('FAIL')).length;
console.log(`${checks.length - f}/${checks.length} lolos`);
process.exitCode = f || errors.length ? 1 : 0;
