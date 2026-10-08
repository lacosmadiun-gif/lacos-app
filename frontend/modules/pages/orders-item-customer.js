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

          // Aturan nomor WA sama dengan worker/modules/whatsapp-phone.js.
          function ordWhatsapp(raw) {
            let d = String(raw || '').replace(/\D/g, '');
            if (d.startsWith('0')) d = '62' + d.slice(1);
            return /^62\d{8,13}$/.test(d) ? d : null;
          }
          function ordHasWhatsapp(o) {
            if (ordWhatsapp(o?.customer_telp)) return true;
            const cust = o?.customer_id ? CUSTOMERS.find((c) => String(c.id) === String(o.customer_id)) : null;
            return Boolean(ordWhatsapp(cust?.telepon));
          }
          // Nomor yang sudah diketik di modal ikut ke pelanggan baru.
          function ordTypedWhatsapp() {
            return ordWhatsapp(document.getElementById('ord-telp-inp')?.value) || ordWhatsapp(_oj?.customer_telp);
          }
          async function ordAddNewCust(nama) {
            if (!nama || !nama.trim()) return;
            ordCustHide();
            try {
              const telepon = ordTypedWhatsapp();
              const newCust = await api('POST', '/customers', { nama: nama.trim(), ...(telepon ? { telepon } : {}) });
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
            const trimmed = String(nama || '').trim();
            let cust = custId
              ? CUSTOMERS.find((c) => String(c.id) === String(custId))
              : CUSTOMERS.find(
                (c) => String(c.nama || '').toLowerCase() === trimmed.toLowerCase(),
              );
            if (!cust && trimmed && !custId) {
              if (!_oj.customer_id) {
                // Walk-in baru: auto-create customer
                try {
                  const telepon = ordTypedWhatsapp();
                  const newCust = await api('POST', '/customers', { nama: trimmed, ...(telepon ? { telepon } : {}) });
                  if (newCust?.id) { CUSTOMERS.unshift(newCust); cust = newCust; }
                } catch { }
              } else {
                // Koreksi nama: update nama customer yang sudah terhubung, jangan unlink
                try {
                  await api('PUT', `/customers/${_oj.customer_id}`, { nama: trimmed });
                  const idx = CUSTOMERS.findIndex(c => String(c.id) === String(_oj.customer_id));
                  if (idx >= 0) CUSTOMERS[idx].nama = trimmed;
                  cust = CUSTOMERS.find(c => String(c.id) === String(_oj.customer_id));
                } catch { }
              }
            }
            // Pelanggan tanpa nomor tidak menghapus nomor yang sudah diketik di order;
            // Worker lalu mengisikannya ke data pelanggan.
            const customerContact = cust ? {
              customer_telp: String(cust.telepon || '').trim() || String(_oj.customer_telp || '').trim() || null,
              customer_email: String(cust.email || '').trim() || null,
            } : {};
            try {
              const updated = await api('PUT', `/orders/${_oj.id}`, {
                customer_id: cust?.id || null,
                customer_nama: trimmed || null,
                ...customerContact,
              });
              _oj = setState('_oj', { ..._oj, ...updated });
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx] = _oj;
              syncOrdRowPatch(_oj.id, {
                customer_id: _oj.customer_id || null,
                customer_nama: _oj.customer_nama || null,
                ...(cust ? {
                  customer_telp: _oj.customer_telp || null,
                  customer_email: _oj.customer_email || null,
                } : {}),
              });
              renderOrdModal(); // Re-evaluate button state after customer update
              rOrd();
            } catch { }
          }
          async function saveOrdTelp(val) {
            if (!_oj) return;
            const trimmed = val.trim();
            if (trimmed === String(_oj.customer_telp || '').trim()) return;
            if (trimmed && !ordWhatsapp(trimmed)) toast('Nomor WhatsApp tidak valid (contoh 0812xxxxxxx)', 'error');
            try {
              await api('PUT', `/orders/${_oj.id}`, { customer_telp: trimmed || null });
              _oj.customer_telp = trimmed || null;
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx].customer_telp = _oj.customer_telp;
              syncOrdRowPatch(_oj.id, { customer_telp: _oj.customer_telp });
              // Worker mengisi nomor ke data pelanggan yang masih kosong; samakan cache lokal.
              const norm = ordWhatsapp(trimmed);
              const cust = norm && _oj.customer_id ? CUSTOMERS.find((c) => String(c.id) === String(_oj.customer_id)) : null;
              if (cust && !String(cust.telepon || '').trim()) cust.telepon = norm;
              // Tombol Konfirmasi bergantung pada nomor ini.
              if (['draft', 'negotiation'].includes(_oj.status)) renderOrdModal();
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
          let _ordTimePortal = null;
          let _ordTimeHour = 9;
          let _ordTimeMinute = 0;
          let _ordTimeMode = 'hour';
          let _ordTimeDragging = false;
          let _ordTimePointerId = null;
          let _ordTimeDragDial = null;

          // Time picker dial ini awalnya terpaku ke deadline order. Sekarang
          // dipakai juga oleh jadwal tayang artikel, jadi id trigger/label/input
          // dan aksi simpannya dipindah ke objek target. Target order didefinisikan
          // di bawah supaya perilaku pemanggil lama persis sama.
          const TIME_DIAL_TARGET_ORDER = {
            triggerId: 'ord-deadline-time-trigger',
            inputId: 'ord-deadline-time-inp',
            labelId: 'ord-deadline-time-label',
            current: () => document.getElementById('ord-deadline-time-inp')?.value || _oj?.deadline_time || '',
            onCommit: (val) => saveOrdDeadlineTime(val),
          };
          let _ordTimeTarget = TIME_DIAL_TARGET_ORDER;

          function _ordTimeNorm(val) {
            const m = String(val || '').match(/^([01]?\d|2[0-3]):([0-5]\d)/);
            if (!m) return '';
            return String(Number(m[1])).padStart(2, '0') + ':' + m[2];
          }

          function _ordTimeEnsurePortal() {
            if (_ordTimePortal) return _ordTimePortal;
            _ordTimePortal = document.createElement('div');
            _ordTimePortal.id = 'ord-time-pop';
            _ordTimePortal.className = 'ord-time-pop';
            document.body.appendChild(_ordTimePortal);
            return _ordTimePortal;
          }

          function _ordTimeLabel() {
            return String(_ordTimeHour).padStart(2, '0') + ':' + String(_ordTimeMinute).padStart(2, '0');
          }

          function _ordTimeDialCell(label, value, angleDeg, active, ring = 'outer') {
            const radius = ring === 'inner' ? 62 : 92;
            const rad = (angleDeg - 90) * Math.PI / 180;
            const x = 50 + Math.cos(rad) * radius / 2.32;
            const y = 50 + Math.sin(rad) * radius / 2.32;
            return `<button type="button" class="ord-time-dial-cell ${ring}${active ? ' on' : ''}" data-value="${value}" style="left:${x}%;top:${y}%" tabindex="-1">${label}</button>`;
          }

          function _ordTimeHandAngle() {
            return _ordTimeMode === 'hour' ? (_ordTimeHour % 12) * 30 : _ordTimeMinute * 6;
          }

          function _ordTimeHandWidth() {
            return _ordTimeMode === 'hour' && (_ordTimeHour === 0 || _ordTimeHour > 12) ? 50 : 76;
          }

          function _ordTimeSyncDom() {
            const pop = _ordTimePortal;
            if (!pop) return;
            const isHourMode = _ordTimeMode === 'hour';
            const title = pop.querySelector('.ord-time-title');
            const displayParts = pop.querySelectorAll('.ord-time-display-part');
            const hand = pop.querySelector('.ord-time-hand');
            if (title) title.textContent = isHourMode ? 'Pilih Jam' : 'Pilih Menit';
            if (displayParts[0]) {
              displayParts[0].textContent = String(_ordTimeHour).padStart(2, '0');
              displayParts[0].classList.toggle('on', isHourMode);
            }
            if (displayParts[1]) {
              displayParts[1].textContent = String(_ordTimeMinute).padStart(2, '0');
              displayParts[1].classList.toggle('on', !isHourMode);
            }
            if (hand) {
              hand.style.width = _ordTimeHandWidth() + 'px';
              hand.style.transform = `rotate(${_ordTimeHandAngle() - 90}deg)`;
            }
            pop.querySelectorAll('.ord-time-dial-cell').forEach((cell) => {
              const value = Number(cell.dataset.value || 0);
              cell.classList.toggle('on', isHourMode ? value === _ordTimeHour : value === _ordTimeMinute);
            });
          }

          function _ordTimeRender() {
            const pop = _ordTimeEnsurePortal();
            const isHourMode = _ordTimeMode === 'hour';
            let cells = '';
            if (isHourMode) {
              const outerHours = Array.from({ length: 12 }, (_, i) => i + 1);
              const innerHours = [0, ...Array.from({ length: 11 }, (_, i) => i + 13)];
              cells = outerHours.map(h =>
                _ordTimeDialCell(String(h), h, (h % 12) * 30, h === _ordTimeHour, 'outer')
              ).join('') + innerHours.map(h =>
                _ordTimeDialCell(String(h).padStart(2, '0'), h, (h % 12) * 30, h === _ordTimeHour, 'inner')
              ).join('');
            } else {
              cells = Array.from({ length: 12 }, (_, i) => {
                const m = i * 5;
                return _ordTimeDialCell(String(m).padStart(2, '0'), m, m * 6, m === _ordTimeMinute);
              }).join('');
            }
            pop.innerHTML = `
              <div class="ord-time-top">
                <div class="ord-time-title">${isHourMode ? 'Pilih Jam' : 'Pilih Menit'}</div>
                <div class="ord-time-display">
                  <button type="button" class="ord-time-display-part${isHourMode ? ' on' : ''}" onclick="_ordTimeSetMode('hour')">${String(_ordTimeHour).padStart(2, '0')}</button>
                  <span>:</span>
                  <button type="button" class="ord-time-display-part${!isHourMode ? ' on' : ''}" onclick="_ordTimeSetMode('minute')">${String(_ordTimeMinute).padStart(2, '0')}</button>
                </div>
              </div>
              <div class="ord-time-dial" onpointerdown="_ordTimePointerDown(event)">
                <div class="ord-time-hand" style="width:${_ordTimeHandWidth()}px;transform:rotate(${_ordTimeHandAngle() - 90}deg)"></div>
                <div class="ord-time-hand-dot"></div>
                ${cells}
              </div>`;
          }

          // Dipakai modal order (deadline). Pemanggil lain kirim target sendiri
          // lewat timeDialToggle().
          function ordTimeToggle(event) {
            timeDialToggle(event, TIME_DIAL_TARGET_ORDER);
          }

          function timeDialToggle(event, target) {
            event?.stopPropagation?.();
            const tgt = target || _ordTimeTarget;
            const btn = document.getElementById(tgt.triggerId);
            if (!btn || btn.disabled) return;
            const pop = _ordTimeEnsurePortal();
            if (pop.classList.contains('on') && _ordTimeTarget === tgt) {
              timeDialClose();
              return;
            }
            timeDialClose();
            _ordTimeTarget = tgt;
            const current = _ordTimeNorm(tgt.current?.() || '');
            if (current) {
              const [h, m] = current.split(':').map(Number);
              const roundedMinute = Math.min(55, Math.round(m / 5) * 5);
              _ordTimeHour = h;
              _ordTimeMinute = roundedMinute;
            }
            _ordTimeMode = 'hour';
            _ordTimeRender();
            const r = btn.getBoundingClientRect();
            pop.classList.add('on');
            btn.classList.add('open');
            const popW = pop.offsetWidth || 316;
            const popH = pop.offsetHeight || 348;
            let left = r.left;
            let top = r.bottom + 6;
            if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
            if (top + popH > window.innerHeight - 8) top = r.top - popH - 6;
            pop.style.left = Math.max(8, left) + 'px';
            pop.style.top = Math.max(8, top) + 'px';
          }

          function timeDialClose() {
            if (_ordTimePortal) _ordTimePortal.classList.remove('on');
            document.getElementById(_ordTimeTarget.triggerId)?.classList.remove('open');
          }

          // Nama lama dipertahankan — masih dipanggil dari modal order.
          function ordTimeClose() { timeDialClose(); }

          function _ordTimeSetMode(mode) {
            _ordTimeMode = mode === 'minute' ? 'minute' : 'hour';
            _ordTimeRender();
          }

          function _ordTimePickFromPointer(event, commit = false) {
            const targetDial = event.target?.closest?.('.ord-time-dial');
            const dial = _ordTimeDragDial || document.querySelector('#ord-time-pop .ord-time-dial') || targetDial;
            if (!dial) return;
            const rect = dial.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dx = event.clientX - cx;
            const dy = event.clientY - cy;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const deg = (Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360;
            if (_ordTimeMode === 'hour') {
              let hour = Math.round(deg / 30) % 12;
              const innerRing = distance < rect.width * 0.31;
              if (innerRing) hour = hour === 0 ? 0 : hour + 12;
              else hour = hour === 0 ? 12 : hour;
              _ordTimeHour = hour;
              if (commit) {
                _ordTimeMode = 'minute';
                _ordTimeRender();
              } else {
                _ordTimeSyncDom();
              }
              return;
            }
            _ordTimeMinute = (Math.round(deg / 30) * 5) % 60;
            _ordTimeSyncDom();
            if (commit) {
              _ordTimeCommitMinute();
            }
          }

          function _ordTimePointerDown(event) {
            if (!event.isPrimary) return;
            event.preventDefault();
            event.stopPropagation();
            _ordTimeDragging = true;
            _ordTimePointerId = event.pointerId;
            _ordTimeDragDial = event.currentTarget;
            _ordTimeDragDial.classList.add('dragging');
            _ordTimeDragDial.setPointerCapture?.(event.pointerId);
            _ordTimePickFromPointer(event, false);
          }

          function _ordTimePointerMove(event) {
            if (!_ordTimeDragging) return;
            if (_ordTimePointerId !== null && event.pointerId !== _ordTimePointerId) return;
            event.preventDefault();
            event.stopPropagation();
            _ordTimePickFromPointer(event, false);
          }

          function _ordTimePointerUp(event) {
            if (!_ordTimeDragging) return;
            if (_ordTimePointerId !== null && event.pointerId !== _ordTimePointerId) return;
            event.preventDefault();
            event.stopPropagation();
            const shouldCommit = event.type !== 'pointercancel';
            if (_ordTimeDragDial?.hasPointerCapture?.(event.pointerId)) {
              _ordTimeDragDial.releasePointerCapture(event.pointerId);
            }
            _ordTimeDragDial?.classList.remove('dragging');
            _ordTimeDragging = false;
            _ordTimePointerId = null;
            if (shouldCommit) _ordTimePickFromPointer(event, true);
            _ordTimeDragDial = null;
          }

          function _ordTimeSetHour(hour) {
            _ordTimeHour = Math.max(0, Math.min(23, Number(hour) || 0));
            _ordTimeMode = 'minute';
            _ordTimeRender();
          }

          function _ordTimeSetMinute(minute) {
            _ordTimeMinute = Number(minute) || 0;
            _ordTimeRender();
            _ordTimeCommitMinute();
          }

          function _ordTimeCommitMinute() {
            const picked = _ordTimeLabel();
            const tgt = _ordTimeTarget;
            const hidden = document.getElementById(tgt.inputId);
            const label = document.getElementById(tgt.labelId);
            const trigger = document.getElementById(tgt.triggerId);
            if (hidden) hidden.value = picked;
            if (label) label.textContent = picked;
            trigger?.classList.remove('ph');
            setTimeout(async () => {
              timeDialClose();
              await tgt.onCommit?.(picked);
            }, 120);
          }

          async function saveOrdDeadlineTime(val) {
            if (!_oj) return;
            const clean = _ordTimeNorm(val);
            try {
              await api('PUT', `/orders/${_oj.id}`, { deadline_time: clean || null });
              _oj.deadline_time = clean || null;
              const idx = ORDERS.findIndex((o) => o.id === _oj.id);
              if (idx >= 0) ORDERS[idx].deadline_time = _oj.deadline_time;
              syncOrdRowPatch(_oj.id, { deadline_time: _oj.deadline_time });
              renderOrdModal();
              rOrd();
            } catch { }
          }

          if (!window._ordTimeOutsideBound) {
            window._ordTimeOutsideBound = true;
            document.addEventListener('click', (event) => {
              if (_ordTimePortal?.classList.contains('on')
                && !event.target.closest('#ord-time-pop')
                && !event.target.closest('.ord-time-wrap')) {
                timeDialClose();
              }
            }, true);
            document.addEventListener('pointermove', _ordTimePointerMove, true);
            document.addEventListener('pointerup', _ordTimePointerUp, true);
            document.addEventListener('pointercancel', _ordTimePointerUp, true);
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
              if (mat?.v1 && mat?.u1) opts.push({ val: mat.u1, hj: mat.hj1 || round2(hj / mat.v1) });
              if (mat?.v2 && mat?.u2) opts.push({ val: mat.u2, hj: mat.hj2 || round2(hj / mat.v2) });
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
            const satuan = _oiTipe === 'material'
              ? ((satWrap?.style.display !== 'none' && satSel?.value) ? satSel.value : (_oiRef?.u || null))
              : null;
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
