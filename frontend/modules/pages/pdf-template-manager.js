          // ─── TEMPLATE MODULE ──────────────────────────────────────────────────────────
          let _tplList = [], _tplEditingId = null, _tplEditingType = null;
          let _tplEditorHtml = null, _tplEditorCss = null;

          async function loadPdfTemplates() {
            const area = document.getElementById('tpl-list-area');
            if (!area) return;
            try { _tplList = await api('GET', '/pdf-templates'); rPdfTemplateList(); }
            catch (e) { area.innerHTML = '<div style="color:var(--accent2)">Gagal memuat: ' + esc(e.message) + '</div>'; }
          }

          function rPdfTemplateListLegacy() {
            const area = document.getElementById('tpl-list-area');
            if (!area) return;
            const types = [
              { key: 'brief',            label: 'Brief Estimasi',    sub: 'Landing page — PDF estimasi produk' },
              { key: 'invoice',          label: 'Invoice / Nota',    sub: 'Cetak kwitansi per order (Penjualan)' },
              { key: 'sph',              label: 'SPH',               sub: 'Surat penawaran harga per order' },
              { key: 'laporan_produk',   label: 'Laporan Produk',    sub: 'Export PDF detail dan HPP produk' },
              { key: 'laporan_keuangan', label: 'Laporan Keuangan',  sub: 'Laba rugi, rekap, pos akun, arus kas, neraca, dan per order' },
              ..._FIN_PDF_TEMPLATE_TYPES.map(({ key, label, sub }) => ({ key, label, sub })),
            ];
            area.innerHTML = types.map(t => {
              const typeTemplates = _tplList.filter(x => x.type === t.key);
              const rows = typeTemplates.map(tpl => `
                <div style="display:flex;align-items:center;gap:8px;padding:10px 14px;background:var(--bg2);border-radius: var(--r-sm);border:1px solid var(--border);">
                  <div style="flex:1;min-width:0;">
                    <div style="font-size:14px;font-weight:500;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(tpl.name)}</div>
                    <div style="font-size:10px;color:var(--accent);font-weight:600;margin-top:1px;">Visual Designer</div>
                  </div>
                  ${tpl.is_active ? '<span style="font-size:11px;background:var(--success);color:#fff;padding:2px 10px;border-radius:20px;font-weight:700;letter-spacing:.5px;flex-shrink:0;">Aktif</span>' : ''}
                  <button class="btn btn-sm btn-ghost" onclick="openPdfDesigner('${tpl.id}','${tpl.type}')">Edit</button>
                  ${!tpl.is_active ? '<button class="btn btn-sm btn-ghost" onclick="activatePdfTemplate(\'' + tpl.id + '\')">Aktifkan</button>' : ''}
                  ${!tpl.is_active ? '<button class="btn btn-sm btn-ghost" style="color:var(--accent2)" onclick="deletePdfTemplate(\'' + tpl.id + '\')">Hapus</button>' : ''}
                </div>`).join('');
              return `<div class="card" style="margin-bottom:16px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:${typeTemplates.length ? '14' : '0'}px;">
                  <div><div class="ctitle">${esc(t.label)}</div><div class="csub">${esc(t.sub)}</div></div>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-sm btn-acc" onclick="openPdfDesigner(null,'${t.key}')">+ Baru</button>
                  </div>
                </div>
                ${rows || '<div style="font-size:13px;color:var(--text3);">Belum ada template — menggunakan default bawaan.</div>'}
              </div>`;
            }).join('');
          }

          const _TPL_TYPES = [
            { key: 'brief',            label: 'Brief Estimasi',    short: 'Brief',    sub: 'PDF estimasi produk dari landing page',             usage: 'Landing page' },
            { key: 'invoice',          label: 'Invoice / Nota',    short: 'Invoice',  sub: 'Cetak kwitansi per order di modul Penjualan',       usage: 'Penjualan' },
            { key: 'sph',              label: 'SPH',               short: 'SPH',      sub: 'Surat penawaran harga dari draft order',            usage: 'Penjualan' },
            { key: 'spk',              label: 'SPK',               short: 'SPK',      sub: 'Surat perintah kerja untuk tim produksi',           usage: 'Penjualan' },
            { key: 'laporan_produk',   label: 'Laporan Produk',    short: 'Produk',   sub: 'Export PDF detail produk, dimensi, dan HPP',        usage: 'Produk' },
            { key: 'laporan_keuangan', label: 'Laporan Keuangan',  short: 'Keuangan', sub: 'Laba rugi, rekap, pos akun, arus kas, neraca, dan per order', usage: 'Keuangan' },
            ..._FIN_PDF_TEMPLATE_TYPES.map(({ key, label, short, sub, usage }) => ({ key, label, short, sub, usage })),
          ];
          let _tplFilterType = 'all';
          let _tplFilterStatus = 'all';
          let _tplSearch = '';

          function tplTypeMeta(type) {
            return _TPL_TYPES.find(t => t.key === type) || { key: type, label: type, short: type, sub: '', usage: '-' };
          }

          function tplIcon(type) {
            const map = {
              brief: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>',
              invoice: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 17V7"/><path d="M16 8h-6a2 2 0 0 0 0 4h4a2 2 0 0 1 0 4H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/></svg>',
              sph: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
              laporan_produk: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
              laporan_keuangan: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
            };
            if (type && String(type).startsWith('laporan_keuangan_')) return map.laporan_keuangan;
            return map[type] || map.brief;
          }

          function tplBadge(kind, label, dot = false) {
            const cls = {
              success: 'tpl-badge-success',
              warning: 'tpl-badge-warning',
              info: 'tpl-badge-info',
              muted: 'tpl-badge-muted',
            }[kind] || 'tpl-badge-muted';
            return `<span class="tpl-badge ${cls}">${dot ? '<span class="tpl-status-dot"></span>' : ''}${esc(label)}</span>`;
          }

          function tplDate(v) {
            if (!v) return '-';
            const d = new Date(v);
            if (Number.isNaN(d.getTime())) return '-';
            return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
          }

          function tplModeLabel(tpl) {
            if (tpl?.has_design_json) return 'Visual Designer';
            if (tpl?.has_html) return 'HTML Legacy';
            if (tpl && ('has_design_json' in tpl || 'has_html' in tpl)) return 'Kosong';
            return 'Visual Designer';
          }

          function tplSetTypeFilter(type) {
            _tplFilterType = type || 'all';
            rPdfTemplateList();
          }

          function tplSetStatusFilter(status) {
            _tplFilterStatus = status || 'all';
            rPdfTemplateList();
          }

          function tplSetSearch(value) {
            _tplSearch = value || '';
            rPdfTemplateList();
          }

          function tplOpenNewFromFilter() {
            const type = _tplFilterType && _tplFilterType !== 'all' ? _tplFilterType : 'invoice';
            openPdfDesigner(null, type);
          }

          function tplMatchesFilters(tpl) {
            const q = _tplSearch.trim().toLowerCase();
            if (_tplFilterStatus === 'active' && !tpl.is_active) return false;
            if (_tplFilterStatus === 'draft' && tpl.is_active) return false;
            if (_tplFilterStatus === 'default') return false;
            if (!q) return true;
            const meta = tplTypeMeta(tpl.type);
            return [tpl.name, meta.label, tplModeLabel(tpl)].some(v => String(v || '').toLowerCase().includes(q));
          }

          function tplRow(tpl) {
            const meta = tplTypeMeta(tpl.type);
            const id = esc(tpl.id);
            const type = esc(tpl.type);
            const status = tpl.is_active ? tplBadge('success', 'Aktif', true) : tplBadge('warning', 'Draft', true);
            const mode = tplModeLabel(tpl);
            const updated = tplDate(tpl.updated_at || tpl.created_at);
            const usage = tpl.is_active ? `Dipakai ${meta.usage}` : 'Belum dipakai';
            return `
              <div class="tpl-row ${tpl.is_active ? 'active' : ''}">
                <div class="tpl-main">
                  <div class="tpl-name">${esc(tpl.name || 'Tanpa nama')}</div>
                  <div class="tpl-meta"><span>${esc(usage)}</span><span class="tpl-dot"></span><span>${esc(meta.label)}</span></div>
                </div>
                <div class="tpl-data-cell">
                  <div class="tpl-cell-label">Status</div>
                  ${status}
                </div>
                <div class="tpl-data-cell">
                  <div class="tpl-cell-label">Mode</div>
                  <div class="tpl-cell-value">${esc(mode)}</div>
                </div>
                <div class="tpl-data-cell">
                  <div class="tpl-cell-label">Update</div>
                  <div class="tpl-cell-value">${esc(updated)}</div>
                </div>
                <div class="tpl-row-actions">
                  ${!tpl.is_active ? `<button class="btn btn-sm btn-ghost" onclick="activatePdfTemplate('${id}')">Aktifkan</button>` : ''}
                  <button class="btn-icon" title="Preview" onclick="previewPdfTemplateById('${id}','${type}')"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg></button>
                  <button class="btn-icon" title="Edit" onclick="openPdfDesigner('${id}','${type}')"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg></button>
                  <button class="btn-icon" title="Duplicate" onclick="duplicatePdfTemplate('${id}')"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg></button>
                  ${tpl.is_active
                    ? `<button class="btn-icon" disabled title="Template aktif tidak bisa dihapus"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>`
                    : `<button class="btn-icon" title="Hapus" style="color:var(--accent2)" onclick="deletePdfTemplate('${id}')"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>`}
                </div>
              </div>`;
          }

          function tplDefaultBox(t) {
            return `
              <div class="tpl-default-box">
                <div>
                  <div class="tpl-default-title">Default bawaan sedang dipakai</div>
                  <div class="tpl-default-copy">Belum ada custom template untuk tipe ini. Generate PDF tetap berjalan lewat fallback bawaan.</div>
                </div>
                <button class="btn btn-sm btn-ghost" onclick="previewPdfDefault('${esc(t.key)}')">Preview Default</button>
              </div>`;
          }

          function tplTypeSection(t, allRows) {
            const visibleRows = allRows.filter(tplMatchesFilters);
            const active = allRows.find(x => x.is_active);
            const isDefaultActive = !active;
            const showDefault = isDefaultActive && ['all', 'active', 'default'].includes(_tplFilterStatus) && (!_tplSearch || 'default bawaan'.includes(_tplSearch.toLowerCase()) || t.label.toLowerCase().includes(_tplSearch.toLowerCase()));
            if (!visibleRows.length && !showDefault) return '';
            const headBadge = active
              ? tplBadge('success', 'Aktif', true)
              : tplBadge('muted', 'Default Aktif');
            return `
              <div class="tpl-type-section">
                <div class="tpl-type-head">
                  <div>
                    <div class="tpl-type-title">${tplIcon(t.key)}${esc(t.label)}</div>
                    <div class="tpl-type-copy">${esc(t.sub)}</div>
                  </div>
                  <div class="tpl-type-actions">
                    ${headBadge}
                    <button class="btn btn-sm btn-ghost" onclick="openPdfDesigner(null,'${esc(t.key)}')">Template Baru</button>
                  </div>
                </div>
                ${visibleRows.map(tplRow).join('')}
                ${showDefault ? tplDefaultBox(t) : ''}
              </div>`;
          }

          function tplSidePanel(list) {
            const typeRows = _TPL_TYPES.map(t => {
              const rows = list.filter(x => x.type === t.key);
              const active = rows.find(x => x.is_active);
              const sub = active ? active.name : 'Default bawaan';
              const badge = active ? tplBadge('success', 'Aktif') : tplBadge('muted', 'Default');
              return `
                <div class="tpl-doc-type">
                  <div class="tpl-doc-ico">${tplIcon(t.key)}</div>
                  <div><div class="tpl-doc-title">${esc(t.short)}</div><div class="tpl-doc-sub">${esc(sub)}</div></div>
                  ${badge}
                </div>`;
            }).join('');
            return `
              <aside class="tpl-panel">
                <div class="tpl-panel-head">
                  <div>
                    <div class="tpl-panel-title">Status Tipe Dokumen</div>
                    <div class="tpl-panel-sub">Ringkasan konfigurasi aktif</div>
                  </div>
                </div>
                <div class="tpl-side-section">
                  <div class="tpl-side-title">Tipe</div>
                  ${typeRows}
                </div>
                <div class="tpl-side-section">
                  <div class="tpl-side-title">Perhatian</div>
                  <div class="tpl-audit-row"><span class="tpl-audit-dot ok"></span><div><div class="tpl-audit-main">Template aktif terkunci dari hapus.</div><div class="tpl-audit-time">Sesuai aturan Worker</div></div></div>
                  <div class="tpl-audit-row"><span class="tpl-audit-dot warn"></span><div><div class="tpl-audit-main">Mode HTML Legacy ditandai kalau metadata API tersedia.</div><div class="tpl-audit-time">Tidak mengubah editor</div></div></div>
                  <div class="tpl-audit-row"><span class="tpl-audit-dot info"></span><div><div class="tpl-audit-main">Default bawaan tampil sebagai fallback aktif.</div><div class="tpl-audit-time">Tidak tersimpan di database</div></div></div>
                </div>
              </aside>`;
          }

          function rPdfTemplateList() {
            const area = document.getElementById('tpl-list-area');
            if (!area) return;
            const keepSearchFocus = document.activeElement?.id === 'tpl-search';
            const list = Array.isArray(_tplList) ? _tplList : [];
            const total = list.length;
            const active = list.filter(x => x.is_active).length;
            const draft = total - active;
            const defaultActive = _TPL_TYPES.filter(t => !list.some(x => x.type === t.key && x.is_active)).length;
            const latest = [...list].sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0))[0];
            const typeFiltered = _TPL_TYPES.filter(t => _tplFilterType === 'all' || t.key === _tplFilterType);
            const sections = typeFiltered.map(t => tplTypeSection(t, list.filter(x => x.type === t.key))).filter(Boolean).join('');
            const statusBtn = s => `class="tpl-fchip ${_tplFilterStatus === s ? 'on' : ''}" onclick="tplSetStatusFilter('${s}')"`;
            const typeBtn = t => `class="tpl-fchip ${_tplFilterType === t ? 'on' : ''}" onclick="tplSetTypeFilter('${t}')"`;
            area.innerHTML = `
              <div class="tpl-summary stagger">
                <div class="tpl-metric"><div class="tpl-metric-label">Template Custom ${tplBadge('muted', String(total))}</div><div><div class="tpl-metric-val">${total}</div><div class="tpl-metric-sub">Custom template tersimpan</div></div></div>
                <div class="tpl-metric"><div class="tpl-metric-label">Aktif ${tplBadge(active === _TPL_TYPES.length ? 'success' : 'warning', String(active))}</div><div><div class="tpl-metric-val">${active}</div><div class="tpl-metric-sub">${active + defaultActive} tipe punya fallback aktif</div></div></div>
                <div class="tpl-metric"><div class="tpl-metric-label">Draft ${tplBadge(draft ? 'warning' : 'muted', String(draft))}</div><div><div class="tpl-metric-val">${draft}</div><div class="tpl-metric-sub">Belum dipakai untuk generate PDF</div></div></div>
                <div class="tpl-metric"><div class="tpl-metric-label">Terakhir Update</div><div><div class="tpl-metric-val" style="font-size:18px">${latest ? tplDate(latest.updated_at || latest.created_at) : '-'}</div><div class="tpl-metric-sub">${latest ? esc(latest.name) : 'Belum ada custom template'}</div></div></div>
              </div>
              <div class="tpl-filter-bar stagger">
                <span class="tpl-filter-label">Tipe</span>
                <button ${typeBtn('all')}>Semua</button>
                ${_TPL_TYPES.map(t => `<button ${typeBtn(t.key)}>${esc(t.short)}</button>`).join('')}
                <span class="tpl-filter-sep"></span>
                <span class="tpl-filter-label">Status</span>
                <button ${statusBtn('all')}>Semua</button>
                <button ${statusBtn('active')}>Aktif</button>
                <button ${statusBtn('draft')}>Draft</button>
                <button ${statusBtn('default')}>Default</button>
                <input id="tpl-search" class="inp tpl-search" value="${esc(_tplSearch)}" oninput="tplSetSearch(this.value)" placeholder="Cari nama template..." />
              </div>
              <div class="tpl-layout stagger">
                <div class="tpl-panel">
                  <div class="tpl-panel-head">
                    <div><div class="tpl-panel-title">Library Template</div><div class="tpl-panel-sub">Satu template aktif per tipe dokumen</div></div>
                  </div>
                  ${sections || '<div class="empty"><p style="font-size:12px">Tidak ada template sesuai filter.</p></div>'}
                </div>
                ${tplSidePanel(list)}
              </div>`;
            const search = document.getElementById('tpl-search');
            if (search && keepSearchFocus) {
              search.focus();
              const len = search.value.length;
              search.setSelectionRange(len, len);
            }
          }

          function showTplPreviewModal(url, title, filename) {
            const old = document.getElementById('tpl-preview-modal');
            if (old) old.remove();
            const modal = document.createElement('div');
            modal.id = 'tpl-preview-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:9300;background:rgba(0,0,0,.75);display:flex;flex-direction:column;';
            modal.innerHTML = `
              <div style="display:flex;align-items:center;gap:10px;padding:8px 14px;background:var(--bg2);flex-shrink:0;border-bottom:1px solid var(--border);">
                <span style="font-size:13px;font-weight:700;">${esc(title || 'Preview Template')}</span>
                <div style="flex:1"></div>
                <a href="${esc(url)}" download="${esc(filename || 'preview-template.pdf')}" class="btn btn-sm btn-ghost">Download</a>
                <button id="tpl-preview-close" class="btn btn-sm btn-ghost">Tutup</button>
              </div>
              <iframe src="${esc(url)}" style="flex:1;border:none;width:100%;background:#fff;"></iframe>`;
            document.body.appendChild(modal);
            document.getElementById('tpl-preview-close').addEventListener('click', () => {
              if (String(url).startsWith('blob:')) URL.revokeObjectURL(url);
              modal.remove();
            });
          }

          async function tplPreviewTemplate(tpl, type, title) {
            const sample = JSON.parse(JSON.stringify(_TPL_SAMPLE_DATA[type] || {}));
            if (sample.qr_url) { try { sample.qr_dataurl = await _qrToDataUrl(sample.qr_url); } catch (_) {} }
            let design = tpl?.design_json;
            if (typeof design === 'string') { try { design = JSON.parse(design); } catch (_) { design = null; } }
            if (design) {
              let blobUrl;
              try { blobUrl = await renderDesignToPdf(design, sample, null, { preview: true }); }
              catch (e) { toast('Preview gagal: ' + e.message, 'error'); return; }
              showTplPreviewModal(blobUrl, title || tpl?.name, 'preview-' + type + '.pdf');
              return;
            }
            const html = tpl?.html || _PDF_DEFAULT_TEMPLATES[type] || '';
            if (!html) { toast('Template kosong', 'error'); return; }
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.HANDLEBARS);
            _initPdfHandlebars();
            let rendered;
            try { rendered = Handlebars.compile(html)(sample); }
            catch (e) { toast('Template error: ' + e.message, 'error'); return; }
            const blob = new Blob(['<!doctype html><html><head><meta charset="UTF-8"><style>' + (tpl?.css || '') + '</style></head><body>' + rendered + '</body></html>'], { type: 'text/html' });
            showTplPreviewModal(URL.createObjectURL(blob), title || tpl?.name || 'Default Template', 'preview-' + type + '.html');
          }

          async function previewPdfTemplateById(id, type) {
            try {
              const tpl = await api('GET', '/pdf-templates/' + id);
              await tplPreviewTemplate(tpl, tpl.type || type, tpl.name);
            } catch (e) { toast('Preview gagal: ' + e.message, 'error'); }
          }

          async function previewPdfDefault(type) {
            await tplPreviewTemplate({ type, html: _PDF_DEFAULT_TEMPLATES[type], css: '' }, type, 'Default ' + tplTypeMeta(type).label);
          }

          async function duplicatePdfTemplate(id) {
            try {
              const tpl = await api('GET', '/pdf-templates/' + id);
              const name = (tpl.name || 'Template') + ' Copy';
              await api('POST', '/pdf-templates', {
                type: tpl.type,
                name,
                html: tpl.html || '',
                css: tpl.css || '',
                design_json: tpl.design_json || null,
              });
              toast('Template diduplikasi');
              _tplList = await api('GET', '/pdf-templates');
              rPdfTemplateList();
            } catch (e) { toast('Gagal duplicate: ' + e.message, 'error'); }
          }

          async function openPdfTemplateEditor(id, type) {
            _tplEditingId = id;
            _tplEditingType = type;
            let initHtml = _PDF_DEFAULT_TEMPLATES[type] || '', initCss = '', initName = '';
            if (id) {
              try { const t = await api('GET', '/pdf-templates/' + id); initHtml = t.html || initHtml; initCss = t.css || ''; initName = t.name || ''; }
              catch (e) { toast('Gagal load template: ' + e.message, 'error'); return; }
            }
            const typeLabel = tplTypeMeta(type).label || type;
            const vars = _TPL_VARS[type] || [];
            const overlay = document.createElement('div');
            overlay.id = 'tpl-editor-overlay';
            overlay.style.cssText = 'position:fixed;inset:0;background:var(--bg);z-index:9000;display:flex;flex-direction:column;overflow:hidden;';
            overlay.innerHTML = `
              <div style="display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--border);flex-shrink:0;background:var(--card);">
                <button class="btn btn-ghost btn-sm" onclick="closePdfTemplateEditor()">&#8592; Kembali</button>
                <span style="font-size:12px;color:var(--text3);">${esc(typeLabel)}</span>
                <span style="color:var(--border);">|</span>
                <input id="tpl-name-inp" class="inp" placeholder="Nama template..." value="${esc(initName)}" style="font-size:14px;font-weight:600;max-width:260px;padding:4px 10px;">
                <div style="flex:1;"></div>
                <button class="btn btn-sm btn-ghost" onclick="previewPdfTemplate()">Preview</button>
                <button class="btn btn-sm btn-acc" onclick="savePdfTemplate()">Simpan</button>
              </div>
              <div style="display:flex;flex:1;overflow:hidden;">
                <div style="width:210px;flex-shrink:0;border-right:1px solid var(--border);overflow-y:auto;padding:12px 10px;background:var(--card);">
                  <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text3);margin-bottom:8px;">Variables</div>
                  ${vars.map(([v, desc]) => `<div style="margin-bottom:5px;"><button class="btn btn-ghost btn-sm" style="width:100%;justify-content:flex-start;font-size:11px;font-family: var(--mono);padding:3px 7px;text-align:left;" onclick="tplInsertVar('{{${v}}}')">{{${v}}}</button><div style="font-size:10px;color:var(--text3);padding:0 7px;line-height:1.3;">${esc(desc)}</div></div>`).join('')}
                  <div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--border);">
                    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text3);margin-bottom:6px;">Handlebars</div>
                    <div style="font-size:10px;color:var(--text3);line-height:2;font-family: var(--mono);">{{#each arr}}<br>{{/each}}<br>{{#if val}}<br>{{/if}}<br>{{#ifEq a "b"}}<br>{{/ifEq}}<br>{{rupiah num}}<br>{{upper str}}</div>
                  </div>
                  <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
                    <button class="btn btn-ghost btn-sm" style="width:100%;font-size:11px;" onclick="tplLoadDefault()">Load Default</button>
                  </div>
                </div>
                <div style="flex:1;display:flex;flex-direction:column;overflow:hidden;">
                  <div style="display:flex;border-bottom:1px solid var(--border);padding:0 14px;flex-shrink:0;background:var(--card);">
                    <button id="tpl-tab-html" class="btn btn-ghost" style="border-radius:0;border-bottom:2px solid var(--accent);font-size:12px;padding:7px 14px;" onclick="switchTplTab('html')">HTML</button>
                    <button id="tpl-tab-css"  class="btn btn-ghost" style="border-radius:0;border-bottom:2px solid transparent;font-size:12px;padding:7px 14px;" onclick="switchTplTab('css')">CSS</button>
                  </div>
                  <div id="tpl-editor-html-wrap" style="flex:1;overflow:auto;"></div>
                  <div id="tpl-editor-css-wrap"  style="flex:1;overflow:auto;display:none;"></div>
                </div>
              </div>`;
            document.body.appendChild(overlay);
            await AppModuleLoader.ensureCss(APP_CDN_LIBS.CM_STYLE);
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.CM);
            await Promise.all([
              AppModuleLoader.ensureLib(APP_CDN_LIBS.CM_XML),
              AppModuleLoader.ensureLib(APP_CDN_LIBS.CM_CSS_M),
              AppModuleLoader.ensureLib(APP_CDN_LIBS.CM_HTML),
            ]);
            _tplEditorHtml = CodeMirror(document.getElementById('tpl-editor-html-wrap'), { value: initHtml, mode: 'htmlmixed', lineNumbers: true, lineWrapping: true, tabSize: 2 });
            _tplEditorHtml.setSize('100%', 'calc(100vh - 89px)');
            _tplEditorCss  = CodeMirror(document.getElementById('tpl-editor-css-wrap'),  { value: initCss,  mode: 'css',       lineNumbers: true, lineWrapping: true, tabSize: 2 });
            _tplEditorCss.setSize('100%', 'calc(100vh - 89px)');
          }

          function switchTplTab(tab) {
            document.getElementById('tpl-editor-html-wrap').style.display = tab === 'html' ? '' : 'none';
            document.getElementById('tpl-editor-css-wrap').style.display  = tab === 'css'  ? '' : 'none';
            document.getElementById('tpl-tab-html').style.borderBottomColor = tab === 'html' ? 'var(--accent)' : 'transparent';
            document.getElementById('tpl-tab-css').style.borderBottomColor  = tab === 'css'  ? 'var(--accent)' : 'transparent';
            if (tab === 'html' && _tplEditorHtml) _tplEditorHtml.refresh();
            if (tab === 'css'  && _tplEditorCss)  _tplEditorCss.refresh();
          }

          function tplInsertVar(text) {
            const editor = document.getElementById('tpl-editor-css-wrap')?.style.display === 'none' ? _tplEditorHtml : _tplEditorCss;
            if (!editor) return;
            editor.replaceRange(text, editor.getCursor());
            editor.focus();
          }

          function tplLoadDefault() {
            if (!_tplEditorHtml) return;
            showConfirm('Muat template default?', 'Konten editor saat ini akan ditimpa template default.', () => {
              _tplEditorHtml.setValue(_PDF_DEFAULT_TEMPLATES[_tplEditingType] || '');
              if (_tplEditorCss) _tplEditorCss.setValue('');
            }, 'Timpa');
          }

          function closePdfTemplateEditor() {
            _tplEditorHtml = null; _tplEditorCss = null;
            const ov = document.getElementById('tpl-editor-overlay');
            if (ov) ov.remove();
          }

          async function savePdfTemplate() {
            const name = document.getElementById('tpl-name-inp')?.value.trim();
            if (!name) { toast('Nama template wajib diisi', 'error'); return; }
            const html = _tplEditorHtml?.getValue() || '';
            const css  = _tplEditorCss?.getValue()  || '';
            try {
              if (_tplEditingId) await api('PUT', '/pdf-templates/' + _tplEditingId, { name, html, css });
              else               await api('POST', '/pdf-templates', { name, html, css, type: _tplEditingType });
              toast('Template disimpan');
              closePdfTemplateEditor();
              _tplList = await api('GET', '/pdf-templates');
              rPdfTemplateList();
            } catch (e) { toast('Gagal simpan: ' + e.message, 'error'); }
          }

          async function activatePdfTemplate(id) {
            try {
              await api('POST', '/pdf-templates/' + id + '/activate');
              toast('Template diaktifkan');
              _tplList = await api('GET', '/pdf-templates');
              rPdfTemplateList();
            } catch (e) { toast('Gagal: ' + e.message, 'error'); }
          }

          function deletePdfTemplate(id) {
            showConfirm('Hapus template?', 'Template ini akan dihapus permanen.', async () => {
              try {
                await api('DELETE', '/pdf-templates/' + id);
                _tplList = _tplList.filter(t => t.id !== id);
                rPdfTemplateList();
                toast('Template dihapus');
              } catch (e) { toast('Gagal hapus: ' + e.message, 'error'); }
            });
          }

          async function previewPdfTemplate() {
            if (!_tplEditorHtml) { toast('Editor belum siap', 'error'); return; }
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.HANDLEBARS);
            _initPdfHandlebars();
            const html = _tplEditorHtml.getValue();
            const css  = _tplEditorCss?.getValue() || '';
            const sample = _TPL_SAMPLE_DATA[_tplEditingType] || {};
            let rendered;
            try { rendered = Handlebars.compile(html)(sample); }
            catch (e) { toast('Handlebars error: ' + e.message, 'error'); return; }
            const blob = new Blob(['<style>' + css + '</style>' + rendered], { type: 'text/html' });
            const url = URL.createObjectURL(blob);
            window.open(url, '_blank');
            setTimeout(() => URL.revokeObjectURL(url), 10000);
          }
