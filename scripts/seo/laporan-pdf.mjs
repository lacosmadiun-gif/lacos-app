// Laporan SEO mingguan → HTML → PDF (A4), dari data yang sama dengan issue `laporan-seo`.
// Dipakai workflow seo-mingguan.yml: laporan-mingguan.mjs menulis LAPORAN_JSON, lalu
//   node scripts/seo/laporan-pdf.mjs laporan.json keluar/  → keluar/Laporan-SEO-Lacos-YYYY-MM-DD.pdf
// PDF dicetak Chrome/Edge headless (google-chrome di runner Ubuntu; CHROME=… untuk menimpa).
// Hasilnya diunggah ke Google Drive "Laporan SEO Lacos" + artefak run, dan ditautkan di issue.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { labelTanggal, tanggalWib, angka, persen, pos, jalur, rekomendasi, EVENT_KONVERSI, SITUS } from './laporan-mingguan.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Markdown ringan dari rekomendasi (`kode`, **tebal**) → HTML
const md = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const total = (o) => Object.values(o || {}).reduce((a, n) => a + (n || 0), 0);

// ▲/▼ berwarna. kebalik = angka lebih kecil lebih baik (posisi).
export function delta(kini, lalu, { kebalik = false } = {}) {
  if (kini == null || lalu == null) return '';
  const beda = kini - lalu;
  if (Math.abs(beda) < 1e-9) return '<span class="d sama">= minggu lalu</span>';
  const naik = beda > 0;
  const baik = kebalik ? !naik : naik;
  const nilai = lalu ? `${Math.round(Math.abs(beda) / Math.abs(lalu) * 100)}%` : angka(Math.abs(beda));
  return `<span class="d ${baik ? 'baik' : 'buruk'}">${naik ? '▲' : '▼'} ${nilai}</span>`;
}

function kartu(label, nilai, d = '', ket = '') {
  return `<div><span>${esc(label)}</span><b>${nilai}</b>${d}${ket ? `<i>${esc(ket)}</i>` : ''}</div>`;
}

