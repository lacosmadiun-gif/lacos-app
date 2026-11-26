import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runAutoPost, pilihFoto, bacaHasilAi, periksaIsi, slugUnik, tebakLayanan, tebakLayananSlug, pilihKataKunci,
  sudahDipakai, diMusim, pastikanTautan, potongKata, buatPrompt, buatPenulis, MAKS_PERCOBAAN, AI_MODEL,
} from '../modules/auto-post.js';
import { KATA_KUNCI } from '../modules/seo-keywords.js';

// Mesin postingan otomatis (25 Nov 2026): satu artikel SEO per hari mulai 09.00 WIB, kata kunci
// target dari rencana riset, foto sampul dari Portofolio/Media Library CMS yang cocok dengan
// layanannya, tidak dobel, berhenti sesudah MAKS_PERCOBAAN gagal. Data sintetis, tanpa jaringan.

const R2 = 'https://media.contoh.test';
const PAGI = new Date('2026-11-25T01:30:00Z');   // 08.30 WIB
const JAM9 = new Date('2026-11-25T02:00:00Z');   // 09.00 WIB
const SIANG = new Date('2026-11-25T04:22:00Z');  // 11.22 WIB
const BESOK = new Date('2026-11-26T02:05:00Z');  // 09.05 WIB besok
const ENV = { ANTHROPIC_API_KEY: 'uji', R2_PUBLIC_URL: R2 };

const RENCANA = [
  { keyword: 'harga neon box per meter', layanan: 'neon-box', intent: 'komersial-info', prioritas: 'tinggi', judul: 'Harga Neon Box per Meter: Cara Menghitungnya' },
  { keyword: 'ukuran huruf timbul untuk toko', layanan: 'huruf-timbul', intent: 'informasional', prioritas: 'tinggi', judul: 'Ukuran Huruf Timbul untuk Toko' },
  { keyword: 'plakat akrilik wisuda', layanan: 'plakat-vandel', intent: 'musiman', prioritas: 'sedang', musim: 'wisuda', judul: 'Plakat Akrilik Wisuda' },
  { keyword: 'stiker kaca toko', layanan: 'stiker-cutting', intent: 'informasional', prioritas: 'rendah', judul: 'Stiker Kaca Toko' },
];

const PARAGRAF = 'Anda yang sedang menyiapkan tampilan depan toko perlu tahu cara kerja tiap bahan sebelum memesan agar hasilnya awet. '.repeat(5);
const KONTEN_OK = `Harga neon box per meter ditentukan bahan rangka, jenis lampu, dan cara pemasangan.\n\n## Harga Neon Box per Meter dan Faktornya\n\n${PARAGRAF}\n\n## Bahan Rangka\n\n${PARAGRAF}\n\n### Pilihan lampu\n\n${PARAGRAF}\n\n## Cara Menghitung Ukuran\n\n${PARAGRAF}\n\nLihat [jasa neon box di Madiun](/layanan/neon-box) atau hitung di [kalkulator estimasi harga](/estimasi).`;
const artikelAi = (o = {}) => ({
  judul: 'Harga Neon Box per Meter: Cara Menghitung yang Benar',
  kategori: 'Tips & Trik',
  ringkasan: 'Faktor yang menentukan harga neon box per meter dan cara menghitungnya sebelum memesan.',
  meta_title: 'Harga Neon Box per Meter dan Cara Menghitungnya',
  meta_description: 'Pahami faktor harga neon box per meter — bahan, lampu, ukuran, pemasangan — dan cara menghitung perkiraan biaya sebelum memesan di Madiun.',
  konten: KONTEN_OK,
  ...o,
});

const PENGGUNA = [
  { id: 'u-admin', roles: { permissions: ['all'] } },
  { id: 'u-marketing', roles: { permissions: ['marketing'] } },
  { id: 'u-cs', roles: { permissions: ['keuangan', 'penjualan'] } },
];

