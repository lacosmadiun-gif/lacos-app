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
let _hrLoans = [];
let _hrPayrolls = [];
let _hrMySlips = [];
let _hrGajiManual = [];
let _hrAccountUsers = null;
let _hrLoadErrors = {};
let _hrActiveTab = null;

// Filter berlaku per tab dan di-reset saat berpindah — membawa kata kunci
// "budi" dari tab Karyawan ke tab Kasbon hampir selalu bukan yang dimaksud.
let _hrSearch = '';
let _hrStatusFilter = 'all';
let _hrOpenPayroll = null;
let _hrPendingCalc = null;
/** GET /hr/payroll/settings — tanggal tutup absensi untuk modal Hitung Payroll */
let _hrPayrollSettings = null;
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

/** Tanggal pencairan kasbon = tanggal jurnal kas keluar; fallback tanggal input (WIB, bukan UTC) */
function hrLoanDate(l) {
  if (l?.journal_entries?.tanggal) return hrDate(l.journal_entries.tanggal);
  if (!l?.created_at) return '—';
  const d = new Date(l.created_at);
  return Number.isNaN(d.getTime()) ? '—' : hrDate(d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }));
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

/** Nomor WhatsApp → 62… atau null. Aturan sama dengan worker/modules/whatsapp-phone.js. */
function hrWhatsapp(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  return /^62\d{8,13}$/.test(d) ? d : null;
}

/** '6281234567890' → '081234567890' (cara orang menulis nomor di sini) */
function hrWaLokal(wa) {
  const s = String(wa || '');
  return /^62\d+$/.test(s) ? `0${s.slice(2)}` : s;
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
  const view = employeeManage || hrHas('hr:view');
  return {
    admin: hrPerms().includes('all'),
    employeeManage,
    payrollProcess,
    payrollView,
    leaveManage,
    overtimeManage,
    loanManage,
    view,
    manager: view || payrollView || leaveManage || overtimeManage || loanManage,
  };
}

function hrMyProfile() {
  const me = hrMe();
  return me ? (_hrEmployees.find(e => e.user_id && e.user_id === me) || null) : null;
}

/** Tarif per hari kerja (pekerja harian); 0 = gaji bulanan di basic_salary */
function hrTarifHarian(emp) {
  const n = Number(emp?.daily_rate);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Gaji pokok untuk ditampilkan: "Rp 75.000/hari" untuk pekerja harian */
function hrGajiTeks(emp) {
  const harian = hrTarifHarian(emp);
  return harian ? `${idr(harian)}/hari` : idr(emp?.basic_salary);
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
  let res;
  try {
    res = await api(method, path, body);
  } catch (e) {
    // api() sudah menampilkan pesannya — tandai supaya hrRun tidak menampilkan dua kali.
    if (e && typeof e === 'object') e.hrShown = true;
    throw e;
  }
  if (res === null) throw Object.assign(new Error('Sesi berakhir'), { hrShown: true });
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
    else if (!e?.hrShown) {
      // Bukan error server (itu sudah ditampilkan api()) — bug di halaman ini. Dulu ditelan
      // diam-diam: tombol tampak tidak melakukan apa-apa.
      console.error('[hr]', key, e);
      toast('Terjadi kesalahan di halaman HR — muat ulang halaman lalu coba lagi', 'error');
    }
    return undefined;
  } finally {
    _hrInflight.delete(key);
    if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('hr-busy'); }
  }
}

/**
 * uuid client_ref untuk aksi yang menggerakkan uang (pencairan/pelunasan kasbon). Dibuat sekali
 * saat modal dibuka dan dikirim sama di tiap percobaan ulang — respons yang hilang di HP lalu
 * dikirim ulang dikenali server sebagai kiriman yang sama, bukan kasbon kedua.
 */
function hrNewRef() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const b = window.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function hrSubmitBtn(ev) {
  return ev?.submitter || ev?.target?.querySelector?.('button[type="submit"]') || null;
}

/**
 * Warning dari server ditampilkan isinya, bukan sekadar jumlahnya. Lebih dari satu
 * catatan → dialog yang harus ditutup: toast 2,5 detik dulu menyingkat catatan
 * payroll (kasbon ditunda, potongan dibebaskan, kuota berubah) jadi "+N catatan lain".
 */
function hrToastWarnings(warnings, okMsg) {
  const list = Array.isArray(warnings) ? warnings.filter(Boolean) : [];
  if (!list.length) {
    if (okMsg) toast(okMsg, 'success');
    return;
  }
  if (list.length === 1) {
    toast(okMsg ? `${okMsg} — ${list[0]}` : list[0], 'warn');
    return;
  }
  createOrShowModal('m-hr-warnings', `
    <div class="mhd"><div class="mtitle">${esc(okMsg || 'Selesai')}</div>${hrCloseBtn('m-hr-warnings')}</div>
    <div class="hr-form">
      <div class="hr-warn">
        <div class="hr-warn-title">${list.length} catatan</div>
        <ul class="hr-warn-list">${list.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
      </div>
      <div class="hr-foot"><button type="button" class="btn btn-acc" onclick="cModal('m-hr-warnings')">Mengerti</button></div>
    </div>`);
}

// ── IKON (SVG currentColor, tanpa emoji/glyph) ────────────────────────────

const HR_ICONS = {
  refresh:  '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  plus:     '<path d="M12 5v14"/><path d="M5 12h14"/>',
  send:     '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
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
  if (c.payrollView) tabs.push(['gajimanual', 'Gaji Manual']);
  tabs.push(['leaves', 'Cuti & Izin'], ['overtime', 'SPKL Lembur'], ['loans', 'Kasbon']);
  return tabs;
}

async function initHr() {
  const container = document.getElementById('page-hr');
  if (!container) return;
  const tabs = hrTabs();
  // Tab yang diminta dari luar halaman (grid Beranda HP: Cuti & Izin, Lembur, Slip Gaji).
  if (window.__hrTabAwal) {
    _hrActiveTab = window.__hrTabAwal;
    window.__hrTabAwal = null;
  }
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
          : 'Profil, slip gaji, cuti, SPKL lembur, dan kasbon Anda'}</div>
      </div>
      <div class="u-flex u-g8 u-ac u-wrap" id="hr-action-area">
        <button class="btn btn-ghost" onclick="refreshHr(this)">${hrIcon('refresh')} Refresh</button>
        <div id="hr-tab-actions" class="u-flex u-g8 u-ac u-wrap"></div>
      </div>
    </div>

    <div id="hr-selfie"></div>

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
  _hrAccountUsers = null; // akun login baru ikut muncul setelah Refresh
  const jobs = {
    employees: hrApi('GET', '/hr/employees'),
    leaves: hrApi('GET', '/hr/leaves'),
    overtime: hrApi('GET', '/hr/overtime'),
    loans: hrApi('GET', '/hr/loans'),
    payroll: c.payrollView ? hrApi('GET', '/hr/payroll') : Promise.resolve([]),
    myslips: c.payrollView ? Promise.resolve({ slips: [] }) : hrApi('GET', '/hr/payroll/my'),
    gajimanual: c.payrollView ? hrApi('GET', '/hr/payroll/manual') : Promise.resolve([]),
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
  _hrLoans     = Array.isArray(val.loans) ? val.loans : [];
  _hrPayrolls  = Array.isArray(val.payroll) ? val.payroll : [];
  _hrMySlips   = Array.isArray(val.myslips?.slips) ? val.myslips.slips : [];
  _hrGajiManual = Array.isArray(val.gajimanual) ? val.gajimanual : [];

  renderHrTabs();
  renderHrKPIs();
  renderHrActiveContent();
  // Kartu "Absen Hari Ini" (absen-selfie.js) — tampil hanya kalau absen selfie aktif & profil tertaut.
  window.selfieRenderCard?.(document.getElementById('hr-selfie'));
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
      sub: `<span>${latest
        ? esc(`${latest.status === 'finalized' && latest.stale_since ? 'Perlu dihitung ulang' : hrLabel(HR_STATUS, latest.status)} · ${hrDate(latest.period_end)}`)
        : 'Belum ada payroll'}</span>`,
    });
  } else {
    const last = _hrMySlips[0];
    tiles.push({
      label: 'Slip Gaji Terakhir', icon: 'money', cls: 'acc',
      value: idr(last ? Number(last.net_salary) || 0 : 0),
      sub: `<span>${last ? esc(hrPeriodText(last.payrolls)) : 'Belum ada slip'}</span>`,
    });
  }

  if (c.leaveManage || c.overtimeManage) {
    const pLeaves = c.leaveManage ? _hrLeaves.filter(l => l.status === 'pending').length : 0;
    const pOt = c.overtimeManage ? _hrOvertimes.filter(o => o.status === 'pending').length : 0;
    tiles.push({
      label: 'Persetujuan Tertunda', icon: 'clock', cls: pLeaves + pOt > 0 ? 'warn' : 'ok',
      value: `${pLeaves + pOt} <span class="hr-kpi-unit">pengajuan</span>`,
      sub: `<span>${pLeaves} Cuti</span> · <span>${pOt} SPKL Lembur</span>`,
    });
  }

  const loans = hrSumActiveLoans();
  tiles.push({
    label: c.loanManage ? 'Sisa Piutang Kasbon' : 'Sisa Kasbon Saya', icon: 'card',
    value: idr(loans.total),
    sub: `<span>${loans.count} kasbon aktif</span>`,
  });
  return tiles;
}

function hrStaffTiles() {
  const me = hrMyProfile();
  const pending = _hrLeaves.filter(l => l.status === 'pending').length
    + _hrOvertimes.filter(o => o.status === 'pending').length;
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
      sub: '<span>Cuti &amp; SPKL lembur</span>',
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
  // HP: tab digeser (rombak HP 2d) — tab aktif (mis. Cuti & Izin dari grid Beranda) selalu
  // terlihat. Dari tablet tab muat tanpa gulir (scrollWidth = clientWidth) → tidak berbuat apa-apa.
  const on = el.querySelector('.ord-tab.on');
  if (on && el.scrollWidth > el.clientWidth) {
    el.scrollLeft = Math.max(0, on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2);
  }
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
  loans:     [['all', 'Semua'], ['active', 'Aktif'], ['paid_off', 'Lunas'], ['cancelled', 'Dibatalkan']],
};

const HR_SEARCH_PLACEHOLDER = {
  employees: 'Cari nama atau NIK...',
  payroll:   'Cari periode...',
  myslips:   'Cari periode...',
  leaves:    'Cari nama karyawan...',
  overtime:  'Cari nama atau nomor order...',
  loans:     'Cari nama karyawan...',
  gajimanual: 'Cari keterangan atau nomor jurnal...',
};

/** Sumber data tiap tab — dipakai untuk menampilkan error muat per tab */
const HR_TAB_SOURCE = {
  employees: 'employees', profile: 'employees', payroll: 'payroll', myslips: 'myslips',
  leaves: 'leaves', overtime: 'overtime', loans: 'loans', gajimanual: 'gajimanual',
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
    leaves: _hrLeaves, overtime: _hrOvertimes, loans: _hrLoans,
  }[_hrActiveTab] || [];
}

