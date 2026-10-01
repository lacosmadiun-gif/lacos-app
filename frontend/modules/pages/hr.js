// ── MODUL HR & PAYROLL (SDM) ──────────────────────────────────────────────
//
// Satu halaman untuk dua jenis pemakai:
//   - Pengelola HR (izin hr:*) — data karyawan, payroll, persetujuan, kasbon.
//   - Karyawan tanpa izin HR — portal: profil, slip gaji, cuti, SPKL, dan
//     kasbon MILIK SENDIRI. Pembatasan datanya ada di Worker (hr-handler.js).
//
// Izin dicek EKSAK (hrCaps di bawah, cermin worker/modules/hr-common.js):
// "lihat rekap gaji" tidak lagi otomatis berarti "kunci & bayar gaji".

let _hrEmployees = [];
let _hrLeaves = [];
let _hrOvertimes = [];
let _hrPieceWorks = [];
let _hrPieceRates = null;
let _hrLoans = [];
let _hrPayrolls = [];
let _hrMySlips = [];
let _hrAccountUsers = null;
let _hrLoadErrors = {};
let _hrActiveTab = null;

// Filter berlaku per tab dan di-reset saat berpindah — membawa kata kunci
// "budi" dari tab Karyawan ke tab Kasbon hampir selalu bukan yang dimaksud.
let _hrSearch = '';
let _hrStatusFilter = 'all';
let _hrOpenPayroll = null;
let _hrPendingCalc = null;
const _hrInflight = new Set();

const HR_COMPANY = 'Lacos Advertising';

// ── KAMUS LABEL ───────────────────────────────────────────────────────────
// Nilai enum disimpan dalam bahasa Inggris di DB; yang dilihat pengguna tidak.

const HR_LEAVE_TYPE = {
  annual:     'Cuti Tahunan',
  sick:       'Sakit',
  permission: 'Izin',
  unpaid:     'Di Luar Tanggungan',
};

const HR_EMPLOYMENT = {
  permanent: 'Tetap',
  contract:  'Kontrak',
  freelance: 'Freelance',
  intern:    'Magang',
};

const HR_STATUS = {
  pending:   'Menunggu',
  approved:  'Disetujui',
  rejected:  'Ditolak',
  draft:     'Belum Final',
  finalized: 'Menunggu Pembayaran',
  paid:      'Sudah Dibayar',
  active:    'Aktif',
  paid_off:  'Lunas',
  cancelled: 'Dibatalkan',
};

function hrLabel(map, key, fallback) {
  return map[key] || fallback || key || '—';
}

// ── TANGGAL (WIB) ─────────────────────────────────────────────────────────
// `new Date().toISOString()` adalah tanggal UTC: pukul 00.00–07.00 WIB hasilnya
// masih kemarin. Semua tanggal default di halaman ini dihitung dalam WIB.

function hrTodayWib() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}

function hrAddDays(iso, n) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function hrDow(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function hrMonthStart(iso) {
  return `${String(iso).slice(0, 7)}-01`;
}

function hrDaysUntil(iso) {
  const target = Date.parse(`${String(iso).slice(0, 10)}T12:00:00Z`);
  const today = Date.parse(`${hrTodayWib()}T12:00:00Z`);
  return Math.round((target - today) / 86400000);
}

/** '2026-08-25' → '25 Agu 2026'. String kosong tetap em dash. */
function hrDate(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const [y, m, d] = s.split('-');
  const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const mi = Number(m) - 1;
  if (!y || Number.isNaN(mi) || !bulan[mi]) return s;
  return `${Number(d)} ${bulan[mi]} ${y}`;
}

/** Timestamp → tanggal & jam WIB */
function hrDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function hrPeriodText(p) {
  if (!p) return 'Periode tidak diketahui';
  return `${p.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'} · ${hrDate(p.period_start)} – ${hrDate(p.period_end)}`;
}

/** Nilai yang aman disisipkan ke argumen onclick — hanya karakter ID/tanggal */
function hrArg(v) {
  return String(v ?? '').replace(/[^0-9A-Za-z_.:-]/g, '');
}

function hrMe() {
  return (typeof _currentUserId !== 'undefined' && _currentUserId) ? _currentUserId : '';
}

/** 4 digit terakhir rekening — sisanya disamarkan */
function hrMask(acc) {
  const s = String(acc || '').replace(/\s+/g, '');
  return s.length > 4 ? `•••• ${s.slice(-4)}` : s;
}

// ── IZIN ──────────────────────────────────────────────────────────────────

function hrPerms() {
  return (typeof _userPermissions !== 'undefined' && Array.isArray(_userPermissions)) ? _userPermissions : [];
}

/** 'all', kunci persis, atau kunci modul polos ('hr' = akses penuh model lama) */
function hrHas(key) {
  const perms = hrPerms();
  if (perms.includes('all') || perms.includes(key)) return true;
  const i = key.indexOf(':');
  return i > 0 && perms.includes(key.slice(0, i));
}

function hrCaps() {
  const employeeManage = hrHas('hr:employee_manage');
  const payrollProcess = hrHas('hr:payroll_process');
  const payrollView = payrollProcess || hrHas('hr:payroll_view');
  const leaveManage = hrHas('hr:leave_manage');
  const overtimeManage = hrHas('hr:overtime_manage');
  const loanManage = hrHas('hr:loan_manage');
  const pieceManage = hrHas('hr:piece_manage');
  const view = employeeManage || hrHas('hr:view');
  return {
    admin: hrPerms().includes('all'),
    employeeManage,
    payrollProcess,
    payrollView,
    leaveManage,
    overtimeManage,
    loanManage,
    pieceManage,
    view,
    manager: view || payrollView || leaveManage || overtimeManage || loanManage || pieceManage,
  };
}

function hrMyProfile() {
  const me = hrMe();
  return me ? (_hrEmployees.find(e => e.user_id && e.user_id === me) || null) : null;
}

function hrIsActive(emp, today = hrTodayWib()) {
  return !emp?.exit_date || String(emp.exit_date).slice(0, 10) >= today;
}

/** Kontrak karyawan aktif yang berakhir dalam 30 hari (atau sudah lewat) */
function isContractExpiring(emp) {
  if (!emp?.contract_end_date || !hrIsActive(emp)) return false;
  return hrDaysUntil(emp.contract_end_date) <= 30;
}

// ── AKSI & REQUEST ────────────────────────────────────────────────────────

function hrFail(message) {
  return Object.assign(new Error(message), { hrMessage: message });
}

/** api() mengembalikan null setelah membuka halaman login (sesi habis) */
async function hrApi(method, path, body) {
  const res = await api(method, path, body);
  if (res === null) throw new Error('Sesi berakhir');
  return res;
}

/**
 * Jalankan aksi SEKALI. Tombol dikunci selama request berjalan, dan aksi
 * dengan kunci yang sama tidak bisa jalan paralel walaupun tombolnya sudah
 * dirender ulang — dobel klik dulu bisa mencairkan kasbon atau membayar gaji
 * dua kali. Error dari server sudah ditampilkan api() lewat toast.
 */
async function hrRun(key, btn, fn) {
  if (_hrInflight.has(key)) return undefined;
  _hrInflight.add(key);
  if (btn) { btn.disabled = true; btn.classList.add('hr-busy'); }
  try {
    return await fn();
  } catch (e) {
    if (e && e.hrMessage) toast(e.hrMessage, 'error');
    return undefined;
  } finally {
    _hrInflight.delete(key);
    if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('hr-busy'); }
  }
}

function hrSubmitBtn(ev) {
  return ev?.submitter || ev?.target?.querySelector?.('button[type="submit"]') || null;
}

/** Warning dari server ditampilkan isinya, bukan sekadar jumlahnya */
function hrToastWarnings(warnings, okMsg) {
  const list = Array.isArray(warnings) ? warnings.filter(Boolean) : [];
  if (!list.length) {
    if (okMsg) toast(okMsg, 'success');
    return;
  }
  toast(list.length === 1 ? list[0] : `${list[0]} (+${list.length - 1} catatan lain)`, 'warn');
}

// ── IKON (SVG currentColor, tanpa emoji/glyph) ────────────────────────────

const HR_ICONS = {
  refresh:  '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  plus:     '<path d="M12 5v14"/><path d="M5 12h14"/>',
  money:    '<path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  check:    '<path d="M20 6 9 17l-5-5"/>',
  alert:    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  chevUp:   '<path d="m18 15-6-6-6 6"/>',
  print:    '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/>',
  history:  '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  settings: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-2.4 1.6V21h-4v-.09A1.7 1.7 0 0 0 6.72 19.74l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 2.9 14.6H3v-4h.09A1.7 1.7 0 0 0 4.26 6.72l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9.4 3v-.09h4V3a1.7 1.7 0 0 0 2.88 1.26l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 21 9.4h.09v4H21a1.7 1.7 0 0 0-1.6 1.6Z"/>',
  users:    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  clock:    '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  card:     '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  bag:      '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  list:     '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
};

function hrIcon(name, size = 14) {
  return `<svg class="hr-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HR_ICONS[name] || ''}</svg>`;
}

function hrCloseBtn(modalId) {
  return `<button class="btn-icon" type="button" onclick="cModal('${hrArg(modalId)}')" title="Tutup" aria-label="Tutup">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
  </button>`;
}

// ── BOOT ──────────────────────────────────────────────────────────────────

/** Tab yang tersedia untuk sesi ini */
function hrTabs() {
  const c = hrCaps();
  const tabs = [];
  tabs.push(c.view ? ['employees', 'Karyawan'] : ['profile', 'Profil Saya']);
  tabs.push(c.payrollView ? ['payroll', 'Payroll & Gaji'] : ['myslips', 'Slip Gaji Saya']);
  tabs.push(['leaves', 'Cuti & Izin'], ['overtime', 'SPKL Lembur'], ['piece', 'Borongan'], ['loans', 'Kasbon']);
  return tabs;
}

async function initHr() {
  const container = document.getElementById('page-hr');
  if (!container) return;
  const tabs = hrTabs();
  if (!tabs.some(([id]) => id === _hrActiveTab)) {
    _hrActiveTab = tabs[0][0];
    _hrSearch = '';
    _hrStatusFilter = 'all';
  }
  renderHrLayout(container);
  await loadHrData();
}

async function refreshHr(btn) {
  await hrRun('refresh', btn, () => loadHrData());
}

function renderHrLayout(container) {
  const c = hrCaps();
  container.innerHTML = `
    <div class="ph stagger">
      <div>
        <div class="ptitle">HR & SDM</div>
        <div class="psub">${c.manager
          ? 'Data karyawan, payroll & slip gaji, cuti, SPKL lembur, dan kasbon'
          : 'Profil, slip gaji, cuti, SPKL lembur, dan kasbon kamu'}</div>
      </div>
      <div class="u-flex u-g8 u-ac u-wrap" id="hr-action-area">
        <button class="btn btn-ghost" onclick="refreshHr(this)">${hrIcon('refresh')} Refresh</button>
        <div id="hr-tab-actions" class="u-flex u-g8 u-ac u-wrap"></div>
      </div>
    </div>

    <div id="hr-kpis" class="stagger"></div>

    <div class="card stagger u-mb12">
      <div id="hr-tabs"></div>
      <div id="hr-body">
        <div class="hr-empty-wrap"><div class="bl-empty"><div class="bl-empty-sub">Memuat data HR...</div></div></div>
      </div>
    </div>
  `;
  renderHrTabs();
}

/**
 * Muat data sesuai izin. Tiap sumber berdiri sendiri: satu yang gagal tampil
 * sebagai "gagal dimuat", bukan "belum ada data" seperti dulu.
 */
async function loadHrData() {
  const c = hrCaps();
  const jobs = {
    employees: hrApi('GET', '/hr/employees'),
    leaves: hrApi('GET', '/hr/leaves'),
    overtime: hrApi('GET', '/hr/overtime'),
    piece: hrApi('GET', '/hr/piece-works'),
    loans: hrApi('GET', '/hr/loans'),
    payroll: c.payrollView ? hrApi('GET', '/hr/payroll') : Promise.resolve([]),
    myslips: c.payrollView ? Promise.resolve({ slips: [] }) : hrApi('GET', '/hr/payroll/my'),
  };
  const keys = Object.keys(jobs);
  const results = await Promise.allSettled(keys.map(k => jobs[k]));
  const val = {};
  _hrLoadErrors = {};
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') val[keys[i]] = r.value;
    else _hrLoadErrors[keys[i]] = r.reason?.message || 'Gagal memuat data';
  });

  _hrEmployees = Array.isArray(val.employees) ? val.employees : [];
  _hrLeaves    = Array.isArray(val.leaves) ? val.leaves : [];
  _hrOvertimes = Array.isArray(val.overtime) ? val.overtime : [];
  _hrPieceWorks = Array.isArray(val.piece) ? val.piece : [];
  _hrLoans     = Array.isArray(val.loans) ? val.loans : [];
  _hrPayrolls  = Array.isArray(val.payroll) ? val.payroll : [];
  _hrMySlips   = Array.isArray(val.myslips?.slips) ? val.myslips.slips : [];

  renderHrTabs();
  renderHrKPIs();
  renderHrActiveContent();
}

// ── KPI ───────────────────────────────────────────────────────────────────

function hrSumActiveLoans() {
  const act = _hrLoans.filter(l => l.status === 'active');
  return { count: act.length, total: act.reduce((s, l) => s + (Number(l.remaining_amount) || 0), 0) };
}

function hrManagerTiles(c) {
  const tiles = [];
  if (c.view) {
    const today = hrTodayWib();
    const active = _hrEmployees.filter(e => hrIsActive(e, today));
    const nTetap = active.filter(e => e.employment_status === 'permanent').length;
    const nKontrak = active.filter(e => e.employment_status === 'contract').length;
    const nKritis = active.filter(isContractExpiring).length;
    const nKeluar = _hrEmployees.length - active.length;
    const sub = [`${nTetap} Tetap`, `${nKontrak} Kontrak`];
    if (nKritis) sub.push(`<span class="u-danger u-fw700">${nKritis} Kontrak Kritis</span>`);
    if (nKeluar) sub.push(`${nKeluar} Sudah Keluar`);
    tiles.push({
      label: 'Karyawan Aktif', icon: 'users',
      value: `${active.length} <span class="hr-kpi-unit">orang</span>`,
      sub: sub.map(s => `<span>${s}</span>`).join(' · '),
    });
  }

  if (c.payrollView) {
    const latest = _hrPayrolls[0] || null;
    tiles.push({
      label: 'Payroll Terakhir', icon: 'money', cls: 'acc',
      value: idr(latest ? Number(latest.total_amount) || 0 : 0),
      sub: `<span>${latest ? esc(`${hrLabel(HR_STATUS, latest.status)} · ${hrDate(latest.period_end)}`) : 'Belum ada payroll'}</span>`,
    });
  } else {
    const last = _hrMySlips[0];
    tiles.push({
      label: 'Slip Gaji Terakhir', icon: 'money', cls: 'acc',
      value: idr(last ? Number(last.net_salary) || 0 : 0),
      sub: `<span>${last ? esc(hrPeriodText(last.payrolls)) : 'Belum ada slip'}</span>`,
    });
  }

  if (c.leaveManage || c.overtimeManage || c.pieceManage) {
    const pLeaves = c.leaveManage ? _hrLeaves.filter(l => l.status === 'pending').length : 0;
    const pOt = c.overtimeManage ? _hrOvertimes.filter(o => o.status === 'pending').length : 0;
    const pPiece = c.pieceManage ? _hrPieceWorks.filter(w => w.status === 'pending').length : 0;
    const sub = [];
    if (c.leaveManage) sub.push(`<span>${pLeaves} Cuti</span>`);
    if (c.overtimeManage) sub.push(`<span>${pOt} SPKL Lembur</span>`);
    if (c.pieceManage) sub.push(`<span>${pPiece} Borongan</span>`);
    tiles.push({
      label: 'Persetujuan Tertunda', icon: 'clock', cls: pLeaves + pOt + pPiece > 0 ? 'warn' : 'ok',
      value: `${pLeaves + pOt + pPiece} <span class="hr-kpi-unit">pengajuan</span>`,
      sub: sub.join(' · '),
    });
  }

  const loans = hrSumActiveLoans();
  tiles.push({
    label: c.view || c.loanManage ? 'Sisa Piutang Kasbon' : 'Sisa Kasbon Saya', icon: 'card',
    value: idr(loans.total),
    sub: `<span>${loans.count} kasbon aktif</span>`,
  });
  return tiles;
}

function hrStaffTiles() {
  const me = hrMyProfile();
  const pending = _hrLeaves.filter(l => l.status === 'pending').length
    + _hrOvertimes.filter(o => o.status === 'pending').length
    + _hrPieceWorks.filter(w => w.status === 'pending').length;
  const last = _hrMySlips[0];
  const loans = hrSumActiveLoans();
  const quota = me ? Number(me.leave_quota) || 0 : null;
  return [
    {
      label: 'Sisa Kuota Cuti', icon: 'calendar', cls: quota !== null && quota <= 2 ? 'warn' : '',
      value: quota === null ? '—' : `${quota} <span class="hr-kpi-unit">hari</span>`,
      sub: `<span>${me ? 'Cuti tahunan' : 'Profil belum terhubung'}</span>`,
    },
    {
      label: 'Slip Gaji Terakhir', icon: 'money', cls: 'acc',
      value: idr(last ? Number(last.net_salary) || 0 : 0),
      sub: `<span>${last ? esc(hrPeriodText(last.payrolls)) : 'Belum ada slip'}</span>`,
    },
    {
      label: 'Pengajuan Menunggu', icon: 'clock', cls: pending ? 'warn' : 'ok',
      value: `${pending} <span class="hr-kpi-unit">pengajuan</span>`,
      sub: '<span>Cuti, SPKL lembur &amp; borongan</span>',
    },
    {
      label: 'Sisa Kasbon', icon: 'card',
      value: idr(loans.total),
      sub: `<span>${loans.count} kasbon aktif</span>`,
    },
  ];
}

function renderHrKPIs() {
  const el = document.getElementById('hr-kpis');
  if (!el) return;
  const c = hrCaps();
  const tiles = c.manager ? hrManagerTiles(c) : hrStaffTiles();
  el.innerHTML = `
    <div class="hr-kpi-grid">
      ${tiles.map(t => `
        <div class="hr-kpi-tile">
          <div class="hr-kpi-lbl"><span>${esc(t.label)}</span>${hrIcon(t.icon)}</div>
          <div class="hr-kpi-val ${t.cls || ''}">${t.value}</div>
          <div class="hr-kpi-sub">${t.sub || ''}</div>
        </div>`).join('')}
    </div>`;
}

// ── TAB, FILTER, TOOLBAR ──────────────────────────────────────────────────

/** Jumlah item yang menunggu tindakan — badge di tab */
function hrPendingCount(tab) {
  const c = hrCaps();
  if (tab === 'leaves')   return _hrLeaves.filter(l => l.status === 'pending').length;
  if (tab === 'overtime') return _hrOvertimes.filter(o => o.status === 'pending').length;
  if (tab === 'piece')    return _hrPieceWorks.filter(w => w.status === 'pending').length;
  if (tab === 'payroll')  return c.payrollProcess ? _hrPayrolls.filter(p => p.status !== 'paid').length : 0;
  return 0;
}

