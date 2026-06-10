# Brief: Landing Page — Fix Animasi & UI/UX Polish

> Status: SELESAI (commit 8e6e1f4, pushed ke origin/main 2026-06-10). Update file ini setiap selesai 1 step (ubah `[ ]` jadi `[x]`).
> Worker file ini adalah single source of truth — kalau context window habis, baca file ini dan lanjut dari step yang belum dicentang.

## Konteks Proyek

Landing page `lacosindonesia.com` baru direbuild dari SPA monolith ke multi-page static HTML.
Di-serve via Cloudflare Pages, `functions/[[catchall]].js` sebagai routing middleware.

- Static HTML multi-page di `landing/`
- CSS shared: `landing/assets/css/main.css` (~742 baris)
- JS shared: `landing/assets/js/main.js` (~302 baris)
- Inline `<script>` di tiap page untuk logic spesifik halaman
- Dark theme: `--bg-base: #070707`, `--red: #c02428`, font Space Grotesk + Oswald
- Worker API: `https://db-app-worker.lacosmadiun.workers.dev`

### Aturan WAJIB
- DILARANG pakai emoji di UI
- Jangan buat class CSS baru kalau sudah ada equivalent di `main.css`
- Pakai CSS variables yang sudah ada (`--red`, `--bg-base`, `--bg-panel`, `--gray-muted`, `--border`, dll)
- JANGAN redeclare `const API`, `const _scriptLoads`, `let _pendingBrief`, `let _pendingWaMsg`, `let _lbImgs/_lbIdx` — semua sudah ada di `main.js`, inline script share global scope
- Hormati `prefers-reduced-motion` (sudah ada media query di main.css line ~243 — animasi baru harus ikut di-disable di situ kalau relevan)

---

## STEP 1 — [x] Reading progress bar (CSS ada, JS tidak ada)

**File:** `landing/assets/js/main.js`

CSS sudah ada (main.css line ~519):
`#reading-progress { position:fixed; top:0; left:0; height:3px; background:var(--red); width:0%; z-index:1002; transition:width 0.12s linear; }`

Tidak ada JS yang update width → bar selalu 0%. Tambahkan di main.js:

```javascript
// Reading progress bar
(function() {
  const bar = document.getElementById('reading-progress');
  if (!bar) return;
  function update() {
    const doc = document.documentElement;
    const scrolled = doc.scrollTop || document.body.scrollTop;
    const total = doc.scrollHeight - doc.clientHeight;
    bar.style.width = (total > 0 ? Math.min(scrolled / total * 100, 100) : 0) + '%';
  }
  window.addEventListener('scroll', update, { passive: true });
  update();
})();
```

Karena di main.js → otomatis aktif di semua page yang punya `<div id="reading-progress">`.

## STEP 2 — [x] Brands marquee tidak loop (konten tidak diduplikat)

**File:** `landing/assets/js/main.js`, fungsi `loadBrandLogos()` (~line 260-273)

Animasi CSS `scrollBrands` translateX(0) → translateX(-50%). Loop hanya mulus kalau konten DOBEL.
Saat ini `track.innerHTML = html` (single). Fix: `track.innerHTML = html + html;`

CATATAN: cek juga override `loadBrandLogos()` di `landing/index.html` (HOMEPAGE OVERRIDES block, sekitar line 3610-3625) — kemungkinan override ini yang aktif di homepage. Fix duplikasi di KEDUA tempat (main.js dan override di index.html).

Tambah pause-on-hover:
```javascript
const wrap = document.getElementById('brands-marquee-wrap');
const track = document.getElementById('brands-track');
if (wrap && track) {
  wrap.addEventListener('mouseenter', () => track.style.animationPlayState = 'paused');
  wrap.addEventListener('mouseleave', () => track.style.animationPlayState = 'running');
}
```

## STEP 3 — [x] Reviews scroll double-run (2 animation loop konflik)

**Files:** `landing/assets/js/main.js` + `landing/index.html`

- `main.js` line ~276: `initReviewsScroll()` → dipanggil otomatis di DOMContentLoaded (line ~300)
- `index.html` line ~3695-3718: IIFE reviews scroll TERPISAH dengan logic sendiri
- index.html juga punya override `function initReviewsScroll() {}` no-op di HOMEPAGE OVERRIDES

Dua rAF loop bisa konflik transform. Konsolidasi:
1. HAPUS IIFE reviews dari `index.html` (line ~3695-3718, blok `(function() { const wrap = document.getElementById('rv-wrap'); ...`)
2. HAPUS override no-op `initReviewsScroll` dari HOMEPAGE OVERRIDES di index.html
3. PERBAIKI `initReviewsScroll()` di main.js jadi versi lengkap:

```javascript
function initReviewsScroll() {
  const wrap = document.getElementById('rv-wrap');
  if (!wrap) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const cols = [0, 1, 2].map(i => document.getElementById('rv-col-' + i)).filter(Boolean);
  if (!cols.length) return;
  const speeds = [0.40, 0.62, 0.50];
  const pos = cols.map(() => 0);
  let paused = false;
  wrap.addEventListener('mouseenter', () => paused = true);
  wrap.addEventListener('mouseleave', () => paused = false);
  function tick() {
    if (!paused) {
      cols.forEach((col, i) => {
        pos[i] -= speeds[i];
        const half = col.scrollHeight / 2;
        if (-pos[i] >= half) pos[i] = 0;
        col.style.transform = 'translateY(' + pos[i] + 'px)';
      });
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
```

PENTING: kolom reviews pakai id `rv-col-0/1/2` (BUKAN querySelectorAll `.reviews-col` seperti versi lama main.js).

