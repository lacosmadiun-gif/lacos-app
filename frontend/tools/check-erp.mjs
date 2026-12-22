// Uji asap UI ERP dengan SELURUH https://api.lacosindonesia.com/** dicegat fixture —
// tidak ada request ke API produksi, tidak ada data nyata yang berubah.
//
//   PW=$(npm root -g)/playwright node frontend/tools/check-erp.mjs [folder-screenshot]
//
// Memeriksa: login, 19 halaman di 390 & 1440 px dua tema (tanpa error, tanpa
// scroll samping), order + penjaga nomor WA saat konfirmasi, laporan keuangan
// (P&L, P&L per order, arus kas, neraca), katalog produk, gerbang izin HR, dan bell
// notifikasi (desainer: klik membuka order, tandai semua, logout membersihkan), dan
// nota retail sebagai PNG (unduh/salin di laptop, lembar bagikan di HP), refund &
// konfirmasi hapus pembayaran, pembayaran tunai (uang diterima → kembalian), tutup buku (tanggal default, Buka Kembali = Admin), serta
// gaji per orang di HR (akun gaji hanya untuk izin payroll, penerima dipilih per karyawan, tab
// HR Gaji Manual + Tautkan/pecah), payroll bulanan dibayar tgl 25 (rentang gaji vs absensi,
// payroll basi), panduan agent Python, serta ekspor Excel buku besar / Mutasi Kas, Komparasi
// laba rugi per akun, dan sisi saldo (Prive, Saldo Akun dari saldo akhir), serta Closing Harian
// (selisih langsung, 409 tanpa kehilangan ketikan, tanggal lalu baca-saja, tautan & bell, izin), serta
// Finalisasi satu langkah (sheet Selesaikan, penanda Telat/Diam + filter, satu aturan telat di
// Dashboard/Penjualan, kerugian material dari Kas Keluar), serta tampilan HP layar harian (sheet
// filter Penjualan, modal order selebar layar dengan bilah aksi, tab kolom Timeline, input 16px), serta
// izin data penjualan (§17: Desainer/Produksi/Marketing tanpa uang order, order dibuka baca-saja).
// Keluar dengan kode 1 kalau ada FAIL atau error console di luar ALLOWED_ERRORS
// (erp-harness.mjs). Kerangka, fixture, dan aturan jaringan ada di erp-harness.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { launch, open as openWith, go, overflowX, text, id, PAGES, USERS, FINANCE } from './erp-harness.mjs';
import { liburNasional } from '../../worker/modules/libur-nasional.js';
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const browser = await launch();
const errors = [], checks = [];
const check = (name, cond, detail = '') => checks.push(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && detail ? ` — ${detail}` : ''}`);
const shot = (page, name, opts = {}) => OUT ? page.screenshot({ path: path.join(OUT, name), ...opts }) : null;
const open = opts => openWith(browser, errors, opts);

// 1. Login
{
  const { ctx, page, bodies } = await open({ loggedIn: false, label: 'login' });
  check('tanpa sesi → halaman login', await page.locator('#login-page').isVisible());
  await page.fill('#l-email', 'admin@lacos.test');
  await page.fill('#l-pass', 'rahasia');
  await page.click('#l-btn');
  await page.waitForSelector('#app-loader.hide', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(500);
  const login = bodies.find(b => b.p === '/auth/login');
  check('login mengirim email & sandi', login?.body?.email === 'admin@lacos.test' && login?.body?.password === 'rahasia');
  check('setelah login → halaman login tertutup', !(await page.locator('#login-page').isVisible()));
  await ctx.close();
}

// 2. Semua halaman di 1440 & 390, dua tema
for (const width of [1440, 390]) for (const theme of ['dark', 'light']) {
  const { ctx, page } = await open({ width, theme });
  check(`[${width}/${theme}] tema terpasang`, (await page.evaluate(() => document.body.classList.contains('light'))) === (theme === 'light'));
  for (const name of PAGES) {
    await go(page, name);
    const on = await page.locator(`#page-${name}`).evaluate(el => el.classList.contains('on')).catch(() => false);
    const ox = await overflowX(page);
    check(`[${width}/${theme}] ${name}: tampil, tanpa scroll samping`, on && ox <= 0, `on=${on} lebih ${ox}px`);
    if (theme === 'dark' || name === 'dash') await shot(page, `${name}-${width}-${theme}.png`);
  }
  await ctx.close();
}

// 2b. Rombak HP tahap 1 — cangkang (pemilik 26 Nov 2026, beranda-hp.js): tab bawah per peran tanpa
// "Lainnya", Beranda = sapaan + aksi + grid 7 modul + "Semua" (sheet seluruh modul yang diizinkan).
// Tablet/desktop tidak berubah (kartu Beranda & tab bawah tersembunyi; bukti piksel: erp-style-dump cangkang).
{
  const tabsOf = page => page.locator('#bottom-nav .bnav-item').allTextContents().then(a => a.map(t => t.replace(/\s+/g, ' ').trim()));
  const gridOf = page => page.locator('.page.on .mhub-item').allTextContents().then(a => a.map(t => t.replace(/\s+/g, ' ').trim()));
  {
    const { ctx, page, log } = await open({ width: 390, touch: true, label: 'hp-cangkang-admin' });
    check('[HP admin] mulai di Beranda (Dashboard) — tab Beranda aktif',
      await page.locator('#page-dash.on').count() === 1 && (await text(page, '#bottom-nav .bnav-item.on')) === 'Beranda');
    check('[HP admin] tab bawah: Beranda · Penjualan · Timeline · Keuangan, tanpa "Lainnya"',
      JSON.stringify(await tabsOf(page)) === JSON.stringify(['Beranda', 'Penjualan', 'Timeline', 'Keuangan']), JSON.stringify(await tabsOf(page)));
    const hero = await text(page, '#m-hub-dash .mhub-hero');
    check('[HP admin] kartu sapaan: "Selamat pagi, Admin" + tanggal WIB + Buat Order', hero.includes('Selamat pagi, Admin') && hero.includes('Kamis, 8 Oktober 2026') && hero.includes('Buat Order'), hero);
    check('[HP admin] grid 7 modul + Semua sesuai prototipe',
      JSON.stringify(await gridOf(page)) === JSON.stringify(['Penjualan', 'Timeline', 'Keuangan', 'Closing Harian', 'Pengadaan', 'Bahan', 'HR & Payroll', 'Semua']), JSON.stringify(await gridOf(page)));
    check('[HP admin] judul "Dashboard" + tanggal tidak diulang di bawah kartu', !(await page.locator('#page-dash > .ph').isVisible()));
    const ikon = await page.locator('#m-hub-dash .mhub-item').first().boundingBox();
    check('[HP admin] ikon grid ≥ 54 px, tanpa scroll samping', ikon && ikon.height >= 54 && (await overflowX(page)) <= 0, JSON.stringify(ikon));
    // Tahap 2b: "Perlu perhatian" dari ORDERS (jam dikunci 8 Okt 10.00 WIB): 0052 tenggat 7 Okt & 0054
    // 8 Okt 09.00 telat, 0055 hari ini tanpa jam, 0053 10 Okt; draft 0050 (7 Okt) tidak ikut
    const sec = await page.locator('#m-hub-dash .mhub-sec').evaluate(el => ({
      judul: el.querySelector('.mhub-sec-title')?.textContent, sub: el.querySelector('.mhub-sec-sub')?.textContent,
      baris: [...el.querySelectorAll('.hrow')].map(b => [b.querySelector('.hrow-sub')?.textContent.split(' · ')[0], b.querySelector('.hrow-tag')?.textContent, b.querySelector('.hrow-tag')?.className.includes('--bad')]),
      uang: el.querySelectorAll('.hrow-amt').length,
    })).catch(e => ({ err: String(e) }));
    check('[HP 2b] admin: "Perlu perhatian" — 2 telat · 2 jatuh tempo ≤ 2 hari', sec.judul === 'Perlu perhatian' && sec.sub === '2 telat · 2 jatuh tempo ≤ 2 hari', JSON.stringify(sec));
    check('[HP 2b] admin: urutan telat dulu (merah), lalu Hari ini / tanggal; draft tidak ikut',
      JSON.stringify(sec.baris) === JSON.stringify([['LCS-2610-0052', 'Telat · 7 Okt', true], ['LCS-2610-0054', 'Telat · 8 Okt', true], ['LCS-2610-0055', 'Hari ini', false], ['LCS-2610-0053', '10 Okt', false]]), JSON.stringify(sec.baris));
    check('[HP 2b] admin: nominal order tampil (izin uang)', sec.uang === 4, JSON.stringify(sec));
    const lbl = await page.locator('#dash-blocks .clbl').first().evaluate(el => getComputedStyle(el).textTransform).catch(() => 'tidak ada');
    check('[HP 2b] label KPI Dashboard tanpa huruf kapital semua', lbl === 'none', lbl);
    const pipe = await page.evaluate(() => ({ daftar: document.querySelectorAll('#d-pipeline .ps').length, daftarTampil: !!document.getElementById('d-pipeline')?.offsetHeight, grafikTampil: !!document.getElementById('d-pipeline-chart-wrap')?.offsetHeight }));
    check('[HP 2b] Order Pipeline = daftar status di HP (bukan grafik bertumpuk)', pipe.daftar >= 10 && pipe.daftarTampil && !pipe.grafikTampil, JSON.stringify(pipe));
    await shot(page, 'hp-beranda-admin.png');
    await shot(page, 'hp-beranda-admin-penuh.png', { fullPage: true });
    await page.locator('#m-hub-dash [data-buka-semua]').click(); await page.waitForTimeout(400);
    const semua = await text(page, '#more-menu');
    check('[HP admin] "Semua" membuka sheet berkelompok (Penjualan, Produksi & Stok, Keuangan, SDM, Lainnya), tanpa Dashboard',
      await page.locator('#more-menu.open').count() === 1 && ['Semua menu', 'PENJUALAN', 'PRODUKSI & STOK', 'KEUANGAN', 'SDM', 'LAINNYA', 'Supplier', 'Stok Opname', 'Pengguna'].every(t => semua.toUpperCase().includes(t.toUpperCase())) && !semua.includes('Dashboard'), semua.slice(0, 200));
    await shot(page, 'hp-semua-admin.png');
    await page.locator('#more-menu [data-modul="supplier"]').click(); await page.waitForTimeout(700);
    check('[HP admin] modul dari "Semua" → halamannya, sheet tertutup', await page.locator('#page-supplier.on').count() === 1 && await page.locator('#more-menu.open').count() === 0);
    await page.locator('#bottom-nav .bnav-item', { hasText: 'Beranda' }).click(); await page.waitForTimeout(800);
    await page.locator('#m-hub-dash [data-modul="closing"]').click(); await page.waitForTimeout(900);
    check('[HP admin] grid Closing Harian → halaman Closing', await page.locator('#page-closing.on').count() === 1);
    await page.locator('#bottom-nav .bnav-item', { hasText: 'Keuangan' }).click(); await page.waitForTimeout(900);
    check('[HP admin] tab Keuangan → halaman Keuangan, tab menyala', await page.locator('#page-keuangan.on').count() === 1 && (await text(page, '#bottom-nav .bnav-item.on')) === 'Keuangan');
    await page.locator('#bottom-nav .bnav-item', { hasText: 'Beranda' }).click(); await page.waitForTimeout(800);
    log.length = 0;
    await page.locator('#m-hub-dash .mhub-cta').click(); await page.waitForTimeout(1500);
    check('[HP admin] Buat Order → Penjualan + order baru', await page.locator('#page-penjualan.on').count() === 1 && log.some(l => l === 'POST /orders'), log.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ width: 390, touch: true, user: USERS.staf, label: 'hp-cangkang-staf' });
    check('[HP produksi] tab bawah: Beranda · Absen · Timeline', JSON.stringify(await tabsOf(page)) === JSON.stringify(['Beranda', 'Absen', 'Timeline']), JSON.stringify(await tabsOf(page)));
    const secStaf = await page.locator('#m-hub-dash .mhub-sec').evaluate(el => ({ baris: el.querySelectorAll('.hrow').length, uang: el.querySelectorAll('.hrow-amt').length, teks: el.textContent }))
      .catch(e => ({ err: String(e) }));
    check('[HP 2b] produksi: "Perlu perhatian" tanpa nominal (izin uang order)', secStaf.baris === 4 && secStaf.uang === 0 && !/Rp/.test(secStaf.teks), JSON.stringify(secStaf).slice(0, 300));
    await shot(page, 'hp-beranda-produksi-penuh.png', { fullPage: true });
    await page.locator('#m-hub-dash .mhub-arrow').click(); await page.waitForTimeout(900);
    check('[HP 2b] produksi: panah "Perlu perhatian" → Timeline', await page.locator('#page-timeline.on').count() === 1);
    await page.locator('#bottom-nav .bnav-item', { hasText: 'Beranda' }).click(); await page.waitForTimeout(800);
    check('[HP produksi] aksi utama "Absen Hari Ini", grid Absen/Timeline/Cuti & Izin/Lembur/Slip Gaji',
      (await text(page, '#m-hub-dash .mhub-cta')) === 'Absen Hari Ini' && JSON.stringify(await gridOf(page)) === JSON.stringify(['Absen', 'Timeline', 'Cuti & Izin', 'Lembur', 'Slip Gaji', 'Semua']), JSON.stringify(await gridOf(page)));
    await page.locator('#m-hub-dash [data-modul="cuti"]').click(); await page.waitForTimeout(1500);
    check('[HP produksi] grid Cuti & Izin → HR tab Cuti & Izin', await page.locator('#page-hr.on').count() === 1 && (await page.evaluate(() => _hrActiveTab)) === 'leaves' && (await text(page, '#hr-tabs .ord-tab.on')).startsWith('Cuti & Izin'));
    check('[HP produksi] tab Absen menyala di halaman HR', (await text(page, '#bottom-nav .bnav-item.on')) === 'Absen');
    await shot(page, 'hp-beranda-produksi-hr.png');
    await ctx.close();
  }
  {
    // Desainer tanpa izin Dashboard: Beranda = #page-beranda (bukan halaman kosong)
    const { ctx, page } = await open({ width: 390, touch: true, user: USERS.desainer, label: 'hp-cangkang-desainer' });
    check('[HP desainer] mulai di #page-beranda: sapaan + grid', await page.locator('#page-beranda.on').count() === 1 && (await text(page, '#page-beranda')).includes('Selamat pagi, Dara') && (await gridOf(page)).includes('Timeline'));
    check('[HP desainer] tab Beranda menunjuk #page-beranda', (await page.locator('#bottom-nav [data-beranda]').getAttribute('onclick')) === "go('beranda')");
    await shot(page, 'hp-beranda-desainer.png');
    await ctx.close();
  }
  {
    // Tahap 2b: baris "Perlu perhatian" membuka detail order; panah → Penjualan (CS), tema terang
    const { ctx, page } = await open({ width: 390, touch: true, theme: 'light', user: USERS.cs, label: 'hp-2b-cs' });
    await shot(page, 'hp-beranda-cs-terang-penuh.png', { fullPage: true });
    await page.locator('#m-hub-dash .mhub-sec .hrow').first().click(); await page.waitForTimeout(1200);
    check('[HP 2b] CS: ketuk baris → detail order terbuka', await page.locator('#mo-ord.on').count() === 1 && (await text(page, '#mo-ord')).includes('LCS-2610-0052'), (await text(page, '#mo-ord')).slice(0, 120));
    await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(400);
    await page.locator('#m-hub-dash .mhub-arrow').click(); await page.waitForTimeout(900);
    check('[HP 2b] CS: panah "Perlu perhatian" → Penjualan', await page.locator('#page-penjualan.on').count() === 1);
    check('[HP 2b] tanpa scroll samping', (await overflowX(page)) <= 0);
    await ctx.close();
  }
  {
    // Desktop tidak berubah: tanpa kartu Beranda, judul Dashboard tetap, tab bawah tersembunyi
    const { ctx, page } = await open({ width: 1440, label: 'hp-cangkang-desktop' });
    check('[1440] Dashboard tanpa kartu Beranda HP, judul tetap, tab bawah tersembunyi',
      !(await page.locator('#m-hub-dash').isVisible()) && await page.locator('#page-dash > .ph').isVisible() && !(await page.locator('#bottom-nav').isVisible()));
    check('[1440] Order Pipeline tetap grafik', await page.locator('#d-pipeline-chart-wrap').isVisible() && !(await page.locator('#d-pipeline').isVisible()));
    await ctx.close();
  }
}

