          // ══════════════════════════════════════════════════════════════
          // MODUL PENJUALAN — DAFTAR ORDER & WORKFLOW
          // ══════════════════════════════════════════════════════════════

          const ORD_ST = window.AppWorkflow?.ORDER_STATUS_META || {
            draft: { label: 'Draft', color: 'var(--text3)', bg: 'color-mix(in srgb, var(--text) 7%, transparent)' },
            negotiation: { label: 'Negosiasi', color: '#eab308', bg: 'rgba(234,179,8,.13)' },
            confirmed: { label: 'Dikonfirmasi', color: 'var(--info)', bg: 'var(--info-dim)' },
            design_in_progress: { label: 'Sedang Didesain', color: '#a78bfa', bg: 'rgba(167,139,250,.13)' },
            design_review: { label: 'Menunggu Approval', color: 'var(--warning)', bg: 'rgba(245,158,11,.13)' },
            revision_requested: { label: 'Revisi', color: 'var(--warning)', bg: 'rgba(251,146,60,.13)' },
            design_approved: { label: 'Desain Disetujui', color: 'var(--success-bright)', bg: 'rgba(52,211,153,.13)' },
            ready_for_production: { label: 'Terkirim ke Produksi', color: 'var(--success)', bg: 'var(--success-dim)' },
            in_production: { label: 'Produksi', color: 'var(--warning)', bg: 'rgba(245,158,11,.13)' },
            production_done: { label: 'Produksi Selesai', color: 'var(--info)', bg: 'var(--info-dim)' },
            handover_pending: { label: 'Menunggu Finalisasi', color: '#14b8a6', bg: 'rgba(20,184,166,.13)' },
            picked_up: { label: 'Diambil Customer', color: '#10b981', bg: 'rgba(16,185,129,.13)' },
            installation_scheduled: { label: 'Jadwal Pemasangan', color: '#38bdf8', bg: 'rgba(56,189,248,.13)' },
            installation_done: { label: 'Pemasangan Selesai', color: '#22c55e', bg: 'rgba(34,197,94,.13)' },
            done: { label: 'Selesai', color: 'var(--success-bright)', bg: 'rgba(52,211,153,.13)' },
            cancelled: { label: 'Dibatalkan', color: 'var(--accent2)', bg: 'rgba(232,41,58,.13)' },
          };

          const ORD_NEXT_MAP = window.AppWorkflow?.ORDER_NEXT_MAP || {
            cs: {
              draft:                  { label: 'Konfirmasi Order',    next: 'confirmed' },
              negotiation:            { label: 'Konfirmasi Order',    next: 'confirmed' },
              design_review:          { label: 'Setujui Desain',      next: 'design_approved' },
              production_done:        { label: 'Mulai Finalisasi',    next: 'handover_pending' },
              handover_pending:       { label: 'Diambil Customer',    next: 'picked_up' },
              installation_scheduled: { label: 'Pemasangan Selesai',  next: 'installation_done' },
              picked_up:              { label: 'Tutup Order',         next: 'done' },
              installation_done:      { label: 'Tutup Order',         next: 'done' },
            },
            cs_direct: {
              draft:                  { label: 'Konfirmasi Order',    next: 'confirmed' },
              negotiation:            { label: 'Konfirmasi Order',    next: 'confirmed' },
              design_review:          { label: 'Setujui Desain',      next: 'design_approved' },
              production_done:        { label: 'Mulai Finalisasi',    next: 'handover_pending' },
              handover_pending:       { label: 'Diambil Customer',    next: 'picked_up' },
              installation_scheduled: { label: 'Pemasangan Selesai',  next: 'installation_done' },
              picked_up:              { label: 'Tutup Order',         next: 'done' },
              installation_done:      { label: 'Tutup Order',         next: 'done' },
            },
            design: {
              confirmed:          { label: 'Mulai Desain',            next: 'design_in_progress' },
              revision_requested: { label: 'Mulai Revisi',            next: 'design_in_progress' },
              design_in_progress: { label: 'Selesai Desain',          next: 'design_review' },
              design_approved:    { label: 'Kirim File ke Produksi',  next: 'ready_for_production' },
            },
            production: {
              ready_for_production: { label: 'Mulai Produksi',    next: 'in_production' },
              in_production:        { label: 'Selesai Produksi',  next: 'production_done' },
            },
            admin: {
              draft:                  { label: 'Konfirmasi Order',      next: 'confirmed' },
              negotiation:            { label: 'Konfirmasi Order',      next: 'confirmed' },
              confirmed:              { label: 'Mulai Desain',          next: 'design_in_progress' },
              design_in_progress:     { label: 'Selesai Desain',        next: 'design_review' },
              revision_requested:     { label: 'Mulai Revisi',          next: 'design_in_progress' },
              design_review:          { label: 'Setujui Desain',        next: 'design_approved' },
              design_approved:        { label: 'Kirim File ke Produksi',next: 'ready_for_production' },
              ready_for_production:   { label: 'Mulai Produksi',        next: 'in_production' },
              in_production:          { label: 'Selesai Produksi',      next: 'production_done' },
              production_done:        { label: 'Mulai Finalisasi',      next: 'handover_pending' },
              handover_pending:       { label: 'Diambil Customer',      next: 'picked_up' },
              installation_scheduled: { label: 'Pemasangan Selesai',    next: 'installation_done' },
              picked_up:              { label: 'Tutup Order',           next: 'done' },
              installation_done:      { label: 'Tutup Order',           next: 'done' },
            },
          };

          const CAN_CANCEL = ['draft', 'negotiation', 'confirmed', 'design_in_progress', 'design_review', 'revision_requested', 'design_approved', 'ready_for_production', 'in_production'];

          function ordBadge(s) {
            const t = ORD_ST[s] || ORD_ST.draft;
            return `<span class="ord-sbadge" style="color:${t.color};background:${t.bg}">${t.label}</span>`;
          }

          function paymentBadge(paid, total) {
            if (paid == null || total == null || total === 0) {
              return `<span class="ord-sbadge" style="color:var(--text3);background:rgba(74,74,94,.3)">Belum Bayar</span>`;
            }
            if (paid >= total) {
              return `<span class="ord-sbadge" style="color:var(--success-bright);background:rgba(52,211,153,.12)">Lunas</span>`;
            }
            return `<span class="ord-sbadge" style="color:#fbbf24;background:rgba(251,191,36,.12)">DP</span>`;
          }

          function _updOrdTotal() {
            const sub = _ojItems.reduce((a, it) => a + it.qty * it.harga_satuan, 0);
            const flat = Number(_oj.diskon_flat) || 0;
            const pct = _oj.diskon || 0;
            _oj._total = flat > 0 ? Math.max(0, sub - flat) : sub * (1 - pct / 100);
            const i = ORDERS.findIndex((o) => o.id === _oj.id);
            if (i >= 0) ORDERS[i]._total = _oj._total;
            const ri = _ordRows.findIndex((o) => o.id === _oj.id);
            if (ri >= 0) _ordRows[ri]._total = _oj._total;
          }

          function ordPeriodToDates(period) {
            if (period === 'custom') {
              return { from: _ordPeriodFrom || null, to: _ordPeriodTo || null };
            }
            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            if (period === 'bulan_ini') {
              return { from: fmt(new Date(now.getFullYear(), now.getMonth(), 1)), to: fmt(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
            }
            if (period === 'bulan_lalu') {
              return { from: fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: fmt(new Date(now.getFullYear(), now.getMonth(), 0)) };
            }
            if (period === '30d') {
              const from = new Date(now.getTime() - 30 * 86400000);
              return { from: fmt(from), to: fmt(now) };
            }
            return { from: null, to: null };
          }

          function mergeOrdCache(rows) {
            (rows || []).forEach(row => {
              const i = ORDERS.findIndex(o => o.id === row.id);
              if (i >= 0) ORDERS[i] = { ...ORDERS[i], ...row };
              else ORDERS.push(row);
            });
            setState('ORDERS', ORDERS);
          }

          function syncOrdRowPatch(orderId, patch) {
            const ri = _ordRows.findIndex(o => o.id === orderId);
            if (ri >= 0) _ordRows[ri] = { ..._ordRows[ri], ...patch };
            const oi = ORDERS.findIndex(o => o.id === orderId);
            if (oi >= 0) ORDERS[oi] = { ...ORDERS[oi], ...patch };
          }

          function _ordSkeletonHtml(rows = 8) {
            const tds = [
              'width:20px', 'width:70px', 'width:110px', 'width:60px',
              'width:60px', 'width:70px', 'width:80px', 'width:70px;margin-left:auto', 'width:24px',
            ];
            const tr = `<tr>${tds.map(w => `<td><span class="sk sk-text sk-sm" style="${w}"></span></td>`).join('')}</tr>`;
            return `<div class="tw"><table><thead><tr>
              <th class="u-w30 u-tc">#</th>
              <th>Nomor Order</th><th>Pelanggan</th><th>Tipe</th><th>Deadline</th>
              <th>Status</th><th>Pembayaran</th><th class="tdr">Total</th><th class="u-w28"></th>
            </tr></thead><tbody>${tr.repeat(rows)}</tbody></table></div>`;
          }

          function rOrdDeadline(o, today) {
            if (!o.deadline) return '<span class="u-text3 u-italic">-</span>';
            const dateText = new Date(o.deadline).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
            const timeText = String(o.deadline_time || '').slice(0, 5);
            const timeHtml = timeText ? `<span class="u-mono u-t10 u-text3">${esc(timeText)}</span>` : '';

            if (o.status === 'done' || o.status === 'cancelled') {
              return `<div class="ord-dl-cell"><span class="u-text3">${dateText}</span>${timeHtml}</div>`;
            }

            const dlDay = new Date(o.deadline + 'T00:00:00'); dlDay.setHours(0, 0, 0, 0);
            const diff = Math.floor((dlDay - today) / 86400000);

            let isLewat;
            if (timeText) {
              const [h, m] = timeText.split(':').map(Number);
              const dlFull = new Date(o.deadline + 'T00:00:00');
              dlFull.setHours(h || 0, m || 0, 0, 0);
              isLewat = dlFull < new Date();
            } else {
              isLewat = diff < 0;
            }

            if (isLewat) {
              return `<div class="ord-dl-cell"><span class="ord-dl-dot" style="background:var(--danger-soft)"></span><span class="u-danger">${dateText}</span>${timeHtml}<span class="ord-dl-tag" style="color:var(--danger-soft);background:rgba(248,113,113,.13);border:1px solid rgba(248,113,113,.25)">LEWAT</span></div>`;
            }
            if (diff <= 2) {
              return `<div class="ord-dl-cell"><span class="ord-dl-dot" style="background:var(--warning)"></span><span class="u-warning">${dateText}</span>${timeHtml}<span class="ord-dl-tag" style="color:var(--warning);background:rgba(251,146,60,.13);border:1px solid rgba(251,146,60,.25)">DEKAT</span></div>`;
            }
            return `<div class="ord-dl-cell"><span class="u-text3">${dateText}</span>${timeHtml}</div>`;
          }

          function rOrdPayment(o) {
            const total = Number(o._total) || 0;
            const paid = Number(o._paid) || 0;
            const pct = total > 0 ? Math.min(100, Math.round(paid / total * 100)) : 0;
            const label = pct >= 100 ? 'Lunas' : pct === 0 ? 'Belum Bayar' : `DP ${pct}%`;
            const color = pct >= 100 ? 'var(--success-bright)' : pct === 0 ? 'var(--danger-soft)' : 'var(--info)';
            return `<div class="ord-pay-wrap"><div class="ord-pay-label" style="color:${color}">${label}</div><div class="ord-pay-bar"><div class="ord-pay-fill" style="width:${pct}%;background:${color}"></div></div></div>`;
          }

          function rOrd() {
            const el = document.getElementById('ord-list');
            if (!el) return;
            const list = _ordRows.length ? _ordRows : [];
            if (!list.length) {
              el.innerHTML = `<div class="empty u-p32 u-tc"><p class="u-t12 u-text3">${_ordQ ? 'Tidak ada hasil pencarian order' : 'Tidak ada order pada tab ini'}</p></div>`;
              el.classList.remove('has-mcards');
              rOrdRowCount(0);
              return;
            }

            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const copyIcon = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>`;
            const tipeMeta = {
              design_prod: { label: 'Produksi', color: '#a78bfa', bg: 'rgba(167,139,250,.15)' },
              direct: { label: 'Direct', color: '#34d399', bg: 'rgba(52,211,153,.13)' },
            };

            // 1. Desktop Table
            const tableHtml = `
              <div class="tw">
                <table>
                  <thead>
                    <tr>
                      <th class="u-w30 u-tc">#</th>
                      <th>Nomor Order</th>
                      <th>Pelanggan</th>
                      <th>Tipe</th>
                      <th>Deadline</th>
                      <th>Status</th>
                      <th>Pembayaran</th>
                      <th class="tdr">Total</th>
                      <th class="u-w28 u-tc"></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list.map((o, i) => {
                      const offset = (_ordPage - 1) * ORD_PER_PAGE;
                      const tp = tipeMeta[o.order_type] || { label: o.order_type || '-', color: '#6b7280', bg: 'rgba(107,114,128,.13)' };
                      const overdueBadge = _ordOverdueSet.has(o.id) ? ' <span class="ord-dl-tag" style="color:var(--danger);background:rgba(220,38,38,.12);border:1px solid rgba(220,38,38,.25)">OVERDUE</span>' : '';
                      return `
                        <tr onclick="openOrd('${o.id}')" class="u-pointer">
                          <td class="u-t10 u-text3 u-tc">${offset + i + 1}</td>
                          <td class="u-fw700 u-accent u-nowrap u-t11">${esc(o.nomor_order)}</td>
                          <td class="u-truncate u-fw500" style="max-width:180px">${o.customer_nama ? esc(o.customer_nama) : '<span class="u-text3 u-italic">Walk-in</span>'}</td>
                          <td><span class="ord-tipe-badge" style="color:${tp.color};background:${tp.bg}">${tp.label}</span></td>
                          <td>${rOrdDeadline(o, today)}</td>
                          <td class="u-nowrap">${ordBadge(o.status)}${overdueBadge}</td>
                          <td>${rOrdPayment(o)}</td>
                          <td class="tdr u-fw700 u-nowrap">${o._total != null ? idr(o._total) : '-'}</td>
                          <td class="u-tc">
                            <button class="btn-icon u-w24 u-h24" style="opacity:.6" onclick="event.stopPropagation();copyToClipboard('${esc(o.nomor_order)}')" title="Copy nomor order">${copyIcon}</button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `;

            // 2. Mobile Cards
            const mcardsHtml = `
              <div class="mcard-list">
                ${list.map((o) => {
                  const overdueTag = _ordOverdueSet.has(o.id) ? ' <span class="ord-dl-tag" style="color:var(--danger);background:rgba(220,38,38,.12);border:1px solid rgba(220,38,38,.25)">OVERDUE</span>' : '';
                  const stMeta = window.AppWorkflow?.ORDER_STATUS_META?.[o.status] || {};
                  const accentColor = stMeta.color || 'var(--border2)';
                  const deadlineStr = o.deadline ? new Date(o.deadline).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : null;
                  const isOverdue = _ordOverdueSet.has(o.id);
                  return `
                    <div class="mcard" style="--mcard-accent:${accentColor}" onclick="openOrd('${o.id}')">
                      <div class="mcard-row1">
                        <div class="mcard-cust">${esc(o.customer_nama || 'Walk-in')}<span class="mcard-ono">${esc(o.nomor_order)}</span></div>
                        ${ordBadge(o.status)}${overdueTag}
                      </div>
                      <div class="mcard-kv"><span class="k">Tipe</span><span class="v">${o.order_type === 'direct' ? 'Direct' : 'Produksi'}</span></div>
                      ${deadlineStr ? `<div class="mcard-kv"><span class="k">Deadline</span><span class="v ${isOverdue ? 'u-danger u-fw700' : ''}">${deadlineStr}</span></div>` : ''}
                      <div class="mcard-kv"><span class="k">Bayar</span><span class="v">${paymentBadge(o._paid, o._total)}</span></div>
                      <div class="mcard-foot">
                        <div class="mcard-total">${o._total != null ? idr(o._total) : '&mdash;'}<small>Total order</small></div>
                        <span class="mcard-chev">&rsaquo;</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `;

            el.innerHTML = tableHtml + mcardsHtml;
            el.classList.add('has-mcards');
            rOrdRowCount(list.length);
          }

          function rOrdSummary() {
            const el = document.getElementById('ord-summary');
            if (!el) return;
            const _piutangSkip = new Set(['cancelled', 'draft', 'negotiation']);
            const piutang = _ordRows.reduce((s, o) => _piutangSkip.has(o.status) ? s : s + Math.max(0, (Number(o._total) || 0) - (Number(o._paid) || 0)), 0);
            const aktif = _ordCounts.aktif ?? 0;
            const done  = _ordCounts.done  ?? 0;
            const _stc = (window.stColor || ((n, fb) => fb));
            const allChips = [
              { label: 'Total Hasil',      val: _ordTotal || _ordRows.length, color: _stc('--st-blue','#4fa3e0'), always: true,  icon: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/>' },
              { label: 'Sedang Berjalan',  val: aktif,                        color: _stc('--st-orange','#fb923c'), always: false, icon: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>' },
              { label: 'Piutang Halaman',  val: idrK(piutang),                color: _stc('--st-red','#f87171'), always: false, rawNum: piutang, icon: '<line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>' },
              { label: 'Selesai',          val: done,                         color: _stc('--st-green','#34d399'), always: false, icon: '<path d="M20 6 9 17l-5-5"/>' },
            ];
            const chips = allChips.filter(c => c.always || (c.rawNum !== undefined ? c.rawNum > 0 : (typeof c.val === 'number' ? c.val > 0 : true)));
            el.innerHTML = chips.map(c => `
              <div class="ord-sum-chip">
                <div class="ord-sum-icon" style="background:${c.color}22">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${c.color}" stroke-width="2">${c.icon}</svg>
                </div>
                <div class="u-min0">
                  <div class="ord-sum-label">${c.label}</div>
                  <div class="ord-sum-val">${typeof c.val === 'number' ? c.val.toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}) : c.val}</div>
                </div>
              </div>`).join('');
          }

          function rOrdTabCounts() {
            ['aktif','draft','negotiation','confirmed','design','produksi','serah','done','cancelled','all'].forEach(k => {
              const el = document.getElementById(`otc-${k}`);
              if (el) el.textContent = _ordCounts[k] == null ? '' : String(_ordCounts[k]);
            });
          }

          function rOrdRowCount(shown) {
            const txt = document.getElementById('ord-row-count-txt');
            const tag = document.getElementById('ord-overdue-tag');
            if (txt) {
              const start = _ordTotal > 0 ? ((_ordPage - 1) * ORD_PER_PAGE + 1) : 0;
              const end = Math.min(_ordPage * ORD_PER_PAGE, _ordTotal);
              txt.textContent = _ordTotal > 0 ? `Menampilkan ${start}-${end} dari ${_ordTotal} order` : `${shown} order`;
            }
            if (tag) {
              const overdueCount = _ordRows.filter(o => _ordOverdueSet.has(o.id)).length;
              tag.style.display = overdueCount ? 'inline-flex' : 'none';
              tag.textContent = `${overdueCount} deadline terlewat`;
            }
          }

          function rOrdPagination() {
            const el = document.getElementById('ord-pagination');
            if (!el) return;
            const totalPages = Math.max(1, Math.ceil((_ordTotal || 0) / ORD_PER_PAGE));
            if (totalPages <= 1) { el.innerHTML = ''; return; }
            const pages = [];
            if (totalPages <= 7) {
              for (let i = 1; i <= totalPages; i++) pages.push(i);
            } else {
              pages.push(1);
              if (_ordPage > 3) pages.push('...');
              for (let i = Math.max(2, _ordPage - 1); i <= Math.min(totalPages - 1, _ordPage + 1); i++) pages.push(i);
              if (_ordPage < totalPages - 2) pages.push('...');
              pages.push(totalPages);
            }
            el.innerHTML = `
              <span class="u-t11 u-text3">Halaman ${_ordPage} dari ${totalPages}</span>
              <div class="u-flex u-ac u-g4">
                <button class="ord-pag-btn" ${_ordPage <= 1 ? 'disabled' : ''} onclick="goOrdPage(${_ordPage - 1})">Prev</button>
                ${pages.map(p => p === '...'
                  ? `<span class="u-t11 u-text3 u-ph4">...</span>`
                  : `<button class="ord-pag-btn${p === _ordPage ? ' on' : ''}" onclick="goOrdPage(${p})">${p}</button>`
                ).join('')}
                <button class="ord-pag-btn" ${_ordPage >= totalPages ? 'disabled' : ''} onclick="goOrdPage(${_ordPage + 1})">Next</button>
              </div>`;
          }

          function goOrdPage(p) {
            _ordPage = p;
            loadAndRenderOrders();
            document.getElementById('page-penjualan')?.scrollIntoView({ behavior: 'smooth' });
          }

          function setOrdTab(tab) {
            _ordTab = tab;
            _ordPage = 1;
            document.querySelectorAll('#ord-tabs .ord-tab').forEach(t =>
              t.classList.toggle('on', !!t.getAttribute('onclick')?.includes(`'${tab}'`)));
            loadAndRenderOrders();
          }

          function setOrdPeriod(el, period) {
            document.querySelectorAll('#ord-period-chips .ord-fchip').forEach(c => c.classList.remove('on'));
            el.classList.add('on');
            _ordPeriod = period;
            _ordPage = 1;
            const custom = document.getElementById('ord-custom-period');
            if (custom) custom.hidden = period !== 'custom';
            if (period === 'custom') initOrdCustomPeriodPickers();
            if (period === 'custom' && (!_ordPeriodFrom || !_ordPeriodTo)) return;
            loadAndRenderOrders();
          }

          function initOrdCustomPeriodPickers() {
            dpInitFromEl('ord-period-from', {
              ph: 'Tanggal mulai',
              onChange: v => setOrdCustomPeriod('from', v),
            });
            dpInitFromEl('ord-period-to', {
              ph: 'Tanggal akhir',
              onChange: v => setOrdCustomPeriod('to', v),
            });
          }

          function setOrdCustomPeriod(side, value) {
            if (side === 'from') _ordPeriodFrom = value || '';
            if (side === 'to') _ordPeriodTo = value || '';
            if (!_ordPeriodFrom || !_ordPeriodTo) return;
            if (_ordPeriodFrom > _ordPeriodTo) {
              toast('Tanggal mulai tidak boleh setelah tanggal akhir', 'error');
              return;
            }
            _ordPage = 1;
            loadAndRenderOrders();
          }

          function setOrdTipe(el, tipe) {
            document.querySelectorAll('#ord-tipe-chips .ord-fchip').forEach(c => c.classList.remove('on'));
            el.classList.add('on');
            _ordTipe = tipe;
            _ordPage = 1;
            loadAndRenderOrders();
          }

          async function loadAndRenderOrders() {
            const el = document.getElementById('ord-list');
            if (el) el.innerHTML = _ordSkeletonHtml();
            const sortVal = (document.getElementById('ord-sort')?.value || 'created_at|desc').split('|');
            const dates = ordPeriodToDates(_ordPeriod);
            const params = new URLSearchParams({
              tab: _ordTab,
              page: String(_ordPage),
              limit: String(ORD_PER_PAGE),
              sort: sortVal[0],
              dir: sortVal[1] || 'desc',
            });
            if (_ordTipe) params.set('tipe', _ordTipe);
            if (_ordQ) params.set('search', _ordQ);
            if (dates.from) params.set('from', dates.from);
            if (dates.to) params.set('to', dates.to);
            try {
              const res = await api('GET', `/orders?${params.toString()}`);
              _ordRows = Array.isArray(res) ? res : (res?.data || []);
              _ordTotal = Array.isArray(res) ? _ordRows.length : (Number(res?.total) || _ordRows.length);
              _ordCounts = Array.isArray(res) ? {} : (res?.counts || {});
              mergeOrdCache(_ordRows);

              // Update overdue set
              const now = new Date();
              _ordOverdueSet = new Set();
              _ordRows.forEach(o => {
                if (['done', 'cancelled'].includes(o.status)) return;
                if (!o.deadline) return;
                const timeText = String(o.deadline_time || '').slice(0, 5);
                let isLewat = false;
                if (timeText) {
                  const [h, m] = timeText.split(':').map(Number);
                  const dlFull = new Date(o.deadline + 'T00:00:00');
                  dlFull.setHours(h || 0, m || 0, 0, 0);
                  isLewat = dlFull < now;
                } else {
                  const dlDay = new Date(o.deadline + 'T00:00:00'); dlDay.setHours(0, 0, 0, 0);
                  const today = new Date(); today.setHours(0, 0, 0, 0);
                  isLewat = dlDay < today;
                }
                if (isLewat) _ordOverdueSet.add(o.id);
              });

              rOrd();
              rOrdSummary();
              rOrdTabCounts();
              rOrdPagination();
            } catch (e) {
              _ordRows = [];
              _ordTotal = 0;
              _ordCounts = {};
              if (el) el.innerHTML = `<div class="empty u-p32 u-tc"><p class="u-t12 u-danger">Gagal memuat order</p></div>`;
              rOrdSummary();
              rOrdTabCounts();
              rOrdRowCount(0);
              rOrdPagination();
            }
          }

          async function exportOrderExcel() {
            const exportRows = _ordRows.length ? _ordRows : ORDERS;
            if (!exportRows.length) { toast('Tidak ada data order'); return; }
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
            const STATUS_LABEL = window.AppWorkflow?.ORDER_STATUS_META || {};
            const rows = exportRows.map(o => ({
              'No. Order':    o.nomor_order || '',
              'Pelanggan':    o.customer_nama || 'Walk-in',
              'Status':       (STATUS_LABEL[o.status]?.label) || o.status || '',
              'Tipe':         o.order_type || '',
              'Deadline':     o.deadline || '',
              'Jam Deadline': String(o.deadline_time || '').slice(0, 5),
              'Total (Rp)':   o._total || 0,
              'Terbayar (Rp)':o._paid  || 0,
              'Sisa (Rp)':    (o._total || 0) - (o._paid || 0),
              'Dibuat':       (o.created_at || '').slice(0, 10),
              'Diupdate':     (o.updated_at || '').slice(0, 10),
            }));
            const ws  = XLSX.utils.json_to_sheet(rows);
            const wb  = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Orders');
            const today = new Date().toISOString().slice(0, 10);
            XLSX.writeFile(wb, `orders_${today}.xlsx`);
            toast('Export Excel halaman ini berhasil');
          }

          let _ordRefreshInFlight = false;
          async function refreshOrdersPageLive() {
            if (_ordRefreshInFlight) return;
            _ordRefreshInFlight = true;
            try {
              const data = await api('GET', '/orders?tab=all&page=1&limit=2000&counts=0&sort=created_at&dir=desc');
              if (Array.isArray(data) || Array.isArray(data?.data)) {
                ORDERS = setState('ORDERS', Array.isArray(data) ? data : (data?.data || []));
                const activePageId = document.querySelector('.page.on')?.id;
                if (activePageId === 'page-penjualan') {
                  rOrd();
                }
              }
            } catch (_) {
            } finally {
              _ordRefreshInFlight = false;
            }
          }

          window.loadAndRenderOrders = loadAndRenderOrders;
          window.renderOrdersList = rOrd;
          window.refreshOrdersPageLive = refreshOrdersPageLive;
          window.setOrdTab = setOrdTab;
          window.setOrdPeriod = setOrdPeriod;
          window.setOrdTipe = setOrdTipe;
          window.goOrdPage = goOrdPage;
          window.exportOrderExcel = exportOrderExcel;
          window.rOrd = rOrd;
          window.rOrdSummary = rOrdSummary;
          window.rOrdRowCount = rOrdRowCount;
          window.rOrdTabCounts = rOrdTabCounts;
          window.rOrdPagination = rOrdPagination;
