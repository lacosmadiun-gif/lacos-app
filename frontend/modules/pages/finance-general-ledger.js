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
              `<div onclick="pickGlCoa('${esc(c.coa_id)}')"
                    style="padding:9px 12px;cursor:pointer;font-size:13px;border-radius:4px;"
                    onmouseenter="this.style.background='var(--card2)'" onmouseleave="this.style.background=''"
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
                  <span class="u-text3 u-t11">▾</span>
                </div>
                <div id="gl-picker-drop"
                     style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:var(--z-dropdown);background:var(--card);border:1px solid var(--border2);border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.15);overflow:hidden;">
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

          // Hanya id yang dioper lewat onclick; labelnya dicari dari data. esc() mengubah
          // kutip jadi &#39;, yang dikembalikan jadi ' oleh parser HTML SEBELUM JS membaca
          // onclick — nama akun berisi kutip dulu memutus string-nya.
          function pickGlCoa(coaId) {
            const c = FIN_TRIAL_BALANCE.find(x => x.coa_id === coaId);
            document.getElementById('gl-picker-drop').style.display = 'none';
            document.getElementById('gl-picker-label').textContent = c ? `${c.coa_kode} - ${c.coa_nama}` : '';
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
                ? (saldo > 0 ? 'var(--success-bright)' : 'var(--danger-soft)')
                : (saldo < 0 ? 'var(--success-bright)' : 'var(--danger-soft)');
            };
            // saldo_running di-sign sebagai (debit - kredit) kumulatif:
            //   > 0 = saldo Debit, < 0 = saldo Kredit. Tampilkan sisi-nya agar
            //   user tahu akun ini sedang bersaldo di sisi mana (bukan cuma angka abs).
            const saldoSide = s => (s > 0 ? 'Dr' : s < 0 ? 'Kr' : '');
            const fmtSaldo = s => {
              const side = saldoSide(s);
              if (!side) return idr(0);
              return `${idr(Math.abs(s))} <span class="u-t10 u-fw700 u-text3">${side}</span>`;
            };
            const normalSide = isDebitNormal ? 'Dr' : 'Kr';

            const rows = FIN_GENERAL_LEDGER.map((line, i) => {
              const debit  = line.debit  || 0;
              const kredit = line.kredit || 0;
              const saldo  = line.saldo_running ?? 0;
              const bg     = i % 2 === 1 ? 'background:var(--card);' : '';
              const canNav = !!line.je_id;
              const jeCell = canNav
                ? `<span onclick="glJeNavigate('${esc(line.je_id)}')"
                          style="color:var(--accent);cursor:pointer;text-decoration:underline;text-underline-offset:2px;"
                          title="Lihat detail jurnal">${esc(line.nomor_je || '-')}</span>`
                : `<span>${esc(line.nomor_je || '-')}</span>`;
              return `
                <tr style="${bg}border-bottom:1px solid var(--border);">
                  <td style="padding:9px 14px;white-space:nowrap">${esc(line.tanggal || '-')}</td>
                  <td style="padding:9px 14px;color:var(--text3);font-size:11px;font-family:monospace;">${jeCell}</td>
                  <td style="padding:9px 14px;font-size:13px;">${esc(line.keterangan || '-')}</td>
                  <td style="padding:9px 14px;text-align:right">${debit  > 0 ? idr(debit)  : '-'}</td>
                  <td style="padding:9px 14px;text-align:right">${kredit > 0 ? idr(kredit) : '-'}</td>
                  <td style="padding:9px 14px;text-align:right;font-size:12px;font-weight:600;color:${saldoColor(saldo)};">${fmtSaldo(saldo)}</td>
                </tr>`;
            });

            // info bar: nama + kode akun yang sedang dilihat
            const infoBar = coaNama ? `
              <div style="margin-top:16px;padding:10px 14px;background:var(--card);border-radius:6px;border-left:3px solid var(--accent);display:flex;align-items:center;gap:10px;">
                <span style="font-family:monospace;font-size:11px;font-weight:700;color:var(--accent);">${esc(coaKode)}</span>
                <span class="u-t13 u-fw600">${esc(coaNama)}</span>
                ${coaTipe ? `<span style="font-size:11px;color:var(--text3);margin-left:auto;">${coaTipe}</span>` : ''}
              </div>` : '';

            // Peringatan saldo abnormal: akun bersaldo di sisi yang berlawanan dengan
            // normal balance-nya (mis. Persediaan/aset bersaldo Kredit). Bukan bug jurnal,
            // tapi sinyal: ada transaksi yang belum dicatat (mis. pembelian) atau koreksi perlu.
            const actualSide = saldoSide(saldoAkhir);
            const isAbnormal = saldoAkhir !== 0 && actualSide && actualSide !== normalSide;
            const abnormalNote = isAbnormal ? `
              <div style="margin-top:10px;padding:10px 14px;background:color-mix(in srgb, var(--danger) 6%, transparent);border-left:3px solid var(--danger-soft);border-radius:4px;font-size:13px;color:var(--text2);">
                <b style="color:var(--danger-soft);">Saldo di sisi yang salah.</b>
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
                  <table style="min-width:580px">
                    <thead>
                      <tr style="background:var(--card2);border-bottom:2px solid var(--border2);">
                        <th style="padding:10px 14px;font-size:11px">Tanggal</th>
                        <th style="padding:10px 14px;font-size:11px">No. Jurnal</th>
                        <th style="padding:10px 14px;font-size:11px">Keterangan</th>
                        <th style="padding:10px 14px;text-align:right;font-size:11px">Debit</th>
                        <th style="padding:10px 14px;text-align:right;font-size:11px">Kredit</th>
                        <th style="padding:10px 14px;text-align:right;font-size:11px">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style="border-bottom:1px solid var(--border);background:var(--card);">
                        <td colspan="5" style="padding:10px 14px;color:var(--text3)">Saldo Awal</td>
                        <td style="padding:10px 14px;text-align:right;font-weight:600;color:${saldoColor(saldoAwal)};">${fmtSaldo(saldoAwal)}</td>
                      </tr>
                      ${rows.join('')}
                      <tr style="border-top:1px solid var(--border2);background:var(--card);">
                        <td colspan="2" style="padding:9px 14px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;">Total Mutasi</td>
                        <td style="padding:9px 14px;"></td>
                        <td style="padding:9px 14px;text-align:right;font-weight:700;color:var(--success-bright)">${idr(totalDebit)}</td>
                        <td style="padding:9px 14px;text-align:right;font-weight:700;color:var(--danger-soft)">${idr(totalKredit)}</td>
                        <td style="padding:9px 14px;"></td>
                      </tr>
                      <tr style="border-top:2px solid var(--border2);background:var(--card2);font-weight:700;">
                        <td colspan="5" style="padding:12px 14px;">Saldo Akhir</td>
                        <td style="padding:12px 14px;text-align:right;color:${saldoColor(saldoAkhir)};">${fmtSaldo(saldoAkhir)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>`;

            _glBindOutsideClick();
          }

          const _GL_SOURCE_LABELS = {
            order_done:           { label: 'Selesai Order',      cta: 'Buka Order' },
            order_ppn:            { label: 'PPN Order',          cta: 'Buka Order' },
            order_pph:            { label: 'PPh Order',          cta: 'Buka Order' },
            order_material_audit: { label: 'Audit Material',     cta: 'Buka Order' },
            order_payment:        { label: 'Pembayaran Order',   cta: 'Buka Order' },
            purchase:             { label: 'Pembelian',          cta: 'Buka Pengadaan' },
            hutang_payment:       { label: 'Bayar Hutang',       cta: 'Buka Keuangan' },
            subscription:         { label: 'Langganan',          cta: 'Buka Keuangan' },
            transfer:             { label: 'Transfer Kas/Bank',  cta: 'Buka Keuangan' },
            manual:               { label: 'Jurnal Manual',      cta: 'Buka Jurnal' },
            opening_balance:      { label: 'Saldo Awal',         cta: null },
            closing:              { label: 'Penutup Periode',    cta: null },
          };

          function _ensureGlJeModal() {
            if (document.getElementById('mo-gl-je')) return;
            const el = document.createElement('div');
            el.className = 'overlay';
            el.id = 'mo-gl-je';
            el.onclick = ev => { if (ev.target === el) cModal('mo-gl-je'); };
            el.innerHTML = `
              <div class="modal" style="width:min(600px,96vw);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;">
                <div class="mhd" style="gap:10px;">
                  <div class="u-min0 u-f1">
                    <div class="mtitle" id="gl-je-nomor" style="font-family:monospace;"></div>
                    <div id="gl-je-meta" style="font-size:11px;color:var(--text3);margin-top:2px;"></div>
                  </div>
                  <button class="btn-icon" onclick="cModal('mo-gl-je')" style="width:30px;height:30px;">×</button>
                </div>
                <div id="gl-je-body" style="padding:14px 16px;overflow-y:auto;flex:1;"></div>
                <div id="gl-je-footer" style="padding:10px 16px;border-top:1px solid var(--border);display:flex;align-items:center;gap:8px;justify-content:flex-end;"></div>
              </div>`;
            document.body.appendChild(el);
          }

          function _renderGlJeModal(je) {
            _ensureGlJeModal();
            const meta = _GL_SOURCE_LABELS[je.source_type] || { label: je.source_type || '-', cta: null };
            document.getElementById('gl-je-nomor').textContent = je.nomor || '-';
            document.getElementById('gl-je-meta').textContent =
              `${je.tanggal || ''} · ${meta.label}${je.memo ? ' · ' + je.memo : ''}`;

            const lines = je.lines || [];
            const totalD = lines.reduce((s, l) => s + (Number(l.debit)  || 0), 0);
            const totalK = lines.reduce((s, l) => s + (Number(l.kredit) || 0), 0);

            const bodyRows = lines.map(l => {
              const coa = l.chart_of_accounts || {};
              return `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:8px 10px;font-family:monospace;font-size:11px;font-weight:700;color:var(--accent);white-space:nowrap;">${esc(coa.kode || l.coa_id || '-')}</td>
                  <td style="padding:8px 10px">${esc(coa.nama || '-')}</td>
                  <td style="padding:8px 10px;color:var(--text3)">${esc(l.keterangan || '')}</td>
                  <td style="padding:8px 10px;text-align:right">${Number(l.debit)  > 0 ? idr(l.debit)  : ''}</td>
                  <td style="padding:8px 10px;text-align:right">${Number(l.kredit) > 0 ? idr(l.kredit) : ''}</td>
                </tr>`;
            }).join('');

            document.getElementById('gl-je-body').innerHTML = `
              <div style="overflow-x:auto;">
                <table style="min-width:440px">
                  <thead>
                    <tr style="background:var(--card2);border-bottom:2px solid var(--border2);">
                      <th style="padding:7px 10px">Kode</th>
                      <th style="padding:7px 10px">Akun</th>
                      <th style="padding:7px 10px">Keterangan</th>
                      <th style="padding:7px 10px;text-align:right">Debit</th>
                      <th style="padding:7px 10px;text-align:right">Kredit</th>
                    </tr>
                  </thead>
                  <tbody>${bodyRows}</tbody>
                  <tfoot>
                    <tr style="border-top:2px solid var(--border2);background:var(--card);">
                      <td colspan="3" style="padding:8px 10px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;">Total</td>
                      <td style="padding:8px 10px;text-align:right;font-size:12px;font-weight:700;color:var(--success-bright);">${idr(totalD)}</td>
                      <td style="padding:8px 10px;text-align:right;font-size:12px;font-weight:700;color:var(--danger-soft);">${idr(totalK)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>`;

            const footerEl = document.getElementById('gl-je-footer');
            const ctaAttr = meta.cta
              ? `data-je-src-type="${esc(je.source_type)}" data-je-src-id="${esc(je.source_id || '')}" data-je-memo="${esc(je.memo || '')}"`
              : '';
            footerEl.innerHTML = `
              <button class="btn btn-sm" onclick="cModal('mo-gl-je')"
                      style="background:var(--card);border:1px solid var(--border2);color:var(--text2);padding:8px 16px;border-radius:6px;cursor:pointer;font-size:13px;">
                Tutup
              </button>
              ${meta.cta ? `
              <button class="btn btn-sm btn-acc" ${ctaAttr}
                      onclick="glJeOpenSource(this.dataset.jeSrcType, this.dataset.jeSrcId, this.dataset.jeMemo)"
                      style="padding:8px 16px;border-radius:6px;font-size:13px;">
                ${esc(meta.cta)}
              </button>` : ''}`;

            oModal('mo-gl-je');
          }

          async function glJeNavigate(jeId) {
            try {
              const je = await api('GET', `/finance/journal/${jeId}`);
              if (je?.id) { _renderGlJeModal(je); return; }
            } catch { /* fall through */ }
            toast('Gagal memuat detail jurnal', 'error');
          }

          async function glJeOpenSource(sourceType, sourceId, memo = '') {
            cModal('mo-gl-je');
            const ORDER_TYPES = ['order_done', 'order_ppn', 'order_pph', 'order_material_audit'];
            if (ORDER_TYPES.includes(sourceType)) {
              await openOrd(sourceId);
              return;
            }
            if (sourceType === 'order_payment') {
              let orderId = null;
              try {
                const res = await api('GET', `/finance/payment-order-id/${sourceId}`);
                if (res?.order_id) orderId = res.order_id;
              } catch { /* fall through */ }

              if (!orderId && memo) {
                const match = memo.match(/(?:INV|ORD)[A-Z0-9-]+/i);
                if (match) {
                  const nomor = match[0];
                  const local = (ORDERS || []).find(o => o.nomor_order?.toLowerCase() === nomor.toLowerCase());
                  if (local?.id) {
                    orderId = local.id;
                  } else {
                    try {
                      const fetched = await api('GET', `/orders?nomor_order=eq.${encodeURIComponent(nomor)}&select=id&limit=1`);
                      if (Array.isArray(fetched) && fetched[0]?.id) orderId = fetched[0].id;
                      else if (fetched?.id) orderId = fetched.id;
                    } catch { /* fall through */ }
                  }
                }
              }

              if (orderId) { await openOrd(orderId); return; }
              toast('Tidak bisa menemukan order untuk pembayaran ini', 'warn');
              return;
            }
            if (sourceType === 'purchase') {
              go('pengadaan');
              return;
            }
            if (sourceType === 'subscription') {
              _keuView = 'langganan';   // dibaca go('keuangan') → switchKeuTab
              go('keuangan');
              return;
            }
            if (sourceType === 'hutang_payment' || sourceType === 'transfer' || sourceType === 'manual') {
              go('keuangan');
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
