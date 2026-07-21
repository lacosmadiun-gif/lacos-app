          // ── CALCULATOR — CHANNEL LETTER (huruf timbul) ──
          // Sell: charCount × tinggi × harga_jual_per_cm (tabel jenis huruf, admin-editable).
          // HPP: pakai lebar huruf ASLI dari font-metrics server (opentype, sama mesin yang
          // dipakai simulator neon landing page) — bukan flat rate — supaya "III" ≠ "WWW"
          // di biaya meski harga jual ke customer sama (itu konvensi bisnis yang sudah ada).
          // area_huruf ≈ lebarAsli(cm) × tinggi(cm) × Rp/cm² material × loading_factor jenis.
          // Fallback ke fallback_cost_ratio × harga jual kalau jenis belum ditautkan ke material.
          let clRows = [], clRId = 0;
          const _clWidthTimers = {};

          function addClRow() {
            clRows.push({ id: clRId++, text: '', tinggi: '', cfgId: '', qty: 1, widthCm: 0, widthLoading: false });
            rClTab(); uClTab();
          }
          function removeClRow(id) {
            clRows = clRows.filter((r) => r.id !== id);
            clearTimeout(_clWidthTimers[id]);
            rClTab(); uClTab();
          }
          function onClRowField(id, field, val) {
            const r = clRows.find((x) => x.id === id);
            if (!r) return;
            r[field] = val;
            if (field === 'text' || field === 'tinggi') _clScheduleWidth(id);
            rClTab(); uClTab();
          }
          function _clScheduleWidth(id) {
            clearTimeout(_clWidthTimers[id]);
            _clWidthTimers[id] = setTimeout(() => _clFetchWidth(id), 450);
          }
          async function _clFetchWidth(id) {
            const r = clRows.find((x) => x.id === id);
            if (!r || !r.text || !(parseFloat(r.tinggi) > 0)) return;
            r.widthLoading = true;
            uClTab();
            try {
              const res = await api('POST', '/calc/letter-width', {
                text: r.text, heightCm: parseFloat(r.tinggi), fontKey: 'Montserrat',
              });
              if (res && typeof res.widthCm === 'number') r.widthCm = res.widthCm;
            } catch { /* biarkan widthCm terakhir; HPP tetap jalan via fallback ratio */ }
            r.widthLoading = false;
            rClTab(); uClTab();
          }
          function clCharCount(text) {
            return (text || '').replace(/[ ,\-:.]/g, '').length;
          }
          function clRowCalc(r) {
            const tinggi = parseFloat(r.tinggi) || 0;
            const qty = parseFloat(r.qty) || 0;
            const cfgRow = calcCfgById('channel_letter', r.cfgId);
            const charCount = clCharCount(r.text);
            const sellUnit = cfgRow ? charCount * tinggi * (Number(cfgRow.harga) || 0) : 0;
            let hppUnit = 0;
            if (cfgRow) {
              const mat = cfgRow.material_id ? (M || []).find((m) => m.id === cfgRow.material_id) : null;
              const costCm2 = mat ? materialCostPerCm2(mat) : 0;
              const loading = Number(cfgRow.meta?.loading_factor) || 1;
              if (mat && costCm2 > 0) {
                hppUnit = (r.widthCm || 0) * tinggi * costCm2 * loading;
              } else {
                const ratio = cfgRow.meta?.fallback_cost_ratio ?? 0.45;
                hppUnit = sellUnit * ratio;
              }
            }
            return { charCount, sellUnit, sell: sellUnit * qty, hppUnit, hpp: hppUnit * qty };
          }

          function rClTab() {
            const cont = document.getElementById('ccl-rows');
            if (!cont) return;
            if (!clRows.length) {
              cont.innerHTML = '<div class="empty"><p style="font-size:12px">Belum ada baris. Klik "+ Tambah Baris".</p></div>';
              return;
            }
            const jenisOpts = calcCfgByType('channel_letter').map((c) => ({ val: c.id, label: c.nama }));
            cont.innerHTML = clRows.map((r) => {
              const calc = clRowCalc(r);
              const selId = 'cl-jenis-' + r.id;
              CSEL_ONCHANGE[selId] = (val) => onClRowField(r.id, 'cfgId', val);
              return `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="fld" style="margin:0;flex:2;min-width:160px">
        <label>Teks</label>
        <input class="inp" value="${esc(r.text)}" placeholder="Nama Toko" oninput="onClRowField(${r.id},'text',this.value)">
      </div>
      <div class="fld" style="margin:0;width:90px">
        <label>Tinggi (cm)</label>
        <input type="number" class="inp" value="${r.tinggi}" min="0" placeholder="0" oninput="onClRowField(${r.id},'tinggi',this.value)">
      </div>
      <div class="fld" style="margin:0;flex:1.4;min-width:180px">
        <label>Jenis Huruf</label>
        ${_cselHtml(selId, jenisOpts, r.cfgId, 'width:100%')}
      </div>
      <div class="fld" style="margin:0;width:64px">
        <label>Qty</label>
        <input type="number" class="inp" value="${r.qty}" min="1" oninput="onClRowField(${r.id},'qty',this.value)">
      </div>
      <div style="min-width:110px;text-align:right">
        <div style="font-weight:700;font-size:13px">${idr(calc.sell)}</div>
        <div style="font-size:10.5px;color:var(--text3)">${calc.charCount} huruf${r.widthLoading ? ' · menghitung lebar...' : ''}</div>
      </div>
      <button class="btn-icon" onclick="removeClRow(${r.id})" style="color:var(--accent2)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>`;
            }).join('');
          }

          function uClTab() {
            let totalSell = 0, totalHpp = 0;
            const bdRows = [];
            clRows.forEach((r) => {
              const c = clRowCalc(r);
              totalSell += c.sell;
              totalHpp += c.hpp;
              if (r.text) bdRows.push({ r, c });
            });
            updateCalcHero({
              label: 'Harga Jual — Channel Letter',
              price: totalSell,
              meta: `${clRows.length} baris teks`,
              profit: totalSell - totalHpp,
            });
            const breakdownHtml = bdRows.length ? bdRows.map(({ r, c }) => {
              const cfgRow = calcCfgById('channel_letter', r.cfgId);
              return `<div class="calc-bd-row">
      <div>
        <div class="calc-bd-name">${esc(r.text)}</div>
        <div class="calc-bd-meta">${c.charCount} huruf × ${r.tinggi || 0}cm × ${r.qty || 1} pcs${cfgRow ? ' · ' + esc(cfgRow.nama) : ''}</div>
      </div>
      <div class="calc-bd-amt">${idr(c.sell)}<small>HPP ${idr(c.hpp)}</small></div>
    </div>`;
            }).join('') : '';
            updateCalcStats({ hpp: totalHpp, hppSub: 'estimasi modal (font-metrics)', breakdownHtml });
          }

          function _buildClSavePayload() {
            if (!clRows.some((r) => r.text)) {
              toast('Tambahkan minimal 1 baris teks', 'error');
              return null;
            }
            let totalSell = 0, totalHpp = 0;
            const items = clRows.filter((r) => r.text).map((r) => {
              const c = clRowCalc(r);
              totalSell += c.sell; totalHpp += c.hpp;
              const cfgRow = calcCfgById('channel_letter', r.cfgId);
              return {
                tipe: 'calc_channel_letter', text: r.text, tinggi: parseFloat(r.tinggi) || 0,
                qty: parseFloat(r.qty) || 0, jenis: cfgRow?.nama || null,
                snap_prop: c.hpp, snap_beli: c.hpp,
              };
            });
            const nama = document.getElementById('calc-nama')?.value?.trim() || clRows.find((r) => r.text).text;
            return {
              nama, satuan: 'pcs', lebar: null, tinggi: null,
              hpp: totalHpp, defaultHargaJual: (Math.ceil(totalSell / 500) * 500) || (totalHpp + 500),
              jumlah_pcs: 1, items,
            };
          }
          window._calcTabSaveBuilders = window._calcTabSaveBuilders || {};
          window._calcTabSaveBuilders.channel_letter = _buildClSavePayload;
