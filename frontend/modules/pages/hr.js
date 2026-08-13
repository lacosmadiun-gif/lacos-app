// ── MODUL HR & PAYROLL (SDM) ──

let _hrEmployees = [];
let _hrLeaves = [];
let _hrOvertimes = [];
let _hrLoans = [];
let _hrPayrolls = [];
let _hrActiveTab = 'employees';

async function initHr() {
  const container = document.getElementById('page-hr');
  if (!container) return;

  renderHrSkeleton(container);
  await loadHrData();
  renderHrContent(container);
}

function renderHrSkeleton(container) {
  container.innerHTML = `
    <div class="pg-hd">
      <div>
        <h1 class="pg-title">HR & Pengelolaan SDM</h1>
        <div class="pg-sub">Manajemen data karyawan, absensi, cuti, lembur SPKL, kasbon, dan slip gaji</div>
      </div>
    </div>
    <div class="hr-tabs-bar">
      <button class="hr-tab-btn ${activeClass('employees')}" onclick="switchHrTab('employees')">Data Karyawan</button>
      <button class="hr-tab-btn ${activeClass('payroll')}" onclick="switchHrTab('payroll')">Payroll & Gaji</button>
      <button class="hr-tab-btn ${activeClass('leaves')}" onclick="switchHrTab('leaves')">Cuti & Izin</button>
      <button class="hr-tab-btn ${activeClass('overtime')}" onclick="switchHrTab('overtime')">SPKL Lembur</button>
      <button class="hr-tab-btn ${activeClass('loans')}" onclick="switchHrTab('loans')">Kasbon</button>
    </div>
    <div class="card" style="padding:24px;text-align:center;color:var(--text3)">Memuat data HR...</div>
  `;
}

function activeClass(tab) {
  return _hrActiveTab === tab ? 'on' : '';
}

function switchHrTab(tab) {
  _hrActiveTab = tab;
  const container = document.getElementById('page-hr');
  if (container) renderHrContent(container);
}

async function loadHrData() {
  try {
    const [rEmp, rLev, rOt, rLoa, rPay] = await Promise.all([
      api('GET', '/hr/employees').catch(() => []),
      api('GET', '/hr/leaves').catch(() => []),
      api('GET', '/hr/overtime').catch(() => []),
      api('GET', '/hr/loans').catch(() => []),
      api('GET', '/hr/payroll').catch(() => []),
    ]);
    _hrEmployees = Array.isArray(rEmp) ? rEmp : [];
    _hrLeaves = Array.isArray(rLev) ? rLev : [];
    _hrOvertimes = Array.isArray(rOt) ? rOt : [];
    _hrLoans = Array.isArray(rLoa) ? rLoa : [];
    _hrPayrolls = Array.isArray(rPay) ? rPay : [];
  } catch (e) {
    toast('Gagal memuat data HR: ' + e.message, 'error');
  }
}

function renderHrContent(container) {
  let bodyHtml = '';

  if (_hrActiveTab === 'employees') {
    bodyHtml = renderEmployeesTab();
  } else if (_hrActiveTab === 'payroll') {
    bodyHtml = renderPayrollTab();
  } else if (_hrActiveTab === 'leaves') {
    bodyHtml = renderLeavesTab();
  } else if (_hrActiveTab === 'overtime') {
    bodyHtml = renderOvertimeTab();
  } else if (_hrActiveTab === 'loans') {
    bodyHtml = renderLoansTab();
  }

  container.innerHTML = `
    <div class="pg-hd">
      <div>
        <h1 class="pg-title">HR & Pengelolaan SDM</h1>
        <div class="pg-sub">Manajemen data karyawan, absensi, cuti, lembur SPKL, kasbon, dan slip gaji</div>
      </div>
      <div>
        ${renderTabActionBtn()}
      </div>
    </div>

    <div class="hr-tabs-bar">
      <button class="hr-tab-btn ${activeClass('employees')}" onclick="switchHrTab('employees')">Data Karyawan (${_hrEmployees.length})</button>
      <button class="hr-tab-btn ${activeClass('payroll')}" onclick="switchHrTab('payroll')">Payroll & Gaji</button>
      <button class="hr-tab-btn ${activeClass('leaves')}" onclick="switchHrTab('leaves')">Cuti & Izin (${_hrLeaves.filter(l=>l.status==='pending').length})</button>
      <button class="hr-tab-btn ${activeClass('overtime')}" onclick="switchHrTab('overtime')">SPKL Lembur (${_hrOvertimes.filter(o=>o.status==='pending').length})</button>
      <button class="hr-tab-btn ${activeClass('loans')}" onclick="switchHrTab('loans')">Kasbon (${_hrLoans.filter(l=>l.status==='active').length})</button>
    </div>

    ${bodyHtml}
  `;
}

