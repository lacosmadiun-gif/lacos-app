          // ── INVENTORY RECONCILIATION (Rekonsiliasi Persediaan) ──
          // Backend returns (Rp-based valuation, NOT qty-based):
          //   { as_of, journal_persediaan_balance, operational_valuation, variance, variance_pct,
          //     status, detail_by_material: [{material_id, nama, unit, stok_qty, harga_beli,
          //     operational_value, journal_allocated, variance, variance_pct, notes}], summary }
          let FIN_INV_RECONCILIATION_DATA = null; // full response object
          let FIN_INV_RECONCILIATION = [];        // detail_by_material array
          let _invReconAsOf = null;

          function setInvReconAsOf(dateStr) {
            _invReconAsOf = dateStr;
            loadFinInventoryReconciliation(dateStr).then(() => rFinInventoryReconciliation());
          }

          async function loadFinInventoryReconciliation(asOf) {
            try {
              const q = asOf ? `?as_of=${asOf}` : '';
              const d = await api('GET', `/finance/inventory-reconciliation${q}`);
              FIN_INV_RECONCILIATION_DATA = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
              FIN_INV_RECONCILIATION = FIN_INV_RECONCILIATION_DATA ? (FIN_INV_RECONCILIATION_DATA.detail_by_material || []) : [];
            } catch (e) {
              console.error('Error loading inventory reconciliation:', e);
              FIN_INV_RECONCILIATION_DATA = null;
              FIN_INV_RECONCILIATION = [];
            }
          }

          function _invReconDatePickerHtml() {
            const today = (d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`)(new Date());
            const val = _invReconAsOf || today;
            return `
              <div style="padding:20px;border-bottom:1px solid var(--border);background:var(--surface);">
                <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Rekonsiliasi Per Tanggal</label>
                <div class="dp-wrap" id="inv-recon-asof-wrap">
                  <div class="dp-trigger" id="inv-recon-asof-trigger" onclick="dpToggle('inv-recon-asof')">
                    <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2"/>
                      <line x1="16" y1="2" x2="16" y2="6"/>
                      <line x1="8" y1="2" x2="8" y2="6"/>
                      <line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    <span class="dp-val" id="inv-recon-asof-label">Pilih tanggal</span>
                  </div>
                  <input type="hidden" id="inv-recon-asof" value="${val}">
                </div>
              </div>
            `;
          }

          function rFinInventoryReconciliation() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            if (!FIN_INV_RECONCILIATION.length) {
              cont.innerHTML = `${_invReconDatePickerHtml()}<div class="empty-state"><p>Tidak ada data</p></div>`;
              dpInitFromEl('inv-recon-asof', { ph: 'Pilih tanggal', onChange: v => setInvReconAsOf(v) });
              return;
            }

            // Values are Rp-based (valuation), not qty-based.
            // Each row: { nama, unit, stok_qty, harga_beli, operational_value,
            //             journal_allocated, variance, variance_pct, notes }
            const rows = FIN_INV_RECONCILIATION.map(row => {
              const opVal    = row.operational_value  || 0;
              const joVal    = row.journal_allocated  || 0;
              const varRp    = row.variance           || 0;
              const varPct   = row.variance_pct;
              const absPct   = varPct != null ? Math.abs(varPct) : 0;

              const highlightVariance = absPct > 5 || Math.abs(varRp) > 500000;
              const bgColor  = highlightVariance ? 'rgba(var(--err-rgb,220,53,69),0.05)' : 'transparent';
              const textColor = varRp !== 0 ? 'var(--err)' : 'var(--text)';

              const pctDisplay = varPct != null ? `${varPct.toFixed(2)}%` : '-';
              const notesHtml  = row.notes
                ? `<div style="font-size:11px;color:var(--text3);margin-top:2px;">${esc(row.notes)}</div>`
                : '';

              return `
                <tr style="border-bottom:1px solid var(--border);background:${bgColor};">
                  <td style="padding:10px 14px;font-weight:600;">
                    ${esc(row.nama || '-')}${notesHtml}
                  </td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);">${row.stok_qty != null ? row.stok_qty : '-'} ${esc(row.unit || '')}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(opVal)}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(joVal)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${textColor};font-weight:600;">${idr(varRp)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${textColor};font-weight:600;">${pctDisplay}</td>
                </tr>
              `;
            });

            // Use totals from the response object
            const d              = FIN_INV_RECONCILIATION_DATA;
            const totalOpVal     = d?.operational_valuation    ?? 0;
            const totalJoVal     = d?.journal_persediaan_balance ?? 0;
            const totalVarRp     = d?.variance                 ?? 0;
            const totalVarPct    = d?.variance_pct;
            const statusLabel    = d?.status === 'critical' ? 'Kritis' : d?.status === 'warning' ? 'Peringatan' : 'Normal';
            const statusColor    = d?.status === 'critical' ? 'var(--err)' : d?.status === 'warning' ? 'var(--orange)' : 'var(--green)';
            const summaryHtml    = d?.summary ? `
              <div style="margin-bottom:16px;padding:12px 14px;background:var(--surface);border-radius:6px;display:flex;gap:20px;flex-wrap:wrap;align-items:center;">
                <div><span style="color:var(--text3);font-size:12px;">Status:</span> <strong style="color:${statusColor};">${statusLabel}</strong></div>
                <div><span style="color:var(--text3);font-size:12px;">Total Material:</span> <strong>${d.summary.total_materials}</strong></div>
                <div><span style="color:var(--text3);font-size:12px;">Match Sempurna:</span> <strong style="color:var(--green);">${d.summary.perfect_match}</strong></div>
                <div><span style="color:var(--text3);font-size:12px;">Varians &gt;5%:</span> <strong style="color:var(--err);">${d.summary.variance_gt_5pct}</strong></div>
              </div>
            ` : '';

            const html = `
              ${_invReconDatePickerHtml()}
              <div style="padding:20px;">
                ${summaryHtml}
                <p style="font-size:11px;color:var(--text3);margin-bottom:12px;">Rekonsiliasi berbasis nilai (Rp). Nilai Operasional = stok_qty x harga_beli. Nilai Jurnal = saldo akumulatif akun 1-1300 per material.</p>
                <table style="border-collapse:collapse;width:100%;">
                  <thead>
                    <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                      <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Material</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Stok (Qty)</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Nilai Operasional</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Nilai Jurnal (1-1300)</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians (Rp)</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians %</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rows.join('')}
                    <tr style="border-top:2px solid var(--border2);background:var(--surface2);font-weight:700;">
                      <td style="padding:12px 14px;" colspan="2">Total</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalOpVal)}</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalJoVal)}</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarRp !== 0 ? 'var(--err)' : 'var(--text)'};">${idr(totalVarRp)}</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarRp !== 0 ? 'var(--err)' : 'var(--text)'};">${totalVarPct != null ? totalVarPct.toFixed(2) + '%' : '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            `;
            cont.innerHTML = html;
            dpInitFromEl('inv-recon-asof', { ph: 'Pilih tanggal', onChange: v => setInvReconAsOf(v) });
          }
