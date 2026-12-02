---
name: otomasi_jadwal
description: Jadwal otomatis SEO Lacos (artikel harian, laporan Sabtu) dan agent cloud penjaganya — satu sumber konteks untuk sesi Claude Code dan routine cloud
type: project
---

# Jadwal otomatis SEO & agent penjaga (sejak 25 Nov 2026)

File ini dibaca **setiap run agent cloud penjaga** dan oleh sesi Claude Code yang mengerjakan SEO/otomasi
Lacos, supaya keduanya bekerja dari konteks yang sama. Kejadian per run dicatat di issue
**#89 "Log penjaga jadwal (agent cloud)"** (label `penjaga-jadwal`) — baca komentar terakhirnya sebelum
bertindak, dan tulis temuan baru di sana (bukan di file ini) kecuali itu mengubah aturan.

## Tujuan bisnis (pemilik)
- LACOS = workshop signage & **CNC router** di Madiun. Tujuan SEO = **konversi**: orang datang ke workshop
  atau menghubungi (WhatsApp/telepon), bukan sekadar peringkat. Fokus sejak 25 Nov 2026: jasa CNC router
  lokal Madiun & sekitarnya (`FOKUS_LAYANAN` di `worker/modules/auto-post.js`, halaman `/layanan/cnc-router`).
- Detail mesin, rencana kata kunci, dan aturan artikel: `memory/project_cms.md` (bagian Postingan otomatis,
  Fokus CNC router, Perapian artikel CMS) dan `memory/landing_seo_indexing.md`.

## Jadwal

| Apa | Kapan (WIB) | Jalan di | Kalau gagal |
|---|---|---|---|
| Artikel otomatis | tiap hari 09.00, coba ulang tiap 5 menit sampai 6× (±09.30); semua gagal → ronde kedua mulai 11.40 (+3×, pilihan pemilik) | cron Cloudflare Worker `*/5` — putaran yang punya pekerjaan SEO dijalankan KHUSUS SEO (`autoPostPerluJalan`/`indexNowPerluJalan` di `scheduled()`), tugas lain menunggu 5 menit → `runAutoPost`, status di KV `autopost:YYYY-MM-DD` (`galat`) | lonceng ERP `type='auto_post'` ke Admin + `marketing`; agent penjaga 10.30 mengirim notifikasi |
| Laporan SEO | Sabtu 08.17, cadangan 11.17 | GitHub Actions `seo-mingguan.yml` → issue label `laporan-seo` + **PDF** di Google Drive "Laporan SEO Lacos" (komentar di issue) | skrip menolak laporan ganda; agent penjaga Sabtu 13.00 menjalankan ulang sekali |
| IndexNow (Bing, Yandex, dll.) | tiap hari mulai 09.40 | cron Cloudflare Worker `runIndexNow` (`worker/modules/indexnow.js`), status KV `indexnow:YYYY-MM-DD` | coba lagi ≤3× hari itu; kunci publik di `landing/<kunci>.txt` |
| Crawl SEO | tiap hari 10.30 (bersama penjaga artikel) | `node scripts/seo/crawl.mjs --json` oleh agent penjaga harian | masalah baru → komentar #89 (+ notifikasi kalau 4xx/5xx) |
| Penjaga laporan | Sabtu 13.00 | Claude routine `trig_013AivkkdHDGkbBzKexMdoEe`, lingkungan Lacos | notifikasi push + komentar #89 |
| Penjaga artikel | tiap hari 10.30 | Claude routine `trig_01XXW53tau6CCpLKjHnx7XvZ`, lingkungan Lacos | notifikasi push + komentar #89 |

Artikel otomatis **mulai 25 Nov 2026** (hari itu pukul 11.45 WIB, sesudahnya tiap 09.00). Hari sebelum
tanggal itu tidak dihitung "kosong". Laporan Sabtu pertama: 28 Nov 2026 (sebelumnya belum ada issue
`laporan-seo` — wajar).

Cron GitHub pernah telat berjam-jam atau tidak jalan sama sekali (pengalaman pemilik di proyek lain) — karena
itu penjaga ada. Cron Cloudflare (artikel) tidak bergantung pada GitHub.

## Aturan agent penjaga
- **Hanya memeriksa dan memicu ulang.** Tidak mengubah kode, tidak commit/push, tidak mengedit/menutup
  issue laporan, tidak menerbitkan artikel. Workflow laporan dipicu paling banyak **sekali** per run dan tidak
  pernah dengan input `uji=true` (itu mode uji: laporan ke ringkasan job, tanpa issue).
