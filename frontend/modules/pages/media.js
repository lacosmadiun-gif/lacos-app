          // ── MEDIA LIBRARY (state bersama) ──
          // Halaman Media Library, picker portfolio/artikel, dan pratinjau media
          // pindah ke app CMS (cms/pages/media.js, 2026-10). Yang tersisa di ERP:
          // daftar file bersama untuk foto produk (product-photos.js) dan
          // library finishing di modal produk.
          let _mediaFiles = [];

          // ── Finishing Library Side Panel ──
          let _finLibMode = 'thumbnail';

          async function toggleFinishingLibrary(mode) {
            const panel = document.getElementById('mo-finishing-library');
            const btnThumb = document.getElementById('btn-finishing-library');
            const btnLayer = document.getElementById('btn-finishing-layer-library');
            const isOpen = panel.style.display !== 'none';
            const isSameMode = _finLibMode === (mode || 'thumbnail');
            if (isOpen && isSameMode) {
              panel.style.display = 'none';
              btnThumb.classList.remove('btn-primary');
              btnLayer.classList.remove('btn-primary');
              return;
            }
            _finLibMode = mode || 'thumbnail';
            const titleEl = panel.querySelector('span[style*="font-weight:600"]');
            if (titleEl) titleEl.textContent = _finLibMode === 'layer' ? 'Media Library — SVG' : 'Media Library';
            if (!_mediaFiles.length) {
              try { const data = await api('GET', '/media/list'); _mediaFiles = data.files || []; } catch(e) {}
            }
            rFinishingLibraryGrid();
            if (!isOpen) {
              panel.classList.remove('lib-enter');
              void panel.offsetWidth;
              panel.style.display = 'flex';
              panel.style.flexDirection = 'column';
              panel.classList.add('lib-enter');
            }
            btnThumb.classList.toggle('btn-primary', _finLibMode === 'thumbnail');
            btnLayer.classList.toggle('btn-primary', _finLibMode === 'layer');
          }

          function rFinishingLibraryGrid() {
            const grid = document.getElementById('finishing-library-grid');
            const empty = document.getElementById('finishing-library-empty');
            const loading = document.getElementById('finishing-library-loading');
            loading.style.display = 'none';
            let files = _mediaFiles.filter(f => !isVideoFile(f.url));
            if (_finLibMode === 'layer') files = files.filter(f => f.url.toLowerCase().endsWith('.svg'));
            if (!files.length) { empty.style.display = ''; grid.innerHTML = ''; return; }
            empty.style.display = 'none';
            grid.innerHTML = files.map(f => {
              const isSvg = f.url.toLowerCase().endsWith('.svg');
              const bg = isSvg ? 'repeating-conic-gradient(#1a1a1a 0% 25%,#111 0% 50%) 0 0/10px 10px' : 'var(--bg2)';
              const fit = isSvg ? 'contain' : 'cover';
              const pick = _finLibMode === 'layer' ? `pickFinishingLayer('${f.url}')` : `pickFinishingLibrary('${f.url}')`;
              return `<div onclick="${pick}" title="${f.key}"
                style="cursor:pointer;aspect-ratio:1;border-radius:6px;overflow:hidden;background:${bg}">
                <img src="${f.url}" loading="lazy" style="width:100%;height:100%;object-fit:${fit}"
                  onerror="this.parentElement.style.background='var(--bg2)';this.style.display='none'">
              </div>`;
            }).join('');
          }

          function pickFinishingLibrary(url) {
            document.getElementById('finishing-thumbnail-url').value = url;
            const img = document.getElementById('finishing-thumb-img');
            const preview = document.getElementById('finishing-thumb-preview');
            img.src = url; preview.style.display = '';
            toggleFinishingLibrary('thumbnail');
            toast('Foto dipilih');
          }

          function pickFinishingLayer(url) {
            document.getElementById('finishing-layer-url').value = url;
            const img = document.getElementById('finishing-layer-img');
            const preview = document.getElementById('finishing-layer-preview');
            img.src = url; preview.style.display = '';
            toggleFinishingLibrary('layer');
            toast('Layer SVG dipilih');
          }

          function onFinishingThumbInput(val) {
            const preview = document.getElementById('finishing-thumb-preview');
            const img = document.getElementById('finishing-thumb-img');
            if (val) { img.src = val; preview.style.display = ''; }
            else { preview.style.display = 'none'; }
          }
