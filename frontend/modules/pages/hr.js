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

  renderHrLayout(container);
  await loadHrData();
  renderHrActiveContent();
}

function renderHrLayout(container) {
  container.innerHTML = `
    <div class="ph stagger">
      <div>
        <div class="ptitle">HR & SDM</div>
        <div class="psub">Manajemen data karyawan, slip gaji, cuti, SPKL lembur, dan kasbon</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap" id="hr-action-area">
        <button class="btn btn-ghost" onclick="initHr()">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>
          Refresh
        </button>
        <div id="hr-tab-actions"></div>
      </div>
    </div>

    <div class="card stagger" style="margin-bottom:12px">
      <div id="hr-tabs" style="display:flex;gap:0;border-bottom:1px solid var(--border);align-items:center;overflow-x:auto">
        <button class="ord-tab ${activeTabClass('employees')}" data-tab="employees" onclick="switchHrTab('employees', this)">Karyawan</button>
        <button class="ord-tab ${activeTabClass('payroll')}" data-tab="payroll" onclick="switchHrTab('payroll', this)">Payroll & Gaji</button>
        <button class="ord-tab ${activeTabClass('leaves')}" data-tab="leaves" onclick="switchHrTab('leaves', this)">Cuti & Izin</button>
        <button class="ord-tab ${activeTabClass('overtime')}" data-tab="overtime" onclick="switchHrTab('overtime', this)">SPKL Lembur</button>
        <button class="ord-tab ${activeTabClass('loans')}" data-tab="loans" onclick="switchHrTab('loans', this)">Kasbon</button>
      </div>
      <div id="hr-body" style="padding:8px 0">
        <div style="padding:24px;text-align:center;color:var(--text3)">Memuat data HR...</div>
      </div>
    </div>
  `;
}

function activeTabClass(tab) {
  return _hrActiveTab === tab ? 'on' : '';
}

