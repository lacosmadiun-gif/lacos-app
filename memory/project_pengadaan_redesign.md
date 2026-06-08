# Pengadaan Page Redesign — Implementation Plan

> Status: DIIMPLEMENTASIKAN LOKAL (2026-06-08)
> Mockup: `design-system/pengadaan-mockup.html`
> Estimasi scope: Frontend-only, tidak ada DB migration, tidak ada perubahan Worker

## Implementasi 2026-06-08

- `frontend/index.html` memakai header baru `Pengadaan` dengan action `Export` dan `Buat PO`.
- Ringkasan KPI `.peng-summary`: Total PO, Nilai PO, Hutang Aktif, dan Total Lunas.
- Section tab baru `Purchase Order` / `Hutang Dagang`; konten PO dan Hutang tidak lagi tampil bertumpuk.
- Filter status pindah ke `#peng-status-chips`, periode memakai month picker `#peng-month`, dan search shared `#peng-srch`.
- Tabel PO menambahkan row count, kolom nomor urut, badge tipe cash/kredit, action cell valid tanpa `display:flex` langsung pada `<td>`.
- Tabel Hutang menambahkan alert outstanding, row count, progress bar pembayaran, dan badge status memakai CSS vars.
- `HUTANG_STATUS` tidak lagi memakai hardcoded hex untuk background status.
- Export Pengadaan mengikuti view aktif: PO atau Hutang.
- Scope tetap frontend-only; tidak ada Worker, DB schema, atau migration baru.

---

## Latar Belakang & Masalah yang Diselesaikan

1. **Layout dua card bertumpuk** — Purchase Order dan Hutang Dagang ditampilkan sebagai dua section vertikal secara bersamaan, padahal jarang dibutuhkan sekaligus. Memanjang ke bawah, tidak efisien.
2. **Filter cramped di dalam tab bar** — date picker dari/ke + search input dijejalkan di sebelah kanan tab, jadi sempit dan susah dipakai.
3. **Tidak ada summary KPI** — tidak ada ringkasan jumlah PO, total nilai, hutang outstanding.
4. **`HUTANG_STATUS` pakai hardcoded hex** — `bg: '#fef2f2'`, `'#fffbeb'`, `'#f0fdf4'` — rusak di dark mode. Harus diganti ke CSS vars.
5. **Tidak ada visual progress hutang** — tabel hutang hanya angka, tidak ada progress bar.
6. **Tidak ada alert hutang outstanding** — tidak ada sinyal visual kalau ada hutang yang besar/sudah lama.
7. **Kolom No. PO di PO table** menggunakan `display:flex` di dalam `<td>` — invalid HTML, perlu dibersihkan.

---

## Layout Baru

```
[HEADER] Pengadaan + Export + Buat PO

[SUMMARY STRIP — 4 chips]
  Total PO | Nilai PO | Hutang Aktif | Lunas Bulan Ini

[SECTION TABS]
  [Purchase Order  28]  [Hutang Dagang  7]

[FILTER BAR — 1 row]
  Status: [Semua] Draft Confirmed Sebagian Selesai Dibatalkan
  |
  Periode: [bulan ini selector]
  ---------------------------------------- spacer ---
  [search No. PO / supplier]

[CARD — konten berganti per tab aktif]
  row-count
  table
  pagination (PO tab saja)
```

---

## Perubahan yang Diperlukan

### A. HTML `#page-pengadaan` (lines ~3326–3368)

Ganti **seluruh** section `#page-pengadaan` dengan:

```html
<div class="page" id="page-pengadaan">
  <!-- Header -->
  <div class="ph stagger">
    <div>
      <div class="ptitle">Pengadaan</div>
      <div class="psub">Purchase order &amp; hutang dagang supplier</div>
    </div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-ghost" onclick="exportPengadaan()">Export</button>
      <button class="btn btn-acc" onclick="openAddPO()">+ Buat PO</button>
    </div>
  </div>

  <!-- Summary KPI Strip -->
  <div class="peng-summary stagger" id="peng-summary">
    <!-- dirender oleh rPengSummary() -->
  </div>

  <!-- Section Tabs -->
  <div class="peng-sectabs stagger" id="peng-sectabs">
    <button class="peng-sectab on" onclick="setPengView('po',this)">
      Purchase Order
      <span class="peng-sectab-count" id="peng-po-count"></span>
    </button>
    <button class="peng-sectab" onclick="setPengView('hutang',this)">
      Hutang Dagang
      <span class="peng-sectab-count" id="peng-hutang-count"></span>
    </button>
  </div>

  <!-- Filter Bar -->
  <div class="peng-filter-bar stagger">
    <span class="peng-filter-label">Status</span>
    <div id="peng-status-chips">
      <!-- chips dirender oleh setPengView() -->
    </div>
    <div class="peng-filter-sep"></div>
    <input class="inp" id="peng-month" type="month"
      style="font-size:11px;padding:5px 9px;width:auto"
      onchange="rPengadaan();rHutang()">
    <div style="flex:1;min-width:12px"></div>
    <div style="position:relative">
      <svg style="position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text3);pointer-events:none"
        width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <input class="inp" id="peng-srch" placeholder="Cari No. PO / supplier…"
        style="font-size:11px;padding:6px 10px 6px 30px;width:200px"
        oninput="_poQ=this.value;_hutangQ=this.value;rPengadaan();rHutang()">
    </div>
  </div>

  <!-- View: Purchase Order -->
  <div id="peng-view-po">
    <div class="card stagger">
      <div id="po-row-count"
        style="padding:9px 16px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);display:flex;justify-content:space-between">
      </div>
      <div id="po-body" style="padding:8px 0"></div>
    </div>
  </div>

  <!-- View: Hutang Dagang -->
  <div id="peng-view-hutang" style="display:none">
    <div id="peng-alert" style="display:none;margin-bottom:10px"></div>
    <div class="card stagger">
      <div id="hutang-row-count"
        style="padding:9px 16px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);display:flex;justify-content:space-between">
      </div>
      <div id="hutang-body" style="padding:8px 0"></div>
    </div>
  </div>
</div>
```

**Catatan penting HTML:**
- Hapus `id="po-tabs"` dan `id="hutang-tabs"` lama — digantikan oleh `peng-sectabs` + `peng-status-chips`
- Hapus `id="hutang-srch"` lama — search sekarang shared di `id="peng-srch"`
- Hapus `id="po-from"` dan `id="po-to"` lama — digantikan month picker `id="peng-month"`

---

### B. CSS — tambahkan ke blok `<style>` global

Tambahkan setelah class `.ord-pag-btn` (atau di akhir blok style sebelum `</style>`):

```css
/* Pengadaan redesign */
.peng-summary{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
.peng-sum-chip{display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:12px 16px}
.peng-sum-icon{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.peng-sum-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);margin-bottom:3px}
.peng-sum-val{font-size:15px;font-weight:800;letter-spacing:-.4px;line-height:1}
.peng-sum-sub{font-size:10px;color:var(--text3);margin-top:3px}

.peng-sectabs{display:flex;gap:6px;margin-bottom:10px}
.peng-sectab{font-family:inherit;font-size:12px;font-weight:700;padding:7px 18px;border-radius:var(--r-sm);border:1px solid var(--border);background:var(--card);color:var(--text3);cursor:pointer;transition:all .15s;display:inline-flex;align-items:center;gap:6px}
.peng-sectab.on{background:var(--accent-dim);border-color:rgba(232,41,58,.3);color:var(--accent)}
.peng-sectab-count{font-size:10px;font-weight:700;padding:1px 7px;border-radius:10px;background:var(--card2);color:var(--text3)}
.peng-sectab.on .peng-sectab-count{background:rgba(232,41,58,.18);color:var(--accent)}

.peng-filter-bar{display:flex;align-items:center;gap:6px;margin-bottom:10px;background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:10px 14px;flex-wrap:wrap}
.peng-filter-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);white-space:nowrap;flex-shrink:0}
.peng-filter-sep{width:1px;height:16px;background:var(--border2);margin:0 6px;flex-shrink:0}
.peng-fchip{font-size:11px;font-weight:600;font-family:inherit;padding:4px 11px;border-radius:20px;border:1px solid transparent;background:none;color:var(--text3);cursor:pointer;transition:all .15s;white-space:nowrap}
.peng-fchip:hover{color:var(--text2)}
.peng-fchip.on{background:var(--card2);border-color:var(--border2);color:var(--text)}

.peng-tipe-cash{background:rgba(34,197,94,.13);color:var(--success-bright)}
.peng-tipe-kredit{background:rgba(251,146,60,.13);color:var(--warning)}

.peng-pay-wrap{min-width:100px}
.peng-pay-label{font-size:10px;font-weight:700;margin-bottom:4px;white-space:nowrap}
.peng-pay-bar{height:3px;background:var(--border2);border-radius:2px;overflow:hidden}
.peng-pay-fill{height:100%;border-radius:2px}

.peng-alert-bar{display:flex;align-items:center;gap:10px;background:rgba(251,146,60,.1);border:1px solid rgba(251,146,60,.25);border-radius:var(--r);padding:10px 16px;font-size:12px;color:var(--warning)}
.peng-alert-bar strong{font-weight:700}
```

