          // ── INVENTORY RECONCILIATION (Rekonsiliasi Persediaan) ──
          let FIN_INV_RECONCILIATION = [];

          async function loadFinInventoryReconciliation(asOf) {
            try {
              const q = asOf ? `?as_of=${asOf}` : '';
              const d = await api('GET', `/finance/inventory-reconciliation${q}`);
              FIN_INV_RECONCILIATION = Array.isArray(d) ? d : [];
            } catch (e) {
              console.error('Error loading inventory reconciliation:', e);
              FIN_INV_RECONCILIATION = [];
            }
          }

          function rFinInventoryReconciliation() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            if (!FIN_INV_RECONCILIATION.length) {
              cont.innerHTML = '<div class="empty-state"><p>Tidak ada data</p></div>';
              return;
            }

            // Calculate totals and identify variances
            let totalJournalQty = 0;
            let totalOperationalQty = 0;
            let totalVarianceQty = 0;
            let totalVarianceRp = 0;

            const rows = FIN_INV_RECONCILIATION.map(row => {
              const journalQty = row.journal_qty || 0;
              const operationalQty = row.operational_qty || 0;
              const varianceQty = operationalQty - journalQty;
              const varianceRp = row.variance_rp || 0;
              const variancePct = journalQty > 0 ? Math.abs((varianceQty / journalQty) * 100) : 0;

              totalJournalQty += journalQty;
              totalOperationalQty += operationalQty;
              totalVarianceQty += varianceQty;
              totalVarianceRp += varianceRp;

              // Highlight if variance > 0.5% or > 100 units
              const highlightVariance = variancePct > 0.5 || Math.abs(varianceQty) > 100;
              const bgColor = highlightVariance ? 'var(--warning-soft)' : 'transparent';
              const textColor = varianceQty !== 0 ? 'var(--err)' : 'var(--text)';

              return `
                <tr style="border-bottom:1px solid var(--border);background:${bgColor};">
                  <td style="padding:10px 14px;font-weight:600;">${esc(row.material_name || '-')}</td>
                  <td style="padding:10px 14px;text-align:right;">${journalQty} ${esc(row.satuan || '')}</td>
                  <td style="padding:10px 14px;text-align:right;">${operationalQty} ${esc(row.satuan || '')}</td>
                  <td style="padding:10px 14px;text-align:right;color:${textColor};font-weight:600;">${varianceQty} ${esc(row.satuan || '')}</td>
                  <td style="padding:10px 14px;text-align:right;color:${textColor};font-weight:600;">${variancePct.toFixed(2)}%</td>
                  <td style="padding:10px 14px;text-align:right;color:${textColor};font-weight:600;">${idr(varianceRp)}</td>
                </tr>
              `;
            });

            const totalVariancePct = totalJournalQty > 0 ? Math.abs((totalVarianceQty / totalJournalQty) * 100) : 0;

            const html = `
              <div style="padding:20px;">
                <table style="border-collapse:collapse;width:100%;">
                  <thead>
                    <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                      <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Material</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Qty Journal</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Qty Operasional</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians Qty</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians %</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rows.join('')}
                    <tr style="border-top:2px solid var(--border2);background:var(--surface2);font-weight:700;">
                      <td style="padding:12px 14px;">Total</td>
                      <td style="padding:12px 14px;text-align:right;">${totalJournalQty}</td>
                      <td style="padding:12px 14px;text-align:right;">${totalOperationalQty}</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarianceQty !== 0 ? 'var(--err)' : 'var(--text)'};">${totalVarianceQty}</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarianceQty !== 0 ? 'var(--err)' : 'var(--text)'};">${totalVariancePct.toFixed(2)}%</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarianceRp !== 0 ? 'var(--err)' : 'var(--text)'};">${idr(totalVarianceRp)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            `;
            cont.innerHTML = html;
          }
