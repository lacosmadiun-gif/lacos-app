---
name: project-frontend-architecture
description: Arsitektur modular frontend webapp — module loader, CDN lazy-loading, route-split, performance
metadata:
  type: project
---

# Frontend Architecture — Modular JS (Live sejak 2026-06-17)

## Status

Selesai diimplementasi dan deployed. Lighthouse score: 56 → 94 (FCP 4.2s→0.5s, LCP/TTI 6.8s→1.6s).

## Arsitektur

`frontend/index.html` adalah shell document. Semua logic ada di `frontend/modules/`.

**Boot sequence:**
1. `order-workflow.js` (head, sync)
2. `core/app-state.js` (head, sync)
3. `modules/module-manifest.js` — definisi `APP_CDN_LIBS`, `APP_MODULE_SCRIPTS`, `APP_PAGE_MODULES`
4. `modules/module-loader.js` — parallel loader + `ensureLib` / `ensureCss`
5. Semua `APP_MODULE_SCRIPTS` dimuat paralel (`Promise.all`)
6. Page lazy modules dimuat on-demand via `go(page)`

## Eager vs Lazy Modules

**Eager** (`APP_MODULE_SCRIPTS`, ~37 files): core shell, orders, timeline, dashboard, database, products, PDF utils, media. Semua didownload paralel, execution order dijamin oleh `script.async=false` DOM append order.

**Lazy page modules** (`APP_PAGE_MODULES`): dimuat hanya saat halaman pertama kali dibuka.
- `keuangan`: 11 finance files
- `pengadaan`: procurement.js, payables.js
- `settings`: settings.js
- `template`: pdf-template-manager.js, pdf-visual-designer.js
- `portfolio`, `blog`, `media`, `database`, `katalog`, `absensi`

## CDN Lazy-Loading

`APP_CDN_LIBS` di `module-manifest.js` — semua URL CDN terpusat.

Tidak ada CDN `<script>` di `<head>`. Load on-demand:
```js
await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX); // → XLSX ready
await AppModuleLoader.ensureLib(APP_CDN_LIBS.JSPDF);
await AppModuleLoader.ensureLib(APP_CDN_LIBS.JSPDF_AUTO);
await AppModuleLoader.ensureCss(APP_CDN_LIBS.CM_STYLE); // CodeMirror CSS
```

`ensureLib` / `ensureCss` adalah idempotent promise-cached — multiple callers untuk lib yang sama hanya load sekali.

## Key Files

- `frontend/modules/module-manifest.js` — `APP_CDN_LIBS`, `APP_MODULE_SCRIPTS`, `APP_PAGE_MODULES`
- `frontend/modules/module-loader.js` — `loadScripts` (parallel), `ensureLib`, `ensureCss`, `AppModuleLoader`
- `frontend/modules/README.md` — boot rules, load order, domain map
- `frontend/index.html` — shell, preconnect hints, head scripts only

## Batasan Yang Tidak Boleh Diubah

- Scripts adalah **classic browser scripts**, bukan ES modules — globals shared via `window`/`globalScope`
- Execution order harus dijaga untuk TDZ — append order ke DOM = execution order (karena `async=false`)
- Jangan pindah core modules ke lazy tanpa cek semua callsite di boot path
- `calculator.js` dan `user-manager.js` tetap eager — dipanggil di `showApp()` saat boot
- `pdf-render-engine.js` tetap eager — dipanggil dari finance dan product exports lintas halaman

## Why:

**Why:** Sequential `for+await` di module loader lama menambah 52×RTT latency tanpa benefit (HTTP/2 sudah multiplex). CDN 2.2MB blocking render padahal tidak dipakai saat boot. Route-split mengurangi JS yang dieksekusi saat boot untuk user yang tidak pernah buka halaman keuangan/pengadaan.
