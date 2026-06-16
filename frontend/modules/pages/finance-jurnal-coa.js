          // === JURNAL ===

          let _jurnalSrcFilter = '';
          let _coaList = [];

          function initJurnalPeriod() {
            const f = document.getElementById('jurnal-from');
            const t = document.getElementById('jurnal-to');
            if (f && !f.value) {
              const now = new Date();
              f.value = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-01';
            }
            if (t && !t.value) t.value = new Date().toISOString().slice(0,10);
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
              if (_jurnalSrcFilter) q += '&source_type=' + _jurnalSrcFilter;
              const data = await api('GET', q);
              el.innerHTML = rJurnal(Array.isArray(data) ? data : []);
            } catch(e) {
              el.innerHTML = '<div style="padding:32px;text-align:center;color:var(--danger)">Gagal: ' + (e?.message||e) + '</div>';
            }
          }

          function rJurnal(entries) {
            if (!entries.length) return '<div style="padding:32px;text-align:center;color:var(--text3)">Tidak ada data jurnal untuk periode ini.</div>';
            const srcLabel = { order_payment:'Pembayaran', purchase:'Pembelian', hutang_payment:'Bayar Hutang', transfer:'Transfer', manual:'Manual' };
            const srcColor = { order_payment:'var(--success)', purchase:'var(--warning)', hutang_payment:'var(--info)', manual:'var(--accent)' };
            const badge = s => { const col = srcColor[s]||'var(--text3)'; return '<span style="font-size:10px;background:'+col+'22;color:'+col+';padding:2px 7px;border-radius:10px;font-weight:600">'+(srcLabel[s]||s)+'</span>'; };
            const rows = entries.map((je,i) => {
              const totalD = (je.lines||[]).reduce((s,l)=>s+Number(l.debit||0),0);
              const rowId  = 'jrow-' + i;
              const lhInner = (je.lines||[]).map(l =>
                '<tr style="background:var(--bg2)">'+
                '<td style="padding:4px 14px 4px 30px;font-size:11px;color:var(--text3)">'+(l.chart_of_accounts?.kode||'-')+'</td>'+
                '<td style="padding:4px 14px;font-size:11px">'+(l.chart_of_accounts?.nama||'-')+'</td>'+
                '<td style="padding:4px 14px;font-size:11px;color:var(--text2)">'+(l.keterangan||'')+'</td>'+
                '<td></td>'+
                '<td style="padding:4px 14px;text-align:right;font-size:11px;color:var(--info)">'+(l.debit>0?finRp(l.debit):'')+'</td>'+
                '<td style="padding:4px 14px;text-align:right;font-size:11px;color:var(--warning)">'+(l.kredit>0?finRp(l.kredit):'')+'</td>'+
                '</tr>'
              ).join('');
              const delBtn = je.source_type==='manual' ? '<div style="padding:6px 14px 8px"><button class="btn" style="font-size:11px;padding:3px 10px;color:var(--danger);border-color:var(--danger)" onclick="event.stopPropagation();deleteJournal(\''+je.id+'\')">Hapus Jurnal</button></div>' : '';
              return '<tr onclick="toggleJeRow(\''+rowId+'\')" style="cursor:pointer;border-bottom:1px solid var(--border)" onmouseenter="this.style.background=\'var(--card2)\'" onmouseleave="this.style.background=\'\'">'+
                '<td style="padding:9px 14px;font-size:12px;color:var(--text2);white-space:nowrap">'+(je.tanggal||'-')+'</td>'+
                '<td style="padding:9px 14px;font-size:12px;font-weight:600;font-family:monospace">'+(je.nomor||'-')+'</td>'+
                '<td style="padding:9px 14px;font-size:12px">'+(je.memo||'-')+'</td>'+
                '<td style="padding:9px 14px">'+badge(je.source_type)+'</td>'+
                '<td style="padding:9px 14px;text-align:right;font-size:12px;font-weight:700">'+finRp(totalD)+'</td>'+
                '<td style="padding:9px 14px;text-align:center;color:var(--text3)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></td>'+
                '</tr>'+
                '<tr id="'+rowId+'" style="display:none"><td colspan="6" style="padding:0">'+
                '<table style="width:100%;border-collapse:collapse">'+
                '<thead><tr style="border-bottom:1px solid var(--border)">'+
                '<th style="padding:4px 30px;font-size:10px;color:var(--text3);text-align:left">Kode</th>'+
                '<th style="padding:4px 14px;font-size:10px;color:var(--text3);text-align:left">Nama Akun</th>'+
                '<th style="padding:4px 14px;font-size:10px;color:var(--text3);text-align:left">Ket.</th>'+
                '<th></th><th style="padding:4px 14px;font-size:10px;color:var(--text3);text-align:right">Debit</th>'+
                '<th style="padding:4px 14px;font-size:10px;color:var(--text3);text-align:right">Kredit</th>'+
                '</tr></thead><tbody>'+lhInner+'</tbody></table>'+delBtn+'</td></tr>';
            }).join('');
            return '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:520px">'+
              '<thead><tr style="border-bottom:2px solid var(--border)">'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Tanggal</th>'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Nomor</th>'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Memo</th>'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Tipe</th>'+
              '<th style="padding:8px 14px;text-align:right;font-size:11px;color:var(--text3)">Total Debit</th>'+
              '<th style="padding:8px 14px;width:30px"></th>'+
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
            document.getElementById('jm-tanggal').value = new Date().toISOString().slice(0,10);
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
            const sorted = [...(_coaList||[])].filter(c => !c.is_header).sort((a,b) => a.kode.localeCompare(b.kode));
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
              items += `<div class="csel-item" data-val="${c.id}" style="padding-left:${pl}px" onclick="csPick(this)">${c.kode} – ${c.nama}</div>`;
            }
            return `<div class="csel" style="width:100%"><input type="hidden" id="${id}" class="jm-coa-val" value=""><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val ph">— Pilih Akun —</span>${chev}</div><div class="csel-dd">${searchBar}${items}</div></div>`;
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
              '<td style="padding:4px 6px"><input type="number" class="inp jm-debit" style="font-size:12px;text-align:right" placeholder="0" min="0" oninput="this.closest(\'tr\').querySelector(\'.jm-kredit\').value=\'\';updateJmTotals()"></td>'+
              '<td style="padding:4px 6px"><input type="number" class="inp jm-kredit" style="font-size:12px;text-align:right" placeholder="0" min="0" oninput="this.closest(\'tr\').querySelector(\'.jm-debit\').value=\'\';updateJmTotals()"></td>'+
              '<td style="padding:4px 2px"><button onclick="this.closest(\'tr\').remove();updateJmTotals()" style="background:none;border:none;cursor:pointer;color:var(--text3);font-size:16px;padding:2px 4px">&times;</button></td>';
            document.getElementById('jm-lines').appendChild(tr);
            CSEL_ONCHANGE[id] = () => updateJmTotals();
          }

          function updateJmTotals() {
            let d = 0, k = 0;
            document.querySelectorAll('#jm-lines tr').forEach(r => {
              d += Number(r.querySelector('.jm-debit')?.value||0);
              k += Number(r.querySelector('.jm-kredit')?.value||0);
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

          async function saveManualJournal() {
            const tanggal = document.getElementById('jm-tanggal').value;
            const memo    = document.getElementById('jm-memo').value.trim();
            const lines = []; let valid = true;
            document.querySelectorAll('#jm-lines tr').forEach(r => {
              const coa_id = r.querySelector('input.jm-coa-val')?.value;
              const debit  = Number(r.querySelector('.jm-debit')?.value||0);
              const kredit = Number(r.querySelector('.jm-kredit')?.value||0);
              if (!coa_id) { valid = false; return; }
              lines.push({ coa_id, debit, kredit });
            });
            if (!valid) { toast('Semua baris harus memilih akun COA', 'error'); return; }
            const td = lines.reduce((s,l)=>s+l.debit,0);
            const tk = lines.reduce((s,l)=>s+l.kredit,0);
            if (Math.abs(td-tk) > 0.01) { toast('Debit dan kredit harus seimbang', 'error'); return; }
            try {
              await api('POST', '/finance/journal', { tanggal, memo: memo||null, lines });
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
              const del = c.is_system
                ? '<span style="font-size:10px;color:var(--text3)">Sistem</span>'
                : '<button onclick="deleteCoa(\''+c.id+'\',\''+c.nama.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+'\')" style="background:none;border:none;cursor:pointer;color:var(--text3);font-size:13px;padding:2px 6px">&times;</button>';
              return '<tr style="border-bottom:1px solid var(--border)">'+
                '<td style="padding:7px 14px;font-size:12px;font-family:monospace;padding-left:'+pad+'px;'+hdr+'">'+c.kode+'</td>'+
                '<td style="padding:7px 14px;font-size:12px;padding-left:'+pad+'px;'+hdr+'">'+c.nama+'</td>'+
                '<td style="padding:7px 14px">'+(c.is_header?'':badge(c.tipe))+'</td>'+
                '<td style="padding:7px 14px;font-size:11px;color:var(--text3)">'+(c.is_header?'':(c.normal_balance==='debit'?'D':'K'))+'</td>'+
                '<td style="padding:7px 6px;text-align:right">'+del+'</td>'+
                '</tr>';
            }).join('');
            return '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:400px">'+
              '<thead><tr style="border-bottom:2px solid var(--border)">'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Kode</th>'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Nama Akun</th>'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Tipe</th>'+
              '<th style="padding:8px 14px;text-align:left;font-size:11px;color:var(--text3)">Normal</th>'+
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
              .map(c => `<option value="${c.id}">${c.kode} — ${c.nama}</option>`).join('');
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

          async function saveAddCoa() {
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
