          // ── USER MANAGER ──
          let USERS = [], ROLES = [], _editUserId = null, _editRoleId = null;

          const PERMISSION_GROUPS = [
            {
              cat: 'Penjualan & Kasir',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>`,
              items: [
                { key: 'penjualan:view', label: 'Lihat Daftar Order' },
                { key: 'penjualan:create', label: 'Buat Order Baru' },
                { key: 'penjualan:edit', label: 'Edit Order & Ukuran' },
                { key: 'penjualan:delete', label: 'Batalkan / Hapus Order' },
                { key: 'penjualan:discount', label: 'Beri Diskon Khusus' },
                { key: 'penjualan:payments', label: 'Input Pembayaran & DP' },
                { key: 'penjualan:documents', label: 'Cetak SPK / Invoice / Nota' },
              ]
            },
            {
              cat: 'Timeline & Work Order',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
              items: [
                { key: 'timeline:view', label: 'Lihat Linimasa & Kanban' },
                { key: 'timeline:cs_actions', label: 'Aksi Status CS' },
                { key: 'timeline:design_actions', label: 'Aksi & Berkas Desain' },
                { key: 'timeline:production_actions', label: 'Aksi & Berkas Produksi' },
                { key: 'timeline:checklist_edit', label: 'Edit Checklist & Deadline' },
              ]
            },
            {
              cat: 'Bahan Baku & Inventory',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
              items: [
                { key: 'database:view', label: 'Lihat Stok Bahan Baku' },
                { key: 'database:see_hpp', label: 'Lihat HPP & Harga Beli (Sensitif)' },
                { key: 'database:create', label: 'Tambah Bahan Baru' },
                { key: 'database:edit', label: 'Edit Harga & Stok Min' },
                { key: 'database:stock_adjust', label: 'Penyesuaian Stok Opname' },
                { key: 'supplier:view', label: 'Lihat Supplier' },
                { key: 'supplier:manage', label: 'Kelola Supplier' },
              ]
            },
            {
              cat: 'Kalkulator & Produk',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/></svg>`,
              items: [
                { key: 'calc:view', label: 'Gunakan Kalkulator HPP' },
                { key: 'calc:see_hpp', label: 'Lihat Rincian HPP Breakdown' },
                { key: 'calc:save_product', label: 'Simpan Ke Produk Master' },
                { key: 'calc:save_template', label: 'Simpan Ke Template' },
                { key: 'produk:view', label: 'Lihat Produk Master' },
                { key: 'produk:create', label: 'Tambah Produk' },
                { key: 'produk:edit', label: 'Edit Produk & Resep' },
                { key: 'produk:delete', label: 'Hapus Produk' },
              ]
            },
            {
              cat: 'Keuangan & Akuntansi',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
              items: [
                { key: 'keuangan:view', label: 'Lihat Ringkasan Keuangan' },
                { key: 'keuangan:transactions_view', label: 'Lihat Mutasi Kas & Bank' },
                { key: 'keuangan:transactions_create', label: 'Input Transaksi Kas' },
                { key: 'keuangan:journal_manage', label: 'Kelola Jurnal & COA' },
                { key: 'keuangan:period_closing', label: 'Tutup Periode Akuntansi' },
                { key: 'pengadaan:view', label: 'Lihat Purchasing PO' },
                { key: 'pengadaan:create', label: 'Buat Order Pembelian (PO)' },
                { key: 'pengadaan:approve', label: 'Setujui PO Pengadaan' },
                { key: 'payables:view', label: 'Lihat Hutang Usaha' },
                { key: 'payables:pay', label: 'Input Pelunasan Hutang' },
              ]
            },
            {
              cat: 'Pelanggan & SDM',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
              items: [
                { key: 'pelanggan:view', label: 'Lihat Pelanggan' },
                { key: 'pelanggan:manage', label: 'Kelola Pelanggan' },
                { key: 'absensi:view', label: 'Lihat Absensi Diri' },
                { key: 'absensi:manage_all', label: 'Kelola Absensi Karyawan' },
              ]
            },
            {
              cat: 'Pengaturan System',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
              items: [
                { key: 'user_manager:manage', label: 'Kelola User & Permission' },
                { key: 'settings:manage', label: 'Kelola Pengaturan Toko' },
              ]
            }
          ];

          const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap(g => g.items);

          const ROLE_PRESETS = {
            cs: [
              'dashboard', 'penjualan:view', 'penjualan:create', 'penjualan:edit', 'penjualan:payments', 'penjualan:documents',
              'timeline:view', 'timeline:cs_actions', 'timeline:checklist_edit', 'pelanggan:view', 'pelanggan:manage',
              'produk:view', 'calc:view', 'absensi:view'
            ],
            design: [
              'dashboard', 'timeline:view', 'timeline:design_actions', 'timeline:checklist_edit',
              'produk:view', 'calc:view', 'absensi:view'
            ],
            production: [
              'dashboard', 'timeline:view', 'timeline:production_actions', 'timeline:checklist_edit',
              'database:view', 'supplier:view', 'pengadaan:view', 'absensi:view'
            ],
            finance: [
              'dashboard', 'keuangan:view', 'keuangan:transactions_view', 'keuangan:transactions_create',
              'keuangan:journal_manage', 'keuangan:period_closing', 'payables:view', 'payables:pay',
              'pengadaan:view', 'pengadaan:approve', 'database:see_hpp', 'calc:see_hpp', 'absensi:view'
            ]
          };

          function renderPermissionMatrix(activePerms = []) {
            const isChecked = (k) => activePerms.includes(k) || activePerms.includes('all');
            const presetsHtml = `
              <div style="margin-bottom:14px;padding:10px 14px;background:var(--bg2);border-radius:var(--r-sm);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
                <span class="lbl" style="margin:0;font-size:11px">MUAT PRESET STANDAR:</span>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button type="button" class="btn btn-ghost btn-xs" style="border:1px solid var(--border2);background:var(--card);display:inline-flex;align-items:center;gap:5px" onclick="applyRolePreset('cs')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>
                    CS / Kasir
                  </button>
                  <button type="button" class="btn btn-ghost btn-xs" style="border:1px solid var(--border2);background:var(--card);display:inline-flex;align-items:center;gap:5px" onclick="applyRolePreset('design')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                    Desainer
                  </button>
                  <button type="button" class="btn btn-ghost btn-xs" style="border:1px solid var(--border2);background:var(--card);display:inline-flex;align-items:center;gap:5px" onclick="applyRolePreset('production')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
                    Produksi
                  </button>
                  <button type="button" class="btn btn-ghost btn-xs" style="border:1px solid var(--border2);background:var(--card);display:inline-flex;align-items:center;gap:5px" onclick="applyRolePreset('finance')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                    Keuangan
                  </button>
                </div>
              </div>
            `;

            const groupsHtml = PERMISSION_GROUPS.map((g, gIdx) => {
              const allInGroup = g.items.every(it => activePerms.includes(it.key));
              const itemsHtml = g.items.map(it => `
                <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;cursor:pointer;padding:5px 8px;border-radius:var(--r-sm);color:var(--text);transition:background .12s" onmouseover="this.style.background='var(--card)'" onmouseout="this.style.background='transparent'">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0">
                    <input type="checkbox" class="perm-chk perm-grp-${gIdx}" value="${it.key}" ${isChecked(it.key) ? 'checked' : ''} style="width:14px;height:14px;accent-color:var(--accent);flex-shrink:0">
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it.label)}</span>
                  </div>
                  <code style="font-size:10px;color:var(--text3);font-family:var(--mono);background:var(--card);padding:1px 5px;border-radius:3px;flex-shrink:0">${esc(it.key)}</code>
                </label>
              `).join('');

              return `
                <div style="background:var(--bg2);border-radius:var(--r-sm);padding:12px 14px;margin-bottom:12px;border:1px solid var(--border)">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border)">
                    <div style="font-size:12px;font-weight:700;color:var(--accent);display:flex;align-items:center;gap:7px">
                      <span style="display:flex;align-items:center">${g.icon}</span>
                      <span>${esc(g.cat)}</span>
                    </div>
                    <label style="font-size:11px;color:var(--text3);cursor:pointer;display:flex;align-items:center;gap:5px">
                      <input type="checkbox" onchange="toggleGroupPerms(${gIdx}, this.checked)" ${allInGroup ? 'checked' : ''} style="width:13px;height:13px">
                      <span style="font-weight:600">Pilih Semua</span>
                    </label>
                  </div>
                  <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:4px 12px">
                    ${itemsHtml}
                  </div>
                </div>
              `;
            }).join('');

            return presetsHtml + groupsHtml;
          }

          function toggleGroupPerms(gIdx, checked) {
            document.querySelectorAll(`.perm-grp-${gIdx}`).forEach(el => el.checked = checked);
          }
          window.toggleGroupPerms = toggleGroupPerms;

          function applyRolePreset(presetKey) {
            const keys = ROLE_PRESETS[presetKey] || [];
            document.querySelectorAll('.perm-chk').forEach(el => {
              el.checked = keys.includes(el.value);
            });
            toast(`Preset ${presetKey.toUpperCase()} diterapkan`, 'info');
          }
          window.applyRolePreset = applyRolePreset;

          async function loadUsers() {
            try {
              const data = await api('GET', '/users');
              USERS = Array.isArray(data) ? data : [];
              rUsersList();
            } catch { toast('Gagal memuat users', 'error'); }
          }

          async function loadRoles() {
            try {
              const data = await api('GET', '/roles');
              ROLES = Array.isArray(data) ? data : [];
              rRolesList();
            } catch { toast('Gagal memuat roles', 'error'); }
          }

          function rUsersList() {
            const el = document.getElementById('users-list');
            if (!el) return;
            if (!USERS.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0">Belum ada user.</div>'; return; }
            el.innerHTML = USERS.map((u) => {
              const roleName = u.roles?.nama || u.role || '—';
              const isMe = u.id === _userPermissions._userId;
              return `<div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border)">
                <div style="width:34px;height:34px;border-radius:50%;background:var(--accent-dim);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:var(--accent);flex-shrink:0">
                  ${(u.nama || u.email || '?').slice(0, 2).toUpperCase()}
                </div>
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:600">${esc(u.nama || '—')}</div>
                  <div style="font-size:11px;color:var(--text3)">${esc(u.email || '—')} · <span style="color:var(--accent2)">${esc(roleName)}</span></div>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
                  <span style="font-size:10px;padding:2px 8px;border-radius:10px;background:${u.active !== false ? 'rgba(52,211,153,.15)' : 'rgba(239,68,68,.1)'};color:${u.active !== false ? 'var(--success-bright)' : '#ef4444'};font-weight:600">
                    ${u.active !== false ? 'Aktif' : 'Nonaktif'}
                  </span>
                  <button class="btn btn-ghost btn-sm" onclick="openEditUser('${u.id}')">Edit</button>
                </div>
              </div>`;
            }).join('');
          }

          function rRolesList() {
            const el = document.getElementById('roles-list');
            if (!el) return;
            if (!ROLES.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0">Belum ada role.</div>'; return; }
            el.innerHTML = ROLES.map((r) => {
              const perms = Array.isArray(r.permissions) ? r.permissions : [];
              const isAll = perms.includes('all');
              const permLabels = isAll ? ['Semua akses'] : perms.map((p) => ALL_PERMISSIONS.find((x) => x.key === p)?.label || p);
              return `<div style="padding:12px 0;border-bottom:1px solid var(--border)">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="font-size:13px;font-weight:600">${esc(r.nama)}</span>
                    ${r.is_system ? '<span style="font-size:9px;padding:1px 6px;border-radius:4px;background:var(--card2);color:var(--text3);font-weight:700">SYSTEM</span>' : ''}
                  </div>
                  <button class="btn btn-ghost btn-sm" onclick="openEditRole('${r.id}')">Edit</button>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:4px">
                  ${permLabels.map((l) => `<span style="font-size:10px;padding:2px 7px;border-radius:4px;background:var(--card2);color:var(--text2)">${esc(l)}</span>`).join('')}
                </div>
              </div>`;
            }).join('');
          }

          function openEditUser(id) {
            const u = USERS.find((x) => x.id === id);
            if (!u) return;
            _editUserId = id;
            document.getElementById('eu-nama').value = u.nama || '';
            document.getElementById('eu-active').checked = u.active !== false;
            // Populate role dropdown
            csSetOptions('eu-role-id', ROLES.map(r => ({val:r.id, label:r.nama})), u.role_id || '');
            oModal('mo-edit-user');
          }

          async function saveEditUser() {
            const nama = document.getElementById('eu-nama').value.trim();
            const role_id = csVal('eu-role-id');
            const active = document.getElementById('eu-active').checked;
            if (!nama) { toast('Nama wajib diisi', 'error'); return; }
            const btn = document.getElementById('eu-save-btn');
            btn.disabled = true; btn.textContent = 'Menyimpan...';
            try {
              await api('PUT', `/users/${_editUserId}`, { nama, role_id, active });
              await loadUsers();
              // Update topbar jika user yang diedit adalah diri sendiri
              if (_editUserId === _currentUserId) {
                _userNama = nama;
                document.getElementById('tb-name').textContent = nama.split(' ')[0];
                document.getElementById('tb-dd-fullname').textContent = nama;
                document.getElementById('tb-av').textContent = nama.slice(0, 2).toUpperCase();
              }
              cModal('mo-edit-user');
              toast('User diperbarui');
            } catch (e) { toast(e.message || 'Gagal update user', 'error'); }
            btn.disabled = false; btn.textContent = 'Simpan';
          }

          function openAddUserModal() {
            toast('Tambah user dilakukan melalui Supabase Dashboard → Authentication → Users → Invite User. Setelah user terdaftar, refresh halaman ini untuk melihat & atur role-nya.', 'info');
          }

          function openEditRole(id) {
            const r = ROLES.find((x) => x.id === id);
            if (!r) return;
            _editRoleId = id;
            document.getElementById('er-title').textContent = r.is_system ? `Edit Role: ${r.nama}` : 'Edit Role';
            const namaEl = document.getElementById('er-nama');
            namaEl.value = r.nama;
            namaEl.disabled = !!r.is_system;
            const perms = Array.isArray(r.permissions) ? r.permissions : [];
            const isAll = perms.includes('all');
            const permsEl = document.getElementById('er-perms');
            const isAdminRole = isAll;
            if (isAdminRole) {
              permsEl.innerHTML = `<div style="font-size:12px;color:var(--text3);padding:8px 0">Role ini memiliki akses penuh ke semua fitur — permissions tidak dapat diubah.</div>`;
            } else {
              permsEl.innerHTML = renderPermissionMatrix(perms);
            }
            oModal('mo-edit-role');
          }

          function openAddRoleModal() {
            _editRoleId = null;
            document.getElementById('er-title').textContent = 'Tambah Role';
            document.getElementById('er-nama').value = '';
            document.getElementById('er-nama').disabled = false;
            document.getElementById('er-perms').innerHTML = renderPermissionMatrix([]);
            oModal('mo-edit-role');
          }

          async function saveEditRole() {
            const nama = document.getElementById('er-nama').value.trim();
            const r = ROLES.find((x) => x.id === _editRoleId);
            const currentPerms = Array.isArray(r?.permissions) ? r.permissions : [];
            // Kalau permissions saat ini ["all"], kunci — jangan bisa diubah via checklist
            const checked = currentPerms.includes('all')
              ? ['all']
              : [...document.getElementById('er-perms').querySelectorAll('input:checked')].map((el) => el.value);
            if (!_editRoleId && !nama) { toast('Nama role wajib diisi', 'error'); return; }
            const btn = document.getElementById('er-save-btn');
            btn.disabled = true; btn.textContent = 'Menyimpan...';
            try {
              if (_editRoleId) {
                await api('PUT', `/roles/${_editRoleId}`, { nama, permissions: checked });
                toast('Role diperbarui');
              } else {
                await api('POST', '/roles', { nama, permissions: checked });
                toast('Role ditambahkan');
              }
              await loadRoles();
              cModal('mo-edit-role');
            } catch (e) { toast(e.message || 'Gagal simpan role', 'error'); }
            btn.disabled = false; btn.textContent = 'Simpan';
          }

