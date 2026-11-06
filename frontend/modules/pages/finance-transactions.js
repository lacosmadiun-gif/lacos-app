          // ── BUKU BESAR ──
          let PEMBUKUAN = [];
          let TRANSFERS = []; // cache transfer terakhir — dipakai openEditTransfer(id) lookup
          let _pbFilter = 'semua';
          let _pbQ = '';
          let _backToPembukuan = false; // Track if user came from buku besar

          async function loadPembukuan(from, to) {
            try {
              const params = new URLSearchParams();
              if (from && to) {
                params.set('from', from);
                params.set('to', to);
              }
              params.set('sort', 'desc');
              // Semua baris periode — tanpa ini Worker memotong ke 500 baris terbaru tanpa tanda.
              params.set('limit', 'all');
              const q = `?${params.toString()}`;
              const d = await api('GET', `/pembukuan${q}`);
              PEMBUKUAN = Array.isArray(d) ? d : [];
            } catch { PEMBUKUAN = []; }
          }

          function setPbFilter(f, btn) {
            _pbFilter = f;
            document.querySelectorAll('#pb-tabs .ord-tab, #pb-tabs .keu-fchip').forEach(t => {
              const match = t.dataset.filter === f || t.getAttribute('onclick')?.includes(`'${f}'`);
              t.classList.toggle('on', match);
            });
            if (btn) btn.classList.add('on');
            // Reset kategori filter when switching tabs
            _pbKategoriFilter = 'semua';
            rPembukuan();
          }

          function setPbQ(val) { _pbQ = val; rPembukuan(); }

          // Transaksi filters
          let _pbKategoriFilter = 'semua';
          let _pbAccountFilter = 'semua';

          function setPbKategoriFilter(k) { _pbKategoriFilter = k; rPembukuan(); }
          function setPbAccountFilter(a) { _pbAccountFilter = a; rPembukuan(); }
          function dateInputLocal(d) {
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          }

          function setQuickDateRange(mode) {
            const today = new Date();
            let from, to;
            if (mode === 'thisMonth') {
              from = new Date(today.getFullYear(), today.getMonth(), 1);
              to = new Date(today.getFullYear(), today.getMonth() + 1, 0);
            } else if (mode === 'last30') {
              from = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
              to = today;
            } else if (mode === 'lastQuarter') {
              const quarter = Math.floor(today.getMonth() / 3);
              from = new Date(today.getFullYear(), quarter * 3, 1);
              to = today;
            } else if (mode === 'thisYear') {
              from = new Date(today.getFullYear(), 0, 1);
              to = today;
            } else if (mode === 'lastMonth') {
              from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
              to = new Date(today.getFullYear(), today.getMonth(), 0);
            }
            if (from && to) {
              document.getElementById('fin-from').value = dateInputLocal(from);
              document.getElementById('fin-to').value = dateInputLocal(to);
              applyKeuPeriod();
            }
          }

          const _PB_KATEGORI_LABEL = {
            'semua': 'Semua Kategori',
            'pembelian_bahan_baku': 'Pembelian Bahan',
            'bayar_hutang': 'Bayar Hutang',
            'hpp_penjualan': 'HPP Penjualan',
            'lainnya': 'Lainnya',
          };

          /** Baris Mutasi Kas yang lolos filter layar (tipe, kategori, akun, kata kunci). Dipakai ekspor Excel juga. */
          function _pbBarisTersaring() {
            let list = _pbFilter === 'semua' ? PEMBUKUAN
              : PEMBUKUAN.filter(r => r.tipe === _pbFilter);

            // Apply kategori filter (only for outflow)
            if (_pbKategoriFilter !== 'semua' && _pbFilter !== 'inflow') {
              list = list.filter(r => {
                if (_pbKategoriFilter === 'lainnya') return !r.kategori || r.kategori === '';
                return r.kategori === _pbKategoriFilter;
              });
            }

            // Apply account filter
            if (_pbAccountFilter !== 'semua') {
              list = list.filter(r => r.account_id === _pbAccountFilter);
            }

            // Apply keyword search
            if (_pbQ.trim()) {
              const q = _pbQ.trim().toLowerCase();
              list = list.filter(r => (r.keterangan || '').toLowerCase().includes(q));
            }
            return list;
          }

          /** Uraian filter aktif untuk judul ekspor, mis. "Pengeluaran · Akun BCA · kata kunci "listrik"". */
          function _pbUraianFilter() {
            const bagian = [];
            if (_pbFilter === 'inflow') bagian.push('Pemasukan');
            if (_pbFilter === 'outflow') bagian.push('Pengeluaran');
            if (_pbKategoriFilter !== 'semua' && _pbFilter !== 'inflow') bagian.push(_PB_KATEGORI_LABEL[_pbKategoriFilter] || _pbKategoriFilter);
            if (_pbAccountFilter !== 'semua') bagian.push(`Akun ${(ACCOUNTS || []).find(a => a.id === _pbAccountFilter)?.nama || '-'}`);
            if (_pbQ.trim()) bagian.push(`kata kunci "${_pbQ.trim()}"`);
            return bagian.join(' · ');
          }

          function rPembukuan() {
            let list = _pbBarisTersaring();

            const pbDateKey = row => String(row.tanggal || row.created_at || '').slice(0, 10);
            const pbTimeMs = row => row.created_at
              ? new Date(row.created_at).getTime()
              : new Date(`${pbDateKey(row) || '1970-01-01'}T00:00:00`).getTime();
            list = list.slice().sort((a, b) =>
              pbDateKey(b).localeCompare(pbDateKey(a)) ||
              pbTimeMs(b) - pbTimeMs(a) ||
              String(b.id || '').localeCompare(String(a.id || ''))
            );

            // Render kategori filter tabs (for outflow)
            const katTabs = document.getElementById('pb-kategori-tabs');
            if (katTabs) {
              if (_pbFilter === 'outflow') {
                const kategoriList = ['semua', 'pembelian_bahan_baku', 'bayar_hutang', 'hpp_penjualan', 'lainnya'];
                katTabs.innerHTML = kategoriList.map(k =>
                  `<button class="ord-tab${_pbKategoriFilter === k ? ' on' : ''}" onclick="setPbKategoriFilter('${k}')" style="font-size:12px">${_PB_KATEGORI_LABEL[k]}</button>`
                ).join('');
              } else {
                katTabs.innerHTML = '';
              }
            }

            // Populate account dropdown
            if (ACCOUNTS.length) {
              const current = csVal('pb-account-filter') || 'semua';
              csSetOptions('pb-account-filter', [
                {val:'semua', label:'Semua Akun'},
                ...ACCOUNTS.map(a => ({val:a.id, label:a.nama}))
              ], current);
            }

            // Summary (selalu dari semua data)
            const inflowRows = PEMBUKUAN.filter(r => r.tipe === 'inflow');
            const outflowRows = PEMBUKUAN.filter(r => r.tipe === 'outflow');
            const totalInflow = inflowRows.reduce((a, r) => a + (Number(r.nominal) || 0), 0);
            const totalOutflow = outflowRows.reduce((a, r) => a + (Number(r.nominal) || 0), 0);
            const netBalance = totalInflow - totalOutflow;

            const sumEl = document.getElementById('pb-summary');
            if (sumEl) sumEl.innerHTML = `
          <div style="background:var(--card2);border:1px solid var(--border2);border-radius:10px;padding:14px 16px">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Total Inflow</div>
            <div style="font-size:16px;font-weight:700;color:var(--success-bright)">${idr(totalInflow)}</div>
          </div>
          <div style="background:var(--card2);border:1px solid var(--border2);border-radius:10px;padding:14px 16px">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Total Pengeluaran</div>
            <div style="font-size:16px;font-weight:700;color:var(--accent2)">${idr(totalOutflow)}</div>
          </div>
          <div style="background:var(--card2);border:1px solid var(--border2);border-radius:10px;padding:14px 16px">
            <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Net Balance</div>
            <div style="font-size:16px;font-weight:700;color:${netBalance >= 0 ? 'var(--success-bright)' : 'var(--accent2)'}">${idr(netBalance)}</div>
          </div>`;

            const el = document.getElementById('pb-list');
            if (!el) return;
            if (!list.length) {
              el.classList.remove('has-mcards');
              el.innerHTML = `<div class="empty" style="padding:32px 20px"><p style="font-size:12px">Belum ada catatan</p></div>`;
              return;
            }

            const xS = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
            el.innerHTML = `<div class="tw"><table>
          <thead><tr>
            <th style="width:30px">#</th>
            <th style="width:90px">Tanggal</th>
            <th>Keterangan</th>
            <th style="text-align:center;width:80px">Tipe</th>
            <th style="text-align:right">Nominal</th>
            <th style="width:32px"></th>
          </tr></thead>
          <tbody>${list.map((r, i) => {
              const isInflow = r.tipe === 'inflow';
              const tipeColor = isInflow ? 'var(--success-bright)' : 'var(--accent2)';
              const tipeBg = isInflow ? 'var(--success-dim)' : 'rgba(232,41,58,.12)';
              // Make clickable if has ref_id (linked to source document)
              const hasSource = r.ref_id;
              let keteranganCell = '';
              if (hasSource) {
                // Refund order = order_payment yang keluar; tetap buka ordernya.
                const clickHandler = isInflow || r.source_type === 'manual' || r.source_type === 'order_payment'
                  ? `openOrdFromPembukuan('${r.ref_id}')`
                  : `openPbSnapshot('${r.ref_id}','${r.kategori || ''}','${r.tipe}')`;
                keteranganCell = `<a href="#" onclick="${clickHandler}; return false;" style="color:var(--accent);cursor:pointer;text-decoration:none;font-weight:600;display:flex;align-items:center;gap:4px">${esc(r.keterangan || '—')}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg></a>`;
              } else {
                keteranganCell = esc(r.keterangan || '—');
              }
              if (r.kategori) {
                keteranganCell += `<span style="margin-left:6px;font-size:10px;color:var(--text3);background:var(--card2);border:1px solid var(--border);border-radius:4px;padding:1px 6px">${esc(r.kategori)}</span>`;
              }
              const _srcBadgeLabel = { order_payment:'Penjualan', refund:'Refund', purchase:'Pembelian', hutang_payment:'Bayar Hutang', subscription:'Langganan', manual:'Manual', payroll:'Payroll', employee_loan:'Kasbon', selisih_kas:'Selisih Kas' };
              const _srcKey = r.source_type === 'order_payment' && !isInflow ? 'refund' : r.source_type;
              const _srcBadgeColor = r.source_type === 'manual' ? 'var(--text3)' : _srcKey === 'refund' ? 'var(--danger-soft)' : 'var(--success-bright)';
              const sourceBadge = `<span style="margin-left:6px;font-size:10px;color:${_srcBadgeColor};background:var(--card2);border:1px solid var(--border);border-radius:4px;padding:1px 6px">${esc(_srcBadgeLabel[_srcKey] || r.source_type || 'Manual')}</span>`;
              keteranganCell += sourceBadge;
              // tanggal adalah DATE-only → parse dengan noon lokal agar tidak terpengaruh UTC offset
              const dateStr = r.tanggal
                ? new Date(r.tanggal + 'T12:00:00').toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
                : new Date(r.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
              // created_at adalah timestamp penuh → pakai untuk jam yang akurat
              const timeStr = r.created_at
                ? new Date(r.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
                : '—';
              const canDelete = r.source_type === 'manual';
              const deleteBtn = canDelete
                ? `<button class="btn-icon" style="width:24px;height:24px;opacity:.5" onclick="delPbEntry('${r.id}')" title="Hapus">${xS}</button>`
                : `<button class="btn-icon" style="width:24px;height:24px;opacity:.2;cursor:not-allowed" title="Hapus dari sumbernya" disabled>${xS}</button>`;
              return `<tr>
              <td style="color:var(--text3);font-size:11px">${i + 1}</td>
              <td style="color:var(--text3);font-size:11px;white-space:nowrap">${dateStr}<br/><span style="font-size:10px;color:var(--text3)">${timeStr}</span></td>
              <td>${keteranganCell}</td>
              <td style="text-align:center"><span class="ord-sbadge" style="color:${tipeColor};background:${tipeBg}">${r.tipe}</span></td>
              <td style="text-align:right;font-weight:600;color:${isInflow ? 'var(--success-bright)' : 'var(--accent2)'}">${isInflow ? '' : '-'}${idr(Number(r.nominal) || 0)}</td>
              <td style="text-align:center">${deleteBtn}</td>
            </tr>`;
            }).join('')}</tbody></table></div>` +
            // Mobile card list — dirender berdampingan dgn tabel; CSS yang toggle (<768px).
            `<div class="mcard-list">${list.map((r) => {
              const isInflow = r.tipe === 'inflow';
              const tipeColor = isInflow ? 'var(--success-bright)' : 'var(--accent2)';
              const tipeBg = isInflow ? 'var(--success-dim)' : 'rgba(232,41,58,.12)';
              const hasSource = r.ref_id;
              const clickHandler = hasSource
                ? (isInflow || r.source_type === 'manual' || r.source_type === 'order_payment' ? `openOrdFromPembukuan('${r.ref_id}')` : `openPbSnapshot('${r.ref_id}','${r.kategori || ''}','${r.tipe}')`)
                : '';
              const _srcLbl = { order_payment: 'Penjualan', refund: 'Refund', purchase: 'Pembelian', hutang_payment: 'Bayar Hutang', subscription: 'Langganan', manual: 'Manual', selisih_kas: 'Selisih Kas' };
              const srcLabel = _srcLbl[r.source_type === 'order_payment' && !isInflow ? 'refund' : r.source_type] || r.source_type || 'Manual';
              const dateStr = r.tanggal
                ? new Date(r.tanggal + 'T12:00:00').toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
                : new Date(r.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
              const canDelete = r.source_type === 'manual';
              return `<div class="mcard"${clickHandler ? ` onclick="${clickHandler}"` : ' style="cursor:default"'}>
                <div class="mcard-row1">
                  <div class="mcard-cust">${esc(r.keterangan || '—')}<span class="mcard-ono">${esc(srcLabel)}${r.kategori ? ' · ' + esc(r.kategori) : ''}</span></div>
                  <span class="ord-sbadge" style="color:${tipeColor};background:${tipeBg};flex-shrink:0">${r.tipe}</span>
                </div>
                <div class="mcard-kv"><span class="k">Tanggal</span><span class="v num">${dateStr}</span></div>
                <div class="mcard-foot">
                  <div class="mcard-total" style="color:${tipeColor}">${isInflow ? '' : '-'}${idr(Number(r.nominal) || 0)}<small>${isInflow ? 'uang masuk' : 'uang keluar'}</small></div>
                  ${canDelete
                    ? `<button class="btn-icon" style="width:26px;height:26px;opacity:.6" onclick="event.stopPropagation();delPbEntry('${r.id}')" title="Hapus">${xS}</button>`
                    : `<span class="mcard-chev">${hasSource ? 'Lihat ›' : ''}</span>`}
                </div></div>`;
            }).join('')}</div>`;
            el.classList.add('has-mcards');
          }

          async function delPbEntry(id) {
            showConfirm('Hapus Catatan', 'Hapus entri ini dari buku besar? Data pembayaran di order tidak terpengaruh.', async () => {
              try {
                await api('DELETE', `/pembukuan/${id}`);
                PEMBUKUAN = PEMBUKUAN.filter(r => r.id !== id);
                rPembukuan();
                toast('Catatan dihapus');
              } catch (e) { toast('Gagal hapus: ' + (e?.message || ''), 'error'); }
            }, 'Hapus');
          }

          // Open snapshot modal from pembukuan transaction click
          async function openPbSnapshot(ref_id, kategori, tipe) {
            if (tipe === 'outflow' && kategori === 'bayar_hutang') {
              try {
                const hutang = await api('GET', `/hutang/${ref_id}`);
                if (hutang && hutang.purchase_id) {
                  await openPODetail(hutang.purchase_id);
                } else {
                  toast('PO sumber tidak ditemukan', 'error');
                }
              } catch (e) {
                toast('Gagal buka PO: ' + (e.message || ''), 'error');
              }
            } else if (tipe === 'outflow' && kategori === 'hpp_penjualan') {
              // ref_id is order_id
              await openOrdFromPembukuan(ref_id);
            } else if (tipe === 'outflow' && kategori === 'langganan') {
              // ref_id = id tagihan langganan; riwayatnya ada di tab Langganan
              switchKeuTab('langganan');
            }
          }

          function _populateAccountSelects(...ids) {
            ids.forEach(id => {
              const cur = csVal(id);
              const hasBlank = id === 'of-account' || id === 'if-account';
              const opts = [
                ...(hasBlank ? [{val:'', label:'— Tidak ditetapkan —'}] : []),
                ...ACCOUNTS.map(a => ({val:a.id, label:`${a.nama} (${a.tipe})`}))
              ];
              csSetOptions(id, opts, cur || '');
            });
          }

          function onOfIsKerugianChange() {
            const checked = document.getElementById('of-is-kerugian').checked;
            const wrap = document.getElementById('of-kerugian-wrap');
            if (!wrap) return;
            wrap.style.display = checked ? '' : 'none';
            if (!checked) {
              csSetVal('of-mat-id', '');
              document.getElementById('of-kerugian-qty').value = '';
              document.getElementById('of-kerugian-satuan').value = '';
            }
          }

          function calcKerugianNominal() {
            const matId = csVal('of-mat-id');
            const qty = parseFloat(document.getElementById('of-kerugian-qty').value) || 0;
            const mat = M.find(m => m.id === matId);
            if (mat) {
              document.getElementById('of-kerugian-satuan').value = mat.u || '';
              if (qty > 0 && mat.h > 0) document.getElementById('of-nominal').value = Math.round(qty * mat.h);
            }
          }

          async function openAddOutflow() {
            if (!ACCOUNTS.length) await loadAkun();
            await loadCoaTree();
            document.getElementById('of-nominal').value = '';
            document.getElementById('of-keterangan').value = '';
            document.getElementById('of-tanggal').value = dateInputLocal(new Date());
            document.getElementById('of-is-kerugian').checked = false;
            document.getElementById('of-kerugian-qty').value = '';
            document.getElementById('of-kerugian-satuan').value = '';
            document.getElementById('of-kerugian-wrap').style.display = 'none';
            _populateAccountSelects('of-account');
            csSetVal('of-account', '');
            csSetVal('of-coa', '');
            csSetOptions('of-coa', [
              ..._akunBebanBoleh().map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama}${isAkunGaji(c.kode) ? ' (rincian ke HR)' : ''}` })),
              ...COA_DANA_PROJECT.map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama} (uang ke tim project, bukan beban retail)` })),
              ...COA_REVENUE.map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama} (koreksi/retur pendapatan)` })),
              ...COA_PRIVE.map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama} (pengambilan pemilik, bukan beban)` })),
            ], '');
            csSetOptions('of-mat-id', M.map(m => ({ val: m.id, label: `${m.n}${m.u ? ' · ' + m.u : ''}` })), '');
            CSEL_ONCHANGE['of-mat-id'] = () => calcKerugianNominal();
            _petunjukGaji('of');
            oModal('mo-outflow');
          }

          function saveOutflow() { return sekaliJalan('saveOutflow', _saveOutflow); }
          async function _saveOutflow() {
            const coa_kode = csVal('of-coa') || null;
            // Akun gaji: penerima per karyawan (atau ditandai belum punya profil) — nominal = totalnya.
            const gaji = isAkunGaji(coa_kode) ? _gajiPayload('of') : {};
            if (gaji.error) { toast(gaji.error, 'warn'); return; }
            const nominal = gaji.nominal ?? (parseFloat(document.getElementById('of-nominal').value) || 0);
            if (!nominal || nominal <= 0) { toast('Nominal harus diisi'); return; }
            if (!coa_kode) { toast('Pilih akun tujuan'); return; }
            const keterangan = document.getElementById('of-keterangan').value.trim() || null;
            const account_id = csVal('of-account') || null;
            // Tanggal dikirim apa adanya (YYYY-MM-DD). Dulu digabung jam sekarang lalu
            // diubah ke ISO UTC — input pukul 00.00–06.59 WIB tercatat sehari sebelumnya.
            const tanggal = document.getElementById('of-tanggal').value || dateInputLocal(new Date());

            const isKerugian = document.getElementById('of-is-kerugian').checked;
            const kerugianMatId = isKerugian ? csVal('of-mat-id') : null;
            const kerugianQty = isKerugian ? (parseFloat(document.getElementById('of-kerugian-qty').value) || 0) : 0;
            if (isKerugian && (!kerugianMatId || kerugianQty <= 0)) {
              toast('Pilih material dan qty rusak'); return;
            }
            // Stok tidak boleh minus lewat kerugian (Worker menolak) — cek sebelum jurnal dibuat
            const matRugi = isKerugian ? M.find(m => m.id === kerugianMatId) : null;
            if (matRugi && Number(matRugi.sq || 0) < kerugianQty) {
              toast(`Stok ${matRugi.n} tinggal ${Number(matRugi.sq || 0)} ${matRugi.u || ''} — kurangi qty rusak atau koreksi stok dulu`, 'warn');
              return;
            }

            let saved;
            try {
              saved = await api('POST', '/pembukuan', { tipe: 'outflow', nominal, coa_kode, keterangan, tanggal, account_id, ...gaji.extra });
            } catch (e) { toast('Gagal simpan: ' + (e.message || '')); return; }
            PEMBUKUAN.unshift({ ...saved, tipe: 'outflow' });
            PEMBUKUAN.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
            // Jurnal kas keluar SUDAH tersimpan. Modal ditutup apa pun hasil langkah stok:
            // dulu kegagalan di sini membiarkan modal terbuka, dan Simpan ulang membuat
            // jurnal kas keluar kedua.
            cModal('mo-outflow');
            rPembukuan();
            if (isKerugian && kerugianMatId) {
              try {
                const mut = await api('POST', '/stok-mutasi', {
                  material_id: kerugianMatId, qty_delta: -kerugianQty, tipe: 'koreksi',
                  keterangan: `Kerugian material: ${keterangan || '-'}`,
                });
                if (matRugi) matRugi.sq = Number(mut?.stok_qty_baru ?? (Number(matRugi.sq || 0) - kerugianQty));
                toast('Kerugian material dicatat + stok dikurangi');
              } catch {
                toast('Kas keluar tersimpan, tapi stok belum dikurangi — kurangi lewat Bahan (Stok Opname)', 'warn');
              }
              return;
            }
            toast(saved?.rincian_hr ? 'Gaji dicatat — rinciannya di HR → Gaji Manual' : 'Pengeluaran dicatat');
          }

          // ── INFLOW ────────────────────────────────────────────────────────────────
          async function openAddInflow() {
            if (!ACCOUNTS.length) await loadAkun();
            await loadCoaTree();
            document.getElementById('if-nominal').value = '';
            document.getElementById('if-keterangan').value = '';
            document.getElementById('if-tanggal').value = dateInputLocal(new Date());
            _populateAccountSelects('if-account');
            csSetVal('if-account', '');
            csSetVal('if-coa', '');
            csSetOptions('if-coa', [
              ...COA_REVENUE.map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama}` })),
              ...COA_DANA_PROJECT.map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama} (uang kembali dari tim project)` })),
              ..._akunBebanBoleh().map(c => ({ val: c.kode, label: `${c.kode} — ${c.nama} (koreksi/kembalian beban${isAkunGaji(c.kode) ? ', rincian ke HR' : ''})` })),
            ], '');
            _petunjukGaji('if');
            oModal('mo-inflow');
          }

          function saveInflow() { return sekaliJalan('saveInflow', _saveInflow); }
          async function _saveInflow() {
            const coa_kode = csVal('if-coa') || null;
            const gaji = isAkunGaji(coa_kode) ? _gajiPayload('if') : {};
            if (gaji.error) { toast(gaji.error, 'warn'); return; }
            const nominal = gaji.nominal ?? (parseFloat(document.getElementById('if-nominal').value) || 0);
            if (!nominal || nominal <= 0) { toast('Nominal harus diisi'); return; }
            const keterangan = document.getElementById('if-keterangan').value.trim() || null;
            const account_id = csVal('if-account') || null;
            const tanggal = document.getElementById('if-tanggal').value || dateInputLocal(new Date());
            try {
              const saved = await api('POST', '/pembukuan', { tipe: 'inflow', nominal, coa_kode, keterangan, tanggal, account_id, ...gaji.extra });
              PEMBUKUAN.unshift({ ...saved, tipe: 'inflow' });
              PEMBUKUAN.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
              cModal('mo-inflow');
              rPembukuan();
              toast(saved?.rincian_hr ? 'Dicatat — rinciannya di HR → Gaji Manual' : 'Pemasukan dicatat');
            } catch (e) { toast('Gagal simpan pemasukan: ' + (e?.message || ''), 'error'); }
          }

          // Akun gaji (5-4001) hanya ditawarkan ke pemegang izin payroll — Worker menolak
          // yang lain (gaji-manual.js). Upah harian 5-2001/5-2002 tetap untuk semua.
          function _akunBebanBoleh() {
            const boleh = bolehAkunGaji();
            return COA_EXPENSE.filter(c => boleh || !isAkunGaji(c.kode));
          }

          // Akun gaji (keputusan pemilik 10 Okt 2026): penerima dipilih dari profil karyawan —
          // wajib, kecuali dicentang "belum punya profil" (nama diketik di keterangan seperti dulu).
          // Nominal = total per karyawan. Saat modal dibuka blok karyawan disembunyikan & direset.
          function _petunjukGaji(prefix) {
            const help = document.getElementById(`${prefix}-gaji-help`);
            if (help) help.hidden = true;
            const box = document.getElementById(`${prefix}-krw`);
            if (box) box.hidden = true;
            const tanpa = document.getElementById(`${prefix}-krw-tanpa`);
            if (tanpa) tanpa.checked = false;
            const nominal = document.getElementById(`${prefix}-nominal`);
            if (nominal) nominal.readOnly = false;
            CSEL_ONCHANGE[`${prefix}-coa`] = () => { _gajiKaryawanToggle(prefix); };
          }

          async function _gajiKaryawanToggle(prefix) {
            const on = isAkunGaji(csVal(`${prefix}-coa`));
            const box = document.getElementById(`${prefix}-krw`);
            const nominal = document.getElementById(`${prefix}-nominal`);
            const tanpa = document.getElementById(`${prefix}-krw-tanpa`);
            const help = document.getElementById(`${prefix}-krw-help`);
            if (box) box.hidden = !on;
            if (!on) {
              if (nominal) nominal.readOnly = false;
              const gajiHelp = document.getElementById(`${prefix}-gaji-help`);
              if (gajiHelp) gajiHelp.hidden = true;
              const ket = document.getElementById(`${prefix}-keterangan`);
              if (ket) ket.placeholder = prefix === 'of' ? 'Deskripsi singkat...' : 'Sumber pemasukan...';
              return;
            }
            if (help && help.dataset.asli === undefined) help.dataset.asli = help.textContent;
            // Nominal yang sudah diketik sebelum akun dipilih jadi nominal baris pertama.
            const awal = Number(nominal?.value);
            let employees = [];
            try { employees = await gajiKrwEmployees(document.getElementById(`${prefix}-tanggal`)?.value); } catch { employees = []; }
            // Akun sudah diganti lagi selama daftar karyawan dimuat → jangan pasang editornya.
            if (!isAkunGaji(csVal(`${prefix}-coa`))) return;
            gajiKrwMount(prefix, {
              employees,
              rows: Number.isInteger(awal) && awal > 0 ? [{ employee_id: '', nominal: awal }] : [],
              onChange: (total) => { if (nominal && !tanpa?.checked) nominal.value = total || ''; },
            });
            if (help) {
              help.textContent = employees.length
                ? help.dataset.asli
                : 'Belum ada profil karyawan — buat di HR → Karyawan supaya gaji tercatat per orang. Sementara centang di atas dan tulis nama penerima di keterangan.';
            }
            if (tanpa && !employees.length) tanpa.checked = true;
            onGajiTanpaProfil(prefix);
          }

          function onGajiTanpaProfil(prefix) {
            const tanpa = Boolean(document.getElementById(`${prefix}-krw-tanpa`)?.checked);
            document.getElementById(`${prefix}-krw-list`)?.classList.toggle('gaji-krw-list-off', tanpa);
            document.querySelector(`#${prefix}-krw .gaji-krw-foot`)?.classList.toggle('gaji-krw-list-off', tanpa);
            const gajiHelp = document.getElementById(`${prefix}-gaji-help`);
            if (gajiHelp) gajiHelp.hidden = !tanpa;
            const nominal = document.getElementById(`${prefix}-nominal`);
            if (nominal) nominal.readOnly = !tanpa;
            if (!tanpa) gajiKrwSum(prefix);
            const ket = document.getElementById(`${prefix}-keterangan`);
            if (ket) ket.placeholder = tanpa ? 'Nama penerima & periode gaji (wajib)' : 'Periode / catatan (opsional)';
          }
          window.onGajiTanpaProfil = onGajiTanpaProfil;

          /** Isi request akun gaji → { extra, nominal } atau { error } */
          function _gajiPayload(prefix) {
            if (document.getElementById(`${prefix}-krw-tanpa`)?.checked) {
              if (!document.getElementById(`${prefix}-keterangan`).value.trim()) {
                return { error: 'Tulis nama penerima & periode gaji di keterangan — disimpan di HR' };
              }
              return { extra: { tanpa_profil: true } };
            }
            const r = gajiKrwRead(prefix);
            if (r.error) return { error: r.error };
            return { extra: { karyawan: r.rows }, nominal: r.total };
          }

          // ── COA ───────────────────────────────────────────────────────────────────
          let COA_EXPENSE = [];
          let COA_REVENUE = [];
          let COA_PRIVE = [];
          // Dana ke Project (pemilik 5 Nov 2026): uang yang diminta tim project — aset, bukan beban retail
          let COA_DANA_PROJECT = [];
          let COA_HUTANG_PANJANG = [];
          let _coaTreeLoaded = false;
          async function loadCoaTree() {
            if (_coaTreeLoaded) return;
            const all = await api('GET', '/finance/coa');
            const list = Array.isArray(all) ? all : [];
            COA_EXPENSE = list.filter(c => c.tipe === 'expense' && !c.is_header);
            COA_REVENUE = list.filter(c => c.tipe === 'revenue' && !c.is_header);
            COA_PRIVE = list.filter(c => c.kode === '3-2001' && c.tipe === 'equity' && !c.is_header);
            COA_DANA_PROJECT = list.filter(c => c.kode === '1-1600' && c.tipe === 'asset' && !c.is_header);
            // Akun hutang cicilan (Langganan jenis cicilan): hutang jangka panjang 2-2xxx
            COA_HUTANG_PANJANG = list.filter(c => c.tipe === 'liability' && !c.is_header && String(c.kode).startsWith('2-2'));
            _coaTreeLoaded = true;
          }

          // ── AKUN ──────────────────────────────────────────────────────────────────
          // ACCOUNTS and loadAkun() declared in core/legacy-state.js (eager)
          let _akunEditId = null;
          let _transferEditId = null;

          function rAkun() {
            const el = document.getElementById('keu-akun');
            if (!el) return;
            if (!ACCOUNTS.length) {
              el.innerHTML = `<div class="card stagger" style="padding:36px;text-align:center;color:var(--text3)">
          Belum ada akun. Klik <b>+ Tambah Akun</b> untuk mulai tracking saldo per rekening / kas.
        </div>`;
            } else {
              el.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px;margin-bottom:16px">
            ${ACCOUNTS.map(a => `
              <div class="card stagger" style="padding:16px 18px">
                <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.6px;margin-bottom:2px">${esc(a.tipe)}</div>
                <div style="font-size:14px;font-weight:700">${esc(a.nama)}</div>
                <div style="font-size:20px;font-weight:800;margin:6px 0 10px;${a.saldo < 0 ? 'color:var(--danger)' : 'color:var(--accent)'}">${finRp(a.saldo)}</div>
                <div style="display:flex;gap:6px">
                  <button class="btn btn-ghost btn-sm" onclick="openEditAkun('${a.id}')">Edit</button>
                  <button class="btn btn-ghost btn-sm" style="color:var(--danger)" onclick="deleteAkun('${a.id}')">Hapus</button>
                </div>
              </div>`).join('')}
          </div>
          <div class="card stagger">
            <div style="padding:12px 16px;font-size:13px;font-weight:700;border-bottom:1px solid var(--border)">Riwayat Transfer</div>
            <div id="keu-transfer-list"></div>
          </div>`;
            }
            loadTransfers();
          }

          async function loadTransfers() {
            const list = document.getElementById('keu-transfer-list');
            if (!list) return;
            try {
              const data = await api('GET', '/finance/accounts/transfers');
              const transfers = Array.isArray(data) ? data : [];
              TRANSFERS = transfers;
              if (!transfers.length) {
                list.innerHTML = '<div style="padding:20px 16px;color:var(--text3);text-align:center">Belum ada transfer.</div>';
                return;
              }
              const accMap = Object.fromEntries(ACCOUNTS.map(a => [a.id, a.nama]));
              list.innerHTML = transfers.map(t => `
          <div style="display:flex;align-items:center;gap:12px;padding:9px 16px;border-bottom:1px solid var(--border)">
            <div style="font-size:12px;color:var(--text2);white-space:nowrap">${(t.tanggal || '').slice(0, 10)}</div>
            <div style="flex:1;font-size:12px">${esc(accMap[t.from_account_id] || '?')} → ${esc(accMap[t.to_account_id] || '?')}${t.keterangan ? ' · ' + esc(t.keterangan) : ''}</div>
            <div style="font-size:12px;font-weight:600">${finRp(t.nominal)}</div>
            <div style="display:flex;gap:4px;flex-shrink:0">
              <button class="btn btn-ghost btn-sm" onclick="openEditTransfer('${t.id}')">Edit</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--danger)" onclick="deleteTransfer('${t.id}')">Hapus</button>
            </div>
          </div>`).join('');
            } catch {
              list.innerHTML = '<div style="padding:16px;color:var(--danger)">Gagal memuat transfer.</div>';
            }
          }

          function openEditAkun(id) {
            const a = ACCOUNTS.find(x => x.id === id);
            if (!a) return;
            _akunEditId = id;
            document.getElementById('mo-akun-title').textContent = 'Edit Akun';
            document.getElementById('ak-nama').value = a.nama;
            csSetVal('ak-tipe', a.tipe);
            document.getElementById('ak-saldo').value = a.saldo_awal ?? 0;
            oModal('mo-akun');
          }

          function saveAkun() { return sekaliJalan('saveAkun', _saveAkun); }
          async function _saveAkun() {
            const nama = document.getElementById('ak-nama').value.trim();
            const tipe = csVal('ak-tipe');
            const saldo_awal = parseFloat(document.getElementById('ak-saldo').value) || 0;
            if (!nama) { toast('Nama akun wajib diisi'); return; }
            try {
              if (_akunEditId) {
                const res = await api('PUT', `/finance/accounts/${_akunEditId}`, { nama, tipe, saldo_awal });
                if (res?.jurnal_warning) toast(res.jurnal_warning, 'warn');
              } else {
                const res = await api('POST', '/finance/accounts', { nama, tipe, saldo_awal });
                if (res?.coa_warning) toast(res.coa_warning, 'warn');
              }
              cModal('mo-akun');
              await loadAkun();
              rAkun();
              toast(_akunEditId ? 'Akun diperbarui' : 'Akun ditambahkan + COA entry dibuat');
            } catch (e) { toast('Gagal simpan akun: ' + (e?.message || ''), 'error'); }
          }

          function deleteAkun(id) {
            // Nama dicari dari cache, bukan dioper lewat onclick — nama berisi kutip
            // atau tag HTML dulu bisa merusak atribut onclick-nya.
            const nama = ACCOUNTS.find(a => a.id === id)?.nama || '';
            showConfirm('Hapus Akun', `Hapus akun "${nama}"?`, async () => {
              try {
                await api('DELETE', `/finance/accounts/${id}`);
                ACCOUNTS = ACCOUNTS.filter(a => a.id !== id);
                rAkun();
                toast('Akun dihapus');
              } catch { toast('Gagal hapus akun', 'error'); }
            });
          }

          function openTransfer() {
            if (!ACCOUNTS.length) { toast('Tambah akun dulu sebelum transfer'); return; }
            _transferEditId = null;
            document.getElementById('mo-transfer-title').textContent = 'Transfer Antar Akun';
            _populateAccountSelects('tr-from', 'tr-to');
            document.getElementById('tr-nominal').value = '';
            document.getElementById('tr-tanggal').value = dateInputLocal(new Date());
            document.getElementById('tr-keterangan').value = '';
            oModal('mo-transfer');
          }

          function openEditTransfer(id) {
            if (!ACCOUNTS.length) return;
            // Lookup record dari cache — hindari passing field (mis. keterangan)
            // lewat atribut onclick yang rawan HTML/JS injection.
            const t = TRANSFERS.find(x => x.id === id);
            if (!t) return;
            _transferEditId = id;
            document.getElementById('mo-transfer-title').textContent = 'Edit Transfer';
            _populateAccountSelects('tr-from', 'tr-to');
            csSetVal('tr-from', t.from_account_id);
            csSetVal('tr-to', t.to_account_id);
            document.getElementById('tr-nominal').value = Number(t.nominal) || 0;
            document.getElementById('tr-tanggal').value = (t.tanggal || '').slice(0, 10);
            document.getElementById('tr-keterangan').value = t.keterangan || '';
            oModal('mo-transfer');
          }

          function saveTransfer() { return sekaliJalan('saveTransfer', _saveTransfer); }
          async function _saveTransfer() {
            const from_account_id = csVal('tr-from');
            const to_account_id = csVal('tr-to');
            const nominal = parseFloat(document.getElementById('tr-nominal').value) || 0;
            const tanggal = document.getElementById('tr-tanggal').value || dateInputLocal(new Date());
            const keterangan = document.getElementById('tr-keterangan').value.trim() || null;
            if (!from_account_id || !to_account_id) { toast('Pilih akun asal dan tujuan'); return; }
            if (from_account_id === to_account_id) { toast('Akun asal dan tujuan harus berbeda'); return; }
            if (!nominal || nominal <= 0) { toast('Nominal harus diisi'); return; }
            try {
              if (_transferEditId) {
                await api('PUT', `/finance/accounts/transfers/${_transferEditId}`, { from_account_id, to_account_id, nominal, tanggal, keterangan });
              } else {
                await api('POST', '/finance/accounts/transfers', { from_account_id, to_account_id, nominal, tanggal, keterangan });
              }
              cModal('mo-transfer');
              await loadAkun();
              rAkun();
              toast(_transferEditId ? 'Transfer diperbarui' : 'Transfer berhasil dicatat');
            } catch (e) { toast('Gagal simpan transfer: ' + (e?.message || ''), 'error'); }
          }

          function deleteTransfer(id) {
            showConfirm('Hapus Transfer', 'Hapus transfer ini?', async () => {
              try {
                await api('DELETE', `/finance/accounts/transfers/${id}`);
                loadTransfers();
                await loadAkun();
                rAkun();
                toast('Transfer dihapus');
              } catch (e) { toast('Gagal hapus transfer: ' + (e?.message || ''), 'error'); }
            });
          }

