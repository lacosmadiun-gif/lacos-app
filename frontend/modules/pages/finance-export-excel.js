          // ── EXPORT EXCEL LAPORAN KEUANGAN ─────────────────────────────────────
          //
          // Dipakai ExcelJS, BUKAN SheetJS. SheetJS community tidak bisa menulis
          // style sama sekali — bold, border, fill, merge semuanya fitur berbayar —
          // sehingga hasilnya selalu tabel polos berapa pun rapinya data disusun.
          // Laporan ini dikirim ke owner, jadi harus terbaca sebagai dokumen
          // akuntansi, bukan dump data. SheetJS tetap dipakai untuk IMPOR.
          //
          // Dua hal tetap dipegang dari versi sebelumnya karena menyangkut
          // kegunaan, bukan tampilan:
          //
          //   1. ANGKA DITULIS SEBAGAI ANGKA, tidak pernah string "Rp 1.234.567".
          //      Pemformatan lewat numFmt sel. Angka yang jadi teks tidak bisa
          //      dijumlah, dan seluruh guna file ini hilang.
          //   2. Baris rincian tidak pernah menyalin subtotalnya sendiri, supaya
          //      menjumlah satu kolom tidak menghasilkan angka dua kali lipat.
          //
          // Format angka memakai konvensi akuntansi: negatif dalam kurung, nol
          // sebagai garis pendek. Itu yang diharapkan pembaca laporan keuangan,
          // dan sengaja berbeda dari tampilan layar yang memakai tanda minus.

          const _XLS_FMT    = '#,##0;(#,##0);"-"';
          const _XLS_FONT   = 'Calibri';
          const _XLS_TINTA  = 'FF1F2937';
          const _XLS_GARIS  = 'FF9CA3AF';
          const _XLS_KEPALA = 'FF1F3864';
          const _XLS_ARSIR  = 'FFEEF2F7';

          const _XLS_PERUSAHAAN = {
            nama:   'LACOS ADVERTISING',
            alamat: 'Jl. Panti Karya No. 11, Taman, Mojorejo, Madiun 63139',
            kontak: 'WA 081803390888  |  lacosmadiun@gmail.com',
          };

          function _xlsNum(v) { return Number(v) || 0; }

          const _XLS_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
                              'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

          function _xlsTgl(iso) {
            if (!iso) return '-';
            const bagian = String(iso).slice(0, 10).split('-');
            if (bagian.length !== 3) return String(iso);
            const [y, m, d] = bagian;
            return `${Number(d)} ${_XLS_BULAN[Number(m) - 1] || m} ${y}`;
          }

          function _xlsPeriodeAktif() {
            const from = document.getElementById('fin-from')?.value || '';
            const to   = document.getElementById('fin-to')?.value || '';
            if (_finTab === 'neraca') return `Per ${_xlsTgl(to)}`;
            return `Untuk periode ${_xlsTgl(from)} s/d ${_xlsTgl(to)}`;
          }

          function _xlsKolomHuruf(n) { return String.fromCharCode(64 + n); }

          // ── Primitif penyusun laporan ────────────────────────────────────────
          // Semua laporan memakai kerangka yang sama supaya terbaca sebagai satu
          // keluarga dokumen, bukan enam file dengan gaya berbeda-beda.

          function _xlsKop(ws, judul, periode, nKolom) {
            const akhir = _xlsKolomHuruf(nKolom);
            const baris = [
              [_XLS_PERUSAHAAN.nama,   { size: 14, bold: true }],
              [_XLS_PERUSAHAAN.alamat, { size: 9, color: { argb: 'FF6B7280' } }],
              [_XLS_PERUSAHAAN.kontak, { size: 9, color: { argb: 'FF6B7280' } }],
              ['', null],
              [judul,   { size: 12, bold: true }],
              [periode, { size: 10 }],
            ];
            baris.forEach((b, i) => {
              const r = i + 1;
              ws.mergeCells(`A${r}:${akhir}${r}`);
              const sel = ws.getCell(`A${r}`);
              sel.value = b[0];
              if (b[1]) sel.font = { name: _XLS_FONT, color: { argb: _XLS_TINTA }, ...b[1] };
              sel.alignment = { horizontal: 'center' };
            });
            // Catatan satuan wajib ada di laporan keuangan — pembaca harus tahu
            // angkanya rupiah penuh, bukan ribuan atau jutaan.
            const rNota = baris.length + 1;
            ws.mergeCells(`A${rNota}:${akhir}${rNota}`);
            const nota = ws.getCell(`A${rNota}`);
            nota.value = '(dalam Rupiah)';
            nota.font = { name: _XLS_FONT, size: 9, italic: true, color: { argb: 'FF6B7280' } };
            nota.alignment = { horizontal: 'right' };
            return rNota + 2;
          }

          function _xlsKepalaTabel(ws, barisKe, kolom, kolomAngka) {
            const row = ws.getRow(barisKe);
            kolom.forEach((teks, i) => {
              const sel = row.getCell(i + 1);
              sel.value = teks;
              sel.font = { name: _XLS_FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
              sel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: _XLS_KEPALA } };
              sel.alignment = { horizontal: kolomAngka.has(i) ? 'right' : 'left', vertical: 'middle' };
            });
            row.height = 20;
            return barisKe + 1;
          }

          // gaya: 'seksi' | 'item' | 'subtotal' | 'total'
          function _xlsBaris(ws, barisKe, nilai, kolomAngka, gaya, indentKolom) {
            const row = ws.getRow(barisKe);
            nilai.forEach((v, i) => {
              const sel = row.getCell(i + 1);
              if (v !== null && v !== undefined) sel.value = v;
              if (kolomAngka.has(i) && typeof v === 'number') sel.numFmt = _XLS_FMT;

              sel.font = {
                name: _XLS_FONT,
                size: 10,
                bold: gaya === 'seksi' || gaya === 'subtotal' || gaya === 'total',
                color: { argb: _XLS_TINTA },
              };
              sel.alignment = {
                horizontal: kolomAngka.has(i) ? 'right' : 'left',
                indent: (indentKolom === i && gaya === 'item') ? 1 : 0,
              };
              if (gaya === 'seksi') {
                sel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: _XLS_ARSIR } };
              }
              // Garis tunggal di atas subtotal, garis ganda mengapit total akhir —
              // konvensi baku laporan keuangan, bukan hiasan.
              if (gaya === 'subtotal') {
                sel.border = { top: { style: 'thin', color: { argb: _XLS_GARIS } } };
              }
              if (gaya === 'total') {
                sel.border = {
                  top:    { style: 'thin',   color: { argb: _XLS_TINTA } },
                  bottom: { style: 'double', color: { argb: _XLS_TINTA } },
                };
              }
            });
            return barisKe + 1;
          }

          function _xlsPersen(ws, dariBaris, sampaiBaris, kolom) {
            for (let i = dariBaris; i <= sampaiBaris; i++) {
              const sel = ws.getRow(i).getCell(kolom);
              if (typeof sel.value === 'number') sel.numFmt = '0.0%';
            }
          }

          function _xlsTutup(ws, barisKe, nKolom, lebar, bekuBaris) {
            const akhir = _xlsKolomHuruf(nKolom);
            const r = barisKe + 1;
            ws.mergeCells(`A${r}:${akhir}${r}`);
            const sel = ws.getCell(`A${r}`);
            sel.value = `Dicetak ${_xlsTgl(new Date().toISOString())}`
              + (window.currentEmail ? ` oleh ${window.currentEmail}` : '');
            sel.font = { name: _XLS_FONT, size: 8, italic: true, color: { argb: 'FF9CA3AF' } };

            lebar.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
            if (bekuBaris) ws.views = [{ state: 'frozen', ySplit: bekuBaris }];

            // Laporan ini akan dicetak / di-PDF-kan lagi oleh penerimanya.
            ws.pageSetup = {
              paperSize: 9,
              orientation: nKolom > 4 ? 'landscape' : 'portrait',
              fitToPage: true,
              fitToWidth: 1,
              fitToHeight: 0,
              margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
            };
            if (bekuBaris) ws.pageSetup.printTitlesRow = `${bekuBaris}:${bekuBaris}`;
          }

          // ── Penyusun per tab ─────────────────────────────────────────────────
          // Tab yang tidak ada di sini belum punya bentuk tabular yang bermakna
          // untuk diolah ulang; tombolnya disembunyikan, bukan menghasilkan file
          // kosong.
          const _XLS_BUILDER = {
            pl(wb, periode) {
              const d = _finData || {};
              const breakdown = d.bebanBreakdown || [];
              const hpp = breakdown.filter(b => b.kode === '5-1001' || b.kode === '5-1002');
              const ops = breakdown.filter(b => b.kode !== '5-1001' && b.kode !== '5-1002');

              // Subtotal DIJUMLAH DARI BARIS RINCIANNYA, bukan diambil dari
              // d.bebanHPP / d.bebanLain. `d.bebanHPP` hanya memuat 5-1001 dan
              // tidak termasuk 5-1002 Biaya Material, sehingga subtotalnya tidak
              // sama dengan angka-angka yang tercetak persis di atasnya — cacat
              // pertama yang akan dilihat pembaca laporan keuangan.
              const jml = (rows) => rows.reduce((t, b) => t + _xlsNum(b.nilai), 0);
              const totalHpp  = hpp.length ? jml(hpp) : _xlsNum(d.bebanHPP);
              const totalOps  = ops.length ? jml(ops) : _xlsNum(d.bebanLain);
              const labaKotor = _xlsNum(d.pendapatan) - totalHpp;
              const labaBersih = labaKotor - totalOps;

              const ws = wb.addWorksheet('Laba Rugi');
              const KA = new Set([2]);
              let r = _xlsKop(ws, 'LAPORAN LABA RUGI', periode, 3);
              const rKepala = r;
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN', 'JUMLAH'], KA);

              r = _xlsBaris(ws, r, ['', 'PENDAPATAN', null], KA, 'seksi');
              r = _xlsBaris(ws, r, ['', 'Total Pendapatan', _xlsNum(d.pendapatan)], KA, 'subtotal');

              r = _xlsBaris(ws, r, ['', 'HARGA POKOK PENJUALAN', null], KA, 'seksi');
              for (const b of hpp) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai)], KA, 'item', 1);
              }
              r = _xlsBaris(ws, r, ['', 'Total Harga Pokok Penjualan', totalHpp], KA, 'subtotal');
              r = _xlsBaris(ws, r, ['', 'LABA KOTOR', labaKotor], KA, 'subtotal');

              r = _xlsBaris(ws, r, ['', 'BEBAN OPERASIONAL', null], KA, 'seksi');
              for (const b of ops) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai)], KA, 'item', 1);
              }
              r = _xlsBaris(ws, r, ['', 'Total Beban Operasional', totalOps], KA, 'subtotal');
              r = _xlsBaris(ws, r, ['', 'LABA BERSIH', labaBersih], KA, 'total');

              _xlsTutup(ws, r, 3, [12, 46, 20], rKepala);
            },

            'pendapatan-kategori'(wb, periode) {
              const d = FIN_PENDAPATAN_KATEGORI || {};
              const buckets = Array.isArray(d.buckets) ? d.buckets : [];
              const total = _xlsNum(d.total);

              const ws = wb.addWorksheet('Pendapatan per Kategori');
              const KA = new Set([2, 3]);
              let r = _xlsKop(ws, 'RINCIAN PENDAPATAN PER KATEGORI', periode, 4);
              const rKepala = r;
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN', 'JUMLAH', '% TOTAL'], KA);
              const rMulai = r;

              for (const b of buckets) {
                r = _xlsBaris(ws, r,
                  [b.coa_kode || '', String(b.coa_nama || '').toUpperCase(), null, null], KA, 'seksi');

                const rincian = Array.isArray(b.rincian) ? b.rincian : [];
                // Bucket tanpa dimensi kategori (Bahan, Jasa) tidak diberi baris
                // rincian yang isinya cuma menyalin subtotalnya sendiri.
                const perlu = rincian.length > 1
                  || (rincian.length === 1 && rincian[0].kategori !== '(tanpa kategori)');
                if (perlu) {
                  for (const x of rincian) {
                    const kat = x.kategori === '(tanpa kategori)' ? 'Tanpa kategori' : (x.kategori || '-');
                    r = _xlsBaris(ws, r, ['', kat, _xlsNum(x.nilai),
                      total ? _xlsNum(x.nilai) / total : 0], KA, 'item', 1);
                  }
                }
                r = _xlsBaris(ws, r, ['', `Total ${b.coa_nama || ''}`, _xlsNum(b.total),
                  total ? _xlsNum(b.total) / total : 0], KA, 'subtotal');
              }
              r = _xlsBaris(ws, r, ['', 'TOTAL PENDAPATAN', total, total ? 1 : 0], KA, 'total');

              // Kolom persen bukan rupiah — tanpa ini 0,23 terbaca sebagai nol.
              _xlsPersen(ws, rMulai, r, 4);
              _xlsTutup(ws, r, 4, [12, 40, 20, 12], rKepala);
            },

            'pl-orders'(wb, periode) {
              const d = _finData || {};
              const ws = wb.addWorksheet('Laba Rugi per Order');
              const KA = new Set([3, 4, 5, 6]);
              let r = _xlsKop(ws, 'LABA RUGI PER ORDER', periode, 7);
              const rKepala = r;
              r = _xlsKepalaTabel(ws, r,
                ['NO. ORDER', 'PELANGGAN', 'SELESAI', 'PENDAPATAN', 'HPP', 'LABA KOTOR', 'MARGIN'], KA);
              const rMulai = r;

              for (const o of (d.orders || [])) {
                r = _xlsBaris(ws, r, [
                  o.nomorOrder || '',
                  o.customerNama || '',
                  String(o.tanggalSelesai || '').slice(0, 10),
                  _xlsNum(o.pendapatan), _xlsNum(o.hpp), _xlsNum(o.labaKotor),
                  _xlsNum(o.marginPct) / 100,
                ], KA, 'item');
              }
              r = _xlsBaris(ws, r, ['TOTAL', '', '',
                _xlsNum(d.totalPendapatan), _xlsNum(d.totalHpp), _xlsNum(d.totalLabaKotor),
                _xlsNum(d.avgMarginPct) / 100], KA, 'total');

              _xlsPersen(ws, rMulai, r, 7);
              _xlsTutup(ws, r, 7, [18, 30, 13, 18, 16, 18, 11], rKepala);
            },

            cashflow(wb, periode) {
              const d = _finData || {};
              const ws = wb.addWorksheet('Arus Kas');
              const KA = new Set([1, 2, 3, 4]);
              let r = _xlsKop(ws, 'LAPORAN ARUS KAS', periode, 5);
              const rKepala = r;
              r = _xlsKepalaTabel(ws, r,
                ['PERIODE', 'KAS MASUK', 'KAS KELUAR', 'ARUS KAS BERSIH', 'SALDO KUMULATIF'], KA);

              for (const m of (d.months || [])) {
                r = _xlsBaris(ws, r, [
                  m.label || m.period || '',
                  _xlsNum(m.inflow), _xlsNum(m.outflow), _xlsNum(m.net),
                  _xlsNum(m.runningBalance ?? m.saldo),
                ], KA, 'item');
              }
              r = _xlsBaris(ws, r, ['TOTAL', _xlsNum(d.totalInflow), _xlsNum(d.totalOutflow),
                _xlsNum(d.totalNet), null], KA, 'total');

              _xlsTutup(ws, r, 5, [20, 18, 18, 20, 22], rKepala);
            },

            neraca(wb, periode) {
              const d = _finData || {};
              const ws = wb.addWorksheet('Neraca');
              const KA = new Set([2]);
              let r = _xlsKop(ws, 'NERACA', periode, 3);
              const rKepala = r;
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN', 'JUMLAH'], KA);

              const seksi = (judul, rows, labelTotal, totalVal) => {
                r = _xlsBaris(ws, r, ['', judul, null], KA, 'seksi');
                for (const x of (rows || [])) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', 1);
                }
                r = _xlsBaris(ws, r, ['', labelTotal, _xlsNum(totalVal)], KA, 'subtotal');
              };

              seksi('ASET', d.aset, 'Total Aset', d.total_aset);
              r = _xlsBaris(ws, r, ['', '', null], KA, 'item');
              seksi('LIABILITAS', d.liabilitas, 'Total Liabilitas', d.total_liabilitas);
              r = _xlsBaris(ws, r, ['', '', null], KA, 'item');

              r = _xlsBaris(ws, r, ['', 'EKUITAS', null], KA, 'seksi');
              for (const x of (d.ekuitas || [])) {
                r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', 1);
              }
              r = _xlsBaris(ws, r, ['', 'Laba Periode Berjalan', _xlsNum(d.laba_periode)], KA, 'item', 1);
              r = _xlsBaris(ws, r, ['', 'Total Ekuitas',
                _xlsNum(d.total_ekuitas) + _xlsNum(d.laba_periode)], KA, 'subtotal');
              r = _xlsBaris(ws, r, ['', 'TOTAL LIABILITAS + EKUITAS',
                _xlsNum(d.total_liabilitas_ekuitas)], KA, 'total');

              // Selisih ditulis apa adanya. Neraca yang tidak seimbang adalah
              // informasi penting bagi owner, bukan sesuatu yang disembunyikan.
              const selisih = _xlsNum(d.selisih);
              r = _xlsBaris(ws, r, ['',
                selisih === 0 ? 'Neraca seimbang' : 'SELISIH BELUM TERJELASKAN',
                selisih], KA, 'item', 1);
              if (selisih !== 0) {
                ws.getRow(r - 1).getCell(2).font =
                  { name: _XLS_FONT, size: 10, bold: true, color: { argb: 'FFB91C1C' } };
              }

              _xlsTutup(ws, r, 3, [12, 46, 20], rKepala);
            },

            'trial-balance'(wb, periode) {
              const rows = FIN_TRIAL_BALANCE || [];
              const TIPE = {
                asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas',
                revenue: 'Pendapatan', expense: 'Beban',
              };
              const ws = wb.addWorksheet('Saldo Akun');
              const KA = new Set([3, 4]);
              let r = _xlsKop(ws, 'DAFTAR SALDO AKUN (NERACA SALDO)', periode, 5);
              const rKepala = r;
              r = _xlsKepalaTabel(ws, r, ['KODE', 'NAMA AKUN', 'TIPE', 'DEBIT', 'KREDIT'], KA);

              for (const x of rows) {
                r = _xlsBaris(ws, r, [
                  x.coa_kode || '', x.coa_nama || '', TIPE[x.coa_tipe] || x.coa_tipe || '',
                  _xlsNum(x.debit), _xlsNum(x.kredit),
                ], KA, 'item');
              }
              r = _xlsBaris(ws, r, ['', 'TOTAL', '',
                rows.reduce((s, x) => s + _xlsNum(x.debit), 0),
                rows.reduce((s, x) => s + _xlsNum(x.kredit), 0)], KA, 'total');

              _xlsTutup(ws, r, 5, [12, 40, 14, 18, 18], rKepala);
            },
          };

          function _xlsBisaExport(tab) { return typeof _XLS_BUILDER[tab] === 'function'; }

          async function exportLaporanExcel() {
            const builder = _XLS_BUILDER[_finTab];
            if (!builder) { toast('Tab ini belum punya export Excel'); return; }

            await AppModuleLoader.ensureLib(APP_CDN_LIBS.EXCELJS);

            const wb = new ExcelJS.Workbook();
            wb.creator = _XLS_PERUSAHAAN.nama;
            wb.created = new Date();
            builder(wb, _xlsPeriodeAktif());

            if (!wb.worksheets.length) { toast('Tidak ada data untuk diexport'); return; }

            const buf  = await wb.xlsx.writeBuffer();
            const blob = new Blob([buf], {
              type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `laporan-${_finTab}-${new Date().toISOString().slice(0, 10)}.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            // Ditunda: sebagian browser membatalkan unduhan kalau URL objek dicabut
            // tepat setelah click().
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            toast('Export Excel berhasil');
          }