// 3. Penjualan: daftar order + penjaga nomor WA saat konfirmasi
{
  const { ctx, page } = await open({ label: 'order' });
  await go(page, 'penjualan', 1200);
  const list = await text(page, '#page-penjualan');
  check('daftar order memuat order bulan ini', list.includes('LCS-2610-0042') && list.includes('LCS-2610-0050'));
  await page.evaluate(i => openOrd(i), id(904)); await page.waitForTimeout(800);
  check('modal order terbuka', await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')));
  check('draft tanpa nomor WA: tombol konfirmasi nonaktif', await page.locator('#mo-ord-act').isDisabled());
  check('draft tanpa nomor WA: ada petunjuk', (await text(page, '#mo-ord-hint')) === 'Isi nomor WhatsApp pelanggan dulu');
  await shot(page, 'order-draft-tanpa-wa.png');
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await page.evaluate(i => openOrd(i), id(905)); await page.waitForTimeout(800);
  check('negosiasi dengan nomor WA: tombol konfirmasi aktif', !(await page.locator('#mo-ord-act').isDisabled()));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(800);
  const det = await text(page, '#mo-ord');
  check('order berjalan: item & total tampil', det.includes('Senja Coffee') && det.includes('6.000.000'));
  // Modal dirapikan (27 Okt 2026): tanpa stepper "Progres Pengerjaan", tanpa kartu Status/Deadline
  // yang mengulang judul & kolom kiri, satu blok Pembayaran, tipe terkunci = label diam.
  const rail = await text(page, '#mo-ord-rail');
  check('modal order: tanpa "Progres Pengerjaan" & tanpa kartu Status/Deadline di rail',
    !det.includes('Progres Pengerjaan') && (await page.locator('#mo-ord .od-rail-kpi').count()) === 0, rail.slice(0, 160));
  check('modal order: blok Pembayaran "50% terbayar", nominal terbayar tidak diulang di atas bar',
    rail.includes('Pembayaran 50% terbayar') && rail.split('3.000.000').length - 1 === 3, rail.slice(0, 300));
  check('modal order: tipe terkunci tampil sebagai label, "Dibuat" berlabel, checklist kosong tidak tampil',
    (await text(page, '#mo-ord .od-type-tetap')) === 'Produksi Full timeline' && (await page.locator('#mo-ord .od-seg button', { hasText: 'Direct' }).count()) === 0
      && det.includes('Dibuat 02 Okt 2026') && !det.includes('Belum ada checklist item'), det.slice(0, 200));
  // Batalkan order: baris kalem (bukan kotak merah "Area Risiko"), tetap lewat dialog konfirmasi
  check('modal order: "Batalkan order" kalem, tanpa "Area Risiko"', !det.includes('Area Risiko')
    && (await text(page, '#mo-ord .od-bahaya')).startsWith('Batalkan order') && (await page.locator('#mo-ord .btn-danger').count()) === 0, await text(page, '#mo-ord .od-bahaya'));
  // Rombak HP 3d: ada salinan baris ini di ujung rail khusus HP — di desktop tersembunyi
  await page.locator('#mo-ord .od-bahaya-btn:visible').click(); await page.waitForTimeout(300);
  check('modal order: tombol Batalkan membuka konfirmasi dulu', await page.locator('#mo-confirm').evaluate(el => el.classList.contains('on'))
    && (await text(page, '#conf-title')) === 'Batalkan Order');
  await page.locator('#mo-confirm .btn-ghost').click(); await page.waitForTimeout(300);
  await shot(page, 'order-detail-1440.png');
  await ctx.close();
}

// 3b. "+ Buat Order": modal dibuka langsung dari respons POST. Order baru pasti kosong — item,
//     pembayaran, riwayat, lampiran, dokumen, tugas, label tidak diminta, dan daftar dimuat ulang
//     di belakang modal (dulu: muat ulang daftar → 7 request → modal = 3 putaran berurutan).
{
  const { ctx, page, log } = await open({ label: 'order-baru' });
  await go(page, 'penjualan', 1200);
  log.length = 0;
  await page.click('#page-penjualan [onclick="openAddOrder()"]');
  await page.waitForSelector('#mo-ord.on', { timeout: 5000 });
  await page.waitForTimeout(1000);
  const baruId = id(981);
  check('buat order: satu POST /orders', log.filter(l => l === 'POST /orders').length === 1, log.join(', '));
  const dataOrderBaru = log.filter(l => l.startsWith(`GET /orders/${baruId}`) || l.startsWith('GET /tasks'));
  check('buat order: data order baru (pasti kosong) tidak diminta', dataOrderBaru.length === 0, dataOrderBaru.join(', '));
  check('buat order: modal menampilkan nomor baru', (await text(page, '#mo-ord')).includes('INV-20261008-001'));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  check('buat order: daftar disegarkan di belakang modal', (await text(page, '#ord-list')).includes('INV-20261008-001'));
  await ctx.close();
}

// 4. Keuangan: laporan
{
  const { ctx, page } = await open({ label: 'keuangan' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => switchKeuTab('laporan')); await page.waitForTimeout(600);
  for (const tab of ['pl', 'pl-orders', 'cashflow', 'neraca']) {
    await page.evaluate(t => switchLaporanTab(t), tab); await page.waitForTimeout(1200);
    const body = await text(page, '#laporan-body');
    check(`laporan ${tab}: terisi, tanpa "Gagal memuat"`, body.length > 80 && !body.includes('Gagal memuat') && !body.includes('Memuat data'), body.slice(0, 120));
    await shot(page, `laporan-${tab}-1440.png`, { fullPage: true });
  }
  await ctx.close();
}

// 5. Produk
{
  const { ctx, page } = await open({ label: 'produk' });
  await go(page, 'produk', 1200);
  const n = (FINANCE['/products'] || []).length;
  const body = await text(page, '#page-produk');
  check('katalog produk menampilkan fixture', n > 0 && (FINANCE['/products'] || []).slice(0, 3).every(p => body.includes(p.nama)));
  await page.evaluate(i => openProdDetail(i), (FINANCE['/products'] || [])[0]?.id); await page.waitForTimeout(800);
  check('detail produk terbuka', await page.evaluate(() => [...document.querySelectorAll('.overlay.on, .modal.on, [id^="mo-prod"].on')].length > 0));
  await shot(page, 'produk-detail-1440.png');
  await ctx.close();
}

// 6a. HR: date picker tidak membawa tanggal modal sebelumnya; tanggal kasbon = tanggal jurnal
{
  const { ctx, page } = await open({ user: USERS.staf, label: 'hr-datepicker' });
  await go(page, 'hr', 1500);
  await page.evaluate(() => openAddLeaveModal()); await page.waitForTimeout(400);
  await page.evaluate(() => dpSetVal('hr-leave-start', '2026-10-12'));
  const picked = await page.evaluate(() => document.getElementById('hr-leave-start-label').textContent.trim());
  await page.evaluate(() => cModal('m-hr-leave')); await page.waitForTimeout(300);
  await page.evaluate(() => openAddLeaveModal()); await page.waitForTimeout(400);
  const again = await page.evaluate(() => ({ label: document.getElementById('hr-leave-start-label').textContent.trim(), value: document.getElementById('hr-leave-start').value }));
  check('date picker: modal baru tidak menampilkan tanggal modal sebelumnya', /12/.test(picked) && again.value === '' && again.label === 'Pilih tanggal mulai', `${picked} → ${JSON.stringify(again)}`);
  await page.evaluate(() => cModal('m-hr-leave'));
  await page.evaluate(() => switchHrTab('loans')); await page.waitForTimeout(500);
  check('kasbon: "Dicairkan" = tanggal jurnal (3 Okt), bukan tanggal input UTC', (await text(page, '#hr-body')).includes('Dicairkan 3 Okt 2026'), await text(page, '#hr-body'));
  await ctx.close();
}

// 6a2. Kasbon (pemilik 31 Okt 2026): plafon % gaji satu periode, kasbon lama wajib lunas,
//      potongan bawaan lunas di gajian berikutnya / dicicil per gajian; Admin boleh melewati.
{
  const { ctx, page, bodies } = await open({ user: USERS.admin, label: 'kasbon-aturan' });
  await go(page, 'hr', 1500);
  await page.evaluate(() => switchHrTab('loans')); await page.waitForTimeout(500);
  const daftar = await text(page, '#hr-body');
  check('kasbon: kolom Potongan menggantikan Cicilan/Bln (kasbon lama bercicilan bulanan tetap terbaca)',
    daftar.includes('Potongan') && !daftar.includes('Cicilan / Bln') && daftar.includes('/ bln') && daftar.includes('dipotong proporsional per minggu'), daftar);
  await page.evaluate(() => openAddLoanModal()); await page.waitForTimeout(500);
  const pilih = async (nama) => {
    await page.evaluate((n) => [...document.querySelectorAll('#m-hr-loan .csel-item')].find(el => el.textContent.startsWith(n)).click(), nama);
    await page.waitForTimeout(400);
  };
  // Dewi (mingguan, gaji bulanan Rp3,2jt): plafon 50% × 3,2jt ÷ 52/12 = Rp369.230; kasbon lama sisa 750rb
  await pilih('Dewi Produksi');
  const dewi = await text(page, '#hr-loan-aturan');
  check('kasbon: plafon 50% gaji seminggu + kasbon lama belum lunas → kotak peringatan + alasan Admin',
    /Plafon kasbon \(50% gaji seminggu\)/.test(dewi) && /369\.230/.test(dewi) && /belum lunas \(sisa Rp750\.000\)/.test(dewi)
    && await page.locator('#hr-loan-alasan').count() === 1 && !(await page.locator('#m-hr-loan button[type=submit]').isDisabled()), dewi);
  // Rudi (harian Rp75rb × 6 = 450rb seminggu): plafon Rp225.000, tanpa kasbon berjalan
  await pilih('Rudi Harian');
  await page.fill('#hr-loan-total', '300000');
  await page.evaluate(() => hrLoanRenderAturan());
  const lebih = await text(page, '#hr-loan-aturan');
  check('kasbon: nominal di atas plafon langsung diperingatkan', /225\.000/.test(lebih) && /Melebihi plafon kasbon/.test(lebih), lebih);
  await page.fill('#hr-loan-total', '200000');
  await page.evaluate(() => hrLoanRenderAturan());
  check('kasbon: di bawah plafon tanpa peringatan', !(await page.locator('#hr-loan-aturan .hr-warn').count()));
  check('kasbon: bawaan "Lunas di gajian berikutnya", isian cicilan tersembunyi',
    (await page.inputValue('#hr-loan-cara')) === 'lunas' && await page.locator('#hr-loan-cicil-row').isHidden());
  await page.evaluate(() => [...document.querySelectorAll('#m-hr-loan .csel-item')].find(el => el.dataset.val === 'cicil').click());
  await page.waitForTimeout(150);
  check('kasbon: "Dicicil per gajian" membuka isian + petunjuk per minggu',
    await page.locator('#hr-loan-cicil-row').isVisible() && /tiap minggu/.test(await text(page, '#hr-loan-cicil-hint')));
  await page.fill('#hr-loan-cicil', '50000');
  await page.evaluate(() => { const box = document.getElementById('hr-loan-account').closest('.csel'); box.querySelector('.csel-item').click(); });
  await shot(page, 'hr-kasbon-form-1440.png');
  await page.click('#m-hr-loan button[type=submit]'); await page.waitForTimeout(800);
  const kirim = bodies.filter(b => b.p === '/hr/loans' && b.m === 'POST').pop()?.body || {};
  check('kasbon: dikirim {potongan: cicil, potongan_per_gajian} tanpa monthly_deduction',
    kirim.potongan === 'cicil' && kirim.potongan_per_gajian === 50000 && kirim.total_amount === 200000 && !('monthly_deduction' in kirim) && !kirim.lewati_aturan, JSON.stringify(kirim));
  check('kasbon: daftar menampilkan "Rp 50.000 / gajian"', /50\.000 \/ gajian/.test(await text(page, '#hr-body')), await text(page, '#hr-body'));

  // Tagihan ganti rugi (pemilik 25 Nov 2026): tanpa akun kas, tanpa plafon, alasan wajib, akun biaya dipilih
  check('ganti rugi: tombol "Tagih Ganti Rugi" di toolbar Kasbon', /Tagih Ganti Rugi/.test(await page.evaluate(() => document.body.innerText)));
  await page.evaluate(() => openAddGantiRugiModal()); await page.waitForTimeout(500);
  const grForm = await text(page, '#m-hr-gr');
  check('ganti rugi: form tanpa akun kas & tanpa plafon, ada pilihan akun biaya',
    !(await page.locator('#m-hr-gr #hr-loan-account').count()) && !/Plafon/.test(grForm) && /Biaya yang Dikurangi/.test(grForm)
    && await page.locator('#m-hr-gr .csel-item[data-val="5-2004"]').count() === 1, grForm);
  await page.evaluate(() => [...document.querySelectorAll('#m-hr-gr .csel-item')].find(el => el.textContent.startsWith('Dewi Produksi')).click());
  await page.fill('#hr-gr-total', '178500');
  await page.click('#m-hr-gr button[type=submit]'); await page.waitForTimeout(400);
  check('ganti rugi: tanpa akun biaya → ditolak di form, tidak terkirim',
    !bodies.some(b => b.p === '/hr/loans' && b.m === 'POST' && b.body?.jenis === 'ganti_rugi'));
  await page.evaluate(() => document.querySelector('#m-hr-gr .csel-item[data-val="5-2004"]').click());
  await page.fill('#hr-gr-notes', 'Sticker rusak INV-1');
  await shot(page, 'hr-ganti-rugi-form-1440.png');
  await page.click('#m-hr-gr button[type=submit]'); await page.waitForTimeout(800);
  const gr = bodies.filter(b => b.p === '/hr/loans' && b.m === 'POST').pop()?.body || {};
  check('ganti rugi: dikirim {jenis: ganti_rugi, coa_kode, notes, potongan: lunas} tanpa account_id',
    gr.jenis === 'ganti_rugi' && gr.coa_kode === '5-2004' && gr.total_amount === 178500 && gr.notes === 'Sticker rusak INV-1'
    && gr.potongan === 'lunas' && !('account_id' in gr), JSON.stringify(gr));
  const sesudah = await text(page, '#hr-body');
  check('ganti rugi: daftar menandai "Ganti rugi" + "Ditagih" + alasannya', /Ganti rugi/.test(sesudah) && /Ditagih/.test(sesudah) && /Sticker rusak INV-1/.test(sesudah), sesudah);
  await ctx.close();

  // Pengelola kasbon non-admin: pelanggaran = tombol Cairkan mati, tanpa isian alasan
  const mgrKasbon = { userId: 'u-kasbon', email: 'kasbon@lacos.test', nama: 'Pengelola Kasbon', role: 'cs', roleCategory: 'cs', permissions: ['dashboard', 'hr:view', 'hr:loan_manage'] };
  const s2 = await open({ user: mgrKasbon, label: 'kasbon-non-admin' });
  await go(s2.page, 'hr', 1500);
  await s2.page.evaluate(() => openAddLoanModal()); await s2.page.waitForTimeout(500);
  await s2.page.evaluate(() => [...document.querySelectorAll('#m-hr-loan .csel-item')].find(el => el.textContent.startsWith('Dewi Produksi')).click());
  await s2.page.waitForTimeout(400);
  check('kasbon: non-admin + kasbon lama belum lunas → tombol Cairkan nonaktif, tanpa isian alasan',
    await s2.page.locator('#m-hr-loan button[type=submit]').isDisabled() && !(await s2.page.locator('#hr-loan-alasan').count())
    && /minta Admin/.test(await text(s2.page, '#hr-loan-aturan')));
  await s2.ctx.close();
}

// 6b. Absensi: izin absensi:import (CS) = tombol Import XLS saja, tanpa tab pengelolaan
{
  const importer = { userId: 'u-cs', email: 'cs@lacos.test', nama: 'Citra CS', role: 'Customer Service', roleCategory: 'cs', permissions: ['dashboard', 'penjualan', 'absensi:import'] };
  const { ctx, page, log } = await open({ user: importer, label: 'absensi-import' });
  await go(page, 'absensi', 1200);
  check('absensi:import: halaman Absensi terbuka', await page.locator('#page-absensi').isVisible());
  check('absensi:import: tombol Import XLS tampil, tab pengelolaan tersembunyi',
    await page.locator('#page-absensi [data-att-import]').isVisible() && (await page.locator('#att-tabs .ord-tab:visible').count()) === 0);
  check('absensi:import: pesan khusus impor, tanpa request /attendance/me', (await text(page, '#att-body')).includes('mengimpor file XLS') && !log.some(l => l.includes('/attendance/me')));
  await ctx.close();
}

// 6. Gerbang izin HR — Gaji Manual hanya untuk pemegang izin payroll
for (const [who, expect, tanpa] of [
  ['admin', ['Karyawan', 'Payroll & Gaji', 'Gaji Manual'], []],
  ['staf', ['Profil Saya', 'Slip Gaji Saya'], ['Karyawan', 'Gaji Manual']],
  ['gaji', ['Profil Saya', 'Payroll & Gaji', 'Gaji Manual'], ['Karyawan']],
]) {
  const { ctx, page, log } = await open({ user: USERS[who], label: `hr-${who}` });
  await go(page, 'hr', 1500);
  const tabs = await page.locator('#hr-tabs .ord-tab').allTextContents().then(t => t.map(s => s.replace(/\d+$/, '').trim()));
  check(`HR ${who}: tab ${expect.join(' + ')}`, expect.every(e => tabs.includes(e)) && !tanpa.some(e => tabs.includes(e)), tabs.join(', '));
  if (tanpa.includes('Gaji Manual')) check(`HR ${who}: tanpa request /hr/payroll/manual`, !log.some(l => l.includes('/hr/payroll/manual')));
  await ctx.close();
}

// 7. Bell notifikasi — Designer (tanpa izin penjualan), bentuk respons Worker baru
{
  const N = n => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;
  const notifs = { rows: [
    { id: N(1), user_id: null, role_tag: 'design', type: 'order', ref_id: id(901), title: 'Order Baru Perlu Didesain', body: 'LCS-2610-0042 · Toko Kopi Senja', read: false, created_at: '2026-10-08T02:40:00Z' },
    { id: N(2), user_id: 'u-desain', role_tag: null, type: 'crm_followup', ref_id: 'task-1', title: 'Follow-up jatuh tempo', body: 'Telepon "Kafe <Senja>"', read: false, created_at: '2026-10-08T01:00:00Z' },
    { id: N(3), user_id: null, role_tag: 'design', type: 'order', ref_id: id(904), title: 'Revisi Diminta', body: 'LCS-2610-0050 · Klinik Sehat Madiun', read: true, created_at: '2026-10-01T03:00:00Z' },
  ] };
  // Izin "belum ditanya" dipasang eksplisit: Chromium headless melaporkan 'denied'.
  const { ctx, page, log } = await open({ user: USERS.desain, notifs, label: 'bell-desain', init: () => {
    Object.defineProperty(Notification, 'permission', { get: () => 'default' });
    Notification.requestPermission = () => { window.__izinDiminta = true; return Promise.resolve('default'); };
  } });
  const badgeOn = () => page.locator('#tb-notif-badge').isVisible();
  check('bell: titik belum-dibaca tampil saat boot', await badgeOn());
  check('bell: tombol berlabel & tertutup', (await page.getAttribute('#tb-notif-btn', 'aria-label')) === 'Notifikasi' && (await page.getAttribute('#tb-notif-btn', 'aria-expanded')) === 'false');
  await page.click('#tb-notif-btn'); await page.waitForTimeout(400);
  check('bell: panel terbuka, aria-expanded true', await page.locator('#tb-dd-notif').isVisible() && (await page.getAttribute('#tb-notif-btn', 'aria-expanded')) === 'true');
  check('bell: 3 notifikasi, 2 belum dibaca', (await page.locator('.tb-notif-item').count()) === 3 && (await page.locator('.tb-notif-item.unread').count()) === 2);
  check('bell: isi di-escape (tanpa tag liar)', (await text(page, '.tb-notif-item >> nth=1')).includes('Telepon "Kafe <Senja>"') && await page.locator('#tb-notif-list senja').count() === 0);
  check('bell: notifikasi CRM menaut ke CRM', (await page.getAttribute('.tb-notif-item >> nth=1', 'href')) === 'https://crm.lacosindonesia.com/#tasks');
  check('bell: tombol aktifkan notifikasi (izin hanya dari klik)', await page.locator('#tb-notif-push .tb-notif-push-btn').isVisible() && !(await page.evaluate(() => window.__izinDiminta)));
  await shot(page, 'bell-desain-1440.png');
  // Notifikasi baru masuk saat panel terbuka → panel ikut diperbarui tanpa ditutup-buka.
  notifs.rows.unshift({ id: N(4), user_id: null, role_tag: 'design', type: 'order', ref_id: id(907), title: 'Revisi Diminta', body: 'LCS-2610-0047 · Rumah Makan Pecel Bu Darmi', read: false, created_at: '2026-10-08T02:59:00Z' });
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(300);
  check('bell: panel terbuka ikut diperbarui', (await page.locator('.tb-notif-item').count()) === 4 && (await text(page, '.tb-notif-item >> nth=0')).includes('LCS-2610-0047'));
  // Klik notifikasi order → tandai dibaca + buka order lewat Timeline (desainer tanpa izin penjualan).
  log.length = 0;
  await page.click(`.tb-notif-item[data-id="${N(1)}"]`); await page.waitForTimeout(1500);
  check('bell: klik → POST /:id/read', log.includes(`POST /notifications/${N(1)}/read`));
  check('bell: klik → Timeline + modal order terbuka', await page.locator('#page-timeline').evaluate(el => el.classList.contains('on'))
    && await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')) && (await text(page, '#mo-ord')).includes('LCS-2610-0042'));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  // Tandai semua = satu request
  await page.click('#tb-notif-btn'); await page.waitForTimeout(300);
  log.length = 0;
  await page.click('.tb-notif-clear'); await page.waitForTimeout(500);
  check('bell: "Tandai dibaca" = 1 POST /notifications/read-all', log.filter(l => l === 'POST /notifications/read-all').length === 1 && !log.some(l => /^POST \/notifications\/[^/]+\/read$/.test(l)));
  check('bell: semua terbaca, titik hilang', (await page.locator('.tb-notif-item.unread').count()) === 0 && !(await badgeOn()));
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('bell: Escape menutup panel', !(await page.locator('#tb-dd-notif').isVisible()) && (await page.getAttribute('#tb-notif-btn', 'aria-expanded')) === 'false');
  // Logout membersihkan bell (user berikutnya tidak melihat sisa user ini)
  notifs.rows[0].read = false;
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(300);
  await page.evaluate(() => doLogout()); await page.waitForTimeout(500);
  check('bell: logout mengosongkan notifikasi & titik', (await page.evaluate(() => getUnreadCount())) === 0 && !(await badgeOn()) && await page.locator('#login-page').isVisible());
  await ctx.close();
}
// Push di HP desainer: /?order=<id> membuka order lewat Timeline (dulu butuh izin penjualan)
{
  const { ctx, page } = await open({ user: USERS.desain, label: 'push-desain', path: `/?order=${id(901)}` });
  await page.waitForTimeout(1500);
  check('push desainer: /?order= membuka modal order', await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')).catch(() => false) && (await text(page, '#mo-ord')).includes('LCS-2610-0042'));
  await ctx.close();
}
// Ponsel + tema terang: panel muat di layar
{
  const notifs = { rows: [{ id: id(780), user_id: null, role_tag: 'design', type: 'order', ref_id: id(901), title: 'Order Baru Perlu Didesain', body: 'LCS-2610-0042 · Toko Kopi Senja', read: false, created_at: '2026-10-08T02:40:00Z' }] };
  const { ctx, page } = await open({ user: USERS.desain, notifs, width: 390, theme: 'light', label: 'bell-390' });
  await page.click('#tb-notif-btn'); await page.waitForTimeout(400);
  const box = await page.locator('#tb-dd-notif').boundingBox();
  check('bell 390: panel di dalam layar, tanpa scroll samping', box && box.x >= 0 && box.x + box.width <= 390 && (await overflowX(page)) <= 0);
  await shot(page, 'bell-desain-390-light.png');
  await ctx.close();
}
// iPhone di tab Safari: PushManager tidak ada → petunjuk Tambah ke Layar Utama, bukan kotak kosong
{
  const { ctx, page } = await open({ user: USERS.desain, width: 390, label: 'bell-iphone',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    init: () => { delete window.PushManager; } });
  await page.click('#tb-notif-btn'); await page.waitForTimeout(400);
  check('bell iPhone: petunjuk Tambah ke Layar Utama', (await text(page, '#tb-notif-push')).includes('Tambah ke Layar Utama') && await page.locator('#tb-notif-push .tb-notif-push-btn').count() === 0);
  await shot(page, 'bell-iphone-390.png');
  await ctx.close();
}
// Izin sudah diberikan: langganan dikirim ulang bertanda app erp, tombol notifikasi uji → POST /push/test
{
  const { ctx, page, bodies } = await open({ user: USERS.desain, label: 'bell-push-uji', init: () => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    const sub = { endpoint: 'https://push.test/erp-1', getKey: () => new Uint8Array([1, 2, 3]).buffer, unsubscribe: async () => true };
    const reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => sub } };
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(reg) });
    navigator.serviceWorker.register = async () => reg;
    navigator.serviceWorker.getRegistration = async () => reg;
  } });
  const subs = () => bodies.filter(b => b.m === 'POST' && b.p === '/push/subscribe');
  check('push: boot mengirim ulang langganan bertanda app erp', subs().length >= 1 && subs().every(b => b.body.app === 'erp' && b.body.endpoint === 'https://push.test/erp-1'));
  await page.click('#tb-notif-btn'); await page.waitForTimeout(400);
  check('bell: izin aktif → keterangan + tombol notifikasi uji', (await text(page, '#tb-notif-push')).includes('Notifikasi aktif di perangkat ini') && (await text(page, '#tb-notif-push .tb-notif-push-btn')) === 'Kirim notifikasi uji');
  await page.click('#tb-notif-push .tb-notif-push-btn'); await page.waitForTimeout(800);
  const uji = bodies.filter(b => b.m === 'POST' && b.p === '/push/test');
  check('bell: notifikasi uji = 1 POST /push/test untuk perangkat ini', uji.length === 1 && uji[0].body.endpoint === 'https://push.test/erp-1' && uji[0].body.app === 'erp');
  check('bell: notifikasi uji → toast konfirmasi, tombol kembali aktif', (await text(page, '#toast')).includes('Notifikasi uji dikirim') && !(await page.locator('#tb-notif-push .tb-notif-push-btn').isDisabled()));
  await shot(page, 'bell-push-uji-1440.png');
  await ctx.close();
}
// /notifications gagal di latar → tanpa toast error (dulu satu toast per broadcast order)
{
  const { ctx, page } = await open({ user: USERS.desain, notifs: { rows: [], fail: true }, label: 'bell-gagal' });
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  check('bell: gagal ambil di latar → tanpa toast', (await page.locator('#toast .toast-item.error').count()) === 0);
  await ctx.close();
}
// Notifikasi baru melayang di dekat lonceng (pemilik 6 Nov 2026): hanya yang masuk sesudah
// aplikasi dibuka, hilang sendiri sesudah garis mundurnya habis (6 detik); klik = buka + dibaca
{
  const lama = { id: 'notif-lama', title: 'Order lama', body: 'Sudah ada saat aplikasi dibuka', type: 'order', ref_id: id(901), read: false, created_at: '2026-10-08T02:00:00Z' };
  const notifs = { rows: [lama] };
  const { ctx, page, log } = await open({ user: USERS.admin, notifs, label: 'notif-melayang' });
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  check('kartu melayang: notifikasi yang sudah ada saat aplikasi dibuka tidak dimunculkan', (await page.locator('.notif-pop').count()) === 0);
  notifs.rows = [{ id: 'notif-baru-1', title: 'Tagihan langganan jatuh tempo', body: 'Google One 400 GB · ± Rp83.250 · Des 2026', type: 'subscription_due', read: false, created_at: '2026-10-08T03:01:00Z' }, lama];
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  const anim = await page.locator('.notif-pop .notif-pop-sisa').evaluate(e => { const s = getComputedStyle(e); return `${s.animationName} ${s.animationDuration}`; }).catch(() => '');
  const kartu = await page.locator('#notif-pop-wrap').boundingBox();
  const bell = await page.locator('#tb-notif-btn').boundingBox();
  check('kartu melayang: notifikasi baru muncul di bawah lonceng dengan garis mundur 6 detik',
    (await page.locator('.notif-pop').count()) === 1 && (await text(page, '.notif-pop-judul')) === 'Tagihan langganan jatuh tempo'
    && anim === 'notifPopSisa 6s' && kartu && bell && kartu.y >= bell.y + bell.height && kartu.x < bell.x + bell.width && kartu.x + kartu.width > bell.x,
    `${anim} ${JSON.stringify(kartu)} ${JSON.stringify(bell)}`);
  await shot(page, 'notif-melayang-1440.png');
  await page.waitForTimeout(6500);
  check('kartu melayang: hilang sendiri sesudah garisnya habis', (await page.locator('.notif-pop').count()) === 0);
  // Dua sekaligus → tumpukan: yang terbaru di depan dan satu-satunya yang menghitung mundur
  notifs.rows = [
    { id: 'notif-baru-2', title: 'Order baru', body: 'Order masuk', type: 'order', ref_id: id(901), read: false, created_at: '2026-10-08T03:05:00Z' },
    { id: 'notif-baru-4', title: 'Selisih kas', body: 'Kas kurang Rp5.000', type: 'closing_selisih', ref_id: '2026-10-08', read: false, created_at: '2026-10-08T03:06:00Z' },
    ...notifs.rows,
  ];
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  const tumpuk = await page.evaluate(() => [...document.querySelectorAll('.notif-pop')].map(c => ({
    urut: c.dataset.urut, judul: c.querySelector('.notif-pop-judul').textContent,
    jalan: getComputedStyle(c.querySelector('.notif-pop-sisa')).animationPlayState, isi: getComputedStyle(c.querySelector('.notif-pop-main')).opacity,
  })));
  check('kartu melayang: dua sekaligus → tumpukan, terbaru di depan menghitung mundur, yang di belakang menunggu',
    tumpuk.length === 2 && tumpuk[0].urut === '0' && tumpuk[0].judul === 'Selisih kas' && tumpuk[0].jalan === 'running'
    && tumpuk[1].urut === '1' && tumpuk[1].jalan === 'paused' && tumpuk[1].isi === '0', JSON.stringify(tumpuk));
  // Tab ERP tidak difokus → hitungan berhenti; difokus lagi → jalan lagi
  const putar = () => page.locator('.notif-pop[data-urut="0"] .notif-pop-sisa').evaluate(e => getComputedStyle(e).animationPlayState);
  await page.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event('blur')); });
  const saatBlur = await putar();
  await page.evaluate(() => { delete document.hasFocus; window.dispatchEvent(new Event('focus')); });
  const saatFokus = await putar();
  check('kartu melayang: tab ERP tidak difokus → hitungan berhenti, difokus lagi → jalan', saatBlur === 'paused' && saatFokus === 'running', `${saatBlur} → ${saatFokus}`);
  // Kursor di atas tumpukan → terbuka jadi daftar, semua berhenti, silang hanya di kartu yang ditunjuk
  await page.hover('.notif-pop[data-urut="0"] .notif-pop-main'); await page.waitForTimeout(400);
  const terbuka = await page.evaluate(() => [...document.querySelectorAll('.notif-pop')].map(c => ({
    jalan: getComputedStyle(c.querySelector('.notif-pop-sisa')).animationPlayState, silang: getComputedStyle(c.querySelector('.notif-pop-tutup')).opacity,
    isi: getComputedStyle(c.querySelector('.notif-pop-main')).opacity, top: Math.round(c.getBoundingClientRect().top), h: Math.round(c.getBoundingClientRect().height),
  })));
  check('kartu melayang: hover → tumpukan terbuka, hitungan berhenti, silang hanya di kartu yang ditunjuk',
    terbuka.length === 2 && terbuka.every(k => k.jalan === 'paused' && k.isi === '1') && terbuka[0].silang === '1' && terbuka[1].silang === '0'
    && terbuka[1].top >= terbuka[0].top + terbuka[0].h, JSON.stringify(terbuka));
  await shot(page, 'notif-melayang-tumpuk-1440.png');
  await page.locator('.notif-pop', { hasText: 'Order baru' }).locator('.notif-pop-main').click(); await page.waitForTimeout(1200);
  check('kartu melayang: diklik → notifikasi dibaca + order terbuka, kartu tertutup',
    log.includes('POST /notifications/notif-baru-2/read') && await page.locator('#mo-ord.on').count() === 1
    && (await page.locator('.notif-pop', { hasText: 'Order baru' }).count()) === 0);
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  // Panel lonceng dibuka → kartu yang tersisa ditutup; notifikasi baru tidak perlu kartu melayang
  await page.click('#tb-notif-btn'); await page.waitForTimeout(300);
  check('kartu melayang: panel lonceng dibuka → kartu yang tersisa ditutup', (await page.locator('.notif-pop').count()) === 0);
  notifs.rows = [{ id: 'notif-baru-3', title: 'Selisih kas', body: 'Kas kurang', type: 'closing_selisih', ref_id: '2026-10-08', read: false, created_at: '2026-10-08T03:06:00Z' }, ...notifs.rows];
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  check('kartu melayang: panel lonceng terbuka → tidak dimunculkan', (await page.locator('.notif-pop').count()) === 0);
  await ctx.close();
}
{
  const notifs = { rows: [] };
  const { ctx, page } = await open({ width: 390, touch: true, user: USERS.admin, notifs, label: 'notif-melayang-hp' });
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  notifs.rows = [{ id: 'notif-hp-1', title: 'Tagihan langganan jatuh tempo', body: 'Dualhook · EUR 14 · Des 2026', type: 'subscription_due', read: false, created_at: '2026-10-08T03:01:00Z' }];
  await page.evaluate(() => refreshNotifications()); await page.waitForTimeout(400);
  const kartu = await page.locator('.notif-pop').boundingBox();
  const topbar = await page.locator('.topbar').boundingBox();
  check('[390] kartu melayang: di bawah topbar, selebar layar (10px tepi), tanpa scroll samping',
    kartu && topbar && kartu.y >= topbar.y + topbar.height && Math.round(kartu.x) === 10 && Math.round(kartu.width) === 370 && (await overflowX(page)) <= 0,
    JSON.stringify(kartu));
  await shot(page, 'notif-melayang-390.png');
  await ctx.close();
}

// 8. Tombol status dikunci selama request berjalan: klik ganda = satu PUT
//    (Agu–Sep 2026: 2–3 PUT kembar → riwayat, notifikasi, mutasi stok dobel)
{
  const { ctx, page, log } = await open({ label: 'status-ganda' });
  await go(page, 'penjualan', 1200);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(800);
  const putCount = () => log.filter(l => l === `PUT /orders/${id(901)}`).length;
  log.length = 0;
  await page.locator('#mo-ord-act').dblclick(); await page.waitForTimeout(150);
  const busy = await page.locator('#mo-ord-act').evaluate(b => ({ dis: b.disabled, txt: b.textContent.trim() }));
  check('status modal: tombol terkunci "Memproses…" selama request', busy.dis && busy.txt === 'Memproses…', JSON.stringify(busy));
  await page.locator('#mo-ord-act').click({ force: true }).catch(() => {}); await page.waitForTimeout(1500);
  check('status modal: klik ganda/tiga kali = 1 PUT', putCount() === 1, `${putCount()} PUT`);
  check('status modal: tombol pulih sesudah selesai', !(await page.locator('#mo-ord-act').isDisabled().catch(() => true)) || (await page.locator('#mo-ord-act').count()) === 0);
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  // Tombol cepat di kartu Timeline
  await go(page, 'timeline', 1200);
  await page.evaluate(async () => { TIMELINE_ORDERS = setState('TIMELINE_ORDERS', (await api('GET', '/orders')).filter(o => !['done', 'cancelled'].includes(o.status))); rTimeline(); });
  await page.waitForTimeout(400);
  // Kartu mana pun yang langkahnya langsung PUT (bukan sheet Selesaikan) dan tidak butuh foto produksi
  const qOid = await page.evaluate(() => [...document.querySelectorAll('.kcard .kcard-qbtn')]
    .find(b => { const oc = b.getAttribute('onclick') || ''; return oc.includes('tlQuickAction') && !oc.includes('production_done'); })?.closest('.kcard')?.dataset.oid || null);
  const qbtn = page.locator(`.kcard[data-oid="${qOid}"] .kcard-qbtn:not(.kcard-qbtn--alt)`);
  const adaQ = qOid ? await qbtn.count() : 0;
  log.length = 0;
  if (adaQ) { await qbtn.dblclick(); await page.waitForTimeout(1500); }
  const putQ = log.filter(l => l === `PUT /orders/${qOid}`).length;
  check('status kartu Timeline: klik ganda = 1 PUT', adaQ === 1 && putQ === 1, `tombol=${adaQ} PUT=${putQ}`);
  await ctx.close();
}

