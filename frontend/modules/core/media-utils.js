          // ── IMAGE COMPRESSION (Canvas API) ──
          // Compress image file sebelum upload. Max 1200px sisi terpanjang, quality 0.82 JPEG.
          // GIF tidak dikompress (animasi rusak). Mengembalikan File baru.
          // ── Video helpers ──
          function isVideoFile(fileOrUrl) {
            const name = (typeof fileOrUrl === 'string' ? fileOrUrl : fileOrUrl?.name || '').toLowerCase();
            return /\.(mp4|webm|mov|avi|mkv)(\?.*)?$/.test(name);
          }
          function isVideoType(file) {
            return file?.type?.startsWith('video/');
          }

          // ── Upload progress overlay ──
          let _uploadProgressEl = null;
          function _showUploadProgress(msg, pct) {
            if (!_uploadProgressEl) {
              _uploadProgressEl = document.createElement('div');
              _uploadProgressEl.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:var(--bg2);border:1px solid var(--accent);border-radius:10px;padding:14px 22px;z-index:var(--z-float);min-width:260px;text-align:center;box-shadow: var(--shadow-lg)';
              document.body.appendChild(_uploadProgressEl);
            }
            const barHtml = pct >= 0
              ? `<div style="margin-top:10px;height:4px;background:var(--bg2);border-radius:2px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--accent);transition:width .2s"></div></div>`
              : '<div style="margin-top:10px;height:4px;background:var(--accent);border-radius:2px;animation:indeterminate 1.2s infinite linear;background:linear-gradient(90deg,var(--bg2) 25%,var(--accent) 50%,var(--bg2) 75%);background-size:200% 100%"></div>';
            _uploadProgressEl.innerHTML = `<div style="font-size:13px;font-weight:600;color:var(--text)">${msg}</div>${barHtml}`;
          }
          function _hideUploadProgress() {
            if (_uploadProgressEl) { _uploadProgressEl.remove(); _uploadProgressEl = null; }
          }
          // Alias agar kode lama tidak error
          const _showCompressProgress = _showUploadProgress;
          const _hideCompressProgress = _hideUploadProgress;

          // ── Upload via XHR (dengan progress untuk video besar) ──
          function uploadWithProgress(url, formData, onProgress) {
            return new Promise((resolve, reject) => {
              const xhr = new XMLHttpRequest();
              xhr.open('POST', url);
              xhr.withCredentials = true;
              xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100)); };
              xhr.onload = () => {
                try { resolve({ ok: xhr.status < 400, status: xhr.status, data: JSON.parse(xhr.responseText) }); }
                catch { resolve({ ok: false, status: xhr.status, data: {} }); }
              };
              xhr.onerror = () => reject(new Error('Network error'));
              xhr.send(formData);
            });
          }

          // ── Video: tidak dikompresi di browser, langsung upload ke R2 ──
          // (kompresi server-side lebih reliable; browser FFmpeg.wasm diblokir ad-blocker & CDN CORS)
          const VIDEO_MAX_MB = 500;
          async function compressVideo(file) {
            const mb = file.size / 1024 / 1024;
            if (mb > VIDEO_MAX_MB) throw new Error(`Video terlalu besar (${mb.toFixed(0)} MB, maks ${VIDEO_MAX_MB} MB)`);
            // Kembalikan file asli — progress ditangani oleh uploadWithProgress()
            return file;
          }

          async function compressImage(file, { maxPx = 1200, quality = 0.82 } = {}) {
            if (file.type === 'image/gif') return file; // skip GIF
            return new Promise((resolve) => {
              const img = new Image();
              const blobUrl = URL.createObjectURL(file);
              img.onload = () => {
                URL.revokeObjectURL(blobUrl);
                let { width: w, height: h } = img;
                if (w > maxPx || h > maxPx) {
                  if (w >= h) { h = Math.round(h * maxPx / w); w = maxPx; }
                  else { w = Math.round(w * maxPx / h); h = maxPx; }
                }
                const canvas = document.createElement('canvas');
                canvas.width = w; canvas.height = h;
                canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                canvas.toBlob(blob => {
                  if (!blob || blob.size >= file.size) { resolve(file); return; } // skip kalau lebih besar
                  resolve(new File([blob], file.name, { type: 'image/jpeg' }));
                }, 'image/jpeg', quality);
              };
              img.onerror = () => { URL.revokeObjectURL(blobUrl); resolve(file); };
              img.src = blobUrl;
            });
          }