function harness({ artikel = [], portofolio = [], objek = [], tulis = async () => ({ raw: artikelAi(), penulis: 'claude' }), insertGagal = false, kataKunci = RENCANA } = {}) {
  const db = { articles: artikel.map((a) => ({ ...a })), inserts: [], notif: [] };
  const sbFetch = async (_env, path, opt = {}) => {
    if (opt.method === 'POST' && path === '/notifications') { db.notif.push(...JSON.parse(opt.body)); return { ok: true, data: '' }; }
    if (path.startsWith('/notifications?')) return { ok: true, data: db.notif.filter((n) => path.includes(`ref_id=eq.${n.ref_id}`)) };
    if (path.startsWith('/app_users?')) return { ok: true, data: PENGGUNA };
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
  const bucket = { list: async ({ prefix }) => ({ objects: objek.filter((o) => o.key.startsWith(prefix)), truncated: false }) };
  const panggilan = [];
  const tulisDicatat = async (env, arg) => { panggilan.push(arg); return tulis(env, arg); };
  const jalan = (now, extra = {}) => runAutoPost({ sbFetch, env: ENV, now, kv, bucket, tulis: tulisDicatat, kataKunci, acak: () => 0, ...extra });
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

test('09.00 WIB: artikel ber-kata-kunci target terbit dengan foto CMS yang cocok, slug = kata kunci, tidak dobel', async () => {
  const h = harness({
    artikel: [{ judul: 'Lama', slug: 'lama', foto_cover: `${R2}/articles/lama-aaaaaa.jpg` }],
    portofolio: [
      { judul: 'Huruf Timbul Klinik', deskripsi: 'Huruf timbul stainless', kategori: 'Huruf Timbul', foto_url: `${R2}/portfolio/klinik-bbbbbb.jpg`, foto_urls: [`${R2}/portfolio/klinik-bbbbbb.jpg`] },
      { judul: 'Neon Box Kafe', deskripsi: 'Neon box 2 sisi', kategori: 'Neon Box', foto_url: `${R2}/portfolio/kafe-cccccc.jpg`, foto_urls: [] },
    ],
    objek: [OBJ('articles/lama-aaaaaa.jpg'), OBJ('portfolio/klinik-bbbbbb.jpg'), OBJ('portfolio/kafe-cccccc.jpg')],
  });
  const r = await h.jalan(JAM9);
  assert.deepEqual(r.errors, []);
  assert.equal(h.db.inserts.length, 1);
  const a = h.db.inserts[0];
  assert.equal(a.published, true);
  assert.equal(a.scheduled_at, null);
  assert.equal(a.slug, 'harga-neon-box-per-meter');
  assert.equal(a.foto_cover, `${R2}/portfolio/kafe-cccccc.jpg`, 'foto neon box dipilih untuk kata kunci neon box');
  assert.equal(r.posted.keyword, 'harga neon box per meter');
  assert.equal(r.posted.penulis, 'claude');
  assert.equal(h.panggilan[0].target.keyword, 'harga neon box per meter');
  assert.deepEqual(h.panggilan[0].judulLama, ['Lama']);

  const lagi = await h.jalan(new Date(JAM9.getTime() + 5 * 60e3));
  assert.equal(lagi.skipped, 'sudah terbit');
  assert.equal(h.db.inserts.length, 1);

  const besok = await h.jalan(BESOK, { tulis: async () => ({ raw: artikelAi({ judul: 'Ukuran Huruf Timbul untuk Toko yang Pas Dilihat dari Jalan' }), penulis: 'claude' }) });
  assert.deepEqual(besok.errors, []);
  assert.equal(h.db.inserts[1].slug, 'ukuran-huruf-timbul-untuk-toko', 'besok kata kunci berikutnya');
  assert.equal(h.db.inserts[1].foto_cover, `${R2}/portfolio/klinik-bbbbbb.jpg`);
});

test('deploy siang hari: postingan hari itu langsung terbit; ikon kecil & video diabaikan', async () => {
  const h = harness({ objek: [
    OBJ('uploads/neon-box-ikon-111111.png', 4_000),
    OBJ('uploads/neon-box-video-222222.mp4'),
    OBJ('uploads/huruf-timbul-madiun-dddddd.jpg'),
  ] });
  const r = await h.jalan(SIANG);
  assert.equal(r.posted?.foto_cover, `${R2}/uploads/huruf-timbul-madiun-dddddd.jpg`);
});

test('ronde kedua 11.40 WIB: pagi gagal 6x → siang dicoba lagi (maks 3x) dan bisa terbit', async () => {
  let gagal = true;
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], tulis: async () => (gagal ? { raw: null, galat: ['Too many subrequests by single Worker invocation'] } : { raw: artikelAi(), penulis: 'claude' }) });
  for (let i = 0; i < MAKS_PERCOBAAN; i++) await h.jalan(new Date(JAM9.getTime() + i * 5 * 60e3));
  assert.equal((await h.jalan(new Date('2026-11-25T04:35:00Z'))).skipped, 'batas percobaan hari ini', '11.35 WIB masih ditahan');
  const siang = new Date('2026-11-25T04:40:00Z'); // 11.40 WIB
  assert.equal((await h.jalan(siang)).errors.length, 1, 'percobaan ke-7');
  gagal = false;
  const r = await h.jalan(new Date(siang.getTime() + 5 * 60e3));
  assert.ok(r.posted, 'percobaan ke-8 terbit');
  assert.equal(h.db.inserts.length, 1);
  assert.equal((await h.jalan(new Date(siang.getTime() + 10 * 60e3))).skipped, 'sudah terbit');
});

