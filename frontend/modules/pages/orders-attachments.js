          let _attDrag = null;

          // Galeri berkas untuk mode timeline. Di sana brief kerja dimulai dari melihat
          // gambar, jadi thumbnail 40px pada baris daftar terlalu kecil untuk dipakai.
          // Gambar tampil sebagai grid; non-gambar tetap jadi baris ringkas di bawahnya.
          function _renderOrdAttGallery() {
            if (!_ojAttachments.length) {
              return '<div style="font-size:11.5px;color:var(--text3);padding:10px 0">Belum ada berkas.</div>';
            }
            const imgs = [], others = [];
            _ojAttachments.forEach((a, i) => {
              const url = orderAttachmentUrl(a);
              (isOrderImageAttachment(a) && url ? imgs : others).push({ a, i, url });
            });
            const gridHtml = imgs.length ? `
              <div class="od-att-gal">
                ${imgs.map(({ a, i, url }) => `
                  <button type="button" class="od-att-tile" onclick="openOrderAttachmentPreview(${i})" title="${esc(a.file_name || 'Lampiran')}">
                    <img src="${esc(url)}" alt="${esc(a.file_name || 'Lampiran')}" loading="lazy" onerror="this.closest('.od-att-tile').classList.add('broken')">
                    <span class="od-att-cap">${esc(a.file_name || 'Lampiran')}</span>
                  </button>`).join('')}
              </div>` : '';
            const othersHtml = others.length ? `
              <div class="od-att-files">
                ${others.map(({ a, i, url }) => `
                  <div class="od-att-file">
                    <span style="flex-shrink:0;line-height:0">${attTypeIcon(a.file_name, a.mime_type)}</span>
                    <span class="od-att-fname">${esc(a.file_name || 'Lampiran')}</span>
                    ${url ? `<a class="btn btn-sm btn-ghost" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Buka</a>` : ''}
                    <button type="button" class="btn-icon" title="Unduh" onclick="downloadOrdAttachment(${i})" style="width:24px;height:24px;flex-shrink:0"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg></button>
                  </div>`).join('')}
              </div>` : '';
            return gridHtml + othersHtml;
          }

          function _renderOrdAttList() {
            if (!_ojAttachments.length) return '<div style="font-size:11px;color:var(--text3);padding:4px 0">Belum ada lampiran.</div>';
            if (!document.getElementById('att-drag-style')) {
              const s = document.createElement('style');
              s.id = 'att-drag-style';
              s.textContent = '.att-placeholder{opacity:.15!important;background:transparent!important;border:1.5px dashed var(--border2)!important;}';
              document.head.appendChild(s);
            }
            const firstImgIdx = _ojAttachments.findIndex(a => isOrderImageAttachment(a) && orderAttachmentUrl(a));
            return _ojAttachments.map((a, attIdx) => {
              const attUrl = orderAttachmentUrl(a);
              const canPreviewImage = isOrderImageAttachment(a) && attUrl;
              const isCover = attIdx === firstImgIdx;
              const thumbHtml = canPreviewImage
                ? `<div style="width:40px;height:40px;border-radius:var(--r-sm);overflow:hidden;flex-shrink:0;cursor:pointer;background:var(--bg)" onclick="openOrderAttachmentPreview(${attIdx})" title="Lihat gambar">
                     <img src="${esc(attUrl)}" alt="${esc(a.file_name || 'Lampiran')}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block" onerror="this.style.display='none'">
                   </div>`
                : `<div style="flex-shrink:0;line-height:0">${attTypeIcon(a.file_name, a.mime_type)}</div>`;
              const openControl = attUrl && !canPreviewImage
                ? `<a class="btn btn-sm btn-ghost" href="${esc(attUrl)}" target="_blank" rel="noopener noreferrer">Buka</a>`
                : '';
              const downloadControl = attUrl
                ? `<button type="button" class="btn-icon" title="Unduh" onclick="downloadOrdAttachment(${attIdx})" style="width:26px;height:26px;flex-shrink:0"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg></button>`
                : '';
              return `<div class="ord-att-row" data-att-idx="${attIdx}" style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--card2)">
                <span style="cursor:grab;color:var(--text3);font-size:14px;flex-shrink:0;user-select:none;line-height:1;touch-action:none" title="Drag untuk ubah urutan" onpointerdown="attDragHandleDown(event,${attIdx})">⠿</span>
                ${thumbHtml}
                <div style="min-width:0;flex:1">
                  <div style="display:flex;align-items:center;gap:4px">
                    <span style="font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.file_name || 'Lampiran')}</span>
                    ${isCover ? `<span style="font-size:9px;font-weight:700;color:var(--blue);background:var(--blue)18;border-radius:3px;padding:1px 5px;flex-shrink:0;white-space:nowrap">Cover</span>` : ''}
                  </div>
                  <div style="font-size:10px;color:var(--text3)">${esc(a.uploaded_by_name || 'Unknown')} · ${new Date(a.created_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                </div>
                ${downloadControl}
                <div style="display:flex;gap:4px;flex-shrink:0">
                  ${openControl}
                  <button type="button" class="btn-icon" title="Ganti nama" onclick="renameOrdAttachment(${attIdx}, event)" style="width:26px;height:26px;flex-shrink:0"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .622.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg></button>
                  <button type="button" class="btn-icon" title="Hapus" onclick="delOrdAttachment('${a.id}')" style="width:26px;height:26px;flex-shrink:0;color:var(--err)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg></button>
                </div>
              </div>`;
            }).join('');
          }

          function attDragHandleDown(ev, idx) {
            ev.preventDefault();
            if (_attDrag) return;
            const listEl = document.getElementById('ord-att-list');
            if (!listEl) return;
            const itemEls = Array.from(listEl.children);
            const srcEl = itemEls[idx];
            if (!srcEl) return;

            const cachedRects = itemEls.map(el => el.getBoundingClientRect());
            const rect = cachedRects[idx];
            const offsetY = ev.clientY - rect.top;
            const offsetX = ev.clientX - rect.left;

            const clone = srcEl.cloneNode(true);
            clone.style.cssText = srcEl.style.cssText + `;position:fixed;top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;z-index:var(--z-top);pointer-events:none;transform:scale(1.04) rotate(1.2deg);box-shadow:0 10px 30px rgba(0,0,0,.22);opacity:.97;transition:transform .12s ease,box-shadow .12s ease`;
            document.body.appendChild(clone);

            srcEl.classList.add('att-placeholder');
            itemEls.forEach((el, i) => { if (i !== idx) el.style.transition = 'transform .18s cubic-bezier(.4,0,.2,1)'; });

            _attDrag = { idx, toIdx: idx, clone, srcEl, listEl, itemEls, cachedRects, offsetY, offsetX };

            if (navigator.vibrate) navigator.vibrate(28);
            document.addEventListener('pointermove', _attPtrMove, { passive: false });
            document.addEventListener('pointerup', _attPtrUp, { once: true });
            document.addEventListener('pointercancel', _attPtrUp, { once: true });
          }

          function _attPtrMove(ev) {
            if (!_attDrag) return;
            ev.preventDefault();
            const { clone, itemEls, idx, cachedRects, offsetY, offsetX } = _attDrag;

            clone.style.top = (ev.clientY - offsetY) + 'px';
            clone.style.left = (ev.clientX - offsetX) + 'px';

            const cloneMidY = ev.clientY - offsetY + cachedRects[idx].height / 2;
            let newToIdx = 0, bestDist = Infinity;
            for (let i = 0; i < itemEls.length; i++) {
              const r = cachedRects[i];
              const d = Math.abs(cloneMidY - (r.top + r.height / 2));
              if (d < bestDist) { bestDist = d; newToIdx = i; }
            }
            if (newToIdx === _attDrag.toIdx) return;
            _attDrag.toIdx = newToIdx;

            const shiftH = cachedRects[idx].height + 5;
            itemEls.forEach((el, i) => {
              if (i === idx) return;
              let shift = 0;
              if (idx < newToIdx && i > idx && i <= newToIdx) shift = -shiftH;
              else if (idx > newToIdx && i >= newToIdx && i < idx) shift = shiftH;
              el.style.transform = shift ? `translateY(${shift}px)` : '';
            });
          }

          async function _attPtrUp() {
            if (!_attDrag) return;
            document.removeEventListener('pointermove', _attPtrMove);

            const { clone, srcEl, itemEls, idx, toIdx, cachedRects } = _attDrag;
            _attDrag = null;

            const targetRect = cachedRects[toIdx];
            clone.style.transition = 'top .14s ease,left .14s ease,transform .14s ease,opacity .1s ease';
            clone.style.top = targetRect.top + 'px';
            clone.style.left = targetRect.left + 'px';
            clone.style.transform = 'scale(1) rotate(0deg)';
            clone.style.opacity = '0';

            await new Promise(r => setTimeout(r, 150));
            clone.remove();

            srcEl.classList.remove('att-placeholder');
            itemEls.forEach(el => { el.style.transform = ''; el.style.transition = ''; });

            if (idx !== toIdx) {
              const arr = [..._ojAttachments];
              const [moved] = arr.splice(idx, 1);
              arr.splice(toIdx, 0, moved);
              _ojAttachments = arr;
              const listElFresh = document.getElementById('ord-att-list');
              if (listElFresh) listElFresh.innerHTML = _renderOrdAttList();
              try {
                await api('PUT', `/orders/${_oj.id}/attachments/reorder`, { ids: arr.map(a => a.id) });
                syncTimelineOrderSideData();
              } catch { toast('Gagal simpan urutan lampiran', 'error'); }
            }
          }

          async function refreshOrdAttachments() {
            if (!_oj?.id) return;
            try {
              _ojAttachments = await api('GET', `/orders/${_oj.id}/attachments`) || [];
            } catch {
              _ojAttachments = [];
            }
          }

          function isOrderImageAttachment(a) {
            const name = String(a?.file_name || a?.filename || a?.name || a?.url || a?.file_url || a?.trello_url || '');
            const mime = String(a?.mime_type || a?.type || '');
            return /^image\//i.test(mime) || /\.(png|jpe?g|webp|gif|bmp|svg)(\?.*)?$/i.test(name);
          }

          function orderAttachmentUrl(a, orderId = _oj?.id) {
            if (!a) return '';
            if (a.url) return a.url;
            if (a.file_url) return a.file_url;
            if (a.id && orderId) return `${WORKER_URL}/orders/${orderId}/attachments/${a.id}/image`;
            return a.trello_url || '';
          }

          function ensureOrderAttachmentPreviewModal() {
            let el = document.getElementById('mo-ord-att-preview');
            if (el) return el;
            el = document.createElement('div');
            el.className = 'overlay';
            el.id = 'mo-ord-att-preview';
            el.onclick = (ev) => { if (ev.target === el) cModal('mo-ord-att-preview'); };
            el.innerHTML = `
              <div class="modal" style="width:min(980px,96vw);max-height:92vh;overflow:hidden;display:flex;flex-direction:column">
                <div class="mhd" style="gap:10px">
                  <div style="min-width:0;flex:1">
                    <div class="mtitle" id="ord-att-preview-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Lampiran</div>
                    <div id="ord-att-preview-sub" style="font-size:11px;color:var(--text3);margin-top:2px">Preview gambar</div>
                  </div>
                  <a class="btn btn-sm btn-ghost" id="ord-att-preview-open" href="#" target="_blank" rel="noopener noreferrer">Buka tab</a>
                  <button class="btn-icon" onclick="cModal('mo-ord-att-preview')" title="Tutup" style="width:30px;height:30px">×</button>
                </div>
                <div style="padding:14px;background:var(--bg);display:flex;align-items:center;justify-content:center;min-height:220px;overflow:auto">
                  <img id="ord-att-preview-img" alt="" style="max-width:100%;max-height:calc(92vh - 112px);object-fit:contain;border-radius:var(--r-sm)">
                  <div id="ord-att-preview-error" style="display:none;text-align:center;color:var(--text3);font-size:12px;padding:32px">Gambar tidak bisa dimuat. Coba buka di tab baru.</div>
                </div>
              </div>`;
            document.body.appendChild(el);
            return el;
          }

          function showOrderAttachmentPreview(src, title = 'Lampiran', openUrl = src) {
            if (!src) {
              toast('URL lampiran tidak tersedia', 'warn');
              return;
            }
            ensureOrderAttachmentPreviewModal();
            const img = document.getElementById('ord-att-preview-img');
            const err = document.getElementById('ord-att-preview-error');
            const titleEl = document.getElementById('ord-att-preview-title');
            const openEl = document.getElementById('ord-att-preview-open');
            if (titleEl) titleEl.textContent = title || 'Lampiran';
            if (openEl) openEl.href = openUrl || src;
            if (err) err.style.display = 'none';
            if (img) {
              img.style.display = 'block';
              img.alt = title || 'Lampiran';
              img.onerror = () => {
                img.style.display = 'none';
                if (err) err.style.display = 'block';
              };
              img.src = src;
            }
            oModal('mo-ord-att-preview');
          }

          function openOrderAttachmentPreview(idx) {
            const a = _ojAttachments[idx];
            const url = orderAttachmentUrl(a);
            if (!url) {
              toast('URL lampiran tidak tersedia', 'warn');
              return;
            }
            if (!isOrderImageAttachment(a)) {
              window.open(url, '_blank', 'noopener,noreferrer');
              return;
            }
            showOrderAttachmentPreview(url, a.file_name || a.filename || a.name || 'Lampiran', a.trello_url || url);
          }

          async function downloadOrdAttachment(idx) {
            const a = _ojAttachments[idx];
            const url = orderAttachmentUrl(a);
            const filename = a?.file_name || a?.filename || a?.name || 'lampiran';
            if (!url) {
              toast('URL lampiran tidak tersedia', 'warn');
              return;
            }
            try {
              const res = await fetch(url);
              if (!res.ok) throw new Error('fetch gagal');
              const blob = await res.blob();
              const objUrl = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = objUrl;
              link.download = filename;
              document.body.appendChild(link);
              link.click();
              link.remove();
              setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
            } catch {
              // Fallback kalau fetch gagal (mis. CORS) — minimal user tetap bisa save-as manual
              window.open(url, '_blank', 'noopener,noreferrer');
            }
          }

          async function saveOrdTrelloCard() {
            if (!_oj?.id) return;
            const inp = document.getElementById('ord-trello-card');
            const cardId = (inp?.value || '').trim();
            if (!cardId) {
              toast('Isi Trello Card ID dulu', 'warn');
              return;
            }
            try {
              const updated = await api('PUT', `/orders/${_oj.id}/trello-card`, { trello_card_id: cardId });
              _oj = setState('_oj', { ..._oj, ...updated });
              const i = ORDERS.findIndex(o => o.id === _oj.id);
              if (i >= 0) ORDERS[i].trello_card_id = cardId;
              toast('Trello Card terhubung');
              renderOrdModal();
            } catch { }
          }

          function pickOrdAttachment() {
            const el = document.getElementById('ord-att-file');
            if (el) el.click();
          }

          async function onOrdAttachmentPicked(ev) {
            const files = Array.from(ev?.target?.files || []);
            if (!files.length || !_oj?.id) return;
            await _uploadOrdFiles(files);
            if (ev?.target) ev.target.value = '';
          }

          async function onOrdAttDrop(ev) {
            ev.preventDefault();
            const dz = document.getElementById('ord-att-drop');
            if (dz) dz.classList.remove('over');
            const files = Array.from(ev.dataTransfer?.files || []);
            if (!files.length || !_oj?.id) return;
            await _uploadOrdFiles(files);
          }

          async function _uploadOrdFiles(files) {
            const dz = document.getElementById('ord-att-drop');
            let ok = 0, fail = 0;
            for (let i = 0; i < files.length; i++) {
              const f = files[i];
              if (dz) dz.innerHTML = `<span class="att-drop-lbl">Mengupload ${i + 1} dari ${files.length}...</span><span class="att-drop-sub">${esc(f.name)}</span>`;
              try {
                const fd = new FormData();
                fd.append('file', f);
                await apiForm('POST', `/orders/${_oj.id}/attachments`, fd);
                ok++;
              } catch { fail++; }
            }
            // Refresh data — jangan biarkan kegagalan fetch timeline membatalkan render.
            // (Jika throw sebelum renderOrdModal, modal nyangkut & tombol action hilang.)
            try { await refreshOrdAttachments(); } catch {}
            try { syncTimelineOrderSideData(); } catch {}
            try { _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || []; } catch {}
            renderOrdModal();
            const _accEl = document.getElementById('ord-att-acc');
            if (_accEl) _accEl.open = true;
            toast(fail ? `${ok} lampiran diupload, ${fail} gagal` : `${ok} lampiran diupload`);
          }

          function attTypeIcon(name, mime) {
            name = String(name || '').toLowerCase();
            mime = String(mime || '').toLowerCase();
            if (/^image\//.test(mime) || /\.(png|jpe?g|webp|gif|bmp|svg)$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>';
            if (/application\/pdf/.test(mime) || /\.pdf$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>';
            if (/^video\//.test(mime) || /\.(mp4|mov|avi|mkv|webm)$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--info)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>';
            if (/\.(xlsx?|ods|csv)$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>';
            return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>';
          }

          function renderProdFotoList() {
            const list = document.getElementById('prod-foto-list');
            const btn = document.getElementById('prod-foto-confirm');
            if (!list) return;
            if (!_ojAttachments.length) {
              list.innerHTML = '<div style="font-size:11px;color:var(--text3);text-align:center;padding:8px 0">Belum ada foto</div>';
              btn.disabled = true; btn.style.opacity = '.5'; btn.style.cursor = 'not-allowed';
              return;
            }
            btn.disabled = false; btn.style.opacity = '1'; btn.style.cursor = 'pointer';
            list.innerHTML = `<div style="display:grid;gap:6px">${_ojAttachments.map((a, attIdx) => {
              const attUrl = orderAttachmentUrl(a);
              const canPreviewImage = isOrderImageAttachment(a) && attUrl;
              const openControl = attUrl
                ? (canPreviewImage
                  ? `<button type="button" class="btn btn-sm btn-ghost" onclick="openOrderAttachmentPreview(${attIdx})" style="font-size:11px;color:var(--accent)">Lihat</button>`
                  : `<a href="${esc(attUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--accent)">Lihat</a>`)
                : '';
              return `
              <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius: var(--r-sm);background:var(--card2)">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg>
                <span style="flex:1;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.file_name || a.name || 'Foto')}</span>
                ${openControl}
              </div>`;
            }).join('')}
            </div>`;
          }

          function showProdFotoDialog() {
            renderProdFotoList();
            oModal('mo-prod-foto');
          }

          async function onProdFotoPicked(ev) {
            const file = ev?.target?.files?.[0];
            if (!file || !_oj?.id) return;
            const fd = new FormData();
            fd.append('file', file);
            const listEl = document.getElementById('prod-foto-list');
            if (listEl) listEl.innerHTML = '<div style="text-align:center;padding:12px;color:var(--text3)"><span class="spinner" style="display:inline-block;margin-right:6px"></span>Mengupload...</div>';
            try {
              await apiForm('POST', `/orders/${_oj.id}/attachments`, fd);
              await refreshOrdAttachments();
              renderProdFotoList();
              renderOrdModal();
              toast('Foto berhasil diupload');
            } catch { toast('Gagal upload foto', 'error'); }
            if (ev?.target) ev.target.value = '';
          }

          async function confirmProdSelesai() {
            const btn = document.getElementById('prod-foto-confirm');
            if (!_ojAttachments.length) { toast('Upload foto dulu!', 'error'); return; }
            btn.disabled = true; btn.textContent = 'Memproses...';
            try {
              cModal('mo-prod-foto');
              await advOrdStatus('production_done');
            } catch { btn.disabled = false; btn.textContent = 'Konfirmasi Selesai'; }
          }

          async function delOrdAttachment(attId) {
            if (!_oj?.id || !attId) return;
            showConfirm(
              'Hapus Lampiran',
              'Hapus lampiran ini dari Trello dan riwayat order?',
              async () => {
                try {
                  await api('DELETE', `/orders/${_oj.id}/attachments/${attId}`);
                  await refreshOrdAttachments();
                  syncTimelineOrderSideData();
                  _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || [];
                  renderOrdModal();
                  toast('Lampiran dihapus');
                } catch { }
              },
              'Hapus'
            );
          }

          let _ordAttRenameIdx = null;

          function closeOrdAttRenamePopover() {
            const pop = document.getElementById('ord-att-rename-pop');
            if (pop) pop.remove();
            document.removeEventListener('mousedown', _ordAttRenamePopOutside, true);
            document.removeEventListener('keydown', _ordAttRenamePopEsc, true);
            _ordAttRenameIdx = null;
          }

          function _ordAttRenamePopOutside(ev) {
            const pop = document.getElementById('ord-att-rename-pop');
            if (pop && !pop.contains(ev.target)) closeOrdAttRenamePopover();
          }

          function _ordAttRenamePopEsc(ev) {
            if (ev.key === 'Escape') closeOrdAttRenamePopover();
          }

          function renameOrdAttachment(idx, ev) {
            ev?.stopPropagation();
            if (_ordAttRenameIdx === idx) { closeOrdAttRenamePopover(); return; }
            closeOrdAttRenamePopover();
            const a = _ojAttachments[idx];
            if (!a) return;
            _ordAttRenameIdx = idx;

            const rowEl = document.querySelector(`.ord-att-row[data-att-idx="${idx}"]`);
            const anchorRect = (ev?.currentTarget || rowEl)?.getBoundingClientRect();
            if (!anchorRect) return;

            const pop = document.createElement('div');
            pop.id = 'ord-att-rename-pop';
            pop.className = 'card';
            pop.style.cssText = 'position:fixed;z-index:var(--z-top);width:min(280px,92vw);padding:10px;display:flex;flex-direction:column;gap:8px;box-shadow:0 10px 30px rgba(0,0,0,.22);border:1px solid var(--border2);background:var(--card);border-radius:var(--r-sm)';
            pop.innerHTML = `
              <input class="inp" id="ord-att-rename-inp" placeholder="Nama file..." maxlength="255" style="width:100%;box-sizing:border-box"
                onkeydown="if(event.key==='Enter'){event.preventDefault();saveOrdAttachmentRename();}else if(event.key==='Escape'){closeOrdAttRenamePopover();}">
              <div style="display:flex;gap:6px;justify-content:flex-end">
                <button type="button" class="btn-icon" title="Batal" onclick="closeOrdAttRenamePopover()" style="width:26px;height:26px"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
                <button type="button" class="btn-icon" title="Simpan" onclick="saveOrdAttachmentRename()" style="width:26px;height:26px;color:var(--green)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></button>
              </div>`;
            document.body.appendChild(pop);

            const popW = pop.offsetWidth || 280;
            const popH = pop.offsetHeight || 90;
            let left = anchorRect.right - popW;
            left = Math.max(8, Math.min(left, window.innerWidth - popW - 8));
            let top = anchorRect.bottom + 6;
            if (top + popH > window.innerHeight - 8) top = anchorRect.top - popH - 6;
            pop.style.left = left + 'px';
            pop.style.top = top + 'px';

            const inp = document.getElementById('ord-att-rename-inp');
            if (inp) {
              inp.value = a.file_name || '';
              setTimeout(() => { inp.focus(); inp.select(); }, 30);
            }
            setTimeout(() => {
              document.addEventListener('mousedown', _ordAttRenamePopOutside, true);
              document.addEventListener('keydown', _ordAttRenamePopEsc, true);
            }, 0);
          }

          async function saveOrdAttachmentRename() {
            const idx = _ordAttRenameIdx;
            const a = _ojAttachments[idx];
            const inp = document.getElementById('ord-att-rename-inp');
            const newName = (inp?.value || '').trim();
            if (!a || !_oj?.id) return;
            if (!newName) { toast('Nama file wajib diisi', 'warn'); return; }
            if (newName === a.file_name) { closeOrdAttRenamePopover(); return; }
            try {
              await api('PUT', `/orders/${_oj.id}/attachments/${a.id}`, { file_name: newName });
              closeOrdAttRenamePopover();
              await refreshOrdAttachments();
              syncTimelineOrderSideData();
              try { _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || []; } catch {}
              renderOrdModal();
              toast('Nama lampiran diubah');
            } catch { toast('Gagal ubah nama lampiran', 'error'); }
          }

          // Paste gambar dari clipboard (Ctrl+V) — ala Trello.
          // Aktif hanya saat modal order terbuka & lampiran bisa dikelola.
          async function onOrdPasteUpload(e) {
            const modal = document.getElementById('mo-ord');
            if (!modal || !modal.classList.contains('on')) return;
            if (!_oj?.id || _ordModalSource === 'pembukuan') return;
            const items = e.clipboardData?.items;
            if (!items) return;
            const files = [];
            for (const it of items) {
              if (it.kind === 'file' && (it.type || '').startsWith('image/')) {
                const f = it.getAsFile();
                if (!f) continue;
                const ext = ((f.type.split('/')[1]) || 'png').replace('jpeg', 'jpg');
                files.push(new File([f], `paste-${Date.now()}.${ext}`, { type: f.type }));
              }
            }
            if (!files.length) return; // bukan gambar → biarkan paste default (teks ke textarea dll)
            e.preventDefault();
            await _uploadOrdFiles(files);
            const acc = document.getElementById('ord-att-acc');
            if (acc) acc.open = true;
          }
          if (!window.__ordPasteBound) {
            window.__ordPasteBound = true;
            document.addEventListener('paste', onOrdPasteUpload);
          }
