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

          function openOrdLabelPicker(event) {
            event.stopPropagation();
            const existing = document.getElementById('ord-label-picker');
            if (existing) { existing.remove(); return; }
            const btn = event.currentTarget;
            const picker = document.createElement('div');
            picker.id = 'ord-label-picker';
            picker.style.cssText = 'position:absolute;z-index:9999;background:var(--card);border:1px solid var(--border2);border-radius:8px;padding:8px;min-width:180px;max-height:240px;overflow-y:auto;box-shadow:0 4px 20px rgba(0,0,0,.3)';
            const assignedIds = new Set(_ojLabels.map(l => l.id));
            if (!LABELS.length) {
              picker.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:4px 0">Memuat...</div>';
              api('GET', '/labels').then(d => {
                if (Array.isArray(d)) LABELS = d;
                picker.innerHTML = _buildLabelPickerItems(assignedIds);
              }).catch(() => { picker.innerHTML = '<div style="font-size:12px;color:var(--err)">Gagal memuat</div>'; });
            } else {
              picker.innerHTML = _buildLabelPickerItems(assignedIds);
            }
            const rect = btn.getBoundingClientRect();
            picker.style.top = (rect.bottom + window.scrollY + 4) + 'px';
            picker.style.right = (window.innerWidth - rect.right) + 'px';
            document.body.appendChild(picker);
            const close = (e) => { if (!picker.contains(e.target) && e.target !== btn) { picker.remove(); document.removeEventListener('click', close); } };
            setTimeout(() => document.addEventListener('click', close), 0);
          }

          function _buildLabelPickerItems(assignedIds) {
            if (!LABELS.length) return '<div style="font-size:12px;color:var(--text3);padding:4px 0">Belum ada label. Admin bisa tambah dari Timeline.</div>';
            return LABELS.map(l => {
              const on = assignedIds.has(l.id);
              return `<div style="display:flex;align-items:center;gap:8px;padding:5px 4px;border-radius:5px;cursor:pointer" onclick="toggleOrdLabel('${esc(l.id)}',${!on})" onmouseover="this.style.background='var(--surface)'" onmouseout="this.style.background=''">
                <span style="width:10px;height:10px;border-radius:50%;background:${esc(l.color)};flex-shrink:0"></span>
                <span style="font-size:12px;color:var(--text);flex:1">${esc(l.text)}</span>
                ${on ? `<span style="font-size:10px;color:var(--text3)">✓</span>` : ''}
              </div>`;
            }).join('');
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
              const picker = document.getElementById('ord-label-picker');
              if (picker) picker.innerHTML = _buildLabelPickerItems(new Set(_ojLabels.map(l => l.id)));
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
