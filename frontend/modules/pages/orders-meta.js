          async function saveOrdCatatan(val) {
            const inp = document.getElementById('ord-cat-inp');
            const sts = document.getElementById('ord-cat-sts');
            try {
              await api('PUT', `/orders/${_oj.id}`, { catatan: val || null });
              _oj.catatan = val;
              const i = ORDERS.findIndex((o) => o.id === _oj.id);
              if (i >= 0) ORDERS[i].catatan = val;
              syncTimelineOrderSideData();
              if (inp) { inp.style.borderColor = 'var(--success)'; setTimeout(() => { const el = document.getElementById('ord-cat-inp'); if (el) el.style.borderColor = ''; }, 1500); }
              if (sts) { sts.textContent = 'Tersimpan'; sts.style.color = 'var(--success)'; setTimeout(() => { const el = document.getElementById('ord-cat-sts'); if (el) el.textContent = ''; }, 2500); }
            } catch {
              if (sts) { sts.textContent = 'Gagal menyimpan'; sts.style.color = 'var(--danger)'; }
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
