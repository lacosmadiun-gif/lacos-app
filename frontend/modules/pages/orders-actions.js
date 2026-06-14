          function reqRevisi() {
            showConfirm(
              'Minta Revisi',
              'Kirim order ini kembali ke designer untuk revisi?',
              async () => {
                const fromTimeline = _ordModalSource === 'timeline';
                try {
                  const res = await api('PUT', `/orders/${_oj.id}`, {
                    status: 'revision_requested',
                  });
                  _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || [];
                  _oj.status = 'revision_requested';
                  syncOrdRowPatch(_oj.id, { status: 'revision_requested', updated_at: res?.updated_at || _oj.updated_at });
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
                  if (res?.warnings?.length) {
                    res.warnings.forEach(w => toast(w, 'warn'));
                  }
                  toast('Revisi diminta');
                } catch {
                  toast('Gagal minta revisi', 'error');
                }
              },
              'Minta Revisi'
            );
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
          async function advOrdStatus(next) {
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
            // Validasi: wajib foto sebelum production_done
            if (next === 'production_done') {
              if (!_ojAttachments.length) {
                showProdFotoDialog();
                return;
              }
            }
            try {
              const res = await api('PUT', `/orders/${_oj.id}`, { status: next });
              _ojTimeline = await api('GET', `/orders/${_oj.id}/timeline`) || [];
              _oj.status = next;
              syncOrdRowPatch(_oj.id, { status: next, updated_at: res?.updated_at || _oj.updated_at });
              // Reload stok di M array jika ada deduct
              if (next === 'in_production') loadAll().catch(() => { });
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
            } catch { /* api() sudah tampilkan error spesifik */ }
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
