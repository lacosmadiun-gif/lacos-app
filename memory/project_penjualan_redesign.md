# Penjualan Page Redesign — Implementation Plan

> Status: DIIMPLEMENTASIKAN LOKAL (2026-06-07)
> Mockup: `design-system/penjualan-mockup.html`
> Estimasi scope: Worker + Frontend, tidak ada DB migration

Catatan implementasi:
- `GET /orders` punya mode paginated jika query berisi `page`, `limit`, `tab`, `tipe`, `search`, `sort`, `dir`, `from`, atau `to`.
- Legacy `GET /orders` tanpa parameter paginated tetap return array supaya caller lama tidak pecah.
- `ORDERS` di frontend tetap dipakai sebagai cache global; halaman Penjualan memakai `_ordRows` untuk rows yang sedang tampil.
- Tab `Serah Terima` mencakup `handover_pending`, `picked_up`, `installation_scheduled`, `installation_done`.

---

## Latar Belakang & Keputusan Desain

**Problem yang diselesaikan:**
1. N+1 query — saat ini `loadOrders()` fetch semua order lalu tiap order fetch items+payments secara terpisah → 200+ request untuk 100 order
2. Tidak ada pagination — semua order di-render sekaligus di DOM
3. Default view "Semua" termasuk done/cancelled yang terus menumpuk
4. Kolom penting tidak ada: Tipe order, Deadline dengan urgency indicator
5. Tidak ada filter Periode atau Tipe

**Keputusan:**
- **Default tab: "Aktif"** — tampilkan semua order kecuali `done` + `cancelled`
- **Server-side pagination** — 25 order per halaman, filter/search/sort dilakukan di Worker
- **Embed totals** — Worker join order_items + order_payments langsung, return `_total` + `_paid` per order (hapus N+1)
- **Tab "Semua"** tetap ada di paling kanan, untuk search across all history

---

## Layout Baru (lihat mockup untuk visual)

```
[HEADER] Penjualan + Export Excel + Buat Order

[SUMMARY STRIP — 4 chips]
  Total Order | Sedang Berjalan | Piutang | Selesai Bulan Ini

[FILTER BAR — 1 row]
  Periode: [Bulan Ini] Bulan Lalu  30 Hari  Semua
  |
  Tipe: [Semua] Produksi  Direct
  ---------------------------------------- spacer ----
  [search input]  [sort dropdown]

[STATUS TABS dengan count badge]
  [Aktif N]  Draft N  Dikonfirmasi N  Design N  Produksi N  Serah Terima N  Selesai N  Dibatalkan N  Semua N

[TABLE — 9 kolom]
  #  |  Nomor Order  |  Pelanggan  |  Tipe  |  Deadline  |  Status  |  Pembayaran  |  Total  |  [copy]

[PAGINATION]
  Menampilkan X–Y dari Z order  |  [< Prev]  [1][2][3]...  [Next >]
```

### Kolom tabel detail

| Kolom | Konten | Notes |
|---|---|---|
| `#` | Nomor urut pada halaman | 1–25 di page 1 |
| Nomor Order | Bold, warna accent | Clickable → openOrd() |
| Pelanggan | Max-width ellipsis, italic "Walk-in" | |
| Tipe | Badge: "Produksi" (ungu) atau "Direct" (hijau) | Hanya 2 tipe di UI |
| Deadline | Dot merah+tag "LEWAT" / dot oranye+tag "DEKAT" / abu normal / "—" | Lihat logika dlInfo() |
| Status | Badge warna per status (lihat STATUS_META) | |
| Pembayaran | Label (Lunas/DP X%/Belum Bayar) + progress bar 3px | |
| Total | Right-align, bold, format idrK() | |
| [copy] | Copy nomor order ke clipboard | stopPropagation |

### Deadline urgency logic
```
diff = deadline_date - TODAY (hari)
diff < 0    → dot merah,   tag "LEWAT",  class dl-overdue
diff <= 2   → dot oranye,  tag "DEKAT",  class dl-warning
diff > 2    → abu-abu,     no tag,       class dl-ok
no deadline → "—",         italic,       class dl-none
```

