          // ── DEADLINES ───────────────────────────────────────────
          let DEADLINES = { summary: {}, deadlines: [] };
          let _dlFilter = 'all';
          let _dlStage  = '';
          let _dlEditOrderId = null;
          let _dlEditStage   = null;

          const DL_STAGE_LABEL = { design: 'Design', production: 'Production', delivery: 'Delivery' };

          function dlStatusBadge(status) {
            const map = {
              overdue:   { label: 'Overdue',   style: 'background:#3b1a1a;color:var(--danger-soft)' },
              warning:   { label: 'Warning',   style: 'background:#3b2a00;color:#fbbf24' },
              today:     { label: 'Hari Ini',  style: 'background:#3b2500;color:#f97316' },
              active:    { label: 'Aktif',     style: 'background:var(--bg2);color:var(--text2)' },
              completed: { label: 'Selesai',   style: 'background:#14311f;color:#4ade80' },
            };
            const s = map[status] || map.active;
            return `<span style="font-size:11px;padding:2px 8px;border-radius:4px;font-weight:600;${s.style}">${s.label}</span>`;
          }

          function dlDaysLeft(days) {
            if (days === null || days === undefined) return '<span style="color:var(--text3);font-size:12px">—</span>';
            if (days < 0)  return `<span style="font-size:12px;color:var(--danger-soft);font-weight:600">${Math.abs(days)}h terlambat</span>`;
            if (days === 0) return `<span style="font-size:12px;color:#f97316;font-weight:600">Hari ini</span>`;
            if (days <= 3)  return `<span style="font-size:12px;color:#fbbf24;font-weight:600">${days}h lagi</span>`;
            return `<span style="font-size:12px;color:var(--text2)">${days}h lagi</span>`;
          }

          function setDlFilter(f) {
            _dlFilter = f;
            document.querySelectorAll('#dl-tabs .ord-tab').forEach(b => b.classList.remove('on'));
            const idx = ['all','overdue','warning','today','active','completed'];
            const btn = document.querySelectorAll('#dl-tabs .ord-tab')[idx.indexOf(f)];
            if (btn) btn.classList.add('on');
            loadDeadlines().then(rDeadlines);
          }

          async function loadDeadlines() {
            const params = new URLSearchParams();
            if (_dlFilter !== 'all') params.set('status', _dlFilter);
            if (_dlStage) params.set('stage', _dlStage);
            const data = await api('GET', '/deadlines?' + params.toString()).catch(() => ({ summary: {}, deadlines: [] }));
            DEADLINES = data && data.deadlines ? data : { summary: {}, deadlines: [] };
            return DEADLINES;
          }

          function rDeadlines() {
            // Summary cards — kondisional
            const s = DEADLINES.summary || {};
            const total   = s.total    ?? 0;
            const overdue = s.overdue  ?? 0;
            const today   = s.today    ?? 0;
            const done    = s.completed ?? 0;
            const dlCard = (label, val, color) =>
              `<div class="card csm" style="min-width:110px">
                <div style="font-size:11px;color:${color};text-transform:uppercase;letter-spacing:.5px;font-weight:700">${label}</div>
                <div style="font-size:24px;font-weight:800;color:${color};margin-top:4px">${val}</div>
              </div>`;
            const grid = document.getElementById('dl-summary-grid');
            if (grid) {
              const cards = [];
              cards.push(dlCard('Total', total, 'var(--text)'));
              if (overdue > 0) cards.push(dlCard('Overdue', overdue, 'var(--danger-soft)'));
              if (today   > 0) cards.push(dlCard('Hari Ini', today, '#fbbf24'));
              if (done    > 0) cards.push(dlCard('Selesai', done, '#4ade80'));
              grid.innerHTML = cards.join('');
            }

            const body = document.getElementById('dl-body');
            if (!body) return;
            const list = DEADLINES.deadlines || [];
            if (!list.length) {
              body.innerHTML = `<div style="text-align:center;padding:36px;color:var(--text3);font-size:13px">Tidak ada deadline ditemukan</div>`;
              return;
            }
            body.innerHTML = `<div style="overflow-x:auto"><table class="tbl" style="min-width:640px">
              <thead><tr>
                <th>Order</th>
                <th>Stage</th>
                <th>Tenggat</th>
                <th>Sisa</th>
                <th>Status</th>
                <th></th>
              </tr></thead>
              <tbody>${list.map(d => {
                const fmtDate = d.due_at
                  ? new Date(d.due_at).toLocaleDateString('id-ID', { day:'2-digit', month:'short', year:'numeric' })
                  : '—';
                return `<tr>
                  <td style="font-size:12px">
                    <div style="font-weight:600">${esc(d.order?.nomor_order || d.order_id?.slice(0,8) || '—')}</div>
                    <div style="color:var(--text3)">${esc(d.order?.customer_nama || '')}</div>
                  </td>
                  <td>
                    <span style="font-size:12px;padding:2px 8px;border-radius:4px;background:var(--bg2);color:var(--text2);font-weight:600">
                      ${DL_STAGE_LABEL[d.stage] || d.stage}
                    </span>
                  </td>
                  <td style="font-size:12px">${fmtDate}</td>
                  <td>${dlDaysLeft(d.days_left)}</td>
                  <td>${dlStatusBadge(d.computed_status)}</td>
                  <td>
                    <div style="display:flex;gap:4px;justify-content:flex-end">
                      ${d.computed_status !== 'completed'
                        ? `<button class="btn btn-sm btn-ghost" onclick="openDeadlineEdit('${d.order_id}','${d.stage}','${d.due_at||''}','${d.warning_at||''}','${esc(d.order?.nomor_order||'')}')">Edit</button>
                           <button class="btn btn-sm btn-ghost" onclick="completeDeadlineStage('${d.order_id}','${d.stage}')">Selesai</button>`
                        : ''}
                    </div>
                  </td>
                </tr>`;
              }).join('')}
              </tbody>
            </table></div>`;
          }

          function openDeadlineEdit(orderId, stage, dueAt, warningAt, nomorOrder) {
            _dlEditOrderId = orderId;
            _dlEditStage   = stage;
            document.getElementById('mo-dl-title').textContent = 'Edit Deadline Stage';
            document.getElementById('mo-dl-order').textContent = nomorOrder || orderId;
            document.getElementById('mo-dl-stage-label').textContent = DL_STAGE_LABEL[stage] || stage;
            document.getElementById('dl-due-at').value    = dueAt    ? dueAt.slice(0,16) : '';
            document.getElementById('dl-warning-at').value = warningAt ? warningAt.slice(0,16) : '';
            oModal('mo-deadline-edit');
          }

          async function saveDeadlineEdit() {
            const dueAt = document.getElementById('dl-due-at').value;
            if (!dueAt) { toast('Tenggat wajib diisi', 'error'); return; }
            const warningAt = document.getElementById('dl-warning-at').value;
            const btn = document.getElementById('dl-save-btn');
            btn.disabled = true; btn.textContent = 'Menyimpan…';
            try {
              await api('PATCH', `/orders/${_dlEditOrderId}/stage-deadlines`, {
                stage:      _dlEditStage,
                due_at:     new Date(dueAt).toISOString(),
                warning_at: warningAt ? new Date(warningAt).toISOString() : null,
              });
              toast('Deadline diperbarui');
              cModal('mo-deadline-edit');
              // Refresh order detail modal jika sedang buka order yang sama
              if (_oj && _oj.id === _dlEditOrderId) {
                api('GET', `/orders/${_dlEditOrderId}/stage-deadlines`).then(dlData => {
                  if (dlData) { _ojStageDeadlines = dlData; renderOrdModal(); }
                }).catch(() => {});
              }
              // Refresh deadlines page (background)
              await loadDeadlines();
              rDeadlines();
            } catch(e) {
              toast(e.message || 'Gagal menyimpan', 'error');
            } finally {
              btn.disabled = false; btn.textContent = 'Simpan';
            }
          }

          async function completeDeadlineStage(orderId, stage) {
            showConfirm(
              'Tandai Selesai',
              `Tandai stage ${DL_STAGE_LABEL[stage] || stage} sebagai selesai?`,
              async () => {
                try {
                  await api('POST', `/orders/${orderId}/stage-deadlines?action=complete&stage=${stage}`);
                  toast('Stage ditandai selesai');
                  await loadDeadlines();
                  rDeadlines();
                } catch(e) { toast(e.message || 'Gagal', 'error'); }
              },
              'Tandai Selesai'
            );
          }
          // ── END DEADLINES ─────────────────────────────────────────

