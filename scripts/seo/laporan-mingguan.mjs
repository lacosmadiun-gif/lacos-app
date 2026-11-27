#!/usr/bin/env node
// Laporan SEO mingguan lacosindonesia.com (2026-11-25) — dijalankan .github/workflows/seo-mingguan.yml
// tiap Sabtu pagi, hasilnya jadi GitHub Issue berlabel `laporan-seo` (pemilik repo di-mention →
// email). Isi:
//   1. Postingan otomatis minggu itu (dari API publik) — hari yang bolong ditandai.
//   2. Google Search Console (kalau secret GSC_SERVICE_ACCOUNT ada): klik, tayangan, CTR, posisi
//      vs minggu sebelumnya, kueri & halaman teratas, kueri "hampir halaman 1", posisi kata kunci
//      target (worker/modules/seo-keywords.js), status indeks artikel baru (URL Inspection API).
//   3. Kesehatan teknis: semua URL sitemap diambil sebagai Googlebot — status, noindex, canonical,
//      title/description, H1, JSON-LD.
//   4. PageSpeed Insights (HP) beranda, satu halaman layanan, artikel terbaru — dibanding minggu lalu.
//   5. Rekomendasi otomatis dari temuan di atas.
// Data minggu ini disisipkan sebagai komentar HTML di issue supaya laporan berikutnya bisa membandingkan.
//
// Lokal (tanpa membuat issue): DRY_RUN=1 node scripts/seo/laporan-mingguan.mjs
// Tanpa GSC_SERVICE_ACCOUNT bagian 2 diganti petunjuk menyambungkan (docs/SEO_LAPORAN.md).
import { createSign } from 'node:crypto';
import { KATA_KUNCI } from '../../worker/modules/seo-keywords.js';
import { crawl } from './crawl.mjs';

export const SITUS = 'https://lacosindonesia.com';
const API = 'https://api.lacosindonesia.com';
const UA_GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
export const LABEL = 'laporan-seo';
const WIB_MS = 7 * 3600e3;
const DATA_RE = /<!-- seo-data:([A-Za-z0-9+/=]+) -->/;
// Mesin postingan otomatis mulai 25 Nov 2026 — hari sebelumnya tidak dihitung bolong.
const MESIN_MULAI = '2026-11-25';

// ── Tanggal (WIB) ────────────────────────────────────────────────────────────
export const tanggalWib = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
export function tambahHari(tgl, n) {
  const [y, m, d] = tgl.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12) + n * 86400e3).toISOString().slice(0, 10);
}
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export function labelTanggal(tgl) {
  const [y, m, d] = tgl.split('-').map(Number);
  return `${d} ${BULAN[m - 1]} ${y}`;
}

/**
 * Laporan Sabtu mencakup 7 hari sampai kemarin (Sabtu–Jumat). Data Search Console baru lengkap
 * ±3 hari kemudian, jadi rentangnya digeser: 7 hari yang berakhir 3 hari lalu.
 */
export function periode(now = new Date()) {
  const hariIni = tanggalWib(now.getTime());
  const akhir = tambahHari(hariIni, -1);
  const gscAkhir = tambahHari(hariIni, -3);
  return {
    mulai: tambahHari(akhir, -6), akhir,
    gsc: { mulai: tambahHari(gscAkhir, -6), akhir: gscAkhir },
    gscLalu: { mulai: tambahHari(gscAkhir, -13), akhir: tambahHari(gscAkhir, -7) },
  };
}

// ── HTTP ─────────────────────────────────────────────────────────────────────
async function ambil(url, opt = {}) {
  const res = await fetch(url, { ...opt, signal: AbortSignal.timeout(opt.timeout || 30_000) });
  return res;
}
async function ambilJson(url, opt = {}) {
  const res = await ambil(url, opt);
  const teks = await res.text();
  let data = null;
  try { data = teks ? JSON.parse(teks) : null; } catch { /* bukan JSON */ }
  return { ok: res.ok, status: res.status, data, teks };
}

