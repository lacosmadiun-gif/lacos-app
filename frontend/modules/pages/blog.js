          // ── BLOG / ARTIKEL CMS ──
          let ARTICLES = [], _blogFilter = '', _blogQ = '', _blogStatus = '', _articleEditId = null;
          let _markedLoaded = false;

          const BLOG_KATEGORI = ['Tips & Trik', 'Inspirasi', 'News', 'Behind the Scenes'];
          const LANDING_BASE = 'https://lacosindonesia.com';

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
            rBlogList();
          }

          function setBlogStatus(st) {
            _blogStatus = _blogStatus === st ? '' : st;
            rBlogList();
          }

          // ── Klasifikasi status ──
          // Satu sumber kebenaran: dipakai badge, strip tepi kartu, dan filter status.
          function _articleStatus(a) {
            if (a.published) return 'published';
            if (a.scheduled_at) return 'scheduled';
            return 'draft';
          }

          function _fmtTgl(iso) {
            const d = new Date(iso);
            if (isNaN(d)) return '';
            return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
          }

          function _fmtTglJam(iso) {
            const d = new Date(iso);
            if (isNaN(d)) return '';
            return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' +
              d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
          }

          // "tayang dalam 2 hari" / "3 jam lalu" — jarak waktu ke/dari sekarang
          function _jarakWaktu(iso) {
            const d = new Date(iso);
            if (isNaN(d)) return '';
            const menit = Math.round((d.getTime() - Date.now()) / 60000);
            const abs = Math.abs(menit);
            let n, satuan;
            if (abs < 1) return menit >= 0 ? 'sebentar lagi' : 'baru saja';
            if (abs < 60) { n = abs; satuan = 'menit'; }
            else if (abs < 1440) { n = Math.round(abs / 60); satuan = 'jam'; }
            else { n = Math.round(abs / 1440); satuan = 'hari'; }
            return menit >= 0 ? `dalam ${n} ${satuan}` : `${n} ${satuan} lalu`;
          }

          function _hitungKata(teks) {
            return (teks || '').trim().split(/\s+/).filter(Boolean).length;
          }

          // 200 kata/menit — angka baca umum untuk teks non-teknis
          function _waktuBaca(teks) {
            return Math.max(1, Math.round(_hitungKata(teks) / 200));
          }

          function _articleStatusBadge(a) {
            const st = _articleStatus(a);
            if (st === 'published') return `<span class="bl-badge bl-badge--pub">Published</span>`;
            if (st === 'scheduled') return `<span class="bl-badge bl-badge--scheduled">Terjadwal ${_fmtTglJam(a.scheduled_at)}</span>`;
            return `<span class="bl-badge bl-badge--draft">Draft</span>`;
          }

          // Jadwal dipecah jadi dua kontrol: tanggal (datepicker app, YYYY-MM-DD)
          // dan jam (HH:MM). Keduanya jam lokal browser tanpa offset timezone —
          // Date('YYYY-MM-DDTHH:MM') menginterpretasikannya sebagai waktu lokal,
          // jadi aman dikonversi ke/dari ISO (UTC) buat disimpan ke server.
          const JAM_TAYANG_DEFAULT = '09:00';

          function _isoToSchedParts(iso) {
            if (!iso) return { date: '', time: JAM_TAYANG_DEFAULT };
            const d = new Date(iso);
            if (isNaN(d)) return { date: '', time: JAM_TAYANG_DEFAULT };
            const pad = n => String(n).padStart(2, '0');
            return {
              date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
              time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
            };
          }

          // Gabung kembali jadi ISO. Kosong kalau tanggal belum dipilih.
          function _schedToIso() {
            const date = dpVal('article-sched-date');
            if (!date) return null;
            const time = document.getElementById('article-sched-time')?.value || JAM_TAYANG_DEFAULT;
            const d = new Date(`${date}T${time}`);
            return isNaN(d) ? null : d.toISOString();
          }

          function rBlogStats() {
            const el = document.getElementById('blog-stats');
            if (!el) return;
            const n = { published: 0, scheduled: 0, draft: 0 };
            ARTICLES.forEach(a => { n[_articleStatus(a)]++; });
            const segs = [
              ['', 'Semua', ARTICLES.length, ''],
              ['published', 'Published', n.published, 'color:var(--success)'],
              ['scheduled', 'Terjadwal', n.scheduled, 'color:var(--warning)'],
              ['draft', 'Draft', n.draft, 'color:var(--text3)'],
            ];
            el.innerHTML = segs.map(([st, label, val, style]) => `
              <button class="${_blogStatus === st ? 'on' : ''}" onclick="setBlogStatus('${st}')"
                aria-pressed="${_blogStatus === st}">
                <span class="bl-seg-lbl">${label}</span>
                <span class="bl-seg-val" style="${style}">${val}</span>
              </button>
            `).join('');
          }

          // Chip kategori berikut jumlahnya — dihitung dari ARTICLES yang sudah ada
          // di memori, tanpa request tambahan.
          function rBlogCats() {
            const el = document.getElementById('blog-cats');
            if (!el) return;
            const scope = ARTICLES.filter(a => !_blogStatus || _articleStatus(a) === _blogStatus);
            const chip = (cat, label) => {
              const n = cat ? scope.filter(a => a.kategori === cat).length : scope.length;
              return `<button class="bl-fchip${_blogFilter === cat ? ' on' : ''}" onclick="filterBlog('${cat.replace(/'/g, "\\'")}')">${escapeHtml(label)}<span class="bl-fchip-n">${n}</span></button>`;
            };
            el.innerHTML = chip('', 'Semua') + BLOG_KATEGORI.map(c => chip(c, c)).join('');
          }

          function _sortArticles(list) {
            const sort = document.getElementById('blog-sort')?.value || 'terbaru';
            const waktu = a => new Date(a.published_at || a.scheduled_at || a.created_at || 0).getTime() || 0;
            const diubah = a => new Date(a.updated_at || a.created_at || 0).getTime() || 0;
            const copy = list.slice();
            if (sort === 'judul') return copy.sort((a, b) => (a.judul || '').localeCompare(b.judul || '', 'id'));
            if (sort === 'diubah') return copy.sort((a, b) => diubah(b) - diubah(a));
            return copy.sort((a, b) => waktu(b) - waktu(a));
          }

          function rBlogList() {
            const q = _blogQ.trim().toLowerCase();
            rBlogStats();
            rBlogCats();
            const list = _sortArticles(ARTICLES.filter(a => {
              if (_blogStatus && _articleStatus(a) !== _blogStatus) return false;
              if (_blogFilter && a.kategori !== _blogFilter) return false;
              if (q) {
                const haystack = `${a.judul || ''} ${a.ringkasan || ''} ${a.konten || ''}`.toLowerCase();
                if (!haystack.includes(q)) return false;
              }
              return true;
            }));

            const el = document.getElementById('blog-list');
            if (!list.length) { el.innerHTML = _rBlogEmpty(q); return; }

            el.innerHTML = list.map(a => {
              const st = _articleStatus(a);
              const meta = [_articleStatusBadge(a)];
              if (a.kategori) meta.push(`<span>${escapeHtml(a.kategori)}</span>`);
              if (st === 'published' && a.published_at) meta.push(`<span>${_fmtTgl(a.published_at)}</span>`);
              if (st === 'scheduled') meta.push(`<span class="bl-warn">tayang ${_jarakWaktu(a.scheduled_at)}</span>`);
              if (st === 'draft' && a.updated_at) meta.push(`<span>diubah ${_jarakWaktu(a.updated_at)}</span>`);
              if (a.konten) meta.push(`<span>${_waktuBaca(a.konten)} menit baca</span>`);
              if (!a.foto_cover) meta.push(`<span>belum ada cover</span>`);

              return `
              <div class="bl-row is-${st}">
                ${a.foto_cover
                  ? `<img class="bl-cover" src="${escapeHtml(a.foto_cover)}" alt="" loading="lazy" onerror="blCoverFallback(this)" />`
                  : `<div class="bl-cover bl-cover--none">no cover</div>`}
                <div class="bl-body">
                  <div class="bl-title">${escapeHtml(a.judul || '(tanpa judul)')}</div>
                  <div class="bl-meta">${meta.join('<span class="bl-sep">&middot;</span>')}</div>
                  <div class="bl-sum">${a.ringkasan ? escapeHtml(a.ringkasan) : '<span style="color:var(--text3)">Belum ada ringkasan.</span>'}</div>
                </div>
                <div class="bl-actions">
                  <button class="bl-sw${a.published ? ' on' : ''}" role="switch" aria-checked="${!!a.published}"
                    title="${a.published ? 'Jadikan draft' : 'Publish sekarang'}"
                    onclick="toggleArticlePublish('${a.id}',${!a.published})"></button>
                  <button class="bl-icon-btn" title="Edit" onclick="openArticleModal('${a.id}')">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                  </button>
                  <div class="bl-menu-wrap">
                    <button class="bl-icon-btn" title="Aksi lain" aria-haspopup="menu"
                      onclick="toggleBlogMenu(event,'${a.id}')">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>
                    </button>
                    <div class="bl-menu" id="bl-menu-${a.id}" role="menu">
                      ${a.published && a.slug ? `<button role="menuitem" onclick="closeBlogMenus();window.open('${LANDING_BASE}/media/${encodeURIComponent(a.slug)}','_blank','noopener')">Lihat di web</button>` : ''}
                      <button role="menuitem" onclick="closeBlogMenus();duplicateArticle('${a.id}')">Duplikat</button>
                      <button role="menuitem" onclick="closeBlogMenus();copyArticleLink('${a.id}')">Salin tautan</button>
                      <hr />
                      <button role="menuitem" class="danger" onclick="closeBlogMenus();deleteArticle('${a.id}')">Hapus</button>
                    </div>
                  </div>
                </div>
              </div>`;
            }).join('');
          }

          // URL cover mati (file terhapus di R2) → jangan sisakan kotak gambar rusak
          function blCoverFallback(img) {
            const ph = document.createElement('div');
            ph.className = 'bl-cover bl-cover--none';
            ph.textContent = 'no cover';
            img.replaceWith(ph);
          }

          function _rBlogEmpty(q) {
            const adaFilter = q || _blogFilter || _blogStatus;
            return `
              <div class="bl-empty">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4h11l5 5v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"/><path d="M14 4v6h6"/><path d="M8 14h8M8 17h5"/></svg>
                <div class="bl-empty-title">${adaFilter ? 'Tidak ada artikel yang cocok' : 'Belum ada artikel'}</div>
                <div class="bl-empty-sub">${adaFilter
                  ? 'Ubah kata kunci, kategori, atau status di atas untuk melihat artikel lain.'
                  : 'Artikel yang kamu tulis di sini akan tampil di halaman Media landing page.'}</div>
                ${adaFilter
                  ? `<button class="btn btn-ghost btn-sm" onclick="resetBlogFilter()">Bersihkan filter</button>`
                  : `<button class="btn btn-acc btn-sm" onclick="openArticleModal()">Tulis artikel pertama</button>`}
              </div>`;
          }

          function resetBlogFilter() {
            _blogFilter = ''; _blogStatus = ''; _blogQ = '';
            const s = document.getElementById('blog-search');
            if (s) s.value = '';
            rBlogList();
          }

          // ── Menu aksi baris ──
          function closeBlogMenus() {
            document.querySelectorAll('.bl-menu.on').forEach(m => m.classList.remove('on', 'up'));
          }

          function toggleBlogMenu(ev, id) {
            ev.stopPropagation();
            const menu = document.getElementById(`bl-menu-${id}`);
            if (!menu) return;
            const wasOpen = menu.classList.contains('on');
            closeBlogMenus();
            if (wasOpen) return;
            menu.classList.add('on');
            // Balik ke atas kalau mepet dasar viewport
            const r = menu.getBoundingClientRect();
            if (r.bottom > window.innerHeight - 8) menu.classList.add('up');
          }

          document.addEventListener('click', e => {
            if (!e.target.closest('.bl-menu-wrap')) closeBlogMenus();
          });
          document.addEventListener('keydown', e => {
            if (e.key === 'Escape') closeBlogMenus();
          });

          async function duplicateArticle(id) {
            const a = ARTICLES.find(x => x.id === id);
            if (!a) return;
            try {
              let konten = a.konten || '';
              try { konten = (await api('GET', `/articles/${id}`)).konten || ''; } catch { }
              const created = await api('POST', '/articles', {
                judul: `${a.judul} (salinan)`,
                slug: _toSlug(`${a.judul}-salinan`),
                kategori: a.kategori || null,
                ringkasan: a.ringkasan || null,
                konten: konten || null,
                foto_cover: a.foto_cover || null,
                meta_title: a.meta_title || null,
                meta_description: a.meta_description || null,
                published: false,
                scheduled_at: null,
              });
              ARTICLES.unshift(created);
              rBlogList();
              toast('Artikel diduplikat sebagai draft');
            } catch (e) { toast(e.message || 'Gagal menduplikat', true); }
          }

          async function copyArticleLink(id) {
            const a = ARTICLES.find(x => x.id === id);
            if (!a?.slug) { toast('Artikel belum punya slug', true); return; }
            const url = `${LANDING_BASE}/media/${a.slug}`;
            try {
              await navigator.clipboard.writeText(url);
              toast('Tautan disalin');
            } catch { toast(url); }
          }

          // ── Autosave ──
          let _autosaveTimer = null;
          let _pendingDraft = null;

          function _draftKey(id) { return `article_draft_${id || 'new'}`; }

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
            _setArticleSaveStatus(`Tersimpan ${d.getHours().toString().padStart(2, '0')}.${d.getMinutes().toString().padStart(2, '0')}`);
          }

          function _setArticleSaveStatus(text, warna) {
            const el = document.getElementById('mo-article-status');
            if (!el) return;
            if (!text) { el.style.display = 'none'; el.innerHTML = ''; return; }
            el.style.display = 'inline-flex';
            el.innerHTML = `<span class="bla-save-dot" style="background:${warna || 'var(--success)'}"></span>${escapeHtml(text)}`;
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

          // Pemulihan draft lewat banner di dalam modal — confirm() bawaan browser
          // memblokir render sebelum isi modal sempat terlihat, jadi user diminta
          // memutuskan tanpa bisa membandingkan.
          function _showDraftBanner(draft) {
            _pendingDraft = draft;
            const banner = document.getElementById('article-draft-banner');
            const msg = document.getElementById('article-draft-msg');
            if (!banner || !msg) return;
            if (!draft) { banner.classList.remove('on'); return; }
            msg.textContent = `Ada draft lokal dari ${_jarakWaktu(new Date(draft.savedAt).toISOString())} yang belum tersimpan ke server.`;
            banner.classList.add('on');
          }

          function applyArticleDraft() {
            const d = _pendingDraft;
            if (!d) return;
            document.getElementById('article-judul').value = d.judul || '';
            document.getElementById('article-ringkasan').value = d.ringkasan || '';
            document.getElementById('article-konten').value = d.konten || '';
            setArticleKategori(d.kategori || '');
            _setArticleCover(d.foto_cover || '');
            renderMdPreview();
            rSerpPreview();
            discardArticleDraft(false);
            toast('Draft dipulihkan');
          }

          function discardArticleDraft(hapus = true) {
            if (hapus) _clearDraft(document.getElementById('article-edit-id').value);
            _pendingDraft = null;
            document.getElementById('article-draft-banner')?.classList.remove('on');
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

            document.getElementById('mo-article-title').textContent = id ? 'Edit Artikel' : 'Tulis Artikel';
            document.getElementById('article-edit-id').value = id || '';
            document.getElementById('article-judul').value = a?.judul || '';
            document.getElementById('article-slug').value = a?.slug || '';
            document.getElementById('article-ringkasan').value = a?.ringkasan || '';
            document.getElementById('article-konten').value = konten;
            setArticleKategori(a?.kategori || '');
            _setArticleCover(a?.foto_cover || '');

            setArticleStatus(a ? _articleStatus(a) : 'draft');
            _initSchedPicker();
            const sched = _isoToSchedParts(a?.scheduled_at);
            dpSetVal('article-sched-date', sched.date);
            _setSchedTime(sched.time);
            rScheduleHint();

            const metaTitle = fullMeta.meta_title ?? a?.meta_title ?? '';
            const metaDesc = fullMeta.meta_description ?? a?.meta_description ?? '';
            document.getElementById('article-meta-title').value = metaTitle;
            document.getElementById('article-meta-desc').value = metaDesc;
            onSeoInput();
            // Buka panel SEO otomatis kalau sudah terisi
            document.getElementById('article-seo-sec')?.classList.toggle('open', !!(metaTitle || metaDesc));

            document.getElementById('mo-article-del').style.display = id ? '' : 'none';
            _setArticleSaveStatus('');
            setEditorMode('split');
            // slug: kalau artikel baru slug kosong → mode auto; kalau edit → mode manual
            _slugEdited = !!a?.slug;
            document.getElementById('slug-auto-badge').textContent = _slugEdited ? 'manual' : 'auto';
            renderMdPreview();
            _showDraftBanner(_loadDraft(id));
            oModal('mo-article');
            _startAutosave();
          }

          function closeArticleModal() {
            _stopAutosave();
            _pendingDraft = null;
            document.getElementById('article-draft-banner')?.classList.remove('on');
            cModal('mo-article-library');
            cModal('mo-article');
          }

          function openArticlePreview() {
            const id = document.getElementById('article-edit-id').value;
            const a = id ? ARTICLES.find(x => x.id === id) : null;
            const slug = document.getElementById('article-slug').value.trim();
            if (!a?.published || !slug) {
              toast('Artikel harus tersimpan & terbit dulu untuk dilihat di web', true);
              return;
            }
            window.open(`${LANDING_BASE}/media/${encodeURIComponent(_toSlug(slug))}`, '_blank', 'noopener');
          }

          // ── Status publikasi: satu kontrol tiga keadaan ──
          // Menggantikan checkbox "Published" + kolom jadwal yang dulu saling
          // meniadakan lewat dua handler terpisah.
          let _articleStatusVal = 'draft';

          function setArticleStatus(st) {
            _articleStatusVal = st;
            document.querySelectorAll('#article-status-seg button').forEach(b =>
              b.classList.toggle('on', b.dataset.st === st));
            const wrap = document.getElementById('article-schedule-wrap');
            if (wrap) wrap.style.display = st === 'scheduled' ? '' : 'none';
            // Waktu yang sudah diisi sengaja TIDAK dihapus saat pindah status —
            // salah klik ke Draft/Terbit lalu balik lagi tidak menghilangkan input.
            // saveArticle() yang menentukan scheduled_at dikirim atau di-null-kan.
            rScheduleHint();
          }

          // dpInit sekali saja: memanggilnya ulang mereset sel ke null, jadi nilai
          // yang sudah dipasang lewat dpSetVal akan hilang.
          let _schedPickerSiap = false;
          function _initSchedPicker() {
            if (_schedPickerSiap) return;
            dpInit('article-sched-date', { ph: 'Pilih tanggal', onChange: () => rScheduleHint() });
            _schedPickerSiap = true;
          }

          // Target untuk time picker dial bersama (.ord-time-*) — komponen yang
          // sama dipakai jam deadline di modal order.
          const ARTICLE_TIME_TARGET = {
            triggerId: 'article-sched-time-trigger',
            inputId: 'article-sched-time',
            labelId: 'article-sched-time-label',
            current: () => document.getElementById('article-sched-time')?.value || JAM_TAYANG_DEFAULT,
            onCommit: () => rScheduleHint(),
          };

          function articleTimeToggle(ev) {
            timeDialToggle(ev, ARTICLE_TIME_TARGET);
          }

          function _setSchedTime(hhmm) {
            const val = hhmm || JAM_TAYANG_DEFAULT;
            const inp = document.getElementById('article-sched-time');
            const lbl = document.getElementById('article-sched-time-label');
            if (inp) inp.value = val;
            if (lbl) lbl.textContent = val;
          }

          function rScheduleHint() {
            const el = document.getElementById('article-schedule-hint');
            if (!el) return;
            const iso = _schedToIso();
            if (!iso) { el.textContent = 'Pilih tanggal tayang. Dicek tiap 5 menit.'; el.style.color = ''; return; }
            const lewat = new Date(iso).getTime() <= Date.now();
            el.textContent = lewat
              ? 'Waktu sudah lewat — artikel akan tayang pada pengecekan berikutnya.'
              : `Dicek tiap 5 menit. Tayang ${_jarakWaktu(iso)}.`;
            el.style.color = lewat ? 'var(--warning)' : '';
          }

          function setArticleKategori(kat) {
            const inp = document.getElementById('article-kategori');
            if (inp) inp.value = kat || '';
            document.querySelectorAll('#article-kat-seg button').forEach(b =>
              b.classList.toggle('on', b.dataset.kat === kat));
          }

          // ── Foto cover ──
          function _setArticleCover(url) {
            const inp = document.getElementById('article-foto');
            if (inp) inp.value = url || '';
            const thumb = document.getElementById('article-cover-thumb');
            const clear = document.getElementById('btn-article-cover-clear');
            if (clear) clear.style.display = url ? '' : 'none';
            if (!thumb) return;
            thumb.innerHTML = url
              ? `<img src="${escapeHtml(url)}" alt="" onerror="this.remove()" />`
              : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L9 18"/></svg>`;
          }

          function clearArticleCover() {
            _setArticleCover('');
            toast('Foto cover dihapus dari artikel');
          }

          // ── Slug helpers ──
          let _slugEdited = false;
          function _toSlug(str) {
            return str.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-');
          }
          function autoFillSlug() {
            if (!_slugEdited) {
              const judul = document.getElementById('article-judul').value;
              document.getElementById('article-slug').value = _toSlug(judul);
            }
            rSerpPreview();
          }

          // ── SEO ──
          function toggleSeoPanel() {
            document.getElementById('article-seo-sec')?.classList.toggle('open');
          }

          function _isKwList(s) {
            if (!s) return false;
            if ((s.match(/,/g) || []).length < 2) return false;
            const connectors = /\b(dengan|untuk|dalam|yang|adalah|agar|karena|sehingga|namun|tetapi|tapi|jika|ketika|saat|oleh|dari|kepada|terhadap|sebagai|secara|sudah|telah|akan|bisa|dapat|harus|perlu|sangat|lebih|juga|masih|dan |atau |and |with |for |the )\b/i;
            return s.split(',').map(t => t.trim()).filter(Boolean).every(seg => !connectors.test(seg));
          }

          // Meter panjang: hijau di rentang ideal, oranye mendekati batas, merah
          // kalau kosong/kepanjangan — lebih cepat dibaca daripada angka mentah.
          function _rMeter(el, cntEl, len, ideal, max) {
            const pct = Math.min(100, Math.round((len / max) * 100));
            let warna = 'var(--text3)', kelas = '';
            if (len === 0) { warna = 'var(--text3)'; }
            else if (len < ideal) { warna = 'var(--warning)'; kelas = 'warn'; }
            else if (len <= max) { warna = 'var(--success)'; kelas = 'ok'; }
            else { warna = 'var(--danger-soft)'; kelas = 'over'; }
            if (el) { el.style.width = pct + '%'; el.style.background = warna; }
            if (cntEl) { cntEl.textContent = `${len}/${max}`; cntEl.className = 'bla-cnt ' + kelas; }
          }

          function onSeoInput() {
            const t = document.getElementById('article-meta-title');
            const d = document.getElementById('article-meta-desc');
            _rMeter(document.getElementById('seo-title-meter'), document.getElementById('seo-title-count'), t.value.length, 30, 60);
            _rMeter(document.getElementById('seo-desc-meter'), document.getElementById('seo-desc-count'), d.value.length, 70, 160);
            document.getElementById('seo-title-warn')?.classList.toggle('on', _isKwList(t.value));
            document.getElementById('seo-desc-warn')?.classList.toggle('on', _isKwList(d.value));
            rSerpPreview();
          }

          function rSerpPreview() {
            const slug = document.getElementById('article-slug')?.value.trim();
            const judul = document.getElementById('article-judul')?.value.trim();
            const ringkasan = document.getElementById('article-ringkasan')?.value.trim();
            const mt = document.getElementById('article-meta-title')?.value.trim();
            const md = document.getElementById('article-meta-desc')?.value.trim();
            const urlEl = document.getElementById('serp-url');
            const titleEl = document.getElementById('serp-title');
            const descEl = document.getElementById('serp-desc');
            if (urlEl) urlEl.textContent = `lacosindonesia.com › media${slug ? ' › ' + slug : ''}`;
            if (titleEl) titleEl.textContent = mt || judul || 'Judul artikel';
            if (descEl) descEl.textContent = md || ringkasan || 'Deskripsi akan muncul di sini.';
          }

          // ── Editor ──
          function setEditorMode(mode) {
            const ed = document.getElementById('article-editor');
            if (!ed) return;
            ed.classList.remove('mode-write', 'mode-preview', 'mode-split');
            ed.classList.add('mode-' + mode);
            document.querySelectorAll('.bla-tab').forEach(t => t.classList.toggle('on', t.dataset.mode === mode));
            if (mode !== 'write') renderMdPreview();
          }

          function renderMdPreview() {
            const konten = document.getElementById('article-konten').value;
            const prev = document.getElementById('article-preview');
            if (window.marked) {
              prev.innerHTML = marked.parse(konten || '*Preview akan muncul di sini...*');
            } else {
              prev.textContent = konten || 'Preview...';
            }
            rEditorStats(konten);
          }

          function rEditorStats(konten) {
            const el = document.getElementById('article-edstats');
            if (!el) return;
            const kata = _hitungKata(konten);
            const heading = (konten.match(/^#{2,3}\s+/gm) || []).length;
            const tautanInternal = (konten.match(/\]\((\/|https?:\/\/(www\.)?lacosindonesia\.com)/g) || []).length;
            el.innerHTML = [
              `<span>${kata} kata</span>`,
              `<span>${_waktuBaca(konten)} menit baca</span>`,
              `<span>${heading} heading</span>`,
              `<span class="${tautanInternal ? '' : 'warn'}">${tautanInternal} tautan internal</span>`,
            ].join('');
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
              quote: [`> `, ``],
              img: [`![`, `](url-gambar)`],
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
              _setArticleCover(json.url);
              toast('Foto diupload');
            } catch (e) { toast(e.message, true); }
          }

          async function saveArticle() {
            const judul = document.getElementById('article-judul').value.trim().replace(/\s+/g, ' ');
            if (!judul) { toast('Judul wajib diisi', true); return; }
            const id = document.getElementById('article-edit-id').value;
            const isPublishing = _articleStatusVal === 'published';
            const prevPublished = id ? (ARTICLES.find(x => x.id === id)?.published ?? false) : false;
            const slugInput = document.getElementById('article-slug').value.trim();
            const metaTitle = document.getElementById('article-meta-title').value.trim() || null;
            const metaDesc = document.getElementById('article-meta-desc').value.trim() || null;
            if (_isKwList(metaTitle)) {
              toast('Meta Title berisi daftar keyword. Tulis dalam kalimat natural.', true);
              document.getElementById('article-seo-sec').classList.add('open');
              document.getElementById('article-meta-title').focus();
              return;
            }
            if (_isKwList(metaDesc)) {
              toast('Meta Description berisi daftar keyword. Tulis dalam kalimat deskripsi.', true);
              document.getElementById('article-seo-sec').classList.add('open');
              document.getElementById('article-meta-desc').focus();
              return;
            }
            const scheduledIso = _schedToIso();
            if (_articleStatusVal === 'scheduled' && !scheduledIso) {
              toast('Pilih tanggal tayang dulu, atau ubah status ke Draft', true);
              dpToggle('article-sched-date');
              return;
            }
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
              scheduled_at: _articleStatusVal === 'scheduled' ? scheduledIso : null,
            };
            document.getElementById('mo-article-btn').disabled = true;
            _setArticleSaveStatus('Menyimpan...', 'var(--text3)');
            try {
              if (id) {
                // Pakai balasan server, bukan payload: published_at & slug final
                // ditentukan di server, kalau di-merge dari payload cache jadi basi.
                const updated = await api('PUT', `/articles/${id}`, payload);
                const idx = ARTICLES.findIndex(x => x.id === id);
                if (idx !== -1) ARTICLES[idx] = { ...ARTICLES[idx], ...payload, ...(updated || {}) };
              } else {
                const created = await api('POST', '/articles', payload);
                ARTICLES.unshift(created);
              }
              _clearDraft(id);
              _stopAutosave();
              _pendingDraft = null;
              cModal('mo-article-library');
              cModal('mo-article');
              rBlogList();
              toast(id ? 'Artikel diupdate' : 'Artikel disimpan');
            } catch (e) {
              toast(e.message || 'Gagal simpan', true);
              _setArticleSaveStatus('Gagal menyimpan', 'var(--danger-soft)');
            }
            document.getElementById('mo-article-btn').disabled = false;
          }

          async function generateArticleAI() {
            const judul = document.getElementById('article-judul').value.trim();
            const ringkasan = document.getElementById('article-ringkasan').value.trim();
            const kategori = document.getElementById('article-kategori').value;
            if (!judul) { toast('Isi judul dulu sebelum generate', true); return; }

            const btn = document.getElementById('btn-ai-generate');
            const labelAsli = btn.innerHTML;
            btn.disabled = true;
            btn.textContent = 'Menulis...';
            toast('AI sedang menulis artikel + SEO...');

            try {
              const data = await api('POST', '/ai/generate-article', { judul, ringkasan, kategori });

              document.getElementById('article-konten').value = data.konten;
              renderMdPreview();

              if (data.meta_title) document.getElementById('article-meta-title').value = data.meta_title;
              if (data.meta_description) document.getElementById('article-meta-desc').value = data.meta_description;
              onSeoInput();
              if (data.meta_title || data.meta_description) {
                document.getElementById('article-seo-sec')?.classList.add('open');
              }

              const kwMsg = data.keyword_utama ? ` · keyword: "${data.keyword_utama}"` : '';
              toast(`Artikel + SEO berhasil digenerate${kwMsg}`);
            } catch (e) {
              toast(e.message || 'Gagal generate', true);
            } finally {
              btn.disabled = false;
              btn.innerHTML = labelAsli;
            }
          }

          async function generateRingkasanAI() {
            const judul = document.getElementById('article-judul').value.trim();
            const kategori = document.getElementById('article-kategori').value;
            if (!judul) { toast('Isi judul dulu sebelum generate', true); return; }

            const btn = document.getElementById('btn-ai-generate-ringkasan');
            btn.disabled = true;
            btn.style.opacity = '.5';
            toast('AI sedang menulis ringkasan...');

            try {
              const data = await api('POST', '/ai/generate-summary', { judul, kategori });
              document.getElementById('article-ringkasan').value = data.ringkasan || '';
              rSerpPreview();
              toast('Ringkasan berhasil digenerate');
            } catch (e) {
              toast(e.message || 'Gagal generate', true);
            } finally {
              btn.disabled = false;
              btn.style.opacity = '';
            }
          }

          async function toggleArticlePublish(id, val) {
            const prevPublished = ARTICLES.find(x => x.id === id)?.published ?? false;
            const updated = await api('PUT', `/articles/${id}`, { published: val, setPublishedAt: val && !prevPublished });
            const idx = ARTICLES.findIndex(x => x.id === id);
            if (idx !== -1) ARTICLES[idx] = { ...ARTICLES[idx], published: val, ...(updated || {}) };
            rBlogList();
            toast(val ? 'Dipublish' : 'Dijadikan draft');
          }

          function deleteArticleFromModal() {
            const id = document.getElementById('article-edit-id').value;
            if (!id) return;
            deleteArticle(id, () => closeArticleModal());
          }

          async function deleteArticle(id, onDone) {
            showConfirm('Hapus artikel?', 'Artikel akan dihapus permanen.', async () => {
              const a = ARTICLES.find(x => x.id === id);
              await api('DELETE', `/articles/${id}`);
              ARTICLES = ARTICLES.filter(x => x.id !== id);
              rBlogList();
              toast('Dihapus');
              onDone?.();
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
