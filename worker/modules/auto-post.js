// Mesin postingan otomatis (2026-11-25): satu artikel blog per hari, terbit mulai 09.00 WIB.
//
// Dipanggil cron tiap 5 menit (scheduled() di index.js). Sejak 09.00 WIB, kalau hari ini
// belum ada postingan otomatis, mesin ini:
//   1. memilih SATU foto sampul dari yang sudah diupload lewat CMS — foto Portofolio yang
//      tayang dan file gambar Media Library di folder konten (portfolio/, articles/, uploads/),
//      mengutamakan foto yang belum pernah jadi sampul artikel;
//   2. meminta AI (Groq dulu, Anthropic cadangan — sama dengan /ai/generate-article) menulis
//      artikel yang topiknya nyambung dengan foto itu, dengan aturan suara yang sama;
//   3. menyimpan artikel ke tabel `articles` langsung terbit (published = true).
//
// Folder app (repo) tidak punya foto pekerjaan — isinya hanya favicon dan gambar uang
// kertas untuk Closing Harian — jadi sumber foto hanya CMS.
//
// Status per hari disimpan di KV SESSIONS, kunci `autopost:YYYY-MM-DD` (WIB): percobaan,
// slug yang sedang ditulis, dan hasil. Deploy sesudah 09.00 langsung menerbitkan postingan
// hari itu di putaran cron berikutnya. AI gagal → dicoba lagi tiap putaran, maksimal
// MAKS_PERCOBAAN per hari. TIDAK PERNAH melempar — cron yang sama menjalankan tugas lain.

export const JAM_TERBIT = '09:00';
export const MAKS_PERCOBAAN = 6;
export const FOLDER_FOTO = ['portfolio/', 'articles/', 'uploads/'];
// Sama dengan BLOG_KATEGORI di cms/pages/blog.js, tanpa "News" (AI tidak boleh mengarang berita).
export const KATEGORI_OTOMATIS = ['Tips & Trik', 'Inspirasi', 'Behind the Scenes'];

const WIB_MS = 7 * 3600e3;
const EKSTENSI_FOTO = /\.(jpe?g|png|webp)$/i;
const UKURAN_MIN = 30 * 1024; // di bawah ini biasanya ikon/logo, bukan foto pekerjaan
const HALAMAN_R2_MAKS = 5;    // 5 × 1000 objek per folder
const TTL_STATUS = 3 * 86400;

// Layanan LACOS (lihat landing/layanan/*) — untuk menebak isi foto dari judul/nama file.
const LAYANAN = [
  { nama: 'neon box', pola: /neon\s*-?box|neonbox|kotak\s+lampu|lightbox|light\s*box/i },
  { nama: 'neon flex / neon sign', pola: /neon\s*-?(flex|sign)|neon(?!\s*-?box)/i },
  { nama: 'huruf timbul', pola: /huruf\s*-?timbul|letter\s*sign|3d\s*letter|huruf\s*3d/i },
  { nama: 'papan nama', pola: /papan\s*-?nama|plang|signage|sign\s*board|papan\s*-?petunjuk/i },
  { nama: 'akrilik', pola: /akrilik|acrylic/i },
  { nama: 'banner & spanduk', pola: /banner|spanduk|baliho|billboard|x-?banner|roll\s*-?up/i },
  { nama: 'stiker cutting', pola: /stiker|sticker|cutting\s*sticker|branding\s*mobil/i },
  { nama: 'laser cutting', pola: /laser/i },
  { nama: 'plakat & vandel', pola: /plakat|vandel|piala|trophy/i },
  { nama: 'gantungan kunci', pola: /gantungan|keychain|key\s*chain/i },
];

const wibIso = (ms) => new Date(ms + WIB_MS).toISOString();
export const jamWib = (ms) => wibIso(ms).slice(11, 16);
export const tanggalWib = (ms) => wibIso(ms).slice(0, 10);

