          // ── ApexCharts theme bootstrap (dataviz skill standard) ──
          // Wires Lacos design tokens into ApexCharts global defaults (window.Apex),
          // sekali panggil di awal sebelum bikin instance ApexCharts apa pun. Sumber
          // warna: --chart-* (kategorikal 8-hue, tervalidasi CVD-safe), status/ink
          // reuse token existing.
          //
          // Pemakaian:
          //   await AppModuleLoader.ensureLib(APP_CDN_LIBS.APEXCHARTS);
          //   AppChartTheme.apply();
          //   const chart = new ApexCharts(el, AppChartTheme.baseOptions({ series, chart:{ type:'line' } }));
          //   chart.render();
          let _chartThemeApplied = false;

          function _cssVar(name, fb) {
            return (getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb);
          }

          // 8-hue kategorikal, urutan TETAP (mekanisme CVD-safety) — jangan diacak/di-cycle.
          // Slot ke-9+ tidak pernah generate hue baru: gabung ke "Lainnya" atau small multiples.
          const CHART_CATEGORICAL_VARS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6', '--chart-7', '--chart-8'];
          const CHART_SEQ_VARS = ['--chart-seq-100', '--chart-seq-150', '--chart-seq-200', '--chart-seq-250', '--chart-seq-300', '--chart-seq-350', '--chart-seq-400', '--chart-seq-450', '--chart-seq-500', '--chart-seq-550', '--chart-seq-600', '--chart-seq-650', '--chart-seq-700'];

          function _chartCategorical(i) {
            return _cssVar(CHART_CATEGORICAL_VARS[i % CHART_CATEGORICAL_VARS.length], '#8b8b9e');
          }
          function _chartCategoricalSet(n) {
            return Array.from({ length: n }, (_, i) => _chartCategorical(i));
          }
          function _chartSequential(step) {
            // step: 100..700 (kelipatan 50 terdekat di-snap)
            const idx = Math.max(0, Math.min(CHART_SEQ_VARS.length - 1, Math.round((step - 100) / 50)));
            return _cssVar(CHART_SEQ_VARS[idx], '#3987e5');
          }
          // Status encoding (polaritas baik/buruk) — REUSE token semantik existing,
          // BUKAN warna kategorikal. Collision rule: satu chart jangan campur
          // series ber-makna status dengan series identitas biasa.
          function _chartStatus(role) {
            const map = { good: '--success', warning: '--warning', serious: '--danger-soft', critical: '--danger' };
            return _cssVar(map[role] || '--success', '#22c55e');
          }

          function applyChartTheme() {
            if (_chartThemeApplied || !window.ApexCharts) return;
            _chartThemeApplied = true;

            // ApexCharts baca window.Apex sebagai default global, di-merge ke tiap
            // instance baru — setara Chart.defaults di Chart.js (konsep serupa, lib beda).
            window.Apex = {
              chart: {
                foreColor: _cssVar('--text2', '#8b8b9e'),
                fontFamily: _cssVar('--font', 'sans-serif'),
                toolbar: { show: false },
                zoom: { enabled: false },
                animations: { speed: 250 },
              },
              colors: _chartCategoricalSet(8),
              grid: {
                borderColor: _cssVar('--border', 'rgba(255,255,255,.09)'),
                strokeDashArray: 0,
              },
              // Legend — muncul untuk >=2 series, teks pakai ink token (bukan warna series).
              legend: {
                labels: { colors: _cssVar('--text2', '#8b8b9e') },
                markers: { size: 4 },
                fontSize: '11.5px',
              },
              // Tooltip — pakai theme dark/light sesuai mode aktif, bukan hitam pekat generik.
              tooltip: {
                theme: document.body.classList.contains('light') ? 'light' : 'dark',
              },
              xaxis: {
                labels: { style: { colors: _cssVar('--text3', '#6b6b82'), fontSize: '11.5px' } },
                axisBorder: { color: _cssVar('--border2', 'rgba(255,255,255,.13)') },
                axisTicks: { color: _cssVar('--border2', 'rgba(255,255,255,.13)') },
              },
              yaxis: {
                labels: { style: { colors: _cssVar('--text3', '#6b6b82'), fontSize: '11.5px' } },
              },
              dataLabels: { enabled: false },
              // Mark specs (dataviz skill): garis tipis, marker cukup besar buat hit-target hover.
              stroke: { width: 2, curve: 'smooth' },
              markers: { size: 0, hover: { size: 5 } },
            };
          }

          // Deep-merge dangkal khusus buat gabungin per-chart options di atas window.Apex —
          // ApexCharts sendiri sudah merge window.Apex otomatis, helper ini cuma buat
          // kasus butuh override eksplisit sebelum instance dibuat (opsional dipakai).
          function _chartBaseOptions(overrides = {}) {
            return overrides;
          }

          window.AppChartTheme = {
            apply: applyChartTheme,
            baseOptions: _chartBaseOptions,
            categorical: _chartCategorical,
            categoricalSet: _chartCategoricalSet,
            sequential: _chartSequential,
            status: _chartStatus,
            divergingNeutral: () => _cssVar('--chart-div-neutral', '#383835'),
          };
