          function onGlobalSearch(q) {
            const dd = document.getElementById('srch-dropdown');
            const res = document.getElementById('srch-results');
            if (!q || q.length < 2) {
              dd.style.display = 'none';
              return;
            }
            const kw = q.toLowerCase();

            // Search materials
            const mats = M.filter((m) =>
              [m.n, m.j, m.s].some((v) => v && v.toLowerCase().includes(kw)),
            ).slice(0, 4);
            // Search suppliers
            const sups = S.filter((s) =>
              [s.n, s.p, s.k].some((v) => v && v.toLowerCase().includes(kw)),
            ).slice(0, 3);
            // Search produk
            const prods = PRODUCTS.filter(
              (p) => p.nama && p.nama.toLowerCase().includes(kw),
            ).slice(0, 3);
            // Search templates
            const tmpls = TEMPLATES.filter(
              (t) => t.nama && t.nama.toLowerCase().includes(kw),
            ).slice(0, 3);
            // Search pelanggan
            const custs = CUSTOMERS.filter((c) =>
              [c.nama, c.telepon, c.email, c.alamat].some(
                (v) => v && v.toLowerCase().includes(kw),
              ),
            ).slice(0, 3);
            // Search orders
            const ords = ORDERS.filter((o) =>
              [o.nomor_order, o.customer_nama].some(
                (v) => v && v.toLowerCase().includes(kw),
              ),
            ).slice(0, 3);

            if (
              !mats.length &&
              !sups.length &&
              !prods.length &&
              !tmpls.length &&
              !custs.length &&
              !ords.length
            ) {
              res.innerHTML =
                '<div class="srch-empty">Tidak ada hasil untuk "' +
                esc(q) +
                '"</div>';
              dd.style.display = 'block';
              return;
            }

            let html = '';
            if (ords.length) {
              html += `<div class="srch-group"><div class="srch-group-label">Order (${ords.length})</div>`;
              html += ords
                .map((o) => {
                  const st = ORD_ST[o.status] || ORD_ST.draft;
                  return `<div class="srch-item" onclick="srchGoOrd('${o.id}')">
      <div class="srch-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg></div>
      <div><div class="srch-item-name">${esc(o.nomor_order)}</div>
      <div class="srch-item-sub">${esc(o.customer_nama || 'Walk-in')} · <span style="color:${st.color}">${st.label}</span></div></div>
    </div>`;
                })
                .join('');
              html += '</div>';
            }
            if (custs.length) {
              html += `<div class="srch-group"><div class="srch-group-label">Pelanggan (${custs.length})</div>`;
              html += custs
                .map(
                  (c) => `<div class="srch-item" onclick="srchGoCust('${c.id}')">
      <div class="srch-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
      <div><div class="srch-item-name">${esc(c.nama)}</div>
      <div class="srch-item-sub">${c.telepon || '—'}${c.email ? ' · ' + esc(c.email) : ''}</div></div>
    </div>`,
                )
                .join('');
              html += '</div>';
            }
            if (mats.length) {
              html += `<div class="srch-group"><div class="srch-group-label">Material (${mats.length})</div>`;
              html += mats
                .map(
                  (m) => `<div class="srch-item" onclick="srchGoMat('${m.id}')">
      <div class="srch-item-icon">${getJI(m.j)}</div>
      <div><div class="srch-item-name">${esc(m.n.length > 40 ? m.n.slice(0, 38) + '…' : m.n)}</div>
      <div class="srch-item-sub">${m.j || '—'} · ${m.s || '—'} · ${m.h ? idr(m.h) : 'no price'}</div></div>
    </div>`,
                )
                .join('');
              html += '</div>';
            }
            if (sups.length) {
              html += `<div class="srch-group"><div class="srch-group-label">Supplier (${sups.length})</div>`;
              html += sups
                .map(
                  (s) => `<div class="srch-item" onclick="srchGoSup('${s.id}')">
      <div class="srch-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>
      <div><div class="srch-item-name">${esc(s.n)}</div>
      <div class="srch-item-sub">${s.p || '—'} · ${s.k || '—'}</div></div>
    </div>`,
                )
                .join('');
              html += '</div>';
            }
            if (prods.length) {
              html += `<div class="srch-group"><div class="srch-group-label">Produk (${prods.length})</div>`;
              html += prods
                .map(
                  (p) => `<div class="srch-item" onclick="srchGoProd('${p.id}')">
      <div class="srch-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg></div>
      <div><div class="srch-item-name">${esc(p.nama)}</div>
      <div class="srch-item-sub">HPP ${idr(p.hpp)} · Jual ${idr(p.harga_jual)}${p.lebar && p.tinggi ? ' · ' + p.lebar + '×' + p.tinggi + ' m' : ''}</div></div>
    </div>`,
                )
                .join('');
              html += '</div>';
            }
            if (tmpls.length) {
              html += `<div class="srch-group"><div class="srch-group-label">Template (${tmpls.length})</div>`;
              html += tmpls
                .map(
                  (t) => `<div class="srch-item" onclick="srchGoTmpl('${t.id}')">
      <div class="srch-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>
      <div><div class="srch-item-name">${esc(t.nama)}</div>
      <div class="srch-item-sub">${(t.items || []).length} bahan${t.lebar && t.tinggi ? ' · ' + t.lebar + '×' + t.tinggi + ' m' : ''}</div></div>
    </div>`,
                )
                .join('');
              html += '</div>';
            }

            res.innerHTML = html;
            dd.style.display = 'block';
          }
          function hideSrch() {
            const dd = document.getElementById('srch-dropdown');
            if (dd) dd.style.display = 'none';
          }
          function srchGoMat(id) {
            hideSrch();
            const _srchEl = document.getElementById('srch'); if (_srchEl) _srchEl.value = '';
            go('database');
            const idx = M.findIndex((m) => m.id === id);
            if (idx >= 0) {
              dbF = 'semua';
              dbSrch = '';
              buildPills();
              rDB();
              setTimeout(() => {
                const rows = document.querySelectorAll('#db-tb tr');
                if (rows[idx]) rows[idx].scrollIntoView({ block: 'center' });
              }, 100);
            }
          }
          function srchGoSup(id) {
            hideSrch();
            const _srchEl = document.getElementById('srch'); if (_srchEl) _srchEl.value = '';
            go('supplier');
          }
          function srchGoTmpl(id) {
            hideSrch();
            const _srchEl = document.getElementById('srch'); if (_srchEl) _srchEl.value = '';
            go('calc');
            loadTemplate(id);
          }
          function srchGoProd(id) {
            hideSrch();
            const _srchEl = document.getElementById('srch'); if (_srchEl) _srchEl.value = '';
            go('produk');
            setTimeout(() => openProdDetail(id), 50);
          }
          function srchGoCust(id) {
            hideSrch();
            const _srchEl = document.getElementById('srch'); if (_srchEl) _srchEl.value = '';
            go('pelanggan');
            setTimeout(() => {
              const row = document.querySelector(`#cust-tb tr[data-id="${id}"]`);
              if (row) row.scrollIntoView({ block: 'center' });
            }, 100);
          }
          function srchGoOrd(id) {
            hideSrch();
            const _srchEl = document.getElementById('srch'); if (_srchEl) _srchEl.value = '';
            go('penjualan');
            setTimeout(() => openOrd(id), 100);
          }
