          async function loadProducts() {
            try {
              const d = await api('GET', '/products');
              PRODUCTS = d || [];
            } catch { }
          }

          let _prodView = 'list',
            _prodQ = '',
            _prodKat = '';
          function setProdView(v) {
            _prodView = v;
            const gBtn = document.getElementById('prod-view-grid');
            const lBtn = document.getElementById('prod-view-list');
            gBtn?.classList.toggle('on', v === 'grid');
            lBtn?.classList.toggle('on', v === 'list');
            rProd();
          }
          function setProdKat(btn, kat) {
            _prodKat = kat || '';
            document.querySelectorAll('.prod-fchip').forEach(b => b.classList.remove('on'));
            btn?.classList.add('on');
            rProd();
          }

          function _legacyRProd() {
            const cont = document.getElementById('prod-cont');
            const q = (_prodQ || '').trim();
            const sm = (typeof smartMatch === 'function') ? smartMatch : ((t, k) => String(t || '').toLowerCase().includes(String(k || '').toLowerCase()));
            const list = q
              ? PRODUCTS.filter((p) => (p.nama && sm(p.nama, q)) || (p.kode_produk && sm(p.kode_produk, q)) || (p.kategori && sm(p.kategori, q)))
              : PRODUCTS;
            const countEl = document.getElementById('prod-count');
            if (countEl)
              countEl.textContent =
                q && list.length !== PRODUCTS.length
                  ? list.length + '/' + PRODUCTS.length + ' produk'
                  : list.length + ' produk';
            if (!list.length) {
              cont.innerHTML = q
                ? `<div class="empty"><p style="font-size:12px">Tidak ada produk yang cocok dengan "<b>${esc(q)}</b>".</p></div>`
                : '<div class="empty"><p style="font-size:12px">Belum ada produk. Hitung di Calculator lalu klik "→ Produk".</p></div>';
              return;
            }
            if (_prodView === 'list') {
              cont.innerHTML = `<div class="card stagger"><div class="tw"><table>
      <thead><tr>
        <th style="width:34px">#</th>
        <th>Nama Produk</th>
        <th>Dimensi</th>
        <th class="tdr">HPP</th>
        <th class="tdr">Harga Jual</th>
        <th style="text-align:center">Jml Bahan</th>
        <th>Tanggal</th>
        <th style="width:20px"></th>
      </tr></thead>
      <tbody>${list
                  .map((p, i) => {
                    const dim = p.lebar && p.tinggi ? `${p.lebar}×${p.tinggi} m` : '—';
                    const tgl = new Date(p.updated_at || p.created_at).toLocaleDateString(
                      'id-ID',
                    );
                    return `<tr style="cursor:pointer" onclick="openProdDetail('${p.id}')">
          <td style="color:var(--text3)">${i + 1}</td>
          <td class="tdn">${esc(p.nama)}</td>
          <td style="color:var(--text3);font-size:11.5px">${dim}</td>
          <td class="tdr">${idrN(p.hpp)}</td>
          <td class="tdr" style="color:var(--accent2)">${idrN(p.harga_jual)}</td>
          <td style="text-align:center;color:var(--text2)">${(p.items || []).length}</td>
          <td style="color:var(--text3);font-size:11.5px">${tgl}</td>
          <td><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="color:var(--text3)"><path d="m9 18 6-6-6-6"/></svg></td>
        </tr>`;
                  })
                  .join('')}</tbody>
    </table></div></div>`;
            } else {
              cont.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:13px">${list
                .map((p) => {
                  const dim =
                    p.lebar && p.tinggi ? `${p.lebar}×${p.tinggi} m` : '—';
                  const tgl = new Date(
                    p.updated_at || p.created_at,
                  ).toLocaleDateString('id-ID');
                  return `<div class="card" style="cursor:pointer" onclick="openProdDetail('${p.id}')">
        <div style="font-size:13px;font-weight:700;line-height:1.4;margin-bottom:4px">${esc(p.nama)}</div>
        <div style="display:flex;gap:5px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
          ${p.kategori ? `<span style="font-size:9.5px;font-weight:600;color:var(--text3);background:var(--card2);padding:2px 7px;border-radius:10px">${esc(p.kategori)}</span>` : ''}
          <span style="font-size:10.5px;color:var(--text3)">${dim} · ${(p.items || []).filter(r => r.nama).length} bahan · ${tgl}</span>
        </div>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px">
          <div style="background:var(--card2);border-radius: var(--r-sm);padding:10px">
            <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">HPP</div>
            <div style="font-size:14px;font-weight:800">${idr(p.hpp)}</div>
          </div>
          <div style="background:var(--card2);border-radius: var(--r-sm);padding:10px">
            <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Harga Jual</div>
            <div style="font-size:14px;font-weight:800;color:var(--accent2)">${idr(p.harga_jual)}</div>
          </div>
        </div>
      </div>`;
                })
                .join('')}</div>`;
            }
          }

          // ── EXPORT PDF PRODUK ──
          function _prodMargin(p) {
            const hpp = Number(p?.hpp || 0);
            const hj = Number(p?.harga_jual || 0);
            return hpp > 0 && hj > hpp ? ((hj - hpp) / hj) * 100 : null;
          }
          function _prodMarginClass(margin) {
            if (margin === null) return 'prod-margin-low';
            return margin >= 30 ? 'prod-margin-ok' : margin >= 20 ? 'prod-margin-warn' : 'prod-margin-low';
          }
          function _prodMarginColor(margin) {
            if (margin === null) return 'var(--text3)';
            return margin >= 30 ? 'var(--success-bright)' : margin >= 20 ? 'var(--warning)' : 'var(--danger-soft)';
          }
          function _prodDim(p) {
            return p?.lebar && p?.tinggi ? `${p.lebar}x${p.tinggi} m` : '-';
          }
          function _prodAvgMarginStr(list) {
            const margins = list.map(_prodMargin).filter(m => m !== null);
            if (!margins.length) return '';
            const avg = Math.round(margins.reduce((a, b) => a + b, 0) / margins.length);
            return `Avg margin ${avg}%`;
          }
          function rProdSummary() {
            const el = document.getElementById('prod-summary');
            if (!el) return;
            const total = PRODUCTS.length;
            const shopCount = PRODUCTS.filter(p => p.shop_enabled).length;
            const simCount = PRODUCTS.filter(p => p.public_enabled).length;
            const margins = PRODUCTS.map(_prodMargin).filter(m => m !== null);
            const avgMargin = margins.length ? Math.round(margins.reduce((a, b) => a + b, 0) / margins.length) : 0;
            const kats = [...new Set(PRODUCTS.map(p => p.kategori).filter(Boolean))];

            const chips = [];
            chips.push(`<div class="prod-sum-chip">
      <div class="prod-sum-label">Total Produk</div>
      <div class="prod-sum-val">${total}</div>
      <div class="prod-sum-sub">di katalog</div>
    </div>`);
            if (shopCount > 0) chips.push(`<div class="prod-sum-chip">
      <div class="prod-sum-label">Aktif di Shop</div>
      <div class="prod-sum-val" style="color:var(--success-bright)">${shopCount}</div>
      <div class="prod-sum-sub">${simCount} di simulator</div>
    </div>`);
            if (avgMargin > 0) chips.push(`<div class="prod-sum-chip">
      <div class="prod-sum-label">Avg Margin</div>
      <div class="prod-sum-val" style="color:var(--info)">${avgMargin}%</div>
      <div class="prod-sum-sub">dari produk bermargin</div>
    </div>`);
            chips.push(`<div class="prod-sum-chip">
      <div class="prod-sum-label">Kategori</div>
      <div class="prod-sum-val">${kats.length}</div>
      <div class="prod-sum-sub">jenis produk</div>
    </div>`);
            el.innerHTML = chips.join('');
          }
          function rProdFilterChips() {
            const el = document.getElementById('prod-kat-chips');
            if (!el) return;
            const kats = [...new Set(PRODUCTS.map(p => p.kategori).filter(Boolean))].sort();
            let html = `<button class="prod-fchip${_prodKat === '' ? ' on' : ''}" onclick="setProdKat(this,'')">Semua<span class="prod-fchip-count">${PRODUCTS.length}</span></button>`;
            kats.forEach(k => {
              const cnt = PRODUCTS.filter(p => p.kategori === k).length;
              html += `<button class="prod-fchip${_prodKat === k ? ' on' : ''}" data-kat="${esc(k)}" onclick="setProdKat(this,this.dataset.kat)">${esc(k)}<span class="prod-fchip-count">${cnt}</span></button>`;
            });
            el.innerHTML = html;
          }
          function rProd() {
            rProdSummary();
            rProdFilterChips();
            const cont = document.getElementById('prod-cont');
            if (!cont) return;
            const q = (_prodQ || '').trim();
            const sm = (typeof smartMatch === 'function') ? smartMatch : ((t, k) => String(t || '').toLowerCase().includes(String(k || '').toLowerCase()));
            let list = _prodKat ? PRODUCTS.filter(p => p.kategori === _prodKat) : [...PRODUCTS];
            if (q) {
              list = list.filter(p =>
                (p.nama && sm(p.nama, q)) ||
                (p.kode_produk && sm(p.kode_produk, q)) ||
                (p.kategori && sm(p.kategori, q))
              );
            }
            if (!list.length) {
              cont.innerHTML = q || _prodKat
                ? '<div class="empty"><p style="font-size:12px">Tidak ada produk yang cocok.</p></div>'
                : '<div class="empty"><p style="font-size:12px">Belum ada produk. Hitung di Calculator lalu klik "Simpan Produk".</p></div>';
              return;
            }
            // Di HP tabel list overflow horizontal → paksa grid (kartu) yang sudah
            // mobile-friendly. Toggle view disembunyikan via CSS di <768px.
            const _prodMobile = !!(window.matchMedia && window.matchMedia('(max-width: 767.98px)').matches);
            const _effView = _prodMobile ? 'grid' : _prodView;
            if (_effView === 'list') {
              cont.innerHTML = `<div class="card stagger">
    <div style="padding:9px 16px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:12px">
      <span>${list.length} produk</span>
      <span style="color:var(--success-bright);font-weight:700">${_prodAvgMarginStr(list)}</span>
    </div>
    <div class="tw"><table>
      <thead><tr>
        <th style="width:34px">#</th>
        <th>Nama Produk</th>
        <th>Kode</th>
        <th>Kategori</th>
        <th>Dimensi</th>
        <th class="tdr">HPP</th>
        <th class="tdr">Harga Jual</th>
        <th style="text-align:center">Margin</th>
        <th style="text-align:center">Status</th>
        <th style="width:20px"></th>
      </tr></thead>
      <tbody>${list.map((p, i) => {
        const margin = _prodMargin(p);
        const mpill = margin !== null
          ? `<span class="prod-margin-pill ${_prodMarginClass(margin)}">${margin.toFixed(0)}%</span>`
          : '<span style="color:var(--text3)">-</span>';
        const jasaBadgeList = p.is_service
          ? `<span class="prod-badge" style="background:${p.service_type === 'vendor' ? 'rgba(59,130,246,.15)' : 'rgba(16,185,129,.12)'};color:${p.service_type === 'vendor' ? 'var(--blue)' : 'var(--green)'}">${p.service_type === 'vendor' ? 'Jasa Vendor' : 'Jasa'}</span>`
          : '';
        const badges = [
          jasaBadgeList,
          p.shop_enabled ? '<span class="prod-badge prod-badge-shop">Shop</span>' : '',
          p.public_enabled ? '<span class="prod-badge prod-badge-sim">Simulator</span>' : '',
        ].filter(Boolean).join(' ') || '<span style="color:var(--text3)">-</span>';
        return `<tr style="cursor:pointer" onclick="openProdDetail('${p.id}')">
          <td style="font-size:10px;color:var(--text3);text-align:center">${i + 1}</td>
          <td class="tdn">${esc(p.nama)}</td>
          <td style="font-size:11px;color:var(--text3);font-family:monospace">${p.kode_produk ? esc(p.kode_produk) : '-'}</td>
          <td>${p.kategori ? `<span class="prod-badge prod-badge-kat">${esc(p.kategori)}</span>` : '<span style="color:var(--text3)">-</span>'}</td>
          <td style="color:var(--text3);font-size:11.5px">${_prodDim(p)}</td>
          <td class="tdr">${idrN(p.hpp)}</td>
          <td class="tdr" style="color:var(--accent2);font-weight:600">${idrN(p.harga_jual)}</td>
          <td style="text-align:center">${mpill}</td>
          <td style="text-align:center">${badges}</td>
          <td><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="color:var(--text3)"><path d="m9 18 6-6-6-6"/></svg></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div></div>`;
            } else {
              cont.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${list.map((p) => {
                const margin = _prodMargin(p);
                const mcolor = _prodMarginColor(margin);
                const mbarpct = margin !== null ? Math.min(margin, 60) / 60 * 100 : 0;
                const shopBadge = p.shop_enabled ? '<span class="prod-badge prod-badge-shop">Shop</span>' : '';
                const simBadge = p.public_enabled ? '<span class="prod-badge prod-badge-sim">Simulator</span>' : '';
                const katBadge = p.kategori ? `<span class="prod-badge prod-badge-kat">${esc(p.kategori)}</span>` : '';
                const jasaBadge = p.is_service ? `<span class="prod-badge" style="background:${p.service_type === 'vendor' ? 'rgba(59,130,246,.15)' : 'rgba(16,185,129,.12)'};color:${p.service_type === 'vendor' ? 'var(--blue)' : 'var(--green)'}">${p.service_type === 'vendor' ? 'Jasa Vendor' : 'Jasa'}</span>` : '';
                return `<div class="prod-card" onclick="openProdDetail('${p.id}')">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:10px">
          <div style="font-size:13px;font-weight:700;line-height:1.4;flex:1">${esc(p.nama)}</div>
          ${p.kode_produk ? `<span class="prod-card-kode">${esc(p.kode_produk)}</span>` : ''}
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
          ${katBadge}${jasaBadge}${shopBadge}${simBadge}
          <span style="font-size:10px;color:var(--text3)">${_prodDim(p)} / ${(p.items || []).filter(r => r.nama).length} bahan</span>
        </div>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-bottom:10px">
          <div class="prod-price-chip">
            <div class="prod-price-label">HPP</div>
            <div class="prod-price-val">${idr(p.hpp)}</div>
          </div>
          <div class="prod-price-chip">
            <div class="prod-price-label">Harga Jual</div>
            <div class="prod-price-val" style="color:var(--accent2)">${idr(p.harga_jual)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:10px;color:var(--text3);flex-shrink:0">Margin</span>
          <div class="prod-margin-bar-wrap"><div class="prod-margin-bar" style="width:${mbarpct.toFixed(0)}%;background:${mcolor}"></div></div>
          <span style="font-size:11px;font-weight:700;color:${mcolor};flex-shrink:0;min-width:34px;text-align:right">${margin !== null ? margin.toFixed(0) + '%' : '-'}</span>
        </div>
        <div class="prod-card-acts" onclick="event.stopPropagation()">
          <button class="prod-card-act" onclick="duplikatProd('${p.id}')">Duplikat</button>
          <button class="prod-card-act" onclick="editProdInCalc('${p.id}')">Edit Bahan</button>
          <button class="prod-card-act prod-card-act-primary" onclick="openProdDetail('${p.id}')">Detail</button>
        </div>
      </div>`;
              }).join('')}</div>`;
            }
          }
          async function exportProdExcel() {
            if (!PRODUCTS.length) { toast('Tidak ada produk', 'error'); return; }
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
            const rows = PRODUCTS.map(p => {
              const margin = _prodMargin(p);
              return {
                'Nama Produk': p.nama || '',
                'Kode': p.kode_produk || '',
                'Kategori': p.kategori || '',
                'Dimensi': _prodDim(p),
                'HPP': p.hpp || 0,
                'Harga Jual': p.harga_jual || 0,
                'Margin': margin !== null ? margin.toFixed(1) + '%' : '-',
                'Shop': p.shop_enabled ? 'Ya' : 'Tidak',
                'Simulator': p.public_enabled ? 'Ya' : 'Tidak',
                'Jumlah Bahan': (p.items || []).length,
              };
            });
            const ws = XLSX.utils.json_to_sheet(rows);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Produk');
            XLSX.writeFile(wb, `lacos-produk-${new Date().toISOString().slice(0, 10)}.xlsx`);
          }

          async function exportProdPDF(id) {
            const p = PRODUCTS.find((x) => x.id === id);
            if (!p) return;
            const _m = (n) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
            const hjRow = (m) => { const hpp = p.hpp || 0; return m < 100 ? Math.ceil(hpp / (1 - m / 100)) : hpp; };
            const m1h = hjRow(cfg.m1), m2h = hjRow(cfg.m2), m3h = hjRow(cfg.m3);
            const hj = p.harga_jual || 0;
            const isM1 = Math.abs(hj - m1h) <= 1;
            const isM2 = Math.abs(hj - m2h) <= 1;
            const isM3 = Math.abs(hj - m3h) <= 1;
            const isKustom = !isM1 && !isM2 && !isM3;
            const hpp = p.hpp || 0;
            const marginAktual = hpp > 0 && hj > hpp ? Math.round(((hj - hpp) / hj) * 100) : null;
            const totalCostProp = (p.items || []).reduce((s, r) => s + (r.snap_prop || 0), 0);
            const totalCostBeli = (p.items || []).reduce((s, r) => s + (r.snap_beli || 0), 0);
            const data = {
              produk_nama: p.nama || '',
              tanggal_cetak: new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
              dimensi: p.lebar && p.tinggi ? `${p.lebar} × ${p.tinggi} m` : null,
              jumlah_pcs: p.jumlah_pcs || 1,
              hpp: _m(p.hpp),
              harga_jual: _m(p.harga_jual),
              margin_aktual_str: marginAktual !== null ? `${marginAktual}% margin` : '',
              is_kustom: isKustom,
              margin_rows: [
                { label: 'Margin #1', persen: cfg.m1 + '%', harga: _m(m1h), aktif: isM1 },
                { label: 'Margin #2', persen: cfg.m2 + '%', harga: _m(m2h), aktif: isM2 },
                { label: 'Margin #3', persen: cfg.m3 + '%', harga: _m(m3h), aktif: isM3 },
              ],
              bahan_rows: _pdfBahanRows(p.items, _m),
              total_cost_prop: _m(totalCostProp),
              total_cost_beli: _m(totalCostBeli),
            };
            const fname = (p.nama || 'produk').replace(/[^a-zA-Z0-9]/g, '-').replace(/-+/g, '-') + '-laporan.pdf';
            await _exportProdPDFLegacy(id);
          }
          async function _exportProdPDFLegacy(id) {
            const p = PRODUCTS.find((x) => x.id === id);
            if (!p) return;
            await AppModuleLoader.ensureJsPdfWithAutoTable();
            const jsPDF = window.jspdf ? window.jspdf.jsPDF : window.jsPDF;
            if (!jsPDF) { toast('Gagal memuat library PDF', 'error'); return; }
            if (jsPDF.API && typeof jsPDF.API.autoTable === 'function' && typeof jsPDF.prototype.autoTable !== 'function') {
              jsPDF.prototype.autoTable = jsPDF.API.autoTable;
            }
            const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
            if (typeof doc.autoTable !== 'function' && jsPDF.API && typeof jsPDF.API.autoTable === 'function') {
              doc.autoTable = jsPDF.API.autoTable;
            }
            const W = doc.internal.pageSize.getWidth();
            const H = doc.internal.pageSize.getHeight();
            const _m = (n) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
            const hjRow = (m) => { const hpp = p.hpp || 0; return m < 100 ? Math.ceil(hpp / (1 - m / 100)) : hpp; };
            const tglStr = new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

            // Page 1 Header Banner (Red Accent)
            doc.setFillColor(192, 36, 40); // #c02428
            doc.rect(0, 0, W, 26, 'F');

            doc.setFontSize(8);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(255, 255, 255);
            doc.text('LAPORAN PRODUK', 14, 8);

            doc.setFontSize(14);
            doc.setFont('helvetica', 'bold');
            doc.text(doc.splitTextToSize(p.nama || '', 130), 14, 15);

            doc.setFontSize(8);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(220, 220, 220);
            doc.text(`Dicetak: ${tglStr}`, 14, 22);

            doc.setFontSize(16);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(255, 255, 255);
            doc.text('LACOS', W - 14, 13, { align: 'right' });
            doc.setFontSize(8);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(230, 230, 230);
            doc.text('DATABASE APP', W - 14, 18, { align: 'right' });

            let y = 32;

            // Stat Summary Row
            const dim = p.lebar && p.tinggi ? `${p.lebar} × ${p.tinggi} m` : '—';
            doc.autoTable({
              startY: y,
              head: [['HPP / PCS', 'HARGA JUAL / PCS', 'DIMENSI / QTY']],
              body: [
                [_m(p.hpp), _m(p.harga_jual), `${dim} (${p.jumlah_pcs || 1} pcs)`],
              ],
              theme: 'plain',
              headStyles: { fillColor: [245, 245, 245], textColor: [120, 120, 120], fontSize: 8, fontStyle: 'bold' },
              bodyStyles: { fontSize: 11, fontStyle: 'bold', textColor: [17, 17, 17] },
              margin: { left: 14, right: 14 },
            });
            y = doc.lastAutoTable.finalY + 6;

            // Margin References
            const m1h = hjRow(cfg.m1), m2h = hjRow(cfg.m2), m3h = hjRow(cfg.m3);
            doc.autoTable({
              startY: y,
              head: [[`Margin #1 (${cfg.m1}%)`, `Margin #2 (${cfg.m2}%)`, `Margin #3 (${cfg.m3}%)`]],
              body: [[_m(m1h), _m(m2h), _m(m3h)]],
              theme: 'grid',
              headStyles: { fillColor: [248, 248, 248], textColor: [120, 120, 120], fontSize: 8 },
              bodyStyles: { fontSize: 9.5, fontStyle: 'bold', textColor: [17, 17, 17] },
              margin: { left: 14, right: 14 },
            });
            y = doc.lastAutoTable.finalY + 8;

            // Breakdown Bahan Table
            const items = p.items || [];
            if (items.length) {
              const tableBody = [];
              const _g = (r) => (r.grup || '').trim();
              const namaGrup = [...new Set(items.map(_g).filter(Boolean))];

              const pushGroup = (grupNama, rows) => {
                const subProp = rows.reduce((a, r) => a + (Number(r.snap_prop) || 0), 0);
                const subBeli = rows.reduce((a, r) => a + (Number(r.snap_beli) || 0), 0);
                tableBody.push([
                  { content: grupNama.toUpperCase(), colSpan: 3, styles: { fontStyle: 'bold', textColor: [192, 36, 40], fillColor: [250, 243, 243] } },
                  { content: _m(subProp), styles: { fontStyle: 'bold', textColor: [192, 36, 40], fillColor: [250, 243, 243], halign: 'right' } },
                  { content: subBeli ? _m(subBeli) : '', styles: { fontStyle: 'bold', textColor: [192, 36, 40], fillColor: [250, 243, 243], halign: 'right' } },
                ]);
                rows.forEach(r => {
                  tableBody.push([
                    r.nama || '—',
                    r.snap_qty_beli || '—',
                    r.qty ? r.qty + ' ' + (r.satuan || '') : '—',
                    r.snap_prop != null ? _m(r.snap_prop) : '—',
                    r.snap_beli != null ? _m(r.snap_beli) : '—',
                  ]);
                });
              };

              if (namaGrup.length) {
                const lepas = items.filter(r => !_g(r));
                if (lepas.length) pushGroup('Tanpa Komponen', lepas);
                namaGrup.forEach(g => pushGroup(g, items.filter(r => _g(r) === g)));
              } else {
                items.filter(r => r.nama).forEach(r => {
                  tableBody.push([
                    r.nama || '—',
                    r.snap_qty_beli || '—',
                    r.qty ? r.qty + ' ' + (r.satuan || '') : '—',
                    r.snap_prop != null ? _m(r.snap_prop) : '—',
                    r.snap_beli != null ? _m(r.snap_beli) : '—',
                  ]);
                });
              }

              const totalCostProp = items.reduce((s, r) => s + (r.snap_prop || 0), 0);
              const totalCostBeli = items.reduce((s, r) => s + (r.snap_beli || 0), 0);

              doc.autoTable({
                startY: y,
                head: [['BAHAN', 'QTY BELI', 'QTY PAKAI', 'COST PROP', 'COST BELI']],
                body: tableBody,
                foot: [[
                  { content: 'Total HPP', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [247, 247, 247] } },
                  { content: _m(totalCostProp), styles: { fontStyle: 'bold', halign: 'right', fillColor: [247, 247, 247] } },
                  { content: _m(totalCostBeli), styles: { fontStyle: 'bold', halign: 'right', fillColor: [247, 247, 247] } },
                ]],
                theme: 'plain',
                showHead: 'everyPage',
                margin: { top: 20, bottom: 16, left: 14, right: 14 },
                headStyles: { fillColor: [17, 17, 17], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold', halign: 'left' },
                columnStyles: {
                  0: { cellWidth: 'auto', halign: 'left' },
                  1: { cellWidth: 26, halign: 'right' },
                  2: { cellWidth: 26, halign: 'right' },
                  3: { cellWidth: 32, halign: 'right' },
                  4: { cellWidth: 32, halign: 'right' },
                },
                bodyStyles: { fontSize: 8.5, textColor: [30, 30, 30] },
                didDrawPage: (data) => {
                  // Top banner on Page 2+
                  if (data.pageNumber > 1) {
                    doc.setFillColor(192, 36, 40);
                    doc.rect(0, 0, W, 14, 'F');
                    doc.setFontSize(8);
                    doc.setFont('helvetica', 'bold');
                    doc.setTextColor(255, 255, 255);
                    doc.text(`LAPORAN PRODUK — ${p.nama || ''}`, 14, 9);
                    doc.text('LACOS', W - 14, 9, { align: 'right' });
                  }
                  // Footer on every page
                  doc.setFontSize(8);
                  doc.setFont('helvetica', 'normal');
                  doc.setTextColor(150, 150, 150);
                  doc.text('Database App — Lacos', 14, H - 8);
                  doc.text(`Halaman ${data.pageNumber} dari ${doc.internal.getNumberOfPages()}`, W - 14, H - 8, { align: 'right' });
                }
              });
            }

            const blobUrl = doc.output('bloburl');
            if (typeof showPdfPreviewModal === 'function') {
              showPdfPreviewModal(blobUrl, (p.nama || 'produk') + '-laporan.pdf');
            } else {
              doc.save((p.nama || 'produk') + '-laporan.pdf');
            }
          }

          // ── DUPLIKAT PRODUK ──
          async function duplikatProd(id) {
            const p = PRODUCTS.find((x) => x.id === id);
            if (!p) return;
            const payload = {
              nama: p.nama + ' (Duplikat)',
              kategori: p.kategori,
              kode_produk: null,
              lebar: p.lebar,
              tinggi: p.tinggi,
              hpp: p.hpp,
              harga_jual: p.harga_jual,
              jumlah_pcs: p.jumlah_pcs,
              pricing_model: p.pricing_model,
              items: p.items,
              shop_enabled: false,
              public_enabled: false,
              is_service: p.is_service || false,
              service_type: p.service_type || null,
            };
            try {
              const s = await api('POST', '/products', payload);
              PRODUCTS.unshift(s);
              rProd();
              cModal('mo-prod-detail');
              toast('Produk berhasil diduplikat');
              setTimeout(() => openProdDetail(s.id), 150);
            } catch {
              toast('Gagal duplikat produk', 'error');
            }
          }

          // ── RECALCULATE SEMUA HPP ──
          async function recalcAllProd() {
            if (!PRODUCTS.length) {
              toast('Tidak ada produk tersimpan', 'error');
              return;
            }
            const btn = document.getElementById('recalc-btn');
            if (!btn) return;
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menghitung...';
            let ok2 = 0,
              skip = 0;
            for (const p of PRODUCTS) {
              if (!(p.items && p.items.length)) {
                skip++;
                continue;
              }
              let totalProp = 0;
              const items = p.items.map((r) => {
                const c = calcRowCosts(r);
                totalProp += c.prop || 0;
                return {
                  ...r,
                  snap_prop: c.prop || 0,
                  snap_beli: c.beli || 0,
                  snap_qty_beli: c.qtyBeliSat || '—',
                };
              });
              const hj = totalProp / (cfg.m3 < 100 ? 1 - cfg.m3 / 100 : 1);
              try {
                const s = await api('PUT', `/products/${p.id}`, {
                  ...p,
                  hpp: totalProp,
                  harga_jual: hj,
                  items,
                });
                const idx = PRODUCTS.findIndex((x) => x.id === p.id);
                if (idx >= 0) PRODUCTS[idx] = { ...PRODUCTS[idx], ...s };
                ok2++;
              } catch {
                skip++;
              }
            }
            rProd();
            rDash();
            const recalcCount = document.getElementById('recalc-prod-count');
            if (recalcCount) recalcCount.textContent = PRODUCTS.length;
            toast(
              `Recalculate selesai: ${ok2} diupdate${skip ? ', ' + skip + ' dilewati' : ''}`,
            );
            btn.disabled = false;
            btn.innerHTML =
              '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg> Recalculate Semua';
          }

          // ── RIWAYAT HARGA MATERIAL ──
          function ctxHistory() {
            const m = M[ctxIdx];
            closeCtx();
            if (m) showMatHistory(m.id, m.n);
          }

          // ── STOK OPNAME ──
          function ctxStokOpname() {
            const m = M[ctxIdx]; closeCtx();
            if (m) showStokOpname(m.id, m.n, m.sq, m.sm, m.u);
          }
          function ctxStokMutasi() {
            const m = M[ctxIdx]; closeCtx();
            if (m) showStokMutasi(m.id, m.n);
          }
          function showStokOpname(matId, matNama, stokQty, stokMin, unit) {
            document.getElementById('mo-stok-title').textContent = 'Stok Opname: ' + (matNama || '');
            document.getElementById('mo-stok-current').textContent = (stokQty ?? 0) + ' ' + (unit || '');
            document.getElementById('mo-stok-qty').value = stokQty ?? 0;
            document.getElementById('mo-stok-min').value = stokMin ?? 0;
            document.getElementById('mo-stok-ket').value = '';
            document.getElementById('mo-stok-matid').value = matId;
            oModal('mo-stok-opname');
          }
          async function doStokOpname() {
            const matId = document.getElementById('mo-stok-matid').value;
            const qtyBaru = parseFloat(document.getElementById('mo-stok-qty').value) || 0;
            const minBaru = parseFloat(document.getElementById('mo-stok-min').value) || 0;
            const ket = document.getElementById('mo-stok-ket').value.trim() || 'Stok Opname';
            const m = M.find(x => x.id === matId);
            if (!m) return;
            if (qtyBaru < 0 || minBaru < 0) {
              toast('Stok dan minimum tidak boleh negatif', 'warn');
              return;
            }
            const delta = qtyBaru - (m.sq || 0);
            const btn = document.getElementById('mo-stok-btn');
            btn.disabled = true;
            try {
              await api('PUT', `/materials/${matId}`, { stok_min: minBaru });
              if (delta !== 0) {
                await api('POST', '/stok-mutasi', { material_id: matId, qty_delta: delta, keterangan: ket, tipe: 'opname' });
              }
              m.sq = qtyBaru;
              m.sm = minBaru;
              if (delta !== 0) m.updated_at = new Date().toISOString();
              cModal('mo-stok-opname');
              rDB();
              toast('Stok diperbarui');
            } catch { toast('Gagal simpan stok', 'error'); }
            btn.disabled = false;
          }
          async function showStokMutasi(matId, matNama) {
            document.getElementById('mo-mutasi-title').textContent = 'Mutasi Stok: ' + (matNama || '');
            document.getElementById('mo-mutasi-body').innerHTML =
              '<div style="text-align:center;padding:24px;color:var(--text3)"><span class="spinner" style="display:inline-block;margin-right:8px"></span>Memuat...</div>';
            oModal('mo-stok-mutasi');
            try {
              const data = await api('GET', `/stok-mutasi?material_id=${matId}&order=created_at.desc`);
              if (!data || !data.length) {
                document.getElementById('mo-mutasi-body').innerHTML =
                  '<div style="text-align:center;padding:24px;color:var(--text3)">Belum ada mutasi stok.</div>';
                return;
              }
              const tipeLabel = { opname: 'Opname', penjualan: 'Penjualan', pembelian: 'Pembelian', koreksi: 'Koreksi' };
              const tipeColor = { penjualan: '#f97316', pembelian: 'var(--success)', opname: '#6b7280', koreksi: '#3b82f6' };

              // Get material unit from M[]
              const mat = M.find(m => m.id === matId);
              const baseUnit = mat?.u || mat?.unit || '—';

              // Calculate summary stats
              let totalMasuk = 0, totalKeluar = 0;
              data.forEach(r => {
                if (r.qty_delta > 0) totalMasuk += r.qty_delta;
                else totalKeluar += Math.abs(r.qty_delta);
              });

              const summaryHtml = `<div style="padding:12px 16px;background:var(--bg2);border-radius:4px;margin-bottom:12px;font-size:12px">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
                  <div><span style="color:var(--text3)">Total Masuk:</span> <span style="color:var(--success);font-weight:600">${totalMasuk.toFixed(2)} ${baseUnit}</span></div>
                  <div><span style="color:var(--text3)">Total Keluar:</span> <span style="color:var(--accent2);font-weight:600">${totalKeluar.toFixed(2)} ${baseUnit}</span></div>
                </div>
              </div>`;

              const tableHtml = `<div class="tw"><table><thead><tr>
            <th>Tanggal</th><th>Tipe</th><th class="tdr">Stok</th><th>Keterangan</th>
          </tr></thead><tbody>${data.map(r => {
                  const tgl = new Date(r.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
                  const badgeColor = tipeColor[r.tipe] || '#6b7280';

                  // Calculate before and after stock
                  const stokSetelah = r.stok_qty_baru != null ? r.stok_qty_baru : null;
                  const stokSebelum = stokSetelah != null ? stokSetelah - Number(r.qty_delta || 0) : null;

                  let stokDisplay = '—';
                  if (stokSebelum != null && stokSetelah != null) {
                    const sbFmt = stokSebelum.toFixed(2);
                    const seFmt = stokSetelah.toFixed(2);
                    stokDisplay = `<span style="color:var(--text3)">${sbFmt}</span> <span style="font-size:10px;color:var(--text2)">→</span> <span style="font-weight:600">${seFmt}</span> ${baseUnit}`;
                  } else if (stokSetelah != null) {
                    const seFmt = stokSetelah.toFixed(2);
                    stokDisplay = `${seFmt} ${baseUnit}`;
                  }

                  // Format keterangan with order link for penjualan
                  let ketHTML = esc(r.keterangan || '—');
                  if (r.tipe === 'penjualan' && r.ref_id) {
                    ketHTML = `<a href="javascript:void(0)" onclick="openOrdFromPembukuan('${r.ref_id}')" style="color:var(--accent);cursor:pointer;text-decoration:underline">${esc(r.keterangan || 'Lihat Order')}</a>`;
                  }

                  return `<tr>
                    <td style="white-space:nowrap;color:var(--text3);font-size:11px">${tgl}</td>
                    <td><span class="badge" style="background:${badgeColor}20;color:${badgeColor};font-weight:600">${tipeLabel[r.tipe] || r.tipe}</span></td>
                    <td class="tdr" style="font-size:11px;color:var(--text2)">${stokDisplay}</td>
                    <td style="font-size:12px">${ketHTML}</td>
                  </tr>`;
                }).join('')}</tbody></table></div>`;

              document.getElementById('mo-mutasi-body').innerHTML = summaryHtml + tableHtml;
            } catch {
              document.getElementById('mo-mutasi-body').innerHTML =
                '<div style="text-align:center;padding:24px;color:var(--accent2)">Gagal memuat data.</div>';
            }
          }

          async function showMatHistory(matId, matNama) {
            document.getElementById('mo-hist-title').textContent =
              'Riwayat Harga: ' + (matNama || 'Material');
            document.getElementById('mo-hist-body').innerHTML =
              '<div style="text-align:center;padding:24px;color:var(--text3)"><span class="spinner" style="display:inline-block;margin-right:8px"></span>Memuat...</div>';
            oModal('mo-mat-hist');
            try {
              const data = await api('GET', `/materials/${matId}/history`);
              if (!data || !data.length) {
                document.getElementById('mo-hist-body').innerHTML =
                  '<div style="text-align:center;padding:24px;color:var(--text3)">Belum ada riwayat perubahan harga untuk material ini.</div>';
                return;
              }
              document.getElementById('mo-hist-body').innerHTML =
                `<div class="tw"><table>
      <thead><tr>
        <th>Tanggal</th><th class="tdr">Harga Lama</th><th class="tdr">Harga Baru</th><th class="tdr">Selisih</th>
      </tr></thead>
      <tbody>${data
                  .map((h) => {
                    const diff = (h.harga_baru || 0) - (h.harga_lama || 0);
                    const tgl = new Date(h.created_at).toLocaleString('id-ID', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const diffColor = diff >= 0 ? 'var(--accent2)' : 'var(--success)';
                    return `<tr>
          <td style="font-size:11.5px;color:var(--text2)">${tgl}</td>
          <td class="tdr">${h.harga_lama != null ? idr(h.harga_lama) : '—'}</td>
          <td class="tdr" style="font-weight:700">${idr(h.harga_baru)}</td>
          <td class="tdr" style="color:${diffColor};font-weight:600">${diff >= 0 ? '+' : ''}${idrN(diff)}</td>
        </tr>`;
                  })
                  .join('')}</tbody>
    </table></div>`;
            } catch {
              document.getElementById('mo-hist-body').innerHTML =
                '<div style="text-align:center;padding:24px;color:var(--accent2)">Gagal memuat riwayat harga.</div>';
            }
          }

          let _saveProdHPP = 0;

          function onSaveHjInput(val) {
            const hj = parseInt(String(val).replace(/[^0-9]/g, '')) || 0;
            const fmtEl = document.getElementById('prod-save-hj-fmt');
            if (fmtEl) fmtEl.textContent = hj > 0 ? idr(hj) : '';
            const warn = document.getElementById('prod-save-hj-warn');
            const marginEl = document.getElementById('prod-save-margin');
            if (hj <= _saveProdHPP || hj <= 0) {
              warn.style.display = 'block';
              marginEl.textContent = '—';
            } else {
              warn.style.display = 'none';
              const margin = ((hj - _saveProdHPP) / hj * 100).toFixed(1);
              marginEl.textContent = margin + '%';
            }
          }

          // Registry save-builder per tab Calculator — "umum" (bahan×area, dari
          // calculator.js) dipertahankan sama persis; tab baru (Channel Letter/Neonbox/
          // Box) daftar builder-nya sendiri dari file masing2 (window._calcTabSaveBuilders).
          // Semua builder mengembalikan {nama, satuan, lebar, tinggi, hpp, defaultHargaJual, jumlah_pcs, items}
          // atau null (builder sudah tampilkan toast error sendiri) supaya modal simpan-produk
          // yang sama dipakai lintas tab tanpa duplikasi markup.
          window._calcTabSaveBuilders = window._calcTabSaveBuilders || {};
          let _calcPendingSave = null;

          function _buildUmumSavePayload() {
            const validRows = calcRows.filter((r) => r && r.nama && r.nama.trim() !== '');
            if (!validRows.length) {
              toast('Pilih bahan terlebih dahulu pada baris yang ada', 'error');
              return null;
            }
            const nama = document.getElementById('calc-nama').value.trim();
            let totalProp = 0;
            // grupId cuma id lokal kalkulator — yang disimpan ke produk NAMA komponennya
            // (`grup`), biar breakdown tetap kepisah walau produk dibuka ulang / diedit
            // dari device lain. Item tanpa komponen → grup '' (perilaku lama).
            const items = validRows.map(({ id, grupId, ...r }) => {
              const c = calcRowCosts(r);
              totalProp += c.prop || 0;
              return {
                ...r,
                grup: _calcGroupName(grupId),
                snap_prop: c.prop || 0, snap_beli: c.beli || 0, snap_qty_beli: c.qtyBeliSat || '—',
              };
            });
            const hjDefault = Math.ceil((totalProp / (cfg.m3 < 100 ? 1 - cfg.m3 / 100 : 1)) / 500) * 500;
            return {
              nama, satuan: _calcSatuanDim, lebar: getLebar() || null, tinggi: getTinggi() || null,
              hpp: totalProp, defaultHargaJual: hjDefault, jumlah_pcs: getPcs(), items,
            };
          }
          window._calcTabSaveBuilders.umum = _buildUmumSavePayload;

          function saveAsProduct() {
            const tab = (typeof _calcActiveTab !== 'undefined' && _calcActiveTab) || 'umum';
            const builder = window._calcTabSaveBuilders[tab] || _buildUmumSavePayload;
            const staged = builder();
            if (!staged) return;
            _calcPendingSave = staged;
            _saveProdHPP = staged.hpp;
            document.getElementById('prod-save-nama').value = staged.nama;
            document.getElementById('prod-save-kode').value = _editingProdId ? (PRODUCTS.find(p => p.id === _editingProdId)?.kode_produk || '') : '';
            document.getElementById('prod-save-hpp').textContent = idr(staged.hpp);
            document.getElementById('prod-save-hj').value = staged.defaultHargaJual;
            document.getElementById('prod-save-hj-warn').style.display = 'none';
            document.getElementById('prod-save-hj-fmt').textContent = idr(staged.defaultHargaJual);
            onSaveHjInput(staged.defaultHargaJual);
            // Update button label based on edit mode
            document.getElementById('prod-save-btn').textContent = _editingProdId ? 'Update Produk' : 'Simpan Produk';
            // Mode edit bertahan sampai kalkulator dibersihkan, jadi harus kelihatan
            // produk mana yang bakal ditimpa — tanpa ini gampang tak sengaja menimpa
            // produk lama saat menyusun produk baru di kalkulator yang sama.
            const editBar = document.getElementById('prod-save-editbar');
            if (editBar) {
              const target = _editingProdId ? PRODUCTS.find(p => p.id === _editingProdId) : null;
              editBar.style.display = target ? 'flex' : 'none';
              if (target) document.getElementById('prod-save-editnama').textContent = target.nama || '(tanpa nama)';
            }
            oModal('mo-save-prod');
          }

          async function doSaveProduct() {
            const nama = document.getElementById('prod-save-nama').value.trim();
            const kode_produk = document.getElementById('prod-save-kode')?.value.trim() || null;
            const hj = parseInt(document.getElementById('prod-save-hj').value.replace(/[^0-9]/g, '')) || 0;
            if (!nama) {
              toast('Nama wajib diisi', 'error');
              return;
            }
            if (hj <= _saveProdHPP || hj <= 0) {
              toast('Harga jual harus lebih dari HPP', 'error');
              return;
            }
            if (!_calcPendingSave) return;
            const btn = document.getElementById('prod-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menyimpan...';
            const payload = {
              nama,
              kode_produk,
              satuan: _calcPendingSave.satuan,
              lebar: _calcPendingSave.lebar,
              tinggi: _calcPendingSave.tinggi,
              hpp: _calcPendingSave.hpp,
              harga_jual: hj,
              jumlah_pcs: _calcPendingSave.jumlah_pcs,
              items: _calcPendingSave.items,
            };
            try {
              if (_editingProdId) {
                const s = await api('PUT', '/products/' + _editingProdId, payload);
                const idx = PRODUCTS.findIndex((x) => x.id === _editingProdId);
                if (idx !== -1) PRODUCTS[idx] = s;
                // JANGAN matikan mode edit di sini. Kalkulator masih menampilkan produk
                // yang sama, jadi dulu simpan berikutnya jatuh ke cabang POST dan bikin
                // duplikat. Mode edit sekarang berakhir lewat clrCalc() saja.
                _calcPendingSave = null;
                cModal('mo-save-prod');
                toast('Produk diperbarui');
              } else {
                const s = await api('POST', '/products', payload);
                PRODUCTS.unshift(s);
                _calcPendingSave = null;
                cModal('mo-save-prod');
                toast('Produk disimpan');
              }
            } catch {
              toast('Gagal simpan produk', 'error');
            }
            btn.disabled = false;
            btn.textContent = _editingProdId ? 'Update Produk' : 'Simpan Produk';
          }

          // Detail & Edit produk
          let _prodDetailId = null,
            _prodEditMode = false,
            _editRows = [],
            _editRId = 0;

          async function openProdDetail(id) {
            _prodDetailId = id;
            _prodEditMode = false;
            // Load varian & finishing jika belum ada
            if (!PRODUCT_VARIANTS[id] || !FINISHING_OPTIONS[id]) {
              await loadPublicCatalogSettings();
            }
            _renderProdModal();
            oModal('mo-prod-detail');
          }

          function _renderProdModal() {
            const p = PRODUCTS.find((x) => x.id === _prodDetailId);
            if (!p) return;
            _prodEditMode ? _renderProdEdit(p) : _renderProdView(p);
          }

          function parseProdFotos(fotoUrl) {
            if (!fotoUrl) return [];
            try { const a = JSON.parse(fotoUrl); return Array.isArray(a) ? a : [fotoUrl]; }
            catch { return [fotoUrl]; }
          }

          // Sama seperti _prodBahanRowsHtml tapi utk PDF: baris header komponen disisipkan
          // ke dalam array bahan_rows dgn penanda `is_grup` (template default merender-nya
          // sbg divider). Template kustom yang belum tahu flag ini tetap aman — barisnya
          // cuma tampil sbg baris biasa berisi nama komponen + subtotal, bukan error.
          function _pdfBahanRows(items, fmt) {
            const list = (items || []).filter((r) => r.nama);
            const row = (r) => ({
              is_grup: false,
              nama: r.nama || '—',
              qty_beli: r.snap_qty_beli || '—',
              qty_pakai: r.qty ? r.qty + ' ' + (r.satuan || '') : '—',
              cost_prop: r.snap_prop != null ? fmt(r.snap_prop) : '—',
              cost_beli: r.snap_beli != null ? fmt(r.snap_beli) : '—',
            });
            const _g = (r) => (r.grup || '').trim();
            const namaGrup = [...new Set(list.map(_g).filter(Boolean))];
            if (!namaGrup.length) return list.map(row);
            const out = [];
            const pushSeksi = (nama, rows) => {
              const sub = rows.reduce((a, r) => a + (Number(r.snap_prop) || 0), 0);
              out.push({ is_grup: true, nama, qty_beli: '', qty_pakai: '', cost_prop: fmt(sub), cost_beli: '' });
              rows.forEach((r) => out.push(row(r)));
            };
            const lepas = list.filter((r) => !_g(r));
            if (lepas.length) pushSeksi('Tanpa Komponen', lepas);
            namaGrup.forEach((n) => pushSeksi(n, list.filter((r) => _g(r) === n)));
            return out;
          }

          // Breakdown bahan di detail produk. Kalau item punya `grup` (komponen dari
          // kalkulator, mis. Neonbox / Tiang), dirender kepisah per komponen + subtotal —
          // bukan satu daftar campur. Produk lama tanpa `grup` → daftar datar spt dulu.
          function _prodBahanRowsHtml(items) {
            const list = (items || []).filter((r) => r.nama);
            const rowHtml = (r) => `<div class="breakdown-row">
    <div>${esc(r.nama || '—')}</div>
    <div>${r.snap_qty_beli || '—'}</div>
    <div>${r.qty ? r.qty + ' ' + (r.satuan || '') : '—'}</div>
    <div>${r.snap_prop != null ? idr(r.snap_prop) : '—'}</div>
    <div>${r.snap_beli != null ? idr(r.snap_beli) : '—'}</div>
  </div>`;
            const _g = (r) => (r.grup || '').trim();
            const namaGrup = [...new Set(list.map(_g).filter(Boolean))];
            if (!namaGrup.length) return list.map(rowHtml).join('');
            const seksi = [];
            const lepas = list.filter((r) => !_g(r));
            if (lepas.length) seksi.push({ nama: 'Tanpa Komponen', rows: lepas });
            namaGrup.forEach((n) => seksi.push({ nama: n, rows: list.filter((r) => _g(r) === n) }));
            return seksi
              .map((s) => {
                const sub = s.rows.reduce((a, r) => a + (Number(r.snap_prop) || 0), 0);
                return `<div class="breakdown-grup"><span>${esc(s.nama)}</span><span>${idr(sub)}</span></div>${s.rows.map(rowHtml).join('')}`;
              })
              .join('');
          }

          function _renderProdView(p) {
            document.getElementById('mo-prod-title').textContent = p.nama;
            const dim = p.lebar && p.tinggi ? `${p.lebar} × ${p.tinggi} m` : '—';
            const fotos = parseProdFotos(p.foto_url);
            const rows = _prodBahanRowsHtml(p.items);
            const fotoHtml = fotos.length
              ? `<div style="display:flex;gap:8px;overflow-x:auto;margin-bottom:14px;padding-bottom:2px">${fotos.map(u => `<img src="${esc(u)}" style="height:140px;min-width:140px;object-fit:cover;border-radius: var(--r-sm);border:1px solid var(--border);flex-shrink:0">`).join('')}</div>`
              : '';
            const bahancnt = (p.items || []).filter(r => r.nama).length;
            document.getElementById('mo-prod-body').innerHTML = `
    ${fotoHtml}
    ${p.kode_produk ? `<div style="font-size:10px;font-weight:700;color:var(--text3);background:var(--card2);display:inline-flex;padding:3px 8px;border-radius:8px;margin-bottom:10px;font-family:monospace">SKU ${esc(p.kode_produk)}</div>` : ''}
    ${p.is_service ? `<div style="margin-bottom:8px"><span style="font-size:10px;font-weight:700;padding:3px 9px;border-radius:20px;background:${p.service_type === 'vendor' ? 'rgba(59,130,246,.15)' : 'rgba(16,185,129,.12)'};color:${p.service_type === 'vendor' ? 'var(--blue)' : 'var(--green)'}">${p.service_type === 'vendor' ? 'Jasa Vendor' : 'Jasa In-House'}</span></div>` : ''}
    ${p.kategori ? `<div style="display:flex;align-items:center;gap:6px;margin-bottom:10px"><span style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);background:var(--card2);padding:3px 8px;border-radius:20px">${esc(p.kategori)}</span>${p.diskon ? `<span style="font-size:10px;font-weight:700;background:#ef4444;color:#fff;padding:3px 8px;border-radius:20px">DISKON ${p.diskon}%</span>` : ''}</div>` : p.diskon ? `<div style="margin-bottom:10px"><span style="font-size:10px;font-weight:700;background:#ef4444;color:#fff;padding:3px 8px;border-radius:20px">DISKON ${p.diskon}%</span></div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:16px">
      <div style="background:var(--card2);border-radius: var(--r-sm);padding:12px">
        <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px">Dimensi</div>
        <div style="font-size:14px;font-weight:700">${dim}</div>
      </div>
      <div style="background:var(--card2);border-radius: var(--r-sm);padding:12px">
        <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px">HPP</div>
        <div style="font-size:15px;font-weight:800">${idr(p.hpp)}</div>
      </div>
      <div style="background:var(--card2);border-radius: var(--r-sm);padding:12px">
        <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px">Harga Jual</div>
        <div style="font-size:15px;font-weight:800;color:var(--accent2)">${idr(p.harga_jual)}</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:12px">
      <div style="background:var(--card2);border-radius: var(--r-sm);padding:10px 12px">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:3px">Shop</div>
        <div style="font-size:12px;font-weight:600;color:${p.shop_enabled ? 'var(--success)' : 'var(--text3)'}">${p.shop_enabled ? 'Tampil' : 'Tersembunyi'}</div>
      </div>
      <div style="background:var(--card2);border-radius: var(--r-sm);padding:10px 12px">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:3px">Simulator</div>
        <div style="font-size:12px;font-weight:600;color:${p.public_enabled ? 'var(--success)' : 'var(--text3)'}">${p.public_enabled ? 'Aktif' : 'Nonaktif'}</div>
      </div>
      <div style="background:var(--card2);border-radius: var(--r-sm);padding:10px 12px">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:3px">Diskon</div>
        <div style="font-size:12px;font-weight:600;color:${p.diskon ? 'var(--accent2)' : 'var(--text3)'}">${p.diskon ? p.diskon + '%' : '—'}</div>
      </div>
    </div>
    <button onclick="toggleProdBahan()" id="btn-prod-bahan" style="width:100%;display:flex;align-items:center;justify-content:space-between;background:var(--card2);border:1px solid var(--border);border-radius: var(--r-sm);padding:10px 12px;cursor:pointer;margin-bottom:6px">
      <span style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">Bahan (${bahancnt})</span>
      <svg id="chevron-prod-bahan" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="transition:transform .2s;transform:rotate(0deg)"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div id="prod-bahan-collapse" style="display:none">
      <div class="breakdown-row header"><div>Bahan</div><div>Qty Beli</div><div>Qty Pakai</div><div>Cost Prop</div><div>Cost Beli</div></div>
      ${rows || '<div style="font-size:12px;color:var(--text3);padding:12px 0">Tidak ada bahan</div>'}
    </div>
    ${_renderProdVarianSection(p)}
    ${['area', 'letter'].includes(p.pricing_model || 'area') ? _renderProdFinishingSection(p) : ''}`;
            document.getElementById('mo-prod-foot').innerHTML = `
    <button class="btn btn-danger btn-sm" onclick="deleteProdFromModal()">Hapus</button>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-ghost btn-sm" onclick="duplikatProd('${p.id}')">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
        Duplikat
      </button>
      <button class="btn btn-ghost btn-sm" onclick="exportProdPDF('${p.id}')">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>
        Export PDF
      </button>
      <button class="btn btn-ghost btn-sm" onclick="_startProdEdit()">Edit Info & Foto</button>
      <button class="btn btn-acc btn-sm" onclick="editProdInCalc('${p.id}')">Edit Bahan</button>
    </div>`;
          }

          function toggleProdBahan() {
            const collapse = document.getElementById('prod-bahan-collapse');
            const chevron = document.getElementById('chevron-prod-bahan');
            if (!collapse) return;
            const isOpen = collapse.style.display !== 'none';
            collapse.style.display = isOpen ? 'none' : '';
            if (chevron) chevron.style.transform = isOpen ? 'rotate(0deg)' : 'rotate(180deg)';
          }

          function _renderProdVarianSection(p) {
            const variants = PRODUCT_VARIANTS[p.id] || [];
            const isPcs = (p.pricing_model || 'area') === 'pcs';
            const rows = variants.length ? variants.map((v, i) => {
              const hargaLabel = isPcs
                ? `Rp ${Number(v.harga_per_pcs || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}/pcs · min. ${v.min_order || 1} pcs`
                : `Rp ${Number(v.harga_per_m2 || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}/m²`;
              return `<div style="display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid var(--border);border-bottom:${i < variants.length - 1 ? '0' : ''};border-radius:${i === 0 ? '8px 8px 0 0' : i === variants.length - 1 ? '0 0 8px 8px' : '0'}">
                <div style="flex:1">
                  <div style="font-size:13px;font-weight:600">${esc(v.nama)}</div>
                  <div style="font-size:11px;color:var(--text3)">${hargaLabel}${v.active ? '' : ' · <span style="color:var(--danger)">nonaktif</span>'}</div>
                </div>
                <button class="btn btn-sm btn-ghost" onclick="openEditVariant('${v.id}','${p.id}')">Edit</button>
                <button class="btn btn-sm btn-danger" onclick="deleteVariant('${v.id}','${p.id}')">×</button>
              </div>`;
            }).join('') : `<div style="font-size:12px;color:var(--text3);padding:12px;text-align:center;border:1px dashed var(--border);border-radius: var(--r-sm)">Belum ada varian — tambah agar muncul di simulator</div>`;
            return `<div style="margin-top:10px">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                <span style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">Varian (${variants.length})</span>
                <button class="btn btn-sm btn-acc" onclick="openAddVariant('${p.id}')">+ Tambah</button>
              </div>
              ${rows}
            </div>`;
          }

          function _renderProdFinishingSection(p) {
            const list = FINISHING_OPTIONS[p.id] || [];
            const rows = list.length ? list.map((f, i) => `
              <div style="display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid var(--border);border-bottom:${i < list.length - 1 ? '0' : ''};border-radius:${i === 0 ? '8px 8px 0 0' : i === list.length - 1 ? '0 0 8px 8px' : '0'}">
                <div style="flex:1">
                  <div style="font-size:13px;font-weight:600">${esc(f.nama)}</div>
                  <div style="font-size:11px;color:var(--text3)">+Rp ${Number(f.harga_per_m2).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}/m²${f.active ? '' : ' · <span style="color:var(--danger)">nonaktif</span>'}</div>
                </div>
                <button class="btn btn-sm btn-ghost" onclick="openEditFinishing('${f.id}','${p.id}')">Edit</button>
                <button class="btn btn-sm btn-danger" onclick="deleteFinishing('${f.id}','${p.id}')">×</button>
              </div>`).join('') : `<div style="font-size:12px;color:var(--text3);padding:12px;text-align:center;border:1px dashed var(--border);border-radius: var(--r-sm)">Belum ada finishing</div>`;
            return `<div style="margin-top:10px">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                <span style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">Finishing (${list.length})</span>
                <button class="btn btn-sm btn-acc" onclick="openAddFinishing('${p.id}')">+ Tambah</button>
              </div>
              ${rows}
            </div>`;
          }

          function _startProdEdit() {
            _prodEditMode = true;
            const p = PRODUCTS.find((x) => x.id === _prodDetailId);
            _editRows = (p.items || []).map((it) => ({ ...it, id: _editRId++ }));
            _renderProdModal();
          }
          function _cancelProdEdit() {
            _prodEditMode = false;
            _renderProdModal();
          }

          function _renderProdEdit(p) {
            _prodFotos = parseProdFotos(p.foto_url);
            document.getElementById('mo-prod-title').textContent = 'Edit Produk';
            document.getElementById('mo-prod-body').innerHTML = `
    <div class="fld" style="margin-bottom:14px"><label>Nama Produk</label><input class="inp" id="prod-edit-nama" value="${esc(p.nama)}"></div>
    <div class="fld" style="margin-bottom:14px"><label>Kategori</label><input class="inp" id="prod-edit-kategori" value="${esc(p.kategori || '')}" placeholder="Contoh: Neonbox, Vandel, Gantungan Kunci..."></div>
    <div class="fld" style="margin-bottom:14px"><label>Kode Produk (SKU)</label><input class="inp" id="prod-edit-kode" value="${esc(p.kode_produk || '')}" placeholder="Contoh: NB-001, HT-SS-001..."></div>
    <div class="fld" style="margin-bottom:14px">
      <label>Foto Produk</label>
      <div id="prod-foto-grid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:8px"></div>
      <div style="display:flex;gap:8px">
        <button type="button" class="btn btn-ghost btn-sm" onclick="toggleProdFotoPanel('upload')" id="btn-prod-upload" style="flex:1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-right:4px"><path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg>Upload
        </button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="toggleProdFotoPanel('library')" id="btn-prod-library" style="flex:1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-right:4px"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>Library
        </button>
      </div>
      <div id="mo-prod-foto-panel" style="display:none;flex-direction:column;margin-top:8px;border:1px solid var(--border);border-radius: var(--r-sm);overflow:hidden;background:var(--card2)">
        <div style="display:flex;border-bottom:1px solid var(--border)">
          <button id="ptab-upload" onclick="switchProdFotoTab('upload')" style="flex:1;padding:8px;font-size:11px;font-weight:600;background:var(--accent);color:#fff;border:none;cursor:pointer">Upload</button>
          <button id="ptab-library" onclick="switchProdFotoTab('library')" style="flex:1;padding:8px;font-size:11px;font-weight:600;background:transparent;color:var(--text2);border:none;cursor:pointer">Library</button>
        </div>
        <div id="ptab-upload-body" style="padding:10px">
          <label style="display:block;text-align:center;padding:20px;border:2px dashed var(--border);border-radius:6px;cursor:pointer;color:var(--text3);font-size:12px" for="prod-foto-file-input">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:block;margin:0 auto 6px"><path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg>
            Klik untuk pilih gambar
          </label>
          <input type="file" id="prod-foto-file-input" accept="image/*" multiple style="display:none" onchange="prodFotoUpload(this.files)">
          <div id="prod-upload-progress" style="margin-top:8px;font-size:11px;color:var(--text3)"></div>
        </div>
        <div id="ptab-library-body" style="display:none;padding:8px;max-height:200px;overflow-y:auto">
          <div id="prod-library-empty" style="display:none;text-align:center;padding:16px;color:var(--text3);font-size:12px">Library kosong.</div>
          <div id="prod-library-grid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px"></div>
        </div>
      </div>
    </div>
    <div style="background:var(--card2);border-radius: var(--r-sm);padding:12px;margin-bottom:14px">
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:10px">
        <div>
          <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px">HPP (otomatis)</div>
          <div style="font-size:13px;font-weight:700" id="prod-edit-hpp-display" data-hpp="${p.hpp || 0}">${idr(p.hpp)}</div>
        </div>
        <div>
          <div style="font-size:9px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px">Margin</div>
          <div style="font-size:13px;font-weight:700;color:var(--accent2)" id="prod-edit-margin-display">${p.harga_jual > p.hpp ? ((p.harga_jual - p.hpp) / p.harga_jual * 100).toFixed(1) + '%' : '—'}</div>
        </div>
      </div>
      <div>
        <label style="font-size:11px;color:var(--text2);font-weight:600">Harga Jual <span style="font-weight:400;color:var(--text3)">(min. di atas HPP)</span></label>
        <input class="inp" id="prod-edit-hj" type="text" inputmode="numeric" value="${Math.round(p.harga_jual || 0)}" oninput="onEditHjInput(this.value)" style="margin-top:4px" placeholder="0">
        <div style="font-size:11px;color:var(--text3);margin-top:3px" id="prod-edit-hj-fmt">${idr(Math.round(p.harga_jual || 0))}</div>
        <div style="font-size:11px;color:var(--accent2);margin-top:2px;display:none" id="prod-edit-hj-warn">Harga jual harus lebih dari HPP</div>
      </div>
    </div>
    <div style="margin-bottom:14px">
      <label style="font-size:11px;color:var(--text2);font-weight:600;display:block;margin-bottom:6px">Model Harga Simulator</label>
      ${_cselHtml('prod-edit-pricing-model', [{val:'area',label:'Area (harga per m²)'},{val:'pcs',label:'Per Pcs (harga satuan)'}], p.pricing_model || 'area', 'font-size:13px')}
      <div style="font-size:11px;color:var(--text3);margin-top:4px">Menentukan cara kalkulasi harga di simulator landing page</div>
    </div>
    <div style="margin-bottom:14px;border:1px solid var(--border);border-radius: var(--r-sm);padding:12px;background:var(--card2)">
      <div style="font-size:11px;font-weight:700;color:var(--text2);margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px">Tipe Produk (Akuntansi)</div>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:8px">
        <input type="checkbox" id="prod-edit-is-service" ${p.is_service ? 'checked' : ''} onchange="onProdEditIsServiceChange(this.checked)" style="width:15px;height:15px;cursor:pointer">
        <span style="font-size:13px;font-weight:600;color:var(--text)">Ini adalah Jasa/Layanan</span>
      </label>
      <div id="prod-edit-service-type-wrap" style="display:${p.is_service ? 'block' : 'none'};margin-top:6px">
        <div style="font-size:11px;color:var(--text2);font-weight:600;margin-bottom:6px">Tipe Jasa</div>
        ${_cselHtml('prod-edit-service-type', [
          {val:'in-house', label:'In-House (Tim Salaried) — Biaya sudah di Payroll'},
          {val:'vendor',   label:'Vendor/Borongan — Ada biaya nyata per order'},
        ], p.service_type || 'in-house', 'font-size:12px')}
        <div id="prod-edit-service-hint" style="font-size:11px;color:var(--text3);margin-top:6px">
          ${p.service_type === 'vendor'
            ? 'Biaya vendor dijurnal ke 5-2004 / Hutang Usaha saat order selesai.'
            : 'Tidak ada jurnal COGS per order — biaya sudah masuk payroll bulanan.'}
        </div>
      </div>
    </div>
    <div style="font-size:11px;color:var(--text3);padding:10px 12px;background:var(--card2);border-radius: var(--r-sm);display:flex;align-items:center;gap:8px">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
      Untuk edit bahan, gunakan tombol <strong>Edit Bahan</strong> di halaman produk.
    </div>`;
            document.getElementById('mo-prod-foot').innerHTML = `
    <button class="btn btn-ghost" onclick="_cancelProdEdit()">Batal</button>
    <button class="btn btn-acc" id="prod-edit-save-btn" onclick="doUpdateProd()">Simpan Perubahan</button>`;
            rProdFotoGrid();
          }

          function _editRowsHTML() {
            return _editRows
              .map((r) => {
                const mat = M.find((x) => x.n === r.nama);
                const satuanOpts = mat
                  ? [...new Set([mat.u, mat.u1, mat.u2].filter(Boolean))]
                  : r.satuan
                    ? [r.satuan]
                    : [];
                return `<div style="display:grid;grid-template-columns:2.4fr .75fr .75fr 28px;gap:6px;align-items:center;margin-bottom:5px;padding:4px 0;border-bottom:1px solid var(--border)">
      <div class="mat-combo">
        <div class="mc-trigger" id="mc-t-e-${r.id}" onclick="mcToggle('e',${r.id},event)">
          <span class="mc-val${r.nama ? ' sel' : ''}">${r.nama ? esc(r.nama) : '— Pilih Bahan —'}</span>
          <svg class="mc-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg>
        </div>
      </div>
      <input type="number" class="inp" style="font-size:12px;padding:5px 8px" value="${r.qty || ''}" placeholder="0" min="0" step="any" oninput="onEditRowQty(${r.id},this.value)">
      <div class="csel" style="min-width:70px"><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val">${satuanOpts.includes(r.satuan) ? r.satuan : (satuanOpts[0] || '—')}</span><svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div class="csel-dd">${(satuanOpts.length ? satuanOpts : ['—']).map(u => `<div class="csel-item${u===r.satuan?' active':''}" data-val="${u}" onclick="onEditRowSat(${r.id},'${u}');csPick(this)">${u}</div>`).join('')}</div></div>
      <button class="btn-icon" style="color:var(--accent2)" onclick="removeEditRow(${r.id})"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
    </div>`;
              })
              .join('');
          }

          function onProdEditIsServiceChange(checked) {
            const wrap = document.getElementById('prod-edit-service-type-wrap');
            if (wrap) wrap.style.display = checked ? 'block' : 'none';
          }

          function onEditHjInput(val) {
            const hj = parseInt(String(val).replace(/[^0-9]/g, '')) || 0;
            const hppEl = document.getElementById('prod-edit-hpp-display');
            const hpp = parseFloat(hppEl?.dataset.hpp || 0) || 0;
            const warn = document.getElementById('prod-edit-hj-warn');
            const marginEl = document.getElementById('prod-edit-margin-display');
            const fmtEl = document.getElementById('prod-edit-hj-fmt');
            if (!warn || !marginEl) return;
            if (fmtEl) fmtEl.textContent = hj > 0 ? idr(hj) : '';
            if (hj <= hpp || hj <= 0) {
              warn.style.display = 'block';
              marginEl.textContent = '—';
            } else {
              warn.style.display = 'none';
              marginEl.textContent = ((hj - hpp) / hj * 100).toFixed(1) + '%';
            }
          }

          function _recalcEditHpp() {
            let totalProp = 0;
            _editRows.forEach(r => { const c = calcRowCosts(r); totalProp += c.prop || 0; });
            const hppEl = document.getElementById('prod-edit-hpp-display');
            if (hppEl) { hppEl.textContent = idr(totalProp); hppEl.dataset.hpp = String(totalProp); }
            onEditHjInput(document.getElementById('prod-edit-hj')?.value || 0);
          }

          function onEditRowMat(id, val) {
            const r = _editRows.find((x) => x.id === id);
            if (r) {
              r.nama = val;
              r.satuan = '';
              const mat = M.find((x) => x.n === val);
              if (mat) r.satuan = mat.u || '';
            }
            document.getElementById('edit-rows-cont').innerHTML = _editRowsHTML();
          }
          function onEditRowQty(id, val) {
            const r = _editRows.find((x) => x.id === id);
            if (r) r.qty = val;
            _recalcEditHpp();
          }
          function onEditRowSat(id, val) {
            const r = _editRows.find((x) => x.id === id);
            if (r) r.satuan = val;
          }
          function removeEditRow(id) {
            _editRows = _editRows.filter((x) => x.id !== id);
            document.getElementById('edit-rows-cont').innerHTML = _editRowsHTML();
          }
          function addEditRow() {
            _editRows.push({
              id: _editRId++,
              nama: '',
              qty: '',
              satuan: '',
            });
            document.getElementById('edit-rows-cont').innerHTML = _editRowsHTML();
          }

          async function doUpdateProd() {
            const nama = document.getElementById('prod-edit-nama').value.trim();
            const foto_url = _prodFotos.length === 0 ? null : _prodFotos.length === 1 ? _prodFotos[0] : JSON.stringify(_prodFotos);
            const hjInput = parseInt(document.getElementById('prod-edit-hj').value.replace(/[^0-9]/g, '')) || 0;
            if (!nama) { toast('Nama wajib diisi', 'error'); return; }
            const p = PRODUCTS.find((x) => x.id === _prodDetailId);
            if (hjInput <= (p.hpp || 0) || hjInput <= 0) {
              toast('Harga jual harus lebih dari HPP', 'error');
              return;
            }
            const btn = document.getElementById('prod-edit-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menyimpan...';
            const pricing_model = document.getElementById('prod-edit-pricing-model')?.value || p.pricing_model || 'area';
            const kategori = document.getElementById('prod-edit-kategori')?.value.trim() || null;
            const kode_produk = document.getElementById('prod-edit-kode')?.value.trim() || null;
            const is_service = !!(document.getElementById('prod-edit-is-service')?.checked);
            const service_type = is_service ? (document.getElementById('prod-edit-service-type')?.value || 'in-house') : null;
            const rawItems = _editRows.length ? _editRows : (p.items || []);
            const validItems = rawItems.filter((r) => r && r.nama && r.nama.trim() !== '');
            const payload = {
              nama,
              kategori,
              kode_produk,
              lebar: p.lebar,
              tinggi: p.tinggi,
              hpp: parseFloat(document.getElementById('prod-edit-hpp-display')?.dataset?.hpp) || p.hpp,
              harga_jual: hjInput,
              jumlah_pcs: p.jumlah_pcs,
              foto_url,
              pricing_model,
              is_service,
              service_type,
              items: validItems.map(({ id, ...r }) => r),
            };
            try {
              const s = await api('PUT', `/products/${_prodDetailId}`, payload);
              const idx = PRODUCTS.findIndex((x) => x.id === _prodDetailId);
              if (idx >= 0) PRODUCTS[idx] = { ...PRODUCTS[idx], ...s };
              _prodEditMode = false;
              _renderProdModal();
              rProd();
              toast('Produk diupdate');
            } catch {
              toast('Gagal update produk', 'error');
            }
            btn.disabled = false;
            btn.innerHTML = 'Simpan Perubahan';
          }

          function deleteProdFromModal() {
            const p = PRODUCTS.find((x) => x.id === _prodDetailId);
            if (!p) return;
            showConfirm(
              'Hapus Produk?',
              `"${p.nama}" akan dihapus permanen.`,
              async () => {
                try {
                  await api('DELETE', `/products/${_prodDetailId}`);
                  PRODUCTS = PRODUCTS.filter((x) => x.id !== _prodDetailId);
                  cModal('mo-prod-detail');
                  rProd();
                  toast('Produk dihapus');
                } catch {
                  toast('Gagal hapus produk', 'error');
                }
              },
            );
          }

          // ── INIT ──
