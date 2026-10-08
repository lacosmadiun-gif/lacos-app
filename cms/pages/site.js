// Halaman Situs: port dari frontend/modules/pages/hero-media-settings.js,
// pages/brand-logos.js, dan picker hero di pages/media-tabs.js.
// Perbedaan dari ERP diberi komentar "CMS:".

// CMS: pengganti objek `cfg` global ERP — hanya kunci yang dipakai di sini.
const SITE = {};

function loadSitePage() {
  _loadHeroVideoSetting();
  loadBrandLogos();
}

// CMS: di ERP picker hero memanggil loadMedia() tanpa await, sehingga daftar
// kosong saat library belum pernah dibuka. Di sini daftar dimuat dulu.
async function _ensureMediaFiles() {
  if (_mediaFiles.length) return;
  try {
    const data = await api('GET', '/media/list');
    _mediaFiles = data?.files || [];
  } catch { }
}

async function _openHeroPicker(target, wantVideo, emptyMsg) {
  _mediaPickerTarget = target;
  await _ensureMediaFiles();
  const grid = document.getElementById('media-picker-grid');
  const files = _mediaFiles.filter(f => isVideoFile(f.url) === wantVideo);
  if (!files.length) {
    grid.innerHTML = `<div style="font-size:12px;color:var(--text3);padding:20px;text-align:center">${emptyMsg}</div>`;
  } else {
    const prev = _mediaFiles;
    _mediaFiles = files;
    rMediaGrid(grid, true);
    _mediaFiles = prev;
  }
  oModal('mo-media-picker-cms');
}

function openHeroPosterPicker() {
  return _openHeroPicker('hero-poster', false, 'Belum ada gambar di library.');
}
function openHeroVideoMobilePicker() {
  return _openHeroPicker('hero-video-mobile', true, 'Belum ada video di library.<br>Upload video mp4/webm dulu.');
}
function openHeroVideoPicker() {
  return _openHeroPicker('hero-video', true, 'Belum ada video di library.<br>Upload video mp4/webm dulu.');
}

async function _loadHeroVideoSetting() {
  try {
    const s = await api('GET', '/settings');
    const url = s?.hero_video_url || '';
    const urlM = s?.hero_video_mobile_url || '';
    SITE.hero_video_url = url;
    SITE.hero_video_mobile_url = urlM;
    const inp = document.getElementById('s-hero-video');
    if (inp) { inp.value = url; _updateHeroVideoPreview(url); }
    const inpM = document.getElementById('s-hero-video-mobile');
    if (inpM) { inpM.value = urlM; _updateHeroVideoMobilePreview(urlM); }
    const urlP = s?.hero_poster_url || '';
    SITE.hero_poster_url = urlP;
    const inpP = document.getElementById('s-hero-poster');
    if (inpP) { inpP.value = urlP; _updateHeroPosterPreview(urlP); }
  } catch { }
}

function _updateHeroVideoPreview(url) {
  const wrap = document.getElementById('s-hero-video-preview');
  const vid  = document.getElementById('s-hero-video-el');
  if (!wrap || !vid) return;
  if (url && isVideoFile(url)) { vid.src = url; wrap.style.display = 'block'; }
  else { wrap.style.display = 'none'; vid.src = ''; }
}

function _updateHeroVideoMobilePreview(url) {
  const wrap = document.getElementById('s-hero-video-mobile-preview');
  const vid  = document.getElementById('s-hero-video-mobile-el');
  if (!wrap || !vid) return;
  if (url && isVideoFile(url)) { vid.src = url; wrap.style.display = 'block'; }
  else { wrap.style.display = 'none'; vid.src = ''; }
}

let _svSiteMediaT = null;
function svSiteMedia() {
  clearTimeout(_svSiteMediaT);
  _svSiteMediaT = setTimeout(async () => {
    const url = document.getElementById('s-hero-video')?.value.trim() || null;
    _updateHeroVideoPreview(url || '');
    try {
      await api('PUT', '/settings', { hero_video_url: url });
      SITE.hero_video_url = url;
      toast('Hero video disimpan');
    } catch { toast('Gagal simpan', 'danger'); }
  }, 800);
}

let _svSiteMediaMobileT = null;
function svSiteMediaMobile() {
  clearTimeout(_svSiteMediaMobileT);
  _svSiteMediaMobileT = setTimeout(async () => {
    const url = document.getElementById('s-hero-video-mobile')?.value.trim() || null;
    _updateHeroVideoMobilePreview(url || '');
    try {
      await api('PUT', '/settings', { hero_video_mobile_url: url });
      SITE.hero_video_mobile_url = url;
      toast('Hero video mobile disimpan');
    } catch { toast('Gagal simpan', 'danger'); }
  }, 800);
}

function _updateHeroPosterPreview(url) {
  const wrap = document.getElementById('s-hero-poster-preview');
  const img  = document.getElementById('s-hero-poster-el');
  if (!wrap || !img) return;
  if (url) { img.src = url; wrap.style.display = 'block'; }
  else { wrap.style.display = 'none'; img.src = ''; }
}

let _svHeroPosterT = null;
function svHeroPoster() {
  clearTimeout(_svHeroPosterT);
  _svHeroPosterT = setTimeout(async () => {
    const url = document.getElementById('s-hero-poster')?.value.trim() || null;
    _updateHeroPosterPreview(url || '');
    try {
      await api('PUT', '/settings', { hero_poster_url: url });
      SITE.hero_poster_url = url;
      toast('Hero poster disimpan');
    } catch { toast('Gagal simpan', 'danger'); }
  }, 800);
}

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
      const res = await fetch(WORKER_URL + '/media/upload', {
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
