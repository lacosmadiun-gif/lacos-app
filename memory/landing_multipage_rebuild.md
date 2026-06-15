# Landing Multipage Rebuild

Last updated: 2026-06-10

## Tujuan

Rebuild `landing/` dari SPA monolith (`landing/index.html` 5940 baris) menjadi struktur multi-page HTML statis agar Google bisa index setiap halaman secara langsung tanpa JavaScript.

## Keputusan Desain

- Pakai tampilan yang sama (dark theme, `--red: #c02428`) — tidak ada redesign
- Tambah 5 halaman layanan: Neon Box, Huruf Timbul, Banner/Spanduk, Stiker Cutting, Akrilik
- Content layanan dibuat dari AI dulu, bisa diupdate setelah
- Halaman: Beranda, Portfolio, Shop, Media, Kontak, + 5 Layanan
- CSS dan JS shared disimpan di `landing/assets/`

## Status File

| File | Status | Catatan |
|---|---|---|
| `landing/assets/css/main.css` | **DONE** | 742 baris. Extracted dari monolith + tambahan CSS layanan & footer 4-kolom |
| `landing/assets/js/main.js` | **DONE** | 302 baris. Shared functions. Beberapa fungsi sengaja akan di-override di index.html (lihat catatan di bawah) |
| `landing/index.html` | **DONE** | 5941→3732 baris. Style block removed, SPA pages removed, footer 4-col, Layanan section, main.js linked, function overrides added |
| `landing/portfolio.html` | **DONE** | Full grid, brand filter pills, ?brand= URL param, lightbox |
| `landing/shop.html` | **DONE** | Show/hide panel product detail, filter + search |
| `landing/kontak.html` | **DONE** | Info panel + WhatsApp CTA form |
| `landing/media/index.html` | **DONE** | 2-col portal (main grid + sidebar), real href links |
| `landing/layanan/neon-box.html` | **DONE** | Hero, pros, FAQ, CTA |
| `landing/layanan/huruf-timbul.html` | **DONE** | Hero, pros, FAQ, CTA |
| `landing/layanan/banner-spanduk.html` | **DONE** | Hero, pros, FAQ, CTA |
| `landing/layanan/stiker-cutting.html` | **DONE** | Hero, pros, FAQ, CTA |
| `landing/layanan/akrilik.html` | **DONE** | Hero, pros, FAQ, CTA |
| `landing/sitemap.xml` | **BELUM** | Update setelah semua page jadi |

## Catatan main.js — Fungsi yang Harus Di-Override di index.html

`main.js` punya beberapa fungsi dengan endpoint/behavior yang salah untuk homepage, harus di-override via inline script di `index.html`:

| Fungsi | Masalah | Override di index.html |
|---|---|---|
| `loadSiteSettings()` | Pakai `/public/settings` (salah) | Override ke `/public/site-settings` |
| `loadBrandLogos()` | Pakai `/public/portfolio/brands` (salah) | Override ke `/public/brand-logos` |
| `renderBrandLogoMarquee()` | Tidak punya `filterPortfolioByBrand` override | Override + gunakan `filterPortfolioByBrand` yang navigasi ke `/portfolio?brand=` |
| `initReviewsScroll()` | Versi delta-time tanpa pause-on-hover | Override ke no-op; gunakan IIFE pause-on-hover di bawah init |
| `filterPortfolioByBrand()` | Memanggil `goPage('portfolio')` (SPA) | Override ke `location.href = '/portfolio?brand=' + encodeURIComponent(slug)` |
| `renderMediaHome()` | Menggunakan `onclick="openArticle()"` | Override ke `<a href="/media/slug">` biasa |
| `handleUpload()` | Referensi ke `pdf-img-ref`, `pdf-img-design`, dll. (dead elements) | Override — hanya gunakan `preview-ref`, `preview-design`, `preview-img` |

## Fungsi Yang Hanya Ada di index.html (Inline Script)

