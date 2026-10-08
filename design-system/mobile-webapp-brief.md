# BRIEF IMPLEMENTASI — Mobile-Friendly Webapp (Lacos WebApp)

> Dokumen ini adalah spesifikasi implementasi LENGKAP dan FINAL untuk membuat webapp
> desktop Lacos menjadi responsif (mobile-friendly). Semua keputusan desain di dokumen
> ini SUDAH DISETUJUI user — jangan mengubah keputusan, jangan menawarkan alternatif.
> Acuan visual: `design-system/mobile-webapp-mockup.html` (mockup statis yang sudah
> di-approve). Ikuti dokumen ini langkah demi langkah.

---

## 1. Konteks & Tujuan

Lacos WebApp adalah aplikasi manajemen bisnis advertising/signage (order, produksi,
bahan baku, keuangan) berupa **single-page app vanilla JavaScript** (BUKAN React/Vue).
Frontend berada di folder `frontend/` — file utamanya `frontend/index.html` (shell
dokumen berisi seluruh markup halaman & modal) plus modul JS di `frontend/modules/`
dan satu file CSS besar `frontend/assets/app.css`. Data diambil via `fetch` ke
Cloudflare Worker; auth via httpOnly cookie.

Saat ini layout hanya nyaman di desktop (sidebar kiri + tabel lebar + modal tengah).
Task ini membuat layout **responsif** untuk HP dan tablet dengan 3 transformasi:

1. Sidebar kiri → **bottom navbar** (mobile).
2. Tabel data → **card list** (mobile).
3. Modal overlay tengah → **full-screen sheet** (mobile).

**Yang TIDAK BERUBAH sama sekali:** business logic, semua panggilan API/fetch ke
Worker, data flow, nama fungsi existing, struktur data, permission system, dan
tampilan desktop (>1024px). Ini murni pekerjaan **presentasi/layout** — CSS media
query + sedikit JS UI baru di atas struktur yang sudah ada. Ini BUKAN rewrite dan
BUKAN redesign.

---

## 2. Constraint Arsitektur Keras (WAJIB DIBACA SEBELUM EDIT APAPUN)

Sumber: `frontend/modules/README.md` dan `memory/project_frontend_architecture.md`.

### 2.1 Cara aplikasi boot

- `frontend/index.html` = shell dokumen: semua markup halaman (`<div class="page" id="page-XXX">`)
  dan semua modal (`<div class="overlay" id="mo-XXX"><div class="modal">...`) ada inline
  di file ini (±3900 baris). JS logic TIDAK di sini — ada di `frontend/modules/`.
- Semua script dimuat sebagai **classic browser scripts** (BUKAN ES modules). Tidak ada
  `import`/`export`. Semua fungsi/variabel dibagi antar-file lewat global scope
  (`window`). Fungsi seperti `go()`, `oModal()`, `cModal()`, `rOrd()` adalah global.
- Urutan load terpusat di `frontend/modules/module-manifest.js`:
  - `APP_MODULE_SCRIPTS` = daftar modul eager (dimuat saat boot, urutan array =
    urutan eksekusi, dijamin oleh `script.async=false`).
  - `APP_PAGE_MODULES` = modul lazy per-halaman, dimuat oleh `go(page)` saat halaman
    pertama dibuka (contoh: `keuangan`, `pengadaan`, `settings`).
- Loader-nya `frontend/modules/module-loader.js` — JANGAN diubah.

### 2.2 Aturan keras

- **JANGAN mengubah urutan entri yang sudah ada** di `APP_MODULE_SCRIPTS`. Kalau perlu
  menambah file JS baru, TAMBAHKAN entri baru di posisi yang ditentukan dokumen ini
  (lihat Bab 8) — jangan menggeser/menghapus entri lain.
- **JANGAN memindahkan modul eager menjadi lazy** atau sebaliknya.
- **JANGAN mengonversi script apapun ke ES module** (`type="module"`, `import`, `export`).
- **JANGAN rename/hapus fungsi, ID elemen, atau class CSS yang sudah ada.** Banyak
  kode mereferensikan ID/class via string (`getElementById`, `querySelector`,
  atribut `onclick` inline). Menghapus satu class bisa merusak halaman lain.
- **JANGAN redesign ulang dari nol.** Semua perubahan adalah *progressive
  enhancement*: markup existing tetap, ditambah CSS media query + markup baru
  kecil (bottom nav) + satu file JS baru.
- CSS baru **ditambahkan di BAGIAN PALING BAWAH** `frontend/assets/app.css` dalam satu
  blok berkomentar jelas (lihat Bab 5–7). JANGAN mengedit rule CSS existing kecuali
  yang secara eksplisit disebut dokumen ini. File app.css sudah punya beberapa
  `@media` lama (baris ±1616, 1623, 3713, dst) — biarkan, jangan disentuh.
- Styling WAJIB memakai CSS variable (token) yang sudah ada di `:root` app.css.
  JANGAN hardcode warna baru.
- **DILARANG pakai emoji** di UI (label, teks, placeholder — aturan project).
- **JANGAN commit / push git.** Kerjakan di working tree, user yang akan review.
- Tidak perlu build step — frontend adalah static files, cukup refresh browser.

### 2.3 Fakta struktur yang dipakai brief ini (hasil riset codebase)

