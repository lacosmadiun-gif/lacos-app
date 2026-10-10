          // ── P&L COMPARATIVE (Laba-Rugi Komparasi) ──
          // Backend (GET /finance/pl-comparative?period1=YYYY-MM&period2=YYYY-MM):
          //   { period1, period2, label1, label2, revenue, hpp, laba_kotor, beban, laba_bersih, margin_pct,
          //     rows: [{ kode, nama, kelompok: 'pendapatan'|'hpp'|'beban', period1, period2, variance,
          //              variance_pct|null }], ada_data: { period1, period2 } }
          // Bulan utama (period2) mengikuti tanggal akhir bar periode; pembandingnya bulan sebelumnya
          // (bawaan) atau bulan yang sama tahun lalu. Data jurnal baru ada mulai Agustus 2026, jadi
          // pembanding "tahun lalu" baru berisi mulai Agustus 2027 — layar memberi tahu, bukan menampilkan 0.
          let FIN_PL_COMPARATIVE = null; // raw response object
          let _plCompPeriod1 = null;
          let _plCompPeriod2 = null;
          let _plCompPreset = 'mom';     // 'mom' | 'yoy' | null (bulan dipilih sendiri)
          let _plCompReqId = 0;

          /** "2026-10" digeser n bulan → "2026-09" (n = -1) */
          function _plCompGeser(ym, n) {
            const [y, m] = String(ym).split('-').map(Number);
            const total = y * 12 + (m - 1) + n;
            return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
          }

          /** Bulan utama dari tanggal akhir bar periode (atau bulan ini, WIB) + pembanding sesuai preset. */
          function _plCompSiapkanBulan() {
            const to = document.getElementById('fin-to')?.value
              || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
            _plCompPeriod2 = String(to).slice(0, 7);
            if (_plCompPreset === 'yoy') _plCompPeriod1 = _plCompGeser(_plCompPeriod2, -12);
            else if (_plCompPreset === 'mom' || !_plCompPeriod1) _plCompPeriod1 = _plCompGeser(_plCompPeriod2, -1);
          }

          async function loadFinPLComparative(period1 = _plCompPeriod1, period2 = _plCompPeriod2) {
            if (!period1 || !period2) return;
            const reqId = ++_plCompReqId;
            try {
              const d = await api('GET', `/finance/pl-comparative?period1=${period1}&period2=${period2}`);
              if (reqId !== _plCompReqId) return;
              FIN_PL_COMPARATIVE = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
            } catch (e) {
              if (reqId !== _plCompReqId) return;
              console.error('Error loading P&L comparative:', e);
              FIN_PL_COMPARATIVE = null;
            }
          }

          function _plCompMuatUlang() {
            const reqId = _plCompReqId + 1;
            loadFinPLComparative(_plCompPeriod1, _plCompPeriod2).then(() => {
              if (reqId === _plCompReqId && _finTab === 'pl-comparative') rFinPLComparative();
            });
          }

          function setPlCompPeriod(field, val) {
            if (!val) return;
            if (field === 'period1') { _plCompPeriod1 = val; _plCompPreset = null; }
            else {
              _plCompPeriod2 = val;
              if (_plCompPreset === 'yoy') _plCompPeriod1 = _plCompGeser(val, -12);
              else if (_plCompPreset === 'mom') _plCompPeriod1 = _plCompGeser(val, -1);
            }
            if (_plCompPeriod1 && _plCompPeriod2) _plCompMuatUlang();
          }

          function setPlCompPreset(preset) {
            _plCompPreset = preset;
            if (!_plCompPeriod2) _plCompSiapkanBulan();
            _plCompPeriod1 = _plCompGeser(_plCompPeriod2, preset === 'yoy' ? -12 : -1);
            _plCompMuatUlang();
          }

          function _plCompPemilih(id, judul) {
            return `
              <div>
                <label class="plc-label">${judul}</label>
                <div class="dp-wrap" id="${id}-wrap">
                  <div class="dp-trigger" id="${id}-trigger" onclick="dpToggle('${id}')">
                    <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>
                    <span class="dp-val" id="${id}-label">Pilih bulan</span>
                  </div>
                  <input type="hidden" id="${id}" value="${esc((id.endsWith('1') ? _plCompPeriod1 : _plCompPeriod2) || '')}">
                </div>
              </div>`;
          }

          function rFinPLComparative() {
            const cont = document.getElementById('laporan-cont');
            if (!cont) return;
            const d = FIN_PL_COMPARATIVE;

            const kepala = `
              <div class="plc-kepala">
                ${_plCompPemilih('pl-comp-period2', 'Bulan')}
                ${_plCompPemilih('pl-comp-period1', 'Dibandingkan dengan')}
              </div>
              <div class="plc-preset">
                <button type="button" class="keu-fchip${_plCompPreset === 'mom' ? ' on' : ''}" onclick="setPlCompPreset('mom')">vs bulan sebelumnya</button>
                <button type="button" class="keu-fchip${_plCompPreset === 'yoy' ? ' on' : ''}" onclick="setPlCompPreset('yoy')">vs bulan sama tahun lalu</button>
              </div>`;

            const pasangPemilih = () => {
              dpInitFromEl('pl-comp-period1', { ph: 'Pilih bulan', monthOnly: true, onChange: v => setPlCompPeriod('period1', v) });
              dpInitFromEl('pl-comp-period2', { ph: 'Pilih bulan', monthOnly: true, onChange: v => setPlCompPeriod('period2', v) });
            };

            if (!d) {
              cont.innerHTML = `<div class="plc-wrap">${kepala}<div class="empty-state"><p>Pilih kedua bulan untuk membandingkan laba rugi</p></div></div>`;
              pasangPemilih();
              return;
            }

            const label1 = d.label1 || d.period1;
            const label2 = d.label2 || d.period2;
            const rows = Array.isArray(d.rows) ? d.rows : [];
            const pctTeks = (p1, p2) => {
              if (Math.abs(p1) <= 0.001) return '—';
              const v = ((p2 - p1) / Math.abs(p1)) * 100;
              return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
            };
            // Biaya naik = buruk; pendapatan/laba naik = baik.
            const kelasVar = (selisih, biaya) => {
              if (Math.abs(selisih) < 0.5) return '';
              return (biaya ? selisih < 0 : selisih > 0) ? 'plc-baik' : 'plc-buruk';
            };
            const baris = (label, p1, p2, { biaya = false, kode = '', gaya = 'item' } = {}) => {
              const selisih = p2 - p1;
              return `
                <tr class="plc-${gaya}">
                  <td>${kode ? `<span class="plc-kode">${esc(kode)}</span>` : ''}${esc(label)}</td>
                  <td class="u-tr">${idr(p1)}</td>
                  <td class="u-tr">${idr(p2)}</td>
                  <td class="u-tr ${kelasVar(selisih, biaya)}">${selisih > 0 ? '+' : ''}${idr(selisih)}</td>
                  <td class="u-tr ${kelasVar(selisih, biaya)}">${pctTeks(p1, p2)}</td>
                </tr>`;
            };
            const seksi = (judul) => `<tr class="plc-seksi"><td colspan="5">${esc(judul)}</td></tr>`;
            const kelompok = (k, judul, totalLabel, biaya) => {
              const isi = rows.filter(x => x.kelompok === k);
              const t1 = isi.reduce((s, x) => s + (Number(x.period1) || 0), 0);
              const t2 = isi.reduce((s, x) => s + (Number(x.period2) || 0), 0);
              const html = seksi(judul)
                + (isi.length
                  ? isi.map(x => baris(x.nama, Number(x.period1) || 0, Number(x.period2) || 0, { biaya, kode: x.kode })).join('')
                  : '<tr><td colspan="5" class="plc-kosong">Tidak ada</td></tr>')
                + baris(totalLabel, t1, t2, { biaya, gaya: 'subtotal' });
              return { html, t1, t2 };
            };

            const pd = kelompok('pendapatan', 'Pendapatan', 'Total pendapatan', false);
            const hp = kelompok('hpp', 'Harga Pokok Penjualan (HPP)', 'Total HPP', true);
            const bb = kelompok('beban', 'Beban Operasional', 'Total beban operasional', true);
            const lk1 = pd.t1 - hp.t1, lk2 = pd.t2 - hp.t2;
            const lb1 = lk1 - bb.t1, lb2 = lk2 - bb.t2;
            const m1 = pd.t1 > 0 ? (lb1 / pd.t1) * 100 : 0;
            const m2 = pd.t2 > 0 ? (lb2 / pd.t2) * 100 : 0;
            const dm = m2 - m1;

            const tanpaData = [['period1', label1], ['period2', label2]]
              .filter(([k]) => d.ada_data && d.ada_data[k] === false)
              .map(([, l]) => `<div class="plc-info">Belum ada jurnal di <b>${esc(l)}</b> — data keuangan di aplikasi dimulai Agustus 2026, jadi kolom itu masih kosong.</div>`)
              .join('');

            cont.innerHTML = `
              <div class="plc-wrap">
                ${kepala}
                ${tanpaData}
                <div class="plc-tabel">
                  <table>
                    <thead>
                      <tr>
                        <th>Akun</th>
                        <th class="u-tr">${esc(label1)}</th>
                        <th class="u-tr">${esc(label2)}</th>
                        <th class="u-tr">Selisih (Rp)</th>
                        <th class="u-tr">Selisih (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${pd.html}
                      ${hp.html}
                      ${baris('Laba kotor', lk1, lk2, { gaya: 'total' })}
                      ${bb.html}
                      ${baris('Laba bersih', lb1, lb2, { gaya: 'total' })}
                      <tr class="plc-margin">
                        <td>Margin bersih</td>
                        <td class="u-tr">${m1.toFixed(1)}%</td>
                        <td class="u-tr">${m2.toFixed(1)}%</td>
                        <td class="u-tr ${kelasVar(dm, false)}">${dm > 0 ? '+' : ''}${dm.toFixed(1)} pp</td>
                        <td class="u-tr">—</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>`;
            pasangPemilih();
          }
