---
name: PDF Visual Designer — Rencana & Status
description: Arsitektur, status implementasi, dan rencana sesi berikutnya untuk sistem visual designer PDF template Lacos
type: project
originSessionId: 476957b3-2ac2-426b-905b-ca321bdde61c
---
# PDF Template System — Status & Next Session Plan

## ⛔ CRITICAL — BACA INI DULU SEBELUM APAPUN

Sistem PDF template sudah **live di production**. Landing page `lacosindonesia.com` sudah bergantung pada Worker dan DB. Salah touch = PDF di landing page mati untuk semua user.

### Hal yang DILARANG KERAS diubah:
1. **Signature `generatePdf(type, data, filename, fallbackFn)`** di `frontend/index.html` — dipanggil oleh `printNota()`, `exportProdPDF()`, `exportLaporanPDF()`. Ubah signature = semua PDF webapp rusak.
2. **Route `GET /public/pdf-templates/active/:type`** di `worker/index.js` — dipanggil oleh landing page tanpa auth. Hapus/rename = brief PDF di landing mati.
3. **Kolom `html` dan `css`** di tabel `pdf_templates` — JANGAN di-drop. Tambah kolom baru `design_json`, tapi `html`/`css` tetap ada untuk backward compat.
4. **Fungsi `_printNotaLegacy()`, `_exportProdPDFLegacy()`, `_exportLaporanPDFLegacy()`** di frontend — ini fallback jika tidak ada active template. Hapus = crash saat tidak ada template.
5. **Fungsi `_generatePdf()` dan `_doDownloadBrief()`** di `landing/index.html` — sudah production.

### Prinsip kerja untuk sesi ini:
- **EXTEND, jangan REPLACE.** Tambah `design_json` di samping `html`/`css` yang sudah ada.
- `generatePdf()` harus tetap support 3 path: `design_json` (baru) → html Handlebars (existing) → `fallbackFn()` (legacy).
- Test renderer JSON baru dengan hardcoded data dulu SEBELUM menyentuh wrapper functions yang sudah ada.

---

## Konteks
Lacos butuh kontrol penuh atas desain semua dokumen PDF: Brief Estimasi (landing), Invoice/Nota, Laporan Produk, Laporan Keuangan (webapp). Saat ini sudah dibangun sistem template berbasis HTML+Handlebars+CodeMirror, tapi user memutuskan ingin pendekatan **visual drag-and-drop designer** seperti Accurate.id — bukan raw HTML/CSS editor.

---

## Apa yang SUDAH dibangun & di-deploy (jangan diubah, ini fallback)

### Supabase — tabel `pdf_templates`
```sql
CREATE TABLE pdf_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type        TEXT NOT NULL,   -- 'brief' | 'invoice' | 'laporan_produk' | 'laporan_keuangan'
  name        TEXT NOT NULL,
  html        TEXT NOT NULL DEFAULT '',
  css         TEXT NOT NULL DEFAULT '',
  sample_data JSONB,
  is_active   BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);
```

### Worker (`worker/modules/pdf-templates-handler.js`) — SUDAH DEPLOY
Routes:
- `GET  /pdf-templates`                   → list semua (admin)
- `GET  /pdf-templates/active/:type`      → ambil active template (auth)
- `GET  /public/pdf-templates/active/:type` → tanpa auth (untuk landing page)
- `POST /pdf-templates`                   → buat template baru
- `PUT  /pdf-templates/:id`               → update html/css/name/sample_data
- `DELETE /pdf-templates/:id`             → hapus (reject jika is_active=true)
- `POST /pdf-templates/:id/activate`      → set active, deactivate semua type yang sama

File: `worker/modules/pdf-templates-handler.js`
Router: `worker/modules/router-compose.js`
Worker index: `worker/index.js` (import + instantiate + composeProtectedRoutes)

