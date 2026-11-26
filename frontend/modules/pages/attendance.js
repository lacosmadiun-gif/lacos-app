// ── MODUL ABSENSI & PRESENSI ──────────────────────────────────────────────
let _attTab = 'daily';
let ATT_DATA = null;
let _attSearchQuery = '';
let _attStatusFilter = 'all';

const _ATT_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

// Tanggal & jam selalu WIB. `toISOString()` adalah UTC: pukul 00.00–07.00 WIB
// tanggal default dulu masih kemarin, dan jam tap mengikuti zona browser.
function attToday() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}
function attMonth() {
  return attToday().slice(0, 7);
}
function attTime(v) {
  if (!v) return '—';
  return new Date(v).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
}
/** ISO → 'HH:MM' WIB untuk input type="time" */
function attTimeInput(v) {
  if (!v) return '';
  const d = new Date(new Date(v).getTime() + 7 * 3600000);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(11, 16);
}
function attDate(v) {
  if (!v) return '—';
  return new Date(v).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
}
function attDay(v) {
  if (!v) return '—';
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('id-ID', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}

// ── IZIN (eksak, cermin worker/modules/hr-common.js) ──────────────────────
// absensi:view        → Absensi Saya (data diri sendiri)
// absensi:import      → impor XLS mesin saja (CS)
// absensi:manage_all  → semua tab pengelolaan
// absensi:edit_clock  → isi jam masuk/pulang saat koreksi
function attPerms() {
  return (typeof _userPermissions !== 'undefined' && Array.isArray(_userPermissions)) ? _userPermissions : [];
}
function attHas(key) {
  const perms = attPerms();
  if (perms.includes('all') || perms.includes(key)) return true;
  const i = key.indexOf(':');
  return i > 0 && perms.includes(key.slice(0, i));
}
function attCaps() {
  const editClock = attHas('absensi:edit_clock');
  const manage = editClock || attHas('absensi:manage_all');
  const payrollProcess = attHas('hr:payroll_process');
  const payrollView = payrollProcess || attHas('hr:payroll_view');
  return {
    admin: attPerms().includes('all'),
    manage,
    editClock,
    import: manage || attHas('absensi:import'),
    self: manage || attHas('absensi:view'),
    policyView: manage || payrollView,
    policyEdit: payrollProcess,
    // Koreksi sakit/izin membebaskan hari kerja seperti cuti — keputusan pengelola cuti.
    leaveManage: attHas('hr:leave_manage'),
  };
}
function attIsMe(appUserId) {
  return Boolean(appUserId && typeof _currentUserId !== 'undefined' && appUserId === _currentUserId);
}
/** Nilai aman untuk argumen onclick — hanya karakter ID/tanggal */
function attArg(v) {
  return String(v ?? '').replace(/[^0-9A-Za-z_.:-]/g, '');
}

const ATT_MANAGE_TABS = ['daily', 'monthly', 'logs', 'selfie', 'mapping', 'devices'];
let _attPendingImport = null;
/** Baris kalender yang sedang tampil di modal Kalender Libur (untuk tombol Ubah) */
let _attCalendarRows = [];
/** Tahun yang sedang dibuka di Kalender Libur & daftar libur nasionalnya (GET /attendance/calendar/nasional) */
let _attCalYear = null;
let _attCalNasional = null;
/** Kebijakan yang sedang dibuka di modal (jam kerja untuk teks dasar potongan telat) */
let _attPolicy = null;
/** Batas baris tab Log di server (attendance-handler.js, rute logs maxRows) */
const ATT_LOG_LIMIT = 5000;

/** Tampilkan hanya tab & tombol yang sesuai izin */
function applyAttendanceAccess() {
  const c = attCaps();
  document.querySelectorAll('#att-tabs .ord-tab').forEach(btn => {
    btn.hidden = btn.dataset.tab === 'me' ? !c.self : !c.manage;
  });
  document.querySelectorAll('#page-absensi [data-att-manage]').forEach(el => { el.hidden = !c.manage; });
  document.querySelectorAll('#page-absensi [data-att-import]').forEach(el => { el.hidden = !c.import; });
  document.querySelectorAll('#page-absensi [data-att-policy]').forEach(el => { el.hidden = !c.policyView; });
  const allowed = (c.manage ? ATT_MANAGE_TABS : []).concat(c.self ? ['me'] : []);
  if (!allowed.includes(_attTab)) {
    _attTab = allowed[0] || 'me';
    document.querySelectorAll('#att-tabs .ord-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === _attTab));
  }
  const sub = document.querySelector('#page-absensi .psub');
  if (sub && !c.manage) sub.textContent = 'Riwayat kehadiran Anda dari mesin absensi dan koreksi HR';
  attSyncFilterGroups();
  return c;
}

function attSyncFilterGroups() {
  const tab = _attTab;
  document.getElementById('att-date-wrap')?.classList.toggle('active', tab === 'daily' || tab === 'selfie');
  document.getElementById('att-month-wrap')?.classList.toggle('active', tab === 'monthly' || tab === 'me');
  document.getElementById('att-range-wrap')?.classList.toggle('active', tab === 'logs');
  document.getElementById('att-apply-btn')?.classList.toggle('active', tab === 'daily' || tab === 'logs' || tab === 'selfie');
}

/** Rekap bulanan: ada hari cuti/izin (berbayar maupun tanpa gaji) */
function attHasLeaveDays(r) {
  return (Number(r?.leave_days) || 0) + (Number(r?.unpaid_leave_days) || 0) > 0;
}

/** Status yang dikelompokkan chip "Cuti & Izin" */
function attStatusGroup(status) {
  return ['leave', 'sick', 'permission', 'unpaid'].includes(status) ? 'leave' : status;
}
/** Penanda pulang cepat (jam pulang di Kebijakan) — tidak memotong gaji, menggugurkan reward */
function attEarlyLeave(r) {
  const n = Number(r?.early_leave_minutes) || 0;
  return n > 0 ? `<div class="u-t11 att-num-warn">Pulang cepat ${n} mnt</div>` : '';
}
/** Telat dari tap masuk walau statusnya bukan Telat (satu tap = Belum Lengkap, tapi jam masuknya telat) */
function attLateNote(r) {
  const n = Number(r?.late_minutes) || 0;
  return n > 0 && r.status !== 'late' ? `<div class="u-t11 att-num-warn">Telat ${n} mnt</div>` : '';
}
/** Lembur dari tombol Lembur di mesin (Kebijakan payroll: jam mulai lembur) */
function attOvertime(r) {
  const n = Number(r?.overtime_hours) || 0;
  return n > 0 ? `<div class="u-t11 att-num-ot">Lembur ${n} jam</div>` : '';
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
  return `<div class="att-avatar">${esc(initials)}</div>`;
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
  if (status === 'off' || status === 'holiday') {
    return `<span class="badge">Libur</span>`;
  }
  if (status === 'unpaid') {
    return `<span class="badge att-badge-warn">Cuti Tanpa Gaji</span>`;
  }
  if (status === 'untracked') {
    return `<span class="badge att-badge-mut" title="Belum dimapping ke ID mesin, atau hari sebelum tap pertamanya di mesin — tidak dihitung mangkir">Belum Terlacak</span>`;
  }
  if (status === 'no_data') {
    return `<span class="badge att-badge-mut" title="Tidak ada satu pun tap dari siapa pun hari itu — mesin/agent mati. Tidak dihitung mangkir; kalau memang libur, tandai di kalender.">Mesin Tanpa Data</span>`;
  }
  if (status === 'upcoming') {
    return `<span class="badge att-badge-mut">Belum Tap</span>`;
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
    const [cy, cm] = month.split('-').map(Number);
    const opts = [];
    for (let i = 0; i < 18; i++) {
      const d = new Date(Date.UTC(cy, cm - 1 - i, 1));
      const val = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = `${_ATT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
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
  attSyncFilterGroups();
  loadAttendance();
}

async function loadAttendance() {
  if (!hasPermission('absensi')) return;
  initAttendanceFilters();
  const caps = applyAttendanceAccess();
  const body = document.getElementById('att-body');
  const summary = document.getElementById('att-summary');
  if (!caps.self) {
    if (body) {
      body.innerHTML = caps.import
        ? '<div class="att-loading">Akun ini hanya untuk mengimpor file XLS dari mesin absensi — pakai tombol <b>Import XLS</b> di atas. Rekap & koreksi absensi dikelola HR.</div>'
        : '<div class="att-loading">Akun ini belum punya izin absensi. Minta admin memberi izin "Lihat Absensi Diri Sendiri".</div>';
    }
    return;
  }
  if (body) body.innerHTML = '<div class="att-loading"><span class="spinner att-spin"></span>Memuat data absensi...</div>';

  try {
    if (_attTab === 'me') {
      const month = document.getElementById('att-month')?.value || attMonth();
      ATT_DATA = await api('GET', `/attendance/me?month=${encodeURIComponent(month)}`);
      renderAttendanceKPIs(ATT_DATA, 'me');
      renderAttendanceChips('me', ATT_DATA?.rows || []);
      if (summary) summary.textContent = `${ATT_DATA?.rows?.length || 0} hari kerja`;
      renderAttendanceMe(ATT_DATA);
    } else if (_attTab === 'daily') {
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
    } else if (_attTab === 'selfie') {
      // Absen selfie (absen-selfie.js): foto + Wi-Fi kantor + lokasi per tap
      const date = document.getElementById('att-date')?.value || attToday();
      ATT_DATA = await api('GET', `/attendance/selfie/list?date=${date}`);
      const kpi = document.getElementById('att-kpi-container');
      if (kpi) kpi.innerHTML = '';
      const chips = document.getElementById('att-chips-wrap');
      if (chips) chips.innerHTML = '';
      if (summary) summary.textContent = `${ATT_DATA?.rows?.length || 0} absen selfie`;
      window.renderSelfieList?.(ATT_DATA?.rows || [], _attSearchQuery);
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
  if (_attTab === 'me') {
    renderAttendanceChips('me', ATT_DATA.rows || []);
    renderAttendanceMe(ATT_DATA);
  } else if (_attTab === 'selfie') {
    window.renderSelfieList?.(ATT_DATA.rows || [], _attSearchQuery);
  } else if (_attTab === 'daily') {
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

  if (tab === 'me') {
    const s = data?.summary || {};
    container.innerHTML = `
      <div class="att-kpi-grid">
        <div class="att-kpi-tile ok">
          <div class="att-kpi-label">Hari Hadir</div>
          <div class="att-kpi-val ok">${Number(s.present_days) || 0} <span class="att-kpi-unit">dari ${Number(data?.workdays) || 0} hari kerja</span></div>
          <div class="att-kpi-sub">Termasuk dinas & tap belum lengkap</div>
        </div>
        <div class="att-kpi-tile warn">
          <div class="att-kpi-label">Terlambat</div>
          <div class="att-kpi-val warn">${Number(s.late_days) || 0} <span class="att-kpi-unit">kali · ${Number(s.late_minutes) || 0} menit</span></div>
          <div class="att-kpi-sub">Dihitung dari jam masuk + toleransi</div>
        </div>
        <div class="att-kpi-tile mut">
          <div class="att-kpi-label">Tidak Hadir</div>
          <div class="att-kpi-val">${Number(s.absent_days) || 0} <span class="att-kpi-unit">hari</span></div>
          <div class="att-kpi-sub">Tanpa tap, cuti, maupun koreksi HR</div>
        </div>
        <div class="att-kpi-tile acc">
          <div class="att-kpi-label">Cuti &amp; Izin</div>
          <div class="att-kpi-val acc">${(Number(s.leave_days) || 0) + (Number(s.unpaid_leave_days) || 0)} <span class="att-kpi-unit">hari</span></div>
          <div class="att-kpi-sub">${Number(s.incomplete_days) || 0} hari tap belum lengkap</div>
        </div>
      </div>
    `;
    return;
  }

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

  if (tab === 'daily' || tab === 'me') {
    const rows = Array.isArray(rawData) ? rawData : [];
    const nAll = rows.length;
    const nPresent = rows.filter(r => r.status === 'present').length;
    const nLate = rows.filter(r => r.status === 'late').length;
    const nInc = rows.filter(r => r.status === 'incomplete').length;
    const nAbsent = rows.filter(r => r.status === 'absent').length;
    const nLeave = rows.filter(r => attStatusGroup(r.status) === 'leave').length;

    const nNoData = rows.filter(r => r.status === 'no_data').length;
    const chips = [
      ['all', 'Semua', nAll],
      ['present', 'Tepat Waktu', nPresent],
      ['late', 'Telat', nLate],
      ['incomplete', 'Belum Lengkap', nInc],
      ['absent', 'Tidak Hadir', nAbsent],
      ['leave', 'Cuti & Izin', nLeave],
    ];
    if (nNoData) chips.push(['no_data', 'Mesin Tanpa Data', nNoData]);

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
    const nLeave = rows.filter(attHasLeaveDays).length;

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
    filtered = filtered.filter(r => attStatusGroup(r.status) === _attStatusFilter);
  }
  if (_attSearchQuery) {
    filtered = filtered.filter(r =>
      (r.employee_name || '').toLowerCase().includes(_attSearchQuery) ||
      String(r.device_user_id || '').toLowerCase().includes(_attSearchQuery)
    );
  }

  // Tanggal libur: tidak ada baris karena bukan hari kerja — dulu tampil "Belum Ada Data Presensi".
  if (!rows.length && ATT_DATA?.workday === false) {
    const libur = ATT_DATA.libur || {};
    body.innerHTML = `
      <div class="att-empty-state">
        <svg class="att-empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/></svg>
        <div class="att-empty-title">${libur.kalender ? `Libur — ${esc(libur.nama || 'Libur perusahaan')}` : 'Bukan Hari Kerja'}</div>
        <div class="att-empty-desc">${libur.kalender ? 'Tanggal ini libur di Kalender Libur: tidak ada yang dihitung mangkir atau telat.' : 'Di luar hari kerja rutin (Kebijakan). Kalau kantor masuk hari ini, tandai sebagai hari kerja tambahan di Kalender Libur.'}</div>
      </div>`;
    return;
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
                    ${r.tracked === false
                  ? '<div class="u-t11 u-danger">Belum ada tap mesin (belum dimapping / sebelum tap pertama)</div>'
                  : `<div class="u-t11 u-text3">User ID: ${esc(r.device_user_id)}</div>`}
                  </div>
                </div>
              </td>
              <td><span class="att-device-pill">${esc(r.device_user_id)}</span></td>
              <td>
                ${r.check_in
                  ? `<span class="att-time-pill ${r.status === 'late' || Number(r.late_minutes) > 0 ? 'late' : 'in'}">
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
              <td>${attStatusBadge(r.status)}${attLateNote(r)}${attEarlyLeave(r)}${attOvertime(r)}</td>
              <td class="tdr">
                ${r.employee_id && (!attIsMe(r.app_user_id) || attCaps().admin)
                  ? `<button class="btn btn-sm btn-ghost" onclick="openAttendanceAdjustment('${attArg(r.employee_id)}','${attArg(r.date)}','${attArg(r.status)}')">Ubah</button>`
                  : (attIsMe(r.app_user_id) ? '<span class="u-t11 u-text3">Milik sendiri</span>' : '—')}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── 3b. TAB: ABSENSI SAYA ─────────────────────────────────────────────────

function renderAttendanceMe(data) {
  const body = document.getElementById('att-body');
  if (!body) return;
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  let filtered = _attStatusFilter === 'all' ? rows : rows.filter(r => attStatusGroup(r.status) === _attStatusFilter);
  if (_attSearchQuery) {
    filtered = filtered.filter(r => attDay(r.date).toLowerCase().includes(_attSearchQuery) || String(r.date).includes(_attSearchQuery));
  }
  const notTracked = data && data.tracked === false
    ? '<div class="hr-note u-mb12">Profil Anda belum dimapping ke ID mesin absensi, jadi hari tanpa data belum bisa dihitung. Minta HR memetakannya.</div>'
    : '';
  if (!rows.length) {
    body.innerHTML = `${notTracked}
      <div class="att-empty-state">
        <div class="att-empty-title">Belum Ada Hari Kerja</div>
        <div class="att-empty-desc">Belum ada hari kerja yang tercatat untuk bulan ini.</div>
      </div>`;
    return;
  }
  body.innerHTML = `
    ${notTracked}
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Masuk</th>
            <th>Pulang</th>
            <th>Durasi</th>
            <th>Status</th>
            <th>Catatan</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(r => `
            <tr>
              <td class="tdn u-fw600">${esc(attDay(r.date))}</td>
              <td>${r.check_in ? esc(attTime(r.check_in)) : '<span class="u-text3">—</span>'}</td>
              <td>${r.check_out ? esc(attTime(r.check_out)) : '<span class="u-text3">—</span>'}</td>
              <td>${attDuration(r.total_minutes)}</td>
              <td>${attStatusBadge(r.status)}${r.late_minutes ? `<div class="u-t11 u-text3">${Number(r.late_minutes)} menit</div>` : ''}${attEarlyLeave(r)}${attOvertime(r)}</td>
              <td class="u-t12">${esc(r.note || (r.source === 'adjustment' ? 'Koreksi HR' : ''))}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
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
  } else if (_attStatusFilter === 'leave') {
    // Dulu chip "Ada Cuti/Izin" menampilkan angka tapi tidak memfilter apa pun.
    filtered = filtered.filter(attHasLeaveDays);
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
                    ${r.tracked === false
                  ? '<div class="u-t11 u-danger">Belum ada tap mesin (belum dimapping / sebelum tap pertama)</div>'
                  : `<div class="u-t11 u-text3">User ID: ${esc(r.device_user_id)}</div>`}
                  </div>
                </div>
              </td>
              <td><span class="att-device-pill">${esc(r.device_user_id)}</span></td>
              <td class="tdr u-fw700 u-accent">${Number(r.present_days) || 0} hari${attOvertime(r)}</td>
              <td class="tdr u-fw600 ${Number(r.absent_days) > 0 ? 'u-danger' : 'u-text3'}">${Number(r.absent_days) || 0} hari</td>
              <td class="tdr u-fw600 ${late > 0 ? 'u-danger' : 'u-text3'}">${late} kali${Number(r.late_minutes) ? `<div class="u-t11">${Number(r.late_minutes)} menit</div>` : ''}${Number(r.early_leave_days) ? `<div class="u-t11 att-num-warn">pulang cepat ${Number(r.early_leave_days)}×</div>` : ''}</td>
              <td class="tdr ${inc > 0 ? 'att-num-warn' : 'u-text3'}">${inc} hari</td>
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

  // Server membatasi tab Log di 5.000 baris (urut terbaru) — rentang lebih panjang terpotong.
  const capped = rows.length >= ATT_LOG_LIMIT
    ? `<div class="hr-note u-mb12">Menampilkan ${ATT_LOG_LIMIT.toLocaleString('id-ID')} log terbaru saja — persempit rentang tanggal untuk melihat log yang lebih lama.</div>`
    : '';
  body.innerHTML = `
    ${capped}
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
    <div class="hr-note u-mb12 u-flex u-ac u-jsb u-g8">
      <span>Profil HR yang belum ada dapat dibuat dari nama di mesin. Profil baru bergaji 0 dan dilewati payroll sampai gaji, NIK, dan tanggal masuknya dilengkapi di modul HR.</span>
      <button class="btn btn-sm btn-ghost" onclick="bootstrapAttendanceEmployees(this)">Buat &amp; Mapping Otomatis</button>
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
            const today = attToday();
            const options = ['<option value="">— Belum dimapping —</option>'].concat(
              employees.map(a => {
                const exited = a.exit_date && String(a.exit_date).slice(0, 10) < today;
                return `<option value="${attArg(a.id)}" ${a.id === u.employee_id ? 'selected' : ''}>${esc(a.nama || a.app_users?.nama || a.nik || 'Karyawan')} (${esc(a.nik || 'tanpa NIK')})${exited ? ' — sudah keluar' : ''}</option>`;
              })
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
                <select class="inp att-map-select" onchange="saveAttendanceMapping('${attArg(u.id)}', this.value, this)">
                  ${options}
                </select>
                ${isMapped ? `<button class="btn btn-sm btn-ghost att-map-backfill" onclick="openMappingBackfillModal('${attArg(u.id)}')" title="Pindahkan log lama ID mesin ini ke karyawan terpilih">Pindahkan log lama</button>` : ''}
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

const _attBusy = new Set();

/** Satu aksi tidak boleh jalan dua kali bersamaan (dobel klik / Enter) */
async function attRun(key, btn, fn) {
  if (_attBusy.has(key)) return undefined;
  _attBusy.add(key);
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch {
    // api() sudah menampilkan pesan errornya lewat toast
    return undefined;
  } finally {
    _attBusy.delete(key);
    if (btn && btn.isConnected) btn.disabled = false;
  }
}

function attToastWarnings(warnings, okMsg) {
  const list = Array.isArray(warnings) ? warnings.filter(Boolean) : [];
  if (!list.length) { if (okMsg) toast(okMsg, 'success'); return; }
  toast(list.length === 1 ? list[0] : `${list[0]} (+${list.length - 1} catatan lain)`, 'warn');
}

/**
 * Simpan mapping. Log lama hanya dipindahkan kalau BELUM pernah dimapping —
 * PIN yang dipakai ulang tidak boleh membuat karyawan baru mewarisi absensi
 * karyawan lama. Untuk mengoreksi mapping yang salah, pakai "Pindahkan log lama".
 */
async function saveAttendanceMapping(id, employeeId, selectEl) {
  await attRun(`map:${id}`, selectEl, async () => {
    const res = await api('PUT', '/attendance/mapping', { id, employee_id: employeeId || null });
    if (!res) return;
    attToastWarnings(res.warnings, employeeId
      ? 'Mapping tersimpan. Log yang belum dimapping ikut diperbarui.'
      : 'Mapping dilepas. Riwayat lama tidak diubah.');
    await loadAttendance();
  });
}

function openMappingBackfillModal(id) {
  const u = (ATT_DATA?.device_users || []).find(x => x.id === id);
  if (!u || !u.employee_id) return;
  const emp = (ATT_DATA?.employees || []).find(e => e.id === u.employee_id);
  _attendanceModal('m-att-backfill', `
    <div class="mhd"><div class="mtitle">Pindahkan Log Lama</div>${attCloseBtn('m-att-backfill')}</div>
    <form class="att-modal-body" onsubmit="submitMappingBackfill(event,'${attArg(id)}')">
      <p class="u-mb12">Semua tap ID mesin <strong>${esc(u.device_user_id)}</strong> (${esc(u.name || 'tanpa nama')}) sejak tanggal di bawah akan dipindahkan ke <strong>${esc(emp?.nama || 'karyawan terpilih')}</strong>.</p>
      <div class="u-mb12">
        <label class="lbl">Berlaku sejak</label>
        <input type="date" class="inp u-w100" id="att-backfill-from" max="${attToday()}" required>
      </div>
      <p class="u-t12 u-text3 u-mb12">Pakai untuk memperbaiki mapping yang salah. Periode payroll yang sudah dibayar tidak berubah; yang sudah difinalisasi perlu difinalisasi ulang.</p>
      <div class="att-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-att-backfill')">Batal</button>
        <button type="submit" class="btn btn-acc">Pindahkan</button>
      </div>
    </form>`);
}

async function submitMappingBackfill(event, id) {
  event.preventDefault();
  const u = (ATT_DATA?.device_users || []).find(x => x.id === id);
  const from = document.getElementById('att-backfill-from')?.value;
  if (!u || !from) return toast('Pilih tanggal berlaku', 'error');
  await attRun(`map:${id}`, event.submitter, async () => {
    const res = await api('PUT', '/attendance/mapping', { id, employee_id: u.employee_id, backfill_from: from });
    if (!res) return;
    cModal('m-att-backfill');
    attToastWarnings(res.warnings, `Log sejak ${from} dipindahkan`);
    await loadAttendance();
  });
}

async function bootstrapAttendanceEmployees(btn) {
  await attRun('bootstrap', btn, async () => {
    const result = await api('POST', '/attendance/bootstrap-employees', {});
    if (!result) return;
    const leftover = (Number(result.skipped) || 0) + (Number(result.not_created) || 0) + (Number(result.ambiguous) || 0);
    toast(`${result.created} profil dibuat, ${result.mapped} ID mesin dimapping${leftover ? `, ${leftover} dilewati` : ''}`, leftover ? 'info' : 'success');
    if (Array.isArray(result.warnings) && result.warnings.length) setTimeout(() => attToastWarnings(result.warnings), 2800);
    await loadAttendance();
  });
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
  const caps = attCaps();
  const row = (ATT_DATA?.rows || []).find(r => r.employee_id === employeeId && r.date === date) || {};
  // Cuti tidak ada di sini: cuti lewat HR → Cuti & Izin (memotong kuota, ada persetujuan).
  // Sakit/izin membebaskan hari kerja seperti cuti, jadi hanya untuk pengelola cuti.
  const statuses = [
    ['present', 'Tepat waktu'], ['late', 'Terlambat'], ['incomplete', 'Tap belum lengkap'],
    ...(caps.leaveManage ? [['sick', 'Sakit'], ['permission', 'Izin']] : []),
    ['duty', 'Dinas'], ['absent', 'Tidak hadir'], ['off', 'Libur khusus karyawan'], ['holiday', 'Libur perusahaan'],
  ];
  const lockedLeave = ['sick', 'permission'].includes(currentStatus) && !caps.leaveManage;
  // Status turunan (belum dimapping, belum tap, cuti tanpa gaji) tidak punya
  // padanan koreksi. Tanpa placeholder, select diam-diam memilih "Tepat waktu"
  // dan menyimpan tanpa diubah = koreksi "hadir" yang tidak disengaja.
  const known = statuses.some(([value]) => value === currentStatus);
  const options = (known ? '' : '<option value="" selected disabled>— Pilih status —</option>')
    + statuses.map(([value, label]) =>
      `<option value="${value}" ${value === currentStatus ? 'selected' : ''}>${label}</option>`
    ).join('');
  // Jam masuk/pulang menentukan potongan telat, jadi butuh izin tersendiri.
  const clock = caps.editClock ? `
      <div class="hr-form-grid">
        <div><label class="lbl">Jam masuk (WIB)</label><input class="inp u-w100" id="att-adjust-in" type="time" value="${attTimeInput(row.check_in)}"></div>
        <div><label class="lbl">Jam pulang (WIB)</label><input class="inp u-w100" id="att-adjust-out" type="time" value="${attTimeInput(row.check_out)}"></div>
      </div>
      <div class="u-t11 u-text3 u-mb12">Kosongkan keduanya untuk tetap memakai jam dari mesin. Jam pulang sebelum 06.00 yang lebih awal dari jam masuk dihitung besok paginya (shift malam).</div>` : '';
  _attendanceModal('m-att-adjustment', `
    <div class="mhd"><div class="mtitle">Koreksi Kehadiran ${esc(attDay(date))}</div>${attCloseBtn('m-att-adjustment')}</div>
    <form class="att-modal-body" onsubmit="saveAttendanceAdjustment(event,'${attArg(employeeId)}','${attArg(date)}')">
      <p class="u-mb12 u-t12">${esc(row.employee_name || 'Karyawan')}</p>
      <div class="u-mb12"><label class="lbl">Status hasil verifikasi HR</label><select class="inp u-w100" id="att-adjust-status">${options}</select></div>
      ${clock}
      <div class="u-mb12"><label class="lbl">Catatan koreksi</label><textarea class="inp u-w100" id="att-adjust-note" rows="3" maxlength="500" required placeholder="Contoh: dinas luar atau mesin gagal membaca sidik jari"></textarea></div>
      ${lockedLeave ? '<p class="hr-note u-mb12">Hari ini tercatat sakit/izin — mengubah atau menghapusnya butuh izin pengelola cuti.</p>' : ''}
      <p class="u-t11 u-text3 u-mb12">Setiap koreksi tercatat di riwayat karyawan (siapa, kapan, dari apa ke apa). Tanggal di periode payroll yang sudah dibayar tidak bisa dikoreksi; payroll yang sudah final ditandai perlu dihitung ulang. Cuti dicatat lewat HR → Cuti &amp; Izin.</p>
      <div class="att-foot">
        <button type="button" class="btn btn-ghost" onclick="removeAttendanceAdjustment('${attArg(employeeId)}','${attArg(date)}', this)">Pakai Data Mesin</button>
        <button type="submit" class="btn btn-acc">Simpan Koreksi</button>
      </div>
    </form>`);
}

async function saveAttendanceAdjustment(event, employeeId, date) {
  event.preventDefault();
  await attRun(`adj:${employeeId}:${date}`, event.submitter, async () => {
    const payload = {
      employee_id: employeeId,
      attendance_date: date,
      status: document.getElementById('att-adjust-status').value,
      note: document.getElementById('att-adjust-note').value.trim(),
    };
    if (!payload.status) {
      toast('Pilih status hasil verifikasi', 'error');
      return;
    }
    const inEl = document.getElementById('att-adjust-in');
    const outEl = document.getElementById('att-adjust-out');
    if (inEl && outEl && (inEl.value || outEl.value)) {
      // Pulang sebelum 06.00 yang lebih awal dari jam masuk = shift malam (server menghitungnya besok).
      if (inEl.value && outEl.value && outEl.value < inEl.value && outEl.value >= '06:00') {
        toast('Jam pulang tidak boleh sebelum jam masuk', 'error');
        return;
      }
      payload.check_in = inEl.value || null;
      payload.check_out = outEl.value || null;
    }
    const res = await api('PUT', '/attendance/adjustments', payload);
    if (!res) return;
    cModal('m-att-adjustment');
    attToastWarnings(res.warnings, 'Koreksi kehadiran disimpan');
    await loadAttendance();
  });
}

async function removeAttendanceAdjustment(employeeId, date, btn) {
  await attRun(`adj:${employeeId}:${date}`, btn, async () => {
    const res = await api('DELETE', `/attendance/adjustments?employee_id=${encodeURIComponent(employeeId)}&date=${encodeURIComponent(date)}`);
    if (!res) return;
    cModal('m-att-adjustment');
    attToastWarnings(res.warnings, res.deleted ? 'Koreksi dihapus; status kembali mengikuti mesin' : 'Belum ada koreksi untuk tanggal ini');
    await loadAttendance();
  });
}

async function openAttendancePolicyModal() {
  const caps = attCaps();
  if (!caps.policyView) return;
  await attRun('policy:open', null, async () => {
    const policy = await api('GET', '/attendance/policy');
    if (!policy) return;
    // Kebijakan ini mengubah gaji (potongan telat, reward), jadi mengubahnya
    // butuh izin payroll — sama dengan Parameter Payroll di modul HR.
    const editable = policy.can_edit === true;
    const dis = editable ? '' : 'disabled';
    const gajiPokok = policy.attendance_late_deduction_basis === 'gaji_pokok';
    _attPolicy = policy;
    _attendanceModal('m-att-policy', `
      <div class="mhd"><div class="mtitle">Kebijakan Kehadiran &amp; Payroll</div>${attCloseBtn('m-att-policy')}</div>
      <form class="att-modal-body" onsubmit="saveAttendancePolicy(event)">
        ${editable ? '' : '<div class="hr-note u-mb12">Hanya-baca. Mengubah kebijakan ini butuh izin "Hitung, Kunci &amp; Bayar Gaji".</div>'}
        <div class="hr-form-grid">
          <div><label class="lbl">Jam Masuk</label><input class="inp u-w100" id="att-policy-start" type="time" ${dis} value="${esc(policy.attendance_start_time || '08:00')}"></div>
          <div><label class="lbl">Toleransi Telat (menit)</label><input class="inp u-w100" id="att-policy-grace" type="number" min="0" max="240" ${dis} value="${Number(policy.attendance_grace_minutes) || 0}"></div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Jam Pulang</label><input class="inp u-w100" id="att-policy-end" type="time" ${dis} value="${esc(policy.attendance_end_time || '')}"><div class="u-t11 u-text3">Kosong = tidak dicek. Tap pulang sebelum jam ini ditandai "pulang cepat" dan menggugurkan reward — gaji tidak dipotong.</div></div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Hari Kerja / Minggu</label><input class="inp u-w100" id="att-policy-workdays" type="number" min="1" max="7" ${dis} value="${Number(policy.payroll_workdays_per_week) || 6}"><div class="u-t11 u-text3">Dihitung dari Senin: 5 = Senin–Jumat, 6 = Senin–Sabtu.</div></div>
          <div><label class="lbl">Potongan Telat</label><select class="inp u-w100" id="att-policy-late-basis" ${dis} onchange="attLateBasisChange()">
            <option value="gaji_pokok" ${gajiPokok ? 'selected' : ''}>Dari gaji pokok per menit</option>
            <option value="per_menit" ${gajiPokok ? '' : 'selected'}>Tarif tetap per menit</option>
          </select></div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Tarif / Menit Telat</label><input class="inp u-w100" id="att-policy-late-rate" type="number" min="0" ${editable && !gajiPokok ? '' : 'disabled'} value="${Number(policy.attendance_late_deduction_per_minute) || 0}"></div>
          <div class="u-t11 u-text3" id="att-policy-late-hint">${attLateBasisHint(gajiPokok, policy)}</div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Tunjangan Absensi Bulanan</label><input class="inp u-w100" id="att-policy-reward" type="number" min="0" ${dis} value="${Number(policy.attendance_punctual_reward) || 0}"></div>
          <div><label class="lbl">Potongan Tunjangan / Kali Telat</label><input class="inp u-w100" id="att-policy-late-cut" type="number" min="0" ${dis} value="${Number(policy.attendance_punctual_late_cut) || 0}"><div class="u-t11 u-text3">0 = telat sekali, tunjangan hilang. Contoh 25.000: tunjangan 100.000 habis setelah 4× telat.</div></div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Minimum Hari Hadir untuk Tunjangan</label><input class="inp u-w100" id="att-policy-min-days" type="number" min="1" max="31" ${dis} value="${Number(policy.attendance_punctual_min_days) || 1}"></div>
        </div>
        <div class="hr-note u-mb12">Karyawan mingguan mendapat ¼ tunjangan per minggu (100.000 → 25.000/minggu; telat sekali dalam seminggu menghabiskannya). Hilang seluruhnya kalau ada hari mangkir, tap tidak lengkap (lupa tap), atau pulang cepat; cuti, sakit, dan izin yang disetujui tidak menghilangkannya.</div>
        <label class="u-flex u-ac u-g8 u-mb12"><input id="att-policy-use-leave" type="checkbox" ${dis} ${policy.attendance_absence_consumes_leave !== false ? 'checked' : ''}><span>Ketidakhadiran tanpa alasan memakai kuota cuti sebelum memotong gaji</span></label>
        <div class="hr-note u-mb12">Nominal nol berarti aturan tersebut belum aktif. Karyawan dilacak mulai tap mesin pertamanya: hari sebelumnya (atau karyawan yang belum pernah tap) tidak dianggap mangkir dan tidak otomatis mendapat reward. Hanya tap pertama sebelum ±4 jam setelah jam masuk yang dihitung sebagai tap masuk; satu tap sore tidak dihitung telat.</div>
        <div class="hr-section">Kalender Kerja</div>
        <div class="att-cal-link u-mb12">
          <span class="u-t12 u-text3">Libur nasional, cuti bersama, libur perusahaan, dan hari kerja tambahan menimpa hari kerja rutin di atas.</span>
          <button type="button" class="btn btn-sm btn-ghost" onclick="cModal('m-att-policy'); openAttendanceCalendarModal()">Kalender Libur</button>
        </div>
        <div class="att-foot"><button type="button" class="btn btn-ghost" onclick="cModal('m-att-policy')">${editable ? 'Batal' : 'Tutup'}</button>${editable ? '<button type="submit" class="btn btn-acc">Simpan Kebijakan</button>' : ''}</div>
      </form>`, 'att-modal-lg');
  });
}

/** Penjelasan dasar potongan telat — rumusnya sama dengan payroll-compute.js (pemilik 5 Nov 2026) */
function attLateBasisHint(gajiPokok, policy = _attPolicy || {}) {
  const jam = Number(policy.payroll_hours_per_day) || 8;
  return gajiPokok
    ? `Per menit telat = gaji pokok ÷ (hari kerja bulan itu × ${jam} jam × 60); pekerja harian: tarif ÷ ${jam * 60}. Tarif tetap tidak dipakai.`
    : 'Menit telat × tarif ini, sama untuk semua karyawan.';
}

function attLateBasisChange() {
  const gajiPokok = document.getElementById('att-policy-late-basis')?.value === 'gaji_pokok';
  const rate = document.getElementById('att-policy-late-rate');
  if (rate) rate.disabled = gajiPokok || _attPolicy?.can_edit !== true;
  const hint = document.getElementById('att-policy-late-hint');
  if (hint) hint.textContent = attLateBasisHint(gajiPokok);
}

async function saveAttendancePolicy(event) {
  event.preventDefault();
  await attRun('policy:save', event.submitter, async () => {
    const num = (id) => Number(document.getElementById(id).value);
    const res = await api('PUT', '/hr/payroll/settings', {
      attendance_start_time: document.getElementById('att-policy-start').value,
      attendance_end_time: document.getElementById('att-policy-end').value || null,
      attendance_grace_minutes: num('att-policy-grace'),
      payroll_workdays_per_week: num('att-policy-workdays'),
      attendance_late_deduction_basis: document.getElementById('att-policy-late-basis').value,
      attendance_late_deduction_per_minute: num('att-policy-late-rate'),
      attendance_punctual_reward: num('att-policy-reward'),
      attendance_punctual_late_cut: num('att-policy-late-cut'),
      attendance_punctual_min_days: num('att-policy-min-days'),
      attendance_absence_consumes_leave: document.getElementById('att-policy-use-leave').checked,
    });
    if (!res) return;
    cModal('m-att-policy');
    toast('Kebijakan kehadiran berhasil disimpan', 'success');
    await loadAttendance();
  });
}

// ── 6b. KALENDER LIBUR ────────────────────────────────────────────────────
// attendance_calendar menimpa hari kerja rutin untuk SEMUA karyawan: libur = bukan hari kerja
// (tidak mangkir/telat, gaji bulanan utuh, pekerja harian tidak dibayar), hari kerja tambahan =
// hari libur yang wajib masuk. Libur nasional dari SKB (worker/modules/libur-nasional.js) dipilih
// per tanggal — cuti bersama tidak wajib untuk swasta. Dulu satu per satu, tahun berjalan saja.

/** Batas tanggal sekali simpan — sama dengan MAX_RANGE_DAYS di Worker */
const ATT_CAL_MAX_DAYS = 62;

function attCalDow(date) {
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
/** Cermin isRoutineWorkday (payroll-helper.js): N hari kerja pertama mulai Senin */
function attCalRoutineWorkday(date, workdaysPerWeek) {
  const n = Math.min(7, Math.max(1, Math.round(Number(workdaysPerWeek) || 6)));
  const dow = attCalDow(date);
  return (dow === 0 ? 6 : dow - 1) < n;
}
function attCalDates(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end && out.length <= ATT_CAL_MAX_DAYS; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}
function attCalWorkdayLabel(n) {
  const hari = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  const k = Math.min(7, Math.max(1, Math.round(Number(n) || 6)));
  return k === 7 ? 'setiap hari' : (k === 1 ? 'Senin' : `Senin–${hari[k - 1]}`);
}

async function openAttendanceCalendarModal(year) {
  const caps = attCaps();
  if (!caps.policyView) return;
  const thisYear = Number(attToday().slice(0, 4));
  const tahun = Number(year) || _attCalYear || thisYear;
  _attCalYear = tahun;
  await attRun('calendar:open', null, async () => {
    const [calendar, nasional, policy] = await Promise.all([
      api('GET', `/attendance/calendar?from=${tahun}-01-01&to=${tahun}-12-31`),
      caps.manage ? api('GET', `/attendance/calendar/nasional?year=${tahun}`, null, { silent: true }).catch(() => null) : null,
      api('GET', '/attendance/policy', null, { silent: true }).catch(() => null),
    ]);
    _attCalendarRows = Array.isArray(calendar) ? calendar : [];
    _attCalNasional = nasional && Array.isArray(nasional.hari) ? nasional : null;
    const perMinggu = Number(policy?.payroll_workdays_per_week) || 6;
    const dayLabel = (date) => esc(attDay(date));

    const listRows = _attCalendarRows.map(row => {
      const date = String(row.calendar_date).slice(0, 10);
      const badge = row.day_type === 'holiday'
        ? '<span class="badge att-badge-leave">Libur</span>'
        : '<span class="badge att-badge-warn">Hari kerja</span>';
      return `
      <div class="att-cal-row">
        <span class="att-cal-tgl">${dayLabel(date)}</span>
        <span class="att-cal-nama">${badge}${row.name ? ` ${esc(row.name)}` : ''}</span>
        ${caps.manage ? `<span class="att-cal-aksi">
          <button type="button" class="btn btn-sm btn-ghost" onclick="editAttendanceCalendarDay('${attArg(date)}')">Ubah</button>
          <button type="button" class="btn btn-sm btn-ghost" onclick="removeAttendanceCalendarDay('${attArg(date)}', this)">Hapus</button>
        </span>` : ''}
      </div>`;
    }).join('') || `<div class="u-text3 u-t12">Belum ada libur atau hari kerja tambahan di ${tahun}.</div>`;

    let nasionalHtml = '';
    if (caps.manage && _attCalNasional?.tersedia) {
      const hari = _attCalNasional.hari;
      const sudah = hari.filter(h => h.kalender?.day_type === 'holiday').length;
      const rows = hari.map(h => {
        const routine = attCalRoutineWorkday(h.tanggal, perMinggu);
        const applied = h.kalender?.day_type === 'holiday';
        const masuk = h.kalender?.day_type === 'workday';
        // Bawaan dicentang: libur nasional di hari kerja rutin yang belum diterapkan. Cuti bersama
        // tidak (opsional untuk swasta), hari libur rutin tidak (tidak mengubah apa pun).
        const checked = applied || (h.jenis === 'libur' && routine && !masuk);
        const tags = [
          applied ? '<span class="badge att-badge-ok">Sudah</span>' : '',
          masuk ? `<span class="badge att-badge-warn" title="${esc(h.kalender.name || '')}">Ditetapkan masuk</span>` : '',
          !routine && !applied && !masuk ? '<span class="badge att-badge-mut">Libur rutin</span>' : '',
        ].join('');
        return `
        <label class="att-cal-row att-cal-pilih">
          <input type="checkbox" data-nasional="${attArg(h.tanggal)}" ${checked ? 'checked' : ''} ${applied ? 'disabled' : ''}>
          <span class="att-cal-tgl">${dayLabel(h.tanggal)}</span>
          <span class="att-cal-nama">${esc(h.nama)} ${tags}</span>
        </label>`;
      }).join('');
      nasionalHtml = `
        <div class="hr-section">Libur Nasional &amp; Cuti Bersama ${tahun}</div>
        <div class="hr-note">${esc(_attCalNasional.sumber || '')} · ${sudah} dari ${hari.length} tanggal sudah diterapkan. Cuti bersama tidak wajib untuk swasta — centang hanya kalau kantor ikut libur; harinya dihitung libur, tidak memotong kuota cuti.</div>
        <div class="att-cal-list" id="att-cal-nasional">${rows}</div>
        <div class="att-foot u-mb12"><button type="button" class="btn btn-acc" onclick="applyNationalHolidays(this)">Terapkan yang dicentang</button></div>`;
    } else if (caps.manage && _attCalNasional && !_attCalNasional.tersedia) {
      nasionalHtml = `
        <div class="hr-section">Libur Nasional ${tahun}</div>
        <div class="hr-note">Daftar libur nasional ${tahun} belum ada di aplikasi — SKB 3 Menteri biasanya terbit September tahun sebelumnya. Sementara itu tambahkan manual di bawah.</div>`;
    }

    const formHtml = caps.manage ? `
        <div class="hr-section">Tambah Libur Perusahaan / Hari Kerja</div>
        <div class="hr-form-grid">
          <div>
            <label class="lbl">Tanggal</label>
            <div class="dp-wrap u-w100" id="att-cal-from-wrap"><div class="dp-trigger u-w100" id="att-cal-from-trigger" onclick="dpToggle('att-cal-from')"><span class="dp-val ph" id="att-cal-from-label">Pilih tanggal</span></div><input type="hidden" id="att-cal-from"></div>
          </div>
          <div>
            <label class="lbl">Sampai (opsional)</label>
            <div class="dp-wrap u-w100" id="att-cal-to-wrap"><div class="dp-trigger u-w100" id="att-cal-to-trigger" onclick="dpToggle('att-cal-to')"><span class="dp-val ph" id="att-cal-to-label">Satu hari saja</span></div><input type="hidden" id="att-cal-to"></div>
          </div>
        </div>
        <div class="hr-form-grid">
          <div><label class="lbl">Jenis Hari</label><select class="inp u-w100" id="att-cal-type"><option value="holiday">Libur</option><option value="workday">Hari kerja tambahan</option></select></div>
          <div><label class="lbl">Keterangan</label><input class="inp u-w100" id="att-cal-name" maxlength="120" placeholder="mis. Libur Lebaran kantor"></div>
        </div>
        <div class="att-foot u-mb12"><button type="button" class="btn btn-ghost" id="att-cal-save" onclick="saveAttendanceCalendarDay(this)">Tambahkan</button></div>` : '';

    const chevron = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    const yearBtn = (y, label) => `<button type="button" class="btn btn-sm btn-ghost" onclick="openAttendanceCalendarModal(${y})" title="${label}" aria-label="${label}">${y < tahun ? `${chevron('m15 18-6-6 6-6')}${y}` : `${y}${chevron('m9 18 6-6-6-6')}`}</button>`;
    _attendanceModal('m-att-calendar', `
      <div class="mhd"><div class="mtitle">Kalender Libur</div>${attCloseBtn('m-att-calendar')}</div>
      <div class="att-modal-body">
        <div class="att-cal-tahun">
          ${tahun > thisYear - 1 ? yearBtn(tahun - 1, 'Tahun sebelumnya') : '<span></span>'}
          <strong>${tahun}</strong>
          ${tahun < thisYear + 1 ? yearBtn(tahun + 1, 'Tahun berikutnya') : '<span></span>'}
        </div>
        <div class="hr-note">Hari kerja rutin: ${attCalWorkdayLabel(perMinggu)} (atur di Kebijakan). Tanggal di kalender ini berlaku untuk semua karyawan. <strong>Libur</strong>: tidak dihitung mangkir atau telat, gaji bulanan utuh, pekerja harian tidak dibayar. <strong>Hari kerja tambahan</strong>: hari libur yang wajib masuk.</div>
        ${nasionalHtml}
        ${formHtml}
        <div class="hr-section">Daftar ${tahun} (${_attCalendarRows.length})</div>
        <div class="att-cal-list">${listRows}</div>
      </div>`, 'att-modal-lg');
    if (caps.manage && typeof dpInitFromEl === 'function') {
      dpInitFromEl('att-cal-from', { ph: 'Pilih tanggal' });
      dpInitFromEl('att-cal-to', { ph: 'Satu hari saja' });
    }
  });
}

async function applyNationalHolidays(btn) {
  const hari = _attCalNasional?.hari || [];
  const pilih = new Set([...document.querySelectorAll('#att-cal-nasional input[data-nasional]:checked:not(:disabled)')].map(el => el.dataset.nasional));
  const days = hari.filter(h => pilih.has(h.tanggal)).map(h => ({ calendar_date: h.tanggal, day_type: 'holiday', name: h.nama }));
  if (!days.length) return toast('Belum ada tanggal baru yang dicentang', 'error');
  await attRun('calendar', btn, async () => {
    const res = await api('PUT', '/attendance/calendar/bulk', { days });
    if (!res) return;
    attToastWarnings(res.warnings, `${res.saved?.length || 0} libur nasional diterapkan`);
    await openAttendanceCalendarModal(_attCalYear);
  });
}

/** Isi form dengan baris yang sudah ada — simpan = timpa tanggal yang sama */
function editAttendanceCalendarDay(date) {
  const row = _attCalendarRows.find(r => String(r.calendar_date).slice(0, 10) === date);
  if (!row) return;
  if (typeof dpSetVal === 'function') { dpSetVal('att-cal-from', date); dpSetVal('att-cal-to', ''); }
  const type = document.getElementById('att-cal-type');
  if (type) type.value = row.day_type === 'workday' ? 'workday' : 'holiday';
  const name = document.getElementById('att-cal-name');
  if (name) { name.value = row.name || ''; name.focus(); }
  const save = document.getElementById('att-cal-save');
  if (save) save.textContent = 'Simpan Perubahan';
}

async function saveAttendanceCalendarDay(btn) {
  const from = document.getElementById('att-cal-from')?.value;
  const to = document.getElementById('att-cal-to')?.value || from;
  if (!from) return toast('Pilih tanggal kalender', 'error');
  if (to < from) return toast('Tanggal "sampai" tidak boleh sebelum tanggal mulai', 'error');
  const dates = attCalDates(from, to);
  if (dates.length > ATT_CAL_MAX_DAYS) return toast(`Maksimal ${ATT_CAL_MAX_DAYS} hari sekali simpan`, 'error');
  const dayType = document.getElementById('att-cal-type').value;
  const name = document.getElementById('att-cal-name').value.trim();
  await attRun('calendar', btn, async () => {
    const res = await api('PUT', '/attendance/calendar/bulk', {
      days: dates.map(d => ({ calendar_date: d, day_type: dayType, name })),
    });
    if (!res) return;
    attToastWarnings(res.warnings, dates.length > 1 ? `${dates.length} hari disimpan ke kalender` : 'Kalender kerja diperbarui');
    await openAttendanceCalendarModal(Number(from.slice(0, 4)));
  });
}

async function removeAttendanceCalendarDay(date, btn) {
  await attRun('calendar', btn, async () => {
    const res = await api('DELETE', `/attendance/calendar?date=${encodeURIComponent(date)}`);
    if (!res) return;
    attToastWarnings(res.warnings, 'Tanggal dihapus dari kalender');
    await openAttendanceCalendarModal(_attCalYear);
  });
}

// ── 7. TAB 5: STATUS DEVICE & SYNC HISTORY ────────────────────────────────

function renderAttendanceDevices(devices, runs) {
  const body = document.getElementById('att-body');
  if (!body) return;

  // Device ADMS baru masuk sebagai 'pending' dan lognya ditolak sampai
  // disetujui di sini — protokol ADMS tidak punya autentikasi selain SN.
  const statusInfo = (s) => ({
    pending: ['pending', 'att-badge-warn', 'Menunggu persetujuan'],
    blocked: ['blocked', 'att-badge-danger', 'Diblokir'],
    offline: ['offline', 'att-badge-mut', 'Offline'],
  }[s] || ['online', 'att-badge-ok', 'Aktif']);
  const deviceActions = (d) => {
    const id = attArg(d.id);
    if (d.status === 'pending') {
      return `<div class="att-dev-actions">
        <button class="btn btn-sm btn-acc" onclick="setAttendanceDeviceStatus('${id}','online', this)">Setujui</button>
        <button class="btn btn-sm btn-ghost" onclick="setAttendanceDeviceStatus('${id}','blocked', this)">Blokir</button>
      </div>`;
    }
    if (d.status === 'blocked') {
      return `<div class="att-dev-actions"><button class="btn btn-sm btn-ghost" onclick="setAttendanceDeviceStatus('${id}','online', this)">Aktifkan</button></div>`;
    }
    return `<div class="att-dev-actions"><button class="btn btn-sm btn-ghost" onclick="setAttendanceDeviceStatus('${id}','blocked', this)">Blokir</button></div>`;
  };
  // Sumber perangkat: hanya 'adms' yang diterima endpoint /iclock tanpa autentikasi.
  const sourceLabel = { adms: 'ADMS (push mesin)', agent: 'Agent PC kantor', xls: 'Impor XLS' };
  // Agent membaca mesin di menit :20 & :50 tiap jam (selang 30 menit — lebih sering membuat mesin
  // "Bekerja" terus). Batas ini > satu selang + satu tarikan gagal. Lama tak terdengar = PC/agent
  // mati, bukan mesin.
  const STALE_MS = 70 * 60 * 1000;
  const deviceRows = devices.length ? devices.map(d => {
    const stale = d.source === 'agent' && d.status === 'online' && d.last_seen_at
      && Date.now() - new Date(d.last_seen_at).getTime() > STALE_MS;
    const [dot, badge, label] = stale ? ['offline', 'att-badge-mut', 'Agent tidak terdengar'] : statusInfo(d.status);
    return `
    <tr>
      <td class="tdn">
        <div class="u-flex u-ac u-g8">
          <span class="att-status-dot ${dot}"></span>
          <div>
            <div class="u-fw700">${esc(d.name)}</div>
            <div class="u-t11 u-text3">SN / ID: ${esc(d.agent_device_id)}${d.source ? ` · ${esc(sourceLabel[d.source] || d.source)}` : ''}</div>
            ${d.last_error ? `<div class="u-t11 u-danger">${esc(d.last_error)}</div>` : ''}
          </div>
        </div>
      </td>
      <td><span class="badge">${esc(d.connection_type || 'TCP/IP')}</span></td>
      <td><span class="att-device-pill">${esc(d.ip || '—')}${d.port ? `:${esc(d.port)}` : ''}</span></td>
      <td><span class="badge ${badge}">${esc(label)}</span></td>
      <td><span class="u-text2">${d.last_sync_at ? attDate(d.last_sync_at) : 'Belum pernah'}</span>${d.last_seen_at ? `<div class="u-t11 u-text3">terlihat ${esc(attDate(d.last_seen_at))}</div>` : ''}</td>
      <td class="tdr">${deviceActions(d)}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="att-empty-desc u-tc">Belum ada terminal device terdaftar.</td></tr>';

  const runRows = runs.length ? runs.map(r => `
    <tr>
      <td class="tdn">${attDate(r.created_at)}</td>
      <td><span class="att-device-pill">${esc(r.agent_device_id)}</span></td>
      <td class="tdr u-fw600">${Number(r.log_count) || 0}</td>
      <td class="tdr u-fw700 att-num-ok">${Number(r.inserted_count) || 0}</td>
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
            <th>Sinkron Terakhir</th>
            <th class="tdr">Aksi</th>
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

function setAttendanceDeviceStatus(id, status, btn) {
  const d = (ATT_DATA?.devices || []).find(x => x.id === id);
  const run = () => attRun(`dev:${id}`, btn, async () => {
    const res = await api('PATCH', `/attendance/devices/${encodeURIComponent(id)}`, { status });
    if (!res) return;
    toast(status === 'blocked' ? 'Device diblokir — lognya ditolak' : 'Device disetujui — lognya diterima', 'success');
    await loadAttendance();
  });
  if (status !== 'online' || d?.status !== 'pending') return run();
  showConfirm(
    'Setujui Device',
    `Setujui ${d?.name || 'device'} (SN ${d?.agent_device_id || '-'})? Pastikan SN ini sama dengan yang tertera di mesin absensi kantor — setelah disetujui, tap dari SN ini masuk ke payroll.`,
    run,
    'Setujui',
  );
}

// ── 8. EXPORT ─────────────────────────────────────────────────────────────

function currentAttendanceRowsForExport() {
  if (_attTab === 'me') {
    return [['Tanggal', 'Masuk', 'Pulang', 'Durasi Menit', 'Status', 'Menit Telat', 'Catatan']]
      .concat((ATT_DATA?.rows || []).map(r => [r.date, attTime(r.check_in), attTime(r.check_out), r.total_minutes, r.status, r.late_minutes, r.note || '']));
  }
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
    let s = v == null ? '' : String(v);
    // Nama dari mesin/XLS yang diawali = + - @ (atau tab / CR) dieksekusi sebagai formula oleh
    // Excel — daftar lengkap OWASP; dulu - dan tab/CR lolos.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `absensi-${_attTab}-${attToday()}.csv`;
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
  XLSX.writeFile(wb, `absensi-${_attTab}-${attToday()}.xlsx`);
  toast('Export Excel berhasil diunduh', 'success');
}

// ── 9. IMPORT XLS ZKTECO ──────────────────────────────────────────────────

/**
 * Jam tap dari satu sel "Lap. Log Absen" → ['HH:MM', ...]. Biasanya teks jam berderet
 * ("07:5512:0117:05"), tetapi sel satu tap bisa tersimpan sebagai angka pecahan hari Excel
 * (0.3298 = 07:55) dan sebagian mesin menulis AM/PM. Dulu angka dibuang diam-diam dan
 * "7:05PM" terbaca 07:05.
 */
function attXlsPunches(value) {
  const hm = (h, m) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const frac = value - Math.floor(value);
    if (value < 0 || (frac === 0 && value !== 0)) return []; // bilangan bulat = tanggal tanpa jam
    const mins = Math.round(frac * 1440) % 1440;
    return [hm(Math.floor(mins / 60), mins % 60)];
  }
  const cell = String(value ?? '').replace(/\s/g, '');
  const out = [];
  for (const m of cell.matchAll(/(\d{1,2}):(\d{2})(?::\d{2})?([AaPp][Mm])?/g)) {
    let h = Number(m[1]);
    const mi = Number(m[2]);
    const ap = (m[3] || '').toUpperCase();
    if (ap && (h < 1 || h > 12)) continue;
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    if (h > 23 || mi > 59) continue;
    out.push(hm(h, mi));
  }
  return out;
}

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
      const punches = attXlsPunches(data[dateColumn.columnIndex]);
      punches.forEach((normalizedTime, pi) => {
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
  // Data import disimpan di memori, BUKAN disisipkan ke atribut onclick. Dulu
  // JSON-nya ditempel ke onclick hanya dengan mengganti tanda kutip, sehingga
  // nama karyawan di file XLS yang berisi &quot; bisa keluar dari string JS.
  _attPendingImport = logs;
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
        <div>• Jumlah Karyawan: <strong class="att-strong">${uniqueUsers} orang</strong></div>
        ${meta.start ? `<div>• Periode: <strong class="att-strong">${esc(meta.start)} s/d ${esc(meta.end)}</strong> (${meta.dateColumns} kolom hari)</div>` : ''}
      </div>
      <p class="u-t12 u-text3 u-mb12">Data yang sudah ada (duplikat) otomatis dilewati dan tidak akan disimpan ganda.</p>
      <div class="att-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-att-confirm')">Batal</button>
        <button type="button" class="btn btn-acc" onclick="executeImportZkteco(this)">Simpan ke Server</button>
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

async function executeImportZkteco(btn) {
  const logs = Array.isArray(_attPendingImport) ? _attPendingImport : [];
  if (!logs.length) return toast('Tidak ada data import — pilih file lagi', 'error');
  await attRun('import', btn, async () => {
    toast(`Mengupload ${logs.length} record...`, 'info');
    const res = await api('POST', '/attendance/import-xls', { agent_device_id: 'zkteco-xls-import', logs });
    if (!res) return;
    _attPendingImport = null;
    cModal('m-att-confirm');
    const rejected = Number(res.rejected) || 0;
    toast(`Import selesai: ${res.inserted} baru, ${res.duplicates} duplikat dari ${res.total} record${rejected ? `, ${rejected} baris ditolak (waktu tidak wajar)` : ''}`, rejected ? 'warn' : 'success');
    // Baris ID mesin milik sendiri dilewati, payroll final yang kemasukan log baru, dst.
    if (Array.isArray(res.warnings) && res.warnings.length) setTimeout(() => attToastWarnings(res.warnings), 2800);
    await loadAttendance();
  });
}

// ── 10. MODAL: PANDUAN AGENT WI-FI ─────────────────────────────────────────

const ATT_AGENT_PASANG = 'irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex';

function attSalinPerintahAgent() {
  navigator.clipboard.writeText(ATT_AGENT_PASANG)
    .then(() => toast('Perintah disalin — tempel di PowerShell PC kantor'))
    .catch(() => toast('Gagal menyalin — pilih teks perintahnya lalu salin manual', 'error'));
}

function showLocalAgentInfoModal() {
  const html = `
    <div class="mhd">
      <div class="mtitle">Agent Absensi Otomatis (mesin tanpa ADMS)</div>
      ${attCloseBtn('m-agent-info')}
    </div>
    <div class="att-modal-body">
      <p class="u-mb12">Untuk mesin ZKTeco tanpa menu ADMS / Cloud Server: <strong>agent Python</strong> di PC kantor yang satu jaringan dengan mesin menarik data tiap 30 menit (menit ke-20 dan ke-50) dan mengirimnya ke ERP. Selama dibaca (±2 detik) mesin menampilkan "Bekerja" dan sidik jari menunggu sebentar.</p>

      <div class="att-code-box">
        <div class="att-code-title"># Di PC kantor (Windows): buka PowerShell, tempel perintah ini</div>
        <div class="att-code-cmd">${esc(ATT_AGENT_PASANG)}</div>
      </div>

      <ul class="att-modal-list">
        <li>Pemasang memasang Python (kalau belum ada) dan pustaka requests, menanyakan IP mesin, secret agent, dan Comm Key, lalu <strong>mengetes membaca mesin</strong>. Hanya kalau tes berhasil, agent dipasang menyala sendiri tiap Windows login, tanpa jendela.</li>
        <li><strong>Secret agent</strong> = isi <code>ATTENDANCE_AGENT_TOKEN</code> di Cloudflare (Workers → db-app-worker → Settings → Variables and Secrets), minimal 16 karakter.</li>
        <li>Agent mengirim selama PC menyala. Tap saat PC mati tersimpan di mesin dan ikut terkirim begitu PC menyala lagi. Tap sebelum 26 Sep 2026 tidak dikirim (ubah lewat <code>kirim_sejak</code> di agent-config.json). Mesin yang tidak terbaca dilaporkan <em>offline</em> beserta sebabnya di tab Device.</li>
        <li>Jalankan perintah yang sama lagi untuk mengganti IP/secret atau menghapus agent. Catatan agent: <code>%LOCALAPPDATA%\\LacosAbsensi\\agent.log</code>.</li>
        <li>Manual tanpa pemasang: <code>pip install requests</code>, unduh <code>attendance-agent.py</code> dari alamat yang sama, lalu jalankan dengan <code>AGENT_SECRET</code> di lingkungan.</li>
      </ul>

      <div class="att-foot u-g8">
        <button class="btn btn-ghost" onclick="attSalinPerintahAgent()">Salin perintah</button>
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
window.attSalinPerintahAgent = attSalinPerintahAgent;
window.setAttendanceDeviceStatus = setAttendanceDeviceStatus;
window.openMappingBackfillModal = openMappingBackfillModal;
window.submitMappingBackfill = submitMappingBackfill;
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
window.openAttendanceCalendarModal = openAttendanceCalendarModal;
window.applyNationalHolidays = applyNationalHolidays;
window.removeAttendanceCalendarDay = removeAttendanceCalendarDay;
window.parseZktecoAttendanceRows = parseZktecoAttendanceRows;
window.editAttendanceCalendarDay = editAttendanceCalendarDay;
