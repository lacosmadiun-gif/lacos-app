          // ── CALCULATOR — NEONBOX ──
          // Sell: panjang × lebar (cm) × harga_jual_per_cm² (tabel jenis finishing, admin-editable).
          // HPP: bukan tabel terpisah — dituntun lewat Calculator Umum. Admin bikin "resep 1
          // unit area" (bahan akrilik+rangka+LED dst) via tab Umum, simpan sebagai Produk, lalu
          // tautkan produk itu (recipe_product_id) ke jenis Neonbox di Settings. HPP/cm² recipe
          // = hpp produk ÷ luas produk saat disimpan — jadi update otomatis kalau harga bahan
          // berubah (re-hitung tiap load, bukan snapshot beku).
          let nbRows = [], nbRId = 0;

          function addNbRow() {
            nbRows.push({ id: nbRId++, panjang: '', lebar: '', cfgId: '', qty: 1 });
            rNbTab(); uNbTab();
          }
          function removeNbRow(id) {
            nbRows = nbRows.filter((r) => r.id !== id);
            rNbTab(); uNbTab();
          }
          function onNbRowField(id, field, val) {
            const r = nbRows.find((x) => x.id === id);
            if (!r) return;
            r[field] = val;
            rNbTab(); uNbTab();
          }
          // Rp/cm² dari resep produk (dibangun via Calculator Umum) — bukan snapshot beku,
          // dihitung ulang tiap kali supaya ikut harga bahan terbaru.
          function nbRecipeCostPerCm2(productId) {
            const p = (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).find((x) => x.id === productId);
            if (!p || !p.hpp) return 0;
            const areaCm2 = (Number(p.lebar) || 0) * (Number(p.tinggi) || 0);
            if (areaCm2 <= 0) return 0;
            return Number(p.hpp) / areaCm2;
          }
          function nbRowCalc(r) {
            const panjang = parseFloat(r.panjang) || 0;
            const lebar = parseFloat(r.lebar) || 0;
            const qty = parseFloat(r.qty) || 0;
            const luasCm2 = panjang * lebar;
            const cfgRow = calcCfgById('neonbox', r.cfgId);
            const sellUnit = cfgRow ? luasCm2 * (Number(cfgRow.harga) || 0) : 0;
            let hppUnit = 0;
            if (cfgRow) {
              const recipeId = cfgRow.meta?.recipe_product_id || null;
              const costCm2 = recipeId ? nbRecipeCostPerCm2(recipeId) : 0;
              if (costCm2 > 0) {
                hppUnit = luasCm2 * costCm2;
              } else {
                const ratio = cfgRow.meta?.fallback_cost_ratio ?? 0.4;
                hppUnit = sellUnit * ratio;
              }
            }
            return { luasCm2, sellUnit, sell: sellUnit * qty, hppUnit, hpp: hppUnit * qty };
          }

          function rNbTab() {
            const cont = document.getElementById('cnb-rows');
            if (!cont) return;
            if (!nbRows.length) {
              cont.innerHTML = '<div class="empty"><p style="font-size:12px">Belum ada baris. Klik "+ Tambah Baris".</p></div>';
              return;
            }
            const jenisOpts = calcCfgByType('neonbox').map((c) => ({ val: c.id, label: c.nama }));
            cont.innerHTML = nbRows.map((r) => {
              const calc = nbRowCalc(r);
              const selId = 'nb-jenis-' + r.id;
              CSEL_ONCHANGE[selId] = (val) => onNbRowField(r.id, 'cfgId', val);
              return `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="fld" style="margin:0;width:90px">
        <label>Panjang (cm)</label>
        <input type="number" class="inp" value="${r.panjang}" min="0" placeholder="0" oninput="onNbRowField(${r.id},'panjang',this.value)">
      </div>
      <div class="fld" style="margin:0;width:90px">
        <label>Lebar (cm)</label>
        <input type="number" class="inp" value="${r.lebar}" min="0" placeholder="0" oninput="onNbRowField(${r.id},'lebar',this.value)">
      </div>
      <div class="fld" style="margin:0;flex:1.4;min-width:200px">
        <label>Jenis Finishing</label>
        ${_cselHtml(selId, jenisOpts, r.cfgId, 'width:100%')}
      </div>
      <div class="fld" style="margin:0;width:64px">
        <label>Qty</label>
        <input type="number" class="inp" value="${r.qty}" min="1" oninput="onNbRowField(${r.id},'qty',this.value)">
      </div>
      <div style="min-width:110px;text-align:right">
        <div style="font-weight:700;font-size:13px">${idr(calc.sell)}</div>
        <div style="font-size:10.5px;color:var(--text3)">${Math.round(calc.luasCm2).toLocaleString('id-ID')} cm²</div>
      </div>
      <button class="btn-icon" onclick="removeNbRow(${r.id})" style="color:var(--accent2)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>`;
            }).join('');
          }

          function uNbTab() {
            let totalSell = 0, totalHpp = 0;
            const bdRows = [];
            nbRows.forEach((r) => {
              const c = nbRowCalc(r);
              totalSell += c.sell;
              totalHpp += c.hpp;
              if (r.panjang && r.lebar) bdRows.push({ r, c });
            });
            updateCalcHero({
              label: 'Harga Jual — Neonbox',
              price: totalSell,
              meta: `${nbRows.length} baris`,
              profit: totalSell - totalHpp,
            });
            const breakdownHtml = bdRows.length ? bdRows.map(({ r, c }) => {
              const cfgRow = calcCfgById('neonbox', r.cfgId);
              return `<div class="calc-bd-row">
      <div>
        <div class="calc-bd-name">${r.panjang}×${r.lebar} cm${cfgRow ? ' · ' + esc(cfgRow.nama) : ''}</div>
        <div class="calc-bd-meta">${r.qty || 1} pcs · ${Math.round(c.luasCm2).toLocaleString('id-ID')} cm²</div>
      </div>
      <div class="calc-bd-amt">${idr(c.sell)}<small>HPP ${idr(c.hpp)}</small></div>
    </div>`;
            }).join('') : '';
            updateCalcStats({ hpp: totalHpp, hppSub: 'estimasi modal (resep produk)', breakdownHtml });
          }

          function _buildNbSavePayload() {
            if (!nbRows.some((r) => r.panjang && r.lebar)) {
              toast('Isi minimal 1 baris dimensi', 'error');
              return null;
            }
            let totalSell = 0, totalHpp = 0;
            const items = nbRows.filter((r) => r.panjang && r.lebar).map((r) => {
              const c = nbRowCalc(r);
              totalSell += c.sell; totalHpp += c.hpp;
              const cfgRow = calcCfgById('neonbox', r.cfgId);
              return {
                tipe: 'calc_neonbox', panjang: parseFloat(r.panjang) || 0, lebar: parseFloat(r.lebar) || 0,
                qty: parseFloat(r.qty) || 0, jenis: cfgRow?.nama || null,
                snap_prop: c.hpp, snap_beli: c.hpp,
              };
            });
            const nama = document.getElementById('calc-nama')?.value?.trim() || 'Neonbox';
            return {
              nama, satuan: 'pcs', lebar: null, tinggi: null,
              hpp: totalHpp, defaultHargaJual: (Math.ceil(totalSell / 500) * 500) || (totalHpp + 500),
              jumlah_pcs: 1, items,
            };
          }
          window._calcTabSaveBuilders = window._calcTabSaveBuilders || {};
          window._calcTabSaveBuilders.neonbox = _buildNbSavePayload;