// ── Pemeriksaan halaman ──────────────────────────────────────────────────────
const dekode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
function atribut(tag, nama) {
  const m = tag.match(new RegExp(`${nama}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? dekode(m[2] ?? m[3]) : null;
}
function metaTag(html, pola) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) if (pola.test(tag)) return atribut(tag, 'content');
  return null;
}

export function periksaHtml(html) {
  const head = html.split(/<\/head>/i)[0] || html;
  const title = dekode((head.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') || null;
  const desc = metaTag(head, /name\s*=\s*["']description["']/i);
  const robots = metaTag(head, /name\s*=\s*["']robots["']/i);
  let canonical = null;
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) if (/rel\s*=\s*["']canonical["']/i.test(tag)) { canonical = atribut(tag, 'href'); break; }
  // H1/img di dalam <script> (templat JS, mis. PDF brief di /estimasi) bukan bagian halaman. JSON-LD dikenali
  // dari atribut type di tag pembukanya saja — skrip halaman artikel MEMUAT teks "application/ld+json"
  // (membangun data terstruktur) dan dulu ikut dianggap JSON-LD, sehingga H1 di templatnya terhitung (4 H1).
  const tanpaSkrip = html.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, (m, attr) => (/type\s*=\s*["']?application\/ld\+json/i.test(attr) ? m : ''));
  const h1 = (tanpaSkrip.match(/<h1[\s>]/gi) || []).length;
  const jsonld = [...tanpaSkrip.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
    try {
      const j = JSON.parse(m[1]);
      const tipe = [].concat(j['@graph'] ? j['@graph'].map((g) => g['@type']) : j['@type']).flat().filter(Boolean);
      return { ok: true, tipe };
    } catch { return { ok: false, tipe: [] }; }
  });
  const imgTanpaAlt = (tanpaSkrip.match(/<img\b[^>]*>/gi) || []).filter((t) => !/\balt\s*=/i.test(t)).length;
  return { title, desc, robots, canonical, h1, jsonld, imgTanpaAlt };
}

export function masalahHalaman(url, r) {
  const m = [];
  if (r.status !== 200) { m.push(`status ${r.status}${r.lokasi ? ` → ${r.lokasi}` : ''}`); return m; }
  if (/noindex/i.test(`${r.xRobots || ''} ${r.html.robots || ''}`)) m.push('noindex');
  if (!r.html.canonical) m.push('tanpa canonical');
  else if (r.html.canonical.replace(/\/$/, '') !== url.replace(/\/$/, '')) m.push(`canonical ke ${r.html.canonical}`);
  const t = r.html.title || '';
  if (!t) m.push('tanpa title');
  else if (t.length > 65) m.push(`title ${t.length} karakter (terpotong di Google > ±60)`);
  else if (t.length < 20) m.push(`title pendek (${t.length})`);
  const d = r.html.desc || '';
  if (!d) m.push('tanpa meta description');
  else if (d.length > 170) m.push(`description ${d.length} karakter`);
  else if (d.length < 70) m.push(`description pendek (${d.length})`);
  if (r.html.h1 !== 1) m.push(`${r.html.h1} H1`);
  if (r.html.jsonld.some((j) => !j.ok)) m.push('JSON-LD tidak valid');
  return m;
}

export function urlDariSitemap(xml) {
  return [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => dekode(m[1]));
}

async function batasPararel(item, n, fn) {
  const hasil = new Array(item.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, item.length) }, async () => {
    while (i < item.length) { const k = i++; hasil[k] = await fn(item[k]); }
  }));
  return hasil;
}

// ── PageSpeed Insights ───────────────────────────────────────────────────────
// PSI untuk beranda kadang > 120 dtk (25 & 27 Nov 2026: "aborted due to timeout"). Dua percobaan @150 dtk;
// timeout, 429, dan 5xx dicoba ulang, galat lain langsung dikembalikan.
async function ambilPsi(alamat, headers, { timeout = 150_000, jeda = 5_000 } = {}) {
  let terakhir;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await ambilJson(alamat, { timeout, headers });
      if (r.status < 500 && r.status !== 429) return r;
      terakhir = r;
    } catch (e) { terakhir = e; }
    if (i === 0) await new Promise((ok) => setTimeout(ok, jeda));
  }
  if (terakhir instanceof Error) throw terakhir;
  return terakhir;
}

export async function pageSpeed(url, kunci, token, opsi = {}) {
  const q = new URLSearchParams({ url, strategy: 'mobile' });
  for (const c of ['PERFORMANCE', 'SEO', 'ACCESSIBILITY', 'BEST_PRACTICES']) q.append('category', c);
  if (kunci) q.set('key', kunci);
  const alamat = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`;
  // Tanpa kunci API: token service account → kuota project lacos-seo-laporan, bukan kuota anonim
  // bersama yang sering habis. Ditolak → coba tanpa token.
  let r = await ambilPsi(alamat, !kunci && token ? { Authorization: `Bearer ${token}` } : {}, opsi);
  if (!kunci && token && (r.status === 401 || r.status === 403)) r = await ambilPsi(alamat, {}, opsi);
  if (!r.ok) return { url, galat: r.data?.error?.message || `HTTP ${r.status}` };
  const lh = r.data?.lighthouseResult || {};
  const skor = (k) => (lh.categories?.[k]?.score == null ? null : Math.round(lh.categories[k].score * 100));
  const audit = (k) => lh.audits?.[k]?.displayValue || null;
  const lapangan = r.data?.loadingExperience?.metrics || {};
  const p75 = (k) => lapangan[k]?.percentile ?? null;
  const peluang = Object.values(lh.audits || {})
    .filter((a) => a.details?.type === 'opportunity' && (a.details.overallSavingsMs || 0) >= 300)
    .sort((a, b) => b.details.overallSavingsMs - a.details.overallSavingsMs).slice(0, 3)
    .map((a) => `${a.title} (±${(a.details.overallSavingsMs / 1000).toFixed(1)} dtk)`);
  return {
    url, performa: skor('performance'), seo: skor('seo'), aksesibilitas: skor('accessibility'), praktik: skor('best-practices'),
    lcp: audit('largest-contentful-paint'), cls: audit('cumulative-layout-shift'), tbt: audit('total-blocking-time'),
    lapangan: { lcp: p75('LARGEST_CONTENTFUL_PAINT_MS'), cls: p75('CUMULATIVE_LAYOUT_SHIFT_SCORE'), inp: p75('INTERACTION_TO_NEXT_PAINT'), kategori: r.data?.loadingExperience?.overall_category || null },
    peluang,
  };
}

// ── Google Search Console (service account, JWT RS256 tanpa dependensi) ─────
const b64url = (s) => Buffer.from(s).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
export function jwtServiceAccount(sa, scope, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: sa.client_email, scope, aud: sa.token_uri || 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
  const sign = createSign('RSA-SHA256');
  sign.update(`${head}.${body}`);
  return `${head}.${body}.${sign.sign(sa.private_key).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}`;
}

// Kredensial Google: GOOGLE_ACCESS_TOKEN dari Workload Identity Federation (GitHub Actions, tanpa kunci —
// lihat .github/workflows/seo-mingguan.yml) didahulukan; JSON kunci service account sebagai cadangan.
export function kredensialGoogle(env, jsonCadangan = null) {
  if (env.GOOGLE_ACCESS_TOKEN) return { token: env.GOOGLE_ACCESS_TOKEN, email: env.GOOGLE_SERVICE_ACCOUNT || 'service account' };
  const json = jsonCadangan || env.GSC_SERVICE_ACCOUNT;
  return json ? { json } : null;
}

async function tokenGoogle(kred, scope) {
  if (typeof kred === 'object' && kred.token) {
    return { sa: { client_email: kred.email }, auth: { Authorization: `Bearer ${kred.token}`, 'Content-Type': 'application/json' } };
  }
  const sa = JSON.parse(typeof kred === 'object' ? kred.json : kred);
  const tok = await ambilJson(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwtServiceAccount(sa, scope) }),
  });
  if (!tok.ok) throw new Error(`token Google ditolak (${tok.status}): ${tok.data?.error_description || tok.data?.error || ''}`);
  return { sa, auth: { Authorization: `Bearer ${tok.data.access_token}`, 'Content-Type': 'application/json' } };
}

