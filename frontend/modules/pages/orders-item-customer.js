          function setOiTipe(t) {
            _oiTipe = t;
            _oiRef = null;
            ['produk', 'material'].forEach((x) => {
              const b = document.getElementById(`oi-tp-${x}`);
              if (b) b.className = t === x ? 'on' : '';
            });
            const inp = document.getElementById('oi-search');
            if (inp) {
              inp.value = '';
              inp.placeholder =
                t === 'produk' ? 'Pilih produk...' : 'Pilih material...';
            }
            const d = document.getElementById('oi-harga-disp');
            if (d) d.textContent = '—';
            const satWrap = document.getElementById('oi-satuan-wrap');
            if (satWrap) satWrap.style.display = 'none';
            const dimWrap = document.getElementById('oi-dimension-wrap');
            if (dimWrap) dimWrap.style.display = 'none';
            oiHideList();
          }
          function oiSearch(q) {
            q = (q || '').toLowerCase();
            const list = document.getElementById('oi-list');
            if (!list) return;
            const items = (
              _oiTipe === 'produk'
                ? PRODUCTS.filter((p) => !q || p.nama.toLowerCase().includes(q))
                : M.filter((m) => !q || m.n.toLowerCase().includes(q))
            ).slice(0, 40);
            if (!items.length) {
              list.style.display = 'none';
              return;
            }
            list.innerHTML = items
              .map((it) => {
                const nama = _oiTipe === 'produk' ? it.nama : it.n;
                const harga = _oiTipe === 'produk' ? it.harga_jual || 0 : getHargaJual(it);
                const hpp = _oiTipe === 'produk' ? it.hpp || 0 : it.h || 0;
                return `<div class="mc-item" data-id="${it.id}" data-nama="${esc(nama)}" data-harga="${harga}" data-hpp="${hpp}" onmousedown="oiPickEl(this)">${esc(nama)}<span style="float:right;color:var(--text3);font-size:10px">${idr(harga)}</span></div>`;
              })
              .join('');
            list.style.display = 'block';
          }
          function oiHideList() {
            const l = document.getElementById('oi-list');
            if (l) l.style.display = 'none';
          }
          function ordCustSearch(q) {
            const list = document.getElementById('ord-cust-list');
            if (!list) return;
            const items = CUSTOMERS.filter(
              (c) => !q || c.nama.toLowerCase().includes(q.toLowerCase()),
            ).slice(0, 20);
            const addBtn = q && !CUSTOMERS.find(c => c.nama.toLowerCase() === q.toLowerCase())
              ? `<div class="mc-item" style="color:var(--accent);border-top:1px solid var(--border)" onmousedown="ordAddNewCust('${q.replace(/'/g,"\\'").replace(/"/g,'&quot;')}')">Tambah "${q}" sebagai pelanggan baru</div>`
              : '';
            if (!items.length && !addBtn) {
              list.innerHTML = `<div style="padding:8px 12px;color:var(--text3);font-size:12px">Belum ada pelanggan</div>`;
              list.style.display = 'block';
              return;
            }
            list.innerHTML = items
              .map(
                (c) =>
                  `<div class="mc-item" onmousedown="ordCustPick('${esc(c.nama)}','${c.id}')">${esc(c.nama)}</div>`,
              )
              .join('') + addBtn;
            list.style.display = 'block';
          }

          async function ordAddNewCust(nama) {
            if (!nama || !nama.trim()) return;
            ordCustHide();
            try {
              const newCust = await api('POST', '/customers', { nama: nama.trim() });
              if (newCust?.id) {
                CUSTOMERS.unshift(newCust);
                ordCustPick(newCust.nama, newCust.id);
                toast('Pelanggan baru ditambahkan');
              } else {
                toast('Gagal tambah pelanggan', 'error');
              }
            } catch { toast('Gagal tambah pelanggan', 'error'); }
          }
          function ordCustHide() {
            const l = document.getElementById('ord-cust-list');
            if (l) l.style.display = 'none';
          }
          function ordCustPick(nama, id) {
            const i = document.getElementById('ord-cust-inp');
            if (i) i.value = nama;
            ordCustHide();
            saveOrdCustomer(nama, id);
          }
          async function saveOrdCustomer(nama, custId) {
            if (!_oj) return;
            const trimmed = nama.trim();
            const cust = custId
              ? CUSTOMERS.find((c) => c.id === custId)
              : CUSTOMERS.find(
                (c) => c.nama.toLowerCase() === trimmed.toLowerCase(),
              );
            try {
              const updated = await api('PUT', `/orders/${_oj.id}`, {
                customer_id: cust?.id || null,
                customer_nama: trimmed || null,
              });
              _oj = setState('_oj', { ..._oj, ...updated });
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx] = _oj;
              syncOrdRowPatch(_oj.id, {
                customer_id: _oj.customer_id || null,
                customer_nama: _oj.customer_nama || null,
              });
              renderOrdModal(); // Re-evaluate button state after customer update
              rOrd();
            } catch { }
          }
          async function saveOrdTelp(val) {
            if (!_oj) return;
            try {
              await api('PUT', `/orders/${_oj.id}`, { customer_telp: val.trim() || null });
              _oj.customer_telp = val.trim() || null;
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx].customer_telp = _oj.customer_telp;
              syncOrdRowPatch(_oj.id, { customer_telp: _oj.customer_telp });
            } catch { }
          }
          async function saveOrdEmail(val) {
            if (!_oj) return;
            try {
              await api('PUT', `/orders/${_oj.id}`, { customer_email: val.trim() || null });
              _oj.customer_email = val.trim() || null;
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx].customer_email = _oj.customer_email;
              syncOrdRowPatch(_oj.id, { customer_email: _oj.customer_email });
            } catch { }
          }
          async function saveOrdDeadline(val) {
            if (!_oj) return;
            try {
              await api('PUT', `/orders/${_oj.id}`, { deadline: val || null });
              _oj.deadline = val || null;
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx].deadline = _oj.deadline;
              syncOrdRowPatch(_oj.id, { deadline: _oj.deadline });
              renderOrdModal();
              rOrd();
            } catch { }
          }
          function oiPickEl(el) {
            _oiRef = {
              id: el.dataset.id,
              nama: el.dataset.nama,
              harga: parseFloat(el.dataset.harga),
              hpp: parseFloat(el.dataset.hpp) || 0,
            };
            const i = document.getElementById('oi-search');
            if (i) i.value = _oiRef.nama;
            const d = document.getElementById('oi-harga-disp');
            if (d) d.textContent = idr(_oiRef.harga);
            oiHideList();
            // Satuan selector untuk material dengan konversi
            const satWrap = document.getElementById('oi-satuan-wrap');
            const satSel = document.getElementById('oi-satuan');
            if (satWrap && satSel && _oiTipe === 'material') {
              const mat = M.find(m => String(m.id) === String(_oiRef.id));
              const hj = getHargaJual(mat || { h: _oiRef.harga });
              const opts = [{ val: mat?.u || 'unit', hj }];
              if (mat?.v1 && mat?.u1) opts.push({ val: mat.u1, hj: mat.hj1 || (hj / mat.v1) });
              if (mat?.v2 && mat?.u2) opts.push({ val: mat.u2, hj: mat.hj2 || (hj / mat.v2) });
              if (opts.length > 1) {
                satSel.innerHTML = opts.map(o => `<option value="${esc(o.val)}" data-hj="${o.hj}">${o.val}</option>`).join('');
                satWrap.style.display = 'flex';
                oiSatuanChange(satSel);
              } else {
                satWrap.style.display = 'none';
              }
            } else if (satWrap) {
              satWrap.style.display = 'none';
            }
          }
          function oiSatuanChange(sel) {
            if (!sel || !_oiRef) return;
            const opt = sel.options[sel.selectedIndex];
            const hj = parseFloat(opt?.dataset?.hj) || _oiRef.harga;
            _oiRef.harga = hj;
            const d = document.getElementById('oi-harga-disp');
            if (d) d.textContent = idr(hj);
            const perSat = document.getElementById('oi-harga-per-sat');
            if (perSat) perSat.textContent = `${idr(hj)} / ${sel.value}`;
            // Tampilkan P×L jika satuan area (cm², m², mm², dsb)
            const isArea = /[²2]$/.test(sel.value.trim());
            const dimWrap = document.getElementById('oi-dimension-wrap');
            if (dimWrap) {
              dimWrap.style.display = isArea ? 'flex' : 'none';
              const dp = document.getElementById('oi-dim-p');
              const dl = document.getElementById('oi-dim-l');
              const res = document.getElementById('oi-dim-result');
              if (dp) dp.value = '';
              if (dl) dl.value = '';
              const dn = document.getElementById('oi-dim-n');
              if (dn) dn.value = '1';
              if (res) res.textContent = '';
              // reset qty when switching satuan
              const qtyInp = document.getElementById('oi-qty');
              if (isArea && qtyInp) qtyInp.value = '';
            }
          }
          function oiCalcDim() {
            const p = parseFloat(document.getElementById('oi-dim-p')?.value) || 0;
            const l = parseFloat(document.getElementById('oi-dim-l')?.value) || 0;
            const n = parseFloat(document.getElementById('oi-dim-n')?.value) || 1;
            const total = p * l * n;
            const qtyInp = document.getElementById('oi-qty');
            if (qtyInp) qtyInp.value = total > 0 ? total : '';
            const res = document.getElementById('oi-dim-result');
            const satSel = document.getElementById('oi-satuan');
            if (res) res.textContent = total > 0 ? `= ${total} ${satSel?.value || ''}` : '';
            const d = document.getElementById('oi-harga-disp');
            if (d && _oiRef && total > 0) d.textContent = idr(_oiRef.harga);
          }
          async function addOrdItem() {
            if (!_oiRef) {
              toast('Pilih item terlebih dahulu');
              return;
            }
            const qty = parseFloat(document.getElementById('oi-qty')?.value) || 1;
            const satSel = document.getElementById('oi-satuan');
            const satWrap = document.getElementById('oi-satuan-wrap');
            const satuan = (_oiTipe === 'material' && satWrap?.style.display !== 'none' && satSel?.value)
              ? satSel.value : null;
            const dimWrap = document.getElementById('oi-dimension-wrap');
            const isDim = dimWrap?.style.display !== 'none';
            const panjang = isDim ? (parseFloat(document.getElementById('oi-dim-p')?.value) || null) : null;
            const lebar   = isDim ? (parseFloat(document.getElementById('oi-dim-l')?.value) || null) : null;
            const jumlah  = isDim ? (parseFloat(document.getElementById('oi-dim-n')?.value) || 1) : null;
            try {
              const saved = await api('POST', `/orders/${_oj.id}/items`, {
                tipe: _oiTipe,
                ref_id: _oiRef.id,
                nama: _oiRef.nama,
                qty,
                satuan,
                panjang,
                lebar,
                jumlah,
                harga_satuan: _oiRef.harga,
                hpp: _oiRef.hpp,
              });
              _ojItems.push(saved);
              _oiRef = null;
              // Reset form item setelah add
              const _si = document.getElementById('oi-search'); if (_si) _si.value = '';
              const _hd = document.getElementById('oi-harga-disp'); if (_hd) _hd.textContent = '—';
              const _sw = document.getElementById('oi-satuan-wrap'); if (_sw) _sw.style.display = 'none';
              const _dw = document.getElementById('oi-dimension-wrap'); if (_dw) _dw.style.display = 'none';
              _updOrdTotal();
              renderOrdModal();
              rOrd();
              rOrdSummary();
              toast('Item ditambahkan');
            } catch {
              toast('Gagal tambah item');
            }
          }
