    // =========================================================================
    // NEON FONT CALIBRATION
    // =========================================================================
    const NEON_FONT_DEFS = [
      { key: 'Sacramento',    label: 'Sacramento',    type: 'script', weight: '400' },
      { key: 'GreatVibes',    label: 'Great Vibes',   type: 'script', weight: '400' },
      { key: 'PinyonScript',  label: 'Pinyon Script', type: 'script', weight: '400' },
      { key: 'AlexBrush',     label: 'Alex Brush',    type: 'script', weight: '400' },
      { key: 'Allura',        label: 'Allura',        type: 'script', weight: '400' },
      { key: 'DancingScript', label: 'Dancing Script',type: 'script', weight: '400' },
      { key: 'Raleway',       label: 'Raleway',       type: 'sans',   weight: '200' },
      { key: 'JosefinSans',   label: 'Josefin Sans',  type: 'sans',   weight: '100' },
      { key: 'Montserrat',    label: 'Montserrat',    type: 'sans',   weight: '200' },
      { key: 'Poppins',       label: 'Poppins',       type: 'sans',   weight: '100' },
      { key: 'Nunito',        label: 'Nunito',        type: 'sans',   weight: '200' },
      { key: 'Outfit',        label: 'Outfit',        type: 'sans',   weight: '200' },
    ];

    let _neonDivisors = {};   // key -> divisor from settings
    let _neonOTFonts  = {};   // key -> opentype.Font cache
    let _calibFontKey = null;
    let _calibDivisor = null;

    async function lNeonFonts() {
      const sets = await api('GET', '/settings');
      _neonDivisors = sets?.neon_font_divisors || {};

      const el = document.getElementById('neonfont-list');
      if (!el) return;
      el.innerHTML = NEON_FONT_DEFS.map(f => {
        const div = _neonDivisors[f.key] ?? 2;
        return `<div style="display:flex;align-items:center;gap:14px;padding:10px 0;border-bottom:1px solid var(--border)">
          <div style="flex:1">
            <div style="font-size:13px;font-weight:600">${f.label}</div>
            <div style="font-size:11px;color:var(--text3)">${f.type} &middot; weight ${f.weight}</div>
          </div>
          <div style="font-size:12px;color:var(--text3)">divisor: <strong style="color:var(--text)">${div}</strong></div>
          <button class="btn btn-sm btn-ghost" onclick="openNeonCalib('${f.key}')">Kalibrasi</button>
        </div>`;
      }).join('');
    }

    function openNeonCalib(key) {
      _calibFontKey = key;
      _calibDivisor = null;
      const f = NEON_FONT_DEFS.find(x => x.key === key);
      document.getElementById('neonfont-calib-name').textContent = f?.label || key;
      document.getElementById('calib-result').textContent = '\u2014';
      document.getElementById('calib-save-btn').style.display = 'none';
      const card = document.getElementById('neonfont-calib-card');
      card.style.display = '';
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async function _loadOTFont(key) {
      if (_neonOTFonts[key]) return _neonOTFonts[key];
      await AppModuleLoader.ensureLib(APP_CDN_LIBS.OPENTYPE);
      const res = await fetch(WORKER_URL + '/public/font/' + key + '?v=2');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = await res.arrayBuffer();
      const font = opentype.parse(buf);
      _neonOTFonts[key] = font;
      return font;
    }

    function _bezierLenC(x0,y0,cx1,cy1,cx2,cy2,x1,y1){let l=0,px=x0,py=y0;for(let i=1;i<=8;i++){const t=i/8,m=1-t;const x=m*m*m*x0+3*m*m*t*cx1+3*m*t*t*cx2+t*t*t*x1;const y=m*m*m*y0+3*m*m*t*cy1+3*m*t*t*cy2+t*t*t*y1;l+=Math.hypot(x-px,y-py);px=x;py=y;}return l;}
    function _quadLenC(x0,y0,cx,cy,x1,y1){let l=0,px=x0,py=y0;for(let i=1;i<=8;i++){const t=i/8,m=1-t;const x=m*m*x0+2*m*t*cx+t*t*x1;const y=m*m*y0+2*m*t*cy+t*t*y1;l+=Math.hypot(x-px,y-py);px=x;py=y;}return l;}
    function _glyphOutlineLenC(cmds){let l=0,x=0,y=0,sx=0,sy=0;for(const c of cmds){if(c.type==='M'){x=c.x;y=c.y;sx=x;sy=y;}else if(c.type==='L'){l+=Math.hypot(c.x-x,c.y-y);x=c.x;y=c.y;}else if(c.type==='C'){l+=_bezierLenC(x,y,c.x1,c.y1,c.x2,c.y2,c.x,c.y);x=c.x;y=c.y;}else if(c.type==='Q'){l+=_quadLenC(x,y,c.x1,c.y1,c.x,c.y);x=c.x;y=c.y;}else if(c.type==='Z'){l+=Math.hypot(sx-x,sy-y);x=sx;y=sy;}}return l;}

    function _fontHeightUnitsC(otFont) {
      const cap = otFont.tables?.os2?.sCapHeight;
      if (cap > 0) return cap;
      const gH = otFont.charToGlyph('H');
      if (gH && gH.yMax > 0) return gH.yMax;
      return otFont.ascender || otFont.unitsPerEm * 0.72;
    }

    function _computeRawOutlineCm(text, otFont, heightCm) {
      const scale = heightCm / _fontHeightUnitsC(otFont);
      let total = 0;
      for (const char of [...text]) {
        if (char === ' ') { total += heightCm * 0.3; continue; }
        const g = otFont.charToGlyph(char);
        if (!g || !g.path || !g.path.commands.length) { total += heightCm * 0.6; continue; }
        total += _glyphOutlineLenC(g.path.commands) * scale;
      }
      return total;
    }

    async function runNeonCalib() {
      const text   = document.getElementById('calib-text').value.trim();
      const height = parseFloat(document.getElementById('calib-height').value);
      const actual = parseFloat(document.getElementById('calib-actual').value);
      const resEl  = document.getElementById('calib-result');

      if (!text || !height || !actual) { resEl.textContent = 'Isi semua field dulu'; return; }
      if (!_calibFontKey) return;

      resEl.textContent = 'Memuat font...';
      try {
        const font = await _loadOTFont(_calibFontKey);
        const rawCm = _computeRawOutlineCm(text, font, height);
        _calibDivisor = +(rawCm / actual).toFixed(4);
        const ledResult = (rawCm / _calibDivisor / 100).toFixed(2);
        resEl.innerHTML = `Raw outline: <strong>${(rawCm/100).toFixed(2)}m</strong> &nbsp;&rarr;&nbsp; Divisor: <strong style="color:var(--accent)">${_calibDivisor}</strong> &nbsp;&rarr;&nbsp; LED: <strong>${ledResult}m</strong>`;
        document.getElementById('calib-save-btn').style.display = '';
      } catch (e) {
        resEl.textContent = 'Error: ' + e.message;
      }
    }

    async function saveNeonCalib() {
      if (!_calibFontKey || !_calibDivisor) return;
      _neonDivisors[_calibFontKey] = _calibDivisor;
      await api('PUT', '/settings', { neon_font_divisors: _neonDivisors });
      toast('Divisor ' + _calibFontKey + ' disimpan');
      document.getElementById('calib-save-btn').style.display = 'none';
      lNeonFonts();
    }
