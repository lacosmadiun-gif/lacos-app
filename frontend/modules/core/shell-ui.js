          // ── SIDEBAR COLLAPSE ──
          function toggleSidebar() {
            const sb = document.getElementById('sidebar');
            const expanded = sb.classList.toggle('expanded');
            localStorage.setItem('sb-expanded', expanded ? '1' : '0');
            sbCloseFlyout();
          }
          function initSidebar() {
            if (localStorage.getItem('sb-expanded') === '1') {
              document.getElementById('sidebar').classList.add('expanded');
            }
            sbInitGroups();
            // Buat flyout portal
            if (!document.getElementById('sb-flyout')) {
              const el = document.createElement('div');
              el.id = 'sb-flyout';
              el.onmouseenter = sbKeepFlyout;
              el.onmouseleave = sbLeaveSidebar;
              document.body.appendChild(el);
            }
          }

          // ── SIDEBAR GROUPS + FLYOUT ──
          const _sbGroups = {
            'grp-ops': { label: 'Operasional', children: [
              {id:'pengadaan',label:'Pengadaan', icon:'<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>'},
              {id:'tools',    label:'Inventaris Alat', icon:'<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'},
              {id:'keuangan', label:'Keuangan',  icon:'<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>'},
            ]},
            'grp-hr': { label: 'HR & SDM', children: [
              {id:'absensi',  label:'Absensi',   icon:'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>'},
              {id:'hr',       label:'HR & SDM',  icon:'<rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>'},
            ]},
            'grp-master': { label: 'Master Data', children: [
              {id:'pelanggan',label:'Pelanggan',  icon:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>'},
              {id:'database', label:'Bahan Baku', icon:'<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>'},
              {id:'supplier', label:'Supplier',   icon:'<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'},
              {id:'produk',   label:'Produk',     icon:'<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>'},
              {id:'calc',     label:'Calculator', icon:'<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>'},
            ]},
            'grp-mkt': { label: 'Marketing', children: [
              {id:'leads',    label:'Leads',     icon:'<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>'},
              {id:'portfolio',label:'Portfolio', icon:'<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>'},
              {id:'blog',     label:'Blog',      icon:'<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>'},
              {id:'media',    label:'Media',     icon:'<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>'},
              {id:'katalog',  label:'Katalog',   icon:'<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>'},
            ]},
          };
          // Reverse lookup child → group
          const _sbChildGroup = {};
          Object.entries(_sbGroups).forEach(([gid, g]) =>
            g.children.forEach(c => { _sbChildGroup[c.id] = gid; })
          );
          let _sbFlyout = null; // {groupId, y, pinned}
          let _sbFlyoutTimer = null;

          function sbClickGroup(groupId, e) {
            const expanded = document.getElementById('sidebar').classList.contains('expanded');
            if (expanded) {
              // Expanded: toggle group open/closed
              const ch = document.getElementById(groupId + '-ch');
              const hd = document.getElementById(groupId);
              if (!ch) return;
              const isOpen = ch.classList.toggle('open');
              hd.classList.toggle('open', isOpen);
              const st = JSON.parse(localStorage.getItem('sb-groups') || '{}');
              st[groupId] = isOpen;
              localStorage.setItem('sb-groups', JSON.stringify(st));
              return;
            }
            // Collapsed: toggle pin flyout
            e.stopPropagation();
            if (_sbFlyout && _sbFlyout.pinned && _sbFlyout.groupId === groupId) {
              sbCloseFlyout();
            } else {
              if (_sbFlyoutTimer) clearTimeout(_sbFlyoutTimer);
              const rect = e.currentTarget.getBoundingClientRect();
              _sbShowFlyout(groupId, rect.top, true);
            }
          }

          function sbHoverGroup(groupId, e) {
            if (document.getElementById('sidebar').classList.contains('expanded')) return;
            // Jangan override pinned group lain
            if (_sbFlyout && _sbFlyout.pinned && _sbFlyout.groupId !== groupId) return;
            if (_sbFlyout && _sbFlyout.pinned && _sbFlyout.groupId === groupId) return;
            if (_sbFlyoutTimer) clearTimeout(_sbFlyoutTimer);
            const rect = e.currentTarget.getBoundingClientRect();
            _sbShowFlyout(groupId, rect.top, false);
          }

          function sbLeaveSidebar() {
            if (_sbFlyoutTimer) clearTimeout(_sbFlyoutTimer);
            _sbFlyoutTimer = setTimeout(() => {
              if (!_sbFlyout || !_sbFlyout.pinned) sbCloseFlyout();
            }, 220);
          }

          function sbKeepFlyout() {
            if (_sbFlyoutTimer) clearTimeout(_sbFlyoutTimer);
          }

          function sbDismissFlyout() {
            if (_sbFlyout && _sbFlyout.pinned) sbCloseFlyout();
          }

          function _sbShowFlyout(groupId, y, pinned) {
            const group = _sbGroups[groupId];
            if (!group) return;
            _sbFlyout = { groupId, y, pinned };
            const el = document.getElementById('sb-flyout');
            if (!el) return;
            const panelH = group.children.length * 34 + 52;
            const top = Math.max(8, Math.min(y - 6, window.innerHeight - panelH - 8));
            el.style.top = top + 'px';
            el.className = 'visible' + (pinned ? ' pinned' : '');
            // Cari halaman aktif
            const activePage = document.querySelector('.page.on')?.id?.replace('page-', '') || '';
            const items = group.children.filter(c => {
              // Cari data-perm dari elemen sidebar yang sesuai
              const el = document.querySelector(`.ni[onclick*="'${c.id}'"][data-perm]`);
              const perm = el?.getAttribute('data-perm') || c.id;
              return hasPermission(perm);
            }).map(c => {
              const isOn = c.id === activePage;
              return `<div class="sb-flyout-item${isOn ? ' on' : ''}" onclick="go('${c.id}');sbCloseFlyout()">` +
                `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${c.icon}</svg>` +
                `<span>${c.label}</span></div>`;
            }).join('');
            if (!items) { sbCloseFlyout(); return; }
            el.innerHTML = `<div class="sb-flyout-label"><span>${group.label}</span><div class="sb-flyout-dot"></div></div>${items}`;
            // Update pinned visual pada group header
            document.querySelectorAll('.ni-group-header').forEach(h => h.classList.remove('pinned'));
            if (pinned) document.getElementById(groupId)?.classList.add('pinned');
          }

          function sbCloseFlyout() {
            _sbFlyout = null;
            if (_sbFlyoutTimer) clearTimeout(_sbFlyoutTimer);
            const el = document.getElementById('sb-flyout');
            if (el) el.className = '';
            document.querySelectorAll('.ni-group-header').forEach(h => h.classList.remove('pinned'));
          }

          function sbInitGroups() {
            const st = JSON.parse(localStorage.getItem('sb-groups') || '{}');
            Object.keys(_sbGroups).forEach(gid => {
              const isOpen = st[gid] !== false; // default open
              if (isOpen) {
                document.getElementById(gid + '-ch')?.classList.add('open');
                document.getElementById(gid)?.classList.add('open');
              }
            });
          }

          // ── THEME ──
          function _isThemeLight() {
            const saved = localStorage.getItem('theme');
            if (saved) return saved === 'light';
            return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
          }

          function _updateThemeUI(light) {
            const sun = document.getElementById('theme-icon-sun');
            const moon = document.getElementById('theme-icon-moon');
            if (sun) sun.style.display = light ? 'none' : 'block';
            if (moon) moon.style.display = light ? 'block' : 'none';
            const metaTheme = document.querySelector('meta[name="theme-color"]');
            if (metaTheme) metaTheme.setAttribute('content', light ? '#ffffff' : '#0e0e12');
          }

          function toggleTheme() {
            const light = document.body.classList.toggle('light');
            localStorage.setItem('theme', light ? 'light' : 'dark');
            _updateThemeUI(light);
          }

          function initTheme() {
            const light = _isThemeLight();
            if (light) document.body.classList.add('light');
            else document.body.classList.remove('light');
            _updateThemeUI(light);

            if (window.matchMedia) {
              const mq = window.matchMedia('(prefers-color-scheme: light)');
              const sysHandler = (e) => {
                if (!localStorage.getItem('theme')) {
                  const sysLight = e.matches;
                  document.body.classList.toggle('light', sysLight);
                  _updateThemeUI(sysLight);
                }
              };
              if (mq.addEventListener) mq.addEventListener('change', sysHandler);
              else if (mq.addListener) mq.addListener(sysHandler);
            }
          }

