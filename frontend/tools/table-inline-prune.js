#!/usr/bin/env node
/**
 * PANGKAS style= INLINE PADA TABEL YANG CUMA MENGULANG BASE
 * ========================================================
 *
 *   node frontend/tools/table-inline-prune.js <file...>            # pratinjau
 *   node frontend/tools/table-inline-prune.js --tulis <file...>    # terapkan
 *
 * `_core.css` sudah punya komponen tabel sejak lama — selektor elemen
 * telanjang `table`, `thead th`, `tbody td`. Sebagian besar style inline di
 * tabel ternyata cuma MENULIS ULANG nilai yang sudah dijamin base itu
 * (`font-weight:700` pada th, `width:100%` pada table, dst). Itu bukan
 * override; itu kebisingan. Menghapusnya tidak mengubah apa pun.
 *
 * BEDA DENGAN inline-to-utility.js: di sana deklarasi DIPINDAH ke kelas, di
 * sini deklarasi DIBUANG karena sudah ada yang menanganinya.
 *
 * ── Kenapa tidak semua yang "sama nilainya" boleh dibuang ────────
 *
 * Style inline juga memblokir aturan state. Kalau nilainya kebetulan sama
 * dengan base, inline itu tetap MELAKUKAN sesuatu: ia menahan :hover dan
 * :last-child. Membuangnya melepas tahanan itu.
 *
 *   tbody tr:hover td      { background; color }   -> jangan buang color/
 *                                                     background pada td
 *   tbody tr:last-child td { border-bottom: none } -> jangan buang
 *                                                     border-bottom pada td
 *   thead th.sortable:hover,
 *   thead th.sort-asc/desc { color }               -> jangan buang color
 *                                                     pada th
 *
 * Ini bukan kehati-hatian teoretis: `border-bottom:1px solid var(--border)`
 * inline pada td membuat baris TERAKHIR punya garis, padahal base sengaja
 * menghapusnya. Nilainya sama, hasilnya beda.
 *
 * ── Batas ancestry ───────────────────────────────────────────────
 *
 * `thead th` cuma berlaku di dalam <thead>, `tbody td` cuma di dalam <tbody>.
 * Tool ini melacaknya secara tekstual, dan potongan markup di sini memang
 * sering terpisah — baris dibangun di `.map()` lalu disambung ke <tbody>
 * yang ada di file lain.
 *
 * Untuk `td` itu tidak jadi masalah: parser HTML MENYISIPKAN <tbody> sendiri
 * untuk setiap <tr> yang tidak berada di dalam <thead>/<tfoot>. Jadi `tbody
 * td` pasti kena, kecuali td-nya memang di dalam thead/tfoot — dan itu bisa
 * dilihat secara tekstual. Default `td` = di dalam tbody.
 *
 * Untuk `th` tidak ada jaminan seperti itu: <th> di dalam tbody sama sekali
 * TIDAK dapat base. Jadi th yang seksinya tak terlihat DILEWATI, bukan
 * ditebak.
 */

'use strict';
const fs = require('fs');

/** Nilai base dari _core.css. Disalin manual — kalau base berubah, angka di
 *  sini ikut diubah. Sengaja tidak diparse otomatis: yang bikin pemangkasan
 *  ini aman adalah keputusan sadar tentang aturan state di bawah, bukan
 *  kecocokan nilai semata. */
const BASE = {
  table: { 'width': '100%', 'border-collapse': 'collapse' },
  th: {
    'padding': '9px 13px', 'text-align': 'left', 'font-size': '10px',
    'font-weight': '700', 'letter-spacing': '0.6px',
    'text-transform': 'uppercase', 'color': 'var(--text3)',
    'border-bottom': '1px solid var(--border)', 'white-space': 'nowrap',
  },
  td: {
    'padding': '10px 13px', 'border-bottom': '1px solid var(--border)',
    'font-size': '12px', 'color': 'var(--text2)', 'vertical-align': 'middle',
  },
};

/** Properti yang nilainya sama dengan base TAPI tetap tidak boleh dibuang,
 *  karena inline-nya menahan aturan state. Lihat penjelasan di atas.
 *
 *  `color` pada td dan `border-bottom` pada td ditahan SELALU: aturan
 *  `tbody tr:hover td` dan `tbody tr:last-child td` berlaku di semua tabel.
 *
 *  `color` pada th cuma ditahan kalau tabelnya benar-benar bisa disortir —
 *  satu-satunya lawannya adalah `thead th.sortable:hover` dan
 *  `thead th.sort-asc/.sort-desc`. Di file yang tidak pernah menyinggung
 *  kelas-kelas itu, tahanan ini tidak ada gunanya. Lihat punyaSort(). */
