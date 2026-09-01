#!/usr/bin/env node
/**
 * Penjaga migrasi DB — analisis statis, TANPA menyentuh database.
 *
 * KENAPA INI ADA: `supabase_migrations.schema_migrations` terbukti bisa
 * mencatat sukses untuk migrasi yang tidak pernah benar-benar jalan.
 * 20260825150000_create_tools_and_equipment_module merujuk `public.employees`
 * dan `public.users` — keduanya tidak pernah ada. Migrasinya gagal, riwayatnya
 * tercatat sukses, dan modul Perkakas rusak diam-diam di produksi sampai ada
 * yang kebetulan menemukannya lewat error yang sama sekali tidak berhubungan.
 *
 * Nama tabel yang salah bisa dibuktikan salah tanpa database: cukup baca
 * seluruh riwayat migrasi dan tanyakan "tabel ini pernah dibuat atau tidak?".
 *
 * Yang TIDAK dijaga di sini, dan sengaja: apakah isi database sungguh cocok
 * dengan file-file ini. Itu butuh kredensial produksi dan gate terpisah.
 * Lihat CATATAN di bawah.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'supabase', 'migrations');
const BASELINE_PATH = path.join(__dirname, 'migration-gate-baseline.json');

// Skema di luar `public` dikelola Supabase/Postgres sendiri, bukan oleh repo ini.
const SKEMA_EKSTERNAL = ['auth', 'storage', 'extensions', 'realtime', 'graphql', 'vault', 'cron', 'net', 'pgsodium', 'information_schema', 'pg_catalog'];

// ── util ──────────────────────────────────────────────────────────────────

/**
 * Buang komentar dan literal string sebelum dipindai.
 * Tanpa ini, kata "REFERENCES" di dalam komentar penjelasan ikut terbaca
 * sebagai foreign key — persis jenis false positive yang membuat orang
 * berhenti mempercayai penjaga otomatis.
 */
function bersihkan(sql) {
  let out = '';
  // peta[j] = indeks di sumber asli untuk karakter ke-j hasil bersihan.
  // Tanpa ini nomor baris yang dilaporkan meleset, dan penunjuk yang meleset
  // lebih buruk daripada tidak ada penunjuk sama sekali.
  const peta = [];
  let i = 0;
  while (i < sql.length) {
    const dua = sql.slice(i, i + 2);
    if (dua === '--') {
      const akhir = sql.indexOf('\n', i);
      out += ' '; peta.push(i);
      i = akhir === -1 ? sql.length : akhir;
    } else if (dua === '/*') {
      const akhir = sql.indexOf('*/', i + 2);
      out += ' '; peta.push(i);
      i = akhir === -1 ? sql.length : akhir + 2;
    } else if (sql[i] === "'") {
      const akhir = sql.indexOf("'", i + 1);
      out += " '' "; for (let k = 0; k < 4; k++) peta.push(i);
      i = akhir === -1 ? sql.length : akhir + 1;
    } else if (sql.slice(i, i + 2) === '$$') {
      // Body fungsi / blok DO. Isinya tetap dipindai — di situlah banyak
      // CREATE TABLE dan REFERENCES bersembunyi.
      out += ' '; peta.push(i);
      i += 2;
    } else {
      out += sql[i]; peta.push(i);
      i += 1;
    }
  }
  return { teks: out, peta };
}