function hrFilterCount(val) {
  const rows = hrTabRows();
  if (_hrActiveTab === 'employees') return rows.filter(e => hrEmployeeMatchesFilter(e, val)).length;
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
    loans:     renderLoansTable,
    gajimanual: renderGajiManualTable,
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
  if (_hrActiveTab === 'loans' && c.loanManage) {
    return `<button class="btn btn-ghost" onclick="openAddGantiRugiModal()">Tagih Ganti Rugi</button>
      <button class="btn btn-acc" onclick="openAddLoanModal()">${hrIcon('plus')} Cairkan Kasbon</button>`;
  }
  if (_hrActiveTab === 'payroll' && c.payrollView) {
    const btns = [];
    if (c.payrollProcess) {
      btns.push(`<button class="btn btn-ghost" onclick="openPayrollSettingsModal(this)">${hrIcon('settings')} Parameter</button>`);
    }
    btns.push('<button class="btn btn-ghost" onclick="openPayrollCalcModal(\'custom\')">Custom Payroll</button>');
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
          <div class="hr-cell-sub">${e.pay_cycle === 'weekly' ? 'Bayar mingguan' : 'Bayar bulanan'}</div>
        </td>
        ${sensitive ? `
        <td>
          <div class="u-fw600 u-t12">${esc(e.bank_name || '—')} ${esc(e.bank_account || '')}</div>
          ${e.whatsapp ? `<div class="hr-cell-sub">WA ${esc(hrWaLokal(e.whatsapp))}</div>` : ''}
          ${e.join_date ? `<div class="hr-cell-sub">Bergabung ${esc(hrDate(e.join_date))}</div>` : ''}
        </td>
        <td class="tdr u-fw600">${esc(hrGajiTeks(e))}</td>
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
        ${sensitive ? `<div class="mcard-kv"><span class="k">${hrTarifHarian(e) ? 'Tarif harian' : 'Gaji pokok'}</span><span class="v num">${esc(hrGajiTeks(e))}</span></div>` : ''}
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
      'Akun login Anda belum ditautkan ke profil karyawan. Minta HR menautkannya supaya Anda bisa mengajukan cuti, SPKL, dan melihat slip gaji.');
  }
  const rows = [
    ['Nama', me.nama],
    ['NIK Karyawan', me.nik || '—'],
    ['Status Kerja', hrLabel(HR_EMPLOYMENT, me.employment_status)],
    ['Tanggal Masuk', hrDate(me.join_date)],
    ['Kontrak Berakhir', me.contract_end_date ? hrDate(me.contract_end_date) : 'Tidak ada'],
    ['Siklus Bayar', me.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'],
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
  nama: 'Nama', nik: 'NIK', ktp_no: 'No. KTP', address: 'Alamat', emergency_contact: 'Kontak darurat', whatsapp: 'No. WhatsApp',
  bank_name: 'Bank', bank_account: 'No. rekening', employment_status: 'Status kerja', pay_cycle: 'Siklus bayar',
  join_date: 'Tanggal masuk', contract_end_date: 'Akhir kontrak', exit_date: 'Tanggal keluar', exit_reason: 'Alasan keluar',
  basic_salary: 'Gaji pokok', daily_rate: 'Tarif harian', allowance: 'Tunjangan', tunjangan_absensi: 'Tunjangan absensi', leave_quota: 'Kuota cuti', user_id: 'Akun login',
  status: 'Status', delta: 'Perubahan', days: 'Hari', hours: 'Jam', leave_type: 'Jenis cuti',
  monthly_deduction: 'Cicilan/bln', potongan_per_gajian: 'Potongan/gajian', remaining_amount: 'Sisa kasbon', total_amount: 'Total', amount: 'Nominal',
  tanggal: 'Tanggal', notes: 'Catatan', check_in: 'Jam masuk', check_out: 'Jam pulang', note: 'Catatan',
  employee_id: 'Karyawan', backfill: 'Log lama', backfill_from: 'Berlaku sejak', nominal: 'Nominal',
};

const HR_MONEY_FIELDS = new Set(['basic_salary', 'daily_rate', 'allowance', 'monthly_deduction', 'potongan_per_gajian', 'remaining_amount', 'total_amount', 'amount', 'nominal']);

const HR_ENTITY_LABEL = {
  employee: 'Data karyawan', leave_quota: 'Kuota cuti', leave: 'Cuti', overtime: 'SPKL lembur', loan: 'Kasbon',
  attendance_adjustment: 'Koreksi absensi', attendance_mapping: 'Mapping mesin', payroll: 'Payroll',
  payroll_manual: 'Gaji manual',
};

const HR_ACTION_LABEL = {
  create: 'dibuat', update: 'diubah', delete: 'dihapus', approve: 'disetujui', reject: 'ditolak',
  revoke: 'persetujuan dibatalkan', disburse: 'dicairkan', cancel: 'dibatalkan', repayment: 'dilunasi sebagian',
  manual_edit: 'diubah manual', leave_approved: 'dipotong (cuti disetujui)', leave_revoked: 'dikembalikan (cuti dibatalkan)',
  payroll_absence: 'dipakai untuk hari mangkir', payroll_restore: 'dikembalikan (payroll dihitung ulang)',
  map: 'dipetakan', unmap: 'dilepas', annual_reset: 'diisi ulang awal tahun (sisa hangus)',
  link: 'ditautkan ke karyawan', split: 'dipecah per karyawan', unlink: 'tautan karyawan dilepas',
};

function hrFmtVal(k, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (HR_MONEY_FIELDS.has(k)) return idr(Number(v));
  if (k === 'employment_status') return hrLabel(HR_EMPLOYMENT, v);
  if (k === 'pay_cycle') return v === 'weekly' ? 'Mingguan' : 'Bulanan';
  if (k === 'status') return hrLabel(HR_STATUS, v, String(v));
  if (k === 'leave_type') return hrLabel(HR_LEAVE_TYPE, v);
  if (k === 'check_in' || k === 'check_out') return hrDateTime(v);
  if (k === 'employee_id') return _hrEmployees.find(e => e.id === v)?.nama || 'Karyawan lain';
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
    // Riwayat gaji (slip payroll + gaji yang dicatat manual) hanya untuk pemegang izin payroll.
    const gaji = hrCaps().payrollView ? hrRiwayatGaji(empId) : null;
    const gajiHtml = gaji === null ? '' : `
        <div class="hr-section">Riwayat gaji</div>
        ${gaji.length ? `<div class="hr-history-list">${gaji.slice(0, 24).map(g => `
          <div class="hr-history-item">
            <div class="hr-history-meta"><strong>${esc(g.label)}</strong><span class="${g.nominal < 0 ? 'hr-cell-neg' : ''}">${idr(g.nominal)}</span></div>
            ${g.sub ? `<div class="hr-cell-sub">${esc(g.sub)}</div>` : ''}
          </div>`).join('')}</div>`
          : '<div class="hr-note">Belum ada slip payroll maupun gaji manual yang tertaut ke karyawan ini.</div>'}`;
    const html = `
      <div class="mhd">
        <div class="mtitle">Riwayat ${esc(emp?.nama || 'Karyawan')}</div>
        ${hrCloseBtn('m-hr-history')}
      </div>
      <div class="hr-form">
        ${gajiHtml}
        ${gaji === null ? '' : '<div class="hr-section">Perubahan data</div>'}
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
  if (!p.period_start || !p.period_end) return `Payroll ${cycle} · Bulan ${p.period_month}/${p.period_year}`;
  const range = `${hrDate(p.period_start)} – ${hrDate(p.period_end)}`;
  if (p.pay_cycle === 'weekly') return `Payroll ${cycle} · ${range}`;
  // Bulan gaji = bulan akhir periode (26 Sep–25 Okt = Oktober)
  const [y, m] = String(p.period_end).slice(0, 7).split('-').map(Number);
  return `Payroll ${cycle} ${HR_BULAN_PANJANG[m - 1]} ${y} · ${range}`;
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

  // Basi = ada perubahan (cuti, SPKL, koreksi, log mesin, data karyawan) sesudah finalisasi.
  // Server menolak pembayarannya sampai difinalisasi ulang.
  const stale = p.status === 'finalized' && Boolean(p.stale_since);
  // Bayar sebagian: sebagian karyawan sudah dibayar — terkunci seperti "Sudah Dibayar" (tidak bisa
  // dihitung ulang/dihapus) sampai pembayarannya dibatalkan; sisa slip dibayar lewat "Bayar Sisa".
  const sebagian = p.status === 'finalized' && Boolean(p.mulai_dibayar_at);
  const bayar = sebagian ? hrPayrollPaidInfo(p) : null;
  const actions = [];
  if (c.payrollProcess) {
    if (sebagian && !stale) {
      actions.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();openPayPayrollModal('${id}')">Bayar Sisa</button>`);
    } else if (p.status === 'finalized' && stale) {
      actions.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();recalcPayroll('${id}', this)">Hitung Ulang</button>`);
      actions.push(`<button class="btn btn-sm btn-ghost" disabled title="Ada perubahan sesudah finalisasi — hitung ulang dulu">Bayar</button>`);
    } else if (p.status === 'finalized') {
      actions.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();openPayPayrollModal('${id}')">Bayar</button>`);
      actions.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();recalcPayroll('${id}', this)">Hitung Ulang</button>`);
    }
    if (p.status === 'draft') {
      actions.push(`<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();recalcPayroll('${id}', this)">Hitung &amp; Finalisasi</button>`);
    }
    // Slip ke WhatsApp: hanya angka final (bukan draft, bukan yang perlu dihitung ulang).
    if ((p.status === 'paid' || (p.status === 'finalized' && !stale)) && (p.payroll_items || []).length) {
      actions.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openSlipWaModal('${id}')">${hrIcon('send', 12)} Kirim Slip WA</button>`);
    }
    if (p.status === 'paid' || sebagian) {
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
            ${sebagian ? `<span class="badge hr-badge-warn">Dibayar sebagian ${bayar.dibayar}/${bayar.total}</span>` : hrStatusBadge(p.status)} ${jurnal}
            ${sebagian ? `<span>sisa ${esc(idr(bayar.sisa))}</span>` : ''}
            ${stale ? `<span class="hr-jurnal-none">${hrIcon('alert', 12)} Perlu dihitung ulang${p.stale_reason ? ` — ${esc(p.stale_reason)}` : ''}</span>` : ''}
            ${hrAttDiffers(p) ? `<span>absensi ${esc(hrRangeText(p.att_start, p.att_end))}</span>` : ''}
            ${p.paid_at ? `<span>dibayar ${esc(hrDate(hrWibDay(p.paid_at)))}</span>` : ''}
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

/** Payroll bulanan dibayar tgl 25: rentang absensinya beda dengan periode gaji */
function hrAttDiffers(p) {
  return Boolean(p?.att_start && p?.att_end
    && (String(p.att_start).slice(0, 10) !== String(p.period_start).slice(0, 10)
      || String(p.att_end).slice(0, 10) !== String(p.period_end).slice(0, 10)));
}

/** Timestamp → tanggal WIB (YYYY-MM-DD). paid_at = tanggal bayar yang dipilih, pukul 12.00 WIB. */
function hrWibDay(ts) {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

function toggleHrPayroll(id) {
  _hrOpenPayroll = _hrOpenPayroll === id ? null : id;
  renderHrList();
}

/**
 * Slip sudah dibayar? `payroll_items.paid_at` (sejak bayar sebagian, 26 Nov 2026); payroll lama yang
 * lunas sebelum kolom itu ada hanya punya `payrolls.paid_at`.
 */
function hrSlipPaidAt(it, p) {
  return it?.paid_at || (p?.status === 'paid' ? p.paid_at : null) || null;
}

/** Ringkasan pembayaran per slip: jumlah slip & rupiah yang sudah/belum dibayar */
function hrPayrollPaidInfo(p) {
  const items = Array.isArray(p?.payroll_items) ? p.payroll_items : [];
  const rp = it => Math.round(Number(it.net_salary) || 0);
  const paid = items.filter(it => hrSlipPaidAt(it, p));
  const nominalDibayar = paid.reduce((t, it) => t + rp(it), 0);
  return {
    dibayar: paid.length,
    total: items.length,
    nominalDibayar,
    sisa: items.reduce((t, it) => t + rp(it), 0) - nominalDibayar,
  };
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

  const earnings = [['Gaji Pokok', pokok], ['Tunjangan', tunjangan]];
  if (lembur) earnings.push([`Lembur (${Number(it.overtime_hours) || 0} jam)`, lembur]);
  if (insentif) earnings.push(['Insentif SPK Produksi', insentif]);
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

function hrSlipSummary(it) {
  const parts = [];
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
  const paidAt = hrSlipPaidAt(it, p);
  let bayarTag = '';
  if (paidAt && (it.paid_at || p?.mulai_dibayar_at)) {
    bayarTag = `<div class="hr-cell-sub"><span class="hr-jurnal-ok">${hrIcon('check', 12)} dibayar ${esc(hrDate(hrWibDay(paidAt)))}</span></div>`;
  } else if (!paidAt && p?.mulai_dibayar_at) {
    bayarTag = '<div class="hr-cell-sub">Belum dibayar</div>';
  }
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
          ${hrAttDiffers(p) ? `<div class="hr-cell-sub">Absensi ${esc(hrRangeText(p.att_start, p.att_end))}</div>` : ''}
          ${bayarTag}
          ${source === 'all' && hrSlipWaLast(it.payroll_slip_sends) ? `<div class="hr-cell-sub">${hrSlipWaTag(hrSlipWaLast(it.payroll_slip_sends))}</div>` : ''}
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
  const paidAt = hrSlipPaidAt(it, p);
  const status = paidAt ? `Dibayar ${hrDate(hrWibDay(paidAt))}` : 'Belum dibayar';
  const notes = it.notes ? String(it.notes).split('\n').filter(Boolean) : [];
  const meta = [['Nama', it.nama || emp?.nama || 'Karyawan']];
  if (emp?.nik) meta.push(['NIK', emp.nik]);
  if (emp?.bank_name || emp?.bank_account) meta.push(['Rekening', `${emp.bank_name || ''} ${hrMask(emp.bank_account)}`.trim()]);
  const summary = hrSlipSummary(it);
  if (summary) meta.push(['Kehadiran', summary]);
  if (hrAttDiffers(p)) meta.push(['Periode absensi', hrRangeText(p.att_start, p.att_end)]);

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
      ? 'Slip muncul di sini setelah HR memfinalisasi payroll periode Anda.'
      : 'Akun Anda belum terhubung ke profil karyawan. Hubungi HR.');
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
                ${hrStatusBadge(hrSlipPaidAt(s, s.payrolls) ? 'paid' : s.payrolls?.status)}
                ${hrSlipPaidAt(s, s.payrolls) ? `<span>dibayar ${esc(hrDate(hrWibDay(hrSlipPaidAt(s, s.payrolls))))}</span>` : ''}
                ${hrAttDiffers(s.payrolls) ? `<span>absensi ${esc(hrRangeText(s.payrolls.att_start, s.payrolls.att_end))}</span>` : ''}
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

const HR_BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function hrMonthEnd(iso) {
  const [y, m] = String(iso).slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * Periode gaji bulanan (tanggal tutup+1 bulan lalu s/d tanggal tutup) — cermin monthlyPeriod() di
 * worker/modules/payroll-helper.js. Hanya untuk tampilan; periodenya ditentukan server.
 */
function hrMonthlyPeriod(monthIso, cutoff) {
  const start = hrMonthStart(monthIso);
  const c = Number(cutoff);
  if (cutoff == null || !Number.isInteger(c) || c < 1 || c > 28) return { from: start, to: hrMonthEnd(start) };
  const prevEnd = hrAddDays(start, -1);
  const prevCut = `${prevEnd.slice(0, 7)}-${String(Math.min(c, Number(prevEnd.slice(8)))).padStart(2, '0')}`;
  return { from: hrAddDays(prevCut, 1), to: `${start.slice(0, 7)}-${String(c).padStart(2, '0')}` };
}

function hrRangeText(from, to) {
  return `${hrDate(from)} – ${hrDate(to)}`;
}

function hrPayCutoff() {
  const v = _hrPayrollSettings?.payroll_cutoff_day;
  return v == null || v === '' ? null : Number(v);
}

/** Bulan gaji terakhir yang periodenya sudah selesai hari ini (tgl tutup sudah lewat) */
function hrDefaultPayMonth() {
  const today = hrTodayWib();
  const thisMonth = hrMonthStart(today);
  return hrMonthlyPeriod(thisMonth, hrPayCutoff()).to <= today ? thisMonth : hrMonthStart(hrAddDays(thisMonth, -1));
}

function hrPayMonthOptions() {
  const out = [];
  let m = hrMonthStart(hrTodayWib());
  for (let i = 0; i < 13; i += 1) {
    const [y, mo] = m.split('-').map(Number);
    out.push({ val: m, label: `${HR_BULAN_PANJANG[mo - 1]} ${y}` });
    m = hrMonthStart(hrAddDays(m, -1));
  }
  return out;
}

/** true = Custom Payroll (pemilik 22 Des 2026): hitungan sama, tanggal dari–sampai bebas */
let _hrPayCustom = false;

async function openPayrollCalcModal(mode = '') {
  const c = hrCaps();
  if (!c.payrollView) return;
  _hrPayCustom = mode === 'custom';
  const judul = _hrPayCustom ? 'Custom Payroll' : c.payrollProcess ? 'Hitung Payroll' : 'Simulasi Payroll';
  await hrRun('pay:open', null, async () => {
    // Tanggal tutup absensi menentukan rentang yang ditampilkan dan kapan bulan ini bisa dihitung.
    if (!_hrPayrollSettings) _hrPayrollSettings = await hrApi('GET', '/hr/payroll/settings');
    const nMonthly = _hrEmployees.filter(e => hrIsActive(e) && (e.pay_cycle || 'monthly') === 'monthly').length;
    const nWeekly = _hrEmployees.filter(e => hrIsActive(e) && e.pay_cycle === 'weekly').length;
    const cycleOpts = [
      { val: 'monthly', label: `Bulanan — ${nMonthly} karyawan aktif` },
      { val: 'weekly',  label: `Mingguan — ${nWeekly} karyawan aktif` },
    ];
    const html = `
      <div class="mhd">
        <div class="mtitle">${judul}</div>
        ${hrCloseBtn('m-hr-pay-period')}
      </div>
      <form class="hr-form" onsubmit="submitPayrollCalc(event)">
        <div class="hr-form-row">
          <label class="lbl">Siklus Bayar</label>
          ${hrCsel('hr-pay-cycle', cycleOpts, 'monthly', '', 'onPayrollCyclePick')}
          <div class="hr-hint">Hanya karyawan dengan siklus bayar yang sama yang ikut terhitung.</div>
        </div>
        <div id="hr-pay-period"></div>
        <div class="hr-foot">
          <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-period')">Batal</button>
          ${_hrPayCustom ? '<button type="button" class="btn btn-ghost" id="hr-pay-sim-btn" onclick="lihatSimulasiPayroll(this)">Simulasi PDF</button>' : ''}
          <button type="submit" class="btn btn-acc" id="hr-pay-calc-btn">Hitung</button>
        </div>
      </form>
    `;
    createOrShowModal('m-hr-pay-period', html);
    renderPayrollPeriodInputs('monthly');
  });
}

/**
 * Biasa: bulanan = pilih bulan (periodenya mengikuti tanggal tutup), mingguan = rentang tanggal.
 * Custom: tanggalnya bebas — server menolak payroll bulanan kedua di bulan gaji yang sama karena
 * gaji bulanan selalu sebulan penuh.
 */
function renderPayrollPeriodInputs(cycle) {
  const box = document.getElementById('hr-pay-period');
  if (!box) return;
  if (_hrPayCustom) return renderPayrollCustomInputs(box, cycle);
  if (cycle === 'weekly') {
    const { start, end } = hrLastWeekRange();
    box.innerHTML = `
      <div class="hr-quick">
        <button type="button" class="keu-fchip" onclick="setPayrollQuickRange('this-week')">Minggu ini (Min s/d hari ini)</button>
        <button type="button" class="keu-fchip" onclick="setPayrollQuickRange('last-week')">Minggu lalu (Min–Sab)</button>
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Periode Mulai</label>
          ${hrDpHtml('hr-pay-start', start, 'Pilih periode mulai')}
        </div>
        <div>
          <label class="lbl">Periode Selesai</label>
          ${hrDpHtml('hr-pay-end', end, 'Pilih periode selesai')}
        </div>
      </div>
      <div class="hr-hint">Gaji mingguan dihitung proporsional per hari kerja periode ini. Periode tidak boleh melewati hari ini dan maksimal 62 hari.</div>`;
    dpInitFromEl('hr-pay-start', { ph: 'Pilih periode mulai' });
    dpInitFromEl('hr-pay-end', { ph: 'Pilih periode selesai' });
    hrSetCalcReady(true);
    return;
  }
  box.innerHTML = `
    <div class="hr-form-row">
      <label class="lbl">Bulan Gaji</label>
      ${hrCsel('hr-pay-month', hrPayMonthOptions(), hrDefaultPayMonth(), '', 'onPayrollMonthPick')}
    </div>
    <input type="hidden" id="hr-pay-start">
    <input type="hidden" id="hr-pay-end">
    <div class="hr-pay-window" id="hr-pay-window"></div>`;
  hrFillPayPeriod(hrDefaultPayMonth());
}

/** Isian Custom Payroll: tanggal dari–sampai bebas, bulanan maupun mingguan */
function renderPayrollCustomInputs(box, cycle) {
  const hariIni = hrTodayWib();
  const minggu = hrLastWeekRange();
  const per = cycle === 'weekly' ? { from: minggu.start, to: minggu.end } : hrPayPeriodFor(hrMonthStart(hariIni));
  const sampai = per.to > hariIni && per.from <= hariIni ? hariIni : per.to;
  // Diketik sendiri di dua kolom, atau dipilih di satu kalender rentang (pemilik 22 Des 2026).
  box.innerHTML = `
    <div class="hr-form-grid">
      <div>
        <label class="lbl" for="hr-pay-ketik-start">Dari Tanggal</label>
        <input type="text" class="inp" id="hr-pay-ketik-start" autocomplete="off" maxlength="20" placeholder="26/11/2026" oninput="hrPayKetik()" onchange="hrPayKetikRapi()">
      </div>
      <div>
        <label class="lbl" for="hr-pay-ketik-end">Sampai Tanggal</label>
        <input type="text" class="inp" id="hr-pay-ketik-end" autocomplete="off" maxlength="20" placeholder="23/12/2026" oninput="hrPayKetik()" onchange="hrPayKetikRapi()">
      </div>
    </div>
    <div class="hr-form-row">
      <label class="lbl">Atau pilih di kalender</label>
      ${hrDpHtml('hr-pay-range', '', 'Pilih tanggal mulai dan selesai')}
    </div>
    <input type="hidden" id="hr-pay-start">
    <input type="hidden" id="hr-pay-end">
    <div class="hr-pay-window" id="hr-pay-window"></div>`;
  document.getElementById('hr-pay-range').value = `${per.from}/${sampai}`;
  dpInitFromEl('hr-pay-range', { ph: 'Pilih tanggal mulai dan selesai', range: true, onChange: hrPayRangePicked });
  hrPayRangePicked(`${per.from}/${sampai}`);
}

/** Rentang "dari/sampai" dari kalender → isian yang dipakai hitung & unduh */
function hrPayRangePicked(rentang) {
  const [from = '', to = ''] = String(rentang || '').split('/');
  document.getElementById('hr-pay-start').value = from;
  document.getElementById('hr-pay-end').value = to;
  hrPayKetikRapi();
  hrShowPayWindow();
}

/**
 * Tanggal ketikan → YYYY-MM-DD, '' kalau tidak dikenali. Hari dulu (kebiasaan Indonesia): 26/11/2026,
 * 26-11-26, 26112026, "26 Nov 2026". Tanpa tahun = tahun ini.
 */
function hrBacaTanggal(ketikan) {
  const t = String(ketikan || '').trim().toLowerCase();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let d; let b; let y;
  if (m) [, y, b, d] = m;
  else if ((m = t.match(/^(\d{2})(\d{2})(\d{4}|\d{2})$/) || t.match(/^(\d{1,2})[\s/.-]+(\d{1,2})(?:[\s/.-]+(\d{4}|\d{2}))?$/))) [, d, b, y] = m;
  else if ((m = t.match(/^(\d{1,2})[\s/.-]*([a-z]{3,})\.?(?:[\s/.-]*(\d{4}|\d{2}))?$/))) {
    [, d, b, y] = m;
    if (['agt', 'ags', 'agu'].includes(b)) b = 'agustus';
    const i = HR_BULAN_PANJANG.findIndex(x => x.toLowerCase().startsWith(b));
    if (i < 0) return '';
    b = i + 1;
  } else return '';
  y = Number(y || hrTodayWib().slice(0, 4));
  if (y < 100) y += 2000;
  const iso = `${y}-${String(b).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const cek = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(cek.getTime()) && cek.toISOString().slice(0, 10) === iso ? iso : '';
}

/** Ketikan dua kolom → isian yang dipakai hitung + kalendernya */
function hrPayKetik() {
  const [from, to] = ['start', 'end'].map(x => hrBacaTanggal(document.getElementById(`hr-pay-ketik-${x}`)?.value));
  document.getElementById('hr-pay-start').value = from;
  document.getElementById('hr-pay-end').value = to;
  document.getElementById('hr-pay-range').value = from && to && from <= to ? `${from}/${to}` : '';
  hrShowPayWindow();
}

/** Selesai mengetik / memilih: tulis ulang tanggal yang dikenali sebagai hh/bb/tttt */
function hrPayKetikRapi() {
  for (const x of ['start', 'end']) {
    const iso = document.getElementById(`hr-pay-${x}`)?.value;
    const el = document.getElementById(`hr-pay-ketik-${x}`);
    if (iso && el) el.value = iso.split('-').reverse().join('/');
  }
}

const hrPayCycle = () => (document.getElementById('hr-pay-cycle')?.value === 'weekly' ? 'weekly' : 'monthly');

/**
 * Isian awal dari–sampai untuk satu bulan gaji: payroll bulan itu kalau sudah ada, selain itu periode
 * tanggal tutup. Awalnya mengikuti akhir payroll bulan sebelumnya, supaya sesudah periode custom
 * (Desember s/d 23) Januari mulai 24 Des — tidak ada hari yang dobel atau hilang.
 */
function hrPayPeriodFor(month) {
  const bulan = String(month).slice(0, 7);
  const lalu = hrAddDays(hrMonthStart(month), -1).slice(0, 7);
  const dari = (ym) => _hrPayrolls
    .filter(p => (p.pay_cycle || 'monthly') === 'monthly' && p.period_start && String(p.period_end || '').slice(0, 7) === ym)
    .sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)))[0];
  const ada = dari(bulan);
  if (ada) return { from: String(ada.period_start).slice(0, 10), to: String(ada.period_end).slice(0, 10) };
  const per = hrMonthlyPeriod(month, hrPayCutoff());
  const sebelum = dari(lalu);
  return { from: sebelum ? hrAddDays(String(sebelum.period_end).slice(0, 10), 1) : per.from, to: per.to };
}

function hrFillPayPeriod(month) {
  const per = hrPayPeriodFor(month);
  document.getElementById('hr-pay-start').value = per.from;
  document.getElementById('hr-pay-end').value = per.to;
  hrShowPayWindow();
}

/** Kenapa periode ini belum bisa dihitung ('' = bisa) */
function hrPayPeriodProblem(from, to) {
  if (!from || !to) return _hrPayCustom ? 'Isi tanggal mulai dan selesai, contoh 26/11/2026' : 'Pilih tanggal mulai dan selesai periode';
  if (to < from) return 'Tanggal selesai tidak boleh sebelum tanggal mulai';
  if (_hrPayCustom && to > hrAddDays(hrTodayWib(), 31)) return 'Tanggal selesai paling jauh 31 hari dari hari ini';
  if (!_hrPayCustom && to > hrTodayWib()) return `Periode ini baru selesai ${hrDate(to)} — hitung mulai tanggal itu`;
  return '';
}

/** Ringkasan "Periode 26 Sep – 25 Okt" + apa yang dihitung dari periode itu */
function hrShowPayWindow() {
  const el = document.getElementById('hr-pay-window');
  if (!el) return;
  const from = document.getElementById('hr-pay-start')?.value || '';
  const to = document.getElementById('hr-pay-end')?.value || '';
  const masalah = hrPayPeriodProblem(from, to);
  const bulanan = hrPayCycle() === 'monthly';
  const [y, m] = to.split('-').map(Number);
  const judul = _hrPayCustom && bulanan && to ? `Gaji ${HR_BULAN_PANJANG[m - 1]} ${y}` : 'Periode';
  const hint = !_hrPayCustom
    ? 'Gaji, prorata karyawan masuk/keluar, potongan, lembur, dan reward semuanya dari periode ini. Perlu tanggal lain? Pakai Custom Payroll.'
    : bulanan
      ? 'Potongan, lembur, dan reward dihitung dari tanggal ini. Gaji pokok tetap sebulan penuh, jadi satu bulan gaji hanya bisa satu payroll.'
      : 'Gaji mingguan dihitung proporsional per hari kerja periode ini.';
  el.innerHTML = `
    <div class="hr-pay-window-row"><span>${esc(judul)}</span><strong>${from && to ? esc(hrRangeText(from, to)) : '—'}</strong></div>
    <div class="hr-hint">${esc(hint)}</div>
    ${!masalah && to > hrTodayWib() ? '<div class="hr-note">Hari yang belum lewat dianggap masuk biasa. Hitung ulang nanti kalau ada yang tidak masuk atau lembur.</div>' : ''}
    ${masalah ? `<div class="hr-note">${esc(masalah)}.</div>` : ''}`;
  hrSetCalcReady(!masalah, masalah);
}

function hrSetCalcReady(ready, why = '') {
  for (const id of ['hr-pay-calc-btn', 'hr-pay-sim-btn']) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.disabled = !ready;
    btn.title = why;
  }
}

window.onPayrollMonthPick = function (itemEl) {
  // Hook dipanggil sebelum csPick mengisi input tersembunyi — pakai nilai dari item.
  hrFillPayPeriod(itemEl.dataset.val);
};

function setPayrollQuickRange(kind) {
  const today = hrTodayWib();
  let start;
  let end;
  if (kind === 'this-week') {
    start = hrAddDays(today, -hrDow(today));
    end = today;
  } else {
    ({ start, end } = hrLastWeekRange());
  }
  dpSetVal('hr-pay-start', start);
  dpSetVal('hr-pay-end', end);
}

function onPayrollCycleChange(cycle) {
  renderPayrollPeriodInputs(cycle);
}

window.onPayrollCyclePick = function (itemEl) {
  onPayrollCycleChange(itemEl.dataset.val);
};

/** Hitung periode di popup (server tidak menulis apa pun) */
async function hrHitungPeriode() {
  const cycle = hrPayCycle();
  const period = {
    pay_cycle: cycle,
    period_start: document.getElementById('hr-pay-start')?.value || '',
    period_end: document.getElementById('hr-pay-end')?.value || '',
    ...(cycle === 'monthly' ? { custom: true } : {}),
    ...(_hrPayCustom ? { lebih_awal: true } : {}),
  };
  const masalah = hrPayPeriodProblem(period.period_start, period.period_end);
  if (masalah) throw hrFail(masalah);
  return hrApi('POST', '/hr/payroll/calculate', period);
}

async function submitPayrollCalc(ev) {
  ev.preventDefault();
  await hrRun('pay:calc', hrSubmitBtn(ev), async () => {
    const res = await hrHitungPeriode();
    cModal('m-hr-pay-period');
    showPayrollCalcResult(res);
  });
}

/**
 * Simulasi PDF di tab baru: dari popup Custom Payroll = hitung dulu; dari hasil hitungan = angka yang
 * sedang tampil. Tidak ada yang disimpan atau dijurnal.
 */
let _hrCalcRes = null;

async function lihatSimulasiPayroll(btn, dariHasil = false) {
  // Tab dibuka SEBELUM menunggu server — sesudah await, browser memblokirnya sebagai pop-up.
  const tab = window.open('', '_blank');
  if (tab) {
    tab.document.title = 'Simulasi Payroll';
    tab.document.body.textContent = 'Menyiapkan simulasi payroll…';
  }
  const beres = await hrRun('pay:sim', btn, async () => {
    const res = dariHasil ? _hrCalcRes : await hrHitungPeriode();
    if (!res?.items?.length) throw hrFail('Tidak ada karyawan yang bisa dihitung untuk periode ini');
    let jsPDF;
    try {
      await AppModuleLoader.ensureJsPdfWithAutoTable();
      ({ jsPDF } = window.jspdf);
    } catch { throw hrFail('Pembuat PDF gagal dimuat — periksa koneksi internet lalu coba lagi'); }
    const doc = hrSimulasiPdf(jsPDF, res);
    const nama = `simulasi-payroll-${res.pay_cycle === 'weekly' ? 'mingguan' : 'bulanan'}-${res.period_start}-sd-${res.period_end}`;
    doc.setProperties({ title: nama });
    if (!tab || tab.closed) {
      doc.save(`${nama}.pdf`);
      toast('Tab baru diblokir browser — PDF simulasi diunduh', 'success');
      return true;
    }
    tab.location.replace(URL.createObjectURL(doc.output('blob')));
    return true;
  });
  if (!beres && tab && !tab.closed) tab.close();
}

/** PDF simulasi: satu baris per karyawan + catatannya, total, lalu daftar yang perlu diperiksa */
function hrSimulasiPdf(jsPDF, res) {
  const n = v => Math.round(Number(v) || 0);
  const rp = v => n(v).toLocaleString('id-ID');
  // Font bawaan PDF tidak punya semua simbol (panah dsb.)
  const teks = v => String(v ?? '').replace(/→/g, '->').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/−/g, '-');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const tepi = 10;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(`Simulasi Payroll ${res.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'}`, tepi, 15);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text(teks(`Periode ${hrRangeText(res.period_start, res.period_end)}  |  ${res.items.length} karyawan  |  Dibuat ${hrDate(hrTodayWib())}. Simulasi, belum difinalisasi.`), tepi, 21);

  const uang = [
    ['Gaji pokok', 'basic_salary'], ['Tunjangan', 'allowance'], ['Lembur', 'overtime_pay'], ['Reward', 'attendance_reward'],
    ['Pot. tidak masuk', 'absence_deduction'], ['Pot. telat', 'late_deduction'], ['Pot. kasbon', 'loan_deduction'], ['Gaji bersih', 'net_salary'],
  ];
  const body = [];
  res.items.forEach((it, i) => {
    const absen = [
      `Hadir ${Number(it.present_days) || 0}/${Number(it.expected_workdays) || 0} hari`,
      Number(it.late_minutes) ? `telat ${it.late_minutes} menit` : '',
      Number(it.overtime_hours) ? `lembur ${it.overtime_hours} jam` : '',
    ].filter(Boolean).join(', ');
    body.push([String(i + 1), teks(it.nama || 'Karyawan'), ...uang.map(([, k]) => rp(it[k]))]);
    body.push([{ content: '' }, {
      content: teks([absen, ...String(it.notes || '').split('\n').filter(Boolean)].join('\n')),
      colSpan: uang.length + 1, styles: { fontSize: 7, textColor: [100, 100, 100], fontStyle: 'normal' },
    }]);
  });
  doc.autoTable({
    startY: 26, margin: { left: tepi, right: tepi, bottom: 14 },
    head: [['No', 'Karyawan', ...uang.map(u => u[0])]],
    body,
    foot: [['', 'TOTAL', ...uang.map(([, k]) => rp(res.items.reduce((t, it) => t + n(it[k]), 0)))]],
    showFoot: 'lastPage', rowPageBreak: 'avoid', theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 1.8, textColor: [20, 20, 20] },
    headStyles: { fillColor: [31, 41, 55], textColor: 255 },
    footStyles: { fillColor: [229, 231, 235], textColor: [20, 20, 20], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 9 }, 1: { fontStyle: 'bold' }, 9: { fontStyle: 'bold' } },
    didParseCell: (d) => { if (d.column.index >= 2) d.cell.styles.halign = 'right'; },
  });
  const cek = Array.isArray(res.warnings) ? res.warnings : [];
  if (cek.length) {
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 6, margin: { left: tepi, right: tepi, bottom: 14 },
      head: [['Perlu diperiksa']], body: cek.map(w => [teks(w)]),
      theme: 'plain', styles: { fontSize: 8, cellPadding: 1 }, headStyles: { fontStyle: 'bold', fontSize: 9 },
    });
  }
  const hal = doc.getNumberOfPages();
  for (let i = 1; i <= hal; i += 1) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120);
    doc.text(`Halaman ${i} dari ${hal}`, doc.internal.pageSize.getWidth() - tepi, doc.internal.pageSize.getHeight() - 6, { align: 'right' });
  }
  return doc;
}

async function recalcPayroll(id, btn) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return;
  await hrRun('pay:calc', btn, async () => {
    const res = await hrApi('POST', '/hr/payroll/calculate', {
      pay_cycle: p.pay_cycle, period_start: p.period_start, period_end: p.period_end,
      ...(p.pay_cycle === 'weekly' ? {} : { custom: true }),
      lebih_awal: true,
    });
    showPayrollCalcResult(res);
  });
}

function showPayrollCalcResult(res) {
  const c = hrCaps();
  const items = Array.isArray(res?.items) ? res.items : [];
  const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
  _hrPendingCalc = {
    pay_cycle: res.pay_cycle, period_start: res.period_start, period_end: res.period_end,
    ...(res.pay_cycle === 'weekly' ? {} : { custom: true }),
    // Server sudah menerima periode yang belum selesai (Custom Payroll) → finalisasinya sama.
    ...(res.period_end > hrTodayWib() ? { lebih_awal: true } : {}),
  };
  _hrCalcRes = res;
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
          <div class="hr-cell-sub">hadir ${Number(it.present_days) || 0}/${Number(it.expected_workdays) || 0} hari</div>
          ${notes.map(n => `<div class="hr-cell-sub">${esc(n)}</div>`).join('')}
        </td>
        <td class="tdr">${idr((Number(it.basic_salary) || 0) + (Number(it.allowance) || 0))}</td>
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

  const attDiffers = res.att_start && res.att_end && (res.att_start !== res.period_start || res.att_end !== res.period_end);
  const html = `
    <div class="mhd">
      <div class="mtitle">Kalkulasi Gaji ${esc(hrRangeText(res.period_start, res.period_end))}</div>
      ${hrCloseBtn('m-hr-pay-calc')}
    </div>
    <div class="hr-form">
      ${warnHtml}
      <div class="hr-calc-sum">Total gaji bersih: <strong class="u-accent">${idr(res.total_amount)}</strong> untuk ${items.length} karyawan</div>
      ${attDiffers ? `<div class="hr-calc-sub">Absensi ${esc(hrRangeText(res.att_start, res.att_end))} · ${Number(res.att_workdays) || 0} hari kerja — dasar potongan, lembur, dan reward</div>` : ''}
      <div class="hr-calc-sub">${Number(res.expected_workdays) || 0} hari kerja periode gaji · ${res.overtime_mesin
        ? `lembur (tombol Lembur di mesin + SPKL) per jam = gaji pokok ÷ (hari kerja bulan itu × ${Number(res.hours_per_day) || 8} jam), tarif harian ÷ ${Number(res.hours_per_day) || 8} jam`
        : `lembur ${idr(res.overtime_rate)}/jam`} · batas potongan ${Number(res.max_deduction_pct) || 0}% per pembayaran</div>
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
        ${items.length ? '<button type="button" class="btn btn-ghost" onclick="lihatSimulasiPayroll(this, true)">Simulasi PDF</button>' : ''}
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
  // Selalu dimuat ulang: saldo yang ditampilkan harus saldo sekarang, bukan sebelum
  // pembayaran / pencairan terakhir di sesi ini.
  if (typeof loadAkun === 'function') await loadAkun();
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
  // Bayar sebagian (pemilik 26 Nov 2026): kas belum cukup untuk semua → centang karyawan yang dibayar
  // sekarang; sisanya dibayar belakangan lewat "Bayar Sisa". Bawaan = semua yang belum dibayar.
  const items = (Array.isArray(p.payroll_items) ? p.payroll_items : [])
    .slice().sort((a, b) => String(a.nama || '').localeCompare(String(b.nama || ''), 'id'));
  const belum = items.filter(it => !hrSlipPaidAt(it, p));
  const sudah = items.filter(it => hrSlipPaidAt(it, p));
  const info = hrPayrollPaidInfo(p);
  const total = items.length ? info.sisa : Math.round(Number(p.total_amount) || 0);
  const rows = [
    ...belum.map(it => `
      <label class="hr-pay-pick">
        <input type="checkbox" data-pay-item="${hrArg(it.id)}" data-nominal="${Math.round(Number(it.net_salary) || 0)}" checked>
        <span class="hr-pay-pick-nama">${esc(it.nama || 'Karyawan')}</span>
        <span class="hr-pay-pick-rp">${idr(it.net_salary)}</span>
      </label>`),
    ...sudah.map(it => `
      <label class="hr-pay-pick is-paid">
        <input type="checkbox" checked disabled>
        <span class="hr-pay-pick-nama">${esc(it.nama || 'Karyawan')}<span class="hr-cell-sub">dibayar ${esc(hrDate(hrWibDay(hrSlipPaidAt(it, p))))}</span></span>
        <span class="hr-pay-pick-rp">${idr(it.net_salary)}</span>
      </label>`),
  ].join('');
  const pickHtml = belum.length ? `
      <div class="hr-form-row">
        <div class="hr-pay-pick-hd">
          <label class="lbl">Karyawan yang dibayar</label>
          <button type="button" class="btn btn-sm btn-ghost" onclick="hrPayPilihSemua(this)">Kosongkan</button>
        </div>
        <div class="hr-pay-pick-list" id="hr-pay-pick" onchange="hrPayPilihBerubah()">${rows}</div>
        <div class="hr-hint">Kas belum cukup untuk semua? Hapus centang karyawan yang dibayar belakangan — sisanya dibayar lewat tombol "Bayar Sisa".</div>
      </div>` : '';
  const html = `
    <div class="mhd">
      <div class="mtitle">${sudah.length ? 'Bayar Sisa Gaji' : 'Bayar Gaji'}</div>
      ${hrCloseBtn('m-hr-pay')}
    </div>
    <form class="hr-form" onsubmit="submitPayPayroll(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrPayrollLabel(p))}</span>
        <span class="hr-quota-num" id="hr-pay-total">${idr(total)}</span>
      </div>
      ${pickHtml}
      <div class="hr-form-row">
        <label class="lbl">Dibayar dari akun</label>
        ${hrCsel('hr-pay-account', accOpts, '', '— Pilih akun kas/bank —')}
        <div class="hr-hint">Tidak ada pilihan default: gaji yang dibayar dari rekening bank harus terbukukan ke rekening itu, bukan ke kas kecil.</div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Tanggal bayar</label>
        ${hrDpHtml('hr-pay-date', today, 'Pilih tanggal bayar')}
      </div>
      <div class="hr-note">Jurnal: Dr 2-1004 Hutang Gaji / Cr akun yang dipilih, sebesar gaji karyawan yang dicentang. Pembayaran yang salah bisa dibatalkan selama periode bukunya belum ditutup.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay')">Batal</button>
        <button type="submit" class="btn btn-acc" id="hr-pay-submit">Bayar ${idr(total)}</button>
      </div>
    </form>`;
  createOrShowModal('m-hr-pay', html);
  dpInitFromEl('hr-pay-date', { ph: 'Pilih tanggal bayar' });
  hrPayPilihBerubah();
}

/** Karyawan yang dicentang di modal Bayar → total & teks tombol */
function hrPayPilih() {
  const boxes = [...document.querySelectorAll('#hr-pay-pick input[data-pay-item]')];
  const pilih = boxes.filter(b => b.checked);
  return {
    boxes,
    ids: pilih.map(b => b.dataset.payItem),
    nominal: pilih.reduce((t, b) => t + (Number(b.dataset.nominal) || 0), 0),
  };
}

function hrPayPilihBerubah() {
  const { boxes, ids, nominal } = hrPayPilih();
  if (!boxes.length) return;
  const totalEl = document.getElementById('hr-pay-total');
  const btn = document.getElementById('hr-pay-submit');
  if (totalEl) totalEl.textContent = idr(nominal);
  if (btn) {
    btn.textContent = ids.length === boxes.length
      ? `Bayar ${idr(nominal)}`
      : `Bayar ${idr(nominal)} (${ids.length} dari ${boxes.length} karyawan)`;
    btn.disabled = !ids.length;
  }
  const semua = document.querySelector('.hr-pay-pick-hd .btn');
  if (semua) semua.textContent = ids.length ? 'Kosongkan' : 'Pilih semua';
}

function hrPayPilihSemua() {
  const { boxes, ids } = hrPayPilih();
  const centang = !ids.length;
  boxes.forEach(b => { b.checked = centang; });
  hrPayPilihBerubah();
}

// ── KIRIM SLIP KE WHATSAPP (pemilik 26 Nov 2026) ──────────────────────────
// Worker: slip-wa.js — template Meta "slip_gaji" dari nomor kantor (Dualhook), PDF slip sebagai
// header dokumen. Slip TIDAK masuk Inbox CRM (isinya gaji).

const HR_SLIP_WA_STATUS = {
  queued: ['WA sedang dikirim', false],
  sent: ['WA terkirim', true],
  delivered: ['WA sampai', true],
  read: ['WA dibaca', true],
  failed: ['WA gagal', false],
  uncertain: ['WA belum pasti', false],
};

/** Kiriman terakhir dari daftar riwayat (embed payroll_slip_sends) */
function hrSlipWaLast(list) {
  return (Array.isArray(list) ? list : []).slice()
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;
}

function hrSlipWaTag(s) {
  if (!s) return '';
  const [label, ok] = HR_SLIP_WA_STATUS[s.status] || [s.status, false];
  const when = s.updated_at || s.created_at;
  return `<span class="${ok ? 'hr-jurnal-ok' : 'hr-jurnal-none'}">${hrIcon(ok ? 'check' : 'alert', 12)} ${esc(label)}${when ? ` ${esc(hrDate(hrWibDay(when)))}` : ''}</span>`;
}

async function openSlipWaModal(id) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return toast('Payroll tidak ditemukan — muat ulang halaman', 'error');
  await hrRun(`slipwa-open:${id}`, null, async () => {
    const data = await hrApi('GET', `/hr/payroll/${encodeURIComponent(id)}/slip-wa`);
    const items = (Array.isArray(data?.items) ? data.items : [])
      .slice().sort((a, b) => String(a.nama || '').localeCompare(String(b.nama || ''), 'id'));
    const rows = items.map(it => {
      const nama = esc(it.nama || 'Karyawan');
      if (!it.whatsapp) {
        return `
        <label class="hr-pay-pick is-paid">
          <input type="checkbox" disabled>
          <span class="hr-pay-pick-nama">${nama}<span class="hr-cell-sub">Nomor WhatsApp belum diisi di profil HR</span></span>
          <span class="hr-pay-pick-rp">${idr(it.net_salary)}</span>
        </label>`;
      }
      const sudah = Boolean(it.last && ['sent', 'delivered', 'read'].includes(it.last.status));
      const info = [hrWaLokal(it.whatsapp)];
      if (it.last) {
        const [label] = HR_SLIP_WA_STATUS[it.last.status] || [it.last.status];
        info.push(`${label} ${hrDate(hrWibDay(it.last.at))}${it.last.error ? ` — ${it.last.error}` : ''}`);
      }
      return `
        <label class="hr-pay-pick">
          <input type="checkbox" data-slip-item="${hrArg(it.item_id)}" data-sudah="${sudah ? 1 : 0}" ${sudah || !data.ready ? '' : 'checked'} ${data.ready ? '' : 'disabled'}>
          <span class="hr-pay-pick-nama">${nama}<span class="hr-cell-sub">${esc(info.join(' · '))}</span></span>
          <span class="hr-pay-pick-rp">${idr(it.net_salary)}</span>
        </label>`;
    }).join('');
    const html = `
    <div class="mhd">
      <div class="mtitle">Kirim Slip ke WhatsApp</div>
      ${hrCloseBtn('m-hr-slipwa')}
    </div>
    <form class="hr-form" onsubmit="submitSlipWa(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrPayrollLabel(p))}</span>
        <span class="hr-quota-num">${items.length} slip</span>
      </div>
      ${data.ready ? '' : `
      <div class="hr-warn">
        <div class="hr-warn-title">Belum bisa mengirim</div>
        <div>${esc(data.reason || 'WhatsApp kantor belum siap')}</div>
      </div>`}
      <div class="hr-form-row">
        <div class="hr-pay-pick-hd">
          <label class="lbl">Kirim ke</label>
          <button type="button" class="btn btn-sm btn-ghost" onclick="hrSlipWaPilihSemua()" ${data.ready ? '' : 'disabled'}>Kosongkan</button>
        </div>
        <div class="hr-pay-pick-list" id="hr-slipwa-pick" onchange="hrSlipWaBerubah()">${rows}</div>
        <div class="hr-hint">Slip yang sudah terkirim tidak dicentang — centang lagi untuk mengirim ulang. Nomor diisi di HR → Karyawan → edit profil.</div>
      </div>
      <div class="hr-note">Dikirim dari WhatsApp kantor dengan template "${esc(data.template || 'slip_gaji')}": pesan berisi nama &amp; periode, slip PDF dilampirkan. Nominal gaji hanya ada di PDF, dan slip tidak masuk Inbox CRM.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-slipwa')">Batal</button>
        <button type="submit" class="btn btn-acc" id="hr-slipwa-submit" disabled>Kirim</button>
      </div>
    </form>`;
    createOrShowModal('m-hr-slipwa', html);
    hrSlipWaBerubah();
  });
}

function hrSlipWaPilih() {
  const boxes = [...document.querySelectorAll('#hr-slipwa-pick input[data-slip-item]')];
  const pilih = boxes.filter(b => b.checked);
  return { boxes, ids: pilih.map(b => b.dataset.slipItem), ulang: pilih.some(b => b.dataset.sudah === '1') };
}

function hrSlipWaBerubah() {
  const { boxes, ids, ulang } = hrSlipWaPilih();
  const btn = document.getElementById('hr-slipwa-submit');
  if (btn) {
    btn.textContent = ids.length ? `Kirim ${ids.length} slip${ulang ? ' (termasuk kirim ulang)' : ''}` : 'Kirim';
    btn.disabled = !ids.length;
  }
  const semua = document.querySelector('#m-hr-slipwa .hr-pay-pick-hd .btn');
  if (semua && boxes.length) semua.textContent = ids.length ? 'Kosongkan' : 'Pilih semua';
}

function hrSlipWaPilihSemua() {
  const { boxes, ids } = hrSlipWaPilih();
  const centang = !ids.length;
  boxes.forEach(b => { if (!b.disabled) b.checked = centang; });
  hrSlipWaBerubah();
}

const HR_SLIP_WA_HASIL = {
  sent: 'Terkirim', no_number: 'Nomor WA belum diisi', already_sent: 'Sudah terkirim sebelumnya — dilewati',
  busy: 'Sedang dikirim dari tab lain', failed: 'Gagal', uncertain: 'Belum pasti',
};

async function submitSlipWa(ev, id) {
  ev.preventDefault();
  await hrRun(`slipwa:${id}`, hrSubmitBtn(ev), async () => {
    const { ids, ulang } = hrSlipWaPilih();
    if (!ids.length) throw hrFail('Pilih minimal satu karyawan');
    const res = await hrApi('POST', `/hr/payroll/${encodeURIComponent(id)}/slip-wa`, { item_ids: ids, ...(ulang ? { ulang: true } : {}) });
    const results = Array.isArray(res?.results) ? res.results : [];
    const html = `
    <div class="mhd">
      <div class="mtitle">Hasil Kirim Slip</div>
      ${hrCloseBtn('m-hr-slipwa')}
    </div>
    <div class="hr-form">
      <div class="hr-quota">
        <span>${res?.terkirim || 0} terkirim${res?.gagal ? ` · ${res.gagal} gagal` : ''}${res?.dilewati ? ` · ${res.dilewati} dilewati` : ''}</span>
      </div>
      <ul class="hr-slipwa-hasil" id="hr-slipwa-hasil">
        ${results.map(r => `
        <li class="${r.status === 'sent' ? 'is-ok' : ['no_number', 'already_sent'].includes(r.status) ? 'is-skip' : 'is-fail'}">
          <span class="hr-slipwa-nama">${esc(r.nama || 'Karyawan')}</span>
          <span class="hr-slipwa-status">${esc(HR_SLIP_WA_HASIL[r.status] || r.status)}${r.error && !['no_number', 'already_sent'].includes(r.status) ? ` — ${esc(r.error)}` : ''}</span>
        </li>`).join('')}
      </ul>
      <div class="hr-hint">Status "terkirim" berarti diterima WhatsApp; "sampai" dan "dibaca" muncul di kartu payroll setelah Meta melaporkannya.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-acc" onclick="cModal('m-hr-slipwa')">Tutup</button>
      </div>
    </div>`;
    createOrShowModal('m-hr-slipwa', html);
    if (res?.terkirim && !res?.gagal) toast(`${res.terkirim} slip terkirim ke WhatsApp`, 'success');
    await loadHrData();
  });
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
    const { boxes, ids } = hrPayPilih();
    if (boxes.length && !ids.length) throw hrFail('Centang minimal satu karyawan yang dibayar');
    const body = { account_id: accountId, tanggal };
    // Semua dicentang dan belum ada yang dibayar = pembayaran penuh seperti dulu; selain itu per slip.
    const sebagian = boxes.length && (ids.length < boxes.length || period?.mulai_dibayar_at);
    if (sebagian) body.item_ids = ids;
    const res = await hrApi('POST', `/hr/payroll/${encodeURIComponent(id)}/pay`, body);
    cModal('m-hr-pay');
    let okMsg = 'Gaji dibayar & terjurnal';
    if (sebagian && res && !res.lunas) okMsg = `${ids.length} karyawan dibayar & terjurnal — ${res.sisa_slip} belum dibayar`;
    else if (sebagian) okMsg = 'Sisa gaji dibayar — payroll lunas';
    hrToastWarnings(res?.warnings, okMsg);
    await loadHrData();
  });
}

function unpayPayroll(id) {
  const p = _hrPayrolls.find(x => x.id === id);
  if (!p) return;
  const info = hrPayrollPaidInfo(p);
  const pesan = p.mulai_dibayar_at && info.total
    ? `Semua pembayaran ${hrPayrollLabel(p)} — ${info.dibayar} dari ${info.total} karyawan, ${idr(info.nominalDibayar)} — dibatalkan: jurnalnya dihapus dan statusnya kembali "Menunggu Pembayaran". Lakukan hanya kalau pembayaran tercatat salah — akun, tanggal, nominal, atau karyawannya.`
    : `Jurnal pembayaran ${hrPayrollLabel(p)} (${idr(p.total_amount)}) akan dihapus dan statusnya kembali "Menunggu Pembayaran". Lakukan hanya kalau pembayaran tercatat salah — akun, tanggal, atau nominal.`;
  showConfirm(
    'Batalkan Pembayaran',
    pesan,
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
        <div class="hr-form-grid">
          <div>
            <label class="lbl">Lembur dari tombol Lembur di mesin, mulai jam</label>
            <input type="time" id="hr-set-ot-start" class="inp" value="${esc(String(s.overtime_start_time || '').slice(0, 5))}">
          </div>
          <div>
            <label class="lbl">Jam kerja per hari (pembagi tarif)</label>
            <input type="number" id="hr-set-hours-day" class="inp" min="1" max="24" step="0.5" value="${Number(s.payroll_hours_per_day) || 8}" required>
          </div>
        </div>
        <div class="hr-hint">Diisi: lembur = tap tombol Lembur sesudah jam ini (tap Pulang tidak dihitung), dibulatkan ke jam terdekat (17.30 → 1 jam, 18.45 → 2 jam); tarif per jam = gaji pokok ÷ (hari kerja bulan itu × jam kerja per hari). SPKL yang disetujui (mis. lembur di lokasi pemasangan) ikut dibayar dengan tarif yang sama; hari yang punya tap Lembur dan SPKL dihitung yang terbesar. Kosong: lembur dari SPKL yang disetujui × tarif di bawah.</div>
        <div class="hr-form-row">
          <label class="lbl">Tarif lembur SPKL (Rp/jam) — hanya kalau jam mulai lembur dikosongkan</label>
          <input type="number" id="hr-set-ot-rate" class="inp" min="0" step="1" inputmode="numeric" value="${Number(s.overtime_rate_per_hour) || 0}" required>
        </div>
        <div class="hr-form-grid">
          <div>
            <label class="lbl">Batas total potongan (% per pembayaran)</label>
            <input type="number" id="hr-set-max-ded" class="inp" min="0" max="100" step="1" value="${Number(s.payroll_max_deduction_pct) || 0}" required>
          </div>
          <div>
            <label class="lbl">Plafon kasbon (% gaji satu periode)</label>
            <input type="number" id="hr-set-kasbon-pct" class="inp" min="1" max="100" step="1" value="${Number(s.payroll_kasbon_plafon_pct) || 50}" required>
          </div>
        </div>
        <div class="hr-hint">Potongan telat dan kasbon dihentikan saat mencapai batas; kelebihan telat dibebaskan dan kasbon ditunda ke periode berikutnya. Plafon kasbon = kasbon terbesar per karyawan (mingguan: % gaji seminggu, bulanan: % gaji sebulan); kasbon baru juga ditolak selama kasbon lama belum lunas.</div>
        <div class="hr-form-row">
          <label class="lbl">Batas lembur (jam per hari kerja)</label>
          <input type="number" id="hr-set-ot-max" class="inp" min="0" max="24" step="0.5" value="${Number(s.overtime_max_hours_per_day) || 0}" required>
          <div class="hr-hint">0 jam = tanpa batas lembur.</div>
        </div>
        <div class="hr-form-row">
          <label class="lbl">Tanggal tutup periode gaji bulanan (1–28)</label>
          <input type="number" id="hr-set-cutoff" class="inp" min="1" max="28" step="1" inputmode="numeric" placeholder="Kosong = bulan kalender" value="${s.payroll_cutoff_day == null ? '' : Number(s.payroll_cutoff_day)}">
          <div class="hr-hint">Periode gaji bulanan = tanggal ini +1 bulan lalu s/d tanggal ini. Contoh 25: gaji Oktober = 26 Sep–25 Okt, bisa difinalisasi mulai 25 Okt; 26–31 Okt masuk gaji November. Payroll yang sudah difinalisasi tetap memakai periodenya.</div>
        </div>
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
      payroll_kasbon_plafon_pct: num('hr-set-kasbon-pct'),
      overtime_max_hours_per_day: num('hr-set-ot-max'),
      payroll_hours_per_day: num('hr-set-hours-day'),
    };
    if (Object.values(payload).some(v => !Number.isFinite(v) || v < 0)) throw hrFail('Isi semua parameter dengan angka ≥ 0');
    if (payload.payroll_hours_per_day < 1 || payload.payroll_hours_per_day > 24) throw hrFail('Jam kerja per hari harus 1–24');
    if (!Number.isInteger(payload.payroll_kasbon_plafon_pct) || payload.payroll_kasbon_plafon_pct < 1 || payload.payroll_kasbon_plafon_pct > 100) throw hrFail('Plafon kasbon harus 1–100%');
    payload.overtime_start_time = document.getElementById('hr-set-ot-start')?.value || null;
    const cutoffRaw = (document.getElementById('hr-set-cutoff')?.value ?? '').trim();
    const cutoff = cutoffRaw === '' ? null : Number(cutoffRaw);
    if (cutoff !== null && (!Number.isInteger(cutoff) || cutoff < 1 || cutoff > 28)) throw hrFail('Tanggal tutup periode harus 1–28 (kosongkan untuk bulan kalender)');
    payload.payroll_cutoff_day = cutoff;
    _hrPayrollSettings = await hrApi('PUT', '/hr/payroll/settings', payload);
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
  const approveFn = kind === 'leave' ? 'approveLeave' : 'approveOvertime';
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

// ── TAB: KASBON ───────────────────────────────────────────────────────────

/**
 * Cara potong kasbon untuk tampilan (aturan Worker: payroll-compute potonganKasbonPerGajian).
 *   potongan_per_gajian terisi → nominal per payroll; cicilan = total → lunas di gajian berikutnya;
 *   selain itu kasbon lama bercicilan BULANAN (mingguan dipotong proporsional).
 */
function hrLoanPotongan(l) {
  const emp = _hrEmployees.find(e => e.id === l.employee_id);
  const mingguan = emp?.pay_cycle === 'weekly';
  const custom = Number(l.potongan_per_gajian) || 0;
  if (custom > 0) return { teks: `${idr(custom)} / gajian`, sub: mingguan ? 'per minggu' : 'per bulan' };
  if (Number(l.monthly_deduction) >= Number(l.total_amount)) return { teks: 'Lunas di gajian berikutnya', sub: '' };
  return { teks: `${idr(l.monthly_deduction)} / bln`, sub: mingguan ? 'dipotong proporsional per minggu' : '' };
}

function hrLoanActions(l) {
  const c = hrCaps();
  if (!c.loanManage || l.status !== 'active') return '';
  if (hrIsOwnRequest(l) && !c.admin) return '<span class="hr-cell-sub">Milik sendiri — dikelola pengelola lain</span>';
  const id = hrArg(l.id);
  const btns = [
    `<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openLoanEditModal('${id}')">Ubah Potongan</button>`,
    `<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();openLoanRepayModal('${id}')">Pelunasan</button>`,
  ];
  // Pembatalan hanya untuk kasbon yang belum pernah dipotong/dilunasi (salah input).
  if (Number(l.remaining_amount) === Number(l.total_amount)) {
    btns.push(`<button class="btn btn-sm btn-ghost" onclick="event.stopPropagation();cancelLoan('${id}')">Batalkan</button>`);
  }
  return `<div class="hr-row-actions">${btns.join('')}</div>`;
}

/** Tagihan ganti rugi (jenis 'ganti_rugi'): tanpa uang keluar, dipotong payroll seperti kasbon */
const hrIsGantiRugi = (l) => l?.jenis === 'ganti_rugi';
const hrLoanJenisBadge = (l) => (hrIsGantiRugi(l) ? ' <span class="badge hr-badge-mut">Ganti rugi</span>' : '');
const hrLoanTglLabel = (l) => (hrIsGantiRugi(l) ? 'Ditagih' : 'Dicairkan');

function renderLoansTable(list) {
  const c = hrCaps();
  const rows = _hrLoans.filter(l => hrStatusOk(l.status) && hrMatch(hrRequestName(l)));

  if (!_hrLoans.length) {
    return hrEmpty(list, 'Belum ada kasbon',
      'Kasbon mencatat uang keluar dari kas sebagai piutang, lalu dipotong otomatis dari gaji — bawaannya lunas di gajian berikutnya. Barang rusak yang dibebankan ke karyawan dicatat lewat Tagih Ganti Rugi (tanpa uang keluar).',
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
    if (l.status === 'cancelled') return `<span class="hr-cell-sub">Dibatalkan — jurnal ${hrIsGantiRugi(l) ? 'tagihan' : 'pencairan'} sudah dibalik</span>`;
    return `
      <div class="hr-loan-bar-wrap">
        <div class="hr-loan-bar-bg"><div class="hr-loan-bar-fill ${pct === 100 ? 'done' : ''}" style="width:${pct}%"></div></div>
        <div class="hr-loan-bar-txt"><span>${idr(terbayar)} (${pct}%)</span><span>${pct === 100 ? 'Lunas' : `Sisa ${idr(sisa)}`}</span></div>
      </div>`;
  };
  const potongan = (l) => {
    const p = hrLoanPotongan(l);
    return `${esc(p.teks)}${p.sub ? `<div class="hr-cell-sub">${esc(p.sub)}</div>` : ''}`;
  };

  list.innerHTML = `
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th class="tdr">Total Kasbon</th>
              <th class="tdr">Potongan</th>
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
                  <div class="u-fw700 u-t13">${esc(hrRequestName(l))}${hrLoanJenisBadge(l)}</div>
                  ${l.notes ? `<div class="hr-cell-sub">${esc(l.notes)}</div>` : ''}
                  <div class="hr-cell-sub">${hrLoanTglLabel(l)} ${esc(hrLoanDate(l))}</div>
                </td>
                <td class="tdr u-fw600">${idr(total)}</td>
                <td class="tdr">${potongan(l)}</td>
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
              <div class="mcard-cust">${esc(hrRequestName(l))}${hrLoanJenisBadge(l)}<span class="mcard-ono">${hrLoanTglLabel(l)} ${esc(hrLoanDate(l))}</span></div>
              ${hrStatusBadge(l.status)}
            </div>
            <div class="mcard-kv"><span class="k">Total</span><span class="v num">${idr(total)}</span></div>
            <div class="mcard-kv"><span class="k">Potongan</span><span class="v num">${esc(hrLoanPotongan(l).teks)}</span></div>
            ${bar(l)}
            ${l.notes && hrIsGantiRugi(l) ? `<div class="hr-cell-sub">${esc(l.notes)}</div>` : ''}
            ${actions ? `<div class="mcard-foot"><div class="mcard-total">${idr(l.status === 'cancelled' ? 0 : sisa)}<small>${hrIsGantiRugi(l) ? 'Sisa tagihan' : 'Sisa kasbon'}</small></div></div><div class="hr-mcard-actions">${actions}</div>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

// ── GAJI MANUAL ───────────────────────────────────────────────────────────
// Gaji yang dicatat lewat Keuangan (Kas Keluar / Kas Masuk / Jurnal Manual). Di
// Keuangan jurnalnya hanya bertuliskan "Gaji karyawan"; untuk siapa dan periode
// apa hanya ada di sini (worker/modules/gaji-manual.js, izin hr:payroll_view).

const HR_GM_AKUN = { '5-4001': 'Gaji', '1-1500': 'Kasbon', '2-1004': 'Hutang gaji' };
const HR_GM_KAS = { '1-1101': 'Kas Kecil', '1-1102': 'Bank' };
const HR_GM_SUMBER = {
  kas_keluar:    'Kas Keluar',
  kas_masuk:     'Kas Masuk',
  jurnal_manual: 'Jurnal Manual',
  migrasi:       'Dipindah dari jurnal Keuangan',
};

function renderGajiManualTable(list) {
  if (!_hrGajiManual.length) {
    return hrEmpty(list, 'Belum ada gaji yang dicatat manual',
      'Gaji yang dicatat lewat Keuangan → Kas Keluar (akun 5-4001) muncul di sini lengkap dengan untuk siapa. Di Keuangan jurnalnya hanya bertuliskan "Gaji karyawan".');
  }
  const c = hrCaps();
  const nama = (r) => r.employee_profiles?.nama || '';
  const rows = _hrGajiManual.filter(r => hrMatch(`${nama(r)} ${r.keterangan || ''} ${r.nomor_jurnal || ''} ${hrDate(r.tanggal)}`));
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok', 'Coba ubah kata kunci.');

  const total = rows.reduce((s, r) => s + (Number(r.nominal) || 0), 0);
  const lepas = rows.filter(r => !r.employee_id).length;
  const akun = (r) => HR_GM_AKUN[r.coa_kode] || r.coa_kode || '—';
  const kas = (r) => HR_GM_KAS[r.kas_kode] || r.kas_kode || '—';
  const nominal = (r) => `<span class="${Number(r.nominal) < 0 ? 'hr-cell-neg' : ''}">${idr(r.nominal)}</span>`;
  // Penerima per karyawan sejak 10 Okt 2026; baris lama (teks bebas) ditautkan/dipecah di sini.
  const karyawan = (r) => (r.employee_id
    ? `<span class="u-fw600">${esc(nama(r) || 'Karyawan')}</span>`
    : '<span class="hr-cell-mut">Belum ditautkan</span>')
    + (c.payrollProcess
      ? ` <button type="button" class="btn btn-sm btn-ghost" onclick="openGajiManualLink('${hrArg(r.id)}')">${r.employee_id ? 'Ubah' : 'Tautkan'}</button>`
      : '');
  list.innerHTML = `
    <div class="hr-gm-ringkas">${rows.length} catatan · total ${idr(total)}${lepas ? ` · ${lepas} belum ditautkan ke karyawan` : ''}</div>
    <div class="has-mcards">
      <div class="tw">
        <table>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Karyawan</th>
              <th>Keterangan</th>
              <th>Akun</th>
              <th>Dibayar dari</th>
              <th class="tdr">Nominal</th>
              <th>Jurnal</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
            <tr>
              <td>${esc(hrDate(r.tanggal))}</td>
              <td class="tdn">${karyawan(r)}</td>
              <td class="tdn">
                <div class="u-t13">${esc(r.keterangan || '—')}</div>
                <div class="hr-cell-sub">${esc(HR_GM_SUMBER[r.sumber] || r.sumber || '')}</div>
              </td>
              <td>${esc(akun(r))}</td>
              <td>${esc(kas(r))}</td>
              <td class="tdr u-fw600">${nominal(r)}</td>
              <td class="hr-cell-mut">${esc(r.nomor_jurnal || '—')}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="mcard-list">
        ${rows.map(r => `
        <div class="mcard">
          <div class="mcard-row1">
            <div class="mcard-cust">${esc(nama(r) || r.keterangan || '—')}<span class="mcard-ono">${esc(hrDate(r.tanggal))} · ${esc(r.nomor_jurnal || '—')}</span></div>
          </div>
          ${nama(r) && r.keterangan ? `<div class="hr-mcard-note">${esc(r.keterangan)}</div>` : ''}
          <div class="mcard-kv"><span class="k">Karyawan</span><span class="v">${karyawan(r)}</span></div>
          <div class="mcard-kv"><span class="k">${esc(akun(r))}</span><span class="v num">${nominal(r)}</span></div>
          <div class="mcard-kv"><span class="k">Dibayar dari</span><span class="v">${esc(kas(r))}</span></div>
        </div>`).join('')}
      </div>
    </div>
  `;
}

/**
 * Tautkan / pecah satu baris Gaji Manual ke karyawan (PUT /hr/payroll/manual/:id). Satu baris
 * = tautkan, beberapa = pecah; jumlahnya harus sama dengan nominal asal. Jurnalnya tidak berubah.
 */
function openGajiManualLink(id) {
  const r = _hrGajiManual.find(x => x.id === id);
  if (!r) return toast('Rincian tidak ditemukan — muat ulang halaman', 'error');
  if (!_hrEmployees.length) return toast('Belum ada profil karyawan — buat dulu di tab Karyawan', 'error');
  const nominal = Math.abs(Number(r.nominal) || 0);
  const tgl = String(r.tanggal || '').slice(0, 10);
  const html = `
    <div class="mhd">
      <div class="mtitle">${r.employee_id ? 'Ubah Karyawan' : 'Tautkan ke Karyawan'}</div>
      ${hrCloseBtn('m-hr-gm-link')}
    </div>
    <form class="hr-form" onsubmit="submitGajiManualLink(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrDate(tgl))} · ${esc(r.keterangan || HR_GM_AKUN[r.coa_kode] || '—')}</span>
        <span class="hr-quota-num u-nowrap">${idr(r.nominal)}</span>
      </div>
      <div class="hr-hint">Satu baris = tautkan ke satu karyawan. Beberapa baris = pecah per orang; jumlahnya harus ${idr(nominal)}. Jurnal di Keuangan tidak berubah.</div>
      <div id="gm-krw-list" class="hr-gm-krw-list"></div>
      <div class="gaji-krw-foot">
        <button type="button" class="btn btn-sm btn-ghost" onclick="gajiKrwAdd('gm')">+ Tambah karyawan</button>
        <span class="gaji-krw-total">Total <strong id="gm-krw-total"></strong></span>
      </div>
      <div class="hr-foot">
        ${r.employee_id ? `<button type="button" class="btn btn-ghost" onclick="unlinkGajiManual('${hrArg(id)}', this)">Lepas Tautan</button>` : ''}
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-gm-link')">Batal</button>
        <button type="submit" class="btn btn-acc">Simpan</button>
      </div>
    </form>`;
  createOrShowModal('m-hr-gm-link', html);
  const employees = _hrEmployees
    .map(e => ({ id: e.id, nama: e.nama || 'Karyawan', keluar: Boolean(e.exit_date && String(e.exit_date).slice(0, 10) < tgl) }))
    .sort((a, b) => Number(a.keluar) - Number(b.keluar) || a.nama.localeCompare(b.nama, 'id'));
  gajiKrwMount('gm', { employees, rows: [{ employee_id: r.employee_id || '', nominal }], fixedTotal: nominal });
}

async function submitGajiManualLink(ev, id) {
  ev.preventDefault();
  await hrRun(`gm:${id}`, hrSubmitBtn(ev), async () => {
    const r = gajiKrwRead('gm');
    if (r.error) throw hrFail(r.error);
    await hrApi('PUT', `/hr/payroll/manual/${encodeURIComponent(id)}`, { rincian: r.rows });
    cModal('m-hr-gm-link');
    toast(r.rows.length > 1 ? `Dipecah ke ${r.rows.length} karyawan` : 'Ditautkan ke karyawan', 'success');
    await loadHrData();
  });
}

async function unlinkGajiManual(id, btn) {
  const r = _hrGajiManual.find(x => x.id === id);
  if (!r) return;
  await hrRun(`gm:${id}`, btn, async () => {
    await hrApi('PUT', `/hr/payroll/manual/${encodeURIComponent(id)}`, { rincian: [{ employee_id: null, nominal: Math.abs(Number(r.nominal) || 0) }] });
    cModal('m-hr-gm-link');
    toast('Tautan karyawan dilepas', 'success');
    await loadHrData();
  });
}

/** Slip payroll + gaji manual satu karyawan, terbaru di atas (data yang sudah dimuat). */
function hrRiwayatGaji(empId) {
  const slip = _hrPayrolls
    .filter(p => ['finalized', 'paid'].includes(p.status))
    .flatMap(p => (p.payroll_items || []).filter(it => it.employee_id === empId).map(it => ({
      tgl: String(p.period_end || '').slice(0, 10),
      label: hrPayrollLabel(p),
      sub: hrLabel(HR_STATUS, p.status),
      nominal: Number(it.net_salary) || 0,
    })));
  const manual = _hrGajiManual.filter(r => r.employee_id === empId).map(r => ({
    tgl: String(r.tanggal || '').slice(0, 10),
    label: `${HR_GM_AKUN[r.coa_kode] || r.coa_kode} manual · ${hrDate(r.tanggal)}`,
    sub: [HR_GM_SUMBER[r.sumber] || r.sumber, r.keterangan].filter(Boolean).join(' · '),
    nominal: Number(r.nominal) || 0,
  }));
  return [...slip, ...manual].sort((a, b) => b.tgl.localeCompare(a.tgl));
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

window.onHrBasisPick = function (itemEl) {
  const lbl = document.getElementById('hr-emp-basic-lbl');
  if (lbl) lbl.textContent = itemEl.dataset.val === 'daily' ? 'Tarif Harian (Rp/hari)' : 'Gaji Pokok (Rp/bln)';
};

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
      _hrAccountUsers = Array.isArray(res) ? res : null;
    } catch {
      _hrAccountUsers = null; // gagal = coba lagi saat form dibuka berikutnya, bukan "tidak ada akun"
    }
  }

  // Satu akun hanya boleh punya satu profil — akun yang sudah terpakai disaring.
  // Akun milik sendiri juga tidak ditawarkan (Worker menolak menautkannya).
  const terpakai = new Set(_hrEmployees.map(e => e.user_id).filter(Boolean));
  const pilihan = (_hrAccountUsers || []).filter(u => (!terpakai.has(u.id) || u.id === emp?.user_id) && (c.admin || u.id !== hrMe()));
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
  const basisOpts = [
    { val: 'monthly', label: 'Gaji bulanan' },
    { val: 'daily',   label: 'Tarif harian — dibayar per hari kerja' },
  ];
  const harian = hrTarifHarian(emp);
  const val = (v) => esc(v ?? '');
  const locked = (label, text) => `<div><label class="lbl">${esc(label)}</label><div class="hr-locked">${esc(text)}</div></div>`;

  const html = `
    <div class="mhd">
      <div class="mtitle">${emp ? 'Edit Data Karyawan' : 'Tambah Profil Karyawan'}</div>
      ${hrCloseBtn('m-hr-emp')}
    </div>
    <form class="hr-form" data-updated="${esc(emp?.updated_at || '')}" onsubmit="submitEmployeeForm(event, ${emp ? `'${hrArg(emp.id)}'` : 'null'})">
      ${own ? '<div class="hr-warn"><div class="hr-warn-title">Ini profil Anda sendiri</div><ul class="hr-warn-list"><li>Gaji, rekening, kuota cuti, status kerja, masa kerja, dan akun login harus diubah pengelola lain.</li></ul></div>' : ''}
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
          <div class="hr-form-row">
            <label class="lbl">No. WhatsApp</label>
            <input type="tel" id="hr-emp-wa" class="inp" inputmode="tel" maxlength="20" placeholder="0812xxxxxxxx" value="${val(hrWaLokal(emp?.whatsapp))}">
            <div class="hr-hint">Tujuan kirim slip gaji dari WhatsApp kantor.</div>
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
              <input type="number" id="hr-emp-quota" class="inp" min="0" max="365" step="1" ${emp ? `value="${Number(emp.leave_quota) || 0}"` : 'placeholder="Otomatis"'}>
            </div>`}
          </div>
          ${own ? '' : `<div class="hr-hint">Kuota cuti 1 hari per bulan; tiap Januari kembali 12, sisa tahun lalu hangus.${emp ? '' : ' Kosongkan = otomatis: sisa bulan tahun ini sejak bulan masuk.'} Pekerja harian: cuti tidak dibayar (kuota 0).</div>`}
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
          ${own ? `<div class="hr-form-grid">${locked(harian ? 'Tarif Harian' : 'Gaji Pokok', hrGajiTeks(emp))}${locked('Tunjangan', idr(emp.allowance))}</div>` : `
          <div class="hr-form-row">
            <label class="lbl">Dasar Gaji</label>
            ${hrCsel('hr-emp-basis', basisOpts, harian ? 'daily' : 'monthly', '', 'onHrBasisPick')}
          </div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl" id="hr-emp-basic-lbl">${harian ? 'Tarif Harian (Rp/hari)' : 'Gaji Pokok (Rp/bln)'}</label>
              <input type="number" id="hr-emp-basic" class="inp" min="0" step="1" inputmode="numeric" placeholder="0" value="${harian || (emp?.basic_salary == null ? '' : Number(emp.basic_salary) || 0)}" required>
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
            <div class="hr-hint">Gaji pokok &amp; tunjangan diisi angka BULANAN — siklus mingguan membaginya sesuai hari kerja. Tarif harian dibayar per hari kerja periode itu (libur di kalender tidak dibayar).</div>
          </div>`}
          ${own ? locked('Tunjangan Absensi', emp.tunjangan_absensi === false ? 'Tidak dapat' : 'Dapat') : `
          <div class="hr-form-row">
            <label class="lbl">Tunjangan Absensi</label>
            ${hrCsel('hr-emp-tunj-abs', [{ val: 'ya', label: 'Dapat' }, { val: 'tidak', label: 'Tidak dapat (mis. masa training)' }], emp?.tunjangan_absensi === false ? 'tidak' : 'ya')}
            <div class="hr-hint">Reward kehadiran dari aturan Absensi → Kebijakan — terpisah dari Tunjangan di atas. "Tidak dapat" = payroll memberi Rp0.</div>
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
    if (el('hr-emp-wa')) {
      const wa = g('hr-emp-wa');
      if (wa && !hrWhatsapp(wa)) throw hrFail('No. WhatsApp tidak valid — tulis 08… atau 62…');
      payload.whatsapp = wa;
    }
    // Field terkunci (profil sendiri) tidak dirender, jadi tidak ikut dikirim.
    if (el('hr-emp-user')) payload.user_id = g('hr-emp-user') || null;
    if (el('hr-emp-status')) payload.employment_status = g('hr-emp-status');
    // Profil baru tanpa kuota → Worker menghitungnya dari tanggal masuk & dasar gaji.
    if (el('hr-emp-quota') && (empId || g('hr-emp-quota') !== '')) {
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
    // Tarif harian disimpan di kolomnya sendiri; gaji pokok bulanan jadi 0 (dan sebaliknya).
    if (el('hr-emp-basis')) {
      if (g('hr-emp-basis') === 'daily') {
        if (!(payload.basic_salary > 0)) throw hrFail('Tarif harian wajib diisi (Rp per hari kerja)');
        // Angka tertinggal dari gaji bulanan saat Dasar Gaji diganti = bayar ±26× lipat.
        if (payload.basic_salary > 1000000) throw hrFail('Tarif harian di atas Rp1.000.000 per hari — kalau itu gaji sebulan, pilih Dasar Gaji "Gaji bulanan"');
        payload.daily_rate = payload.basic_salary;
        payload.basic_salary = 0;
      } else {
        payload.daily_rate = null;
      }
    }
    if (el('hr-emp-cycle')) payload.pay_cycle = g('hr-emp-cycle');
    if (el('hr-emp-tunj-abs')) payload.tunjangan_absensi = g('hr-emp-tunj-abs') !== 'tidak';
    if (el('hr-emp-bank-name')) payload.bank_name = g('hr-emp-bank-name');
    if (el('hr-emp-bank-acc')) payload.bank_account = g('hr-emp-bank-acc');

    if (payload.ktp_no && !/^\d{16}$/.test(payload.ktp_no.replace(/[\s.-]+/g, ''))) throw hrFail('No. KTP harus 16 digit angka');
    if (payload.join_date && payload.exit_date && payload.exit_date < payload.join_date) throw hrFail('Tanggal keluar tidak boleh sebelum tanggal masuk');
    if (payload.join_date && payload.contract_end_date && payload.contract_end_date < payload.join_date) throw hrFail('Akhir kontrak tidak boleh sebelum tanggal masuk');

    // Versi profil saat form dibuka — server menolak (409) kalau sudah diubah orang lain.
    const opened = ev.target?.dataset?.updated;
    if (empId && opened) payload._updated_at = opened;

    const res = empId
      ? await hrApi('PUT', `/hr/employees/${encodeURIComponent(empId)}`, payload)
      : await hrApi('POST', '/hr/employees', payload);
    cModal('m-hr-emp');
    // Tanggal keluar diisi → pengingat kasbon, pengajuan pending, akun login; payroll terdampak.
    hrToastWarnings(res?.warnings, empId ? 'Data karyawan diperbarui' : 'Profil karyawan tersimpan');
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
  // Pekerja harian = no work no pay (pemilik 28 Okt 2026): payroll memotong semua hari tidak masuk.
  if (hrTarifHarian(emp)) {
    return `
    <div class="hr-quota">
      <span>${mine ? 'Anda' : esc(emp.nama || 'Karyawan ini')} dibayar per hari — cuti, sakit, dan izin tidak dibayar. Ajukan sebagai cuti di luar tanggungan.</span>
    </div>`;
  }
  return `
    <div class="hr-quota">
      <span>Sisa kuota cuti tahunan ${mine ? 'Anda' : esc(emp.nama || 'karyawan')}</span>
      <span class="hr-quota-num ${sisa <= 2 ? 'low' : ''}">${sisa} hari</span>
    </div>`;
}

function openAddLeaveModal() {
  const c = hrCaps();
  const me = hrMyProfile();
  const opts = c.leaveManage ? hrEmployeeOptions() : [];
  if (!c.leaveManage && !me) return toast('Akun Anda belum terhubung ke profil karyawan. Hubungi HR.', 'error');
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
  if (!c.overtimeManage && !me) return toast('Akun Anda belum terhubung ke profil karyawan. Hubungi HR.', 'error');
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

/**
 * Aturan kasbon (Worker kasbon-aturan.js, pemilik 31 Okt 2026): plafon % gaji satu periode bayar,
 * kasbon lama wajib lunas dulu, Admin boleh melewati dengan alasan. Status dibaca dari
 * GET /hr/loans/plafon saat karyawan dipilih; Worker tetap menegakkannya saat menyimpan.
 */
let _hrLoanAturan = null;

const HR_LOAN_CARA = [
  { val: 'lunas', label: 'Lunas di gajian berikutnya' },
  { val: 'cicil', label: 'Dicicil per gajian — kalau karyawan minta' },
];

function hrLoanCicilHint(siklus) {
  if (siklus === 'weekly') return 'Karyawan mingguan: dipotong segini tiap minggu.';
  if (siklus === 'monthly') return 'Dipotong segini tiap gajian bulanan.';
  return 'Per minggu untuk karyawan mingguan, per bulan untuk karyawan bulanan.';
}

function hrLoanPotongFields(prefix, cara = 'lunas', nominal = '', siklus = null, catatan = '') {
  return `
      <div class="hr-form-row">
        <label class="lbl">Dipotong dari gaji</label>
        ${hrCsel(`${prefix}-cara`, HR_LOAN_CARA, cara, '', 'onHrLoanCaraPick')}
        <div class="hr-hint">Potongan tetap dibatasi persen gaji per pembayaran; sisa yang tidak muat dipotong di gajian berikutnya.</div>
      </div>
      <div class="hr-form-row" id="${prefix}-cicil-row"${cara === 'cicil' ? '' : ' hidden'}>
        <label class="lbl">Potongan per Gajian (Rp)</label>
        <input type="number" id="${prefix}-cicil" class="inp" min="1" step="1" inputmode="numeric" placeholder="100000" value="${esc(String(nominal ?? ''))}">
        <div class="hr-hint" id="${prefix}-cicil-hint">${esc(hrLoanCicilHint(siklus))}</div>
        ${catatan ? `<div class="hr-hint">${esc(catatan)}</div>` : ''}
      </div>`;
}

function onHrLoanCaraPick(el) {
  const id = el.closest('.csel')?.querySelector('input[type=hidden]')?.id || '';
  const row = document.getElementById(id.replace(/-cara$/, '-cicil-row'));
  if (row) row.hidden = el.dataset.val !== 'cicil';
}

/** Pelanggaran untuk nominal yang sedang diketik (status server + plafon) */
function hrLoanPelanggaran(atur, total) {
  if (!atur) return [];
  const out = (atur.pelanggaran || []).filter(p => p.kode !== 'plafon').map(p => p.pesan);
  if (atur.plafon > 0 && total > atur.plafon) {
    out.push(`Melebihi plafon kasbon ${idr(atur.plafon)} (${atur.pct}% gaji ${atur.siklus === 'weekly' ? 'seminggu' : 'sebulan'})`);
  }
  return out;
}

function hrLoanRenderAturan() {
  const box = document.getElementById('hr-loan-aturan');
  if (!box) return;
  const atur = _hrLoanAturan;
  const empId = document.getElementById('hr-loan-emp')?.value || '';
  const btn = document.querySelector('#m-hr-loan button[type=submit]');
  if (!atur || atur.employee_id !== empId) {
    box.innerHTML = '';
    if (btn) btn.disabled = false;
    return;
  }
  const total = Number(document.getElementById('hr-loan-total')?.value) || 0;
  const pel = hrLoanPelanggaran(atur, total);
  const periode = atur.siklus === 'weekly' ? 'seminggu' : 'sebulan';
  const alasan = document.getElementById('hr-loan-alasan')?.value || '';
  box.innerHTML = `
    <div class="hr-quota">
      <span>Plafon kasbon (${atur.pct}% gaji ${periode})</span>
      <span class="hr-quota-num${atur.plafon > 0 ? '' : ' low'}">${atur.plafon > 0 ? idr(atur.plafon) : '—'}</span>
    </div>
    ${pel.length ? `
    <div class="hr-warn">
      <div class="hr-warn-title">Kasbon tidak bisa dicairkan</div>
      <ul class="hr-warn-list">${pel.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      ${atur.bisa_lewati ? `
      <div class="hr-form-row hr-loan-lewati">
        <label class="lbl" for="hr-loan-alasan">Alasan melewati aturan (khusus Admin)</label>
        <input type="text" id="hr-loan-alasan" class="inp" maxlength="300" placeholder="Mis. biaya rumah sakit" value="${esc(alasan)}">
        <div class="hr-hint">Diisi = kasbon tetap dicairkan; alasannya tercatat di riwayat HR.</div>
      </div>` : '<div class="hr-hint">Kalau darurat, minta Admin yang mencairkan.</div>'}
    </div>` : ''}`;
  if (btn) btn.disabled = pel.length > 0 && !atur.bisa_lewati;
  const cicilHint = document.getElementById('hr-loan-cicil-hint');
  if (cicilHint) cicilHint.textContent = hrLoanCicilHint(atur.siklus);
}

async function onHrLoanEmpPick(el) {
  const empId = el.dataset.val;
  _hrLoanAturan = null;
  const box = document.getElementById('hr-loan-aturan');
  if (box) box.innerHTML = '<div class="hr-note">Memeriksa plafon & kasbon berjalan…</div>';
  try {
    const res = await hrApi('GET', `/hr/loans/plafon?employee_id=${encodeURIComponent(empId)}`);
    // Pilihan bisa sudah berganti selama menunggu.
    if (res && document.getElementById('hr-loan-emp')?.value === empId) _hrLoanAturan = res;
  } catch { /* Worker tetap menegakkan aturannya saat menyimpan */ }
  hrLoanRenderAturan();
}

async function openAddLoanModal() {
  const c = hrCaps();
  if (!c.loanManage) return;
  // Kasbon untuk diri sendiri harus dicairkan pengelola lain.
  const opts = hrEmployeeOptions(e => c.admin || !(e.user_id && e.user_id === hrMe()));
  if (!opts.length) return toast('Belum ada karyawan aktif yang bisa menerima kasbon', 'error');
  const accOpts = await hrCashAccountOptions();
  if (!accOpts.length) return toast('Belum ada akun kas/bank — buat dulu di Keuangan', 'error');
  _hrLoanAturan = null;

  const html = `
    <div class="mhd">
      <div class="mtitle">Pencairan Kasbon Karyawan</div>
      ${hrCloseBtn('m-hr-loan')}
    </div>
    <form class="hr-form" data-ref="${hrNewRef()}" onsubmit="submitLoanForm(event)">
      <div class="hr-form-row">
        <label class="lbl">Karyawan Penerima</label>
        ${hrCsel('hr-loan-emp', opts, '', '— Pilih karyawan —', 'onHrLoanEmpPick')}
      </div>
      <div id="hr-loan-aturan" aria-live="polite"></div>
      <div class="hr-form-row">
        <label class="lbl">Total Kasbon (Rp)</label>
        <input type="number" id="hr-loan-total" class="inp" min="1" step="1" inputmode="numeric" placeholder="250000" required oninput="hrLoanRenderAturan()">
      </div>
      ${hrLoanPotongFields('hr-loan')}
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
      <div class="hr-hint">Kasbon baru hanya bisa dicairkan kalau kasbon sebelumnya sudah lunas. Menyimpan kasbon langsung mencatat jurnal pencairan (Dr 1-1500 Piutang Kasbon / Cr akun yang dipilih). Kalau jurnal gagal, kasbon tidak tersimpan.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-loan')">Batal</button>
        <button type="submit" class="btn btn-acc">Cairkan Kasbon</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-loan', html);
  dpInitFromEl('hr-loan-date', { ph: 'Pilih tanggal' });
}

/** Cara potong dari form → body Worker ({potongan, potongan_per_gajian}) */
function hrLoanCaraBody(prefix, total) {
  const cara = document.getElementById(`${prefix}-cara`)?.value === 'cicil' ? 'cicil' : 'lunas';
  if (cara === 'lunas') return { potongan: 'lunas' };
  const nominal = Number(document.getElementById(`${prefix}-cicil`)?.value);
  if (!(nominal > 0)) throw hrFail('Isi potongan per gajian yang disepakati');
  if (nominal > total) throw hrFail('Potongan per gajian tidak boleh melebihi total kasbon');
  return { potongan: 'cicil', potongan_per_gajian: Math.round(nominal) };
}

async function submitLoanForm(ev) {
  ev.preventDefault();
  await hrRun('loan:new', hrSubmitBtn(ev), async () => {
    const g = (id) => (document.getElementById(id)?.value ?? '').trim();
    const employeeId = g('hr-loan-emp');
    const accountId = g('hr-loan-account');
    const total = Number(g('hr-loan-total'));
    const tanggal = g('hr-loan-date') || hrTodayWib();
    if (!employeeId) throw hrFail('Pilih karyawan penerima kasbon');
    if (!(total > 0)) throw hrFail('Nominal kasbon harus lebih dari nol');
    const cara = hrLoanCaraBody('hr-loan', total);
    if (!accountId) throw hrFail('Pilih akun kas/bank sumber pencairan');
    if (tanggal > hrTodayWib()) throw hrFail('Tanggal pencairan tidak boleh di masa depan');
    const atur = _hrLoanAturan?.employee_id === employeeId ? _hrLoanAturan : null;
    const pel = hrLoanPelanggaran(atur, total);
    let lewati = {};
    if (pel.length) {
      if (!atur.bisa_lewati) throw hrFail(pel[0]);
      const alasan = g('hr-loan-alasan');
      if (alasan.length < 5) throw hrFail('Tulis alasan melewati aturan kasbon (minimal 5 huruf)');
      lewati = { lewati_aturan: true, alasan_lewati: alasan };
    }
    const res = await hrApi('POST', '/hr/loans', {
      employee_id: employeeId,
      total_amount: Math.round(total),
      ...cara,
      account_id: accountId,
      tanggal,
      notes: g('hr-loan-notes'),
      client_ref: ev.target?.dataset?.ref || undefined,
      ...lewati,
    });
    cModal('m-hr-loan');
    hrToastWarnings(res?.warnings, 'Kasbon dicairkan & terjurnal ke Piutang Kasbon (1-1500)');
    await loadHrData();
  });
}

// ── MODAL: TAGIHAN GANTI RUGI ─────────────────────────────────────────────
// Barang rusak dibebankan ke karyawan (pemilik 25 Nov 2026): TANPA uang keluar —
// Worker menjurnal Dr 1-1500 / Cr akun biaya yang dipilih, lalu payroll memotongnya
// seperti kasbon dan alasannya muncul di catatan slip gaji.

async function openAddGantiRugiModal() {
  const c = hrCaps();
  if (!c.loanManage) return;
  const opts = hrEmployeeOptions(e => c.admin || !(e.user_id && e.user_id === hrMe()));
  if (!opts.length) return toast('Belum ada karyawan aktif', 'error');
  let akun = [];
  try { akun = await hrApi('GET', '/hr/loans/akun-ganti-rugi') || []; } catch (e) { return toast(e.message || 'Gagal memuat daftar akun', 'error'); }
  const akunOpts = akun.map(a => ({ val: a.kode, label: `${a.kode} ${a.nama}` }));

  const html = `
    <div class="mhd">
      <div class="mtitle">Tagihan Ganti Rugi ke Karyawan</div>
      ${hrCloseBtn('m-hr-gr')}
    </div>
    <form class="hr-form" data-ref="${hrNewRef()}" onsubmit="submitGantiRugiForm(event)">
      <div class="hr-form-row">
        <label class="lbl">Karyawan yang Ditagih</label>
        ${hrCsel('hr-gr-emp', opts, '', '— Pilih karyawan —')}
      </div>
      <div class="hr-form-row">
        <label class="lbl">Nominal Ganti Rugi (Rp)</label>
        <input type="number" id="hr-gr-total" class="inp" min="1" step="1" inputmode="numeric" placeholder="178500" required>
      </div>
      ${hrLoanPotongFields('hr-gr')}
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Biaya yang Dikurangi</label>
          ${hrCsel('hr-gr-coa', akunOpts, '', '— Pilih akun biaya —')}
        </div>
        <div>
          <label class="lbl">Tanggal</label>
          ${hrDpHtml('hr-gr-date', hrTodayWib(), 'Pilih tanggal')}
        </div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Alasan (wajib)</label>
        <input type="text" id="hr-gr-notes" class="inp" maxlength="500" placeholder="Mis. sticker rusak, order INV-…" required>
        <div class="hr-hint">Muncul di catatan slip gaji saat dipotong.</div>
      </div>
      <div class="hr-hint">Tidak ada uang keluar. Jurnalnya Dr 1-1500 Piutang Karyawan / Cr akun biaya yang dipilih — biaya barang yang rusak berkurang sebesar tagihan ini. Pilih akun tempat biaya barang itu dulu dicatat (mis. sticker dari vendor cetak = 5-2004 Biaya Jasa Vendor). Tidak dibatasi plafon kasbon dan tidak menghalangi kasbon baru; batas potongan per gajian tetap berlaku.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-gr')">Batal</button>
        <button type="submit" class="btn btn-acc">Simpan Tagihan</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-gr', html);
  dpInitFromEl('hr-gr-date', { ph: 'Pilih tanggal' });
}

async function submitGantiRugiForm(ev) {
  ev.preventDefault();
  await hrRun('loan:gr', hrSubmitBtn(ev), async () => {
    const g = (id) => (document.getElementById(id)?.value ?? '').trim();
    const employeeId = g('hr-gr-emp');
    const total = Number(g('hr-gr-total'));
    const coa = g('hr-gr-coa');
    const tanggal = g('hr-gr-date') || hrTodayWib();
    const notes = g('hr-gr-notes');
    if (!employeeId) throw hrFail('Pilih karyawan yang ditagih');
    if (!(total > 0)) throw hrFail('Nominal ganti rugi harus lebih dari nol');
    const cara = hrLoanCaraBody('hr-gr', total);
    if (!coa) throw hrFail('Pilih akun biaya yang dikurangi');
    if (notes.length < 5) throw hrFail('Tulis alasan tagihan (minimal 5 huruf)');
    if (tanggal > hrTodayWib()) throw hrFail('Tanggal tidak boleh di masa depan');
    const res = await hrApi('POST', '/hr/loans', {
      jenis: 'ganti_rugi',
      employee_id: employeeId,
      total_amount: Math.round(total),
      ...cara,
      coa_kode: coa,
      tanggal,
      notes,
      client_ref: ev.target?.dataset?.ref || undefined,
    });
    cModal('m-hr-gr');
    hrToastWarnings(res?.warnings, 'Tagihan ganti rugi tercatat — dipotong di payroll berikutnya');
    await loadHrData();
  });
}

function openLoanEditModal(id) {
  const l = _hrLoans.find(x => x.id === id);
  if (!l) return;
  const emp = _hrEmployees.find(e => e.id === l.employee_id);
  const siklus = emp?.pay_cycle === 'weekly' ? 'weekly' : 'monthly';
  const custom = Number(l.potongan_per_gajian) || 0;
  const lunas = !custom && Number(l.monthly_deduction) >= Number(l.total_amount);
  // Kasbon lama bercicilan bulanan: ditampilkan sebagai "dicicil" dengan nominalnya.
  const catatan = !custom && !lunas
    ? `Sekarang ${idr(l.monthly_deduction)} per bulan${siklus === 'weekly' ? ' (dibagi per minggu)' : ''} — disimpan ulang = nominal ini per gajian.`
    : '';
  const html = `
    <div class="mhd">
      <div class="mtitle">Ubah Potongan Kasbon</div>
      ${hrCloseBtn('m-hr-loan-edit')}
    </div>
    <form class="hr-form" onsubmit="submitLoanEdit(event,'${hrArg(id)}')">
      <div class="hr-quota">
        <span>${esc(hrRequestName(l))} · sisa</span>
        <span class="hr-quota-num">${idr(l.remaining_amount)}</span>
      </div>
      ${hrLoanPotongFields('hr-loan-edit', lunas ? 'lunas' : 'cicil', custom || (lunas ? '' : Number(l.monthly_deduction) || ''), siklus, catatan)}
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
    const cara = hrLoanCaraBody('hr-loan-edit', Number(l?.total_amount) || Infinity);
    await hrApi('PUT', `/hr/loans/${encodeURIComponent(id)}`, {
      ...cara,
      notes: document.getElementById('hr-loan-edit-notes').value.trim(),
    });
    cModal('m-hr-loan-edit');
    toast('Potongan kasbon diperbarui', 'success');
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
    <form class="hr-form" data-ref="${hrNewRef()}" onsubmit="submitLoanRepay(event,'${hrArg(id)}')">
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
    const disbursed = l?.journal_entries?.tanggal ? String(l.journal_entries.tanggal).slice(0, 10) : '';
    if (disbursed && tanggal < disbursed) throw hrFail(`Tanggal pelunasan tidak boleh sebelum tanggal pencairan (${hrDate(disbursed)})`);
    const res = await hrApi('POST', `/hr/loans/${encodeURIComponent(id)}/repay`, {
      amount: Math.round(amount),
      account_id: accountId,
      tanggal,
      note: document.getElementById('hr-repay-note').value.trim(),
      client_ref: ev.target?.dataset?.ref || undefined,
    });
    cModal('m-hr-loan-repay');
    toast(Number(res?.remaining_amount) > 0 ? `Pelunasan dicatat — sisa ${idr(res.remaining_amount)}` : 'Kasbon lunas', 'success');
    await loadHrData();
  });
}

