          function popJ(elOrId, sel) {
            const id = typeof elOrId === 'string' ? elOrId : elOrId.id;
            csSetOptions(id, [
              {val:'', label:'— Pilih —'},
              ...jenisVals().map(j => ({val:j, label:j}))
            ], sel);
          }
          function popS(elOrId, sel) {
            const id = typeof elOrId === 'string' ? elOrId : elOrId.id;
            csSetOptions(id, [
              {val:'', label:'—'},
              ...satuanVals().map(s => ({val:s, label:s}))
            ], sel);
          }
          function popSup(sel) {
            csSetOptions('ms', [
              {val:'', label:'— Kosong —'},
              ...S.map(s => ({val:s.id, label:s.n}))
            ], sel);
          }

          function openAddMat() {
            document.getElementById('mi').value = '';
            document.getElementById('mo-mt').textContent = 'Tambah Material';
            ['mn', 'mh', 'mhj', 'mhj1', 'mhj2', 'mv1', 'mv2'].forEach(
              (id) => (document.getElementById(id).value = ''),
            );
            popJ(document.getElementById('mj'), '');
            popSup('');
            ['mu', 'mu1', 'mu2'].forEach((id) =>
              popS(document.getElementById(id), ''),
            );
            document.getElementById('mo-ale').innerHTML = '';
            oModal('mo-m');
          }
          function opEditM(idx) {
            const m = M[idx];
            document.getElementById('mi').value = idx;
            document.getElementById('mo-mt').textContent = 'Edit Material';
            document.getElementById('mn').value = m.n;
            document.getElementById('mh').value = m.h || '';
            document.getElementById('mhj').value = m.hj || '';
            document.getElementById('mhj1').value = m.hj1 || '';
            document.getElementById('mhj2').value = m.hj2 || '';
            document.getElementById('mv1').value = m.v1 || '';
            document.getElementById('mv2').value = m.v2 || '';
            popJ(document.getElementById('mj'), m.j);
            const supplierMatch = S.find(s => s.id === m.s || s.n === m.s);
            popSup(supplierMatch?.id || '');
            popS(document.getElementById('mu'), m.u);
            popS(document.getElementById('mu1'), m.u1 || '');
            popS(document.getElementById('mu2'), m.u2 || '');
            document.getElementById('mo-ale').innerHTML = '';
            oModal('mo-m');
          }
          async function svMat() {
            const n = document.getElementById('mn').value.trim(),
              j = csVal('mj'),
              u = csVal('mu');
            if (!n || !j || !u) {
              document.getElementById('mo-ale').innerHTML =
                '<div class="ale">Nama, Jenis, dan Unit wajib diisi.</div>';
              return;
            }
            const supplierId = csVal('ms');
            const supplierName = S.find(s => s.id === supplierId)?.n || supplierId || null;
            const d = {
              nama: n,
              supplier: supplierName,
              jenis: j,
              harga_beli: parseFloat(document.getElementById('mh').value) || null,
              harga_jual: parseFloat(document.getElementById('mhj').value) || null,
              harga_jual_1: parseFloat(document.getElementById('mhj1').value) || null,
              harga_jual_2: parseFloat(document.getElementById('mhj2').value) || null,
              unit: u,
              vol_1: parseFloat(document.getElementById('mv1').value) || null,
              unit_1: csVal('mu1') || null,
              vol_2: parseFloat(document.getElementById('mv2').value) || null,
              unit_2: csVal('mu2') || null,
            };
            const btn = document.getElementById('mat-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menyimpan...';
            try {
              const idxStr = document.getElementById('mi').value;
              if (idxStr !== '') {
                const idx = parseInt(idxStr);
                const saved = await api('PUT', `/materials/${M[idx].id}`, d);
                const prev = M[idx];
                M[idx] = {
                  ...prev,
                  id: prev.id,
                  n: saved.nama,
                  s: saved.supplier,
                  j: saved.jenis,
                  h: saved.harga_beli,
                  hj: saved.harga_jual || 0,
                  hj1: saved.harga_jual_1 || 0,
                  hj2: saved.harga_jual_2 || 0,
                  u: saved.unit,
                  v1: saved.vol_1,
                  u1: saved.unit_1,
                  v2: saved.vol_2,
                  u2: saved.unit_2,
                  sq: saved.stok_qty ?? prev.sq,
                  sm: saved.stok_min ?? prev.sm,
                  created_at: saved.created_at ?? prev.created_at,
                  updated_at: saved.updated_at ?? prev.updated_at,
                };
                toast('Material diupdate');
              } else {
                const saved = await api('POST', '/materials', d);
                M.push({
                  id: saved.id,
                  n: saved.nama,
                  s: saved.supplier,
                  j: saved.jenis,
                  h: saved.harga_beli,
                  hj: saved.harga_jual || 0,
                  hj1: saved.harga_jual_1 || 0,
                  hj2: saved.harga_jual_2 || 0,
                  u: saved.unit,
                  v1: saved.vol_1,
                  u1: saved.unit_1,
                  v2: saved.vol_2,
                  u2: saved.unit_2,
                  sq: saved.stok_qty ?? 0,
                  sm: saved.stok_min ?? 0,
                  created_at: saved.created_at,
                  updated_at: saved.updated_at,
                });
                toast('Material ditambahkan');
              }
              cModal('mo-m');
              rDB();
            } catch { }
            btn.disabled = false;
            btn.innerHTML = 'Simpan';
          }
          // ── HARGA PER SUPPLIER (material_suppliers) ──
          // Terpisah dari field "Harga Beli" di form Edit Material (itu tetap acuan quoting
          // Calculator). Ini murni buat Pengadaan pilih harga yang benar sesuai supplier PO.
          let _suppPriceMatId = null;

          function ctxSupplierPrices() {
            const m = M[ctxIdx];
            closeCtx();
            if (m) showSupplierPrices(m.id, m.n);
          }

          async function showSupplierPrices(matId, matNama) {
            _suppPriceMatId = matId;
            document.getElementById('mo-supp-title').textContent = 'Harga Supplier: ' + (matNama || 'Material');
            document.getElementById('mo-supp-body').innerHTML =
              '<div style="text-align:center;padding:24px;color:var(--text3)"><span class="spinner" style="display:inline-block;margin-right:8px"></span>Memuat...</div>';
            oModal('mo-mat-supp');
            await renderSupplierPrices();
          }

          async function renderSupplierPrices() {
            const matId = _suppPriceMatId;
            const body = document.getElementById('mo-supp-body');
            try {
              const rows = await api('GET', `/materials/${matId}/suppliers`);
              const list = Array.isArray(rows) ? rows : [];
              const usedIds = new Set(list.map((r) => r.supplier_id));
              const availOpts = S.filter((s) => !usedIds.has(s.id));
              const addFormHtml = `<div style="display:flex;gap:6px;margin-bottom:14px;align-items:center">
          <select id="supp-add-sel" class="inp" style="flex:1;font-size:12px">
            <option value="">— Pilih Supplier —</option>
            ${availOpts.map((s) => `<option value="${s.id}">${esc(s.n)}</option>`).join('')}
          </select>
          <input type="number" id="supp-add-harga" class="inp" style="width:120px;font-size:12px" placeholder="Harga" min="0" step="1" />
          <button class="btn-icon" style="color:var(--accent)" onclick="addSupplierPrice()" title="Tambah">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
          </button>
        </div>`;
              if (!list.length) {
                body.innerHTML = addFormHtml +
                  '<div style="text-align:center;padding:16px;color:var(--text3);font-size:12px">Belum ada harga per-supplier untuk material ini. Pengadaan akan pakai harga acuan (field Harga Beli) sampai ditambahkan di sini.</div>';
                return;
              }
              const rowsHtml = list.map((r) => `
          <tr>
            <td>${esc(r.supplier_nama || '—')}</td>
            <td class="tdr">${idr(r.harga)}</td>
            <td style="text-align:center">
              ${r.is_default
                ? '<span class="tag" style="font-size:9px;padding:2px 7px;background:rgba(34,197,94,.15);color:var(--success)">Default</span>'
                : `<button class="btn-ghost" style="font-size:11px;padding:2px 8px" onclick="setDefaultSupplierPrice('${r.id}')">Jadikan Default</button>`}
            </td>
            <td style="text-align:right">
              <button class="btn-icon" style="color:var(--accent2)" onclick="deleteSupplierPrice('${r.id}')" title="Hapus">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            </td>
          </tr>`).join('');
              body.innerHTML = addFormHtml + `<div class="tw"><table>
          <thead><tr><th>Supplier</th><th class="tdr">Harga</th><th>Default</th><th></th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table></div>`;
            } catch {
              body.innerHTML = '<div style="text-align:center;padding:24px;color:var(--accent2)">Gagal memuat harga supplier.</div>';
            }
          }

          async function addSupplierPrice() {
            const matId = _suppPriceMatId;
            const supplierId = document.getElementById('supp-add-sel').value;
            const harga = parseFloat(document.getElementById('supp-add-harga').value);
            if (!supplierId) { toast('Pilih supplier dulu', 'warn'); return; }
            if (!(harga >= 0)) { toast('Isi harga yang valid', 'warn'); return; }
            try {
              await api('POST', `/materials/${matId}/suppliers`, { supplier_id: supplierId, harga });
              toast('Harga supplier ditambahkan');
              await renderSupplierPrices();
            } catch { toast('Gagal menambah harga supplier', 'error'); }
          }

          async function setDefaultSupplierPrice(rowId) {
            try {
              await api('PUT', `/materials/${_suppPriceMatId}/suppliers/${rowId}`, { is_default: true });
              await renderSupplierPrices();
            } catch { toast('Gagal set default', 'error'); }
          }

          function deleteSupplierPrice(rowId) {
            showConfirm('Hapus Harga Supplier?', 'Harga ini akan dihapus dari material.', async () => {
              try {
                await api('DELETE', `/materials/${_suppPriceMatId}/suppliers/${rowId}`);
                toast('Harga supplier dihapus');
                await renderSupplierPrices();
              } catch { toast('Gagal hapus harga supplier', 'error'); }
            });
          }

          function openAddSup() {
            document.getElementById('si').value = '';
            document.getElementById('mo-st').textContent = 'Tambah Supplier';
            ['sn', 'sa', 'sp', 'sk'].forEach(
              (id) => (document.getElementById(id).value = ''),
            );
            oModal('mo-s');
          }
          function opEditS(i) {
            const s = S[i];
            document.getElementById('si').value = i;
            document.getElementById('mo-st').textContent = 'Edit Supplier';
            document.getElementById('sn').value = s.n;
            document.getElementById('sa').value = s.a || '';
            document.getElementById('sp').value = s.p || '';
            document.getElementById('sk').value = s.k || '';
            oModal('mo-s');
          }
          async function svSup() {
            const n = document.getElementById('sn').value.trim();
            if (!n) {
              alert('Nama wajib diisi');
              return;
            }
            const d = {
              nama: n,
              alamat: document.getElementById('sa').value,
              pic: document.getElementById('sp').value,
              kontak: document.getElementById('sk').value,
            };
            const btn = document.getElementById('sup-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Menyimpan...';
            try {
              const idxStr = document.getElementById('si').value;
              if (idxStr !== '') {
                const idx = parseInt(idxStr);
                const saved = await api('PUT', `/suppliers/${S[idx].id}`, d);
                S[idx] = {
                  id: S[idx].id,
                  n: saved.nama,
                  a: saved.alamat,
                  p: saved.pic,
                  k: saved.kontak,
                };
                toast('Supplier diupdate');
              } else {
                const saved = await api('POST', '/suppliers', d);
                S.push({
                  id: saved.id,
                  n: saved.nama,
                  a: saved.alamat,
                  p: saved.pic,
                  k: saved.kontak,
                });
                toast('Supplier ditambahkan');
              }
              cModal('mo-s');
              rSup();
            } catch { }
            btn.disabled = false;
            btn.innerHTML = 'Simpan';
          }
          document.querySelectorAll('.overlay').forEach((o) => {
            o.addEventListener('click', (e) => {
              if (e.target === o) cModal(o.id);
            });
          });

          // ── PRODUCTS ──
