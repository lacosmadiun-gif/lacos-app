          // ── HUTANG DAGANG ──
          let HUTANG = [], _hutangFilter = 'all', _hutangQ = '', _hutangBayarId = null, _hutangBayarSisa = 0;

          const HUTANG_STATUS = {
            unpaid: { label: 'Belum Lunas', color: 'var(--danger-soft)', bg: 'var(--danger-dim)' },
            partial: { label: 'Sebagian', color: 'var(--warning)', bg: 'var(--warning-dim)' },
            paid: { label: 'Lunas', color: 'var(--success-bright)', bg: 'var(--success-dim)' },
          };

          async function loadHutang() {
            try {
              const data = await api('GET', '/hutang');
              HUTANG = Array.isArray(data) ? data : [];
            } catch { HUTANG = []; }
          }

          function _legacySetHutangFilter(f) {
            _hutangFilter = f;
            document.querySelectorAll('#hutang-tabs .ord-tab').forEach(b => {
              b.classList.toggle('on', b.getAttribute('onclick').includes(`'${f}'`));
            });
            rHutang();
          }

          function _legacyRHutang() {
            const q = (_hutangQ || '').toLowerCase();
            let list = _hutangFilter === 'all' ? HUTANG : HUTANG.filter(h => h.status === _hutangFilter);
            // Fix #7: filter by supplier name
            if (q) list = list.filter(h => (h.suppliers?.nama || '').toLowerCase().includes(q));
            const body = document.getElementById('hutang-body');
            if (!list.length) {
              body.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3)">Tidak ada data hutang.</div>';
              return;
            }
            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Supplier</th><th>No. PO</th><th>Tanggal</th><th class="tdr">Total</th><th class="tdr">Dibayar</th><th class="tdr">Sisa</th><th>Status</th><th style="width:60px"></th>
      </tr></thead><tbody>${list.map(h => {
              const st = HUTANG_STATUS[h.status] || HUTANG_STATUS.unpaid;
              const sup = h.suppliers?.nama || '—';
              const total = 'Rp ' + Number(h.total_amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
              const paid = 'Rp ' + Number(h.paid_amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
              const sisa = 'Rp ' + Number(h.remaining_amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
              // Fix #8: tampilkan tanggal
              const tgl = h.created_at ? new Date(h.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
              const po = PURCHASES.find(p => p.id === h.purchase_id);
              const poCell = po
                ? `<span style="font-size:11px;font-weight:700;color:var(--accent);cursor:pointer" onclick="event.stopPropagation();openPODetail('${po.id}')">${esc(po.nomor_purchase || '—')}</span>`
                : `<span style="font-size:11px;color:var(--text3)">—</span>`;
              const bayarBtn = h.status !== 'paid'
                ? `<button class="btn btn-acc" style="font-size:11px;padding:3px 10px" onclick="event.stopPropagation();openBayar('${h.id}','${esc(sup)}',${h.remaining_amount || 0})">Bayar</button>`
                : `<span style="font-size:11px;color:var(--text3)">—</span>`;
              // Fix #6: row clickable untuk detail view
              return `<tr onclick="openHutangDetail('${h.id}')" style="cursor:pointer">
          <td style="font-weight:600">${esc(sup)}</td>
          <td>${poCell}</td>
          <td style="font-size:12px;color:var(--text3);white-space:nowrap">${tgl}</td>
          <td class="tdr" style="font-size:12px">${total}</td>
          <td class="tdr" style="font-size:12px;color:var(--text2)">${paid}</td>
          <td class="tdr" style="font-size:12px;font-weight:600">${sisa}</td>
          <td><span style="font-size:10px;font-weight:700;padding:2px 10px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></td>
          <td>${bayarBtn}</td>
        </tr>`;
            }).join('')}</tbody></table></div>`;
          }

          function setHutangFilter(f) {
            _hutangFilter = f;
            const chipsEl = document.getElementById('peng-status-chips');
            if (chipsEl) {
              chipsEl.querySelectorAll('.peng-fchip').forEach(b => {
                b.classList.toggle('on', b.getAttribute('onclick')?.includes(`'${f}'`));
              });
            }
            rHutang();
          }

          function rHutang() {
            const q = (_hutangQ || _poQ || '').toLowerCase();
            const monthVal = document.getElementById('peng-month')?.value || '';
            let list = _hutangFilter === 'all' ? HUTANG : HUTANG.filter(h => h.status === _hutangFilter);
            if (monthVal) list = list.filter(h => (h.created_at || '').slice(0, 7) === monthVal);
            if (q) {
              list = list.filter(h => {
                const sup = (h.suppliers?.nama || '').toLowerCase();
                const po = PURCHASES.find(p => p.id === h.purchase_id);
                return sup.includes(q) || (po?.nomor_purchase || '').toLowerCase().includes(q);
              });
            }

            const activeHutang = HUTANG.filter(h => h.status !== 'paid');
            const htCountEl = document.getElementById('peng-hutang-count');
            if (htCountEl) htCountEl.textContent = activeHutang.length || HUTANG.length;

            const alertEl = document.getElementById('peng-alert');
            if (alertEl) {
              const activeCount = activeHutang.length;
              const outstandingTotal = activeHutang.reduce((s, h) => s + Number(h.remaining_amount || 0), 0);
              if (outstandingTotal > 0) {
                alertEl.style.display = 'block';
                alertEl.innerHTML = `<div class="peng-alert-bar">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="flex-shrink:0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  <span><strong>${activeCount} hutang aktif</strong> - total outstanding Rp ${outstandingTotal.toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</span>
                </div>`;
              } else {
                alertEl.style.display = 'none';
              }
            }

            const rcEl = document.getElementById('hutang-row-count');
            if (rcEl) {
              const totalOutstanding = list.filter(h => h.status !== 'paid').reduce((s, h) => s + Number(h.remaining_amount || 0), 0);
              const info = totalOutstanding > 0
                ? `<span style="color:var(--warning);font-weight:700">Rp ${totalOutstanding.toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})} outstanding</span>`
                : list.length
                  ? `<span style="color:var(--success-bright);font-weight:600">Semua lunas</span>`
                  : `<span style="color:var(--text2);font-weight:600">${pengMonthLabel(monthVal)}</span>`;
              rcEl.innerHTML = `<span>${list.length} hutang</span>${info}`;
            }

            const body = document.getElementById('hutang-body');
            if (!body) return;
            if (!list.length) {
              body.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3)">Tidak ada data hutang.</div>';
              rPengSummary();
              return;
            }

            body.innerHTML = `<div class="tw"><table><thead><tr>
        <th style="width:34px;text-align:center">#</th><th>Supplier</th><th>No. PO</th><th class="tdr">Total</th><th class="tdr">Dibayar</th><th class="tdr">Sisa</th><th style="min-width:110px">Progress</th><th>Status</th><th style="width:80px;text-align:center">Aksi</th>
      </tr></thead><tbody>${list.map((h, i) => {
              const st = HUTANG_STATUS[h.status] || HUTANG_STATUS.unpaid;
              const sup = h.suppliers?.nama || '-';
              const total = Number(h.total_amount || 0);
              const paid = Number(h.paid_amount || 0);
              const sisa = Number(h.remaining_amount || 0);
              const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
              const payLabel = pct >= 100 ? '100% lunas' : `${pct}% dibayar`;
              const payColor = pct >= 100 ? 'var(--success-bright)' : pct > 0 ? 'var(--warning)' : 'var(--text3)';
              const barFill = pct >= 100 ? 'var(--success-bright)' : 'var(--warning)';
              const po = PURCHASES.find(p => p.id === h.purchase_id);
              const poCell = po
                ? `<span style="font-size:11px;font-weight:700;color:var(--accent);cursor:pointer" onclick="event.stopPropagation();openPODetail('${po.id}')">${esc(po.nomor_purchase || '-')}</span>`
                : `<span style="font-size:11px;color:var(--text3)">-</span>`;
              const supArg = esc(JSON.stringify(sup));
              const bayarBtn = h.status !== 'paid'
                ? `<button class="btn btn-acc" style="font-size:11px;padding:4px 12px;background:var(--success-dim);border:1px solid rgba(34,197,94,.25);color:var(--success-bright)" onclick="event.stopPropagation();openBayar('${h.id}',${supArg},${sisa})">Bayar</button>`
                : '';
              return `<tr onclick="openHutangDetail('${h.id}')" style="cursor:pointer;${h.status === 'paid' ? 'opacity:.55;' : ''}">
          <td style="font-size:10px;color:var(--text3);text-align:center">${i + 1}</td>
          <td style="font-weight:600">${esc(sup)}</td>
          <td>${poCell}</td>
          <td class="tdr" style="font-size:12px">Rp ${total.toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</td>
          <td class="tdr" style="font-size:12px;color:var(--text2)">Rp ${paid.toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</td>
          <td class="tdr" style="font-size:12px;font-weight:700;color:${sisa > 0 ? 'var(--warning)' : 'var(--text3)'}">Rp ${sisa.toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</td>
          <td>
            <div class="peng-pay-wrap">
              <div class="peng-pay-label" style="color:${payColor}">${payLabel}</div>
              <div class="peng-pay-bar"><div class="peng-pay-fill" style="width:${pct}%;background:${barFill}"></div></div>
            </div>
          </td>
          <td><span style="font-size:9px;font-weight:700;padding:3px 9px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></td>
          <td style="text-align:center">${bayarBtn}</td>
        </tr>`;
            }).join('')}</tbody></table></div>`;
            rPengSummary();
          }

          async function openBayar(hutangId, supNama, sisa) {
            _hutangBayarId = hutangId;
            _hutangBayarSisa = sisa;
            document.getElementById('mo-bayar-title').textContent = `Bayar Hutang — ${supNama}`;
            document.getElementById('bayar-info').textContent = `Sisa hutang: Rp ${Number(sisa).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}`;
            document.getElementById('bayar-amount').value = sisa;
            document.getElementById('bayar-date').value = new Date().toISOString().slice(0, 10);
            document.getElementById('bayar-catatan').value = '';
            if (!ACCOUNTS.length) await loadAkun().catch(() => { });
            csSetOptions('bayar-account', [{val:'', label:'— Pilih akun —'}, ...ACCOUNTS.map(a => ({val:a.id, label:`${esc(a.nama)} (${a.tipe})`}))], '');
            oModal('mo-bayar');
          }

          async function saveBayar() {
            const amount = parseFloat(document.getElementById('bayar-amount').value);
            if (!amount || amount <= 0) { toast('Nominal tidak valid', 'error'); return; }
            if (amount > _hutangBayarSisa) { toast(`Melebihi sisa hutang Rp ${Number(_hutangBayarSisa).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}`, 'error'); return; }
            const accountId = csVal('bayar-account');
            if (!accountId) { toast('Pilih akun sumber dulu', 'warn'); return; }
            const paid_date = document.getElementById('bayar-date').value;
            const catatan = document.getElementById('bayar-catatan').value.trim() || null;
            const btn = document.getElementById('mo-bayar-btn');
            btn.disabled = true;
            try {
              await api('POST', `/hutang/${_hutangBayarId}/payments`, { amount, paid_date, catatan, account_id: accountId });
              cModal('mo-bayar');
              await loadHutang();
              rHutang();
              toast('Pembayaran berhasil dicatat');
            } catch (e) { toast(e.message || 'Gagal simpan', 'error'); }
            btn.disabled = false;
          }

          // Fix #6: Detail hutang dengan riwayat pembayaran
          async function openHutangDetail(id) {
            document.getElementById('mo-hutang-detail-title').textContent = 'Detail Hutang';
            document.getElementById('mo-hutang-detail-body').innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3)"><span class="spinner" style="display:inline-block;margin-right:8px"></span>Memuat...</div>';
            document.getElementById('mo-hutang-detail-bayar-btn').style.display = 'none';
            oModal('mo-hutang-detail');
            try {
              const hutang = await api('GET', `/hutang/${id}`);
              const st = HUTANG_STATUS[hutang.status] || HUTANG_STATUS.unpaid;
              const sup = hutang.suppliers?.nama || '—';
              const po = PURCHASES.find(p => p.id === hutang.purchase_id);
              const poLink = po
                ? `<span style="font-size:12px;font-weight:700;color:var(--accent);cursor:pointer" onclick="cModal('mo-hutang-detail');openPODetail('${po.id}')">${esc(po.nomor_purchase || '—')}</span>`
                : '<span style="font-size:12px;color:var(--text3)">—</span>';
              const tglBuat = hutang.created_at ? new Date(hutang.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
              const paymentsHtml = Array.isArray(hutang.payments) && hutang.payments.length
                ? `<div class="tw"><table><thead><tr><th>Tanggal</th><th class="tdr">Nominal</th><th>Catatan</th></tr></thead><tbody>${
                    hutang.payments.map(p => {
                      const tgl = p.paid_date ? new Date(p.paid_date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
                      return `<tr>
                        <td style="font-size:12px;white-space:nowrap">${tgl}</td>
                        <td class="tdr" style="font-size:12px;font-weight:600">Rp ${Number(p.amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</td>
                        <td style="font-size:12px;color:var(--text3)">${esc(p.catatan || '—')}</td>
                      </tr>`;
                    }).join('')
                  }</tbody></table></div>`
                : '<div style="font-size:12px;color:var(--text3);padding:8px 0">Belum ada pembayaran.</div>';
              document.getElementById('mo-hutang-detail-title').textContent = `Hutang — ${sup}`;
              document.getElementById('mo-hutang-detail-body').innerHTML = `
                <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:16px">
                  <div style="flex:1;min-width:110px"><div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:3px">Supplier</div><div style="font-size:13px;font-weight:700">${esc(sup)}</div></div>
                  <div style="flex:1;min-width:110px"><div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:3px">No. PO</div>${poLink}</div>
                  <div style="flex:1;min-width:110px"><div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:3px">Tanggal</div><div style="font-size:12px">${tglBuat}</div></div>
                  <div style="flex:1;min-width:110px"><div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:3px">Status</div><span style="font-size:11px;font-weight:700;padding:2px 10px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span></div>
                </div>
                <div style="display:flex;gap:10px;margin-bottom:20px">
                  <div style="flex:1;background:var(--card2);border-radius: var(--r-sm);padding:12px;text-align:center">
                    <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:4px">Total</div>
                    <div style="font-size:15px;font-weight:800">Rp ${Number(hutang.total_amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</div>
                  </div>
                  <div style="flex:1;background:var(--card2);border-radius: var(--r-sm);padding:12px;text-align:center">
                    <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:4px">Dibayar</div>
                    <div style="font-size:15px;font-weight:800;color:var(--success-bright)">Rp ${Number(hutang.paid_amount || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0})}</div>
                  </div>
                  <div style="flex:1;background:var(--card2);border-radius: var(--r-sm);padding:12px;text-align:center">
                    <div style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;margin-bottom:4px">Sisa</div>
                    <div style="font-size:15px;font-weight:800;color:${hutang.remaining_amount > 0 ? 'var(--warning)' : 'var(--success-bright)'}">${hutang.remaining_amount > 0 ? 'Rp ' + Number(hutang.remaining_amount).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0}) : 'Lunas'}</div>
                  </div>
                </div>
                <div style="font-weight:600;font-size:12px;margin-bottom:8px;color:var(--text2)">Riwayat Pembayaran</div>
                ${paymentsHtml}`;
              if (hutang.status !== 'paid') {
                const bayarBtn = document.getElementById('mo-hutang-detail-bayar-btn');
                bayarBtn.style.display = '';
                bayarBtn.onclick = () => { cModal('mo-hutang-detail'); openBayar(id, sup, hutang.remaining_amount || 0); };
              }
            } catch {
              document.getElementById('mo-hutang-detail-body').innerHTML = '<div style="text-align:center;padding:24px;color:var(--accent2)">Gagal memuat detail.</div>';
            }
          }

          // Fix #9: Void GR — reverse stok, receipt tetap tersimpan
          async function voidGR(purchaseId, receiptId) {
            showConfirm(
              'Void Receipt',
              'Void receipt ini? Stok akan dikurangi kembali sesuai qty yang pernah diterima, sementara receipt tetap tersimpan sebagai audit trail.',
              async () => {
                try {
                  await api('DELETE', `/purchases/${purchaseId}/receipts/${receiptId}`, { reason: 'Dibatalkan dari UI Pengadaan' });
                  await Promise.all([loadPurchases(), loadAll()]);
                  rPengadaan();
                  rDB();
                  toast('Receipt di-void, stok dikembalikan');
                  openPODetail(purchaseId);
                } catch (e) { toast(e.message || 'Gagal void receipt', 'error'); }
              },
              'Void'
            );
          }

          window.addEventListener('resize', () => { });
          document.addEventListener('visibilitychange', async () => {
            if (document.visibilityState === 'visible' && currentEmail) {
              // Refresh token dulu sebelum loadAll — cegah 401 setelah sleep/idle
              const r = await doRefresh();
              if (r === 'expired') {
                // Refresh token mungkin hilang (session cookie, tab discard) —
                // fallback ke /auth/me sebelum memutuskan logout
                try {
                  const meRes = await fetch(WORKER_URL + '/auth/me', {
                    credentials: 'include',
                    headers: authHeaders(),
                  });
                  if (!meRes.ok) { showLogin(); return; }
                  const meData = await meRes.json();
                  currentEmail     = meData.email;
                  _currentUserId   = meData.userId || meData.id || '';
                  _userRole        = meData.role   || 'cs';
                  _userNama        = meData.nama   || meData.email;
                  _userPermissions = meData.permissions || _DEFAULT_PERMISSIONS[_userRole] || ['dashboard'];
                } catch { showLogin(); return; }
              }
              startRefreshTimer(); // reset timer dari sekarang
              loadAll().then(() => {
                const p = document.querySelector('.page.on')?.id;
                if (p === 'page-dash') rDash();
                else if (p === 'page-database') {
                  buildPills();
                  rDB();
                } else if (p === 'page-supplier') rSup();
                else if (p === 'page-produk') rProd();
                else if (p === 'page-pelanggan') rCust();
                else if (p === 'page-pengadaan') {
                  Promise.all([loadPurchases(), loadHutang()]).then(() => {
                    rPengadaan();
                    rHutang();
                    rPengSummary();
                  });
                }
                else if (p === 'page-keuangan') switchKeuTab(_keuView || _finTab);
                else if (p === 'page-penjualan') loadAndRenderOrders();
                else if (p === 'page-timeline') loadTimelineOrders().then(rTimeline);
              });
            }
          });
