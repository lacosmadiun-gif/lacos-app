// ── MODUL HR & PAYROLL (SDM) ──

let _hrEmployees = [];
let _hrLeaves = [];
let _hrOvertimes = [];
let _hrLoans = [];
let _hrPayrolls = [];
let _hrUsers = [];
let _hrActiveTab = 'employees';

// Filter berlaku per tab dan di-reset saat berpindah — membawa kata kunci
// "budi" dari tab Karyawan ke tab Kasbon hampir selalu bukan yang dimaksud.
let _hrSearch = '';
let _hrStatusFilter = 'all';
let _hrOpenPayroll = null;

// ── KAMUS LABEL ───────────────────────────────────────────────────────────
// Nilai enum disimpan dalam bahasa Inggris di DB; yang dilihat pengguna tidak.

const HR_LEAVE_TYPE = {
  annual:     'Cuti Tahunan',
  sick:       'Sakit',
  permission: 'Izin',
  unpaid:     'Tanpa Gaji',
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
  draft:     'Draft',
  finalized: 'Menunggu Pembayaran',
  paid:      'Sudah Dibayar',
  active:    'Aktif',
  paid_off:  'Lunas',
};

function hrLabel(map, key, fallback) {
  return map[key] || fallback || key || '—';
}

/** '2026-08-25' → '25 Agu 2026'. String kosong tetap em dash. */
function hrDate(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const [y, m, d] = s.split('-');
  const bulan = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  const mi = Number(m) - 1;
  if (!y || Number.isNaN(mi) || !bulan[mi]) return s;
  return `${Number(d)} ${bulan[mi]} ${y}`;
}

function hrMe() {
  return (typeof _currentUserId !== 'undefined' && _currentUserId) ? _currentUserId : '';
}

function hrCloseBtn(modalId) {
  return `<button class="btn-icon" type="button" onclick="cModal('${modalId}')" title="Tutup">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
  </button>`;
}

// ── BOOT ──────────────────────────────────────────────────────────────────

async function initHr() {
  const container = document.getElementById('page-hr');
  if (!container) return;

  renderHrLayout(container);
  await loadHrData();
  renderHrKPIs();
  renderHrActiveContent();
}

function renderHrLayout(container) {
  container.innerHTML = `
    <div class="ph stagger">
      <div>
        <div class="ptitle">HR & SDM</div>
        <div class="psub">Manajemen data karyawan, slip gaji, cuti, SPKL lembur, dan kasbon</div>
      </div>
      <div class="u-flex u-g8 u-ac u-wrap" id="hr-action-area">
        <button class="btn btn-ghost" onclick="initHr()">
          ${hrIcon('refresh')}
          Refresh
        </button>
        <div id="hr-tab-actions"></div>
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

function renderHrKPIs() {
  const el = document.getElementById('hr-kpis');
  if (!el) return;

  const nTotal = _hrEmployees.length;
  const nTetap = _hrEmployees.filter(e => (e.employment_status || 'permanent') === 'permanent').length;
  const nKontrak = _hrEmployees.filter(e => e.employment_status === 'contract').length;
  const nLain = nTotal - nTetap - nKontrak;

  // Latest or finalized payroll
  const latestPay = _hrPayrolls[0] || null;
  const payNominal = latestPay ? Number(latestPay.total_amount) || 0 : 0;
  const payLabel = latestPay
    ? `${latestPay.status === 'paid' ? 'Sudah cair' : 'Siap bayar'} · ${hrDate(latestPay.period_end || latestPay.created_at)}`
    : 'Belum ada payroll';

  // Pending actions
  const pLeaves = _hrLeaves.filter(l => l.status === 'pending').length;
  const pOt = _hrOvertimes.filter(o => o.status === 'pending').length;
  const pTotal = pLeaves + pOt;

  // Loans summary
  const actLoans = _hrLoans.filter(l => l.status === 'active');
  const sisaLoan = actLoans.reduce((s, l) => s + (Number(l.remaining_amount) || 0), 0);

  const nExpiring = _hrEmployees.filter(isContractExpiring).length;

  el.innerHTML = `
    <div class="hr-kpi-grid">
      <div class="hr-kpi-tile">
        <div class="hr-kpi-lbl">
          <span>Karyawan Aktif</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="u-text3"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        </div>
        <div class="hr-kpi-val">${nTotal} <span class="u-t13 u-fw400 u-text3">orang</span></div>
        <div class="hr-kpi-sub">
          <span>${nTetap} Tetap</span> · <span>${nKontrak} Kontrak</span>
          ${nExpiring > 0 ? ` · <span class="u-danger u-fw700">${nExpiring} Kritis</span>` : ''}
          ${nLain > 0 && nExpiring === 0 ? ` · <span>${nLain} Lain</span>` : ''}
        </div>
      </div>

      <div class="hr-kpi-tile">
        <div class="hr-kpi-lbl">
          <span>Payroll Terakhir</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="u-text3"><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
        </div>
        <div class="hr-kpi-val acc">${idr(payNominal)}</div>
        <div class="hr-kpi-sub"><span>${esc(payLabel)}</span></div>
      </div>

      <div class="hr-kpi-tile">
        <div class="hr-kpi-lbl">
          <span>Persetujuan Tertunda</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="u-text3"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </div>
        <div class="hr-kpi-val ${pTotal > 0 ? 'warn' : 'ok'}">${pTotal} <span class="u-t13 u-fw400 u-text3">pengajuan</span></div>
        <div class="hr-kpi-sub"><span>${pLeaves} Cuti</span> · <span>${pOt} SPKL Lembur</span></div>
      </div>

      <div class="hr-kpi-tile">
        <div class="hr-kpi-lbl">
          <span>Sisa Piutang Kasbon</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="u-text3"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>
        </div>
        <div class="hr-kpi-val">${idr(sisaLoan)}</div>
        <div class="hr-kpi-sub"><span>${actLoans.length} Karyawan Kasbon Aktif</span></div>
      </div>
    </div>
  `;
}

function hrIcon(name) {
  const p = {
    refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
    plus:    '<path d="M12 5v14"/><path d="M5 12h14"/>',
    money:   '<path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  }[name] || '';
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${p}</svg>`;
}

/** Jumlah item yang menunggu tindakan — dipakai untuk badge di tab */
function hrPendingCount(tab) {
  if (tab === 'leaves')   return _hrLeaves.filter(l => l.status === 'pending').length;
  if (tab === 'overtime') return _hrOvertimes.filter(o => o.status === 'pending').length;
  if (tab === 'payroll')  return _hrPayrolls.filter(p => p.status === 'finalized').length;
  return 0;
}

function renderHrTabs() {
  const el = document.getElementById('hr-tabs');
  if (!el) return;
  const tabs = [
    ['employees', 'Karyawan'],
    ['payroll',   'Payroll & Gaji'],
    ['leaves',    'Cuti & Izin'],
    ['overtime',  'SPKL Lembur'],
    ['loans',     'Kasbon'],
  ];
  el.className = 'u-flex u-ac';
  el.innerHTML = tabs.map(([id, label]) => {
    const n = hrPendingCount(id);
    const badge = n > 0 ? `<span class="hr-tab-badge">${n}</span>` : '';
    return `<button class="ord-tab ${_hrActiveTab === id ? 'on' : ''}" data-tab="${id}"
      onclick="switchHrTab('${id}')">${label}${badge}</button>`;
  }).join('');
}

function switchHrTab(tab) {
  _hrActiveTab = tab;
  _hrSearch = '';
  _hrStatusFilter = 'all';
  _hrOpenPayroll = null;
  renderHrTabs();
  renderHrActiveContent();
}

