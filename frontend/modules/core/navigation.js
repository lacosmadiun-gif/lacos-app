          // ── NAV ──
          const PL = {
            dash: 'Dashboard',
            beranda: 'Beranda',
            calc: 'Calculator',
            database: 'Bahan Baku',
            supplier: 'Supplier',
            produk: 'Produk',
            settings: 'Settings',
            pelanggan: 'Pelanggan',
            leads: 'Leads',
            penjualan: 'Penjualan',
            keuangan: 'Keuangan',
            timeline: 'Timeline',
            pengadaan: 'Pengadaan',
            tools: 'Inventaris Alat',
            opname: 'Stok Opname',
            closing: 'Closing Harian',
            absensi: 'Absensi',
            hr: 'HR & SDM',
            katalog: 'Katalog Publik',
            'user-manager': 'User Manager',
            'template': 'Template Dokumen',
          };
          const PAGE_PERM_MAP = [
            { perm: 'dashboard',   page: 'dash' },
            { perm: 'penjualan',   page: 'penjualan' },
            { perm: 'timeline',    page: 'timeline' },
            { perm: 'pengadaan',   page: 'pengadaan' },
            { perm: 'tools',       page: 'tools' },
            { perm: 'database',    page: 'opname' },
            { perm: 'keuangan',    page: 'keuangan' },
            // Izin eksak (tanpa CHILD_IMPLIES_PARENT): 'all', modul 'keuangan', atau kuncinya —
            // sama dengan Worker, supaya pemegang keuangan:view tidak melihat menu lalu kena 403.
            { perm: 'keuangan:closing_harian', page: 'closing' },
            { perm: 'pelanggan',   page: 'pelanggan' },
            { perm: 'database',    page: 'database' },
            { perm: 'supplier',    page: 'supplier' },
            { perm: 'produk',      page: 'produk' },
            { perm: 'calc',        page: 'calc' },
            { perm: 'katalog',     page: 'katalog' },
            { perm: 'marketing',   page: 'leads' },
            { perm: 'absensi',     page: 'absensi' },
            // HR terbuka untuk semua akun: tanpa izin HR, halamannya menjadi
            // portal karyawan (cuti, SPKL, kasbon, slip gaji milik sendiri).
            { perm: 'self_service', page: 'hr' },
            { perm: 'settings',    page: 'settings' },
            { perm: 'user_manager',page: 'user-manager' },
            { perm: 'template',    page: 'template' },
            // Beranda HP (beranda-hp.js) untuk akun tanpa izin Dashboard — paling akhir supaya
            // tidak menjadi halaman pertama di desktop.
            { perm: 'self_service', page: 'beranda' },
          ];

          // Portfolio, Blog & Artikel, dan Media Library pindah ke app CMS terpisah
          // (cms/, 2026-10). Menu "CMS Konten" membuka tab baru; hash lama
          // (#portfolio, #blog, #media) tidak punya halaman lagi dan jatuh ke
          // halaman awal biasa lewat app-bootstrap.
          const CMS_URL = 'https://cms.lacosindonesia.com/';

          async function go(p, _fromPop = false) {
            if (p === 'cms') {
              if (hasPermission('marketing')) window.open(CMS_URL, '_blank', 'noopener');
              return;
            }
            if (p !== 'timeline') document.body.classList.remove('tl-kanban-mode');
            const pageEl = document.getElementById('page-' + p);
            if (!pageEl) return;
            // Permission check — blok akses langsung via URL hash atau console
            const _perm = PAGE_PERM_MAP.find(m => m.page === p);
            if (_perm && !hasPermission(_perm.perm)) return;
            try {
              await window.AppModuleLoader?.ensurePageModules?.(p);
            } catch (error) {
              console.error(error);
              toast('Gagal memuat modul halaman', 'error');
              return;
            }
            if (!_fromPop) history.pushState({ page: p }, '', '#' + p);
            document
              .querySelectorAll('.page')
              .forEach((x) => x.classList.remove('on'));
            document
              .querySelectorAll('.ni')
              .forEach((x) => x.classList.remove('on'));
            document.getElementById('page-' + p).classList.add('on');
            document.querySelectorAll('.ni').forEach((x) => {
              if (x.getAttribute('onclick')?.includes("'" + p + "'"))
                x.classList.add('on');
            });
            document.getElementById('pname').textContent = PL[p] || p;
            // Highlight parent group header jika page ada di dalam group
            document.querySelectorAll('.ni-group-header').forEach(h => h.classList.remove('child-on'));
            const _pg = _sbChildGroup && _sbChildGroup[p];
            if (_pg) document.getElementById(_pg)?.classList.add('child-on');
            // Tutup flyout saat navigate
            sbCloseFlyout();
            closeCtx();
            if (p === 'calc') {
              rCalcSatuanPills();
              rCalc();
              uCalc();
            }
            if (p === 'database') {
              buildPills();
              rDB();
            }
            if (p === 'supplier') rSup();
            if (p === 'dash') rDash();
            if (p === 'dash' || p === 'beranda') window.renderBerandaHp?.();
            if (p === 'produk') rProd();
            if (p === 'settings') lCfg();
            if (p === 'template') loadPdfTemplates();
            if (p === 'katalog') loadPublicCatalogSettings();
            if (p === 'user-manager') { loadUsers(); loadRoles(); }
            if (p === 'pelanggan') rCust();
            if (p === 'leads') loadLeads();
            if (p === 'penjualan') {
              loadAndRenderOrders();
            }
            if (p === 'keuangan') {
              // __keuTabAwal: tab yang diminta dari luar halaman (notifikasi langganan).
              switchKeuTab(window.__keuTabAwal || _keuView || _finTab);
              window.__keuTabAwal = null;
            }
            if (p === 'timeline') {
              renderTimelineSkeleton();
              loadTimelineOrders().then(rTimeline);
              initTimelineRealtime();
            }
            if (p === 'pengadaan') {
              initPengMonth();
              setPengView('po', document.querySelector('#peng-sectabs .peng-sectab'));
              Promise.all([loadPurchases(), loadHutang()]).then(() => {
                rPengadaan();
                rHutang();
                rPengSummary();
              });
            }
            if (p === 'tools') {
              if (typeof initTools === 'function') initTools();
            }
            if (p === 'opname') {
              if (typeof initOpname === 'function') initOpname();
            }
            if (p === 'closing') {
              // __closingTanggal: tanggal yang diminta dari luar halaman (notifikasi / ?closing=).
              if (typeof initClosingHarian === 'function') initClosingHarian(window.__closingTanggal || null);
              window.__closingTanggal = null;
            }
            if (p === 'absensi') {
              loadAttendance();
            }
            if (p === 'hr') {
              if (typeof initHr === 'function') initHr();
            }
          }

          let _lastBackPressTime = 0;

          if (window.history && !window.history.state) {
            const _initP = location.hash.slice(1) || 'dash';
            window.history.replaceState({ page: _initP }, '', '#' + _initP);
          }

          window.addEventListener('popstate', (e) => {
            // Jika ada modal terbuka, tutup dulu — jangan navigate
            const openModal = [...document.querySelectorAll('.overlay.on')].pop();
            if (openModal) {
              cModal(openModal.id);
              const cur = document.querySelector('.page.on')?.id?.replace('page-', '') || 'dash';
              history.pushState({ page: cur }, '', '#' + cur);
              _lastBackPressTime = 0;
              return;
            }

            const curPage = document.querySelector('.page.on')?.id?.replace('page-', '') || 'dash';
            const targetPage = e.state?.page || location.hash.slice(1) || 'dash';
            const defaultRoot = 'dash';

            // Tangani tombol back saat di halaman utama (Dashboard) agar tidak langsung keluar dari PWA
            if (curPage === defaultRoot && (targetPage === defaultRoot || !e.state)) {
              const now = Date.now();
              if (now - _lastBackPressTime < 2000) {
                // Tekan 2x dalam 2 detik -> Izinkan keluar dari PWA
                _lastBackPressTime = 0;
                window.history.go(-1);
                return;
              }

              // Tekan 1x -> Tampilkan toast info & tahan posisi history
              _lastBackPressTime = now;
              if (typeof toast === 'function') {
                toast('Tekan sekali lagi untuk keluar', 'info');
              }
              history.pushState({ page: defaultRoot }, '', '#' + defaultRoot);
              return;
            }

            _lastBackPressTime = 0;
            if (targetPage && document.getElementById('page-' + targetPage)) {
              go(targetPage, true);
            }
          });