### Status tab groups
```js
const STATUS_GROUPS = {
  aktif:     semua kecuali ['done','cancelled'],  // DEFAULT
  draft:     ['draft'],
  confirmed: ['confirmed'],
  design:    ['design_in_progress','design_review','revision_requested','design_approved'],
  produksi:  ['ready_for_production','in_production','production_done'],
  serah:     ['handover_pending','picked_up','installation_scheduled','installation_done'],
  done:      ['done'],
  cancelled: ['cancelled'],
  all:       null,  // tidak ada filter
};
```

---

## Perubahan yang Diperlukan

### A. Worker — `worker/modules/orders-core-handler.js`

#### A1. Endpoint `GET /orders` — tambah pagination + filter + embed totals

**Saat ini:**
```js
if (method === 'GET' && !id) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status');
  let q = '/orders?order=created_at.desc';
  if (status) q += `&status=eq.${status}`;
  const { ok: queryOk, data } = await sbFetch(env, q);
  if (!queryOk) return err('Gagal ambil data', 500, origin);
  return ok(data, origin);
}
```

**Target (ganti seluruh block GET !id):**
```js
if (method === 'GET' && !id) {
  const url = new URL(request.url);
  const page     = Math.max(1, parseInt(url.searchParams.get('page')  || '1', 10));
  const limit    = Math.min(100, parseInt(url.searchParams.get('limit') || '25', 10));
  const offset   = (page - 1) * limit;
  const tab      = url.searchParams.get('tab')   || 'aktif';   // aktif|draft|confirmed|design|produksi|ready|done|cancelled|all
  const tipe     = url.searchParams.get('tipe')  || '';        // design_prod|direct|''
  const search   = url.searchParams.get('search')|| '';        // nomor_order atau customer_nama
  const sortBy   = url.searchParams.get('sort')  || 'created_at';
  const sortDir  = url.searchParams.get('dir')   || 'desc';

  // Tab → filter status
  const TAB_FILTER = {
    aktif:     'status=not.in.(done,cancelled)',
    draft:     'status=eq.draft',
    confirmed: 'status=eq.confirmed',
    design:    'status=in.(design_in_progress,design_review,revision_requested,design_approved)',
    produksi:  'status=in.(ready_for_production,in_production,production_done)',
    serah:     'status=in.(handover_pending,picked_up,installation_scheduled,installation_done)',
    done:      'status=eq.done',
    cancelled: 'status=eq.cancelled',
    all:       null,
  };
  const statusFilter = TAB_FILTER[tab] ?? TAB_FILTER.aktif;

  // Build query string
  const parts = [
    `order=${sortBy}.${sortDir}`,
    `limit=${limit}`,
    `offset=${offset}`,
    'select=*,order_items(qty,harga_satuan,diskon),order_payments(nominal)',
  ];
  if (statusFilter) parts.push(statusFilter);
  if (tipe)   parts.push(`order_type=eq.${tipe}`);
  if (search) parts.push(`or=(nomor_order.ilike.*${search}*,customer_nama.ilike.*${search}*)`);

  // Fetch data + count (pakai Prefer: count=exact header)
  const dataRes = await sbFetch(env, `/orders?${parts.join('&')}`, {
    headers: { 'Prefer': 'count=exact' },
  });
  if (!dataRes.ok) return err('Gagal ambil data', 500, origin);

  // Compute _total dan _paid dari join result, hapus nested arrays
  const rows = (dataRes.data || []).map(o => {
    const items = Array.isArray(o.order_items) ? o.order_items : [];
    const pays  = Array.isArray(o.order_payments) ? o.order_payments : [];
    const sub   = items.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0);
    const disc  = Number(o.diskon) || 0;
    delete o.order_items;
    delete o.order_payments;
    return {
      ...o,
      _total: sub * (1 - disc / 100),
      _paid:  pays.reduce((a, p) => a + (Number(p.nominal) || 0), 0),
    };
  });

  // Total count dari Content-Range header: "0-24/124"
  const range = dataRes.headers?.get?.('Content-Range') || '';
  const total = parseInt(range.split('/')[1] || '0', 10) || rows.length;

  return ok({ data: rows, total, page, limit }, origin);
}
```

> **Catatan sbFetch:** Pastikan `sbFetch` mem-forward headers response (Content-Range). Kalau tidak ada helper, parse manual atau gunakan `Prefer: count=exact` + ambil header dari response object. Cek implementasi `sbFetch` di `worker/index.js`.

