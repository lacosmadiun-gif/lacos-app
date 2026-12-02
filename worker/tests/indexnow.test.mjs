import test from 'node:test';
import assert from 'node:assert/strict';
import { bacaSitemap, pilihUrl, kirimIndexNow, runIndexNow, INDEXNOW_KEY, SITUS } from '../modules/indexnow.js';

const SITEMAP = `<?xml version="1.0"?><urlset>
  <url><loc>${SITUS}/</loc><changefreq>weekly</changefreq></url>
  <url><loc>${SITUS}/media</loc></url>
  <url><loc>${SITUS}/layanan/cnc-router</loc></url>
  <url><loc>${SITUS}/media/artikel-lama</loc><lastmod>2026-08-03</lastmod></url>
  <url><loc>${SITUS}/media/artikel-baru</loc><lastmod>2026-11-26</lastmod></url>
  <url><loc>https://lain.example/x</loc><lastmod>2026-11-26</lastmod></url>
</urlset>`;

function kvPalsu(awal = {}) {
  const isi = new Map(Object.entries(awal));
  return { isi, get: async (k) => isi.get(k) ?? null, put: async (k, v) => { isi.set(k, v); } };
}
function fetchPalsu(statusIndexNow = 200) {
  const panggilan = [];
  const fn = async (url, opt = {}) => {
    panggilan.push({ url, opt });
    if (url.endsWith('/sitemap.xml')) return { ok: true, status: 200, text: async () => SITEMAP };
    return { ok: statusIndexNow < 300, status: statusIndexNow };
  };
  return { fn, panggilan };
}
// 26 Nov 2026 03:00 UTC = 10:00 WIB (sesudah JAM_INDEXNOW 09:40)
const PAGI = new Date('2026-11-26T03:00:00Z');

test('bacaSitemap: loc + lastmod, hanya host sendiri', () => {
  const e = bacaSitemap(SITEMAP);
  assert.equal(e.length, 5);
  assert.deepEqual(e.find((u) => u.loc.endsWith('artikel-baru')), { loc: `${SITUS}/media/artikel-baru`, lastmod: '2026-11-26' });
  assert.equal(e.find((u) => u.loc === `${SITUS}/`).lastmod, null);
});

test('pilihUrl: kiriman pertama = semua; sesudahnya hanya yang berubah + beranda & /media', () => {
  const e = bacaSitemap(SITEMAP);
  assert.equal(pilihUrl(e, null).length, 5);
  assert.deepEqual(pilihUrl(e, '2026-11-25').sort(), [`${SITUS}/`, `${SITUS}/media`, `${SITUS}/media/artikel-baru`].sort());
  assert.deepEqual(pilihUrl(e, '2026-11-27'), [], 'tidak ada yang berubah → tidak mengirim apa pun');
});

test('kirimIndexNow: payload sesuai protokol, URL host lain dibuang', async () => {
  const { fn, panggilan } = fetchPalsu(202);
  const r = await kirimIndexNow([`${SITUS}/a`, `${SITUS}/a`, 'https://lain.example/b'], fn);
  assert.deepEqual(r, { status: 202, jumlah: 1, endpoint: 'https://api.indexnow.org/indexnow' });
  const body = JSON.parse(panggilan[0].opt.body);
  assert.equal(panggilan[0].url, 'https://api.indexnow.org/indexnow');
  assert.match(panggilan[0].opt.headers['User-Agent'], /LacosIndexNow/);
  assert.deepEqual(body, { host: 'lacosindonesia.com', key: INDEXNOW_KEY, keyLocation: `${SITUS}/${INDEXNOW_KEY}.txt`, urlList: [`${SITUS}/a`] });
});

test('runIndexNow: belum jamnya, lalu sekali sehari, mencatat tanggal kiriman terakhir', async () => {
  const kv = kvPalsu({ 'indexnow:terakhir': '2026-11-25' });
  const { fn, panggilan } = fetchPalsu(200);
  assert.equal((await runIndexNow({ env: {}, kv, fetchFn: fn, now: new Date('2026-11-26T02:30:00Z') })).skipped, 'belum jamnya');
  const r = await runIndexNow({ env: {}, kv, fetchFn: fn, now: PAGI });
  assert.equal(r.ok, true);
  assert.equal(r.jumlah, 3);
  assert.equal(kv.isi.get('indexnow:terakhir'), '2026-11-26');
  const lagi = await runIndexNow({ env: {}, kv, fetchFn: fn, now: new Date('2026-11-26T05:00:00Z') });
  assert.equal(lagi.skipped, 'sudah hari ini');
  assert.equal(panggilan.filter((p) => p.url.includes('indexnow')).length, 1);
});

