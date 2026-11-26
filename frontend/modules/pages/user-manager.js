          // ── USER MANAGER ──
          let USERS = [], ROLES = [], _editUserId = null, _editRoleId = null;

          const PERMISSION_GROUPS = [
            {
              cat: 'Penjualan & Kasir',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>`,
              items: [
                {
                  key: 'penjualan:view',
                  label: 'Lihat Daftar Order',
                  children: [
                    { key: 'penjualan:see_financial_summary', label: 'Lihat Total Omzet & Sisa Piutang Order' },
                  ]
                },
                {
                  key: 'penjualan:create',
                  label: 'Buat Order Baru',
                  children: [
                    { key: 'penjualan:set_custom_deadline', label: 'Set Deadline Darurat / Ekspres' },
                  ]
                },
                {
                  key: 'penjualan:edit',
                  label: 'Edit Order & Ukuran',
                  children: [
                    { key: 'penjualan:discount', label: 'Beri Diskon Khusus' },
                    { key: 'penjualan:price_override', label: 'Override Harga Satuan Katalog' },
                    { key: 'penjualan:change_cs', label: 'Ubah CS Penanggung Jawab Order' },
                  ]
                },
                {
                  key: 'penjualan:delete',
                  label: 'Batalkan / Hapus Order',
                  children: [
                    { key: 'penjualan:void', label: 'Void / Hapus Order Ber-DP & Lunas' },
                  ]
                },
                {
                  key: 'penjualan:payments',
                  label: 'Input Pembayaran & DP',
                  children: [
                    { key: 'penjualan:refund', label: 'Input Refund / Pengembalian Uang Pelanggan' },
                  ]
                },
                {
                  key: 'penjualan:documents',
                  label: 'Cetak SPK / Invoice / Nota',
                  children: [
                    { key: 'penjualan:print_sph', label: 'Cetak SPH / Penawaran Harga' },
                  ]
                },
                { key: 'penjualan:export', label: 'Export Rekap Penjualan (Excel/CSV)' },
              ]
            },
            {
              cat: 'Timeline & Work Order (SPK)',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
              items: [
                {
                  key: 'timeline:view',
                  label: 'Lihat Board Timeline & Status Order',
                  children: [
                    {
                      key: 'timeline:cs_actions',
                      label: 'Aksi CS (Kirim Revisi, Handover, Selesai)',
                      children: [
                        { key: 'timeline:revision_request', label: 'Ajukan Catatan Revisi Desain' },
                      ]
                    },
                    {
                      key: 'timeline:design_actions',
                      label: 'Aksi Desainer (Mulai Desain & Proofing)',
                      children: [
                        { key: 'timeline:upload_proof', label: 'Unggah File Proofing / Mockup Desain' },
                        { key: 'timeline:approve_design', label: 'Approve Desain & Kirim ke Produksi' },
                      ]
                    },
                    {
                      key: 'timeline:production_actions',
                      label: 'Aksi Produksi (Proses SPK & Finishing)',
                      children: [
                        { key: 'timeline:spk_manage', label: 'Kelola SPK & Instruksi Cetak Produksi' },
                        { key: 'timeline:production_photo', label: 'Unggah Foto Dokumentasi Hasil Produksi' },
                        { key: 'timeline:material_audit', label: 'Audit Pemakaian Bahan Baku (SPK Material)' },
                      ]
                    },
                    {
                      key: 'timeline:checklist_edit',
                      label: 'Kelola Checklist Pekerjaan & Deadline',
                      children: [
                        { key: 'timeline:set_deadline', label: 'Ubah / Set Tenggat Deadline Pekerjaan' },
                      ]
                    },
                    {
                      key: 'timeline:print_spk',
                      label: 'Cetak / Download File SPK Work Order',
                      children: [
                        { key: 'timeline:upload_attachment', label: 'Unggah & Hapus Lampiran File Kartu' },
                        { key: 'timeline:reopen', label: 'Buka Kembali Order Selesai (Re-open)' },
                      ]
                    },
                  ]
                },
              ]
            },
            {
              cat: 'Bahan Baku & Inventory',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
              items: [
                {
                  key: 'database:view',
                  label: 'Lihat Stok Bahan Baku',
                  children: [
                    { key: 'database:see_hpp', label: 'Lihat HPP & Harga Beli (Sensitif)' },
                  ]
                },
                { key: 'database:create', label: 'Tambah Bahan Baru' },
                {
                  key: 'database:edit',
                  label: 'Edit Data Bahan & Stok Min',
                  children: [
                    { key: 'database:edit_price', label: 'Edit Harga Jual / Satuan Turunan' },
                  ]
                },
                {
                  key: 'database:stock_adjust',
                  label: 'Penyesuaian Stok Opname',
                  children: [
                    { key: 'database:stock_in', label: 'Input Stok Masuk / Restok' },
                    { key: 'database:stock_out', label: 'Input Stok Keluar / Afval' },
                  ]
                },
                {
                  key: 'supplier:view',
                  label: 'Lihat Supplier',
                  children: [
                    {
                      key: 'supplier:manage',
                      label: 'Kelola & Edit Data Supplier',
                      children: [
                        { key: 'supplier:prices', label: 'Kelola Daftar Harga Beli Supplier' },
                      ]
                    },
                  ]
                },
              ]
            },
            {
              cat: 'Kalkulator & Produk',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/></svg>`,
              items: [
                {
                  key: 'calc:view',
                  label: 'Gunakan Kalkulator HPP',
                  children: [
                    { key: 'calc:see_hpp', label: 'Lihat Rincian HPP Breakdown' },
                    { key: 'calc:edit_margin', label: 'Ubah Target Margin Kalkulator' },
                    { key: 'calc:save_product', label: 'Simpan Ke Produk Master' },
                    { key: 'calc:save_template', label: 'Simpan Ke Template Resep' },
                  ]
                },
                {
                  key: 'produk:view',
                  label: 'Lihat Produk Master',
                  children: [
                    { key: 'produk:create', label: 'Tambah Produk Master' },
                    { key: 'produk:edit', label: 'Edit Produk & Resep' },
                    { key: 'produk:delete', label: 'Hapus Produk Master' },
                  ]
                },
                {
                  key: 'katalog:view',
                  label: 'Kelola Katalog Publik (Web Showcase)',
                  children: [
                    { key: 'katalog:edit_price', label: 'Atur Display Harga Katalog' },
                  ]
                },
              ]
            },
            {
              cat: 'Keuangan & Akuntansi',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
              items: [
                {
                  key: 'keuangan:view',
                  label: 'Lihat Ringkasan Keuangan',
                  children: [
                    { key: 'keuangan:see_laba', label: 'Lihat Laba Bersih & Margin' },
                    { key: 'keuangan:see_cashflow', label: 'Lihat Arus Kas & Saldo Bank' },
                    {
                      key: 'keuangan:transactions_view',
                      label: 'Lihat Mutasi Kas & Bank',
                      children: [
                        { key: 'keuangan:cash_in', label: 'Input Kas Masuk' },
                        { key: 'keuangan:cash_out', label: 'Input Kas Keluar' },
                      ]
                    },
                    {
                      key: 'keuangan:journal_manage',
                      label: 'Kelola Jurnal & COA',
                      children: [
                        { key: 'keuangan:journal_post', label: 'Posting / Kunci Jurnal' },
                        { key: 'keuangan:journal_edit', label: 'Edit Jurnal Terkunci (Audit)' },
                      ]
                    },
                    { key: 'keuangan:period_closing', label: 'Tutup Periode Akuntansi' },
                  ]
                },
                // Sengaja bukan anak keuangan:view: izinnya EKSAK di Worker, dan tanpa
                // CHILD_IMPLIES_PARENT supaya pemegang keuangan:view tidak melihat menunya lalu kena 403.
                { key: 'keuangan:closing_harian', label: 'Closing Harian (hitung kas & rekap hari ini)' },
                {
                  key: 'pengadaan:view',
                  label: 'Lihat Purchasing PO',
                  children: [
                    { key: 'pengadaan:create', label: 'Buat Order Pembelian (PO)' },
                    { key: 'pengadaan:approve', label: 'Setujui PO Pengadaan' },
                  ]
                },
                {
                  key: 'payables:view',
                  label: 'Lihat Hutang Usaha',
                  children: [
                    { key: 'payables:pay', label: 'Input Pelunasan Hutang' },
                  ]
                },
              ]
            },
            {
              cat: 'Pelanggan & SDM',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
              items: [
                {
                  key: 'pelanggan:view',
                  label: 'Lihat Pelanggan',
                  children: [
                    { key: 'pelanggan:manage', label: 'Kelola Data Pelanggan' },
                    { key: 'pelanggan:export', label: 'Export Database Kontak Pelanggan' },
                    { key: 'pelanggan:piutang_aging', label: 'Lihat Piutang Aging Per Pelanggan' },
                  ]
                },
              ]
            },
            {
              cat: 'Digital Marketing & CMS',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>`,
              items: [
                {
                  key: 'marketing:view',
                  label: 'Lihat Dashboard Marketing & Leads',
                  children: [
                    { key: 'marketing:see_budget', label: 'Lihat Budget & Spend Iklan (ROAS)' },
                    { key: 'marketing:leads_manage', label: 'Kelola Leads & Prospek Masuk' },
                  ]
                },
                {
                  key: 'portfolio:view',
                  label: 'Kelola Portofolio Karya (Landing Page)',
                  children: [
                    { key: 'portfolio:manage', label: 'Tambah/Edit/Hapus Portofolio' },
                  ]
                },
                {
                  key: 'blog:view',
                  label: 'Kelola Blog & Artikel SEO',
                  children: [
                    { key: 'blog:manage', label: 'Tulis & Publish Artikel Blog' },
                  ]
                },
                {
                  key: 'media:view',
                  label: 'Kelola Media Library (Galeri Gambar)',
                  children: [
                    { key: 'media:upload', label: 'Unggah Gambar / Aset Media Baru' },
                  ]
                },
              ]
            },
            {
              cat: 'HR & Kepegawaian (SDM)',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
              // Datar, bukan pohon: setiap izin bisa diberikan sendiri-sendiri.
              // Dengan pohon lama, "Lihat Absensi Diri" tidak bisa dicentang
              // tanpa ikut mencentang "Kelola Absensi Karyawan", dan preset role
              // yang hanya berisi absensi:view kehilangan kuncinya saat disimpan.
              // Cuti, lembur, kasbon, dan slip MILIK SENDIRI tidak butuh izin —
              // halaman HR terbuka untuk semua akun, datanya dibatasi di Worker.
              items: [
                { key: 'absensi:view', label: 'Lihat Absensi Diri Sendiri' },
                { key: 'absensi:import', label: 'Impor File XLS Mesin Absensi (tanpa koreksi, mapping, kalender)' },
                { key: 'absensi:manage_all', label: 'Kelola Absensi Semua Karyawan (import, mapping, koreksi, kalender)' },
                { key: 'absensi:edit_clock', label: 'Isi Jam Masuk / Pulang saat Koreksi Absensi' },
                { key: 'hr:view', label: 'Lihat Modul HR (tanpa gaji, KTP, rekening)' },
                { key: 'hr:employee_manage', label: 'Kelola Data Karyawan (termasuk gaji, KTP, rekening)' },
                { key: 'hr:payroll_view', label: 'Lihat Payroll & Slip Gaji Semua Karyawan' },
                { key: 'hr:payroll_process', label: 'Hitung, Kunci & Bayar Gaji (termasuk kebijakan potongan)' },
                { key: 'hr:leave_manage', label: 'Setujui / Tolak Cuti & Izin' },
                { key: 'hr:overtime_manage', label: 'Setujui / Tolak SPKL Lembur' },
                { key: 'hr:loan_manage', label: 'Cairkan & Kelola Kasbon Karyawan' },
              ]
            },
            {
              cat: 'CRM (crm.lacosindonesia.com)',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
              // Datar, sama alasannya dengan HR: pohon menghapus induk saat tidak
              // semua anak dicentang, dan CS memang tidak punya izin menyetujui
              // campaign — role CS akan kehilangan crm:view saat disimpan.
              // Worker CRM mencocokkan kunci persis (tanpa turunan induk), jadi
              // crm:view wajib ada untuk izin CRM mana pun.
              items: [
                { key: 'crm:view', label: 'Buka CRM (wajib untuk semua izin CRM lain)' },
                { key: 'crm:inbox_manage', label: 'Balas Inbox, Balasan Cepat, Catat Opt-out, Lead & Follow-up' },
                { key: 'crm:pipeline_manage', label: 'Kelola Pipeline, Buat Draft Order Penawaran & Konfirmasi Deal' },
                { key: 'crm:campaign_manage', label: 'Buat Draft Template & Campaign WhatsApp' },
                { key: 'crm:campaign_approve', label: 'Setujui Campaign Buatan Orang Lain' },
              ]
            },
            {
              cat: 'Pengaturan System',
              icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
              items: [
                {
                  key: 'user_manager:manage',
                  label: 'Kelola User',
                  children: [
                    { key: 'user_manager:roles', label: 'Kelola Master Role & Permissions' },
                  ]
                },
                {
                  key: 'settings:manage',
                  label: 'Kelola Pengaturan Toko',
                  children: [
                    { key: 'settings:print_format', label: 'Kelola Format Nota & Printer' },
                  ]
                },
              ]
            }
          ];

          // Helper recursive extractor for all permissions
          function extractAllPermKeys(items) {
            let res = [];
            items.forEach(it => {
              res.push(it);
              if (Array.isArray(it.children)) res = res.concat(extractAllPermKeys(it.children));
            });
            return res;
          }
          const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap(g => extractAllPermKeys(g.items));

          const ROLE_PRESETS = {
            cs: [
              'dashboard', 'penjualan:view', 'penjualan:create', 'penjualan:edit', 'penjualan:discount', 'penjualan:payments', 'penjualan:documents',
              'timeline:view', 'timeline:cs_actions', 'timeline:revision_request', 'timeline:checklist_edit', 'timeline:set_deadline', 'timeline:print_spk', 'timeline:upload_attachment',
              'pelanggan:view', 'pelanggan:manage', 'produk:view', 'calc:view', 'absensi:view', 'keuangan:closing_harian',
              // Sama dengan seed migrasi crm_core; tanpa ini preset CS mencabut akses CRM.
              'crm:view', 'crm:inbox_manage', 'crm:pipeline_manage', 'crm:campaign_manage'
            ],
            design: [
              'dashboard', 'timeline:view', 'timeline:design_actions', 'timeline:upload_proof', 'timeline:approve_design', 'timeline:checklist_edit', 'timeline:set_deadline', 'timeline:print_spk', 'timeline:upload_attachment',
              'produk:view', 'calc:view', 'absensi:view'
            ],
            production: [
              'dashboard', 'timeline:view', 'timeline:production_actions', 'timeline:spk_manage', 'timeline:production_photo', 'timeline:material_audit', 'timeline:checklist_edit', 'timeline:set_deadline', 'timeline:print_spk', 'timeline:upload_attachment',
              'database:view', 'supplier:view', 'pengadaan:view', 'absensi:view'
            ],
            finance: [
              'dashboard', 'keuangan:view', 'keuangan:transactions_view', 'keuangan:transactions_create', 'keuangan:cash_in', 'keuangan:cash_out',
              'keuangan:journal_manage', 'keuangan:journal_post', 'keuangan:period_closing', 'keuangan:closing_harian', 'payables:view', 'payables:pay',
              'pengadaan:view', 'pengadaan:create', 'pengadaan:approve', 'database:view', 'database:see_hpp', 'calc:view', 'calc:see_hpp', 'absensi:view'
            ],
            marketing: [
              'dashboard', 'marketing:view', 'marketing:see_budget', 'marketing:leads_manage', 'portfolio:view', 'portfolio:manage', 'blog:view', 'blog:manage', 'media:view', 'media:upload',
              'produk:view', 'calc:view', 'absensi:view'
            ]
          };

          function isPermActiveInList(permKey, activePerms = []) {
            if (!activePerms || !Array.isArray(activePerms)) return false;
            if (activePerms.includes('all')) return true;
            if (activePerms.includes(permKey)) return true;

            let curr = permKey;
            while (curr) {
              const parent = typeof CHILD_IMPLIES_PARENT !== 'undefined' ? CHILD_IMPLIES_PARENT[curr] : null;
              if (parent) {
                if (activePerms.includes(parent)) return true;
                curr = parent;
              } else {
                if (curr.includes(':')) {
                  const prefix = curr.split(':')[0];
                  if (activePerms.includes(prefix)) return true;
                }
                break;
              }
            }

            return false;
          }

          function renderPermissionMatrixNode(item, activePerms, gIdx, level = 0) {
            const isChecked = isPermActiveInList(item.key, activePerms);
            const hasChildren = Array.isArray(item.children) && item.children.length > 0;

            const chevBtn = hasChildren
              ? `<button type="button" class="perm-node-chev-btn" onclick="toggleSubTreeCollapse(this, event)" style="background:transparent;border:none;padding:2px 4px;margin-right:2px;cursor:pointer;color:var(--text3);display:inline-flex;align-items:center;border-radius:3px" title="Buka/Tutup Sub-Permission">
                  <svg class="perm-node-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="transition:transform .15s ease"><path d="m6 9 6 6 6-6"/></svg>
                </button>`
              : `<span style="width:18px;display:inline-block"></span>`;

            const childrenHtml = hasChildren
              ? `<div class="perm-tree-children" style="margin-left:22px;padding-left:10px;border-left:2px solid var(--border);display:flex;flex-direction:column;gap:3px;margin-top:3px;margin-bottom:4px">
                  ${item.children.map(child => renderPermissionMatrixNode(child, activePerms, gIdx, level + 1)).join('')}
                 </div>`
              : '';

            return `
              <div class="perm-tree-node" data-key="${item.key}">
                <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;cursor:pointer;padding:4px 8px;border-radius:var(--r-sm);color:var(--text);transition:background .12s" onmouseover="this.style.background='var(--card)'" onmouseout="this.style.background='transparent'">
                  <div style="display:flex;align-items:center;gap:6px;min-width:0">
                    ${chevBtn}
                    <input type="checkbox" class="perm-chk perm-grp-${gIdx}" data-key="${item.key}" value="${item.key}" ${isChecked ? 'checked' : ''} onchange="onPermCheckToggle(this, ${gIdx})" style="width:14px;height:14px;accent-color:var(--accent);flex-shrink:0">
                    <span style="font-weight:${level === 0 ? '600' : '400'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(item.label)}</span>
                  </div>
                  <code style="font-size:10px;color:var(--text3);font-family:var(--mono);background:var(--card);padding:1px 5px;border-radius:3px;flex-shrink:0">${esc(item.key)}</code>
                </label>
                ${childrenHtml}
              </div>
            `;
          }

          function renderPermissionMatrix(activePerms = []) {
            const presetsHtml = `
              <div style="margin-bottom:14px;padding:10px 14px;background:var(--bg2);border-radius:var(--r-sm);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
                <span class="lbl u-m0 u-t11">MUAT PRESET STANDAR:</span>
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
                  <button type="button" class="btn btn-ghost btn-xs" style="border:1px solid var(--border2);background:var(--card);display:inline-flex;align-items:center;gap:5px" onclick="applyRolePreset('marketing')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
                    Marketing
                  </button>
                </div>
              </div>
            `;

            const groupsHtml = PERMISSION_GROUPS.map((g, gIdx) => {
              const allKeys = extractAllPermKeys(g.items).map(x => x.key);
              const allInGroup = allKeys.every(k => activePerms.includes(k) || activePerms.includes('all'));
              const itemsTreeHtml = g.items.map(it => renderPermissionMatrixNode(it, activePerms, gIdx, 0)).join('');

              return `
                <div style="background:var(--bg2);border-radius:var(--r-sm);padding:12px 14px;margin-bottom:12px;border:1px solid var(--border)">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border)">
                    <div style="font-size:12px;font-weight:700;color:var(--accent);display:flex;align-items:center;gap:6px">
                      <button type="button" onclick="toggleCategoryCollapse(${gIdx}, event)" style="background:transparent;border:none;padding:2px;cursor:pointer;color:var(--accent);display:inline-flex;align-items:center;border-radius:3px" title="Buka/Tutup Modul">
                        <svg id="perm-grp-chev-${gIdx}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="transition:transform .15s ease"><path d="m6 9 6 6 6-6"/></svg>
                      </button>
                      <span class="u-flex u-ac">${g.icon}</span>
                      <span>${esc(g.cat)}</span>
                    </div>
                    <label style="font-size:11px;color:var(--text3);cursor:pointer;display:flex;align-items:center;gap:5px">
                      <input type="checkbox" onchange="toggleGroupPerms(${gIdx}, this.checked)" ${allInGroup ? 'checked' : ''} style="width:13px;height:13px">
                      <span class="u-fw600">Pilih Semua</span>
                    </label>
                  </div>
                  <div class="perm-grp-body-${gIdx}" style="display:flex;flex-direction:column;gap:6px">
                    ${itemsTreeHtml}
                  </div>
                </div>
              `;
            }).join('');

            return presetsHtml + groupsHtml;
          }

          function toggleSubTreeCollapse(btnEl, evt) {
            if (evt) evt.stopPropagation();
            const nodeEl = btnEl.closest('.perm-tree-node');
            if (!nodeEl) return;
            const childrenContainer = nodeEl.querySelector(':scope > .perm-tree-children');
            const chevSvg = btnEl.querySelector('.perm-node-chev');
            if (!childrenContainer) return;

            const isHidden = childrenContainer.style.display === 'none';
            childrenContainer.style.display = isHidden ? 'flex' : 'none';
            if (chevSvg) {
              chevSvg.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(-90deg)';
            }
          }
          window.toggleSubTreeCollapse = toggleSubTreeCollapse;

          function toggleCategoryCollapse(gIdx, evt) {
            if (evt) evt.stopPropagation();
            const bodyEl = document.querySelector(`.perm-grp-body-${gIdx}`);
            const chevSvg = document.getElementById(`perm-grp-chev-${gIdx}`);
            if (!bodyEl) return;

            const isHidden = bodyEl.style.display === 'none';
            bodyEl.style.display = isHidden ? 'flex' : 'none';
            if (chevSvg) {
              chevSvg.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(-90deg)';
            }
          }
          window.toggleCategoryCollapse = toggleCategoryCollapse;

          function syncTreeIndeterminate(scope = document) {
            const nodes = Array.from(scope.querySelectorAll('.perm-tree-node'));
            // Process bottom-up by reversing DOM order
            nodes.reverse().forEach(nodeEl => {
              const directChk = nodeEl.querySelector(':scope > label input[type="checkbox"]');
              const childrenContainer = nodeEl.querySelector(':scope > .perm-tree-children');
              if (!directChk || !childrenContainer) return;

              const childChks = Array.from(childrenContainer.querySelectorAll('.perm-tree-node > label input[type="checkbox"]'));
              if (!childChks.length) return;

              const checkedCount = childChks.filter(c => c.checked).length;
              const indeterminateCount = childChks.filter(c => c.indeterminate).length;
              const totalCount = childChks.length;

              if (checkedCount === totalCount && indeterminateCount === 0) {
                directChk.checked = true;
                directChk.indeterminate = false;
              } else if (checkedCount > 0 || indeterminateCount > 0) {
                directChk.checked = false;
                directChk.indeterminate = true;
              } else {
                directChk.checked = false;
                directChk.indeterminate = false;
              }
            });
          }
          window.syncTreeIndeterminate = syncTreeIndeterminate;

          function onPermCheckToggle(chkEl, gIdx) {
            const isChecked = chkEl.checked;
            const nodeEl = chkEl.closest('.perm-tree-node');
            if (!nodeEl) return;

            // 1. Cascade down to all child checkboxes underneath
            nodeEl.querySelectorAll('.perm-tree-children input[type="checkbox"]').forEach(c => {
              c.checked = isChecked;
              c.indeterminate = false;
            });

            // 2. Sync indeterminate state for all nodes in the modal
            const container = nodeEl.closest('#er-perms') || document;
            syncTreeIndeterminate(container);
          }
          window.onPermCheckToggle = onPermCheckToggle;

          function toggleGroupPerms(gIdx, checked) {
            document.querySelectorAll(`.perm-grp-${gIdx}`).forEach(el => {
              el.checked = checked;
              el.indeterminate = false;
            });
            const container = document.getElementById('er-perms') || document;
            syncTreeIndeterminate(container);
          }
          window.toggleGroupPerms = toggleGroupPerms;

          function applyRolePreset(presetKey) {
            const keys = ROLE_PRESETS[presetKey] || [];
            document.querySelectorAll('.perm-chk').forEach(el => {
              el.checked = keys.includes(el.value);
              el.indeterminate = false;
            });
            const container = document.getElementById('er-perms') || document;
            syncTreeIndeterminate(container);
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
            if (!USERS.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:12px 0;text-align:center">Belum ada user.</div>'; return; }
            el.innerHTML = USERS.map((u) => {
              const roleName = u.roles?.nama || (u.role_id ? u.role : '') || 'Belum ada peran';
              const isMe = u.id === _userPermissions?._userId;
              const isActive = u.active !== false;
              const hasAvatar = u.avatar_url && u.avatar_url.startsWith('http');
              const avatarHtml = hasAvatar
                ? `<img src="${esc(u.avatar_url)}" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex-shrink:0;border:1px solid var(--border2)" onerror="this.outerHTML='<div class=\\'user-avatar-initial\\'>${(u.nama || u.email || '?').slice(0, 2).toUpperCase()}</div>'" />`
                : `<div style="width:34px;height:34px;border-radius:50%;background:var(--accent-dim);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:var(--accent);flex-shrink:0">
                    ${(u.nama || u.email || '?').slice(0, 2).toUpperCase()}
                  </div>`;
              const statusBadge = isActive
                ? `<span class="badge badge-success" style="font-size:10px;padding:2px 8px">Aktif</span>`
                : `<span class="badge badge-neutral" style="font-size:10px;padding:2px 8px;background:var(--warning-dim);color:var(--warning)">Pending Verifikasi</span>`;
              const approveBtn = !isActive
                ? `<button class="btn btn-p btn-xs" onclick="approveUser('${u.id}')" style="display:inline-flex;align-items:center;gap:4px">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                    Setujui
                  </button>
                  <button class="btn btn-danger btn-xs" onclick="rejectUser('${u.id}')" style="display:inline-flex;align-items:center;gap:4px">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    Tolak
                  </button>`
                : '';
              return `<div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border)">
                ${avatarHtml}
                <div class="u-f1 u-min0">
                  <div style="font-size:13px;font-weight:600;display:flex;align-items:center;gap:6px">
                    <span>${esc(u.nama || '—')}</span>
                    ${isMe ? '<span style="font-size:10px;padding:1px 5px;border-radius:4px;background:var(--accent-dim);color:var(--accent);font-weight:700">YOU</span>' : ''}
                  </div>
                  <div style="font-size:11px;color:var(--text3);margin-top:2px;display:flex;align-items:center;gap:6px">
                    <span class="u-ellipsis">${esc(u.email || '—')}</span>
                    <span style="color:var(--border2)">•</span>
                    <span style="color:var(--accent2);font-weight:500">${esc(roleName)}</span>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
                  ${statusBadge}
                  ${approveBtn}
                  <button class="btn btn-ghost btn-xs" onclick="openEditUser('${u.id}')" style="display:inline-flex;align-items:center;gap:4px">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                    Edit
                  </button>
                </div>
              </div>`;
            }).join('');
          }

          async function approveUser(id) {
            // Pendaftar tidak memilih peran (Worker menolak mengaktifkan akun tanpa peran): menyetujui
            // = memilih perannya di form Edit, dengan Aktif sudah dicentang.
            const target = USERS.find((x) => x.id === id);
            if (!target?.role_id) {
              openEditUser(id);
              document.getElementById('eu-active').checked = true;
              toast('Pilih peran untuk akun ini, lalu Simpan');
              return;
            }
            try {
              toast('Menyetujui akun...');
              await api('PUT', `/users/${id}`, { active: true });
              toast('Akun berhasil disetujui & diaktifkan');
              await loadUsers();
            } catch (e) { toast('Gagal setujui akun: ' + e.message, 'error'); }
          }

          async function rejectUser(id) {
            const u = USERS.find((x) => x.id === id);
            showConfirm('Tolak pendaftaran akun?', `Pendaftaran ${u?.nama || 'user ini'} akan ditolak dan akun dihapus permanen.`, async () => {
              try {
                await api('DELETE', `/users/${id}`);
                toast('Pendaftaran ditolak');
                await loadUsers();
              } catch (e) { toast('Gagal menolak akun: ' + e.message, 'error'); }
            });
          }

          function rRolesList() {
            const el = document.getElementById('roles-list');
            if (!el) return;
            if (!ROLES.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:12px 0;text-align:center">Belum ada role.</div>'; return; }
            el.innerHTML = ROLES.map((r) => {
              return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)">
                <div style="display:flex;align-items:center;gap:8px">
                  <span style="font-size:13px;font-weight:600;color:var(--text)">${esc(r.nama)}</span>
                  ${r.is_system ? '<span style="font-size:10px;padding:1px 6px;border-radius:4px;background:var(--card2);color:var(--text3);border:1px solid var(--border);font-weight:700">SYSTEM</span>' : ''}
                </div>
                <button class="btn btn-ghost btn-xs" onclick="openEditRole('${r.id}')" style="display:inline-flex;align-items:center;gap:4px">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                  Edit
                </button>
              </div>`;
            }).join('');
          }

          function openEditUser(id) {
            const u = USERS.find((x) => x.id === id);
            if (!u) return;
            _editUserId = id;
            document.getElementById('eu-nama').value = u.nama || '';
            const avatarEl = document.getElementById('eu-avatar');
            if (avatarEl) avatarEl.value = u.avatar_url || '';
            document.getElementById('eu-active').checked = u.active !== false;
            // Populate role dropdown
            csSetOptions('eu-role-id', ROLES.map(r => ({val:r.id, label:r.nama})), u.role_id || '');
            oModal('mo-edit-user');
          }

          async function saveEditUser() {
            const nama = document.getElementById('eu-nama').value.trim();
            const avatar_url = document.getElementById('eu-avatar')?.value.trim() || null;
            const role_id = csVal('eu-role-id');
            const active = document.getElementById('eu-active').checked;
            if (!nama) { toast('Nama wajib diisi', 'error'); return; }
            const btn = document.getElementById('eu-save-btn');
            btn.disabled = true; btn.textContent = 'Menyimpan...';
            try {
              await api('PUT', `/users/${_editUserId}`, { nama, role_id, active, avatar_url });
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
            const kindEl = document.getElementById('er-kind');
            kindEl.value = r.kind || '';
            kindEl.disabled = !!r.is_system;
            const perms = Array.isArray(r.permissions) ? r.permissions : [];
            const isAll = perms.includes('all');
            const permsEl = document.getElementById('er-perms');
            const isAdminRole = isAll;
            if (isAdminRole) {
              permsEl.innerHTML = `<div style="font-size:12px;color:var(--text3);padding:8px 0">Role ini memiliki akses penuh ke semua fitur — permissions tidak dapat diubah.</div>`;
            } else {
              permsEl.innerHTML = renderPermissionMatrix(perms);
              setTimeout(() => syncTreeIndeterminate(permsEl), 10);
            }
            oModal('mo-edit-role');
          }

          function openAddRoleModal() {
            _editRoleId = null;
            document.getElementById('er-title').textContent = 'Tambah Role';
            document.getElementById('er-nama').value = '';
            document.getElementById('er-nama').disabled = false;
            document.getElementById('er-kind').value = '';
            document.getElementById('er-kind').disabled = false;
            document.getElementById('er-perms').innerHTML = renderPermissionMatrix([]);
            setTimeout(() => syncTreeIndeterminate(document.getElementById('er-perms')), 10);
            oModal('mo-edit-role');
          }

          async function saveEditRole() {
            const nama = document.getElementById('er-nama').value.trim();
            const kind = document.getElementById('er-kind').value || null;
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
                await api('PUT', `/roles/${_editRoleId}`, { nama, kind, permissions: checked });
                toast('Role diperbarui');
              } else {
                await api('POST', '/roles', { nama, kind, permissions: checked });
                toast('Role ditambahkan');
              }
              await loadRoles();
              cModal('mo-edit-role');
            } catch (e) { toast(e.message || 'Gagal simpan role', 'error'); }
            btn.disabled = false; btn.textContent = 'Simpan';
          }

