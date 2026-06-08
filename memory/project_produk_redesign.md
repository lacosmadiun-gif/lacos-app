---
name: project_produk_redesign
description: Produk module redesign — summary strip, kategori filter chips, margin%, SKU (kode_produk), duplikat, Export Excel. Mockup di design-system/produk-mockup.html
metadata:
  type: project
---

# Produk Module Redesign — Implementation Plan

**Status**: DIIMPLEMENTASIKAN LOKAL 2026-06-08  
**Mockup**: `design-system/produk-mockup.html`

**Why**: Halaman produk lama sangat minimal — tidak ada summary KPI, tidak ada filter kategori, tidak ada margin%, tidak ada shop/simulator badge di card, tidak ada SKU (kode_produk), tidak bisa duplikat, tidak bisa export Excel.

**How to apply**: Scope terbatas: 1 Supabase migration, HTML `#page-produk` replacement + CSS block baru + JS function updates/additions di `frontend/index.html`. Worker tidak berubah karena `/products` pass-through.

## Implementation Notes 2026-06-08

- `frontend/index.html` memakai summary strip 4 KPI: Total Produk, Aktif di Shop, Avg Margin, dan Kategori.
- Header action menambahkan `Export Excel` dan `Buka Calculator`.
- Filter bar baru menampilkan chip kategori, grid/list toggle, dan search by nama atau `kode_produk`.
- Grid card menampilkan SKU, kategori, badge Shop/Simulator, HPP, harga jual, margin bar, serta action Duplikat/Edit Bahan/Detail.
- List view menampilkan kolom Kode, Kategori, Dimensi, HPP, Harga Jual, Margin, dan Status.
- Modal detail menampilkan SKU bila tersedia.
- Modal edit info dan modal save dari Calculator dapat mengisi `kode_produk`.
- Duplikat produk menyalin kategori/pricing/items tetapi mengosongkan SKU dan mematikan Shop/Simulator untuk menghindari produk copy langsung tampil publik.
- Migration dibuat: `supabase/migrations/20260608140000_add_kode_produk_kode_material.sql`.
- Catatan deploy: apply migration sebelum frontend yang mengirim `kode_produk` dipromote.

---

## 1. DB Migrations

### File 1: `supabase/migrations/20260608140000_add_kode_produk_kode_material.sql`

```sql
-- Add SKU to products
ALTER TABLE products ADD COLUMN IF NOT EXISTS kode_produk TEXT;

-- Add material code to materials
ALTER TABLE materials ADD COLUMN IF NOT EXISTS kode_material TEXT;
```

Catatan:
- Nullable, tanpa UNIQUE constraint (nilai kosong bisa ada banyak)
- Tidak perlu RLS — products dan materials sudah ada guard di Worker
- Worker GET `/products` pakai `*` (no select filter) → langsung return `kode_produk` tanpa perubahan Worker
- Worker GET `/materials` sudah return `*` juga

### Mobile Impact Check
- `/products` dipakai mobile untuk simulator/shop tapi hanya pakai `select=id,nama,...` explicit — field baru tidak muncul di endpoint mobile khusus (`/shop`, `/simulator`). Tidak ada breaking change.
- Mobile tidak terpengaruh.

---

## 2. Worker — Tidak Ada Perubahan

GET `/products` (line 778 `worker/index.js`): `sbFetch(env, '/products?order=created_at.desc')` — pakai `*`, otomatis return `kode_produk` setelah migration.

PUT `/products/:id` (line 788): pass-through body JSON, langsung PATCH ke Supabase — otomatis handle `kode_produk` di payload.

---

## 3. HTML — Replace `#page-produk` (lines 3551–3597)

**Hapus** seluruh block `<div class="page" id="page-produk">` sampai tutup `</div>` di line 3597.

**Ganti dengan:**

