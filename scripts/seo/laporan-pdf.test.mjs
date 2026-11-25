import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlLaporan, delta, namaPdf } from './laporan-pdf.mjs';

const S = 'https://lacosindonesia.com';
const dasar = () => ({
  p: { mulai: '2026-11-28', akhir: '2026-12-04', gsc: { mulai: '2026-11-25', akhir: '2026-12-01' } },
  artikel: [{ judul: 'Harga Jasa CNC Router <per Meter>', slug: 'harga-jasa-cnc-router-per-meter', kategori: 'Tips & Trik', published_at: '2026-11-28T02:01:00Z' }],
  hariBolong: [], hariDihitung: 7,
  gsc: null, ga: null,
  teknis: { total: 39, bermasalah: [], tautanRusak: [], tautanDiperiksa: 1 },
  psi: [{ url: `${S}/`, galat: 'Quota exceeded' }],
});

test('delta: arah & warna, posisi lebih kecil = lebih baik', () => {
  assert.match(delta(26, 19), /baik.*▲ 37%/);
  assert.match(delta(10, 20), /buruk.*▼ 50%/);
  assert.match(delta(8.4, 9.1, { kebalik: true }), /baik.*▼/);
  assert.match(delta(5, 5), /sama/);
  assert.equal(delta(5, null), '');
});

test('htmlLaporan: tanpa GSC/GA tetap lengkap, isi di-escape, nama berkas dari akhir periode', () => {
  const h = htmlLaporan(dasar(), { judul: 'Laporan SEO Mingguan — uji', dibuat: new Date('2026-12-05T06:00:00Z') });
  assert.match(h, /^<!doctype html>/);
  assert.match(h, /28 Nov 2026 – 4 Des 2026/);
  assert.match(h, /Harga Jasa CNC Router &lt;per Meter&gt;/);
  assert.match(h, /Search Console belum tersambung/);
  assert.match(h, /Google Analytics belum tersambung/);
  assert.match(h, /Semua halaman sehat/);
  assert.match(h, /Tidak ada tautan internal rusak/);
  assert.match(h, /gagal: Quota exceeded/);
  assert.equal(namaPdf(dasar()), 'Laporan-SEO-Lacos-2026-12-04.pdf');
});

test('htmlLaporan: kartu & tabel GSC/GA, tautan rusak, tautan issue', () => {
  const d = dasar();
  d.gsc = {
    situs: 'sc-domain:lacosindonesia.com', kini: { klik: 26, tayangan: 512, ctr: 0.05, posisi: 8.4 }, lalu: { klik: 19, tayangan: 409, ctr: 0.046, posisi: 9.1 },
    kueri: [{ kueri: 'neon box madiun', klik: 3, tayangan: 61, ctr: 0.049, posisi: 9.8 }], halaman: [], target: [], indeks: [], hampir: [], sitemap: [],
  };
  d.ga = { semua: { kini: { get_directions: 4, contact: 6, generate_lead: 1 }, lalu: { get_directions: 2, contact: 3, generate_lead: 0 } }, organik: { kini: { get_directions: 3, contact: 2, generate_lead: 0 }, lalu: { get_directions: 1, contact: 1, generate_lead: 0 } }, sesiOrganik: 84, halaman: [] };
  d.teknis.tautanRusak = [{ url: `${S}/layanan/tidak-ada`, status: 404, dari: [`${S}/media/x`], jumlahHalaman: 1 }];
  const h = htmlLaporan(d, { judul: 'x', issueUrl: 'https://github.com/o/r/issues/9' });
  assert.match(h, /Klik dari Google<\/span><b>26<\/b>/);
  assert.match(h, /Konversi \(datang\/kontak\)<\/span><b>11<\/b>/);
  assert.match(h, /neon box madiun/);
  assert.match(h, /\/layanan\/tidak-ada/);
  assert.match(h, /issues\/9/);
});
