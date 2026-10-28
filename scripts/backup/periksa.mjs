#!/usr/bin/env node
// Pemeriksa backup database — dipakai .github/workflows/backup.yml dan pulihkan.yml.
//
// data.sql hasil `supabase db dump --data-only --use-copy` berisi satu blok COPY per tabel:
//
//   COPY "public"."orders" ("id", "nomor_order", ...) FROM stdin;
//   <satu baris teks per baris tabel>
//   \.
//
// Jumlah baris tiap blok = jumlah baris yang WAJIB ada sesudah dump itu dipulihkan. Jadi
// pemeriksaan pulih tidak butuh produksi dan tidak goyah oleh data yang bertambah sesudah
// dump. Satu-satunya perbandingan dengan produksi adalah keanggotaan tabel (cek-tabel):
// tabel produksi yang tidak punya blok COPY = dump tidak lengkap.
//
// Perintah:
//   ringkas <data.sql>                                  ringkasan untuk log & info.txt
//   sql-hitung <data.sql> [--hanya-public] [--checksum]  SQL penghitung → psql -At -F'|'
//   bandingkan <data.sql> <hasil.txt> [--hanya-public]  hasil SQL di DB pulihan vs dump
//   bandingkan-hasil <a.txt> <b.txt>                    dua hasil SQL harus identik
//   cek-tabel <data.sql> <tabel-produksi.txt>           tiap tabel produksi ikut di dump
//   saring-public <data.sql>                            data.sql tanpa skema selain public
//   saring-peran <roles.sql> <peran-tujuan.txt>         roles.sql tanpa peran bawaan Supabase
//
// Keluar 0 = cocok, 1 = ada yang tidak cocok, 2 = salah pakai / berkas rusak.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const IDENT = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)`;
const COPY_RE = new RegExp(String.raw`^COPY (${IDENT})\.(${IDENT})(?: \(.*\))? FROM stdin;$`);
const SETVAL_RE = new RegExp(String.raw`^SELECT pg_catalog\.setval\('(${IDENT})\.`);

const unquote = (id) => (id.startsWith('"') ? id.slice(1, -1).replace(/""/g, '"') : id);
const quote = (id) => `"${id.replace(/"/g, '""')}"`;
const literal = (s) => `'${s.replace(/'/g, "''")}'`;

/** Blok COPY di data.sql → Map 'skema.tabel' → { skema, tabel, ident, baris } (urutan dump). */
export function bacaCopy(teks) {
  const hasil = new Map();
  let aktif = null;
  for (const baris of teks.split('\n')) {
    if (aktif) {
      // Nilai "\." di data ditulis "\\." oleh pg_dump, jadi hanya baris "\." persis yang menutup blok.
      if (baris === '\\.') { hasil.set(aktif.kunci, aktif); aktif = null; } else aktif.baris++;
      continue;
    }
    const m = baris.match(COPY_RE);
    if (!m) continue;
    const skema = unquote(m[1]);
    const tabel = unquote(m[2]);
    aktif = { kunci: `${skema}.${tabel}`, skema, tabel, ident: `${quote(skema)}.${quote(tabel)}`, baris: 0 };
  }
  if (aktif) throw new Error(`blok COPY ${aktif.kunci} tidak ditutup — data.sql terpotong`);
  return hasil;
}

const hanyaPublic = (dump) => new Map([...dump].filter(([, t]) => t.skema === 'public'));

/** SQL satu kueri: satu baris 'kunci|nilai' per tabel, ditambah baris 'cek:*' (nilai '1' = lolos). */
export function sqlHitung(dump, { checksum = false } = {}) {
  const bagian = [...dump.values()].map((t) => (checksum
    ? `select ${literal(t.kunci)}, md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) from ${t.ident} x`
    : `select ${literal(t.kunci)}, count(*)::text from ${t.ident}`));
  // Buku besar harus seimbang — invarian akuntansi yang wajib tetap benar sesudah dipulihkan.
  if (dump.has('public.journal_lines')) {
    bagian.push(`select 'cek:jurnal_seimbang', (coalesce(sum(debit), 0) = coalesce(sum(kredit), 0))::int::text from "public"."journal_lines"`);
  }
  if (!bagian.length) throw new Error('tidak ada tabel untuk dihitung');
  return `${bagian.join('\nunion all\n')};\n`;
}

