          // ── BLOG / ARTIKEL CMS ──
          let ARTICLES = [], _blogFilter = '', _blogQ = '', _articleEditId = null;
          let _markedLoaded = false;

          async function loadMarked() {
            if (_markedLoaded || window.marked) { _markedLoaded = true; return; }
            await new Promise((res, rej) => {
              const s = document.createElement('script');
              s.src = 'https://cdn.jsdelivr.net/npm/marked@12/marked.min.js';
              s.onload = () => { _markedLoaded = true; res(); };
              s.onerror = rej;
              document.head.appendChild(s);
            });
          }

          async function loadBlog() {
            document.getElementById('blog-list').innerHTML = '<div style="font-size:12px;color:var(--text3)">Memuat...</div>';
            document.getElementById('blog-stats').innerHTML = '';
            try {
              const data = await api('GET', '/articles');
              ARTICLES = Array.isArray(data) ? data : [];
            } catch { ARTICLES = []; }
            _blogQ = '';
            const searchEl = document.getElementById('blog-search');
            if (searchEl) searchEl.value = '';
            rBlogList();
          }

          function filterBlog(cat, q) {
            if (cat !== undefined) _blogFilter = cat;
            if (q !== undefined) _blogQ = q;
            document.querySelectorAll('.bl-fchip').forEach(b => b.classList.toggle('on', b.dataset.cat === _blogFilter));
            rBlogList();
          }

          function rBlogStats() {
            const total = ARTICLES.length;
            const pub = ARTICLES.filter(a => a.published).length;
            const draft = total - pub;
            const el = document.getElementById('blog-stats');
            if (!el) return;
            el.innerHTML = `
              <div class="bl-stat-chip"><div class="bl-stat-label">Total</div><div class="bl-stat-val">${total}</div></div>
              <div class="bl-stat-chip"><div class="bl-stat-label">Published</div><div class="bl-stat-val" style="color:var(--success)">${pub}</div></div>
              <div class="bl-stat-chip"><div class="bl-stat-label">Draft</div><div class="bl-stat-val" style="color:var(--text3)">${draft}</div></div>
            `;
          }

          function _articleStatusBadge(a) {
            if (a.published) return `<span class="bl-badge bl-badge--pub">Published</span>`;
            if (a.scheduled_at) {
              const d = new Date(a.scheduled_at);
              const label = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' +
                d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
              return `<span class="bl-badge bl-badge--scheduled">Terjadwal ${label}</span>`;
            }
            return `<span class="bl-badge bl-badge--draft">Draft</span>`;
          }

          // datetime-local <input> pakai jam lokal browser tanpa offset timezone —
          // Date() menginterpretasikan string itu sebagai waktu lokal, jadi aman
          // langsung dikonversi ke/dari ISO (UTC) buat disimpan ke server.
          function _isoToLocalInputValue(iso) {
            if (!iso) return '';
            const d = new Date(iso);
            if (isNaN(d)) return '';
            const pad = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
          }

          function onArticlePublishedToggle() {
            const published = document.getElementById('article-published').checked;
            const wrap = document.getElementById('article-schedule-wrap');
            const input = document.getElementById('article-scheduled-at');
            if (wrap) wrap.style.display = published ? 'none' : 'flex';
            if (published && input) input.value = '';
          }

          function rBlogList() {
            const q = _blogQ.toLowerCase();
            const list = ARTICLES.filter(a => {
              if (_blogFilter && a.kategori !== _blogFilter) return false;
              if (q && !a.judul?.toLowerCase().includes(q) && !a.ringkasan?.toLowerCase().includes(q)) return false;
              return true;
            });
            const el = document.getElementById('blog-list');
            rBlogStats();
            if (!list.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text3)">Belum ada artikel</div>'; return; }
            el.innerHTML = list.map(a => `
              <div class="bl-row">
                ${a.foto_cover
                  ? `<img class="bl-cover" src="${a.foto_cover}" alt="" loading="lazy" onerror="this.style.display='none'" />`
                  : `<div class="bl-cover" style="display:flex;align-items:center;justify-content:center;color:var(--text3);font-size:10px">No img</div>`}
                <div class="bl-body">
                  <div class="bl-title">${a.judul}</div>
                  <div class="bl-meta">
                    ${_articleStatusBadge(a)}
                    ${a.kategori ? `<span>${a.kategori}</span>` : ''}
                    ${a.published_at ? `<span>${new Date(a.published_at).toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})}</span>` : ''}
                  </div>
                  ${a.ringkasan ? `<div class="bl-sum">${a.ringkasan}</div>` : ''}
                  <div class="bl-actions">
                    <button class="bl-act-btn${a.published ? '' : ' bl-act-btn--pub'}" onclick="toggleArticlePublish('${a.id}',${!a.published})">${a.published ? 'Unpublish' : 'Publish'}</button>
                    <button class="bl-act-btn" onclick="openArticleModal('${a.id}')">Edit</button>
                    <button class="bl-act-btn bl-act-btn--del" onclick="deleteArticle('${a.id}')">Hapus</button>
                  </div>
                </div>
              </div>
            `).join('');
          }

          // ── Autosave ──
          let _autosaveTimer = null;

          function _draftKey(id) { return `article_draft_${id || 'new'}`; }

          function updateSeoCounter(el, countId, max) {
            document.getElementById(countId).textContent = el.value.length;
          }

          function _seoWarn(el, warnId) {
            const warn = document.getElementById(warnId);
            if (!warn) return;
            warn.style.display = _isKwList(el.value) ? 'inline' : 'none';
          }

          function _isKwList(s) {
            if (!s) return false;
            if ((s.match(/,/g) || []).length < 2) return false;
            const connectors = /\b(dengan|untuk|dalam|yang|adalah|agar|karena|sehingga|namun|tetapi|tapi|jika|ketika|saat|oleh|dari|kepada|terhadap|sebagai|secara|sudah|telah|akan|bisa|dapat|harus|perlu|sangat|lebih|juga|masih|dan |atau |and |with |for |the )\b/i;
            return s.split(',').map(t => t.trim()).filter(Boolean).every(seg => !connectors.test(seg));
          }

          function _saveDraft() {
            const id = document.getElementById('article-edit-id').value;
            const draft = {
              judul: document.getElementById('article-judul').value,
              kategori: document.getElementById('article-kategori').value,
              ringkasan: document.getElementById('article-ringkasan').value,
              foto_cover: document.getElementById('article-foto').value,
              konten: document.getElementById('article-konten').value,
              savedAt: Date.now(),
            };
            localStorage.setItem(_draftKey(id), JSON.stringify(draft));
            const d = new Date();
            document.getElementById('mo-article-status').textContent =
              `Draft tersimpan ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
          }

          function _startAutosave() {
            _stopAutosave();
            _autosaveTimer = setInterval(_saveDraft, 30000); // tiap 30 detik
          }

          function _stopAutosave() {
            if (_autosaveTimer) { clearInterval(_autosaveTimer); _autosaveTimer = null; }
          }

          function _clearDraft(id) {
            localStorage.removeItem(_draftKey(id));
          }

          function _loadDraft(id) {
            try { return JSON.parse(localStorage.getItem(_draftKey(id)) || 'null'); } catch { return null; }
          }

          async function openArticleModal(id) {
            _articleEditId = id || null;
            await loadMarked();
            const a = id ? ARTICLES.find(x => x.id === id) : null;
            // fetch full artikel (konten + meta fields tidak ada di list cache)
            let konten = a?.konten || '';
            let fullMeta = {};
            if (id) {
              try {
                const full = await api('GET', `/articles/${id}`);
                konten = full.konten || '';
                fullMeta = { meta_title: full.meta_title || '', meta_description: full.meta_description || '' };
              } catch { }
            }

            // cek apakah ada draft tersimpan
            const draft = _loadDraft(id);
            let useDraft = false;
            if (draft) {
              const age = Math.round((Date.now() - draft.savedAt) / 60000);
              const ageStr = age < 1 ? 'baru saja' : `${age} menit lalu`;
              useDraft = confirm(`Ada draft tersimpan (${ageStr}).\n\nPakai draft? (Batal = pakai versi tersimpan di server)`);
            }

            document.getElementById('mo-article-title').textContent = id ? 'Edit Artikel' : 'Tulis Artikel';
            document.getElementById('article-edit-id').value = id || '';
            document.getElementById('article-judul').value = (useDraft ? draft.judul : a?.judul) || '';
            document.getElementById('article-slug').value = a?.slug || '';
            csSetVal('article-kategori', (useDraft ? draft.kategori : a?.kategori) || '');
            document.getElementById('article-ringkasan').value = (useDraft ? draft.ringkasan : a?.ringkasan) || '';
            document.getElementById('article-foto').value = (useDraft ? draft.foto_cover : a?.foto_cover) || '';
            document.getElementById('article-konten').value = (useDraft ? draft.konten : konten) || '';
            document.getElementById('article-published').checked = a?.published ?? false;
            document.getElementById('article-scheduled-at').value = _isoToLocalInputValue(a?.scheduled_at);
            onArticlePublishedToggle();
            const metaTitle = fullMeta.meta_title ?? a?.meta_title ?? '';
            const metaDesc  = fullMeta.meta_description ?? a?.meta_description ?? '';
            document.getElementById('article-meta-title').value = metaTitle;
            document.getElementById('article-meta-desc').value = metaDesc;
            document.getElementById('seo-title-count').textContent = metaTitle.length;
            document.getElementById('seo-desc-count').textContent = metaDesc.length;
            _seoWarn(document.getElementById('article-meta-title'), 'seo-title-warn');
            _seoWarn(document.getElementById('article-meta-desc'), 'seo-desc-warn');
            if (metaTitle || metaDesc) {
              const seoPanel = document.getElementById('article-meta-title')?.closest('[style*="display:none"]');
              if (seoPanel) seoPanel.style.display = 'flex';
            }
            document.getElementById('mo-article-status').textContent = useDraft ? 'Draft dipulihkan' : '';
            // slug: kalau artikel baru slug kosong → mode auto; kalau edit → mode manual
            _slugEdited = !!a?.slug;
            document.getElementById('slug-auto-badge').textContent = _slugEdited ? 'manual' : 'auto';
            renderMdPreview();
            oModal('mo-article');
            _startAutosave();
          }

          // ── Slug helpers ──
          let _slugEdited = false;
          function _toSlug(str) {
            return str.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-');
          }
          function autoFillSlug() {
            if (_slugEdited) return; // user sudah edit manual, jangan override
            const judul = document.getElementById('article-judul').value;
            document.getElementById('article-slug').value = _toSlug(judul);
          }

          async function generateArticleAI() {
            const judul = document.getElementById('article-judul').value.trim();
            const ringkasan = document.getElementById('article-ringkasan').value.trim();
            const kategori = document.getElementById('article-kategori').value;
            if (!judul) { toast('Isi judul dulu sebelum generate', true); return; }

            const btn = document.getElementById('btn-ai-generate');
            btn.disabled = true;
            btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/></svg> Generating...`;
            toast('AI sedang menulis artikel + SEO...');

            try {
              const data = await api('POST', '/ai/generate-article', { judul, ringkasan, kategori });

              // Isi konten
              document.getElementById('article-konten').value = data.konten;
              renderMdPreview();

              // Auto-fill SEO fields
              if (data.meta_title) {
                document.getElementById('article-meta-title').value = data.meta_title;
                updateSeoCounter(document.getElementById('article-meta-title'), 'seo-title-count', 60);
              }
              if (data.meta_description) {
                document.getElementById('article-meta-desc').value = data.meta_description;
                updateSeoCounter(document.getElementById('article-meta-desc'), 'seo-desc-count', 160);
              }

              // Buka SEO section otomatis kalau terisi
              if (data.meta_title || data.meta_description) {
                const seoPanel = document.getElementById('article-meta-title')?.closest('[style*="display:none"]');
                if (seoPanel) seoPanel.style.display = 'flex';
              }

              const kwMsg = data.keyword_utama ? ` · keyword: "${data.keyword_utama}"` : '';
              toast(`Artikel + SEO berhasil digenerate${kwMsg}`);
            } catch (e) {
              toast(e.message || 'Gagal generate', true);
            } finally {
              btn.disabled = false;
              btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/></svg> Generate AI`;
            }
          }

          async function generateRingkasanAI() {
            const judul = document.getElementById('article-judul').value.trim();
            const kategori = document.getElementById('article-kategori').value;
            if (!judul) { toast('Isi judul dulu sebelum generate', true); return; }

            const btn = document.getElementById('btn-ai-generate-ringkasan');
            btn.disabled = true;
            btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/></svg> Generating...`;
            toast('AI sedang menulis ringkasan...');

            try {
              const data = await api('POST', '/ai/generate-summary', { judul, kategori });
              document.getElementById('article-ringkasan').value = data.ringkasan || '';
              toast('Ringkasan berhasil digenerate');
            } catch (e) {
              toast(e.message || 'Gagal generate', true);
            } finally {
              btn.disabled = false;
              btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/></svg> Generate AI`;
            }
          }

          function renderMdPreview() {
            const konten = document.getElementById('article-konten').value;
            const prev = document.getElementById('article-preview');
            if (window.marked) {
              prev.innerHTML = marked.parse(konten || '*Preview akan muncul di sini...*');
            } else {
              prev.textContent = konten || 'Preview...';
            }
          }

          function mdTool(type) {
            const ta = document.getElementById('article-konten');
            const start = ta.selectionStart, end = ta.selectionEnd;
            const sel = ta.value.substring(start, end);
            const map = {
              bold: [`**`, `**`],
              italic: [`_`, `_`],
              h2: [`## `, ``],
              h3: [`### `, ``],
              link: [`[`, `](url)`],
              ul: [`- `, ``],
              hr: [`\n---\n`, ``],
            };
            const [pre, post] = map[type] || ['', ''];
            const newText = pre + (sel || 'teks') + post;
            ta.value = ta.value.substring(0, start) + newText + ta.value.substring(end);
            ta.focus();
            ta.selectionStart = start + pre.length;
            ta.selectionEnd = start + pre.length + (sel || 'teks').length;
            renderMdPreview();
          }

          async function uploadArticleImg() {
            const raw = document.getElementById('article-foto-file').files[0];
            if (!raw) return;
            toast('Mengkompress & mengupload foto...');
            try {
              const file = await compressImage(raw);
              const fd = new FormData();
              fd.append('file', file);
              fd.append('folder', 'articles');
              const res = await fetch(WORKER_URL + '/media/upload', {
                method: 'POST',
                credentials: 'include',
                headers: authHeaders(),
                body: fd,
              });
              const json = await res.json();
              if (!res.ok) throw new Error(json.error || 'Upload gagal');
              document.getElementById('article-foto').value = json.url;
              toast('Foto diupload');
            } catch (e) { toast(e.message, true); }
          }

          async function saveArticle() {
            const judul = document.getElementById('article-judul').value.trim().replace(/\s+/g, ' ');
            if (!judul) { toast('Judul wajib diisi', true); return; }
            const id = document.getElementById('article-edit-id').value;
            const isPublishing = document.getElementById('article-published').checked;
            const prevPublished = id ? (ARTICLES.find(x => x.id === id)?.published ?? false) : false;
            const slugInput = document.getElementById('article-slug').value.trim();
            const metaTitle = document.getElementById('article-meta-title').value.trim() || null;
            const metaDesc  = document.getElementById('article-meta-desc').value.trim() || null;
            if (_isKwList(metaTitle)) {
              toast('Meta Title berisi daftar keyword. Tulis dalam kalimat natural.', true);
              document.getElementById('article-meta-title').focus();
              return;
            }
            if (_isKwList(metaDesc)) {
              toast('Meta Description berisi daftar keyword. Tulis dalam kalimat deskripsi.', true);
              document.getElementById('article-meta-desc').focus();
              return;
            }
            const scheduledInput = document.getElementById('article-scheduled-at').value;
            const payload = {
              judul,
              slug: slugInput ? _toSlug(slugInput) : undefined,
              kategori: document.getElementById('article-kategori').value || null,
              ringkasan: document.getElementById('article-ringkasan').value.trim() || null,
              konten: document.getElementById('article-konten').value.trim() || null,
              foto_cover: document.getElementById('article-foto').value.trim() || null,
              meta_title: metaTitle,
              meta_description: metaDesc,
              published: isPublishing,
              setPublishedAt: isPublishing && !prevPublished,
              scheduled_at: (!isPublishing && scheduledInput) ? new Date(scheduledInput).toISOString() : null,
            };
            document.getElementById('mo-article-btn').disabled = true;
            document.getElementById('mo-article-status').textContent = 'Menyimpan...';
            try {
              if (id) {
                const updated = await api('PUT', `/articles/${id}`, payload);
                const idx = ARTICLES.findIndex(x => x.id === id);
                if (idx !== -1) ARTICLES[idx] = { ...ARTICLES[idx], ...payload };
              } else {
                const created = await api('POST', '/articles', payload);
                ARTICLES.unshift(created);
              }
              _clearDraft(id);
              _stopAutosave();
              cModal('mo-article');
              rBlogList();
              toast(id ? 'Artikel diupdate' : 'Artikel disimpan');
            } catch { toast('Gagal simpan', true); }
            document.getElementById('mo-article-btn').disabled = false;
          }

          async function toggleArticlePublish(id, val) {
            const prevPublished = ARTICLES.find(x => x.id === id)?.published ?? false;
            await api('PUT', `/articles/${id}`, { published: val, setPublishedAt: val && !prevPublished });
            const idx = ARTICLES.findIndex(x => x.id === id);
            if (idx !== -1) ARTICLES[idx].published = val;
            rBlogList();
            toast(val ? 'Dipublish' : 'Dijadikan draft');
          }

          async function deleteArticle(id) {
            showConfirm('Hapus artikel?', 'Artikel akan dihapus permanen.', async () => {
              const a = ARTICLES.find(x => x.id === id);
              await api('DELETE', `/articles/${id}`);
              ARTICLES = ARTICLES.filter(x => x.id !== id);
              rBlogList();
              toast('Dihapus');
              // hapus foto cover dari R2 (fire-and-forget)
              if (a?.foto_cover) {
                fetch(WORKER_URL + '/media/delete', {
                  method: 'POST',
                  credentials: 'include',
                  headers: authHeaders({ 'Content-Type': 'application/json' }),
                  body: JSON.stringify({ urls: [a.foto_cover] }),
                }).catch(() => { });
              }
            });
          }