| Hal | Fakta |
|---|---|
| Sidebar | `<aside class="sidebar" id="sidebar">` di `frontend/index.html` baris ±67. Item nav = `<div class="ni" data-perm="X" onclick="go('page')" title="...">` berisi `<svg>` + `<span class="ni-label">Label</span>`. Ada group collapsible: `.ni-group-header` + `.ni-group-children` (id `grp-ops`, `grp-master`, `grp-mkt`). |
| Lebar sidebar | Default collapsed 68px; class `.sidebar.expanded` = 200px (toggle `toggleSidebar()` di `modules/core/shell-ui.js`, persist ke localStorage key `sb-expanded`). |
| Layout shell | `.shell{display:flex;height:100vh}` → `.sidebar` + `<main class="main">` → `.topbar` (48px) + `.content{flex:1;overflow-y:auto;padding:24px}` → banyak `.page` (`display:none`; `.page.on{display:block}`). |
| Navigasi | Fungsi global `async function go(p)` di `modules/core/navigation.js` baris 45. Ia: load lazy module, `history.pushState`, hapus `.on` dari semua `.page` dan semua `.ni`, lalu tambah `.on` ke `#page-`+p dan ke setiap `.ni` yang atribut `onclick`-nya mengandung `'p'`. |
| Permission | `rSidebarPermissions()` di `modules/core/app-bootstrap.js` baris 234: `document.querySelectorAll('[data-perm]')` → `el.style.display = hasPermission(perm) ? '' : 'none'`. Berlaku untuk SEMUA elemen ber-`data-perm`, bukan cuma sidebar. |
| Modal | Pola markup: `<div class="overlay" id="mo-XXX"><div class="modal" style="width:480px">...</div></div>`. CSS: `.overlay{position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:var(--z-overlay)}`, `.overlay.on{display:flex}`, `.modal{background:var(--card);border-radius:var(--r2);width:500px;max-width:95vw;max-height:90vh;overflow-y:auto}`. Banyak modal override lebar via inline `style="width:...px"`. |
| Buka/tutup modal | Global `oModal(id)` / `cModal(id)` di `modules/core/ui-controls.js` baris 4–21 (toggle class `on` + kelola z-index `_modalZ`). |
| Back button browser | `popstate` handler di `navigation.js` baris 125: kalau ada `.overlay.on`, tombol back Android/browser menutup modal teratas (sudah jadi behavior existing — jangan dirusak). |
| Tabel order | `rOrd()` di `modules/pages/orders-list.js` baris 94–128 render `<table>` ke `#ord-list` (halaman `page-penjualan`, index.html baris ±1285). Badge status via `ordBadge(s)` (pakai map `ORD_ST`), badge bayar via `paymentBadge(paid,total)`. Klik baris = `openOrd(id)` (buka modal `#mo-ord`). |
| Viewport meta | Sudah ada di index.html baris 6: `width=device-width, initial-scale=1.0` — tidak perlu ditambah. |

---

## 3. Design Tokens Reference (dari `frontend/assets/app.css`)

> **Catatan 2026-10-08:** tabel di bawah adalah salinan saat brief ditulis dan sebagian nilainya sudah berubah (mis. `--text3`, warna semantik mode terang, `--danger`). Sumber yang berlaku: `frontend/styles/_tokens.css`.

Dark mode = `:root` (default). Light mode = override di `body.light` (app.css baris
±2828). Token yang tidak di-override di `body.light` nilainya sama di kedua mode.
**Selalu pakai `var(--nama)` — jangan tulis hex langsung.**

| Token | Dark (`:root`) | Light (`body.light`) | Fungsi |
|---|---|---|---|
| `--bg` | `#0e0e12` | `#f2f2f7` | Background utama |
| `--bg2` | `#13131a` | `#e8e8ef` | Background sekunder (sidebar, topbar) |
| `--card` | `#17171f` | `#ffffff` | Permukaan card / modal |
| `--card2` | `#20202e` | `#f0f0f8` | Permukaan card level 2 |
| `--border` | `rgba(255,255,255,.09)` | `rgba(0,0,0,.07)` | Border halus |
| `--border2` | `rgba(255,255,255,.13)` | `rgba(0,0,0,.12)` | Border lebih tegas |
| `--accent` | `#e8293a` | `#e8293a` | Merah brand (aktif, CTA) |
| `--accent2` | `#ff5566` | `#c41e2e` | Merah sekunder |
| `--accent-dim` | `rgba(232,41,58,.13)` | `rgba(232,41,58,.09)` | Background aksen tipis |
| `--accent-glow` | `rgba(232,41,58,.28)` | `rgba(232,41,58,.18)` | Glow aksen |
| `--text` | `#f0f0f5` | `#1a1a2e` | Teks utama |
| `--text2` | `#8b8b9e` | `#5a5a78` | Teks sekunder |
| `--text3` | `#6b6b82` | `#9898b2` | Teks meta/label |
| `--success` | `#22c55e` | `#16a34a` | Hijau status |
| `--success-dim` | `rgba(34,197,94,.13)` | `rgba(22,163,74,.11)` | Bg hijau tipis |
| `--success-bright` | `#34d399` | (sama) | Hijau terang (angka positif) |
| `--info` / `--info-dim` | `#4fa3e0` / `rgba(79,163,224,.13)` | (sama) | Biru info |
| `--warning` / `--warning-dim` | `#fb923c` / `rgba(251,146,60,.15)` | (sama) | Oranye |
| `--danger` / `--danger-dim` | `#e8293a` / `rgba(232,41,58,.13)` | (sama) | Merah bahaya |
| `--danger-soft` | `#f87171` | (sama) | Merah lunak (overdue) |
| `--font` | `'Plus Jakarta Sans',sans-serif` | (sama) | Font UI |
| `--mono` | `'JetBrains Mono',monospace` | (sama) | Font angka/nomor |
| `--r` / `--r2` / `--r-sm` | `12px` / `18px` / `8px` | (sama) | Border radius |
| `--control-h` | `40px` | (sama) | Tinggi kontrol form |

Token pendukung lain yang boleh dipakai (nilai sama kedua mode):

- Z-index: `--z-sidebar:10`, `--z-topbar:20`, `--z-overlay:999` (dipakai `.overlay`),
  `--z-float:9999`. **Bottom nav pakai `z-index: var(--z-topbar)`** supaya tetap di
  bawah overlay/modal.
- Motion: `--dur-200:.2s`, `--dur-280:.28s`, `--ease-standard:cubic-bezier(.4,0,.2,1)`,
  `--ease-pop:cubic-bezier(.2,.9,.2,1)`.
- Spacing literal: `--space-4` … `--space-32` (nama = nilai px, mis. `--space-12` = 12px).
- Font-size: `--fs-9` … `--fs-14` (nama = nilai px, `--fs-10-5` = 10.5px).
- Shadow: `--shadow-sm`, `--shadow-md`, `--shadow-lg`.
- Warna status order: `--st-blue`, `--st-purple`, `--st-orange`, dll — TAPI untuk badge
  order JANGAN pakai manual; selalu lewat fungsi `ordBadge()` yang sudah ada.

Catatan: mockup HTML memakai nama token yang identik dengan app.css, jadi CSS dari
mockup bisa diadaptasi hampir langsung.

