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
