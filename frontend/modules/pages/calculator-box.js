          // ── CALCULATOR — BOX AKRILIK (mahar dll) ──
          // Satu-satunya dari 3 kalkulator baru yang HPP-nya bersih (modal+jasa terpisah dari
          // margin secara eksplisit, tidak perlu estimasi) — lihat memory/project_calculator_baru.md.
          // Luas bahan = 2×(P×T) + 2×(L×T) + (tutup? 2:1)×(P×L)  [box selalu punya alas,
          // tutup=Ya nambah 1 tutup lagi]. Jasa cutting = durasi (dibulatkan per N menit) ×
          // rate/menit. Margin% ditentukan oleh tipe fabrikasi (bukan pilihan bebas staff).
          let _boxState = { p: '', l: '', t: '', tebalId: '', tutup: 'Ya', fabId: '', qty: 1, sekat: 0 };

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
            // Sekat = partisi internal yang membagi sisi Panjang jadi (n+1) kompartemen sama
            // besar. Tiap sekat = 1 panel akrilik L×T (tebal & harga bahan sama dgn box),
            // nambah luas bahan + keliling potong → otomatis masuk modal & jasa cutting.
            const sekatCount = Math.max(0, Math.floor(parseFloat(_boxState.sekat) || 0));

            const luasSisi = 2 * (p * t) + 2 * (l * t);
            const luasTutup = (tutupYa ? 2 : 1) * (p * l);
            const luasSekat = sekatCount * (l * t);
            const luasCm2 = luasSisi + luasTutup + luasSekat;

            const hargaPerCm2 = tebalRow ? Number(tebalRow.harga) || 0 : 0;
            const modalBahan = luasCm2 * hargaPerCm2;

            const kelilingTutup = (tutupYa ? 2 : 1) * (p + l);
            const kelilingSisi = 2 * (l + t) + 2 * (p + t);
            const kelilingSekat = sekatCount * 2 * (l + t);
            const totalKelilingCm = kelilingTutup + kelilingSisi + kelilingSekat;
            const durasiFactor = tebalRow ? Number(tebalRow.meta?.durasi_cut_factor) || 0 : 0;
            const cbp = (typeof cfg !== 'undefined' && cfg.cbp) || { cutting_rate: 4000, round_minutes: 5, round_price: 1000 };
            const durasiMenitRaw = (totalKelilingCm * durasiFactor) / 60;
            const durasiMenit = Math.ceil(durasiMenitRaw / cbp.round_minutes) * cbp.round_minutes;
            const jasaCutting = durasiMenit * cbp.cutting_rate;

            const flatFee = fabRow ? Number(fabRow.meta?.flat_fee) || 0 : 0;
            const marginPct = fabRow ? Number(fabRow.meta?.margin_pct) || 0 : 0;

            const hppUnit = modalBahan + jasaCutting + flatFee;
            const marginDenom = Math.max(1 - marginPct, 0.01);
            const sellUnitRaw = hppUnit / marginDenom;
            const marginRp = sellUnitRaw - hppUnit;
            const sellUnit = Math.ceil(sellUnitRaw / cbp.round_price) * cbp.round_price;

            return {
              luasCm2, luasSekat, sekatCount, modalBahan, durasiMenit, jasaCutting, flatFee, marginPct, marginRp,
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

          function _boxNetSvg(p, l, t, tutupYa, sekatCount = 0, availW = 260, availH = 224) {
            if (!(p > 0 && l > 0 && t > 0)) return '';
            const gap = 1; // gap antar potongan (dalam unit cm) di baris sekat
            // Sekat digambar sbg potongan lepas (L×T) di baris bawah, di luar lipatan box.
            const crossWUnits = p + 2 * t;
            const crossHUnits = 2 * t + l + (tutupYa ? l : 0);
            const sekatRowWUnits = sekatCount > 0 ? sekatCount * l + (sekatCount - 1) * gap : 0;
            const totalWUnits = Math.max(crossWUnits, sekatRowWUnits);
            const totalHUnits = crossHUnits + (sekatCount > 0 ? gap + t : 0);
            // k dihitung dari ukuran container ASLI (persis viewport Preview 3D, lihat
            // rBoxPreview) — konten di-scale sepenuh mungkin lalu di-center di sumbu yg
            // longgar (bukan cuma di-fit ke kotak kecil fixed 240x210 spt sebelumnya).
            const padMin = 8;
            const k = Math.max(0.1, Math.min((availW - 2 * padMin) / totalWUnits, (availH - 2 * padMin) / totalHUnits));
            const contentW = totalWUnits * k, contentH = totalHUnits * k;
            const offX = (availW - contentW) / 2, offY = (availH - contentH) / 2;
            const xLeft = offX, xAlas = offX + t * k, xRight = offX + (t + p) * k;
            const yFront = offY, yAlas = offY + t * k, yBack = offY + (t + l) * k, yTutup = offY + (2 * t + l) * k;
            let svg = `<svg viewBox="0 0 ${availW} ${availH}" style="width:100%;height:100%">`;
            svg += _boxPanelSvg(xAlas, yFront, p * k, t * k, 'var(--card2)', 'Sisi', `${p}×${t}`);
            svg += _boxPanelSvg(xLeft, yAlas, t * k, l * k, 'var(--card2)', 'Sisi', `${t}×${l}`);
            svg += _boxPanelSvg(xAlas, yAlas, p * k, l * k, 'var(--bg2)', 'Alas', `${p}×${l}`);
            svg += _boxPanelSvg(xRight, yAlas, t * k, l * k, 'var(--card2)', 'Sisi', `${t}×${l}`);
            svg += _boxPanelSvg(xAlas, yBack, p * k, t * k, 'var(--card2)', 'Sisi', `${p}×${t}`);
            if (tutupYa) svg += _boxPanelSvg(xAlas, yTutup, p * k, l * k, 'var(--bg2)', 'Tutup', `${p}×${l}`);
            if (sekatCount > 0) {
              const ySekat = offY + (crossHUnits + gap) * k;
              for (let i = 0; i < sekatCount; i++) {
                const xSekat = offX + i * (l + gap) * k;
                svg += _boxPanelSvg(xSekat, ySekat, l * k, t * k, 'var(--accent-dim)', 'Sekat', `${l}×${t}`);
              }
            }
            svg += '</svg>';
            return svg;
          }

          // ── Preview 3D (Three.js) — kamera ISOMETRIK ASLI (posisi diagonal (1,1,1) sama
          // rata di 3 sumbu), TIDAK ada OrbitControls/drag-rotate (sengaja). Dua mode tampilan
          // (toggle via setBoxViewMode): 'wireframe' (garis tepi doang) dan 'shaded' (solid
          // transparan spt akrilik/kaca beneran, MeshPhysicalMaterial). Keduanya digambar sekali
          // ke scene yang sama, tinggal toggle .visible saat ganti mode — gak perlu rebuild
          // geometry. Render cuma 1x tiap dimensi/mode berubah, bukan requestAnimationFrame loop.
          let _box3d = null; // { renderer, scene, camera, canvas, container, lines, mesh, aspect }
          let _box3dViewMode = 'wireframe';

          function _boxEnsureThree() {
            return AppModuleLoader.ensureLib(APP_CDN_LIBS.THREE);
          }

          function setBoxViewMode(mode) {
            _box3dViewMode = mode;
            document.querySelectorAll('.calc-box-view-btn').forEach((b) => b.classList.toggle('on', b.dataset.v === mode));
            if (_box3d) {
              if (_box3d.lines) _box3d.lines.forEach((ls) => { ls.visible = mode === 'wireframe'; });
              if (_box3d.mesh) _box3d.mesh.visible = mode === 'shaded';
              if (_box3d.sekatMeshes) _box3d.sekatMeshes.forEach((sm) => { sm.visible = mode === 'shaded'; });
              _box3d.renderer.render(_box3d.scene, _box3d.camera);
            }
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
            // Lighting cuma dipakai mode shaded, tapi murah buat 1 mesh — dibiarkan nyala terus.
            scene.add(new THREE.AmbientLight(0xffffff, 0.7));
            const dl = new THREE.DirectionalLight(0xffffff, 0.65);
            dl.position.set(2, 3, 2);
            scene.add(dl);
            _box3d = { renderer, scene, camera, canvas, container, lines: null, mesh: null, aspect };
            return _box3d;
          }

          function _box3dDisposeLines(box3d) {
            if (box3d.lines) {
              box3d.lines.forEach((obj) => { box3d.scene.remove(obj); obj.geometry.dispose(); obj.material.dispose(); });
              box3d.lines = null;
            }
            if (box3d.mesh) {
              box3d.scene.remove(box3d.mesh);
              box3d.mesh.geometry.dispose();
              (Array.isArray(box3d.mesh.material) ? box3d.mesh.material : [box3d.mesh.material]).forEach((m) => m.dispose());
              box3d.mesh = null;
            }
            if (box3d.sekatMeshes) {
              box3d.sekatMeshes.forEach((sm) => { box3d.scene.remove(sm); sm.geometry.dispose(); sm.material.dispose(); });
              box3d.sekatMeshes = null;
            }
          }

          // Material kaca/akrilik — tint mint lembut, transparan, sedikit clearcoat biar ada
          // kilau kaca (matching referensi visual user), BUKAN warna solid gelap.
          function _box3dGlassMaterial(faceOpacity) {
            return new THREE.MeshPhysicalMaterial({
              color: 0x7fd1c9,
              transparent: true,
              opacity: faceOpacity,
              roughness: 0.15,
              metalness: 0,
              clearcoat: 0.6,
              clearcoatRoughness: 0.2,
              side: THREE.DoubleSide,
            });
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
          // Sekat = bidang internal pada x konstan (membagi Panjang jadi n+1 kompartemen sama
          // besar). Tiap sekat = 1 rectangle spanning y (tinggi) × z (lebar). Geo box = (p,t,l)
          // → x=p, y=t, z=l, jadi sekat berdiri tegak memotong sumbu x.
          function _box3dBuildSekatEdges(p, l, t, sekatCount) {
            const hh = t / 2, hd = l / 2;
            const pairs = [];
            for (let i = 1; i <= sekatCount; i++) {
              const xi = -p / 2 + i * (p / (sekatCount + 1));
              const s1 = [xi, -hh, -hd], s2 = [xi, hh, -hd], s3 = [xi, hh, hd], s4 = [xi, -hh, hd];
              pairs.push([s1, s2], [s2, s3], [s3, s4], [s4, s1]);
            }
            return pairs;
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

          async function _boxRender3d(container, p, l, t, tutupYa, sekatCount = 0) {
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
            const sekatColor = 0x5b9bd5; // biru lembut biar sekat kebedaan dari edge box
            const lines = [_box3dMakeLineSegments(solid, accentColor, 1)];
            if (faint.length) lines.push(_box3dMakeLineSegments(faint, accentColor, 0.35));
            const sekatEdges = _box3dBuildSekatEdges(p, l, t, sekatCount);
            if (sekatEdges.length) lines.push(_box3dMakeLineSegments(sekatEdges, sekatColor, 0.95));
            lines.forEach((ls) => { ls.visible = _box3dViewMode === 'wireframe'; box3d.scene.add(ls); });
            box3d.lines = lines;

            // Mesh solid (mode shaded) — material array per-face [+x,-x,+y(top),-y(alas),+z,-z].
            // Tutup=Tidak: sisi atas dibikin hampir tembus pandang (bukan dihapus, biar gak
            // ribet konstruksi geometry manual per-face) sbg indikasi box masih terbuka.
            const geo = new THREE.BoxGeometry(p, t, l);
            const faceOpacity = 0.35;
            const mats = [
              _box3dGlassMaterial(faceOpacity), _box3dGlassMaterial(faceOpacity),
              _box3dGlassMaterial(tutupYa ? faceOpacity : 0.04),
              _box3dGlassMaterial(faceOpacity), _box3dGlassMaterial(faceOpacity), _box3dGlassMaterial(faceOpacity),
            ];
            const mesh = new THREE.Mesh(geo, mats);
            mesh.visible = _box3dViewMode === 'shaded';
            box3d.scene.add(mesh);
            box3d.mesh = mesh;

            // Sekat mode shaded — bidang tipis (PlaneGeometry L×T) diputar 90° ke bidang YZ,
            // ditaruh di x kompartemen. Sedikit lebih pekat dari dinding biar kebaca "isi".
            const sekatMeshes = [];
            for (let i = 1; i <= sekatCount; i++) {
              const xi = -p / 2 + i * (p / (sekatCount + 1));
              const pg = new THREE.PlaneGeometry(l, t);
              const sm = new THREE.Mesh(pg, _box3dGlassMaterial(0.5));
              sm.rotation.y = Math.PI / 2;
              sm.position.x = xi;
              sm.visible = _box3dViewMode === 'shaded';
              box3d.scene.add(sm);
              sekatMeshes.push(sm);
            }
            box3d.sekatMeshes = sekatMeshes;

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
            const sekatCount = Math.max(0, Math.floor(parseFloat(_boxState.sekat) || 0));
            const valid = p > 0 && l > 0 && t > 0;
            const empty = '<div class="cbox-3d-empty" style="font-size:11px;color:var(--text3);padding:24px 0;text-align:center">Isi Panjang/Lebar/Tinggi dulu.</div>';
            const netW = netEl.clientWidth || 260, netH = netEl.clientHeight || Math.round(netW * 0.86);
            netEl.innerHTML = valid ? _boxNetSvg(p, l, t, tutupYa, sekatCount, netW, netH) : empty;
            if (valid) {
              _boxRender3d(isoEl, p, l, t, tutupYa, sekatCount).catch(() => {});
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
        <div class="fld" style="margin:0;width:72px">
          <label>Sekat</label>
          <input type="number" class="inp" value="${_boxState.sekat}" min="0" placeholder="0" oninput="onBoxField('sekat',this.value)">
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
      <div class="calc-bd-row"><div><div class="calc-bd-name">Modal Bahan</div><div class="calc-bd-meta">${Math.round(c.luasCm2).toLocaleString('id-ID')} cm²${c.sekatCount ? ` · incl ${c.sekatCount} sekat (${Math.round(c.luasSekat).toLocaleString('id-ID')} cm²)` : ''}</div></div><div class="calc-bd-amt">${idr(c.modalBahan)}</div></div>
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
              fabrikasi: fabRow?.nama || null, sekat: c.sekatCount, qty: c.qty,
              snap_prop: c.hpp, snap_beli: c.hpp,
            }];
            return {
              nama, satuan: 'pcs', lebar: null, tinggi: null,
              hpp: c.hpp, defaultHargaJual: c.sell, jumlah_pcs: 1, items,
            };
          }
          window._calcTabSaveBuilders = window._calcTabSaveBuilders || {};
          window._calcTabSaveBuilders.box = _buildBoxSavePayload;
