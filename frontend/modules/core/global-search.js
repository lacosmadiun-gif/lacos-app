          // ── GLOBAL SEARCH (Ctrl+K / Cmd+K) ──
          let _gsIdx = -1;

          function gsOpen() {
            oModal('mo-gsearch');
            const inp = document.getElementById('gs-input');
            if (inp) { inp.value = ''; inp.focus(); }
            document.getElementById('gs-results').innerHTML = gsEmpty();
            _gsIdx = -1;
          }

          function gsEmpty() {
            return `<div style="padding:24px 16px;text-align:center;color:var(--text3);font-size:12px">
              Ketik untuk mencari order, pelanggan, produk, material, atau supplier...
            </div>`;
          }

          function gsSearch(q) {
            _gsIdx = -1;
            const el = document.getElementById('gs-results');
            if (!q.trim()) { el.innerHTML = gsEmpty(); return; }
            const kw = q.trim().toLowerCase();
            const results = [];

            const GS_ICONS = {
              order: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
              customer: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
              product: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>`,
              material: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
              supplier: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
            };

            // Orders
            ORDERS.forEach((o) => {
              const match = (o.nomor_order || '').toLowerCase().includes(kw)
                || (o.customer_nama || '').toLowerCase().includes(kw);
              if (match) results.push({
                type: 'order',
                label: o.nomor_order || '—',
                sub: o.customer_nama || 'Walk-in',
                badge: ORD_ST[o.status]?.label || o.status,
                action: () => { go('penjualan'); setTimeout(() => openOrd(o.id), 100); },
              });
            });

            // Customers
            CUSTOMERS.forEach((c) => {
              if ((c.nama || '').toLowerCase().includes(kw) || (c.telepon || '').toLowerCase().includes(kw)) {
                results.push({
                  type: 'customer',
                  label: c.nama || '—',
                  sub: c.telepon || c.alamat || '',
                  badge: 'Pelanggan',
                  action: () => go('pelanggan'),
                });
              }
            });

            // Products
            PRODUCTS.forEach((p) => {
              if ((p.nama || '').toLowerCase().includes(kw) || (p.kategori || '').toLowerCase().includes(kw)) {
                results.push({
                  type: 'product',
                  label: p.nama || '—',
                  sub: `${idr(p.harga_jual)} · HPP ${idr(p.hpp)}`,
                  badge: p.kategori || 'Produk',
                  action: () => { go('produk'); setTimeout(() => openProdDetail(p.id), 100); },
                });
              }
            });

            // Materials
            M.forEach((m) => {
              if ((m.n || '').toLowerCase().includes(kw) || (m.j || '').toLowerCase().includes(kw)) {
                results.push({
                  type: 'material',
                  label: m.n || '—',
                  sub: m.h ? `Harga beli: ${idr(m.h)}` : 'Belum ada harga',
                  badge: m.j || 'Material',
                  action: () => go('database'),
                });
              }
            });

            // Suppliers
            S.forEach((s) => {
              if ((s.n || '').toLowerCase().includes(kw) || (s.c || '').toLowerCase().includes(kw)) {
                results.push({
                  type: 'supplier',
                  label: s.n || '—',
                  sub: s.c || s.a || '',
                  badge: 'Supplier',
                  action: () => go('supplier'),
                });
              }
            });

            if (!results.length) {
              el.innerHTML = `<div style="padding:24px 16px;text-align:center;color:var(--text3);font-size:12px">Tidak ada hasil untuk "<strong>${esc(q)}</strong>"</div>`;
              return;
            }

            el.innerHTML = results.slice(0, 20).map((r, i) => `
              <div class="gs-item" data-idx="${i}" onclick="gsSelect(${i})"
                style="display:flex;align-items:center;gap:10px;padding:9px 16px;cursor:pointer;border-bottom:1px solid var(--border);transition:background .15s">
                <span style="flex-shrink:0;color:var(--text3)">${GS_ICONS[r.type] || ''}</span>
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.label)}</div>
                  <div style="font-size:11px;color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.sub)}</div>
                </div>
                <span style="font-size:10px;padding:2px 8px;border-radius:10px;background:var(--card2);color:var(--text3);flex-shrink:0">${esc(r.badge)}</span>
              </div>`).join('');

            // Store results for keyboard nav
            el._results = results;
          }

          function gsSelect(idx) {
            const el = document.getElementById('gs-results');
            const results = el._results || [];
            if (results[idx]) {
              cModal('mo-gsearch');
              results[idx].action();
            }
          }

          function gsKeyNav(e) {
            const el = document.getElementById('gs-results');
            const items = el.querySelectorAll('.gs-item');
            if (!items.length) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              _gsIdx = Math.min(_gsIdx + 1, items.length - 1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              _gsIdx = Math.max(_gsIdx - 1, 0);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (_gsIdx >= 0) gsSelect(_gsIdx);
              return;
            } else { return; }
            items.forEach((it, i) => {
              it.style.background = i === _gsIdx ? 'var(--card2)' : '';
            });
            items[_gsIdx]?.scrollIntoView({ block: 'nearest' });
          }

