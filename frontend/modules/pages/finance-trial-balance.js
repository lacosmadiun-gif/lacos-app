          // ── TRIAL BALANCE (Neraca Saldo) ──
          // Backend returns: { period, rows: [{coa_kode, coa_nama, coa_tipe, normal_balance, debit, kredit,
          //                    saldo_akhir}], totalDebit, totalKredit, selisih, balanced }
          // debit/kredit = mutasi periode; saldo_akhir = saldo kumulatif s/d akhir periode, positif = sisi
          // normal (null/absen di Worker lama).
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
            const TIPE_COLORS = { revenue: 'var(--success-bright)', expense: 'var(--danger-soft)', asset: 'var(--info)', liability: 'var(--warning)', equity: 'var(--accent)' };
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
                // Sisi normal dari normal_balance COA (Prive = debit walau ekuitas).
                const normalIsDebit = row.normal_balance ? row.normal_balance === 'debit' : NORMAL_DEBIT.includes(row.coa_tipe);
                const saldo = normalIsDebit ? (debit - kredit) : (kredit - debit);
                // Akun neraca dinilai dari SALDO AKHIR: mutasi sebulan tidak menentukan sisi saldo (bank
                // yang bulan ini lebih banyak keluar tetap bersaldo debit) — dulu jadi peringatan palsu.
                // Akun laba rugi tetap dari mutasi periode; tanpa saldo_akhir (Worker lama) seperti dulu.
                const pakaiSaldoAkhir = ['asset', 'liability', 'equity'].includes(row.coa_tipe) && typeof row.saldo_akhir === 'number';
                const isWrongSide = pakaiSaldoAkhir ? row.saldo_akhir < -0.004 : saldo < -0.004;
                if (isWrongSide) {
                  const normal = normalIsDebit ? 'debit' : 'kredit';
                  const seberang = normalIsDebit ? 'kredit' : 'debit';
                  anomalies.push({ row, desc: pakaiSaldoAkhir
                    ? `saldo akhir di sisi ${seberang} ${idr(Math.abs(row.saldo_akhir))} (normalnya ${normal})`
                    : `mutasi bersih periode ini di sisi ${seberang} ${idr(Math.abs(saldo))} (normalnya ${normal})` });
                }
                const rowBg = isWrongSide ? 'background:color-mix(in srgb, var(--danger) 6%, transparent);' : '';
                const badge = isWrongSide
                  ? `<span style="font-size:10px;font-weight:700;color:var(--danger-soft);background:color-mix(in srgb, var(--danger) 12%, transparent);padding:2px 7px;border-radius:10px;margin-left:6px;">Sisi Salah</span>`
                  : '';
                return `<tr style="${rowBg}border-bottom:1px solid var(--border);cursor:pointer;transition:background .12s"
                         onclick="jumpToLedger('${esc(row.coa_id)}')"
                         onmouseenter="this.style.background='var(--card)'" onmouseleave="this.style.background='${isWrongSide?'color-mix(in srgb, var(--danger) 6%, transparent)':''}'"
                       >
                  <td style="padding:8px 14px;font-family:monospace;font-size:11px;color:var(--text3);font-weight:600;">${esc(row.coa_kode || '-')}</td>
                  <td style="padding:8px 14px;font-size:13px;">${esc(row.coa_nama || '-')}${badge}</td>
                  <td style="padding:8px 14px;text-align:right">${debit  > 0 ? idr(debit)  : '-'}</td>
                  <td style="padding:8px 14px;text-align:right">${kredit > 0 ? idr(kredit) : '-'}</td>
                  <td style="padding:8px 14px;text-align:right;font-size:12px;font-weight:700;color:${isWrongSide?'var(--danger-soft)':color};">${idr(Math.abs(saldo))}</td>
                </tr>`;
              }).join('');

              return `<tr style="background:var(--card);border-bottom:1px solid var(--border)">
                <td colspan="5" style="padding:8px 14px;">
                  <span style="font-size:11px;font-weight:700;text-transform:uppercase;background:color-mix(in srgb, ${color} 13%, transparent);color:${color};padding:3px 10px;border-radius:10px;">${label}</span>
                  <span style="font-size:12px;font-weight:700;float:right;color:var(--text2);">${idr(tD > tK ? tD - tK : tK - tD)}</span>
                </td>
              </tr>${itemRows}`;
            }).join('');

            const linkStyle = 'cursor:pointer;text-decoration:underline;text-underline-offset:2px;';
            const balanceIndicator = isBalanced
              ? '<div style="color:var(--success-bright);font-weight:700;font-size:14px;">Seimbang</div>'
              : `<div style="color:var(--danger-soft);font-weight:700;font-size:14px;">Tidak Seimbang &mdash; selisih ${idr(Math.abs(totalDebit - totalCredit))}</div>`;

            // Saldo Uang Muka = saldo akhir (dulu total kredit periode, yaitu uang masuk bulan itu saja).
            const uangMuka = FIN_TRIAL_BALANCE.find(r => r.coa_kode === '2-1001');
            const umSaldo = uangMuka ? (typeof uangMuka.saldo_akhir === 'number' ? uangMuka.saldo_akhir : (uangMuka.kredit || 0)) : 0;
            const uangMukaNote = (uangMuka && umSaldo > 0.004)
              ? `<div style="margin-top:10px;padding:10px 14px;background:color-mix(in srgb, var(--warning) 8%, transparent);border-left:3px solid var(--warning);border-radius:4px;font-size:13px;color:var(--text2);">
                   <b style="color:var(--warning);">Uang Muka Customer (2-1001)</b> masih ada saldo <b>${idr(umSaldo)}</b> &mdash; uang pelanggan untuk order yang belum selesai.
                   <span onclick="jumpToLedger('${esc(uangMuka.coa_id)}')" style="margin-left:8px;font-size:11px;color:var(--warning);cursor:pointer;text-decoration:underline;text-underline-offset:2px;">lihat buku besar</span>
                 </div>`
              : '';

            const anomalyNote = anomalies.length
              ? `<div style="margin-top:10px;padding:10px 14px;background:color-mix(in srgb, var(--danger) 6%, transparent);border-left:3px solid var(--danger-soft);border-radius:4px;font-size:13px;">
                   <b style="color:var(--danger-soft);">${anomalies.length} akun dengan saldo di sisi yang salah:</b>
                   <ul style="margin:6px 0 0 0;padding-left:18px;color:var(--text2);">
                     ${anomalies.map(({ row: r, desc }) => {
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
                <div class="fin-scroll"><table>
                  <thead>
                    <tr style="background:var(--card2);border-bottom:2px solid var(--border2);">
                      <th style="padding:10px 14px;font-size:11px;width:10%">Kode</th>
                      <th style="padding:10px 14px;font-size:11px">Nama Akun</th>
                      <th style="padding:10px 14px;text-align:right;font-size:11px">Debit</th>
                      <th style="padding:10px 14px;text-align:right;font-size:11px">Kredit</th>
                      <th style="padding:10px 14px;text-align:right;font-size:11px">Saldo</th>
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
                </table></div>
                <div style="margin-top:16px;padding:12px 14px;background:var(--card);border-radius:6px;display:flex;justify-content:space-between;align-items:center;">
                  <span class="u-text2">Status Keseimbangan:</span>
                  ${balanceIndicator}
                </div>
                ${anomalyNote}
                ${uangMukaNote}
              </div>
            `;
          }
