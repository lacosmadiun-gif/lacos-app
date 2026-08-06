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

## Konvensi: tulis mobile-first

Untuk komponen **baru atau yang sedang direfaktor**, tulis keadaan paling
sempit sebagai aturan dasar, lalu tingkatkan ke atas dengan `min-width`:

```css
/* base = HP */
.contoh { grid-template-columns: 1fr; border-top: 1px solid var(--border); }

@media (--dari-desktop) {
  .contoh { grid-template-columns: 1.45fr 1fr; border-top: none; border-left: 1px solid var(--border); }
}
```

**Bukan** kebalikannya (base desktop lalu ditimpa `max-width` berlapis).
Pola desktop-first inilah sumber `!important` di file ini: tiap lapis override
harus mengalahkan lapis sebelumnya, dan begitu ada `style=` inline di markup,
satu-satunya jalan keluar adalah `!important`.

Contoh yang sudah dikonversi: `.od-split` / `.od-split-main` / `.od-split-rail`
(layout dua kolom modal order) — dulu tersebar di 4 tempat, sekarang base +
satu blok `--dari-desktop`.

**Yang TIDAK ikut dipindah ke base:** aturan yang artinya memang beda per
lebar, bukan sekadar penyesuaian. Contohnya penjaga `overflow-x` di HP —
dengan `overflow-y: auto`, nilai `visible` dihitung jadi `auto` di desktop,
jadi memindahkannya akan mengubah perilaku, bukan menata ulang.

Konversi seperti ini **wajib** diverifikasi: ambil baseline di
`tools/css-regression.html` sebelum mengubah, bandingkan sesudah, selisih
harus 0.

## Rencana pemecahan file

`app.css` masih satu file 6.200+ baris. Pemecahan per komponen (`components/*.css`
di-`@import`) sengaja belum dilakukan: memindahkan aturan mengubah urutan cascade,
dan itu harus dikerjakan bertahap dengan verifikasi harness per langkah — bukan
sekali angkut.
