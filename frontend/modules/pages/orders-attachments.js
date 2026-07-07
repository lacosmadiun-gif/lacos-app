          let _attDragIdx = null;

          function _renderOrdAttList() {
            if (!_ojAttachments.length) return '<div style="font-size:11px;color:var(--text3);padding:4px 0">Belum ada lampiran.</div>';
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
                ? `<button type="button" class="btn-icon" title="Unduh" onclick="downloadOrdAttachment(${attIdx})" style="width:26px;height:26px;flex-shrink:0"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>`
                : '';
              return `<div draggable="true"
                ondragstart="attDragStart(${attIdx})"
                ondragover="event.preventDefault();this.style.outline='2px solid var(--blue)'"
                ondragleave="this.style.outline=''"
                ondrop="attDrop(event,${attIdx});this.style.outline=''"
                style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--card2)">
                <span style="cursor:grab;color:var(--text3);font-size:14px;flex-shrink:0;user-select:none;line-height:1" title="Drag untuk ubah urutan">⠿</span>
                ${thumbHtml}
                <div style="min-width:0;flex:1">
                  <div style="display:flex;align-items:center;gap:4px">
                    <span style="font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.file_name || 'Lampiran')}</span>
                    ${isCover ? `<span style="font-size:9px;font-weight:700;color:var(--blue);background:var(--blue)18;border-radius:3px;padding:1px 5px;flex-shrink:0;white-space:nowrap">Cover</span>` : ''}
                  </div>
                  <div style="font-size:10px;color:var(--text3)">${esc(a.uploaded_by_name || 'Unknown')} · ${new Date(a.created_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                </div>
                <div style="display:flex;gap:4px;flex-shrink:0">
                  ${openControl}
                  ${downloadControl}
                  <button class="btn btn-sm btn-ghost" onclick="delOrdAttachment('${a.id}')" ${_ordSnapshot ? 'disabled' : ''}>Hapus</button>
                </div>
              </div>`;
            }).join('');
          }

          function attDragStart(idx) {
            _attDragIdx = idx;
          }

          async function attDrop(ev, toIdx) {
            ev.preventDefault();
            if (_attDragIdx === null || _attDragIdx === toIdx) { _attDragIdx = null; return; }
            const arr = [..._ojAttachments];
            const [moved] = arr.splice(_attDragIdx, 1);
            arr.splice(toIdx, 0, moved);
            _attDragIdx = null;
            _ojAttachments = arr;
            const listEl = document.getElementById('ord-att-list');
            if (listEl) listEl.innerHTML = _renderOrdAttList();
            try {
              await api('PUT', `/orders/${_oj.id}/attachments/reorder`, { ids: arr.map(a => a.id) });
              syncTimelineOrderSideData();
            } catch { toast('Gagal simpan urutan lampiran', 'error'); }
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
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
            if (/application\/pdf/.test(mime) || /\.pdf$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="15" y2="17"/></svg>';
            if (/^video\//.test(mime) || /\.(mp4|mov|avi|mkv|webm)$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--info)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>';
            if (/\.(xlsx?|ods|csv)$/.test(name))
              return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>';
            return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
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
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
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
