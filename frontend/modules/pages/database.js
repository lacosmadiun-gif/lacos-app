          // ── DATABASE ──
          function buildPills() {
            document.getElementById('db-pills').innerHTML = [
              'semua',
              ...jenisVals(),
            ]
              .map(
                (j) =>
                  `<div class="pill ${j === dbF ? 'on' : ''}" onclick="fDB('${j}',this)">${j === 'semua' ? 'Semua' : j}</div>`,
              )
              .join('');
          }
          function fDB(j, el) {
            dbF = j;
            document
              .querySelectorAll('#db-pills .pill')
              .forEach((p) => p.classList.remove('on'));
            el.classList.add('on');
            rDB();
          }
          function sortDB(col) {
            if (dbSortCol === col) dbSortDir *= -1;
            else {
              dbSortCol = col;
              dbSortDir = 1;
            }
            ['n', 'j', 's', 'h', 'q'].forEach((c) => {
              const el = document.getElementById('th-' + c);
              if (!el) return;
              el.classList.remove('sort-asc', 'sort-desc');
              if (c === col)
                el.classList.add(dbSortDir === 1 ? 'sort-asc' : 'sort-desc');
            });
            rDB();
          }
          function getSV(m, col) {
            if (col === 'n') return (m.n || '').toLowerCase();
            if (col === 'j') return (m.j || '').toLowerCase();
            if (col === 's') return (m.s || '').toLowerCase();
            if (col === 'h') return m.h || 0;
            if (col === 'q') return m.sq != null ? m.sq : -1;
            return 0;
          }
          function rDBLegacy() {
            document.getElementById('dt-tot').textContent = M.length;
            document.getElementById('dt-np').textContent = M.filter(
              (m) => !m.h,
            ).length;
            const nilaiStok = M.reduce((s, m) => m.j === 'jasa' ? s : s + (m.sq || 0) * (m.h || 0), 0);
            document.getElementById('dt-nilai').textContent = 'Rp ' + Math.round(nilaiStok).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
            let list = M.filter((m) => {
              const mj = dbF === 'semua' || m.j === dbF;
              const ms =
                !dbSrch ||
                [m.n, m.j, m.s].some(
                  (v) => v && v.toLowerCase().includes(dbSrch.toLowerCase()),
                );
              return mj && ms;
            });
            if (dbSortCol)
              list = [...list].sort((a, b) => {
                const av = getSV(a, dbSortCol),
                  bv = getSV(b, dbSortCol);
                return av < bv ? -dbSortDir : av > bv ? dbSortDir : 0;
              });
            const hasK = (m) => (m.v1 && m.u1) || (m.v2 && m.u2);
            document.getElementById('db-tb').innerHTML =
              list
                .map((m, i) => {
                  const idx = M.indexOf(m),
                    hj = jp(m.h);
                  const rid = `dbr-${m.id}`;
                  const expandBtn = hasK(m)
                    ? `<button class="dot-btn" title="Lihat konversi" onclick="toggleDbKonv(this,'${rid}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg></button>`
                    : `<span style="width:28px;display:inline-block"></span>`;
                  const k1 =
                    m.v1 && m.u1 ? `1 ${m.u || 'unit'} = ${m.v1} ${m.u1}` : '';
                  const k2 =
                    m.v2 && m.u2 ? `1 ${m.u || 'unit'} = ${m.v2} ${m.u2}` : '';
                  const subRow = hasK(m)
                    ? `<tr id="${rid}" style="display:none;background:var(--card2)"><td></td><td colspan="6" style="padding:6px 10px 8px;font-size:11px;color:var(--text3)">${[
                      k1,
                      k2,
                    ]
                      .filter(Boolean)
                      .map(
                        (k) => `<span style="margin-right:16px">Konversi: ${k}</span>`,
                      )
                      .join('')}</td><td colspan="3"></td></tr>`
                    : '';
                  const isJasa = m.j === 'jasa';
                  const stokLow = !isJasa && m.sm > 0 && m.sq < m.sm;
                  const stokCell = isJasa
                    ? `<td class="tdr" style="font-size:11px;color:var(--text3)">—</td>`
                    : `<td class="tdr" style="font-size:11px;font-weight:600;color:${stokLow ? 'var(--accent2)' : 'var(--text2)'}">${m.sq != null ? (Number.isInteger(m.sq) ? m.sq : parseFloat(m.sq.toFixed(2))) + (m.u ? ' ' + m.u : '') : '—'}${stokLow ? ' LOW' : ''}</td>`;
                  const ageBadge = getStockAgeBadge(m);
                  return `<tr><td style="color:var(--text3)">${i + 1}</td><td class="tdn">${esc(m.n)}</td><td><span class="badge ${getBadge(m.j)}">${m.j || '—'}</span></td><td>${m.s ? esc(m.s) : '<span style="color:var(--text3)">—</span>'}</td><td class="tdr">${m.h ? idrN(m.h) : '<span style="color:var(--accent2)">?</span>'}</td><td class="tdr" style="color:var(--accent2)">${m.h ? idrN(hj) : '—'}</td><td style="color:var(--accent2);font-weight:600;font-size:11.5px">${m.u || '—'}</td>${stokCell}<td style="text-align:center">${ageBadge}</td><td style="text-align:center">${expandBtn}</td><td style="width:40px;text-align:center"><button class="dot-btn" onclick="openCtx(event,${idx},'mat')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg></button></td></tr>${subRow}`;
                })
                .join('') ||
              `<tr><td colspan="10"><div class="empty"><p style="font-size:12px">Tidak ada data</p></div></td></tr>`;
          }
          function rDB() {
            const fisik = M.filter(m => m.j !== 'jasa');
            const jasa = M.filter(m => m.j === 'jasa');

            // ── Summary cards — hanya tampil kalau ada value ──
            const nilaiStok = fisik.reduce((s, m) => s + (m.sq || 0) * (m.h || 0), 0);
            const npCount   = M.filter(m => !m.h).length;
            const lowCount  = fisik.filter(m => m.sm > 0 && (m.sq || 0) < m.sm).length;
            const negCount  = fisik.filter(m => (m.sq || 0) < 0).length;

            const cards = [];
            // Total Material — selalu tampil
            cards.push(`<div class="card csm">
              <div class="clbl">Total Material</div>
              <div class="sv" id="dt-tot">${M.length}</div>
              <span class="tag tg" id="dt-tot-sub">${fisik.length} fisik, ${jasa.length} jasa</span>
            </div>`);
            // Nilai Stok — selalu tampil
            cards.push(`<div class="card csm">
              <div class="clbl">Nilai Stok</div>
              <div class="sv" id="dt-nilai" style="font-size:16px;letter-spacing:-.5px">Rp ${Math.round(nilaiStok).toLocaleString('id-ID',{minimumFractionDigits:0,maximumFractionDigits:0})}</div>
              <span class="tag tg">estimasi modal</span>
            </div>`);
            // Tanpa Harga — tampil kalau ada
            if (npCount > 0) {
              cards.push(`<div class="card csm">
                <div class="clbl">Tanpa Harga</div>
                <div class="sv" id="dt-np" style="color:var(--warning)">${npCount}</div>
                <span class="tag" style="background:var(--warning-dim);color:var(--warning)">perlu diisi</span>
              </div>`);
            }
            // Stok Rendah — tampil kalau ada
            if (lowCount > 0) {
              cards.push(`<div class="card csm">
                <div class="clbl">Stok Rendah</div>
                <div class="sv" id="dt-low" style="color:var(--danger-soft)">${lowCount}</div>
                <span class="tag" style="background:rgba(248,113,113,.12);color:var(--danger-soft)">di bawah minimum</span>
              </div>`);
            }
            // Stok Minus — tampil kalau ada
            if (negCount > 0) {
              cards.push(`<div class="card csm">
                <div class="clbl">Stok Minus</div>
                <div class="sv" id="dt-neg" style="color:#ef4444">${negCount}</div>
                <span class="tag" style="background:rgba(239,68,68,.12);color:#ef4444">perlu tindakan</span>
              </div>`);
            }

            const grid = document.getElementById('dt-summary-grid');
            if (grid) grid.innerHTML = cards.join('');

            const sm = (typeof smartMatch === 'function') ? smartMatch : ((t, k) => String(t || '').toLowerCase().includes(String(k || '').toLowerCase()));
            let list = M.filter(m => {
              const mj = dbF === 'semua' || m.j === dbF;
              const ms = !dbSrch || [m.n, m.j, m.s].some(v => v && sm(v, dbSrch));
              return mj && ms;
            });
            if (dbSortCol) list = [...list].sort((a, b) => {
              const av = getSV(a, dbSortCol), bv = getSV(b, dbSortCol);
              return av < bv ? -dbSortDir : av > bv ? dbSortDir : 0;
            });

            const hasK = m => (m.v1 && m.u1) || (m.v2 && m.u2);
            const hasSup = m => Array.isArray(m.sup) && m.sup.length > 0;
            const expandable = m => hasK(m) || hasSup(m);
            const hl = (typeof highlightMatch === 'function') ? highlightMatch : esc;

            // Mobile card list — dirender berdampingan dengan tabel; CSS yang toggle.
            // Klik card = buka context menu yang sama dengan tombol dots (edit/hapus/dll).
            const dbCardsHtml = list.map((m) => {
              const idx = M.indexOf(m);
              const isJasa = m.j === 'jasa';
              const isLow = !isJasa && m.sm > 0 && (m.sq || 0) < m.sm;
              const ageBadge = getStockAgeBadge(m);
              const hargaTxt = m.sh != null
                ? idrN(m.sh)
                : (m.h ? idrN(m.h) : '?');
              let stokTxt = '-', stokColor = 'var(--text3)';
              if (!isJasa) {
                const qty = m.sq != null ? (Number.isInteger(m.sq) ? m.sq : parseFloat(m.sq.toFixed(2))) : 0;
                stokTxt = m.sq != null ? qty + (m.u ? ' ' + m.u : '') : '-';
                const isNeg = m.sq != null && m.sq < 0;
                stokColor = isNeg ? '#ef4444' : isLow ? 'var(--danger-soft)' : m.sq === 0 ? 'var(--text3)' : 'var(--text)';
              }
              const tags = [];
              if (!isJasa && m.sq != null && m.sq < 0) tags.push(`<span class="tag" style="font-size:10px;padding:1px 6px;background:rgba(239,68,68,.18);color:#ef4444;font-weight:700">Minus</span>`);
              else if (isLow) tags.push(`<span class="tag" style="font-size:10px;padding:1px 6px;background:rgba(248,113,113,.12);color:var(--danger-soft)">LOW</span>`);
              if (ageBadge) tags.push(ageBadge);
              const nameHtml = dbSrch ? hl(m.n, dbSrch) : esc(m.n);
              return `<div class="mcard" onclick="openCtx(event,${idx},'mat')">
                <div class="mcard-row1">
                  <div class="mcard-cust">${nameHtml}<span class="mcard-ono">${esc(m.j || '-')}${m.s ? ' · ' + esc(m.s) : ''}</span></div>
                  <span class="badge ${getBadge(m.j)}">${m.j || '-'}</span>
                </div>
                <div class="mcard-kv"><span class="k">Harga Beli</span><span class="v num">${hargaTxt}</span></div>
                <div class="mcard-kv"><span class="k">Stok</span><span class="v num" style="color:${stokColor}">${stokTxt}${m.u ? ' / ' + esc(m.u) : ''}</span></div>
                ${tags.length ? `<div class="mcard-kv"><span class="k">Status</span><span class="v" style="display:flex;gap:3px">${tags.join('')}</span></div>` : ''}
                <div class="mcard-foot">
                  <div class="mcard-total">${isJasa ? 'Jasa' : stokTxt}<small>${isJasa ? 'tanpa stok fisik' : 'stok saat ini'}</small></div>
                  <span class="mcard-chev">Aksi &rsaquo;</span>
                </div></div>`;
            }).join('');

            document.getElementById('db-tb').innerHTML = list.map((m, i) => {
              const idx = M.indexOf(m);
              const isJasa = m.j === 'jasa';
              const isLow = !isJasa && m.sm > 0 && (m.sq || 0) < m.sm;
              const ageBadge = getStockAgeBadge(m);
              const rid = `dbr-${m.id}`;
              const expandBtn = expandable(m)
                ? `<button class="dot-btn" title="Detail harga & konversi" onclick="toggleDbKonv(this,'${rid}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg></button>`
                : `<span style="width:28px;display:inline-block"></span>`;
              const k1 = m.v1 && m.u1 ? `1 ${m.u || 'unit'} = ${m.v1} ${m.u1}` : '';
              const k2 = m.v2 && m.u2 ? `1 ${m.u || 'unit'} = ${m.v2} ${m.u2}` : '';
              const konvHtml = [k1, k2].filter(Boolean).map(k => `<span style="margin-right:16px">Konversi: ${k}</span>`).join('');
              const supHtml = hasSup(m)
                ? m.sup.map(x => `<span style="margin-right:14px">${esc(x.supplier_nama || '-')}: <b style="color:var(--text2)">${x.harga != null ? idrN(x.harga) : '-'}</b>${x.is_default ? ' <span style="color:var(--success)">(default)</span>' : ''}</span>`).join('')
                : '';
              const subRow = expandable(m)
                ? `<tr id="${rid}" style="display:none;background:var(--card2)"><td></td><td colspan="8" style="padding:7px 10px 9px;font-size:11px;color:var(--text3);line-height:1.9">
                    ${supHtml ? `<div><span style="color:var(--text2);font-weight:700;text-transform:uppercase;font-size:10px;letter-spacing:.4px">Harga Supplier</span> &nbsp; ${supHtml}</div>` : ''}
                    ${konvHtml ? `<div>${konvHtml}</div>` : ''}
                  </td></tr>`
                : '';
              const canSeeHpp = can('database:see_hpp');
              const hargaCell = !canSeeHpp
                ? `<td class="tdr"><span style="color:var(--text3)">***</span></td>`
                : m.sh != null
                ? `<td class="tdr"><span style="font-weight:700">${idrN(m.sh)}</span></td>`
                : `<td class="tdr">${m.h ? idrN(m.h) : '<span style="color:var(--warning);font-weight:700">?</span>'}</td>`;

              let stokCell;
              if (isJasa) {
                stokCell = `<td class="tdr" style="font-size:11px;color:var(--text3)">-</td>`;
              } else {
                const qty = m.sq != null ? (Number.isInteger(m.sq) ? m.sq : parseFloat(m.sq.toFixed(2))) : 0;
                const qtyStr = m.sq != null ? qty + (m.u ? ' ' + m.u : '') : '-';
                const isNeg = m.sq != null && m.sq < 0;
                const qtyColor = isNeg ? '#ef4444' : isLow ? 'var(--danger-soft)' : m.sq === 0 ? 'var(--text3)' : 'var(--text)';
                const tags = [];
                if (isNeg) tags.push(`<span class="tag" style="font-size:10px;padding:1px 6px;background:rgba(239,68,68,.18);color:#ef4444;font-weight:700">Minus</span>`);
                else if (isLow) tags.push(`<span class="tag" style="font-size:10px;padding:1px 6px;background:rgba(248,113,113,.12);color:var(--danger-soft)">LOW</span>`);
                if (ageBadge) tags.push(ageBadge);
                stokCell = `<td class="tdr">
                  <div style="display:inline-flex;flex-direction:column;align-items:flex-end;gap:3px">
                    <span style="font-weight:700;color:${qtyColor}">${qtyStr}</span>
                    ${tags.length ? `<div style="display:flex;gap:3px;justify-content:flex-end">${tags.join('')}</div>` : ''}
                  </div>
                </td>`;
              }

              const nameHtml = dbSrch ? hl(m.n, dbSrch) : esc(m.n);
              return `<tr>
                <td style="color:var(--text3)">${i + 1}</td>
                <td class="tdn">${nameHtml}</td>
                <td><span class="badge ${getBadge(m.j)}">${m.j || '-'}</span></td>
                <td>${m.s ? esc(m.s) : '<span style="color:var(--text3)">-</span>'}</td>
                ${hargaCell}
                <td style="color:var(--text3);font-weight:600;font-size:11.5px">${m.u || '-'}</td>
                ${stokCell}
                <td style="text-align:center">${expandBtn}</td>
                <td style="width:40px;text-align:center"><button class="dot-btn" onclick="openCtx(event,${idx},'mat')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg></button></td>
              </tr>${subRow}`;
            }).join('') || `<tr><td colspan="9"><div class="empty"><p style="font-size:12px">Tidak ada data</p></div></td></tr>`;

            // Toggle wrapper class + render card list untuk mobile.
            const dbTw = document.getElementById('db-tb').closest('.tw');
            const dbCard = dbTw && dbTw.parentElement;
            if (dbCard) {
              dbCard.classList.add('has-mcards');
              const old = dbCard.querySelector(':scope > .mcard-list');
              if (old) old.remove();
              dbCard.insertAdjacentHTML('beforeend', `<div class="mcard-list">${dbCardsHtml || `<div class="empty" style="padding:32px 20px"><p style="font-size:12px">Tidak ada data</p></div>`}</div>`);
            }
          }

          function toggleDbKonv(btn, rid) {
            const row = document.getElementById(rid);
            if (!row) return;
            const open = row.style.display !== 'none';
            row.style.display = open ? 'none' : 'table-row';
            btn.querySelector('svg').style.transform = open ? '' : 'rotate(180deg)';
          }

          // Stock aging badge — pakai updated_at (berubah saat stok_qty diupdate) sebagai last movement proxy
          function getStockAgeBadge(material) {
            if (material.j === 'jasa') return '';
            if (material.sq === null || material.sq === 0) return '';
            const ref = material.updated_at || material.created_at;
            if (!ref) return '';
            const daysOld = Math.floor((Date.now() - new Date(ref)) / (1000 * 60 * 60 * 24));
            const highStok = material.sm && material.sq > material.sm * 1.5;
            if (daysOld > 365) {
              return `<span class="tag" style="font-size:10px;padding:1px 6px;background:rgba(239,68,68,.15);color:#ef4444" title="Tidak ada pergerakan stok (${daysOld} hari)">Lama</span>`;
            } else if (daysOld > 180 || highStok) {
              return `<span class="tag" style="font-size:10px;padding:1px 6px;background:var(--warning-dim);color:var(--warning)" title="Perlu perhatian">Tua</span>`;
            }
            return '';
          }

          // ── CONTEXT MENU ──
          function resetMainCtxMenu() {
            const menu = document.getElementById('ctx-menu');
            if (!menu) return null;
            menu.innerHTML = `<div class="dot-menu-item" onclick="ctxEdit()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>Edit</div><div class="dot-menu-item" id="ctx-hist-item" onclick="ctxHistory()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>Riwayat Harga</div><div class="dot-menu-item" id="ctx-supp-item" onclick="ctxSupplierPrices()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>Harga Supplier</div><div class="dot-menu-item" id="ctx-stok-item" onclick="ctxStokOpname()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>Stok Opname</div><div class="dot-menu-item" id="ctx-mutasi-item" onclick="ctxStokMutasi()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>Riwayat Mutasi</div><div class="dot-divider"></div><div class="dot-menu-item danger" onclick="ctxDelete()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>Hapus</div>`;
            return menu;
          }
          function openCtx(e, idx, type) {
            e.stopPropagation();
            ctxIdx = idx;
            ctxType = type;
            // reset dd context
            _ddCtxIdx = -1;
            _ddCtxType = '';
            const menu = resetMainCtxMenu();
            if (!menu) return;
            menu.classList.add('on');
            // Item khusus material
            const isMat = type === 'mat';
            const isJasaMat = isMat && M[ctxIdx]?.j === 'jasa';
            document.getElementById('ctx-hist-item').style.display = isMat ? 'flex' : 'none';
            document.getElementById('ctx-supp-item').style.display = (isMat && !isJasaMat) ? 'flex' : 'none';
            document.getElementById('ctx-stok-item').style.display = (isMat && !isJasaMat) ? 'flex' : 'none';
            document.getElementById('ctx-mutasi-item').style.display = (isMat && !isJasaMat) ? 'flex' : 'none';
            const btn = e.target.closest('.dot-btn');
            if (!btn) return;
            const r = btn.getBoundingClientRect();
            let left = r.right - 140,
              top = r.bottom + 4;
            if (left < 4) left = 4;
            if (top + 130 > window.innerHeight) top = r.top - 130;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
          }
          function closeCtx() {
            document.getElementById('ctx-menu').classList.remove('on');
            ctxIdx = -1;
            ctxType = '';
            _ddCtxIdx = -1;
            _ddCtxType = '';
          }
          document.addEventListener('click', (e) => {
            if (
              !e.target.closest('.dot-btn') &&
              !e.target.closest('.dot-menu') &&
              !e.target.closest('.chip-dot')
            )
              closeCtx();
            if (!e.target.closest('.mat-combo') && !e.target.closest('.mc-dd'))
              mcCloseAll();
          });
          document
            .querySelector('main')
            ?.addEventListener('scroll', () => mcCloseAll?.(), { passive: true });

