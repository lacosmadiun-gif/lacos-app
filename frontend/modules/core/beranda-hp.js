// ── BERANDA HP — rombak tampilan HP tahap 1 (pemilik 26 Nov 2026) ─────────
// Di HP (< 768 px): tab bawah per peran (tanpa "Lainnya") + Beranda sebagai pusat menu — sapaan,
// aksi utama, grid 7 modul per peran + "Semua" (sheet #more-menu berisi seluruh modul yang
// diizinkan). Prototipe yang disetujui pemilik: artifact "Lacos ERP Mobile" (merah Lacos).
// Tablet/desktop tidak berubah: tab bawah & sheet hanya tampil di HP, kartu Beranda di halaman
// Dashboard hanya di HP. Halaman #page-beranda (semua akun) = Beranda untuk akun tanpa izin
// Dashboard (Desainer, Marketing).
(function () {
  'use strict';

  const IKON = {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/>',
    grid: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/>',
    clipboard: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/>',
    flow: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    phone: '<path d="M13.8 16.6a1 1 0 0 0 1.2-.3l.4-.5A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.5.4a1 1 0 0 0-.3 1.2 14 14 0 0 0 6.4 6.4"/>',
    calc: '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14v4M8 18h.01M12 18h.01"/>',
    box: '<path d="M20 7 12 3 4 7v10l8 4 8-4z"/><path d="m4 7 8 4 8-4"/><path d="M12 21V11"/>',
    tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2 2h3l2.7 12.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.6a1 1 0 0 0-.2-.6l-3.5-4.4A1 1 0 0 0 17.5 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    check: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect width="6" height="4" x="9" y="3" rx="1"/><path d="m9 14 2 2 4-4"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
    wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    coin: '<circle cx="12" cy="12" r="10"/><path d="M12 7v10"/><path d="M15.5 9.5c0-1.1-1.6-2-3.5-2s-3.5.9-3.5 2 1.6 2 3.5 2 3.5.9 3.5 2-1.6 2-3.5 2-3.5-.9-3.5-2"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    briefcase: '<rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    calendar: '<path d="M8 2v4M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    gear: '<path d="M9.7 4.1a2.3 2.3 0 0 1 4.6 0 2.3 2.3 0 0 0 3.3 1.9 2.3 2.3 0 0 1 2.3 4 2.3 2.3 0 0 0 0 3.8 2.3 2.3 0 0 1-2.3 4 2.3 2.3 0 0 0-3.3 1.9 2.3 2.3 0 0 1-4.6 0 2.3 2.3 0 0 0-3.3-1.9 2.3 2.3 0 0 1-2.3-4 2.3 2.3 0 0 0 0-3.8 2.3 2.3 0 0 1 2.3-4 2.3 2.3 0 0 0 3.3-1.9"/><circle cx="12" cy="12" r="3"/>',
    key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    arrow: '<path d="M7 17 17 7M9 7h8v8"/>',
  };
  const ikon = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IKON[n] || ''}</svg>`;

  // Seluruh modul. `page` = halaman go(); izinnya dibaca dari PAGE_PERM_MAP (navigation.js) supaya
  // satu sumber dengan penjaga go(). `hrTab` = tab halaman HR yang dibuka. Urutan = urutan isian.
  // Dashboard sengaja tidak ada: bagi pemegang izinnya, Beranda = Dashboard (tab Beranda).
  const MODUL = {
    penjualan: { label: 'Penjualan', page: 'penjualan', icon: 'clipboard', grup: 'Penjualan' },
    timeline: { label: 'Timeline', page: 'timeline', icon: 'flow', grup: 'Penjualan' },
    pelanggan: { label: 'Pelanggan', page: 'pelanggan', icon: 'users', grup: 'Penjualan' },
    katalog: { label: 'Katalog', page: 'katalog', icon: 'globe', grup: 'Penjualan' },
    leads: { label: 'Leads', page: 'leads', icon: 'phone', grup: 'Penjualan' },
    calc: { label: 'Kalkulator', page: 'calc', icon: 'calc', grup: 'Produksi & Stok' },
    database: { label: 'Bahan', page: 'database', icon: 'box', grup: 'Produksi & Stok' },
    produk: { label: 'Produk', page: 'produk', icon: 'tag', grup: 'Produksi & Stok' },
    pengadaan: { label: 'Pengadaan', page: 'pengadaan', icon: 'cart', grup: 'Produksi & Stok' },
    supplier: { label: 'Supplier', page: 'supplier', icon: 'truck', grup: 'Produksi & Stok' },
    opname: { label: 'Stok Opname', page: 'opname', icon: 'check', grup: 'Produksi & Stok' },
    tools: { label: 'Alat', page: 'tools', icon: 'wrench', grup: 'Produksi & Stok' },
    keuangan: { label: 'Keuangan', page: 'keuangan', icon: 'wallet', grup: 'Keuangan' },
    closing: { label: 'Closing Harian', page: 'closing', icon: 'coin', grup: 'Keuangan' },
    absen: { label: 'Absen', page: 'hr', icon: 'camera', grup: 'SDM' },
    hr: { label: 'HR & Payroll', page: 'hr', icon: 'briefcase', grup: 'SDM' },
    cuti: { label: 'Cuti & Izin', page: 'hr', hrTab: 'leaves', icon: 'calendar', grup: 'SDM' },
    lembur: { label: 'Lembur', page: 'hr', hrTab: 'overtime', icon: 'clock', grup: 'SDM' },
    slip: { label: 'Slip Gaji', page: 'hr', hrTab: 'myslips', icon: 'receipt', grup: 'SDM' },
    absensi: { label: 'Absensi', page: 'absensi', icon: 'calendar', grup: 'SDM' },
    settings: { label: 'Pengaturan', page: 'settings', icon: 'gear', grup: 'Lainnya' },
    'user-manager': { label: 'Pengguna', page: 'user-manager', icon: 'key', grup: 'Lainnya' },
    template: { label: 'Template', page: 'template', icon: 'doc', grup: 'Lainnya' },
    cms: { label: 'CMS Konten', page: 'cms', perm: 'marketing', icon: 'external', grup: 'Lainnya' },
  };

  // Per peran: grid Beranda (7 + Semua) dan tab bawah (Beranda + 3). Modul tanpa izin dilewati
  // lalu diisi dari urutan MODUL / cadangan tab — tiap akun selalu mendapat isian penuh.
  const GRID = {
    admin: ['penjualan', 'timeline', 'keuangan', 'closing', 'pengadaan', 'database', 'hr'],
    sales: ['penjualan', 'pelanggan', 'timeline', 'closing', 'calc', 'katalog', 'absen'],
    ops: ['absen', 'timeline', 'database', 'cuti', 'lembur', 'slip', 'calc'],
  };
  const TABS = {
    admin: ['penjualan', 'timeline', 'keuangan'],
    sales: ['penjualan', 'timeline', 'pelanggan'],
    ops: ['absen', 'timeline', 'database'],
  };
  const TAB_CADANGAN = ['penjualan', 'timeline', 'calc', 'leads', 'katalog', 'produk', 'database', 'absen'];
  const GRID_MAKS = 7;

  const izinHalaman = page => (typeof PAGE_PERM_MAP !== 'undefined' ? PAGE_PERM_MAP : []).find(m => m.page === page)?.perm;
  function boleh(key) {
    const m = MODUL[key];
    if (!m) return false;
    const perm = m.perm || izinHalaman(m.page);
    return !perm || (typeof hasPermission === 'function' && hasPermission(perm));
  }
  function kelompok() {
    if (typeof isAdmin === 'function' && isAdmin()) return 'admin';
    if (typeof hasPermission === 'function' && hasPermission('penjualan')) return 'sales';
    return 'ops';
  }
  function isi(utama, cadangan, maks) {
    const out = [];
    for (const k of [...utama, ...cadangan]) {
      if (out.length >= maks) break;
      if (!out.includes(k) && boleh(k)) out.push(k);
    }
    return out;
  }
  /** Beranda: Dashboard bagi pemegang izinnya (kartu Beranda di atasnya), selain itu #page-beranda */
  function halamanBeranda() {
    return typeof hasPermission === 'function' && hasPermission('dashboard') ? 'dash' : 'beranda';
  }

  function buka(key) {
    const m = MODUL[key];
    if (!m) return;
    if (typeof closeMoreMenu === 'function') closeMoreMenu();
    if (m.hrTab) window.__hrTabAwal = m.hrTab;
    return go(m.page);
  }
  async function buatOrder() {
    await go('penjualan');
    if (typeof openAddOrder === 'function') openAddOrder();
  }

  // ── Tab bawah ──────────────────────────────────────────────────────────
  function renderBottomNav() {
    const nav = document.getElementById('bottom-nav');
    if (!nav) return;
    const tabs = isi(TABS[kelompok()], TAB_CADANGAN, 3);
    const tombol = (page, label, icon, extra = '') =>
      `<button type="button" class="ni bnav-item" onclick="go('${page}')"${extra}><span class="bnav-ind">${ikon(icon, 21)}</span><span class="bnav-label">${label}</span></button>`;
    nav.innerHTML = tombol(halamanBeranda(), 'Beranda', 'home', ' data-beranda')
      + tabs.map(k => tombol(MODUL[k].page, MODUL[k].label, MODUL[k].icon)).join('');
    const aktif = document.querySelector('.page.on')?.id?.replace('page-', '');
    nav.querySelectorAll('.bnav-item').forEach(b => b.classList.toggle('on', Boolean(aktif) && b.getAttribute('onclick') === `go('${aktif}')`));
    renderSemua();
  }

  // ── "Semua" (sheet #more-menu) ─────────────────────────────────────────
  function renderSemua() {
    const wadah = document.getElementById('more-menu-isi');
    if (!wadah) return;
    const grup = [];
    for (const [k, m] of Object.entries(MODUL)) {
      if (!boleh(k)) continue;
      // Tab HR untuk pengelola payroll = "HR & Payroll"; portal karyawan = Absen/Cuti/Lembur/Slip.
      if (k === 'hr' && kelompok() !== 'admin') continue;
      if (k === 'slip' && kelompok() === 'admin') continue;
      let g = grup.find(x => x.nama === m.grup);
      if (!g) grup.push(g = { nama: m.grup, items: [] });
      g.items.push(k);
    }
    wadah.innerHTML = grup.map(g => `
      <div class="more-menu-grp">${g.nama}</div>
      <div class="more-menu-grid">${g.items.map(k => `<button type="button" class="more-item" data-modul="${k}" onclick="berandaBuka('${k}')"><span class="more-item-icon">${ikon(MODUL[k].icon, 22)}</span><span>${MODUL[k].label}</span></button>`).join('')}</div>`).join('');
  }

  // ── Kartu Beranda (sapaan + aksi + grid) ───────────────────────────────
  function salam() {
    const jam = new Date(Date.now() + 7 * 3600000).getUTCHours();
    if (jam < 11) return 'Selamat pagi';
    if (jam < 15) return 'Selamat siang';
    if (jam < 18) return 'Selamat sore';
    return 'Selamat malam';
  }
  function namaDepan() {
    const n = String((typeof _userNama !== 'undefined' && _userNama) || '').replace(/^\[DEV\]\s*/, '').trim();
    return n.includes('@') ? n.split('@')[0] : (n.split(/\s+/)[0] || '');
  }
  function berandaHtml() {
    const kel = kelompok();
    const e = typeof esc === 'function' ? esc : (s => String(s));
    const tanggal = new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    let aksi = '';
    if (kel !== 'ops' && boleh('penjualan')) {
      aksi = `<button type="button" class="mhub-cta" onclick="berandaBuatOrder()">${ikon('plus', 18)} Buat Order</button>`;
    } else if (boleh('absen')) {
      aksi = `<button type="button" class="mhub-cta" onclick="berandaBuka('absen')">${ikon('camera', 18)} Absen Hari Ini</button>`;
    }
    const nama = namaDepan();
    const grid = isi(GRID[kel], Object.keys(MODUL).filter(k => k !== 'hr' || kel === 'admin'), GRID_MAKS);
    return `
      <section class="mhub-hero">
        <h1 class="mhub-hi">${salam()}${nama ? `, ${e(nama)}` : ''}</h1>
        <div class="mhub-date">${tanggal}</div>
        ${aksi}
      </section>
      <section class="mhub-card" aria-label="Menu">
        <div class="mhub-grid">
          ${grid.map(k => `<button type="button" class="mhub-item" data-modul="${k}" onclick="berandaBuka('${k}')"><span class="mhub-ico">${ikon(MODUL[k].icon, 24)}</span><span class="mhub-lbl">${MODUL[k].label}</span></button>`).join('')}
          <button type="button" class="mhub-item mhub-semua" data-buka-semua onclick="toggleMoreMenu()"><span class="mhub-ico">${ikon('grid', 24)}</span><span class="mhub-lbl">Semua</span></button>
        </div>
      </section>`;
  }
  // ── "Perlu perhatian": order telat / jatuh tempo ≤ 2 hari (tahap 2b) ─────
  // Dari ORDERS yang sudah dimuat (tanpa request baru). Nominal hanya untuk izin uang order
  // (bolehLihatUangOrder — aturan yang sama dengan Worker); peran lain melihat deadline saja.
  const HARI_MS = 86400000;
  function tglWib() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
  function perluPerhatian() {
    const orders = typeof ORDERS !== 'undefined' && Array.isArray(ORDERS) ? ORDERS : [];
    const wf = window.AppWorkflow;
    if (!wf || !orders.length) return [];
    const hari = tglWib();
    const out = [];
    for (const o of orders) {
      if (!o?.deadline || ['done', 'cancelled', 'draft'].includes(o.status)) continue;
      const telat = wf.isOrderOverdue(o);
      const sisa = Math.round((Date.parse(String(o.deadline).slice(0, 10)) - Date.parse(hari)) / HARI_MS);
      if (telat || sisa <= 2) out.push({ o, telat, sisa });
    }
    return out.sort((a, b) => (b.telat - a.telat) || String(a.o.deadline).localeCompare(String(b.o.deadline)));
  }
  function perhatianHtml() {
    if (!boleh('penjualan') && !boleh('timeline')) return '';
    const semua = perluPerhatian();
    if (!semua.length) return '';
    const e = typeof esc === 'function' ? esc : (s => String(s));
    const uang = typeof bolehLihatUangOrder === 'function' && bolehLihatUangOrder();
    const nTelat = semua.filter(x => x.telat).length;
    const nDekat = semua.length - nTelat;
    const ringkas = [nTelat ? `${nTelat} telat` : '', nDekat ? `${nDekat} jatuh tempo ≤ 2 hari` : ''].filter(Boolean).join(' · ');
    const tujuan = boleh('penjualan') ? 'penjualan' : 'timeline';
    const inisial = n => String(n || 'Walk-in').split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    const tgl = d => new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const baris = semua.slice(0, 4).map(({ o, telat, sisa }) => {
      const st = window.AppWorkflow?.ORDER_STATUS_META?.[o.status] || {};
      const tag = telat
        ? `<span class="hrow-tag hrow-tag--bad">Telat · ${e(tgl(o.deadline))}</span>`
        : `<span class="hrow-tag hrow-tag--warn">${sisa <= 0 ? 'Hari ini' : sisa === 1 ? 'Besok' : e(tgl(o.deadline))}</span>`;
      return `<button type="button" class="hrow" data-order="${e(o.id)}" onclick="berandaBukaOrder('${e(o.id)}')">
        <span class="hrow-lead" style="color:${st.color || 'var(--text2)'};background:${st.bg || 'var(--card2)'}">${e(inisial(o.customer_nama))}</span>
        <span class="hrow-main"><span class="hrow-title">${e(o.customer_nama || 'Walk-in')}</span><span class="hrow-sub">${e(o.nomor_order || '')} · ${e(st.label || o.status || '')}</span></span>
        <span class="hrow-end">${uang && o._total != null && typeof idr === 'function' ? `<b class="hrow-amt">${idr(o._total)}</b>` : ''}${tag}</span>
      </button>`;
    }).join('');
    return `
      <section class="mhub-card mhub-sec" aria-label="Perlu perhatian">
        <div class="mhub-sec-hd">
          <div class="u-min0"><h2 class="mhub-sec-title">Perlu perhatian</h2><div class="mhub-sec-sub">${ringkas}</div></div>
          <button type="button" class="mhub-arrow" onclick="go('${tujuan}')" aria-label="Buka ${tujuan === 'penjualan' ? 'Penjualan' : 'Timeline'}">${ikon('arrow', 15)}</button>
        </div>
        <div class="hrow-list mhub-list">${baris}</div>
      </section>`;
  }
  async function bukaOrder(id) {
    if (typeof openOrd === 'function') return openOrd(id);
  }

  function renderBeranda() {
    const html = berandaHtml() + perhatianHtml();
    const dash = document.getElementById('m-hub-dash');
    if (dash) dash.innerHTML = html;
    const page = document.getElementById('page-beranda');
    if (page) page.innerHTML = `<div class="mhub-wrap mhub-solo">${html}</div>`;
  }

  Object.assign(window, {
    renderBerandaHp: renderBeranda,
    renderBottomNavHp: renderBottomNav,
    berandaBuka: buka,
    berandaBuatOrder: buatOrder,
    berandaBukaOrder: bukaOrder,
    berandaHalaman: halamanBeranda,
  });
})();