#### A2. Tidak ada perubahan endpoint lain

Endpoint `GET /orders/:id`, `POST /orders`, `PUT /orders/:id`, `DELETE /orders/:id` tidak perlu diubah.

---

### B. Frontend — `frontend/index.html`

#### B1. HTML `#page-penjualan` (lines ~3430–3464)

Ganti seluruh section dengan struktur baru:

```html
<div class="page" id="page-penjualan">
  <!-- Header -->
  <div class="ph stagger">
    <div>
      <div class="ptitle">Penjualan</div>
      <div class="psub">Kelola order &amp; transaksi</div>
    </div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-ghost" onclick="exportOrderExcel()">Export Excel</button>
      <button class="btn btn-acc" onclick="openAddOrder()">+ Buat Order</button>
    </div>
  </div>

  <!-- Summary Strip -->
  <div class="ord-summary stagger" id="ord-summary">
    <!-- Dirender oleh rOrdSummary() -->
  </div>

  <!-- Filter Bar -->
  <div class="ord-filter-bar stagger">
    <span class="ord-filter-label">Periode</span>
    <div class="ord-filter-group" id="ord-period-chips">
      <button class="ord-fchip on" onclick="setOrdPeriod(this,'bulan_ini')">Bulan Ini</button>
      <button class="ord-fchip" onclick="setOrdPeriod(this,'bulan_lalu')">Bulan Lalu</button>
      <button class="ord-fchip" onclick="setOrdPeriod(this,'30d')">30 Hari</button>
      <button class="ord-fchip" onclick="setOrdPeriod(this,'all')">Semua</button>
    </div>
    <div class="ord-filter-sep"></div>
    <span class="ord-filter-label">Tipe</span>
    <div class="ord-filter-group" id="ord-tipe-chips">
      <button class="ord-fchip on" onclick="setOrdTipe(this,'')">Semua</button>
      <button class="ord-fchip" onclick="setOrdTipe(this,'design_prod')">Produksi</button>
      <button class="ord-fchip" onclick="setOrdTipe(this,'direct')">Direct</button>
    </div>
    <div style="flex:1;min-width:12px"></div>
    <div style="position:relative">
      <svg style="position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text3);pointer-events:none" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input class="inp" id="ord-srch" placeholder="Cari nomor, pelanggan…"
        style="font-size:11px;padding:6px 10px 6px 30px;width:190px"
        oninput="_ordQ=this.value;_ordPage=1;loadAndRenderOrders()">
    </div>
    <select class="inp" id="ord-sort" style="font-size:11px;padding:6px 10px;width:auto"
      onchange="loadAndRenderOrders()">
      <option value="created_at|desc">Terbaru</option>
      <option value="created_at|asc">Terlama</option>
      <option value="_total|desc">Total Terbesar</option>
      <option value="deadline|asc">Deadline Terdekat</option>
    </select>
  </div>

  <!-- Card: tabs + table + pagination -->
  <div class="card stagger">
    <div id="ord-tabs" style="display:flex;border-bottom:1px solid var(--border);padding:0 6px;overflow-x:auto">
      <button class="ord-tab on" onclick="setOrdTab('aktif')">Aktif <span class="ord-tab-count" id="otc-aktif"></span></button>
      <button class="ord-tab" onclick="setOrdTab('draft')">Draft <span class="ord-tab-count" id="otc-draft"></span></button>
      <button class="ord-tab" onclick="setOrdTab('confirmed')">Dikonfirmasi <span class="ord-tab-count" id="otc-confirmed"></span></button>
      <button class="ord-tab" onclick="setOrdTab('design')">Design <span class="ord-tab-count" id="otc-design"></span></button>
      <button class="ord-tab" onclick="setOrdTab('produksi')">Produksi <span class="ord-tab-count" id="otc-produksi"></span></button>
      <button class="ord-tab" onclick="setOrdTab('ready')">Siap Kirim <span class="ord-tab-count" id="otc-ready"></span></button>
      <button class="ord-tab" onclick="setOrdTab('done')">Selesai <span class="ord-tab-count" id="otc-done"></span></button>
      <button class="ord-tab" onclick="setOrdTab('cancelled')">Dibatalkan <span class="ord-tab-count" id="otc-cancelled"></span></button>
      <button class="ord-tab" onclick="setOrdTab('all')">Semua <span class="ord-tab-count" id="otc-all"></span></button>
    </div>
    <div id="ord-row-count" style="padding:9px 16px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
      <span id="ord-row-count-txt"></span>
      <span id="ord-overdue-tag" style="display:none"></span>
    </div>
    <div id="ord-list"></div>
    <div id="ord-pagination" style="display:flex;align-items:center;justify-content:space-between;padding:11px 16px;border-top:1px solid var(--border)"></div>
  </div>
</div>
```

