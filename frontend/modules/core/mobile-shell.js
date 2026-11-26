// MOBILE-SHELL — bottom nav, sheet modal, swipe gesture
// Ditambahkan sesuai design-system/mobile-webapp-brief.md

(function () {
  'use strict';

  // ── Helper ──
  function _isMobileView() {
    return window.matchMedia('(max-width: 767.98px)').matches;
  }

  // ── More menu (Lainnya) ──
  function toggleMoreMenu() {
    const menu = document.getElementById('more-menu');
    const btn = document.getElementById('bnav-more');
    const backdrop = document.getElementById('more-menu-backdrop');
    if (!menu) return;
    const opening = !menu.classList.contains('open');
    menu.classList.toggle('open', opening);
    if (btn) btn.classList.toggle('more-on', opening);
    if (backdrop) backdrop.classList.toggle('open', opening);
  }
  function closeMoreMenu() {
    const menu = document.getElementById('more-menu');
    const btn = document.getElementById('bnav-more');
    const backdrop = document.getElementById('more-menu-backdrop');
    if (menu) menu.classList.remove('open');
    if (btn) btn.classList.remove('more-on');
    if (backdrop) backdrop.classList.remove('open');
  }
  window.toggleMoreMenu = toggleMoreMenu;
  window.closeMoreMenu = closeMoreMenu;

  // Klik di luar panel menutup (hanya jika backdrop tidak ada di DOM)
  document.addEventListener('click', function (e) {
    if (!_isMobileView()) return;
    if (!e.target.closest('#more-menu,#bnav-more,#more-menu-backdrop,[data-buka-semua]')) {
      closeMoreMenu();
    }
  });

  // ── Wrapper go — sheet "Semua" ditutup tiap pindah halaman ──
  // Tab "Lainnya" dihapus (rombak HP tahap 1, beranda-hp.js): tab bawah per peran + Beranda.
  (function initMobileNavSync() {
    const origGo = window.go;
    if (!origGo) return;
    window.go = async function (p, fromPop) {
      await origGo(p, fromPop);
      closeMoreMenu();
    };
  })();

  // Allowlist modal yang jadi full-screen SHEET di mobile — HANYA detail besar & preview.
  // Modal lain (konfirmasi, form kecil) tetap dialog terpusat biasa.
  var SHEET_MODAL_IDS = [
    'm-hr-emp',
    'm-hr-pay-calc',
    'm-hr-history',
    'mo-ord',
    'mo-po-detail',
    'mo-master-detail',
    'mo-sph-review',
    'mo-spk-review',
    'mo-pdf-preview',
    'mo-ord-att-preview',
    'mo-material-audit',
    'mo-cust',
    'mo-hutang-detail'
  ];

  // ── Tandai .is-sheet + inject back button, HANYA untuk modal di allowlist ──
  (function initSheetBackButton() {
    const origOModal = window.oModal;
    if (!origOModal) return;
    window.oModal = function (id) {
      origOModal(id);
      var overlay = document.getElementById(id);
      if (!overlay) return;
      var isSheet = SHEET_MODAL_IDS.indexOf(id) !== -1;
      // Class .is-sheet dipasang selalu (bukan cuma saat mobile) — CSS full-screen
      // sudah di-scope dalam @media <768px, jadi di desktop class ini tak berefek.
      overlay.classList.toggle('is-sheet', isSheet);
      if (!isSheet || !_isMobileView()) return;
      var modal = overlay.querySelector('.modal');
      if (!modal) return;
      var mhd = modal.querySelector(':scope > .mhd');
      var container = mhd || modal;
      if (container.querySelector('.sheet-back-btn')) return;
      var btn = document.createElement('button');
      btn.className = 'sheet-back-btn';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Kembali');
      btn.innerHTML = '&lsaquo;';
      btn.onclick = function (e) { e.stopPropagation(); cModal(id); };
      container.prepend(btn);
    };
  })();

  // ── Swipe-down gesture ──
  (function initSheetSwipe() {
    var modal = null, overlayId = null, startY = 0, startX = 0, startT = 0,
        dragging = false, decided = false;

    // Penutup lembar dari bawah (modal biasa, rombak HP 3c): tombol Tutup di kepalanya sendiri — modal
    // yang dibuat dinamis membereskan dirinya lewat tombol itu, bukan lewat cModal.
    function penutup(m) {
      return m.querySelector(':scope > .mhd [aria-label="Tutup"], :scope > .mhd [title="Tutup"], :scope > .mhd .btn-icon:last-child');
    }
    var tutupLewat = null;

    document.addEventListener('touchstart', function (e) {
      if (!_isMobileView()) return;
      // Swipe-down-to-close HANYA dipicu dari header modal sheet (.mhd, topbar, atau drag handle)
      var header = e.target.closest('.overlay.is-sheet.on .modal .mhd, .overlay.is-sheet.on .modal .sheet-topbar, .overlay.is-sheet.on .modal .sheet-back-btn, .overlay.is-sheet.on .modal .more-menu-drag');
      tutupLewat = null;
      if (!header) {
        // Lembar dari bawah: kepala (.mhd) atau pegangan di tepi atas modal (::before, ±24px)
        var lembar = e.target.closest('.overlay.on:not(.is-sheet) > .modal');
        if (!lembar || lembar.scrollTop > 0) return;
        var diKepala = e.target.closest('.overlay.on:not(.is-sheet) > .modal > .mhd');
        if (!diKepala && e.touches[0].clientY - lembar.getBoundingClientRect().top > 24) return;
        if (e.target.closest('button, a, input, select, textarea')) return;
        var btn = penutup(lembar);
        if (!btn) return;
        tutupLewat = btn;
        header = lembar;
      }
      var m = header.closest('.modal');
      if (!m) return;
      // Detail order meluncur dari kanan (rombak HP 2a) → ditutup geser dari tepi kiri, bukan ke bawah.
      if (m.closest('.overlay').id === 'mo-ord') return;
      modal = m;
      overlayId = m.closest('.overlay').id;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startT = performance.now(); // monoton — Date.now() bisa melompat (jam sistem) atau dipaku (harness uji)
      dragging = true; decided = false;
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
      if (!dragging || !modal) return;
      var dy = e.touches[0].clientY - startY;
      var dx = e.touches[0].clientX - startX;
      if (!decided) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { dragging = false; return; }
        decided = true;
      }
      e.preventDefault();
      modal.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
    }, { passive: false });

    document.addEventListener('touchend', function (e) {
      if (!dragging || !modal) { dragging = false; return; }
      dragging = false;
      if (!decided) { modal = null; return; }
      var dy = e.changedTouches[0].clientY - startY;
      var dt = Math.max(1, performance.now() - startT);
      var shouldClose = dy >= 120 || (dy >= 30 && dy / dt >= 0.5);
      var m = modal, id = overlayId, btn = tutupLewat;
      m.style.transition = 'transform .2s var(--ease-standard)';
      if (shouldClose) {
        m.style.transform = 'translateY(100%)';
        setTimeout(function () {
          if (btn) btn.click(); else cModal(id);
          m.style.transition = ''; m.style.transform = '';
        }, 220);
      } else {
        m.style.transform = '';
        setTimeout(function () { m.style.transition = ''; }, 220);
      }
      modal = null;
    });
  })();

  // ── Geser dari tepi kiri untuk kembali — detail order (#mo-ord) ──
  // Rombak HP tahap 2a: detail order meluncur dari kanan seperti halaman baru, jadi kembalinya
  // juga seperti aplikasi: sentuh ≤ 24px dari tepi kiri lalu geser ke kanan (> ⅓ lebar = tutup).
  // Hanya kalau #mo-ord overlay paling atas; gerak vertikal lebih dulu = gulir biasa.
  (function initEdgeSwipeBack() {
    var TEPI = 24;
    var modal = null, x0 = 0, y0 = 0, dx = 0, aktif = false;
    document.addEventListener('touchstart', function (e) {
      modal = null;
      if (!_isMobileView()) return;
      var t = e.touches[0];
      if (t.clientX > TEPI) return;
      var atas = Array.prototype.slice.call(document.querySelectorAll('.overlay.on')).pop();
      if (!atas || atas.id !== 'mo-ord' || !atas.classList.contains('is-sheet')) return;
      modal = atas.querySelector(':scope > .modal');
      x0 = t.clientX; y0 = t.clientY; dx = 0; aktif = false;
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!modal) return;
      var t = e.touches[0];
      dx = t.clientX - x0;
      var dy = Math.abs(t.clientY - y0);
      if (!aktif) {
        if (dx > 10 && dx > dy) { aktif = true; modal.style.transition = 'none'; }
        else if (dy > 10 || dx < -10) { modal = null; return; }
        else return;
      }
      e.preventDefault();
      modal.style.transform = 'translateX(' + Math.max(0, dx) + 'px)';
    }, { passive: false });
    document.addEventListener('touchend', function () {
      if (!modal || !aktif) { modal = null; return; }
      var m = modal;
      modal = null;
      m.style.transition = 'transform .2s var(--ease-standard)';
      if (dx > window.innerWidth / 3) {
        m.style.transform = 'translateX(100%)';
        setTimeout(function () { cModal('mo-ord'); m.style.transition = ''; m.style.transform = ''; }, 200);
      } else {
        m.style.transform = '';
        setTimeout(function () { m.style.transition = ''; }, 220);
      }
    });
  })();

  // ── --bnav-h: tinggi bottom-nav yang sebenarnya ──
  //
  // Apa pun yang dipaku di atas bottom-nav butuh angka ini. Menuliskannya
  // sebagai konstanta (58px) akan meleset diam-diam: tingginya ditentukan isi
  // + padding + env(safe-area-inset-bottom), jadi berbeda antara HP bernotch
  // dan tidak, dan berubah kalau isinya diubah. Diukur dari elemennya sendiri
  // supaya selalu benar.
  (function () {
    function ukur() {
      const nav = document.getElementById('bottom-nav');
      // JANGAN pakai offsetParent untuk uji tampak di sini: bottom-nav
      // `position: fixed`, dan offsetParent SELALU null untuk elemen fixed.
      // Pemeriksaan itu membuat hasilnya selalu 0.
      const t = nav ? nav.getBoundingClientRect().height : 0;
      // Saat nav tersembunyi (desktop) propertinya DIHAPUS, bukan diisi 0px.
      // `var(--bnav-h, 58px)` hanya jatuh ke fallback kalau propertinya tidak
      // ada — nilai 0px tetap dipakai, dan bilah harga akan menutupi nav.
      if (t > 0) document.documentElement.style.setProperty('--bnav-h', Math.round(t) + 'px');
      else document.documentElement.style.removeProperty('--bnav-h');
    }
    // ResizeObserver, bukan cuma DOMContentLoaded + resize. Saat halaman
    // dimuat, #app masih display:none sampai autentikasi selesai — nav-nya
    // setinggi 0 dan pengukuran saat itu menghasilkan angka yang salah,
    // lalu tidak pernah diperbaiki karena tidak ada resize window sesudahnya.
    // ResizeObserver menangkap perubahan 0 -> 58 itu.
    if (window.ResizeObserver) {
      const nav = document.getElementById('bottom-nav');
      if (nav) new ResizeObserver(ukur).observe(nav);
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ukur, { once: true });
    } else {
      ukur();
    }
    window.addEventListener('resize', ukur);
    window.addEventListener('orientationchange', ukur);
  })();

})();
