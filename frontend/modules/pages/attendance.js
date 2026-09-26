// ── MODUL ABSENSI & PRESENSI ──────────────────────────────────────────────
let _attTab = 'daily';
let ATT_DATA = null;
let _attSearchQuery = '';
let _attStatusFilter = 'all';

const _ATT_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function attToday() {
  return new Date().toISOString().slice(0, 10);
}
function attMonth() {
  return new Date().toISOString().slice(0, 7);
}
function attTime(v) {
  if (!v) return '—';
  return new Date(v).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}
function attDate(v) {
  if (!v) return '—';
  return new Date(v).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}
function attDuration(minutes) {
  const n = Number(minutes) || 0;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? `${h}j ${m}m` : `${m}m`;
}

function attAvatar(name) {
  const s = (name || '?').trim();
  const parts = s.split(/\s+/);
  const initials = parts.length > 1
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : s.slice(0, 2).toUpperCase();
  return `<div class="att-avatar">${initials}</div>`;
}

function attStatusBadge(status) {
  if (status === 'present') {
    return `<span class="badge att-badge-ok">Tepat Waktu</span>`;
  }
  if (status === 'late') {
    return `<span class="badge att-badge-warn">Telat</span>`;
  }
  if (status === 'incomplete') {
    return `<span class="badge att-badge-inc">Belum Lengkap</span>`;
  }
  if (status === 'leave') {
    return `<span class="badge att-badge-leave">Cuti Tahunan</span>`;
  }
  if (status === 'sick') {
    return `<span class="badge att-badge-sick">Sakit</span>`;
  }
  if (status === 'permission') {
    return `<span class="badge att-badge-perm">Izin Resmi</span>`;
  }
  if (status === 'absent') {
    return `<span class="badge att-badge-warn">Tidak Hadir</span>`;
  }
  if (status === 'duty') {
    return `<span class="badge att-badge-ok">Dinas</span>`;
  }
  if (status === 'off') {
    return `<span class="badge">Libur</span>`;
  }
  return `<span class="badge">${esc(status || '—')}</span>`;
}

function attCloseBtn(modalId) {
  return `<button class="btn-icon" type="button" onclick="cModal('${modalId}')" title="Tutup">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
  </button>`;
}