---

## 4. Breakpoint Spec (FINAL — jangan diubah)

| Rentang | Nama | Perilaku |
|---|---|---|
| `max-width: 767.98px` | **MOBILE** | Sidebar disembunyikan total. Bottom navbar muncul. Tabel utama jadi card list. Modal jadi full-screen sheet. |
| `min-width: 768px` dan `max-width: 1024px` | **TABLET** | Layout desktop DIPERTAHANKAN, tapi sidebar DIPAKSA collapsed (ikon-saja, 68px) — BUKAN layout mobile. Tidak ada bottom nav. Modal tetap modal biasa. |
| `min-width: 1024.02px` | **DESKTOP** | Tidak ada perubahan apapun. Nol regression. |

Tulis persis:

```css
@media (max-width: 767.98px) { /* MOBILE */ }
@media (min-width: 768px) and (max-width: 1024px) { /* TABLET */ }
/* DESKTOP = default rules, tanpa media query */
```

Gunakan `767.98px` (bukan `767px`) agar tepat di 768px sudah masuk mode tablet dan
tidak ada celah 767–768.

Semua CSS baru diletakkan di **akhir file `frontend/assets/app.css`**, dibungkus:

```css
/* =========================================================================
   MOBILE-FRIENDLY WEBAPP — responsive layer (bottom nav, card list, sheet)
   Ditambahkan sesuai design-system/mobile-webapp-brief.md. Jangan pindah.
   ========================================================================= */
```

---

## 5. Komponen 1 — Sidebar → Bottom Navbar

### 5.1 Keputusan final isi navbar (SUDAH DIKUNCI USER)

5 tab, urutan kiri → kanan:

| # | Label | Aksi klik | data-perm | Ikon (ambil SVG dari sidebar existing) |
|---|---|---|---|---|
| 1 | Dashboard | `go('dash')` | `dashboard` | SVG dari `.ni` Dashboard (index.html baris ±77) |
| 2 | Penjualan | `go('penjualan')` | `penjualan` | SVG dari `.ni` Penjualan (baris ±81) |
| 3 | Timeline | `go('timeline')` | `timeline` | SVG dari `.ni` Timeline (baris ±85) |
| 4 | Bahan | `go('database')` | `database` | SVG dari `.ni` Bahan Baku (baris ±130) |
| 5 | Lainnya | `toggleMoreMenu()` (JS baru) | (tanpa data-perm) | Ikon titik-tiga horizontal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>` |

Tab **"Lainnya"** membuka panel **grid menu** (bukan submenu tersembunyi/dropdown
kecil) berisi minimal: **Pengadaan, Keuangan, Produk, Settings** (keputusan user),
DITAMBAH semua modul lain yang di sidebar desktop punya `data-perm` supaya tetap bisa
diakses di HP: Pelanggan (`go('pelanggan')`), Supplier (`go('supplier')`), Katalog
(`go('katalog')`), Calculator (`go('calc')`), Absensi (`go('absensi')`), Leads
(`go('leads')`), Portfolio (`go('portfolio')`), Blog (`go('blog')`), Media
(`go('media')`). Empat item pertama (Pengadaan, Keuangan, Produk, Settings) tampil
paling atas dalam urutan itu. Setiap item membawa `data-perm` yang SAMA dengan item
sidebar padanannya (Settings pakai `data-perm="settings"`; Pengadaan `pengadaan`;
Keuangan `keuangan`; Produk `produk`; Leads/Portfolio/Blog/Media `marketing`;
Pelanggan `pelanggan`; Supplier `supplier`; Katalog `katalog`; Calculator `calc`;
Absensi `absensi`) — dengan begitu `rSidebarPermissions()` otomatis menyembunyikan
item yang tidak boleh diakses user, TANPA edit kode permission.

### 5.2 Markup baru (edit `frontend/index.html`)

Sisipkan tepat SEBELUM tag penutup `</div>` milik `<div class="shell" id="app">`
(setelah `</main>`). Jangan menaruh di dalam `.main` atau `.sidebar`.

```html
<!-- MOBILE BOTTOM NAV — hanya tampil <768px (lihat CSS mobile layer) -->
<nav class="bottom-nav" id="bottom-nav">
  <div class="ni bnav-item" data-perm="dashboard" onclick="go('dash')">
    [SVG Dashboard — copy persis dari sidebar]
    <span class="bnav-label">Dashboard</span>
  </div>
  <div class="ni bnav-item" data-perm="penjualan" onclick="go('penjualan')">
    [SVG Penjualan]
    <span class="bnav-label">Penjualan</span>
  </div>
  <div class="ni bnav-item" data-perm="timeline" onclick="go('timeline')">
    [SVG Timeline]
    <span class="bnav-label">Timeline</span>
  </div>
  <div class="ni bnav-item" data-perm="database" onclick="go('database')">
    [SVG Bahan Baku]
    <span class="bnav-label">Bahan</span>
  </div>
  <div class="bnav-item" id="bnav-more" onclick="toggleMoreMenu()">
    [SVG titik-tiga]
    <span class="bnav-label">Lainnya</span>
  </div>
</nav>

<!-- MOBILE "LAINNYA" MENU — grid modul -->
<div class="more-menu" id="more-menu">
  <div class="more-menu-grid">
    <div class="more-item" data-perm="pengadaan" onclick="go('pengadaan');closeMoreMenu()">[SVG Pengadaan]<span>Pengadaan</span></div>
    <div class="more-item" data-perm="keuangan" onclick="go('keuangan');closeMoreMenu()">[SVG Keuangan]<span>Keuangan</span></div>
    <div class="more-item" data-perm="produk" onclick="go('produk');closeMoreMenu()">[SVG Produk]<span>Produk</span></div>
    <div class="more-item" data-perm="settings" onclick="go('settings');closeMoreMenu()">[SVG gear/settings]<span>Settings</span></div>
    <div class="more-item" data-perm="pelanggan" onclick="go('pelanggan');closeMoreMenu()">[SVG]<span>Pelanggan</span></div>
    <div class="more-item" data-perm="supplier" onclick="go('supplier');closeMoreMenu()">[SVG]<span>Supplier</span></div>
    <div class="more-item" data-perm="katalog" onclick="go('katalog');closeMoreMenu()">[SVG]<span>Katalog</span></div>
    <div class="more-item" data-perm="calc" onclick="go('calc');closeMoreMenu()">[SVG]<span>Calculator</span></div>
    <div class="more-item" data-perm="absensi" onclick="go('absensi');closeMoreMenu()">[SVG]<span>Absensi</span></div>
    <div class="more-item" data-perm="marketing" onclick="go('leads');closeMoreMenu()">[SVG]<span>Leads</span></div>
    <div class="more-item" data-perm="marketing" onclick="go('portfolio');closeMoreMenu()">[SVG]<span>Portfolio</span></div>
    <div class="more-item" data-perm="marketing" onclick="go('blog');closeMoreMenu()">[SVG]<span>Blog</span></div>
    <div class="more-item" data-perm="marketing" onclick="go('media');closeMoreMenu()">[SVG]<span>Media</span></div>
  </div>
