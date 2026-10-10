          // ── KEUANGAN CORE ─────────────────────────────────────────────────────────
          let _finTab = 'transaksi';
          let _finData = null;
          let _finSummaryRequest = 0;

          function _legacyInitFinPeriod() {
            const now = new Date();
            const from = dateInputLocal(new Date(now.getFullYear(), now.getMonth(), 1));
            const to = dateInputLocal(now);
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
            _xlsToggle(_xlsBisaExport(_finTab));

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
              else if (_finTab === 'neraca') _finData = await api('GET', `/finance/neraca?to=${to}`);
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
            const requestId = ++_finSummaryRequest;
            initFinPeriod();
            const f = from || document.getElementById('fin-from')?.value;
            const t = to || document.getElementById('fin-to')?.value;
            const periodEl = document.getElementById('keu-sum-period');
            if (periodEl) periodEl.textContent = _keuDateRangeLabel(f, t);
            try {
              const d = await api('GET', `/finance/sales-expenses?from=${f}&to=${t}`);
              if (requestId !== _finSummaryRequest) return;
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
            } catch {
              if (requestId !== _finSummaryRequest) return;
              ['keu-sum-in', 'keu-sum-out', 'keu-sum-net'].forEach(id => {
                const element = document.getElementById(id);
                if (element) element.textContent = '-';
              });
            }
          }

          function rKeuSummaryAkun() {
            const saldo = ACCOUNTS.reduce((s, a) => s + Number(a.saldo ?? a.saldo_awal ?? 0), 0);
            const el = document.getElementById('keu-sum-saldo');
            const cnt = document.getElementById('keu-sum-akun-count');
            if (el) el.textContent = idrK(saldo);
            if (cnt) cnt.textContent = `${ACCOUNTS.length} akun aktif`;
          }

          function switchKeuTab(tab, btn) {
            const VIEWS = ['transaksi', 'akun', 'langganan', 'jurnal', 'coa', 'laporan'];
            const view = VIEWS.includes(tab) ? tab : 'transaksi';
            _keuView = view;
            if (!['laporan'].includes(view)) _finTab = view;

            document.querySelectorAll('#keu-tabs .keu-tab').forEach(b => {
              b.classList.toggle('on', b.dataset.view === view);
            });

            // `hidden` ikut di-set: view/aksi yang lebih baru (Langganan) disembunyikan
            // lewat atribut hidden di markup, bukan style inline (anggaran ratchet).
            VIEWS.forEach(v => {
              const el = document.getElementById(`view-${v}`);
              if (el) { el.style.display = v === view ? '' : 'none'; el.hidden = v !== view; }
              const act = document.getElementById(`nav-act-${v}`);
              if (act) { act.style.display = v === view ? '' : 'none'; act.hidden = v !== view; }
            });

            const period = document.getElementById('keu-period');
            if (period) period.style.display = view === 'laporan' ? 'flex' : 'none';

            const pdfBtn = document.getElementById('keu-btn-pdf');
            if (pdfBtn) pdfBtn.style.display = view === 'laporan' && _finData ? '' : 'none';
            const canXls = (view === 'laporan' && !!_finData && _xlsBisaExport(_finTab)) || (view === 'transaksi' && _xlsBisaExport('transaksi'));
            _xlsToggle(canXls);

            initFinPeriod();
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;

            if (view === 'transaksi') {
              _finTab = 'transaksi';
              Promise.all([
                loadPembukuan(from, to),
                ACCOUNTS.length ? Promise.resolve() : loadAkun(),
              ]).then(() => {
                rPembukuan();
                rKeuSummaryAkun();
                rKeuSummary(from, to);
                _xlsToggle(_xlsBisaExport('transaksi'));
              });
            } else if (view === 'akun') {
              loadAkun().then(() => {
                rAkun();
                rKeuSummaryAkun();
                rKeuSummary(from, to);
              });
            } else if (view === 'langganan') {
              loadLangganan();
            } else if (view === 'jurnal') {
              initJurnalPeriod();
              loadJurnal();
            } else if (view === 'coa') {
              loadCoa();
            } else {
              const activeLapTab = document.querySelector('#laporan-tabs .laporan-tab.on')?.dataset.tab || 'sales-expenses';
              switchLaporanTab(activeLapTab, document.querySelector(`#laporan-tabs .laporan-tab[data-tab="${activeLapTab}"]`));
              if (!ACCOUNTS.length) loadAkun().then(rKeuSummaryAkun).catch(() => {});
              rKeuSummary(from, to);
            }
          }

          // Visibilitas tombol Export Excel. Pakai properti `hidden`, bukan
          // style.display, supaya konsisten dengan markup-nya di index.html yang
          // sengaja tidak memakai atribut style (anggaran ratchet inline mentok).
          function _xlsToggle(tampil) {
            const el = document.getElementById('keu-btn-xls');
            if (el) el.hidden = !tampil;
          }

          function switchLaporanTab(tab, btn) {
            _keuView = 'laporan';
            _finTab = tab || 'sales-expenses';
            _finData = null;
            document.querySelectorAll('#laporan-tabs .laporan-tab').forEach(b => {
              b.classList.toggle('on', b.dataset.tab === _finTab);
            });
            if (btn) btn.classList.add('on');
            const pdfBtn = document.getElementById('keu-btn-pdf');
            if (pdfBtn) pdfBtn.style.display = 'none';
            _xlsToggle(false);   // sembunyikan dulu; loadKeuangan yang memunculkan lagi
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

          // Hanya muatan terakhir yang boleh merender. Tanpa ini, ganti tab/periode cepat
          // membuat respons lama tiba belakangan dan menimpa laporan yang sedang dibuka
          // (data arus kas tampil di tab neraca, periode lama di periode baru).
          let _keuReqId = 0;
          const _KEU_BASI = Symbol('keu-basi');
          async function loadKeuangan() {
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;
            if (!from || !to) return;
            const body = document.getElementById('laporan-body');
            if (!body) return;
            const reqId = ++_keuReqId;
            const basi = () => reqId !== _keuReqId;
            const ambil = async (path) => {
              const d = await api('GET', path);
              if (basi()) throw _KEU_BASI;
              return d;
            };
            body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3)">Memuat data...</div>';
            try {
              if (_finTab === 'sales-expenses') {
                _finData = await ambil(`/finance/sales-expenses?from=${from}&to=${to}`);
              }
              else if (_finTab === 'pl') {
                _finData = await ambil(`/finance/pl?from=${from}&to=${to}`);
                if (_plMode === 'bulanan') await loadFinPLAggregate(from, to);
              }
              else if (_finTab === 'pl-orders') _finData = await ambil(`/finance/pl-orders?from=${from}&to=${to}`);
              else if (_finTab === 'cashflow') _finData = await ambil(`/finance/cashflow?from=${from}&to=${to}`);
              // Neraca hanya butuh tanggal: laba berjalan dihitung Worker dari saldo kumulatif.
              else if (_finTab === 'neraca') _finData = await ambil(`/finance/neraca?to=${to}`);
              else if (_finTab === 'trial-balance') {
                await loadFinTrialBalance(from, to);
                if (basi()) return;
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'general-ledger') {
                // Pemilih akun memakai seluruh COA (dulu neraca saldo — akun tanpa mutasi di periode
                // itu tidak bisa dipilih). Gagal memuat COA → pemilih jatuh ke neraca saldo.
                if (!_coaList.length) {
                  const coa = await ambil('/finance/coa').catch(e => { if (e === _KEU_BASI) throw e; return []; });
                  _coaList = Array.isArray(coa) ? coa : [];
                  if (!_coaList.length && !FIN_TRIAL_BALANCE.length) await loadFinTrialBalance(from, to);
                }
                if (_glSelectedCoa) await loadFinGeneralLedger(_glSelectedCoa, from, to);
                if (basi()) return;
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'pl-comparative') {
                // Bulan utama mengikuti tanggal akhir bar periode; pembanding sesuai preset.
                _plCompSiapkanBulan();
                await loadFinPLComparative(_plCompPeriod1, _plCompPeriod2);
                if (basi()) return;
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'pendapatan-kategori') {
                await loadFinPendapatanKategori(from, to);
                if (basi()) return;
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'rekonsiliasi') {
                await loadFinInventoryReconciliation(_invReconAsOf || to);
                if (basi()) return;
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              else if (_finTab === 'close-period') {
                await loadFinClosedPeriods();
                if (basi()) return;
                body.innerHTML = '<div id="laporan-cont"></div>';
              }
              if (basi()) return;
              rKeuangan();
              rKeuSummary(from, to);
              rKeuSummaryAkun();
              const pdfBtn = document.getElementById('keu-btn-pdf');
              if (pdfBtn) pdfBtn.style.display = _FIN_PDF_TEMPLATE_BY_TAB[_finTab] ? '' : 'none';
              _xlsToggle(_xlsBisaExport(_finTab));
            } catch (e) {
              if (e === _KEU_BASI || basi()) return;
              body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--danger)">Gagal memuat: ${esc(e?.message || String(e))}</div>`;
            }
          }

          function rKeuangan() {
            const body = document.getElementById('laporan-body');
            if (!body) return;
            if (_finTab === 'sales-expenses') { if (_finData) body.innerHTML = rFinSalesExpenses(_finData); }
            else if (_finTab === 'pl') { if (_finData) body.innerHTML = rFinPL(_finData); }
            else if (_finTab === 'pl-orders') { if (_finData) body.innerHTML = rFinPLOrders(_finData); }
            else if (_finTab === 'cashflow') { if (_finData) body.innerHTML = rFinCashFlow(_finData); }
            else if (_finTab === 'neraca') { if (_finData) body.innerHTML = rFinNeraca(_finData); }
            else if (_finTab === 'trial-balance') rFinTrialBalance();
            else if (_finTab === 'general-ledger') rFinGeneralLedger();
            else if (_finTab === 'pl-comparative') rFinPLComparative();
            else if (_finTab === 'pendapatan-kategori') rFinPendapatanKategori();
            else if (_finTab === 'rekonsiliasi') rFinInventoryReconciliation();
            else if (_finTab === 'close-period') rFinPeriodClosing();
          }

          // ── GL Modal (drill-down dari Pos Akun) ────────────────────────────────

          function _ensureGlModal() {
            if (document.getElementById('gl-modal')) return;
            const el = document.createElement('div');
            el.className = 'overlay';
            el.id = 'gl-modal';
            el.setAttribute('onclick', "if(event.target===this)cModal('gl-modal')");
            el.innerHTML =
              '<div class="modal" style="width:820px;overflow:hidden;display:flex;flex-direction:column">'+
                '<div class="mhd">'+
                  '<div>'+
                    '<span class="mtitle" id="gl-modal-title"></span>'+
                    '<span id="gl-modal-kode" style="font-size:11px;font-family:monospace;color:var(--text3);margin-left:6px"></span>'+
                  '</div>'+
                  '<button class="btn-icon" onclick="cModal(\'gl-modal\')">'+
                    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'+
                  '</button>'+
                '</div>'+
                '<div id="gl-modal-body" style="overflow-y:auto;flex:1;font-size:12px;min-height:0"></div>'+
              '</div>';
            document.body.appendChild(el);
          }

          async function openGlDrawer(coaId, coaNama, coaKode) {
            if (!coaId) return;
            _ensureGlModal();
            const modalBody = document.getElementById('gl-modal-body');
            document.getElementById('gl-modal-title').textContent = coaNama || '';
            document.getElementById('gl-modal-kode').textContent  = coaKode ? '('+coaKode+')' : '';
            modalBody.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Memuat...</div>';
            oModal('gl-modal');
            try {
              const from = document.getElementById('fin-from')?.value;
              const to   = document.getElementById('fin-to')?.value;
              const data = await api('GET', `/finance/general-ledger?coa_id=${encodeURIComponent(coaId)}&from=${from}&to=${to}`);
              modalBody.innerHTML = rGlDetail(data);
            } catch(e) {
              modalBody.innerHTML = '<div style="padding:24px;text-align:center;color:var(--danger-soft)">Gagal: '+(e?.message||e)+'</div>';
            }
          }

          function rGlDetail(data) {
            const lines     = data?.transaksi || [];
            const saldoAwal = data?.saldo_awal || 0;
            const totalD    = data?.total_debit  || 0;
            const totalK    = data?.total_kredit || 0;
            const saldoAkhr = data?.saldo_akhir  || 0;
            const fRp = n => 'Rp '+Number(n||0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
            if (!lines.length) return '<div style="padding:24px;text-align:center;color:var(--text3)">Tidak ada transaksi dalam periode ini.</div>';
            let h = '<table>';
            h += '<thead><tr style="position:sticky;top:0;background:var(--card);z-index:1;border-bottom:2px solid var(--border)">';
            h += '<th style="padding:7px 12px;font-size:11px">Tanggal</th>';
            h += '<th style="padding:7px 12px;font-size:11px">No JE</th>';
            h += '<th style="padding:7px 12px;font-size:11px">Keterangan</th>';
            h += '<th style="padding:7px 12px;text-align:right;font-size:11px">Debit</th>';
            h += '<th style="padding:7px 12px;text-align:right;font-size:11px">Kredit</th>';
            h += '<th style="padding:7px 12px;text-align:right;font-size:11px">Saldo</th>';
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
            h += '<tr style="border-top:2px solid var(--border);background:var(--card)">';
            h += '<td colspan="3" style="padding:8px 12px;font-weight:700;color:var(--text2)">Total Mutasi</td>';
            h += '<td style="padding:8px 12px;text-align:right;font-weight:700">'+fRp(totalD)+'</td>';
            h += '<td style="padding:8px 12px;text-align:right;font-weight:700">'+fRp(totalK)+'</td>';
            h += '<td style="padding:8px 12px;text-align:right;font-weight:800">'+fRp(saldoAkhr)+'</td>';
            h += '</tr></tbody></table>';
            return h;
          }

          function finRp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}); }
          function finPct(n) { return Number(n || 0).toFixed(1) + '%'; }
          function finColor(n) { return Number(n) < 0 ? 'color:var(--danger)' : 'color:var(--accent)'; }
