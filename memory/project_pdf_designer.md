# PDF Visual Designer — LIVE

Status: **Sudah dibangun dan di-deploy ke production** di `frontend/index.html`.

---

## Arsitektur

- **Renderer**: JSON → jsPDF langsung (bukan html2canvas). Fungsi: `renderDesignToPdf(designJson, data, filename, { preview })`
- **Storage**: kolom `design_json JSONB` di tabel `pdf_templates` (kolom `html`/`css` tetap ada untuk backward compat)
- **Path render di `generatePdf()`**: `design_json` → html Handlebars → `fallbackFn()` legacy
- **Canvas designer**: overlay fullscreen dengan toolbar, canvas A4 scaled, property panel kanan
- **Shortcut**: Ctrl+Z/Y (undo/redo), Delete, Ctrl+S (save), Ctrl+D (duplicate), Ctrl+]/[ (layer order), Spacebar (pan), Shift+click (multi-select)

## Custom Fonts

Registry di `_PDF_CUSTOM_FONTS` (dalam `frontend/index.html`, sekitar line 11470):
```js
const _PDF_CUSTOM_FONTS = {
  'plus-jakarta-sans': { label: 'Plus Jakarta Sans', normal: '...ttf', bold: '...ttf' },
  'outfit': { label: 'Outfit', normal: '...ttf', bold: '...ttf' },
  'fraunces': { label: 'Fraunces', normal: '...ttf', bold: '...ttf' },
};
```

Font di-fetch lazy saat PDF pertama kali di-generate, di-cache di `_pdfFontCache`. Canvas designer load via Google Fonts CSS. Untuk tambah font baru: tambah entry di `_PDF_CUSTOM_FONTS`, tambah opsi di `fontSel` selector di `_dsRenderProps()`, update `_fMap` di `_dsElDiv()`, dan tambah ke Google Fonts CSS URL di `_dsBuildOverlay()`.

---

## Cara Tambah Variabel Baru dari Modul Lain

Perlu update **2 tempat** di `frontend/index.html`:

### 1. `_TPL_VARS` — variabel yang muncul di dropdown elemen `variable` di designer

Lokasi: sekitar line 11438.

```js
const _TPL_VARS = {
  invoice: [
    ...existing vars...,
    ['nama_variabel_baru', 'Label yang muncul di UI'],
  ],
};
```

### 2. `_TPL_SAMPLE_DATA` — data dummy untuk Preview PDF di designer

Lokasi: sekitar line 11431.

```js
const _TPL_SAMPLE_DATA = {
  invoice: {
    ...existing fields...,
    nama_variabel_baru: 'nilai contoh untuk preview',
  },
};
```

### 3. Pastikan data real dikirim ke `renderDesignToPdf`

Cek di wrapper function masing-masing (contoh `printNota()`): pastikan property baru masuk ke object `data` yang dipasskan ke `generatePdf('invoice', data, ...)`.

---

## Batasan yang TIDAK BOLEH Diubah

1. **Signature `generatePdf(type, data, filename, fallbackFn)`** — dipanggil oleh `printNota()`, `exportProdPDF()`, `exportLaporanPDF()`
2. **Route `GET /public/pdf-templates/active/:type`** di worker — dipakai landing page tanpa auth
3. **Kolom `html` dan `css`** di `pdf_templates` — jangan di-drop, backward compat
4. **Legacy functions** `_printNotaLegacy()`, `_exportProdPDFLegacy()`, `_exportLaporanPDFLegacy()` — fallback jika tidak ada active template

**Why:** Landing page `lacosindonesia.com` bergantung pada worker route ini. Breaking change = brief PDF di landing mati untuk semua user.
