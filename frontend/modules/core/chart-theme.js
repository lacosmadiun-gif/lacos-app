          // ── Chart.js theme bootstrap (dataviz skill standard) ──
          // Wires Lacos design tokens into Chart.js global defaults, sekali panggil
          // di awal sebelum bikin instance Chart apa pun. Sumber warna: --chart-*
          // (kategorikal 8-hue, tervalidasi CVD-safe), status/ink reuse token existing.
          //
          // Pemakaian:
          //   await AppModuleLoader.ensureLib(APP_CDN_LIBS.CHARTJS);
          //   AppChartTheme.apply();
          //   new Chart(ctx, { type:'bar', data:{ datasets:[{ backgroundColor: AppChartTheme.categorical(0) }] } });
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
            if (_chartThemeApplied || !window.Chart) return;
            _chartThemeApplied = true;
            const Chart = window.Chart;

            Chart.defaults.font.family = _cssVar('--font', 'sans-serif');
            Chart.defaults.font.size = 11.5;
            Chart.defaults.color = _cssVar('--text2', '#8b8b9e');
            Chart.defaults.borderColor = _cssVar('--border', 'rgba(255,255,255,.09)');
            Chart.defaults.backgroundColor = _chartCategorical(0);

            // Grid & axis — recessive by design (data harus menonjol, bukan chrome-nya).
            Chart.defaults.scale.grid.color = _cssVar('--border', 'rgba(255,255,255,.09)');
            Chart.defaults.scale.border.color = _cssVar('--border2', 'rgba(255,255,255,.13)');
            Chart.defaults.scale.ticks.color = _cssVar('--text3', '#6b6b82');

            // Legend — muncul untuk >=2 series, teks pakai ink token (bukan warna series).
            Chart.defaults.plugins.legend.labels.color = _cssVar('--text2', '#8b8b9e');
            Chart.defaults.plugins.legend.labels.usePointStyle = true;
            Chart.defaults.plugins.legend.labels.boxWidth = 8;
            Chart.defaults.plugins.legend.labels.boxHeight = 8;

            // Tooltip — pakai surface token, bukan hitam pekat generik Chart.js.
            Chart.defaults.plugins.tooltip.backgroundColor = _cssVar('--card2', '#20202e');
            Chart.defaults.plugins.tooltip.titleColor = _cssVar('--text', '#f0f0f5');
            Chart.defaults.plugins.tooltip.bodyColor = _cssVar('--text2', '#8b8b9e');
            Chart.defaults.plugins.tooltip.borderColor = _cssVar('--border2', 'rgba(255,255,255,.13)');
            Chart.defaults.plugins.tooltip.borderWidth = 1;
            Chart.defaults.plugins.tooltip.padding = 10;
            Chart.defaults.plugins.tooltip.cornerRadius = 8;
            Chart.defaults.plugins.tooltip.displayColors = true;
            Chart.defaults.plugins.tooltip.boxPadding = 4;

            // Mark specs (dataviz skill): garis tipis, marker cukup besar buat hit-target.
            Chart.defaults.elements.line.borderWidth = 2;
            Chart.defaults.elements.line.tension = 0.3;
            Chart.defaults.elements.point.radius = 0; // titik nongol saat hover aja, bukan tiap data point
            Chart.defaults.elements.point.hoverRadius = 5;
            Chart.defaults.elements.bar.borderRadius = 4;
            Chart.defaults.elements.bar.borderSkipped = false;
          }

          window.AppChartTheme = {
            apply: applyChartTheme,
            categorical: _chartCategorical,
            categoricalSet: _chartCategoricalSet,
            sequential: _chartSequential,
            status: _chartStatus,
            divergingNeutral: () => _cssVar('--chart-div-neutral', '#383835'),
          };