#### B2. CSS baru — tambahkan ke blok `<style>` global

Cari blok CSS yang ada, tambahkan setelah class `.ord-tab` yang sudah ada:

```css
/* Penjualan redesign */
.ord-summary{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
.ord-sum-chip{display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:12px 16px}
.ord-sum-icon{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.ord-sum-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);margin-bottom:3px}
.ord-sum-val{font-size:17px;font-weight:800;letter-spacing:-.5px;line-height:1}

.ord-filter-bar{display:flex;align-items:center;gap:6px;margin-bottom:12px;background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:10px 14px;flex-wrap:wrap}
.ord-filter-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);white-space:nowrap;flex-shrink:0}
.ord-filter-group{display:flex;align-items:center;gap:4px;flex-shrink:0}
.ord-filter-sep{width:1px;height:16px;background:var(--border2);margin:0 6px;flex-shrink:0}
.ord-fchip{font-size:11px;font-weight:600;font-family:inherit;padding:4px 11px;border-radius:20px;border:1px solid transparent;background:none;color:var(--text3);cursor:pointer;transition:all .15s;white-space:nowrap}
.ord-fchip:hover{color:var(--text2)}
.ord-fchip.on{background:var(--card2);border-color:var(--border2);color:var(--text)}

.ord-tab-count{font-size:9px;font-weight:700;padding:1px 6px;border-radius:10px;background:var(--card2);color:var(--text3);min-width:18px;text-align:center;display:inline-block}
.ord-tab.on .ord-tab-count{background:var(--accent-dim);color:var(--accent)}

/* Table columns */
.ord-tipe-badge{font-size:9px;font-weight:700;padding:2px 8px;border-radius:20px;white-space:nowrap}
.ord-dl-cell{display:flex;align-items:center;gap:5px;white-space:nowrap;font-size:11px;font-weight:600}
.ord-dl-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0}
.ord-dl-tag{font-size:8px;font-weight:800;padding:1px 5px;border-radius:3px;letter-spacing:.3px}
.ord-pay-wrap{min-width:80px}
.ord-pay-label{font-size:10px;font-weight:700;margin-bottom:4px}
.ord-pay-bar{height:3px;background:var(--border2);border-radius:2px;overflow:hidden}
.ord-pay-fill{height:100%;border-radius:2px}

/* Pagination */
.ord-pag-btn{font-family:inherit;font-size:11px;font-weight:600;padding:5px 10px;border-radius:var(--r-sm);border:1px solid var(--border);background:none;color:var(--text3);cursor:pointer;transition:all .15s;min-width:32px;text-align:center}
.ord-pag-btn:hover:not(:disabled){background:var(--card2);color:var(--text);border-color:var(--border2)}
.ord-pag-btn.on{background:var(--card2);border-color:var(--border2);color:var(--text);font-weight:700}
.ord-pag-btn:disabled{opacity:.3;cursor:default}
```

#### B3. JS — ganti fungsi-fungsi penjualan

**State baru** (tambahkan di dekat state `_ordFilter` / `_ordQ`):
```js
let _ordTab    = 'aktif';  // tab aktif (aktif|draft|confirmed|design|produksi|ready|done|cancelled|all)
let _ordTipe   = '';       // '' = semua, 'design_prod', 'direct'
let _ordPeriod = 'bulan_ini'; // bulan_ini|bulan_lalu|30d|all
let _ordQ      = '';       // search query
let _ordPage   = 1;
const ORD_PER_PAGE = 25;
let _ordTotal  = 0;        // total dari server
```

**Hapus state lama:** `_ordFilter`, `_ORD_FILTER_GROUPS`

**Fungsi baru:**

