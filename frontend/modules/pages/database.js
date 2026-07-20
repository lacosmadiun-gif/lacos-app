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
                    ? `<button class="dot-btn" title="Lihat konversi" onclick="toggleDbKonv(this,'${rid}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg></button>`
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
                  return `<tr><td style="color:var(--text3)">${i + 1}</td><td class="tdn">${esc(m.n)}</td><td><span class="badge ${getBadge(m.j)}">${m.j || '—'}</span></td><td>${m.s ? esc(m.s) : '<span style="color:var(--text3)">—</span>'}</td><td class="tdr">${m.h ? idrN(m.h) : '<span style="color:var(--accent2)">?</span>'}</td><td class="tdr" style="color:var(--accent2)">${m.h ? idrN(hj) : '—'}</td><td style="color:var(--accent2);font-weight:600;font-size:11.5px">${m.u || '—'}</td>${stokCell}<td style="text-align:center">${ageBadge}</td><td style="text-align:center">${expandBtn}</td><td style="width:40px;text-align:center"><button class="dot-btn" onclick="openCtx(event,${idx},'mat')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/></svg></button></td></tr>${subRow}`;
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

            let list = M.filter(m => {
              const mj = dbF === 'semua' || m.j === dbF;
              const ms = !dbSrch || [m.n, m.j, m.s].some(v => v && v.toLowerCase().includes(dbSrch.toLowerCase()));
              return mj && ms;
            });
            if (dbSortCol) list = [...list].sort((a, b) => {
              const av = getSV(a, dbSortCol), bv = getSV(b, dbSortCol);
              return av < bv ? -dbSortDir : av > bv ? dbSortDir : 0;
            });

            const hasK = m => (m.v1 && m.u1) || (m.v2 && m.u2);
            document.getElementById('db-tb').innerHTML = list.map((m, i) => {
              const idx = M.indexOf(m);
              const isJasa = m.j === 'jasa';
              const isLow = !isJasa && m.sm > 0 && (m.sq || 0) < m.sm;
              const ageBadge = getStockAgeBadge(m);
              const rid = `dbr-${m.id}`;
              const expandBtn = hasK(m)
                ? `<button class="dot-btn" title="Lihat konversi" onclick="toggleDbKonv(this,'${rid}')"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg></button>`
                : `<span style="width:28px;display:inline-block"></span>`;
              const k1 = m.v1 && m.u1 ? `1 ${m.u || 'unit'} = ${m.v1} ${m.u1}` : '';
              const k2 = m.v2 && m.u2 ? `1 ${m.u || 'unit'} = ${m.v2} ${m.u2}` : '';
              const subRow = hasK(m)
                ? `<tr id="${rid}" style="display:none;background:var(--card2)"><td></td><td colspan="5" style="padding:6px 10px 8px;font-size:11px;color:var(--text3)">${[k1, k2].filter(Boolean).map(k => `<span style="margin-right:16px">Konversi: ${k}</span>`).join('')}</td><td colspan="3"></td></tr>`
                : '';

              let stokCell;
              if (isJasa) {
                stokCell = `<td class="tdr" style="font-size:11px;color:var(--text3)">-</td>`;
              } else {
                const qty = m.sq != null ? (Number.isInteger(m.sq) ? m.sq : parseFloat(m.sq.toFixed(2))) : 0;
                const qtyStr = m.sq != null ? qty + (m.u ? ' ' + m.u : '') : '-';
                const isNeg = m.sq != null && m.sq < 0;
                const qtyColor = isNeg ? '#ef4444' : isLow ? 'var(--danger-soft)' : m.sq === 0 ? 'var(--text3)' : 'var(--text)';
                const tags = [];
                if (isNeg) tags.push(`<span class="tag" style="font-size:9px;padding:1px 6px;background:rgba(239,68,68,.18);color:#ef4444;font-weight:700">Minus</span>`);
                else if (isLow) tags.push(`<span class="tag" style="font-size:9px;padding:1px 6px;background:rgba(248,113,113,.12);color:var(--danger-soft)">LOW</span>`);
                if (ageBadge) tags.push(ageBadge);
                stokCell = `<td class="tdr">
                  <div style="display:inline-flex;flex-direction:column;align-items:flex-end;gap:3px">
                    <span style="font-weight:700;color:${qtyColor}">${qtyStr}</span>
                    ${tags.length ? `<div style="display:flex;gap:3px;justify-content:flex-end">${tags.join('')}</div>` : ''}
                  </div>
                </td>`;
              }

              return `<tr>
                <td style="color:var(--text3)">${i + 1}</td>
                <td class="tdn">${esc(m.n)}</td>
                <td><span class="badge ${getBadge(m.j)}">${m.j || '-'}</span></td>
                <td>${m.s ? esc(m.s) : '<span style="color:var(--text3)">-</span>'}</td>
                <td class="tdr">${m.h ? idrN(m.h) : '<span style="color:var(--warning);font-weight:700">?</span>'}</td>
                <td style="color:var(--text3);font-weight:600;font-size:11.5px">${m.u || '-'}</td>
                ${stokCell}
                <td style="text-align:center">${expandBtn}</td>
                <td style="width:40px;text-align:center"><button class="dot-btn" onclick="openCtx(event,${idx},'mat')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/></svg></button></td>
              </tr>${subRow}`;
            }).join('') || `<tr><td colspan="9"><div class="empty"><p style="font-size:12px">Tidak ada data</p></div></td></tr>`;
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
              return `<span class="tag" style="font-size:9px;padding:1px 6px;background:rgba(239,68,68,.15);color:#ef4444" title="Tidak ada pergerakan stok (${daysOld} hari)">Lama</span>`;
            } else if (daysOld > 180 || highStok) {
              return `<span class="tag" style="font-size:9px;padding:1px 6px;background:var(--warning-dim);color:var(--warning)" title="Perlu perhatian">Tua</span>`;
            }
            return '';
          }

          // ── CONTEXT MENU ──
          function resetMainCtxMenu() {
            const menu = document.getElementById('ctx-menu');
            if (!menu) return null;
            menu.innerHTML = `<div class="dot-menu-item" onclick="ctxEdit()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>Edit</div><div class="dot-menu-item" id="ctx-hist-item" onclick="ctxHistory()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>Riwayat Harga</div><div class="dot-menu-item" id="ctx-supp-item" onclick="ctxSupplierPrices()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41L11 3.83A2 2 0 0 0 9.59 3.17H4a1 1 0 0 0-1 1v5.59a2 2 0 0 0 .66 1.41l9.58 9.59a2 2 0 0 0 2.83 0l4.52-4.52a2 2 0 0 0 0-2.83z"/><line x1="7.5" y1="7.5" x2="7.51" y2="7.5"/></svg>Harga Supplier</div><div class="dot-menu-item" id="ctx-stok-item" onclick="ctxStokOpname()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>Stok Opname</div><div class="dot-menu-item" id="ctx-mutasi-item" onclick="ctxStokMutasi()" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>Riwayat Mutasi</div><div class="dot-divider"></div><div class="dot-menu-item danger" onclick="ctxDelete()"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>Hapus</div>`;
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

