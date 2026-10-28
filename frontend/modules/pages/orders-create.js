          // ── Buat Order combobox ──
          async function openAddOrder() {
            const btn = document.querySelector('[onclick="openAddOrder()"]');
            if (btn) {
              btn.disabled = true;
              btn.textContent = 'Membuat...';
            }
            try {
              // Akun kas & tarif PPN (dipakai modal) dimuat bersamaan dengan pembuatan order.
              const akunSiap = bolehLihatUangOrder() && !ACCOUNTS.length ? loadAkun().catch(() => { }) : null;
              const ppnSiap = window.getGlobalPpnRate ? window.getGlobalPpnRate() : null;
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
              await Promise.all([akunSiap, ppnSiap]);
              // Modal dibuka langsung dari respons POST; daftar disegarkan di belakangnya. Dulu
              // daftar dimuat ulang lebih dulu, lalu openOrd memuat 7 data yang pasti kosong —
              // tiga putaran ke server berurutan sebelum modal tampil.
              await openOrd(saved.id, { baru: saved });
              loadAndRenderOrders();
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
