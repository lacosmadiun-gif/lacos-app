// Port dari frontend/modules/pages/media.js (bagian Media Library + picker).
// Finishing library tetap di ERP. Perbedaan dari ERP diberi komentar "CMS:".

// ── MEDIA LIBRARY ──
let _mediaFiles = [], _mediaCursor = null, _mediaPickerTarget = null;
let _mediaQ = '', _mediaSearchTimer = null;

// CMS: pemilih (sampul artikel, foto portofolio, media beranda) memakai SELURUH library.
// /media/list memberi 100 file per halaman; dulu pemilih berhenti di halaman pertama, jadi file yang
// urut sesudahnya (mis. "uploads/…", sesudah "portfolio/…") tidak bisa dipilih (25 Nov 2026: 134 file).
// Halaman Media sendiri tetap per halaman ("Load More"); loadMedia() menandai daftarnya belum lengkap.
let _mediaLengkap = false;
async function _muatSemuaMedia() {
  if (_mediaLengkap) return;
  let semua = [], cursor = null, n = 0;
  do {
    const data = await api('GET', `/media/list${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    semua = semua.concat(data?.files || []);
    cursor = data?.truncated ? data.cursor : null;
  } while (cursor && ++n < 50);
  _mediaFiles = semua;
  _mediaCursor = null;
  _mediaLengkap = true;
}
const BULAN_ID = ['','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const BULAN_FULL = ['','Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

async function loadMedia(reset = true) {
  if (reset) { _mediaFiles = []; _mediaCursor = null; _mediaLengkap = false; }
  const folder = document.getElementById('media-folder-filter')?.value || '';
  const qs = folder ? `?folder=${folder}` : '';
  const grid = document.getElementById('media-grid');
  if (reset) grid.innerHTML = '<div class="cms-note">Memuat...</div>';
  try {
    const data = await api('GET', `/media/list${qs}`);
    _mediaFiles = reset ? (data.files || []) : [..._mediaFiles, ...(data.files || [])];
    _mediaCursor = data.cursor || null;
    rMediaGrid();
    document.getElementById('media-load-more').style.display = data.truncated ? 'block' : 'none';
  } catch { grid.innerHTML = '<div class="cms-note-danger">Gagal memuat media</div>'; }
}

async function loadMoreMedia() {
  if (!_mediaCursor) return;
  const folder = document.getElementById('media-folder-filter')?.value || '';
  const qs = `?cursor=${_mediaCursor}${folder ? '&folder=' + folder : ''}`;
  try {
    const data = await api('GET', `/media/list${qs}`);
    _mediaFiles = [..._mediaFiles, ...(data.files || [])];
    _mediaCursor = data.cursor || null;
    rMediaGrid();
    document.getElementById('media-load-more').style.display = data.truncated ? 'block' : 'none';
  } catch { }
}

function fmtBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / (1024 * 1024)).toFixed(1) + ' MB';
}

let _mediaPreviewIdx = 0;

function _mediaThumbHtml(f, idx, isPicker) {
  const isVid = isVideoFile(f.url);
  const media = isVid
    ? `<video src="${f.url}" muted playsinline preload="metadata" onloadedmetadata="this.currentTime=0.5" onerror="this.parentElement.style.background='var(--bg2)';this.style.display='none'"></video>`
    : `<img src="${f.url}" loading="lazy" onerror="this.parentElement.style.background='var(--bg2)';this.style.display='none'" />`;
  let badge = '';
  if (isVid) {
    badge = `<span class="tag tg-purple media-thumb-tag">VIDEO</span>`;
  } else if (f._isOcrMatch) {
    badge = `<span class="tag tg-green media-thumb-tag" title="Cocok dari teks gambar (OCR)">OCR MATCH</span>`;
  }
  const clickFn = isPicker ? `_mediaPick('${f.url}')` : `openMediaPreview(${idx})`;
  const filename = f.key.split('/').pop();
  const actions = isPicker ? '' : `
    <div class="media-thumb-actions" onclick="event.stopPropagation()">
      <button class="media-thumb-act-btn" onclick="copyMediaUrl('${f.url}')" title="Copy URL">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
      </button>
      <button class="media-thumb-act-btn" onclick="openMediaPreview(${idx})" title="Preview">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
      </button>
      <button class="media-thumb-act-btn act-del" onclick="deleteMedia('${f.key}','${f.url}')" title="Hapus">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
      </button>
    </div>`;
  return `<div class="media-thumb" onclick="${clickFn}">
    ${media}${badge}
    <div class="media-thumb-overlay">
      <div class="media-thumb-name">${filename}</div>
      <div class="cms-media-meta">${fmtBytes(f.size)}</div>
      ${actions}
    </div>
  </div>`;
}

function rMediaGrid(targetEl, onPickFn) {
  const grid = targetEl || document.getElementById('media-grid');
  if (!_mediaFiles.length) {
    grid.innerHTML = '<div class="empty cms-grid-full"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><div class="empty-txt">Belum ada file di library media</div></div>';
    if (!targetEl) rMediaScrubber([]);
    return;
  }
  // Picker mode: flat grid, no grouping
  if (targetEl) {
    grid.innerHTML = _mediaFiles.map((f, i) => _mediaThumbHtml(f, i, true)).join('');
    return;
  }
  // Main grid: filter + group by month (match name OR ocr_text)
  const q = _mediaQ;
  const indexed = _mediaFiles.map((f, gi) => ({ ...f, gi }));
  const filtered = q ? indexed.filter(f => {
    const fn = f.key.split('/').pop().toLowerCase();
    const ocr = (f.ocr_text || '').toLowerCase();
    const fnMatch = fn.includes(q);
    const ocrMatch = ocr.includes(q);
    f._isOcrMatch = !fnMatch && ocrMatch;
    return fnMatch || ocrMatch;
  }) : indexed;
  if (!filtered.length) {
    grid.innerHTML = '<div class="empty cms-grid-full"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><div class="empty-txt">Tidak ada file yang cocok dengan pencarian</div></div>';
    rMediaScrubber([]);
    return;
  }
  // Build groups (Sorted newest month first)
  const groups = [], groupMap = {};
  for (const f of filtered) {
    const d = f.uploaded ? new Date(f.uploaded) : null;
    const ym = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '0000-00';
    if (!groupMap[ym]) {
      const mo = d ? d.getMonth() + 1 : 0;
      groupMap[ym] = { ym, label: d ? `${BULAN_FULL[mo]} ${d.getFullYear()}` : 'Lainnya', shortLabel: d ? BULAN_ID[mo] : '?', isJan: mo === 1, files: [] };
      groups.push(groupMap[ym]);
    }
    groupMap[ym].files.push(f);
  }
  groups.sort((a, b) => b.ym.localeCompare(a.ym));
  let html = '';
  for (const g of groups) {
    html += `<div class="media-date-header" id="media-group-${g.ym}" data-media-group="${g.ym}">${g.label} <span class="cms-label-note">(${g.files.length})</span></div>`;
    html += g.files.map(f => _mediaThumbHtml(f, f.gi, false)).join('');
  }
  grid.innerHTML = html;
  rMediaScrubber(groups);
  setTimeout(_mediaUpdateScrubberLine, 80);
}

async function reindexMediaOcr() {
  try {
    toast('Memulai proses ekstraksi OCR gambar lama...');
    const data = await api('POST', '/media/reindex-ocr');
    toast(data.message || 'Proses OCR media lama berjalan di background');
    setTimeout(loadMedia, 3000);
  } catch (e) {
    toast('Gagal reindex OCR: ' + (e.message || 'Error'), 'error');
  }
}

function setMediaQ(val) {
  _mediaQ = val.trim().toLowerCase();
  clearTimeout(_mediaSearchTimer);
  _mediaSearchTimer = setTimeout(rMediaGrid, 200);
}

function rMediaScrubber(groups) {
  const el = document.getElementById('media-scrubber');
  if (!el) return;
  if (!groups || groups.length < 2) { el.classList.remove('visible'); el.innerHTML = ''; return; }
  const total = groups.reduce((s, g) => s + g.files.length, 0);
  el.innerHTML = groups.map(g => {
    const pct = g.files.length / total;
    const showLabel = g.isJan || groups.length <= 6 || pct > 0.1;
    const labelText = g.isJan ? g.ym.split('-')[0] : g.shortLabel;
    return `<div class="mscr-seg" data-ym="${g.ym}" onclick="mediaScrollToGroup('${g.ym}')" title="${g.label} · ${g.files.length} file" style="flex:${g.files.length}">
      ${showLabel ? `<span class="mscr-label">${labelText}</span>` : ''}
      <div class="mscr-dot"></div>
    </div>`;
  }).join('') + '<div class="mscr-line" id="mscr-line"></div>';
  el.classList.add('visible');
  _mediaUpdateScrubberLine();
}

function mediaScrollToGroup(ym) {
  const h = document.getElementById('media-group-' + ym);
  if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function _mediaUpdateScrubberLine() {
  const el = document.getElementById('media-scrubber');
  if (!el || !el.classList.contains('visible')) return;
  const headers = document.querySelectorAll('[data-media-group]');
  let activeYm = null;
  for (const h of headers) {
    if (h.getBoundingClientRect().top <= 80) activeYm = h.dataset.mediaGroup;
  }
  if (!activeYm) { const first = el.querySelector('.mscr-seg'); activeYm = first?.dataset.ym; }
  const seg = activeYm ? el.querySelector(`.mscr-seg[data-ym="${activeYm}"]`) : null;
  const line = document.getElementById('mscr-line');
  if (!seg || !line) return;
  const elRect = el.getBoundingClientRect();
  const segRect = seg.getBoundingClientRect();
  line.style.top = (segRect.top - elRect.top + segRect.height / 2 - 1) + 'px';
}

function openMediaPreview(idx) {
  _mediaPreviewIdx = idx;
  _renderMediaPreview();
  oModal('mo-media-preview');
}

function _renderMediaPreview() {
  const f = _mediaFiles[_mediaPreviewIdx];
  if (!f) return;
  const isVid = isVideoFile(f.url);
  const mpMedia = document.getElementById('mp-media');
  if (isVid) {
    mpMedia.innerHTML = `<video src="${f.url}" controls autoplay playsinline class="cms-mp-img"></video>`;
  } else {
    mpMedia.innerHTML = `<img src="${f.url}" class="cms-mp-video" />`;
  }
  const name = f.key.split('/').pop();
  document.getElementById('mp-name').textContent = name;
  document.getElementById('mp-meta').textContent = `${fmtBytes(f.size)} · ${f.key.split('/')[0] || 'uploads'}`;
  document.getElementById('mp-counter').textContent = `${_mediaPreviewIdx + 1} / ${_mediaFiles.length}`;
  document.getElementById('mp-prev').style.display = _mediaPreviewIdx > 0 ? 'flex' : 'none';
  document.getElementById('mp-next').style.display = _mediaPreviewIdx < _mediaFiles.length - 1 ? 'flex' : 'none';
}

function mediaPreviewNav(dir) {
  const next = _mediaPreviewIdx + dir;
  if (next < 0 || next >= _mediaFiles.length) return;
  // Stop video jika ada
  const vid = document.querySelector('#mp-media video');
  if (vid) { vid.pause(); vid.src = ''; }
  _mediaPreviewIdx = next;
  _renderMediaPreview();
}

async function mediaPreviewCopy() {
  const f = _mediaFiles[_mediaPreviewIdx];
  if (!f) return;
  try { await navigator.clipboard.writeText(f.url); toast('URL disalin ke clipboard'); }
  catch { toast('Gagal copy URL', 'error'); }
}

function mediaPreviewDelete() {
  const f = _mediaFiles[_mediaPreviewIdx];
  if (!f) return;
  showConfirm('Hapus file ini?', _mediaDeleteMsg(f.key, 'File akan dihapus dari R2 secara permanen.'), async () => {
    await deleteMediaUrls([f.url]); // CMS: gagal → toast, daftar tidak diubah
    _mediaFiles = _mediaFiles.filter((_, i) => i !== _mediaPreviewIdx);
    if (!_mediaFiles.length) { cModal('mo-media-preview'); rMediaGrid(); return; }
    if (_mediaPreviewIdx >= _mediaFiles.length) _mediaPreviewIdx = _mediaFiles.length - 1;
    _renderMediaPreview();
    rMediaGrid();
    toast('File dihapus');
  });
}

// Keyboard nav untuk media preview (arrow keys)
document.addEventListener('keydown', e => {
  if (!document.getElementById('mo-media-preview')?.classList.contains('on')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); mediaPreviewNav(-1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); mediaPreviewNav(1); }
});

// Scrubber line update on scroll
// CMS: halaman menggulir di window, bukan di kontainer .content seperti ERP.
window.addEventListener('scroll', _mediaUpdateScrubberLine, { passive: true });

async function copyMediaUrl(url) {
  try { await navigator.clipboard.writeText(url); toast('URL disalin ke clipboard'); }
  catch { toast('Gagal copy — ' + url, true); }
}

// CMS: bucket media dipakai bersama ERP (foto produk, dll). File di luar
// folder konten diberi peringatan sebelum dihapus.
const CONTENT_FOLDERS = ['portfolio', 'articles', 'uploads', 'brand-logos'];
function _mediaDeleteMsg(key, base) {
  const folder = String(key || '').split('/')[0];
  if (!folder || CONTENT_FOLDERS.includes(folder)) return base;
  return `${base} PERHATIAN: file ini ada di folder "${folder}", bukan folder konten — kemungkinan dipakai ERP (mis. foto produk). Pastikan tidak dipakai lagi.`;
}

async function deleteMedia(key, url) {
  showConfirm('Hapus file?', _mediaDeleteMsg(key, 'File akan dihapus dari R2 permanen.'), async () => {
    await deleteMediaUrls([url]); // CMS: gagal → toast, daftar tidak diubah
    _mediaFiles = _mediaFiles.filter(f => f.key !== key);
    rMediaGrid();
    toast('File dihapus');
  });
}

async function uploadToLibrary() {
  const rawFiles = Array.from(document.getElementById('media-upload-file').files);
  if (!rawFiles.length) return;
  let uploaded = 0;
  for (const raw of rawFiles) {
    try {
      let file;
      if (isVideoType(raw)) {
        file = await compressVideo(raw); // validasi ukuran, return as-is
      } else {
        _showUploadProgress(`Kompress gambar ${raw.name}...`, -1);
        file = await compressImage(raw);
        _hideUploadProgress();
      }
      const mb = (file.size / 1024 / 1024).toFixed(1);
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', document.getElementById('media-folder-filter')?.value || 'uploads');
      const { ok: resOk, data } = await uploadWithProgress(
        WORKER_URL + '/media/upload', fd,
        pct => _showUploadProgress(`Upload ${file.name} (${mb} MB)… ${pct}%`, pct)
      );
      _hideUploadProgress();
      if (!resOk) throw new Error(data.error || 'Upload gagal');
      _mediaFiles.unshift({ key: data.key, url: data.url, size: file.size, uploaded: new Date().toISOString() });
      uploaded++;
    } catch (e) {
      _hideUploadProgress();
      toast(`Gagal: ${raw.name} — ${e.message}`, true);
    }
  }
  document.getElementById('media-upload-file').value = '';
  rMediaGrid();
  if (uploaded) toast(`${uploaded} file berhasil diupload`);
}

// ── Media Picker (untuk portfolio & artikel modal) ──
async function openMediaPicker(target) {
  _mediaPickerTarget = target;
  try { await _muatSemuaMedia(); } catch { }
  const grid = document.getElementById('media-picker-grid');
  if (!_mediaFiles.length) { grid.innerHTML = '<div class="cms-note-pad">Belum ada file di library</div>'; }
  else rMediaGrid(grid, true);
  oModal('mo-media-picker-cms');
}

function _mediaPick(url) {
  if (_mediaPickerTarget === 'portfolio') {
    _pfFotos.push({ type: 'url', url, preview: url });
    rPortfolioFotoList();
  } else if (_mediaPickerTarget === 'article-cover') {
    _setArticleCover(url);
  } else if (_mediaPickerTarget === 'hero-video') {
    const inp = document.getElementById('s-hero-video');
    if (inp) { inp.value = url; svSiteMedia(); }
  } else if (_mediaPickerTarget === 'hero-video-mobile') {
    const inp = document.getElementById('s-hero-video-mobile');
    if (inp) { inp.value = url; svSiteMediaMobile(); }
  } else if (_mediaPickerTarget === 'hero-poster') {
    const inp = document.getElementById('s-hero-poster');
    if (inp) { inp.value = url; svHeroPoster(); }
  }
  cModal('mo-media-picker-cms');
  toast('Dipilih');
}

// ── Portfolio Library Side Panel ──
async function togglePortfolioLibrary() {
  const panel = document.getElementById('mo-portfolio-library');
  const btn = document.getElementById('btn-portfolio-library');
  const isOpen = panel.style.display !== 'none';
  if (isOpen) {
    panel.style.display = 'none';
    btn.classList.remove('btn-primary');
    return;
  }
  try { await _muatSemuaMedia(); } catch { }
  rPortfolioLibraryGrid();
  panel.classList.remove('lib-enter');
  void panel.offsetWidth; // reflow biar animasi re-trigger
  panel.style.display = 'flex';
  panel.classList.add('lib-enter');
  btn.classList.add('btn-primary');
}

function rPortfolioLibraryGrid() {
  const grid = document.getElementById('portfolio-library-grid');
  const empty = document.getElementById('portfolio-library-empty');
  if (!_mediaFiles.length) {
    grid.innerHTML = '';
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';
  grid.innerHTML = _mediaFiles.map(f => `
        <div onclick="pfLibPick('${f.url}')" title="${f.key}" class="cms-lib-tile">
<img src="${f.url}" loading="lazy" class="cms-cover-fill" onerror="this.parentElement.style.background='var(--bg2)';this.style.display='none'" />
        </div>`).join('');
}

function pfLibPick(url) {
  if (_pfFotos.some(f => f.url === url || f.preview === url)) {
    toast('Foto sudah ada di galeri', true); return;
  }
  _pfFotos.push({ type: 'url', url, preview: url });
  rPortfolioFotoList();
  toast('Foto ditambahkan');
}

// ── Article Library ──
// Overlay terpisah yang menumpuk di atas modal artikel (oModal menaikkan
// z-index tiap kali dibuka), bukan panel bersebelahan — modal artikel
// sekarang 1080px, tidak muat berdampingan.
async function toggleArticleLibrary() {
  const panel = document.getElementById('mo-article-library');
  if (panel.classList.contains('on')) { cModal('mo-article-library'); return; }
  try { await _muatSemuaMedia(); } catch { }
  rArticleLibraryGrid();
  oModal('mo-article-library');
}

function rArticleLibraryGrid() {
  const grid = document.getElementById('article-library-grid');
  const empty = document.getElementById('article-library-empty');
  if (!_mediaFiles.length) {
    grid.innerHTML = '';
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';
  grid.innerHTML = _mediaFiles.map(f => `
        <div onclick="artLibPick('${f.url}')" title="${f.key}" class="cms-lib-tile">
<img src="${f.url}" loading="lazy" class="cms-cover-fill" onerror="this.parentElement.style.background='var(--bg2)';this.style.display='none'" />
        </div>`).join('');
}

function artLibPick(url) {
  _setArticleCover(url);
  cModal('mo-article-library');
  toast('Foto cover dipilih');
}
