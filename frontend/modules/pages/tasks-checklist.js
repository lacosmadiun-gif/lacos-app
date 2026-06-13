          // ── TASKS ──────────────────────────────────────────────
          let TASKS = [];
          let _taskFilter = 'all';
          let _taskQ = '';
          let _taskEditId = null;
          let _taskBlockId = null;

          const TASK_STATUS_LABEL = { todo: 'Todo', in_progress: 'Dikerjakan', blocked: 'Blocked', done: 'Selesai' };
          const TASK_PRIORITY_LABEL = { low: 'Rendah', normal: 'Normal', high: 'Tinggi' };

          function taskStatusBadge(status, blockedReason) {
            const map = {
              todo:        'background:var(--bg2);color:var(--text2)',
              in_progress: 'background:#1e3a5f;color:#60a5fa',
              blocked:     'background:#3b1a1a;color:var(--danger-soft)',
              done:        'background:#14311f;color:#4ade80',
            };
            const label = TASK_STATUS_LABEL[status] || status;
            const style = map[status] || 'background:var(--bg2);color:var(--text2)';
            const tip   = status === 'blocked' && blockedReason ? ` title="${esc(blockedReason)}"` : '';
            return `<span style="font-size:11px;padding:2px 8px;border-radius:4px;font-weight:600;${style}"${tip}>${label}</span>`;
          }

          function taskPriorityBadge(priority) {
            const map = {
              high:   'color:#f97316',
              normal: 'color:var(--text2)',
              low:    'color:var(--text3)',
            };
            return `<span style="font-size:12px;${map[priority] || ''}">${TASK_PRIORITY_LABEL[priority] || priority}</span>`;
          }

          function taskDueCell(t) {
            if (!t.due_at) return '<span style="color:var(--text3);font-size:12px">—</span>';
            const due  = new Date(t.due_at);
            const now  = new Date();
            const diff = Math.ceil((due - now) / (1000 * 60 * 60 * 24));
            const fmt  = due.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
            if (t.status === 'done') return `<span style="font-size:12px;color:var(--text3)">${fmt}</span>`;
            if (diff < 0)  return `<span style="font-size:12px;color:var(--danger-soft);font-weight:600">${fmt} (${Math.abs(diff)}h terlambat)</span>`;
            if (diff === 0) return `<span style="font-size:12px;color:#f97316;font-weight:600">${fmt} (Hari ini)</span>`;
            if (diff <= 3)  return `<span style="font-size:12px;color:#fbbf24;font-weight:600">${fmt} (${diff}h lagi)</span>`;
            return `<span style="font-size:12px;color:var(--text2)">${fmt}</span>`;
          }

          function setTaskFilter(f) {
            _taskFilter = f;
            document.querySelectorAll('#task-tabs .ord-tab').forEach(b => b.classList.remove('on'));
            const idx = ['all','todo','in_progress','blocked','done','overdue','my_role'];
            const btn = document.querySelectorAll('#task-tabs .ord-tab')[idx.indexOf(f)];
            if (btn) btn.classList.add('on');
            loadTasks().then(rTasks);
          }

          async function loadTasks() {
            const params = new URLSearchParams();
            if (_taskFilter === 'my_role') {
              params.set('role', _userRole);
            } else if (['overdue', 'today', 'week'].includes(_taskFilter)) {
              params.set('due', _taskFilter);
            } else if (_taskFilter !== 'all') {
              params.set('status', _taskFilter);
            }
            const data = await api('GET', '/tasks?' + params.toString());
            TASKS = Array.isArray(data) ? data : [];
            return TASKS;
          }

          function rTasks() {
            const body = document.getElementById('task-body');
            if (!body) return;
            const q = (_taskQ || '').toLowerCase().trim();
            let list = TASKS;
            if (q) {
              list = list.filter(t =>
                (t.title || '').toLowerCase().includes(q) ||
                (t.entity_data?.nomor_order || '').toLowerCase().includes(q) ||
                (t.entity_data?.customer_nama || '').toLowerCase().includes(q) ||
                (t.assigned_role || '').toLowerCase().includes(q) ||
                (t.assigned_user?.nama || '').toLowerCase().includes(q)
              );
            }
            if (!list.length) {
              body.innerHTML = `<div style="text-align:center;padding:36px;color:var(--text3);font-size:13px">${
                TASKS.length && q ? 'Tidak ada task yang cocok dengan pencarian' : 'Belum ada task'
              }</div>`;
              return;
            }
            body.innerHTML = `<div style="overflow-x:auto"><table class="tbl" style="min-width:700px">
              <thead><tr>
                <th style="min-width:180px">Judul</th>
                <th>Order</th>
                <th>Ditugaskan</th>
                <th>Prioritas</th>
                <th>Status</th>
                <th>Tenggat</th>
                <th></th>
              </tr></thead>
              <tbody>${list.map(t => `
                <tr>
                  <td>
                    <div style="font-size:13px;font-weight:600">${esc(t.title)}</div>
                    ${t.description ? `<div style="font-size:11px;color:var(--text3);margin-top:2px">${esc(t.description.slice(0,70))}${t.description.length > 70 ? '…' : ''}</div>` : ''}
                    ${t.status === 'blocked' && t.blocked_reason ? `<div style="font-size:11px;color:var(--danger-soft);margin-top:3px">Blocked: ${esc(t.blocked_reason)}</div>` : ''}
                  </td>
                  <td style="font-size:12px">
                    ${t.entity_data
                      ? `<div style="font-weight:600">${esc(t.entity_data.nomor_order || '')}</div>
                         <div style="color:var(--text3)">${esc(t.entity_data.customer_nama || '')}</div>`
                      : `<span style="color:var(--text3)">${esc(t.entity_type)}</span>`}
                  </td>
                  <td>
                    ${t.assigned_user
                      ? `<span style="font-size:12px">${esc(t.assigned_user.nama)}</span>`
                      : t.assigned_role
                        ? `<span style="font-size:11px;padding:2px 7px;border-radius:4px;background:var(--bg2);color:var(--text2)">${esc(t.assigned_role)}</span>`
                        : '<span style="color:var(--text3);font-size:12px">—</span>'}
                  </td>
                  <td>${taskPriorityBadge(t.priority)}</td>
                  <td>${taskStatusBadge(t.status, t.blocked_reason)}</td>
                  <td>${taskDueCell(t)}</td>
                  <td>
                    <div style="display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap">
                      ${t.status !== 'done'
                        ? `<button class="btn btn-sm btn-ghost" onclick="completeTask('${t.id}')">Selesai</button>` : ''}
                      ${t.status !== 'blocked' && t.status !== 'done'
                        ? `<button class="btn btn-sm btn-ghost" onclick="openBlockTask('${t.id}')">Block</button>` : ''}
                      ${t.status === 'blocked'
                        ? `<button class="btn btn-sm btn-ghost" onclick="unblockTask('${t.id}')">Unblock</button>` : ''}
                      <button class="btn btn-sm btn-ghost" onclick="openEditTask('${t.id}')">Edit</button>
                      <button class="btn btn-sm btn-ghost" style="color:var(--danger)" onclick="deleteTaskConfirm('${t.id}','${esc(t.title)}')">Hapus</button>
                    </div>
                  </td>
                </tr>`).join('')}
              </tbody>
            </table></div>`;
          }

          // ── CHECKLIST (per-order, di order modal) ──────────────
          function syncTimelineOrderMeta(extra = {}) {
            if (!_oj?.id) return;
            const i = TIMELINE_ORDERS.findIndex(o => o.id === _oj.id);
            if (i < 0) return;
            TIMELINE_ORDERS[i] = { ...TIMELINE_ORDERS[i], ...extra };
            if (document.querySelector('.page.on')?.id === 'page-timeline') rTimeline();
          }

          function syncTimelineOrderSideData() {
            if (!_oj?.id) return;
            const taskCount = Array.isArray(_ojTasks) ? _ojTasks.length : 0;
            const taskDoneCount = Array.isArray(_ojTasks) ? _ojTasks.filter(t => t.status === 'done').length : 0;
            const attachmentCount = Array.isArray(_ojAttachments) ? _ojAttachments.length : 0;
            const imageAttachment = Array.isArray(_ojAttachments) ? _ojAttachments.find(a => {
              const name = String(a.file_name || a.name || '').toLowerCase();
              const mime = String(a.mime_type || a.type || '').toLowerCase();
              return mime.startsWith('image/') || /\.(avif|gif|jpe?g|png|webp)$/i.test(name);
            }) : null;
            syncTimelineOrderMeta({
              catatan: _oj.catatan || null,
              has_catatan: !!(_oj.catatan && String(_oj.catatan).trim()),
              task_count: taskCount,
              task_done_count: taskDoneCount,
              attachment_count: attachmentCount,
              attachment_thumb: imageAttachment ? {
                id: imageAttachment.id,
                url: imageAttachment.url || null,  // R2 URL if available; proxy fallback computed in render
                file_name: imageAttachment.file_name || imageAttachment.name || 'Lampiran gambar',
              } : null,
            });
          }

          async function addChecklistItem(orderId) {
            const inp = document.getElementById('ck-new-input');
            if (!inp) return;
            const title = inp.value.trim();
            if (!title) return;
            inp.disabled = true;
            const task = await api('POST', '/tasks', { entity_type: 'order', entity_id: orderId, title });
            if (task?.id) {
              _ojTasks = [...(_ojTasks || []), task];
              inp.value = '';
              syncTimelineOrderSideData();
              renderOrdModal();
            }
            inp.disabled = false;
          }

          function odRailTab(btn, pane) {
            const rail = btn.closest('.od-split-rail');
            if (!rail) return;
            rail.querySelectorAll('.od-rail-tab-btn').forEach(b => b.classList.toggle('on', b === btn));
            rail.querySelectorAll('.od-rail-tab-pane').forEach(p => p.classList.toggle('on', p.id === 'od-rtab-' + pane));
          }

          async function toggleChecklistItem(taskId, checked) {
            const updated = checked
              ? await api('POST', `/tasks/${taskId}/complete`)
              : await api('PATCH', `/tasks/${taskId}`, { status: 'todo' });
            if (updated?.id) {
              _ojTasks = _ojTasks.map(t => t.id === taskId ? updated : t);
              syncTimelineOrderSideData();
              renderOrdModal();
            }
          }

          async function deleteChecklistItem(taskId) {
            await api('DELETE', `/tasks/${taskId}`);
            _ojTasks = (_ojTasks || []).filter(t => t.id !== taskId);
            syncTimelineOrderSideData();
            renderOrdModal();
          }

          function openAddTask(orderId) {
            _taskEditId = null;
            document.getElementById('mo-task-title').textContent = 'Buat Task';
            document.getElementById('task-title').value = '';
            document.getElementById('task-desc').value = '';
            document.getElementById('task-priority').value = 'normal';
            document.getElementById('task-role').value = '';
            document.getElementById('task-due').value = '';
            document.getElementById('task-order-results').style.display = 'none';
            if (orderId) {
              // Pre-fill dari order yang sedang dibuka
              const ord = (_oj && _oj.id === orderId) ? _oj : ORDERS.find(o => o.id === orderId);
              document.getElementById('task-entity-id').value = orderId;
              document.getElementById('task-order-search').value = ord ? ord.nomor_order : orderId;
            } else {
              document.getElementById('task-order-search').value = '';
              document.getElementById('task-entity-id').value = '';
            }
            oModal('mo-task');
          }

          function openEditTask(id) {
            const t = TASKS.find(x => x.id === id);
            if (!t) return;
            _taskEditId = id;
            document.getElementById('mo-task-title').textContent = 'Edit Task';
            document.getElementById('task-title').value = t.title || '';
            document.getElementById('task-desc').value = t.description || '';
            document.getElementById('task-order-search').value = t.entity_data?.nomor_order || t.entity_id || '';
            document.getElementById('task-entity-id').value = t.entity_id || '';
            document.getElementById('task-priority').value = t.priority || 'normal';
            document.getElementById('task-role').value = t.assigned_role || '';
            document.getElementById('task-due').value = t.due_at ? t.due_at.slice(0, 16) : '';
            document.getElementById('task-order-results').style.display = 'none';
            oModal('mo-task');
          }

          async function searchTaskOrders(q) {
            const res = document.getElementById('task-order-results');
            if (!q || q.length < 2) { res.style.display = 'none'; return; }
            const data = await api('GET', `/orders?nomor_order=like.*${encodeURIComponent(q)}*&select=id,nomor_order,customer_nama&limit=8`).catch(() => []);
            const list = Array.isArray(data) ? data : [];
            if (!list.length) { res.style.display = 'none'; return; }
            res.style.display = 'block';
            res.innerHTML = list.map(o => `
              <div onclick="selectTaskOrder('${o.id}','${esc(o.nomor_order)}','${esc(o.customer_nama || '')}')"
                style="padding:6px 10px;cursor:pointer;border-radius:6px;font-size:12px"
                onmouseover="this.style.background='var(--bg2)'" onmouseout="this.style.background=''">
                <span style="font-weight:600">${esc(o.nomor_order)}</span>
                <span style="color:var(--text3);margin-left:6px">${esc(o.customer_nama || '')}</span>
              </div>`).join('');
          }

          function selectTaskOrder(id, nomor, customer) {
            document.getElementById('task-entity-id').value = id;
            document.getElementById('task-order-search').value = `${nomor}${customer ? ' – ' + customer : ''}`;
            document.getElementById('task-order-results').style.display = 'none';
          }

          async function saveTask() {
            const title = document.getElementById('task-title').value.trim();
            if (!title) { toast('Judul task wajib diisi', 'error'); return; }
            const entityId = document.getElementById('task-entity-id').value.trim();
            if (!entityId && !_taskEditId) { toast('Pilih order terlebih dahulu', 'error'); return; }
            const btn = document.getElementById('task-save-btn');
            btn.disabled = true; btn.textContent = 'Menyimpan…';
            try {
              const payload = {
                title,
                description: document.getElementById('task-desc').value.trim() || null,
                assigned_role: document.getElementById('task-role').value || null,
                priority: document.getElementById('task-priority').value,
                due_at: document.getElementById('task-due').value ? new Date(document.getElementById('task-due').value).toISOString() : null,
              };
              if (!_taskEditId) {
                payload.entity_type = 'order';
                payload.entity_id   = entityId;
              }
              if (_taskEditId) {
                await api('PATCH', `/tasks/${_taskEditId}`, payload);
                toast('Task diperbarui');
              } else {
                await api('POST', '/tasks', payload);
                toast('Task dibuat');
              }
              cModal('mo-task');
              // Refresh order detail modal jika task ini untuk order yang sedang dibuka
              if (_oj && _oj.id === entityId) {
                api('GET', `/tasks?entity_type=order&entity_id=${entityId}`).then(td => {
                  _ojTasks = Array.isArray(td) ? td : [];
                  renderOrdModal();
                }).catch(() => {});
              }
              await loadTasks();
              rTasks();
            } catch(e) {
              toast(e.message || 'Gagal menyimpan task', 'error');
            } finally {
              btn.disabled = false; btn.textContent = 'Simpan';
            }
          }

          async function completeTask(id) {
            try {
              await api('POST', `/tasks/${id}/complete`);
              toast('Task selesai');
              await loadTasks(); rTasks();
            } catch(e) { toast(e.message || 'Gagal', 'error'); }
          }

          function openBlockTask(id) {
            _taskBlockId = id;
            document.getElementById('task-block-reason').value = '';
            oModal('mo-task-block');
          }

          async function submitBlockTask() {
            const reason = document.getElementById('task-block-reason').value.trim();
            if (!reason) { toast('Alasan block wajib diisi', 'error'); return; }
            const btn = document.getElementById('task-block-btn');
            btn.disabled = true;
            try {
              await api('POST', `/tasks/${_taskBlockId}/block`, { reason });
              toast('Task diblock');
              cModal('mo-task-block');
              await loadTasks(); rTasks();
            } catch(e) { toast(e.message || 'Gagal', 'error'); }
            finally { btn.disabled = false; }
          }

          async function unblockTask(id) {
            try {
              await api('POST', `/tasks/${id}/unblock`);
              toast('Task di-unblock');
              await loadTasks(); rTasks();
            } catch(e) { toast(e.message || 'Gagal', 'error'); }
          }

          function deleteTaskConfirm(id, title) {
            showConfirm('Hapus Task', `Hapus task "${title}"?`, async () => {
              try {
                await api('DELETE', `/tasks/${id}`);
                toast('Task dihapus');
                await loadTasks(); rTasks();
              } catch(e) { toast(e.message || 'Gagal', 'error'); }
            }, 'Hapus');
          }
          // ── END TASKS ───────────────────────────────────────────
