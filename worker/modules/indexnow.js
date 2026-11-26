// IndexNow — memberi tahu Bing, Yandex, Seznam, Naver, dan Yep bahwa halaman baru/berubah sudah siap
// di-crawl (Bing juga memasok DuckDuckGo, Copilot, dan pencarian ChatGPT). Google tidak memakai IndexNow;
// Google membaca sitemap sendiri.
//
// Sekali sehari sesudah artikel otomatis terbit (09.00 WIB, selesai ±09.30): ambil sitemap, kirim URL
// yang lastmod-nya sesudah kiriman terakhir (artikel baru/diedit di CMS) + beranda & /media (daftar
// artikel ikut berubah). Kiriman pertama = seluruh sitemap. Status per hari di KV `indexnow:YYYY-MM-DD`,
// tanggal kiriman terakhir yang berhasil di `indexnow:terakhir`.
//
// Kunci IndexNow memang publik: berkasnya disajikan di https://lacosindonesia.com/<kunci>.txt
// (landing/<kunci>.txt) supaya mesin pencari bisa memastikan kiriman datang dari pemilik situs.
import { tanggalWib, jamWib } from './auto-post.js';

export const INDEXNOW_KEY = 'beff8f8d48cae534adcc53a6495afeed';
export const SITUS = 'https://lacosindonesia.com';
export const JAM_INDEXNOW = '09:40';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAKS_PERCOBAAN = 3;
const JEDA_ULANG_MS = 2 * 3600e3;
const SELALU = [`${SITUS}/`, `${SITUS}/media`];

// <url><loc>…</loc><lastmod>YYYY-MM-DD</lastmod></url> → [{ loc, lastmod }]
export function bacaSitemap(xml) {
  return [...String(xml || '').matchAll(/<url>([\s\S]*?)<\/url>/gi)].map(([, isi]) => ({
    loc: ((isi.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i) || [])[1] || '').replace(/&amp;/g, '&'),
    lastmod: ((isi.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i) || [])[1] || '').slice(0, 10) || null,
  })).filter((u) => u.loc.startsWith(`${SITUS}/`));
}

// URL yang perlu dikirim: semua (kiriman pertama) atau yang berubah sejak `sejak` (YYYY-MM-DD, inklusif).
export function pilihUrl(entri, sejak) {
  if (!sejak) return [...new Set(entri.map((u) => u.loc))];
  const berubah = entri.filter((u) => u.lastmod && u.lastmod >= sejak).map((u) => u.loc);
  return berubah.length ? [...new Set([...berubah, ...SELALU])] : [];
}

export async function kirimIndexNow(urls, fetchFn = fetch) {
  const daftar = [...new Set(urls)].filter((u) => u.startsWith(`${SITUS}/`)).slice(0, 10000);
  if (!daftar.length) return { status: 0, jumlah: 0 };
  const res = await fetchFn(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(SITUS).host, key: INDEXNOW_KEY, keyLocation: `${SITUS}/${INDEXNOW_KEY}.txt`, urlList: daftar }),
  });
  return { status: res.status, jumlah: daftar.length };
}

// Apakah putaran cron ini perlu mengirim IndexNow? (lihat autoPostPerluJalan di auto-post.js). Satu baca KV.
export async function indexNowPerluJalan({ env, now = new Date(), kv = env?.SESSIONS }) {
  const ms = now.getTime();
  if (!kv || jamWib(ms) < JAM_INDEXNOW) return false;
  let status = {};
  try { status = JSON.parse((await kv.get(`indexnow:${tanggalWib(ms)}`)) || '{}'); } catch { status = {}; }
  if (status.ok || (status.percobaan || 0) >= MAKS_PERCOBAAN) return false;
  return !(status.waktu && ms - Date.parse(status.waktu) < JEDA_ULANG_MS);
}

export async function runIndexNow({ env, now = new Date(), kv = env.SESSIONS, fetchFn = fetch }) {
  const ms = now.getTime();
  const hariIni = tanggalWib(ms);
  if (jamWib(ms) < JAM_INDEXNOW) return { skipped: 'belum jamnya' };
  if (!kv) return { skipped: 'KV tidak tersedia' };
  const kunci = `indexnow:${hariIni}`;
  let status = {};
  try { status = JSON.parse((await kv.get(kunci)) || '{}'); } catch { status = {}; }
  if (status.ok) return { skipped: 'sudah hari ini' };
  if ((status.percobaan || 0) >= MAKS_PERCOBAAN) return { skipped: 'gagal 3x hari ini' };
  // Ditolak (biasanya 429 saat kunci baru diverifikasi) → coba lagi paling cepat 2 jam kemudian,
  // bukan di putaran cron 5 menit berikutnya (26 Nov 2026: 3x 429 dalam 15 menit).
  if (status.waktu && ms - Date.parse(status.waktu) < JEDA_ULANG_MS) return { skipped: 'menunggu jeda coba lagi' };

  const sejak = await kv.get('indexnow:terakhir'); // tanggal kiriman terakhir yang diterima
  const sm = await fetchFn(`${SITUS}/sitemap.xml`, { headers: { 'User-Agent': 'LacosIndexNow/1.0' } });
  if (!sm.ok) throw new Error(`sitemap ${sm.status}`);
  const urls = pilihUrl(bacaSitemap(await sm.text()), sejak);
  const hasil = urls.length ? await kirimIndexNow(urls, fetchFn) : { status: 0, jumlah: 0 };
  // 200 = diterima, 202 = diterima & kunci sedang diverifikasi. Selain itu (400/403/422/429) dicoba lagi
  // di putaran cron berikutnya, paling banyak 3x sehari.
  const ok = hasil.jumlah === 0 || hasil.status === 200 || hasil.status === 202;
  const percobaan = (status.percobaan || 0) + 1;
  await kv.put(kunci, JSON.stringify({ ...hasil, ok, percobaan, sejak: sejak || null, waktu: now.toISOString() }), { expirationTtl: 60 * 86400 });
  if (ok && hasil.jumlah) await kv.put('indexnow:terakhir', hariIni);
  if (!ok) console.warn('[indexnow] ditolak', hasil.status, hasil.jumlah, `percobaan ${percobaan}`);
  return { ...hasil, sejak: sejak || null, ok, percobaan };
}