---

### C. JavaScript

#### C1. Fix `HUTANG_STATUS` — ganti hardcoded hex ke CSS vars

Cari block (line ~20193) dan ganti:

```js
// LAMA — RUSAK DI DARK MODE
const HUTANG_STATUS = {
  unpaid:  { label: 'Belum Lunas', color: 'var(--accent2)', bg: '#fef2f2' },
  partial: { label: 'Sebagian',    color: '#d97706',        bg: '#fffbeb' },
  paid:    { label: 'Lunas',       color: '#16a34a',        bg: '#f0fdf4' },
};

// BARU — pakai CSS vars, aman dark + light
const HUTANG_STATUS = {
  unpaid:  { label: 'Belum Lunas', color: 'var(--danger-soft)',    bg: 'var(--danger-dim)'  },
  partial: { label: 'Sebagian',    color: 'var(--warning)',         bg: 'var(--warning-dim)' },
  paid:    { label: 'Lunas',       color: 'var(--success-bright)',  bg: 'var(--success-dim)' },
};
```

#### C2. State baru — tambah di dekat state PURCHASES

```js
let _pengView = 'po'; // 'po' | 'hutang'

// Inisialisasi month picker ke bulan ini
(function initPengMonth() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const el = document.getElementById('peng-month');
  if (el) el.value = `${now.getFullYear()}-${m}`;
})();
```

#### C3. Fungsi `setPengView()` — switch antara PO dan Hutang

```js
function setPengView(view, el) {
  _pengView = view;
  document.querySelectorAll('.peng-sectab').forEach(t => t.classList.remove('on'));
  if (el) el.classList.add('on');

  const isPo = view === 'po';
  document.getElementById('peng-view-po').style.display     = isPo ? '' : 'none';
  document.getElementById('peng-view-hutang').style.display = isPo ? 'none' : '';

  // Render status chips sesuai view
  const chipsEl = document.getElementById('peng-status-chips');
  if (isPo) {
    chipsEl.innerHTML = `
      <button class="peng-fchip${_poFilter==='all'?' on':''}" onclick="setPoFilter('all')">Semua</button>
      <button class="peng-fchip${_poFilter==='draft'?' on':''}" onclick="setPoFilter('draft')">Draft</button>
      <button class="peng-fchip${_poFilter==='confirmed'?' on':''}" onclick="setPoFilter('confirmed')">Confirmed</button>
      <button class="peng-fchip${_poFilter==='partial'?' on':''}" onclick="setPoFilter('partial')">Sebagian</button>
      <button class="peng-fchip${_poFilter==='closed'?' on':''}" onclick="setPoFilter('closed')">Selesai</button>
      <button class="peng-fchip${_poFilter==='voided'?' on':''}" onclick="setPoFilter('voided')">Dibatalkan</button>`;
  } else {
    chipsEl.innerHTML = `
      <button class="peng-fchip${_hutangFilter==='all'?' on':''}" onclick="setHutangFilter('all')">Semua</button>
      <button class="peng-fchip${_hutangFilter==='unpaid'?' on':''}" onclick="setHutangFilter('unpaid')">Belum Lunas</button>
      <button class="peng-fchip${_hutangFilter==='partial'?' on':''}" onclick="setHutangFilter('partial')">Sebagian</button>
      <button class="peng-fchip${_hutangFilter==='paid'?' on':''}" onclick="setHutangFilter('paid')">Lunas</button>`;
  }
}
```

#### C4. Update `setPoFilter()` dan `setHutangFilter()` — hilangkan querySelector lama