async function gscKlien(saJson, situsPilihan) {
  const { sa, auth } = await tokenGoogle(saJson, 'https://www.googleapis.com/auth/webmasters.readonly');
  const kandidat = situsPilihan ? [situsPilihan] : ['sc-domain:lacosindonesia.com', `${SITUS}/`];
  let situs = null;
  for (const s of kandidat) {
    const r = await ambilJson(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(s)}`, { headers: auth });
    if (r.ok) { situs = s; break; }
  }
  if (!situs) throw new Error(`service account ${sa.client_email} belum ditambahkan sebagai pengguna di Search Console`);
  const kueri = async (body) => {
    const r = await ambilJson(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(situs)}/searchAnalytics/query`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`searchAnalytics ${r.status}: ${r.data?.error?.message || ''}`);
    return r.data?.rows || [];
  };
  const periksaUrl = async (url) => {
    const r = await ambilJson('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { method: 'POST', headers: auth, body: JSON.stringify({ inspectionUrl: url, siteUrl: situs, languageCode: 'id' }) });
    if (!r.ok) return { url, galat: r.data?.error?.message || `HTTP ${r.status}` };
    const x = r.data?.inspectionResult?.indexStatusResult || {};
    return { url, status: x.coverageState || x.verdict || '-', terindeks: x.verdict === 'PASS', crawl: x.lastCrawlTime || null };
  };
  const sitemaps = async () => {
    const r = await ambilJson(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(situs)}/sitemaps`, { headers: auth });
    return r.ok ? (r.data?.sitemap || []) : [];
  };
  return { situs, kueri, periksaUrl, sitemaps };
}

// Baris teratas: klik terbanyak, lalu tayangan terbanyak. Search Console mengurutkan per klik dan
// mengisi sisanya (klik 0) menurut abjad — "advertising agency" (13 tayangan) dulu kalah oleh
// kueri 1 tayangan. Karena itu diminta banyak baris lalu diurutkan sendiri.
export function teratas(rows, n) {
  return [...(rows || [])].sort((a, b) => (b.clicks - a.clicks) || (b.impressions - a.impressions)).slice(0, n);
}

export function ringkasBaris(rows) {
  const r = rows[0] || {};
  return { klik: r.clicks || 0, tayangan: r.impressions || 0, ctr: r.ctr || 0, posisi: r.position || null };
}

async function dataGsc(saJson, situsPilihan, p, artikelBaru) {
  const g = await gscKlien(saJson, situsPilihan);
  const rentang = (r) => ({ startDate: r.mulai, endDate: r.akhir });
  const [kini, lalu, kueri, halaman, semuaKueri, petaSitemap] = await Promise.all([
    g.kueri({ ...rentang(p.gsc) }),
    g.kueri({ ...rentang(p.gscLalu) }),
    g.kueri({ ...rentang(p.gsc), dimensions: ['query'], rowLimit: 250 }),
    g.kueri({ ...rentang(p.gsc), dimensions: ['page'], rowLimit: 250 }),
    g.kueri({ ...rentang(p.gsc), dimensions: ['query', 'page'], rowLimit: 1000 }),
    g.sitemaps(),
  ]);
  const hampir = semuaKueri
    .filter((r) => r.position >= 8 && r.position <= 20 && r.impressions >= 5)
    .sort((a, b) => b.impressions - a.impressions).slice(0, 10)
    .map((r) => ({ kueri: r.keys[0], halaman: r.keys[1], posisi: r.position, tayangan: r.impressions }));
  const target = KATA_KUNCI.filter((k) => k.prioritas === 'tinggi').slice(0, 25).map((k) => {
    const cocok = semuaKueri.filter((r) => r.keys[0].toLowerCase() === k.keyword.toLowerCase());
    if (!cocok.length) return { keyword: k.keyword, posisi: null, tayangan: 0, klik: 0 };
    const tay = cocok.reduce((s, r) => s + r.impressions, 0);
    return {
      keyword: k.keyword,
      posisi: cocok.reduce((s, r) => s + r.position * r.impressions, 0) / tay,
      tayangan: tay, klik: cocok.reduce((s, r) => s + r.clicks, 0),
      halaman: cocok.sort((a, b) => b.impressions - a.impressions)[0].keys[1],
    };
  });
  const indeks = await batasPararel(artikelBaru.slice(0, 10).map((a) => `${SITUS}/media/${a.slug}`), 2, g.periksaUrl);
  return {
    situs: g.situs, kini: ringkasBaris(kini), lalu: ringkasBaris(lalu),
    kueri: teratas(kueri, 15).map((r) => ({ kueri: r.keys[0], klik: r.clicks, tayangan: r.impressions, ctr: r.ctr, posisi: r.position })),
    halaman: teratas(halaman, 10).map((r) => ({ halaman: r.keys[0], klik: r.clicks, tayangan: r.impressions, posisi: r.position })),
    hampir, target, indeks,
    sitemap: petaSitemap.map((s) => ({ path: s.path, galat: Number(s.errors || 0), peringatan: Number(s.warnings || 0), terakhir: s.lastDownloaded || null })),
  };
}

// ── Google Analytics 4: konversi (datang ke lokasi / kontak) ─────────────────
// Event dari landing/assets/v2/site.js: get_directions (klik petunjuk arah Google Maps), contact
// (klik WhatsApp/telepon), generate_lead (form lead). Service account yang sama dengan Search Console,
// ditambahkan sebagai Viewer di properti GA4; GA4_PROPERTY_ID = ID properti angka (bukan G-XXXX).
export const EVENT_KONVERSI = { get_directions: 'Petunjuk arah ke workshop', contact: 'Klik WhatsApp / telepon', generate_lead: 'Form konsultasi' };

export function jumlahPerEvent(rows) {
  const out = Object.fromEntries(Object.keys(EVENT_KONVERSI).map((k) => [k, 0]));
  for (const r of rows || []) {
    const ev = r.dimensionValues?.[0]?.value;
    if (ev in out) out[ev] += Number(r.metricValues?.[0]?.value || 0);
  }
  return out;
}

async function dataGa(saJson, propertyId, p) {
  const { auth } = await tokenGoogle(saJson, 'https://www.googleapis.com/auth/analytics.readonly');
  const lapor = async (body) => {
    const r = await ambilJson(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`GA4 ${r.status}: ${r.data?.error?.message || ''}`);
    return r.data?.rows || [];
  };
  const filterEvent = { filter: { fieldName: 'eventName', inListFilter: { values: Object.keys(EVENT_KONVERSI) } } };
  const organik = { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { value: 'Organic Search' } } };
  const dan = (...f) => ({ andGroup: { expressions: f } });
  const rentang = (x) => [{ startDate: x.mulai, endDate: x.akhir }];
  const lalu = { mulai: tambahHari(p.mulai, -7), akhir: tambahHari(p.akhir, -7) };
  const [semuaKini, semuaLalu, orgKini, orgLalu, sesiOrg, halaman] = await Promise.all([
    lapor({ dateRanges: rentang(p), dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: filterEvent }),
    lapor({ dateRanges: rentang(lalu), dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: filterEvent }),
    lapor({ dateRanges: rentang(p), dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: dan(filterEvent, organik) }),
    lapor({ dateRanges: rentang(lalu), dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: dan(filterEvent, organik) }),
    lapor({ dateRanges: rentang(p), dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }], dimensionFilter: organik }),
    lapor({ dateRanges: rentang(p), dimensions: [{ name: 'landingPage' }], metrics: [{ name: 'eventCount' }], dimensionFilter: dan(filterEvent, organik), orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }], limit: 8 }),
  ]);
  return {
    semua: { kini: jumlahPerEvent(semuaKini), lalu: jumlahPerEvent(semuaLalu) },
    organik: { kini: jumlahPerEvent(orgKini), lalu: jumlahPerEvent(orgLalu) },
    sesiOrganik: Number(sesiOrg[0]?.metricValues?.[0]?.value || 0),
    halaman: halaman.map((r) => ({ halaman: r.dimensionValues[0].value, konversi: Number(r.metricValues[0].value || 0) })),
  };
}

// ── GitHub ───────────────────────────────────────────────────────────────────
function github(token, repo) {
  const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' };
  const panggil = async (method, path, body) => {
    const r = await ambilJson(`https://api.github.com/repos/${repo}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok && !(method === 'POST' && path === '/labels' && r.status === 422)) throw new Error(`GitHub ${method} ${path} → ${r.status}: ${r.data?.message || ''}`);
    return r.data;
  };
  return {
    laporanLama: () => panggil('GET', `/issues?labels=${LABEL}&state=all&per_page=20&sort=created&direction=desc`),
    pastikanLabel: () => panggil('POST', '/labels', { name: LABEL, color: '0e8a16', description: 'Laporan SEO mingguan otomatis' }),
    buat: (title, body) => panggil('POST', '/issues', { title, body, labels: [LABEL] }),
    tutup: (n) => panggil('PATCH', `/issues/${n}`, { state: 'closed', state_reason: 'completed' }),
  };
}