function tabel(kepala, baris, { angkaKolom = [] } = {}) {
  if (!baris.length) return '';
  const th = kepala.map((k, i) => `<th${angkaKolom.includes(i) ? ' class="n"' : ''}>${esc(k)}</th>`).join('');
  const tr = baris.map((r) => `<tr>${r.map((c, i) => `<td${angkaKolom.includes(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

const batang = (nilai, maks) => `<span class="bar"><i style="width:${maks ? Math.max(2, Math.round((nilai / maks) * 100)) : 0}%"></i></span>`;

export function htmlLaporan(d, { judul, dibuat = new Date(), issueUrl = null } = {}) {
  const { p } = d;
  const g = d.gsc && !d.gsc.galat ? d.gsc : null;
  const ga = d.ga && !d.ga.galat ? d.ga : null;
  const rusak = d.teknis.tautanRusak || [];
  const saran = rekomendasi(d);

  // Kartu ringkasan
  const kpi = [kartu('Artikel terbit', angka(d.artikel.length), '', d.hariBolong.length ? `kosong: ${d.hariBolong.map(labelTanggal).join(', ')}` : (d.hariDihitung ? 'lengkap' : 'mesin mulai 25 Nov'))];
  if (g) {
    kpi.push(kartu('Klik dari Google', angka(g.kini.klik), delta(g.kini.klik, g.lalu.klik)));
    kpi.push(kartu('Tayangan di Google', angka(g.kini.tayangan), delta(g.kini.tayangan, g.lalu.tayangan)));
    kpi.push(kartu('Posisi rata-rata', pos(g.kini.posisi), delta(g.kini.posisi, g.lalu.posisi, { kebalik: true }), `CTR ${persen(g.kini.ctr)}`));
  }
  if (ga) kpi.push(kartu('Konversi (datang/kontak)', angka(total(ga.semua.kini)), delta(total(ga.semua.kini), total(ga.semua.lalu)), `dari Google ${angka(total(ga.organik.kini))}`));
  kpi.push(kartu('Kesehatan situs', d.teknis.bermasalah.length || rusak.length ? `${d.teknis.bermasalah.length + rusak.length} masalah` : 'Sehat', '', `${d.teknis.total} URL di sitemap`));

  const bagian = [];

  bagian.push(`<h2><span class="no">1</span>Yang perlu dilakukan</h2>${saran.length ? `<ol class="saran">${saran.map((s) => `<li>${md(s)}</li>`).join('')}</ol>` : '<p>Tidak ada tindakan mendesak minggu ini.</p>'}`);

  bagian.push(`<h2><span class="no">2</span>Postingan minggu ini</h2>${d.artikel.length
    ? tabel(['Tanggal', 'Judul', 'Kategori'], d.artikel.map((a) => [labelTanggal(tanggalWib(Date.parse(a.published_at))), `<a href="${esc(`${SITUS}/media/${a.slug}`)}">${esc(a.judul)}</a>`, esc(a.kategori || '-')]))
    : '<p>Tidak ada artikel yang terbit minggu ini.</p>'}`);

  let konversi;
  if (!d.ga) konversi = '<p>Google Analytics belum tersambung.</p>';
  else if (d.ga.galat) konversi = `<p>Gagal membaca Google Analytics: ${esc(d.ga.galat)}</p>`;
  else {
    konversi = `<p class="kecil">Klik yang menunjukkan niat datang ke workshop atau menghubungi. "Dari Google" = sesi dari pencarian Google organik (${angka(ga.sesiOrganik)} sesi).</p>`
      + tabel(['', 'Semua sumber', 'Minggu lalu', 'Dari Google', 'Minggu lalu'], Object.entries(EVENT_KONVERSI).map(([k, label]) => [esc(label), angka(ga.semua.kini[k]), angka(ga.semua.lalu[k]), angka(ga.organik.kini[k]), angka(ga.organik.lalu[k])]), { angkaKolom: [1, 2, 3, 4] })
      + (ga.halaman.length ? `<h3>Halaman pertama sebelum menghubungi / minta arah</h3>${tabel(['Halaman', 'Konversi'], ga.halaman.map((r) => [esc(r.halaman), angka(r.konversi)]), { angkaKolom: [1] })}` : '');
  }
  bagian.push(`<h2><span class="no">3</span>Konversi: datang ke workshop &amp; kontak</h2>${konversi}`);

  let gsc;
  if (!d.gsc) gsc = '<p>Search Console belum tersambung.</p>';
  else if (d.gsc.galat) gsc = `<p>Gagal membaca Search Console: ${esc(d.gsc.galat)}</p>`;
  else {
    const maksT = Math.max(1, ...g.kueri.map((r) => r.tayangan));
    gsc = `<p class="kecil">Data ${labelTanggal(p.gsc.mulai)} – ${labelTanggal(p.gsc.akhir)} (Google terlambat ±3 hari), dibanding 7 hari sebelumnya.</p>`
      + tabel(['', 'Minggu ini', 'Minggu lalu'], [
        ['Klik', angka(g.kini.klik), angka(g.lalu.klik)], ['Tayangan', angka(g.kini.tayangan), angka(g.lalu.tayangan)],
        ['CTR', persen(g.kini.ctr), persen(g.lalu.ctr)], ['Posisi rata-rata', pos(g.kini.posisi), pos(g.lalu.posisi)],
      ], { angkaKolom: [1, 2] })
      + (g.kueri.length ? `<h3>Kueri teratas</h3>${tabel(['Kueri', 'Tayangan', '', 'Klik', 'CTR', 'Posisi'], g.kueri.map((r) => [esc(r.kueri), angka(r.tayangan), batang(r.tayangan, maksT), angka(r.klik), persen(r.ctr), pos(r.posisi)]), { angkaKolom: [1, 3, 4, 5] })}` : '')
      + (g.halaman.length ? `<h3>Halaman teratas</h3>${tabel(['Halaman', 'Klik', 'Tayangan', 'Posisi'], g.halaman.map((r) => [esc(jalur(r.halaman)), angka(r.klik), angka(r.tayangan), pos(r.posisi)]), { angkaKolom: [1, 2, 3] })}` : '');
    const ada = g.target.filter((t) => t.tayangan > 0).sort((x, y) => x.posisi - y.posisi);
    gsc += `<h3>Kata kunci target (${ada.length} dari ${g.target.length} sudah muncul)</h3>`
      + (ada.length ? tabel(['Kata kunci', 'Posisi', 'Tayangan', 'Klik', 'Halaman'], ada.map((t) => [esc(t.keyword), pos(t.posisi), angka(t.tayangan), angka(t.klik), esc(jalur(t.halaman))]), { angkaKolom: [1, 2, 3] }) : '<p>Belum ada kata kunci target yang mendapat tayangan minggu ini.</p>');
    if (g.indeks.length) gsc += `<h3>Status indeks artikel baru</h3>${tabel(['Artikel', 'Status', 'Terakhir di-crawl'], g.indeks.map((x) => [esc(jalur(x.url)), x.galat ? `gagal: ${esc(x.galat)}` : (x.terindeks ? '<span class="tag ok">Terindeks</span>' : `<span class="tag tunggu">${esc(x.status)}</span>`), x.crawl ? labelTanggal(tanggalWib(Date.parse(x.crawl))) : '-']))}`;
  }
  bagian.push(`<h2><span class="no">4</span>Google Search Console</h2>${gsc}`);

  const teknis = `<p>${d.teknis.total} URL dari sitemap diambil sebagai Googlebot${d.teknis.tautanDiperiksa != null ? `, ditambah ${angka(d.teknis.tautanDiperiksa)} tautan internal lain` : ''}.</p>`
    + (d.teknis.bermasalah.length ? tabel(['URL', 'Masalah'], d.teknis.bermasalah.slice(0, 40).map((x) => [esc(jalur(x.url)), esc(x.masalah.join('; '))])) : '<p class="ok">Semua halaman sehat: status 200, tanpa noindex, canonical benar, title/description wajar, satu H1, JSON-LD valid.</p>')
    + (rusak.length ? `<h3>Tautan internal rusak</h3>${tabel(['Tautan', 'Status', 'Ada di'], rusak.slice(0, 20).map((t) => [esc(jalur(t.url)), String(t.status), esc(t.dari.map(jalur).join(', ')) + (t.jumlahHalaman > 3 ? ` +${t.jumlahHalaman - 3}` : '')]))}` : (d.teknis.tautanDiperiksa != null ? '<p class="ok">Tidak ada tautan internal rusak.</p>' : ''));
  bagian.push(`<h2><span class="no">5</span>Kesehatan teknis (crawl)</h2>${teknis}`);

  const psi = d.psi.map((x) => {
    if (x.galat) return [esc(jalur(x.url)), `gagal: ${esc(x.galat)}`, '', '', '', ''];
    const lalu = d.lalu?.psi?.find((y) => y.url === x.url);
    return [esc(jalur(x.url)), `${x.performa ?? '-'} ${delta(x.performa, lalu?.performa)}`, `${x.seo ?? '-'} ${delta(x.seo, lalu?.seo)}`, String(x.aksesibilitas ?? '-'), esc(x.lcp || '-'), esc(x.cls || '-')];
  });
  bagian.push(`<h2><span class="no">6</span>Kecepatan (PageSpeed Insights, HP)</h2>${tabel(['Halaman', 'Performa', 'SEO', 'Aksesibilitas', 'LCP', 'CLS'], psi)}`);

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(judul)}</title><style>
  @page { size: A4; margin: 14mm 14mm 16mm; }
  :root { --merah: #cd232c; --tinta: #1d1a18; --abu: #6f6862; --garis: #e7e2dc; --latar: #f6f3ef; }
  * { box-sizing: border-box; }
  html { color-scheme: light; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Segoe UI", "Helvetica Neue", Arial, "Liberation Sans", sans-serif; color: var(--tinta); font-size: 9.4pt; line-height: 1.5; background: #fff; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid var(--tinta); padding-bottom: 4mm; margin-bottom: 5mm; }
  .logo { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 13pt; letter-spacing: .04em; }
  header h1 { font-size: 19pt; margin: 3mm 0 0; line-height: 1.15; }
  header .meta { text-align: right; font-size: 8.4pt; color: var(--abu); }
  h2 { font-size: 13pt; margin: 7mm 0 3mm; page-break-after: avoid; }
  h2 .no { color: var(--merah); margin-right: 6px; }
  h3 { font-size: 10pt; margin: 4mm 0 1.5mm; page-break-after: avoid; }
  p { margin: 0 0 2mm; }
  .kpi { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
  .kpi div { background: var(--latar); border-radius: 6px; padding: 3mm 3.5mm; page-break-inside: avoid; }
  .kpi span { display: block; font-size: 7.8pt; color: var(--abu); text-transform: uppercase; letter-spacing: .05em; }
  .kpi b { display: block; font-size: 17pt; line-height: 1.15; margin: .5mm 0; }
  .kpi i { display: block; font-style: normal; font-size: 7.8pt; color: var(--abu); }
  .d { font-size: 8pt; font-weight: 600; }
  .d.baik { color: #1f6b35; } .d.buruk { color: #9d1a21; } .d.sama { color: var(--abu); font-weight: 400; }
  table { width: 100%; border-collapse: collapse; font-size: 8.4pt; margin: 1mm 0 3mm; }
  th { text-align: left; font-weight: 600; color: var(--abu); font-size: 7.6pt; text-transform: uppercase; letter-spacing: .04em; border-bottom: 1.5px solid var(--tinta); padding: 1.4mm 2mm; }
  td { border-bottom: 1px solid var(--garis); padding: 1.3mm 2mm; vertical-align: top; }
  td.n, th.n { text-align: right; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  a { color: var(--tinta); text-decoration: none; }
  .bar { display: inline-block; width: 28mm; height: 2.2mm; background: var(--garis); border-radius: 2px; vertical-align: middle; }
  .bar i { display: block; height: 100%; background: var(--merah); border-radius: 2px; }
  .saran li { margin: 1.2mm 0; }
  .tag { display: inline-block; font-size: 7.2pt; padding: .2mm 1.8mm; border-radius: 10px; background: #efe8e1; color: #5a524c; }
  .tag.ok { background: #e3f1e6; color: #1f6b35; } .tag.tunggu { background: #fbeee0; color: #8a4b0f; }
  .ok { color: #1f6b35; }
  .kecil { font-size: 8pt; color: var(--abu); }
  code { font-size: 8pt; background: var(--latar); padding: 0 1mm; border-radius: 2px; }
  footer { margin-top: 8mm; border-top: 1px solid var(--garis); padding-top: 2mm; font-size: 7.6pt; color: var(--abu); }
</style></head><body>
<header>
  <div>
    <div class="logo"><svg viewBox="0 0 138.4 146.1" width="22" height="23"><polygon fill="#1d1a18" points="73.3 33.4 40.7 33.4 0 116.8 32.6 116.8 73.3 33.4"/><polygon fill="#cd232c" points="57 0 89.6 0 138.4 100.1 105.8 100.1 57 0"/><polygon fill="#1d1a18" points="32.6 116.8 46.8 146.1 112 146.1 97.7 116.8 32.6 116.8"/></svg>LACOS</div>
    <h1>Laporan SEO Mingguan</h1>
  </div>
  <div class="meta">lacosindonesia.com<br><b>${labelTanggal(p.mulai)} – ${labelTanggal(p.akhir)}</b><br>Dibuat ${labelTanggal(tanggalWib(dibuat.getTime()))}</div>
</header>
<div class="kpi">${kpi.join('')}</div>
${bagian.join('\n')}
<footer>Dibuat otomatis tiap Sabtu dari Google Search Console, Google Analytics 4, PageSpeed Insights, dan crawl situs sebagai Googlebot.${issueUrl ? ` Versi teks: ${esc(issueUrl)}` : ''}</footer>
</body></html>`;
}

export const namaPdf = (d) => `Laporan-SEO-Lacos-${d.p.akhir}.pdf`;

// Chrome/Edge headless: CHROME, lalu nama umum di Linux, lalu Edge/Chrome di Windows.
export function cariChrome() {
  const kandidat = [process.env.CHROME, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
  for (const k of kandidat) {
    if (k.includes('/') && !existsSync(k)) continue;
    const r = spawnSync(k, ['--version'], { encoding: 'utf8' });
    if (!r.error && (r.status === 0 || k.endsWith('.exe'))) return k;
  }
  return null;
}

export function cetakPdf(htmlPath, pdfPath, chrome = cariChrome()) {
  if (!chrome) throw new Error('Chrome/Edge tidak ditemukan (set CHROME=…)');
  const r = spawnSync(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer',
    `--print-to-pdf=${resolve(pdfPath)}`, pathToFileURL(resolve(htmlPath)).href], { encoding: 'utf8', timeout: 120_000 });
  if (!existsSync(pdfPath)) throw new Error(`PDF gagal dicetak: ${r.stderr || r.error?.message || r.status}`);
  return pdfPath;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/laporan-pdf.mjs')) {
  const [masuk, keluar = '.'] = process.argv.slice(2);
  if (!masuk) { console.error('pakai: node scripts/seo/laporan-pdf.mjs laporan.json folder-keluar'); process.exit(2); }
  const j = JSON.parse(readFileSync(masuk, 'utf8'));
  mkdirSync(keluar, { recursive: true });
  const nama = namaPdf(j.d);
  const html = join(keluar, nama.replace(/\.pdf$/, '.html'));
  writeFileSync(html, htmlLaporan(j.d, { judul: j.judul, dibuat: new Date(j.dibuat || Date.now()), issueUrl: j.issue?.html_url || null }));
  cetakPdf(html, join(keluar, nama));
  console.log(nama);
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_OUTPUT, `nama=${nama}\nissue=${j.issue?.number || ''}\n`);
  }
}