function cancelLoan(id) {
  const l = _hrLoans.find(x => x.id === id);
  if (!l) return;
  const gr = hrIsGantiRugi(l);
  showConfirm(
    gr ? 'Batalkan Tagihan Ganti Rugi' : 'Batalkan Kasbon',
    gr
      ? `Tagihan ganti rugi ${hrRequestName(l)} sebesar ${idr(l.total_amount)} akan dibatalkan dan jurnalnya dibalik (bukan dihapus) — biaya barangnya kembali seperti semula.`
      : `Kasbon ${hrRequestName(l)} sebesar ${idr(l.total_amount)} akan dibatalkan dan jurnal pencairannya dibalik (bukan dihapus). Pakai hanya untuk kasbon yang salah input dan uangnya tidak jadi dicairkan.`,
    () => hrRun(`loan:${id}`, null, async () => {
      await hrApi('POST', `/hr/loans/${encodeURIComponent(id)}/cancel`, {});
      toast(gr ? 'Tagihan ganti rugi dibatalkan & jurnal dibalik' : 'Kasbon dibatalkan & jurnal dibalik', 'success');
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
function openRejectModal(kind, id, revoke = false) {
  const label = kind === 'leave' ? 'Pengajuan Cuti' : 'SPKL Lembur';
  const html = `
    <div class="mhd">
      <div class="mtitle">${revoke ? `Batalkan Persetujuan ${label}` : `Tolak ${label}`}</div>
      ${hrCloseBtn('m-hr-reject')}
    </div>
    <form class="hr-form" onsubmit="submitReject(event,'${kind === 'leave' ? 'leave' : 'overtime'}','${hrArg(id)}')">
      <div class="hr-form-row">
        <label class="lbl">Alasan</label>
        <textarea id="hr-reject-note" class="inp" rows="3" maxlength="500"
          placeholder="Contoh: bentrok dengan deadline order INV-..., ajukan ulang minggu depan" required></textarea>
        <div class="hr-hint">Alasan ini ditampilkan ke karyawan pada daftar pengajuannya.${revoke && kind === 'leave' ? ' Kuota cuti tahunan dikembalikan otomatis.' : ''}${revoke ? ' Tidak bisa dilakukan kalau periodenya sudah dibayar.' : ''}</div>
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
  await hrRun(`${kind === 'leave' ? 'leave' : 'ot'}:${id}`, hrSubmitBtn(ev), async () => {
    const note = document.getElementById('hr-reject-note').value.trim();
    if (!note) throw hrFail('Alasan wajib diisi');
    const path = kind === 'leave' ? `/hr/leaves/${encodeURIComponent(id)}` : `/hr/overtime/${encodeURIComponent(id)}`;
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
  openAddLoanModal, submitLoanForm, openAddGantiRugiModal, submitGantiRugiForm, openLoanEditModal, submitLoanEdit,
  onHrLoanEmpPick, onHrLoanCaraPick, hrLoanRenderAturan,
  openLoanRepayModal, submitLoanRepay, cancelLoan,
  openPayrollCalcModal, lihatSimulasiPayroll, hrPayKetik, hrPayKetikRapi, setPayrollQuickRange, onPayrollCycleChange, submitPayrollCalc,
  recalcPayroll, finalizePayroll, openPayPayrollModal, submitPayPayroll, hrPayPilihBerubah, hrPayPilihSemua,
  unpayPayroll, deletePayroll, openPayrollSettingsModal, submitPayrollSettings, printHrSlip,
  approveLeave, approveOvertime, openRejectModal, submitReject,
  openGajiManualLink, submitGajiManualLink, unlinkGajiManual,
});