async function loadHrData() {
  try {
    const [rEmp, rLev, rOt, rLoa, rPay, rUsers] = await Promise.all([
      api('GET', '/hr/employees').catch(() => []),
      api('GET', '/hr/leaves').catch(() => []),
      api('GET', '/hr/overtime').catch(() => []),
      api('GET', '/hr/loans').catch(() => []),
      api('GET', '/hr/payroll').catch(() => []),
      api('GET', '/users').catch(() => []),
    ]);
    _hrEmployees = Array.isArray(rEmp) ? rEmp : [];
    _hrLeaves    = Array.isArray(rLev) ? rLev : [];
    _hrOvertimes = Array.isArray(rOt)  ? rOt  : [];
    _hrLoans     = Array.isArray(rLoa) ? rLoa : [];
    _hrPayrolls  = Array.isArray(rPay) ? rPay : [];
    _hrUsers     = Array.isArray(rUsers) ? rUsers : (typeof USERS !== 'undefined' ? USERS : []);
  } catch (e) {
    toast('Gagal memuat data HR: ' + e.message, 'error');
  }
  renderHrTabs();
  renderHrKPIs();
  renderHrActiveContent();
}

// ── KERANGKA ISI TAB ──────────────────────────────────────────────────────
// Toolbar dirender sekali per tab dan daftar dirender ke #hr-list. Kalau
// keduanya ikut ditimpa tiap ketikan, kotak pencarian kehilangan fokus di
// karakter pertama.

function isContractExpiring(emp) {
  if (!emp.contract_end_date) return false;
  const end = new Date(String(emp.contract_end_date).slice(0, 10) + 'T12:00:00');
  const days = Math.round((end - new Date()) / 86400000);
  return days <= 30;
}

const HR_FILTERS = {
  leaves:   [['all','Semua'], ['pending','Menunggu'], ['approved','Disetujui'], ['rejected','Ditolak']],
  overtime: [['all','Semua'], ['pending','Menunggu'], ['approved','Disetujui'], ['rejected','Ditolak']],
  loans:    [['all','Semua'], ['active','Aktif'],     ['paid_off','Lunas']],
  payroll:  [['all','Semua'], ['finalized','Menunggu Pembayaran'], ['paid','Sudah Dibayar']],
  employees:[['all','Semua'], ['permanent','Tetap'],  ['contract','Kontrak'], ['expiring','Kontrak Kritis'], ['freelance','Freelance']],
};

const HR_SEARCH_PLACEHOLDER = {
  employees: 'Cari nama atau NIK...',
  payroll:   'Cari periode...',
  leaves:    'Cari nama karyawan...',
  overtime:  'Cari nama atau nomor order...',
  loans:     'Cari nama karyawan...',
};

