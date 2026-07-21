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

          // ── Jaring-jaring (SVG statis) — acuan ukuran potongan bahan buat produksi.
          // Preview 3D (isometrik) ada di bawah, terpisah. Belum ada sekat internal /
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

          // ── Preview 3D (Three.js) — WIREFRAME (edges only), kamera ISOMETRIK ASLI (posisi
          // diagonal (1,1,1) sama rata di 3 sumbu — bukan cuma "mirip 3/4"), TIDAK ada
          // OrbitControls/drag-rotate (sengaja, bukan keterbatasan). Wireframe dipilih karena
          // akrilik warnanya macam-macam & sering transparan — solid shaded jadi salah kesan
          // (kelihatan kayak balok gelap). Render cuma 1x tiap dimensi berubah, bukan
          // requestAnimationFrame loop. Scene/renderer dibuat sekali (module-level _box3d).
          let _box3d = null; // { renderer, scene, camera, canvas, container, lines, aspect }

          function _boxEnsureThree() {
            return AppModuleLoader.ensureLib(APP_CDN_LIBS.THREE);
          }

          function _box3dEnsureScene(container) {
            if (_box3d) return _box3d;
            // Resolusi buffer canvas HARUS disamakan dgn ukuran tampil CSS (× devicePixelRatio) —
            // kalau tidak, browser nge-stretch raster kecil ke box lebih besar dan hasilnya blur.
            const cssW = Math.max(container.clientWidth || 0, 120);
            const aspect = 0.86; // tinggi/lebar panel, cukup buat kotak landscape
            const cssH = Math.round(cssW * aspect);
            const canvas = document.createElement('canvas');
            canvas.style.cssText = 'width:100%;height:auto;display:block';
            container.appendChild(canvas);
            const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.setSize(cssW, cssH, true);
            const scene = new THREE.Scene();
            const camera = new THREE.OrthographicCamera(-1, 1, aspect, -aspect, 0.1, 2000);
            _box3d = { renderer, scene, camera, canvas, container, lines: null, aspect };
            return _box3d;
          }

          function _box3dDisposeLines(box3d) {
            if (!box3d.lines) return;
            box3d.lines.forEach((obj) => { box3d.scene.remove(obj); obj.geometry.dispose(); obj.material.dispose(); });
            box3d.lines = null;
          }

          // 12 edge box, dibangun manual (bukan EdgesGeometry(BoxGeometry)) supaya bisa
          // pilih-pilih: kalau tutup=Tidak, 4 garis sisi atas digambar redup (bukan solid) —
          // representasi visual "box masih terbuka" tanpa perlu material solid/shading.
          function _box3dBuildEdges(p, l, t, tutupYa) {
            const hw = p / 2, hh = t / 2, hd = l / 2;
            const c = {
              A: [-hw, -hh, -hd], B: [hw, -hh, -hd], C: [hw, -hh, hd], D: [-hw, -hh, hd],
              A2: [-hw, hh, -hd], B2: [hw, hh, -hd], C2: [hw, hh, hd], D2: [-hw, hh, hd],
            };
            const bottom = [[c.A, c.B], [c.B, c.C], [c.C, c.D], [c.D, c.A]];
            const vertical = [[c.A, c.A2], [c.B, c.B2], [c.C, c.C2], [c.D, c.D2]];
            const top = [[c.A2, c.B2], [c.B2, c.C2], [c.C2, c.D2], [c.D2, c.A2]];
            return { solid: [...bottom, ...vertical, ...(tutupYa ? top : [])], faint: tutupYa ? [] : top };
          }
          function _box3dMakeLineSegments(pairs, color, opacity) {
            const positions = new Float32Array(pairs.length * 6);
            pairs.forEach(([a, b], i) => {
              positions.set([...a, ...b], i * 6);
            });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            const mat = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
            return new THREE.LineSegments(geo, mat);
          }

          async function _boxRender3d(container, p, l, t, tutupYa) {
            try {
              await _boxEnsureThree();
            } catch {
              container.innerHTML = '<div style="font-size:11px;color:var(--text3);padding:24px 0;text-align:center">Preview 3D gagal dimuat (cek koneksi).</div>';
              return;
            }
            const box3d = _box3dEnsureScene(container);
            container.querySelector('.cbox-3d-empty')?.remove();
            box3d.canvas.style.display = 'block';
            _box3dDisposeLines(box3d);

            const { solid, faint } = _box3dBuildEdges(p, l, t, tutupYa);
            const accentColor = 0x8b8b9e; // ~ var(--text2), netral spt garis gambar teknis
            const lines = [_box3dMakeLineSegments(solid, accentColor, 1)];
            if (faint.length) lines.push(_box3dMakeLineSegments(faint, accentColor, 0.35));
            lines.forEach((ls) => box3d.scene.add(ls));
            box3d.lines = lines;

            // Isometrik ASLI: kamera di posisi diagonal sama rata (1,1,1) — 3 sumbu sama
            // panjang di layar, garis edge box jatuh persis di sudut 30° (bukan kira-kira).
            const maxDim = Math.max(p, l, t) || 1;
            const dist = maxDim * 2.5;
            box3d.camera.position.set(dist, dist, dist);
            box3d.camera.up.set(0, 1, 0);
            box3d.camera.lookAt(0, 0, 0);
            const half = maxDim * 0.85;
            box3d.camera.left = -half; box3d.camera.right = half;
            box3d.camera.top = half * box3d.aspect; box3d.camera.bottom = -half * box3d.aspect;
            box3d.camera.updateProjectionMatrix();

            box3d.renderer.render(box3d.scene, box3d.camera);
          }

          function rBoxPreview() {
            const isoEl = document.getElementById('cbox-preview-iso');
            const netEl = document.getElementById('cbox-preview-net');
            if (!isoEl || !netEl) return;
            const p = parseFloat(_boxState.p) || 0, l = parseFloat(_boxState.l) || 0, t = parseFloat(_boxState.t) || 0;
            const tutupYa = _boxState.tutup === 'Ya';
            const valid = p > 0 && l > 0 && t > 0;
            const empty = '<div class="cbox-3d-empty" style="font-size:11px;color:var(--text3);padding:24px 0;text-align:center">Isi Panjang/Lebar/Tinggi dulu.</div>';
            netEl.innerHTML = valid ? _boxNetSvg(p, l, t, tutupYa) : empty;
            if (valid) {
              _boxRender3d(isoEl, p, l, t, tutupYa).catch(() => {});
            } else if (_box3d) {
              _box3d.canvas.style.display = 'none';
              if (!isoEl.querySelector('.cbox-3d-empty')) isoEl.insertAdjacentHTML('beforeend', empty);
            } else {
              isoEl.innerHTML = empty;
            }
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
