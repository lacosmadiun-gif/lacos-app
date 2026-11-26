// Perekam computed style ERP — bukti "nol selisih" untuk markup yang dirender JS
// (tabel laporan, modal order, katalog produk), yang tidak tercakup
// css-regression.html.
//
//   PW=$(npm root -g)/playwright node frontend/tools/erp-style-dump.mjs rekam <out.json> - [kelompok,...]
//   node frontend/tools/erp-style-dump.mjs banding <sebelum.json> <sesudah.json> [pola-keadaan]
//
// Argumen ke-3 `rekam` tidak dipakai (isi `-`); kelompok di argumen ke-4. Lebar bawaan
// 1440 & 390 — ganti lewat LEBAR=1440,820,390. `pola-keadaan` (regex) membatasi
// perbandingan, mis. '-(1440|820)-' untuk membuktikan desktop & tablet tidak berubah
// sementara tampilan HP memang diubah.
//
// Alur: rekam (kode lama) → ubah → rekam (kode baru) → banding → selisih harus 0.
// Rekam DUA KALI pada kode yang sama dulu dan bandingkan: harus 0, kalau tidak
// berarti perekamnya sendiri tidak deterministik dan hasilnya tak bisa dipercaya.
//
// Yang direkam: SELURUH properti getComputedStyle + kotak (x,y,w,h) tiap elemen di
// bawah akar tiap keadaan, di 1440 & 390 px, tema gelap & terang. Gaya identik
// disimpan sekali (tabel `gaya`), supaya berkasnya tidak ratusan MB.
//
// Kelompok: cangkang (Dashboard, HR, topbar, sidebar, tab bawah, menu HP),
// laporan (P&L, P&L per order, arus kas, neraca + modal rincian),
// produk (grid, list, modal detail), order (modal draft, negosiasi, berjalan, berjalan + HPP,
// baris item diedit, finalisasi, selesai), penjualan (halaman daftar, filter "Pilih Tanggal"),
// timeline (kanban, kalender, kartu order mode Timeline, sheet Selesaikan),
// hr (tiap tab HR & Absensi), closing (Closing Harian hari ini), halaman (keadaan awal
// Keuangan, Pengadaan, Alat, Pelanggan, Bahan, Supplier, Produk, Kalkulator, Katalog, Leads,
// Pengaturan, Pengguna, Template).
//
// Kunci elemen = jalur dari leluhur ber-id terdekat (`div#mo-ord-rail>div:3>…`), bukan dari
// <body>: menyisipkan elemen di tempat lain (overlay baru, skrip modul) tidak menggeser kunci
// elemen yang tidak berubah.
// Data dari fixture erp-harness.mjs, jam dikunci — dua rekaman pada kode yang sama identik.
import fs from 'node:fs';
import { launch, open, go, id, FINANCE } from './erp-harness.mjs';

const [mode, a, b, kelompokArg] = process.argv.slice(2);
const polaKeadaan = mode === 'banding' && kelompokArg ? new RegExp(kelompokArg) : null;

