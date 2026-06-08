---
name: project-tax-antisipasi
description: Implementation plan Tax Module versi antisipasi — data capture PPh 23 Bukti Potong, NPWP customer/supplier, tab Pajak di order detail dan Keuangan. Bukan full Coretax workflow.
metadata:
  type: project
---

# Tax Module (Antisipasi) — Implementation Plan

> Status: SIAP DIKERJAKAN (2026-06-08)
> Tujuan: bukan modul pajak operasional penuh — cukup **capture data pajak** agar tersedia
>   kalau nanti ada orang yang pegang pajak, atau kewajiban pajak muncul.
> Desain penuh (Coretax/PPN/Period Lock) ada di [[project-tax-module]] — defer dulu.

---

## Konteks Bisnis

Lacos adalah CV yang kadang kerja sama instansi pemerintah. Instansi memotong PPh 23 (2%)
dari pembayaran ke Lacos → Lacos terima **Bukti Potong** → dipakai sebagai kredit pajak
di SPT Tahunan Badan. Selain itu, Lacos bisa juga memotong PPh 23 ke vendor jasa yang dibayar.

Saat ini tidak ada orang yang handle pajak → data tidak ter-capture.
Target: sistem menyimpan data cukup lengkap sehingga mudah diaudit kalau dibutuhkan nanti.

---

## Scope (yang DIBANGUN)

1. DB: kolom `npwp` + `pkp_status` di `customers` dan `suppliers`
2. DB: tabel baru `tax_withholding` (log Bukti Potong masuk dan keluar)
3. Worker: 5 routes baru untuk CRUD `tax_withholding`
4. Frontend — Customer edit form: tambah field NPWP + PKP
5. Frontend — Supplier edit form: tambah field NPWP + PKP
6. Frontend — Order detail: tambah tab "Pajak" untuk input Bukti Potong per order
7. Frontend — Keuangan: tambah tab "Pajak" dengan tabel + summary tahunan

## Scope (yang TIDAK DIBANGUN sekarang)

- Coretax integration / XML export
- Period locking + audit trail
- PPN / e-Faktur workflow
- Otomatisasi kalkulasi dari order
- Tax settings (NPWP perusahaan, tarif PPN dll) — lihat [[project-tax-module]]

---

## 1. DB Migrations

### File: `supabase/migrations/YYYYMMDDHHMMSS_add_npwp_to_customers_suppliers.sql`

```sql
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS npwp TEXT,
  ADD COLUMN IF NOT EXISTS pkp_status BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS npwp TEXT,
  ADD COLUMN IF NOT EXISTS pkp_status BOOLEAN NOT NULL DEFAULT FALSE;
```

### File: `supabase/migrations/YYYYMMDDHHMMSS_create_tax_withholding.sql`

```sql
CREATE TABLE IF NOT EXISTS tax_withholding (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- 'masuk'  = Lacos dipotong oleh klien/instansi (Lacos terima Bukti Potong)
  -- 'keluar' = Lacos memotong vendor/individu jasa (Lacos buat Bukti Potong)
  jenis            TEXT NOT NULL CHECK (jenis IN ('masuk', 'keluar')),

  order_id         UUID REFERENCES orders(id) ON DELETE SET NULL,
  purchase_id      UUID REFERENCES purchases(id) ON DELETE SET NULL,

  counterparty_nama  TEXT NOT NULL,   -- nama instansi/vendor
  counterparty_npwp  TEXT,            -- NPWP pihak lain

  nomor_bukti_potong TEXT,
  tanggal            DATE NOT NULL,
  dpp_amount         NUMERIC NOT NULL,   -- Dasar Pengenaan Pajak
  pph_amount         NUMERIC NOT NULL,   -- nominal dipotong (biasanya 2% × DPP)
  tahun_pajak        INTEGER NOT NULL,

  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS: pakai guard di Worker (konsisten dengan pola existing)
ALTER TABLE tax_withholding DISABLE ROW LEVEL SECURITY;
```

