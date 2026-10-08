          // ── SUPPLIER ──
          // Master UI helpers for Supplier and Pelanggan
          function masterDots() {
            return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;
          }
          function masterInitials(name) {
            return (String(name || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('') || '?').toUpperCase();
          }
          function masterDate(v) {
            if (!v) return '-';
            const d = new Date(v);
            if (Number.isNaN(d.getTime())) return '-';
            return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
          }
          function masterWa(raw) {
            const n = String(raw || '').replace(/\D/g, '');
            if (!n) return null;
            return 'https://wa.me/' + (n.startsWith('0') ? '62' + n.slice(1) : n);
          }
          const _masterPiutangSkipStatus = new Set(['cancelled', 'draft', 'negotiation']);
          function masterOrderTotal(o) {
            const values = [o?._total, o?.total_amount, o?.grand_total, o?.total];
            const raw = values.find(v => Number(v) > 0) ?? values.find(v => v != null) ?? 0;
            return Number(raw) || 0;
          }
          function masterOrderSisa(o) {
            if (!o || _masterPiutangSkipStatus.has(o.status)) return 0;
            if (o._sisa != null) return Math.max(0, Number(o._sisa) || 0);
            const total = masterOrderTotal(o);
            const paid = Number(o._paid || 0);
            return Math.max(0, total - paid);
          }
          function masterCustomerOrders(c) {
            const nm = String(c?.nama || '').toLowerCase();
            return (ORDERS || []).filter(o => o.customer_id === c.id || (!!nm && String(o.customer_nama || '').toLowerCase() === nm));
          }
          // Semua material yang punya supplier ini di material_suppliers (bukan cuma yang
          // menjadikannya default). Fallback ke .s untuk material lama yang belum punya .sup.
          function masterSupplierMaterials(s) {
            return (M || []).filter(m => {
              const sup = Array.isArray(m.sup) ? m.sup : [];
              if (sup.length) return sup.some(x => x.supplier_id === s.id || x.supplier_nama === s.n);
              return m.s === s.id || m.s === s.n;
            });
          }
          // Harga material ini menurut supplier tsb (dari material_suppliers), + flag default.
          function masterSupplierMatPrice(m, s) {
            const row = (Array.isArray(m.sup) ? m.sup : []).find(x => x.supplier_id === s.id || x.supplier_nama === s.n);
            return row ? { harga: row.harga, is_default: !!row.is_default } : null;
          }
          function masterPurchases() {
            try { return Array.isArray(PURCHASES) ? PURCHASES : []; } catch { return []; }
          }
          function masterHutang() {
            try { return Array.isArray(HUTANG) ? HUTANG : []; } catch { return []; }
          }
          function masterSupplierPurchases(s) {
            return masterPurchases().filter(p => p.supplier_id === s.id || p.suppliers?.nama === s.n);
          }
          function masterSupplierHutang(s) {
            return masterHutang().filter(h => h.supplier_id === s.id || h.suppliers?.nama === s.n);
          }
          function masterStatsHtml(items) {
            return items.map(x => `<div class="master-stat"><div class="master-stat-lbl">${esc(x.label)}</div><div class="master-stat-val" style="${x.color ? `color:${x.color}` : ''}">${esc(x.value)}</div><div class="master-stat-sub">${esc(x.sub || '')}</div></div>`).join('');
          }
          function masterEmpty(text, colspan) {
            return `<tr><td colspan="${colspan}"><div class="empty"><p style="font-size:12px">${esc(text)}</p></div></td></tr>`;
          }
          function masterList(rows, emptyText) {
            return rows.length ? `<div class="master-list">${rows.join('')}</div>` : `<div class="empty" style="padding:22px 14px"><p style="font-size:12px">${esc(emptyText)}</p></div>`;
          }

          function rSup() {
            const q = (_supQ || '').toLowerCase().trim();
            const all = S.map((s, idx) => ({ s, idx, mats: masterSupplierMaterials(s), po: masterSupplierPurchases(s), hutang: masterSupplierHutang(s) }));
            const list = q
              ? all.filter(x => [x.s.n, x.s.a, x.s.p, x.s.k, ...x.mats.map(m => m.n)].join(' ').toLowerCase().includes(q))
              : all;
            const activeHutang = all.flatMap(x => x.hutang).filter(h => h.status !== 'paid');
            const outstanding = activeHutang.reduce((sum, h) => sum + (Number(h.remaining_amount) || 0), 0);
            const summary = document.getElementById('sup-summary');
            if (summary) summary.innerHTML = masterStatsHtml([
              { label: 'Total Supplier', value: String(S.length), sub: `${S.filter(s => s.k).length} punya kontak` },
              { label: 'Bahan Terkait', value: String(all.reduce((n, x) => n + x.mats.length, 0)), sub: 'relasi dari master bahan' },
              { label: 'PO Tercatat', value: String(all.reduce((n, x) => n + x.po.length, 0)), sub: 'data pengadaan yang sudah dimuat' },
              { label: 'Hutang Aktif', value: idrK(outstanding), sub: `${activeHutang.length} hutang belum lunas`, color: outstanding ? 'var(--warning)' : 'var(--text)' },
            ]);
            const count = document.getElementById('sup-count');
            if (count) count.textContent = `${list.length} dari ${S.length} supplier`;
            document.getElementById('sup-tb').innerHTML = list.map((x, i) => {
              const s = x.s;
              const wa = masterWa(s.k);
              return `<tr class="master-row" onclick="openSupplierDetail('${s.id}')">
                <td style="color:var(--text3)">${i + 1}</td>
                <td class="tdn">${esc(s.n)}</td>
                <td style="font-size:11.5px;max-width:180px">${s.a ? esc(s.a.slice(0, 65)) + (s.a.length > 65 ? '...' : '') : '-'}</td>
                <td>${esc(s.p || '-')}</td>
                <td>${wa ? `<a href="${wa}" target="_blank" onclick="event.stopPropagation()" style="color:var(--accent2);font-weight:600">${esc(s.k)}</a>` : '-'}</td>
                <td><span class="badge bl">${x.mats.length} bahan</span></td>
                <td style="width:40px;text-align:center"><button class="dot-btn" onclick="openCtx(event,${x.idx},'sup')">${masterDots()}</button></td>
              </tr>`;
            }).join('') || masterEmpty(q ? 'Tidak ada supplier sesuai pencarian' : 'Belum ada supplier', 7);
          }

          function rCust() {
            const q = (_custQ || '').toLowerCase().trim();
            const all = CUSTOMERS.map((c, idx) => ({ c, idx, orders: masterCustomerOrders(c) }));
            const list = q
              ? all.filter(x => [x.c.nama, x.c.telepon, x.c.email, x.c.alamat, ...x.orders.map(o => o.nomor_order)].join(' ').toLowerCase().includes(q))
              : all;
            const activeCustomers = all.filter(x => x.orders.length).length;
            const openOrders = (ORDERS || []).filter(o => !['done', 'cancelled'].includes(o.status || ''));
            const piutang = (ORDERS || []).reduce((sum, o) => sum + masterOrderSisa(o), 0);
            const summary = document.getElementById('cust-summary');
            if (summary) summary.innerHTML = masterStatsHtml([
              { label: 'Total Pelanggan', value: String(CUSTOMERS.length), sub: `${CUSTOMERS.filter(c => c.telepon || c.email).length} punya kontak` },
              { label: 'Pernah Order', value: String(activeCustomers), sub: 'berdasarkan riwayat order' },
              { label: 'Order Aktif', value: String(openOrders.length), sub: 'belum selesai/dibatalkan' },
              { label: 'Perlu Ditagih', value: idrK(piutang), sub: 'estimasi sisa bayar', color: piutang ? 'var(--warning)' : 'var(--text)' },
            ]);
            const count = document.getElementById('cust-count');
            if (count) count.textContent = `${list.length} dari ${CUSTOMERS.length} pelanggan`;
            // Mobile card list — dirender berdampingan dengan tabel.
            const custCardsHtml = list.map((x) => {
              const c = x.c;
              const wa = masterWa(c.telepon);
              const kontak = c.telepon || c.email || '-';
              return `<div class="mcard" onclick="openCustomerDetail('${c.id}')">
                <div class="mcard-row1">
                  <div class="mcard-cust">${esc(c.nama)}<span class="mcard-ono">${esc(kontak)}</span></div>
                  <span class="badge bg-default">${x.orders.length} order</span>
                </div>
                ${c.alamat ? `<div class="mcard-kv"><span class="k">Alamat</span><span class="v" style="max-width:60%;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.alamat)}</span></div>` : ''}
                ${wa ? `<div class="mcard-kv"><span class="k">WhatsApp</span><span class="v"><a href="${wa}" target="_blank" onclick="event.stopPropagation()" style="color:var(--accent2)">${esc(c.telepon)}</a></span></div>` : ''}
                <div class="mcard-foot">
                  <div class="mcard-total">${x.orders.length}<small>total order</small></div>
                  <span class="mcard-chev">Detail &rsaquo;</span>
                </div></div>`;
            }).join('');

            document.getElementById('cust-tb').innerHTML = list.map((x, i) => {
              const c = x.c;
              const wa = masterWa(c.telepon);
              return `<tr class="master-row" data-id="${c.id}" onclick="openCustomerDetail('${c.id}')">
                <td style="color:var(--text3)">${i + 1}</td>
                <td class="tdn">${esc(c.nama)}</td>
                <td>${wa ? `<a href="${wa}" target="_blank" onclick="event.stopPropagation()" style="color:var(--accent2)">${esc(c.telepon)}</a>` : '-'}</td>
                <td style="font-size:11.5px">${esc(c.email || '-')}</td>
                <td style="font-size:11.5px;max-width:160px">${c.alamat ? esc(c.alamat.slice(0, 55)) + (c.alamat.length > 55 ? '...' : '') : '-'}</td>
                <td><span class="badge bg-default">${x.orders.length} order</span></td>
                <td style="width:40px;text-align:center"><button class="dot-btn" onclick="ctxCust(event,${x.idx})">${masterDots()}</button></td>
              </tr>`;
            }).join('') || masterEmpty(q ? 'Tidak ada pelanggan sesuai pencarian' : 'Belum ada pelanggan', 7);

            // Toggle wrapper class + render card list untuk mobile.
            const custTw = document.getElementById('cust-tb').closest('.tw');
            const custCard = custTw && custTw.parentElement;
            if (custCard) {
              custCard.classList.add('has-mcards');
              const old = custCard.querySelector(':scope > .mcard-list');
              if (old) old.remove();
              custCard.insertAdjacentHTML('beforeend', `<div class="mcard-list">${custCardsHtml || `<div class="empty" style="padding:32px 20px"><p style="font-size:12px">${q ? 'Tidak ada pelanggan sesuai pencarian' : 'Belum ada pelanggan'}</p></div>`}</div>`);
            }
          }
          function openMasterDetail(title, actionLabel, actionHref, bodyHtml) {
            document.getElementById('master-detail-title').textContent = title;
            document.getElementById('master-detail-body').innerHTML = bodyHtml;
            const btn = document.getElementById('master-detail-action');
            if (actionHref) {
              btn.style.display = '';
              btn.textContent = actionLabel;
              btn.onclick = () => window.open(actionHref, '_blank');
            } else {
              btn.style.display = 'none';
              btn.onclick = null;
            }
            oModal('mo-master-detail');
          }

          function openCustomerDetail(id) {
            const c = CUSTOMERS.find(x => x.id === id);
            if (!c) return;
            const orders = masterCustomerOrders(c).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            const active = orders.filter(o => !['done', 'cancelled'].includes(o.status || '')).length;
            const omzet = orders.reduce((sum, o) => sum + masterOrderTotal(o), 0);
            const piutang = orders.reduce((sum, o) => sum + masterOrderSisa(o), 0);
            const wa = masterWa(c.telepon);
            const orderRows = orders.slice(0, 8).map(o => `
              <div class="master-list-row" style="cursor:pointer" onclick="cModal('mo-master-detail');openOrd('${o.id}')">
                <div class="master-list-main">
                  <div class="master-list-title">${esc(o.nomor_order || '-')}</div>
                  <div class="master-list-sub">${masterDate(o.created_at)} - ${esc(ORD_ST[o.status]?.label || o.status || '-')}</div>
                </div>
                <div class="master-list-meta">${masterOrderTotal(o) ? idr(masterOrderTotal(o)) : '-'}</div>
              </div>`).join('');
            openMasterDetail(
              'Detail Pelanggan',
              'Hubungi WA',
              wa,
              `<div class="master-detail-head">
                <div class="master-avatar">${esc(masterInitials(c.nama))}</div>
                <div style="min-width:0">
                  <div class="master-detail-title">${esc(c.nama)}</div>
                  <div class="master-detail-sub">${esc(c.alamat || 'Alamat belum diisi')}</div>
                </div>
              </div>
              <div class="master-detail-grid">
                <div class="master-mini"><div class="master-mini-lbl">Telepon</div><div class="master-mini-val">${c.telepon ? `<a href="${wa}" target="_blank">${esc(c.telepon)}</a>` : '-'}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Email</div><div class="master-mini-val">${esc(c.email || '-')}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Order</div><div class="master-mini-val">${orders.length} total - ${active} aktif</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Estimasi Omzet</div><div class="master-mini-val">${idrK(omzet)}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Perlu Ditagih</div><div class="master-mini-val" style="color:${piutang ? 'var(--warning)' : 'var(--text)'}">${idrK(piutang)}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Order Terakhir</div><div class="master-mini-val">${masterDate(orders[0]?.created_at)}</div></div>
              </div>
              <div class="master-section">
                <div class="master-section-title">Riwayat order terbaru</div>
                ${masterList(orderRows ? [orderRows] : [], 'Belum ada order untuk pelanggan ini')}
              </div>`
            );
          }

          function openSupplierDetail(id) {
            const s = S.find(x => x.id === id);
            if (!s) return;
            const mats = masterSupplierMaterials(s);
            const purchases = masterSupplierPurchases(s).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            const hutang = masterSupplierHutang(s).filter(h => h.status !== 'paid');
            const outstanding = hutang.reduce((sum, h) => sum + (Number(h.remaining_amount) || 0), 0);
            const wa = masterWa(s.k);
            const matRows = mats.slice(0, 8).map(m => {
              // Harga = yang supplier ini tawarkan untuk material tsb (bukan harga_beli acuan).
              const sp = masterSupplierMatPrice(m, s);
              const priceStr = sp && sp.harga != null ? idr(sp.harga) : (m.h ? idr(m.h) : '-');
              const defTag = sp && sp.is_default
                ? ' <span class="tag" style="font-size:8px;padding:1px 5px;background:rgba(34,197,94,.15);color:var(--success)">Default</span>'
                : '';
              return `
              <div class="master-list-row">
                <div class="master-list-main">
                  <div class="master-list-title">${esc(m.n)}${defTag}</div>
                  <div class="master-list-sub">${esc(m.j || '-')} - ${esc(m.u || '-')}</div>
                </div>
                <div class="master-list-meta">${priceStr}</div>
              </div>`;
            }).join('');
            const poRows = purchases.slice(0, 6).map(p => `
              <div class="master-list-row" style="cursor:pointer" onclick="cModal('mo-master-detail');openPODetail('${p.id}')">
                <div class="master-list-main">
                  <div class="master-list-title">${esc(p.nomor_purchase || '-')}</div>
                  <div class="master-list-sub">${masterDate(p.created_at)} - ${esc(p.status || '-')}</div>
                </div>
                <div class="master-list-meta">${p.total_amount ? idr(p.total_amount) : '-'}</div>
              </div>`).join('');
            openMasterDetail(
              'Detail Supplier',
              'Hubungi WA',
              wa,
              `<div class="master-detail-head">
                <div class="master-avatar">${esc(masterInitials(s.n))}</div>
                <div style="min-width:0">
                  <div class="master-detail-title">${esc(s.n)}</div>
                  <div class="master-detail-sub">${esc(s.a || 'Alamat belum diisi')}</div>
                </div>
              </div>
              <div class="master-detail-grid">
                <div class="master-mini"><div class="master-mini-lbl">PIC</div><div class="master-mini-val">${esc(s.p || '-')}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Kontak</div><div class="master-mini-val">${s.k ? `<a href="${wa}" target="_blank">${esc(s.k)}</a>` : '-'}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Bahan</div><div class="master-mini-val">${mats.length} item</div></div>
                <div class="master-mini"><div class="master-mini-lbl">PO</div><div class="master-mini-val">${purchases.length} transaksi</div></div>
                <div class="master-mini"><div class="master-mini-lbl">Hutang Aktif</div><div class="master-mini-val" style="color:${outstanding ? 'var(--warning)' : 'var(--text)'}">${idrK(outstanding)}</div></div>
                <div class="master-mini"><div class="master-mini-lbl">PO Terakhir</div><div class="master-mini-val">${masterDate(purchases[0]?.created_at)}</div></div>
              </div>
              <div class="master-section">
                <div class="master-section-title">Bahan dari supplier ini</div>
                ${masterList(matRows ? [matRows] : [], 'Belum ada bahan terkait')}
              </div>
              <div class="master-section">
                <div class="master-section-title">Purchase order terbaru</div>
                ${masterList(poRows ? [poRows] : [], 'Belum ada PO yang dimuat')}
              </div>`
            );
          }

          let LEADS = [];
          const LEAD_STATUS = { new: 'Baru', contacted: 'Dihubungi', converted: 'Jadi Customer', closed: 'Ditutup' };
          const LEAD_STATUS_COLOR = { new: 'bg-blue', contacted: 'bg-warn', converted: 'bg-ok', closed: 'bg-default' };

          async function loadLeads() {
            try {
              const data = await api('GET', '/leads');
              LEADS = Array.isArray(data) ? data : [];
            } catch { LEADS = []; }
            renderLeadsTable();
          }

          function rLeads() {
            renderLeadsTable();
          }

          function renderLeadsTable() {
            const filter = document.getElementById('leads-filter')?.value || '';
            const list = filter ? LEADS.filter(l => l.status === filter) : LEADS;
            const dot = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;
            document.getElementById('leads-tb').innerHTML = list.map((l, i) => {
              const tgl = l.created_at ? new Date(l.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';
              const wa = l.whatsapp ? `<a href="https://wa.me/${l.whatsapp.replace(/\D/g, '')}" target="_blank" style="color:var(--accent2)">${esc(l.whatsapp)}</a>` : '—';
              const badge = `<span class="badge ${LEAD_STATUS_COLOR[l.status] || 'bg-default'}">${LEAD_STATUS[l.status] || l.status}</span>`;
              const brief = l.brief ? esc(l.brief.slice(0, 60)) + (l.brief.length > 60 ? '…' : '') : '—';
              return `<tr data-id="${l.id}">
          <td style="color:var(--text3)">${i + 1}</td>
          <td class="tdn">${esc(l.nama)}</td>
          <td>${wa}</td>
          <td style="font-size:11.5px;max-width:200px">${brief}</td>
          <td>${badge}</td>
          <td style="font-size:11.5px;color:var(--text3)">${tgl}</td>
          <td style="text-align:center"><button class="dot-btn" onclick="ctxLead(event,${i})">${dot}</button></td>
        </tr>`;
            }).join('') || `<tr><td colspan="7"><div class="empty"><p style="font-size:12px">Belum ada leads</p></div></td></tr>`;
          }

          function ctxLead(e, i) {
            e.stopPropagation();
            const l = LEADS[i];
            if (!l) return;
            const menu = document.getElementById('ctx-menu');
            const waSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/></svg>`;
            const delSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
            const statusItems = Object.entries(LEAD_STATUS)
              .filter(([k]) => k !== l.status)
              .map(([k, v]) => `<div class="dot-menu-item" onclick="updateLeadStatus('${l.id}','${k}');closeCtx()">${v}</div>`)
              .join('');
            menu.innerHTML = `
        <div class="dot-menu-item" onclick="window.open('https://wa.me/${l.whatsapp.replace(/\D/g, '')}','_blank');closeCtx()">${waSvg}Hubungi via WA</div>
        <div class="dot-divider"></div>
        <div style="font-size:10px;color:var(--text3);padding:4px 14px;text-transform:uppercase;letter-spacing:.5px">Ubah Status</div>
        ${statusItems}
        <div class="dot-divider"></div>
        <div class="dot-menu-item danger" onclick="deleteLead('${l.id}');closeCtx()">${delSvg}Hapus</div>`;
            menu.classList.add('on');
            const r = e.currentTarget.getBoundingClientRect();
            let left = r.right - menu.offsetWidth, top = r.bottom + 4;
            if (left < 4) left = 4;
            if (top + 160 > window.innerHeight) top = r.top - 160;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
          }

          async function updateLeadStatus(id, status) {
            try {
              await api('PUT', `/leads/${id}`, { status });
              toast('Status lead diperbarui', 'ok');
              await loadLeads();
            } catch { toast('Gagal update status', 'error'); }
          }

          function deleteLead(id) {
            showConfirm('Hapus lead?', 'Lead ini akan dihapus permanen.', async () => {
              try {
                await api('DELETE', `/leads/${id}`);
                toast('Lead dihapus', 'ok');
                await loadLeads();
              } catch { toast('Gagal hapus lead', 'error'); }
            });
          }
          // ── END LEADS ─────────────────────────────────────────────────────────────

          function openAddCust() {
            document.getElementById('cust-id').value = '';
            document.getElementById('mo-cust-t').textContent = 'Tambah Pelanggan';
            ['cust-nama', 'cust-tlp', 'cust-email', 'cust-alamat'].forEach(
              (id) => (document.getElementById(id).value = ''),
            );
            oModal('mo-cust');
          }
          function openEditCust(i) {
            const c = CUSTOMERS[i];
            document.getElementById('cust-id').value = i;
            document.getElementById('mo-cust-t').textContent = 'Edit Pelanggan';
            document.getElementById('cust-nama').value = c.nama;
            document.getElementById('cust-tlp').value = c.telepon || '';
            document.getElementById('cust-email').value = c.email || '';
            document.getElementById('cust-alamat').value = c.alamat || '';
            oModal('mo-cust');
          }
          async function svCust() {
            const nama = document.getElementById('cust-nama').value.trim();
            if (!nama) {
              toast('Nama pelanggan wajib diisi', 'error');
              return;
            }
            const d = {
              nama,
              telepon: document.getElementById('cust-tlp').value.trim() || null,
              email: document.getElementById('cust-email').value.trim() || null,
              alamat: document.getElementById('cust-alamat').value.trim() || null,
            };
            const btn = document.getElementById('cust-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menyimpan...';
            try {
              const idxStr = document.getElementById('cust-id').value;
              if (idxStr !== '') {
                const idx = parseInt(idxStr);
                const saved = await api(
                  'PUT',
                  `/customers/${CUSTOMERS[idx].id}`,
                  d,
                );
                CUSTOMERS[idx] = { ...CUSTOMERS[idx], ...saved };
                toast('Pelanggan diupdate');
              } else {
                const saved = await api('POST', '/customers', d);
                CUSTOMERS.push(saved);
                toast('Pelanggan ditambahkan');
              }
              cModal('mo-cust');
              rCust();
            } catch {
              toast('Gagal menyimpan pelanggan', 'error');
            }
            btn.disabled = false;
            btn.innerHTML = 'Simpan';
          }
          function ctxCust(e, i) {
            e.stopPropagation();
            const menu = document.getElementById('ctx-menu');
            const editSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>`;
            const delSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
            menu.innerHTML = `<div class="dot-menu-item" onclick="openEditCust(${i});closeCtx()">${editSvg}Edit</div><div class="dot-divider"></div><div class="dot-menu-item danger" onclick="delCust(${i})">${delSvg}Hapus</div>`;
            menu.classList.add('on');
            const r = e.currentTarget.getBoundingClientRect();
            let left = r.right - menu.offsetWidth,
              top = r.bottom + 4;
            if (left < 4) left = 4;
            if (top + 80 > window.innerHeight) top = r.top - 80;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
          }
          async function delCust(i) {
            closeCtx();
            showConfirm(
              'Hapus Pelanggan',
              'Yakin hapus pelanggan ini?',
              async () => {
                try {
                  await api('DELETE', `/customers/${CUSTOMERS[i].id}`);
                  CUSTOMERS.splice(i, 1);
                  rCust();
                  toast('Pelanggan dihapus');
                } catch {
                  toast('Gagal hapus pelanggan', 'error');
                }
              },
            );
          }

