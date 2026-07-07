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

          function _glCoaPickerHtml() {
            const selected = FIN_TRIAL_BALANCE.find(c => c.coa_id === _glSelectedCoa);
            const label = selected ? `${esc(selected.coa_kode)} - ${esc(selected.coa_nama)}` : 'Pilih akun...';
            const items = FIN_TRIAL_BALANCE.filter(c => !c.is_header).map(c =>
              `<div onclick="pickGlCoa('${esc(c.coa_id)}','${esc(c.coa_kode)} - ${esc(c.coa_nama)}')"
                    style="padding:9px 12px;cursor:pointer;font-size:13px;border-radius:4px;"
                    onmouseenter="this.style.background='var(--surface2)'" onmouseleave="this.style.background=''"
                    data-gl-opt="${esc((c.coa_kode + ' ' + c.coa_nama).toLowerCase())}">
                 <span style="color:var(--text3);font-size:11px;font-weight:700;margin-right:8px;">${esc(c.coa_kode)}</span>${esc(c.coa_nama)}
               </div>`
            ).join('');
            return `
              <div style="position:relative;" id="gl-picker-wrap">
                <label style="display:block;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px;">Pilih Akun</label>
                <div onclick="toggleGlPicker()" id="gl-picker-trigger"
                     style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:6px;background:var(--card);color:var(--text);cursor:pointer;font-size:13px;user-select:none;">
                  <span id="gl-picker-label">${label}</span>
                  <span style="color:var(--text3);font-size:11px;">▾</span>
                </div>
                <div id="gl-picker-drop"
                     style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:200;background:var(--card);border:1px solid var(--border2);border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.15);overflow:hidden;">
                  <div style="padding:8px;">
                    <input id="gl-picker-search" type="text" placeholder="Cari kode atau nama akun..."
                           oninput="filterGlCoa(this.value)"
                           style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:13px;outline:none;">
                  </div>
                  <div id="gl-picker-list" style="max-height:240px;overflow-y:auto;padding:0 4px 6px;">
                    ${items}
                  </div>
                </div>
              </div>`;
          }

          function toggleGlPicker() {
            const drop = document.getElementById('gl-picker-drop');
            if (!drop) return;
            const open = drop.style.display !== 'none';
            drop.style.display = open ? 'none' : 'block';
            if (!open) {
              const s = document.getElementById('gl-picker-search');
              if (s) { s.value = ''; filterGlCoa(''); setTimeout(() => s.focus(), 50); }
            }
          }

          function filterGlCoa(q) {
            const term = (q || '').toLowerCase();
            document.querySelectorAll('#gl-picker-list [data-gl-opt]').forEach(el => {
              el.style.display = el.dataset.glOpt.includes(term) ? '' : 'none';
            });
          }

          function pickGlCoa(coaId, label) {
            document.getElementById('gl-picker-drop').style.display = 'none';
            document.getElementById('gl-picker-label').textContent = label;
            setGlCoa(coaId);
          }

          function rFinGeneralLedger() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            const pickerHtml = _glCoaPickerHtml();

            if (!FIN_GENERAL_LEDGER.length) {
              cont.innerHTML = `<div style="padding:20px;">${pickerHtml}<div class="empty-state" style="margin-top:20px;"><p>Pilih akun untuk melihat buku besar</p></div></div>`;
              _glBindOutsideClick();
              return;
            }

            const saldoAwal   = FIN_GENERAL_LEDGER_DATA?.saldo_awal   ?? 0;
            const saldoAkhir  = FIN_GENERAL_LEDGER_DATA?.saldo_akhir  ?? 0;
            const totalDebit  = FIN_GENERAL_LEDGER_DATA?.total_debit  ?? 0;
            const totalKredit = FIN_GENERAL_LEDGER_DATA?.total_kredit ?? 0;
            const coaObj      = FIN_GENERAL_LEDGER_DATA?.coa ?? {};
            const coaTipe     = coaObj.tipe || coaObj.coa_tipe || '';
            const coaNama     = coaObj.nama || coaObj.coa_nama || '';
            const coaKode     = coaObj.kode || coaObj.coa_kode || '';

            // saldo merah/hijau sesuai normal balance akun
            const DEBIT_NORMAL = ['asset', 'expense'];
            const isDebitNormal = DEBIT_NORMAL.includes(coaTipe);
            const saldoColor = saldo => {
              if (saldo === 0) return 'var(--text2)';
              return isDebitNormal
                ? (saldo > 0 ? 'var(--green)' : 'var(--err)')
                : (saldo < 0 ? 'var(--green)' : 'var(--err)');
            };
            // saldo_running di-sign sebagai (debit - kredit) kumulatif:
            //   > 0 = saldo Debit, < 0 = saldo Kredit. Tampilkan sisi-nya agar
            //   user tahu akun ini sedang bersaldo di sisi mana (bukan cuma angka abs).
            const saldoSide = s => (s > 0 ? 'Dr' : s < 0 ? 'Kr' : '');
            const fmtSaldo = s => {
              const side = saldoSide(s);
              if (!side) return idr(0);
              return `${idr(Math.abs(s))} <span style="font-size:10px;font-weight:700;color:var(--text3);">${side}</span>`;
            };
            const normalSide = isDebitNormal ? 'Dr' : 'Kr';

            const rows = FIN_GENERAL_LEDGER.map((line, i) => {
              const debit  = line.debit  || 0;
              const kredit = line.kredit || 0;
              const saldo  = line.saldo_running ?? 0;
              const bg     = i % 2 === 1 ? 'background:var(--surface);' : '';
              const canNav = line.source_type && line.source_id && !['opening_balance','closing'].includes(line.source_type);
              const jeCell = canNav
                ? `<span onclick="glJeNavigate('${esc(line.source_type)}','${esc(line.source_id)}')"
                          style="color:var(--acc);cursor:pointer;text-decoration:underline;text-underline-offset:2px;"
                          title="Buka sumber">${esc(line.nomor_je || '-')}</span>`
                : `<span>${esc(line.nomor_je || '-')}</span>`;
              return `
                <tr style="${bg}border-bottom:1px solid var(--border);">
                  <td style="padding:9px 14px;font-size:12px;white-space:nowrap;">${esc(line.tanggal || '-')}</td>
                  <td style="padding:9px 14px;color:var(--text3);font-size:11px;font-family:monospace;">${jeCell}</td>
                  <td style="padding:9px 14px;font-size:13px;">${esc(line.keterangan || '-')}</td>
                  <td style="padding:9px 14px;text-align:right;font-size:12px;">${debit  > 0 ? idr(debit)  : '-'}</td>
                  <td style="padding:9px 14px;text-align:right;font-size:12px;">${kredit > 0 ? idr(kredit) : '-'}</td>
                  <td style="padding:9px 14px;text-align:right;font-size:12px;font-weight:600;color:${saldoColor(saldo)};">${fmtSaldo(saldo)}</td>
                </tr>`;
            });

            // info bar: nama + kode akun yang sedang dilihat
            const infoBar = coaNama ? `
              <div style="margin-top:16px;padding:10px 14px;background:var(--surface);border-radius:6px;border-left:3px solid var(--acc);display:flex;align-items:center;gap:10px;">
                <span style="font-family:monospace;font-size:11px;font-weight:700;color:var(--acc);">${esc(coaKode)}</span>
                <span style="font-size:13px;font-weight:600;">${esc(coaNama)}</span>
                ${coaTipe ? `<span style="font-size:11px;color:var(--text3);margin-left:auto;">${coaTipe}</span>` : ''}
              </div>` : '';

            // Peringatan saldo abnormal: akun bersaldo di sisi yang berlawanan dengan
            // normal balance-nya (mis. Persediaan/aset bersaldo Kredit). Bukan bug jurnal,
            // tapi sinyal: ada transaksi yang belum dicatat (mis. pembelian) atau koreksi perlu.
            const actualSide = saldoSide(saldoAkhir);
            const isAbnormal = saldoAkhir !== 0 && actualSide && actualSide !== normalSide;
            const abnormalNote = isAbnormal ? `
              <div style="margin-top:10px;padding:10px 14px;background:rgba(var(--err-rgb,220,50,50),0.06);border-left:3px solid var(--err);border-radius:4px;font-size:13px;color:var(--text2);">
                <b style="color:var(--err);">Saldo di sisi yang salah.</b>
                Akun ini normalnya bersaldo <b>${normalSide === 'Dr' ? 'Debit' : 'Kredit'}</b>,
                tetapi saldo akhir berada di <b>${actualSide === 'Dr' ? 'Debit' : 'Kredit'} ${idr(Math.abs(saldoAkhir))}</b>.
                ${normalSide === 'Dr'
                  ? 'Untuk akun aset, ini biasanya berarti ada pembelian/penerimaan yang belum dicatat sehingga nilai jadi minus.'
                  : 'Periksa apakah ada transaksi yang salah arah atau perlu koreksi.'}
              </div>` : '';

            cont.innerHTML = `
              <div style="padding:20px;">
                ${pickerHtml}
                ${infoBar}
                ${abnormalNote}
                <div style="overflow-x:auto;margin-top:12px;">
                  <table style="border-collapse:collapse;width:100%;min-width:580px;">
                    <thead>
                      <tr style="background:var(--surface2);border-bottom:2px solid var(--border2);">
                        <th style="padding:10px 14px;text-align:left;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Tanggal</th>
                        <th style="padding:10px 14px;text-align:left;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">No. Jurnal</th>
                        <th style="padding:10px 14px;text-align:left;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Keterangan</th>
                        <th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Debit</th>
                        <th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Kredit</th>
                        <th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase;">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style="border-bottom:1px solid var(--border);background:var(--surface);">
                        <td colspan="5" style="padding:10px 14px;font-size:12px;color:var(--text3);">Saldo Awal</td>
                        <td style="padding:10px 14px;text-align:right;font-weight:600;color:${saldoColor(saldoAwal)};">${fmtSaldo(saldoAwal)}</td>
                      </tr>
                      ${rows.join('')}
                      <tr style="border-top:1px solid var(--border2);background:var(--surface);">
                        <td colspan="2" style="padding:9px 14px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;">Total Mutasi</td>
                        <td style="padding:9px 14px;"></td>
                        <td style="padding:9px 14px;text-align:right;font-size:12px;font-weight:700;color:var(--green);">${idr(totalDebit)}</td>
                        <td style="padding:9px 14px;text-align:right;font-size:12px;font-weight:700;color:var(--err);">${idr(totalKredit)}</td>
                        <td style="padding:9px 14px;"></td>
                      </tr>
                      <tr style="border-top:2px solid var(--border2);background:var(--surface2);font-weight:700;">
                        <td colspan="5" style="padding:12px 14px;">Saldo Akhir</td>
                        <td style="padding:12px 14px;text-align:right;color:${saldoColor(saldoAkhir)};">${fmtSaldo(saldoAkhir)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>`;

            _glBindOutsideClick();
          }

          async function glJeNavigate(sourceType, sourceId) {
            if (!sourceType || !sourceId) return;
            const ORDER_TYPES = ['order_done', 'order_ppn', 'order_pph', 'order_material_audit'];
            if (ORDER_TYPES.includes(sourceType)) {
              // source_id is the order_id
              await openOrd(sourceId);
              return;
            }
            if (sourceType === 'order_payment') {
              // source_id is payment_id — look up the order
              try {
                const pay = await api('GET', `/order_payments?id=eq.${sourceId}&select=order_id&limit=1`);
                const orderId = Array.isArray(pay) ? pay[0]?.order_id : pay?.order_id;
                if (orderId) { await openOrd(orderId); return; }
              } catch { /* fall through */ }
              toast('Tidak bisa menemukan order untuk pembayaran ini', 'warn');
              return;
            }
            if (sourceType === 'purchase') {
              nav('pengadaan');
              toast('Cari nomor PO di halaman Pengadaan');
              return;
            }
            if (sourceType === 'hutang_payment' || sourceType === 'transfer') {
              nav('keuangan');
              return;
            }
            if (sourceType === 'manual') {
              nav('keuangan');
              toast('Jurnal manual — buka tab Jurnal di Keuangan');
              return;
            }
          }

          function _glBindOutsideClick() {
            setTimeout(() => {
              document.addEventListener('click', function _closePicker(e) {
                if (!document.getElementById('gl-picker-wrap')?.contains(e.target)) {
                  const d = document.getElementById('gl-picker-drop');
                  if (d) d.style.display = 'none';
                  document.removeEventListener('click', _closePicker);
                }
              });
            }, 0);
          }
