          // ── PORTFOLIO CMS ──
          let PORTFOLIO = [], _portfolioFilter = '', _portfolioEditId = null;
          let _pfBrandSlugs = new Set(), _pfHighlightedBrands = new Set();
          let _portfolioBrandLogos = [];

          async function loadPortfolio() {
            document.getElementById('portfolio-grid').innerHTML = '<div style="font-size:12px;color:var(--text3)">Memuat...</div>';
            try {
              const data = await api('GET', '/portfolio');
              PORTFOLIO = Array.isArray(data) ? data : [];
            } catch { PORTFOLIO = []; }
            rPortfolioGrid();
          }

          function filterPortfolio(cat) {
            _portfolioFilter = cat;
            document.querySelectorAll('.pf-btn').forEach(b => b.classList.toggle('pf-active', b.dataset.cat === cat));
            rPortfolioGrid();
          }

          function rPortfolioGrid() {
            const list = _portfolioFilter ? PORTFOLIO.filter(p => p.kategori === _portfolioFilter) : PORTFOLIO;
            const grid = document.getElementById('portfolio-grid');
            if (!list.length) { grid.innerHTML = '<div style="font-size:12px;color:var(--text3)">Belum ada karya' + (_portfolioFilter ? ' di kategori ini' : '') + '</div>'; return; }
            grid.innerHTML = list.map(p => `
        <div class="pf-card">
          ${p.foto_url ? `<img src="${p.foto_url}" alt="${p.judul}" loading="lazy" onerror="this.style.display='none'" />` : '<div style="height:140px;background:var(--bg2);display:flex;align-items:center;justify-content:center;color:var(--text3);font-size:12px">No photo</div>'}
          <div class="pf-card-body" style="flex:1">
            <div class="pf-card-title">${p.judul}</div>
            <div style="display:flex;gap:6px;align-items:center;margin-top:4px">
              ${p.kategori ? `<span class="tag">${p.kategori}</span>` : ''}
              <span class="tag ${p.published ? 'tg' : ''}" style="${p.published ? '' : 'opacity:0.5'}">${p.published ? 'Published' : 'Draft'}</span>
            </div>
            ${p.deskripsi ? `<div style="font-size:11px;color:var(--text3);margin-top:6px;line-height:1.4">${p.deskripsi.substring(0, 80)}${p.deskripsi.length > 80 ? '…' : ''}</div>` : ''}
          </div>
          <div class="pf-card-actions" style="padding:0 12px 12px">
            <button class="btn btn-ghost btn-sm" onclick="togglePortfolioPublish('${p.id}',${!p.published})">${p.published ? 'Unpublish' : 'Publish'}</button>
            <button class="btn btn-ghost btn-sm" onclick="openPortfolioModal('${p.id}')">Edit</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--danger)" onclick="deletePortfolio('${p.id}')">Hapus</button>
          </div>
        </div>
      `).join('');
          }

          // state untuk foto gallery di modal
          // _pfFotos: array of { type: 'url'|'pending', url: string, file?: File, preview: string }
          // type='url'     → sudah ada di R2/eksternal, url = final URL
          // type='pending' → file lokal belum diupload, preview = blob URL sementara
          let _pfFotos = [];

          function rPortfolioFotoList() {
            const el = document.getElementById('portfolio-foto-list');
            if (!_pfFotos.length) {
              el.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:6px 0">Belum ada foto. Upload atau paste URL di atas.</div>';
              return;
            }
            el.innerHTML = _pfFotos.map((f, i) => `
        <div draggable="true" data-idx="${i}"
          style="display:flex;gap:8px;align-items:center;background:var(--bg2);border:1px solid var(--border);border-radius: var(--r-sm);padding:6px 8px;cursor:grab;transition:opacity .15s"
          ondragstart="_pfDragStart(event,${i})" ondragover="_pfDragOver(event)" ondrop="_pfDrop(event,${i})" ondragend="_pfDragEnd(event)">
          <!-- drag handle -->
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;color:var(--text3);cursor:grab"><circle cx="12" cy="5" r="1"/><circle cx="19" cy="5" r="1"/><circle cx="5" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="12" cy="19" r="1"/><circle cx="19" cy="19" r="1"/><circle cx="5" cy="19" r="1"/></svg>
          ${(f.isVideo || isVideoFile(f.preview || f.url || ''))
                ? `<video src="${f.preview || f.url}" muted playsinline preload="metadata" onloadedmetadata="this.currentTime=0.5" style="width:56px;height:42px;object-fit:cover;border-radius:5px;flex-shrink:0;background:var(--bg2)"></video>`
                : `<img src="${f.preview}" style="width:56px;height:42px;object-fit:cover;border-radius:5px;flex-shrink:0;background:var(--bg2)" onerror="this.style.opacity=0.2" />`}
          <div style="flex:1;min-width:0;display:flex;gap:6px;align-items:center">
            ${i === 0 ? '<span style="font-size:10px;font-weight:700;letter-spacing:.05em;color:var(--accent)">COVER</span>' : ''}
            ${f.type === 'pending' ? '<span style="font-size:10px;font-weight:600;color:var(--text2)">Belum diupload</span>' : ''}
          </div>
          <button aria-label="Hapus" class="btn-icon" style="flex-shrink:0;color:var(--danger)" onclick="removePfFoto(${i})">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
      `).join('');
          }

          // ── Drag & drop state untuk foto portfolio ──
          let _pfDragIdx = null;
          function _pfDragStart(e, i) {
            _pfDragIdx = i;
            e.currentTarget.style.opacity = '0.4';
            e.dataTransfer.effectAllowed = 'move';
          }
          function _pfDragOver(e) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
          function _pfDrop(e, targetIdx) {
            e.preventDefault();
            if (_pfDragIdx === null || _pfDragIdx === targetIdx) return;
            const moved = _pfFotos.splice(_pfDragIdx, 1)[0];
            _pfFotos.splice(targetIdx, 0, moved);
            _pfDragIdx = null;
            rPortfolioFotoList();
          }
          function _pfDragEnd(e) {
            _pfDragIdx = null;
            e.currentTarget.style.opacity = '';
          }

          function addPortfolioFotoUrl() {
            const inp = document.getElementById('portfolio-foto-url-input');
            const url = inp.value.trim();
            if (!url) return;
            _pfFotos.push({ type: 'url', url, preview: url, isVideo: isVideoFile(url) });
            inp.value = '';
            rPortfolioFotoList();
          }

          function removePfFoto(i) {
            // revoke blob URL kalau pending supaya memory bebas
            if (_pfFotos[i].type === 'pending') URL.revokeObjectURL(_pfFotos[i].preview);
            _pfFotos.splice(i, 1);
            rPortfolioFotoList();
          }

          function movePfFoto(i, dir) {
            const j = i + dir;
            if (j < 0 || j >= _pfFotos.length) return;
            [_pfFotos[i], _pfFotos[j]] = [_pfFotos[j], _pfFotos[i]];
            rPortfolioFotoList();
          }

          async function uploadPortfolioImgs() {
            const rawFiles = Array.from(document.getElementById('portfolio-foto-file').files);
            if (!rawFiles.length) return;
            document.getElementById('portfolio-foto-file').value = '';
            toast(`Memproses ${rawFiles.length} file...`);
            for (const raw of rawFiles) {
              try {
                let file;
                if (isVideoType(raw)) {
                  file = await compressVideo(raw);
                } else {
                  file = await compressImage(raw);
                }
                const preview = URL.createObjectURL(file);
                _pfFotos.push({ type: 'pending', file, preview, url: null, isVideo: isVideoType(file) });
              } catch (e) {
                _hideCompressProgress();
                toast(`Gagal kompress ${raw.name}: ${e.message}`, true);
              }
            }
            rPortfolioFotoList();
            toast(`${rawFiles.length} file siap — akan diupload saat Simpan`);
          }

          async function openPortfolioModal(id) {
            _portfolioEditId = id || null;
            const p = id ? PORTFOLIO.find(x => x.id === id) : null;
            document.getElementById('mo-portfolio-title').textContent = id ? 'Edit Portfolio' : 'Tambah Portfolio';
            document.getElementById('portfolio-edit-id').value = id || '';
            document.getElementById('portfolio-judul').value = p?.judul || '';
            csSetVal('portfolio-kategori', p?.kategori || '');
            document.getElementById('portfolio-deskripsi').value = p?.deskripsi || '';
            document.getElementById('portfolio-urutan').value = p?.urutan ?? 0;
            document.getElementById('portfolio-published').checked = p?.published ?? false;
            document.getElementById('portfolio-foto-url-input').value = '';
            // load existing fotos — convert URL strings ke object format {type,url,preview}
            const existingUrls = Array.isArray(p?.foto_urls) && p.foto_urls.length
              ? p.foto_urls
              : (p?.foto_url ? [p.foto_url] : []);
            _pfFotos = existingUrls.map(url => ({ type: 'url', url, preview: url, isVideo: isVideoFile(url) }));
            rPortfolioFotoList();
            // brand state
            _pfBrandSlugs = new Set(Array.isArray(p?.brand_slugs) ? p.brand_slugs : []);
            _pfHighlightedBrands = new Set(Array.isArray(p?.highlighted_brands) ? p.highlighted_brands : []);
            // Portfolio is lazy-loaded independently from the Media page, so it
            // must not rely on `_brandLogos` declared by pages/brand-logos.js.
            // Refresh on every open so edits made in Media are reflected here.
            try {
              const d = await api('GET', '/brand-logos');
              _portfolioBrandLogos = Array.isArray(d) ? d : [];
            } catch {}
            rPortfolioBrandPicker();
            oModal('mo-portfolio');
          }

          function rPortfolioBrandPicker() {
            const wrap = document.getElementById('portfolio-brand-picker');
            if (!wrap) return;
            if (!_portfolioBrandLogos.length) {
              wrap.innerHTML = '<span style="font-size:12px;color:var(--text3)">Belum ada brand logo. Tambahkan di Media → Website Config.</span>';
              return;
            }
            wrap.innerHTML = _portfolioBrandLogos.map(b => {
              const slug = b.portfolio_slug || b.id;
              const sel = _pfBrandSlugs.has(slug);
              const lit = _pfHighlightedBrands.has(slug);
              return `<div class="pf-brand-chip${sel ? ' selected' : ''}" onclick="togglePfBrand('${slug}',this)">
                <img src="${esc(b.url)}" alt="${esc(b.nama||'')}">
                <span>${esc(b.nama || slug)}</span>
                ${sel ? `<span class="chip-star${lit ? ' lit' : ''}" onclick="event.stopPropagation();togglePfHighlight('${slug}',this)" title="Highlight untuk brand ini">⭐</span>` : ''}
              </div>`;
            }).join('');
          }

          function togglePfBrand(slug, el) {
            if (_pfBrandSlugs.has(slug)) {
              _pfBrandSlugs.delete(slug);
              _pfHighlightedBrands.delete(slug);
            } else {
              _pfBrandSlugs.add(slug);
            }
            rPortfolioBrandPicker();
          }

          function togglePfHighlight(slug, el) {
            if (_pfHighlightedBrands.has(slug)) _pfHighlightedBrands.delete(slug);
            else _pfHighlightedBrands.add(slug);
            rPortfolioBrandPicker();
          }

          async function savePortfolio() {
            const judul = document.getElementById('portfolio-judul').value.trim();
            if (!judul) { toast('Judul wajib diisi', true); return; }
            const id = document.getElementById('portfolio-edit-id').value;
            const btn = document.getElementById('mo-portfolio-btn');
            btn.disabled = true;

            // 1. Upload semua file pending ke R2 sekarang (saat user klik Simpan)
            const pending = _pfFotos.filter(f => f.type === 'pending');
            let pIdx = 0;
            for (const f of _pfFotos) {
              if (f.type !== 'pending') continue;
              pIdx++;
              try {
                const mb = (f.file.size / 1024 / 1024).toFixed(1);
                const fd = new FormData();
                fd.append('file', f.file);
                fd.append('folder', 'portfolio');
                const { ok: resOk, data } = await uploadWithProgress(
                  WORKER_URL + '/media/upload', fd,
                  pct => _showUploadProgress(`Upload file ${pIdx}/${pending.length} (${mb} MB)… ${pct}%`, pct)
                );
                _hideUploadProgress();
                if (!resOk) throw new Error(data.error || 'Upload gagal');
                URL.revokeObjectURL(f.preview);
                f.url = data.url; f.preview = data.url; f.type = 'url';
              } catch (e) {
                _hideUploadProgress();
                toast(`Gagal upload ${f.file?.name}: ${e.message}`, true);
                btn.disabled = false;
                return;
              }
            }

            // 2. Baru simpan ke DB
            const foto_urls = _pfFotos.map(f => f.url);
            const payload = {
              judul,
              kategori: document.getElementById('portfolio-kategori').value || null,
              deskripsi: document.getElementById('portfolio-deskripsi').value.trim() || null,
              foto_urls,
              urutan: parseInt(document.getElementById('portfolio-urutan').value) || 0,
              published: document.getElementById('portfolio-published').checked,
              brand_slugs: [..._pfBrandSlugs],
              highlighted_brands: [..._pfHighlightedBrands],
            };
            try {
              if (id) {
                await api('PUT', `/portfolio/${id}`, payload);
                const idx = PORTFOLIO.findIndex(x => x.id === id);
                if (idx !== -1) PORTFOLIO[idx] = { ...PORTFOLIO[idx], ...payload, foto_url: foto_urls[0] || null };
              } else {
                const created = await api('POST', '/portfolio', payload);
                PORTFOLIO.unshift(created);
              }
              cModal('mo-portfolio');
              rPortfolioGrid();
              toast(id ? 'Portfolio diupdate' : 'Portfolio ditambah');
            } catch { toast('Gagal simpan ke database', true); }
            btn.disabled = false;
          }

          async function togglePortfolioPublish(id, val) {
            await api('PUT', `/portfolio/${id}`, { published: val });
            const idx = PORTFOLIO.findIndex(x => x.id === id);
            if (idx !== -1) PORTFOLIO[idx].published = val;
            rPortfolioGrid();
            toast(val ? 'Dipublish' : 'Dijadikan draft');
          }

          async function deletePortfolio(id) {
            showConfirm('Hapus karya?', 'Item dan semua fotonya akan dihapus permanen.', async () => {
              // kumpulkan semua URL foto dari R2 milik karya ini
              const p = PORTFOLIO.find(x => x.id === id);
              const urls = Array.isArray(p?.foto_urls) && p.foto_urls.length
                ? p.foto_urls
                : (p?.foto_url ? [p.foto_url] : []);
              // hapus dari DB dulu
              await api('DELETE', `/portfolio/${id}`);
              PORTFOLIO = PORTFOLIO.filter(x => x.id !== id);
              rPortfolioGrid();
              toast('Dihapus');
              // hapus foto dari R2 (fire-and-forget, jangan block UI)
              if (urls.length) {
                fetch(WORKER_URL + '/media/delete', {
                  method: 'POST',
                  credentials: 'include',
                  headers: authHeaders({ 'Content-Type': 'application/json' }),
                  body: JSON.stringify({ urls }),
                }).catch(() => { });
              }
            });
          }
