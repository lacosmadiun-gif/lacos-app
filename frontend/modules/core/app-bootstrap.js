          async function init() {
            initTheme();

            // ── Global Autofill Suppression ──
            function enforceNoAutofill(container = document) {
              try {
                const root = container && (container.nodeType === 1 || container.nodeType === 9) ? container : document;
                const selectors = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"]), form';
                const applyNoAutofill = (el) => {
                  if (!el || !el.setAttribute) return;
                  if (el.tagName && el.tagName.toLowerCase() === 'form') {
                    el.setAttribute('autocomplete', 'off');
                    return;
                  }
                  if (el.type === 'password' || el.type === 'email') {
                    el.setAttribute('autocomplete', 'new-password');
                  } else {
                    el.setAttribute('autocomplete', 'off');
                  }
                  el.setAttribute('autocorrect', 'off');
                  el.setAttribute('autocapitalize', 'off');
                  if (el.type === 'text' || el.type === 'number' || !el.type) {
                    el.setAttribute('spellcheck', 'false');
                  }
                };
                if (root.matches && root.matches(selectors)) {
                  applyNoAutofill(root);
                }
                if (root.querySelectorAll) {
                  root.querySelectorAll(selectors).forEach(applyNoAutofill);
                }
              } catch (err) {
                console.warn('[Autofill Suppressor]', err);
              }
            }

            enforceNoAutofill(document);
            if (typeof MutationObserver !== 'undefined' && document.body) {
              const _autofillObserver = new MutationObserver((mutations) => {
                mutations.forEach((mutation) => {
                  mutation.addedNodes.forEach((node) => {
                    if (node.nodeType === 1) {
                      enforceNoAutofill(node);
                    }
                  });
                });
              });
              _autofillObserver.observe(document.body, { childList: true, subtree: true });
            }

            const loader = document.getElementById('app-loader');

            async function applyMeData(data) {
              currentEmail = data.email;
              _currentUserId = data.userId || data.id || '';
              _userNama = data.nama || data.email;
              _userRole = data.role || 'cs';
              _userRoleCategory = data.roleCategory || null;
              _userAvatarUrl = data.avatar_url || null;
              _userPermissions = data.permissions || _DEFAULT_PERMISSIONS[data.role || 'cs'] || ['dashboard'];
            }

            // ── Init all static date pickers ──
            ['fin-from','fin-to','jurnal-from','jurnal-to',
             'att-date','att-from','att-to',
             'po-from','po-to',
             'gr-date','bayar-date',
             'of-tanggal','if-tanggal','tr-tanggal',
             'jm-tanggal', 'lg-next-due', 'lg-berakhir', 'lgb-tanggal'].forEach(id => dpInit(id));
            dpInit('po-from', { onChange: () => rPengadaan() });
            dpInit('po-to',   { onChange: () => rPengadaan() });
            dpInit('peng-month', { monthOnly: true, ph: 'Semua Bulan', onChange: () => { rPengadaan(); rHutang(); } });

            async function bootApp() {
              document.getElementById('loader-txt').textContent = 'Memuat data...';
              await loadAll();
              showApp();
              loader.classList.add('hide');
              startRefreshTimer();
            }

            // Step 1: cek /auth/me (access_token masih valid)
            try {
              document.getElementById('loader-txt').textContent = 'Memeriksa sesi...';
              const res = await fetch(WORKER_URL + '/auth/me', {
                credentials: 'include',
                headers: authHeaders(),
              });
              if (res.ok) {
                await applyMeData(await res.json());
                await bootApp();
                return;
              }
            } catch { }

            // Step 2: access_token expired → coba refresh (untuk "Ingat Saya")
            try {
              document.getElementById('loader-txt').textContent = 'Memperbarui sesi...';
              const refreshRes = await fetch(WORKER_URL + '/auth/refresh', {
                method: 'POST',
                credentials: 'include',
                headers: authHeaders({}, { fallback: true, refresh: true }),
              });
              if (refreshRes.ok) {
                saveBearerAuth(await refreshRes.clone().json().catch(() => ({})));
                const meRes = await fetch(WORKER_URL + '/auth/me', {
                  credentials: 'include',
                  headers: authHeaders(),
                });
                if (meRes.ok) {
                  await applyMeData(await meRes.json());
                  await bootApp();
                  return;
                }
              }
            } catch { }

            // Tidak ada session valid → tampil login (termasuk resume countdown rate-limit)
            loader.classList.add('hide');
            showLogin();
          }

          function renderTopNav() {
            const _tbDisplay = _userNama || currentEmail || 'User';
            const _tbInitials = _tbDisplay.slice(0, 2).toUpperCase();
            const desktopAv = document.getElementById('tb-av');
            const mobileBtn = document.getElementById('tb-user-btn-mobile');
            const mobileTxt = document.getElementById('tb-av-mobile-txt');
            
            if (typeof _userAvatarUrl !== 'undefined' && _userAvatarUrl && _userAvatarUrl.startsWith('http')) {
              if (desktopAv) {
                desktopAv.style.backgroundImage = `url('${_userAvatarUrl}')`;
                desktopAv.style.backgroundSize = 'cover';
                desktopAv.style.backgroundPosition = 'center';
                desktopAv.textContent = '';
              }
              if (mobileBtn) {
                mobileBtn.style.backgroundImage = `url('${_userAvatarUrl}')`;
                mobileBtn.style.backgroundSize = 'cover';
                mobileBtn.style.backgroundPosition = 'center';
                if (mobileTxt) mobileTxt.textContent = '';
              }
            } else {
              if (desktopAv) {
                desktopAv.style.backgroundImage = '';
                desktopAv.textContent = _tbInitials;
              }
              if (mobileBtn) {
                mobileBtn.style.backgroundImage = '';
                if (mobileTxt) mobileTxt.textContent = _tbInitials;
              }
            }
            if (document.getElementById('tb-name')) document.getElementById('tb-name').textContent = _tbDisplay.split(' ')[0];
            if (document.getElementById('tb-dd-fullname')) document.getElementById('tb-dd-fullname').textContent = _tbDisplay;
            if (document.getElementById('tb-dd-fullname-m')) document.getElementById('tb-dd-fullname-m').textContent = _tbDisplay;
            if (document.getElementById('tb-dd-email')) document.getElementById('tb-dd-email').textContent = currentEmail || '';
            if (document.getElementById('tb-dd-email-m')) document.getElementById('tb-dd-email-m').textContent = currentEmail || '';
            const _tbRoleLabel = { cs: 'Customer Service', admin: 'Admin', finance: 'Finance', owner_admin: 'Owner Admin', owner: 'Owner', design: 'Design', production: 'Produksi' }[_userRole] || _userRole || '—';
            if (document.getElementById('tb-role-label')) document.getElementById('tb-role-label').textContent = _tbRoleLabel;
            if (document.getElementById('tb-dd-rolebadge')) document.getElementById('tb-dd-rolebadge').textContent = _tbRoleLabel;
            if (document.getElementById('tb-dd-rolebadge-m')) document.getElementById('tb-dd-rolebadge-m').textContent = _tbRoleLabel;
          }
          window.renderTopNav = renderTopNav;

          function showApp() {
            document.getElementById('app').style.display = 'flex';
            renderTopNav();
            const r = String(_userRole || '').toLowerCase();
            if (r === 'admin' || r === 'owner_admin' || r === 'owner') {
              const el = document.getElementById('tb-dd-usermgr');
              if (el) el.style.display = '';
            }
            // Tampilkan/sembunyikan nav items berdasarkan role
            applyRoleNav();
            initSidebar();
            uCalc();
            buildPills();
            rDevPanel();
            refreshNotifications().catch(() => {});
            startNotificationPolling();
            // Navigasi ke halaman pertama yang diizinkan
            const firstAllowed = PAGE_PERM_MAP.find(({ perm }) => hasPermission(perm));
            const _hashPage = location.hash.slice(1);
            const _hashPerm = PAGE_PERM_MAP.find(m => m.page === _hashPage);
            // HP: tanpa tautan halaman, mulai dari Beranda (pusat menu, beranda-hp.js).
            const _hpBeranda = window.matchMedia('(max-width: 767.98px)').matches && window.berandaHalaman?.();
            const _startPage = (_hashPage && _hashPerm && hasPermission(_hashPerm.perm))
              ? _hashPage
              : (_hpBeranda || (firstAllowed ? firstAllowed.page : 'dash'));
            Promise.resolve(go(_startPage)).then(openDeepLinkedOrder).then(openDeepLinkedKeuangan).then(openDeepLinkedClosing).catch(() => {});
            initTimelineRealtime(); // mulai realtime notifikasi sejak login
            initPushSubscription().catch(() => {});
          }

          // Tautan dari CRM (crm.lacosindonesia.com): ?order=<id>#penjualan membuka detail
          // order langsung, tempat SPH dibuat & dicetak. Query dibuang supaya refresh
          // tidak membuka modal yang sama lagi.
          async function openDeepLinkedOrder() {
            const id = new URLSearchParams(location.search).get('order');
            if (!id) return;
            history.replaceState(history.state, '', location.pathname + location.hash);
            if (!/^[0-9a-f-]{36}$/i.test(id)) return;
            if (!hasPermission('penjualan')) return openOrderFromNotif(id); // push desainer/produksi → Timeline
            if (document.querySelector('.page.on')?.id !== 'page-penjualan') await go('penjualan');
            if (typeof openOrd === 'function') await openOrd(id);
          }

          // Notifikasi push tagihan langganan: /?keuangan=langganan membuka tab itu.
          async function openDeepLinkedKeuangan(tab = new URLSearchParams(location.search).get('keuangan')) {
            if (!tab) return;
            if (new URLSearchParams(location.search).has('keuangan')) {
              history.replaceState(history.state, '', location.pathname + location.hash);
            }
            if (tab !== 'langganan' || !hasPermission('keuangan')) return;
            window.__keuTabAwal = tab;
            await go('keuangan');
          }

          // Push pengingat closing / selisih kas: /?closing=YYYY-MM-DD membuka Closing Harian
          // di tanggal itu. Query dibuang supaya refresh tidak membukanya lagi.
          async function openDeepLinkedClosing() {
            const params = new URLSearchParams(location.search);
            if (!params.has('closing')) return;
            history.replaceState(history.state, '', location.pathname + location.hash);
            await openClosingHarian(params.get('closing'));
          }

          // ── PUSH NOTIFICATION REGISTRATION ──
          // Izin TIDAK diminta otomatis: browser menolak prompt yang bukan hasil klik
          // (Firefox/Safari), dan prompt di tiap boot mengganggu. Tombol ada di panel bell.
          function pushSupported() {
            return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
          }
          async function initPushSubscription() {
            if (!pushSupported()) return;
            try {
              await navigator.serviceWorker.register('/sw.js');
              if (Notification.permission === 'granted') await subscribePush();
            } catch (e) {
              console.warn('[push] subscription gagal:', e.message);
            }
          }
          // `ready` tidak pernah selesai kalau registrasi SW gagal — jangan biarkan tombol menggantung.
          const _swReady = (ms = 10000) => Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, rej) => setTimeout(() => rej(new Error('service worker tidak aktif')), ms)),
          ]);
          async function subscribePush() {
            const reg = await _swReady();
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
              const cfg = await api('GET', '/push/vapid-public-key', null, { silent: true }).catch(() => null);
              if (!cfg?.public_key) return false;
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: _vapidB64ToUint8(cfg.public_key),
              });
            }
            // Selalu dikirim ulang, juga untuk langganan yang sudah ada: server meng-upsert per
            // endpoint, jadi ini mengikat perangkat ke user yang SEDANG login (bukan user
            // sebelumnya di browser yang sama) dan memulihkan baris yang dihapus server (410).
            const keys = { p256dh: _arrayToB64url(sub.getKey('p256dh')), auth: _arrayToB64url(sub.getKey('auth')) };
            // app: 'erp' — worker memilih langganan per aplikasi supaya user yang memasang ERP
            // dan CRM berdua tidak menerima tiap push dua kali.
            await api('POST', '/push/subscribe', { endpoint: sub.endpoint, ...keys, app: 'erp' }, { silent: true });
            return true;
          }
          async function unsubscribePushForLogout() {
            if (!pushSupported()) return;
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = reg ? await reg.pushManager.getSubscription() : null;
            if (!sub) return;
            await api('DELETE', '/push/subscribe', { endpoint: sub.endpoint }, { silent: true }).catch(() => {});
            await sub.unsubscribe().catch(() => {});
          }
          // iPhone/iPad (termasuk iPadOS yang mengaku Mac). Push web di iOS hanya ada di
          // aplikasi yang dibuka dari Layar Utama, iOS 16.4+ — di tab Safari PushManager tidak ada.
          const _isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
          const _isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
          function renderPushPrompt() {
            const box = document.getElementById('tb-notif-push');
            if (!box) return;
            box.hidden = false;
            if (!pushSupported()) {
              box.innerHTML = _isIos() && !_isStandalone()
                ? '<span class="tb-notif-push-note">Di iPhone, notifikasi hanya bisa lewat aplikasi: buka Safari → Bagikan → <b>Tambah ke Layar Utama</b>, lalu buka Lacos App dari ikon itu dan aktifkan di sini.</span>'
                : _isIos()
                  ? '<span class="tb-notif-push-note">Notifikasi butuh iOS 16.4 atau lebih baru. Perbarui iOS, lalu buka lagi Lacos App.</span>'
                  : '<span class="tb-notif-push-note">Browser ini belum mendukung notifikasi push.</span>';
              return;
            }
            if (Notification.permission === 'granted') {
              box.innerHTML = '<span class="tb-notif-push-note">Notifikasi aktif di perangkat ini.</span>'
                + '<button type="button" class="tb-notif-push-btn" onclick="testPushFromBell(this)">Kirim notifikasi uji</button>';
              return;
            }
            box.innerHTML = Notification.permission === 'denied'
              ? '<span class="tb-notif-push-note">Notifikasi diblokir di pengaturan browser.</span>'
              : '<button type="button" class="tb-notif-push-btn" onclick="enablePushFromBell(this)">Aktifkan notifikasi di perangkat ini</button>';
          }
          async function enablePushFromBell(btn) {
            if (btn) btn.disabled = true;
            try {
              const perm = await Notification.requestPermission();
              if (perm === 'granted') {
                const okSub = await subscribePush().catch(() => false);
                toast(okSub ? 'Notifikasi aktif di perangkat ini' : 'Notifikasi belum bisa diaktifkan', okSub ? 'success' : 'error');
              }
            } finally {
              renderPushPrompt();
            }
          }
          // Push uji ke perangkat INI saja (worker: POST /push/test). Membuktikan seluruh jalur
          // — kunci server, layanan push, service worker, izin di HP — tanpa mengubah order.
          async function testPushFromBell(btn) {
            if (btn?.disabled) return;
            const label = btn?.textContent;
            if (btn) { btn.disabled = true; btn.textContent = 'Mengirim…'; }
            try {
              await subscribePush(); // pastikan langganan perangkat ini terdaftar atas user yang login
              const reg = await _swReady();
              const sub = await reg.pushManager.getSubscription();
              if (!sub) throw new Error('Perangkat ini belum terdaftar untuk notifikasi');
              const res = await api('POST', '/push/test', { endpoint: sub.endpoint, app: 'erp' });
              if (res) toast('Notifikasi uji dikirim — cek panel notifikasi perangkat ini');
            } catch (e) {
              // api() sudah menampilkan pesan dari server; ini untuk kegagalan di browser
              if (!/HTTP|Push uji|terdaftar|kedaluwarsa/.test(e?.message || '')) toast(e?.message || 'Notifikasi uji gagal', 'error');
            } finally {
              if (btn) { btn.disabled = false; btn.textContent = label; }
            }
          }
          window.testPushFromBell = testPushFromBell;
          window.enablePushFromBell = enablePushFromBell;

          function _vapidB64ToUint8(b64) {
            const s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
            return Uint8Array.from(atob(s), c => c.charCodeAt(0));
          }

          function _arrayToB64url(buf) {
            return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
          }

          // Terima PUSH_CLICK dari service worker (klik notif saat tab sudah buka)
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener('message', ev => {
              if (ev.data?.type === 'PUSH_RECEIVED') { refreshNotifications().catch(() => {}); return; }
              if (ev.data?.type === 'PUSH_CLICK' && ev.data?.url) {
                const params = new URLSearchParams(ev.data.url.split('?')[1] || '');
                const orderId = params.get('order');
                if (orderId) Promise.resolve(openOrderFromNotif(orderId)).catch(() => {});
                const keuTab = params.get('keuangan');
                if (keuTab) openDeepLinkedKeuangan(keuTab).catch(() => {});
                if (params.has('closing')) Promise.resolve(openClosingHarian(params.get('closing'))).catch(() => {});
              }
            });
          }

          // ── DEV ONLY: role switcher — hapus sebelum production ──
          function rDevPanel() {
            const panel = document.getElementById('dev-panel');
            if (!isAdmin()) { panel.style.display = 'none'; return; }
            panel.style.display = 'flex';
            const body = document.getElementById('dev-body');
            panel.classList.toggle('is-collapsed', !body || body.style.display === 'none');
            const row = document.getElementById('dev-btn-row');
            const devRoles = (ROLES || []).filter(r => !Array.isArray(r.permissions) || !r.permissions.includes('all'));
            row.innerHTML = devRoles.map(r => `
              <button onclick="devSetRole('${esc(r.nama)}')" id="dev-btn-${esc(r.nama)}"
                class="btn btn-sm btn-ghost">
                ${esc(r.nama)}
              </button>`).join('')
              + `<button onclick="devResetAdmin()" id="dev-btn-reset"
                class="btn btn-sm btn-ghost" style="color:var(--accent)">
                ↩ Admin
              </button>`;
          }

          function syncDevRoleLabel() {
            const roleLabel = document.getElementById('dev-role-label');
            if (roleLabel) roleLabel.classList.toggle('on', !!roleLabel.textContent.trim());
          }

          function devResetAdmin() {
            _userRole = 'admin';
            _userRoleCategory = 'admin';
            _userPermissions = ['all'];
            _userNama = document.getElementById('tb-email').textContent; // nama asli
            applyRoleNav();
            rSidebarPermissions();
            rDevPanel(); // re-render panel (reset highlight)
            document.getElementById('dev-role-label').textContent = '';
            syncDevRoleLabel();
            const activePage = document.querySelector('.page.on')?.id;
            if (activePage === 'page-timeline') loadTimelineOrders().then(rTimeline);
            if (activePage === 'page-penjualan') loadAndRenderOrders();
            if (activePage === 'page-dash') rDash();
            if (document.getElementById('mo-ord')?.classList.contains('on')) renderOrdModal();
          }

          function devSetRole(role) {
            const r = (ROLES || []).find(x => x.nama === role);
            _userRole = role;
            _userRoleCategory = r?.kind || null;
            _userPermissions = Array.isArray(r?.permissions) ? r.permissions : resolveDefaultPermissionsClient(role);
            _userNama = `[DEV] ${role}`;
            applyRoleNav();
            rSidebarPermissions();
            // Update dev panel label + active button
            document.getElementById('dev-role-label').textContent = _userNama;
            syncDevRoleLabel();
            document.querySelectorAll('#dev-btn-row .btn').forEach(btn => {
              btn.className = 'btn btn-sm ' + (btn.id === 'dev-btn-' + role ? 'btn-acc' : 'btn-ghost');
              btn.style.cssText = btn.id === 'dev-btn-reset' ? 'color:var(--accent)' : '';
            });
            // Re-render halaman aktif
            const activePage = document.querySelector('.page.on')?.id;
            if (activePage === 'page-timeline') loadTimelineOrders().then(rTimeline);
            else { loadTimelineOrders(); }
            if (activePage === 'page-penjualan') loadAndRenderOrders();
            else if (activePage === 'page-dash') rDash();
            if (document.getElementById('mo-ord')?.classList.contains('on')) renderOrdModal();
          }

          function resolveDefaultPermissionsClient(role) {
            const map = {
              admin:      ['all'],
              cs:         ['dashboard','penjualan','timeline','timeline_cs_actions','pelanggan','produk','calc','katalog','tasks'],
              design:     ['dashboard','timeline','timeline_design_actions','produk','calc','tasks'],
              production: ['dashboard','timeline','timeline_production_actions','pengadaan','database','supplier','tasks'],
            };
            return map[role] || ['dashboard'];
          }

          function applyRoleNav() {
            rSidebarPermissions();
          }

          function rSidebarPermissions() {
            // Tab bawah & menu "Semua" HP per peran (beranda-hp.js)
            window.renderBottomNavHp?.();
            // Show/hide items berdasarkan permission
            document.querySelectorAll('[data-perm]').forEach((el) => {
              const perm = el.getAttribute('data-perm');
              el.style.display = hasPermission(perm) ? '' : 'none';
            });

            // Count groups with at least 1 visible child
            const groupHeaderEls = Array.from(document.querySelectorAll('.ni-group-header'));
            const visibleGroups = groupHeaderEls.filter(hd => {
              const ch = document.getElementById(hd.id + '-ch');
              if (!ch) return false;
              return Array.from(ch.querySelectorAll('[data-perm]')).some(el => el.style.display !== 'none');
            });

            const isSingleGroup = visibleGroups.length === 1;

            groupHeaderEls.forEach(hd => {
              const ch = document.getElementById(hd.id + '-ch');
              if (!ch) return;

              const hasVisible = Array.from(ch.querySelectorAll('[data-perm]')).some(el => el.style.display !== 'none');

              if (!hasVisible) {
                hd.style.display = 'none';
                ch.style.display = 'none';
                ch.classList.remove('unwrapped');
              } else if (isSingleGroup) {
                // Auto-Unwrap single group for compact/specific roles (e.g. dgmarketing)
                hd.style.display = 'none';
                ch.style.display = '';
                ch.classList.add('unwrapped');
              } else {
                hd.style.display = '';
                ch.style.display = '';
                ch.classList.remove('unwrapped');
              }
            });
          }

          document.getElementById('l-pass').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') doLogin();
          });
          document.addEventListener('keydown', (e) => {
            const tag = e.target.tagName;
            const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target.isContentEditable;

            // ESC → tutup modal yang sedang terbuka
            if (e.key === 'Escape') {
              if (isNotifPanelOpen()) {
                closeTbDropdowns();
                document.getElementById('tb-notif-btn')?.focus();
                return;
              }
              const all = [...document.querySelectorAll('.overlay.on')];
              if (all.length) {
                const top = all.reduce((a, b) =>
                  (parseInt(b.style.zIndex) || 0) > (parseInt(a.style.zIndex) || 0) ? b : a);
                cModal(top.id);
                return;
              }
            }

            // Ctrl+K / Cmd+K → buka global search
            if (e.key === 'k' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              gsOpen();
              return;
            }

            // / → buka global search
            if (e.key === '/' && !inInput) {
              e.preventDefault();
              gsOpen();
              return;
            }

            // N → tambah item baru (context-sensitive, hanya saat tidak di input)
            if (e.key === 'n' && !inInput && !e.ctrlKey && !e.metaKey) {
              const activePage = document.querySelector('.page.on')?.id;
              if (activePage === 'page-database') {
                openAddMat();
                return;
              }
              if (activePage === 'page-supplier') {
                openAddSup();
                return;
              }
              if (activePage === 'page-calc') {
                addRow();
                return;
              }
              if (activePage === 'page-pelanggan') {
                openAddCust();
                return;
              }
              if (activePage === 'page-penjualan') {
                openAddOrder();
                return;
              }
            }

            // Enter → submit form modal yang relevan
            if (e.key === 'Enter') {
              const t = e.target;
              if (t.id === 'jenis-edit-val') saveJenis();
              if (t.id === 'satuan-edit-val') saveSatuan();
              if (t.id === 'tmpl-save-nama') doSaveTemplate();
              if (t.id === 'prod-save-nama') doSaveProduct();
              if (t.id === 'prod-edit-nama') doUpdateProd();
              if (t.id === 'l-email' || t.id === 'l-pass') doLogin();
              if (
                (t.id === 'cust-nama' ||
                  t.id === 'cust-tlp' ||
                  t.id === 'cust-email') &&
                document.getElementById('mo-cust')?.classList.contains('on')
              )
                svCust();
            }
          });
          // ══════════════════════════════════════════════════
