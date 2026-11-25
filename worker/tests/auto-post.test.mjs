import test from 'node:test';
import assert from 'node:assert/strict';
import { runAutoPost, pilihFoto, bacaHasilAi, periksaIsi, slugUnik, tebakLayanan, MAKS_PERCOBAAN } from '../modules/auto-post.js';

// Mesin postingan otomatis (25 Nov 2026): satu artikel per hari mulai 09.00 WIB, foto sampul dari
// Portofolio/Media Library CMS, tidak dobel, berhenti sesudah MAKS_PERCOBAAN gagal. Data sintetis.

const R2 = 'https://media.contoh.test';
const PAGI = new Date('2026-11-25T01:30:00Z');   // 08.30 WIB
const JAM9 = new Date('2026-11-25T02:00:00Z');   // 09.00 WIB
const SIANG = new Date('2026-11-25T04:22:00Z');  // 11.22 WIB
const BESOK = new Date('2026-11-26T02:05:00Z');  // 09.05 WIB besok
const ENV = { GROQ_API_KEY: 'uji', R2_PUBLIC_URL: R2 };

const PARAGRAF = 'Anda yang sedang menyiapkan tampilan depan toko perlu tahu cara kerja tiap bahan sebelum memesan. '.repeat(6);
const KONTEN_OK = `Pemilik usaha di Madiun sering bertanya kenapa neon box cepat pudar.\n\n## Bahan Neon Box di Madiun\n\n${PARAGRAF}\n\n### Pilihan lampu\n\n${PARAGRAF}\n\n## Perawatan Neon Box\n\n${PARAGRAF}\n\nKonsultasikan ukuran neon box Anda lewat WhatsApp LACOS.`;
const jawabanAi = (judul = 'Cara Memilih Neon Box yang Awet untuk Toko Anda di Madiun', konten = KONTEN_OK) => `<<<JUDUL>>>
${judul}
<<<KATEGORI>>>
Tips & Trik
<<<RINGKASAN>>>
Panduan memilih bahan dan lampu neon box supaya tetap terang bertahun-tahun.
<<<META_TITLE>>>
Neon Box Awet untuk Toko di Madiun
<<<META_DESCRIPTION>>>
Kenali bahan, lampu, dan perawatan neon box supaya toko Anda tetap terlihat terang di malam hari.
<<<KEYWORD_UTAMA>>>
neon box madiun
<<<KONTEN>>>
${konten}
<<<END>>>`;

function harness({ artikel = [], portofolio = [], objek = [], ai = async () => jawabanAi(), insertGagal = false } = {}) {
  const db = { articles: artikel.map((a) => ({ ...a })), inserts: [] };
  const sbFetch = async (_env, path, opt = {}) => {
    if (opt.method === 'POST' && path === '/articles') {
      if (insertGagal) return { ok: false, data: { message: 'gagal' } };
      const row = { id: `art-${db.inserts.length + 1}`, ...JSON.parse(opt.body) };
      db.inserts.push(row);
      db.articles.unshift(row);
      return { ok: true, data: [row] };
    }
    if (path.startsWith('/articles?')) return { ok: true, data: db.articles.map(({ judul, slug, foto_cover }) => ({ judul, slug, foto_cover })) };
    if (path.startsWith('/portfolio?')) return { ok: true, data: portofolio };
    return { ok: false, data: { message: `tak dikenal: ${path}` } };
  };
  const simpanan = new Map();
  const kv = { get: async (k) => simpanan.get(k) ?? null, put: async (k, v) => { simpanan.set(k, v); } };
  const bucket = {
    list: async ({ prefix }) => ({ objects: objek.filter((o) => o.key.startsWith(prefix)), truncated: false }),
  };
  const panggilan = [];
  const panggilAi = async (env, prompt) => { panggilan.push(prompt); return ai(env, prompt); };
  const jalan = (now, extra = {}) => runAutoPost({ sbFetch, env: ENV, now, kv, bucket, panggilAi, acak: () => 0, ...extra });
  return { db, kv, simpanan, panggilan, jalan };
}