function renderHrActiveContent() {
  const body = document.getElementById('hr-body');
  const actionArea = document.getElementById('hr-tab-actions');
  if (!body) return;

  if (actionArea) actionArea.innerHTML = renderHrTabActionBtn();

  // Chip filter memakai .keu-fchip — pola yang sama dipakai Keuangan & Blog.
  // Angkanya ikut di dalam chip (.bl-fchip-n), bukan baris terpisah, supaya
  // "ada berapa yang menunggu" terbaca tanpa mengganti filter dulu.
  const chips = (HR_FILTERS[_hrActiveTab] || []).map(([val, label]) => {
    const n = hrFilterCount(val);
    return `<button class="keu-fchip ${_hrStatusFilter === val ? 'on' : ''}"
      onclick="setHrStatusFilter('${val}')">${label}<span class="bl-fchip-n">${n}</span></button>`;
  }).join('');

  body.innerHTML = `
    <div class="hr-toolbar">
      <input type="search" id="hr-search-inp" class="inp"
        placeholder="${HR_SEARCH_PLACEHOLDER[_hrActiveTab] || 'Cari...'}"
        value="${esc(_hrSearch)}" oninput="setHrSearch(this.value)">
      <div class="hr-chips">${chips}</div>
    </div>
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

function renderHrList() {
  const list = document.getElementById('hr-list');
  if (!list) return;
  if (_hrActiveTab === 'employees') return renderEmployeesTable(list);
  if (_hrActiveTab === 'payroll')   return renderPayrollCards(list);
  if (_hrActiveTab === 'leaves')    return renderLeavesTable(list);
  if (_hrActiveTab === 'overtime')  return renderOvertimeTable(list);
  if (_hrActiveTab === 'loans')     return renderLoansTable(list);
}

/** Data mentah per tab — dipakai chip filter untuk menghitung isinya */
function hrTabRows() {
  return {
    employees: _hrEmployees, payroll: _hrPayrolls,
    leaves: _hrLeaves, overtime: _hrOvertimes, loans: _hrLoans,
  }[_hrActiveTab] || [];
}

function hrRowStatus(row) {
  return _hrActiveTab === 'employees' ? row.employment_status : row.status;
}

function hrFilterCount(val) {
  const rows = hrTabRows();
  if (val === 'all') return rows.length;
  if (_hrActiveTab === 'employees' && val === 'expiring') {
    return rows.filter(isContractExpiring).length;
  }
  return rows.filter(r => hrRowStatus(r) === val).length;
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

function renderHrTabActionBtn() {
  if (_hrActiveTab === 'employees' && can('hr:employee_manage')) {
    return `<button class="btn btn-acc" onclick="openEmployeeModal()">${hrIcon('plus')} Karyawan Baru</button>`;
  }
  if (_hrActiveTab === 'leaves') {
    return `<button class="btn btn-acc" onclick="openAddLeaveModal()">${hrIcon('plus')} Ajukan Cuti / Izin</button>`;
  }
  if (_hrActiveTab === 'overtime') {
    return `<button class="btn btn-acc" onclick="openAddOvertimeModal()">${hrIcon('plus')} Ajukan SPKL Lembur</button>`;
  }
  if (_hrActiveTab === 'loans' && can('hr:loan_manage')) {
    return `<button class="btn btn-acc" onclick="openAddLoanModal()">${hrIcon('plus')} Pengajuan Kasbon</button>`;
  }
  if (_hrActiveTab === 'payroll' && can('hr:payroll_process')) {
    return `<button class="btn btn-acc" onclick="openPayrollCalcModal()">${hrIcon('money')} Hitung Payroll</button>`;
  }
  return '';
}

function hrStatusBadge(status) {
  let color = 'var(--text3)';
  let bg = 'var(--bg2)';
  // Badge ini dipakai untuk dua jenis enum — status pengajuan/payroll dan
  // status kepegawaian — jadi labelnya dicari di kedua kamus.
  const label = HR_STATUS[status] || HR_EMPLOYMENT[status] || status || '—';

  if (['permanent', 'approved', 'paid', 'paid_off'].includes(status)) {
    color = 'var(--success)'; bg = 'var(--success-soft)';
  } else if (['contract', 'pending', 'active', 'draft', 'finalized'].includes(status)) {
    color = 'var(--accent2)'; bg = 'var(--accent2-soft)';
  } else if (status === 'rejected') {
    color = 'var(--danger)'; bg = 'var(--danger-soft)';
  }
  return `<span class="badge" style="color:${color};background:${bg};border:1px solid ${color}33">${esc(label)}</span>`;
}

// ── TAB 1: DATA KARYAWAN ──────────────────────────────────────────────────

/** Kontrak yang berakhir dalam 30 hari ke depan (atau sudah lewat) */
function hrContractAlert(emp) {
  if (!emp.contract_end_date) return '';
  const end = new Date(String(emp.contract_end_date).slice(0, 10) + 'T12:00:00');
  const days = Math.round((end - new Date()) / 86400000);
  if (days < 0)  return `<div class="hr-contract-warn">Kontrak habis ${hrDate(emp.contract_end_date)}</div>`;
  if (days <= 30) return `<div class="hr-contract-warn">Kontrak habis ${days} hari lagi</div>`;
  return '';
}

function renderEmployeesTable(list) {
  const canManage = can('hr:employee_manage');
  const rows = _hrEmployees.filter(e => {
    const statusMatch = _hrStatusFilter === 'all'
      ? true
      : (_hrStatusFilter === 'expiring' ? isContractExpiring(e) : e.employment_status === _hrStatusFilter);
    return statusMatch && (hrMatch(e.nama) || hrMatch(e.app_users?.nama) || hrMatch(e.nik));
  });

  if (!_hrEmployees.length) {
    return hrEmpty(list, 'Belum ada data karyawan',
      'Profil karyawan menyimpan gaji, siklus bayar, dan kuota cuti — semuanya dipakai saat payroll dihitung.',
      canManage ? '<button class="btn btn-acc" onclick="openEmployeeModal()">' + hrIcon('plus') + ' Tambah Karyawan Pertama</button>' : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok',
    'Coba ubah kata kunci atau pilih filter "Semua".');

  list.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Status Kerja</th>
            <th>Rekening Bank</th>
            <th class="tdr">Gaji Pokok</th>
            <th class="tdr">Tunjangan</th>
            <th class="tdr">Sisa Cuti</th>
            ${canManage ? '<th class="tdr">Aksi</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${rows.map(e => {
            const nama = e.nama || e.app_users?.nama || 'Karyawan';
            const initials = nama.split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'K';
            const roleSub = e.app_users ? `Akun: ${esc(e.app_users.role || 'User')}` : 'Tanpa Akun User';
            return `
            <tr>
              <td class="tdn">
                <div class="hr-emp-cell">
                  <div class="hr-avatar">${initials}</div>
                  <div class="u-min0">
                    <div class="u-fw700 u-t13">${esc(nama)}</div>
                    <div class="hr-cell-sub">NIK: ${esc(e.nik || '—')} · ${roleSub}</div>
                    ${hrContractAlert(e)}
                  </div>
                </div>
              </td>
              <td>
                ${hrStatusBadge(e.employment_status)}
                <div class="hr-cell-sub">${e.pay_cycle === 'weekly' ? 'Bayar mingguan' : 'Bayar bulanan'}</div>
              </td>
              <td>
                <div class="u-fw600 u-t12">${esc(e.bank_name || '—')} ${esc(e.bank_account || '')}</div>
                ${e.join_date ? `<div class="hr-cell-sub">Bergabung ${hrDate(e.join_date)}</div>` : ''}
              </td>
              <td class="tdr u-fw600">${idr(e.basic_salary)}</td>
              <td class="tdr">${idr(e.allowance)}</td>
              <td class="tdr u-fw700">${e.leave_quota ?? 0} hari</td>
              ${canManage ? `<td class="tdr">
                <button class="btn btn-sm btn-ghost" onclick="openEmployeeModal('${e.id}')">Edit</button>
              </td>` : ''}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── TAB 2: PAYROLL & GAJI ─────────────────────────────────────────────────

function hrPayrollLabel(p) {
  const cycle = p.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan';
  const range = p.period_start && p.period_end
    ? `${hrDate(p.period_start)} – ${hrDate(p.period_end)}`
    : `Bulan ${p.period_month}/${p.period_year}`;
  return `Payroll ${cycle} · ${range}`;
}

function renderPayrollCards(list) {
  const rows = _hrPayrolls.filter(p => hrStatusOk(p.status) && hrMatch(hrPayrollLabel(p)));

  if (!_hrPayrolls.length) {
    return hrEmpty(list, 'Belum ada periode payroll',
      'Hitung dulu untuk melihat rinciannya. Beban gaji baru masuk jurnal setelah difinalisasi.',
      can('hr:payroll_process')
        ? '<button class="btn btn-acc" onclick="openPayrollCalcModal()">' + hrIcon('money') + ' Hitung Payroll Pertama</button>' : '');
  }
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok',
    'Coba ubah kata kunci atau pilih filter "Semua".');

  list.innerHTML = `
    <div class="hr-pay-list">
      ${rows.map(p => {
        const open = _hrOpenPayroll === p.id;
        const jurnal = p.je_id
          ? '<span class="hr-jurnal-ok">✓ terjurnal</span>'
          : '<span class="hr-jurnal-none">⚠ belum terjurnal</span>';
        return `
        <div class="hr-pay-card">
          <div class="hr-pay-head" onclick="toggleHrPayroll('${p.id}')">
            <div class="u-min0">
              <div class="hr-pay-title">${esc(hrPayrollLabel(p))}</div>
              <div class="hr-pay-meta">
                ${hrStatusBadge(p.status)} ${jurnal}
                ${p.paid_at ? `<span>dibayar ${hrDate(p.paid_at)}</span>` : ''}
                <span class="hr-pay-caret">${open ? '▲ Tutup Slip Gaji' : '▼ Buka Rincian Slip Gaji'}</span>
              </div>
            </div>
            <div class="hr-pay-right">
              <div class="hr-pay-amount">${idr(p.total_amount)}</div>
              ${p.status === 'finalized' && can('hr:payroll_process')
                ? `<button class="btn btn-sm btn-acc" onclick="event.stopPropagation();payPayroll('${p.id}')">Bayar Sekarang</button>`
                : ''}
            </div>
          </div>
          ${open ? `<div class="hr-pay-body">${renderPayrollSlips(p)}</div>` : ''}
        </div>`;
      }).join('')}
    </div>
  `;
}

function toggleHrPayroll(id) {
  _hrOpenPayroll = _hrOpenPayroll === id ? null : id;
  renderHrList();
}