Tidak masuk ke main.js karena spesifik homepage:
- Semua neon box functions (calculateNeon, _renderNeonUI, NEON_FONTS, dll.)
- Simulator functions (loadCatalog, calculate, pickProd, renderOptionGroups, dll.)
- Portfolio loaders (loadPortfolio, renderPortfolioHome, buildPortfolioCard)
- Media loaders (loadMedia, renderMediaHome — dengan override)
- Shop loaders (loadShop, buildShopCard, buildShopCardHome, renderShopHome — dengan override)
- PDF generator (_generatePdf, _doDownloadBrief, _PDF_DEFAULT_TEMPLATES, dll.)
- Isometric configurator (_isoBox, updateCfgPreview, dll.)
- Deep link builder (_buildDeepLink, _readDeepLink, _restoreSimState)

## Struktur index.html Yang Direncanakan

### Head
- Meta tags, GA (`GT-K58MM6M` + `G-1B05M2SMNS`), JSON-LD LocalBusiness+WebSite
- `<link rel="stylesheet" href="/assets/css/main.css">` (ganti inline style 2173 baris)
- Font preloads, preconnects, favicon

### Body — HTML Sections
1. `#reading-progress` + `#float-share`
2. `<nav>` — real `<a href>` links (bukan SPA data-page)
3. WA bubble, orderModal, waConfirmModal, lightbox, pdf-render-container, toast-container
4. Hero section (video hero, CTA buttons)
5. Brands marquee (`#brands-track`)
6. **[BARU] Layanan section** — 5 `.layanan-card` dengan SVG icon (NO emoji):
   - Neon Box → `/layanan/neon-box`
   - Huruf Timbul → `/layanan/huruf-timbul`
   - Banner & Spanduk → `/layanan/banner-spanduk`
   - Stiker Cutting → `/layanan/stiker-cutting`
   - Akrilik → `/layanan/akrilik`
7. Simulator section (`#sim-section`) — HTML sama persis dengan original
8. Media highlight (`#media-highlight`) — button link ke `/media`
9. Portfolio highlight (`#portfolio-highlight`) — button link ke `/portfolio`
10. Reviews section (`#reviews`) — 3 kolom review cards (duplicate untuk loop)
11. Shop highlight (`#shop-highlight`) — button link ke `/shop`
12. CTA section
13. Footer 4 kolom menggunakan `.footer-inner` grid

### Scripts
1. `<script src="/assets/js/main.js"></script>`
2. Inline script — semua overrides + fungsi simulator + loaders + INIT

### Init Order (inline script)
```
loadSiteSettings();
loadBrandLogos();
loadShop();
loadPortfolio();
loadMedia();
loadCatalog();
initReveal();
// + IIFE reviews pause-on-hover
```

## API & Constants

- `API = 'https://db-app-worker.lacosmadiun.workers.dev'`
- WA: `+6281803390888`
- Logo: `https://i.imgur.com/Rshbnt1.png`
- GA: `GT-K58MM6M` + `G-1B05M2SMNS`
- Base URL: `https://lacosindonesia.com`
- `NEON_HARGA_PER_CM = 2100`, `NEON_MIN_CM = 100`

## Execution Plan — index.html (Approach: Surgical Edit via PowerShell)

### Kenapa PowerShell, bukan rewrite
- File baru ~3500 baris. Generate 3500 baris = ~20k output tokens → melebihi limit.
- Solusi: modifikasi file ORIGINAL via PowerShell (server-side, tidak pakai output tokens besar).

### Step 1 — PowerShell script (1 Bash call)
Atomik, handle semua perubahan besar:

**HTML changes:**
1. Remove `<style>...</style>` 2173 baris → replace dengan `<link rel="stylesheet" href="/assets/css/main.css">`
2. Fix nav logo: hapus `onclick="goPage('home')"`, wrap img dalam `<a href="/">`
3. Add `style="display:none"` ke `<div id="float-share">`
4. Fix 3 tombol SPA → `<a href>`:
   - `goPage('media')` → `<a href="/media">`
   - `goPage('portfolio')` → `<a href="/portfolio">`
   - `goPage('shop')` → `<a href="/shop">`
5. Remove SPA page divs: dari `<!-- SHOP PAGE` sampai tepat sebelum `<!-- FOOTER` (pakai regex `(?s)`)
6. Replace old 1-kolom footer → 4-kolom `.footer-inner` footer

**JS inline script changes:**
7. Remove 5 const/let yang redeclaration dari main.js:
   - `const API = ...`
   - `const _scriptLoads = {}`
   - `let _pendingBrief = false`
   - `let _pendingWaMsg = null`
   - `let _lbImgs = [], _lbIdx = 0`