function renderHrTabs() {
  const el = document.getElementById('hr-tabs');
  if (!el) return;
  el.className = 'u-flex u-ac';
  el.innerHTML = hrTabs().map(([id, label]) => {
    const n = hrPendingCount(id);
    const badge = n > 0 ? `<span class="hr-tab-badge">${n}</span>` : '';
    return `<button class="ord-tab ${_hrActiveTab === id ? 'on' : ''}" data-tab="${id}"
      onclick="switchHrTab('${id}')">${esc(label)}${badge}</button>`;
  }).join('');
}

function switchHrTab(tab) {
  if (!hrTabs().some(([id]) => id === tab)) return;
  _hrActiveTab = tab;
  _hrSearch = '';
  _hrStatusFilter = 'all';
  _hrOpenPayroll = null;
  renderHrTabs();
  renderHrActiveContent();
}

const HR_FILTERS = {
  employees: [['all', 'Semua'], ['active', 'Aktif'], ['permanent', 'Tetap'], ['contract', 'Kontrak'], ['expiring', 'Kontrak Kritis'], ['exited', 'Sudah Keluar']],
  payroll:   [['all', 'Semua'], ['finalized', 'Menunggu Pembayaran'], ['paid', 'Sudah Dibayar'], ['draft', 'Belum Final']],
  leaves:    [['all', 'Semua'], ['pending', 'Menunggu'], ['approved', 'Disetujui'], ['rejected', 'Ditolak']],
  overtime:  [['all', 'Semua'], ['pending', 'Menunggu'], ['approved', 'Disetujui'], ['rejected', 'Ditolak']],
  piece:     [['all', 'Semua'], ['pending', 'Menunggu'], ['unpaid', 'Belum Dibayar'], ['paid', 'Sudah Dibayar'], ['rejected', 'Ditolak']],
  loans:     [['all', 'Semua'], ['active', 'Aktif'], ['paid_off', 'Lunas'], ['cancelled', 'Dibatalkan']],
};

const HR_SEARCH_PLACEHOLDER = {
  employees: 'Cari nama atau NIK...',
  payroll:   'Cari periode...',
  myslips:   'Cari periode...',
  leaves:    'Cari nama karyawan...',
  overtime:  'Cari nama atau nomor order...',
  piece:     'Cari nama, pekerjaan, atau nomor order...',
  loans:     'Cari nama karyawan...',
};

/** Sumber data tiap tab — dipakai untuk menampilkan error muat per tab */
const HR_TAB_SOURCE = {
  employees: 'employees', profile: 'employees', payroll: 'payroll', myslips: 'myslips',
  leaves: 'leaves', overtime: 'overtime', piece: 'piece', loans: 'loans',
};

// Toolbar dirender sekali per tab dan daftar dirender ke #hr-list. Kalau
// keduanya ikut ditimpa tiap ketikan, kotak pencarian kehilangan fokus di
// karakter pertama.
function renderHrActiveContent() {
  const body = document.getElementById('hr-body');
  const actionArea = document.getElementById('hr-tab-actions');
  if (!body) return;

  if (actionArea) actionArea.innerHTML = renderHrTabActionBtn();

  const chips = (HR_FILTERS[_hrActiveTab] || []).map(([val, label]) => `
    <button class="keu-fchip ${_hrStatusFilter === val ? 'on' : ''}"
      onclick="setHrStatusFilter('${val}')">${esc(label)}<span class="bl-fchip-n">${hrFilterCount(val)}</span></button>`).join('');

  const searchable = _hrActiveTab !== 'profile';
  body.innerHTML = `
    ${searchable ? `
    <div class="hr-toolbar">
      <input type="search" id="hr-search-inp" class="inp" aria-label="Cari"
        placeholder="${esc(HR_SEARCH_PLACEHOLDER[_hrActiveTab] || 'Cari...')}"
        value="${esc(_hrSearch)}" oninput="setHrSearch(this.value)">
      <div class="hr-chips">${chips}</div>
    </div>` : ''}
    <div id="hr-list"></div>
  `;
  renderHrList();
}

function setHrSearch(v) {
  _hrSearch = v;
  renderHrList();
}

function setHrStatusFilter(v) {
  _hrStatusFilter = v;
  renderHrActiveContent();
  const inp = document.getElementById('hr-search-inp');
  if (inp && _hrSearch) inp.focus();
}

function hrMatch(haystack) {
  const q = _hrSearch.trim().toLowerCase();
  if (!q) return true;
  return String(haystack || '').toLowerCase().includes(q);
}

function hrStatusOk(status) {
  return _hrStatusFilter === 'all' || status === _hrStatusFilter;
}

function hrEmployeeMatchesFilter(e, val) {
  if (val === 'all') return true;
  if (val === 'active') return hrIsActive(e);
  if (val === 'exited') return !hrIsActive(e);
  if (val === 'expiring') return isContractExpiring(e);
  return e.employment_status === val;
}

/** Data mentah per tab — dipakai chip filter untuk menghitung isinya */
function hrTabRows() {
  return {
    employees: _hrEmployees, payroll: _hrPayrolls,
    leaves: _hrLeaves, overtime: _hrOvertimes, piece: _hrPieceWorks, loans: _hrLoans,
  }[_hrActiveTab] || [];
}

/** Status tampilan borongan: disetujui dipecah jadi belum/sudah dibayar */
function hrPieceState(w) {
  if (w.status !== 'approved') return w.status;
  return w.payrolls?.status === 'paid' ? 'paid' : 'unpaid';
}

function hrFilterCount(val) {
  const rows = hrTabRows();
  if (_hrActiveTab === 'employees') return rows.filter(e => hrEmployeeMatchesFilter(e, val)).length;
  if (_hrActiveTab === 'piece') return val === 'all' ? rows.length : rows.filter(w => hrPieceState(w) === val).length;
  if (val === 'all') return rows.length;
  return rows.filter(r => r.status === val).length;
}

function hrEmpty(list, title, sub = '', actionHtml = '') {
  list.innerHTML = `<div class="hr-empty-wrap">
    <div class="bl-empty">
      <div class="bl-empty-title">${esc(title)}</div>
      ${sub ? `<div class="bl-empty-sub">${esc(sub)}</div>` : ''}
      ${actionHtml}
    </div>
  </div>`;
}

function renderHrList() {
  const list = document.getElementById('hr-list');
  if (!list) return;
  const src = HR_TAB_SOURCE[_hrActiveTab];
  if (src && _hrLoadErrors[src]) {
    return hrEmpty(list, 'Data gagal dimuat', `${_hrLoadErrors[src]} — tekan Refresh untuk mencoba lagi.`);
  }
  const renderers = {
    employees: renderEmployeesTable,
    profile:   renderMyProfile,
    payroll:   renderPayrollCards,
    myslips:   renderMySlips,
    leaves:    renderLeavesTable,
    overtime:  renderOvertimeTable,
    piece:     renderPieceTable,
    loans:     renderLoansTable,
  };
  (renderers[_hrActiveTab] || renderMyProfile)(list);
}

function renderHrTabActionBtn() {
  const c = hrCaps();
  const me = hrMyProfile();
  if (_hrActiveTab === 'employees' && c.employeeManage) {
    return `<button class="btn btn-acc" onclick="openEmployeeModal()">${hrIcon('plus')} Karyawan Baru</button>`;
  }
  if (_hrActiveTab === 'leaves' && (c.leaveManage || me)) {
    return `<button class="btn btn-acc" onclick="openAddLeaveModal()">${hrIcon('plus')} Ajukan Cuti / Izin</button>`;
  }
  if (_hrActiveTab === 'overtime' && (c.overtimeManage || me)) {
    return `<button class="btn btn-acc" onclick="openAddOvertimeModal()">${hrIcon('plus')} Ajukan SPKL Lembur</button>`;
  }
  if (_hrActiveTab === 'piece') {
    const btns = [];
    if (c.pieceManage) btns.push(`<button class="btn btn-ghost" onclick="openPieceRatesModal()">${hrIcon('list')} Tarif Borongan</button>`);
    if (c.pieceManage || me) btns.push(`<button class="btn btn-acc" onclick="openPieceWorkModal()">${hrIcon('plus')} ${c.pieceManage ? 'Catat Pekerjaan' : 'Laporkan Pekerjaan'}</button>`);
    return btns.join('');
  }
  if (_hrActiveTab === 'loans' && c.loanManage) {
    return `<button class="btn btn-acc" onclick="openAddLoanModal()">${hrIcon('plus')} Cairkan Kasbon</button>`;
  }
  if (_hrActiveTab === 'payroll' && c.payrollView) {
    const btns = [];
    if (c.payrollProcess) {
      btns.push(`<button class="btn btn-ghost" onclick="openPayrollSettingsModal(this)">${hrIcon('settings')} Parameter</button>`);
    }
    btns.push(`<button class="btn btn-acc" onclick="openPayrollCalcModal()">${hrIcon('money')} ${c.payrollProcess ? 'Hitung Payroll' : 'Simulasi Payroll'}</button>`);
    return btns.join('');
  }
  return '';
}

function hrStatusBadge(status) {
  // Badge ini dipakai untuk dua jenis enum — status pengajuan/payroll dan
  // status kepegawaian — jadi labelnya dicari di kedua kamus.
  const label = HR_STATUS[status] || HR_EMPLOYMENT[status] || status || '—';
  let tone = 'mut';
  if (['permanent', 'approved', 'paid', 'paid_off'].includes(status)) tone = 'ok';
  else if (['contract', 'pending', 'active', 'finalized', 'draft'].includes(status)) tone = 'warn';
  else if (['rejected', 'cancelled'].includes(status)) tone = 'danger';
  return `<span class="badge hr-badge-${tone}">${esc(label)}</span>`;
}

// ── TAB: DATA KARYAWAN ────────────────────────────────────────────────────

function hrEmployeeAlert(emp) {
  if (!hrIsActive(emp)) return `<div class="hr-exit-badge">Keluar ${esc(hrDate(emp.exit_date))}</div>`;
  if (emp.exit_date) return `<div class="hr-contract-warn">Keluar per ${esc(hrDate(emp.exit_date))}</div>`;
  if (!emp.contract_end_date) return '';
  const days = hrDaysUntil(emp.contract_end_date);
  if (days < 0) return `<div class="hr-contract-warn">Kontrak habis ${esc(hrDate(emp.contract_end_date))}</div>`;
  if (days <= 30) return `<div class="hr-contract-warn">Kontrak habis ${days} hari lagi</div>`;
  return '';
}

function hrInitials(nama) {
  return String(nama || '').split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'K';
}

