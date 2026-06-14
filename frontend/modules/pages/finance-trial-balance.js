          // ── TRIAL BALANCE (Neraca Saldo) ──
          let FIN_TRIAL_BALANCE = [];

          async function loadFinTrialBalance(from, to) {
            try {
              const q = from && to ? `?from=${from}&to=${to}` : '';
              const d = await api('GET', `/finance/trial-balance${q}`);
              FIN_TRIAL_BALANCE = Array.isArray(d) ? d : [];
            } catch (e) {
              console.error('Error loading trial balance:', e);
              FIN_TRIAL_BALANCE = [];
            }
          }

          function rFinTrialBalance() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            if (!FIN_TRIAL_BALANCE.length) {
              cont.innerHTML = '<div class="empty-state"><p>Tidak ada data</p></div>';
              return;
            }

            // Calculate totals
            let totalDebit = 0;
            let totalCredit = 0;
            FIN_TRIAL_BALANCE.forEach(row => {
              totalDebit += (row.debit || 0);
              totalCredit += (row.credit || 0);
            });

            const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;
            const balanceIndicator = isBalanced
              ? '<div style="color:var(--green);font-weight:700;font-size:14px;">✓ Seimbang</div>'
              : '<div style="color:var(--err);font-weight:700;font-size:14px;">⚠ Tidak Seimbang</div>';

            const rows = FIN_TRIAL_BALANCE.map(row => `
              <tr>
                <td style="padding:10px 14px;color:var(--text3);font-weight:600;">${esc(row.coa_code || '-')}</td>
                <td style="padding:10px 14px;">${esc(row.coa_name || '-')}</td>
                <td style="padding:10px 14px;text-align:right;">${(row.debit || 0) > 0 ? idr(row.debit) : '-'}</td>
                <td style="padding:10px 14px;text-align:right;">${(row.credit || 0) > 0 ? idr(row.credit) : '-'}</td>
              </tr>
            `).join('');

            const html = `
              <div style="padding:20px;">
                <table style="width:100%;border-collapse:collapse;">
                  <thead>
                    <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                      <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Kode</th>
                      <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Nama Akun</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Debit</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Kredit</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rows}
                    <tr style="border-top:2px solid var(--border2);background:var(--surface2);font-weight:700;">
                      <td colspan="2" style="padding:12px 14px;">Total</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalDebit)}</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalCredit)}</td>
                    </tr>
                  </tbody>
                </table>
                <div style="margin-top:16px;padding:12px 14px;background:var(--surface);border-radius:6px;display:flex;justify-content:space-between;align-items:center;">
                  <span style="color:var(--text2);">Status Keseimbangan:</span>
                  ${balanceIndicator}
                </div>
              </div>
            `;
            cont.innerHTML = html;
          }