/** Rincian per karyawan — inilah slip gajinya dalam format eksekutif 2 kolom */
function renderPayrollSlips(p) {
  const items = Array.isArray(p.payroll_items) ? p.payroll_items : [];
  if (!items.length) {
    return '<div class="hr-empty-wrap"><div class="bl-empty"><div class="bl-empty-sub">Rincian slip tidak tersedia untuk periode ini.</div></div></div>';
  }

  return items.map(it => {
    const pokok       = Number(it.basic_salary) || 0;
    const tunjangan   = Number(it.allowance) || 0;
    const lembur      = Number(it.overtime_pay) || 0;
    const insentif    = Number(it.spk_incentives) || 0;
    const potongAbsen = Number(it.attendance_deduction) || 0;
    const rewardHadir = Number(it.attendance_reward) || 0;
    const potongTelat = Number(it.late_deduction) || 0;
    const potongKasbon = Number(it.loan_deduction) || 0;

    const earnings = [
      ['Gaji Pokok', idr(pokok)],
      ['Tunjangan', idr(tunjangan)],
    ];
    if (lembur) earnings.push([`Lembur (${it.overtime_hours || 0} jam)`, idr(lembur)]);
    if (insentif) earnings.push(['Insentif SPK Produksi', idr(insentif)]);
    if (rewardHadir) earnings.push(['Reward Kehadiran', idr(rewardHadir)]);

    const deductions = [];
    if (potongAbsen) deductions.push([`Potongan Kehadiran (${it.unpaid_absent_days || 0} hari tanpa kuota, ${it.late_minutes || 0} menit telat)`, '-' + idr(potongAbsen), true]);
    if (potongKasbon) deductions.push(['Potongan Kasbon', '-' + idr(potongKasbon), true]);
    if (!deductions.length) deductions.push(['Tidak ada potongan', 'Rp 0', false]);

    const kehadiran = it.expected_workdays
      ? `Hadir ${it.present_days || 0} dari ${it.expected_workdays} hari kerja`
      : '';

    return `
      <div class="hr-slip-box">
        <div class="hr-slip-head">
          <div>
            <div class="hr-slip-name">${esc(it.nama || it.app_users?.nama || 'Karyawan')}</div>
            ${kehadiran ? `<div class="hr-cell-sub">${kehadiran}${it.leave_quota_used ? ` · kuota terpakai ${it.leave_quota_used} hari` : ''}${potongTelat ? ` · potongan telat ${idr(potongTelat)}` : ''}</div>` : ''}
          </div>
          <div class="hr-slip-net">${idr(it.net_salary)}</div>
        </div>

        <div class="hr-slip-body">
          <div class="hr-slip-col">
            <div class="hr-slip-col-title">Penghasilan (Earnings)</div>
            ${earnings.map(([lbl, val]) => `
              <div class="hr-slip-row">
                <span class="hr-slip-lbl">${esc(lbl)}</span>
                <span class="hr-slip-val">${val}</span>
              </div>
            `).join('')}
          </div>

          <div class="hr-slip-col">
            <div class="hr-slip-col-title">Potongan (Deductions)</div>
            ${deductions.map(([lbl, val, neg]) => `
              <div class="hr-slip-row">
                <span class="hr-slip-lbl">${esc(lbl)}</span>
                <span class="hr-slip-val ${neg ? 'neg' : ''}">${val}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="hr-slip-total-bar">
          <span>Take Home Pay</span>
          <span class="val">${idr(it.net_salary)}</span>
        </div>
      </div>
    `;
  }).join('');
}

// ── TAB 3: CUTI & IZIN ────────────────────────────────────────────────────

function renderLeavesTable(list) {
  const canManage = can('hr:leave_manage');
  const rows = _hrLeaves.filter(l => hrStatusOk(l.status) && hrMatch(l.employee_profiles?.nama || l.app_users?.nama));

  if (!_hrLeaves.length) return hrEmpty(list, 'Belum ada pengajuan cuti',
    'Cuti tahunan yang disetujui memotong kuota karyawan; cuti tanpa gaji memotong gajinya.',
    '<button class="btn btn-acc" onclick="openAddLeaveModal()">' + hrIcon('plus') + ' Ajukan Cuti / Izin</button>');
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok',
    'Coba ubah kata kunci atau pilih filter "Semua".');

  list.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Jenis</th>
            <th>Tanggal</th>
            <th>Alasan</th>
            <th>Status</th>
            <th class="tdr">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(l => `
            <tr>
              <td class="tdn">
                <div class="u-fw700 u-t13">${esc(l.employee_profiles?.nama || l.app_users?.nama || 'Karyawan')}</div>
              </td>
              <td><span class="badge u-accent2">${esc(hrLabel(HR_LEAVE_TYPE, l.leave_type))}</span></td>
              <td>
                <div class="u-fw600">${hrDate(l.start_date)} – ${hrDate(l.end_date)}</div>
                <div class="hr-cell-sub">${l.duration_days} hari</div>
              </td>
              <td>
                <div>${esc(l.reason || '—')}</div>
                ${l.rejection_note ? `<div class="hr-cell-sub hr-cell-neg">Ditolak: ${esc(l.rejection_note)}</div>` : ''}
              </td>
              <td>${hrStatusBadge(l.status)}</td>
              <td class="tdr">
                ${l.status === 'pending' && canManage ? `
                  <div class="hr-row-actions">
                    <button class="btn btn-sm btn-acc" onclick="approveLeave('${l.id}')">Setujui</button>
                    <button class="btn btn-sm btn-ghost" onclick="openRejectModal('leave','${l.id}')">Tolak</button>
                  </div>` : '—'}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── TAB 4: SPKL LEMBUR ────────────────────────────────────────────────────

function renderOvertimeTable(list) {
  const canManage = can('hr:overtime_manage');
  const rows = _hrOvertimes.filter(o => hrStatusOk(o.status) &&
    (hrMatch(o.employee_profiles?.nama || o.app_users?.nama) || hrMatch(o.orders?.nomor_order)));

  if (!_hrOvertimes.length) return hrEmpty(list, 'Belum ada pengajuan lembur',
    'Lembur yang disetujui otomatis menambah gaji di periode payroll yang memuat tanggalnya.',
    '<button class="btn btn-acc" onclick="openAddOvertimeModal()">' + hrIcon('plus') + ' Ajukan SPKL Lembur</button>');
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok',
    'Coba ubah kata kunci atau pilih filter "Semua".');

  list.innerHTML = `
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
            <th class="tdr">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(o => `
            <tr>
              <td class="tdn">
                <div class="u-fw700 u-t13">${esc(o.employee_profiles?.nama || o.app_users?.nama || 'Karyawan')}</div>
              </td>
              <td>
                ${o.orders?.nomor_order
                  ? `<span class="hr-order-pill"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>${esc(o.orders.nomor_order)}</span>`
                  : '<span class="badge">Operasional Umum</span>'}
              </td>
              <td><div class="u-fw600">${hrDate(o.date)}</div></td>
              <td class="tdr u-fw700">${o.duration_hours} jam</td>
              <td>
                <div>${esc(o.reason || '—')}</div>
                ${o.rejection_note ? `<div class="hr-cell-sub hr-cell-neg">Ditolak: ${esc(o.rejection_note)}</div>` : ''}
              </td>
              <td>${hrStatusBadge(o.status)}</td>
              <td class="tdr">
                ${o.status === 'pending' && canManage ? `
                  <div class="hr-row-actions">
                    <button class="btn btn-sm btn-acc" onclick="approveOvertime('${o.id}')">Setujui</button>
                    <button class="btn btn-sm btn-ghost" onclick="openRejectModal('overtime','${o.id}')">Tolak</button>
                  </div>` : '—'}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── TAB 5: KASBON ─────────────────────────────────────────────────────────

function renderLoansTable(list) {
  const rows = _hrLoans.filter(l => hrStatusOk(l.status) && hrMatch(l.employee_profiles?.nama || l.app_users?.nama));

  if (!_hrLoans.length) return hrEmpty(list, 'Belum ada kasbon',
    'Kasbon mencatat uang keluar dari kas sebagai piutang, lalu dipotong otomatis dari gaji tiap periode.',
    can('hr:loan_manage') ? '<button class="btn btn-acc" onclick="openAddLoanModal()">' + hrIcon('plus') + ' Buat Kasbon</button>' : '');
  if (!rows.length) return hrEmpty(list, 'Tidak ada yang cocok',
    'Coba ubah kata kunci atau pilih filter "Semua".');

  list.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th class="tdr">Total Kasbon</th>
            <th class="tdr">Potongan / Bln</th>
            <th>Progres Pelunasan</th>
            <th class="tdr">Sisa Pinjaman</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(l => {
            const total = Number(l.total_amount) || 0;
            const sisa  = Number(l.remaining_amount) || 0;
            const terbayar = Math.max(0, total - sisa);
            const pct = total > 0 ? Math.min(100, Math.round((terbayar / total) * 100)) : 100;
            return `
            <tr>
              <td class="tdn">
                <div class="u-fw700 u-t13">${esc(l.nama || l.employee_profiles?.nama || l.app_users?.nama || 'Karyawan')}</div>
                ${l.notes ? `<div class="hr-cell-sub">${esc(l.notes)}</div>` : ''}
              </td>
              <td class="tdr u-fw600">${idr(total)}</td>
              <td class="tdr">${idr(l.monthly_deduction)}</td>
              <td>
                <div class="hr-loan-bar-wrap">
                  <div class="hr-loan-bar-bg">
                    <div class="hr-loan-bar-fill ${pct === 100 ? 'done' : ''}" style="width:${pct}%"></div>
                  </div>
                  <div class="hr-loan-bar-txt">
                    <span>${idr(terbayar)} (${pct}%)</span>
                    <span>${pct === 100 ? 'Lunas' : `Sisa ${idr(sisa)}`}</span>
                  </div>
                </div>
              </td>
              <td class="tdr u-fw700 ${sisa > 0 ? 'hr-cell-neg' : 'hr-cell-mut'}">${idr(sisa)}</td>
              <td>${hrStatusBadge(l.status)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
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
    <div class="dp-wrap u-w100 u-db" id="${id}-wrap">
      <div class="dp-trigger u-w100" id="${id}-trigger" onclick="dpToggle('${id}')">
        <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>
        </svg>
        <span class="dp-val${isph ? ' ph' : ''}" id="${id}-label">${esc(label)}</span>
      </div>
      <input type="hidden" id="${id}" value="${esc(val)}">
    </div>`;
}

window.onHrUserPick = function(itemEl) {
  const val = itemEl.dataset.val;
  if (!val) return;
  const nameInp = document.getElementById('hr-emp-nama');
  if (nameInp && !nameInp.value.trim()) {
    const raw = (itemEl.textContent || '').split(' (')[0];
    if (raw && !raw.startsWith('—')) nameInp.value = raw.trim();
  }
};

// ── MODAL: KARYAWAN (tambah + edit) ───────────────────────────────────────

async function openEmployeeModal(empId = null) {
  const emp = empId ? _hrEmployees.find(e => e.id === empId) : null;

  if (!_hrUsers.length) {
    try {
      const uRes = await api('GET', '/users');
      if (Array.isArray(uRes)) _hrUsers = uRes;
    } catch {}
  }
  const users = _hrUsers.length ? _hrUsers : (typeof USERS !== 'undefined' ? USERS : []);

  // Satu akun hanya boleh punya satu profil — akun yang sudah terpakai disaring
  const terpakai = new Set(_hrEmployees.map(e => e.user_id).filter(Boolean));
  const pilihan = users.filter(u => !terpakai.has(u.id) || u.id === emp?.user_id);
  const userOptionsList = [
    { val: '', label: '— Tanpa Akun User (Hanya Profil Karyawan) —' },
    ...pilihan.map(u => ({
      val: u.id,
      label: `${u.nama || u.email} (${u.role || '-'})`,
    })),
  ];

  const statusOpts = [
    { val: 'permanent', label: 'Tetap' },
    { val: 'contract',  label: 'Kontrak' },
    { val: 'freelance', label: 'Freelance' },
    { val: 'intern',    label: 'Magang' },
  ];

  const cycleOpts = [
    { val: 'monthly', label: 'Bulanan — dibayar tanggal 25' },
    { val: 'weekly',  label: 'Mingguan — dibayar tiap Sabtu' },
  ];

  const val = (v) => esc(v ?? '');

  const html = `
    <div class="mhd">
      <div class="mtitle">${emp ? 'Edit Data Karyawan' : 'Tambah Data Profil Karyawan'}</div>
      ${hrCloseBtn('m-hr-emp')}
    </div>
    <form class="hr-form" onsubmit="submitEmployeeForm(event, ${emp ? `'${emp.id}'` : 'null'})">
      <div class="hr-emp-cols">
        <!-- KOLOM KIRI: IDENTITAS -->
        <div class="hr-emp-col">
          <div class="hr-section">Identitas Karyawan</div>
          <div class="hr-form-row">
            <label class="lbl">Nama Lengkap Karyawan</label>
            <input type="text" id="hr-emp-nama" class="inp" placeholder="Nama lengkap karyawan..." value="${val(emp?.nama || emp?.app_users?.nama)}" required>
          </div>
          <div class="hr-form-row">
            <label class="lbl">Akun User Karyawan (Login Aplikasi)</label>
            ${hrCsel('hr-emp-user', userOptionsList, emp?.user_id || '', '— Tanpa Akun User (Hanya Profil Karyawan) —', 'onHrUserPick')}
            <div class="hr-hint">Opsional. Tautkan jika karyawan memiliki akses login ke aplikasi.</div>
          </div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">NIK Karyawan</label>
              <input type="text" id="hr-emp-nik" class="inp" placeholder="K-2026-001" value="${val(emp?.nik)}" required>
            </div>
            <div>
              <label class="lbl">No. KTP</label>
              <input type="text" id="hr-emp-ktp" class="inp" placeholder="3515..." value="${val(emp?.ktp_no)}">
            </div>
          </div>
          <div class="hr-form-row">
            <label class="lbl">Alamat</label>
            <input type="text" id="hr-emp-address" class="inp" placeholder="Alamat domisili" value="${val(emp?.address)}">
          </div>
          <div class="hr-form-row">
            <label class="lbl">Kontak Darurat</label>
            <input type="text" id="hr-emp-emergency" class="inp" placeholder="Nama & nomor yang bisa dihubungi" value="${val(emp?.emergency_contact)}">
          </div>
        </div>

        <!-- KOLOM KANAN: KEPEGAWAIAN & GAJI -->
        <div class="hr-emp-col">
          <div class="hr-section">Kepegawaian</div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Status Kerja</label>
              ${hrCsel('hr-emp-status', statusOpts, emp?.employment_status || 'permanent')}
            </div>
            <div>
              <label class="lbl">Kuota Cuti (hari/thn)</label>
              <input type="number" id="hr-emp-quota" class="inp" min="0" value="${emp?.leave_quota ?? 12}">
            </div>
          </div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Tanggal Masuk</label>
              ${hrDpHtml('hr-emp-join', emp?.join_date, 'Pilih tgl masuk')}
            </div>
            <div>
              <label class="lbl">Kontrak Berakhir</label>
              ${hrDpHtml('hr-emp-contract-end', emp?.contract_end_date, 'Pilih akhir kontrak')}
              <div class="hr-hint">Kosongkan untuk karyawan tetap.</div>
            </div>
          </div>

          <div class="hr-section">Gaji & Pembayaran</div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Gaji Pokok (Rp/bln)</label>
              <input type="number" id="hr-emp-basic" class="inp" min="0" placeholder="0" value="${emp?.basic_salary ?? ''}" required>
            </div>
            <div>
              <label class="lbl">Tunjangan (Rp/bln)</label>
              <input type="number" id="hr-emp-allowance" class="inp" min="0" placeholder="0" value="${emp?.allowance ?? ''}">
            </div>
          </div>
          <div class="hr-form-row">
            <label class="lbl">Siklus Bayar</label>
            ${hrCsel('hr-emp-cycle', cycleOpts, emp?.pay_cycle || 'monthly')}
            <div class="hr-hint">
              Nominal di atas diisi angka BULANAN. Untuk siklus mingguan, sistem membaginya sesuai hari kerja.
            </div>
          </div>
          <div class="hr-form-grid">
            <div>
              <label class="lbl">Nama Bank</label>
              <input type="text" id="hr-emp-bank-name" class="inp" placeholder="BCA / Mandiri / BRI" value="${val(emp?.bank_name)}">
            </div>
            <div>
              <label class="lbl">No. Rekening</label>
              <input type="text" id="hr-emp-bank-acc" class="inp" placeholder="1234567890" value="${val(emp?.bank_account)}">
            </div>
          </div>
        </div>
      </div>

      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-emp')">Batal</button>
        <button type="submit" class="btn btn-acc">${emp ? 'Simpan Perubahan' : 'Simpan Data'}</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-emp', html, 'width:840px;max-width:95vw');
  dpInitFromEl('hr-emp-join', { ph: 'Pilih tgl masuk' });
  dpInitFromEl('hr-emp-contract-end', { ph: 'Pilih akhir kontrak' });
}

async function submitEmployeeForm(ev, empId) {
  ev.preventDefault();
  const g = (id) => document.getElementById(id)?.value ?? '';

  const nama = g('hr-emp-nama').trim();
  if (!nama) { toast('Nama lengkap karyawan wajib diisi', 'error'); return; }

  const payload = {
    nama,
    user_id: g('hr-emp-user') || null,
    nik: g('hr-emp-nik'),
    ktp_no: g('hr-emp-ktp'),
    address: g('hr-emp-address'),
    emergency_contact: g('hr-emp-emergency'),
    employment_status: g('hr-emp-status'),
    leave_quota: Number(g('hr-emp-quota')) || 0,
    join_date: g('hr-emp-join'),
    contract_end_date: g('hr-emp-contract-end'),
    basic_salary: Number(g('hr-emp-basic')) || 0,
    allowance: Number(g('hr-emp-allowance')) || 0,
    pay_cycle: g('hr-emp-cycle'),
    bank_name: g('hr-emp-bank-name'),
    bank_account: g('hr-emp-bank-acc'),
  };

  try {
    if (empId) {
      await api('PUT', `/hr/employees/${empId}`, payload);
      toast('Data karyawan diperbarui', 'success');
    } else {
      await api('POST', '/hr/employees', payload);
      toast('Profil karyawan berhasil disimpan', 'success');
    }
    cModal('m-hr-emp');
    initHr();
  } catch (e) {
    toast('Gagal simpan karyawan: ' + e.message, 'error');
  }
}

// ── MODAL: CUTI ───────────────────────────────────────────────────────────

function openAddLeaveModal() {
  // Kuota diambil dari profil sendiri kalau ada — mengajukan cuti tanpa tahu
  // sisa jatahnya adalah cara tercepat membuat saldo cuti jadi minus.
  const me = _hrEmployees.find(e => e.user_id === hrMe());
  const sisa = me ? (Number(me.leave_quota) || 0) : null;
  const quotaHtml = sisa === null ? '' : `
    <div class="hr-quota">
      <span>Sisa kuota cuti tahunan kamu</span>
      <span class="hr-quota-num ${sisa <= 2 ? 'low' : ''}">${sisa} hari</span>
    </div>`;

  const leaveTypeOpts = [
    { val: 'annual',     label: 'Cuti Tahunan (memotong kuota)' },
    { val: 'sick',       label: 'Izin Sakit (surat dokter)' },
    { val: 'permission', label: 'Izin Keperluan Pribadi' },
    { val: 'unpaid',     label: 'Cuti Di Luar Tanggungan (tanpa gaji)' },
  ];

  const html = `
    <div class="mhd">
      <div class="mtitle">Form Pengajuan Cuti / Izin</div>
      ${hrCloseBtn('m-hr-leave')}
    </div>
    <form class="hr-form" onsubmit="submitLeaveForm(event)">
      ${quotaHtml}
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
        <textarea id="hr-leave-reason" class="inp" rows="3" placeholder="Tuliskan keterangan..." required></textarea>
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

function hrLeaveDuration() {
  const s = document.getElementById('hr-leave-start')?.value;
  const e = document.getElementById('hr-leave-end')?.value;
  if (!s || !e) return 0;
  const d = Math.round((new Date(e + 'T12:00:00') - new Date(s + 'T12:00:00')) / 86400000) + 1;
  return d > 0 ? d : 0;
}

function onLeaveDateChange() {
  const el = document.getElementById('hr-leave-dur');
  if (!el) return;
  const d = hrLeaveDuration();
  if (!d) { el.textContent = 'Tanggal selesai tidak boleh sebelum tanggal mulai.'; return; }

  const me = _hrEmployees.find(x => x.user_id === hrMe());
  const sisa = me ? (Number(me.leave_quota) || 0) : null;
  const tipe = document.getElementById('hr-leave-type')?.value;
  const lebih = (tipe === 'annual' && sisa !== null && d > sisa)
    ? ` — melebihi sisa kuota (${sisa} hari), saldo akan minus`
    : '';
  el.textContent = `Durasi: ${d} hari${lebih}`;
}

window.onLeaveTypePick = function(itemEl) {
  setTimeout(() => onLeaveTypeChange(), 10);
};

window.onPayrollCyclePick = function(itemEl) {
  const cycle = itemEl.dataset.val;
  onPayrollCycleChange(cycle);
};

function onLeaveTypeChange() {
  const hint = document.getElementById('hr-leave-hint');
  const tipe = document.getElementById('hr-leave-type')?.value;
  if (hint) {
    hint.textContent = tipe === 'annual'
      ? 'Kuota cuti tahunan berkurang saat pengajuan disetujui.'
      : tipe === 'unpaid'
        ? 'Tidak memotong kuota, tapi hari ini dihitung sebagai potongan gaji.'
        : 'Tidak memotong kuota cuti dan tidak memotong gaji.';
  }
  onLeaveDateChange();
}

async function submitLeaveForm(ev) {
  ev.preventDefault();
  const d = hrLeaveDuration();
  if (!d) { toast('Tanggal selesai tidak boleh sebelum tanggal mulai', 'error'); return; }

  const payload = {
    leave_type: document.getElementById('hr-leave-type').value,
    start_date: document.getElementById('hr-leave-start').value,
    end_date: document.getElementById('hr-leave-end').value,
    duration_days: d,
    reason: document.getElementById('hr-leave-reason').value,
  };
  try {
    await api('POST', '/hr/leaves', payload);
    toast('Pengajuan cuti berhasil dikirim', 'success');
    cModal('m-hr-leave');
    initHr();
  } catch (e) {
    toast('Gagal pengajuan cuti: ' + e.message, 'error');
  }
}

// ── MODAL: LEMBUR ─────────────────────────────────────────────────────────

function openAddOvertimeModal() {
  const html = `
    <div class="mhd">
      <div class="mtitle">Form SPKL Lembur</div>
      ${hrCloseBtn('m-hr-ot')}
    </div>
    <form class="hr-form" onsubmit="submitOvertimeForm(event)">
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Tanggal Lembur</label>
          ${hrDpHtml('hr-ot-date', '', 'Pilih tanggal lembur')}
        </div>
        <div>
          <label class="lbl">Durasi Lembur (jam)</label>
          <input type="number" step="0.5" min="0.5" id="hr-ot-hours" class="inp" placeholder="2" required>
        </div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Alasan / Pekerjaan Lembur</label>
        <textarea id="hr-ot-reason" class="inp" rows="3" placeholder="Pengejaran deadline neonbox / cetakan..." required></textarea>
      </div>
      <div class="hr-hint">Lembur menambah gaji hanya setelah disetujui, dan ikut terhitung di periode payroll yang memuat tanggalnya.</div>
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
  const payload = {
    date: document.getElementById('hr-ot-date').value,
    duration_hours: Number(document.getElementById('hr-ot-hours').value) || 1,
    reason: document.getElementById('hr-ot-reason').value,
  };
  try {
    await api('POST', '/hr/overtime', payload);
    toast('SPKL lembur berhasil dikirim', 'success');
    cModal('m-hr-ot');
    initHr();
  } catch (e) {
    toast('Gagal simpan SPKL: ' + e.message, 'error');
  }
}

// ── MODAL: KASBON ─────────────────────────────────────────────────────────

function openAddLoanModal() {
  const empList = _hrEmployees.length ? _hrEmployees : [];
  const loanUserOpts = empList.length
    ? empList.map(e => ({ val: e.id, label: `${e.nama || e.app_users?.nama || 'Karyawan'} (NIK: ${e.nik || '-'})` }))
    : _hrUsers.map(u => ({ val: u.id, label: u.nama || u.email }));

  const accOpts = [
    { val: '', label: 'Kas Utama (Default 1-1101)' },
    ...((typeof ACCOUNTS !== 'undefined' && Array.isArray(ACCOUNTS)) ? ACCOUNTS.map(a => ({ val: a.id, label: `${a.nama} (${a.tipe || 'Kas/Bank'})` })) : []),
  ];

  const html = `
    <div class="mhd">
      <div class="mtitle">Form Pencairan Kasbon Karyawan</div>
      ${hrCloseBtn('m-hr-loan')}
    </div>
    <form class="hr-form" onsubmit="submitLoanForm(event)">
      <div class="hr-form-row">
        <label class="lbl">Karyawan Penerima Kasbon</label>
        ${hrCsel('hr-loan-user', loanUserOpts, loanUserOpts[0]?.val || '', '— Pilih Karyawan —')}
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Total Kasbon (Rp)</label>
          <input type="number" id="hr-loan-total" class="inp" min="1" placeholder="500000" required>
        </div>
        <div>
          <label class="lbl">Cicilan Per Periode (Rp)</label>
          <input type="number" id="hr-loan-deduct" class="inp" min="1" placeholder="250000" required>
        </div>
      </div>
      <div class="hr-form-row">
        <label class="lbl">Sumber Kas / Rekening Pencairan</label>
        ${hrCsel('hr-loan-account', accOpts, '', 'Kas Utama (Default 1-1101)')}
      </div>
      <div class="hr-form-row">
        <label class="lbl">Keperluan / Keterangan</label>
        <input type="text" id="hr-loan-notes" class="inp" placeholder="Pinjaman darurat...">
      </div>
      <div class="hr-hint">Menyimpan kasbon otomatis mencatat jurnal pencairan kas (Dr 1-1500 Piutang Kasbon / Cr Kas/Bank) dan memotong slip gaji saat payroll difinalisasi.</div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-loan')">Batal</button>
        <button type="submit" class="btn btn-acc">Cairkan & Simpan</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-loan', html);
}

async function submitLoanForm(ev) {
  ev.preventDefault();
  const payload = {
    employee_id: document.getElementById('hr-loan-user').value,
    total_amount: Number(document.getElementById('hr-loan-total').value) || 0,
    monthly_deduction: Number(document.getElementById('hr-loan-deduct').value) || 0,
    account_id: document.getElementById('hr-loan-account')?.value || null,
    notes: document.getElementById('hr-loan-notes').value,
  };
  try {
    const res = await api('POST', '/hr/loans', payload);
    if (res?.warnings?.length) toast(res.warnings[0], 'info');
    else toast('Kasbon dicairkan & otomatis terjurnal ke Piutang (1-1500)', 'success');
    cModal('m-hr-loan');
    initHr();
  } catch (e) {
    toast('Gagal simpan kasbon: ' + e.message, 'error');
  }
}

// ── PERSETUJUAN ───────────────────────────────────────────────────────────

async function approveLeave(id) {
  try {
    const res = await api('PUT', `/hr/leaves/${id}`, { status: 'approved' });
    if (res?.warnings?.length) toast(res.warnings[0], 'info');
    else toast('Pengajuan cuti disetujui', 'success');
    initHr();
  } catch (e) {
    toast('Gagal update cuti: ' + e.message, 'error');
  }
}

async function approveOvertime(id) {
  try {
    await api('PUT', `/hr/overtime/${id}`, { status: 'approved' });
    toast('SPKL lembur disetujui', 'success');
    initHr();
  } catch (e) {
    toast('Gagal update SPKL: ' + e.message, 'error');
  }
}

/** Penolakan selalu disertai alasan — status merah tanpa keterangan
    memaksa karyawan bertanya lisan, dan jejaknya hilang. */
function openRejectModal(kind, id) {
  const label = kind === 'leave' ? 'Pengajuan Cuti' : 'SPKL Lembur';
  const html = `
    <div class="mhd">
      <div class="mtitle">Tolak ${label}</div>
      ${hrCloseBtn('m-hr-reject')}
    </div>
    <form class="hr-form" onsubmit="submitReject(event,'${kind}','${id}')">
      <div class="hr-form-row">
        <label class="lbl">Alasan Penolakan</label>
        <textarea id="hr-reject-note" class="inp" rows="3"
          placeholder="Contoh: bentrok dengan deadline order INV-..., ajukan ulang minggu depan" required></textarea>
        <div class="hr-hint">Alasan ini ditampilkan ke karyawan pada daftar pengajuannya.</div>
      </div>
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-reject')">Batal</button>
        <button type="submit" class="btn btn-acc">Tolak Pengajuan</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-reject', html);
}

async function submitReject(ev, kind, id) {
  ev.preventDefault();
  const note = document.getElementById('hr-reject-note').value.trim();
  if (!note) { toast('Alasan penolakan wajib diisi', 'error'); return; }
  const path = kind === 'leave' ? `/hr/leaves/${id}` : `/hr/overtime/${id}`;
  try {
    await api('PUT', path, { status: 'rejected', rejection_note: note });
    toast('Pengajuan ditolak', 'success');
    cModal('m-hr-reject');
    initHr();
  } catch (e) {
    toast('Gagal menolak pengajuan: ' + e.message, 'error');
  }
}

// ── PAYROLL: HITUNG → FINALISASI → BAYAR ──────────────────────────────────

/** Sabtu terakhir yang sudah lewat — hari bayar siklus mingguan */
function _lastSaturdayRange() {
  const now = new Date();
  const end = new Date(now);
  end.setDate(now.getDate() - ((now.getDay() + 1) % 7));
  const start = new Date(end);
  start.setDate(end.getDate() - 6);
  const iso = (d) => d.toISOString().slice(0, 10);
  return { start: iso(start), end: iso(end) };
}

function openPayrollCalcModal() {
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthEnd = now.toISOString().slice(0, 10);
  const wk = _lastSaturdayRange();

  const nMonthly = _hrEmployees.filter(e => (e.pay_cycle || 'monthly') === 'monthly').length;
  const nWeekly  = _hrEmployees.filter(e => e.pay_cycle === 'weekly').length;

  const cycleOpts = [
    { val: 'monthly', label: `Bulanan — ${nMonthly} karyawan` },
    { val: 'weekly',  label: `Mingguan — ${nWeekly} karyawan` },
  ];

  const html = `
    <div class="mhd">
      <div class="mtitle">Hitung Payroll</div>
      ${hrCloseBtn('m-hr-pay-period')}
    </div>
    <form class="hr-form" onsubmit="submitPayrollCalc(event)">
      <div class="hr-form-row">
        <label class="lbl">Siklus Bayar</label>
        ${hrCsel('hr-pay-cycle', cycleOpts, 'monthly', '', 'onPayrollCyclePick')}
        <div class="hr-hint">Hanya karyawan dengan siklus bayar yang sama yang ikut terhitung.</div>
      </div>
      <div class="hr-form-grid">
        <div>
          <label class="lbl">Periode Mulai</label>
          ${hrDpHtml('hr-pay-start', monthStart, 'Pilih periode mulai')}
        </div>
        <div>
          <label class="lbl">Periode Selesai</label>
          ${hrDpHtml('hr-pay-end', monthEnd, 'Pilih periode selesai')}
        </div>
      </div>
      <input type="hidden" id="hr-pay-wk-start" value="${wk.start}">
      <input type="hidden" id="hr-pay-wk-end" value="${wk.end}">
      <input type="hidden" id="hr-pay-mo-start" value="${monthStart}">
      <input type="hidden" id="hr-pay-mo-end" value="${monthEnd}">
      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-period')">Batal</button>
        <button type="submit" class="btn btn-acc">Hitung</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-pay-period', html);
  dpInitFromEl('hr-pay-start', { ph: 'Pilih periode mulai' });
  dpInitFromEl('hr-pay-end', { ph: 'Pilih periode selesai' });
}

function onPayrollCycleChange(cycle) {
  const weekly = cycle === 'weekly';
  const s = document.getElementById(weekly ? 'hr-pay-wk-start' : 'hr-pay-mo-start')?.value;
  const e = document.getElementById(weekly ? 'hr-pay-wk-end' : 'hr-pay-mo-end')?.value;
  if (s) dpSetVal('hr-pay-start', s);
  if (e) dpSetVal('hr-pay-end', e);
}

async function submitPayrollCalc(ev) {
  ev.preventDefault();
  const period = {
    pay_cycle: document.getElementById('hr-pay-cycle').value,
    period_start: document.getElementById('hr-pay-start').value,
    period_end: document.getElementById('hr-pay-end').value,
  };
  cModal('m-hr-pay-period');
  await calculatePayroll(period);
}

async function calculatePayroll(period) {
  try {
    toast('Menghitung payroll...', 'info');
    const res = await api('POST', '/hr/payroll/calculate', period);
    if (!res || !res.items) return;

    if (!res.items.length) {
      toast('Tidak ada karyawan dengan siklus bayar tersebut', 'error');
      return;
    }

    const warnHtml = (res.warnings || []).length ? `
      <div class="hr-warn">
        <div class="hr-warn-title">Perlu diperiksa sebelum finalisasi</div>
        <ul class="hr-warn-list">${res.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
      </div>` : '';

    const html = `
      <div class="mhd">
        <div class="mtitle">Kalkulasi ${hrDate(res.period_start)} – ${hrDate(res.period_end)}</div>
        ${hrCloseBtn('m-hr-pay-calc')}
      </div>
      <div class="hr-form">
        ${warnHtml}
        <div class="hr-calc-sum">Total gaji bersih: <strong class="u-accent">${idr(res.total_amount)}</strong> untuk ${res.items.length} karyawan</div>
        <div class="hr-calc-sub">${res.expected_workdays} hari kerja · lembur ${idr(res.overtime_rate)}/jam</div>
        <div class="tw hr-scroll">
          <table>
            <thead>
              <tr>
                <th>Karyawan</th>
                <th class="tdr">Pokok</th>
                <th class="tdr">Lembur</th>
                <th class="tdr">Reward</th>
                <th class="tdr">Kehadiran</th>
                <th class="tdr">Kasbon</th>
                <th class="tdr">Bersih</th>
              </tr>
            </thead>
            <tbody>
              ${res.items.map(it => `
                <tr>
                  <td class="tdn">
                    <div>${esc(it.nama)}</div>
                    <div class="hr-cell-sub">hadir ${it.present_days}/${it.expected_workdays} hari</div>
                  </td>
                  <td class="tdr">${idr(it.basic_salary + it.allowance)}</td>
                  <td class="tdr">${it.overtime_hours
                    ? `${idr(it.overtime_pay)}<div class="hr-cell-sub">${it.overtime_hours} jam</div>` : '—'}</td>
                  <td class="tdr ${it.attendance_reward ? 'u-success' : 'hr-cell-mut'}">${it.attendance_reward ? `+${idr(it.attendance_reward)}` : '—'}</td>
                  <td class="tdr ${it.attendance_deduction ? 'hr-cell-neg' : 'hr-cell-mut'}">${it.attendance_deduction
                    ? `-${idr(it.attendance_deduction)}<div class="hr-cell-sub">${it.unpaid_absent_days || 0} hari · ${it.late_minutes || 0} menit telat</div>`
                    : `<span>—</span>${it.leave_quota_used ? `<div class="hr-cell-sub">kuota ${it.leave_quota_used} hari</div>` : ''}`}</td>
                  <td class="tdr ${it.loan_deduction ? 'hr-cell-neg' : 'hr-cell-mut'}">${it.loan_deduction
                    ? `-${idr(it.loan_deduction)}` : '—'}</td>
                  <td class="tdr u-fw700">${idr(it.net_salary)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="hr-note">
          Finalisasi mengunci rincian kehadiran, memotong kuota cuti yang terpakai, mengakui beban gaji ke jurnal (5-4001), dan memotong sisa kasbon. Kas baru keluar saat ditekan "Bayar".
        </div>
        <div class="hr-foot">
          <button class="btn btn-ghost" onclick="cModal('m-hr-pay-calc')">Batal</button>
          <button class="btn btn-acc" onclick="finalizePayroll('${res.pay_cycle}','${res.period_start}','${res.period_end}')">Finalisasi & Akui Beban</button>
        </div>
      </div>
    `;
    createOrShowModal('m-hr-pay-calc', html, 'max-width:720px');
  } catch (e) {
    toast('Gagal kalkulasi payroll: ' + e.message, 'error');
  }
}

async function finalizePayroll(pay_cycle, period_start, period_end) {
  try {
    // Angka dihitung ulang di server — payload ini hanya menentukan periodenya.
    const res = await api('POST', '/hr/payroll/finalize', { pay_cycle, period_start, period_end });
    if (res?.warnings?.length) toast(`Payroll difinalisasi dengan ${res.warnings.length} catatan`, 'info');
    else toast('Payroll difinalisasi & beban gaji terjurnal', 'success');
    cModal('m-hr-pay-calc');
    _hrActiveTab = 'payroll';
    initHr();
  } catch (e) {
    toast('Gagal finalisasi payroll: ' + e.message, 'error');
  }
}

function payPayroll(id) {
  const p = _hrPayrolls.find(x => x.id === id);
  showConfirm(
    'Bayar Payroll',
    `Kas/bank akan berkurang ${idr(p?.total_amount || 0)} dan hutang gaji dilunasi di jurnal. Aksi ini tidak dapat dibatalkan dari halaman ini.`,
    async () => {
      try {
        await api('POST', `/hr/payroll/${id}/pay`, {});
        toast('Payroll dibayar & terjurnal', 'success');
        initHr();
      } catch (e) {
        toast('Gagal bayar payroll: ' + e.message, 'error');
      }
    },
    'Bayar Sekarang',
  );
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

// Expose globals
window.initHr = initHr;
window.switchHrTab = switchHrTab;
window.setHrSearch = setHrSearch;
window.setHrStatusFilter = setHrStatusFilter;
window.toggleHrPayroll = toggleHrPayroll;
window.openEmployeeModal = openEmployeeModal;
window.submitEmployeeForm = submitEmployeeForm;
window.openAddLeaveModal = openAddLeaveModal;
window.submitLeaveForm = submitLeaveForm;
window.onLeaveDateChange = onLeaveDateChange;
window.onLeaveTypeChange = onLeaveTypeChange;
window.openAddOvertimeModal = openAddOvertimeModal;
window.submitOvertimeForm = submitOvertimeForm;
window.openAddLoanModal = openAddLoanModal;
window.submitLoanForm = submitLoanForm;
window.openPayrollCalcModal = openPayrollCalcModal;
window.onPayrollCycleChange = onPayrollCycleChange;
window.submitPayrollCalc = submitPayrollCalc;
window.calculatePayroll = calculatePayroll;
window.finalizePayroll = finalizePayroll;
window.payPayroll = payPayroll;
window.approveLeave = approveLeave;
window.approveOvertime = approveOvertime;
window.openRejectModal = openRejectModal;
window.submitReject = submitReject;
