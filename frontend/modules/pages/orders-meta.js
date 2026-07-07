          // Dipanggil dari Quill saat editor Catatan/Deskripsi blur (lihat initOrdCatEditor di
          // orders-detail-modal.js). Autosave senyap kalau sukses (kayak Trello) — cuma toast kalau gagal.
          async function saveOrdCatatan(val) {
            try {
              await api('PUT', `/orders/${_oj.id}`, { catatan: val || null });
              _oj.catatan = val;
              const i = ORDERS.findIndex((o) => o.id === _oj.id);
              if (i >= 0) ORDERS[i].catatan = val;
              syncTimelineOrderSideData();
            } catch {
              toast('Gagal menyimpan catatan', 'error');
            }
          }
          async function saveOrdAssignedUser(val) {
            if (!_oj) return;
            const userId = val || null;
            try {
              await api('PUT', `/orders/${_oj.id}`, { assigned_user_id: userId });
              _oj = setState('_oj', { ..._oj, assigned_user_id: userId });
              const i = ORDERS.findIndex(o => o.id === _oj.id);
              if (i >= 0) ORDERS[i].assigned_user_id = userId;
              syncOrdRowPatch(_oj.id, { assigned_user_id: userId });
            } catch {
              toast('Gagal menyimpan penanggungjawab', 'error');
            }
          }
          async function saveOrdType(val) {
            if (!_oj) return;
            try {
              const updated = await api('PUT', `/orders/${_oj.id}`, { order_type: val });
              _oj = setState('_oj', { ..._oj, ...updated });
              const i = ORDERS.findIndex(o => o.id === _oj.id);
              if (i >= 0) ORDERS[i].order_type = val;
              syncOrdRowPatch(_oj.id, { order_type: val });
              renderOrdModal();
              rOrd();
            } catch { }
          }
