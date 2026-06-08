---
name: project-keuangan-redesign
description: Implementation plan lengkap untuk redesign halaman Keuangan — struktur HTML baru, CSS baru, perubahan JS. Mockup ada di design-system/keuangan-mockup.html.
metadata:
  type: project
---

# Keuangan Redesign — Implementation Plan

> Status: DIIMPLEMENTASIKAN LOKAL (2026-06-08)
> Mockup: `design-system/keuangan-mockup.html`
> File yang diubah: `frontend/index.html` SAJA

## Implementasi 2026-06-08

- `frontend/index.html` memakai KPI strip `.keu-summary` yang selalu visible: Pemasukan, Pengeluaran, Net Bulan Ini, dan Total Saldo Akun.
- Navigasi lama 7 tab flat diganti menjadi 3 tab utama: Transaksi, Akun, Laporan.
- Action buttons dipindah ke nav kanan secara kontekstual:
  - Transaksi: `+ Pemasukan`, `+ Pengeluaran`
  - Akun: `Transfer`, `+ Akun`
  - Laporan: `Export PDF`
- Transaksi memakai filter bar satu baris: period chip, tipe chip, account dropdown, dan search.
- Laporan memakai sub-tabs: Laba Rugi, Rekap, Per Order, Arus Kas, Neraca.
- `switchKeuTab()` sekarang mengatur 3 view utama, sedangkan `switchLaporanTab()` mengatur sub-tab laporan.
- `setKeuPeriod()` menghubungkan period chips dengan date range lama (`fin-from` / `fin-to`).
- `rKeuSummary()` dan `rKeuSummaryAkun()` mengisi KPI strip dari endpoint finance + akun.
- Scope frontend-only; tidak ada Worker, DB schema, atau migration baru.

---

## Gambaran Perubahan

| Aspek | Before | After |
|---|---|---|
| Navigasi | 7 tab flat (`ord-tab`) | 3 tab utama + sub-tabs untuk Laporan |
| Action buttons | 5 tombol tersebar di header, show/hide per tab | Tombol kontekstual di sisi kanan nav bar |
| Period filter | Card terpisah dengan date picker manual | Chip period inline di masing-masing view |
| Summary | `#pb-summary` tersembunyi di dalam Transaksi | 4 KPI chips selalu visible di atas nav |
| Transaksi | 2 baris tab (Semua/Inflow/Outflow + Kategori) + search terpisah | Filter bar 1 baris (periode + tipe + akun + search) |
| Laporan | 1 `#laporan-body` div kosong | Card dengan 5 sub-tabs (Laba Rugi dsb) |

---

## 1. HTML — Ganti `#page-keuangan` (baris ~2843–2934)

Hapus seluruh konten lama, ganti dengan struktur berikut:

```html
<!-- KEUANGAN -->
<div class="page" id="page-keuangan">
  <div class="ph stagger">
    <div>
      <div class="ptitle">Keuangan</div>
      <div class="psub">Buku besar, akun kas &amp; bank, laporan keuangan</div>
    </div>
  </div>

  <!-- KPI Summary strip (selalu visible) -->
  <div class="keu-summary stagger" id="keu-summary">
    <div class="keu-chip">
      <div class="keu-chip-label">Pemasukan</div>
      <div class="keu-chip-val" id="keu-sum-in" style="color:var(--green)">—</div>
      <div class="keu-chip-sub" id="keu-sum-period">Bulan Ini</div>
    </div>
    <div class="keu-chip">
      <div class="keu-chip-label">Pengeluaran</div>
      <div class="keu-chip-val" id="keu-sum-out" style="color:var(--err)">—</div>
      <div class="keu-chip-sub">Bulan Ini</div>
    </div>
    <div class="keu-chip">
      <div class="keu-chip-label">Net Bulan Ini</div>
      <div class="keu-chip-val" id="keu-sum-net" style="color:var(--blue)">—</div>
      <div class="keu-chip-sub">pemasukan - pengeluaran</div>
    </div>
    <div class="keu-chip">
      <div class="keu-chip-label">Total Saldo Akun</div>
      <div class="keu-chip-val" id="keu-sum-saldo">—</div>
      <div class="keu-chip-sub" id="keu-sum-akun-count">— akun aktif</div>
    </div>
  </div>

  <!-- Nav bar: 3 tab utama + contextual actions kanan -->
  <div class="keu-nav stagger" id="keu-tabs">
    <button class="keu-tab on" data-view="transaksi" onclick="switchKeuTab('transaksi',this)">Transaksi</button>
    <button class="keu-tab" data-view="akun" onclick="switchKeuTab('akun',this)">Akun</button>
    <div class="keu-nav-sep"></div>
    <button class="keu-tab" data-view="laporan" onclick="switchKeuTab('laporan',this)">Laporan</button>
    <div class="keu-nav-spacer"></div>
    <div class="keu-nav-actions" id="nav-act-transaksi">
      <button class="btn btn-ghost" style="font-size:11px;padding:6px 12px" onclick="openAddInflow()">+ Pemasukan</button>
      <button class="btn btn-acc" style="font-size:11px;padding:6px 12px" onclick="openAddOutflow()">+ Pengeluaran</button>
    </div>
    <div class="keu-nav-actions" id="nav-act-akun" style="display:none">
      <button class="btn btn-ghost" style="font-size:11px;padding:6px 12px" onclick="openTransfer()">Transfer</button>
      <button class="btn btn-ghost" style="font-size:11px;padding:6px 12px" onclick="openAddAkun()">+ Akun</button>
    </div>
    <div class="keu-nav-actions" id="nav-act-laporan" style="display:none">
      <button class="btn btn-ghost" style="font-size:11px;padding:6px 12px" id="keu-btn-pdf" onclick="exportLaporanPDF()">Export PDF</button>
    </div>
  </div>

  <!-- VIEW: Transaksi -->
  <div id="view-transaksi">
    <!-- Filter bar -->
    <div class="keu-filter-bar stagger">
      <span class="keu-filter-label">Periode</span>
      <div style="display:flex;gap:3px">
        <button class="keu-fchip on" data-mode="thisMonth" onclick="setKeuPeriod(this)">Bulan Ini</button>
        <button class="keu-fchip" data-mode="lastMonth" onclick="setKeuPeriod(this)">Bulan Lalu</button>
        <button class="keu-fchip" data-mode="last30" onclick="setKeuPeriod(this)">30 Hari</button>
        <button class="keu-fchip" data-mode="thisYear" onclick="setKeuPeriod(this)">Tahun Ini</button>
      </div>
      <div class="keu-filter-sep"></div>
      <span class="keu-filter-label">Tipe</span>
      <div style="display:flex;gap:3px">
        <button class="keu-fchip on" onclick="setPbFilter('semua',this)">Semua</button>
        <button class="keu-fchip" onclick="setPbFilter('inflow',this)">Inflow</button>
        <button class="keu-fchip" onclick="setPbFilter('outflow',this)">Outflow</button>
      </div>
      <div style="flex:1;min-width:8px"></div>
      <div class="csel" style="width:auto;min-width:140px">
        <input type="hidden" id="pb-account-filter" value="semua" onchange="setPbAccountFilter(this.value)">
        <div class="csel-trigger" onclick="csToggle(this)">
          <span class="csel-val">Semua Akun</span>
          <svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div class="csel-dd">
          <div class="csel-item active" data-val="semua" onclick="csPick(this)">Semua Akun</div>
        </div>
      </div>
      <input class="inp" id="pb-search" type="text" placeholder="Cari keterangan / nomor order..."
        oninput="setPbQ(this.value)" style="width:200px;margin:0;font-size:11px">
    </div>

    <!-- Transaksi table (existing) -->
    <div class="card stagger">
      <div id="pb-summary" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;padding:12px 16px;border-bottom:1px solid var(--border)"></div>
      <div id="pb-kategori-tabs" style="display:flex;gap:0;border-bottom:1px solid var(--border);flex-wrap:wrap;background:rgba(255,255,255,.02)"></div>
      <div id="pb-list"></div>
    </div>
  </div>

  <!-- VIEW: Akun -->
  <div id="view-akun" style="display:none">
    <div class="card stagger" id="keu-akun"></div>
  </div>

  <!-- VIEW: Laporan -->
  <div id="view-laporan" style="display:none">
    <!-- Filter periode laporan -->
    <div class="keu-filter-bar stagger">
      <span class="keu-filter-label">Periode</span>
      <div style="display:flex;gap:3px">
        <button class="keu-fchip on" data-mode="thisMonth" onclick="setKeuPeriod(this)">Bulan Ini</button>
        <button class="keu-fchip" data-mode="lastMonth" onclick="setKeuPeriod(this)">Bulan Lalu</button>
        <button class="keu-fchip" data-mode="lastQuarter" onclick="setKeuPeriod(this)">Kuartal Ini</button>
        <button class="keu-fchip" data-mode="thisYear" onclick="setKeuPeriod(this)">Tahun Ini</button>
      </div>
      <div class="keu-filter-sep"></div>
      <input type="date" id="fin-from" class="inp" style="font-size:11px;padding:5px 8px;margin:0">
      <span style="font-size:11px;color:var(--text3)">s/d</span>
      <input type="date" id="fin-to" class="inp" style="font-size:11px;padding:5px 8px;margin:0">
    </div>

    <!-- Laporan card dengan sub-tabs -->
    <div class="card stagger">
      <div class="laporan-nav" id="laporan-tabs">
        <button class="laporan-tab on" data-tab="pl" onclick="switchLaporanTab('pl',this)">Laba Rugi</button>
        <button class="laporan-tab" data-tab="rekap" onclick="switchLaporanTab('rekap',this)">Rekap</button>
        <button class="laporan-tab" data-tab="pl-orders" onclick="switchLaporanTab('pl-orders',this)">Per Order</button>
        <button class="laporan-tab" data-tab="cashflow" onclick="switchLaporanTab('cashflow',this)">Arus Kas</button>
        <button class="laporan-tab" data-tab="neraca" onclick="switchLaporanTab('neraca',this)">Neraca</button>
      </div>
      <div id="laporan-body"></div>
    </div>
  </div>

</div>
```