if (mode === 'banding') {
  const A = JSON.parse(fs.readFileSync(a, 'utf8')), B = JSON.parse(fs.readFileSync(b, 'utf8'));
  let selisih = 0, hilang = 0, dibanding = 0;
  const contoh = [];
  for (const st of Object.keys(A.keadaan)) {
    if (polaKeadaan && !polaKeadaan.test(st)) continue;
    const ea = A.keadaan[st], eb = B.keadaan[st];
    if (!eb) { console.log(`KEADAAN HILANG: ${st}`); hilang++; continue; }
    for (const [k, [ga, ra]] of Object.entries(ea)) {
      if (!eb[k]) { hilang++; if (contoh.length < 40) contoh.push(`${st} HILANG ${k.split('>').slice(-3).join('>')}`); continue; }
      dibanding++;
      const [gb, rb] = eb[k];
      if (ra !== rb) { selisih++; if (contoh.length < 40) contoh.push(`${st} ${k.split('>').slice(-3).join('>')} kotak: ${ra} -> ${rb}`); }
      const pa = A.gaya[ga], pb = B.gaya[gb];
      if (JSON.stringify(pa) === JSON.stringify(pb)) continue;
      for (const prop of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
        if (pa[prop] !== pb[prop]) { selisih++; if (contoh.length < 40) contoh.push(`${st} ${k.split('>').slice(-3).join('>')} ${prop}: ${pa[prop]} -> ${pb[prop]}`); }
      }
    }
    const tambahan = Object.keys(eb).filter(k => !ea[k]);
    if (tambahan.length) {
      hilang += tambahan.length;
      contoh.push(`${st}: ${tambahan.length} elemen baru (${tambahan.slice(0, 3).map(k => k.split('>').slice(-3).join('>')).join(' · ')})`);
    }
  }
  if (polaKeadaan) for (const st of Object.keys(B.keadaan)) {
    if (polaKeadaan.test(st) && !A.keadaan[st]) { hilang++; contoh.push(`KEADAAN BARU: ${st}`); }
  }
  console.log(contoh.join('\n'));
  console.log(`\n${dibanding} elemen dibandingkan, ${selisih} selisih, ${hilang} hilang/baru`);
  process.exitCode = selisih || hilang ? 1 : 0;
} else if (mode === 'rekam' && a) {
  const kelompok = new Set((kelompokArg || 'laporan,produk,order,penjualan,timeline').split(','));
  const browser = await launch();
  const errors = [];
  const gaya = [], indeksGaya = new Map(), keadaan = {};
  const settle = page => page.waitForTimeout(700);

  async function rekam(page, nama, akar) {
    const { daftar } = await page.evaluate(akar => {
      const out = [];
      const kunci = el => {
        const parts = [];
        for (let e = el; e && e !== document.body; e = e.parentElement) {
          if (e.id) { parts.unshift(`${e.tagName.toLowerCase()}#${e.id}`); break; }
          parts.unshift(`${e.tagName.toLowerCase()}:${[...e.parentElement.children].indexOf(e)}`);
        }
        return parts.join('>');
      };
      const terpakai = new Map();
      for (const sel of akar) {
        for (const root of document.querySelectorAll(sel)) {
          for (const el of [root, ...root.querySelectorAll('*')]) {
            if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
            // Isi grafik ApexCharts digambar pustakanya dengan id acak per render — bukan CSS kita,
            // dan membuat dua rekaman kode yang sama berbeda. Wadah grafiknya tetap direkam.
            if (el.parentElement?.closest('[id^="apexcharts"]') || /^apexcharts/.test(el.id)) continue;
            const cs = getComputedStyle(el), g = {};
            for (let i = 0; i < cs.length; i++) g[cs[i]] = cs.getPropertyValue(cs[i]);
            const r = el.getBoundingClientRect();
            // id ganda (tidak seharusnya ada) → kunci diberi nomor supaya tidak saling menimpa
            let k = kunci(el);
            const ke = terpakai.get(k) || 0;
            terpakai.set(k, ke + 1);
            if (ke) k += `~${ke}`;
            out.push([k, JSON.stringify(g), [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10).join(',')]);
          }
        }
      }
      return { daftar: out };
    }, akar);
    const isi = {};
    for (const [k, g, r] of daftar) {
      let gi = indeksGaya.get(g);
      if (gi === undefined) { gi = gaya.length; gaya.push(JSON.parse(g)); indeksGaya.set(g, gi); }
      isi[k] = [gi, r];
    }
    keadaan[nama] = isi;
  }
  const tutupModal = page => page.evaluate(() => document.querySelectorAll('.overlay.on').forEach(o => typeof cModal === 'function' ? cModal(o.id) : o.classList.remove('on')));

  const lebar = (process.env.LEBAR || '1440,390').split(',').map(Number).filter(Boolean);
  for (const width of lebar) for (const theme of ['dark', 'light']) {
    const tag = `${width}-${theme}`;
    const { ctx, page } = await open(browser, errors, { width, theme, label: `rekam-${tag}` });
    if (kelompok.has('laporan')) {
      await go(page, 'keuangan', 1200);
      await page.evaluate(() => switchKeuTab('laporan')); await settle(page);
      for (const t of ['pl', 'pl-orders', 'cashflow', 'neraca']) {
        await page.evaluate(t => switchLaporanTab(t), t); await page.waitForTimeout(1300);
        await rekam(page, `laporan-${t}-${tag}`, ['#page-keuangan']);
      }
      await page.evaluate(() => switchLaporanTab('pl')); await page.waitForTimeout(1300);
      await page.evaluate(() => typeof openPLDetail === 'function' && openPLDetail()); await page.waitForTimeout(1000);
      await rekam(page, `laporan-pl-rinci-${tag}`, ['.overlay.on']);
      await tutupModal(page); await settle(page);
      await page.evaluate(() => switchLaporanTab('pl-orders')); await page.waitForTimeout(1300);
      await page.evaluate(i => typeof openOrderPLDetail === 'function' && openOrderPLDetail(i), id(901)); await page.waitForTimeout(1000);
      await rekam(page, `laporan-order-rinci-${tag}`, ['.overlay.on']);
      await tutupModal(page); await settle(page);
    }
    if (kelompok.has('produk')) {
      await go(page, 'produk', 1200);
      for (const v of ['grid', 'list']) {
        await page.evaluate(v => typeof setProdView === 'function' && setProdView(v), v); await settle(page);
        await rekam(page, `produk-${v}-${tag}`, ['#page-produk']);
      }
      await page.evaluate(i => openProdDetail(i), (FINANCE['/products'] || [])[0]?.id); await page.waitForTimeout(1000);
      await rekam(page, `produk-rinci-${tag}`, ['.overlay.on']);
      // panel bahan dibuka (state display/transform yang di-toggle JS)
      await page.evaluate(() => typeof toggleProdBahan === 'function' && toggleProdBahan()); await settle(page);
      await rekam(page, `produk-rinci-bahan-${tag}`, ['.overlay.on']);
      await page.evaluate(() => typeof _startProdEdit === 'function' && _startProdEdit()); await page.waitForTimeout(800);
      await rekam(page, `produk-edit-${tag}`, ['.overlay.on']);
      await tutupModal(page); await settle(page);
      // modal bahan baku yang dirender products.js
      const mat = (FINANCE['/materials'] || [])[0] || {};
      for (const [nama, fn] of [['opname', 'showStokOpname'], ['mutasi', 'showStokMutasi'], ['riwayat', 'showMatHistory']]) {
        await page.evaluate(([fn, m]) => {
          if (typeof window[fn] !== 'function') return;
          if (fn === 'showStokOpname') window[fn](m.id, m.nama, 12, 3, m.satuan || 'lembar');
          else window[fn](m.id, m.nama);
        }, [fn, mat]);
        await page.waitForTimeout(900);
        await rekam(page, `bahan-${nama}-${tag}`, ['.overlay.on']);
        await tutupModal(page); await settle(page);
      }
    }
    if (kelompok.has('order')) {
      await go(page, 'penjualan', 1200);
      for (const [n, nama] of [[904, 'draft'], [905, 'negosiasi'], [901, 'berjalan'], [908, 'finalisasi'], [902, 'selesai']]) {
        await page.evaluate(i => openOrd(i), id(n)); await page.waitForTimeout(1000);
        await rekam(page, `order-${nama}-${tag}`, ['#mo-ord']);
        if (n === 901) {
          // baris item terlebar: berdimensi + kolom HPP, lalu baris yang sedang diedit
          await page.evaluate(() => toggleFinanceInfo()); await settle(page);
          await rekam(page, `order-berjalan-hpp-${tag}`, ['#mo-ord']);
          await page.evaluate(() => toggleFinanceInfo()); await settle(page);
          await page.evaluate(i => startEditOrdItem(i), id(1901)); await settle(page);
          await rekam(page, `order-berjalan-edit-${tag}`, ['#mo-ord']);
          await page.evaluate(() => cancelEditOrdItem()); await settle(page);
        }
        await tutupModal(page); await settle(page);
      }
    }
    if (kelompok.has('cangkang')) {
      // Cangkang aplikasi (rombak tampilan HP 2026-11): Dashboard, HR, topbar, sidebar, tab bawah, menu
      await go(page, 'dash', 1500);
      await rekam(page, `cangkang-dash-${tag}`, ['#page-dash', '.topbar', '.sidebar', '#bottom-nav', '#more-menu']);
      await go(page, 'hr', 1500);
      await rekam(page, `cangkang-hr-${tag}`, ['#page-hr']);
    }
    if (kelompok.has('hr')) {
      // HR & Absensi per tab (rombak tampilan HP 2026-11, tahap 2d)
      await go(page, 'hr', 1500);
      for (const t of ['employees', 'payroll', 'gajimanual', 'leaves', 'overtime', 'loans']) {
        await page.evaluate(t => switchHrTab(t), t); await page.waitForTimeout(1000);
        await rekam(page, `hr-${t}-${tag}`, ['#page-hr']);
      }
      await go(page, 'absensi', 1500);
      for (const t of ['daily', 'monthly', 'logs', 'selfie', 'mapping', 'devices', 'me']) {
        await page.evaluate(t => switchAttendanceTab(t, document.querySelector(`#att-tabs [data-tab="${t}"]`)), t); await page.waitForTimeout(1000);
        await rekam(page, `absensi-${t}-${tag}`, ['#page-absensi']);
      }
    }
    if (kelompok.has('closing')) {
      // Closing Harian (rombak tampilan HP 2026-11, tahap 2e): hari ini belum closing, rekap terbuka
      await go(page, 'closing', 1800);
      await rekam(page, `closing-hari-ini-${tag}`, ['#page-closing']);
    }
    if (kelompok.has('halaman')) {
      // Halaman sisanya (rombak tampilan HP 2026-11, tahap 3): keadaan awal tiap halaman
      for (const pg of ['keuangan', 'pengadaan', 'tools', 'pelanggan', 'database', 'supplier', 'produk', 'calc', 'katalog', 'leads', 'settings', 'user-manager', 'template']) {
        await go(page, pg, 1500);
        await rekam(page, `halaman-${pg}-${tag}`, [`#page-${pg}`]);
      }
    }
    if (kelompok.has('penjualan')) {
      const chip = label => page.evaluate(l => [...document.querySelectorAll('#ord-period-chips .ord-fchip')].find(b => b.textContent.trim() === l)?.click(), label);
      await go(page, 'penjualan', 1500);
      await rekam(page, `penjualan-daftar-${tag}`, ['#page-penjualan']);
      await chip('Pilih Tanggal'); await settle(page);
      await rekam(page, `penjualan-tanggal-${tag}`, ['#page-penjualan']);
      await chip('Bulan Ini'); await page.waitForTimeout(1000);
    }
    if (kelompok.has('timeline')) {
      await go(page, 'timeline', 1500);
      await rekam(page, `timeline-kanban-${tag}`, ['#page-timeline']);
      await page.evaluate(() => setTlView('calendar')); await page.waitForTimeout(900);
      await rekam(page, `timeline-kalender-${tag}`, ['#page-timeline']);
      await page.evaluate(() => setTlView('kanban')); await settle(page);
      for (const [n, nama] of [[901, 'desain'], [908, 'finalisasi']]) {
        await page.evaluate(i => openOrdFromTimeline(i), id(n)); await page.waitForTimeout(1000);
        await rekam(page, `timeline-kartu-${nama}-${tag}`, ['#mo-ord']);
        await tutupModal(page); await settle(page);
      }
      await page.evaluate(i => bukaFinalisasi(i), id(908)); await page.waitForTimeout(900);
      await rekam(page, `timeline-selesaikan-${tag}`, ['#mo-finalisasi']);
      await tutupModal(page); await settle(page);
    }
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(a, JSON.stringify({ gaya, keadaan }));
  const n = Object.values(keadaan).reduce((s, k) => s + Object.keys(k).length, 0);
  console.log(`${Object.keys(keadaan).length} keadaan, ${n} elemen, ${gaya.length} gaya unik → ${a}`);
  if (errors.length) { console.log(`ERROR:\n${errors.join('\n')}`); process.exitCode = 1; }
} else {
  console.log('pakai: rekam <out.json> - [laporan,produk,order,penjualan,timeline]  |  banding <a.json> <b.json> [pola-keadaan]');
  process.exitCode = 2;
}
