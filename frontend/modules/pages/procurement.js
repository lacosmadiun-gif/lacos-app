          // PENGADAAN (PURCHASE ORDER)
          // ══════════════════════════════════════════════════
          let PURCHASES = [], _poFilter = 'all', _poQ = '', _poEditId = null, _poItems = [], _poDetailId = null, _pengView = 'po';
          let _poQbOpen = false, _poActiveOrders = [], _qbNeeds = [];

          const PO_STATUS = {
            draft: { label: 'Draft', color: '#94a3b8', bg: 'rgba(148,163,184,.12)' },
            confirmed: { label: 'Confirmed', color: 'var(--info)', bg: 'rgba(79,163,224,.12)' },
            partial: { label: 'Sebagian Diterima', color: 'var(--warning)', bg: 'rgba(251,146,60,.12)' },
            closed: { label: 'Selesai', color: 'var(--success-bright)', bg: 'rgba(52,211,153,.12)' },
            voided: { label: 'Dibatalkan', color: 'var(--accent2)', bg: 'rgba(232,41,58,.12)' },
          };

          const PO_KATEGORI = {
            bahan_baku:     { label: 'Bahan Baku', color: 'var(--accent)', bg: 'rgba(59,130,246,.12)' },
            bahan_penolong: { label: 'Kimia & Penolong', color: '#a855f7', bg: 'rgba(168,85,247,.12)' },
            subkon:         { label: 'Cetak Vendor', color: '#f59e0b', bg: 'rgba(245,158,11,.12)' },
            perlengkapan:   { label: 'Perlengkapan', color: '#10b981', bg: 'rgba(16,185,129,.12)' },
          };

          async function loadPurchases() {
            try {
              const data = await api('GET', '/purchases');
              PURCHASES = Array.isArray(data) ? data : [];
            } catch { PURCHASES = []; }
          }

          function _legacySetPoFilter(f) {
            _poFilter = f;
            document.querySelectorAll('#po-tabs .ord-tab').forEach(b => {
              b.classList.toggle('on', b.getAttribute('onclick').includes(`'${f}'`));
            });
            rPengadaan();
          }

          function _legacyRPengadaan() {
            const q = (_poQ || '').toLowerCase();
            const poFrom = document.getElementById('po-from')?.value || '';
            const poTo = document.getElementById('po-to')?.value || '';
            const list = PURCHASES.filter(p => {
              if (_poFilter !== 'all' && p.status !== _poFilter) return false;
              if (poFrom && (p.created_at || '').slice(0, 10) < poFrom) return false;
              if (poTo && (p.created_at || '').slice(0, 10) > poTo) return false;
              if (q) {
                const supNama = (p.suppliers?.nama || '').toLowerCase();
                return supNama.includes(q) || (p.catatan || '').toLowerCase().includes(q) || (p.nomor_purchase || '').toLowerCase().includes(q);
              }
              return true;
            });
            const body = document.getElementById('po-body');
            if (!list.length) {
              body.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text3)">Belum ada Purchase Order.</div>';
              return;
            }
            const copyIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>`;
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th>No. PO</th><th>Supplier</th><th>Tipe</th><th class="tdr">Total</th><th>Status</th><th>Tanggal</th><th style="width:68px"></th>
      </tr></thead><tbody>${list.map(p => {
              const st = PO_STATUS[p.status] || PO_STATUS.draft;
              const sup = p.suppliers?.nama || '—';
              const tgl = new Date(p.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
              const total = p.total_amount != null ? 'Rp ' + Number(p.total_amount).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}) : '—';
              const poNomor = p.nomor_purchase || '—';
              return `<tr class="u-pointer" onclick="openPODetail('${p.id}')">
          <td class="u-fw700 u-accent u-nowrap">${esc(poNomor)}</td>
          <td class="u-fw600">${esc(sup)}</td>
          <td><span class="badge">${p.tipe === 'cash' ? 'Cash' : 'Kredit'}</span></td>
          <td class="tdr">${total}</td>
          <td><span style="font-size:10px;font-weight:700;padding:2px 10px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></td>
          <td class="u-text3 u-nowrap">${tgl}</td>
          <td class="u-tc">
            <div style="display:flex;gap:4px;align-items:center;justify-content:flex-end">
            <button class="btn-icon" style="width:20px;height:20px;opacity:.6" onclick="event.stopPropagation();copyToClipboard('${poNomor}')" title="Copy nomor PO">${copyIcon}</button>
            <button class="dot-btn" style="width:24px;height:24px" onclick="event.stopPropagation();openPoCtx(event,'${p.id}')">⋯</button>
            </div>
          </td>
        </tr>`;
            }).join('')}</tbody></table></div>`;
          }

          function initPengMonth() {
            const el = document.getElementById('peng-month');
            if (!el || el.value) return;
            const now = new Date();
            el.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          }

          function pengMonthLabel(monthVal) {
            if (!monthVal) return 'Semua periode';
            const parts = monthVal.split('-').map(Number);
            if (!parts[0] || !parts[1]) return 'Semua periode';
            return new Date(parts[0], parts[1] - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
          }

          function setPengView(view, el) {
            _pengView = view === 'hutang' ? 'hutang' : 'po';
            document.querySelectorAll('.peng-sectab').forEach(t => t.classList.remove('on'));
            if (el) el.classList.add('on');
            const isPo = _pengView === 'po';
            const poView = document.getElementById('peng-view-po');
            const hutangView = document.getElementById('peng-view-hutang');
            if (poView) poView.style.display = isPo ? '' : 'none';
            if (hutangView) hutangView.style.display = isPo ? 'none' : '';

            const search = document.getElementById('peng-srch');
            if (search) search.placeholder = isPo ? 'Cari No. PO / supplier...' : 'Cari supplier / No. PO...';

            const chipsEl = document.getElementById('peng-status-chips');
            if (chipsEl) {
              chipsEl.innerHTML = isPo
                ? `<button class="peng-fchip${_poFilter === 'all' ? ' on' : ''}" onclick="setPoFilter('all')">Semua</button>
                   <button class="peng-fchip${_poFilter === 'draft' ? ' on' : ''}" onclick="setPoFilter('draft')">Draft</button>
                   <button class="peng-fchip${_poFilter === 'confirmed' ? ' on' : ''}" onclick="setPoFilter('confirmed')">Confirmed</button>
                   <button class="peng-fchip${_poFilter === 'partial' ? ' on' : ''}" onclick="setPoFilter('partial')">Sebagian</button>
                   <button class="peng-fchip${_poFilter === 'closed' ? ' on' : ''}" onclick="setPoFilter('closed')">Selesai</button>
                   <button class="peng-fchip${_poFilter === 'voided' ? ' on' : ''}" onclick="setPoFilter('voided')">Dibatalkan</button>`
                : `<button class="peng-fchip${_hutangFilter === 'all' ? ' on' : ''}" onclick="setHutangFilter('all')">Semua</button>
                   <button class="peng-fchip${_hutangFilter === 'unpaid' ? ' on' : ''}" onclick="setHutangFilter('unpaid')">Belum Lunas</button>
                   <button class="peng-fchip${_hutangFilter === 'partial' ? ' on' : ''}" onclick="setHutangFilter('partial')">Sebagian</button>
                   <button class="peng-fchip${_hutangFilter === 'paid' ? ' on' : ''}" onclick="setHutangFilter('paid')">Lunas</button>`;
            }

            if (isPo) rPengadaan();
            else rHutang();
          }

          function setPoFilter(f) {
            _poFilter = f;
            const chipsEl = document.getElementById('peng-status-chips');
            if (chipsEl) {
              chipsEl.querySelectorAll('.peng-fchip').forEach(b => {
                b.classList.toggle('on', b.getAttribute('onclick')?.includes(`'${f}'`));
              });
            }
            rPengadaan();
          }

          function rPengSummary() {
            const el = document.getElementById('peng-summary');
            if (!el) return;
            // PO void tidak dihitung di summary (sudah dibatalkan)
            const activePO = PURCHASES.filter(p => p.status !== 'voided');
            const totalPO = activePO.length;
            const nilaiPO = activePO.reduce((s, p) => s + Number(p.total_amount || 0), 0);
            const hutangAktif = HUTANG.filter(h => h.status !== 'paid').reduce((s, h) => s + Number(h.remaining_amount || 0), 0);
            const hutangLunasRows = HUTANG.filter(h => h.status === 'paid');
            const hutangLunas = hutangLunasRows.reduce((s, h) => s + Number(h.total_amount || 0), 0);

            const chips = [];
            // Total PO — selalu
            chips.push(`<div class="peng-sum-chip">
                <div class="peng-sum-icon" style="background:var(--info-dim)">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--info)" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>
                </div>
                <div>
                  <div class="peng-sum-label">Total PO</div>
                  <div class="peng-sum-val">${totalPO.toLocaleString('id-ID',{minimumFractionDigits:0,maximumFractionDigits:0})}</div>
                  <div class="peng-sum-sub">terkumpul</div>
                </div>
              </div>`);
            // Nilai PO — selalu
            chips.push(`<div class="peng-sum-chip">
                <div class="peng-sum-icon" style="background:rgba(148,163,184,.1)">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>
                </div>
                <div>
                  <div class="peng-sum-label">Nilai PO</div>
                  <div class="peng-sum-val u-t12">${idrK(nilaiPO)}</div>
                  <div class="peng-sum-sub">total pembelian</div>
                </div>
              </div>`);
            // Hutang Aktif — hanya kalau ada
            if (hutangAktif > 0) {
              chips.push(`<div class="peng-sum-chip">
                <div class="peng-sum-icon" style="background:var(--warning-dim)">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
                </div>
                <div>
                  <div class="peng-sum-label">Hutang Aktif</div>
                  <div class="peng-sum-val" style="font-size:12px;color:var(--warning)">${idrK(hutangAktif)}</div>
                  <div class="peng-sum-sub">belum lunas</div>
                </div>
              </div>`);
            }
            // Total Lunas — hanya kalau ada
            if (hutangLunas > 0) {
              chips.push(`<div class="peng-sum-chip">
                <div class="peng-sum-icon" style="background:var(--success-dim)">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--success-bright)" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>
                </div>
                <div>
                  <div class="peng-sum-label">Total Lunas</div>
                  <div class="peng-sum-val u-t12">${idrK(hutangLunas)}</div>
                  <div class="peng-sum-sub">${hutangLunasRows.length} hutang</div>
                </div>
              </div>`);
            }
            el.innerHTML = chips.join('');
          }

          function rPengadaan() {
            const q = (_poQ || '').toLowerCase();
            const monthVal = document.getElementById('peng-month')?.value || '';
            const list = PURCHASES.filter(p => {
              if (_poFilter !== 'all' && p.status !== _poFilter) return false;
              if (monthVal && (p.created_at || '').slice(0, 7) !== monthVal) return false;
              if (q) {
                const supNama = (p.suppliers?.nama || '').toLowerCase();
                return supNama.includes(q) || (p.catatan || '').toLowerCase().includes(q) || (p.nomor_purchase || '').toLowerCase().includes(q);
              }
              return true;
            });
            const poCountEl = document.getElementById('peng-po-count');
            if (poCountEl) poCountEl.textContent = PURCHASES.length;
            const rcEl = document.getElementById('po-row-count');
            if (rcEl) rcEl.innerHTML = `<span>${list.length} purchase order</span><span class="u-text2 u-fw600">${pengMonthLabel(monthVal)}</span>`;

            const body = document.getElementById('po-body');
            if (!body) return;
            if (!list.length) {
              body.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text3)">Belum ada Purchase Order.</div>';
              body.classList.remove('has-mcards');
              rPengSummary();
              return;
            }

            const copyIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>`;
            const dotsIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th style="width:34px;text-align:center">#</th><th>No. PO</th><th>Kategori</th><th>Supplier / Vendor</th><th>Tipe</th><th class="tdr">Total</th><th>Status</th><th>Tanggal</th><th style="width:80px;text-align:center">Aksi</th>
      </tr></thead><tbody>${list.map((p, i) => {
              const st = PO_STATUS[p.status] || PO_STATUS.draft;
              const kat = PO_KATEGORI[p.kategori] || PO_KATEGORI.bahan_baku;
              const sup = p.suppliers?.nama || '-';
              const dateVal = p.created_at ? new Date(p.created_at) : null;
              const tgl = dateVal && !Number.isNaN(dateVal.getTime()) ? dateVal.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
              const total = p.total_amount != null ? 'Rp ' + Number(p.total_amount).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}) : '-';
              const poNomor = p.nomor_purchase || '-';
              const poArg = esc(JSON.stringify(poNomor));
              const tipeBadge = p.tipe === 'cash'
                ? `<span class="badge peng-tipe-cash" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px">Cash</span>`
                : `<span class="badge peng-tipe-kredit" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px">Kredit</span>`;
              const katBadge = `<span class="badge" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px;color:${kat.color};background:${kat.bg}">${kat.label}</span>`;
              return `<tr class="u-pointer" onclick="openPODetail('${p.id}')">
          <td class="u-t10 u-text3 u-tc">${i + 1}</td>
          <td class="u-fw700 u-accent u-nowrap u-t11">${esc(poNomor)}</td>
          <td>${katBadge}</td>
          <td class="u-fw600">
            <div>${esc(sup)}</div>
            ${p.order_id ? `<div class="u-t10 u-accent" title="Tertaut ke Order">SPK #${esc(p.order_id.slice(0,8))}</div>` : ''}
          </td>
          <td>${tipeBadge}</td>
          <td class="tdr">${total}</td>
          <td><span style="font-size:9px;font-weight:700;padding:3px 9px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></td>
          <td class="u-text3 u-nowrap">${tgl}</td>
          <td class="u-tc">
            <div style="display:flex;gap:4px;align-items:center;justify-content:center">
              <button class="btn-icon" style="width:20px;height:20px;opacity:.6" onclick="event.stopPropagation();copyToClipboard(${poArg})" title="Copy nomor PO">${copyIcon}</button>
              <button class="dot-btn" style="width:24px;height:24px" onclick="event.stopPropagation();openPoCtx(event,'${p.id}')">${dotsIcon}</button>
            </div>
          </td>
        </tr>`;
            }).join('')}</tbody></table></div>` +
            `<div class="mcard-list">${list.map((p) => {
              const st = PO_STATUS[p.status] || PO_STATUS.draft;
              const kat = PO_KATEGORI[p.kategori] || PO_KATEGORI.bahan_baku;
              const sup = p.suppliers?.nama || '-';
              const dateVal = p.created_at ? new Date(p.created_at) : null;
              const tgl = dateVal && !Number.isNaN(dateVal.getTime()) ? dateVal.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
              const total = p.total_amount != null ? 'Rp ' + Number(p.total_amount).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}) : '-';
              const poNomor = p.nomor_purchase || '-';
              const tipeBadge = p.tipe === 'cash'
                ? `<span class="badge peng-tipe-cash" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px">Cash</span>`
                : `<span class="badge peng-tipe-kredit" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px">Kredit</span>`;
              const katBadge = `<span class="badge" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px;color:${kat.color};background:${kat.bg}">${kat.label}</span>`;
              return `<div class="mcard" style="--mcard-accent:${st.color}" onclick="openPODetail('${p.id}')">
                <div class="mcard-row1">
                  <div class="mcard-cust">${esc(sup)}<span class="mcard-ono">${esc(poNomor)}</span></div>
                  <span style="font-size:9px;font-weight:700;padding:3px 9px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span>
                </div>
                <div class="mcard-kv"><span class="k">Kategori</span><span class="v">${katBadge}</span></div>
                <div class="mcard-kv"><span class="k">Tipe</span><span class="v">${tipeBadge}</span></div>
                <div class="mcard-kv"><span class="k">Tanggal</span><span class="v num">${tgl}</span></div>
                <div class="mcard-foot">
                  <div class="mcard-total">${total}<small>Total PO</small></div>
                  <span class="mcard-chev">&rsaquo;</span>
                </div></div>`;
            }).join('')}</div>`;
            body.classList.add('has-mcards');
            rPengSummary();
          }

          async function exportPengadaan() {
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
            const isHutang = _pengView === 'hutang';
            const rows = isHutang
              ? HUTANG.map(h => ({
                  'Supplier': h.suppliers?.nama || '',
                  'No. PO': PURCHASES.find(p => p.id === h.purchase_id)?.nomor_purchase || '',
                  'Status': HUTANG_STATUS[h.status]?.label || h.status || '',
                  'Total (Rp)': Number(h.total_amount || 0),
                  'Dibayar (Rp)': Number(h.paid_amount || 0),
                  'Sisa (Rp)': Number(h.remaining_amount || 0),
                  'Dibuat': (h.created_at || '').slice(0, 10),
                }))
              : PURCHASES.map(p => ({
                  'No. PO': p.nomor_purchase || '',
                  'Supplier': p.suppliers?.nama || '',
                  'Tipe': p.tipe || '',
                  'Status': PO_STATUS[p.status]?.label || p.status || '',
                  'Total (Rp)': Number(p.total_amount || 0),
                  'Faktur Supplier': p.nomor_faktur_supplier || '',
                  'Dibuat': (p.created_at || '').slice(0, 10),
                  'Catatan': p.catatan || '',
                }));
            if (!rows.length) return toast('Tidak ada data untuk export');
            const ws = XLSX.utils.json_to_sheet(rows);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, isHutang ? 'Hutang' : 'Purchase Order');
            const today = new Date().toISOString().slice(0, 10);
            XLSX.writeFile(wb, `pengadaan_${isHutang ? 'hutang' : 'po'}_${today}.xlsx`);
            toast('Export Pengadaan berhasil');
          }

          let _poCtxId = null;
          function openPoCtx(e, id) {
            e.stopPropagation();
            _poCtxId = id;
            const p = PURCHASES.find(x => x.id === id);
            if (!p) return;
            const menu = document.getElementById('ctx-menu');
            if (!menu) return;
            const editSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>';
            const delSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
            let items = `<div class="dot-menu-item" onclick="openPODetail('${id}');closeCtx()">${editSvg}Lihat Detail</div>`;
            if (p.status === 'draft') items += `<div class="dot-menu-item" onclick="openEditPO('${id}');closeCtx()">${editSvg}Edit</div><div class="dot-menu-item" onclick="confirmPO('${id}');closeCtx()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>Konfirmasi PO</div>`;
            if (['confirmed', 'partial'].includes(p.status)) items += `<div class="dot-menu-item" onclick="openGR('${id}');closeCtx()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>Terima Barang</div>`;
            if (p.status === 'confirmed') items += `<div class="dot-divider"></div><div class="dot-menu-item danger" onclick="voidPO('${id}');closeCtx()">${delSvg}Void PO</div>`;
            if (p.status === 'draft') items += `<div class="dot-divider"></div><div class="dot-menu-item danger" onclick="deletePO('${id}');closeCtx()">${delSvg}Hapus</div>`;
            menu.innerHTML = items;
            menu.classList.add('on');
            const btn = e.target.closest('.dot-btn');
            const r = btn.getBoundingClientRect();
            let left = r.right - 160, top = r.bottom + 4;
            if (left < 4) left = 4;
            if (top + 160 > window.innerHeight) top = r.top - 160;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
          }

          function openAddPO() {
            _poEditId = null;
            _poItems = [{ material_id: '', qty: '', unit_cost: '' }];
            _poQbOpen = false;
            _qbNeeds = [];
            document.getElementById('mo-po-title').textContent = 'Buat Purchase Order';
            csSetOptions('po-supplier-id', [{val:'', label:'— Pilih Supplier —'}, ...S.map(s => ({val:s.id, label:s.n}))], '');
            csSetVal('po-tipe', 'cash');
            document.getElementById('po-catatan').value = '';
            document.getElementById('po-faktur').value = '';
            renderPoItems();
            oModal('mo-po');
          }

          async function openQbPicker() {
            _qbNeeds = [];
            document.getElementById('po-qb-preview').innerHTML = '';
            const applyBtn = document.getElementById('mo-qb-apply-btn');
            if (applyBtn) applyBtn.style.display = 'none';

            try {
              const res = await api('GET', '/orders?order=created_at.desc&limit=500');
              const all = Array.isArray(res) ? res : (res?.data || []);
              _poActiveOrders = all.filter(o => !['cancelled', 'done'].includes(o.status));
            } catch { _poActiveOrders = []; }

            const opts = [
              { val: '', label: '— Cari order —' },
              ..._poActiveOrders.map(o => ({
                val: o.id,
                label: `${o.nomor_order || o.id.slice(0,8)} — ${o.customer_nama || '—'}`,
              })),
            ];
            csSetOptions('po-qb-order-id', opts, '');
            CSEL_ONCHANGE['po-qb-order-id'] = v => loadQbPreview(v);
            oModal('mo-qb-picker');
          }

          async function loadQbPreview(orderId) {
            const previewEl = document.getElementById('po-qb-preview');
            if (!orderId) { previewEl.innerHTML = ''; return; }
            previewEl.innerHTML = '<div style="padding:8px 0;font-size:12px;color:var(--text3)">Menghitung kebutuhan bahan baku...</div>';
            try {
              const needs = await api('GET', `/purchases/quick-buy-needs?order_id=${orderId}`);
              if (!Array.isArray(needs) || !needs.length) {
                previewEl.innerHTML = '<div style="padding:8px 0;font-size:12px;color:var(--text3)">Tidak ada bahan baku teridentifikasi untuk order ini.</div>';
                return;
              }
              const shortage = needs.filter(n => n.shortfall_qty > 0);
              const sufficient = needs.filter(n => n.shortfall_qty <= 0);
              const fq = n => {
                const v = Number(n) || 0;
                return v % 1 === 0 ? v.toLocaleString('id-ID') : v.toLocaleString('id-ID', { maximumFractionDigits: 3 });
              };

              // Group shortage by supplier (mat.supplier is text)
              const groupMap = new Map();
              for (const n of shortage) {
                const key = n.supplier_id || '';
                if (!groupMap.has(key)) groupMap.set(key, []);
                groupMap.get(key).push(n);
              }
              const groups = [...groupMap.entries()].sort((a, b) => {
                if (!a[0]) return 1;
                if (!b[0]) return -1;
                return a[0].localeCompare(b[0]);
              });

              const groupHtml = groups.map(([supplierName, items], gi) => {
                const supLabel = supplierName || 'Tanpa Supplier';
                const tableRows = items.map(n => `
                  <tr>
                    <td>${esc(n.nama)} <span class="u-text3">${n.unit || ''}</span></td>
                    <td class="tdr">${fq(n.required_qty)}</td>
                    <td class="tdr u-text3">${fq(n.stok_qty)}</td>
                    <td class="tdr" style="font-weight:700;color:var(--orange)">${fq(n.shortfall_qty)}</td>
                    <td class="tdr">${n.harga_beli ? 'Rp ' + Number(n.harga_beli).toLocaleString('id-ID') : '—'}</td>
                  </tr>`).join('');
                return `
                  <div style="margin-bottom:12px">
                    <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px">${esc(supLabel)}</div>
                    <div class="tw" style="margin-bottom:6px">
                      <table class="u-t11">
                        <thead><tr>
                          <th>Material</th>
                          <th class="tdr">Butuh</th>
                          <th class="tdr">Stok</th>
                          <th class="tdr">Perlu Beli</th>
                          <th class="tdr">Harga Beli</th>
                        </tr></thead>
                        <tbody>${tableRows}</tbody>
                      </table>
                    </div>
                    <button class="btn btn-acc u-w100 u-t12" onclick="applyQbItems(${gi})">
                      Terapkan ${items.length} item ke form PO
                    </button>
                  </div>`;
              }).join('');

              previewEl.innerHTML = `
                ${sufficient.length ? `<div style="font-size:11px;color:var(--text3);margin-bottom:8px">${sufficient.length} material stok cukup.</div>` : ''}
                ${shortage.length ? groupHtml : '<div style="padding:4px 0;font-size:12px;color:var(--green)">Stok semua material mencukupi — tidak perlu beli.</div>'}
              `;
              _qbNeeds = groups;
              const applyBtn = document.getElementById('mo-qb-apply-btn');
              if (applyBtn) applyBtn.style.display = 'none';
            } catch {
              previewEl.innerHTML = '<div style="padding:8px 0;font-size:12px;color:var(--err)">Gagal menghitung kebutuhan bahan baku.</div>';
            }
          }

          function applyQbItems(groupIdx) {
            if (!_qbNeeds || !_qbNeeds.length) return;
            const [supplierName, items] = _qbNeeds[groupIdx];
            _poItems = items.map(n => ({
              material_id: n.material_id,
              qty: String(n.shortfall_qty),
              unit_cost: String(n.harga_beli || ''),
            }));
            renderPoItems();
            // Pre-fill supplier jika nama cocok dengan master suppliers
            const sup = supplierName ? S.find(s => s.n === supplierName) : null;
            csSetOptions('po-supplier-id', [{ val: '', label: '— Pilih Supplier —' }, ...S.map(s => ({ val: s.id, label: s.n }))], sup ? sup.id : '');
            cModal('mo-qb-picker');
            oModal('mo-po');
          }

          // ── Tutup Stok Minus (restock berbasis stok_min, bukan order) ──
          let _restockNeeds = [];
          async function openRestockPicker() {
            const previewEl = document.getElementById('restock-preview');
            previewEl.innerHTML = '<div style="padding:8px 0;font-size:12px;color:var(--text3)">Mengambil daftar stok minus...</div>';
            oModal('mo-restock-picker');
            _restockNeeds = [];
            try {
              const needs = await api('GET', '/purchases/restock-needs');
              if (!Array.isArray(needs) || !needs.length) {
                previewEl.innerHTML = '<div style="padding:8px 0;font-size:12px;color:var(--green)">Semua stok aman — tidak ada yang perlu di-restock.</div>';
                return;
              }
              const fq = n => { const v = Number(n) || 0; return v % 1 === 0 ? v.toLocaleString('id-ID') : v.toLocaleString('id-ID', { maximumFractionDigits: 3 }); };

              // Group by supplier (mat.supplier text)
              const groupMap = new Map();
              for (const n of needs) {
                const key = n.supplier_id || '';
                if (!groupMap.has(key)) groupMap.set(key, []);
                groupMap.get(key).push(n);
              }
              const groups = [...groupMap.entries()].sort((a, b) => {
                if (!a[0]) return 1;
                if (!b[0]) return -1;
                return a[0].localeCompare(b[0]);
              });
              _restockNeeds = groups;

              previewEl.innerHTML = groups.map(([supplierName, items], gi) => {
                const rows = items.map((n, ri) => `
                  <tr>
                    <td>${esc(n.nama)} <span class="u-text3">${n.unit || ''}</span></td>
                    <td class="tdr" style="font-weight:700;color:${n.is_negative ? 'var(--err)' : 'var(--text3)'}">${fq(n.stok_qty)}</td>
                    <td class="tdr u-text3">${fq(n.stok_min)}</td>
                    <td class="tdr"><input type="number" step="any" min="0" value="${n.shortfall_qty}" id="rk-${gi}-${ri}" style="width:72px;text-align:right;padding:4px 6px;border:1px solid var(--border2);border-radius:6px;background:var(--surface);color:var(--text);font-size:12px"></td>
                    <td class="tdr">${n.harga_beli ? 'Rp ' + Number(n.harga_beli).toLocaleString('id-ID') : '—'}</td>
                  </tr>`).join('');
                return `
                  <div style="margin-bottom:12px">
                    <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:6px">${esc(supplierName || 'Tanpa Supplier')}</div>
                    <div class="tw" style="margin-bottom:6px">
                      <table class="u-t11">
                        <thead><tr>
                          <th>Material</th>
                          <th class="tdr">Stok</th>
                          <th class="tdr">Min</th>
                          <th class="tdr">Beli</th>
                          <th class="tdr">Harga</th>
                        </tr></thead>
                        <tbody>${rows}</tbody>
                      </table>
                    </div>
                    <button class="btn btn-acc u-w100 u-t12" onclick="applyRestockItems(${gi})">
                      Terapkan ${items.length} item ke form PO
                    </button>
                  </div>`;
              }).join('');
            } catch {
              previewEl.innerHTML = '<div style="padding:8px 0;font-size:12px;color:var(--err)">Gagal mengambil daftar stok minus.</div>';
            }
          }

          function applyRestockItems(groupIdx) {
            if (!_restockNeeds || !_restockNeeds.length) return;
            const [supplierName, items] = _restockNeeds[groupIdx];
            _poItems = items.map((n, ri) => {
              const inp = document.getElementById(`rk-${groupIdx}-${ri}`);
              const qty = inp ? (parseFloat(inp.value) || 0) : Number(n.shortfall_qty);
              return { material_id: n.material_id, qty: String(qty), unit_cost: String(n.harga_beli || '') };
            }).filter(it => Number(it.qty) > 0);
            if (!_poItems.length) { toast('Qty beli semua 0 — tidak ada yang ditambahkan', 'warn'); return; }
            renderPoItems();
            const sup = supplierName ? S.find(s => s.n === supplierName) : null;
            csSetOptions('po-supplier-id', [{ val: '', label: '— Pilih Supplier —' }, ...S.map(s => ({ val: s.id, label: s.n }))], sup ? sup.id : '');
            cModal('mo-restock-picker');
            oModal('mo-po');
          }

          async function initPoOrderSelector(currentOrderId = '') {
            try {
              const res = await api('GET', '/orders?order=created_at.desc&limit=200');
              const all = Array.isArray(res) ? res : (res?.data || []);
              const active = all.filter(o => !['cancelled', 'done'].includes(o.status));
              const opts = [
                { val: '', label: '— Pilih Order (Opsional) —' },
                ...active.map(o => ({
                  val: o.id,
                  label: `${o.nomor_order || o.id.slice(0,8)} — ${o.customer_nama || '—'}`,
                })),
              ];
              csSetOptions('po-order-id', opts, currentOrderId || '');
            } catch {
              csSetOptions('po-order-id', [{ val: '', label: '— Pilih Order —' }], '');
            }
          }

          const PO_KAT_HINTS = {
            bahan_baku: {
              title: 'Bahan Baku & Material',
              coa: 'COA 1-1300',
              color: 'var(--accent)',
              desc: 'Cocok untuk: Akrilik lembaran, pipa hollow, stainless, plat, ACP, LED modul, trafo. Masuk nilai aset persediaan stok workshop.',
            },
            bahan_penolong: {
              title: 'Bahan Penolong & Kimia',
              coa: 'COA 5-2003',
              color: '#a855f7',
              desc: 'Cocok untuk: Ferri Klorida (etsa), mata router / endmill CNC, WD-40, minyak singer, lem akrilik, solder, amplas, thinner/cat (Beban Penolong & Konsumabel Workshop).',
            },
            subkon: {
              title: 'Cetak Vendor / Subkon Luar',
              coa: 'COA 5-2004',
              color: '#f59e0b',
              desc: 'Cocok untuk: Cetak sticker vinyl/oracal, banner MMT, jasa cutting CNC luar, bending plat vendor (Dicatat sebagai Beban Subkon & wajib ditautkan ke SPK Order).',
            },
            perlengkapan: {
              title: 'Perlengkapan & Packing',
              coa: 'COA 5-3003',
              color: '#10b981',
              desc: 'Cocok untuk: Bubble wrap, plastik stretch film, kardus packing, lakban/isolasi, sarung tangan kain, spidol marker (Masuk Beban Perlengkapan & Packing).',
            },
          };

          function updatePoKategoriHint(kat) {
            const meta = PO_KAT_HINTS[kat] || PO_KAT_HINTS.bahan_baku;
            const hintEl = document.getElementById('po-kat-hint');
            const titleEl = document.getElementById('po-kat-hint-title');
            const coaEl = document.getElementById('po-kat-hint-coa');
            const descEl = document.getElementById('po-kat-hint-desc');
            if (hintEl) hintEl.style.borderLeftColor = meta.color;
            if (titleEl) {
              titleEl.textContent = meta.title;
              titleEl.style.color = meta.color;
            }
            if (coaEl) coaEl.textContent = meta.coa;
            if (descEl) descEl.textContent = meta.desc;
          }

          function openAddPO() {
            _poEditId = null;
            _poItems = [{ material_id: '', item_name: '', qty: '', unit_cost: '', mode: 'material' }];
            _poQbOpen = false;
            _qbNeeds = [];
            document.getElementById('mo-po-title').textContent = 'Buat Purchase Order';
            csSetVal('po-kategori', 'bahan_baku');
            updatePoKategoriHint('bahan_baku');
            const ordFld = document.getElementById('po-order-fld');
            if (ordFld) ordFld.style.display = 'none';
            csSetOptions('po-order-id', [{ val: '', label: '— Pilih Order —' }], '');
            csSetOptions('po-supplier-id', [{val:'', label:'— Pilih Supplier / Vendor —'}, ...S.map(s => ({val:s.id, label:s.n}))], '');
            csSetVal('po-tipe', 'cash');
            document.getElementById('po-catatan').value = '';
            document.getElementById('po-faktur').value = '';
            CSEL_ONCHANGE['po-kategori'] = (v) => {
              updatePoKategoriHint(v);
              const fld = document.getElementById('po-order-fld');
              if (fld) {
                if (v === 'subkon') {
                  fld.style.display = '';
                  initPoOrderSelector(csVal('po-order-id'));
                } else {
                  fld.style.display = 'none';
                  csSetVal('po-order-id', '');
                }
              }
              _poItems.forEach(it => {
                if (!it.material_id && !it.item_name) {
                  it.mode = v === 'bahan_baku' ? 'material' : 'custom';
                }
              });
              renderPoItems();
            };
            renderPoItems();
            oModal('mo-po');
          }

          function openEditPO(id) {
            const p = PURCHASES.find(x => x.id === id);
            if (!p) return;
            _poEditId = id;
            document.getElementById('mo-po-title').textContent = 'Edit Purchase Order';
            const kat = p.kategori || 'bahan_baku';
            csSetVal('po-kategori', kat);
            updatePoKategoriHint(kat);
            const ordFld = document.getElementById('po-order-fld');
            if (ordFld) {
              ordFld.style.display = kat === 'subkon' ? '' : 'none';
              if (kat === 'subkon') initPoOrderSelector(p.order_id || '');
            }
            csSetOptions('po-supplier-id', [{val:'', label:'— Pilih Supplier / Vendor —'}, ...S.map(s => ({val:s.id, label:s.n}))], p.supplier_id || '');
            csSetVal('po-tipe', p.tipe || 'cash');
            document.getElementById('po-catatan').value = p.catatan || '';
            document.getElementById('po-faktur').value = p.nomor_faktur_supplier || '';
            CSEL_ONCHANGE['po-kategori'] = (v) => {
              updatePoKategoriHint(v);
              const fld = document.getElementById('po-order-fld');
              if (fld) {
                if (v === 'subkon') {
                  fld.style.display = '';
                  initPoOrderSelector(csVal('po-order-id'));
                } else {
                  fld.style.display = 'none';
                  csSetVal('po-order-id', '');
                }
              }
              _poItems.forEach(it => {
                if (!it.material_id && !it.item_name) {
                  it.mode = v === 'bahan_baku' ? 'material' : 'custom';
                }
              });
              renderPoItems();
            };
            api('GET', `/purchases/${id}/items`).then(items => {
              _poItems = Array.isArray(items) && items.length
                ? items.map(i => ({
                    id: i.id,
                    material_id: i.material_id || '',
                    item_name: i.item_name || '',
                    qty: i.qty,
                    unit_cost: i.unit_cost,
                    mode: i.material_id ? 'material' : 'custom',
                  }))
                : [{ material_id: '', item_name: '', qty: '', unit_cost: '', mode: kat === 'bahan_baku' ? 'material' : 'custom' }];
              renderPoItems();
            });
            oModal('mo-po');
          }

          async function poPickMaterial(idx, val) {
            _poItems[idx].material_id = val;
            if (!val || _poItems[idx].unit_cost) return;
            const supplierId = csVal('po-supplier-id');
            let filled = false;
            if (supplierId) {
              try {
                const rows = await api('GET', `/materials/${val}/suppliers`);
                const match = Array.isArray(rows) ? rows.find(r => r.supplier_id === supplierId) : null;
                if (match && match.harga != null) { _poItems[idx].unit_cost = match.harga; filled = true; }
              } catch { /* fallback */ }
            }
            if (!filled) {
              const mat = M.find(m => m.id === val);
              if (mat?.h) { _poItems[idx].unit_cost = mat.h; filled = true; }
            }
            if (filled) renderPoItems();
          }

          function togglePoItemMode(idx) {
            const it = _poItems[idx];
            it.mode = it.mode === 'custom' ? 'material' : 'custom';
            if (it.mode === 'material') it.item_name = '';
            else it.material_id = '';
            renderPoItems();
          }

          function renderPoItems() {
            const kat = csVal('po-kategori') || 'bahan_baku';
            document.getElementById('po-items-wrap').innerHTML = _poItems.map((it, idx) => {
              const isCustom = it.mode === 'custom' || (!it.material_id && it.item_name) || (!it.material_id && kat !== 'bahan_baku' && it.mode !== 'material');
              const toggleBtn = `<button type="button" class="btn-icon po-mode-btn" onclick="togglePoItemMode(${idx})" title="${isCustom ? 'Ganti ke Material Katalog' : 'Ganti ke Ketik Bebas'}">
                ${isCustom ? 'Katalog' : 'Custom'}
              </button>`;

              let nameInputHtml = '';
              if (isCustom) {
                const ph = kat === 'bahan_penolong'
                  ? 'Nama kimia / penolong (cth: Ferri Klorida, Thinner)...'
                  : (kat === 'subkon' ? 'Nama cetak vendor (cth: Cetak Sticker Vinyl 500 pcs)...' : 'Nama barang / perlengkapan...');
                nameInputHtml = `<div class="po-flex-wrap">
                  <input type="text" class="inp u-t12 u-f1" placeholder="${ph}" value="${esc(it.item_name || '')}" oninput="_poItems[${idx}].item_name=this.value" />
                  ${toggleBtn}
                </div>`;
              } else {
                const matItems = [{val:'',label:'— Material Katalog —'}, ...M.filter(m => m.j !== 'jasa').map(m => ({val:m.id,label:esc(m.n)+(m.u?' ('+m.u+')':'')}))];
                const matCselHtml = _cselSearchHtml('po-mat-'+idx, matItems, it.material_id || '', 'font-size:12px', 'Cari material...');
                setTimeout(() => { CSEL_ONCHANGE['po-mat-'+idx] = v => poPickMaterial(idx, v); }, 0);
                nameInputHtml = `<div class="po-flex-wrap">
                  <div class="u-f1">${matCselHtml}</div>
                  ${toggleBtn}
                </div>`;
              }

              return `<div class="po-item-row">
                ${nameInputHtml}
                <input type="number" class="inp u-t12" placeholder="Qty" min="0.001" step="any" value="${it.qty || ''}" oninput="_poItems[${idx}].qty=this.value" />
                <input type="number" class="inp u-t12" placeholder="Harga Beli" min="0" step="1" value="${it.unit_cost || ''}" oninput="_poItems[${idx}].unit_cost=this.value" />
                <button type="button" class="btn-icon u-accent2" onclick="removePoItem(${idx})"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
              </div>`;
            }).join('');
            applyRpPrefixIn(document.getElementById('po-items-wrap'));
          }

          function addPoItem() {
            const kat = csVal('po-kategori') || 'bahan_baku';
            _poItems.push({ material_id: '', item_name: '', qty: '', unit_cost: '', mode: kat === 'bahan_baku' ? 'material' : 'custom' });
            renderPoItems();
          }

          function removePoItem(idx) {
            const kat = csVal('po-kategori') || 'bahan_baku';
            _poItems.splice(idx, 1);
            if (!_poItems.length) _poItems.push({ material_id: '', item_name: '', qty: '', unit_cost: '', mode: kat === 'bahan_baku' ? 'material' : 'custom' });
            renderPoItems();
          }

          async function savePO() {
            const supplier_id = csVal('po-supplier-id');
            const tipe = csVal('po-tipe') || 'cash';
            const kategori = csVal('po-kategori') || 'bahan_baku';
            const order_id = (kategori === 'subkon' ? csVal('po-order-id') : null) || null;
            const catatan = document.getElementById('po-catatan').value.trim() || null;
            const nomor_faktur_supplier = document.getElementById('po-faktur').value.trim() || null;

            if (!supplier_id) { toast('Pilih supplier / vendor dulu', 'error'); return; }

            const items = _poItems
              .filter(i => (i.material_id || (i.item_name && i.item_name.trim())) && Number(i.qty) > 0)
              .map(i => ({
                material_id: i.material_id || null,
                item_name: i.item_name ? i.item_name.trim() : null,
                qty: Number(i.qty),
                unit_cost: Number(i.unit_cost) || 0,
              }));

            if (!items.length) { toast('Minimal 1 item pengadaan yang valid', 'error'); return; }

            // Guard: jangan izinkan material jasa masuk ke PO jika pilih dari material
            const jasaItems = items.filter(i => {
              if (!i.material_id) return false;
              const mat = M.find(m => m.id === i.material_id);
              return mat?.j === 'jasa';
            });
            if (jasaItems.length) {
              const names = jasaItems.map(i => M.find(m => m.id === i.material_id)?.n || i.material_id).join(', ');
              toast(`Material jasa tidak bisa dibeli via PO: ${names}`, 'error');
              return;
            }

            const btn = document.getElementById('mo-po-btn');
            btn.disabled = true;
            try {
              if (_poEditId) {
                await api('PUT', `/purchases/${_poEditId}`, { supplier_id, tipe, kategori, order_id, catatan, nomor_faktur_supplier });
                const existing = await api('GET', `/purchases/${_poEditId}/items`);
                await Promise.all([
                  ...(existing || []).map(e => api('DELETE', `/purchases/${_poEditId}/items/${e.id}`)),
                ]);
                await Promise.all(items.map(i => api('POST', `/purchases/${_poEditId}/items`, i)));
              } else {
                await api('POST', '/purchases', { supplier_id, tipe, kategori, order_id, catatan, nomor_faktur_supplier, items });
              }
              cModal('mo-po');
              await loadPurchases();
              rPengadaan();
              toast(_poEditId ? 'PO diperbarui' : 'PO dibuat');
            } catch (e) {
              toast('Gagal simpan PO: ' + (e.message || ''), 'error');
            }
            btn.disabled = false;
          }

          let _confirmPoId = null;
          async function confirmPO(id) {
            const po = PURCHASES.find(p => p.id === id);
            if (po?.tipe === 'cash') {
              if (!ACCOUNTS.length) await loadAkun().catch(() => { });
              _confirmPoId = id;
              const nomor = po.nomor_purchase || '—';
              const total = po.total_amount ? ` — Rp ${Number(po.total_amount).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}` : '';
              document.getElementById('confirm-po-info').textContent = `PO ${nomor} (Cash)${total} — uang keluar dari akun mana?`;
              csSetOptions('confirm-po-account', [{val:'', label:'— Pilih akun —'}, ...ACCOUNTS.map(a => ({val:a.id, label:`${esc(a.nama)} (${a.tipe})`}))], '');
              oModal('mo-confirm-po');
              return;
            }
            try {
              await api('PUT', `/purchases/${id}`, { status: 'confirmed' });
              const p = PURCHASES.find(x => x.id === id);
              if (p) p.status = 'confirmed';
              rPengadaan();
              // Fix #3: refresh hutang setelah confirm kredit PO
              await loadHutang();
              rHutang();
              toast('PO dikonfirmasi');
            } catch { toast('Gagal konfirmasi', 'error'); }
          }
          async function doConfirmPO() {
            const accountId = csVal('confirm-po-account');
            if (!accountId) { toast('Pilih akun sumber dulu', 'warn'); return; }
            const btn = document.getElementById('confirm-po-btn');
            btn.disabled = true;
            try {
              await api('PUT', `/purchases/${_confirmPoId}`, { status: 'confirmed', account_id: accountId });
              cModal('mo-confirm-po');
              const p = PURCHASES.find(x => x.id === _confirmPoId);
              if (p) { p.status = 'confirmed'; rPengadaan(); }
              toast('PO dikonfirmasi');
            } catch { toast('Gagal konfirmasi PO', 'error'); }
            finally { btn.disabled = false; }
          }

          async function deletePO(id) {
            const p = PURCHASES.find(x => x.id === id);
            showConfirm('Hapus PO', `Hapus ${p?.nomor_purchase || 'PO ini'}? Tindakan tidak dapat dibatalkan.`, async () => {
              try {
                await api('DELETE', `/purchases/${id}`);
                PURCHASES = PURCHASES.filter(x => x.id !== id);
                rPengadaan();
                toast('PO dihapus');
              } catch (e) { toast(e.message || 'Gagal hapus', 'error'); }
            }, 'Hapus');
          }

          async function voidPO(id) {
            const p = PURCHASES.find(x => x.id === id);
            const nomor = p?.nomor_purchase || 'PO ini';
            showConfirm(
              'Void PO',
              `Void ${nomor}? PO cash akan membatalkan outflow pembelian. PO kredit akan membatalkan hutang dagang jika belum ada pembayaran. PO dengan penerimaan barang aktif harus void GR dulu.`,
              async () => {
                try {
                  await api('POST', `/purchases/${id}/void`, { reason: 'Dibatalkan dari UI Pengadaan' });
                  await Promise.all([loadPurchases(), loadHutang()]);
                  rPengadaan();
                  rHutang();
                  toast('PO di-void');
                  if (_poDetailId === id) openPODetail(id);
                } catch (e) {
                  toast(e.message || 'Gagal void PO', 'error');
                }
              },
              'Void PO'
            );
          }

          async function openPODetail(id) {
            _poDetailId = id;
            document.getElementById('mo-po-detail-body').innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3)"><span class="spinner" style="display:inline-block;margin-right:8px"></span>Memuat...</div>';
            document.getElementById('mo-po-detail-gr-btn').style.display = 'none';
            document.getElementById('mo-po-detail-void-btn').style.display = 'none';
            oModal('mo-po-detail');
            try {
              const [po, receipts] = await Promise.all([
                api('GET', `/purchases/${id}`),
                api('GET', `/purchases/${id}/receipts`),
              ]);
              const st = PO_STATUS[po.status] || PO_STATUS.draft;
              const kat = PO_KATEGORI[po.kategori] || PO_KATEGORI.bahan_baku;
              const sup = po.suppliers?.nama || '—';
              document.getElementById('mo-po-detail-title').textContent = `Detail PO — ${sup}`;
              const voidedAt = po.voided_at ? new Date(po.voided_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
              const voidInfoHtml = po.status === 'voided' ? `<div style="padding:10px 12px;border:1px solid rgba(232,41,58,.28);background:rgba(232,41,58,.08);color:var(--accent2);border-radius:var(--r-sm);font-size:12px;font-weight:600;margin-bottom:12px">PO dibatalkan${voidedAt ? ` pada ${voidedAt}` : ''}${po.void_reason ? `. Alasan: ${esc(po.void_reason)}` : ''}</div>` : '';
              const itemsHtml = (po.purchase_items || []).map(i => `<tr>
          <td>${esc(i.item_name || i.materials?.nama || '—')}</td>
          <td class="tdr">${i.qty} ${i.materials?.u || ''}</td>
          <td class="tdr">Rp ${Number(i.unit_cost || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</td>
          <td class="tdr">Rp ${(Number(i.qty) * Number(i.unit_cost || 0)).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</td>
        </tr>`).join('');
              // Fix #9: tampilkan tombol Void per receipt
              const receiptsHtml = (receipts || []).length ? (receipts || []).map(r => {
                const tgl = new Date(r.received_date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
                const receiptStatusHtml = r.status === 'voided' ? ' <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;color:var(--accent2);background:rgba(232,41,58,.12)">Void</span>' : '';
                const grVoidedAt = r.voided_at ? new Date(r.voided_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
                const riHtml = (r.goods_receipt_items || []).map(ri => `<div style="font-size:11px;color:var(--text2);margin-top:2px">• ${esc(ri.materials?.nama || '—')}: ${ri.qty_received} ${ri.materials?.u || ''}</div>`).join('');
                const canVoidReceipt = r.status === 'confirmed' && po.status !== 'voided';
                return `<div style="padding:8px;border:1px solid var(--border);border-radius: var(--r-sm);margin-bottom:6px;display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
              <div class="u-f1 u-min0">
                <div class="u-t12 u-fw600">${tgl}${r.catatan ? ' — ' + esc(r.catatan) : ''}${receiptStatusHtml}</div>
                ${riHtml}
                ${r.status === 'voided' ? `<div style="font-size:11px;color:var(--accent2);margin-top:4px">Dibatalkan${grVoidedAt ? ` pada ${grVoidedAt}` : ''}${r.void_reason ? `. Alasan: ${esc(r.void_reason)}` : ''}</div>` : ''}
              </div>
              ${canVoidReceipt ? `<button class="btn btn-ghost btn-sm" style="font-size:11px;color:var(--accent2);flex-shrink:0;padding:3px 10px" onclick="voidGR('${id}','${r.id}')">Void</button>` : ''}
            </div>`;
              }).join('') : '<div class="u-t12 u-text3">Belum ada penerimaan barang.</div>';
              document.getElementById('mo-po-detail-body').innerHTML = `
          <div style="display:flex;gap:12px;margin-bottom:12px;flex-wrap:wrap;align-items:center">
            <div class="u-t13 u-fw700 u-accent">${esc(po.nomor_purchase || '—')}</div>
            <div class="u-t12"><span class="u-text3">Kategori:</span> <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;color:${kat.color};background:${kat.bg}">${kat.label}</span></div>
            ${po.order_id ? `<div class="u-t12"><span class="u-text3">Order:</span> <strong>SPK #${esc(po.order_id.slice(0,8))}</strong></div>` : ''}
            <div class="u-t12"><span class="u-text3">Supplier:</span> <strong>${esc(sup)}</strong></div>
            <div class="u-t12"><span class="u-text3">Tipe:</span> ${po.tipe === 'cash' ? 'Cash' : 'Kredit'}</div>
            <div class="u-t12"><span class="u-text3">Status:</span> <span style="font-size:10px;font-weight:700;padding:2px 10px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></div>
            <div class="u-t12"><span class="u-text3">Total:</span> Rp ${Number(po.total_amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</div>
          </div>
          ${voidInfoHtml}
          <div style="font-weight:600;font-size:12px;margin-bottom:6px">Item Dipesan</div>
          <div class="tw" style="margin-bottom:16px"><table><thead><tr><th>Item Pengadaan</th><th class="tdr">Qty</th><th class="tdr">Harga Beli</th><th class="tdr">Subtotal</th></tr></thead><tbody>${itemsHtml}</tbody></table></div>
          <div style="font-weight:600;font-size:12px;margin-bottom:6px">Riwayat Penerimaan</div>
          ${receiptsHtml}`;
              if (['confirmed', 'partial'].includes(po.status)) document.getElementById('mo-po-detail-gr-btn').style.display = '';
              if (po.status === 'confirmed') document.getElementById('mo-po-detail-void-btn').style.display = '';
            } catch { document.getElementById('mo-po-detail-body').innerHTML = '<div style="text-align:center;padding:24px;color:var(--accent2)">Gagal memuat detail.</div>'; }
          }

          function openGRFromDetail() { cModal('mo-po-detail'); if (_poDetailId) openGR(_poDetailId); }

          // Fix #2 (frontend): Fetch receipts untuk hitung remaining qty per material
          async function openGR(id) {
            _poDetailId = id;
            document.getElementById('gr-date').value = new Date().toISOString().slice(0, 10);
            document.getElementById('gr-catatan').value = '';
            document.getElementById('gr-items-wrap').innerHTML = '<div style="text-align:center;padding:12px;color:var(--text3)">Memuat item...</div>';
            oModal('mo-gr');
            try {
              const [po, items, receipts] = await Promise.all([
                api('GET', `/purchases/${id}`),
                api('GET', `/purchases/${id}/items`),
                api('GET', `/purchases/${id}/receipts`),
              ]);
              // Hitung qty yang sudah diterima per material
              const receivedMap = {};
              (receipts || []).filter(r => r.status === 'confirmed').forEach(r => {
                (r.goods_receipt_items || []).forEach(ri => {
                  receivedMap[ri.material_id] = (receivedMap[ri.material_id] || 0) + Number(ri.qty_received);
                });
              });
              document.getElementById('mo-gr-title').textContent = `Terima Barang — ${po.nomor_purchase || '—'}`;
              const itemsHtml = (items || []).map((it, idx) => {
                const matNama = it.materials?.nama || '—';
                const unit = it.materials?.u || '';
                const alreadyReceived = receivedMap[it.material_id] || 0;
                const remaining = Math.max(0, Number(it.qty) - alreadyReceived);
                const isDone = remaining <= 0;
                return `<div style="display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--border);border-radius:6px;margin-bottom:6px${isDone ? ';opacity:0.5' : ''}">
            <input type="checkbox" class="gr-select" value="${idx}" style="width:18px;height:18px;cursor:pointer" ${isDone ? 'disabled' : ''} />
            <div class="u-f1 u-min0">
              <div class="u-t12 u-fw600">${esc(matNama)}</div>
              <div class="u-t11 u-text3">Pesan: ${it.qty} ${unit}${alreadyReceived > 0 ? ` · Sudah terima: ${alreadyReceived}` : ''} · <strong>Sisa: ${remaining}</strong></div>
            </div>
            <div style="display:flex;align-items:center;gap:4px;white-space:nowrap">
              <input type="number" class="gr-qty inp" value="${remaining}" step="any" min="0" max="${remaining}" data-remaining="${remaining}" data-nama="${esc(matNama)}" style="width:60px;padding:4px 6px;font-size:12px" ${isDone ? 'disabled' : ''} />
              <span style="font-size:12px;color:var(--text3);min-width:40px;text-align:center">${unit}</span>
              <input type="hidden" class="gr-mat-id" value="${it.material_id}"/>
            </div>
          </div>`;
              }).join('');
              const selectButtons = `<div style="margin-bottom:8px;display:flex;gap:4px">
          <button class="btn btn-sm btn-ghost" onclick="document.querySelectorAll('.gr-select:not([disabled])').forEach(cb => cb.checked=true)" style="font-size:11px">Pilih Semua</button>
          <button class="btn btn-sm btn-ghost" onclick="document.querySelectorAll('.gr-select').forEach(cb => cb.checked=false)" style="font-size:11px">Kosongkan</button>
        </div>`;
              document.getElementById('gr-items-wrap').innerHTML = selectButtons + itemsHtml;
            } catch { document.getElementById('gr-items-wrap').innerHTML = '<div class="u-accent2">Gagal memuat item.</div>'; }
          }

          async function saveGR() {
            const received_date = document.getElementById('gr-date').value;
            const catatan = document.getElementById('gr-catatan').value.trim() || null;
            const selectedCheckboxes = document.querySelectorAll('.gr-select:checked');
            if (!selectedCheckboxes.length) { toast('Pilih minimal 1 item', 'error'); return; }
            const items = [];
            let overReceiptError = null;
            selectedCheckboxes.forEach(cb => {
              const idx = parseInt(cb.value);
              const qtyInput = document.querySelectorAll('.gr-qty')[idx];
              const matIdInput = document.querySelectorAll('.gr-mat-id')[idx];
              const qty = parseFloat(qtyInput.value);
              // Fix #2: validasi terhadap remaining, bukan ordered
              const remaining = parseFloat(qtyInput.dataset.remaining) || 0;
              if (qty > remaining) {
                overReceiptError = `${qtyInput.dataset.nama || 'Item'}: qty (${qty}) melebihi sisa pesanan (${remaining})`;
              }
              if (qty > 0 && matIdInput) items.push({ material_id: matIdInput.value, qty_received: qty });
            });
            if (!items.length) { toast('Isi qty minimal 1 item yang dipilih', 'error'); return; }
            if (overReceiptError) { toast(overReceiptError, 'error'); return; }
            const btn = document.getElementById('mo-gr-btn');
            btn.disabled = true;
            try {
              await api('POST', `/purchases/${_poDetailId}/receipts`, { received_date, catatan, items });
              cModal('mo-gr');
              await Promise.all([loadPurchases(), loadAll()]);
              rPengadaan();
              rDB();
              toast(`${items.length} item diterima, stok diperbarui`);
              // Fix #10: reopen detail PO setelah GR berhasil
              if (_poDetailId) openPODetail(_poDetailId);
            } catch (e) { toast(e.message || 'Gagal simpan', 'error'); }
            btn.disabled = false;
          }
