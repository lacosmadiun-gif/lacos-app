          const DD_ICONS = {
            box: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>`,
            layers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>`,
            zap: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>`,
            wrench: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/></svg>`,
            tag: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>`,
            circle: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/></svg>`,
            square: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/></svg>`,
            grid: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18"/><path d="M3 12h18"/><rect x="3" y="3" width="18" height="18" rx="2"/></svg>`,
            tool: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12.586 12.586 19 19"/><path d="M3.688 3.037a.497.497 0 0 0-.651.651l6.5 15.999a.501.501 0 0 0 .947-.062l1.569-6.083a2 2 0 0 1 1.448-1.479l6.124-1.579a.5.5 0 0 0 .063-.947z"/></svg>`,
            cpu: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20v2"/><path d="M12 2v2"/><path d="M17 20v2"/><path d="M17 2v2"/><path d="M2 12h2"/><path d="M2 17h2"/><path d="M2 7h2"/><path d="M20 12h2"/><path d="M20 17h2"/><path d="M20 7h2"/><path d="M7 20v2"/><path d="M7 2v2"/><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="8" y="8" width="8" height="8" rx="1"/></svg>`,
            package: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/></svg>`,
            anchor: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1"/><path d="m5 8 3-3 5.5 3-2.36 3.5"/><path d="M4.24 14.5a5 5 0 0 0 6.88 6"/><path d="M13.76 17.5a5 5 0 0 0-6.88-6"/></svg>`,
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
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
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
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
      </span>
    </div>`;
              },
            ).join('');

            // Warna chips
            document.getElementById('warna-count').textContent =
              DD_WARNA.length + ' warna';
            document.getElementById('warna-grid').innerHTML = DD_WARNA.map(
              (item, i) => {
                const cnt = M.filter((m) => m.w === item.val).length;
                return `<div class="satuan-chip">
      <span style="color:var(--text)">${esc(item.val)}</span>
      ${cnt ? `<span style="font-size:10px;color:var(--text3)">${cnt}</span>` : ''}
      <span class="chip-dot" onclick="openDDCtx(event,${i},'warna')">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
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
            else if (_ddCtxType === 'warna') openEditWarna(_ddCtxIdx);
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
            } else if (_ddCtxType === 'warna') {
              const i = _ddCtxIdx;
              closeCtx();
              doDelWarna(i);
            }
          }

          // ── JENIS CRUD ──
          function openAddJenis() {
            document.getElementById('jenis-edit-idx').value = '';
            document.getElementById('jenis-edit-val').value = '';
            document.getElementById('jenis-edit-icon').value = 'circle';
            document.getElementById('jenis-edit-pakai-warna').checked = false;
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
            document.getElementById('jenis-edit-pakai-warna').checked = !!item.pakaiWarna;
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
            const pakaiWarna = document.getElementById('jenis-edit-pakai-warna').checked;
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
                  pakai_warna: pakaiWarna,
                });
                DD_JENIS.push({ id: item.id, val, icon, pakaiWarna });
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
                await api('PUT', `/data-dump/${item.id}`, { nilai: val, icon, pakai_warna: pakaiWarna });
                DD_JENIS[i] = { ...item, val, icon, pakaiWarna };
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

          // ── WARNA CRUD ── (dipakai form Tambah/Edit Material saat jenis pakai_warna=true)
          function openAddWarna() {
            document.getElementById('warna-edit-idx').value = '';
            document.getElementById('warna-edit-val').value = '';
            document.getElementById('mo-warna-title').textContent = 'Tambah Warna';
            oModal('mo-warna');
          }
          function openEditWarna(i) {
            const item = DD_WARNA[i];
            document.getElementById('warna-edit-idx').value = i;
            document.getElementById('warna-edit-val').value = item.val;
            document.getElementById('mo-warna-title').textContent = 'Edit Warna';
            oModal('mo-warna');
          }
          async function saveWarna() {
            const val = document.getElementById('warna-edit-val').value.trim();
            const idxStr = document.getElementById('warna-edit-idx').value;
            if (!val) {
              toast('Nama warna wajib diisi', 'error');
              return;
            }

            if (idxStr === '') {
              if (warnaVals().includes(val)) {
                toast('Warna sudah ada', 'error');
                return;
              }
              try {
                const item = await api('POST', '/data-dump', {
                  tipe: 'warna',
                  nilai: val,
                });
                DD_WARNA.push({ id: item.id, val });
                cModal('mo-warna');
                rDD();
                toast('Warna ditambahkan');
              } catch { }
            } else {
              const i = parseInt(idxStr);
              const item = DD_WARNA[i];
              const cnt = M.filter((m) => m.w === item.val).length;
              if (cnt > 0) {
                toast(
                  `Tidak bisa edit — "${item.val}" dipakai ${cnt} material`,
                  'error',
                );
                return;
              }
              try {
                await api('PUT', `/data-dump/${item.id}`, { nilai: val });
                DD_WARNA[i] = { ...item, val };
                cModal('mo-warna');
                rDD();
                toast('Warna diupdate');
              } catch { }
            }
          }
          function doDelWarna(i) {
            const item = DD_WARNA[i];
            const cnt = M.filter((m) => m.w === item.val).length;
            if (cnt > 0) {
              toast(
                `Tidak bisa hapus — "${item.val}" dipakai ${cnt} material`,
                'error',
              );
              return;
            }
            showConfirm(
              'Hapus Warna?',
              `"${item.val}" akan dihapus permanen.`,
              async () => {
                try {
                  await api('DELETE', `/data-dump/${item.id}`);
                  DD_WARNA.splice(i, 1);
                  rDD();
                  toast('Warna dihapus');
                } catch { }
              },
            );
          }
