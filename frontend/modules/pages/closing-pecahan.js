(function attachClosingPecahan(globalScope) {
  // PECAHAN RUPIAH — Closing Harian (pemilik 29 Okt 2026)
  // ══════════════════════════════════════════════════════════════════════
  // Uang di laci dihitung per lembar lewat GAMBAR uang, bukan deretan angka. Kunci & nilai SAMA
  // dengan PECAHAN_RUPIAH di worker/modules/closing-harian-handler.js (Worker menolak kunci lain).
  // Uang kertas = ilustrasi dari pemilik (assets/uang/<kunci>.webp, dipotong dari satu lembar
  // gambarnya, 29 Okt 2026); koin = SVG di bawah, warnanya di styles/_closing.css.

  const DAFTAR = [
    { key: 'k100000', nilai: 100000, jenis: 'kertas', nama: 'Rp100.000' },
    { key: 'k50000', nilai: 50000, jenis: 'kertas', nama: 'Rp50.000' },
    { key: 'k20000', nilai: 20000, jenis: 'kertas', nama: 'Rp20.000' },
    { key: 'k10000', nilai: 10000, jenis: 'kertas', nama: 'Rp10.000' },
    { key: 'k5000', nilai: 5000, jenis: 'kertas', nama: 'Rp5.000' },
    { key: 'k2000', nilai: 2000, jenis: 'kertas', nama: 'Rp2.000' },
    { key: 'k1000', nilai: 1000, jenis: 'kertas', nama: 'Rp1.000' },
    { key: 'c1000', nilai: 1000, jenis: 'koin', angka: '1000', nama: 'koin Rp1.000' },
    { key: 'c500', nilai: 500, jenis: 'koin', angka: '500', nama: 'koin Rp500' },
    { key: 'c200', nilai: 200, jenis: 'koin', angka: '200', nama: 'koin Rp200' },
    { key: 'c100', nilai: 100, jenis: 'koin', angka: '100', nama: 'koin Rp100' },
  ];
  const PER_KEY = new Map(DAFTAR.map((p) => [p.key, p]));

  // alt kosong: tombol/ butir di sekitarnya sudah membawa aria-label pecahannya.
  const imgKertas = (p) => `<img class="clo-pc-img" src="./assets/uang/${p.key}.webp" alt="" width="360" height="164" decoding="async" draggable="false">`;

  const svgKoin = (p) => `<svg class="clo-pc-svg" viewBox="0 0 50 50" aria-hidden="true" focusable="false">
      <circle class="clo-pc-dasar" cx="25" cy="25" r="23.5"/>
      <circle class="clo-pc-bingkai" cx="25" cy="25" r="19.5"/>
      <text class="clo-pc-angka" x="25" y="29" text-anchor="middle">${p.angka}</text>
      <text class="clo-pc-rp" x="25" y="37.5" text-anchor="middle">RUPIAH</text>
    </svg>`;

  const gambar = (p) => (p.jenis === 'kertas' ? imgKertas(p) : svgKoin(p));

  /** Hanya kunci dikenal dengan lembar bulat > 0. */
  function bersih(hitung) {
    const out = {};
    for (const p of DAFTAR) {
      const n = Math.floor(Number(hitung?.[p.key]) || 0);
      if (n > 0) out[p.key] = n;
    }
    return out;
  }

  const total = (hitung) => DAFTAR.reduce((t, p) => t + (Math.floor(Number(hitung?.[p.key]) || 0) * p.nilai), 0);
  const ada = (hitung) => DAFTAR.some((p) => Number(hitung?.[p.key]) > 0);

  /**
   * Saran setor: ambil pecahan TERBESAR dulu sampai `target` (uang dihitung − modal laci), supaya
   * uang kecil untuk kembalian tetap di laci. Lembar yang ada tidak selalu pas → `kurang` > 0.
   */
  function saranSetor(hitung, target) {
    const ambil = {};
    let sisa = Math.max(0, Math.round(Number(target) || 0));
    const awal = sisa;
    for (const p of DAFTAR) {
      const n = Math.min(Math.floor(Number(hitung?.[p.key]) || 0), Math.floor(sisa / p.nilai));
      if (n > 0) {
        ambil[p.key] = n;
        sisa -= n * p.nilai;
      }
    }
    return { ambil, jumlah: awal - sisa, kurang: sisa };
  }

  /** Deretan gambar kecil + "×n" untuk tampilan baca-saja (closing tersimpan, saran setor). */
  function deret(hitung, label) {
    const isi = DAFTAR.filter((p) => Number(hitung?.[p.key]) > 0).map((p) => {
      const n = Math.floor(Number(hitung[p.key]));
      return `<span class="clo-pc-mini clo-pc--${p.key} is-${p.jenis}" role="listitem" aria-label="${n} ${p.jenis === 'koin' ? 'keping' : 'lembar'} ${p.nama}">${gambar(p)}<b aria-hidden="true">×${n}</b></span>`;
    }).join('');
    return isi ? `<div class="clo-pc-deret" role="list" aria-label="${label}">${isi}</div>` : '';
  }

  globalScope.ClosingPecahan = { DAFTAR, PER_KEY, gambar, bersih, total, ada, saranSetor, deret };
})(window);
