// Mesin postingan otomatis (2026-11-25): satu artikel blog SEO per hari, terbit mulai 09.00 WIB.
//
// Dipanggil cron tiap 5 menit (scheduled() di index.js). Sejak 09.00 WIB, kalau hari ini
// belum ada postingan otomatis, mesin ini:
//   1. memilih SATU kata kunci target dari rencana riset (seo-keywords.js) yang belum pernah
//      dipakai — prioritas tinggi dulu, musiman hanya di musimnya, layanan bergiliran;
//   2. memilih foto sampul dari CMS — foto Portofolio yang tayang dan gambar Media Library
//      (portfolio/, articles/, uploads/) — yang cocok dengan layanan kata kunci itu, mengutamakan
//      foto yang belum pernah jadi sampul;
//   3. meminta AI menulis artikel dengan aturan SEO on-page (kata kunci di judul, paragraf pertama,
//      heading, meta; tautan ke halaman layanan) dan aturan suara LACOS. Claude dulu (JSON
//      terstruktur, sama dengan asisten CRM), Groq cadangan;
//   4. menyimpan artikel ke tabel `articles` langsung terbit, slug = kata kunci.
//
// Folder app (repo) tidak punya foto pekerjaan, jadi sumber foto hanya CMS.
//
// Status per hari disimpan di KV SESSIONS, kunci `autopost:YYYY-MM-DD` (WIB): percobaan,
// slug yang sedang ditulis, dan hasil. Deploy sesudah 09.00 langsung menerbitkan postingan
// hari itu di putaran cron berikutnya. AI gagal → dicoba lagi tiap putaran, maksimal
// MAKS_PERCOBAAN per hari; kalau semuanya gagal, ronde kedua mulai JAM_RONDE_DUA (+PERCOBAAN_RONDE_DUA) —
// gangguan sesaat pagi hari (26 Nov 2026: "Too many subrequests") pulih hari itu juga.
// TIDAK PERNAH melempar.
import Anthropic from '@anthropic-ai/sdk';
import { KATA_KUNCI, HALAMAN_LAYANAN } from './seo-keywords.js';

export const JAM_TERBIT = '09:00';
export const MAKS_PERCOBAAN = 6;
export const JAM_RONDE_DUA = '11:40'; // pilihan pemilik 26 Nov 2026
export const PERCOBAAN_RONDE_DUA = 3;
export const batasPercobaan = (ms) => (jamWib(ms) >= JAM_RONDE_DUA ? MAKS_PERCOBAAN + PERCOBAAN_RONDE_DUA : MAKS_PERCOBAAN);
export const FOLDER_FOTO = ['portfolio/', 'articles/', 'uploads/'];
// Sama dengan BLOG_KATEGORI di cms/pages/blog.js, tanpa "News" (AI tidak boleh mengarang berita).
export const KATEGORI_OTOMATIS = ['Tips & Trik', 'Inspirasi', 'Behind the Scenes'];
export const AI_MODEL = 'claude-opus-5-5';

const WIB_MS = 7 * 3600e3;
const EKSTENSI_FOTO = /\.(jpe?g|png|webp)$/i;
const UKURAN_MIN = 30 * 1024; // di bawah ini biasanya ikon/logo, bukan foto pekerjaan
const HALAMAN_R2_MAKS = 5;    // 5 × 1000 objek per folder
const TTL_STATUS = 3 * 86400;
const SKOR_PRIORITAS = { tinggi: 3, sedang: 2, rendah: 1 };
// Tujuan pemilik (2026-11-25): pembaca DATANG KE WORKSHOP atau MENGHUBUNGI. Maksud pencarian yang
// dekat dengan keputusan membeli & yang lokal didahulukan; definisi umum ("X adalah") menarik pembaca
// se-Indonesia yang tidak akan datang ke Madiun, jadi diturunkan.
const BOBOT_INTENT = { 'komersial-info': 1, lokal: 1, perbandingan: 0.5, musiman: 0.5, informasional: 0 };
const PETA = 'https://maps.google.com/?cid=16327824644185725095';
const WA = 'https://wa.me/6281803390888';

