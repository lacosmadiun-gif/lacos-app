          // ── CALCULATOR — BOX AKRILIK (mahar dll) ──
          // Satu-satunya dari 3 kalkulator baru yang HPP-nya bersih (modal+jasa terpisah dari
          // margin secara eksplisit, tidak perlu estimasi) — lihat memory/project_calculator_baru.md.
          // Luas bahan = 2×(P×T) + 2×(L×T) + (tutup? 2:1)×(P×L)  [box selalu punya alas,
          // tutup=Ya nambah 1 tutup lagi]. Jasa cutting = durasi (dibulatkan per N menit) ×
          // rate/menit. Margin% ditentukan oleh tipe fabrikasi (bukan pilihan bebas staff).
          let _boxState = { p: '', l: '', t: '', tebalId: '', tutup: 'Ya', fabId: '', qty: 1 };

          function onBoxField(field, val) {
            _boxState[field] = val;
            rBoxTab(); uBoxTab();
          }
          function setBoxTutup(val) {
            _boxState.tutup = val;
            rBoxTab(); uBoxTab();
          }

          function boxCalc() {
            const p = parseFloat(_boxState.p) || 0;
            const l = parseFloat(_boxState.l) || 0;
            const t = parseFloat(_boxState.t) || 0;
            const qty = parseFloat(_boxState.qty) || 0;
            const tebalRow = calcCfgById('box_tebal', _boxState.tebalId);
            const fabRow = calcCfgById('box_fabrikasi', _boxState.fabId);
            const tutupYa = _boxState.tutup === 'Ya';

            const luasSisi = 2 * (p * t) + 2 * (l * t);
            const luasTutup = (tutupYa ? 2 : 1) * (p * l);
            const luasCm2 = luasSisi + luasTutup;

            const hargaPerCm2 = tebalRow ? Number(tebalRow.harga) || 0 : 0;
            const modalBahan = luasCm2 * hargaPerCm2;

            const kelilingTutup = (tutupYa ? 2 : 1) * (p + l);
            const kelilingSisi = 2 * (l + t) + 2 * (p + t);
            const totalKelilingCm = kelilingTutup + kelilingSisi;
            const durasiFactor = tebalRow ? Number(tebalRow.meta?.durasi_cut_factor) || 0 : 0;
            const cbp = (typeof cfg !== 'undefined' && cfg.cbp) || { cutting_rate: 4000, round_minutes: 5, round_price: 1000 };
            const durasiMenitRaw = (totalKelilingCm * durasiFactor) / 60;
            const durasiMenit = Math.ceil(durasiMenitRaw / cbp.round_minutes) * cbp.round_minutes;
            const jasaCutting = durasiMenit * cbp.cutting_rate;

            const flatFee = fabRow ? Number(fabRow.meta?.flat_fee) || 0 : 0;
            const marginPct = fabRow ? Number(fabRow.meta?.margin_pct) || 0 : 0;

            const hppUnit = modalBahan + jasaCutting + flatFee;
            const marginRp = hppUnit * marginPct;
            const sellUnitRaw = hppUnit + marginRp;
            const sellUnit = Math.ceil(sellUnitRaw / cbp.round_price) * cbp.round_price;

            return {
              luasCm2, modalBahan, durasiMenit, jasaCutting, flatFee, marginPct, marginRp,
              hppUnit, sellUnit, hpp: hppUnit * qty, sell: sellUnit * qty, qty,
              valid: p > 0 && l > 0 && t > 0 && !!tebalRow && !!fabRow,
            };
          }

          function rBoxTab() {
            const cont = document.getElementById('cbox-form');
            if (!cont) return;
            const tebalOpts = calcCfgByType('box_tebal').map((c) => ({ val: c.id, label: c.nama }));
            const fabOpts = calcCfgByType('box_fabrikasi').map((c) => ({ val: c.id, label: c.nama }));
            CSEL_ONCHANGE['box-tebal-sel'] = (val) => onBoxField('tebalId', val);
            CSEL_ONCHANGE['box-fab-sel'] = (val) => onBoxField('fabId', val);
            cont.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:8px">
        <div class="fld" style="margin:0;width:90px">
          <label>Panjang (cm)</label>
          <input type="number" class="inp" value="${_boxState.p}" min="0" placeholder="0" oninput="onBoxField('p',this.value)">
        </div>
        <div class="fld" style="margin:0;width:90px">
          <label>Lebar (cm)</label>
          <input type="number" class="inp" value="${_boxState.l}" min="0" placeholder="0" oninput="onBoxField('l',this.value)">
        </div>
        <div class="fld" style="margin:0;width:90px">
          <label>Tinggi (cm)</label>
          <input type="number" class="inp" value="${_boxState.t}" min="0" placeholder="0" oninput="onBoxField('t',this.value)">
        </div>
        <div class="fld" style="margin:0;width:64px">
          <label>Qty</label>
          <input type="number" class="inp" value="${_boxState.qty}" min="1" oninput="onBoxField('qty',this.value)">
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">
        <div class="fld" style="margin:0;flex:1.4;min-width:180px">
          <label>Tebal Bahan</label>
          ${_cselHtml('box-tebal-sel', tebalOpts, _boxState.tebalId, 'width:100%')}
        </div>
        <div class="fld" style="margin:0;flex:1.4;min-width:160px">
          <label>Fabrikasi</label>
          ${_cselHtml('box-fab-sel', fabOpts, _boxState.fabId, 'width:100%')}
        </div>
        <div class="fld" style="margin:0">
          <label>Tutup</label>
          <div class="mode-toggle">
            <button class="mode-btn ${_boxState.tutup === 'Ya' ? 'on' : ''}" onclick="setBoxTutup('Ya')">Ya</button>
            <button class="mode-btn ${_boxState.tutup === 'Tidak' ? 'on' : ''}" onclick="setBoxTutup('Tidak')">Tidak</button>
          </div>
        </div>
      </div>`;
          }

          function uBoxTab() {
            const c = boxCalc();
            updateCalcHero({
              label: 'Harga Jual — Box Akrilik',
              price: c.sell,
              meta: c.valid ? `Margin ${Math.round(c.marginPct * 100)}% (mengikuti fabrikasi)` : 'Lengkapi dimensi & pilihan bahan',
              profit: c.sell - c.hpp,
            });
            const breakdownHtml = c.valid ? `
      <div class="calc-bd-row"><div><div class="calc-bd-name">Modal Bahan</div><div class="calc-bd-meta">${Math.round(c.luasCm2).toLocaleString('id-ID')} cm²</div></div><div class="calc-bd-amt">${idr(c.modalBahan)}</div></div>
      <div class="calc-bd-row"><div><div class="calc-bd-name">Jasa Cutting</div><div class="calc-bd-meta">${c.durasiMenit} menit</div></div><div class="calc-bd-amt">${idr(c.jasaCutting)}</div></div>
      <div class="calc-bd-row"><div><div class="calc-bd-name">Jasa Fabrikasi</div></div><div class="calc-bd-amt">${idr(c.flatFee)}</div></div>
      <div class="calc-bd-row"><div><div class="calc-bd-name">Margin (${Math.round(c.marginPct * 100)}%)</div></div><div class="calc-bd-amt">${idr(c.marginRp)}</div></div>
      <div class="calc-bd-row"><div><div class="calc-bd-name">Pembulatan</div></div><div class="calc-bd-amt">${idr(c.sellUnit - c.hppUnit - c.marginRp)}</div></div>
    ` : '<div style="font-size:12px;color:var(--text3);padding:8px 0">Lengkapi P/L/T, tebal, dan fabrikasi.</div>';
            updateCalcStats({ hpp: c.hpp, hppSub: 'modal + jasa cutting + jasa fabrikasi', breakdownHtml });
          }

          function _buildBoxSavePayload() {
            const c = boxCalc();
            if (!c.valid) {
              toast('Lengkapi dimensi, tebal, dan fabrikasi', 'error');
              return null;
            }
            const tebalRow = calcCfgById('box_tebal', _boxState.tebalId);
            const fabRow = calcCfgById('box_fabrikasi', _boxState.fabId);
            const nama = document.getElementById('calc-nama')?.value?.trim() || 'Box Akrilik';
            const items = [{
              tipe: 'calc_box', p: parseFloat(_boxState.p) || 0, l: parseFloat(_boxState.l) || 0,
              t: parseFloat(_boxState.t) || 0, tutup: _boxState.tutup, tebal: tebalRow?.nama || null,
              fabrikasi: fabRow?.nama || null, qty: c.qty,
              snap_prop: c.hpp, snap_beli: c.hpp,
            }];
            return {
              nama, satuan: 'pcs', lebar: null, tinggi: null,
              hpp: c.hpp, defaultHargaJual: c.sell, jumlah_pcs: 1, items,
            };
          }
          window._calcTabSaveBuilders = window._calcTabSaveBuilders || {};
          window._calcTabSaveBuilders.box = _buildBoxSavePayload;