</div>
```

Penting — kenapa item nav utama diberi class `ni`:
`go()` di `navigation.js` men-set state aktif dengan `querySelectorAll('.ni')` dan
mencocokkan atribut `onclick` yang mengandung `'nama-page'`. Dengan memberi class
`ni` + `data-perm`, bottom nav mendapat **state aktif dan permission-hiding otomatis
tanpa mengubah navigation.js maupun app-bootstrap.js**. Tab "Lainnya" TIDAK diberi
class `ni` (ia bukan halaman) — state aktifnya diurus JS baru (Bab 5.4).

CATATAN: karena `.ni` punya styling sidebar (width 40px dll), CSS mobile layer di
bawah meng-override penampilan `.bottom-nav .ni` sepenuhnya. Di desktop bottom nav
`display:none` sehingga tidak berdampak apapun.

### 5.3 CSS (tambahkan di mobile layer, akhir app.css)

Ukuran mengacu mockup (`.p-btmnav`, `.bn` di mockup): ikon 20×20, label 10px,
padding vertikal 6–8px, item flex kolom.

```css
/* ---- Bottom nav & more menu: default (desktop/tablet) disembunyikan ---- */
.bottom-nav, .more-menu { display: none; }

@media (max-width: 767.98px) {
  /* Sidebar hilang total di mobile */
  .sidebar { display: none !important; }

  /* Ruang untuk bottom nav supaya konten tidak tertutup */
  .content { padding: 14px 12px calc(76px + env(safe-area-inset-bottom)); }

  .bottom-nav {
    display: flex;
    position: fixed;
    left: 0; right: 0; bottom: 0;
    z-index: var(--z-topbar);
    background: var(--card);
    border-top: 1px solid var(--border);
    padding: 6px 4px calc(8px + env(safe-area-inset-bottom));
  }
  /* Override penuh styling .ni sidebar untuk konteks bottom nav */
  .bottom-nav .bnav-item {
    flex: 1;
    width: auto; height: auto;
    display: flex; flex-direction: column; align-items: center;
    gap: 3px;
    padding: 4px 0;
    margin: 0;
    border-radius: var(--r-sm);
    color: var(--text3);
    font-size: 10px; font-weight: 600;
    cursor: pointer;
    background: none;
  }
  .bottom-nav .bnav-item svg { width: 20px; height: 20px; }
  .bottom-nav .bnav-item .bnav-label {
    /* netralkan styling .ni-label sidebar jika ikut terwarisi */
    opacity: 1; max-width: none; overflow: visible;
    font-size: 10px; color: inherit;
  }
  .bottom-nav .bnav-item.on,
  .bottom-nav .bnav-item.more-on { color: var(--accent); background: none; }

  /* Panel "Lainnya" — muncul di atas bottom nav */
  .more-menu.open {
    display: block;
    position: fixed;
    left: 0; right: 0;
    bottom: calc(58px + env(safe-area-inset-bottom));
    z-index: var(--z-topbar);
    background: var(--card);
    border-top: 1px solid var(--border2);
    border-radius: var(--r2) var(--r2) 0 0;
    box-shadow: var(--shadow-lg);
    padding: 16px 14px;
    animation: fu var(--dur-200) var(--ease-pop);
  }
  .more-menu-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px 6px;
  }
  .more-item {
    display: flex; flex-direction: column; align-items: center; gap: 6px;
    padding: 10px 2px;
    border-radius: var(--r);
    color: var(--text2);
    font-size: 10.5px; font-weight: 600; text-align: center;
    cursor: pointer;
  }
  .more-item svg { width: 22px; height: 22px; }
  .more-item:active { background: var(--card2); }
}
```

(`fu` adalah keyframe fade-up yang sudah ada di app.css baris ±1025 — reuse, jangan
buat keyframe duplikat.)

### 5.4 Perilaku JS (masuk file baru `frontend/modules/core/mobile-shell.js` — Bab 8)

- `toggleMoreMenu()` / `closeMoreMenu()`: toggle class `open` pada `#more-menu` dan
  class `more-on` pada `#bnav-more`. Klik di luar panel menutup panel (listener
  `document` yang cek `!e.target.closest('#more-menu,#bnav-more')`).
- State aktif tab "Lainnya": setelah navigasi apapun, jika halaman aktif BUKAN salah
  satu dari `dash|penjualan|timeline|database`, tab Lainnya diberi class `more-on`;
  kalau iya, dihapus. Implementasi paling aman tanpa mengedit `navigation.js`
  adalah wrap fungsi global `go`:

```js
(function initMobileNavSync() {
  const MAIN_TABS = ['dash', 'penjualan', 'timeline', 'database'];
  const origGo = window.go;
  window.go = async function (p, fromPop) {
    await origGo(p, fromPop);
    const more = document.getElementById('bnav-more');
    if (more) more.classList.toggle('more-on', !MAIN_TABS.includes(p));
    closeMoreMenu();
  };
})();
```

  Wrapper ini valid karena semua pemanggil (`onclick` inline, modul lain, popstate)
  me-resolve `go` lewat global scope. JANGAN mengedit isi `navigation.js`.

### 5.5 Topbar & tablet

- **Mobile:** topbar (48px) TETAP tampil (berisi judul halaman + search + notif).
  Sembunyikan hint teks search dan kbd `/` supaya muat:
  ```css
  @media (max-width: 767.98px) {
    .tb-search-hint, .tb-kbd { display: none; }
    .topbar { padding: 0 10px; }
  }
  ```
