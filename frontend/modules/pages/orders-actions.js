          function reqRevisi() {
            const input = document.getElementById('revision-brief-input');
            const error = document.getElementById('revision-brief-error');
            if (input) input.value = '';
            if (error) error.hidden = true;
            oModal('mo-revision-brief');
            setTimeout(() => input?.focus(), 50);
          }

          async function submitRevisionRequest() {
            if (!_oj || _oj.status !== 'design_review') return;
            const input = document.getElementById('revision-brief-input');
            const error = document.getElementById('revision-brief-error');
            const btn = document.getElementById('revision-brief-submit');
            const brief = input?.value?.trim() || '';
            if (!brief) {
              if (error) error.hidden = false;
              input?.focus();
              return;
            }
            if (error) error.hidden = true;
            if (btn) { btn.disabled = true; btn.textContent = 'Mengirim...'; }
            const fromTimeline = _ordModalSource === 'timeline';
            try {
              const res = await api('PUT', `/orders/${_oj.id}`, {
                status: 'revision_requested',
                catatan_timeline: brief,
              });
              _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || [];
              _oj.status = 'revision_requested';
              syncOrdRowPatch(_oj.id, { status: 'revision_requested', updated_at: res?.updated_at || _oj.updated_at });
              cModal('mo-revision-brief');
              if (fromTimeline) {
                _ordSnapshot = setState('_ordSnapshot', true);
                _ordModalSource = setState('_ordModalSource', 'timeline');
                await loadTimelineOrders();
                rTimeline();
              } else {
                _ordSnapshot = setState('_ordSnapshot', false);
                _ordModalSource = setState('_ordModalSource', 'penjualan');
                _backToPembukuan = false;
              }
              renderOrdModal();
              if (document.querySelector('.page.on')?.id === 'page-penjualan') loadAndRenderOrders();
              if (res?.warnings?.length) res.warnings.forEach(w => toast(w, 'warn'));
              toast('Brief revisi dikirim ke designer');
            } catch {
              toast('Gagal mengirim revisi', 'error');
            } finally {
              if (btn) { btn.disabled = false; btn.textContent = 'Kirim Revisi'; }
            }
          }

          function toggleTaxMode() {
            _ordTaxMode = !_ordTaxMode;
            renderOrdModal();
          }
          function toggleFinanceInfo() {
            _showFinanceInfo = !_showFinanceInfo;
            // Update icon
            const icon = document.getElementById('finance-eye-icon');
            if (icon) {
              if (_showFinanceInfo) {
                // Open eye icon
                icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
              } else {
                // Closed/hidden eye icon
                icon.innerHTML = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';
              }
            }
            renderOrdModal();
          }
          // Satu perubahan status per waktu. Tanpa kunci ini, tap ulang saat koneksi lambat
          // mengirim 2–3 PUT yang tiba bersamaan (riwayat/notifikasi/mutasi stok dobel,
          // Agu–Sep 2026). Worker kini juga menolak duplikatnya; ini mencegahnya dari awal.
          let _ordStatusBusy = false;
          async function advOrdStatus(next) {
            if (_ordStatusBusy) return;
            _ordStatusBusy = true;
            try {
              await _advOrdStatus(next);
            } finally {
              _ordStatusBusy = false;
            }
          }
          function _setOrdActBusy(next) {
            document.querySelectorAll('#mo-ord-act, #mo-ord-act2').forEach((b) => {
              b.disabled = true;
              b.setAttribute('aria-busy', 'true');
              if ((b.getAttribute('onclick') || '').includes(`advOrdStatus('${next}')`)) b.textContent = 'Memproses…';
            });
          }
          async function _advOrdStatus(next) {
            const fromTimeline = _ordModalSource === 'timeline';
            // Validasi: wajib ada customer dan minimal 1 item sebelum bisa konfirmasi
            if (next === 'confirmed') {
              if (!_oj.customer_nama || !_oj.customer_nama.trim()) {
                toast('Nama pelanggan wajib diisi!', 'error');
                return;
              }
              if (!_ojItems.length) {
                toast('Minimal ada 1 item di order!', 'error');
                return;
              }
            }
            // Validasi: item masih bisa diedit sepanjang fase desain (lihat canEditItems di
            // orders-detail-modal.js) — pastikan tetap ada minimal 1 item begitu dikirim ke produksi
            // (antrean cetak/cutting, atau langsung ke rakit).
            if ((next === 'ready_for_production' || next === 'ready_for_assembly') && _oj.status === 'design_approved' && !_ojItems.length) {
              toast('Minimal ada 1 item sebelum kirim ke produksi!', 'error');
              return;
            }
            // Aturan "wajib foto dokumentasi sebelum produksi selesai" dihapus (keputusan pemilik,
            // 2026-10-22) — foto tetap bisa diunggah lewat Lampiran.

            // Pre-warn stok minus — hanya langkah yang memang memotong stok (sama dengan
            // Worker): produksi selesai, atau penjualan langsung Dikonfirmasi → Selesai.
            // Order direct yang lewat produksi sudah dipotong saat produksi selesai.
            const willDeductStock = next === 'production_done' || (next === 'done' && _oj.status === 'confirmed');
            if (willDeductStock) {
              const negItems = await _checkWillGoNegative();
              if (negItems.length) {
                const names = negItems.slice(0, 3).map(n => n.nama).join(', ');
                const more = negItems.length > 3 ? ` +${negItems.length - 3} lainnya` : '';
                const confirmed = await new Promise(resolve => {
                  showConfirm(
                    'Stok Akan Minus',
                    `${negItems.length} bahan akan menjadi stok negatif setelah produksi ini selesai: ${names}${more}.\n\nProduksi tetap bisa diselesaikan. Perbaiki nanti via audit material (koreksi BOM) atau catat penerimaan bahan susulan.`,
                    () => resolve(true),
                    'Tetap Selesaikan',
                    () => resolve(false)
                  );
                });
                if (!confirmed) return;
              }
            }

            _setOrdActBusy(next);
            try {
              const res = await api('PUT', `/orders/${_oj.id}`, { status: next });
              _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || [];
              _oj.status = next;
              syncOrdRowPatch(_oj.id, { status: next, updated_at: res?.updated_at || _oj.updated_at });
              // Reload stok di M array kalau langkah ini memotong stok
              if (willDeductStock) loadAll().catch(() => { });
              // Tampilkan warning stok kurang
              if (res?.warnings?.length) {
                res.warnings.forEach(w => toast(w, 'warn'));
              }
              if (fromTimeline) {
                _ordSnapshot = setState('_ordSnapshot', true);
                _ordModalSource = setState('_ordModalSource', 'timeline');
                await loadTimelineOrders();
                rTimeline();
              } else {
                // Reset snapshot flags since this is edit action
                _ordSnapshot = setState('_ordSnapshot', false);
                _ordModalSource = setState('_ordModalSource', 'penjualan');
                _backToPembukuan = false;
              }
              renderOrdModal();
              if (document.querySelector('.page.on')?.id === 'page-penjualan') loadAndRenderOrders();
              toast('Status diupdate');
            } catch {
              // api() sudah tampilkan error spesifik; kembalikan tombol yang tadi dikunci.
              renderOrdModal();
            }
          }

          // Hitung estimasi material yang akan menjadi stok negatif setelah produksi selesai.
          // Menggunakan data lokal M (bahan baku) dan _ojItems — tidak ada request tambahan.
          async function _checkWillGoNegative() {
            if (!Array.isArray(M) || !M.length || !Array.isArray(_ojItems) || !_ojItems.length) return [];
            const matById = new Map(M.map(m => [m.id, m]));

            // Aggregasi kebutuhan dari items order (material langsung saja — produk perlu BOM)
            const needs = new Map(); // matId → { nama, needed }
            for (const it of _ojItems) {
              if (it.tipe !== 'material') continue;
              const mat = matById.get(it.ref_id);
              if (!mat || mat.j === 'jasa') continue;
              const qty = Number(it.qty) || 0;
              if (qty <= 0) continue;
              const ex = needs.get(mat.id);
              if (ex) ex.needed += qty;
              else needs.set(mat.id, { nama: mat.n || mat.nama || mat.id, stok: Number(mat.sq ?? mat.stok_qty ?? 0), needed: qty });
            }
            // Catatan: item tipe 'produk' butuh BOM lookup — skip untuk preview lokal,
            // worker tetap akan catat minus dan warning akan muncul di toast.
            return [...needs.values()].filter(n => n.stok - n.needed < 0);
          }
          async function cancelOrder() {
            showConfirm(
              'Batalkan Order',
              `Batalkan ${_oj.nomor_order}? Order akan dipindah ke status Dibatalkan. Jika stok produksi sudah dipotong, sistem akan menolak dan meminta koreksi manual.`,
              () => advOrdStatus('cancelled'),
              'Batalkan',
            );
          }
          async function delOrder() {
            showConfirm(
              'Hapus Order',
              `Hapus permanen ${_oj.nomor_order}? Item, pembayaran, dan transaksi kas terkait ikut dihapus. Jika stok produksi sudah dipotong, sistem akan menolak penghapusan.`,
              async () => {
                try {
                  await api('DELETE', `/orders/${_oj.id}`);
                  ORDERS = setState('ORDERS', ORDERS.filter((o) => o.id !== _oj.id));
                  _ordRows = _ordRows.filter((o) => o.id !== _oj.id);
                  _ordTotal = Math.max(0, _ordTotal - 1);
                  cModal('mo-ord');
                  rOrd();
                  rOrdSummary();
                  rOrdPagination();
                  toast('Order dihapus');
                } catch { /* api() sudah tampilkan error spesifik */ }
              },
            );
          }
