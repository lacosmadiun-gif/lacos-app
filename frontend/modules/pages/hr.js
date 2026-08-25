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
    return `<button class="btn btn-acc" onclick="openPayrollCalcModal()">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
      Hitung Payroll
    </button>`;
  }
  return '';
}

function hrStatusBadge(status) {
  let color = 'var(--text3)';
  let bg = 'var(--bg2)';
  let label = status || '-';

  if (status === 'permanent' || status === 'approved' || status === 'paid' || status === 'paid_off') {
    color = 'var(--success)';
    bg = 'var(--success-soft)';
    if (status === 'permanent') label = 'Tetap';
    if (status === 'approved') label = 'Disetujui';
    if (status === 'paid') label = 'Sudah Dibayar';
    if (status === 'paid_off') label = 'Lunas';
  } else if (status === 'finalized') {
    // Beban sudah diakui di jurnal, kasnya belum keluar — bukan "selesai"
    color = 'var(--accent2)';
    bg = 'var(--accent2-soft)';
    label = 'Menunggu Pembayaran';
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
              <td>
                ${hrStatusBadge(e.employment_status)}
                <div style="font-size:10px;color:var(--text3);margin-top:3px">${e.pay_cycle === 'weekly' ? 'Bayar mingguan' : 'Bayar bulanan'}</div>
              </td>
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
    body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada rekap periode payroll. Klik tombol "Hitung Payroll" untuk memulai penggajian.</div>';
    return;
  }
  body.innerHTML = `
    <div style="padding:12px 16px">
      ${_hrPayrolls.map(p => {
        const cycleLabel = p.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan';
        const range = p.period_start && p.period_end
          ? `${esc(p.period_start)} s/d ${esc(p.period_end)}`
          : `Bulan ${p.period_month} / ${p.period_year}`;
        const jurnalNote = p.je_id
          ? '<span style="font-size:11px;color:var(--success)">✓ terjurnal</span>'
          : '<span style="font-size:11px;color:var(--danger)">⚠ belum terjurnal</span>';
        return `
        <div class="card" style="padding:16px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="min-width:0">
            <div style="font-weight:700;font-size:15px;color:var(--text1)">Payroll ${cycleLabel} — ${range}</div>
            <div style="font-size:12px;color:var(--text3);margin-top:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              ${hrStatusBadge(p.status)} ${jurnalNote}
              ${p.paid_at ? `<span style="font-size:11px">dibayar ${esc(String(p.paid_at).slice(0, 10))}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:12px">
            <div style="font-size:18px;font-weight:800;color:var(--accent)">${idr(p.total_amount)}</div>
            ${p.status === 'finalized' && can('hr:payroll_process')
              ? `<button class="btn btn-sm btn-acc" onclick="payPayroll('${p.id}')">Bayar</button>`
              : ''}
          </div>
        </div>`;
      }).join('')}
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

// ── MODAL HANDLERS ──