- **Tablet (768–1024px):** sidebar TETAP ADA tapi dipaksa mode collapsed (ikon-saja),
  meski user pernah expand di desktop (localStorage `sb-expanded=1`). Paksa via CSS
  saja — jangan sentuh JS:
  ```css
  @media (min-width: 768px) and (max-width: 1024px) {
    .sidebar, .sidebar.expanded { width: 68px; align-items: center; padding: 20px 0; }
    .sidebar.expanded .ni { width: 40px; padding: 0; justify-content: center; }
    .sidebar.expanded .ni-label { opacity: 0; max-width: 0; }
    .sidebar.expanded .ni-group-header .ni-label,
    .sidebar.expanded .ni-group-header .ni-chevron {
      position: absolute; width: 0; overflow: hidden; opacity: 0; pointer-events: none;
    }
    #sb-toggle { display: none; }  /* tombol expand tidak relevan saat dipaksa */
  }
  ```
  Perilaku hover-flyout group (`sbHoverGroup`) mode collapsed sudah ada dan tetap
  berfungsi — jangan diubah.

---

## 6. Komponen 2 — Tabel → Card Layout

### 6.1 Prinsip umum

- HANYA berlaku `max-width: 767.98px`. Desktop & tablet tetap tabel.
- Pendekatan: fungsi render me-render **dua markup sekaligus** — tabel existing
  (dibungkus `.tw`, sudah ada) DAN card list baru (`.mcard-list`). CSS menentukan
  mana yang tampil. Kelebihan: tidak butuh listener `resize`, tidak render ulang saat
  rotasi layar. Data sudah dipaginasi sehingga duplikasi DOM kecil.

```css
.mcard-list { display: none; }
@media (max-width: 767.98px) {
  .mcard-list { display: block; padding: 10px 12px; }
  .mcard-list + * { }
  /* sembunyikan tabel yang punya versi card di kontainer yang sama */
  .has-mcards .tw { display: none; }
}
```

(Beri class `has-mcards` pada elemen kontainer list — untuk order: elemen
`#ord-list` — dari JS saat render, supaya tabel lain di app TIDAK ikut tersembunyi.)

### 6.2 Spec card (pilot: Penjualan / daftar order)

File yang diedit: `frontend/modules/pages/orders-list.js`, fungsi `rOrd()`
(baris 94–128). JANGAN mengubah logika filter/sort/pagination — hanya menambah
output markup card setelah markup tabel.

Struktur satu card (adaptasi `.mcard` mockup; data sama persis dengan kolom tabel):

```html
<div class="mcard" onclick="openOrd('${o.id}')">
  <div class="mcard-row1">
    <div class="mcard-cust">
      ${esc(o.customer_nama || 'Walk-in')}
      <span class="mcard-ono">${esc(o.nomor_order)}</span>
    </div>
    ${ordBadge(o.status)}
  </div>
  <div class="mcard-kv"><span class="k">Pembayaran</span><span class="v">${paymentBadge(o._paid, o._total)}</span></div>
  <div class="mcard-kv"><span class="k">Tanggal</span><span class="v num">${tanggalFormatIdSamaDenganTabel}</span></div>
  <div class="mcard-foot">
    <div class="mcard-total">${o._total != null ? idr(o._total) : '—'}<small>Total order</small></div>
    <span class="mcard-chev">Detail &rsaquo;</span>
  </div>
</div>
```

Aturan konten:

- Baris 1: **nama customer** (bold 13.5px) + **nomor order** monospace 10px
  `var(--text3)` di bawahnya; **badge status** di kanan — WAJIB pakai fungsi
  `ordBadge(o.status)` existing (jangan bikin badge sendiri). Jika order overdue
  (`_ordOverdueSet.has(o.id)`), tambahkan tag OVERDUE persis markup yang dipakai di
  tabel (copy string dari rOrd baris 120).
- Key-value stacked: Pembayaran (`paymentBadge`), Tanggal (format
  `toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'})` — sama
  dengan tabel).
- Footer: total besar (monospace, bold; pakai helper `idr()` existing) + teks
  "Detail ›" warna `var(--accent)`.
- Tap seluruh card = `openOrd(o.id)` (fungsi existing — buka modal detail order,
  yang di mobile otomatis jadi sheet, Bab 7).
- Tombol copy nomor order (ikon di kolom terakhir tabel) TIDAK dimasukkan ke card
  (area tap terlalu kecil di HP; nomor order tetap terbaca di card).
- Empty state: blok `.empty` existing sudah dipakai `rOrd()` — biarkan, berlaku untuk
  kedua mode.

CSS card (mobile layer):

```css
@media (max-width: 767.98px) {
  .mcard {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--r);
    padding: 12px 13px;
    margin-bottom: 10px;
    cursor: pointer;
  }
  .mcard-row1 { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; }
  .mcard-cust { font-weight: 700; font-size: 13.5px; flex: 1; line-height: 1.25; color: var(--text); }
  .mcard-ono  { display: block; font-family: var(--mono); font-size: 10px; color: var(--text3); font-weight: 500; margin-top: 2px; }
  .mcard-kv   { display: flex; justify-content: space-between; align-items: center; font-size: 12px; padding: 3px 0; }
  .mcard-kv .k { color: var(--text3); }
  .mcard-kv .v { color: var(--text); font-weight: 600; text-align: right; }
  .mcard-kv .v.num { font-family: var(--mono); font-size: 11.5px; }
  .mcard-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 9px; padding-top: 9px; border-top: 1px solid var(--border); }
  .mcard-total { font-family: var(--mono); font-weight: 700; font-size: 13px; color: var(--text); }
  .mcard-total small { font-family: var(--font); font-weight: 500; font-size: 10px; color: var(--text3); display: block; }
  .mcard-chev { font-size: 11px; color: var(--accent); font-weight: 700; }
}
```

Perubahan konkret di `rOrd()`: setelah string tabel dibangun, bangun juga string
card list, lalu:

```js
el.classList.add('has-mcards');
el.innerHTML = headerCountHtml + tableHtml + `<div class="mcard-list">${cardsHtml}</div>`;
```

### 6.3 Penyesuaian pendukung halaman Penjualan di mobile

