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
              '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="18 15 12 9 6 15"/></svg>';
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
              '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="6 9 12 15 18 9"/></svg>';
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

            // Thousand-separator overlay (skip decimal inputs)
            if (inp.step !== 'any') {
              const fmtEl = document.createElement('span');
              fmtEl.className = 'nfmt';
              fmtEl.setAttribute('aria-hidden', 'true');
              w.appendChild(fmtEl);
              const _fmt = new Intl.NumberFormat('id-ID');
              const refreshFmt = () => {
                const v = inp.value;
                if (v === '') { fmtEl.textContent = ''; inp.classList.remove('nfmt-v'); return; }
                const n = Number(v);
                if (isNaN(n)) { fmtEl.textContent = ''; inp.classList.remove('nfmt-v'); return; }
                fmtEl.textContent = _fmt.format(n);
                inp.classList.add('nfmt-v');
              };
              inp.addEventListener('input', refreshFmt);
              refreshFmt();
              // Watch programmatic value changes (e.g. inp.value = '' on modal open)
              const origDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
              Object.defineProperty(inp, 'value', {
                get() { return origDescriptor.get.call(this); },
                set(v) { origDescriptor.set.call(this, v); refreshFmt(); },
                configurable: true,
              });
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