function switchHrTab(tab, btnEl) {
  _hrActiveTab = tab;
  document.querySelectorAll('#hr-tabs .ord-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  renderHrActiveContent();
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

function renderHrActiveContent() {
  const body = document.getElementById('hr-body');
  const actionArea = document.getElementById('hr-tab-actions');
  if (!body) return;

  if (actionArea) {
    actionArea.innerHTML = renderHrTabActionBtn();
  }

  if (_hrActiveTab === 'employees') {
    renderEmployeesTable(body);
  } else if (_hrActiveTab === 'payroll') {
    renderPayrollCards(body);
  } else if (_hrActiveTab === 'leaves') {
    renderLeavesTable(body);
  } else if (_hrActiveTab === 'overtime') {
    renderOvertimeTable(body);
  } else if (_hrActiveTab === 'loans') {
    renderLoansTable(body);
  }
}

function renderHrTabActionBtn() {
  if (_hrActiveTab === 'employees' && can('hr:employee_manage')) {
    return `<button class="btn btn-acc" onclick="openAddEmployeeModal()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
      Karyawan Baru
    </button>`;
  }
  if (_hrActiveTab === 'leaves') {
    return `<button class="btn btn-acc" onclick="openAddLeaveModal()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
      Ajukan Cuti / Izin
    </button>`;
  }
  if (_hrActiveTab === 'overtime') {
    return `<button class="btn btn-acc" onclick="openAddOvertimeModal()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
      Ajukan SPKL Lembur
    </button>`;
  }
  if (_hrActiveTab === 'loans' && can('hr:loan_manage')) {
    return `<button class="btn btn-acc" onclick="openAddLoanModal()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
      Pengajuan Kasbon
    </button>`;
  }
  if (_hrActiveTab === 'payroll' && can('hr:payroll_process')) {
    return `<button class="btn btn-acc" onclick="calculateMonthlyPayroll()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
      Hitung Payroll Bulan Ini
    </button>`;
  }
  return '';
}

function hrStatusBadge(status, type = 'status') {
  let color = 'var(--text3)';
  let bg = 'var(--bg2)';
  let label = status || '-';

  if (status === 'permanent' || status === 'approved' || status === 'finalized' || status === 'paid_off') {
    color = 'var(--success)';
    bg = 'var(--success-soft)';
    if (status === 'permanent') label = 'Tetap';
    if (status === 'approved') label = 'Disetujui';
    if (status === 'finalized') label = 'Selesai';
    if (status === 'paid_off') label = 'Lunas';
  } else if (status === 'contract' || status === 'pending' || status === 'active' || status === 'draft') {
    color = 'var(--accent2)';
    bg = 'var(--accent2-soft)';
    if (status === 'contract') label = 'Kontrak';
    if (status === 'pending') label = 'Menunggu';
    if (status === 'active') label = 'Aktif';
    if (status === 'draft') label = 'Draft';
  } else if (status === 'rejected') {
    color = 'var(--danger)';
    bg = 'var(--danger-soft)';
    label = 'Ditolak';
  }

  return `<span class="badge" style="color:${color};background:${bg};border:1px solid ${color}33">${esc(label)}</span>`;
}

// ── TAB 1: DATA KARYAWAN ──
function renderEmployeesTable(body) {
  if (!_hrEmployees.length) {
    body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada data profil karyawan. Klik tombol "Karyawan Baru" untuk menambah data.</div>';
    return;
  }
  body.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Status Kerja</th>
            <th>Rekening Bank</th>
            <th class="tdr">Gaji Pokok</th>
            <th class="tdr">Tunjangan</th>
            <th class="tdr">Kuota Cuti</th>
          </tr>
        </thead>
        <tbody>
          ${_hrEmployees.map(e => `
            <tr>
              <td class="tdn">
                <div style="font-weight:600">${esc(e.app_users?.nama || 'Karyawan')}</div>
                <div style="font-size:11px;color:var(--text3)">NIK: ${esc(e.nik || '—')}</div>
              </td>
              <td>${hrStatusBadge(e.employment_status)}</td>
              <td>${esc(e.bank_name || '—')} ${esc(e.bank_account || '')}</td>
              <td class="tdr">${idr(e.basic_salary)}</td>
              <td class="tdr">${idr(e.allowance)}</td>
              <td class="tdr">${e.leave_quota || 12} Hari</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── TAB 2: PAYROLL & GAJI ──
function renderPayrollCards(body) {
  if (!_hrPayrolls.length) {
    body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada rekap periode payroll. Klik tombol "Hitung Payroll Bulan Ini" untuk memulai penggajian.</div>';
    return;
  }
  body.innerHTML = `
    <div style="padding:12px 16px">
      ${_hrPayrolls.map(p => `
        <div class="card" style="padding:16px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center">
          <div>
            <div style="font-weight:700;font-size:15px;color:var(--text1)">Periode Payroll: Bulan ${p.period_month} / ${p.period_year}</div>
            <div style="font-size:12px;color:var(--text3);margin-top:4px">Status: ${hrStatusBadge(p.status)}</div>
          </div>
          <div style="font-size:18px;font-weight:800;color:var(--accent)">${idr(p.total_amount)}</div>
        </div>
      `).join('')}
    </div>
  `;
}

// ── TAB 3: CUTI & IZIN ──
function renderLeavesTable(body) {
  if (!_hrLeaves.length) {
    body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada riwayat pengajuan cuti/izin.</div>';
    return;
  }
  body.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Tipe Cuti</th>
            <th>Tanggal</th>
            <th>Alasan</th>
            <th>Status</th>
            <th class="tdr">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${_hrLeaves.map(l => `
            <tr>
              <td class="tdn">${esc(l.app_users?.nama || 'Karyawan')}</td>
              <td><span class="badge" style="color:var(--accent2);background:var(--accent2-soft)">${esc(l.leave_type)}</span></td>
              <td>${esc(l.start_date)} s/d ${esc(l.end_date)} (${l.duration_days} hari)</td>
              <td>${esc(l.reason || '—')}</td>
              <td>${hrStatusBadge(l.status)}</td>
              <td class="tdr">
                ${l.status==='pending' && can('hr:leave_manage') ? `
                  <button class="btn btn-sm btn-acc" onclick="approveLeave('${l.id}', 'approved')">Approve</button>
                  <button class="btn btn-sm btn-ghost" onclick="approveLeave('${l.id}', 'rejected')">Reject</button>
                ` : '—'}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── TAB 4: SPKL LEMBUR ──
function renderOvertimeTable(body) {
  if (!_hrOvertimes.length) {
    body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada riwayat pengajuan lembur SPKL.</div>';
    return;
  }
  body.innerHTML = `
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
          ${_hrOvertimes.map(o => `
            <tr>
              <td class="tdn">${esc(o.app_users?.nama || 'Karyawan')}</td>
              <td>${esc(o.orders?.nomor_order || 'Umum')}</td>
              <td>${esc(o.date)}</td>
              <td class="tdr">${o.duration_hours} Jam</td>
              <td>${esc(o.reason || '—')}</td>
              <td>${hrStatusBadge(o.status)}</td>
              <td class="tdr">
                ${o.status==='pending' && can('hr:overtime_manage') ? `
                  <button class="btn btn-sm btn-acc" onclick="approveOvertime('${o.id}', 'approved')">Approve</button>
                  <button class="btn btn-sm btn-ghost" onclick="approveOvertime('${o.id}', 'rejected')">Reject</button>
                ` : '—'}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ── TAB 5: KASBON ──
function renderLoansTable(body) {
  if (!_hrLoans.length) {
    body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada data kasbon karyawan.</div>';
    return;
  }
  body.innerHTML = `
    <div class="tw">
      <table>
        <thead>
          <tr>
            <th>Karyawan</th>
            <th class="tdr">Total Kasbon</th>
            <th class="tdr">Potongan / Bln</th>
            <th class="tdr">Sisa Pinjaman</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${_hrLoans.map(l => `
            <tr>
              <td class="tdn">${esc(l.app_users?.nama || 'Karyawan')}</td>
              <td class="tdr">${idr(l.total_amount)}</td>
              <td class="tdr">${idr(l.monthly_deduction)} / bln</td>
              <td class="tdr" style="font-weight:700;color:var(--danger)">${idr(l.remaining_amount)}</td>
              <td>${hrStatusBadge(l.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// Expose globals
window.initHr = initHr;
window.switchHrTab = switchHrTab;