// 8b. Finalisasi satu langkah (CS): kartu "Siap Diserahkan" → sheet Selesaikan → satu PUT
//     { done, cara_serah }. Penanda Telat / Diam di kartu + chip filter. Jam uji 8 Okt 10.00 WIB.
{
  const { ctx, page, log, bodies } = await open({ user: USERS.cs, label: 'finalisasi' });
  await go(page, 'timeline', 1500);
  const kartu = n => page.locator(`.kcard[data-oid="${id(n)}"]`);
  check('Finalisasi: produksi selesai tampil "Siap Diserahkan"', (await text(page, `.kcard[data-oid="${id(908)}"] .kcard-type`)) === 'Siap Diserahkan');
  const tanda = async n => ({ telat: await kartu(n).locator('.kcard-mark--telat').count(), diam: await text(page, `.kcard[data-oid="${id(n)}"] .kcard-mark--diam`) });
  const [t908, t909, t911, t912] = [await tanda(908), await tanda(909), await tanda(911), await tanda(912)];
  check('penanda: lewat tenggat tanggal (908) & jam (911) = Telat', t908.telat === 1 && t911.telat === 1, JSON.stringify({ t908, t911 }));
  check('penanda: tenggat hari ini tanpa jam (912) belum telat', t912.telat === 0 && !t912.diam, JSON.stringify(t912));
  check('penanda: 18 hari tanpa pindah status (909) = "Diam 18 hari"', t909.diam === 'Diam 18 hari' && t909.telat === 0, JSON.stringify(t909));
  const chips = await page.evaluate(() => [...document.querySelectorAll('#tl-penanda .tl-chip')].map(b => b.textContent.replace(/\s+/g, ' ').trim()));
  check('chip kepala: "Telat 2" & "Diam ≥ 14 hari 1"', JSON.stringify(chips) === JSON.stringify(['Telat 2', 'Diam ≥ 14 hari 1']), JSON.stringify(chips));
  await page.locator('.tl-chip--telat').click(); await page.waitForTimeout(300);
  const tersaring = await page.evaluate(() => [...document.querySelectorAll('#kanban-board .kcard')].map(k => k.dataset.oid).sort());
  check('chip Telat: hanya order telat + aria-pressed', JSON.stringify(tersaring) === JSON.stringify([id(908), id(911)]) && (await page.locator('.tl-chip--telat').getAttribute('aria-pressed')) === 'true', JSON.stringify(tersaring));
  check('chip Telat: subjudul "2 dari N order aktif"', /^2 dari \d+ order aktif$/.test(await text(page, '#timeline-sub')), await text(page, '#timeline-sub'));
  await page.locator('.tl-chip--telat').click(); await page.waitForTimeout(300);
  check('chip Telat ditekan lagi: semua kartu kembali', (await page.locator('#kanban-board .kcard').count()) === 9, String(await page.locator('#kanban-board .kcard').count()));
  await shot(page, 'timeline-finalisasi-1440.png');

  // Selesaikan dari kartu → sheet, belum ada PUT. Sisa tagihan 908 = 2,5 jt − DP 1 jt.
  log.length = 0;
  await kartu(908).locator('.kcard-qbtn').click(); await page.waitForTimeout(700);
  const isi = await text(page, '#mo-finalisasi');
  check('Selesaikan: sheet terbuka, tanpa PUT', await page.locator('#mo-finalisasi').evaluate(el => el.classList.contains('on')) && !log.some(l => l.startsWith('PUT ')), log.join(','));
  check('sheet: sisa tagihan Rp 1.500.000 + Catat pelunasan, pilihan diambil/dipasang/jadwal', isi.includes('Sisa tagihan') && isi.includes('1.500.000') && isi.includes('Catat pelunasan')
    && isi.includes('Diambil pelanggan') && isi.includes('Sudah dipasang') && isi.includes('Jadwalkan pemasangan'), isi);
  await shot(page, 'finalisasi-sheet-1440.png');
  // Catat pelunasan → modal order mode Penjualan, fokus ke nominal
  await page.locator('#mo-finalisasi .fin-tagihan .btn').click(); await page.waitForTimeout(2500);
  check('Catat pelunasan: sheet tutup, modal order terbuka dengan form pembayaran & fokus nominal',
    !(await page.locator('#mo-finalisasi').evaluate(el => el.classList.contains('on'))) && await page.locator('#mo-ord').evaluate(el => el.classList.contains('on'))
    && (await page.evaluate(() => document.activeElement?.id)) === 'pay-nom', await page.evaluate(() => document.activeElement?.id));
  // Dari modal: tombol utama "Selesaikan" membuka sheet di atas modal; tombol kembali menutup sheet dulu
  check('modal: tombol utama "Selesaikan"', (await text(page, '#mo-ord-act')) === 'Selesaikan', await text(page, '#mo-ord-act'));
  await page.locator('#mo-ord-act').click(); await page.waitForTimeout(500);
  await page.evaluate(() => history.back()); await page.waitForTimeout(500);
  check('tombol kembali: sheet tertutup, modal order tetap terbuka',
    !(await page.locator('#mo-finalisasi').evaluate(el => el.classList.contains('on'))) && await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')));
  await page.locator('#mo-ord-act').click(); await page.waitForTimeout(500);
  // Ketukan ganda "Diambil pelanggan" → tepat satu PUT { done, diambil }
  log.length = 0; bodies.length = 0;
  await page.locator('#mo-finalisasi .fin-opsi[data-cara="diambil"]').dblclick(); await page.waitForTimeout(1600);
  const put908 = bodies.filter(b => b.m === 'PUT' && b.p === `/orders/${id(908)}`);
  check('Diambil (ketukan ganda): tepat 1 PUT {status: done, cara_serah: diambil}', put908.length === 1 && JSON.stringify(put908[0].body) === JSON.stringify({ status: 'done', cara_serah: 'diambil' }), JSON.stringify(put908));
  check('Diambil: sheet tertutup, toast cara serah, modal tanpa tombol status', !(await page.locator('#mo-finalisasi').evaluate(el => el.classList.contains('on')))
    && (await text(page, '#toast')).includes('Order selesai — diambil pelanggan') && (await page.locator('#mo-ord-act').count()) === 0, await text(page, '#toast'));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  check('Diambil: kartu keluar dari papan', (await kartu(908).count()) === 0);

  // Order direct "menunggu pengambilan" (909) yang ternyata dipasang: jadwalkan → produksi diberi tahu
  await kartu(909).locator('.kcard-qbtn').click(); await page.waitForTimeout(700);
  check('sheet order lunas: "Lunas"', (await text(page, '#mo-finalisasi .fin-tagihan')).includes('Lunas'), await text(page, '#mo-finalisasi .fin-tagihan'));
  await page.locator('#mo-finalisasi .fin-jadwal-buka').click(); await page.waitForTimeout(200);
  await page.fill('#fin-jadwal-catatan', 'Sabtu 10.00, kontak di lokasi');
  bodies.length = 0;
  await page.locator('#fin-jadwal-simpan').click(); await page.waitForTimeout(1500);
  const put909 = bodies.filter(b => b.m === 'PUT' && b.p === `/orders/${id(909)}`);
  check('Jadwalkan pemasangan: 1 PUT {installation_scheduled, catatan}', put909.length === 1 && put909[0].body.status === 'installation_scheduled' && put909[0].body.catatan_timeline === 'Sabtu 10.00, kontak di lokasi', JSON.stringify(put909));
  check('Jadwalkan: kartu tetap di Finalisasi, status "Jadwal Pemasangan", tidak lagi diam', (await text(page, `.kcard[data-oid="${id(909)}"] .kcard-type`)) === 'Jadwal Pemasangan' && (await kartu(909).locator('.kcard-mark--diam').count()) === 0);
  // Order terjadwal: "Sudah dipasang" jadi pilihan pertama
  await kartu(910).locator('.kcard-qbtn').click(); await page.waitForTimeout(700);
  check('sheet order terjadwal pasang: "Sudah dipasang" pilihan pertama, tanpa jadwal ulang', (await page.locator('#mo-finalisasi .fin-opsi').first().getAttribute('data-cara')) === 'dipasang' && (await page.locator('#mo-finalisasi .fin-jadwal-buka').count()) === 0);
  await page.evaluate(() => tutupFinalisasi()); await page.waitForTimeout(300);
  await ctx.close();
}
// Sheet di HP: menempel di bawah, di dalam layar; tanpa scroll samping
{
  const { ctx, page } = await open({ user: USERS.cs, width: 390, label: 'finalisasi-390' });
  await go(page, 'timeline', 1500);
  await page.evaluate(i => bukaFinalisasi(i), id(908)); await page.waitForTimeout(800);
  const box = await page.locator('#mo-finalisasi .fin-sheet').boundingBox();
  check('[390] sheet Selesaikan di dalam layar & menempel di bawah', !!box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844 && box.y + box.height > 844 - 48, JSON.stringify(box));
  check('[390] sheet: tombol pilihan ≥ 56 px', (await page.locator('#mo-finalisasi .fin-opsi').first().boundingBox())?.height >= 56);
  check('[390] Timeline + sheet: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'finalisasi-sheet-390.png');
  await ctx.close();
}
// Satu aturan telat: Dashboard sama sebelum & sesudah membuka Penjualan (dulu diganti isi satu halaman)
{
  const { ctx, page } = await open({ label: 'telat-dashboard' });
  const telat = () => page.evaluate(() => [..._ordOverdueSet].sort());
  const awal = await telat();
  check('telat: 904 (draft lewat tenggat), 908, 911 (lewat jam) — 912 tenggat hari ini belum', JSON.stringify(awal) === JSON.stringify([id(904), id(908), id(911)]), JSON.stringify(awal));
  await go(page, 'penjualan', 1200);
  await page.evaluate(() => setOrdTab('done')); await page.waitForTimeout(1000);
  check('telat: Dashboard tidak berubah sesudah membuka tab Selesai di Penjualan', JSON.stringify(await telat()) === JSON.stringify(awal), JSON.stringify(await telat()));
  await page.evaluate(() => setOrdTab('aktif')); await page.waitForTimeout(1000);
  const lewat = await page.evaluate(() => [...document.querySelectorAll('#ord-list tbody tr')].filter(r => /OVERDUE/.test(r.textContent)).length);
  check('telat: badge OVERDUE di Penjualan = 3 order', lewat === 3, String(lewat));
  await ctx.close();
}
// Kerugian material dari Kas Keluar: satu jurnal kas keluar + satu mutasi stok tipe koreksi
{
  const { ctx, page, log, bodies } = await open({ label: 'kerugian' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => openAddOutflow()); await page.waitForTimeout(600);
  await page.evaluate(() => csPick([...document.getElementById('of-coa').closest('.csel').querySelectorAll('.csel-item')].find(e => e.dataset.val === '5-3004')));
  await page.fill('#of-nominal', '150000');
  await page.check('#of-is-kerugian'); await page.waitForTimeout(150);
  const mat = (FINANCE['/materials'] || [])[0];
  await page.evaluate(m => csPick([...document.getElementById('of-mat-id').closest('.csel').querySelectorAll('.csel-item')].find(e => e.dataset.val === m)), mat.id);
  await page.fill('#of-kerugian-qty', '2');
  await page.fill('#of-keterangan', 'Akrilik pecah saat dipotong');
  log.length = 0; bodies.length = 0;
  await page.evaluate(() => saveOutflow()); await page.waitForTimeout(1200);
  const mut = bodies.filter(b => b.p === '/stok-mutasi');
  check('kerugian: 1 POST /pembukuan + 1 POST /stok-mutasi', log.filter(l => l === 'POST /pembukuan').length === 1 && mut.length === 1, log.join(','));
  check('kerugian: mutasi tipe koreksi, −2, keterangan "Kerugian material: …"', mut[0]?.body?.tipe === 'koreksi' && mut[0]?.body?.qty_delta === -2 && mut[0]?.body?.keterangan === 'Kerugian material: Akrilik pecah saat dipotong', JSON.stringify(mut[0]?.body));
  check('kerugian: modal tertutup, toast stok dikurangi', !(await page.locator('#mo-outflow').evaluate(el => el.classList.contains('on'))) && (await text(page, '#toast')).includes('stok dikurangi'), await text(page, '#toast'));
  // Stok kurang → ditolak di form sebelum jurnal dibuat
  await page.evaluate(() => openAddOutflow()); await page.waitForTimeout(600);
  await page.evaluate(() => csPick([...document.getElementById('of-coa').closest('.csel').querySelectorAll('.csel-item')].find(e => e.dataset.val === '5-3004')));
  await page.fill('#of-nominal', '150000');
  await page.check('#of-is-kerugian'); await page.waitForTimeout(150);
  await page.evaluate(m => csPick([...document.getElementById('of-mat-id').closest('.csel').querySelectorAll('.csel-item')].find(e => e.dataset.val === m)), mat.id);
  await page.fill('#of-kerugian-qty', '500');
  log.length = 0;
  await page.evaluate(() => saveOutflow()); await page.waitForTimeout(800);
  check('kerugian melebihi stok: ditolak di form, tanpa jurnal', !log.some(l => l === 'POST /pembukuan') && (await text(page, '#toast')).includes('tinggal'), await text(page, '#toast'));
  await ctx.close();
}

// 8c. Produksi dua tim (2026-10-22): kolom Cetak & Cutting (antrean mesin) terpisah dari Rakit &
//     Finishing (tim fabrikasi). Cutting cukup antre → selesai; pekerjaan cuma cutting langsung
//     selesai tanpa rakit; aturan "wajib foto dokumentasi" dihapus (tanpa dialog, tanpa lampiran).
{
  const { ctx, page, log, bodies } = await open({ user: USERS.cutting, label: 'produksi-dua-tim' });
  await go(page, 'timeline', 1500);
  const papan = await page.evaluate(() => [...document.querySelectorAll('#kanban-board > .kanban-col')].map(c => ({
    k: c.dataset.kolom, judul: c.querySelector('.kanban-col-title')?.textContent.trim(), kartu: [...c.querySelectorAll('.kcard')].map(x => x.dataset.oid),
  })));
  check('Timeline: lima kolom, Cetak & Cutting sebelum Rakit & Finishing',
    papan.map(c => c.k).join() === 'antrian,desain,cutting,produksi,serah' && papan[2].judul === 'Cetak & Cutting' && papan[3].judul === 'Rakit & Finishing', JSON.stringify(papan.map(c => [c.k, c.judul])));
  const kolomDari = oid => papan.find(c => c.kartu.includes(oid))?.k;
  check('Timeline: antre cutting (916) di Cetak & Cutting; siap & sedang dirakit (917, 907) di Rakit',
    kolomDari(id(916)) === 'cutting' && kolomDari(id(917)) === 'produksi' && kolomDari(id(907)) === 'produksi', JSON.stringify([kolomDari(id(916)), kolomDari(id(917)), kolomDari(id(907))]));
  const tahap = async n => text(page, `.kcard[data-oid="${id(n)}"] .kcard-type`);
  check('kartu: "Antri Cetak/Cutting", "Siap Dirakit", "Sedang Dirakit"', (await tahap(916)) === 'Antri Cetak/Cutting' && (await tahap(917)) === 'Siap Dirakit' && (await tahap(907)) === 'Sedang Dirakit',
    JSON.stringify([await tahap(916), await tahap(917), await tahap(907)]));
  const tombol = n => page.evaluate(oid => [...document.querySelectorAll(`.kcard[data-oid="${oid}"] .kcard-qbtn`)].map(b => b.textContent.trim()), id(n));
  check('operator cutting: kartu antrean = "Cetak/Cutting Selesai" + "Selesai, tanpa Rakit"', JSON.stringify(await tombol(916)) === JSON.stringify(['Cetak/Cutting Selesai', 'Selesai, tanpa Rakit']), JSON.stringify(await tombol(916)));
  check('operator cutting: kartu rakit tanpa tombol', (await tombol(917)).length === 0 && (await tombol(907)).length === 0, JSON.stringify([await tombol(917), await tombol(907)]));
  await shot(page, 'timeline-produksi-dua-tim-1440.png');
  // Modal order: pilihan kedua = tombol kedua; "Selesai, tanpa Rakit" langsung PUT, tanpa dialog foto
  await page.evaluate(i => openOrdFromTimeline(i), id(916)); await page.waitForTimeout(1200);
  check('modal: "Cetak/Cutting Selesai" + tombol kedua "Selesai, tanpa Rakit"', (await text(page, '#mo-ord-act')) === 'Cetak/Cutting Selesai' && (await text(page, '#mo-ord-act2')) === 'Selesai, tanpa Rakit',
    JSON.stringify([await text(page, '#mo-ord-act'), await text(page, '#mo-ord-act2')]));
  log.length = 0; bodies.length = 0;
  await page.locator('#mo-ord-act2').click(); await page.waitForTimeout(1500);
  const put916 = bodies.filter(b => b.m === 'PUT' && b.p === `/orders/${id(916)}`);
  check('tanpa rakit: 1 PUT production_done, tanpa dialog foto', put916.length === 1 && put916[0].body.status === 'production_done' && (await page.locator('#mo-prod-foto').count()) === 0, JSON.stringify(put916.map(b => b.body)));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await ctx.close();
}
{
  // Tim fabrikasi: kartu Siap Dirakit = "Mulai Rakit" + "Rakit Selesai"; cutting selesai memindahkan kartu
  const { ctx, page, bodies } = await open({ user: USERS.produksi, label: 'produksi-rakit' });
  await go(page, 'timeline', 1500);
  const tombol = n => page.evaluate(oid => [...document.querySelectorAll(`.kcard[data-oid="${oid}"] .kcard-qbtn`)].map(b => b.textContent.trim()), id(n));
  check('tim fabrikasi: Siap Dirakit = "Mulai Rakit" + "Rakit Selesai"; Sedang Dirakit = "Rakit Selesai"',
    JSON.stringify(await tombol(917)) === JSON.stringify(['Mulai Rakit', 'Rakit Selesai']) && JSON.stringify(await tombol(907)) === JSON.stringify(['Rakit Selesai']), JSON.stringify([await tombol(917), await tombol(907)]));
  check('tim fabrikasi: tetap bisa menandai cutting selesai (sebelum akun operator dipindah)', (await tombol(916))[0] === 'Cetak/Cutting Selesai', JSON.stringify(await tombol(916)));
  bodies.length = 0;
  await page.locator(`.kcard[data-oid="${id(916)}"] .kcard-qbtn:not(.kcard-qbtn--alt)`).click(); await page.waitForTimeout(1500);
  const kolom916 = await page.evaluate(oid => document.querySelector(`.kcard[data-oid="${oid}"]`)?.closest('.kanban-col')?.dataset.kolom, id(916));
  check('Cetak/Cutting Selesai: PUT ready_for_assembly, kartu pindah ke Rakit "Siap Dirakit"',
    bodies.some(b => b.m === 'PUT' && b.p === `/orders/${id(916)}` && b.body.status === 'ready_for_assembly') && kolom916 === 'produksi' && (await text(page, `.kcard[data-oid="${id(916)}"] .kcard-type`)) === 'Siap Dirakit', String(kolom916));
  bodies.length = 0;
  await page.locator(`.kcard[data-oid="${id(917)}"] .kcard-qbtn--alt`).click(); await page.waitForTimeout(1500);
  const kolom917 = await page.evaluate(oid => document.querySelector(`.kcard[data-oid="${oid}"]`)?.closest('.kanban-col')?.dataset.kolom, id(917));
  check('Rakit Selesai tanpa "Mulai" & tanpa lampiran: PUT production_done, kartu ke Finalisasi',
    bodies.some(b => b.m === 'PUT' && b.p === `/orders/${id(917)}` && b.body.status === 'production_done') && kolom917 === 'serah' && (await page.locator('#toast .toast-item.error').count()) === 0, String(kolom917));
  await ctx.close();
}

// 9. Nota retail → PNG untuk pelanggan. Gambarnya = halaman PDF pratinjau yang sama
//    (faktur A4), dibuat pdf.js. Cetak fisik saat pengambilan tetap Dot Matrix.
const pngSize = buf => ({ png: buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const bukaNota = async page => {
  await go(page, 'penjualan', 1200);
  await page.evaluate(i => openOrd(i), id(902)); await page.waitForTimeout(800);
  await page.evaluate(() => printNota());
  await page.waitForSelector('#mo-pdf-preview.on', { timeout: 15000 });
};
{
  const { ctx, page } = await open({ label: 'nota-png' });
  await bukaNota(page);
  const ft = await text(page, '#mo-pdf-preview .mft');
  check('nota: pratinjau punya Unduh gambar + Salin gambar (laptop) dan Cetak Dot Matrix', ft.includes('Unduh gambar') && ft.includes('Salin gambar') && ft.includes('Cetak Dot Matrix'), ft);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#pdf-img-send')]);
  const buf = fs.readFileSync(await dl.path());
  const sz = pngSize(buf);
  check('nota: Unduh gambar → Nota-LCS-2609-0031.png', dl.suggestedFilename() === 'Nota-LCS-2609-0031.png', dl.suggestedFilename());
  // Lebar = A4 pada skala 2 (±1191 px); kertas kosong di bawah isi dipangkas (A4 penuh = 1684 px)
  check('nota: berkas PNG sah, lebar A4, kertas kosong di bawah dipangkas', sz.png && Math.abs(sz.w - 1191) <= 2 && sz.h > 700 && sz.h < 1000, JSON.stringify(sz));
  if (OUT) fs.writeFileSync(path.join(OUT, 'nota.png'), buf);
  check('nota: toast petunjuk lampirkan di WhatsApp', (await text(page, '#toast')).includes('Gambar diunduh'));
  // Rekening transfer = rekening perusahaan (sejak 22 Okt 2026) — dibaca dari teks PDF-nya dan
  // dari HTML cetak Dot Matrix (window.open di-stub), bukan dari kode.
  const rekening = await page.evaluate(async () => {
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await (await fetch(_pdfPreviewImage.url)).arrayBuffer()), isEvalSupported: false }).promise;
    const isi = await (await pdf.getPage(1)).getTextContent();
    let dm = '';
    const asli = window.open;
    window.open = () => ({ document: { write: s => { dm += s; }, close() {} } });
    try { await printNotaDotMatrixHTML(); } finally { window.open = asli; }
    // pdf.js merapatkan spasi ganda ("Transfer Payment  :" → "Transfer Payment :")
    return { pdf: isi.items.map(i => i.str).join(' ').replace(/\s+/g, ' '), dm };
  });
  check('nota PDF: transfer ke BCA 1773 115 757 a/n CV. Langgeng Cipto Sejahtera, rekening lama tidak ada',
    rekening.pdf.includes('Transfer Payment : BCA 1773 115 757 a/n CV. Langgeng Cipto Sejahtera') && !/1772 645 206|Ayu Kusuma/.test(rekening.pdf), rekening.pdf.slice(0, 400));
  check('nota Dot Matrix: rekening transfer yang sama',
    rekening.dm.includes('Pembayaran Transfer:</strong> BCA 1773 115 757 a/n CV. Langgeng Cipto Sejahtera') && !/1772 645 206|Ayu Kusuma/.test(rekening.dm), rekening.dm.length);
  // Salin: clipboard di-stub supaya isinya bisa diperiksa
  await page.evaluate(() => { navigator.clipboard.write = async items => { const b = await items[0].getType('image/png'); window.__clip = { types: items[0].types, size: b.size }; }; });
  await page.click('#pdf-img-copy'); await page.waitForTimeout(800);
  const clip = await page.evaluate(() => window.__clip || null);
  check('nota: Salin gambar → clipboard image/png berisi gambar yang sama', clip?.types?.join() === 'image/png' && clip.size === buf.length, JSON.stringify(clip));
  check('nota: toast petunjuk tempel Ctrl+V', (await text(page, '#toast')).includes('Gambar disalin'));
  await shot(page, 'nota-pratinjau-1440.png');
  await page.evaluate(() => closePdfPreview()); await page.waitForTimeout(300);
  check('nota: tutup pratinjau melepas gambar', await page.evaluate(() => _pdfPreviewImage === null));
  // Dokumen lain (tanpa opsi image) tidak mendapat tombol gambar
  await page.evaluate(() => showPdfPreviewModal('about:blank', 'x.pdf')); await page.waitForTimeout(300);
  check('pratinjau tanpa opsi gambar: tanpa tombol gambar', (await page.locator('#pdf-img-send, #pdf-img-copy').count()) === 0);
  await ctx.close();
}
// HP: lembar bagikan sistem (di-stub). Gambar disiapkan di latar begitu pratinjau terbuka;
// share() yang ditolak Safari karena jeda → petunjuk ketuk lagi, ketukan kedua terkirim.
{
  const init = () => {
    window.__shared = []; window.__tolak = 1;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: d => Array.isArray(d?.files) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async d => {
      if (window.__tolak-- > 0) throw new DOMException('Butuh ketukan', 'NotAllowedError');
      window.__shared.push({ n: d.files.length, name: d.files[0].name, type: d.files[0].type, size: d.files[0].size, text: d.text });
    } });
  };
  const { ctx, page } = await open({ width: 390, label: 'nota-png-hp', init });
  await bukaNota(page);
  check('nota HP: tombol "Kirim gambar"', (await text(page, '#pdf-img-send')).includes('Kirim gambar'));
  await page.waitForFunction(() => _pdfPreviewImage?.blob, null, { timeout: 30000 });
  check('nota HP: gambar sudah disiapkan sebelum diketuk', await page.evaluate(() => _pdfPreviewImage.blob.type === 'image/png' && _pdfPreviewImage.blob.size > 10000));
  await page.click('#pdf-img-send'); await page.waitForTimeout(300);
  check('nota HP: share() ditolak → petunjuk ketuk sekali lagi, tanpa error', (await text(page, '#toast')).includes('ketuk "Kirim gambar" sekali lagi') && (await page.locator('#toast .toast-item.error').count()) === 0);
  await page.click('#pdf-img-send'); await page.waitForTimeout(300);
  const shared = await page.evaluate(() => window.__shared);
  check('nota HP: ketukan kedua → 1 berkas PNG Nota-LCS-2609-0031.png + teks', shared.length === 1 && shared[0].n === 1 && shared[0].type === 'image/png' && shared[0].name === 'Nota-LCS-2609-0031.png' && shared[0].text.includes('LCS-2609-0031'), JSON.stringify(shared));
  const lebar = await page.locator('#mo-pdf-preview .mft').evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  check('nota HP 390: semua tombol pratinjau muat (tanpa terpotong)', lebar.sw <= lebar.cw, JSON.stringify(lebar));
  check('nota HP 390: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'nota-pratinjau-390.png');
  await ctx.close();
}

// 11. Refund ke pelanggan + konfirmasi hapus pembayaran (order 901, DP Rp 3.000.000)
{
  const { ctx, page, log, bodies } = await open({ label: 'refund' });
  await go(page, 'penjualan', 1200);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(800);
  const tombol = page.locator('#mo-ord button', { hasText: 'Refund ke pelanggan' });
  check('refund: tombol tampil untuk order yang sudah dibayar', (await tombol.count()) >= 1);
  await tombol.first().click(); await page.waitForTimeout(300);
  await page.fill('#refund-nom', '500.000');
  await page.evaluate(() => csSetVal('refund-account-sel', ACCOUNTS[0].id));
  await page.fill('#refund-note', 'Ukuran dikecilkan');
  await page.locator('#refund-add-btn').click(); await page.waitForTimeout(300);
  check('refund: minta konfirmasi dulu', await page.locator('#mo-confirm').evaluate(el => el.classList.contains('on')));
  log.length = 0; bodies.length = 0;
  await page.locator('#conf-ok-btn').dblclick(); await page.waitForTimeout(1500);
  const posts = log.filter(l => l === `POST /orders/${id(901)}/payments`).length;
  const kirim = bodies.find(b => b.p === `/orders/${id(901)}/payments`)?.body || {};
  check('refund: klik ganda = 1 POST', posts === 1, `${posts} POST`);
  check('refund: body tipe refund, nominal & akun', kirim.tipe === 'refund' && kirim.nominal === 500000 && !!kirim.account_id && kirim.catatan === 'Ukuran dikecilkan', JSON.stringify(kirim));
  const det = await text(page, '#mo-ord');
  check('refund: baris Refund −Rp tampil, terbayar jadi bersih', /Refund/i.test(det) && det.includes('−Rp') && det.includes('2.500.000'), det.slice(0, 200));
  await shot(page, 'order-refund-1440.png');
  // Hapus pembayaran wajib konfirmasi — dulu satu tap langsung menghapus beserta jurnalnya
  log.length = 0;
  await page.locator('#mo-ord .od-pay-row button[aria-label="Hapus"]').first().click(); await page.waitForTimeout(300);
  check('hapus pembayaran: minta konfirmasi dulu', await page.locator('#mo-confirm').evaluate(el => el.classList.contains('on')) && !log.some(l => l.startsWith('DELETE ')));
  await page.locator('#mo-confirm .btn-ghost').click(); await page.waitForTimeout(300);
  check('hapus pembayaran: batal = tidak ada DELETE', !log.some(l => l.startsWith('DELETE ')));
  await ctx.close();
}
{
  const { ctx, page } = await open({ user: USERS.kasir, label: 'refund-kasir' });
  await go(page, 'penjualan', 1200);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(800);
  check('refund: kasir tanpa izin refund tidak melihat tombolnya', (await page.locator('#mo-ord button', { hasText: 'Refund ke pelanggan' }).count()) === 0);
  await ctx.close();
}

// 11b. Pembayaran tunai: uang dari pelanggan → kembalian (order 901, sisa Rp 3.000.000).
// Nominal yang dicatat = tagihan; uang diterima & kembalian hanya di catatan pembayaran.
for (const width of [1440, 390]) {
  const { ctx, page, log, bodies } = await open({ width, touch: width === 390, label: `tunai-${width}` });
  await go(page, 'penjualan', 1200);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(800);
  const pilihAkun = tipe => page.evaluate(t => {
    const akun = ACCOUNTS.find(a => a.tipe === t);
    csPick(document.getElementById('pay-account-sel').closest('.csel').querySelector(`.csel-item[data-val="${akun.id}"]`));
    return akun.id;
  }, tipe);
  const tampil = () => page.locator('#pay-tunai').evaluate(el => !el.hidden && getComputedStyle(el).display !== 'none');
  check(`tunai ${width}: kalkulator tersembunyi sebelum akun dipilih`, !(await tampil()));
  await pilihAkun('bank');
  check(`tunai ${width}: akun bank → tanpa kalkulator`, !(await tampil()));
  const kasId = await pilihAkun('kas');
  check(`tunai ${width}: akun kas → kalkulator tampil`, await tampil());
  await page.fill('#pay-nom', '2.973.500');
  const chip = await page.locator('#pay-tunai-cepat .pay-tunai-chip').allTextContents();
  check(`tunai ${width}: pilihan cepat "Uang pas" + pecahan di atas tagihan`, JSON.stringify(chip) === JSON.stringify(['Uang pas', '2.975.000', '2.980.000', '3.000.000']), JSON.stringify(chip));
  await page.fill('#pay-terima', '2.900.000');
  check(`tunai ${width}: uang kurang → "Uang kurang Rp 73.500"`, (await text(page, '#pay-kembalian')).replace(/\s+/g, ' ') === 'Uang kurang Rp 73.500', await text(page, '#pay-kembalian'));
  log.length = 0;
  await page.locator('#pay-add-btn').click(); await page.waitForTimeout(400);
  check(`tunai ${width}: uang kurang → tidak ada POST`, !log.some(l => l.startsWith('POST ')), log.join(','));
  await page.locator('#pay-tunai-cepat .pay-tunai-chip', { hasText: '3.000.000' }).click();
  check(`tunai ${width}: pilih 3.000.000 → kembalian Rp 26.500`, (await text(page, '#pay-kembalian')).replace(/\s+/g, ' ') === 'Kembalian Rp 26.500', await text(page, '#pay-kembalian'));
  check(`tunai ${width}: tanpa scroll samping`, (await overflowX(page)) <= 0);
  await shot(page, `order-tunai-kembalian-${width}.png`);
  log.length = 0; bodies.length = 0;
  await page.locator('#pay-add-btn').dblclick(); await page.waitForTimeout(1500);
  const kirim = bodies.filter(b => b.m === 'POST' && b.p === `/orders/${id(901)}/payments`);
  check(`tunai ${width}: ketukan ganda = 1 POST, nominal = tagihan, catatan uang & kembalian`, kirim.length === 1
    && JSON.stringify(kirim[0].body) === JSON.stringify({ tipe: 'pelunasan', nominal: 2973500, account_id: kasId, catatan: 'Tunai — diterima Rp 3.000.000, kembalian Rp 26.500' }), JSON.stringify(kirim));
  check(`tunai ${width}: toast menyebut kembalian`, (await text(page, '#toast')).includes('kembalian Rp 26.500'), await text(page, '#toast'));
  check(`tunai ${width}: riwayat bayar menampilkan catatan tunai`, (await text(page, '#mo-ord .od-pay-cat')).includes('diterima Rp 3.000.000'), await text(page, '#mo-ord'));
  // Sisa Rp 26.500. Uang pelanggan Rp 50.000 terlanjur diketik sebagai nominal → tawarkan hitung kembalian.
  await pilihAkun('kas');
  await page.fill('#pay-nom', '50.000');
  check(`tunai ${width}: nominal > sisa → peringatan + "Hitung kembalian"`, (await text(page, '#pay-kembalian')).includes('melebihi sisa tagihan Rp 26.500'), await text(page, '#pay-kembalian'));
  log.length = 0;
  await page.locator('#pay-add-btn').click(); await page.waitForTimeout(300);
  check(`tunai ${width}: simpan nominal > sisa tanpa uang diterima → konfirmasi, belum POST`,
    await page.locator('#mo-confirm').evaluate(el => el.classList.contains('on')) && !log.some(l => l.startsWith('POST ')), log.join(','));
  await page.locator('#mo-confirm .btn-ghost').click(); await page.waitForTimeout(300);
  await page.locator('#pay-kembalian button', { hasText: 'Hitung kembalian' }).click();
  const isi = await page.evaluate(() => [document.getElementById('pay-nom').value, document.getElementById('pay-terima').value]);
  check(`tunai ${width}: "Hitung kembalian" → nominal 26.500, uang diterima 50.000, kembalian Rp 23.500`,
    JSON.stringify(isi) === JSON.stringify(['26.500', '50.000']) && (await text(page, '#pay-kembalian')).replace(/\s+/g, ' ') === 'Kembalian Rp 23.500', JSON.stringify(isi) + ' ' + await text(page, '#pay-kembalian'));
  await ctx.close();
}

// 12. Tutup buku: default akhir bulan lalu (jam dikunci 8 Okt 2026); Buka Kembali hanya Admin
for (const [who, adminSaja] of [['admin', true], ['gaji', false]]) {
  const { ctx, page } = await open({ user: USERS[who], label: `tutup-buku-${who}` });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => switchKeuTab('laporan')); await page.waitForTimeout(600);
  await page.evaluate(() => switchLaporanTab('close-period')); await page.waitForTimeout(1200);
  check(`tutup buku (${who}): tanggal default 2026-09-30`, (await page.locator('#close-period-inp').inputValue()) === '2026-09-30');
  const reopen = await page.locator('#laporan-cont button', { hasText: 'Buka Kembali' }).count();
  check(`tutup buku (${who}): tombol Buka Kembali ${adminSaja ? 'tampil' : 'tersembunyi'}`, adminSaja ? reopen === 1 : reopen === 0);
  await ctx.close();
}

