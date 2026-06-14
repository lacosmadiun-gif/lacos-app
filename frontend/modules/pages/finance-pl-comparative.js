          // ── P&L COMPARATIVE (Laba-Rugi Komparasi) ──
          let FIN_PL_COMPARATIVE = [];
          let _plCompPeriod1 = null;
          let _plCompPeriod2 = null;

          async function loadFinPLComparative(period1, period2) {
            try {
              let q = '';
              if (period1) q += `period1=${period1}`;
              if (period2) q += (q ? '&' : '') + `period2=${period2}`;
              const endpoint = q ? `/finance/pl-comparative?${q}` : '/finance/pl-comparative';
              const d = await api('GET', endpoint);
              FIN_PL_COMPARATIVE = Array.isArray(d) ? d : [];
            } catch (e) {
              console.error('Error loading P&L comparative:', e);
              FIN_PL_COMPARATIVE = [];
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

            if (!FIN_PL_COMPARATIVE.length) {
              cont.innerHTML = `
                <div style="padding:20px;">
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px;">
                    <div>
                      <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 1</label>
                      <input type="month" value="${_plCompPeriod1 || ''}" onchange="setPlCompPeriod('period1', this.value)" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
                    </div>
                    <div>
                      <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 2</label>
                      <input type="month" value="${_plCompPeriod2 || ''}" onchange="setPlCompPeriod('period2', this.value)" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
                    </div>
                  </div>
                  <div class="empty-state"><p>Tidak ada data atau pilih kedua periode terlebih dahulu</p></div>
                </div>
              `;
              return;
            }

            const rows = FIN_PL_COMPARATIVE.map(row => {
              const val1 = row.value_period1 || 0;
              const val2 = row.value_period2 || 0;
              const varianceRp = val2 - val1;
              const variancePct = val1 !== 0 ? ((varianceRp / Math.abs(val1)) * 100).toFixed(1) : 0;
              const varianceColor = varianceRp > 0 ? 'var(--green)' : (varianceRp < 0 ? 'var(--err)' : 'var(--text2)');

              return `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:10px 14px;font-weight:600;">${esc(row.account_name || '-')}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(val1)}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(val2)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${varianceColor};font-weight:600;">${idr(varianceRp)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${varianceColor};font-weight:600;">${variancePct}%</td>
                </tr>
              `;
            });

            const html = `
              <div style="padding:20px;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px;">
                  <div>
                    <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 1</label>
                    <input type="month" value="${_plCompPeriod1 || ''}" onchange="setPlCompPeriod('period1', this.value)" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
                  </div>
                  <div>
                    <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Periode 2</label>
                    <input type="month" value="${_plCompPeriod2 || ''}" onchange="setPlCompPeriod('period2', this.value)" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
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
                    </tbody>
                  </table>
                </div>
              </div>
            `;
            cont.innerHTML = html;
          }
