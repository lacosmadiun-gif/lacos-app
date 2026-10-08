# Rencana Teknis: Memisahkan CMS Konten ERP ke `cms.lacosindonesia.com`

> Disusun 2026-10-08 (riset read-only di branch `claude/nifty-planck-i5cz9z`, HEAD `dcaefbb`).
> Nomor baris mengacu ke kondisi saat itu — cek ulang sebelum mengedit.
> Status eksekusi: Fase 1 (L1–L11) selesai di branch ini 2026-10-08 — commit terpisah: worker CORS, `cms/` + workflow, dokumen. Belum dirilis (lihat §8). Fase 2 (cabut menu ERP) selesai 2026-10-08. L12 (gerbang izin server) selesai 2026-10-08. Fase 3 belum.

## 1. Konteks (temuan riset yang menentukan rencana)

**Preseden CRM (`crm/`)** — satu `index.html` + `app.js` IIFE + `styles.css` + `tokens.css` hasil
`node crm/tools/sync-erp-tokens.mjs` (menyalin blok `:root {` dan `body.light {` dari
`frontend/styles/_core.css`). Deploy lewat `.github/workflows/crm.yml` = **Direct Upload**
`wrangler pages deploy . --project-name lacos-crm --branch main`. `crm/_redirects` = `/* /index.html 200`.

**Auth lintas subdomain sudah terbukti** — cookie `access_token`/`refresh_token` host-only di
`api.lacosindonesia.com` dengan `Secure; SameSite=Lax` (`worker/index.js` `cookieSecurityAttrs`).
`cms.lacosindonesia.com` ↔ `api.lacosindonesia.com` adalah *same-site*, jadi
`fetch(..., {credentials:'include'})` mengirim cookie, persis seperti CRM. **Tidak perlu ubah cookie.**
Yang menghalangi hanya dua gerbang Origin:
- allowlist `getAllowedOrigin` di `worker/index.js` (localhost apa pun sudah lolos);
- penjaga tulis: request non-GET yang membawa cookie atau ke `/auth/*` dari Origin di luar allowlist
  → `403 Origin tidak diizinkan`. Artinya **login dari cms gagal sampai CORS ditambah** — alasan
  urutan rilis "worker dulu".

**Izin di Worker untuk rute konten = hanya "sudah login"** (`requireAuth`, tanpa `hasPermission`):
`/media/*`, `/brand-logos*`, `/ai/generate-*`, `/portfolio*`, `/articles*`, `/settings`.
Gerbang izin `marketing` hanya di sisi klien ERP (`frontend/modules/core/navigation.js` `PAGE_PERM_MAP`
+ `data-perm="marketing"` di sidebar).

**Token**: `ACCESS_TOKEN_TTL = 8 jam`, refresh 30 hari; ERP me-refresh di jam ke-7. Refresh membaca ulang
`app_users`+`roles`, jadi pencabutan izin berlaku paling lambat saat refresh. Fallback Bearer tersedia
(`X-Lacos-Auth-Fallback: bearer` saat login, `Authorization: Bearer`, `X-Lacos-Refresh-Token`).

**R2 `lacos-media`** hanya ditulis oleh media-handler dan brand-logos; lampiran order lewat Trello,
lampiran CRM di bucket privat terpisah.

**Landing** membaca `/public/*` saja — tidak perlu diubah di Fase 1.

## 2. Arsitektur & keputusan

### 2.1 Bentuk aplikasi
Statis tanpa build, mengikuti CRM: `cms/index.html` + beberapa file JS **classic script** (kode yang
di-port memakai fungsi global + `onclick` inline, sama seperti modul ERP). Boot di `DOMContentLoaded`.

### 2.2 Auth & API — ikuti CRM, pertahankan *signature* ERP
- `WORKER_URL` = `http://localhost:8787` di localhost, selain itu `https://api.lacosindonesia.com`
  (nama dipertahankan supaya kode port tidak perlu diubah).