```css
@media (max-width: 767.98px) {
  .ord-filter-bar { flex-wrap: wrap; gap: 6px; }
  .ord-filter-bar .inp#ord-srch { width: 100%; }
  #ord-tabs { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .ph { flex-wrap: wrap; gap: 10px; }
}
```

(Selector di atas cek dulu di codebase; kalau `.ord-filter-bar` sudah wrap secara
default, lewati. Prinsip: jangan ada horizontal scroll di body.)

### 6.4 Generalisasi ke modul tabel lain (JANGAN dikerjakan di fase pertama)

Pola yang sama dapat direplikasi ke tabel lain (Bahan Baku `rDB()`, Pengadaan
`rPengadaan()`, Pelanggan `rCust()`, dll): render tabel + `.mcard-list` berdampingan,
kontainer diberi `has-mcards`, field prioritas = 2–4 kolom terpenting + 1 angka
utama di footer. **Kerjakan HANYA setelah pilot Penjualan selesai dan di-approve
user.** Untuk tabel yang belum ditransformasi, fallback minimum supaya tetap
terpakai di HP: pastikan wrapper `.tw` bisa scroll horizontal
(`.tw{overflow-x:auto}` — cek apakah sudah; kalau belum, tambahkan hanya di mobile
layer).

---

## 7. Komponen 3 — Modal → Full-screen Sheet

### 7.1 Perilaku (KEPUTUSAN FINAL)

Di `max-width:767.98px`, SEMUA `.overlay > .modal` tampil sebagai sheet full-screen:

- Slide-in **dari bawah**, durasi `.28s`, easing `var(--ease-pop)` (sama dengan
  mockup `@keyframes slideup`).
- Ditutup dengan **DUA cara, dua-duanya WAJIB**:
  1. **Tombol back** di kiri-atas sheet (di-inject JS, Bab 7.4).
  2. **Swipe-down gesture** (Bab 7.5).
- Bonus yang sudah ada gratis: tombol back Android/browser juga menutup modal
  (handler `popstate` existing di navigation.js) — jangan dirusak.
- Tombol-tombol footer modal existing tetap berfungsi; CSS membuat area footer
  modal (elemen terakhir modal yang berisi tombol) tetap terjangkau karena sheet
  full-height dengan body scrollable.

### 7.2 CSS transformasi (mobile layer)

Banyak modal punya inline `style="width:480px"` dsb, jadi WAJIB `!important`:

```css
@media (max-width: 767.98px) {
  .overlay.on {
    align-items: stretch;
    justify-content: stretch;
    padding: 0;
    backdrop-filter: none;
  }
  .overlay .modal {
    width: 100vw !important;
    max-width: 100vw !important;
    height: 100dvh;
    max-height: 100dvh !important;
    border-radius: 0;
    border: none;
    display: flex;
    flex-direction: column;
    animation: sheet-in var(--dur-280) var(--ease-pop);
    /* dipakai gesture swipe: */
    will-change: transform;
  }
  @keyframes sheet-in {
    from { transform: translateY(100%); }
    to   { transform: none; }
  }
  /* Tombol back hasil inject JS */
  .sheet-back-btn {
    position: sticky; top: 0;
    align-self: flex-start;
    margin: 10px 0 0 10px;
    width: 34px; height: 34px;
    border-radius: 10px;
    background: var(--card2);
    border: 1px solid var(--border);
    color: var(--text);
    display: grid; place-items: center;
    font-size: 18px; line-height: 1;
    cursor: pointer;
    z-index: 5;
    flex-shrink: 0;
  }
}
@media (min-width: 768px) {
  .sheet-back-btn { display: none; }
}
```

Catatan teknis:
- `100dvh` (dynamic viewport height) penting untuk browser HP dengan address bar
  dinamis. Fallback: tulis `height:100vh;` di baris sebelum `height:100dvh;`.
- JANGAN mengubah rule `.overlay` / `.modal` existing di bagian atas app.css —
  semua override hanya di dalam media query mobile.
- Modal split besar `#mo-ord .od-modal-split` punya width inline `980px !important`
  di CSS (app.css baris ±3742) — override mobile `width:100vw !important` di atas
  harus MENANG. Karena specificity sama dan mobile layer ada di akhir file, ia
  menang. Verifikasi manual modal order (`#mo-ord`) di HP setelah implementasi;
  jika layout split 2 kolom masih 2 kolom, tambahkan:
  ```css
  @media (max-width: 767.98px) {
    .od-split { grid-template-columns: 1fr; overflow-y: auto; }
    .od-split-rail { border-left: none; border-top: 1px solid var(--border); }
  }
  ```

### 7.3 JANGAN mengubah `oModal`/`cModal` di `ui-controls.js`

Kedua fungsi itu dipakai di seluruh app dan punya side-effect state (`_modalZ`,
reset flag `mo-ord`). Semua behavior mobile ditambahkan dari LUAR, di
`core/mobile-shell.js`, dengan wrapper + event delegation.

### 7.4 Inject tombol back (di `core/mobile-shell.js`)

```js
function _isMobileView() { return window.matchMedia('(max-width: 767.98px)').matches; }

(function initSheetBackButton() {
  const origOModal = window.oModal;
  window.oModal = function (id) {
    origOModal(id);
    if (!_isMobileView()) return;
    const overlay = document.getElementById(id);
    const modal = overlay && overlay.querySelector('.modal');
    if (!modal || modal.querySelector(':scope > .sheet-back-btn')) return;
    const btn = document.createElement('button');
    btn.className = 'sheet-back-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Kembali');
    btn.innerHTML = '&lsaquo;';  /* karakter ‹ — bukan emoji */
    btn.onclick = function (e) { e.stopPropagation(); cModal(id); };
    modal.prepend(btn);
  };
})();
```

Catatan: sebagian modal dibuka dengan menambah class `on` langsung tanpa `oModal`
— itu kasus minoritas; fase pertama cukup cover jalur `oModal`. Jangan mengejar
100% modal di fase awal.

### 7.5 Swipe-down gesture (vanilla touch events — TANPA library)

Spec gesture (FINAL):

- Mulai drag: `touchstart` di dalam `.modal` HANYA dianggap kandidat drag jika
  konten modal sedang scroll di posisi paling atas (`modal.scrollTop <= 0`), supaya
  tidak bentrok dengan scroll konten.
