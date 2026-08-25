          // ── EXPORT EXCEL LAPORAN KEUANGAN ─────────────────────────────────────
          //
          // Beda tujuan dengan export PDF. PDF itu dokumen jadi untuk dibaca dan
          // diarsipkan; Excel ini untuk DIOLAH LAGI oleh penerimanya — owner mau
          // menjumlah sendiri, bikin pivot, atau membandingkan antar bulan.
          //
          // Konsekuensinya satu aturan yang tidak boleh dilanggar di file ini:
          // ANGKA DITULIS SEBAGAI ANGKA, bukan string "Rp 1.234.567". Begitu
          // diformat jadi teks, sel-nya tidak bisa dijumlah di Excel dan seluruh
          // gunanya hilang. Pemformatan diserahkan ke number format kolomnya.
          //
          // Nilai negatif juga dibiarkan negatif — bukan dibungkus kurung atau
          // diubah jadi absolut seperti di tampilan layar. Owner yang menjumlah
          // kolom harus dapat total yang benar tanpa mengoreksi tanda.

          const _XLS_RP = '#,##0;[Red]-#,##0';

          function _xlsNum(v) { return Number(v) || 0; }

          // Bangun worksheet dari judul + baris tabel. Dua baris pertama sengaja
          // judul & periode: file ini beredar lepas dari aplikasi, jadi harus bisa
          // menjelaskan dirinya sendiri saat dibuka enam bulan lagi.
          function _xlsSheet(judul, periode, kolom, rows, opsi) {
            const lebarKolom = (opsi && opsi.lebar) || null;
            const kolomAngka = new Set((opsi && opsi.angka) || []);

            const aoa = [
              [judul],
              [periode],
              [],
              kolom,
              ...rows,
            ];
            const ws = XLSX.utils.aoa_to_sheet(aoa);

            // Number format hanya untuk kolom yang memang angka rupiah.
            const range = XLSX.utils.decode_range(ws['!ref']);
            for (let R = 4; R <= range.e.r; R++) {
              for (let C = range.s.c; C <= range.e.c; C++) {
                if (!kolomAngka.has(C)) continue;
                const sel = ws[XLSX.utils.encode_cell({ r: R, c: C })];
                if (sel && sel.t === 'n') sel.z = _XLS_RP;
              }
            }

            ws['!cols'] = lebarKolom
              ? lebarKolom.map(w => ({ wch: w }))
              : kolom.map((k, i) => ({ wch: kolomAngka.has(i) ? 16 : Math.max(18, String(k).length + 2) }));

            return ws;
          }

          function _xlsPeriodeAktif() {
            const from = document.getElementById('fin-from')?.value || '';
            const to   = document.getElementById('fin-to')?.value || '';
            if (_finTab === 'neraca') return `Per tanggal ${to || '-'}`;
            return `Periode ${from || '-'} s/d ${to || '-'}`;
          }

          // Peta tab -> pembangun workbook. Tab yang tidak ada di sini memang belum
          // punya bentuk tabular yang bermakna untuk diolah ulang (mis. Tutup Buku),
          // dan tombolnya disembunyikan — bukan menghasilkan file kosong.
          const _XLS_BUILDER = {
            pl(wb, periode) {
              const d = _finData || {};
              const breakdown = d.bebanBreakdown || [];
              const labaKotor = _xlsNum(d.pendapatan) - _xlsNum(d.bebanHPP);

              XLSX.utils.book_append_sheet(wb, _xlsSheet(
                'Laporan Laba Rugi', periode,
                ['Pos', 'Nilai (Rp)'],
                [
                  ['Total Pendapatan', _xlsNum(d.pendapatan)],
                  ['Total HPP', -_xlsNum(d.bebanHPP)],
                  ['Laba Kotor', labaKotor],
                  ['Total Beban Operasional', -_xlsNum(d.bebanLain)],
                  ['Laba Bersih', _xlsNum(d.labaBersih)],
                ],
                { angka: [1], lebar: [32, 18] },
              ), 'Ringkasan');

              if (breakdown.length) {
                XLSX.utils.book_append_sheet(wb, _xlsSheet(
                  'Rincian Beban', periode,
                  ['Kode Akun', 'Nama Akun', 'Nilai (Rp)'],
                  breakdown.map(b => [b.kode || '', b.nama || '', _xlsNum(b.nilai)]),
                  { angka: [2], lebar: [14, 38, 18] },
                ), 'Rincian Beban');
              }
            },

            'pendapatan-kategori'(wb, periode) {
              const d = FIN_PENDAPATAN_KATEGORI || {};
              const buckets = Array.isArray(d.buckets) ? d.buckets : [];
              // HANYA baris rincian — subtotal per bucket sengaja TIDAK ditulis.
              // Kalau bucket dan rinciannya sama-sama jadi baris, menjumlah kolom
              // Nilai menghasilkan angka dua kali lipat. Bucket-nya tetap ada
              // sebagai kolom sendiri, jadi subtotal per bucket tinggal dipivot.
              const rows = [];
              for (const b of buckets) {
                const rincian = Array.isArray(b.rincian) ? b.rincian : [];
                if (!rincian.length) {
                  rows.push([b.coa_kode || '', b.coa_nama || '', '-', _xlsNum(b.total)]);
                  continue;
                }
                for (const r of rincian) {
                  // Bucket bahan & jasa tidak berdimensi kategori; labelnya diganti
                  // '-' supaya tidak terbaca sebagai nama kategori sungguhan.
                  const kat = (r.kategori === '(tanpa kategori)') ? '-' : (r.kategori || '-');
                  rows.push([b.coa_kode || '', b.coa_nama || '', kat, _xlsNum(r.nilai)]);
                }
              }
              rows.push([]);
              rows.push(['', 'TOTAL PENDAPATAN', '', _xlsNum(d.total)]);

              XLSX.utils.book_append_sheet(wb, _xlsSheet(
                'Pendapatan per Kategori', periode,
                ['Kode Akun', 'Bucket', 'Kategori', 'Nilai (Rp)'],
                rows,
                { angka: [3], lebar: [14, 26, 26, 18] },
              ), 'Per Kategori');
            },

            'pl-orders'(wb, periode) {
              const orders = (_finData && _finData.orders) || [];
              XLSX.utils.book_append_sheet(wb, _xlsSheet(
                'Laba Rugi per Order', periode,
                ['No. Order', 'Pelanggan', 'Selesai', 'Pendapatan (Rp)', 'HPP (Rp)', 'Laba Kotor (Rp)', 'Margin (%)'],
                orders.map(o => [
                  o.nomorOrder || '',
                  o.customerNama || '',
                  String(o.tanggalSelesai || '').slice(0, 10),
                  _xlsNum(o.pendapatan),
                  _xlsNum(o.hpp),
                  _xlsNum(o.labaKotor),
                  // Margin sebagai angka, bukan "42.1%" — biar bisa dirata-rata.
                  Number(_xlsNum(o.marginPct).toFixed(2)),
                ]),
                { angka: [3, 4, 5], lebar: [18, 28, 12, 18, 16, 18, 12] },
              ), 'Per Order');
              // Total ditulis sebagai baris terpisah supaya tidak ikut tersaring
              // kalau owner memasang autofilter di tabelnya.
              const ws = wb.Sheets['Per Order'];
              XLSX.utils.sheet_add_aoa(ws, [
                [],
                ['TOTAL', '', '',
                 _xlsNum(_finData?.totalPendapatan),
                 _xlsNum(_finData?.totalHpp),
                 _xlsNum(_finData?.totalLabaKotor),
                 Number(_xlsNum(_finData?.avgMarginPct).toFixed(2))],
              ], { origin: -1 });
            },

            cashflow(wb, periode) {
              const d = _finData || {};
              const months = d.months || [];
              XLSX.utils.book_append_sheet(wb, _xlsSheet(
                'Laporan Arus Kas', periode,
                ['Periode', 'Masuk (Rp)', 'Keluar (Rp)', 'Net (Rp)', 'Saldo Kumulatif (Rp)'],
                [
                  ...months.map(m => [
                    m.label || m.period || '',
                    _xlsNum(m.inflow), _xlsNum(m.outflow), _xlsNum(m.net),
                    _xlsNum(m.runningBalance ?? m.saldo),
                  ]),
                  [],
                  ['TOTAL', _xlsNum(d.totalInflow), _xlsNum(d.totalOutflow), _xlsNum(d.totalNet), ''],
                ],
                { angka: [1, 2, 3, 4], lebar: [18, 18, 18, 18, 22] },
              ), 'Arus Kas');
            },

            neraca(wb, periode) {
              const d = _finData || {};
              const bagian = (nama, rows, totalLabel, totalVal) => [
                ...rows.map(r => [nama, r.nama || '', _xlsNum(r.saldo)]),
                ['', totalLabel, _xlsNum(totalVal)],
                [],
              ];
              XLSX.utils.book_append_sheet(wb, _xlsSheet(
                'Neraca', periode,
                ['Bagian', 'Akun', 'Saldo (Rp)'],
                [
                  ...bagian('Aset', d.aset || [], 'Total Aset', d.total_aset),
                  ...bagian('Liabilitas', d.liabilitas || [], 'Total Liabilitas', d.total_liabilitas),
                  ...bagian('Ekuitas', d.ekuitas || [], 'Total Ekuitas', d.total_ekuitas),
                  ['Ekuitas', 'Laba Periode', _xlsNum(d.laba_periode)],
                  [],
                  ['', 'Total Liabilitas + Ekuitas', _xlsNum(d.total_liabilitas_ekuitas)],
                  ['', 'Selisih', _xlsNum(d.selisih)],
                ],
                { angka: [2], lebar: [16, 38, 20] },
              ), 'Neraca');
            },

            'trial-balance'(wb, periode) {
              const rows = FIN_TRIAL_BALANCE || [];
              const TIPE = { asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas', revenue: 'Pendapatan', expense: 'Beban' };
              XLSX.utils.book_append_sheet(wb, _xlsSheet(
                'Saldo Akun (Trial Balance)', periode,
                ['Kode', 'Nama Akun', 'Tipe', 'Debit (Rp)', 'Kredit (Rp)'],
                [
                  ...rows.map(r => [
                    r.coa_kode || '', r.coa_nama || '', TIPE[r.coa_tipe] || r.coa_tipe || '',
                    _xlsNum(r.debit), _xlsNum(r.kredit),
                  ]),
                  [],
                  ['', 'TOTAL', '',
                   rows.reduce((s, r) => s + _xlsNum(r.debit), 0),
                   rows.reduce((s, r) => s + _xlsNum(r.kredit), 0)],
                ],
                { angka: [3, 4], lebar: [12, 38, 14, 18, 18] },
              ), 'Saldo Akun');
            },
          };

          function _xlsBisaExport(tab) { return typeof _XLS_BUILDER[tab] === 'function'; }

          async function exportLaporanExcel() {
            const builder = _XLS_BUILDER[_finTab];
            if (!builder) { toast('Tab ini belum punya export Excel'); return; }

            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);

            const periode = _xlsPeriodeAktif();
            const wb = XLSX.utils.book_new();
            builder(wb, periode);

            if (!wb.SheetNames.length) { toast('Tidak ada data untuk diexport'); return; }

            const tgl = new Date().toISOString().slice(0, 10);
            XLSX.writeFile(wb, `laporan-${_finTab}-${tgl}.xlsx`);
            toast('Export Excel berhasil');
          }
