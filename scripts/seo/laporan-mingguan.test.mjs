import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import {
  periode, periksaHtml, masalahHalaman, urlDariSitemap, susunLaporan, dataDariIssue, rekomendasi,
  jwtServiceAccount, labelTanggal, SITUS, jumlahPerEvent, kredensialGoogle,
} from './laporan-mingguan.mjs';

// Laporan SEO mingguan (25 Nov 2026). Data sintetis; tidak ada request jaringan.

test('periode: Sabtu melaporkan Sabtu–Jumat; data GSC digeser 3 hari', () => {
  const p = periode(new Date('2026-11-28T01:17:00Z')); // Sabtu 08.17 WIB
  assert.equal(p.mulai, '2026-11-21');
  assert.equal(p.akhir, '2026-11-27');
  assert.deepEqual(p.gsc, { mulai: '2026-11-19', akhir: '2026-11-25' });
  assert.deepEqual(p.gscLalu, { mulai: '2026-11-12', akhir: '2026-11-18' });
  assert.equal(labelTanggal('2026-11-21'), '21 Nov 2026');
});

const HTML_BAIK = `<!doctype html><html><head><title>Jasa Neon Box Madiun - LACOS Indonesia</title>
<meta name="description" content="Neon box untuk toko, kafe, dan kantor di Madiun: bahan, lampu, ukuran, dan proses pemasangan yang jelas sejak awal.">
<link rel="canonical" href="https://lacosindonesia.com/layanan/neon-box">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"LACOS"}</script>
</head><body><h1>Neon Box</h1><img src="a.jpg" alt="neon"><img src="b.jpg"></body></html>`;

test('periksaHtml membaca title, description, canonical, H1, JSON-LD, img tanpa alt', () => {
  const h = periksaHtml(HTML_BAIK);
  assert.equal(h.title, 'Jasa Neon Box Madiun - LACOS Indonesia');
  assert.equal(h.canonical, 'https://lacosindonesia.com/layanan/neon-box');
  assert.equal(h.h1, 1);
  assert.deepEqual(h.jsonld, [{ ok: true, tipe: ['LocalBusiness'] }]);
  assert.equal(h.imgTanpaAlt, 1);
  const url = `${SITUS}/layanan/neon-box`;
  assert.deepEqual(masalahHalaman(url, { status: 200, xRobots: 'index, follow', html: h }), []);
});

test('masalahHalaman menangkap noindex, canonical silang, title/desc, H1 ganda, JSON-LD rusak, redirect', () => {
  const html = periksaHtml(`<head><title>${'x'.repeat(80)}</title><meta name="robots" content="noindex"><link rel="canonical" href="https://lacosindonesia.com/"><script type="application/ld+json">{rusak</script></head><h1>a</h1><h1>b</h1>`);
  const m = masalahHalaman(`${SITUS}/media`, { status: 200, xRobots: null, html });
  assert.ok(m.includes('noindex'));
  assert.ok(m.some((x) => x.startsWith('canonical ke')));
  assert.ok(m.some((x) => x.startsWith('title 80')));
  assert.ok(m.includes('tanpa meta description'));
  assert.ok(m.includes('2 H1'));
  assert.ok(m.includes('JSON-LD tidak valid'));
  assert.deepEqual(masalahHalaman(`${SITUS}/x`, { status: 301, lokasi: `${SITUS}/`, html: periksaHtml('') }), [`status 301 → ${SITUS}/`]);
});

test('urlDariSitemap', () => {
  assert.deepEqual(urlDariSitemap('<urlset><url><loc>https://lacosindonesia.com/</loc></url><url><loc> https://lacosindonesia.com/media/a&amp;b </loc></url></urlset>'),
    ['https://lacosindonesia.com/', 'https://lacosindonesia.com/media/a&b']);
});

function dataContoh(extra = {}) {
  return {
    p: periode(new Date('2026-11-28T01:17:00Z')),
    artikel: [{ judul: 'Harga Neon Box per Meter | Panduan', slug: 'harga-neon-box-per-meter', kategori: 'Tips & Trik', published_at: '2026-11-25T02:03:00Z' }],
    hariBolong: ['2026-11-26'], hariDihitung: 3,
    teknis: { total: 2, bermasalah: [{ url: `${SITUS}/estimasi`, masalah: ['2 H1'] }] },
    psi: [{ url: `${SITUS}/`, performa: 42, seo: 100, aksesibilitas: 90, lcp: '4,1 dtk', cls: '0', lapangan: { lcp: null }, peluang: ['Kecilkan gambar (±2.0 dtk)'] }],
    gsc: null, owner: 'pemilik-repo',
    ...extra,
  };
}