---

## 2. Worker — Tambah Routes

### Lokasi: `worker/modules/finance/handler.ts`

Tambah di bawah routes existing, sebelum export/default handler. Route prefix: `/finance/tax`.

```typescript
// ── TAX WITHHOLDING ──────────────────────────────────────────────────────────

// GET /finance/tax?tahun=2026&jenis=masuk
if (path === '/finance/tax' && method === 'GET') {
  const tahun = url.searchParams.get('tahun');
  const jenis = url.searchParams.get('jenis'); // masuk | keluar | null (semua)
  let q = '/tax_withholding?order=tanggal.desc';
  if (tahun) q += `&tahun_pajak=eq.${tahun}`;
  if (jenis) q += `&jenis=eq.${jenis}`;
  const { ok, data } = await sbFetch(env, q);
  if (!ok) return err('Gagal ambil data', 500, origin);
  return ok200(data, origin);
}

// GET /finance/tax/summary?tahun=2026
if (path === '/finance/tax/summary' && method === 'GET') {
  const tahun = url.searchParams.get('tahun') || new Date().getFullYear();
  const { ok, data } = await sbFetch(env,
    `/tax_withholding?tahun_pajak=eq.${tahun}&select=jenis,pph_amount`);
  if (!ok) return err('Gagal ambil summary', 500, origin);
  const masuk  = data.filter((r: any) => r.jenis === 'masuk')
                     .reduce((s: number, r: any) => s + Number(r.pph_amount), 0);
  const keluar = data.filter((r: any) => r.jenis === 'keluar')
                     .reduce((s: number, r: any) => s + Number(r.pph_amount), 0);
  return ok200({ tahun, masuk, keluar, net_kredit: masuk }, origin);
}

// POST /finance/tax
if (path === '/finance/tax' && method === 'POST') {
  const body = await request.json();
  const { jenis, counterparty_nama, tanggal, dpp_amount, pph_amount, tahun_pajak } = body as any;
  if (!jenis || !counterparty_nama || !tanggal || !dpp_amount || !pph_amount || !tahun_pajak)
    return err('Field wajib tidak lengkap', 400, origin);
  const { ok, data } = await sbFetch(env, '/tax_withholding',
    { method: 'POST', body: JSON.stringify(body) });
  if (!ok) return err('Gagal simpan', 500, origin);
  return ok200(data[0], origin);
}

// PUT /finance/tax/:id
if (path.startsWith('/finance/tax/') && method === 'PUT') {
  const id = path.split('/finance/tax/')[1];
  const body = await request.json();
  const { ok, data } = await sbFetch(env, `/tax_withholding?id=eq.${id}`,
    { method: 'PATCH', body: JSON.stringify(body) });
  if (!ok) return err('Gagal update', 500, origin);
  return ok200(data[0], origin);
}

// DELETE /finance/tax/:id
if (path.startsWith('/finance/tax/') && method === 'DELETE') {
  const id = path.split('/finance/tax/')[1];
  const { ok } = await sbFetch(env, `/tax_withholding?id=eq.${id}`, { method: 'DELETE' });
  if (!ok) return err('Gagal hapus', 500, origin);
  return ok200({ deleted: true }, origin);
}
```

Tambah routing di `worker/index.js` — di blok `/finance/...`:
```javascript
if (path.startsWith('/finance/tax')) return handleFinance(request, env, origin, path, method, url);
```

---

## 3. Frontend — Customer Edit Form

Cari modal edit customer (grep: `openEditCust\|openEditCustomer\|mo-edit-cust`).
Tambah dua field di bawah field `Alamat`:

```html
<div class="fld">
  <label>NPWP</label>
  <input class="inp" id="cust-npwp" type="text" placeholder="00.000.000.0-000.000">
</div>
<div class="fld" style="display:flex;align-items:center;gap:10px">
  <label>PKP</label>
  <input type="checkbox" id="cust-pkp" style="width:16px;height:16px">
  <span style="font-size:11px;color:var(--text3)">Pengusaha Kena Pajak</span>
</div>
```