test('ronde kedua juga gagal: berhenti di 9 percobaan', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], tulis: async () => ({ raw: null, galat: ['claude: 529'] }) });
  for (let i = 0; i < MAKS_PERCOBAAN; i++) await h.jalan(new Date(JAM9.getTime() + i * 5 * 60e3));
  for (let i = 0; i < 5; i++) await h.jalan(new Date(Date.parse('2026-11-25T04:40:00Z') + i * 5 * 60e3));
  assert.equal(h.panggilan.length, MAKS_PERCOBAAN + 3);
  assert.equal(JSON.parse(h.simpanan.get('autopost:2026-11-25')).percobaan, MAKS_PERCOBAAN + 3);
});

test('AI gagal: dicoba lagi tiap putaran, berhenti sesudah batas percobaan, galat tercatat', async () => {
  const h = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], tulis: async () => ({ raw: null, galat: ['claude: 529', 'groq: tanpa kunci'] }) });
  for (let i = 0; i < MAKS_PERCOBAAN; i++) {
    const r = await h.jalan(new Date(JAM9.getTime() + i * 5 * 60e3));
    assert.equal(r.errors.length, 1);
  }
  const habis = await h.jalan(new Date(JAM9.getTime() + 60 * 60e3));
  assert.equal(habis.skipped, 'batas percobaan hari ini');
  assert.equal(h.panggilan.length, MAKS_PERCOBAAN);
  assert.equal(h.db.inserts.length, 0);
  assert.match(JSON.parse(h.simpanan.get('autopost:2026-11-25')).galat, /claude: 529 \| groq: tanpa kunci/);
  // Lonceng hanya sesudah percobaan terakhir, sekali, ke Admin + marketing (bukan CS).
  assert.deepEqual(h.db.notif.map((n) => n.user_id), ['u-admin', 'u-marketing']);
  assert.equal(h.db.notif[0].type, 'auto_post');
  assert.equal(h.db.notif[0].ref_id, '2026-11-25');
  assert.match(h.db.notif[0].body, /claude: 529/);
});

test('hasil AI yang melanggar aturan tidak diterbitkan', async () => {
  const kamu = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], tulis: async () => ({ raw: artikelAi({ konten: KONTEN_OK.replace('Anda yang', 'Kamu yang') }), penulis: 'claude' }) });
  assert.match((await kamu.jalan(JAM9)).errors[0], /selain "Anda"/);
  const lepas = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')], tulis: async () => ({ raw: artikelAi({ judul: 'Tips Merawat Papan Nama Toko Anda agar Tetap Terang' }), penulis: 'claude' }) });
  assert.match((await lepas.jalan(JAM9)).errors[0], /tidak memuat kata kunci/);
  assert.equal(kamu.db.inserts.length + lepas.db.inserts.length, 0);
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

test('tanpa foto: gagal dengan pesan jelas tanpa memanggil AI; tanpa kunci AI: tidak mencoba', async () => {
  const h = harness();
  assert.match((await h.jalan(JAM9)).errors[0], /Tidak ada foto/);
  assert.equal(h.panggilan.length, 0);
  const k = harness({ objek: [OBJ('uploads/neon-box-a1b2c3.jpg')] });
  assert.equal((await k.jalan(JAM9, { env: { R2_PUBLIC_URL: R2 } })).skipped, 'tidak ada AI API key');
  await k.jalan(new Date(JAM9.getTime() + 5 * 60e3), { env: { R2_PUBLIC_URL: R2 } });
  assert.equal(k.db.notif.length, 2, 'tanpa kunci AI → lonceng sekali per hari');
  assert.match(k.db.notif[0].body, /ANTHROPIC_API_KEY/);
  assert.equal((await k.jalan(JAM9, { env: { R2_PUBLIC_URL: R2, GROQ_API_KEY: 'g' } })).errors.length, 0, 'Groq saja cukup');
});

