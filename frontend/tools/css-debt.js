#!/usr/bin/env node
/**
 * RATCHET UTANG CSS
 * =================
 * Menghitung metrik utang styling dan membandingkannya dengan anggaran di
 * css-debt-budget.json. Keluar dengan kode 1 kalau ada metrik yang NAIK.
 *
 *   node frontend/tools/css-debt.js            # periksa
 *   node frontend/tools/css-debt.js --update   # tulis angka sekarang jadi anggaran baru
 *
 * Kenapa ada: migrasi ~3.000 inline style bukan pekerjaan sekali jalan. Yang
 * realistis adalah memastikan angkanya tidak bertambah, lalu menurunkannya
 * sambil merapikan modul satu per satu. Tanpa ini, tiap modul baru menambah
 * utang lebih cepat daripada yang dilunasi.
 *
 * Angka di sini SENGAJA kasar (regex, bukan parser). Nilainya ada pada trennya,
 * bukan ketepatan absolutnya — yang penting cara hitungnya konsisten.
 * Tanpa dependensi: frontend belum punya package.json.
 */

'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');            // frontend/
const BUDGET = path.join(__dirname, 'css-debt-budget.json');

/** Kumpulkan file .js di modules/ (tools/ sengaja TIDAK dihitung — itu perkakas,
 *  bukan kode produk, dan fixture memang berisi markup contoh). */
function jsModules(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) jsModules(p, acc);
    else if (e.name.endsWith('.js')) acc.push(p);
  }
  return acc;
}

const read = f => fs.readFileSync(f, 'utf8');
const count = (s, re) => (s.match(re) || []).length;

/** HANYA pdf-template-defaults.js. Isinya HTML yang dirender html2canvas lalu jadi gambar
 *  di dalam PDF, DAN disimpan di database sebagai template yang bisa diedit
 *  user, DAN dipratinjau di iframe blob (yang tidak memuat app.css sama
 *  sekali). Di ketiga jalur itu style inline adalah jawaban yang BENAR —
 *  dokumen harus berdiri sendiri dan tampilannya tidak boleh ikut berubah
 *  saat tema aplikasi diganti.
 *
 *  Menghitungnya sebagai utang bukan cuma salah, tapi berbahaya: tekanan
 *  angka ini yang membuat `var(--r-sm)` / `var(--shadow-lg)` sempat masuk ke
 *  template — token yang tidak resolve di pratinjau iframe. Metrik
 *  'var-di-template-pdf' di bawah menjaga arah sebaliknya.
 *
 *  Sengaja SATU file, bukan pola `pdf-*`. pdf-visual-designer / -manager /
 *  -render-engine adalah layar aplikasi biasa (modal, toolbar, daftar
 *  template) — inline style di sana utang seperti yang lain. Yang
 *  dikecualikan cuma ISI dokumennya. */
const adalahTemplatePdf = f => path.basename(f) === 'pdf-template-defaults.js';

/** Style inline yang nilainya dihitung saat runtime (`left:${x}px`,
 *  `background:${warna}`) TIDAK bisa jadi kelas — datanya beda per elemen.
 *  Itu bukan utang, itu memang cara kerjanya. Menghitungnya cuma membuat
 *  ratchet memblokir fitur baru yang sah. */
const adalahDinamis = v => v.includes('${');

function inlineStatis(src) {
  let n = 0;
  for (const m of src.matchAll(/style="([^"]*)"/g)) if (!adalahDinamis(m[1])) n++;
  return n;
}

/** Buang komentar CSS sebelum menghitung. Tanpa ini, kata "@media" atau
 *  "!important" yang kebetulan ditulis di dalam komentar ikut terhitung —
 *  pernah terjadi dan memicu kegagalan palsu. */