```js
// ─── Period → date range ───────────────────────────────────────
function ordPeriodToDates(period) {
  const now = new Date();
  const pad = n => String(n).padStart(2,'0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  if (period === 'bulan_ini') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    const to   = new Date(now.getFullYear(), now.getMonth()+1, 0);
    return { from: fmt(from), to: fmt(to) };
  }
  if (period === 'bulan_lalu') {
    const from = new Date(now.getFullYear(), now.getMonth()-1, 1);
    const to   = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: fmt(from), to: fmt(to) };
  }
  if (period === '30d') {
    const from = new Date(now - 30*86400000);
    return { from: fmt(from), to: fmt(now) };
  }
  return { from: null, to: null }; // 'all'
}

// ─── Load dari server + render ─────────────────────────────────
async function loadAndRenderOrders() {
  const el = document.getElementById('ord-list');
  if (el) el.innerHTML = `<div class="empty" style="padding:32px 20px"><p style="font-size:12px;color:var(--text3)">Memuat...</p></div>`;

  const sortVal  = (document.getElementById('ord-sort')?.value || 'created_at|desc').split('|');
  const dates    = ordPeriodToDates(_ordPeriod);
  const params   = new URLSearchParams({
    tab:   _ordTab,
    page:  _ordPage,
    limit: ORD_PER_PAGE,
    sort:  sortVal[0],
    dir:   sortVal[1] || 'desc',
  });
  if (_ordTipe)   params.set('tipe',   _ordTipe);
  if (_ordQ)      params.set('search', _ordQ);
  if (dates.from) params.set('from',   dates.from);
  if (dates.to)   params.set('to',     dates.to);

  try {
    const res = await api('GET', `/orders?${params}`);
    // res = { data: [...], total: N, page: N, limit: N }
    const rows  = Array.isArray(res) ? res : (res.data || []);
    _ordTotal   = res.total || rows.length;
    ORDERS      = setState('ORDERS', rows); // simpan page saat ini
    rOrd();
    rOrdSummary();
    rOrdPagination();
  } catch(e) {
    if (el) el.innerHTML = `<div class="empty" style="padding:32px 20px"><p style="font-size:12px;color:var(--err)">Gagal memuat order</p></div>`;
  }
}

// ─── Render tabel ──────────────────────────────────────────────
function rOrd() {
  const el = document.getElementById('ord-list');
  if (!el) return;
  if (!ORDERS.length) {
    el.innerHTML = `<div class="empty" style="padding:32px 20px"><p style="font-size:12px">${_ordQ ? 'Tidak ada hasil pencarian' : 'Tidak ada order'}</p></div>`;
    rOrdRowCount(0);
    return;
  }
  const TODAY = new Date(); TODAY.setHours(0,0,0,0);
  const copyIcon = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M15 2H9a1 1 0 0 0-1 1v0a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v0a1 1 0 0 0-1-1z"/></svg>`;
  const TIPE_META = {
    design_prod: { label:'Produksi', color:'#a78bfa', bg:'rgba(167,139,250,.15)' },
    direct:      { label:'Direct',   color:'#34d399', bg:'rgba(52,211,153,.13)'  },
  };

  el.innerHTML = `<div class="tw"><table><thead><tr>
    <th style="width:30px;text-align:center">#</th>
    <th>Nomor Order</th><th>Pelanggan</th><th>Tipe</th>
    <th>Deadline</th><th>Status</th><th>Pembayaran</th>
    <th style="text-align:right">Total</th><th style="width:28px"></th>
  </tr></thead><tbody>${ORDERS.map((o, i) => {
    const offset = (_ordPage - 1) * ORD_PER_PAGE;
    const tp = TIPE_META[o.order_type] || { label: o.order_type || '—', color:'#6b7280', bg:'rgba(107,114,128,.13)' };

    // Deadline
    let dlHtml = '<span style="color:var(--text3);font-style:italic">—</span>';
    if (o.deadline) {
      const dl = new Date(o.deadline); dl.setHours(0,0,0,0);
      const diff = Math.floor((dl - TODAY) / 86400000);
      if (diff < 0) {
        dlHtml = `<div class="ord-dl-cell"><span class="ord-dl-dot" style="background:var(--danger-soft)"></span><span style="color:var(--danger-soft)">${new Date(o.deadline).toLocaleDateString('id-ID',{day:'2-digit',month:'short'})}</span><span class="ord-dl-tag" style="color:var(--danger-soft);background:rgba(248,113,113,.13);border:1px solid rgba(248,113,113,.25)">LEWAT</span></div>`;
      } else if (diff <= 2) {
        dlHtml = `<div class="ord-dl-cell"><span class="ord-dl-dot" style="background:var(--warning)"></span><span style="color:var(--warning)">${new Date(o.deadline).toLocaleDateString('id-ID',{day:'2-digit',month:'short'})}</span><span class="ord-dl-tag" style="color:var(--warning);background:rgba(251,146,60,.13);border:1px solid rgba(251,146,60,.25)">DEKAT</span></div>`;
      } else {
        dlHtml = `<div class="ord-dl-cell"><span style="color:var(--text3)">${new Date(o.deadline).toLocaleDateString('id-ID',{day:'2-digit',month:'short'})}</span></div>`;
      }
    }

    // Payment
    const paid = o._paid || 0; const total = o._total || 0;
    const pct  = total > 0 ? Math.min(100, Math.round(paid/total*100)) : 0;
    const pyLabel = pct >= 100 ? 'Lunas' : pct === 0 ? 'Belum Bayar' : `DP ${pct}%`;
    const pyColor = pct >= 100 ? '#34d399' : pct === 0 ? '#f87171' : '#4fa3e0';
    const pyHtml = `<div class="ord-pay-wrap"><div class="ord-pay-label" style="color:${pyColor}">${pyLabel}</div><div class="ord-pay-bar"><div class="ord-pay-fill" style="width:${pct}%;background:${pyColor}"></div></div></div>`;

    const overdueBadge = _ordOverdueSet.has(o.id) ? ' <span style="font-size:9px;font-weight:700;padding:1px 5px;border-radius:var(--r-sm);color:var(--err);background:rgba(220,38,38,.12);border:1px solid rgba(220,38,38,.25)">OVERDUE</span>' : '';

    return `<tr onclick="openOrd('${o.id}')" style="cursor:pointer">
      <td style="font-size:10px;color:var(--text3);text-align:center">${offset+i+1}</td>
      <td style="font-weight:700;color:var(--accent);white-space:nowrap;font-size:11px">${esc(o.nomor_order)}</td>
      <td style="max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500">${o.customer_nama ? esc(o.customer_nama) : '<span style="color:var(--text3);font-style:italic">Walk-in</span>'}</td>
      <td><span class="ord-tipe-badge" style="color:${tp.color};background:${tp.bg}">${tp.label}</span></td>
      <td>${dlHtml}</td>
      <td style="white-space:nowrap">${ordBadge(o.status)}${overdueBadge}</td>
      <td>${pyHtml}</td>
      <td style="text-align:right;font-weight:700;white-space:nowrap">${o._total != null ? idr(o._total) : '—'}</td>
      <td style="text-align:center"><button class="btn-icon" style="width:24px;height:24px;opacity:.55" onclick="event.stopPropagation();copyToClipboard('${o.nomor_order}')" title="Copy nomor order">${copyIcon}</button></td>
    </tr>`;
  }).join('')}</tbody></table></div>`;

  rOrdRowCount(ORDERS.length);
}

