#!/usr/bin/env node
// Menyalin potongan bersama dari assets/v2/partials.html ke halaman landing.
//
// Di halaman, tulis penanda kosong (atau berisi versi lama):
//   <!-- v2:nav --><!-- /v2:nav -->
// lalu jalankan:
//   node landing/tools/apply-partials.mjs            # semua halaman yang punya penanda
//   node landing/tools/apply-partials.mjs --cek      # exit 1 kalau ada yang belum sinkron
//   node landing/tools/apply-partials.mjs landing/kontak.html   # hanya file tertentu
//
// Varian nav terang: <!-- v2:nav light --><!-- /v2:nav -->
// Tautan aktif di nav/menu diambil dari <body data-nav="/portfolio">.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'assets/v2/partials.html'), 'utf8');
const blocks = {};
for (const m of src.matchAll(/<!-- ===== v2:(\w+)[\s\S]*?===== -->\n([\s\S]*?)<!-- ===== \/v2:\1 ===== -->/g)) blocks[m[1]] = m[2].trimEnd();
for (const k of ['head', 'icons', 'loader', 'nav', 'menu', 'footer', 'scripts']) if (!blocks[k]) throw new Error(`partials.html: potongan "${k}" tidak ditemukan`);

const cek = process.argv.includes('--cek');
const only = process.argv.slice(2).filter(a => !a.startsWith('--')).map(f => path.resolve(f));
const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'functions', 'assets', 'tools'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.html')) pages.push(p);
  }
})(ROOT);

let stale = 0;
for (const file of only.length ? pages.filter(f => only.includes(f)) : pages) {
  const html = fs.readFileSync(file, 'utf8');
  if (!html.includes('<!-- v2:')) continue;
  const current = (html.match(/<body[^>]*\sdata-nav="([^"]+)"/) || [])[1];
  const out = html.replace(/<!-- v2:(\w+)( light)? -->[\s\S]*?<!-- \/v2:\1 -->/g, (all, name, light) => {
    let b = blocks[name];
    if (b === undefined) throw new Error(`${file}: potongan "${name}" tidak ada di partials.html`);
    if (name === 'nav' && light) b = b.replace('<header class="nav">', '<header class="nav nav--light">');
    if ((name === 'nav' || name === 'menu') && current) {
      b = b.replace(new RegExp(`<a href="${current.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`, 'g'), `<a href="${current}" aria-current="page">`);
    }
    return `<!-- v2:${name}${light || ''} -->\n${b}\n<!-- /v2:${name} -->`;
  });
  if (out !== html) {
    stale++;
    if (!cek) fs.writeFileSync(file, out);
    console.log(`${cek ? 'BELUM SINKRON' : 'diperbarui'}  ${path.relative(ROOT, file)}`);
  }
}
if (cek && stale) process.exit(1);
console.log(cek ? 'semua halaman sinkron' : `selesai (${stale} file berubah)`);
