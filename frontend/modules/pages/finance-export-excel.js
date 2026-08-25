          // ── EXPORT EXCEL LAPORAN KEUANGAN ─────────────────────────────────────
          //
          // Dipakai ExcelJS, BUKAN SheetJS. SheetJS community tidak bisa menulis
          // style sama sekali — bold, border, fill, merge semuanya fitur berbayar.
          // SheetJS tetap dipakai untuk IMPOR karena parsernya lebih toleran.
          //
          // Yang paling menentukan kesan "dokumen" vs "spreadsheet" justru bukan
          // warna, tapi GRIDLINE DIMATIKAN. Selama gridline menyala, sebagus apa
          // pun tabelnya tetap terbaca sebagai lembar kerja. Semua sheet di sini
          // mematikannya dan menggambar garisnya sendiri hanya di tempat yang
          // bermakna secara akuntansi.
          //
          // Dua aturan yang tidak boleh dilanggar karena menyangkut kegunaan:
          //
          //   1. ANGKA DITULIS SEBAGAI ANGKA, tidak pernah string "Rp 1.234.567".
          //      Angka yang jadi teks tidak bisa dijumlah, dan seluruh guna file
          //      ini hilang.
          //   2. SUBTOTAL DIJUMLAH DARI BARIS RINCIANNYA SENDIRI, bukan diambil
          //      dari field ringkasan. `d.bebanHPP` misalnya hanya memuat 5-1001
          //      tanpa 5-1002, sehingga subtotalnya pernah tidak sama dengan
          //      angka-angka yang tercetak persis di atasnya.

          const _XLS_FMT     = '#,##0;(#,##0);"-"';
          const _XLS_FMT_PCT = '0.0%';
          const _XLS_FONT    = 'Calibri';

          const _XLS_WARNA = {
            tinta:    'FF1F2937',   // teks utama
            redup:    'FF6B7280',   // teks sekunder
            garis:    'FFD1D5DB',   // garis tipis tabel
            garisTua: 'FF1F2937',   // garis total
            brand:    'FFB91C2E',   // merah Lacos untuk aksen
            kepala:   'FF1F3864',   // kop tabel
            seksi:    'FFE8EDF5',   // arsir judul seksi
            zebra:    'FFF7F9FC',   // selang-seling baris
            kpiBg:    'FFF1F5F9',
            positif:  'FF15803D',
            negatif:  'FFB91C1C',
          };

          const _XLS_PERUSAHAAN = {
            nama:   'LACOS ADVERTISING',
            alamat: 'Jl. Panti Karya No. 11, Taman, Mojorejo, Madiun 63139',
            kontak: 'WA 081803390888   |   lacosmadiun@gmail.com',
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

          function _xlsHuruf(n) { return String.fromCharCode(64 + n); }
          function _xlsFont(o)  { return { name: _XLS_FONT, color: { argb: _XLS_WARNA.tinta }, size: 10, ...o }; }
          function _xlsIsi(argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb } }; }

          // ── Kerangka dokumen ─────────────────────────────────────────────────

          function _xlsSheetBaru(wb, nama, nKolom) {
            const ws = wb.addWorksheet(nama, {
              // Gridline mati = dokumen, bukan lembar kerja. Ini perubahan visual
              // paling besar per baris kode di seluruh file.
              views: [{ showGridLines: false }],
              properties: { tabColor: { argb: _XLS_WARNA.brand } },
            });
            ws._nKolom = nKolom;
            ws._zebra = 0;
            return ws;
          }

          function _xlsGabung(ws, baris, teks, font, align) {
            ws.mergeCells(`A${baris}:${_xlsHuruf(ws._nKolom)}${baris}`);
            const sel = ws.getCell(`A${baris}`);
            sel.value = teks;
            if (font) sel.font = _xlsFont(font);
            sel.alignment = { horizontal: align || 'center', vertical: 'middle' };
            return sel;
          }

          function _xlsKop(ws, judul, periode) {
            // Kop sengaja DIPADATKAN. Excel hanya bisa membekukan baris dari atas,
            // jadi tiap baris di sini menambah tinggi area beku — versi sebelumnya
            // memakai 9 baris dan membuat area beku jadi 14 baris, memakan hampir
            // seluruh layar. Satuan rupiah dipindah ke judul kolom ("JUMLAH (Rp)")
            // supaya tidak perlu barisnya sendiri.
            ws.getRow(1).height = 5;
            for (let c = 1; c <= ws._nKolom; c++) ws.getRow(1).getCell(c).fill = _xlsIsi(_XLS_WARNA.brand);

            _xlsGabung(ws, 2, _XLS_PERUSAHAAN.nama, { size: 15, bold: true });
            _xlsGabung(ws, 3, `${_XLS_PERUSAHAAN.alamat}   |   ${_XLS_PERUSAHAAN.kontak}`,
              { size: 8, color: { argb: _XLS_WARNA.redup } });

            const jd = _xlsGabung(ws, 4, judul, { size: 13, bold: true, color: { argb: _XLS_WARNA.kepala } });
            jd.border = { bottom: { style: 'medium', color: { argb: _XLS_WARNA.brand } } };
            ws.getRow(4).height = 21;

            _xlsGabung(ws, 5, periode, { size: 9, color: { argb: _XLS_WARNA.redup } });
            return 7;
          }

          // Papan ringkasan. Ditata SEBARIS penuh (bukan 2x2 seperti sebelumnya)
          // supaya hanya makan 2 baris — lihat alasan pemadatan di _xlsKop.
          // Kolom dibagi rata; sisa pembagian dilempar ke kotak terakhir.
          function _xlsKpi(ws, barisKe, kotak) {
            const n = kotak.length;
            const lebarDasar = Math.floor(ws._nKolom / n);
            let mulai = 1;
            const rentang = kotak.map((_, i) => {
              const lebar = (i === n - 1) ? (ws._nKolom - mulai + 1) : Math.max(1, lebarDasar);
              const r = [_xlsHuruf(mulai), _xlsHuruf(Math.min(ws._nKolom, mulai + lebar - 1))];
              mulai += lebar;
              return r;
            });

            const rLbl = barisKe, rVal = barisKe + 1;
            ws.getRow(rLbl).height = 14;
            ws.getRow(rVal).height = 21;

            kotak.forEach((k, j) => {
              const [c1, c2] = rentang[j];
              if (c1 !== c2) {
                ws.mergeCells(`${c1}${rLbl}:${c2}${rLbl}`);
                ws.mergeCells(`${c1}${rVal}:${c2}${rVal}`);
              }
              const lbl = ws.getCell(`${c1}${rLbl}`);
              lbl.value = k.label;
              lbl.font = _xlsFont({ size: 8, bold: true, color: { argb: _XLS_WARNA.redup } });
              lbl.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
              lbl.fill = _xlsIsi(_XLS_WARNA.kpiBg);
              lbl.border = { top: { style: 'thin', color: { argb: _XLS_WARNA.garis } } };

              const val = ws.getCell(`${c1}${rVal}`);
              val.value = k.nilai;
              val.numFmt = k.pct ? _XLS_FMT_PCT : _XLS_FMT;
              val.font = _xlsFont({
                size: 13, bold: true,
                color: { argb: k.nilai < 0 ? _XLS_WARNA.negatif
                               : (k.tegas ? _XLS_WARNA.positif : _XLS_WARNA.tinta) },
              });
              val.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
              val.fill = _xlsIsi(_XLS_WARNA.kpiBg);
              val.border = { bottom: { style: 'thin', color: { argb: _XLS_WARNA.garis } } };
            });
            return rVal + 2;
          }

          function _xlsKepalaTabel(ws, barisKe, kolom, kolomAngka) {
            const row = ws.getRow(barisKe);
            kolom.forEach((teks, i) => {
              const sel = row.getCell(i + 1);
              sel.value = teks;
              sel.font = _xlsFont({ size: 9, bold: true, color: { argb: 'FFFFFFFF' } });
              sel.fill = _xlsIsi(_XLS_WARNA.kepala);
              sel.alignment = { horizontal: kolomAngka.has(i) ? 'right' : 'left', vertical: 'middle', indent: 1 };
            });
            row.height = 22;
            ws._kepalaBaris = barisKe;
            return barisKe + 1;
          }

          // gaya: 'seksi' | 'item' | 'subtotal' | 'total'
          function _xlsBaris(ws, barisKe, nilai, kolomAngka, gaya, opsi) {
            const o = opsi || {};
            const row = ws.getRow(barisKe);
            const tebal = gaya === 'seksi' || gaya === 'subtotal' || gaya === 'total';

            // Selang-seling hanya pada baris item; subtotal & seksi punya penanda
            // sendiri, kalau ikut diselang-seling justru jadi ramai.
            let zebra = false;
            if (gaya === 'item') { ws._zebra++; zebra = ws._zebra % 2 === 0; }
            else { ws._zebra = 0; }

            nilai.forEach((v, i) => {
              const sel = row.getCell(i + 1);
              if (v !== null && v !== undefined) sel.value = v;

              const angka = kolomAngka.has(i) && typeof v === 'number';
              if (angka) sel.numFmt = (o.pctKolom === i) ? _XLS_FMT_PCT : _XLS_FMT;

              let warna = _XLS_WARNA.tinta;
              if (gaya === 'total') warna = _XLS_WARNA.kepala;
              if (angka && v < 0)   warna = _XLS_WARNA.negatif;

              sel.font = _xlsFont({
                size: gaya === 'total' ? 11 : 10,
                bold: tebal,
                color: { argb: warna },
              });
              sel.alignment = {
                horizontal: kolomAngka.has(i) ? 'right' : 'left',
                vertical: 'middle',
                indent: (gaya === 'item' && o.indent === i) ? 2 : 1,
              };

              if (gaya === 'seksi') sel.fill = _xlsIsi(_XLS_WARNA.seksi);
              else if (zebra)       sel.fill = _xlsIsi(_XLS_WARNA.zebra);

              // Garis tunggal di atas subtotal, garis ganda mengapit total akhir —
              // konvensi baku laporan keuangan, bukan hiasan.
              if (gaya === 'subtotal') {
                sel.border = { top: { style: 'thin', color: { argb: _XLS_WARNA.garis } } };
              }
              if (gaya === 'total') {
                sel.border = {
                  top:    { style: 'thin',   color: { argb: _XLS_WARNA.garisTua } },
                  bottom: { style: 'double', color: { argb: _XLS_WARNA.garisTua } },
                };
              }
            });
            if (gaya === 'seksi' || gaya === 'total') row.height = 20;
            return barisKe + 1;
          }

          // Bar dalam sel lewat conditional formatting. Ini satu-satunya cara
          // menampilkan grafik di ExcelJS — pustaka ini tidak bisa membuat chart
          // Excel sungguhan.
          function _xlsBarData(ws, ref) {
            ws.addConditionalFormatting({
              ref,
              rules: [{
                type: 'dataBar',
                // `cfvo` WAJIB ada — tanpa titik min/max, writer ExcelJS melempar
                // "Cannot read properties of undefined (reading 'forEach')" saat
                // menulis buffer, bukan saat aturannya ditambahkan.
                cfvo: [{ type: 'min' }, { type: 'max' }],
                minLength: 0, maxLength: 100,
                color: { argb: _XLS_WARNA.kepala }, showValue: true, gradient: false,
              }],
            });
          }

          function _xlsTutup(ws, barisKe, lebar, opsi) {
            const o = opsi || {};
            const r = barisKe + 1;
            const sel = _xlsGabung(ws, r,
              `Dicetak ${_xlsTgl(new Date().toISOString())}`
                + (window.currentEmail ? ` oleh ${window.currentEmail}` : ''),
              { size: 8, italic: true, color: { argb: _XLS_WARNA.redup } }, 'left');
            sel.border = { top: { style: 'hair', color: { argb: _XLS_WARNA.garis } } };

            lebar.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

            // Excel hanya bisa membekukan baris DARI ATAS, jadi membekukan baris
            // judul tabel otomatis ikut membekukan kop + papan KPI di atasnya.
            // Karena itu freeze hanya dipasang pada laporan berbentuk DAFTAR yang
            // memang panjang; laporan berbentuk statement (Laba Rugi, Neraca)
            // muat dalam satu layar dan tidak perlu dibekukan sama sekali.
            const beku = ws._kepalaBaris;
            ws.views = o.beku
              ? [{ showGridLines: false, state: 'frozen', ySplit: beku }]
              : [{ showGridLines: false }];

            if (o.filter && beku) {
              ws.autoFilter = { from: { row: beku, column: 1 },
                                to:   { row: barisKe - 1, column: ws._nKolom } };
            }

            // Penerimanya akan mencetak atau mem-PDF-kan ini lagi.
            ws.pageSetup = {
              paperSize: 9,
              orientation: ws._nKolom > 4 ? 'landscape' : 'portrait',
              fitToPage: true, fitToWidth: 1, fitToHeight: 0,
              horizontalCentered: true,
              margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
              // Selalu dipasang: ini pengulangan judul saat DICETAK, tidak ada
              // hubungannya dengan freeze di layar.
              printTitlesRow: beku ? `${beku}:${beku}` : undefined,
            };
            ws.headerFooter = {
              oddFooter: '&L&8' + _XLS_PERUSAHAAN.nama + '&R&8Halaman &P dari &N',
            };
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

              // `pendapatanBreakdown` dikirim endpoint /finance/pl (lihat engine.ts
              // baris 305) tapi sebelumnya tidak pernah dipakai — itu sebabnya
              // bagian Pendapatan cuma satu baris total tanpa rincian sama sekali.
              const pend = d.pendapatanBreakdown || [];

              const jml = (rows) => rows.reduce((t, b) => t + _xlsNum(b.nilai), 0);
              const pendapatan = pend.length ? jml(pend) : _xlsNum(d.pendapatan);
              const totalHpp   = hpp.length ? jml(hpp) : _xlsNum(d.bebanHPP);
              const totalOps   = ops.length ? jml(ops) : _xlsNum(d.bebanLain);
              const labaKotor  = pendapatan - totalHpp;
              const labaBersih = labaKotor - totalOps;
              const pct = (n) => (pendapatan ? n / pendapatan : 0);

              const ws = _xlsSheetBaru(wb, 'Laba Rugi', 4);
              const KA = new Set([2, 3]);
              let r = _xlsKop(ws, 'LAPORAN LABA RUGI', periode);
              r = _xlsKpi(ws, r, [
                { label: 'PENDAPATAN',  nilai: pendapatan },
                { label: 'LABA KOTOR',  nilai: labaKotor },
                { label: 'LABA BERSIH', nilai: labaBersih, tegas: true },
                { label: 'MARGIN BERSIH', nilai: pct(labaBersih), pct: true },
              ]);
              // Kolom % memberi analisis vertikal — tiap pos relatif terhadap
              // pendapatan. Ini yang membedakan laporan manajemen dari daftar angka.
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN', 'JUMLAH (Rp)', '% PENDAPATAN'], KA);
              const P = { pctKolom: 3, indent: 1 };

              r = _xlsBaris(ws, r, ['', 'PENDAPATAN', null, null], KA, 'seksi', P);
              for (const b of pend) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', P);
              }
              r = _xlsBaris(ws, r, ['', 'Total Pendapatan', pendapatan, pct(pendapatan)], KA, 'subtotal', P);

              r = _xlsBaris(ws, r, ['', 'HARGA POKOK PENJUALAN', null, null], KA, 'seksi', P);
              for (const b of hpp) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', P);
              }
              r = _xlsBaris(ws, r, ['', 'Total Harga Pokok Penjualan', totalHpp, pct(totalHpp)], KA, 'subtotal', P);
              r = _xlsBaris(ws, r, ['', 'LABA KOTOR', labaKotor, pct(labaKotor)], KA, 'subtotal', P);

              r = _xlsBaris(ws, r, ['', 'BEBAN OPERASIONAL', null, null], KA, 'seksi', P);
              for (const b of ops) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', P);
              }
              r = _xlsBaris(ws, r, ['', 'Total Beban Operasional', totalOps, pct(totalOps)], KA, 'subtotal', P);
              r = _xlsBaris(ws, r, ['', 'LABA BERSIH', labaBersih, pct(labaBersih)], KA, 'total', P);

              _xlsTutup(ws, r, [12, 44, 20, 15]);   // statement: tanpa freeze
            },

            'pendapatan-kategori'(wb, periode) {
              const d = FIN_PENDAPATAN_KATEGORI || {};
              const buckets = Array.isArray(d.buckets) ? d.buckets : [];
              const total = _xlsNum(d.total);

              const ws = _xlsSheetBaru(wb, 'Pendapatan per Kategori', 4);
              const KA = new Set([2, 3]);
              let r = _xlsKop(ws, 'RINCIAN PENDAPATAN PER KATEGORI', periode);

              const terbesar = buckets.reduce((a, b) => (_xlsNum(b.total) > _xlsNum(a?.total) ? b : a), buckets[0]);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL PENDAPATAN', nilai: total, tegas: true },
                { label: 'JUMLAH BUCKET', nilai: buckets.length },
                { label: `TERBESAR — ${terbesar ? terbesar.coa_nama : '-'}`, nilai: _xlsNum(terbesar?.total) },
                { label: 'KONTRIBUSI TERBESAR', nilai: total ? _xlsNum(terbesar?.total) / total : 0, pct: true },
              ]);

              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN', 'JUMLAH (Rp)', '% TOTAL'], KA);
              const P = { pctKolom: 3, indent: 1 };
              const rMulai = r;

              for (const b of buckets) {
                r = _xlsBaris(ws, r,
                  [b.coa_kode || '', String(b.coa_nama || '').toUpperCase(), null, null], KA, 'seksi', P);

                const rincian = Array.isArray(b.rincian) ? b.rincian : [];
                // Bucket tanpa dimensi kategori (Bahan, Jasa) tidak diberi baris
                // rincian yang isinya cuma menyalin subtotalnya sendiri.
                const perlu = rincian.length > 1
                  || (rincian.length === 1 && rincian[0].kategori !== '(tanpa kategori)');
                if (perlu) {
                  for (const x of rincian) {
                    const kat = x.kategori === '(tanpa kategori)' ? 'Tanpa kategori' : (x.kategori || '-');
                    r = _xlsBaris(ws, r, ['', kat, _xlsNum(x.nilai),
                      total ? _xlsNum(x.nilai) / total : 0], KA, 'item', P);
                  }
                }
                r = _xlsBaris(ws, r, ['', `Total ${b.coa_nama || ''}`, _xlsNum(b.total),
                  total ? _xlsNum(b.total) / total : 0], KA, 'subtotal', P);
              }
              r = _xlsBaris(ws, r, ['', 'TOTAL PENDAPATAN', total, total ? 1 : 0], KA, 'total', P);

              // Bar di kolom % supaya proporsi antar kategori langsung terbaca.
              _xlsBarData(ws, `D${rMulai}:D${r - 2}`);
              _xlsTutup(ws, r, [12, 40, 20, 16], { beku: true });
            },

            'pl-orders'(wb, periode) {
              const d = _finData || {};
              const ws = _xlsSheetBaru(wb, 'Laba Rugi per Order', 7);
              const KA = new Set([3, 4, 5, 6]);
              let r = _xlsKop(ws, 'LABA RUGI PER ORDER', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL PENDAPATAN', nilai: _xlsNum(d.totalPendapatan) },
                { label: 'TOTAL HPP', nilai: _xlsNum(d.totalHpp) },
                { label: 'LABA KOTOR', nilai: _xlsNum(d.totalLabaKotor), tegas: true },
                { label: 'MARGIN RATA-RATA', nilai: _xlsNum(d.avgMarginPct) / 100, pct: true },
              ]);
              r = _xlsKepalaTabel(ws, r,
                ['NO. ORDER', 'PELANGGAN', 'SELESAI', 'PENDAPATAN (Rp)', 'HPP (Rp)', 'LABA KOTOR (Rp)', 'MARGIN'], KA);
              const P = { pctKolom: 6 };
              const rMulai = r;

              for (const o of (d.orders || [])) {
                r = _xlsBaris(ws, r, [
                  o.nomorOrder || '',
                  o.customerNama || '',
                  String(o.tanggalSelesai || '').slice(0, 10),
                  _xlsNum(o.pendapatan), _xlsNum(o.hpp), _xlsNum(o.labaKotor),
                  _xlsNum(o.marginPct) / 100,
                ], KA, 'item', P);
              }
              r = _xlsBaris(ws, r, ['TOTAL', '', '',
                _xlsNum(d.totalPendapatan), _xlsNum(d.totalHpp), _xlsNum(d.totalLabaKotor),
                _xlsNum(d.avgMarginPct) / 100], KA, 'total', P);

              _xlsBarData(ws, `F${rMulai}:F${r - 2}`);
              _xlsTutup(ws, r, [18, 30, 13, 18, 16, 18, 12], { filter: true, beku: true });
            },

            cashflow(wb, periode) {
              const d = _finData || {};
              const ws = _xlsSheetBaru(wb, 'Arus Kas', 5);
              const KA = new Set([1, 2, 3, 4]);
              let r = _xlsKop(ws, 'LAPORAN ARUS KAS', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL KAS MASUK', nilai: _xlsNum(d.totalInflow) },
                { label: 'TOTAL KAS KELUAR', nilai: _xlsNum(d.totalOutflow) },
                { label: 'ARUS KAS BERSIH', nilai: _xlsNum(d.totalNet), tegas: true },
                { label: 'JUMLAH PERIODE', nilai: (d.months || []).length },
              ]);
              r = _xlsKepalaTabel(ws, r,
                ['PERIODE', 'KAS MASUK (Rp)', 'KAS KELUAR (Rp)', 'ARUS KAS BERSIH (Rp)', 'SALDO KUMULATIF (Rp)'], KA);

              for (const m of (d.months || [])) {
                r = _xlsBaris(ws, r, [
                  m.label || m.period || '',
                  _xlsNum(m.inflow), _xlsNum(m.outflow), _xlsNum(m.net),
                  _xlsNum(m.runningBalance ?? m.saldo),
                ], KA, 'item');
              }
              r = _xlsBaris(ws, r, ['TOTAL', _xlsNum(d.totalInflow), _xlsNum(d.totalOutflow),
                _xlsNum(d.totalNet), null], KA, 'total');

              _xlsTutup(ws, r, [20, 18, 18, 20, 22], { beku: true });
            },

            neraca(wb, periode) {
              const d = _finData || {};
              const ws = _xlsSheetBaru(wb, 'Neraca', 3);
              const KA = new Set([2]);
              const selisih = _xlsNum(d.selisih);
              let r = _xlsKop(ws, 'NERACA', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL ASET', nilai: _xlsNum(d.total_aset), tegas: true },
                { label: 'TOTAL LIABILITAS + EKUITAS', nilai: _xlsNum(d.total_liabilitas_ekuitas) },
              ]);
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN', 'JUMLAH (Rp)'], KA);
              const P = { indent: 1 };

              const seksi = (judul, rows, labelTotal, totalVal) => {
                r = _xlsBaris(ws, r, ['', judul, null], KA, 'seksi', P);
                for (const x of (rows || [])) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', P);
                }
                r = _xlsBaris(ws, r, ['', labelTotal, _xlsNum(totalVal)], KA, 'subtotal', P);
              };

              seksi('ASET', d.aset, 'Total Aset', d.total_aset);
              r = _xlsBaris(ws, r, ['', '', null], KA, 'item', P);
              seksi('LIABILITAS', d.liabilitas, 'Total Liabilitas', d.total_liabilitas);
              r = _xlsBaris(ws, r, ['', '', null], KA, 'item', P);

              r = _xlsBaris(ws, r, ['', 'EKUITAS', null], KA, 'seksi', P);
              for (const x of (d.ekuitas || [])) {
                r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', P);
              }
              r = _xlsBaris(ws, r, ['', 'Laba Periode Berjalan', _xlsNum(d.laba_periode)], KA, 'item', P);
              r = _xlsBaris(ws, r, ['', 'Total Ekuitas',
                _xlsNum(d.total_ekuitas) + _xlsNum(d.laba_periode)], KA, 'subtotal', P);
              r = _xlsBaris(ws, r, ['', 'TOTAL LIABILITAS + EKUITAS',
                _xlsNum(d.total_liabilitas_ekuitas)], KA, 'total', P);

              // Selisih ditulis apa adanya. Neraca yang tidak seimbang adalah
              // informasi penting bagi owner, bukan sesuatu yang disembunyikan.
              r = _xlsBaris(ws, r, ['',
                selisih === 0 ? 'Neraca seimbang' : 'SELISIH BELUM TERJELASKAN',
                selisih], KA, 'item', P);
              if (selisih !== 0) {
                ws.getRow(r - 1).getCell(2).font =
                  _xlsFont({ bold: true, color: { argb: _XLS_WARNA.negatif } });
              }

              _xlsTutup(ws, r, [12, 46, 22]);   // statement: tanpa freeze
            },

            'trial-balance'(wb, periode) {
              const rows = FIN_TRIAL_BALANCE || [];
              const TIPE = {
                asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas',
                revenue: 'Pendapatan', expense: 'Beban',
              };
              const totD = rows.reduce((s, x) => s + _xlsNum(x.debit), 0);
              const totK = rows.reduce((s, x) => s + _xlsNum(x.kredit), 0);

              const ws = _xlsSheetBaru(wb, 'Saldo Akun', 5);
              const KA = new Set([3, 4]);
              let r = _xlsKop(ws, 'DAFTAR SALDO AKUN (NERACA SALDO)', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL DEBIT', nilai: totD },
                { label: 'TOTAL KREDIT', nilai: totK },
                { label: 'JUMLAH AKUN', nilai: rows.length },
                { label: 'SELISIH', nilai: totD - totK, tegas: totD === totK },
              ]);
              r = _xlsKepalaTabel(ws, r, ['KODE', 'NAMA AKUN', 'TIPE', 'DEBIT (Rp)', 'KREDIT (Rp)'], KA);

              for (const x of rows) {
                r = _xlsBaris(ws, r, [
                  x.coa_kode || '', x.coa_nama || '', TIPE[x.coa_tipe] || x.coa_tipe || '',
                  _xlsNum(x.debit), _xlsNum(x.kredit),
                ], KA, 'item');
              }
              r = _xlsBaris(ws, r, ['', 'TOTAL', '', totD, totK], KA, 'total');

              _xlsTutup(ws, r, [12, 40, 14, 18, 18], { filter: true, beku: true });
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