- `api(method, path, body)` dengan signature ERP; `credentials:'include'`; 401 → refresh → ulang → login.
- Boot = urutan ERP: `GET /auth/me` → gagal → `POST /auth/refresh` → `GET /auth/me` → gagal → login.
  Timer refresh 7 jam.
- Izin: salin `CHILD_IMPLIES_PARENT` + `hasPermission` dari ERP; gerbang aplikasi = `hasPermission('marketing')`.
  Tanpa izin → layar "Akun ini tidak punya izin konten" + tombol keluar. Tidak perlu rute `/cms/session`.
- Fallback Bearer + mode dev `?api=prod` di localhost (dari `http://localhost:*` ke API produksi itu
  cross-site, cookie Lax tidak ikut; bearer satu-satunya cara dev tanpa worker lokal).

### 2.3 Sistem visual — token ERP (cara CRM), bukan look landing v2
1. Semua CSS komponen yang di-port ditulis terhadap token ERP; memindahkannya ke token landing berarti
   menulis ulang ±400 baris CSS tanpa manfaat fungsional.
2. Landing v2 desain marketing light-only; bukan bahasa visual alat kerja padat-data.
3. Tim sudah memakai ERP + CRM dengan tampilan yang sama.
4. Tujuan "live preview" lebih tepat dicapai dengan menyematkan landing asli (iframe) di CMS — lihat Fase 3.

`cms/tokens.css` dihasilkan dari `frontend/styles/_tokens.css` oleh `cms/tools/sync-erp-tokens.mjs`.
`cms/styles.css` ditulis mobile-first dengan breakpoint literal (tanpa PostCSS).

### 2.4 Lingkup per modul
| Modul | Keputusan | Alasan |
|---|---|---|
| Portfolio, Blog & Artikel, Media Library, Logo brand, Hero video/poster | **Pindah** (Fase 1) | Konten murni; API sudah ada |
| Font neon (`neon-fonts.js`) | **Tetap di ERP** | Kalibrasi `settings.neon_font_divisors` untuk *hitung harga* simulator (`/public/neon/calc`) |
| `product-photos.js` | Tetap di ERP | Foto produk = data bisnis |
| PDF templates, katalog simulator, shop, leads | Tetap | Data bisnis / sudah di CRM |

### 2.5 Pengganti dependensi ERP
| Di ERP | Di CMS |
|---|---|
| custom select `.csel` (`csToggle/csPick/csSetVal`) | `<select>` native |
| datepicker `dpInit/dpVal/dpSetVal/dpToggle` + time dial | `<input type="date">` + `<input type="time">` |
| `cfg` global ERP | objek lokal `SITE` |
| `setSaveDot` di `api()` | dihapus |
| scroll container `.content` | `window` scroll |
| utilitas `.u-*` | disalin nilainya persis dari `frontend/styles/_utilities.css` |

### 2.6 Gerbang izin server (opsional, commit terpisah, SETELAH CMS stabil)
Tambah `hasPermission(user,'marketing')` untuk **tulis** `/portfolio*`, `/articles*`, `/brand-logos*`,
`/ai/generate-*`. **Jangan** gerbang `/media/*` (dipakai Produk ERP) dan `/settings` (dipakai Settings ERP).

### 2.7 Commit terpisah per lapisan
(1) `worker: CORS cms`, (2) `cms: aplikasi + workflow`, (3) `docs: CMS`, (4 opsional) `worker: gerbang izin`.
Tidak menyentuh `landing/`, jadi bisa di-cherry-pick ke `main` sebelum redesign landing di-merge.