function renderEmployeesTable(list) {
  const c = hrCaps();
  const sensitive = c.employeeManage;
  const rows = _hrEmployees
    .filter(e => hrEmployeeMatchesFilter(e, _hrStatusFilter)
      && (hrMatch(e.nama) || hrMatch(e.app_users?.nama) || hrMatch(e.nik)))
    .sort((a, b) => Number(!hrIsActive(a)) - Number(!hrIsActive(b)));

  if (!_hrEmployees.length) {
    return hrEmpty(list, 'Belum ada data karyawan',
      'Profil karyawan menyimpan gaji, siklus bayar, dan kuota cuti — semuanya dipakai saat payroll dihitung.',
      c.employeeManage ? `<button class="btn btn-acc" onclick="openEmployeeModal()">${hrIcon('plus')} Tambah Karyawan Pertama</button>` : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci atau pilih filter "Semua".');

  const tableRows = rows.map(e => {
    const id = hrArg(e.id);
    const nama = e.nama || e.app_users?.nama || 'Karyawan';
    const akun = e.app_users ? `Akun: ${esc(e.app_users.role || 'User')}` : 'Tanpa akun login';
    return `
      <tr>
        <td class="tdn">
          <div class="hr-emp-cell">
            <div class="hr-avatar">${esc(hrInitials(nama))}</div>
            <div class="u-min0">
              <div class="u-fw700 u-t13">${esc(nama)}</div>
              <div class="hr-cell-sub">NIK: ${esc(e.nik || '—')} · ${akun}</div>
              ${hrEmployeeAlert(e)}
            </div>
          </div>
        </td>
        <td>
          ${hrStatusBadge(e.employment_status)}
          <div class="hr-cell-sub">${e.pay_basis === 'piece' ? 'Borongan · ' : ''}${e.pay_cycle === 'weekly' ? 'Bayar mingguan' : 'Bayar bulanan'}</div>
        </td>
        ${sensitive ? `
        <td>
          <div class="u-fw600 u-t12">${esc(e.bank_name || '—')} ${esc(e.bank_account || '')}</div>
          ${e.join_date ? `<div class="hr-cell-sub">Bergabung ${esc(hrDate(e.join_date))}</div>` : ''}
        </td>
        <td class="tdr u-fw600">${idr(e.basic_salary)}</td>
        <td class="tdr">${idr(e.allowance)}</td>` : `
        <td>${e.join_date ? esc(hrDate(e.join_date)) : '—'}</td>`}
        <td class="tdr u-fw700">${Number(e.leave_quota) || 0} hari</td>
        ${c.employeeManage ? `
        <td class="tdr">
          <div class="hr-row-actions">
            <button class="btn btn-sm btn-ghost" onclick="openEmployeeHistory('${id}')" title="Riwayat perubahan">${hrIcon('history', 12)} Riwayat</button>
            <button class="btn btn-sm btn-ghost" onclick="openEmployeeModal('${id}')">Edit</button>
          </div>
        </td>` : ''}
      </tr>`;
  }).join('');

  const cards = rows.map(e => {
    const id = hrArg(e.id);
    const nama = e.nama || e.app_users?.nama || 'Karyawan';
    return `
      <div class="mcard ${hrIsActive(e) ? 'hr-acc-ok' : ''}" ${c.employeeManage ? `onclick="openEmployeeModal('${id}')"` : ''}>
        <div class="mcard-row1">
          <div class="mcard-cust">${esc(nama)}<span class="mcard-ono">NIK ${esc(e.nik || '—')}</span></div>
          ${hrStatusBadge(e.employment_status)}
        </div>
        <div class="mcard-kv"><span class="k">Siklus bayar</span><span class="v">${e.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'}</span></div>
        ${sensitive ? `<div class="mcard-kv"><span class="k">Gaji pokok</span><span class="v num">${idr(e.basic_salary)}</span></div>` : ''}
        <div class="mcard-kv"><span class="k">Sisa cuti</span><span class="v">${Number(e.leave_quota) || 0} hari</span></div>
        ${hrEmployeeAlert(e)}
        ${c.employeeManage ? `
        <div class="mcard-foot">
          <div class="hr-mcard-actions">
            <button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openEmployeeHistory('${id}')">${hrIcon('history', 12)} Riwayat</button>
          </div>
          <span class="mcard-chev">&rsaquo;</span>
        </div>` : ''}
      </div>`;
  }).join('');

  list.innerHTML = `
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th>Status Kerja</th>
              ${sensitive
                ? '<th>Rekening Bank</th><th class="tdr">Gaji Pokok</th><th class="tdr">Tunjangan</th>'
                : '<th>Bergabung</th>'}
              <th class="tdr">Sisa Cuti</th>
              ${c.employeeManage ? '<th class="tdr">Aksi</th>' : ''}
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <div class="mcard-list">${cards}</div>
    </div>
  `;
}

// ── TAB: PROFIL SAYA (karyawan tanpa izin HR) ─────────────────────────────

function renderMyProfile(list) {
  const me = hrMyProfile();
  if (!me) {
    return hrEmpty(list, 'Profil karyawan belum terhubung',
      'Akun login kamu belum ditautkan ke profil karyawan. Minta HR menautkannya supaya kamu bisa mengajukan cuti, SPKL, dan melihat slip gaji.');
  }
  const rows = [
    ['Nama', me.nama],
    ['NIK Karyawan', me.nik || '—'],
    ['Status Kerja', hrLabel(HR_EMPLOYMENT, me.employment_status)],
    ['Tanggal Masuk', hrDate(me.join_date)],
    ['Kontrak Berakhir', me.contract_end_date ? hrDate(me.contract_end_date) : 'Tidak ada'],
    ['Siklus Bayar', me.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'],
    ['Dasar Upah', me.pay_basis === 'piece' ? 'Borongan (per pekerjaan)' : 'Gaji pokok'],
    ['Sisa Kuota Cuti Tahunan', `${Number(me.leave_quota) || 0} hari`],
  ];
  if (me.bank_name || me.bank_account) rows.push(['Rekening Gaji', `${me.bank_name || ''} ${hrMask(me.bank_account)}`.trim()]);
  if (me.exit_date) rows.push(['Tanggal Keluar', hrDate(me.exit_date)]);

  list.innerHTML = `
    <div class="hr-profile">
      <div class="hr-profile-grid">
        ${rows.map(([k, v]) => `<div class="hr-dl-row"><div class="hr-dl-k">${esc(k)}</div><div class="hr-dl-v">${esc(v)}</div></div>`).join('')}
      </div>
      <div class="hr-note">Ada data yang salah? Hubungi HR. Perubahan gaji, rekening, dan kuota cuti tercatat di riwayat.</div>
    </div>`;
}

// ── RIWAYAT PERUBAHAN KARYAWAN ────────────────────────────────────────────

const HR_FIELD_LABEL = {
  nama: 'Nama', nik: 'NIK', ktp_no: 'No. KTP', address: 'Alamat', emergency_contact: 'Kontak darurat',
  bank_name: 'Bank', bank_account: 'No. rekening', employment_status: 'Status kerja', pay_cycle: 'Siklus bayar',
  join_date: 'Tanggal masuk', contract_end_date: 'Akhir kontrak', exit_date: 'Tanggal keluar', exit_reason: 'Alasan keluar',
  basic_salary: 'Gaji pokok', allowance: 'Tunjangan', leave_quota: 'Kuota cuti', user_id: 'Akun login',
  status: 'Status', delta: 'Perubahan', days: 'Hari', hours: 'Jam', leave_type: 'Jenis cuti',
  monthly_deduction: 'Cicilan/bln', remaining_amount: 'Sisa kasbon', total_amount: 'Total', amount: 'Nominal',
  tanggal: 'Tanggal', notes: 'Catatan', check_in: 'Jam masuk', check_out: 'Jam pulang', note: 'Catatan',
  employee_id: 'Karyawan', backfill: 'Log lama', backfill_from: 'Berlaku sejak',
  pay_basis: 'Dasar upah', work_date: 'Tanggal kerja', pekerjaan: 'Pekerjaan', qty: 'Volume', tarif: 'Tarif',
  total: 'Total', payroll_id: 'Payroll',
};

const HR_MONEY_FIELDS = new Set(['basic_salary', 'allowance', 'monthly_deduction', 'remaining_amount', 'total_amount', 'amount', 'nominal', 'tarif', 'total']);

const HR_ENTITY_LABEL = {
  employee: 'Data karyawan', leave_quota: 'Kuota cuti', leave: 'Cuti', overtime: 'SPKL lembur', loan: 'Kasbon',
  attendance_adjustment: 'Koreksi absensi', attendance_mapping: 'Mapping mesin', payroll: 'Payroll',
  piece_work: 'Pekerjaan borongan', piece_rate: 'Tarif borongan',
};

const HR_ACTION_LABEL = {
  create: 'dibuat', update: 'diubah', delete: 'dihapus', approve: 'disetujui', reject: 'ditolak',
  revoke: 'persetujuan dibatalkan', disburse: 'dicairkan', cancel: 'dibatalkan', repayment: 'dilunasi sebagian',
  manual_edit: 'diubah manual', leave_approved: 'dipotong (cuti disetujui)', leave_revoked: 'dikembalikan (cuti dibatalkan)',
  payroll_absence: 'dipakai untuk hari mangkir', payroll_restore: 'dikembalikan (payroll dihitung ulang)',
  map: 'dipetakan', unmap: 'dilepas',
};

function hrFmtVal(k, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (HR_MONEY_FIELDS.has(k)) return idr(Number(v));
  if (k === 'employment_status') return hrLabel(HR_EMPLOYMENT, v);
  if (k === 'pay_cycle') return v === 'weekly' ? 'Mingguan' : 'Bulanan';
  if (k === 'status') return hrLabel(HR_STATUS, v, String(v));
  if (k === 'leave_type') return hrLabel(HR_LEAVE_TYPE, v);
  if (k === 'check_in' || k === 'check_out') return hrDateTime(v);
  if (/_date$|^tanggal$|^backfill_from$/.test(k)) return hrDate(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function hrHistoryItem(h) {
  const before = h.before && typeof h.before === 'object' ? h.before : {};
  const after = h.after && typeof h.after === 'object' ? h.after : {};
  const keys = [...new Set([...Object.keys(after), ...Object.keys(before)])].filter(k => HR_FIELD_LABEL[k]);
  const diff = keys.slice(0, 12).map(k => {
    const b = k in before ? hrFmtVal(k, before[k]) : null;
    const a = k in after ? hrFmtVal(k, after[k]) : null;
    const text = b !== null && a !== null ? `${b} → ${a}` : (a ?? b);
    return `<li><span class="hr-history-k">${esc(HR_FIELD_LABEL[k])}:</span> ${esc(text)}</li>`;
  }).join('');
  return `
    <div class="hr-history-item">
      <div class="hr-history-meta">
        <strong>${esc(hrLabel(HR_ENTITY_LABEL, h.entity, h.entity))} ${esc(hrLabel(HR_ACTION_LABEL, h.action, h.action))}</strong>
        <span>${esc(hrDateTime(h.created_at))} · ${esc(h.app_users?.nama || 'Sistem')}</span>
      </div>
      ${diff ? `<ul class="hr-history-diff">${diff}</ul>` : ''}
      ${h.note ? `<div class="hr-cell-sub">${esc(h.note)}</div>` : ''}
    </div>`;
}

async function openEmployeeHistory(empId) {
  const emp = _hrEmployees.find(e => e.id === empId);
  await hrRun(`hist:${empId}`, null, async () => {
    const rows = await hrApi('GET', `/hr/employees/${encodeURIComponent(empId)}/history`);
    const list = Array.isArray(rows) ? rows : [];
    const html = `
      <div class="mhd">
        <div class="mtitle">Riwayat ${esc(emp?.nama || 'Karyawan')}</div>
        ${hrCloseBtn('m-hr-history')}
      </div>
      <div class="hr-form">
        ${list.length
          ? `<div class="hr-history-list">${list.map(hrHistoryItem).join('')}</div>`
          : '<div class="hr-note">Belum ada perubahan yang tercatat. Riwayat mulai dicatat sejak pembaruan modul HR 30 September 2026.</div>'}
        <div class="hr-foot">
          <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-history')">Tutup</button>
        </div>
      </div>`;
    createOrShowModal('m-hr-history', html, 'width:640px;max-width:95vw');
  });
}

// ── TAB: PAYROLL & GAJI ───────────────────────────────────────────────────

function hrPayrollLabel(p) {
  const cycle = p.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan';
  const range = p.period_start && p.period_end
    ? `${hrDate(p.period_start)} – ${hrDate(p.period_end)}`
    : `Bulan ${p.period_month}/${p.period_year}`;
  return `Payroll ${cycle} · ${range}`;
}

function renderPayrollCards(list) {
  const c = hrCaps();
  const rows = _hrPayrolls.filter(p => hrStatusOk(p.status) && hrMatch(hrPayrollLabel(p)));

  if (!_hrPayrolls.length) {
    return hrEmpty(list, 'Belum ada periode payroll',
      'Hitung dulu untuk melihat rinciannya. Beban gaji baru masuk jurnal setelah difinalisasi.',
      c.payrollProcess ? `<button class="btn btn-acc" onclick="openPayrollCalcModal()">${hrIcon('money')} Hitung Payroll Pertama</button>` : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci atau pilih filter "Semua".');

  list.innerHTML = `<div class="hr-pay-list">${rows.map(p => hrPayrollCard(p, c)).join('')}</div>`;
}

function hrPayrollCard(p, c) {
  const open = _hrOpenPayroll === p.id;
  const id = hrArg(p.id);
  const warnings = Array.isArray(p.warnings) ? p.warnings.filter(Boolean) : [];
  let jurnal = '';
  if (p.status !== 'draft') {
    jurnal = p.je_id
      ? `<span class="hr-jurnal-ok">${hrIcon('check', 12)} beban terjurnal</span>`
      : `<span class="hr-jurnal-none">${hrIcon('alert', 12)} belum terjurnal</span>`;
  }

  const actions = [];
  if (c.payrollProcess) {
    if (p.status === 'finalized') {
      actions.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();openPayPayrollModal('${id}')">Bayar</button>`);
      actions.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();recalcPayroll('${id}', this)">Hitung Ulang</button>`);
    }
    if (p.status === 'draft') {
      actions.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();recalcPayroll('${id}', this)">Hitung &amp; Finalisasi</button>`);
    }
    if (p.status === 'paid') {
      actions.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();unpayPayroll('${id}')">Batalkan Pembayaran</button>`);
    } else {
      actions.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();deletePayroll('${id}')">Hapus</button>`);
    }
  }

  const notes = warnings.length ? `
    <div class="hr-warn hr-pay-notes">
      <div class="hr-warn-title">Catatan finalisasi</div>
      <ul class="hr-warn-list">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
    </div>` : '';

  return `
    <div class="hr-pay-card">
      <div class="hr-pay-head" onclick="toggleHrPayroll('${id}')">
        <div class="u-min0">
          <div class="hr-pay-title">${esc(hrPayrollLabel(p))}</div>
          <div class="hr-pay-meta">
            ${hrStatusBadge(p.status)} ${jurnal}
            ${p.paid_at ? `<span>dibayar ${esc(hrDateTime(p.paid_at))}</span>` : ''}
            ${warnings.length ? `<span class="hr-jurnal-none">${hrIcon('alert', 12)} ${warnings.length} catatan</span>` : ''}
            <span class="hr-pay-caret">${hrIcon(open ? 'chevUp' : 'chevDown', 12)} ${open ? 'Tutup rincian' : 'Buka rincian slip'}</span>
          </div>
        </div>
        <div class="hr-pay-right">
          <div class="hr-pay-amount">${idr(p.total_amount)}</div>
          ${actions.length ? `<div class="hr-pay-actions">${actions.join('')}</div>` : ''}
        </div>
      </div>
      ${open ? `<div class="hr-pay-body">${notes}${renderPayrollSlips(p)}</div>` : ''}
    </div>`;
}

function toggleHrPayroll(id) {
  _hrOpenPayroll = _hrOpenPayroll === id ? null : id;
  renderHrList();
}

function renderPayrollSlips(p) {
  const items = Array.isArray(p.payroll_items) ? p.payroll_items : [];
  if (!items.length) {
    return '<div class="hr-empty-wrap hr-pay-notes"><div class="bl-empty"><div class="bl-empty-sub">Rincian slip tidak tersedia untuk periode ini.</div></div></div>';
  }
  return items.map(it => hrSlipBox(it, p, 'all')).join('');
}

/** Pecah item payroll jadi penghasilan & potongan — dipakai layar dan cetak */
function hrSlipParts(it) {
  const pokok = Number(it.basic_salary) || 0;
  const tunjangan = Number(it.allowance) || 0;
  const lembur = Number(it.overtime_pay) || 0;
  const insentif = Number(it.spk_incentives) || 0;
  const reward = Number(it.attendance_reward) || 0;
  const telat = Number(it.late_deduction) || 0;
  // Slip sebelum 30 Sep 2026 belum memisahkan potongan mangkir dari telat.
  const absen = Number(it.absence_deduction) || Math.max(0, (Number(it.attendance_deduction) || 0) - telat);
  const kasbon = Number(it.loan_deduction) || 0;

  // Slip pekerja borongan tidak menampilkan baris gaji pokok/tunjangan nol.
  const earnings = hrIsPieceSlip(it) ? [] : [['Gaji Pokok', pokok], ['Tunjangan', tunjangan]];
  if (lembur) earnings.push([`Lembur (${Number(it.overtime_hours) || 0} jam)`, lembur]);
  if (insentif) earnings.push(['Upah Borongan', insentif]);
  if (reward) earnings.push(['Reward Kehadiran', reward]);

  const deductions = [];
  const hariPotong = (Number(it.unpaid_absent_days) || 0) + (Number(it.unpaid_leave_days) || 0);
  if (absen) deductions.push([`Tidak hadir / cuti tanpa gaji (${hariPotong} hari)`, absen]);
  if (telat) deductions.push([`Terlambat (${Number(it.late_minutes) || 0} menit)`, telat]);
  if (kasbon) deductions.push(['Cicilan Kasbon', kasbon]);

  return {
    earnings,
    deductions,
    gross: earnings.reduce((s, [, v]) => s + v, 0),
    totalDeduction: deductions.reduce((s, [, v]) => s + v, 0),
  };
}

function hrIsPieceSlip(it) {
  if (it?.attendance_details?.pay_basis) return it.attendance_details.pay_basis === 'piece';
  return !(Number(it?.basic_salary) || 0) && !(Number(it?.allowance) || 0) && (Number(it?.spk_incentives) || 0) > 0;
}

function hrSlipSummary(it) {
  const parts = [];
  if (hrIsPieceSlip(it)) parts.push('Tenaga borongan — dibayar per pekerjaan');
  if (it.expected_workdays) parts.push(`Hadir ${Number(it.present_days) || 0} dari ${it.expected_workdays} hari kerja`);
  if (it.leave_quota_used) parts.push(`kuota cuti terpakai ${it.leave_quota_used} hari`);
  const ratio = Number(it.prorate_ratio);
  if (ratio > 0 && ratio < 1) parts.push(`dibayar proporsional ${Math.round(ratio * 100)}%`);
  return parts.join(' · ');
}

function hrSlipBox(it, p, source) {
  const { earnings, deductions } = hrSlipParts(it);
  const summary = hrSlipSummary(it);
  const notes = it.notes ? String(it.notes).split('\n').filter(Boolean) : [];
  const row = ([label, value], neg) => `
    <div class="hr-slip-row">
      <span class="hr-slip-lbl">${esc(label)}</span>
      <span class="hr-slip-val ${neg ? 'neg' : ''}">${neg ? '-' : ''}${idr(value)}</span>
    </div>`;
  return `
    <div class="hr-slip-box">
      <div class="hr-slip-head">
        <div class="u-min0">
          <div class="hr-slip-name">${esc(it.nama || it.app_users?.nama || 'Karyawan')}</div>
          ${summary ? `<div class="hr-cell-sub">${esc(summary)}</div>` : ''}
        </div>
        <div class="hr-slip-actions">
          <div class="hr-slip-net">${idr(it.net_salary)}</div>
          <button class="btn btn-sm btn-ghost" type="button" title="Cetak slip"
            onclick="printHrSlip('${source}','${hrArg(p?.id)}','${hrArg(it.id)}')">${hrIcon('print', 12)} Cetak</button>
        </div>
      </div>
      <div class="hr-slip-body">
        <div class="hr-slip-col">
          <div class="hr-slip-col-title">Penghasilan</div>
          ${earnings.map(r => row(r, false)).join('')}
        </div>
        <div class="hr-slip-col">
          <div class="hr-slip-col-title">Potongan</div>
          ${deductions.length
            ? deductions.map(r => row(r, true)).join('')
            : '<div class="hr-slip-row"><span class="hr-slip-lbl">Tidak ada potongan</span><span class="hr-slip-val">Rp 0</span></div>'}
        </div>
      </div>
      ${notes.length ? `<ul class="hr-slip-notes">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <div class="hr-slip-total-bar">
        <span>Diterima (Take Home Pay)</span>
        <span class="val">${idr(it.net_salary)}</span>
      </div>
    </div>`;
}

// ── CETAK SLIP ────────────────────────────────────────────────────────────
// Bukti pembayaran upah beserta rinciannya (PP 36/2021) — dicetak dari jendela
// terpisah supaya tidak membawa tampilan aplikasi.

function hrSlipPrintHtml(it, p, emp) {
  const { earnings, deductions, gross, totalDeduction } = hrSlipParts(it);
  const row = ([label, value], neg) => `<tr><td>${esc(label)}</td><td class="n">${neg ? '-' : ''}${idr(value)}</td></tr>`;
  const status = p.status === 'paid' ? `Dibayar ${hrDateTime(p.paid_at)}` : 'Belum dibayar';
  const notes = it.notes ? String(it.notes).split('\n').filter(Boolean) : [];
  const meta = [['Nama', it.nama || emp?.nama || 'Karyawan']];
  if (emp?.nik) meta.push(['NIK', emp.nik]);
  if (emp?.bank_name || emp?.bank_account) meta.push(['Rekening', `${emp.bank_name || ''} ${hrMask(emp.bank_account)}`.trim()]);
  const summary = hrSlipSummary(it);
  if (summary) meta.push(['Kehadiran', summary]);

  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<title>Slip Gaji ${esc(it.nama || '')} ${esc(p.period_start || '')}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:32px;font-size:12px}
  h1{font-size:18px;margin:0}
  h2{font-size:11px;text-transform:uppercase;letter-spacing:.5px;margin:0 0 6px}
  .muted{color:#555}
  .hd{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px}
  .hd .r{text-align:right}
  table{width:100%;border-collapse:collapse}
  td{padding:5px 0;border-bottom:1px solid #ddd;vertical-align:top}
  td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .meta td{border:0;padding:2px 12px 2px 0}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:16px}
  .tot{margin-top:16px;display:flex;justify-content:space-between;font-size:15px;font-weight:700;border-top:2px solid #111;padding-top:10px}
  ul{margin:12px 0 0;padding-left:18px;color:#444}
  .foot{margin-top:28px;font-size:10px;color:#666}
  @media print{body{margin:14mm}}
</style></head><body>
  <div class="hd">
    <div><h1>${esc(HR_COMPANY)}</h1><div class="muted">Slip Gaji ${p.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'}</div></div>
    <div class="r"><strong>${esc(hrDate(p.period_start))} – ${esc(hrDate(p.period_end))}</strong><div class="muted">${esc(status)}</div></div>
  </div>
  <table class="meta">${meta.map(([k, v]) => `<tr><td class="muted">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table>
  <div class="cols">
    <div><h2>Penghasilan</h2><table>${earnings.map(r => row(r, false)).join('')}<tr><td><strong>Total penghasilan</strong></td><td class="n"><strong>${idr(gross)}</strong></td></tr></table></div>
    <div><h2>Potongan</h2><table>${deductions.length ? deductions.map(r => row(r, true)).join('') : '<tr><td>Tidak ada potongan</td><td class="n">Rp 0</td></tr>'}<tr><td><strong>Total potongan</strong></td><td class="n"><strong>-${idr(totalDeduction)}</strong></td></tr></table></div>
  </div>
  <div class="tot"><span>Diterima</span><span>${idr(it.net_salary)}</span></div>
  ${notes.length ? `<ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
  <div class="foot">Dibuat dari sistem pada ${esc(hrDateTime(new Date().toISOString()))}. Simpan slip ini sebagai bukti pembayaran upah.</div>
</body></html>`;
}

function printHrSlip(source, payrollId, itemId) {
  let item = null;
  let period = null;
  if (source === 'mine') {
    item = _hrMySlips.find(s => s.id === itemId) || null;
    period = item?.payrolls || null;
  } else {
    const p = _hrPayrolls.find(x => x.id === payrollId);
    item = (p?.payroll_items || []).find(x => x.id === itemId) || null;
    period = p || null;
  }
  if (!item || !period) return toast('Rincian slip tidak ditemukan — muat ulang halaman', 'error');
  const emp = _hrEmployees.find(e => e.id === item.employee_id) || null;
  const w = window.open('', '_blank');
  if (!w) return toast('Jendela cetak diblokir browser — izinkan pop-up untuk situs ini', 'error');
  w.document.open();
  w.document.write(hrSlipPrintHtml(item, period, emp));
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* jendela sudah ditutup */ } }, 300);
}

// ── TAB: SLIP GAJI SAYA ───────────────────────────────────────────────────

function renderMySlips(list) {
  const me = hrMyProfile();
  if (!_hrMySlips.length) {
    return hrEmpty(list, 'Belum ada slip gaji', me
      ? 'Slip muncul di sini setelah HR memfinalisasi payroll periode kamu.'
      : 'Akun kamu belum terhubung ke profil karyawan. Hubungi HR.');
  }
  const rows = _hrMySlips.filter(s => hrMatch(hrPeriodText(s.payrolls)));
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci.');
  list.innerHTML = `
    <div class="hr-pay-list">
      ${rows.map(s => `
        <div class="hr-pay-card">
          <div class="hr-pay-head hr-pay-head-static">
            <div class="u-min0">
              <div class="hr-pay-title">${esc(hrPeriodText(s.payrolls))}</div>
              <div class="hr-pay-meta">
                ${hrStatusBadge(s.payrolls?.status)}
                ${s.payrolls?.paid_at ? `<span>dibayar ${esc(hrDateTime(s.payrolls.paid_at))}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="hr-pay-body hr-pay-body-single">${hrSlipBox(s, s.payrolls, 'mine')}</div>
        </div>`).join('')}
    </div>`;
}

// ── PAYROLL: HITUNG → FINALISASI → BAYAR ──────────────────────────────────

/** Rentang Minggu–Sabtu yang berakhir di Sabtu terakhir (hari bayar mingguan) */
function hrLastWeekRange() {
  const today = hrTodayWib();
  const sat = hrAddDays(today, -((hrDow(today) + 1) % 7));
  return { start: hrAddDays(sat, -6), end: sat };
}

function openPayrollCalcModal() {
  const c = hrCaps();
  if (!c.payrollView) return;
  const today = hrTodayWib();
  const nMonthly = _hrEmployees.filter(e => hrIsActive(e) && (e.pay_cycle || 'monthly') === 'monthly').length;
  const nWeekly = _hrEmployees.filter(e => hrIsActive(e) && e.pay_cycle === 'weekly').length;
  const cycleOpts = [
    { val: 'monthly', label: `Bulanan — ${nMonthly} karyawan aktif` },
    { val: 'weekly',  label: `Mingguan — ${nWeekly} karyawan aktif` },
  ];

  const html = `
    <div class="mhd">
      <div class="mtitle">${c.payrollProcess ? 'Hitung Payroll' : 'Simulasi Payroll'}</div>
      ${hrCloseBtn('m-hr-pay-period')}
    </div>
    <form class="hr-form" onsubmit="submitPayrollCalc(event)">
      <div class="hr-form-row">
        <label class="lbl">Siklus Bayar</label>
        ${hrCsel('hr-pay-cycle', cycleOpts, 'monthly', '', 'onPayrollCyclePick')}
        <div class="hr-hint">Hanya karyawan dengan siklus bayar yang sama yang ikut terhitung.</div>
      </div>
      <div class="hr-quick" id="hr-pay-quick"></div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Periode Mulai</label>
          ${hrDpHtml('hr-pay-start', hrMonthStart(today), 'Pilih periode mulai')}
        </div>
        <div>
          <label class="lbl">Periode Selesai</label>
          ${hrDpHtml('hr-pay-end', today, 'Pilih periode selesai')}
        </div>
      </div>
      <div class="hr-hint">Periode tidak boleh melewati hari ini dan maksimal 62 hari.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-period')">Batal</button>
        <button type="submit" class="btn btn-acc">Hitung</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-pay-period', html);
  dpInitFromEl('hr-pay-start', { ph: 'Pilih periode mulai' });
  dpInitFromEl('hr-pay-end', { ph: 'Pilih periode selesai' });
  renderPayrollQuickRanges('monthly');
}

function renderPayrollQuickRanges(cycle) {
  const el = document.getElementById('hr-pay-quick');
  if (!el) return;
  const opts = cycle === 'weekly'
    ? [['last-week', 'Minggu lalu (Min–Sab)']]
    : [['this-month', 'Bulan ini s/d hari ini'], ['last-month', 'Bulan lalu (penuh)']];
  el.innerHTML = opts.map(([k, label]) => `<button type="button" class="keu-fchip" onclick="setPayrollQuickRange('${k}')">${esc(label)}</button>`).join('');
}

function setPayrollQuickRange(kind) {
  const today = hrTodayWib();
  let start;
  let end;
  if (kind === 'last-week') ({ start, end } = hrLastWeekRange());
  else if (kind === 'last-month') {
    end = hrAddDays(hrMonthStart(today), -1);
    start = hrMonthStart(end);
  } else {
    start = hrMonthStart(today);
    end = today;
  }
  dpSetVal('hr-pay-start', start);
  dpSetVal('hr-pay-end', end);
}

function onPayrollCycleChange(cycle) {
  renderPayrollQuickRanges(cycle);
  setPayrollQuickRange(cycle === 'weekly' ? 'last-week' : 'this-month');
}

window.onPayrollCyclePick = function (itemEl) {
  onPayrollCycleChange(itemEl.dataset.val);
};

async function submitPayrollCalc(ev) {
  ev.preventDefault();
  const period = {
    pay_cycle: document.getElementById('hr-pay-cycle').value,
    period_start: document.getElementById('hr-pay-start').value,
    period_end: document.getElementById('hr-pay-end').value,
  };
  await hrRun('pay:calc', hrSubmitBtn(ev), async () => {
    if (!period.period_start || !period.period_end) throw hrFail('Pilih tanggal mulai dan selesai periode');
    if (period.period_end < period.period_start) throw hrFail('Tanggal selesai tidak boleh sebelum tanggal mulai');
    if (period.period_end > hrTodayWib()) throw hrFail('Periode payroll tidak boleh melewati hari ini');
    const res = await hrApi('POST', '/hr/payroll/calculate', period);
    cModal('m-hr-pay-period');
    showPayrollCalcResult(res);
  });
}

async function recalcPayroll(id, btn) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return;
  await hrRun('pay:calc', btn, async () => {
    const res = await hrApi('POST', '/hr/payroll/calculate', {
      pay_cycle: p.pay_cycle, period_start: p.period_start, period_end: p.period_end,
    });
    showPayrollCalcResult(res);
  });
}

function showPayrollCalcResult(res) {
  const c = hrCaps();
  const items = Array.isArray(res?.items) ? res.items : [];
  const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
  _hrPendingCalc = { pay_cycle: res.pay_cycle, period_start: res.period_start, period_end: res.period_end };
  const canFinalize = c.payrollProcess && res.existing_status !== 'paid' && items.length > 0;
  const refinalize = res.existing_status === 'finalized' || res.existing_status === 'draft';

  const warnHtml = warnings.length ? `
    <div class="hr-warn">
      <div class="hr-warn-title">Perlu diperiksa sebelum finalisasi</div>
      <ul class="hr-warn-list">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
    </div>` : '';

  const rows = items.map(it => {
    const potHadir = (Number(it.absence_deduction) || 0) + (Number(it.late_deduction) || 0);
    const notes = it.notes ? String(it.notes).split('\n').filter(Boolean) : [];
    return `
      <tr>
        <td class="tdn">
          <div>${esc(it.nama)}</div>
          <div class="hr-cell-sub">${hrIsPieceSlip(it) ? 'tenaga borongan' : `hadir ${Number(it.present_days) || 0}/${Number(it.expected_workdays) || 0} hari`}</div>
          ${notes.map(n => `<div class="hr-cell-sub">${esc(n)}</div>`).join('')}
        </td>
        <td class="tdr">${idr((Number(it.basic_salary) || 0) + (Number(it.allowance) || 0) + (Number(it.spk_incentives) || 0))}${Number(it.spk_incentives) ? `<div class="hr-cell-sub">borongan ${idr(it.spk_incentives)}</div>` : ''}</td>
        <td class="tdr">${it.overtime_hours ? `${idr(it.overtime_pay)}<div class="hr-cell-sub">${esc(it.overtime_hours)} jam</div>` : '—'}</td>
        <td class="tdr ${it.attendance_reward ? 'hr-cell-pos' : 'hr-cell-mut'}">${it.attendance_reward ? `+${idr(it.attendance_reward)}` : '—'}</td>
        <td class="tdr ${potHadir ? 'hr-cell-neg' : 'hr-cell-mut'}">${potHadir
          ? `-${idr(potHadir)}<div class="hr-cell-sub">${(Number(it.unpaid_absent_days) || 0) + (Number(it.unpaid_leave_days) || 0)} hari · ${Number(it.late_minutes) || 0} menit telat</div>`
          : `—${it.leave_quota_used ? `<div class="hr-cell-sub">kuota ${esc(it.leave_quota_used)} hari</div>` : ''}`}</td>
        <td class="tdr ${it.loan_deduction ? 'hr-cell-neg' : 'hr-cell-mut'}">${it.loan_deduction ? `-${idr(it.loan_deduction)}` : '—'}</td>
        <td class="tdr u-fw700">${idr(it.net_salary)}</td>
      </tr>`;
  }).join('');

  let footNote = 'Finalisasi mengunci rincian kehadiran, memotong kuota cuti yang terpakai dan sisa kasbon, lalu mengakui beban gaji ke jurnal (5-4001 / 2-1004). Kas baru keluar saat ditekan "Bayar". Kalau jurnal gagal dibuat, finalisasi dibatalkan seluruhnya.';
  if (res.existing_status === 'paid') footNote = 'Periode ini sudah dibayar. Batalkan pembayarannya dulu kalau memang perlu dihitung ulang.';
  else if (!c.payrollProcess) footNote = 'Ini simulasi. Finalisasi butuh izin "Hitung, Kunci & Bayar Gaji".';

  const html = `
    <div class="mhd">
      <div class="mtitle">Kalkulasi ${esc(hrDate(res.period_start))} – ${esc(hrDate(res.period_end))}</div>
      ${hrCloseBtn('m-hr-pay-calc')}
    </div>
    <div class="hr-form">
      ${warnHtml}
      <div class="hr-calc-sum">Total gaji bersih: <strong class="u-accent">${idr(res.total_amount)}</strong> untuk ${items.length} karyawan</div>
      <div class="hr-calc-sub">${Number(res.expected_workdays) || 0} hari kerja · lembur ${idr(res.overtime_rate)}/jam · batas potongan ${Number(res.max_deduction_pct) || 0}% per pembayaran</div>
      ${items.length ? `
      <div class="tw hr-scroll">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th class="tdr">Pokok + Tunj.</th>
              <th class="tdr">Lembur</th>
              <th class="tdr">Reward</th>
              <th class="tdr">Kehadiran</th>
              <th class="tdr">Kasbon</th>
              <th class="tdr">Bersih</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>` : '<div class="hr-note">Tidak ada karyawan yang bisa dibayar untuk periode dan siklus ini.</div>'}
      <div class="hr-note">${esc(footNote)}</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-calc')">Tutup</button>
        ${canFinalize ? `<button type="button" class="btn btn-acc" onclick="finalizePayroll(this)">${refinalize ? 'Finalisasi Ulang (ganti hasil lama)' : 'Finalisasi &amp; Akui Beban'}</button>` : ''}
      </div>
    </div>
  `;
  createOrShowModal('m-hr-pay-calc', html, 'width:780px;max-width:95vw');
}

async function finalizePayroll(btn) {
  const period = _hrPendingCalc;
  if (!period) return;
  await hrRun('pay:finalize', btn, async () => {
    // Angka dihitung ulang di server — payload ini hanya menentukan periodenya.
    const res = await hrApi('POST', '/hr/payroll/finalize', period);
    cModal('m-hr-pay-calc');
    _hrActiveTab = 'payroll';
    _hrStatusFilter = 'all';
    _hrSearch = '';
    _hrOpenPayroll = res?.payroll?.id || null;
    await loadHrData();
    showFinalizeResult(res);
  });
}

function showFinalizeResult(res) {
  const c = hrCaps();
  const p = res?.payroll || {};
  const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
  const items = Array.isArray(res?.items) ? res.items : [];
  const html = `
    <div class="mhd">
      <div class="mtitle">Payroll Difinalisasi</div>
      ${hrCloseBtn('m-hr-pay-result')}
    </div>
    <div class="hr-form">
      <div class="hr-calc-sum">${esc(hrPayrollLabel(p))}</div>
      <div class="hr-calc-sub">Total ${idr(p.total_amount)} untuk ${items.length} karyawan · ${res?.journal_entry_id ? 'beban gaji sudah terjurnal' : 'tidak ada beban yang perlu dijurnal'}</div>
      ${warnings.length ? `
        <div class="hr-warn">
          <div class="hr-warn-title">${warnings.length} catatan dari perhitungan</div>
          <ul class="hr-warn-list">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
        </div>` : '<div class="hr-note">Tidak ada catatan. Semua karyawan terhitung normal.</div>'}
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-result')">Tutup</button>
        ${c.payrollProcess && p.id && Number(p.total_amount) > 0
          ? `<button type="button" class="btn btn-acc" onclick="openPayPayrollModal('${hrArg(p.id)}')">Bayar Sekarang</button>` : ''}
      </div>
    </div>`;
  createOrShowModal('m-hr-pay-result', html, 'width:600px;max-width:95vw');
}

/** Pilihan akun kas/bank dari modul Keuangan (ACCOUNTS global) */
async function hrCashAccountOptions() {
  const has = () => typeof ACCOUNTS !== 'undefined' && Array.isArray(ACCOUNTS) && ACCOUNTS.length > 0;
  if (!has() && typeof loadAkun === 'function') await loadAkun();
  const accounts = has() ? ACCOUNTS : [];
  return accounts.map(a => ({
    val: a.id,
    label: `${a.nama || 'Akun'}${a.saldo != null ? ` — saldo ${idr(a.saldo)}` : ''}`,
  }));
}

async function openPayPayrollModal(id) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return toast('Payroll tidak ditemukan — muat ulang halaman', 'error');
  cModal('m-hr-pay-result');
  const accOpts = await hrCashAccountOptions();
  if (!accOpts.length) return toast('Belum ada akun kas/bank — buat dulu di Keuangan', 'error');
  const today = hrTodayWib();
  const html = `
    <div class="mhd">
      <div class="mtitle">Bayar Gaji</div>
      ${hrCloseBtn('m-hr-pay')}
    </div>
    <form class="hr-form" onsubmit="submitPayPayroll(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrPayrollLabel(p))}</span>
        <span class="hr-quota-num">${idr(p.total_amount)}</span>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Dibayar dari akun</label>
        ${hrCsel('hr-pay-account', accOpts, '', '— Pilih akun kas/bank —')}
        <div class="hr-hint">Tidak ada pilihan default: gaji yang dibayar dari rekening bank harus terbukukan ke rekening itu, bukan ke kas kecil.</div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Tanggal bayar</label>
        ${hrDpHtml('hr-pay-date', today, 'Pilih tanggal bayar')}
      </div>
      <div class="hr-note">Jurnal: Dr 2-1004 Hutang Gaji / Cr akun yang dipilih. Pembayaran yang salah bisa dibatalkan selama periode bukunya belum ditutup.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay')">Batal</button>
        <button type="submit" class="btn btn-acc">Bayar ${idr(p.total_amount)}</button>
      </div>
    </form>`;
  createOrShowModal('m-hr-pay', html);
  dpInitFromEl('hr-pay-date', { ph: 'Pilih tanggal bayar' });
}

async function submitPayPayroll(ev, id) {
  ev.preventDefault();
  await hrRun(`pay:${id}`, hrSubmitBtn(ev), async () => {
    const accountId = document.getElementById('hr-pay-account')?.value || '';
    const tanggal = document.getElementById('hr-pay-date')?.value || hrTodayWib();
    if (!accountId) throw hrFail('Pilih akun kas/bank sumber dana');
    if (tanggal > hrTodayWib()) throw hrFail('Tanggal bayar tidak boleh di masa depan');
    const period = _hrPayrolls.find(x => x.id === id);
    if (period?.period_start && tanggal < String(period.period_start).slice(0, 10)) {
      throw hrFail('Tanggal bayar tidak boleh sebelum awal periode payroll');
    }
    const res = await hrApi('POST', `/hr/payroll/${encodeURIComponent(id)}/pay`, { account_id: accountId, tanggal });
    cModal('m-hr-pay');
    hrToastWarnings(res?.warnings, 'Gaji dibayar & terjurnal');
    await loadHrData();
  });
}

function unpayPayroll(id) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return;
  showConfirm(
    'Batalkan Pembayaran',
    `Jurnal pembayaran ${hrPayrollLabel(p)} (${idr(p.total_amount)}) akan dihapus dan statusnya kembali "Menunggu Pembayaran". Lakukan hanya kalau pembayaran tercatat salah — akun, tanggal, atau nominal.`,
    () => hrRun(`unpay:${id}`, null, async () => {
      const res = await hrApi('POST', `/hr/payroll/${encodeURIComponent(id)}/unpay`, {});
      hrToastWarnings(res?.warnings, 'Pembayaran dibatalkan');
      await loadHrData();
    }),
    'Batalkan Pembayaran',
  );
}

function deletePayroll(id) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return;
  showConfirm(
    'Hapus Payroll',
    `${hrPayrollLabel(p)} akan dihapus: rincian slip, jurnal beban gaji, potongan kuota cuti, dan potongan kasbon periode ini dikembalikan. Periodenya bisa dihitung ulang setelah ini.`,
    () => hrRun(`del:${id}`, null, async () => {
      await hrApi('DELETE', `/hr/payroll/${encodeURIComponent(id)}`);
      toast('Payroll dihapus, potongan dikembalikan', 'success');
      if (_hrOpenPayroll === id) _hrOpenPayroll = null;
      await loadHrData();
    }),
    'Hapus',
  );
}

