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
            tinta:        'FF1E293B',   // Slate 800 (teks utama nyaman dibaca)
            redup:        'FF64748B',   // Slate 500 (teks sekunder)
            garis:        'FFE2E8F0',   // Slate 200 (garis tabel tipis & halus)
            garisTua:     'FF334155',   // Slate 700 (garis total akuntansi)
            brand:        'FFB91C2E',   // Merah Lacos (aksen brand)
            kepala:       'FF1E3A8A',   // Navy 900 (header tabel & kop)
            seksi:        'FFF1F5F9',   // Slate 100 (arsir judul seksi)
            subseksi:     'FFF8FAFC',   // Slate 50 (arsir sub-kategori)
            zebra:        'FFFAFAFC',   // Zebra lembut
            kpiBg:        'FFF8FAFC',
            positif:      'FF15803D',   // Emerald green
            positifBg:    'FFDCFCE7',   // Mint green tint (highlight laba)
            negatif:      'FFB91C1C',   // Crimson red
            negatifBg:    'FFFEE2E2',   // Rose red tint (highlight rugi)
            peringatan:   'FFD97706',   // Amber
            peringatanBg: 'FFFFFBEB',   // Soft amber tint
            voucherHdr:   'FFE8EDF8',   // Soft navy tint (header voucher jurnal)
            voucherTeks:  'FF1E3A8A',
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
            let from = document.getElementById('fin-from')?.value || '';
            let to   = document.getElementById('fin-to')?.value || '';
            if (_finTab === 'jurnal') {
              from = document.getElementById('jurnal-from')?.value || from;
              to   = document.getElementById('jurnal-to')?.value || to;
            }
            if (_finTab === 'neraca') return `Per ${_xlsTgl(to)}`;
            if (_finTab === 'pl-comparative' && FIN_PL_COMPARATIVE) {
              return `Perbandingan ${FIN_PL_COMPARATIVE.label1 || FIN_PL_COMPARATIVE.period1} dengan ${FIN_PL_COMPARATIVE.label2 || FIN_PL_COMPARATIVE.period2}`;
            }
            if (!from && !to) return 'Semua Periode';
            return `Untuk periode ${_xlsTgl(from)} s/d ${_xlsTgl(to)}`;
          }

          function _xlsHuruf(n) { return String.fromCharCode(64 + n); }
          function _xlsFont(o)  { return { name: _XLS_FONT, color: { argb: _XLS_WARNA.tinta }, size: 10, ...o }; }
          function _xlsIsi(argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb } }; }

          // ── Kerangka dokumen ─────────────────────────────────────────────────

          function _xlsSheetBaru(wb, nama, nKolom) {
            const ws = wb.addWorksheet(nama, {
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
            ws.getRow(1).height = 6;
            for (let c = 1; c <= ws._nKolom; c++) ws.getRow(1).getCell(c).fill = _xlsIsi(_XLS_WARNA.brand);

            _xlsGabung(ws, 2, _XLS_PERUSAHAAN.nama, { size: 14, bold: true, color: { argb: _XLS_WARNA.kepala } });
            _xlsGabung(ws, 3, `${_XLS_PERUSAHAAN.alamat}   |   ${_XLS_PERUSAHAAN.kontak}`,
              { size: 8.5, color: { argb: _XLS_WARNA.redup } });

            const jd = _xlsGabung(ws, 4, judul, { size: 13, bold: true, color: { argb: _XLS_WARNA.tinta } });
            jd.border = { bottom: { style: 'medium', color: { argb: _XLS_WARNA.brand } } };
            ws.getRow(4).height = 22;

            _xlsGabung(ws, 5, periode, { size: 9, italic: true, color: { argb: _XLS_WARNA.redup } });
            ws.getRow(6).height = 6;
            return 7;
          }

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
            ws.getRow(rLbl).height = 16;
            ws.getRow(rVal).height = 24;

            kotak.forEach((k, j) => {
              const [c1, c2] = rentang[j];
              if (c1 !== c2) {
                ws.mergeCells(`${c1}${rLbl}:${c2}${rLbl}`);
                ws.mergeCells(`${c1}${rVal}:${c2}${rVal}`);
              }
              const lbl = ws.getCell(`${c1}${rLbl}`);
              lbl.value = k.label;
              lbl.font = _xlsFont({ size: 8, bold: true, color: { argb: _XLS_WARNA.redup } });
              lbl.alignment = { horizontal: 'left', vertical: 'bottom', indent: 1 };
              lbl.fill = _xlsIsi(_XLS_WARNA.kpiBg);
              lbl.border = {
                top: { style: 'medium', color: { argb: _XLS_WARNA.brand } },
                left: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
                right: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
              };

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
              val.border = {
                bottom: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
                left: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
                right: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
              };
            });
            ws.getRow(rVal + 1).height = 8;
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
            row.height = 24;
            ws._kepalaBaris = barisKe;
            return barisKe + 1;
          }

          function _xlsBarisSpasi(ws, barisKe, tinggi = 8) {
            ws.getRow(barisKe).height = tinggi;
            return barisKe + 1;
          }

          function _xlsBarisSeksiBanner(ws, barisKe, teks, indent = 0) {
            ws.mergeCells(`A${barisKe}:${_xlsHuruf(ws._nKolom)}${barisKe}`);
            const sel = ws.getCell(`A${barisKe}`);
            sel.value = teks;
            sel.font = _xlsFont({ size: 9.5, bold: true, color: { argb: _XLS_WARNA.kepala } });
            sel.fill = _xlsIsi(indent > 0 ? _XLS_WARNA.subseksi : _XLS_WARNA.seksi);
            sel.alignment = { horizontal: 'left', vertical: 'middle', indent: indent > 0 ? 2 : 1 };
            sel.border = {
              top: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
              bottom: { style: 'thin', color: { argb: _XLS_WARNA.garis } },
            };
            ws.getRow(barisKe).height = 22;
            return barisKe + 1;
          }

          function _xlsBarisTotalHighlight(ws, barisKe, label, nilai, pctVal, opsi = {}) {
            const row = ws.getRow(barisKe);
            const isLabaBersih = opsi.isLabaBersih;
            const isPositif = nilai >= 0;
            const bg = isLabaBersih ? (isPositif ? _XLS_WARNA.positifBg : _XLS_WARNA.negatifBg) : _XLS_WARNA.kpiBg;
            const fg = isLabaBersih ? (isPositif ? _XLS_WARNA.positif : _XLS_WARNA.negatif) : _XLS_WARNA.kepala;

            for (let c = 1; c <= ws._nKolom; c++) {
              const sel = row.getCell(c);
              sel.fill = _xlsIsi(bg);
              sel.border = {
                top: { style: 'thin', color: { argb: _XLS_WARNA.garisTua } },
                bottom: { style: 'double', color: { argb: _XLS_WARNA.garisTua } },
              };
            }

            const selLabel = row.getCell(2);
            selLabel.value = label;
            selLabel.font = _xlsFont({ size: isLabaBersih ? 11.5 : 10.5, bold: true, color: { argb: fg } });
            selLabel.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

            const selNilai = row.getCell(3);
            selNilai.value = nilai;
            selNilai.numFmt = _XLS_FMT;
            selNilai.font = _xlsFont({ size: isLabaBersih ? 11.5 : 10.5, bold: true, color: { argb: fg } });
            selNilai.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };

            if (pctVal !== null && pctVal !== undefined && ws._nKolom >= 4) {
              const selPct = row.getCell(4);
              selPct.value = pctVal;
              selPct.numFmt = _XLS_FMT_PCT;
              selPct.font = _xlsFont({ size: isLabaBersih ? 10.5 : 9.5, bold: true, color: { argb: fg } });
              selPct.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };
            }

            row.height = isLabaBersih ? 26 : 23;
            return barisKe + 1;
          }

          // gaya: 'seksi' | 'item' | 'subtotal' | 'total'
          function _xlsBaris(ws, barisKe, nilai, kolomAngka, gaya, opsi = {}) {
            const row = ws.getRow(barisKe);
            const tebal = gaya === 'seksi' || gaya === 'subtotal' || gaya === 'total';

            let zebra = false;
            if (gaya === 'item') { ws._zebra++; zebra = ws._zebra % 2 === 0; }
            else { ws._zebra = 0; }

            nilai.forEach((v, i) => {
              const sel = row.getCell(i + 1);
              if (v !== null && v !== undefined) sel.value = v;

              const angka = kolomAngka.has(i) && typeof v === 'number';
              if (angka) sel.numFmt = (opsi.pctKolom === i) ? _XLS_FMT_PCT : _XLS_FMT;

              let warna = _XLS_WARNA.tinta;
              if (gaya === 'total') warna = _XLS_WARNA.kepala;
              if (angka && v < 0)   warna = _XLS_WARNA.negatif;
              if (opsi.warnaCol && opsi.warnaCol[i]) warna = opsi.warnaCol[i];

              sel.font = _xlsFont({
                size: gaya === 'total' ? 11 : (gaya === 'subtotal' ? 9.5 : 9.5),
                bold: tebal,
                color: { argb: warna },
              });
              sel.alignment = {
                horizontal: kolomAngka.has(i) ? 'right' : 'left',
                vertical: 'middle',
                indent: (gaya === 'item' && opsi.indent !== undefined) ? opsi.indent : (gaya === 'subtotal' ? 1 : 1),
              };

              if (gaya === 'seksi') sel.fill = _xlsIsi(_XLS_WARNA.seksi);
              else if (zebra)       sel.fill = _xlsIsi(_XLS_WARNA.zebra);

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

            row.height = gaya === 'total' ? 24 : (gaya === 'subtotal' ? 21 : 20);
            return barisKe + 1;
          }

          function _xlsBarData(ws, ref) {
            ws.addConditionalFormatting({
              ref,
              rules: [{
                type: 'dataBar',
                cfvo: [{ type: 'min' }, { type: 'max' }],
                minLength: 0, maxLength: 100,
                color: { argb: _XLS_WARNA.kepala }, showValue: true, gradient: false,
              }],
            });
          }

          /** Tanggal hari ini di WIB (YYYY-MM-DD). toISOString() = UTC: 00.00–06.59 WIB jatuh ke kemarin. */
          function _xlsHariIniWib() {
            return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
          }

          function _xlsTutup(ws, barisKe, lebar, opsi = {}) {
            const r = barisKe + 1;
            const sel = _xlsGabung(ws, r,
              `Dicetak ${_xlsTgl(_xlsHariIniWib())}`
                + (window.currentEmail ? ` oleh ${window.currentEmail}` : ''),
              { size: 8, italic: true, color: { argb: _XLS_WARNA.redup } }, 'left');
            sel.border = { top: { style: 'hair', color: { argb: _XLS_WARNA.garis } } };

            lebar.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

            const beku = ws._kepalaBaris;
            ws.views = opsi.beku
              ? [{ showGridLines: false, state: 'frozen', ySplit: beku }]
              : [{ showGridLines: false }];

            if (opsi.filter && beku) {
              ws.autoFilter = { from: { row: beku, column: 1 },
                                to:   { row: barisKe - 1, column: ws._nKolom } };
            }

            ws.pageSetup = {
              paperSize: 9,
              orientation: ws._nKolom > 5 ? 'landscape' : 'portrait',
              fitToPage: true, fitToWidth: 1, fitToHeight: 0,
              horizontalCentered: true,
              margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
              printTitlesRow: beku ? `${beku}:${beku}` : undefined,
            };
            ws.headerFooter = {
              oddFooter: '&L&8' + _XLS_PERUSAHAAN.nama + '&R&8Halaman &P dari &N',
            };
          }

          // ── Penyusun per tab ─────────────────────────────────────────────────

          const _XLS_BUILDER = {
            'sales-expenses'(wb, periode) {
              const d = _finData || {};
              if (d.basis !== 'sales-expenses') throw new Error('Data screening belum tersedia');
              const ws = _xlsSheetBaru(wb, 'Ringkasan', 3);
              const right = new Set([2]);
              let r = _xlsKop(ws, 'LAPORAN PENJUALAN DAN EXPENSES', periode);
              r = _xlsKepalaTabel(ws, r, ['KODE LAPORAN', 'URAIAN', 'NILAI (Rp)'], right);
              for (const [group, title, total] of [
                ['Penjualan', 'PENJUALAN', d.pendapatan],
                ['Expenses', 'EXPENSES', d.totalBeban],
              ]) {
                r = _xlsBarisSeksiBanner(ws, r, title);
                for (const a of d.akun.filter(a => a.kelompok === group)) {
                  r = _xlsBaris(ws, r, [a.kode, a.nama, _xlsNum(a.nilai)], right, 'item');
                }
                r = _xlsBaris(ws, r, ['', group === 'Penjualan' ? 'OMZET PENJUALAN NETO' : 'TOTAL EXPENSES', _xlsNum(total)], right, 'subtotal');
              }
              r = _xlsBaris(ws, r, ['', 'HASIL NETO PENJUALAN - EXPENSES', _xlsNum(d.labaBersih)], right, 'total');
              r = _xlsBarisSeksiBanner(ws, r, 'PENYESUAIAN DI LUAR PENJUALAN');
              for (const a of d.akun.filter(a => a.kelompok === 'Nonpenjualan')) {
                r = _xlsBaris(ws, r, [a.kode, a.nama, _xlsNum(a.nilai)], right, 'item');
              }
              r = _xlsBaris(ws, r, ['', 'HASIL NETO SETELAH PENYESUAIAN', _xlsNum(d.hasilSetelahPenyesuaian)], right, 'total');
              r = _xlsBarisSpasi(ws, r, 8);
              const note = _xlsGabung(ws, r++, (d.periodikSejak ? `Basis jurnal penjualan. Biaya bahan dari pembelian tunai sampai ${d.periodikSejak}, sesudahnya dari opname bulanan; biaya material dan vendor digabung sebagai Bahan Baku dan Material. HPP resep per order dikecualikan. Akun sumber tetap untuk audit.` : 'Basis jurnal penjualan. Pembelian bahan baku tunai, biaya material, dan vendor digabung sebagai Bahan Baku dan Material. HPP resep per order dikecualikan. Stok tidak digunakan. Akun sumber tetap untuk audit.'), { size: 9 }, 'left');
              note.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
              ws.getRow(r - 1).height = 42;
              _xlsTutup(ws, r, [18, 56, 23]);

              const recap = _xlsSheetBaru(wb, 'Rekap Kategori', 7);
              const recapRight = new Set([4, 5, 6]);
              r = _xlsKop(recap, 'REKAP KATEGORI LAPORAN', periode);
              r = _xlsKepalaTabel(recap, r, ['KODE LAPORAN', 'KATEGORI', 'KELOMPOK', 'AKUN SUMBER', 'DEBIT (Rp)', 'KREDIT (Rp)', 'NILAI NETO (Rp)'], recapRight);
              for (const a of d.akun) r = _xlsBaris(recap, r, [a.kode, a.nama, a.kelompok, a.kodeSumber.join(', '), a.debit, a.kredit, a.nilai], recapRight, 'item');
              _xlsTutup(recap, r, [18, 35, 18, 26, 21, 21, 21], { beku: true, filter: true });

              const detail = _xlsSheetBaru(wb, 'Transaksi', 10);
              const detailRight = new Set([7, 8, 9]);
              r = _xlsKop(detail, 'RINCIAN JURNAL PENJUALAN DAN EXPENSES', periode);
              r = _xlsKepalaTabel(detail, r, ['TANGGAL', 'NO. JURNAL', 'KATEGORI LAPORAN', 'KODE SUMBER', 'NAMA AKUN SUMBER', 'KETERANGAN', 'KELOMPOK', 'DEBIT (Rp)', 'KREDIT (Rp)', 'NILAI NETO (Rp)'], detailRight);
              for (const t of d.transaksi) r = _xlsBaris(detail, r, [String(t.tanggal).slice(0, 10), t.nomor, t.nama, t.kodeSumber, t.namaSumber, t.keterangan, t.kelompok, t.debit, t.kredit, t.nilai], detailRight, 'item');
              _xlsTutup(detail, r, [16, 23, 35, 17, 32, 65, 18, 21, 21, 21], { beku: true, filter: true });
            },
            pl(wb, periode) {
              const d = _finData || {};
              const breakdown = d.bebanBreakdown || [];
              const hpp = breakdown.filter(b => b.kode === '5-1001' || b.kode === '5-1002');
              const ops = breakdown.filter(b => b.kode !== '5-1001' && b.kode !== '5-1002');
              const pend = d.pendapatanBreakdown || [];

              const jml = (rows) => rows.reduce((t, b) => t + _xlsNum(b.nilai), 0);
              const pendapatan = pend.length ? jml(pend) : _xlsNum(d.pendapatan);
              const totalHpp   = hpp.length ? jml(hpp) : _xlsNum(d.bebanHPP);
              const totalOps   = ops.length ? jml(ops) : _xlsNum(d.bebanLain);
              const labaKotor  = pendapatan - totalHpp;
              const labaBersih = labaKotor - totalOps;
              const pct = (n) => (pendapatan ? n / pendapatan : 0);

              // ── Sheet 1: Laba Rugi Eksekutif ──
              const ws = _xlsSheetBaru(wb, 'Laba Rugi', 4);
              const KA = new Set([2, 3]);
              let r = _xlsKop(ws, 'LAPORAN LABA RUGI', periode);
              r = _xlsKpi(ws, r, [
                { label: 'PENDAPATAN',  nilai: pendapatan },
                { label: 'LABA KOTOR',  nilai: labaKotor },
                { label: 'LABA BERSIH', nilai: labaBersih, tegas: true },
                { label: 'MARGIN BERSIH', nilai: pct(labaBersih), pct: true },
              ]);
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN POS LABA RUGI', 'JUMLAH (Rp)', '% PENDAPATAN'], KA);
              const P = { pctKolom: 3 };

              // 1. Seksi Pendapatan
              r = _xlsBarisSeksiBanner(ws, r, 'I. PENDAPATAN USAHA');
              for (const b of pend) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', { indent: 1, ...P });
              }
              r = _xlsBaris(ws, r, ['', 'Total Pendapatan Usaha', pendapatan, pct(pendapatan)], KA, 'subtotal', P);
              r = _xlsBarisSpasi(ws, r, 8);

              // 2. Seksi HPP
              r = _xlsBarisSeksiBanner(ws, r, 'II. HARGA POKOK PENJUALAN (HPP)');
              for (const b of hpp) {
                r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', { indent: 1, ...P });
              }
              r = _xlsBaris(ws, r, ['', 'Total Harga Pokok Penjualan', totalHpp, pct(totalHpp)], KA, 'subtotal', P);
              r = _xlsBarisSpasi(ws, r, 6);

              // Highlight Laba Kotor
              r = _xlsBarisTotalHighlight(ws, r, 'LABA KOTOR (GROSS PROFIT)', labaKotor, pct(labaKotor));
              r = _xlsBarisSpasi(ws, r, 10);

              // 3. Seksi Beban Operasional (Grouping per Kategori Induk)
              r = _xlsBarisSeksiBanner(ws, r, 'III. BEBAN OPERASIONAL');
              
              const opsGroups = new Map();
              for (const b of ops) {
                let cat = (typeof _coaParentName === 'function' ? _coaParentName(b.kode) : '') || '';
                if (!cat || cat === 'Lainnya') {
                  const pfx = String(b.kode || '').slice(0, 3);
                  if (pfx === '5-2') cat = 'Beban SDM & Karyawan';
                  else if (pfx === '5-3') cat = 'Beban Operasional Kantor';
                  else if (pfx === '5-4') cat = 'Beban Kendaraan & Transport';
                  else if (pfx === '5-5') cat = 'Beban Pemasaran & Penjualan';
                  else if (pfx === '5-6') cat = 'Beban Pemeliharaan & Perbaikan';
                  else if (pfx === '5-7') cat = 'Beban Umum & Lainnya';
                  else cat = 'Beban Operasional Lainnya';
                }
                if (!opsGroups.has(cat)) opsGroups.set(cat, []);
                opsGroups.get(cat).push(b);
              }

              if (opsGroups.size > 1) {
                for (const [catName, items] of opsGroups.entries()) {
                  r = _xlsBaris(ws, r, ['', `• ${String(catName).toUpperCase()}`, null, null], KA, 'seksi', { indent: 1 });
                  for (const b of items) {
                    r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', { indent: 2, ...P });
                  }
                  const catSubtotal = jml(items);
                  r = _xlsBaris(ws, r, ['', `Subtotal ${catName}`, catSubtotal, pct(catSubtotal)], KA, 'subtotal', P);
                }
              } else {
                for (const b of ops) {
                  r = _xlsBaris(ws, r, [b.kode || '', b.nama || '', _xlsNum(b.nilai), pct(_xlsNum(b.nilai))], KA, 'item', { indent: 1, ...P });
                }
              }

              r = _xlsBaris(ws, r, ['', 'Total Beban Operasional', totalOps, pct(totalOps)], KA, 'subtotal', P);
              r = _xlsBarisSpasi(ws, r, 8);

              // Highlight Laba Bersih
              r = _xlsBarisTotalHighlight(ws, r, 'LABA BERSIH (NET PROFIT)', labaBersih, pct(labaBersih), { isLabaBersih: true });

              _xlsTutup(ws, r, [14, 46, 22, 16]);

              // ── Sheet 2: Tren Bulanan & YTD ──
              if (Array.isArray(FIN_PL_AGGREGATE) && FIN_PL_AGGREGATE.length > 0) {
                const wsTrend = _xlsSheetBaru(wb, 'Tren Bulanan', 8);
                const KA_T = new Set([1, 2, 3, 4, 5, 6, 7]);
                let rT = _xlsKop(wsTrend, 'TREN LABA RUGI BULANAN & YTD', periode);

                rT = _xlsKepalaTabel(wsTrend, rT, [
                  'PERIODE', 'PENDAPATAN (Rp)', 'HPP (Rp)', 'LABA KOTOR (Rp)',
                  'BEBAN OPS (Rp)', 'LABA BERSIH (Rp)', 'YTD PENDAPATAN (Rp)', 'YTD LABA BERSIH (Rp)'
                ], KA_T);
                const rMulaiT = rT;
                let cumRev = 0, cumCogs = 0, cumOpExp = 0;

                for (const row of FIN_PL_AGGREGATE) {
                  const rev   = _xlsNum(row.revenue);
                  const cogs  = _xlsNum(row.cogs);
                  const opExp = _xlsNum(row.operating_expense);
                  const gross = rev - cogs;
                  const net   = gross - opExp;
                  cumRev   += rev;
                  cumCogs  += cogs;
                  cumOpExp += opExp;
                  const ytdNet = (cumRev - cumCogs) - cumOpExp;

                  rT = _xlsBaris(wsTrend, rT, [
                    row.period || '-',
                    rev, cogs, gross, opExp, net, cumRev, ytdNet
                  ], KA_T, 'item');
                }

                const totalGross = cumRev - cumCogs;
                const totalNet   = totalGross - cumOpExp;
                rT = _xlsBaris(wsTrend, rT, [
                  'TOTAL',
                  cumRev, cumCogs, totalGross, cumOpExp, totalNet, cumRev, totalNet
                ], KA_T, 'total');

                _xlsBarData(wsTrend, `F${rMulaiT}:F${rT - 2}`);
                _xlsTutup(wsTrend, rT, [16, 18, 16, 18, 18, 18, 20, 20], { beku: true });
              }
            },

            jurnal(wb, periode) {
              const entries = Array.isArray(FIN_JURNAL_ENTRIES) ? FIN_JURNAL_ENTRIES : [];
              const _srcLabel = {
                order_payment:        'Pembayaran Order',
                order_done:           'Order Selesai',
                order_ppn:            'PPN Keluaran',
                order_pph:            'PPh 23',
                order_vendor_jasa:    'Jasa Vendor',
                order_material_audit: 'Audit Material',
                purchase:             'Pembelian',
                hutang_payment:       'Bayar Hutang',
                subscription:         'Langganan',
                transfer:             'Transfer Rekening',
                opening_balance:      'Saldo Awal',
                closing:              'Jurnal Penutup',
                manual:               'Jurnal Manual',
                payroll:              'Payroll',
                employee_loan:        'Kasbon',
                selisih_kas:          'Selisih Kas',
              };

              function _klasifikasiJurnal(je) {
                const st = je.source_type;
                // Refund order juga order_payment, tapi uangnya keluar (memo "Refund - …").
                if (st === 'order_payment' && /^refund\b/i.test(String(je.memo || ''))) return { tag: 'REFUND', bg: 'FFFEE2E2', fg: 'FF991B1B', border: 'FFFCA5A5' };
                if (st === 'order_payment') return { tag: 'PEMASUKAN', bg: 'FFDCFCE7', fg: 'FF166534', border: 'FF86EFAC' };
                if (st === 'order_done')    return { tag: 'PENDAPATAN', bg: 'FFDCFCE7', fg: 'FF166534', border: 'FF86EFAC' };
                if (st === 'purchase')      return { tag: 'PENGELUARAN (BELI)', bg: 'FFFEE2E2', fg: 'FF991B1B', border: 'FFFCA5A5' };
                if (st === 'hutang_payment')return { tag: 'PENGELUARAN (HUTANG)', bg: 'FFFEE2E2', fg: 'FF991B1B', border: 'FFFCA5A5' };
                if (st === 'subscription')  return { tag: 'PENGELUARAN (LANGGANAN)', bg: 'FFFEE2E2', fg: 'FF991B1B', border: 'FFFCA5A5' };
                if (st === 'order_vendor_jasa') return { tag: 'PENGELUARAN (JASA)', bg: 'FFFEE2E2', fg: 'FF991B1B', border: 'FFFCA5A5' };
                if (st === 'transfer')      return { tag: 'MUTASI KAS', bg: 'FFE0E7FF', fg: 'FF1E3A8A', border: 'FFA5B4FC' };
                // Kurang = beban, lebih = pengurang beban — keduanya bukan pengeluaran biasa.
                if (st === 'selisih_kas')   return { tag: 'SELISIH KAS', bg: 'FFFFFBEB', fg: 'FF92400E', border: 'FFFDE68A' };
                if (st === 'order_ppn' || st === 'order_pph') return { tag: 'PAJAK', bg: 'FFFFFBEB', fg: 'FF92400E', border: 'FFFDE68A' };

                const lines = je.lines || [];
                const hasBeban = lines.some(l => String(l.chart_of_accounts?.kode || '').startsWith('5-'));
                const hasPendapatan = lines.some(l => String(l.chart_of_accounts?.kode || '').startsWith('4-'));
                if (hasBeban) return { tag: 'PENGELUARAN', bg: 'FFFEE2E2', fg: 'FF991B1B', border: 'FFFCA5A5' };
                if (hasPendapatan) return { tag: 'PEMASUKAN', bg: 'FFDCFCE7', fg: 'FF166534', border: 'FF86EFAC' };

                return { tag: 'PENYESUAIAN', bg: 'FFF1F5F9', fg: 'FF334155', border: 'FFE2E8F0' };
              }

              let totalDebit = 0;
              let totalKredit = 0;
              let totalMasuk = 0;
              let totalKeluar = 0;

              for (const je of entries) {
                const info = _klasifikasiJurnal(je);
                const lines = je.lines || [];
                let dSum = 0;
                for (const l of lines) {
                  const d = _xlsNum(l.debit);
                  const k = _xlsNum(l.kredit);
                  totalDebit += d;
                  totalKredit += k;
                  dSum += d;
                }
                if (info.tag.includes('PEMASUKAN') || info.tag.includes('PENDAPATAN')) totalMasuk += dSum;
                if (info.tag.includes('PENGELUARAN')) totalKeluar += dSum;
              }

              const selisih = totalDebit - totalKredit;
              const isBalanced = Math.abs(selisih) < 0.5;

              // Format 5 Kolom Jurnal Voucher Bersih dengan Warna Arus
              const ws = _xlsSheetBaru(wb, 'Jurnal Umum', 5);
              const KA = new Set([3, 4]);
              let r = _xlsKop(ws, 'JURNAL UMUM (GENERAL JOURNAL)', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL PEMASUKAN TERJURNAL', nilai: totalMasuk, tegas: true },
                { label: 'TOTAL PENGELUARAN TERJURNAL', nilai: totalKeluar },
                { label: 'STATUS KESEIMBANGAN', nilai: isBalanced ? 0 : selisih, tegas: isBalanced },
                { label: 'TOTAL ENTRI JURNAL', nilai: entries.length },
              ]);

              r = _xlsKepalaTabel(ws, r, [
                'KODE AKUN', 'NAMA AKUN', 'KETERANGAN / DESKRIPSI', 'DEBIT (Rp)', 'KREDIT (Rp)'
              ], KA);

              for (const je of entries) {
                const lines = je.lines || [];
                const tgl = _xlsTgl(je.tanggal);
                const src = _srcLabel[je.source_type] || je.source_type || 'Manual';
                const memo = je.memo ? ` — ${je.memo}` : '';
                const info = _klasifikasiJurnal(je);
                const voucherTitle = `[${info.tag}]   ${je.nomor || 'JU'}   |   ${tgl}   |   ${src}${memo}`;

                // Header Banner per Voucher Jurnal dengan Tanda Warna Pemasukan / Pengeluaran
                ws.mergeCells(`A${r}:E${r}`);
                const hdrSel = ws.getCell(`A${r}`);
                hdrSel.value = voucherTitle;
                hdrSel.font = _xlsFont({ size: 9.5, bold: true, color: { argb: info.fg } });
                hdrSel.fill = _xlsIsi(info.bg);
                hdrSel.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
                hdrSel.border = {
                  top: { style: 'thin', color: { argb: info.border } },
                  bottom: { style: 'thin', color: { argb: info.border } },
                  left: { style: 'medium', color: { argb: info.fg } },
                };
                ws.getRow(r).height = 23;
                r++;

                // Ayat Jurnal
                lines.forEach((l) => {
                  const d = _xlsNum(l.debit);
                  const k = _xlsNum(l.kredit);
                  const isCredit = k > 0 && d === 0;
                  const kode = String(l.chart_of_accounts?.kode || '');

                  // Tanda warna halus pada baris akun
                  let rowColor = _XLS_WARNA.tinta;
                  if (kode.startsWith('4-')) rowColor = _XLS_WARNA.positif;
                  else if (kode.startsWith('5-')) rowColor = _XLS_WARNA.negatif;

                  r = _xlsBaris(ws, r, [
                    l.chart_of_accounts?.kode || '',
                    l.chart_of_accounts?.nama || '',
                    l.keterangan || '-',
                    d > 0 ? d : null,
                    k > 0 ? k : null,
                  ], KA, 'item', {
                    indent: isCredit ? 4 : 1,
                    warnaCol: { 1: rowColor, 3: d > 0 && kode.startsWith('4-') ? _XLS_WARNA.positif : (d > 0 && kode.startsWith('5-') ? _XLS_WARNA.negatif : _XLS_WARNA.tinta) }
                  });
                });

                // Spasi tipis antar voucher
                r = _xlsBarisSpasi(ws, r, 6);
              }

              r = _xlsBaris(ws, r, [
                'TOTAL', '', '',
                totalDebit, totalKredit
              ], KA, 'total');

              _xlsTutup(ws, r, [14, 32, 42, 18, 18], { beku: true });
            },

            // Mutasi Kas (tab Transaksi): persis baris yang tampil — filter tipe, kategori, akun, kata
            // kunci ikut. Tanpa kolom saldo berjalan: daftar ini tidak punya saldo awal, jadi saldo yang
            // dimulai dari 0 menyesatkan (pakai Buku Besar akun kas untuk saldo).
            transaksi(wb, periode) {
              const list = typeof _pbBarisTersaring === 'function' ? _pbBarisTersaring().slice()
                : (Array.isArray(PEMBUKUAN) ? PEMBUKUAN.slice() : []);
              const accountMap = new Map((ACCOUNTS || []).map(a => [a.id, a.nama]));
              const _srcBadgeLabel = {
                order_payment: 'Penjualan',
                purchase: 'Pembelian',
                hutang_payment: 'Bayar Hutang',
                subscription: 'Langganan',
                manual: 'Manual',
                payroll: 'Payroll',
                employee_loan: 'Kasbon',
                selisih_kas: 'Selisih Kas'
              };
              const kategoriLabel = typeof _PB_KATEGORI_LABEL !== 'undefined' ? _PB_KATEGORI_LABEL : {};

              const sorted = list.sort((a, b) => {
                const tA = (a.tanggal || a.created_at || '');
                const tB = (b.tanggal || b.created_at || '');
                return tA.localeCompare(tB) || String(a.created_at || '').localeCompare(String(b.created_at || ''))
                  || String(a.id || '').localeCompare(String(b.id || ''));
              });

              const totalInflow = sorted.filter(r => r.tipe === 'inflow').reduce((a, r) => a + _xlsNum(r.nominal), 0);
              const totalOutflow = sorted.filter(r => r.tipe === 'outflow').reduce((a, r) => a + _xlsNum(r.nominal), 0);
              const bersih = totalInflow - totalOutflow;
              const filter = typeof _pbUraianFilter === 'function' ? _pbUraianFilter() : '';

              const ws = _xlsSheetBaru(wb, 'Mutasi Kas', 8);
              const KA = new Set([6, 7]);
              let r = _xlsKop(ws, 'MUTASI KAS & BANK', filter ? `${periode}   |   Filter: ${filter}` : periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL MASUK', nilai: totalInflow },
                { label: 'TOTAL KELUAR', nilai: totalOutflow },
                { label: 'BERSIH (MASUK − KELUAR)', nilai: bersih, tegas: bersih >= 0 },
                { label: 'JUMLAH TRANSAKSI', nilai: sorted.length },
              ]);

              r = _xlsKepalaTabel(ws, r, [
                'NO', 'TANGGAL & WAKTU', 'KETERANGAN TRANSAKSI', 'KATEGORI', 'SUMBER', 'REKENING / KAS',
                'MASUK (Rp)', 'KELUAR (Rp)',
              ], KA);

              sorted.forEach((item, i) => {
                const isInflow = item.tipe === 'inflow';
                const nom = _xlsNum(item.nominal);
                const dateStr = _xlsTgl(item.tanggal || item.created_at);
                const timeStr = item.created_at
                  ? new Date(item.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' })
                  : '';
                r = _xlsBaris(ws, r, [
                  i + 1,
                  timeStr ? `${dateStr} ${timeStr}` : dateStr,
                  item.keterangan || '—',
                  kategoriLabel[item.kategori] || item.kategori || '-',
                  _srcBadgeLabel[item.source_type] || item.source_type || 'Manual',
                  accountMap.get(item.account_id) || 'Semua Kas/Bank',
                  isInflow ? nom : null,
                  !isInflow ? nom : null,
                ], KA, 'item', { warnaCol: { 6: _XLS_WARNA.positif, 7: _XLS_WARNA.negatif } });
              });

              r = _xlsBaris(ws, r, ['TOTAL', '', '', '', '', '', totalInflow, totalOutflow], KA, 'total');

              _xlsTutup(ws, r, [6, 22, 40, 18, 14, 18, 18, 18], { filter: true, beku: true });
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
                r = _xlsBarisSeksiBanner(ws, r, `${b.coa_kode || ''} — ${String(b.coa_nama || '').toUpperCase()}`);

                const rincian = Array.isArray(b.rincian) ? b.rincian : [];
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
                r = _xlsBarisSpasi(ws, r, 6);
              }
              r = _xlsBaris(ws, r, ['', 'TOTAL PENDAPATAN', total, total ? 1 : 0], KA, 'total', P);

              _xlsBarData(ws, `D${rMulai}:D${r - 2}`);
              _xlsTutup(ws, r, [14, 40, 20, 16], { beku: true });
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
                const laba = _xlsNum(o.labaKotor);
                const margin = _xlsNum(o.marginPct) / 100;
                const isLoss = laba < 0;
                const isLowMargin = !isLoss && margin < 0.15;

                r = _xlsBaris(ws, r, [
                  o.nomorOrder || '',
                  o.customerNama || '',
                  _xlsTgl(o.tanggalSelesai),
                  _xlsNum(o.pendapatan), _xlsNum(o.hpp), laba,
                  margin,
                ], KA, 'item', P);

                if (isLoss || isLowMargin) {
                  const rowObj = ws.getRow(r - 1);
                  const marginCell = rowObj.getCell(7);
                  const labaCell = rowObj.getCell(6);
                  if (isLoss) {
                    labaCell.font = _xlsFont({ bold: true, color: { argb: _XLS_WARNA.negatif } });
                    marginCell.font = _xlsFont({ bold: true, color: { argb: _XLS_WARNA.negatif } });
                  } else {
                    marginCell.font = _xlsFont({ bold: true, color: { argb: _XLS_WARNA.peringatan } });
                  }
                }
              }
              r = _xlsBaris(ws, r, ['TOTAL', '', '',
                _xlsNum(d.totalPendapatan), _xlsNum(d.totalHpp), _xlsNum(d.totalLabaKotor),
                _xlsNum(d.avgMarginPct) / 100], KA, 'total', P);

              _xlsBarData(ws, `F${rMulai}:F${r - 2}`);
              _xlsTutup(ws, r, [18, 30, 16, 18, 16, 18, 14], { filter: true, beku: true });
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

              if (Array.isArray(ACCOUNTS) && ACCOUNTS.length > 0) {
                r = _xlsBarisSpasi(ws, r, 12);
                r = _xlsBarisSeksiBanner(ws, r, 'POSISI SALDO REKENING KAS & BANK AKTIF');
                let totalSaldoAkun = 0;
                for (const acc of ACCOUNTS) {
                  const saldo = _xlsNum(acc.saldo);
                  totalSaldoAkun += saldo;
                  r = _xlsBaris(ws, r, [
                    acc.nama || 'Rekening',
                    null, null, null,
                    saldo
                  ], KA, 'item', { indent: 1 });
                }
                r = _xlsBaris(ws, r, [
                  'TOTAL SALDO KAS & BANK',
                  null, null, null,
                  totalSaldoAkun
                ], KA, 'subtotal');
              }

              _xlsTutup(ws, r, [26, 18, 18, 20, 22], { beku: true });
            },

            neraca(wb, periode) {
              const d = _finData || {};
              const ws = _xlsSheetBaru(wb, 'Neraca', 3);
              const KA = new Set([2]);
              const selisih = _xlsNum(d.selisih);
              let r = _xlsKop(ws, 'NERACA (LAPORAN POSISI KEUANGAN)', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL ASET', nilai: _xlsNum(d.total_aset), tegas: true },
                { label: 'TOTAL LIABILITAS + EKUITAS', nilai: _xlsNum(d.total_liabilitas_ekuitas) },
              ]);
              r = _xlsKepalaTabel(ws, r, ['KODE', 'URAIAN POS NERACA', 'JUMLAH (Rp)'], KA);
              const P = { indent: 1 };

              const allAset = d.aset || [];
              const asetLancar = allAset.filter(a => String(a.kode || '').startsWith('1-1'));
              const asetTetap  = allAset.filter(a => !String(a.kode || '').startsWith('1-1'));

              const allLiab = d.liabilitas || [];
              const liabLancar = allLiab.filter(l => String(l.kode || '').startsWith('2-1'));
              const liabPanjang = allLiab.filter(l => !String(l.kode || '').startsWith('2-1'));

              // 1. ASET
              r = _xlsBarisSeksiBanner(ws, r, 'I. ASET (AKTIVA)');
              if (asetLancar.length && asetTetap.length) {
                r = _xlsBaris(ws, r, ['', '• ASET LANCAR', null], KA, 'seksi', { indent: 1 });
                for (const x of asetLancar) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', { indent: 2 });
                }
                const totLancar = asetLancar.reduce((s, x) => s + _xlsNum(x.saldo), 0);
                r = _xlsBaris(ws, r, ['', 'Total Aset Lancar', totLancar], KA, 'subtotal', P);
                r = _xlsBarisSpasi(ws, r, 6);

                r = _xlsBaris(ws, r, ['', '• ASET TETAP / TIDAK LANCAR', null], KA, 'seksi', { indent: 1 });
                for (const x of asetTetap) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', { indent: 2 });
                }
                const totTetap = asetTetap.reduce((s, x) => s + _xlsNum(x.saldo), 0);
                r = _xlsBaris(ws, r, ['', 'Total Aset Tetap', totTetap], KA, 'subtotal', P);
              } else {
                for (const x of allAset) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', P);
                }
              }
              r = _xlsBarisSpasi(ws, r, 6);
              r = _xlsBarisTotalHighlight(ws, r, 'TOTAL ASET', _xlsNum(d.total_aset));
              r = _xlsBarisSpasi(ws, r, 12);

              // 2. LIABILITAS
              r = _xlsBarisSeksiBanner(ws, r, 'II. LIABILITAS (KEWAJIBAN)');
              if (liabLancar.length && liabPanjang.length) {
                r = _xlsBaris(ws, r, ['', '• LIABILITAS JANGKA PENDEK', null], KA, 'seksi', { indent: 1 });
                for (const x of liabLancar) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', { indent: 2 });
                }
                const totLancar = liabLancar.reduce((s, x) => s + _xlsNum(x.saldo), 0);
                r = _xlsBaris(ws, r, ['', 'Total Liabilitas Jangka Pendek', totLancar], KA, 'subtotal', P);
                r = _xlsBarisSpasi(ws, r, 6);

                r = _xlsBaris(ws, r, ['', '• LIABILITAS JANGKA PANJANG', null], KA, 'seksi', { indent: 1 });
                for (const x of liabPanjang) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', { indent: 2 });
                }
                const totPanjang = liabPanjang.reduce((s, x) => s + _xlsNum(x.saldo), 0);
                r = _xlsBaris(ws, r, ['', 'Total Liabilitas Jangka Panjang', totPanjang], KA, 'subtotal', P);
              } else {
                for (const x of allLiab) {
                  r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', P);
                }
              }
              r = _xlsBaris(ws, r, ['', 'Total Liabilitas', _xlsNum(d.total_liabilitas)], KA, 'subtotal', P);
              r = _xlsBarisSpasi(ws, r, 10);

              // 3. EKUITAS
              r = _xlsBarisSeksiBanner(ws, r, 'III. EKUITAS (MODAL)');
              for (const x of (d.ekuitas || [])) {
                r = _xlsBaris(ws, r, [x.kode || '', x.nama || '', _xlsNum(x.saldo)], KA, 'item', P);
              }
              r = _xlsBaris(ws, r, ['', 'Laba Periode Berjalan', _xlsNum(d.laba_periode)], KA, 'item', P);
              r = _xlsBaris(ws, r, ['', 'Total Ekuitas',
                _xlsNum(d.total_ekuitas) + _xlsNum(d.laba_periode)], KA, 'subtotal', P);
              r = _xlsBarisSpasi(ws, r, 6);

              r = _xlsBarisTotalHighlight(ws, r, 'TOTAL LIABILITAS + EKUITAS', _xlsNum(d.total_liabilitas_ekuitas));

              // Selisih Keseimbangan
              r = _xlsBarisSpasi(ws, r, 6);
              r = _xlsBaris(ws, r, ['',
                selisih === 0 ? '✓ Neraca seimbang' : '⚠ SELISIH BELUM TERJELASKAN',
                selisih], KA, 'item', P);
              if (selisih !== 0) {
                ws.getRow(r - 1).getCell(2).font =
                  _xlsFont({ bold: true, color: { argb: _XLS_WARNA.negatif } });
              }


              _xlsTutup(ws, r, [14, 46, 22]);
            },

            'trial-balance'(wb, periode) {
              const rows = FIN_TRIAL_BALANCE || [];
              const TIPE = {
                asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas',
                revenue: 'Pendapatan', expense: 'Beban',
              };
              const totD = rows.reduce((s, x) => s + _xlsNum(x.debit), 0);
              const totK = rows.reduce((s, x) => s + _xlsNum(x.kredit), 0);

              // Saldo awal/akhir sebagai angka positif + kolom D/K, sama dengan layar (glSisiSaldo).
              const saldo = (x, kunci) => (typeof x[kunci] === 'number' ? Math.abs(x[kunci]) : null);
              const sisi = (x, kunci) => (typeof x[kunci] === 'number'
                ? _xlsSisi(x[kunci], { tipe: x.coa_tipe, normal_balance: x.normal_balance }) : '');

              const ws = _xlsSheetBaru(wb, 'Saldo Akun', 9);
              const KA = new Set([3, 5, 6, 7]);
              let r = _xlsKop(ws, 'DAFTAR SALDO AKUN (NERACA SALDO)', periode);
              r = _xlsKpi(ws, r, [
                { label: 'TOTAL DEBIT', nilai: totD },
                { label: 'TOTAL KREDIT', nilai: totK },
                { label: 'JUMLAH AKUN', nilai: rows.length },
                { label: 'STATUS KESEIMBANGAN', nilai: totD - totK, tegas: totD === totK },
              ]);
              r = _xlsKepalaTabel(ws, r, [
                'KODE', 'NAMA AKUN', 'TIPE', 'SALDO AWAL (Rp)', 'D/K', 'DEBIT (Rp)', 'KREDIT (Rp)', 'SALDO AKHIR (Rp)', 'D/K',
              ], KA);

              for (const x of rows) {
                r = _xlsBaris(ws, r, [
                  x.coa_kode || '', x.coa_nama || '', TIPE[x.coa_tipe] || x.coa_tipe || '',
                  saldo(x, 'saldo_awal'), sisi(x, 'saldo_awal'),
                  _xlsNum(x.debit), _xlsNum(x.kredit),
                  saldo(x, 'saldo_akhir'), sisi(x, 'saldo_akhir'),
                ], KA, 'item');
              }
              r = _xlsBaris(ws, r, ['', 'TOTAL MUTASI', '', null, '', totD, totK, null, ''], KA, 'total');

              _xlsTutup(ws, r, [12, 36, 12, 18, 6, 18, 18, 18, 6], { filter: true, beku: true });
            },
          };

          // ── Buku besar (satu akun / semua akun) ──────────────────────────────
          // Saldo ditulis sebagai angka positif + kolom D/K (sisi), sama dengan layar: saldo dari Worker
          // bertanda menurut saldo normal akun, glSisiSaldo() menerjemahkannya ke Debit/Kredit.

          const _XLS_GL_KOLOM = ['TANGGAL', 'NO. JURNAL', 'KETERANGAN', 'DEBIT (Rp)', 'KREDIT (Rp)', 'SALDO (Rp)', 'D/K'];
          const _XLS_GL_KA = new Set([3, 4, 5]);

          function _xlsSisi(saldo, coa) {
            return typeof glSisiSaldo === 'function' ? glSisiSaldo(saldo, coa) : (saldo >= 0 ? '' : '-');
          }

          /** Satu blok akun: saldo awal, mutasi, total mutasi, saldo akhir. */
          function _xlsBlokBukuBesar(ws, r, akun, opsi = {}) {
            const coa = akun.coa || {};
            const awal = _xlsNum(akun.saldo_awal);
            const akhir = _xlsNum(akun.saldo_akhir);
            if (opsi.banner) r = _xlsBarisSeksiBanner(ws, r, `${akun.coa?.kode || ''}  ${akun.coa?.nama || ''}`);
            r = _xlsBaris(ws, r, [_xlsTgl(akun.period?.from), '', 'Saldo awal', null, null, Math.abs(awal), _xlsSisi(awal, coa)], _XLS_GL_KA, 'subtotal');
            for (const t of (akun.transaksi || [])) {
              const saldo = _xlsNum(t.saldo_running);
              r = _xlsBaris(ws, r, [
                _xlsTgl(t.tanggal), t.nomor_je || '', t.keterangan || '-',
                _xlsNum(t.debit) || null, _xlsNum(t.kredit) || null,
                Math.abs(saldo), _xlsSisi(saldo, coa),
              ], _XLS_GL_KA, 'item');
            }
            r = _xlsBaris(ws, r, ['', '', 'Total mutasi', _xlsNum(akun.total_debit), _xlsNum(akun.total_kredit), null, ''], _XLS_GL_KA, 'subtotal');
            r = _xlsBaris(ws, r, ['', '', 'Saldo akhir', null, null, Math.abs(akhir), _xlsSisi(akhir, coa)], _XLS_GL_KA, 'total');
            return r;
          }

          _XLS_BUILDER['general-ledger'] = function (wb, periode, konteks = {}) {
            const LEBAR = [16, 18, 46, 17, 17, 18, 6];
            if (konteks.semua) {
              const akunList = Array.isArray(konteks.semua.accounts) ? konteks.semua.accounts : [];
              if (!akunList.length) return;

              // Ringkasan: satu baris per akun (saldo awal, mutasi, saldo akhir).
              const ringkas = _xlsSheetBaru(wb, 'Ringkasan', 8);
              const KR = new Set([2, 4, 5, 6]);
              // Total dari baris akunnya sendiri (aturan 2 di kepala file).
              const totD = akunList.reduce((s, a) => s + _xlsNum(a.total_debit), 0);
              const totK = akunList.reduce((s, a) => s + _xlsNum(a.total_kredit), 0);
              let r = _xlsKop(ringkas, 'BUKU BESAR — RINGKASAN PER AKUN', periode);
              r = _xlsKpi(ringkas, r, [
                { label: 'JUMLAH AKUN', nilai: akunList.length },
                { label: 'TOTAL DEBIT', nilai: totD },
                { label: 'TOTAL KREDIT', nilai: totK },
                { label: 'SELISIH', nilai: totD - totK, tegas: Math.abs(totD - totK) < 0.5 },
              ]);
              r = _xlsKepalaTabel(ringkas, r, ['KODE', 'NAMA AKUN', 'SALDO AWAL', 'D/K', 'DEBIT', 'KREDIT', 'SALDO AKHIR', 'D/K'], KR);
              for (const a of akunList) {
                r = _xlsBaris(ringkas, r, [
                  a.coa?.kode || '', a.coa?.nama || '',
                  Math.abs(_xlsNum(a.saldo_awal)), _xlsSisi(_xlsNum(a.saldo_awal), a.coa),
                  _xlsNum(a.total_debit), _xlsNum(a.total_kredit),
                  Math.abs(_xlsNum(a.saldo_akhir)), _xlsSisi(_xlsNum(a.saldo_akhir), a.coa),
                ], KR, 'item');
              }
              r = _xlsBaris(ringkas, r, ['', 'TOTAL MUTASI', null, '', totD, totK, null, ''], KR, 'total');
              _xlsTutup(ringkas, r, [12, 38, 17, 6, 17, 17, 17, 6], { filter: true, beku: true });

              // Rincian: semua akun dalam satu sheet, berkelompok per akun.
              const ws = _xlsSheetBaru(wb, 'Buku Besar', 7);
              r = _xlsKop(ws, 'BUKU BESAR — SEMUA AKUN', periode);
              r = _xlsKepalaTabel(ws, r, _XLS_GL_KOLOM, _XLS_GL_KA);
              for (const a of akunList) {
                r = _xlsBlokBukuBesar(ws, r, a, { banner: true });
                r = _xlsBarisSpasi(ws, r, 10);
              }
              _xlsTutup(ws, r, LEBAR, { beku: true });
              return;
            }

            const d = FIN_GENERAL_LEDGER_DATA;
            if (!d?.coa) return;
            const ws = _xlsSheetBaru(wb, `Buku Besar ${String(d.coa.kode || '').slice(0, 18)}`, 7);
            let r = _xlsKop(ws, `BUKU BESAR — ${d.coa.kode || ''} ${d.coa.nama || ''}`, periode);
            r = _xlsKpi(ws, r, [
              { label: `SALDO AWAL (${_xlsSisi(_xlsNum(d.saldo_awal), d.coa) || '-'})`, nilai: Math.abs(_xlsNum(d.saldo_awal)) },
              { label: 'TOTAL DEBIT', nilai: _xlsNum(d.total_debit) },
              { label: 'TOTAL KREDIT', nilai: _xlsNum(d.total_kredit) },
              { label: `SALDO AKHIR (${_xlsSisi(_xlsNum(d.saldo_akhir), d.coa) || '-'})`, nilai: Math.abs(_xlsNum(d.saldo_akhir)), tegas: _xlsNum(d.saldo_akhir) >= 0 },
            ]);
            r = _xlsKepalaTabel(ws, r, _XLS_GL_KOLOM, _XLS_GL_KA);
            r = _xlsBlokBukuBesar(ws, r, d);
            _xlsTutup(ws, r, LEBAR, { filter: true, beku: true });
          };

          // ── Komparasi laba rugi per akun ─────────────────────────────────────
          _XLS_BUILDER['pl-comparative'] = function (wb, periode) {
            const d = FIN_PL_COMPARATIVE;
            if (!d) return;
            const label1 = d.label1 || d.period1;
            const label2 = d.label2 || d.period2;
            const rows = Array.isArray(d.rows) ? d.rows : [];
            const pct = (p1, p2) => (Math.abs(p1) > 0.001 ? (p2 - p1) / Math.abs(p1) : null);

            const ws = _xlsSheetBaru(wb, 'Komparasi Laba Rugi', 6);
            const KA = new Set([2, 3, 4, 5]);
            let r = _xlsKop(ws, 'PERBANDINGAN LABA RUGI', periode);
            const lb1 = _xlsNum(d.laba_bersih?.period1), lb2 = _xlsNum(d.laba_bersih?.period2);
            r = _xlsKpi(ws, r, [
              { label: `LABA BERSIH ${String(label1).toUpperCase()}`, nilai: lb1 },
              { label: `LABA BERSIH ${String(label2).toUpperCase()}`, nilai: lb2, tegas: lb2 >= 0 },
              { label: 'SELISIH', nilai: lb2 - lb1, tegas: lb2 >= lb1 },
              { label: `MARGIN ${String(label2).toUpperCase()}`, nilai: _xlsNum(d.margin_pct?.period2) / 100, pct: true },
            ]);
            for (const [kunci, label] of [['period1', label1], ['period2', label2]]) {
              if (d.ada_data && d.ada_data[kunci] === false) {
                _xlsGabung(ws, r, `Belum ada jurnal di ${label} — data keuangan di aplikasi dimulai Agustus 2026.`,
                  { size: 9, italic: true, color: { argb: _XLS_WARNA.peringatan } }, 'left');
                r += 1;
              }
            }
            r = _xlsKepalaTabel(ws, r, ['KODE', 'AKUN', String(label1).toUpperCase(), String(label2).toUpperCase(), 'SELISIH (Rp)', 'SELISIH (%)'], KA);

            const bagian = (kelompok, judul, totalLabel) => {
              const isi = rows.filter(x => x.kelompok === kelompok);
              r = _xlsBarisSeksiBanner(ws, r, judul);
              for (const x of isi) {
                const p1 = _xlsNum(x.period1), p2 = _xlsNum(x.period2);
                r = _xlsBaris(ws, r, [x.kode, x.nama, p1, p2, p2 - p1, pct(p1, p2)], KA, 'item', { pctKolom: 5 });
              }
              // Subtotal dari baris rinciannya sendiri (aturan 2 di kepala file).
              const t1 = isi.reduce((s, x) => s + _xlsNum(x.period1), 0);
              const t2 = isi.reduce((s, x) => s + _xlsNum(x.period2), 0);
              r = _xlsBaris(ws, r, ['', totalLabel, t1, t2, t2 - t1, pct(t1, t2)], KA, 'subtotal', { pctKolom: 5 });
              return [t1, t2];
            };
            const [pd1, pd2] = bagian('pendapatan', 'PENDAPATAN', 'Total pendapatan');
            const [hp1, hp2] = bagian('hpp', 'HARGA POKOK PENJUALAN (HPP)', 'Total HPP');
            r = _xlsBaris(ws, r, ['', 'LABA KOTOR', pd1 - hp1, pd2 - hp2, (pd2 - hp2) - (pd1 - hp1), pct(pd1 - hp1, pd2 - hp2)], KA, 'total', { pctKolom: 5 });
            const [bb1, bb2] = bagian('beban', 'BEBAN OPERASIONAL', 'Total beban operasional');
            const l1 = pd1 - hp1 - bb1, l2 = pd2 - hp2 - bb2;
            r = _xlsBaris(ws, r, ['', 'LABA BERSIH', l1, l2, l2 - l1, pct(l1, l2)], KA, 'total', { pctKolom: 5 });
            const m1 = pd1 > 0 ? l1 / pd1 : 0, m2 = pd2 > 0 ? l2 / pd2 : 0;
            r = _xlsBaris(ws, r, ['', 'Margin bersih', m1, m2, null, null], KA, 'item', { pctKolom: 2 });
            ws.getRow(r - 1).getCell(4).numFmt = _XLS_FMT_PCT;

            _xlsTutup(ws, r, [12, 40, 18, 18, 18, 12], { beku: true });
          };

          function _xlsBisaExport(tab) { return typeof _XLS_BUILDER[tab] === 'function'; }

          /** Tombol "Excel semua akun" di tab Buku Besar. */
          function exportBukuBesarSemua() {
            _finTab = 'general-ledger';
            return exportLaporanExcel({ semuaAkun: true });
          }

          function _xlsNamaFile(tab, { semuaAkun, from, to }) {
            const rentang = from && to ? `${from}_${to}` : _xlsHariIniWib();
            if (tab === 'general-ledger') {
              const kode = semuaAkun ? 'semua-akun' : String(FIN_GENERAL_LEDGER_DATA?.coa?.kode || 'akun');
              return `buku-besar-${kode}-${rentang}.xlsx`;
            }
            if (tab === 'pl-comparative' && FIN_PL_COMPARATIVE) {
              return `laba-rugi-${FIN_PL_COMPARATIVE.period1}-vs-${FIN_PL_COMPARATIVE.period2}.xlsx`;
            }
            if (tab === 'transaksi') return `mutasi-kas-${rentang}.xlsx`;
            if (tab === 'trial-balance') return `saldo-akun-${rentang}.xlsx`;
            return `laporan-${tab}-${_xlsHariIniWib()}.xlsx`;
          }

          async function exportLaporanExcel(opsi = {}) {
            const tab = _finTab;
            const builder = _XLS_BUILDER[_finTab];
            if (!builder) { toast('Tab ini belum punya export Excel'); return; }
            const semuaAkun = tab === 'general-ledger' && opsi?.semuaAkun === true;
            const fromAktif = document.getElementById('fin-from')?.value || '';
            const toAktif = document.getElementById('fin-to')?.value || '';
            const konteks = {};

            if (tab === 'general-ledger' && !semuaAkun && !FIN_GENERAL_LEDGER_DATA?.coa) {
              toast('Pilih akun dulu, atau pakai "Excel semua akun"', 'warn');
              return;
            }
            if (tab === 'pl-comparative' && !FIN_PL_COMPARATIVE) {
              toast('Pilih kedua bulan pembanding dulu', 'warn');
              return;
            }

            await AppModuleLoader.ensureLib(APP_CDN_LIBS.EXCELJS);

            if (semuaAkun) {
              try {
                konteks.semua = await api('GET', `/finance/general-ledger?all=1&from=${fromAktif}&to=${toAktif}`);
              } catch (error) {
                toast('Export buku besar gagal: ' + (error?.message || 'Data tidak tersedia'), 'err');
                return;
              }
              if (_finTab !== tab) return;
              if (!konteks.semua?.accounts?.length) { toast('Tidak ada akun dengan saldo atau mutasi di periode ini'); return; }
            }

            if (tab === 'sales-expenses') {
              const from = document.getElementById('fin-from')?.value;
              const to = document.getElementById('fin-to')?.value;
              let report;
              try {
                report = await api('GET', `/finance/sales-expenses?from=${from}&to=${to}`);
              } catch (error) {
                toast('Export laporan gagal: ' + (error?.message || 'Data tidak tersedia'), 'err');
                return;
              }
              if (_finTab !== tab) return;
              _finData = report;
              rKeuangan();
              rKeuSummary(from, to);
            }

            // Pre-fetch dependensi data & sinkronkan periode
            if (_finTab === 'pl') {
              const from = document.getElementById('fin-from')?.value;
              const to   = document.getElementById('fin-to')?.value;
              if (typeof loadFinPLAggregate === 'function') {
                await loadFinPLAggregate(from, to).catch(() => {});
              }
            }
            if (typeof _coaList !== 'undefined' && (!_coaList || !_coaList.length)) {
              try { _coaList = await api('GET', '/finance/coa'); } catch {}
            }
            if (typeof ACCOUNTS !== 'undefined' && (!ACCOUNTS || !ACCOUNTS.length)) {
              if (typeof loadAkun === 'function') {
                try { await loadAkun(); } catch {}
              }
            }
            if (_finTab === 'transaksi' && (!PEMBUKUAN || !PEMBUKUAN.length)) {
              const from = document.getElementById('fin-from')?.value;
              const to   = document.getElementById('fin-to')?.value;
              if (typeof loadPembukuan === 'function') {
                try { await loadPembukuan(from, to); } catch {}
              }
            }
            if (_finTab === 'jurnal' && (!FIN_JURNAL_ENTRIES || !FIN_JURNAL_ENTRIES.length)) {
              const from = document.getElementById('jurnal-from')?.value;
              const to   = document.getElementById('jurnal-to')?.value;
              if (typeof loadJurnal === 'function') {
                try { await loadJurnal(); } catch {}
              }
            }

            const wb = new ExcelJS.Workbook();
            if (tab === 'sales-expenses' && (_finTab !== tab || _finData?.basis !== tab)) return;
            wb.creator = _XLS_PERUSAHAAN.nama;
            wb.created = new Date();
            builder(wb, _xlsPeriodeAktif(), konteks);

            if (!wb.worksheets.length) { toast('Tidak ada data untuk diexport'); return; }

            const buf  = await wb.xlsx.writeBuffer();
            const blob = new Blob([buf], {
              type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = _xlsNamaFile(tab, { semuaAkun, from: fromAktif, to: toAktif });
            document.body.appendChild(a);
            a.click();
            a.remove();
            // Ditunda: sebagian browser membatalkan unduhan kalau URL objek dicabut
            // tepat setelah click().
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            toast('Export Excel berhasil');
          }