---

## 2. CSS — Tambah di dekat `.ord-tab` (sekitar baris 5529)

```css
/* ── KEUANGAN REDESIGN ──────────────────────────────────── */
.keu-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-bottom: 12px;
}
.keu-chip {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: 14px 16px;
}
.keu-chip-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: .6px;
  color: var(--text3);
  margin-bottom: 6px;
}
.keu-chip-val {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -.5px;
  line-height: 1;
}
.keu-chip-sub {
  font-size: 10px;
  color: var(--text3);
  margin-top: 4px;
}
.keu-nav {
  display: flex;
  align-items: center;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  padding: 5px;
  margin-bottom: 10px;
  gap: 0;
}
.keu-tab {
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 7px 18px;
  border-radius: var(--r-sm);
  border: none;
  background: none;
  color: var(--text3);
  cursor: pointer;
  transition: all .15s;
  white-space: nowrap;
}
.keu-tab:hover { color: var(--text2); }
.keu-tab.on {
  background: var(--card2);
  color: var(--text);
  box-shadow: 0 1px 4px rgba(0,0,0,.25);
}
.keu-nav-sep {
  width: 1px;
  height: 20px;
  background: var(--border2);
  margin: 0 4px;
  flex-shrink: 0;
}
.keu-nav-spacer { flex: 1; }
.keu-nav-actions { display: flex; gap: 6px; align-items: center; padding-left: 4px; }
.keu-filter-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: 9px 14px;
  flex-wrap: wrap;
}
.keu-filter-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: .6px;
  color: var(--text3);
  white-space: nowrap;
  flex-shrink: 0;
}
.keu-filter-sep {
  width: 1px;
  height: 16px;
  background: var(--border2);
  margin: 0 4px;
  flex-shrink: 0;
}
.keu-fchip {
  font-size: 11px;
  font-weight: 600;
  font-family: inherit;
  padding: 4px 11px;
  border-radius: 20px;
  border: 1px solid transparent;
  background: none;
  color: var(--text3);
  cursor: pointer;
  white-space: nowrap;
}
.keu-fchip.on {
  background: var(--card2);
  border-color: var(--border2);
  color: var(--text);
}
.laporan-nav {
  display: flex;
  gap: 4px;
  padding: 12px 16px 0;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
}
.laporan-tab {
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  padding: 6px 14px;
  border-radius: var(--r-sm) var(--r-sm) 0 0;
  border: 1px solid transparent;
  background: none;
  color: var(--text3);
  cursor: pointer;
  white-space: nowrap;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}
.laporan-tab.on {
  color: var(--text);
  border-bottom-color: var(--accent);
}
.laporan-tab:hover { color: var(--text2); }
```

