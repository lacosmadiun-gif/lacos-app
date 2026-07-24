          // ── P&L AGGREGATE (Laba-Rugi Bulanan) ──
          let FIN_PL_AGGREGATE = [];

          async function loadFinPLAggregate(from, to) {
            try {
              const q = from && to ? `?from=${from}&to=${to}` : '';
              const d = await api('GET', `/finance/pl-aggregate${q}`);
              FIN_PL_AGGREGATE = Array.isArray(d) ? d : [];
            } catch (e) {
              console.error('Error loading P&L aggregate:', e);
              FIN_PL_AGGREGATE = [];
            }
          }

          function rFinPLAggregate() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            if (!FIN_PL_AGGREGATE.length) {
              cont.innerHTML = '<div class="empty-state"><p>Tidak ada data</p></div>';
              return;
            }

            // Calculate YTD columns
            let cumulativeRevenue = 0;
            let cumulativeCogs = 0;
            let cumulativeOpExp = 0;

            const rows = FIN_PL_AGGREGATE.map(row => {
              cumulativeRevenue += (row.revenue || 0);
              cumulativeCogs += (row.cogs || 0);
              cumulativeOpExp += (row.operating_expense || 0);

              const grossProfit = (row.revenue || 0) - (row.cogs || 0);
              const netIncome = grossProfit - (row.operating_expense || 0);
              const ytdGrossProfit = cumulativeRevenue - cumulativeCogs;
              const ytdNetIncome = ytdGrossProfit - cumulativeOpExp;

              const revenueColor = (row.revenue || 0) > 0 ? 'var(--success-bright)' : 'var(--text2)';
              const cogsColor = (row.cogs || 0) > 0 ? 'var(--danger-soft)' : 'var(--text2)';
              const netColor = netIncome > 0 ? 'var(--success-bright)' : (netIncome < 0 ? 'var(--danger-soft)' : 'var(--text2)');

              return `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:10px 14px;font-weight:600;">${esc(row.period || '-')}</td>
                  <td style="padding:10px 14px;text-align:right;color:${revenueColor};font-weight:600;">${idr(row.revenue || 0)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${cogsColor};font-weight:600;">${idr(row.cogs || 0)}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(grossProfit)}</td>
                  <td style="padding:10px 14px;text-align:right;">${idr(row.operating_expense || 0)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${netColor};font-weight:700;">${idr(netIncome)}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);">${idr(cumulativeRevenue)}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);">${idr(ytdGrossProfit)}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);font-weight:600;">${idr(ytdNetIncome)}</td>
                </tr>
              `;
            });

            const html = `
              <div style="overflow-x:auto;padding:20px;">
                <table style="border-collapse:collapse;width:100%;">
                  <thead>
                    <tr style="background:var(--card2);border-bottom:2px solid var(--border2);">
                      <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Periode</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Pendapatan</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">HPP</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Laba Kotor</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Beban Operasional</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Laba Bersih</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">YTD Pendapatan</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">YTD Laba Kotor</th>
                      <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">YTD Laba Bersih</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rows.join('')}
                  </tbody>
                </table>
              </div>
            `;
            cont.innerHTML = html;
          }