export function dataDariIssue(body) {
  const m = String(body || '').match(DATA_RE);
  if (!m) return null;
  try { return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')); } catch { return null; }
}

// ── Susun laporan ────────────────────────────────────────────────────────────
export const angka = (n) => (n == null ? '-' : Number(n).toLocaleString('id-ID'));
export const persen = (x) => (x == null ? '-' : `${(x * 100).toFixed(1).replace('.', ',')}%`);
export const pos = (x) => (x == null ? '-' : x.toFixed(1).replace('.', ','));
function selisih(kini, lalu, { kebalik = false, persenPoin = false } = {}) {
  if (kini == null || lalu == null) return '';
  const d = kini - lalu;
  if (Math.abs(d) < 1e-9) return ' (=)';
  const naik = kebalik ? d < 0 : d > 0;
  const nilai = persenPoin ? `${(Math.abs(d) * 100).toFixed(1).replace('.', ',')} poin` : Number(Math.abs(d).toFixed(1)).toLocaleString('id-ID');
  return ` (${naik ? '▲' : '▼'} ${nilai})`;
}
export const jalur = (url) => String(url || '').replace(SITUS, '') || '/';
const sel = (s) => String(s ?? '-').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function susunLaporan(d) {
  const b = [];
  const { p } = d;
  b.push(`Laporan SEO **lacosindonesia.com** untuk **${labelTanggal(p.mulai)} – ${labelTanggal(p.akhir)}**. Dibuat otomatis tiap Sabtu.`);
  b.push('');

  // Ringkasan
  const rk = [];
  const status = !d.hariDihitung ? ' (mesin postingan otomatis baru berjalan mulai 25 Nov 2026)'
    : d.hariBolong.length ? ` — tidak terbit: ${d.hariBolong.map(labelTanggal).join(', ')}`
      : d.hariDihitung < 7 ? ` — lengkap sejak mesin postingan berjalan (${d.hariDihitung} hari)` : ' — lengkap, satu per hari';
  rk.push(`- Artikel terbit minggu ini: **${d.artikel.length}**${status}.`);
  if (d.gsc && !d.gsc.galat) {
    const { kini, lalu } = d.gsc;
    rk.push(`- Google: **${angka(kini.klik)} klik**${selisih(kini.klik, lalu.klik)}, **${angka(kini.tayangan)} tayangan**${selisih(kini.tayangan, lalu.tayangan)}, CTR ${persen(kini.ctr)}, posisi rata-rata ${pos(kini.posisi)}${selisih(kini.posisi, lalu.posisi, { kebalik: true })}.`);
  }
  if (d.ga && !d.ga.galat) {
    const total = (x) => Object.values(x).reduce((s, n) => s + n, 0);
    rk.push(`- Konversi (datang ke lokasi / kontak): **${angka(total(d.ga.semua.kini))}**${selisih(total(d.ga.semua.kini), total(d.ga.semua.lalu))}, dari Google: **${angka(total(d.ga.organik.kini))}**${selisih(total(d.ga.organik.kini), total(d.ga.organik.lalu))} — petunjuk arah ${angka(d.ga.semua.kini.get_directions)}, WhatsApp/telepon ${angka(d.ga.semua.kini.contact)}, form ${angka(d.ga.semua.kini.generate_lead)}.`);
  }
  rk.push(`- Kesehatan teknis: ${d.teknis.bermasalah.length ? `**${d.teknis.bermasalah.length} dari ${d.teknis.total} URL bermasalah**` : `semua ${d.teknis.total} URL di sitemap sehat`}.`);
  const psiBeranda = d.psi.find((x) => x.url === `${SITUS}/`);
  if (psiBeranda && !psiBeranda.galat) rk.push(`- PageSpeed beranda (HP): performa **${psiBeranda.performa}**, SEO **${psiBeranda.seo}**.`);
  b.push('## Ringkasan', '', ...rk, '');

  // Artikel
  b.push('## Postingan minggu ini', '');
  if (d.artikel.length) {
    b.push('| Tanggal | Judul | Kategori |', '|---|---|---|');
    for (const a of d.artikel) b.push(`| ${labelTanggal(tanggalWib(Date.parse(a.published_at)))} | [${sel(a.judul)}](${SITUS}/media/${a.slug}) | ${sel(a.kategori)} |`);
  } else b.push('Tidak ada artikel yang terbit minggu ini.');
  b.push('');

  // Konversi
  b.push('## Konversi: datang ke workshop & kontak', '');
  if (!d.ga) {
    b.push('Google Analytics belum tersambung, jadi klik petunjuk arah, WhatsApp/telepon, dan form belum bisa dihitung. Cara menyambungkan: `docs/SEO_LAPORAN.md` (bagian Google Analytics).');
  } else if (d.ga.galat) {
    b.push(`Gagal membaca Google Analytics: ${d.ga.galat}`);
  } else {
    b.push(`Klik yang menunjukkan niat datang atau menghubungi, ${labelTanggal(p.mulai)} – ${labelTanggal(p.akhir)}. "Dari Google" = sesi yang datang dari pencarian Google organik (${angka(d.ga.sesiOrganik)} sesi minggu ini).`, '');
    b.push('| | Semua sumber | Minggu lalu | Dari Google | Minggu lalu |', '|---|---|---|---|---|');
    for (const [k, label] of Object.entries(EVENT_KONVERSI)) b.push(`| ${label} | ${angka(d.ga.semua.kini[k])} | ${angka(d.ga.semua.lalu[k])} | ${angka(d.ga.organik.kini[k])} | ${angka(d.ga.organik.lalu[k])} |`);
    b.push('');
    if (d.ga.halaman.length) {
      b.push('**Halaman pertama yang dibuka pengunjung dari Google sebelum mereka menghubungi / minta arah**', '', '| Halaman | Konversi |', '|---|---|');
      for (const r of d.ga.halaman) b.push(`| ${sel(r.halaman)} | ${angka(r.konversi)} |`);
      b.push('');
    }
  }
  b.push('');

  // GSC
  b.push('## Google Search Console', '');
  if (!d.gsc) {
    b.push('Belum tersambung, jadi klik, tayangan, posisi kata kunci, dan status indeks belum bisa dilaporkan. Cara menyambungkan (sekali, ±10 menit): `docs/SEO_LAPORAN.md`.');
  } else if (d.gsc.galat) {
    b.push(`Gagal membaca data: ${d.gsc.galat}`);
  } else {
    const g = d.gsc;
    b.push(`Rentang data: ${labelTanggal(p.gsc.mulai)} – ${labelTanggal(p.gsc.akhir)} (data Google terlambat ±3 hari), dibanding 7 hari sebelumnya. Properti: \`${g.situs}\`.`, '');
    b.push('| | Minggu ini | Minggu lalu |', '|---|---|---|');
    b.push(`| Klik | ${angka(g.kini.klik)} | ${angka(g.lalu.klik)} |`, `| Tayangan | ${angka(g.kini.tayangan)} | ${angka(g.lalu.tayangan)} |`);
    b.push(`| CTR | ${persen(g.kini.ctr)} | ${persen(g.lalu.ctr)} |`, `| Posisi rata-rata | ${pos(g.kini.posisi)} | ${pos(g.lalu.posisi)} |`, '');
    if (g.kueri.length) {
      b.push('**Kueri teratas**', '', '| Kueri | Klik | Tayangan | CTR | Posisi |', '|---|---|---|---|---|');
      for (const r of g.kueri) b.push(`| ${sel(r.kueri)} | ${angka(r.klik)} | ${angka(r.tayangan)} | ${persen(r.ctr)} | ${pos(r.posisi)} |`);
      b.push('');
    }
    if (g.halaman.length) {
      b.push('**Halaman teratas**', '', '| Halaman | Klik | Tayangan | Posisi |', '|---|---|---|---|');
      for (const r of g.halaman) b.push(`| ${sel(jalur(r.halaman))} | ${angka(r.klik)} | ${angka(r.tayangan)} | ${pos(r.posisi)} |`);
      b.push('');
    }
    const ada = g.target.filter((t) => t.tayangan > 0);
    b.push(`**Kata kunci target** (prioritas tinggi, ${ada.length} dari ${g.target.length} sudah muncul di Google)`, '');
    if (ada.length) {
      b.push('| Kata kunci | Posisi | Tayangan | Klik | Halaman |', '|---|---|---|---|---|');
      for (const t of ada.sort((x, y) => x.posisi - y.posisi)) b.push(`| ${sel(t.keyword)} | ${pos(t.posisi)} | ${angka(t.tayangan)} | ${angka(t.klik)} | ${sel(jalur(t.halaman))} |`);
    } else b.push('Belum ada kata kunci target yang mendapat tayangan minggu ini.');
    b.push('');
    if (g.indeks.length) {
      b.push('**Status indeks artikel baru**', '', '| Artikel | Status | Terakhir di-crawl |', '|---|---|---|');
      for (const x of g.indeks) b.push(`| ${sel(jalur(x.url))} | ${x.galat ? `gagal: ${sel(x.galat)}` : `${x.terindeks ? 'Terindeks' : sel(x.status)}`} | ${x.crawl ? labelTanggal(tanggalWib(Date.parse(x.crawl))) : '-'} |`);
      b.push('');
    }
  }
  b.push('');

  // Teknis
  b.push('## Kesehatan teknis', '', `${d.teknis.total} URL dari sitemap diambil sebagai Googlebot.`, '');
  if (d.teknis.bermasalah.length) {
    b.push('| URL | Masalah |', '|---|---|');
    for (const x of d.teknis.bermasalah.slice(0, 40)) b.push(`| ${sel(jalur(x.url))} | ${sel(x.masalah.join('; '))} |`);
    if (d.teknis.bermasalah.length > 40) b.push(`| … | ${d.teknis.bermasalah.length - 40} URL lain |`);
  } else b.push('Tidak ada masalah: semua 200, tanpa noindex, canonical ke dirinya sendiri, title/description wajar, satu H1, JSON-LD valid.');
  b.push('');
  const rusak = d.teknis.tautanRusak || [];
  if (rusak.length) {
    b.push(`**Tautan internal rusak** (${rusak.length})`, '', '| Tautan | Status | Ada di |', '|---|---|---|');
    for (const t of rusak.slice(0, 20)) b.push(`| ${sel(jalur(t.url))} | ${t.status} | ${sel(t.dari.map(jalur).join(', '))}${t.jumlahHalaman > 3 ? ` +${t.jumlahHalaman - 3}` : ''} |`);
    b.push('');
  } else if (d.teknis.tautanDiperiksa != null) b.push('Tidak ada tautan internal rusak.', '');

  // PSI
  b.push('## Kecepatan (PageSpeed Insights, HP)', '');
  b.push('| Halaman | Performa | SEO | Aksesibilitas | LCP | CLS | Data pengguna nyata |', '|---|---|---|---|---|---|---|');
  for (const x of d.psi) {
    if (x.galat) { b.push(`| ${sel(jalur(x.url))} | gagal: ${sel(x.galat)} | | | | | |`); continue; }
    const lalu = d.lalu?.psi?.find((y) => y.url === x.url);
    const lap = x.lapangan.lcp != null ? `LCP ${(x.lapangan.lcp / 1000).toFixed(1)} dtk, INP ${x.lapangan.inp ?? '-'} ms (${x.lapangan.kategori || '-'})` : 'belum cukup data';
    b.push(`| ${sel(jalur(x.url))} | ${x.performa}${selisih(x.performa, lalu?.performa)} | ${x.seo}${selisih(x.seo, lalu?.seo)} | ${x.aksesibilitas} | ${x.lcp || '-'} | ${x.cls || '-'} | ${lap} |`);
  }
  b.push('');

  // Rekomendasi
  const saran = rekomendasi(d);
  b.push('## Yang perlu dilakukan', '');
  b.push(...(saran.length ? saran.map((s, i) => `${i + 1}. ${s}`) : ['Tidak ada tindakan mendesak minggu ini.']));
  b.push('');
  if (d.owner) b.push(`cc @${d.owner}`);
  const data = { periode: p, psi: d.psi.filter((x) => !x.galat).map(({ url, performa, seo }) => ({ url, performa, seo })), gsc: d.gsc && !d.gsc.galat ? { kini: d.gsc.kini } : null };
  b.push(`<!-- seo-data:${Buffer.from(JSON.stringify(data)).toString('base64')} -->`);
  return b.join('\n');
}

export function rekomendasi(d) {
  const s = [];
  if (d.ga && !d.ga.galat) {
    const org = Object.values(d.ga.organik.kini).reduce((a, n) => a + n, 0);
    if (!org && d.ga.sesiOrganik >= 30) s.push(`${angka(d.ga.sesiOrganik)} sesi dari Google minggu ini, tetapi belum ada yang minta petunjuk arah atau menghubungi. Periksa halaman teratas di bagian Search Console: pastikan ajakan datang ke workshop/WhatsApp terlihat tanpa harus menggulir jauh.`);
  } else if (!d.ga) {
    s.push('Sambungkan Google Analytics (`docs/SEO_LAPORAN.md`) supaya laporan menghitung konversi: klik petunjuk arah ke workshop, WhatsApp/telepon, dan form.');
  }
  if (d.hariBolong.length) s.push(`Mesin postingan tidak menerbitkan artikel pada ${d.hariBolong.map(labelTanggal).join(', ')}. Penyebabnya tercatat di KV \`SESSIONS\` kunci \`autopost:YYYY-MM-DD\` (biasanya kunci AI atau foto).`);
  for (const x of d.teknis.bermasalah.slice(0, 5)) s.push(`Perbaiki ${jalur(x.url)}: ${x.masalah.join('; ')}.`);
  for (const t of (d.teknis.tautanRusak || []).slice(0, 3)) s.push(`Tautan ${jalur(t.url)} rusak (status ${t.status}) di ${t.dari.map(jalur).join(', ')} — perbaiki tautannya atau buat pengalihan.`);
  if (d.gsc && !d.gsc.galat) {
    const belum = d.gsc.indeks.filter((x) => !x.galat && !x.terindeks);
    if (belum.length) s.push(`${belum.length} artikel baru belum terindeks. Di Search Console → Pemeriksaan URL → Minta Pengindeksan: ${belum.slice(0, 5).map((x) => jalur(x.url)).join(', ')}.`);
    for (const h of d.gsc.hampir.slice(0, 3)) s.push(`"${h.kueri}" sudah di posisi ${pos(h.posisi)} (${angka(h.tayangan)} tayangan) lewat ${jalur(h.halaman)} — perkuat halaman itu (tambah bagian yang menjawab kueri ini, tautkan dari artikel lain) supaya naik ke halaman 1.`);
    if (d.gsc.kini.tayangan > 200 && d.gsc.kini.ctr < 0.02) s.push(`CTR ${persen(d.gsc.kini.ctr)} rendah untuk ${angka(d.gsc.kini.tayangan)} tayangan — perbaiki title & meta description halaman dengan tayangan terbanyak supaya lebih mengundang klik.`);
    for (const sm of d.gsc.sitemap.filter((x) => x.galat > 0)) s.push(`Sitemap ${sm.path} punya ${sm.galat} galat di Search Console.`);
  } else if (!d.gsc) {
    s.push('Sambungkan Google Search Console (`docs/SEO_LAPORAN.md`) supaya laporan memuat klik, posisi kata kunci, dan status indeks.');
  }
  for (const x of d.psi.filter((y) => !y.galat && y.performa != null && y.performa < 50)) s.push(`Performa HP ${jalur(x.url)} ${x.performa}/100. Peluang terbesar: ${x.peluang.join('; ') || '-'}.`);
  return s;
}

// ── Main ─────────────────────────────────────────────────────────────────────
export async function kumpulkan({ now = new Date(), env = process.env } = {}) {
  const p = periode(now);
  const semua = (await ambilJson(`${API}/public/articles`)).data || [];
  const artikel = semua
    .filter((a) => a.published_at && tanggalWib(Date.parse(a.published_at)) >= p.mulai && tanggalWib(Date.parse(a.published_at)) <= p.akhir)
    .sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at));
  const hariTerbit = new Set(artikel.map((a) => tanggalWib(Date.parse(a.published_at))));
  const hariDihitung = Array.from({ length: 7 }, (_, i) => tambahHari(p.mulai, i)).filter((t) => t >= MESIN_MULAI);
  const hariBolong = hariDihitung.filter((t) => !hariTerbit.has(t));

  // Crawl sama dengan agent penjaga harian (crawl.mjs): sitemap + tautan internal rusak.
  const c = await crawl({ situs: SITUS });

  const terbaru = semua[0] ? `${SITUS}/media/${semua[0].slug}` : null;
  // Paralel: tiap halaman bisa sampai 2× 150 dtk (pageSpeed mencoba ulang), jangan dijumlah berurutan.
  const psi = await Promise.all([`${SITUS}/`, `${SITUS}/layanan/neon-box`, terbaru].filter(Boolean)
    .map((u) => pageSpeed(u, env.PSI_API_KEY, env.GOOGLE_ACCESS_TOKEN).catch((e) => ({ url: u, galat: e.message }))));

  let gsc = null;
  const kred = kredensialGoogle(env);
  if (kred) {
    try { gsc = await dataGsc(kred, env.GSC_SITE_URL || null, p, artikel); }
    catch (e) { gsc = { galat: e.message }; }
  }
  let ga = null;
  const kredGa = kredensialGoogle(env, env.GA_SERVICE_ACCOUNT || null);
  if (env.GA4_PROPERTY_ID && kredGa) {
    try { ga = await dataGa(kredGa, env.GA4_PROPERTY_ID, p); }
    catch (e) { ga = { galat: e.message }; }
  }
  return { p, artikel, hariBolong, hariDihitung: hariDihitung.length, teknis: { total: c.total, bermasalah: c.bermasalah, tautanRusak: c.tautanRusak, tautanDiperiksa: c.tautanDiperiksa }, psi, gsc, ga };
}