---

## 3. JS — Perubahan Fungsi

### 3a. `switchKeuTab(tab, btn)` — ganti isi fungsi (baris ~20418)

Fungsi ini sekarang handle 3 view utama: `transaksi`, `akun`, `laporan`.

```javascript
function switchKeuTab(tab, btn) {
  _finTab = tab;
  _finData = null;

  // Update active tab
  document.querySelectorAll('#keu-tabs .keu-tab').forEach(b => b.classList.toggle('on', b.dataset.view === tab));

  // Show/hide views
  document.getElementById('view-transaksi').style.display = tab === 'transaksi' ? '' : 'none';
  document.getElementById('view-akun').style.display = tab === 'akun' ? '' : 'none';
  document.getElementById('view-laporan').style.display = tab === 'laporan' ? '' : 'none';

  // Show/hide contextual actions
  document.getElementById('nav-act-transaksi').style.display = tab === 'transaksi' ? '' : 'none';
  document.getElementById('nav-act-akun').style.display = tab === 'akun' ? '' : 'none';
  document.getElementById('nav-act-laporan').style.display = tab === 'laporan' ? '' : 'none';

  // Export PDF button hanya untuk laporan, dan hanya kalau ada data
  const pdfBtn = document.getElementById('keu-btn-pdf');
  if (pdfBtn) pdfBtn.style.display = tab === 'laporan' && _finData ? '' : 'none';

  if (tab === 'transaksi') {
    initFinPeriod();
    const from = document.getElementById('fin-from')?.value;
    const to = document.getElementById('fin-to')?.value;
    loadPembukuan(from, to).then(rPembukuan);
  } else if (tab === 'akun') {
    loadAkun().then(() => { rAkun(); rKeuSummaryAkun(); });
  } else if (tab === 'laporan') {
    initFinPeriod();
    // default ke sub-tab yang terakhir aktif
    const activeLapTab = document.querySelector('#laporan-tabs .laporan-tab.on')?.dataset.tab || 'pl';
    switchLaporanTab(activeLapTab, document.querySelector(`#laporan-tabs .laporan-tab[data-tab="${activeLapTab}"]`));
  }
}
```

### 3b. Fungsi baru: `switchLaporanTab(tab, btn)`

Menggantikan dispatch laporan yang sebelumnya ada di dalam `switchKeuTab`.

```javascript
function switchLaporanTab(tab, btn) {
  _finTab = tab;
  _finData = null;
  document.querySelectorAll('#laporan-tabs .laporan-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));

  // PDF button visible setelah data load
  const pdfBtn = document.getElementById('keu-btn-pdf');
  if (pdfBtn) pdfBtn.style.display = 'none';

  loadKeuangan(); // loads berdasarkan _finTab + fin-from + fin-to
}
```

### 3c. Fungsi baru: `setKeuPeriod(btn)`

Menggantikan `setQuickDateRange()` + `applyKeuPeriod()` untuk chip-based selection.
Di filter bar transaksi DAN laporan ada chip masing-masing — keduanya share `fin-from`/`fin-to`.

```javascript
function setKeuPeriod(btn) {
  const barId = btn.closest('.keu-filter-bar')?.id || '';

  // Update active chip di filter bar yang sama
  btn.closest('.keu-filter-bar').querySelectorAll('.keu-fchip[data-mode]').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');

  setQuickDateRange(btn.dataset.mode); // sets fin-from/fin-to
  applyKeuPeriod();
}
```

### 3d. `initFinPeriod()` — update (baris ~20408)

Tidak perlu banyak berubah — tetap set `fin-from`/`fin-to` ke bulan ini.
Tapi juga harus mark chip "Bulan Ini" sebagai aktif:

```javascript
function initFinPeriod() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  const fromEl = document.getElementById('fin-from');
  const toEl = document.getElementById('fin-to');
  if (fromEl && !fromEl.value) fromEl.value = from;
  if (toEl && !toEl.value) toEl.value = to;
}
```

### 3e. `applyKeuPeriod()` — update (baris ~20454)

Logika sama, tapi setelah load tampilkan PDF button:

```javascript
async function applyKeuPeriod() {
  if (_finTab === 'transaksi') {
    const from = document.getElementById('fin-from')?.value;
    const to = document.getElementById('fin-to')?.value;
    if (from && to) { loadPembukuan(from, to).then(rPembukuan); rKeuSummary(from, to); }
    return;
  }
  const from = document.getElementById('fin-from')?.value;
  const to = document.getElementById('fin-to')?.value;
  if (!from || !to) return;
  const body = document.getElementById('laporan-body');
  if (!body) return;
  body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3)">Memuat data…</div>';
  try {
    if (_finTab === 'pl' || _finTab === 'rekap')
      _finData = await api('GET', `/finance/pl?from=${from}&to=${to}`);
    else if (_finTab === 'pl-orders') _finData = await api('GET', `/finance/pl-orders?from=${from}&to=${to}`);
    else if (_finTab === 'cashflow') _finData = await api('GET', `/finance/cashflow?from=${from}&to=${to}`);
    else if (_finTab === 'neraca') _finData = await api('GET', `/finance/neraca?at=${to}`);
    if (_finTab === 'rekap' && !ACCOUNTS.length) await loadAkun().catch(() => {});
    rKeuangan();
    const pdfBtn = document.getElementById('keu-btn-pdf');
    if (pdfBtn) pdfBtn.style.display = '';
  } catch (e) { if (body) body.innerHTML = '<div style="padding:40px;color:var(--err)">Gagal memuat laporan</div>'; }
}
```

### 3f. Fungsi baru: `rKeuSummary(from, to)`

Isi 4 KPI chips dari data PL bulan ini.

```javascript
async function rKeuSummary(from, to) {
  try {
    const d = await api('GET', `/finance/pl?from=${from}&to=${to}`);
    const idrK = v => { /* pakai helper idrK() yang sudah ada di codebase */ };
    document.getElementById('keu-sum-in').textContent = idrK(d.pendapatan || 0);
    document.getElementById('keu-sum-out').textContent = idrK(d.bebanTotal || d.totalBeban || 0);
    const net = (d.pendapatan || 0) - (d.bebanTotal || d.totalBeban || 0);
    document.getElementById('keu-sum-net').textContent = idrK(net);
  } catch {}
}