```js
function setPoFilter(f) {
  _poFilter = f;
  // chips di-rerender ulang lewat setPengView — cukup update state dan re-render chips
  const chipsEl = document.getElementById('peng-status-chips');
  if (chipsEl) {
    chipsEl.querySelectorAll('.peng-fchip').forEach(b =>
      b.classList.toggle('on', b.getAttribute('onclick')?.includes(`'${f}'`)));
  }
  rPengadaan();
}

function setHutangFilter(f) {
  _hutangFilter = f;
  const chipsEl = document.getElementById('peng-status-chips');
  if (chipsEl) {
    chipsEl.querySelectorAll('.peng-fchip').forEach(b =>
      b.classList.toggle('on', b.getAttribute('onclick')?.includes(`'${f}'`)));
  }
  rHutang();
}
```

#### C5. Update `rPengadaan()` — tambah summary, row count, month filter, fix td display:flex

Ganti fungsi `rPengadaan()` yang lama dengan:

```js
function rPengadaan() {
  const q = (_poQ || '').toLowerCase();

  // Month filter (dari peng-month input, misal "2026-06")
  const monthVal = document.getElementById('peng-month')?.value || '';

  const list = PURCHASES.filter(p => {
    if (_poFilter !== 'all' && p.status !== _poFilter) return false;
    if (monthVal) {
      const tgl = (p.created_at || '').slice(0, 7); // "YYYY-MM"
      if (tgl !== monthVal) return false;
    }
    if (q) {
      const supNama = (p.suppliers?.nama || '').toLowerCase();
      return supNama.includes(q) || (p.catatan || '').toLowerCase().includes(q)
        || (p.nomor_purchase || '').toLowerCase().includes(q);
    }
    return true;
  });

  // Row count
  const rcEl = document.getElementById('po-row-count');
  if (rcEl) {
    const periodeLabel = monthVal
      ? new Date(monthVal + '-01').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
      : 'Semua periode';
    rcEl.innerHTML = `<span>${list.length} purchase order</span><span style="color:var(--text2);font-weight:600">${periodeLabel}</span>`;
  }

  // Update section tab count badge
  const poCountEl = document.getElementById('peng-po-count');
  if (poCountEl) poCountEl.textContent = PURCHASES.length;

  const body = document.getElementById('po-body');
  if (!list.length) {
    body.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text3)">Belum ada Purchase Order.</div>';
    rPengSummary();
    return;
  }

  const copyIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M15 2H9a1 1 0 0 0-1 1v0a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v0a1 1 0 0 0-1-1z"/></svg>`;
  const dotsIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;

  body.innerHTML = `<div class="tw"><table><thead><tr>
    <th style="width:34px;text-align:center">#</th>
    <th>No. PO</th><th>Supplier</th><th>Tipe</th>
    <th class="tdr">Total</th><th>Status</th><th>Tanggal</th>
    <th style="width:80px;text-align:center">Aksi</th>
  </tr></thead><tbody>${list.map((p, i) => {
    const st = PO_STATUS[p.status] || PO_STATUS.draft;
    const sup = p.suppliers?.nama || '—';
    const tgl = new Date(p.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    const total = p.total_amount != null ? 'Rp ' + Number(p.total_amount).toLocaleString('id-ID') : '—';
    const poNomor = p.nomor_purchase || '—';
    const tipeBadge = p.tipe === 'cash'
      ? `<span class="badge peng-tipe-cash" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px">Cash</span>`
      : `<span class="badge peng-tipe-kredit" style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px">Kredit</span>`;
    return `<tr onclick="openPODetail('${p.id}')" style="cursor:pointer">
      <td style="font-size:10px;color:var(--text3);text-align:center">${i + 1}</td>
      <td style="font-weight:700;color:var(--accent);white-space:nowrap;font-size:11px">${esc(poNomor)}</td>
      <td style="font-weight:600">${esc(sup)}</td>
      <td>${tipeBadge}</td>
      <td class="tdr" style="font-size:12px">${total}</td>
      <td><span style="font-size:9px;font-weight:700;padding:3px 9px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></td>
      <td style="font-size:12px;color:var(--text3);white-space:nowrap">${tgl}</td>
      <td style="text-align:center">
        <div style="display:flex;gap:4px;align-items:center;justify-content:center">
          <button class="btn-icon" style="width:20px;height:20px;opacity:.6" onclick="event.stopPropagation();copyToClipboard('${poNomor}')" title="Copy">${copyIcon}</button>
          <button class="dot-btn" style="width:24px;height:24px" onclick="event.stopPropagation();openPoCtx(event,'${p.id}')">${dotsIcon}</button>
        </div>
      </td>
    </tr>`;
  }).join('')}</tbody></table></div>`;

  rPengSummary();
}
```

