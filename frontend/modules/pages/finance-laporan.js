          // ── Laba Rugi (incl. toggle Per Bulan) ─────────────────────────────────
          let _plMode = 'ringkas';

          function _switchPlMode(mode) {
            _plMode = mode;
            const body = document.getElementById('laporan-body');
            if (!body) return;
            if (mode === 'bulanan' && !FIN_PL_AGGREGATE.length) {
              body.innerHTML = rFinPL(_finData);
              const from = document.getElementById('fin-from')?.value;
              const to = document.getElementById('fin-to')?.value;
              loadFinPLAggregate(from, to).then(() => { body.innerHTML = rFinPL(_finData); });
            } else {
              body.innerHTML = rFinPL(_finData);
            }
          }

          function rFinPL(d) {
            // Toggle Ringkas/Per Bulan pakai class .keu-fchip yang sudah dipakai di halaman
            // ini (period filter) — dulu inline style sendiri dgn token warna yang gak ada
            // (var(--acc)/var(--surface)), sekarang reuse komponen yang sudah benar.
            const toggle = `<div style="display:flex;gap:4px;align-items:center">
              <button class="keu-fchip${_plMode === 'ringkas' ? ' on' : ''}" onclick="_switchPlMode('ringkas')">Ringkas</button>
              <button class="keu-fchip${_plMode === 'bulanan' ? ' on' : ''}" onclick="_switchPlMode('bulanan')">Per Bulan</button>
              <button class="btn btn-ghost btn-sm" style="margin-left:6px" onclick="openPLDetail()">Lihat Detail</button>
            </div>`;
            const header = `<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px 0">\
<div class="u-t13 u-fw700">Laporan Laba Rugi</div>${toggle}</div>`;

            if (_plMode === 'bulanan') {
              if (!FIN_PL_AGGREGATE.length) {
                return `<div class="card stagger">${header}<div style="padding:28px;text-align:center;color:var(--text3)">Memuat...</div></div>`;
              }
              let cumRev = 0, cumCogs = 0, cumOpExp = 0;
              const monthRows = FIN_PL_AGGREGATE.map(row => {
                cumRev  += (row.revenue || 0);
                cumCogs += (row.cogs || 0);
                cumOpExp += (row.operating_expense || 0);
                const gross  = (row.revenue || 0) - (row.cogs || 0);
                const net    = gross - (row.operating_expense || 0);
                const ytdNet = (cumRev - cumCogs) - cumOpExp;
                const nc = net > 0 ? 'var(--success-bright)' : net < 0 ? 'var(--danger-soft)' : 'var(--text2)';
                return `<tr style="border-bottom:1px solid var(--border)">
                  <td style="padding:10px 14px;font-weight:600">${esc(row.period || '-')}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--success-bright);font-weight:600">${finRp(row.revenue||0)}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--danger-soft)">${finRp(row.cogs||0)}</td>
                  <td style="padding:10px 14px;text-align:right">${finRp(gross)}</td>
                  <td style="padding:10px 14px;text-align:right">${finRp(row.operating_expense||0)}</td>
                  <td style="padding:10px 14px;text-align:right;color:${nc};font-weight:700">${finRp(net)}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2)">${finRp(cumRev)}</td>
                  <td style="padding:10px 14px;text-align:right;color:var(--text2);font-weight:600">${finRp(ytdNet)}</td>
                </tr>`;
              }).join('');
              const th = s => `<th style="padding:10px 14px;text-align:right;color:var(--text3);font-size:11px;font-weight:700;text-transform:uppercase">${s}</th>`;
              return `<div class="card stagger">${header}
                <div style="overflow-x:auto;padding-top:12px">
                  <table style="min-width:700px">
                    <thead><tr style="background:var(--card2);border-bottom:2px solid var(--border2)">
                      <th style="padding:10px 14px;font-size:11px">Periode</th>
                      ${th('Pendapatan')}${th('HPP')}${th('Laba Kotor')}${th('Beban Operasional')}${th('Laba Bersih')}${th('YTD Pendapatan')}${th('YTD Laba Bersih')}
                    </tr></thead>
                    <tbody>${monthRows}</tbody>
                  </table>
                </div>
              </div>`;
            }

            // Ringkas view
            const rp = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
            const net = (d.pendapatan || 0) - (d.totalBeban || 0);
            const netColor = net >= 0 ? 'var(--success-bright)' : 'var(--accent2)';
            // KPI tile (var(--card2), rounded) — dulu flex-row dgn divider garis, sekarang
            // konsisten dgn pola tile yang dipakai di dashboard/settings/calculator.
            const kpiTile = (label, val, color) => `<div style="background:var(--card2);border-radius:10px;padding:12px">
              <div style="font-size:9.5px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">${label}</div>
              <div style="font-size:17px;font-weight:800;color:${color}">${val}</div>
            </div>`;
            const cards = `<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:14px 16px">
              ${kpiTile('Total Masuk', rp(d.pendapatan), 'var(--success-bright)')}
              ${kpiTile('Total Keluar', rp(d.totalBeban), 'var(--accent2)')}
              ${kpiTile('Net', rp(net), netColor)}
            </div>`;

            const plRow = (label, val, isBold, accent, isSubtotal) => {
              const s = isBold
                ? `border-top:2px solid var(--border2);padding:12px 16px;font-weight:800;font-size:14px;background:var(--card)`
                : isSubtotal
                  ? `border-top:1px solid var(--border2);padding:10px 16px;font-weight:700;background:var(--card)`
                  : `border-bottom:1px solid var(--border);padding:8px 16px`;
              return `<tr><td style="${s}">${label}</td><td style="${s};text-align:right;${accent||''}">${finRp(val)}</td></tr>`;
            };
            const plSec = lbl => `<tr><td colspan="2" style="padding:6px 16px 2px;font-size:10px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.6px;border-top:1px solid var(--border);background:var(--card2)">${lbl}</td></tr>`;

            const breakdown = d.bebanBreakdown || [];
            const hppRows  = breakdown.filter(b => b.kode === '5-1001' || b.kode === '5-1002');
            const opsRows  = breakdown.filter(b => b.kode !== '5-1001' && b.kode !== '5-1002');
            const labaKotor = (d.pendapatan || 0) - (d.bebanHPP || 0);

            const hppDetail  = hppRows.map(b => plRow(b.nama, b.nilai)).join('');
            const opsDetail  = opsRows.map(b => plRow(b.nama, b.nilai)).join('');

            const plTable = `<table><tbody>
              ${plSec('Pendapatan')}
              ${plRow('Total Penerimaan', d.pendapatan)}
              ${plSec('Beban Pokok Penjualan (HPP)')}
              ${hppDetail || plRow('HPP Penjualan', d.bebanHPP)}
              ${plRow('Total HPP', d.bebanHPP, false, 'color:var(--danger-soft)', true)}
              ${plRow('Laba Kotor', labaKotor, false, finColor(labaKotor), true)}
              ${plSec('Beban Operasional')}
              ${opsDetail || plRow('Beban Lainnya', d.bebanLain)}
              ${plRow('Total Beban Ops', d.bebanLain, false, 'color:var(--danger-soft)', true)}
              ${plRow('Laba Bersih', d.labaBersih, true, finColor(d.labaBersih))}
            </tbody></table>`;

            // Bar chart breakdown — all expense categories sorted by nilai desc
            const BAR_COLORS = ['#a78bfa','#60a5fa','#34d399','#fb923c','#f472b6','#facc15','#94a3b8','#2dd4bf','#c084fc','#f87171'];
            const breakdownRows = breakdown.filter(b => b.nilai > 0).map((b, i) => {
              const pct = d.totalBeban > 0 ? Math.round((b.nilai / d.totalBeban) * 100) : 0;
              const isHpp = b.kode === '5-1001' || b.kode === '5-1002';
              const color = isHpp ? '#a78bfa' : BAR_COLORS[(i + 2) % BAR_COLORS.length];
              return `<div style="margin-bottom:9px">
                <div style="display:flex;justify-content:space-between;margin-bottom:3px">
                  <span class="u-t12 u-text2">${esc(b.nama)}</span>
                  <span style="font-size:12px;font-weight:600;white-space:nowrap;margin-left:8px">${rp(b.nilai)} <span style="font-size:10px;color:var(--text3);font-weight:400">${pct}%</span></span>
                </div>
                <div style="height:5px;border-radius:3px;background:var(--border);overflow:hidden">
                  <div style="height:100%;width:${pct}%;background:${color};border-radius:3px"></div>
                </div>
              </div>`;
            }).join('');
            const breakdownSection = breakdownRows ? `<div style="padding:14px 16px;border-top:1px solid var(--border)">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:12px">Breakdown Pengeluaran</div>
              ${breakdownRows}
            </div>` : '';

            return `<div class="card stagger">${header}${cards}${plTable}${breakdownSection}</div>`;
          }

          // ── Modal Detail Laba Rugi — breakdown per kategori COA ASLI (parent_id di
          // chart_of_accounts), bukan format periodic-inventory textbook (Persediaan
          // Awal/Pembelian/Akhir) — sistem kita perpetual, HPP dijurnal langsung per
          // order selesai, jadi baris semacam itu gak ada datanya (lihat diskusi user).
          // Cuma nampilin apa yang beneran ada di jurnal.
          async function openPLDetail() {
            if (!_coaList.length) { try { _coaList = await api('GET', '/finance/coa'); } catch { } }
            const bodyEl = document.getElementById('mo-pl-detail-body');
            if (bodyEl) bodyEl.innerHTML = _rPLDetailBody(_finData || {});
            oModal('mo-pl-detail');
          }
          function closePLDetail() { cModal('mo-pl-detail'); }

          // Kategori parent (Beban Operasional/Overhead/SDM/dst) diambil dari relasi
          // parent_id COA asli — bukan ditebak dari nama, jadi selalu sinkron kalau COA
          // diubah/ditambah lewat menu COA.
          function _coaParentName(kode) {
            const acc = (_coaList || []).find(c => c.kode === kode);
            if (!acc || !acc.parent_id) return 'Lainnya';
            const parent = (_coaList || []).find(c => c.id === acc.parent_id);
            return parent?.nama || 'Lainnya';
          }

          function _rPLDetailBody(d) {
            const rp = n => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
            const lineRow = (label, val, faint) => `<div style="display:flex;justify-content:space-between;padding:${faint ? '3px 0' : '4px 0'};font-size:${faint ? '11.5px' : '12px'}">
              <span style="color:${faint ? 'var(--text3)' : 'var(--text2)'};${faint ? 'padding-left:8px' : ''}">${esc(label)}</span>
              <span style="color:${faint ? 'var(--text2)' : 'var(--text)'}">${rp(val)}</span>
            </div>`;
            const sectionLabel = (label, margin) => `<div style="font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin:${margin || '14px'} 0 4px">${esc(label)}</div>`;
            const totalRow = (label, val, color) => `<div style="display:flex;justify-content:space-between;padding:6px 0;margin-top:2px;border-top:1px solid var(--border);font-size:12.5px;font-weight:700">
              <span>${esc(label)}</span><span style="color:${color}">${rp(val)}</span>
            </div>`;
            const empty = (msg) => `<div style="font-size:11.5px;color:var(--text3);padding:4px 0">${msg}</div>`;

            const revBreakdown = d.pendapatanBreakdown || [];
            const revRows = revBreakdown.length ? revBreakdown.map(r => lineRow(r.nama, r.nilai)).join('') : empty('Tidak ada rincian');

            const bebanBreakdown = d.bebanBreakdown || [];
            const hppItems = bebanBreakdown.filter(b => b.kode === '5-1001' || b.kode === '5-1002');
            const hppRows = hppItems.length ? hppItems.map(b => lineRow(b.nama, b.nilai)).join('') : empty('Tidak ada rincian');

            const opsItems = bebanBreakdown.filter(b => b.kode !== '5-1001' && b.kode !== '5-1002');
            const groups = new Map();
            opsItems.forEach(b => {
              const cat = _coaParentName(b.kode);
              if (!groups.has(cat)) groups.set(cat, []);
              groups.get(cat).push(b);
            });
            const opsHtml = groups.size
              ? [...groups.entries()].map(([cat, items]) => sectionLabel(cat, '12px') + items.map(b => lineRow(b.nama, b.nilai, true)).join('')).join('')
              : empty('Tidak ada beban operasional pada periode ini');

            const labaKotor = (d.pendapatan || 0) - (d.bebanHPP || 0);
            const labaKotorColor = labaKotor >= 0 ? 'var(--success-bright)' : 'var(--danger-soft)';
            const labaBersihColor = (d.labaBersih || 0) >= 0 ? 'var(--success-bright)' : 'var(--danger-soft)';

            return `
              ${sectionLabel('Pendapatan', '10px')}
              ${revRows}
              ${totalRow('Total Pendapatan', d.pendapatan, 'var(--success-bright)')}

              ${sectionLabel('Harga Pokok Penjualan')}
              ${hppRows}
              ${totalRow('Total HPP', d.bebanHPP, 'var(--danger-soft)')}

              <div style="display:flex;justify-content:space-between;padding:9px 8px;margin:8px 0;border-top:1px solid var(--border2);border-bottom:1px solid var(--border2);font-size:13px;font-weight:800;background:var(--card2);border-radius:6px">
                <span>Laba Kotor</span><span style="color:${labaKotorColor}">${rp(labaKotor)}</span>
              </div>

              ${sectionLabel('Beban Operasional')}
              ${opsHtml}
              ${totalRow('Total Beban Operasional', d.bebanLain, 'var(--danger-soft)')}

              <div style="display:flex;justify-content:space-between;padding:10px 8px;margin-top:10px;border-radius:6px;background:var(--accent-dim);font-size:13.5px;font-weight:800">
                <span>Laba Bersih</span><span style="color:${labaBersihColor}">${rp(d.labaBersih)}</span>
              </div>
            `;
          }

          function rFinLedger(inflows, outflows) {
            const all = [
              ...(inflows || []).map(e => ({ ...e, tipe: 'inflow' })),
              ...(outflows || []).map(e => ({ ...e, tipe: 'outflow' })),
            ].sort((a, b) => (a.tanggal || '').localeCompare(b.tanggal || ''));
            if (!all.length) return '<div style="padding:24px;text-align:center;color:var(--text3)">Tidak ada transaksi.</div>';
            return `<div style="overflow-x:auto"><table style="min-width:500px">
        <thead><tr style="border-bottom:1px solid var(--border)">
          <th style="padding:8px 14px;font-size:11px">Tanggal</th>
          <th style="padding:8px 14px;font-size:11px">Keterangan</th>
          <th style="padding:8px 14px;text-align:right;font-size:11px">Masuk</th>
          <th style="padding:8px 14px;text-align:right;font-size:11px">Keluar</th>
        </tr></thead>
        <tbody>${all.map(e => `
          <tr style="border-bottom:1px solid var(--border)">
            <td style="padding:7px 14px;color:var(--text2);white-space:nowrap">${(e.tanggal || '').slice(0, 10)}</td>
            <td style="padding:7px 14px">${e.keterangan || '-'}</td>
            <td style="padding:7px 14px;text-align:right;color:var(--accent)">${e.tipe === 'inflow' ? finRp(e.nominal) : ''}</td>
            <td style="padding:7px 14px;text-align:right;color:var(--danger)">${e.tipe === 'outflow' ? finRp(e.nominal) : ''}</td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;
          }

          // ── Laba Rugi Per Order ──────────────────────────────────────────────────
          function rFinPLOrders(d) {
            const summaryCard = `
        <div class="card stagger" style="display:flex;gap:20px;flex-wrap:wrap;padding:14px 16px;margin-bottom:10px">
          <div><div class="u-t11 u-text3">Total Pendapatan</div><div style="font-size:15px;font-weight:700;color:var(--accent)">${finRp(d.totalPendapatan)}</div></div>
          <div><div class="u-t11 u-text3">Total HPP</div><div style="font-size:15px;font-weight:700">${finRp(d.totalHpp)}</div></div>
          <div><div class="u-t11 u-text3">Laba Kotor</div><div style="font-size:15px;font-weight:700;${finColor(d.totalLabaKotor)}">${finRp(d.totalLabaKotor)}</div></div>
          <div><div class="u-t11 u-text3">Margin Rata-rata</div><div style="font-size:15px;font-weight:700">${finPct(d.avgMarginPct)}</div></div>
          <div><div class="u-t11 u-text3">Jumlah Order</div><div style="font-size:15px;font-weight:700">${d.orders.length}</div></div>
        </div>`;
            if (!d.orders.length) {
              return summaryCard + '<div class="card stagger" style="padding:28px;text-align:center;color:var(--text3)">Tidak ada order selesai dalam periode ini.</div>';
            }
            return summaryCard + `
        <div class="card stagger">
          <div style="overflow-x:auto"><table style="min-width:600px">
            <thead><tr style="border-bottom:1px solid var(--border)">
              <th style="padding:8px 12px;font-size:11px">Order</th>
              <th style="padding:8px 12px;font-size:11px">Pelanggan</th>
              <th style="padding:8px 12px;font-size:11px">Selesai</th>
              <th style="padding:8px 12px;text-align:right;font-size:11px">Pendapatan</th>
              <th style="padding:8px 12px;text-align:right;font-size:11px">HPP</th>
              <th style="padding:8px 12px;text-align:right;font-size:11px">Laba Kotor</th>
              <th style="padding:8px 12px;text-align:right;font-size:11px">Margin</th>
            </tr></thead>
            <tbody>${d.orders.map(o => `
              <tr style="border-bottom:1px solid var(--border);cursor:pointer;transition:background .12s"
                  onclick="openOrderPLDetail('${o.orderId}')"
                  onmouseenter="this.style.background='var(--card)'" onmouseleave="this.style.background=''">
                <td style="padding:8px 12px;font-weight:600">${o.nomorOrder}</td>
                <td style="padding:8px 12px">${o.customerNama}</td>
                <td style="padding:8px 12px;color:var(--text2)">${o.tanggalSelesai || '-'}</td>
                <td style="padding:8px 12px;text-align:right;color:var(--accent)">${finRp(o.pendapatan)}</td>
                <td style="padding:8px 12px;text-align:right">${finRp(o.hpp)}</td>
                <td style="padding:8px 12px;text-align:right;font-size:12px;${finColor(o.labaKotor)}">${finRp(o.labaKotor)}</td>
                <td style="padding:8px 12px;text-align:right">${finPct(o.marginPct)}</td>
              </tr>`).join('')}
            </tbody>
            <tfoot><tr style="border-top:2px solid var(--border);background:var(--bg2)">
              <td colspan="3" style="padding:10px 12px;font-size:12px;font-weight:700">Total</td>
              <td style="padding:10px 12px;text-align:right;font-size:12px;font-weight:700;color:var(--accent)">${finRp(d.totalPendapatan)}</td>
              <td style="padding:10px 12px;text-align:right;font-size:12px;font-weight:700">${finRp(d.totalHpp)}</td>
              <td style="padding:10px 12px;text-align:right;font-size:12px;font-weight:700;${finColor(d.totalLabaKotor)}">${finRp(d.totalLabaKotor)}</td>
              <td style="padding:10px 12px;text-align:right;font-size:12px;font-weight:700">${finPct(d.avgMarginPct)}</td>
            </tr></tfoot>
          </table></div>
        </div>`;
          }

          // ── Detail Laba per Order (modal: ringkasan + jejak jurnal) ──────────────
          const _PL_JE_LABELS = {
            order_done:          'Pengakuan Pendapatan & HPP',
            order_payment:       'Pembayaran',
            order_ppn:           'PPN Keluaran',
            order_pph:           'PPh 23',
            order_vendor_jasa:   'Biaya Jasa Vendor',
            order_material_audit:'Koreksi Audit Material',
          };

          async function openOrderPLDetail(orderId) {
            const ord = (_finData?.orders || []).find(o => o.orderId === orderId);
            let ov = document.getElementById('modal-order-pl-detail');
            if (!ov) {
              ov = document.createElement('div');
              ov.className = 'overlay';
              ov.id = 'modal-order-pl-detail';
              ov.setAttribute('onclick', "if(event.target===this)cModal('modal-order-pl-detail')");
              document.body.appendChild(ov);
            }
            const head = ord ? `${ord.nomorOrder} — ${ord.customerNama}` : 'Detail Order';
            ov.innerHTML = `
              <div class="modal" style="width:680px;max-height:90vh;overflow:hidden;display:flex;flex-direction:column">
                <div class="mhd">
                  <span class="mtitle">${esc(head)}</span>
                  <button aria-label="Tutup" class="btn-icon" onclick="cModal('modal-order-pl-detail')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
                </div>
                <div class="mbd" id="opd-body" style="flex:1;overflow-y:auto">
                  <div style="padding:28px;text-align:center;color:var(--text3)">Memuat detail...</div>
                </div>
              </div>`;
            oModal('modal-order-pl-detail');
            try {
              const trail = await api('GET', `/finance/order/${orderId}/journal-trail`);
              document.getElementById('opd-body').innerHTML = _rOrderPLDetail(ord, trail);
            } catch (e) {
              document.getElementById('opd-body').innerHTML = `<div style="padding:24px;text-align:center;color:var(--danger)">Gagal memuat detail jurnal.</div>`;
            }
          }

          function _rOrderPLDetail(ord, trail) {
            const summary = ord ? `
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:0;border:1px solid var(--border);border-radius:var(--r-sm);overflow:hidden;margin-bottom:14px">
                <div style="padding:10px 12px;border-right:1px solid var(--border)"><div class="u-t10 u-text3 u-upper">Pendapatan</div><div style="font-size:14px;font-weight:700;color:var(--accent)">${finRp(ord.pendapatan)}</div></div>
                <div style="padding:10px 12px;border-right:1px solid var(--border)"><div class="u-t10 u-text3 u-upper">HPP</div><div style="font-size:14px;font-weight:700">${finRp(ord.hpp)}</div></div>
                <div style="padding:10px 12px;border-right:1px solid var(--border)"><div class="u-t10 u-text3 u-upper">Laba Kotor</div><div style="font-size:14px;font-weight:700;${finColor(ord.labaKotor)}">${finRp(ord.labaKotor)}</div></div>
                <div style="padding:10px 12px"><div class="u-t10 u-text3 u-upper">Margin</div><div style="font-size:14px;font-weight:700">${finPct(ord.marginPct)}</div></div>
              </div>` : '';

            const entries = (trail && Array.isArray(trail.entries)) ? trail.entries : [];
            if (!entries.length) {
              return summary + `<div style="padding:24px;text-align:center;color:var(--text3)">Belum ada jurnal untuk order ini.</div>`;
            }

            const entriesHtml = entries.map(e => {
              const label = _PL_JE_LABELS[e.source_type] || e.source_type || 'Jurnal';
              const lines = (e.lines || []).map(l => {
                const coa = l.chart_of_accounts || {};
                const d = Number(l.debit) || 0, k = Number(l.kredit) || 0;
                return `<tr style="border-bottom:1px solid var(--border)">
                  <td style="padding:6px 10px;font-size:11px;font-family:monospace;color:var(--text3)">${esc(coa.kode || '-')}</td>
                  <td style="padding:6px 10px">${esc(coa.nama || '-')}</td>
                  <td style="padding:6px 10px;text-align:right">${d > 0 ? finRp(d) : '-'}</td>
                  <td style="padding:6px 10px;text-align:right">${k > 0 ? finRp(k) : '-'}</td>
                </tr>`;
              }).join('');
              return `
                <div style="margin-bottom:12px;border:1px solid var(--border);border-radius:var(--r-sm);overflow:hidden">
                  <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:var(--bg2)">
                    <div><span class="u-t12 u-fw700">${esc(label)}</span>
                      <span style="font-size:11px;color:var(--text3);margin-left:8px">${esc((e.tanggal || '').slice(0,10))}</span></div>
                    <span style="font-size:10px;font-family:monospace;color:var(--text3)">${esc(e.nomor || '')}</span>
                  </div>
                  ${e.memo ? `<div style="padding:6px 12px;font-size:11px;color:var(--text2);border-bottom:1px solid var(--border)">${esc(e.memo)}</div>` : ''}
                  <table>
                    <thead><tr style="border-bottom:1px solid var(--border)">
                      <th style="padding:6px 10px">Kode</th>
                      <th style="padding:6px 10px">Akun</th>
                      <th style="padding:6px 10px;text-align:right">Debit</th>
                      <th style="padding:6px 10px;text-align:right">Kredit</th>
                    </tr></thead>
                    <tbody>${lines}</tbody>
                  </table>
                </div>`;
            }).join('');

            return `<div style="padding:16px">${summary}
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text3);margin-bottom:8px">Jejak Jurnal</div>
              ${entriesHtml}</div>`;
          }

          // ── Arus Kas ─────────────────────────────────────────────────────────────
          function rFinCashFlow(d) {
            return `
        <div class="card stagger" style="display:flex;gap:20px;flex-wrap:wrap;padding:14px 16px;margin-bottom:10px">
          <div><div class="u-t11 u-text3">Total Masuk</div><div style="font-size:15px;font-weight:700;color:var(--accent)">${finRp(d.totalInflow)}</div></div>
          <div><div class="u-t11 u-text3">Total Keluar</div><div style="font-size:15px;font-weight:700;color:var(--danger)">${finRp(d.totalOutflow)}</div></div>
          <div><div class="u-t11 u-text3">Net Cash Flow</div><div style="font-size:15px;font-weight:700;${finColor(d.totalNet)}">${finRp(d.totalNet)}</div></div>
        </div>
        <div class="card stagger">
          <div style="overflow-x:auto"><table style="min-width:500px">
            <thead><tr style="border-bottom:1px solid var(--border)">
              <th style="padding:8px 14px;font-size:11px">Periode</th>
              <th style="padding:8px 14px;text-align:right;font-size:11px">Masuk</th>
              <th style="padding:8px 14px;text-align:right;font-size:11px">Keluar</th>
              <th style="padding:8px 14px;text-align:right;font-size:11px">Net</th>
              <th style="padding:8px 14px;text-align:right;font-size:11px">Saldo Kumulatif</th>
            </tr></thead>
            <tbody>${(d.months || []).map(m => `
              <tr style="border-bottom:1px solid var(--border)">
                <td style="padding:8px 14px;font-weight:600">${m.label}</td>
                <td style="padding:8px 14px;text-align:right;color:var(--accent)">${finRp(m.inflow)}</td>
                <td style="padding:8px 14px;text-align:right;color:var(--danger)">${finRp(m.outflow)}</td>
                <td style="padding:8px 14px;text-align:right;font-size:12px;${finColor(m.net)}">${finRp(m.net)}</td>
                <td style="padding:8px 14px;text-align:right;font-size:12px;font-weight:600;${finColor(m.runningBalance)}">${finRp(m.runningBalance)}</td>
              </tr>`).join('')}
            </tbody>
            <tfoot><tr style="border-top:2px solid var(--border);background:var(--bg2)">
              <td style="padding:10px 14px;font-size:12px;font-weight:700">Total</td>
              <td style="padding:10px 14px;text-align:right;font-size:12px;font-weight:700;color:var(--accent)">${finRp(d.totalInflow)}</td>
              <td style="padding:10px 14px;text-align:right;font-size:12px;font-weight:700;color:var(--danger)">${finRp(d.totalOutflow)}</td>
              <td style="padding:10px 14px;text-align:right;font-size:12px;font-weight:700;${finColor(d.totalNet)}">${finRp(d.totalNet)}</td>
              <td></td>
            </tr></tfoot>
          </table></div>
        </div>`;
          }

          // ── Neraca ───────────────────────────────────────────────────────────────
          function rFinNeraca(d) {
            const row = (label, val, isBold, accent, indent) => {
              const base = isBold
                ? `border-top:2px solid var(--border);padding:12px 16px;font-weight:800;font-size:14px`
                : `border-bottom:1px solid var(--border);padding:8px ${indent ? '16px 8px 28px' : '16px'};font-size:13px`;
              return `<tr><td style="${base};color:${isBold?'var(--text)':'var(--text2)'}">${label}</td><td style="${base};text-align:right;${accent||''}">${finRp(val)}</td></tr>`;
            };
            const sectionHdr = label => `<div style="padding:10px 16px 4px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.5px">${label}</div>`;
            const selisihAbs = Math.abs(d.selisih || 0);
            const balanced = selisihAbs < 1;
            const balanceNote = balanced
              ? `<div style="padding:8px 16px;font-size:12px;color:var(--success);font-weight:600">Neraca seimbang</div>`
              : `<div style="padding:8px 16px;font-size:12px;color:var(--danger);font-weight:600">Selisih: ${finRp(selisihAbs)} — ada transaksi yang belum tercatat di jurnal</div>`;
            return `
        <div style="font-size:12px;color:var(--text3);text-align:right;margin-bottom:6px">Per tanggal: ${d.tanggal} &nbsp;|&nbsp; Laba periode: ${finRp(d.laba_periode)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start">
          <div>
            <div class="card stagger">
              ${sectionHdr('Aset')}
              <table>
                <tbody>
                  ${(d.aset||[]).map(a => row(a.nama, a.saldo, false, '', true)).join('')}
                  ${row('Total Aset', d.total_aset, true, 'color:var(--accent)')}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div class="card stagger" style="margin-bottom:10px">
              ${sectionHdr('Liabilitas')}
              <table>
                <tbody>
                  ${(d.liabilitas||[]).map(l => row(l.nama, l.saldo, false, '', true)).join('')}
                  ${row('Total Liabilitas', d.total_liabilitas, true, 'color:var(--danger)')}
                </tbody>
              </table>
            </div>
            <div class="card stagger">
              ${sectionHdr('Ekuitas')}
              <table>
                <tbody>
                  ${(d.ekuitas||[]).map(e => row(e.nama, e.saldo, false, '', true)).join('')}
                  ${row('Laba Periode', d.laba_periode, false, 'color:var(--accent)')}
                  ${row('Total Liabilitas + Ekuitas', d.total_liabilitas_ekuitas, true)}
                </tbody>
              </table>
              ${balanceNote}
            </div>
          </div>
        </div>`;
          }

          // ── PDF Export ───────────────────────────────────────────────────────────
          const _FIN_PDF_TITLES = {
            pl: 'Laporan Laba Rugi',
            'pl-orders': 'Laba Rugi per Order',
            cashflow: 'Laporan Arus Kas',
            neraca: 'Neraca',
            'pendapatan-kategori': 'Pendapatan per Kategori',
          };
          const _FIN_COA_TYPE_LABELS = { revenue: 'Pendapatan', expense: 'Beban', asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas' };

          function _finPdfNum(v) { return Number(v || 0) || 0; }
          function _finPdfPct(part, total) { return _finPdfNum(total) > 0 ? ((_finPdfNum(part) / _finPdfNum(total)) * 100).toFixed(1) + '%' : '0.0%'; }
          function _finPdfRows(v) { return Array.isArray(v) ? v : []; }
          function _finPdfCoaType(tipe) { return _FIN_COA_TYPE_LABELS[tipe] || tipe || '-'; }
          function _finPdfLineRow(row) {
            const saldo = _finPdfNum(row?.saldo);
            return { kode: row?.kode || '', nama: row?.nama || '-', saldo_raw: saldo, saldo: finRp(saldo) };
          }
          function _finPdfSumRows(rows, predicate) {
            return rows.filter(predicate).reduce((s, r) => s + _finPdfNum(r.saldo_raw), 0);
          }

          function _buildLaporanPdfData(d, from, to) {
            const tab = _finTab || 'pl';
            const periodText = tab === 'neraca' ? `Per tanggal: ${d?.tanggal || to || '-'}` : `${from || '-'} s/d ${to || '-'}`;
            const pendapatanRaw = _finPdfNum(d?.pendapatan ?? d?.totalPendapatan);
            const bebanHppRaw = _finPdfNum(d?.bebanHPP);
            const bebanLainRaw = _finPdfNum(d?.bebanLain);
            const totalBebanRaw = _finPdfNum(d?.totalBeban ?? (bebanHppRaw + bebanLainRaw));
            const labaBersihRaw = _finPdfNum(d?.labaBersih ?? (pendapatanRaw - totalBebanRaw));
            const rekapKategori = [
              { kategori: 'HPP Penjualan', raw: bebanHppRaw },
              { kategori: 'Beban Lain-lain', raw: bebanLainRaw },
            ].filter(r => r.raw || totalBebanRaw === 0).map(r => ({
              kategori: r.kategori,
              nominal: finRp(r.raw),
              nominal_raw: r.raw,
              pct: _finPdfPct(r.raw, totalBebanRaw),
            }));

            const byAccount = new Map();
            for (const e of _finPdfRows(d?.entries?.inflow)) {
              const key = e.account_id || '__none__';
              byAccount.set(key, (byAccount.get(key) || 0) + _finPdfNum(e.nominal));
            }
            const accountNames = Object.fromEntries((ACCOUNTS || []).map(a => [a.id, `${a.nama}${a.tipe ? ' (' + a.tipe + ')' : ''}`]));
            let rekapAkun = [...byAccount.entries()].sort((a, b) => b[1] - a[1]).map(([accountId, raw]) => ({
              akun: accountId === '__none__' ? 'Belum terhubung akun' : (accountNames[accountId] || 'Akun tidak dikenal'),
              nominal: finRp(raw),
              nominal_raw: raw,
              pct: _finPdfPct(raw, pendapatanRaw),
            }));
            if (!rekapAkun.length && pendapatanRaw > 0) rekapAkun = [{ akun: 'Total Penerimaan', nominal: finRp(pendapatanRaw), nominal_raw: pendapatanRaw, pct: '100.0%' }];

            const posRows = _finPdfRows(d?.rows).map(r => {
              const debitRaw = _finPdfNum(r.total_debit);
              const kreditRaw = _finPdfNum(r.total_kredit);
              const saldoRaw = _finPdfNum(r.saldo);
              return {
                tipe: r.tipe || '',
                tipe_label: _finPdfCoaType(r.tipe),
                kode: r.kode || '',
                nama: r.nama || '-',
                debit_raw: debitRaw,
                kredit_raw: kreditRaw,
                saldo_raw: saldoRaw,
                debit: finRp(debitRaw),
                kredit: finRp(kreditRaw),
                saldo: finRp(saldoRaw),
              };
            });
            const posTypeOrder = ['revenue', 'expense', 'asset', 'liability', 'equity'];
            const extraPosTypes = [...new Set(posRows.map(r => r.tipe).filter(t => t && !posTypeOrder.includes(t)))];
            const posGroups = [...posTypeOrder, ...extraPosTypes].map(tipe => {
              const rows = posRows.filter(r => r.tipe === tipe);
              if (!rows.length) return null;
              const totalDebit = rows.reduce((s, r) => s + r.debit_raw, 0);
              const totalKredit = rows.reduce((s, r) => s + r.kredit_raw, 0);
              const totalSaldo = rows.reduce((s, r) => s + r.saldo_raw, 0);
              return {
                tipe: _finPdfCoaType(tipe),
                tipe_key: tipe,
                rows,
                total_debit: finRp(totalDebit),
                total_debit_raw: totalDebit,
                total_kredit: finRp(totalKredit),
                total_kredit_raw: totalKredit,
                total_saldo: finRp(totalSaldo),
                total_saldo_raw: totalSaldo,
              };
            }).filter(Boolean);

            const orders = _finPdfRows(d?.orders).map(o => {
              const pendapatan = _finPdfNum(o.pendapatan);
              const hpp = _finPdfNum(o.hpp);
              const laba = _finPdfNum(o.labaKotor ?? o.laba);
              const margin = _finPdfNum(o.marginPct ?? o.margin_pct);
              const tanggal = o.tanggalSelesai || o.selesai || o.tanggal || '-';
              return {
                order_id: o.orderId || o.id || '',
                nomor: o.nomorOrder || o.nomor || o.nomor_order || '-',
                customer: o.customerNama || o.customer || o.customer_nama || '-',
                selesai: tanggal,
                tanggal,
                pendapatan_raw: pendapatan,
                hpp_raw: hpp,
                laba_raw: laba,
                pendapatan: finRp(pendapatan),
                hpp: finRp(hpp),
                laba: finRp(laba),
                laba_kotor: finRp(laba),
                margin: finPct(margin),
                margin_pct: finPct(margin),
              };
            });

            const months = _finPdfRows(d?.months).map(m => {
              const inflow = _finPdfNum(m.inflow);
              const outflow = _finPdfNum(m.outflow);
              const net = _finPdfNum(m.net);
              const saldo = _finPdfNum(m.runningBalance ?? m.saldo);
              return {
                period: m.period || '',
                label: m.label || m.periode || m.period || '-',
                periode: m.label || m.periode || m.period || '-',
                inflow_raw: inflow,
                outflow_raw: outflow,
                net_raw: net,
                saldo_raw: saldo,
                inflow: finRp(inflow),
                outflow: finRp(outflow),
                masuk: finRp(inflow),
                keluar: finRp(outflow),
                net: finRp(net),
                saldo: finRp(saldo),
                running_balance: finRp(saldo),
              };
            });

            const asetOld = d && !Array.isArray(d.aset) && typeof d.aset === 'object' ? d.aset : null;
            const liabilitasOld = d && !Array.isArray(d.liabilitas) && typeof d.liabilitas === 'object' ? d.liabilitas : null;
            const ekuitasOld = d && !Array.isArray(d.ekuitas) && typeof d.ekuitas === 'object' ? d.ekuitas : null;
            let asetRows = Array.isArray(d?.aset) ? d.aset.map(_finPdfLineRow) : [
              { kode: '1-1100', nama: 'Kas & Setara Kas', saldo_raw: _finPdfNum(asetOld?.kas), saldo: finRp(asetOld?.kas) },
              { kode: '1-1200', nama: 'Piutang Usaha', saldo_raw: _finPdfNum(asetOld?.piutangUsaha), saldo: finRp(asetOld?.piutangUsaha) },
              { kode: '1-1300', nama: 'Persediaan Bahan', saldo_raw: _finPdfNum(asetOld?.persediaan), saldo: finRp(asetOld?.persediaan) },
            ].filter(r => r.saldo_raw);
            let liabilitasRows = Array.isArray(d?.liabilitas) ? d.liabilitas.map(_finPdfLineRow) : [
              { kode: '2-1000', nama: 'Hutang Dagang', saldo_raw: _finPdfNum(liabilitasOld?.hutangDagang), saldo: finRp(liabilitasOld?.hutangDagang) },
            ].filter(r => r.saldo_raw);
            let ekuitasRows = Array.isArray(d?.ekuitas) ? d.ekuitas.map(_finPdfLineRow) : [
              { kode: '3-1000', nama: 'Modal / Ekuitas Bersih', saldo_raw: _finPdfNum(ekuitasOld?.modal), saldo: finRp(ekuitasOld?.modal) },
            ].filter(r => r.saldo_raw);
            const totalAsetRaw = _finPdfNum(d?.total_aset ?? asetOld?.totalAset ?? asetRows.reduce((s, r) => s + r.saldo_raw, 0));
            const totalLiabilitasRaw = _finPdfNum(d?.total_liabilitas ?? liabilitasOld?.totalLiabilitas ?? liabilitasRows.reduce((s, r) => s + r.saldo_raw, 0));
            const totalEkuitasRaw = _finPdfNum(d?.total_ekuitas ?? ekuitasOld?.totalEkuitas ?? ekuitasRows.reduce((s, r) => s + r.saldo_raw, 0));
            const labaPeriodeRaw = _finPdfNum(d?.laba_periode);
            const totalLiabEkuitasRaw = _finPdfNum(d?.total_liabilitas_ekuitas ?? (totalLiabilitasRaw + totalEkuitasRaw + labaPeriodeRaw));
            const selisihRaw = _finPdfNum(d?.selisih ?? (totalAsetRaw - totalLiabEkuitasRaw));
            if (!asetRows.length && totalAsetRaw) asetRows = [{ kode: '', nama: 'Total Aset', saldo_raw: totalAsetRaw, saldo: finRp(totalAsetRaw) }];
            if (!liabilitasRows.length && totalLiabilitasRaw) liabilitasRows = [{ kode: '', nama: 'Total Liabilitas', saldo_raw: totalLiabilitasRaw, saldo: finRp(totalLiabilitasRaw) }];
            if (!ekuitasRows.length && totalEkuitasRaw) ekuitasRows = [{ kode: '', nama: 'Total Ekuitas', saldo_raw: totalEkuitasRaw, saldo: finRp(totalEkuitasRaw) }];

            const kasRaw = asetOld?.kas ?? _finPdfSumRows(asetRows, r => /^1-11/.test(String(r.kode || '')) || /kas|bank|rekening|tunai|cash|wallet|dompet|bca|bri|mandiri|bni|dana|gopay|ovo|shopee|linkaja/i.test(String(r.nama || '')));
            const piutangRaw = asetOld?.piutangUsaha ?? _finPdfSumRows(asetRows, r => /^1-12/.test(String(r.kode || '')) || /piutang/i.test(String(r.nama || '')));
            const persediaanRaw = asetOld?.persediaan ?? _finPdfSumRows(asetRows, r => /^1-13/.test(String(r.kode || '')) || /persediaan|stok|inventory|bahan/i.test(String(r.nama || '')));
            const hutangRaw = liabilitasOld?.hutangDagang ?? (_finPdfSumRows(liabilitasRows, r => /hutang|utang/i.test(String(r.nama || ''))) || totalLiabilitasRaw);
            const modalRaw = ekuitasOld?.modal ?? totalEkuitasRaw;
            const balanceNote = tab === 'neraca'
              ? (Math.abs(selisihRaw) < 1 ? 'Neraca seimbang' : `Selisih: ${finRp(Math.abs(selisihRaw))} - ada transaksi yang belum tercatat di jurnal`)
              : '';

            return {
              laporan_type: tab,
              finTab: tab,
              judul: _FIN_PDF_TITLES[tab] || 'Laporan Keuangan',
              periode: periodText,
              tanggal_cetak: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }),
              operator: currentEmail || _userNama || '',
              pendapatan: finRp(pendapatanRaw), pendapatan_raw: pendapatanRaw,
              beban_hpp: finRp(bebanHppRaw), beban_hpp_raw: bebanHppRaw,
              beban_pembelian: finRp(d?.bebanPembelian), beban_pembelian_raw: _finPdfNum(d?.bebanPembelian),
              beban_hutang: finRp(d?.bebanHutang), beban_hutang_raw: _finPdfNum(d?.bebanHutang),
              beban_lain: finRp(bebanLainRaw), beban_lain_raw: bebanLainRaw,
              total_beban: finRp(totalBebanRaw), total_beban_raw: totalBebanRaw,
              laba_bersih: finRp(labaBersihRaw), laba_bersih_raw: labaBersihRaw,
              total_masuk: finRp(pendapatanRaw), total_masuk_raw: pendapatanRaw,
              total_keluar: finRp(totalBebanRaw), total_keluar_raw: totalBebanRaw,
              net: finRp(labaBersihRaw), net_raw: labaBersihRaw,
              rekap_kategori: rekapKategori,
              rekap_akun: rekapAkun,
              rows: posRows,
              pos_akun_rows: posRows,
              pos_akun_groups: posGroups,
              orders,
              pl_orders: orders,
              total_pendapatan: finRp(d?.totalPendapatan), total_pendapatan_raw: _finPdfNum(d?.totalPendapatan),
              total_omzet: finRp(d?.totalPendapatan),
              total_hpp: finRp(d?.totalHpp), total_hpp_raw: _finPdfNum(d?.totalHpp),
              total_laba: finRp(d?.totalLabaKotor), total_laba_raw: _finPdfNum(d?.totalLabaKotor),
              total_laba_kotor: finRp(d?.totalLabaKotor), total_laba_kotor_raw: _finPdfNum(d?.totalLabaKotor),
              avg_margin: finPct(d?.avgMarginPct),
              months,
              cashflow_months: months,
              // Per Kategori: dua tingkat diratakan jadi satu daftar baris supaya
              // template PDF cukup melooping sekali. `is_bucket` menandai baris
              // judul bucket agar bisa ditebalkan tanpa perlu struktur bersarang.
              kategori_rows: (() => {
                const dk = (typeof FIN_PENDAPATAN_KATEGORI !== 'undefined' && FIN_PENDAPATAN_KATEGORI) || null;
                if (!dk || !Array.isArray(dk.buckets)) return [];
                const out = [];
                for (const b of dk.buckets) {
                  out.push({ is_bucket: true, label: `${b.coa_kode} ${b.coa_nama}`,
                             nilai: finRp(b.total), nilai_raw: _finPdfNum(b.total),
                             persen: _finPdfPct(b.total, dk.total) });
                  for (const r of (b.rincian || [])) {
                    if (r.kategori === '(tanpa kategori)') continue;
                    out.push({ is_bucket: false, label: r.kategori,
                               nilai: finRp(r.nilai), nilai_raw: _finPdfNum(r.nilai),
                               persen: _finPdfPct(r.nilai, dk.total) });
                  }
                }
                return out;
              })(),
              kategori_total: finRp((typeof FIN_PENDAPATAN_KATEGORI !== 'undefined' && FIN_PENDAPATAN_KATEGORI?.total) || 0),
              total_inflow: finRp(d?.totalInflow), total_inflow_raw: _finPdfNum(d?.totalInflow),
              total_outflow: finRp(d?.totalOutflow), total_outflow_raw: _finPdfNum(d?.totalOutflow),
              total_net: finRp(d?.totalNet), total_net_raw: _finPdfNum(d?.totalNet),
              net_total: finRp(d?.totalNet), net_total_raw: _finPdfNum(d?.totalNet),
              kas: finRp(kasRaw), aset_kas: finRp(kasRaw),
              piutang: finRp(piutangRaw), aset_piutang: finRp(piutangRaw),
              persediaan: finRp(persediaanRaw), aset_persediaan: finRp(persediaanRaw),
              total_aset: finRp(totalAsetRaw), total_aset_raw: totalAsetRaw,
              aset: asetRows,
              aset_rows: asetRows,
              hutang_dagang: finRp(hutangRaw), hutang_dagang_raw: hutangRaw,
              total_liabilitas: finRp(totalLiabilitasRaw), total_liabilitas_raw: totalLiabilitasRaw,
              liabilitas: liabilitasRows,
              liabilitas_rows: liabilitasRows,
              modal: finRp(modalRaw), modal_raw: modalRaw,
              ekuitas: finRp(modalRaw),
              total_ekuitas: finRp(totalEkuitasRaw), total_ekuitas_raw: totalEkuitasRaw,
              ekuitas_rows: ekuitasRows,
              laba_periode: finRp(labaPeriodeRaw), laba_periode_raw: labaPeriodeRaw,
              total_liabilitas_ekuitas: finRp(totalLiabEkuitasRaw), total_liabilitas_ekuitas_raw: totalLiabEkuitasRaw,
              selisih: finRp(selisihRaw), selisih_raw: selisihRaw,
              balance_note: balanceNote,
            };
          }

          async function exportLaporanPDF() {
            if (!_finData) { toast('Muat data dulu sebelum export.', 'error'); return; }
            const from = document.getElementById('fin-from')?.value || '';
            const to = document.getElementById('fin-to')?.value || '';
            const data = _buildLaporanPdfData(_finData, from, to);
            const pdfType = _FIN_PDF_TEMPLATE_BY_TAB[_finTab] || 'laporan_keuangan';
            const fname = `laporan-${_finTab}-${new Date().toISOString().slice(0, 10)}.pdf`;
            await generatePdf(pdfType, data, fname, async () => {
              await generatePdf('laporan_keuangan', data, fname, _exportLaporanPDFLegacy);
            });
          }

          async function _exportLaporanPDFLegacy() {
            if (!_finData) { toast('Muat data dulu sebelum export.', 'error'); return; }
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.JSPDF);
            await AppModuleLoader.ensureLib(APP_CDN_LIBS.JSPDF_AUTO);
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
            const margin = 14;
            const W = 210 - margin * 2;
            let y = 18;
            const from = document.getElementById('fin-from')?.value || '';
            const to = document.getElementById('fin-to')?.value || '';

            const pdfData = _buildLaporanPdfData(_finData, from, to);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Lacos WebApp', margin, y); y += 7;
            doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(pdfData.judul || 'Laporan Keuangan', margin, y); y += 5;
            doc.setFontSize(8);
            doc.text(pdfData.periode || `Periode: ${from} s/d ${to}`, margin, y); y += 5;
            doc.setDrawColor(180); doc.line(margin, y, margin + W, y); y += 5;

            if (_finTab === 'pl') {
              doc.autoTable({
                startY: y, margin: { left: margin, right: margin },
                body: [
                  [{ content: 'PENDAPATAN', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } }],
                  ['Total Penerimaan', pdfData.pendapatan],
                  [{ content: 'BEBAN', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } }],
                  ['HPP Penjualan', pdfData.beban_hpp],
                  ['Beban Lainnya', pdfData.beban_lain],
                  ['Total Beban', pdfData.total_beban],
                  [{ content: 'LABA BERSIH', styles: { fontStyle: 'bold' } }, { content: pdfData.laba_bersih, styles: { fontStyle: 'bold', halign: 'right' } }],
                ],
                theme: 'plain', styles: { fontSize: 10, cellPadding: 3 },
                columnStyles: { 1: { halign: 'right' } },
              });
            } else if (_finTab === 'pl-orders') {
              doc.autoTable({
                startY: y, margin: { left: margin, right: margin },
                head: [['Order', 'Pelanggan', 'Selesai', 'Pendapatan', 'HPP', 'Laba Kotor', 'Margin']],
                body: pdfData.orders.map(o => [o.nomor, o.customer, o.selesai, o.pendapatan, o.hpp, o.laba_kotor, o.margin]),
                foot: [['TOTAL', '', '', pdfData.total_pendapatan, pdfData.total_hpp, pdfData.total_laba_kotor, pdfData.avg_margin]],
                theme: 'striped', styles: { fontSize: 8, cellPadding: 2 },
                headStyles: { fillColor: [50, 50, 50] }, footStyles: { fillColor: [220, 220, 220], fontStyle: 'bold' },
                columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
              });
            } else if (_finTab === 'cashflow') {
              doc.autoTable({
                startY: y, margin: { left: margin, right: margin },
                head: [['Periode', 'Masuk', 'Keluar', 'Net', 'Saldo Kumulatif']],
                body: pdfData.months.map(m => [m.label, m.inflow, m.outflow, m.net, m.saldo]),
                foot: [['TOTAL', pdfData.total_inflow, pdfData.total_outflow, pdfData.net_total, '']],
                theme: 'striped', styles: { fontSize: 9, cellPadding: 3 },
                headStyles: { fillColor: [50, 50, 50] }, footStyles: { fillColor: [220, 220, 220], fontStyle: 'bold' },
                columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
              });
            } else if (_finTab === 'pendapatan-kategori') {
              doc.autoTable({
                startY: y, margin: { left: margin, right: margin },
                head: [['Bucket / Kategori', 'Nilai', '% dari Total']],
                body: pdfData.kategori_rows.map(r => [
                  r.is_bucket ? r.label : `    ${r.label}`,
                  r.nilai,
                  r.persen,
                ]),
                foot: [['TOTAL PENDAPATAN', pdfData.kategori_total, '100.0%']],
                theme: 'striped', styles: { fontSize: 9, cellPadding: 3 },
                headStyles: { fillColor: [50, 50, 50] },
                footStyles: { fillColor: [220, 220, 220], fontStyle: 'bold' },
                columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
                // Baris bucket ditebalkan supaya hierarkinya tetap terbaca
                // walau tabelnya rata satu tingkat.
                didParseCell: (data) => {
                  if (data.section !== 'body') return;
                  if (pdfData.kategori_rows[data.row.index]?.is_bucket) {
                    data.cell.styles.fontStyle = 'bold';
                  }
                },
              });
            } else if (_finTab === 'neraca') {
              const body = [
                [{ content: 'ASET', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } }],
                ...pdfData.aset_rows.map(r => [r.nama, r.saldo]),
                [{ content: 'Total Aset', styles: { fontStyle: 'bold' } }, { content: pdfData.total_aset, styles: { fontStyle: 'bold', halign: 'right' } }],
                [{ content: '', colSpan: 2 }],
                [{ content: 'LIABILITAS', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } }],
                ...pdfData.liabilitas_rows.map(r => [r.nama, r.saldo]),
                [{ content: 'Total Liabilitas', styles: { fontStyle: 'bold' } }, { content: pdfData.total_liabilitas, styles: { fontStyle: 'bold', halign: 'right' } }],
                [{ content: '', colSpan: 2 }],
                [{ content: 'EKUITAS', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } }],
                ...pdfData.ekuitas_rows.map(r => [r.nama, r.saldo]),
                ['Laba Periode', pdfData.laba_periode],
                [{ content: 'Total Liabilitas + Ekuitas', styles: { fontStyle: 'bold' } }, { content: pdfData.total_liabilitas_ekuitas, styles: { fontStyle: 'bold', halign: 'right' } }],
                [{ content: pdfData.balance_note || '', colSpan: 2, styles: { textColor: Math.abs(pdfData.selisih_raw || 0) < 1 ? [22, 163, 74] : [220, 38, 38] } }],
              ];
              doc.autoTable({
                startY: y, margin: { left: margin, right: margin },
                body,
                theme: 'plain', styles: { fontSize: 10, cellPadding: 3 },
                columnStyles: { 1: { halign: 'right' } },
              });
            }

            doc.save(`laporan-${_finTab}-${new Date().toISOString().slice(0, 10)}.pdf`);
          }