const TAHAN_STATE = { td: ['color', 'background', 'border-bottom'], th: [], table: [] };

/** Apakah file ini punya tabel yang bisa disortir? Kalau ya, `color` pada th
 *  ikut ditahan. Dicek per FILE, bukan diasumsikan: kelas sort dipasang
 *  runtime lewat classList, jadi tidak selalu terlihat di tag-nya. */
const punyaSort = src => /sort-asc|sort-desc|['"`\s]sortable['"`\s]/.test(src);

/** Seksi yang harus membungkus elemen supaya aturan base berlaku. */
const BUTUH = { th: 'thead', td: 'tbody', table: null };

/** Seksi yang, kalau elemennya ada di dalamnya, membatalkan base. Dipakai
 *  untuk td: ia dianggap di dalam tbody KECUALI terlihat di thead/tfoot. */
const BATAL = { td: ['thead', 'tfoot'] };

/** `var(--fs-12)` dan `12px` adalah nilai yang sama; `.6px` dan `0.6px` juga. */
const nv = v => v.trim()
  .replace(/var\(--fs-(\d+)(?:-(\d))?\)/, (_, a, b) => a + (b ? '.' + b : '') + 'px')
  .replace(/(^|\s)\.(\d)/g, '$10.$2')
  .replace(/\s+/g, ' ')
  .toLowerCase();

function proses(src) {
  const stat = { pangkas: 0, hapusAtribut: 0, lewatSeksi: 0 };
  const tahanTh = punyaSort(src) ? ['color'] : [];
  // Kedalaman seksi ditelusuri sambil berjalan; regex-nya sama-sama tag,
  // jadi satu lintasan cukup.
  let dalam = { thead: 0, tbody: 0, tfoot: 0 };

  const out = src.replace(/<\/?(table|thead|tbody|tfoot|tr|th|td)\b([^<>]*?)>/g, (tag, nama, attr) => {
    if (tag.startsWith('</')) {
      if (nama in dalam) dalam[nama] = Math.max(0, dalam[nama] - 1);
      return tag;
    }
    if (nama in dalam) { dalam[nama]++; return tag; }
    if (!(nama in BASE)) return tag;

    const ms = attr.match(/\sstyle="([^"]*)"/);
    if (!ms || ms[1].includes('${')) return tag;

    const batal = BATAL[nama];
    if (batal) {
      if (batal.some(s => dalam[s])) { stat.lewatSeksi++; return tag; }
    } else {
      const perlu = BUTUH[nama];
      if (perlu && !dalam[perlu]) { stat.lewatSeksi++; return tag; }
    }

    const tahan = nama === 'th' ? tahanTh : TAHAN_STATE[nama];
    const simpan = [];
    let dibuang = 0;
    for (const d of ms[1].split(';')) {
      const i = d.indexOf(':');
      if (i < 0) { if (d.trim()) simpan.push(d.trim()); continue; }
      const p = d.slice(0, i).trim().toLowerCase();
      const v = d.slice(i + 1);
      const redundan = BASE[nama][p] !== undefined && nv(BASE[nama][p]) === nv(v)
        && !tahan.includes(p);
      if (redundan) dibuang++;
      else simpan.push(p + ':' + v.trim());
    }
    if (!dibuang) return tag;

    stat.pangkas += dibuang;
    if (!simpan.length) { stat.hapusAtribut++; return tag.replace(ms[0], ''); }
    return tag.replace(ms[0], ` style="${simpan.join(';')}"`);
  });

  return { out, stat };
}

const args = process.argv.slice(2);
const tulis = args.includes('--tulis');
const files = args.filter(a => !a.startsWith('--'));
if (!files.length) { console.error('Sebutkan minimal satu file. Tambahkan --tulis untuk menerapkan.'); process.exit(1); }

const total = { pangkas: 0, hapusAtribut: 0, lewatSeksi: 0 };
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const { out, stat } = proses(src);
  for (const k of Object.keys(total)) total[k] += stat[k];
  if (stat.pangkas || stat.lewatSeksi) {
    console.log(`${String(stat.pangkas).padStart(4)} deklarasi  ${String(stat.hapusAtribut).padStart(3)} atribut habis  ${String(stat.lewatSeksi).padStart(3)} dilewati  ${f}`);
  }
  if (tulis && stat.pangkas) fs.writeFileSync(f, out);
}
console.log(`\n${total.pangkas} deklarasi dipangkas, ${total.hapusAtribut} atribut style= habis, ${total.lewatSeksi} elemen dilewati (seksi tak pasti).`);
if (!tulis) console.log('Belum ditulis — pakai --tulis.');