const OBJ = (key, size = 200_000, ocr = '') => ({ key, size, uploaded: new Date('2026-11-01'), customMetadata: ocr ? { ocr } : {} });

test('sebelum 09.00 WIB tidak melakukan apa pun', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-kafe-a1b2c3.jpg')] });
  const r = await h.jalan(PAGI);
  assert.equal(r.skipped, 'belum jamnya');
  assert.equal(h.panggilan.length, 0);
  assert.equal(h.db.inserts.length, 0);
});

test('09.00 WIB: satu artikel langsung terbit dengan foto sampul dari CMS, putaran berikutnya tidak dobel', async () => {
  const h = harness({
    artikel: [{ judul: 'Lama', slug: 'lama', foto_cover: `${R2}/articles/lama-aaaaaa.jpg` }],
    portofolio: [{ judul: 'Neon Box Klinik', deskripsi: 'Neon box 2 sisi', kategori: 'Neon Box', foto_url: `${R2}/portfolio/klinik-bbbbbb.jpg`, foto_urls: [`${R2}/portfolio/klinik-bbbbbb.jpg`] }],
    objek: [OBJ('articles/lama-aaaaaa.jpg'), OBJ('portfolio/klinik-bbbbbb.jpg'), OBJ('uploads/img-2031-cccccc.jpg')],
  });
  const r = await h.jalan(JAM9);
  assert.deepEqual(r.errors, []);
  assert.equal(h.db.inserts.length, 1);
  const a = h.db.inserts[0];
  assert.equal(a.published, true);
  assert.equal(a.scheduled_at, null);
  assert.ok(a.published_at);
  assert.equal(a.foto_cover, `${R2}/portfolio/klinik-bbbbbb.jpg`, 'foto portofolio yang belum jadi sampul diutamakan');
  assert.equal(a.kategori, 'Tips & Trik');
  assert.equal(a.slug, 'cara-memilih-neon-box-yang-awet-untuk-toko-anda-di-madiun');
  assert.match(h.panggilan[0], /Neon Box Klinik/);
  assert.match(h.panggilan[0], /- Lama/, 'judul lama dikirim supaya topik tidak berulang');

  const lagi = await h.jalan(new Date(JAM9.getTime() + 5 * 60e3));
  assert.equal(lagi.skipped, 'sudah terbit');
  assert.equal(h.db.inserts.length, 1);
  assert.equal(h.panggilan.length, 1);

  const besok = await h.jalan(BESOK);
  assert.deepEqual(besok.errors, []);
  assert.equal(h.db.inserts.length, 2, 'besoknya terbit lagi');
});

test('deploy siang hari: postingan hari itu langsung terbit di putaran cron pertama', async () => {
  const h = harness({ objek: [
    OBJ('uploads/neon-box-ikon-111111.png', 4_000),   // ikon kecil → diabaikan
    OBJ('uploads/neon-box-video-222222.mp4'),         // bukan foto → diabaikan
    OBJ('uploads/huruf-timbul-madiun-dddddd.jpg'),
  ] });
  const r = await h.jalan(SIANG);
  assert.equal(r.posted?.foto_cover, `${R2}/uploads/huruf-timbul-madiun-dddddd.jpg`);
  assert.match(h.panggilan[0], /huruf timbul/);
});

test('AI gagal: dicoba lagi tiap putaran, berhenti sesudah batas percobaan', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], ai: async () => null });
  for (let i = 0; i < MAKS_PERCOBAAN; i++) {
    const r = await h.jalan(new Date(JAM9.getTime() + i * 5 * 60e3));
    assert.equal(r.errors.length, 1);
  }
  const habis = await h.jalan(new Date(JAM9.getTime() + 60 * 60e3));
  assert.equal(habis.skipped, 'batas percobaan hari ini');
  assert.equal(h.panggilan.length, MAKS_PERCOBAAN);
  assert.equal(h.db.inserts.length, 0);
  const status = JSON.parse(h.simpanan.get('autopost:2026-11-25'));
  assert.equal(status.galat, 'Semua AI provider tidak tersedia');
});

