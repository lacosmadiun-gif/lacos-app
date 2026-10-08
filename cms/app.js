/* Lacos CMS — runtime bersama.
 *
 * Modul halaman (pages/*.js) adalah port dari ERP (frontend/modules/pages/*)
 * dan memanggil global yang sama seperti di ERP: api(), WORKER_URL,
 * authHeaders(), toast(), oModal()/cModal(), showConfirm(), esc(),
 * escapeHtml(). Signature-nya sengaja dipertahankan supaya kode port bisa
 * dibandingkan baris demi baris dengan aslinya.
 */

// ── API & AUTH ──
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
// Di localhost, ?api=prod memakai API produksi. Dari http://localhost ke
// api.lacosindonesia.com itu lintas situs, cookie SameSite=Lax tidak ikut,
// jadi mode ini memaksa jalur Bearer.
const DEV_PROD_API = IS_LOCAL && new URLSearchParams(location.search).get('api') === 'prod';
const WORKER_URL = IS_LOCAL && !DEV_PROD_API ? 'http://localhost:8787' : 'https://api.lacosindonesia.com';

// Sama dengan ERP (app-runtime.js): Safari macOS memakai token Bearer karena
// cookie lintas subdomain tidak selalu terkirim.
const SAFARI_AUTH_FALLBACK = (() => {
  const ua = navigator.userAgent || '';
  const vendor = navigator.vendor || '';
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua) && /Apple/i.test(vendor);
  const isMac = /Macintosh|Mac OS X/i.test(ua) || /Mac/i.test(navigator.platform || '');
  return DEV_PROD_API || (isSafari && isMac && !IS_LOCAL);
})();
const AUTH_ACCESS_KEY = 'lacos.auth.accessToken';
const AUTH_REFRESH_KEY = 'lacos.auth.refreshToken';
const REFRESH_EVERY_MS = 7 * 60 * 60 * 1000; // token akses 8 jam → refresh di jam ke-7

let _refreshPromise = null, _refreshTimer = null;
let _user = null, _userPermissions = [];

function authStoreGet(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
function authStoreSet(key, value) { try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch { } }
function authSessionGet(key) { try { return sessionStorage.getItem(key) || ''; } catch { return ''; } }
function authSessionSet(key, value) { try { value ? sessionStorage.setItem(key, value) : sessionStorage.removeItem(key); } catch { } }

function saveBearerAuth(data = {}) {
  if (!SAFARI_AUTH_FALLBACK) return;
  if (data.accessToken) authSessionSet(AUTH_ACCESS_KEY, data.accessToken);
  if (data.refreshToken) authStoreSet(AUTH_REFRESH_KEY, data.refreshToken);
}
function clearBearerAuth() {
  authSessionSet(AUTH_ACCESS_KEY, '');
  authStoreSet(AUTH_REFRESH_KEY, '');
}
function authHeaders(extra = {}, opts = {}) {
  const headers = { ...extra };
  if (!SAFARI_AUTH_FALLBACK) return headers;
  const accessToken = authSessionGet(AUTH_ACCESS_KEY);
  const refreshToken = authStoreGet(AUTH_REFRESH_KEY);
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.fallback) headers['X-Lacos-Auth-Fallback'] = 'bearer';
  if (opts.refresh && refreshToken) headers['X-Lacos-Refresh-Token'] = refreshToken;
  return headers;
}

async function doRefresh() {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = (async () => {
    try {
      if (SAFARI_AUTH_FALLBACK && !authStoreGet(AUTH_REFRESH_KEY)) return 'expired';
      const res = await fetch(WORKER_URL + '/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders({}, { fallback: true, refresh: true }),
      });
      if (res.status === 401 || res.status === 403) { clearBearerAuth(); return 'expired'; }
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        saveBearerAuth(data);
        // Refresh membaca ulang role & izin dari database — pakai hasilnya.
        if (data.email) applyUser({ ..._user, ...data });
        return 'ok';
      }
      return 'error';
    } catch {
      return 'error'; // gangguan jaringan — jangan keluarkan user
    } finally {
      _refreshPromise = null;
    }
  })();
  return _refreshPromise;
}

function startRefreshTimer() {
  clearTimeout(_refreshTimer);
  _refreshTimer = setTimeout(async () => {
    const result = await doRefresh();
    if (result === 'expired') showLogin();
    else startRefreshTimer();
  }, REFRESH_EVERY_MS);
}