/** Keluaran `psql -At -F'|'` → Map kunci → nilai. */
export function bacaHasil(teks) {
  const hasil = new Map();
  for (const baris of teks.split('\n')) {
    if (!baris.trim()) continue;
    const i = baris.lastIndexOf('|');
    if (i < 0) throw new Error(`baris hasil tidak dikenal: ${baris}`);
    hasil.set(baris.slice(0, i), baris.slice(i + 1));
  }
  return hasil;
}

/** Jumlah baris DB pulihan vs blok COPY dump. Kembalian: daftar masalah (kosong = cocok). */
export function bandingkan(dump, hasil) {
  const masalah = [];
  for (const [kunci, t] of dump) {
    if (!hasil.has(kunci)) masalah.push(`${kunci}: tidak terhitung di DB pulihan`);
    else if (Number(hasil.get(kunci)) !== t.baris) masalah.push(`${kunci}: dump ${t.baris} baris, DB pulihan ${hasil.get(kunci)}`);
  }
  for (const [kunci, nilai] of hasil) {
    if (kunci.startsWith('cek:') && nilai !== '1') masalah.push(`${kunci.slice(4)} gagal`);
  }
  return masalah;
}

/** Dua keluaran SQL penghitung (mis. checksum sumber vs pulihan) harus sama persis. */
export function bandingkanHasil(a, b) {
  const masalah = [];
  for (const kunci of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(kunci) !== b.get(kunci)) masalah.push(`${kunci}: ${a.get(kunci) ?? '(tidak ada)'} ≠ ${b.get(kunci) ?? '(tidak ada)'}`);
  }
  return masalah;
}

/** Tabel produksi (satu 'skema.tabel' per baris) yang tidak punya blok COPY di dump. */
export function cekTabel(dump, daftarProduksi) {
  return daftarProduksi.split('\n').map((s) => s.trim()).filter(Boolean).filter((k) => !dump.has(k));
}

/**
 * data.sql tanpa data skema selain public (blok COPY & setval sequence-nya dibuang).
 * Dipakai uji pulih kalau pemulihan penuh gagal karena tabel auth/storage di Supabase lokal
 * (versi GoTrue/Storage bawaan CLI) berbeda kolom dengan produksi.
 */
export function saringPublic(teks) {
  const keluar = [];
  let buang = false;
  for (const baris of teks.split('\n')) {
    if (buang) { if (baris === '\\.') buang = false; continue; }
    const copy = baris.match(COPY_RE);
    if (copy && unquote(copy[1]) !== 'public') { buang = true; continue; }
    const setval = baris.match(SETVAL_RE);
    if (setval && unquote(setval[1]) !== 'public') continue;
    keluar.push(baris);
  }
  if (buang) throw new Error('blok COPY tidak ditutup — data.sql terpotong');
  return keluar.join('\n');
}

// Peran yang dibuat dan diatur Supabase sendiri di setiap project.
const PERAN_BAWAAN = new Set(['postgres', 'anon', 'authenticated', 'service_role', 'authenticator',
  'pgbouncer', 'dashboard_user', 'cli_login_postgres']);
const perannyaSupabase = (r) => PERAN_BAWAAN.has(r) || /^(supabase_|pgsodium_|pg_)/.test(r);
const PERAN_RE = new RegExp(String.raw`^(?:CREATE|ALTER|COMMENT ON) ROLE (${IDENT})`);
const GRANT_RE = new RegExp(String.raw`^GRANT (${IDENT}) TO (${IDENT})(.*?)(?: GRANTED BY ${IDENT})?;$`);
const PARAMETER_RE = new RegExp(String.raw`^(?:GRANT|REVOKE) .* ON PARAMETER .* (?:TO|FROM) ((?:${IDENT})(?:, ${IDENT})*)(?: WITH GRANT OPTION)?(?: GRANTED BY ${IDENT})?;$`);

/**
 * roles.sql (pg_dumpall --roles-only) tanpa pernyataan untuk peran bawaan Supabase atau peran
 * yang sudah ada di database tujuan. Peran bawaan disiapkan project tujuan sendiri; memulihkan
 * pengaturannya ditolak (mis. "permission denied for parameter log_min_messages" — hanya
 * superuser) dan GRANT ke cli_login_postgres ditolak ("permission denied to grant role").
 * Yang dipulihkan hanya peran buatan sendiri (per Okt 2026 produksi tidak punya satu pun).
 * GRANT yang tersisa kehilangan "GRANTED BY": pemberinya jadi pengguna yang memulihkan.
 */