function renderTabActionBtn() {
  if (_hrActiveTab === 'employees' && can('hr:employee_manage')) {
    return `<button class="btn btn-acc" onclick="openAddEmployeeModal()">+ Karyawan Baru</button>`;
  }
  if (_hrActiveTab === 'leaves') {
    return `<button class="btn btn-acc" onclick="openAddLeaveModal()">+ Ajukan Cuti/Izin</button>`;
  }
  if (_hrActiveTab === 'overtime') {
    return `<button class="btn btn-acc" onclick="openAddOvertimeModal()">+ Ajukan SPKL Lembur</button>`;
  }
  if (_hrActiveTab === 'loans' && can('hr:loan_manage')) {
    return `<button class="btn btn-acc" onclick="openAddLoanModal()">+ Pengajuan Kasbon</button>`;
  }
  if (_hrActiveTab === 'payroll' && can('hr:payroll_process')) {
    return `<button class="btn btn-acc" onclick="calculateMonthlyPayroll()">⚡ Hitung Payroll Bulan Ini</button>`;
  }
  return '';
}

// ── TAB 1: DATA KARYAWAN ──
function renderEmployeesTab() {
  if (!_hrEmployees.length) {
    return `<div class="card" style="padding:40px;text-align:center;color:var(--text3)">Belum ada data profil karyawan. Klik tombol "+ Karyawan Baru" untuk menambah data.</div>`;
  }
  const rows = _hrEmployees.map(e => `
    <tr>
      <td>
        <div style="font-weight:600;color:var(--text1)">${esc(e.app_users?.nama || 'Karyawan')}</div>
        <div style="font-size:11px;color:var(--text3)">NIK: ${esc(e.nik || '—')}</div>
      </td>
      <td><span class="badge ${e.employment_status === 'permanent' ? 'ba' : 'bs'}">${esc(e.employment_status || 'contract')}</span></td>
      <td>${esc(e.bank_name || '—')} ${esc(e.bank_account || '')}</td>
      <td style="text-align:right">${idr(e.basic_salary)}</td>
      <td style="text-align:right">${idr(e.allowance)}</td>
      <td style="text-align:center">${e.leave_quota || 12} Hari</td>
    </tr>
  `).join('');

  return `
    <div class="card" style="overflow-x:auto">
      <table class="tbl">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Status Kerja</th>
            <th>Rekening Bank</th>
            <th style="text-align:right">Gaji Pokok</th>
            <th style="text-align:right">Tunjangan</th>
            <th style="text-align:center">Kuota Cuti</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

// ── TAB 2: PAYROLL & GAJI ──
function renderPayrollTab() {
  if (!_hrPayrolls.length) {
    return `<div class="card" style="padding:40px;text-align:center;color:var(--text3)">Belum ada rekap periode payroll. Klik tombol "Hitung Payroll Bulan Ini" untuk memulai penggajian.</div>`;
  }
  const cards = _hrPayrolls.map(p => `
    <div class="card" style="padding:16px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <div>
          <div style="font-weight:700;font-size:16px;color:var(--text1)">Periode Payroll: Bulan ${p.period_month} / ${p.period_year}</div>
          <div style="font-size:12px;color:var(--text3)">Status: <span class="badge ${p.status==='finalized'?'ba':'bs'}">${p.status}</span></div>
        </div>
        <div style="font-size:18px;font-weight:800;color:var(--acc)">${idr(p.total_amount)}</div>
      </div>
    </div>
  `).join('');
  return `<div>${cards}</div>`;
}

// ── TAB 3: CUTI & IZIN ──
function renderLeavesTab() {
  if (!_hrLeaves.length) {
    return `<div class="card" style="padding:40px;text-align:center;color:var(--text3)">Belum ada riwayat pengajuan cuti/izin.</div>`;
  }
  const rows = _hrLeaves.map(l => `
    <tr>
      <td><strong>${esc(l.app_users?.nama || 'Karyawan')}</strong></td>
      <td><span class="badge ba">${esc(l.leave_type)}</span></td>
      <td>${esc(l.start_date)} s/d ${esc(l.end_date)} (${l.duration_days} hari)</td>
      <td>${esc(l.reason || '—')}</td>
      <td><span class="badge ${l.status==='approved'?'ba':l.status==='rejected'?'bl':'bs'}">${l.status}</span></td>
      <td style="text-align:right">
        ${l.status==='pending' && can('hr:leave_manage') ? `
          <button class="btn btn-sm btn-acc" onclick="approveLeave('${l.id}', 'approved')">Approve</button>
          <button class="btn btn-sm btn-ghost" onclick="approveLeave('${l.id}', 'rejected')">Reject</button>
        ` : ''}
      </td>
    </tr>
  `).join('');

  return `
    <div class="card" style="overflow-x:auto">
      <table class="tbl">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Tipe Cuti</th>
            <th>Tanggal</th>
            <th>Alasan</th>
            <th>Status</th>
            <th style="text-align:right">Aksi</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

// ── TAB 4: SPKL LEMBUR ──
function renderOvertimeTab() {
  if (!_hrOvertimes.length) {
    return `<div class="card" style="padding:40px;text-align:center;color:var(--text3)">Belum ada riwayat pengajuan lembur SPKL.</div>`;
  }
  const rows = _hrOvertimes.map(o => `
    <tr>
      <td><strong>${esc(o.app_users?.nama || 'Karyawan')}</strong></td>
      <td>${esc(o.orders?.nomor_order || 'Umum')}</td>
      <td>${esc(o.date)}</td>
      <td>${o.duration_hours} Jam</td>
      <td>${esc(o.reason || '—')}</td>
      <td><span class="badge ${o.status==='approved'?'ba':o.status==='rejected'?'bl':'bs'}">${o.status}</span></td>
      <td style="text-align:right">
        ${o.status==='pending' && can('hr:overtime_manage') ? `
          <button class="btn btn-sm btn-acc" onclick="approveOvertime('${o.id}', 'approved')">Approve</button>
          <button class="btn btn-sm btn-ghost" onclick="approveOvertime('${o.id}', 'rejected')">Reject</button>
        ` : ''}
      </td>
    </tr>
  `).join('');

  return `
    <div class="card" style="overflow-x:auto">
      <table class="tbl">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>SPK / Order</th>
            <th>Tanggal</th>
            <th>Durasi</th>
            <th>Alasan</th>
            <th>Status</th>
            <th style="text-align:right">Aksi</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

// ── TAB 5: KASBON ──
function renderLoansTab() {
  if (!_hrLoans.length) {
    return `<div class="card" style="padding:40px;text-align:center;color:var(--text3)">Belum ada data kasbon karyawan.</div>`;
  }
  const rows = _hrLoans.map(l => `
    <tr>
      <td><strong>${esc(l.app_users?.nama || 'Karyawan')}</strong></td>
      <td style="text-align:right">${idr(l.total_amount)}</td>
      <td style="text-align:right">${idr(l.monthly_deduction)} / bln</td>
      <td style="text-align:right;font-weight:700;color:var(--danger)">${idr(l.remaining_amount)}</td>
      <td><span class="badge ${l.status==='paid_off'?'ba':'bs'}">${l.status}</span></td>
    </tr>
  `).join('');

  return `
    <div class="card" style="overflow-x:auto">
      <table class="tbl">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th style="text-align:right">Total Kasbon</th>
            <th style="text-align:right">Potongan / Bln</th>
            <th style="text-align:right">Sisa Pinjaman</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

// Expose globals
window.initHr = initHr;
window.switchHrTab = switchHrTab;