test('hasil AI yang melanggar aturan tidak diterbitkan', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], ai: async () => jawabanAi(undefined, KONTEN_OK.replace('Anda yang', 'Kamu yang')) });
  const r = await h.jalan(JAM9);
  assert.match(r.errors[0], /selain "Anda"/);
  assert.equal(h.db.inserts.length, 0);
});

test('artikel tersimpan tapi status "selesai" tidak tercatat: putaran berikutnya tidak menulis lagi', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')] });
  let gagalSekali = true;
  const putAsli = h.kv.put;
  h.kv.put = async (k, v) => {
    if (gagalSekali && JSON.parse(v).selesai) { gagalSekali = false; throw new Error('KV down'); }
    return putAsli(k, v);
  };
  await h.jalan(JAM9);
  assert.equal(h.db.inserts.length, 1);
  const r = await h.jalan(new Date(JAM9.getTime() + 5 * 60e3));
  assert.equal(r.skipped, 'sudah terbit');
  assert.equal(h.db.inserts.length, 1);
  assert.equal(h.panggilan.length, 1);
});

test('tanpa foto sama sekali: gagal dengan pesan jelas, tanpa memanggil AI', async () => {
  const h = harness();
  const r = await h.jalan(JAM9);
  assert.match(r.errors[0], /Tidak ada foto/);
  assert.equal(h.panggilan.length, 0);
});

test('tanpa AI API key: tidak mencoba', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')] });
  const r = await h.jalan(JAM9, { env: { R2_PUBLIC_URL: R2 } });
  assert.equal(r.skipped, 'tidak ada AI API key');
});

test('pilihFoto: sampul terpakai disisihkan, layanan ditebak dari nama file', () => {
  const f = pilihFoto({
    portofolio: [],
    fotoR2: [
      { url: `${R2}/uploads/papan-nama-rsud-eeeeee.jpg`, key: 'uploads/papan-nama-rsud-eeeeee.jpg', ocr: '' },
      { url: `${R2}/uploads/img-2031-ffffff.jpg`, key: 'uploads/img-2031-ffffff.jpg', ocr: '' },
    ],
    sampulTerpakai: new Set([`${R2}/uploads/img-2031-ffffff.jpg`]),
    acak: () => 0.99,
  });
  assert.equal(f.url, `${R2}/uploads/papan-nama-rsud-eeeeee.jpg`);
  assert.equal(f.layanan, 'papan nama');
  assert.equal(f.namaFile, 'papan nama rsud');
  // Semua sudah terpakai → tetap ada foto (dipakai ulang), bukan berhenti.
  const ulang = pilihFoto({ portofolio: [], fotoR2: [{ url: `${R2}/uploads/a-111111.jpg`, key: 'uploads/a-111111.jpg' }], sampulTerpakai: new Set([`${R2}/uploads/a-111111.jpg`]) });
  assert.ok(ulang);
});

test('bacaHasilAi + periksaIsi + slugUnik + tebakLayanan', () => {
  const isi = bacaHasilAi(jawabanAi('"Neon Box Awet di Madiun: Panduan untuk Anda"', `# Judul Dobel\n\n${KONTEN_OK}`));
  assert.equal(isi.judul, 'Neon Box Awet di Madiun: Panduan untuk Anda');
  assert.ok(!isi.konten.startsWith('# '), 'heading # judul dibuang');
  assert.equal(periksaIsi(isi), null);
  assert.equal(periksaIsi({ ...isi, konten: 'pendek' }), 'konten terlalu pendek');
  assert.equal(bacaHasilAi(jawabanAi().replace('Tips & Trik', 'News')).kategori, 'Tips & Trik', 'kategori di luar daftar → bawaan');
  assert.equal(slugUnik('Neon Box!', new Set(['neon-box', 'neon-box-2'])), 'neon-box-3');
  assert.equal(tebakLayanan('neon box 2 sisi'), 'neon box');
  assert.equal(tebakLayanan('neon flex kafe'), 'neon flex / neon sign');
  assert.equal(tebakLayanan('img 2031'), null);
});