```html
<!-- PRODUK -->
<div class="page" id="page-produk">
  <div class="ph stagger">
    <div>
      <div class="ptitle">Produk</div>
      <div class="psub">Katalog produk kalkulasi — HPP, harga jual &amp; margin</div>
    </div>
    <div style="display:flex;align-items:center;gap:8px">
      <button class="btn btn-ghost btn-sm" onclick="exportProdExcel()">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Export Excel
      </button>
      <button class="btn btn-ghost btn-sm" onclick="go('calculator')">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="11" y2="14"/></svg>
        Buka Calculator
      </button>
    </div>
  </div>
  <div class="prod-summary stagger" id="prod-summary"></div>
  <div class="prod-filter-bar stagger">
    <span class="prod-filter-label">Kategori</span>
    <div id="prod-kat-chips" style="display:flex;gap:3px;flex-wrap:wrap"></div>
    <div class="prod-filter-sep"></div>
    <div style="display:flex;gap:4px;margin-left:auto;align-items:center">
      <div class="prod-view-toggle">
        <button id="pvt-grid" class="pvt-btn on" onclick="setProdView('grid')" title="Grid">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
        </button>
        <button id="pvt-list" class="pvt-btn" onclick="setProdView('list')" title="List">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
      </div>
      <div style="position:relative">
        <svg style="position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text3);pointer-events:none" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="prod-srch" class="inp" placeholder="Cari produk atau kode…"
          style="font-size:11px;padding:6px 10px 6px 30px;width:200px"
          oninput="_prodQ=this.value;rProd()">
      </div>
    </div>
  </div>
  <div id="prod-cont"></div>
</div>
```

---

## 4. CSS — Insert setelah block `/* Pengadaan redesign */` (setelah line 5627)

Insert sebelum `/* 2.7 Responsive Penjualan */` (line 5629):

```css
/* Produk redesign */
.prod-summary { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 10px; margin-bottom: 12px; }
.prod-sum-chip { background: var(--card); border: 1px solid var(--border); border-radius: var(--r); padding: 13px 16px; }
.prod-sum-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .6px; color: var(--text3); margin-bottom: 5px; }
.prod-sum-val { font-size: 20px; font-weight: 800; letter-spacing: -.5px; line-height: 1; }
.prod-sum-sub { font-size: 10px; color: var(--text3); margin-top: 4px; }
.prod-filter-bar { display: flex; align-items: center; gap: 6px; background: var(--card); border: 1px solid var(--border); border-radius: var(--r); padding: 9px 14px; margin-bottom: 12px; flex-wrap: wrap; }
.prod-filter-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .6px; color: var(--text3); white-space: nowrap; flex-shrink: 0; }
.prod-filter-sep { width: 1px; height: 16px; background: var(--border2); margin: 0 4px; flex-shrink: 0; }
.prod-fchip { font-size: 11px; font-weight: 600; font-family: inherit; padding: 4px 11px; border-radius: 20px; border: 1px solid transparent; background: none; color: var(--text3); cursor: pointer; transition: all .15s; white-space: nowrap; }
.prod-fchip.on { background: var(--card2); border-color: var(--border2); color: var(--text); }
.prod-fchip-count { font-size: 9px; font-weight: 700; background: var(--card2); color: var(--text3); padding: 1px 5px; border-radius: 10px; margin-left: 3px; }
.prod-fchip.on .prod-fchip-count { background: var(--accent-dim); color: var(--accent); }
.prod-view-toggle { display: flex; background: var(--card); border: 1px solid var(--border2); border-radius: var(--r-sm); overflow: hidden; }
.pvt-btn { font-family: inherit; padding: 6px 10px; border: none; background: none; color: var(--text3); cursor: pointer; }
.pvt-btn.on { background: var(--accent-dim); color: var(--accent); }
.prod-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--r2); padding: 16px; cursor: pointer; transition: border-color .15s; }
.prod-card:hover { border-color: var(--border2); }
.prod-card-kode { font-size: 9px; font-weight: 700; color: var(--text3); background: var(--card2); padding: 2px 7px; border-radius: 6px; letter-spacing: .3px; white-space: nowrap; font-family: monospace; }
.prod-badge { font-size: 9px; font-weight: 700; padding: 2px 8px; border-radius: 10px; white-space: nowrap; }
.prod-badge-kat { background: var(--card2); color: var(--text3); }
.prod-badge-shop { background: rgba(34,197,94,.13); color: var(--success-bright); }
.prod-badge-sim { background: rgba(79,163,224,.13); color: #4fa3e0; }
.prod-price-chip { background: var(--card2); border-radius: var(--r-sm); padding: 9px 10px; }
.prod-price-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; color: var(--text3); margin-bottom: 3px; }
.prod-price-val { font-size: 14px; font-weight: 800; letter-spacing: -.3px; }
.prod-margin-bar-wrap { flex: 1; height: 4px; background: var(--card2); border-radius: 2px; overflow: hidden; }
.prod-margin-bar { height: 100%; border-radius: 2px; }
.prod-card-acts { display: flex; gap: 6px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border); }
.prod-card-act { font-family: inherit; font-size: 10px; font-weight: 600; padding: 5px 10px; border-radius: var(--r-sm); border: 1px solid var(--border); background: none; color: var(--text3); cursor: pointer; flex: 1; text-align: center; white-space: nowrap; }
.prod-card-act:hover { background: var(--card2); color: var(--text); }
.prod-card-act-primary { background: var(--accent-dim); border-color: transparent; color: var(--accent); }
.prod-card-act-primary:hover { background: var(--accent); color: #fff; }
.prod-margin-pill { font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 20px; white-space: nowrap; }
.prod-margin-ok { background: rgba(34,197,94,.13); color: var(--success-bright); }
.prod-margin-warn { background: rgba(251,146,60,.13); color: var(--warning); }
.prod-margin-low { background: rgba(248,113,113,.13); color: #f87171; }

@media (max-width: 800px) {
  .prod-summary { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .prod-filter-bar { align-items: stretch; }
  .prod-filter-bar #prod-srch { width: 100% !important; }
}
```

