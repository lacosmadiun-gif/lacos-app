          // ── CALC PRICE CONFIGS — lookup harga utk Channel Letter / Neonbox / Box ──
          // Admin-editable via Settings, di-load sekali saat halaman Calculator dibuka.
          let CALC_CONFIGS = { channel_letter: [], neonbox: [], box_tebal: [], box_fabrikasi: [] };
          let _calcConfigsLoaded = false;

          async function loadCalcConfigs(force) {
            if (_calcConfigsLoaded && !force) return;
            try {
              const d = await api('GET', '/calc-configs');
              const grouped = { channel_letter: [], neonbox: [], box_tebal: [], box_fabrikasi: [] };
              (d || []).forEach((c) => {
                if (!grouped[c.calc_type]) grouped[c.calc_type] = [];
                grouped[c.calc_type].push(c);
              });
              Object.keys(grouped).forEach((k) =>
                grouped[k].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)));
              CALC_CONFIGS = grouped;
              _calcConfigsLoaded = true;
            } catch { }
          }

          function calcCfgByType(type) {
            return (CALC_CONFIGS[type] || []).filter((c) => c.aktif !== false);
          }
          function calcCfgById(type, id) {
            return (CALC_CONFIGS[type] || []).find((c) => c.id === id) || null;
          }

          // Turunkan Rp/cm² dari material master (dipakai Channel Letter & Box utk HPP —
          // basis satuan sama dgn Calculator Umum, bukan tabel harga terpisah).
          function materialCostPerCm2(mat) {
            const cost = mat ? (mat.h || mat.sh || 0) : 0;
            if (!cost) return 0;
            if (mat.u1 === 'cm²' && mat.v1) return cost / mat.v1;
            if (mat.u2 === 'cm²' && mat.v2) return cost / mat.v2;
            if (mat.u === 'cm²') return cost;
            return 0;
          }