test('pilihKataKunci: prioritas, sudah dipakai, musim, giliran layanan, rencana habis', () => {
  const t = '2026-11-25';
  assert.equal(pilihKataKunci({ kataKunci: RENCANA, artikel: [], tanggal: t }).keyword, 'harga neon box per meter');
  // Sudah dipakai lewat slug atau judul → berikutnya.
  const dipakai = [{ judul: 'Apa saja', slug: 'harga-neon-box-per-meter-2' }];
  assert.ok(sudahDipakai(RENCANA[0], dipakai));
  assert.ok(sudahDipakai(RENCANA[1], [{ judul: 'Panduan Ukuran Huruf Timbul untuk Toko di Madiun', slug: 'x' }]));
  // Dua artikel terbaru neon box → huruf timbul didahulukan (giliran mengalahkan bobot konversi).
  const neon = [{ judul: 'Neon box kafe', slug: 'a' }, { judul: 'Neon box klinik', slug: 'b' }];
  assert.equal(pilihKataKunci({ kataKunci: RENCANA, artikel: neon, tanggal: t }).keyword, 'ukuran huruf timbul untuk toko');
  // Musim wisuda (Apr–Jun) → plakat naik ke atas; di luar musim → dilewati.
  assert.equal(pilihKataKunci({ kataKunci: RENCANA.slice(2), artikel: [], tanggal: '2027-05-10' }).keyword, 'plakat akrilik wisuda');
  assert.equal(pilihKataKunci({ kataKunci: RENCANA.slice(2), artikel: [], tanggal: '2026-12-20' }).keyword, 'stiker kaca toko');
  assert.equal(pilihKataKunci({ kataKunci: [], artikel: [], tanggal: t }), null);
  assert.equal(diMusim('wisuda', '2026-11-25'), false);
  assert.equal(diMusim('agustus', '2027-08-01'), true);
  assert.equal(diMusim('ramadan', '2027-02-20'), true);
  assert.equal(diMusim('tak-dikenal', '2027-02-20'), null);
  assert.equal(diMusim('pilkades', '2027-02-20'), false, 'tanpa jadwal → dilewati');
});

test('rencana riset asli: valid, layanan dikenal, musim dikenal, tanpa kata kunci halaman layanan', () => {
  const layanan = new Set(['neon-box', 'huruf-timbul', 'papan-nama', 'akrilik', 'banner-spanduk', 'stiker-cutting', 'laser-cutting', 'plakat-vandel', 'cnc-router', 'umum']);
  assert.ok(KATA_KUNCI.length >= 100);
  const kw = new Set();
  for (const k of KATA_KUNCI) {
    assert.ok(layanan.has(k.layanan), k.keyword);
    assert.ok(['tinggi', 'sedang', 'rendah'].includes(k.prioritas), k.keyword);
    assert.ok(!kw.has(k.keyword), `dobel: ${k.keyword}`);
    kw.add(k.keyword);
    if (k.musim) assert.notEqual(diMusim(k.musim, '2027-01-01'), null, `musim tak dikenal: ${k.musim}`);
    assert.doesNotMatch(k.keyword, /^(jasa|toko|cetak|pembuatan) .*madiun$|terdekat/, `milik halaman layanan: ${k.keyword}`);
  }
  // Bobot konversi: komersial/lokal di atas informasional; "X adalah" diturunkan.
  const konv = [
    { keyword: 'neon box adalah', layanan: 'neon-box', intent: 'informasional', prioritas: 'tinggi' },
    { keyword: 'papan nama villa sarangan', layanan: 'papan-nama', intent: 'lokal', prioritas: 'sedang' },
    { keyword: 'ukuran neon box standar', layanan: 'neon-box', intent: 'informasional', prioritas: 'tinggi' },
  ];
  // lokal "sedang" (2+1) menyamai informasional "tinggi" (3) → seri, urutan rencana menentukan.
  assert.equal(pilihKataKunci({ kataKunci: konv, artikel: [], tanggal: '2026-11-25' }).keyword, 'papan nama villa sarangan');
  // "neon box adalah" (3−1) kalah dari informasional biasa.
  assert.equal(pilihKataKunci({ kataKunci: [konv[0], konv[2]], artikel: [], tanggal: '2026-11-25' }).keyword, 'ukuran neon box standar');
  // Fokus pemilik (CNC router): menang selama artikel terbaru bukan CNC.
  assert.equal(pilihKataKunci({ artikel: [], tanggal: '2026-11-26' }).layanan, 'cnc-router');
  // Sesudah artikel CNC, akhir Nov: musim Hari Guru/KORPRI & Natal yang menang.
  const t = pilihKataKunci({ artikel: [{ judul: 'Harga Jasa CNC Router per Meter' }], tanggal: '2026-11-26' });
  assert.ok(['november', 'natal'].includes(t.musim), `terpilih: ${t.keyword}`);
  // Tanpa musim, CNC kembali selang sehari: CNC → lain → CNC.
  const dua = [
    { keyword: 'papan nama kantor desa', layanan: 'papan-nama', intent: 'komersial-info', prioritas: 'tinggi' },
    { keyword: 'partisi cnc mdf', layanan: 'cnc-router', intent: 'komersial-info', prioritas: 'tinggi' },
  ];
  const pilih = (artikel) => pilihKataKunci({ kataKunci: dua, artikel, tanggal: '2027-03-20' }).layanan;
  assert.equal(pilih([]), 'cnc-router');
  assert.equal(pilih([{ judul: 'Ornamen Dinding CNC' }]), 'papan-nama');
  assert.equal(pilih([{ judul: 'Papan Nama Toko' }, { judul: 'Ornamen Dinding CNC' }]), 'cnc-router');
});