// ─── Summary strip ─────────────────────────────────────────────
function rOrdSummary() {
  const el = document.getElementById('ord-summary');
  if (!el) return;
  const aktif = ORDERS.filter(o => !['done','cancelled'].includes(o.status)).length;
  const piutang = ORDERS.reduce((s,o) => {
    if (['done','cancelled'].includes(o.status)) return s;
    return s + Math.max(0,(o._total||0)-(o._paid||0));
  }, 0);
  const icons = [
    { bg:'rgba(79,163,224,.13)', stroke:'#4fa3e0', path:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>' },
    { bg:'rgba(251,146,60,.13)', stroke:'#fb923c', path:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>' },
    { bg:'rgba(248,113,113,.13)', stroke:'#f87171', path:'<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>' },
    { bg:'rgba(52,211,153,.13)', stroke:'#34d399', path:'<polyline points="20 6 9 17 4 12"/>' },
  ];
  const chips = [
    { label:'Total Order',        val: _ordTotal || ORDERS.length,  icon: icons[0] },
    { label:'Sedang Berjalan',    val: aktif,                        icon: icons[1] },
    { label:'Piutang',            val: idrK(piutang),                icon: icons[2] },
    { label:'Halaman Ini',        val: ORDERS.length + ' order',     icon: icons[3] },
  ];
  el.innerHTML = chips.map(c => `
    <div class="ord-sum-chip">
      <div class="ord-sum-icon" style="background:${c.icon.bg}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${c.icon.stroke}" stroke-width="2">${c.icon.path}</svg>
      </div>
      <div>
        <div class="ord-sum-label">${c.label}</div>
        <div class="ord-sum-val">${typeof c.val === 'number' ? c.val.toLocaleString('id-ID') : c.val}</div>
      </div>
    </div>`).join('');
}

// ─── Row count + overdue alert ─────────────────────────────────
function rOrdRowCount(shown) {
  const txt = document.getElementById('ord-row-count-txt');
  const tag = document.getElementById('ord-overdue-tag');
  if (txt) {
    const start = (_ordPage-1)*ORD_PER_PAGE+1;
    const end   = Math.min(_ordPage*ORD_PER_PAGE, _ordTotal);
    txt.textContent = _ordTotal > 0
      ? `Menampilkan ${start}–${end} dari ${_ordTotal} order`
      : `${shown} order`;
  }
  if (tag) {
    const overdueCount = ORDERS.filter(o => _ordOverdueSet.has(o.id)).length;
    tag.style.display = overdueCount ? 'inline' : 'none';
    tag.textContent   = `${overdueCount} deadline terlewat`;
    tag.style.cssText += ';font-size:10px;font-weight:700;color:var(--err);background:rgba(220,38,38,.1);border:1px solid rgba(220,38,38,.2);border-radius:20px;padding:2px 10px';
  }
}

// ─── Pagination ────────────────────────────────────────────────
function rOrdPagination() {
  const el = document.getElementById('ord-pagination');
  if (!el) return;
  const totalPages = Math.max(1, Math.ceil(_ordTotal / ORD_PER_PAGE));
  if (totalPages <= 1) { el.innerHTML = ''; return; }

  const pages = [];
  if (totalPages <= 7) {
    for (let i=1; i<=totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (_ordPage > 3) pages.push('…');
    for (let i=Math.max(2,_ordPage-1); i<=Math.min(totalPages-1,_ordPage+1); i++) pages.push(i);
    if (_ordPage < totalPages-2) pages.push('…');
    pages.push(totalPages);
  }

  el.innerHTML = `
    <span style="font-size:11px;color:var(--text3)">Halaman ${_ordPage} dari ${totalPages}</span>
    <div style="display:flex;gap:4px;align-items:center">
      <button class="ord-pag-btn" ${_ordPage<=1?'disabled':''} onclick="goOrdPage(${_ordPage-1})">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>
      </button>
      ${pages.map(p => p==='…'
        ? `<span style="font-size:11px;color:var(--text3);padding:0 4px">…</span>`
        : `<button class="ord-pag-btn${p===_ordPage?' on':''}" onclick="goOrdPage(${p})">${p}</button>`
      ).join('')}
      <button class="ord-pag-btn" ${_ordPage>=totalPages?'disabled':''} onclick="goOrdPage(${_ordPage+1})">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
    </div>`;
}

function goOrdPage(p) {
  _ordPage = p;
  loadAndRenderOrders();
  document.getElementById('page-penjualan')?.scrollIntoView({ behavior:'smooth' });
}

// ─── Tab / filter setters ──────────────────────────────────────
function setOrdTab(tab) {
  _ordTab  = tab;
  _ordPage = 1;
  document.querySelectorAll('.ord-tab').forEach(t =>
    t.classList.toggle('on', !!t.getAttribute('onclick')?.includes(`'${tab}'`)));
  loadAndRenderOrders();
}

function setOrdPeriod(el, period) {
  document.querySelectorAll('#ord-period-chips .ord-fchip').forEach(c => c.classList.remove('on'));
  el.classList.add('on');
  _ordPeriod = period;
  _ordPage   = 1;
  loadAndRenderOrders();
}

function setOrdTipe(el, tipe) {
  document.querySelectorAll('#ord-tipe-chips .ord-fchip').forEach(c => c.classList.remove('on'));
  el.classList.add('on');
  _ordTipe = tipe;
  _ordPage = 1;
  loadAndRenderOrders();
}
```

**Hapus fungsi lama:**
- `function setOrdFilter(f)` — ganti dengan `setOrdTab()`
- `const _ORD_FILTER_GROUPS = {...}` — sudah tidak dipakai
- `function rOrd()` — ganti dengan versi baru di atas

**Update `loadOrders()`:** Ganti panggilan `loadOrders()` yang ada di trigger page navigation:

```js
// Di blok: if (activePage === 'page-penjualan') ...
// Ganti: loadOrders().then(rOrd)
// Dengan:
loadAndRenderOrders();
```

**Helper `idrK()` sudah ada** (ditambah di sesi dashboard) — tidak perlu tambah lagi.

---

## Urutan Implementasi

1. **Worker dulu** — update `GET /orders` handler di `orders-core-handler.js`
   - Deploy: `cd worker && npm install && wrangler deploy`
   - Smoke test: `GET /orders?tab=aktif&page=1&limit=25` harus return `{data:[...],total:N}`
   - Pastikan backward compatible: `GET /orders` tanpa param masih jalan (default tab=aktif)

2. **Frontend** — update HTML + CSS + JS di `frontend/index.html`
   - Test lokal di `http://localhost:8788`
   - Pastikan: tab switch, filter tipe, search, pagination, sort semuanya trigger fetch baru

3. **Tidak perlu DB migration** — semua perubahan di Worker layer

---

## Catatan Penting

### sbFetch dan Content-Range header

Supabase REST API return header `Content-Range: 0-24/124` kalau request menggunakan `Prefer: count=exact`. Pastikan `sbFetch` di `worker/index.js` mem-forward response headers ke handler, atau parse dari response object langsung.

Cek implementasi `sbFetch` di `worker/index.js` — kalau sudah return `{ ok, data, headers }` maka tinggal pakai `dataRes.headers?.get('Content-Range')`. Kalau tidak ada headers forwarding, tambahkan.

### ORDERS in-memory setelah redesign

Setelah redesign, `ORDERS` hanya berisi **satu halaman** (25 order). Fungsi lain yang pakai `ORDERS` global (dashboard, piutang calculation di `rDashHealth()`) perlu diperhatikan:

- **Dashboard piutang** (`rDashHealth()`): saat ini hitung dari `ORDERS` semua — setelah redesign `ORDERS` hanya 1 page. **Solusi**: dashboard fetch piutang dari endpoint terpisah, atau load ORDERS semua khusus untuk dashboard (bukan dari halaman penjualan). Ini perlu keputusan terpisah — **flag ke user** sebelum implement.

- **`openOrd(id)`**: Cari order di `ORDERS.find(o => o.id === id)` — kalau order tidak ada di page saat ini, fallback ke fetch individual sudah ada (`TIMELINE_ORDERS.find`). Perlu tambah fallback: `api('GET', `/orders/${id}`)` kalau tidak ketemu di kedua array.

### Export Excel

`exportOrderExcel()` saat ini export `ORDERS` yang ada di memory. Setelah pagination, ini hanya export halaman saat ini. Untuk export semua: perlu endpoint terpisah atau fetch ulang tanpa limit. **Defer ke implementasi terpisah** — cukup tambah catatan di export bahwa ini "halaman saat ini".

### Tab count badges

Tab count (angka di tiap tab: Draft, Dikonfirmasi, dll) idealnya di-fetch dari server. Untuk simplifikasi, bisa skip dulu — kosongkan badge atau hanya isi untuk tab yang aktif (total dari response). Implementasi lengkap bisa tambah endpoint `GET /orders/counts` terpisah.

---

## File yang Diubah

| File | Scope perubahan |
|---|---|
| `worker/modules/orders-core-handler.js` | Ganti block `GET !id` — tambah pagination, filter, embed totals |
| `frontend/index.html` | HTML `#page-penjualan`, CSS baru, JS functions baru, hapus fungsi lama |

**Tidak ada perubahan di:** Worker endpoints lain, DB schema, `order-workflow.js`, modal order

---

## Referensi

- Mockup: `design-system/penjualan-mockup.html`
- Current orders handler: `worker/modules/orders-core-handler.js` line 88–96
- Current frontend: `frontend/index.html` line 3430–3464 (HTML), line 11999–12039 (JS)
- Dashboard piutang (terpengaruh): `frontend/index.html` → `rDashHealth()`