function rKeuSummaryAkun() {
  if (!ACCOUNTS.length) return;
  const total = ACCOUNTS.reduce((s, a) => s + (a.saldo_awal || 0), 0);
  const el = document.getElementById('keu-sum-saldo');
  const cnt = document.getElementById('keu-sum-akun-count');
  if (el) el.textContent = idrK(total);
  if (cnt) cnt.textContent = `${ACCOUNTS.length} akun aktif`;
}
```

> **Catatan `idrK`**: Pastikan menggunakan helper yang sudah ada di codebase (`idrK()` atau `finRp()`).
> Cek line ~20503+ untuk konfirmasi nama helper yang benar.

### 3g. `rAkun()` — update target element

Ganti `document.getElementById('keu-akun')` tetap sama, tapi sekarang `#keu-akun` ada di dalam `#view-akun`.
Tidak ada perubahan kode `rAkun()` — element ID sudah sama.

---

## 4. Referensi Baris (untuk navigasi cepat)

| Lokasi | Baris di `frontend/index.html` |
|---|---|
| `#page-keuangan` HTML start | ~2843 |
| `#page-keuangan` HTML end | ~2934 |
| CSS `.ord-tab` (titipkan CSS baru di sini) | ~5529 |
| `setQuickDateRange()` (jangan diubah) | ~7745 |
| `setPbFilter()` | ~7726 |
| `rAkun()` | ~8329 |
| page load trigger `switchKeuTab` | ~20398 |
| `_finTab` state var | ~20405 |
| `initFinPeriod()` | ~20408 |
| `switchKeuTab()` | ~20418 |
| `applyKeuPeriod()` | ~20454 |
| `rKeuangan()` | ~20487 |
| `rFinPL()` | ~20503 |
| `rFinRekap()` | ~20557 |
| `rFinPLOrders()` | ~20641 |
| `rFinCashFlow()` | ~20688 |
| `rFinNeraca()` | ~20725 |

