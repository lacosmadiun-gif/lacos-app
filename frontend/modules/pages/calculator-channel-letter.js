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
          // Field teks (text/tinggi/qty) TIDAK boleh trigger rClTab() — itu nge-innerHTML
          // ulang semua baris termasuk <input> yang lagi difokus, fokus kabur tiap 1 digit
          // (bug dilaporkan user). Cukup update kolom harga di baris itu (_clUpdateRowDisplay).
          function onClRowField(id, field, val) {
            const r = clRows.find((x) => x.id === id);
            if (!r) return;
            r[field] = val;
            if (field === 'text' || field === 'tinggi') _clScheduleWidth(id);
            _clUpdateRowDisplay(id);
            uClTab();
          }
          function _clScheduleWidth(id) {
            clearTimeout(_clWidthTimers[id]);
            _clWidthTimers[id] = setTimeout(() => _clFetchWidth(id), 450);
          }
          async function _clFetchWidth(id) {
            const r = clRows.find((x) => x.id === id);
            if (!r || !r.text || !(parseFloat(r.tinggi) > 0)) return;
            r.widthLoading = true;
            _clUpdateRowDisplay(id); uClTab();
            try {
              const res = await api('POST', '/calc/letter-width', {
                text: r.text, heightCm: parseFloat(r.tinggi), fontKey: 'Montserrat',
              });
              if (res && typeof res.widthCm === 'number') r.widthCm = res.widthCm;
            } catch { /* biarkan widthCm terakhir; HPP tetap jalan via fallback ratio */ }
            r.widthLoading = false;
            _clUpdateRowDisplay(id); uClTab();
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

          // Kolom grid tetap + 1 header di atas — dulu tiap baris pakai flex-wrap ad-hoc
          // (field geser posisi kalau lebar konten beda antar baris). Pola ini menyamakan
          // dgn .calc-row-head/.calc-item-row yg dipakai tab Umum.
          const CL_ROW_COLS = 'minmax(0,1.7fr) 80px minmax(0,1.1fr) 56px minmax(0,.9fr) 24px';

          function _clPriceHtml(r, calc) {
            return `<div style="font-weight:800;font-size:12.5px">${idr(calc.sell)}</div>
        <div style="font-size:10.5px;color:var(--text3);margin-top:2px">${calc.charCount} huruf${r.widthLoading ? ' · menghitung lebar...' : ''}</div>`;
          }
          function _clUpdateRowDisplay(id) {
            const r = clRows.find((x) => x.id === id);
            const el = document.getElementById('cl-price-' + id);
            if (!r || !el) return;
            el.innerHTML = _clPriceHtml(r, clRowCalc(r));
          }

          function rClTab() {
            const cont = document.getElementById('ccl-rows');
            if (!cont) return;
            if (!clRows.length) {
              cont.innerHTML = '<div class="empty"><p style="font-size:12px">Belum ada baris. Klik "+ Tambah Baris".</p></div>';
              return;
            }
            const jenisOpts = calcCfgByType('channel_letter').map((c) => ({ val: c.id, label: c.nama }));
            const headHtml = `<div style="display:grid;grid-template-columns:${CL_ROW_COLS};gap:8px;padding:0 0 8px;border-bottom:1px solid var(--border);color:var(--text3);font-size:9.5px;font-weight:700;letter-spacing:.5px;text-transform:uppercase">
      <span>Teks</span><span>Tinggi</span><span>Jenis Huruf</span><span>Qty</span><span style="text-align:right">Harga Jual</span><span></span>
    </div>`;
            const rowsHtml = clRows.map((r) => {
              const calc = clRowCalc(r);
              const selId = 'cl-jenis-' + r.id;
              CSEL_ONCHANGE[selId] = (val) => onClRowField(r.id, 'cfgId', val);
              return `<div style="display:grid;grid-template-columns:${CL_ROW_COLS};gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid var(--border)">
      <input class="inp" style="font-size:12px;padding:6px 8px" value="${esc(r.text)}" placeholder="Nama Toko" oninput="onClRowField(${r.id},'text',this.value)">
      <input type="number" class="inp" style="font-size:12px;padding:6px 8px" value="${r.tinggi}" min="0" placeholder="0" oninput="onClRowField(${r.id},'tinggi',this.value)">
      ${_cselHtml(selId, jenisOpts, r.cfgId, 'width:100%')}
      <input type="number" class="inp" style="font-size:12px;padding:6px 8px" value="${r.qty}" min="1" oninput="onClRowField(${r.id},'qty',this.value)">
      <div id="cl-price-${r.id}" style="min-width:0;text-align:right">${_clPriceHtml(r, calc)}</div>
      <button aria-label="Hapus" class="btn-icon" onclick="removeClRow(${r.id})" style="color:var(--accent2)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>`;
            }).join('');
            cont.innerHTML = headHtml + rowsHtml;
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