test('rencana habis: AI memilih kata kunci sendiri, slug dari judul', async () => {
  const h = harness({ kataKunci: [], objek: [OBJ('uploads/neon-box-a1b2c3.jpg')] });
  const r = await h.jalan(JAM9);
  assert.deepEqual(r.errors, []);
  assert.equal(h.panggilan[0].target, null);
  assert.equal(h.db.inserts[0].slug, 'harga-neon-box-per-meter-cara-menghitung-yang-benar');
});

test('pilihFoto: layanan target diutamakan, sampul terpakai disisihkan, layanan ditebak dari nama file', () => {
  const foto = [
    { url: `${R2}/uploads/papan-nama-rsud-eeeeee.jpg`, key: 'uploads/papan-nama-rsud-eeeeee.jpg', ocr: '' },
    { url: `${R2}/uploads/neon-box-kafe-ffffff.jpg`, key: 'uploads/neon-box-kafe-ffffff.jpg', ocr: '' },
    { url: `${R2}/uploads/img-2031-999999.jpg`, key: 'uploads/img-2031-999999.jpg', ocr: '' },
  ];
  const f = pilihFoto({ portofolio: [], fotoR2: foto, sampulTerpakai: new Set(), layananTarget: 'neon-box', acak: () => 0.99 });
  assert.equal(f.url, `${R2}/uploads/neon-box-kafe-ffffff.jpg`);
  const g = pilihFoto({ portofolio: [], fotoR2: foto, sampulTerpakai: new Set([`${R2}/uploads/neon-box-kafe-ffffff.jpg`]), layananTarget: 'neon-box', acak: () => 0 });
  assert.equal(g.url, `${R2}/uploads/papan-nama-rsud-eeeeee.jpg`, 'tidak ada foto neon box yang belum terpakai → foto berlayanan lain');
  assert.equal(g.namaFile, 'papan nama rsud');
  assert.equal(g.layananSlug, 'papan-nama');
});

test('bacaHasilAi: objek Claude & teks Groq; potong meta; pastikanTautan; periksaIsi', () => {
  const dariObjek = bacaHasilAi(artikelAi({ judul: '"Harga Neon Box per Meter untuk Toko Anda"', konten: `# Judul Dobel\n\n${KONTEN_OK}`, meta_description: 'x '.repeat(120) }));
  assert.equal(dariObjek.judul, 'Harga Neon Box per Meter untuk Toko Anda');
  assert.ok(!dariObjek.konten.startsWith('# '));
  assert.ok(dariObjek.meta_description.length <= 158);
  assert.equal(periksaIsi(dariObjek, RENCANA[0]), null);
  const groq = `<<<JUDUL>>>\nHarga Neon Box per Meter\n<<<KATEGORI>>>\nNews\n<<<RINGKASAN>>>\nRingkas.\n<<<META_TITLE>>>\nM\n<<<META_DESCRIPTION>>>\nD\n<<<KONTEN>>>\n${KONTEN_OK}\n<<<END>>>`;
  const dariTeks = bacaHasilAi(groq);
  assert.equal(dariTeks.kategori, 'Tips & Trik', 'kategori di luar daftar → bawaan');
  assert.equal(dariTeks.konten, KONTEN_OK);
  assert.equal(periksaIsi({ ...dariTeks, konten: 'pendek' }), 'konten terlalu pendek');
  assert.equal(potongKata('Harga neon box per meter yang wajar untuk toko kecil', 30), 'Harga neon box per meter yang');
  const tanpa = pastikanTautan('Isi.', 'huruf-timbul');
  assert.match(tanpa, /\]\(\/layanan\/huruf-timbul\)/);
  assert.equal(pastikanTautan(KONTEN_OK, 'neon-box'), KONTEN_OK, 'sudah ada tautan → tidak ditambah');
  assert.equal(slugUnik('Neon Box!', new Set(['neon-box', 'neon-box-2'])), 'neon-box-3');
  assert.equal(tebakLayanan('neon flex kafe'), 'neon flex / neon sign');
  assert.equal(tebakLayananSlug('Gantungan kunci akrilik'), 'akrilik');
});

