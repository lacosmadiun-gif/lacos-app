          // ── P&L COMPARATIVE (Laba-Rugi Komparasi) ──
          // Backend returns: { period1, period2, revenue, hpp, laba_kotor, beban, laba_bersih, margin_pct }
          // Each metric (except margin_pct) is: { period1: number, period2: number, variance: number, variance_pct: number|null }
          // margin_pct is: { period1: number, period2: number }
          let FIN_PL_COMPARATIVE = null; // raw response object
          let _plCompPeriod1 = null;
          let _plCompPeriod2 = null;

          async function loadFinPLComparative(period1, period2) {
            if (!period1 || !period2) return;
            try {
              let q = '';
              if (period1) q += `period1=${period1}`;
              if (period2) q += (q ? '&' : '') + `period2=${period2}`;
              const endpoint = q ? `/finance/pl-comparative?${q}` : '/finance/pl-comparative';
              const d = await api('GET', endpoint);
              FIN_PL_COMPARATIVE = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
            } catch (e) {
              console.error('Error loading P&L comparative:', e);
              FIN_PL_COMPARATIVE = null;
            }
          }

          function setPlCompPeriod(field, val) {
            if (field === 'period1') _plCompPeriod1 = val;
            else _plCompPeriod2 = val;
            if (_plCompPeriod1 && _plCompPeriod2) {
              loadFinPLComparative(_plCompPeriod1, _plCompPeriod2).then(() => rFinPLComparative());
            }
          }

          function rFinPLComparative() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            const label1 = _plCompPeriod1 || 'Periode 1';
            const label2 = _plCompPeriod2 || 'Periode 2';

            if (!FIN_PL_COMPARATIVE) {
              cont.innerHTML = `
                <div style="padding:20px;">
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px;">
                    <div>
                      <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 1</label>
                      <div class="dp-wrap" id="pl-comp-period1-wrap">
                        <div class="dp-trigger" id="pl-comp-period1-trigger" onclick="dpToggle('pl-comp-period1')">
                          <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="3" y="4" width="18" height="18" rx="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/>
                            <line x1="8" y1="2" x2="8" y2="6"/>
                            <line x1="3" y1="10" x2="21" y2="10"/>
                          </svg>
                          <span class="dp-val" id="pl-comp-period1-label">Pilih periode</span>
                        </div>
                        <input type="hidden" id="pl-comp-period1" value="${_plCompPeriod1 || ''}">
                      </div>
                    </div>
                    <div>
                      <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 2</label>
                      <div class="dp-wrap" id="pl-comp-period2-wrap">
                        <div class="dp-trigger" id="pl-comp-period2-trigger" onclick="dpToggle('pl-comp-period2')">
                          <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="3" y="4" width="18" height="18" rx="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/>
                            <line x1="8" y1="2" x2="8" y2="6"/>
                            <line x1="3" y1="10" x2="21" y2="10"/>
                          </svg>
                          <span class="dp-val" id="pl-comp-period2-label">Pilih periode</span>
                        </div>
                        <input type="hidden" id="pl-comp-period2" value="${_plCompPeriod2 || ''}">
                      </div>
                    </div>
                  </div>
                  <div class="empty-state"><p>Tidak ada data atau pilih kedua periode terlebih dahulu</p></div>
                </div>
              `;
              dpInitFromEl('pl-comp-period1', { ph: 'Pilih periode', monthOnly: true, onChange: v => setPlCompPeriod('period1', v) });
              dpInitFromEl('pl-comp-period2', { ph: 'Pilih periode', monthOnly: true, onChange: v => setPlCompPeriod('period2', v) });
              return;
            }

            // Map the named metric keys into display rows.
            // For revenue/laba_kotor/laba_bersih: positive variance is good (green)
            // For hpp/beban: positive variance (cost went up) is bad (red)
            const metricRows = [
              { label: 'Pendapatan',    key: 'revenue',     isCost: false },
              { label: 'HPP',           key: 'hpp',         isCost: true  },
              { label: 'Laba Kotor',    key: 'laba_kotor',  isCost: false },
              { label: 'Beban Operasional', key: 'beban',   isCost: true  },
              { label: 'Laba Bersih',   key: 'laba_bersih', isCost: false },
            ];

            const rows = metricRows.map(m => {
              const metric = FIN_PL_COMPARATIVE[m.key];
              if (!metric) return '';
              const val1       = metric.period1 ?? 0;
              const val2       = metric.period2 ?? 0;
              const varRp      = metric.variance ?? (val2 - val1);
              const varPct     = metric.variance_pct != null
                ? metric.variance_pct.toFixed(1)
                : (val1 !== 0 ? ((varRp / Math.abs(val1)) * 100).toFixed(1) : '0.0');
              // For cost items: going up is bad; for income: going up is good
              const isPositive = m.isCost ? varRp < 0 : varRp > 0;
              const isNegative = m.isCost ? varRp > 0 : varRp < 0;
              const varColor   = isPositive ? 'var(--green)' : (isNegative ? 'var(--err)' : 'var(--text2)');

              return `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:10px 14px;font-weight:600;">${esc(m.label)}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(val1)}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(val2)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${varColor};font-weight:600;">${idr(varRp)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${varColor};font-weight:600;">${varPct}%</td>
                </tr>
              `;
            });

            // Add margin row separately (no variance_pct, just two values)
            const marginRow = (() => {
              const m = FIN_PL_COMPARATIVE.margin_pct;
              if (!m) return '';
              const v1 = (m.period1 ?? 0).toFixed(1);
              const v2 = (m.period2 ?? 0).toFixed(1);
              const diff = ((m.period2 ?? 0) - (m.period1 ?? 0)).toFixed(1);
              const diffColor = parseFloat(diff) > 0 ? 'var(--green)' : (parseFloat(diff) < 0 ? 'var(--err)' : 'var(--text2)');
              return `
                <tr style="border-bottom:1px solid var(--border);background:var(--surface);">
                  <td style="padding:10px 14px;font-weight:600;color:var(--text3);font-size:12px;">Margin Bersih</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);">${v1}%</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);">${v2}%</td>
                  <td style="padding:10px 14px;text-align:right;color:${diffColor};font-weight:600;">${diff > 0 ? '+' : ''}${diff}pp</td>
                  <td style="padding:10px 14px;text-align:right;">-</td>
                </tr>
              `;
            })();

            const html = `
              <div style="padding:20px;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px;">
                  <div>
                    <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 1</label>
                    <div class="dp-wrap" id="pl-comp-period1-wrap">
                      <div class="dp-trigger" id="pl-comp-period1-trigger" onclick="dpToggle('pl-comp-period1')">
                        <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <rect x="3" y="4" width="18" height="18" rx="2"/>
                          <line x1="16" y1="2" x2="16" y2="6"/>
                          <line x1="8" y1="2" x2="8" y2="6"/>
                          <line x1="3" y1="10" x2="21" y2="10"/>
                        </svg>
                        <span class="dp-val" id="pl-comp-period1-label">Pilih periode</span>
                      </div>
                      <input type="hidden" id="pl-comp-period1" value="${_plCompPeriod1 || ''}">
                    </div>
                  </div>
                  <div>
                    <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 2</label>
                    <div class="dp-wrap" id="pl-comp-period2-wrap">
                      <div class="dp-trigger" id="pl-comp-period2-trigger" onclick="dpToggle('pl-comp-period2')">
                        <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <rect x="3" y="4" width="18" height="18" rx="2"/>
                          <line x1="16" y1="2" x2="16" y2="6"/>
                          <line x1="8" y1="2" x2="8" y2="6"/>
                          <line x1="3" y1="10" x2="21" y2="10"/>
                        </svg>
                        <span class="dp-val" id="pl-comp-period2-label">Pilih periode</span>
                      </div>
                      <input type="hidden" id="pl-comp-period2" value="${_plCompPeriod2 || ''}">
                    </div>
                  </div>
                </div>
                <div style="overflow-x:auto;">
                  <table style="border-collapse:collapse;width:100%;">
                    <thead>
                      <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                        <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Akun</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">${label1}</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">${label2}</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians (Rp)</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${rows.join('')}
                      ${marginRow}
                    </tbody>
                  </table>
                </div>
              </div>
            `;
            cont.innerHTML = html;
            dpInitFromEl('pl-comp-period1', { ph: 'Pilih periode', monthOnly: true, onChange: v => setPlCompPeriod('period1', v) });
            dpInitFromEl('pl-comp-period2', { ph: 'Pilih periode', monthOnly: true, onChange: v => setPlCompPeriod('period2', v) });
          }
