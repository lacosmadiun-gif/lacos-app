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
| `app.css` | daftar isi — cuma tiga `@import`, urutannya bermakna |
| `_media.css` | kosakata breakpoint (`@custom-media`), diterjemahkan saat build |
| `_core.css` | seluruh CSS aplikasi |
| `_utilities.css` | utility berawalan `.u-`, **wajib di-import terakhir** |

`_utilities.css` harus terakhir supaya utility (spesifisitas 0,1,0) menang atas
aturan komponen di `_core.css` yang spesifisitasnya sama — kalau tidak, ia tak
bisa jadi pengganti `style=`.

> `@import` cuma sah di AWAL file CSS. Menambahkannya di akhir `app.css`
> membuat postcss-import **membuangnya diam-diam** (cuma warning, build tetap
> sukses, utility tak ikut). Karena itu `app.css` dijadikan manifest.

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

## Memindahkan `style=` inline ke utility

```bash
node tools/inline-to-utility.js modules/pages/nama.js            # pratinjau
node tools/inline-to-utility.js --tulis modules/pages/nama.js    # terapkan
```

Kodemod hanya menghapus atribut `style=` yang SETIAP deklarasinya punya
padanan persis di `_utilities.css`, lalu menempelkan kelasnya. Yang cocok
sebagian dibiarkan utuh.

**Per file, bukan sekali sapu.** Kodemod menjamin deklarasinya identik, bukan
hasil akhirnya. Style inline mengalahkan segalanya; kelas utility bisa
dikalahkan aturan `#id ...` atau `!important` yang sudah ada. Jadi setelah
menjalankannya:

1. Baca diff-nya.
2. Cari aturan di `_core.css` yang spesifisitasnya di atas 0,1,0 dan menyentuh
   elemen yang berubah — perhatikan selektor `#mo-... span`, `.x > y:nth-child()`,
   dan apa pun ber-`!important`.
3. Verifikasi. Fixture harness cuma memuat markup statis, jadi untuk markup
   yang dirender JS, buktikan langsung di browser: bandingkan computed style
   elemen versi lama (inline) dan versi baru (kelas).

Angkanya sekarang: 43 utility menyerap **538 dari 2.383** atribut statis
(23%). Sisanya butuh komponen, bukan utility — terbesar adalah sel tabel
(473 atribut `td`/`th`/`tr` di luar template PDF).

### Yang bukan utang, dan sengaja tidak dihitung

- **`pdf-template-defaults.js`** (566 atribut). Isinya dokumen, bukan UI:
  dirender html2canvas jadi gambar, disimpan di DB sebagai template yang bisa
  diedit user, dan dipratinjau di iframe blob yang tidak memuat `app.css`.
  Di ketiga jalur itu inline adalah jawaban yang benar, dan tampilan dokumen
  tidak boleh ikut berubah saat tema aplikasi diganti. Ratchet malah menjaga
  arah sebaliknya lewat metrik `var-di-template-pdf` — token seperti
  `var(--r-sm)` sempat masuk ke sana dan tidak resolve di pratinjau iframe.
- **Style dinamis** (216 atribut, mengandung `${`). `left:${x}px`,
  `background:${warna}` — datanya beda per elemen, tidak bisa jadi kelas.

## Rencana pemecahan file

`app.css` masih satu file 6.200+ baris. Pemecahan per komponen (`components/*.css`
di-`@import`) sengaja belum dilakukan: memindahkan aturan mengubah urutan cascade,
dan itu harus dikerjakan bertahap dengan verifikasi harness per langkah — bukan
sekali angkut.