test('buatPrompt memuat kata kunci, halaman layanan, judul lama; format Groq memakai delimiter', () => {
  const foto = { layanan: 'neon box', layananSlug: 'neon-box', namaFile: 'neon box kafe' };
  const p = buatPrompt({ foto, target: RENCANA[0], judulLama: ['Jasa Neon Box Madiun Murah'], format: 'json' });
  assert.match(p, /"harga neon box per meter"/);
  assert.match(p, /\/layanan\/neon-box/);
  assert.match(p, /- Jasa Neon Box Madiun Murah/);
  assert.doesNotMatch(p, /<<<JUDUL>>>/);
  assert.match(buatPrompt({ foto, target: null, judulLama: [], format: 'delimiter' }), /<<<JUDUL>>>/);
});

test('buatPenulis: Claude Opus 5.5 dengan fallback server & JSON terstruktur; penolakan → Groq', async () => {
  const dikirim = [];
  const klien = (jawab) => () => ({ beta: { messages: { create: async (req) => { dikirim.push(req); return jawab; } } } });
  const ok = await buatPenulis({ makeClient: klien({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(artikelAi()) }] }) })(ENV, { foto: {}, target: RENCANA[0], judulLama: [] });
  assert.equal(ok.penulis, 'claude');
  assert.equal(ok.raw.judul, artikelAi().judul);
  assert.equal(dikirim[0].model, AI_MODEL);
  assert.equal(dikirim[0].fallbacks, 'default');
  assert.deepEqual(dikirim[0].betas, ['server-side-fallback-2026-07-01']);
  assert.equal(dikirim[0].output_config.format.type, 'json_schema');

  const tolak = await buatPenulis({ makeClient: klien({ stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [] }) })(ENV, { foto: {}, target: RENCANA[0], judulLama: [] });
  assert.equal(tolak.raw, null, 'tanpa GROQ_API_KEY tidak ada cadangan');
  assert.match(tolak.galat[0], /claude: Claude menolak \(cyber\)/);
});

test('autoPostPerluJalan: putaran khusus SEO hanya saat artikel hari ini masih perlu dikerjakan', async () => {
  const { autoPostPerluJalan } = await import('../modules/auto-post.js');
  const isi = new Map();
  const kv = { get: async (k) => isi.get(k) ?? null };
  const env = { GROQ_API_KEY: 'x' };
  assert.equal(await autoPostPerluJalan({ env, kv, now: new Date('2026-11-25T01:55:00Z') }), false, '08.55 WIB');
  assert.equal(await autoPostPerluJalan({ env, kv, now: JAM9 }), true, '09.00 belum ada status');
  assert.equal(await autoPostPerluJalan({ env: {}, kv, now: JAM9 }), false, 'tanpa kunci AI → jangan tahan tugas lain');
  isi.set('autopost:2026-11-25', JSON.stringify({ percobaan: MAKS_PERCOBAAN }));
  assert.equal(await autoPostPerluJalan({ env, kv, now: new Date('2026-11-25T03:00:00Z') }), false, '10.00 jatah pagi habis');
  assert.equal(await autoPostPerluJalan({ env, kv, now: new Date('2026-11-25T06:00:00Z') }), true, '13.00 masih dalam ronde kedua');
  isi.set('autopost:2026-11-25', JSON.stringify({ percobaan: 1, selesai: true }));
  assert.equal(await autoPostPerluJalan({ env, kv, now: new Date('2026-11-25T06:00:00Z') }), false, 'sudah terbit');
});