function normalkan(nama) {
  const bersih = nama.replace(/"/g, '').trim().toLowerCase();
  const bagian = bersih.split('.');
  if (bagian.length === 1) return { skema: 'public', tabel: bagian[0], penuh: `public.${bagian[0]}` };
  return { skema: bagian[0], tabel: bagian[1], penuh: `${bagian[0]}.${bagian[1]}` };
}

function eksternal(ref) {
  return SKEMA_EKSTERNAL.includes(ref.skema);
}

// ── pemindaian ────────────────────────────────────────────────────────────

const RE_CREATE_TABLE = /\bCREATE\s+(?:UNLOGGED\s+|TEMP\s+|TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_."]+)/gi;
const RE_CREATE_VIEW = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_."]+)/gi;
const RE_RENAME_TO = /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([a-zA-Z0-9_."]+)\s+RENAME\s+TO\s+([a-zA-Z0-9_."]+)/gi;
const RE_DROP_TABLE = /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-zA-Z0-9_."]+)/gi;
const RE_REFERENCES = /\bREFERENCES\s+([a-zA-Z0-9_."]+)\s*(?:\(|\s)/gi;
const RE_ALTER_TABLE = /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([a-zA-Z0-9_."]+)/gi;

function cocok(re, sql) {
  re.lastIndex = 0;
  const hasil = [];
  let m;
  while ((m = re.exec(sql))) hasil.push(m);
  return hasil;
}

function main() {
  if (!fs.existsSync(DIR)) {
    console.error(`[migration-gate] Direktori tidak ada: ${DIR}`);
    process.exit(1);
  }

  const berkas = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
  if (!berkas.length) {
    console.error('[migration-gate] Tidak ada file migrasi.');
    process.exit(1);
  }

  const baseline = fs.existsSync(BASELINE_PATH)
    ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
    : { tabel_pra_riwayat: [], dikecualikan: {} };

  // Tabel yang sudah ada sebelum riwayat migrasi dimulai (dibuat manual di
  // dashboard Supabase pada masa awal proyek). Bukan kelonggaran — ini fakta
  // sejarah yang tidak bisa dibuktikan dari file mana pun.
  const adaTabel = new Set(baseline.tabel_pra_riwayat.map((t) => normalkan(t).penuh));

  const galat = [];
  const catat = (berkasNama, baris, pesan) => galat.push({ berkas: berkasNama, baris, pesan });

  // Nomor baris dihitung dari sumber asli, bukan hasil bersihkan(), supaya
  // penunjuknya bisa dipakai orang.
  const barisDari = (sumber, indeks) => sumber.slice(0, indeks).split('\n').length;

  for (const nama of berkas) {
    const mentah = fs.readFileSync(path.join(DIR, nama), 'utf8');
    const { teks: sql, peta } = bersihkan(mentah);
    const kecuali = new Set(baseline.dikecualikan[nama] || []);

    // Tabel yang dibuat file ini terdaftar LEBIH DULU, supaya FK ke tabel yang
    // dibuat di file yang sama tidak dianggap menggantung.
    for (const m of cocok(RE_CREATE_TABLE, sql)) adaTabel.add(normalkan(m[1]).penuh);
    for (const m of cocok(RE_CREATE_VIEW, sql)) adaTabel.add(normalkan(m[1]).penuh);
    for (const m of cocok(RE_RENAME_TO, sql)) {
      const dari = normalkan(m[1]);
      const ke = normalkan(m[2]);
      adaTabel.add(ke.skema === 'public' && !m[2].includes('.') ? `${dari.skema}.${ke.tabel}` : ke.penuh);
    }

    // ── Penjaga 1: REFERENCES ke tabel yang tidak pernah ada ──
    //
    // Inilah yang gagal ditangkap siapa pun pada migrasi tools, dan yang
    // membuat modul Perkakas rusak diam-diam berminggu-minggu.
    for (const m of cocok(RE_REFERENCES, sql)) {
      const ref = normalkan(m[1]);
      if (eksternal(ref) || adaTabel.has(ref.penuh) || kecuali.has(ref.penuh)) continue;
      catat(nama, barisDari(mentah, peta[m.index] ?? 0),
        `foreign key menunjuk "${ref.penuh}" yang tidak pernah dibuat migrasi mana pun.`);
    }

    // ── Penjaga 2: ALTER TABLE pada tabel yang tidak pernah ada ──
    for (const m of cocok(RE_ALTER_TABLE, sql)) {
      const ref = normalkan(m[1]);
      if (eksternal(ref) || adaTabel.has(ref.penuh) || kecuali.has(ref.penuh)) continue;
      catat(nama, barisDari(mentah, peta[m.index] ?? 0),
        `ALTER TABLE pada "${ref.penuh}" yang tidak pernah dibuat migrasi mana pun.`);
    }

    for (const m of cocok(RE_DROP_TABLE, sql)) adaTabel.delete(normalkan(m[1]).penuh);
  }

  // ── Penjaga 3: penamaan & urutan ──
  //
  // Dua migrasi dengan timestamp sama = urutan penerapannya ditentukan
  // kebetulan pengurutan nama file. Itu bukan urutan yang dipilih siapa pun.
  const stempel = new Map();
  for (const nama of berkas) {
    const m = nama.match(/^(\d{14})_[a-z0-9_]+\.sql$/);
    if (!m) {
      catat(nama, 1, 'nama file tidak mengikuti pola <14 digit>_<snake_case>.sql');
      continue;
    }
    if (stempel.has(m[1])) {
      catat(nama, 1, `timestamp ${m[1]} bentrok dengan ${stempel.get(m[1])} — urutan penerapannya jadi tidak ditentukan.`);
    }
    stempel.set(m[1], nama);
  }

  // ── Laporan ──
  if (!galat.length) {
    console.log(`[migration-gate] ${berkas.length} migrasi diperiksa. Bersih.`);
    return;
  }

  console.error(`\n[migration-gate] ${galat.length} masalah pada ${berkas.length} migrasi:\n`);
  for (const g of galat) {
    console.error(`  supabase/migrations/${g.berkas}:${g.baris}`);
    console.error(`    ${g.pesan}`);
    if (process.env.GITHUB_ACTIONS) {
      console.error(`::error file=supabase/migrations/${g.berkas},line=${g.baris}::${g.pesan}`);
    }
  }
  console.error(`
SARAN
  Nama tabel salah ketik → perbaiki nama tabelnya. Yang benar di proyek ini
  antara lain: employee_profiles (bukan employees), app_users (bukan users).

  Tabel memang dibuat di luar riwayat migrasi (masa awal proyek, lewat
  dashboard) → daftarkan di scripts/migration-gate-baseline.json pada
  "tabel_pra_riwayat". Pikirkan dua kali: kalau tabelnya bisa dibuat ulang
  lewat migrasi, itu jauh lebih baik daripada dikecualikan.
`);
  process.exit(1);
}

main();

/*
CATATAN — apa yang gate ini TIDAK buktikan.

Ini analisis statis. Ia membuktikan file-file migrasi konsisten satu sama lain,
BUKAN bahwa database produksi sungguh mencerminkannya. Migrasi yang tercatat
sukses padahal tidak pernah jalan tetap tidak terlihat dari sini kalau isinya
sendiri masuk akal.

Untuk itu perlu gate kedua yang menyambung ke database dan membandingkan objek
nyata dengan yang dijanjikan file. Gate itu butuh kredensial dan keputusan
tersendiri, jadi sengaja tidak dicampur ke sini.
*/