// ── PARAMETER PAYROLL ─────────────────────────────────────────────────────
// Parameter kehadiran (jam masuk, toleransi, potongan telat, reward) diatur di
// halaman Absensi → Kebijakan; keduanya menulis ke tempat yang sama.

async function openPayrollSettingsModal(btn) {
  await hrRun('pay:settings', btn, async () => {
    const s = await hrApi('GET', '/hr/payroll/settings');
    const html = `
      <div class="mhd">
        <div class="mtitle">Parameter Payroll</div>
        ${hrCloseBtn('m-hr-pay-settings')}
      </div>
      <form class="hr-form" onsubmit="submitPayrollSettings(event)">
        <div class="hr-form-row">
          <label class="lbl">Tarif lembur (Rp/jam)</label>
          <input type="number" id="hr-set-ot-rate" class="inp" min="0" step="1" inputmode="numeric" value="${Number(s.overtime_rate_per_hour) || 0}" required>
        </div>
        <div class="hr-form-grid">
          <div>
            <label class="lbl">Batas total potongan (% per pembayaran)</label>
            <input type="number" id="hr-set-max-ded" class="inp" min="0" max="100" step="1" value="${Number(s.payroll_max_deduction_pct) || 0}" required>
          </div>
          <div>
            <label class="lbl">Batas lembur (jam per hari kerja)</label>
            <input type="number" id="hr-set-ot-max" class="inp" min="0" max="24" step="0.5" value="${Number(s.overtime_max_hours_per_day) || 0}" required>
          </div>
        </div>
        <div class="hr-hint">Potongan telat dan cicilan kasbon dihentikan saat mencapai batas; kelebihan telat dibebaskan dan cicilan ditunda ke periode berikutnya. 0 jam = tanpa batas lembur.</div>
        <div class="hr-note">Angka default (50% dan 4 jam) mengacu PP 36/2021 dan PP 35/2021 — cek ulang ke Disnaker sebelum diubah. Jam masuk, toleransi, potongan telat, dan reward kehadiran ada di halaman Absensi → Kebijakan.</div>
        <div class="hr-foot">
          <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-settings')">Batal</button>
          <button type="submit" class="btn btn-acc">Simpan Parameter</button>
        </div>
      </form>`;
    createOrShowModal('m-hr-pay-settings', html);
  });
}

async function submitPayrollSettings(ev) {
  ev.preventDefault();
  await hrRun('pay:settings:save', hrSubmitBtn(ev), async () => {
    const num = (id) => Number(document.getElementById(id)?.value);
    const payload = {
      overtime_rate_per_hour: num('hr-set-ot-rate'),
      payroll_max_deduction_pct: num('hr-set-max-ded'),
      overtime_max_hours_per_day: num('hr-set-ot-max'),
    };
    if (Object.values(payload).some(v => !Number.isFinite(v) || v < 0)) throw hrFail('Isi semua parameter dengan angka ≥ 0');
    await hrApi('PUT', '/hr/payroll/settings', payload);
    cModal('m-hr-pay-settings');
    toast('Parameter payroll disimpan', 'success');
  });
}

// ── TAB: CUTI & IZIN ──────────────────────────────────────────────────────

