          // ── LOAD DATA ──
          async function loadAll() {
            const [mats, sups, dd, sets] = await Promise.all([
              api('GET', '/materials'),
              api('GET', '/suppliers'),
              api('GET', '/data-dump'),
              api('GET', '/settings'),
              isAdmin() ? loadRoles() : Promise.resolve(), // load roles untuk dev panel
            ]);
            M = (mats || []).map((r) => ({
              id: r.id,
              n: r.nama,
              s: r.supplier,
              j: r.jenis,
              h: r.harga_beli,
              hj: r.harga_jual || 0,
              hj1: r.harga_jual_1 || 0,
              hj2: r.harga_jual_2 || 0,
              u: r.unit,
              v1: r.vol_1,
              u1: r.unit_1,
              v2: r.vol_2,
              u2: r.unit_2,
              sq: r.stok_qty ?? 0,
              sm: r.stok_min ?? 0,
              w: r.warna || null,
              sh: r.supplier_harga ?? null,                       // harga supplier default (aktual, ≠ harga_beli)
              sup: Array.isArray(r.suppliers) ? r.suppliers : [], // daftar semua supplier material ini
              created_at: r.created_at,
              updated_at: r.updated_at,
            }));
            S = (sups || []).map((r) => ({
              id: r.id,
              n: r.nama,
              a: r.alamat,
              p: r.pic,
              k: r.kontak,
            }));
            DD_JENIS = (dd || [])
              .filter((r) => r.tipe === 'jenis')
              .map((r) => ({ id: r.id, val: r.nilai, icon: r.icon || null, pakaiWarna: !!r.pakai_warna }));
            DD_SATUAN = (dd || [])
              .filter((r) => r.tipe === 'satuan')
              .map((r) => ({ id: r.id, val: r.nilai }));
            DD_WARNA = (dd || [])
              .filter((r) => r.tipe === 'warna')
              .map((r) => ({ id: r.id, val: r.nilai }));
            if (sets)
              cfg = {
                mg: sets.margin ?? 20,
                pb: sets.pembulatan ?? 1,
                m1: sets.margin1 ?? 30,
                m2: sets.margin2 ?? 40,
                m3: sets.margin3 ?? 50,
                cbp: sets.calc_box_params || { cutting_rate: 4000, round_minutes: 5, round_price: 1000 },
              };
            await loadTemplates();
            await loadProducts();
            await Promise.all([loadCustomers(), loadOrders()]);
          }
          async function loadCustomers() {
            try {
              const d = await api('GET', '/customers');
              CUSTOMERS = d || [];
            } catch { }
          }
          async function loadOrders() {
            try {
              const ordPayload = await api('GET', '/orders?tab=all&page=1&limit=2000&counts=0&sort=created_at&dir=desc');
              ORDERS = setState('ORDERS', Array.isArray(ordPayload) ? ordPayload : (ordPayload?.data || []));
              // Overdue dari orders.deadline (deadline tunggal) — order lewat tenggat & belum selesai
              const _today = new Date(); _today.setHours(0, 0, 0, 0);
              _ordOverdueSet = new Set(
                ORDERS.filter(o => o.deadline && !['done', 'cancelled'].includes(o.status) && new Date(o.deadline) < _today).map(o => o.id)
              );
              ORDERS.forEach(o => {
                o._total = Number(o._total) || 0;
                o._paid = Number(o._paid) || 0;
              });
            } catch { }
          }

          function jenisVals() {
            return DD_JENIS.map((x) => x.val);
          }
          function satuanVals() {
            return DD_SATUAN.map((x) => x.val);
          }
          function warnaVals() {
            return DD_WARNA.map((x) => x.val);
          }