---

## 5. Fungsi Yang TIDAK PERLU DIUBAH

Semua fungsi di bawah ini sudah benar, jangan disentuh:

- `rFinPL()`, `rFinRekap()`, `rFinPLOrders()`, `rFinCashFlow()`, `rFinNeraca()`
- `rAkun()`
- `loadAkun()`, `loadKeuangan()`, `loadPembukuan()`
- `openAddInflow()`, `openAddOutflow()`, `openAddAkun()`, `openTransfer()`
- `exportLaporanPDF()`, `_exportLaporanPDFLegacy()`
- `setPbFilter()`, `setPbQ()`, `setPbAccountFilter()`, `rPembukuan()`
- `setQuickDateRange()` — dipakai oleh `setKeuPeriod()` yang baru

---

## 6. Perubahan pada Page Load Trigger (baris ~20398)

```javascript
// Sebelum:
else if (p === 'page-keuangan') switchKeuTab(_finTab);

// Sesudah: sama, tidak perlu diubah.
// Tapi _finTab sekarang default ke 'transaksi' (sudah benar).
```

---

## 7. Catatan Penting

- `#pb-summary` dipindah dari standalone card ke dalam `.card` di `#view-transaksi`, tapi ID tetap sama — `rPembukuan()` tidak perlu update.
- `#keu-period` (card lama) dihapus — tidak ada lagi. Period sekarang via chip di `.keu-filter-bar`.
- Tombol-tombol lama di header (`#keu-btn-inflow` dll) dihapus dari header, dipindah ke `.keu-nav-actions` dengan ID yang berbeda (`nav-act-transaksi` dll).
- `#keu-tabs` tetap dipakai sebagai ID untuk tab nav bar, tapi sekarang pakai `.keu-tab` bukan `.ord-tab`.
- `fin-from` dan `fin-to` tetap sama ID-nya — semua `api()` calls ke `/finance/...` tidak berubah.
- `#laporan-body` tetap dipakai sebagai render target `rKeuangan()` — tidak berubah.
- `#keu-akun` sekarang ada di dalam `#view-akun` bukan langsung di `#page-keuangan` — `rAkun()` tidak perlu berubah karena carinya by ID.
