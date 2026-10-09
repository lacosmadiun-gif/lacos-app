          function _initPdfHandlebars() {
            if (!window.Handlebars || Handlebars.__lacos_init) return;
            Handlebars.__lacos_init = true;
            Handlebars.registerHelper('rupiah', v => 'Rp ' + Number(v).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}));
            Handlebars.registerHelper('date_id', v => new Date(v).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));
            Handlebars.registerHelper('upper', v => String(v).toUpperCase());
            Handlebars.registerHelper('ifEq', function(a, b, opts) { return a === b ? opts.fn(this) : opts.inverse(this); });
          }

          async function _qrToDataUrl(url) {
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.QR);
            return new Promise(resolve => {
              const div = document.createElement('div');
              div.style.cssText = 'position:fixed;left:-9999px;top:0;';
              document.body.appendChild(div);
              new QRCode(div, { text: url, width: 120, height: 120, colorDark: '#000', colorLight: '#fff' });
              setTimeout(() => {
                const canvas = div.querySelector('canvas');
                const img = div.querySelector('img');
                const dataUrl = canvas ? canvas.toDataURL() : (img ? img.src : '');
                document.body.removeChild(div);
                resolve(dataUrl);
              }, 200);
            });
          }

          const _PDF_CUSTOM_FONTS = {
            'plus-jakarta-sans': {
              label: 'Plus Jakarta Sans',
              normal: 'https://fonts.gstatic.com/s/plusjakartasans/v12/LDIbaomQNQcsA88c7O9yZ4KMCoOg4IA6-91aHEjcWuA_qU7NSg.ttf',
              bold:   'https://fonts.gstatic.com/s/plusjakartasans/v12/LDIbaomQNQcsA88c7O9yZ4KMCoOg4IA6-91aHEjcWuA_TknNSg.ttf',
            },
            'outfit': {
              label: 'Outfit',
              normal: 'https://fonts.gstatic.com/s/outfit/v15/QGYyz_MVcBeNP4NjuGObqx1XmO1I4TC1C4E.ttf',
              bold:   'https://fonts.gstatic.com/s/outfit/v15/QGYyz_MVcBeNP4NjuGObqx1XmO1I4deyC4E.ttf',
            },
            'fraunces': {
              label: 'Fraunces',
              normal: 'https://fonts.gstatic.com/s/fraunces/v38/6NUh8FyLNQOQZAnv9bYEvDiIdE9Ea92uemAk_WBq8U_9v0c2Wa0K7iN7hzFUPJH58nib1603gg7S2nfgRYIctxujDg.ttf',
              bold:   'https://fonts.gstatic.com/s/fraunces/v38/6NUh8FyLNQOQZAnv9bYEvDiIdE9Ea92uemAk_WBq8U_9v0c2Wa0K7iN7hzFUPJH58nib1603gg7S2nfgRYIcUByjDg.ttf',
            },
          };
          const _pdfFontCache = {};

          async function _loadPdfFont(doc, family) {
            if (!_PDF_CUSTOM_FONTS[family]) return;
            const def = _PDF_CUSTOM_FONTS[family];
            for (const style of ['normal', 'bold']) {
              const cacheKey = `${family}-${style}`;
              try {
                if (_pdfFontCache[cacheKey]) {
                  doc.addFileToVFS(`${cacheKey}.ttf`, _pdfFontCache[cacheKey]);
                } else {
                  const res = await fetch(def[style]);
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  const buf = await res.arrayBuffer();
                  const bytes = new Uint8Array(buf);
                  let binary = '';
                  for (let i = 0; i < bytes.length; i += 8192) {
                    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
                  }
                  const b64 = btoa(binary);
                  _pdfFontCache[cacheKey] = b64;
                  doc.addFileToVFS(`${cacheKey}.ttf`, b64);
                }
                doc.addFont(`${cacheKey}.ttf`, family, style);
              } catch (e) {
                console.error(`[PDF Font] Gagal load ${cacheKey}:`, e);
                toast(`Font "${family}" gagal dimuat: ${e.message}`, 'error');
              }
            }
          }

          async function renderDesignToPdf(designJson, data, filename, { preview = false } = {}) {
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.JSPDF);
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.JSPDF_AUTO);
            const { jsPDF } = window.jspdf;
            const { pageWidth = 210, pageHeight = 297, marginTop = 10, marginBottom = 10, marginLeft = 15, marginRight = 15, bands = [] } = designJson;
            const doc = new jsPDF({ unit: 'mm', format: [pageWidth, pageHeight], orientation: pageWidth > pageHeight ? 'landscape' : 'portrait' });

            // Load custom fonts yang dipakai di design ini
            const usedFonts = new Set(bands.flatMap(b => (b.elements || []).map(el => el.fontFamily).filter(f => f && _PDF_CUSTOM_FONTS[f])));
            await Promise.all([...usedFonts].map(f => _loadPdfFont(doc, f)));

            // Pre-load natural dimensions gambar untuk contain-fit rendering
            const _imgDims = {};
            const _imgSrcs = [...new Set(bands.flatMap(b => (b.elements||[]).filter(e => e.type==='image' && e.src).map(e => e.src)))];
            await Promise.all(_imgSrcs.map(src => new Promise(res => {
              const img = new Image();
              img.onload = () => { _imgDims[src] = { w: img.naturalWidth, h: img.naturalHeight }; res(); };
              img.onerror = () => res();
              img.src = src;
            })));

            let curY = marginTop;
            const repeatBands = bands.filter(b => b.repeatOnNewPage);
            let hasPendingNewPage = false;

            function newPage() {
              doc.addPage();
              curY = marginTop;
              hasPendingNewPage = true;
            }
            function ensureSpace(h) { if (curY + h > pageHeight - marginBottom) newPage(); }
            function _renderPendingRepeatBands() {
              if (!hasPendingNewPage) return;
              hasPendingNewPage = false;
              for (const band of repeatBands) {
                for (const el of (band.elements || [])) renderEl(el, marginLeft, curY, data);
                curY += band.height;
              }
            }
            function resolveExpr(expr, ctx) {
              if (!expr) return '';
              let val = ctx;
              for (const p of String(expr).split('.')) { if (val == null) return ''; val = val[p]; }
              return val != null ? String(val) : '';
            }

            function renderEl(el, xBase, yBase, ctx) {
              const x = xBase + (el.x || 0), y = yBase + (el.y || 0), w = el.w || 0, h = el.h || 0;
              if (el.type === 'rectangle') {
                if (el.fillColor) { doc.setFillColor(el.fillColor); doc.rect(x, y, w, h, 'F'); }
                if (el.borderColor && el.borderWidth) { doc.setDrawColor(el.borderColor); doc.setLineWidth(el.borderWidth); doc.rect(x, y, w, h, 'S'); }
                return;
              }
              if (el.type === 'line') {
                doc.setDrawColor(el.color || '#000000'); doc.setLineWidth(el.thickness || 0.3);
                el.horizontal !== false ? doc.line(x, y, x + w, y) : doc.line(x, y, x, y + h);
                return;
              }
              if (el.type === 'label' || el.type === 'variable') {
                const text = el.type === 'label' ? (el.value || '') : resolveExpr(el.expression, ctx);
                if (!text) return;
                const fs = el.fontSize || 9;
                const _isCustomFont = el.fontFamily && _PDF_CUSTOM_FONTS[el.fontFamily];
                const style = _isCustomFont
                  ? (el.bold ? 'bold' : 'normal')
                  : (el.bold && el.italic) ? 'bolditalic' : el.bold ? 'bold' : el.italic ? 'italic' : 'normal';
                doc.setFont(el.fontFamily || 'helvetica', style);
                doc.setFontSize(fs);
                doc.setTextColor(el.color || '#000000');
                if (el.bgColor) { doc.setFillColor(el.bgColor); doc.rect(x, y, w, h, 'F'); }
                const align = el.align || 'left';
                const lh = fs * 0.352778 * 1.3;
                const ty = el.vAlign === 'middle' ? y + h / 2 + lh / 3 : el.vAlign === 'bottom' ? y + h - 1 : y + lh;
                const tx = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x;
                if (el.underline) {
                  const tw = Math.min(doc.getTextWidth(text), w);
                  const ux = align === 'center' ? tx - tw / 2 : align === 'right' ? tx - tw : tx;
                  doc.setDrawColor(el.color || '#000000'); doc.setLineWidth(0.2); doc.line(ux, ty + 0.5, ux + tw, ty + 0.5);
                }
                doc.text(text, tx, ty, { align, maxWidth: w });
                return;
              }
              if (el.type === 'image' && el.src) {
                try {
                  const fmt = el.src.startsWith('data:image/png') ? 'PNG' : 'JPEG';
                  const nat = _imgDims[el.src];
                  let ix = x, iy = y, iw = w, ih = h;
                  if (nat && nat.w && nat.h) {
                    const r = nat.w / nat.h;
                    if (w / h > r) { iw = h * r; ix = x + (w - iw) / 2; }
                    else { ih = w / r; iy = y + (h - ih) / 2; }
                  }
                  doc.addImage(el.src, fmt, ix, iy, iw, ih);
                } catch (_) {}
                return;
              }
              if (el.type === 'qr' && el.expression) {
                const qv = resolveExpr(el.expression, ctx);
                if (qv && qv.startsWith('data:')) { try { doc.addImage(qv, 'PNG', x, y, w, h); } catch (_) {} }
                return;
              }
            }

            const hdrBands = bands.filter(b => b.type === 'header');
            const dtlBands = bands.filter(b => b.type === 'detail');
            const ftrBands = bands.filter(b => b.type === 'footer');
            const midBands = bands.filter(b => b.type !== 'header' && b.type !== 'detail' && b.type !== 'footer');

            for (const band of hdrBands) {
              ensureSpace(band.height);
              hasPendingNewPage = false;
              for (const el of (band.elements || [])) renderEl(el, marginLeft, curY, data);
              curY += band.height;
            }
            for (const band of midBands) {
              ensureSpace(band.height);
              hasPendingNewPage = false;
              for (const el of (band.elements || [])) renderEl(el, marginLeft, curY, data);
              curY += band.height;
            }
            // Ukur tinggi teks multi-baris (mis. spec_bullets) sesuai gaya render sebenarnya
            function _measureTextBottom(el, ctx) {
              const text = el.type === 'label' ? (el.value || '') : resolveExpr(el.expression, ctx);
              if (!text) return 0;
              const fs = el.fontSize || 9;
              const _isCustomFont = el.fontFamily && _PDF_CUSTOM_FONTS[el.fontFamily];
              const style = _isCustomFont
                ? (el.bold ? 'bold' : 'normal')
                : (el.bold && el.italic) ? 'bolditalic' : el.bold ? 'bold' : el.italic ? 'italic' : 'normal';
              doc.setFont(el.fontFamily || 'helvetica', style);
              doc.setFontSize(fs);
              const lh = fs * 0.352778 * 1.3;
              const lines = el.w ? doc.splitTextToSize(String(text), el.w) : String(text).split('\n');
              return (el.y || 0) + lines.length * lh;
            }
            for (const band of dtlBands) {
              const rows = (band.dataSource ? data[band.dataSource] : null) || [];
              for (const row of rows) {
                const ctx = { ...data, ...row };
                // Tinggi baris aktual: bila konten (teks multi-baris) melebihi band.height,
                // baris tumbuh supaya elemen yang menempel di bawah (garis pembatas) tidak
                // memotong teks. Grow = 0 jika konten sudah muat → layout lama tak berubah.
                let contentBottom = 0;
                for (const el of (band.elements || [])) {
                  if (el.type !== 'label' && el.type !== 'variable') continue;
                  const b = _measureTextBottom(el, ctx);
                  if (b > contentBottom) contentBottom = b;
                }
                const rowH = Math.max(band.height, contentBottom + 1.5);
                const grow = rowH - band.height;
                const repeatH = hasPendingNewPage ? repeatBands.reduce((acc, b) => acc + (b.height || 0), 0) : 0;
                ensureSpace(repeatH + rowH);
                _renderPendingRepeatBands();

                for (const el of (band.elements || [])) {
                  // Elemen yang tersangkut ke dasar band (garis/label bawah) ikut turun sejauh grow
                  const yOff = (el.y || 0) >= band.height - 2 ? grow : 0;
                  renderEl(yOff ? { ...el, y: (el.y || 0) + yOff } : el, marginLeft, curY, ctx);
                }
                curY += rowH;
              }
            }
            for (const band of ftrBands) {
              hasPendingNewPage = false;
              ensureSpace(band.height);
              for (const el of (band.elements || [])) renderEl(el, marginLeft, curY, data);
              curY += band.height;
            }

            if (preview) return doc.output('bloburl');
            doc.save(filename || 'LACOS_' + Date.now() + '.pdf');
          }

          // opts.image = { name, text }: tampilkan tombol kirim/salin dokumen sebagai PNG
          // (nota untuk pelanggan retail lewat WhatsApp). Gambarnya dibuat dari PDF yang
          // sama yang sedang dipratinjau, jadi isinya persis cetakan A4.
          function showPdfPreviewModal(url, filename, opts = {}) {
            const old = document.getElementById('mo-pdf-preview');
            if (old) {
              const oldIframe = old.querySelector('iframe');
              if (oldIframe?.src?.startsWith('blob:')) URL.revokeObjectURL(oldIframe.src);
              old.remove();
            }
            const overlay = document.createElement('div');
            overlay.className = 'overlay';
            overlay.id = 'mo-pdf-preview';
            _pdfPreviewImage = opts.image ? { url, name: opts.image.name, text: opts.image.text || '', blob: null } : null;
            const imgIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>';
            const imageButtons = _pdfPreviewImage ? `
                  <button class="btn btn-ghost u-flex u-ac u-g6" id="pdf-img-send" onclick="sendPdfPreviewImage()" title="Kirim sebagai gambar PNG (sama dengan cetakan A4)">${imgIcon}${_canShareImageFile() ? 'Kirim gambar' : 'Unduh gambar'}</button>
                  ${_canCopyImage() ? `<button class="btn btn-ghost u-flex u-ac u-g6" id="pdf-img-copy" onclick="copyPdfPreviewImage()" title="Salin gambar, lalu tempel (Ctrl+V) di chat WhatsApp pelanggan">${imgIcon}Salin gambar</button>` : ''}` : '';
            overlay.innerHTML = `
              <div class="modal" style="width:min(900px,96vw);height:90vh;overflow:hidden;display:flex;flex-direction:column">
                <div class="mhd" style="flex-shrink:0">
                  <span class="mtitle">Preview Dokumen</span>
                  <button aria-label="Tutup" class="btn-icon" onclick="closePdfPreview()">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                  </button>
                </div>
                <div style="flex:1;min-height:0;overflow:hidden">
                  <iframe id="pdf-preview-iframe" src="${url}" style="width:100%;height:100%;border:none;display:block" title="Preview PDF"></iframe>
                </div>
                <div class="mft pdf-prev-ft" style="flex-shrink:0">
                  <button class="btn btn-ghost" onclick="closePdfPreview()">Tutup</button>${imageButtons}
                  ${(typeof printNotaDotMatrixHTML === 'function' && typeof _oj !== 'undefined' && _oj) ? `
                  <button class="btn btn-ghost" onclick="printNotaDotMatrixHTML()" style="display:flex;align-items:center;gap:6px" title="Cetak format khusus printer Dot Matrix (Continuous Form 29.7cm)">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>
                    Cetak Dot Matrix
                  </button>` : ''}
                  <button class="btn btn-ghost" onclick="printPdfPreview()" style="display:flex;align-items:center;gap:6px">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>
                    Cetak
                  </button>
                  <a class="btn btn-acc" href="${url}" download="${esc(filename || 'LACOS-Dokumen.pdf')}" style="display:flex;align-items:center;gap:6px;text-decoration:none;color:inherit">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>
                    Download
                  </a>
                </div>
              </div>`;
            document.body.appendChild(overlay);
            oModal('mo-pdf-preview');
            // HP: gambar disiapkan di latar, supaya share() masih dalam jendela ketukan.
            if (_pdfPreviewImage && _canShareImageFile()) _pdfPreviewPng().catch(() => {});
          }

          // ── Dokumen → PNG (kirim ke pelanggan) ─────────────────────────────────
          let _pdfPreviewImage = null;
          function _canShareImageFile() {
            try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'nota.png', { type: 'image/png' })] })); }
            catch (_) { return false; }
          }
          const _canCopyImage = () => !!(navigator.clipboard?.write && typeof ClipboardItem !== 'undefined');

          // Semua halaman PDF digambar ke satu kanvas, ditumpuk ke bawah. Skala 2 = lebar
          // ±1190 px untuk A4: tajam di HP, dan WhatsApp tetap mengecilkannya sendiri.
          // Skala diturunkan untuk dokumen panjang supaya tidak melewati batas kanvas
          // Safari iOS (±16,7 juta piksel).
          async function pdfUrlToPngBlob(url) {
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.PDFJS);
            const lib = window.pdfjsLib;
            lib.GlobalWorkerOptions.workerSrc = APP_CDN_LIBS.PDFJS_WORKER;
            const data = new Uint8Array(await (await fetch(url)).arrayBuffer());
            // isEvalSupported:false = mitigasi CVE-2024-4367 (pdf.js < 4.2.67; 4.x hanya ESM).
            // PDF-nya buatan aplikasi sendiri, tapi font template bisa diunggah admin.
            const pdf = await lib.getDocument({ data, isEvalSupported: false }).promise;
            try {
              const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
              const scale = Math.min(2, Math.sqrt(15e6 / (first.width * first.height * pdf.numPages)));
              const pages = [];
              for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const vp = page.getViewport({ scale });
                const c = document.createElement('canvas');
                c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
                await page.render({ canvasContext: ctx, viewport: vp }).promise;
                pages.push(c);
              }
              // Kertas kosong di bawah isi halaman terakhir dipangkas (nota satu-dua item
              // ≈ separuh A4 kosong): isinya tetap persis, gelembung WhatsApp tidak penuh putih.
              const last = pages[pages.length - 1];
              const heights = pages.map(p => p.height);
              heights[heights.length - 1] = Math.min(last.height, _contentBottom(last) + Math.round(24 * scale));
              const out = document.createElement('canvas');
              out.width = Math.max(...pages.map(p => p.width));
              out.height = heights.reduce((n, h) => n + h, 0);
              const octx = out.getContext('2d');
              octx.fillStyle = '#ffffff'; octx.fillRect(0, 0, out.width, out.height);
              let y = 0;
              pages.forEach((p, i) => { octx.drawImage(p, 0, y); y += heights[i]; });
              return await new Promise((resolve, reject) => out.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal membuat gambar'))), 'image/png'));
            } finally { pdf.destroy(); }
          }
          // Baris terbawah yang bukan putih (+1); 0 kalau halaman kosong.
          function _contentBottom(c) {
            const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
            for (let y = height - 1; y >= 0; y--) {
              for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) {
                if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) return y + 1;
              }
            }
            return 0;
          }
          // Satu janji per pratinjau: prefetch dan klik berbagi hasil yang sama.
          function _pdfPreviewPng(btn) {
            const st = _pdfPreviewImage;
            if (!st) return Promise.reject(new Error('Tidak ada dokumen'));
            if (!st.png) {
              st.png = pdfUrlToPngBlob(st.url).then(b => { st.blob = b; return b; });
              st.png.catch(() => { if (_pdfPreviewImage === st) st.png = null; });
            }
            if (btn && !st.blob) {
              const label = btn.lastChild.textContent;
              btn.disabled = true; btn.lastChild.textContent = 'Membuat gambar…';
              st.png.catch(() => {}).finally(() => { btn.disabled = false; btn.lastChild.textContent = label; });
            }
            return st.png;
          }
          // HP: lembar bagikan sistem → pilih WhatsApp → gambar langsung terkirim.
          // Laptop (tanpa berbagi file): unduh PNG.
          async function sendPdfPreviewImage() {
            const st = _pdfPreviewImage;
            try {
              const blob = await _pdfPreviewPng(document.getElementById('pdf-img-send'));
              const file = new File([blob], st.name, { type: 'image/png' });
              if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file], text: st.text }); }
                catch (e) {
                  if (e?.name === 'AbortError') return;
                  // Safari menolak share() kalau jeda sejak ketukan terlalu lama (gambar
                  // baru selesai dibuat). Gambarnya sudah siap: ketukan berikutnya langsung.
                  if (e?.name === 'NotAllowedError') { toast('Gambar siap — ketuk "Kirim gambar" sekali lagi'); return; }
                  throw e;
                }
                return;
              }
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob); a.download = st.name;
              document.body.appendChild(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(a.href), 10000);
              toast('Gambar diunduh — lampirkan di chat WhatsApp pelanggan');
            } catch (e) { toast('Gagal membuat gambar: ' + e.message, 'error'); }
          }
          // Laptop: salin ke clipboard lalu tempel (Ctrl+V) di WhatsApp Web/Desktop.
          // ClipboardItem menerima Promise, jadi izin clipboard tetap terikat ke klik.
          async function copyPdfPreviewImage() {
            try {
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': _pdfPreviewPng(document.getElementById('pdf-img-copy')) })]);
              toast('Gambar disalin — tempel (Ctrl+V) di chat WhatsApp pelanggan');
            } catch (e) { toast('Gagal menyalin gambar: ' + e.message, 'error'); }
          }

          function closePdfPreview() {
            const mo = document.getElementById('mo-pdf-preview');
            if (!mo) return;
            const iframe = mo.querySelector('iframe');
            if (iframe?.src?.startsWith('blob:')) URL.revokeObjectURL(iframe.src);
            _pdfPreviewImage = null;
            cModal('mo-pdf-preview');
            setTimeout(() => document.getElementById('mo-pdf-preview')?.remove(), 120);
          }

          function printPdfPreview() {
            const iframe = document.getElementById('pdf-preview-iframe');
            if (!iframe) return;
            try {
              iframe.contentWindow.focus();
              iframe.contentWindow.print();
            } catch {
              const w = window.open(iframe.src);
              if (w) w.onload = () => w.print();
            }
          }

          async function generatePdf(type, data, filename, fallbackFn, opts = {}) {
            await Promise.all([
              AppModuleLoader.ensureJsPdfWithAutoTable(),
              AppModuleLoader.ensureLib(APP_CDN_LIBS.HANDLEBARS),
              AppModuleLoader.ensureLib(APP_CDN_LIBS.H2C),
              AppModuleLoader.ensureLib(APP_CDN_LIBS.QR),
            ]);
            let tpl = null;
            try {
              const r = await fetch(WORKER_URL + '/pdf-templates/active/' + type, {
                credentials: 'include',
                headers: authHeaders(),
              });
              if (r.ok) tpl = await r.json();
            } catch (_) {}

            // Path 1: design_json → renderDesignToPdf (visual designer)
            if (tpl?.design_json) {
              if (data.qr_url) { try { data.qr_dataurl = await _qrToDataUrl(data.qr_url); } catch (_) {} }
              try {
                const blobUrl = await renderDesignToPdf(tpl.design_json, data, filename, { preview: true });
                if (blobUrl) showPdfPreviewModal(blobUrl, filename || 'LACOS_' + Date.now() + '.pdf', { image: opts.image });
              } catch (e) { toast('Gagal render PDF: ' + e.message, 'error'); }
              return;
            }

            // Path 2: html Handlebars (existing template)
            let html = tpl?.html || null;
            if (!html) {
              if (fallbackFn) { await fallbackFn(); return; }
              // Path 2b: built-in design_json starters — fast vector PDF, no html2canvas
              if (typeof _DESIGN_JSON_STARTERS !== 'undefined' && _DESIGN_JSON_STARTERS[type]) {
                try {
                  const blobUrl = await renderDesignToPdf(_DESIGN_JSON_STARTERS[type], data, filename, { preview: true });
                  if (blobUrl) showPdfPreviewModal(blobUrl, filename || 'LACOS_' + type + '_' + Date.now() + '.pdf', { image: opts.image });
                } catch (e) { toast('Gagal render PDF: ' + e.message, 'error'); }
                return;
              }
              html = _PDF_DEFAULT_TEMPLATES[type] || '';
            }
            if (!html) { toast('Tidak ada template untuk ' + type, 'error'); return; }
            _initPdfHandlebars();
            if (data.qr_url) { try { data.qr_dataurl = await _qrToDataUrl(data.qr_url); } catch (_) {} }
            let rendered;
            try { rendered = Handlebars.compile(html)(data); }
            catch (e) { toast('Template error: ' + e.message, 'error'); return; }
            const container = document.getElementById('pdf-render-container');
            container.innerHTML = rendered;
            const el = container.firstElementChild;
            if (!el) { toast('Template kosong', 'error'); container.innerHTML = ''; return; }
            try {
              const canvas = await html2canvas(el, { scale: 2, useCORS: true });
              const imgData = canvas.toDataURL('image/jpeg', 0.92);
              const { jsPDF } = window.jspdf;
              const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
              const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
              const pxPerMm = canvas.width / pw;
              const pageCanvasH = ph * pxPerMm;

              if (canvas.height <= pageCanvasH) {
                const imgData = canvas.toDataURL('image/jpeg', 0.95);
                pdf.addImage(imgData, 'JPEG', 0, 0, pw, (canvas.height * pw) / canvas.width);
              } else {
                const containerRect = el.getBoundingClientRect();
                const breakableEls = Array.from(el.querySelectorAll('tr, .breakdown-row, hr, div, table, p, h1, h2, h3'));
                const elementBoundaries = breakableEls.map(elem => {
                  const rect = elem.getBoundingClientRect();
                  const top = (rect.top - containerRect.top) * (canvas.height / containerRect.height);
                  const bottom = (rect.bottom - containerRect.top) * (canvas.height / containerRect.height);
                  return { top, bottom, height: bottom - top };
                }).filter(b => b.height > 0 && b.height < pageCanvasH);

                let currentY = 0;
                let pageIdx = 0;

                while (currentY < canvas.height - 5) {
                  if (pageIdx > 0) pdf.addPage();
                  let targetY = currentY + pageCanvasH;
                  let breakY = targetY;

                  if (targetY < canvas.height) {
                    const crossingElem = elementBoundaries.find(b => b.top > currentY + (pageCanvasH * 0.4) && b.top < targetY && b.bottom > targetY);
                    if (crossingElem) {
                      breakY = crossingElem.top;
                    } else {
                      const fittingElems = elementBoundaries.filter(b => b.top >= currentY && b.bottom <= targetY);
                      if (fittingElems.length > 0) {
                        const maxBottom = Math.max(...fittingElems.map(b => b.bottom));
                        if (maxBottom > currentY + (pageCanvasH * 0.5)) {
                          breakY = maxBottom;
                        }
                      }
                    }
                  } else {
                    breakY = canvas.height;
                  }

                  const sliceH = Math.max(1, Math.min(breakY - currentY, canvas.height - currentY));
                  const sliceCanvas = document.createElement('canvas');
                  sliceCanvas.width = canvas.width;
                  sliceCanvas.height = sliceH;
                  const ctx = sliceCanvas.getContext('2d');
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
                  ctx.drawImage(canvas, 0, currentY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);

                  const sliceImgData = sliceCanvas.toDataURL('image/jpeg', 0.95);
                  const slicePdfH = (sliceH * pw) / canvas.width;
                  pdf.addImage(sliceImgData, 'JPEG', 0, 0, pw, slicePdfH);

                  currentY = breakY;
                  pageIdx++;
                }
              }
              if (opts.extraImages?.length) {
                for (const { url, name } of opts.extraImages) {
                  try {
                    const res = await fetch(url, { mode: 'cors' });
                    if (!res.ok) continue;
                    const blob = await res.blob();
                    const attData = await new Promise(resolve => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.readAsDataURL(blob); });
                    pdf.addPage();
                    if (name) { pdf.setFontSize(9); pdf.setTextColor(150, 150, 150); pdf.text(String(name), pw / 2, 5, { align: 'center' }); }
                    pdf.addImage(attData, 2, 8, pw - 4, ph - 10, undefined, 'FAST');
                  } catch (_) {}
                }
              }
              const blobUrl = URL.createObjectURL(pdf.output('blob'));
              showPdfPreviewModal(blobUrl, filename || 'LACOS_' + type + '_' + Date.now() + '.pdf', { image: opts.image });
            } catch (e) { toast('Gagal render PDF: ' + e.message, 'error'); }
            finally { container.innerHTML = ''; }
          }
