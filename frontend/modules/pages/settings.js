          let _ppnRate = 12; // default PPN rate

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
            loadPpnRate();
          }

          async function loadPpnRate() {
            try {
              const res = await api('GET', '/finance/settings/ppn');
              if (res && res.ppn_rate) {
                _ppnRate = res.ppn_rate;
                updatePpnButtons();
              }
            } catch (e) {
              console.warn('[settings] loadPpnRate error:', e.message);
            }
          }

          function updatePpnButtons() {
            const btn11 = document.getElementById('ppn-11-btn');
            const btn12 = document.getElementById('ppn-12-btn');
            if (!btn11 || !btn12) return;
            btn11.classList.toggle('on', _ppnRate === 11);
            btn12.classList.toggle('on', _ppnRate !== 11);
          }

          async function setPpnRate(rate) {
            try {
              const res = await api('PUT', '/finance/settings/ppn', { ppn_rate: rate });
              if (res && res.ppn_rate) {
                _ppnRate = res.ppn_rate;
                updatePpnButtons();
                if (window.invalidatePpnRateCache) window.invalidatePpnRateCache();
                toast(`PPN diubah menjadi ${rate}%`);
              }
            } catch (e) {
              toast('Gagal mengubah PPN rate: ' + e.message, 'error');
            }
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
              { key: 'margin_pct', label: 'Margin (%)', type: 'percent', step: '1' },
            ],
          };
          const CALC_CFG_TYPES = [
            { key: 'channel_letter', shortLabel: 'Channel Letter', sub: 'Rp per cm per huruf — dipakai untuk hitung HPP channel letter' },
            { key: 'neonbox', shortLabel: 'Neonbox', sub: 'Rp per cm² per jenis finishing' },
            { key: 'box_tebal', shortLabel: 'Box — Tebal Bahan', sub: 'Rp per cm² per ketebalan bahan' },
            { key: 'box_fabrikasi', shortLabel: 'Box — Fabrikasi', sub: 'Flat fee dan margin per tipe fabrikasi' },
          ];
          // Tab aktif dipilih via sub-tab (mode-toggle) — dulu 4 tipe di-stack sekaligus
          // dalam 1 card, kerasa "numpuk"; sekarang cuma 1 tipe kelihatan dalam satu waktu,
          // sama pola dgn tab switcher di halaman Calculator sendiri.
          let _calcCfgActiveType = 'channel_letter';

          function calcCfgSetTab(type) {
            _calcCfgActiveType = type;
            rCalcCfgAdmin();
          }

          // Kolom grid dinamis per tipe — field meta beda jumlah/lebar per tipe (mis. Neonbox
          // punya dropdown produk yg lebih lebar dari sekadar angka). Header & baris item pakai
          // string kolom yang sama persis supaya rata sempurna (pola sama dgn .calc-row-head/
          // .calc-item-row di Calculator Umum, cuma kolomnya data-driven karena beda per tipe).
          function _calcCfgGridCols(type) {
            const metaFields = CALC_CFG_META_FIELDS[type] || [];
            const metaCols = metaFields.map((f) => f.type === 'product-select' ? 'minmax(140px,1.2fr)' : '108px').join(' ');
            return `minmax(0,1.4fr) 96px ${metaCols} 56px 60px`.trim();
          }

          function rCalcCfgAdmin() {
            const card = document.getElementById('calc-cfg-admin-card');
            if (!card) return;
            if (!isAdmin()) { card.style.display = 'none'; return; }
            card.style.display = '';
            const activeType = CALC_CFG_TYPES.find((t) => t.key === _calcCfgActiveType) || CALC_CFG_TYPES[0];
            const cont = document.getElementById('calc-cfg-admin-body');
            cont.innerHTML = `
              <div class="mode-toggle" style="margin-bottom:12px;flex-wrap:wrap;height:auto">
                ${CALC_CFG_TYPES.map((t) => `<button class="mode-btn${t.key === activeType.key ? ' on' : ''}" style="padding:6px 12px" onclick="calcCfgSetTab('${t.key}')">${esc(t.shortLabel)}</button>`).join('')}
              </div>
              <div style="font-size:12px;color:var(--text3);margin-bottom:12px">${esc(activeType.sub)}</div>
              <div id="calc-cfg-list-active"></div>
              <button class="btn btn-ghost btn-sm" style="margin-top:12px;display:inline-flex;align-items:center;gap:6px" onclick="calcCfgAddNew('${activeType.key}')">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                Tambah Jenis ${esc(activeType.shortLabel)}
              </button>
            `;
            rCalcCfgList(activeType.key);
          }

          function rCalcCfgList(type) {
            const el = document.getElementById('calc-cfg-list-active');
            if (!el || type !== _calcCfgActiveType) return;
            const rows = CALC_CONFIGS[type] || [];
            const metaFields = CALC_CFG_META_FIELDS[type] || [];
            const cols = _calcCfgGridCols(type);
            const headHtml = `<div style="display:grid;grid-template-columns:${cols};gap:8px;padding:8px 12px;background:var(--bg2);color:var(--text3);font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;border-bottom:1px solid var(--border)">
              <span>Nama Jenis</span><span>Harga / Rate</span>${metaFields.map((f) => `<span>${esc(f.label)}</span>`).join('')}<span style="text-align:center">Aktif</span><span></span>
            </div>`;
            if (!rows.length) {
              el.innerHTML = `<div style="border:1px solid var(--border);border-radius:var(--r-sm);overflow:hidden">${headHtml}<div class="mini-empty" style="padding:20px;text-align:center;color:var(--text3);font-size:12px">Belum ada konfigurasi untuk tipe ini.</div></div>`;
              return;
            }
            const rowsHtml = rows.map((r) => {
              const metaInputs = metaFields.map((f) => {
                const val = r.meta?.[f.key];
                if (f.type === 'product-select') {
                  const opts = ['<option value="">— tidak ditautkan —</option>']
                    .concat((PRODUCTS || []).map((p) =>
                      `<option value="${p.id}"${String(val) === String(p.id) ? ' selected' : ''}>${esc(p.nama)}</option>`));
                  return `<select class="inp" style="font-size:12px;padding:5px 8px" id="cfgm-${r.id}-${f.key}">${opts.join('')}</select>`;
                }
                if (f.type === 'percent') {
                  const pctVal = val == null || val === '' ? '' : Math.round(Number(val) * 100 * 100) / 100;
                  return `<input type="number" step="${f.step || '1'}" class="inp" style="font-size:12px;padding:5px 8px" id="cfgm-${r.id}-${f.key}" value="${pctVal}">`;
                }
                return `<input type="number" step="${f.step || 'any'}" class="inp" style="font-size:12px;padding:5px 8px" id="cfgm-${r.id}-${f.key}" value="${val ?? ''}">`;
              }).join('');
              return `<div style="display:grid;grid-template-columns:${cols};gap:8px;align-items:center;padding:8px 12px;border-top:1px solid var(--border)">
                <input class="inp" style="font-size:12px;padding:5px 8px" id="cfgn-${r.id}" value="${esc(r.nama)}">
                <input type="number" class="inp" style="font-size:12px;padding:5px 8px" id="cfgh-${r.id}" value="${r.harga}">
                ${metaInputs}
                <label style="display:flex;justify-content:center;cursor:pointer"><input type="checkbox" id="cfga-${r.id}" ${r.aktif !== false ? 'checked' : ''}></label>
                <div style="display:flex;gap:4px;justify-content:flex-end">
                  <button class="btn-icon" onclick="calcCfgSave('${type}','${r.id}')" title="Simpan Perubahan">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg>
                  </button>
                  <button class="btn-icon" style="color:var(--danger-soft)" onclick="calcCfgDelete('${type}','${r.id}')" title="Hapus Konfigurasi">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </div>
              </div>`;
            }).join('');
            el.innerHTML = `<div style="border:1px solid var(--border);border-radius:var(--r-sm);overflow:hidden">${headHtml}${rowsHtml}</div>`;
          }

          async function calcCfgSave(type, id) {
            const metaFields = CALC_CFG_META_FIELDS[type] || [];
            const meta = {};
            metaFields.forEach((f) => {
              const el = document.getElementById(`cfgm-${id}-${f.key}`);
              if (!el) return;
              if (f.type === 'product-select') meta[f.key] = el.value || null;
              else if (f.type === 'percent') meta[f.key] = el.value === '' ? null : parseFloat(el.value) / 100;
              else meta[f.key] = el.value === '' ? null : parseFloat(el.value);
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