8. Remove `links.forEach(link => { link.addEventListener('click', e => { e.preventDefault(); ...goPage...` — ini BREAK nav!
9. Remove `initPageFromUrl()` dari init sequence (line ~5907)
10. Add `<script src="/assets/js/main.js"></script>` sebelum `<script>` inline

### Step 2 — Edit calls (4-5 calls, each small)
Setelah PowerShell selesai, gunakan Edit tool untuk content baru:

1. **Insert Layanan section** setelah brands marquee (5 `.layanan-card` dengan SVG icon)
2. **Override functions** di bagian atas inline script (tambahkan setelah `<script>`):
   - `loadSiteSettings()` — endpoint benar
   - `loadBrandLogos()` — endpoint benar
   - `renderBrandLogoMarquee()` — gunakan pfData
   - `renderMediaHome()` — real `<a href>` links
   - `handleUpload()` — hapus dead element refs
   - `buildCatTabs()` — null check
   - `renderProductCards()` — null check
   - `filterPortfolioByBrand()` — redirect ke `/portfolio?brand=`
   - `initReviewsScroll()` — no-op
3. **Add stubs** setelah overrides:
   - `function goPage(id) {}`
   - `function goBack() { history.back(); }`
   - `function openArticle(slug) { location.href = '/media/' + encodeURIComponent(slug); }`
   - `function openProductDetail(id) { location.href = '/shop'; }`
4. **Replace old init sequence** (baris `initPageFromUrl()` sudah dihapus di Step 1, ini pastikan Reviews IIFE ada)

### Step 3 — Verify + commit
- Cek line count
- Cek tidak ada `const API` redeclaration
- Cek Layanan section ada
- git add + commit + push

---

## Original index.html Reference Lines

Untuk referensi saat menulis ulang (jangan hapus original sebelum semua page jadi):
- Head: lines 1-165
- CSS inline (jangan dipakai lagi): lines 166-2337
- HTML body structure: lines 2338-2956
- JavaScript: lines 2957-5934
- Toast container: lines 5935+

## Review Speeds (pause-on-hover IIFE)
```js
const speeds = [0.40, 0.62, 0.50];
```

## NEON_FONTS Array (12 fonts)
```js
const NEON_FONTS = [
  { key: 'Sacramento',    label: 'Sacramento',    type: 'script', weight: '400', sample: 'Sacramento',    lineHeight: 0.82 },
  { key: 'GreatVibes',    label: 'Great Vibes',   type: 'script', weight: '400', sample: 'Great Vibes',   lineHeight: 0.80 },
  { key: 'PinyonScript',  label: 'Pinyon Script', type: 'script', weight: '400', sample: 'Pinyon Script', lineHeight: 0.78 },
  { key: 'AlexBrush',     label: 'Alex Brush',    type: 'script', weight: '400', sample: 'Alex Brush',    lineHeight: 0.80 },
  { key: 'Allura',        label: 'Allura',        type: 'script', weight: '400', sample: 'Allura',        lineHeight: 0.82 },
  { key: 'DancingScript', label: 'Dancing Script',type: 'script', weight: '400', sample: 'Dancing Script',lineHeight: 0.85 },
  { key: 'Raleway',       label: 'Raleway',       type: 'sans',   weight: '200', sample: 'Raleway',       lineHeight: 1.05 },
  { key: 'JosefinSans',   label: 'Josefin Sans',  type: 'sans',   weight: '100', sample: 'Josefin Sans',  lineHeight: 1.05 },
  { key: 'Montserrat',    label: 'Montserrat',    type: 'sans',   weight: '200', sample: 'Montserrat',    lineHeight: 1.05 },
  { key: 'Poppins',       label: 'Poppins',       type: 'sans',   weight: '100', sample: 'Poppins',       lineHeight: 1.05 },
  { key: 'Nunito',        label: 'Nunito',        type: 'sans',   weight: '200', sample: 'Nunito',        lineHeight: 1.05 },
  { key: 'Outfit',        label: 'Outfit',        type: 'sans',   weight: '200', sample: 'Outfit',        lineHeight: 1.05 },
];
```