// 12b. Payroll bulanan berperiode 26 bulan lalu – 25 (pemilik 31 Okt 2026; dulu bulan kalender dengan
// absensi 26–25): modal Hitung memilih BULAN dan menampilkan periodenya; bulan yang periodenya belum
// selesai tidak bisa dihitung; payroll basi menolak Bayar.
{
  const { ctx, page, log, bodies } = await open({ label: 'payroll-25' });
  await go(page, 'hr', 1500);
  await page.evaluate(() => switchHrTab('payroll')); await page.waitForTimeout(500);
  const kartu = await text(page, '#hr-body');
  check('payroll basi: lencana "Perlu dihitung ulang" + alasannya', kartu.includes('Perlu dihitung ulang') && kartu.includes('Cuti disetujui'), kartu.slice(0, 200));
  check('payroll: "Payroll Bulanan September 2026 · 26 Agu – 25 Sep", tanpa rentang absensi terpisah',
    kartu.includes('Payroll Bulanan September 2026 · 26 Agu 2026 – 25 Sep 2026') && !kartu.includes('absensi 26 Agu'), kartu.slice(0, 200));
  const bayar = page.locator('.hr-pay-card', { hasText: 'Perlu dihitung ulang' }).locator('.hr-pay-actions button', { hasText: 'Bayar' });
  check('payroll basi: tombol Bayar nonaktif', await bayar.count() === 1 && await bayar.isDisabled());
  await page.evaluate(() => openPayrollCalcModal()); await page.waitForTimeout(700);
  check('modal Hitung: memuat tanggal tutup dari /hr/payroll/settings', log.some(l => l === 'GET /hr/payroll/settings'));
  const awal = await text(page, '#hr-pay-window');
  // Jam harness = 8 Okt: periode Oktober baru selesai 25 Okt → default September
  check('modal Hitung: default September (periode Oktober belum selesai)', await page.locator('#hr-pay-month').inputValue() === '2026-09-01', await page.locator('#hr-pay-month').inputValue());
  check('modal Hitung: "Periode 26 Agu – 25 Sep", bukan 1–30 Sep', awal.includes('Periode') && awal.includes('26 Agu 2026 – 25 Sep 2026') && !awal.includes('1 Sep 2026 – 30 Sep 2026'), awal);
  check('modal Hitung: September bisa dihitung', !(await page.locator('#hr-pay-calc-btn').isDisabled()));
  await shot(page, 'payroll-hitung-bulanan.png');
  await page.locator('#hr-pay-period .csel-trigger').click();
  await page.locator('.csel-dd.open .csel-item[data-val="2026-10-01"]').click(); await page.waitForTimeout(300);
  const okt = await text(page, '#hr-pay-window');
  check('modal Hitung: Oktober → periode 26 Sep – 25 Okt, baru selesai 25 Okt', okt.includes('26 Sep 2026 – 25 Okt 2026') && okt.includes('baru selesai 25 Okt 2026'), okt);
  check('modal Hitung: Oktober belum bisa dihitung (tombol nonaktif)', await page.locator('#hr-pay-calc-btn').isDisabled());
  const sambung = await page.evaluate(() => {
    const asli = _hrPayrolls;
    _hrPayrolls = [{ pay_cycle: 'monthly', period_start: '2026-11-26', period_end: '2026-12-23' }];
    try { return [hrPayPeriodFor('2027-01-01'), hrPayPeriodFor('2026-12-01')].map(p => `${p.from}/${p.to}`).join(' '); } finally { _hrPayrolls = asli; }
  });
  check('payroll custom: Januari menyambung 24 Des, Desember memakai payroll yang ada', sambung === '2026-12-24/2027-01-25 2026-11-26/2026-12-23', sambung);
  await page.locator('#m-hr-pay-period .csel-trigger').first().click();
  await page.locator('.csel-dd.open .csel-item[data-val="weekly"]').click(); await page.waitForTimeout(400);
  check('modal Hitung mingguan: pilihan tanggal + "Minggu ini"', await page.locator('#hr-pay-start').count() === 1 && (await text(page, '#hr-pay-period')).includes('Minggu ini'));
  await page.evaluate(() => cModal('m-hr-pay-period'));
  // Custom Payroll (pemilik 22 Des 2026): hitungan sama, tanggal bebas
  await page.locator('button', { hasText: /^Custom Payroll$/ }).click(); await page.waitForTimeout(700);
  const cus = await text(page, '#m-hr-pay-period');
  check('Custom Payroll: sambung sesudah payroll September, sampai hari ini', cus.includes('Gaji Oktober 2026') && cus.includes('26 Sep 2026 – 8 Okt 2026'), cus);
  await shot(page, 'custom-payroll.png');
  // Satu kalender: klik tanggal mulai lalu selesai
  const pilih = async (...tgl) => {
    await page.locator('#hr-pay-range-trigger').click(); await page.waitForTimeout(200);
    for (const t of tgl) {
      const hari = page.locator(`#dp-grid button[onclick*="${t}"]`);
      for (let n = 0; n < 3 && !(await hari.count()); n += 1) await page.locator('#dp-nav .dp-nav-btn').last().click();
      await hari.click(); await page.waitForTimeout(150); }
  };
  await pilih('2026-10-23');
  check('Custom Payroll: klik pertama menunggu tanggal selesai', (await text(page, '#dp-cal')).toLowerCase().includes('klik tanggal selesai') && await page.locator('#dp-cal.dp-open').count() === 1);
  await page.locator('#dp-grid button[onclick*="2026-10-05"]').click(); await page.waitForTimeout(150);
  check('Custom Payroll: urutan terbalik ditukar, tanggal belum lewat boleh dihitung', await page.locator('#dp-cal.dp-open').count() === 0 && await page.locator('#hr-pay-calc-btn').isEnabled()
    && (await text(page, '#hr-pay-window')).includes('5 Okt 2026 – 23 Okt 2026') && (await text(page, '#hr-pay-window')).includes('belum lewat dianggap masuk'), await text(page, '#hr-pay-window'));
  await page.locator('#hr-pay-range-trigger').click(); await page.waitForTimeout(250);
  check('Custom Payroll: hari di antara rentang ditandai', await page.locator('#dp-grid .dp-in').count() === 17 && await page.locator('#dp-grid .dp-sel').count() === 2);
  await shot(page, 'custom-rentang.png');
  await page.locator('#dp-nav .dp-nav-btn').first().click(); await page.waitForTimeout(100);
  await page.locator('#dp-grid button[onclick*="2026-09-26"]').click();
  await page.locator('#dp-nav .dp-nav-btn').last().click(); await page.waitForTimeout(100);
  await page.locator('#dp-grid button[onclick*="2026-10-07"]').click(); await page.waitForTimeout(200);
  check('Custom Payroll: rentang lintas bulan', (await text(page, '#hr-pay-window')).includes('26 Sep 2026 – 7 Okt 2026') && (await text(page, '#hr-pay-range-label')).includes('–'), await text(page, '#hr-pay-window'));
  check('Custom Payroll: kolom ketik mengikuti kalender', await page.locator('#hr-pay-ketik-start').inputValue() === '26/09/2026' && await page.locator('#hr-pay-ketik-end').inputValue() === '07/10/2026');
  const bacaan = await page.evaluate(() => ['26/11/2026', '26-11-26', '26112026', '26 Nov 2026', '1 agt 26', '5 oktober', '2026-11-26', '31/02/2026', '26/13/2026', 'abc', ''].map(hrBacaTanggal).join(','));
  check('Custom Payroll: format ketikan dikenali', bacaan === '2026-11-26,2026-11-26,2026-11-26,2026-11-26,2026-08-01,2026-10-05,2026-11-26,,,,', bacaan);
  await page.locator('#hr-pay-ketik-end').fill('31/02/2026');
  check('Custom Payroll: ketikan salah → tidak bisa dihitung', await page.locator('#hr-pay-calc-btn').isDisabled() && await page.locator('#hr-pay-sim-btn').isDisabled());
  await page.locator('#hr-pay-ketik-end').fill('9 okt 2026'); await page.locator('#hr-pay-ketik-end').blur(); await page.waitForTimeout(100);
  check('Custom Payroll: ketik sendiri → rapi, kalender ikut', await page.locator('#hr-pay-ketik-end').inputValue() === '09/10/2026' && (await text(page, '#hr-pay-range-label')).includes('9 Oktober 2026') && await page.locator('#hr-pay-calc-btn').isEnabled());
  await page.locator('#hr-pay-ketik-end').fill('07/10/2026'); await page.locator('#hr-pay-ketik-end').blur();
  await shot(page, 'custom-ketik.png');
  await page.evaluate(() => { const asli = URL.createObjectURL; URL.createObjectURL = b => { window._blobUji = b; return asli.call(URL, b); }; });
  const [tabPdf] = await Promise.all([ctx.waitForEvent('page', { timeout: 30000 }), page.locator('#hr-pay-sim-btn').click()]);
  await page.waitForFunction(() => window._blobUji, null, { timeout: 30000 });
  const pdfBuf = Buffer.from(await page.evaluate(async () => { const u = new Uint8Array(await window._blobUji.arrayBuffer()); let t = ''; for (const x of u) t += String.fromCharCode(x); return btoa(t); }), 'base64');
  if (OUT) fs.writeFileSync(path.join(OUT, 'simulasi.pdf'), pdfBuf);
  const isiPdf = pdfBuf.toString('latin1');
  check('Custom Payroll: Simulasi PDF di tab baru, isi per karyawan + total', isiPdf.startsWith('%PDF') && isiPdf.includes('Karyawan Sintetis A') && isiPdf.includes('4.950.000') && isiPdf.includes('Peringatan sintetis') && !!tabPdf, isiPdf.slice(0, 20));
  await tabPdf.close().catch(() => {});
  check('Custom Payroll: popup tetap terbuka sesudah simulasi', await page.locator('#hr-pay-calc-btn').isVisible());
  bodies.length = 0;
  await page.locator('#hr-pay-calc-btn').click(); await page.waitForTimeout(600);
  const kirim = bodies.find(b => b.p === '/hr/payroll/calculate')?.body || {};
  check('Custom Payroll: tanggal terkirim apa adanya', kirim.custom === true && kirim.lebih_awal === true && kirim.period_start === '2026-09-26' && kirim.period_end === '2026-10-07', JSON.stringify(kirim));
  await page.evaluate(() => cModal('m-hr-pay-calc'));
  await page.locator('button', { hasText: /^Custom Payroll$/ }).click(); await page.waitForTimeout(600);
  await page.locator('#m-hr-pay-period .csel-trigger').first().click();
  await page.locator('.csel-dd.open .csel-item[data-val="weekly"]').click(); await page.waitForTimeout(300);
  await pilih('2026-10-01', '2026-10-07');
  bodies.length = 0;
  await page.locator('#hr-pay-calc-btn').click(); await page.waitForTimeout(500);
  const minggu = bodies.find(b => b.p === '/hr/payroll/calculate')?.body || {};
  check('Custom Payroll mingguan: tanggal bebas terkirim', minggu.pay_cycle === 'weekly' && minggu.period_start === '2026-10-01' && minggu.period_end === '2026-10-07', JSON.stringify(minggu));
  await page.evaluate(() => cModal('m-hr-pay-calc'));
  // Parameter Payroll: lembur dari tombol Lembur di mesin (aturan 28 Okt 2026)
  await page.evaluate(() => openPayrollSettingsModal()); await page.waitForTimeout(600);
  check('Parameter Payroll: jam mulai lembur mesin 17:00 & jam kerja 8 dari settings',
    (await page.locator('#hr-set-ot-start').inputValue()) === '17:00' && (await page.locator('#hr-set-hours-day').inputValue()) === '8');
  await page.fill('#hr-set-ot-start', '');
  bodies.length = 0;
  await page.locator('#m-hr-pay-settings button[type="submit"]').click(); await page.waitForTimeout(600);
  const put = bodies.find(b => b.m === 'PUT' && b.p === '/hr/payroll/settings')?.body || {};
  check('Parameter Payroll: jam lembur dikosongkan → null (kembali ke SPKL), jam kerja ikut terkirim',
    put.overtime_start_time === null && put.payroll_hours_per_day === 8, JSON.stringify(put));
  await ctx.close();
}
// 12b2. Bayar gaji sebagian (pemilik 26 Nov 2026): kas belum cukup untuk semua → modal Bayar
// mencentang karyawan; sisanya lewat "Bayar Sisa". Payroll yang mulai dibayar terkunci (tanpa Hitung
// Ulang/Hapus), slip menyebut siapa yang sudah dibayar.
{
  const { ctx, page, log, bodies } = await open({ label: 'payroll-sebagian' });
  await go(page, 'hr', 1500);
  await page.evaluate(() => switchHrTab('payroll')); await page.waitForTimeout(500);
  const kartuMinggu = () => page.locator('.hr-pay-card', { hasText: 'Payroll Mingguan' });
  check('bayar sebagian: payroll mingguan final tampil dengan tombol Bayar', await kartuMinggu().locator('.hr-pay-actions button', { hasText: /^Bayar$/ }).count() === 1);
  await kartuMinggu().locator('.hr-pay-actions button', { hasText: /^Bayar$/ }).click(); await page.waitForTimeout(700);
  const kotak = page.locator('#hr-pay-pick input[data-pay-item]');
  check('modal Bayar: tiga karyawan, semua dicentang bawaan, urut nama',
    await kotak.count() === 3 && (await kotak.evaluateAll(b => b.every(x => x.checked)))
    && (await text(page, '#hr-pay-pick')).indexOf('Sintetis B') < (await text(page, '#hr-pay-pick')).indexOf('Sintetis D'), await text(page, '#hr-pay-pick'));
  check('modal Bayar: total & tombol = semua slip', (await text(page, '#hr-pay-total')) === 'Rp 1.950.000' && (await text(page, '#hr-pay-submit')) === 'Bayar Rp 1.950.000', await text(page, '#hr-pay-submit'));
  await page.locator('.hr-pay-pick', { hasText: 'Sintetis D' }).locator('input').uncheck(); await page.waitForTimeout(200);
  check('modal Bayar: hapus centang satu → total & tombol "2 dari 3 karyawan"',
    (await text(page, '#hr-pay-total')) === 'Rp 1.350.000' && (await text(page, '#hr-pay-submit')) === 'Bayar Rp 1.350.000 (2 dari 3 karyawan)', await text(page, '#hr-pay-submit'));
  await page.locator('.hr-pay-pick-hd .btn').click(); await page.waitForTimeout(150);
  check('modal Bayar: Kosongkan → tombol nonaktif, label jadi "Pilih semua"',
    await page.locator('#hr-pay-submit').isDisabled() && (await text(page, '.hr-pay-pick-hd .btn')) === 'Pilih semua');
  await page.locator('.hr-pay-pick-hd .btn').click(); await page.waitForTimeout(150);
  await page.locator('.hr-pay-pick', { hasText: 'Sintetis D' }).locator('input').uncheck(); await page.waitForTimeout(150);
  await page.evaluate(() => { const box = document.getElementById('hr-pay-account').closest('.csel'); box.querySelector('.csel-item').click(); });
  await shot(page, 'payroll-bayar-sebagian.png');
  bodies.length = 0;
  await page.locator('#hr-pay-submit').click(); await page.waitForTimeout(900);
  const bayar1 = bodies.find(b => b.m === 'POST' && b.p === '/hr/payroll/pr-w40/pay')?.body || {};
  check('Bayar sebagian: POST membawa item_ids karyawan yang dicentang saja',
    JSON.stringify([...(bayar1.item_ids || [])].sort()) === '["pi-w1","pi-w2"]' && Boolean(bayar1.account_id), JSON.stringify(bayar1));
  const kartu1 = await text(page, '.hr-pay-card:has-text("Payroll Mingguan")');
  check('kartu sesudah bayar sebagian: "Dibayar sebagian 2/3" + sisa Rp 600.000',
    kartu1.includes('Dibayar sebagian 2/3') && kartu1.includes('sisa Rp 600.000') && !kartu1.includes('Menunggu Pembayaran'), kartu1.slice(0, 240));
  const aksi1 = await kartuMinggu().locator('.hr-pay-actions button').allTextContents();
  check('kartu dibayar sebagian: Bayar Sisa + Batalkan Pembayaran, tanpa Hitung Ulang/Hapus',
    aksi1.includes('Bayar Sisa') && aksi1.includes('Batalkan Pembayaran') && !aksi1.includes('Hitung Ulang') && !aksi1.includes('Hapus'), aksi1.join(' | '));
  await kartuMinggu().locator('.hr-pay-head').click(); await page.waitForTimeout(300);
  const slipD = await text(page, '.hr-slip-box:has-text("Sintetis D")');
  const slipB = await text(page, '.hr-slip-box:has-text("Sintetis B")');
  check('slip: yang dibayar "dibayar 7 Okt 2026", yang belum "Belum dibayar"',
    /dibayar \d+ Okt 2026/.test(slipB) && slipD.includes('Belum dibayar'), `${slipB.slice(0, 90)} || ${slipD.slice(0, 90)}`);
  await kartuMinggu().locator('.hr-pay-actions button', { hasText: 'Bayar Sisa' }).click(); await page.waitForTimeout(700);
  check('modal Bayar Sisa: judul, satu karyawan bisa dicentang, dua sudah dibayar (nonaktif)',
    (await text(page, '#m-hr-pay .mtitle')) === 'Bayar Sisa Gaji' && await page.locator('#hr-pay-pick input[data-pay-item]').count() === 1
    && await page.locator('#hr-pay-pick .is-paid input:disabled').count() === 2 && (await text(page, '#hr-pay-submit')) === 'Bayar Rp 600.000', await text(page, '#m-hr-pay'));
  await page.evaluate(() => { const box = document.getElementById('hr-pay-account').closest('.csel'); box.querySelector('.csel-item').click(); });
  bodies.length = 0;
  await page.locator('#hr-pay-submit').click(); await page.waitForTimeout(900);
  const bayar2 = bodies.find(b => b.m === 'POST' && b.p === '/hr/payroll/pr-w40/pay')?.body || {};
  check('Bayar Sisa: item_ids = slip yang tersisa', JSON.stringify(bayar2.item_ids) === '["pi-w3"]', JSON.stringify(bayar2));
  const kartu2 = await text(page, '.hr-pay-card:has-text("Payroll Mingguan")');
  check('sesudah Bayar Sisa: "Sudah Dibayar", tanpa lencana sebagian', kartu2.includes('Sudah Dibayar') && !kartu2.includes('Dibayar sebagian'), kartu2.slice(0, 200));
  check('bayar sebagian: tanpa request selain GET + dua POST pay', !log.some(l => /^(PUT|DELETE) \/hr\/payroll/.test(l)) && log.filter(l => l === 'POST /hr/payroll/pr-w40/pay').length === 2);
  await ctx.close();
}
{
  // HP: modal Bayar dengan daftar centang tidak menggulir ke samping
  const { ctx, page } = await open({ label: 'payroll-sebagian-hp', width: 390, touch: true });
  await go(page, 'hr', 1500);
  await page.evaluate(() => switchHrTab('payroll')); await page.waitForTimeout(500);
  await page.evaluate(() => openPayPayrollModal('pr-w40')); await page.waitForTimeout(700);
  const baris = await page.locator('.hr-pay-pick').first().boundingBox();
  check('[390] modal Bayar: baris karyawan ≥ 40px, tanpa scroll samping', baris && baris.height >= 40 && await overflowX(page) <= 0, JSON.stringify(baris));
  await shot(page, 'payroll-bayar-sebagian-390.png');
  await ctx.close();
}
// 12b2b. Kirim slip ke WhatsApp (pemilik 26 Nov 2026, slip-wa.js): tombol di payroll final, modal centang
// (yang sudah terkirim tidak dicentang, tanpa nomor nonaktif), POST item_ids (+ ulang), hasil, status di slip.
{
  const { ctx, page, log, bodies } = await open({ label: 'payroll-slip-wa' });
  await go(page, 'hr', 1500);
  await page.evaluate(() => switchHrTab('payroll')); await page.waitForTimeout(500);
  const kartuMinggu = () => page.locator('.hr-pay-card', { hasText: 'Payroll Mingguan' });
  check('slip WA: tombol "Kirim Slip WA" di payroll final; tidak di payroll yang perlu dihitung ulang',
    await kartuMinggu().locator('.hr-pay-actions button', { hasText: 'Kirim Slip WA' }).count() === 1
    && await page.locator('.hr-pay-card', { hasText: 'Perlu dihitung ulang' }).locator('button', { hasText: 'Kirim Slip WA' }).count() === 0);
  await kartuMinggu().locator('.hr-pay-actions button', { hasText: 'Kirim Slip WA' }).click(); await page.waitForTimeout(700);
  check('slip WA: modal memuat GET /hr/payroll/pr-w40/slip-wa', log.includes('GET /hr/payroll/pr-w40/slip-wa'));
  const isi = await text(page, '#hr-slipwa-pick');
  const kotak = page.locator('#hr-slipwa-pick input[data-slip-item]');
  check('slip WA: 2 karyawan bernomor bisa dicentang, tanpa nomor nonaktif + alasannya, nomor tampil 08…',
    await kotak.count() === 2 && await page.locator('#hr-slipwa-pick .is-paid input:disabled').count() === 1
    && isi.includes('Nomor WhatsApp belum diisi') && isi.includes('081111111111'), isi);
  check('slip WA: yang sudah dibaca tidak dicentang bawaan; tombol "Kirim 1 slip"',
    !(await page.locator('.hr-pay-pick', { hasText: 'Sintetis B' }).locator('input').isChecked())
    && await page.locator('.hr-pay-pick', { hasText: 'Sintetis C' }).locator('input').isChecked()
    && (await text(page, '#hr-slipwa-submit')) === 'Kirim 1 slip', await text(page, '#hr-slipwa-submit'));
  await page.locator('.hr-pay-pick', { hasText: 'Sintetis B' }).locator('input').check(); await page.waitForTimeout(150);
  check('slip WA: centang yang sudah terkirim → "Kirim 2 slip (termasuk kirim ulang)"', (await text(page, '#hr-slipwa-submit')) === 'Kirim 2 slip (termasuk kirim ulang)', await text(page, '#hr-slipwa-submit'));
  await shot(page, 'payroll-slip-wa.png');
  bodies.length = 0;
  await page.locator('#hr-slipwa-submit').click(); await page.waitForTimeout(900);
  const kirim = bodies.find(b => b.m === 'POST' && b.p === '/hr/payroll/pr-w40/slip-wa')?.body || {};
  check('slip WA: POST item_ids terpilih + ulang:true', JSON.stringify([...(kirim.item_ids || [])].sort()) === '["pi-w1","pi-w2"]' && kirim.ulang === true, JSON.stringify(kirim));
  const hasil = await text(page, '#hr-slipwa-hasil');
  check('slip WA: hasil per karyawan "Terkirim"', (hasil.match(/Terkirim/g) || []).length === 2 && (await text(page, '#m-hr-slipwa .hr-quota')).includes('2 terkirim'), hasil);
  await page.evaluate(() => cModal('m-hr-slipwa')); await page.waitForTimeout(300);
  await kartuMinggu().locator('.hr-pay-head').click(); await page.waitForTimeout(300);
  const slipC = await text(page, '.hr-slip-box:has-text("Sintetis C")');
  const slipD = await text(page, '.hr-slip-box:has-text("Sintetis D")');
  check('slip WA: kartu slip menampilkan status WA terakhir, yang belum pernah dikirim tanpa status', slipC.includes('WA terkirim') && !slipD.includes('WA '), `${slipC.slice(0, 120)} || ${slipD.slice(0, 120)}`);
  check('slip WA: tanpa request tulis lain', !log.some(l => /^(PUT|DELETE) \/hr\//.test(l)) && log.filter(l => l.startsWith('POST /hr/payroll/pr-w40/slip-wa')).length === 1);
  // Nomor WA di profil karyawan: dikirim apa adanya (Worker menormalkan), salah format → ditolak di form
  await page.evaluate(() => switchHrTab('employees')); await page.waitForTimeout(400);
  await page.evaluate(() => openEmployeeModal('00000000-0000-4000-8000-000000000302')); await page.waitForTimeout(500);
  check('Form karyawan: kolom No. WhatsApp ada', await page.locator('#hr-emp-wa').count() === 1);
  await page.fill('#hr-emp-wa', '12345');
  bodies.length = 0;
  await page.locator('#m-hr-emp button[type="submit"]').click(); await page.waitForTimeout(500);
  check('Form karyawan: No. WhatsApp salah → ditolak, tidak terkirim', !bodies.some(b => b.m === 'PUT') && (await text(page, '#toast')).includes('WhatsApp tidak valid'), await text(page, '#toast'));
  await page.fill('#hr-emp-wa', '0812-3456-7890');
  await page.locator('#m-hr-emp button[type="submit"]').click(); await page.waitForTimeout(600);
  const simpanWa = bodies.find(b => b.m === 'PUT' && b.p.startsWith('/hr/employees/'))?.body || {};
  check('Form karyawan: No. WhatsApp ikut tersimpan', simpanWa.whatsapp === '0812-3456-7890', JSON.stringify(simpanWa));
  await ctx.close();
}
{
  const { ctx, page } = await open({ label: 'payroll-slip-wa-hp', width: 390, touch: true });
  await go(page, 'hr', 1500);
  await page.evaluate(() => switchHrTab('payroll')); await page.waitForTimeout(500);
  await page.evaluate(() => openSlipWaModal('pr-w40')); await page.waitForTimeout(700);
  const baris = await page.locator('#hr-slipwa-pick .hr-pay-pick').first().boundingBox();
  check('[390] modal Kirim Slip WA: baris ≥ 40px, tanpa scroll samping', baris && baris.height >= 40 && await overflowX(page) <= 0, JSON.stringify(baris));
  await shot(page, 'payroll-slip-wa-390.png');
  await ctx.close();
}
// 12b3. Absen selfie (pemilik 26 Nov 2026): kartu "Absen Hari Ini" di HR (karyawan), kamera + lokasi →
// multipart ke Worker; bukan Wi-Fi kantor → ditolak di modal; pengelola: tab Selfie + modal aturan.
{
  const selfie = { aktif: true, wifi: true, taps: [] };
  const { ctx, page, log } = await open({ label: 'selfie-hp', width: 390, touch: true, user: USERS.staf, selfie });
  await ctx.grantPermissions(['geolocation', 'camera'], { origin: 'https://erp.test' });
  await ctx.setGeolocation({ latitude: -7.6299, longitude: 111.524, accuracy: 18 });
  await go(page, 'hr', 1500);
  const kartu = await text(page, '#hr-selfie');
  check('selfie: kartu "Absen Hari Ini" + Wi-Fi kantor untuk karyawan bertaut profil', kartu.includes('Absen Hari Ini') && kartu.includes('Wi-Fi kantor') && kartu.includes('Masuk'), kartu);
  check('selfie: belum absen → Absen Masuk tombol utama', await page.locator('#hr-selfie [data-selfie-jenis="masuk"].btn-acc').count() === 1);
  check('selfie: sebelum 17.00 tombol Selesai Lembur tidak tampil', await page.locator('#hr-selfie [data-selfie-jenis="lembur"]').count() === 0);
  const tombol = await page.locator('#hr-selfie [data-selfie-jenis="masuk"]').boundingBox();
  check('[390] selfie: tombol absen ≥ 44px, tanpa scroll samping', tombol && tombol.height >= 44 && await overflowX(page) <= 0, JSON.stringify(tombol));
  await shot(page, 'selfie-kartu-390.png');
  await page.locator('#hr-selfie [data-selfie-jenis="masuk"]').click();
  await page.waitForFunction(() => !document.getElementById('selfie-ambil')?.disabled, null, { timeout: 8000 }).catch(() => {});
  check('selfie: kamera depan menyala (tombol Ambil Foto aktif)', await page.locator('#selfie-ambil').isEnabled().catch(() => false));
  await page.waitForFunction(() => /didapat/.test(document.getElementById('selfie-lokasi')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  check('selfie: lokasi didapat (±18 m)', (await text(page, '#selfie-lokasi')).includes('±18 m'), await text(page, '#selfie-lokasi'));
  await shot(page, 'selfie-kamera-390.png');
  await page.locator('#selfie-ambil').click(); await page.waitForTimeout(400);
  check('selfie: pratinjau foto + Kirim Absen Masuk / Ulangi', await page.locator('#selfie-preview:not([hidden])').count() === 1 && (await text(page, '#selfie-cam-actions')).includes('Kirim Absen Masuk') && (await text(page, '#selfie-cam-actions')).includes('Ulangi'));
  await page.locator('#selfie-kirim').click(); await page.waitForTimeout(900);
  const k1 = selfie.kiriman?.[0] || {};
  check('selfie: multipart jenis=masuk + foto JPEG + lat/lng/akurasi + client_ref', k1.jenis === 'masuk' && k1.jpeg && Number(k1.lat) === -7.6299 && Number(k1.lng) === 111.524 && Number(k1.akurasi) === 18 && /^[0-9a-f-]{36}$/.test(k1.client_ref || ''), JSON.stringify(k1));
  check('selfie: hasil "Masuk tercatat 10.00" + Wi-Fi kantor & di area', /Masuk tercatat 10\.00/.test(await text(page, '#selfie-result')) && (await text(page, '#selfie-result')).includes('Di area kantor (12 m)'), await text(page, '#selfie-result'));
  check('selfie: kamera dimatikan sesudah terkirim', await page.evaluate(() => !_selfieCam?.stream));
  await page.locator('#selfie-cam-actions .btn', { hasText: 'Selesai' }).click(); await page.waitForTimeout(500);
  const kartu2 = await text(page, '#hr-selfie');
  check('selfie: kartu memperbarui jam masuk, tombol utama pindah ke Pulang', kartu2.includes('10.00') && await page.locator('#hr-selfie [data-selfie-jenis="pulang"].btn-acc').count() === 1, kartu2);
  // Bukan Wi-Fi kantor: kartu memberi tahu, kiriman ditolak dengan pesan di modal (bukan hilang)
  selfie.wifi = false;
  await page.evaluate(() => selfieRenderCard(document.getElementById('hr-selfie'))); await page.waitForTimeout(400);
  check('selfie: bukan Wi-Fi kantor → lencana + petunjuk matikan data seluler', (await text(page, '#hr-selfie')).includes('Bukan Wi-Fi kantor') && (await text(page, '#hr-selfie')).includes('matikan data seluler'));
  await page.locator('#hr-selfie [data-selfie-jenis="pulang"]').click();
  await page.waitForFunction(() => !document.getElementById('selfie-ambil')?.disabled, null, { timeout: 8000 }).catch(() => {});
  await page.locator('#selfie-ambil').click(); await page.waitForTimeout(300);
  await page.locator('#selfie-kirim').click(); await page.waitForTimeout(800);
  check('selfie: ditolak server → pesan Wi-Fi kantor di modal + "Coba Kirim Lagi"', (await text(page, '#selfie-result')).includes('Wi-Fi kantor') && (await text(page, '#selfie-kirim')).includes('Coba Kirim Lagi'), await text(page, '#selfie-result'));
  await page.evaluate(() => cModal('mo-selfie')); await page.waitForTimeout(200);
  check('selfie: tutup modal → kamera mati', await page.evaluate(() => !_selfieCam?.stream));
  check('selfie: karyawan tidak memanggil rute pengelola', !log.some(l => /selfie\/(list|config|networks)/.test(l)));
  await ctx.close();
}
{
  // Belum diaktifkan HR → kartu tidak tampil sama sekali
  const { ctx, page } = await open({ label: 'selfie-nonaktif', width: 390, touch: true, user: USERS.staf, selfie: { aktif: false, wifi: true, taps: [] } });
  await go(page, 'hr', 1500);
  check('selfie nonaktif: kartu tidak tampil', (await page.locator('#hr-selfie').innerHTML()).trim() === '');
  await ctx.close();
}
{
  // Pengelola absensi: tab Selfie (foto lewat Worker), modal aturan + jaringan kantor
  const selfie = {
    aktif: true, wifi: true, taps: [],
    aturan: { aktif: true, lat: -7.6298, lng: 111.5239, radius_m: 150, wifi_wajib: true, lokasi_wajib: false },
    jaringan: [{ jaringan: '203.0.113.7', agent_seen_at: '2026-10-08T02:50:00Z', admin_at: null, catatan: null, berlaku: true }],
    list: [
      { id: id(801), employee_id: id(302), nama: 'Dewi Produksi', jenis: 'masuk', waktu: '2026-10-08T01:03:00Z', wifi_ok: true, lokasi_ok: true, jarak_m: 12, akurasi_m: 15, peringatan: [], ada_foto: true },
      { id: id(802), employee_id: id(303), nama: 'Rudi Harian', jenis: 'masuk', waktu: '2026-10-08T01:20:00Z', wifi_ok: true, lokasi_ok: false, jarak_m: 640, akurasi_m: 30, peringatan: ['Di luar area kantor (640 m, batas 150 m)'], ada_foto: false },
    ],
  };
  const { ctx, page, bodies } = await open({ label: 'selfie-admin', selfie });
  await go(page, 'absensi', 1500);
  check('selfie admin: tab Selfie tampil', await page.locator('#att-tabs [data-tab="selfie"]:not([hidden])').count() === 1);
  await page.locator('#att-tabs [data-tab="selfie"]').click(); await page.waitForTimeout(900);
  const daftar = await text(page, '#att-body');
  check('selfie admin: daftar per tap (nama, jam, Wi-Fi, jarak, peringatan, foto dihapus)',
    daftar.includes('Dewi Produksi') && daftar.includes('Masuk 08.03') && daftar.includes('Wi-Fi kantor') && daftar.includes('12 m') && daftar.includes('640 m') && daftar.includes('Di luar area kantor') && daftar.includes('Foto dihapus'), daftar);
  await page.waitForTimeout(300);
  check('selfie admin: thumbnail dimuat lewat Worker (blob)', /^blob:/.test(await page.locator('[data-selfie-foto] img').first().getAttribute('src').catch(() => '') || ''));
  await page.fill('#att-search', 'rudi'); await page.waitForTimeout(200);
  check('selfie admin: cari nama menyaring daftar', (await text(page, '#att-body')).includes('Rudi Harian') && !(await text(page, '#att-body')).includes('Dewi Produksi'));
  await page.fill('#att-search', ''); await page.evaluate(() => onAttendanceSearch('')); await page.waitForTimeout(300);
  await page.locator('[data-selfie-foto]').first().click(); await page.waitForTimeout(400);
  check('selfie admin: klik thumbnail → foto besar', await page.locator('#mo-selfie-foto.on .selfie-foto-besar').count() === 1);
  await page.evaluate(() => cModal('mo-selfie-foto'));
  await shot(page, 'selfie-tab-admin.png');
  check('selfie admin: tombol "Atur Absen Selfie" di dalam tab', await page.locator('#att-body button', { hasText: 'Atur Absen Selfie' }).isVisible());
  await page.locator('#att-body button', { hasText: 'Atur Absen Selfie' }).click(); await page.waitForTimeout(700);
  const cfg = await text(page, '#selfie-config-body');
  check('selfie aturan: centang sesuai, jaringan agent "perangkat ini", tombol daftar nonaktif', await page.locator('#sc-aktif').isChecked() && await page.locator('#sc-wifi').isChecked() && !(await page.locator('#sc-lokasi').isChecked())
    && cfg.includes('203.0.113.7') && cfg.includes('perangkat ini') && cfg.includes('PC agent absensi') && cfg.includes('sudah terdaftar'), cfg);
  await page.fill('#sc-radius', '200');
  await shot(page, 'selfie-aturan.png');
  bodies.length = 0;
  await page.locator('#mo-selfie-config button[type="submit"]').click(); await page.waitForTimeout(600);
  const put = bodies.find(b => b.m === 'PUT' && b.p === '/attendance/selfie/config')?.body || {};
  check('selfie aturan: Simpan → PUT {aktif, wifi_wajib, lokasi_wajib, lat, lng, radius_m}', put.aktif === true && put.wifi_wajib === true && put.lokasi_wajib === false && put.lat === -7.6298 && put.lng === 111.5239 && put.radius_m === 200, JSON.stringify(put));
  await ctx.close();
}
// Tarif harian (keputusan pemilik 28 Okt 2026): daftar "Rp 75.000/hari", form Dasar Gaji → daily_rate,
// no work no pay di modal cuti, kuota cuti profil baru otomatis
{
  const { ctx, page, bodies } = await open({ label: 'hr-tarif-harian' });
  await go(page, 'hr', 1500);
  const daftar = await text(page, '#hr-body');
  check('Karyawan: pekerja harian tampil "Rp 75.000/hari", gaji bulanan tetap angka bulanan',
    daftar.includes('Rp 75.000/hari') && daftar.includes('Rp 3.200.000') && !daftar.includes('Rp 3.200.000/hari'), daftar.slice(0, 300));
  await page.evaluate(() => openEmployeeModal('00000000-0000-4000-8000-000000000303')); await page.waitForTimeout(500);
  // Kolom uang tampil berformat ribuan (ui-controls); getter `value` milik app mengembalikan angka bersih
  check('Form karyawan harian: Dasar Gaji "Tarif harian", label Rp/hari, isi 75.000',
    (await page.locator('#hr-emp-basis').inputValue()) === 'daily' && (await text(page, '#hr-emp-basic-lbl')) === 'Tarif Harian (Rp/hari)'
      && (await page.locator('#hr-emp-basic').inputValue()) === '75.000');
  await page.fill('#hr-emp-basic', '90000');
  bodies.length = 0;
  await page.locator('#m-hr-emp button[type="submit"]').click(); await page.waitForTimeout(600);
  const simpan = bodies.find(b => b.m === 'PUT' && b.p.startsWith('/hr/employees/'))?.body || {};
  check('Form karyawan harian: simpan → daily_rate 90000, basic_salary 0', simpan.daily_rate === 90000 && simpan.basic_salary === 0, JSON.stringify(simpan));
  // Tunjangan absensi per karyawan (pemilik 7 Nov 2026): bawaan Dapat → "Tidak dapat" ikut terkirim false
  check('Form karyawan: simpan tanpa mengubah Tunjangan Absensi → tunjangan_absensi true', simpan.tunjangan_absensi === true, JSON.stringify(simpan));
  await page.evaluate(() => openEmployeeModal('00000000-0000-4000-8000-000000000303')); await page.waitForTimeout(500);
  await page.locator('#m-hr-emp .csel:has(#hr-emp-tunj-abs) .csel-trigger').click();
  await page.locator('.csel-dd.open .csel-item[data-val="tidak"]').click(); await page.waitForTimeout(150);
  bodies.length = 0;
  await page.locator('#m-hr-emp button[type="submit"]').click(); await page.waitForTimeout(600);
  const tanpaTunj = bodies.find(b => b.m === 'PUT' && b.p.startsWith('/hr/employees/'))?.body || {};
  check('Form karyawan: Tunjangan Absensi "Tidak dapat" → tunjangan_absensi false', tanpaTunj.tunjangan_absensi === false, JSON.stringify(tanpaTunj));
  // Ganti ke gaji bulanan: label ikut, tarif dikosongkan
  await page.evaluate(() => openEmployeeModal('00000000-0000-4000-8000-000000000302')); await page.waitForTimeout(500);
  check('Form karyawan bulanan: Dasar Gaji "Gaji bulanan", label Rp/bln',
    (await page.locator('#hr-emp-basis').inputValue()) === 'monthly' && (await text(page, '#hr-emp-basic-lbl')) === 'Gaji Pokok (Rp/bln)');
  await page.locator('#m-hr-emp .csel-trigger', { hasText: 'Gaji bulanan' }).click();
  await page.locator('.csel-dd.open .csel-item[data-val="daily"]').click(); await page.waitForTimeout(200);
  check('Form: pilih Tarif harian → label berubah Rp/hari', (await text(page, '#hr-emp-basic-lbl')) === 'Tarif Harian (Rp/hari)');
  bodies.length = 0;
  await page.locator('#m-hr-emp button[type="submit"]').click(); await page.waitForTimeout(500);
  check('Form: gaji sebulan (3,2 jt) tertinggal di kolom tarif harian → ditolak, tidak terkirim',
    !bodies.some(b => b.m === 'PUT') && (await page.locator('#m-hr-emp').isVisible()));
  // No work no pay & kuota cuti otomatis (pemilik 28 Okt 2026)
  const kuotaHarian = await page.evaluate(() => hrLeaveQuotaHtml('00000000-0000-4000-8000-000000000303'));
  check('Cuti: pekerja harian → "dibayar per hari", tanpa sisa kuota', kuotaHarian.includes('dibayar per hari') && !kuotaHarian.includes('Sisa kuota'), kuotaHarian);
  await page.evaluate(() => cModal('m-hr-emp')); await page.waitForTimeout(300);
  await page.evaluate(() => openEmployeeModal()); await page.waitForTimeout(500);
  check('Profil baru: kuota cuti kosong bertanda "Otomatis"',
    (await page.locator('#hr-emp-quota').inputValue()) === '' && (await page.locator('#hr-emp-quota').getAttribute('placeholder')) === 'Otomatis');
  await page.fill('#hr-emp-nama', 'Karyawan Baru Uji');
  await page.fill('#hr-emp-basic', '1500000');
  bodies.length = 0;
  await page.locator('#m-hr-emp button[type="submit"]').click(); await page.waitForTimeout(600);
  const baru = bodies.find(b => b.m === 'POST' && b.p === '/hr/employees')?.body || {};
  check('Profil baru: kuota kosong tidak dikirim — Worker menghitung dari bulan masuk',
    baru.nama === 'Karyawan Baru Uji' && baru.basic_salary === 1500000 && !('leave_quota' in baru), JSON.stringify(baru));
  await ctx.close();
}
{
  const { ctx, page } = await open({ label: 'agent-python' });
  await go(page, 'absensi', 1200);
  await page.evaluate(() => showLocalAgentInfoModal()); await page.waitForTimeout(400);
  const panduan = await text(page, '#m-agent-info');
  check('panduan agent: hanya Python tanpa pyzk — agent Node tidak ditawarkan',
    panduan.includes('pip install requests') && !panduan.includes('pyzk') && panduan.includes('attendance-agent.py') && !panduan.includes('node scripts/attendance-agent.js'), panduan.slice(0, 200));
  check('panduan agent: satu perintah pemasang PowerShell',
    panduan.includes('irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex') && panduan.includes('LacosAbsensi\\agent.log'), panduan.slice(0, 300));
  await ctx.close();
}

// 12c. Kalender Libur: libur nasional SKB dicentang per tanggal (cuti bersama & hari libur rutin
//      tidak dicentang bawaan), satu PUT massal; rentang tanggal untuk libur perusahaan;
//      laporan harian di tanggal libur menyebut liburnya. Tanpa izin kelola: baca saja.
{
  const { ctx, page, bodies, log } = await open({ label: 'kalender-libur' });
  await go(page, 'absensi', 1200);
  await page.locator('#page-absensi button:has-text("Kalender Libur")').click();
  await page.waitForSelector('#m-att-calendar.on #att-cal-nasional');
  const pilihan = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#att-cal-nasional input[data-nasional]')]
    .map(el => [el.dataset.nasional, { cek: el.checked, mati: el.disabled, teks: el.closest('label').textContent.replace(/\s+/g, ' ').trim() }])));
  const awal = await pilihan();
  const libur2026 = liburNasional(2026).hari;
  const minggu = t => new Date(`${t}T12:00:00Z`).getUTCDay() === 0;
  const harusDicentang = libur2026.filter(h => h.jenis === 'libur' && !minggu(h.tanggal) && h.tanggal !== '2026-12-24').map(h => h.tanggal);
  check('Kalender Libur: semua tanggal SKB 2026 tampil', Object.keys(awal).length === libur2026.length, Object.keys(awal).length);
  check('Kalender Libur: bawaan = libur nasional di hari kerja; cuti bersama, Minggu, dan "Ditetapkan masuk" tidak',
    Object.entries(awal).filter(([, v]) => v.cek).map(([k]) => k).join() === harusDicentang.join()
      && awal['2026-02-16'].teks.includes('Cuti bersama') && awal['2026-04-05'].teks.includes('Libur rutin') && awal['2026-12-24'].teks.includes('Ditetapkan masuk'),
    JSON.stringify(Object.entries(awal).filter(([, v]) => v.cek).map(([k]) => k)));
  await page.locator('#m-att-calendar button:has-text("Terapkan yang dicentang")').click();
  await page.waitForTimeout(500);
  const massal = bodies.filter(b => b.m === 'PUT' && b.p === '/attendance/calendar/bulk');
  check('Kalender Libur: satu PUT massal berisi tanggal tercentang + nama SKB',
    massal.length === 1 && massal[0].body.days.map(d => d.calendar_date).join() === harusDicentang.join()
      && massal[0].body.days.every(d => d.day_type === 'holiday') && massal[0].body.days[0].name === 'Tahun Baru 2026 Masehi',
    JSON.stringify(massal[0]?.body?.days?.slice(0, 2)));
  const sesudah = await pilihan();
  check('Kalender Libur: sesudah diterapkan → "Sudah", terkunci, daftar tahun ini bertambah',
    harusDicentang.every(t => sesudah[t].mati && sesudah[t].teks.includes('Sudah'))
      && (await text(page, '#m-att-calendar')).includes(`Daftar 2026 (${harusDicentang.length + 1})`));
  // Libur perusahaan beberapa hari = satu rentang
  await page.evaluate(() => { dpSetVal('att-cal-from', '2026-12-28'); dpSetVal('att-cal-to', '2026-12-31'); document.getElementById('att-cal-name').value = 'Libur akhir tahun'; });
  await page.locator('#att-cal-save').click();
  await page.waitForTimeout(500);
  const rentang = bodies.filter(b => b.m === 'PUT' && b.p === '/attendance/calendar/bulk')[1]?.body?.days || [];
  check('Kalender Libur: rentang 28–31 Des = 4 tanggal dalam satu PUT',
    rentang.map(d => d.calendar_date).join() === '2026-12-28,2026-12-29,2026-12-30,2026-12-31' && rentang.every(d => d.name === 'Libur akhir tahun'), JSON.stringify(rentang));
  // HP: baris tidak meluber
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const luber = await page.evaluate(() => { const m = document.querySelector('#m-att-calendar .modal'); return m.scrollWidth - m.clientWidth; });
  check('[HP] Kalender Libur: tanpa gulir samping', luber <= 0, luber);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Tahun depan: daftar SKB 2027
  await page.locator('#m-att-calendar button[title="Tahun berikutnya"]').click();
  await page.waitForTimeout(500);
  check('Kalender Libur: tahun berikutnya memuat SKB 2027',
    log.includes('GET /attendance/calendar/nasional') && Object.keys(await pilihan()).length === liburNasional(2027).hari.length && (await text(page, '#m-att-calendar')).includes('1205/3/2'));
  await page.evaluate(() => cModal('m-att-calendar'));
  // Laporan harian di tanggal libur
  await page.evaluate(() => { _attTab = 'daily'; dpSetVal('att-date', '2026-12-25'); return loadAttendance(); });
  await page.waitForTimeout(400);
  check('Absensi harian: tanggal libur menyebut liburnya, bukan "Belum Ada Data"',
    (await text(page, '#att-body')).includes('Libur — Hari Raya Natal'), (await text(page, '#att-body')).slice(0, 120));
  // Satu tap masuk yang telat = Belum Lengkap, tapi jam masuknya tetap oranye + "Telat N mnt"
  //   (dulu hijau seperti tepat waktu karena warnanya hanya mengikuti status Telat)
  await page.evaluate(() => { dpSetVal('att-date', '2026-10-07'); return loadAttendance(); });
  await page.waitForTimeout(400);
  const pil = await page.evaluate(() => [...document.querySelectorAll('#att-body tbody tr')].map(tr => ({
    nama: tr.querySelector('.att-emp-cell .u-fw700')?.textContent, pill: tr.querySelector('.att-time-pill')?.className, teks: tr.textContent })));
  const telat = pil.find(r => r.nama === 'Telat Satu Tap'); const tepat = pil.find(r => r.nama === 'Tepat Satu Tap');
  check('Absensi harian: satu tap masuk telat → jam masuk oranye + "Telat 31 mnt"; tepat waktu tetap hijau',
    /\blate\b/.test(telat?.pill || '') && telat.teks.includes('Telat 31 mnt') && /\bin\b/.test(tepat?.pill || '') && !tepat.teks.includes('Telat'), JSON.stringify(pil));
  // Kebijakan: kalender pindah ke modal sendiri
  await page.evaluate(() => openAttendancePolicyModal()); await page.waitForTimeout(400);
  check('Kebijakan: tautan Kalender Libur, form kalender lama tidak ada',
    await page.locator('#m-att-policy button:has-text("Kalender Libur")').isVisible() && !(await page.locator('#att-policy-date').count()));
  // Dasar potongan telat (pemilik 5 Nov 2026): gaji pokok per menit → tarif tetap nonaktif
  const telatPokok = await page.evaluate(() => ({
    basis: document.getElementById('att-policy-late-basis').value, rate: document.getElementById('att-policy-late-rate').disabled,
    hint: document.getElementById('att-policy-late-hint').textContent,
  }));
  check('Kebijakan: potongan telat "dari gaji pokok per menit", tarif tetap nonaktif, rumusnya disebut',
    telatPokok.basis === 'gaji_pokok' && telatPokok.rate && telatPokok.hint.includes('hari kerja bulan itu × 8 jam × 60') && telatPokok.hint.includes('tarif ÷ 480'), JSON.stringify(telatPokok));
  await page.selectOption('#att-policy-late-basis', 'per_menit');
  check('Kebijakan: pilih tarif tetap → isian tarif aktif', !(await page.locator('#att-policy-late-rate').isDisabled()));
  bodies.length = 0;
  await page.locator('#m-att-policy button[type="submit"]').click(); await page.waitForTimeout(500);
  const kebijakan = bodies.find(b => b.m === 'PUT' && b.p === '/hr/payroll/settings')?.body || {};
  check('Kebijakan: simpan mengirim dasar potongan telat + tarifnya',
    kebijakan.attendance_late_deduction_basis === 'per_menit' && kebijakan.attendance_late_deduction_per_minute === 300, JSON.stringify(kebijakan));
  await ctx.close();
}
{
  // Absensi Saya + lihat payroll: Kebijakan & Kalender Libur terbaca, tidak bisa mengubah
  const pembaca = { userId: 'u-baca', email: 'baca@lacos.test', nama: 'Bima Baca', role: 'cs', permissions: ['dashboard', 'absensi:view', 'hr:payroll_view'] };
  const { ctx, page, log } = await open({ user: pembaca, label: 'kalender-libur-baca' });
  await go(page, 'absensi', 1200);
  await page.evaluate(() => openAttendanceCalendarModal()); await page.waitForTimeout(500);
  check('Kalender Libur tanpa izin kelola: baca saja, tanpa daftar SKB & form',
    await page.locator('#m-att-calendar.on').isVisible() && !(await page.locator('#att-cal-nasional, #att-cal-save').count())
      && !log.includes('GET /attendance/calendar/nasional') && (await text(page, '#m-att-calendar')).includes('Masuk stok opname'));
  await ctx.close();
}

// 13. Gaji per orang di HR: akun gaji hanya untuk pemegang izin payroll; nama tidak ke memo jurnal;
//     penerima dipilih dari profil karyawan (wajib, kecuali dicentang "belum punya profil").
{
  const opsiKas = (page, idInput) => page.evaluate((i) => [...document.getElementById(i).closest('.csel').querySelectorAll('.csel-item')]
    .map(e => ({ val: e.dataset.val, label: e.textContent.trim() })), idInput);
  const pilih = (page, idInput, val) => page.evaluate(([i, v]) => {
    csPick([...document.getElementById(i).closest('.csel').querySelectorAll('.csel-item')].find(e => e.dataset.val === v));
  }, [idInput, val]);
  // Editor baris karyawan (#<prefix>-krw-list): select karyawan + nominal per baris. Input angka
  // diubah ui-controls.js jadi teks berformat ribuan — inputValue() Playwright membaca "1.250.000",
  // sedangkan .value di halaman (yang dibaca aplikasi) tetap angka mentah.
  const baris = (page, prefix) => page.locator(`#${prefix}-krw-list .gaji-krw-row`);
  const isiBaris = async (page, prefix, i, empId, nominal) => {
    const row = baris(page, prefix).nth(i);
    await row.locator('select').selectOption(empId);
    await row.locator('.rp-wrap input').fill(String(nominal));
  };
  const terlihat = (page, sel) => page.evaluate(s => { const el = document.querySelector(s); return !!el && el.offsetParent !== null; }, sel);

  // Bagian gaji (keuangan + hr:payroll_view, tanpa payroll_process): lihat rincian, tidak bisa mencatat
  {
    const { ctx, page } = await open({ user: USERS.gaji, label: 'gaji-view' });
    await go(page, 'keuangan', 1200);
    await page.evaluate(() => openAddOutflow()); await page.waitForTimeout(600);
    const keluar = await opsiKas(page, 'of-coa');
    check('Kas Keluar tanpa izin payroll: 5-4001 tidak ditawarkan, upah harian 5-2001 tetap', keluar.length > 5 && !keluar.some(o => o.val === '5-4001') && keluar.some(o => o.val === '5-2001'), keluar.map(o => o.val).join(','));
    // Dana ke Project (pemilik 5 Nov 2026): akun aset, ditawarkan di Kas Keluar & Kas Masuk, bukan beban
    const danaKeluar = keluar.find(o => o.val === '1-1600');
    check('Kas Keluar: 1-1600 Dana ke Project ditawarkan, berlabel bukan beban retail', /bukan beban retail/.test(danaKeluar?.label || ''), JSON.stringify(danaKeluar));
    await page.evaluate(() => { cModal('mo-outflow'); openAddInflow(); }); await page.waitForTimeout(600);
    check('Kas Masuk tanpa izin payroll: 5-4001 tidak ditawarkan', !(await opsiKas(page, 'if-coa')).some(o => o.val === '5-4001'));
    check('Kas Masuk: 1-1600 untuk uang kembali dari tim project', /kembali dari tim project/.test((await opsiKas(page, 'if-coa')).find(o => o.val === '1-1600')?.label || ''));
    await page.evaluate(() => { cModal('mo-inflow'); openManualJournal(); }); await page.waitForTimeout(600);
    const akunJurnal = await page.locator('#jm-lines tr >> nth=0').locator('.csel-item').allTextContents();
    check('Jurnal Manual tanpa izin payroll: akun gaji/kasbon/hutang gaji tidak ditawarkan',
      akunJurnal.length > 20 && !akunJurnal.some(t => /^(5-4001|1-1500|2-1004)/.test(t.trim())), `${akunJurnal.length} akun`);
    await page.evaluate(() => closeManualJournal());
    await go(page, 'hr', 1500);
    await page.evaluate(() => switchHrTab('gajimanual')); await page.waitForTimeout(400);
    const isi = await text(page, '#hr-body');
    check('HR Gaji Manual: rincian tampil (untuk siapa, akun, jurnal)', isi.includes('Gaji Karyawan Sintetis A') && isi.includes('JU-202610-0042') && isi.includes('2 catatan'), isi.slice(0, 200));
    check('HR Gaji Manual: kolom Karyawan — nama yang tertaut & "Belum ditautkan"', isi.includes('Dewi Produksi') && isi.includes('Belum ditautkan') && isi.includes('1 belum ditautkan ke karyawan'), isi.slice(0, 240));
    check('HR Gaji Manual tanpa hr:payroll_process: tanpa tombol Tautkan/Ubah',
      (await page.locator('#hr-list button', { hasText: /^(Tautkan|Ubah)$/ }).count()) === 0);
    await page.fill('#hr-search-inp', 'Sintetis B'); await page.waitForTimeout(200);
    const cari = await text(page, '#hr-list');
    check('HR Gaji Manual: pencarian menyaring keterangan', cari.includes('Sintetis B') && !cari.includes('Sintetis A') && cari.includes('1 catatan'), cari.slice(0, 160));
    await page.fill('#hr-search-inp', 'Dewi'); await page.waitForTimeout(200);
    const cariNama = await text(page, '#hr-list');
    check('HR Gaji Manual: pencarian ikut nama karyawan', cariNama.includes('Sintetis B') && !cariNama.includes('Sintetis A'), cariNama.slice(0, 160));
    await ctx.close();
  }

  // Admin: akun gaji ditawarkan; penerima dipilih per karyawan; memo jurnal generik
  {
    const { ctx, page, log, bodies } = await open({ user: USERS.admin, label: 'gaji-admin' });
    await go(page, 'keuangan', 1200);
    await page.evaluate(() => openAddOutflow()); await page.waitForTimeout(600);
    const gaji = (await opsiKas(page, 'of-coa')).find(o => o.val === '5-4001');
    check('Kas Keluar Admin: 5-4001 ditawarkan dengan tanda "rincian ke HR"', !!gaji && gaji.label.includes('rincian ke HR'), JSON.stringify(gaji));
    check('Kas Keluar: blok karyawan tersembunyi sebelum akun dipilih', !(await terlihat(page, '#of-krw')));
    await pilih(page, 'of-coa', '5-4001'); await page.waitForTimeout(400);
    const opsi = await baris(page, 'of').first().locator('select option').allTextContents();
    check('Kas Keluar: pilih akun gaji → blok karyawan muncul, daftar dari profil karyawan',
      await terlihat(page, '#of-krw') && opsi.includes('Admin Uji') && opsi.includes('Dewi Produksi') && (await text(page, '#of-krw-help')).includes('HR'), opsi.join('|'));
    check('Kas Keluar gaji: nominal terkunci (= total per karyawan), "belum punya profil" tidak dicentang',
      await page.locator('#of-nominal').evaluate(el => el.readOnly) && !(await page.locator('#of-krw-tanpa').isChecked()));
    await pilih(page, 'of-coa', '5-3004'); await page.waitForTimeout(200);
    check('Kas Keluar: ganti ke akun lain → blok karyawan hilang, nominal bisa diketik',
      !(await terlihat(page, '#of-krw')) && !(await page.locator('#of-nominal').evaluate(el => el.readOnly)));
    await pilih(page, 'of-coa', '5-4001'); await page.waitForTimeout(400);
    await page.evaluate(() => saveOutflow()); await page.waitForTimeout(400);
    check('Kas Keluar gaji tanpa karyawan: ditolak di form, tanpa POST', (await text(page, '#toast')).includes('Pilih karyawan') && !log.some(l => l === 'POST /pembukuan'), await text(page, '#toast'));
    await isiBaris(page, 'of', 0, id(301), 1000000);
    await page.click('#of-krw button:has-text("Tambah karyawan")');
    await isiBaris(page, 'of', 1, id(301), 500000);
    await page.evaluate(() => saveOutflow()); await page.waitForTimeout(400);
    check('Kas Keluar gaji: karyawan sama dua kali → ditolak di form', (await text(page, '#toast')).includes('dua kali') && !log.some(l => l === 'POST /pembukuan'), await text(page, '#toast'));
    await isiBaris(page, 'of', 1, id(302), 500000);
    check('Kas Keluar gaji: nominal & total mengikuti jumlah per karyawan',
      (await page.inputValue('#of-nominal')) === '1.500.000' && (await text(page, '#of-krw-total')) === 'Rp 1.500.000', `${await page.inputValue('#of-nominal')} / ${await text(page, '#of-krw-total')}`);
    await shot(page, 'gaji-kas-keluar-karyawan.png');
    await page.evaluate(() => saveOutflow()); await page.waitForTimeout(800);
    const kirim = bodies.find(b => b.p === '/pembukuan')?.body || {};
    check('Kas Keluar gaji: terkirim satu jurnal dengan rincian per karyawan',
      kirim.coa_kode === '5-4001' && kirim.nominal === 1500000 && !kirim.tanpa_profil
      && JSON.stringify(kirim.karyawan) === JSON.stringify([{ employee_id: id(301), nominal: 1000000 }, { employee_id: id(302), nominal: 500000 }]), JSON.stringify(kirim));
    check('Kas Keluar gaji: toast menunjuk HR → Gaji Manual', (await text(page, '#toast')).includes('HR → Gaji Manual'));

    // Penerima belum punya profil: nama diketik di keterangan seperti dulu
    await page.evaluate(() => openAddOutflow()); await page.waitForTimeout(600);
    check('Kas Keluar dibuka lagi: blok karyawan direset', !(await terlihat(page, '#of-krw')) && !(await page.locator('#of-krw-tanpa').isChecked()));
    await pilih(page, 'of-coa', '5-4001'); await page.waitForTimeout(400);
    check('Kas Keluar dibuka lagi: satu baris kosong', (await baris(page, 'of').count()) === 1 && (await baris(page, 'of').first().locator('select').inputValue()) === '');
    await page.check('#of-krw-tanpa'); await page.waitForTimeout(150);
    check('Centang "belum punya profil": baris karyawan disembunyikan, nominal bisa diketik, petunjuk HR tampil',
      !(await terlihat(page, '#of-krw-list')) && !(await page.locator('#of-nominal').evaluate(el => el.readOnly)) && !(await page.evaluate(() => document.getElementById('of-gaji-help').hidden)));
    const sebelum = log.filter(l => l === 'POST /pembukuan').length;
    await page.fill('#of-nominal', '750000');
    await page.evaluate(() => saveOutflow()); await page.waitForTimeout(400);
    check('Tanpa profil + tanpa keterangan: ditolak di form, tanpa POST', (await text(page, '#toast')).includes('Tulis nama penerima') && log.filter(l => l === 'POST /pembukuan').length === sebelum, await text(page, '#toast'));
    await page.fill('#of-keterangan', 'Gaji Karyawan Sintetis C');
    await page.evaluate(() => saveOutflow()); await page.waitForTimeout(800);
    const kirim2 = bodies.filter(b => b.p === '/pembukuan').at(-1)?.body || {};
    check('Tanpa profil: terkirim dengan keterangan asli + tanda tanpa_profil, tanpa daftar karyawan',
      kirim2.tanpa_profil === true && kirim2.keterangan === 'Gaji Karyawan Sintetis C' && kirim2.nominal === 750000 && !kirim2.karyawan, JSON.stringify(kirim2));

    // Kas Masuk (pengembalian gaji) memakai editor yang sama
    await page.evaluate(() => openAddInflow()); await page.waitForTimeout(600);
    await pilih(page, 'if-coa', '5-4001'); await page.waitForTimeout(400);
    check('Kas Masuk: pilih akun gaji → blok karyawan muncul', await terlihat(page, '#if-krw') && (await baris(page, 'if').count()) === 1);
    await isiBaris(page, 'if', 0, id(302), 200000);
    await page.evaluate(() => saveInflow()); await page.waitForTimeout(800);
    const masuk = bodies.filter(b => b.p === '/pembukuan').at(-1)?.body || {};
    check('Kas Masuk gaji: terkirim dengan rincian karyawan', masuk.tipe === 'inflow' && masuk.nominal === 200000
      && JSON.stringify(masuk.karyawan) === JSON.stringify([{ employee_id: id(302), nominal: 200000 }]), JSON.stringify(masuk));

    // HR → Gaji Manual: tautkan / pecah baris lama
    await go(page, 'hr', 1500);
    await page.evaluate(() => switchHrTab('gajimanual')); await page.waitForTimeout(400);
    const tombol = page.locator('#hr-list table button', { hasText: 'Tautkan' });
    check('HR Gaji Manual (Admin): tombol Tautkan di baris belum ditautkan, Ubah di baris tertaut',
      (await tombol.count()) === 1 && (await page.locator('#hr-list table button', { hasText: 'Ubah' }).count()) === 1);
    await tombol.first().click(); await page.waitForTimeout(400);
    check('Tautkan: modal terbuka dengan nominal asal di baris pertama',
      await page.locator('#m-hr-gm-link').evaluate(el => el.classList.contains('on'))
      && (await baris(page, 'gm').first().locator('.rp-wrap input').inputValue()) === '1.250.000'
      && (await text(page, '#gm-krw-total')) === 'Rp 1.250.000 dari Rp 1.250.000', await text(page, '#gm-krw-total'));
    await isiBaris(page, 'gm', 0, id(301), 1000000);
    await page.click('#m-hr-gm-link button:has-text("Tambah karyawan")');
    await page.click('#m-hr-gm-link button[type="submit"]'); await page.waitForTimeout(400);
    check('Pecah: baris tanpa karyawan → ditolak di form, tanpa PUT', !log.some(l => l.startsWith('PUT /hr/payroll/manual/')), await text(page, '#toast'));
    await isiBaris(page, 'gm', 1, id(302), 200000);
    await page.click('#m-hr-gm-link button[type="submit"]'); await page.waitForTimeout(400);
    check('Pecah: jumlah ≠ nominal asal → ditolak di form', (await text(page, '#toast')).includes('harus sama dengan') && !log.some(l => l.startsWith('PUT /hr/payroll/manual/')), await text(page, '#toast'));
    await isiBaris(page, 'gm', 1, id(302), 250000);
    await shot(page, 'gaji-manual-pecah.png');
    await page.click('#m-hr-gm-link button[type="submit"]'); await page.waitForTimeout(900);
    const put = bodies.find(b => b.m === 'PUT' && b.p === '/hr/payroll/manual/gm-1')?.body || {};
    check('Pecah: PUT membawa rincian per karyawan', JSON.stringify(put.rincian) === JSON.stringify([{ employee_id: id(301), nominal: 1000000 }, { employee_id: id(302), nominal: 250000 }]), JSON.stringify(put));
    const sesudah = await text(page, '#hr-body');
    check('Pecah: tabel dimuat ulang — 3 catatan, semua tertaut', sesudah.includes('3 catatan') && !sesudah.includes('belum ditautkan ke karyawan') && sesudah.includes('Admin Uji'), sesudah.slice(0, 240));

    // Riwayat karyawan: gaji manual yang tertaut ikut tampil
    await page.evaluate(i => openEmployeeHistory(i), id(302)); await page.waitForTimeout(700);
    const riwayat = await text(page, '#m-hr-history');
    check('Riwayat karyawan: bagian "Riwayat gaji" memuat gaji manual yang tertaut', riwayat.includes('Riwayat gaji') && riwayat.includes('900.000') && riwayat.includes('250.000') && riwayat.includes('Perubahan data'), riwayat.slice(0, 300));
    await ctx.close();
  }

  // HP 390 px: baris karyawan tidak membuat scroll samping
  {
    const { ctx, page } = await open({ user: USERS.admin, width: 390, label: 'gaji-390' });
    await go(page, 'keuangan', 1200);
    await page.evaluate(() => openAddOutflow()); await page.waitForTimeout(600);
    await pilih(page, 'of-coa', '5-4001'); await page.waitForTimeout(400);
    await page.click('#of-krw button:has-text("Tambah karyawan")');
    const lebar = await page.evaluate(() => {
      const box = document.getElementById('of-krw');
      return { box: box.scrollWidth - box.clientWidth, rows: [...box.querySelectorAll('.gaji-krw-row')].map(r => r.getBoundingClientRect().right <= window.innerWidth) };
    });
    check('[390] Kas Keluar gaji: baris karyawan muat, tanpa scroll samping', lebar.box <= 0 && lebar.rows.every(Boolean) && (await overflowX(page)) <= 0, JSON.stringify(lebar));
    await shot(page, 'gaji-kas-keluar-390.png');
    await ctx.close();
  }
}

// Unduhan → { nama, zip, sheets: [{ nama, baris: [[teks sel…]…] }] } dibaca balik dengan ExcelJS di halaman
const unduhExcel = async (page, klik) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), klik()]);
  const buf = fs.readFileSync(await dl.path());
  const sheets = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer);
    const teks = v => (v && typeof v === 'object') ? (v.richText ? v.richText.map(t => t.text).join('') : String(v.result ?? v.text ?? '')) : (v ?? '');
    return wb.worksheets.map(ws => {
      const baris = [];
      ws.eachRow(row => baris.push(row.values.slice(1).map(teks)));
      return { nama: ws.name, baris };
    });
  }, buf.toString('base64'));
  return { nama: dl.suggestedFilename(), zip: buf.subarray(0, 2).toString() === 'PK', sheets };
};
const adaBaris = (sheet, ...isi) => sheet?.baris.some(b => isi.every(x => b.some(sel => String(sel) === String(x))));