- Selama `touchmove`: jika delta-Y > 0 (jari turun) dan |deltaY| > |deltaX| (dominan
  vertikal), set `modal.style.transform = 'translateY(' + deltaY + 'px)'` dan
  `e.preventDefault()`. Jika deltaY < 0, batalkan drag (biarkan scroll normal).
- Pada `touchend`, TUTUP modal jika **salah satu**:
  - jarak drag `deltaY >= 120` px, ATAU
  - kecepatan `deltaY / durasiMs >= 0.5` px/ms (flick cepat) dengan deltaY minimal 30px.
- Jika tidak memenuhi: animasikan kembali `transform` ke `none` dengan transition
  `transform .2s var(--ease-standard)`, lalu hapus transition setelah selesai.
- Saat menutup via gesture: animasikan `translateY(100%)` `.2s` dulu, setelah
  `transitionend` (atau timeout 220ms) panggil `cModal(id)` dan reset
  `modal.style.transform = ''`.
- Listener dipasang dengan **event delegation di `document`** (`touchstart` di
  `document`, cari `e.target.closest('.overlay.on .modal')`) sehingga modal yang
  dirender dinamis ikut ter-cover, dan hanya aktif ketika `_isMobileView()`.
- `touchmove` listener didaftarkan dengan `{ passive: false }` (perlu untuk
  `preventDefault`). `touchstart` boleh `{ passive: true }`.

Kerangka implementasi (masuk `core/mobile-shell.js`):

```js
(function initSheetSwipe() {
  let modal = null, overlayId = null, startY = 0, startX = 0, startT = 0,
      dragging = false, decided = false;

  document.addEventListener('touchstart', (e) => {
    if (!_isMobileView()) return;
    const m = e.target.closest('.overlay.on .modal');
    if (!m || m.scrollTop > 0) return;
    modal = m;
    overlayId = m.closest('.overlay').id;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startT = Date.now();
    dragging = true; decided = false;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!dragging || !modal) return;
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;
    if (!decided) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;   // belum jelas arah
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { dragging = false; return; }
      decided = true;
    }
    e.preventDefault();
    modal.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
  }, { passive: false });

  document.addEventListener('touchend', (e) => {
    if (!dragging || !modal) { dragging = false; return; }
    dragging = false;
    if (!decided) { modal = null; return; }
    const dy = e.changedTouches[0].clientY - startY;
    const dt = Math.max(1, Date.now() - startT);
    const shouldClose = dy >= 120 || (dy >= 30 && dy / dt >= 0.5);
    const m = modal, id = overlayId;
    m.style.transition = 'transform .2s var(--ease-standard)';
    if (shouldClose) {
      m.style.transform = 'translateY(100%)';
      setTimeout(() => {
        cModal(id);
        m.style.transition = ''; m.style.transform = '';
      }, 220);
    } else {
      m.style.transform = '';
      setTimeout(() => { m.style.transition = ''; }, 220);
    }
    modal = null;
  });
})();
```

Batasan yang disengaja: gesture hanya aktif ketika konten modal berada di scroll
teratas. Ini standar pola bottom-sheet dan mencegah konflik dengan scrolling.

---

## 8. File JS Baru & Registrasi di Manifest

1. Buat file baru: `frontend/modules/core/mobile-shell.js`. Isinya SEMUA JS baru dari
   dokumen ini: `toggleMoreMenu`/`closeMoreMenu`, wrapper `go` (sync tab Lainnya),
   wrapper `oModal` (inject back button), swipe gesture, helper `_isMobileView`.
   Format file mengikuti modul lain: classic script, fungsi dideklarasikan global
   (function declaration biasa) atau IIFE untuk yang self-contained. TANPA
   `import`/`export`.
2. Registrasi: edit `frontend/modules/module-manifest.js`, array
   `APP_MODULE_SCRIPTS`. Tambahkan entri `'core/mobile-shell.js'` **tepat SEBELUM**
   `'core/app-init.js'` (entri terakhir array, baris ±62). Alasan posisi: file ini
   me-wrap `go` dan `oModal`, jadi harus dieksekusi SETELAH `navigation.js` dan
   `ui-controls.js` mendefinisikannya, dan sebelum `app-init.js` memanggil `init()`.
   JANGAN mengubah entri lain.
3. Update singkat `frontend/modules/README.md`: tambah `core/mobile-shell.js` ke
   Domain Map "Core shell/runtime" (satu baris, jangan restrukturisasi README).

---

## 9. Urutan Kerja yang Disarankan (bertahap, BUKAN big-bang)

Kerjakan dan verifikasi PER TAHAP. Setelah tiap tahap, minta user cek sebelum lanjut.

**Tahap 0 — Baseline.** Buka app di browser desktop, pastikan normal. Buka DevTools
→ toggle device toolbar → 375px. Catat kondisi rusak sekarang (referensi before).

**Tahap 1 — CSS layer + tablet.** Tambahkan blok komentar mobile layer di akhir
app.css + rule tablet (Bab 5.5) + penyembunyian sidebar mobile + padding `.content`.
Test: 1) desktop >1024px tidak berubah sedikitpun; 2) 800px sidebar jadi ikon-saja
walau sebelumnya expanded; 3) 375px sidebar hilang (bottom nav belum ada — wajar).

**Tahap 2 — Bottom nav + menu Lainnya.** Markup index.html (Bab 5.2), CSS (5.3),
file `core/mobile-shell.js` berisi `toggleMoreMenu`/`closeMoreMenu` + wrapper `go`,
registrasi manifest (Bab 8). Test di 375px: 5 tab tampil, tap pindah halaman, state
aktif benar (termasuk Lainnya menyala saat berada di halaman non-utama), permission
tetap bekerja (login role terbatas → item tersembunyi), desktop tetap bersih.

**Tahap 3 — Sheet modal.** CSS transformasi modal (7.2), inject back button (7.4).
Test di 375px: buka beberapa modal (order detail `#mo-ord`, tambah customer
`#mo-cust`, modal pengadaan) → full-screen slide dari bawah, tombol ‹ menutup,
tombol back browser menutup, desktop modal tidak berubah.

