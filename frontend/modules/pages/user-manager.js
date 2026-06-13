          // ── USER MANAGER ──
          let USERS = [], ROLES = [], _editUserId = null, _editRoleId = null;

          const ALL_PERMISSIONS = [
            { key: 'dashboard', label: 'Dashboard' },
            { key: 'penjualan', label: 'Penjualan' },
            { key: 'timeline', label: 'Timeline (lihat)' },
            { key: 'timeline_cs_actions', label: 'Timeline — Aksi CS' },
            { key: 'timeline_design_actions', label: 'Timeline — Aksi Design' },
            { key: 'timeline_production_actions', label: 'Timeline — Aksi Produksi' },
            { key: 'tasks', label: 'Checklist & Deadline Order' },
            { key: 'pelanggan', label: 'Pelanggan' },
            { key: 'keuangan', label: 'Keuangan' },
            { key: 'pengadaan', label: 'Pengadaan' },
            { key: 'database', label: 'Bahan Baku' },
            { key: 'supplier', label: 'Supplier' },
            { key: 'produk', label: 'Produk' },
            { key: 'calc', label: 'Calculator' },
            { key: 'katalog', label: 'Katalog Publik' },
            { key: 'absensi', label: 'Absensi' },
            { key: 'settings', label: 'Settings' },
            { key: 'marketing', label: 'Marketing (Leads, Portfolio, Blog, Media)' },
            { key: 'user_manager', label: 'User Manager' },
          ];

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
            const isAdminRole = isAll; // hanya role dengan ["all"] yang permissions-nya dikunci
            if (isAdminRole) {
              // Admin: permissions dikunci karena pakai ["all"]
              permsEl.innerHTML = `<div style="font-size:12px;color:var(--text3);padding:8px 0">Role ini memiliki akses penuh ke semua fitur — permissions tidak dapat diubah.</div>`;
            } else {
              permsEl.innerHTML = ALL_PERMISSIONS.map((p) => `
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;padding:4px 0">
                  <input type="checkbox" value="${p.key}" ${perms.includes(p.key) ? 'checked' : ''} style="width:14px;height:14px">
                  ${esc(p.label)}
                </label>`).join('');
            }
            oModal('mo-edit-role');
          }

          function openAddRoleModal() {
            _editRoleId = null;
            document.getElementById('er-title').textContent = 'Tambah Role';
            document.getElementById('er-nama').value = '';
            document.getElementById('er-nama').disabled = false;
            document.getElementById('er-perms').innerHTML = ALL_PERMISSIONS.map((p) => `
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;padding:4px 0">
                <input type="checkbox" value="${p.key}" style="width:14px;height:14px">
                ${esc(p.label)}
              </label>`).join('');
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