test('runIndexNow: ditolak → dicoba lagi paling banyak 3x, berjeda ≥2 jam, tanggal terakhir tidak maju', async () => {
  const kv = kvPalsu({ 'indexnow:terakhir': '2026-11-25' });
  const { fn, panggilan } = fetchPalsu(429);
  await runIndexNow({ env: {}, kv, fetchFn: fn, now: PAGI });
  const cepat = await runIndexNow({ env: {}, kv, fetchFn: fn, now: new Date(PAGI.getTime() + 5 * 60e3) });
  assert.equal(cepat.skipped, 'menunggu jeda coba lagi');
  for (let i = 1; i <= 4; i++) await runIndexNow({ env: {}, kv, fetchFn: fn, now: new Date(PAGI.getTime() + i * 2.5 * 3600e3) });
  assert.equal(panggilan.filter((p) => p.url.includes('api.indexnow.org')).length, 3, '3 percobaan');
  assert.equal(panggilan.filter((p) => p.url.includes('indexnow')).length, 9, 'tiap percobaan mencoba 3 endpoint');
  assert.equal(kv.isi.get('indexnow:terakhir'), '2026-11-25');
  assert.equal(JSON.parse(kv.isi.get('indexnow:2026-11-26')).percobaan, 3);
});

test('runIndexNow: kiriman pertama mengirim seluruh sitemap', async () => {
  const kv = kvPalsu();
  const { fn, panggilan } = fetchPalsu(200);
  const r = await runIndexNow({ env: {}, kv, fetchFn: fn, now: PAGI });
  assert.equal(r.jumlah, 5);
  assert.equal(JSON.parse(panggilan.find((p) => p.url.includes('indexnow')).opt.body).urlList.length, 5);
});

test('indexNowPerluJalan: hanya sesudah 09.40, belum berhasil, belum 3x, dan sudah lewat jeda', async () => {
  const { indexNowPerluJalan } = await import('../modules/indexnow.js');
  const kv = kvPalsu();
  assert.equal(await indexNowPerluJalan({ env: {}, kv, now: new Date('2026-11-26T02:30:00Z') }), false, '09.30 WIB');
  assert.equal(await indexNowPerluJalan({ env: {}, kv, now: PAGI }), true);
  kv.isi.set('indexnow:2026-11-26', JSON.stringify({ ok: false, percobaan: 1, waktu: '2026-11-26T02:55:00Z' }));
  assert.equal(await indexNowPerluJalan({ env: {}, kv, now: PAGI }), false, 'masih dalam jeda 2 jam');
  assert.equal(await indexNowPerluJalan({ env: {}, kv, now: new Date('2026-11-26T05:00:00Z') }), true, 'jeda lewat');
  kv.isi.set('indexnow:2026-11-26', JSON.stringify({ ok: true, percobaan: 1 }));
  assert.equal(await indexNowPerluJalan({ env: {}, kv, now: new Date('2026-11-26T05:00:00Z') }), false, 'sudah berhasil');
  assert.equal(await indexNowPerluJalan({ env: {}, now: PAGI }), false, 'tanpa KV');
});

test('kirimIndexNow: 429 dari api.indexnow.org → dicoba ke Bing, lalu Yandex', async () => {
  const panggilan = [];
  const status = { 'https://api.indexnow.org/indexnow': 429, 'https://www.bing.com/indexnow': 429, 'https://yandex.com/indexnow': 202 };
  const fn = async (url, opt) => { panggilan.push(url); return { ok: status[url] < 300, status: status[url] }; };
  const r = await kirimIndexNow([`${SITUS}/a`], fn);
  assert.deepEqual(panggilan, ['https://api.indexnow.org/indexnow', 'https://www.bing.com/indexnow', 'https://yandex.com/indexnow']);
  assert.deepEqual(r, { status: 202, jumlah: 1, endpoint: 'https://yandex.com/indexnow' });
  const semuaTolak = await kirimIndexNow([`${SITUS}/a`], async () => ({ ok: false, status: 429 }));
  assert.equal(semuaTolak.status, 429);
});