Di fungsi save customer, tambah ke body:
```javascript
npwp: document.getElementById('cust-npwp')?.value || null,
pkp_status: document.getElementById('cust-pkp')?.checked || false,
```

Di fungsi buka modal edit, populate field:
```javascript
document.getElementById('cust-npwp').value = cust.npwp || '';
document.getElementById('cust-pkp').checked = !!cust.pkp_status;
```

---

## 4. Frontend — Supplier Edit Form

Sama persis seperti Customer. Grep: `openEditSup\|openAddSup\|mo-edit-sup`.
Field ID: `sup-npwp`, `sup-pkp`.

---

## 5. Frontend — Order Detail Tab "Pajak"

### Temukan tab bar order detail

Grep: `data-dtab\|switchOrdDetailTab\|ord-detail-tab` untuk menemukan baris tab bar.
Tambah satu tab baru di akhir:

```html
<button class="ord-tab" data-dtab="pajak" onclick="switchOrdDetailTab('pajak',this)">Pajak</button>
```

### Tambah panel tab pajak

Di bawah panel tab terakhir (sebelum penutup modal), tambah:

```html
<div id="ord-tab-pajak" style="display:none;padding:14px">
  <div id="ord-tax-list" style="margin-bottom:12px"></div>
  <button class="btn btn-ghost btn-sm" onclick="openAddTaxEntry(_curOrdId)">+ Catat Bukti Potong</button>
</div>
```

### Fungsi render tab Pajak

```javascript
async function rOrdTaxTab(orderId) {
  const el = document.getElementById('ord-tax-list');
  if (!el) return;
  el.innerHTML = '<div style="color:var(--text3);font-size:12px">Memuat…</div>';
  try {
    const data = await api('GET', `/finance/tax?order_id=${orderId}`);
    // Catatan: filter by order_id perlu ditambah ke worker GET route (opsional)
    // Alternatif: load semua lalu filter client-side
    if (!data.length) {
      el.innerHTML = '<div class="mini-empty">Belum ada Bukti Potong untuk order ini</div>';
      return;
    }
    el.innerHTML = data.map(r => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
        <div>
          <div style="font-size:12px;font-weight:600">${esc(r.counterparty_nama)}</div>
          <div style="font-size:10px;color:var(--text3)">${r.nomor_bukti_potong || '—'} · ${r.tanggal}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:700;color:var(--orange)">- ${idrK(r.pph_amount)}</div>
          <div style="font-size:10px;color:var(--text3)">DPP ${idrK(r.dpp_amount)}</div>
        </div>
      </div>
    `).join('');
  } catch { el.innerHTML = '<div style="color:var(--err);font-size:12px">Gagal memuat</div>'; }
}
```

### Filter order_id di Worker GET route

Tambah ke GET `/finance/tax`:
```typescript
const orderId = url.searchParams.get('order_id');
if (orderId) q += `&order_id=eq.${orderId}`;
```

### Modal input Bukti Potong

```html
<!-- Modal: Catat Bukti Potong -->
<div class="modal-overlay" id="mo-tax-entry" style="display:none">
  <div class="modal-card" style="max-width:420px">
    <div class="modal-header">
      <div class="modal-title">Catat Bukti Potong PPh 23</div>
      <button class="modal-close" onclick="cModal('mo-tax-entry')">×</button>
    </div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:12px">
      <div class="fld">
        <label>Jenis</label>
        <select class="inp" id="tax-jenis">
          <option value="masuk">Masuk — dipotong oleh klien/instansi</option>
          <option value="keluar">Keluar — Lacos memotong vendor jasa</option>
        </select>
      </div>
      <div class="fld">
        <label>Nama Pihak Lain</label>
        <input class="inp" id="tax-counterparty" type="text" placeholder="Nama instansi atau vendor">
      </div>
      <div class="fld">
        <label>NPWP Pihak Lain</label>
        <input class="inp" id="tax-npwp" type="text" placeholder="Opsional">
      </div>
      <div class="fld">
        <label>Nomor Bukti Potong</label>
        <input class="inp" id="tax-nobp" type="text" placeholder="Opsional">
      </div>
      <div class="fld">
        <label>Tanggal</label>
        <input class="inp" id="tax-tanggal" type="date">
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div class="fld">
          <label>DPP (Dasar Pengenaan Pajak)</label>
          <input class="inp" id="tax-dpp" type="number" placeholder="0" oninput="autoTaxCalc()">
        </div>
        <div class="fld">
          <label>PPh 23 Dipotong</label>
          <input class="inp" id="tax-pph" type="number" placeholder="0">
        </div>
      </div>
      <div class="fld">
        <label>Catatan</label>
        <input class="inp" id="tax-notes" type="text" placeholder="Opsional">
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" onclick="cModal('mo-tax-entry')">Batal</button>
      <button class="btn btn-acc" onclick="saveTaxEntry()">Simpan</button>
    </div>
  </div>
