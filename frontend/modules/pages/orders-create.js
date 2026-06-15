          // ── Buat Order combobox ──
          async function openAddOrder() {
            const btn = document.querySelector('[onclick="openAddOrder()"]');
            if (btn) {
              btn.disabled = true;
              btn.textContent = 'Membuat...';
            }
            try {
              const saved = await api('POST', '/orders', {
                status: 'draft',
                order_type: 'design_prod',
                diskon: 0,
                customer_id: null,
                customer_nama: null,
                catatan: null,
                deadline: new Date().toISOString().slice(0, 10),
              });
              ORDERS.unshift(saved);
              await loadAndRenderOrders();
              await openOrd(saved.id);
              toast('Order baru dibuat: ' + saved.nomor_order);
            } catch (e) {
              toast('Gagal membuat order: ' + (e.message || ''), 'error');
            } finally {
              if (btn) {
                btn.disabled = false;
                btn.textContent = '+ Buat Order';
              }
            }
          }
          // ── Order detail ──
          let _ojTimeline = [];
          let _ojAttachments = [];
          let _ordViewOverride = null; // null=auto, 'draft'|'live'=manual
