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
| `app.css` | daftar isi — cuma `@import`, urutannya bermakna |
| `_media.css` | kosakata breakpoint (`@custom-media`), diterjemahkan saat build |
| `_tokens.css` | **satu-satunya sumber token**: `:root` (gelap, kanonik) + `body.light`. Mockup di `design-system/` me-link file ini langsung |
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

## Tabel: base-nya sudah ada, inline-nya kebanyakan cuma mengulang

`_core.css` punya komponen tabel sejak lama — selektor elemen telanjang
`table`, `thead th`, `tbody td`. Sebagian besar style inline di tabel ternyata
cuma **menulis ulang** nilai yang sudah dijamin base itu.

```bash
node tools/table-inline-prune.js modules/pages/nama.js            # pratinjau
node tools/table-inline-prune.js --tulis modules/pages/nama.js    # terapkan
```

**Nilai yang sama ≠ boleh dibuang.** Style inline juga memblokir aturan state,
jadi ia tetap melakukan sesuatu meski nilainya kembar dengan base:

| aturan | akibat kalau inline dibuang |
|---|---|
| `tbody tr:last-child td { border-bottom: none }` | baris terakhir kehilangan garis |
| `tbody tr:hover td { background; color }` | warna hover jadi berlaku |
| `thead th.sortable:hover`, `.sort-asc/.sort-desc` | warna sortir jadi berlaku |

Yang pertama sudah dibuktikan di browser: `border-bottom:1px` inline
menghasilkan 1px pada baris terakhir, tanpanya 0px. Karena itu `color`,
`background`, dan `border-bottom` pada `td` **tidak pernah** dipangkas.
`color` pada `th` cuma ditahan di file yang benar-benar punya tabel sortir.

Ancestry: `tbody td` selalu kena karena parser HTML menyisipkan `<tbody>`
sendiri, jadi baris yang dibangun terpisah tetap aman. `thead th` tidak punya
jaminan itu — `th` yang seksinya tak terlihat dilewati, bukan ditebak.

### Varian header: cuma ada satu, dan itu memang cuma satu

`.tbl-hd-lg` (`padding: 12px 14px; font-size: 12px`) dipakai 5 tabel laporan.
Tidak ada `-md`/`-sm` pendampingnya, dan itu disengaja: dari 18 tabel yang
menimpa padding header, **cuma nilai itu yang berulang**. Sisanya
(`7px 10px`, `6px 8px`, `8px 12px`, …) masing-masing dipakai satu tabel, dan
7 tabel bahkan tidak konsisten dengan dirinya sendiri (`finance-general-ledger`
punya td 10/14, 9/14, dan 12/14 sekaligus).

Jadi **tidak ada skala densitas tabel yang tinggal diangkat.** Yang ada adalah
angka yang menyimpang satu per satu. Menyeragamkannya akan mengubah tampilan —
itu keputusan desain tersendiri, bukan penataan.

Angkanya sekarang: 43 utility menyerap **538 dari 2.383** atribut statis
(23%); pemangkasan tabel membuang **332 deklarasi** yang mengulang base.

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