## 3. Inventaris halaman yang di-port
| Halaman / sumber | Dependensi | Rute Worker (izin saat ini) |
|---|---|---|
| Media Library `frontend/modules/pages/media.js` (bagian library; finishing library **tidak**) + `core/media-utils.js` | upload XHR, kompres gambar/video | `GET /media/list`, `POST /media/upload`, `POST /media/delete`, `POST /media/reindex-ocr` (login) |
| Portfolio `pages/portfolio.js` | select kategori, picker library | `GET/POST/PUT/DELETE /portfolio[/:id]`, `GET /brand-logos`, upload (login) |
| Blog & Artikel `pages/blog.js` | `marked` CDN, datepicker → native, picker library | `GET/POST/PUT/DELETE /articles[/:id]`, `POST /ai/generate-article|summary`, upload (login) |
| Logo brand `pages/brand-logos.js` | — | `GET/POST/PUT/DELETE /brand-logos[/:id]`, upload (login) |
| Hero video/poster `pages/hero-media-settings.js` + picker `media-tabs.js` | `cfg` → `SITE` | `GET/PUT /settings` (login); landing membaca `/public/site-settings` |

Global ERP yang dibawa: `api`, `WORKER_URL`, `authHeaders`, `toast` (menerima `true|'error'|'danger'`
sebagai error), `oModal/cModal`, `showConfirm`, `esc`, `escapeHtml`.

## 4. Struktur folder `cms/`
```
cms/
  index.html          shell: login, nav (Portofolio, Artikel, Media, Situs), topbar, 4 halaman, modal; noindex
  tokens.css          HASIL GENERATE — jangan diedit
  styles.css          shell + komponen port + utilities .u-*; mobile-first
  app.js              WORKER_URL, api(), auth/bearer, boot, login/logout, refresh, izin, toast, modal, confirm, tema, router hash
  media-utils.js      port core/media-utils.js
  pages/media.js      port bagian Media Library
  pages/portfolio.js  port portfolio.js
  pages/blog.js       port blog.js (jadwal → input native)
  pages/site.js       hero-media-settings + brand-logos + picker
  _redirects          /* /index.html 200
  _headers            X-Robots-Tag: noindex, nofollow
  README.md
  tools/sync-erp-tokens.mjs
  tools/check-cms.cjs smoke Playwright dengan route-mocking
.github/workflows/cms.yml   salinan crm.yml (paths cms/**, project lacos-cms)
```
Router hash `#portofolio | #artikel | #media | #situs`.

## 5. Langkah eksekusi
- **L1 Worker CORS** — tambah `'https://cms.lacosindonesia.com'` ke allowlist; gate `wrangler deploy --dry-run`.
- **L2 Kerangka** — `index.html`, `_redirects`, `_headers`, `tools/sync-erp-tokens.mjs`, generate `tokens.css`.
- **L3 `app.js`** — auth, api, izin, toast, modal, confirm, tema, router.
- **L4 Media** — `media-utils.js` + `pages/media.js` + markup + CSS.
- **L5 Portfolio** — select native; panel library di HP turun ke bawah form; ganti emoji bintang dengan SVG.
- **L6 Blog** — jadwal input native; sort select native.
- **L7 Situs** — hero + logo brand.
- **L8 Nav & izin** — 4 menu + tautan ERP & landing; layar tanpa izin; tema.
- **L9 Verifikasi** — `tools/check-cms.cjs`, `node --check`, token `--check`.
- **L10 Workflow** `.github/workflows/cms.yml`.
- **L11 Dokumen** — AGENTS.md, README.md, PROJECT_CONTEXT.md, CLAUDE.md (URL + sync token), memory, `cms/README.md`.
- **L12 (opsional, nanti)** — gerbang izin server (§2.6).

ERP **tidak diubah** di Fase 1 (menu lama tetap selama transisi).

## 6. Perubahan Worker
- **Wajib:** allowlist CORS + `https://cms.lacosindonesia.com`. Tidak ada perubahan cookie, `/public/*`, handler konten, cron.
- **Opsional (L12):** gerbang `marketing` untuk tulis portfolio/articles/brand-logos/AI.
- **Tidak diperlukan:** rute `/cms/session`, perubahan `wrangler.toml`.

