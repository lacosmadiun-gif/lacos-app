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
          // Field teks (panjang/lebar/qty) TIDAK boleh trigger rNbTab() — nge-innerHTML ulang
          // semua baris termasuk <input> yang lagi difokus, fokus kabur tiap 1 digit (bug
          // dilaporkan user). Cukup update kolom harga baris itu (_nbUpdateRowDisplay).
          function onNbRowField(id, field, val) {
            const r = nbRows.find((x) => x.id === id);
            if (!r) return;
            r[field] = val;
            _nbUpdateRowDisplay(id); uNbTab();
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

          // Sama dgn Channel Letter: grid kolom tetap + 1 header, bukan flex-wrap ad-hoc.
          const NB_ROW_COLS = 'minmax(0,.55fr) minmax(0,.55fr) minmax(0,1.3fr) 56px minmax(0,.9fr) 24px';

          function _nbPriceHtml(calc) {
            return `<div style="font-weight:800;font-size:12.5px">${idr(calc.sell)}</div>
        <div style="font-size:10.5px;color:var(--text3);margin-top:2px">${Math.round(calc.luasCm2).toLocaleString('id-ID')} cm²</div>`;
          }
          function _nbUpdateRowDisplay(id) {
            const r = nbRows.find((x) => x.id === id);
            const el = document.getElementById('nb-price-' + id);
            if (!r || !el) return;
            el.innerHTML = _nbPriceHtml(nbRowCalc(r));
          }

          function rNbTab() {
            const cont = document.getElementById('cnb-rows');
            if (!cont) return;
            if (!nbRows.length) {
              cont.innerHTML = '<div class="empty"><p style="font-size:12px">Belum ada baris. Klik "+ Tambah Baris".</p></div>';
              return;
            }
            const jenisOpts = calcCfgByType('neonbox').map((c) => ({ val: c.id, label: c.nama }));
            const headHtml = `<div style="display:grid;grid-template-columns:${NB_ROW_COLS};gap:8px;padding:0 0 8px;border-bottom:1px solid var(--border);color:var(--text3);font-size:9.5px;font-weight:700;letter-spacing:.5px;text-transform:uppercase">
      <span>Panjang</span><span>Lebar</span><span>Jenis Finishing</span><span>Qty</span><span style="text-align:right">Harga Jual</span><span></span>
    </div>`;
            const rowsHtml = nbRows.map((r) => {
              const calc = nbRowCalc(r);
              const selId = 'nb-jenis-' + r.id;
              CSEL_ONCHANGE[selId] = (val) => onNbRowField(r.id, 'cfgId', val);
              return `<div style="display:grid;grid-template-columns:${NB_ROW_COLS};gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid var(--border)">
      <input type="number" class="inp" style="font-size:12px;padding:6px 8px" value="${r.panjang}" min="0" placeholder="0" oninput="onNbRowField(${r.id},'panjang',this.value)">
      <input type="number" class="inp" style="font-size:12px;padding:6px 8px" value="${r.lebar}" min="0" placeholder="0" oninput="onNbRowField(${r.id},'lebar',this.value)">
      ${_cselHtml(selId, jenisOpts, r.cfgId, 'width:100%')}
      <input type="number" class="inp" style="font-size:12px;padding:6px 8px" value="${r.qty}" min="1" oninput="onNbRowField(${r.id},'qty',this.value)">
      <div id="nb-price-${r.id}" style="min-width:0;text-align:right">${_nbPriceHtml(calc)}</div>
      <button aria-label="Hapus" class="btn-icon" onclick="removeNbRow(${r.id})" style="color:var(--accent2)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>`;
            }).join('');
            cont.innerHTML = headHtml + rowsHtml;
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