async function openAddEmployeeModal() {
  const users = typeof USERS !== 'undefined' ? USERS : [];
  const options = users.map(u => `<option value="${u.id}">${esc(u.nama || u.email)} (${esc(u.role || '-')})</option>`).join('');

  const html = `
    <div class="mhd">
      <div class="mtitle">Tambah Data Profil Karyawan</div>
      <button class="mcls" onclick="cModal('m-hr-emp')">✕</button>
    </div>
    <form style="padding:16px" onsubmit="submitEmployeeForm(event)">
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Akun User Karyawan</label>
        <select id="hr-emp-user" class="inp" required>${options}</select>
      </div>
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">NIK Karyawan</label>
          <input type="text" id="hr-emp-nik" class="inp" placeholder="Contoh: K-2026-001" required>
        </div>
        <div>
          <label class="lbl">No. KTP</label>
          <input type="text" id="hr-emp-ktp" class="inp" placeholder="3515...">
        </div>
      </div>
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">Gaji Pokok (Rp)</label>
          <input type="number" id="hr-emp-basic" class="inp" placeholder="0" required>
        </div>
        <div>
          <label class="lbl">Tunjangan Bulanan (Rp)</label>
          <input type="number" id="hr-emp-allowance" class="inp" placeholder="0">
        </div>
      </div>
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">Nama Bank</label>
          <input type="text" id="hr-emp-bank-name" class="inp" placeholder="BCA / Mandiri / BRI">
        </div>
        <div>
          <label class="lbl">No. Rekening</label>
          <input type="text" id="hr-emp-bank-acc" class="inp" placeholder="1234567890">
        </div>
      </div>
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Siklus Bayar</label>
        <select id="hr-emp-cycle" class="inp">
          <option value="monthly">Bulanan — dibayar tanggal 25</option>
          <option value="weekly">Mingguan — dibayar tiap Sabtu</option>
        </select>
        <div style="font-size:11px;color:var(--text3);margin-top:6px">
          Gaji pokok & tunjangan tetap diisi nominal BULANAN. Untuk siklus mingguan, sistem membaginya sesuai jumlah hari kerja dalam periode.
        </div>
      </div>
      <div style="text-align:right;margin-top:16px">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-emp')">Batal</button>
        <button type="submit" class="btn btn-acc">Simpan Data</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-emp', html);
}

async function submitEmployeeForm(ev) {
  ev.preventDefault();
  const payload = {
    user_id: document.getElementById('hr-emp-user').value,
    nik: document.getElementById('hr-emp-nik').value,
    ktp_no: document.getElementById('hr-emp-ktp').value,
    basic_salary: Number(document.getElementById('hr-emp-basic').value) || 0,
    allowance: Number(document.getElementById('hr-emp-allowance').value) || 0,
    bank_name: document.getElementById('hr-emp-bank-name').value,
    bank_account: document.getElementById('hr-emp-bank-acc').value,
    pay_cycle: document.getElementById('hr-emp-cycle')?.value || 'monthly',
    employment_status: 'permanent',
  };
  try {
    await api('POST', '/hr/employees', payload);
    toast('Profil karyawan berhasil disimpan', 'success');
    cModal('m-hr-emp');
    initHr();
  } catch (e) {
    toast('Gagal simpan karyawan: ' + e.message, 'error');
  }
}

function openAddLeaveModal() {
  const html = `
    <div class="mhd">
      <div class="mtitle">Form Pengajuan Cuti / Izin</div>
      <button class="mcls" onclick="cModal('m-hr-leave')">✕</button>
    </div>
    <form style="padding:16px" onsubmit="submitLeaveForm(event)">
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Jenis Cuti / Izin</label>
        <select id="hr-leave-type" class="inp" required>
          <option value="annual">Cuti Tahunan</option>
          <option value="sick">Izin Sakit (Surat Dokter)</option>
          <option value="permission">Izin Keperluan Pribadi</option>
          <option value="unpaid">Cuti Di Luar Tanggungan (Unpaid)</option>
        </select>
      </div>
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">Tanggal Mulai</label>
          <input type="date" id="hr-leave-start" class="inp" required>
        </div>
        <div>
          <label class="lbl">Tanggal Selesai</label>
          <input type="date" id="hr-leave-end" class="inp" required>
        </div>
      </div>
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Alasan / Catatan</label>
        <textarea id="hr-leave-reason" class="inp" rows="3" placeholder="Tuliskan keterangan..." required></textarea>
      </div>
      <div style="text-align:right;margin-top:16px">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-leave')">Batal</button>
        <button type="submit" class="btn btn-acc">Kirim Pengajuan</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-leave', html);
}