**Tahap 4 — Swipe-down gesture.** Kode 7.5. Test WAJIB di device/emulasi touch
(DevTools device mode mensimulasikan touch): drag turun dari atas konten → sheet
ikut jari; lepas <120px → balik; >120px atau flick cepat → tutup. Scroll konten
modal ke bawah lalu ke atas tidak boleh tertutup tanpa sengaja.

**Tahap 5 — Card list Penjualan (pilot).** Edit `rOrd()` (Bab 6.2) + CSS card +
penyesuaian filter bar (6.3). Test di 375px: list order jadi card, filter/tab/
search/pagination tetap bekerja, tap card membuka sheet detail, badge status &
OVERDUE tampil, total format rupiah benar. Di desktop: tabel tampil persis seperti
sebelumnya (card tersembunyi).

**Tahap 6 — Sapu jagat mobile.** Cek semua halaman di 375px dan perbaiki overflow
horizontal saja (aturan: `body` tidak boleh scroll horizontal; tabel yang belum
di-card-kan boleh scroll di dalam `.tw`). Jangan mengubah layout internal halaman
lain lebih dari itu di fase ini.

Testing manual tiap tahap (tidak ada automated visual test di project ini):
- Chrome DevTools device toolbar: 375×812 (mobile), 768×1024 (tablet), 1280×800
  (desktop), plus lebar persis 767, 768, 1024, 1025.
- Toggle light/dark: jalankan `document.body.classList.toggle('light')` di console
  atau lewat menu akun app.
- Cek console: tidak boleh ada error JS baru.

---

## 10. Checklist Verifikasi Akhir

Centang semua sebelum serah-terima:

- [ ] **1280px+ (desktop):** tampilan 100% identik dengan sebelum perubahan — sidebar,
      tabel, modal, tanpa bottom nav, tanpa tombol ‹ di modal.
- [ ] **1025px:** masih layout desktop penuh (sidebar bisa expand).
- [ ] **1024px:** sidebar terpaksa ikon-saja; tidak ada bottom nav; modal normal.
- [ ] **768px:** sama dengan 1024px (mode tablet).
- [ ] **767px:** mode mobile penuh — sidebar hilang, bottom nav muncul.
- [ ] **375px:** semua halaman utama bisa dibuka dari bottom nav / menu Lainnya;
      tidak ada horizontal scroll pada body di halaman manapun.
- [ ] Bottom nav: 5 tab (Dashboard, Penjualan, Timeline, Bahan, Lainnya); tab aktif
      berwarna `var(--accent)`; tab Lainnya menyala saat berada di halaman non-utama.
- [ ] Menu Lainnya: grid item; Pengadaan, Keuangan, Produk, Settings tampil paling
      atas; klik item pindah halaman + menu tertutup; klik di luar menu menutup menu.
- [ ] Permission: login dengan role terbatas → item bottom nav / menu Lainnya yang
      tidak diizinkan tersembunyi (mekanisme `data-perm` existing).
- [ ] Card list Penjualan (mobile): data card = data tabel (customer, nomor, status,
      pembayaran, tanggal, total); badge memakai `ordBadge`/`paymentBadge`; tag
      OVERDUE muncul untuk order overdue; tap card membuka detail; filter, tab
      status, search, sort, dan pagination tetap berfungsi.
- [ ] Sheet (mobile): modal slide dari bawah .28s; full-screen tanpa radius; tombol
      ‹ menutup; swipe-down menutup (threshold 120px atau flick ≥0.5px/ms); drag
      <threshold membal balik; scroll konten modal tidak memicu close; tombol back
      browser/Android menutup modal (behavior existing masih hidup).
- [ ] Modal order `#mo-ord` (split 2 kolom di desktop) menjadi 1 kolom scrollable
      di mobile.
- [ ] Light mode & dark mode dua-duanya dicek di 375px dan 1280px — kontras normal,
      tidak ada warna hardcode yang salah di salah satu mode.
- [ ] Tidak ada error baru di console pada boot maupun navigasi.
- [ ] `git diff` hanya menyentuh: `frontend/assets/app.css` (append di akhir),
      `frontend/index.html` (blok bottom nav + more menu), 
      `frontend/modules/pages/orders-list.js` (rOrd), 
      `frontend/modules/module-manifest.js` (1 entri baru), 
      `frontend/modules/README.md` (1 baris), 
      dan file baru `frontend/modules/core/mobile-shell.js`.
- [ ] TIDAK ada commit/push yang dilakukan.

---

## 11. Batasan Tegas / DO NOT

- **JANGAN** mengubah business logic, perhitungan, atau alur status order apapun.
- **JANGAN** mengubah, menambah, atau menghapus panggilan API/fetch ke Worker.
- **JANGAN** rename/hapus fungsi, variabel global, ID elemen, atau class CSS existing.
- **JANGAN** mengedit `module-loader.js`, `navigation.js`, `ui-controls.js`,
  `app-bootstrap.js`, `app-init.js` — semua behavior baru lewat file baru
  `core/mobile-shell.js` (wrapper global) dan CSS.
- **JANGAN** mengubah urutan entri existing di `module-manifest.js` — hanya boleh
  menyisipkan `'core/mobile-shell.js'` sebelum `'core/app-init.js'`.
- **JANGAN** mengubah rule CSS existing di app.css (termasuk `@media` lama) — semua
  CSS baru hanya di blok mobile layer di akhir file.
- **JANGAN** menambahkan library/framework/CDN baru (no Hammer.js, no Tailwind,
  no framework). Gesture pakai vanilla touch events sesuai Bab 7.5.
- **JANGAN** memakai emoji di UI dalam bentuk apapun.
- **JANGAN** hardcode warna — selalu token `var(--...)` dari Bab 3.
- **JANGAN** mengubah tampilan desktop (>1024px) sedikitpun.
- **JANGAN** mengedit `design-system/mobile-webapp-mockup.html`.
- **JANGAN** menyentuh folder `worker/`, `supabase/`, atau file di luar `frontend/`
  (kecuali tidak ada — memang tidak perlu).
- **JANGAN** commit atau push git. Serahkan working tree ke user untuk review.
- Kalau menemukan hal yang tidak tercakup dokumen ini (mis. modal yang tidak dibuka
  via `oModal`, tabel dengan struktur aneh), **JANGAN improvisasi besar** — kerjakan
  seminimal mungkin, catat temuannya, dan laporkan ke user.