</div>
```

### Fungsi JS modal Bukti Potong

```javascript
let _taxEntryOrderId = null;

function openAddTaxEntry(orderId) {
  _taxEntryOrderId = orderId;
  document.getElementById('tax-tanggal').value = new Date().toISOString().slice(0, 10);
  document.getElementById('tax-jenis').value = 'masuk';
  document.getElementById('tax-dpp').value = '';
  document.getElementById('tax-pph').value = '';
  document.getElementById('tax-counterparty').value = '';
  document.getElementById('tax-npwp').value = '';
  document.getElementById('tax-nobp').value = '';
  document.getElementById('tax-notes').value = '';
  oModal('mo-tax-entry');
}

function autoTaxCalc() {
  const dpp = parseFloat(document.getElementById('tax-dpp').value) || 0;
  document.getElementById('tax-pph').value = Math.round(dpp * 0.02);
}

async function saveTaxEntry() {
  const body = {
    jenis: document.getElementById('tax-jenis').value,
    counterparty_nama: document.getElementById('tax-counterparty').value.trim(),
    counterparty_npwp: document.getElementById('tax-npwp').value.trim() || null,
    nomor_bukti_potong: document.getElementById('tax-nobp').value.trim() || null,
    tanggal: document.getElementById('tax-tanggal').value,
    dpp_amount: parseFloat(document.getElementById('tax-dpp').value) || 0,
    pph_amount: parseFloat(document.getElementById('tax-pph').value) || 0,
    tahun_pajak: parseInt(document.getElementById('tax-tanggal').value.slice(0, 4)),
    notes: document.getElementById('tax-notes').value.trim() || null,
    order_id: _taxEntryOrderId || null,
  };
  if (!body.counterparty_nama) return alert('Nama pihak lain wajib diisi');
  if (!body.tanggal) return alert('Tanggal wajib diisi');
  if (!body.dpp_amount || !body.pph_amount) return alert('DPP dan PPh wajib diisi');
  try {
    await api('POST', '/finance/tax', body);
    cModal('mo-tax-entry');
    if (_taxEntryOrderId) rOrdTaxTab(_taxEntryOrderId);
  } catch { alert('Gagal menyimpan'); }
}
```

---

## 6. Frontend — Tab "Pajak" di Keuangan

> Catatan: Implementasikan **setelah** Keuangan redesign selesai (lihat [[project-keuangan-redesign]]).
> Tab Pajak adalah tab ke-4 di `.keu-nav`, di sebelah kanan Laporan.

### Tambah tab di `.keu-nav`

```html
<!-- Setelah tab Laporan, sebelum .keu-nav-spacer -->
<div class="keu-nav-sep"></div>
<button class="keu-tab" data-view="pajak" onclick="switchKeuTab('pajak',this)">Pajak</button>
```

### Tambah contextual action di nav

```html
<div class="keu-nav-actions" id="nav-act-pajak" style="display:none">
  <button class="btn btn-ghost" style="font-size:11px;padding:6px 12px" onclick="openAddTaxEntry(null)">+ Bukti Potong</button>
