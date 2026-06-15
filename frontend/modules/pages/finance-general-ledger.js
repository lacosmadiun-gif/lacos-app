          // ── GENERAL LEDGER (Buku Besar) ──
          // Backend returns: { coa, period, saldo_awal, transaksi: [{tanggal, nomor_je, debit, kredit,
          //                    keterangan, saldo_running}], saldo_akhir, total_debit, total_kredit }
          let FIN_GENERAL_LEDGER_DATA = null; // full response object
          let FIN_GENERAL_LEDGER = [];        // transaksi array
          let _glSelectedCoa = null;

          async function loadFinGeneralLedger(coaId, from, to) {
            if (!coaId) return;
            try {
              let q = '';
              if (coaId) q += `coa_id=${coaId}`;
              if (from) q += (q ? '&' : '') + `from=${from}`;
              if (to) q += (q ? '&' : '') + `to=${to}`;
              const endpoint = q ? `/finance/general-ledger?${q}` : '/finance/general-ledger';
              const d = await api('GET', endpoint);
              FIN_GENERAL_LEDGER_DATA = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
              FIN_GENERAL_LEDGER = FIN_GENERAL_LEDGER_DATA ? (FIN_GENERAL_LEDGER_DATA.transaksi || []) : [];
            } catch (e) {
              console.error('Error loading general ledger:', e);
              FIN_GENERAL_LEDGER_DATA = null;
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

            // COA dropdown uses FIN_TRIAL_BALANCE rows — field names: coa_kode, coa_nama
            // coa_id is not in trial balance rows; we use coa_kode as the lookup value for display
            // but the GL endpoint needs coa_id (UUID). We store it in the data attribute.
            const coaOptions = FIN_TRIAL_BALANCE.map(coa =>
              `<option value="${esc(coa.coa_id || '')}" ${_glSelectedCoa === (coa.coa_id || '') ? 'selected' : ''}>${esc(coa.coa_kode)} - ${esc(coa.coa_nama)}</option>`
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

            // Backend pre-computes saldo_running per line — use it directly.
            // Saldo awal from response for display.
            const saldoAwal = FIN_GENERAL_LEDGER_DATA?.saldo_awal ?? 0;
            const saldoAkhir = FIN_GENERAL_LEDGER_DATA?.saldo_akhir ?? 0;

            const rows = FIN_GENERAL_LEDGER.map(line => {
              const debit  = line.debit  || 0;
              const kredit = line.kredit || 0;
              const saldo  = line.saldo_running ?? 0;

              return `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:10px 14px;font-size:13px;">${esc(line.tanggal || '-')}</td>
                  <td style="padding:10px 14px;color:var(--text3);font-size:12px;">${esc(line.nomor_je || '-')}</td>
                  <td style="padding:10px 14px;">${esc(line.keterangan || '-')}</td>
                  <td style="padding:10px 14px;text-align:right;">${debit  > 0 ? idr(debit)  : '-'}</td>
                  <td style="padding:10px 14px;text-align:right;">${kredit > 0 ? idr(kredit) : '-'}</td>
                  <td style="padding:10px 14px;text-align:right;font-weight:600;color:${saldo >= 0 ? 'var(--green)' : 'var(--err)'};">${idr(saldo)}</td>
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
                        <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">No. Jurnal</th>
                        <th style="padding:12px 14px;text-align:left;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Keterangan</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Debit</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Kredit</th>
                        <th style="padding:12px 14px;text-align:right;color:var(--text3);font-size:12px;font-weight:700;text-transform:uppercase;">Saldo Berjalan</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style="border-bottom:1px solid var(--border);background:var(--surface);">
                        <td colspan="5" style="padding:10px 14px;font-size:12px;color:var(--text3);">Saldo Awal</td>
                        <td style="padding:10px 14px;text-align:right;font-weight:600;color:${saldoAwal >= 0 ? 'var(--green)' : 'var(--err)'};">${idr(saldoAwal)}</td>
                      </tr>
                      ${rows.join('')}
                      <tr style="border-top:2px solid var(--border2);background:var(--surface2);font-weight:700;">
                        <td colspan="5" style="padding:12px 14px;">Saldo Akhir</td>
                        <td style="padding:12px 14px;text-align:right;color:${saldoAkhir >= 0 ? 'var(--green)' : 'var(--err)'};">${idr(saldoAkhir)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            `;
            cont.innerHTML = html;
          }
