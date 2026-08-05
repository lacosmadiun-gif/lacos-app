// Build CSS Lacos — sengaja seminimal mungkin.
//
// postcss-import      : menggabungkan @import supaya styles/ bisa dipecah
//                       per komponen tanpa menambah request di browser.
// postcss-custom-media: menerjemahkan @custom-media jadi nilai px asli, supaya
//                       breakpoint punya nama. Media query CSS TIDAK bisa
//                       membaca custom property, jadi ini satu-satunya cara
//                       punya kosakata breakpoint tanpa menulis ulang angkanya
//                       di 15 tempat.
//
// TIDAK memakai minifier/autoprefixer: keduanya mengubah output secara masif
// dan membuat diff assets/app.css mustahil ditinjau. Tujuan build ini adalah
// struktur sumber, bukan optimasi.
module.exports = {
  plugins: [
    require('postcss-import'),
    require('postcss-custom-media'),
  ],
};