### Frontend (`frontend/index.html`) — SUDAH DEPLOY
Sudah ada:
- CDN: Handlebars 4.7.8, CodeMirror 5.65.16 (htmlmixed+css mode), html2canvas 1.4.1, QRCode.js
- `_PDF_DEFAULT_TEMPLATES` const: HTML string fallback untuk 4 types
- `_TPL_SAMPLE_DATA` const: sample data per type untuk preview
- `_TPL_VARS` const: daftar variabel per type untuk panel editor
- `_initPdfHandlebars()`: register helpers (rupiah, date_id, upper, ifEq)
- `_qrToDataUrl(url)`: generate QR sebagai base64 data URL
- `generatePdf(type, data, filename, fallbackFn)`: engine utama — fetch active template dari Worker, compile Handlebars, render via html2canvas, save PDF. Fallback ke `fallbackFn()` jika tidak ada active template
- `#pdf-render-container`: hidden div untuk render HTML ke DOM sebelum html2canvas
- Sidebar item **Template** (admin only, icon SVG)
- `page-template` HTML dengan tab per type
- Full Template module: `loadPdfTemplates()`, `rPdfTemplateList()`, `openPdfTemplateEditor()`, CodeMirror init, `savePdfTemplate()`, `activatePdfTemplate()`, `deletePdfTemplate()`, `previewPdfTemplate()`
- **Integrasi ke fungsi PDF existing:**
  - `printNota()` → wrapper baru yang build data object dari `_oj/_ojItems/_ojPays`, call `generatePdf('invoice', data, ..., _printNotaLegacy)`
  - `exportProdPDF(id)` → wrapper baru, call `generatePdf('laporan_produk', data, ..., () => _exportProdPDFLegacy(id))`
  - `exportLaporanPDF()` → wrapper baru, call `generatePdf('laporan_keuangan', data, ..., _exportLaporanPDFLegacy)`
  - Legacy functions di-rename ke `_printNotaLegacy()`, `_exportProdPDFLegacy()`, `_exportLaporanPDFLegacy()`

### Landing (`landing/index.html`) — SUDAH DEPLOY
- CDN: Handlebars 4.7.8 (deferred)
- `#pdf-render-container` div
- `_PDF_DEFAULT_TEMPLATES.brief`: HTML Handlebars template default brief
- `_initPdfHandlebars()`, `_qrToDataUrl()`, `_generatePdf(type, data, filename)`
- `_doDownloadBrief()`: build data object dari state simulator, call `_generatePdf('brief', data, filename)`
- Fetch dari `${WORKER_URL}/public/pdf-templates/active/brief` (public, no auth)

### Zero Regression
Jika tidak ada active template di DB, `generatePdf()` otomatis call `fallbackFn()` (jsPDF autotable legacy) sehingga PDF tetap bisa digenerate.

---

## Apa yang AKAN DIBANGUN di sesi berikutnya — Opsi A: Visual Designer