// Layanan LACOS (lihat landing/layanan/*) — untuk menebak isi foto/judul dari teks.
const LAYANAN = [
  { slug: 'neon-box', nama: 'neon box', pola: /neon\s*-?box|neonbox|kotak\s+lampu|lightbox|light\s*box/i },
  { slug: 'neon-box', nama: 'neon flex / neon sign', pola: /neon\s*-?(flex|sign)|neon(?!\s*-?box)/i },
  { slug: 'huruf-timbul', nama: 'huruf timbul', pola: /huruf\s*-?timbul|letter\s*(sign|timbul)|3d\s*letter|huruf\s*3d/i },
  { slug: 'papan-nama', nama: 'papan nama', pola: /papan\s*-?nama|plang|signage|sign\s*board|papan\s*-?petunjuk/i },
  { slug: 'plakat-vandel', nama: 'plakat & vandel', pola: /plakat|vandel|piala|trophy/i },
  { slug: 'akrilik', nama: 'akrilik', pola: /akrilik|acrylic|gantungan|keychain|key\s*chain/i },
  { slug: 'banner-spanduk', nama: 'banner & spanduk', pola: /banner|spanduk|baliho|billboard|x-?banner|roll\s*-?up/i },
  { slug: 'stiker-cutting', nama: 'stiker cutting', pola: /stiker|sticker|branding\s*mobil/i },
  { slug: 'cnc-router', nama: 'CNC router', pola: /\bcnc\b|router/i },
  { slug: 'laser-cutting', nama: 'laser cutting', pola: /laser|gravir|engrav/i },
];
const NAMA_LAYANAN = {
  'neon-box': 'neon box', 'huruf-timbul': 'huruf timbul', 'papan-nama': 'papan nama', akrilik: 'akrilik',
  'banner-spanduk': 'banner & spanduk', 'stiker-cutting': 'stiker cutting', 'laser-cutting': 'laser cutting',
  'plakat-vandel': 'plakat & vandel', 'cnc-router': 'CNC router', umum: 'signage & branding',
};
// Fokus pemilik (25 Nov 2026): "fokus mengejar jasa CNC di lokal Madiun dan sekitarnya" — layanan ini
// mendapat +2, kecuali artikel terbaru sudah layanan yang sama → artikel fokus kira-kira selang sehari.
export const FOKUS_LAYANAN = ['cnc-router'];

// Jendela musim (WIB) untuk label `musim` di seo-keywords.js — artikel terbit 4–6 minggu sebelum
// puncak permintaan (saran riset 25 Nov 2026). Ramadan mengikuti perkiraan kalender Hijriah
// (1 Ramadan 1448 H ±8 Feb 2027, 1449 H ±28 Jan 2028) sampai Idulfitri; tambahkan tahun berikutnya.
// Daftar kosong = belum ada jadwal (mis. Pilkades) → kata kunci itu dilewati.
const MUSIM = {
  ramadan: [['2026-12-28', '2027-03-10'], ['2027-12-17', '2028-02-26']],
  agustus: 'tahunan:06-25:08-17',
  natal: 'tahunan:11-01:12-24',
  november: 'tahunan:10-15:12-05',            // Hari Guru 25 Nov, HUT KORPRI 29 Nov, Hakordia 9 Des
  'awal-tahun': ['tahunan:12-01:12-31', 'tahunan:01-01:02-28'], // baliho APBDes
  kkn: ['tahunan:12-15:12-31', 'tahunan:01-01:02-15', 'tahunan:06-15:08-15'],
  nikah: 'tahunan:02-15:05-31',
  wisuda: 'tahunan:04-01:06-30',
  'tahun-ajaran': 'tahunan:05-15:07-20',
  'hari-jadi': ['tahunan:01-10:02-19', 'tahunan:05-10:08-11', 'tahunan:09-01:10-12'], // Pacitan, Kota/Kab. Madiun, Ngawi, Ponorogo, Magetan
  pilkades: [],
};

const wibIso = (ms) => new Date(ms + WIB_MS).toISOString();
export const jamWib = (ms) => wibIso(ms).slice(11, 16);
export const tanggalWib = (ms) => wibIso(ms).slice(0, 10);

/** true = sedang musimnya, false = di luar musim, null = label musim tidak dikenal. */
export function diMusim(musim, tanggal) {
  const def = MUSIM[musim];
  if (def === undefined) return null;
  const aturan = Array.isArray(def) ? def : [def];
  return aturan.some((r) => {
    if (Array.isArray(r)) return tanggal >= r[0] && tanggal <= r[1];
    const m = String(r).match(/^tahunan:(\d\d-\d\d):(\d\d-\d\d)$/);
    if (!m) return false;
    const bh = tanggal.slice(5);
    return bh >= m[1] && bh <= m[2];
  });
}

