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

          function jumpToLedger(coaId) {
            _glSelectedCoa = coaId;
            const btn = document.querySelector('[data-tab="general-ledger"]');
            switchLaporanTab('general-ledger', btn);
          }

          function rFinTrialBalance() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            if (!FIN_TRIAL_BALANCE.length) {
              cont.innerHTML = '<div class="empty-state"><p>Tidak ada data</p></div>';
              return;
            }

            const totalDebit  = FIN_TRIAL_BALANCE_DATA?.totalDebit  ?? FIN_TRIAL_BALANCE.reduce((s, r) => s + (r.debit  || 0), 0);
            const totalCredit = FIN_TRIAL_BALANCE_DATA?.totalKredit ?? FIN_TRIAL_BALANCE.reduce((s, r) => s + (r.kredit || 0), 0);
            const isBalanced  = FIN_TRIAL_BALANCE_DATA?.balanced    ?? (Math.abs(totalDebit - totalCredit) < 0.01);

            const NORMAL_DEBIT = ['asset', 'expense'];
            const TIPE_ORDER  = ['revenue', 'expense', 'asset', 'liability', 'equity'];
            const TIPE_LABELS = { revenue: 'Pendapatan', expense: 'Beban', asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas' };
            const TIPE_COLORS = { revenue: 'var(--success-bright)', expense: 'var(--danger-soft)', asset: 'var(--blue)', liability: 'var(--orange)', equity: 'var(--accent)' };
            const anomalies = [];

            const grouped = TIPE_ORDER.map(tipe => {
              const items = FIN_TRIAL_BALANCE.filter(r => r.coa_tipe === tipe);
              if (!items.length) return '';
              const color = TIPE_COLORS[tipe] || 'var(--text3)';
              const label = TIPE_LABELS[tipe] || tipe;
              const tD = items.reduce((s, r) => s + (r.debit  || 0), 0);
              const tK = items.reduce((s, r) => s + (r.kredit || 0), 0);

              const itemRows = items.map(row => {
                const debit  = row.debit  || 0;
                const kredit = row.kredit || 0;
                const normalIsDebit = NORMAL_DEBIT.includes(row.coa_tipe);
                const saldo = normalIsDebit ? (debit - kredit) : (kredit - debit);
                const isWrongSide = saldo < 0;
                if (isWrongSide && (debit > 0 || kredit > 0)) anomalies.push(row);
                const rowBg = isWrongSide ? 'background:rgba(var(--err-rgb,220,50,50),0.06);' : '';
                const badge = isWrongSide
                  ? `<span style="font-size:10px;font-weight:700;color:var(--danger-soft);background:rgba(var(--err-rgb,220,50,50),0.12);padding:2px 7px;border-radius:10px;margin-left:6px;">Sisi Salah</span>`
                  : '';
                return `<tr style="${rowBg}border-bottom:1px solid var(--border);cursor:pointer;transition:background .12s"
                         onclick="jumpToLedger('${esc(row.coa_id)}')"
                         onmouseenter="this.style.background='var(--card)'" onmouseleave="this.style.background='${isWrongSide?'rgba(var(--err-rgb,220,50,50),0.06)':''}'"
                       >
                  <td style="padding:8px 14px;font-family:monospace;font-size:11px;color:var(--text3);font-weight:600;">${esc(row.coa_kode || '-')}</td>
                  <td style="padding:8px 14px;font-size:13px;">${esc(row.coa_nama || '-')}${badge}</td>
                  <td style="padding:8px 14px;text-align:right;font-size:12px;">${debit  > 0 ? idr(debit)  : '-'}</td>
                  <td style="padding:8px 14px;text-align:right;font-size:12px;">${kredit > 0 ? idr(kredit) : '-'}</td>
                  <td style="padding:8px 14px;text-align:right;font-size:12px;font-weight:700;color:${isWrongSide?'var(--danger-soft)':color};">${idr(Math.abs(saldo))}</td>
                </tr>`;
              }).join('');

              return `<tr style="background:var(--card);border-bottom:1px solid var(--border)">
                <td colspan="5" style="padding:8px 14px;">
                  <span style="font-size:11px;font-weight:700;text-transform:uppercase;background:${color}22;color:${color};padding:3px 10px;border-radius:10px;">${label}</span>
                  <span style="font-size:12px;font-weight:700;float:right;color:var(--text2);">${idr(tD > tK ? tD - tK : tK - tD)}</span>
                </td>
              </tr>${itemRows}`;
            }).join('');

            const linkStyle = 'cursor:pointer;text-decoration:underline;text-underline-offset:2px;';
            const balanceIndicator = isBalanced
              ? '<div style="color:var(--success-bright);font-weight:700;font-size:14px;">Seimbang</div>'
              : `<div style="color:var(--danger-soft);font-weight:700;font-size:14px;">Tidak Seimbang &mdash; selisih ${idr(Math.abs(totalDebit - totalCredit))}</div>`;

            const uangMuka = FIN_TRIAL_BALANCE.find(r => r.coa_kode === '2-1001');
            const uangMukaNote = (uangMuka && (uangMuka.kredit || 0) > 0)
              ? `<div style="margin-top:10px;padding:10px 14px;background:rgba(var(--orange-rgb,230,140,0),0.08);border-left:3px solid var(--orange);border-radius:4px;font-size:13px;color:var(--text2);">
                   <b style="color:var(--orange);">Uang Muka Customer (2-1001)</b> masih ada saldo <b>${idr(uangMuka.kredit)}</b> &mdash; ada DP yang belum ada pelunasannya.
                   <span onclick="jumpToLedger('${esc(uangMuka.coa_id)}')" style="margin-left:8px;font-size:11px;color:var(--orange);cursor:pointer;text-decoration:underline;text-underline-offset:2px;">lihat buku besar</span>
                 </div>`
              : '';

            const anomalyNote = anomalies.length
              ? `<div style="margin-top:10px;padding:10px 14px;background:rgba(var(--err-rgb,220,50,50),0.06);border-left:3px solid var(--danger-soft);border-radius:4px;font-size:13px;">
                   <b style="color:var(--danger-soft);">${anomalies.length} akun dengan saldo di sisi yang salah:</b>
                   <ul style="margin:6px 0 0 0;padding-left:18px;color:var(--text2);">
                     ${anomalies.map(r => {
                       const desc = NORMAL_DEBIT.includes(r.coa_tipe)
                         ? `seharusnya debit, ada kredit ${idr(r.kredit)}`
                         : `seharusnya kredit, ada debit ${idr(r.debit)}`;
                       return `<li style="margin:4px 0;">
                         <span onclick="jumpToLedger('${esc(r.coa_id)}')" style="color:var(--danger-soft);font-weight:600;${linkStyle}">${esc(r.coa_kode)} ${esc(r.coa_nama)}</span>
                         &mdash; ${desc}
                         &rarr; <span onclick="jumpToLedger('${esc(r.coa_id)}')" style="font-size:11px;color:var(--danger-soft);${linkStyle}">lihat buku besar</span>
                       </li>`;
                     }).join('')}
                   </ul>
                 </div>`
              : '';

            cont.innerHTML = `
              <div style="padding:20px;">
                <table style="width:100%;border-collapse:collapse;">
                  <thead>
                    <tr style="background:var(--card2);border-bottom:2px solid var(--border2);">
                      <th style="padding:10px 14px;text-align:left;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;width:10%">Kode</th>
                      <th style="padding:10px 14px;text-align:left;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Nama Akun</th>
                      <th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Debit</th>
                      <th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Kredit</th>
                      <th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${grouped}
                    <tr style="border-top:2px solid var(--border2);background:var(--card2);font-weight:700;">
                      <td colspan="2" style="padding:12px 14px;">Total</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalDebit)}</td>
                      <td style="padding:12px 14px;text-align:right;">${idr(totalCredit)}</td>
                      <td style="padding:12px 14px;"></td>
                    </tr>
                  </tbody>
                </table>
                <div style="margin-top:16px;padding:12px 14px;background:var(--card);border-radius:6px;display:flex;justify-content:space-between;align-items:center;">
                  <span style="color:var(--text2);">Status Keseimbangan:</span>
                  ${balanceIndicator}
                </div>
                ${anomalyNote}
                ${uangMukaNote}
              </div>
            `;
          }
