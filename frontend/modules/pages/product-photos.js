          // Product photo helpers
          let _prodFotos = [];

          function rProdFotoGrid() {
            const grid = document.getElementById('prod-foto-grid');
            if (!grid) return;
            if (!_prodFotos.length) { grid.innerHTML = ''; return; }
            grid.innerHTML = _prodFotos.map((url, i) => `
        <div style="position:relative;aspect-ratio:1;border-radius:6px;overflow:hidden;background:var(--bg2);border:1px solid var(--border)">
          <img src="${esc(url)}" style="width:100%;height:100%;object-fit:cover">
          <button onclick="prodFotoRemove(${i})" style="position:absolute;top:3px;right:3px;background:rgba(0,0,0,.55);border:none;border-radius:50%;width:20px;height:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>`).join('');
          }

          function prodFotoRemove(i) {
            _prodFotos.splice(i, 1);
            rProdFotoGrid();
          }

          function toggleProdFotoPanel(tab) {
            const panel = document.getElementById('mo-prod-foto-panel');
            if (!panel) return;
            const currentTab = panel.dataset.tab;
            const isOpen = panel.style.display !== 'none';
            if (isOpen && currentTab === tab) {
              panel.style.display = 'none';
              panel.removeAttribute('data-tab');
              return;
            }
            panel.style.display = 'flex';
            switchProdFotoTab(tab);
          }

          async function switchProdFotoTab(tab) {
            const panel = document.getElementById('mo-prod-foto-panel');
            if (!panel) return;
            panel.dataset.tab = tab;
            const uploadBody = document.getElementById('ptab-upload-body');
            const libraryBody = document.getElementById('ptab-library-body');
            const tabUpload = document.getElementById('ptab-upload');
            const tabLibrary = document.getElementById('ptab-library');
            if (tab === 'upload') {
              if (uploadBody) uploadBody.style.display = '';
              if (libraryBody) libraryBody.style.display = 'none';
              if (tabUpload) { tabUpload.style.background = 'var(--accent)'; tabUpload.style.color = '#fff'; }
              if (tabLibrary) { tabLibrary.style.background = 'transparent'; tabLibrary.style.color = 'var(--text2)'; }
            } else {
              if (uploadBody) uploadBody.style.display = 'none';
              if (libraryBody) libraryBody.style.display = '';
              if (tabUpload) { tabUpload.style.background = 'transparent'; tabUpload.style.color = 'var(--text2)'; }
              if (tabLibrary) { tabLibrary.style.background = 'var(--accent)'; tabLibrary.style.color = '#fff'; }
              if (!_mediaFiles.length) {
                try { const d = await api('GET', '/media/list'); _mediaFiles = d.files || []; } catch (e) { }
              }
              rProdLibraryGrid();
            }
          }

          async function prodFotoUpload(files) {
            if (!files || !files.length) return;
            const progress = document.getElementById('prod-upload-progress');
            for (let i = 0; i < files.length; i++) {
              const file = files[i];
              if (progress) progress.textContent = `Mengupload ${i + 1}/${files.length}...`;
              try {
                const compressed = await compressImage(file);
                const fd = new FormData();
                fd.append('file', compressed);
                const res = await fetch(WORKER_URL + '/media/upload', {
                  method: 'POST',
                  credentials: 'include',
                  headers: authHeaders(),
                  body: fd,
                });
                const json = await res.json();
                if (json.url) {
                  _prodFotos.push(json.url);
                  _mediaFiles.unshift({ key: json.key, url: json.url, size: file.size, uploaded: new Date().toISOString() });
                  rProdFotoGrid();
                }
              } catch { toast('Gagal upload ' + file.name, 'error'); }
            }
            if (progress) progress.textContent = files.length > 1 ? `${files.length} foto diupload` : '';
            const input = document.getElementById('prod-foto-file-input');
            if (input) input.value = '';
          }

          function rProdLibraryGrid() {
            const grid = document.getElementById('prod-library-grid');
            const empty = document.getElementById('prod-library-empty');
            if (!grid) return;
            if (!_mediaFiles.length) {
              grid.innerHTML = '';
              if (empty) empty.style.display = '';
              return;
            }
            if (empty) empty.style.display = 'none';
            grid.innerHTML = _mediaFiles.map(f => `
        <div onclick="prodLibPick('${f.url}')" title="${f.key}" style="cursor:pointer;aspect-ratio:1;border-radius:6px;overflow:hidden;background:var(--bg2);${_prodFotos.includes(f.url) ? 'outline:2px solid var(--accent);' : ''}">
          <img src="${f.url}" loading="lazy" style="width:100%;height:100%;object-fit:cover" onerror="this.parentElement.style.background='var(--bg2)';this.style.display='none'" />
        </div>`).join('');
          }

          function prodLibPick(url) {
            if (_prodFotos.includes(url)) { toast('Foto sudah ada', true); return; }
            _prodFotos.push(url);
            rProdFotoGrid();
            rProdLibraryGrid();
            toast('Foto ditambahkan');
          }
