          // ── CALCULATOR TABS — Umum (bahan×area, default) | Channel Letter | Neonbox | Box ──
          // Semua tab satu atap (satu halaman, satu hero/breakdown card di kanan yang di-share),
          // tapi form input & formula tiap tab independen (lihat calculator-*.js). Tab baru
          // register render/update/save-builder-nya sendiri; calculator.js cuma switch DOM.
          let _calcActiveTab = 'umum';
          const _CALC_TAB_LABELS = {
            umum: 'Umum', channel_letter: 'Channel Letter', neonbox: 'Neonbox', box: 'Box Akrilik',
          };
          async function calcSetTab(tab) {
            if (!_CALC_TAB_LABELS[tab]) return;
            _calcActiveTab = tab;
            document.querySelectorAll('.calc-tab-btn').forEach((p) =>
              p.classList.toggle('on', p.dataset.tab === tab));
            // Nama Produk (shared lintas tab) & kartu Satuan/Dimensi (Umum-only) divisualkan
            // sbg satu kartu menyatu (hairline divider, bukan gap) — cuma valid kalau kartu
            // keduanya kepakai bareng, makanya di-toggle sesuai tab aktif.
            document.getElementById('calc-nama-card')?.classList.toggle('merged', tab === 'umum');
            Object.keys(_CALC_TAB_LABELS).forEach((t) => {
              const el = document.getElementById('calc-tab-' + t);
              if (el) el.style.display = t === tab ? '' : 'none';
            });
            // Template & margin picker cuma relevan utk tab Umum — tab lain punya harga
            // jual sendiri dari tabel jenis (Channel Letter/Neonbox) atau margin per-fabrikasi (Box).
            const tmplBtn = document.getElementById('calc-tmpl-btn');
            if (tmplBtn) tmplBtn.style.display = tab === 'umum' ? '' : 'none';
            const marginPicker = document.querySelector('.calc-margin-picker');
            if (marginPicker) marginPicker.style.display = tab === 'umum' ? '' : 'none';
            if (tab !== 'umum') await loadCalcConfigs();
            if (tab === 'umum') { rCalc(); uCalc(); }
            else if (tab === 'channel_letter' && typeof rClTab === 'function') { rClTab(); uClTab(); }
            else if (tab === 'neonbox' && typeof rNbTab === 'function') { rNbTab(); uNbTab(); }
            else if (tab === 'box' && typeof rBoxTab === 'function') { rBoxTab(); uBoxTab(); rBoxPreview(); }
          }
          // ── Bilah harga menempel (HP) ──
          //
          // Di HP kartu hero ada di urutan kelima, ~700px di bawah tempat bahan
          // diedit — harganya tidak terlihat justru saat sedang diubah. Bilah
          // ini mencerminkan label + harga hero ke dasar layar.
          //
          // Sengaja MENCERMINKAN, bukan jadi sumber kedua: keduanya diisi dari
          // hero yang sudah ada, jadi tidak ada jalur hitung baru yang bisa
          // menyimpang. Ada dua tempat yang menulis hero (updateCalcHero untuk
          // tab non-umum, dan uCalc untuk tab Umum); keduanya memanggil ini.
          function _calcSyncBilah() {
            const lblEl = document.getElementById('csp-label');
            const prcEl = document.getElementById('csp-price');
            if (!lblEl && !prcEl) return;
            const hLbl = document.getElementById('calc-hero-label');
            const hPrc = document.getElementById('calc-hero-price');
            // "Harga Jual - Margin #2 (40%)" → "Margin #2 (40%)"; bilahnya sempit
            // dan kata "Harga Jual" sudah jelas dari konteksnya.
            if (lblEl && hLbl) lblEl.textContent = (hLbl.textContent || '').replace(/^\s*Harga Jual\s*[-–—]\s*/, '');
            if (prcEl && hPrc) prcEl.textContent = hPrc.textContent || '';
          }

          function calcLihatRincian() {
            const hero = document.querySelector('#page-calc .calc-price-hero');
            if (hero) hero.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }

          function calcFoldToggle(btn) {
            const kartu = btn && btn.closest('.calc-fold');
            if (!kartu) return;
            const buka = !kartu.classList.contains('open');
            kartu.classList.toggle('open', buka);
            btn.setAttribute('aria-expanded', String(buka));
          }

          function calcHintToggle(el) {
            if (el) el.classList.toggle('open');
          }

          // Dipanggil tab non-umum utk update hero/breakdown card yang di-share, tanpa
          // menduplikasi markup kartu hero per tab.
          function updateCalcHero({ label, price, meta, profit }) {
            const heroLabel = document.getElementById('calc-hero-label');
            const heroPrice = document.getElementById('calc-hero-price');
            const heroArea = document.getElementById('calc-hero-area');
            const heroProfit = document.getElementById('calc-hero-profit');
            if (heroLabel) heroLabel.textContent = label;
            if (heroPrice) heroPrice.textContent = idr(price || 0);
            if (heroArea) heroArea.textContent = meta || '';
            if (heroProfit) heroProfit.textContent = profit != null ? `Profit: ${idr(profit)}` : '';
            _calcSyncBilah();
          }
          function updateCalcStats({ hpp, hppSub, breakdownHtml }) {
            const hppEl = document.getElementById('o-hpp-pcs');
            if (hppEl) hppEl.textContent = idr(hpp || 0);
            const areaWrap = document.getElementById('o-hpp-area');
            if (areaWrap) areaWrap.style.display = 'none';
            const noAreaWrap = document.getElementById('o-hpp-noarea');
            if (noAreaWrap) { noAreaWrap.style.display = 'block'; noAreaWrap.textContent = hppSub || 'cost proporsional'; }
            const totalEl = document.getElementById('o-hpp-total');
            if (totalEl) totalEl.textContent = idr(hpp || 0);
            const beliPcs = document.getElementById('o-beli-pcs');
            if (beliPcs) beliPcs.textContent = '—';
            const beliTotal = document.getElementById('o-beli-total');
            if (beliTotal) beliTotal.textContent = '—';
            const bd = document.getElementById('c-breakdown');
            if (bd) bd.innerHTML = breakdownHtml || '<div style="font-size:12px;color:var(--text3);padding:8px 0">Belum ada data.</div>';
          }

          // State
          let calcRows = [],
            calcRId = 0,
            TEMPLATES = [],
            calcHeroMarginIdx = 2,
            _editingProdId = null; // produk yang sedang di-edit dari modul Produk
          // ── KOMPONEN (grup bahan) ──
          // Satu pekerjaan sering terdiri dari beberapa komponen (mis. Neonbox + Tiang).
          // Dulu bahannya kecampur jadi satu list datar, jadi biar kepisah harus disimpan
          // sbg produk terpisah → numpuk di modul Produk. Sekarang komponen cuma
          // PENGELOMPOKAN di dalam SATU produk: HPP total tetap sama, tapi breakdown
          // (kalkulator, detail produk, PDF laporan) kepisah per komponen.
          //   calcRows[].grupId → id lokal (bukan disimpan)
          //   items[].grup      → NAMA komponen (yang disimpan ke products.items)
          // Tanpa komponen = perilaku lama persis (list datar, tanpa chrome grup).
          let calcGroups = [], // [{ id, nama }]
            calcGId = 0;
          // Komponen yang sedang TERBUKA. Disimpan di luar DOM karena rCalc() nge-innerHTML
          // ulang seluruh daftar. Sentinel 0 = bucket "Tanpa Komponen".
          const _calcGrupOpen = new Set();
          const _LEPAS = 0;

          function _calcGroupName(grupId) {
            return calcGroups.find((g) => g.id === grupId)?.nama || '';
          }
          function toggleCalcGroup(grupId) {
            if (_calcGrupOpen.has(grupId)) _calcGrupOpen.delete(grupId);
            else _calcGrupOpen.add(grupId);
            rCalc();
          }
          function addCalcGroup() {
            calcGId += 1;
            calcGroups.push({ id: calcGId, nama: '' });
            _calcGrupOpen.add(calcGId); // komponen baru langsung kebuka — mau diisi
            rCalc();
            uCalc();
            // Fokuskan ke input nama komponen yang baru dibuat
            setTimeout(() => document.getElementById(`calc-grup-nama-${calcGId}`)?.focus(), 30);
          }
          // TIDAK memanggil rCalc() — input nama ada di dalam markup yang di-innerHTML
          // ulang, kalau re-render fokus user kabur tiap ketik 1 huruf (bug yang sama
          // pernah kejadian di form Box, lihat calculator-box.js onBoxField).
          function onCalcGroupName(grupId, val) {
            const g = calcGroups.find((x) => x.id === grupId);
            if (g) g.nama = val;
          }
          function delCalcGroup(grupId) {
            const g = calcGroups.find((x) => x.id === grupId);
            if (!g) return;
            const isi = calcRows.filter((r) => r.grupId === grupId);
            const hapus = () => {
              // Bahan TIDAK ikut terhapus — cuma dilepas jadi tanpa komponen, supaya
              // klik tidak sengaja tidak menghilangkan pekerjaan yang sudah diisi.
              calcRows.forEach((r) => { if (r.grupId === grupId) r.grupId = null; });
              calcGroups = calcGroups.filter((x) => x.id !== grupId);
              _calcGrupOpen.delete(grupId);
              // Bahan yatim pindah ke bucket Tanpa Komponen — buka bucket-nya biar
              // kelihatan, jangan sampai user kira bahannya ikut kehapus.
              if (isi.length) _calcGrupOpen.add(_LEPAS);
              rCalc();
              uCalc();
              if (isi.length) toast(`Komponen dihapus — ${isi.length} bahan dipindah ke Tanpa Komponen`);
            };
            if (!isi.length) return hapus();
            showConfirm(
              'Hapus komponen?',
              `"${g.nama || 'Komponen'}" punya ${isi.length} bahan. Bahannya tidak ikut dihapus, cuma dilepas jadi Tanpa Komponen.`,
              hapus,
              'Hapus',
            );
          }
          const SATUAN_AREA = ['cm²'];
          const SATUAN_LENGTH = ['cm¹', 'mtr¹'];
          const AREA_DIMS = {
            'cm²': { f: 1, lbl: 'cm' },
            'm²': { f: 10000, lbl: 'm' },
            'mm²': { f: 0.01, lbl: 'mm' },
          };
          let _calcSatuanDim = 'cm²'; // 'cm²'|'m²'|'mm²'|satuan string (non-area)

          function isAreaDim() { return !!AREA_DIMS[_calcSatuanDim]; }
          function getLebar() {
            return parseFloat(document.getElementById('calc-lebar').value) || 0;
          }
          function getTinggi() {
            return parseFloat(document.getElementById('calc-tinggi').value) || 0;
          }
          function getLuas() { return getLebar() * getTinggi(); }
          function getLuasCm2() {
            if (!isAreaDim()) return 0;
            return getLuas() * AREA_DIMS[_calcSatuanDim].f;
          }
          function getLuasM2() { return getLuasCm2() / 10000; }
          function getPcs() { return 1; }
          function setCalcHeroMargin(idx) {
            calcHeroMarginIdx = idx;
            uCalc();
          }

          function setSatuanDim(val) {
            _calcSatuanDim = val;
            const isArea = isAreaDim();
            const dimWrap = document.getElementById('calc-dimensi-wrap');
            if (dimWrap) dimWrap.style.display = isArea ? '' : 'none';
            if (isArea) {
              const lbl = AREA_DIMS[val].lbl;
              const ll = document.getElementById('calc-lebar-lbl');
              const tl = document.getElementById('calc-tinggi-lbl');
              if (ll) ll.textContent = `Lebar (${lbl})`;
              if (tl) tl.textContent = `Tinggi (${lbl})`;
            }
            document.querySelectorAll('.dim-pill').forEach((p) =>
              p.classList.toggle('on', p.dataset.val === val));
            // show/hide non-area select
            const nasel = document.getElementById('calc-sat-nonarea');
            if (nasel) {
              const isNonArea = !isArea;
              nasel.style.display = isNonArea ? '' : 'none';
              if (isNonArea && nasel.value !== val) nasel.value = val;
            }
            rCalc(); uCalc();
          }

          function rCalcSatuanPills() {
            const el = document.getElementById('calc-sat-pills');
            if (!el) return;
            const areaPills = ['cm²', 'm²'].map(v =>
              `<button class="dim-pill${_calcSatuanDim === v ? ' on' : ''}" data-val="${v}" onclick="setSatuanDim('${v}')">${v}</button>`
            ).join('');
            const nonAreaList = DD_SATUAN.filter(s => !['cm²', 'm²', 'mm²'].includes(s.val));
            const isNonArea = !isAreaDim();
            // Kalau satuan aktif tak ada di master DD_SATUAN (mis. produk lama), sisipkan
            // sebagai opsi supaya tetap kepilih benar — bukan diam-diam jatuh ke opsi pertama.
            const hasCurrent = nonAreaList.some(s => s.val === _calcSatuanDim);
            const extraOpt = (isNonArea && _calcSatuanDim && !hasCurrent)
              ? `<option value="${esc(_calcSatuanDim)}" selected>${esc(_calcSatuanDim)}</option>` : '';
            const satOpts = extraOpt + nonAreaList
              .map(s => `<option value="${esc(s.val)}"${s.val === _calcSatuanDim ? ' selected' : ''}>${esc(s.val)}</option>`).join('');
            el.innerHTML = areaPills +
              `<button class="dim-pill${isNonArea ? ' on' : ''}" data-val="__na__" onclick="activateNonArea()">Non-area ▾</button>` +
              `<select id="calc-sat-nonarea" class="inp" style="display:${isNonArea ? '' : 'none'};width:90px;padding:3px 6px;font-size:11px;margin-left:2px" onchange="setSatuanDim(this.value)">${satOpts}</select>`;
            // Safety-net: pastikan .value benar-benar sinkron meski browser gagal cocokkan selected
            const nasel = document.getElementById('calc-sat-nonarea');
            if (nasel && isNonArea && _calcSatuanDim) nasel.value = _calcSatuanDim;
          }

          function activateNonArea() {
            const first = DD_SATUAN.find(s => !['cm²', 'm²', 'mm²'].includes(s.val));
            if (first) setSatuanDim(first.val);
            else { setSatuanDim('pcs'); }
            rCalcSatuanPills();
          }

          // Dimensi hanya menyuplai tampilan harga per m²/cm². Qty bahan tidak lagi
          // terikat ke luas produk (mode auto dicabut) — cukup render ulang ringkasan.
          function onDimensiChange() {
            rCalc();
            uCalc();
          }

          function getHargaJual(mat) {
            if (!mat) return 0;
            if (mat.hj) return mat.hj;
            const cost = mat.h || mat.sh || 0;
            if (!cost) return 0;
            const raw = cost / (1 - cfg.mg / 100);
            if (raw < 10000) return Math.ceil(raw / 500) * 500;
            return cfg.pb <= 1 ? Math.ceil(raw) : Math.ceil(raw / cfg.pb) * cfg.pb;
          }

          function calcRowCosts(r) {
            const mat = M.find((x) => x.n === r.nama);
            if (!mat || !r.qty || !r.satuan)
              return {
                prop: 0,
                beli: 0,
                qtyBeli: 0,
                qtyBeliSat: '',
                hargaPerSat: 0,
                unitBeli: '',
              };
            // Jasa in-house tidak masuk HPP — biaya tercakup di payroll bulanan, bukan modal per-order
            if (mat.j === 'jasa')
              return { prop: 0, beli: 0, qtyBeli: 0, qtyBeliSat: '', hargaPerSat: 0, unitBeli: mat.u };
            const hj = mat.h || mat.sh || 0; // harga beli (cost price) acuan quoting — fallback ke harga supplier default jika harga_beli acuan belum diset
            if (!hj)
              return {
                prop: 0,
                beli: 0,
                qtyBeli: 0,
                qtyBeliSat: '',
                hargaPerSat: hj,
                unitBeli: mat.u,
              };

            const qty = parseFloat(r.qty) || 0;
            const unitBeli = mat.u; // satuan beli ke supplier

            let prop = 0,
              beli = 0,
              qtyBeli = 0,
              qtyBeliSat = '';

            // ── SATUAN BTG/LBR/ROLL/MTR¹ (satuan beli langsung) ──
            // Cek dulu sebelum SATUAN_LENGTH karena mtr¹ bisa jadi satuan beli langsung (bukan turunan)
            if (r.satuan === mat.u) {
              prop = qty * hj;
              beli = prop;
              qtyBeli = qty;
              qtyBeliSat = qty + ' ' + unitBeli;

              // ── SATUAN AREA (cm²) → dari lbr ──
            } else if (SATUAN_AREA.includes(r.satuan)) {
              const vol =
                mat.u1 === r.satuan ? mat.v1 : mat.u2 === r.satuan ? mat.v2 : null;
              if (vol && vol > 0) {
                prop = round2((qty / vol) * hj); // proporsional
                qtyBeli = Math.ceil(qty / vol); // beli lbr penuh
                beli = qtyBeli * hj;
                qtyBeliSat = qtyBeli + ' ' + unitBeli;
              } else {
                prop = qty * hj;
                beli = prop;
                qtyBeli = qty;
                qtyBeliSat = qty + ' ' + unitBeli;
              }

              // ── SATUAN LENGTH (cm¹, mtr¹) → turunan dari btg/roll ──
            } else if (SATUAN_LENGTH.includes(r.satuan)) {
              // normalisasi ke cm
              const qtyCm = r.satuan === 'mtr¹' ? qty * 100 : qty;
              // vol per btg dalam cm — cari dari konversi yang available
              let volBtgCm = 0;
              if (mat.u2 === 'cm¹' && mat.v2) volBtgCm = mat.v2;
              else if (mat.u1 === 'cm¹' && mat.v1) volBtgCm = mat.v1;
              else if (mat.u1 === 'mtr¹' && mat.v1) volBtgCm = mat.v1 * 100;
              else if (mat.u2 === 'mtr¹' && mat.v2) volBtgCm = mat.v2 * 100;
              if (volBtgCm > 0) {
                prop = round2((qtyCm / volBtgCm) * hj);
                qtyBeli = Math.ceil(qtyCm / volBtgCm);
                beli = qtyBeli * hj;
              } else {
                prop = qty * hj;
                beli = prop;
                qtyBeli = qty;
              }
              qtyBeliSat = qtyBeli + ' ' + unitBeli;

              // ── EXACT (pcs, job, mnt, pak, box) ──
            } else {
              const hargaPcs =
                mat.u1 === r.satuan && mat.v1
                  ? round2(hj / mat.v1)
                  : mat.u2 === r.satuan && mat.v2
                    ? round2(hj / mat.v2)
                    : hj;
              prop = qty * hargaPcs;
              beli = prop;
              qtyBeli = qty;
              qtyBeliSat = '—'; // exact tidak ada perbedaan beli vs pakai
            }

            return { prop, beli, qtyBeli, qtyBeliSat, hargaPerSat: hj, unitBeli };
          }

          // PENTING: `undefined` (tombol utama, tanpa arg) ≠ `null` (tombol "+ Bahan" di
          // section Tanpa Komponen). Keduanya harus dibedakan — kalau pakai `??` saja,
          // klik "+ Bahan" di Tanpa Komponen malah nyasar ke komponen terakhir.
          function addRow(grupId) {
            // Tanpa arg (tombol utama "+ Tambah Bahan") → SELALU Tanpa Komponen, bukan
            // "komponen terakhir" spt sebelumnya — itu bikin tombol utama jadi kembar
            // sama tombol "+ Bahan" milik komponen terakhir (dua tombol, hasil sama,
            // posisi jauh — confusing). Sekarang perannya jelas beda: tombol utama =
            // bahan lepas, tombol per-komponen = ke komponen itu spesifik.
            const targetGrup = grupId !== undefined ? grupId : null;
            // Baris baru harus kelihatan — kalau komponen tujuannya lagi terlipat, buka.
            _calcGrupOpen.add(targetGrup ?? _LEPAS);
            calcRows.push({
              id: calcRId++,
              grupId: targetGrup,
              nama: '',
              satuan: '',
              qty: '',
            });
            rCalc();
          }
          function removeRow(id) {
            calcRows = calcRows.filter((r) => r.id !== id);
            rCalc();
            uCalc();
          }
          function clrCalc() {
            calcRows = [];
            calcGroups = [];
            _calcGrupOpen.clear();
            _tmplEditId = null;
            // Wajib ikut direset — kalau tidak, membersihkan kalkulator lalu menyusun
            // produk BARU akan tetap ber-PUT ke produk lama dan menimpanya diam-diam.
            _editingProdId = null;
            ['calc-nama', 'calc-lebar', 'calc-tinggi'].forEach(
              (id) => (document.getElementById(id).value = ''),
            );
            onDimensiChange();
            rCalc();
            uCalc();
          }
          function onRowMat(id, val) {
            const r = calcRows.find((r) => r.id === id);
            if (!r) return;
            r.nama = val;
            const mat = M.find((x) => x.n === val);
            if (mat) {
              r.mat_id = mat.id || null;
              r.satuan = mat.u1 || mat.u;
            }
            rCalc();
            uCalc();
          }
          function onRowQty(id, val) {
            const r = calcRows.find((r) => r.id === id);
            if (!r) return;
            r.qty = val;
            uCalc();
          }
          function onRowSatuan(id, val) {
            const r = calcRows.find((r) => r.id === id);
            if (!r) return;
            r.satuan = val;
            rCalc();
            uCalc();
          }
          function stepRowQty(id, delta) {
            const r = calcRows.find((r) => r.id === id);
            if (!r) return;
            const cur = parseFloat(r.qty) || 0;
            r.qty = Math.max(0, Math.round((cur + delta) * 10000) / 10000);
            rCalc();
            uCalc();
          }

          // ── DATE PICKER (singleton portal) ──
          const _DP = {};   // id → { vY, vM, sel, myMode, myY, ph, onChange, disabled }
          let _dpActiveId = null;
          const _BULAN  = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
          const _BULAN3 = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Ags','Sep','Okt','Nov','Des'];
          const _HARI   = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'];

          const _dpCal = (() => {
            const el = document.createElement('div');
            el.id = 'dp-cal';
            el.innerHTML = `
              <div class="dp-cal-inner">
                <div class="dp-my" id="dp-my">
                  <div class="dp-my-nav">
                    <button class="dp-nav-btn" onclick="_dpMyNavY(-1)"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 2L3 6l4 4"/></svg></button>
                    <span class="dp-my-title" id="dp-my-title"></span>
                    <button class="dp-nav-btn" onclick="_dpMyNavY(1)"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 2l4 4-4 4"/></svg></button>
                  </div>
                  <div class="dp-my-grid" id="dp-my-grid"></div>
                  <div class="dp-yr-grid" id="dp-yr-grid"></div>
                </div>
                <div class="dp-quick-bar" id="dp-quick-bar"></div>
                <div class="dp-nav" id="dp-nav"></div>
                <div class="dp-daynames" id="dp-daynames"></div>
                <div class="dp-grid" id="dp-grid"></div>
              </div>`;
            document.body.appendChild(el);
            return el;
          })();

          function dpInit(id, opts = {}) {
            const now = new Date();
            _DP[id] = { vY: now.getFullYear(), vM: now.getMonth(), sel: null, myMode: false, myY: now.getFullYear(), ph: opts.ph || 'Pilih tanggal', onChange: opts.onChange || null, disabled: opts.disabled || false, monthOnly: opts.monthOnly || false, quickDays: opts.quickDays || null, getBaseDate: opts.getBaseDate || null };
            _dpMakeReactive(id);
          }

          function dpInitFromEl(id, opts = {}) {
            const hidden = document.getElementById(id);
            if (!hidden) return;
            const now = new Date();
            const existing = _DP[id];
            // Nilai input yang baru dirender = sumber kebenaran. Dulu jatuh ke pilihan lama
            // (`existing.sel`) saat input kosong: modal cuti/deadline order berikutnya
            // menampilkan tanggal modal sebelumnya, padahal nilai yang terkirim kosong.
            const initSel = hidden.value || null;
            _DP[id] = { vY: now.getFullYear(), vM: now.getMonth(), sel: null, myMode: false, myY: now.getFullYear(), ph: opts.ph || (existing ? existing.ph : 'Pilih tanggal'), onChange: opts.onChange || (existing ? existing.onChange : null), disabled: opts.disabled || false, monthOnly: opts.monthOnly || (existing ? existing.monthOnly : false), quickDays: opts.quickDays !== undefined ? opts.quickDays : (existing ? existing.quickDays : null), getBaseDate: opts.getBaseDate !== undefined ? opts.getBaseDate : (existing ? existing.getBaseDate : null), range: opts.range || false, awal: null };
            if (initSel) {
              const [y,m] = initSel.split('-').map(Number);
              _DP[id].vY = y; _DP[id].vM = m - 1; _DP[id].sel = initSel;
              _dpSyncLabel(id, initSel);
            } else {
              _dpSyncLabel(id, null);
            }
            _dpMakeReactive(id);
          }

          function _dpMakeReactive(id) {
            const el = document.getElementById(id);
            if (!el || el._dpReactive) return;
            el._dpReactive = true;
            const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            Object.defineProperty(el, 'value', {
              get() { return proto.get.call(this); },
              set(v) { proto.set.call(this, v); _dpSyncLabel(id, v); if (_DP[id]) _DP[id].sel = v || null; },
              configurable: true,
            });
          }

          function dpVal(id) { return (document.getElementById(id) || {}).value || ''; }

          function dpSetVal(id, ds) {
            const el = document.getElementById(id);
            if (el) el.value = ds;  // triggers reactive setter
          }

          function _dpSyncLabel(id, ds) {
            const lbl = document.getElementById(id + '-label');
            const tr  = document.getElementById(id + '-trigger');
            if (!lbl) return;
            if (ds) {
              lbl.textContent = _dpFmtDisp(ds);
              lbl.classList.remove('ph');
              if (tr) tr.classList.add('dp-has-val');
            } else {
              lbl.textContent = (_DP[id] || {}).ph || 'Pilih tanggal';
              lbl.classList.add('ph');
              if (tr) tr.classList.remove('dp-has-val');
            }
          }

          function _dpFmtDisp(ds) {
            if (!ds) return '';
            if (ds.includes('/')) return ds.split('/').map(_dpFmtDisp).join(' – '); // mode rentang: "dari/sampai"
            const parts = ds.split('-');
            if (parts.length === 2) return `${_BULAN[parseInt(parts[1])-1]} ${parts[0]}`;
            const [y,m,d] = parts;
            return `${parseInt(d)} ${_BULAN[parseInt(m)-1]} ${y}`;
          }
          function _dpTodayStr() { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
          function _dpFmt(d)     { return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }

          function _dpGetBaseDate(s) {
            let raw = s && s.getBaseDate ? (typeof s.getBaseDate === 'function' ? s.getBaseDate() : s.getBaseDate) : null;
            if (!raw) return new Date();
            if (raw instanceof Date) return new Date(raw.getTime());
            if (typeof raw === 'string') {
              if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
                const [y, m, d] = raw.split('-').map(Number);
                return new Date(y, m - 1, d);
              }
              const d = new Date(raw);
              if (!isNaN(d.getTime())) return d;
            }
            return new Date();
          }

          function _dpRenderQuickBar(s) {
            const qBar = document.getElementById('dp-quick-bar');
            if (!qBar) return;
            qBar.style.display = 'flex';
            const base = _dpGetBaseDate(s);
            const btnsHtml = s.quickDays.map(d => {
              const num = Number(d);
              const target = new Date(base.getFullYear(), base.getMonth(), base.getDate() + num);
              const ds = _dpFmt(target);
              const isOn = s.sel === ds;
              return `<button type="button" class="dp-qb${isOn ? ' dp-qb-on' : ''}" onclick="_dpPickQuick(${num})" title="+${num} hari (${_dpFmtDisp(ds)}) dari pembuatan draft/nota">+${num}d</button>`;
            }).join('');
            qBar.innerHTML = `<div class="dp-quick-head"><span class="dp-quick-title">Deadline Cepat</span><span class="dp-quick-sub">dari nota/draft</span></div><div class="dp-qb-group">${btnsHtml}</div>`;
          }

          function _dpPickQuick(days) {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            if (!s) return;
            const base = _dpGetBaseDate(s);
            const target = new Date(base.getFullYear(), base.getMonth(), base.getDate() + Number(days));
            const ds = _dpFmt(target);
            s.vY = target.getFullYear();
            s.vM = target.getMonth();
            s.sel = ds;
            _dpConfirm();
          }
          if (typeof window !== 'undefined') window._dpPickQuick = _dpPickQuick;

          function dpToggle(id) {
            if (!_DP[id] || _DP[id].disabled) return;
            if (_dpActiveId === id && _dpCal.classList.contains('dp-open')) { _dpClose(); return; }
            _dpClose();
            _dpActiveId = id;
            const s = _DP[id];
            s.awal = null;
            if (s.sel) { const parts=s.sel.split('-').map(Number); s.vY=parts[0]; s.vM=parts[1]-1; }
            if (s.monthOnly) {
              s.myY = s.vY;
              _dpCal.classList.add('dp-open','dp-mo');
              document.getElementById('dp-my').classList.add('dp-my-open');
              _dpRenderMy();
            } else {
              if (s.range) {
                _dpRenderRangeHint(s);
              } else if (s.quickDays && Array.isArray(s.quickDays) && s.quickDays.length > 0) {
                _dpRenderQuickBar(s);
              } else {
                const qBar = document.getElementById('dp-quick-bar');
                if (qBar) qBar.style.display = 'none';
              }
              _dpRenderDayNames();
              _dpRenderNav();
              _dpRenderGrid();
              _dpCal.classList.add('dp-open');
              document.getElementById('dp-my').classList.remove('dp-my-open');
            }
            // Position portal below trigger
            const tr = document.getElementById(id + '-trigger') || document.getElementById(id + '-wrap');
            if (tr) {
              const r = tr.getBoundingClientRect();
              const calW = _dpCal.offsetWidth || 284;
              const calH = _dpCal.offsetHeight || (s.monthOnly ? 286 : 330);
              let top = r.bottom + 6, left = r.left;
              if (left + calW > window.innerWidth - 8) left = window.innerWidth - calW - 8;
              if (top + calH > window.innerHeight - 8) top = r.top - calH - 6;
              _dpCal.style.top = top + 'px';
              _dpCal.style.left = left + 'px';
            }
            // mark trigger open
            const trig = document.getElementById(id + '-trigger');
            if (trig) trig.classList.add('open');
          }

          function _dpClose() {
            _dpCal.classList.remove('dp-open','dp-mo');
            if (_dpActiveId) {
              const trig = document.getElementById(_dpActiveId + '-trigger');
              if (trig) trig.classList.remove('open');
              _dpActiveId = null;
            }
          }

          function _dpCancel() { _dpClose(); }

          function _dpConfirm() {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            if (s.sel) {
              const hidden = document.getElementById(_dpActiveId);
              if (hidden) { const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value'); proto.set.call(hidden, s.sel); }
              _dpSyncLabel(_dpActiveId, s.sel);
              if (s.onChange) s.onChange(s.sel);
              // fire native input event so existing oninput handlers work
              const el = document.getElementById(_dpActiveId);
              if (el) el.dispatchEvent(new Event('input', { bubbles: true }));
            }
            _dpClose();
          }

          function _dpNavMonth(dir) {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            let m = s.vM + dir, y = s.vY;
            if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
            s.vM = m; s.vY = y;
            _dpRenderNav(); _dpRenderGrid();
          }

          function _dpPickCell(ds) {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            if (s.range) {
              // Klik pertama = tanggal mulai, kedua = tanggal selesai (urutan terbalik ditukar).
              if (!s.awal) { s.awal = ds; _dpRenderRangeHint(s); _dpRenderGrid(); return; }
              s.sel = [s.awal, ds].sort().join('/');
              s.awal = null;
            } else {
              s.sel = ds;
            }
            _dpConfirm();
          }

          /** Mode rentang (`range: true`): petunjuk klik mana yang sedang ditunggu */
          function _dpRenderRangeHint(s) {
            const qBar = document.getElementById('dp-quick-bar');
            if (!qBar) return;
            qBar.style.display = 'flex';
            qBar.innerHTML = s.awal
              ? `<div class="dp-quick-head"><span class="dp-quick-title">Klik tanggal selesai</span><span class="dp-quick-sub">mulai ${_dpFmtDisp(s.awal)}</span></div>`
              : '<div class="dp-quick-head"><span class="dp-quick-title">Klik tanggal mulai</span></div>';
          }

          function _dpOpenMy() {
            if (!_dpActiveId) return;
            _DP[_dpActiveId].myY = _DP[_dpActiveId].vY;
            document.getElementById('dp-my').classList.add('dp-my-open');
            _dpRenderMy();
          }

          function _dpMyNavY(dir) {
            if (!_dpActiveId) return;
            _DP[_dpActiveId].myY += dir;
            _dpRenderMy();
          }

          function _dpPickMonth(m) {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            s.vM = m; s.vY = s.myY;
            if (s.monthOnly) {
              s.sel = s.vY + '-' + String(m + 1).padStart(2, '0');
              _dpConfirm();
            } else {
              document.getElementById('dp-my').classList.remove('dp-my-open');
              _dpRenderNav(); _dpRenderGrid();
            }
          }

          function _dpPickYear(y) {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            s.vY = y; s.myY = y;
            if (s.monthOnly) {
              s.sel = s.vY + '-' + String(s.vM + 1).padStart(2, '0');
              _dpRenderMy();
              return;
            }
            document.getElementById('dp-my').classList.remove('dp-my-open');
            _dpRenderNav(); _dpRenderGrid();
          }

          function _dpRenderDayNames() {
            document.getElementById('dp-daynames').innerHTML = _HARI.map(h => `<div class="dp-dn">${h}</div>`).join('');
          }

          function _dpRenderNav() {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            document.getElementById('dp-nav').innerHTML = `
              <button class="dp-nav-btn" onclick="_dpNavMonth(-1)"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 2L3 6l4 4"/></svg></button>
              <span class="dp-nav-title" onclick="_dpOpenMy()">${_BULAN[s.vM]} ${s.vY}</span>
              <button class="dp-nav-btn" onclick="_dpNavMonth(1)"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 2l4 4-4 4"/></svg></button>`;
          }

          function _dpRenderGrid() {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            const { vY:y, vM:m, sel } = s;
            const todayS = _dpTodayStr();
            const [dari, sampai] = s.range ? (s.awal ? [s.awal, s.awal] : String(sel || '').split('/')) : [sel, sel];
            const first = new Date(y,m,1).getDay();
            const total = new Date(y,m+1,0).getDate();
            const prevT = new Date(y,m,0).getDate();
            let html = '';
            for (let i=first-1;i>=0;i--) html += `<button class="dp-cell dp-other" tabindex="-1">${prevT-i}</button>`;
            for (let d=1;d<=total;d++) {
              const ds = y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
              let cls = 'dp-cell';
              if (ds===todayS) cls+=' dp-today';
              if (ds===dari || ds===sampai) cls+=' dp-sel';
              else if (dari && sampai && ds>dari && ds<sampai) cls+=' dp-in';
              html += `<button class="${cls}" onclick="_dpPickCell('${ds}')">${d}</button>`;
            }
            const rem = 42-(first+total);
            for (let d=1;d<=rem;d++) html += `<button class="dp-cell dp-other" tabindex="-1">${d}</button>`;
            document.getElementById('dp-grid').innerHTML = html;
          }

          function _dpRenderMy() {
            if (!_dpActiveId) return;
            const s = _DP[_dpActiveId];
            document.getElementById('dp-my-title').textContent = s.myY;
            document.getElementById('dp-my-grid').innerHTML = _BULAN3.map((b,i)=>`<button class="dp-mc${i===s.vM&&s.myY===s.vY?' dp-mc-on':''}" onclick="_dpPickMonth(${i})">${b}</button>`).join('');
            const yBase = s.myY;
            document.getElementById('dp-yr-grid').innerHTML = [-3,-2,-1,0,1,2,3].map(d=>`<button class="dp-mc${d===0?' dp-mc-on':''}" onclick="_dpPickYear(${yBase+d})" style="font-size:11px">${yBase+d}</button>`).join('');
          }

          // close on outside click
          document.addEventListener('click', e => {
            if (_dpCal.classList.contains('dp-open') && !e.target.closest('#dp-cal') && !e.target.closest('.dp-trigger') && !e.target.closest('.dp-wrap')) {
              _dpClose();
            }
          }, true);

          // ── MATERIAL SEARCHABLE COMBOBOX (singleton portal) ──
          // Satu elemen dropdown permanen di body — tidak perlu appendChild tiap buka
          const _mcDD = (() => {
            const el = document.createElement('div');
            el.className = 'mc-dd';
            el.id = 'mc-portal';
            el.innerHTML = `<div class="mc-search-wrap"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/></svg><input class="mc-inp" id="mc-pi" placeholder="Cari nama bahan..." oninput="_mcInput(this.value)" onkeydown="if(event.key==='Escape')mcCloseAll()"></div><div class="mc-list" id="mc-pl"></div>`;
            document.body.appendChild(el);
            return el;
          })();
          let _mcP = null,
            _mcR = null, // active prefix & rowId
            _mcTargetEl = null; // active trigger DOM element

          function _mcInput(q) {
            const rows = _mcP === 'c' ? calcRows : _editRows;
            const r = rows && rows.find((x) => x.id === _mcR);
            document.getElementById('mc-pl').innerHTML = _mcItems(
              r ? r.nama : '',
              q,
            );
          }

          function _mcItems(sel, q) {
            const kw = (q || '').trim();
            const sm = (typeof smartMatch === 'function') ? smartMatch : ((t, k) => String(t || '').toLowerCase().includes(String(k || '').toLowerCase()));
            const all = kw
              ? M.filter(
                (m) =>
                  sm(m.n, kw) ||
                  (m.j && sm(m.j, kw)) ||
                  (m.s && sm(m.s, kw)),
              )
              : M;
            // Cap 80 awal agar render cepat; ketik untuk tampilkan lebih
            const show = all.slice(0, 80);
            if (!all.length)
              return '<div class="empty-sm">Tidak ada bahan yang cocok</div>';
            const more =
              all.length > 80
                ? `<div class="empty-sm" style="font-size:10.5px;padding:10px 14px">+${all.length - 80} lainnya — ketik untuk filter</div>`
                : '';
            return (
              show
                .map((m) => {
                  const hl = (typeof highlightMatch === 'function') ? highlightMatch : esc;
                  const sub = [m.j, m.s, m.h ? idrN(m.h) + '/' + m.u : '']
                    .filter(Boolean)
                    .join(' · ');
                  const nameHtml = kw ? hl(m.n, kw) : esc(m.n);
                  return `<div class="mc-item${m.n === sel ? ' sel' : ''}" data-v="${esc(m.n)}" onclick="mcPick(this.dataset.v)">
      <div class="mc-iname">${nameHtml}</div>${sub ? `<div class="mc-isub">${esc(sub)}</div>` : ''}
    </div>`;
                })
                .join('') + more
            );
          }

          function _mcReposition() {
            if (!_mcDD.classList.contains('on') || !_mcTargetEl) return;
            if (!document.body.contains(_mcTargetEl)) { mcCloseAll(); return; }
            const rect = _mcTargetEl.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) return;
            if (rect.bottom < -100 || rect.top > window.innerHeight + 100) {
              mcCloseAll();
              return;
            }
            const w = Math.max(rect.width, 260);
            let l = Math.max(8, rect.left);
            if (l + w > window.innerWidth - 8)
              l = Math.max(8, window.innerWidth - w - 8);
            _mcDD.style.position = 'fixed';
            _mcDD.style.top = `${rect.bottom + 4}px`;
            _mcDD.style.left = `${l}px`;
            _mcDD.style.width = `${w}px`;
            _mcDD.style.zIndex = '99999';
          }

          // Dynamic reposition & auto-close on scroll or window resize
          window.addEventListener('scroll', () => {
            if (_mcDD.classList.contains('on')) _mcReposition();
          }, { capture: true, passive: true });
          window.addEventListener('resize', () => {
            if (_mcDD.classList.contains('on')) _mcReposition();
          }, { passive: true });

          // Close on outside click
          document.addEventListener('click', (e) => {
            if (_mcDD.classList.contains('on') && !e.target.closest('#mc-portal') && !e.target.closest('.mc-trigger')) {
              mcCloseAll();
            }
          });

          function mcToggle(prefix, rowId, e) {
            if (e) e.stopPropagation();
            const tr = (e && e.currentTarget) || document.getElementById(`mc-t-${prefix}-${rowId}`);
            if (!tr) return;
            const alreadyOpen =
              _mcDD.classList.contains('on') && _mcP === prefix && _mcR === rowId;
            mcCloseAll();
            if (alreadyOpen) return;
            _mcP = prefix;
            _mcR = rowId;
            _mcTargetEl = tr;
            // Isi list
            const rows = prefix === 'c' ? calcRows : _editRows;
            const r = rows.find((x) => x.id === rowId);
            const inp = document.getElementById('mc-pi');
            if (inp) inp.value = '';
            document.getElementById('mc-pl').innerHTML = _mcItems(
              r ? r.nama : '',
              '',
            );
            _mcDD.classList.add('on');
            tr.classList.add('open');
            _mcReposition();
            if (inp) setTimeout(() => inp.focus(), 0);
          }

          function mcPick(val) {
            const p = _mcP,
              r = _mcR; // simpan dulu sebelum mcCloseAll null-kan
            mcCloseAll();
            if (p === 'c') onRowMat(r, val);
            else onEditRowMat(r, val);
          }

          function mcCloseAll() {
            _mcDD.classList.remove('on');
            _mcP = null;
            _mcR = null;
            _mcTargetEl = null;
            document
              .querySelectorAll('.mc-trigger.open')
              .forEach((x) => x.classList.remove('open'));
          }

          function _calcRowHtml(r) {
                const mat = M.find((x) => x.n === r.nama);
                const satuanOpts = mat
                  ? [...new Set([mat.u, mat.u1, mat.u2].filter(Boolean))]
                  : [];
                const costs = calcRowCosts(r);
                const hppSub = costs.beli
                  ? `Modal ${idrN(costs.beli)}${costs.qtyBeliSat ? ' | ' + costs.qtyBeliSat : ''}`
                  : 'Belum dihitung';
                // Kategori (mat.j) jadi chip; harga & supplier (mat.s) jadi meta terstruktur.
                const catChip = mat && mat.j ? `<span class="cir-chip">${esc(mat.j)}</span>` : '<span class="cir-chip-ph" aria-hidden="true"></span>';
                const priceStr = mat && (mat.h || mat.sh) ? 'Rp ' + idrN(mat.h || mat.sh) + '/' + mat.u : '';
                const metaHtml = mat
                  ? `${priceStr ? `<span class="cir-price">${esc(priceStr)}</span>` : ''}${mat.s ? `<span class="cir-sup"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>${esc(mat.s)}</span>` : ''}` || '<span class="cir-meta-ph">—</span>'
                  : '<span class="cir-meta-ph">Pilih bahan dari database</span>';
                const _dotsSvg = `<svg class="cir-drag-dots" width="8" height="12" viewBox="0 0 8 12" fill="none"><circle cx="2.5" cy="2.5" r="0.95" fill="#ffffff"/><circle cx="6.5" cy="2.5" r="0.95" fill="#ffffff"/><circle cx="2.5" cy="6.5" r="0.95" fill="#ffffff"/><circle cx="6.5" cy="6.5" r="0.95" fill="#ffffff"/><circle cx="2.5" cy="10.5" r="0.95" fill="#ffffff"/><circle cx="6.5" cy="10.5" r="0.95" fill="#ffffff"/></svg>`;
                return `<div class="calc-item-row" data-row-id="${r.id}" onpointerdown="calcRowPressStart(event,${r.id})">
      <div class="cir-drag-handle" title="Drag untuk atur urutan bahan" onpointerdown="calcRowDragHandleDown(event,${r.id})">
        ${_dotsSvg}
      </div>
      <div class="cir-mat">
        <div class="cir-name-row">
          <div class="mat-combo">
            <div class="mc-trigger" id="mc-t-c-${r.id}" onclick="mcToggle('c',${r.id},event)">
              <span class="mc-val${r.nama ? ' sel' : ''}">${r.nama ? esc(r.nama) : 'Pilih Bahan'}</span>
              <svg class="mc-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg>
            </div>
          </div>
          ${catChip}
          <div class="cir-meta">${metaHtml}</div>
        </div>
      </div>
      <div class="cir-ctrl">
        <div class="cir-stepper">
          <button type="button" tabindex="-1" onclick="stepRowQty(${r.id},-1)">−</button>
          <input type="number" class="spn" inputmode="decimal" value="${r.qty}" placeholder="0" min="0" step="any" oninput="onRowQty(${r.id},this.value)">
          <button type="button" tabindex="-1" onclick="stepRowQty(${r.id},1)">+</button>
        </div>
        <div class="csel cir-sat" style="min-width:64px"><div class="csel-trigger" onclick="csToggle(this)"><span class="csel-val">${satuanOpts.includes(r.satuan) ? r.satuan : (satuanOpts[0] || '-')}</span><svg class="csel-chev" width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div class="csel-dd">${(satuanOpts.length ? satuanOpts : ['-']).map(u => `<div class="csel-item${u===r.satuan?' active':''}" data-val="${u}" onclick="onRowSatuan(${r.id},'${u}');csPick(this)">${u}</div>`).join('')}</div></div>
      </div>
      <div class="cir-hpp">
        <div class="cir-hpp-val${costs.prop ? '' : ' is-empty'}">${costs.prop ? idrN(costs.prop) : '–'}</div>
        <div class="cir-hpp-sub">${esc(hppSub)}</div>
        <button class="cir-x" onclick="removeRow(${r.id})" title="Hapus bahan">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
    </div>`;
          }

          // ── DRAG REORDERING ROW DAFTAR BAHAN KALKULATOR ──
          let _calcDragState = null;

          function calcRowDragHandleDown(ev, rowId) {
            if (ev.button && ev.button !== 0) return;
            ev.preventDefault();
            const rowEl = ev.target.closest('.calc-item-row');
            if (!rowEl) return;
            _calcMulaiDrag(rowEl, rowId, ev.clientX, ev.clientY);
          }

          // Dipisah dari calcRowDragHandleDown supaya dipakai dua pemicu: handle
          // (mouse, desktop) dan tekan-lama (sentuh, layar terlipat).
          function _calcMulaiDrag(rowEl, rowId, clientX, clientY) {
            if (_calcDragState) return;

            const srcIdx = calcRows.findIndex((r) => r.id === rowId);
            if (srcIdx < 0) return;

            const containerEl = rowEl.parentElement;
            if (!containerEl) return;

            const allRowEls = Array.from(containerEl.querySelectorAll(':scope > .calc-item-row'));
            const elIdx = allRowEls.indexOf(rowEl);
            if (elIdx < 0) return;

            const cachedRects = allRowEls.map((el) => el.getBoundingClientRect());
            const rect = cachedRects[elIdx];
            const offsetY = clientY - rect.top;
            const offsetX = clientX - rect.left;

            const clone = rowEl.cloneNode(true);
            clone.classList.add('is-dragging-clone');
            clone.style.cssText = `
              position: fixed;
              top: ${rect.top}px;
              left: ${rect.left}px;
              width: ${rect.width}px;
              z-index: 9999;
              pointer-events: none;
              background: var(--card);
              border: 1.5px solid var(--accent);
              border-radius: 8px;
              box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
              opacity: 0.96;
              transform: scale(1.02);
              transition: transform 0.1s ease, box-shadow 0.1s ease;
            `;
            document.body.appendChild(clone);

            rowEl.classList.add('is-dragging-src');
            allRowEls.forEach((el, i) => {
              if (i !== elIdx) el.style.transition = 'transform 0.18s cubic-bezier(0.4, 0, 0.2, 1)';
            });

            _calcDragState = {
              rowId,
              srcIdx,
              elIdx,
              toElIdx: elIdx,
              clone,
              rowEl,
              containerEl,
              allRowEls,
              cachedRects,
              offsetY,
              offsetX,
            };

            // Seleksi teks memutus gesernya. Kuncinya dipasang di <body>,
            // bukan cuma di barisnya: begitu penunjuk keluar dari baris,
            // browser mulai menyeleksi elemen selectable yang dilewatinya.
            // Seleksi yang sempat dimulai sebelum ini dibuang juga.
            document.body.classList.add('calc-dragging');
            const _sel = window.getSelection && window.getSelection();
            if (_sel && !_sel.isCollapsed) _sel.removeAllRanges();

            if (navigator.vibrate) {
              try { navigator.vibrate(25); } catch (_) {}
            }

            document.addEventListener('pointermove', _calcPtrMove, { passive: false });
            document.addEventListener('pointerup', _calcPtrUp, { once: true });
            document.addEventListener('pointercancel', _calcPtrUp, { once: true });
          }

          // ── TEKAN-LAMA UNTUK MENGUBAH URUTAN (layar terlipat) ──
          //
          // Handle drag merah dirancang untuk mouse: tersembunyi, lalu meluncur
          // keluar saat di-hover. Di layar sentuh tidak ada hover, dan ia juga
          // tidak pernah benar-benar berfungsi di sana karena tanpa
          // `touch-action: none` browser mengambil alih gerakan jari sebagai
          // gulir lalu menembakkan pointercancel. Jadi di lebar terlipat
          // handle-nya disembunyikan (lihat _core.css) dan diganti tekan-lama,
          // pola bawaan daftar di iOS/Android.
          const _CALC_LIPAT = '(max-width: 820px)'; // sama persis dgn blok di _core.css
          const _TEKAN_MS = 400;
          const _GESER_BATAL = 10; // px; lebih dari ini berarti orangnya menggulir

          let _calcTekan = null;

          // preventDefault pada pointermove TIDAK membatalkan gulir sentuh —
          // hanya touchmove non-pasif yang bisa. Dipasang saat drag benar-benar
          // aktif, bukan sejak jari menyentuh, supaya gulir biasa tetap normal.
          function _calcCegahGulir(ev) { ev.preventDefault(); }

          function _calcLepasPantauTekan() {
            document.removeEventListener('pointermove', _calcTekanGerak);
            document.removeEventListener('pointerup', _calcTekanBatal);
            document.removeEventListener('pointercancel', _calcTekanBatal);
          }

          function _calcTekanBatal() {
            if (!_calcTekan) return;
            clearTimeout(_calcTekan.timer);
            _calcTekan = null;
            _calcLepasPantauTekan();
            // Batal berarti gesernya tidak jadi — kunci seleksi dilepas lagi.
            // _calcPtrUp tidak dipanggil di jalur ini.
            if (!_calcDragState) document.body.classList.remove('calc-dragging');
          }

          function _calcTekanGerak(ev) {
            if (!_calcTekan) return;
            if (Math.abs(ev.clientX - _calcTekan.x) > _GESER_BATAL ||
                Math.abs(ev.clientY - _calcTekan.y) > _GESER_BATAL) _calcTekanBatal();
          }

          function calcRowPressStart(ev, rowId) {
            if (!window.matchMedia(_CALC_LIPAT).matches) return; // desktop tetap pakai handle
            if (ev.button && ev.button !== 0) return;
            if (_calcDragState || _calcTekan) return;
            // Kontrol punya gesturnya sendiri — jangan dibajak.
            if (ev.target.closest('input, button, select, textarea, a, label, .mc-trigger, .mc-dd, .csel, .csel-dd')) return;

            const rowEl = ev.target.closest('.calc-item-row');
            if (!rowEl) return;

            // Dipasang SEJAK jari menempel, bukan menunggu 400ms. Di jendela
            // tunggu itu jari sudah diam di atas teks, dan justru di situ
            // iOS/Android memunculkan seleksi + kaca pembesar — tepat sebelum
            // gesernya sempat aktif. Dilepas lagi di _calcTekanBatal kalau
            // ternyata orangnya cuma menggulir atau mengetuk.
            document.body.classList.add('calc-dragging');

            _calcTekan = {
              rowId,
              rowEl,
              x: ev.clientX,
              y: ev.clientY,
              timer: setTimeout(() => {
                const t = _calcTekan;
                if (!t) return;
                _calcTekan = null;
                _calcLepasPantauTekan();
                document.addEventListener('touchmove', _calcCegahGulir, { passive: false });
                _calcMulaiDrag(t.rowEl, t.rowId, t.x, t.y);
              }, _TEKAN_MS),
            };

            document.addEventListener('pointermove', _calcTekanGerak);
            document.addEventListener('pointerup', _calcTekanBatal);
            document.addEventListener('pointercancel', _calcTekanBatal);
          }

          function _calcPtrMove(ev) {
            if (!_calcDragState) return;
            ev.preventDefault();
            const { clone, allRowEls, elIdx, cachedRects, offsetY, offsetX } = _calcDragState;

            clone.style.top = (ev.clientY - offsetY) + 'px';
            clone.style.left = (ev.clientX - offsetX) + 'px';

            const cloneMidY = ev.clientY - offsetY + cachedRects[elIdx].height / 2;
            let newToIdx = 0;
            let minDistance = Infinity;

            for (let i = 0; i < allRowEls.length; i++) {
              const r = cachedRects[i];
              const dist = Math.abs(cloneMidY - (r.top + r.height / 2));
              if (dist < minDistance) {
                minDistance = dist;
                newToIdx = i;
              }
            }

            if (newToIdx === _calcDragState.toElIdx) return;
            _calcDragState.toElIdx = newToIdx;

            const shiftH = cachedRects[elIdx].height + 8;
            allRowEls.forEach((el, i) => {
              if (i === elIdx) return;
              let shift = 0;
              if (elIdx < newToIdx && i > elIdx && i <= newToIdx) shift = -shiftH;
              else if (elIdx > newToIdx && i >= newToIdx && i < elIdx) shift = shiftH;
              el.style.transform = shift ? `translateY(${shift}px)` : '';
            });
          }

          function _calcPtrUp() {
            document.removeEventListener('touchmove', _calcCegahGulir);
            document.body.classList.remove('calc-dragging');
            if (!_calcDragState) return;
            document.removeEventListener('pointermove', _calcPtrMove);

            const { clone, rowEl, allRowEls, elIdx, toElIdx, rowId } = _calcDragState;
            _calcDragState = null;

            if (clone && clone.parentNode) clone.parentNode.removeChild(clone);
            rowEl.classList.remove('is-dragging-src');

            allRowEls.forEach((el) => {
              el.style.transition = '';
              el.style.transform = '';
            });

            if (elIdx !== toElIdx && toElIdx >= 0 && toElIdx < allRowEls.length) {
              const targetRowEl = allRowEls[toElIdx];
              const targetRowId = parseInt(targetRowEl.dataset.rowId, 10);

              const fromIdx = calcRows.findIndex((r) => r.id === rowId);
              const toIdx = calcRows.findIndex((r) => r.id === targetRowId);

              if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
                const movedItem = calcRows[fromIdx];
                const targetItem = calcRows[toIdx];

                if (movedItem && targetItem) {
                  movedItem.grupId = targetItem.grupId;
                }

                calcRows.splice(fromIdx, 1);
                calcRows.splice(toIdx, 0, movedItem);

                rCalc();
                uCalc();
              }
            }
          }

          window.calcRowDragHandleDown = calcRowDragHandleDown;
          window.calcRowPressStart = calcRowPressStart;
          window.calcLihatRincian = calcLihatRincian;
          window.calcFoldToggle = calcFoldToggle;
          window.calcHintToggle = calcHintToggle;

          // Satu section komponen. g === null → bucket "Tanpa Komponen" (bahan yang belum
          // dimasukkan ke komponen manapun) — tidak bisa di-rename/hapus, tapi tetap
          // ditampilkan supaya tidak ada bahan yang "hilang" dari pandangan.
          function _calcGroupSectionHtml(g, rows) {
            const gid = g ? g.id : _LEPAS;
            const open = _calcGrupOpen.has(gid);
            const subtotal = rows.reduce((s, r) => s + (calcRowCosts(r).prop || 0), 0);
            const addRowGhost = `<div class="calc-grup-addrow" onclick="addRow(${g ? g.id : 'null'})" title="Tambah bahan ke komponen ini">+ Tambah bahan</div>`;
            const body = (rows.length ? rows.map(_calcRowHtml).join('') : '') + addRowGhost;
            // stopPropagation di input & tombol aksi — klik di situ jangan ikut melipat.
            const nama = g
              ? `<input class="calc-grup-nama" id="calc-grup-nama-${g.id}" value="${esc(g.nama)}"
                    placeholder="Nama komponen (mis. Neonbox)" maxlength="60"
                    autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                    onclick="event.stopPropagation()"
                    oninput="onCalcGroupName(${g.id},this.value)">`
              : '<span class="calc-grup-nama-ph">Tanpa Komponen</span>';
            return `<div class="calc-grup${open ? ' open' : ''}">
      <div class="calc-grup-hd" onclick="toggleCalcGroup(${gid})" title="${open ? 'Klik untuk lipat' : 'Klik untuk buka'}">
        <svg class="calc-grup-caret" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m9 18 6-6-6-6"/></svg>
        ${nama}
        <span class="calc-grup-cnt">${rows.length} bahan</span>
        <span class="calc-grup-total" title="Subtotal HPP komponen ini">${subtotal ? idrN(subtotal) : ''}</span>
        ${g ? `<span style="display:flex;flex-shrink:0" onclick="event.stopPropagation()">
          <button class="calc-grup-x" onclick="delCalcGroup(${g.id})" title="Hapus komponen">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </span>` : ''}
      </div>
      <div class="calc-grup-body">${body}</div>
    </div>`;
          }

          function rCalc() {
            const cont = document.getElementById('c-rows');
            if (!calcRows.length && !calcGroups.length) {
              cont.innerHTML =
                '<div class="empty"><p style="font-size:12px">Belum ada bahan. Klik "+ Tambah Bahan".</p></div>';
              return;
            }
            // Tekan-lama tidak punya affordance yang terlihat — itu memang
            // harganya. Satu baris petunjuk menutupi kekurangan itu, dan cuma
            // relevan kalau ada sesuatu untuk diurutkan. CSS yang memutuskan
            // apakah ia tampil (hanya di lebar terlipat).
            const petunjuk = calcRows.length > 1
              ? '<div class="calc-reorder-hint">Tahan sebentar pada baris untuk mengubah urutan.</div>'
              : '';

            // Tanpa komponen → render datar persis seperti sebelumnya (mayoritas produk
            // sederhana tidak butuh chrome grup sama sekali).
            if (!calcGroups.length) {
              cont.innerHTML = calcRows.map(_calcRowHtml).join('') + petunjuk;
              return;
            }
            const out = [];
            const lepas = calcRows.filter((r) => !r.grupId);
            if (lepas.length) out.push(_calcGroupSectionHtml(null, lepas));
            calcGroups.forEach((g) =>
              out.push(_calcGroupSectionHtml(g, calcRows.filter((r) => r.grupId === g.id))));
            cont.innerHTML = out.join('') + petunjuk;
          }

          function uCalc() {
            const pcs = getPcs(),
              luasM2 = getLuasM2();
            let totalProp = 0,
              totalBeli = 0;
            const breakdown = [];
            calcRows.forEach((r) => {
              const c = calcRowCosts(r);
              totalProp += c.prop || 0;
              totalBeli += c.beli || 0;
              if (r.nama && r.qty) breakdown.push({ ...r, ...c });
            });
            const m1f = cfg.m1 < 100 ? 1 - cfg.m1 / 100 : 1,
              m2f = cfg.m2 < 100 ? 1 - cfg.m2 / 100 : 1,
              m3f = cfg.m3 < 100 ? 1 - cfg.m3 / 100 : 1;
            const j1 = totalProp / m1f,
              j2 = totalProp / m2f,
              j3 = totalProp / m3f;
            const luasCm2 = getLuasCm2();
            const hasLuas = luasM2 > 0;
            const hppM2 = hasLuas ? totalProp / luasM2 : null;
            const hppCm2 = luasCm2 > 0 ? totalProp / luasCm2 : null;
            const margins = [cfg.m1, cfg.m2, cfg.m3];
            const marginPrices = [j1, j2, j3];
            const activeMarginIdx = Math.min(Math.max(calcHeroMarginIdx || 2, 1), 3);
            const activePrice = marginPrices[activeMarginIdx - 1] || 0;
            const activeMargin = margins[activeMarginIdx - 1] || 0;

            // HPP & Modal
            document.getElementById('o-hpp-pcs').textContent = idr(totalProp);
            // /m² dan /cm² — compact, tampil dalam satu wrap saat area aktif
            const showCm2 = hppCm2 != null && isAreaDim();
            const areaWrap = document.getElementById('o-hpp-area');
            if (areaWrap) areaWrap.style.display = hasLuas ? 'block' : 'none';
            const noAreaWrap = document.getElementById('o-hpp-noarea');
            if (noAreaWrap) noAreaWrap.style.display = hasLuas ? 'none' : 'block';
            const elM2v = document.getElementById('o-hpp-m2');
            const elCm2v = document.getElementById('o-hpp-cm2');
            if (elM2v) elM2v.textContent = hppM2 != null ? idr(hppM2) : '—';
            if (elCm2v) elCm2v.textContent = showCm2 ? idr(hppCm2) : '';
            document.getElementById('o-hpp-total').textContent = idr(
              totalProp * pcs,
            );
            document.getElementById('o-beli-pcs').textContent = idr(totalBeli);
            document.getElementById('o-beli-total').textContent = idr(
              totalBeli * pcs,
            );
            document.getElementById('o-pcs-lbl').textContent = pcs;

            // Margin
            ['lm1', 'lm2', 'lm3'].forEach(
              (id, i) =>
              (document.getElementById(id).textContent = [cfg.m1, cfg.m2, cfg.m3][
                i
              ]),
            );
            document.getElementById('r-m1-pcs').textContent = idr(j1);
            document.getElementById('r-m2-pcs').textContent = idr(j2);
            document.getElementById('r-m3-pcs').textContent = idr(j3);

            // /m² + /cm² per margin — compact inline
            ['r-m1-area', 'r-m2-area', 'r-m3-area'].forEach(id => {
              const el = document.getElementById(id);
              if (el) el.style.display = hasLuas ? 'block' : 'none';
            });
            ['r-m1-m2', 'r-m2-m2', 'r-m3-m2'].forEach((id, i) => {
              const el = document.getElementById(id);
              if (el) el.textContent = hasLuas ? idr([j1, j2, j3][i] / luasM2) : '';
            });
            ['r-m1-cm2', 'r-m2-cm2', 'r-m3-cm2'].forEach((id, i) => {
              const el = document.getElementById(id);
              if (el) el.textContent = showCm2 ? idr([j1, j2, j3][i] / luasCm2) : '';
            });

            document.getElementById('r-d1').textContent = idr(j1 - totalProp);
            document.getElementById('r-d2').textContent = idr(j2 - totalProp);
            document.getElementById('r-d3').textContent = idr(j3 - totalProp);

            ['calc-mbtn-1', 'calc-mbtn-2', 'calc-mbtn-3'].forEach((id, i) => {
              const el = document.getElementById(id);
              if (el) el.classList.toggle('on', i === activeMarginIdx - 1);
            });
            const heroLabel = document.getElementById('calc-hero-label');
            const heroPrice = document.getElementById('calc-hero-price');
            const heroArea = document.getElementById('calc-hero-area');
            const heroProfit = document.getElementById('calc-hero-profit');
            if (heroLabel) heroLabel.textContent = `Harga Jual - Margin #${activeMarginIdx} (${activeMargin}%)`;
            if (heroPrice) heroPrice.textContent = idr(activePrice);
            if (heroArea) {
              heroArea.textContent = hasLuas
                ? `${idr(activePrice / luasM2)} /m²${showCm2 ? ' | ' + idr(activePrice / luasCm2) + ' /cm²' : ''}`
                : 'per pcs';
            }
            if (heroProfit) heroProfit.textContent = `Profit: ${idr(activePrice - totalProp)}`;
            _calcSyncBilah();
            const hint = document.getElementById('calc-mode-hint-text');
            if (hint) {
              if (isAreaDim()) {
                const unit = AREA_DIMS[_calcSatuanDim]?.lbl || 'cm';
                hint.textContent = hasLuas
                  ? `Luas ${getLebar().toLocaleString('id-ID')} x ${getTinggi().toLocaleString('id-ID')} ${unit} = ${Math.round(luasCm2).toLocaleString('id-ID')} cm² — dipakai untuk harga per m²/cm².`
                  : 'Isi lebar dan tinggi untuk melihat harga per m²/cm². Qty tiap bahan diisi sendiri.';
              } else {
                hint.textContent = 'Produk non-area: harga dihitung per pcs. Qty tiap bahan diisi sendiri.';
              }
            }

            // Breakdown — kolom: Nama Bahan > Qty Beli > Qty Pakai > Cost Prop > Cost Beli
            const bd = document.getElementById('c-breakdown');
            if (!breakdown.length) {
              bd.innerHTML =
                '<div style="font-size:12px;color:var(--text3);padding:8px 0">Belum ada bahan terisi.</div>';
              return;
            }
            const bdRowHtml = (r) => {
              const pct = totalProp > 0 ? Math.round(((r.prop || 0) / totalProp) * 100) : 0;
              const qtyPakai = r.qty ? Number(r.qty).toLocaleString('id-ID') + ' ' + r.satuan : '-';
              const qtyBeli = r.qtyBeliSat || '-';
              const nama = r.nama.length > 42 ? r.nama.slice(0, 39) + '...' : r.nama;
              return `<div class="calc-bd-row">
      <div>
        <div class="calc-bd-name">${esc(nama)}</div>
        <div class="calc-bd-meta">Pakai ${esc(qtyPakai)} | Beli ${esc(qtyBeli)}</div>
      </div>
      <div class="calc-bd-amt">${idr(r.prop)}<small>${pct}% | modal ${idr(r.beli)}</small></div>
    </div>`;
            };
            if (!calcGroups.length) {
              bd.innerHTML = breakdown.map(bdRowHtml).join('');
              return;
            }
            // Breakdown ikut kepisah per komponen — ini inti kebutuhannya: di laporan,
            // biaya Neonbox tidak nyampur sama biaya Tiang.
            const seksi = [];
            const lepas = breakdown.filter((r) => !r.grupId);
            if (lepas.length) seksi.push({ nama: 'Tanpa Komponen', rows: lepas });
            calcGroups.forEach((g) => {
              const rows = breakdown.filter((r) => r.grupId === g.id);
              if (rows.length) seksi.push({ nama: g.nama || 'Komponen', rows });
            });
            bd.innerHTML = seksi
              .map((s) => {
                const sub = s.rows.reduce((a, r) => a + (r.prop || 0), 0);
                return `<div class="calc-bd-grup"><span>${esc(s.nama)}</span><span>${idr(sub)}</span></div>${s.rows.map(bdRowHtml).join('')}`;
              })
              .join('');
          }

          // ── TEMPLATES ──
          async function loadTemplates() {
            try {
              const d = await api('GET', '/templates');
              TEMPLATES = d || [];
            } catch { }
          }
          function openTemplateList() {
            // Isi bagian simpan
            const nama = document.getElementById('calc-nama').value.trim();
            const existing = TEMPLATES.find((t) => t.nama === nama);
            _tmplEditId = existing ? existing.id : null;
            document.getElementById('tmpl-save-nama').value = nama;
            document.getElementById('tmpl-save-info').textContent = existing
              ? `"${nama}" sudah ada, akan ditimpa.`
              : `${calcRows.length} bahan · ${getLebar() || '—'}×${getTinggi() || '—'} cm`;
            // Isi daftar template
            const cont = document.getElementById('tmpl-list-content');
            if (!TEMPLATES.length) {
              cont.innerHTML =
                '<div class="empty"><p style="font-size:12px">Belum ada template.</p></div>';
            } else {
              cont.innerHTML = TEMPLATES.map(
                (t) =>
                  `<div class="tmpl-item"><div><div class="tmpl-name">${esc(t.nama)}</div><div class="tmpl-meta">${t.lebar && t.tinggi ? t.lebar + '×' + t.tinggi + ' cm · ' : ''}${(t.items || []).length} bahan · ${new Date(t.updated_at || t.created_at).toLocaleDateString('id-ID')}</div></div><div style="display:flex;gap:6px"><button class="btn btn-ghost btn-sm" onclick="loadTemplate('${t.id}')">Load</button><button class="btn btn-ghost btn-sm" onclick="dupTemplate('${t.id}')">Duplikat</button><button class="btn btn-danger btn-sm" onclick="delTemplate('${t.id}')">Hapus</button></div></div>`,
              ).join('');
            }
            oModal('mo-tmpl');
          }
          function loadTemplate(id) {
            const t = TEMPLATES.find((x) => x.id === id);
            if (!t) return;
            _tmplEditId = t.id; // ingat ID supaya saat simpan = update
            document.getElementById('calc-nama').value = t.nama || '';
            document.getElementById('calc-lebar').value = t.lebar || '';
            document.getElementById('calc-tinggi').value = t.tinggi || '';
            calcRows = (t.items || []).filter((it) => it && it.nama && it.nama.trim() !== '').map((it) => ({ ...it, id: calcRId++ }));
            onDimensiChange();
            cModal('mo-tmpl');
            toast('Template dimuat');
          }
          function dupTemplate(id) {
            const t = TEMPLATES.find((x) => x.id === id);
            if (!t) return;
            _tmplEditId = null; // reset supaya saat simpan jadi template baru
            document.getElementById('calc-nama').value = (t.nama || '') + ' - Copy';
            document.getElementById('calc-lebar').value = t.lebar || '';
            document.getElementById('calc-tinggi').value = t.tinggi || '';
            calcRows = (t.items || []).filter((it) => it && it.nama && it.nama.trim() !== '').map((it) => ({ ...it, id: calcRId++ }));
            onDimensiChange();
            cModal('mo-tmpl');
            toast('Duplikat — edit lalu simpan');
          }

          // Edit produk dari modul Produk → buka calculator dengan data produk ter-load
          function editProdInCalc(prodId) {
            const p = PRODUCTS.find((x) => x.id === prodId);
            if (!p) return;
            // Load data produk ke state calculator
            _editingProdId = prodId;
            _tmplEditId = null;
            // Bangun ulang komponen dari nama `grup` di items (urutan sesuai kemunculan).
            // Produk lama tidak punya `grup` → calcGroups kosong → tampil datar spt dulu.
            calcGroups = [];
            _calcGrupOpen.clear();
            const _grupMap = new Map();
            (p.items || []).forEach((it) => {
              const nama = (it.grup || '').trim();
              if (!nama || _grupMap.has(nama)) return;
              calcGId += 1;
              _grupMap.set(nama, calcGId);
              calcGroups.push({ id: calcGId, nama });
            });
            // Produk dgn >1 komponen dibuka dalam keadaan terlipat — yang dibutuhkan saat
            // membuka produk lama itu ringkasan (nama + subtotal per komponen), bukan
            // semua bahan sekaligus. Satu komponen saja → langsung dibuka.
            if (calcGroups.length === 1) _calcGrupOpen.add(calcGroups[0].id);
            calcRows = (p.items || []).filter((it) => it && it.nama && it.nama.trim() !== '').map((it) => {
              const mat = !it.mat_id ? M.find((m) => m.n === it.nama) : null;
              return {
                ...it,
                mat_id: it.mat_id || mat?.id || null,
                grupId: _grupMap.get((it.grup || '').trim()) || null,
                id: calcRId++,
              };
            });
            document.getElementById('calc-nama').value = p.nama || '';
            document.getElementById('calc-lebar').value = p.lebar || '';
            document.getElementById('calc-tinggi').value = p.tinggi || '';
            // Set satuan dimensi kalau ada
            if (p.satuan) {
              _calcSatuanDim = p.satuan;
            }
            // Tutup modal produk & navigate ke calculator
            cModal('mo-prod-detail');
            go('calc');
            toast(`Edit "${p.nama}" — klik Simpan Produk setelah selesai`);
          }
          function delTemplate(id) {
            const t = TEMPLATES.find((x) => x.id === id);
            showConfirm(
              'Hapus Template?',
              `"${t?.nama || 'Template'}" akan dihapus permanen.`,
              async () => {
                try {
                  await api('DELETE', `/templates/${id}`);
                  TEMPLATES = TEMPLATES.filter((x) => x.id !== id);
                  openTemplateList();
                  toast('Template dihapus');
                } catch { }
              },
            );
          }
          let _tmplEditId = null;
          async function doSaveTemplate() {
            const validRows = calcRows.filter((r) => r && r.nama && r.nama.trim() !== '');
            if (!validRows.length) {
              toast('Pilih bahan terlebih dahulu pada baris yang ada', 'error');
              return;
            }
            const nama = document.getElementById('tmpl-save-nama').value.trim();
            if (!nama) {
              toast('Nama wajib diisi', 'error');
              return;
            }
            const btn = document.getElementById('tmpl-save-btn');
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>';
            const payload = {
              nama,
              lebar: getLebar() || null,
              tinggi: getTinggi() || null,
              jumlah_pcs: getPcs(),
              items: validRows.map(({ id, ...r }) => r),
            };
            try {
              // Jika nama berubah dari template yang di-load → buat baru, bukan update
              const existingT = _tmplEditId ? TEMPLATES.find(t => t.id === _tmplEditId) : null;
              const isUpdate = _tmplEditId && existingT && existingT.nama === nama;
              if (isUpdate) {
                const s = await api('PUT', `/templates/${_tmplEditId}`, payload);
                const i = TEMPLATES.findIndex((t) => t.id === _tmplEditId);
                if (i >= 0) TEMPLATES[i] = { ...TEMPLATES[i], ...s };
                toast('Template diupdate');
              } else {
                const s = await api('POST', '/templates', payload);
                TEMPLATES.push(s);
                _tmplEditId = s.id; // track template baru
                document.getElementById('calc-nama').value = nama;
                toast('Template disimpan');
              }
              cModal('mo-tmpl');
            } catch { }
            btn.disabled = false;
            btn.innerHTML = 'Simpan';
          }

