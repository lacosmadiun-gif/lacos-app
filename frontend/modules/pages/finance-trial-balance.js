          // ── TRIAL BALANCE (Neraca Saldo) ──
          // Backend returns: { period, rows: [{coa_kode, coa_nama, coa_tipe, debit, kredit}],
          //                    totalDebit, totalKredit, selisih, balanced }
          let FIN_TRIAL_BALANCE_DATA = null; // full response object
          let FIN_TRIAL_BALANCE = [];        // rows array (kept for GL dropdown reuse)

          async function loadFinTrialBalance(from, to) {
            try {
              const q = from && to ? `?from=${from}&to=${to}` : '';
              const d = await api('GET', `/finance/trial-balance${q}`);
              FIN_TRIAL_BALANCE_DATA = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
              FIN_TRIAL_BALANCE = FIN_TRIAL_BALANCE_DATA ? (FIN_TRIAL_BALANCE_DATA.rows || []) : [];
            } catch (e) {
              console.error('Error loading trial balance:', e);
              FIN_TRIAL_BALANCE_DATA = null;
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

            // Use totals from backend response — already computed correctly there
            const totalDebit  = FIN_TRIAL_BALANCE_DATA?.totalDebit  ?? FIN_TRIAL_BALANCE.reduce((s, r) => s + (r.debit  || 0), 0);
            const totalCredit = FIN_TRIAL_BALANCE_DATA?.totalKredit ?? FIN_TRIAL_BALANCE.reduce((s, r) => s + (r.kredit || 0), 0);
            const isBalanced  = FIN_TRIAL_BALANCE_DATA?.balanced    ?? (Math.abs(totalDebit - totalCredit) < 0.01);

            const balanceIndicator = isBalanced
              ? '<div style="color:var(--green);font-weight:700;font-size:14px;">Seimbang</div>'
              : '<div style="color:var(--err);font-weight:700;font-size:14px;">Tidak Seimbang</div>';

            const rows = FIN_TRIAL_BALANCE.map(row => `
              <tr>
                <td style="padding:10px 14px;color:var(--text3);font-weight:600;">${esc(row.coa_kode || '-')}</td>
                <td style="padding:10px 14px;">${esc(row.coa_nama || '-')}</td>
                <td style="padding:10px 14px;text-align:right;">${(row.debit  || 0) > 0 ? idr(row.debit)  : '-'}</td>
                <td style="padding:10px 14px;text-align:right;">${(row.kredit || 0) > 0 ? idr(row.kredit) : '-'}</td>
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
