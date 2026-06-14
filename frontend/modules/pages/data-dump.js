          const DD_ICONS = {
            box: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>`,
            layers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
            zap: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
            wrench: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/></svg>`,
            tag: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>`,
            circle: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/></svg>`,
            square: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>`,
            grid: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>`,
            tool: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/><path d="M13 13l6 6"/></svg>`,
            cpu: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="6" height="6"/><rect x="2" y="2" width="20" height="20" rx="2"/><line x1="9" y1="2" x2="9" y2="2"/><line x1="15" y1="2" x2="15" y2="2"/><line x1="9" y1="22" x2="9" y2="22"/><line x1="15" y1="22" x2="15" y2="22"/><line x1="2" y1="9" x2="2" y2="9"/><line x1="2" y1="15" x2="2" y2="15"/><line x1="22" y1="9" x2="22" y2="9"/><line x1="22" y1="15" x2="22" y2="15"/></svg>`,
            package: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,
            anchor: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="3"/><line x1="12" y1="8" x2="12" y2="21"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/></svg>`,
          };
          // Default icon mapping sesuai nama jenis
          const DD_ICON_DEFAULT = {
            Akrilik: 'layers',
            Besi: 'square',
            PVC: 'box',
            ACP: 'grid',
            Aksesoris: 'package',
            Listrik: 'zap',
            Sticker: 'tag',
            Jasa: 'wrench',
          };

          function getIconSvg(iconKey) {
            return DD_ICONS[iconKey] || DD_ICONS['circle'];
          }
          function getItemIcon(item) {
            const k = item.icon || DD_ICON_DEFAULT[item.val] || 'circle';
            return getIconSvg(k);
          }

          let _ddCtxType = '',
            _ddCtxIdx = -1;

          function rDD() {
            // Jenis grid
            document.getElementById('jenis-count').textContent =
              DD_JENIS.length + ' jenis';
            document.getElementById('jenis-grid').innerHTML = DD_JENIS.map(
              (item, i) => {
                const cnt = M.filter((m) => m.j === item.val).length;
                return `<div class="jenis-card">
      <div style="display:flex;align-items:flex-start;justify-content:space-between">
        <div class="jenis-icon">${getItemIcon(item)}</div>
        <button class="dot-btn jenis-dot" onclick="openDDCtx(event,${i},'jenis')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/></svg>
        </button>
      </div>
      <div class="jenis-name">${esc(item.val)}</div>
      <div class="jenis-count">${cnt} bahan</div>
    </div>`;
              },
            ).join('');

            // Satuan chips
            document.getElementById('satuan-count').textContent =
              DD_SATUAN.length + ' satuan';
            document.getElementById('satuan-grid').innerHTML = DD_SATUAN.map(
              (item, i) => {
                const cnt = M.filter(
                  (m) => m.u === item.val || m.u1 === item.val || m.u2 === item.val,
                ).length;
                return `<div class="satuan-chip">
      <span style="color:var(--text)">${esc(item.val)}</span>
      ${cnt ? `<span style="font-size:10px;color:var(--text3)">${cnt}</span>` : ''}
      <span class="chip-dot" onclick="openDDCtx(event,${i},'satuan')">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/></svg>
      </span>
    </div>`;
              },
            ).join('');
          }

          function openDDCtx(e, idx, type) {
            e.stopPropagation();
            _ddCtxIdx = idx;
            _ddCtxType = type;
            ctxIdx = -1;
            ctxType = '';
            const menu = resetMainCtxMenu();
            if (!menu) return;
            menu.classList.add('on');
            const r = e.target.closest('button, .chip-dot').getBoundingClientRect();
            let left = r.right - 140,
              top = r.bottom + 4;
            if (left < 4) left = 4;
            if (top + 100 > window.innerHeight) top = r.top - 100;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
          }

          function ctxEdit() {
            if (ctxType === 'mat') opEditM(ctxIdx);
            else if (ctxType === 'sup') opEditS(ctxIdx);
            else if (_ddCtxType === 'jenis') openEditJenis(_ddCtxIdx);
            else if (_ddCtxType === 'satuan') openEditSatuan(_ddCtxIdx);
            closeCtx();
          }

          function ctxDelete() {
            if (ctxType === 'mat') {
              const m = M[ctxIdx],
                idx = ctxIdx;
              closeCtx();
              showConfirm(
                'Hapus Material?',
                `"${m.n}" akan dihapus permanen.`,
                async () => {
                  try {
                    await api('DELETE', `/materials/${m.id}`);
                    M.splice(idx, 1);
                    rDB();
                    toast('Material dihapus');
                  } catch { }
                },
              );
            } else if (ctxType === 'sup') {
              const s = S[ctxIdx],
                idx = ctxIdx;
              closeCtx();
              showConfirm(
                'Hapus Supplier?',
                `"${s.n}" akan dihapus permanen.`,
                async () => {
                  try {
                    await api('DELETE', `/suppliers/${s.id}`);
                    S.splice(idx, 1);
                    rSup();
                    toast('Supplier dihapus');
                  } catch { }
                },
              );
            } else if (_ddCtxType === 'jenis') {
              const i = _ddCtxIdx;
              closeCtx();
              doDelJenis(i);
            } else if (_ddCtxType === 'satuan') {
              const i = _ddCtxIdx;
              closeCtx();
              doDelSatuan(i);
            }
          }

          // ── JENIS CRUD ──
          function openAddJenis() {
            document.getElementById('jenis-edit-idx').value = '';
            document.getElementById('jenis-edit-val').value = '';
            document.getElementById('jenis-edit-icon').value = 'circle';
            document.getElementById('mo-jenis-title').textContent =
              'Tambah Jenis Material';
            buildIconPicker('circle');
            oModal('mo-jenis');
          }
          function openEditJenis(i) {
            const item = DD_JENIS[i];
            document.getElementById('jenis-edit-idx').value = i;
            document.getElementById('jenis-edit-val').value = item.val;
            const icon = item.icon || DD_ICON_DEFAULT[item.val] || 'circle';
            document.getElementById('jenis-edit-icon').value = icon;
            document.getElementById('mo-jenis-title').textContent =
              'Edit Jenis Material';
            buildIconPicker(icon);
            oModal('mo-jenis');
          }
          function buildIconPicker(selected) {
            document.getElementById('icon-picker').innerHTML = Object.keys(DD_ICONS)
              .map(
                (k) => `
    <button class="icon-opt ${k === selected ? 'on' : ''}" onclick="selectIcon('${k}')" title="${k}">
      ${getIconSvg(k)}
    </button>`,
              )
              .join('');
          }
          function selectIcon(k) {
            document.getElementById('jenis-edit-icon').value = k;
            document
              .querySelectorAll('.icon-opt')
              .forEach((el) => el.classList.remove('on'));
            document.querySelectorAll('.icon-opt').forEach((el) => {
              if (el.title === k) el.classList.add('on');
            });
          }
          async function saveJenis() {
            const val = document.getElementById('jenis-edit-val').value.trim();
            const icon =
              document.getElementById('jenis-edit-icon').value || 'circle';
            const idxStr = document.getElementById('jenis-edit-idx').value;
            if (!val) {
              toast('Nama jenis wajib diisi', 'error');
              return;
            }

            if (idxStr === '') {
              // ADD
              if (jenisVals().includes(val)) {
                toast('Jenis sudah ada', 'error');
                return;
              }
              try {
                const item = await api('POST', '/data-dump', {
                  tipe: 'jenis',
                  nilai: val,
                  icon,
                });
                DD_JENIS.push({ id: item.id, val, icon });
                cModal('mo-jenis');
                rDD();
                buildPills();
                toast('Jenis ditambahkan');
              } catch { }
            } else {
              // EDIT
              const i = parseInt(idxStr);
              const item = DD_JENIS[i];
              try {
                await api('PUT', `/data-dump/${item.id}`, { nilai: val, icon });
                DD_JENIS[i] = { ...item, val, icon };
                // update M array jenis name kalau berubah
                if (item.val !== val)
                  M.forEach((m) => {
                    if (m.j === item.val) m.j = val;
                  });
                cModal('mo-jenis');
                rDD();
                buildPills();
                toast('Jenis diupdate');
              } catch { }
            }
          }
          function doDelJenis(i) {
            const item = DD_JENIS[i];
            const cnt = M.filter((m) => m.j === item.val).length;
            if (cnt > 0) {
              toast(
                `Tidak bisa hapus — "${item.val}" dipakai ${cnt} material`,
                'error',
              );
              return;
            }
            showConfirm(
              'Hapus Jenis?',
              `"${item.val}" akan dihapus permanen.`,
              async () => {
                try {
                  await api('DELETE', `/data-dump/${item.id}`);
                  DD_JENIS.splice(i, 1);
                  rDD();
                  buildPills();
                  toast('Jenis dihapus');
                } catch { }
              },
            );
          }

          // ── SATUAN CRUD ──
          function openAddSatuan() {
            document.getElementById('satuan-edit-idx').value = '';
            document.getElementById('satuan-edit-val').value = '';
            document.getElementById('mo-satuan-title').textContent =
              'Tambah Satuan';
            oModal('mo-satuan');
          }
          function openEditSatuan(i) {
            const item = DD_SATUAN[i];
            document.getElementById('satuan-edit-idx').value = i;
            document.getElementById('satuan-edit-val').value = item.val;
            document.getElementById('mo-satuan-title').textContent = 'Edit Satuan';
            oModal('mo-satuan');
          }
          async function saveSatuan() {
            const val = document.getElementById('satuan-edit-val').value.trim();
            const idxStr = document.getElementById('satuan-edit-idx').value;
            if (!val) {
              toast('Nama satuan wajib diisi', 'error');
              return;
            }

            if (idxStr === '') {
              if (satuanVals().includes(val)) {
                toast('Satuan sudah ada', 'error');
                return;
              }
              try {
                const item = await api('POST', '/data-dump', {
                  tipe: 'satuan',
                  nilai: val,
                });
                DD_SATUAN.push({ id: item.id, val });
                cModal('mo-satuan');
                rDD();
                toast('Satuan ditambahkan');
              } catch { }
            } else {
              const i = parseInt(idxStr);
              const item = DD_SATUAN[i];
              const cnt = M.filter(
                (m) => m.u === item.val || m.u1 === item.val || m.u2 === item.val,
              ).length;
              if (cnt > 0) {
                toast(
                  `Tidak bisa edit — "${item.val}" dipakai ${cnt} material`,
                  'error',
                );
                return;
              }
              try {
                await api('PUT', `/data-dump/${item.id}`, { nilai: val });
                DD_SATUAN[i] = { ...item, val };
                cModal('mo-satuan');
                rDD();
                toast('Satuan diupdate');
              } catch { }
            }
          }
          function doDelSatuan(i) {
            const item = DD_SATUAN[i];
            const cnt = M.filter(
              (m) => m.u === item.val || m.u1 === item.val || m.u2 === item.val,
            ).length;
            if (cnt > 0) {
              toast(
                `Tidak bisa hapus — "${item.val}" dipakai ${cnt} material`,
                'error',
              );
              return;
            }
            showConfirm(
              'Hapus Satuan?',
              `"${item.val}" akan dihapus permanen.`,
              async () => {
                try {
                  await api('DELETE', `/data-dump/${item.id}`);
                  DD_SATUAN.splice(i, 1);
                  rDD();
                  toast('Satuan dihapus');
                } catch { }
              },
            );
          }