// 14. Laporan & ekspor keuangan: buku besar (sisi saldo, pemilih COA, Excel akun ini & semua akun),
//     Mutasi Kas Excel sesuai filter (+ limit=all), Komparasi per akun (+ tahun lalu tanpa data) & Excel
{
  const { ctx, page, log } = await open({ label: 'laporan-ekspor' });

  await go(page, 'keuangan', 1200);
  const rentang = await page.evaluate(() => `${document.getElementById('fin-from').value}_${document.getElementById('fin-to').value}`);
  await page.evaluate(() => { switchKeuTab('laporan'); switchLaporanTab('general-ledger', document.querySelector('#laporan-tabs .laporan-tab[data-tab="general-ledger"]')); });
  await page.waitForTimeout(900);
  const coa = FINANCE['/finance/coa'] || [];
  const opsi = await page.locator('#gl-picker-list .gl-picker-opt').count();
  check('Buku Besar: pemilih akun = seluruh COA non-header (termasuk tanpa mutasi)', opsi === coa.filter(c => !c.is_header).length, `${opsi} opsi`);
  const um = coa.find(c => c.kode === '2-1001');
  await page.evaluate(i => pickGlCoa(i), um.id); await page.waitForTimeout(700);
  const glTeks = await text(page, '#laporan-cont');
  const sisi = await page.locator('#laporan-cont .gl-sisi').allTextContents();
  check('Buku Besar Uang Muka (saldo normal Kredit): sisi "Kr", tanpa peringatan sisi salah',
    sisi.length > 0 && sisi.every(x => x.trim() === 'Kr') && !(await page.locator('#laporan-cont .gl-abnormal').count()) && glTeks.includes('Saldo normal Kredit'),
    sisi.join(','));
  await shot(page, 'buku-besar-uang-muka.png');

  const satu = await unduhExcel(page, () => page.click('#keu-btn-xls'));
  check('Excel buku besar akun ini: nama file & isi', satu.zip && satu.nama === `buku-besar-2-1001-${rentang}.xlsx`
    && satu.sheets[0]?.nama === 'Buku Besar 2-1001' && adaBaris(satu.sheets[0], 'Saldo akhir', 'Kr'), `${satu.nama} ${JSON.stringify(satu.sheets.map(x => x.nama))}`);

  const semua = await unduhExcel(page, () => page.click('#laporan-cont .gl-semua'));
  const akunSemua = FINANCE['/finance/general-ledger?all=1'].accounts;
  const ringkas = semua.sheets.find(x => x.nama === 'Ringkasan');
  check('Excel buku besar semua akun: sheet Ringkasan + Buku Besar, setiap akun ada',
    semua.zip && semua.nama === `buku-besar-semua-akun-${rentang}.xlsx`
    && JSON.stringify(semua.sheets.map(x => x.nama)) === JSON.stringify(['Ringkasan', 'Buku Besar'])
    && akunSemua.every(a => adaBaris(ringkas, a.coa.kode)), `${semua.nama} ${akunSemua.length} akun`);

  // Prive: ekuitas bersaldo normal Debit (kolom normal_balance COA) — bukan "sisi tidak biasa"
  await page.evaluate(i => pickGlCoa(i), coa.find(c => c.kode === '3-2001').id); await page.waitForTimeout(700);
  const sisiPrive = await page.locator('#laporan-cont .gl-sisi').allTextContents();
  check('Buku Besar Prive (ekuitas, saldo normal Debit): sisi "Dr", tanpa peringatan sisi salah',
    sisiPrive.length > 0 && sisiPrive.every(x => x.trim() === 'Dr') && !(await page.locator('#laporan-cont .gl-abnormal').count())
    && (await text(page, '#laporan-cont')).includes('Saldo normal Debit'), sisiPrive.join(','));

  // Mutasi Kas: daftar lengkap (limit=all) + Excel hanya baris yang lolos filter
  await page.evaluate(() => switchKeuTab('transaksi')); await page.waitForTimeout(900);
  check('Mutasi Kas meminta semua baris (limit=all)', log.some(l => l.startsWith('GET /pembukuan?') && l.includes('limit=all')), log.filter(l => l.includes('/pembukuan')).join(' | '));
  await page.evaluate(() => setPbFilter('outflow', document.querySelector('#pb-tabs [data-filter="outflow"]'))); await page.waitForTimeout(300);
  const kas = await unduhExcel(page, () => page.click('#pb-btn-xls'));
  const kasSheet = kas.sheets[0];
  check('Excel Mutasi Kas: sesuai filter Pengeluaran (2 baris, tanpa pemasukan), tanpa kolom saldo',
    kas.zip && kas.nama === `mutasi-kas-${rentang}.xlsx` && kasSheet?.nama === 'Mutasi Kas'
    && adaBaris(kasSheet, 'Bayar listrik & PDAM') && adaBaris(kasSheet, 'Beli akrilik 3 mm') && !adaBaris(kasSheet, 'DP order Senja Coffee')
    && kasSheet.baris.some(b => b.some(sel => String(sel).includes('Filter: Pengeluaran'))) && !kasSheet.baris.some(b => b.includes('SALDO (Rp)')),
    JSON.stringify(kasSheet?.baris.slice(6, 12)));

  // Komparasi: bulan utama = bulan bar periode, pembanding bulan sebelumnya; tahun lalu tanpa data
  await page.evaluate(() => { switchKeuTab('laporan'); switchLaporanTab('pl-comparative', document.querySelector('#laporan-tabs .laporan-tab[data-tab="pl-comparative"]')); });
  await page.waitForTimeout(900);
  const kmp = FINANCE['/finance/pl-comparative?period1=2026-09&period2=2026-10'];
  const kTeks = await text(page, '#laporan-cont');
  check('Komparasi: Oktober vs September, rincian per akun',
    kTeks.includes('September 2026') && kTeks.includes('Oktober 2026') && kmp.rows.every(x => kTeks.includes(x.nama)) && kTeks.includes('Laba bersih'), kTeks.slice(0, 200));
  await shot(page, 'komparasi-laba-rugi.png', { fullPage: true });
  await page.evaluate(() => setPlCompPreset('yoy')); await page.waitForTimeout(700);
  check('Komparasi vs tahun lalu: Oktober 2025 diberi tahu belum ada data', (await text(page, '#laporan-cont .plc-info')).includes('Oktober 2025'));
  const kx = await unduhExcel(page, () => page.click('#keu-btn-xls'));
  check('Excel Komparasi: nama file & sheet', kx.zip && kx.nama === 'laba-rugi-2025-10-vs-2026-10.xlsx'
    && kx.sheets[0]?.nama === 'Komparasi Laba Rugi' && adaBaris(kx.sheets[0], '', 'LABA BERSIH'), `${kx.nama} ${JSON.stringify(kx.sheets.map(x => x.nama))}`);
  await ctx.close();
}

