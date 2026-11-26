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
          let _tlRtInitializing = false;

          // Notifikasi per role: status → { roles yang diberitahu, pesan }
          const _TL_NOTIF = {
            confirmed:            { roles: ['design', 'admin'],              msg: n => `Order baru perlu didesain: ${n}` },
            design_review:        { roles: ['cs', 'admin'],                  msg: n => `Desain siap di-review: ${n}` },
            revision_requested:   { roles: ['design', 'admin'],              msg: n => `Revisi diminta untuk: ${n}` },
            design_approved:      { roles: ['design', 'admin'],              msg: n => `Desain disetujui, kirim ke cetak/cutting: ${n}` },
            ready_for_production: { roles: ['cutting', 'admin'],             msg: n => `File siap dicetak/cutting: ${n}` },
            ready_for_assembly:   { roles: ['production', 'admin'],          msg: n => `Siap dirakit: ${n}` },
            production_done:      { roles: ['cs', 'admin'],                  msg: n => `Produksi selesai: ${n}` },
            installation_done:    { roles: ['cs', 'admin'],                  msg: n => `Pemasangan selesai: ${n}` },
          };

          function _tlHandleBroadcast(ev) {
            refreshTimelineNowGuarded(true);
            refreshNotifications().catch(() => {});
            const { status, nomor_order, changed_by, order_id, change } = ev?.payload || {};
            _tlRefreshOpenOrdModal(order_id, changed_by);
            if (typeof window.refreshOrdersPageLive === 'function') {
              window.refreshOrdersPageLive().catch(() => {});
            }
            // Jangan notif user yang melakukan perubahan itu sendiri
            if (changed_by && changed_by === _currentUserId) return;
            // Edit field (deskripsi/customer/deadline) tanpa ganti status → tanpa toast
            if (change === 'fields') return;
            const notif = _TL_NOTIF[status];
            const effRole = window.AppWorkflow?.getEffectiveRole ? window.AppWorkflow.getEffectiveRole(_userRoleCategory, false, _userRole) : (_userRoleCategory || _userRole);
            if (notif && (notif.roles.includes(_userRoleCategory) || notif.roles.includes(_userRole) || notif.roles.includes(effRole))) {
              toast(notif.msg(nomor_order || 'order'), 'info');
            }
          }

          // Modal order dari timeline yang lagi terbuka ikut di-refresh saat broadcast masuk —
          // deskripsi/status yang diubah user lain langsung kelihatan tanpa tutup-buka modal.
          async function _tlRefreshOpenOrdModal(orderId, changedBy) {
            if (!orderId || _oj?.id !== orderId) return;
            if (_ordModalSource !== 'timeline') return;               // modal penjualan banyak form edit — jangan stomp
            if (changedBy && changedBy === _currentUserId) return;    // perubahan sendiri sudah dirender lokal
            const modalEl = document.getElementById('mo-ord');
            if (!modalEl?.classList.contains('on')) return;
            // Jangan timpa ketikan user — skip kalau ada input/editor aktif di dalam modal
            const ae = document.activeElement;
            if (ae && modalEl.contains(ae) && (ae.matches('input,textarea,select') || ae.isContentEditable)) return;
            try {
              const [freshRes, tlRes] = await Promise.allSettled([
                api('GET', `/orders/${orderId}`),
                api('GET', `/orders/${orderId}/timeline`),
              ]);
              const fresh = freshRes.status === 'fulfilled' ? freshRes.value : null;
              if (!fresh?.id || _oj?.id !== fresh.id) return;          // modal keburu ganti order
              _oj = setState('_oj', { ..._oj, ...fresh });
              const i = ORDERS.findIndex(o => o.id === fresh.id);
              if (i >= 0) ORDERS[i] = { ...ORDERS[i], ...fresh };
              if (tlRes.status === 'fulfilled' && Array.isArray(tlRes.value)) _ojTimeline = tlRes.value;
              renderOrdModal();
            } catch { /* silent — refresh board tetap jalan */ }
          }

          async function initTimelineRealtime() {
            if (_tlRtChannel || _tlRtInitializing) return;
            _tlRtInitializing = true;
            try {
              await AppModuleLoader.ensureLib(APP_CDN_LIBS.SUPABASE);
              if (!window.supabase?.createClient) return;
              _tlRtClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
                auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
                realtime: { params: { eventsPerSecond: 10 } },
              });
              _tlRtChannel = _tlRtClient.channel('orders-board')
                .on('broadcast', { event: 'order_changed' }, _tlHandleBroadcast)
                .subscribe((status) => {
                  if (status === 'SUBSCRIBED') console.info('[realtime] timeline connected');
                });
            } catch (e) {
              console.warn('[realtime] init gagal:', e.message);
            } finally {
              // Tanpa ini, satu kegagalan (lib CDN tidak termuat) mengunci realtime selamanya di tab ini.
              _tlRtInitializing = false;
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

          // ── Drag & drop file & kartu (Reorder ala Trello) ──
          let _draggedCardId = null;
          let _draggedColKey = null;
          let _tlPlaceholderEl = null;
          let _tlDragScrollFrame = 0;
          let _tlDragPointer = null;

          const TL_DRAG_SCROLL_EDGE = 64;
          const TL_DRAG_SCROLL_MAX_SPEED = 18;

          function _tlDragScrollDelta(pointerPos, edgeStart, edgeEnd) {
            if (pointerPos < edgeStart + TL_DRAG_SCROLL_EDGE) {
              const intensity = Math.min(1, (edgeStart + TL_DRAG_SCROLL_EDGE - pointerPos) / TL_DRAG_SCROLL_EDGE);
              return -Math.max(1, Math.ceil(TL_DRAG_SCROLL_MAX_SPEED * intensity));
            }
            if (pointerPos > edgeEnd - TL_DRAG_SCROLL_EDGE) {
              const intensity = Math.min(1, (pointerPos - (edgeEnd - TL_DRAG_SCROLL_EDGE)) / TL_DRAG_SCROLL_EDGE);
              return Math.max(1, Math.ceil(TL_DRAG_SCROLL_MAX_SPEED * intensity));
            }
            return 0;
          }

          function _stopTlDragAutoScroll() {
            if (_tlDragScrollFrame) cancelAnimationFrame(_tlDragScrollFrame);
            _tlDragScrollFrame = 0;
            _tlDragPointer = null;
          }

          function _runTlDragAutoScroll(now) {
            _tlDragScrollFrame = 0;
            if (!_draggedCardId || !_tlDragPointer || now - _tlDragPointer.updatedAt > 300) return;

            const { x, y } = _tlDragPointer;
            const pointedEl = document.elementFromPoint(x, y);
            const savedColBody = _tlDragPointer.colBody;
            const colBody = savedColBody?.isConnected
              ? savedColBody
              : pointedEl?.closest('.kanban-col-body');

            if (colBody && colBody.scrollHeight > colBody.clientHeight) {
              const rect = colBody.getBoundingClientRect();
              const deltaY = _tlDragScrollDelta(y, rect.top, rect.bottom);
              if (deltaY) colBody.scrollTop += deltaY;
            }

            const board = document.getElementById('kanban-board');
            if (board && board.scrollWidth > board.clientWidth) {
              const rect = board.getBoundingClientRect();
              const deltaX = _tlDragScrollDelta(x, rect.left, rect.right);
              if (deltaX) board.scrollLeft += deltaX;
            }

            _tlDragScrollFrame = requestAnimationFrame(_runTlDragAutoScroll);
          }

          function _trackTlDragPointer(ev, colBody) {
            if (!_draggedCardId) return;
            _tlDragPointer = {
              x: ev.clientX,
              y: ev.clientY,
              colBody: colBody || null,
              updatedAt: performance.now(),
            };
            if (!_tlDragScrollFrame) {
              _tlDragScrollFrame = requestAnimationFrame(_runTlDragAutoScroll);
            }
          }

          function _getCustomOrders() {
            try { return JSON.parse(localStorage.getItem('lacos_tl_card_order') || '{}'); } catch { return {}; }
          }
          function _saveCustomOrders(orders) {
            try { localStorage.setItem('lacos_tl_card_order', JSON.stringify(orders)); } catch {}
          }

          function _getPlaceholder(cardH) {
            if (!_tlPlaceholderEl) {
              _tlPlaceholderEl = document.createElement('div');
              _tlPlaceholderEl.className = 'kanban-placeholder';
            }
            if (cardH) _tlPlaceholderEl.style.height = `${cardH}px`;
            return _tlPlaceholderEl;
          }

          function _clearDragOverEffects() {
            if (_tlPlaceholderEl && _tlPlaceholderEl.parentElement) {
              _tlPlaceholderEl.remove();
            }
            document.querySelectorAll('.kanban-col-body.col-over').forEach(b => b.classList.remove('col-over'));
            document.querySelectorAll('.kcard.kcard-over').forEach(c => c.classList.remove('kcard-over'));
          }

          function tlCardDragStart(ev, orderId, colKey, el) {
            _stopTlDragAutoScroll();
            _draggedCardId = orderId;
            _draggedColKey = colKey;
            ev.dataTransfer.setData('text/plain', orderId);
            ev.dataTransfer.effectAllowed = 'move';
            if (el) el.classList.add('dragging');
          }

          function tlCardDragOver(ev, el, colKey) {
            const types = Array.from(ev.dataTransfer?.types || []);
            if (types.includes('Files')) {
              ev.preventDefault();
              el.classList.add('kdrag');
              return;
            }
            if (_draggedCardId) {
              ev.preventDefault();
              ev.dataTransfer.dropEffect = 'move';

              const colBody = el.closest('.kanban-col-body');
              if (colBody) {
                _trackTlDragPointer(ev, colBody);
                document.querySelectorAll('.kanban-col-body.col-over').forEach(b => b !== colBody && b.classList.remove('col-over'));
                colBody.classList.add('col-over');
              }

              // Drag over kartu itu sendiri -> hapus placeholder jika ada
              if (el.dataset?.oid === _draggedCardId) {
                if (_tlPlaceholderEl && _tlPlaceholderEl.parentElement) _tlPlaceholderEl.remove();
                return;
              }

              const parent = el.parentNode;
              if (!parent) return;

              const cardsInCol = Array.from(parent.querySelectorAll(':scope > .kcard'));
              const draggedEl = cardsInCol.find(c => c.dataset?.oid === _draggedCardId);

              const sourceIdx = cardsInCol.indexOf(draggedEl);
              const targetIdx = cardsInCol.indexOf(el);

              const rect = el.getBoundingClientRect();
              const midY = rect.top + rect.height / 2;
              const isLower = ev.clientY > midY;
              const cardH = el.offsetHeight || 90;
              const ph = _getPlaceholder(cardH);

              if (sourceIdx !== -1 && targetIdx !== -1 && _draggedColKey === colKey) {
                // Drag di dalam kolom yang sama
                if (targetIdx === sourceIdx + 1) {
                  if (isLower) {
                    if (el.nextSibling !== ph) parent.insertBefore(ph, el.nextSibling);
                  } else {
                    if (_tlPlaceholderEl && _tlPlaceholderEl.parentElement) _tlPlaceholderEl.remove();
                  }
                } else if (targetIdx === sourceIdx - 1) {
                  if (!isLower) {
                    if (el !== ph) parent.insertBefore(ph, el);
                  } else {
                    if (_tlPlaceholderEl && _tlPlaceholderEl.parentElement) _tlPlaceholderEl.remove();
                  }
                } else if (targetIdx > sourceIdx + 1) {
                  if (isLower) {
                    if (el.nextSibling !== ph) parent.insertBefore(ph, el.nextSibling);
                  } else {
                    if (el !== ph) parent.insertBefore(ph, el);
                  }
                } else if (targetIdx < sourceIdx - 1) {
                  if (!isLower) {
                    if (el !== ph) parent.insertBefore(ph, el);
                  } else {
                    if (el.nextSibling !== ph) parent.insertBefore(ph, el.nextSibling);
                  }
                }
              } else {
                // Drag antar kolom lain
                if (isLower) {
                  if (el.nextSibling !== ph) parent.insertBefore(ph, el.nextSibling);
                } else {
                  if (el !== ph) parent.insertBefore(ph, el);
                }
              }
            }
          }

          function tlCardDragLeave(ev, el) {
            el.classList.remove('kdrag');
          }

          function tlColDragOver(ev, el, colKey) {
            if (_draggedCardId) {
              ev.preventDefault();
              ev.dataTransfer.dropEffect = 'move';
              _trackTlDragPointer(ev, el);
              document.querySelectorAll('.kanban-col-body.col-over').forEach(b => b !== el && b.classList.remove('col-over'));
              el.classList.add('col-over');

              const otherCards = Array.from(el.querySelectorAll('.kcard')).filter(c => c.dataset?.oid !== _draggedCardId);
              if (otherCards.length === 0) {
                const ph = _getPlaceholder(90);
                if (!el.contains(ph)) {
                  el.appendChild(ph);
                }
              }
            }
          }

          async function tlColDrop(ev, colKey, el) {
            if (_draggedCardId) {
              ev.preventDefault();
              ev.stopPropagation();
              tlCardDrop(ev, null, colKey, el);
            }
          }

          async function tlCardDrop(ev, targetOrderId, targetColKey, el) {
            if (ev) ev.stopPropagation();
            const draggedId = _draggedCardId;
            const sourceColKey = _draggedColKey;
            _stopTlDragAutoScroll();
            _clearDragOverEffects();

            // 1. File Upload Drop
            if (ev.dataTransfer?.files?.length) {
              if (!targetOrderId) return;
              ev.preventDefault();
              const files = Array.from(ev.dataTransfer.files);
              el.classList.add('kuploading');
              let ok = 0, fail = 0;
              for (const f of files) {
                try {
                  const fd = new FormData();
                  fd.append('file', f);
                  await apiForm('POST', `/orders/${targetOrderId}/attachments`, fd);
                  ok++;
                } catch { fail++; }
              }
              el.classList.remove('kuploading');
              toast(fail ? `${ok} lampiran diupload, ${fail} gagal` : `${ok} lampiran diupload ke kartu`);
              await loadTimelineOrders();
              rTimeline();
              return;
            }

            // 2. Card Drag Drop (Reorder / Sequential Stage Move)
            if (draggedId) {
              ev.preventDefault();
              const order = TIMELINE_ORDERS.find(o => o.id === draggedId);
              if (!order) return;

              // CASE A: Cross-Column Drag (Drag ke kolom lain)
              if (targetColKey && targetColKey !== sourceColKey) {
                const nxt = window.AppWorkflow.nextAction(order, { roleCategory: _userRoleCategory, userRole: _userRole });

                const targetColDef = TL_COLS.find(c => c.key === targetColKey);
                // Pilihan kedua ikut sah: kartu antrean cutting yang diseret ke Finalisasi =
                // "Selesai, tanpa Rakit"; kartu desain yang diseret ke Rakit = "Langsung ke Rakit".
                const tujuan = [nxt, nxt?.alt].find(a => a && !a.finalisasi && targetColDef?.statuses.includes(a.next));

                if (tujuan) {
                  tlQuickAction(order.id, tujuan.next);
                } else {
                  toast(`Drag ke kolom lain hanya berlaku untuk tahap pekerjaan berikutnya secara berurutan`, 'warning');
                }
                return;
              }

              // CASE B: Same-Column Reorder (Drag di dalam kolom yang sama)
              if (targetOrderId && draggedId !== targetOrderId) {
                const colKey = targetColKey || sourceColKey;
                const colDef = TL_COLS.find(c => c.key === colKey);
                if (!colDef) return;

                let colItems = TIMELINE_ORDERS.filter(o => colDef.statuses.includes(o.status));
                const customOrders = _getCustomOrders();
                let currentOrder = (customOrders[colKey] || colItems.map(o => o.id)).slice();

                if (!currentOrder.includes(draggedId)) currentOrder.push(draggedId);
                if (!currentOrder.includes(targetOrderId)) currentOrder.push(targetOrderId);

                const fromIdx = currentOrder.indexOf(draggedId);
                const toIdx = currentOrder.indexOf(targetOrderId);

                if (fromIdx !== -1 && toIdx !== -1) {
                  currentOrder.splice(fromIdx, 1);
                  currentOrder.splice(toIdx, 0, draggedId);
                  customOrders[colKey] = currentOrder;
                  _saveCustomOrders(customOrders);
                  toast('Urutan kartu diperbarui', 'info');
                  rTimeline();
                }
              }
            }
          }

          function tlCardDragEnd(ev, el) {
            _draggedCardId = null;
            _draggedColKey = null;
            _stopTlDragAutoScroll();
            _clearDragOverEffects();
            document.querySelectorAll('.kcard').forEach(c => {
              c.classList.remove('dragging');
              c.classList.remove('kcard-over');
              c.classList.remove('kdrag');
            });
          }

          async function refreshTimelineNow(silent = false) {
            const btn = document.getElementById('tl-refresh-btn');
            if (btn) {
              btn.disabled = true;
              btn.textContent = 'Merefresh...';
            }
            try {
              await loadTimelineOrders();
              rTimeline();
              if (!silent) toast('Timeline diperbarui');
            } catch {
              if (!silent) toast('Gagal refresh timeline', 'error');
            } finally {
              if (btn) {
                btn.disabled = false;
                btn.textContent = '↻ Refresh';
              }
            }
          }

          async function refreshTimelineNowGuarded(silent = false) {
            if (_tlRefreshInFlight) return;
            const now = Date.now();
            if (now - _tlRefreshLastAt < 800) return;
            _tlRefreshLastAt = now;
            _tlRefreshInFlight = true;
            try {
              await refreshTimelineNow(silent);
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

          const _stc = (window.stColor || ((n, fb) => fb)); // warna kolom dari token :root (fallback hex)
          const TL_COLS = [
            { key:'antrian', label:'Antrian',  sub:'Menunggu dikerjakan', get color(){ return _stc('--st-blue','#4fa3e0'); }, statuses:['confirmed'] },
            { key:'desain',  label:'Desain',   sub:'Proses kreatif',      get color(){ return _stc('--st-purple','#a78bfa'); }, statuses:['design_in_progress','design_review','revision_requested','design_approved'] },
            // Produksi dua tim (2026-10-22): antrean mesin cetak/cutting, lalu tim fabrikasi.
            // Kunci 'produksi' dipertahankan untuk kolom rakit — pilihan tab HP & urutan kartu
            // yang tersimpan di localStorage tetap berlaku untuk tim produksi.
            { key:'cutting', label:'Cetak & Cutting', tab:'Cutting', sub:'Antrean mesin', get color(){ return _stc('--st-sky','#38bdf8'); }, statuses:['ready_for_production'] },
            { key:'produksi',label:'Rakit & Finishing', tab:'Rakit', sub:'Tim fabrikasi', get color(){ return _stc('--st-orange','#fb923c'); }, statuses:['ready_for_assembly','in_production'] },
            { key:'serah',   label:'Finalisasi', tab:'Final', sub:'Koordinasi CS',      get color(){ return _stc('--st-teal','#14b8a6'); }, statuses:['production_done','handover_pending','picked_up','installation_scheduled','installation_done'] },
          ];

          // ── Tab kolom (HP) ──
          // Di HP papan menampilkan SATU kolom selebar layar; tab di atasnya memilih kolom.
          // Dulu empat kolom 86vw digeser ke samping — kolom CS (Finalisasi) paling kanan, tiga
          // geseran. Bawaan per peran (produksi → Produksi, desain → Desain, lainnya → Finalisasi);
          // pilihan terakhir diingat per pengguna di perangkat itu. Dari tablet tab tersembunyi dan
          // data-kolom-hp tidak berefek (aturannya hanya di @media --sampai-hp).
          let _tlKolomHp = null;
          const _tlKolomKey = () => `lacos_tl_kolom_hp:${_currentUserId || ''}`;
          function _tlKolomHpAktif() {
            if (_tlKolomHp) return _tlKolomHp;
            let simpan = null;
            try { simpan = localStorage.getItem(_tlKolomKey()); } catch {}
            if (TL_COLS.some(c => c.key === simpan)) return (_tlKolomHp = simpan);
            // Bawaan tidak di-cache: peran bisa belum terbaca saat render pertama (skeleton).
            return _userRoleCategory === 'cutting' ? 'cutting' : _userRoleCategory === 'production' ? 'produksi' : _userRoleCategory === 'design' ? 'desain' : 'serah';
          }
          function _tlRenderKolomTabs(perCol) {
            const aktif = _tlKolomHpAktif();
            const board = document.getElementById('kanban-board');
            if (board) board.dataset.kolomHp = aktif;
            const el = document.getElementById('tl-col-tabs');
            if (!el) return;
            el.innerHTML = TL_COLS.map(col => {
              const n = perCol ? (perCol.find(p => p.col.key === col.key)?.items.length ?? 0) : '';
              return `<button type="button" role="tab" class="tl-col-tab" data-kolom="${col.key}" aria-selected="${col.key === aktif}" title="${col.label}" style="--tl-col:${col.color}" onclick="tlPilihKolom('${col.key}')">${col.tab || col.label}<b>${n}</b></button>`;
            }).join('');
            // Chip HP digeser: chip aktif (mis. Final, paling kanan) selalu terlihat. Dari tablet
            // bilahnya tersembunyi (scrollWidth = clientWidth = 0) → tidak berbuat apa-apa.
            const on = el.querySelector('[aria-selected="true"]');
            if (on && el.scrollWidth > el.clientWidth) {
              el.scrollLeft = Math.max(0, on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2);
            }
          }
          function tlPilihKolom(key) {
            if (!TL_COLS.some(c => c.key === key)) return;
            _tlKolomHp = key;
            try { localStorage.setItem(_tlKolomKey(), key); } catch {}
            rTimeline();
          }

          const TL_STEP = {
            confirmed:              'Menunggu Desain',
            design_in_progress:     'Sedang Didesain',
            design_review:          'Menunggu Approval',
            revision_requested:     'Revisi Desain',
            design_approved:        'Siap Kirim ke Cetak/Cutting',
            ready_for_production:   'Antri Cetak/Cutting',
            ready_for_assembly:     'Siap Dirakit',
            in_production:          'Sedang Dirakit',
            production_done:        'Siap Diserahkan',
            handover_pending:       'Menunggu Pengambilan',
            picked_up:              'Diambil Customer',
            installation_scheduled: 'Jadwal Pemasangan',
            installation_done:      'Pemasangan Selesai',
          };

          // Tanda-tangan ringkas dari field yang benar-benar memengaruhi tampilan kartu.
          // Dipakai untuk skip re-render kartu yang datanya tidak berubah — supaya kartu
          // lain (termasuk <img> thumbnail-nya) tidak ikut di-flash tiap ada broadcast realtime.
          // Penanda kepala Timeline: jumlah order telat & diam, sekaligus filter (tekan lagi =
          // tampilkan semua). Aturannya di order-workflow.js — sama dengan Penjualan & Dashboard.
          let _tlFilterPenanda = null; // null | 'telat' | 'diam'
          function _tlRenderPenanda(now) {
            const el = document.getElementById('tl-penanda');
            if (!el) return;
            const n = { telat: 0, diam: 0 };
            TIMELINE_ORDERS.forEach(o => {
              const p = window.AppWorkflow.penandaOrder(o, now);
              if (p.telat) n.telat++;
              if (p.diam) n.diam++;
            });
            if (_tlFilterPenanda && !n[_tlFilterPenanda]) _tlFilterPenanda = null;
            const chip = (k, label) => n[k]
              ? `<button type="button" class="tl-chip tl-chip--${k}" aria-pressed="${_tlFilterPenanda === k}" onclick="tlFilterPenanda('${k}')">${label} <b>${n[k]}</b></button>`
              : '';
            el.innerHTML = chip('telat', 'Telat') + chip('diam', `Diam ≥ ${window.AppWorkflow.STALE_DAYS} hari`);
          }
          function tlFilterPenanda(k) {
            _tlFilterPenanda = _tlFilterPenanda === k ? null : k;
            rTimeline();
          }
          function _tlLolosFilter(o, now) {
            return !_tlFilterPenanda || !!window.AppWorkflow.penandaOrder(o, now)[_tlFilterPenanda];
          }

          function _tlCardSig(o) {
            const thumb = o.attachment_thumb || o.thumbnail || null;
            const p = window.AppWorkflow.penandaOrder(o);
            return [
              p.telat, p.diam ? p.hari : '',
              o.status, o.updated_at, o.customer_nama, o.catatan, o.deadline, o.deadline_time,
              o.latest_revision_brief?.text, o.latest_revision_brief?.created_at,
              o.has_catatan, o.task_count || o.tasks_count, o.task_done_count || o.tasks_done_count,
              o.attachment_count || o.attachments_count, thumb?.url || thumb?.id,
              Array.isArray(o.labels) ? o.labels.map(l => l.text + l.color).join(',') : '',
            ].join('|');
          }

          function _tlCardHtml(o, col, today) {
            const nxt = window.AppWorkflow.nextAction(o, { roleCategory: _userRoleCategory, userRole: _userRole });
            const sm = ORD_ST[o.status] || ORD_ST.draft;
            const now = new Date();
            const penanda = window.AppWorkflow.penandaOrder(o, now);
            const sejakTxt = o.status_sejak ? new Date(o.status_sejak).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '';
            const marksHtml = (penanda.telat || penanda.diam) ? `<span class="kcard-marks">${
              penanda.telat ? '<span class="kcard-mark kcard-mark--telat">Telat</span>' : ''}${
              penanda.diam ? `<span class="kcard-mark kcard-mark--diam" title="Belum berpindah status sejak ${esc(sejakTxt)}">Diam ${penanda.hari} hari</span>` : ''
            }</span>` : '';
            const noteFlag = !!(o.has_catatan || (o.catatan && String(o.catatan).trim()));
            const taskCount = Number(o.task_count || o.tasks_count || 0);
            const taskDoneCount = Number(o.task_done_count || o.tasks_done_count || 0);
            const attachmentCount = Number(o.attachment_count || o.attachments_count || 0);
            const thumb = o.attachment_thumb || o.thumbnail || null;
            const thumbUrl = thumb?.id
              ? `${WORKER_URL}/orders/${o.id}/attachments/${thumb.id}/image?thumbnail=1`
              : (thumb?.url || '');
            const thumbName = thumb?.file_name || thumb?.name || 'Lampiran gambar';
            const revisionBrief = o.latest_revision_brief?.text || '';
            const showRevisionBrief = revisionBrief && Number(o.revision_count || 0) > 0 &&
              ['revision_requested', 'design_in_progress', 'design_review'].includes(o.status);
            const flagItems = [
              noteFlag ? {
                title: 'Ada catatan',
                icon: '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/>'
              } : null,
              taskCount > 0 ? {
                title: `${Math.min(taskDoneCount, taskCount)}/${taskCount} checklist selesai`,
                done: taskDoneCount >= taskCount,
                icon: '<path d="M13 5h8"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/>',
                text: `${Math.min(taskDoneCount, taskCount)}/${taskCount}`
              } : null,
              attachmentCount > 0 ? {
                title: `${attachmentCount} lampiran`,
                icon: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'
              } : null,
            ].filter(Boolean);
            const flagHtml = flagItems.length
              ? `<div class="kcard-flags">${flagItems.map(f => `<span class="kcard-flag ${f.done ? 'done' : ''}" title="${esc(f.title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${f.icon}</svg>${f.text ? `<span>${esc(f.text)}</span>` : ''}</span>`).join('')}</div>`
              : '';
            const thumbHtml = thumbUrl
              ? `<div class="kcard-thumb" title="${esc(thumbName)}"><img src="${esc(thumbUrl)}" alt="${esc(thumbName)}" draggable="false" loading="lazy" onload="this.parentElement.classList.add('loaded')" onerror="this.parentElement.classList.add('no-img')"><div class="kcard-thumb-fb"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg><span>Gambar</span></div></div>`
              : '';

            // Progressive deadline bar — "Telat" memakai aturan tunggal (deadline tanpa jam =
            // sampai 23.59); dulu kartu sudah "Telat" sejak pagi di hari tenggatnya.
            let dlHtml = `<div class="kcard-dl"><div class="kcard-dl-track"></div></div>`;
            if (o.deadline) {
              const start = new Date(o.created_at); start.setHours(0,0,0,0);
              const end   = window.AppWorkflow.jatuhTempo(o);
              const total = end - start;
              const pct   = penanda.telat ? 100 : Math.min(Math.max(total > 0 ? Math.round((now - start) / total * 100) : 0, 0), 99);
              const fc    = penanda.telat ? 'var(--danger-soft)' : pct >= 80 ? 'var(--warning)' : pct >= 50 ? '#f59e0b' : 'var(--success-bright)';
              const lbl   = penanda.telat ? 'Telat' : pct >= 80 ? 'Mepet' : pct >= 50 ? 'Perhatian' : 'On track';
              const dt    = end.toLocaleDateString('id-ID',{day:'2-digit',month:'short'}) + (o.deadline_time ? `, ${String(o.deadline_time).slice(0,5)}` : '');
              dlHtml = `<div class="kcard-dl">
                <div class="kcard-dl-row">
                  <span class="kcard-dl-label" style="color:${fc}">${lbl}</span>
                  <span class="kcard-dl-date" style="color:${fc}">${dt}</span>
                </div>
                <div class="kcard-dl-track"><div class="kcard-dl-fill" style="width:${pct}%;background:${fc}"></div></div>
              </div>`;
            }

            return `<div class="kcard" data-oid="${o.id}" data-sig="${esc(_tlCardSig(o))}" draggable="true" onclick="openOrdFromTimeline('${o.id}')" ondragstart="tlCardDragStart(event,'${o.id}','${col.key}',this)" ondragover="tlCardDragOver(event,this,'${col.key}')" ondragleave="tlCardDragLeave(event,this)" ondrop="tlCardDrop(event,'${o.id}','${col.key}',this)" ondragend="tlCardDragEnd(event,this)">
              <div class="kcard-stripe" style="background:${col.color}"></div>
              <div class="kcard-top">
                <span class="kcard-nomor">${esc(o.nomor_order)}</span>
                ${marksHtml}
              </div>
              <div class="kcard-customer">${esc(o.customer_nama || 'Walk-in')}</div>
              <div class="kcard-meta">
                <span class="kcard-type" style="font-size:11px;padding:3px 8px;color:${sm.color};background:${sm.bg};border:1px solid color-mix(in srgb, ${sm.color} 20%, transparent)">${esc(TL_STEP[o.status] || sm.label)}</span>
                ${Array.isArray(o.labels) && o.labels.length ? o.labels.map(l=>`<span style="font-size:10px;padding:2px 7px;border-radius:20px;background:${esc(l.color)}22;color:${esc(l.color)};border:1px solid ${esc(l.color)}44;font-weight:600;white-space:nowrap">${esc(l.text)}</span>`).join('') : ''}
              </div>
              ${thumbHtml}
              ${showRevisionBrief ? `<div class="kcard-note kcard-revision-brief"><strong>Brief Revisi</strong>${mdLiteInline(revisionBrief)}</div>` : ''}
              ${o.catatan ? `<div class="kcard-note">${mdLiteInline(o.catatan)}</div>` : '<div class="kcard-gap"></div>'}
              <div class="kcard-footer" ondragstart="event.stopPropagation()">
                ${nxt ? `<button class="kcard-qbtn" onclick="event.stopPropagation();${nxt.finalisasi ? `bukaFinalisasi('${o.id}')` : `tlQuickAction('${o.id}','${nxt.next}',this)`}">${esc(nxt.label)}</button>` : ''}
                ${nxt?.alt ? `<button class="kcard-qbtn kcard-qbtn--alt" onclick="event.stopPropagation();tlQuickAction('${o.id}','${nxt.alt.next}',this)">${esc(nxt.alt.label)}</button>` : ''}
                ${flagHtml}
              </div>
              ${dlHtml}
            </div>`;
          }

          // Patch isi satu kolom: kartu yang sig-nya sama dipertahankan (dipindah posisi via
          // appendChild kalau perlu, bukan dibuat ulang) supaya <img> di dalamnya tidak reload/flash.
          // Hanya kartu yang datanya benar-benar berubah (atau baru/hilang) yang disentuh DOM-nya.
          function _tlPatchColumnBody(bodyEl, items, col, today) {
            const existing = new Map();
            bodyEl.querySelectorAll(':scope > .kcard[data-oid]').forEach(el => existing.set(el.dataset.oid, el));
            const frag = document.createDocumentFragment();
            for (const o of items) {
              const prev = existing.get(o.id);
              const sig = _tlCardSig(o);
              if (prev && prev.dataset.sig === sig) {
                existing.delete(o.id);
                frag.appendChild(prev); // reuse node as-is (moveable, tidak recreate <img>)
              } else {
                if (prev) prev.remove(); // buang node lama dulu — jangan cuma lepas dari tracking map
                const tmp = document.createElement('div');
                tmp.innerHTML = _tlCardHtml(o, col, today);
                frag.appendChild(tmp.firstElementChild);
                existing.delete(o.id);
              }
            }
            // sisa di `existing` = order yang pindah kolom/status atau hilang dari daftar → hapus
            existing.forEach(el => el.remove());
            if (!items.length) {
              bodyEl.innerHTML = '<div class="kanban-col-empty">Kosong</div>';
            } else {
              const emptyEl = bodyEl.querySelector(':scope > .kanban-col-empty');
              if (emptyEl) emptyEl.remove();
              bodyEl.appendChild(frag);
            }
          }

          // Skeleton kanban — ditampilkan sesaat sebelum loadTimelineOrders() selesai,
          // supaya board tidak kosong blank waktu fetch pertama (go('timeline')).
          function renderTimelineSkeleton() {
            const boardEl = document.getElementById('kanban-board');
            if (!boardEl || boardEl.querySelector('.kcard, .sk-kcard')) return; // sudah ada data/skeleton — jangan timpa
            const skCard = () => `<div class="sk-kcard sk-col" style="gap:10px">
              <span class="sk sk-text sk-sm sk-w40"></span>
              <span class="sk sk-text sk-lg sk-w80"></span>
              <span class="sk sk-text sk-sm sk-w25" style="border-radius:20px"></span>
            </div>`;
            boardEl.innerHTML = TL_COLS.map(col => `<div class="kanban-col" data-kolom="${col.key}">
              <div class="kanban-col-hd" style="background:${col.color}0d;border-color:${col.color}28">
                <div class="kanban-col-hd-l">
                  <div class="kanban-col-dot" style="background:${col.color}"></div>
                  <span class="kanban-col-title" style="color:${col.color}">${col.label}</span>
                  <span class="kanban-col-sub">${col.sub}</span>
                </div>
                <span class="kanban-col-cnt" style="background:${col.color}20;color:${col.color}"><span class="sk sk-text sk-sm" style="width:14px;display:inline-block"></span></span>
              </div>
              <div class="kanban-col-body">${skCard().repeat(2)}</div>
              <div class="kanban-col-ft"></div>
            </div>`).join('');
            _tlRenderKolomTabs(null);
          }

          function rTimeline() {
            // Guard: rTimeline() jg dipanggil dari refresh background (realtime broadcast
            // order_changed dari user/order LAIN, lihat _tlHandleBroadcast) yg bisa nembak
            // kapan aja — bukan cuma saat user lagi buka Timeline. Tanpa guard ini,
            // tl-kanban-mode ke-toggle ON di <body> sementara user lagi di halaman LAIN,
            // bikin .content (scroll container semua page) freeze di scrollTop saat itu
            // (bug: "scroll ke bawah lalu macet, gak bisa scroll balik ke atas").
            if (document.getElementById('page-timeline')?.classList.contains('on')) {
              document.body.classList.toggle('tl-kanban-mode', _tlView === 'kanban');
            }
            const now = new Date();
            _tlRenderPenanda(now);
            const sub = document.getElementById('timeline-sub');
            if (sub) {
              const tampil = TIMELINE_ORDERS.filter(o => _tlLolosFilter(o, now)).length;
              sub.textContent = _tlFilterPenanda ? `${tampil} dari ${TIMELINE_ORDERS.length} order aktif` : `${TIMELINE_ORDERS.length} order aktif`;
            }
            if (_tlView === 'calendar') { rTimelineCalendar(); return; }
            const boardEl = document.getElementById('kanban-board');
            if (!boardEl) return;

            const today = new Date(); today.setHours(0,0,0,0);

            // Skeleton (sk-kcard) belum konten asli — treat sebagai belum ada render sungguhan,
            // supaya dibangun penuh (bukan di-patch, yang tidak akan membuang node skeleton-nya).
            const isFirstRender = boardEl.children.length !== TL_COLS.length || !!boardEl.querySelector('.sk-kcard');

            const customOrders = _getCustomOrders();
            const perCol = TL_COLS.map(col => {
              const customSeq = customOrders[col.key] || [];
              const items = TIMELINE_ORDERS
                .filter(o => col.statuses.includes(o.status) && _tlLolosFilter(o, now))
                .sort((a,b) => {
                  if (customSeq.length) {
                    const idxA = customSeq.indexOf(a.id);
                    const idxB = customSeq.indexOf(b.id);
                    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                    if (idxA !== -1) return -1;
                    if (idxB !== -1) return 1;
                  }
                  // 1. Sort deadline terdekat ke atas
                  const da = _dlDate(a);
                  const db = _dlDate(b);
                  if (da && db && da.getTime() !== db.getTime()) return da.getTime() - db.getTime();
                  if (da && !db) return -1;
                  if (!da && db) return 1;
                  // 2. Stable fallback: created_at & ID (supaya kartu tidak melompat tiap kali updated_at berubah)
                  const ca = a.created_at ? new Date(a.created_at).getTime() : 0;
                  const cb = b.created_at ? new Date(b.created_at).getTime() : 0;
                  if (ca !== cb) return ca - cb;
                  return String(a.id).localeCompare(String(b.id));
                });
              return { col, items };
            });
            _tlRenderKolomTabs(perCol);

            if (isFirstRender) {
              boardEl.innerHTML = perCol.map(({ col, items }) => `<div class="kanban-col" data-kolom="${col.key}">
                <div class="kanban-col-hd" style="background:${col.color}0d;border-color:${col.color}28">
                  <div class="kanban-col-hd-l">
                    <div class="kanban-col-dot" style="background:${col.color}"></div>
                    <span class="kanban-col-title" style="color:${col.color}">${col.label}</span>
                    <span class="kanban-col-sub">${col.sub}</span>
                  </div>
                  <span class="kanban-col-cnt" style="background:${col.color}20;color:${col.color}">${items.length}</span>
                </div>
                <div class="kanban-col-body" ondragover="tlColDragOver(event,this,'${col.key}')" ondrop="tlColDrop(event,'${col.key}',this)">
                  ${items.map(o => _tlCardHtml(o, col, today)).join('') || `<div class="kanban-col-empty">Kosong</div>`}
                </div>
                <div class="kanban-col-ft"></div>
              </div>`).join('');
              return;
            }

            const colEls = boardEl.querySelectorAll(':scope > .kanban-col');
            perCol.forEach(({ col, items }, i) => {
              const colEl = colEls[i];
              if (!colEl) return;
              const cntEl = colEl.querySelector('.kanban-col-cnt');
              if (cntEl) cntEl.textContent = items.length;
              const bodyEl = colEl.querySelector('.kanban-col-body');
              if (bodyEl) _tlPatchColumnBody(bodyEl, items, col, today);
            });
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
            document.body.classList.toggle('tl-kanban-mode', v === 'kanban');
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
            // Lebar kolom label = --tl-cal-label-w (CSS: 190px, 125px di HP). Dulu konstanta 190
            // di sini, sehingga di HP garis hari ini, penanda bulan & arsiran akhir pekan bergeser 65px.
            const kiri = px => `calc(var(--tl-cal-label-w) + ${px}px)`;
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
              ? `<div class="tl-cal-today-line" style="left:${kiri(todayIdx * DAY_W + Math.floor(DAY_W/2))}"></div>`
              : '';

            // Month separator lines in body
            const monthLinesHtml = monthMarkers.map(m =>
              m.idx === 0 ? '' :
              `<div class="tl-cal-month-marker" style="left:${kiri(m.idx * DAY_W)}"></div>
               <div class="tl-cal-month-label" style="left:${kiri(m.idx * DAY_W + 4)}">${m.label}</div>`
            ).join('');

            // Grid column lines behind rows
            const colLinesHtml = dates.map((d, i) => {
              const isWeekend = d.getDay() === 0 || d.getDay() === 6;
              return isWeekend
                ? `<div style="position:absolute;top:0;bottom:0;left:${kiri(i * DAY_W)};width:${DAY_W}px;background:color-mix(in srgb, var(--text) 1.5%, transparent);pointer-events:none;z-index:0"></div>`
                : '';
            }).join('');

            // Orders
            const nowCal = new Date();
            const orders = TIMELINE_ORDERS.filter(o => _tlLolosFilter(o, nowCal));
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
                  const overdue  = window.AppWorkflow.isOrderOverdue(o, nowCal);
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
                  <span style="font-size:10px;font-weight:700;padding:1px 5px;border-radius:8px;color:${sm.color};background:${sm.bg};margin-top:1px;display:inline-block">${sm.label}</span>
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

          // Order yang sedang diproses quick action-nya — tap ulang diabaikan (lihat advOrdStatus).
          const _tlQuickBusy = new Set();
          async function tlQuickAction(orderId, nextStatus, btn) {
            if (_tlQuickBusy.has(orderId)) return;
            _tlQuickBusy.add(orderId);
            const label = btn?.textContent;
            if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Memproses…'; }
            try {
              await _tlQuickAction(orderId, nextStatus);
            } finally {
              _tlQuickBusy.delete(orderId);
              // Kartu biasanya sudah dirender ulang; kalau belum (gagal), pulihkan tombolnya.
              if (btn?.isConnected && btn.disabled) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; }
            }
          }
          async function _tlQuickAction(orderId, nextStatus) {
            // Quick action dari kartu timeline. JANGAN menimpa _oj — itu order yang sedang
            // tampil di modal; kartu lain yang ditekan dulu mengganti isi modal yang terbuka.
            const order = ORDERS.find(o => o.id === orderId) || TIMELINE_ORDERS.find(o => o.id === orderId);
            if (!order) { toast('Order tidak ditemukan', 'error'); return; }
            try {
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