// Signature sama dengan ERP: api('GET', '/path') / api('PUT', '/path', body).
// Gagal → toast + lempar Error. Sesi habis → layar login + null.
async function api(method, path, body = null) {
  try {
    const opts = { method, credentials: 'include' };
    if (body) {
      opts.headers = authHeaders({ 'Content-Type': 'application/json' });
      opts.body = JSON.stringify(body);
    } else {
      opts.headers = authHeaders();
    }
    let res = await fetch(WORKER_URL + path, opts);
    if (res.status === 401) {
      const refreshed = await doRefresh();
      if (refreshed === 'expired') { showLogin(); return null; }
      opts.headers = body ? authHeaders({ 'Content-Type': 'application/json' }) : authHeaders();
      res = await fetch(WORKER_URL + path, opts);
      if (res.status === 401) { showLogin(); return null; }
    }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.error || `Error ${res.status}`);
    }
    return await res.json();
  } catch (e) {
    toast(e.message === 'Failed to fetch' ? 'API tidak dapat dijangkau. Periksa koneksi.' : e.message, 'error');
    throw e;
  }
}

// Hapus file R2 lewat /media/delete. ERP memanggil fetch langsung tanpa
// memeriksa status; di sini kegagalan dilempar supaya UI tidak mengklaim
// file sudah terhapus padahal belum.
async function deleteMediaUrls(urls) {
  const res = await fetch(WORKER_URL + '/media/delete', {
    method: 'POST', credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ urls }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || `Gagal menghapus file (${res.status})`);
  }
  return res.json().catch(() => ({}));
}

// ── IZIN ──
// Subset CHILD_IMPLIES_PARENT dari ERP (frontend/modules/core/app-runtime.js)
// yang berujung di 'marketing'. Gerbang CMS = hasPermission('marketing'),
// sama dengan PAGE_PERM_MAP ERP untuk portfolio/blog/media.
const CHILD_IMPLIES_PARENT = {
  'marketing:view': 'marketing',
  'marketing:see_budget': 'marketing:view',
  'marketing:leads_manage': 'marketing:view',
  'marketing:leads_assign': 'marketing:leads_manage',
  'marketing:leads_export': 'marketing:leads_manage',
  'marketing:campaign_manage': 'marketing:view',
  'marketing:vouchers': 'marketing:campaign_manage',
  'portfolio': 'marketing',
  'portfolio:view': 'marketing',
  'portfolio:manage': 'portfolio:view',
  'blog': 'marketing',
  'blog:view': 'marketing',
  'blog:manage': 'blog:view',
  'media': 'marketing',
  'media:view': 'marketing',
  'media:upload': 'media:view',
  'leads': 'marketing',
  'leads:view': 'marketing',
};

function hasPermission(perm) {
  if (!Array.isArray(_userPermissions)) return false;
  if (_userPermissions.includes('all')) return true;
  if (_userPermissions.includes(perm)) return true;
  if (!perm.includes(':')) {
    const hasChild = _userPermissions.some(p => p.startsWith(perm + ':') || CHILD_IMPLIES_PARENT[p] === perm);
    if (hasChild) return true;
  }
  let curr = perm;
  while (curr) {
    const parent = CHILD_IMPLIES_PARENT[curr];
    if (parent) {
      if (_userPermissions.includes(parent)) return true;
      curr = parent;
    } else {
      if (curr.includes(':') && _userPermissions.includes(curr.split(':')[0])) return true;
      break;
    }
  }
  return false;
}

// Izin default per role — sama dengan _DEFAULT_PERMISSIONS ERP. Tak satu pun
// role non-admin mendapat 'marketing' tanpa izin eksplisit.
const DEFAULT_PERMISSIONS = { admin: ['all'] };

// Blok akun di kaki sidebar (pola sama dengan ERP & CRM): inisial, nama, peran.
const ROLE_LABELS = { admin: 'Admin', owner: 'Owner', cs: 'CS', marketing: 'Marketing', design: 'Desain', production: 'Produksi', finance: 'Keuangan' };
function applyUser(data) {
  _user = data;
  _userPermissions = data.permissions || DEFAULT_PERMISSIONS[data.role] || [];
  const name = data.nama || data.email || '';
  const el = document.getElementById('cms-user');
  if (el) el.textContent = name;
  const role = document.getElementById('cms-role');
  if (role) role.textContent = ROLE_LABELS[data.role] || (data.role ? String(data.role).replace(/_/g, ' ') : '');
  const av = document.getElementById('cms-avatar');
  if (av) av.textContent = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
}

// Ponsel: menu samping jadi laci yang dibuka dari tombol di topbar. Desktop: selalu tampil.
function setNav(open) {
  if (document.body.classList.contains('cms-nav-open') === open) return;
  document.body.classList.toggle('cms-nav-open', open);
  document.getElementById('cms-nav-toggle').setAttribute('aria-expanded', String(open));
  document.getElementById('cms-nav-backdrop').hidden = !open;
  if (open) (document.querySelector('#cms-side .cms-nav-item.on') || document.querySelector('#cms-side .cms-nav-item'))?.focus();
}

