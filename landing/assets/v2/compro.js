/* LACOS v2 — company profile otomatis (PDF dibuat di browser saat tombol diklik).
   Data proyek & logo klien diambil live dari /public/portfolio & /public/brand-logos,
   jadi tiap proyek baru di CMS langsung ikut tanpa menyusun ulang PDF.
   Teks digambar jsPDF sebagai vektor (tajam, bisa diseleksi), foto dikompres JPEG.
   Pakai: <button data-compro>…</button>, atau panggil LACOS.compro.download(). */
(() => {
  const LACOS = window.LACOS;
  if (!LACOS) return;

  /* ── teks statis: sunting di sini ── */
  const PROFILE = {
    name: 'LACOS Advertising',
    tagline: 'Neon box, huruf timbul & papan nama. Diproduksi di workshop sendiri di Madiun.',
    aboutTitle: 'Papan nama yang bertahan. Dibuat di workshop sendiri.',
    about: [
      'LACOS tidak ditentukan oleh banyaknya layanan, tapi oleh keputusan untuk mengerjakan satu hal dengan sangat baik: signage yang terbaca dari jauh, tahan cuaca, dan menyala konsisten bertahun-tahun.',
      'Semua dikerjakan di Madiun oleh tim kami sendiri — desain, potong laser, rakit, sampai pasang. Tidak ada yang dialihkan ke pihak ketiga, jadi ketebalan akrilik dan kualitas LED yang kami janjikan adalah yang benar-benar terpasang.',
      'Dari kedai kopi di sebelah rumah sampai kantor instansi dan brand nasional, standarnya sama.',
    ],
    services: [
      ['Neon Box', 'Signage LED dan neon flex custom untuk eksterior toko, kantor, dan booth pameran.'],
      ['Huruf Timbul', 'Letter 3D berbahan galvanis, akrilik, atau stainless untuk fasad gedung dan branding interior.'],
      ['Papan Nama', 'Papan nama toko/kantor, papan ruangan, denah, APD, dan penunjuk arah untuk bisnis dan instansi.'],
      ['Akrilik Custom', 'Plakat, display, dan papan nama akrilik laser-cut dengan berbagai pilihan warna dan ketebalan.'],
      ['Plakat & Vandel', 'Plakat penghargaan, prasasti serah terima, dan vandel kenang-kenangan akrilik dengan gravir presisi.'],
      ['Laser Cutting', 'Potong presisi dan gravir logo, huruf, atau pola custom — termasuk jasa cutting bahan bawa sendiri.'],
      ['Stiker Cutting', 'Stiker vinyl cutting presisi untuk kendaraan, etalase, dan kebutuhan promosi indoor-outdoor.'],
      ['Banner & Spanduk', 'Cetak banner, spanduk, dan X-banner full color dengan bahan flexi dan finishing rapi.'],
    ],
    // jangan tulis angka hari kerja: jadwal tiap proyek ditetapkan di PO / perjanjian
    schedule: 'Jadwal disepakati per proyek.',
    scheduleNote: 'Waktu pengerjaan, termin pembayaran, dan pemasangan ditetapkan bersama dalam PO atau perjanjian kerja sama, menyesuaikan ukuran, material, dan lokasi.',
    contact: [
      ['WhatsApp', '+62 818-0339-0888', 'https://wa.me/6281803390888'],
      ['Email', 'admin@lacosindonesia.com', 'mailto:admin@lacosindonesia.com'],
      ['Workshop', 'Jl. Panti Karya No.11, Madiun', null],
      ['Jam kerja', 'Senin–Sabtu, 08.00–16.00', null],
      ['Website', 'lacosindonesia.com', 'https://lacosindonesia.com'],
    ],
    site: 'https://lacosindonesia.com/portfolio',
  };
  const MAX_PROJECTS = 24;   // 4 per halaman → maks 6 halaman proyek; menjaga waktu & memori di HP
  const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  /* ── warna (selaras site.css) ── */
  const C = { ink: [18, 18, 18], accent: [205, 35, 44], muted: [120, 120, 120], line: [225, 225, 225], grey: [242, 242, 242], white: [255, 255, 255] };

  /* ── pemuat skrip (versi sama dengan estimasi.html) ── */
  const loads = {};
  const loadScript = (src, globalName) => {
    if (window[globalName]) return Promise.resolve();
    return loads[src] || (loads[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = resolve;
      s.onerror = () => { delete loads[src]; s.remove(); reject(new Error('Gagal memuat ' + src)); };
      document.head.appendChild(s);
    }));
  };
  const ensureLibs = () => Promise.all([
    loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf'),
    loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js', 'QRCode'),
  ]);

  /* ── gambar: fetch → blob (same-origin) → canvas. Butuh CORS di bucket media.
     "?cors=1" memisahkan entri cache dari <img> di grid yang dimuat tanpa CORS. ── */
  function loadImage(url) {
    const src = url.startsWith('/') ? url : url + (url.includes('?') ? '&' : '?') + 'cors=1';
    return fetch(src, { mode: 'cors' })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then(blob => new Promise((resolve, reject) => {
        const u = URL.createObjectURL(blob), img = new Image();
        img.onload = () => { URL.revokeObjectURL(u); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('decode')); };
        img.src = u;
      }));
  }
  const dims = img => [img.naturalWidth || img.width || 300, img.naturalHeight || img.height || 150];

  // foto proyek: crop "cover" langsung ke rasio kotak tujuan, lalu JPEG
  function coverJpeg(img, ratio, w = 1000) {
    const h = Math.round(w / ratio), [iw, ih] = dims(img);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s;
    const g = c.getContext('2d'); g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
    g.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.8);
  }
  // logo: "contain" dalam kotak, latar transparan → PNG; kembalikan juga ukuran nyatanya
  function containPng(img, maxW = 480, maxH = 240) {
    const [iw, ih] = dims(img), s = Math.min(maxW / iw, maxH / ih);
    const w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return { data: c.toDataURL('image/png'), w, h };
  }

  // jalankan fn per item dengan konkurensi terbatas; kegagalan → null (PDF tidak ikut gagal)
  async function pool(list, n, fn, onEach) {
    const out = new Array(list.length); let i = 0;
    const worker = async () => { while (i < list.length) { const k = i++; try { out[k] = await fn(list[k]); } catch { out[k] = null; } onEach && onEach(); } };
    await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker));
    return out;
  }

  // font bawaan jsPDF = WinAnsi: emoji/aksara lain jadi sampah. Simpan Latin-1 + tanda baca umum.
  const clean = s => String(s || '').normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E -ÿ–—•…]/g, '').replace(/\s+/g, ' ').trim();

  /* ── tata letak portofolio. Satuan mm; area isi tiap halaman y 30 → 275.
     - Bab per kategori (terbanyak dulu). Proyek terbaru berfoto ≥3 jadi SOROTAN UTAMA yang
       mengisi sisa halaman pembuka bab — bab seperti itu selalu mulai di halaman baru.
     - Proyek berfoto ≥3 lainnya: sorotan ringkas (≈½ halaman; dua muat satu halaman).
     - Sisanya baris campuran 2 / 3 / 1-lebar bergiliran supaya ritmenya tidak seragam.
     - Bab tanpa sorotan (biasanya kecil) mengalir saja di bawah konten sebelumnya.
     Ukuran slot sudah pasti di sini, jadi tiap foto di-crop begitu termuat — tidak menahan
     puluhan gambar besar di memori HP. ── */
  const CW = 210 - 36, GAP = 4, PAGE_TOP = 30, FLOOR = 297 - 22;
  const CHAPTER_H = 30, BLOCK_GAP = 8;
  const ROWS = {
    pair: { n: 2, ih: 56, cap: 20 },   // cap = ruang keterangan: judul 2 baris + deskripsi
    trio: { n: 3, ih: 42, cap: 17 },
    wide: { n: 1, ih: 68, cap: 18 },
  };
  const ROW_CYCLE = ['pair', 'trio', 'pair', 'wide'];
  const LEAD = { detH: 44, cap: 32 };
  LEAD.mainH = FLOOR - (PAGE_TOP + CHAPTER_H + BLOCK_GAP) - (GAP + LEAD.detH + 5 + LEAD.cap);
  const FEAT = { mainW: 112, mainH: 86, cap: 26 };
  const slot = (url, w, h) => ({ url, w, h, img: null });

  function planPortfolio(projects) {
    const byCat = new Map();
    projects.forEach(p => { const k = p.kategori || 'Lainnya'; if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(p); });
    const chapters = [...byCat.entries()].sort((a, b) => b[1].length - a[1].length);
    const blocks = []; let cyc = 0;
    const flush = buf => {
      while (buf.length) {
        let t = ROW_CYCLE[cyc % ROW_CYCLE.length];
        if (ROWS[t].n > buf.length) t = buf.length === 2 ? 'pair' : 'wide'; else cyc++;
        const r = ROWS[t], w = (CW - GAP * (r.n - 1)) / r.n;
        blocks.push({ type: 'row', variant: t, ih: r.ih, h: r.ih + 4 + r.cap, items: buf.splice(0, r.n).map(p => ({ p, s: slot(p.photos[0], w, r.ih) })) });
      }
    };
    chapters.forEach(([name, list], ci) => {
      const rich = list.filter(p => p.photos.length >= 3), lead = rich[0];
      blocks.push({ type: 'chapter', h: CHAPTER_H, name, count: list.length, no: ci + 1, newPage: !!lead });
      if (lead) {
        const n = Math.min(3, lead.photos.length - 1), dw = (CW - GAP * (n - 1)) / n;
        blocks.push({ type: 'lead', h: LEAD.mainH + GAP + LEAD.detH + 5 + LEAD.cap, p: lead,
          main: slot(lead.photos[0], CW, LEAD.mainH), details: lead.photos.slice(1, n + 1).map(u => slot(u, dw, LEAD.detH)) });
      }
      const buf = [];
      list.forEach(p => {
        if (p === lead) return;
        if (p.photos.length < 3) return buf.push(p);
        flush(buf);
        const dh = (FEAT.mainH - GAP) / 2;
        blocks.push({ type: 'feat', mainH: FEAT.mainH, h: FEAT.mainH + 5 + FEAT.cap, p,
          main: slot(p.photos[0], FEAT.mainW, FEAT.mainH), details: p.photos.slice(1, 3).map(u => slot(u, CW - FEAT.mainW - GAP, dh)) });
      });
      flush(buf);
    });
    paginate(blocks);
    return blocks;
  }

  // Pecah ke halaman, lalu sesuaikan tinggi foto baris & sorotan ringkas per halaman:
  // - blok yang kelebihan sedikit tetap ikut kalau foto sehalaman cukup dipadatkan ≤15%
  //   (kalau tidak, baris terakhir bab bisa jatuh sendirian di halaman setengah kosong);
  // - sisa ruang dibagi ke foto (maks. +60% tinggi) supaya dasar halaman tidak kosong.
  // Menetapkan b.y & b.pageStart.
  const flexH = b => b.type === 'row' ? b.ih : b.type === 'feat' ? b.mainH : 0;
  const SQUEEZE = 0.15;
  function paginate(blocks) {
    const pages = []; let cur = null, y = 0;
    blocks.forEach((b, i) => {
      // judul bab tidak boleh yatim di dasar halaman: ikut pindah bersama blok pertamanya
      const nxt = b.type === 'chapter' ? blocks[i + 1] : null;
      const need = nxt ? b.h + BLOCK_GAP + nxt.h : b.h;
      const room = cur ? SQUEEZE * (cur.reduce((a, x) => a + flexH(x), 0) + flexH(b) + (nxt ? flexH(nxt) : 0)) : 0;
      if (!cur || b.newPage || y + need - FLOOR > room) { cur = []; pages.push(cur); y = PAGE_TOP; }
      cur.push(b); y += b.h + BLOCK_GAP;
    });
    pages.forEach(list => {
      const used = list.reduce((a, b) => a + b.h, 0) + BLOCK_GAP * (list.length - 1);
      const flex = list.filter(flexH), total = flex.reduce((a, b) => a + flexH(b), 0);
      const slack = FLOOR - PAGE_TOP - used;
      if (slack < 0) flex.forEach(b => grow(b, slack * flexH(b) / total));          // padatkan
      else if (slack > 2 && flex.length) flex.forEach(b => grow(b, slack / flex.length));
      let yy = PAGE_TOP;
      list.forEach((b, k) => { b.pageStart = k === 0; b.y = yy; yy += b.h + BLOCK_GAP; });
    });
  }
  function grow(b, extra) {
    if (b.type === 'row') {
      const add = Math.min(extra, b.ih * 0.6);
      b.ih += add; b.h += add; b.items.forEach(i => { i.s.h = b.ih; });
    } else {
      const add = Math.min(extra, b.mainH * 0.6), n = b.details.length;
      b.mainH += add; b.h += add; b.main.h = b.mainH;
      b.details.forEach(s => { s.h = (b.mainH - GAP * (n - 1)) / n; });
    }
  }
  const blockSlots = b => b.type === 'row' ? b.items.map(i => i.s) : b.main ? [b.main, ...b.details] : [];

  /* ── penyusun PDF ── */
  function build({ projects, blocks, logos, mark, qr, hero }) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const W = 210, H = 297, M = 18;
    const now = new Date(), stamp = MONTHS[now.getMonth()] + ' ' + now.getFullYear();
    let pageNo = 1;

    const fill = rgb => doc.setFillColor(...rgb);
    const color = rgb => doc.setTextColor(...rgb);
    const font = (size, style = 'normal') => { doc.setFont('helvetica', style); doc.setFontSize(size); };
    const lines = (t, w) => doc.splitTextToSize(clean(t), w);
    const lh = size => size * 0.3528 * 1.35; // pt → mm × line-height
    function para(t, x, y, w, size, rgb = C.ink, style = 'normal', max = 0) {
      font(size, style); color(rgb);
      let ls = lines(t, w);
      if (max && ls.length > max) { ls = ls.slice(0, max); ls[max - 1] = ls[max - 1].replace(/\s+\S*$/, '') + '…'; }
      doc.text(ls, x, y, { baseline: 'top', lineHeightFactor: 1.35 });
      return y + ls.length * lh(size);
    }
    function kicker(t, x, y, rgb = C.accent) { font(8, 'bold'); color(rgb); doc.text(clean(t).toUpperCase(), x, y, { baseline: 'top', charSpace: 0.6 }); }
    function newPage(section) {
      doc.addPage(); pageNo++;
      fill(C.white); doc.rect(0, 0, W, H, 'F');
      font(8); color(C.muted);
      doc.text(PROFILE.name.toUpperCase() + '  ·  COMPANY PROFILE', M, 12, { baseline: 'top', charSpace: 0.4 });
      doc.text(clean(section).toUpperCase(), W - M, 12, { baseline: 'top', align: 'right', charSpace: 0.4 });
      doc.setDrawColor(...C.line); doc.setLineWidth(0.2); doc.line(M, 18, W - M, 18);
      doc.text('lacosindonesia.com', M, H - 12, { baseline: 'bottom' });
      doc.text(String(pageNo).padStart(2, '0'), W - M, H - 12, { baseline: 'bottom', align: 'right' });
      return 30;
    }

    /* 1. sampul */
    fill(C.ink); doc.rect(0, 0, W, H, 'F');
    if (mark) doc.addImage(mark.data, 'PNG', M, M, 14, 14 * mark.h / mark.w, undefined, 'FAST');
    font(9, 'bold'); color(C.white); doc.text(PROFILE.name.toUpperCase(), M + 20, M + 7, { baseline: 'middle', charSpace: 0.8 });
    if (hero) {
      doc.addImage(hero, 'JPEG', 0, 150, W, W / (210 / 147), undefined, 'FAST');
      fill(C.accent); doc.rect(0, 150, W, 2.2, 'F');
    }
    fill(C.accent); doc.rect(M, 62, 18, 1.6, 'F');
    font(46, 'bold'); color(C.white); doc.text(['Company', 'Profile'], M, 72, { baseline: 'top', lineHeightFactor: 1.05 });
    para(PROFILE.tagline, M, 112, 120, 12, [200, 200, 200]);
    font(9); color([160, 160, 160]); doc.text(stamp.toUpperCase(), M, 138, { baseline: 'top', charSpace: 0.6 });

    /* 2. tentang + angka */
    let y = newPage('Tentang');
    kicker('Tentang kami', M, y);
    y = para(PROFILE.aboutTitle, M, y + 8, 150, 24, C.ink, 'bold') + 8;
    PROFILE.about.forEach(t => { y = para(t, M, y, 140, 11, [60, 60, 60]) + 4; });
    const stats = [
      [String(projects.length), 'proyek terdokumentasi'],
      [String(logos.length), 'brand & instansi'],
      [String(PROFILE.services.length), 'lini layanan'],
    ].filter(s => s[0] !== '0');
    y += 10; doc.setDrawColor(...C.line); doc.line(M, y, W - M, y); y += 8;
    const sw = (W - 2 * M) / stats.length;
    stats.forEach(([n, l], i) => {
      font(26, 'bold'); color(C.ink); doc.text(clean(n), M + i * sw, y, { baseline: 'top' });
      font(9); color(C.muted); doc.text(lines(l, sw - 6), M + i * sw, y + 13, { baseline: 'top' });
    });
    y += 32;
    kicker('Jadwal & kerja sama', M, y);
    y = para(PROFILE.schedule, M, y + 7, 150, 16, C.ink, 'bold') + 2;
    para(PROFILE.scheduleNote, M, y, 140, 10, [60, 60, 60]);

    /* 3. layanan */
    y = newPage('Layanan');
    kicker('Layanan', M, y);
    y = para('Apa yang kami kerjakan.', M, y + 8, 150, 24, C.ink, 'bold') + 12;
    const colW = (W - 2 * M - 10) / 2;
    for (let i = 0; i < PROFILE.services.length; i += 2) {
      let rowEnd = y;
      PROFILE.services.slice(i, i + 2).forEach(([name, desc], j) => {
        const x = M + j * (colW + 10);
        doc.setDrawColor(...C.line); doc.line(x, y, x + colW, y);
        font(9, 'bold'); color(C.accent); doc.text(String(i + j + 1).padStart(2, '0'), x, y + 5, { baseline: 'top' });
        const yy = para(name, x, y + 11, colW, 14, C.ink, 'bold');
        rowEnd = Math.max(rowEnd, para(desc, x, yy + 1.5, colW, 10, [80, 80, 80]));
      });
      y = rowEnd + 9;
    }

    /* 4. klien */
    if (logos.length) {
      y = newPage('Klien');
      kicker('Dipercaya oleh', M, y);
      y = para('Brand & instansi yang pernah bekerja dengan kami.', M, y + 8, 150, 20, C.ink, 'bold') + 12;
      const cols = 4, gap = 4, cw = (W - 2 * M - gap * (cols - 1)) / cols, ch = 34;
      logos.forEach((l, i) => {
        const col = i % cols;
        if (i && !col) y += ch + gap;
        if (y + ch > H - 22) y = newPage('Klien');
        const x = M + col * (cw + gap);
        fill(C.grey); doc.roundedRect(x, y, cw, ch, 2, 2, 'F');
        if (l.img) {
          const bw = cw - 12, bh = ch - 17, s = Math.min(bw / l.img.w, bh / l.img.h);
          const w = l.img.w * s, h = l.img.h * s;
          doc.addImage(l.img.data, 'PNG', x + (cw - w) / 2, y + 5 + (bh - h) / 2, w, h, undefined, 'FAST');
        }
        font(7.5); color([90, 90, 90]);
        const nm = lines(l.nama, cw - 6).slice(0, l.img ? 1 : 3);
        doc.text(nm, x + cw / 2, l.img ? y + ch - 5 : y + ch / 2 - (nm.length - 1) * 1.6, { align: 'center', baseline: l.img ? 'bottom' : 'middle', lineHeightFactor: 1.2 });
      });
    }

    /* 5. portofolio — lihat planPortfolio() */
    const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
    const brandLogo = p => {
      for (const slug of p.brand_slugs || []) {
        const l = logos.find(l => l.img && (same(l.portfolio_slug, slug) || l.id === slug));
        if (l) return l.img;
      }
      return null;
    };
    const photo = (s, x, yy) => {
      if (s.img) doc.addImage(s.img, 'JPEG', x, yy, s.w, s.h, undefined, 'FAST');
      else { fill(C.grey); doc.rect(x, yy, s.w, s.h, 'F'); }
    };
    // judul (+ logo klien di kanan bila proyek tertaut ke brand) lalu deskripsi
    function caption(p, x, yy, w, { title = 11, desc = 8.5, descLines = 2, logoH = 6 } = {}) {
      const lg = brandLogo(p); let tw = w;
      if (lg) {
        const r = lg.w / lg.h, lw = Math.min(logoH * r, w * 0.3);
        doc.addImage(lg.data, 'PNG', x + w - lw, yy, lw, lw / r, undefined, 'FAST');
        tw = w - lw - 4;
      }
      const y2 = para(p.judul, x, yy, tw, title, C.ink, 'bold', 2);
      if (p.deskripsi && descLines) para(p.deskripsi, x, y2 + 1, tw, desc, [100, 100, 100], 'normal', descLines);
    }
    blocks.forEach(b => {
      if (b.pageStart) newPage('Portofolio');
      y = b.y;
      if (b.type === 'chapter') {
        const no = String(b.no).padStart(2, '0');
        font(44, 'bold'); color(C.line); doc.text(no, W - M, y - 3, { baseline: 'top', align: 'right' });
        kicker((b.no === 1 ? 'Portofolio  ·  ' : '') + 'Bab ' + no, M, y);
        font(22, 'bold'); color(C.ink); doc.text(clean(b.name), M, y + 6, { baseline: 'top' });
        font(9); color(C.muted); doc.text(b.count + ' proyek', M, y + 18, { baseline: 'top' });
        fill(C.accent); doc.rect(M, y + 26, 18, 1.2, 'F');
      } else if (b.type === 'lead') {
        photo(b.main, M, y);
        let dx = M;
        b.details.forEach(s => { photo(s, dx, y + b.main.h + GAP); dx += s.w + GAP; });
        caption(b.p, M, y + b.main.h + GAP + LEAD.detH + 5, CW, { title: 15, desc: 9.5, descLines: 3, logoH: 10 });
      } else if (b.type === 'feat') {
        photo(b.main, M, y);
        let dy = y;
        b.details.forEach(s => { photo(s, M + b.main.w + GAP, dy); dy += s.h + GAP; });
        caption(b.p, M, y + b.main.h + 5, CW, { title: 12, desc: 9, descLines: 2, logoH: 8 });
      } else {
        let x = M;
        const cap = b.variant === 'trio' ? { title: 9.5, desc: 8, descLines: 1, logoH: 5 } : {};
        b.items.forEach(({ p, s }) => { photo(s, x, y); caption(p, x, y + b.ih + 4, s.w, cap); x += s.w + GAP; });
      }
    });

    /* 6. kontak */
    doc.addPage(); pageNo++;
    fill(C.ink); doc.rect(0, 0, W, H, 'F');
    kicker('Kontak', M, 40);
    font(34, 'bold'); color(C.white); doc.text(['Mari kerjakan', 'proyek Anda.'], M, 50, { baseline: 'top', lineHeightFactor: 1.1 });
    y = 92;
    PROFILE.contact.forEach(([label, value, href]) => {
      doc.setDrawColor(60, 60, 60); doc.line(M, y, W - M, y);
      font(8, 'bold'); color([150, 150, 150]); doc.text(label.toUpperCase(), M, y + 6, { baseline: 'top', charSpace: 0.5 });
      font(13); color(C.white); doc.text(value, M + 42, y + 5, { baseline: 'top' });
      if (href) doc.link(M + 42, y + 4, doc.getTextWidth(value), 7, { url: href });
      y += 16;
    });
    if (qr) {
      fill(C.white); doc.roundedRect(M, y + 14, 38, 38, 2, 2, 'F');
      doc.addImage(qr, 'PNG', M + 3, y + 17, 32, 32);
      doc.link(M, y + 14, 38, 38, { url: PROFILE.site });
      font(9); color([170, 170, 170]);
      doc.text(['Pindai untuk melihat', 'portofolio terbaru.'], M + 46, y + 28, { baseline: 'top', lineHeightFactor: 1.4 });
    }
    if (mark) doc.addImage(mark.data, 'PNG', W - M - 14, H - M - 14 * mark.h / mark.w, 14, 14 * mark.h / mark.w, undefined, 'FAST');
    font(8); color([120, 120, 120]); doc.text('Dibuat otomatis dari portofolio terbaru · ' + stamp, M, H - M, { baseline: 'bottom' });

    doc.setProperties({ title: PROFILE.name + ' — Company Profile', author: PROFILE.name, subject: PROFILE.tagline, creator: 'lacosindonesia.com' });
    const ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    doc.save('Company-Profile-LACOS-' + ym + '.pdf');
    return pageNo;
  }

  function qrDataUrl(text) {
    const div = document.createElement('div');
    new window.QRCode(div, { text, width: 256, height: 256, colorDark: '#121212', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.M });
    const c = div.querySelector('canvas');
    return c ? c.toDataURL('image/png') : null;
  }

  /* ── alur unduh ── */
  let busy = null;
  function download(onProgress = () => {}) {
    if (busy) return busy;
    return busy = (async () => {
      onProgress(0);
      const [pf, bl] = await Promise.all([
        fetch(LACOS.API + '/public/portfolio').then(r => { if (!r.ok) throw new Error('portfolio ' + r.status); return r.json(); }),
        fetch(LACOS.API + '/public/brand-logos').then(r => r.ok ? r.json() : []).catch(() => []),
        ensureLibs(),
      ]);
      // maks. 4 foto per proyek: utama + 3 detail di halaman sorotan
      const photosOf = p => (Array.isArray(p.foto_urls) && p.foto_urls.length ? p.foto_urls : [p.foto_url]).filter(u => u && !LACOS.isVideo(u)).slice(0, 4);
      const projects = (Array.isArray(pf) ? pf : [])
        .map(p => ({ judul: p.judul, kategori: p.kategori, deskripsi: p.deskripsi, brand_slugs: p.brand_slugs || [], photos: photosOf(p) }))
        .filter(p => p.photos.length).slice(0, MAX_PROJECTS);
      const logos = (Array.isArray(bl) ? bl : []).filter(l => l && l.nama).map(l => ({ id: l.id, nama: l.nama, url: l.url, portfolio_slug: l.portfolio_slug }));

      const blocks = planPortfolio(projects);
      const heroSlot = projects.length ? slot(projects[0].photos[0], 210, 147) : null; // sampul: foto proyek terbaru
      const slots = [...(heroSlot ? [heroSlot] : []), ...blocks.flatMap(blockSlots)];

      const total = slots.length + logos.length + 1; let done = 0;
      const tick = () => onProgress(Math.round(++done / total * 100));
      // ~8 px per mm (≈200 dpi), dibatasi 1400 px
      const [mark, , logoImgs] = await Promise.all([
        loadImage('/favicon.svg').then(img => containPng(img, 280, 296)).catch(() => null).finally(tick),
        pool(slots, 4, s => loadImage(s.url).then(img => { s.img = coverJpeg(img, s.w / s.h, Math.min(1400, Math.round(s.w * 8))); }), tick),
        pool(logos, 4, l => l.url ? loadImage(l.url).then(img => containPng(img)) : null, tick),
      ]);
      logos.forEach((l, i) => { l.img = logoImgs[i]; });

      let qr = null;
      try { qr = qrDataUrl(PROFILE.site); } catch { /* QR opsional */ }
      const pages = build({ projects, blocks, logos, mark, qr, hero: heroSlot && heroSlot.img });
      const missing = slots.filter(s => !s.img).length + logoImgs.filter(x => !x).length;
      LACOS.track('compro_download', { projects: projects.length, logos: logos.length, pages, missing_images: missing });
      return { pages, missing };
    })().finally(() => { busy = null; });
  }

  LACOS.compro = { download, PROFILE };

  /* ── tombol [data-compro] ── */
  document.addEventListener('click', async e => {
    const btn = e.target.closest && e.target.closest('[data-compro]');
    if (!btn) return;
    e.preventDefault();
    if (btn.disabled) return;
    const label = btn.querySelector('[data-compro-label]') || btn, orig = label.textContent;
    const fallback = btn.dataset.comproFallback && document.getElementById(btn.dataset.comproFallback);
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    label.textContent = 'Menyiapkan PDF…';
    try {
      await download(pct => { label.textContent = 'Menyiapkan PDF… ' + pct + '%'; });
      LACOS.toast('Company profile terunduh.');
      if (fallback) fallback.hidden = true;
    } catch (err) {
      console.error('[compro]', err);
      LACOS.toast('Gagal menyiapkan PDF. Coba lagi, atau minta lewat WhatsApp.', 'error', 5000);
      if (fallback) fallback.hidden = false;
    } finally {
      btn.disabled = false; btn.removeAttribute('aria-busy');
      label.textContent = orig;
    }
  });
})();
