          // ── PERMISSION HELPERS ──
          function hasPermission(perm) {
            return _userPermissions.includes('all') || _userPermissions.includes(perm);
          }
          function isAdmin() { return _userPermissions.includes('all'); }

          // Default permissions fallback (untuk token lama)
          const _DEFAULT_PERMISSIONS = {
            admin: ['all'],
            cs: ['dashboard', 'penjualan', 'timeline', 'timeline_cs_actions', 'pelanggan', 'keuangan', 'produk', 'calc', 'katalog', 'settings', 'absensi', 'tasks'],
            design: ['dashboard', 'timeline', 'timeline_design_actions', 'produk', 'calc', 'tasks'],
            production: ['dashboard', 'timeline', 'timeline_production_actions', 'pengadaan', 'database', 'supplier', 'tasks'],
          };

          // ── UTILS ──
          const idr = (n) =>
            n == null ? '—' : 'Rp ' + Math.round(n).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
          const idrN = (n) =>
            n == null ? '—' : Math.round(n).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
          const idrK = (n) => {
            if (n == null) return '—';
            if (n >= 1_000_000_000) return `Rp ${(n / 1_000_000_000).toFixed(1).replace('.0','').replace('.',',')} M`;
            if (n >= 1_000_000) return `Rp ${(n / 1_000_000).toFixed(1).replace('.',',')} jt`;
            if (n >= 1_000) return `Rp ${(n / 1_000).toFixed(0)} rb`;
            return `Rp ${Math.round(n).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}`;
          };
          const esc = (s) =>
            String(s || '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;');
          function jp(h) {
            if (!h) return 0;
            const r = h / (1 - cfg.mg / 100);
            return cfg.pb <= 1 ? Math.ceil(r) : Math.ceil(r / cfg.pb) * cfg.pb;
          }
          const BADGE = {
            Akrilik: 'ba',
            Besi: 'bb',
            PVC: 'bp',
            Listrik: 'bl',
            Sticker: 'bs',
            Jasa: 'bj',
          };
          function getBadge(j) {
            return BADGE[j] || 'bg-default';
          }
          const JI = {
            Akrilik: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/></svg>`,
            Besi: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><path d="M5 12l-2-2m2 2-2 2M19 12l2-2m-2 2 2 2"/></svg>`,
            PVC: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>`,
            Listrik: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
            Sticker: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/></svg>`,
            Jasa: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/></svg>`,
          };
          function getJI(j) {
            return (
              JI[j] ||
              `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/></svg>`
            );
          }
          function setSaveDot(s) {
            document.getElementById('save-dot').className = 'save-dot ' + (s || '');
          }
          function toast(msg, type = 'success') {
            const c = document.getElementById('toast');
            const el = document.createElement('div');
            el.className = `toast-item ${type}`;
            const icons = {
              success: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><polyline points="20 6 9 17 4 12"/></svg>`,
              error:   `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
              warn:    `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
              info:    `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
            };
            const icon = icons[type] || icons.info;
            el.innerHTML = `${icon}<span>${msg}</span>`;
            c.appendChild(el);
            setTimeout(() => {
              el.style.opacity = '0';
              el.style.transition = 'all .3s';
              setTimeout(() => el.remove(), 300);
            }, 2500);
          }

          function copyToClipboard(text) {
            navigator.clipboard.writeText(text).then(() => {
              toast('Nomor disalin: ' + text);
            }).catch(() => {
              toast('Gagal menyalin', 'error');
            });
          }

          const SAFARI_AUTH_FALLBACK = (() => {
            const ua = navigator.userAgent || '';
            const vendor = navigator.vendor || '';
            const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua) && /Apple/i.test(vendor);
            const isMac = /Macintosh|Mac OS X/i.test(ua) || /Mac/i.test(navigator.platform || '');
            return isSafari && isMac && !['localhost', '127.0.0.1'].includes(location.hostname);
          })();
          const AUTH_ACCESS_KEY = 'lacos.auth.accessToken';
          const AUTH_REFRESH_KEY = 'lacos.auth.refreshToken';
          let _refreshPromise = null;
          let _loginCountdown = null;
          const RATELIMIT_EXPIRES_KEY = 'lacos.ratelimit.expires';

          // Notification state
          let _notifications = [];

          function setNotifications(items) {
            _notifications = Array.isArray(items) ? items : [];
            renderNotificationBadge();
          }
          function getUnreadCount() {
            return _notifications.filter(n => !n.read).length;
          }
          function renderNotificationBadge() {
            const badge = document.getElementById('tb-notif-badge');
            const count = getUnreadCount();
            if (!badge) return;
            badge.style.display = count > 0 ? '' : 'none';
            badge.textContent = count > 99 ? '99+' : String(count);
          }
          function escapeHtml(str) {
            return String(str || '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;');
          }
          function formatTime(iso) {
            if (!iso) return '';
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return '';
            const now = new Date();
            const diffMs = now - d;
            const diffMin = Math.floor(diffMs / 60000);
            if (diffMin < 1) return 'Baru saja';
            if (diffMin < 60) return `${diffMin} menit lalu`;
            const diffH = Math.floor(diffMin / 60);
            if (diffH < 24) return `${diffH} jam lalu`;
            const diffDay = Math.floor(diffH / 24);
            if (diffDay < 7) return `${diffDay} hari lalu`;
            return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
          }
          function getNotifLink(n) {
            if (!n || !n.ref_id) return '#';
            if (n.type === 'order') return `#timeline&id=${n.ref_id}`;
            return '#timeline';
          }
          async function refreshNotifications() {
            try {
              const rows = await api('GET', '/notifications');
              setNotifications(Array.isArray(rows) ? rows : []);
            } catch {
              // silent
            }
          }
          function renderNotificationList() {
            const list = document.getElementById('tb-notif-list');
            if (!list) return;
            const items = _notifications;
            if (!items.length) {
              list.innerHTML = '<div class="tb-notif-empty">Tidak ada notifikasi baru</div>';
              return;
            }
            list.innerHTML = items
              .map(
                (n) => `
              <a class="tb-notif-item${n.read ? ' read' : ''}" data-id="${n.id}" href="${getNotifLink(n)}" data-notif-link>
                <div class="tb-notif-ndot" style="background:${n.read ? 'var(--border2)' : 'var(--accent)'}"></div>
                <div class="tb-notif-content">
                  <div class="tb-notif-title">${escapeHtml(n.title || 'Notifikasi')}</div>
                  <div class="tb-notif-body">${escapeHtml(n.body || '')}</div>
                  <div class="tb-notif-meta">${escapeHtml(n.type || 'order')} · ${formatTime(n.created_at)}</div>
                </div>
              </a>
            `,
              )
              .join('');
            list.querySelectorAll('[data-notif-link]').forEach((el) => {
              el.addEventListener('click', (ev) => {
                ev.preventDefault();
                const id = el.dataset.id;
                if (id) markNotificationRead(id);
                closeTbDropdowns();
                const href = el.getAttribute('href') || '';
                if (href && href !== '#') {
                  const target = href.replace(/^#/, '');
                  if (target.startsWith('timeline')) go('timeline');
                  else go(target.split('&')[0]);
                }
              });
            });
          }
          async function markNotificationRead(id) {
            if (!id) return;
            try {
              await api('POST', `/notifications/${id}/read`);
              const idx = _notifications.findIndex(n => n.id === id);
              if (idx >= 0) {
                _notifications[idx] = { ..._notifications[idx], read: true };
                renderNotificationBadge();
                const item = document.querySelector(`.tb-notif-item[data-id="${id}"]`);
                if (item) {
                  item.classList.add('read');
                  const dot = item.querySelector('.tb-notif-ndot');
                  if (dot) dot.style.background = 'var(--border2)';
                }
              }
            } catch {
              // silent
            }
          }

          function authStoreGet(key) {
            try { return window.localStorage.getItem(key) || ''; } catch { return ''; }
          }
          function authStoreSet(key, value) {
            try {
              if (value) window.localStorage.setItem(key, value);
              else window.localStorage.removeItem(key);
            } catch { }
          }
          function authSessionGet(key) {
            try { return window.sessionStorage.getItem(key) || ''; } catch { return ''; }
          }
          function authSessionSet(key, value) {
            try {
              if (value) window.sessionStorage.setItem(key, value);
              else window.sessionStorage.removeItem(key);
            } catch { }
          }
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

          // ── API ──
          // Semua request pakai credentials: 'include' supaya cookie dikirim otomatis
          async function api(method, path, body = null) {
            setSaveDot('saving');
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
                opts.headers = body
                  ? authHeaders({ 'Content-Type': 'application/json' })
                  : authHeaders();
                res = await fetch(WORKER_URL + path, opts);
                if (res.status === 401) { showLogin(); return null; }
              }
              if (!res.ok) {
                const d = await res.json().catch(() => ({}));
                throw new Error(d.error || `Error ${res.status}`);
              }
              const data = await res.json();
              setSaveDot('saved');
              setTimeout(() => setSaveDot(''), 2000);
              return data;
            } catch (e) {
              setSaveDot('err');
              toast(e.message, 'error');
              throw e;
            }
          }

          async function apiForm(method, path, formData) {
            setSaveDot('saving');
            try {
              const opts = {
                method,
                credentials: 'include',
                headers: authHeaders(),
                body: formData,
              };
              let res = await fetch(WORKER_URL + path, opts);
              if (res.status === 401) {
                const refreshed = await doRefresh();
                if (refreshed === 'expired') { showLogin(); throw new Error('Session berakhir, silakan login kembali'); }
                // Retry setelah refresh (FormData bisa di-reuse)
                opts.headers = authHeaders();
                res = await fetch(WORKER_URL + path, opts);
                if (res.status === 401) { showLogin(); throw new Error('Session berakhir, silakan login kembali'); }
              }
              if (!res.ok) {
                const d = await res.json().catch(() => ({}));
                throw new Error(d.error || `Error ${res.status}`);
              }
              const data = await res.json();
              setSaveDot('saved');
              setTimeout(() => setSaveDot(''), 2000);
              return data;
            } catch (e) {
              setSaveDot('err');
              toast(e.message, 'error');
              throw e;
            }
          }

          // ── DEV MODE ──
          const DEV_MODE = [
            'localhost',
            '127.0.0.1',
            'http://127.0.0.1:5500/',
          ].includes(location.hostname);
          // ── AUTH ──
          function togglePwEye() {
            const inp = document.getElementById('l-pass');
            const icon = document.getElementById('pw-eye-icon');
            const show = inp.type === 'password';
            inp.type = show ? 'text' : 'password';
            icon.innerHTML = show
              ? '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>'
              : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
          }

          async function doLogin() {
            const email = document.getElementById('l-email').value.trim();
            const pass = document.getElementById('l-pass').value;
            const errEl = document.getElementById('login-err');
            const btn = document.getElementById('l-btn');
            errEl.classList.remove('on');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Masuk...';
            try {
              const res = await fetch(WORKER_URL + '/auth/login', {
                method: 'POST',
                credentials: 'include',
                headers: authHeaders({ 'Content-Type': 'application/json' }, { fallback: true }),
                body: JSON.stringify({ email, password: pass }),
              });
              const data = await res.json();
              if (res.status === 429) {
                startLoginCountdown(data.retryAfter || 300);
                return;
              }
              if (!res.ok) throw new Error(data.error || 'Login gagal');
              localStorage.removeItem(RATELIMIT_EXPIRES_KEY);
              saveBearerAuth(data);

              // Cookie sudah di-set oleh worker — JavaScript tidak bisa baca isinya
              currentEmail = data.email;
              _currentUserId = data.id || data.userId || '';
              _userRole = data.role || 'cs';
              _userNama = data.nama || data.email;
              _userPermissions = data.permissions || _DEFAULT_PERMISSIONS[_userRole] || ['dashboard'];
              document.getElementById('login-page').classList.remove('on');
              document.getElementById('loader-txt').textContent = 'Memuat data...';
              document.getElementById('app-loader').classList.remove('hide');
              await loadAll();
              showApp();
              document.getElementById('app-loader').classList.add('hide');
              startRefreshTimer();
            } catch (e) {
              errEl.textContent = e.message;
              errEl.classList.add('on');
            }
            btn.disabled = false;
            btn.innerHTML = 'Masuk';
          }

          function startLoginCountdown(seconds) {
            if (_loginCountdown) clearInterval(_loginCountdown);
            localStorage.setItem(RATELIMIT_EXPIRES_KEY, String(Date.now() + seconds * 1000));
            const errEl  = document.getElementById('login-err');
            const btn    = document.getElementById('l-btn');
            const emailEl = document.getElementById('l-email');
            const passEl  = document.getElementById('l-pass');
            btn.disabled = true;
            btn.innerHTML = 'Masuk';
            emailEl.disabled = true;
            passEl.disabled = true;
            let remaining = Math.max(0, seconds);
            function fmt(s) {
              const m = Math.floor(s / 60);
              return m > 0 ? `${m}:${String(s % 60).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`;
            }
            function tick() {
              if (remaining <= 0) {
                clearInterval(_loginCountdown);
                _loginCountdown = null;
                localStorage.removeItem(RATELIMIT_EXPIRES_KEY);
                errEl.classList.remove('on');
                btn.disabled = false;
                emailEl.disabled = false;
                passEl.disabled = false;
                return;
              }
              errEl.textContent = `Terlalu banyak percobaan. Coba lagi dalam ${fmt(remaining)}`;
              errEl.classList.add('on');
              remaining--;
            }
            tick();
            _loginCountdown = setInterval(tick, 1000);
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
                if (res.status === 401 || res.status === 403) {
                  clearBearerAuth();
                  return 'expired';
                }
                if (res.ok) {
                  // Pulihkan state user dari response body (mencegah currentEmail kosong setelah reload)
                  const data = await res.json().catch(() => ({}));
                  saveBearerAuth(data);
                  if (data.email) {
                    currentEmail      = data.email;
                    _currentUserId    = data.userId || '';
                    _userRole         = data.role   || 'cs';
                    _userNama         = data.nama   || data.email;
                    _userPermissions  = data.permissions || _DEFAULT_PERMISSIONS[_userRole] || ['dashboard'];
                  }
                  return 'ok';
                }
                return 'error';
              } catch {
                return 'error'; // network hiccup — jangan logout
              } finally {
                _refreshPromise = null;
              }
            })();
            return _refreshPromise;
          }

          function closeTbDropdowns() {
            const ddUser = document.getElementById('tb-dd-user');
            const ddNotif = document.getElementById('tb-dd-notif');
            const userBtn = document.getElementById('tb-user-btn');
            const notifBtn = document.getElementById('tb-notif-btn');
            if (ddUser) ddUser.style.display = 'none';
            if (ddNotif) ddNotif.style.display = 'none';
            if (userBtn) userBtn.classList.remove('open');
            if (notifBtn) notifBtn.classList.remove('on');
          }
          function toggleTbUser() {
            const dd = document.getElementById('tb-dd-user');
            const btn = document.getElementById('tb-user-btn');
            const isOpen = dd && dd.style.display !== 'none';
            closeTbDropdowns();
            if (!isOpen && dd) { dd.style.display = ''; btn.classList.add('open'); }
          }
          function toggleTbNotif() {
            const dd = document.getElementById('tb-dd-notif');
            const btn = document.getElementById('tb-notif-btn');
            const isOpen = dd && dd.style.display !== 'none';
            closeTbDropdowns();
            if (!isOpen && dd) {
              dd.style.display = '';
              btn.classList.add('on');
              renderNotificationList();
              refreshNotifications().catch(() => {});
            }
          }
          async function tbNotifClear() {
            const badge = document.getElementById('tb-notif-badge');
            if (badge) badge.style.display = 'none';
            const list = document.getElementById('tb-notif-list');
            if (list) list.querySelectorAll('.tb-notif-ndot').forEach(d => d.style.background = 'var(--border2)');
            for (const n of _notifications.filter(n => !n.read)) {
              try { await api('POST', `/notifications/${n.id}/read`); } catch { }
            }
            setNotifications((_notifications || []).map(n => ({ ...n, read: true })));
          }
          async function doLogout() {
            clearTimeout(refreshTimer);
            try {
              await fetch(WORKER_URL + '/auth/logout', {
                method: 'POST',
                credentials: 'include',
                headers: authHeaders({}, { refresh: true }),
              });
            } catch { }
            clearBearerAuth();
            showLogin();
            M = [];
            S = [];
            DD_JENIS = [];
            DD_SATUAN = [];
            toast('Berhasil keluar');
          }

          // Auto-refresh access token setiap 13 menit (token expire 15 menit)
          function toggleSbGroup(id) {
            const header = document.getElementById(`sbg-${id}`);
            const children = document.getElementById(`sbg-${id}-children`);
            if (!header || !children) return;
            const isOpen = children.classList.contains('open');
            header.classList.toggle('open', !isOpen);
            children.classList.toggle('open', !isOpen);
          }

          function startRefreshTimer() {
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(async () => {
              const result = await doRefresh();
              if (result === 'expired') showLogin();  // token benar-benar habis → logout
              else startRefreshTimer();               // ok atau network error → jadwal ulang
            }, 7 * 60 * 60 * 1000);                  // refresh di jam ke-7 (token 8 jam)
          }

          // ── Custom Select helpers ──────────────────────────────────────────────
          const CSEL_ONCHANGE = {};  // id → callback fn
          function _csCloseAll() {
            document.querySelectorAll('.csel-trigger.open').forEach(t => {
              t.classList.remove('open');
            });
            document.querySelectorAll('.csel-dd.open').forEach(d => {
              const wrap = d._cselWrap;
              d.classList.remove('open');
              d.style.cssText = '';
              if (wrap && d.parentElement !== wrap) wrap.appendChild(d);
              d._cselWrap = null;
            });
          }
          function csToggle(triggerEl) {
            const wrap = triggerEl.closest('.csel');
            const dd = wrap.querySelector('.csel-dd');
            const isOpen = triggerEl.classList.contains('open');
            _csCloseAll();
            if (!isOpen) {
              triggerEl.classList.add('open');
              const rect = triggerEl.getBoundingClientRect();
              const minW = parseFloat(getComputedStyle(dd).minWidth) || 160;
              const w = Math.max(rect.width, minW);
              const left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8));
              const spaceBelow = window.innerHeight - rect.bottom - 8;
              const spaceAbove = rect.top - 8;
              const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
              const maxH = Math.max(120, Math.min(260, (openUp ? spaceAbove : spaceBelow) - 4));
              dd._cselWrap = wrap;
              document.body.appendChild(dd);
              // Portal ke body agar posisi fixed tidak ikut offset ancestor transform.
              Object.assign(dd.style, {
                position: 'fixed',
                top: openUp ? 'auto' : (rect.bottom + 4) + 'px',
                left: left + 'px',
                width: w + 'px',
                right: 'auto',
                bottom: openUp ? (window.innerHeight - rect.top + 4) + 'px' : 'auto',
                maxHeight: maxH + 'px',
                zIndex: '22050',
              });
              dd.classList.add('open');
              // jika ada search input: reset filter + fokus
              const si = dd.querySelector('.csel-search-inp');
              if (si) {
                si.value = '';
                dd.querySelectorAll('.csel-item').forEach(it => it.style.display = '');
                setTimeout(() => si.focus(), 30);
              }
            }
          }
          function csPick(itemEl) {
            const dd = itemEl.closest('.csel-dd');
            const wrap = dd?._cselWrap || itemEl.closest('.csel');
            const val = itemEl.dataset.val ?? '';
            const label = itemEl.textContent;
            const inp = wrap.querySelector('input[type=hidden]');
            if (inp) inp.value = val;
            const valEl = wrap.querySelector('.csel-val');
            if (valEl) { valEl.textContent = label; valEl.classList.toggle('ph', !label || label.startsWith('—') || label.startsWith('–')); }
            wrap.querySelector('.csel-trigger')?.classList.remove('open');
            dd?.querySelectorAll('.csel-item').forEach(it => it.classList.toggle('active', it === itemEl));
            if (dd) {
              dd.classList.remove('open');
              dd.style.cssText = '';
              if (dd._cselWrap && dd.parentElement !== dd._cselWrap) dd._cselWrap.appendChild(dd);
              dd._cselWrap = null;
            }
            if (inp && CSEL_ONCHANGE[inp.id]) CSEL_ONCHANGE[inp.id](val);
            else if (inp) inp.dispatchEvent(new Event('change', { bubbles: true }));
          }
          function csSetVal(id, val) {
            const inp = document.getElementById(id);
            if (!inp || inp.type !== 'hidden') return;
            inp.value = val ?? '';
            const wrap = inp.closest('.csel');
            if (!wrap) return;
            const items = wrap.querySelectorAll('.csel-item');
            let found = null;
            items.forEach(it => { it.classList.remove('active'); if (String(it.dataset.val) === String(val ?? '')) found = it; });
            if (found) { found.classList.add('active'); }
            const label = found ? found.textContent : (items[0]?.textContent || '');
            const valEl = wrap.querySelector('.csel-val');
            if (valEl) { valEl.textContent = label; valEl.classList.toggle('ph', !found && (!label || label.startsWith('—'))); }
          }
          function csSetOptions(id, options, currentVal) {
            const inp = document.getElementById(id);
            if (!inp) return;
            const wrap = inp.closest('.csel');
            if (!wrap) return;
            const dd = wrap.querySelector('.csel-dd');
            dd.innerHTML = options.map(o =>
              `<div class="csel-item${String(o.val) === String(currentVal ?? '') ? ' active' : ''}" data-val="${String(o.val).replace(/"/g,'&quot;')}" onclick="csPick(this)">${o.label}</div>`
            ).join('');
            const active = options.find(o => String(o.val) === String(currentVal ?? ''));
            const first = active || options[0];
            if (first) {
              inp.value = first.val ?? '';
              const valEl = wrap.querySelector('.csel-val');
              if (valEl) { valEl.textContent = first.label; valEl.classList.toggle('ph', !first.val && (first.label.startsWith('—') || first.label.startsWith('–'))); }
            }
          }
          function csVal(id) {
            const inp = document.getElementById(id);
            return inp ? inp.value : '';
          }
          function csSearch(inp) {
            const q = inp.value.toLowerCase();
            inp.closest('.csel-dd').querySelectorAll('.csel-item').forEach(it => {
              it.style.display = it.textContent.toLowerCase().includes(q) ? '' : 'none';
            });
          }
          function _cselHtml(id, options, val, style) {
            const cur = val ?? '';
            const active = options.find(o => String(o.val) === String(cur));
            const label = active ? active.label : (options[0]?.label || '');
            const isph = !active && (label.startsWith('—') || label.startsWith('–') || !label);
            const items = options.map(o =>
              `<div class="csel-item${String(o.val)===String(cur)?' active':''}" data-val="${String(o.val).replace(/"/g,'&quot;')}" onclick="csPick(this)">${o.label}</div>`
            ).join('');
            const chev = `<svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
            return `<div class="csel"${style ? ` style="${style}"` : ''}><input type="hidden" id="${id}" value="${String(cur).replace(/"/g,'&quot;')}"><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val${isph?' ph':''}">${label}</span>${chev}</div><div class="csel-dd">${items}</div></div>`;
          }
          function _cselSearchHtml(id, options, val, style, placeholder) {
            const cur = val ?? '';
            const active = options.find(o => String(o.val) === String(cur));
            const label = active ? active.label : (options[0]?.label || '');
            const isph = !active && (label.startsWith('—') || !label);
            const items = options.map(o =>
              `<div class="csel-item${String(o.val)===String(cur)?' active':''}" data-val="${String(o.val).replace(/"/g,'&quot;')}" onclick="csPick(this)">${o.label}</div>`
            ).join('');
            const chev = `<svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
            const searchBar = `<div class="csel-search-wrap"><input class="csel-search-inp" placeholder="${placeholder||'Cari...'}" oninput="csSearch(this)" onclick="event.stopPropagation()"></div>`;
            return `<div class="csel"${style ? ` style="${style}"` : ''}><input type="hidden" id="${id}" value="${String(cur).replace(/"/g,'&quot;')}"><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val${isph?' ph':''}">${label}</span>${chev}</div><div class="csel-dd">${searchBar}${items}</div></div>`;
          }
          // close on outside click
          document.addEventListener('click', e => {
            if (!e.target.closest('.csel') && !e.target.closest('.csel-dd')) _csCloseAll();
          });
          document.addEventListener('click', e => {
            if (!e.target.closest('#tb-user-btn') && !e.target.closest('#tb-dd-user') &&
                !e.target.closest('#tb-notif-btn') && !e.target.closest('#tb-dd-notif')) {
              closeTbDropdowns();
            }
          });
          // ─────────────────────────────────────────────────────────────────────

          function showLogin() {
            clearTimeout(refreshTimer);
            clearBearerAuth();
            currentEmail = '';
            _userRole = 'cs';
            _userNama = '';
            _userPermissions = [];
            document.getElementById('app').style.display = 'none';
            document.getElementById('login-page').classList.add('on');
            // Resume countdown setelah refresh browser jika rate limit masih aktif
            const rlExpires = +localStorage.getItem(RATELIMIT_EXPIRES_KEY) || 0;
            const rlRemaining = Math.ceil((rlExpires - Date.now()) / 1000);
            if (rlRemaining > 0) startLoginCountdown(rlRemaining);
          }