## STEP 4 — [x] Hero video fallback kalau DB kosong

**File:** `landing/index.html`, HOMEPAGE OVERRIDES block, override `loadSiteSettings()` (~line 3609-3617)

Video src dari `/public/site-settings` field `hero_video_url`. Kalau null → video hitam.
Fix di override:
```javascript
const url = d.hero_video_url;
const v = document.getElementById('hero-video-el');
if (v) {
  if (url) { v.src = url; }
  else { v.style.display = 'none'; }  // fallback: sembunyikan, hero-overlay gradient tetap tampil
}
```
Juga handle fetch error (catch) dengan menyembunyikan video element.

CATATAN: ada juga fungsi `loadSiteSettings` versi lama di index.html (~line 3543) — yang aktif adalah yang TERAKHIR dideklarasi (override menang). Jangan bingung; edit yang di HOMEPAGE OVERRIDES block.

## STEP 5 — [x] Nav scroll state

**Files:** `landing/assets/js/main.js` + `landing/assets/css/main.css`

JS (main.js):
```javascript
// Nav scrolled state
(function() {
  const nav = document.querySelector('nav');
  if (!nav) return;
  window.addEventListener('scroll', () => {
    nav.classList.toggle('scrolled', window.scrollY > 80);
  }, { passive: true });
})();
```

CSS (main.css, dekat rule `nav` yang ada di ~line 135):
```css
nav.scrolled { background: rgba(7,7,7,0.97); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
```

## STEP 6 — [x] Page fade-in

**File:** `landing/assets/css/main.css`

```css
body { animation: pageFadeIn 0.35s ease-out; }
@keyframes pageFadeIn { from { opacity: 0; } to { opacity: 1; } }
```
(Tanpa translateY — menghindari layout shift pada elemen fixed seperti nav/wa-bubble.)
Pastikan di blok `prefers-reduced-motion` animasi ini ikut mati (sudah ter-cover oleh rule `*` yang ada).

## STEP 7 — [x] Back-to-top button

**Files:** `main.js` + `main.css` (JANGAN tambah HTML manual ke semua page — inject via JS biar konsisten)

main.js:
```javascript
// Back to top button
(function() {
  const btn = document.createElement('button');
  btn.id = 'back-to-top';
  btn.setAttribute('aria-label', 'Kembali ke atas');
  btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="18 15 12 9 6 15"/></svg>';
  btn.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  document.body.appendChild(btn);
  window.addEventListener('scroll', () => {
    btn.classList.toggle('show', window.scrollY > 400);
  }, { passive: true });
})();
```

main.css:
```css
#back-to-top {
  position: fixed; bottom: 96px; right: 24px; width: 44px; height: 44px;
  border-radius: 50%; border: 1px solid var(--border); background: var(--bg-panel);
  color: var(--white); cursor: pointer; display: flex; align-items: center; justify-content: center;
  opacity: 0; visibility: hidden; transform: translateY(8px); transition: 0.25s; z-index: 999;
}
#back-to-top.show { opacity: 1; visibility: visible; transform: translateY(0); }
#back-to-top:hover { border-color: var(--red); color: var(--red); }
```
Posisi bottom 96px supaya tidak nutup `.wa-bubble` (yang ada di kanan bawah).

## STEP 8 — [x] Reading time di artikel

**File:** `landing/media/article.html`, fungsi `renderArticle()`

Setelah variable `date`, tambah:
```javascript
const words = ((a.konten || '') + ' ' + (a.ringkasan || '')).trim().split(/\s+/).filter(Boolean).length;
const readMin = Math.max(1, Math.round(words / 200));
```
Di template `.article-meta`, setelah date span tambah:
```javascript
`<span class="article-date">${readMin} menit baca</span>`
```

## STEP 9 — [x] Verifikasi portfolio hover overlay (sudah ada di main.css — tidak perlu perubahan)

**File:** `landing/assets/css/main.css`

Cek apakah rules berikut ADA. Kalau belum, tambahkan:
```css
.portfolio-card:hover .portfolio-overlay { opacity: 1; }
.portfolio-card:hover .portfolio-overlay h3 { transform: translateY(0); }
```
(`.portfolio-overlay` ada di ~line 457 dengan `opacity: 0`.)

## STEP 10 — [x] Verifikasi menyeluruh

1. `grep -n "initReviewsScroll" landing/index.html` → tidak boleh ada IIFE reviews lagi, tidak boleh ada override no-op
2. `grep -c "html + html" landing/assets/js/main.js` → minimal 1 (marquee duplikat)
3. Pastikan tidak ada `const`/`let` redeclaration baru di inline script
4. Cek file HTML lain (`portfolio.html`, `shop.html`, `kontak.html`, `media/index.html`, 5 layanan) tetap load `main.js` → fitur baru (progress bar, back-to-top, nav scrolled) otomatis aktif di semua

## STEP 11 — [x] Commit + push (8e6e1f4)

```
git add landing/
git commit -m "fix(landing): restore animations + UX polish — progress bar, marquee loop, reviews scroll, hero fallback, back-to-top"
git push origin main
```
CF Pages auto-deploy (watch path `landing/**`... CATATAN: cek dulu apakah project landing punya watch path sendiri; kalau ragu langsung push saja, CF Pages project `lacos-landing` ter-trigger dari push ke main).

---

## JANGAN DIUBAH
- `functions/[[catchall]].js` (routing — baru difix, jangan disentuh)
- `_redirects`, `_headers`
- Endpoint API yang dipanggil
- Struktur HTML section/IDs yang ada
- Fungsi simulator/kalkulasi/neon/PDF di index.html
- File di luar `landing/` (kecuali file brief ini untuk update checklist)
