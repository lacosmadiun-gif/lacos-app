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
              {id:'pengadaan',label:'Pengadaan', icon:'<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M12 11v6M9 14h6"/>'},
              {id:'keuangan', label:'Keuangan',  icon:'<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><polyline points="22 20 2 20"/>'},
              {id:'absensi',  label:'Absensi',   icon:'<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M9 16l2 2 4-5"/>'},
            ]},
            'grp-master': { label: 'Master Data', children: [
              {id:'pelanggan',label:'Pelanggan',  icon:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'},
              {id:'database', label:'Bahan Baku', icon:'<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>'},
              {id:'supplier', label:'Supplier',   icon:'<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>'},
              {id:'produk',   label:'Produk',     icon:'<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>'},
              {id:'katalog',  label:'Katalog',    icon:'<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>'},
              {id:'calc',     label:'Calculator', icon:'<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="10" y2="10"/><line x1="14" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="10" y2="14"/><line x1="14" y1="14" x2="16" y2="14"/>'},
            ]},
            'grp-mkt': { label: 'Marketing', children: [
              {id:'leads',    label:'Leads',     icon:'<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.56 2 2 0 0 1 3.6 1.37h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 9a16 16 0 0 0 6.09 6.09l1.69-1.69a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>'},
              {id:'portfolio',label:'Portfolio', icon:'<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>'},
              {id:'blog',     label:'Blog',      icon:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'},
              {id:'media',    label:'Media',     icon:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'},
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
          function toggleTheme() {
            const light = document.body.classList.toggle('light');
            localStorage.setItem('theme', light ? 'light' : 'dark');
            document.getElementById('theme-icon-sun').style.display = light
              ? 'none'
              : 'block';
            document.getElementById('theme-icon-moon').style.display = light
              ? 'block'
              : 'none';
          }
          function initTheme() {
            const light = localStorage.getItem('theme') === 'light';
            document.getElementById('theme-icon-sun').style.display = light
              ? 'none'
              : 'block';
            document.getElementById('theme-icon-moon').style.display = light
              ? 'block'
              : 'none';
          }

