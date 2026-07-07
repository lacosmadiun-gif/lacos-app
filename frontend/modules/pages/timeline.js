          // ── TIMELINE ──
          let TIMELINE_ORDERS = APP_STATE?.get('TIMELINE_ORDERS', []) || [];

          let _tlRefreshInFlight = false;
          let _tlRefreshLastAt = 0;

          async function loadTimelineOrders() {
            const data = await api('GET', '/timeline-orders');
            TIMELINE_ORDERS = setState('TIMELINE_ORDERS', data || []);
          }

          // ── Supabase Realtime — auto-refresh kanban saat ada perubahan status ──
          let _tlRtClient = null;
          let _tlRtChannel = null;

          // Notifikasi per role: status → { roles yang diberitahu, pesan }
          const _TL_NOTIF = {
            confirmed:            { roles: ['design', 'admin'],              msg: n => `Order baru perlu didesain: ${n}` },
            design_review:        { roles: ['cs', 'admin'],                  msg: n => `Desain siap di-review: ${n}` },
            revision_requested:   { roles: ['design', 'admin'],              msg: n => `Revisi diminta untuk: ${n}` },
            design_approved:      { roles: ['design', 'admin'],              msg: n => `Desain disetujui, kirim ke produksi: ${n}` },
            ready_for_production: { roles: ['production', 'admin'],          msg: n => `File siap diproduksi: ${n}` },
            production_done:      { roles: ['cs', 'admin'],                  msg: n => `Produksi selesai: ${n}` },
            installation_done:    { roles: ['cs', 'admin'],                  msg: n => `Pemasangan selesai: ${n}` },
          };

          function _tlHandleBroadcast(ev) {
            refreshTimelineNowGuarded();
            const { status, nomor_order, changed_by } = ev?.payload || {};
            // Jangan notif user yang melakukan perubahan itu sendiri
            if (changed_by && changed_by === _currentUserId) return;
            const notif = _TL_NOTIF[status];
            if (notif && notif.roles.includes(_userRole)) {
              toast(notif.msg(nomor_order || 'order'), 'info');
            }
          }

          async function initTimelineRealtime() {
            if (_tlRtChannel) return;
            try {
              await AppModuleLoader.ensureLib(APP_CDN_LIBS.SUPABASE);
              if (!window.supabase?.createClient) return;
              _tlRtClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
                realtime: { params: { eventsPerSecond: 10 } },
              });
              _tlRtChannel = _tlRtClient.channel('orders-board')
                .on('broadcast', { event: 'order_changed' }, _tlHandleBroadcast)
                .subscribe((status) => {
                  if (status === 'SUBSCRIBED') console.info('[realtime] timeline connected');
                });
            } catch (e) {
              console.warn('[realtime] init gagal:', e.message);
            }
          }

          function destroyTimelineRealtime() {
            if (_tlRtChannel && _tlRtClient) {
              _tlRtClient.removeChannel(_tlRtChannel).catch(() => {});
              _tlRtChannel = null;
              _tlRtClient = null;
            }
          }

          window.addEventListener('beforeunload', destroyTimelineRealtime);

          // ── Drag & drop file langsung ke kartu kanban (ala Trello) ──
          function tlCardDragOver(ev, el) {
            if (!Array.from(ev.dataTransfer?.types || []).includes('Files')) return;
            ev.preventDefault();
            el.classList.add('kdrag');
          }
          function tlCardDragLeave(ev, el) {
            el.classList.remove('kdrag');
          }
          async function tlCardDrop(ev, orderId, el) {
            if (!ev.dataTransfer?.files?.length) return;
            ev.preventDefault();
            el.classList.remove('kdrag');
            const files = Array.from(ev.dataTransfer.files);
            el.classList.add('kuploading');
            let ok = 0, fail = 0;
            for (const f of files) {
              try {
                const fd = new FormData();
                fd.append('file', f);
                await apiForm('POST', `/orders/${orderId}/attachments`, fd);
                ok++;
              } catch { fail++; }
            }
            el.classList.remove('kuploading');
            toast(fail ? `${ok} lampiran diupload, ${fail} gagal` : `${ok} lampiran diupload ke kartu`);
            await loadTimelineOrders();
            rTimeline();
          }

          // ── Label Manager ──
          async function openLabelMgr() {
            if (!isAdmin()) return;
            if (!LABELS.length) {
              try { const d = await api('GET', '/labels'); if (Array.isArray(d)) LABELS = d; } catch { /* ignore */ }
            }
            let modal = document.getElementById('mo-label-mgr');
            if (!modal) {
              modal = document.createElement('div');
              modal.id = 'mo-label-mgr';
              modal.className = 'overlay';
              modal.style.cssText = 'z-index:8000';
              modal.innerHTML = `<div class="modal-box" style="max-width:400px;width:92vw">
                <div class="modal-hd"><span class="modal-title">Kelola Label</span><button class="modal-close" onclick="cModal('mo-label-mgr')">×</button></div>
                <div class="modal-body" style="display:flex;flex-direction:column;gap:12px">
                  <div id="lmgr-list" style="display:flex;flex-direction:column;gap:6px"></div>
                  <div style="border-top:1px solid var(--border);padding-top:12px">
                    <div style="font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;margin-bottom:8px">Tambah Label Baru</div>
                    <div style="display:flex;gap:8px;align-items:center">
                      <input id="lmgr-text" class="inp" placeholder="Nama label..." style="flex:1;font-size:13px">
                      <input id="lmgr-color" type="color" value="#6366f1" style="width:36px;height:36px;border:1px solid var(--border2);border-radius:6px;cursor:pointer;background:none;padding:2px">
                      <button class="btn btn-acc btn-sm" onclick="saveLabelNew()">Tambah</button>
                    </div>
                  </div>
                </div>
              </div>`;
              document.body.appendChild(modal);
            }
            _renderLabelMgrList();
            oModal('mo-label-mgr');
          }

          function _renderLabelMgrList() {
            const list = document.getElementById('lmgr-list');
            if (!list) return;
            if (!LABELS.length) { list.innerHTML = '<div style="font-size:12px;color:var(--text3)">Belum ada label.</div>'; return; }
            list.innerHTML = LABELS.map(l => `
              <div style="display:flex;align-items:center;gap:8px">
                <span style="width:12px;height:12px;border-radius:50%;background:${esc(l.color)};flex-shrink:0"></span>
                <input class="inp" value="${esc(l.text)}" style="flex:1;font-size:12px;padding:5px 8px" onchange="saveLabelEdit('${esc(l.id)}',this.value)">
                <input type="color" value="${esc(l.color)}" style="width:30px;height:30px;border:1px solid var(--border2);border-radius:4px;cursor:pointer;background:none;padding:1px" onchange="saveLabelColor('${esc(l.id)}',this.value)">
                <button class="btn btn-ghost btn-sm" style="color:var(--err);padding:0 6px" onclick="deleteLabelItem('${esc(l.id)}')">Hapus</button>
              </div>`).join('');
          }

          async function saveLabelNew() {
            const text = document.getElementById('lmgr-text')?.value?.trim();
            const color = document.getElementById('lmgr-color')?.value || '#6366f1';
            if (!text) return;
            try {
              const d = await api('POST', '/labels', { text, color });
              if (d?.id) { LABELS = [...LABELS, d]; _renderLabelMgrList(); document.getElementById('lmgr-text').value = ''; }
            } catch { toast('Gagal tambah label', 'error'); }
          }

          async function saveLabelEdit(id, text) {
            if (!text.trim()) return;
            try {
              await api('PUT', `/labels/${id}`, { text: text.trim() });
              LABELS = LABELS.map(l => l.id === id ? { ...l, text: text.trim() } : l);
            } catch { toast('Gagal update label', 'error'); }
          }

          async function saveLabelColor(id, color) {
            try {
              await api('PUT', `/labels/${id}`, { color });
              LABELS = LABELS.map(l => l.id === id ? { ...l, color } : l);
              _renderLabelMgrList();
            } catch { toast('Gagal update warna', 'error'); }
          }

          async function deleteLabelItem(id) {
            try {
              await api('DELETE', `/labels/${id}`);
              LABELS = LABELS.filter(l => l.id !== id);
              TIMELINE_ORDERS.forEach(o => { if (Array.isArray(o.labels)) o.labels = o.labels.filter(l => l.id !== id); });
              _renderLabelMgrList();
              rTimeline();
            } catch { toast('Gagal hapus label', 'error'); }
          }

          async function refreshTimelineNow() {
            const btn = document.getElementById('tl-refresh-btn');
            if (btn) {
              btn.disabled = true;
              btn.textContent = 'Merefresh...';
            }
            try {
              await loadTimelineOrders();
              rTimeline();
              toast('Timeline diperbarui');
            } catch {
              toast('Gagal refresh timeline', 'error');
            } finally {
              if (btn) {
                btn.disabled = false;
                btn.textContent = '↻ Refresh';
              }
            }
          }

          async function refreshTimelineNowGuarded() {
            if (_tlRefreshInFlight) return;
            const now = Date.now();
            if (now - _tlRefreshLastAt < 800) return;
            _tlRefreshLastAt = now;
            _tlRefreshInFlight = true;
            try {
              await refreshTimelineNow();
            } finally {
              _tlRefreshInFlight = false;
            }
          }

          function _dlDate(o) {
            if (!o.deadline) return null;
            const d = new Date(o.deadline + 'T00:00:00');
            if (o.deadline_time) {
              const [h, m] = String(o.deadline_time).slice(0, 5).split(':').map(Number);
              d.setHours(h || 0, m || 0, 0, 0);
            }
            return d;
          }

          const TL_COLS = [
            { key:'antrian', label:'Antrian',  sub:'Menunggu dikerjakan', color:'#4fa3e0', statuses:['confirmed'] },
            { key:'desain',  label:'Desain',   sub:'Proses kreatif',      color:'#a78bfa', statuses:['design_in_progress','design_review','revision_requested','design_approved'] },
            { key:'produksi',label:'Produksi', sub:'Cetak & finishing',   color:'#fb923c', statuses:['ready_for_production','in_production','production_done'] },
            { key:'serah',   label:'Finalisasi', sub:'Koordinasi CS',      color:'#14b8a6', statuses:['handover_pending','picked_up','installation_scheduled','installation_done'] },
          ];

          function rTimeline() {
            if (_tlView === 'calendar') { rTimelineCalendar(); return; }
            const boardEl = document.getElementById('kanban-board');
            if (!boardEl) return;

            const today = new Date(); today.setHours(0,0,0,0);
            const TL_STEP = {
              negotiation:            'Sedang Negosiasi',
              confirmed:              'Menunggu Desain',
              design_in_progress:     'Sedang Didesain',
              design_review:          'Menunggu Approval',
              revision_requested:     'Revisi Desain',
              design_approved:        'Siap Kirim ke Produksi',
              ready_for_production:   'Menunggu Produksi',
              in_production:          'Sedang Diproduksi',
              production_done:        'Produksi Selesai',
              handover_pending:       'Menunggu Pengambilan',
              picked_up:              'Diambil Customer',
              installation_scheduled: 'Jadwal Pemasangan',
              installation_done:      'Pemasangan Selesai',
            };
            const sub = document.getElementById('timeline-sub');
            if (sub) sub.textContent = `${TIMELINE_ORDERS.length} order aktif`;

            boardEl.innerHTML = TL_COLS.map(col => {
              const items = TIMELINE_ORDERS
                .filter(o => col.statuses.includes(o.status))
                .sort((a,b) => {
                  const ua = a.updated_at ? new Date(a.updated_at).getTime() : 0;
                  const ub = b.updated_at ? new Date(b.updated_at).getTime() : 0;
                  if (ua !== ub) return ub - ua;
                  const da = _dlDate(a);
                  const db = _dlDate(b);
                  if (da && db) return da - db;
                  if (da) return -1; if (db) return 1;
                  return new Date(b.updated_at) - new Date(a.updated_at);
                });

              const cards = items.map(o => {
                const _tlEffRole = (_userRole === 'admin') ? 'cs' : _userRole;
                const _tlRoleKey = (_tlEffRole === 'cs' && o.order_type === 'direct') ? 'cs_direct' : _tlEffRole;
                const nxt = (ORD_NEXT_MAP[_tlRoleKey] || {})[o.status];
                const sm = ORD_ST[o.status] || ORD_ST.draft;
                const noteFlag = !!(o.has_catatan || (o.catatan && String(o.catatan).trim()));
                const taskCount = Number(o.task_count || o.tasks_count || 0);
                const taskDoneCount = Number(o.task_done_count || o.tasks_done_count || 0);
                const attachmentCount = Number(o.attachment_count || o.attachments_count || 0);
                const thumb = o.attachment_thumb || o.thumbnail || null;
                const thumbUrl = thumb?.url                                                         // R2 URL — no auth needed
                  || (thumb?.id ? `${WORKER_URL}/orders/${o.id}/attachments/${thumb.id}/image` : ''); // proxy fallback for old attachments
                const thumbName = thumb?.file_name || thumb?.name || 'Lampiran gambar';
                const flagItems = [
                  noteFlag ? {
                    title: 'Ada catatan',
                    icon: '<path d="M4 4h16v13H8l-4 4V4z"/>'
                  } : null,
                  taskCount > 0 ? {
                    title: `${Math.min(taskDoneCount, taskCount)}/${taskCount} checklist selesai`,
                    done: taskDoneCount >= taskCount,
                    icon: '<path d="M9 11l2 2 4-5"/><path d="M5 6h14M5 18h14"/>',
                    text: `${Math.min(taskDoneCount, taskCount)}/${taskCount}`
                  } : null,
                  attachmentCount > 0 ? {
                    title: `${attachmentCount} lampiran`,
                    icon: '<path d="M21.44 11.05l-8.49 8.49a5 5 0 0 1-7.07-7.07l9.19-9.19a3.5 3.5 0 0 1 4.95 4.95l-9.19 9.19a2 2 0 1 1-2.83-2.83l8.49-8.49"/>'
                  } : null,
                ].filter(Boolean);
                const flagHtml = flagItems.length
                  ? `<div class="kcard-flags">${flagItems.map(f => `<span class="kcard-flag ${f.done ? 'done' : ''}" title="${esc(f.title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${f.icon}</svg>${f.text ? `<span>${esc(f.text)}</span>` : ''}</span>`).join('')}</div>`
                  : '';
                const thumbHtml = thumbUrl
                  ? `<div class="kcard-thumb" title="${esc(thumbName)}"><img src="${esc(thumbUrl)}" alt="${esc(thumbName)}" loading="lazy" onerror="this.parentElement.classList.add('no-img')"><div class="kcard-thumb-fb"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><span>Gambar</span></div></div>`
                  : '';

                // Progressive deadline bar
                let dlHtml = `<div class="kcard-dl"><div class="kcard-dl-track"></div></div>`;
                if (o.deadline) {
                  const start = new Date(o.created_at); start.setHours(0,0,0,0);
                  const end   = _dlDate(o);
                  const total = end - start;
                  const pct   = Math.min(Math.max(total > 0 ? Math.round((today - start) / total * 100) : 100, 0), 100);
                  const fc    = pct >= 100 ? 'var(--danger-soft)' : pct >= 80 ? 'var(--warning)' : pct >= 50 ? '#f59e0b' : 'var(--success-bright)';
                  const lbl   = pct >= 100 ? 'Telat' : pct >= 80 ? 'Mepet' : pct >= 50 ? 'Perhatian' : 'On track';
                  const dt    = end.toLocaleDateString('id-ID',{day:'2-digit',month:'short'}) + (o.deadline_time ? `, ${String(o.deadline_time).slice(0,5)}` : '');
                  dlHtml = `<div class="kcard-dl">
                    <div class="kcard-dl-row">
                      <span class="kcard-dl-label" style="color:${fc}">${lbl}</span>
                      <span class="kcard-dl-date" style="color:${fc}">${dt}</span>
                    </div>
                    <div class="kcard-dl-track"><div class="kcard-dl-fill" style="width:${pct}%;background:${fc}"></div></div>
                  </div>`;
                }

                return `<div class="kcard" onclick="openOrdFromTimeline('${o.id}')" ondragover="tlCardDragOver(event,this)" ondragleave="tlCardDragLeave(event,this)" ondrop="tlCardDrop(event,'${o.id}',this)">
                  <div class="kcard-stripe" style="background:${col.color}"></div>
                  <div class="kcard-top">
                    <span class="kcard-nomor">${esc(o.nomor_order)}</span>
                  </div>
                  <div class="kcard-customer">${esc(o.customer_nama || 'Walk-in')}</div>
                  <div style="margin:4px 0 2px"><span class="kcard-type" style="font-size:11px;padding:3px 8px;color:${sm.color};background:${sm.bg};border:1px solid ${sm.color}33">${esc(TL_STEP[o.status] || sm.label)}</span></div>
                  ${Array.isArray(o.labels) && o.labels.length ? `<div style="display:flex;flex-wrap:wrap;gap:3px;margin:3px 0">${o.labels.map(l=>`<span style="font-size:10px;padding:1px 7px;border-radius:20px;background:${esc(l.color)}22;color:${esc(l.color)};border:1px solid ${esc(l.color)}44;font-weight:600">${esc(l.text)}</span>`).join('')}</div>` : ''}
                  ${thumbHtml}
                  ${o.catatan ? `<div class="kcard-note">${mdLiteInline(o.catatan)}</div>` : '<div style="height:2px"></div>'}
                  <div class="kcard-footer">
                    ${nxt ? `<button class="kcard-qbtn" onclick="event.stopPropagation();tlQuickAction('${o.id}','${nxt.next}')">${esc(nxt.label)}</button>` : ''}
                    ${flagHtml}
                  </div>
                  ${dlHtml}
                </div>`;
              }).join('');

              return `<div class="kanban-col">
                <div class="kanban-col-hd" style="background:${col.color}0d;border-color:${col.color}28">
                  <div class="kanban-col-hd-l">
                    <div class="kanban-col-dot" style="background:${col.color}"></div>
                    <span class="kanban-col-title" style="color:${col.color}">${col.label}</span>
                    <span class="kanban-col-sub">${col.sub}</span>
                  </div>
                  <span class="kanban-col-cnt" style="background:${col.color}20;color:${col.color}">${items.length}</span>
                </div>
                ${cards || `<div style="padding:18px 12px;text-align:center;color:var(--text3);font-size:11px;">Kosong</div>`}
              </div>`;
            }).join('');
          }

          // ── TIMELINE CALENDAR VIEW ────────────────────────────
          let _tlView = 'kanban';
          let _calStart = null; // Monday of visible range
          let _calPeriod = 'week'; // 'week' (14 days) | 'month' (30 days)

          function _initCalStart() {
            const t = new Date(); t.setHours(0,0,0,0);
            const diff = t.getDay() === 0 ? -6 : 1 - t.getDay();
            _calStart = new Date(t.getTime() + diff * 86400000);
          }

          function setTlView(v) {
            _tlView = v;
            document.querySelectorAll('#tl-view-seg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
            const kb = document.getElementById('kanban-board');
            const cal = document.getElementById('tl-calendar');
            const nav = document.getElementById('tl-cal-nav');
            if (kb)  kb.style.display  = v === 'kanban' ? 'flex' : 'none';
            if (cal) cal.style.display = v === 'calendar' ? 'block' : 'none';
            if (nav) nav.style.display = v === 'calendar' ? 'flex' : 'none';
            if (v === 'calendar') rTimelineCalendar();
          }

          function setTlPeriod(p) {
            _calPeriod = p;
            document.querySelectorAll('#tl-cal-nav .od-segctl button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
            rTimelineCalendar();
          }

          function tlNavDate(dir) {
            if (!_calStart) _initCalStart();
            const days = _calPeriod === 'month' ? 30 : 14;
            _calStart = new Date(_calStart.getTime() + dir * days * 86400000);
            rTimelineCalendar();
          }

          function rTimelineCalendar() {
            const container = document.getElementById('tl-calendar');
            if (!container) return;
            if (!_calStart) _initCalStart();

            const DAY_W   = _calPeriod === 'month' ? 34 : 52;
            const DAYS    = _calPeriod === 'month' ? 30 : 14;
            const today   = new Date(); today.setHours(0,0,0,0);
            const LABEL_W = 190;
            const ROW_H   = 46;

            const dates = Array.from({ length: DAYS }, (_, i) =>
              new Date(_calStart.getTime() + i * 86400000)
            );

            // Range label
            const fmtD = d => d.toLocaleDateString('id-ID', { day:'numeric', month:'short' });
            const rangeEl = document.getElementById('tl-cal-range');
            if (rangeEl) rangeEl.textContent = `${fmtD(dates[0])} – ${fmtD(dates[dates.length-1])}`;

            // Status → col color
            const STATUS_COL = {};
            TL_COLS.forEach(col => col.statuses.forEach(s => { STATUS_COL[s] = col.color; }));
            const DAY_NAMES = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'];

            // Day headers + month group markers
            const monthMarkers = []; // { idx, label }
            let lastMonth = -1;
            const dayHeaders = dates.map((d, i) => {
              const isToday   = d.getTime() === today.getTime();
              const isWeekend = d.getDay() === 0 || d.getDay() === 6;
              const m = d.getMonth();
              if (m !== lastMonth) { monthMarkers.push({ idx: i, label: d.toLocaleDateString('id-ID', { month:'long', year:'numeric' }) }); lastMonth = m; }
              return `<div class="tl-cal-day${isToday?' today':''}${isWeekend?' weekend':''}" style="width:${DAY_W}px;min-width:${DAY_W}px">
                <div class="tl-cal-day-name" style="font-size:${DAY_W<40?'9':'10'}px">${DAY_NAMES[d.getDay()]}</div>
                <div class="tl-cal-day-num" style="font-size:${DAY_W<40?'11':'13'}px">${isToday
                  ? `<span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:var(--accent);color:#fff;font-size:11px">${d.getDate()}</span>`
                  : d.getDate()}</div>
              </div>`;
            }).join('');

            // Today line
            const todayIdx = dates.findIndex(d => d.getTime() === today.getTime());
            const todayLine = todayIdx >= 0
              ? `<div class="tl-cal-today-line" style="left:${LABEL_W + todayIdx * DAY_W + Math.floor(DAY_W/2)}px"></div>`
              : '';

            // Month separator lines in body
            const monthLinesHtml = monthMarkers.map(m =>
              m.idx === 0 ? '' :
              `<div class="tl-cal-month-marker" style="left:${LABEL_W + m.idx * DAY_W}px"></div>
               <div class="tl-cal-month-label" style="left:${LABEL_W + m.idx * DAY_W + 4}px">${m.label}</div>`
            ).join('');

            // Grid column lines behind rows
            const colLinesHtml = dates.map((d, i) => {
              const isWeekend = d.getDay() === 0 || d.getDay() === 6;
              return isWeekend
                ? `<div style="position:absolute;top:0;bottom:0;left:${LABEL_W + i * DAY_W}px;width:${DAY_W}px;background:rgba(255,255,255,.015);pointer-events:none;z-index:0"></div>`
                : '';
            }).join('');

            // Orders
            const orders = TIMELINE_ORDERS.length ? TIMELINE_ORDERS : [];
            const firstDate = dates[0];
            const lastDate  = dates[dates.length - 1];

            const rowsHtml = orders.map(o => {
              const color  = STATUS_COL[o.status] || '#64748b';
              const sm     = ORD_ST[o.status] || ORD_ST.draft;
              const start  = o.created_at ? (() => { const d = new Date(o.created_at); d.setHours(0,0,0,0); return d; })() : null;
              const end    = _dlDate(o);

              let barHtml = '';
              if (start || end) {
                const s = start || firstDate;
                const e = end   || lastDate;
                const realS = Math.round((s.getTime() - firstDate.getTime()) / 86400000);
                const realE = Math.round((e.getTime() - firstDate.getTime()) / 86400000);
                if (realE >= 0 && realS < DAYS) {
                  const clampS = Math.max(0, realS);
                  const clampE = Math.min(DAYS - 1, realE);
                  const barLeft  = clampS * DAY_W + 2;
                  const barWidth = Math.max(DAY_W - 4, (clampE - clampS + 1) * DAY_W - 4);
                  const overdue  = end && end < today && o.status !== 'done' && o.status !== 'cancelled';
                  const barColor = overdue ? '#ef4444' : color;
                  const cutLeft  = realS < 0;
                  const cutRight = realE >= DAYS;
                  barHtml = `<div class="tl-cal-bar" onclick="openOrdFromTimeline('${o.id}')"
                    style="left:${barLeft}px;width:${barWidth}px;background:${barColor};${cutLeft?'border-radius:0 6px 6px 0':''}${cutRight?';border-radius:6px 0 0 6px':''}"
                    title="${esc(o.nomor_order)} · ${esc(o.customer_nama||'')}${end?' · Deadline: '+fmtD(end):''}">
                    <span style="overflow:hidden;text-overflow:ellipsis">${esc(o.nomor_order)}</span>
                    ${DAY_W >= 40 ? `<span style="opacity:.65;margin-left:5px;font-weight:400;font-size:10px;overflow:hidden;text-overflow:ellipsis">${esc(o.customer_nama||'')}</span>` : ''}
                  </div>`;
                }
              }

              return `<div class="tl-cal-row">
                <div class="tl-cal-row-info" style="cursor:pointer" onclick="openOrdFromTimeline('${o.id}')">
                  <div style="font-size:11px;font-weight:700;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(o.nomor_order)}</div>
                  <div style="font-size:10px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(o.customer_nama||'—')}</div>
                  <span style="font-size:9px;font-weight:700;padding:1px 5px;border-radius:8px;color:${sm.color};background:${sm.bg};margin-top:1px;display:inline-block">${sm.label}</span>
                </div>
                <div class="tl-cal-row-track" style="width:${DAYS * DAY_W}px">${barHtml}</div>
              </div>`;
            }).join('');

            const emptyMsg = !orders.length
              ? `<div class="empty" style="padding:40px 0"><p style="font-size:12px">Tidak ada order aktif</p></div>`
              : '';

            container.innerHTML = `<div class="tl-cal">
              <div class="tl-cal-head">
                <div class="tl-cal-label-col">Order</div>
                <div class="tl-cal-dates">${dayHeaders}</div>
              </div>
              <div class="tl-cal-body" style="position:relative">
                ${colLinesHtml}
                ${todayLine}
                ${monthLinesHtml}
                ${rowsHtml}
                ${emptyMsg}
              </div>
            </div>`;
          }

          if (['localhost', '127.0.0.1'].includes(location.hostname)) {
            window.LacosTimelineDev = {
              mockThumb(orderId, url) {
                const targetId = orderId || TIMELINE_ORDERS[0]?.id;
                if (!targetId) return null;
                const i = TIMELINE_ORDERS.findIndex(o => o.id === targetId);
                if (i < 0) return null;
                const thumbUrl = url || 'data:image/svg+xml;utf8,' + encodeURIComponent(
                  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#18181f"/><rect x="36" y="36" width="572" height="292" rx="22" fill="#24242d" stroke="#3a3a46"/><path d="M96 252l112-112 84 84 74-74 148 148H96z" fill="#e8293a"/><circle cx="470" cy="104" r="38" fill="#f59e0b"/><text x="64" y="86" fill="#f4f4f5" font-family="Arial, sans-serif" font-size="28" font-weight="700">Preview Attachment</text></svg>`
                );
                TIMELINE_ORDERS[i] = {
                  ...TIMELINE_ORDERS[i],
                  attachment_count: Math.max(1, Number(TIMELINE_ORDERS[i].attachment_count || 0)),
                  attachment_thumb: { url: thumbUrl, file_name: 'preview-attachment.svg' },
                };
                setState('TIMELINE_ORDERS', TIMELINE_ORDERS);
                rTimeline();
                return TIMELINE_ORDERS[i];
              },
              clearThumb(orderId) {
                const targetId = orderId || TIMELINE_ORDERS[0]?.id;
                if (!targetId) return null;
                const i = TIMELINE_ORDERS.findIndex(o => o.id === targetId);
                if (i < 0) return null;
                TIMELINE_ORDERS[i] = { ...TIMELINE_ORDERS[i], attachment_thumb: null };
                setState('TIMELINE_ORDERS', TIMELINE_ORDERS);
                rTimeline();
                return TIMELINE_ORDERS[i];
              },
            };
          }

          async function tlQuickAction(orderId, nextStatus) {
            // Untuk revisi request, gunakan reqRevisi dialog
            // Quick action dari timeline card
            _oj = setState('_oj', ORDERS.find(o => o.id === orderId) || TIMELINE_ORDERS.find(o => o.id === orderId));
            if (!_oj) { toast('Order tidak ditemukan', 'error'); return; }
            try {
              if (nextStatus === 'production_done') {
                const attachments = await api('GET', `/orders/${orderId}/attachments`).catch(() => []);
                if (!attachments || !attachments.length) {
                  toast('Upload minimal 1 foto dokumentasi produksi dulu!', 'error');
                  return;
                }
              }
              const res = await api('PUT', `/orders/${orderId}`, { status: nextStatus });
              // Update local state
              const tIdx = TIMELINE_ORDERS.findIndex(o => o.id === orderId);
              if (tIdx >= 0) TIMELINE_ORDERS[tIdx].status = nextStatus;
              const oIdx = ORDERS.findIndex(o => o.id === orderId);
              if (oIdx >= 0) ORDERS[oIdx].status = nextStatus;
              // Refresh riwayat untuk order ini (jika nanti dibuka modal langsung sudah up-to-date)
              if (_oj && _oj.id === orderId) {
                _ojTimeline = await api('GET', `/orders/${orderId}/timeline`) || [];
              }
              // Reload timeline
              await loadTimelineOrders();
              rTimeline();
              if (res?.warnings?.length) {
                res.warnings.forEach(w => toast(w, 'warn'));
              }
              toast('Status diupdate');
            } catch (e) {
              toast('Gagal update: ' + (e.message || ''), 'error');
            }
          }