const tanpaKomentar = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Hitung !important yang berada di dalam blok @media ber-`max-width`.
 *
 *  Ini metrik yang paling langsung menunjuk polanya, bukan cuma akibatnya.
 *  Menulis desktop-first berarti menimpa aturan dasar di dalam blok
 *  `max-width`, dan di situlah refleks menambahkan !important muncul — sering
 *  kali tanpa ada yang perlu dikalahkan, karena blok @media berada di akhir
 *  file dan urutan cascade sudah menyelesaikannya.
 *
 *  Diukur dengan melacak kedalaman kurung, bukan regex per baris: blok @media
 *  bisa bersarang dan satu baris bisa memuat beberapa kurung. Versi kasar
 *  yang cuma melihat baris memberi angka yang salah — sudah dicoba. */
function importantDiMaxWidth(css) {
  let n = 0;
  const tumpukan = [];          // true = blok @media ini punya max-width
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '@' && css.startsWith('@media', i)) {
      const buka = css.indexOf('{', i);
      if (buka === -1) break;
      tumpukan.push({ media: true, maxWidth: /max-width/.test(css.slice(i, buka)) });
      i = buka + 1;
      continue;
    }
    if (c === '{') { tumpukan.push({ media: false, maxWidth: false }); i++; continue; }
    if (c === '}') { tumpukan.pop(); i++; continue; }
    if (c === '!' && css.startsWith('!important', i)) {
      if (tumpukan.some(t => t.media && t.maxWidth)) n++;
      i += 10;
      continue;
    }
    i++;
  }
  return n;
}

/** Rujukan `var(--x)` TANPA fallback ke custom property yang tidak pernah
 *  dideklarasikan di mana pun. Browser menganggap deklarasinya tidak sah saat
 *  nilai dihitung: `color` jatuh ke warna warisan, `background` jadi
 *  transparan — tanpa error di console. Pernah ada 66 rujukan seperti ini
 *  (`--green`, `--err`, `--surface`, `--orange`, …), semuanya diam-diam rusak.
 *
 *  Yang dihitung "terdefinisi": deklarasi `--nama:` di styles/, index.html,
 *  dan modules/ (termasuk `setProperty('--nama'`). Rujukan dengan fallback
 *  (`var(--x, #fff)`) dan nama dinamis (`var(--${...})`) dilewati. Komentar
 *  dibuang dulu supaya contoh di dokumentasi tidak ikut terhitung. */
