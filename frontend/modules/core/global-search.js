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
            if (!q || !q.trim()) { el.innerHTML = gsEmpty(); return; }
            const kw = q.trim();
            const sm = (typeof smartMatch === 'function') ? smartMatch : ((t, k) => String(t || '').toLowerCase().includes(String(k || '').toLowerCase()));
            const results = [];

            const GS_ICONS = {
              order: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>`,
              customer: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
              product: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/></svg>`,
              material: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>`,
              supplier: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
            };

            // Orders
            ORDERS.forEach((o) => {
              const match = sm(o.nomor_order, kw) || sm(o.customer_nama, kw);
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
              if (sm(c.nama, kw) || sm(c.telepon, kw) || sm(c.alamat, kw)) {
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
              if (sm(p.nama, kw) || sm(p.kategori, kw) || sm(p.kode_produk, kw)) {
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
              if (sm(m.n, kw) || sm(m.j, kw) || sm(m.s, kw)) {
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
              if (sm(s.n, kw) || sm(s.c, kw) || sm(s.a, kw)) {
                results.push({
                  type: 'supplier',
                  label: s.n || '—',
                  sub: s.c || s.a || '',
                  badge: 'Supplier',
                  action: () => go('supplier'),
                });
              }
            });

            const hl = (typeof highlightMatch === 'function') ? highlightMatch : esc;

            if (!results.length) {
              el.innerHTML = `<div style="padding:24px 16px;text-align:center;color:var(--text3);font-size:12px">Tidak ada hasil untuk "<strong>${esc(q)}</strong>"</div>`;
              return;
            }

            el.innerHTML = results.slice(0, 20).map((r, i) => `
              <div class="gs-item" data-idx="${i}" onclick="gsSelect(${i})"
                style="display:flex;align-items:center;gap:10px;padding:9px 16px;cursor:pointer;border-bottom:1px solid var(--border);transition:background .15s">
                <span style="flex-shrink:0;color:var(--text3)">${GS_ICONS[r.type] || ''}</span>
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${hl(r.label, kw)}</div>
                  <div style="font-size:11px;color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${hl(r.sub, kw)}</div>
                </div>
                <span style="flex-shrink:0;font-size:10px;padding:2px 8px;border-radius:10px;background:var(--card2);color:var(--text2);font-weight:600">${esc(r.badge)}</span>
              </div>
            `).join('');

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