/** Pengajuan/kasbon milik akun yang sedang login */
function hrIsOwnRequest(r) {
  const me = hrMe();
  return Boolean(me && (r?.employee_profiles?.user_id === me || r?.user_id === me));
}

function hrRequestName(r) {
  return r?.employee_profiles?.nama || r?.app_users?.nama || 'Karyawan';
}

function hrToneFor(status) {
  if (['approved', 'paid_off'].includes(status)) return 'hr-acc-ok';
  if (['pending', 'active'].includes(status)) return 'hr-acc-warn';
  if (['rejected', 'cancelled'].includes(status)) return 'hr-acc-danger';
  return '';
}

function hrDecisionActions(kind, r, canManage) {
  const c = hrCaps();
  if (!canManage) return '';
  const id = hrArg(r.id);
  if (hrIsOwnRequest(r) && !c.admin) {
    return r.status === 'pending' ? '<span class="hr-cell-sub">Milik sendiri — diputuskan pengelola lain</span>' : '';
  }
  const approveFn = { leave: 'approveLeave', overtime: 'approveOvertime', piece: 'approvePieceWork' }[kind];
  if (r.status === 'pending') {
    return `<div class="hr-row-actions">
      <button class="btn btn-sm btn-acc" onclick="event.stopPropagation();${approveFn}('${id}', this)">Setujui</button>
      <button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openRejectModal('${kind}','${id}')">Tolak</button>
    </div>`;
  }
  if (r.status === 'approved') {
    return `<div class="hr-row-actions">
      <button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openRejectModal('${kind}','${id}', true)">Batalkan</button>
    </div>`;
  }
  return '';
}

