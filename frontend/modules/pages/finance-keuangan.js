          // ── KEUANGAN CORE ─────────────────────────────────────────────────────────
          let _finTab = 'transaksi';
          let _finData = null;

          function _legacyInitFinPeriod() {
            const now = new Date();
            const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
            const to = now.toISOString().slice(0, 10);
            const elFrom = document.getElementById('fin-from');
            const elTo = document.getElementById('fin-to');
            if (elFrom && !elFrom.value) elFrom.value = from;
            if (elTo && !elTo.value) elTo.value = to;
          }

          function _legacySwitchKeuTab(tab, btn) {
            _finTab = tab;
            _finData = null;
            document.querySelectorAll('#keu-tabs .ord-tab').forEach(b => {
              b.classList.toggle('on', b.dataset.tab === tab);
            });
            const isTrans = tab === 'transaksi';
            const isAkun = tab === 'akun';
            const isReport = !isTrans && !isAkun;

            document.getElementById('keu-transaksi').style.display = isTrans ? '' : 'none';
            document.getElementById('keu-akun').style.display = isAkun ? '' : 'none';
            document.getElementById('laporan-body').style.display = isReport ? '' : 'none';
            document.getElementById('keu-period').style.display = isAkun ? 'none' : 'flex';
            document.getElementById('keu-btn-inflow').style.display = isTrans ? '' : 'none';
            document.getElementById('keu-btn-outflow').style.display = isTrans ? '' : 'none';
            document.getElementById('keu-btn-akun').style.display = isAkun ? '' : 'none';
            document.getElementById('keu-btn-transfer').style.display = isAkun ? '' : 'none';
            document.getElementById('keu-btn-pdf').style.display = isReport ? '' : 'none';

            if (isTrans) {
              initFinPeriod();
              const from = document.getElementById('fin-from')?.value;
              const to = document.getElementById('fin-to')?.value;
              Promise.all([
                loadPembukuan(from, to),
                ACCOUNTS.length ? Promise.resolve() : loadAkun(),
              ]).then(rPembukuan);
            } else if (isAkun) {
              loadAkun().then(rAkun);
            } else {
              initFinPeriod();
              loadKeuangan();
            }
          }

          function _legacyApplyKeuPeriod() {
            if (_finTab === 'transaksi') {
              const from = document.getElementById('fin-from')?.value;
              const to = document.getElementById('fin-to')?.value;
              Promise.all([
                loadPembukuan(from, to),
                ACCOUNTS.length ? Promise.resolve() : loadAkun(),
              ]).then(rPembukuan);
            } else {
              loadKeuangan();
            }
          }

          async function _legacyLoadKeuangan() {
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;
            if (!from || !to) return;
            const body = document.getElementById('laporan-body');
            if (!body) return;
            body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3)">Memuat data…</div>';
            try {
              if (_finTab === 'pl' || _finTab === 'rekap')
                _finData = await api('GET', `/finance/pl?from=${from}&to=${to}`);
              else if (_finTab === 'pl-orders') _finData = await api('GET', `/finance/pl-orders?from=${from}&to=${to}`);
              else if (_finTab === 'cashflow') _finData = await api('GET', `/finance/cashflow?from=${from}&to=${to}`);
              else if (_finTab === 'neraca') _finData = await api('GET', `/finance/neraca?to=${to}&from=${to.slice(0,4)+'-01-01'}`);
              if (_finTab === 'rekap' && !ACCOUNTS.length) await loadAkun().catch(() => { });
              rKeuangan();
            } catch (e) {
              body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--danger)">Gagal memuat: ${e?.message || e}</div>`;
            }
          }

          function _legacyRKeuangan() {
            const body = document.getElementById('laporan-body');
            if (!body || !_finData) return;
            if (_finTab === 'pl') body.innerHTML = rFinPL(_finData);
            else if (_finTab === 'rekap') body.innerHTML = rFinRekap(_finData);
            else if (_finTab === 'pl-orders') body.innerHTML = rFinPLOrders(_finData);
            else if (_finTab === 'cashflow') body.innerHTML = rFinCashFlow(_finData);
            else if (_finTab === 'neraca') body.innerHTML = rFinNeraca(_finData);
          }

          // ── Formatters & helpers ─────────────────────────────────────────────────
          let _keuView = 'transaksi';

          function initFinPeriod() {
            const now = new Date();
            const from = dateInputLocal(new Date(now.getFullYear(), now.getMonth(), 1));
            const to = dateInputLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0));
            const elFrom = document.getElementById('fin-from');
            const elTo = document.getElementById('fin-to');
            if (elFrom && !elFrom.value) elFrom.value = from;
            if (elTo && !elTo.value) elTo.value = to;
          }

          function setKeuPeriod(btn) {
            if (!btn) return;
            const bar = btn.closest('.keu-filter-bar');
            if (bar) {
              bar.querySelectorAll('.keu-fchip[data-mode]').forEach(b => b.classList.remove('on'));
              btn.classList.add('on');
            }
            setQuickDateRange(btn.dataset.mode);
          }

          function _keuDateRangeLabel(from, to) {
            if (!from || !to) return 'Periode aktif';
            if (from.slice(0, 7) === to.slice(0, 7)) {
              const d = new Date(from + 'T00:00:00');
              return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
            }
            return `${from} s/d ${to}`;
          }

          async function rKeuSummary(from, to) {
            initFinPeriod();
            const f = from || document.getElementById('fin-from')?.value;
            const t = to || document.getElementById('fin-to')?.value;
            const periodEl = document.getElementById('keu-sum-period');
            if (periodEl) periodEl.textContent = _keuDateRangeLabel(f, t);
            try {
              const d = await api('GET', `/finance/pl?from=${f}&to=${t}`);
              const masuk = Number(d.pendapatan || 0);
              const keluar = Number(d.totalBeban ?? d.bebanTotal ?? 0);
              const net = Number(d.labaBersih ?? (masuk - keluar));
              const inEl = document.getElementById('keu-sum-in');
              const outEl = document.getElementById('keu-sum-out');
              const netEl = document.getElementById('keu-sum-net');
              if (inEl) inEl.textContent = idrK(masuk);
              if (outEl) outEl.textContent = idrK(keluar);
              if (netEl) {
                netEl.textContent = idrK(net);
                netEl.style.color = net < 0 ? 'var(--danger-soft)' : 'var(--info)';
              }
            } catch { }
          }

          function rKeuSummaryAkun() {
            const saldo = ACCOUNTS.reduce((s, a) => s + Number(a.saldo ?? a.saldo_awal ?? 0), 0);
            const el = document.getElementById('keu-sum-saldo');
            const cnt = document.getElementById('keu-sum-akun-count');
            if (el) el.textContent = idrK(saldo);
            if (cnt) cnt.textContent = `${ACCOUNTS.length} akun aktif`;
          }

          function switchKeuTab(tab, btn) {
            const VIEWS = ['transaksi', 'akun', 'jurnal', 'coa', 'laporan'];
            const view = VIEWS.includes(tab) ? tab : 'transaksi';
            _keuView = view;
            if (!['laporan'].includes(view)) _finTab = view;

            document.querySelectorAll('#keu-tabs .keu-tab').forEach(b => {
              b.classList.toggle('on', b.dataset.view === view);
            });

            VIEWS.forEach(v => {
              const el = document.getElementById(`view-${v}`);
              if (el) el.style.display = v === view ? '' : 'none';
              const act = document.getElementById(`nav-act-${v}`);
              if (act) act.style.display = v === view ? '' : 'none';
            });

            const period = document.getElementById('keu-period');
            if (period) period.style.display = view === 'laporan' ? 'flex' : 'none';

            const pdfBtn = document.getElementById('keu-btn-pdf');
            if (pdfBtn) pdfBtn.style.display = view === 'laporan' && _finData ? '' : 'none';

            initFinPeriod();
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;

            if (view === 'transaksi') {
              Promise.all([
                loadPembukuan(from, to),
                ACCOUNTS.length ? Promise.resolve() : loadAkun(),
              ]).then(() => {
                rPembukuan();
                rKeuSummaryAkun();
                rKeuSummary(from, to);
              });
            } else if (view === 'akun') {
              loadAkun().then(() => {
                rAkun();
                rKeuSummaryAkun();
                rKeuSummary(from, to);
              });
            } else if (view === 'jurnal') {
              initJurnalPeriod();
              loadJurnal();
            } else if (view === 'coa') {
              loadCoa();
            } else {
              const activeLapTab = document.querySelector('#laporan-tabs .laporan-tab.on')?.dataset.tab || 'pl';
              switchLaporanTab(activeLapTab, document.querySelector(`#laporan-tabs .laporan-tab[data-tab="${activeLapTab}"]`));
              if (!ACCOUNTS.length) loadAkun().then(rKeuSummaryAkun).catch(() => {});
              rKeuSummary(from, to);
            }
          }

          function switchLaporanTab(tab, btn) {
            _keuView = 'laporan';
            _finTab = tab || 'pl';
            _finData = null;
            document.querySelectorAll('#laporan-tabs .laporan-tab').forEach(b => {
              b.classList.toggle('on', b.dataset.tab === _finTab);
            });
            if (btn) btn.classList.add('on');
            const pdfBtn = document.getElementById('keu-btn-pdf');
            if (pdfBtn) pdfBtn.style.display = 'none';
            loadKeuangan();
          }

          function applyKeuPeriod() {
            initFinPeriod();
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;
            if (_keuView === 'transaksi' || _finTab === 'transaksi') {
              Promise.all([
                loadPembukuan(from, to),
                ACCOUNTS.length ? Promise.resolve() : loadAkun(),
              ]).then(() => {
                rPembukuan();
                rKeuSummaryAkun();
                rKeuSummary(from, to);
              });
            } else if (_keuView === 'akun' || _finTab === 'akun') {
              loadAkun().then(() => {
                rAkun();
                rKeuSummaryAkun();
                rKeuSummary(from, to);
              });
            } else {
              loadKeuangan();
              rKeuSummary(from, to);
            }
          }

          async function loadKeuangan() {
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;
            if (!from || !to) return;
            const body = document.getElementById('laporan-body');
            if (!body) return;
            body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3)">Memuat data...</div>';
            try {
              if (_finTab === 'pl' || _finTab === 'rekap')
                _finData = await api('GET', `/finance/pl?from=${from}&to=${to}`);
              else if (_finTab === 'rekap-pos-akun')
                _finData = await api('GET', `/finance/rekap-pos-akun?from=${from}&to=${to}`);
              else if (_finTab === 'pl-orders') _finData = await api('GET', `/finance/pl-orders?from=${from}&to=${to}`);
              else if (_finTab === 'cashflow') _finData = await api('GET', `/finance/cashflow?from=${from}&to=${to}`);
              else if (_finTab === 'neraca') _finData = await api('GET', `/finance/neraca?to=${to}&from=${to.slice(0,4)+'-01-01'}`);
              else if (_finTab === 'trial-balance') {
                await loadFinTrialBalance(from, to);
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'general-ledger') {
                await loadFinGeneralLedger(null, from, to);
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'pl-aggregate') {
                await loadFinPLAggregate(from, to);
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'pl-comparative') {
                await loadFinPLComparative();
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'inventory-reconciliation') {
                await loadFinInventoryReconciliation(to);
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'close-period') {
                await loadFinClosedPeriods();
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              if (_finTab === 'rekap' && !ACCOUNTS.length) await loadAkun().catch(() => { });
              rKeuangan();
              rKeuSummary(from, to);
              rKeuSummaryAkun();
              const pdfBtn = document.getElementById('keu-btn-pdf');
              if (pdfBtn) pdfBtn.style.display = _FIN_PDF_TEMPLATE_BY_TAB[_finTab] ? '' : 'none';
            } catch (e) {
              body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--danger)">Gagal memuat: ${e?.message || e}</div>`;
            }
          }

          function rKeuangan() {
            const body = document.getElementById('laporan-body');
            if (!body) return;
            if (_finTab === 'pl') { if (_finData) body.innerHTML = rFinPL(_finData); }
            else if (_finTab === 'rekap') { if (_finData) body.innerHTML = rFinRekap(_finData); }
            else if (_finTab === 'rekap-pos-akun') {
              if (_finData) {
                body.innerHTML = rFinRekapPosAkun(_finData);
                body.querySelectorAll('tr.pos-akun-row[data-coa-id]').forEach(tr => {
                  tr.addEventListener('click', () => openGlDrawer(tr.dataset.coaId, tr.dataset.nama, tr.dataset.kode));
                });
              }
            }
            else if (_finTab === 'pl-orders') { if (_finData) body.innerHTML = rFinPLOrders(_finData); }
            else if (_finTab === 'cashflow') { if (_finData) body.innerHTML = rFinCashFlow(_finData); }
            else if (_finTab === 'neraca') { if (_finData) body.innerHTML = rFinNeraca(_finData); }
            else if (_finTab === 'trial-balance') rFinTrialBalance();
            else if (_finTab === 'general-ledger') rFinGeneralLedger();
            else if (_finTab === 'pl-aggregate') rFinPLAggregate();
            else if (_finTab === 'pl-comparative') rFinPLComparative();
            else if (_finTab === 'inventory-reconciliation') rFinInventoryReconciliation();
            else if (_finTab === 'close-period') rFinPeriodClosing();
          }

          // ── GL Drawer (drill-down dari Pos Akun) ────────────────────────────────

          function _ensureGlDrawer() {
            if (document.getElementById('gl-drawer')) return;
            const el = document.createElement('div');
            el.id = 'gl-drawer';
            el.style.cssText = 'position:fixed;bottom:0;left:0;right:0;height:56vh;background:var(--card);border-top:2px solid var(--border);z-index:999;flex-direction:column;box-shadow:0 -6px 32px rgba(0,0,0,.14)';
            el.innerHTML =
              '<div style="padding:12px 16px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border);flex-shrink:0">'+
                '<div>'+
                  '<div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.05em">Buku Besar</div>'+
                  '<div style="display:flex;align-items:baseline;gap:6px">'+
                    '<span id="gl-drawer-title" style="font-size:14px;font-weight:700"></span>'+
                    '<span id="gl-drawer-kode" style="font-size:11px;font-family:monospace;color:var(--text3)"></span>'+
                  '</div>'+
                '</div>'+
                '<button onclick="closeGlDrawer()" style="margin-left:auto;background:none;border:none;cursor:pointer;font-size:22px;line-height:1;color:var(--text2);padding:2px 8px">&times;</button>'+
              '</div>'+
              '<div id="gl-drawer-body" style="overflow-y:auto;flex:1;font-size:12px"></div>';
            el.style.display = 'none';
            document.body.appendChild(el);
          }

          async function openGlDrawer(coaId, coaNama, coaKode) {
            if (!coaId) return;
            _ensureGlDrawer();
            const drawer = document.getElementById('gl-drawer');
            const drawerBody = document.getElementById('gl-drawer-body');
            document.getElementById('gl-drawer-title').textContent = coaNama || '';
            document.getElementById('gl-drawer-kode').textContent  = coaKode ? '('+coaKode+')' : '';
            drawerBody.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Memuat...</div>';
            drawer.style.display = 'flex';
            try {
              const from = document.getElementById('fin-from')?.value;
              const to   = document.getElementById('fin-to')?.value;
              const data = await api('GET', `/finance/general-ledger?coa_id=${encodeURIComponent(coaId)}&from=${from}&to=${to}`);
              drawerBody.innerHTML = rGlDetail(data);
            } catch(e) {
              drawerBody.innerHTML = '<div style="padding:24px;text-align:center;color:var(--err)">Gagal: '+(e?.message||e)+'</div>';
            }
          }

          function closeGlDrawer() {
            const el = document.getElementById('gl-drawer');
            if (el) el.style.display = 'none';
          }

          function rGlDetail(data) {
            const lines     = data?.transaksi || [];
            const saldoAwal = data?.saldo_awal || 0;
            const totalD    = data?.total_debit  || 0;
            const totalK    = data?.total_kredit || 0;
            const saldoAkhr = data?.saldo_akhir  || 0;
            const fRp = n => 'Rp '+Number(n||0).toLocaleString('id-ID');
            if (!lines.length) return '<div style="padding:24px;text-align:center;color:var(--text3)">Tidak ada transaksi dalam periode ini.</div>';
            let h = '<table style="width:100%;border-collapse:collapse">';
            h += '<thead><tr style="position:sticky;top:0;background:var(--card);z-index:1;border-bottom:2px solid var(--border)">';
            h += '<th style="padding:7px 12px;text-align:left;font-size:11px;color:var(--text3);white-space:nowrap">Tanggal</th>';
            h += '<th style="padding:7px 12px;text-align:left;font-size:11px;color:var(--text3)">No JE</th>';
            h += '<th style="padding:7px 12px;text-align:left;font-size:11px;color:var(--text3)">Keterangan</th>';
            h += '<th style="padding:7px 12px;text-align:right;font-size:11px;color:var(--text3)">Debit</th>';
            h += '<th style="padding:7px 12px;text-align:right;font-size:11px;color:var(--text3)">Kredit</th>';
            h += '<th style="padding:7px 12px;text-align:right;font-size:11px;color:var(--text3)">Saldo</th>';
            h += '</tr></thead><tbody>';
            h += '<tr style="background:var(--bg2);border-bottom:1px solid var(--border)">';
            h += '<td colspan="5" style="padding:6px 12px;font-size:11px;color:var(--text3);font-style:italic">Saldo Awal</td>';
            h += '<td style="padding:6px 12px;text-align:right;font-weight:700">'+fRp(saldoAwal)+'</td></tr>';
            for (const l of lines) {
              h += '<tr style="border-bottom:1px solid var(--border)">';
              h += '<td style="padding:6px 12px;white-space:nowrap;color:var(--text2)">'+(l.tanggal||'')+'</td>';
              h += '<td style="padding:6px 12px;font-family:monospace;font-size:10px;color:var(--text3);white-space:nowrap">'+(l.nomor_je||'')+'</td>';
              h += '<td style="padding:6px 12px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(l.keterangan||'-')+'</td>';
              h += '<td style="padding:6px 12px;text-align:right;color:'+(l.debit?'var(--text)':'var(--text3)')+'">'+(l.debit?fRp(l.debit):'-')+'</td>';
              h += '<td style="padding:6px 12px;text-align:right;color:'+(l.kredit?'var(--text)':'var(--text3)')+'">'+(l.kredit?fRp(l.kredit):'-')+'</td>';
              h += '<td style="padding:6px 12px;text-align:right;font-weight:700">'+fRp(l.saldo_running||0)+'</td>';
              h += '</tr>';
            }
            h += '<tr style="border-top:2px solid var(--border);background:var(--surface)">';
            h += '<td colspan="3" style="padding:8px 12px;font-weight:700;color:var(--text2)">Total Mutasi</td>';
            h += '<td style="padding:8px 12px;text-align:right;font-weight:700">'+fRp(totalD)+'</td>';
            h += '<td style="padding:8px 12px;text-align:right;font-weight:700">'+fRp(totalK)+'</td>';
            h += '<td style="padding:8px 12px;text-align:right;font-weight:800">'+fRp(saldoAkhr)+'</td>';
            h += '</tr></tbody></table>';
            return h;
          }

          function finRp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); }
          function finPct(n) { return Number(n || 0).toFixed(1) + '%'; }
          function finColor(n) { return Number(n) < 0 ? 'color:var(--danger)' : 'color:var(--accent)'; }