### Referensi
File Accurate.id yang disimpan user ada di:
`C:\Users\kalon\Downloads\Faktur Penjualan Lacos - Default_files\`
`C:\Users\kalon\Downloads\Faktur Penjualan Lacos - Default.html`

Key files untuk dipelajari (jangan di-copy karena proprietary):
- `rd-app.js`, `rd-band.js`, `rd-element.js`, `rd-label.js`, `rd-variable.js` → pola MVVM
- `rd-executor.js` → cara render design JSON ke output
- `rd-style.css` → tampilan canvas designer
- `design.json` (dalam `.apl` ZIP) → format data yang perlu dipahami
- Framework: jQuery + Knockout.js + lz-string (compression)

### Konsep Visual Designer yang Akan Dibangun

**Arsitektur rendering baru**: JSON → jsPDF langsung (ganti html2canvas, lebih presisi)

**Design data format (JSON schema)**:
```json
{
  "version": 1,
  "pageWidth": 210,
  "pageHeight": 297,
  "marginTop": 10,
  "marginBottom": 10,
  "marginLeft": 15,
  "marginRight": 15,
  "bands": [
    {
      "id": "band_header",
      "type": "header",
      "height": 60,
      "elements": [...]
    },
    {
      "id": "band_detail",
      "type": "detail",
      "height": 8,
      "dataSource": "items",
      "elements": [...]
    },
    {
      "id": "band_footer",
      "type": "footer",
      "height": 40,
      "elements": [...]
    }
  ]
}
```

**Element types yang perlu diimplementasikan**:
```json
{ "id": "uuid", "type": "label",     "x": 0, "y": 0, "w": 80, "h": 8,  "value": "NOTA PENJUALAN", "fontFamily": "helvetica", "fontSize": 14, "bold": true, "italic": false, "underline": false, "align": "center", "vAlign": "middle", "color": "#000000", "bgColor": null, "border": null }
{ "id": "uuid", "type": "variable",  "x": 0, "y": 10, "w": 80, "h": 6, "expression": "nomor_order", "pattern": null, "fontFamily": "helvetica", "fontSize": 9, "bold": false, "align": "left", "color": "#333333" }
{ "id": "uuid", "type": "line",      "x": 0, "y": 55, "w": 180, "h": 0, "thickness": 0.3, "color": "#cccccc", "horizontal": true, "style": "solid" }
{ "id": "uuid", "type": "rectangle", "x": 0, "y": 0,  "w": 180, "h": 10, "fillColor": "#f5f5f5", "borderColor": "#cccccc", "borderWidth": 0.3 }
{ "id": "uuid", "type": "image",     "x": 140, "y": 5, "w": 40, "h": 15, "src": "data:image/...base64...", "fit": "contain" }
{ "id": "uuid", "type": "qr",        "x": 140, "y": 30, "w": 25, "h": 25, "expression": "qr_url" }
```

**UI Layout Designer**:
```
┌─────────────────────────────────────────────────────────────┐
│ [✕ Tutup]  Brief Estimasi — "Default Dark"   [Preview] [💾] │
├──────────┬──────────────────────────────────┬───────────────┤
│ Toolbar  │         Canvas A4                │  Properties   │
│ ──────── │  ┌────────────────────────────┐  │  ──────────── │
│ [Label]  │  │ ▓▓ HEADER ▓▓▓▓▓▓▓▓▓▓▓▓▓▓ │  │ Position X,Y │
│ [Var]    │  │  □label □var □line         │  │ Size W×H     │
│ [Line]   │  │                            │  │ Font Name    │
│ [Rect]   │  ├────────────────────────────┤  │ Font Size    │
│ [Image]  │  │ ░░ DETAIL (items) ░░░░░░░ │  │ Bold Italic  │
│ [QR]     │  │  □var □var □var            │  │ Color        │
│ ──────── │  ├────────────────────────────┤  │ BG Color     │
│ Zoom +/- │  │ ▒▒ FOOTER ▒▒▒▒▒▒▒▒▒▒▒▒▒▒ │  │ Align        │
│ ──────── │  │  □var □line □label         │  │ Expression   │
│ [Undo]   │  └────────────────────────────┘  │ Pattern      │
│ [Redo]   │                                  │              │
│ [Delete] │   Klik element → select          │ [Variables]  │
│          │   Drag → move                    │ nomor_order  │
│          │   Drag handle → resize           │ customer_nama│
└──────────┴──────────────────────────────────┴───────────────┘
```

**Renderer (JSON → jsPDF)**:
```javascript
async function renderDesignToPdf(designJson, data, filename) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const { bands, marginLeft: mL, marginTop: mT } = designJson;
  let yOffset = mT;
  for (const band of bands) {
    if (band.type === 'detail') {
      const rows = data[band.dataSource] || [];
      for (const row of rows) {
        for (const el of band.elements) renderElement(doc, el, mL, yOffset, { ...data, ...row });
        yOffset += band.height;
      }
    } else {
      for (const el of band.elements) renderElement(doc, el, mL, yOffset, data);
      yOffset += band.height;
    }
  }
  doc.save(filename);
}
```

**Storage**: Tambah kolom `design_json JSONB` ke tabel `pdf_templates` di Supabase.
Kolom `html` dan `css` tetap ada untuk backward compat (HTML+Handlebars fallback).
Active template bisa punya `design_json` atau `html` — renderer cek `design_json` dulu.

### Files yang Perlu Dimodifikasi

| File | Perubahan |
|---|---|
| Supabase | `ALTER TABLE pdf_templates ADD COLUMN design_json JSONB` |
| `worker/modules/pdf-templates-handler.js` | Tambah `design_json` ke GET response dan PUT/POST payload |
| `frontend/index.html` | Replace CodeMirror editor modal dengan visual designer canvas |

### Implementation Phases untuk Sesi Berikutnya

**Phase 1 — DB + Worker update** (1 jam)
1. Tambah kolom `design_json JSONB` ke `pdf_templates` via Supabase MCP
2. Update handler: sertakan `design_json` di semua GET/POST/PUT
3. Deploy worker

**Phase 2 — Renderer JSON→jsPDF** (1 jam)
4. Tulis `renderDesignToPdf(designJson, data, filename)` di frontend
5. Update `generatePdf()` agar coba `design_json` dulu, fallback ke html Handlebars, fallback ke legacy
6. Test dengan hardcoded sample design JSON

**Phase 3 — Canvas Designer UI** (3-4 jam)
7. HTML: canvas area (scaled A4), toolbar kiri, property panel kanan
8. JS: drag-drop elements, resize handles, selection
9. Bands: header/detail/footer visually distinct, resize band height
10. Element rendering di canvas (live preview while editing)
11. Property editor: update on select, reflect back to element

**Phase 4 — Persistence + Integration**
12. Save/load design JSON dari Worker
13. Default design JSON per type (equivalent dari `_PDF_DEFAULT_TEMPLATES`)
14. Variables panel per type (sudah ada di `_TPL_VARS`)
15. Import/export `.json` file

**Phase 5 — Deploy**
16. Deploy worker, frontend

---

## Status Saat Ini (Phase 1–5 SELESAI)

Phase 1–5 sudah selesai dan di-deploy ke production. Visual Designer sudah live di webapp.

---

## Phase 6 — Visual Designer QoL & Fixes (Next)

### Bug Fixes
- [ ] **Canvas margin offset** — elemen di x=0 harus aligned ke margin line, bukan tepi canvas. Fix: `_dsElDiv` di-offset `(mL + el.x) * scale`; `cumPxH` mulai dari `mT * scale`.

### QoL Features (urutan prioritas)
- [ ] **Snapping to grid** — saat drag/resize, round ke kelipatan 0.5mm. Toggle on/off di toolbar. Effort: kecil.
- [ ] **Multi-select (Shift+click)** — `_dsSelElId` jadi array, move/delete semua sekaligus. Effort: medium.
- [ ] **Align tools** — depends on multi-select. Left/center/right/top/middle/bottom align. Effort: medium.
- [ ] **Layer panel** — list elemen per band, drag reorder (array index = z-order), Bawa ke Depan/Belakang buttons. Effort: besar.
- [ ] **Lock element** — flag `locked: true` di element, skip drag/select jika locked. Effort: kecil.
- [ ] **Duplicate element (Ctrl+D)** — copy selected element dengan offset +2mm x/y. Effort: kecil.
- [ ] **Drag/resize constraints** — elemen tidak bisa keluar band (clamp y ke [0, band.height - el.h]) dan tidak bisa keluar area margin (clamp x ke [0, pageWidth - mL - mR - el.w]). Berlaku juga saat resize.

---

## Variables per Document Type (sudah ada di `_TPL_VARS`)

### `brief`
`produk`, `varian`, `finishing`, `dimensi`, `panjang_led`, `backboard`, `mode`, `tinggi_huruf`, `jumlah`, `luas`, `total`, `tanggal`, `nomor`, `qr_dataurl`, `catatan`, `rows[]` (array: label+value)

### `invoice`
`nomor_order`, `customer_nama`, `customer_telp`, `tanggal_order`, `status`, `items[]` (nama/qty/satuan/harga/subtotal), `subtotal`, `diskon_pct`, `diskon_nom`, `total`, `dp`, `sisa`, `catatan`, `operator`, `payments[]` (tipe/nominal)

### `laporan_produk`
`produk_nama`, `tanggal_cetak`, `dimensi`, `jumlah_pcs`, `hpp`, `harga_jual`, `margin_rows[]` (label/persen/harga), `bahan_rows[]` (nama/qty_beli/qty_pakai/cost_prop/cost_beli)

### `laporan_keuangan`
`finTab` (pl/pl-orders/cashflow/neraca), `judul`, `periode`, `tanggal_cetak` + data spesifik per tab (lihat data object di wrapper `exportLaporanPDF()` di frontend)

---

## Penting: Apa yang TIDAK boleh diubah tanpa hati-hati
- Fungsi `generatePdf()` di frontend — sudah dipakai oleh printNota/exportProdPDF/exportLaporanPDF
- Fungsi `_generatePdf()` di landing — dipakai oleh `_doDownloadBrief()`
- Worker routes yang sudah ada — landing page production bergantung pada `/public/pdf-templates/active/brief`
- Tabel `pdf_templates` existing columns — backward compat

**Why:** Sudah deploy ke production, fallback berjalan, perubahan breaking akan mematikan PDF di landing page untuk semua user.
**How to apply:** Selalu extend, jangan replace. Tambah `design_json` sebagai kolom baru. Update `generatePdf()` dengan logika: coba `design_json` dulu → fallback html Handlebars → fallback legacy function.
