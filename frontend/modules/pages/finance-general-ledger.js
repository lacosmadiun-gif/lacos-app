          // ── GENERAL LEDGER (Buku Besar) ──
          let FIN_GENERAL_LEDGER = [];
          let _glSelectedCoa = null;

          async function loadFinGeneralLedger(coaId, from, to) {
            try {
              let q = '';
              if (coaId) q += `coa_id=${coaId}`;
              if (from) q += (q ? '&' : '') + `from=${from}`;
              if (to) q += (q ? '&' : '') + `to=${to}`;
              const endpoint = q ? `/finance/general-ledger?${q}` : '/finance/general-ledger';
              const d = await api('GET', endpoint);
              FIN_GENERAL_LEDGER = Array.isArray(d) ? d : [];
            } catch (e) {
              console.error('Error loading general ledger:', e);
              FIN_GENERAL_LEDGER = [];
            }
          }

          function setGlCoa(coaId) {
            _glSelectedCoa = coaId;
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;
            loadFinGeneralLedger(coaId, from, to).then(() => rFinGeneralLedger());
          }

          function rFinGeneralLedger() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            // Render COA picker dropdown
            const coaOptions = FIN_TRIAL_BALANCE.map(coa =>
              `<option value="${esc(coa.coa_id || '')}" ${_glSelectedCoa === coa.coa_id ? 'selected' : ''}>${esc(coa.coa_code)} - ${esc(coa.coa_name)}</option>`
            ).join('');

            if (!FIN_GENERAL_LEDGER.length) {
              cont.innerHTML = `
                <div style="padding:20px;">
                  <div style="margin-bottom:14px;">
                    <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Pilih Akun</label>
                    <select onchange="setGlCoa(this.value)" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
                      <option value="">-- Pilih Akun --</option>
                      ${coaOptions}
                    </select>
                  </div>
                  <div class="empty-state"><p>Tidak ada data atau pilih akun terlebih dahulu</p></div>
                </div>
              `;
              return;
            }

            // Group by COA and calculate running balance
            let runningBalance = 0;
            const rows = FIN_GENERAL_LEDGER.map(line => {
              const debit = line.debit || 0;
              const credit = line.credit || 0;
              runningBalance += (debit - credit);

              return `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:10px 14px;font-size:13px;">${esc(line.tanggal || line.date || '-')}</td>
                  <td style="padding:10px 14px;">${esc(line.keterangan || line.description || '-')}</td>
                  <td style="padding:10px 14px;text-align:right;">${debit > 0 ? idr(debit) : '-'}</td>
                  <td style="padding:10px 14px;text-align:right;">${credit > 0 ? idr(credit) : '-'}</td>
                  <td style="padding:10px 14px;text-align:right;font-weight:600;color:${runningBalance >= 0 ? 'var(--green)' : 'var(--err)'};">${idr(runningBalance)}</td>
                </tr>
              `;
            });

            const html = `
              <div style="padding:20px;">
                <div style="margin-bottom:14px;">
                  <label style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Pilih Akun</label>
                  <select onchange="setGlCoa(this.value)" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);">
                    <option value="">-- Pilih Akun --</option>
                    ${coaOptions}
                  </select>
                </div>
                <div style="overflow-x:auto;">
                  <table style="border-collapse:collapse;width:100%;">
                    <thead>
                      <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                        <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Tanggal</th>
                        <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Keterangan</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Debit</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Kredit</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Saldo Berjalan</th>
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