export function toSlug(str) {
  const s = String(str || '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  if (s.length <= 80) return s;
  return s.slice(0, 80).replace(/-[^-]*$/, '') || s.slice(0, 80);
}

export function slugUnik(judul, slugTerpakai) {
  const dasar = toSlug(judul) || 'artikel';
  if (!slugTerpakai.has(dasar)) return dasar;
  for (let i = 2; i < 100; i++) if (!slugTerpakai.has(`${dasar}-${i}`)) return `${dasar}-${i}`;
  return `${dasar}-${Date.now()}`;
}

export function tebakLayanan(teks) {
  return LAYANAN.find((l) => l.pola.test(teks || ''))?.nama || null;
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
 * Kandidat foto sampul: foto Portofolio tayang + gambar Media Library. Foto yang sudah jadi
 * sampul artikel lain disisihkan (kecuali semuanya sudah terpakai). Skor: punya cerita
 * portofolio (+2), isinya bisa ditebak sebagai salah satu layanan (+2), ada teks OCR (+1).
 * Diundi di antara skor tertinggi.
 */
export function pilihFoto({ portofolio, fotoR2, sampulTerpakai, acak = Math.random }) {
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
    const layanan = tebakLayanan(teks);
    const skor = (f.portofolio ? 2 : 0) + (layanan ? 2 : 0) + (f.ocr ? 1 : 0);
    return { ...f, layanan, skor };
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

export function buatPrompt({ foto, judulLama }) {
  const daftarJudul = judulLama.slice(0, 60).map((j) => `- ${j}`).join('\n') || '- (belum ada)';
  return `Kamu adalah tim konten LACOS Advertising — bisnis signage/branding visual (neon box, huruf timbul, akrilik, banner, stiker cutting) berbasis di Madiun, Jawa Timur, melayani individu, UMKM, klinik, instansi pemerintah, hingga cabang brand nasional sejak 2020. Kamu paham proses produksi dari dalam, bukan cuma jualan dari luar.

Tugas: tulis SATU artikel blog SEO-optimized dalam Bahasa Indonesia untuk postingan harian situs lacosindonesia.com. Kamu sendiri yang memilih judul dan sudut pandangnya.

FOTO SAMPUL (sudah dipilih dari hasil kerja LACOS, tidak bisa diganti):
${keteranganFoto(foto)}
Topik artikel WAJIB nyambung dengan foto sampul ini — pembaca akan melihat foto itu di atas artikel. Kalau jenis produknya tidak pasti, pilih topik signage umum yang tetap cocok dengan foto.

JUDUL ARTIKEL YANG SUDAH ADA (jangan buat topik atau judul yang sama/mirip):
${daftarJudul}

SUARA & GAYA BAHASA (wajib, jangan dilanggar satu pun):
- WAJIB sapa pembaca dengan "Anda" di setiap kalimat — JANGAN PERNAH pakai "kamu", "gan", atau "sob", termasuk di judul/heading
- JANGAN tulis ulang atau parafrasekan judul artikel sebagai kalimat/paragraf pembuka — langsung mulai dengan isi yang relevan ke topik
- Jujur teknis dulu, jualan belakangan: kalau ada keterbatasan/trade-off yang benar-benar relevan ke topik ini, jelaskan apa adanya sebelum menonjolkan keunggulan — jangan cuma memuji produk sendiri
- Boleh pakai SATU istilah asli industri kalau memang relevan ke topik (contoh: "bibir/bibiran" untuk ketebalan sisi huruf timbul, "lis" untuk border akrilik, "frontlight/backlight" untuk arah menyala) — JANGAN jadikan daftar definisi berturut-turut kalau topiknya tidak menyentuh istilah itu, dan JANGAN pakai istilah generik seperti "extrusion depth"/"premium coating"

DILARANG:
- Opening klise: "Di era digital saat ini...", "Belakangan ini, semakin banyak...", "Seperti yang kita ketahui...", "Dalam dunia bisnis yang semakin kompetitif..."
- Klaim tanpa penjelasan teknis: "kualitas terbaik", "harga bersaing", "pelayanan memuaskan" tanpa contoh/mekanisme konkret
- Menyebut nama klien/brand/instansi pihak ketiga asli — termasuk nama yang muncul di keterangan foto di atas; pakai deskriptor generik ("klinik kecantikan cabang nasional", "instansi pemerintah kota")
- Menyebut harga pasti dalam rupiah, angka statistik, atau data yang tidak bisa dipastikan
- Heading generik "Kesimpulan"/"Penutup" atau penutup template "Jadi, tunggu apa lagi? Hubungi kami sekarang!" — buat CTA yang spesifik ke topik artikel
- Membuat section "FAQ"/"Pertanyaan yang Sering Ditanyakan"

PANDUAN FORMAT & SEO:
- Format Markdown: gunakan ## untuk heading utama, ### untuk sub-heading, **bold** untuk keyword penting, bullet list untuk tips. JANGAN tulis judul artikel sebagai heading # di awal konten
- Panjang: 500-700 kata
- Mulai dengan hook dari skenario nyata atau pertanyaan yang sering ditanyakan — jangan definisi umum dulu
- Sisipkan keyword utama dan variasinya secara natural (keyword density ~1-2%), termasuk "Madiun"/"Jawa Timur" secara natural
- Heading harus mengandung keyword target; paragraf pendek (3-4 kalimat)
- Akhiri dengan call-to-action yang spesifik ke topik artikel untuk menghubungi LACOS Indonesia (WA/konsultasi)

OUTPUT FORMAT (wajib ikuti persis, JANGAN pakai format JSON):
Tulis persis dengan delimiter berikut, tanpa penjelasan tambahan sebelum/sesudahnya:

<<<JUDUL>>>
judul artikel natural, 40-90 karakter, menyapa dengan "Anda" kalau menyapa
<<<KATEGORI>>>
salah satu persis dari: ${KATEGORI_OTOMATIS.join(' | ')}
<<<RINGKASAN>>>
1-2 kalimat ringkasan untuk card artikel, maksimal 160 karakter
<<<META_TITLE>>>
kalimat judul natural max 60 karakter, BUKAN daftar keyword, BUKAN dipisah koma
<<<META_DESCRIPTION>>>
kalimat deskripsi natural 1-2 kalimat max 160 karakter, BUKAN daftar keyword, BUKAN dipisah koma
<<<KEYWORD_UTAMA>>>
1 keyword utama yang ditarget
<<<KONTEN>>>
isi artikel markdown lengkap, boleh multi-paragraf dan multi-heading
<<<END>>>`;
}

const bersihBaris = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/^["'“”*#\s]+|["'“”*\s]+$/g, '');

export function bacaHasilAi(raw) {
  const parts = String(raw || '').trim().split(/<{3,}\s*([A-Z_]+)\s*>{3,}/);
  const map = {};
  for (let i = 1; i < parts.length; i += 2) map[parts[i].trim().toUpperCase()] = (parts[i + 1] || '').trim();
  let konten = map.KONTEN || '';
  // Judul sudah tampil di atas artikel — buang "# Judul" kalau AI tetap menulisnya.
  konten = konten.replace(/^#\s+[^\n]*\n+/, '').trim();
  const kategori = KATEGORI_OTOMATIS.find((k) => k.toLowerCase() === bersihBaris(map.KATEGORI).toLowerCase()) || 'Tips & Trik';
  const metaDesc = bersihBaris(map.META_DESCRIPTION).slice(0, 160);
  return {
    judul: bersihBaris(map.JUDUL),
    kategori,
    ringkasan: (bersihBaris(map.RINGKASAN) || metaDesc).slice(0, 200),
    meta_title: bersihBaris(map.META_TITLE).slice(0, 60),
    meta_description: metaDesc,
    keyword_utama: bersihBaris(map.KEYWORD_UTAMA),
    konten,
  };
}

// Penjaga mutu sebelum terbit tanpa ditinjau manusia. null = lolos.
export function periksaIsi(isi) {
  if (!isi.judul || isi.judul.length < 15 || isi.judul.length > 120) return 'judul kosong atau panjangnya tidak wajar';
  if (isi.konten.length < 1800) return 'konten terlalu pendek';
  if (!/^##\s/m.test(isi.konten)) return 'konten tanpa heading';
  if (/<<<|>>>/.test(isi.konten)) return 'delimiter tersisa di konten';
  if (/\b(kamu|gan|sob)\b/i.test(`${isi.judul}\n${isi.konten}`)) return 'menyapa pembaca selain "Anda"';
  return null;
}

async function callGroq(env, prompt, maxTokens) {
  if (!env.GROQ_API_KEY) return null;
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: JSON.stringify({ model: 'llama-3.3-70b-versatile', max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.choices?.[0]?.message?.content || null;
}

async function callAnthropic(env, prompt, maxTokens) {
  if (!env.ANTHROPIC_API_KEY) return null;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.content?.[0]?.text || null;
}

// Groq dulu, Anthropic cadangan — sama dengan /ai/generate-article. Error jaringan pada
// satu provider tidak menghentikan provider berikutnya.
async function panggilAiBawaan(env, prompt, maxTokens) {
  for (const fn of [callGroq, callAnthropic]) {
    try {
      const raw = await fn(env, prompt, maxTokens);
      if (raw) return raw;
    } catch (e) {
      console.warn('[auto-post] AI', e?.message || e);
    }
  }
  return null;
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

export async function runAutoPost({
  sbFetch,
  env,
  now = new Date(),
  kv = env.SESSIONS,
  bucket = env.MEDIA_BUCKET,
  panggilAi = panggilAiBawaan,
  acak = Math.random,
}) {
  const hasil = { posted: null, skipped: null, errors: [] };
  const ms = now.getTime();
  const kunci = `autopost:${tanggalWib(ms)}`;
  let status = { percobaan: 0 };
  try {
    if (jamWib(ms) < JAM_TERBIT) { hasil.skipped = 'belum jamnya'; return hasil; }
    if (!kv) { hasil.skipped = 'KV tidak tersedia'; return hasil; }
    status = await bacaStatus(kv, kunci);
    if (status.selesai) { hasil.skipped = 'sudah terbit'; return hasil; }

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
    if (status.percobaan >= MAKS_PERCOBAAN) { hasil.skipped = 'batas percobaan hari ini'; return hasil; }
    if (!env.GROQ_API_KEY && !env.ANTHROPIC_API_KEY) { hasil.skipped = 'tidak ada AI API key'; return hasil; }

    // Dicatat SEBELUM memanggil AI: putaran cron berikutnya (5 menit lagi) melihat percobaan ini.
    status = { ...status, percobaan: (status.percobaan || 0) + 1, galat: null, mulai: now.toISOString() };
    await tulisStatus(kv, kunci, status);

    const portofolio = await get('/portfolio?published=eq.true&select=judul,deskripsi,kategori,foto_url,foto_urls');
    const r2PublicUrl = (env.R2_PUBLIC_URL || '').replace(/\/$/, '');
    const fotoR2 = await daftarFotoR2(bucket, r2PublicUrl);
    const sampulTerpakai = new Set(artikel.map((a) => a.foto_cover).filter(Boolean));
    const foto = pilihFoto({ portofolio, fotoR2, sampulTerpakai, acak });
    if (!foto) throw new Error('Tidak ada foto di Portofolio atau Media Library');

    const raw = await panggilAi(env, buatPrompt({ foto, judulLama: artikel.map((a) => a.judul).filter(Boolean) }), 3000);
    if (!raw) throw new Error('Semua AI provider tidak tersedia');
    const isi = bacaHasilAi(raw);
    const masalah = periksaIsi(isi);
    if (masalah) throw new Error(`Hasil AI ditolak: ${masalah}`);

    const slug = slugUnik(isi.judul, new Set(artikel.map((a) => a.slug)));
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
    hasil.posted = { id: baru.id || null, slug, judul: isi.judul, foto_cover: foto.url, kategori: isi.kategori };
    status = { ...status, selesai: true, ...hasil.posted, terbit };
    // Kalau tulis ini gagal, penjaga `rencana` di atas mencegah artikel dobel.
    await tulisStatus(kv, kunci, status).catch((e) => console.warn('[auto-post] status', e?.message || e));
  } catch (e) {
    const pesan = e?.message || String(e);
    hasil.errors.push(pesan);
    console.warn('[auto-post]', pesan);
    if (kv && !hasil.posted) await tulisStatus(kv, kunci, { ...status, galat: pesan }).catch(() => {});
  }
  return hasil;
}
