#!/usr/bin/env node
/**
 * Penjaga versi aset.
 *
 * KENAPA INI ADA
 * --------------
 * Cache-bust aplikasi ini bertingkat dua, dan tingkat luarnya menggerbangi
 * tingkat dalamnya:
 *
 *   index.html  --?v=TOKEN-->  module-manifest.js
 *   manifest    --APP_MODULE_VERSION-->  semua modul lain
 *
 * Menaikkan APP_MODULE_VERSION saja TIDAK berpengaruh untuk pengguna lama:
 * browser mereka masih memakai manifest lama, yang menyuruh memuat modul
 * dengan token lama. Ini bukan teori — persis begini kejadiannya saat
 * calculator.js diubah pada 2026-08-07; JS baru tidak pernah termuat meski
 * filenya sudah benar di server.
 *
 * Ditambah tiga aset yang dimuat LANGSUNG di <head>, di luar module-loader,
 * jadi tidak ikut skema versi sama sekali: assets/app.css,
 * modules/order-workflow.js, modules/core/app-state.js. Aset tanpa token
 * mengandalkan cache HTTP biasa, sehingga CSS dan JS bisa tidak sinkron
 * sesaat setelah deploy — tampilan baru dengan logika lama, atau sebaliknya.
 *
 * Service worker (sw.js) TIDAK menyimpan cache apa pun — ia hanya menangani
 * push notification, tanpa handler `fetch`. Jadi tidak ada cache SW yang
 * perlu diversikan; token URL ini memang satu-satunya pengendali.
 *
 * PEMAKAIAN
 * ---------
 *   node tools/asset-version.js                  periksa (exit 1 kalau melenceng)
 *   node tools/asset-version.js --set <token>    naikkan semuanya sekaligus
 *
 * Token bebas bentuk; konvensi yang dipakai: YYYYMMDD-ringkasan-singkat.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const AKAR = path.resolve(__dirname, '..');
const INDEX = path.join(AKAR, 'index.html');
const MANIFEST = path.join(AKAR, 'modules', 'module-manifest.js');

// Aset yang dimuat langsung di <head>, di luar module-loader. Kalau ada yang
// ditambahkan ke <head> index.html, daftarkan di sini juga.
const ASET_BOOTSTRAP = [
  './assets/app.css',
  './modules/module-manifest.js',
  './modules/module-loader.js',
  './modules/order-workflow.js',
  './modules/core/app-state.js',
];

function bacaVersiManifest(isi) {
  const m = isi.match(/APP_MODULE_VERSION\s*=\s*['"]([^'"]+)['"]/);
  return m ? m[1] : null;
}

function tokenAset(isiIndex, aset) {
  // Cocokkan atribut src=/href= yang persis menunjuk aset ini.
  const lolos = aset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(?:src|href)="' + lolos + '(\\?v=([^"]*))?"');
  const m = isiIndex.match(re);
  if (!m) return { ada: false };
  return { ada: true, token: m[2] || null };
}

function periksa() {
  const isiIndex = fs.readFileSync(INDEX, 'utf8');
  const isiManifest = fs.readFileSync(MANIFEST, 'utf8');

  const versiManifest = bacaVersiManifest(isiManifest);
  const masalah = [];

  if (!versiManifest) {
    masalah.push('APP_MODULE_VERSION tidak ditemukan di modules/module-manifest.js');
  }

  const tabel = [];
  for (const aset of ASET_BOOTSTRAP) {
    const t = tokenAset(isiIndex, aset);
    if (!t.ada) {
      masalah.push(`${aset} tidak ditemukan di index.html — sudah dipindah atau dihapus?`);
      tabel.push([aset, '(tidak ada)']);
      continue;
    }
    if (!t.token) {
      masalah.push(`${aset} dimuat TANPA ?v= — ia akan mengandalkan cache HTTP biasa dan bisa tertinggal dari aset lain`);
      tabel.push([aset, '(tanpa token)']);
      continue;
    }
    tabel.push([aset, t.token]);
    if (versiManifest && t.token !== versiManifest) {
      masalah.push(`${aset} bertoken "${t.token}", sedangkan APP_MODULE_VERSION "${versiManifest}"`);
    }
  }

  const lebar = Math.max(...tabel.map(([a]) => a.length));
  console.log('Versi aset:');
  for (const [aset, tok] of tabel) console.log('  ' + aset.padEnd(lebar) + '  ' + tok);
  console.log('  ' + 'APP_MODULE_VERSION'.padEnd(lebar) + '  ' + (versiManifest || '(tidak ada)'));
  console.log();

  if (!masalah.length) {
    console.log('OK — semua aset bootstrap seversi.');
    return 0;
  }

  console.error('Versi aset melenceng:');
  for (const m of masalah) console.error('  - ' + m);
  console.error();
  console.error('Kenapa ini penting: index.html memuat module-manifest.js dengan token');
  console.error('TERSENDIRI, dan manifest itulah yang menentukan token semua modul lain.');
  console.error('Menaikkan APP_MODULE_VERSION saja tidak sampai ke pengguna lama.');
  console.error();
  console.error('Perbaikan:  node frontend/tools/asset-version.js --set ' + tanggalHariIni() + '-ringkasan');
  return 1;
}

function tanggalHariIni() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function setel(token) {
  if (!/^[A-Za-z0-9._-]+$/.test(token)) {
    console.error('Token tidak sah: hanya huruf, angka, titik, garis bawah, dan tanda hubung.');
    return 1;
  }

  let isiIndex = fs.readFileSync(INDEX, 'utf8');
  for (const aset of ASET_BOOTSTRAP) {
    const lolos = aset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('((?:src|href)="' + lolos + ')(\\?v=[^"]*)?"', 'g');
    if (!re.test(isiIndex)) {
      console.error(`${aset} tidak ditemukan di index.html — batal, tidak ada yang diubah.`);
      return 1;
    }
    re.lastIndex = 0;
    isiIndex = isiIndex.replace(re, `$1?v=${token}"`);
  }

  let isiManifest = fs.readFileSync(MANIFEST, 'utf8');
  if (!/APP_MODULE_VERSION\s*=\s*['"][^'"]+['"]/.test(isiManifest)) {
    console.error('APP_MODULE_VERSION tidak ditemukan — batal, tidak ada yang diubah.');
    return 1;
  }
  isiManifest = isiManifest.replace(
    /(APP_MODULE_VERSION\s*=\s*)['"][^'"]+['"]/,
    `$1'${token}'`
  );

  fs.writeFileSync(INDEX, isiIndex);
  fs.writeFileSync(MANIFEST, isiManifest);
  console.log(`Semua aset bootstrap disetel ke "${token}".`);
  console.log();
  return periksa();
}

const arg = process.argv.slice(2);
const i = arg.indexOf('--set');
process.exit(i >= 0 ? setel(arg[i + 1] || '') : periksa());