test('susunLaporan: artikel, hari bolong, teknis, PSI, petunjuk GSC, data tersisip untuk minggu depan', () => {
  const body = susunLaporan(dataContoh());
  assert.match(body, /21 Nov 2026 – 27 Nov 2026/);
  assert.match(body, /tidak terbit: 26 Nov 2026/);
  assert.match(body, /\[Harga Neon Box per Meter \\\| Panduan\]\(https:\/\/lacosindonesia\.com\/media\/harga-neon-box-per-meter\)/, 'pipa di judul di-escape');
  assert.match(body, /\| \/estimasi \| 2 H1 \|/);
  assert.match(body, /docs\/SEO_LAPORAN\.md/);
  assert.match(body, /cc @pemilik-repo/);
  const data = dataDariIssue(body);
  assert.deepEqual(data.psi, [{ url: `${SITUS}/`, performa: 42, seo: 100 }]);

  const minggu2 = susunLaporan(dataContoh({ psi: [{ ...dataContoh().psi[0], performa: 55 }], lalu: data }));
  assert.match(minggu2, /\| \/ \| 55 \(▲ 13\) \|/, 'dibanding minggu lalu');
});

test('rekomendasi: hari bolong, halaman bermasalah, performa rendah, GSC: belum terindeks & hampir halaman 1', () => {
  const tanpaGsc = rekomendasi(dataContoh());
  assert.ok(tanpaGsc.some((s) => s.includes('26 Nov 2026') && s.includes('autopost:')));
  assert.ok(tanpaGsc.some((s) => s.startsWith('Perbaiki /estimasi')));
  assert.ok(tanpaGsc.some((s) => s.includes('Performa HP / 42/100')));
  const gsc = {
    kini: { klik: 3, tayangan: 500, ctr: 0.006, posisi: 18.2 }, lalu: { klik: 1, tayangan: 300, ctr: 0.003, posisi: 22 },
    kueri: [], halaman: [], target: [], sitemap: [],
    hampir: [{ kueri: 'neon box madiun', halaman: `${SITUS}/layanan/neon-box`, posisi: 11.4, tayangan: 80 }],
    indeks: [{ url: `${SITUS}/media/harga-neon-box-per-meter`, terindeks: false, status: 'Crawled - currently not indexed' }],
  };
  const s = rekomendasi(dataContoh({ gsc }));
  assert.ok(s.some((x) => x.includes('belum terindeks') && x.includes('/media/harga-neon-box-per-meter')));
  assert.ok(s.some((x) => x.includes('"neon box madiun"') && x.includes('11,4')));
  assert.ok(s.some((x) => x.startsWith('CTR 0,6%')));
  const body = susunLaporan(dataContoh({ gsc }));
  assert.match(body, /\*\*3 klik\*\* \(▲ 2\)/);
  assert.match(body, /posisi rata-rata 18,2 \(▲ 3,8\)/, 'posisi turun angka = membaik');
});

test('konversi GA4: jumlah per event, ringkasan, tabel, rekomendasi', () => {
  assert.deepEqual(jumlahPerEvent([
    { dimensionValues: [{ value: 'contact' }], metricValues: [{ value: '5' }] },
    { dimensionValues: [{ value: 'get_directions' }], metricValues: [{ value: '3' }] },
    { dimensionValues: [{ value: 'page_view' }], metricValues: [{ value: '900' }] },
  ]), { get_directions: 3, contact: 5, generate_lead: 0 });
  const ga = {
    semua: { kini: { get_directions: 3, contact: 5, generate_lead: 1 }, lalu: { get_directions: 1, contact: 4, generate_lead: 0 } },
    organik: { kini: { get_directions: 2, contact: 1, generate_lead: 0 }, lalu: { get_directions: 0, contact: 1, generate_lead: 0 } },
    sesiOrganik: 140,
    halaman: [{ halaman: '/media/harga-neon-box-per-meter', konversi: 2 }],
  };
  const body = susunLaporan(dataContoh({ ga }));
  assert.match(body, /Konversi \(datang ke lokasi \/ kontak\): \*\*9\*\* \(▲ 4\), dari Google: \*\*3\*\* \(▲ 2\)/);
  assert.match(body, /\| Petunjuk arah ke workshop \| 3 \| 1 \| 2 \| 0 \|/);
  assert.match(body, /\| \/media\/harga-neon-box-per-meter \| 2 \|/);
  assert.match(susunLaporan(dataContoh()), /Google Analytics belum tersambung/);
  const nol = rekomendasi(dataContoh({ ga: { ...ga, organik: { kini: { get_directions: 0, contact: 0, generate_lead: 0 }, lalu: ga.organik.lalu } } }));
  assert.ok(nol.some((x) => x.includes('140 sesi dari Google') && x.includes('belum ada yang minta petunjuk arah')));
});

