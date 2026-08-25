          // ── PENDAPATAN PER KATEGORI ───────────────────────────────────────────
          //
          // Merinci pendapatan dari tiga akun bucket (4-1003 Produk / 4-1004 Bahan /
          // 4-1005 Jasa) plus dimensi journal_lines.kategori di dalam bucket produk.
          //
          // Kenapa bukan satu COA per kategori: kategori adalah konsep produk, bukan
          // konsep akuntansi. Sebagai dimensi, kategori baru cukup diisi di master
          // produk — tanpa migrasi COA, tanpa akun mati yang tak bisa dihapus karena
          // memegang histori. Lihat migrasi 20260825000000.
          //
          // Markup di sini SENGAJA nol atribut `style=`: anggaran ratchet CSS sudah
          // mentok (lihat frontend/tools/css-debt-budget.json), jadi satu inline saja
          // memblokir commit. Semua tampilan lewat kelas .pk-* di styles/_core.css.

          let FIN_PENDAPATAN_KATEGORI = null;

          async function loadFinPendapatanKategori(from, to) {
            FIN_PENDAPATAN_KATEGORI = await api(
              'GET', `/finance/pendapatan-kategori?from=${from}&to=${to}`,
            );
          }

          function rFinPendapatanKategori() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            const d = FIN_PENDAPATAN_KATEGORI;
            const buckets = Array.isArray(d?.buckets) ? d.buckets : [];

            if (!buckets.length) {
              cont.innerHTML = '<div class="card stagger">'
                + '<div class="pk-empty">Belum ada pendapatan pada periode ini.</div>'
                + '</div>';
              return;
            }

            // Bar diskalakan terhadap rincian TERBESAR di seluruh laporan, bukan
            // terhadap total — kalau dibagi total, kategori kecil jadi garis tak
            // terlihat dan laporannya kehilangan gunanya.
            let maxNilai = 0;
            for (const b of buckets) {
              for (const r of (b.rincian || [])) {
                if (r.nilai > maxNilai) maxNilai = r.nilai;
              }
            }
            if (maxNilai <= 0) maxNilai = 1;

            const total = Number(d?.total) || 0;

            const html = buckets.map(b => {
              const rincian = Array.isArray(b.rincian) ? b.rincian : [];

              // Bucket bahan & jasa tidak berdimensi kategori — barisnya cuma satu
              // dan berlabel "(tanpa kategori)". Menampilkan satu baris yang isinya
              // sama persis dengan judulnya cuma bising, jadi disembunyikan.
              const perluRincian = rincian.length > 1
                || (rincian.length === 1 && rincian[0].kategori !== '(tanpa kategori)');

              const rows = !perluRincian ? '' : '<div class="pk-rows">'
                + rincian.map(r => {
                  const lebar = Math.max(1, Math.round((r.nilai / maxNilai) * 100));
                  const belum = r.kategori === 'Belum Dikategorikan'
                             || r.kategori === '(tanpa kategori)';
                  return `<div class="pk-row${belum ? ' is-belum' : ''}">`
                    + `<div class="pk-label" title="${esc(r.kategori)}">${esc(r.kategori)}</div>`
                    + `<div class="pk-bar"><div class="pk-bar-fill" data-w="${lebar}"></div></div>`
                    + `<div class="pk-val">${finRp(r.nilai)}`
                    + ` <span class="pk-pct">${(r.persen || 0).toFixed(1)}%</span></div>`
                    + '</div>';
                }).join('')
                + '</div>';

              return '<div class="pk-bucket">'
                + '<div class="pk-hd">'
                  + `<span class="pk-kode">${esc(b.coa_kode)}</span>`
                  + `<span class="pk-nama">${esc(b.coa_nama)}</span>`
                  + `<span class="pk-total">${finRp(b.total)}`
                  + ` <span class="pk-pct">${(b.persen || 0).toFixed(1)}%</span></span>`
                + '</div>'
                + rows
                + '</div>';
            }).join('');

            const note = '<div class="pk-note">Baris bertanda kuning belum punya '
              + 'kategori di master produk. Jurnal sebelum 25 Agustus 2026 tidak '
              + 'membawa dimensi kategori.</div>';

            cont.innerHTML = '<div class="card stagger">'
              + '<div class="pk-bucket">'
                + '<div class="pk-hd">'
                  + '<span class="pk-nama">Pendapatan per Kategori</span>'
                  + `<span class="pk-total">${finRp(total)}</span>`
                + '</div>'
              + '</div>'
              + html + note
              + '</div>';

            // Lebar bar dihitung dari data, jadi tidak bisa jadi kelas statis.
            // Diterapkan lewat style property (bukan atribut `style=` di markup)
            // supaya tidak menambah utang inline yang dihitung ratchet.
            cont.querySelectorAll('.pk-bar-fill').forEach(el => {
              el.style.width = `${el.dataset.w}%`;
            });
          }