</div>
```

### Tambah view panel

```html
<!-- VIEW: Pajak (setelah #view-laporan) -->
<div id="view-pajak" style="display:none">
  <!-- Summary strip -->
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:12px" id="tax-summary-strip"></div>

  <!-- Filter bar -->
  <div class="keu-filter-bar">
    <span class="keu-filter-label">Tahun Pajak</span>
    <select class="sel-inp" id="tax-filter-tahun" onchange="rTaxPage()">
      <!-- diisi dinamis -->
    </select>
    <div class="keu-filter-sep"></div>
    <span class="keu-filter-label">Jenis</span>
    <button class="keu-fchip on" data-mode="semua" onclick="setTaxJenis(this)">Semua</button>
    <button class="keu-fchip" data-mode="masuk" onclick="setTaxJenis(this)">Masuk</button>
    <button class="keu-fchip" data-mode="keluar" onclick="setTaxJenis(this)">Keluar</button>
  </div>

  <!-- Tabel -->
  <div class="card stagger" id="tax-table-wrap"></div>
</div>
```

### Fungsi render tab Pajak

```javascript
let _taxJenis = 'semua';

function setTaxJenis(btn) {
  document.querySelectorAll('#view-pajak .keu-fchip').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  _taxJenis = btn.dataset.mode;
  rTaxPage();
}

async function rTaxPage() {
  const tahun = document.getElementById('tax-filter-tahun')?.value || new Date().getFullYear();
  const jenis = _taxJenis === 'semua' ? '' : _taxJenis;
  const wrap = document.getElementById('tax-table-wrap');
  if (!wrap) return;
  wrap.innerHTML = '<div style="padding:32px;text-align:center;color:var(--text3)">Memuat…</div>';
  try {
    const [rows, summary] = await Promise.all([
      api('GET', `/finance/tax?tahun=${tahun}${jenis ? '&jenis=' + jenis : ''}`),
      api('GET', `/finance/tax/summary?tahun=${tahun}`)
    ]);

    // Summary strip
    const strip = document.getElementById('tax-summary-strip');
    if (strip) strip.innerHTML = `
      <div class="keu-chip">
        <div class="keu-chip-label">Kredit Pajak ${tahun}</div>
        <div class="keu-chip-val" style="color:var(--green)">${idrK(summary.masuk)}</div>
        <div class="keu-chip-sub">PPh 23 dipotong klien</div>
      </div>
      <div class="keu-chip">
        <div class="keu-chip-label">PPh 23 Dipotong Keluar</div>
        <div class="keu-chip-val" style="color:var(--orange)">${idrK(summary.keluar)}</div>
        <div class="keu-chip-sub">ke vendor/individu</div>
      </div>
      <div class="keu-chip">
        <div class="keu-chip-label">Jumlah Bukti Potong</div>
        <div class="keu-chip-val">${rows.length}</div>
        <div class="keu-chip-sub">total records ${tahun}</div>
      </div>
    `;

    if (!rows.length) {
      wrap.innerHTML = '<div class="mini-empty" style="padding:32px">Belum ada data Bukti Potong</div>';
      return;
    }

    wrap.innerHTML = `
      <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse">
          <thead>
            <tr>
              <th style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);padding:9px 12px;text-align:left;border-bottom:1px solid var(--border)">Tanggal</th>
              <th style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);padding:9px 12px;text-align:left;border-bottom:1px solid var(--border)">Jenis</th>
              <th style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);padding:9px 12px;text-align:left;border-bottom:1px solid var(--border)">Pihak Lain</th>
              <th style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);padding:9px 12px;text-align:left;border-bottom:1px solid var(--border)">No. Bukti Potong</th>
              <th style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);padding:9px 12px;text-align:right;border-bottom:1px solid var(--border)">DPP</th>
              <th style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text3);padding:9px 12px;text-align:right;border-bottom:1px solid var(--border)">PPh 23</th>
              <th style="width:28px;border-bottom:1px solid var(--border)"></th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td style="padding:10px 12px;font-size:11px;color:var(--text3)">${r.tanggal}</td>
                <td style="padding:10px 12px">
                  <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px;
                    background:${r.jenis==='masuk'?'var(--success-dim)':'var(--warning-dim)'};
                    color:${r.jenis==='masuk'?'var(--green)':'var(--orange)'}">
                    ${r.jenis === 'masuk' ? 'Masuk' : 'Keluar'}
                  </span>
                </td>
                <td style="padding:10px 12px">
                  <div style="font-size:12px;font-weight:600">${esc(r.counterparty_nama)}</div>
                  ${r.counterparty_npwp ? `<div style="font-size:10px;color:var(--text3)">${r.counterparty_npwp}</div>` : ''}
                </td>
                <td style="padding:10px 12px;font-size:11px;color:var(--text2)">${r.nomor_bukti_potong || '—'}</td>
                <td style="padding:10px 12px;font-size:12px;text-align:right">${idrK(r.dpp_amount)}</td>
                <td style="padding:10px 12px;font-size:12px;font-weight:700;text-align:right;
                  color:${r.jenis==='masuk'?'var(--green)':'var(--orange)'}">
                  ${r.jenis==='masuk'?'+':'-'} ${idrK(r.pph_amount)}
                </td>
                <td style="padding:10px 12px;text-align:center">
                  <button onclick="deleteTaxEntry('${r.id}')"
                    style="background:none;border:none;color:var(--text3);cursor:pointer;padding:3px;border-radius:4px;font-size:11px">×</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch { wrap.innerHTML = '<div style="padding:32px;color:var(--err);font-size:12px">Gagal memuat data pajak</div>'; }
}

async function deleteTaxEntry(id) {
  if (!confirm('Hapus catatan ini?')) return;
  await api('DELETE', `/finance/tax/${id}`);
  rTaxPage();
}
```

### Update `switchKeuTab()` untuk handle view pajak

Di fungsi `switchKeuTab` (setelah Keuangan redesign selesai), tambah:

```javascript
document.getElementById('view-pajak').style.display = tab === 'pajak' ? '' : 'none';
document.getElementById('nav-act-pajak').style.display = tab === 'pajak' ? '' : 'none';

if (tab === 'pajak') {
  // Populate tahun selector
  const sel = document.getElementById('tax-filter-tahun');
  if (sel && !sel.options.length) {
    const now = new Date().getFullYear();
    for (let y = now; y >= now - 4; y--) {
      const opt = document.createElement('option');
      opt.value = y; opt.textContent = y;
      sel.appendChild(opt);
    }
  }
  rTaxPage();
}
```

---

## 7. Urutan Implementasi

1. Run DB migrations (2 file SQL)
2. Update Worker routes (`finance/handler.ts` + routing di `index.js`)
3. Deploy worker: `cd worker && npm install && wrangler deploy`
4. Frontend — Customer form: tambah NPWP + PKP fields
5. Frontend — Supplier form: tambah NPWP + PKP fields
6. Frontend — Order detail: tambah tab Pajak + modal input
7. Frontend — Keuangan tab Pajak (setelah Keuangan redesign selesai)
8. Commit + push → CF auto-deploy

---

## 8. Mobile Impact Check

Tidak ada perubahan endpoint existing — hanya tambah endpoint baru `/finance/tax`.
Mobile app tidak pakai endpoint ini → **tidak ada dampak ke mobile**.