function renderLeavesTable(list) {
  const c = hrCaps();
  const canManage = c.leaveManage;
  const me = hrMyProfile();
  const rows = _hrLeaves.filter(l => hrStatusOk(l.status) && hrMatch(hrRequestName(l)));

  if (!_hrLeaves.length) {
    return hrEmpty(list, 'Belum ada pengajuan cuti',
      'Cuti tahunan yang disetujui memotong kuota; cuti di luar tanggungan memotong gaji tanpa memakai kuota.',
      (canManage || me) ? `<button class="btn btn-acc" onclick="openAddLeaveModal()">${hrIcon('plus')} Ajukan Cuti / Izin</button>` : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci atau pilih filter "Semua".');

  // Hanya https yang dijadikan tautan. Baris lama (sebelum validasi di Worker)
  // bisa berisi skema lain, termasuk javascript:.
  const attachmentUrl = (l) => (/^https:\/\//i.test(String(l.attachment_url || '')) ? String(l.attachment_url) : '');
  const reasonHtml = (l) => `
    <div>${esc(l.reason || '—')}</div>
    ${attachmentUrl(l) ? `<div class="hr-cell-sub"><a href="${esc(attachmentUrl(l))}" target="_blank" rel="noopener noreferrer">Lihat lampiran</a></div>` : ''}
    ${l.rejection_note ? `<div class="hr-cell-sub hr-cell-neg">Ditolak: ${esc(l.rejection_note)}</div>` : ''}`;

  list.innerHTML = `
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th>Jenis</th>
              <th>Tanggal</th>
              <th>Alasan</th>
              <th>Status</th>
              ${canManage ? '<th class="tdr">Aksi</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${rows.map(l => `
              <tr>
                <td class="tdn"><div class="u-fw700 u-t13">${esc(hrRequestName(l))}</div></td>
                <td><span class="badge u-accent2">${esc(hrLabel(HR_LEAVE_TYPE, l.leave_type))}</span></td>
                <td>
                  <div class="u-fw600">${esc(hrDate(l.start_date))} – ${esc(hrDate(l.end_date))}</div>
                  <div class="hr-cell-sub">${Number(l.duration_days) || 0} hari kerja</div>
                </td>
                <td>${reasonHtml(l)}</td>
                <td>${hrStatusBadge(l.status)}</td>
                ${canManage ? `<td class="tdr">${hrDecisionActions('leave', l, canManage) || '—'}</td>` : ''}
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${rows.map(l => `
          <div class="mcard ${hrToneFor(l.status)}">
            <div class="mcard-row1">
              <div class="mcard-cust">${esc(hrRequestName(l))}<span class="mcard-ono">${esc(hrLabel(HR_LEAVE_TYPE, l.leave_type))}</span></div>
              ${hrStatusBadge(l.status)}
            </div>
            <div class="mcard-kv"><span class="k">Tanggal</span><span class="v">${esc(hrDate(l.start_date))} – ${esc(hrDate(l.end_date))}</span></div>
            <div class="mcard-kv"><span class="k">Durasi</span><span class="v">${Number(l.duration_days) || 0} hari kerja</span></div>
            <div class="hr-mcard-note">${reasonHtml(l)}</div>
            ${canManage && hrDecisionActions('leave', l, canManage) ? `<div class="mcard-foot">${hrDecisionActions('leave', l, canManage)}</div>` : ''}
          </div>`).join('')}
      </div>
    </div>
  `;
}

// ── TAB: SPKL LEMBUR ──────────────────────────────────────────────────────

function renderOvertimeTable(list) {
  const c = hrCaps();
  const canManage = c.overtimeManage;
  const me = hrMyProfile();
  const rows = _hrOvertimes.filter(o => hrStatusOk(o.status)
    && (hrMatch(hrRequestName(o)) || hrMatch(o.orders?.nomor_order)));

  if (!_hrOvertimes.length) {
    return hrEmpty(list, 'Belum ada pengajuan lembur',
      'Lembur yang disetujui otomatis menambah gaji di periode payroll yang memuat tanggalnya.',
      (canManage || me) ? `<button class="btn btn-acc" onclick="openAddOvertimeModal()">${hrIcon('plus')} Ajukan SPKL Lembur</button>` : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci atau pilih filter "Semua".');

  const orderHtml = (o) => o.orders?.nomor_order
    ? `<span class="hr-order-pill">${hrIcon('bag', 11)}${esc(o.orders.nomor_order)}</span>`
    : '<span class="badge">Operasional Umum</span>';
  const reasonHtml = (o) => `
    <div>${esc(o.reason || '—')}</div>
    ${o.rejection_note ? `<div class="hr-cell-sub hr-cell-neg">Ditolak: ${esc(o.rejection_note)}</div>` : ''}`;

  list.innerHTML = `
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th>SPK / Order</th>
              <th>Tanggal</th>
              <th class="tdr">Durasi</th>
              <th>Alasan</th>
              <th>Status</th>
              ${canManage ? '<th class="tdr">Aksi</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${rows.map(o => `
              <tr>
                <td class="tdn"><div class="u-fw700 u-t13">${esc(hrRequestName(o))}</div></td>
                <td>${orderHtml(o)}</td>
                <td><div class="u-fw600">${esc(hrDate(o.date))}</div></td>
                <td class="tdr u-fw700">${esc(o.duration_hours)} jam</td>
                <td>${reasonHtml(o)}</td>
                <td>${hrStatusBadge(o.status)}</td>
                ${canManage ? `<td class="tdr">${hrDecisionActions('overtime', o, canManage) || '—'}</td>` : ''}
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${rows.map(o => `
          <div class="mcard ${hrToneFor(o.status)}">
            <div class="mcard-row1">
              <div class="mcard-cust">${esc(hrRequestName(o))}<span class="mcard-ono">${esc(hrDate(o.date))} · ${esc(o.duration_hours)} jam</span></div>
              ${hrStatusBadge(o.status)}
            </div>
            <div class="mcard-kv"><span class="k">Order</span><span class="v">${orderHtml(o)}</span></div>
            <div class="hr-mcard-note">${reasonHtml(o)}</div>
            ${canManage && hrDecisionActions('overtime', o, canManage) ? `<div class="mcard-foot">${hrDecisionActions('overtime', o, canManage)}</div>` : ''}
          </div>`).join('')}
      </div>
    </div>
  `;
}

// ── TAB: BORONGAN ─────────────────────────────────────────────────────────
// Upah tenaga borongan = volume × tarif per pekerjaan. Yang disetujui masuk
// payroll berikutnya sebagai "Upah Borongan" (termasuk susulan); payroll yang
// memasukkannya tercatat di payroll_id, jadi tidak bisa dibayar dua kali.

function hrQty(n) {
  return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

function hrPieceStatusHtml(w) {
  if (w.status !== 'approved') return hrStatusBadge(w.status);
  const p = w.payrolls;
  if (p?.status === 'paid') {
    return `<span class="badge hr-badge-ok">Sudah Dibayar</span><div class="hr-cell-sub">${esc(hrPeriodText(p))}</div>`;
  }
  if (p) return `<span class="badge hr-badge-warn">Masuk Payroll</span><div class="hr-cell-sub">${esc(hrLabel(HR_STATUS, p.status))} · ${esc(hrPeriodText(p))}</div>`;
  return '<span class="badge hr-badge-warn">Disetujui</span><div class="hr-cell-sub">Ikut payroll berikutnya</div>';
}

function hrPieceActions(w) {
  const c = hrCaps();
  const id = hrArg(w.id);
  const own = hrIsOwnRequest(w);
  const creator = Boolean(w.created_by && w.created_by === hrMe());
  const btns = [];
  const edit = `<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openPieceWorkModal('${id}')">Ubah</button>`;
  const del = `<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();deletePieceWork('${id}', this)">Hapus</button>`;
  if (c.pieceManage && (!own || c.admin)) {
    if (w.status === 'pending') {
      btns.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();approvePieceWork('${id}', this)">Setujui</button>`);
      btns.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openRejectModal('piece','${id}')">Tolak</button>`);
      btns.push(edit, del);
    } else if (w.status === 'approved' && w.payrolls?.status !== 'paid') {
      btns.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openRejectModal('piece','${id}', true)">Batalkan</button>`);
    } else if (w.status === 'rejected') {
      btns.push(del);
    }
  } else if (own && creator && w.status === 'pending') {
    btns.push(edit, del);
  } else if (own && c.pieceManage && w.status === 'pending') {
    return '<span class="hr-cell-sub">Milik sendiri — diputuskan pengelola lain</span>';
  }
  return btns.length ? `<div class="hr-row-actions">${btns.join('')}</div>` : '';
}

function renderPieceTable(list) {
  const c = hrCaps();
  const me = hrMyProfile();
  const rows = _hrPieceWorks.filter(w => (_hrStatusFilter === 'all' || hrPieceState(w) === _hrStatusFilter)
    && (hrMatch(hrRequestName(w)) || hrMatch(w.pekerjaan) || hrMatch(w.orders?.nomor_order)));

  if (!_hrPieceWorks.length) {
    return hrEmpty(list, 'Belum ada pekerjaan borongan',
      'Catat pekerjaan tenaga borongan (volume × tarif). Yang disetujui otomatis masuk payroll berikutnya sebagai Upah Borongan.',
      (c.pieceManage || me) ? `<button class="btn btn-acc" onclick="openPieceWorkModal()">${hrIcon('plus')} ${c.pieceManage ? 'Catat Pekerjaan' : 'Laporkan Pekerjaan'}</button>` : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci atau pilih filter "Semua".');

  const sum = rows.filter(w => w.status !== 'rejected').reduce((s, w) => s + (Number(w.total) || 0), 0);
  const unpaid = rows.filter(w => hrPieceState(w) === 'unpaid').reduce((s, w) => s + (Number(w.total) || 0), 0);
  const orderHtml = (w) => w.orders?.nomor_order
    ? `<span class="hr-order-pill">${hrIcon('bag', 11)}${esc(w.orders.nomor_order)}</span>` : '';
  const workHtml = (w) => `
    <div class="u-fw600">${esc(w.pekerjaan)}</div>
    ${orderHtml(w) ? `<div class="hr-cell-sub">${orderHtml(w)}</div>` : ''}
    ${w.notes ? `<div class="hr-cell-sub">${esc(w.notes)}</div>` : ''}
    ${w.rejection_note ? `<div class="hr-cell-sub hr-cell-neg">Ditolak: ${esc(w.rejection_note)}</div>` : ''}`;
  const volHtml = (w) => `${esc(hrQty(w.qty))} ${esc(w.satuan)} × ${idr(w.tarif)}`;

  list.innerHTML = `
    <div class="hr-calc-sum">Total terlihat: <strong class="u-accent">${idr(sum)}</strong> · disetujui belum dibayar ${idr(unpaid)}</div>
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th>Tanggal</th>
              <th>Pekerjaan</th>
              <th class="tdr">Volume × Tarif</th>
              <th class="tdr">Total</th>
              <th>Status</th>
              <th class="tdr">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(w => `
              <tr>
                <td class="tdn"><div class="u-fw700 u-t13">${esc(hrRequestName(w))}</div></td>
                <td>${esc(hrDate(w.work_date))}</td>
                <td>${workHtml(w)}</td>
                <td class="tdr">${volHtml(w)}</td>
                <td class="tdr u-fw700">${idr(w.total)}</td>
                <td>${hrPieceStatusHtml(w)}</td>
                <td class="tdr">${hrPieceActions(w) || '—'}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${rows.map(w => `
          <div class="mcard ${hrToneFor(w.status)}">
            <div class="mcard-row1">
              <div class="mcard-cust">${esc(hrRequestName(w))}<span class="mcard-ono">${esc(hrDate(w.work_date))}</span></div>
              <span class="u-fw700">${idr(w.total)}</span>
            </div>
            <div class="hr-mcard-note">${workHtml(w)}</div>
            <div class="mcard-kv"><span class="k">Volume</span><span class="v">${volHtml(w)}</span></div>
            <div class="mcard-kv"><span class="k">Status</span><span class="v">${hrPieceStatusHtml(w)}</span></div>
            ${hrPieceActions(w) ? `<div class="mcard-foot">${hrPieceActions(w)}</div>` : ''}
          </div>`).join('')}
      </div>
    </div>
  `;
}

async function hrLoadPieceRates(force = false) {
  if (_hrPieceRates && !force) return _hrPieceRates;
  const res = await hrApi('GET', '/hr/piece-rates');
  _hrPieceRates = Array.isArray(res) ? res : [];
  return _hrPieceRates;
}

async function openPieceWorkModal(id = null) {
  const c = hrCaps();
  const me = hrMyProfile();
  const work = id ? _hrPieceWorks.find(w => w.id === id) : null;
  if (id && !work) return toast('Pekerjaan tidak ditemukan — muat ulang halaman', 'error');
  if (!c.pieceManage && !me) return toast('Akun kamu belum terhubung ke profil karyawan. Hubungi HR.', 'error');

  // Pekerjaan untuk diri sendiri tetap boleh dicatat, tapi disetujui pengelola lain.
  const empOpts = c.pieceManage && !work ? hrEmployeeOptions() : [];
  if (c.pieceManage && !work && !empOpts.length) return toast('Belum ada karyawan aktif', 'error');
  const defaultEmp = empOpts.find(o => _hrEmployees.find(e => e.id === o.val)?.pay_basis === 'piece')?.val || empOpts[0]?.val || '';

  let rates = [];
  try { rates = (await hrLoadPieceRates()).filter(r => r.active || r.id === work?.rate_id); } catch { rates = []; }
  const rateOpts = [{ val: '', label: 'Tanpa katalog (isi manual)' },
    ...rates.map(r => ({ val: r.id, label: `${r.nama} — ${idr(r.tarif)}/${r.satuan}` }))];
  const orderOpts = await hrActiveOrderOptions();
  if (work?.order_id && !orderOpts.some(o => o.val === work.order_id)) {
    orderOpts.unshift({ val: work.order_id, label: work.orders?.nomor_order || 'Order terkait' });
  }
  const v = (x) => esc(x ?? '');

  const html = `
    <div class="mhd">
      <div class="mtitle">${work ? 'Ubah Pekerjaan Borongan' : (c.pieceManage ? 'Catat Pekerjaan Borongan' : 'Laporkan Pekerjaan Borongan')}</div>
      ${hrCloseBtn('m-hr-piece')}
    </div>
    <form class="hr-form" onsubmit="submitPieceWork(event, ${work ? `'${hrArg(work.id)}'` : 'null'})">
      ${work ? `<div class="hr-quota"><span>Karyawan</span><span class="hr-quota-num">${esc(hrRequestName(work))}</span></div>` : (c.pieceManage ? `
      <div class="hr-form-row">
        <label class="lbl">Karyawan</label>
        ${hrCsel('hr-pw-emp', empOpts, defaultEmp, '— Pilih karyawan —')}
      </div>` : '')}
      <div class="hr-form-row">
        <label class="lbl">Tarif dari katalog</label>
        ${hrCsel('hr-pw-rate', rateOpts, work?.rate_id || '', 'Tanpa katalog (isi manual)', 'onPieceRatePick')}
      </div>
      <div class="hr-form-row">
        <label class="lbl">Pekerjaan</label>
        <input type="text" id="hr-pw-job" class="inp" maxlength="160" placeholder="Pasang neonbox / las rangka / potong akrilik..." value="${v(work?.pekerjaan)}" required>
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Volume</label>
          <input type="number" id="hr-pw-qty" class="inp" min="0.01" step="0.01" inputmode="decimal" placeholder="10" value="${work ? Number(work.qty) || '' : ''}" oninput="onPieceCalc()" required>
        </div>
        <div>
          <label class="lbl">Satuan</label>
          <input type="text" id="hr-pw-unit" class="inp" maxlength="30" placeholder="m² / unit / titik / paket" value="${v(work?.satuan)}" oninput="onPieceCalc()" required>
        </div>
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Tarif per satuan (Rp)</label>
          <input type="number" id="hr-pw-rate-amt" class="inp" min="0" step="1" inputmode="numeric" placeholder="25000" value="${work ? Number(work.tarif) || 0 : ''}" oninput="onPieceCalc()" required>
        </div>
        <div>
          <label class="lbl">Tanggal Pekerjaan</label>
          ${hrDpHtml('hr-pw-date', work?.work_date || hrTodayWib(), 'Pilih tanggal')}
        </div>
      </div>
      <div class="hr-quota"><span>Total upah pekerjaan ini</span><span class="hr-quota-num" id="hr-pw-total">${idr(work?.total || 0)}</span></div>
      ${orderOpts.length ? `
      <div class="hr-form-row">
        <label class="lbl">Untuk Order (opsional)</label>
        ${hrCsel('hr-pw-order', [{ val: '', label: 'Tidak terkait order' }, ...orderOpts], work?.order_id || '', 'Tidak terkait order')}
      </div>` : ''}
      <div class="hr-form-row">
        <label class="lbl">Catatan</label>
        <input type="text" id="hr-pw-notes" class="inp" maxlength="500" placeholder="Lokasi, ukuran, dsb." value="${v(work?.notes)}">
      </div>
      <div class="hr-hint">Tarif disalin ke catatan ini — mengubah katalog nanti tidak mengubah pekerjaan yang sudah tercatat. Setelah disetujui, upahnya masuk payroll berikutnya sesuai siklus bayar karyawan.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-piece')">Batal</button>
        <button type="submit" class="btn btn-acc">${work ? 'Simpan Perubahan' : 'Simpan'}</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-piece', html);
  dpInitFromEl('hr-pw-date', { ph: 'Pilih tanggal' });
  onPieceCalc();
}

function onPieceRatePick(itemEl) {
  const rate = (_hrPieceRates || []).find(r => r.id === itemEl?.dataset?.val);
  if (!rate) return;
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  set('hr-pw-job', rate.nama);
  set('hr-pw-unit', rate.satuan);
  set('hr-pw-rate-amt', Number(rate.tarif) || 0);
  onPieceCalc();
}

function onPieceCalc() {
  const qty = Number(document.getElementById('hr-pw-qty')?.value) || 0;
  const tarif = Number(document.getElementById('hr-pw-rate-amt')?.value) || 0;
  const el = document.getElementById('hr-pw-total');
  if (el) el.textContent = idr(Math.round(qty * tarif));
}

async function submitPieceWork(ev, id) {
  ev.preventDefault();
  await hrRun(`piece:${id || 'new'}`, hrSubmitBtn(ev), async () => {
    const g = (k) => (document.getElementById(k)?.value ?? '').trim();
    const qty = Number(g('hr-pw-qty'));
    const tarif = Number(g('hr-pw-rate-amt'));
    const date = g('hr-pw-date');
    if (!g('hr-pw-job')) throw hrFail('Nama pekerjaan wajib diisi');
    if (!g('hr-pw-unit')) throw hrFail('Satuan wajib diisi');
    if (!(qty > 0) || Math.round(qty * 100) / 100 !== qty) throw hrFail('Volume harus lebih dari 0 (maksimal dua desimal)');
    if (!Number.isFinite(tarif) || tarif < 0) throw hrFail('Tarif harus angka ≥ 0 (tanpa titik ribuan)');
    if (!date) throw hrFail('Pilih tanggal pekerjaan');
    if (date > hrTodayWib()) throw hrFail('Tanggal pekerjaan tidak boleh di masa depan');
    const payload = {
      rate_id: g('hr-pw-rate') || null,
      pekerjaan: g('hr-pw-job'),
      satuan: g('hr-pw-unit'),
      qty,
      tarif: Math.round(tarif),
      work_date: date,
      notes: g('hr-pw-notes'),
    };
    if (document.getElementById('hr-pw-order')) payload.order_id = g('hr-pw-order') || null;
    if (!id && document.getElementById('hr-pw-emp')) {
      if (!g('hr-pw-emp')) throw hrFail('Pilih karyawan');
      payload.employee_id = g('hr-pw-emp');
    }
    const res = id
      ? await hrApi('PUT', `/hr/piece-works/${encodeURIComponent(id)}`, payload)
      : await hrApi('POST', '/hr/piece-works', payload);
    cModal('m-hr-piece');
    hrToastWarnings(res?.warnings, id ? 'Pekerjaan borongan diperbarui' : 'Pekerjaan borongan tercatat — menunggu persetujuan');
    await loadHrData();
  });
}

async function approvePieceWork(id, btn) {
  await hrRun(`piece:${id}`, btn, async () => {
    const res = await hrApi('PUT', `/hr/piece-works/${encodeURIComponent(id)}`, { status: 'approved' });
    hrToastWarnings(res?.warnings, 'Pekerjaan borongan disetujui — ikut payroll berikutnya');
    await loadHrData();
  });
}

function deletePieceWork(id, btn) {
  const w = _hrPieceWorks.find(x => x.id === id);
  if (!w) return;
  showConfirm(
    'Hapus Pekerjaan Borongan',
    `Hapus catatan "${w.pekerjaan}" (${hrRequestName(w)}, ${idr(w.total)})? Riwayatnya tetap tercatat.`,
    () => hrRun(`piece:${id}`, btn, async () => {
      await hrApi('DELETE', `/hr/piece-works/${encodeURIComponent(id)}`);
      toast('Pekerjaan borongan dihapus', 'success');
      await loadHrData();
    }),
    'Hapus',
  );
}

// ── MODAL: KATALOG TARIF BORONGAN ─────────────────────────────────────────

async function openPieceRatesModal() {
  const c = hrCaps();
  if (!c.pieceManage) return;
  await hrRun('piece-rates:open', null, async () => {
    const rates = await hrLoadPieceRates(true);
    const rowsHtml = rates.length ? rates.map(r => `
      <tr class="${r.active ? '' : 'hr-cell-mut'}">
        <td class="tdn"><div class="u-fw600">${esc(r.nama)}</div>${r.catatan ? `<div class="hr-cell-sub">${esc(r.catatan)}</div>` : ''}</td>
        <td>${esc(r.satuan)}</td>
        <td class="tdr u-fw700">${idr(r.tarif)}</td>
        <td>${r.active ? '<span class="badge hr-badge-ok">Aktif</span>' : '<span class="badge">Nonaktif</span>'}</td>
        <td class="tdr"><div class="hr-row-actions">
          <button type="button" class="btn btn-sm btn-ghost" onclick="editPieceRate('${hrArg(r.id)}')">Ubah</button>
          <button type="button" class="btn btn-sm btn-ghost" onclick="togglePieceRate('${hrArg(r.id)}', this)">${r.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
        </div></td>
      </tr>`).join('') : '<tr><td colspan="5" class="hr-cell-mut u-tc">Belum ada tarif. Tambahkan pekerjaan yang sering diborongkan.</td></tr>';

    const html = `
      <div class="mhd">
        <div class="mtitle">Katalog Tarif Borongan</div>
        ${hrCloseBtn('m-hr-piece-rates')}
      </div>
      <div class="hr-form">
        <form onsubmit="submitPieceRate(event)">
          <input type="hidden" id="hr-pr-id" value="">
          <div class="hr-section" id="hr-pr-title">Tambah Tarif</div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Nama Pekerjaan</label>
              <input type="text" id="hr-pr-name" class="inp" maxlength="120" placeholder="Pasang neonbox" required>
            </div>
            <div>
              <label class="lbl">Satuan</label>
              <input type="text" id="hr-pr-unit" class="inp" maxlength="30" placeholder="m² / unit / titik" required>
            </div>
          </div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Tarif per Satuan (Rp)</label>
              <input type="number" id="hr-pr-rate" class="inp" min="0" step="1" inputmode="numeric" placeholder="25000" required>
            </div>
            <div>
              <label class="lbl">Catatan</label>
              <input type="text" id="hr-pr-note" class="inp" maxlength="300" placeholder="Opsional">
            </div>
          </div>
          <div class="hr-foot">
            <button type="submit" class="btn btn-acc" id="hr-pr-submit">Tambah Tarif</button>
          </div>
        </form>
        <div class="hr-hint">Mengubah tarif hanya berlaku untuk pekerjaan yang dicatat sesudahnya.</div>
        <div class="tw hr-scroll">
          <table>
            <thead><tr><th>Pekerjaan</th><th>Satuan</th><th class="tdr">Tarif</th><th>Status</th><th class="tdr">Aksi</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>`;
    createOrShowModal('m-hr-piece-rates', html, 'width:720px;max-width:95vw');
  });
}

function editPieceRate(id) {
  const r = (_hrPieceRates || []).find(x => x.id === id);
  if (!r) return;
  const set = (k, val) => { const el = document.getElementById(k); if (el) el.value = val; };
  set('hr-pr-id', r.id);
  set('hr-pr-name', r.nama);
  set('hr-pr-unit', r.satuan);
  set('hr-pr-rate', Number(r.tarif) || 0);
  set('hr-pr-note', r.catatan || '');
  const title = document.getElementById('hr-pr-title');
  if (title) title.textContent = `Ubah Tarif: ${r.nama}`;
  const btn = document.getElementById('hr-pr-submit');
  if (btn) btn.textContent = 'Simpan Perubahan';
  document.getElementById('hr-pr-name')?.focus();
}

async function submitPieceRate(ev) {
  ev.preventDefault();
  const g = (k) => (document.getElementById(k)?.value ?? '').trim();
  const id = g('hr-pr-id');
  await hrRun(`piece-rate:${id || 'new'}`, hrSubmitBtn(ev), async () => {
    const tarif = Number(g('hr-pr-rate'));
    if (!g('hr-pr-name') || !g('hr-pr-unit')) throw hrFail('Nama pekerjaan dan satuan wajib diisi');
    if (!Number.isFinite(tarif) || tarif < 0) throw hrFail('Tarif harus angka ≥ 0 (tanpa titik ribuan)');
    const payload = { nama: g('hr-pr-name'), satuan: g('hr-pr-unit'), tarif: Math.round(tarif), catatan: g('hr-pr-note') };
    if (id) await hrApi('PUT', `/hr/piece-rates/${encodeURIComponent(id)}`, payload);
    else await hrApi('POST', '/hr/piece-rates', payload);
    toast(id ? 'Tarif diperbarui' : 'Tarif ditambahkan', 'success');
    await openPieceRatesModal();
  });
}

async function togglePieceRate(id, btn) {
  const r = (_hrPieceRates || []).find(x => x.id === id);
  if (!r) return;
  await hrRun(`piece-rate:${id}`, btn, async () => {
    await hrApi('PUT', `/hr/piece-rates/${encodeURIComponent(id)}`, { active: !r.active });
    toast(r.active ? 'Tarif dinonaktifkan' : 'Tarif diaktifkan', 'success');
    await openPieceRatesModal();
  });
}

// ── TAB: KASBON ───────────────────────────────────────────────────────────

function hrLoanActions(l) {
  const c = hrCaps();
  if (!c.loanManage || l.status !== 'active') return '';
  if (hrIsOwnRequest(l) && !c.admin) return '<span class="hr-cell-sub">Milik sendiri — dikelola pengelola lain</span>';
  const id = hrArg(l.id);
  const btns = [
    `<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openLoanEditModal('${id}')">Ubah Cicilan</button>`,
    `<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openLoanRepayModal('${id}')">Pelunasan</button>`,
  ];
  // Pembatalan hanya untuk kasbon yang belum pernah dipotong/dilunasi (salah input).
  if (Number(l.remaining_amount) === Number(l.total_amount)) {
    btns.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();cancelLoan('${id}')">Batalkan</button>`);
  }
  return `<div class="hr-row-actions">${btns.join('')}</div>`;
}

function renderLoansTable(list) {
  const c = hrCaps();
  const rows = _hrLoans.filter(l => hrStatusOk(l.status) && hrMatch(hrRequestName(l)));

  if (!_hrLoans.length) {
    return hrEmpty(list, 'Belum ada kasbon',
      'Kasbon mencatat uang keluar dari kas sebagai piutang, lalu dipotong otomatis dari gaji tiap periode.',
      c.loanManage ? `<button class="btn btn-acc" onclick="openAddLoanModal()">${hrIcon('plus')} Cairkan Kasbon</button>` : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci atau pilih filter "Semua".');

  const progress = (l) => {
    const total = Number(l.total_amount) || 0;
    const sisa = Number(l.remaining_amount) || 0;
    const terbayar = l.status === 'cancelled' ? 0 : Math.max(0, total - sisa);
    const pct = total > 0 ? Math.min(100, Math.round((terbayar / total) * 100)) : 0;
    return { total, sisa, terbayar, pct };
  };
  const bar = (l) => {
    const { terbayar, sisa, pct } = progress(l);
    if (l.status === 'cancelled') return '<span class="hr-cell-sub">Dibatalkan — jurnal pencairan sudah dibalik</span>';
    return `
      <div class="hr-loan-bar-wrap">
        <div class="hr-loan-bar-bg"><div class="hr-loan-bar-fill ${pct === 100 ? 'done' : ''}" style="width:${pct}%"></div></div>
        <div class="hr-loan-bar-txt"><span>${idr(terbayar)} (${pct}%)</span><span>${pct === 100 ? 'Lunas' : `Sisa ${idr(sisa)}`}</span></div>
      </div>`;
  };
  const weeklyNote = (l) => {
    const emp = _hrEmployees.find(e => e.id === l.employee_id);
    return emp?.pay_cycle === 'weekly' ? '<div class="hr-cell-sub">dipotong proporsional per minggu</div>' : '';
  };

  list.innerHTML = `
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th class="tdr">Total Kasbon</th>
              <th class="tdr">Cicilan / Bln</th>
              <th>Progres Pelunasan</th>
              <th class="tdr">Sisa</th>
              <th>Status</th>
              ${c.loanManage ? '<th class="tdr">Aksi</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${rows.map(l => {
              const { total, sisa } = progress(l);
              return `
              <tr>
                <td class="tdn">
                  <div class="u-fw700 u-t13">${esc(hrRequestName(l))}</div>
                  ${l.notes ? `<div class="hr-cell-sub">${esc(l.notes)}</div>` : ''}
                  <div class="hr-cell-sub">Dicairkan ${esc(hrDate(l.created_at))}</div>
                </td>
                <td class="tdr u-fw600">${idr(total)}</td>
                <td class="tdr">${idr(l.monthly_deduction)}${weeklyNote(l)}</td>
                <td>${bar(l)}</td>
                <td class="tdr u-fw700 ${sisa > 0 && l.status === 'active' ? 'hr-cell-neg' : 'hr-cell-mut'}">${idr(l.status === 'cancelled' ? 0 : sisa)}</td>
                <td>${hrStatusBadge(l.status)}</td>
                ${c.loanManage ? `<td class="tdr">${hrLoanActions(l) || '—'}</td>` : ''}
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${rows.map(l => {
          const { total, sisa } = progress(l);
          const actions = hrLoanActions(l);
          return `
          <div class="mcard ${hrToneFor(l.status)}">
            <div class="mcard-row1">
              <div class="mcard-cust">${esc(hrRequestName(l))}<span class="mcard-ono">Dicairkan ${esc(hrDate(l.created_at))}</span></div>
              ${hrStatusBadge(l.status)}
            </div>
            <div class="mcard-kv"><span class="k">Total</span><span class="v num">${idr(total)}</span></div>
            <div class="mcard-kv"><span class="k">Cicilan / bln</span><span class="v num">${idr(l.monthly_deduction)}</span></div>
            ${bar(l)}
            ${actions ? `<div class="mcard-foot"><div class="mcard-total">${idr(l.status === 'cancelled' ? 0 : sisa)}<small>Sisa kasbon</small></div></div><div class="hr-mcard-actions">${actions}</div>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

// ── CUSTOM SELECT & DATEPICKER HELPERS ────────────────────────────────────

function hrCsel(id, options, curVal, placeholder = '— Pilih —', onchangeHook = '') {
  const cur = curVal ?? '';
  const active = options.find(o => String(o.val) === String(cur));
  const label = active ? active.label : (placeholder || options[0]?.label || '');
  const isph = !active && (label.startsWith('—') || label.startsWith('–') || !label);
  const items = options.map(o =>
    `<div class="csel-item${String(o.val) === String(cur) ? ' active' : ''}" data-val="${esc(String(o.val))}" onclick="${onchangeHook ? onchangeHook + '(this);' : ''}csPick(this)">${esc(o.label)}</div>`
  ).join('');
  const chev = `<svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `<div class="csel u-w100"><input type="hidden" id="${id}" value="${esc(String(cur))}"><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val${isph ? ' ph' : ''}">${esc(label)}</span>${chev}</div><div class="csel-dd">${items}</div></div>`;
}

function hrDpHtml(id, curVal = '', placeholder = 'Pilih tanggal') {
  const val = curVal ? String(curVal).slice(0, 10) : '';
  const label = val ? (typeof _dpFmtDisp === 'function' ? _dpFmtDisp(val) : hrDate(val)) : placeholder;
  const isph = !val;
  return `
    <div class="dp-wrap u-w100" id="${id}-wrap">
      <div class="dp-trigger u-w100" id="${id}-trigger" onclick="dpToggle('${id}')">
        <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>
        </svg>
        <span class="dp-val${isph ? ' ph' : ''}" id="${id}-label">${esc(label)}</span>
      </div>
      <input type="hidden" id="${id}" value="${esc(val)}">
    </div>`;
}

/** Tanggal opsional (akhir kontrak, tanggal keluar) harus bisa dikosongkan */
function hrClearDate(id) {
  if (typeof dpSetVal === 'function') dpSetVal(id, '');
}

function hrOptionalDate(id, label, value, placeholder) {
  return `
    <div>
      <label class="lbl">${esc(label)}</label>
      ${hrDpHtml(id, value, placeholder)}
      <button type="button" class="btn btn-sm btn-ghost hr-clear-btn" onclick="hrClearDate('${id}')">Kosongkan</button>
    </div>`;
}

window.onHrUserPick = function (itemEl) {
  const val = itemEl.dataset.val;
  if (!val) return;
  const nameInp = document.getElementById('hr-emp-nama');
  if (nameInp && !nameInp.value.trim()) {
    const raw = (itemEl.textContent || '').split(' (')[0];
    if (raw && !raw.startsWith('—')) nameInp.value = raw.trim();
  }
};

function hrEmployeeOptions(filter) {
  return _hrEmployees
    .filter(e => hrIsActive(e) && (!filter || filter(e)))
    .map(e => ({ val: e.id, label: `${e.nama || e.app_users?.nama || 'Karyawan'}${e.nik ? ` (NIK ${e.nik})` : ''}` }));
}

// ── MODAL: KARYAWAN (tambah + edit) ───────────────────────────────────────

async function openEmployeeModal(empId = null) {
  const c = hrCaps();
  if (!c.employeeManage) return;
  const emp = empId ? _hrEmployees.find(e => e.id === empId) : null;
  if (empId && !emp) return toast('Karyawan tidak ditemukan — muat ulang halaman', 'error');

  if (_hrAccountUsers === null) {
    try {
      const res = await hrApi('GET', '/hr/employees/accounts');
      _hrAccountUsers = Array.isArray(res) ? res : [];
    } catch {
      _hrAccountUsers = [];
    }
  }

  // Satu akun hanya boleh punya satu profil — akun yang sudah terpakai disaring.
  // Akun milik sendiri juga tidak ditawarkan (Worker menolak menautkannya).
  const terpakai = new Set(_hrEmployees.map(e => e.user_id).filter(Boolean));
  const pilihan = _hrAccountUsers.filter(u => (!terpakai.has(u.id) || u.id === emp?.user_id) && (c.admin || u.id !== hrMe()));
  const userOptionsList = [
    { val: '', label: '— Tanpa Akun User (Hanya Profil Karyawan) —' },
    ...pilihan.map(u => ({ val: u.id, label: `${u.nama || 'Tanpa nama'} (${u.role || '-'})${u.active === false ? ' — nonaktif' : ''}` })),
  ];

  // Pemisahan tugas: gaji, rekening, kuota, status, masa kerja, dan akun milik
  // sendiri diubah pengelola lain (Worker juga menolaknya).
  const own = Boolean(emp && emp.user_id && emp.user_id === hrMe() && !c.admin);

  const statusOpts = [
    { val: 'permanent', label: 'Tetap' },
    { val: 'contract',  label: 'Kontrak' },
    { val: 'freelance', label: 'Freelance' },
    { val: 'intern',    label: 'Magang' },
  ];
  const cycleOpts = [
    { val: 'monthly', label: 'Bulanan' },
    { val: 'weekly',  label: 'Mingguan — dibayar tiap Sabtu' },
  ];
  const val = (v) => esc(v ?? '');
  const locked = (label, text) => `<div><label class="lbl">${esc(label)}</label><div class="hr-locked">${esc(text)}</div></div>`;

  const html = `
    <div class="mhd">
      <div class="mtitle">${emp ? 'Edit Data Karyawan' : 'Tambah Profil Karyawan'}</div>
      ${hrCloseBtn('m-hr-emp')}
    </div>
    <form class="hr-form" onsubmit="submitEmployeeForm(event, ${emp ? `'${hrArg(emp.id)}'` : 'null'})">
      ${own ? '<div class="hr-warn"><div class="hr-warn-title">Ini profil kamu sendiri</div><ul class="hr-warn-list"><li>Gaji, rekening, kuota cuti, status kerja, masa kerja, dan akun login harus diubah pengelola lain.</li></ul></div>' : ''}
      <div class="hr-emp-cols">
        <div class="hr-emp-col">
          <div class="hr-section">Identitas Karyawan</div>
          <div class="hr-form-row">
            <label class="lbl">Nama Lengkap</label>
            <input type="text" id="hr-emp-nama" class="inp" maxlength="120" placeholder="Nama lengkap karyawan..." value="${val(emp?.nama || emp?.app_users?.nama)}" required>
          </div>
          ${own ? locked('Akun Login', emp.app_users?.nama || 'Tertaut') : `
          <div class="hr-form-row">
            <label class="lbl">Akun Login Aplikasi</label>
            ${hrCsel('hr-emp-user', userOptionsList, emp?.user_id || '', '— Tanpa Akun User (Hanya Profil Karyawan) —', 'onHrUserPick')}
            <div class="hr-hint">Opsional. Tautkan supaya karyawan bisa mengajukan cuti/SPKL dan melihat slip gajinya sendiri.</div>
          </div>`}
          <div class="hr-form-grid">
            <div>
              <label class="lbl">NIK Karyawan</label>
              <input type="text" id="hr-emp-nik" class="inp" maxlength="40" placeholder="K-2026-001" value="${val(emp?.nik)}">
            </div>
            <div>
              <label class="lbl">No. KTP</label>
              <input type="text" id="hr-emp-ktp" class="inp" inputmode="numeric" maxlength="20" placeholder="16 digit" value="${val(emp?.ktp_no)}">
            </div>
          </div>
          <div class="hr-form-row">
            <label class="lbl">Alamat</label>
            <input type="text" id="hr-emp-address" class="inp" maxlength="300" placeholder="Alamat domisili" value="${val(emp?.address)}">
          </div>
          <div class="hr-form-row">
            <label class="lbl">Kontak Darurat</label>
            <input type="text" id="hr-emp-emergency" class="inp" maxlength="120" placeholder="Nama & nomor yang bisa dihubungi" value="${val(emp?.emergency_contact)}">
          </div>
        </div>

        <div class="hr-emp-col">
          <div class="hr-section">Kepegawaian</div>
          <div class="hr-form-grid">
            ${own ? locked('Status Kerja', hrLabel(HR_EMPLOYMENT, emp.employment_status)) : `
            <div>
              <label class="lbl">Status Kerja</label>
              ${hrCsel('hr-emp-status', statusOpts, emp?.employment_status || 'contract')}
            </div>`}
            ${own ? locked('Kuota Cuti', `${Number(emp.leave_quota) || 0} hari`) : `
            <div>
              <label class="lbl">Kuota Cuti (hari)</label>
              <input type="number" id="hr-emp-quota" class="inp" min="0" max="365" step="1" value="${Number(emp?.leave_quota ?? 12) || 0}">
            </div>`}
          </div>
          <div class="hr-form-grid">
            ${own ? locked('Tanggal Masuk', hrDate(emp.join_date)) : `
            <div>
              <label class="lbl">Tanggal Masuk</label>
              ${hrDpHtml('hr-emp-join', emp?.join_date, 'Pilih tgl masuk')}
            </div>`}
            ${own ? locked('Kontrak Berakhir', emp.contract_end_date ? hrDate(emp.contract_end_date) : 'Tidak ada')
              : hrOptionalDate('hr-emp-contract-end', 'Kontrak Berakhir', emp?.contract_end_date, 'Kosong = tanpa akhir kontrak')}
          </div>
          ${emp && !own ? `
          <div class="hr-form-grid">
            ${hrOptionalDate('hr-emp-exit', 'Tanggal Keluar', emp.exit_date, 'Masih bekerja')}
            <div>
              <label class="lbl">Alasan Keluar</label>
              <input type="text" id="hr-emp-exit-reason" class="inp" maxlength="120" placeholder="Resign / kontrak selesai / ..." value="${val(emp.exit_reason)}">
            </div>
          </div>
          <div class="hr-hint">Karyawan yang sudah keluar tidak ikut payroll setelah tanggal keluarnya. Profil tidak dihapus supaya slip dan kasbonnya tetap bisa ditelusuri.</div>` : ''}

          <div class="hr-section">Gaji &amp; Pembayaran</div>
          ${own ? locked('Dasar Upah', emp.pay_basis === 'piece' ? 'Borongan (per pekerjaan)' : 'Gaji pokok') : `
          <div class="hr-form-row">
            <label class="lbl">Dasar Upah</label>
            ${hrCsel('hr-emp-basis', [
              { val: 'salary', label: 'Gaji pokok (bulanan, ikut aturan kehadiran)' },
              { val: 'piece', label: 'Borongan (dibayar per pekerjaan)' },
            ], emp?.pay_basis || 'salary')}
            <div class="hr-hint">Borongan: gaji pokok & tunjangan diabaikan, tanpa potongan maupun reward kehadiran. Upahnya dari pekerjaan borongan yang disetujui + lembur.</div>
          </div>`}
          ${own ? `<div class="hr-form-grid">${locked('Gaji Pokok', idr(emp.basic_salary))}${locked('Tunjangan', idr(emp.allowance))}</div>` : `
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Gaji Pokok (Rp/bln)</label>
              <input type="number" id="hr-emp-basic" class="inp" min="0" step="1" inputmode="numeric" placeholder="0" value="${emp?.basic_salary == null ? '' : Number(emp.basic_salary) || 0}">
            </div>
            <div>
              <label class="lbl">Tunjangan (Rp/bln)</label>
              <input type="number" id="hr-emp-allowance" class="inp" min="0" step="1" inputmode="numeric" placeholder="0" value="${emp?.allowance == null ? '' : Number(emp.allowance) || 0}">
            </div>
          </div>`}
          ${own ? locked('Siklus Bayar', emp.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan') : `
          <div class="hr-form-row">
            <label class="lbl">Siklus Bayar</label>
            ${hrCsel('hr-emp-cycle', cycleOpts, emp?.pay_cycle || 'monthly')}
            <div class="hr-hint">Nominal di atas diisi angka BULANAN. Untuk siklus mingguan, sistem membaginya sesuai hari kerja.</div>
          </div>`}
          ${own ? `<div class="hr-form-grid">${locked('Nama Bank', emp.bank_name || '—')}${locked('No. Rekening', hrMask(emp.bank_account) || '—')}</div>` : `
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Nama Bank</label>
              <input type="text" id="hr-emp-bank-name" class="inp" maxlength="60" placeholder="BCA / Mandiri / BRI" value="${val(emp?.bank_name)}">
            </div>
            <div>
              <label class="lbl">No. Rekening</label>
              <input type="text" id="hr-emp-bank-acc" class="inp" inputmode="numeric" maxlength="40" placeholder="1234567890" value="${val(emp?.bank_account)}">
            </div>
          </div>`}
        </div>
      </div>

      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-emp')">Batal</button>
        <button type="submit" class="btn btn-acc">${emp ? 'Simpan Perubahan' : 'Simpan Data'}</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-emp', html, 'width:840px;max-width:95vw');
  if (!own) {
    dpInitFromEl('hr-emp-join', { ph: 'Pilih tgl masuk' });
    dpInitFromEl('hr-emp-contract-end', { ph: 'Kosong = tanpa akhir kontrak' });
    if (emp) dpInitFromEl('hr-emp-exit', { ph: 'Masih bekerja' });
  }
}

async function submitEmployeeForm(ev, empId) {
  ev.preventDefault();
  await hrRun(`emp:${empId || 'new'}`, hrSubmitBtn(ev), async () => {
    const el = (id) => document.getElementById(id);
    const g = (id) => (el(id)?.value ?? '').trim();

    const nama = g('hr-emp-nama');
    if (!nama) throw hrFail('Nama lengkap karyawan wajib diisi');

    const payload = {
      nama,
      nik: g('hr-emp-nik'),
      ktp_no: g('hr-emp-ktp'),
      address: g('hr-emp-address'),
      emergency_contact: g('hr-emp-emergency'),
    };
    // Field terkunci (profil sendiri) tidak dirender, jadi tidak ikut dikirim.
    if (el('hr-emp-user')) payload.user_id = g('hr-emp-user') || null;
    if (el('hr-emp-status')) payload.employment_status = g('hr-emp-status');
    if (el('hr-emp-quota')) {
      const q = Number(g('hr-emp-quota') || 0);
      if (!Number.isInteger(q) || q < 0 || q > 365) throw hrFail('Kuota cuti harus bilangan bulat 0–365');
      payload.leave_quota = q;
    }
    if (el('hr-emp-join')) payload.join_date = g('hr-emp-join');
    if (el('hr-emp-contract-end')) payload.contract_end_date = g('hr-emp-contract-end');
    if (el('hr-emp-exit')) payload.exit_date = g('hr-emp-exit');
    if (el('hr-emp-exit-reason')) payload.exit_reason = g('hr-emp-exit-reason');
    for (const [id, key] of [['hr-emp-basic', 'basic_salary'], ['hr-emp-allowance', 'allowance']]) {
      if (!el(id)) continue;
      const n = Number(g(id) || 0);
      if (!Number.isFinite(n) || n < 0) throw hrFail('Gaji pokok dan tunjangan harus angka ≥ 0 (tanpa titik ribuan)');
      payload[key] = Math.round(n);
    }
    if (el('hr-emp-cycle')) payload.pay_cycle = g('hr-emp-cycle');
    if (el('hr-emp-basis')) payload.pay_basis = g('hr-emp-basis') || 'salary';
    if (el('hr-emp-bank-name')) payload.bank_name = g('hr-emp-bank-name');
    if (el('hr-emp-bank-acc')) payload.bank_account = g('hr-emp-bank-acc');

    if (payload.ktp_no && !/^\d{16}$/.test(payload.ktp_no.replace(/[\s.-]+/g, ''))) throw hrFail('No. KTP harus 16 digit angka');
    if (payload.join_date && payload.exit_date && payload.exit_date < payload.join_date) throw hrFail('Tanggal keluar tidak boleh sebelum tanggal masuk');
    if (payload.join_date && payload.contract_end_date && payload.contract_end_date < payload.join_date) throw hrFail('Akhir kontrak tidak boleh sebelum tanggal masuk');

    if (empId) await hrApi('PUT', `/hr/employees/${encodeURIComponent(empId)}`, payload);
    else await hrApi('POST', '/hr/employees', payload);
    toast(empId ? 'Data karyawan diperbarui' : 'Profil karyawan tersimpan', 'success');
    cModal('m-hr-emp');
    await loadHrData();
  });
}

// ── MODAL: CUTI ───────────────────────────────────────────────────────────

function hrLeaveTargetId() {
  return document.getElementById('hr-leave-emp')?.value || hrMyProfile()?.id || '';
}

function hrLeaveQuotaHtml(empId) {
  const emp = _hrEmployees.find(e => e.id === empId);
  if (!emp) return '';
  const sisa = Number(emp.leave_quota) || 0;
  const mine = emp.user_id && emp.user_id === hrMe();
  return `
    <div class="hr-quota">
      <span>Sisa kuota cuti tahunan ${mine ? 'kamu' : esc(emp.nama || 'karyawan')}</span>
      <span class="hr-quota-num ${sisa <= 2 ? 'low' : ''}">${sisa} hari</span>
    </div>`;
}

function openAddLeaveModal() {
  const c = hrCaps();
  const me = hrMyProfile();
  const opts = c.leaveManage ? hrEmployeeOptions() : [];
  if (!c.leaveManage && !me) return toast('Akun kamu belum terhubung ke profil karyawan. Hubungi HR.', 'error');
  if (c.leaveManage && !opts.length) return toast('Belum ada karyawan aktif', 'error');
  const defaultEmp = c.leaveManage
    ? (me && opts.some(o => o.val === me.id) ? me.id : opts[0].val)
    : me.id;

  const leaveTypeOpts = [
    { val: 'annual',     label: 'Cuti Tahunan (memotong kuota)' },
    { val: 'sick',       label: 'Izin Sakit' },
    { val: 'permission', label: 'Izin Keperluan Pribadi' },
    { val: 'unpaid',     label: 'Cuti Di Luar Tanggungan (tanpa gaji)' },
  ];

  const html = `
    <div class="mhd">
      <div class="mtitle">Form Pengajuan Cuti / Izin</div>
      ${hrCloseBtn('m-hr-leave')}
    </div>
    <form class="hr-form" onsubmit="submitLeaveForm(event)">
      ${c.leaveManage ? `
      <div class="hr-form-row">
        <label class="lbl">Karyawan</label>
        ${hrCsel('hr-leave-emp', opts, defaultEmp, '— Pilih karyawan —', 'onLeaveEmpPick')}
      </div>` : ''}
      <div id="hr-leave-quota">${hrLeaveQuotaHtml(defaultEmp)}</div>
      <div class="hr-form-row">
        <label class="lbl">Jenis Cuti / Izin</label>
        ${hrCsel('hr-leave-type', leaveTypeOpts, 'annual', 'Cuti Tahunan (memotong kuota)', 'onLeaveTypePick')}
        <div class="hr-hint" id="hr-leave-hint">Kuota cuti tahunan berkurang saat pengajuan disetujui.</div>
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Tanggal Mulai</label>
          ${hrDpHtml('hr-leave-start', '', 'Pilih tanggal mulai')}
        </div>
        <div>
          <label class="lbl">Tanggal Selesai</label>
          ${hrDpHtml('hr-leave-end', '', 'Pilih tanggal selesai')}
        </div>
      </div>
      <div class="hr-hint" id="hr-leave-dur">Pilih tanggal untuk menghitung durasi.</div>
      <div class="hr-form-row">
        <label class="lbl">Alasan / Catatan</label>
        <textarea id="hr-leave-reason" class="inp" rows="3" maxlength="500" placeholder="Tuliskan keterangan..." required></textarea>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Tautan Lampiran (opsional)</label>
        <input type="url" id="hr-leave-attachment" class="inp" maxlength="500" placeholder="https://...">
        <div class="hr-hint">Mis. surat dokter. Pakai tautan yang tidak terbuka untuk umum.</div>
      </div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-leave')">Batal</button>
        <button type="submit" class="btn btn-acc">Kirim Pengajuan</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-leave', html);
  dpInitFromEl('hr-leave-start', { ph: 'Pilih tanggal mulai', onChange: () => onLeaveDateChange() });
  dpInitFromEl('hr-leave-end', { ph: 'Pilih tanggal selesai', onChange: () => onLeaveDateChange() });
}

/** Perkiraan hari kerja (tanpa Minggu). Angka final dihitung Worker. */
function hrLeaveEstimate() {
  const s = document.getElementById('hr-leave-start')?.value;
  const e = document.getElementById('hr-leave-end')?.value;
  if (!s || !e) return null;
  if (e < s) return { invalid: true };
  let calendar = 0;
  let work = 0;
  for (let d = s; d <= e && calendar < 400; d = hrAddDays(d, 1)) {
    calendar += 1;
    if (hrDow(d) !== 0) work += 1;
  }
  return { calendar, work };
}

function onLeaveDateChange() {
  const el = document.getElementById('hr-leave-dur');
  if (!el) return;
  const est = hrLeaveEstimate();
  if (!est) { el.textContent = 'Pilih tanggal untuk menghitung durasi.'; return; }
  if (est.invalid) { el.textContent = 'Tanggal selesai tidak boleh sebelum tanggal mulai.'; return; }
  const emp = _hrEmployees.find(x => x.id === hrLeaveTargetId());
  const sisa = emp ? Number(emp.leave_quota) || 0 : null;
  const tipe = document.getElementById('hr-leave-type')?.value;
  const lebih = (tipe === 'annual' && sisa !== null && est.work > sisa)
    ? ` Melebihi sisa kuota (${sisa} hari) — pengajuan akan ditolak saat disetujui.`
    : '';
  el.textContent = `${est.calendar} hari kalender, perkiraan ${est.work} hari kerja. Hari kerja final dihitung sistem (Minggu dan libur perusahaan tidak dihitung).${lebih}`;
}

function onLeaveTypeChange() {
  const hint = document.getElementById('hr-leave-hint');
  const tipe = document.getElementById('hr-leave-type')?.value;
  if (hint) {
    hint.textContent = tipe === 'annual'
      ? 'Kuota cuti tahunan berkurang saat pengajuan disetujui.'
      : tipe === 'unpaid'
        ? 'Tidak memotong kuota, tapi hari ini dipotong dari gaji.'
        : 'Tidak memotong kuota cuti dan tidak memotong gaji.';
  }
  onLeaveDateChange();
}

window.onLeaveTypePick = function () {
  setTimeout(() => onLeaveTypeChange(), 10);
};

window.onLeaveEmpPick = function () {
  setTimeout(() => {
    const el = document.getElementById('hr-leave-quota');
    if (el) el.innerHTML = hrLeaveQuotaHtml(hrLeaveTargetId());
    onLeaveDateChange();
  }, 10);
};

async function submitLeaveForm(ev) {
  ev.preventDefault();
  await hrRun('leave:new', hrSubmitBtn(ev), async () => {
    const start = document.getElementById('hr-leave-start').value;
    const end = document.getElementById('hr-leave-end').value;
    if (!start || !end) throw hrFail('Pilih tanggal mulai dan selesai');
    if (end < start) throw hrFail('Tanggal selesai tidak boleh sebelum tanggal mulai');
    const payload = {
      leave_type: document.getElementById('hr-leave-type').value,
      start_date: start,
      end_date: end,
      reason: document.getElementById('hr-leave-reason').value.trim(),
    };
    const empSel = document.getElementById('hr-leave-emp');
    if (empSel) {
      if (!empSel.value) throw hrFail('Pilih karyawan');
      payload.employee_id = empSel.value;
    }
    const attachment = document.getElementById('hr-leave-attachment')?.value.trim();
    if (attachment) {
      if (!/^https:\/\//i.test(attachment)) throw hrFail('Tautan lampiran harus diawali https://');
      payload.attachment_url = attachment;
    }
    const res = await hrApi('POST', '/hr/leaves', payload);
    toast(`Pengajuan cuti terkirim — ${Number(res?.duration_days) || 0} hari kerja`, 'success');
    cModal('m-hr-leave');
    await loadHrData();
  });
}

// ── MODAL: LEMBUR ─────────────────────────────────────────────────────────

/** Order aktif untuk dikaitkan ke SPKL — hanya untuk yang bisa melihat Penjualan */
async function hrActiveOrderOptions() {
  if (typeof hasPermission !== 'function' || !hasPermission('penjualan')) return [];
  try {
    // Mode halaman /orders: tab aktif (tanpa done/cancelled), terbaru dulu, tanpa hitungan per tab.
    const res = await hrApi('GET', '/orders?sort=created_at&dir=desc&limit=200&counts=0');
    const list = Array.isArray(res) ? res : (res?.data || []);
    return list
      .filter(o => o && o.id && !['cancelled', 'done', 'draft'].includes(o.status))
      .map(o => ({ val: o.id, label: `${o.nomor_order || 'Order'} — ${o.customer_nama || 'Walk-in'}` }));
  } catch {
    return [];
  }
}

async function openAddOvertimeModal() {
  const c = hrCaps();
  const me = hrMyProfile();
  const opts = c.overtimeManage ? hrEmployeeOptions() : [];
  if (!c.overtimeManage && !me) return toast('Akun kamu belum terhubung ke profil karyawan. Hubungi HR.', 'error');
  if (c.overtimeManage && !opts.length) return toast('Belum ada karyawan aktif', 'error');
  const defaultEmp = c.overtimeManage
    ? (me && opts.some(o => o.val === me.id) ? me.id : opts[0].val)
    : me.id;
  const orderOpts = await hrActiveOrderOptions();

  const html = `
    <div class="mhd">
      <div class="mtitle">Form SPKL Lembur</div>
      ${hrCloseBtn('m-hr-ot')}
    </div>
    <form class="hr-form" onsubmit="submitOvertimeForm(event)">
      ${c.overtimeManage ? `
      <div class="hr-form-row">
        <label class="lbl">Karyawan</label>
        ${hrCsel('hr-ot-emp', opts, defaultEmp, '— Pilih karyawan —')}
      </div>` : ''}
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Tanggal Lembur</label>
          ${hrDpHtml('hr-ot-date', hrTodayWib(), 'Pilih tanggal lembur')}
        </div>
        <div>
          <label class="lbl">Durasi Lembur (jam)</label>
          <input type="number" step="0.5" min="0.5" max="24" id="hr-ot-hours" class="inp" placeholder="2" required>
        </div>
      </div>
      ${orderOpts.length ? `
      <div class="hr-form-row">
        <label class="lbl">Untuk Order (opsional)</label>
        ${hrCsel('hr-ot-order', [{ val: '', label: 'Operasional umum' }, ...orderOpts], '', 'Operasional umum')}
      </div>` : ''}
      <div class="hr-form-row">
        <label class="lbl">Alasan / Pekerjaan Lembur</label>
        <textarea id="hr-ot-reason" class="inp" rows="3" maxlength="500" placeholder="Pengejaran deadline neonbox / cetakan..." required></textarea>
      </div>
      <div class="hr-hint">Lembur menambah gaji hanya setelah disetujui, di periode payroll yang memuat tanggalnya. Batas jam lembur per hari kerja diatur di Parameter Payroll.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-ot')">Batal</button>
        <button type="submit" class="btn btn-acc">Kirim SPKL</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-ot', html);
  dpInitFromEl('hr-ot-date', { ph: 'Pilih tanggal lembur' });
}

async function submitOvertimeForm(ev) {
  ev.preventDefault();
  await hrRun('ot:new', hrSubmitBtn(ev), async () => {
    const date = document.getElementById('hr-ot-date').value;
    const hours = Number(document.getElementById('hr-ot-hours').value);
    if (!date) throw hrFail('Pilih tanggal lembur');
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) throw hrFail('Durasi lembur harus lebih dari 0 dan maksimal 24 jam');
    const payload = {
      date,
      duration_hours: Math.round(hours * 10) / 10,
      reason: document.getElementById('hr-ot-reason').value.trim(),
    };
    const empSel = document.getElementById('hr-ot-emp');
    if (empSel) {
      if (!empSel.value) throw hrFail('Pilih karyawan');
      payload.employee_id = empSel.value;
    }
    const orderSel = document.getElementById('hr-ot-order');
    if (orderSel?.value) payload.order_id = orderSel.value;
    await hrApi('POST', '/hr/overtime', payload);
    toast('SPKL lembur terkirim', 'success');
    cModal('m-hr-ot');
    await loadHrData();
  });
}

// ── MODAL: KASBON ─────────────────────────────────────────────────────────

async function openAddLoanModal() {
  const c = hrCaps();
  if (!c.loanManage) return;
  // Kasbon untuk diri sendiri harus dicairkan pengelola lain.
  const opts = hrEmployeeOptions(e => c.admin || !(e.user_id && e.user_id === hrMe()));
  if (!opts.length) return toast('Belum ada karyawan aktif yang bisa menerima kasbon', 'error');
  const accOpts = await hrCashAccountOptions();
  if (!accOpts.length) return toast('Belum ada akun kas/bank — buat dulu di Keuangan', 'error');

  const html = `
    <div class="mhd">
      <div class="mtitle">Pencairan Kasbon Karyawan</div>
      ${hrCloseBtn('m-hr-loan')}
    </div>
    <form class="hr-form" onsubmit="submitLoanForm(event)">
      <div class="hr-form-row">
        <label class="lbl">Karyawan Penerima</label>
        ${hrCsel('hr-loan-emp', opts, '', '— Pilih karyawan —')}
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Total Kasbon (Rp)</label>
          <input type="number" id="hr-loan-total" class="inp" min="1" step="1" inputmode="numeric" placeholder="500000" required>
        </div>
        <div>
          <label class="lbl">Cicilan per Bulan (Rp)</label>
          <input type="number" id="hr-loan-deduct" class="inp" min="1" step="1" inputmode="numeric" placeholder="250000" required>
        </div>
      </div>
      <div class="hr-hint">Karyawan mingguan dipotong proporsional tiap minggu — totalnya sebulan sama dengan cicilan ini.</div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Dicairkan dari akun</label>
          ${hrCsel('hr-loan-account', accOpts, '', '— Pilih akun kas/bank —')}
        </div>
        <div>
          <label class="lbl">Tanggal Pencairan</label>
          ${hrDpHtml('hr-loan-date', hrTodayWib(), 'Pilih tanggal')}
        </div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Keperluan / Keterangan</label>
        <input type="text" id="hr-loan-notes" class="inp" maxlength="500" placeholder="Pinjaman darurat...">
      </div>
      <div class="hr-hint">Menyimpan kasbon langsung mencatat jurnal pencairan (Dr 1-1500 Piutang Kasbon / Cr akun yang dipilih). Kalau jurnal gagal, kasbon tidak tersimpan.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-loan')">Batal</button>
        <button type="submit" class="btn btn-acc">Cairkan Kasbon</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-loan', html);
  dpInitFromEl('hr-loan-date', { ph: 'Pilih tanggal' });
}

async function submitLoanForm(ev) {
  ev.preventDefault();
  await hrRun('loan:new', hrSubmitBtn(ev), async () => {
    const g = (id) => (document.getElementById(id)?.value ?? '').trim();
    const employeeId = g('hr-loan-emp');
    const accountId = g('hr-loan-account');
    const total = Number(g('hr-loan-total'));
    const installment = Number(g('hr-loan-deduct'));
    const tanggal = g('hr-loan-date') || hrTodayWib();
    if (!employeeId) throw hrFail('Pilih karyawan penerima kasbon');
    if (!(total > 0)) throw hrFail('Nominal kasbon harus lebih dari nol');
    if (!(installment > 0)) throw hrFail('Cicilan per bulan harus lebih dari nol');
    if (installment > total) throw hrFail('Cicilan per bulan tidak boleh melebihi total kasbon');
    if (!accountId) throw hrFail('Pilih akun kas/bank sumber pencairan');
    if (tanggal > hrTodayWib()) throw hrFail('Tanggal pencairan tidak boleh di masa depan');
    const res = await hrApi('POST', '/hr/loans', {
      employee_id: employeeId,
      total_amount: Math.round(total),
      monthly_deduction: Math.round(installment),
      account_id: accountId,
      tanggal,
      notes: g('hr-loan-notes'),
    });
    cModal('m-hr-loan');
    hrToastWarnings(res?.warnings, 'Kasbon dicairkan & terjurnal ke Piutang Kasbon (1-1500)');
    await loadHrData();
  });
}

function openLoanEditModal(id) {
  const l = _hrLoans.find(x => x.id === id);
  if (!l) return;
  const html = `
    <div class="mhd">
      <div class="mtitle">Ubah Cicilan Kasbon</div>
      ${hrCloseBtn('m-hr-loan-edit')}
    </div>
    <form class="hr-form" onsubmit="submitLoanEdit(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrRequestName(l))} · sisa</span>
        <span class="hr-quota-num">${idr(l.remaining_amount)}</span>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Cicilan per Bulan (Rp)</label>
        <input type="number" id="hr-loan-edit-ded" class="inp" min="1" step="1" inputmode="numeric" value="${Number(l.monthly_deduction) || 0}" required>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Keterangan</label>
        <input type="text" id="hr-loan-edit-notes" class="inp" maxlength="500" value="${esc(l.notes || '')}">
      </div>
      <div class="hr-hint">Berlaku untuk payroll berikutnya yang difinalisasi.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-loan-edit')">Batal</button>
        <button type="submit" class="btn btn-acc">Simpan</button>
      </div>
    </form>`;
  createOrShowModal('m-hr-loan-edit', html);
}

async function submitLoanEdit(ev, id) {
  ev.preventDefault();
  await hrRun(`loan:${id}`, hrSubmitBtn(ev), async () => {
    const l = _hrLoans.find(x => x.id === id);
    const ded = Number(document.getElementById('hr-loan-edit-ded').value);
    if (!(ded > 0)) throw hrFail('Cicilan per bulan harus lebih dari nol');
    if (l && ded > Number(l.total_amount)) throw hrFail('Cicilan tidak boleh melebihi total kasbon');
    await hrApi('PUT', `/hr/loans/${encodeURIComponent(id)}`, {
      monthly_deduction: Math.round(ded),
      notes: document.getElementById('hr-loan-edit-notes').value.trim(),
    });
    cModal('m-hr-loan-edit');
    toast('Cicilan kasbon diperbarui', 'success');
    await loadHrData();
  });
}

async function openLoanRepayModal(id) {
  const l = _hrLoans.find(x => x.id === id);
  if (!l) return;
  const accOpts = await hrCashAccountOptions();
  if (!accOpts.length) return toast('Belum ada akun kas/bank — buat dulu di Keuangan', 'error');
  const sisa = Number(l.remaining_amount) || 0;
  const html = `
    <div class="mhd">
      <div class="mtitle">Pelunasan Kasbon</div>
      ${hrCloseBtn('m-hr-loan-repay')}
    </div>
    <form class="hr-form" onsubmit="submitLoanRepay(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrRequestName(l))} · sisa</span>
        <span class="hr-quota-num">${idr(sisa)}</span>
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Nominal Diterima (Rp)</label>
          <input type="number" id="hr-repay-amount" class="inp" min="1" max="${sisa}" step="1" inputmode="numeric" value="${sisa}" required>
        </div>
        <div>
          <label class="lbl">Tanggal</label>
          ${hrDpHtml('hr-repay-date', hrTodayWib(), 'Pilih tanggal')}
        </div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Diterima ke akun</label>
        ${hrCsel('hr-repay-account', accOpts, '', '— Pilih akun kas/bank —')}
      </div>
      <div class="hr-form-row">
        <label class="lbl">Catatan</label>
        <input type="text" id="hr-repay-note" class="inp" maxlength="300" placeholder="Dibayar tunai / transfer ...">
      </div>
      <div class="hr-hint">Untuk pembayaran di luar potong gaji. Jurnal: Dr akun yang dipilih / Cr 1-1500 Piutang Kasbon.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-loan-repay')">Batal</button>
        <button type="submit" class="btn btn-acc">Catat Pelunasan</button>
      </div>
    </form>`;
  createOrShowModal('m-hr-loan-repay', html);
  dpInitFromEl('hr-repay-date', { ph: 'Pilih tanggal' });
}

async function submitLoanRepay(ev, id) {
  ev.preventDefault();
  await hrRun(`loan:${id}`, hrSubmitBtn(ev), async () => {
    const l = _hrLoans.find(x => x.id === id);
    const amount = Number(document.getElementById('hr-repay-amount').value);
    const accountId = document.getElementById('hr-repay-account')?.value || '';
    const tanggal = document.getElementById('hr-repay-date')?.value || hrTodayWib();
    if (!(amount > 0)) throw hrFail('Nominal pelunasan harus lebih dari nol');
    if (l && amount > Number(l.remaining_amount)) throw hrFail('Nominal melebihi sisa kasbon');
    if (!accountId) throw hrFail('Pilih akun penerima');
    if (tanggal > hrTodayWib()) throw hrFail('Tanggal tidak boleh di masa depan');
    const res = await hrApi('POST', `/hr/loans/${encodeURIComponent(id)}/repay`, {
      amount: Math.round(amount),
      account_id: accountId,
      tanggal,
      note: document.getElementById('hr-repay-note').value.trim(),
    });
    cModal('m-hr-loan-repay');
    toast(Number(res?.remaining_amount) > 0 ? `Pelunasan dicatat — sisa ${idr(res.remaining_amount)}` : 'Kasbon lunas', 'success');
    await loadHrData();
  });
}

function cancelLoan(id) {
  const l = _hrLoans.find(x => x.id === id);
  if (!l) return;
  showConfirm(
    'Batalkan Kasbon',
    `Kasbon ${hrRequestName(l)} sebesar ${idr(l.total_amount)} akan dibatalkan dan jurnal pencairannya dibalik (bukan dihapus). Pakai hanya untuk kasbon yang salah input dan uangnya tidak jadi dicairkan.`,
    () => hrRun(`loan:${id}`, null, async () => {
      await hrApi('POST', `/hr/loans/${encodeURIComponent(id)}/cancel`, {});
      toast('Kasbon dibatalkan & jurnal dibalik', 'success');
      await loadHrData();
    }),
    'Batalkan Kasbon',
  );
}

// ── PERSETUJUAN ───────────────────────────────────────────────────────────

async function approveLeave(id, btn) {
  await hrRun(`leave:${id}`, btn, async () => {
    const res = await hrApi('PUT', `/hr/leaves/${encodeURIComponent(id)}`, { status: 'approved' });
    hrToastWarnings(res?.warnings, 'Pengajuan cuti disetujui');
    await loadHrData();
  });
}

async function approveOvertime(id, btn) {
  await hrRun(`ot:${id}`, btn, async () => {
    const res = await hrApi('PUT', `/hr/overtime/${encodeURIComponent(id)}`, { status: 'approved' });
    hrToastWarnings(res?.warnings, 'SPKL lembur disetujui');
    await loadHrData();
  });
}

/** Penolakan selalu disertai alasan — status merah tanpa keterangan
    memaksa karyawan bertanya lisan, dan jejaknya hilang. */
const HR_REJECT_KIND = {
  leave:    { label: 'Pengajuan Cuti', path: '/hr/leaves/', lock: 'leave' },
  overtime: { label: 'SPKL Lembur', path: '/hr/overtime/', lock: 'ot' },
  piece:    { label: 'Pekerjaan Borongan', path: '/hr/piece-works/', lock: 'piece' },
};

function openRejectModal(kind, id, revoke = false) {
  if (!HR_REJECT_KIND[kind]) kind = 'overtime';
  const label = HR_REJECT_KIND[kind].label;
  const html = `
    <div class="mhd">
      <div class="mtitle">${revoke ? `Batalkan Persetujuan ${label}` : `Tolak ${label}`}</div>
      ${hrCloseBtn('m-hr-reject')}
    </div>
    <form class="hr-form" onsubmit="submitReject(event,'${kind}','${hrArg(id)}')">
      <div class="hr-form-row">
        <label class="lbl">Alasan</label>
        <textarea id="hr-reject-note" class="inp" rows="3" maxlength="500"
          placeholder="Contoh: bentrok dengan deadline order INV-..., ajukan ulang minggu depan" required></textarea>
        <div class="hr-hint">Alasan ini ditampilkan ke karyawan pada daftar pengajuannya.${revoke && kind === 'leave' ? ' Kuota cuti tahunan dikembalikan otomatis.' : ''}${revoke ? ' Tidak bisa dilakukan kalau periodenya sudah dibayar.' : ''}${revoke && kind === 'piece' ? ' Kalau sudah masuk payroll yang difinalisasi, finalisasi ulang payroll itu.' : ''}</div>
      </div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-reject')">Batal</button>
        <button type="submit" class="btn btn-acc">${revoke ? 'Batalkan Persetujuan' : 'Tolak Pengajuan'}</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-reject', html);
}

async function submitReject(ev, kind, id) {
  ev.preventDefault();
  const k = HR_REJECT_KIND[kind] || HR_REJECT_KIND.overtime;
  await hrRun(`${k.lock}:${id}`, hrSubmitBtn(ev), async () => {
    const note = document.getElementById('hr-reject-note').value.trim();
    if (!note) throw hrFail('Alasan wajib diisi');
    const path = `${k.path}${encodeURIComponent(id)}`;
    const res = await hrApi('PUT', path, { status: 'rejected', rejection_note: note });
    cModal('m-hr-reject');
    hrToastWarnings(res?.warnings, 'Pengajuan ditolak');
    await loadHrData();
  });
}

// ── UTIL ──────────────────────────────────────────────────────────────────

function createOrShowModal(id, innerHtml, customStyle = 'width:520px;max-width:95vw') {
  let m = document.getElementById(id);
  if (!m) {
    m = document.createElement('div');
    m.id = id;
    m.className = 'overlay';
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="modal" style="${customStyle}">${innerHtml}</div>`;
  oModal(id);
}

// Dipanggil dari atribut onclick/onsubmit
Object.assign(window, {
  initHr, refreshHr, switchHrTab, setHrSearch, setHrStatusFilter, toggleHrPayroll,
  openEmployeeModal, submitEmployeeForm, openEmployeeHistory, hrClearDate,
  openAddLeaveModal, submitLeaveForm, onLeaveDateChange, onLeaveTypeChange,
  openAddOvertimeModal, submitOvertimeForm,
  openAddLoanModal, submitLoanForm, openLoanEditModal, submitLoanEdit,
  openLoanRepayModal, submitLoanRepay, cancelLoan,
  openPayrollCalcModal, setPayrollQuickRange, onPayrollCycleChange, submitPayrollCalc,
  recalcPayroll, finalizePayroll, openPayPayrollModal, submitPayPayroll,
  unpayPayroll, deletePayroll, openPayrollSettingsModal, submitPayrollSettings, printHrSlip,
  approveLeave, approveOvertime, openRejectModal, submitReject,
  openPieceWorkModal, submitPieceWork, onPieceRatePick, onPieceCalc, approvePieceWork, deletePieceWork,
  openPieceRatesModal, submitPieceRate, editPieceRate, togglePieceRate,
});