// ── UTIL ──
const esc = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
// ERP punya dua helper dengan perilaku sama; blog.js memakai nama ini.
const escapeHtml = (s) => esc(s).replace(/'/g, '&#39;');

// ERP: toast(msg, type) dengan type 'success' | 'error' | 'warn' | 'info'.
// Banyak pemanggil lama mengirim `true` atau 'danger' untuk error.
function toast(msg, type = 'success') {
  if (type === true || type === 'danger') type = 'error';
  const c = document.getElementById('toast');
  if (!c) return;
  const el = document.createElement('div');
  el.className = `toast-item ${type}`;
  const icons = {
    success: '<path d="M20 6 9 17l-5-5"/>',
    error: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  };
  el.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${icons[type] || icons.info}</svg>`;
  // Pesan sering berasal dari server — pasang sebagai teks, bukan HTML.
  const textEl = document.createElement('span');
  textEl.textContent = msg == null ? '' : String(msg);
  el.appendChild(textEl);
  c.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'all .3s';
    setTimeout(() => el.remove(), 300);
  }, type === 'error' ? 4500 : 2500);
}

// ── MODAL ──
const MODAL_BASE_Z = 20000;
let _modalZ = MODAL_BASE_Z;
function oModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('on');
  el.style.zIndex = String(++_modalZ);
  document.body.classList.add('cms-modal-open');
}
function cModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('on');
  if (!document.querySelector('.overlay.on')) {
    _modalZ = MODAL_BASE_Z;
    document.body.classList.remove('cms-modal-open');
  }
  // Video di pratinjau tetap berbunyi kalau hanya disembunyikan.
  if (id === 'mo-media-preview') document.querySelectorAll('#mp-media video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
}

function showConfirm(title, msg, onOk, okLabel = 'Hapus', onCancel) {
  document.getElementById('conf-title').textContent = title;
  document.getElementById('conf-msg').textContent = msg;
  const btn = document.getElementById('conf-ok-btn');
  btn.textContent = okLabel;
  btn.onclick = async () => {
    cModal('mo-confirm');
    try { await onOk(); }
    catch (e) { if (e && e.message) toast(e.message, 'error'); }
  };
  const cancelBtn = document.querySelector('#mo-confirm .btn-ghost');
  if (cancelBtn) cancelBtn.onclick = () => { cModal('mo-confirm'); if (onCancel) onCancel(); };
  oModal('mo-confirm');
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = [...document.querySelectorAll('.overlay.on')].sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0))[0];
  if (!open) return;
  if (open.id === 'mo-article') { closeArticleModal(); return; }
  cModal(open.id);
});

// ── TEMA ──
function updateThemeUI() {
  const light = document.body.classList.contains('light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#ffffff' : '#0e0e12');
  document.getElementById('theme-icon-sun').style.display = light ? 'none' : 'block';
  document.getElementById('theme-icon-moon').style.display = light ? 'block' : 'none';
  const label = light ? 'Gunakan tema gelap' : 'Gunakan tema terang';
  const btn = document.getElementById('theme-toggle');
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

// ── ROUTER ──
const ROUTES = {
  portofolio: { page: 'page-portfolio', label: 'Portofolio', load: () => loadPortfolio() },
  artikel: { page: 'page-blog', label: 'Artikel', load: () => loadBlog() },
  media: { page: 'page-media', label: 'Media', load: () => loadMedia() },
  situs: { page: 'page-site', label: 'Situs', load: () => loadSitePage() },
};
let _route = null;

function routeFromHash() {
  const key = (location.hash || '').replace(/^#\/?/, '');
  return ROUTES[key] ? key : 'portofolio';
}

function showRoute(key) {
  const r = ROUTES[key];
  _route = key;
  document.querySelectorAll('.cms-page').forEach(p => { p.hidden = p.id !== r.page; });
  document.querySelectorAll('.cms-nav-item').forEach(a => {
    const on = a.dataset.route === key;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.getElementById('cms-crumb').textContent = r.label.toUpperCase();
  document.getElementById('cms-title').textContent = r.label;
  document.title = `${r.label} | CMS Lacos`;
  if (key !== 'media') document.getElementById('media-scrubber')?.classList.remove('visible');
  window.scrollTo(0, 0);
  Promise.resolve().then(r.load).catch(() => { });
}

window.addEventListener('hashchange', () => { if (_user && hasPermission('marketing')) showRoute(routeFromHash()); });

// ── LAYAR ──
function _screen(id) {
  ['cms-boot', 'cms-login', 'cms-noperm', 'cms-app'].forEach(s => {
    const el = document.getElementById(s);
    if (el) el.hidden = s !== id;
  });
}

function showLogin() {
  clearTimeout(_refreshTimer);
  document.querySelectorAll('.overlay.on').forEach(o => cModal(o.id));
  _screen('cms-login');
  setTimeout(() => document.getElementById('l-email')?.focus(), 50);
}

function enterApp() {
  if (!hasPermission('marketing')) {
    document.getElementById('cms-noperm-user').textContent = `Masuk sebagai ${_user.nama || _user.email}${_user.role ? ' · ' + _user.role : ''}`;
    _screen('cms-noperm');
    return;
  }
  _screen('cms-app');
  startRefreshTimer();
  showRoute(routeFromHash());
}

async function doLogin(ev) {
  ev?.preventDefault();
  const email = document.getElementById('l-email').value.trim();
  const pass = document.getElementById('l-pass').value;
  const errEl = document.getElementById('login-err');
  const btn = document.getElementById('l-btn');
  errEl.textContent = '';
  btn.disabled = true;
  btn.textContent = 'Masuk...';
  try {
    const res = await fetch(WORKER_URL + '/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }, { fallback: true }),
      body: JSON.stringify({ email, password: pass }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
      const menit = Math.max(1, Math.ceil((data.retryAfter || 300) / 60));
      throw new Error(`Terlalu banyak percobaan. Coba lagi dalam ${menit} menit.`);
    }
    if (!res.ok) throw new Error(data.error || 'Login gagal');
    saveBearerAuth(data);
    document.getElementById('l-pass').value = '';
    // Respons login tidak selalu memuat nama & izin lengkap — ambil dari /auth/me.
    const me = await fetch(WORKER_URL + '/auth/me', { credentials: 'include', headers: authHeaders() });
    applyUser(me.ok ? await me.json() : data);
    enterApp();
  } catch (e) {
    errEl.textContent = e.message === 'Failed to fetch' ? 'API tidak dapat dijangkau. Coba lagi nanti.' : e.message;
  }
  btn.disabled = false;
  btn.textContent = 'Masuk';
}

async function doLogout() {
  try {
    await fetch(WORKER_URL + '/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({}, { refresh: true }),
    });
  } catch { }
  clearBearerAuth();
  _user = null; _userPermissions = [];
  setNav(false);
  showLogin();
}

// Urutan sama dengan ERP: /auth/me → /auth/refresh → /auth/me → login.
async function boot() {
  const txt = document.getElementById('cms-boot-txt');
  try {
    const res = await fetch(WORKER_URL + '/auth/me', { credentials: 'include', headers: authHeaders() });
    if (res.ok) { applyUser(await res.json()); enterApp(); return; }
  } catch { }
  try {
    txt.textContent = 'Memperbarui sesi...';
    const refreshRes = await fetch(WORKER_URL + '/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({}, { fallback: true, refresh: true }),
    });
    if (refreshRes.ok) {
      saveBearerAuth(await refreshRes.clone().json().catch(() => ({})));
      const meRes = await fetch(WORKER_URL + '/auth/me', { credentials: 'include', headers: authHeaders() });
      if (meRes.ok) { applyUser(await meRes.json()); enterApp(); return; }
    }
  } catch { }
  showLogin();
}

document.addEventListener('DOMContentLoaded', () => {
  updateThemeUI();
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const light = document.body.classList.toggle('light');
    try { localStorage.setItem('theme', light ? 'light' : 'dark'); } catch { }
    updateThemeUI();
  });
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', e => {
    let saved = null;
    try { saved = localStorage.getItem('theme'); } catch { }
    if (!saved) { document.body.classList.toggle('light', e.matches); updateThemeUI(); }
  });
  document.getElementById('cms-login-form').addEventListener('submit', doLogin);
  document.getElementById('cms-nav-toggle').addEventListener('click', () => setNav(true));
  document.getElementById('cms-nav-close').addEventListener('click', () => { setNav(false); document.getElementById('cms-nav-toggle').focus(); });
  document.getElementById('cms-nav-backdrop').addEventListener('click', () => setNav(false));
  document.querySelectorAll('#cms-side .cms-nav-item[data-route]').forEach(a => a.addEventListener('click', () => setNav(false)));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('cms-nav-open')) { setNav(false); document.getElementById('cms-nav-toggle').focus(); }
  });
  window.matchMedia?.('(min-width: 760px)').addEventListener?.('change', () => setNav(false));
  boot();
});
