(function attachStockCountModule(globalScope) {
  // STOK OPNAME — dasar HPP bahan metode periodik (docs/HPP_PERIODIK_PLAN.md)
  // ══════════════════════════════════════════════════════════════════════
  // Gudang menghitung bahan utama di akhir bulan (dipakai di HP), Keuangan
  // memposting. Selisih saldo persediaan di buku dengan nilai hitung fisik
  // menjadi HPP bahan bulan itu — dihitung dan dijurnal oleh Worker/DB, halaman
  // ini hanya menampilkan pratinjaunya.

  const LAWAN_TRANSISI = [
    { kode: '3-3001', label: '3-3001 Laba Ditahan — stok lama yang belum pernah dicatat' },
    { kode: '5-1001', label: '5-1001 HPP Penjualan — dibebankan ke bulan ini' },
  ];

  const st = {
    view: 'list',          // 'list' | 'count' | 'materials'
    list: [],
    metode: null,
    formOpen: false,
    detail: null,
    blind: true,
    rasio: null,
    mats: [],
    matPilih: new Set(),
    matAwal: new Set(),
    refreshTimer: null,
  };

  const root = () => document.getElementById('opn-root');
  const bisa = (perm) => typeof hasPermission === 'function' && hasPermission(perm);
  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const qtyFmt = (v) => (v === null || v === undefined ? '—'
    : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 3 }));
  const tgl = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`)
    .toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

  function akhirBulanIni() {
    const d = new Date();
    const akhir = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return `${akhir.getFullYear()}-${String(akhir.getMonth() + 1).padStart(2, '0')}-${String(akhir.getDate()).padStart(2, '0')}`;
  }

  function statusBadge(s) {
    if (s === 'posted') return '<span class="badge ba">Diposting</span>';
    if (s === 'void') return '<span class="badge bb">Dibatalkan</span>';
    return '<span class="badge bp">Draft</span>';
  }

  function render() {
    const el = root();
    if (!el) return;
    if (st.view === 'count') el.innerHTML = rCount();
    else if (st.view === 'materials') el.innerHTML = rMaterials();
    else el.innerHTML = rList();
  }

  // ── Daftar ────────────────────────────────────────────────────────────────
  async function initOpname() {
    st.view = 'list';
    await loadList();
  }

  async function loadList() {
    const el = root();
    if (el && !st.list.length) el.innerHTML = '<div class="opn-empty">Memuat opname…</div>';
    try {
      const res = await api('GET', '/stock-counts');
      st.list = Array.isArray(res?.opname) ? res.opname : [];
      st.metode = res?.metode || null;
    } catch {
      st.list = [];
    }
    if (st.view === 'list') render();
    if (bisa('keuangan:see_laba')) loadRasio();
  }

  function hariBerikut(d) {
    const t = new Date(`${String(d).slice(0, 10)}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    return t.toISOString().slice(0, 10);
  }

  // Saklar metode tinggal di sini, bukan di Pengaturan: syaratnya (opname
  // terposting sebagai saldo awal persediaan) ada di halaman ini.
  function rSaklar() {
    if (!bisa('settings:manage')) return '';
    // Metode beban dipasang lewat database bersama saldo awal tanpa persediaan (Worker menolak PUT).
    if (st.metode?.method === 'beban') return '';
    if (st.metode?.method === 'periodic') {
      return '<button class="btn btn-ghost btn-sm" onclick="opnSetMetode(\'perpetual\')">Kembali ke perpetual</button>';
    }
    const terakhir = st.list.filter(c => c.status === 'posted').map(c => String(c.period_end)).sort().pop();
    if (!terakhir) return '<span class="opn-metode-hint">Untuk beralih ke metode periodik, posting opname pertama (transisi) dulu — hitungan itu menjadi saldo awal persediaan.</span>';
    const since = hariBerikut(terakhir);
    return `<button class="btn btn-acc btn-sm" onclick="opnSetMetode('periodic', '${since}')">Mulai metode periodik sejak ${tgl(since)}</button>`;
  }

  function rMetode() {
    const m = st.metode;
    if (m?.method === 'beban') {
      return `<div class="opn-metode is-periodik"><span class="opn-metode-label">Metode HPP bahan</span>
        <b>Bahan dibebankan saat dibeli sejak ${tgl(m.since)}</b><span>Pembelian bahan langsung jadi beban (5-1002); HPP tidak dijurnal per order dan persediaan tidak dicatat di buku. Opname hanya untuk mencocokkan jumlah stok — tidak diposting.</span></div>`;
    }
    if (m?.method === 'periodic') {
      return `<div class="opn-metode is-periodik"><span class="opn-metode-label">Metode HPP bahan</span>
        <b>Periodik sejak ${tgl(m.since)}</b><span>HPP bahan dijurnal dari opname ini, bukan per order.</span>${rSaklar()}</div>`;
    }
    return `<div class="opn-metode"><span class="opn-metode-label">Metode HPP bahan</span>
      <b>Perpetual — HPP dijurnal per order dari resep</b>
      <span>Opname tetap bisa dijalankan; selisihnya menyesuaikan persediaan.</span>${rSaklar()}</div>`;
  }

  function opnSetMetode(method, since) {
    const pesan = method === 'periodic'
      ? `Mulai ${tgl(since)}, order selesai tidak lagi menjurnal HPP dari resep. HPP bahan dijurnal sebulan sekali dari opname. Pastikan akuntan sudah setuju.`
      : 'Order selesai kembali menjurnal HPP dari resep. Jurnal opname yang sudah diposting tetap berlaku.';
    showConfirm(method === 'periodic' ? 'Mulai metode periodik?' : 'Kembali ke perpetual?', pesan, async () => {
      try {
        const r = await api('PUT', '/finance/settings/hpp', method === 'periodic' ? { method, since } : { method });
        st.metode = { method: r.method, since: r.since };
        toast(method === 'periodic' ? `Metode periodik berlaku sejak ${tgl(since)}` : 'Kembali ke metode perpetual');
        render();
      } catch { /* api() sudah menampilkan pesannya */ }
    }, method === 'periodic' ? 'Mulai' : 'Kembali');
  }

  async function loadRasio() {
    const sampai = new Date();
    const dari = new Date(sampai.getFullYear(), sampai.getMonth() - 5, 1);
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    try {
      const r = await api('GET', `/finance/material-ratio?from=${iso(dari)}&to=${iso(sampai)}`);
      st.rasio = Array.isArray(r?.bulan) ? r.bulan : [];
    } catch {
      st.rasio = null;
    }
    const el = document.getElementById('opn-rasio');
    if (el) el.outerHTML = rRasio();
  }

  function rRasio() {
    if (!bisa('keuangan:see_laba')) return '';
    const rows = (st.rasio || []).filter(b => b.anggaran || b.aktual);
    if (!rows.length) return '<div id="opn-rasio"></div>';
    const bulanFmt = (b) => new Date(`${b}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
    return `<div class="opn-rasio" id="opn-rasio">
      <div class="opn-sum-title">Bahan aktual vs resep kalkulator</div>
      <div class="opn-sum-note">Rasio 1,25 = lapangan memakai bahan 25% lebih banyak dari hitungan kalkulator — margin harga jual sebenarnya lebih tipis. Hanya bulan yang sudah diopname.</div>
      <div class="tw"><table>
        <thead><tr><th>Bulan</th><th class="u-tr">HPP resep</th><th class="u-tr">Bahan aktual</th><th class="u-tr">Rasio</th><th class="u-tr">Subkon</th></tr></thead>
        <tbody>${rows.map(b => `<tr>
          <td>${bulanFmt(b.bulan)}</td>
          <td class="u-tr">${idrK(b.anggaran)}</td>
          <td class="u-tr">${b.opname ? idrK(b.aktual) : '—'}</td>
          <td class="u-tr">${b.rasio === null ? '<span class="u-text3">belum diopname</span>' : String(b.rasio).replace('.', ',')}</td>
          <td class="u-tr">${idrK(b.vendor)}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
  }

  function rForm() {
    if (!st.formOpen) return '';
    const bolehTransisi = bisa('keuangan:journal_post');
    return `<div class="opn-form">
      <div class="opn-form-title">Opname baru</div>
      <label class="opn-field"><span>Tanggal hitung (biasanya akhir bulan)</span>
        <input class="inp" type="date" id="opn-new-date" value="${akhirBulanIni()}"></label>
      ${bolehTransisi ? `<label class="opn-field"><span>Jenis</span>
        <select class="inp" id="opn-new-mode" onchange="opnModeChange(this.value)">
          <option value="rutin">Rutin — selisih jadi HPP bahan (5-1001)</option>
          <option value="transisi">Transisi — opname pertama, selisih ke akun pilihan</option>
        </select></label>
      <label class="opn-field opn-lawan" id="opn-new-lawan-wrap" hidden><span>Akun lawan selisih</span>
        <select class="inp" id="opn-new-lawan">${LAWAN_TRANSISI.map(l => `<option value="${l.kode}">${esc(l.label)}</option>`).join('')}</select></label>` : ''}
      <div class="opn-form-actions">
        <button class="btn btn-ghost" onclick="opnToggleForm(false)">Batal</button>
        <button class="btn btn-acc" id="opn-new-btn" onclick="opnCreate()">Buat daftar hitung</button>
      </div>
    </div>`;
  }

  function rList() {
    const bolehBuat = bisa('database:stock_adjust');
    const bolehAtur = bisa('database:edit');
    const cards = st.list.map(c => {
      const pct = c.baris ? `${c.dihitung}/${c.baris} bahan dihitung` : 'Belum ada bahan';
      const nilai = c.status === 'posted' && c.selisih !== undefined && c.selisih !== null
        ? ` · HPP bahan ${idrK(Number(c.selisih))}` : '';
      return `<button class="opn-card" onclick="opnOpen('${esc(c.id)}')">
        <span class="opn-card-top"><span class="opn-card-date">${tgl(c.period_end)}</span>
          ${statusBadge(c.status)}${c.mode === 'transisi' ? '<span class="badge bb">Transisi</span>' : ''}</span>
        <progress class="opn-progress" max="${c.baris || 1}" value="${c.dihitung || 0}"></progress>
        <span class="opn-card-meta">${pct}${nilai}</span>
      </button>`;
    }).join('');
    return `${rMetode()}
      <div class="opn-bar">
        ${bolehAtur ? '<button class="btn btn-ghost" onclick="opnShowMaterials()">Atur bahan utama</button>' : ''}
        ${bolehBuat && !st.formOpen ? '<button class="btn btn-acc" onclick="opnToggleForm(true)">+ Opname baru</button>' : ''}
      </div>
      ${rForm()}
      <div class="opn-list">${cards || '<div class="opn-empty">Belum ada opname. Tandai bahan utama dulu, lalu buat opname di akhir bulan.</div>'}</div>
      ${rRasio()}`;
  }

  function opnToggleForm(open) {
    st.formOpen = !!open;
    render();
  }

  function opnModeChange(mode) {
    const wrap = document.getElementById('opn-new-lawan-wrap');
    if (wrap) wrap.hidden = mode !== 'transisi';
  }

  async function opnCreate() {
    const date = document.getElementById('opn-new-date')?.value;
    const mode = document.getElementById('opn-new-mode')?.value || 'rutin';
    const lawan = document.getElementById('opn-new-lawan')?.value || null;
    if (!date) { toast('Isi tanggal hitung', 'warn'); return; }
    const btn = document.getElementById('opn-new-btn');
    if (btn) btn.disabled = true;
    try {
      const sc = await api('POST', '/stock-counts', { period_end: date, mode, lawan_kode: mode === 'transisi' ? lawan : null });
      st.formOpen = false;
      toast(`Daftar hitung dibuat — ${sc.baris} bahan`);
      await opnOpen(sc.id);
    } catch {
      if (btn) btn.disabled = false;
    }
  }

  // ── Hitung ────────────────────────────────────────────────────────────────
  async function opnOpen(id) {
    try {
      st.detail = await api('GET', `/stock-counts/${id}`);
    } catch {
      return;
    }
    st.view = 'count';
    render();
  }

  function opnBack() {
    st.view = 'list';
    st.detail = null;
    clearTimeout(st.refreshTimer);
    render();
    loadList();
  }

  function rLine(b, draft) {
    const sistem = st.blind ? '' : ` · sistem ${qtyFmt(b.stok_sistem)}`;
    const nilai = b.nilai !== undefined && b.nilai !== null ? `<span class="opn-line-nilai">${idr(b.nilai)}</span>` : '';
    const done = b.qty_fisik !== null && b.qty_fisik !== undefined;
    const input = draft
      ? `<input class="inp opn-qty" type="text" inputmode="decimal" autocomplete="off"
           value="${done ? esc(String(b.qty_fisik).replace('.', ',')) : ''}" placeholder="Jumlah"
           aria-label="Jumlah fisik ${esc(b.nama)}" onchange="opnSetQty('${esc(b.material_id)}', this)">`
      : `<span class="opn-qty-read">${qtyFmt(b.qty_fisik)}</span>`;
    return `<div class="opn-line${done ? ' is-done' : ''}" data-mat="${esc(b.material_id)}" data-cari="${esc(String(b.nama || '').toLowerCase())}">
      <div class="opn-line-info">
        <div class="opn-line-name">${esc(b.nama || '—')}</div>
        <div class="opn-line-sub">${esc(b.unit || '')}${sistem}</div>
      </div>
      <div class="opn-line-input">${input}<span class="opn-line-unit">${esc(b.unit || '')}</span></div>
      <div class="opn-line-state" id="opn-st-${esc(b.material_id)}">${nilai}</div>
    </div>`;
  }

  function rSummary(d) {
    const draft = d.status === 'draft';
    const p = draft ? d.pratinjau : d;
    if (!p || p.selisih === undefined) {
      return d.pratinjau_error ? `<div class="opn-sum"><div class="opn-sum-note">${esc(d.pratinjau_error)}</div></div>` : '';
    }
    const selisih = Number(p.selisih) || 0;
    const lawanKode = draft ? p.lawan_kode : (d.mode === 'rutin' ? '5-1001' : d.lawan_kode);
    const je = selisih === 0
      ? 'Tidak ada selisih — tidak ada jurnal.'
      : selisih > 0
        ? `Dr ${esc(lawanKode)} ${idr(selisih)} / Cr 1-1300 Persediaan ${idr(selisih)}`
        : `Dr 1-1300 Persediaan ${idr(-selisih)} / Cr ${esc(lawanKode)} ${idr(-selisih)}`;
    const transit = (draft ? d.transit || [] : []).map(t => {
      const b = (d.baris || []).find(x => x.material_id === t.material_id);
      return `<li>${esc(t.nomor_purchase || 'PO')} · ${esc(b?.nama || '')} · ${qtyFmt(t.qty_sisa)} ${esc(b?.unit || '')} · ${idr(Number(t.nilai))}</li>`;
    }).join('');
    const bolehPost = draft && bisa('keuangan:journal_post');
    const bolehBatal = d.status !== 'void' && bisa('keuangan:period_closing');
    const belum = (d.baris || []).filter(b => b.qty_fisik === null || b.qty_fisik === undefined).length;
    return `<div class="opn-sum" id="opn-sum">
      <div class="opn-sum-title">${draft ? 'Pratinjau jurnal' : 'Jurnal opname'}${d.jurnal?.nomor ? ` · ${esc(d.jurnal.nomor)}` : ''}</div>
      <dl class="opn-sum-grid">
        <div><dt>Saldo persediaan di buku</dt><dd>${idr(Number(p.saldo_buku))}</dd></div>
        <div><dt>Nilai hitung fisik</dt><dd>${idr(Number(p.nilai_fisik))}</dd></div>
        <div><dt>Barang dalam perjalanan</dt><dd>${idr(Number(p.nilai_transit))}</dd></div>
        <div class="is-total"><dt>${d.mode === 'transisi' ? 'Selisih penyesuaian'
          : selisih >= 0 ? 'HPP bahan bulan ini' : 'Pengurang HPP bahan (fisik lebih banyak dari buku)'}</dt><dd>${idr(Math.abs(selisih))}</dd></div>
      </dl>
      <div class="opn-je">${je}</div>
      ${transit ? `<div class="opn-sum-sub">Sudah dibayar, belum diterima per ${tgl(d.period_end)}:</div><ul class="opn-transit">${transit}</ul>` : ''}
      ${draft ? `<div class="opn-sum-note">Pratinjau memakai harga rata-rata saat ini; harga dibekukan saat posting.${belum ? ` Masih ${belum} bahan belum dihitung (isi 0 kalau habis).` : ''}</div>` : ''}
      ${bolehPost || bolehBatal ? `<div class="opn-sum-actions">
        ${bolehBatal ? '<button class="btn btn-ghost" onclick="opnVoid()">Batalkan opname</button>' : ''}
        ${bolehPost ? `<button class="btn btn-acc" onclick="opnPost()"${belum ? ' disabled' : ''}>Posting jurnal</button>` : ''}
      </div>` : ''}
    </div>`;
  }

  function rCount() {
    const d = st.detail;
    if (!d) return '';
    const draft = d.status === 'draft';
    const baris = d.baris || [];
    const dihitung = baris.filter(b => b.qty_fisik !== null && b.qty_fisik !== undefined).length;
    return `<div class="opn-head">
        <button class="btn btn-ghost btn-sm" onclick="opnBack()">Kembali</button>
        <div class="opn-head-title">Opname ${tgl(d.period_end)} ${statusBadge(d.status)}${d.mode === 'transisi' ? '<span class="badge bb">Transisi</span>' : ''}</div>
        <div class="opn-head-sub" id="opn-progress-text">${dihitung} dari ${baris.length} bahan dihitung</div>
        <progress class="opn-progress" id="opn-progress" max="${baris.length || 1}" value="${dihitung}"></progress>
      </div>
      <div class="opn-tools">
        <input class="inp opn-search" type="search" placeholder="Cari bahan" oninput="opnSearch(this.value)">
        <label class="opn-check"><input type="checkbox" ${st.blind ? '' : 'checked'} onchange="opnSetBlind(!this.checked)"> Tampilkan stok sistem</label>
      </div>
      ${draft ? '<div class="opn-hint">Hitung barang yang benar-benar ada di gudang. Isi 0 kalau habis. Tersimpan otomatis setiap kolom ditinggalkan.</div>' : ''}
      <div class="opn-lines" id="opn-lines">${baris.map(b => rLine(b, draft)).join('')}</div>
      ${rSummary(d)}`;
  }

  function opnSearch(q) {
    const cari = String(q || '').trim().toLowerCase();
    document.querySelectorAll('#opn-lines .opn-line').forEach(row => {
      row.hidden = !!cari && !row.dataset.cari.includes(cari);
    });
  }

  function opnSetBlind(blind) {
    st.blind = !!blind;
    render();
  }

  function setLineState(matId, text, cls) {
    const el = document.getElementById(`opn-st-${matId}`);
    if (!el) return;
    el.textContent = text;
    el.className = `opn-line-state${cls ? ` ${cls}` : ''}`;
  }

  async function opnSetQty(matId, input) {
    // Koma = desimal (gaya Indonesia, titik dianggap pemisah ribuan). Tanpa koma,
    // titik dibaca sebagai desimal — keyboard angka HP sering hanya punya titik.
    let raw = String(input.value || '').replace(/\s/g, '');
    if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
    const kosong = raw === '';
    const q = kosong ? null : Number(raw);
    if (!kosong && (!Number.isFinite(q) || q < 0)) {
      setLineState(matId, 'Angka tidak valid', 'is-error');
      return;
    }
    setLineState(matId, 'Menyimpan…', 'is-saving');
    try {
      await api('PUT', `/stock-counts/${st.detail.id}/lines`, { lines: [{ material_id: matId, qty_fisik: q }] });
    } catch {
      setLineState(matId, 'Gagal simpan', 'is-error');
      return;
    }
    const b = (st.detail.baris || []).find(x => x.material_id === matId);
    if (b) b.qty_fisik = q;
    input.closest('.opn-line')?.classList.toggle('is-done', !kosong);
    setLineState(matId, kosong ? '' : 'Tersimpan', 'is-saved');
    const baris = st.detail.baris || [];
    const dihitung = baris.filter(x => x.qty_fisik !== null && x.qty_fisik !== undefined).length;
    const prog = document.getElementById('opn-progress');
    if (prog) prog.value = dihitung;
    const txt = document.getElementById('opn-progress-text');
    if (txt) txt.textContent = `${dihitung} dari ${baris.length} bahan dihitung`;
    // Pratinjau keuangan diperbarui sekali setelah pengisian berhenti
    if (document.getElementById('opn-sum')) {
      clearTimeout(st.refreshTimer);
      st.refreshTimer = setTimeout(refreshSummary, 1500);
    }
  }

  async function refreshSummary() {
    if (st.view !== 'count' || !st.detail) return;
    let d;
    try {
      d = await api('GET', `/stock-counts/${st.detail.id}`);
    } catch {
      return;
    }
    // Hitungan di layar bisa lebih baru dari respons; pertahankan.
    const lokal = new Map((st.detail.baris || []).map(b => [b.material_id, b.qty_fisik]));
    d.baris = (d.baris || []).map(b => (lokal.has(b.material_id) ? { ...b, qty_fisik: lokal.get(b.material_id) } : b));
    st.detail = d;
    const sum = document.getElementById('opn-sum');
    if (sum) sum.outerHTML = rSummary(d);
  }

  function opnPost() {
    const d = st.detail;
    const p = d?.pratinjau;
    if (!d || !p) return;
    showConfirm(
      'Posting opname?',
      `Jurnal ${idr(Math.abs(Number(p.selisih) || 0))} dibuat per ${tgl(d.period_end)} dan stok sistem disamakan dengan hitungan fisik. Bisa dibatalkan selama periodenya belum ditutup.`,
      async () => {
        try {
          const r = await api('POST', `/stock-counts/${d.id}/post`);
          toast(`Opname diposting — selisih ${idr(Number(r.selisih))}`);
          await opnOpen(d.id);
        } catch { /* api() sudah menampilkan pesannya */ }
      },
      'Posting',
    );
  }

  function opnVoid() {
    const d = st.detail;
    if (!d) return;
    const pesan = d.status === 'posted'
      ? 'Jurnal opname dihapus dan stok sistem dikembalikan ke sebelum posting.'
      : 'Daftar hitung ini dibatalkan. Hitungan yang sudah diisi tidak dipakai.';
    showConfirm('Batalkan opname?', pesan, async () => {
      try {
        await api('POST', `/stock-counts/${d.id}/void`);
        toast('Opname dibatalkan');
        opnBack();
      } catch { /* api() sudah menampilkan pesannya */ }
    }, 'Batalkan');
  }

  // ── Bahan utama ───────────────────────────────────────────────────────────
  async function opnShowMaterials() {
    st.view = 'materials';
    const el = root();
    if (el) el.innerHTML = '<div class="opn-empty">Menghitung usulan…</div>';
    try {
      st.mats = await api('GET', '/stock-counts/materials') || [];
    } catch {
      st.mats = [];
    }
    st.matAwal = new Set(st.mats.filter(m => m.ikut_opname).map(m => m.id));
    st.matPilih = new Set(st.matAwal);
    render();
  }

  function rMaterials() {
    const rows = st.mats.map(m => `<label class="opn-mat${m.usulan ? ' is-usulan' : ''}" data-cari="${esc(String(m.nama || '').toLowerCase())}">
        <input type="checkbox" ${st.matPilih.has(m.id) ? 'checked' : ''} onchange="opnMatToggle('${esc(m.id)}', this.checked)">
        <span class="opn-mat-body">
          <span class="opn-mat-name">${esc(m.nama)}</span>
          <span class="opn-mat-meta">#${m.peringkat} · ${esc(m.unit || '')} · stok ${qtyFmt(m.stok_qty)}</span>
        </span>
        ${m.usulan ? '<span class="badge ba">Usulan</span>' : ''}
        ${m.dibeli_sebagai_beban ? '<span class="badge bp">Dibeli sebagai beban</span>' : ''}
      </label>`).join('');
    return `<div class="opn-head">
        <button class="btn btn-ghost btn-sm" onclick="opnBack()">Kembali</button>
        <div class="opn-head-title">Bahan utama untuk opname</div>
        <div class="opn-head-sub">Usulan = bahan yang bersama-sama mewakili 80% nilai beli dan pakai 90 hari terakhir.
          Jasa tidak ditampilkan. Barang yang dibeli lewat PO subkon/penolong sudah jadi beban saat dibeli — jangan ikut dihitung.
          Bahan yang tidak dipilih dianggap habis pakai.</div>
      </div>
      <div class="opn-tools">
        <input class="inp opn-search" type="search" placeholder="Cari bahan" oninput="opnMatSearch(this.value)">
        <button class="btn btn-ghost" onclick="opnMatApplySuggest()">Pilih sesuai usulan</button>
        <button class="btn btn-acc" id="opn-mat-save" onclick="opnMatSave()">Simpan</button>
      </div>
      <div class="opn-mat-count" id="opn-mat-count">${st.matPilih.size} bahan dipilih</div>
      <div class="opn-mats" id="opn-mats">${rows || '<div class="opn-empty">Tidak ada bahan.</div>'}</div>`;
  }

  function opnMatToggle(id, on) {
    if (on) st.matPilih.add(id); else st.matPilih.delete(id);
    const c = document.getElementById('opn-mat-count');
    if (c) c.textContent = `${st.matPilih.size} bahan dipilih`;
  }

  function opnMatApplySuggest() {
    st.matPilih = new Set(st.mats.filter(m => m.usulan).map(m => m.id));
    render();
  }

  function opnMatSearch(q) {
    const cari = String(q || '').trim().toLowerCase();
    document.querySelectorAll('#opn-mats .opn-mat').forEach(row => {
      row.hidden = !!cari && !row.dataset.cari.includes(cari);
    });
  }

  async function opnMatSave() {
    const ikut = [...st.matPilih].filter(id => !st.matAwal.has(id));
    const lepas = [...st.matAwal].filter(id => !st.matPilih.has(id));
    if (!ikut.length && !lepas.length) { toast('Tidak ada perubahan'); return; }
    const btn = document.getElementById('opn-mat-save');
    if (btn) btn.disabled = true;
    try {
      await api('PUT', '/stock-counts/materials', { ikut, lepas });
      st.matAwal = new Set(st.matPilih);
      toast(`Bahan utama disimpan — ${st.matPilih.size} bahan`);
    } catch { /* api() sudah menampilkan pesannya */ }
    if (btn) btn.disabled = false;
  }

  globalScope.initOpname = initOpname;
  globalScope.opnToggleForm = opnToggleForm;
  globalScope.opnSetMetode = opnSetMetode;
  globalScope.opnModeChange = opnModeChange;
  globalScope.opnCreate = opnCreate;
  globalScope.opnOpen = opnOpen;
  globalScope.opnBack = opnBack;
  globalScope.opnSearch = opnSearch;
  globalScope.opnSetBlind = opnSetBlind;
  globalScope.opnSetQty = opnSetQty;
  globalScope.opnPost = opnPost;
  globalScope.opnVoid = opnVoid;
  globalScope.opnShowMaterials = opnShowMaterials;
  globalScope.opnMatToggle = opnMatToggle;
  globalScope.opnMatApplySuggest = opnMatApplySuggest;
  globalScope.opnMatSearch = opnMatSearch;
  globalScope.opnMatSave = opnMatSave;
})(window);
