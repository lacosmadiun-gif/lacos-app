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
            else if (_finTab === 'rekap-pos-akun') { if (_finData) body.innerHTML = rFinRekapPosAkun(_finData); }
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

          function finRp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); }
          function finPct(n) { return Number(n || 0).toFixed(1) + '%'; }
          function finColor(n) { return Number(n) < 0 ? 'color:var(--danger)' : 'color:var(--accent)'; }
