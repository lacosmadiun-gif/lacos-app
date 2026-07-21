          // ── CALCULATOR — BOX AKRILIK (mahar dll) ──
          // Satu-satunya dari 3 kalkulator baru yang HPP-nya bersih (modal+jasa terpisah dari
          // margin secara eksplisit, tidak perlu estimasi) — lihat memory/project_calculator_baru.md.
          // Luas bahan = 2×(P×T) + 2×(L×T) + (tutup? 2:1)×(P×L)  [box selalu punya alas,
          // tutup=Ya nambah 1 tutup lagi]. Jasa cutting = durasi (dibulatkan per N menit) ×
          // rate/menit. Margin% ditentukan oleh tipe fabrikasi (bukan pilihan bebas staff).
          let _boxState = { p: '', l: '', t: '', tebalId: '', tutup: 'Ya', fabId: '', qty: 1 };

          // Field teks (p/l/t/qty) TIDAK boleh trigger rBoxTab() — itu nge-innerHTML ulang
          // seluruh form termasuk <input> yang lagi difokus, jadi fokus kabur tiap 1 digit
          // (bug dilaporkan user). Cukup recompute angka (uBoxTab) + preview SVG.
          function onBoxField(field, val) {
            _boxState[field] = val;
            uBoxTab(); rBoxPreview();
          }
          function setBoxTutup(val) {
            _boxState.tutup = val;
            document.querySelectorAll('#cbox-form .calc-mode-toggle-tutup .mode-btn').forEach((b) => {
              b.classList.toggle('on', b.dataset.v === val);
            });
            uBoxTab(); rBoxPreview();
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

          // ── Preview visual (SVG statis, bukan Canvas/WebGL — jaring-jaring & isometrik
          // cuma beberapa polygon per render, biayanya setara render tabel). Diregenerate
          // tiap onBoxField()/setBoxTutup() lewat rBoxTab(). Belum ada sekat internal /
          // aksesoris (engsel, kancing) — itu scope lanjutan, lihat memory/project_calculator_baru.md.
          function _boxPanelSvg(x, y, w, h, fill, label, sub) {
            const showText = w > 26 && h > 15;
            return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="var(--border2)" stroke-width="1"/>${showText ? `<text x="${x + w / 2}" y="${y + h / 2 - 2}" text-anchor="middle" fill="var(--text2)" font-size="8.5">${label}</text><text x="${x + w / 2}" y="${y + h / 2 + 9}" text-anchor="middle" fill="var(--text3)" font-size="7.5">${sub}</text>` : ''}</g>`;
          }

          function _boxNetSvg(p, l, t, tutupYa) {
            if (!(p > 0 && l > 0 && t > 0)) return '';
            const totalWUnits = p + 2 * t;
            const totalHUnits = 2 * t + l + (tutupYa ? l : 0);
            const availW = 240, availH = 210, pad = 10;
            const k = Math.min((availW - 2 * pad) / totalWUnits, (availH - 2 * pad) / totalHUnits);
            const xLeft = pad, xAlas = pad + t * k, xRight = pad + (t + p) * k;
            const yFront = pad, yAlas = pad + t * k, yBack = pad + (t + l) * k, yTutup = pad + (2 * t + l) * k;
            const vbW = totalWUnits * k + 2 * pad, vbH = totalHUnits * k + 2 * pad;
            let svg = `<svg viewBox="0 0 ${vbW} ${vbH}" style="width:100%;height:auto;max-height:230px">`;
            svg += _boxPanelSvg(xAlas, yFront, p * k, t * k, 'var(--card2)', 'Sisi', `${p}×${t}`);
            svg += _boxPanelSvg(xLeft, yAlas, t * k, l * k, 'var(--card2)', 'Sisi', `${t}×${l}`);
            svg += _boxPanelSvg(xAlas, yAlas, p * k, l * k, 'var(--bg2)', 'Alas', `${p}×${l}`);
            svg += _boxPanelSvg(xRight, yAlas, t * k, l * k, 'var(--card2)', 'Sisi', `${t}×${l}`);
            svg += _boxPanelSvg(xAlas, yBack, p * k, t * k, 'var(--card2)', 'Sisi', `${p}×${t}`);
            if (tutupYa) svg += _boxPanelSvg(xAlas, yTutup, p * k, l * k, 'var(--bg2)', 'Tutup', `${p}×${l}`);
            svg += '</svg>';
            return svg;
          }

          function _boxIsoSvg(p, l, t, tutupYa) {
            if (!(p > 0 && l > 0 && t > 0)) return '';
            const cos30 = Math.cos(Math.PI / 6), sin30 = 0.5;
            const proj = (x, y, z) => ({ sx: (x - y) * cos30, sy: (x + y) * sin30 - z });
            const corners = {
              A: proj(0, 0, 0), B: proj(p, 0, 0), C: proj(p, l, 0), D: proj(0, l, 0),
              A2: proj(0, 0, t), B2: proj(p, 0, t), C2: proj(p, l, t), D2: proj(0, l, t),
            };
            const xs = Object.values(corners).map((c) => c.sx), ys = Object.values(corners).map((c) => c.sy);
            const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
            const availW = 220, availH = 190, pad = 16;
            const k = Math.min((availW - 2 * pad) / (maxX - minX || 1), (availH - 2 * pad) / (maxY - minY || 1));
            const pts = {};
            Object.keys(corners).forEach((key) => {
              const c = corners[key];
              pts[key] = { x: pad + (c.sx - minX) * k, y: pad + (maxY - c.sy) * k };
            });
            const poly = (keys, fill) => `<polygon points="${keys.map((kk) => `${pts[kk].x},${pts[kk].y}`).join(' ')}" fill="${fill}" stroke="var(--border2)" stroke-width="1"/>`;
            const vbW = (maxX - minX) * k + 2 * pad, vbH = (maxY - minY) * k + 2 * pad;
            let svg = `<svg viewBox="0 0 ${vbW} ${vbH}" style="width:100%;height:auto;max-height:190px">`;
            svg += poly(['A2', 'B2', 'C2', 'D2'], tutupYa ? 'var(--card2)' : 'var(--bg2)');
            svg += poly(['A', 'B', 'B2', 'A2'], 'var(--card)');
            svg += poly(['B', 'C', 'C2', 'B2'], '#141419');
            svg += '</svg>';
            return svg;
          }

          function rBoxPreview() {
            const isoEl = document.getElementById('cbox-preview-iso');
            const netEl = document.getElementById('cbox-preview-net');
            if (!isoEl || !netEl) return;
            const p = parseFloat(_boxState.p) || 0, l = parseFloat(_boxState.l) || 0, t = parseFloat(_boxState.t) || 0;
            const tutupYa = _boxState.tutup === 'Ya';
            const empty = '<div style="font-size:11px;color:var(--text3);padding:24px 0;text-align:center">Isi Panjang/Lebar/Tinggi dulu.</div>';
            isoEl.innerHTML = (p > 0 && l > 0 && t > 0) ? _boxIsoSvg(p, l, t, tutupYa) : empty;
            netEl.innerHTML = (p > 0 && l > 0 && t > 0) ? _boxNetSvg(p, l, t, tutupYa) : empty;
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
          <div class="mode-toggle calc-mode-toggle-tutup">
            <button class="mode-btn ${_boxState.tutup === 'Ya' ? 'on' : ''}" data-v="Ya" onclick="setBoxTutup('Ya')">Ya</button>
            <button class="mode-btn ${_boxState.tutup === 'Tidak' ? 'on' : ''}" data-v="Tidak" onclick="setBoxTutup('Tidak')">Tidak</button>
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