async function main() {
  const env = process.env;
  const dry = env.DRY_RUN === '1' || !env.GITHUB_TOKEN;
  const d = await kumpulkan({ env });
  const judul = `Laporan SEO Mingguan — ${labelTanggal(d.p.mulai)} s/d ${labelTanggal(d.p.akhir)}`;
  let gh = null;
  if (!dry) {
    gh = github(env.GITHUB_TOKEN, env.GITHUB_REPOSITORY);
    const lama = (await gh.laporanLama()).filter((i) => !i.pull_request);
    if (lama.some((i) => i.title === judul)) { console.log(`Sudah ada: ${judul}`); return; }
    d.lalu = dataDariIssue(lama[0]?.body);
  }
  d.owner = env.GITHUB_REPOSITORY_OWNER || null;
  const body = susunLaporan(d);
  // Data yang sama untuk versi PDF (laporan-pdf.mjs, langkah berikutnya di workflow).
  const simpanJson = async (issue) => {
    if (!env.LAPORAN_JSON) return;
    const { writeFileSync } = await import('node:fs');
    writeFileSync(env.LAPORAN_JSON, JSON.stringify({ judul, dibuat: new Date().toISOString(), uji: dry, issue, d }));
  };
  if (dry) {
    console.log(`# ${judul}\n\n${body}`);
    if (env.GITHUB_STEP_SUMMARY) {
      const { appendFileSync } = await import('node:fs');
      appendFileSync(env.GITHUB_STEP_SUMMARY, `# [UJI] ${judul}\n\n${body}\n`);
    }
    await simpanJson(null);
    return;
  }
  await gh.pastikanLabel();
  const baru = await gh.buat(judul, body);
  await simpanJson({ number: baru.number, html_url: baru.html_url });
  for (const i of (await gh.laporanLama()).filter((x) => x.state === 'open' && x.number !== baru.number && !x.pull_request)) await gh.tutup(i.number);
  console.log(`Dibuat: ${baru.html_url}`);
  if (env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${judul}\n\n${baru.html_url}\n`);
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/laporan-mingguan.mjs')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
