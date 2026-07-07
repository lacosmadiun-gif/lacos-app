          // Dipanggil dari Quill saat editor Catatan/Deskripsi blur (lihat initOrdCatEditor di
          // orders-detail-modal.js). Autosave senyap kalau sukses (kayak Trello) — cuma toast kalau gagal.
          async function saveOrdCatatan(val) {
            try {
              await api('PUT', `/orders/${_oj.id}`, { catatan: val || null });
              _oj.catatan = val;
              const i = ORDERS.findIndex((o) => o.id === _oj.id);
              if (i >= 0) ORDERS[i].catatan = val;
              syncTimelineOrderSideData();
            } catch {
              toast('Gagal menyimpan catatan', 'error');
            }
          }
          function _renderOrdLabelPills() {
            if (!_ojLabels.length) return '<span style="font-size:11px;color:var(--text3)">Belum ada label</span>';
            return _ojLabels.map(l => `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;padding:2px 8px;border-radius:20px;background:${esc(l.color)}22;color:${esc(l.color)};border:1px solid ${esc(l.color)}55;font-weight:600;cursor:pointer" onclick="toggleOrdLabel('${esc(l.id)}',false)">${esc(l.text)} <span style="opacity:.7">×</span></span>`).join('');
          }

          const _LABEL_COLORS = ['#ef4444','#f97316','#eab308','#22c55e','#06b6d4','#3b82f6','#6366f1','#a855f7','#ec4899','#14b8a6','#84cc16','#6b7280'];

          function openOrdLabelPicker(event) {
            event.stopPropagation();
            const existing = document.getElementById('ord-label-picker');
            if (existing) { existing.remove(); return; }
            const btn = event.currentTarget;
            const picker = document.createElement('div');
            picker.id = 'ord-label-picker';
            picker.style.cssText = 'position:absolute;z-index:9999;background:var(--card);border:1px solid var(--border2);border-radius:8px;padding:10px;min-width:210px;max-height:360px;overflow-y:auto;box-shadow:0 4px 20px rgba(0,0,0,.3)';
            picker.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:4px 0">Memuat...</div>';
            const rect = btn.getBoundingClientRect();
            picker.style.top = (rect.bottom + window.scrollY + 4) + 'px';
            picker.style.right = (window.innerWidth - rect.right) + 'px';
            document.body.appendChild(picker);
            const close = (e) => { if (!picker.contains(e.target) && e.target !== btn) { picker.remove(); document.removeEventListener('click', close); } };
            setTimeout(() => document.addEventListener('click', close), 0);
            if (!LABELS.length) {
              api('GET', '/labels').then(d => { if (Array.isArray(d)) LABELS = d; _renderPickerList(); }).catch(() => { picker.innerHTML = '<div style="font-size:12px;color:var(--err)">Gagal memuat</div>'; });
            } else {
              _renderPickerList();
            }
          }

          function _renderPickerList() {
            const picker = document.getElementById('ord-label-picker');
            if (!picker) return;
            const assignedIds = new Set(_ojLabels.map(l => l.id));
            const admin = isAdmin();
            let rows = '';
            if (!LABELS.length) {
              rows = '<div style="font-size:12px;color:var(--text3);padding:4px 0">Belum ada label.</div>';
            } else {
              rows = LABELS.map(l => {
                const on = assignedIds.has(l.id);
                const editBtn = admin
                  ? `<span style="font-size:11px;color:var(--text3);padding:2px 5px;border-radius:3px;cursor:pointer;line-height:1" onclick="event.stopPropagation();_pickerEditMode('${esc(l.id)}')" onmouseover="this.style.background='var(--border)'" onmouseout="this.style.background=''">✏</span>`
                  : '';
                return `<div style="display:flex;align-items:center;gap:8px;padding:5px 4px;border-radius:5px;cursor:pointer" onclick="toggleOrdLabel('${esc(l.id)}',${!on})" onmouseover="this.style.background='var(--surface)'" onmouseout="this.style.background=''">
                  <span style="width:10px;height:10px;border-radius:50%;background:${esc(l.color)};flex-shrink:0"></span>
                  <span style="font-size:12px;color:var(--text);flex:1">${esc(l.text)}</span>
                  <span style="width:14px;text-align:center;font-size:10px;color:var(--text3)">${on ? '✓' : ''}</span>
                  ${editBtn}
                </div>`;
              }).join('');
            }
            const createRow = admin
              ? `<div style="border-top:1px solid var(--border);margin-top:4px;padding-top:6px">
                  <div style="font-size:11px;color:var(--blue);cursor:pointer;padding:3px 4px;border-radius:4px" onclick="_pickerCreateMode()" onmouseover="this.style.background='var(--surface)'" onmouseout="this.style.background=''">+ Buat label baru</div>
                </div>`
              : '';
            picker.innerHTML = `<div style="display:flex;flex-direction:column;gap:2px">${rows}</div>${createRow}`;
          }

          function _pickerEditMode(id) {
            const picker = document.getElementById('ord-label-picker');
            if (!picker) return;
            const label = LABELS.find(l => l.id === id);
            if (!label) return;
            picker.innerHTML = _buildPickerForm(label.text, label.color, 'edit', id);
          }

          function _pickerCreateMode() {
            const picker = document.getElementById('ord-label-picker');
            if (!picker) return;
            picker.innerHTML = _buildPickerForm('', _LABEL_COLORS[5], 'create', null);
          }

          function _buildPickerForm(text, selectedColor, mode, id) {
            const colorDots = _LABEL_COLORS.map(c => {
              const sel = c === selectedColor;
              return `<span style="display:inline-block;width:22px;height:22px;border-radius:50%;background:${c};cursor:pointer;box-sizing:border-box;border:2px solid ${sel ? '#fff' : 'transparent'};outline:${sel ? '2px solid var(--text2)' : '2px solid transparent'};outline-offset:0" onclick="_pickerSelectColor('${c}',this)"></span>`;
            }).join('');
            const saveBtn = mode === 'edit'
              ? `<button class="btn btn-ghost btn-sm" style="color:var(--err);flex:1" onclick="_pickerDeleteLabel('${id}')">Hapus</button>
                 <button class="btn btn-acc btn-sm" style="flex:2" onclick="_pickerSaveEdit('${id}')">Simpan</button>`
              : `<button class="btn btn-acc btn-sm" style="width:100%" onclick="_pickerSaveNew()">Buat Label</button>`;
            return `<div style="display:flex;flex-direction:column;gap:10px">
              <div style="display:flex;align-items:center;gap:8px">
                <span style="font-size:11px;color:var(--blue);cursor:pointer;padding:2px 4px;border-radius:3px" onclick="_renderPickerList()" onmouseover="this.style.background='var(--surface)'" onmouseout="this.style.background=''">← Kembali</span>
                <span style="font-size:12px;font-weight:600;color:var(--text)">${mode === 'edit' ? 'Edit label' : 'Buat label baru'}</span>
              </div>
              <input id="lp-text" class="inp" value="${esc(text)}" placeholder="Nama label..." style="font-size:13px;padding:7px 10px">
              <div>
                <div style="font-size:10px;color:var(--text3);margin-bottom:6px;font-weight:700;text-transform:uppercase;letter-spacing:.5px">Warna</div>
                <div id="lp-color-wrap" style="display:flex;flex-wrap:wrap;gap:6px">${colorDots}</div>
                <input type="hidden" id="lp-color" value="${esc(selectedColor)}">
              </div>
              <div style="display:flex;gap:6px">${saveBtn}</div>
            </div>`;
          }

          function _pickerSelectColor(color, el) {
            document.getElementById('lp-color').value = color;
            document.querySelectorAll('#lp-color-wrap span').forEach(s => {
              s.style.border = '2px solid transparent';
              s.style.outline = '2px solid transparent';
            });
            el.style.border = '2px solid #fff';
            el.style.outline = '2px solid var(--text2)';
          }

          async function _pickerSaveNew() {
            const text = document.getElementById('lp-text')?.value?.trim();
            const color = document.getElementById('lp-color')?.value || '#6366f1';
            if (!text) return;
            try {
              const d = await api('POST', '/labels', { text, color });
              if (d?.id) { LABELS = [...LABELS, d]; _renderPickerList(); }
            } catch { toast('Gagal tambah label', 'error'); }
          }

          async function _pickerSaveEdit(id) {
            const text = document.getElementById('lp-text')?.value?.trim();
            const color = document.getElementById('lp-color')?.value;
            if (!text) return;
            try {
              await api('PUT', `/labels/${id}`, { text, color });
              LABELS = LABELS.map(l => l.id === id ? { ...l, text, color } : l);
              _ojLabels = _ojLabels.map(l => l.id === id ? { ...l, text, color } : l);
              TIMELINE_ORDERS.forEach(o => { if (Array.isArray(o.labels)) o.labels = o.labels.map(l => l.id === id ? { ...l, text, color } : l); });
              rTimeline();
              const wrap = document.getElementById('ord-labels-wrap');
              if (wrap) wrap.innerHTML = _renderOrdLabelPills();
              _renderPickerList();
            } catch { toast('Gagal update label', 'error'); }
          }

          async function _pickerDeleteLabel(id) {
            try {
              await api('DELETE', `/labels/${id}`);
              LABELS = LABELS.filter(l => l.id !== id);
              _ojLabels = _ojLabels.filter(l => l.id !== id);
              TIMELINE_ORDERS.forEach(o => { if (Array.isArray(o.labels)) o.labels = o.labels.filter(l => l.id !== id); });
              rTimeline();
              const wrap = document.getElementById('ord-labels-wrap');
              if (wrap) wrap.innerHTML = _renderOrdLabelPills();
              _renderPickerList();
            } catch { toast('Gagal hapus label', 'error'); }
          }

          async function toggleOrdLabel(labelId, assign) {
            if (!_oj) return;
            try {
              if (assign) {
                await api('POST', `/orders/${_oj.id}/labels`, { label_id: labelId });
                const label = LABELS.find(l => l.id === labelId);
                if (label && !_ojLabels.find(l => l.id === labelId)) _ojLabels = [..._ojLabels, label];
              } else {
                await api('DELETE', `/orders/${_oj.id}/labels/${labelId}`);
                _ojLabels = _ojLabels.filter(l => l.id !== labelId);
              }
              const wrap = document.getElementById('ord-labels-wrap');
              if (wrap) wrap.innerHTML = _renderOrdLabelPills();
              // update picker jika terbuka
              _renderPickerList();
              // update TIMELINE_ORDERS cache supaya card langsung update
              const tIdx = TIMELINE_ORDERS.findIndex(o => o.id === _oj.id);
              if (tIdx >= 0) TIMELINE_ORDERS[tIdx].labels = [..._ojLabels];
              rTimeline();
            } catch {
              toast('Gagal update label', 'error');
            }
          }

          async function saveOrdAssignedUser(val) {
            if (!_oj) return;
            const userId = val || null;
            try {
              await api('PUT', `/orders/${_oj.id}`, { assigned_user_id: userId });
              _oj = setState('_oj', { ..._oj, assigned_user_id: userId });
              const i = ORDERS.findIndex(o => o.id === _oj.id);
              if (i >= 0) ORDERS[i].assigned_user_id = userId;
              syncOrdRowPatch(_oj.id, { assigned_user_id: userId });
            } catch {
              toast('Gagal menyimpan penanggungjawab', 'error');
            }
          }
          async function saveOrdType(val) {
            if (!_oj) return;
            try {
              const updated = await api('PUT', `/orders/${_oj.id}`, { order_type: val });
              _oj = setState('_oj', { ..._oj, ...updated });
              const i = ORDERS.findIndex(o => o.id === _oj.id);
              if (i >= 0) ORDERS[i].order_type = val;
              syncOrdRowPatch(_oj.id, { order_type: val });
              renderOrdModal();
              rOrd();
            } catch { }
          }
