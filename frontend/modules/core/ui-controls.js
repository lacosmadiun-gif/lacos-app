          // ── MODALS ──
          const MODAL_BASE_Z = 20000;
          let _modalZ = MODAL_BASE_Z;
          function oModal(id) {
            const el = document.getElementById(id);
            if (!el) return;
            el.classList.add('on');
            el.style.zIndex = String(++_modalZ);
          }
          function cModal(id) {
            const el = document.getElementById(id);
            if (el) el.classList.remove('on');
            if (!document.querySelector('.overlay.on')) _modalZ = MODAL_BASE_Z;
            // Reset back flag when closing order modal
            if (id === 'mo-ord') {
              el?.classList.remove('timeline-card-mode');
              _backToPembukuan = false;
              _ordModalSource = setState('_ordModalSource', 'penjualan');
              _ordSnapshot = setState('_ordSnapshot', false);
            }
          }

          // ── CUSTOM NUMBER SPINNERS ──
          function _wrapNumInp(inp) {
            if (inp.classList.contains('spn') || inp.closest('.spin-wrap') || inp.closest('.pdfd')) return;
            inp.classList.add('spn');
            const isFull = inp.classList.contains('inp');
            const w = document.createElement('div');
            w.className = 'spin-wrap' + (isFull ? ' sw-full' : '');
            inp.parentNode.insertBefore(w, inp);
            w.appendChild(inp);
            inp.style.paddingRight = '26px';
            const fire = () => {
              inp.dispatchEvent(new Event('input', { bubbles: true }));
              inp.dispatchEvent(new Event('change', { bubbles: true }));
            };
            const safeStep = (dir) => {
              const stepAttr = inp.getAttribute('step');
              const canUseNativeStep = stepAttr !== 'any';
              try {
                if (canUseNativeStep) {
                  if (dir > 0) inp.stepUp();
                  else inp.stepDown();
                  return;
                }
              } catch { }

              const min = Number(inp.getAttribute('min'));
              const max = Number(inp.getAttribute('max'));
              const step = Number(stepAttr);
              const delta = Number.isFinite(step) && step > 0 ? step : 1;
              const current = Number(inp.value);
              let next = (Number.isFinite(current) ? current : (Number.isFinite(min) ? min : 0)) + (dir * delta);
              if (Number.isFinite(min)) next = Math.max(min, next);
              if (Number.isFinite(max)) next = Math.min(max, next);
              const decimals = String(delta).includes('.') ? String(delta).split('.')[1].length : 0;
              inp.value = decimals ? next.toFixed(decimals).replace(/\.?0+$/, '') : String(next);
            };
            const up = document.createElement('button');
            up.type = 'button';
            up.className = 'spin-btn';
            up.tabIndex = -1;
            up.innerHTML =
              '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m18 15-6-6-6 6"/></svg>';
            up.onmousedown = (e) => {
              e.preventDefault();
              if (!inp.readOnly) {
                safeStep(1);
                fire();
              }
            };
            const dn = document.createElement('button');
            dn.type = 'button';
            dn.className = 'spin-btn';
            dn.tabIndex = -1;
            dn.innerHTML =
              '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m6 9 6 6 6-6"/></svg>';
            dn.onmousedown = (e) => {
              e.preventDefault();
              if (!inp.readOnly) {
                safeStep(-1);
                fire();
              }
            };
            const b = document.createElement('div');
            b.className = 'spin-btns';
            b.appendChild(up);
            b.appendChild(dn);
            w.appendChild(b);

            // Thousand-separator direct formatting (skip decimal inputs)
            if (inp.step !== 'any') {
              try {
                inp.type = 'text';
                inp.setAttribute('inputmode', 'numeric');
                inp.setAttribute('autocomplete', 'off');
              } catch (e) { }

              const _fmt = new Intl.NumberFormat('id-ID');
              const formatRaw = (val) => {
                if (val == null || val === '') return '';
                const clean = String(val).replace(/[^0-9-]/g, '');
                if (!clean || clean === '-') return clean;
                const n = Number(clean);
                if (isNaN(n)) return '';
                return _fmt.format(n);
              };

              const origDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

              const onInputFormat = () => {
                const curVal = origDescriptor.get.call(inp) || '';
                const selStart = inp.selectionStart;
                // Hitung berapa digit di sebelah kiri kursor sebelum formatting
                const digitsBefore = (curVal.slice(0, selStart || 0).match(/[0-9]/g) || []).length;
                const isNegative = curVal.trim().startsWith('-');

                const formatted = formatRaw(curVal);
                origDescriptor.set.call(inp, formatted);

                // Kembalikan posisi kursor sesuai jumlah digit di sebelah kiri kursor
                if (selStart != null) {
                  let newPos = 0;
                  let digitCount = 0;
                  for (let i = 0; i < formatted.length; i++) {
                    if (/[0-9]/.test(formatted[i])) {
                      digitCount++;
                    }
                    if (digitCount === digitsBefore) {
                      newPos = i + 1;
                      break;
                    }
                  }
                  if (digitCount < digitsBefore || newPos === 0) {
                    newPos = formatted.length;
                  }
                  if (isNegative && newPos === 0 && formatted.length > 0) newPos = 1;
                  try {
                    inp.setSelectionRange(newPos, newPos);
                  } catch (e) { }
                }
              };

              inp.addEventListener('input', onInputFormat);

              Object.defineProperty(inp, 'value', {
                get() {
                  const raw = origDescriptor.get.call(this) || '';
                  return raw.replace(/[^0-9-]/g, '');
                },
                set(v) {
                  const formatted = formatRaw(v);
                  origDescriptor.set.call(this, formatted);
                },
                configurable: true,
              });

              // Initial format
              const initialRaw = origDescriptor.get.call(inp);
              if (initialRaw) {
                origDescriptor.set.call(inp, formatRaw(initialRaw));
              }
            }
          }
          new MutationObserver((muts) => {
            muts.forEach((m) =>
              m.addedNodes.forEach((n) => {
                if (n.nodeType !== 1) return;
                if (n.matches?.('input[type="number"]')) _wrapNumInp(n);
                else
                  n.querySelectorAll?.('input[type="number"]:not(.spn)').forEach(
                    _wrapNumInp,
                  );
              }),
            );
          }).observe(document.body, { childList: true, subtree: true });
          document
            .querySelectorAll('input[type="number"]:not(.spn)')
            .forEach(_wrapNumInp);

          // ── QUICK-CALC: kalkulator mini untuk semua input[type=number] ──
          // Sengaja TIDAK ditempel di _wrapNumInp(): field yang sudah punya stepper
          // sendiri meng-opt-out dari wrapper itu lewat class .spn (mis. qty bahan di
          // Kalkulator, lihat calculator.js _calcRowHtml) — padahal justru field itu
          // yang paling sering dipakai hitung. Jadi dipasang lewat event delegation ke
          // document + satu trigger/popover bersama yang di-portal ke <body>: satu
          // implementasi mencakup semua field number, sekarang maupun yang dirender
          // belakangan, tanpa menyentuh markup/padding form manapun.
          let _qcInput = null, _qcTrig = null, _qcPop = null, _qcExpr = null, _qcRes = null, _qcHistEl = null;
          const _qcHist = [];
          const _qcFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 6 });

          // Parser sendiri (tokenizer + shunting-yard), BUKAN eval() — input user tidak
          // pernah dieksekusi sbg kode. Hanya angka, + - * /, kurung, dan desimal.
          function _qcEval(src) {
            const s = String(src).replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.');
            if (!s) return { ok: false, empty: true };
            if (!/^[0-9+\-*/().]+$/.test(s)) return { ok: false, msg: 'Karakter tidak dikenal' };
            const toks = [];
            let i = 0;
            while (i < s.length) {
              const c = s[i];
              if (/[0-9.]/.test(c)) {
                let j = i;
                while (j < s.length && /[0-9.]/.test(s[j])) j++;
                const num = s.slice(i, j);
                if ((num.match(/\./g) || []).length > 1) return { ok: false, msg: 'Titik desimal ganda' };
                toks.push({ t: 'n', v: parseFloat(num) });
                i = j;
                continue;
              }
              if ('+-*/()'.includes(c)) { toks.push({ t: c }); i++; continue; }
              return { ok: false, msg: 'Karakter tidak dikenal' };
            }
            // unary +/- → 0 ± x
            const fixed = [];
            toks.forEach((tk, idx) => {
              const prev = toks[idx - 1];
              if ((tk.t === '-' || tk.t === '+') && (idx === 0 || (prev && prev.t !== 'n' && prev.t !== ')'))) {
                fixed.push({ t: 'n', v: 0 });
                fixed.push({ t: tk.t });
              } else fixed.push(tk);
            });
            const prec = { '+': 1, '-': 1, '*': 2, '/': 2 }, out = [], ops = [];
            for (const tk of fixed) {
              if (tk.t === 'n') out.push(tk);
              else if (tk.t === '(') ops.push(tk);
              else if (tk.t === ')') {
                while (ops.length && ops[ops.length - 1].t !== '(') out.push(ops.pop());
                if (!ops.length) return { ok: false, msg: 'Kurung tidak seimbang' };
                ops.pop();
              } else {
                while (ops.length && ops[ops.length - 1].t !== '(' && prec[ops[ops.length - 1].t] >= prec[tk.t]) out.push(ops.pop());
                ops.push(tk);
              }
            }
            while (ops.length) {
              const o = ops.pop();
              if (o.t === '(') return { ok: false, msg: 'Kurung tidak seimbang' };
              out.push(o);
            }
            const st = [];
            for (const tk of out) {
              if (tk.t === 'n') { st.push(tk.v); continue; }
              const b = st.pop(), a = st.pop();
              if (a === undefined || b === undefined) return { ok: false, msg: 'Ekspresi belum lengkap' };
              if (tk.t === '+') st.push(a + b);
              else if (tk.t === '-') st.push(a - b);
              else if (tk.t === '*') st.push(a * b);
              else { if (b === 0) return { ok: false, msg: 'Pembagian dengan nol' }; st.push(a / b); }
            }
            if (st.length !== 1) return { ok: false, msg: 'Ekspresi belum lengkap' };
            const v = st[0];
            if (!isFinite(v)) return { ok: false, msg: 'Hasil tidak valid' };
            return { ok: true, v: Math.round(v * 1e6) / 1e6 };
          }

          function _qcEligible(el) {
            return !!el && el.matches?.('input[type="number"]') && !el.readOnly && !el.disabled
              && !el.closest('.pdfd'); // canvas PDF designer — sama spt pengecualian spinner
          }

          function _qcBuild() {
            if (_qcTrig) return;
            _qcTrig = document.createElement('button');
            _qcTrig.type = 'button';
            _qcTrig.className = 'qc-trigger';
            _qcTrig.tabIndex = -1;
            _qcTrig.title = 'Hitung cepat';
            _qcTrig.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="14" x2="8" y2="14"/><line x1="12" y1="14" x2="12" y2="14"/><line x1="16" y1="14" x2="16" y2="18"/><line x1="8" y1="18" x2="12" y2="18"/></svg>';
            // mousedown+preventDefault: jangan sampai field kehilangan fokus sebelum klik jadi
            _qcTrig.addEventListener('mousedown', (e) => { e.preventDefault(); });
            _qcTrig.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); _qcOpen(_qcInput); });
            document.body.appendChild(_qcTrig);

            _qcPop = document.createElement('div');
            _qcPop.className = 'qc-pop';
            const key = (label, cls, act) => `<button type="button" class="qc-k${cls ? ' ' + cls : ''}" data-qc="${act}">${label}</button>`;
            _qcPop.innerHTML =
              '<div class="qc-disp">'
              + '<button type="button" class="qc-x" data-qc="close" title="Tutup (Esc)"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>'
              + '<input class="qc-expr" placeholder="ketik atau pakai keypad" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">'
              + '<span class="qc-res">0</span>'
              + '</div>'
              + '<div class="qc-hist" style="display:none"></div>'
              + '<div class="qc-pad">'
              + key('7', '', '7') + key('8', '', '8') + key('9', '', '9') + key('÷', 'op', '/') + key('⌫', 'util', 'back')
              + key('4', '', '4') + key('5', '', '5') + key('6', '', '6') + key('×', 'op', '*') + key('C', 'util', 'clear')
              + key('1', '', '1') + key('2', '', '2') + key('3', '', '3') + key('−', 'op', '-') + key('Pakai', 'ok', 'apply')
              + key('0', '', '0') + key('000', '', '000') + key('.', '', '.') + key('+', 'op', '+')
              + '</div>';
            document.body.appendChild(_qcPop);
            _qcExpr = _qcPop.querySelector('.qc-expr');
            _qcRes = _qcPop.querySelector('.qc-res');
            _qcHistEl = _qcPop.querySelector('.qc-hist');

            _qcExpr.addEventListener('input', _qcLive);
            _qcExpr.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') { e.preventDefault(); _qcApply(); }
              else if (e.key === 'Escape') { e.preventDefault(); _qcClose(true); }
            });
            _qcPop.addEventListener('mousedown', (e) => {
              // biar klik keypad tidak memindahkan fokus keluar dari .qc-expr
              if (e.target.closest('.qc-k, .qc-x, .qc-chip')) e.preventDefault();
            });
            _qcPop.addEventListener('click', (e) => {
              const chip = e.target.closest('.qc-chip');
              if (chip) { _qcExpr.value = chip.dataset.expr || ''; _qcLive(); _qcExpr.focus(); return; }
              const k = e.target.closest('[data-qc]');
              if (!k) return;
              const a = k.dataset.qc;
              if (a === 'close') return _qcClose(true);
              if (a === 'apply') return _qcApply();
              if (a === 'back') _qcExpr.value = _qcExpr.value.slice(0, -1);
              else if (a === 'clear') _qcExpr.value = '';
              else _qcExpr.value += a;
              _qcLive();
              _qcExpr.focus();
            });
          }

          function _qcLive() {
            const r = _qcEval(_qcExpr.value);
            if (r.empty) { _qcRes.textContent = '0'; _qcRes.className = 'qc-res'; return; }
            if (!r.ok) { _qcRes.textContent = r.msg; _qcRes.className = 'qc-res err'; return; }
            _qcRes.textContent = _qcFmt.format(r.v);
            _qcRes.className = 'qc-res';
          }

          function _qcRenderHist() {
            if (!_qcHist.length) { _qcHistEl.style.display = 'none'; _qcHistEl.innerHTML = ''; return; }
            _qcHistEl.style.display = 'flex';
            _qcHistEl.innerHTML = _qcHist.map((h) =>
              `<span class="qc-chip" data-expr="${String(h.e).replace(/"/g, '&quot;')}" title="${String(h.e).replace(/"/g, '&quot;')}">${_qcFmt.format(h.v)}</span>`
            ).join('');
          }

          function _qcPlace() {
            if (!_qcInput || !_qcTrig) return;
            const r = _qcInput.getBoundingClientRect();
            // Trigger nempel di POJOK KANAN ATAS field — titik tengahnya jatuh persis
            // di sudut, jadi setengah menumpuk ke dalam & setengah menggantung keluar.
            // Nilai di tengah field tetap kebaca, dan layout field tak perlu diubah.
            const TW = 22;
            let tx = r.right - TW / 2;
            let ty = r.top - TW / 2;
            // Jangan keluar viewport (field mepet tepi kanan / baris paling atas).
            if (tx + TW > window.innerWidth - 6) tx = window.innerWidth - TW - 6;
            if (tx < 4) tx = 4;
            if (ty < 4) ty = 4;
            _qcTrig.style.left = Math.round(tx) + 'px';
            _qcTrig.style.top = Math.round(ty) + 'px';
            if (_qcPop.classList.contains('on')) {
              const pw = _qcPop.offsetWidth || 252, ph = _qcPop.offsetHeight || 210;
              let x = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
              let y = r.bottom + 6;
              if (y + ph > window.innerHeight - 8) y = Math.max(8, r.top - ph - 6);
              _qcPop.style.left = Math.round(x) + 'px';
              _qcPop.style.top = Math.round(y) + 'px';
            }
          }

          // Trigger menumpuk di sudut field, jadi kursor tak perlu menyeberangi celah
          // kosong untuk mencapainya. Jeda 220ms + cek :hover di _qcHideTrigger tetap
          // dipertahankan supaya bagian tombol yang menggantung di luar field juga
          // tetap bisa diklik tanpa keburu hilang oleh mouseout.
          let _qcHideT = null;
          function _qcShowTrigger(inp) {
            if (_qcPop && _qcPop.classList.contains('on')) return; // popover kebuka → jangan pindah
            clearTimeout(_qcHideT);
            _qcBuild();
            _qcInput = inp;
            _qcTrig.classList.add('on');
            _qcPlace();
          }
          function _qcHideTrigger() {
            if (!_qcTrig || (_qcPop && _qcPop.classList.contains('on'))) return;
            clearTimeout(_qcHideT);
            _qcHideT = setTimeout(() => {
              if (_qcPop && _qcPop.classList.contains('on')) return;
              if (_qcTrig.matches(':hover')) return;
              if (_qcInput === document.activeElement) return;
              _qcTrig.classList.remove('on');
            }, 220);
          }

          function _qcOpen(inp, seed) {
            if (!_qcEligible(inp)) return;
            _qcBuild();
            _qcInput = inp;
            _qcTrig.classList.add('on', 'pinned');
            const cur = String(inp.value || '').trim();
            _qcExpr.value = seed !== undefined ? seed : (cur && cur !== '0' ? cur : '');
            _qcRenderHist();
            _qcPop.classList.add('on');
            _qcPlace();
            _qcLive();
            setTimeout(() => { _qcExpr.focus(); _qcExpr.select?.(); }, 20);
          }

          function _qcClose(refocus) {
            if (!_qcPop) return;
            _qcPop.classList.remove('on');
            _qcTrig.classList.remove('pinned');
            const inp = _qcInput;
            _qcTrig.classList.remove('on');
            if (refocus && inp) inp.focus();
          }

          function _qcApply() {
            if (!_qcInput) return;
            const raw = _qcExpr.value;
            const r = _qcEval(raw);
            if (!r.ok) return;
            let v = r.v;
            // Hormati batas field aslinya, biar hasil kalkulator tidak menembus validasi
            const min = parseFloat(_qcInput.getAttribute('min'));
            const max = parseFloat(_qcInput.getAttribute('max'));
            if (Number.isFinite(min) && v < min) v = min;
            if (Number.isFinite(max) && v > max) v = max;
            const inp = _qcInput;
            inp.value = String(v);
            // Samakan dgn perilaku spinner: handler oninput/onchange yang menghitung
            // HPP/total harus ikut jalan, bukan cuma nilainya berubah diam-diam.
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            _qcHist.unshift({ e: raw, v });
            if (_qcHist.length > 6) _qcHist.length = 6;
            _qcClose(true);
          }

          document.addEventListener('focusin', (e) => {
            if (_qcEligible(e.target)) _qcShowTrigger(e.target);
            else if (!e.target.closest?.('.qc-pop, .qc-trigger')) _qcHideTrigger();
          });
          document.addEventListener('mouseover', (e) => {
            if (_qcEligible(e.target)) _qcShowTrigger(e.target);
          });
          document.addEventListener('mouseout', (e) => {
            if (_qcEligible(e.target) && e.target !== document.activeElement) _qcHideTrigger();
          });
          // Ketik operator langsung di field → buka kalkulator terisi. input[type=number]
          // memang menolak karakter ini, jadi tombolnya "nganggur" dan aman dipakai.
          document.addEventListener('keydown', (e) => {
            if (!_qcEligible(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
            if (!'+-*/'.includes(e.key) || e.key.length !== 1) return;
            const cur = String(e.target.value || '').trim();
            if (e.key === '-' && !cur) return; // '-' di field kosong = niat angka negatif
            e.preventDefault();
            _qcOpen(e.target, (cur || '0') + e.key);
          });
          document.addEventListener('mousedown', (e) => {
            if (!_qcPop || !_qcPop.classList.contains('on')) return;
            if (e.target.closest('.qc-pop, .qc-trigger')) return;
            _qcClose(false);
          });
          window.addEventListener('scroll', () => { if (_qcTrig?.classList.contains('on')) _qcPlace(); }, true);
          window.addEventListener('resize', () => { if (_qcTrig?.classList.contains('on')) _qcPlace(); });

          // ── RP PREFIX AUTO-APPLY ──
          // ID field yang pasti currency
          const RP_FIELD_IDS = new Set([
            'pay-nom','bayar-amount','of-nominal','if-nominal',
            'tr-nominal','ak-saldo','mh','finishing-harga','variant-harga-m2','variant-harga-pcs',
          ]);
          // Keyword di label/placeholder yang mengindikasikan currency
          const RP_KEYWORDS = /harga|nominal|biaya|tarif|bayar|total|subtotal|diskon|dp|down.payment|uang.muka|pembayaran|cost|price|amount|rp/i;

          function _applyRpPrefix(inp) {
            if (inp.closest('.rp-wrap')) return; // sudah ada
            const shouldAdd = RP_FIELD_IDS.has(inp.id)
              || RP_KEYWORDS.test(inp.placeholder || '')
              || RP_KEYWORDS.test(inp.closest('.fld,div')?.querySelector('label')?.textContent || '');
            if (!shouldAdd) return;
            const spinWrap = inp.closest('.spin-wrap') || inp;
            const parent = spinWrap.parentNode;
            const wrapper = document.createElement('div');
            wrapper.className = 'rp-wrap';
            wrapper.style.cssText = spinWrap.style.cssText || '';
            parent.insertBefore(wrapper, spinWrap);
            wrapper.appendChild(spinWrap);
            // Prefix "Rp"
            const prefix = document.createElement('span');
            prefix.className = 'rp-prefix';
            prefix.textContent = 'Rp';
            wrapper.insertBefore(prefix, wrapper.firstChild);
            // Tambah padding-left ke input
            inp.style.paddingLeft = '30px';
            // Sembunyikan spinner buttons — tidak efektif untuk nominal besar
            const spinBtns = spinWrap.querySelector('.spin-btns');
            if (spinBtns) spinBtns.style.display = 'none';
            // Fix posisi nfmt overlay agar tidak nabrak prefix Rp
            const nfmt = spinWrap.querySelector('.nfmt');
            if (nfmt) nfmt.style.left = '30px';
          }

          // Jalankan di semua field yang sudah ada di DOM
          document.querySelectorAll('input[type="number"].spn').forEach(_applyRpPrefix);
          // Fix static rp-wrap fields (sudah di HTML) — sembunyikan spinner & fix nfmt
          document.querySelectorAll('.rp-wrap .spin-wrap').forEach(sw => {
            const spinBtns = sw.querySelector('.spin-btns');
            if (spinBtns) spinBtns.style.display = 'none';
            const nfmt = sw.querySelector('.nfmt');
            if (nfmt) nfmt.style.left = '30px';
            const inp = sw.querySelector('input');
            if (inp) inp.style.paddingLeft = '30px';
          });

          function applyRpPrefixIn(container) {
            (container || document).querySelectorAll('input[type="number"]').forEach(inp => {
              if (!inp.classList.contains('spn')) _wrapNumInp(inp);
              _applyRpPrefix(inp);
            });
          }

          // ── CONFIRM DIALOG ──
          let _confCb = null;
          function showPrompt(title, placeholder, onOk) {
            const inp = document.getElementById('prompt-inp');
            const titleEl = document.getElementById('prompt-title');
            if (titleEl) titleEl.textContent = title;
            if (inp) { inp.placeholder = placeholder || ''; inp.value = ''; }
            const btn = document.getElementById('prompt-ok-btn');
            if (btn) btn.onclick = () => { cModal('mo-prompt'); onOk(inp?.value || ''); };
            oModal('mo-prompt');
          }

          // Satu request per aksi. Tap ganda di HP saat koneksi lambat dulu mengirim
          // pembayaran, jurnal, atau transfer dua kali. Selama `fn` berjalan, panggilan lain
          // dengan kunci yang sama diabaikan dan tombol pemicunya (elemen atau id) nonaktif.
          const _sekaliJalanAktif = new Set();
          async function sekaliJalan(kunci, fn, tombol) {
            if (_sekaliJalanAktif.has(kunci)) return undefined;
            _sekaliJalanAktif.add(kunci);
            const btn = typeof tombol === 'string' ? document.getElementById(tombol) : tombol;
            if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
            try {
              return await fn();
            } finally {
              _sekaliJalanAktif.delete(kunci);
              if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
            }
          }
          window.sekaliJalan = sekaliJalan;

          function showConfirm(title, msg, onOk, okLabel = 'Hapus', onCancel) {
            document.getElementById('conf-title').textContent = title;
            document.getElementById('conf-msg').textContent = msg;
            const btn = document.getElementById('conf-ok-btn');
            btn.textContent = okLabel;
            btn.onclick = () => {
              cModal('mo-confirm');
              onOk();
            };
            // Wire cancel button to optional callback
            const cancelBtn = document.querySelector('#mo-confirm .btn-ghost');
            if (cancelBtn) {
              cancelBtn.onclick = () => {
                cModal('mo-confirm');
                if (onCancel) onCancel();
              };
            }
            oModal('mo-confirm');
          }