#### C6. Update `rHutang()` — tambah progress bar, row count, alert bar, fix status colors

Ganti fungsi `rHutang()` yang lama dengan:

```js
function rHutang() {
  const q = (_hutangQ || _poQ || '').toLowerCase();
  const monthVal = document.getElementById('peng-month')?.value || '';

  let list = _hutangFilter === 'all' ? HUTANG : HUTANG.filter(h => h.status === _hutangFilter);
  if (q) list = list.filter(h => (h.suppliers?.nama || '').toLowerCase().includes(q));
  if (monthVal) {
    list = list.filter(h => (h.created_at || '').slice(0, 7) === monthVal);
  }

  // Update section tab count badge
  const htCountEl = document.getElementById('peng-hutang-count');
  const activeHutang = HUTANG.filter(h => h.status !== 'paid');
  if (htCountEl) htCountEl.textContent = activeHutang.length || HUTANG.length;

  // Alert bar — hutang belum lunas
  const alertEl = document.getElementById('peng-alert');
  if (alertEl) {
    const unpaidCount = HUTANG.filter(h => h.status === 'unpaid').length;
    const outstandingTotal = HUTANG.filter(h => h.status !== 'paid')
      .reduce((s, h) => s + Number(h.remaining_amount || 0), 0);
    if (unpaidCount > 0) {
      alertEl.style.display = 'block';
      alertEl.innerHTML = `<div class="peng-alert-bar">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="flex-shrink:0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        <span><strong>${unpaidCount} hutang belum dibayar</strong> — total outstanding Rp ${outstandingTotal.toLocaleString('id-ID')}</span>
      </div>`;
    } else {
      alertEl.style.display = 'none';
    }
  }

  // Row count
  const rcEl = document.getElementById('hutang-row-count');
  if (rcEl) {
    const totalOutstanding = list.filter(h => h.status !== 'paid')
      .reduce((s, h) => s + Number(h.remaining_amount || 0), 0);
    rcEl.innerHTML = `<span>${list.length} hutang</span>${totalOutstanding > 0
      ? `<span style="color:var(--warning);font-weight:700">Rp ${totalOutstanding.toLocaleString('id-ID')} outstanding</span>`
      : `<span style="color:var(--success-bright);font-weight:600">Semua lunas</span>`}`;
  }

  const body = document.getElementById('hutang-body');
  if (!list.length) {
    body.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3)">Tidak ada data hutang.</div>';
    return;
  }

  body.innerHTML = `<div class="tw"><table><thead><tr>
    <th style="width:34px;text-align:center">#</th>
    <th>Supplier</th><th>No. PO</th>
    <th class="tdr">Total</th><th class="tdr">Dibayar</th><th class="tdr">Sisa</th>
    <th style="min-width:110px">Progress</th>
    <th>Status</th><th style="width:80px;text-align:center">Aksi</th>
  </tr></thead><tbody>${list.map((h, i) => {
    const st = HUTANG_STATUS[h.status] || HUTANG_STATUS.unpaid;
    const sup = h.suppliers?.nama || '—';
    const total = Number(h.total_amount || 0);
    const paid  = Number(h.paid_amount || 0);
    const sisa  = Number(h.remaining_amount || 0);
    const pct   = total > 0 ? Math.min(100, Math.round(paid / total * 100)) : 0;

    const payLabel = pct >= 100 ? '100% lunas' : `${pct}% dibayar`;
    const payColor = pct >= 100 ? 'var(--success-bright)' : pct > 0 ? 'var(--warning)' : 'var(--text3)';
    const barFill  = pct >= 100 ? 'var(--success-bright)' : 'var(--warning)';
    const rowOpacity = h.status === 'paid' ? 'opacity:.55;' : '';

    const tgl = h.created_at ? new Date(h.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
    const po = PURCHASES.find(p => p.id === h.purchase_id);
    const poCell = po
      ? `<span style="font-size:11px;font-weight:700;color:var(--accent);cursor:pointer"
           onclick="event.stopPropagation();openPODetail('${po.id}')">${esc(po.nomor_purchase || '—')}</span>`
      : `<span style="font-size:11px;color:var(--text3)">—</span>`;

    const bayarBtn = h.status !== 'paid'
      ? `<button class="btn btn-acc" style="font-size:11px;padding:4px 12px;background:var(--success-dim);border:1px solid rgba(34,197,94,.25);color:var(--success-bright)"
           onclick="event.stopPropagation();openBayar('${h.id}','${esc(sup)}',${h.remaining_amount || 0})">Bayar</button>`
      : '';

    return `<tr onclick="openHutangDetail('${h.id}')" style="cursor:pointer;${rowOpacity}">
      <td style="font-size:10px;color:var(--text3);text-align:center">${i + 1}</td>
      <td style="font-weight:600">${esc(sup)}</td>
      <td>${poCell}</td>
      <td class="tdr" style="font-size:12px">Rp ${total.toLocaleString('id-ID')}</td>
      <td class="tdr" style="font-size:12px;color:var(--text2)">Rp ${paid.toLocaleString('id-ID')}</td>
      <td class="tdr" style="font-size:12px;font-weight:700;color:${sisa > 0 ? 'var(--warning)' : 'var(--text3)'}">Rp ${sisa.toLocaleString('id-ID')}</td>
      <td>
        <div class="peng-pay-wrap">
          <div class="peng-pay-label" style="color:${payColor}">${payLabel}</div>
          <div class="peng-pay-bar"><div class="peng-pay-fill" style="width:${pct}%;background:${barFill}"></div></div>
        </div>
      </td>
      <td><span style="font-size:9px;font-weight:700;padding:3px 9px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></td>
      <td style="text-align:center">${bayarBtn}</td>
    </tr>`;
  }).join('')}</tbody></table></div>`;
}
```

#### C7. Fungsi `rPengSummary()` — render KPI strip

Tambahkan fungsi baru:

```js
function rPengSummary() {
  const el = document.getElementById('peng-summary');
  if (!el) return;

  const totalPO       = PURCHASES.length;
  const nilaiPO       = PURCHASES.reduce((s, p) => s + Number(p.total_amount || 0), 0);
  const hutangAktif   = HUTANG.filter(h => h.status !== 'paid')
    .reduce((s, h) => s + Number(h.remaining_amount || 0), 0);
  const hutangLunas   = HUTANG.filter(h => h.status === 'paid')
    .reduce((s, h) => s + Number(h.total_amount || 0), 0);

  el.innerHTML = `
    <div class="peng-sum-chip">
      <div class="peng-sum-icon" style="background:var(--info-dim)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--info)" stroke-width="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
        </svg>
      </div>
      <div>
        <div class="peng-sum-label">Total PO</div>
        <div class="peng-sum-val">${totalPO.toLocaleString('id-ID')}</div>
        <div class="peng-sum-sub">terkumpul</div>
      </div>
    </div>
    <div class="peng-sum-chip">
      <div class="peng-sum-icon" style="background:rgba(148,163,184,.1)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2">
          <rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>
        </svg>
      </div>
      <div>
        <div class="peng-sum-label">Nilai PO</div>
        <div class="peng-sum-val" style="font-size:12px">${idrK(nilaiPO)}</div>
        <div class="peng-sum-sub">total pembelian</div>
      </div>
    </div>
    <div class="peng-sum-chip">
      <div class="peng-sum-icon" style="background:var(--warning-dim)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
      </div>
      <div>
        <div class="peng-sum-label">Hutang Aktif</div>
        <div class="peng-sum-val" style="font-size:12px;color:${hutangAktif > 0 ? 'var(--warning)' : 'var(--text)'}">${idrK(hutangAktif)}</div>
        <div class="peng-sum-sub">belum lunas</div>
      </div>
    </div>
    <div class="peng-sum-chip">
      <div class="peng-sum-icon" style="background:var(--success-dim)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--success-bright)" stroke-width="2">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      </div>
      <div>
        <div class="peng-sum-label">Total Lunas</div>
        <div class="peng-sum-val" style="font-size:12px">${idrK(hutangLunas)}</div>
        <div class="peng-sum-sub">${HUTANG.filter(h => h.status === 'paid').length} hutang</div>
      </div>
    </div>`;
}
```

#### C8. Update page load trigger

Cari block yang memanggil halaman pengadaan saat navigation (line ~9425):

```js
// LAMA
if (p === 'pengadaan') {
  loadPurchases().then(rPengadaan);
  loadHutang().then(rHutang);
}

// BARU
if (p === 'pengadaan') {
  // Init month picker ke bulan ini jika belum diisi
  const mEl = document.getElementById('peng-month');
  if (mEl && !mEl.value) {
    const now = new Date();
    mEl.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  // Init section tabs (pastikan PO view aktif dan chips ter-render)
  const firstTab = document.querySelector('.peng-sectab');
  setPengView('po', firstTab);
  Promise.all([loadPurchases(), loadHutang()]).then(() => {
    rPengadaan();
    rHutang();
    rPengSummary();
  });
}
```

---

## Urutan Implementasi

1. **CSS** — tambah blok `.peng-*` ke `<style>` global
2. **HTML** — ganti seluruh `#page-pengadaan` dengan struktur baru
3. **JS — HUTANG_STATUS** — fix hardcoded hex (bug kritis, dark mode)
4. **JS — rPengSummary()** — tambah fungsi baru
5. **JS — setPengView()** — tambah fungsi baru
6. **JS — rPengadaan()** — ganti dengan versi baru
7. **JS — rHutang()** — ganti dengan versi baru
8. **JS — setPoFilter() + setHutangFilter()** — update sesuai section C4
9. **JS — page load trigger** — update di navigation handler

**Tidak ada perubahan Worker, tidak ada DB migration.**

---

## Hal yang Perlu Diperhatikan

### `idrK()` helper
Fungsi ini dipakai di summary (format singkat: "Rp 6,2jt"). Pastikan sudah ada. Kalau belum, tambahkan:
```js
function idrK(n) {
  if (n >= 1e9) return 'Rp ' + (n/1e9).toFixed(1).replace('.',',') + 'M';
  if (n >= 1e6) return 'Rp ' + (n/1e6).toFixed(1).replace('.',',') + 'jt';
  if (n >= 1e3) return 'Rp ' + (n/1e3).toFixed(0) + 'rb';
  return 'Rp ' + n.toLocaleString('id-ID');
}
```
(Kemungkinan sudah ada dari implementasi dashboard — cek dulu sebelum tambah.)

### Month filter vs date range lama
Filter lama pakai `po-from` + `po-to` (date range bebas). Redesign ini ganti ke `peng-month` (picker bulan). Lebih simpel dan cukup untuk use case Lacos. Kalau user perlu date range bebas lagi di masa depan, bisa tambah toggle.

### Shared search untuk PO dan Hutang
`_poQ` dan `_hutangQ` sekarang sama-sama diisi dari `peng-srch`. Ini intentional — user cari "CV Berkah" langsung kelihatan di kedua view. Kalau perlu search terpisah, pisahkan state dan input-nya.

### Summary KPI tidak filter per bulan
`rPengSummary()` menghitung dari **semua** `PURCHASES` dan `HUTANG` yang sudah di-load (tanpa filter bulan). Ini intentional — KPI strip untuk gambaran keseluruhan, bukan hanya filter aktif. Kalau perlu filter bulan di summary, terapkan filter monthVal ke sumber data di rPengSummary().

---

## File yang Diubah

| File | Scope perubahan |
|---|---|
| `frontend/index.html` | HTML `#page-pengadaan`, CSS baru `.peng-*`, JS functions baru + update |

**Tidak ada perubahan di:** Worker, DB schema, modal PO, modal bayar hutang, `loadPurchases()`, `loadHutang()`, `openPODetail()`, `openHutangDetail()`, `openBayar()`, `saveBayar()`, `openPoCtx()`.

---

## Referensi

- Mockup: `design-system/pengadaan-mockup.html`
- Current HTML: `frontend/index.html` line 3326–3368
- Current JS state: `frontend/index.html` line 19789 (`PURCHASES`, `_poFilter`, dll)
- Current `rPengadaan()`: line ~19814
- Current `rHutang()`: line ~20214
- Current `HUTANG_STATUS` bug: line ~20193
- Page load trigger: line ~9425
