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
              await api('POST', '/finance/close-period', { period_end: periodEnd });
              alert('Periode berhasil ditutup');
              loadFinClosedPeriods().then(() => rFinPeriodClosing());
            } catch (e) {
              alert('Error: ' + (e.message || 'Gagal tutup periode'));
            }
          }

          async function reopenPeriod(periodId) {
            if (!confirm('Buka kembali periode? Hanya admin yang dapat melakukan ini.')) return;

            try {
              await api('POST', '/finance/reopen-period', { period_id: periodId });
              alert('Periode berhasil dibuka kembali');
              loadFinClosedPeriods().then(() => rFinPeriodClosing());
            } catch (e) {
              alert('Error: ' + (e.message || 'Gagal buka periode'));
            }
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
                  <div style="display:grid;grid-template-columns:1fr auto;gap:10px;">
                    <input type="date" id="close-period-inp" value="${today}" max="${today}" style="padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
                    <button class="btn btn-blue" onclick="closePeriod(document.getElementById('close-period-inp').value)" style="padding:10px 20px;">Tutup</button>
                  </div>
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
            cont.innerHTML = html;
          }
