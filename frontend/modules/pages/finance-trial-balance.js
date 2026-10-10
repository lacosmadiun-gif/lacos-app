          // ── TRIAL BALANCE (Neraca Saldo) ──
          // Backend returns: { period, rows: [{coa_kode, coa_nama, coa_tipe, normal_balance, saldo_awal, debit,
          //                    kredit, saldo_akhir}], totalDebit, totalKredit, selisih, balanced }
          // debit/kredit = mutasi periode; saldo_awal/saldo_akhir = saldo kumulatif sebelum/sesudah periode,
          // positif = sisi normal (null/absen di Worker lama). Akun bersaldo tanpa mutasi periode ikut tampil.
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

            const TIPE_ORDER  = ['revenue', 'expense', 'asset', 'liability', 'equity'];
            const TIPE_LABELS = { revenue: 'Pendapatan', expense: 'Beban', asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas' };
            const anomalies = [];
            const adaSaldo = FIN_TRIAL_BALANCE.some(r => typeof r.saldo_akhir === 'number');
            const coaDari = r => ({ tipe: r.coa_tipe, normal_balance: r.normal_balance });
            // Saldo bertanda saldo-normal → "Rp X Dr/Kr" (sama dengan Buku Besar); Worker lama → "—"
            const fmtSaldo = (s, coa) => {
              if (typeof s !== 'number') return '—';
              const sisi = glSisiSaldo(s, coa);
              return sisi ? `${idr(Math.abs(s))} <span class="gl-sisi">${sisi}</span>` : idr(0);
            };
            // Saldo satu kelompok dijumlah sebagai debit − kredit: akun kontra (Prive) mengurangi ekuitas.
            const netDebit = r => (typeof r.saldo_akhir === 'number'
              ? (glSisiNormal(coaDari(r)) === 'Dr' ? r.saldo_akhir : -r.saldo_akhir) : 0);

            const grouped = TIPE_ORDER.map(tipe => {
              const items = FIN_TRIAL_BALANCE.filter(r => r.coa_tipe === tipe);
              if (!items.length) return '';
              const net = items.reduce((s, r) => s + netDebit(r), 0);
              const sisiKelompok = Math.abs(net) < 0.005 ? '' : (net > 0 ? 'Dr' : 'Kr');

              const itemRows = items.map(row => {
                const debit  = row.debit  || 0;
                const kredit = row.kredit || 0;
                const coa = coaDari(row);
                const normal = glSisiNormal(coa) === 'Dr' ? 'debit' : 'kredit';
                // "Tidak biasa" = saldo akhir di sisi seberang saldo normalnya. Dulu dinilai dari mutasi
                // bulan itu, sehingga bank yang sebulan lebih banyak keluar ikut ditandai "sisi salah".
                // Worker lama (tanpa saldo_akhir): dari mutasi periode seperti dulu.
                const pakaiSaldo = typeof row.saldo_akhir === 'number';
                const nilai = pakaiSaldo ? row.saldo_akhir : (normal === 'debit' ? debit - kredit : kredit - debit);
                const tidakBiasa = nilai < -0.004;
                if (tidakBiasa) {
                  anomalies.push({ row, desc: `${pakaiSaldo ? 'saldo akhir' : 'mutasi bersih'} di sisi ${normal === 'debit' ? 'kredit' : 'debit'} ${idr(Math.abs(nilai))} (normalnya ${normal})` });
                }
                return `
                  <tr class="tb-baris${tidakBiasa ? ' tb-tidak-biasa' : ''}" onclick="jumpToLedger('${esc(row.coa_id)}')">
                    <td class="tb-kode">${esc(row.coa_kode || '-')}</td>
                    <td>${esc(row.coa_nama || '-')}${tidakBiasa ? '<span class="tb-lencana">Sisi tidak biasa</span>' : ''}</td>
                    <td class="u-tr u-nowrap">${fmtSaldo(row.saldo_awal, coa)}</td>
                    <td class="u-tr u-nowrap">${debit  > 0 ? idr(debit)  : '-'}</td>
                    <td class="u-tr u-nowrap">${kredit > 0 ? idr(kredit) : '-'}</td>
                    <td class="u-tr tb-saldo">${fmtSaldo(row.saldo_akhir, coa)}</td>
                  </tr>`;
              }).join('');

              return `
                <tr class="tb-grup">
                  <td colspan="5"><span class="tb-pil tb-pil--${tipe}">${TIPE_LABELS[tipe] || tipe}</span></td>
                  <td class="u-tr tb-saldo">${adaSaldo ? `${idr(Math.abs(net))}${sisiKelompok ? ` <span class="gl-sisi">${sisiKelompok}</span>` : ''}` : ''}</td>
                </tr>${itemRows}`;
            }).join('');

            const balanceIndicator = isBalanced
              ? '<div class="tb-seimbang">Seimbang</div>'
              : `<div class="tb-timpang">Tidak Seimbang &mdash; selisih ${idr(Math.abs(totalDebit - totalCredit))}</div>`;

            // Saldo Uang Muka = saldo akhir (dulu total kredit periode, yaitu uang masuk bulan itu saja).
            const uangMuka = FIN_TRIAL_BALANCE.find(r => r.coa_kode === '2-1001');
            const umSaldo = uangMuka ? (typeof uangMuka.saldo_akhir === 'number' ? uangMuka.saldo_akhir : (uangMuka.kredit || 0)) : 0;
            const uangMukaNote = (uangMuka && umSaldo > 0.004)
              ? `<div class="tb-catatan tb-catatan--peringatan">
                   <b>Uang Muka Customer (2-1001)</b> masih ada saldo <b>${idr(umSaldo)}</b> &mdash; uang pelanggan untuk order yang belum selesai.
                   <span class="tb-tautan tb-tautan-kecil" onclick="jumpToLedger('${esc(uangMuka.coa_id)}')">lihat buku besar</span>
                 </div>`
              : '';

            const anomalyNote = anomalies.length
              ? `<div class="tb-catatan tb-catatan--bahaya">
                   <b>${anomalies.length} akun bersaldo di sisi yang tidak biasa:</b>
                   <ul>
                     ${anomalies.map(({ row: r, desc }) => `<li>
                         <span class="tb-tautan tb-tautan-akun" onclick="jumpToLedger('${esc(r.coa_id)}')">${esc(r.coa_kode)} ${esc(r.coa_nama)}</span>
                         &mdash; ${desc}
                         &rarr; <span class="tb-tautan tb-tautan-kecil" onclick="jumpToLedger('${esc(r.coa_id)}')">lihat buku besar</span>
                       </li>`).join('')}
                   </ul>
                 </div>`
              : '';

            cont.innerHTML = `
              <div class="tb-wrap">
                <div class="fin-scroll tb-tabel"><table>
                  <thead>
                    <tr>
                      <th>Kode</th>
                      <th>Nama Akun</th>
                      <th class="u-tr">Saldo Awal</th>
                      <th class="u-tr">Debit</th>
                      <th class="u-tr">Kredit</th>
                      <th class="u-tr">Saldo Akhir</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${grouped}
                    <tr class="tb-total">
                      <td colspan="3">Total mutasi</td>
                      <td class="u-tr u-nowrap">${idr(totalDebit)}</td>
                      <td class="u-tr u-nowrap">${idr(totalCredit)}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table></div>
                <div class="tb-status">
                  <span class="u-text2">Status Keseimbangan:</span>
                  ${balanceIndicator}
                </div>
                ${anomalyNote}
                ${uangMukaNote}
              </div>
            `;
          }
