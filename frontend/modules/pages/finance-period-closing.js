          // ── PERIOD CLOSING (Tutup Buku) ──
          let FIN_CLOSED_PERIODS = [];

          async function loadFinClosedPeriods() {
            try {
              const d = await api('GET', '/finance/closed-periods');
              FIN_CLOSED_PERIODS = Array.isArray(d) ? d : [];
            } catch (e) {
              console.error('Error loading closed periods:', e);
              FIN_CLOSED_PERIODS = [];
            }
          }

          async function closePeriod(periodEnd) {
            if (!periodEnd) {
              alert('Pilih tanggal akhir periode');
              return;
            }
            if (!confirm(`Tutup periode hingga ${periodEnd}? Aksi ini tidak dapat dibatalkan.`)) return;

            try {
              // Backend reads period_end from query params, not body
              await api('POST', `/finance/close-period?period_end=${encodeURIComponent(periodEnd)}`, {});
              alert('Periode berhasil ditutup');
              loadFinClosedPeriods().then(() => rFinPeriodClosing());
            } catch (e) {
              alert('Error: ' + (e.message || 'Gagal tutup periode'));
            }
          }

          async function reopenPeriod(periodId) {
            if (!confirm('Buka kembali periode? Hanya admin yang dapat melakukan ini.')) return;

            try {
              // Backend reads period_id from query params, not body
              await api('POST', `/finance/reopen-period?period_id=${encodeURIComponent(periodId)}`, {});
              alert('Periode berhasil dibuka kembali');
              loadFinClosedPeriods().then(() => rFinPeriodClosing());
            } catch (e) {
              alert('Error: ' + (e.message || 'Gagal buka periode'));
            }
          }

          function _buildInvReconSection() {
            if (!FIN_INV_RECONCILIATION.length) {
              return `${_invReconDatePickerHtml()}<div style="padding:20px;text-align:center;color:var(--text3);font-size:13px;">Pilih tanggal untuk melihat rekonsiliasi persediaan.</div>`;
            }
            const d = FIN_INV_RECONCILIATION_DATA;
            const totalOpVal  = d?.operational_valuation    ?? 0;
            const totalJoVal  = d?.journal_persediaan_balance ?? 0;
            const totalVarRp  = d?.variance                 ?? 0;
            const totalVarPct = d?.variance_pct;
            const statusColor = d?.status === 'critical' ? 'var(--err)' : d?.status === 'warning' ? 'var(--orange)' : 'var(--green)';
            const statusLabel = d?.status === 'critical' ? 'Kritis' : d?.status === 'warning' ? 'Peringatan' : 'Normal';
            const summaryHtml = d?.summary ? `
              <div style="margin-bottom:16px;padding:12px 14px;background:var(--surface);border-radius:6px;display:flex;gap:20px;flex-wrap:wrap;align-items:center;">
                <div><span style="color:var(--text3);font-size:12px;">Status:</span> <strong style="color:${statusColor};">${statusLabel}</strong></div>
                <div><span style="color:var(--text3);font-size:12px;">Total Material:</span> <strong>${d.summary.total_materials}</strong></div>
                <div><span style="color:var(--text3);font-size:12px;">Match Sempurna:</span> <strong style="color:var(--green);">${d.summary.perfect_match}</strong></div>
                <div><span style="color:var(--text3);font-size:12px;">Varians &gt;5%:</span> <strong style="color:var(--err);">${d.summary.variance_gt_5pct}</strong></div>
              </div>` : '';
            const rows = FIN_INV_RECONCILIATION.map(row => {
              const opVal = row.operational_value || 0;
              const joVal = row.journal_allocated || 0;
              const varRp = row.variance || 0;
              const varPct = row.variance_pct;
              const absPct = varPct != null ? Math.abs(varPct) : 0;
              const highlight = absPct > 5 || Math.abs(varRp) > 500000;
              const bgColor   = highlight ? 'rgba(var(--err-rgb,220,53,69),0.05)' : 'transparent';
              const txtColor  = varRp !== 0 ? 'var(--err)' : 'var(--text)';
              const notesHtml = row.notes ? `<div style="font-size:11px;color:var(--text3);margin-top:2px;">${esc(row.notes)}</div>` : '';
              return `<tr style="border-bottom:1px solid var(--border);background:${bgColor};">
                <td style="padding:10px 14px;font-weight:600;">${esc(row.nama || '-')}${notesHtml}</td>
                <td style="padding:10px 14px;text-align:right;color:var(--text2);">${row.stok_qty != null ? row.stok_qty : '-'} ${esc(row.unit || '')}</td>
                <td style="padding:10px 14px;text-align:right;">${idr(opVal)}</td>
                <td style="padding:10px 14px;text-align:right;">${idr(joVal)}</td>
                <td style="padding:10px 14px;text-align:right;color:${txtColor};font-weight:600;">${idr(varRp)}</td>
                <td style="padding:10px 14px;text-align:right;color:${txtColor};font-weight:600;">${varPct != null ? varPct.toFixed(2) + '%' : '-'}</td>
              </tr>`;
            }).join('');
            return `${_invReconDatePickerHtml()}
              <div style="padding:20px;">
                ${summaryHtml}
                <p style="font-size:11px;color:var(--text3);margin-bottom:12px;">Rekonsiliasi berbasis nilai (Rp). Nilai Operasional = stok_qty x harga_beli. Nilai Jurnal = saldo akumulatif akun 1-1300 per material.</p>
                <table style="border-collapse:collapse;width:100%;">
                  <thead><tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                    <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Material</th>
                    <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Stok (Qty)</th>
                    <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Nilai Operasional</th>
                    <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Nilai Jurnal (1-1300)</th>
                    <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians (Rp)</th>
                    <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Varians %</th>
                  </tr></thead>
                  <tbody>
                    ${rows}
                    <tr style="border-top:2px solid var(--border2);background:var(--surface2);font-weight:700;">
                      <td style="padding:12px 14px;" colspan="2">Total</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalOpVal)}</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalJoVal)}</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarRp !== 0 ? 'var(--err)' : 'var(--text)'};">${idr(totalVarRp)}</td>
                      <td style="padding:12px 14px;text-align:right;color:${totalVarRp !== 0 ? 'var(--err)' : 'var(--text)'};">${totalVarPct != null ? totalVarPct.toFixed(2) + '%' : '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>`;
          }

          function rFinPeriodClosing() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            const isAdmin = hasPermission('admin') || hasPermission('keuangan');
            const dateInputLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const today = dateInputLocal(new Date());

            const closedRows = FIN_CLOSED_PERIODS.map(period => `
              <tr style="border-bottom:1px solid var(--border);">
                <td style="padding:10px 14px;">${esc(period.period_end || '-')}</td>
                <td style="padding:10px 14px;"><span style="background:var(--surface2);color:var(--text2);padding:4px 10px;border-radius:4px;font-size:12px;font-weight:600;">Terkunci</span></td>
                <td style="padding:10px 14px;text-align:right;">
                  ${isAdmin ? `<button class="btn btn-sm btn-ghost" onclick="reopenPeriod('${esc(period.id)}')" style="padding:6px 12px;font-size:12px;">Buka Kembali</button>` : '-'}
                </td>
              </tr>
            `).join('');

            const html = `
              <div style="padding:20px;">
                <div style="margin-bottom:24px;padding:16px;background:var(--surface);border-radius:8px;border:1px solid var(--border);">
                  <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:8px;">Tutup Periode Baru</label>
                  <div class="dp-wrap" id="close-period-inp-wrap">
                    <div class="dp-trigger" id="close-period-inp-trigger" onclick="dpToggle('close-period-inp')">
                      <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="4" width="18" height="18" rx="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                      </svg>
                      <span class="dp-val" id="close-period-inp-label">Pilih tanggal tutup</span>
                    </div>
                    <input type="hidden" id="close-period-inp" value="${today}">
                  </div>
                  <button class="btn btn-blue" onclick="closePeriod(document.getElementById('close-period-inp').value)" style="padding:10px 20px;margin-top:10px;">Tutup Periode</button>
                </div>

                <div>
                  <h3 style="font-size:13px;font-weight:700;margin-bottom:12px;text-transform:uppercase;color:var(--text3);">Periode Tertutup</h3>
                  ${FIN_CLOSED_PERIODS.length ? `
                    <table style="border-collapse:collapse;width:100%;">
                      <thead>
                        <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                          <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Tanggal Akhir</th>
                          <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Status</th>
                          <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${closedRows}
                      </tbody>
                    </table>
                  ` : '<div class="empty-state"><p>Belum ada periode yang ditutup</p></div>'}
                </div>
              </div>
            `;
            const reconSection = `
              <div style="margin-top:28px;border-top:1px solid var(--border);padding-top:4px;">
                <div style="padding:16px 20px 0;font-size:13px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;">Rekonsiliasi Persediaan</div>
                ${_buildInvReconSection()}
              </div>`;
            cont.innerHTML = html + reconSection;
            dpInitFromEl('close-period-inp', { ph: 'Pilih tanggal tutup' });
            dpInitFromEl('inv-recon-asof', { ph: 'Pilih tanggal', onChange: v => setInvReconAsOf(v) });
          }
