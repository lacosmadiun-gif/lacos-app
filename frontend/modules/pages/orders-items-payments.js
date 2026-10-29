          function setPayTipe(t) {
            const hasDPPayment = _ojPays.some(p => p.tipe && p.tipe.toLowerCase() === 'dp');
            if (t === 'pelunasan' && !hasDPPayment) {
              toast('Pelunasan hanya bisa dipilih jika sudah ada pembayaran DP', 'warn');
              t = 'dp';
            }
            _payTipe = t;
            const seg = document.getElementById('pay-tipe-seg');
            if (seg) seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === t));
          }
          function ctxOrdItem(e, itemId) {
            e.stopPropagation();
            const menu = document.getElementById('ctx-menu');
            const editSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>`;
            const delSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
            menu.innerHTML = `<div class="dot-menu-item" onclick="startEditOrdItem('${itemId}');closeCtx()">${editSvg}Edit Item</div><div class="dot-divider"></div><div class="dot-menu-item danger" onclick="delOrdItem('${itemId}');closeCtx()">${delSvg}Hapus Item</div>`;
            menu.classList.add('on');
            const r = e.currentTarget.getBoundingClientRect();
            let left = r.right - menu.offsetWidth,
              top = r.bottom + 4;
            if (left < 4) left = 4;
            if (top + 80 > window.innerHeight) top = r.top - 80;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
          }
          async function delOrdItem(itemId) {
            closeCtx();
            try {
              await api('DELETE', `/orders/${_oj.id}/items/${itemId}`);
              _ojItems = setState('_ojItems', _ojItems.filter((x) => x.id !== itemId));
              _updOrdTotal();
              renderOrdModal();
              rOrd();
              rOrdSummary();
            } catch {
              toast('Gagal hapus item');
            }
          }
          function startEditOrdItem(itemId) {
            _editItemId = itemId;
            renderOrdModal();
          }
          function cancelEditOrdItem() {
            _editItemId = null;
            renderOrdModal();
          }
          async function saveEditOrdItem(itemId) {
            const inp = document.getElementById(`ei-qty-${itemId}`);
            const qtyVal = parseFloat(inp?.value) || 0;
            if (!qtyVal || qtyVal <= 0) {
              toast('Qty harus lebih dari 0');
              return;
            }
            const it = _ojItems.find(x => x.id === itemId);
            const isDimItem = !!(it?.panjang && it?.lebar);
            const payload = {};
            if (isDimItem) {
              const p = parseFloat(document.getElementById(`ei-p-${itemId}`)?.value) || 0;
              const l = parseFloat(document.getElementById(`ei-l-${itemId}`)?.value) || 0;
              if (!p || !l || p <= 0 || l <= 0) { toast('Panjang dan lebar harus diisi'); return; }
              payload.panjang = p;
              payload.lebar = l;
              payload.jumlah = qtyVal;
              payload.qty = p * l * qtyVal;
            } else {
              payload.qty = qtyVal;
            }
            const hargaInp = document.getElementById(`ei-harga-${itemId}`);
            if (hargaInp) {
              const harga = parseFloat(hargaInp.value);
              if (!isNaN(harga) && harga >= 0) {
                if (!isDimItem) {
                  const hppUnit = Number(it?.hpp) || 0;
                  if (hppUnit > 0 && harga < hppUnit) {
                    toast(`Harga di bawah HPP (${idr(hppUnit)})`);
                    return;
                  }
                }
                payload.harga_satuan = harga;
              }
            }
            try {
              const saved = await api('PUT', `/orders/${_oj.id}/items/${itemId}`, payload);
              const i = _ojItems.findIndex((x) => x.id === itemId);
              if (i >= 0) _ojItems[i] = { ..._ojItems[i], ...saved };
              _editItemId = null;
              _updOrdTotal();
              renderOrdModal();
              rOrd();
              rOrdSummary();
              toast('Item diupdate');
            } catch {
              toast('Gagal simpan item');
            }
          }
          function fmtNomInput(v) {
            return v.replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          }
          function fillPayNominal(sisa) {
            const inp = document.getElementById('pay-nom');
            if (inp) {
              inp.value = fmtNomInput(String(Math.max(0, sisa)));
              inp.focus();
              hitungKembalian();
            }
          }
          // ── Pembayaran tunai: uang diterima → kembalian ──
          // Nominal = yang DIBAYARKAN ke order (masuk kas & jurnal); uang diterima hanya untuk
          // menghitung kembalian dan dicatat di catatan pembayaran. Dulu uang pelanggan yang
          // diketik sebagai nominal membuat kas aplikasi lebih besar dari uang di laci sebesar
          // kembaliannya — muncul sebagai selisih di Closing Harian.
          const _angkaInput = (id) => parseFloat((document.getElementById(id)?.value || '').replace(/\./g, '')) || 0;
          function _payAkunTunai(accountId) {
            return !!accountId && (ACCOUNTS || []).some(a => a.id === accountId && a.tipe === 'kas');
          }
          /** Pecahan uang yang lazim diberikan pelanggan untuk tagihan n (maks 3, > n). */
          function _saranUangTunai(n) {
            const out = [];
            for (const d of [5000, 10000, 20000, 50000, 100000]) {
              const v = Math.ceil(n / d) * d;
              if (v > n && !out.includes(v)) out.push(v);
            }
            return out.sort((a, b) => a - b).slice(0, 3);
          }
          function hitungKembalian() {
            const box = document.getElementById('pay-tunai');
            if (!box) return;
            const tunai = _payAkunTunai(csVal('pay-account-sel'));
            box.hidden = !tunai;
            if (!tunai) return;
            const nom = _angkaInput('pay-nom');
            const terima = _angkaInput('pay-terima');
            const sisa = Number(document.getElementById('pay-nom')?.dataset.sisa) || 0;
            const cepat = document.getElementById('pay-tunai-cepat');
            if (cepat) {
              cepat.innerHTML = nom > 0
                ? [`<button type="button" class="pay-tunai-chip" onclick="pakaiUangTunai(${nom})">Uang pas</button>`,
                    ..._saranUangTunai(nom).map(v => `<button type="button" class="pay-tunai-chip" onclick="pakaiUangTunai(${v})">${idrN(v)}</button>`)].join('')
                : '';
            }
            const out = document.getElementById('pay-kembalian');
            if (!out) return;
            out.className = 'pay-kembalian';
            if (!terima && sisa > 0 && nom > sisa) {
              out.classList.add('is-warn');
              out.innerHTML = `<span>Nominal melebihi sisa tagihan ${idr(sisa)}. Uang dari pelanggan?</span>
                <button type="button" class="btn btn-ghost btn-sm" onclick="jadikanUangDiterima()">Hitung kembalian</button>`;
            } else if (!terima || !nom) {
              out.innerHTML = `<span>Kembalian</span> <strong>—</strong>`;
            } else if (terima < nom) {
              out.classList.add('is-kurang');
              out.innerHTML = `<span>Uang kurang</span> <strong>${idr(nom - terima)}</strong>`;
            } else {
              out.classList.add('is-ok');
              out.innerHTML = `<span>Kembalian</span> <strong>${idr(terima - nom)}</strong>`;
            }
          }
          function pakaiUangTunai(n) {
            const inp = document.getElementById('pay-terima');
            if (!inp) return;
            inp.value = fmtNomInput(String(Math.max(0, Math.round(n))));
            hitungKembalian();
          }
          // Uang pelanggan terlanjur diketik sebagai nominal → pindahkan ke "uang diterima",
          // nominal jadi sisa tagihan.
          function jadikanUangDiterima() {
            const nomInp = document.getElementById('pay-nom');
            const sisa = Number(nomInp?.dataset.sisa) || 0;
            if (!nomInp || !(sisa > 0)) return;
            pakaiUangTunai(_angkaInput('pay-nom'));
            nomInp.value = fmtNomInput(String(sisa));
            hitungKembalian();
          }
          function addOrdPay() {
            return sekaliJalan('ord-pay', _addOrdPay, 'pay-add-btn');
          }
          async function _addOrdPay() {
            const nom = _angkaInput('pay-nom');
            if (!nom) {
              toast('Nominal harus diisi');
              return;
            }
            const accountId = csVal('pay-account-sel') || '';
            if (!accountId) {
              toast('Pilih akun tujuan dulu', 'warn');
              return;
            }
            const payload = { tipe: _payTipe, nominal: nom, account_id: accountId };
            let kembalian = 0;
            if (_payAkunTunai(accountId)) {
              const terima = _angkaInput('pay-terima');
              const sisa = Number(document.getElementById('pay-nom')?.dataset.sisa) || 0;
              if (terima && terima < nom) {
                toast(`Uang diterima kurang ${idr(nom - terima)} dari nominal`, 'warn');
                return;
              }
              if (terima) {
                kembalian = terima - nom;
                payload.catatan = `Tunai — diterima ${idr(terima)}, kembalian ${idr(kembalian)}`;
              } else if (sisa > 0 && nom > sisa) {
                showConfirm(
                  'Melebihi sisa tagihan',
                  `Nominal ${idr(nom)} melebihi sisa tagihan ${idr(sisa)}. Kalau itu uang dari pelanggan, isi di "Uang dari pelanggan" supaya yang dicatat hanya tagihannya dan kembaliannya terhitung. Tetap catat ${idr(nom)} sebagai pembayaran?`,
                  () => sekaliJalan('ord-pay', () => _kirimOrdPay(payload, 0), 'pay-add-btn'),
                  'Tetap catat',
                );
                return;
              }
            }
            return _kirimOrdPay(payload, kembalian);
          }
          async function _kirimOrdPay(payload, kembalian) {
            try {
              const saved = await api('POST', `/orders/${_oj.id}/payments`, payload);
              _ojPays.push(saved);
              _updOrdTotal();
              _updOrdPaid();
              // Reset snapshot flags since this is edit action
              _ordSnapshot = setState('_ordSnapshot', false);
              _backToPembukuan = false;
              renderOrdModal();
              rOrd();
              rOrdSummary();
              toast(kembalian > 0 ? `Pembayaran dicatat — kembalian ${idr(kembalian)}` : 'Pembayaran dicatat');
            } catch (e) {
              toast(e?.message || 'Gagal catat pembayaran', 'error');
            }
          }
          // ── Refund: uang kembali ke pelanggan (Dr Uang Muka / Cr kas-bank) ──
          let _ordRefundOpenFor = null;
          function toggleRefundForm(open) {
            _ordRefundOpenFor = open ? (_oj?.id || null) : null;
            renderOrdModal();
          }
          function addOrdRefund(maks) {
            const nom = parseFloat((document.getElementById('refund-nom')?.value || '').replace(/\./g, '')) || 0;
            const accountId = csVal('refund-account-sel') || '';
            const catatan = (document.getElementById('refund-note')?.value || '').trim();
            if (!nom) { toast('Nominal refund harus diisi', 'warn'); return; }
            if (maks && nom > maks) { toast(`Refund paling banyak ${idr(maks)}`, 'warn'); return; }
            if (!accountId) { toast('Pilih akun asal uang refund', 'warn'); return; }
            const akun = (ACCOUNTS || []).find(a => a.id === accountId);
            showConfirm(
              'Refund ke pelanggan',
              `Kembalikan ${idr(nom)} ke pelanggan dari ${akun?.nama || 'akun terpilih'}? Dicatat sebagai pengurang uang muka order ini, bukan pendapatan.`,
              () => sekaliJalan('ord-refund', async () => {
                try {
                  const saved = await api('POST', `/orders/${_oj.id}/payments`, { tipe: 'refund', nominal: nom, account_id: accountId, catatan: catatan || null });
                  _ojPays.push(saved);
                  _ordRefundOpenFor = null;
                  _updOrdTotal();
                  _updOrdPaid();
                  _ordSnapshot = setState('_ordSnapshot', false);
                  _backToPembukuan = false;
                  renderOrdModal();
                  rOrd();
                  rOrdSummary();
                  toast('Refund dicatat');
                } catch (e) {
                  toast(e?.message || 'Gagal catat refund', 'error');
                }
              }, 'refund-add-btn'),
              'Refund',
            );
          }
          function delOrdPay(payId) {
            const p = _ojPays.find(x => x.id === payId);
            const refund = !!p && (p.tipe === 'refund' || Number(p.nominal) < 0);
            const nominal = p ? idr(Math.abs(Number(p.nominal) || 0)) : '';
            // Dulu langsung terhapus tanpa konfirmasi — satu salah tap menghapus
            // pembayaran beserta jurnal kasnya.
            showConfirm(
              refund ? 'Batalkan refund' : 'Hapus pembayaran',
              `${refund ? 'Batalkan refund' : 'Hapus pembayaran'} ${nominal}? Jurnal kas/bank-nya ikut dihapus.`,
              () => sekaliJalan('ord-pay-del', async () => {
                try {
                  await api('DELETE', `/orders/${_oj.id}/payments?id=${payId}`);
                  _ojPays = setState('_ojPays', _ojPays.filter((x) => x.id !== payId));
                  _updOrdTotal();
                  _updOrdPaid();
                  // Reset snapshot flags since this is edit action
                  _ordSnapshot = setState('_ordSnapshot', false);
                  _backToPembukuan = false;
                  renderOrdModal();
                  rOrd();
                  rOrdSummary();
                } catch (e) {
                  toast(e?.message || 'Gagal hapus pembayaran', 'error');
                }
              }),
              refund ? 'Batalkan' : 'Hapus',
            );
          }
          // Helper function to update _paid for current order
          function _updOrdPaid() {
            const paid = _ojPays.reduce((a, p) => a + (Number(p.nominal) || 0), 0);
            _oj._paid = paid;
            const i = ORDERS.findIndex((o) => o.id === _oj.id);
            if (i >= 0) ORDERS[i]._paid = paid;
            const ri = _ordRows.findIndex((o) => o.id === _oj.id);
            if (ri >= 0) _ordRows[ri]._paid = paid;
          }
          let _ordDiscMode = 'pct'; // 'pct' | 'flat'
          let _ordDiscModeOrderId = null;

          function ordDiscMode(mode) {
            _ordDiscMode = mode;
            renderOrdModal();
          }

          async function saveOrdDiskon(val) {
            try {
              if (_ordDiscMode === 'flat') {
                const flat = Math.max(0, parseFloat(val) || 0);
                await api('PUT', `/orders/${_oj.id}`, { diskon_flat: flat, diskon: 0 });
                _oj.diskon_flat = flat;
                _oj.diskon = 0;
              } else {
                const pct = Math.min(100, Math.max(0, parseFloat(val) || 0));
                await api('PUT', `/orders/${_oj.id}`, { diskon: pct, diskon_flat: 0 });
                _oj.diskon = pct;
                _oj.diskon_flat = 0;
              }
              _updOrdTotal();
              _ordSnapshot = setState('_ordSnapshot', false);
              _backToPembukuan = false;
              renderOrdModal();
              rOrd();
              rOrdSummary();
            } catch { }
          }
          async function saveOrdTax(field, checked) {
            try {
              await api('PUT', `/orders/${_oj.id}`, { [field]: checked });
              _oj[field] = checked;
              renderOrdModal();
              rOrd();
              rOrdSummary();
            } catch { toast('Gagal simpan pengaturan pajak'); }
          }
