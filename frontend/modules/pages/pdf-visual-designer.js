          // ─── VISUAL DESIGNER ─────────────────────────────────────────────────────────
          let _dsJson = null, _dsSelIds = [], _dsSelBandId = null;
          let _dsHistory = [], _dsHistIdx = -1, _dsScale = 2.5;
          let _dsDrag = null, _dsEditingId = null, _dsEditingType = null;
          let _dsPanning = false, _dsPanDrag = null;
          let _dsSnapOn = true, _dsSnap = 0.5;
          let _dsSnapTimer = null;

          function _dsDefaultDataSource(type) {
            const map = {
              laporan_produk: 'margin_rows',
              laporan_keuangan_laba_rugi: 'rekap_kategori',
              laporan_keuangan_rekap: 'rekap_kategori',
              laporan_keuangan_pos_akun: 'pos_akun_rows',
              laporan_keuangan_per_order: 'orders',
              laporan_keuangan_arus_kas: 'months',
              laporan_keuangan_neraca: 'aset_rows',
            };
            return map[type] || 'items';
          }

          function _dsFieldDefs(fields) {
            return fields.map(f => Array.isArray(f) ? { key: f[0], label: f[1] || f[0] } : { key: f, label: f });
          }

          function _dsDataSourceDefs(type) {
            const moneyRows = _dsFieldDefs([['kategori','Kategori'],['nominal','Nominal'],['pct','Persentase'],['nominal_raw','Nominal raw']]);
            const accountRows = _dsFieldDefs([['akun','Akun'],['nominal','Nominal'],['pct','Persentase'],['nominal_raw','Nominal raw']]);
            const posRows = _dsFieldDefs([['tipe','Tipe'],['tipe_label','Label tipe'],['kode','Kode'],['nama','Nama akun'],['debit','Debit'],['kredit','Kredit'],['saldo','Saldo'],['debit_raw','Debit raw'],['kredit_raw','Kredit raw'],['saldo_raw','Saldo raw']]);
            const orderRows = _dsFieldDefs([['order_id','ID order'],['nomor','No. order'],['customer','Customer'],['selesai','Tanggal selesai'],['tanggal','Tanggal'],['pendapatan','Pendapatan'],['hpp','HPP'],['laba','Laba'],['laba_kotor','Laba kotor'],['margin','Margin'],['margin_pct','Margin %']]);
            const monthRows = _dsFieldDefs([['label','Bulan'],['periode','Periode'],['inflow','Inflow'],['outflow','Outflow'],['masuk','Masuk'],['keluar','Keluar'],['net','Net'],['saldo','Saldo'],['running_balance','Saldo berjalan']]);
            const balanceRows = _dsFieldDefs([['kode','Kode'],['nama','Nama akun'],['saldo','Saldo'],['saldo_raw','Saldo raw']]);
            const financeSources = [
              { key: 'rekap_kategori', label: 'Pengeluaran per kategori', fields: moneyRows },
              { key: 'rekap_akun', label: 'Penerimaan per akun', fields: accountRows },
              { key: 'pos_akun_rows', label: 'Pos akun', fields: posRows },
              { key: 'rows', label: 'Rows / Pos akun alias', fields: posRows },
              { key: 'orders', label: 'Order P&L', fields: orderRows },
              { key: 'pl_orders', label: 'Order P&L alias', fields: orderRows },
              { key: 'months', label: 'Bulan arus kas', fields: monthRows },
              { key: 'cashflow_months', label: 'Bulan arus kas alias', fields: monthRows },
              { key: 'aset_rows', label: 'Aset neraca', fields: balanceRows },
              { key: 'aset', label: 'Aset alias', fields: balanceRows },
              { key: 'liabilitas_rows', label: 'Liabilitas neraca', fields: balanceRows },
              { key: 'liabilitas', label: 'Liabilitas alias', fields: balanceRows },
              { key: 'ekuitas_rows', label: 'Ekuitas neraca', fields: balanceRows },
              { key: 'ekuitas', label: 'Ekuitas alias', fields: balanceRows },
              { key: 'pos_akun_groups', label: 'Group pos akun', fields: _dsFieldDefs([['tipe','Tipe'],['tipe_key','Tipe key'],['total_debit','Total debit'],['total_kredit','Total kredit'],['total_saldo','Total saldo']]) },
            ];
            const map = {
              brief: [
                { key: 'rows', label: 'Rows estimasi', fields: _dsFieldDefs([['label','Label'],['value','Value']]) },
              ],
              invoice: [
                { key: 'items', label: 'Item invoice', fields: _dsFieldDefs([['nama','Nama item'],['qty','Qty'],['satuan','Satuan'],['harga','Harga'],['subtotal','Subtotal']]) },
              ],
              sph: [
                { key: 'items', label: 'Item SPH', fields: _dsFieldDefs([['no','No'],['nama_item','Nama item'],['deskripsi','Deskripsi'],['spec_bullets','Spesifikasi (bullet)'],['qty','Qty'],['satuan','Satuan'],['harga','Harga'],['subtotal','Subtotal']]) },
                { key: 'summary_rows', label: 'Ringkasan total', fields: _dsFieldDefs([['label','Label'],['value','Nominal']]) },
              ],
              spk: [
                { key: 'items', label: 'Item SPK', fields: _dsFieldDefs([['no','No'],['deskripsi','Deskripsi'],['dimensi','Dimensi'],['qty','Qty'],['satuan','Satuan'],['panjang','Panjang'],['lebar','Lebar'],['spesifikasi','Spesifikasi']]) },
                { key: 'kebutuhan_material', label: 'Kebutuhan material', fields: _dsFieldDefs([['no','No'],['nama','Nama material'],['qty','Qty'],['satuan','Satuan']]) },
              ],
              laporan_produk: [
                { key: 'margin_rows', label: 'Harga per margin', fields: _dsFieldDefs([['label','Label'],['persen','Persentase'],['harga','Harga']]) },
                { key: 'bahan_rows', label: 'Breakdown bahan', fields: _dsFieldDefs([['nama','Nama bahan'],['qty_beli','Qty beli'],['qty_pakai','Qty pakai'],['cost_prop','Cost proporsional'],['cost_beli','Cost beli']]) },
              ],
              laporan_keuangan: financeSources,
              laporan_keuangan_laba_rugi: financeSources.filter(s => ['rekap_kategori'].includes(s.key)),
              laporan_keuangan_rekap: financeSources.filter(s => ['rekap_kategori','rekap_akun'].includes(s.key)),
              laporan_keuangan_pos_akun: financeSources.filter(s => ['pos_akun_rows','rows','pos_akun_groups'].includes(s.key)),
              laporan_keuangan_per_order: financeSources.filter(s => ['orders','pl_orders'].includes(s.key)),
              laporan_keuangan_arus_kas: financeSources.filter(s => ['months','cashflow_months'].includes(s.key)),
              laporan_keuangan_neraca: financeSources.filter(s => ['aset_rows','aset','liabilitas_rows','liabilitas','ekuitas_rows','ekuitas'].includes(s.key)),
            };
            return map[type] || [{ key: _dsDefaultDataSource(type), label: _dsDefaultDataSource(type), fields: _dsFieldDefs([['nama','Nama'],['qty','Qty'],['subtotal','Subtotal']]) }];
          }

          function _dsDataSourceDef(type, key) {
            return _dsDataSourceDefs(type).find(s => s.key === key) || null;
          }

          function _dsRootVarDefs(type) {
            return (_TPL_VARS[type] || []).map(([key, label]) => ({ key, label: label || key }));
          }

          function _dsExprOptions(type, selected = '', band = null) {
            const seen = new Set();
            const root = _dsRootVarDefs(type);
            const groups = [];
            const addGroup = (label, fields) => {
              const opts = fields.filter(f => f?.key && !seen.has(f.key));
              opts.forEach(f => seen.add(f.key));
              if (opts.length) groups.push({ label, fields: opts });
            };
            addGroup('Dokumen', root);
            if (band?.dataSource) {
              const ds = _dsDataSourceDef(type, band.dataSource);
              addGroup('Row: ' + (ds?.label || band.dataSource), ds?.fields || []);
            }
            if (selected && !seen.has(selected)) groups.push({ label: 'Custom', fields: [{ key: selected, label: selected }] });
            return groups;
          }

          function _dsExprOptionsHtml(selected = '', band = null) {
            return _dsExprOptions(_dsEditingType, selected, band).map(group => {
              const opts = group.fields.map(f => `<option value="${esc(f.key)}"${selected === f.key ? ' selected' : ''}>${esc(f.key)}${f.label && f.label !== f.key ? ' - ' + esc(f.label) : ''}</option>`).join('');
              return `<optgroup label="${esc(group.label)}">${opts}</optgroup>`;
            }).join('');
          }

          function _dsDataSourceOptionsHtml(selected = '') {
            const defs = _dsDataSourceDefs(_dsEditingType);
            const opts = defs.map(ds => `<option value="${esc(ds.key)}"${selected === ds.key ? ' selected' : ''}>${esc(ds.key)} - ${esc(ds.label)}</option>`).join('');
            return selected && !defs.some(ds => ds.key === selected)
              ? `<option value="${esc(selected)}" selected>${esc(selected)} - custom</option>` + opts
              : opts;
          }

          function _dsDefaultExpressionForBand(band) {
            if (band?.dataSource) {
              const ds = _dsDataSourceDef(_dsEditingType, band.dataSource);
              if (ds?.fields?.[0]?.key) return ds.fields[0].key;
            }
            return _TPL_VARS[_dsEditingType]?.[0]?.[0] || '';
          }

          function _dsStarterEl(kind, props) {
            return { id: _dsNewId(), type: kind, ...props };
          }

          function _dsStarterLabel(value, x, y, w, h, opts = {}) {
            return _dsStarterEl('label', {
              x, y, w, h, value,
              fontSize: opts.fontSize || 8,
              color: opts.color || '#111111',
              align: opts.align || 'left',
              vAlign: opts.vAlign || 'top',
              bold: !!opts.bold,
              bgColor: opts.bgColor || '',
            });
          }

          function _dsStarterVar(expression, x, y, w, h, opts = {}) {
            return _dsStarterEl('variable', {
              x, y, w, h, expression,
              fontSize: opts.fontSize || 8,
              color: opts.color || '#333333',
              align: opts.align || 'left',
              vAlign: opts.vAlign || 'top',
              bold: !!opts.bold,
              bgColor: opts.bgColor || '',
            });
          }

          function _dsStarterRect(x, y, w, h, fillColor, borderColor = '', borderWidth = 0) {
            return _dsStarterEl('rectangle', { x, y, w, h, fillColor, borderColor, borderWidth });
          }

          function _dsStarterLine(x, y, w, color = '#d4d4d8', thickness = 0.2) {
            return _dsStarterEl('line', { x, y, w, h: 1, color, thickness, horizontal: true });
          }

          function _dsStarterSpec(type) {
            const specs = {
              brief: {
                title: 'Brief Estimasi',
                subtitleExpr: 'produk',
                dateExpr: 'tanggal',
                dataSource: 'rows',
                columns: [
                  { label: 'Label', expr: 'label', w: 76 },
                  { label: 'Value', expr: 'value', w: 104 },
                ],
                footer: [{ label: 'Total', expr: 'total' }, { label: 'Tanggal', expr: 'tanggal' }],
              },
              invoice: {
                title: 'Invoice / Nota',
                subtitleExpr: 'customer_nama',
                dateExpr: 'tanggal_order',
                dataSource: 'items',
                columns: [
                  { label: 'Item', expr: 'nama', w: 78 },
                  { label: 'Qty', expr: 'qty', w: 22, align: 'center' },
                  { label: 'Harga', expr: 'harga', w: 40, align: 'right' },
                  { label: 'Subtotal', expr: 'subtotal', w: 40, align: 'right' },
                ],
                footer: [{ label: 'Subtotal', expr: 'subtotal' }, { label: 'DP', expr: 'dp' }, { label: 'Sisa', expr: 'sisa' }],
              },
              sph: {
                title: 'SPH',
                subtitleExpr: 'customer_nama',
                dateExpr: 'tanggal_sph',
                dataSource: 'items',
                columns: [
                  { label: 'No', expr: 'no', w: 14, align: 'center' },
                  { label: 'Deskripsi', expr: 'deskripsi', w: 76 },
                  { label: 'Qty', expr: 'qty', w: 22, align: 'center' },
                  { label: 'Harga', expr: 'harga', w: 34, align: 'right' },
                  { label: 'Subtotal', expr: 'subtotal', w: 34, align: 'right' },
                ],
                footer: [{ label: 'Subtotal', expr: 'subtotal' }, { label: 'Diskon', expr: 'diskon_nom' }, { label: 'Total', expr: 'total' }],
              },
              spk: {
                title: 'SPK',
                subtitleExpr: 'customer_nama',
                dateExpr: 'tanggal_spk',
                dataSource: 'items',
                columns: [
                  { label: 'No', expr: 'no', w: 14, align: 'center' },
                  { label: 'Deskripsi', expr: 'deskripsi', w: 82 },
                  { label: 'Dimensi', expr: 'dimensi', w: 38, align: 'center' },
                  { label: 'Qty', expr: 'qty', w: 22, align: 'center' },
                  { label: 'Satuan', expr: 'satuan', w: 24 },
                ],
                footer: [{ label: 'Status', expr: 'status' }, { label: 'DP', expr: 'dp' }, { label: 'Sisa', expr: 'sisa' }],
              },
              laporan_produk: {
                titleExpr: 'produk_nama',
                subtitleExpr: 'dimensi',
                dateExpr: 'tanggal_cetak',
                dataSource: 'margin_rows',
                columns: [
                  { label: 'Margin', expr: 'label', w: 62 },
                  { label: 'Persen', expr: 'persen', w: 38, align: 'center' },
                  { label: 'Harga Jual', expr: 'harga', w: 80, align: 'right' },
                ],
                footer: [{ label: 'HPP / pcs', expr: 'hpp' }, { label: 'Harga jual', expr: 'harga_jual' }, { label: 'Jumlah pcs', expr: 'jumlah_pcs' }],
              },
              laporan_keuangan: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'rekap_kategori',
                columns: [
                  { label: 'Kategori', expr: 'kategori', w: 92 },
                  { label: 'Nominal', expr: 'nominal', w: 56, align: 'right' },
                  { label: '%', expr: 'pct', w: 32, align: 'right' },
                ],
                footer: [{ label: 'Masuk', expr: 'total_masuk' }, { label: 'Keluar', expr: 'total_keluar' }, { label: 'Net', expr: 'net' }],
              },
              laporan_keuangan_laba_rugi: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'rekap_kategori',
                columns: [
                  { label: 'Beban', expr: 'kategori', w: 92 },
                  { label: 'Nominal', expr: 'nominal', w: 56, align: 'right' },
                  { label: '%', expr: 'pct', w: 32, align: 'right' },
                ],
                footer: [{ label: 'Pendapatan', expr: 'pendapatan' }, { label: 'Total Beban', expr: 'total_beban' }, { label: 'Laba Bersih', expr: 'laba_bersih' }],
              },
              laporan_keuangan_rekap: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'rekap_kategori',
                columns: [
                  { label: 'Kategori', expr: 'kategori', w: 92 },
                  { label: 'Nominal', expr: 'nominal', w: 56, align: 'right' },
                  { label: '%', expr: 'pct', w: 32, align: 'right' },
                ],
                footer: [{ label: 'Total Masuk', expr: 'total_masuk' }, { label: 'Total Keluar', expr: 'total_keluar' }, { label: 'Net', expr: 'net' }],
              },
              laporan_keuangan_pos_akun: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'pos_akun_rows',
                columns: [
                  { label: 'Kode', expr: 'kode', w: 22 },
                  { label: 'Akun', expr: 'nama', w: 62 },
                  { label: 'Debit', expr: 'debit', w: 32, align: 'right' },
                  { label: 'Kredit', expr: 'kredit', w: 32, align: 'right' },
                  { label: 'Saldo', expr: 'saldo', w: 32, align: 'right' },
                ],
                footer: [{ label: 'Tipe laporan', expr: 'judul' }, { label: 'Periode', expr: 'periode' }],
              },
              laporan_keuangan_per_order: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'orders',
                columns: [
                  { label: 'Order', expr: 'nomor', w: 28 },
                  { label: 'Customer', expr: 'customer', w: 44 },
                  { label: 'Pendapatan', expr: 'pendapatan', w: 34, align: 'right' },
                  { label: 'HPP', expr: 'hpp', w: 28, align: 'right' },
                  { label: 'Laba', expr: 'laba', w: 28, align: 'right' },
                  { label: 'Margin', expr: 'margin_pct', w: 18, align: 'right' },
                ],
                footer: [{ label: 'Omzet', expr: 'total_omzet' }, { label: 'HPP', expr: 'total_hpp' }, { label: 'Laba', expr: 'total_laba' }, { label: 'Margin', expr: 'avg_margin' }],
              },
              laporan_keuangan_arus_kas: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'months',
                columns: [
                  { label: 'Bulan', expr: 'label', w: 46 },
                  { label: 'Inflow', expr: 'inflow', w: 34, align: 'right' },
                  { label: 'Outflow', expr: 'outflow', w: 34, align: 'right' },
                  { label: 'Net', expr: 'net', w: 32, align: 'right' },
                  { label: 'Saldo', expr: 'saldo', w: 34, align: 'right' },
                ],
                footer: [{ label: 'Total Inflow', expr: 'total_inflow' }, { label: 'Total Outflow', expr: 'total_outflow' }, { label: 'Net', expr: 'net_total' }],
              },
              laporan_keuangan_neraca: {
                titleExpr: 'judul',
                subtitleExpr: 'periode',
                dateExpr: 'tanggal_cetak',
                dataSource: 'aset_rows',
                columns: [
                  { label: 'Kode', expr: 'kode', w: 28 },
                  { label: 'Aset', expr: 'nama', w: 102 },
                  { label: 'Saldo', expr: 'saldo', w: 50, align: 'right' },
                ],
                footer: [{ label: 'Total Aset', expr: 'total_aset' }, { label: 'Liabilitas', expr: 'total_liabilitas' }, { label: 'Ekuitas', expr: 'total_ekuitas' }],
              },
            };
            return specs[type] || {
              title: tplTypeMeta(type).label || 'Template Dokumen',
              subtitleExpr: 'tanggal_cetak',
              dateExpr: 'tanggal_cetak',
              dataSource: _dsDefaultDataSource(type),
              columns: [
                { label: 'Nama', expr: 'nama', w: 90 },
                { label: 'Qty', expr: 'qty', w: 30, align: 'center' },
                { label: 'Subtotal', expr: 'subtotal', w: 60, align: 'right' },
              ],
              footer: [],
            };
          }

          function _dsDefaultJson(type) {
            const spec = _dsStarterSpec(type);
            const contentW = 180;
            const headerEls = [
              _dsStarterRect(0, 0, contentW, 32, '#f8fafc', '#e4e4e7', 0.25),
              _dsStarterLabel('LACOS', 138, 5, 36, 6, { fontSize: 13, bold: true, align: 'right' }),
              _dsStarterLabel('PDF Template', 138, 14, 36, 5, { fontSize: 7, color: '#71717a', align: 'right' }),
              spec.titleExpr
                ? _dsStarterVar(spec.titleExpr, 6, 6, 110, 8, { fontSize: 15, bold: true, color: '#111111' })
                : _dsStarterLabel(spec.title || 'Template Dokumen', 6, 6, 110, 8, { fontSize: 15, bold: true }),
              spec.subtitleExpr
                ? _dsStarterVar(spec.subtitleExpr, 6, 18, 96, 5, { fontSize: 8, color: '#52525b' })
                : _dsStarterLabel('Referensi layout bawaan', 6, 18, 96, 5, { fontSize: 8, color: '#52525b' }),
              _dsStarterLabel('Dicetak', 122, 23, 24, 4, { fontSize: 6, color: '#71717a', align: 'right' }),
              _dsStarterVar(spec.dateExpr || 'tanggal_cetak', 148, 23, 26, 4, { fontSize: 6, color: '#71717a', align: 'right' }),
            ];
            const tableHeadEls = [_dsStarterRect(0, 0, contentW, 9, '#111111')];
            const detailEls = [_dsStarterLine(0, 7.8, contentW, '#e4e4e7', 0.15)];
            let x = 0;
            for (const col of spec.columns) {
              tableHeadEls.push(_dsStarterLabel(col.label, x + 2, 1.8, Math.max(4, col.w - 4), 5, {
                fontSize: 7,
                bold: true,
                color: '#ffffff',
                align: col.align || 'left',
              }));
              detailEls.push(_dsStarterVar(col.expr, x + 2, 1.5, Math.max(4, col.w - 4), 5, {
                fontSize: 7.5,
                color: '#27272a',
                align: col.align || 'left',
              }));
              x += col.w;
            }
            const footerEls = [_dsStarterLine(0, 0, contentW, '#111111', 0.35)];
            (spec.footer || []).slice(0, 4).forEach((row, idx) => {
              const y = 5 + idx * 6;
              footerEls.push(_dsStarterLabel(row.label, 100, y, 34, 5, { fontSize: 8, color: '#52525b', align: 'right', bold: idx === (spec.footer.length - 1) }));
              footerEls.push(_dsStarterVar(row.expr, 138, y, 42, 5, { fontSize: 8, color: '#111111', align: 'right', bold: idx === (spec.footer.length - 1) }));
            });
            footerEls.push(_dsStarterLabel('Generated by Lacos WebApp', 0, 27, 70, 5, { fontSize: 7, color: '#a1a1aa' }));
            return { version: 1, pageWidth: 210, pageHeight: 297, marginTop: 15, marginBottom: 15, marginLeft: 15, marginRight: 15,
              bands: [
                { id: 'b_hdr', type: 'header', height: 38, elements: headerEls },
                { id: 'b_tbl_hdr', type: 'table_header', height: 9, repeatOnNewPage: true, elements: tableHeadEls },
                { id: 'b_dtl', type: 'detail', height: 8, dataSource: spec.dataSource || _dsDefaultDataSource(type), elements: detailEls },
                { id: 'b_ftr', type: 'footer', height: 34, elements: footerEls },
              ] };
          }

          function _dsFindEl(elId) {
            for (const band of (_dsJson?.bands || [])) {
              const el = (band.elements || []).find(e => e.id === elId);
              if (el) return { el, band };
            }
            return null;
          }

          function _dsSaveSnap() {
            if (!_dsJson) return;
            const snap = JSON.stringify(_dsJson);
            if (_dsHistory[_dsHistIdx] === snap) return;
            _dsHistory = _dsHistory.slice(0, _dsHistIdx + 1);
            _dsHistory.push(snap);
            _dsHistIdx = _dsHistory.length - 1;
          }

          function _dsQueueSnap(delay = 250) {
            if (_dsSnapTimer) clearTimeout(_dsSnapTimer);
            _dsSnapTimer = setTimeout(() => {
              _dsSnapTimer = null;
              _dsSaveSnap();
            }, delay);
          }

          function _dsFlushSnap() {
            if (!_dsSnapTimer) return;
            clearTimeout(_dsSnapTimer);
            _dsSnapTimer = null;
            _dsSaveSnap();
          }

          function _dsClearPendingSnap() {
            if (_dsSnapTimer) clearTimeout(_dsSnapTimer);
            _dsSnapTimer = null;
          }

          function _dsUndo() {
            _dsFlushSnap();
            if (_dsHistIdx <= 0) return;
            _dsHistIdx--; _dsJson = JSON.parse(_dsHistory[_dsHistIdx]);
            _dsSelIds = []; _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsRedo() {
            _dsFlushSnap();
            if (_dsHistIdx >= _dsHistory.length - 1) return;
            _dsHistIdx++; _dsJson = JSON.parse(_dsHistory[_dsHistIdx]);
            _dsSelIds = []; _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsNewId() { return 'e' + Math.random().toString(36).slice(2, 8); }

          function _dsSnapV(v) { return _dsSnapOn ? Math.round(v / _dsSnap) * _dsSnap : v; }

          function _dsElLabel(t) {
            return { label: 'Teks Statis', variable: 'Variabel', line: 'Garis', rectangle: 'Kotak', image: 'Gambar', qr: 'QR Code' }[t] || t;
          }

          function _dsIcon(name) {
            const attrs = 'class="pdfd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"';
            const map = {
              close: '<path d="M18 6 6 18M6 6l12 12"/>',
              undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-1"/>',
              redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h1"/>',
              eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
              save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
              text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
              variable: '<path d="M4 7V4h16v3M8 20h8"/><path d="M12 4v16"/><path d="M19 13H5"/>',
              line: '<path d="M5 12h14"/>',
              rectangle: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
              image: '<rect x="3" y="5" width="18" height="16" rx="2"/><circle cx="8" cy="10" r="2"/><path d="m21 16-5-5L5 21"/>',
              qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M15 15h1v1h-1zM19 15h1v1h-1zM15 19h1v1h-1zM18 18h2v2h-2z"/>',
              plus: '<path d="M12 5v14M5 12h14"/>',
              minus: '<path d="M5 12h14"/>',
              lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
              layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
              data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
              alignLeft: '<path d="M4 6h16M4 12h10M4 18h14"/>',
              alignCenter: '<path d="M4 6h16M7 12h10M5 18h14"/>',
              alignRight: '<path d="M4 6h16M10 12h10M6 18h14"/>',
            };
            return `<svg ${attrs}>${map[name] || map.text}</svg>`;
          }

          function _dsBandMeta(type) {
            return {
              header: { label: 'HEADER', color: '#4fa3e0', hint: 'Kop dan identitas dokumen' },
              detail: { label: 'DETAIL', color: '#fb923c', hint: 'Area isi atau loop data' },
              footer: { label: 'FOOTER', color: '#22c55e', hint: 'Total, catatan, tanda tangan' },
            }[type] || { label: String(type || 'BAND').toUpperCase(), color: '#8b8b9e', hint: 'Custom band' };
          }

          function _dsSwitchPane(name) {
            document.querySelectorAll('#pdf-designer-overlay .pdfd-tab[data-pane]').forEach(btn => btn.classList.toggle('on', btn.dataset.pane === name));
            document.querySelectorAll('#pdf-designer-overlay [data-pane-body]').forEach(pane => pane.hidden = pane.dataset.paneBody !== name);
          }

          function _dsSelectPropsMode(mode) {
            if (mode === 'page') {
              _dsSelIds = [];
              _dsSelBandId = null;
            } else if (mode === 'band') {
              _dsSelIds = [];
              if (!_dsSelBandId) _dsSelBandId = _dsJson?.bands?.[0]?.id || null;
            } else if (mode === 'element' && !_dsSelIds.length) {
              toast('Pilih elemen di canvas atau layer', 'error');
              _dsRenderDesignerChrome();
              return;
            }
            _dsRenderCanvas();
            _dsRenderProps();
          }

          function _dsField(label, html, full = false) {
            return `<div class="pdfd-field${full ? ' full' : ''}"><label>${label}</label>${html}</div>`;
          }

          function _dsInput(attrs = '') {
            return `<input class="pdfd-input" ${attrs}>`;
          }

          function _dsSelect(attrs = '', optionsHtml = '') {
            return `<select class="pdfd-select" ${attrs}>${optionsHtml}</select>`;
          }

          function _dsTextarea(attrs = '', value = '') {
            return `<textarea class="pdfd-textarea" ${attrs}>${esc(value || '')}</textarea>`;
          }

          function _dsVarOptions(selected = '', band = null) {
            return _dsExprOptionsHtml(selected, band);
          }

          function _dsElementIcon(type) {
            return _dsIcon(type === 'label' ? 'text' : type);
          }

          function _dsUpdateDesignerChromeText() {
            const zoom = document.getElementById('ds-zoom-label');
            if (zoom) zoom.textContent = Math.round(_dsScale * 40) + '%';
            const snap = document.getElementById('ds-snap-btn');
            if (snap) {
              snap.textContent = _dsSnapOn ? `Snap ${_dsSnap}mm` : 'Snap OFF';
              snap.classList.toggle('on', _dsSnapOn);
            }
            const status = document.getElementById('ds-status-text');
            if (status && _dsJson) {
              const elCount = (_dsJson.bands || []).reduce((n, b) => n + (b.elements || []).length, 0);
              status.textContent = `${elCount} element`;
            }
            const bandStatus = document.getElementById('ds-band-status');
            if (bandStatus && _dsJson) bandStatus.textContent = `${(_dsJson.bands || []).length} band`;
            const pagePill = document.getElementById('ds-page-size-pill');
            if (pagePill && _dsJson) pagePill.textContent = `${_dsJson.pageWidth || 210} x ${_dsJson.pageHeight || 297} mm`;
            const propsMode = _dsSelIds.length ? 'element' : (_dsSelBandId ? 'band' : 'page');
            document.querySelectorAll('#pdf-designer-overlay .pdfd-tab[data-props-mode]').forEach(btn => btn.classList.toggle('on', btn.dataset.propsMode === propsMode));
          }

          function _dsRenderDesignerChrome() {
            _dsUpdateDesignerChromeText();
            _dsRenderLayerTree();
            _dsRenderDataTree();
          }

          function _dsRenderLayerTree() {
            const box = document.getElementById('ds-layer-tree');
            if (!box || !_dsJson) return;
            const chunks = [];
            for (const band of (_dsJson.bands || [])) {
              const meta = _dsBandMeta(band.type);
              chunks.push(`<div class="pdfd-row band${(!_dsSelIds.length && _dsSelBandId === band.id) ? ' on' : ''}" onclick="_dsBandLabelClick('${band.id}',event)">
                <span class="pdfd-dot" style="color:${meta.color}"></span>
                <span class="pdfd-row-title">${meta.label}${band.dataSource ? ' (' + esc(band.dataSource) + ')' : ''}</span>
                <span class="pdfd-row-meta">${+(band.height || 0)}mm</span>
              </div>`);
              const els = [...(band.elements || [])].reverse();
              if (!els.length) {
                chunks.push(`<div class="pdfd-row" onclick="_dsBandLabelClick('${band.id}',event)">
                  <span class="pdfd-dot" style="color:var(--text3)"></span>
                  <span class="pdfd-row-title">Belum ada elemen</span>
                  <span class="pdfd-row-meta">empty</span>
                </div>`);
              }
              els.forEach(el => {
                const isSel = _dsSelIds.includes(el.id);
                const label = _dsElLabel(el.type) + (el.value ? ' ' + esc(String(el.value).slice(0, 18)) : el.expression ? ' ' + esc(String(el.expression).slice(0, 18)) : '');
                chunks.push(`<div class="pdfd-row${isSel ? ' on' : ''}" onclick="_dsLayerClick('${el.id}','${band.id}',event)">
                  ${_dsElementIcon(el.type)}
                  <span class="pdfd-row-title">${el.locked ? 'Locked ' : ''}${label}</span>
                  <span class="pdfd-row-meta">${el.type}</span>
                </div>`);
              });
            }
            box.innerHTML = chunks.join('');
          }

          function _tplVarLooksArray(k) {
            return /(^items$|^orders$|^months$|_rows$|_groups$|^rows$|^pl_orders$|^cashflow_months$|^rekap_)/.test(String(k || ''));
          }

          function _dsRenderDataTree() {
            const box = document.getElementById('ds-data-tree');
            if (!box) return;
            const vars = _TPL_VARS[_dsEditingType] || [];
            const sources = _dsDataSourceDefs(_dsEditingType);
            if (!vars.length && !sources.length) {
              box.innerHTML = '<div class="pdfd-row"><span class="pdfd-dot"></span><span class="pdfd-row-title">Tidak ada variable</span><span class="pdfd-row-meta">0</span></div>';
              return;
            }
            const rootRows = vars.map(([k, d]) => {
              const isLoop = _tplVarLooksArray(k);
              return `<div class="pdfd-row" title="${esc(d)}">
              <span class="pdfd-dot" style="color:${isLoop ? 'var(--warning)' : 'var(--info)'}"></span>
              <span class="pdfd-row-title">{{${esc(k)}}}</span>
              <span class="pdfd-row-meta">${isLoop ? 'loop' : 'field'}</span>
            </div>`;
            });
            const sourceRows = sources.flatMap(ds => [
              `<div class="pdfd-row" title="${esc(ds.label)}"><span class="pdfd-dot" style="color:var(--warning)"></span><span class="pdfd-row-title">${esc(ds.key)}</span><span class="pdfd-row-meta">loop</span></div>`,
              ...ds.fields.map(f => `<div class="pdfd-row" title="${esc(ds.key + '.' + f.key)}" style="padding-left:18px;"><span class="pdfd-dot" style="color:var(--info)"></span><span class="pdfd-row-title">{{${esc(f.key)}}}</span><span class="pdfd-row-meta">${esc(ds.key)}</span></div>`),
            ]);
            box.innerHTML = [...rootRows, ...sourceRows].join('');
          }

          async function openPdfDesigner(id, type) {
            _dsEditingId = id; _dsEditingType = type;
            _dsSelIds = []; _dsSelBandId = null; _dsDrag = null;
            let initName = '';
            if (id) {
              try {
                const t = await api('GET', '/pdf-templates/' + id);
                initName = t.name || '';
                _dsJson = t.design_json ? (typeof t.design_json === 'string' ? JSON.parse(t.design_json) : t.design_json) : _dsDefaultJson(type);
              } catch (e) { toast('Gagal load: ' + e.message, 'error'); return; }
            } else {
              _dsJson = _dsDefaultJson(type);
            }
            _dsSelBandId = _dsJson.bands?.[0]?.id || null;
            _dsHistory = [JSON.stringify(_dsJson)]; _dsHistIdx = 0;
            _dsBuildOverlay(type, initName);
          }

          function _dsBuildOverlay(type, initName) {
            if (!document.getElementById('ds-gfonts-link')) {
              const link = document.createElement('link');
              link.id = 'ds-gfonts-link';
              link.rel = 'stylesheet';
              link.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;700&family=Outfit:wght@400;700&family=Fraunces:opsz,wght@9..144,400;9..144,700&display=swap';
              document.head.appendChild(link);
            }
            const old = document.getElementById('pdf-designer-overlay');
            if (old) _dsClose();
            const typeLabel = tplTypeMeta(type).label || type || 'Template';
            const elementTypes = ['label','variable','line','rectangle','image','qr'];
            const quickVars = (_TPL_VARS[type] || []).slice(0, 5);
            const ov = document.createElement('div');
            ov.id = 'pdf-designer-overlay';
            ov.className = 'pdfd';
            ov.innerHTML = `
              <header class="pdfd-topbar">
                <button class="pdfd-icon-btn ghost" onclick="_dsClose()" title="Tutup">${_dsIcon('close')}</button>
                <div class="pdfd-title-stack">
                  <div class="pdfd-kicker">Template Dokumen / ${esc(typeLabel)}</div>
                  <input id="ds-name-inp" class="pdfd-name" placeholder="Nama template..." value="${esc(initName)}">
                </div>
                <span id="ds-page-size-pill" class="pdfd-pill">${(_dsJson.pageWidth || 210)} x ${(_dsJson.pageHeight || 297)} mm</span>
                <span class="pdfd-pill">Design JSON</span>
                <span class="pdfd-status-dot"></span>
                <div class="pdfd-spacer"></div>
                <button class="pdfd-icon-btn ghost" onclick="_dsUndo()" title="Undo">${_dsIcon('undo')}</button>
                <button class="pdfd-icon-btn ghost" onclick="_dsRedo()" title="Redo">${_dsIcon('redo')}</button>
                <div class="pdfd-sep"></div>
                <button class="pdfd-btn ghost" onclick="_dsPreview()">${_dsIcon('eye')}<span>Preview</span></button>
                <button class="pdfd-btn primary" onclick="_dsSave()">${_dsIcon('save')}Simpan</button>
              </header>
              <main class="pdfd-workspace">
                <aside class="pdfd-panel pdfd-left">
                  <div class="pdfd-panel-head">
                    <div>
                      <div class="pdfd-panel-title">Library</div>
                      <div class="pdfd-panel-sub">Elemen, layer, dan data</div>
                    </div>
                    <button class="pdfd-icon-btn ghost" onclick="_dsAddBand()" title="Tambah band">${_dsIcon('plus')}</button>
                  </div>
                  <div class="pdfd-tabs">
                    <button class="pdfd-tab on" data-pane="elements" onclick="_dsSwitchPane('elements')">Elemen</button>
                    <button class="pdfd-tab" data-pane="layers" onclick="_dsSwitchPane('layers')">Layer</button>
                    <button class="pdfd-tab" data-pane="data" onclick="_dsSwitchPane('data')">Data</button>
                  </div>
                  <div class="pdfd-panel-body" data-pane-body="elements">
                    <div class="pdfd-section">
                      <div class="pdfd-label">Elemen Dasar</div>
                      <div class="pdfd-grid-tools">
                        ${elementTypes.map(t => `<button class="pdfd-tool" onclick="_dsAddEl('${t}')">${_dsElementIcon(t)}${_dsElLabel(t)}</button>`).join('')}
                      </div>
                    </div>
                    <div class="pdfd-section">
                      <div class="pdfd-label">Komponen Cepat</div>
                      <div class="pdfd-card">
                        <div class="pdfd-row" onclick="_dsAddBand()"><span class="pdfd-dot" style="color:var(--info)"></span><span class="pdfd-row-title">Tambah band</span><span class="pdfd-row-meta">band</span></div>
                        <div class="pdfd-row" onclick="_dsDuplicate()"><span class="pdfd-dot" style="color:var(--warning)"></span><span class="pdfd-row-title">Duplikasi seleksi</span><span class="pdfd-row-meta">Ctrl+D</span></div>
                        <div class="pdfd-row" onclick="_dsDeleteSel()"><span class="pdfd-dot" style="color:var(--danger)"></span><span class="pdfd-row-title">Hapus elemen</span><span class="pdfd-row-meta">Del</span></div>
                      </div>
                    </div>
                    <div class="pdfd-section">
                      <div class="pdfd-label">Variabel Populer</div>
                      <div class="pdfd-card">
                        ${quickVars.map(([k, d]) => `<div class="pdfd-row" title="${esc(d)}"><span class="pdfd-dot" style="color:var(--info)"></span><span class="pdfd-row-title">{{${esc(k)}}}</span><span class="pdfd-row-meta">field</span></div>`).join('') || '<div class="pdfd-row"><span class="pdfd-dot"></span><span class="pdfd-row-title">Tidak ada variable</span><span class="pdfd-row-meta">0</span></div>'}
                      </div>
                    </div>
                    <div class="pdfd-section">
                      <div class="pdfd-label">File</div>
                      <div class="pdfd-card">
                        <div class="pdfd-row" onclick="_dsExportJson()">${_dsIcon('data')}<span class="pdfd-row-title">Export JSON</span><span class="pdfd-row-meta">file</span></div>
                        <div class="pdfd-row" onclick="_dsImportJson()">${_dsIcon('data')}<span class="pdfd-row-title">Import JSON</span><span class="pdfd-row-meta">file</span></div>
                      </div>
                    </div>
                  </div>
                  <div class="pdfd-panel-body" data-pane-body="layers" hidden>
                    <div class="pdfd-section">
                      <div class="pdfd-label">Page Tree <span id="ds-band-status">0 band</span></div>
                      <div id="ds-layer-tree" class="pdfd-card"></div>
                    </div>
                  </div>
                  <div class="pdfd-panel-body" data-pane-body="data" hidden>
                    <div class="pdfd-section">
                      <div class="pdfd-label">Sumber Data</div>
                      <div id="ds-data-tree" class="pdfd-card"></div>
                    </div>
                  </div>
                </aside>
                <section class="pdfd-main">
                  <div class="pdfd-canvas-toolbar">
                    <span class="pdfd-canvas-title">Canvas</span>
                    <div class="pdfd-zoom-group">
                      <button class="pdfd-icon-btn ghost" onclick="_dsZoomAdj(-0.25)" title="Zoom out">${_dsIcon('minus')}</button>
                      <span id="ds-zoom-label" class="pdfd-zoom-label">100%</span>
                      <button class="pdfd-icon-btn ghost" onclick="_dsZoomAdj(0.25)" title="Zoom in">${_dsIcon('plus')}</button>
                    </div>
                    <button id="ds-snap-btn" class="pdfd-chip on" onclick="_dsToggleSnap()">Snap ${_dsSnap}mm</button>
                    <input id="ds-snap-val" class="pdfd-input" style="width:64px;height:28px;min-height:28px;padding:0 7px;font-size:11px;" type="number" value="${_dsSnap}" min="0.1" step="0.1" oninput="_dsSnap=+this.value||0.5;_dsRenderDesignerChrome()">
                    <button class="pdfd-chip" onclick="_dsFitScreen()">Fit</button>
                    <div class="pdfd-spacer"></div>
                    <span class="pdfd-pill">${esc(typeLabel)}</span>
                    <span class="pdfd-pill">X/Y mm</span>
                  </div>
                  <div id="ds-canvas-scroll" class="pdfd-stage">
                    <div id="ds-canvas-wrap" class="pdfd-canvas-wrap"></div>
                  </div>
                </section>
                <aside class="pdfd-panel pdfd-right">
                  <div class="pdfd-panel-head">
                    <div>
                      <div class="pdfd-panel-title">Properties</div>
                      <div id="ds-props-subtitle" class="pdfd-panel-sub">Selection</div>
                    </div>
                    <button class="pdfd-icon-btn ghost" onclick="_dsToggleLock()" title="Lock selection">${_dsIcon('lock')}</button>
                  </div>
                  <div class="pdfd-tabs">
                    <button class="pdfd-tab" data-props-mode="element" onclick="_dsSelectPropsMode('element')">Elemen</button>
                    <button class="pdfd-tab" data-props-mode="band" onclick="_dsSelectPropsMode('band')">Band</button>
                    <button class="pdfd-tab" data-props-mode="page" onclick="_dsSelectPropsMode('page')">Page</button>
                  </div>
                  <div id="ds-props" class="pdfd-prop-body"></div>
                </aside>
              </main>
              <footer class="pdfd-footerbar">
                <span>Siap</span>
                <span id="ds-status-text">0 element</span>
                <span>Local editor</span>
                <span class="right">
                  <span>${esc(typeLabel)}</span>
                  <span>${_dsEditingId ? 'Editing template' : 'Template baru'}</span>
                </span>
              </footer>`;
            document.body.appendChild(ov);
            ov.addEventListener('mousemove', _dsMmove);
            ov.addEventListener('mouseup', _dsMup);
            document.addEventListener('keydown', _dsKeydown);
            document.addEventListener('keyup', _dsKeyup);
            const dsScroll = document.getElementById('ds-canvas-scroll');
            dsScroll.addEventListener('wheel', _dsWheel, { passive: false });
            dsScroll.addEventListener('mousedown', _dsCanvasMdown);
            dsScroll.addEventListener('mousemove', _dsCanvasMmove);
            dsScroll.addEventListener('mouseup', _dsCanvasMup);
            _dsRenderCanvas();
            _dsRenderProps();
            _dsRenderDesignerChrome();
          }

          function _dsRenderCanvas() {
            const wrap = document.getElementById('ds-canvas-wrap');
            if (!wrap || !_dsJson) return;
            const { pageWidth: W = 210, pageHeight: H = 297, marginLeft: mL = 15, marginTop: mT = 15, marginRight: mR = 15, marginBottom: mB = 15 } = _dsJson;
            const pxW = W * _dsScale, pxH = H * _dsScale;
            let html = `<div class="pdfd-page" style="width:${pxW}px;min-height:${pxH}px;" onmousedown="_dsPageMdown(event)">`;
            html += `<div class="pdfd-margin-guide" style="left:${mL*_dsScale}px;top:${mT*_dsScale}px;right:${mR*_dsScale}px;bottom:${mB*_dsScale}px;"></div>`;
            html += `<div style="height:${mT*_dsScale}px;background:rgba(59,130,246,.03);pointer-events:none;"></div>`;
            let totalBandH = 0;
            for (const band of (_dsJson.bands || [])) {
              const bh = (band.height || 20) * _dsScale;
              const isBSel = !_dsSelIds.length && _dsSelBandId === band.id;
              const meta = _dsBandMeta(band.type);
              const bandClass = ['header','detail','footer'].includes(band.type) ? band.type : 'custom';
              html += `<div id="dsb-${band.id}" class="pdfd-band pdfd-band-${bandClass}${isBSel ? ' on' : ''}" style="--band-color:${meta.color};width:${pxW}px;height:${bh}px;" onclick="_dsBandClick('${band.id}',event)">`;
              html += `<button type="button" class="pdfd-band-label" onmousedown="_dsBandLabelClick('${band.id}',event)" title="Pilih band">${meta.label}${band.dataSource?' ('+esc(band.dataSource)+')':''}</button>`;
              for (const el of (band.elements || [])) html += _dsElDiv(el, _dsSelIds.includes(el.id), band.id, mL);
              if (_dsSelIds.length > 1 && _dsSelBandId === band.id) {
                const selEls2 = (band.elements||[]).filter(el2 => _dsSelIds.includes(el2.id));
                if (selEls2.length > 1) {
                  const bxMin = Math.min(...selEls2.map(e2=>e2.x))*_dsScale + mL*_dsScale - 2;
                  const byMin = Math.min(...selEls2.map(e2=>e2.y))*_dsScale - 2;
                  const bxMax = Math.max(...selEls2.map(e2=>(e2.x+e2.w)))*_dsScale + mL*_dsScale + 2;
                  const byMax = Math.max(...selEls2.map(e2=>(e2.y+e2.h)))*_dsScale + 2;
                  const bW2 = bxMax-bxMin, bH2 = byMax-byMin;
                  const hPos2={nw:['-4px','-4px'],n:['calc(50% - 4px)','-4px'],ne:['calc(100% - 4px)','-4px'],e:['calc(100% - 4px)','calc(50% - 4px)'],se:['calc(100% - 4px)','calc(100% - 4px)'],s:['calc(50% - 4px)','calc(100% - 4px)'],sw:['-4px','calc(100% - 4px)'],w:['-4px','calc(50% - 4px)']};
                  const hCur2={nw:'nw-resize',n:'ns-resize',ne:'ne-resize',e:'ew-resize',se:'se-resize',s:'ns-resize',sw:'sw-resize',w:'ew-resize'};
                  let bHandles='';
                  for (const [hk2,[lf2,tp2]] of Object.entries(hPos2)) bHandles+=`<div style="position:absolute;left:${lf2};top:${tp2};width:8px;height:8px;background:#3b82f6;border:1.5px solid #fff;border-radius:1px;z-index:15;cursor:${hCur2[hk2]};pointer-events:all;" onmousedown="_dsBboxRzMdown('${band.id}','${hk2}',event)"></div>`;
                  html += `<div style="position:absolute;left:${bxMin}px;top:${byMin}px;width:${bW2}px;height:${bH2}px;border:2px dashed #3b82f6;box-sizing:border-box;pointer-events:none;z-index:12;">${bHandles}</div>`;
                }
              }
              if (_dsSelIds.length === 1 && _dsSelBandId === band.id) {
                const selEl1 = (band.elements||[]).find(el=>el.id===_dsSelIds[0]);
                if (selEl1 && !selEl1.locked) {
                  const so_x=(mL+selEl1.x)*_dsScale-1, so_y=selEl1.y*_dsScale-1;
                  const so_w=Math.max(4,selEl1.w*_dsScale)+2, so_h=Math.max(2,selEl1.h*_dsScale)+2;
                  const hPos1={nw:['-4px','-4px'],n:['calc(50% - 4px)','-4px'],ne:['calc(100% - 4px)','-4px'],e:['calc(100% - 4px)','calc(50% - 4px)'],se:['calc(100% - 4px)','calc(100% - 4px)'],s:['calc(50% - 4px)','calc(100% - 4px)'],sw:['-4px','calc(100% - 4px)'],w:['-4px','calc(50% - 4px)']};
                  const hCur1={nw:'nw-resize',n:'ns-resize',ne:'ne-resize',e:'ew-resize',se:'se-resize',s:'ns-resize',sw:'sw-resize',w:'ew-resize'};
                  let sHandles='';
                  for (const [hk1,[lf1,tp1]] of Object.entries(hPos1)) sHandles+=`<div style="position:absolute;left:${lf1};top:${tp1};width:8px;height:8px;background:#3b82f6;border:1.5px solid #fff;border-radius:2px;z-index:25;cursor:${hCur1[hk1]};pointer-events:all;" onmousedown="_dsRzMdown('${selEl1.id}','${band.id}','${hk1}',event)"></div>`;
                  html += `<div style="position:absolute;left:${so_x}px;top:${so_y}px;width:${so_w}px;height:${so_h}px;border:2px solid #3b82f6;box-sizing:border-box;pointer-events:none;z-index:20;">${sHandles}</div>`;
                }
              }
              if (!(band.elements || []).length) html += `<div class="pdfd-empty-band">klik + elemen</div>`;
              html += `<div class="pdfd-resize-band" onmousedown="_dsBandRz('${band.id}',event)"></div>`;
              html += `</div>`;
              totalBandH += bh;
            }
            const rem = Math.max(mB * _dsScale, pxH - mT * _dsScale - totalBandH);
            if (rem > 0) html += `<div style="height:${rem}px;background:rgba(0,0,0,.02);pointer-events:none;"></div>`;
            html += `</div>`;
            wrap.innerHTML = html;
            _dsUpdateDesignerChromeText();
          }

          function _dsElDiv(el, isSel, bandId, mL = 0) {
            const x = (mL + el.x) * _dsScale, y = el.y * _dsScale;
            const w = Math.max(4, el.w * _dsScale), h = Math.max(2, el.h * _dsScale);
            const isLocked = !!el.locked;
            const outl = isLocked ? '1px dashed rgba(150,150,150,.35)' : '1px dashed rgba(0,0,0,.18)';
            const cursor = isLocked ? 'default' : 'move';
            let inner = '';
            if (el.type === 'rectangle') {
              inner = `<div style="width:100%;height:100%;box-sizing:border-box;background:${el.fillColor||'rgba(200,200,200,.3)'};border:${Math.max(0,(el.borderWidth||0)*_dsScale)}px solid ${el.borderColor||'#ccc'};"></div>`;
            } else if (el.type === 'line') {
              const th = Math.max(1, (el.thickness||0.3)*_dsScale);
              inner = `<div style="width:100%;height:${th}px;background:${el.color||'#000'};margin-top:${(h-th)/2}px;"></div>`;
            } else if (el.type === 'label') {
              const fs = Math.max(6, (el.fontSize||9)*_dsScale*0.353);
              const _fMap = {'plus-jakarta-sans':"'Plus Jakarta Sans'",'outfit':'Outfit','fraunces':'Fraunces'};
              const ff = _fMap[el.fontFamily] || el.fontFamily || 'inherit';
              inner = `<div style="font-family:${ff};font-size:${fs}px;font-weight:${el.bold?'700':'400'};font-style:${el.italic?'italic':'normal'};color:${el.color||'#000'};text-align:${el.align||'left'};white-space:nowrap;overflow:hidden;line-height:${h}px;padding:0 2px;background:${el.bgColor||'transparent'};">${esc(el.value||'Teks')}</div>`;
            } else if (el.type === 'variable') {
              const fs = Math.max(6, (el.fontSize||9)*_dsScale*0.353);
              inner = `<div style="font-size:${fs}px;color:${el.color||'#555'};text-align:${el.align||'left'};white-space:nowrap;overflow:hidden;line-height:${h}px;padding:0 2px;font-style:italic;background:${el.bgColor||'transparent'};">{{${esc(el.expression||'?')}}}</div>`;
            } else if (el.type === 'image') {
              inner = el.src ? `<img src="${el.src}" style="width:100%;height:100%;object-fit:contain;">` : `<div style="width:100%;height:100%;background:#eee;display:flex;align-items:center;justify-content:center;font-size:10px;color:#aaa;">Gambar</div>`;
            } else if (el.type === 'qr') {
              inner = `<div style="width:100%;height:100%;background:#eee;border:1px dashed #ccc;display:flex;align-items:center;justify-content:center;font-size:10px;color:#aaa;">QR</div>`;
            }
            const lockBadge = isLocked ? `<div style="position:absolute;top:1px;right:2px;font-size:7px;color:#aaa;pointer-events:none;line-height:1;">kunci</div>` : '';
            return `<div id="dse-${el.id}" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;box-sizing:border-box;overflow:visible;outline:${outl};cursor:${cursor};z-index:5;" onmousedown="_dsElMdown('${el.id}','${bandId}',event)">${inner}${lockBadge}</div>`;
          }

          function _dsClose() {
            _dsClearPendingSnap();
            document.removeEventListener('keydown', _dsKeydown);
            document.removeEventListener('keyup', _dsKeyup);
            _dsPanning = false; _dsPanDrag = null; _dsSelIds = [];
            const ov = document.getElementById('pdf-designer-overlay');
            if (ov) ov.remove();
          }

          function _dsKeydown(e) {
            if (!document.getElementById('pdf-designer-overlay')) return;
            const inInput = e.target.matches('input,textarea,select');
            if (e.code === 'Space' && !inInput) {
              e.preventDefault();
              if (!_dsPanning) {
                _dsPanning = true;
                const s = document.getElementById('ds-canvas-scroll');
                if (s) s.style.cursor = 'grab';
              }
              return;
            }
            if (inInput) return;
            if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); _dsDeleteSel(); return; }
            if (e.key === 'Escape') { _dsSelIds = []; _dsRenderCanvas(); _dsRenderProps(); return; }
            if (e.ctrlKey && e.key === 'z' && !e.shiftKey) { e.preventDefault(); _dsUndo(); return; }
            if (e.ctrlKey && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); _dsRedo(); return; }
            if (e.ctrlKey && e.key === 's') { e.preventDefault(); _dsSave(); return; }
            if (e.ctrlKey && e.key === 'd') { e.preventDefault(); _dsDuplicate(); return; }
            if (e.ctrlKey && !e.shiftKey && e.key === ']') { e.preventDefault(); _dsLayerOrder(1); return; }
            if (e.ctrlKey && !e.shiftKey && e.key === '[') { e.preventDefault(); _dsLayerOrder(-1); return; }
            if (e.ctrlKey && e.shiftKey && e.key === ']') { e.preventDefault(); _dsLayerOrder(Infinity); return; }
            if (e.ctrlKey && e.shiftKey && e.key === '[') { e.preventDefault(); _dsLayerOrder(-Infinity); return; }
            if (e.ctrlKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); _dsZoomAdj(0.25); return; }
            if (e.ctrlKey && e.key === '-') { e.preventDefault(); _dsZoomAdj(-0.25); return; }
            if (e.ctrlKey && e.key === '0') { e.preventDefault(); _dsFitScreen(); return; }
            if (e.ctrlKey && e.key === '1') { e.preventDefault(); _dsScale = 2.5; _dsRenderCanvas(); return; }
            if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key) && _dsSelIds.length) {
              e.preventDefault();
              const step = e.shiftKey ? 5 : 1;
              const { pageWidth: W = 210, marginLeft: mL = 15, marginRight: mR = 15 } = _dsJson;
              const maxX = W - mL - mR;
              for (const id of _dsSelIds) {
                const f = _dsFindEl(id); if (!f) continue;
                if (e.key === 'ArrowLeft')  f.el.x = +Math.max(0, f.el.x - step).toFixed(1);
                if (e.key === 'ArrowRight') f.el.x = +Math.min(maxX - f.el.w, f.el.x + step).toFixed(1);
                if (e.key === 'ArrowUp')    f.el.y = +Math.max(0, f.el.y - step).toFixed(1);
                if (e.key === 'ArrowDown')  f.el.y = +Math.min(f.band.height - f.el.h, f.el.y + step).toFixed(1);
              }
              _dsRenderCanvas(); _dsRenderProps();
            }
          }

          function _dsKeyup(e) {
            if (!document.getElementById('pdf-designer-overlay')) return;
            if (e.code === 'Space') {
              _dsPanning = false;
              const s = document.getElementById('ds-canvas-scroll');
              if (s) s.style.cursor = '';
            }
            if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key) && _dsSelIds.length) {
              _dsSaveSnap();
            }
          }

          function _dsWheel(e) {
            if (!e.ctrlKey) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.25 : 0.25;
            const scroll = e.currentTarget;
            const rect = scroll.getBoundingClientRect();
            const mouseX = e.clientX - rect.left, mouseY = e.clientY - rect.top;
            const contentX = mouseX + scroll.scrollLeft, contentY = mouseY + scroll.scrollTop;
            const oldScale = _dsScale;
            _dsScale = Math.max(1, Math.min(12, +(_dsScale + delta).toFixed(2)));
            if (_dsScale === oldScale) return;
            _dsRenderCanvas();
            const ratio = _dsScale / oldScale;
            scroll.scrollLeft = contentX * ratio - mouseX;
            scroll.scrollTop  = contentY * ratio - mouseY;
          }

          function _dsCanvasMdown(e) {
            const isPan = _dsPanning && e.button === 0;
            const isMid = e.button === 1;
            if (!isPan && !isMid) {
              if (e.button === 0 && e.target === e.currentTarget && _dsSelIds.length) {
                _dsSelIds = []; _dsRenderCanvas(); _dsRenderProps();
              }
              return;
            }
            e.preventDefault();
            const scroll = e.currentTarget;
            _dsPanDrag = { sx: e.clientX, sy: e.clientY, sl: scroll.scrollLeft, st: scroll.scrollTop, scroll };
            scroll.style.cursor = 'grabbing';
          }

          function _dsCanvasMmove(e) {
            if (!_dsPanDrag) return;
            _dsPanDrag.scroll.scrollLeft = _dsPanDrag.sl - (e.clientX - _dsPanDrag.sx);
            _dsPanDrag.scroll.scrollTop  = _dsPanDrag.st - (e.clientY - _dsPanDrag.sy);
          }

          function _dsCanvasMup() {
            if (_dsPanDrag) {
              _dsPanDrag.scroll.style.cursor = _dsPanning ? 'grab' : '';
              _dsPanDrag = null;
            }
          }

          function _dsFitScreen() {
            const scroll = document.getElementById('ds-canvas-scroll');
            if (!scroll || !_dsJson) return;
            const availW = scroll.clientWidth - 48;
            _dsScale = Math.max(1, Math.min(12, +(availW / (_dsJson.pageWidth || 210)).toFixed(2)));
            _dsRenderCanvas();
            scroll.scrollTop = 0; scroll.scrollLeft = 0;
          }

          function _dsElMdown(elId, bandId, e) {
            if (_dsPanning) return;
            e.stopPropagation();
            const f = _dsFindEl(elId); if (!f) return;
            if (f.el.locked) return;
            if (e.shiftKey) {
              if (_dsSelIds.includes(elId)) _dsSelIds = _dsSelIds.filter(x => x !== elId);
              else _dsSelIds = [..._dsSelIds, elId];
              _dsSelBandId = bandId;
              _dsRenderCanvas(); _dsRenderProps();
              return;
            }
            if (!_dsSelIds.includes(elId)) { _dsSelIds = [elId]; _dsSelBandId = bandId; }
            _dsDrag = {
              type: 'move', sx: e.clientX, sy: e.clientY,
              origins: _dsSelIds.map(id => { const fi = _dsFindEl(id); return fi ? { id, ox: fi.el.x, oy: fi.el.y } : null; }).filter(Boolean)
            };
            _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsRzMdown(elId, bandId, handle, e) {
            e.stopPropagation();
            const f = _dsFindEl(elId); if (!f || f.el.locked) return;
            _dsDrag = { type: 'resize', handle, sx: e.clientX, sy: e.clientY, ox: f.el.x, oy: f.el.y, ow: f.el.w, oh: f.el.h, elId, bandId };
          }

          function _dsBandRz(bandId, e) {
            e.stopPropagation();
            const band = (_dsJson?.bands||[]).find(b => b.id === bandId); if (!band) return;
            _dsDrag = { type: 'band', bandId, sy: e.clientY, oh: band.height };
          }

          function _dsBandClick(bandId, e) {
            if (_dsSelIds.length) { _dsSelIds = []; _dsSelBandId = bandId; _dsRenderCanvas(); _dsRenderProps(); }
            else { _dsSelBandId = bandId; _dsRenderCanvas(); _dsRenderProps(); }
          }

          function _dsBandLabelClick(bandId, e) {
            e.preventDefault();
            e.stopPropagation();
            _dsSelIds = [];
            _dsSelBandId = bandId;
            _dsRenderCanvas();
            _dsRenderProps();
          }

          function _dsPageMdown(e) {
            if (_dsPanning || e.button !== 0) return;
            if (e.target.closest('[id^="dse-"]')) return;
            e.preventDefault();
            const wrap3=document.getElementById('ds-canvas-wrap');
            const rect3=wrap3.getBoundingClientRect();
            _dsDrag = { type:'marquee', sx:e.clientX-rect3.left, sy:e.clientY-rect3.top, ex:e.clientX-rect3.left, ey:e.clientY-rect3.top, additive:e.shiftKey };
            if (!e.shiftKey) { _dsSelIds=[]; _dsRenderCanvas(); _dsRenderProps(); }
          }

          function _dsLayerOrder(dir) {
            if (!_dsSelIds.length || !_dsSelBandId) return;
            const band=(_dsJson?.bands||[]).find(b=>b.id===_dsSelBandId); if(!band) return;
            const els=band.elements, selSet=new Set(_dsSelIds);
            if (!isFinite(dir) && dir>0) { const sel=els.filter(e=>selSet.has(e.id)), rest=els.filter(e=>!selSet.has(e.id)); band.elements=[...rest,...sel]; }
            else if (!isFinite(dir) && dir<0) { const sel=els.filter(e=>selSet.has(e.id)), rest=els.filter(e=>!selSet.has(e.id)); band.elements=[...sel,...rest]; }
            else if (dir===1) { for(let i=els.length-2;i>=0;i--) { if(selSet.has(els[i].id)&&!selSet.has(els[i+1]?.id)) [els[i],els[i+1]]=[els[i+1],els[i]]; } }
            else if (dir===-1) { for(let i=1;i<els.length;i++) { if(selSet.has(els[i].id)&&!selSet.has(els[i-1]?.id)) [els[i],els[i-1]]=[els[i-1],els[i]]; } }
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsBboxRzMdown(bandId, handle, e) {
            e.stopPropagation(); e.preventDefault();
            const band=(_dsJson?.bands||[]).find(b=>b.id===bandId); if(!band) return;
            const selEls3=(band.elements||[]).filter(el=>_dsSelIds.includes(el.id)); if(selEls3.length<2) return;
            const bboxX3=Math.min(...selEls3.map(el=>el.x)), bboxY3=Math.min(...selEls3.map(el=>el.y));
            const bboxW3=Math.max(...selEls3.map(el=>el.x+el.w))-bboxX3;
            const bboxH3=Math.max(...selEls3.map(el=>el.y+el.h))-bboxY3;
            const origins3=selEls3.map(el=>({id:el.id,ox:el.x,oy:el.y,ow:el.w,oh:el.h}));
            _dsDrag={type:'resize-multi',handle,sx:e.clientX,sy:e.clientY,bandId,bboxX:bboxX3,bboxY:bboxY3,bboxW:bboxW3,bboxH:bboxH3,origins:origins3};
          }

          function _dsMmove(e) {
            if (!_dsDrag) return;
            e.preventDefault();
            const rawDx = (e.clientX - _dsDrag.sx) / _dsScale;
            const rawDy = (e.clientY - _dsDrag.sy) / _dsScale;
            const { pageWidth: W = 210, marginLeft: mL = 15, marginRight: mR = 15 } = _dsJson;
            const maxX = W - mL - mR;
            if (_dsDrag.type === 'move') {
              let cdx = rawDx, cdy = rawDy;
              for (const orig of (_dsDrag.origins || [])) {
                const f = _dsFindEl(orig.id); if (!f) continue;
                const maxY = f.band.height - f.el.h;
                cdx = Math.max(-orig.ox, Math.min(maxX - f.el.w - orig.ox, cdx));
                cdy = Math.max(-orig.oy, Math.min(maxY - orig.oy, cdy));
              }
              for (const orig of (_dsDrag.origins || [])) {
                const f = _dsFindEl(orig.id); if (!f) continue;
                f.el.x = +_dsSnapV(orig.ox + cdx).toFixed(1);
                f.el.y = +_dsSnapV(orig.oy + cdy).toFixed(1);
              }
              _dsRenderCanvas(); _dsRenderProps();
            } else if (_dsDrag.type === 'resize') {
              const f = _dsFindEl(_dsDrag.elId); if (!f) return;
              const el = f.el, h = _dsDrag.handle, alt = e.altKey;
              const maxH = f.band.height;
              if (alt) {
                if (h.includes('e') || h.includes('w')) {
                  const dx = h.includes('e') ? rawDx : -rawDx;
                  const nw = +_dsSnapV(Math.max(5, _dsDrag.ow + dx*2)).toFixed(1);
                  const nx = Math.max(0, _dsDrag.ox + _dsDrag.ow/2 - nw/2);
                  el.w = +Math.min(nw, maxX - nx).toFixed(1);
                  el.x = +nx.toFixed(1);
                }
                if (h.includes('s') || h.includes('n')) {
                  const dy = h.includes('s') ? rawDy : -rawDy;
                  const nh = +_dsSnapV(Math.max(2, _dsDrag.oh + dy*2)).toFixed(1);
                  const ny = Math.max(0, _dsDrag.oy + _dsDrag.oh/2 - nh/2);
                  el.h = +Math.min(nh, maxH - ny).toFixed(1);
                  el.y = +ny.toFixed(1);
                }
              } else {
                if (h.includes('e')) el.w = +_dsSnapV(Math.min(maxX - el.x, Math.max(5, _dsDrag.ow + rawDx))).toFixed(1);
                if (h.includes('s')) el.h = +_dsSnapV(Math.min(maxH - el.y, Math.max(2, _dsDrag.oh + rawDy))).toFixed(1);
                if (h.includes('w')) {
                  const nx = _dsSnapV(Math.max(0, Math.min(_dsDrag.ox + _dsDrag.ow - 5, _dsDrag.ox + rawDx)));
                  el.w = +Math.max(5, _dsDrag.ow - (nx - _dsDrag.ox)).toFixed(1);
                  el.x = +nx.toFixed(1);
                }
                if (h.includes('n')) {
                  const ny = _dsSnapV(Math.max(0, Math.min(_dsDrag.oy + _dsDrag.oh - 2, _dsDrag.oy + rawDy)));
                  el.h = +Math.max(2, _dsDrag.oh - (ny - _dsDrag.oy)).toFixed(1);
                  el.y = +ny.toFixed(1);
                }
              }
              _dsRenderCanvas(); _dsRenderProps();
            } else if (_dsDrag.type === 'resize-multi') {
              const { handle:h2, bboxX:bX, bboxY:bY, bboxW:bW3, bboxH:bH3, origins:origs2 } = _dsDrag;
              let nBX=bX, nBY=bY, nBW=bW3, nBH=bH3;
              if (h2.includes('e')) nBW=Math.max(10,bW3+rawDx);
              if (h2.includes('s')) nBH=Math.max(10,bH3+rawDy);
              if (h2.includes('w')) { const nx=Math.max(0,bX+rawDx); nBW=Math.max(10,bW3-(nx-bX)); nBX=bX+bW3-nBW; }
              if (h2.includes('n')) { const ny=Math.max(0,bY+rawDy); nBH=Math.max(10,bH3-(ny-bY)); nBY=bY+bH3-nBH; }
              const scX=nBW/bW3, scY=nBH/bH3;
              for (const orig2 of origs2) {
                const f2=_dsFindEl(orig2.id); if(!f2) continue;
                f2.el.x=+_dsSnapV(nBX+(orig2.ox-bX)*scX).toFixed(1);
                f2.el.y=+_dsSnapV(nBY+(orig2.oy-bY)*scY).toFixed(1);
                f2.el.w=+_dsSnapV(Math.max(2,orig2.ow*scX)).toFixed(1);
                f2.el.h=+_dsSnapV(Math.max(1,orig2.oh*scY)).toFixed(1);
              }
              _dsRenderCanvas(); _dsRenderProps();
            } else if (_dsDrag.type === 'marquee') {
              const wrap2=document.getElementById('ds-canvas-wrap'); if (!wrap2) return;
              const rect2=wrap2.getBoundingClientRect();
              _dsDrag.ex=e.clientX-rect2.left; _dsDrag.ey=e.clientY-rect2.top;
              let mq=document.getElementById('ds-marquee');
              if (!mq) { mq=document.createElement('div'); mq.id='ds-marquee'; mq.style.cssText='position:absolute;pointer-events:none;border:1px dashed #3b82f6;background:rgba(59,130,246,.08);z-index:20;'; wrap2.firstElementChild.appendChild(mq); }
              const mx1=Math.min(_dsDrag.sx,_dsDrag.ex), my1=Math.min(_dsDrag.sy,_dsDrag.ey);
              mq.style.left=mx1+'px'; mq.style.top=my1+'px'; mq.style.width=Math.abs(_dsDrag.ex-_dsDrag.sx)+'px'; mq.style.height=Math.abs(_dsDrag.ey-_dsDrag.sy)+'px';
            } else if (_dsDrag.type === 'band') {
              const band = (_dsJson?.bands||[]).find(b => b.id === _dsDrag.bandId);
              if (band) { band.height = Math.max(5, +(_dsDrag.oh + rawDy).toFixed(1)); _dsRenderCanvas(); }
            }
          }

          function _dsMup() {
            if (_dsDrag?.type === 'marquee') {
              const { sx, sy, ex, ey, additive } = _dsDrag;
              const x1=Math.min(sx,ex), y1=Math.min(sy,ey), x2=Math.max(sx,ex), y2=Math.max(sy,ey);
              document.getElementById('ds-marquee')?.remove();
              _dsDrag = null;
              if (Math.abs(x2-x1) > 3 || Math.abs(y2-y1) > 3) {
                const { marginLeft:mL2=15, marginTop:mT2=15 } = _dsJson;
                const newSel = additive ? [..._dsSelIds] : [];
                let cumY = mT2 * _dsScale;
                for (const band of (_dsJson?.bands||[])) {
                  const bh = band.height * _dsScale;
                  for (const el of (band.elements||[])) {
                    const ex2=(mL2+el.x)*_dsScale, ey2=cumY+el.y*_dsScale, ew=el.w*_dsScale, eh=el.h*_dsScale;
                    if (ex2<x2 && ex2+ew>x1 && ey2<y2 && ey2+eh>y1 && !newSel.includes(el.id)) newSel.push(el.id);
                  }
                  cumY += bh;
                }
                _dsSelIds = newSel;
                if (newSel.length === 1) { const f=_dsFindEl(newSel[0]); if (f) _dsSelBandId=f.band.id; }
              }
              _dsRenderCanvas(); _dsRenderProps(); return;
            }
            if (_dsDrag) { _dsDrag = null; _dsSaveSnap(); }
          }

          function _dsRenderProps() {
            const panel = document.getElementById('ds-props'); if (!panel) return;
            const selId = _dsSelIds[0] || null;
            const activeBand = (_dsJson?.bands || []).find(b => b.id === _dsSelBandId);
            const subtitle = document.getElementById('ds-props-subtitle');
            const safeColor = (v, fallback) => /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? v : fallback;
            const group = (title, content, badge = '') => `<div class="pdfd-prop-group"><div class="pdfd-prop-head"><span>${title}</span>${badge}</div><div class="pdfd-prop-content">${content}</div></div>`;
            const selectedBox = (name, kind, badge, badgeClass = '') => `<div class="pdfd-selected"><div class="pdfd-selected-top"><div><div class="pdfd-selected-name">${name}</div><div class="pdfd-selected-kind">${kind}</div></div><span class="pdfd-badge ${badgeClass}">${badge}</span></div></div>`;
            const numInp = (id, field, label, val, min = 0, step = 0.5) => _dsField(label, _dsInput(`type="number" value="${+(val||0).toFixed(1)}" min="${min}" step="${step}" oninput="_dsEp('${id}','${field}',+this.value)"`));
            const colInp = (id, field, label, val, fallback = '#000000') => _dsField(label, _dsInput(`type="color" value="${safeColor(val, fallback)}" oninput="_dsEp('${id}','${field}',this.value)"`));
            const chkInp = (id, field, label, val) => `<label class="pdfd-toggle-row"><span>${label}</span><input class="pdfd-checkbox" type="checkbox" ${val?'checked':''} onchange="_dsEp('${id}','${field}',this.checked)"></label>`;
            const selInp = (id, field, label, val, opts) => _dsField(label, _dsSelect(`onchange="_dsEp('${id}','${field}',this.value)"`, opts.map(([v,l]) => `<option value="${esc(v)}"${val === v ? ' selected' : ''}>${esc(l)}</option>`).join('')));
            const pageFields = () => group('Page', `<div class="pdfd-field-grid">
              ${_dsField('Width', _dsInput(`type="number" value="${_dsJson.pageWidth || 210}" step="1" oninput="_dsPgProp('pageWidth',+this.value)"`))}
              ${_dsField('Height', _dsInput(`type="number" value="${_dsJson.pageHeight || 297}" step="1" oninput="_dsPgProp('pageHeight',+this.value)"`))}
              ${_dsField('Margin L', _dsInput(`type="number" value="${_dsJson.marginLeft || 0}" step="1" oninput="_dsPgProp('marginLeft',+this.value)"`))}
              ${_dsField('Margin R', _dsInput(`type="number" value="${_dsJson.marginRight || 0}" step="1" oninput="_dsPgProp('marginRight',+this.value)"`))}
              ${_dsField('Margin T', _dsInput(`type="number" value="${_dsJson.marginTop || 0}" step="1" oninput="_dsPgProp('marginTop',+this.value)"`))}
              ${_dsField('Margin B', _dsInput(`type="number" value="${_dsJson.marginBottom || 0}" step="1" oninput="_dsPgProp('marginBottom',+this.value)"`))}
            </div>`, '<span class="pdfd-badge ok">mm</span>');
            const varsPanel = () => {
              const root = _dsRootVarDefs(_dsEditingType);
              const sources = _dsDataSourceDefs(_dsEditingType);
              const rootRows = root.map(v => `<div class="pdfd-row" title="${esc(v.label)}"><span class="pdfd-dot" style="color:var(--info)"></span><span class="pdfd-row-title">{{${esc(v.key)}}}</span><span class="pdfd-row-meta">${esc(v.label).slice(0, 12)}</span></div>`);
              const sourceRows = sources.map(ds => `<div class="pdfd-row" title="${esc(ds.label)}"><span class="pdfd-dot" style="color:var(--warning)"></span><span class="pdfd-row-title">${esc(ds.key)}</span><span class="pdfd-row-meta">${ds.fields.length} field</span></div>`);
              return group('Variabel', [...rootRows, ...sourceRows].join('') || '<div class="pdfd-row"><span class="pdfd-dot"></span><span class="pdfd-row-title">Tidak ada variable</span><span class="pdfd-row-meta">0</span></div>');
            };

            if (!_dsSelIds.length) {
              let html = '';
              if (_dsSelBandId && activeBand) {
                const meta = _dsBandMeta(activeBand.type);
                if (subtitle) subtitle.textContent = `${meta.label} band`;
                html += selectedBox(`${meta.label} band`, meta.hint, activeBand.dataSource || activeBand.type, activeBand.type === 'detail' ? 'warn' : 'ok');
                html += group('Band', `<div class="pdfd-field-grid">
                  ${_dsField('Height', _dsInput(`type="number" value="${activeBand.height}" min="3" step="1" oninput="_dsBandProp('${activeBand.id}','height',+this.value)"`))}
                  ${activeBand.type === 'detail' ? _dsField('Data source', _dsSelect(`onchange="_dsBandProp('${activeBand.id}','dataSource',this.value)"`, _dsDataSourceOptionsHtml(activeBand.dataSource || ''))) : ''}
                </div>
                <div style="margin-top:8px;">
                  <label class="pdfd-toggle-row"><span>Repeat on new page</span><input class="pdfd-checkbox" type="checkbox" ${activeBand.repeatOnNewPage?'checked':''} onchange="_dsBandProp('${activeBand.id}','repeatOnNewPage',this.checked)"></label>
                  <label class="pdfd-toggle-row"><span>Keep row together</span><input class="pdfd-checkbox" type="checkbox" checked disabled></label>
                </div>
                <button class="pdfd-btn danger" style="width:100%;margin-top:10px;" onclick="_dsDeleteBand('${activeBand.id}')">Hapus Band</button>`, `<span class="pdfd-badge" style="background:${meta.color}22;color:${meta.color}">mm</span>`);
              } else {
                if (subtitle) subtitle.textContent = 'Page';
                html += selectedBox('Page setup', 'Ukuran dan margin dokumen', 'Page', 'muted');
              }
              panel.innerHTML = html + pageFields() + varsPanel();
              _dsRenderDesignerChrome();
              return;
            }

            if (_dsSelIds.length > 1) {
              if (subtitle) subtitle.textContent = `${_dsSelIds.length} element selected`;
              let html = selectedBox(`${_dsSelIds.length} elemen terpilih`, 'Multi-selection', 'Multi', 'warn');
              html += group('Align', `<div class="pdfd-align-grid">
                <button class="pdfd-btn" onclick="_dsAlign('left')">Kiri</button>
                <button class="pdfd-btn" onclick="_dsAlign('centerH')">Tgh H</button>
                <button class="pdfd-btn" onclick="_dsAlign('right')">Kanan</button>
                <button class="pdfd-btn" onclick="_dsAlign('top')">Atas</button>
                <button class="pdfd-btn" onclick="_dsAlign('centerV')">Tgh V</button>
                <button class="pdfd-btn" onclick="_dsAlign('bottom')">Bawah</button>
              </div>`);
              html += group('Distribute', `<div class="pdfd-field-grid">
                <button class="pdfd-btn" onclick="_dsDistribute('h')">Horizontal</button>
                <button class="pdfd-btn" onclick="_dsDistribute('v')">Vertikal</button>
              </div>`);
              html += group('Actions', `<div class="pdfd-field-grid">
                <button class="pdfd-btn" onclick="_dsDuplicate()">Duplikasi</button>
                <button class="pdfd-btn" onclick="_dsToggleLock()">Toggle Lock</button>
                <button class="pdfd-btn danger" style="grid-column:1/-1;" onclick="_dsDeleteSel()">Hapus Semua</button>
              </div>`);
              panel.innerHTML = html;
              _dsRenderDesignerChrome();
              return;
            }

            const f = _dsFindEl(selId); if (!f) { panel.innerHTML = ''; _dsRenderDesignerChrome(); return; }
            const el = f.el;
            const elName = el.value ? esc(String(el.value).slice(0, 28)) : el.expression ? '{{' + esc(String(el.expression)) + '}}' : _dsElLabel(el.type);
            if (subtitle) subtitle.textContent = `${_dsElLabel(el.type)} - ${f.band.type}`;
            let html = selectedBox(elName, `${_dsElLabel(el.type)} di band ${f.band.type}`, _dsElLabel(el.type), el.type === 'variable' ? 'warn' : '');
            html += group('Layout', `<div class="pdfd-field-grid">${['x','y','w','h'].map(fd => _dsField(fd.toUpperCase(), _dsInput(`type="number" value="${+(el[fd]||0).toFixed(1)}" step="0.5" oninput="_dsEp('${el.id}','${fd}',+this.value)"`))).join('')}</div>`, '<span class="pdfd-badge ok">mm</span>');
            const fontSel = selInp(el.id, 'fontFamily', 'Font', el.fontFamily || 'helvetica', [['helvetica','Helvetica'],['times','Times'],['courier','Courier'],['plus-jakarta-sans','Plus Jakarta Sans'],['outfit','Outfit'],['fraunces','Fraunces']]);
            const alignSel = selInp(el.id, 'align', 'Align', el.align || 'left', [['left','Kiri'],['center','Tengah'],['right','Kanan']]);
            if (el.type === 'label') {
              html += group('Content', _dsField('Teks', _dsTextarea(`oninput="_dsEp('${el.id}','value',this.value)"`, el.value || ''), true));
              html += group('Typography', `<div class="pdfd-field-grid">${fontSel}${numInp(el.id,'fontSize','Font Size',el.fontSize||9,5,1)}${alignSel}${colInp(el.id,'color','Warna Teks',el.color||'#000000')}</div><div>${chkInp(el.id,'bold','Bold',el.bold)}${chkInp(el.id,'italic','Italic',el.italic)}${chkInp(el.id,'underline','Underline',el.underline)}</div>`);
              html += group('Fill', `<div class="pdfd-field-grid">${colInp(el.id,'bgColor','Background',el.bgColor||'#ffffff','#ffffff')}</div>`);
            } else if (el.type === 'variable') {
              html += group('Binding', _dsField('Expression', _dsSelect(`onchange="_dsEp('${el.id}','expression',this.value)"`, _dsVarOptions(el.expression, f.band)), true));
              html += group('Typography', `<div class="pdfd-field-grid">${fontSel}${numInp(el.id,'fontSize','Font Size',el.fontSize||9,5,1)}${alignSel}${colInp(el.id,'color','Warna Teks',el.color||'#333333','#333333')}</div><div>${chkInp(el.id,'bold','Bold',el.bold)}${chkInp(el.id,'italic','Italic',el.italic)}</div>`);
              html += group('Fill', `<div class="pdfd-field-grid">${colInp(el.id,'bgColor','Background',el.bgColor||'#ffffff','#ffffff')}</div>`);
            } else if (el.type === 'line') {
              html += group('Stroke', `<div class="pdfd-field-grid">${numInp(el.id,'thickness','Ketebalan',el.thickness||0.3,0.1,0.1)}${colInp(el.id,'color','Warna',el.color||'#000000')}</div><div>${chkInp(el.id,'horizontal','Horizontal',el.horizontal!==false)}</div>`);
            } else if (el.type === 'rectangle') {
              html += group('Style', `<div class="pdfd-field-grid">${colInp(el.id,'fillColor','Warna Isi',el.fillColor||'#f5f5f5','#f5f5f5')}${colInp(el.id,'borderColor','Warna Border',el.borderColor||'#cccccc','#cccccc')}${numInp(el.id,'borderWidth','Border',el.borderWidth||0,0,0.1)}</div>`);
            } else if (el.type === 'image') {
              html += group('Image', `${_dsField('URL / Base64', _dsTextarea(`placeholder="data:image/... atau URL" oninput="_dsEp('${el.id}','src',this.value)"`, el.src || ''), true)}<button class="pdfd-btn" style="width:100%;" onclick="_dsImgUp('${el.id}')">Upload dari File</button>`);
            } else if (el.type === 'qr') {
              html += group('QR Source', _dsField('Expression', _dsSelect(`onchange="_dsEp('${el.id}','expression',this.value)"`, _dsVarOptions(el.expression, f.band)), true));
            }
            const idx = (f.band.elements || []).findIndex(x => x.id === el.id);
            html += group('Layer', `<div class="pdfd-field-grid">
              <button class="pdfd-btn" onclick="_dsLayerMove('${f.band.id}',${idx},1)">Naik</button>
              <button class="pdfd-btn" onclick="_dsLayerMove('${f.band.id}',${idx},-1)">Turun</button>
              <button class="pdfd-btn" onclick="_dsDuplicate()">Duplikasi</button>
              <button class="pdfd-btn" onclick="_dsToggleLock()">Toggle Lock</button>
              <button class="pdfd-btn danger" style="grid-column:1/-1;" onclick="_dsDeleteSel()">Hapus Elemen</button>
            </div>`);
            panel.innerHTML = html;
            _dsRenderDesignerChrome();
          }

          function _dsEp(elId, field, val) {
            const f = _dsFindEl(elId); if (!f) return;
            const numFields = ['fontSize','borderWidth','thickness','x','y','w','h'];
            f.el[field] = numFields.includes(field) ? +val : val;
            _dsRenderCanvas();
            _dsQueueSnap();
          }

          function _dsBandProp(bandId, field, val) {
            const band = (_dsJson?.bands||[]).find(b => b.id === bandId); if (!band) return;
            band[field] = field === 'height' ? +val : val;
            _dsRenderCanvas();
            _dsQueueSnap();
          }

          function _dsPgProp(field, val) { if (_dsJson) { _dsJson[field] = +val; _dsRenderCanvas(); _dsQueueSnap(); } }

          function _dsZoomAdj(delta) {
            _dsScale = Math.max(1, Math.min(12, +(_dsScale + delta).toFixed(2)));
            _dsRenderCanvas();
          }

          function _dsAddEl(type) {
            const bandId = _dsSelBandId || _dsJson?.bands?.[0]?.id;
            if (!bandId) { toast('Pilih band terlebih dahulu', 'error'); return; }
            const band = (_dsJson?.bands||[]).find(b => b.id === bandId); if (!band) return;
            const el = { id: _dsNewId(), type, x: 5, y: 5 };
            if (type === 'label')      { el.w = 60; el.h = 6; el.value = 'Teks'; el.fontSize = 10; el.color = '#000000'; el.align = 'left'; }
            else if (type === 'variable')  { el.w = 60; el.h = 6; el.expression = _dsDefaultExpressionForBand(band); el.fontSize = 9; el.color = '#333333'; el.align = 'left'; }
            else if (type === 'line')    { el.w = 80; el.h = 1; el.thickness = 0.3; el.color = '#cccccc'; el.horizontal = true; }
            else if (type === 'rectangle') { el.w = 60; el.h = 10; el.fillColor = '#f5f5f5'; el.borderColor = '#cccccc'; el.borderWidth = 0.3; }
            else if (type === 'image')   { el.w = 30; el.h = 20; el.src = ''; }
            else if (type === 'qr')    { el.w = 20; el.h = 20; el.expression = 'qr_dataurl'; }
            if (!band.elements) band.elements = [];
            band.elements.push(el);
            _dsSelIds = [el.id]; _dsSelBandId = bandId;
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsAddBand() {
            const type = prompt('Tipe band (header/detail/footer):', 'detail');
            if (!type) return;
            const ds = type === 'detail' ? (prompt('Data source (kosong untuk none):', _dsDefaultDataSource(_dsEditingType)) || '') : '';
            const band = { id: _dsNewId(), type, height: type === 'detail' ? 8 : 20, elements: [] };
            if (ds) band.dataSource = ds;
            if (!_dsJson.bands) _dsJson.bands = [];
            _dsJson.bands.push(band);
            _dsSelBandId = band.id; _dsSelIds = [];
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsDeleteBand(bandId) {
            showConfirm('Hapus band?', 'Band ini beserta semua elemennya akan dihapus.', () => {
              _dsJson.bands = (_dsJson.bands||[]).filter(b => b.id !== bandId);
              _dsSelBandId = _dsJson.bands[0]?.id || null; _dsSelIds = [];
              _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
            });
          }

          function _dsDeleteSel() {
            if (!_dsSelIds.length) return;
            for (const id of _dsSelIds) {
              for (const band of (_dsJson?.bands||[])) {
                const idx = (band.elements||[]).findIndex(e => e.id === id);
                if (idx >= 0) { band.elements.splice(idx, 1); break; }
              }
            }
            _dsSelIds = []; _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsImgUp(elId) {
            const inp = document.createElement('input');
            inp.type = 'file'; inp.accept = 'image/*';
            inp.onchange = () => {
              const file = inp.files[0]; if (!file) return;
              const reader = new FileReader();
              reader.onload = e => { _dsEp(elId, 'src', e.target.result); _dsRenderCanvas(); _dsRenderProps(); };
              reader.readAsDataURL(file);
            };
            inp.click();
          }

          function _dsExportJson() {
            if (!_dsJson) return;
            const blob = new Blob([JSON.stringify(_dsJson, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'design-' + (_dsEditingType || 'template') + '.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          }

          function _dsImportJson() {
            const inp = document.createElement('input');
            inp.type = 'file'; inp.accept = '.json,application/json';
            inp.onchange = () => {
              const file = inp.files[0]; if (!file) return;
              const reader = new FileReader();
              reader.onload = e => {
                try {
                  const parsed = JSON.parse(e.target.result);
                  if (!parsed.bands || !Array.isArray(parsed.bands)) { toast('Format JSON tidak valid', 'error'); return; }
                  _dsJson = parsed;
                  _dsSelIds = []; _dsSelBandId = _dsJson.bands?.[0]?.id || null;
                  _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
                  toast('JSON berhasil diimpor');
                } catch (err) { toast('Gagal parse JSON: ' + err.message, 'error'); }
              };
              reader.readAsText(file);
            };
            inp.click();
          }

          function _dsAlign(dir) {
            const els = _dsSelIds.map(id => _dsFindEl(id)).filter(Boolean).map(f => f.el);
            if (els.length < 2) return;
            if (dir === 'left')    { const v = Math.min(...els.map(e => e.x));       els.forEach(e => e.x = v); }
            if (dir === 'right')   { const v = Math.max(...els.map(e => e.x + e.w)); els.forEach(e => e.x = +(v - e.w).toFixed(1)); }
            if (dir === 'centerH') { const v = (Math.min(...els.map(e => e.x)) + Math.max(...els.map(e => e.x + e.w))) / 2; els.forEach(e => e.x = +(v - e.w / 2).toFixed(1)); }
            if (dir === 'top')     { const v = Math.min(...els.map(e => e.y));       els.forEach(e => e.y = v); }
            if (dir === 'bottom')  { const v = Math.max(...els.map(e => e.y + e.h)); els.forEach(e => e.y = +(v - e.h).toFixed(1)); }
            if (dir === 'centerV') { const v = (Math.min(...els.map(e => e.y)) + Math.max(...els.map(e => e.y + e.h))) / 2; els.forEach(e => e.y = +(v - e.h / 2).toFixed(1)); }
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsDistribute(axis) {
            const founds = _dsSelIds.map(id => _dsFindEl(id)).filter(Boolean);
            if (founds.length < 3) { toast('Pilih minimal 3 elemen untuk distribute', 'error'); return; }
            if (axis === 'h') {
              founds.sort((a, b) => (a.el.x + a.el.w / 2) - (b.el.x + b.el.w / 2));
              const lc = founds[0].el.x + founds[0].el.w / 2;
              const rc = founds[founds.length-1].el.x + founds[founds.length-1].el.w / 2;
              const step = (rc - lc) / (founds.length - 1);
              founds.forEach((f, i) => f.el.x = +(lc + i * step - f.el.w / 2).toFixed(1));
            } else {
              founds.sort((a, b) => (a.el.y + a.el.h / 2) - (b.el.y + b.el.h / 2));
              const tc = founds[0].el.y + founds[0].el.h / 2;
              const bc = founds[founds.length-1].el.y + founds[founds.length-1].el.h / 2;
              const step = (bc - tc) / (founds.length - 1);
              founds.forEach((f, i) => f.el.y = +(tc + i * step - f.el.h / 2).toFixed(1));
            }
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsToggleLock() {
            for (const id of _dsSelIds) {
              const f = _dsFindEl(id); if (!f) continue;
              f.el.locked = !f.el.locked;
            }
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsDuplicate() {
            if (!_dsSelIds.length) return;
            const newIds = [];
            for (const id of _dsSelIds) {
              const f = _dsFindEl(id); if (!f) continue;
              const clone = JSON.parse(JSON.stringify(f.el));
              clone.id = _dsNewId();
              clone.x = +(clone.x + 2).toFixed(1);
              clone.y = +(clone.y + 2).toFixed(1);
              if (!f.band.elements) f.band.elements = [];
              f.band.elements.push(clone);
              newIds.push(clone.id);
            }
            _dsSelIds = newIds;
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsToggleSnap() {
            _dsSnapOn = !_dsSnapOn;
            _dsRenderDesignerChrome();
          }

          function _dsLayerClick(elId, bandId, e) {
            if (e.shiftKey) {
              if (_dsSelIds.includes(elId)) _dsSelIds = _dsSelIds.filter(x => x !== elId);
              else _dsSelIds = [..._dsSelIds, elId];
            } else {
              _dsSelIds = [elId];
            }
            _dsSelBandId = bandId;
            _dsRenderCanvas(); _dsRenderProps();
          }

          function _dsLayerMove(bandId, idx, dir) {
            const band = (_dsJson?.bands||[]).find(b => b.id === bandId); if (!band) return;
            const els = band.elements;
            const newIdx = idx + dir;
            if (newIdx < 0 || newIdx >= els.length) return;
            [els[idx], els[newIdx]] = [els[newIdx], els[idx]];
            _dsSaveSnap(); _dsRenderCanvas(); _dsRenderProps();
          }

          async function _dsSave() {
            const name = document.getElementById('ds-name-inp')?.value.trim();
            if (!name) { toast('Nama template wajib diisi', 'error'); return; }
            try {
              if (_dsEditingId) {
                await api('PUT', '/pdf-templates/' + _dsEditingId, { name, design_json: _dsJson });
                toast('Template disimpan');
              } else {
                const t = await api('POST', '/pdf-templates', { name, html: '', css: '', design_json: _dsJson, type: _dsEditingType });
                _dsEditingId = t.id;
                toast('Template dibuat');
              }
              _tplList = await api('GET', '/pdf-templates');
              rPdfTemplateList();
            } catch (e) { toast('Gagal simpan: ' + e.message, 'error'); }
          }

          async function _dsPreview() {
            if (!_dsJson) return;
            const sample = JSON.parse(JSON.stringify(_TPL_SAMPLE_DATA[_dsEditingType] || {}));
            if (sample.qr_url) { try { sample.qr_dataurl = await _qrToDataUrl(sample.qr_url); } catch (_) {} }
            let blobUrl;
            try { blobUrl = await renderDesignToPdf(_dsJson, sample, null, { preview: true }); }
            catch (e) { toast('Preview gagal: ' + e.message, 'error'); return; }
            const filename = 'preview-' + _dsEditingType + '-' + Date.now() + '.pdf';
            const modal = document.createElement('div');
            modal.id = 'ds-preview-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:9300;background:rgba(0,0,0,.75);display:flex;flex-direction:column;';
            modal.innerHTML = `
              <div style="display:flex;align-items:center;gap:10px;padding:8px 14px;background:var(--bg2);flex-shrink:0;">
                <span style="font-size:13px;font-weight:600;">Preview PDF</span>
                <div style="flex:1;"></div>
                <a href="${blobUrl}" download="${filename}" class="btn btn-sm btn-ghost">Download</a>
                <button id="ds-preview-close" class="btn btn-sm btn-ghost">Tutup</button>
              </div>
              <iframe src="${blobUrl}" style="flex:1;border:none;width:100%;"></iframe>`;
            document.body.appendChild(modal);
            document.getElementById('ds-preview-close').addEventListener('click', () => {
              URL.revokeObjectURL(blobUrl);
              modal.remove();
            });
          }
          // ─── END VISUAL DESIGNER ──────────────────────────────────────────────────────

          // ─── END TEMPLATE MODULE ──────────────────────────────────────────────────────
