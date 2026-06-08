# Bahan Baku Page Redesign - Implementation Notes

> Status: DIIMPLEMENTASIKAN LOKAL (2026-06-07)
> Mockup: `design-system/bahan-baku-mockup.html`
> Scope: Frontend only — tidak ada perubahan Worker atau DB

Catatan implementasi:
- `#page-database` memakai summary `.g4` dengan card `Stok Rendah`.
- Search dipindah ke baris filter bersama pills jenis material.
- Kolom `Harga Jual` dihapus dari tabel; data harga jual tetap dipakai di form/kalkulator.
- Badge `LOW`, `Lama`, dan `Tua` digabung ke cell stok.

---

## Ringkasan Perubahan

| Area | Sekarang | Baru |
|---|---|---|
| Summary cards | `.g2` 3 card, max-width 600px | `.g4` 4 card, full width |
| Card ke-4 | — | Stok Rendah (count material di bawah minimum) |
| Filter pills + search | Pills di baris sendiri, search di page header | Pills + search dalam satu baris flex |
| Kolom Harga Jual | Ada (kolom ke-6) | Dihapus |
| Kolom age badge | Kolom terpisah (#9) | Masuk inline ke dalam stok cell |
| Stok cell | Qty + teks "LOW" merah | Qty + unit + tag LOW + tag Lama/Tua stacked |

**Tidak ada perubahan:** Worker, DB, context menu, konversi unit sub-row, sortable columns, `loadAll()`, array `M`.

---

## A. HTML — `#page-database` (lines ~3148–3210)

Ganti seluruh section `<!-- DATABASE -->`:

```html
<!-- DATABASE -->
<div class="page" id="page-database">
  <div class="ph stagger">
    <div>
      <div class="ptitle">Bahan Baku</div>
      <div class="psub">Kelola data material &amp; harga bahan</div>
    </div>
    <button class="btn btn-acc" onclick="openAddMat()">+ Tambah Material</button>
  </div>

  <!-- Summary: g4 (4 card) -->
  <div class="g4 stagger">
    <div class="card csm">
      <div class="clbl">Total Material</div>
      <div class="sv" id="dt-tot">0</div>
      <span class="tag tg" id="dt-tot-sub">aktif</span>
    </div>
    <div class="card csm">
      <div class="clbl">Tanpa Harga</div>
      <div class="sv" id="dt-np" style="color:var(--warning)">0</div>
      <span class="tag" style="background:var(--warning-dim);color:var(--warning)">perlu diisi</span>
    </div>
    <div class="card csm">
      <div class="clbl">Nilai Stok</div>
      <div class="sv" id="dt-nilai" style="font-size:16px;letter-spacing:-.5px">—</div>
      <span class="tag tg">estimasi modal</span>
    </div>
    <div class="card csm">
      <div class="clbl">Stok Rendah</div>
      <div class="sv" id="dt-low" style="color:var(--danger-soft)">0</div>
      <span class="tag" style="background:rgba(248,113,113,.12);color:var(--danger-soft)">di bawah minimum</span>
    </div>
  </div>

  <!-- Pills + search dalam satu baris -->
  <div class="stagger" style="display:flex;align-items:center;gap:8px;margin-bottom:13px;flex-wrap:wrap">
    <div class="pills" id="db-pills" style="margin-bottom:0;flex:1"></div>
    <div style="position:relative;flex-shrink:0">
      <svg style="position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text3);pointer-events:none" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input class="inp" id="db-srch-input" placeholder="Cari nama, jenis, satuan…"
        style="font-size:12px;padding:6px 10px 6px 30px;width:200px;box-sizing:border-box"
        oninput="dbSrch=this.value;rDB()">
    </div>
  </div>

  <!-- Table -->
  <div class="card stagger">
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th style="width:34px">#</th>
            <th class="sortable" onclick="sortDB('n')" id="th-n">
              Nama Bahan <span class="sort-arrow"></span>
            </th>
            <th class="sortable" onclick="sortDB('j')" id="th-j">
              Jenis <span class="sort-arrow"></span>
            </th>
            <th class="sortable" onclick="sortDB('s')" id="th-s">
              Supplier <span class="sort-arrow"></span>
            </th>
            <th class="sortable" style="text-align:right" onclick="sortDB('h')" id="th-h">
              Harga Beli <span class="sort-arrow"></span>
            </th>
            <th>Unit</th>
            <th style="text-align:right">Stok</th>
            <th style="width:28px"></th>
            <th style="width:40px"></th>
          </tr>
        </thead>
        <tbody id="db-tb"></tbody>
      </table>
    </div>
  </div>
</div>
```

**Perubahan vs HTML lama:**
- Header: hapus `<input id="db-srch-input">` dari `.ph` — sekarang ada di baris pills
- Summary: `.g2 max-width:600px` → `.g4`, tambah card ke-4 `#dt-low`
- Pills: pindah ke dalam flex row bersama search input
- Table: hapus `<th>Harga Jual</th>` (kolom ke-6) dan `<th style="width:28px">` (kolom age badge ke-9) — total dari 10 → 9 kolom, termasuk expand dan titik tiga

---

## B. JS — fungsi `rDB()` (lines ~11613–11670)

Ganti seluruh fungsi `rDB()`:

```js
function rDB() {
  // Summary
  const fisik = M.filter(m => m.j !== 'jasa');
  const jasa  = M.filter(m => m.j === 'jasa');
  document.getElementById('dt-tot').textContent = M.length;
  document.getElementById('dt-tot-sub').textContent = fisik.length + ' fisik, ' + jasa.length + ' jasa';
  document.getElementById('dt-np').textContent = M.filter(m => !m.h).length;
  const nilaiStok = fisik.reduce((s, m) => s + (m.sq || 0) * (m.h || 0), 0);
  document.getElementById('dt-nilai').textContent = 'Rp ' + Math.round(nilaiStok).toLocaleString('id-ID');
  document.getElementById('dt-low').textContent = fisik.filter(m => m.sm > 0 && (m.sq || 0) < m.sm).length;

  // Filter + sort
  let list = M.filter(m => {
    const mj = dbF === 'semua' || m.j === dbF;
    const ms = !dbSrch || [m.n, m.j, m.s].some(v => v && v.toLowerCase().includes(dbSrch.toLowerCase()));
    return mj && ms;
  });
  if (dbSortCol) list = [...list].sort((a, b) => {
    const av = getSV(a, dbSortCol), bv = getSV(b, dbSortCol);
    return av < bv ? -dbSortDir : av > bv ? dbSortDir : 0;
  });

  const hasK = m => (m.v1 && m.u1) || (m.v2 && m.u2);

  document.getElementById('db-tb').innerHTML = list.map((m, i) => {
    const idx      = M.indexOf(m);
    const isJasa   = m.j === 'jasa';
    const isLow    = !isJasa && m.sm > 0 && (m.sq || 0) < m.sm;
    const ageBadge = getStockAgeBadge(m);
    const rid      = `dbr-${m.id}`;

    // Expand button (konversi unit)
    const expandBtn = hasK(m)
      ? `<button class="dot-btn" title="Lihat konversi" onclick="toggleDbKonv(this,'${rid}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg></button>`
      : `<span style="width:28px;display:inline-block"></span>`;

    // Konversi sub-row (jika ada)
    const k1 = m.v1 && m.u1 ? `1 ${m.u || 'unit'} = ${m.v1} ${m.u1}` : '';
    const k2 = m.v2 && m.u2 ? `1 ${m.u || 'unit'} = ${m.v2} ${m.u2}` : '';
    const subRow = hasK(m)
      ? `<tr id="${rid}" style="display:none;background:var(--card2)"><td></td><td colspan="5" style="padding:6px 10px 8px;font-size:11px;color:var(--text3)">${[k1, k2].filter(Boolean).map(k => `<span style="margin-right:16px">Konversi: ${k}</span>`).join('')}</td><td colspan="3"></td></tr>`
      : '';

    // Stok cell: qty + unit + tags (LOW + aging) stacked
    let stokCell;
    if (isJasa) {
      stokCell = `<td class="tdr" style="font-size:11px;color:var(--text3)">—</td>`;
    } else {
      const qty    = m.sq != null ? (Number.isInteger(m.sq) ? m.sq : parseFloat(m.sq.toFixed(2))) : 0;
      const qtyStr = m.sq != null ? qty + (m.u ? ' ' + m.u : '') : '—';
      const qtyColor = isLow ? 'var(--danger-soft)' : m.sq === 0 ? 'var(--text3)' : 'var(--text)';
      const tags = [];
      if (isLow)      tags.push(`<span class="tag" style="font-size:9px;padding:1px 6px;background:rgba(248,113,113,.12);color:var(--danger-soft)">LOW</span>`);
      if (ageBadge)   tags.push(ageBadge); // ageBadge sudah return HTML span
      stokCell = `<td class="tdr">
        <div style="display:inline-flex;flex-direction:column;align-items:flex-end;gap:3px">
          <span style="font-weight:700;color:${qtyColor}">${qtyStr}</span>
          ${tags.length ? `<div style="display:flex;gap:3px;justify-content:flex-end">${tags.join('')}</div>` : ''}
        </div>
      </td>`;
    }

    return `<tr>
      <td style="color:var(--text3)">${i + 1}</td>
      <td class="tdn">${esc(m.n)}</td>
      <td><span class="badge ${getBadge(m.j)}">${m.j || '—'}</span></td>
      <td>${m.s ? esc(m.s) : '<span style="color:var(--text3)">—</span>'}</td>
      <td class="tdr">${m.h ? idrN(m.h) : '<span style="color:var(--warning);font-weight:700">?</span>'}</td>
      <td style="color:var(--text3);font-weight:600;font-size:11.5px">${m.u || '—'}</td>
      ${stokCell}
      <td style="text-align:center">${expandBtn}</td>
      <td style="text-align:center"><button class="dot-btn" onclick="openCtx(event,${idx},'mat')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/></svg></button></td>
    </tr>${subRow}`;
  }).join('') || `<tr><td colspan="9"><div class="empty"><p style="font-size:12px">Tidak ada data</p></div></td></tr>`;
}
```

**Perubahan vs kode lama:**
- Summary: tambah `dt-tot-sub` (fisik/jasa breakdown) dan `dt-low` (stok rendah count)
- Stok cell: hapus age badge sebagai return value terpisah — merge langsung ke dalam stok cell
- Hapus kolom `hj` (Harga Jual) dari render row — `jp(m.h)` tidak dipakai lagi di tabel ini
- colspan di sub-row: dari `colspan="6"` → `colspan="5"` (karena satu kolom berkurang)
- `colspan="3"` sisa di akhir sub-row tetap (expand + dots)

---

## C. Fungsi `getStockAgeBadge()` — update return value

Saat ini `getStockAgeBadge()` return HTML `<span>` dengan inline style. Tidak perlu diubah — stok cell baru langsung pakai return value-nya. Tapi pastikan return-nya berupa string HTML yang bisa di-embed, bukan teks biasa.

Verifikasi di line ~11680:
```js
function getStockAgeBadge(material) {
  if (material.j === 'jasa') return '';
  if (material.sq === null || material.sq === 0) return '';
  const ref = material.updated_at || material.created_at;
  if (!ref) return '';
  const daysOld = Math.floor((Date.now() - new Date(ref)) / (1000 * 60 * 60 * 24));
  const highStok = material.sm && material.sq > material.sm * 1.5;
  if (daysOld > 365) {
    return `<span class="tag" style="font-size:9px;padding:1px 6px;background:rgba(239,68,68,.15);color:#ef4444" title="Tidak ada pergerakan stok (${daysOld} hari)">Lama</span>`;
  } else if (daysOld > 180 || highStok) {
    return `<span class="tag" style="font-size:9px;padding:1px 6px;background:var(--warning-dim);color:var(--warning)" title="Perlu perhatian">Tua</span>`;
  }
  return '';
}
```

---

## D. CSS — Tidak ada perubahan

Semua class yang dipakai sudah ada di webapp:
- `.g4`, `.card`, `.csm`, `.clbl`, `.sv`, `.tag`, `.tg` — existing
- `.pills`, `.pill`, `.pill.on` — existing
- `.tw`, `.badge`, `.tdn`, `.tdr`, `.dot-btn` — existing
- Tag LOW/Lama/Tua: pakai inline style (pattern yang sudah ada di kode lama)

**Tidak boleh buat class baru** — konsisten dengan aturan design system.

---

## E. Fungsi lain — tidak perlu diubah

| Fungsi | Status |
|---|---|
| `buildPills()` | Tetap — render jenis pills dari `jenisVals()` |
| `fDB()` | Tetap — set `dbF` + call `rDB()` |
| `sortDB()` | Tetap — set `dbSortCol`/`dbSortDir` + call `rDB()` |
| `toggleDbKonv()` | Tetap — toggle sub-row expand |
| `openCtx()` | Tetap — context menu (Edit, Riwayat Harga, Stok Opname, Riwayat Mutasi, Hapus) |
| `openAddMat()` | Tetap |
| `loadAll()` | Tetap — tidak ada perubahan fetch |

---

## Urutan Implementasi

1. Update HTML `#page-database` — ganti seluruh section
2. Update `rDB()` — ganti seluruh fungsi
3. Update `getStockAgeBadge()` — sesuaikan return HTML (ukuran tag lebih kecil, pakai `.tag` class)
4. Test: load halaman → summary 4 card → pills filter → search → sort → expand konversi → context menu

Tidak perlu deploy Worker. Cukup push ke `main` → CF Pages auto-deploy.

---

## Referensi

- Mockup: `design-system/bahan-baku-mockup.html`
- HTML saat ini: `frontend/index.html` lines ~3148–3210
- JS saat ini: `frontend/index.html` lines ~11613–11670 (`rDB()`), ~11680 (`getStockAgeBadge()`)
- `buildPills()`: line ~11575
- Mobile tidak terpengaruh — endpoint `/materials` tidak berubah
