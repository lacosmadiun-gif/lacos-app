(function attachToolsModule(globalScope) {
  // INVENTARIS ALAT & MESIN (TOOLS & EQUIPMENT)
  // ══════════════════════════════════════════════════
  let _toolsList = [];
  let _toolLoans = [];
  let _toolMaintenances = [];
  let _toolsTab = 'catalog'; // 'catalog' | 'loans' | 'maintenance'
  let _toolsCatFilter = 'all';
  let _toolsStatusFilter = 'all';
  let _toolsSearch = '';
  let _toolsEditId = null;
  let _toolsEmployees = [];
  let _toolsActiveOrders = [];

  const TOOL_CATEGORIES = {
    power_tools:    { label: 'Power Tools', cls: 'tool-badge-power' },
    hand_tools:     { label: 'Hand Tools', cls: 'tool-badge-hand' },
    mesin:          { label: 'Mesin Pabrikasi', cls: 'tool-badge-mesin' },
    alat_lapangan:  { label: 'Alat Lapangan', cls: 'tool-badge-lapangan' },
    safety_lainnya: { label: 'Safety & Lainnya', cls: 'tool-badge-safety' },
  };

  const TOOL_STATUS = {
    tersedia:        { label: 'Tersedia', cls: 'tool-badge-tersedia' },
    dipinjam:        { label: 'Di Lapangan', cls: 'tool-badge-dipinjam' },
    dalam_perawatan: { label: 'Perawatan', cls: 'tool-badge-perawatan' },
    afkir:           { label: 'Afkir', cls: 'tool-badge-afkir' },
  };

  const TOOL_KONDISI = {
    baik:         { label: 'Baik', cls: 'tool-cond-baik' },
    perlu_servis: { label: 'Perlu Servis', cls: 'tool-cond-perlu-servis' },
    rusak:        { label: 'Rusak', cls: 'tool-cond-rusak' },
    hilang:       { label: 'Hilang', cls: 'tool-cond-hilang' },
  };

  async function initTools() {
    renderToolsCategoryChips();
    renderToolsStatusChips();
    await Promise.all([
      loadToolsData(),
      loadToolsAuxData(),
    ]);
    renderToolsSummary();
    renderToolsCurrentTab();
  }

  async function loadToolsData() {
    try {
      const [tools, loans, maints] = await Promise.all([
        api('GET', '/tools'),
        api('GET', '/tool-loans'),
        api('GET', '/tool-maintenances'),
      ]);
      _toolsList = Array.isArray(tools) ? tools : [];
      _toolLoans = Array.isArray(loans) ? loans : [];
      _toolMaintenances = Array.isArray(maints) ? maints : [];
    } catch {
      _toolsList = [];
      _toolLoans = [];
      _toolMaintenances = [];
    }
  }

  async function loadToolsAuxData() {
    try {
      const [empsRes, ordsRes] = await Promise.all([
        api('GET', '/hr/employees'),
        api('GET', '/orders?order=created_at.desc&limit=200'),
      ]);
      const emps = Array.isArray(empsRes) ? empsRes : (empsRes?.data || []);
      _toolsEmployees = emps.filter(e => e.employment_status !== 'terminated');

      const ords = Array.isArray(ordsRes) ? ordsRes : (ordsRes?.data || []);
      _toolsActiveOrders = ords.filter(o => !['cancelled', 'done'].includes(o.status));
    } catch {
      _toolsEmployees = [];
      _toolsActiveOrders = [];
    }
  }

  function renderToolsCategoryChips() {
    const el = document.getElementById('tools-cat-chips');
    if (!el) return;
    const cats = [
      { val: 'all', label: 'Semua' },
      { val: 'power_tools', label: 'Power Tools' },
      { val: 'hand_tools', label: 'Hand Tools' },
      { val: 'mesin', label: 'Mesin' },
      { val: 'alat_lapangan', label: 'Lapangan' },
    ];
    el.innerHTML = cats.map(c =>
      `<button type="button" class="tools-fchip ${c.val === _toolsCatFilter ? 'on' : ''}" onclick="setToolsCatFilter('${c.val}')">${c.label}</button>`
    ).join('');
  }

  function renderToolsStatusChips() {
    const el = document.getElementById('tools-status-chips');
    if (!el) return;
    const stats = [
      { val: 'all', label: 'Semua' },
      { val: 'tersedia', label: 'Tersedia' },
      { val: 'dipinjam', label: 'Di Lapangan' },
      { val: 'dalam_perawatan', label: 'Perawatan' },
    ];
    el.innerHTML = stats.map(s =>
      `<button type="button" class="tools-fchip ${s.val === _toolsStatusFilter ? 'on' : ''}" onclick="setToolsStatusFilter('${s.val}')">${s.label}</button>`
    ).join('');
  }

  function setToolsCatFilter(cat) {
    _toolsCatFilter = cat;
    renderToolsCategoryChips();
    renderToolsCurrentTab();
  }

  function setToolsStatusFilter(st) {
    _toolsStatusFilter = st;
    renderToolsStatusChips();
    renderToolsCurrentTab();
  }

  function switchToolsTab(tab, btn) {
    _toolsTab = tab;
    document.querySelectorAll('#tools-tabs .tools-tab').forEach(b => b.classList.remove('on'));
    if (btn) btn.classList.add('on');
    renderToolsCurrentTab();
  }

  function renderToolsSummary() {
    const el = document.getElementById('tools-summary');
    if (!el) return;

    const total = _toolsList.length;
    const tersedia = _toolsList.filter(t => t.status === 'tersedia').length;
    const dipinjam = _toolsList.filter(t => t.status === 'dipinjam').length;
    const perluServis = _toolsList.filter(t => t.kondisi === 'perlu_servis' || t.kondisi === 'rusak' || t.status === 'dalam_perawatan').length;

    // Update tab counts
    const ttcCat = document.getElementById('ttc-catalog');
    if (ttcCat) ttcCat.textContent = total;
    const ttcLoans = document.getElementById('ttc-loans');
    if (ttcLoans) ttcLoans.textContent = _toolLoans.filter(l => l.status === 'dipinjam').length;
    const ttcMaint = document.getElementById('ttc-maintenance');
    if (ttcMaint) ttcMaint.textContent = _toolMaintenances.length;

    el.innerHTML = `
      <div class="tools-stat-chip">
        <span class="tools-stat-label">Total Inventaris</span>
        <span class="tools-stat-val">${total}</span>
        <span class="tools-stat-sub">Alat &amp; mesin workshop</span>
      </div>
      <div class="tools-stat-chip">
        <span class="tools-stat-label">Siap Pakai</span>
        <span class="tools-stat-val u-success">${tersedia}</span>
        <span class="tools-stat-sub">Tersedia di rak/workshop</span>
      </div>
      <div class="tools-stat-chip">
        <span class="tools-stat-label">Di Lapangan / Pinjam</span>
        <span class="tools-stat-val u-warning">${dipinjam}</span>
        <span class="tools-stat-sub">Dibawa tim teknisi</span>
      </div>
      <div class="tools-stat-chip">
        <span class="tools-stat-label">Perlu Servis / Rusak</span>
        <span class="tools-stat-val u-accent2">${perluServis}</span>
        <span class="tools-stat-sub">Butuh perbaikan / afkir</span>
      </div>
    `;
  }

  function renderToolsCurrentTab() {
    renderToolsSummary();
    if (_toolsTab === 'catalog') renderToolsCatalog();
    else if (_toolsTab === 'loans') renderToolsLoans();
    else if (_toolsTab === 'maintenance') renderToolsMaintenances();
  }

  // ── TAB 1: KATALOG ALAT & MESIN ──
  function renderToolsCatalog() {
    const body = document.getElementById('tools-body');
    if (!body) return;

    const q = (_toolsSearch || '').toLowerCase().trim();
    const list = _toolsList.filter(t => {
      if (_toolsCatFilter !== 'all' && t.kategori !== _toolsCatFilter) return false;
      if (_toolsStatusFilter !== 'all' && t.status !== _toolsStatusFilter) return false;
      if (q) {
        const kode = (t.kode_alat || '').toLowerCase();
        const nama = (t.nama || '').toLowerCase();
        const merk = (t.merk_model || '').toLowerCase();
        const lokasi = (t.lokasi_penyimpanan || '').toLowerCase();
        const peminjam = (t.active_loan?.employee_nama || '').toLowerCase();
        return kode.includes(q) || nama.includes(q) || merk.includes(q) || lokasi.includes(q) || peminjam.includes(q);
      }
      return true;
    });

    if (!list.length) {
      body.innerHTML = '<div class="empty-state u-p32 u-tc u-text3">Belum ada data alat/mesin sesuai filter.</div>';
      body.classList.remove('has-mcards');
      return;
    }

    body.innerHTML = `
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th class="u-w40 u-tc">#</th>
              <th>Kode</th>
              <th>Nama Alat / Mesin</th>
              <th>Kategori</th>
              <th>Lokasi Workshop</th>
              <th>Kondisi</th>
              <th>Status Operasional</th>
              <th class="u-w130 u-tc">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((t, i) => {
              const cat = TOOL_CATEGORIES[t.kategori] || { label: t.kategori, cls: 'badge' };
              const st = TOOL_STATUS[t.status] || { label: t.status, cls: '' };
              const cond = TOOL_KONDISI[t.kondisi] || { label: t.kondisi, cls: '' };

              const catBadge = `<span class="badge tool-cat-badge ${cat.cls}">${cat.label}</span>`;
              const stBadge = `<span class="badge tool-cat-badge ${st.cls}">${st.label}</span>`;

              let loanSub = '';
              if (t.status === 'dipinjam' && t.active_loan) {
                loanSub = `<div class="u-t10 u-text3 u-mt2">Dibawa: <strong>${esc(t.active_loan.employee_nama)}</strong> ${t.active_loan.order_nomor !== '-' ? `(SPK #${esc(t.active_loan.order_nomor)})` : ''}</div>`;
              }

              const isAvailable = t.status === 'tersedia';
              const isBorrowed = t.status === 'dipinjam';

              return `
                <tr>
                  <td class="u-t10 u-text3 u-tc">${i + 1}</td>
                  <td class="u-fw700 u-accent u-nowrap u-t11">${esc(t.kode_alat)}</td>
                  <td>
                    <div class="u-fw600">${esc(t.nama)}</div>
                    ${t.merk_model ? `<div class="u-t10 u-text3">${esc(t.merk_model)}</div>` : ''}
                    ${loanSub}
                  </td>
                  <td>${catBadge}</td>
                  <td class="u-text2 u-t11">${esc(t.lokasi_penyimpanan || '-')}</td>
                  <td><span class="${cond.cls} u-fw600 u-t11">• ${cond.label}</span></td>
                  <td>${stBadge}</td>
                  <td class="u-tc">
                    <div class="u-flex u-ac u-jc u-g4">
                      ${isAvailable ? `<button class="btn btn-ghost btn-sm tool-action-btn" onclick="openBorrowToolModal('${t.id}')">Pinjam</button>` : ''}
                      ${isBorrowed && t.active_loan ? `<button class="btn btn-ghost btn-sm tool-action-btn u-warning" onclick="openReturnToolModal('${t.active_loan.id}')">Kembali</button>` : ''}
                      <button class="btn-icon u-w24 u-h24" onclick="openEditToolModal('${t.id}')" title="Edit Alat"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
                      <button class="btn-icon u-w24 u-h24" onclick="openAddMaintenanceModal('${t.id}')" title="Catat Servis / Perawatan"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg></button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${list.map(t => {
          const cat = TOOL_CATEGORIES[t.kategori] || { label: t.kategori, cls: 'badge' };
          const st = TOOL_STATUS[t.status] || { label: t.status, cls: '' };
          const cond = TOOL_KONDISI[t.kondisi] || { label: t.kondisi, cls: '' };

          const catBadge = `<span class="badge tool-cat-badge ${cat.cls}">${cat.label}</span>`;
          const stBadge = `<span class="badge tool-cat-badge ${st.cls}">${st.label}</span>`;

          const isAvailable = t.status === 'tersedia';
          const isBorrowed = t.status === 'dipinjam';

          return `
            <div class="mcard" onclick="openEditToolModal('${t.id}')">
              <div class="mcard-row1">
                <div class="mcard-cust">${esc(t.nama)}<span class="mcard-ono">${esc(t.kode_alat)}</span></div>
                ${stBadge}
              </div>
              <div class="mcard-kv"><span class="k">Kategori</span><span class="v">${catBadge}</span></div>
              <div class="mcard-kv"><span class="k">Kondisi</span><span class="v ${cond.cls} u-fw600">${cond.label}</span></div>
              <div class="mcard-kv"><span class="k">Lokasi</span><span class="v">${esc(t.lokasi_penyimpanan || '-')}</span></div>
              ${t.status === 'dipinjam' && t.active_loan ? `
                <div class="mcard-kv"><span class="k">Peminjam</span><span class="v u-warning u-fw600">${esc(t.active_loan.employee_nama)}</span></div>
              ` : ''}
              <div class="mcard-foot u-flex-end u-g6" onclick="event.stopPropagation()">
                ${isAvailable ? `<button class="btn btn-ghost btn-sm" onclick="openBorrowToolModal('${t.id}')">Pinjam</button>` : ''}
                ${isBorrowed && t.active_loan ? `<button class="btn btn-ghost btn-sm u-warning" onclick="openReturnToolModal('${t.active_loan.id}')">Kembalikan</button>` : ''}
                <button class="btn btn-ghost btn-sm" onclick="openAddMaintenanceModal('${t.id}')">Servis</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    body.classList.add('has-mcards');
  }

  // ── TAB 2: LOG PEMINJAMAN LAPANGAN ──
  function renderToolsLoans() {
    const body = document.getElementById('tools-body');
    if (!body) return;

    const q = (_toolsSearch || '').toLowerCase().trim();
    const list = _toolLoans.filter(l => {
      if (q) {
        const toolNama = (l.tool?.nama || '').toLowerCase();
        const empNama = (l.employee_nama || '').toLowerCase();
        const ordNomor = (l.order_nomor || '').toLowerCase();
        const catatan = (l.catatan_pinjam || '').toLowerCase();
        return toolNama.includes(q) || empNama.includes(q) || ordNomor.includes(q) || catatan.includes(q);
      }
      return true;
    });

    if (!list.length) {
      body.innerHTML = '<div class="empty-state u-p32 u-tc u-text3">Belum ada log peminjaman alat.</div>';
      body.classList.remove('has-mcards');
      return;
    }

    body.innerHTML = `
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th class="u-w40 u-tc">#</th>
              <th>Alat Dipinjam</th>
              <th>Peminjam / Teknisi</th>
              <th>SPK Order / Proyek</th>
              <th>Tgl Pinjam</th>
              <th>Rencana Kembali</th>
              <th>Status Pinjam</th>
              <th class="u-w110 u-tc">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((l, i) => {
              const isDipinjam = l.status === 'dipinjam';
              const tglPinjam = l.tanggal_pinjam ? new Date(l.tanggal_pinjam).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
              const tglKembali = l.rencana_kembali ? new Date(l.rencana_kembali).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';

              const stBadge = isDipinjam
                ? `<span class="badge tool-cat-badge tool-badge-dipinjam">Sedang Dibawa</span>`
                : (l.status === 'hilang'
                  ? `<span class="badge tool-cat-badge tool-badge-afkir">Hilang</span>`
                  : `<span class="badge tool-cat-badge tool-badge-tersedia">Sudah Kembali</span>`);

              return `
                <tr>
                  <td class="u-t10 u-text3 u-tc">${i + 1}</td>
                  <td>
                    <div class="u-fw700 u-accent">${esc(l.tool?.nama || 'Alat')}</div>
                    <div class="u-t10 u-text3">${esc(l.tool?.kode_alat || '')}</div>
                  </td>
                  <td class="u-fw600">${esc(l.employee_nama)}</td>
                  <td>
                    ${l.order_nomor && l.order_nomor !== '-' ? `<div class="u-fw600 u-t11">SPK #${esc(l.order_nomor)}</div><div class="u-t10 u-text3">${esc(l.order_customer || '')}</div>` : '<span class="u-text3">—</span>'}
                    ${l.catatan_pinjam ? `<div class="u-t10 u-text2 u-mt2">${esc(l.catatan_pinjam)}</div>` : ''}
                  </td>
                  <td class="u-t11 u-text2 u-nowrap">${tglPinjam}</td>
                  <td class="u-t11 u-text3 u-nowrap">${tglKembali}</td>
                  <td>${stBadge}</td>
                  <td class="u-tc">
                    ${isDipinjam ? `<button class="btn btn-ghost btn-sm tool-action-btn u-warning" onclick="openReturnToolModal('${l.id}')">Check-in Kembali</button>` : '<span class="u-text3 u-t10">Selesai</span>'}
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${list.map(l => {
          const isDipinjam = l.status === 'dipinjam';
          const tglPinjam = l.tanggal_pinjam ? new Date(l.tanggal_pinjam).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
          const stBadge = isDipinjam
            ? `<span class="badge tool-cat-badge tool-badge-dipinjam">Sedang Dibawa</span>`
            : `<span class="badge tool-cat-badge tool-badge-tersedia">Sudah Kembali</span>`;

          return `
            <div class="mcard">
              <div class="mcard-row1">
                <div class="mcard-cust">${esc(l.tool?.nama || 'Alat')}<span class="mcard-ono">${esc(l.tool?.kode_alat || '')}</span></div>
                ${stBadge}
              </div>
              <div class="mcard-kv"><span class="k">Peminjam</span><span class="v u-fw600">${esc(l.employee_nama)}</span></div>
              ${l.order_nomor && l.order_nomor !== '-' ? `<div class="mcard-kv"><span class="k">SPK Order</span><span class="v">#${esc(l.order_nomor)}</span></div>` : ''}
              <div class="mcard-kv"><span class="k">Tgl Pinjam</span><span class="v">${tglPinjam}</span></div>
              ${isDipinjam ? `
                <div class="mcard-foot u-flex-end">
                  <button class="btn btn-ghost btn-sm u-warning" onclick="openReturnToolModal('${l.id}')">Check-in Kembali</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
    body.classList.add('has-mcards');
  }

  // ── TAB 3: PERAWATAN & SERVIS MESIN ──
  function renderToolsMaintenances() {
    const body = document.getElementById('tools-body');
    if (!body) return;

    const q = (_toolsSearch || '').toLowerCase().trim();
    const list = _toolMaintenances.filter(m => {
      if (q) {
        const toolNama = (m.tool?.nama || '').toLowerCase();
        const desc = (m.deskripsi || '').toLowerCase();
        const vendor = (m.teknisi_vendor || '').toLowerCase();
        return toolNama.includes(q) || desc.includes(q) || vendor.includes(q);
      }
      return true;
    });

    if (!list.length) {
      body.innerHTML = '<div class="empty-state u-p32 u-tc u-text3">Belum ada log perawatan/servis mesin.</div>';
      body.classList.remove('has-mcards');
      return;
    }

    body.innerHTML = `
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th class="u-w40 u-tc">#</th>
              <th>Alat / Mesin</th>
              <th>Tgl Servis</th>
              <th>Jenis</th>
              <th>Tindakan / Deskripsi</th>
              <th class="tdr">Biaya Servis</th>
              <th>Teknisi / Vendor</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((m, i) => {
              const tgl = m.tanggal_servis ? new Date(m.tanggal_servis).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
              const jenisLabel = m.jenis === 'rutin' ? 'Perawatan Rutin' : (m.jenis === 'ganti_part' ? 'Ganti Sparepart' : 'Perbaikan');
              const biaya = m.biaya ? 'Rp ' + Number(m.biaya).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}) : 'Rp 0';

              return `
                <tr>
                  <td class="u-t10 u-text3 u-tc">${i + 1}</td>
                  <td>
                    <div class="u-fw700 u-accent">${esc(m.tool?.nama || 'Alat')}</div>
                    <div class="u-t10 u-text3">${esc(m.tool?.kode_alat || '')}</div>
                  </td>
                  <td class="u-t11 u-text2 u-nowrap">${tgl}</td>
                  <td><span class="badge tool-cat-badge tool-badge-power">${jenisLabel}</span></td>
                  <td class="u-fw600">${esc(m.deskripsi)}</td>
                  <td class="tdr u-fw700">${biaya}</td>
                  <td class="u-text2 u-t11">${esc(m.teknisi_vendor || '-')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${list.map(m => {
          const tgl = m.tanggal_servis ? new Date(m.tanggal_servis).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
          const biaya = m.biaya ? 'Rp ' + Number(m.biaya).toLocaleString('id-ID') : 'Rp 0';
          return `
            <div class="mcard">
              <div class="mcard-row1">
                <div class="mcard-cust">${esc(m.tool?.nama || 'Alat')}<span class="mcard-ono">${esc(m.tool?.kode_alat || '')}</span></div>
                <span class="badge tool-cat-badge tool-badge-power">${m.jenis}</span>
              </div>
              <div class="mcard-kv"><span class="k">Tindakan</span><span class="v u-fw600">${esc(m.deskripsi)}</span></div>
              <div class="mcard-kv"><span class="k">Tanggal</span><span class="v">${tgl}</span></div>
              <div class="mcard-kv"><span class="k">Pelaksana</span><span class="v">${esc(m.teknisi_vendor || '-')}</span></div>
              <div class="mcard-foot">
                <div class="mcard-total">${biaya}<small>Biaya Servis</small></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    body.classList.add('has-mcards');
  }

  // ── MODAL ACTIONS: MASTER ALAT ──
  function openAddToolModal() {
    _toolsEditId = null;
    document.getElementById('mo-tool-title').textContent = 'Tambah Alat / Mesin Baru';
    document.getElementById('tool-kode').value = '';
    csSetVal('tool-kategori', 'power_tools');
    document.getElementById('tool-nama').value = '';
    document.getElementById('tool-merk').value = '';
    document.getElementById('tool-sn').value = '';
    document.getElementById('tool-lokasi').value = '';
    csSetVal('tool-kondisi', 'baik');
    document.getElementById('tool-harga').value = '';
    document.getElementById('tool-tgl-beli').value = new Date().toISOString().slice(0, 10);
    document.getElementById('tool-catatan').value = '';
    oModal('mo-tool');
  }

  function openEditToolModal(id) {
    const t = _toolsList.find(x => x.id === id);
    if (!t) return;
    _toolsEditId = id;
    document.getElementById('mo-tool-title').textContent = `Edit Alat — ${t.kode_alat}`;
    document.getElementById('tool-kode').value = t.kode_alat || '';
    csSetVal('tool-kategori', t.kategori || 'power_tools');
    document.getElementById('tool-nama').value = t.nama || '';
    document.getElementById('tool-merk').value = t.merk_model || '';
    document.getElementById('tool-sn').value = t.serial_number || '';
    document.getElementById('tool-lokasi').value = t.lokasi_penyimpanan || '';
    csSetVal('tool-kondisi', t.kondisi || 'baik');
    document.getElementById('tool-harga').value = t.harga_beli || '';
    document.getElementById('tool-tgl-beli').value = t.tanggal_beli || '';
    document.getElementById('tool-catatan').value = t.catatan || '';
    oModal('mo-tool');
  }

  async function saveTool() {
    const nama = document.getElementById('tool-nama').value.trim();
    if (!nama) { toast('Nama alat / mesin wajib diisi', 'error'); return; }

    const payload = {
      kode_alat: document.getElementById('tool-kode').value.trim() || undefined,
      kategori: csVal('tool-kategori') || 'power_tools',
      nama,
      merk_model: document.getElementById('tool-merk').value.trim() || null,
      serial_number: document.getElementById('tool-sn').value.trim() || null,
      lokasi_penyimpanan: document.getElementById('tool-lokasi').value.trim() || null,
      kondisi: csVal('tool-kondisi') || 'baik',
      harga_beli: document.getElementById('tool-harga').value ? Number(document.getElementById('tool-harga').value) : null,
      tanggal_beli: document.getElementById('tool-tgl-beli').value || null,
      catatan: document.getElementById('tool-catatan').value.trim() || null,
    };

    const btn = document.getElementById('mo-tool-save-btn');
    btn.disabled = true;
    try {
      if (_toolsEditId) {
        await api('PUT', `/tools/${_toolsEditId}`, payload);
        toast('Data alat diperbarui');
      } else {
        await api('POST', '/tools', payload);
        toast('Alat baru berhasil ditambahkan');
      }
      cModal('mo-tool');
      await loadToolsData();
      renderToolsCurrentTab();
    } catch (e) {
      toast('Gagal simpan alat: ' + (e.message || ''), 'error');
    }
    btn.disabled = false;
  }

  // ── MODAL ACTIONS: PINJAM ALAT (CHECKOUT) ──
  function openBorrowToolModal(preSelectedToolId = '') {
    // Populate available tools
    const available = _toolsList.filter(t => t.status === 'tersedia' || t.id === preSelectedToolId);
    const toolOpts = [
      { val: '', label: '— Pilih Alat Tersedia —' },
      ...available.map(t => ({
        val: t.id,
        label: `${t.kode_alat} — ${t.nama}${t.lokasi_penyimpanan ? ` (${t.lokasi_penyimpanan})` : ''}`,
      })),
    ];
    csSetOptions('loan-tool-id', toolOpts, preSelectedToolId || '');

    // Populate active employees
    const empOpts = [
      { val: '', label: '— Pilih Teknisi / Karyawan —' },
      ..._toolsEmployees.map(e => ({
        val: e.id,
        label: `${e.user?.nama || e.nik || 'Karyawan'} (${e.user?.role || 'Staff'})`,
      })),
    ];
    csSetOptions('loan-emp-id', empOpts, '');

    // Populate active orders
    const ordOpts = [
      { val: '', label: '— Pilih SPK Order (Opsional) —' },
      ..._toolsActiveOrders.map(o => ({
        val: o.id,
        label: `${o.nomor_order || o.id.slice(0,8)} — ${o.customer_nama || '—'}`,
      })),
    ];
    csSetOptions('loan-order-id', ordOpts, '');

    const now = new Date();
    const localIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    document.getElementById('loan-tgl-pinjam').value = localIso;
    document.getElementById('loan-rencana-kembali').value = '';
    document.getElementById('loan-catatan').value = '';

    oModal('mo-tool-loan');
  }

  async function saveToolLoan() {
    const tool_id = csVal('loan-tool-id');
    const employee_id = csVal('loan-emp-id');
    const order_id = csVal('loan-order-id') || null;
    const tanggal_pinjam = document.getElementById('loan-tgl-pinjam').value ? new Date(document.getElementById('loan-tgl-pinjam').value).toISOString() : new Date().toISOString();
    const rencana_kembali = document.getElementById('loan-rencana-kembali').value || null;
    const catatan_pinjam = document.getElementById('loan-catatan').value.trim() || null;

    if (!tool_id) { toast('Pilih alat yang dipinjam', 'error'); return; }
    if (!employee_id) { toast('Pilih teknisi / peminjam', 'error'); return; }

    const btn = document.getElementById('mo-loan-save-btn');
    btn.disabled = true;
    try {
      await api('POST', '/tool-loans', {
        tool_id,
        employee_id,
        order_id,
        tanggal_pinjam,
        rencana_kembali,
        catatan_pinjam,
      });
      toast('Peminjaman alat berhasil dicatat');
      cModal('mo-tool-loan');
      await loadToolsData();
      renderToolsCurrentTab();
    } catch (e) {
      toast('Gagal mencatat peminjaman: ' + (e.message || ''), 'error');
    }
    btn.disabled = false;
  }

  // ── MODAL ACTIONS: CHECK-IN PENGEMBALIAN ──
  function openReturnToolModal(loanId) {
    const loan = _toolLoans.find(l => l.id === loanId);
    if (!loan) return;

    document.getElementById('return-loan-id').value = loanId;
    const tglPinjam = loan.tanggal_pinjam ? new Date(loan.tanggal_pinjam).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';

    document.getElementById('return-info-box').innerHTML = `
      <div class="u-t13 u-fw700 u-accent">${esc(loan.tool?.nama || 'Alat')} (${esc(loan.tool?.kode_alat || '')})</div>
      <div class="u-t11 u-text2 u-mt2">Peminjam: <strong>${esc(loan.employee_nama)}</strong></div>
      ${loan.order_nomor && loan.order_nomor !== '-' ? `<div class="u-t11 u-text3">SPK: #${esc(loan.order_nomor)} (${esc(loan.order_customer || '')})</div>` : ''}
      <div class="u-t11 u-text3">Dipinjam sejak: ${tglPinjam}</div>
    `;

    csSetVal('return-kondisi', 'baik');
    document.getElementById('return-catatan').value = '';
    oModal('mo-tool-return');
  }

  async function saveToolReturn() {
    const loanId = document.getElementById('return-loan-id').value;
    if (!loanId) return;

    const kondisi_sesudah = csVal('return-kondisi') || 'baik';
    const catatan_kembali = document.getElementById('return-catatan').value.trim() || null;

    const btn = document.getElementById('mo-return-save-btn');
    btn.disabled = true;
    try {
      await api('POST', `/tool-loans/${loanId}/return`, {
        kondisi_sesudah,
        catatan_kembali,
      });
      toast('Pengembalian alat berhasil diselesaikan');
      cModal('mo-tool-return');
      await loadToolsData();
      renderToolsCurrentTab();
    } catch (e) {
      toast('Gagal proses pengembalian: ' + (e.message || ''), 'error');
    }
    btn.disabled = false;
  }

  // ── MODAL ACTIONS: CATAT PERAWATAN & SERVIS ──
  function openAddMaintenanceModal(preSelectedToolId = '') {
    const toolOpts = [
      { val: '', label: '— Pilih Alat / Mesin —' },
      ..._toolsList.map(t => ({
        val: t.id,
        label: `${t.kode_alat} — ${t.nama} (${t.kategori})`,
      })),
    ];
    csSetOptions('maint-tool-id', toolOpts, preSelectedToolId || '');
    document.getElementById('maint-tgl').value = new Date().toISOString().slice(0, 10);
    csSetVal('maint-jenis', 'rutin');
    document.getElementById('maint-deskripsi').value = '';
    document.getElementById('maint-biaya').value = '';
    document.getElementById('maint-vendor').value = '';
    document.getElementById('maint-catatan').value = '';
    document.getElementById('maint-reset-kondisi').checked = true;

    oModal('mo-tool-maint');
  }

  async function saveToolMaintenance() {
    const tool_id = csVal('maint-tool-id');
    const deskripsi = document.getElementById('maint-deskripsi').value.trim();
    if (!tool_id) { toast('Pilih alat/mesin yang dirawat', 'error'); return; }
    if (!deskripsi) { toast('Deskripsi tindakan servis wajib diisi', 'error'); return; }

    const payload = {
      tool_id,
      tanggal_servis: document.getElementById('maint-tgl').value || new Date().toISOString().slice(0, 10),
      jenis: csVal('maint-jenis') || 'rutin',
      deskripsi,
      biaya: Number(document.getElementById('maint-biaya').value) || 0,
      teknisi_vendor: document.getElementById('maint-vendor').value.trim() || null,
      catatan: document.getElementById('maint-catatan').value.trim() || null,
      update_tool_kondisi: document.getElementById('maint-reset-kondisi').checked,
    };

    const btn = document.getElementById('mo-maint-save-btn');
    btn.disabled = true;
    try {
      await api('POST', '/tool-maintenances', payload);
      toast('Riwayat perawatan berhasil dicatat');
      cModal('mo-tool-maint');
      await loadToolsData();
      renderToolsCurrentTab();
    } catch (e) {
      toast('Gagal mencatat perawatan: ' + (e.message || ''), 'error');
    }
    btn.disabled = false;
  }

  // ── EXPORT EXCEL ──
  async function exportToolsData() {
    await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
    const rows = _toolsList.map(t => ({
      'Kode Alat': t.kode_alat,
      'Nama Alat / Mesin': t.nama,
      'Kategori': TOOL_CATEGORIES[t.kategori]?.label || t.kategori,
      'Merk / Model': t.merk_model || '-',
      'Serial Number': t.serial_number || '-',
      'Lokasi Penyimpanan': t.lokasi_penyimpanan || '-',
      'Kondisi': TOOL_KONDISI[t.kondisi]?.label || t.kondisi,
      'Status': TOOL_STATUS[t.status]?.label || t.status,
      'Peminjam Saat Ini': t.active_loan?.employee_nama || '-',
      'SPK Terkait': t.active_loan?.order_nomor || '-',
      'Harga Beli': t.harga_beli || 0,
      'Tanggal Beli': t.tanggal_beli || '-',
      'Catatan': t.catatan || '',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Inventaris Alat');
    XLSX.writeFile(wb, `Inventaris_Alat_Lacos_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast('Data alat diexport');
  }

  // Attach global functions
  globalScope.initTools = initTools;
  globalScope.switchToolsTab = switchToolsTab;
  globalScope.setToolsCatFilter = setToolsCatFilter;
  globalScope.setToolsStatusFilter = setToolsStatusFilter;
  globalScope.renderToolsCurrentTab = renderToolsCurrentTab;
  globalScope.openAddToolModal = openAddToolModal;
  globalScope.openEditToolModal = openEditToolModal;
  globalScope.saveTool = saveTool;
  globalScope.openBorrowToolModal = openBorrowToolModal;
  globalScope.saveToolLoan = saveToolLoan;
  globalScope.openReturnToolModal = openReturnToolModal;
  globalScope.saveToolReturn = saveToolReturn;
  globalScope.openAddMaintenanceModal = openAddMaintenanceModal;
  globalScope.saveToolMaintenance = saveToolMaintenance;
  globalScope.exportToolsData = exportToolsData;
})(window);
