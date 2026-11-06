          // ── PERMISSION HELPERS ──
          // Mapping child/granular permission to parent modules for backward compatibility
          const CHILD_IMPLIES_PARENT = {
            'penjualan:view': 'penjualan',
            'penjualan:see_financial_summary': 'penjualan:view',
            'penjualan:create': 'penjualan',
            'penjualan:set_custom_deadline': 'penjualan:create',
            'penjualan:edit': 'penjualan',
            'penjualan:discount': 'penjualan:edit',
            'penjualan:price_override': 'penjualan:edit',
            'penjualan:change_cs': 'penjualan:edit',
            'penjualan:delete': 'penjualan',
            'penjualan:void': 'penjualan:delete',
            'penjualan:payments': 'penjualan',
            'penjualan:refund': 'penjualan:payments',
            'penjualan:documents': 'penjualan',
            'penjualan:print_sph': 'penjualan:documents',
            'penjualan:export': 'penjualan',
            'timeline:view': 'timeline',
            'timeline:cs_actions': 'timeline:view',
            'timeline:design_actions': 'timeline:view',
            'timeline:upload_proof': 'timeline:design_actions',
            'timeline:approve_design': 'timeline:design_actions',
            'timeline:revision_request': 'timeline:cs_actions',
            'timeline:production_actions': 'timeline:view',
            'timeline:spk_manage': 'timeline:production_actions',
            'timeline:production_photo': 'timeline:production_actions',
            'timeline:material_audit': 'timeline:production_actions',
            'timeline:checklist_edit': 'timeline:view',
            'timeline:set_deadline': 'timeline:checklist_edit',
            'timeline:print_spk': 'timeline:view',
            'timeline:upload_attachment': 'timeline:view',
            'timeline:reopen': 'timeline:view',
            'timeline_cs_actions': 'timeline:cs_actions',
            'timeline_design_actions': 'timeline:design_actions',
            'timeline_production_actions': 'timeline:production_actions',
            'tasks': 'timeline:checklist_edit',
            'database:view': 'database',
            'database:see_hpp': 'database:view',
            'database:create': 'database',
            'database:edit': 'database',
            'database:edit_price': 'database:edit',
            'database:stock_adjust': 'database',
            'database:stock_in': 'database:stock_adjust',
            'database:stock_out': 'database:stock_adjust',
            'supplier:view': 'supplier',
            'supplier:manage': 'supplier:view',
            'supplier:prices': 'supplier:manage',
            'calc:view': 'calc',
            'calc:see_hpp': 'calc:view',
            'calc:edit_margin': 'calc:view',
            'calc:save_product': 'calc:view',
            'calc:save_template': 'calc:view',
            'produk:view': 'produk',
            'produk:create': 'produk:view',
            'produk:edit': 'produk:view',
            'produk:delete': 'produk:view',
            'katalog:view': 'katalog',
            'katalog:edit_price': 'katalog:view',
            'keuangan:view': 'keuangan',
            'keuangan:see_laba': 'keuangan:view',
            'keuangan:see_cashflow': 'keuangan:view',
            'keuangan:transactions_view': 'keuangan:view',
            'keuangan:transactions_create': 'keuangan:transactions_view',
            'keuangan:cash_in': 'keuangan:transactions_view',
            'keuangan:cash_out': 'keuangan:transactions_view',
            'keuangan:journal_manage': 'keuangan:view',
            'keuangan:journal_post': 'keuangan:journal_manage',
            'keuangan:journal_edit': 'keuangan:journal_manage',
            'keuangan:period_closing': 'keuangan:view',
            'pengadaan:view': 'pengadaan',
            'pengadaan:create': 'pengadaan:view',
            'pengadaan:approve': 'pengadaan:view',
            'payables:view': 'keuangan',
            'payables:pay': 'payables:view',
            'pelanggan:view': 'pelanggan',
            'pelanggan:manage': 'pelanggan:view',
            'pelanggan:export': 'pelanggan:view',
            'pelanggan:piutang_aging': 'pelanggan:view',
            // Absensi & HR tidak berjenjang: setiap kunci langsung di bawah
            // modulnya. Dengan jenjang lama, "lihat absensi diri" ikut memberi
            // "kelola absensi semua orang" dan "lihat rekap gaji" ikut memberi
            // "kunci & bayar gaji". Wajib sinkron dengan worker/index.js.
            'absensi:view': 'absensi',
            'absensi:manage_all': 'absensi',
            'absensi:import': 'absensi',
            'absensi:view_payroll': 'absensi',
            'absensi:edit_clock': 'absensi',
            'user_manager:manage': 'user_manager',
            'user_manager:roles': 'user_manager:manage',
            'settings:manage': 'settings',
            'settings:print_format': 'settings:manage',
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
            'hr:view': 'hr',
            'hr:employee_manage': 'hr',
            'hr:payroll_view': 'hr',
            'hr:payroll_process': 'hr',
            'hr:leave_manage': 'hr',
            'hr:overtime_manage': 'hr',
            'hr:loan_manage': 'hr',
            'hr:kpi_view': 'hr',
          };

          function hasPermission(perm) {
            if (!_userPermissions || !Array.isArray(_userPermissions)) return false;
            // Halaman self-service (HR: cuti, lembur, kasbon, slip milik sendiri)
            // terbuka untuk setiap akun yang login; datanya dibatasi di Worker.
            if (perm === 'self_service') return true;
            if (_userPermissions.includes('all')) return true;
            if (_userPermissions.includes(perm)) return true;

            // Direct check: if perm is a parent module (e.g. 'penjualan'), check if user has any child 'penjualan:*'
            if (!perm.includes(':')) {
              const hasChild = _userPermissions.some(p => p.startsWith(perm + ':') || CHILD_IMPLIES_PARENT[p] === perm);
              if (hasChild) return true;
            }

            // Recursive reverse check: if perm is granular (e.g. 'portfolio:manage'), walk up parent chain until match found
            let curr = perm;
            while (curr) {
              const parent = CHILD_IMPLIES_PARENT[curr];
              if (parent) {
                if (_userPermissions.includes(parent)) return true;
                curr = parent;
              } else {
                if (curr.includes(':')) {
                  const prefix = curr.split(':')[0];
                  if (_userPermissions.includes(prefix)) return true;
                }
                break;
              }
            }

            return false;
          }

          function can(perm) {
            return hasPermission(perm);
          }
          window.can = can;

          // Izin EKSAK — cermin hasExactPerm di worker/modules/hr-common.js: 'all', modul
          // induknya ('penjualan' untuk 'penjualan:refund'), atau kunci itu sendiri. Dipakai
          // untuk aksi yang Worker periksa eksak (refund, tulis keuangan). hasPermission di
          // atas berjalan naik ke induk, jadi pemegang 'penjualan:payments' ikut lolos
          // 'penjualan:refund' — tombolnya muncul lalu Worker menolak.
          function hasExactPermission(perm) {
            if (!Array.isArray(_userPermissions)) return false;
            if (_userPermissions.includes('all') || _userPermissions.includes(perm)) return true;
            const idx = perm.indexOf(':');
            return idx > 0 && _userPermissions.includes(perm.slice(0, idx));
          }
          window.hasExactPermission = hasExactPermission;

          // Akun gaji, piutang kasbon, hutang gaji: hanya pemegang izin payroll yang boleh
          // mencatat, dan teks aslinya (nama penerima) disimpan di HR, bukan di memo jurnal
          // — cermin worker/modules/gaji-manual.js. Upah harian (5-2001/5-2002) tidak termasuk.
          const AKUN_GAJI = ['5-4001', '1-1500', '2-1004'];
          window.AKUN_GAJI = AKUN_GAJI;
          window.isAkunGaji = (kode) => AKUN_GAJI.includes(String(kode || ''));
          window.bolehAkunGaji = () => hasExactPermission('hr:payroll_process');

          // ── Gaji manual per karyawan (10 Okt 2026) ──
          // Editor baris "karyawan + nominal": Kas Keluar/Masuk akun gaji dan Tautkan/Pecah di
          // HR → Gaji Manual. Elemen yang dipakai: #<prefix>-krw-list (baris) dan
          // #<prefix>-krw-total (jumlah). Worker memeriksa ulang semuanya (gaji-manual.js).
          const _gajiKrw = {};
          function gajiKrwMount(prefix, { employees = [], rows = [], fixedTotal = null, onChange = null } = {}) {
            _gajiKrw[prefix] = {
              employees,
              rows: rows.length ? rows.map(r => ({ employee_id: r.employee_id || '', nominal: r.nominal ?? '' })) : [{ employee_id: '', nominal: '' }],
              fixedTotal,
              onChange,
            };
            gajiKrwRender(prefix);
          }
          function gajiKrwRender(prefix) {
            const st = _gajiKrw[prefix];
            const list = document.getElementById(`${prefix}-krw-list`);
            if (!st || !list) return;
            const opsi = (pilih) => ['<option value="">— Pilih karyawan —</option>', ...st.employees.map(e =>
              `<option value="${esc(e.id)}"${e.id === pilih ? ' selected' : ''}>${esc(e.nama || 'Karyawan')}${e.keluar ? ' (sudah keluar)' : ''}</option>`)].join('');
            list.innerHTML = st.rows.map((r, i) => `
              <div class="gaji-krw-row">
                <select class="inp" aria-label="Karyawan" onchange="gajiKrwSet('${prefix}', ${i}, 'employee_id', this.value)">${opsi(r.employee_id)}</select>
                <div class="rp-wrap"><span class="rp-prefix">Rp</span><input class="inp" type="number" min="1" step="1" inputmode="numeric" placeholder="0" aria-label="Nominal" value="${esc(String(r.nominal ?? ''))}" oninput="gajiKrwSet('${prefix}', ${i}, 'nominal', this.value)"></div>
                <button type="button" class="btn-icon" aria-label="Hapus baris" onclick="gajiKrwDel('${prefix}', ${i})"${st.rows.length === 1 ? ' disabled' : ''}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
              </div>`).join('');
            gajiKrwSum(prefix);
          }
          function gajiKrwSet(prefix, i, key, val) {
            const st = _gajiKrw[prefix];
            if (!st || !st.rows[i]) return;
            st.rows[i][key] = val;
            gajiKrwSum(prefix);
          }
          function gajiKrwAdd(prefix) {
            const st = _gajiKrw[prefix];
            if (!st) return;
            st.rows.push({ employee_id: '', nominal: '' });
            gajiKrwRender(prefix);
          }
          function gajiKrwDel(prefix, i) {
            const st = _gajiKrw[prefix];
            if (!st || st.rows.length <= 1) return;
            st.rows.splice(i, 1);
            gajiKrwRender(prefix);
          }
          function gajiKrwSum(prefix) {
            const st = _gajiKrw[prefix];
            if (!st) return 0;
            const total = st.rows.reduce((acc, r) => acc + (Number(r.nominal) || 0), 0);
            const el = document.getElementById(`${prefix}-krw-total`);
            if (el) el.textContent = st.fixedTotal != null ? `${idr(total)} dari ${idr(st.fixedTotal)}` : idr(total);
            if (st.onChange) st.onChange(total);
            return total;
          }
          /** → { rows: [{employee_id, nominal}], total } atau { error } */
          function gajiKrwRead(prefix) {
            const st = _gajiKrw[prefix];
            if (!st) return { error: 'Form karyawan belum siap — tutup lalu buka lagi' };
            const rows = [];
            const seen = new Set();
            for (const r of st.rows) {
              if (!r.employee_id) return { error: 'Pilih karyawan di setiap baris' };
              if (seen.has(r.employee_id)) return { error: 'Karyawan yang sama dipilih dua kali — gabungkan nominalnya' };
              seen.add(r.employee_id);
              const n = Number(r.nominal);
              if (!Number.isInteger(n) || n <= 0) return { error: 'Nominal tiap karyawan harus bilangan bulat lebih dari 0' };
              rows.push({ employee_id: r.employee_id, nominal: n });
            }
            const total = rows.reduce((acc, r) => acc + r.nominal, 0);
            if (st.fixedTotal != null && total !== Math.round(st.fixedTotal)) {
              return { error: `Jumlah per karyawan ${idr(total)} — harus sama dengan ${idr(st.fixedTotal)}` };
            }
            return { rows, total };
          }
          /** Profil karyawan untuk editor: GET /hr/employees (pemegang izin payroll punya direktori). */
          async function gajiKrwEmployees(tanggal) {
            const list = await api('GET', '/hr/employees');
            const hari = String(tanggal || '').slice(0, 10);
            return (Array.isArray(list) ? list : [])
              .map(e => ({ id: e.id, nama: e.nama || e.app_users?.nama || 'Karyawan', keluar: Boolean(e.exit_date && hari && String(e.exit_date).slice(0, 10) < hari) }))
              .sort((a, b) => Number(a.keluar) - Number(b.keluar) || a.nama.localeCompare(b.nama, 'id'));
          }
          Object.assign(window, { gajiKrwMount, gajiKrwSet, gajiKrwAdd, gajiKrwDel, gajiKrwRead, gajiKrwSum, gajiKrwEmployees });

          function applyPermissions(scope = document) {
            if (!scope || typeof scope.querySelectorAll !== 'function') return;
            scope.querySelectorAll('[data-perm]').forEach(el => {
              const p = el.dataset.perm;
              if (p) {
                el.style.display = can(p) ? '' : 'none';
              }
            });
          }
          window.applyPermissions = applyPermissions;

          function isAdmin() { return _userPermissions.includes('all'); }

          // Uang order (nilai, harga item, pembayaran, SPH) — aturan yang sama dengan Worker
          // (worker/modules/order-money.js), yang juga menyensor responsnya untuk peran lain.
          function bolehLihatUangOrder() { return hasPermission('penjualan') || hasPermission('keuangan'); }

          // Default permissions fallback (untuk token lama)
          const _DEFAULT_PERMISSIONS = {
            admin: ['all'],
            cs: ['dashboard', 'penjualan', 'timeline', 'timeline_cs_actions', 'pelanggan', 'produk', 'calc', 'katalog', 'tasks'],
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
          // Pagar pembulatan: hasil pembagian (harga per satuan turunan, proporsi area/panjang)
          // wajib dibulatkan 2 desimal sebelum dipakai/disimpan — jangan biarkan desimal
          // tak berujung (mis. harga/vol) nyasar ke order_items.harga_satuan lalu ke jurnal.
          function round2(n) {
            const v = Number(n) || 0;
            return Math.round(v * 100) / 100;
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
            Akrilik: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M21 9H3"/><path d="M21 15H3"/></svg>`,
            Besi: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 8 4 4-4 4"/><path d="M2 12h20"/><path d="m6 8-4 4 4 4"/></svg>`,
            PVC: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/></svg>`,
            Listrik: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>`,
            Sticker: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>`,
            Jasa: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/></svg>`,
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
              success: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M20 6 9 17l-5-5"/></svg>`,
              error:   `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>`,
              warn:    `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
              info:    `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`,
            };
            const icon = icons[type] || icons.info;
            // Pesan dipasang sebagai TEKS. Isinya sering berasal dari server
            // (pesan error, warning payroll berisi nama karyawan dari file XLS),
            // jadi innerHTML di sini adalah celah XSS.
            el.innerHTML = icon;
            const textEl = document.createElement('span');
            textEl.textContent = msg == null ? '' : String(msg);
            el.appendChild(textEl);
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
            // Panel yang sedang terbuka ikut diperbarui — dulu hanya badge, jadi notifikasi
            // baru baru terlihat setelah panel ditutup lalu dibuka lagi.
            if (isNotifPanelOpen()) renderNotificationList();
            popNotifikasiBaru(_notifications);
          }

          // ── Notifikasi baru: kartu melayang di dekat lonceng (pemilik 6 Nov 2026) ──
          // Hanya notifikasi yang BARU masuk sesudah pengambilan pertama — yang sudah ada saat
          // aplikasi dibuka tidak dimunculkan. Hilang sendiri sesudah NOTIF_POP_MS; garis tipis di
          // bawah kartu mundur menandai sisa waktunya (animasi CSS — kartu ditutup saat animasinya
          // selesai). Lebih dari satu = tumpukan kartu: hanya kartu depan yang menghitung mundur,
          // yang di belakang menunggu giliran. Hitungan berhenti selama kursor di atas tumpukan
          // (tumpukan terbuka jadi daftar, tombol silang muncul) dan selama tab ERP tidak sedang
          // difokus. Tab tersembunyi: tidak dimunculkan dan belum dianggap terlihat, jadi muncul
          // begitu tab dibuka lagi. Panel lonceng terbuka: tidak perlu.
          const NOTIF_POP_MS = 6000;
          const NOTIF_POP_MAX = 3;
          const _notifTerlihat = new Set();
          let _notifSiap = false;
          function popNotifikasiBaru(items) {
            if (!_notifSiap) {
              items.forEach(n => { if (n?.id) _notifTerlihat.add(n.id); });
              _notifSiap = true;
              return;
            }
            const baru = items.filter(n => n?.id && !n.read && !_notifTerlihat.has(n.id));
            if (!baru.length || document.visibilityState !== 'visible') return;
            baru.forEach(n => _notifTerlihat.add(n.id));
            if (isNotifPanelOpen()) return;
            // Terlama dulu, supaya yang terbaru berakhir paling atas; kelebihan diringkas.
            const urut = [...baru].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
            const tampil = urut.slice(-NOTIF_POP_MAX);
            const lain = urut.length - tampil.length;
            tampil.forEach((n, i) => tampilkanNotifPop(n, i === tampil.length - 1 ? lain : 0));
          }
          function tampilkanNotifPop(n, lain = 0) {
            let wrap = document.getElementById('notif-pop-wrap');
            if (!wrap) {
              wrap = document.createElement('div');
              wrap.id = 'notif-pop-wrap';
              wrap.className = 'notif-pop-wrap';
              wrap.setAttribute('role', 'status');
              wrap.setAttribute('aria-live', 'polite');
              document.body.appendChild(wrap);
            }
            const { icon, color } = getNotifIcon(n);
            const el = document.createElement('div');
            el.className = 'notif-pop';
            el.dataset.id = n.id;
            el.style.setProperty('--ic', color);
            el.style.setProperty('--notif-pop-ms', `${NOTIF_POP_MS}ms`);
            el.innerHTML = `
              <button type="button" class="notif-pop-main">
                <span class="tb-notif-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></span>
                <span class="notif-pop-teks">
                  <span class="notif-pop-judul">${escapeHtml(n.title || 'Notifikasi')}</span>
                  ${n.body ? `<span class="notif-pop-isi">${escapeHtml(n.body)}</span>` : ''}
                  ${lain > 0 ? `<span class="notif-pop-lain">+${lain} notifikasi lain di lonceng</span>` : ''}
                </span>
              </button>
              <button type="button" class="notif-pop-tutup" aria-label="Tutup notifikasi"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
              <span class="notif-pop-sisa" aria-hidden="true"></span>`;
            const tutup = () => {
              if (el.classList.contains('is-keluar')) return;
              el.classList.add('is-keluar');
              delete el.dataset.urut;
              aturTumpukanNotifPop();
              setTimeout(() => { el.remove(); aturTumpukanNotifPop(); }, 180);
            };
            el.querySelector('.notif-pop-main').addEventListener('click', () => {
              tutup();
              markNotificationRead(n.id);
              Promise.resolve(openNotificationTarget(n)).catch(() => {});
            });
            el.querySelector('.notif-pop-tutup').addEventListener('click', tutup);
            el.querySelector('.notif-pop-sisa').addEventListener('animationend', tutup);
            wrap.prepend(el);
            while (wrap.children.length > NOTIF_POP_MAX) wrap.lastElementChild.remove();
            aturTumpukanNotifPop();
            notifPopFokus();
          }
          // Kartu di belakang setinggi kartu depan selama tumpukan tertutup — tanpa ini kartu
          // belakang yang lebih tinggi menyembul jauh di bawah kartu depan.
          // data-urut: 0 = kartu depan (satu-satunya yang menghitung mundur), 1–2 = di belakangnya.
          function aturTumpukanNotifPop() {
            const wrap = document.getElementById('notif-pop-wrap');
            if (!wrap) return;
            const kartu = [...wrap.querySelectorAll('.notif-pop:not(.is-keluar)')];
            kartu.forEach((k, i) => { k.dataset.urut = String(i); });
            wrap.dataset.jumlah = String(kartu.length);
            if (kartu[0]) wrap.style.setProperty('--notif-depan-h', `${kartu[0].offsetHeight}px`);
          }
          // Hitungan mundur hanya berjalan selama tab ERP terlihat DAN difokus.
          function notifPopFokus() {
            const wrap = document.getElementById('notif-pop-wrap');
            if (wrap) wrap.classList.toggle('is-jeda', !(document.visibilityState === 'visible' && document.hasFocus()));
          }
          window.addEventListener('focus', notifPopFokus);
          window.addEventListener('blur', notifPopFokus);
          document.addEventListener('visibilitychange', notifPopFokus);
          function tutupSemuaNotifPop() {
            document.getElementById('notif-pop-wrap')?.replaceChildren();
          }
          function isNotifPanelOpen() {
            const dd = document.getElementById('tb-dd-notif');
            return !!dd && dd.style.display !== 'none';
          }
          function getUnreadCount() {
            return _notifications.filter(n => !n.read).length;
          }
          function renderNotificationBadge() {
            const badge = document.getElementById('tb-notif-badge');
            if (!badge) return;
            // Dot indicator aja (ada notif belum dibaca / nggak) — bukan angka, biar konsisten
            // sama ukuran CSS-nya (7x7px, didesain sbg dot, bukan wadah teks).
            badge.style.display = getUnreadCount() > 0 ? '' : 'none';
          }
          function escapeHtml(str) {
            return String(str || '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#39;');
          }

          // Kamus Sinonim & Singkatan Percetakan/Manufaktur (QoL Search Engine)
          const PRINTING_SYNONYMS = [
            ['stiker', 'sticker', 'stikres'],
            ['akrilik', 'acrylic', 'mc'],
            ['banner', 'flexi', 'spanduk', 'mmt'],
            ['vandel', 'plakat', 'trophy', 'tropy'],
            ['nota', 'kwitansi', 'invoice', 'bon'],
            ['kaos', 'tshirt', 't-shirt', 'baju'],
            ['neonbox', 'neon box'],
            ['huruf timbul', 'letter', 'channel letter'],
            ['inch', 'in', 'inci', 'inche', 'inches', '"'],
            ['transparan', 'bening'],
          ];

          function _getSynonyms(tok) {
            const t = String(tok || '').toLowerCase();
            if (!t) return [t];
            const group = PRINTING_SYNONYMS.find(g => g.some(s => s.toLowerCase() === t));
            return group ? group.map(s => s.toLowerCase()) : [t];
          }

          function smartMatch(text, query) {
            if (!query || !String(query).trim()) return true;
            if (!text) return false;

            const tStr = String(text);
            const qStr = String(query).trim();

            const tLower = tStr.toLowerCase();
            const qLower = qStr.toLowerCase();

            if (tLower.includes(qLower)) return true;

            const norm = (str) =>
              str
                .replace(/(\d+)\s*["”']/g, '$1inch $1 inch $1"')
                .replace(/(\d+)\s*x\s*(\d+)/gi, '$1x$2 $1 x $2')
                .replace(/(\d+)\s*(inch|in|inci|inches|mm|cm|m|gsm|ply|gr|g|kg|pcs|lembar|lbr|pack|pck|bks|ktk|box|rol|roll|liter|ml|v|w|a|hz|k|oz|pt|px)\b/gi, '$1$2 $1 $2');

            const tNorm = norm(tLower);
            const qTokens = qLower.split(/\s+/).filter(Boolean);

            return qTokens.every((tok) => {
              const syns = _getSynonyms(tok);
              return syns.some((s) => {
                if (tLower.includes(s) || tNorm.includes(s)) return true;
                const tokNorm = norm(s);
                return tLower.includes(tokNorm) || tNorm.includes(tokNorm);
              });
            });
          }
          window.smartMatch = smartMatch;

          function highlightMatch(text, query) {
            if (!text) return '';
            const rawStr = String(text);
            if (!query || !String(query).trim()) return escapeHtml(rawStr);

            const qTokens = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
            if (!qTokens.length) return escapeHtml(rawStr);

            const patterns = new Set();
            qTokens.forEach((tok) => {
              _getSynonyms(tok).forEach((s) => {
                if (s && s.length >= 1) patterns.add(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
              });
            });

            const sortedPatterns = Array.from(patterns).sort((a, b) => b.length - a.length);
            if (!sortedPatterns.length) return escapeHtml(rawStr);

            const regex = new RegExp(`(${sortedPatterns.join('|')})`, 'gi');
            const parts = rawStr.split(regex);
            return parts
              .map((part) => {
                if (!part) return '';
                if (regex.test(part)) {
                  return `<mark class="sh-hl">${escapeHtml(part)}</mark>`;
                }
                return escapeHtml(part);
              })
              .join('');
          }
          window.highlightMatch = highlightMatch;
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
            const opt = { day: 'numeric', month: 'short' };
            if (d.getFullYear() !== now.getFullYear()) opt.year = 'numeric';
            return d.toLocaleDateString('id-ID', opt);
          }
          // Notifikasi CRM (follow-up, ringkasan pagi, lead web) ikut tampil di bell ERP
          // untuk user yang sama; tujuannya halaman CRM, bukan Timeline ERP.
          const CRM_URL = 'https://crm.lacosindonesia.com/';
          function getNotifLink(n) {
            if (!n) return '#';
            if (n.type === 'order' && n.ref_id) return `#timeline&id=${n.ref_id}`;
            if (n.type === 'subscription_due') return '#keuangan&tab=langganan';
            if (n.type === 'closing_harian' || n.type === 'closing_selisih') return '#closing';
            if (n.type === 'crm_lead') return `${CRM_URL}#contacts?filter=new`;
            if (n.type === 'crm_followup' || n.type === 'crm_digest') return `${CRM_URL}#tasks`;
            return '#';
          }
          // Buka order dari notifikasi / push. Desainer & produksi tidak punya izin
          // `penjualan`, jadi jalur utamanya Timeline (sama dengan klik kartu di board).
          async function openOrderFromNotif(id) {
            if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return;
            if (hasPermission('timeline') && typeof openOrdFromTimeline === 'function') {
              if (document.querySelector('.page.on')?.id !== 'page-timeline') await go('timeline');
              return openOrdFromTimeline(id);
            }
            if (hasPermission('penjualan') && typeof openOrd === 'function') {
              if (document.querySelector('.page.on')?.id !== 'page-penjualan') await go('penjualan');
              return openOrd(id);
            }
          }
          window.openOrderFromNotif = openOrderFromNotif;
          // Closing Harian di tanggal tertentu (notifikasi / push / tautan ?closing=).
          // Tanggal tak valid → hari ini. Tanpa izin closing: diam, seperti tab langganan.
          function openClosingHarian(tanggal) {
            if (!hasPermission('keuangan:closing_harian')) return;
            window.__closingTanggal = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || '')) ? tanggal : null;
            return go('closing');
          }
          window.openClosingHarian = openClosingHarian;
          function openNotificationTarget(n) {
            if (!n) return;
            if (n.type === 'order') return openOrderFromNotif(n.ref_id);
            if (n.type === 'subscription_due') {
              if (!hasPermission('keuangan')) return;
              window.__keuTabAwal = 'langganan';
              return go('keuangan');
            }
            // Pengingat closing & selisih kas: ref_id = tanggal closing-nya.
            if (n.type === 'closing_harian' || n.type === 'closing_selisih') return openClosingHarian(n.ref_id);
            const href = getNotifLink(n);
            if (href.startsWith('http')) window.open(href, '_blank', 'noopener');
          }
          // Ikon + warna badge per-intent, diturunkan dari judul (event order).
          // Fallback aman ke lonceng bila judul tak dikenali. Path = Lucide.
          function getNotifIcon(n) {
            const t = ((n && n.title) || '').toLowerCase();
            const I = {
              design:   '<path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
              revisi:   '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
              produksi: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
              selesai:  '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
              jadwal:   '<path d="M16 14v2.2l1.6 1"/><path d="M16 2v4"/><path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M3 10h5"/><path d="M8 2v4"/><circle cx="16" cy="16" r="6"/>',
              kas:      '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
              bell:     '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
            };
            if (t.includes('revisi')) return { icon: I.revisi, color: 'var(--st-orange)' };
            if (t.includes('desain')) return { icon: I.design, color: 'var(--st-blue)' };
            if (t.includes('selesai')) return { icon: I.selesai, color: 'var(--st-green)' };
            if (t.includes('produksi')) return { icon: I.produksi, color: 'var(--st-purple)' };
            if (t.includes('jadwal') || t.includes('pemasangan')) return { icon: I.jadwal, color: 'var(--st-sky)' };
            if (n && n.type === 'subscription_due') return { icon: I.jadwal, color: 'var(--warning)' };
            if (n && n.type === 'closing_selisih') return { icon: I.kas, color: 'var(--warning)' };
            if (n && n.type === 'closing_harian') return { icon: I.kas, color: 'var(--accent)' };
            return { icon: I.bell, color: 'var(--accent)' };
          }
          // Diambil di latar (boot, realtime, polling) — kegagalan tidak boleh memunculkan toast.
          let _notifSeq = 0;
          async function refreshNotifications() {
            const seq = ++_notifSeq;
            try {
              const rows = await api('GET', '/notifications', null, { silent: true });
              // Respons lama yang datang belakangan tidak menimpa yang baru; null = sesi habis.
              if (seq !== _notifSeq || rows === null) return;
              setNotifications(Array.isArray(rows) ? rows : []);
            } catch {
              // silent
            }
          }
          let _notifTimer = null;
          function startNotificationPolling() {
            stopNotificationPolling();
            // Notifikasi dari cron (tagihan langganan, CRM) tidak memicu realtime order.
            _notifTimer = setInterval(() => {
              if (document.visibilityState === 'visible') refreshNotifications();
            }, 60000);
          }
          function stopNotificationPolling() {
            clearInterval(_notifTimer);
            _notifTimer = null;
          }
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && _notifTimer) refreshNotifications();
          });
          function resetNotifications() {
            stopNotificationPolling();
            _notifSeq++;
            _notifications = [];
            _notifTerlihat.clear();
            _notifSiap = false;
            tutupSemuaNotifPop();
            renderNotificationBadge();
            const list = document.getElementById('tb-notif-list');
            if (list) list.innerHTML = '<div class="empty-sm">Tidak ada notifikasi baru</div>';
          }
          function renderNotificationList() {
            const list = document.getElementById('tb-notif-list');
            if (!list) return;
            const items = _notifications;
            if (!items.length) {
              list.innerHTML = '<div class="empty-sm">Tidak ada notifikasi baru</div>';
              return;
            }
            list.innerHTML = items
              .map((n) => {
                const { icon, color } = getNotifIcon(n);
                const unread = !n.read;
                return `
              <a class="tb-notif-item ${unread ? 'unread' : 'read'}" data-id="${escapeHtml(n.id)}" href="${escapeHtml(getNotifLink(n))}" data-notif-link>
                <div class="tb-notif-ic" style="--ic:${color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</svg></div>
                <div class="tb-notif-content">
                  <div class="tb-notif-title">${escapeHtml(n.title || 'Notifikasi')}</div>
                  <div class="tb-notif-body">${escapeHtml(n.body || '')}</div>
                  <div class="tb-notif-meta">${formatTime(n.created_at)}</div>
                </div>
                ${unread ? '<span class="tb-notif-dot"></span>' : ''}
              </a>
            `;
              })
              .join('');
            list.querySelectorAll('[data-notif-link]').forEach((el) => {
              el.addEventListener('click', (ev) => {
                ev.preventDefault();
                const id = el.dataset.id;
                const n = _notifications.find(x => x.id === id);
                if (id) markNotificationRead(id);
                closeTbDropdowns();
                Promise.resolve(openNotificationTarget(n)).catch(() => {});
              });
            });
          }
          async function markNotificationRead(id) {
            if (!id) return;
            try {
              await api('POST', `/notifications/${encodeURIComponent(id)}/read`, null, { silent: true });
              const idx = _notifications.findIndex(n => n.id === id);
              if (idx >= 0) {
                _notifications[idx] = { ..._notifications[idx], read: true };
                renderNotificationBadge();
                const item = document.querySelector(`.tb-notif-item[data-id="${CSS.escape(id)}"]`);
                if (item) {
                  item.classList.remove('unread');
                  item.classList.add('read');
                  const dot = item.querySelector('.tb-notif-dot');
                  if (dot) dot.remove();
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
          // opts.silent: request latar (notifikasi, push) — tanpa save-dot dan tanpa toast error.
          async function api(method, path, body = null, apiOpts = {}) {
            const silent = !!apiOpts.silent;
            if (!silent) setSaveDot('saving');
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
              if (!silent) {
                setSaveDot('saved');
                setTimeout(() => setSaveDot(''), 2000);
              }
              return data;
            } catch (e) {
              if (!silent) {
                setSaveDot('err');
                toast(e.message, 'error');
              }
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
              _userRoleCategory = data.roleCategory || null;
              _userNama = data.nama || data.email;
              _userAvatarUrl = data.avatar_url || null;
              _userPermissions = data.permissions || _DEFAULT_PERMISSIONS[_userRole] || ['dashboard'];
              document.getElementById('login-page').classList.remove('on');
              document.getElementById('loader-txt').textContent = 'Memuat data...';
              document.getElementById('app-loader').classList.remove('hide');
              await loadAll();
              showApp();
              document.getElementById('app-loader').classList.add('hide');
              startRefreshTimer();
              if (data.is_onboarded === false) {
                setTimeout(() => openOnboardingSplash(data), 500);
              }
            } catch (e) {
              errEl.textContent = e.message;
              errEl.classList.add('on');
            }
            btn.disabled = false;
            btn.innerHTML = 'Masuk';
          }

          async function toggleRegisterMode(isRegister) {
            const cardLogin = document.getElementById('login-card-login');
            const cardReg = document.getElementById('login-card-register');
            if (!cardLogin || !cardReg) return;
            if (isRegister) {
              cardLogin.style.display = 'none';
              cardReg.style.display = 'block';
              try {
                const res = await fetch(WORKER_URL + '/auth/roles');
                if (res.ok) {
                  const roles = await res.json();
                  if (Array.isArray(roles) && typeof csSetOptions === 'function') {
                    csSetOptions('r-role', roles.map(r => ({ val: r.id, label: r.nama })));
                  }
                }
              } catch {}
            } else {
              cardReg.style.display = 'none';
              cardLogin.style.display = 'block';
            }
          }

          async function doRegister() {
            const nama = document.getElementById('r-nama').value.trim();
            const email = document.getElementById('r-email').value.trim();
            const pass = document.getElementById('r-pass').value;
            const role_id = (document.getElementById('r-role')?.value || '').trim();
            const errEl = document.getElementById('reg-err');
            const succEl = document.getElementById('reg-succ');
            const btn = document.getElementById('r-btn');

            errEl.classList.remove('on');
            succEl.style.display = 'none';

            if (!nama || !email || !pass) {
              errEl.textContent = 'Nama, Email, dan Password wajib diisi';
              errEl.classList.add('on');
              return;
            }

            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Mendaftar...';

            try {
              const res = await fetch(WORKER_URL + '/auth/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nama, email, password: pass, role_id }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || 'Registrasi gagal');

              succEl.textContent = data.message || 'Pendaftaran berhasil! Akun Anda sedang dalam proses verifikasi Admin.';
              succEl.style.display = 'block';
              document.getElementById('r-nama').value = '';
              document.getElementById('r-email').value = '';
              document.getElementById('r-pass').value = '';
            } catch (e) {
              errEl.textContent = e.message;
              errEl.classList.add('on');
            }
            btn.disabled = false;
            btn.textContent = 'Daftar Akun Baru';
          }

          let _obFileSelected = null;

          function openOnboardingSplash(userData) {
            const modalEl = document.getElementById('mo-onboarding');
            if (!modalEl) return;
            document.getElementById('ob-nama').value = userData?.nama || _userNama || '';
            const prevEl = document.getElementById('ob-avatar-prev');
            if (prevEl) {
              prevEl.style.backgroundImage = '';
              prevEl.textContent = (userData?.nama || _userNama || '?').slice(0, 2).toUpperCase();
            }
            _obFileSelected = null;
            oModal('mo-onboarding');
          }
          window.openOnboardingSplash = openOnboardingSplash;

          function previewOnboardingAvatar(input) {
            if (!input.files || !input.files[0]) return;
            const file = input.files[0];
            _obFileSelected = file;
            const reader = new FileReader();
            reader.onload = function(e) {
              const prevEl = document.getElementById('ob-avatar-prev');
              if (prevEl) {
                prevEl.textContent = '';
                prevEl.style.backgroundImage = `url('${e.target.result}')`;
                prevEl.style.backgroundSize = 'cover';
                prevEl.style.backgroundPosition = 'center';
              }
            };
            reader.readAsDataURL(file);
          }
          window.previewOnboardingAvatar = previewOnboardingAvatar;

          async function saveOnboardingProfile() {
            const nama = document.getElementById('ob-nama').value.trim();
            if (!nama) { toast('Nama lengkap wajib diisi', 'error'); return; }
            const btn = document.getElementById('ob-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Mengunggah & Menyimpan...';
            try {
              let avatar_url = null;
              if (_obFileSelected) {
                const formData = new FormData();
                formData.append('file', _obFileSelected);
                formData.append('folder', 'avatars');
                const uploadRes = await fetch(WORKER_URL + '/media/upload', {
                  method: 'POST',
                  credentials: 'include',
                  headers: authHeaders({}, { fallback: true }),
                  body: formData
                });
                if (uploadRes.ok) {
                  const uploadData = await uploadRes.json();
                  avatar_url = uploadData.url || null;
                }
              }

              const res = await api('POST', '/users/profile', { nama, avatar_url });
              _userNama = res.nama || nama;
              toast('Profil berhasil diperbarui! Selamat datang.');
              cModal('mo-onboarding');
              renderTopNav();
            } catch (e) {
              toast('Gagal menyimpan profil: ' + (e.message || 'Error'), 'error');
            }
            btn.disabled = false;
            btn.textContent = 'Simpan & Lanjutkan ke Dashboard';
          }
          window.saveOnboardingProfile = saveOnboardingProfile;

          let _mpFileSelected = null;

          function openMyProfileModal() {
            const modalEl = document.getElementById('mo-my-profile');
            if (!modalEl) return;
            document.getElementById('mp-nama').value = _userNama || '';
            const prevEl = document.getElementById('mp-avatar-prev');
            if (prevEl) {
              if (typeof _userAvatarUrl !== 'undefined' && _userAvatarUrl && _userAvatarUrl.startsWith('http')) {
                prevEl.textContent = '';
                prevEl.style.backgroundImage = `url('${_userAvatarUrl}')`;
                prevEl.style.backgroundSize = 'cover';
                prevEl.style.backgroundPosition = 'center';
              } else {
                prevEl.style.backgroundImage = '';
                prevEl.textContent = (_userNama || '?').slice(0, 2).toUpperCase();
              }
            }
            _mpFileSelected = null;
            oModal('mo-my-profile');
          }
          window.openMyProfileModal = openMyProfileModal;

          function previewMyProfileAvatar(input) {
            if (!input.files || !input.files[0]) return;
            const file = input.files[0];
            _mpFileSelected = file;
            const reader = new FileReader();
            reader.onload = function(e) {
              const prevEl = document.getElementById('mp-avatar-prev');
              if (prevEl) {
                prevEl.textContent = '';
                prevEl.style.backgroundImage = `url('${e.target.result}')`;
                prevEl.style.backgroundSize = 'cover';
                prevEl.style.backgroundPosition = 'center';
              }
            };
            reader.readAsDataURL(file);
          }
          window.previewMyProfileAvatar = previewMyProfileAvatar;

          async function saveMyProfile() {
            const nama = document.getElementById('mp-nama').value.trim();
            if (!nama) { toast('Nama lengkap wajib diisi', 'error'); return; }
            const btn = document.getElementById('mp-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menyimpan...';
            try {
              let avatar_url = typeof _userAvatarUrl !== 'undefined' ? _userAvatarUrl : null;
              if (_mpFileSelected) {
                const formData = new FormData();
                formData.append('file', _mpFileSelected);
                formData.append('folder', 'avatars');
                const uploadRes = await fetch(WORKER_URL + '/media/upload', {
                  method: 'POST',
                  credentials: 'include',
                  headers: authHeaders({}, { fallback: true }),
                  body: formData
                });
                if (uploadRes.ok) {
                  const uploadData = await uploadRes.json();
                  avatar_url = uploadData.url || avatar_url;
                }
              }

              const res = await api('POST', '/users/profile', { nama, avatar_url });
              _userNama = res.nama || nama;
              if (res.avatar_url) _userAvatarUrl = res.avatar_url;
              toast('Profil berhasil diperbarui!');
              cModal('mo-my-profile');
              renderTopNav();
            } catch (e) {
              toast('Gagal menyimpan profil: ' + (e.message || 'Error'), 'error');
            }
            btn.disabled = false;
            btn.textContent = 'Simpan Perubahan';
          }
          window.saveMyProfile = saveMyProfile;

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
                    _userRoleCategory = data.roleCategory || null;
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
            const ddUser  = document.getElementById('tb-dd-user');
            const ddUserM = document.getElementById('tb-dd-user-mobile');
            const ddNotif = document.getElementById('tb-dd-notif');
            const userBtn = document.getElementById('tb-user-btn');
            const mobileBtn = document.getElementById('tb-user-btn-mobile');
            const notifBtn = document.getElementById('tb-notif-btn');
            if (ddUser) { ddUser.style.display = 'none'; ddUser.style.position = ''; ddUser.style.top = ''; ddUser.style.right = ''; ddUser.style.zIndex = ''; }
            if (ddUserM) ddUserM.style.display = 'none';
            if (ddNotif) ddNotif.style.display = 'none';
            if (userBtn) userBtn.classList.remove('open');
            if (mobileBtn) mobileBtn.classList.remove('open');
            if (notifBtn) { notifBtn.classList.remove('on'); notifBtn.setAttribute('aria-expanded', 'false'); }
          }
          function toggleTbUser() {
            const dd = document.getElementById('tb-dd-user');
            const btn = document.getElementById('tb-user-btn');
            const isOpen = dd && dd.style.display !== 'none';
            closeTbDropdowns();
            if (!isOpen && dd) { dd.style.display = ''; btn.classList.add('open'); }
          }
          function toggleTbUserMobile() {
            const dd = document.getElementById('tb-dd-user-mobile');
            const btn = document.getElementById('tb-user-btn-mobile');
            const isOpen = dd && dd.style.display !== 'none';
            closeTbDropdowns();
            if (!isOpen && dd) {
              dd.style.display = 'block';
              if (btn) btn.classList.add('open');
            }
          }
          window.toggleTbUserMobile = toggleTbUserMobile;
          function toggleTbNotif() {
            const dd = document.getElementById('tb-dd-notif');
            const btn = document.getElementById('tb-notif-btn');
            const isOpen = dd && dd.style.display !== 'none';
            closeTbDropdowns();
            if (!isOpen && dd) {
              dd.style.display = '';
              btn.classList.add('on');
              btn.setAttribute('aria-expanded', 'true');
              tutupSemuaNotifPop();
              renderNotificationList();
              renderPushPrompt();
              refreshNotifications().catch(() => {});
            }
          }
          // Satu request untuk semua (dulu satu POST per notifikasi, berurutan).
          async function tbNotifClear(btn) {
            if (btn?.disabled) return;
            if (btn) btn.disabled = true;
            try {
              const res = await api('POST', '/notifications/read-all');
              if (res) setNotifications(_notifications.map(n => ({ ...n, read: true })));
            } catch {
              // toast sudah ditampilkan api()
            } finally {
              if (btn) btn.disabled = false;
            }
            refreshNotifications();
          }
          async function doLogout() {
            clearTimeout(refreshTimer);
            // Lepas push perangkat ini SEBELUM sesi dicabut (DELETE /push/subscribe butuh login),
            // supaya user berikutnya di browser yang sama tidak menerima push user ini.
            if (typeof unsubscribePushForLogout === 'function') await unsubscribePushForLogout().catch(() => {});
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
            DD_WARNA = [];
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
              // Auto-inject search input bar if dropdown has at least 3 items and doesn't have one yet
              let si = dd.querySelector('.csel-search-inp');
              const items = dd.querySelectorAll('.csel-item');
              if (!si && items.length >= 3) {
                const searchWrap = document.createElement('div');
                searchWrap.className = 'csel-search-wrap';
                searchWrap.innerHTML = '<input class="csel-search-inp" placeholder="Cari..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" oninput="csSearch(this)" onclick="event.stopPropagation()">';
                dd.insertBefore(searchWrap, dd.firstChild);
                si = searchWrap.querySelector('.csel-search-inp');
              }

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
              // reset filter + fokus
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
            const dd = inp.closest('.csel-dd');
            if (!dd) return;
            dd.querySelectorAll('.csel-item').forEach(it => {
              const text = (it.textContent || '').toLowerCase();
              const val = (it.dataset.val || '').toLowerCase();
              it.style.display = (text.includes(q) || val.includes(q)) ? '' : 'none';
            });
          }
          function _cselHtml(id, options, val, style) {
            return _cselSearchHtml(id, options, val, style, 'Cari...');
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
            const searchBar = `<div class="csel-search-wrap"><input class="csel-search-inp" placeholder="${placeholder||'Cari...'}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" oninput="csSearch(this)" onclick="event.stopPropagation()"></div>`;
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

          let _ppnRateCache = null;
          let _ppnRateCacheTime = 0;
          let _ppnRateMuat = null;
          function _muatPpnRate(silent) {
            if (!_ppnRateMuat) {
              _ppnRateMuat = api('GET', '/finance/settings/ppn', null, { silent })
                .then((res) => {
                  if (res && res.ppn_rate) {
                    _ppnRateCache = res.ppn_rate;
                    _ppnRateCacheTime = Date.now();
                  }
                })
                .catch((e) => console.warn('[app-runtime] getPpnRate error:', e.message))
                .finally(() => { _ppnRateMuat = null; });
            }
            return _ppnRateMuat;
          }
          // Nilai tersimpan langsung dipakai; lebih tua dari 60 detik → disegarkan di belakang.
          // Dulu render modal order sesudah cache kedaluwarsa menunggu satu putaran ke server
          // dulu — tiap tambah item, bayar, atau ubah diskon. { segar: true } (dokumen cetak)
          // tetap menunggu nilai yang segar.
          async function getGlobalPpnRate(opts = {}) {
            if (_ppnRateCache === null || Date.now() - _ppnRateCacheTime >= 60000) {
              const ada = _ppnRateCache !== null;
              const muat = _muatPpnRate(ada && !opts.segar);
              if (!ada || opts.segar) await muat;
            }
            return _ppnRateCache !== null ? _ppnRateCache / 100 : 0.12; // 0.12 = cadangan
          }
          window.getGlobalPpnRate = getGlobalPpnRate;

          function invalidatePpnRateCache() {
            _ppnRateCache = null;
            _ppnRateCacheTime = 0;
          }
          window.invalidatePpnRateCache = invalidatePpnRateCache;

          function showLogin() {
            clearTimeout(refreshTimer);
            resetNotifications();
            closeTbDropdowns();
            // Realtime order tetap jalan setelah logout → toast status order muncul di layar
            // login dan tiap broadcast memicu request 401.
            if (typeof destroyTimelineRealtime === 'function') destroyTimelineRealtime();
            clearBearerAuth();
            currentEmail = '';
            _userRole = 'cs';
            _userRoleCategory = null;
            _userNama = '';
            _userPermissions = [];
            document.getElementById('app').style.display = 'none';
            document.getElementById('login-page').classList.add('on');
            // Resume countdown setelah refresh browser jika rate limit masih aktif
            const rlExpires = +localStorage.getItem(RATELIMIT_EXPIRES_KEY) || 0;
            const rlRemaining = Math.ceil((rlExpires - Date.now()) / 1000);
            if (rlRemaining > 0) startLoginCountdown(rlRemaining);
          }