---

## 5. JS — State Vars (ubah yang ada di line ~18587)

**Hapus** state vars lama:
```js
let _prodView = 'grid', _prodQ = '';
```

**Ganti dengan:**
```js
let _prodView = 'grid', _prodQ = '', _prodKat = '';
```

---

## 6. JS — Replace `setProdView()` (lines 18589–18602)

**Hapus** fungsi `setProdView()` lama.

**Ganti dengan:**
```js
function setProdView(v) {
  _prodView = v;
  document.getElementById('pvt-grid')?.classList.toggle('on', v === 'grid');
  document.getElementById('pvt-list')?.classList.toggle('on', v === 'list');
  rProd();
}
function setProdKat(btn, kat) {
  _prodKat = kat;
  document.querySelectorAll('.prod-fchip').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  rProd();
}
```

---

## 7. JS — Replace `rProd()` (lines 18604–18681)

**Hapus** seluruh fungsi `rProd()` lama.

**Ganti dengan:**

```js
function rProdSummary() {
  const el = document.getElementById('prod-summary');
  if (!el) return;
  const total = PRODUCTS.length;
  const shopCount = PRODUCTS.filter(p => p.shop_enabled).length;
  const simCount = PRODUCTS.filter(p => p.public_enabled).length;
  const margins = PRODUCTS.filter(p => p.hpp > 0 && p.harga_jual > p.hpp)
    .map(p => (p.harga_jual - p.hpp) / p.harga_jual * 100);
  const avgMargin = margins.length ? (margins.reduce((a,b)=>a+b,0)/margins.length).toFixed(0) : 0;
  const kats = [...new Set(PRODUCTS.map(p => p.kategori).filter(Boolean))];
  el.innerHTML = `
    <div class="prod-sum-chip">
      <div class="prod-sum-label">Total Produk</div>
      <div class="prod-sum-val">${total}</div>
      <div class="prod-sum-sub">di katalog</div>
    </div>
    <div class="prod-sum-chip">
      <div class="prod-sum-label">Aktif di Shop</div>
      <div class="prod-sum-val" style="color:var(--success-bright)">${shopCount}</div>
      <div class="prod-sum-sub">tampil di shop</div>
    </div>
    <div class="prod-sum-chip">
      <div class="prod-sum-label">Avg Margin</div>
      <div class="prod-sum-val" style="color:var(--info)">${avgMargin}%</div>
      <div class="prod-sum-sub">dari seluruh produk</div>
    </div>
    <div class="prod-sum-chip">
      <div class="prod-sum-label">Kategori</div>
      <div class="prod-sum-val">${kats.length}</div>
      <div class="prod-sum-sub">jenis produk</div>
    </div>`;
}

function rProdFilterChips() {
  const el = document.getElementById('prod-kat-chips');
  if (!el) return;
  const kats = [...new Set(PRODUCTS.map(p => p.kategori).filter(Boolean))].sort();
  const allCount = PRODUCTS.length;
  let html = `<button class="prod-fchip${_prodKat === '' ? ' on' : ''}" onclick="setProdKat(this,'')">Semua<span class="prod-fchip-count">${allCount}</span></button>`;
  kats.forEach(k => {
    const cnt = PRODUCTS.filter(p => p.kategori === k).length;
    html += `<button class="prod-fchip${_prodKat === k ? ' on' : ''}" onclick="setProdKat(this,${JSON.stringify(k)})">${esc(k)}<span class="prod-fchip-count">${cnt}</span></button>`;
  });
  el.innerHTML = html;
}

function rProd() {
  rProdSummary();
  rProdFilterChips();
  const cont = document.getElementById('prod-cont');
  if (!cont) return;
  const q = (_prodQ || '').toLowerCase().trim();
  let list = _prodKat ? PRODUCTS.filter(p => p.kategori === _prodKat) : [...PRODUCTS];
  if (q) list = list.filter(p =>
    (p.nama && p.nama.toLowerCase().includes(q)) ||
    (p.kode_produk && p.kode_produk.toLowerCase().includes(q))
  );
  if (!list.length) {
    cont.innerHTML = q || _prodKat
      ? `<div class="empty"><p style="font-size:12px">Tidak ada produk yang cocok.</p></div>`
      : '<div class="empty"><p style="font-size:12px">Belum ada produk. Hitung di Calculator lalu klik "→ Produk".</p></div>';
    return;
  }
  if (_prodView === 'list') {
    cont.innerHTML = `<div class="card stagger">
      <div style="padding:9px 16px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);display:flex;justify-content:space-between">
        <span>${list.length} produk</span>
        <span style="color:var(--success-bright);font-weight:700">${_prodAvgMarginStr(list)}</span>
      </div>
      <div class="tw"><table>
        <thead><tr>
          <th style="width:32px">#</th>
          <th>Nama Produk</th>
          <th>Kode</th>
          <th>Kategori</th>
          <th>Dimensi</th>
          <th class="tdr">HPP</th>
          <th class="tdr">Harga Jual</th>
          <th style="text-align:center">Margin</th>
          <th style="text-align:center">Status</th>
          <th style="width:20px"></th>
        </tr></thead>
        <tbody>${list.map((p,i) => {
          const dim = p.lebar && p.tinggi ? `${p.lebar}×${p.tinggi} m` : '—';
          const margin = p.hpp > 0 && p.harga_jual > p.hpp
            ? ((p.harga_jual - p.hpp) / p.harga_jual * 100)
            : null;
          const mpill = margin !== null
            ? `<span class="prod-margin-pill ${margin >= 30 ? 'prod-margin-ok' : margin >= 20 ? 'prod-margin-warn' : 'prod-margin-low'}">${margin.toFixed(0)}%</span>`
            : '<span style="color:var(--text3)">—</span>';
          const badges = [
            p.shop_enabled ? '<span class="prod-badge prod-badge-shop">Shop</span>' : '',
            p.public_enabled ? '<span class="prod-badge prod-badge-sim">Simulator</span>' : ''
          ].filter(Boolean).join(' ') || '—';
          return `<tr style="cursor:pointer" onclick="openProdDetail('${p.id}')">
            <td style="font-size:10px;color:var(--text3);text-align:center">${i+1}</td>
            <td class="tdn">${esc(p.nama)}</td>
            <td style="font-size:11px;color:var(--text3);font-family:monospace">${p.kode_produk ? esc(p.kode_produk) : '—'}</td>
            <td>${p.kategori ? `<span class="prod-badge prod-badge-kat">${esc(p.kategori)}</span>` : '<span style="color:var(--text3)">—</span>'}</td>
            <td style="font-size:11px;color:var(--text3)">${dim}</td>
            <td class="tdr">${idrN(p.hpp)}</td>
            <td class="tdr" style="color:var(--accent2);font-weight:600">${idrN(p.harga_jual)}</td>
            <td style="text-align:center">${mpill}</td>
            <td style="text-align:center">${badges}</td>
            <td><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="color:var(--text3)"><polyline points="9 18 15 12 9 6"/></svg></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
    </div>`;
  } else {
    cont.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${list.map(p => {
      const dim = p.lebar && p.tinggi ? `${p.lebar}×${p.tinggi} m` : '—';
      const bhn = (p.items || []).length;
      const margin = p.hpp > 0 && p.harga_jual > p.hpp
        ? ((p.harga_jual - p.hpp) / p.harga_jual * 100)
        : null;
      const mcolor = margin === null ? 'var(--text3)' : margin >= 30 ? 'var(--success-bright)' : margin >= 20 ? 'var(--warning)' : '#f87171';
      const mbarcolor = margin === null ? 'var(--card2)' : margin >= 30 ? 'var(--success-bright)' : margin >= 20 ? 'var(--warning)' : '#f87171';
      const mbarpct = margin !== null ? Math.min(margin, 60) / 60 * 100 : 0;
      const shopBadge = p.shop_enabled ? '<span class="prod-badge prod-badge-shop">Shop</span>' : '';
      const simBadge = p.public_enabled ? '<span class="prod-badge prod-badge-sim">Simulator</span>' : '';
      const katBadge = p.kategori ? `<span class="prod-badge prod-badge-kat">${esc(p.kategori)}</span>` : '';
      return `<div class="prod-card" onclick="openProdDetail('${p.id}')">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:10px">
          <div style="font-size:13px;font-weight:700;line-height:1.4;flex:1">${esc(p.nama)}</div>
          ${p.kode_produk ? `<span class="prod-card-kode">${esc(p.kode_produk)}</span>` : ''}
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
          ${katBadge}${shopBadge}${simBadge}
          <span style="font-size:9px;color:var(--text3)">${dim} · ${bhn} bahan</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
          <div class="prod-price-chip">
            <div class="prod-price-label">HPP</div>
            <div class="prod-price-val">${idr(p.hpp)}</div>
          </div>
          <div class="prod-price-chip">
            <div class="prod-price-label">Harga Jual</div>
            <div class="prod-price-val" style="color:var(--accent2)">${idr(p.harga_jual)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:10px;color:var(--text3);flex-shrink:0">Margin</span>
          <div class="prod-margin-bar-wrap"><div class="prod-margin-bar" style="width:${mbarpct.toFixed(0)}%;background:${mbarcolor}"></div></div>
          <span style="font-size:11px;font-weight:700;color:${mcolor};flex-shrink:0;min-width:34px;text-align:right">${margin !== null ? margin.toFixed(0)+'%' : '—'}</span>
        </div>
        <div class="prod-card-acts" onclick="event.stopPropagation()">
          <button class="prod-card-act" onclick="dupeProd('${p.id}')">Duplikat</button>
          <button class="prod-card-act prod-card-act-primary" onclick="openProdDetail('${p.id}')">Detail</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  }
}

function _prodAvgMarginStr(list) {
  const margins = list.filter(p => p.hpp > 0 && p.harga_jual > p.hpp)
    .map(p => (p.harga_jual - p.hpp) / p.harga_jual * 100);
  if (!margins.length) return '';
  const avg = (margins.reduce((a,b)=>a+b,0)/margins.length).toFixed(0);
  return `Avg margin ${avg}%`;
}
```

---

## 8. JS — Add `exportProdExcel()` + `dupeProd()` (insert setelah `rProd()` block)

```js
async function exportProdExcel() {
  if (!PRODUCTS.length) { toast('Tidak ada produk', 'error'); return; }
  const rows = PRODUCTS.map(p => {
    const margin = p.hpp > 0 && p.harga_jual > p.hpp
      ? ((p.harga_jual - p.hpp) / p.harga_jual * 100).toFixed(1) + '%'
      : '—';
    return {
      'Nama Produk': p.nama || '',
      'Kode': p.kode_produk || '',
      'Kategori': p.kategori || '',
      'Dimensi': p.lebar && p.tinggi ? `${p.lebar}×${p.tinggi} m` : '—',
      'HPP': p.hpp || 0,
      'Harga Jual': p.harga_jual || 0,
      'Margin': margin,
      'Shop': p.shop_enabled ? 'Ya' : 'Tidak',
      'Simulator': p.public_enabled ? 'Ya' : 'Tidak',
      'Jumlah Bahan': (p.items || []).length,
    };
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produk');
  XLSX.writeFile(wb, `lacos-produk-${new Date().toISOString().slice(0,10)}.xlsx`);
}

async function dupeProd(id) {
  const p = PRODUCTS.find(x => x.id === id);
  if (!p) return;
  const copy = {
    nama: p.nama + ' (Duplikat)',
    kategori: p.kategori,
    kode_produk: null,
    lebar: p.lebar,
    tinggi: p.tinggi,
    hpp: p.hpp,
    harga_jual: p.harga_jual,
    jumlah_pcs: p.jumlah_pcs,
    pricing_model: p.pricing_model,
    items: p.items,
    shop_enabled: false,
    public_enabled: false,
  };
  try {
    const s = await api('POST', '/products', copy);
    PRODUCTS.unshift(s);
    rProd();
    toast('Produk diduplikat');
    setTimeout(() => openProdDetail(s.id), 100);
  } catch { toast('Gagal duplikat produk', 'error'); }
}
```

---

## 9. JS — Update `_renderProdEdit()` (~line 19393)

Tambah field `kode_produk` setelah field `kategori` (setelah baris `prod-edit-kategori`):

**Cari:**
```js
<div class="fld" style="margin-bottom:14px"><label>Kategori</label><input class="inp" id="prod-edit-kategori" value="${esc(p.kategori || '')}" placeholder="Contoh: Neonbox, Vandel, Gantungan Kunci..."></div>
```

**Sisipkan setelahnya:**
```js
<div class="fld" style="margin-bottom:14px"><label>Kode Produk (SKU)</label><input class="inp" id="prod-edit-kode" value="${esc(p.kode_produk || '')}" placeholder="Contoh: NB-001, HT-SS-001..."></div>
```

---

## 10. JS — Update `doUpdateProd()` (~line 19558)

**Cari** dalam `doUpdateProd()`:
```js
const kategori = document.getElementById('prod-edit-kategori')?.value.trim() || null;
const payload = {
  nama,
  kategori,
```

**Ganti dengan:**
```js
const kategori = document.getElementById('prod-edit-kategori')?.value.trim() || null;
const kode_produk = document.getElementById('prod-edit-kode')?.value.trim() || null;
const payload = {
  nama,
  kategori,
  kode_produk,
```

---

## 11. Urutan Implementasi

1. Buat file SQL migration → apply via Supabase dashboard atau CLI
2. Buka `frontend/index.html`:
   a. Replace HTML `#page-produk` (step 3)
   b. Insert CSS block setelah `/* Pengadaan redesign */` (step 4)
   c. Replace state vars (step 5)
   d. Replace `setProdView()` + tambah `setProdKat()` (step 6)
   e. Replace `rProd()` + tambah helper functions (step 7)
   f. Tambah `exportProdExcel()` + `dupeProd()` (step 8)
   g. Update `_renderProdEdit()` (step 9)
   h. Update `doUpdateProd()` (step 10)
3. Test: grid/list view, filter kategori, search by nama+kode, Export Excel, Duplikat, SKU di edit modal
4. Commit (frontend only — no worker deploy needed)

---

## Catatan Penting

- `var(--success-bright)` = variabel green yang dipakai di app (`var(--ok)` adalah alias lama, cek yang aktif)
- `var(--info)` = variabel blue — cek apakah nama ini ada, atau pakai literal `#4fa3e0`
- `idrN()` vs `idr()` — `idrN()` format tanpa "Rp", `idr()` dengan "Rp". Gunakan sesuai context
- `var(--accent)` vs `var(--acc)` — webapp pakai `var(--accent)`, bukan `var(--acc)` (itu mobile)
- Grid `auto-fill minmax(280px,1fr)` sudah ada di produk lama — pertahankan ukuran yang sama