- Memicu ulang hanya di hari jadwalnya (Sabtu WIB). Run manual di hari lain = periksa saja, laporkan apa yang
  akan dilakukan.
- Komentar di #89 hanya untuk kejadian yang perlu diingat: gagal, dijalankan ulang, pola berulang (mis. 2 hari
  berturut-turut artikel tidak terbit), atau ringkasan mingguan Sabtu. Run yang normal di hari biasa tidak
  perlu komentar.
- Jangan pernah menulis token, kunci, email, atau data pribadi (lihat batas isi di `memory/MEMORY.md`).
- Di cloud, menulis ke GitHub (komentar issue) lewat alat GitHub MCP (`mcp__github__*`) kalau `gh` ditolak;
  memicu workflow lewat `gh workflow run` (terbukti jalan 25 Nov 2026).
- Crawl: laporkan hanya masalah **baru** dibanding komentar crawl terakhir di #89 (format
  `[penjaga-crawl] YYYY-MM-DD — …`). Temuan yang sama tidak diulang tiap hari. `/cdn-cgi/` (penyamaran
  email Cloudflare) bukan tautan rusak.

## Membaca penyebab gagal (tanpa login)
Workflow **Cek mesin SEO** (`.github/workflows/cek-mesin-seo.yml`, manual) membaca KV Worker:
`autopost:YYYY-MM-DD` (percobaan, galat, rencana slug) dan `indexnow:YYYY-MM-DD`. Agent:
`gh workflow run cek-mesin-seo.yml --repo lacosmadiun-gif/lacos-app -f tanggal=YYYY-MM-DD`, tunggu ±1 menit,
lalu `gh run view <id> --repo lacosmadiun-gif/lacos-app --log` dan cari baris `autopost:`.

## Penyebab gagal yang sudah diketahui
- **26 Nov 2026 — "Too many subrequests by single Worker invocation"**: artikel sudah ditulis AI tapi gagal
  disimpan karena satu invocation cron menjalankan 9 tugas (ringkasan pagi CRM dll.) dan kehabisan anggaran
  subrequest (paket Cloudflare **Free**: 50 subrequest per invocation; cron tambahan tidak bisa — 5 per akun
  sudah dipakai Worker lain, dijaga tes `crm-avatars.test.mjs`). Diperbaiki: putaran khusus SEO + ronde kedua
  11.40. Kalau muncul lagi, berarti tugas SEO sendiri terlalu banyak subrequest.
- **IndexNow 429 dari Worker** (26 Nov – 2 Dec 2026, tiap hari): kiriman yang sama dari luar Cloudflare diterima 200 —
  fetch Worker tanpa User-Agent dianggap bot. Diperbaiki 2 Dec: User-Agent + cadangan Bing → Yandex. Jeda coba
  lagi ≥2 jam, maks 3× sehari. Kalau `indexnow:terakhir` masih kosong berhari-hari, cek `endpoint`/`status` di KV.
  Hasil pertama (2 Dec 11.45 WIB): diterima **Yandex** (202, 46 URL) — api.indexnow.org dan Bing tetap menolak
  dari Worker walau ber-User-Agent. Itu cukup (kiriman ke satu peserta dibagikan ke semua), tapi kalau Yandex
  ikut menolak, ketiganya gagal: `endpoint` di KV = yang terakhir dicoba.
- **Artikel:** kunci AI produksi kosong/habis (Anthropic & Groq), foto CMS tidak cocok, atau AI menolak →
  `galat` di KV + lonceng ERP. Agent tidak bisa membaca keduanya (butuh login) — cukup beri tahu pemilik.
- **Laporan:** autentikasi Google tanpa kunci (Workload Identity Federation, provider `lacos-app`) gagal,
  PageSpeed timeout (beranda pernah >120 dtk), GA4 properti 404215952 tanpa akses. Log: `gh run view <id>
  --log-failed`. Panduan: `docs/SEO_LAPORAN.md`.

## Akses (tanpa nama akun pribadi)
- Routine ada di akun Claude perusahaan (claude.ai/code/routines). Akun GitHub yang tersambung ke Claude adalah
  collaborator tulis di repo ini; aplikasi Claude GitHub terpasang di akun pemilik repo.
- Lingkungan cloud **Lacos** mengizinkan `lacosindonesia.com` dan `api.lacosindonesia.com` (Default memblokir
  keduanya). `gh` jalan lewat proxy sesi walau `gh auth status` menyebut token tidak valid.
- Routine dibuat dengan `clear_mcp_connections: true` — tanpa konektor akun (Gmail dll.).
