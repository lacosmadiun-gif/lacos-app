(function attachClosingPecahan(globalScope) {
  // PECAHAN RUPIAH — Closing Harian (pemilik 29 Okt 2026)
  // ══════════════════════════════════════════════════════════════════════
  // Uang di laci dihitung per lembar lewat GAMBAR uang, bukan deretan angka. Kunci & nilai SAMA
  // dengan PECAHAN_RUPIAH di worker/modules/closing-harian-handler.js (Worker menolak kunci lain).
  // Gambarnya ilustrasi sendiri yang mengikuti warna & bentuk tiap pecahan (uang kertas TE
  // 2016/2022 dan koin) — bukan foto atau reproduksi uang asli. Warnanya di styles/_closing.css.

  const DAFTAR = [
    { key: 'k100000', nilai: 100000, jenis: 'kertas', angka: '100', satuan: 'RIBU', nama: 'Rp100.000' },
    { key: 'k50000', nilai: 50000, jenis: 'kertas', angka: '50', satuan: 'RIBU', nama: 'Rp50.000' },
    { key: 'k20000', nilai: 20000, jenis: 'kertas', angka: '20', satuan: 'RIBU', nama: 'Rp20.000' },
    { key: 'k10000', nilai: 10000, jenis: 'kertas', angka: '10', satuan: 'RIBU', nama: 'Rp10.000' },
    { key: 'k5000', nilai: 5000, jenis: 'kertas', angka: '5', satuan: 'RIBU', nama: 'Rp5.000' },
    { key: 'k2000', nilai: 2000, jenis: 'kertas', angka: '2', satuan: 'RIBU', nama: 'Rp2.000' },
    { key: 'k1000', nilai: 1000, jenis: 'kertas', angka: '1', satuan: 'RIBU', nama: 'Rp1.000' },
    { key: 'c1000', nilai: 1000, jenis: 'koin', angka: '1000', nama: 'koin Rp1.000' },
    { key: 'c500', nilai: 500, jenis: 'koin', angka: '500', nama: 'koin Rp500' },
    { key: 'c200', nilai: 200, jenis: 'koin', angka: '200', nama: 'koin Rp200' },
    { key: 'c100', nilai: 100, jenis: 'koin', angka: '100', nama: 'koin Rp100' },
  ];
  const PER_KEY = new Map(DAFTAR.map((p) => [p.key, p]));

  const svgKertas = (p) => `<svg class="clo-pc-svg" viewBox="0 0 100 50" aria-hidden="true" focusable="false">
      <rect class="clo-pc-dasar" x="0.75" y="0.75" width="98.5" height="48.5" rx="4"/>
      <path class="clo-pc-motif" d="M0 34C18 26 34 44 54 35S86 24 100 30V50H0Z"/>
      <circle class="clo-pc-tanda" cx="24" cy="23" r="12.5"/>
      <rect class="clo-pc-bingkai" x="4" y="4" width="92" height="42" rx="2.5"/>
      <text class="clo-pc-angka" x="93" y="25" text-anchor="end">${p.angka}</text>
      <text class="clo-pc-satuan" x="93" y="34" text-anchor="end">${p.satuan}</text>
      <text class="clo-pc-rp" x="8" y="44.5">RUPIAH</text>
    </svg>`;

  const svgKoin = (p) => `<svg class="clo-pc-svg" viewBox="0 0 50 50" aria-hidden="true" focusable="false">
      <circle class="clo-pc-dasar" cx="25" cy="25" r="23.5"/>
      <circle class="clo-pc-bingkai" cx="25" cy="25" r="19.5"/>
      <text class="clo-pc-angka" x="25" y="29" text-anchor="middle">${p.angka}</text>
      <text class="clo-pc-rp" x="25" y="37.5" text-anchor="middle">RUPIAH</text>
    </svg>`;

  const gambar = (p) => (p.jenis === 'kertas' ? svgKertas(p) : svgKoin(p));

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