function initAttendanceFilters() {
  const today = attToday();
  const month = attMonth();

  if (typeof dpSetVal === 'function') {
    if (!document.getElementById('att-date')?.value) dpSetVal('att-date', today);
    if (!document.getElementById('att-from')?.value) dpSetVal('att-from', today);
    if (!document.getElementById('att-to')?.value) dpSetVal('att-to', today);
  } else {
    if (!document.getElementById('att-date')?.value) document.getElementById('att-date').value = today;
    if (!document.getElementById('att-from')?.value) document.getElementById('att-from').value = today;
    if (!document.getElementById('att-to')?.value) document.getElementById('att-to').value = today;
  }

  const mSelect = document.getElementById('att-month');
  if (mSelect && !mSelect.options.length) {
    const now = new Date();
    const opts = [];
    for (let i = 0; i < 18; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${_ATT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
      opts.push(`<option value="${val}" ${val === month ? 'selected' : ''}>${label}</option>`);
    }
    mSelect.innerHTML = opts.join('');
  }
}

function onAttendanceSearch(val) {
  _attSearchQuery = (val || '').toLowerCase().trim();
  renderAttendanceCurrentTab();
}

function setAttendanceStatusFilter(status) {
  _attStatusFilter = status;
  renderAttendanceCurrentTab();
}

function switchAttendanceTab(tab, btn) {
  _attTab = tab;
  _attStatusFilter = 'all';
  _attSearchQuery = '';
  const sInput = document.getElementById('att-search');
  if (sInput) sInput.value = '';

  document.querySelectorAll('#att-tabs .ord-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  
  const dWrap = document.getElementById('att-date-wrap');
  const mWrap = document.getElementById('att-month-wrap');
  const rWrap = document.getElementById('att-range-wrap');
  const aBtn  = document.getElementById('att-apply-btn');

  if (dWrap) dWrap.classList.toggle('active', tab === 'daily');
  if (mWrap) mWrap.classList.toggle('active', tab === 'monthly');
  if (rWrap) rWrap.classList.toggle('active', tab === 'logs');
  if (aBtn)  aBtn.classList.toggle('active', tab === 'daily' || tab === 'logs');

  loadAttendance();
}

async function loadAttendance() {
  if (!hasPermission('absensi')) return;
  initAttendanceFilters();
  const body = document.getElementById('att-body');
  const summary = document.getElementById('att-summary');
  if (body) body.innerHTML = '<div class="att-loading"><span class="spinner u-va-m u-mr8"></span>Memuat data absensi...</div>';

  try {
    if (_attTab === 'daily') {
      const date = document.getElementById('att-date')?.value || attToday();
      ATT_DATA = await api('GET', `/attendance/report/daily?date=${date}`);
      renderAttendanceKPIs(ATT_DATA?.rows || [], 'daily');
      renderAttendanceChips('daily', ATT_DATA?.rows || []);
      if (summary) summary.textContent = `${ATT_DATA?.rows?.length || 0} personil`;
      renderAttendanceDaily(ATT_DATA?.rows || []);
    } else if (_attTab === 'monthly') {
      const month = document.getElementById('att-month')?.value || attMonth();
      ATT_DATA = await api('GET', `/attendance/report/monthly?month=${month}`);
      renderAttendanceKPIs(ATT_DATA?.rows || [], 'monthly');
      renderAttendanceChips('monthly', ATT_DATA?.rows || []);
      if (summary) summary.textContent = `${ATT_DATA?.rows?.length || 0} personil`;
      renderAttendanceMonthly(ATT_DATA?.rows || []);
    } else if (_attTab === 'logs') {
      const from = document.getElementById('att-from')?.value || attToday();
      const to = document.getElementById('att-to')?.value || from;
      ATT_DATA = await api('GET', `/attendance/logs?from=${from}&to=${to}`);
      renderAttendanceKPIs(ATT_DATA || [], 'logs');
      renderAttendanceChips('logs', ATT_DATA || []);
      if (summary) summary.textContent = `${ATT_DATA?.length || 0} log punch`;
      renderAttendanceLogs(ATT_DATA || []);
    } else if (_attTab === 'mapping') {
      ATT_DATA = await api('GET', '/attendance/mapping');
      renderAttendanceKPIs(ATT_DATA, 'mapping');
      renderAttendanceChips('mapping', ATT_DATA);
      if (summary) summary.textContent = `${ATT_DATA?.device_users?.length || 0} user mesin`;
      renderAttendanceMapping(ATT_DATA?.device_users || [], ATT_DATA?.employees || []);
    } else {
      ATT_DATA = await api('GET', '/attendance/devices');
      renderAttendanceKPIs(ATT_DATA, 'devices');
      renderAttendanceChips('devices', ATT_DATA);
      if (summary) summary.textContent = `${ATT_DATA?.devices?.length || 0} device`;
      renderAttendanceDevices(ATT_DATA?.devices || [], ATT_DATA?.recent_runs || []);
    }
  } catch (e) {
    if (body) body.innerHTML = `<div class="att-loading u-danger">${esc(e.message || 'Gagal memuat absensi')}</div>`;
  }
}

function renderAttendanceCurrentTab() {
  if (!ATT_DATA) return;
  if (_attTab === 'daily') {
    renderAttendanceChips('daily', ATT_DATA.rows || []);
    renderAttendanceDaily(ATT_DATA.rows || []);
  } else if (_attTab === 'monthly') {
    renderAttendanceChips('monthly', ATT_DATA.rows || []);
    renderAttendanceMonthly(ATT_DATA.rows || []);
  } else if (_attTab === 'logs') {
    renderAttendanceLogs(ATT_DATA || []);
  } else if (_attTab === 'mapping') {
    renderAttendanceChips('mapping', ATT_DATA);
    renderAttendanceMapping(ATT_DATA.device_users || [], ATT_DATA.employees || []);
  } else {
    renderAttendanceDevices(ATT_DATA.devices || [], ATT_DATA.recent_runs || []);
  }
}

// ── 1. EXECUTIVE KPI STAT CARDS ──────────────────────────────────────────

function renderAttendanceKPIs(data, tab) {
  const container = document.getElementById('att-kpi-container');
  if (!container) return;

  if (tab === 'daily') {
    const rows = Array.isArray(data) ? data : [];
    const total = rows.length;
    const onTime = rows.filter(r => r.status === 'present').length;
    const late = rows.filter(r => r.status === 'late').length;
    const incomplete = rows.filter(r => r.status === 'incomplete').length;

    container.innerHTML = `
      <div class="att-kpi-grid">
        <div class="att-kpi-tile acc">
          <div class="att-kpi-label">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            Total Tercatat
          </div>
          <div class="att-kpi-val acc">${total} <span class="att-kpi-unit">Personil</span></div>
          <div class="att-kpi-sub">Laporan kehadiran harian</div>
        </div>

        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>
            Tepat Waktu
          </div>
          <div class="att-kpi-val ok">${onTime} <span class="att-kpi-unit">(${total ? Math.round((onTime / total) * 100) : 0}%)</span></div>
          <div class="att-kpi-sub">Check-in sebelum jam batas</div>
        </div>

        <div class="att-kpi-tile warn">
          <div class="att-kpi-label">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            Terlambat
          </div>
          <div class="att-kpi-val warn">${late} <span class="att-kpi-unit">Karyawan</span></div>
          <div class="att-kpi-sub">Presensi melebihi batas waktu</div>
        </div>

        <div class="att-kpi-tile mut">
          <div class="att-kpi-label">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
            Belum Lengkap
          </div>
          <div class="att-kpi-val">${incomplete} <span class="att-kpi-unit">Log</span></div>
          <div class="att-kpi-sub">Tanpa check-out / 1 punch</div>
        </div>
      </div>
    `;
  } else if (tab === 'monthly') {
    const rows = Array.isArray(data) ? data : [];
    const totalPresent = rows.reduce((s, r) => s + (Number(r.present_days) || 0), 0);
    const totalLate = rows.reduce((s, r) => s + (Number(r.late_days) || 0), 0);
    const totalMins = rows.reduce((s, r) => s + (Number(r.total_minutes) || 0), 0);
    const totalHours = Math.round(totalMins / 60);

    container.innerHTML = `
      <div class="att-kpi-grid">
        <div class="att-kpi-tile acc">
          <div class="att-kpi-label">Karyawan Aktif</div>
          <div class="att-kpi-val acc">${rows.length} <span class="att-kpi-unit">Orang</span></div>
          <div class="att-kpi-sub">Rekap presensi bulanan</div>
        </div>
        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">Total Hari Hadir</div>
          <div class="att-kpi-val ok">${totalPresent} <span class="att-kpi-unit">Mandays</span></div>
          <div class="att-kpi-sub">Akumulasi kehadiran tim</div>
        </div>
        <div class="att-kpi-tile warn">
          <div class="att-kpi-label">Total Keterlambatan</div>
          <div class="att-kpi-val warn">${totalLate} <span class="att-kpi-unit">Kali</span></div>
          <div class="att-kpi-sub">Total akumulasi telat</div>
        </div>
        <div class="att-kpi-tile mut">
          <div class="att-kpi-label">Total Jam Kerja</div>
          <div class="att-kpi-val">${totalHours} <span class="att-kpi-unit">Jam Kerja</span></div>
          <div class="att-kpi-sub">Rata-rata ${rows.length ? Math.round(totalHours / rows.length) : 0} jam/orang</div>
        </div>
      </div>
    `;
  } else if (tab === 'mapping') {
    const deviceUsers = data?.device_users || [];
    const employees = data?.employees || [];
    const mapped = deviceUsers.filter(u => u.employee_id).length;
    const unmapped = deviceUsers.length - mapped;

    container.innerHTML = `
      <div class="att-kpi-grid">
        <div class="att-kpi-tile acc">
          <div class="att-kpi-label">User di Mesin</div>
          <div class="att-kpi-val acc">${deviceUsers.length} <span class="att-kpi-unit">ID Mesin</span></div>
          <div class="att-kpi-sub">Terdaftar pada terminal ZKTeco</div>
        </div>
        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">Sudah Terhubung</div>
          <div class="att-kpi-val ok">${mapped} <span class="att-kpi-unit">Akun</span></div>
          <div class="att-kpi-sub">Sinkron dengan akun karyawan ERP</div>
        </div>
        <div class="att-kpi-tile ${unmapped > 0 ? 'warn' : 'mut'}">
          <div class="att-kpi-label">Belum Dimapping</div>
          <div class="att-kpi-val ${unmapped > 0 ? 'warn' : ''}">${unmapped} <span class="att-kpi-unit">User</span></div>
          <div class="att-kpi-sub">Perlu dihubungkan ke karyawan</div>
        </div>
        <div class="att-kpi-tile mut">
          <div class="att-kpi-label">Total Akun ERP</div>
          <div class="att-kpi-val">${employees.length} <span class="att-kpi-unit">Karyawan</span></div>
          <div class="att-kpi-sub">Profil karyawan yang tersedia</div>
        </div>
      </div>
    `;
  } else if (tab === 'devices') {
    const devices = data?.devices || [];
    const runs = data?.recent_runs || [];
    const totalLogs = runs.reduce((s, r) => s + (Number(r.inserted_count) || 0), 0);

    container.innerHTML = `
      <div class="att-kpi-grid">
        <div class="att-kpi-tile acc">
          <div class="att-kpi-label">Terminal Fingerprint</div>
          <div class="att-kpi-val acc">${devices.length} <span class="att-kpi-unit">Mesin</span></div>
          <div class="att-kpi-sub">Hardware absensi terpasang</div>
        </div>
        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">Status Agent</div>
          <div class="att-kpi-val ok"><span class="att-status-dot online"></span> Standby</div>
          <div class="att-kpi-sub">Local Wi-Fi Agent / USB Import</div>
        </div>
        <div class="att-kpi-tile mut">
          <div class="att-kpi-label">Riwayat Sync</div>
          <div class="att-kpi-val">${runs.length} <span class="att-kpi-unit">Sesi</span></div>
          <div class="att-kpi-sub">Total batch tarikan log</div>
        </div>
        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">Total Log Masuk</div>
          <div class="att-kpi-val ok">${totalLogs} <span class="att-kpi-unit">Record</span></div>
          <div class="att-kpi-sub">Log tersimpan di cloud</div>
        </div>
      </div>
    `;
  } else {
    const logs = Array.isArray(data) ? data : [];
    container.innerHTML = `
      <div class="att-kpi-grid">
        <div class="att-kpi-tile acc">
          <div class="att-kpi-label">Total Log Punch</div>
          <div class="att-kpi-val acc">${logs.length} <span class="att-kpi-unit">Tap</span></div>
          <div class="att-kpi-sub">Data mentah penarikan mesin</div>
        </div>
        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">Karyawan Terdeteksi</div>
          <div class="att-kpi-val ok">${new Set(logs.map(l => l.device_user_id)).size} <span class="att-kpi-unit">User Mesin</span></div>
          <div class="att-kpi-sub">User unik yang melakukan scan</div>
        </div>
      </div>
    `;
  }
}

// ── 2. FILTER CHIPS ───────────────────────────────────────────────────────

function renderAttendanceChips(tab, rawData) {
  const wrap = document.getElementById('att-chips-wrap');
  if (!wrap) return;

  if (tab === 'daily') {
    const rows = Array.isArray(rawData) ? rawData : [];
    const nAll = rows.length;
    const nPresent = rows.filter(r => r.status === 'present').length;
    const nLate = rows.filter(r => r.status === 'late').length;
    const nInc = rows.filter(r => r.status === 'incomplete').length;
    const nAbsent = rows.filter(r => r.status === 'absent').length;
    const nLeave = rows.filter(r => r.status === 'leave' || r.status === 'sick' || r.status === 'permission').length;

    const chips = [
      ['all', 'Semua', nAll],
      ['present', 'Tepat Waktu', nPresent],
      ['late', 'Telat', nLate],
      ['incomplete', 'Belum Lengkap', nInc],
      ['absent', 'Tidak Hadir', nAbsent],
      ['leave', 'Cuti & Izin', nLeave],
    ];

    wrap.innerHTML = chips.map(([val, label, n]) => `
      <button class="keu-fchip ${_attStatusFilter === val ? 'on' : ''}" onclick="setAttendanceStatusFilter('${val}')">
        ${label} <span class="bl-fchip-n">${n}</span>
      </button>
    `).join('');
  } else if (tab === 'monthly') {
    const rows = Array.isArray(rawData) ? rawData : [];
    const nAll = rows.length;
    const nLate = rows.filter(r => (Number(r.late_days) || 0) > 0).length;
    const nInc = rows.filter(r => (Number(r.incomplete_days) || 0) > 0).length;
    const nLeave = rows.filter(r => (Number(r.leave_days) || 0) > 0).length;

    const chips = [
      ['all', 'Semua', nAll],
      ['late', 'Pernah Telat', nLate],
      ['incomplete', 'Ada Belum Lengkap', nInc],
      ['leave', 'Ada Cuti/Izin', nLeave],
    ];

    wrap.innerHTML = chips.map(([val, label, n]) => `
      <button class="keu-fchip ${_attStatusFilter === val ? 'on' : ''}" onclick="setAttendanceStatusFilter('${val}')">
        ${label} <span class="bl-fchip-n">${n}</span>
      </button>
    `).join('');
  } else if (tab === 'mapping') {
    const deviceUsers = rawData?.device_users || [];
    const nAll = deviceUsers.length;
    const nMapped = deviceUsers.filter(u => u.employee_id).length;
    const nUnmapped = nAll - nMapped;

    const chips = [
      ['all', 'Semua', nAll],
      ['mapped', 'Sudah Terhubung', nMapped],
      ['unmapped', 'Belum Dimapping', nUnmapped],
    ];

    wrap.innerHTML = chips.map(([val, label, n]) => `
      <button class="keu-fchip ${_attStatusFilter === val ? 'on' : ''}" onclick="setAttendanceStatusFilter('${val}')">
        ${label} <span class="bl-fchip-n">${n}</span>
      </button>
    `).join('');
  } else {
    wrap.innerHTML = '';
  }
}

// ── 3. TAB 1: HARIAN ──────────────────────────────────────────────────────

function renderAttendanceDaily(rows) {
  const body = document.getElementById('att-body');
  if (!body) return;

  let filtered = rows;
  if (_attStatusFilter !== 'all') {
    if (_attStatusFilter === 'leave') {
      filtered = filtered.filter(r => r.status === 'leave' || r.status === 'sick' || r.status === 'permission');
    } else {
      filtered = filtered.filter(r => r.status === _attStatusFilter);
    }
  }
  if (_attSearchQuery) {
    filtered = filtered.filter(r =>
      (r.employee_name || '').toLowerCase().includes(_attSearchQuery) ||
      String(r.device_user_id || '').toLowerCase().includes(_attSearchQuery)
    );
  }

  if (!rows.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/></svg>
        <div class="att-empty-title">Belum Ada Data Presensi</div>
        <div class="att-empty-desc">Tidak ada rekaman kehadiran untuk tanggal terpilih. Anda dapat menarik log dari mesin atau mengimport file XLS.</div>
      </div>`;
    return;
  }
  if (!filtered.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <div class="att-empty-title">Tidak Ada Hasil yang Cocok</div>
        <div class="att-empty-desc">Tidak ditemukan personil yang sesuai dengan kata kunci pencarian atau filter status terpilih.</div>
      </div>`;
    return;
  }

  body.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>ID Mesin</th>
            <th>Masuk (Check In)</th>
            <th>Pulang (Check Out)</th>
            <th>Total Durasi</th>
            <th>Status</th>
            <th class="tdr">Koreksi HR</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(r => `
            <tr>
              <td class="tdn">
                <div class="att-emp-cell">
                  ${attAvatar(r.employee_name)}
                  <div>
                    <div class="u-fw700 u-t13">${esc(r.employee_name || 'Karyawan')}</div>
                    <div class="u-t11 u-text3">User ID: ${esc(r.device_user_id)}</div>
                  </div>
                </div>
              </td>
              <td><span class="att-device-pill">${esc(r.device_user_id)}</span></td>
              <td>
                ${r.check_in
                  ? `<span class="att-time-pill ${r.status === 'late' ? 'late' : 'in'}">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                      ${attTime(r.check_in)}
                    </span>`
                  : '<span class="u-text3">—</span>'}
              </td>
              <td>
                ${r.check_out
                  ? `<span class="att-time-pill out">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 14 12 9 7 14"/><line x1="12" y1="9" x2="12" y2="21"/></svg>
                      ${attTime(r.check_out)}
                    </span>`
                  : '<span class="u-text3">—</span>'}
              </td>
              <td><span class="u-fw700">${attDuration(r.total_minutes)}</span></td>
              <td>${attStatusBadge(r.status)}</td>
              <td class="tdr">
                ${r.employee_id ? `<button class="btn btn-sm btn-ghost" onclick="openAttendanceAdjustment('${r.employee_id}','${r.date}','${r.status}')">Ubah</button>` : '—'}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── 4. TAB 2: BULANAN ─────────────────────────────────────────────────────

function renderAttendanceMonthly(rows) {
  const body = document.getElementById('att-body');
  if (!body) return;

  let filtered = rows;
  if (_attStatusFilter === 'late') {
    filtered = filtered.filter(r => (Number(r.late_days) || 0) > 0);
  } else if (_attStatusFilter === 'incomplete') {
    filtered = filtered.filter(r => (Number(r.incomplete_days) || 0) > 0);
  }
  if (_attSearchQuery) {
    filtered = filtered.filter(r =>
      (r.employee_name || '').toLowerCase().includes(_attSearchQuery) ||
      String(r.device_user_id || '').toLowerCase().includes(_attSearchQuery)
    );
  }

  if (!rows.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>
        <div class="att-empty-title">Belum Ada Rekap Bulanan</div>
        <div class="att-empty-desc">Tidak ada akumulasi data kehadiran untuk periode bulan yang dipilih.</div>
      </div>`;
    return;
  }
  if (!filtered.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <div class="att-empty-title">Tidak Ada Karyawan yang Cocok</div>
        <div class="att-empty-desc">Tidak ada personil yang sesuai dengan kriteria filter saat ini.</div>
      </div>`;
    return;
  }

  body.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>ID Mesin</th>
            <th class="tdr">Hari Hadir</th>
            <th class="tdr">Tidak Hadir</th>
            <th class="tdr">Telat</th>
            <th class="tdr">Belum Lengkap</th>
            <th class="tdr">Total Durasi</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(r => {
            const late = Number(r.late_days) || 0;
            const inc  = Number(r.incomplete_days) || 0;
            return `
            <tr>
              <td class="tdn">
                <div class="att-emp-cell">
                  ${attAvatar(r.employee_name)}
                  <div>
                    <div class="u-fw700 u-t13">${esc(r.employee_name || 'Karyawan')}</div>
                    <div class="u-t11 u-text3">User ID: ${esc(r.device_user_id)}</div>
                  </div>
                </div>
              </td>
              <td><span class="att-device-pill">${esc(r.device_user_id)}</span></td>
              <td class="tdr u-fw700 u-accent">${Number(r.present_days) || 0} hari</td>
              <td class="tdr u-fw600 ${Number(r.absent_days) > 0 ? 'u-danger' : 'u-text3'}">${Number(r.absent_days) || 0} hari</td>
              <td class="tdr u-fw600 ${late > 0 ? 'u-danger' : 'u-text3'}">${late} kali${r.late_minutes ? `<div class="u-t11">${r.late_minutes} menit</div>` : ''}</td>
              <td class="tdr ${inc > 0 ? 'u-warning' : 'u-text3'}">${inc} hari</td>
              <td class="tdr u-fw700">${attDuration(r.total_minutes)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── 5. TAB 3: LOG PUNCH ───────────────────────────────────────────────────

function renderAttendanceLogs(rows) {
  const body = document.getElementById('att-body');
  if (!body) return;

  let filtered = rows;
  if (_attSearchQuery) {
    filtered = filtered.filter(r =>
      String(r.device_user_id || '').toLowerCase().includes(_attSearchQuery) ||
      String(r.agent_device_id || '').toLowerCase().includes(_attSearchQuery)
    );
  }

  if (!rows.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        <div class="att-empty-title">Belum Ada Log Punch</div>
        <div class="att-empty-desc">Tidak ditemukan log rekaman tap mesin untuk rentang tanggal ini.</div>
      </div>`;
    return;
  }
  if (!filtered.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <div class="att-empty-title">Log Tidak Ditemukan</div>
        <div class="att-empty-desc">Tidak ada log punch yang cocok dengan kata kunci pencarian.</div>
      </div>`;
    return;
  }

  body.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Waktu Tap</th>
            <th>Terminal Device</th>
            <th>User Mesin</th>
            <th>Punch Index</th>
            <th>Status Code</th>
            <th>Metode Verify</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(r => `
            <tr>
              <td class="tdn u-fw600">${attDate(r.punch_time)}</td>
              <td><span class="att-device-pill">${esc(r.agent_device_id)}</span></td>
              <td><span class="u-fw700">ID: ${esc(r.device_user_id)}</span></td>
              <td><span class="badge">${esc(r.punch || '0')}</span></td>
              <td><span class="u-text3">${esc(r.status || '—')}</span></td>
              <td><span class="badge badge-ghost">${esc(r.verify_type === '1' ? 'Fingerprint' : (r.verify_type || '—'))}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── 6. TAB 4: MAPPING KARYAWAN ───────────────────────────────────────────

function renderAttendanceMapping(deviceUsers, employees) {
  const body = document.getElementById('att-body');
  if (!body) return;

  let filtered = deviceUsers;
  if (_attStatusFilter === 'mapped') {
    filtered = filtered.filter(u => u.employee_id);
  } else if (_attStatusFilter === 'unmapped') {
    filtered = filtered.filter(u => !u.employee_id);
  }
  if (_attSearchQuery) {
    filtered = filtered.filter(u =>
      (u.name || '').toLowerCase().includes(_attSearchQuery) ||
      String(u.device_user_id || '').toLowerCase().includes(_attSearchQuery)
    );
  }

  if (!deviceUsers.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        <div class="att-empty-title">Belum Ada User Mesin</div>
        <div class="att-empty-desc">Jalankan sinkronisasi agent Wi-Fi atau import file XLS dari USB mesin ZKTeco untuk memuat daftar user.</div>
      </div>`;
    return;
  }
  if (!filtered.length) {
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <div class="att-empty-title">Data Mapping Tidak Ditemukan</div>
        <div class="att-empty-desc">Tidak ada user mesin yang cocok dengan filter mapping saat ini.</div>
      </div>`;
    return;
  }

  const bootstrap = deviceUsers.some(u => !u.employee_id) ? `
    <div class="hr-note u-mb12 u-dflex u-aic u-jcsb u-g8">
      <span>Profil HR yang belum ada dapat dibuat dari nama di mesin. Gaji, NIK, status kerja, dan kuota tetap perlu diperiksa di modul HR.</span>
      <button class="btn btn-sm btn-ghost" onclick="bootstrapAttendanceEmployees()">Buat &amp; Mapping Otomatis</button>
    </div>` : '';

  body.innerHTML = `
    ${bootstrap}
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Nama di Mesin</th>
            <th>ID Mesin</th>
            <th>Terminal Device</th>
            <th>Status Terhubung</th>
            <th>Hubungkan ke Karyawan ERP</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(u => {
            const options = ['<option value="">— Belum dimapping —</option>'].concat(
              employees.map(a => `<option value="${a.id}" ${a.id === u.employee_id ? 'selected' : ''}>${esc(a.nama || a.app_users?.nama || a.nik || 'Karyawan')} (${esc(a.nik || 'tanpa NIK')})</option>`)
            ).join('');
            const isMapped = !!u.employee_id;

            return `
            <tr>
              <td class="tdn">
                <div class="att-emp-cell">
                  ${attAvatar(u.name)}
                  <div>
                    <div class="u-fw700 u-t13">${esc(u.name || 'User Fingerprint')}</div>
                    <div class="u-t11 u-text3">Terminal: ${esc(u.agent_device_id || 'ZKTeco')}</div>
                  </div>
                </div>
              </td>
              <td><span class="att-device-pill">ID: ${esc(u.device_user_id)}</span></td>
              <td>${esc(u.agent_device_id)}</td>
              <td>
                ${isMapped
                  ? '<span class="badge att-badge-ok">Terhubung</span>'
                  : '<span class="badge att-badge-warn">Belum Dimapping</span>'}
              </td>
              <td>
                <select class="inp att-map-select" onchange="saveAttendanceMapping('${u.id}', this.value)">
                  ${options}
                </select>
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function saveAttendanceMapping(id, employeeId) {
  try {
    await api('PUT', '/attendance/mapping', { id, employee_id: employeeId || null });
    toast('Mapping tersimpan dan log lama diperbarui', 'success');
    await loadAttendance();
  } catch (e) {
    toast(e.message || 'Gagal simpan mapping', 'error');
  }
}

async function bootstrapAttendanceEmployees() {
  try {
    const result = await api('POST', '/attendance/bootstrap-employees', {});
    toast(`${result.created} profil dibuat, ${result.mapped} ID mesin dimapping${result.skipped ? `, ${result.skipped} dilewati` : ''}`, result.skipped ? 'info' : 'success');
    await loadAttendance();
  } catch (e) { toast(e.message || 'Gagal membuat profil dari user mesin', 'error'); }
}

function _attendanceModal(id, html, size = 'att-modal-md') {
  let modal = document.getElementById(id);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = id;
    modal.className = 'overlay';
    document.body.appendChild(modal);
  }
  modal.innerHTML = `<div class="modal ${size}">${html}</div>`;
  oModal(id);
}

function openAttendanceAdjustment(employeeId, date, currentStatus) {
  const statuses = [
    ['present', 'Tepat waktu'], ['late', 'Terlambat'], ['incomplete', 'Punch belum lengkap'],
    ['leave', 'Cuti'], ['sick', 'Sakit'], ['permission', 'Izin'], ['duty', 'Dinas'],
    ['absent', 'Tidak hadir'], ['off', 'Libur khusus karyawan'],
  ];
  const options = statuses.map(([value, label]) =>
    `<option value="${value}" ${value === currentStatus ? 'selected' : ''}>${label}</option>`
  ).join('');
  _attendanceModal('m-att-adjustment', `
    <div class="mhd"><div class="mtitle">Koreksi Kehadiran ${esc(date)}</div>${attCloseBtn('m-att-adjustment')}</div>
    <form class="att-modal-body" onsubmit="saveAttendanceAdjustment(event,'${employeeId}','${date}')">
      <div class="u-mb12"><label class="lbl">Status hasil verifikasi HR</label><select class="inp u-w100" id="att-adjust-status">${options}</select></div>
      <div class="u-mb16"><label class="lbl">Catatan koreksi</label><textarea class="inp u-w100" id="att-adjust-note" rows="3" required placeholder="Contoh: dinas luar atau mesin gagal membaca sidik jari"></textarea></div>
      <div class="att-foot">
        <button type="button" class="btn btn-ghost" onclick="removeAttendanceAdjustment('${employeeId}','${date}')">Pakai Data Mesin</button>
        <button type="submit" class="btn btn-acc">Simpan Koreksi</button>
      </div>
    </form>`);
}

async function saveAttendanceAdjustment(event, employeeId, date) {
  event.preventDefault();
  try {
    await api('PUT', '/attendance/adjustments', {
      employee_id: employeeId,
      attendance_date: date,
      status: document.getElementById('att-adjust-status').value,
      note: document.getElementById('att-adjust-note').value,
    });
    cModal('m-att-adjustment');
    toast('Koreksi kehadiran disimpan', 'success');
    loadAttendance();
  } catch (e) { toast(e.message || 'Gagal menyimpan koreksi', 'error'); }
}

async function removeAttendanceAdjustment(employeeId, date) {
  try {
    await api('DELETE', `/attendance/adjustments?employee_id=${encodeURIComponent(employeeId)}&date=${date}`);
    cModal('m-att-adjustment');
    toast('Koreksi dihapus; status kembali mengikuti mesin', 'success');
    loadAttendance();
  } catch (e) { toast(e.message || 'Gagal menghapus koreksi', 'error'); }
}

async function openAttendancePolicyModal() {
  try {
    const year = new Date().getFullYear();
    const [policy, calendar] = await Promise.all([
      api('GET', '/attendance/policy'),
      api('GET', `/attendance/calendar?from=${year}-01-01&to=${year}-12-31`),
    ]);
    const calendarRows = (calendar || []).map(row => `
      <div class="u-dflex u-aic u-jcsb u-g8 u-mb8">
        <span><strong>${esc(row.calendar_date)}</strong> · ${row.day_type === 'holiday' ? 'Libur' : 'Hari kerja'}${row.name ? ` · ${esc(row.name)}` : ''}</span>
        <button type="button" class="btn btn-sm btn-ghost" onclick="removeAttendanceCalendarDay('${row.calendar_date}')">Hapus</button>
      </div>`).join('') || '<div class="u-text3 u-t12">Belum ada pengecualian kalender tahun ini.</div>';
    _attendanceModal('m-att-policy', `
      <div class="mhd"><div class="mtitle">Kebijakan Kehadiran &amp; Payroll</div>${attCloseBtn('m-att-policy')}</div>
      <form class="att-modal-body" onsubmit="saveAttendancePolicy(event)">
        <div class="hr-form-grid">
          <div><label class="lbl">Jam Masuk</label><input class="inp u-w100" id="att-policy-start" type="time" value="${esc(policy.attendance_start_time || '08:00')}"></div>
          <div><label class="lbl">Toleransi Telat (menit)</label><input class="inp u-w100" id="att-policy-grace" type="number" min="0" max="240" value="${Number(policy.attendance_grace_minutes) || 0}"></div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Hari Kerja / Minggu</label><input class="inp u-w100" id="att-policy-workdays" type="number" min="1" max="7" value="${Number(policy.payroll_workdays_per_week) || 6}"></div>
          <div><label class="lbl">Potongan / Menit Telat</label><input class="inp u-w100" id="att-policy-late-rate" type="number" min="0" value="${Number(policy.attendance_late_deduction_per_minute) || 0}"></div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Reward Bulanan Tanpa Telat</label><input class="inp u-w100" id="att-policy-reward" type="number" min="0" value="${Number(policy.attendance_punctual_reward) || 0}"></div>
          <div><label class="lbl">Minimum Hari Hadir untuk Reward</label><input class="inp u-w100" id="att-policy-min-days" type="number" min="1" max="31" value="${Number(policy.attendance_punctual_min_days) || 1}"></div>
        </div>
        <label class="u-dflex u-aic u-g8 u-mb16"><input id="att-policy-use-leave" type="checkbox" ${policy.attendance_absence_consumes_leave !== false ? 'checked' : ''}><span>Ketidakhadiran tanpa alasan memakai kuota cuti sebelum memotong gaji</span></label>
        <div class="hr-note u-mb16">Nominal nol berarti aturan tersebut belum aktif. Payroll hanya menerapkan aturan kepada profil yang sudah dimapping ke ID mesin.</div>
        <div class="hr-section">Pengecualian Kalender Kerja</div>
        <div class="hr-form-grid">
          <div>
            <label class="lbl">Tanggal</label>
            <div class="dp-wrap u-w100" id="att-policy-date-wrap"><div class="dp-trigger u-w100" id="att-policy-date-trigger" onclick="dpToggle('att-policy-date')"><span class="dp-val ph" id="att-policy-date-label">Pilih tanggal</span></div><input type="hidden" id="att-policy-date"></div>
          </div>
          <div><label class="lbl">Jenis Hari</label><select class="inp u-w100" id="att-policy-day-type"><option value="holiday">Libur perusahaan</option><option value="workday">Hari kerja tambahan</option></select></div>
        </div>
        <div class="u-dflex u-g8 u-mb16"><input class="inp u-w100" id="att-policy-day-name" placeholder="Nama hari/libur"><button type="button" class="btn btn-ghost" onclick="saveAttendanceCalendarDay()">Tambahkan</button></div>
        <div class="u-mb16">${calendarRows}</div>
        <div class="att-foot"><button type="button" class="btn btn-ghost" onclick="cModal('m-att-policy')">Batal</button><button type="submit" class="btn btn-acc">Simpan Kebijakan</button></div>
      </form>`, 'att-modal-lg');
    if (typeof dpInitFromEl === 'function') dpInitFromEl('att-policy-date', { ph: 'Pilih tanggal' });
  } catch (e) { toast(e.message || 'Gagal memuat kebijakan kehadiran', 'error'); }
}

async function saveAttendancePolicy(event) {
  event.preventDefault();
  try {
    await api('PUT', '/attendance/policy', {
      attendance_start_time: document.getElementById('att-policy-start').value,
      attendance_grace_minutes: Number(document.getElementById('att-policy-grace').value),
      payroll_workdays_per_week: Number(document.getElementById('att-policy-workdays').value),
      attendance_late_deduction_per_minute: Number(document.getElementById('att-policy-late-rate').value),
      attendance_punctual_reward: Number(document.getElementById('att-policy-reward').value),
      attendance_punctual_min_days: Number(document.getElementById('att-policy-min-days').value),
      attendance_absence_consumes_leave: document.getElementById('att-policy-use-leave').checked,
    });
    cModal('m-att-policy');
    toast('Kebijakan kehadiran berhasil disimpan', 'success');
    loadAttendance();
  } catch (e) { toast(e.message || 'Gagal menyimpan kebijakan', 'error'); }
}

async function saveAttendanceCalendarDay() {
  const date = document.getElementById('att-policy-date')?.value;
  if (!date) return toast('Pilih tanggal kalender', 'error');
  try {
    await api('PUT', '/attendance/calendar', {
      calendar_date: date,
      day_type: document.getElementById('att-policy-day-type').value,
      name: document.getElementById('att-policy-day-name').value,
    });
    toast('Kalender kerja diperbarui', 'success');
    openAttendancePolicyModal();
  } catch (e) { toast(e.message || 'Gagal menyimpan kalender', 'error'); }
}

async function removeAttendanceCalendarDay(date) {
  try {
    await api('DELETE', `/attendance/calendar?date=${date}`);
    toast('Pengecualian kalender dihapus', 'success');
    openAttendancePolicyModal();
  } catch (e) { toast(e.message || 'Gagal menghapus kalender', 'error'); }
}

// ── 7. TAB 5: STATUS DEVICE & SYNC HISTORY ────────────────────────────────

function renderAttendanceDevices(devices, runs) {
  const body = document.getElementById('att-body');
  if (!body) return;

  const deviceRows = devices.length ? devices.map(d => `
    <tr>
      <td class="tdn">
        <div class="u-dflex u-aic u-g8">
          <span class="att-status-dot online"></span>
          <span class="u-fw700">${esc(d.name)}</span>
        </div>
      </td>
      <td><span class="badge">${esc(d.connection_type || 'TCP/IP')}</span></td>
      <td><span class="att-device-pill">${esc(d.ip)}:${esc(d.port)}</span></td>
      <td><span class="badge att-badge-ok">${esc(d.status || 'Active')}</span></td>
      <td><span class="u-text2">${attDate(d.last_sync_at)}</span></td>
    </tr>
  `).join('') : '<tr><td colspan="5" class="att-empty-desc u-tc">Belum ada terminal device terdaftar.</td></tr>';

  const runRows = runs.length ? runs.map(r => `
    <tr>
      <td class="tdn">${attDate(r.created_at)}</td>
      <td><span class="att-device-pill">${esc(r.agent_device_id)}</span></td>
      <td class="tdr u-fw600">${Number(r.log_count) || 0}</td>
      <td class="tdr u-fw700 u-success">${Number(r.inserted_count) || 0}</td>
      <td class="tdr u-text3">${Number(r.duplicate_count) || 0}</td>
      <td><span class="badge">${esc(r.status || 'OK')}</span></td>
    </tr>
  `).join('') : '<tr><td colspan="6" class="att-empty-desc u-tc">Belum ada riwayat sesi sinkronisasi.</td></tr>';

  body.innerHTML = `
    <div class="att-sec-title">Daftar Mesin Fingerprint</div>
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Nama Terminal</th>
            <th>Koneksi</th>
            <th>IP Address &amp; Port</th>
            <th>Status</th>
            <th>Sync Terakhir</th>
          </tr>
        </thead>
        <tbody>${deviceRows}</tbody>
      </table>
    </div>

    <div class="att-sec-title-mt">Riwayat Sinkronisasi Terbaru</div>
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Waktu Tarik</th>
            <th>Device</th>
            <th class="tdr">Total Log</th>
            <th class="tdr">Data Baru</th>
            <th class="tdr">Duplikat</th>
            <th>Status Batch</th>
          </tr>
        </thead>
        <tbody>${runRows}</tbody>
      </table>
    </div>
  `;
}

// ── 8. EXPORT ─────────────────────────────────────────────────────────────

function currentAttendanceRowsForExport() {
  if (_attTab === 'daily') {
    return [['Karyawan', 'Device User', 'Masuk', 'Pulang', 'Durasi Menit', 'Status']]
      .concat((ATT_DATA?.rows || []).map(r => [r.employee_name, r.device_user_id, attDate(r.check_in), attDate(r.check_out), r.total_minutes, r.status]));
  }
  if (_attTab === 'monthly') {
    return [['Karyawan', 'Device User', 'Hari Hadir', 'Tidak Hadir', 'Telat', 'Menit Telat', 'Belum Lengkap', 'Cuti/Izin', 'Total Menit']]
      .concat((ATT_DATA?.rows || []).map(r => [r.employee_name, r.device_user_id, r.present_days, r.absent_days, r.late_days, r.late_minutes, r.incomplete_days, r.leave_days, r.total_minutes]));
  }
  if (_attTab === 'logs') {
    return [['Waktu', 'Device', 'Device User', 'Punch', 'Status', 'Verify']]
      .concat((ATT_DATA || []).map(r => [attDate(r.punch_time), r.agent_device_id, r.device_user_id, r.punch, r.status, r.verify_type]));
  }
  return [];
}

function exportAttendanceCSV() {
  const rows = currentAttendanceRowsForExport();
  if (!rows.length) return toast('Tab ini belum mendukung export data', 'error');
  const csv = rows.map(row => row.map(v => {
    const s = v == null ? '' : String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `absensi-${_attTab}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast('Export CSV berhasil disimpan', 'success');
}

async function exportAttendanceExcel() {
  const rows = currentAttendanceRowsForExport();
  if (!rows.length) return toast('Tab ini belum mendukung export data', 'error');
  await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = rows[0].map((h) => ({ wch: Math.max(String(h).length + 4, 14) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Absensi');
  XLSX.writeFile(wb, `absensi-${_attTab}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  toast('Export Excel berhasil diunduh', 'success');
}

// ── 9. IMPORT XLS ZKTECO ──────────────────────────────────────────────────

function parseZktecoAttendanceRows(rows) {
  // Ekstrak rentang dari R3 col2: "2026-05-11 ~ 2026-05-16".
  // Rentang boleh melintasi bulan; header hari tidak lagi dibatasi enam kolom.
  const rangeStr = String(rows[2]?.[2] || '');
  const rangeDates = rangeStr.match(/\d{4}-\d{2}-\d{2}/g) || [];
  if (!rangeDates.length) throw new Error('Format tanggal tidak dikenali di sheet Lap. Log Absen');
  const start = rangeDates[0];
  const end = rangeDates[1] || rangeDates[0];
  const startMs = new Date(`${start}T12:00:00Z`).getTime();
  const endMs = new Date(`${end}T12:00:00Z`).getTime();

  const dateColumns = [];
  let cursor = startMs;
  (rows[3] || []).forEach((raw, columnIndex) => {
    const dayNumber = Number(raw);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) return;
    while (cursor <= endMs && new Date(cursor).getUTCDate() !== dayNumber) cursor += 86400000;
    if (cursor <= endMs) {
      dateColumns.push({ columnIndex, date: new Date(cursor).toISOString().slice(0, 10) });
      cursor += 86400000;
    }
  });
  if (!dateColumns.length) throw new Error('Kolom tanggal tidak ditemukan di sheet Lap. Log Absen');

  // Parse employee blocks: mulai R5 (index 4), berpasangan header+data
  const logs = [];
  for (let i = 4; i < rows.length - 1; i += 2) {
    const hdr  = rows[i];
    const data = rows[i + 1] || [];
    if (hdr[0] !== 'ID:') continue;
    const uid  = String(hdr[2] || '').trim();
    const name = String(hdr[10] || '').trim();
    if (!uid) continue;

    for (const dateColumn of dateColumns) {
      const cell  = String(data[dateColumn.columnIndex] || '').replace(/\s/g, '');
      if (!cell) continue;
      const punches = cell.match(/\d{1,2}:\d{2}/g) || [];
      punches.forEach((p, pi) => {
        const normalizedTime = p.padStart(5, '0');
        if (!/^\d{2}:\d{2}$/.test(normalizedTime)) return;
        const punchTime = `${dateColumn.date}T${normalizedTime}:00+07:00`;
        logs.push({
          device_user_id: uid,
          employee_name:  name,
          punch_time:     new Date(punchTime).toISOString(),
          punch:          String(pi),
          status:         '0',
          verify_type:    '1', // fingerprint
          raw:            { uid, name, date: dateColumn.date, time: normalizedTime, punch_index: pi },
        });
      });
    }
  }

  return { logs, start, end, dateColumns: dateColumns.length };
}

async function importZktecoXls(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);

  toast('Membaca file XLS ZKTeco...', 'info');
  const buf  = await file.arrayBuffer();
  const wb   = XLSX.read(buf, { type: 'array' });
  const ws   = wb.Sheets['Lap. Log Absen'];
  if (!ws) return toast('Sheet "Lap. Log Absen" tidak ditemukan. Pastikan file dari mesin ZKTeco.', 'error');

  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  let parsed;
  try { parsed = parseZktecoAttendanceRows(rows); }
  catch (e) { return toast(e.message || 'Format XLS ZKTeco tidak dikenali', 'error'); }
  const { logs } = parsed;

  if (!logs.length) return toast('Tidak ada data punch ditemukan di file', 'error');

  openImportConfirmModal(logs, parsed);
}

function openImportConfirmModal(logs, meta = {}) {
  const uniqueUsers = new Set(logs.map(l => l.device_user_id)).size;
  const html = `
    <div class="mhd">
      <div class="mtitle">Konfirmasi Import Data Absensi</div>
      ${attCloseBtn('m-att-confirm')}
    </div>
    <div class="att-modal-body">
      <p class="u-mb12">Ditemukan <strong>${logs.length}</strong> record punch dari <strong>${uniqueUsers}</strong> personil pada file XLS ZKTeco.</p>
      <div class="att-code-box">
        <div>• Total Record: <strong class="u-accent">${logs.length} tap</strong></div>
        <div>• Jumlah Karyawan: <strong class="u-text">${uniqueUsers} orang</strong></div>
        ${meta.start ? `<div>• Periode: <strong class="u-text">${esc(meta.start)} s/d ${esc(meta.end)}</strong> (${meta.dateColumns} kolom hari)</div>` : ''}
      </div>
      <p class="u-t12 u-text3 u-mb16">Data yang sudah ada (duplikat) otomatis dilewati dan tidak akan disimpan ganda.</p>
      <div class="att-foot">
        <button type="button" class="btn btn-ghost u-mr8" onclick="cModal('m-att-confirm')">Batal</button>
        <button type="button" class="btn btn-acc" onclick="executeImportZkteco(${JSON.stringify(logs).replace(/"/g, '&quot;')})">Simpan ke Server</button>
      </div>
    </div>
  `;

  let m = document.getElementById('m-att-confirm');
  if (!m) {
    m = document.createElement('div');
    m.id = 'm-att-confirm';
    m.className = 'overlay';
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="modal att-modal-md">${html}</div>`;
  oModal('m-att-confirm');
}

async function executeImportZkteco(logs) {
  cModal('m-att-confirm');
  toast(`Mengupload ${logs.length} record...`, 'info');
  try {
    const res = await api('POST', '/attendance/import-xls', {
      agent_device_id: 'zkteco-xls-import',
      device_name: 'ZKTeco XLS Import',
      logs,
    });
    if (!res) return;
    toast(`Import berhasil: ${res.inserted} baru, ${res.duplicates} duplikat dari ${res.total} record`, 'success');
    loadAttendance();
  } catch (e) {
    toast(e.message || 'Gagal import file XLS', 'error');
  }
}

// ── 10. MODAL: PANDUAN AGENT WI-FI ─────────────────────────────────────────

function showLocalAgentInfoModal() {
  const html = `
    <div class="mhd">
      <div class="mtitle">Panduan Sync Wi-Fi Local Agent (Non-ADMS)</div>
      ${attCloseBtn('m-agent-info')}
    </div>
    <div class="att-modal-body">
      <p class="u-mb12">Untuk mesin fingerprint ZKTeco Non-ADMS yang terhubung ke Wi-Fi kantor, jalankan <strong>Local Agent Script</strong> di Laptop/PC Kantor.</p>
      
      <div class="att-code-box">
        <div class="att-code-title"># Opsi 1: PowerShell (Windows)</div>
        <div class="att-code-cmd">$env:DEVICE_IP="192.168.1.201"; node scripts/attendance-agent.js</div>
        <div class="att-code-title-sub"># Opsi 2: Command Prompt (CMD)</div>
        <div class="att-code-cmd">set DEVICE_IP=192.168.1.201 &amp;&amp; node scripts/attendance-agent.js</div>
        <div class="att-code-title-sub"># Opsi 3: Python</div>
        <div class="att-code-cmd">$env:DEVICE_IP="192.168.1.201"; python scripts/attendance-agent.py</div>
      </div>

      <ul class="att-modal-list">
        <li>Agent akan otomatis terhubung ke IP mesin di jaringan lokal Wi-Fi kantor via Port TCP 4370.</li>
        <li>Setiap 30 detik, log punch baru ditarik dan di-push otomatis ke Cloud Database Lacos ERP.</li>
      </ul>

      <div class="att-foot">
        <button class="btn btn-acc" onclick="cModal('m-agent-info')">Selesai</button>
      </div>
    </div>
  `;

  let m = document.getElementById('m-agent-info');
  if (!m) {
    m = document.createElement('div');
    m.id = 'm-agent-info';
    m.className = 'overlay';
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="modal att-modal-lg">${html}</div>`;
  oModal('m-agent-info');
}

window.showLocalAgentInfoModal = showLocalAgentInfoModal;
window.onAttendanceSearch = onAttendanceSearch;
window.setAttendanceStatusFilter = setAttendanceStatusFilter;
window.executeImportZkteco = executeImportZkteco;
window.openAttendancePolicyModal = openAttendancePolicyModal;
window.bootstrapAttendanceEmployees = bootstrapAttendanceEmployees;
window.openAttendanceAdjustment = openAttendanceAdjustment;
window.saveAttendanceAdjustment = saveAttendanceAdjustment;
window.removeAttendanceAdjustment = removeAttendanceAdjustment;
window.saveAttendancePolicy = saveAttendancePolicy;
window.saveAttendanceCalendarDay = saveAttendanceCalendarDay;
window.removeAttendanceCalendarDay = removeAttendanceCalendarDay;
window.parseZktecoAttendanceRows = parseZktecoAttendanceRows;