## 7. Verifikasi
**Di sandbox:** `node --check`, token `--check`, `wrangler deploy --dry-run`; curl CORS produksi
(sebelum: tanpa header; sesudah deploy worker: `access-control-allow-origin: https://cms.lacosindonesia.com`);
Playwright dengan seluruh `https://api.lacosindonesia.com/**` dicegat fixture — login, tanpa izin,
CRUD portofolio, artikel terjadwal, media upload/hapus, situs (poster + logo), 1440 & 390 px tanpa error
dan tanpa scroll samping.

**Wajib manusia setelah deploy:** login/refresh/logout di domain asli, deploy Pages + DNS, upload R2
end-to-end, AI generate, cron auto-publish, Safari/iOS. Checklist: login → portofolio tambah+foto+publish
→ cek `/public/portfolio` & landing; artikel draft → terjadwal 5 menit → tayang; media upload/hapus;
situs ganti poster → `/public/site-settings` (cache 300 s); logo upload+nama+slug; akun tanpa `marketing`
→ layar tanpa izin.

## 8. Checklist rilis (urutan)
1. **Worker** — merge commit CORS ke `main` → deploy otomatis → curl verifikasi. Jangan lanjut sebelum ini.
2. **Pages project** (dashboard Cloudflare, manusia): Direct Upload, nama **`lacos-cms`**, production branch
   **`main`**, tanpa build setting (deploy oleh `cms.yml`). Atau CLI:
   `npx wrangler pages project create lacos-cms --production-branch main`. Project harus ada sebelum workflow pertama.
3. **Merge** `cms/` + `cms.yml` + docs ke `main` → Action "CMS Pages" → cek "Deployment complete".
   Login dari `*.pages.dev` gagal CORS — normal.
4. **Domain**: project `lacos-cms` → Custom domains → `cms.lacosindonesia.com` → tunggu *Active*.
5. **Uji manual** (§7).
6. (Nanti) gerbang izin server → uji akun marketing & non-marketing (harus 403).

## 9. Risiko
| Risiko | Mitigasi |
|---|---|
| CMS rilis sebelum CORS worker → login 403 | Urutan rilis §8 |
| Preview `*.pages.dev` tidak bisa login | Normal; pakai domain kustom |
| Logout di satu app ikut mengeluarkan app lain | Sama dengan CRM; didokumentasikan |
| Edit bersamaan ERP vs CMS (last-write-wins) | Fase 2 menghapus menu ERP |
| Media Library = bucket bersama termasuk foto produk | Peringatan saat menghapus file di luar folder konten |
| API konten terbuka untuk semua akun login (sudah ada) | L12 |
| Token ERP berubah tanpa regen `cms/tokens.css` | Gate `--check` di `cms.yml` + pengingat di CLAUDE.md |
| Markup port membawa banyak `style=` inline | Diterima di Fase 1 demi paritas |

## 10. Fase 2 & 3 (outline)
**Fase 2** — setelah CMS stabil 1–2 minggu: cabut halaman portfolio/blog/media/logo/hero dari ERP
(`frontend/index.html`, `navigation.js`, `module-manifest.js`, CSS terkait), ganti dengan tautan
"Buka CMS"; pertahankan finishing library & foto produk. Bump `node frontend/tools/asset-version.js`,
jalankan `npm run css`, `css-debt.js`, harness regresi.

**Fase 3** — konten landing yang masih hardcoded (FAQ, ulasan, spesifikasi, Tentang, hotspot) jadi editable:
tabel generik `site_sections(key, data jsonb, published, updated_at)` dengan RLS service_role saja;
expand → deploy → contract; `GET /public/site-sections` (cache 300 s) + `GET/PUT /site-sections/:key`
(gerbang marketing); landing render dari API dengan markup lama sebagai cadangan; prerender bot di catchall
ikut membaca supaya FAQ tetap terindeks. Pratinjau draft: `?preview=1` + iframe di CMS — perlu
`frame-ancestors https://cms.lacosindonesia.com` lewat Pages Function (jangan membuka `X-Frame-Options: DENY` global).
