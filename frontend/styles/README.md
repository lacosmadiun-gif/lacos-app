# styles/

Sumber CSS. **`assets/app.css` adalah hasil build dari sini dan akan tertimpa** —
jangan diedit langsung.

```bash
cd frontend
npm install      # sekali per clone
npm run css      # styles/ -> assets/app.css
npm run css:watch
```

| file | isi |
|---|---|
| `_media.css` | kosakata breakpoint (`@custom-media`), diterjemahkan saat build |
| `app.css` | seluruh CSS aplikasi |

Hasil build **di-commit**: Cloudflare Pages menyajikan `frontend/` apa adanya
tanpa build command, jadi pipeline deploy tidak berubah. Jalankan `npm run css`
sebelum commit kalau file di sini berubah.

Setelah mengubah CSS, verifikasi dengan `tools/css-regression.html`
(ambil baseline sebelum, bandingkan sesudah).

## Rencana pemecahan file

`app.css` masih satu file 6.200+ baris. Pemecahan per komponen (`components/*.css`
di-`@import`) sengaja belum dilakukan: memindahkan aturan mengubah urutan cascade,
dan itu harus dikerjakan bertahap dengan verifikasi harness per langkah — bukan
sekali angkut.
