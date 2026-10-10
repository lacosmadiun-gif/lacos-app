          // ── GENERAL LEDGER (Buku Besar) ──
          // Backend: { coa:{id,kode,nama,tipe,normal_balance}, period, saldo_awal, transaksi:[{tanggal,
          //   nomor_je, debit, kredit, keterangan, memo, saldo_running, je_id}], saldo_akhir, total_debit,
          //   total_kredit }. Saldo bertanda menurut SALDO NORMAL akun (engine.ts isDebitNormalCoa):
          //   positif = di sisi normalnya, negatif = di sisi seberang. Sisi normal = kolom COA
          //   normal_balance (Prive = debit walau ekuitas), tanpa kolom itu dari tipe. Dulu UI membaca
          //   positif = Dr, sehingga hutang/modal/pendapatan yang normal tampil "Dr" merah dengan
          //   peringatan "saldo di sisi yang salah".
          let FIN_GENERAL_LEDGER_DATA = null; // full response object
          let FIN_GENERAL_LEDGER = [];        // transaksi array
          let _glSelectedCoa = null;
          let _glReqId = 0;

          async function loadFinGeneralLedger(coaId, from, to) {
            if (!coaId || !from || !to) return;
            const reqId = ++_glReqId;
            try {
              const d = await api('GET', `/finance/general-ledger?coa_id=${encodeURIComponent(coaId)}&from=${from}&to=${to}`);
              if (reqId !== _glReqId) return;
              FIN_GENERAL_LEDGER_DATA = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
              FIN_GENERAL_LEDGER = FIN_GENERAL_LEDGER_DATA ? (FIN_GENERAL_LEDGER_DATA.transaksi || []) : [];
            } catch (e) {
              if (reqId !== _glReqId) return;
              console.error('Error loading general ledger:', e);
              FIN_GENERAL_LEDGER_DATA = null;
              FIN_GENERAL_LEDGER = [];
            }
          }

          /** Sisi normal akun (Dr/Kr): normal_balance COA, cadangan dari tipe — sama dengan Worker. */
          function glSisiNormal(coa) {
            const nb = String(coa?.normal_balance || '').toLowerCase();
            if (nb === 'debit') return 'Dr';
            if (nb === 'kredit') return 'Kr';
            return ['asset', 'expense'].includes(coa?.tipe) ? 'Dr' : 'Kr';
          }

          /** Sisi saldo (Dr/Kr) dari saldo bertanda-saldo-normal; '' kalau nol. Dipakai juga ekspor Excel. */
          function glSisiSaldo(saldo, coa) {
            if (Math.abs(Number(saldo) || 0) < 0.005) return '';
            const normal = glSisiNormal(coa);
            return saldo > 0 ? normal : (normal === 'Dr' ? 'Kr' : 'Dr');
          }

          /** Akun yang bisa dipilih: seluruh COA non-header — termasuk yang bulan ini tanpa mutasi. */
          function _glAkunList() {
            const coa = (Array.isArray(_coaList) ? _coaList : []).filter(c => !c.is_header);
            const list = coa.length
              ? coa.map(c => ({ id: c.id, kode: c.kode, nama: c.nama }))
              : (FIN_TRIAL_BALANCE || []).map(c => ({ id: c.coa_id, kode: c.coa_kode, nama: c.coa_nama }));
            return list.sort((a, b) => String(a.kode || '').localeCompare(String(b.kode || '')));
          }

          function setGlCoa(coaId) {
            _glSelectedCoa = coaId;
            const from = document.getElementById('fin-from')?.value;
            const to = document.getElementById('fin-to')?.value;
            loadFinGeneralLedger(coaId, from, to).then(() => { if (_glSelectedCoa === coaId) rFinGeneralLedger(); });
          }

          function _glCoaPickerHtml() {
            const akun = _glAkunList();
            const selected = akun.find(c => c.id === _glSelectedCoa);
            const label = selected ? `${esc(selected.kode)} - ${esc(selected.nama)}` : 'Pilih akun...';
            const items = akun.map(c =>
              `<div class="gl-picker-opt" onclick="pickGlCoa('${esc(c.id)}')" data-gl-opt="${esc(`${c.kode} ${c.nama}`.toLowerCase())}">
                 <span class="gl-picker-kode">${esc(c.kode)}</span>${esc(c.nama)}
               </div>`
            ).join('');
            return `
              <div class="gl-picker" id="gl-picker-wrap">
                <label class="gl-label">Pilih Akun</label>
                <div class="gl-picker-trigger" onclick="toggleGlPicker()" id="gl-picker-trigger">
                  <span id="gl-picker-label">${label}</span>
                  <span class="u-text3 u-t11">▾</span>
                </div>
                <div class="gl-picker-drop" id="gl-picker-drop" hidden>
                  <div class="gl-picker-cari">
                    <input id="gl-picker-search" class="inp" type="text" placeholder="Cari kode atau nama akun..." oninput="filterGlCoa(this.value)">
                  </div>
                  <div id="gl-picker-list" class="gl-picker-list">${items}</div>
                </div>
              </div>`;
          }

          function toggleGlPicker() {
            const drop = document.getElementById('gl-picker-drop');
            if (!drop) return;
            drop.hidden = !drop.hidden;
            if (!drop.hidden) {
              const s = document.getElementById('gl-picker-search');
              if (s) { s.value = ''; filterGlCoa(''); setTimeout(() => s.focus(), 50); }
            }
          }

          function filterGlCoa(q) {
            const term = (q || '').toLowerCase();
            document.querySelectorAll('#gl-picker-list [data-gl-opt]').forEach(el => {
              el.hidden = !el.dataset.glOpt.includes(term);
            });
          }

          // Hanya id yang dioper lewat onclick; labelnya dicari dari data. esc() mengubah
          // kutip jadi &#39;, yang dikembalikan jadi ' oleh parser HTML SEBELUM JS membaca
          // onclick — nama akun berisi kutip dulu memutus string-nya.
          function pickGlCoa(coaId) {
            const c = _glAkunList().find(x => x.id === coaId);
            const drop = document.getElementById('gl-picker-drop');
            if (drop) drop.hidden = true;
            const lbl = document.getElementById('gl-picker-label');
            if (lbl) lbl.textContent = c ? `${c.kode} - ${c.nama}` : '';
            setGlCoa(coaId);
          }

          function rFinGeneralLedger() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;

            const kepala = `
              <div class="gl-kepala">
                ${_glCoaPickerHtml()}
                <button type="button" class="btn btn-ghost keu-export-btn gl-semua" onclick="exportBukuBesarSemua()" title="Satu file Excel: buku besar setiap akun yang punya saldo atau mutasi di periode ini">Excel semua akun</button>
              </div>`;

            const d = FIN_GENERAL_LEDGER_DATA;
            if (!_glSelectedCoa || !d) {
              cont.innerHTML = `<div class="gl-wrap">${kepala}<div class="empty-state gl-kosong"><p>Pilih akun untuk melihat buku besar</p></div></div>`;
              _glBindOutsideClick();
              return;
            }

            const coa = d.coa || {};
            const saldoAwal = Number(d.saldo_awal) || 0;
            const saldoAkhir = Number(d.saldo_akhir) || 0;
            const normalSide = glSisiNormal(coa);
            const kelasSaldo = s => (s < -0.004 ? 'gl-saldo-minus' : (s > 0.004 ? 'gl-saldo-normal' : ''));
            const fmtSaldo = s => {
              const sisi = glSisiSaldo(s, coa);
              return sisi ? `${idr(Math.abs(s))} <span class="gl-sisi">${sisi}</span>` : idr(0);
            };

            const rows = FIN_GENERAL_LEDGER.map(line => {
              const debit  = Number(line.debit)  || 0;
              const kredit = Number(line.kredit) || 0;
              const saldo  = Number(line.saldo_running) || 0;
              const jeCell = line.je_id
                ? `<span class="gl-je-link" onclick="glJeNavigate('${esc(line.je_id)}')" title="Lihat detail jurnal">${esc(line.nomor_je || '-')}</span>`
                : esc(line.nomor_je || '-');
              return `
                <tr>
                  <td class="u-nowrap">${esc(line.tanggal || '-')}</td>
                  <td class="gl-je">${jeCell}</td>
                  <td>${esc(line.keterangan || '-')}</td>
                  <td class="u-tr">${debit > 0 ? idr(debit) : '-'}</td>
                  <td class="u-tr">${kredit > 0 ? idr(kredit) : '-'}</td>
                  <td class="u-tr gl-saldo ${kelasSaldo(saldo)}">${fmtSaldo(saldo)}</td>
                </tr>`;
            });

            const infoBar = `
              <div class="gl-info">
                <span class="gl-info-kode">${esc(coa.kode || '')}</span>
                <span class="u-t13 u-fw600">${esc(coa.nama || '')}</span>
                <span class="gl-info-tipe">Saldo normal ${normalSide === 'Dr' ? 'Debit' : 'Kredit'}</span>
              </div>`;

            // Saldo di sisi seberang saldo normalnya (mis. aset bersaldo Kredit). Bukan bug jurnal,
            // tapi sinyal: ada transaksi yang belum dicatat (mis. pembelian) atau perlu koreksi.
            const abnormalNote = saldoAkhir < -0.004 ? `
              <div class="gl-abnormal">
                <b>Saldo di sisi yang tidak biasa.</b>
                Akun ini normalnya bersaldo <b>${normalSide === 'Dr' ? 'Debit' : 'Kredit'}</b>,
                tetapi saldo akhir berada di <b>${normalSide === 'Dr' ? 'Kredit' : 'Debit'} ${idr(Math.abs(saldoAkhir))}</b>.
                ${normalSide === 'Dr'
                  ? 'Untuk akun aset, ini biasanya berarti ada pembelian/penerimaan yang belum dicatat sehingga nilainya minus.'
                  : 'Periksa apakah ada transaksi yang salah arah atau perlu koreksi.'}
              </div>` : '';

            cont.innerHTML = `
              <div class="gl-wrap">
                ${kepala}
                ${infoBar}
                ${abnormalNote}
                <div class="gl-tabel">
                  <table>
                    <thead>
                      <tr>
                        <th>Tanggal</th>
                        <th>No. Jurnal</th>
                        <th>Keterangan</th>
                        <th class="u-tr">Debit</th>
                        <th class="u-tr">Kredit</th>
                        <th class="u-tr">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr class="gl-baris-ringkas">
                        <td colspan="5">Saldo Awal</td>
                        <td class="u-tr gl-saldo ${kelasSaldo(saldoAwal)}">${fmtSaldo(saldoAwal)}</td>
                      </tr>
                      ${rows.join('') || '<tr><td colspan="6" class="gl-tanpa-mutasi">Tidak ada mutasi di periode ini</td></tr>'}
                      <tr class="gl-baris-ringkas">
                        <td colspan="3" class="gl-total-label">Total Mutasi</td>
                        <td class="u-tr gl-total-debit">${idr(Number(d.total_debit) || 0)}</td>
                        <td class="u-tr gl-total-kredit">${idr(Number(d.total_kredit) || 0)}</td>
                        <td></td>
                      </tr>
                      <tr class="gl-baris-akhir">
                        <td colspan="5">Saldo Akhir</td>
                        <td class="u-tr gl-saldo ${kelasSaldo(saldoAkhir)}">${fmtSaldo(saldoAkhir)}</td>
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
            selisih_kas:          { label: 'Selisih Kas',        cta: 'Buka Closing' },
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
              ? `data-je-src-type="${esc(je.source_type)}" data-je-src-id="${esc(je.source_id || '')}" data-je-memo="${esc(je.memo || '')}" data-je-tanggal="${esc(je.tanggal || '')}"`
              : '';
            footerEl.innerHTML = `
              <button class="btn btn-sm" onclick="cModal('mo-gl-je')"
                      style="background:var(--card);border:1px solid var(--border2);color:var(--text2);padding:8px 16px;border-radius:6px;cursor:pointer;font-size:13px;">
                Tutup
              </button>
              ${meta.cta ? `
              <button class="btn btn-sm btn-acc" ${ctaAttr}
                      onclick="glJeOpenSource(this.dataset.jeSrcType, this.dataset.jeSrcId, this.dataset.jeMemo, this.dataset.jeTanggal)"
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

          async function glJeOpenSource(sourceType, sourceId, memo = '', tanggal = '') {
            cModal('mo-gl-je');
            // Jurnal selisih kas bertanggal hari closing-nya.
            if (sourceType === 'selisih_kas') {
              if (!hasPermission('keuangan:closing_harian')) { toast('Butuh izin Closing harian untuk membuka closing', 'warn'); return; }
              await openClosingHarian(tanggal);
              return;
            }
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
                  if (d) d.hidden = true;
                  document.removeEventListener('click', _closePicker);
                }
              });
            }, 0);
          }
