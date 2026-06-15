          // ── BRAND LOGOS ──
          let _brandLogos = [], _brandLogoEditId = null;

          async function loadBrandLogos() {
            const grid = document.getElementById('brand-logos-grid');
            if (!grid) return;
            try {
              const data = await api('GET', '/brand-logos');
              _brandLogos = Array.isArray(data) ? data : [];
              rBrandLogosGrid();
            } catch { grid.innerHTML = '<div style="font-size:12px;color:var(--text3)">Gagal memuat.</div>'; }
          }

          function rBrandLogosGrid() {
            const grid = document.getElementById('brand-logos-grid');
            if (!grid) return;
            if (!_brandLogos.length) {
              grid.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0">Belum ada logo. Klik "+ Upload Logo" untuk menambahkan.</div>';
              return;
            }
            grid.innerHTML = _brandLogos.map(f => `
              <div onclick="openBrandLogoModal('${f.id}')" title="${esc(f.nama || 'Klik untuk edit')}"
                style="position:relative;background:var(--card2);border-radius: var(--r-sm);padding:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;width:120px;height:80px;border:1px solid var(--border);cursor:pointer;gap:6px;transition:border-color .15s"
                onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
                <img src="${esc(f.url)}" alt="" style="max-width:100px;max-height:44px;object-fit:contain">
                <div style="font-size:9px;color:var(--text3);text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:108px">${esc(f.nama || '— belum diisi —')}</div>
              </div>`).join('');
          }

          function openBrandLogoModal(id) {
            const logo = _brandLogos.find(x => x.id === id);
            if (!logo) return;
            _brandLogoEditId = id;
            document.getElementById('mo-brand-logo-title').textContent = 'Edit Logo';
            document.getElementById('bl-preview').src = logo.url;
            document.getElementById('bl-nama').value = logo.nama || '';
            document.getElementById('bl-slug').value = logo.portfolio_slug || '';
            oModal('mo-brand-logo');
          }

          async function saveBrandLogo() {
            const nama = document.getElementById('bl-nama').value.trim();
            const portfolio_slug = document.getElementById('bl-slug').value.trim() || null;
            const btn = document.getElementById('bl-save-btn');
            btn.disabled = true;
            try {
              const updated = await api('PUT', `/brand-logos/${_brandLogoEditId}`, { nama, portfolio_slug });
              const idx = _brandLogos.findIndex(x => x.id === _brandLogoEditId);
              if (idx >= 0) _brandLogos[idx] = { ..._brandLogos[idx], nama, portfolio_slug };
              rBrandLogosGrid();
              cModal('mo-brand-logo');
              toast('Logo disimpan');
            } catch { toast('Gagal simpan', 'error'); }
            btn.disabled = false;
          }

          async function deleteBrandLogoFromModal() {
            showConfirm('Hapus Logo?', 'Logo akan dihapus dari library dan website.', async () => {
              try {
                await api('DELETE', `/brand-logos/${_brandLogoEditId}`);
                _brandLogos = _brandLogos.filter(x => x.id !== _brandLogoEditId);
                rBrandLogosGrid();
                cModal('mo-brand-logo');
                toast('Logo dihapus');
              } catch { toast('Gagal hapus', 'error'); }
            });
          }

          async function uploadBrandLogos(files) {
            if (!files || !files.length) return;
            const inp = document.getElementById('brand-logo-file-input');
            let uploaded = 0;
            for (const file of files) {
              const fd = new FormData();
              fd.append('file', file);
              fd.append('folder', 'brand-logos');
              try {
                const workerBase = (typeof WORKER_URL !== 'undefined' ? WORKER_URL : 'https://db-app-worker.lacosmadiun.workers.dev');
                const res = await fetch(workerBase + '/media/upload', {
                  method: 'POST',
                  body: fd,
                  credentials: 'include',
                  headers: authHeaders(),
                });
                const json = await res.json();
                if (json.url) {
                  const entry = await api('POST', '/brand-logos', { url: json.url, r2_key: json.key });
                  _brandLogos.push(entry);
                  uploaded++;
                } else toast('Gagal upload: ' + (json.error || ''), 'error');
              } catch { toast('Gagal upload logo', 'error'); }
            }
            if (inp) inp.value = '';
            rBrandLogosGrid();
            if (uploaded) toast(uploaded + ' logo diupload — klik untuk tambah nama & link portofolio');
          }
