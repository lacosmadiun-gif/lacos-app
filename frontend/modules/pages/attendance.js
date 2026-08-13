          // Attendance
          let _attTab = 'daily';
          let ATT_DATA = null;
          function attToday() {
            return new Date().toISOString().slice(0, 10);
          }
          function attMonth() {
            return new Date().toISOString().slice(0, 7);
          }
          function attTime(v) {
            if (!v) return '-';
            return new Date(v).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
          }
          function attDate(v) {
            if (!v) return '-';
            return new Date(v).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
          }
          function attDuration(minutes) {
            const n = Number(minutes) || 0;
            const h = Math.floor(n / 60);
            const m = n % 60;
            return h ? `${h}j ${m}m` : `${m}m`;
          }
          function attStatusBadge(status) {
            const label = { present: 'Hadir', late: 'Telat', incomplete: 'Belum lengkap' }[status] || status || '-';
            const color = status === 'late' ? 'var(--accent2)' : status === 'incomplete' ? 'var(--warning)' : 'var(--success)';
            return `<span class="badge" style="color:${color};border-color:${color}33;background:${color}12">${esc(label)}</span>`;
          }
          function initAttendanceFilters() {
            const today = attToday();
            const month = attMonth();
            if (!document.getElementById('att-date')?.value) document.getElementById('att-date').value = today;
            if (!document.getElementById('att-from')?.value) document.getElementById('att-from').value = today;
            if (!document.getElementById('att-to')?.value) document.getElementById('att-to').value = today;
            if (!document.getElementById('att-month')?.value) document.getElementById('att-month').value = month;
          }
          function switchAttendanceTab(tab, btn) {
            _attTab = tab;
            document.querySelectorAll('#att-tabs .ord-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
            document.getElementById('att-date-wrap').style.display = tab === 'daily' ? 'flex' : 'none';
            document.getElementById('att-month-wrap').style.display = tab === 'monthly' ? 'flex' : 'none';
            document.getElementById('att-range-wrap').style.display = tab === 'logs' ? 'flex' : 'none';
            loadAttendance();
          }
          async function loadAttendance() {
            if (!hasPermission('absensi')) return;
            initAttendanceFilters();
            const body = document.getElementById('att-body');
            const summary = document.getElementById('att-summary');
            if (body) body.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text3)">Memuat data...</div>';
            try {
              if (_attTab === 'daily') {
                const date = document.getElementById('att-date').value || attToday();
                ATT_DATA = await api('GET', `/attendance/report/daily?date=${date}`);
                summary.textContent = `${ATT_DATA.rows.length} karyawan`;
                renderAttendanceDaily(ATT_DATA.rows || []);
              } else if (_attTab === 'monthly') {
                const month = document.getElementById('att-month').value || attMonth();
                ATT_DATA = await api('GET', `/attendance/report/monthly?month=${month}`);
                summary.textContent = `${ATT_DATA.rows.length} karyawan`;
                renderAttendanceMonthly(ATT_DATA.rows || []);
              } else if (_attTab === 'logs') {
                const from = document.getElementById('att-from').value || attToday();
                const to = document.getElementById('att-to').value || from;
                ATT_DATA = await api('GET', `/attendance/logs?from=${from}&to=${to}`);
                summary.textContent = `${ATT_DATA.length || 0} log`;
                renderAttendanceLogs(ATT_DATA || []);
              } else if (_attTab === 'mapping') {
                ATT_DATA = await api('GET', '/attendance/mapping');
                summary.textContent = `${ATT_DATA.device_users.length} user mesin`;
                renderAttendanceMapping(ATT_DATA.device_users || [], ATT_DATA.app_users || []);
              } else {
                ATT_DATA = await api('GET', '/attendance/devices');
                summary.textContent = `${ATT_DATA.devices.length} device`;
                renderAttendanceDevices(ATT_DATA.devices || [], ATT_DATA.recent_runs || []);
              }
            } catch (e) {
              if (body) body.innerHTML = `<div style="padding:20px;text-align:center;color:var(--danger)">${esc(e.message || 'Gagal memuat absensi')}</div>`;
            }
          }
          function renderAttendanceDaily(rows) {
            const body = document.getElementById('att-body');
            if (!rows.length) {
              body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada data absensi untuk tanggal ini.</div>';
              return;
            }
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Karyawan</th><th>Device User</th><th>Masuk</th><th>Pulang</th><th>Durasi</th><th>Status</th>
      </tr></thead><tbody>${rows.map(r => `<tr>
        <td class="tdn">${esc(r.employee_name)}</td>
        <td>${esc(r.device_user_id)}</td>
        <td>${attTime(r.check_in)}</td>
        <td>${attTime(r.check_out)}</td>
        <td>${attDuration(r.total_minutes)}</td>
        <td>${attStatusBadge(r.status)}</td>
      </tr>`).join('')}</tbody></table></div>`;
          }
          function renderAttendanceMonthly(rows) {
            const body = document.getElementById('att-body');
            if (!rows.length) {
              body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada data absensi bulan ini.</div>';
              return;
            }
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Karyawan</th><th>Device User</th><th class="tdr">Hari Hadir</th><th class="tdr">Telat</th><th class="tdr">Belum Lengkap</th><th class="tdr">Total Durasi</th>
      </tr></thead><tbody>${rows.map(r => `<tr>
        <td class="tdn">${esc(r.employee_name)}</td>
        <td>${esc(r.device_user_id)}</td>
        <td class="tdr">${Number(r.present_days) || 0}</td>
        <td class="tdr">${Number(r.late_days) || 0}</td>
        <td class="tdr">${Number(r.incomplete_days) || 0}</td>
        <td class="tdr">${attDuration(r.total_minutes)}</td>
      </tr>`).join('')}</tbody></table></div>`;
          }
          function renderAttendanceLogs(rows) {
            const body = document.getElementById('att-body');
            if (!rows.length) {
              body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada log untuk periode ini.</div>';
              return;
            }
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Waktu</th><th>Device</th><th>User Mesin</th><th>Punch</th><th>Status</th><th>Verify</th>
      </tr></thead><tbody>${rows.map(r => `<tr>
        <td>${attDate(r.punch_time)}</td>
        <td>${esc(r.agent_device_id)}</td>
        <td>${esc(r.device_user_id)}</td>
        <td>${esc(r.punch || '-')}</td>
        <td>${esc(r.status || '-')}</td>
        <td>${esc(r.verify_type || '-')}</td>
      </tr>`).join('')}</tbody></table></div>`;
          }
          function renderAttendanceMapping(deviceUsers, appUsers) {
            const body = document.getElementById('att-body');
            if (!deviceUsers.length) {
              body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada user mesin. Jalankan sync dari agent lokal.</div>';
              return;
            }
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Nama Mesin</th><th>Device User ID</th><th>Device</th><th>Karyawan Webapp</th>
      </tr></thead><tbody>${deviceUsers.map(u => {
              const options = ['<option value="">Belum dimapping</option>'].concat(appUsers.map(a => `<option value="${a.id}" ${a.id === u.app_user_id ? 'selected' : ''}>${esc(a.nama)} (${esc(a.role || '-')})</option>`)).join('');
              return `<tr>
          <td class="tdn">${esc(u.name || '-')}</td>
          <td>${esc(u.device_user_id)}</td>
          <td>${esc(u.agent_device_id)}</td>
          <td><select class="inp" style="font-size:12px;padding:6px 8px;min-width:220px" onchange="saveAttendanceMapping('${u.id}',this.value)">${options}</select></td>
        </tr>`;
            }).join('')}</tbody></table></div>`;
          }
          async function saveAttendanceMapping(id, appUserId) {
            try {
              await api('PUT', '/attendance/mapping', { id, app_user_id: appUserId || null });
              toast('Mapping absensi disimpan');
            } catch (e) {
              toast(e.message || 'Gagal simpan mapping', 'error');
            }
          }
          function renderAttendanceDevices(devices, runs) {
            const body = document.getElementById('att-body');
            const deviceRows = devices.length ? devices.map(d => `<tr>
        <td class="tdn">${esc(d.name)}</td><td>${esc(d.connection_type)}</td><td>${esc(d.ip)}:${esc(d.port)}</td>
        <td>${esc(d.status)}</td><td>${attDate(d.last_sync_at)}</td>
      </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--text3)">Belum ada device.</td></tr>';
            const runRows = runs.length ? runs.map(r => `<tr>
        <td>${attDate(r.created_at)}</td><td>${esc(r.agent_device_id)}</td><td>${Number(r.log_count) || 0}</td>
        <td>${Number(r.inserted_count) || 0}</td><td>${Number(r.duplicate_count) || 0}</td><td>${esc(r.status)}</td>
      </tr>`).join('') : '<tr><td colspan="6" style="text-align:center;color:var(--text3)">Belum ada riwayat sync.</td></tr>';
            body.innerHTML = `<div class="tw"><table><thead><tr><th>Device</th><th>Koneksi</th><th>Alamat</th><th>Status</th><th>Last Sync</th></tr></thead><tbody>${deviceRows}</tbody></table></div>
        <div style="font-size:13px;font-weight:700;padding:16px 14px 8px">Riwayat Sync</div>
        <div class="tw"><table><thead><tr><th>Waktu</th><th>Device</th><th>Log</th><th>Baru</th><th>Duplikat</th><th>Status</th></tr></thead><tbody>${runRows}</tbody></table></div>`;
          }
          function currentAttendanceRowsForExport() {
            if (_attTab === 'daily') {
              return [['Karyawan', 'Device User', 'Masuk', 'Pulang', 'Durasi Menit', 'Status']]
                .concat((ATT_DATA?.rows || []).map(r => [r.employee_name, r.device_user_id, attDate(r.check_in), attDate(r.check_out), r.total_minutes, r.status]));
            }
            if (_attTab === 'monthly') {
              return [['Karyawan', 'Device User', 'Hari Hadir', 'Telat', 'Belum Lengkap', 'Total Menit']]
                .concat((ATT_DATA?.rows || []).map(r => [r.employee_name, r.device_user_id, r.present_days, r.late_days, r.incomplete_days, r.total_minutes]));
            }
            if (_attTab === 'logs') {
              return [['Waktu', 'Device', 'Device User', 'Punch', 'Status', 'Verify']]
                .concat((ATT_DATA || []).map(r => [attDate(r.punch_time), r.agent_device_id, r.device_user_id, r.punch, r.status, r.verify_type]));
            }
            return [];
          }
          function exportAttendanceCSV() {
            const rows = currentAttendanceRowsForExport();
            if (!rows.length) return toast('Tab ini belum mendukung export', 'error');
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
            toast('Export CSV berhasil');
          }
          async function exportAttendanceExcel() {
            const rows = currentAttendanceRowsForExport();
            if (!rows.length) return toast('Tab ini belum mendukung export', 'error');
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);
            const ws = XLSX.utils.aoa_to_sheet(rows);
            ws['!cols'] = rows[0].map((h) => ({ wch: Math.max(String(h).length + 4, 14) }));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Absensi');
            XLSX.writeFile(wb, `absensi-${_attTab}-${new Date().toISOString().slice(0, 10)}.xlsx`);
            toast('Export Excel berhasil');
          }

          // ── IMPORT XLS ZKTECO ────────────────────────────────────────────────
          async function importZktecoXls(input) {
            const file = input.files[0];
            input.value = '';
            if (!file) return;
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.XLSX);

            toast('Membaca file XLS...', 'info');
            const buf  = await file.arrayBuffer();
            const wb   = XLSX.read(buf, { type: 'array' });
            const ws   = wb.Sheets['Lap. Log Absen'];
            if (!ws) return toast('Sheet "Lap. Log Absen" tidak ditemukan. Pastikan file dari ZKTeco.', 'error');

            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

            // Ekstrak bulan/tahun dari R3 col2: "2026-05-11 ~ 2026-05-16"
            const rangeStr = String(rows[2]?.[2] || '');
            const rangeMatch = rangeStr.match(/(\d{4})-(\d{2})-(\d{2})/);
            if (!rangeMatch) return toast('Format tanggal tidak dikenali di sheet Lap. Log Absen', 'error');
            const year  = rangeMatch[1];
            const month = rangeMatch[2];

            // R4 = day numbers [11, 12, 13, 14, 15, 16]
            const dayNums = (rows[3] || []).slice(0, 6).map(d => String(d).padStart(2, '0'));
            const dates   = dayNums.map(d => `${year}-${month}-${d}`);

            // Parse employee blocks: mulai R5 (index 4), berpasangan header+data
            const logs = [];
            for (let i = 4; i < rows.length - 1; i += 2) {
              const hdr  = rows[i];
              const data = rows[i + 1] || [];
              if (hdr[0] !== 'ID:') continue;
              const uid  = String(hdr[2] || '').trim();
              const name = String(hdr[10] || '').trim();
              if (!uid) continue;

              for (let d = 0; d < dates.length; d++) {
                const cell  = String(data[d] || '').replace(/\s/g, '');
                if (!cell) continue;
                // Split per 5 karakter: "08:5017:10" → ["08:50","17:10"]
                const punches = cell.match(/.{1,5}/g) || [];
                punches.forEach((p, pi) => {
                  if (!/^\d{2}:\d{2}$/.test(p)) return;
                  const punchTime = `${dates[d]}T${p}:00+07:00`;
                  logs.push({
                    device_user_id: uid,
                    employee_name:  name,
                    punch_time:     new Date(punchTime).toISOString(),
                    punch:          String(pi),   // 0=first, 1=second, dst.
                    status:         '0',
                    verify_type:    '1',          // fingerprint
                    raw:            { uid, name, date: dates[d], time: p, punch_index: pi },
                  });
                });
              }
            }

            if (!logs.length) return toast('Tidak ada data punch ditemukan di file', 'error');

            const confirmed = confirm(`Ditemukan ${logs.length} record punch dari ${new Set(logs.map(l=>l.device_user_id)).size} karyawan.\n\nSimpan ke server?`);
            if (!confirmed) return;

            toast(`Mengupload ${logs.length} record...`, 'info');
            const res = await api('POST', '/attendance/import-xls', {
              agent_device_id: 'zkteco-xls-import',
              device_name: 'ZKTeco XLS Import',
              logs,
            });
            if (!res) return; // api() sudah handle error + toast
            toast(`Import berhasil: ${res.inserted} baru, ${res.duplicates} duplikat dari ${res.total} record`, 'success');
            loadAttendance();
          }

          function showLocalAgentInfoModal() {
            const html = `
              <div class="mhd">
                <div class="mtitle">Petunjuk Sync Wi-Fi Agent (Non-ADMS)</div>
                <button class="mcls" onclick="cModal('m-agent-info')">✕</button>
              </div>
              <div style="padding:16px;font-size:13px;line-height:1.6;color:var(--text1)">
                <p style="margin-bottom:12px">Untuk mesin fingerprint Non-ADMS yang terhubung ke Wi-Fi kantor, jalankan <strong>Local Agent Script</strong> di Laptop/PC Kantor.</p>
                <div style="background:var(--bg2);padding:12px;border-radius:6px;margin-bottom:12px;font-family:monospace;font-size:12px">
                  <div># PowerShell (Windows):</div>
                  <div style="color:var(--accent);margin-top:4px">$env:DEVICE_IP="192.168.1.201"; node scripts/attendance-agent.js</div>
                  <div style="margin-top:8px"># Command Prompt (CMD):</div>
                  <div style="color:var(--accent);margin-top:4px">set DEVICE_IP=192.168.1.201 && node scripts/attendance-agent.js</div>
                  <div style="margin-top:8px"># Atau via Python:</div>
                  <div style="color:var(--accent);margin-top:4px">$env:DEVICE_IP="192.168.1.201"; python scripts/attendance-agent.py</div>
                </div>
                <ul style="padding-left:18px;margin-bottom:12px;color:var(--text2)">
                  <li>Agent akan terhubung ke IP mesin di Wi-Fi kantor via TCP Port 4370.</li>
                  <li>Setiap 30 detik, log baru otomatis ditarik dan di-push ke Cloud ERP.</li>
                </ul>
                <div style="text-align:right">
                  <button class="btn btn-acc" onclick="cModal('m-agent-info')">Tutup</button>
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
            m.innerHTML = `<div class="modal" style="max-width:560px">${html}</div>`;
            oModal('m-agent-info');
          }

          window.showLocalAgentInfoModal = showLocalAgentInfoModal;