// 14c. Saldo Akun: kolom Saldo Awal | Debit | Kredit | Saldo Akhir, akun bersaldo tanpa mutasi bulan ini
//      ikut; "sisi tidak biasa" dari saldo akhir, bukan mutasi bulan ini (bank yang lebih banyak keluar
//      tetap bersaldo debit); Prive bersaldo normal Debit; catatan Uang Muka = saldo akhir; Excel
{
  const { ctx, page } = await open({ label: 'saldo-akun' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => { switchKeuTab('laporan'); switchLaporanTab('trial-balance', document.querySelector('#laporan-tabs .laporan-tab[data-tab="trial-balance"]')); });
  await page.waitForTimeout(900);
  const rp = n => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
  const tbRows = FINANCE['/finance/trial-balance'].rows;
  const um = tbRows.find(r => r.coa_kode === '2-1001');
  const t1 = await text(page, '#laporan-cont');
  const kepala = await page.locator('#laporan-cont thead th').allTextContents();
  check('Saldo Akun: kolom Saldo Awal, Debit, Kredit, Saldo Akhir',
    JSON.stringify(kepala.map(x => x.trim())) === JSON.stringify(['Kode', 'Nama Akun', 'Saldo Awal', 'Debit', 'Kredit', 'Saldo Akhir']), kepala.join('|'));
  const baris = kode => page.locator('#laporan-cont tr.tb-baris', { hasText: kode }).first().locator('td').allTextContents();
  const bank = tbRows.find(r => r.coa_kode === '1-1102');
  const bankSel = (await baris('1-1102')).map(x => x.replace(/\s+/g, ' ').trim());
  check('Saldo Akun: Bank — saldo awal & akhir Debit, mutasi bulan ini di tengah',
    bankSel[2] === `${rp(bank.saldo_awal)} Dr` && bankSel[3] === rp(bank.debit) && bankSel[4] === rp(bank.kredit) && bankSel[5] === `${rp(bank.saldo_akhir)} Dr`, bankSel.join(' | '));
  const modal = tbRows.find(r => r.coa_kode === '3-1001');
  const modalSel = (await baris('3-1001')).map(x => x.replace(/\s+/g, ' ').trim());
  check('Saldo Akun: akun bersaldo tanpa mutasi bulan ini (Modal) ikut tampil',
    !modal.debit && !modal.kredit && modalSel[2] === `${rp(modal.saldo_awal)} Kr` && modalSel[5] === `${rp(modal.saldo_akhir)} Kr`, modalSel.join(' | '));
  check('Saldo Akun: Bank & Uang Muka (mutasi bulan ini ke sisi seberang) dan Prive tidak ditandai',
    t1.includes('Bank') && !t1.includes('tidak biasa') && !t1.includes('Sisi Salah'), t1.slice(-300));
  check('Saldo Akun: catatan Uang Muka memakai saldo akhir', t1.includes(`masih ada saldo ${rp(um.saldo_akhir)}`), rp(um.saldo_akhir));
  await shot(page, 'saldo-akun.png');
  // Akun neraca yang saldo akhirnya memang di sisi seberang tetap ditandai
  await page.evaluate(() => { FIN_TRIAL_BALANCE.find(r => r.coa_kode === '1-1300').saldo_akhir = -1250000; rFinTrialBalance(); });
  const t2 = await text(page, '#laporan-cont');
  check('Saldo Akun: Persediaan bersaldo akhir kredit tetap ditandai',
    t2.includes('Sisi tidak biasa') && t2.includes(`saldo akhir di sisi kredit ${rp(1250000)}`), t2.slice(-300));
  const rentangTb = await page.evaluate(() => `${document.getElementById('fin-from').value}_${document.getElementById('fin-to').value}`);
  const xt = await unduhExcel(page, () => page.click('#keu-btn-xls'));
  const sheetTb = xt.sheets[0];
  check('Excel Saldo Akun: kolom saldo awal & akhir dengan D/K',
    xt.zip && xt.nama === `saldo-akun-${rentangTb}.xlsx` && sheetTb?.nama === 'Saldo Akun'
    && adaBaris(sheetTb, 'SALDO AWAL (Rp)', 'SALDO AKHIR (Rp)') && adaBaris(sheetTb, '1-1102', bank.saldo_awal, 'Dr', bank.saldo_akhir)
    && adaBaris(sheetTb, '3-1001', modal.saldo_akhir, 'Kr'), `${xt.nama} ${JSON.stringify(sheetTb?.baris.slice(6, 9))}`);
  await ctx.close();
}

// 14b. HP 390: Buku Besar, Komparasi & Saldo Akun tanpa scroll samping halaman
{
  const { ctx, page } = await open({ width: 390, label: 'laporan-ekspor-390' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => { switchKeuTab('laporan'); switchLaporanTab('general-ledger', document.querySelector('#laporan-tabs .laporan-tab[data-tab="general-ledger"]')); });
  await page.waitForTimeout(800);
  await page.evaluate(i => pickGlCoa(i), (FINANCE['/finance/coa'] || []).find(c => c.kode === '1-1102').id); await page.waitForTimeout(600);
  check('[390] Buku Besar: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'buku-besar-390.png');
  await page.evaluate(() => switchLaporanTab('pl-comparative', document.querySelector('#laporan-tabs .laporan-tab[data-tab="pl-comparative"]')));
  await page.waitForTimeout(800);
  check('[390] Komparasi: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'komparasi-390.png');
  // Tabel Saldo Akun dulu terpotong di kanan (kolom Kredit/Saldo tak terjangkau) — kini digeser di bingkainya
  await page.evaluate(() => switchLaporanTab('trial-balance', document.querySelector('#laporan-tabs .laporan-tab[data-tab="trial-balance"]')));
  await page.waitForTimeout(800);
  const bingkai = await page.evaluate(() => {
    const el = document.querySelector('#laporan-cont .fin-scroll');
    return el ? { gaya: getComputedStyle(el).overflowX, lebih: el.scrollWidth - el.clientWidth } : null;
  });
  check('[390] Saldo Akun: tabel digeser di bingkainya, halaman tanpa scroll samping',
    bingkai?.gaya === 'auto' && (await overflowX(page)) <= 0, JSON.stringify(bingkai));
  await ctx.close();
}

// 15. Closing Harian (fixture dari handler asli, hari ini 8 Okt): kas wajib diisi, selisih langsung
//     terlihat, catatan wajib kalau ada selisih, konfirmasi menyebut selisih yang dibukukan, POST
//     pertama 409 → angka dimuat ulang tanpa kehilangan ketikan, simpan kedua → tampilan sudah closing
{
  const lap = FINANCE['/closing-harian?tanggal=2026-10-08'];
  const kas = lap.akun.find(a => a.tipe === 'kas');
  const rpC = n => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
  const closing = { konflik: 1 };
  const { ctx, page, log, bodies } = await open({ label: 'closing', closing });
  await go(page, 'closing', 1500);
  const isi = await text(page, '#clo-root');
  check('Closing: belum closing, kartu tiap akun dengan saldo seharusnya',
    isi.includes('Belum closing') && lap.akun.every(a => isi.includes(a.nama) && isi.includes(rpC(a.saldo_sistem))), isi.slice(0, 200));
  check('Closing: rekap order baru, bayar tunai, PO, perlu dicek',
    isi.includes('LCS-2610-0049') && isi.includes('Pembayaran tunai') && isi.includes('PO-2610-0009') && isi.includes('Perlu dicek'));
  check('Closing: pengingat 16.30 untuk Admin bisa diubah', (await text(page, '#clo-pengingat')).includes('16.30 WIB') && await page.locator('#clo-pengingat .clo-link').isVisible());
  // Tata letak 6 Nov 2026: kepala satu baris, perlu dicek sebelum uang, kas dua kolom, rekap terbuka
  // di desktop tanpa PO/bayar hutang dobel, tombol simpan di bilah bawah yang menempel
  const kotak = sel => page.locator(sel).first().evaluate(e => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.right), b: Math.round(b.bottom) }; });
  const [tgl, status, pengingat] = await Promise.all(['.clo-tgl', '.clo-status', '#clo-pengingat'].map(kotak));
  const kartuKas = `[data-akun-kartu="${kas.account_id}"]`;
  const [hitung, angka, cek, uangSec] = await Promise.all([`${kartuKas} .clo-hitung`, `${kartuKas} .clo-angka`, '.clo-cek', '.clo-akun-list'].map(kotak));
  const rekapBuka = await page.locator('#clo-rekap').evaluate(e => e.open);
  const lainnya = await text(page, '#clo-rekap .clo-sec:last-child');
  check('Closing tata letak: tanggal/status/pengingat satu baris, perlu dicek di atas uang, kas dua kolom (angka di kanan petak uang)',
    Math.abs((tgl.y + tgl.b) - (status.y + status.b)) < 6 && Math.abs((tgl.y + tgl.b) - (pengingat.y + pengingat.b)) < 6 && cek.b < uangSec.y && angka.x >= hitung.r && angka.y < hitung.b,
    JSON.stringify({ tgl, status, pengingat, hitung, angka }));
  check('Closing rekap: terbuka di desktop, PO hanya di Pengadaan (tidak diulang di "Lainnya") + kas untuk PO',
    rekapBuka && !lainnya.includes('Pembelian (PO)') && (await text(page, '#clo-rekap')).includes('Kas/bank untuk PO'), lainnya);
  const bar = await page.locator('#clo-bar').evaluate(e => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, pos: getComputedStyle(e).position, vh: innerHeight }; });
  check('Closing bilah simpan: menempel di bawah layar sejak awal, menyebut kas belum dihitung',
    bar.pos === 'sticky' && bar.bottom <= bar.vh && bar.top > bar.vh / 2 && (await text(page, '#clo-bar-ring')).includes('Kas Kecil belum dihitung'), JSON.stringify(bar));
  const posts = () => bodies.filter(b => b.m === 'POST' && b.p === '/closing-harian');
  await page.click('#clo-simpan'); await page.waitForTimeout(300);
  check('Closing: kas belum dihitung → ditolak di form, tanpa POST', (await text(page, '#toast')).includes('Isi uang yang dihitung untuk Kas Kecil') && !posts().length);
  const input = page.locator(`.clo-uang[data-akun="${kas.account_id}"]`);
  await input.fill(String(kas.saldo_sistem - 15000));
  check('Closing: selisih langsung terlihat + catatan jadi wajib',
    (await text(page, `#clo-sel-${kas.account_id}`)).startsWith('Kurang Rp 15.000') && (await text(page, '#clo-catatan-label')).includes('wajib')
    && (await text(page, '#clo-bar-ring')).includes('Kas Kecil kurang Rp 15.000'));
  await page.click('#clo-simpan'); await page.waitForTimeout(300);
  check('Closing: ada selisih tanpa catatan → ditolak di form', (await text(page, '#toast')).includes('tulis catatan') && !posts().length);
  check('Closing: angka kas dirapikan saat kolom ditinggalkan', (await input.inputValue()) === (kas.saldo_sistem - 15000).toLocaleString('id-ID'), await input.inputValue());
  await page.fill('#clo-catatan', 'Uang parkir belum dicatat');
  await page.click('#clo-simpan'); await page.waitForTimeout(300);
  check('Closing: konfirmasi menyebut selisih kas yang dibukukan', (await text(page, '#conf-msg')).includes('Kas Kecil kurang Rp 15.000'), await text(page, '#conf-msg'));
  await shot(page, 'closing-isi-1440.png');
  log.length = 0;
  await page.click('#conf-ok-btn'); await page.waitForTimeout(1500);
  const b1 = posts()[0]?.body;
  check('Closing: body POST = tanggal, revisi dasar, saldo yang dilihat, uang dihitung, catatan',
    b1?.tanggal === '2026-10-08' && b1.revisi_dasar === 0 && b1.catatan === 'Uang parkir belum dicatat' && b1.akun.length === lap.akun.length
    && lap.akun.every(a => { const x = b1.akun.find(y => y.account_id === a.account_id); return x && x.saldo_sistem === a.saldo_sistem && x.saldo_fisik === (a.tipe === 'kas' ? kas.saldo_sistem - 15000 : null); }),
    JSON.stringify(b1));
  check('Closing: 409 → angka dimuat ulang, ketikan & catatan tetap',
    log.includes('GET /closing-harian') && (await input.inputValue()) === (kas.saldo_sistem - 15000).toLocaleString('id-ID') && (await page.inputValue('#clo-catatan')) === 'Uang parkir belum dicatat' && posts().length === 1);
  await page.click('#clo-simpan'); await page.waitForTimeout(300);
  await page.click('#conf-ok-btn'); await page.waitForTimeout(1500);
  const sudah = await text(page, '#clo-root');
  check('Closing: simpan kedua → sudah closing, kolom isian hilang, riwayat 8 Okt sudah',
    posts().length === 2 && sudah.includes('Sudah closing') && (await page.locator('.clo-uang').count()) === 0
    && (await text(page, '#clo-riwayat')).includes('2 hari di-closing'), sudah.slice(0, 200));
  await shot(page, 'closing-sudah-1440.png', { fullPage: true });
  // Pengingat (Admin): ubah jam → PUT
  await page.click('#clo-pengingat .clo-link'); await page.waitForTimeout(200);
  await page.fill('#clo-jam', '17:00');
  await page.click('#clo-jam-simpan'); await page.waitForTimeout(600);
  check('Closing: Admin ubah jam pengingat → PUT 17:00', bodies.some(b => b.m === 'PUT' && b.p === '/closing-harian/pengaturan' && b.body.jam_pengingat === '17:00') && (await text(page, '#clo-pengingat')).includes('17.00 WIB'));
  // Tanggal lalu: hanya dilihat
  await page.evaluate(() => cloGanti('2026-10-07')); await page.waitForTimeout(1000);
  const lalu = await text(page, '#clo-root');
  check('Closing tanggal lalu: baca-saja, closing CS + selisih dibukukan + PO kredit tampil',
    (await page.locator('.clo-uang').count()) === 0 && !(await page.locator('#clo-simpan').count()) && lalu.includes('Tanggal lalu hanya bisa dilihat')
    && lalu.includes('CS Toko') && lalu.includes('kurang Rp 20.000') && lalu.includes('PO-2610-0002'), lalu.slice(0, 300));
  await ctx.close();
}
// 15b. Closing: hitung kas per lembar lewat gambar uang + modal laci (pemilik 29 Okt 2026)
{
  const lap = FINANCE['/closing-harian?tanggal=2026-10-08'];
  const kas = lap.akun.find(a => a.tipe === 'kas');
  const rpC = n => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
  const { ctx, page, bodies } = await open({ label: 'closing-pecahan' });
  await go(page, 'closing', 1500);
  const kartu = page.locator(`#clo-root [data-akun-kartu="${kas.account_id}"]`);
  const uang = kartu.locator('.clo-uang');
  // Gambar uang dari pemilik (assets/uang/*.webp) — wajib benar-benar termuat
  const gambarUang = jenis => kartu.locator(`.clo-pc.is-${jenis} img.clo-pc-img`).evaluateAll(els => els.map(e => [e.getAttribute('src'), e.complete && e.naturalWidth]));
  const gambarKertas = await gambarUang('kertas');
  const gambarKoin = await gambarUang('koin');
  check('Pecahan: kartu kas selebar daftar, 7 gambar uang kertas + 4 gambar koin termuat, semua masih pudar',
    await kartu.evaluate(el => el.classList.contains('is-hitung')) && gambarKertas.length === 7 && gambarKertas.every(([src, w]) => /^\.\/assets\/uang\/k\d+\.webp$/.test(src) && w === 360)
    && gambarKoin.length === 4 && gambarKoin.every(([src, w]) => /^\.\/assets\/uang\/c\d+\.webp$/.test(src) && w === 192)
    && await kartu.locator('.clo-pc.is-nol').count() === 11, JSON.stringify([gambarKertas, gambarKoin]));
  // Koin seri 2016 menurut diameter asli: 500 (27 mm) > 200 (25) > 1000 (24) > 100 (23)
  const tinggiKoin = await Promise.all(['c500', 'c200', 'c1000', 'c100'].map(k =>
    kartu.locator(`.clo-pc[data-pc="${k}"] img`).evaluate(e => Math.round(e.getBoundingClientRect().height))));
  check('Pecahan: koin berukuran menurut diameter aslinya (500 > 200 > 1000 > 100), bulat',
    tinggiKoin.every((h, i) => h > 30 && (i === 0 || h < tinggiKoin[i - 1]))
    && await kartu.locator('.clo-pc.is-koin img').evaluateAll(els => els.every(e => Math.abs(e.getBoundingClientRect().width - e.getBoundingClientRect().height) < 1)),
    JSON.stringify(tinggiKoin));
  const pc = k => kartu.locator(`.clo-pc[data-pc="${k}"]`);
  for (let i = 0; i < 3; i++) await pc('k100000').locator('.clo-pc-uang').click();
  await pc('k50000').locator('.clo-pc-btn').last().click();
  await pc('k20000').locator('.clo-pc-n').fill('4');
  await pc('k10000').locator('.clo-pc-uang').click();
  await pc('c500').locator('.clo-pc-uang').click(); await pc('c500').locator('.clo-pc-uang').click();
  await page.waitForTimeout(150);
  check('Pecahan: ketuk gambar / + / ketik jumlah → Uang dihitung otomatis 441.000 & terkunci',
    (await uang.inputValue()) === '441.000' && await uang.evaluate(el => el.readOnly) && (await text(page, `#clo-uang-lbl-${kas.account_id}`)).includes('jumlah lembar'),
    await uang.inputValue());
  check('Pecahan: yang dihitung tidak pudar, lebih dari satu lembar bertumpuk',
    await kartu.locator('.clo-pc.is-nol').count() === 6 && await pc('k100000').evaluate(el => el.classList.contains('is-tumpuk'))
    && !(await pc('k10000').evaluate(el => el.classList.contains('is-tumpuk'))));
  const selisih = 441000 - kas.saldo_sistem;
  check('Pecahan: selisih langsung terlihat dari jumlah lembar',
    (await text(page, `#clo-sel-${kas.account_id}`)).startsWith(`${selisih < 0 ? 'Kurang' : 'Lebih'} ${rpC(Math.abs(selisih))}`), await text(page, `#clo-sel-${kas.account_id}`));
  const modal = page.locator(`#clo-modal-${kas.account_id}`);
  const labelSetor = await modal.locator('[role="listitem"]').evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
  check('Modal laci 300rb: bisa disetor 141.000, ambil 1×100rb, 2×20rb, 2 koin 500 (pecahan kecil tetap di laci)',
    (await text(page, `#clo-modal-${kas.account_id}`)).includes('Rp 300.000') && (await text(page, `#clo-modal-${kas.account_id}`)).includes('Bisa disetor Rp 141.000')
    && JSON.stringify(labelSetor) === JSON.stringify(['1 lembar Rp100.000', '2 lembar Rp20.000', '2 keping koin Rp500']), JSON.stringify(labelSetor));
  // Tanpa lembar 10rb: setor 131.000 tidak bisa pas (100rb + 20rb + 2 koin 500 = 121.000)
  await pc('k10000').locator('.clo-pc-btn').first().click();
  await page.waitForTimeout(100);
  check('Modal laci: lembar tidak pas → disebut berapa yang bisa diambil & sisa di laci',
    (await text(page, `#clo-modal-${kas.account_id}`)).includes('Lembarnya tidak pas — yang bisa diambil Rp 121.000, sisa Rp 310.000 tetap di laci'),
    await text(page, `#clo-modal-${kas.account_id}`));
  await shot(page, 'closing-pecahan-1440.png');
  await kartu.locator('.clo-hitung-judul .clo-link').click(); await page.waitForTimeout(100);
  check('Pecahan: Kosongkan → semua nol, Uang dihitung kosong & bisa diketik lagi',
    await kartu.locator('.clo-pc.is-nol').count() === 11 && (await uang.inputValue()) === '' && !(await uang.evaluate(el => el.readOnly)));
  // Admin mengubah modal laci → PUT { modal_laci: { akun: 250000 } }
  await modal.locator('.clo-link').click(); await page.waitForTimeout(100);
  await page.fill('#clo-modal-inp', '250.000');
  await page.click('#clo-modal-simpan'); await page.waitForTimeout(500);
  const put = bodies.find(b => b.m === 'PUT' && b.p === '/closing-harian/pengaturan')?.body;
  check('Modal laci: Admin ubah → PUT per akun kas, tampil Rp 250.000',
    put?.modal_laci?.[kas.account_id] === 250000 && (await text(page, `#clo-modal-${kas.account_id}`)).includes('Rp 250.000'), JSON.stringify(put));
  // Simpan closing dengan hitungan per lembar → body membawa pecahan, jumlahnya = uang dihitung
  for (let i = 0; i < 2; i++) await pc('k100000').locator('.clo-pc-uang').click();
  await pc('k50000').locator('.clo-pc-n').fill('3');
  await page.fill('#clo-catatan', 'Uji hitung per lembar');
  await page.click('#clo-simpan'); await page.waitForTimeout(300);
  await page.click('#conf-ok-btn'); await page.waitForTimeout(1500);
  const b = bodies.find(x => x.m === 'POST' && x.p === '/closing-harian')?.body;
  const bk = b?.akun.find(a => a.account_id === kas.account_id);
  check('Simpan closing: kas membawa pecahan {k100000: 2, k50000: 3} & uang dihitung 350.000; bank tanpa pecahan',
    JSON.stringify(bk?.pecahan) === JSON.stringify({ k100000: 2, k50000: 3 }) && bk.saldo_fisik === 350000 && b.akun.filter(a => a.pecahan).length === 1, JSON.stringify(bk));
  // Closing tersimpan 7 Okt: rincian lembar sebagai gambar kecil + modal & bisa disetor
  await page.evaluate(() => cloGanti('2026-10-07')); await page.waitForTimeout(1000);
  const tersimpan = FINANCE['/closing-harian?tanggal=2026-10-07'].closing.akun.find(a => a.tipe === 'kas');
  const mini = await page.locator('.clo-hasil .clo-pc-mini').evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
  check('Closing tersimpan: pecahan tampil sebagai gambar kecil ×n, plus modal laci & bisa disetor',
    JSON.stringify(mini) === JSON.stringify(Object.entries(tersimpan.pecahan).map(([k, n]) => `${n} lembar Rp${({ k100000: '100.000', k20000: '20.000', k5000: '5.000' })[k]}`))
    && (await text(page, '.clo-hasil')).includes(`modal laci Rp 300.000, bisa disetor ${rpC(tersimpan.saldo_fisik - 300000)}`), JSON.stringify(mini));
  await ctx.close();
}
{
  // HP (layar sentuh): petak uang tanpa scroll samping, tombol −/+ ≥ 40px, modal laci CS tanpa tombol ubah
  const { ctx, page } = await open({ width: 390, touch: true, user: USERS.gaji, label: 'closing-pecahan-hp' });
  await go(page, 'closing', 1500);
  const kas = FINANCE['/closing-harian?tanggal=2026-10-08'].akun.find(a => a.tipe === 'kas');
  await page.locator(`[data-akun-kartu="${kas.account_id}"] .clo-pc[data-pc="k50000"] .clo-pc-uang`).tap();
  const tinggi = await page.locator('.clo-pc-btn').first().evaluate(el => el.getBoundingClientRect().height);
  check('[390 sentuh] Pecahan: tanpa scroll samping, tombol −/+ ≥ 40px, ketuk = +1',
    (await overflowX(page)) <= 0 && tinggi >= 40 && (await page.inputValue(`.clo-uang[data-akun="${kas.account_id}"]`)) === '50.000', `tinggi ${tinggi}`);
  // Jumlah lembar di antara dua tombol 40px tetap terbaca (dulu koin 0px, uang kertas 16px)
  const koin500 = page.locator(`[data-akun-kartu="${kas.account_id}"] .clo-pc[data-pc="c500"] .clo-pc-n`);
  await koin500.fill('120');
  const lebarAngka = await page.locator(`[data-akun-kartu="${kas.account_id}"] .clo-pc-n`).evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().width)));
  check('[390 sentuh] Pecahan: kolom jumlah tiap petak ≥ 28px, 3 digit tidak terpotong',
    lebarAngka.length === 11 && lebarAngka.every(w => w >= 28) && await koin500.evaluate(e => e.scrollWidth <= e.clientWidth), JSON.stringify(lebarAngka));
  check('[390] Modal laci: tampil tanpa tombol ubah untuk non-Admin', (await text(page, `#clo-modal-${kas.account_id}`)).includes('Rp 300.000')
    && !(await page.locator(`#clo-modal-${kas.account_id} .clo-link`).count()));
  // HP: rekap terlipat, bilah simpan di atas bottom-nav, petak uang lebih pendek (gambar 56px)
  const hp = await page.evaluate(() => {
    const r = s => document.querySelector(s)?.getBoundingClientRect();
    return { rekap: document.getElementById('clo-rekap')?.open, bar: r('#clo-bar')?.bottom, nav: r('.bottom-nav')?.top, petak: Math.round(r('.clo-pc:not(.is-koin) .clo-pc-uang')?.height || 0) };
  });
  check('[390] Closing: rekap terlipat, bilah simpan di atas bottom-nav, gambar uang 56px',
    hp.rekap === false && hp.bar <= hp.nav && hp.petak === 56, JSON.stringify(hp));
  await shot(page, 'closing-pecahan-390.png');
  await ctx.close();
}
// Berubah sesudah closing → tombol Closing ulang membuka form; body membawa revisi dasar 1
{
  const { ctx, page, bodies } = await open({ width: 390, theme: 'light', label: 'closing-berubah', closing: { keadaan: 'berubah' } });
  await go(page, 'closing', 1500);
  const isi = await text(page, '#clo-root');
  check('Closing berubah: status, rincian transaksi sesudah closing, saldo bergeser',
    isi.includes('Berubah sesudah closing') && isi.includes('Beli air galon') && isi.includes('Saldo Kas Kecil bergeser −Rp 18.000'), isi.slice(0, 300));
  check('[390] Closing berubah: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'closing-berubah-390-light.png');
  await page.click('.clo-hasil button:has-text("Closing ulang")'); await page.waitForTimeout(300);
  const kas = FINANCE['/closing-harian?tanggal=2026-10-08#berubah'].akun.find(a => a.tipe === 'kas');
  await page.fill(`.clo-uang[data-akun="${kas.account_id}"]`, String(kas.saldo_sistem));
  await page.click('#clo-simpan'); await page.waitForTimeout(300);
  check('Closing ulang: konfirmasi revisi 2, semua cocok', (await text(page, '#conf-title')).includes('revisi 2') && (await text(page, '#conf-msg')).includes('Semua cocok'));
  await page.click('#conf-ok-btn'); await page.waitForTimeout(1500);
  const b = bodies.find(x => x.m === 'POST' && x.p === '/closing-harian')?.body;
  check('Closing ulang: body revisi_dasar 1', b?.revisi_dasar === 1 && b.akun.find(a => a.account_id === kas.account_id)?.saldo_fisik === kas.saldo_sistem, JSON.stringify(b));
  await ctx.close();
}
// Tautan push /?closing= dan notifikasi selisih kas di bell membuka tanggal closing-nya
{
  const { ctx, page } = await open({ label: 'closing-tautan', path: '/?closing=2026-10-07' });
  await page.waitForTimeout(1500);
  const st = await page.evaluate(() => ({ on: document.getElementById('page-closing').classList.contains('on'), tgl: document.getElementById('clo-tgl')?.value, q: location.search }));
  check('tautan ?closing= membuka Closing Harian di tanggal itu, query dibuang', st.on && st.tgl === '2026-10-07' && !st.q, JSON.stringify(st));
  await ctx.close();
}
{
  const notifs = { rows: FINANCE['/notifications#closing'].map(n => ({ ...n, role_tag: null })) };
  const { ctx, page } = await open({ label: 'closing-bell', notifs });
  await page.click('#tb-notif-btn'); await page.waitForTimeout(400);
  check('bell: notifikasi selisih kas tampil', (await text(page, '.tb-notif-item >> nth=0')).includes('Kas Kecil kurang Rp20.000'));
  await page.click(`.tb-notif-item[data-id="${notifs.rows[0].id}"]`); await page.waitForTimeout(1500);
  const st = await page.evaluate(() => ({ on: document.getElementById('page-closing').classList.contains('on'), tgl: document.getElementById('clo-tgl')?.value }));
  check('bell: klik selisih kas → Closing Harian 7 Okt', st.on && st.tgl === '2026-10-07', JSON.stringify(st));
  await ctx.close();
}
// Tanpa izin: menu tersembunyi, halaman & API tidak diminta (desain; kasir hanya penjualan)
for (const who of ['desain', 'kasir']) {
  const { ctx, page, log } = await open({ user: USERS[who], label: `closing-${who}` });
  check(`${who}: menu Closing Harian tersembunyi`, !(await page.locator('.ni[data-perm="keuangan:closing_harian"]').isVisible()));
  await page.evaluate(() => openClosingHarian('2026-10-07')); await page.waitForTimeout(500);
  await page.evaluate(() => go('closing')); await page.waitForTimeout(500);
  check(`${who}: Closing Harian tidak terbuka, tanpa request /closing-harian`,
    !(await page.locator('#page-closing').evaluate(el => el.classList.contains('on'))) && !log.some(l => l.includes('/closing-harian')));
  await ctx.close();
}
// Bagian gaji (modul keuangan, seperti CS di produksi): menu tampil, Pengingat tanpa tombol ubah
{
  const { ctx, page } = await open({ user: USERS.gaji, width: 390, label: 'closing-keuangan' });
  await go(page, 'closing', 1500);
  check('modul keuangan: Closing Harian terbuka, jam pengingat tanpa tombol ubah (Admin saja)',
    await page.locator('#page-closing').evaluate(el => el.classList.contains('on')) && (await text(page, '#clo-pengingat')).includes('16.30') && !(await page.locator('#clo-pengingat .clo-link').count()));
  check('[390] Closing: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'closing-390.png');
  await ctx.close();
}

// 15c. Langganan jenis cicilan (pemilik 29 Okt 2026) — fixture dari subscriptions-handler.js asli:
//      cicilan sintetis (bukan kontrak pemilik), angsuran Sep sudah dibayar, Okt menunggu dengan saran
//      pokok/bunga; form Bayar memecah angsuran, form tambah menyembunyikan siklus & mata uang.
{
  const L = FINANCE['/subscriptions'];
  const pickup = L.subscriptions.find(s => s.jenis === 'cicilan');
  const okt = L.charges.find(c => c.subscription_id === pickup.id && c.status === 'pending');
  const sep = L.charges.find(c => c.subscription_id === pickup.id && c.status === 'paid');
  const rpL = n => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
  const { ctx, page, bodies } = await open({ label: 'langganan-cicilan' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => switchKeuTab('langganan')); await page.waitForTimeout(800);
  const isi = await text(page, '#lg-root');
  check('Cicilan: ringkasan Sisa Hutang Cicilan + angsuran per bulan, terpisah dari biaya langganan',
    isi.includes('Sisa Hutang Cicilan') && isi.includes(rpL(L.ringkasan.sisa_hutang)) && isi.includes(`angsuran ${rpL(5500000)} / bulan`)
    && isi.includes(rpL(330000)), isi.slice(0, 400));
  check('Cicilan: baris daftar — tag Cicilan, sisa hutang, 14 angsuran lagi s/d Nov 2027, bunga per tahun',
    isi.includes(`Sisa hutang ${rpL(pickup.cicilan.sisa_pokok)} · 14 angsuran lagi s/d Nov 2027 · bunga ±`)
    && await page.locator('#lg-root .lg-tag--cicilan').count() === 1, isi);
  check('Cicilan: tagihan menunggu menampilkan saran pokok & bunga',
    isi.includes(`pokok ${rpL(okt.saran.pokok)}bunga ${rpL(okt.saran.bunga)}`), isi); // dua <small> bertumpuk

  // Bayar: bunga terisi saran, pokok = nominal − bunga; bunga dari bukti leasing mengganti saran
  await page.evaluate(([s, c]) => openBayarLangganan(s, c), [pickup.id, okt.id]); await page.waitForTimeout(300);
  const awalBunga = await page.inputValue('#lgb-bunga');
  const awalPokok = await text(page, '#lgb-pokok');
  check('Bayar cicilan: bunga = saran, pokok = angsuran − bunga, sisa hutang di info',
    // inputValue = tampilan berformat (ui-controls); .value yang dibaca aplikasi = angka polos
    await page.locator('#lgb-cicilan').isVisible() && awalBunga === okt.saran.bunga.toLocaleString('id-ID')
    && await page.evaluate(() => document.getElementById('lgb-bunga').value) === String(okt.saran.bunga) && awalPokok === rpL(okt.saran.pokok)
    && (await text(page, '#lgb-info')).includes(`Sisa hutang ${rpL(pickup.cicilan.sisa_pokok)}`), `${awalBunga} ${awalPokok}`);
  await page.fill('#lgb-bunga', '1500000'); await page.waitForTimeout(100);
  check('Bayar cicilan: ganti bunga → pokok & sisa hutang sesudah bayar ikut',
    (await text(page, '#lgb-pokok')) === rpL(4000000)
    && (await text(page, '#lgb-cicilan-help')).includes(`Sisa hutang sesudah bayar: ${rpL(pickup.cicilan.sisa_pokok - 4000000)}`), await text(page, '#lgb-cicilan-help'));
  await page.fill('#lgb-bunga', '');
  await page.fill('#lgb-bunga', '1500000');
  await page.click('#lgb-simpan'); await page.waitForTimeout(500);
  const bayar = bodies.find(b => b.m === 'POST' && b.p === `/subscriptions/${pickup.id}/pay`);
  check('Bayar cicilan: body membawa charge_id, nominal angsuran, bunga dari bukti, akun BCA',
    bayar && bayar.body.charge_id === okt.id && bayar.body.nominal === 5500000 && bayar.body.bunga === 1500000 && bayar.body.account_id === pickup.account_id,
    JSON.stringify(bayar?.body));

  // Riwayat: angsuran lunas menyebut pokok & bunga
  await page.evaluate(s => openRiwayatLangganan(s), pickup.id); await page.waitForTimeout(300);
  check('Riwayat cicilan: angsuran Sep lunas dengan pokok & bunga',
    (await text(page, '#lgr-body')).includes(`pokok ${rpL(sep.pokok)} · bunga ${rpL(sep.bunga)}`), await text(page, '#lgr-body'));
  await page.evaluate(() => cModal('mo-langganan-riwayat')); await page.waitForTimeout(200);

  // Tambah cicilan baru: siklus & mata uang disembunyikan, akun bunga & hutang bawaan
  await page.evaluate(() => openLanggananForm()); await page.waitForTimeout(400);
  const awalTersembunyi = await page.locator('#lg-cicilan-fld').isHidden();
  await page.locator('#mo-langganan .csel:has(#lg-jenis) .csel-trigger').click();
  await page.locator('.csel-dd.open .csel-item[data-val="cicilan"]').click(); await page.waitForTimeout(200);
  check('Form cicilan: field pokok/angsuran terakhir/akun hutang muncul, siklus & mata uang hilang, akun bunga 5-7004',
    awalTersembunyi && await page.locator('#lg-cicilan-fld').isVisible() && await page.locator('#lg-siklus-fld').isHidden()
    && await page.locator('#lg-uang-row').isHidden() && (await text(page, '#lg-coa-lbl')) === 'Akun bunga'
    && await page.evaluate(() => csVal('lg-coa')) === '5-7004' && await page.evaluate(() => csVal('lg-hutang')) === '2-2003'
    && (await text(page, '#lg-nominal-lbl')) === 'Angsuran per bulan *');
  await page.fill('#lg-nama', 'Cicilan mesin');
  await page.fill('#lg-nominal', '2000000');
  await page.locator('#mo-langganan .mft .btn-acc').click(); await page.waitForTimeout(300);
  const ditolak = !bodies.some(b => b.m === 'POST' && b.p === '/subscriptions');
  await page.fill('#lg-pokok', '20000000');
  await page.evaluate(() => dpSetVal('lg-berakhir', '2027-10-05'));
  await page.locator('#mo-langganan .mft .btn-acc').click(); await page.waitForTimeout(500);
  const tambah = bodies.find(b => b.m === 'POST' && b.p === '/subscriptions')?.body || {};
  check('Form cicilan: tanpa sisa pokok ditolak di form; simpan → jenis cicilan, bulanan, rupiah, pokok, angsuran terakhir, akun',
    ditolak && tambah.jenis === 'cicilan' && tambah.siklus === 'monthly' && tambah.mata_uang === 'IDR' && tambah.pokok_awal === 20000000
    && tambah.berakhir === '2027-10-05' && tambah.hutang_coa_kode === '2-2003' && tambah.coa_kode === '5-7004' && tambah.nominal === 2000000,
    JSON.stringify(tambah));
  await shot(page, 'langganan-cicilan-1440.png');

  // Biaya rutin ditagih Euro (pemilik 6 Nov 2026): harga valas berlabel EUR, ikut terkirim
  await page.evaluate(() => openLanggananForm()); await page.waitForTimeout(400);
  await page.locator('#mo-langganan .csel:has(#lg-mata-uang) .csel-trigger').click();
  await page.locator('.csel-dd.open .csel-item[data-val="EUR"]').click(); await page.waitForTimeout(200);
  const labelEur = await text(page, '#lg-valas-lbl');
  const valasTampil = await page.locator('#lg-valas-fld').isVisible();
  await page.fill('#lg-nama', 'Dualhook');
  await page.fill('#lg-harga-valas', '14');
  await page.fill('#lg-nominal', '250000');
  const sebelumEur = bodies.length;
  await page.locator('#mo-langganan .mft .btn-acc').click(); await page.waitForTimeout(500);
  const eur = bodies.slice(sebelumEur).find(b => b.m === 'POST' && b.p === '/subscriptions')?.body || {};
  check('Form langganan: pilihan Euro → field "Harga (EUR)", simpan mengirim mata_uang EUR + harga_valas',
    valasTampil && labelEur === 'Harga (EUR)' && eur.mata_uang === 'EUR' && eur.harga_valas === 14 && eur.jenis === 'biaya',
    `${labelEur} ${JSON.stringify(eur)}`);
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 390, touch: true, theme: 'light', label: 'langganan-cicilan-hp' });
  await go(page, 'keuangan', 1200);
  await page.evaluate(() => switchKeuTab('langganan')); await page.waitForTimeout(800);
  check('[390] Langganan dengan cicilan: tanpa scroll samping, 4 kartu ringkasan', (await overflowX(page)) <= 0
    && await page.locator('#lg-root .lg-summary.ada-cicilan .keu-chip').count() === 4);
  await shot(page, 'langganan-cicilan-390.png', { fullPage: true });
  await ctx.close();
}
// 16. Tampilan HP layar harian (390, layar sentuh = pointer: coarse). Alur status tidak berubah;
//     tablet/desktop dibuktikan identik dengan erp-style-dump (LEBAR=1440,820). Lihat CLAUDE.md
//     "Tampilan HP layar harian".
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-penjualan' });
  await go(page, 'penjualan', 1800);
  const st = () => page.evaluate(() => {
    const kartu = document.querySelector('#ord-list .hrow')?.getBoundingClientRect();
    const btn = document.getElementById('ord-filter-btn');
    return {
      kartuTop: kartu ? kartu.top / innerHeight : 1,
      dari: document.getElementById('ord-custom-period').getClientRects().length > 0,
      btn: btn.textContent.trim(), btnH: btn.getBoundingClientRect().height,
      diSheet: document.querySelectorAll('#ord-filter-isi .ord-filter-set').length,
      tab: document.querySelector('#ord-tabs .ord-tab').getBoundingClientRect().height,
    };
  });
  let s0 = await st();
  check('[HP] Penjualan: kartu order pertama mulai < 45% tinggi layar', s0.kartuTop < 0.45, s0.kartuTop.toFixed(2));
  check('[HP] Penjualan: DARI/SAMPAI tersembunyi, filter pindah ke sheet, tombol "Filter" ≥ 40px', !s0.dari && s0.diSheet === 2 && s0.btn === 'Filter' && s0.btnH >= 40 && s0.tab >= 40, JSON.stringify(s0));
  check('[HP] Penjualan: tanpa scroll samping', (await overflowX(page)) <= 0);
  // Rombak HP tahap 2a (pemilik 26 Nov 2026): kartu pembuka, KPI berdua-dua, chip status, baris ringkas
  const p2a = await page.evaluate(() => {
    const ph = document.querySelector('#page-penjualan > .ph');
    const chips = [...document.querySelectorAll('#ord-summary .ord-sum-chip')].map(c => c.getBoundingClientRect());
    const tabOn = document.querySelector('#ord-tabs .ord-tab.on');
    const rows = [...document.querySelectorAll('#ord-list .hrow')];
    const r0 = rows[0];
    return {
      judul: getComputedStyle(ph.querySelector('.ptitle')).display !== 'none' && ph.querySelector('.ptitle').textContent.trim(),
      kartu: getComputedStyle(ph).backgroundColor !== 'rgba(0, 0, 0, 0)',
      kpiLebar: chips[0] ? Math.round(chips[0].width) : 0,
      tabOnBg: tabOn ? getComputedStyle(tabOn).backgroundColor : '',
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      baris: rows.length,
      r0: r0 ? { judul: r0.querySelector('.hrow-title').textContent.trim(), sub: r0.querySelector('.hrow-sub').textContent.trim(), amt: r0.querySelector('.hrow-amt').textContent.trim(), tag: r0.querySelector('.hrow-tag').textContent.trim(), h: Math.round(r0.getBoundingClientRect().height) } : null,
      telat: rows.filter(r => r.querySelector('.hrow-tag--bad')?.textContent.startsWith('Telat')).length,
      tabelSembunyi: getComputedStyle(document.querySelector('#ord-list .tw')).display === 'none',
    };
  });
  check('[HP 2a] Penjualan: kartu pembuka berjudul "Penjualan" + tombol pil Buat Order',
    p2a.judul === 'Penjualan' && p2a.kartu && (await page.locator('#page-penjualan .po-btn-wrap .btn-acc').evaluate(b => parseFloat(getComputedStyle(b).borderTopLeftRadius) > 100)), JSON.stringify(p2a));
  check('[HP 2a] KPI berdua-dua (±175 px), chip status aktif = merah Lacos', p2a.kpiLebar >= 150 && p2a.kpiLebar <= 190 && p2a.tabOnBg === 'rgb(232, 41, 58)', JSON.stringify(p2a));
  check('[HP 2a] baris ringkas: pelanggan, nomor · deadline/bayar, nominal, status; tabel tersembunyi',
    p2a.baris === 10 && p2a.r0?.judul === 'Toko Kopi Senja' && p2a.r0.sub.startsWith('LCS-2610-0042') && p2a.r0.amt.startsWith('Rp') && p2a.r0.tag.length > 0 && p2a.r0.h >= 60 && p2a.tabelSembunyi, JSON.stringify(p2a));
  check('[HP 2a] order lewat deadline → tag "Telat · tanggal"', p2a.telat >= 1, JSON.stringify(p2a));
  await shot(page, 'hp-penjualan-390.png');
  await page.locator('#ord-filter-btn').click(); await page.waitForTimeout(500);
  check('[HP] Filter: sheet terbuka', await page.locator('#mo-ord-filter').evaluate(el => el.classList.contains('on')));
  const muat = []; // log harness hanya mencatat path; query diambil langsung dari request
  page.on('request', r => { if (/\/orders\?/.test(r.url())) muat.push(r.url()); });
  await page.locator('#ord-period-chips .ord-fchip', { hasText: 'Pilih Tanggal' }).click(); await page.waitForTimeout(400);
  await page.locator('#ord-tipe-chips .ord-fchip', { hasText: 'Direct' }).click(); await page.waitForTimeout(800);
  s0 = await st();
  check('[HP] sheet: "Pilih Tanggal" memunculkan DARI/SAMPAI, tipe Direct → "Filter (2)" + GET tipe=direct',
    s0.dari && s0.btn === 'Filter (2)' && muat.some(u => u.includes('tipe=direct')), JSON.stringify(s0) + ' ' + muat.join(','));
  await page.locator('#ord-period-from-trigger').click(); await page.waitForTimeout(400);
  const dp = await page.evaluate(() => {
    const cal = document.getElementById('dp-cal'), r = cal.getBoundingClientRect();
    return { buka: cal.classList.contains('dp-open'), atas: cal.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) };
  });
  check('[HP] sheet: pemilih tanggal terbuka di atas sheet', dp.buka && dp.atas, JSON.stringify(dp));
  await page.evaluate(() => _dpClose()); await page.waitForTimeout(200);
  await shot(page, 'hp-filter-sheet-390.png');
  await page.evaluate(() => history.back()); await page.waitForTimeout(500);
  check('[HP] tombol kembali menutup sheet filter', !(await page.locator('#mo-ord-filter').evaluate(el => el.classList.contains('on'))));
  await page.setViewportSize({ width: 1024, height: 900 }); await page.waitForTimeout(500);
  const bar = await page.evaluate(() => ({
    diBar: [...document.querySelectorAll('.ord-filter-set')].every(x => x.parentElement.classList.contains('ord-filter-bar')),
    btn: getComputedStyle(document.getElementById('ord-filter-btn')).display,
  }));
  check('[HP→1024] filter kembali ke bar, tombol Filter tersembunyi', bar.diBar && bar.btn === 'none', JSON.stringify(bar));
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
  check('[1024→HP] filter pindah lagi ke sheet', (await st()).diSheet === 2);

  // Rombak HP 2a: detail order meluncur dari kanan; geser dari tepi kiri menutupnya
  await page.locator('#ord-list .hrow').first().click(); await page.waitForTimeout(900);
  const anim = await page.evaluate(() => getComputedStyle(document.querySelector('#mo-ord > .modal')).animationName);
  check('[HP 2a] detail order: animasi meluncur dari kanan (hp-push-in)', anim === 'hp-push-in', anim);
  await page.evaluate(() => {
    const el = document.querySelector('#mo-ord > .modal');
    const t = (x, y) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [t(6, 400)], changedTouches: [t(6, 400)], bubbles: true, cancelable: true }));
    el.dispatchEvent(new TouchEvent('touchmove', { touches: [t(60, 404)], changedTouches: [t(60, 404)], bubbles: true, cancelable: true }));
    el.dispatchEvent(new TouchEvent('touchmove', { touches: [t(250, 406)], changedTouches: [t(250, 406)], bubbles: true, cancelable: true }));
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(250, 406)], bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(500);
  check('[HP 2a] geser dari tepi kiri > ⅓ layar menutup detail order', !(await page.locator('#mo-ord').evaluate(el => el.classList.contains('on'))));
  await page.locator('#ord-list .hrow').first().click(); await page.waitForTimeout(900);
  await page.evaluate(() => {
    const el = document.querySelector('#mo-ord > .modal');
    const t = (x, y) => new Touch({ identifier: 2, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [t(6, 400)], changedTouches: [t(6, 400)], bubbles: true, cancelable: true }));
    el.dispatchEvent(new TouchEvent('touchmove', { touches: [t(70, 402)], changedTouches: [t(70, 402)], bubbles: true, cancelable: true }));
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(70, 402)], bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(500);
  check('[HP 2a] geser pendek tidak menutup detail (kembali ke tempat)', await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);

  // Modal order mode Penjualan: sheet selebar layar, bilah aksi terlihat tanpa gulir,
  // nama item tidak terpotong, input 16px (Safari iPhone tidak memperbesar layar).
  const modal = () => page.evaluate(() => {
    const m = document.querySelector('#mo-ord .modal').getBoundingClientRect();
    const act = document.getElementById('mo-ord-act'), a = act?.getBoundingClientRect();
    const terlihat = !!a && a.top >= 0 && a.bottom <= innerHeight && act.contains(document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2));
    const nama = [...document.querySelectorAll('#mo-ord .od-item-row:not(.od-item-head) .od-it-nama')].map(e => Math.round(e.getBoundingClientRect().width));
    const kecil = [...document.querySelectorAll('#mo-ord input, #mo-ord select, #mo-ord textarea')]
      .filter(e => e.getClientRects().length && !['hidden', 'file', 'checkbox', 'radio'].includes(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.className);
    return { kiri: m.left, lebar: m.width, terlihat, nama, kecil };
  });
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(1500);
  let m = await modal();
  check('[HP] modal order: sheet 390px, tombol status terlihat tanpa gulir', m.kiri === 0 && m.lebar === 390 && m.terlihat, JSON.stringify(m));
  check('[HP] modal order: nama item (berdimensi) tidak terpotong', m.nama.length === 2 && m.nama.every(w => w > 150), JSON.stringify(m.nama));
  check('[HP] modal order: input 16px (tanpa zoom iPhone)', m.kecil.length === 0, m.kecil.join(','));
  await page.evaluate(() => toggleFinanceInfo()); await page.waitForTimeout(400);
  await page.evaluate(i => startEditOrdItem(i), id(1901)); await page.waitForTimeout(400);
  m = await modal();
  check('[HP] modal order: dengan HPP & baris diedit tetap tidak terpotong, input 16px', m.nama.every(w => w > 150) && m.kecil.length === 0 && m.terlihat, JSON.stringify(m));
  await shot(page, 'hp-order-edit-390.png');
  await page.evaluate(() => { cancelEditOrdItem(); toggleFinanceInfo(); });
  const ujung = await page.evaluate(async () => {
    const s = document.querySelector('#mo-ord .od-split'); s.scrollTop = s.scrollHeight;
    await new Promise(r => setTimeout(r, 300));
    const isi = [...document.querySelectorAll('#mo-ord-rail > *')].filter(e => e.getClientRects().length).pop().getBoundingClientRect();
    const bar = document.querySelector('#mo-ord .od-rail-actions').getBoundingClientRect();
    return { isiBawah: Math.round(isi.bottom), barAtas: Math.round(bar.top) };
  });
  check('[HP] modal order: ujung gulir tidak tertutup bilah aksi', ujung.isiBawah <= ujung.barAtas, JSON.stringify(ujung));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(400);
  await ctx.close();
}
// Timeline HP: tab kolom (bawaan per peran, diingat), satu kolom selebar layar, tombol ≥ 40px,
// garis hari ini di Kalender tepat di kolom hari ini.
{
  const { ctx, page } = await open({ width: 390, touch: true, user: USERS.cs, label: 'hp-timeline' });
  await go(page, 'timeline', 1800);
  const tl = () => page.evaluate(() => ({
    tab: [...document.querySelectorAll('#tl-col-tabs .tl-col-tab')].filter(b => b.getAttribute('aria-selected') === 'true').map(b => b.dataset.kolom).join(),
    tabH: Math.min(...[...document.querySelectorAll('#tl-col-tabs .tl-col-tab')].map(b => b.getBoundingClientRect().height)),
    kolom: [...document.querySelectorAll('#kanban-board > .kanban-col')].filter(c => c.getClientRects().length).map(c => c.dataset.kolom).join(),
    lebar: Math.round([...document.querySelectorAll('#kanban-board > .kanban-col')].find(c => c.getClientRects().length)?.getBoundingClientRect().width || 0),
    qbtn: Math.min(...[...document.querySelectorAll('#kanban-board .kcard-qbtn')].filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect().height)),
  }));
  let t = await tl();
  check('[HP] Timeline CS: tab bawaan Finalisasi, satu kolom selebar layar', t.tab === 'serah' && t.kolom === 'serah' && t.lebar >= 340 && t.tabH >= 40, JSON.stringify(t));
  check('[HP] Timeline: tombol cepat kartu ≥ 40px', t.qbtn >= 40, String(t.qbtn));
  check('[HP] Timeline: tanpa scroll samping', (await overflowX(page)) <= 0);
  // Rombak HP 2c: kepala = kartu, tab = chip merah (chip aktif Final terlihat walau paling kanan),
  // kolom tanpa bingkai & judul, kartu: pelanggan di atas nomor, tombol aksi selebar kartu
  const c2 = await page.evaluate(() => {
    const ph = document.querySelector('#page-timeline > .ph'), bar = document.getElementById('tl-col-tabs');
    const on = bar.querySelector('[aria-selected="true"]'), rOn = on.getBoundingClientRect(), rBar = bar.getBoundingClientRect();
    const col = [...document.querySelectorAll('#kanban-board > .kanban-col')].find(k => k.getClientRects().length);
    const kartu = col.querySelector('.kcard'), rK = kartu.getBoundingClientRect();
    const btn = kartu.querySelector('.kcard-qbtn').getBoundingClientRect();
    return {
      judul: ph.querySelector('.ptitle').getClientRects().length > 0, phBg: getComputedStyle(ph).backgroundColor,
      chipBg: getComputedStyle(on).backgroundColor, chipTerlihat: rOn.left >= rBar.left - 1 && rOn.right <= rBar.right + 1,
      kolomHd: !!col.querySelector('.kanban-col-hd').getClientRects().length, kolomBorder: getComputedStyle(col).borderTopWidth,
      urut: kartu.querySelector('.kcard-customer').getBoundingClientRect().top < kartu.querySelector('.kcard-nomor').getBoundingClientRect().top,
      tombol: Math.round(btn.width), isiKartu: Math.round(rK.width - 28),
    };
  });
  check('[HP 2c] Timeline: kepala jadi kartu berjudul "Timeline"', c2.judul && c2.phBg !== 'rgba(0, 0, 0, 0)', JSON.stringify(c2));
  check('[HP 2c] tab kolom = chip, aktif merah Lacos dan terlihat (Final digeser masuk)', c2.chipBg === 'rgb(232, 41, 58)' && c2.chipTerlihat, JSON.stringify(c2));
  check('[HP 2c] kolom tanpa bingkai & judul kolom (judul sudah di chip)', !c2.kolomHd && c2.kolomBorder === '0px', JSON.stringify(c2));
  check('[HP 2c] kartu: pelanggan di atas nomor, tombol aksi selebar kartu', c2.urut && Math.abs(c2.tombol - c2.isiKartu) <= 2, JSON.stringify(c2));
  await page.locator('#kanban-board .kanban-col[data-kolom="serah"] .kcard-qbtn').first().click(); await page.waitForTimeout(700);
  check('[HP 2c] tombol "Selesaikan" di kartu membuka sheet Selesaikan (alur tidak berubah)', await page.locator('#mo-finalisasi.on').count() === 1);
  await page.evaluate(() => cModal('mo-finalisasi')); await page.waitForTimeout(300);
  await shot(page, 'hp-timeline-390.png');
  await page.locator('#tl-col-tabs .tl-col-tab[data-kolom="produksi"]').click(); await page.waitForTimeout(400);
  t = await tl();
  check('[HP] tab Produksi: kolom Produksi saja', t.tab === 'produksi' && t.kolom === 'produksi', JSON.stringify(t));
  await page.reload(); await page.waitForSelector('#app-loader.hide', { state: 'attached', timeout: 20000 });
  await go(page, 'timeline', 1800);
  check('[HP] pilihan tab diingat sesudah muat ulang', (await tl()).tab === 'produksi');
  await page.evaluate(() => setTlView('calendar')); await page.waitForTimeout(800);
  const cal = await page.evaluate(() => {
    const d = document.querySelector('.tl-cal-day.today').getBoundingClientRect(), g = document.querySelector('.tl-cal-today-line').getBoundingClientRect();
    return { selisih: Math.abs((d.left + d.width / 2) - (g.left + g.width / 2)), tab: getComputedStyle(document.getElementById('tl-col-tabs')).display };
  });
  check('[HP] Kalender: garis hari ini di tengah kolom hari ini, tab kolom tersembunyi', cal.selisih <= 2 && cal.tab === 'none', JSON.stringify(cal));
  await ctx.close();
}
// roleCategory = roles.kind dari JWT (USERS.staf di harness tidak membawanya)
for (const [who, user, harap] of [['desain', USERS.desain, 'desain'], ['produksi', { ...USERS.staf, roleCategory: 'production' }, 'produksi'], ['cutting', USERS.cutting, 'cutting']]) {
  const { ctx, page } = await open({ width: 390, touch: true, user, label: `hp-timeline-${who}` });
  await go(page, 'timeline', 1800);
  const { tab, kolom } = await page.evaluate(() => ({
    tab: document.querySelector('#tl-col-tabs .tl-col-tab[aria-selected="true"]')?.dataset.kolom,
    kolom: [...document.querySelectorAll('#kanban-board > .kanban-col')].filter(c => c.getClientRects().length).map(c => c.dataset.kolom).join(),
  }));
  // Kolom yang tampil ikut diperiksa: aturan "satu kolom" di CSS ditulis per kunci kolom.
  check(`[HP] Timeline ${who}: tab bawaan ${harap}, hanya kolom itu yang tampil`, tab === harap && kolom === harap, JSON.stringify({ tab, kolom }));
  await ctx.close();
}
// Layar laptop (1366) dan 1440: kelima kolom muat tanpa gulir samping.
for (const lebarLayar of [1440, 1366]) {
  const { ctx, page } = await open({ width: lebarLayar, label: `timeline-${lebarLayar}-tab` });
  await go(page, 'timeline', 1500);
  const d = await page.evaluate(() => {
    const board = document.getElementById('kanban-board');
    const cols = [...board.querySelectorAll(':scope > .kanban-col')].filter(c => c.getClientRects().length);
    return {
      tab: getComputedStyle(document.getElementById('tl-col-tabs')).display,
      kolom: cols.length,
      gulirSamping: board.scrollWidth - board.clientWidth,
      lebar: cols.map(c => Math.round(c.getBoundingClientRect().width)),
    };
  });
  check(`[${lebarLayar}] Timeline: tab kolom tersembunyi, kelima kolom tampil`, d.tab === 'none' && d.kolom === 5, JSON.stringify(d));
  check(`[${lebarLayar}] Timeline: kelima kolom muat tanpa gulir samping (lebar 220–304)`, d.gulirSamping <= 0 && d.lebar.every(w => w >= 220 && w <= 304), JSON.stringify(d));
  await ctx.close();
}

