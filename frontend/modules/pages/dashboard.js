          // ── DASHBOARD ──
          // Period finance dikunci ke bulan ini — picker Bulan Ini/Lalu/30 Hari dihapus
          // karena tiap ganti period nembak screening + /finance/cashflow (2 query
          // berat) ke Supabase gratisan. Cukup 1x fetch bulan ini saat dashboard dibuka.
          const _dashPeriod = 'this_month';

          function getDashRole() {
            if (isAdmin()) return 'admin';
            if (_userRoleCategory === 'design' || (hasPermission('timeline_design_actions') && !hasPermission('penjualan'))) return 'design';
            // Operator cetak/cutting (kind 'cutting') memakai dashboard produksi.
            if (_userRoleCategory === 'production' || _userRoleCategory === 'cutting' || (hasPermission('timeline_production_actions') && !hasPermission('penjualan'))) return 'production';
            if (_userRoleCategory === 'cs' || hasPermission('penjualan')) return 'cs';
            return 'ops';
          }

          function dashCanSeeFinance(role = getDashRole()) {
            return role === 'admin' || role === 'finance';
          }

          function setDashText(id, value) {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
          }

          function setDashHtml(id, value) {
            const el = document.getElementById(id);
            if (el) el.innerHTML = value;
          }

          function setDashCard(id, { label, value, sub, color, onclick }) {
            setDashHtml(`${id}-label`, label);
            setDashText(id === 'd-kpi-1' ? 'd-ord-aktif' : id === 'd-kpi-2' ? 'd-omzet' : 'd-laba', value);
            setDashText(id === 'd-kpi-1' ? 'd-kpi-1-sub' : id === 'd-kpi-2' ? 'd-omzet-sub' : 'd-laba-sub', sub);
            const valEl = document.getElementById(id === 'd-kpi-1' ? 'd-ord-aktif' : id === 'd-kpi-2' ? 'd-omzet' : 'd-laba');
            if (valEl && color) valEl.style.color = color;
            const card = document.getElementById(`${id}-card`);
            if (card && onclick) card.setAttribute('onclick', onclick);
          }

          function dashOrdersByRole(role = getDashRole()) {
            if (role === 'design') {
              return ORDERS.filter(o => ['confirmed','design_in_progress','design_review','revision_requested','design_approved'].includes(o.status));
            }
            if (role === 'production') {
              return ORDERS.filter(o => ['ready_for_production','ready_for_assembly','in_production','production_done','handover_pending','picked_up','installation_scheduled','installation_done'].includes(o.status));
            }
            if (role === 'cs') {
              return ORDERS.filter(o => !['cancelled','done'].includes(o.status));
            }
            return ORDERS;
          }

          function dashCountStatuses(keys, orders = ORDERS) {
            return orders.filter(o => keys.includes(o.status)).length;
          }

          // Order belum dikonfirmasi (draft/negosiasi) & batal tidak dihitung sebagai piutang
          // — samakan dgn rOrdSummary() di orders-list.js.
          const _piutangSkipStatus = new Set(['cancelled', 'draft', 'negotiation']);

          function dashOutstanding() {
            let total = 0, count = 0;
            ORDERS.forEach(o => {
              if (_piutangSkipStatus.has(o.status)) return;
              const sisa = (o._total || 0) - (o._paid || 0);
              if (sisa > 0) { total += sisa; count++; }
            });
            return { total, count };
          }

          function dashOverdueCount(orders = ORDERS) {
            if (typeof _ordOverdueSet !== 'undefined' && orders === ORDERS) return _ordOverdueSet.size;
            const now = new Date();
            return orders.filter(o => window.AppWorkflow.isOrderOverdue(o, now)).length;
          }

          function dashLowStockMaterials() {
            return M.filter(m => m.j !== 'jasa' && Number(m.sm || 0) > 0 && Number(m.sq || 0) < Number(m.sm || 0));
          }

          // ── Dashboard customize: free grid — drag-reorder + resize (col & row span) ──
          // Grid 12-kolom, tiap card tile fixed-row-height. Di edit mode: seret header
          // buat pindah (pointer-based, live reorder), tarik pojok kanan-bawah buat
          // resize span kolom (2..12) & baris (2..12). State (order + hidden + span
          // per card) disimpan di localStorage — nol backend. Konsep: card bisa bebas
          // dijejer 4/3/2/1 per baris sesuai lebar yang diatur user.
          const DASH_LAYOUT_KEY = 'lacos_dash_layout_v3';
          const DASH_COLS = 12;
          const DASH_BLOCKS_DEFAULT = ['kpi-1', 'kpi-2', 'kpi-3', 'health-hutang', 'health-piutang', 'health-overdue', 'chart-trend', 'chart-pipeline', 'chart-intake', 'chart-piutang-aging', 'chart-cashflow', 'cs-tasks', 'recent-orders', 'attn-noprice', 'stats-summary'];
          // Span default per card (col, row). Row = kelipatan --dash-row-h (78px).
          const DASH_DEFAULT_SPANS = {
            'kpi-1': { col: 4, row: 2 }, 'kpi-2': { col: 4, row: 2 }, 'kpi-3': { col: 4, row: 2 },
            'health-hutang': { col: 4, row: 2 }, 'health-piutang': { col: 4, row: 2 }, 'health-overdue': { col: 4, row: 2 },
            'chart-trend': { col: 7, row: 3 }, 'chart-pipeline': { col: 5, row: 3 },
            'chart-intake': { col: 12, row: 3 }, 'chart-piutang-aging': { col: 6, row: 3 }, 'chart-cashflow': { col: 6, row: 3 },
            'cs-tasks': { col: 12, row: 3 }, 'recent-orders': { col: 12, row: 4 },
            'attn-noprice': { col: 6, row: 3 }, 'stats-summary': { col: 6, row: 3 },
          };
          const DASH_BLOCK_LABELS = {
            'kpi-1': 'Order Aktif', 'kpi-2': 'Omzet', 'kpi-3': 'Neto Tanpa HPP',
            'health-hutang': 'Hutang Belum Lunas', 'health-piutang': 'Piutang Outstanding', 'health-overdue': 'Deadline Terlewat',
            'chart-trend': 'Trend Revenue/Order', 'chart-pipeline': 'Order Pipeline',
            'chart-intake': 'Order Masuk vs Selesai', 'chart-piutang-aging': 'Piutang Aging', 'chart-cashflow': 'Cashflow Masuk/Keluar',
            'cs-tasks': 'Status Tugas CS', 'recent-orders': 'Order Terbaru',
            'attn-noprice': 'Perlu Perhatian', 'stats-summary': 'Data Ringkas',
          };
          let _dashEditMode = false;

          function _dashClamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

          function _dashLoadLayout() {
            let saved = null;
            try { saved = JSON.parse(localStorage.getItem(DASH_LAYOUT_KEY) || 'null'); } catch { /* corrupt/blocked storage — pakai default */ }
            const order = Array.isArray(saved?.order) ? saved.order.filter(id => DASH_BLOCKS_DEFAULT.includes(id)) : [];
            DASH_BLOCKS_DEFAULT.forEach(id => { if (!order.includes(id)) order.push(id); }); // block baru (update berikutnya) otomatis nempel di akhir
            const hidden = Array.isArray(saved?.hidden) ? saved.hidden.filter(id => DASH_BLOCKS_DEFAULT.includes(id)) : [];
            const spans = (saved && typeof saved.spans === 'object' && saved.spans) ? saved.spans : {};
            return { order, hidden, spans };
          }

          function _dashSaveLayout(layout) {
            try { localStorage.setItem(DASH_LAYOUT_KEY, JSON.stringify(layout)); } catch { /* storage penuh/disabled — abaikan, sesi ini tetap jalan */ }
          }

          function _dashSpanOf(id, layout) {
            const def = DASH_DEFAULT_SPANS[id] || { col: 6, row: 3 };
            const s = layout.spans[id] || {};
            return {
              col: _dashClamp(Number(s.col) || def.col, 2, DASH_COLS),
              row: _dashClamp(Number(s.row) || def.row, 2, 12),
            };
          }

          function dashApplyLayout() {
            const container = document.getElementById('dash-blocks');
            if (!container) return;
            const layout = _dashLoadLayout();
            layout.order.forEach(id => {
              const el = container.querySelector(`[data-block="${id}"]`);
              if (el) container.appendChild(el);
            });
            container.querySelectorAll('.dash-block').forEach(el => {
              const id = el.getAttribute('data-block');
              el.setAttribute('data-hidden', layout.hidden.includes(id) ? 'true' : 'false');
              const span = _dashSpanOf(id, layout);
              el.style.gridColumn = `span ${span.col}`;
              el.style.gridRow = `span ${span.row}`;
            });
          }

          // Charts pakai height:100% dalam card fixed-height — dispatch resize biar
          // ApexCharts remeasure container-nya (debounced) tiap layout berubah.
          let _dashResizeRaf = 0;
          function _dashRefitCharts() {
            cancelAnimationFrame(_dashResizeRaf);
            _dashResizeRaf = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
          }

          // ResizeObserver di grid — jaring pengaman: chart selalu refit tiap grid/card
          // berubah ukuran (resize card, toggle sidebar, dsb), bukan cuma pas event
          // yang kita dispatch manual. Debounced biar nggak spam re-render pas drag.
          let _dashGridRO = null;
          let _dashROdebounce = 0;
          function _dashObserveGrid() {
            const container = document.getElementById('dash-blocks');
            if (!container || _dashGridRO || typeof ResizeObserver === 'undefined') return;
            _dashGridRO = new ResizeObserver(() => {
              clearTimeout(_dashROdebounce);
              _dashROdebounce = setTimeout(() => window.dispatchEvent(new Event('resize')), 120);
            });
            _dashGridRO.observe(container);
          }

          function dashRenderBlockControls() {
            const container = document.getElementById('dash-blocks');
            if (!container) return;
            const layout = _dashLoadLayout();
            container.querySelectorAll('.dash-block').forEach(el => {
              const id = el.getAttribute('data-block');
              const hidden = layout.hidden.includes(id);
              let ov = el.querySelector('.dash-ov');
              if (!ov) {
                ov = document.createElement('div');
                ov.className = 'dash-ov';
                el.appendChild(ov);
              }
              ov.innerHTML = `
                <div class="dash-ov-bar" data-dash-drag>
                  <span class="dash-ov-grip">⠿</span>
                  <span class="dash-ov-title">${esc(DASH_BLOCK_LABELS[id] || id)}</span>
                  <button type="button" class="dash-ov-eye" data-dash-eye title="${hidden ? 'Tampilkan' : 'Sembunyikan'}">${hidden ? 'Tampilkan' : 'Sembunyikan'}</button>
                </div>
                <span class="dash-ov-resize" data-dash-resize title="Tarik buat ubah ukuran"></span>
              `;
            });
          }

          function dashToggleBlockHidden(id) {
            const layout = _dashLoadLayout();
            const idx = layout.hidden.indexOf(id);
            if (idx >= 0) layout.hidden.splice(idx, 1); else layout.hidden.push(id);
            _dashSaveLayout(layout);
            dashApplyLayout();
            dashRenderBlockControls();
            _dashRefitCharts();
          }

          function dashResetLayout() {
            try { localStorage.removeItem(DASH_LAYOUT_KEY); } catch { /* ignore */ }
            dashApplyLayout();
            dashRenderBlockControls();
            _dashRefitCharts();
          }

          function dashToggleCustomize() {
            _dashEditMode = !_dashEditMode;
            const container = document.getElementById('dash-blocks');
            const btn = document.getElementById('d-customize-btn');
            const resetBtn = document.getElementById('d-customize-reset');
            if (container) container.classList.toggle('dash-editing', _dashEditMode);
            if (btn) { btn.classList.toggle('on', _dashEditMode); btn.title = _dashEditMode ? 'Selesai Atur' : 'Atur Dashboard'; }
            if (resetBtn) resetBtn.style.display = _dashEditMode ? '' : 'none';
            if (_dashEditMode) { dashApplyLayout(); dashRenderBlockControls(); _dashInitInteractions(); }
          }

          // Pointer-based drag (pindah) + resize (span) — satu handler set, bound sekali.
          let _dashDrag = null;   // { el, id, ghost, offX, offY }
          let _dashResize = null; // { el, id, startX, startY, startCol, startRow, cellW, cellH }

          function _dashInitInteractions() {
            const container = document.getElementById('dash-blocks');
            if (!container || container._dashBound) return;
            container._dashBound = true;

            container.addEventListener('pointerdown', (e) => {
              if (!_dashEditMode) return;
              const eyeBtn = e.target.closest('[data-dash-eye]');
              if (eyeBtn) {
                e.preventDefault(); e.stopPropagation();
                const block = eyeBtn.closest('.dash-block');
                if (block) dashToggleBlockHidden(block.getAttribute('data-block'));
                return;
              }
              const resizeH = e.target.closest('[data-dash-resize]');
              if (resizeH) { _dashStartResize(e, resizeH.closest('.dash-block')); return; }
              const dragBar = e.target.closest('[data-dash-drag]');
              if (dragBar) { _dashStartDrag(e, dragBar.closest('.dash-block')); return; }
            });
          }

          function _dashStartDrag(e, el) {
            if (!el || e.button !== 0) return;
            e.preventDefault();
            const container = document.getElementById('dash-blocks');
            const id = el.getAttribute('data-block');
            const rect = el.getBoundingClientRect();
            const ghost = el.cloneNode(true);
            ghost.classList.add('dash-ghost');
            ghost.style.width = rect.width + 'px';
            ghost.style.height = rect.height + 'px';
            ghost.style.left = rect.left + 'px';
            ghost.style.top = rect.top + 'px';
            document.body.appendChild(ghost);
            el.classList.add('dash-drag-src');
            document.body.classList.add('dash-dragging');
            _dashDrag = { el, id, ghost, offX: e.clientX - rect.left, offY: e.clientY - rect.top };
            window.addEventListener('pointermove', _dashOnDragMove);
            window.addEventListener('pointerup', _dashOnDragEnd);
            window.addEventListener('pointercancel', _dashOnDragEnd);
            window.addEventListener('blur', _dashOnDragEnd); // alt+tab / kehilangan fokus di tengah drag → jangan biarin ghost nyangkut
          }
          function _dashOnDragMove(e) {
            if (!_dashDrag) return;
            const container = document.getElementById('dash-blocks');
            _dashDrag.ghost.style.left = (e.clientX - _dashDrag.offX) + 'px';
            _dashDrag.ghost.style.top = (e.clientY - _dashDrag.offY) + 'px';
            const under = document.elementFromPoint(e.clientX, e.clientY);
            const target = under && under.closest('.dash-block');
            if (target && target !== _dashDrag.el && !target.classList.contains('dash-ghost')) {
              const r = target.getBoundingClientRect();
              const before = (e.clientX < r.left + r.width / 2);
              container.insertBefore(_dashDrag.el, before ? target : target.nextSibling);
            }
          }
          function _dashOnDragEnd() {
            if (!_dashDrag) return;
            const container = document.getElementById('dash-blocks');
            _dashDrag.ghost.remove();
            _dashDrag.el.classList.remove('dash-drag-src');
            document.body.classList.remove('dash-dragging');
            window.removeEventListener('pointermove', _dashOnDragMove);
            window.removeEventListener('pointerup', _dashOnDragEnd);
            window.removeEventListener('pointercancel', _dashOnDragEnd);
            window.removeEventListener('blur', _dashOnDragEnd);
            const order = [...container.querySelectorAll('.dash-block')].map(el => el.getAttribute('data-block'));
            const layout = _dashLoadLayout();
            layout.order = order;
            _dashSaveLayout(layout);
            _dashDrag = null;
            _dashRefitCharts();
          }

          function _dashStartResize(e, el) {
            if (!el || e.button !== 0) return;
            e.preventDefault(); e.stopPropagation();
            const container = document.getElementById('dash-blocks');
            const id = el.getAttribute('data-block');
            const layout = _dashLoadLayout();
            const span = _dashSpanOf(id, layout);
            const gap = parseFloat(getComputedStyle(container).columnGap) || 14;
            const rowH = parseFloat(getComputedStyle(container).gridAutoRows) || 78;
            const cellW = (container.clientWidth - gap * (DASH_COLS - 1)) / DASH_COLS;
            _dashResize = { el, id, startX: e.clientX, startY: e.clientY, startCol: span.col, startRow: span.row, cellW: cellW + gap, cellH: rowH + gap };
            if (e.pointerId != null && el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
            window.addEventListener('pointermove', _dashOnResizeMove);
            window.addEventListener('pointerup', _dashOnResizeEnd);
            window.addEventListener('pointercancel', _dashOnResizeEnd);
            window.addEventListener('blur', _dashOnResizeEnd);
          }
          function _dashOnResizeMove(e) {
            if (!_dashResize) return;
            const dx = e.clientX - _dashResize.startX, dy = e.clientY - _dashResize.startY;
            const col = _dashClamp(Math.round((_dashResize.startCol * _dashResize.cellW + dx) / _dashResize.cellW), 2, DASH_COLS);
            const row = _dashClamp(Math.round((_dashResize.startRow * _dashResize.cellH + dy) / _dashResize.cellH), 2, 12);
            _dashResize.el.style.gridColumn = `span ${col}`;
            _dashResize.el.style.gridRow = `span ${row}`;
            _dashResize._col = col; _dashResize._row = row;
            // NB: chart TIDAK di-refit tiap move (dispatch resize per-move = janky/berat) —
            // grid update live udah kasih feedback halus, chart refit sekali pas selesai.
          }
          function _dashOnResizeEnd() {
            if (!_dashResize) return;
            const layout = _dashLoadLayout();
            layout.spans[_dashResize.id] = { col: _dashResize._col || _dashResize.startCol, row: _dashResize._row || _dashResize.startRow };
            _dashSaveLayout(layout);
            window.removeEventListener('pointermove', _dashOnResizeMove);
            window.removeEventListener('pointerup', _dashOnResizeEnd);
            window.removeEventListener('pointercancel', _dashOnResizeEnd);
            window.removeEventListener('blur', _dashOnResizeEnd);
            _dashResize = null;
            _dashRefitCharts();
          }

          // ApexCharts area chart (dataviz skill standard, via AppChartTheme). Instance
          // di-reuse antar-render (destroy cuma kalau div-nya lepas dari DOM).
          let _dashAreaChart = null;
          let _dashChartLibReady = false;

          // Lib loader dipakai bersama semua chart dashboard — sekali fetch+apply,
          // dipakai ulang oleh drawDashArea() dan chart-chart baru di bawah.
          async function _dashEnsureCharts() {
            if (_dashChartLibReady) return;
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.APEXCHARTS);
            AppChartTheme.apply();
            _dashChartLibReady = true;
          }

          // opts.seriesName/opts.currency — chart ini dipakai ulang buat dua konteks beda:
          // jumlah order per hari (rDashOperationalTrend, default) dan nominal Rupiah
          // pemasukan (rDashFinance). Dulu label tooltip & format angka ke-hardcode 'Order'
          // + angka mentah — makanya di chart Revenue tooltip-nya nunjukin "Order: 39296098"
          // padahal itu Rupiah. Sekarang label & formatter ikut opts.
          // opts.series2 — series kedua opsional {name, data, color}, dipakai rDashFinance
          // buat nampilin Pengeluaran (merah) bareng Pemasukan (biru) di chart yang sama.
          // Sparkline (sumbu+legend disembunyikan) dimatiin otomatis kalau ada series2 —
          // 2 garis tanpa legend bakal ambigu warna mana yang mana.
          async function drawDashArea(vals, labels, emptyText = 'Belum ada data', opts = {}) {
            const seriesName = opts.seriesName || 'Order';
            // Tooltip pakai idr() (angka persis) — beda dari label sumbu-y yang pakai idrK()
            // (ringkas, Rp jt/rb) biar gak numpuk di ruang sempit. Precision buat tooltip,
            // ringkas buat axis.
            const valueFormatter = opts.currency ? (v) => idr(v) : (v) => Math.round(v).toLocaleString('id-ID');
            const series2 = opts.series2 || null;
            const wrapEl = document.getElementById('d-area-chart');
            const emptyEl = document.getElementById('d-area-empty');
            const fromEl = document.getElementById('d-spark-from');
            const toEl = document.getElementById('d-spark-to');
            // Caption from/to di bawah chart cuma relevan buat sparkline (sumbu disembunyikan
            // total) — begitu ada series2, sumbu-x sendiri udah nunjukin label lengkap tiap
            // hari, caption itu jadi info dobel (mubazir).
            const sparkLabelsEl = wrapEl?.closest('.card')?.querySelector('.spark-labels');
            if (sparkLabelsEl) sparkLabelsEl.style.display = series2 ? 'none' : '';
            if (!wrapEl) return;

            if (_dashAreaChart && !document.body.contains(wrapEl)) {
              _dashAreaChart.destroy();
              _dashAreaChart = null;
            }

            const hasData = vals.some(v => v > 0) || (series2 && series2.data.some(v => v > 0));
            if (!vals.length || !hasData) {
              if (_dashAreaChart) { _dashAreaChart.destroy(); _dashAreaChart = null; }
              wrapEl.style.display = 'none';
              if (emptyEl) { emptyEl.style.display = 'flex'; emptyEl.textContent = emptyText; }
              if (fromEl) fromEl.textContent = labels[0] || '—';
              if (toEl) toEl.textContent = labels[labels.length - 1] || '—';
              return;
            }
            wrapEl.style.display = '';
            if (emptyEl) emptyEl.style.display = 'none';

            await _dashEnsureCharts();

            const color = AppChartTheme.categorical(0); // blue — lanjutan peran var(--info) lama
            const colors = series2 ? [color, series2.color || AppChartTheme.categorical(5)] : [color];
            const seriesArr = series2
              ? [{ name: seriesName, data: vals }, { name: series2.name, data: series2.data }]
              : [{ name: seriesName, data: vals }];
            const legendOpt = { show: !!series2, position: 'top', horizontalAlign: 'left', onItemClick: { toggleDataSeries: false } };
            // 30 label harian penuh numpuk kalau semua ditulis — tickAmount batasin jumlah
            // yang tampil (ApexCharts otomatis pilih yang merata), y-axis pakai format ringkas
            // (Rp jt/rb) biar "20000000" gak makan tempat & bikin label lain kepotong.
            const xaxisOpt = series2 ? { categories: labels, tickAmount: 6 } : { categories: labels };
            const yaxisOpt = series2 ? { labels: { formatter: (v) => idrK(v) }, tickAmount: 4, forceNiceScale: true } : undefined;

            if (_dashAreaChart) {
              // yaxis hanya dikirim kalau terisi: `yaxis: undefined` menimpa config.yaxis di
              // ApexCharts 5.5 → updateSeries gagal dan grafik satu seri (non-Admin) KOSONG saat
              // Dashboard dibuka ulang (Dashboard → Timeline → Dashboard).
              _dashAreaChart.updateOptions({
                colors,
                fill: { colors },
                xaxis: xaxisOpt,
                ...(yaxisOpt ? { yaxis: yaxisOpt } : {}),
                legend: legendOpt,
                tooltip: { x: { show: !!series2 }, y: { formatter: valueFormatter } },
              });
              _dashAreaChart.updateSeries(seriesArr);
            } else {
              _dashAreaChart = new ApexCharts(wrapEl, {
                // height:'100%' — card grid fixed-row-height kasih .chart-wrap tinggi
                // definit (flex:1), jadi '100%' aman. Refit saat resize via _dashRefitCharts.
                // sparkline cuma buat kasus 1 series (sumbu+legend disembunyikan) — 2 series
                // butuh legend biar biru/merah kebedain.
                chart: { type: 'area', height: '100%', sparkline: { enabled: !series2 } },
                series: seriesArr,
                xaxis: xaxisOpt,
                yaxis: yaxisOpt,
                colors,
                fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: series2 ? 0.22 : 0.35, opacityTo: 0.02 }, colors },
                stroke: { width: 2, curve: 'smooth' },
                legend: legendOpt,
                tooltip: { x: { show: !!series2 }, y: { formatter: valueFormatter } },
              });
              _dashAreaChart.render();
            }
            if (fromEl) fromEl.textContent = labels[0] || '—';
            if (toEl) toEl.textContent = labels[labels.length - 1] || '—';
          }

          function rDashOperationalTrend(role = getDashRole()) {
            const now = new Date();
            const start = new Date(now); start.setDate(start.getDate() - 29);
            start.setHours(0,0,0,0);
            const orders = dashOrdersByRole(role);
            const vals = [];
            const labels = [];
            for (let i = 0; i < 30; i++) {
              const d = new Date(start); d.setDate(start.getDate() + i);
              const key = d.toISOString().slice(0, 10);
              vals.push(orders.filter(o => (o.created_at || '').slice(0, 10) === key).length);
              labels.push(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }));
            }
            drawDashArea(vals, labels, 'Belum ada order baru');
          }

          // Order Masuk vs Selesai 30 hari (admin + cs) — bar 2 series, company-wide
          // (bukan role-scoped) biar CS & admin lihat funnel yang sama.
          //
          // "Masuk" = created_at, exclude draft — draft lahir seketika tiap tombol
          // "+ Buat Order" dipencet (termasuk klik salah/iseng), jadi noise kalau ikut
          // dihitung. negotiation tetap dihitung (lead beneran, cuma belum deal).
          // "Selesai" = updated_at pada order status done — aman dipakai krn done itu
          // status terminal/immutable (CLAUDE.md), jadi updated_at pasti = tanggal selesai.
          let _dashIntakeChart = null;

          async function rDashIntakeTrend() {
            const wrapEl = document.getElementById('d-intake-chart');
            if (!wrapEl) return;
            const now = new Date();
            const start = new Date(now); start.setDate(start.getDate() - 29);
            start.setHours(0, 0, 0, 0);
            const labels = [];
            const masuk = [];
            const selesai = [];
            for (let i = 0; i < 30; i++) {
              const d = new Date(start); d.setDate(start.getDate() + i);
              const key = d.toISOString().slice(0, 10);
              masuk.push(ORDERS.filter(o => o.status !== 'draft' && (o.created_at || '').slice(0, 10) === key).length);
              selesai.push(ORDERS.filter(o => o.status === 'done' && (o.updated_at || '').slice(0, 10) === key).length);
              labels.push(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }));
            }
            await _dashEnsureCharts();
            const colors = AppChartTheme.categoricalSet(2);
            const series = [
              { name: 'Order Masuk', data: masuk },
              { name: 'Order Selesai', data: selesai },
            ];
            if (_dashIntakeChart) {
              _dashIntakeChart.updateOptions({ xaxis: { categories: labels } });
              _dashIntakeChart.updateSeries(series);
            } else {
              _dashIntakeChart = new ApexCharts(wrapEl, {
                chart: { type: 'bar', height: '100%' },
                series,
                xaxis: { categories: labels, tickAmount: 6 },
                colors,
                plotOptions: { bar: { columnWidth: '65%', borderRadius: 3 } },
                stroke: { width: 0 },
                // toggleDataSeries:false — klik legend biasanya nyembunyiin series (default
                // ApexCharts), gampang ke-klik nggak sengaja pas geser card & bikin bingung
                // ("kok Order Selesai ilang") krn ini data bisnis, bukan chart eksploratif.
                legend: { show: true, position: 'top', horizontalAlign: 'left', onItemClick: { toggleDataSeries: false } },
              });
              _dashIntakeChart.render();
            }
          }

          // Piutang aging (admin) — donut, 3 bucket berdasar jarak ke deadline. Reuse
          // token status (bukan warna kategorikal) — ini makna "polaritas", bukan identitas.
          let _dashPiutangAgingChart = null;

          async function drawDashPiutangAging(buckets) {
            const wrapEl = document.getElementById('d-piutang-aging-chart');
            const emptyEl = document.getElementById('d-piutang-aging-empty');
            if (!wrapEl) return;
            const series = [buckets.lancar, buckets.mendekati, buckets.overdue];
            const total = series.reduce((a, b) => a + b, 0);
            if (!total) {
              if (_dashPiutangAgingChart) { _dashPiutangAgingChart.destroy(); _dashPiutangAgingChart = null; }
              wrapEl.style.display = 'none';
              if (emptyEl) emptyEl.style.display = 'flex';
              return;
            }
            wrapEl.style.display = '';
            if (emptyEl) emptyEl.style.display = 'none';
            await _dashEnsureCharts();
            const colors = [AppChartTheme.status('good'), AppChartTheme.status('warning'), AppChartTheme.status('critical')];
            const labels = ['Lancar', 'Jatuh Tempo ≤7 Hari', 'Overdue'];
            if (_dashPiutangAgingChart) {
              _dashPiutangAgingChart.updateOptions({ colors });
              _dashPiutangAgingChart.updateSeries(series);
            } else {
              _dashPiutangAgingChart = new ApexCharts(wrapEl, {
                chart: { type: 'donut', height: '100%' },
                series,
                labels,
                colors,
                dataLabels: { enabled: false },
                legend: { show: true, position: 'bottom' },
                tooltip: { y: { formatter: (v) => idrK(v) } },
              });
              _dashPiutangAgingChart.render();
            }
          }

          const _DASH_MONTHS_ID_SHORT = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
          // Rollup harian (dari /finance/cashflow?granularity=day) → bulanan, client-side —
          // dipakai drawDashCashflow biar tetap "per bulan" tanpa nembak query kedua.
          function _dashAggregateMonthly(dailyEntries) {
            const map = new Map();
            (dailyEntries || []).forEach((e) => {
              const key = (e.period || '').slice(0, 7); // YYYY-MM dari YYYY-MM-DD
              if (!key) return;
              if (!map.has(key)) map.set(key, { period: key, inflow: 0, outflow: 0 });
              const m = map.get(key);
              m.inflow += e.inflow || 0;
              m.outflow += e.outflow || 0;
            });
            return [...map.values()].map((m) => {
              const [y, mo] = m.period.split('-');
              return { ...m, label: `${_DASH_MONTHS_ID_SHORT[parseInt(mo) - 1]} ${y}` };
            });
          }

          // Cashflow masuk vs keluar (admin) — reuse data yang sudah di-fetch rDashFinance,
          // nol network call tambahan. 2 series identitas → categorical.
          let _dashCashflowChart = null;

          async function drawDashCashflow(months) {
            const wrapEl = document.getElementById('d-cashflow-chart');
            const emptyEl = document.getElementById('d-cashflow-empty');
            if (!wrapEl) return;
            if (!months.length) {
              if (_dashCashflowChart) { _dashCashflowChart.destroy(); _dashCashflowChart = null; }
              wrapEl.style.display = 'none';
              if (emptyEl) emptyEl.style.display = 'flex';
              return;
            }
            wrapEl.style.display = '';
            if (emptyEl) emptyEl.style.display = 'none';
            await _dashEnsureCharts();
            const colors = [AppChartTheme.categorical(0), AppChartTheme.categorical(5)]; // blue / red
            const labels = months.map(mo => mo.label);
            const series = [
              { name: 'Masuk', data: months.map(mo => mo.inflow || 0) },
              { name: 'Keluar', data: months.map(mo => mo.outflow || 0) },
            ];
            if (_dashCashflowChart) {
              _dashCashflowChart.updateOptions({ xaxis: { categories: labels } });
              _dashCashflowChart.updateSeries(series);
            } else {
              _dashCashflowChart = new ApexCharts(wrapEl, {
                chart: { type: 'bar', height: '100%' },
                series,
                xaxis: { categories: labels },
                colors,
                plotOptions: { bar: { columnWidth: '55%', borderRadius: 4 } },
                legend: { show: true, position: 'top', horizontalAlign: 'left', onItemClick: { toggleDataSeries: false } },
                // y-axis pakai format ringkas (Rp jt/rb) — angka mentah "20000000" kepanjangan,
                // numpuk jadi blob pas card compact. tickAmount dibatasi biar label nggak padat.
                yaxis: { labels: { formatter: (v) => idrK(v) }, tickAmount: 4, forceNiceScale: true },
                tooltip: { y: { formatter: (v) => idrK(v) } },
              });
              _dashCashflowChart.render();
            }
          }

          // Status tugas CS (cs only) — bar horizontal, makna polaritas → reuse token status.
          let _dashCsTasksChart = null;

          async function rDashCsTasksChart() {
            const wrapEl = document.getElementById('d-cstasks-chart');
            const emptyEl = document.getElementById('d-cstasks-empty');
            if (!wrapEl) return;
            let buckets = { overdue: 0, dueSoon: 0, onTrack: 0, done: 0 };
            try {
              const data = await api('GET', '/tasks?role=cs');
              const tasks = Array.isArray(data) ? data : [];
              const now = new Date();
              tasks.forEach(t => {
                if (t.status === 'done') { buckets.done++; return; }
                if (!t.due_at) { buckets.onTrack++; return; }
                const d = new Date(t.due_at);
                if (d < now) buckets.overdue++;
                else if (d - now < 2 * 86400000) buckets.dueSoon++;
                else buckets.onTrack++;
              });
            } catch {
              if (emptyEl) { emptyEl.style.display = 'flex'; emptyEl.textContent = 'Gagal memuat tugas'; }
              wrapEl.style.display = 'none';
              return;
            }
            const total = buckets.overdue + buckets.dueSoon + buckets.onTrack + buckets.done;
            if (!total) {
              if (_dashCsTasksChart) { _dashCsTasksChart.destroy(); _dashCsTasksChart = null; }
              wrapEl.style.display = 'none';
              if (emptyEl) { emptyEl.style.display = 'flex'; emptyEl.textContent = 'Belum ada tugas'; }
              return;
            }
            wrapEl.style.display = '';
            if (emptyEl) emptyEl.style.display = 'none';
            await _dashEnsureCharts();
            const labels = ['Overdue', 'Jatuh Tempo <2 Hari', 'On Track', 'Selesai'];
            const series = [{ name: 'Tugas', data: [buckets.overdue, buckets.dueSoon, buckets.onTrack, buckets.done] }];
            const colors = [AppChartTheme.status('critical'), AppChartTheme.status('warning'), AppChartTheme.status('good'), '#6b7280'];
            if (_dashCsTasksChart) {
              _dashCsTasksChart.updateSeries(series);
            } else {
              _dashCsTasksChart = new ApexCharts(wrapEl, {
                chart: { type: 'bar', height: '100%' },
                series,
                xaxis: { categories: labels },
                colors,
                plotOptions: { bar: { horizontal: true, distributed: true, borderRadius: 4, barHeight: '60%' } },
                legend: { show: false },
                dataLabels: { enabled: true },
              });
              _dashCsTasksChart.render();
            }
          }

          function rDashRoleLayout(role = getDashRole()) {
            const finance = dashCanSeeFinance(role);
            const trendBtn = document.querySelector('#d-trend-card .btn');
            const labels = {
              admin: {
                sub: 'Ringkasan aktivitas & data',
                trendTitle: 'Arus Kas 30 Hari',
                trendSub: 'Pemasukan vs pengeluaran harian',
                trendGo: 'keuangan',
                pipelineTitle: 'Order Pipeline',
                pipelineSub: 'Distribusi status saat ini',
                ordersTitle: 'Order Terbaru',
                ordersSub: '5 order terakhir masuk',
                attnTitle: 'Perlu Perhatian',
                statsTitle: 'Data Ringkas',
                statsSub: 'Statistik keseluruhan',
              },
              cs: {
                sub: 'Fokus order, customer, dan tagihan',
                trendTitle: 'Order Masuk 30 Hari',
                trendSub: 'Jumlah order baru per hari',
                trendGo: 'penjualan',
                pipelineTitle: 'Pipeline Order',
                pipelineSub: 'Order aktif yang perlu dipantau',
                ordersTitle: 'Order Aktif Terbaru',
                ordersSub: '5 order aktif terbaru',
                attnTitle: 'Perlu Ditagih',
                statsTitle: 'Ringkasan CS',
                statsSub: 'Customer dan order aktif',
              },
              design: {
                sub: 'Fokus antrian desain dan revisi',
                trendTitle: 'Beban Desain 30 Hari',
                trendSub: 'Order desain baru per hari',
                trendGo: 'timeline',
                pipelineTitle: 'Pipeline Desain',
                pipelineSub: 'Status pekerjaan desain',
                ordersTitle: 'Prioritas Desain',
                ordersSub: 'Order desain terbaru',
                attnTitle: 'Brief & Revisi',
                statsTitle: 'Ringkasan Desain',
                statsSub: 'Antrian dan checklist desain',
              },
              production: {
                sub: 'Fokus produksi, finalisasi, dan material',
                trendTitle: 'Beban Produksi 30 Hari',
                trendSub: 'Order produksi baru per hari',
                trendGo: 'timeline',
                pipelineTitle: 'Pipeline Produksi & Finalisasi',
                pipelineSub: 'Status produksi dan koordinasi CS',
                ordersTitle: 'Prioritas Produksi',
                ordersSub: 'Order produksi terbaru',
                attnTitle: 'Material Perlu Dicek',
                statsTitle: 'Ringkasan Produksi',
                statsSub: 'Produksi, pemasangan, dan stok',
              },
              ops: {
                sub: 'Ringkasan pekerjaan Anda',
                trendTitle: 'Order 30 Hari',
                trendSub: 'Jumlah order baru per hari',
                trendGo: 'timeline',
                pipelineTitle: 'Pipeline',
                pipelineSub: 'Status pekerjaan saat ini',
                ordersTitle: 'Order Terbaru',
                ordersSub: '5 order terbaru',
                attnTitle: 'Perlu Perhatian',
                statsTitle: 'Data Ringkas',
                statsSub: 'Statistik pekerjaan',
              },
            }[role] || {};
            const pageSub = document.querySelector('#page-dash .psub');
            if (pageSub && labels.sub) pageSub.textContent = labels.sub;
            setDashText('d-trend-title', labels.trendTitle || 'Order 30 Hari');
            setDashText('d-trend-sub', labels.trendSub || 'Jumlah order baru per hari');
            if (trendBtn) trendBtn.setAttribute('onclick', `go('${labels.trendGo || 'timeline'}')`);
            setDashText('d-pipeline-title', labels.pipelineTitle || 'Pipeline');
            setDashText('d-pipeline-sub', labels.pipelineSub || 'Status pekerjaan saat ini');
            setDashText('d-orders-title', labels.ordersTitle || 'Order Terbaru');
            setDashText('d-orders-sub', labels.ordersSub || '5 order terbaru');
            setDashText('d-attn-title', labels.attnTitle || 'Perlu Perhatian');
            setDashText('d-stats-title', labels.statsTitle || 'Data Ringkas');
            setDashText('d-stats-sub', labels.statsSub || 'Statistik pekerjaan');
            const labaBadge = document.getElementById('d-laba-badge');
            if (labaBadge && !finance) labaBadge.innerHTML = '';
            const progWrap = document.getElementById('d-omzet-prog-wrap');
            if (progWrap && !finance) progWrap.innerHTML = '';

            // Chart baru (dataviz skill, ApexCharts) — visibilitas per role di-set di
            // wrapper .dash-block-nya langsung (bukan card di dalamnya), biar nggak
            // nyisain slot grid kosong pas card-nya disembunyikan.
            const dashBlock = (id) => document.querySelector(`.dash-block[data-block="${id}"]`);
            const intakeBlock = dashBlock('chart-intake');
            if (intakeBlock) intakeBlock.style.display = (role === 'admin' || role === 'cs') ? '' : 'none';
            const piutangAgingBlock = dashBlock('chart-piutang-aging');
            if (piutangAgingBlock) piutangAgingBlock.style.display = role === 'admin' ? '' : 'none';
            const cashflowBlock = dashBlock('chart-cashflow');
            if (cashflowBlock) cashflowBlock.style.display = role === 'admin' ? '' : 'none';
            const csTasksBlock = dashBlock('cs-tasks');
            if (csTasksBlock) csTasksBlock.style.display = role === 'cs' ? '' : 'none';
          }

          function rDashRoleKpis(role, roleOrders) {
            if (role === 'admin') {
              setDashCard('d-kpi-1', { label: 'Order Aktif', value: String(ORDERS.filter(o => !['cancelled','done'].includes(o.status)).length), sub: 'sedang berjalan', color: 'var(--info)', onclick: "go('penjualan')" });
              setDashHtml('d-kpi-2-label', 'Omzet <span id="d-omzet-period-lbl">Bulan Ini</span>');
              setDashText('d-omzet', '—');
              setDashText('d-omzet-sub', 'memuat...');
              setDashText('d-kpi-3-label', 'Neto Tanpa HPP');
              setDashText('d-laba', '—');
              setDashText('d-laba-sub', 'memuat...');
              document.getElementById('d-kpi-2-card')?.setAttribute('onclick', "go('keuangan')");
              document.getElementById('d-kpi-3-card')?.setAttribute('onclick', "go('keuangan')");
              return;
            }
            const overdue = role === 'cs' ? dashOverdueCount() : dashOverdueCount(roleOrders);
            if (role === 'cs') {
              const out = dashOutstanding();
              setDashCard('d-kpi-1', { label: 'Order Aktif', value: String(roleOrders.length), sub: 'perlu dipantau', color: 'var(--info)', onclick: "go('penjualan')" });
              setDashCard('d-kpi-2', { label: 'Perlu Ditagih', value: idrK(out.total), sub: `${out.count} order belum lunas`, color: 'var(--warning)', onclick: "go('penjualan')" });
              setDashCard('d-kpi-3', { label: 'Deadline Terlewat', value: String(overdue), sub: overdue ? 'butuh follow-up' : 'aman', color: overdue ? 'var(--danger-soft)' : 'var(--success-bright)', onclick: "go('timeline')" });
              return;
            }
            if (role === 'design') {
              const queue = dashCountStatuses(['confirmed','design_in_progress'], ORDERS);
              const review = dashCountStatuses(['design_review'], ORDERS);
              const revisi = dashCountStatuses(['revision_requested'], ORDERS);
              setDashCard('d-kpi-1', { label: 'Antrian Desain', value: String(queue), sub: 'menunggu/proses desain', color: '#a78bfa', onclick: "go('timeline')" });
              setDashCard('d-kpi-2', { label: 'Review Desain', value: String(review), sub: 'menunggu approval', color: 'var(--warning)', onclick: "go('timeline')" });
              setDashCard('d-kpi-3', { label: 'Revisi Diminta', value: String(revisi), sub: 'perlu dikerjakan ulang', color: revisi ? 'var(--danger-soft)' : 'var(--success-bright)', onclick: "go('timeline')" });
              return;
            }
            if (role === 'production') {
              const ready = dashCountStatuses(['ready_for_production'], ORDERS);
              const siapRakit = dashCountStatuses(['ready_for_assembly'], ORDERS);
              const inProd = dashCountStatuses(['in_production'], ORDERS);
              const handover = dashCountStatuses(['production_done','handover_pending','picked_up','installation_scheduled','installation_done'], ORDERS);
              setDashCard('d-kpi-1', { label: 'Antri Cetak/Cutting', value: String(ready), sub: 'menunggu mesin', color: 'var(--success)', onclick: "go('timeline')" });
              setDashCard('d-kpi-2', { label: 'Rakit & Finishing', value: String(siapRakit + inProd), sub: `${siapRakit} siap · ${inProd} dirakit`, color: 'var(--warning)', onclick: "go('timeline')" });
              setDashCard('d-kpi-3', { label: 'Finalisasi', value: String(handover), sub: 'QC, ambil, atau pasang', color: 'var(--info)', onclick: "go('timeline')" });
              return;
            }
            setDashCard('d-kpi-1', { label: 'Pekerjaan Aktif', value: String(roleOrders.length), sub: 'perlu dipantau', color: 'var(--info)', onclick: "go('timeline')" });
            setDashCard('d-kpi-2', { label: 'Deadline Terlewat', value: String(overdue), sub: overdue ? 'butuh follow-up' : 'aman', color: overdue ? 'var(--danger-soft)' : 'var(--success-bright)', onclick: "go('timeline')" });
            setDashCard('d-kpi-3', { label: 'Selesai', value: String(dashCountStatuses(['done'], ORDERS)), sub: 'total order selesai', color: 'var(--success-bright)', onclick: "go('timeline')" });
          }

          function rDash() {
            dashApplyLayout(); // urutan & visibilitas custom user (localStorage) — sebelum apa pun dirender
            _dashObserveGrid();
            const role = getDashRole();
            rDashRoleLayout(role);
            const now = new Date();
            document.getElementById('dstr').textContent =
              now.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });

            // Hero: order aktif
            const roleOrders = dashOrdersByRole(role);
            const ordAktif = role === 'admin'
              ? ORDERS.filter(o => !['cancelled','done'].includes(o.status)).length
              : roleOrders.filter(o => !['cancelled','done'].includes(o.status)).length;
            document.getElementById('d-ord-aktif').textContent = ordAktif;
            rDashRoleKpis(role, roleOrders);

            // Mini pipeline bar on order aktif card
            rDashMinBar(role);

            // Pipeline list
            rDashPipeline(role);

            // Health cards (piutang + overdue from local data; hutang async)
            rDashHealth(role);

            // Async: finance KPIs + area chart — shimmer selagi menunggu, textContent nanti
            // otomatis timpa shimmer ini begitu rDashFinance/rDashHutang selesai.
            if (dashCanSeeFinance(role)) {
              _dashSkeletonize(['d-omzet', 'd-laba']);
              rDashFinance();
            } else rDashOperationalTrend(role);

            // Chart baru — cuma render kalau role-nya butuh (card-nya juga disembunyikan
            // di rDashRoleLayout, ini guard tambahan biar nggak network/render sia-sia).
            if (role === 'admin' || role === 'cs') rDashIntakeTrend();
            if (role === 'cs') rDashCsTasksChart();

            // Recent orders table
            const ordEl = document.getElementById('d-orders');
            const recentOrders = role === 'admin' ? ORDERS : roleOrders;
            if (!recentOrders.length) {
              ordEl.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:6px 0">Belum ada order</div>';
            } else {
              const stMap = {
                draft:                { label:'Draft',            bg:'rgba(107,114,128,.15)', color:'#6b7280' },
                confirmed:            { label:'Konfirmasi',       bg:'var(--info-dim)',        color:'var(--info)' },
                design_in_progress:   { label:'Desain',           bg:'rgba(167,139,250,.15)', color:'#a78bfa' },
                design_review:        { label:'Review Desain',    bg:'rgba(245,158,11,.15)',  color:'#f59e0b' },
                revision_requested:   { label:'Revisi',           bg:'rgba(251,146,60,.15)',  color:'#fb923c' },
                design_approved:      { label:'Desain OK',        bg:'rgba(52,211,153,.15)',  color:'#34d399' },
                ready_for_production: { label:'Antri Cutting',    bg:'rgba(56,189,248,.15)',  color:'#38bdf8' },
                ready_for_assembly:   { label:'Siap Dirakit',     bg:'rgba(251,146,60,.15)',  color:'#fb923c' },
                in_production:        { label:'Dirakit',          bg:'var(--warning-dim)',    color:'var(--warning)' },
                production_done:      { label:'Produksi Selesai', bg:'var(--info-dim)',        color:'var(--info)' },
                handover_pending:     { label:'Finalisasi',       bg:'rgba(20,184,166,.15)',  color:'#14b8a6' },
                picked_up:            { label:'Diambil',          bg:'rgba(16,185,129,.15)',  color:'#10b981' },
                installation_scheduled: { label:'Jadwal Pasang',  bg:'rgba(56,189,248,.15)',  color:'#38bdf8' },
                installation_done:    { label:'Pasang Selesai',   bg:'rgba(34,197,94,.15)',   color:'#22c55e' },
                done:                 { label:'Selesai',          bg:'rgba(16,185,129,.13)',  color:'#10b981' },
                cancelled:            { label:'Batal',            bg:'var(--danger-dim)',     color:'var(--danger-soft)' },
              };
              const hdr = `<div class="d-ord-hd">
                <div style="flex:0 0 220px">Nomor</div>
                <div style="flex:1">Pelanggan</div>
                <div style="flex:0 0 220px">Tipe</div>
                <div style="flex:0 0 100px;text-align:left">Tanggal</div>
                <div style="flex:0 0 105px;text-align:right">Status</div>
              </div>`;
              const rows = recentOrders.slice(0, 5).map(o => {
                const st = stMap[o.status] || stMap.draft;
                const tl = o.order_type === 'design_prod' ? 'Design Prod' : o.order_type === 'file_prod' ? 'File Prod' : 'Retail';
                const dt = new Date(o.created_at).toLocaleDateString('id-ID',{day:'2-digit',month:'short'});
                return `<div class="d-ord-row" onclick="go('penjualan');setTimeout(()=>openOrd('${o.id}'),100)">
                  <div style="flex:0 0 220px;font-size:12.5px;font-weight:700">${esc(o.nomor_order)}</div>
                  <div style="flex:1;font-size:12px;color:var(--text2)">${esc(o.customer_nama||'Walk-in')}</div>
                  <div style="flex:0 0 220px;font-size:11px;color:var(--text3)">${tl}</div>
                  <div style="flex:0 0 100px;font-size:11px;color:var(--text3);text-align:left">${dt}</div>
                  <div style="flex:0 0 105px;text-align:right"><span class="d-st-badge" style="background:${st.bg};color:${st.color}">${st.label}</span></div>
                </div>`;
              }).join('');
              ordEl.innerHTML = hdr + rows;
            }

            // Perlu Perhatian
            const noPrice = M.filter(m => !m.h);
            const npEl = document.getElementById('d-noprice');
            const attnSub = document.getElementById('d-attn-sub');
            if (role === 'cs') {
              const needBill = ORDERS
                .filter(o => o.status !== 'cancelled')
                .map(o => ({ ...o, _sisa: (o._total || 0) - (o._paid || 0) }))
                .filter(o => o._sisa > 0)
                .sort((a,b) => b._sisa - a._sisa);
              if (attnSub) attnSub.textContent = needBill.length ? `${needBill.length} order belum lunas` : 'Tidak ada tagihan aktif';
              npEl.innerHTML = needBill.length
                ? needBill.slice(0, 5).map(o => `<div class="d-alert-row" onclick="go('penjualan');setTimeout(()=>openOrd('${o.id}'),100)" style="cursor:pointer">
                    <span style="font-size:12px;font-weight:500">${esc((o.customer_nama || o.nomor_order || 'Walk-in').slice(0, 34))}</span>
                    <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;background:var(--warning-dim);color:var(--warning)">${idrK(o._sisa)}</span>
                  </div>`).join('')
                : '<div style="font-size:12px;color:var(--text3);padding:6px 0">Semua tagihan order sudah aman.</div>';
            } else if (role === 'design') {
              const designAttn = ORDERS
                .filter(o => ['confirmed','design_review','revision_requested'].includes(o.status))
                .sort((a,b) => new Date(a.deadline || '2999-12-31') - new Date(b.deadline || '2999-12-31'));
              if (attnSub) attnSub.textContent = designAttn.length ? `${designAttn.length} order butuh perhatian desain` : 'Tidak ada blocker desain';
              npEl.innerHTML = designAttn.length
                ? designAttn.slice(0, 5).map(o => `<div class="d-alert-row" onclick="go('timeline')" style="cursor:pointer">
                    <span style="font-size:12px;font-weight:500">${esc((o.nomor_order || '').slice(0, 24))}</span>
                    <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;background:var(--info-dim);color:var(--info)">${esc((ORD_ST[o.status]?.label || o.status).slice(0, 16))}</span>
                  </div>`).join('')
                : '<div style="font-size:12px;color:var(--text3);padding:6px 0">Tidak ada revisi atau brief yang menunggu.</div>';
            } else if (role === 'production') {
              const lowStock = dashLowStockMaterials();
              const prodAttn = lowStock.length ? lowStock : M.filter(m => !m.h);
              if (attnSub) attnSub.textContent = lowStock.length ? `${lowStock.length} material stok rendah` : 'Stok minimum aman';
              npEl.innerHTML = prodAttn.length
                ? prodAttn.slice(0, 5).map(m => `<div class="d-alert-row" onclick="go('database')" style="cursor:pointer">
                    <span style="font-size:12px;font-weight:500">${esc((m.n || '').slice(0, 34))}</span>
                    <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;background:var(--warning-dim);color:var(--warning)">${m.sq != null ? esc(String(m.sq)) : 'cek'}</span>
                  </div>`).join('')
                : '<div style="font-size:12px;color:var(--text3);padding:6px 0">Material produksi aman.</div>';
            } else {
            const parts = [];
            if (noPrice.length) parts.push(`${noPrice.length} material tanpa harga`);
            if (attnSub) attnSub.textContent = parts.length ? parts.join(' · ') : 'Semua material sudah lengkap';
            if (!noPrice.length) {
              npEl.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:6px 0">Semua material sudah ada harganya</div>';
            } else {
              npEl.innerHTML = noPrice.slice(0, 5).map(m =>
                `<div class="d-alert-row">
                  <span style="font-size:12px;font-weight:500">${esc(m.n.length>28?m.n.slice(0,26)+'…':m.n)}</span>
                  <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;background:var(--warning-dim);color:var(--warning)">${m.j||'—'}</span>
                </div>`
              ).join('') + (noPrice.length > 5 ? `<div style="font-size:11px;color:var(--text3);padding:9px 0">+${noPrice.length-5} lainnya</div>` : '');
            }

            }

            // Data Ringkas
            const statsEl = document.getElementById('d-stats');
            if (statsEl) {
              const rows2 = [
                { label:'Pelanggan', val: CUSTOMERS.length, bg:'var(--info-dim)', stroke:'var(--info)',
                  icon:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>' },
                { label:'Material', val: M.length, bg:'var(--warning-dim)', stroke:'var(--warning)',
                  icon:'<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>' },
                { label:'Produk Tersimpan', val: PRODUCTS.length, bg:'var(--accent-dim)', stroke:'var(--accent2)',
                  icon:'<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>' },
                { label:'Template Kalkulator', val: TEMPLATES.length, bg:'var(--success-dim)', stroke:'var(--success)',
                  icon:'<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>' },
              ];
              statsEl.innerHTML = rows2.map(s =>
                `<div class="d-stat-row">
                  <div class="d-stat-lbl">
                    <div class="d-stat-icon" style="background:${s.bg}">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${s.stroke}" stroke-width="2">${s.icon}</svg>
                    </div>${esc(s.label)}
                  </div>
                  <span class="d-stat-val">${s.val}</span>
                </div>`
              ).join('');
            }

            // Chart ApexCharts di-create sebelum grid final-layout kebentuk (async lib
            // load, dan .dash-block yang role-gated baru display:'' beberapa statement
            // sebelumnya) — height:'100%'-nya kebaca 0 pas pertama kali, hasilnya axis
            // label numpuk/kompres. Refit paksa re-measure setelah semua chart selesai
            // dibikin (termasuk yang lewat await ensureLib async).
            requestAnimationFrame(_dashRefitCharts);
            setTimeout(_dashRefitCharts, 500);
            // Beranda HP (kartu "Perlu perhatian" membaca ORDERS terbaru) — beranda-hp.js
            window.renderBerandaHp?.();
          }

          function rDashMiniStages(role = getDashRole()) {
            if (role === 'design') {
              return [
                { keys:['confirmed'], color:'var(--info)', label:'Antrian' },
                { keys:['design_in_progress'], color:'#a78bfa', label:'Desain' },
                { keys:['design_review'], color:'var(--warning)', label:'Review' },
                { keys:['revision_requested'], color:'var(--danger-soft)', label:'Revisi' },
              ];
            }
            if (role === 'production') {
              return [
                { keys:['ready_for_production'], color:'#38bdf8', label:'Cutting' },
                { keys:['ready_for_assembly','in_production'], color:'var(--warning)', label:'Rakit' },
                { keys:['production_done'], color:'var(--info)', label:'QC' },
                { keys:['handover_pending','picked_up','installation_scheduled','installation_done'], color:'#14b8a6', label:'Final' },
              ];
            }
            if (role === 'cs') {
              return [
                { keys:['draft'], color:'#6b7280', label:'Draft' },
                { keys:['confirmed'], color:'var(--info)', label:'Konfirmasi' },
                { keys:['design_in_progress','design_review','revision_requested','design_approved'], color:'#a78bfa', label:'Desain' },
                { keys:['ready_for_production','ready_for_assembly','in_production','production_done'], color:'var(--warning)', label:'Produksi' },
                { keys:['handover_pending','picked_up','installation_scheduled','installation_done'], color:'#14b8a6', label:'Final' },
              ];
            }
            return [
              { keys:['draft'], color:'#6b7280', label:'Draft' },
              { keys:['confirmed'], color:'var(--info)', label:'Konfirmasi' },
              { keys:['design_in_progress','design_review','revision_requested','design_approved'], color:'#a78bfa', label:'Desain' },
              { keys:['ready_for_production','ready_for_assembly','in_production','production_done'], color:'var(--warning)', label:'Produksi' },
              { keys:['handover_pending','picked_up','installation_scheduled','installation_done'], color:'#14b8a6', label:'Final' },
            ];
          }

          function rDashMinBar(role = getDashRole()) {
            const barEl = document.getElementById('d-mini-bar');
            const lblEl = document.getElementById('d-mini-labels');
            if (!barEl || !lblEl) return;
            const stages = rDashMiniStages(role);
            const counts = {};
            dashOrdersByRole(role).filter(o=>!['cancelled','done'].includes(o.status))
              .forEach(o=>{ counts[o.status]=(counts[o.status]||0)+1; });
            barEl.innerHTML = stages.map(s => {
              const n = s.keys.reduce((a,k)=>a+(counts[k]||0),0);
              const f = n || 0.05;
              return `<div class="mini-seg" style="background:${s.color};flex:${f};opacity:${n?1:0.25}" title="${s.label}: ${n}"></div>`;
            }).join('');
            lblEl.innerHTML = stages.map(s => {
              const n = s.keys.reduce((a,k)=>a+(counts[k]||0),0);
              const f = n || 0.05;
              return `<span class="mini-lbl" style="flex:${f};overflow:hidden">${n ? s.label : ''}</span>`;
            }).join('');
          }

          // ApexCharts SVG fill nerima var(--x) langsung di browser modern, tapi resolve manual
          // biar aman lintas browser & konsisten sama cara chart-theme.js baca token.
          function _dashResolveColor(c) {
            if (typeof c === 'string' && c.startsWith('var(')) {
              const name = c.slice(4, -1).split(',')[0].trim();
              return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || c;
            }
            return c;
          }

          // Pipeline sebagai bar chart (cs + admin) — funnel-ish, urutan status = urutan
          // alur order. Warna reuse dari status def yang sama dgn list (bukan token baru).
          let _dashPipelineChart = null;

          async function drawDashPipelineChart(statusDef, counts) {
            const wrapEl = document.getElementById('d-pipeline-chart');
            if (!wrapEl) return;
            const filtered = statusDef.filter(s => counts[s.key]);
            if (!filtered.length) {
              if (_dashPipelineChart) { _dashPipelineChart.destroy(); _dashPipelineChart = null; }
              wrapEl.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:6px 0">Belum ada order</div>';
              return;
            }
            await _dashEnsureCharts();
            const labels = filtered.map(s => s.label);
            const colors = filtered.map(s => _dashResolveColor(s.color));
            const series = [{ name: 'Order', data: filtered.map(s => counts[s.key]) }];
            if (_dashPipelineChart) {
              _dashPipelineChart.updateOptions({ xaxis: { categories: labels }, colors });
              _dashPipelineChart.updateSeries(series);
            } else {
              wrapEl.innerHTML = '';
              _dashPipelineChart = new ApexCharts(wrapEl, {
                chart: { type: 'bar', height: '100%' },
                series,
                xaxis: { categories: labels },
                colors,
                plotOptions: { bar: { horizontal: true, distributed: true, borderRadius: 4, barHeight: '65%' } },
                legend: { show: false },
                dataLabels: { enabled: true },
              });
              _dashPipelineChart.render();
            }
          }

          const _dashPipeHp = window.matchMedia('(max-width: 767.98px)');
          _dashPipeHp.addEventListener?.('change', () => {
            if (document.getElementById('page-dash')?.classList.contains('on')) rDashPipeline();
          });

          function rDashPipeline(role = getDashRole()) {
            const el = document.getElementById('d-pipeline');
            const chartWrap = document.getElementById('d-pipeline-chart-wrap');
            if (!el) return;
            const allStatusDef = [
              { key:'draft',                label:'Draft',            color:'#6b7280' },
              { key:'confirmed',            label:'Dikonfirmasi',     color:'var(--info)' },
              { key:'design_in_progress',   label:'Desain',           color:'#a78bfa' },
              { key:'design_review',        label:'Review Desain',    color:'#f59e0b' },
              { key:'revision_requested',   label:'Revisi',           color:'#fb923c' },
              { key:'design_approved',      label:'Desain OK',        color:'#34d399' },
              { key:'ready_for_production', label:'Antri Cutting',    color:'#38bdf8' },
              { key:'ready_for_assembly',   label:'Siap Dirakit',     color:'#fb923c' },
              { key:'in_production',        label:'Dirakit',          color:'var(--warning)' },
              { key:'production_done',      label:'Produksi Selesai', color:'var(--info)' },
              { key:'handover_pending',     label:'Finalisasi',       color:'#14b8a6' },
              { key:'picked_up',            label:'Diambil Customer', color:'#10b981' },
              { key:'installation_scheduled', label:'Jadwal Pasang',  color:'#38bdf8' },
              { key:'installation_done',    label:'Pemasangan Selesai', color:'#22c55e' },
              { key:'done',                 label:'Selesai',          color:'#10b981' },
              { key:'cancelled',            label:'Batal',            color:'var(--danger-soft)' },
            ];
            const roleKeys = {
              design: ['confirmed','design_in_progress','design_review','revision_requested','design_approved'],
              production: ['ready_for_production','ready_for_assembly','in_production','production_done','handover_pending','picked_up','installation_scheduled','installation_done'],
              cs: ['draft','confirmed','design_in_progress','design_review','revision_requested','design_approved','ready_for_production','ready_for_assembly','in_production','production_done','handover_pending','picked_up','installation_scheduled','installation_done'],
            }[role];
            const statusDef = roleKeys ? allStatusDef.filter(s => roleKeys.includes(s.key)) : allStatusDef;
            const counts = {};
            dashOrdersByRole(role).forEach(o=>{ counts[o.status]=(counts[o.status]||0)+1; });

            // HP (rombak tahap 2b): daftar, bukan grafik batang — 14 status di grafik setinggi kartu
            // HP saling tumpuk labelnya. Tablet/desktop tetap grafik.
            if ((role === 'cs' || role === 'admin') && !_dashPipeHp.matches) {
              el.style.display = 'none';
              if (chartWrap) chartWrap.style.display = '';
              drawDashPipelineChart(statusDef, counts);
              return;
            }
            if (chartWrap) chartWrap.style.display = 'none';
            el.style.display = '';
            const rows = statusDef.filter(s=>counts[s.key]).map(s =>
              `<div class="ps">
                <div class="ps-left"><div class="ps-dot" style="background:${s.color}"></div><span class="ps-name">${s.label}</span></div>
                <span class="ps-count" style="color:${s.color}">${counts[s.key]}</span>
              </div>`
            );
            el.innerHTML = rows.length
              ? rows.join('')
              : '<div style="font-size:12px;color:var(--text3);padding:6px 0">Belum ada order</div>';
          }

          function setHealthCard(cardId, { label, badge, value, sub, color, borderColor, onclick }) {
            const card = document.getElementById(cardId);
            if (!card) return;
            const labelEl = card.querySelector('.hc-label');
            const badgeEl = card.querySelector('.hc-badge');
            const valEl = card.querySelector('.hc-val');
            const subEl = card.querySelector('.hc-sub');
            if (labelEl) labelEl.textContent = label;
            if (badgeEl) badgeEl.textContent = badge;
            if (valEl) {
              valEl.textContent = value;
              if (color) valEl.style.color = color;
            }
            if (subEl) subEl.textContent = sub;
            card.style.borderColor = borderColor || 'var(--border)';
            if (onclick) card.setAttribute('onclick', onclick);
          }

          function rDashHealth(role = getDashRole()) {
            if (role === 'cs') {
              const today = new Date();
              const d7 = new Date(today); d7.setDate(d7.getDate() - 6);
              const recent = ORDERS.filter(o => {
                const d = new Date(o.created_at || 0);
                return d >= d7;
              }).length;
              const out = dashOutstanding();
              const overdue = dashOverdueCount();
              setHealthCard('d-hutang-card', { label:'Order Baru', badge:'7 hari', value:String(recent), sub:'order masuk minggu ini', color:'var(--info)', onclick:"go('penjualan')" });
              setHealthCard('d-piutang-card', { label:'Belum Lunas', badge:`${out.count} order`, value:idrK(out.total), sub:'perlu follow-up pembayaran', color:'var(--warning)', borderColor: out.total ? 'rgba(251,146,60,.25)' : 'var(--border)', onclick:"go('penjualan')" });
              setHealthCard('d-overdue-card', { label:'Deadline Terlewat', badge: overdue ? `${overdue} overdue` : 'aman', value:String(overdue), sub:'order melewati tenggat', color: overdue ? 'var(--danger-soft)' : 'var(--success-bright)', borderColor: overdue ? 'rgba(248,113,113,.25)' : 'var(--border)', onclick:"go('timeline')" });
              return;
            }
            if (role === 'design') {
              const queue = dashCountStatuses(['confirmed'], ORDERS);
              const review = dashCountStatuses(['design_review'], ORDERS);
              const overdue = dashOverdueCount(dashOrdersByRole(role));
              setHealthCard('d-hutang-card', { label:'Masuk Antrian', badge:'brief', value:String(queue), sub:'siap mulai desain', color:'var(--info)', onclick:"go('timeline')" });
              setHealthCard('d-piutang-card', { label:'Review Desain', badge:'approval', value:String(review), sub:'menunggu dicek/disetujui', color:'var(--warning)', onclick:"go('timeline')" });
              setHealthCard('d-overdue-card', { label:'Deadline Desain', badge: overdue ? `${overdue} telat` : 'aman', value:String(overdue), sub:'pekerjaan desain lewat tenggat', color: overdue ? 'var(--danger-soft)' : 'var(--success-bright)', borderColor: overdue ? 'rgba(248,113,113,.25)' : 'var(--border)', onclick:"go('timeline')" });
              return;
            }
            if (role === 'production') {
              const antreCutting = dashCountStatuses(['ready_for_production'], ORDERS);
              const siapRakit = dashCountStatuses(['ready_for_assembly'], ORDERS);
              const lowStock = dashLowStockMaterials().length;
              const handover = dashCountStatuses(['production_done','handover_pending','picked_up','installation_scheduled','installation_done'], ORDERS);
              setHealthCard('d-hutang-card', { label:'Siap Dikerjakan', badge:'ready', value:String(antreCutting + siapRakit), sub:`${antreCutting} antre cutting · ${siapRakit} siap dirakit`, color:'var(--success)', onclick:"go('timeline')" });
              setHealthCard('d-piutang-card', { label:'Stok Rendah', badge: lowStock ? `${lowStock} item` : 'aman', value:String(lowStock), sub:'material di bawah stok minimum', color: lowStock ? 'var(--warning)' : 'var(--success-bright)', borderColor: lowStock ? 'rgba(251,146,60,.25)' : 'var(--border)', onclick:"go('database')" });
              setHealthCard('d-overdue-card', { label:'Finalisasi', badge:'finalisasi', value:String(handover), sub:'koordinasi ambil atau pasang', color:'var(--info)', onclick:"go('timeline')" });
              return;
            }
            // Tanpa izin uang (mis. Digital Marketing): kartu hitungan saja. Piutang & hutang
            // supplier itu uang — Worker tidak lagi mengirim nilai order maupun /hutang ke mereka.
            if (!bolehLihatUangOrder()) {
              const d7 = new Date(); d7.setDate(d7.getDate() - 6); d7.setHours(0, 0, 0, 0);
              const baru = ORDERS.filter(o => new Date(o.created_at || 0) >= d7).length;
              const berjalan = ORDERS.filter(o => !['draft', 'negotiation', 'cancelled', 'done'].includes(o.status)).length;
              const overdue = dashOverdueCount();
              setHealthCard('d-hutang-card', { label:'Order Baru', badge:'7 hari', value:String(baru), sub:'order masuk minggu ini', color:'var(--info)', onclick:"go('timeline')" });
              setHealthCard('d-piutang-card', { label:'Order Berjalan', badge:'aktif', value:String(berjalan), sub:'sedang dikerjakan', color:'var(--warning)', onclick:"go('timeline')" });
              setHealthCard('d-overdue-card', { label:'Deadline Terlewat', badge: overdue ? `${overdue} overdue` : 'aman', value:String(overdue), sub:'order melewati tenggat', color: overdue ? 'var(--danger-soft)' : 'var(--success-bright)', borderColor: overdue ? 'rgba(248,113,113,.25)' : 'var(--border)', onclick:"go('timeline')" });
              return;
            }
            setHealthCard('d-hutang-card', { label:'Hutang Belum Lunas', badge:'—', value:'—', sub:'memuat...', color:'var(--danger-soft)', onclick:"go('pengadaan')" });
            setHealthCard('d-piutang-card', { label:'Piutang Outstanding', badge:'—', value:'—', sub:'belum lunas dari seluruh order', color:'var(--warning)', onclick:"go('penjualan')" });
            setHealthCard('d-overdue-card', { label:'Deadline Terlewat', badge:'—', value:'—', sub:'order melewati tenggat', color:'var(--danger-soft)', onclick:"go('timeline')" });
            // Piutang dari data order lokal (o._total & o._paid set saat loadOrders)
            let piutangTotal = 0, piutangCount = 0;
            const today0 = new Date(); today0.setHours(0, 0, 0, 0);
            const agingBuckets = { lancar: 0, mendekati: 0, overdue: 0 };
            ORDERS.forEach(o => {
              if (_piutangSkipStatus.has(o.status)) return;
              const sisa = (o._total||0) - (o._paid||0);
              if (sisa > 0) {
                piutangTotal += sisa; piutangCount++;
                if (!o.deadline) { agingBuckets.lancar += sisa; }
                else {
                  const d = new Date(o.deadline); d.setHours(0, 0, 0, 0);
                  const diffDays = Math.round((d - today0) / 86400000);
                  if (diffDays < 0) agingBuckets.overdue += sisa;
                  else if (diffDays <= 7) agingBuckets.mendekati += sisa;
                  else agingBuckets.lancar += sisa;
                }
              }
            });
            drawDashPiutangAging(agingBuckets);
            const pvEl = document.getElementById('d-piutang-val');
            const pbEl = document.getElementById('d-piutang-badge');
            const pcEl = document.getElementById('d-piutang-card');
            if (pvEl) pvEl.textContent = idrK(piutangTotal);
            if (pbEl) pbEl.textContent = `${piutangCount} order`;
            if (pcEl && piutangTotal > 0) pcEl.style.borderColor = 'rgba(251,146,60,.25)';

            // Overdue dari _ordOverdueSet (diisi saat loadOrders)
            const overdueCount = typeof _ordOverdueSet !== 'undefined' ? _ordOverdueSet.size : 0;
            const ovEl = document.getElementById('d-overdue-val');
            const obEl = document.getElementById('d-overdue-badge');
            const ocEl = document.getElementById('d-overdue-card');
            if (ovEl) ovEl.textContent = overdueCount;
            if (obEl) obEl.textContent = overdueCount > 0 ? `${overdueCount} overdue` : 'aman';
            if (ocEl) ocEl.style.borderColor = overdueCount > 0 ? 'rgba(248,113,113,.25)' : 'var(--border)';

            // Hutang async
            _dashSkeletonize(['d-hutang-val', 'd-hutang-badge']);
            rDashHutang();
          }

          // Ganti isi elemen KPI jadi shimmer selagi menunggu fetch async — dipakai
          // sebelum rDashFinance()/rDashHutang() dipanggil. textContent hasil fetch nanti
          // otomatis menimpa (bukan append), jadi tidak perlu "un-skeletonize" manual.
          function _dashSkeletonize(ids) {
            for (const id of ids) {
              const el = document.getElementById(id);
              if (el) el.innerHTML = '<span class="sk sk-text sk-lg sk-w60" style="display:inline-block"></span>';
            }
          }

          async function rDashHutang() {
            const hvEl = document.getElementById('d-hutang-val');
            const hbEl = document.getElementById('d-hutang-badge');
            const hsEl = document.getElementById('d-hutang-sub');
            const hcEl = document.getElementById('d-hutang-card');
            try {
              const data = await api('GET', '/hutang');
              const unpaid = (Array.isArray(data)?data:[]).filter(h=>['unpaid','partial'].includes(h.status));
              const total = unpaid.reduce((s,h)=>s+(Number(h.remaining_amount)||Number(h.total_amount)-Number(h.paid_amount)||0),0);
              if (hvEl) hvEl.textContent = idrK(total);
              if (hbEl) hbEl.textContent = `${unpaid.length} tagihan`;
              if (hsEl) hsEl.textContent = unpaid.length > 0 ? `${unpaid.length} supplier belum dibayar` : 'tidak ada hutang outstanding';
              if (hcEl && total > 0) hcEl.style.borderColor = 'rgba(248,113,113,.25)';
            } catch {
              if (hvEl) hvEl.textContent = '—';
              if (hbEl) hbEl.textContent = '—';
              if (hsEl) hsEl.textContent = 'gagal memuat';
            }
          }

          async function rDashFinance() {
            const now = new Date();
            let from, to, periodLabel;
            const today = now.toISOString().slice(0, 10);

            if (_dashPeriod === 'last_month') {
              const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
              from = lm.toISOString().slice(0, 10);
              const lme = new Date(now.getFullYear(), now.getMonth(), 0);
              to = lme.toISOString().slice(0, 10);
              periodLabel = lm.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
            } else if (_dashPeriod === '30d') {
              const d30 = new Date(now); d30.setDate(d30.getDate() - 29);
              from = d30.toISOString().slice(0, 10);
              to = today;
              periodLabel = '30 Hari Terakhir';
            } else {
              // this_month
              const y = now.getFullYear(), m = String(now.getMonth()+1).padStart(2,'0');
              from = `${y}-${m}-01`;
              to = today;
              periodLabel = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
            }

            // 30-day window always for area chart
            const cf30 = new Date(now); cf30.setDate(cf30.getDate() - 29);
            const cfFrom = cf30.toISOString().slice(0, 10);

            try {
              // granularity=day — chart Revenue di bawah janji "30 Hari" / "harian", jadi
              // butuh titik per-hari beneran (dulu ke-default bulanan dari worker, makanya
              // sumbu-x cuma nunjukin 2 titik "Juni 2026"/"Juli 2026" walau judulnya 30 hari).
              const [plRes, cfRes] = await Promise.all([
                api('GET', `/finance/sales-expenses?from=${from}&to=${to}`),
                api('GET', `/finance/cashflow?from=${cfFrom}&to=${today}&granularity=day`),
              ]);

              const pendapatan = plRes?.pendapatan || 0;
              const laba = plRes?.labaBersih || 0;

              const elOmzet = document.getElementById('d-omzet');
              const elLaba  = document.getElementById('d-laba');
              const elOmzetSub = document.getElementById('d-omzet-sub');
              const elLabaSub  = document.getElementById('d-laba-sub');
              const elLabaBadge = document.getElementById('d-laba-badge');
              const elProgWrap  = document.getElementById('d-omzet-prog-wrap');

              if (elOmzet) elOmzet.textContent = idrK(pendapatan);
              if (elOmzetSub) elOmzetSub.textContent = periodLabel;
              if (elLaba) {
                elLaba.textContent = idrK(laba);
                elLaba.style.color = laba >= 0 ? 'var(--success-bright)' : 'var(--danger-soft)';
              }
              if (elLabaSub) {
                elLabaSub.textContent = plRes?.bulanTanpaOpname?.length
                  ? 'penjualan - expenses; bahan menunggu opname'
                  : plRes?.periodikSejak ? 'penjualan - expenses; bahan dari opname' : 'penjualan - expenses; tanpa HPP';
              }
              if (elLabaBadge && laba !== 0) {
                elLabaBadge.innerHTML = `<span class="kpi-badge" style="background:${laba>=0?'var(--success-dim)':'var(--danger-dim)'};color:${laba>=0?'var(--success-bright)':'var(--danger-soft)'}">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="${laba>=0?'18 15 12 9 6 15':'6 9 12 15 18 9'}"/></svg>
                  neto ${laba>=0?'positif':'negatif'}
                </span>`;
              }
              if (elProgWrap && pendapatan > 0) {
                elProgWrap.innerHTML = '';
              }

              // Area chart — sekarang beneran harian (lihat komentar granularity=day di atas).
              // Dua series: Pemasukan (biru) + Pengeluaran (merah, sama dgn warna Keluar di
              // chart Cashflow bar biar konsisten) — data harian yang sama, tanpa fetch tambahan.
              const days = cfRes?.months || [];
              const areaOpts = {
                seriesName: 'Pemasukan', currency: true,
                series2: { name: 'Pengeluaran', data: days.map(d => d.outflow || 0), color: AppChartTheme.categorical(5) },
              };
              if (days.length) {
                drawDashArea(days.map(d => d.inflow || 0), days.map(d => d.label), 'Belum ada data', areaOpts);
                const fromEl2 = document.getElementById('d-spark-from');
                const toEl2   = document.getElementById('d-spark-to');
                if (fromEl2) fromEl2.textContent = days[0]?.label || cfFrom;
                if (toEl2)   toEl2.textContent   = days[days.length-1]?.label || today;
              } else {
                drawDashArea([], [], 'Belum ada data', areaOpts);
              }
              // Chart Cashflow (Masuk vs Keluar) tetap per-bulan ("Per bulan, 30 hari terakhir")
              // — agregasi client-side dari data harian yang sama, gak nembak query kedua ke
              // Supabase (constraint free-tier, lihat catatan _dashPeriod di atas file ini).
              drawDashCashflow(_dashAggregateMonthly(days));
            } catch {
              const elOmzet = document.getElementById('d-omzet');
              const elLaba  = document.getElementById('d-laba');
              const elOmzetSub = document.getElementById('d-omzet-sub');
              if (elOmzet) elOmzet.textContent = '—';
              if (elLaba)  elLaba.textContent  = '—';
              if (elOmzetSub) elOmzetSub.textContent = 'gagal memuat';
            }
          }