export function saringPeran(teks, adaDiTujuan = new Set()) {
  const lewati = (r) => perannyaSupabase(r) || adaDiTujuan.has(r);
  const keluar = [];
  for (const baris of teks.split('\n')) {
    const peran = baris.match(PERAN_RE);
    if (peran) { if (!lewati(unquote(peran[1]))) keluar.push(baris); continue; }
    const parameter = baris.match(PARAMETER_RE);
    if (parameter) {
      if (!parameter[1].split(', ').map(unquote).every(lewati)) keluar.push(baris);
      continue;
    }
    const grant = baris.match(GRANT_RE);
    if (grant) {
      if (!(lewati(unquote(grant[1])) && lewati(unquote(grant[2])))) keluar.push(`GRANT ${grant[1]} TO ${grant[2]}${grant[3]};`);
      continue;
    }
    keluar.push(baris);
  }
  return keluar.join('\n');
}

export function ringkas(dump) {
  const perSkema = new Map();
  let total = 0;
  for (const t of dump.values()) {
    const s = perSkema.get(t.skema) || { tabel: 0, baris: 0 };
    s.tabel++; s.baris += t.baris; total += t.baris;
    perSkema.set(t.skema, s);
  }
  const skema = [...perSkema].map(([n, s]) => `  ${n}: ${s.tabel} tabel, ${s.baris} baris`).join('\n');
  const users = dump.get('auth.users');
  return `${dump.size} tabel, ${total} baris\n${skema}\nakun login (auth.users): ${users ? users.baris : 'TIDAK ADA'}`;
}

function utama(argv) {
  const [perintah, ...arg] = argv;
  const opsi = new Set(arg.filter((a) => a.startsWith('--')));
  const berkas = arg.filter((a) => !a.startsWith('--'));
  const baca = (p) => readFileSync(p, 'utf8');
  const dumpDari = (p) => {
    const d = bacaCopy(baca(p));
    return opsi.has('--hanya-public') ? hanyaPublic(d) : d;
  };
  const lapor = (masalah, judulCocok) => {
    if (!masalah.length) { console.log(judulCocok); return 0; }
    for (const m of masalah) console.error(`TIDAK COCOK  ${m}`);
    return 1;
  };

  switch (perintah) {
    case 'ringkas':
      console.log(ringkas(dumpDari(berkas[0])));
      return 0;
    case 'sql-hitung':
      process.stdout.write(sqlHitung(dumpDari(berkas[0]), { checksum: opsi.has('--checksum') }));
      return 0;
    case 'bandingkan': {
      const dump = dumpDari(berkas[0]);
      return lapor(bandingkan(dump, bacaHasil(baca(berkas[1]))), `Cocok: ${dump.size} tabel, jumlah baris sama dengan dump.`);
    }
    case 'bandingkan-hasil': {
      const a = bacaHasil(baca(berkas[0]));
      return lapor(bandingkanHasil(a, bacaHasil(baca(berkas[1]))), `Identik: ${a.size} baris hasil.`);
    }
    case 'cek-tabel':
      return lapor(cekTabel(dumpDari(berkas[0]), baca(berkas[1])).map((k) => `${k}: ada di produksi, tidak ada di dump`), 'Semua tabel produksi ikut di dump.');
    case 'saring-public':
      process.stdout.write(saringPublic(baca(berkas[0])));
      return 0;
    case 'saring-peran': {
      const ada = new Set(baca(berkas[1]).split('\n').map((s) => s.trim()).filter(Boolean));
      process.stdout.write(saringPeran(baca(berkas[0]), ada));
      return 0;
    }
    default:
      console.error('Pakai: periksa.mjs ringkas|sql-hitung|bandingkan|bandingkan-hasil|cek-tabel|saring-public|saring-peran …');
      return 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    process.exitCode = utama(process.argv.slice(2));
  } catch (e) {
    console.error(`Gagal: ${e.message}`);
    process.exitCode = 2;
  }
}
