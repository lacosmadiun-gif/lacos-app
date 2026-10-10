          // === JURNAL ===

          let _jurnalSrcFilter = '';
          let _coaList = [];
          let FIN_JURNAL_ENTRIES = [];

          function initJurnalPeriod() {
            const f = document.getElementById('jurnal-from');
            const t = document.getElementById('jurnal-to');
            if (f && !f.value) {
              const now = new Date();
              f.value = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-01';
            }
            if (t && !t.value) t.value = dateInputLocal(new Date());
          }

          function setJurnalFilter(btn, src) {
            _jurnalSrcFilter = src;
            document.querySelectorAll('#view-jurnal .keu-fchip').forEach(b => b.classList.toggle('on', b === btn));
            loadJurnal();
          }

          async function loadJurnal() {
            const from = document.getElementById('jurnal-from')?.value;
            const to   = document.getElementById('jurnal-to')?.value;
            const el   = document.getElementById('jurnal-list');
            if (!el) return;
            el.innerHTML = '<div style="padding:32px;text-align:center;color:var(--text3)">Memuat...</div>';
            try {
              let q = '/finance/journal?from=' + from + '&to=' + to;
              if (_jurnalSrcFilter) q += '&source_type=' + encodeURIComponent(_jurnalSrcFilter);
              const data = await api('GET', q);
              // Backend sekarang membungkus hasilnya supaya bisa memberi tahu
              // kalau daftarnya terpotong. Bentuk array lama tetap diterima.
              const entries   = Array.isArray(data) ? data : (data?.entries || []);
              FIN_JURNAL_ENTRIES = entries;
              const truncated = !Array.isArray(data) && !!data?.truncated;
              const limit     = (!Array.isArray(data) && data?.limit) || 0;
              el.innerHTML = (truncated ? rJurnalTruncWarning(limit) : '') + rJurnal(entries);
            } catch(e) {
              el.innerHTML = '<div style="padding:32px;text-align:center;color:var(--danger)">Gagal: ' + esc(e?.message||e) + '</div>';
            }
          }

          function rJurnalTruncWarning(limit) {
            return '<div class="je-trunc">'+
              'Hanya ' + limit + ' jurnal terbaru yang ditampilkan — periode ini isinya lebih banyak. Persempit rentang tanggalnya agar lengkap.'+
              '</div>';
          }

          // Semua source_type yang diizinkan DB (lihat constraint
          // journal_entries_source_type_check). Tipe yang tidak terdaftar di
          // sini akan tampil apa adanya sebagai kode mentah — dan itu pernah
          // terjadi pada `order_done` yang justru mayoritas isi tabel ini.
          const _jeSrcLabel = {
            order_payment:        'Pembayaran',
            order_done:           'Order Selesai',
            order_ppn:            'PPN Keluaran',
            order_pph:            'PPh 23',
            order_vendor_jasa:    'Jasa Vendor',
            order_material_audit: 'Audit Material',
            purchase:             'Pembelian',
            hutang_payment:       'Bayar Hutang',
            subscription:         'Langganan',
            transfer:             'Transfer',
            opening_balance:      'Saldo Awal',
            closing:              'Jurnal Penutup',
            manual:               'Manual',
            payroll:              'Payroll',
            employee_loan:        'Kasbon',
            selisih_kas:          'Selisih Kas',
          };
          const _jeSrcColor = {
            order_payment:        'var(--success)',
            order_done:           'var(--accent)',
            order_ppn:            'var(--warning)',
            order_pph:            'var(--warning)',
            order_vendor_jasa:    'var(--info)',
            order_material_audit: 'var(--info)',
            purchase:             'var(--warning)',
            hutang_payment:       'var(--info)',
            subscription:         'var(--info)',
            transfer:             'var(--info)',
            opening_balance:      'var(--text3)',
            closing:              'var(--danger)',
            manual:               'var(--accent)',
            payroll:              'var(--info)',
            employee_loan:        'var(--info)',
            selisih_kas:          'var(--warning)',
          };

          function rJurnal(entries) {
            if (!entries.length) return '<div style="padding:32px;text-align:center;color:var(--text3)">Tidak ada data jurnal untuk periode ini.</div>';
            const badge = s => {
              const col = _jeSrcColor[s] || 'var(--text3)';
              return '<span class="je-badge" style="background:'+col+'22;color:'+col+'">'+esc(_jeSrcLabel[s] || s || '-')+'</span>';
            };
            const rows = entries.map((je,i) => {
              const lines  = je.lines || [];
              const totalD = lines.reduce((s,l)=>s+Number(l.debit||0),0);
              const totalK = lines.reduce((s,l)=>s+Number(l.kredit||0),0);
              const seimbang = Math.abs(totalD-totalK) < 0.5;
              const rowId  = 'jrow-' + i;
              const lhInner = lines.map(l =>
                '<tr class="je-dtl-row">'+
                '<td class="je-dtl-kode">'+esc(l.chart_of_accounts?.kode||'-')+'</td>'+
                '<td class="je-dtl-td">'+esc(l.chart_of_accounts?.nama||'-')+'</td>'+
                '<td class="je-dtl-td je-dtl-ket">'+esc(l.keterangan||'')+'</td>'+
                '<td class="je-dtl-td je-r je-debit">'+(l.debit>0?finRp(l.debit):'')+'</td>'+
                '<td class="je-dtl-td je-r je-kredit">'+(l.kredit>0?finRp(l.kredit):'')+'</td>'+
                '</tr>'
              ).join('');
              // Jurnal gaji/kasbon hanya bisa dihapus pemegang izin payroll (Worker menolak yang lain).
              const bolehHapus = je.source_type==='manual' && (bolehAkunGaji() || !lines.some(l => isAkunGaji(l.chart_of_accounts?.kode)));
              const delBtn = bolehHapus ? '<div class="je-delwrap"><button class="btn je-delbtn" onclick="event.stopPropagation();deleteJournal(\''+esc(je.id)+'\')">Hapus Jurnal</button></div>' : '';
              return '<tr class="je-row" onclick="toggleJeRow(\''+rowId+'\')">'+
                '<td class="je-td je-td-tgl">'+esc(je.tanggal||'-')+'</td>'+
                '<td class="je-td je-td-nomor">'+esc(je.nomor||'-')+'</td>'+
                '<td class="je-td">'+esc(je.memo||'-')+'</td>'+
                '<td class="je-td">'+badge(je.source_type)+'</td>'+
                '<td class="je-td je-td-total je-debit">'+finRp(totalD)+'</td>'+
                // Kolom kredit sengaja ditampilkan berdampingan: tanpanya tabel
                // ini tidak bisa dipakai untuk MELIHAT ada tidaknya jurnal yang
                // tidak seimbang, cuma percaya bahwa semuanya seimbang.
                '<td class="je-td je-td-total '+(seimbang?'je-kredit':'je-timpang')+'">'+finRp(totalK)+
                  (seimbang?'':'<span class="je-warn-ico" title="Debit dan kredit tidak seimbang">&#9888;</span>')+'</td>'+
                '<td class="je-td je-chev"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></td>'+
                '</tr>'+
                '<tr id="'+rowId+'" style="display:none"><td colspan="7" class="je-detail">'+
                '<table>'+
                '<thead><tr style="border-bottom:1px solid var(--border)">'+
                '<th class="je-dtl-th-kode">Kode</th>'+
                '<th class="je-dtl-th">Nama Akun</th>'+
                '<th class="je-dtl-th">Ket.</th>'+
                '<th class="je-dtl-th je-r">Debit</th>'+
                '<th class="je-dtl-th je-r">Kredit</th>'+
                '</tr></thead><tbody>'+lhInner+'</tbody></table>'+delBtn+'</td></tr>';
            }).join('');
            return '<div style="overflow-x:auto"><table class="je-tbl">'+
              '<thead><tr class="je-thead-row">'+
              '<th class="je-th">Tanggal</th>'+
              '<th class="je-th">Nomor</th>'+
              '<th class="je-th">Memo</th>'+
              '<th class="je-th">Tipe</th>'+
              '<th class="je-th je-r">Total Debit</th>'+
              '<th class="je-th je-r">Total Kredit</th>'+
              '<th class="je-th-chev"></th>'+
              '</tr></thead><tbody>'+rows+'</tbody></table></div>';
          }

          function toggleJeRow(id) {
            const r = document.getElementById(id);
            if (r) r.style.display = r.style.display === 'none' ? '' : 'none';
          }

          function deleteJournal(id) {
            showConfirm('Hapus Jurnal', 'Hapus jurnal manual ini? Aksi ini tidak dapat dibatalkan.', async () => {
              try { await api('DELETE', '/finance/journal/' + id); loadJurnal(); }
              catch(e) { toast('Gagal hapus: ' + (e?.message||e), 'error'); }
            });
          }

          async function openManualJournal() {
            if (!_coaList.length) { try { _coaList = await api('GET', '/finance/coa'); } catch {} }
            document.getElementById('jm-tanggal').value = dateInputLocal(new Date());
            document.getElementById('jm-memo').value = '';
            document.getElementById('jm-lines').innerHTML = '';
            _jmLineIdx = 0;
            addJmLine(); addJmLine();
            updateJmTotals();
            oModal('modal-manual-journal');
          }

          function closeManualJournal() { cModal('modal-manual-journal'); }

          let _jmLineIdx = 0;
          const _coaTipeLabel = { asset:'Aset', liability:'Liabilitas', equity:'Ekuitas', revenue:'Pendapatan', expense:'Beban' };
          const _coaTipeOrder = ['asset','liability','equity','revenue','expense'];

          function _buildJmCoaDropdown(id) {
            // Akun gaji/kasbon/hutang gaji hanya untuk pemegang izin payroll (gaji-manual.js di Worker).
            const bolehGaji = bolehAkunGaji();
            const sorted = [...(_coaList||[])].filter(c => !c.is_header && (bolehGaji || !isAkunGaji(c.kode))).sort((a,b) => a.kode.localeCompare(b.kode));
            const all    = [...(_coaList||[])].sort((a,b) => a.kode.localeCompare(b.kode));
            const getDepth = c => { let d=0,x=c; while(x.parent_id){x=all.find(a=>a.id===x.parent_id)||{};d++;if(d>6)break;} return d; };
            const chev = `<svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
            const searchBar = `<div class="csel-search-wrap"><input class="csel-search-inp" placeholder="Cari akun..." oninput="jmCoaSearch(this)" onclick="event.stopPropagation()"></div>`;
            let items = '', lastTipe = null;
            for (const c of sorted) {
              if (c.tipe !== lastTipe) {
                items += `<div class="csel-grp">${_coaTipeLabel[c.tipe]||c.tipe}</div>`;
                lastTipe = c.tipe;
              }
              const dep = Math.max(0, getDepth(c) - 1);
              const pl  = 12 + dep * 14;
              items += `<div class="csel-item" data-val="${c.id}" style="padding-left:${pl}px" onclick="csPick(this)">${esc(c.kode)} – ${esc(c.nama)}</div>`;
            }
            return `<div class="csel u-w100"><input type="hidden" id="${id}" class="jm-coa-val" value=""><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val ph">— Pilih Akun —</span>${chev}</div><div class="csel-dd">${searchBar}${items}</div></div>`;
          }

          function jmCoaSearch(inp) {
            const q = inp.value.toLowerCase();
            const dd = inp.closest('.csel-dd');
            let grp = null, grpVisible = false;
            dd.querySelectorAll('.csel-grp, .csel-item').forEach(el => {
              if (el.classList.contains('csel-grp')) {
                if (grp) grp.style.display = grpVisible ? '' : 'none';
                grp = el; grpVisible = false;
              } else {
                const show = !q || el.textContent.toLowerCase().includes(q);
                el.style.display = show ? '' : 'none';
                if (show) grpVisible = true;
              }
            });
            if (grp) grp.style.display = grpVisible ? '' : 'none';
          }

          function addJmLine() {
            const id = 'jm-coa-' + (_jmLineIdx++);
            const tr = document.createElement('tr');
            tr.innerHTML =
              '<td style="padding:4px 6px">'+_buildJmCoaDropdown(id)+'</td>'+
              // journal_lines.keterangan sudah lama ada di DB dan ditampilkan di
              // rincian jurnal, tapi tidak pernah bisa diisi dari sini. Inilah
              // yang membuat jurnal manual masih terbaca enam bulan kemudian.
              '<td style="padding:4px 6px"><input type="text" class="inp jm-ket u-t12" placeholder="Keterangan baris (opsional)"></td>'+
              '<td style="padding:4px 6px"><input type="number" class="inp jm-debit u-t12 u-tr" placeholder="0" min="0" step="1" oninput="this.closest(\'tr\').querySelector(\'.jm-kredit\').value=\'\';updateJmTotals()"></td>'+
              '<td style="padding:4px 6px"><input type="number" class="inp jm-kredit u-t12 u-tr" placeholder="0" min="0" step="1" oninput="this.closest(\'tr\').querySelector(\'.jm-debit\').value=\'\';updateJmTotals()"></td>'+
              '<td style="padding:4px 2px"><button onclick="this.closest(\'tr\').remove();updateJmTotals()" style="background:none;border:none;cursor:pointer;color:var(--text3);font-size:16px;padding:2px 4px">&times;</button></td>';
            document.getElementById('jm-lines').appendChild(tr);
            CSEL_ONCHANGE[id] = () => updateJmTotals();
          }

          function updateJmTotals() {
            // Dibulatkan ke rupiah utuh, sama seperti yang dilakukan backend saat
            // menyimpan — supaya total yang terlihat di sini persis sama dengan
            // yang masuk ke buku besar.
            let d = 0, k = 0;
            document.querySelectorAll('#jm-lines tr').forEach(r => {
              d += Math.round(Number(r.querySelector('.jm-debit')?.value||0));
              k += Math.round(Number(r.querySelector('.jm-kredit')?.value||0));
            });
            const dEl = document.getElementById('jm-total-debit');
            const kEl = document.getElementById('jm-total-kredit');
            const bal = document.getElementById('jm-balance-status');
            const sb  = document.getElementById('jm-save-btn');
            if (dEl) dEl.textContent = finRp(d);
            if (kEl) kEl.textContent = finRp(k);
            const ok = Math.abs(d-k) < 0.01 && d > 0;
            if (bal) { bal.textContent = ok ? 'Seimbang' : (d||k) ? 'Selisih: '+finRp(Math.abs(d-k)) : ''; bal.style.color = ok ? 'var(--success)' : 'var(--danger)'; }
            if (sb) sb.disabled = !ok;
          }

          function saveManualJournal() { return sekaliJalan('saveManualJournal', _saveManualJournal); }
          async function _saveManualJournal() {
            const tanggal = document.getElementById('jm-tanggal').value;
            const memo    = document.getElementById('jm-memo').value.trim();
            const lines = []; let valid = true;
            document.querySelectorAll('#jm-lines tr').forEach(r => {
              const coa_id = r.querySelector('input.jm-coa-val')?.value;
              const debit  = Math.round(Number(r.querySelector('.jm-debit')?.value||0));
              const kredit = Math.round(Number(r.querySelector('.jm-kredit')?.value||0));
              const ket    = (r.querySelector('.jm-ket')?.value || '').trim();
              if (!coa_id) { valid = false; return; }
              lines.push({ coa_id, debit, kredit, keterangan: ket || null });
            });
            if (!valid) { toast('Semua baris harus memilih akun COA', 'error'); return; }
            const td = lines.reduce((s,l)=>s+l.debit,0);
            const tk = lines.reduce((s,l)=>s+l.kredit,0);
            if (td !== tk) { toast('Debit dan kredit harus seimbang', 'error'); return; }
            try {
              const saved = await api('POST', '/finance/journal', { tanggal, memo: memo||null, lines });
              toast(saved?.rincian_hr ? 'Jurnal tersimpan — memo & keterangan gaji dipindah ke HR → Gaji Manual' : 'Jurnal manual tersimpan', 'success');
              closeManualJournal(); loadJurnal();
            } catch(e) { toast('Gagal simpan: ' + (e?.message||e), 'error'); }
          }

          // === COA ===

          async function loadCoa() {
            const el = document.getElementById('coa-tree');
            if (!el) return;
            el.innerHTML = '<div style="padding:32px;text-align:center;color:var(--text3)">Memuat...</div>';
            try { _coaList = await api('GET', '/finance/coa'); el.innerHTML = rCoa(_coaList); }
            catch(e) { el.innerHTML = '<div style="padding:32px;text-align:center;color:var(--danger)">Gagal: '+(e?.message||e)+'</div>'; }
          }

          function rCoa(list) {
            if (!list.length) return '<div style="padding:32px;text-align:center;color:var(--text3)">Belum ada akun.</div>';
            const sorted = [...list].sort((a, b) => a.kode.localeCompare(b.kode));
            const tL = { asset:'Asset', liability:'Liabilitas', equity:'Ekuitas', revenue:'Pendapatan', expense:'Beban' };
            const tC = { asset:'var(--info)', liability:'var(--warning)', equity:'var(--accent)', revenue:'var(--success)', expense:'var(--danger)' };
            const badge = t => { const col = tC[t]||'var(--text3)'; return '<span style="font-size:10px;background:'+col+'22;color:'+col+';padding:2px 7px;border-radius:10px;font-weight:600">'+(tL[t]||t)+'</span>'; };
            const getDepth = (item, all) => { let d=0,c=item; while(c.parent_id){c=all.find(a=>a.id===c.parent_id)||{};d++;if(d>6)break;} return d; };
            const rows = sorted.map(c => {
              const dep = getDepth(c, sorted);
              const pad = 14 + dep * 18;
              const hdr = c.is_header ? 'font-weight:700;background:var(--bg2);border-top:1px solid var(--border)' : 'color:var(--text2)';
              // Nama akun diisi bebas user, jadi harus lolos dua lapis: escape
              // JS untuk isi atribut onclick, lalu escape HTML untuk atributnya.
              const namaAttr = esc(c.nama.replace(/\\/g,'\\\\').replace(/'/g,"\\'"));
              const del = c.is_system
                ? '<span class="u-t10 u-text3">Sistem</span>'
                : '<button onclick="deleteCoa(\''+esc(c.id)+'\',\''+namaAttr+'\')" style="background:none;border:none;cursor:pointer;color:var(--text3);font-size:13px;padding:2px 6px">&times;</button>';
              return '<tr style="border-bottom:1px solid var(--border)">'+
                '<td style="padding:7px 14px;font-family:monospace;padding-left:'+pad+'px;'+hdr+'">'+esc(c.kode)+'</td>'+
                '<td style="padding:7px 14px;padding-left:'+pad+'px;'+hdr+'">'+esc(c.nama)+'</td>'+
                '<td style="padding:7px 14px">'+(c.is_header?'':badge(c.tipe))+'</td>'+
                '<td style="padding:7px 14px;font-size:11px;color:var(--text3)">'+(c.is_header?'':(c.normal_balance==='debit'?'D':'K'))+'</td>'+
                '<td style="padding:7px 6px;text-align:right">'+del+'</td>'+
                '</tr>';
            }).join('');
            return '<div style="overflow-x:auto"><table style="min-width:400px">'+
              '<thead><tr style="border-bottom:2px solid var(--border)">'+
              '<th style="padding:8px 14px;font-size:11px">Kode</th>'+
              '<th style="padding:8px 14px;font-size:11px">Nama Akun</th>'+
              '<th style="padding:8px 14px;font-size:11px">Tipe</th>'+
              '<th style="padding:8px 14px;font-size:11px">Normal</th>'+
              '<th style="padding:8px 14px;width:60px"></th>'+
              '</tr></thead><tbody>'+rows+'</tbody></table></div>';
          }

          function deleteCoa(id, nama) {
            showConfirm('Hapus Akun', 'Hapus akun "'+nama+'"?', async () => {
              try { await api('DELETE', '/finance/coa/' + id); loadCoa(); }
              catch(e) { toast('Gagal hapus: ' + (e?.message||e), 'error'); }
            });
          }

          const _coaTipePrefix = { asset:'1-', liability:'2-', equity:'3-', revenue:'4-', expense:'5-' };
          let _coaActiveTipe   = 'expense';

          function _updateCoaBadge(tipe) {
            const isDebit = ['asset','expense'].includes(tipe);
            const nb = document.getElementById('coa-normal-balance');
            const badge = document.getElementById('coa-nb-badge');
            if (nb) nb.value = isDebit ? 'debit' : 'kredit';
            if (badge) {
              badge.textContent = isDebit ? 'Debit' : 'Kredit';
              badge.style.background = isDebit ? 'var(--info)22' : 'var(--warning)22';
              badge.style.color = isDebit ? 'var(--info)' : 'var(--warning)';
            }
          }

          function _updateCoaParentOpts(tipe) {
            const sel = document.getElementById('coa-parent');
            if (!sel) return;
            const opts = (_coaList || []).filter(c => c.tipe === tipe && c.is_header)
              .map(c => `<option value="${esc(c.id)}">${esc(c.kode)} — ${esc(c.nama)}</option>`).join('');
            sel.innerHTML = '<option value="">(Tanpa parent — akun level atas)</option>' + opts;
          }

          function _updateCoaKodeHint(tipe) {
            const hint = document.getElementById('coa-kode-hint');
            const inp  = document.getElementById('coa-kode');
            const prefix = _coaTipePrefix[tipe] || '';
            if (hint) hint.textContent = `Gunakan awalan ${prefix}xxxx untuk ${_coaTipeLabel[tipe]||tipe}`;
            if (inp && !inp.value) inp.placeholder = prefix + 'xxxx';
          }

          function selectCoaTipe(tipe, btn) {
            _coaActiveTipe = tipe;
            document.querySelectorAll('#coa-tipe-pills .keu-fchip').forEach(b => b.classList.toggle('on', b === btn));
            _updateCoaBadge(tipe);
            _updateCoaParentOpts(tipe);
            _updateCoaKodeHint(tipe);
            const inp = document.getElementById('coa-kode');
            if (inp) { inp.value = ''; inp.placeholder = (_coaTipePrefix[tipe]||'') + 'xxxx'; }
          }

          function openAddCoa() {
            document.getElementById('coa-kode').value = '';
            document.getElementById('coa-nama').value = '';
            _coaActiveTipe = 'expense';
            document.querySelectorAll('#coa-tipe-pills .keu-fchip').forEach(b =>
              b.classList.toggle('on', b.dataset.tipe === 'expense'));
            _updateCoaBadge('expense');
            _updateCoaParentOpts('expense');
            _updateCoaKodeHint('expense');
            oModal('modal-add-coa');
            setTimeout(() => document.getElementById('coa-nama')?.focus(), 80);
          }

          function closeAddCoa() { cModal('modal-add-coa'); }

          function updateCoaNormalBalance() { _updateCoaBadge(_coaActiveTipe); }

          function saveAddCoa() { return sekaliJalan('saveAddCoa', _saveAddCoa); }
          async function _saveAddCoa() {
            const kode     = document.getElementById('coa-kode').value.trim();
            const nama     = document.getElementById('coa-nama').value.trim();
            const normal   = document.getElementById('coa-normal-balance').value;
            const parentId = document.getElementById('coa-parent').value || null;
            if (!kode) { toast('Kode akun wajib diisi', 'error'); document.getElementById('coa-kode').focus(); return; }
            if (!nama) { toast('Nama akun wajib diisi', 'error'); document.getElementById('coa-nama').focus(); return; }
            try {
              await api('POST', '/finance/coa', { kode, nama, tipe: _coaActiveTipe, normal_balance: normal, parent_id: parentId });
              closeAddCoa();
              loadCoa();
            }
            catch(e) { toast('Gagal: ' + (e?.message||e), 'error'); }
          }
