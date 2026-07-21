          function lCfg() {
            document.getElementById('s-mg').value = cfg.mg;
            document.getElementById('s-pb').value = cfg.pb;
            document.getElementById('s-m1').value = cfg.m1;
            document.getElementById('s-m2').value = cfg.m2;
            document.getElementById('s-m3').value = cfg.m3;
            document.getElementById('info-email').textContent = currentEmail || '—';
            document.getElementById('info-mat').textContent = M.length;
            document.getElementById('info-sup').textContent = S.length;
            document.getElementById('export-count').textContent = M.length;
            const rcEl = document.getElementById('recalc-prod-count');
            if (rcEl) rcEl.textContent = PRODUCTS.length;
            document.getElementById('import-status').innerHTML = '';
            rDD();
            loadCalcConfigs(true).then(rCalcCfgAdmin);
          }

          // ── KONFIGURASI KALKULATOR (Admin only) — Channel Letter / Neonbox / Box ──
          // Harga & parameter tunable disimpan di calc_price_configs (bukan hardcode),
          // lihat memory/project_calculator_baru.md. Worker gate write admin-only.
          const CALC_CFG_META_FIELDS = {
            channel_letter: [
              { key: 'loading_factor', label: 'Loading Factor', type: 'number', step: '0.1' },
              { key: 'fallback_cost_ratio', label: 'Fallback Cost Ratio (0-1)', type: 'number', step: '0.01' },
            ],
            neonbox: [
              { key: 'recipe_product_id', label: 'Resep HPP (Produk)', type: 'product-select' },
              { key: 'fallback_cost_ratio', label: 'Fallback Cost Ratio (0-1)', type: 'number', step: '0.01' },
            ],
            box_tebal: [
              { key: 'durasi_cut_factor', label: 'Durasi Cutting (detik/cm)', type: 'number', step: '0.01' },
            ],
            box_fabrikasi: [
              { key: 'flat_fee', label: 'Flat Fee (Rp)', type: 'number', step: '1000' },
              { key: 'margin_pct', label: 'Margin (0-1)', type: 'number', step: '0.01' },
            ],
          };
          const CALC_CFG_TYPES = [
            { key: 'channel_letter', label: 'Channel Letter (Rp/cm per huruf)' },
            { key: 'neonbox', label: 'Neonbox (Rp/cm²)' },
            { key: 'box_tebal', label: 'Box — Tebal Bahan (Rp/cm²)' },
            { key: 'box_fabrikasi', label: 'Box — Fabrikasi' },
          ];

          function rCalcCfgAdmin() {
            const card = document.getElementById('calc-cfg-admin-card');
            if (!card) return;
            if (!isAdmin()) { card.style.display = 'none'; return; }
            card.style.display = '';
            const cont = document.getElementById('calc-cfg-admin-body');
            cont.innerHTML = CALC_CFG_TYPES.map((t) => `
              <div class="set-section-label" style="margin-top:14px">${esc(t.label)}</div>
              <div id="calc-cfg-list-${t.key}"></div>
              <button class="btn btn-ghost btn-sm" style="margin-top:6px" onclick="calcCfgAddNew('${t.key}')">+ Tambah Jenis</button>
            `).join('');
            CALC_CFG_TYPES.forEach((t) => rCalcCfgList(t.key));
          }

          function rCalcCfgList(type) {
            const el = document.getElementById('calc-cfg-list-' + type);
            if (!el) return;
            const rows = CALC_CONFIGS[type] || [];
            if (!rows.length) { el.innerHTML = '<div class="mini-empty">Belum ada data.</div>'; return; }
            const metaFields = CALC_CFG_META_FIELDS[type] || [];
            el.innerHTML = rows.map((r) => {
              const metaInputs = metaFields.map((f) => {
                const val = r.meta?.[f.key];
                if (f.type === 'product-select') {
                  const opts = ['<option value="">— tidak ditautkan —</option>']
                    .concat((PRODUCTS || []).map((p) =>
                      `<option value="${p.id}"${String(val) === String(p.id) ? ' selected' : ''}>${esc(p.nama)}</option>`));
                  return `<div class="fld" style="margin:0;min-width:160px"><label>${esc(f.label)}</label><select class="inp" id="cfgm-${r.id}-${f.key}">${opts.join('')}</select></div>`;
                }
                return `<div class="fld" style="margin:0;width:130px"><label>${esc(f.label)}</label><input type="number" step="${f.step || 'any'}" class="inp" id="cfgm-${r.id}-${f.key}" value="${val ?? ''}"></div>`;
              }).join('');
              return `<div class="calc-card" style="margin-bottom:8px;padding:10px 12px">
                <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
                  <div class="fld" style="margin:0;flex:1;min-width:160px"><label>Nama</label><input class="inp" id="cfgn-${r.id}" value="${esc(r.nama)}"></div>
                  <div class="fld" style="margin:0;width:110px"><label>Harga</label><input type="number" class="inp" id="cfgh-${r.id}" value="${r.harga}"></div>
                  ${metaInputs}
                  <label style="display:flex;align-items:center;gap:5px;font-size:11px;color:var(--text3)"><input type="checkbox" id="cfga-${r.id}" ${r.aktif !== false ? 'checked' : ''}> Aktif</label>
                  <button class="btn btn-acc btn-sm" onclick="calcCfgSave('${type}','${r.id}')">Simpan</button>
                  <button class="btn btn-danger btn-sm" onclick="calcCfgDelete('${type}','${r.id}')">Hapus</button>
                </div>
              </div>`;
            }).join('');
          }

          async function calcCfgSave(type, id) {
            const metaFields = CALC_CFG_META_FIELDS[type] || [];
            const meta = {};
            metaFields.forEach((f) => {
              const el = document.getElementById(`cfgm-${id}-${f.key}`);
              if (!el) return;
              meta[f.key] = f.type === 'product-select' ? (el.value || null) : (el.value === '' ? null : parseFloat(el.value));
            });
            const payload = {
              nama: document.getElementById(`cfgn-${id}`).value.trim(),
              harga: parseFloat(document.getElementById(`cfgh-${id}`).value) || 0,
              aktif: document.getElementById(`cfga-${id}`).checked,
              meta,
            };
            try {
              const s = await api('PUT', `/calc-configs/${id}`, payload);
              const idx = (CALC_CONFIGS[type] || []).findIndex((x) => x.id === id);
              if (idx >= 0) CALC_CONFIGS[type][idx] = s;
              toast('Tersimpan');
            } catch { toast('Gagal simpan', 'error'); }
          }

          function calcCfgDelete(type, id) {
            showConfirm('Hapus konfigurasi?', 'Baris ini akan dihapus permanen.', async () => {
              try {
                await api('DELETE', `/calc-configs/${id}`);
                CALC_CONFIGS[type] = (CALC_CONFIGS[type] || []).filter((x) => x.id !== id);
                rCalcCfgList(type);
                toast('Dihapus');
              } catch { toast('Gagal hapus', 'error'); }
            });
          }

          async function calcCfgAddNew(type) {
            const nama = prompt('Nama jenis baru?');
            if (!nama) return;
            try {
              const s = await api('POST', '/calc-configs', {
                calc_type: type, nama, harga: 0, meta: {}, sort_order: (CALC_CONFIGS[type] || []).length + 1,
              });
              CALC_CONFIGS[type] = CALC_CONFIGS[type] || [];
              CALC_CONFIGS[type].push(s);
              rCalcCfgList(type);
              toast('Ditambahkan — isi harga & parameter lalu Simpan');
            } catch { toast('Gagal tambah', 'error'); }
          }

          async function svSet() {
            cfg.mg = parseFloat(document.getElementById('s-mg').value) || 0;
            cfg.pb = parseFloat(document.getElementById('s-pb').value) || 1;
            cfg.m1 = parseFloat(document.getElementById('s-m1').value) || 0;
            cfg.m2 = parseFloat(document.getElementById('s-m2').value) || 0;
            cfg.m3 = parseFloat(document.getElementById('s-m3').value) || 0;
            uCalc();
            try {
              await api('PUT', '/settings', {
                margin: cfg.mg,
                pembulatan: cfg.pb,
                margin1: cfg.m1,
                margin2: cfg.m2,
                margin3: cfg.m3,
              });
              toast('Settings disimpan');
            } catch { }
          }
