          function lCfg() {
            document.getElementById('s-mg').value = cfg.mg;
            document.getElementById('s-pb').value = cfg.pb;
            document.getElementById('s-m1').value = cfg.m1;
            document.getElementById('s-m2').value = cfg.m2;
            document.getElementById('s-m3').value = cfg.m3;
            document.getElementById('info-email').textContent = currentEmail || '—';
            document.getElementById('info-mat').textContent = M.length;
            document.getElementById('info-sup').textContent = S.length;
            document.getElementById('export-count').textContent = M.length;
            const rcEl = document.getElementById('recalc-prod-count');
            if (rcEl) rcEl.textContent = PRODUCTS.length;
            document.getElementById('import-status').innerHTML = '';
            rDD();
          }

          async function svSet() {
            cfg.mg = parseFloat(document.getElementById('s-mg').value) || 0;
            cfg.pb = parseFloat(document.getElementById('s-pb').value) || 1;
            cfg.m1 = parseFloat(document.getElementById('s-m1').value) || 0;
            cfg.m2 = parseFloat(document.getElementById('s-m2').value) || 0;
            cfg.m3 = parseFloat(document.getElementById('s-m3').value) || 0;
            uCalc();
            try {
              await api('PUT', '/settings', {
                margin: cfg.mg,
                pembulatan: cfg.pb,
                margin1: cfg.m1,
                margin2: cfg.m2,
                margin3: cfg.m3,
              });
              toast('Settings disimpan');
            } catch { }
          }