test('kredensialGoogle: token WIF didahulukan, JSON kunci cadangan, tanpa keduanya null', () => {
  assert.deepEqual(kredensialGoogle({ GOOGLE_ACCESS_TOKEN: 'ya29.x', GOOGLE_SERVICE_ACCOUNT: 'sa@p.iam.gserviceaccount.com', GSC_SERVICE_ACCOUNT: '{}' }), { token: 'ya29.x', email: 'sa@p.iam.gserviceaccount.com' });
  assert.deepEqual(kredensialGoogle({ GSC_SERVICE_ACCOUNT: '{"a":1}' }), { json: '{"a":1}' });
  assert.deepEqual(kredensialGoogle({}, '{"ga":1}'), { json: '{"ga":1}' });
  assert.equal(kredensialGoogle({}), null);
});

test('jwtServiceAccount: RS256 yang bisa diverifikasi dengan kunci publik', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'laporan@contoh.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  const jwt = jwtServiceAccount(sa, 'https://www.googleapis.com/auth/webmasters.readonly', Date.parse('2026-11-28T01:17:00Z'));
  const [h, b, sig] = jwt.split('.');
  const dec = (s) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
  assert.deepEqual(dec(h), { alg: 'RS256', typ: 'JWT' });
  assert.equal(dec(b).iss, sa.client_email);
  assert.equal(dec(b).aud, 'https://oauth2.googleapis.com/token');
  assert.equal(dec(b).exp - dec(b).iat, 3600);
  const v = createVerify('RSA-SHA256');
  v.update(`${h}.${b}`);
  assert.ok(v.verify(publicKey, Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64')));
});

test('teratas: klik terbanyak lalu tayangan terbanyak (bukan abjad untuk klik 0)', async () => {
  const { teratas } = await import('./laporan-mingguan.mjs');
  const baris = [
    { keys: ['advertising'], clicks: 0, impressions: 5 },
    { keys: ['agency'], clicks: 0, impressions: 1 },
    { keys: ['akrilik madiun'], clicks: 1, impressions: 8 },
    { keys: ['advertising agency'], clicks: 0, impressions: 13 },
  ];
  assert.deepEqual(teratas(baris, 3).map((r) => r.keys[0]), ['akrilik madiun', 'advertising agency', 'advertising']);
  assert.deepEqual(teratas(null, 5), []);
});

test('pageSpeed: timeout pertama dicoba ulang, 4xx tidak', async () => {
  const { pageSpeed } = await import('./laporan-mingguan.mjs');
  const asli = globalThis.fetch;
  try {
    let n = 0;
    globalThis.fetch = async () => {
      n++;
      if (n === 1) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      return new Response(JSON.stringify({ lighthouseResult: { categories: { performance: { score: 0.71 }, seo: { score: 1 } }, audits: {} } }), { status: 200 });
    };
    const r = await pageSpeed('https://lacosindonesia.com/', 'kunci', null, { jeda: 0 });
    assert.equal(n, 2);
    assert.equal(r.performa, 71);
    n = 0;
    globalThis.fetch = async () => { n++; return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 }); };
    const g = await pageSpeed('https://lacosindonesia.com/', 'kunci', null, { jeda: 0 });
    assert.equal(n, 1);
    assert.equal(g.galat, 'API key not valid');
  } finally { globalThis.fetch = asli; }
});
