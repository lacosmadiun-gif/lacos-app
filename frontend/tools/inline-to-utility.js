#!/usr/bin/env node
/**
 * KODEMOD: style= inline  ->  kelas utility
 * ========================================
 *
 *   node frontend/tools/inline-to-utility.js <file...>            # pratinjau
 *   node frontend/tools/inline-to-utility.js --tulis <file...>    # terapkan
 *
 * Menghapus atribut `style=` HANYA kalau SETIAP deklarasi di dalamnya punya
 * padanan persis di styles/_utilities.css, lalu menempelkan kelasnya ke
 * `class=` elemen yang sama. Atribut yang cuma cocok sebagian dibiarkan utuh —
 * memecahnya jadi separuh kelas separuh inline membuat elemen lebih sulit
 * dibaca, bukan lebih mudah.
 *
 * KENAPA MEKANIS, BUKAN MANUAL
 * Setiap utility didefinisikan sebagai nilai yang PERSIS SAMA (lihat aturan 1
 * di _utilities.css), jadi penggantian ini menurut definisi tidak mengubah
 * apa pun yang dihitung browser. Itu yang membuatnya bisa dijalankan pada
 * ratusan elemen sekaligus dan dibuktikan nol-selisih oleh
 * tools/css-regression.html. Begitu ada satu utility yang nilainya
 * "dirapikan", jaminan itu hilang untuk SEMUA file.
 *
 * YANG TIDAK DISENTUH
 * - style dinamis (mengandung `${`) — nilainya data, bukan gaya
 * - deklarasi tanpa padanan utility
 * - file mana pun yang tidak disebut di argumen (sengaja per file, supaya
 *   diff-nya bisa benar-benar dibaca)
 * - tag yang mengandung `>` di dalam atribut (mis. arrow function di
 *   `onblur="...()=>{...}"`). Pencocokan tag di sini regex, bukan parser, jadi
 *   ia berhenti di `>` pertama. Akibatnya tag begitu DILEWATI — memang
 *   disengaja: melewatkan lebih baik daripada memotong atribut. Kalau nanti
 *   jumlahnya mengganggu, pindahkan handler-nya ke fungsi bernama.
 *
 * BUKAN JAMINAN NOL-SELISIH. Kodemod menjamin deklarasinya identik, bukan
 * bahwa hasil akhirnya identik: style inline mengalahkan segalanya, kelas
 * utility (spesifisitas 0,1,0) bisa dikalahkan aturan `#id ...` atau
 * `!important` yang sudah ada. Karena itu migrasi dilakukan PER FILE dan
 * diverifikasi, bukan disapu sekaligus. Lihat styles/README.md.
 */

'use strict';
const fs = require('fs');
const path = require('path');

const UTIL = path.resolve(__dirname, '..', 'styles', '_utilities.css');

/** Normalkan deklarasi supaya `color: var(--x)` dan `color:var(--x)` sama. */
const norm = d => d.trim().replace(/\s*:\s*/, ':').replace(/\s+/g, ' ').toLowerCase();

/** Baca _utilities.css jadi peta "deklarasi tergabung" -> nama kelas.
 *  Sumbernya file CSS itu sendiri, bukan daftar tersalin di sini — supaya
 *  menambah utility cukup di satu tempat dan tak bisa jadi tidak sinkron. */
function petaUtility() {
  const css = fs.readFileSync(UTIL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const peta = new Map();
  for (const m of css.matchAll(/\.(u-[a-z0-9]+)\s*\{([^}]*)\}/g)) {
    const kunci = m[2].split(';').map(norm).filter(Boolean).join(';');
    if (kunci) peta.set(kunci, m[1]);
  }
  return peta;
}

const PETA = petaUtility();

/** Cari kelas untuk satu deklarasi tunggal (mis. `font-size:12px`). */
const kelasTunggal = d => PETA.get(norm(d));

/** Utility gabungan seperti .u-ellipsis (3 deklarasi sekaligus): cocokkan
 *  sebagai himpunan bagian yang berurutan supaya `overflow:hidden;
 *  text-overflow:ellipsis;white-space:nowrap` tidak jadi tiga kelas terpisah
 *  yang salah satunya belum tentu ada. */
const GABUNGAN = [...PETA].filter(([k]) => k.includes(';'))
  .map(([k, v]) => [k.split(';'), v]);

function keKelas(styleValue) {
  let sisa = styleValue.split(';').map(norm).filter(Boolean);
  const kelas = [];

  for (const [decls, nama] of GABUNGAN) {
    if (decls.every(d => sisa.includes(d))) {
      kelas.push(nama);
      sisa = sisa.filter(d => !decls.includes(d));
    }
  }
  for (const d of sisa) {
    const k = kelasTunggal(d);
    if (!k) return null;            // ada yang tak punya padanan -> batal
    kelas.push(k);
  }
  return kelas.length ? kelas : null;
}

function prosesTag(tag) {
  const ms = tag.match(/\sstyle="([^"]*)"/);
  if (!ms || ms[1].includes('${')) return null;

  const kelas = keKelas(ms[1]);
  if (!kelas) return null;

  let hasil = tag.replace(ms[0], '');
  const mc = hasil.match(/\sclass="([^"]*)"/);
  if (mc) {
    const ada = mc[1].split(/\s+/).filter(Boolean);
    const tambah = kelas.filter(k => !ada.includes(k));
    if (!tambah.length) return hasil;
    hasil = hasil.replace(mc[0], ` class="${[...ada, ...tambah].join(' ')}"`);
  } else {
    // Sisipkan tepat setelah nama tag, tempat class biasanya ditulis.
    hasil = hasil.replace(/^<([a-zA-Z][a-zA-Z0-9]*)/, `<$1 class="${kelas.join(' ')}"`);
  }
  return hasil;
}

function proses(src) {
  let n = 0;
  const out = src.replace(/<[a-zA-Z][a-zA-Z0-9]*\b[^<>]*?>/g, tag => {
    const baru = prosesTag(tag);
    if (baru === null) return tag;
    n++;
    return baru;
  });
  return { out, n };
}

const args = process.argv.slice(2);
const tulis = args.includes('--tulis');
const files = args.filter(a => !a.startsWith('--'));

if (!files.length) {
  console.error('Sebutkan minimal satu file. Tambahkan --tulis untuk menerapkan.');
  process.exit(1);
}

let total = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const { out, n } = proses(src);
  total += n;
  console.log(`${String(n).padStart(4)}  ${f}`);
  if (tulis && n) fs.writeFileSync(f, out);
}
console.log(`\n${total} atribut style= ${tulis ? 'dipindah ke kelas utility' : 'BISA dipindah (belum ditulis — pakai --tulis)'}`);