function varTakTerdefinisi(sumber) {
  const bersih = sumber.map(s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));
  const terdefinisi = new Set();
  for (const s of bersih) {
    for (const m of s.matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)) terdefinisi.add(m[1]);
    for (const m of s.matchAll(/setProperty\(\s*['"`](--[A-Za-z0-9_-]+)/g)) terdefinisi.add(m[1]);
  }
  const hantu = {};
  for (const s of bersih) {
    for (const m of s.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g)) {
      if (!terdefinisi.has(m[1])) hantu[m[1]] = (hantu[m[1]] || 0) + 1;
    }
  }
  return hantu;
}

let HANTU = {};

function ukur() {
  const indexHtml = read(path.join(ROOT, 'index.html'));
  // Diukur dari HASIL BUILD, bukan styles/. Di sumber, breakpoint ditulis
  // sebagai @custom-media (@media (--sampai-hp)) sehingga lebar px-nya tak
  // terlihat — menghitung dari sana akan melaporkan penurunan palsu.
  // assets/app.css juga yang benar-benar dikirim ke browser.
  // Konsekuensinya: jalankan `npm run css` sebelum memeriksa.
  const appCss = tanpaKomentar(read(path.join(ROOT, 'assets', 'app.css')));
  const modul = jsModules(path.join(ROOT, 'modules'));
  const jsSrc = modul.filter(f => !adalahTemplatePdf(f)).map(read).join('\n');
  const pdfSrc = modul.filter(adalahTemplatePdf).map(read).join('\n');

  // Yang dibatasi adalah jumlah AMBANG dalam skala, bukan jumlah kondisi.
  // `max-width: 900px` dan `min-width: 900.01px` adalah satu ambang yang sama
  // dilihat dari dua arah — pasangan yang justru WAJIB ada kalau komponen
  // ditulis mobile-first. Karena itu nilainya dibulatkan lalu di-dedupe:
  // menambah pasangan min-width tidak dihitung sebagai utang baru, sementara
  // memperkenalkan ambang yang benar-benar baru tetap ketahuan.
  const kondisi = appCss.match(/@media[^{]+/g) || [];
  const ambang = new Set();
  for (const k of kondisi) {
    for (const m of k.matchAll(/(?:min|max)-width:\s*([\d.]+)px/g)) {
      ambang.add(Math.round(parseFloat(m[1])));
    }
  }

  // CATATAN: jumlah blok @media SENGAJA tidak dijadikan metrik. Menulis
  // mobile-first menambah blok (base + satu blok min-width per tingkat), dan
  // menaruh aturan mobile di dekat komponennya juga menambah blok. Keduanya
  // arah yang kita tuju, jadi menghitungnya sebagai utang malah menghukum
  // perbaikan.
  return {
    'inline-style-html': inlineStatis(indexHtml),
    'inline-style-js': inlineStatis(jsSrc),
    'important-css': count(appCss, /!important/g),
    // Sub-himpunan 'important-css' yang paling menunjuk sebabnya. Sengaja
    // dihitung terpisah supaya pesan gagalnya bisa spesifik: bukan "angka
    // naik", tapi "kamu menimpa di blok max-width".
    'important-di-max-width': importantDiMaxWidth(appCss),
    'breakpoint-ambang': ambang.size,
    // Bukan utang CSS — pagar arah sebaliknya. Template PDF harus berdiri
    // sendiri, jadi var() di sana justru yang tidak boleh bertambah.
    'var-di-template-pdf': count(pdfSrc, /var\(--/g),
    // Anggaran 0 dan harus tetap 0 — tiap rujukan di sini adalah bug tampilan.
    'var-tak-terdefinisi': Object.values(HANTU = varTakTerdefinisi([
      ...fs.readdirSync(path.join(ROOT, 'styles')).filter(f => f.endsWith('.css'))
        .map(f => read(path.join(ROOT, 'styles', f))),
      indexHtml, ...modul.map(read),
    ])).reduce((a, n) => a + n, 0),
  };
}

const LABEL = {
  'inline-style-html': 'inline style di index.html',
  'inline-style-js': 'inline style di modules/**.js',
  'important-css': '!important di app.css',
  'important-di-max-width': '  — di antaranya, di blok max-width',
  'breakpoint-ambang': 'ambang breakpoint (min/max digabung)',
  'var-di-template-pdf': 'var() di template PDF',
  'var-tak-terdefinisi': 'var(--x) ke token yang tak ada',
};

const sekarang = ukur();

if (process.argv.includes('--update')) {
  fs.writeFileSync(BUDGET, JSON.stringify({
    catatan: 'Anggaran utang CSS. Angka hanya boleh TURUN. Perbarui dengan: node frontend/tools/css-debt.js --update',
    diperbarui: new Date().toISOString().slice(0, 10),
    anggaran: sekarang,
  }, null, 2) + '\n');
  console.log('Anggaran diperbarui:');
  for (const k of Object.keys(sekarang)) console.log(`  ${LABEL[k].padEnd(34)} ${sekarang[k]}`);
  process.exit(0);
}

if (!fs.existsSync(BUDGET)) {
  console.error('css-debt-budget.json belum ada. Jalankan dengan --update untuk membuatnya.');
  process.exit(1);
}

const { anggaran } = JSON.parse(read(BUDGET));
const naik = [], turun = [];

for (const k of Object.keys(sekarang)) {
  const batas = anggaran[k];
  if (batas === undefined) { naik.push([k, '(baru)', sekarang[k]]); continue; }
  if (sekarang[k] > batas) naik.push([k, batas, sekarang[k]]);
  else if (sekarang[k] < batas) turun.push([k, batas, sekarang[k]]);
}

console.log('Utang CSS:');
for (const k of Object.keys(sekarang)) {
  const batas = anggaran[k];
  const tanda = sekarang[k] > batas ? 'NAIK' : sekarang[k] < batas ? 'turun' : 'tetap';
  console.log(`  ${LABEL[k].padEnd(34)} ${String(sekarang[k]).padStart(5)}  (anggaran ${batas}, ${tanda})`);
}

if (turun.length) {
  console.log('\nAda metrik yang turun — kencangkan anggarannya:');
  console.log('  node frontend/tools/css-debt.js --update');
}

/** Pesan gagal adalah SATU-SATUNYA dokumentasi yang terbaca tepat saat
 *  kesalahannya dibuat. Karena itu ia menjelaskan cara memperbaiki, bukan
 *  cuma melaporkan angka — CLAUDE.md sudah memuat aturan mobile-first jauh
 *  sebelum 41 !important itu masuk, dan itu tidak menolong siapa pun. */
const SARAN = {
  'important-di-max-width': [
    'Ini pola desktop-first: aturan dasarnya berbentuk desktop, lalu ditimpa di',
    'blok max-width. Sebelum menambah !important, PERIKSA dulu apakah perlu —',
    'blok @media ada di AKHIR app.css, jadi pada spesifisitas yang sama urutan',
    'cascade sudah memenangkannya tanpa !important. Terukur: dari 41 !important',
    'yang pernah masuk lewat pola ini, 38 tidak mengalahkan apa pun.',
    '',
    'Yang benar: tulis keadaan HP sebagai aturan DASAR, lalu tingkatkan ke atas',
    'dengan @media (--dari-tablet) / (--dari-desktop).',
    '',
    'Kalau !important benar-benar perlu, biasanya lawannya atribut style= di',
    'markup — dan yang harus dihapus atributnya, bukan ditambah !important.',
  ],
  'important-css': [
    'Lihat catatan important-di-max-width di atas kalau tambahannya ada di blok',
    'max-width. Kalau di luar itu: lawannya hampir selalu atribut style= inline.',
  ],
  'inline-style-html': ['Pakai kelas di styles/, bukan atribut style=.'],
  'inline-style-js': [
    'Pakai kelas di styles/, bukan atribut style=. Untuk pola berulang ada',
    'lapisan utility: node frontend/tools/inline-to-utility.js --tulis <file>',
  ],
  'var-di-template-pdf': [
    'Template PDF harus berdiri sendiri: dirender html2canvas, disimpan di DB,',
    'dan dipratinjau di iframe blob yang TIDAK memuat app.css. var() tidak',
    'resolve di sana. Tulis nilainya literal.',
  ],
  'var-tak-terdefinisi': [
    'Token yang dirujuk tidak pernah dideklarasikan — browser diam-diam membuang',
    'deklarasinya. Pakai token yang ADA (daftarnya di :root, styles/_core.css):',
    '--success bukan --green, --info bukan --blue, --danger bukan --err,',
    '--warning bukan --orange, --card2 bukan --surface, --accent bukan --acc.',
  ],
  'breakpoint-ambang': [
    'Pakai ambang yang sudah ada di styles/_media.css. Kalau memang butuh yang',
    'baru, pasangkan min/max dengan epsilon >= 0.02px.',
  ],
};

if (naik.length) {
  console.error('\nGAGAL — utang CSS bertambah:');
  for (const [k, batas, kini] of naik) console.error(`  ${(LABEL[k] || k).trim()}: ${batas} -> ${kini}`);
  if (naik.some(([k]) => k === 'var-tak-terdefinisi')) {
    console.error('  token hantu: ' + Object.entries(HANTU).map(([n, c]) => `${n} (${c}x)`).join(', '));
  }
  const terlihat = new Set();
  for (const [k] of naik) {
    for (const baris of (SARAN[k] || [])) {
      if (baris && terlihat.has(baris)) continue;
      terlihat.add(baris);
      console.error(baris ? '  ' + baris : '');
    }
    console.error('');
  }
  console.error('Kalau penambahan ini memang disengaja dan tak terhindarkan, perbarui');
  console.error('anggaran secara eksplisit: node frontend/tools/css-debt.js --update');
  process.exit(1);
}

console.log('\nOK — utang CSS tidak bertambah.');