// Rombak HP 2d — HR & Absensi: kepala kartu (Refresh = ikon), KPI berdua-dua digeser, tab chip
// (tab aktif digeser masuk layar), chip filter satu baris, kartu payroll dengan tombol sebaris,
// kartu "Absen Hari Ini" = kartu fitur merah, Absensi: aksi sebaris digeser.
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-2d-hr' });
  await go(page, 'hr', 1500);
  const hr = await page.evaluate(() => {
    const ph = document.querySelector('#page-hr > .ph'), ref = document.querySelector('#hr-action-area > .btn');
    const aksi = document.querySelector('#hr-tab-actions .btn').getBoundingClientRect();
    const grid = document.querySelector('.hr-kpi-grid'), ubin = grid.querySelector('.hr-kpi-tile').getBoundingClientRect();
    const chips = [...document.querySelectorAll('.hr-chips .keu-fchip')].map(c => Math.round(c.getBoundingClientRect().top));
    return {
      judul: ph.querySelector('.ptitle').textContent, judulTampil: ph.querySelector('.ptitle').getClientRects().length > 0,
      refresh: Math.round(ref.getBoundingClientRect().width), aksiLebar: Math.round(aksi.width), phLebar: Math.round(ph.getBoundingClientRect().width),
      ubin: Math.round(ubin.width), geser: grid.scrollWidth > grid.clientWidth, label: getComputedStyle(grid.querySelector('.hr-kpi-lbl')).textTransform,
      wadah: getComputedStyle(document.querySelector('#page-hr > .card')).backgroundColor, chipSebaris: new Set(chips).size === 1,
    };
  });
  check('[HP 2d] HR: kepala kartu "HR & SDM", Refresh = tombol ikon 40px, aksi tab selebar kartu',
    hr.judul === 'HR & SDM' && hr.judulTampil && hr.refresh === 40 && hr.aksiLebar >= hr.phLebar - 40, JSON.stringify(hr));
  check('[HP 2d] HR: KPI berdua-dua digeser, label kalimat biasa', hr.ubin >= 148 && hr.ubin <= 190 && hr.geser && hr.label === 'none', JSON.stringify(hr));
  check('[HP 2d] HR: tanpa kartu pembungkus tab, chip filter satu baris', hr.wadah === 'rgba(0, 0, 0, 0)' && hr.chipSebaris, JSON.stringify(hr));
  await page.evaluate(() => switchHrTab('loans')); await page.waitForTimeout(500);
  const tab = await page.evaluate(() => { const b = document.getElementById('hr-tabs'), on = b.querySelector('.ord-tab.on').getBoundingClientRect(), r = b.getBoundingClientRect(); return { kiri: on.left >= r.left - 1, kanan: on.right <= r.right + 1 }; });
  check('[HP 2d] HR: tab aktif paling kanan (Kasbon) digeser masuk layar', tab.kiri && tab.kanan, JSON.stringify(tab));
  await page.evaluate(() => switchHrTab('payroll')); await page.waitForTimeout(500);
  const bayar = await page.evaluate(() => [...document.querySelector('.hr-pay-card .hr-pay-actions').querySelectorAll('.btn')].map(b => Math.round(b.getBoundingClientRect().top)));
  check('[HP 2d] HR: tombol kartu payroll sebaris', bayar.length >= 2 && new Set(bayar).size === 1, JSON.stringify(bayar));
  check('[HP 2d] HR: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'hp-2d-hr-payroll.png');
  await go(page, 'absensi', 1500);
  const att = await page.evaluate(() => {
    const ph = document.querySelector('#page-absensi > .ph'), t = ph.querySelector('.ptitle').getBoundingClientRect();
    const aksi = [...ph.querySelectorAll('.att-actions > .btn')].map(b => Math.round(b.getBoundingClientRect().top));
    return { judulTinggi: Math.round(t.height), aksiSebaris: new Set(aksi).size === 1, n: aksi.length };
  });
  check('[HP 2d] Absensi: judul satu baris, tujuh aksi sebaris digeser (dulu tiga baris)', att.judulTinggi <= 30 && att.aksiSebaris && att.n >= 6, JSON.stringify(att));
  check('[HP 2d] Absensi: tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'hp-2d-absensi.png');
  await ctx.close();
}
{
  const selfie = { aktif: true, wifi: true, taps: [{ jenis: 'masuk', waktu: '2026-10-08T01:09:00Z', peringatan: [] }] };
  const { ctx, page } = await open({ width: 390, touch: true, user: USERS.staf, selfie, label: 'hp-2d-selfie' });
  await go(page, 'hr', 1500);
  const k = await page.evaluate(() => {
    const c = document.querySelector('#hr-selfie .selfie-card'), taps = [...c.querySelectorAll('.selfie-tap')].map(t => Math.round(t.getBoundingClientRect().top));
    const utama = c.querySelector('.selfie-actions .btn-acc');
    return { latar: getComputedStyle(c).backgroundImage.includes('gradient'), sebaris: new Set(taps).size === 1, utama: utama?.textContent.trim(), utamaBg: utama && getComputedStyle(utama).backgroundColor };
  });
  check('[HP 2d] Absen Hari Ini: kartu fitur merah, Masuk/Pulang berdampingan, tombol utama putih "Absen Pulang"',
    k.latar && k.sebaris && k.utama === 'Absen Pulang' && k.utamaBg === 'rgb(255, 255, 255)', JSON.stringify(k));
  await shot(page, 'hp-2d-absen-hari-ini.png');
  await ctx.close();
}

// Rombak HP 2e — Closing Harian: judul + baris tanggal/status = satu kartu pembuka; seksi "Uang"
// tanpa bingkai, kartu akun kas/bank berdiri sendiri. Logika closing tidak berubah (cek §15b dst.).
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-2e-closing' });
  await go(page, 'closing', 1800);
  const c = await page.evaluate(() => {
    const ph = document.querySelector('#page-closing > .ph'), hd = document.querySelector('#page-closing .clo-head');
    const uang = [...document.querySelectorAll('#page-closing .clo-sec')].find(x => x.querySelector(':scope > .clo-akun-list'));
    const akun = uang.querySelector('.clo-akun'), cs = getComputedStyle(akun);
    return {
      judul: ph.querySelector('.ptitle').getClientRects().length > 0, sambung: Math.abs(ph.getBoundingClientRect().bottom - hd.getBoundingClientRect().top) <= 1,
      latarSama: getComputedStyle(ph).backgroundColor === getComputedStyle(hd).backgroundColor,
      uangBingkai: getComputedStyle(uang).borderTopWidth, akunSudut: cs.borderTopLeftRadius, akunLatar: cs.backgroundColor === getComputedStyle(hd).backgroundColor,
    };
  });
  check('[HP 2e] Closing: judul + tanggal/status jadi satu kartu pembuka', c.judul && c.sambung && c.latarSama, JSON.stringify(c));
  check('[HP 2e] Closing: seksi Uang tanpa bingkai, kartu akun berdiri sendiri (sudut 18px)', c.uangBingkai === '0px' && c.akunSudut === '18px' && c.akunLatar, JSON.stringify(c));
  check('[HP 2e] Closing: bilah simpan tetap tampil, tanpa scroll samping', await page.locator('#clo-bar').isVisible() && (await overflowX(page)) <= 0);
  await shot(page, 'hp-2e-closing.png');
  await ctx.close();
}