export function toSlug(str) {
  const s = String(str || '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  if (s.length <= 80) return s;
  return s.slice(0, 80).replace(/-[^-]*$/, '') || s.slice(0, 80);
}

export function slugUnik(dasarTeks, slugTerpakai) {
  const dasar = toSlug(dasarTeks) || 'artikel';
  if (!slugTerpakai.has(dasar)) return dasar;
  for (let i = 2; i < 100; i++) if (!slugTerpakai.has(`${dasar}-${i}`)) return `${dasar}-${i}`;
  return `${dasar}-${Date.now()}`;
}

const layananDari = (teks) => LAYANAN.find((l) => l.pola.test(teks || '')) || null;
export const tebakLayanan = (teks) => layananDari(teks)?.nama || null;
export const tebakLayananSlug = (teks) => layananDari(teks)?.slug || null;

const KATA_UMUM = new Set(['dan', 'di', 'ke', 'untuk', 'yang', 'dengan', 'atau', 'dari', 'cara', 'apa', 'ini', 'itu', 'per', 'vs', 'yg']);
export const tokenKunci = (kw) => String(kw || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !KATA_UMUM.has(t));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Kata kunci sudah dipakai = ada artikel ber-slug kata kunci itu, atau judulnya memuat frasa itu. */
export function sudahDipakai(k, artikel) {
  const s = toSlug(k.keyword);
  const frasa = norm(k.keyword);
  return artikel.some((a) => (a.slug && (a.slug === s || a.slug.startsWith(`${s}-`))) || (frasa && norm(a.judul).includes(frasa)));
}

/**
 * Target hari ini: kata kunci yang belum dipakai, bukan musiman di luar musim. Skor = prioritas
 * (+3 kalau sedang musimnya) + bobot konversi maksud pencarian (BOBOT_INTENT, −1 untuk "X adalah")
 * + fokus pemilik (FOKUS_LAYANAN, +2 kalau artikel terbaru bukan layanan itu),
 * −1,5 kalau layanannya sama dengan dua artikel terbaru (bergiliran — mengalahkan bobot konversi).
 * Seri → urutan di rencana (urutan riset). null = rencana habis.
 */
export function pilihKataKunci({ kataKunci = KATA_KUNCI, artikel, tanggal }) {
  const terbaru = artikel.slice(0, 2).map((a) => tebakLayananSlug(a.judul)).filter(Boolean);
  let terbaik = null;
  kataKunci.forEach((k, i) => {
    if (!k?.keyword || sudahDipakai(k, artikel)) return;
    const musim = k.musim ? diMusim(k.musim, tanggal) : null;
    if (k.musim && musim === false) return;
    const fokus = FOKUS_LAYANAN.includes(k.layanan) && terbaru[0] !== k.layanan ? 2 : 0;
    const skor = (SKOR_PRIORITAS[k.prioritas] || 1) + (musim ? 3 : 0) + (BOBOT_INTENT[k.intent] || 0) + fokus
      - (/\badalah\b/i.test(k.keyword) ? 1 : 0) - (terbaru.includes(k.layanan) ? 1.5 : 0);
    if (!terbaik || skor > terbaik.skor) terbaik = { ...k, skor, urutan: i };
  });
  return terbaik;
}

// "uploads/huruf-timbul-madiun-3f9a1c.jpg" → "huruf timbul madiun"
function kataDariNamaFile(key) {
  const nama = String(key).split('/').pop().replace(EKSTENSI_FOTO, '').replace(/-[0-9a-f]{6}$/i, '');
  return nama.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function daftarFotoR2(bucket, r2PublicUrl) {
  if (!bucket || !r2PublicUrl) return [];
  const hasil = [];
  for (const prefix of FOLDER_FOTO) {
    let cursor;
    for (let halaman = 0; halaman < HALAMAN_R2_MAKS; halaman++) {
      const listed = await bucket.list({ prefix, cursor, limit: 1000, include: ['customMetadata'] });
      for (const o of listed.objects || []) {
        if (!EKSTENSI_FOTO.test(o.key) || (o.size ?? UKURAN_MIN) < UKURAN_MIN) continue;
        hasil.push({ url: `${r2PublicUrl}/${o.key}`, key: o.key, uploaded: o.uploaded, ocr: o.customMetadata?.ocr || '' });
      }
      if (!listed.truncated || !listed.cursor) break;
      cursor = listed.cursor;
    }
  }
  return hasil;
}

/**
 * Foto sampul: foto Portofolio tayang + gambar Media Library. Foto yang sudah jadi sampul artikel
 * lain disisihkan (kecuali semuanya sudah terpakai). Skor: cocok dengan layanan target (+4), punya
 * cerita portofolio (+2), isinya bisa ditebak sebagai layanan apa pun (+1), ada teks OCR (+1).
 * Diundi di antara skor tertinggi.
 */
export function pilihFoto({ portofolio, fotoR2, sampulTerpakai, layananTarget = null, acak = Math.random }) {
  const peta = new Map();
  const tambah = (url, data) => {
    if (!url || !/^https:\/\//i.test(url) || !EKSTENSI_FOTO.test(url.split('?')[0])) return;
    const lama = peta.get(url) || { url };
    peta.set(url, { ...lama, ...data, ocr: data.ocr || lama.ocr || '' });
  };
  for (const f of fotoR2) tambah(f.url, { namaFile: kataDariNamaFile(f.key), ocr: f.ocr });
  for (const p of portofolio) {
    const urls = [...new Set([...(Array.isArray(p.foto_urls) ? p.foto_urls : []), p.foto_url].filter(Boolean))];
    for (const u of urls) tambah(u, { portofolio: { judul: p.judul || '', deskripsi: p.deskripsi || '', kategori: p.kategori || '' } });
  }
  const semua = [...peta.values()].map((f) => {
    const teks = [f.portofolio?.judul, f.portofolio?.deskripsi, f.portofolio?.kategori, f.namaFile, f.ocr].filter(Boolean).join(' ');
    const l = layananDari(teks);
    const skor = (layananTarget && l?.slug === layananTarget ? 4 : 0) + (f.portofolio ? 2 : 0) + (l ? 1 : 0) + (f.ocr ? 1 : 0);
    return { ...f, layanan: l?.nama || null, layananSlug: l?.slug || null, skor };
  });
  if (!semua.length) return null;
  const belum = semua.filter((f) => !sampulTerpakai.has(f.url));
  const pool = belum.length ? belum : semua;
  const top = Math.max(...pool.map((f) => f.skor));
  const terbaik = pool.filter((f) => f.skor === top);
  return terbaik[Math.min(terbaik.length - 1, Math.floor(acak() * terbaik.length))];
}

function keteranganFoto(foto) {
  const baris = [];
  if (foto.portofolio?.judul) baris.push(`- Judul karya di portofolio: ${foto.portofolio.judul}`);
  if (foto.portofolio?.kategori) baris.push(`- Kategori portofolio: ${foto.portofolio.kategori}`);
  if (foto.portofolio?.deskripsi) baris.push(`- Deskripsi karya: ${foto.portofolio.deskripsi.slice(0, 400)}`);
  if (foto.namaFile) baris.push(`- Nama file foto: ${foto.namaFile}`);
  if (foto.ocr) baris.push(`- Tulisan yang terbaca di foto: ${foto.ocr.slice(0, 300)}`);
  baris.push(`- Perkiraan jenis produk di foto: ${foto.layanan || 'signage/branding visual (tidak pasti)'}`);
  return baris.join('\n');
}

const PANDUAN_KELUARAN = `<<<JUDUL>>>
judul artikel
<<<KATEGORI>>>
salah satu persis dari: ${KATEGORI_OTOMATIS.join(' | ')}
<<<RINGKASAN>>>
ringkasan card
<<<META_TITLE>>>
meta title
<<<META_DESCRIPTION>>>
meta description
<<<KONTEN>>>
isi artikel markdown lengkap
<<<END>>>`;

/** format 'json' = Claude dengan structured output; 'delimiter' = Groq. */
export function buatPrompt({ foto, target, judulLama, format = 'json' }) {
  const daftarJudul = judulLama.slice(0, 80).map((j) => `- ${j}`).join('\n') || '- (belum ada)';
  const layanan = target?.layanan && HALAMAN_LAYANAN[target.layanan] ? target.layanan : (foto?.layananSlug || 'umum');
  const halaman = HALAMAN_LAYANAN[layanan] || '/estimasi';
  const nama = NAMA_LAYANAN[layanan] || 'signage';
  const bagianTarget = target
    ? `KATA KUNCI TARGET (hasil riset pencarian Google, wajib jadi fokus artikel):
- Kata kunci utama: "${target.keyword}"
- Maksud pencarian: ${target.intent || 'informasional'}${target.alasan ? `\n- Catatan riset: ${target.alasan}` : ''}${target.judul ? `\n- Contoh judul dari riset (boleh diperbaiki, jangan disalin mentah kalau kurang natural): ${target.judul}` : ''}
- Halaman layanan terkait yang WAJIB ditautkan: ${halaman} (layanan ${nama})`
    : `KATA KUNCI TARGET: pilih sendiri SATU kata kunci long-tail tentang ${nama} yang dicari orang di Google dan belum dibahas di daftar judul di bawah. Tautkan ke halaman layanan ${halaman}.`;

  return `Kamu adalah tim konten LACOS Advertising — bisnis signage/branding visual (neon box, huruf timbul, akrilik, banner, stiker cutting, laser cutting, plakat) berbasis di Madiun, Jawa Timur, melayani Madiun, Magetan, Ngawi, Ponorogo, Pacitan, dan Jawa Timur, untuk individu, UMKM, klinik, instansi pemerintah, hingga cabang brand nasional sejak 2020. Kamu paham proses produksi dari dalam, bukan cuma jualan dari luar.

Tugas: tulis SATU artikel blog dalam Bahasa Indonesia untuk postingan harian lacosindonesia.com yang bisa bersaing di Google untuk kata kunci target di bawah.

TUJUAN BISNIS ARTIKEL INI: pembaca DATANG KE WORKSHOP LACOS atau MENGHUBUNGI lewat WhatsApp. Pembaca sasaran = pemilik usaha, pengelola instansi, dan perorangan di Madiun, Magetan, Ngawi, Ponorogo, Pacitan yang sedang mempertimbangkan membuat signage. Workshop: Jl. Panti Karya No.11, Mojorejo, Kec. Taman, Kota Madiun, buka Senin–Sabtu 08.00–16.00; di sana pembaca bisa melihat contoh bahan (akrilik, stainless, flexi, lampu LED) dan hasil jadi, lalu konsultasi gratis. Tunjukkan dengan wajar kenapa melihat langsung itu berguna untuk topik ini (mis. membandingkan warna akrilik saat lampu menyala, tebal bibir huruf timbul, beda flexi Korea dan China di tangan) — sekali di tengah artikel, tanpa memaksa.

${bagianTarget}

FOTO SAMPUL (sudah dipilih dari hasil kerja LACOS, tidak bisa diganti):
${keteranganFoto(foto)}
Kalau foto tidak persis menggambarkan topik, cukup pastikan topiknya masih satu bidang dengan foto — jangan mendeskripsikan isi foto yang tidak kamu lihat.

JUDUL ARTIKEL YANG SUDAH ADA DI SITUS (jangan membuat topik yang sama/mirip; halaman layanan sudah menargetkan "jasa <layanan> madiun", jadi artikel ini harus menjawab maksud pencarian yang berbeda lalu menautkan ke halaman layanan):
${daftarJudul}

SEO ON-PAGE (wajib):
- Judul 40–65 karakter, memuat kata kunci utama (sebisa mungkin di awal), natural, bukan daftar kata kunci
- Kata kunci utama muncul di 100 kata pertama, di minimal satu heading ##, dan beberapa kali secara natural (±1%) beserta variasi/sinonimnya — jangan dijejalkan
- Jawab maksud pencarian secepatnya: paragraf pembuka langsung memberi inti jawaban, lalu detailnya
- Struktur: 4–7 heading ## (boleh ### di bawahnya), paragraf pendek 2–4 kalimat, bullet atau tabel markdown kalau membantu membandingkan
- Panjang 1.000–1.400 kata — padat informasi, bukan diulur. Pesaing di halaman 1 umumnya 600–1.300 kata tanpa tabel; kalahkan dengan kedalaman, satu tabel markdown yang benar-benar membantu (perbandingan bahan, ukuran, atau faktor biaya), dan contoh kasus dari proses produksi
- Tautan internal dengan sintaks markdown: WAJIB satu tautan ke ${halaman} dengan teks jangkar yang deskriptif (mis. "[jasa ${nama} di Madiun](${halaman})"); kalau topiknya soal harga/ukuran tambahkan tautan ke [kalkulator estimasi harga](/estimasi)
- Paragraf CTA penutup WAJIB memuat dua ajakan yang spesifik ke topik: datang ke workshop dengan tautan [petunjuk arah ke workshop LACOS](${PETA}) dan menghubungi lewat [WhatsApp](${WA}). Selain tautan internal, tautan Google Maps, dan WhatsApp itu, jangan menautkan situs lain
- Meta title maks 60 karakter memuat kata kunci; meta description 130–155 karakter memuat kata kunci dan alasan untuk mengklik; ringkasan card maks 160 karakter
- Sebut "Madiun"/"Jawa Timur" hanya di tempat yang natural, jangan di tiap paragraf

SUARA & GAYA BAHASA (wajib, jangan dilanggar satu pun):
- WAJIB sapa pembaca dengan "Anda" — JANGAN PERNAH pakai "kamu", "gan", atau "sob", termasuk di judul/heading
- JANGAN tulis ulang judul artikel sebagai kalimat pembuka
- Jujur teknis dulu, jualan belakangan: jelaskan keterbatasan/trade-off yang relevan sebelum menonjolkan keunggulan
- Boleh pakai istilah asli industri kalau relevan (mis. "bibir/bibiran" untuk ketebalan sisi huruf timbul, "lis" untuk border akrilik, "frontlight/backlight") — jelaskan sekilas, jangan jadikan daftar definisi; jangan istilah generik seperti "extrusion depth"/"premium coating"

DILARANG:
- Opening klise: "Di era digital saat ini...", "Belakangan ini, semakin banyak...", "Seperti yang kita ketahui...", "Dalam dunia bisnis yang semakin kompetitif..."
- Klaim tanpa penjelasan teknis: "kualitas terbaik", "harga bersaing", "pelayanan memuaskan" tanpa contoh/mekanisme konkret
- Menyebut nama klien/brand/instansi pihak ketiga asli — termasuk nama yang muncul di keterangan foto; pakai deskriptor generik ("klinik kecantikan cabang nasional", "instansi pemerintah kota")
- Menyebut harga pasti dalam rupiah, angka statistik, atau data yang tidak bisa dipastikan. Untuk topik harga, jelaskan FAKTOR yang menentukan harga dan cara menghitung/membandingkan, lalu arahkan ke kalkulator estimasi
- Mengutip nomor peraturan, pasal, tarif pajak, atau isi juknis yang tidak kamu yakini persis. Untuk topik aturan (Permenkes, pajak reklame, juknis koperasi/SPPG, UUJN), jelaskan prinsip umumnya dan sarankan pembaca memastikan ke instansi terkait
- Heading generik "Kesimpulan"/"Penutup" atau CTA template "Jadi, tunggu apa lagi?" — buat CTA spesifik ke topik
- Section "FAQ"/"Pertanyaan yang Sering Ditanyakan"
- Menulis judul artikel sebagai heading # di awal konten

${format === 'json'
    ? `KELUARAN: isi field JSON sesuai skema — judul, kategori (salah satu: ${KATEGORI_OTOMATIS.join(', ')}), ringkasan, meta_title, meta_description, konten (markdown lengkap).`
    : `KELUARAN (wajib persis, JANGAN JSON, tanpa penjelasan sebelum/sesudahnya):\n\n${PANDUAN_KELUARAN}`}`;
}

const bersihBaris = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/^["'“”*#\s]+|["'“”*\s]+$/g, '');
export function potongKata(s, maks) {
  const t = bersihBaris(s);
  if (t.length <= maks) return t;
  const p = t.slice(0, maks + 1).replace(/\s+\S*$/, '');
  return (p || t.slice(0, maks)).replace(/[\s,;:–-]+$/, '');
}

/** Hasil AI → objek artikel. Menerima objek (structured output Claude) atau teks berdelimiter (Groq). */
export function bacaHasilAi(raw) {
  let map = {};
  if (raw && typeof raw === 'object') {
    map = { JUDUL: raw.judul, KATEGORI: raw.kategori, RINGKASAN: raw.ringkasan, META_TITLE: raw.meta_title, META_DESCRIPTION: raw.meta_description, KONTEN: raw.konten };
  } else {
    const parts = String(raw || '').trim().split(/<{3,}\s*([A-Z_]+)\s*>{3,}/);
    for (let i = 1; i < parts.length; i += 2) map[parts[i].trim().toUpperCase()] = (parts[i + 1] || '').trim();
  }
  let konten = String(map.KONTEN || '').replace(/\r\n?/g, '\n').trim();
  // Judul sudah tampil di atas artikel — buang "# Judul" kalau AI tetap menulisnya.
  konten = konten.replace(/^#\s+[^\n]*\n+/, '').trim();
  const kategori = KATEGORI_OTOMATIS.find((k) => k.toLowerCase() === bersihBaris(map.KATEGORI).toLowerCase()) || 'Tips & Trik';
  const metaDesc = potongKata(map.META_DESCRIPTION, 158);
  return {
    judul: bersihBaris(map.JUDUL),
    kategori,
    ringkasan: potongKata(bersihBaris(map.RINGKASAN) || metaDesc, 160),
    meta_title: potongKata(map.META_TITLE, 60),
    meta_description: metaDesc,
    konten,
  };
}

/** Pastikan tautan ke halaman layanan ada; kalau AI lupa, tambahkan satu kalimat CTA di akhir. */
export function pastikanTautan(konten, layanan) {
  const halaman = HALAMAN_LAYANAN[layanan] || '/estimasi';
  if (konten.includes(`](${halaman})`)) return konten;
  const nama = NAMA_LAYANAN[layanan] || 'signage';
  return `${konten}\n\nIngin melihat contoh hasil dan pilihan bahannya? Buka halaman [${nama} LACOS Madiun](${halaman}), hitung perkiraan biayanya di [kalkulator estimasi](/estimasi), atau konsultasikan kebutuhan Anda lewat [halaman kontak](/kontak).`;
}

// Penjaga mutu sebelum terbit tanpa ditinjau manusia. null = lolos.
export function periksaIsi(isi, target = null) {
  if (!isi.judul || isi.judul.length < 15 || isi.judul.length > 110) return 'judul kosong atau panjangnya tidak wajar';
  if (isi.konten.length < 2500) return 'konten terlalu pendek';
  if ((isi.konten.match(/^##\s/gm) || []).length < 3) return 'heading ## kurang dari 3';
  if (/<<<|>>>/.test(isi.konten)) return 'delimiter tersisa di konten';
  if (/\b(kamu|gan|sob)\b/i.test(`${isi.judul}\n${isi.konten}`)) return 'menyapa pembaca selain "Anda"';
  if (target) {
    const tok = tokenKunci(target.keyword);
    const judul = norm(isi.judul);
    const ada = tok.filter((t) => judul.includes(t)).length;
    if (tok.length && ada / tok.length < 0.6) return `judul tidak memuat kata kunci "${target.keyword}"`;
  }
  return null;
}

const SKEMA_ARTIKEL = {
  type: 'object',
  additionalProperties: false,
  properties: {
    judul: { type: 'string' },
    kategori: { type: 'string', enum: KATEGORI_OTOMATIS },
    ringkasan: { type: 'string' },
    meta_title: { type: 'string' },
    meta_description: { type: 'string' },
    konten: { type: 'string' },
  },
  required: ['judul', 'kategori', 'ringkasan', 'meta_title', 'meta_description', 'konten'],
};

const kunciAnthropic = (env) => env?.ANTHROPIC_API_KEY || env?.CRM_ANTHROPIC_API_KEY || null;

async function tulisDenganClaude(env, prompt, makeClient) {
  const key = kunciAnthropic(env);
  if (!key) return null;
  const client = makeClient(key);
  const res = await client.beta.messages.create({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SKEMA_ARTIKEL } },
    messages: [{ role: 'user', content: prompt }],
  });
  // stop_reason dulu: penolakan/terpotong tidak boleh dibaca sebagai artikel.
  if (res.stop_reason === 'refusal') throw new Error(`Claude menolak (${res.stop_details?.category ?? 'tanpa kategori'})`);
  if (res.stop_reason === 'max_tokens') throw new Error('Claude terpotong di max_tokens');
  const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Claude tidak mengembalikan objek');
  return data;
}

async function tulisDenganGroq(env, prompt) {
  if (!env.GROQ_API_KEY) return null;
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: JSON.stringify({ model: 'llama-3.3-70b-versatile', max_tokens: 4096, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || null;
}

const klienBawaan = (apiKey) => new Anthropic({ apiKey, timeout: 180_000, maxRetries: 1 });

/** Claude dulu, Groq cadangan. Galat satu provider tidak menghentikan provider berikutnya. */
export function buatPenulis({ makeClient = klienBawaan } = {}) {
  return async (env, { foto, target, judulLama }) => {
    const galat = [];
    for (const [nama, jalan] of [
      ['claude', () => tulisDenganClaude(env, buatPrompt({ foto, target, judulLama, format: 'json' }), makeClient)],
      ['groq', () => tulisDenganGroq(env, buatPrompt({ foto, target, judulLama, format: 'delimiter' }))],
    ]) {
      try {
        const raw = await jalan();
        if (raw) return { raw, penulis: nama };
      } catch (e) {
        galat.push(`${nama}: ${e?.message || e}`);
        console.warn('[auto-post] AI', nama, e?.message || e);
      }
    }
    return { raw: null, galat };
  };
}

export const adaKunciAi = (env) => Boolean(kunciAnthropic(env) || env?.GROQ_API_KEY);

// Apakah putaran cron ini perlu menjalankan postingan otomatis? (dipakai scheduled() untuk menjadikan
// putaran itu KHUSUS SEO — paket Free = 50 subrequest per invocation, dan 26 Nov 2026 artikel gagal 6x
// "Too many subrequests" saat berbagi invocation dengan pengingat CRM dll.). Satu baca KV.
export async function autoPostPerluJalan({ env, now = new Date(), kv = env?.SESSIONS }) {
  const ms = now.getTime();
  if (!kv || jamWib(ms) < JAM_TERBIT || !adaKunciAi(env)) return false;
  const status = await bacaStatus(kv, `autopost:${tanggalWib(ms)}`);
  return !status.selesai && (status.percobaan || 0) < batasPercobaan(ms);
}

async function bacaStatus(kv, kunci) {
  try {
    const raw = await kv.get(kunci);
    return raw ? JSON.parse(raw) : { percobaan: 0 };
  } catch {
    return { percobaan: 0 };
  }
}

const tulisStatus = (kv, kunci, status) => kv.put(kunci, JSON.stringify(status), { expirationTtl: TTL_STATUS });

/**
 * Lonceng ERP untuk Admin & pemegang izin marketing kalau artikel hari ini PASTI tidak terbit
 * (percobaan terakhir gagal, atau tidak ada kunci AI) — sekali per hari (type auto_post, ref_id tanggal).
 * Tanpa ini kegagalan hanya terlihat di laporan Sabtu. Tidak pernah melempar.
 */
export async function beriTahuGagal(sbFetch, env, hariIni, pesan) {
  try {
    const sudah = await sbFetch(env, `/notifications?type=eq.auto_post&ref_id=eq.${hariIni}&select=id&limit=1`);
    if (!sudah.ok || (Array.isArray(sudah.data) && sudah.data.length)) return 0;
    const r = await sbFetch(env, '/app_users?active=eq.true&select=id,roles(permissions)');
    if (!r.ok || !Array.isArray(r.data)) return 0;
    const boleh = (p) => p === 'all' || p === 'marketing' || String(p).startsWith('marketing:');
    const penerima = r.data.filter((u) => (Array.isArray(u.roles?.permissions) ? u.roles.permissions : []).some(boleh)).map((u) => u.id);
    if (!penerima.length) return 0;
    // Judul sengaja tanpa kata pemicu ikon bell (selesai/desain/revisi/produksi/jadwal).
    const title = 'Artikel blog hari ini tidak terbit';
    const body = `Postingan otomatis ${hariIni} gagal: ${String(pesan).slice(0, 220)}. Cek kunci AI Worker atau foto di CMS; artikel bisa ditulis manual di CMS → Artikel.`;
    const ins = await sbFetch(env, '/notifications', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(penerima.map((uid) => ({ user_id: uid, title, body, type: 'auto_post', ref_id: hariIni, read: false }))),
    });
    return ins.ok ? penerima.length : 0;
  } catch (e) {
    console.warn('[auto-post] notifikasi', e?.message || e);
    return 0;
  }
}

export async function runAutoPost({
  sbFetch,
  env,
  now = new Date(),
  kv = env.SESSIONS,
  bucket = env.MEDIA_BUCKET,
  tulis = buatPenulis(),
  kataKunci = KATA_KUNCI,
  acak = Math.random,
}) {
  const hasil = { posted: null, skipped: null, errors: [] };
  const ms = now.getTime();
  const hariIni = tanggalWib(ms);
  const kunci = `autopost:${hariIni}`;
  let status = { percobaan: 0 };
  try {
    if (jamWib(ms) < JAM_TERBIT) { hasil.skipped = 'belum jamnya'; return hasil; }
    if (!kv) { hasil.skipped = 'KV tidak tersedia'; return hasil; }
    status = await bacaStatus(kv, kunci);
    if (status.selesai) { hasil.skipped = 'sudah terbit'; return hasil; }
    if (status.percobaan >= batasPercobaan(ms)) { hasil.skipped = 'batas percobaan hari ini'; return hasil; }
    if (!adaKunciAi(env)) {
      hasil.skipped = 'tidak ada AI API key';
      hasil.notified = await beriTahuGagal(sbFetch, env, hariIni, 'Worker tidak punya ANTHROPIC_API_KEY maupun GROQ_API_KEY');
      return hasil;
    }

    // Dicatat PALING AWAL (sebelum Supabase & AI): kegagalan apa pun dihitung satu percobaan, jadi putaran
    // khusus SEO di scheduled() (autoPostPerluJalan) pasti berhenti sesudah batas — tugas lain tidak tertahan.
    status = { ...status, percobaan: (status.percobaan || 0) + 1, galat: null, mulai: now.toISOString() };
    await tulisStatus(kv, kunci, status);

    const get = async (path) => {
      const r = await sbFetch(env, path);
      if (!r.ok) throw new Error('Gagal memuat data artikel/portofolio');
      return Array.isArray(r.data) ? r.data : [];
    };
    const artikel = await get('/articles?select=judul,slug,foto_cover&order=created_at.desc');

    // Putaran sebelumnya sempat menyimpan artikel tapi gagal mencatat "selesai" → jangan dobel.
    if (status.rencana && artikel.some((a) => a.slug === status.rencana)) {
      await tulisStatus(kv, kunci, { ...status, selesai: true, slug: status.rencana });
      hasil.skipped = 'sudah terbit';
      return hasil;
    }

    const target = pilihKataKunci({ kataKunci, artikel, tanggal: hariIni });
    const portofolio = await get('/portfolio?published=eq.true&select=judul,deskripsi,kategori,foto_url,foto_urls');
    const r2PublicUrl = (env.R2_PUBLIC_URL || '').replace(/\/$/, '');
    const fotoR2 = await daftarFotoR2(bucket, r2PublicUrl);
    const sampulTerpakai = new Set(artikel.map((a) => a.foto_cover).filter(Boolean));
    const foto = pilihFoto({ portofolio, fotoR2, sampulTerpakai, layananTarget: target?.layanan || null, acak });
    if (!foto) throw new Error('Tidak ada foto di Portofolio atau Media Library');

    const { raw, penulis, galat } = await tulis(env, { foto, target, judulLama: artikel.map((a) => a.judul).filter(Boolean) });
    if (!raw) throw new Error(`Semua AI provider gagal${galat?.length ? `: ${galat.join(' | ')}` : ''}`);
    const isi = bacaHasilAi(raw);
    const masalah = periksaIsi(isi, target);
    if (masalah) throw new Error(`Hasil AI ditolak: ${masalah}`);
    const layanan = target?.layanan || foto.layananSlug || 'umum';
    isi.konten = pastikanTautan(isi.konten, layanan);

    const slug = slugUnik(target?.keyword || isi.judul, new Set(artikel.map((a) => a.slug)));
    status = { ...status, rencana: slug };
    await tulisStatus(kv, kunci, status);

    const terbit = new Date().toISOString();
    const r = await sbFetch(env, '/articles', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        judul: isi.judul,
        slug,
        ringkasan: isi.ringkasan || null,
        konten: isi.konten,
        foto_cover: foto.url,
        kategori: isi.kategori,
        meta_title: isi.meta_title || null,
        meta_description: isi.meta_description || null,
        published: true,
        published_at: terbit,
        scheduled_at: null,
      }),
    });
    if (!r.ok) throw new Error('Gagal menyimpan artikel');
    const baru = (Array.isArray(r.data) ? r.data[0] : r.data) || {};
    hasil.posted = { id: baru.id || null, slug, judul: isi.judul, foto_cover: foto.url, kategori: isi.kategori, keyword: target?.keyword || null, penulis };
    status = { ...status, selesai: true, ...hasil.posted, terbit };
    // Kalau tulis ini gagal, penjaga `rencana` di atas mencegah artikel dobel.
    await tulisStatus(kv, kunci, status).catch((e) => console.warn('[auto-post] status', e?.message || e));
  } catch (e) {
    const pesan = e?.message || String(e);
    hasil.errors.push(pesan);
    console.warn('[auto-post]', pesan);
    if (kv && !hasil.posted) await tulisStatus(kv, kunci, { ...status, galat: pesan }).catch(() => {});
    if (!hasil.posted && (status.percobaan || 0) >= MAKS_PERCOBAAN) hasil.notified = await beriTahuGagal(sbFetch, env, hariIni, pesan);
  }
  return hasil;
}