async function submitLeaveForm(ev) {
  ev.preventDefault();
  const start = document.getElementById('hr-leave-start').value;
  const end = document.getElementById('hr-leave-end').value;
  const d1 = new Date(start);
  const d2 = new Date(end);
  const diffTime = Math.abs(d2 - d1);
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

  const payload = {
    leave_type: document.getElementById('hr-leave-type').value,
    start_date: start,
    end_date: end,
    duration_days: diffDays > 0 ? diffDays : 1,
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

function openAddOvertimeModal() {
  const html = `
    <div class="mhd">
      <div class="mtitle">Form SPKL Lembur (Surat Perintah Kerja Lembur)</div>
      <button class="mcls" onclick="cModal('m-hr-ot')">✕</button>
    </div>
    <form style="padding:16px" onsubmit="submitOvertimeForm(event)">
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">Tanggal Lembur</label>
          <input type="date" id="hr-ot-date" class="inp" required>
        </div>
        <div>
          <label class="lbl">Durasi Lembur (Jam)</label>
          <input type="number" step="0.5" id="hr-ot-hours" class="inp" placeholder="2" required>
        </div>
      </div>
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Alasan / Pekerjaan Lembur SPK</label>
        <textarea id="hr-ot-reason" class="inp" rows="3" placeholder="Pengejaran deadline neonbox / cetakan..." required></textarea>
      </div>
      <div style="text-align:right;margin-top:16px">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-ot')">Batal</button>
        <button type="submit" class="btn btn-acc">Kirim SPKL</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-ot', html);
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

function openAddLoanModal() {
  const users = typeof USERS !== 'undefined' ? USERS : [];
  const options = users.map(u => `<option value="${u.id}">${esc(u.nama || u.email)}</option>`).join('');

  const html = `
    <div class="mhd">
      <div class="mtitle">Form Pengajuan Kasbon Karyawan</div>
      <button class="mcls" onclick="cModal('m-hr-loan')">✕</button>
    </div>
    <form style="padding:16px" onsubmit="submitLoanForm(event)">
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Karyawan Pemohon</label>
        <select id="hr-loan-user" class="inp" required>${options}</select>
      </div>
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">Total Kasbon (Rp)</label>
          <input type="number" id="hr-loan-total" class="inp" placeholder="500000" required>
        </div>
        <div>
          <label class="lbl">Potongan Per Bulan (Rp)</label>
          <input type="number" id="hr-loan-deduct" class="inp" placeholder="250000" required>
        </div>
      </div>
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Keperluan / Keterangan</label>
        <input type="text" id="hr-loan-notes" class="inp" placeholder="Pinjaman darurat...">
      </div>
      <div style="text-align:right;margin-top:16px">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-loan')">Batal</button>
        <button type="submit" class="btn btn-acc">Simpan Kasbon</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-loan', html);
}

async function submitLoanForm(ev) {
  ev.preventDefault();
  const payload = {
    user_id: document.getElementById('hr-loan-user').value,
    total_amount: Number(document.getElementById('hr-loan-total').value) || 0,
    monthly_deduction: Number(document.getElementById('hr-loan-deduct').value) || 0,
    notes: document.getElementById('hr-loan-notes').value,
  };
  try {
    await api('POST', '/hr/loans', payload);
    toast('Kasbon berhasil disimpan', 'success');
    cModal('m-hr-loan');
    initHr();
  } catch (e) {
    toast('Gagal simpan kasbon: ' + e.message, 'error');
  }
}

// Sabtu terakhir yang sudah lewat (atau hari ini kalau hari ini Sabtu) —
// default periode mingguan, karena hari bayar mingguan jatuh tiap Sabtu.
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
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  const wk = _lastSaturdayRange();

  const html = `
    <div class="mhd">
      <div class="mtitle">Hitung Payroll</div>
      <button class="mcls" onclick="cModal('m-hr-pay-period')">✕</button>
    </div>
    <form style="padding:16px" onsubmit="submitPayrollCalc(event)">
      <div class="form-row" style="margin-bottom:12px">
        <label class="lbl">Siklus Bayar</label>
        <select id="hr-pay-cycle" class="inp" onchange="onPayrollCycleChange(this.value)">
          <option value="monthly">Bulanan (tanggal 25)</option>
          <option value="weekly">Mingguan (tiap Sabtu)</option>
        </select>
        <div style="font-size:11px;color:var(--text3);margin-top:6px">
          Hanya karyawan dengan siklus bayar yang sama yang ikut terhitung di periode ini.
        </div>
      </div>
      <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div>
          <label class="lbl">Periode Mulai</label>
          <input type="date" id="hr-pay-start" class="inp" value="${monthStart}" required>
        </div>
        <div>
          <label class="lbl">Periode Selesai</label>
          <input type="date" id="hr-pay-end" class="inp" value="${monthEnd}" required>
        </div>
      </div>
      <input type="hidden" id="hr-pay-wk-start" value="${wk.start}">
      <input type="hidden" id="hr-pay-wk-end" value="${wk.end}">
      <input type="hidden" id="hr-pay-mo-start" value="${monthStart}">
      <input type="hidden" id="hr-pay-mo-end" value="${monthEnd}">
      <div style="text-align:right;margin-top:16px">
        <button type="button" class="btn btn-ghost" onclick="cModal('m-hr-pay-period')">Batal</button>
        <button type="submit" class="btn btn-acc">Hitung</button>
      </div>
    </form>
  `;
  createOrShowModal('m-hr-pay-period', html);
}

function onPayrollCycleChange(cycle) {
  const pick = (id) => document.getElementById(id);
  const weekly = cycle === 'weekly';
  pick('hr-pay-start').value = pick(weekly ? 'hr-pay-wk-start' : 'hr-pay-mo-start').value;
  pick('hr-pay-end').value = pick(weekly ? 'hr-pay-wk-end' : 'hr-pay-mo-end').value;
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

    const warnHtml = (res.warnings || []).length
      ? `<div style="background:var(--danger-soft);border:1px solid var(--danger);border-radius:8px;padding:10px 12px;margin-bottom:12px">
           <div style="font-size:12px;font-weight:700;color:var(--danger);margin-bottom:4px">Perlu diperiksa sebelum finalisasi</div>
           <ul style="margin:0;padding-left:18px;font-size:11px;color:var(--text2)">
             ${res.warnings.map(w => `<li>${esc(w)}</li>`).join('')}
           </ul>
         </div>`
      : '';

    const html = `
      <div class="mhd">
        <div class="mtitle">Kalkulasi Payroll ${esc(res.period_start)} s/d ${esc(res.period_end)}</div>
        <button class="mcls" onclick="cModal('m-hr-pay-calc')">✕</button>
      </div>
      <div style="padding:16px">
        ${warnHtml}
        <div style="font-size:14px;margin-bottom:4px">Total Gaji Bersih: <strong style="color:var(--accent)">${idr(res.total_amount)}</strong> (${res.items.length} karyawan)</div>
        <div style="font-size:11px;color:var(--text3);margin-bottom:12px">
          ${res.expected_workdays} hari kerja · lembur ${idr(res.overtime_rate)}/jam
        </div>
        <div class="tw" style="max-height:300px;overflow-y:auto;margin-bottom:16px">
          <table>
            <thead>
              <tr>
                <th>Karyawan</th>
                <th class="tdr">Pokok</th>
                <th class="tdr">Lembur</th>
                <th class="tdr">Absen</th>
                <th class="tdr">Kasbon</th>
                <th class="tdr">Bersih</th>
              </tr>
            </thead>
            <tbody>
              ${res.items.map(it => `
                <tr>
                  <td class="tdn">
                    <div>${esc(it.nama)}</div>
                    <div style="font-size:10px;color:var(--text3)">hadir ${it.present_days}/${it.expected_workdays} hari</div>
                  </td>
                  <td class="tdr">${idr(it.basic_salary + it.allowance)}</td>
                  <td class="tdr">${it.overtime_hours ? `${idr(it.overtime_pay)}<div style="font-size:10px;color:var(--text3)">${it.overtime_hours} jam</div>` : '—'}</td>
                  <td class="tdr" style="color:${it.attendance_deduction ? 'var(--danger)' : 'var(--text3)'}">${it.attendance_deduction ? `-${idr(it.attendance_deduction)}<div style="font-size:10px">${it.absent_days} hari</div>` : '—'}</td>
                  <td class="tdr" style="color:${it.loan_deduction ? 'var(--danger)' : 'var(--text3)'}">${it.loan_deduction ? `-${idr(it.loan_deduction)}` : '—'}</td>
                  <td class="tdr" style="font-weight:700">${idr(it.net_salary)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div style="font-size:11px;color:var(--text3);margin-bottom:10px">
          Finalisasi mengakui beban gaji ke jurnal (5-4001) dan memotong sisa kasbon. Kas baru keluar saat ditekan "Bayar".
        </div>
        <div style="text-align:right">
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
    if (res?.warnings?.length) {
      toast(`Payroll difinalisasi dengan ${res.warnings.length} catatan`, 'info');
    } else {
      toast('Payroll difinalisasi & beban gaji terjurnal', 'success');
    }
    cModal('m-hr-pay-calc');
    initHr();
  } catch (e) {
    toast('Gagal finalisasi payroll: ' + e.message, 'error');
  }
}

function payPayroll(id) {
  showConfirm(
    'Bayar Payroll',
    'Kas/bank akan berkurang dan hutang gaji dilunasi di jurnal. Aksi ini tidak dapat dibatalkan dari halaman ini.',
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

async function approveLeave(id, status) {
  try {
    await api('PUT', `/hr/leaves/${id}`, { status });
    toast(`Pengajuan cuti di-${status}`, 'success');
    initHr();
  } catch (e) {
    toast('Gagal update cuti: ' + e.message, 'error');
  }
}

async function approveOvertime(id, status) {
  try {
    await api('PUT', `/hr/overtime/${id}`, { status });
    toast(`SPKL lembur di-${status}`, 'success');
    initHr();
  } catch (e) {
    toast('Gagal update SPKL: ' + e.message, 'error');
  }
}

function createOrShowModal(id, innerHtml, customStyle = 'max-width:520px') {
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
window.openAddEmployeeModal = openAddEmployeeModal;
window.submitEmployeeForm = submitEmployeeForm;
window.openAddLeaveModal = openAddLeaveModal;
window.submitLeaveForm = submitLeaveForm;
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