// Rombak HP 3a — kerangka halaman sisanya: kepala = kartu pembuka berjudul, KPI digeser,
// daftar kartu berdiri sendiri tanpa mono, Pengaturan satu kolom.
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-3a' });
  const kepalaGagal = [], gulirGagal = [];
  for (const pg of ['keuangan', 'pengadaan', 'tools', 'pelanggan', 'database', 'supplier', 'produk', 'calc', 'katalog', 'leads', 'settings', 'user-manager', 'template']) {
    await go(page, pg, 1200);
    const k = await page.evaluate(pg => {
      const ph = document.querySelector(`#page-${pg} > .ph`), cs = getComputedStyle(ph);
      return { judul: ph.querySelector('.ptitle').getClientRects().length > 0, sub: ph.querySelector('.psub')?.getClientRects().length > 0, sudut: cs.borderTopLeftRadius, latar: cs.backgroundColor };
    }, pg);
    if (!k.judul || k.sub || k.sudut !== '18px' || k.latar === 'rgba(0, 0, 0, 0)') kepalaGagal.push(`${pg}:${JSON.stringify(k)}`);
    if ((await overflowX(page)) > 0) gulirGagal.push(pg);
  }
  check('[HP 3a] 13 halaman: kepala = kartu pembuka berjudul (teks panjang disembunyikan)', !kepalaGagal.length, kepalaGagal.join(' | '));
  check('[HP 3a] 13 halaman: tanpa scroll samping', !gulirGagal.length, gulirGagal.join(','));
  await go(page, 'pelanggan', 1200);
  const pl = await page.evaluate(() => {
    const s = document.querySelector('#page-pelanggan .master-summary'), m = document.querySelector('#page-pelanggan .mcard');
    return {
      geser: s.scrollWidth > s.clientWidth, ubin: Math.round(s.firstElementChild.getBoundingClientRect().width), label: getComputedStyle(s.querySelector('.master-stat-lbl')).textTransform,
      wadah: getComputedStyle(m.closest('.card')).backgroundColor, mono: /mono/i.test(getComputedStyle(m.querySelector('.mcard-ono')).fontFamily),
    };
  });
  check('[HP 3a] Pelanggan: KPI berdua-dua digeser, label kalimat biasa', pl.geser && pl.ubin >= 148 && pl.ubin <= 190 && pl.label === 'none', JSON.stringify(pl));
  check('[HP 3a] Pelanggan: kartu daftar tanpa kartu pembungkus, nomor tanpa mono', pl.wadah === 'rgba(0, 0, 0, 0)' && !pl.mono, JSON.stringify(pl));
  await go(page, 'database', 1200);
  const lbl = await page.evaluate(() => getComputedStyle(document.querySelector('#dt-summary-grid .clbl')).textTransform);
  check('[HP 3a] Bahan Baku: label KPI kalimat biasa', lbl === 'none', lbl);
  await go(page, 'settings', 1200);
  const set = await page.evaluate(() => [...document.querySelectorAll('#page-settings > .g2 > .card')].map(c => Math.round(c.getBoundingClientRect().width)));
  check('[HP 3a] Pengaturan: kartu satu kolom selebar layar (dulu dua kolom ±165px)', set.length >= 2 && set.every(w => w >= 340), JSON.stringify(set));
  await shot(page, 'hp-3a-pengaturan.png');
  await ctx.close();
}

// Rombak HP 3b — tab & filter: tab chip satu baris (aktif merah), filter tanpa kartu dengan chip satu
// baris digeser, kotak cari 16px di layar sentuh (dulu inline 11px → iPhone memperbesar layar).
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-3b' });
  const ukur = (tabSel, chipSel, cariSel) => page.evaluate(([tabSel, chipSel, cariSel]) => {
    const atas = sel => new Set([...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().top))).size;
    const on = document.querySelector(`${tabSel}.on`), cari = document.querySelector(cariSel);
    const chip = document.querySelector(chipSel);
    return {
      tabSebaris: atas(tabSel) === 1, tabOn: on && getComputedStyle(on).backgroundColor,
      chipSebaris: atas(chipSel) === 1, chipKiri: chip ? Math.round(chip.getBoundingClientRect().left) : null,
      cariFont: cari && getComputedStyle(cari).fontSize, cariLebar: cari ? Math.round(cari.getBoundingClientRect().width) : 0,
    };
  }, [tabSel, chipSel, cariSel]);
  await go(page, 'keuangan', 1500);
  const keu = await ukur('#keu-tabs .keu-tab', '#keu-filter-transaksi .keu-fchips:first-of-type .keu-fchip', '#pb-search');
  check('[HP 3b] Keuangan: tab chip sebaris (aktif merah), chip Periode sebaris mulai dekat label, cari 16px',
    keu.tabSebaris && keu.tabOn === 'rgb(232, 41, 58)' && keu.chipSebaris && keu.chipKiri < 100 && keu.cariFont === '16px', JSON.stringify(keu));
  const pbWadah = await page.evaluate(() => getComputedStyle(document.querySelector('#view-transaksi > .card:has(> #pb-list)')).backgroundColor);
  check('[HP 3b] Keuangan: daftar transaksi tanpa kartu pembungkus', pbWadah === 'rgba(0, 0, 0, 0)', pbWadah);
  await go(page, 'pengadaan', 1500);
  const peng = await ukur('#peng-sectabs .peng-sectab', '#peng-status-chips .peng-fchip', '#peng-srch');
  check('[HP 3b] Pengadaan: tab chip (aktif merah), chip status sebaris, cari 16px', peng.tabSebaris && peng.tabOn === 'rgb(232, 41, 58)' && peng.chipSebaris && peng.chipKiri < 100 && peng.cariFont === '16px', JSON.stringify(peng));
  await go(page, 'produk', 1500);
  const prod = await ukur('#prod-kat-chips .prod-fchip', '#prod-kat-chips .prod-fchip', '#prod-srch');
  check('[HP 3b] Produk: chip kategori sebaris, cari selebar layar 16px', prod.chipSebaris && prod.cariFont === '16px' && prod.cariLebar >= 340, JSON.stringify(prod));
  await go(page, 'tools', 1500);
  const alat = await ukur('#tools-tabs .tools-tab', '#tools-cat-chips .tools-fchip', '#tools-srch');
  check('[HP 3b] Alat: tab chip (aktif merah), chip kategori sebaris, cari selebar layar', alat.tabSebaris && alat.tabOn === 'rgb(232, 41, 58)' && alat.chipSebaris && alat.cariLebar >= 340, JSON.stringify(alat));
  check('[HP 3b] tanpa scroll samping', (await overflowX(page)) <= 0);
  await shot(page, 'hp-3b-alat.png');
  await ctx.close();
}
{
  // Desktop: kotak cari tetap 11px selebar dulu (inline lama → kelas bernilai sama)
  const { ctx, page } = await open({ width: 1440, label: 'hp-3b-desktop' });
  await go(page, 'keuangan', 1500);
  const d = await page.evaluate(() => { const c = document.getElementById('pb-search'), cs = getComputedStyle(c); return { font: cs.fontSize, lebar: Math.round(c.getBoundingClientRect().width), tab: getComputedStyle(document.querySelector('.keu-nav-tabs')).display }; });
  check('[1440] Keuangan: cari 11px 200px, pembungkus tab display:contents', d.font === '11px' && d.lebar === 200 && d.tab === 'contents', JSON.stringify(d));
  await ctx.close();
}

// Rombak HP 3c — modal biasa = lembar dari bawah: menempel di dasar selebar layar, sudut atas 22px,
// pegangan; geser kepala ke bawah menutup lewat tombol Tutup modal itu sendiri. Sheet layar penuh tetap.
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-3c' });
  await go(page, 'database', 1300);
  await page.evaluate(() => openAddMat()); await page.waitForTimeout(800);
  const geo = await page.evaluate(() => {
    const m = document.querySelector('#mo-m > .modal'), b = m.getBoundingClientRect(), cs = getComputedStyle(m);
    return { kiri: Math.round(b.left), lebar: Math.round(b.width), bawah: Math.round(innerHeight - b.bottom), sudut: cs.borderTopLeftRadius, pegangan: getComputedStyle(m, '::before').content, anim: cs.animationName };
  });
  check('[HP 3c] form Tambah Material = lembar dari bawah (selebar layar, menempel di dasar, sudut 22px, pegangan)',
    geo.kiri === 0 && geo.lebar === 390 && geo.bawah === 0 && geo.sudut === '22px' && geo.pegangan === '""' && geo.anim === 'sheet-in', JSON.stringify(geo));
  // Jari sungguhan: tahan sejenak sebelum diangkat — geser cepat (flick ≥ 0,5 px/ms) memang menutup
  const geser = async dy => {
    const titik = await page.evaluate(dy => {
      const el = document.querySelector('#mo-m > .modal > .mhd'), r = el.getBoundingClientRect(), x = 200, y = r.top + 10;
      const t = (yy) => new Touch({ identifier: 1, target: el, clientX: x, clientY: yy });
      el.dispatchEvent(new TouchEvent('touchstart', { touches: [t(y)], changedTouches: [t(y)], bubbles: true, cancelable: true }));
      el.dispatchEvent(new TouchEvent('touchmove', { touches: [t(y + 20)], changedTouches: [t(y + 20)], bubbles: true, cancelable: true }));
      el.dispatchEvent(new TouchEvent('touchmove', { touches: [t(y + dy)], changedTouches: [t(y + dy)], bubbles: true, cancelable: true }));
      return y + dy;
    }, dy);
    await page.waitForTimeout(350);
    await page.evaluate(yy => {
      const el = document.querySelector('#mo-m > .modal > .mhd');
      el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [new Touch({ identifier: 1, target: el, clientX: 200, clientY: yy })], bubbles: true, cancelable: true }));
    }, titik);
  };
  await geser(40); await page.waitForTimeout(500);
  check('[HP 3c] geser pendek di kepala tidak menutup lembar', await page.locator('#mo-m.on').count() === 1);
  await geser(200); await page.waitForTimeout(500);
  check('[HP 3c] geser kepala ke bawah > 120px menutup lembar', await page.locator('#mo-m.on').count() === 0);
  await go(page, 'penjualan', 1300);
  await page.locator('#ord-list .hrow').first().click(); await page.waitForTimeout(900);
  const ord = await page.evaluate(() => { const m = document.querySelector('#mo-ord > .modal'), b = m.getBoundingClientRect(); return { tinggi: Math.round(b.height), sudut: getComputedStyle(m).borderTopLeftRadius, sheet: document.getElementById('mo-ord').classList.contains('is-sheet') }; });
  check('[HP 3c] detail order tetap sheet layar penuh (tanpa sudut lembar)', ord.sheet && ord.tinggi >= 840 && ord.sudut === '0px', JSON.stringify(ord));
  await shot(page, 'hp-3c-order.png');
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 1440, label: 'hp-3c-desktop' });
  await go(page, 'database', 1300);
  await page.evaluate(() => openAddMat()); await page.waitForTimeout(800);
  const d = await page.evaluate(() => { const m = document.querySelector('#mo-m > .modal'), b = m.getBoundingClientRect(); return { tengah: Math.abs((b.left + b.width / 2) - innerWidth / 2) < 2, bawah: Math.round(innerHeight - b.bottom), pegangan: getComputedStyle(m, '::before').content }; });
  check('[1440] modal tetap dialog di tengah tanpa pegangan', d.tengah && d.bawah > 20 && d.pegangan === 'none', JSON.stringify(d));
  await ctx.close();
}

// Rombak HP 3d — isi detail order: judul seksi kalimat biasa, seksi kolom kiri berkartu (mode
// Penjualan), baris Batalkan order di ujung (sesudah Pembayaran & Dokumen), bukan di tengah.
{
  const { ctx, page } = await open({ width: 390, touch: true, label: 'hp-3d' });
  await go(page, 'penjualan', 1300);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(1300);
  const d = await page.evaluate(() => {
    const tampil = [...document.querySelectorAll('#mo-ord .od-bahaya')].filter(e => e.getClientRects().length);
    const dok = [...document.querySelectorAll('#mo-ord-rail .od-section-title, #mo-ord-rail .od-rail-card')].filter(e => e.getClientRects().length).pop();
    const sek = document.querySelector('#mo-ord-main > .od-section'), cs = getComputedStyle(sek);
    return {
      bahaya: tampil.length, diRail: tampil[0]?.closest('#mo-ord-rail') ? true : false,
      sesudahDokumen: tampil[0] && dok ? tampil[0].getBoundingClientRect().top > dok.getBoundingClientRect().top : false,
      judul: getComputedStyle(document.querySelector('#mo-ord .od-section-title')).textTransform,
      kartu: cs.borderTopLeftRadius, latar: cs.backgroundColor !== 'rgba(0, 0, 0, 0)',
    };
  });
  check('[HP 3d] detail order: satu baris Batalkan, di ujung rail sesudah Dokumen', d.bahaya === 1 && d.diRail && d.sesudahDokumen, JSON.stringify(d));
  check('[HP 3d] detail order: judul seksi kalimat biasa, seksi kolom kiri berkartu 16px', d.judul === 'none' && d.kartu === '16px' && d.latar, JSON.stringify(d));
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 1440, label: 'hp-3d-desktop' });
  await go(page, 'penjualan', 1300);
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(1300);
  const d = await page.evaluate(() => [...document.querySelectorAll('#mo-ord .od-bahaya')].filter(e => e.getClientRects().length).map(e => e.closest('#mo-ord-main') ? 'kiri' : 'rail'));
  check('[1440] detail order: baris Batalkan tetap di dasar kolom kiri (salinan HP tersembunyi)', JSON.stringify(d) === '["kiri"]', JSON.stringify(d));
  await ctx.close();
}

// 17. Izin data penjualan: nilai order, harga item, pembayaran, SPH, dan akun kas hanya untuk
// izin penjualan/keuangan. Mock harness menyensor dengan modul Worker yang sama
// (worker/modules/order-money.js); di sini dibuktikan UI peran lain tidak lagi memintanya,
// membuka order dalam mode Timeline baca-saja dari pintu mana pun, dan tanpa error console
// (403 dari gerbang baru = error = gagal).
const URL_UANG = /\/payments$|\/documents$|\/finance\/accounts$|\/hutang|\/pembukuan|\/finance\/(?!settings\/ppn)/;
for (const [who, user] of [['desainer', USERS.desainer], ['produksi', USERS.produksi]]) {
  const { ctx, page, log } = await open({ user, label: `uang-${who}` });
  const klik = sel => page.locator(sel).first().click({ timeout: 5000 }).then(() => true, () => false);
  check(`[uang] ${who}: daftar order tanpa nilai uang`, await page.evaluate(() => ORDERS.length > 0 && ORDERS.every(o => !o._total && !o._paid && o.diskon === undefined && o.dpp_nominal === undefined)));
  // Pintu lain yang dulu membuka mode Penjualan (harga katalog, tombol batal & hapus). Produksi
  // mendarat di Dashboard; Desainer di produksi tanpa izin dashboard.
  if (user.permissions.includes('dashboard')) {
    const ada = await klik('#d-orders .d-ord-row'); await page.waitForTimeout(1500);
    check(`[uang] ${who}: Dashboard "Order Terbaru" → mode Timeline baca-saja`, ada && await page.locator('#mo-ord').evaluate(el => el.classList.contains('on') && el.classList.contains('timeline-card-mode')));
    await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  }
  await go(page, 'timeline', 1500);
  const awal = log.length;
  await page.evaluate(i => openOrdFromTimeline(i), id(901)); await page.waitForTimeout(1200);
  const modal = await text(page, '#mo-ord');
  check(`[uang] ${who}: order terbuka dari Timeline`, await page.locator('#mo-ord').evaluate(el => el.classList.contains('on')) && modal.includes('LCS-2610-0042') && modal.includes('Senja Coffee'));
  check(`[uang] ${who}: buka order tanpa request pembayaran, SPH, akun kas`, log.slice(awal).some(l => l.endsWith('/items')) && !log.slice(awal).some(l => URL_UANG.test(l)), log.slice(awal).join(' | '));
  check(`[uang] ${who}: item tanpa harga & HPP, pembayaran kosong`, await page.evaluate(() => _ojItems.length === 2 && _ojItems.every(i => i.harga_satuan === undefined && i.hpp === undefined) && _ojPays.length === 0));
  check(`[uang] ${who}: modal tanpa angka uang`, !/4\.500\.000|1\.500\.000|6\.000\.000|3\.000\.000/.test(modal), modal.slice(0, 160));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await page.evaluate(() => gsOpen()); await page.fill('#gs-input', 'LCS-2610-0047'); await page.waitForTimeout(300);
  check(`[uang] ${who}: Ctrl+K menemukan order`, await klik('#gs-results .gs-item')); await page.waitForTimeout(1500);
  check(`[uang] ${who}: Ctrl+K → mode Timeline baca-saja`, await page.locator('#mo-ord').evaluate(el => el.classList.contains('on') && el.classList.contains('timeline-card-mode')) && (await text(page, '#mo-ord')).includes('LCS-2610-0047'));
  check(`[uang] ${who}: sejak boot tanpa request uang`, !log.some(l => URL_UANG.test(l)), log.filter(l => URL_UANG.test(l)).join(' | '));
  await page.evaluate(() => cModal('mo-ord')); await page.waitForTimeout(300);
  await ctx.close();
}
// Digital Marketing (tanpa izin dashboard → mulai di Leads): Ctrl+K tetap membuka order, baca-saja.
{
  const { ctx, page, log } = await open({ user: USERS.marketing, label: 'uang-marketing' });
  check('[uang] marketing: halaman awal Leads, order tanpa nilai uang', await page.locator('#page-leads').evaluate(el => el.classList.contains('on'))
    && await page.evaluate(() => ORDERS.length > 0 && ORDERS.every(o => !o._total && !o._paid)));
  await page.evaluate(() => gsOpen()); await page.fill('#gs-input', 'LCS-2610-0042'); await page.waitForTimeout(300);
  const ketemu = await page.locator('#gs-results .gs-item').first().click({ timeout: 5000 }).then(() => true, () => false); await page.waitForTimeout(1500);
  check('[uang] marketing: Ctrl+K → mode Timeline baca-saja', ketemu && await page.locator('#mo-ord').evaluate(el => el.classList.contains('on') && el.classList.contains('timeline-card-mode')));
  check('[uang] marketing: tanpa request uang', !log.some(l => URL_UANG.test(l)), log.filter(l => URL_UANG.test(l)).join(' | '));
  await ctx.close();
}
// Dashboard "ops" (izin dashboard tanpa timeline, penjualan, keuangan, atau kategori peran — mis.
// gudang): kartu hitungan, tanpa piutang & hutang. Dulu memanggil /hutang dan menjumlah nilai order.
// (USERS.staf punya modul timeline → hasPermission('timeline_design_actions') → Dashboard Desain.)
{
  const gudang = { userId: 'u-gudang', email: 'gita@lacos.test', nama: 'Gita Gudang', role: 'Gudang', roleCategory: null, permissions: ['dashboard', 'database', 'supplier'] };
  const { ctx, page, log } = await open({ user: gudang, label: 'uang-dashboard-ops' });
  await page.waitForTimeout(900);
  const kartu = await page.evaluate(() => ['d-hutang-card', 'd-piutang-card', 'd-overdue-card'].map(i => document.querySelector(`#${i} .hc-label`)?.textContent.trim()).join(' | '));
  check('[uang] Dashboard ops: Order Baru, Order Berjalan, Deadline Terlewat', kartu === 'Order Baru | Order Berjalan | Deadline Terlewat', kartu);
  const dash = await text(page, '#page-dash');
  check('[uang] Dashboard ops: tanpa nominal Rupiah', /Order Berjalan/.test(dash) && !/Rp\s?\d/.test(dash), (dash.match(/Rp\s?\d[^ ]*/) || [''])[0]);
  check('[uang] Dashboard ops: tanpa /hutang & laporan keuangan', !log.some(l => URL_UANG.test(l)), log.filter(l => URL_UANG.test(l)).join(' | '));
  await shot(page, 'uang-dashboard-ops-1440.png');
  await ctx.close();
}
// Grafik tren Dashboard non-Admin dibuka ulang (Dashboard → Timeline → Dashboard): dulu
// updateOptions({ yaxis: undefined }) membuat ApexCharts gagal — grafik KOSONG + 8 error console.
{
  const { ctx, page } = await open({ user: USERS.produksi, label: 'dashboard-ulang' });
  await go(page, 'timeline', 800);
  await go(page, 'dash', 1500);
  await go(page, 'dash', 1500);
  const seri = await page.evaluate(() => document.querySelectorAll('#d-area-chart .apexcharts-series path').length);
  check('Dashboard dibuka ulang (Produksi): grafik tren tetap tergambar, tanpa error', seri > 0, `garis seri ${seri}`);
  await ctx.close();
}
// Pemegang izin uang tidak berubah: CS memuat pembayaran & SPH saat membuka order dari Penjualan,
// Admin tetap melihat piutang & hutang di Dashboard.
{
  const { ctx, page, log } = await open({ user: USERS.cs, label: 'uang-cs' });
  check('[uang] CS: daftar order membawa nilai order', await page.evaluate(() => ORDERS.some(o => o._total > 0)));
  await go(page, 'penjualan', 1200);
  log.length = 0;
  await page.evaluate(i => openOrd(i), id(901)); await page.waitForTimeout(1200);
  check('[uang] CS: buka order memuat pembayaran & SPH, nilai tampil', log.includes(`GET /orders/${id(901)}/payments`) && log.includes(`GET /orders/${id(901)}/documents`) && (await text(page, '#mo-ord')).includes('6.000.000'));
  await ctx.close();
}
{
  const { ctx, page, log } = await open({ label: 'uang-admin-dash' });
  await page.waitForTimeout(900); // Admin mendarat di Dashboard
  check('[uang] Admin: Dashboard tetap piutang & hutang', (await text(page, '#d-piutang-card .hc-label')) === 'Piutang Outstanding' && log.includes('GET /hutang'));
  await ctx.close();
}

await browser.close();
console.log(checks.join('\n'));
console.log(errors.length ? `ERROR:\n${errors.join('\n')}` : 'tanpa error console, tanpa request keluar');
const failed = checks.filter(c => c.startsWith('FAIL')).length;
console.log(`\n${checks.length - failed}/${checks.length} lolos${errors.length ? `, ${errors.length} error` : ''}`);
process.exitCode = failed || errors.length ? 1 : 0;
