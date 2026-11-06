(function attachClosingHarianModule(globalScope) {
  // CLOSING HARIAN — rekap hari ini + cocokkan uang kas & bank (Worker: closing-harian-handler.js)
  // ══════════════════════════════════════════════════════════════════════
  // Saldo "seharusnya" dihitung Worker dengan definisi yang sama dengan menu Akun.
  // Selisih KAS dibukukan ke 5-3014 Selisih Kas saat disimpan; selisih BANK hanya
  // dicatat. Closing hanya untuk hari ini (uang yang dihitung = uang sekarang);
  // tanggal lalu hanya dilihat. Closing ulang = revisi baru.
  // Pemilik 29 Okt 2026: kas dihitung per lembar lewat gambar uang (closing-pecahan.js) — total
  // otomatis jadi "Uang dihitung", rinciannya ikut tersimpan; modal laci per akun kas (Admin) →
  // "bisa disetor" + saran lembar yang diambil. Tidak ada jurnal setoran otomatis.

  const st = {
    tanggal: null,       // tanggal yang ditampilkan (YYYY-MM-DD, WIB)
    lap: null,           // respons GET /closing-harian
    galat: null,
    seq: 0,
    input: {},           // account_id → teks yang diketik; bertahan saat angka dimuat ulang (409)
    pecahan: {},         // account_id → { k100000: 3, c500: 4, … } hitungan per lembar (kas)
    ubahModal: null,     // account_id yang modal lacinya sedang diubah (Admin)
    catatan: '',
    ulang: false,        // form closing ulang dibuka
    riwayat: null,
    riwayatBulan: null,
    riwayatGagal: false,
    seqRiwayat: 0,
    jam: null,           // jam pengingat
    ubahJam: false,
    rekapBuka: null,     // null = bawaan (terbuka dari tablet, terlipat di HP); true/false = pilihan pengguna
  };

  const root = () => document.getElementById('clo-root');
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  const isTanggal = (t) => /^\d{4}-\d{2}-\d{2}$/.test(String(t || ''));
  // Perkiraan dari jam perangkat; sesudah dimuat, hari_ini dari Worker yang dipakai.
  const hariIniPerangkat = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const hariIni = () => st.lap?.hari_ini || hariIniPerangkat();
  const utc = (t) => new Date(`${t}T00:00:00Z`);
  function geser(t, n) {
    const d = utc(t);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const tglPendek = (t) => { const d = utc(t); return `${HARI[d.getUTCDay()]} ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`; };
  const namaBulan = (ym) => `${BULAN_PANJANG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  function akhirBulan(ym) {
    const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0));
    return d.toISOString().slice(0, 10);
  }

  const rupiah = (n) => idr(Math.abs(Number(n) || 0));
  const bertanda = (n) => (n > 0 ? `+${rupiah(n)}` : n < 0 ? `−${rupiah(n)}` : rupiah(0));
  const nilai = (n) => (Number(n) < 0 ? `−${rupiah(n)}` : rupiah(n));

  // "1.250.000" / "1250000" / "Rp 1.250.000,00" → 1250000. Kosong → null, sampah → NaN.
  function bacaRupiah(teks) {
    const s = String(teks ?? '').trim();
    if (!s) return null;
    const digit = s.split(',')[0].replace(/[^\d]/g, '');
    return digit ? Number(digit) : NaN;
  }

  const fisikAkun = (a) => bacaRupiah(st.input[a.account_id]);
  // Modul gambar uang; kalau gagal dimuat, kas tetap bisa diisi total seperti dulu.
  const PC = () => globalScope.ClosingPecahan || null;
  const adaHitungan = (accountId) => !!PC()?.ada(st.pecahan[accountId]);
  const akunById = (accountId) => (st.lap?.akun || []).find((x) => x.account_id === accountId) || null;
  const isiForm = (lap) => !!lap?.bisa_closing && (lap.status === 'belum' || st.ulang);

  // ── Muat ──────────────────────────────────────────────────────────────────
  function initClosingHarian(tanggal) {
    const baru = isTanggal(tanggal) ? tanggal : hariIniPerangkat();
    if (baru !== st.tanggal) {
      st.input = {};
      st.pecahan = {};
      st.catatan = '';
    }
    st.ubahModal = null;
    st.tanggal = baru;
    st.ulang = false;
    st.ubahJam = false;
    if (st.lap?.tanggal !== baru) st.lap = null;
    render();
    muat();
    muatRiwayat();
    muatJam();
  }

  async function muat() {
    const seq = ++st.seq;
    const tanggal = st.tanggal;
    try {
      const r = await api('GET', `/closing-harian?tanggal=${tanggal}`);
      if (seq !== st.seq || !r) return;
      st.lap = r;
      st.galat = null;
    } catch (e) {
      if (seq !== st.seq) return;
      st.galat = e?.message || 'Gagal memuat closing';
      if (st.lap?.tanggal !== tanggal) st.lap = null;
    }
    render();
  }

  async function muatRiwayat(paksa = false) {
    const bulan = st.tanggal.slice(0, 7);
    if (!paksa && st.riwayatBulan === bulan && st.riwayat) return;
    const seq = ++st.seqRiwayat;
    try {
      const r = await api('GET', `/closing-harian/riwayat?from=${bulan}-01&to=${akhirBulan(bulan)}`, null, { silent: true });
      if (seq !== st.seqRiwayat || !r) return;
      st.riwayat = r;
      st.riwayatBulan = bulan;
      st.riwayatGagal = false;
    } catch {
      if (seq !== st.seqRiwayat) return;
      st.riwayat = null;
      st.riwayatGagal = true;
    }
    const el = document.getElementById('clo-riwayat');
    if (el) el.outerHTML = rRiwayat();
  }

  async function muatJam() {
    if (st.jam) return;
    try {
      const r = await api('GET', '/closing-harian/pengaturan', null, { silent: true });
      st.jam = r?.jam_pengingat || null;
    } catch { /* baris pengingat cukup tidak tampil */ }
    const el = document.getElementById('clo-pengingat');
    if (el) el.outerHTML = rPengingat();
  }

  function cloGanti(tanggal) {
    if (!isTanggal(tanggal)) return;
    if (tanggal > hariIni()) {
      toast('Tanggal di masa depan — closing hanya untuk hari ini dan sebelumnya', 'warn');
      render();
      return;
    }
    initClosingHarian(tanggal);
  }

  function cloGeser(n) {
    cloGanti(geser(st.tanggal, n));
  }

  function cloMuatUlang() {
    muat();
    muatRiwayat(true);
  }

  // ── Render ────────────────────────────────────────────────────────────────
  function render() {
    const el = root();
    if (!el) return;
    const lap = st.lap;
    let isi;
    if (!lap) {
      isi = st.galat
        ? `<div class="clo-kosong">${esc(st.galat)} <button class="btn btn-ghost btn-sm" onclick="cloMuatUlang()">Coba lagi</button></div>`
        : '<div class="clo-kosong">Memuat closing…</div>';
    } else {
      // Urutan mengikuti kerja closing (pemilik 6 Nov 2026): yang perlu dicek → hitung uang →
      // catatan; rekap hari itu sesudahnya (terlipat di HP). Tombol simpan di bilah bawah yang
      // menempel, jadi tidak perlu menggulir melewati rekap.
      isi = `${rHasil(lap)}
        ${rPerluDicek(lap)}
        ${rUang(lap)}
        ${isiForm(lap) ? rCatatan(lap) : ''}
        ${rRekap(lap)}`;
    }
    el.innerHTML = `${rKepala(lap)}${isi}${rRiwayat()}${lap && isiForm(lap) ? rBar(lap) : ''}`;
    if (typeof dpInitFromEl === 'function') dpInitFromEl('clo-tgl', { ph: 'Pilih tanggal', onChange: (v) => cloGanti(v) });
  }

  function rStatus(lap) {
    if (!lap) return '';
    const c = lap.closing;
    if (lap.status === 'berubah') return `<span class="badge bl">Berubah sesudah closing ${esc(c?.jam || '')}</span>`;
    if (lap.status === 'sudah') {
      return `<span class="badge ba">Sudah closing · ${esc(c?.jam || '')}${c?.closed_by_nama ? ` · ${esc(c.closed_by_nama)}` : ''}</span>`;
    }
    return lap.bisa_closing ? '<span class="badge bp">Belum closing</span>' : '<span class="badge bb">Tidak di-closing</span>';
  }

  function rPengingat() {
    if (!st.jam) return '<div id="clo-pengingat"></div>';
    const admin = typeof isAdmin === 'function' && isAdmin();
    if (admin && st.ubahJam) {
      return `<div class="clo-pengingat" id="clo-pengingat">
        <label class="clo-jam-label" for="clo-jam">Pengingat jam</label>
        <input class="inp clo-jam" type="time" id="clo-jam" min="06:00" max="20:59" value="${esc(st.jam)}">
        <button class="btn btn-ghost btn-sm" onclick="cloUbahJam(false)">Batal</button>
        <button class="btn btn-acc btn-sm" id="clo-jam-simpan" onclick="cloSimpanJam()">Simpan</button>
      </div>`;
    }
    return `<div class="clo-pengingat" id="clo-pengingat">Pengingat otomatis ${esc(st.jam.replace(':', '.'))} WIB
      ${admin ? '<button class="clo-link" onclick="cloUbahJam(true)">ubah</button>' : ''}</div>`;
  }

  function rKepala(lap) {
    const tgl = st.tanggal;
    const diHariIni = tgl >= hariIni();
    return `<div class="clo-head">
      <div class="clo-head-baris">
      <div class="clo-tgl">
        <button class="btn btn-ghost btn-sm clo-geser" onclick="cloGeser(-1)" aria-label="Hari sebelumnya">‹</button>
        <div class="dp-wrap clo-dp" id="clo-tgl-wrap">
          <div class="dp-trigger" id="clo-tgl-trigger" onclick="dpToggle('clo-tgl')">
            <svg class="dp-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>
            <span class="dp-val" id="clo-tgl-label">Pilih tanggal</span>
          </div>
          <input type="hidden" id="clo-tgl" value="${esc(tgl)}">
        </div>
        <button class="btn btn-ghost btn-sm clo-geser" onclick="cloGeser(1)" aria-label="Hari berikutnya"${diHariIni ? ' disabled' : ''}>›</button>
        ${diHariIni ? '' : `<button class="btn btn-ghost btn-sm clo-hari-ini" onclick="cloGanti('${hariIni()}')">Hari ini</button>`}
      </div>
      <div class="clo-status">${rStatus(lap)}</div>
      ${rPengingat()}
      </div>
      ${lap && !lap.bisa_closing ? '<div class="clo-info">Tanggal lalu hanya bisa dilihat — closing dilakukan untuk hari ini, saldonya sudah mencakup hari-hari sebelumnya.</div>' : ''}
    </div>`;
  }

  // ── Closing tersimpan ─────────────────────────────────────────────────────
  function rAkunClosing(a) {
    const dicek = a.saldo_fisik !== null && a.saldo_fisik !== undefined;
    let hasil = 'tidak dicek';
    if (dicek) {
      const s = Number(a.selisih) || 0;
      const fisik = `${a.tipe === 'kas' ? 'dihitung' : 'm-banking'} ${rupiah(a.saldo_fisik)}`;
      hasil = s === 0
        ? `${fisik} · <span class="clo-cocok">cocok</span>`
        : `${fisik} · <span class="${s < 0 ? 'clo-kurang' : 'clo-lebih'}">${s < 0 ? 'kurang' : 'lebih'} ${rupiah(s)}</span>${a.je_id ? ' · dibukukan ke Selisih Kas' : ' · dicatat'}`;
    }
    const modal = dicek && Number(a.modal_laci) > 0
      ? ` · modal laci ${rupiah(a.modal_laci)}${a.saldo_fisik > a.modal_laci ? `, bisa disetor ${rupiah(a.saldo_fisik - a.modal_laci)}` : ''}`
      : '';
    const pecahan = a.pecahan && PC() ? PC().deret(a.pecahan, `Pecahan ${a.nama || ''}`) : '';
    return `<li><b>${esc(a.nama || '—')}</b> seharusnya ${nilai(a.saldo_sistem)} · ${hasil}${modal}${pecahan}</li>`;
  }

  function rBerubah(lap) {
    const b = lap.berubah;
    if (!b?.ya) return '';
    const namaAkun = new Map((lap.akun || []).map((a) => [a.account_id, a.nama]));
    const baris = [
      ...(b.baris_baru || []).map((m) => {
        const n = (Number(m.masuk) || 0) - (Number(m.keluar) || 0);
        return `<li>Baru/berubah: ${esc(m.jam || '')} ${esc(m.keterangan || m.sumber_label || 'transaksi')} <span class="${n < 0 ? 'clo-kurang' : 'clo-masuk'}">${bertanda(n)}</span></li>`;
      }),
      ...(b.baris_hilang || []).map((m) => `<li>Dihapus: ${bertanda(Number(m.nominal) || 0)} di ${esc(namaAkun.get(m.account_id) || 'akun')}</li>`),
      // Kedua angka tanpa selisih yang dibukukan closing itu sendiri (Worker) — yang tampil = geserannya.
      ...(b.akun || []).map((a) => `<li>Saldo ${esc(a.nama || '')} ${a.saldo_sekarang === null
        ? 'tidak ada lagi'
        : `bergeser <span class="${a.saldo_sekarang < a.saldo_saat_closing ? 'clo-kurang' : 'clo-masuk'}">${bertanda(a.saldo_sekarang - a.saldo_saat_closing)}</span>`} sejak closing</li>`),
    ];
    return `<div class="clo-berubah">
      <div class="clo-berubah-judul">Berubah sesudah closing</div>
      <ul>${baris.join('')}</ul>
      ${lap.bisa_closing ? '<div class="clo-berubah-saran">Closing ulang supaya perubahan ini ikut tercatat.</div>' : ''}
    </div>`;
  }

  function rHasil(lap) {
    const c = lap.closing;
    if (!c) return '';
    const lama = (lap.revisi || []).slice(1);
    const bolehUlang = lap.bisa_closing && !st.ulang;
    return `<section class="clo-sec clo-hasil">
      <div class="clo-hasil-top">
        <span class="clo-sec-judul">Closing${c.revisi > 1 ? ` revisi ${c.revisi}` : ''}</span>
        <span class="clo-hasil-meta">${esc(c.jam || '')}${c.closed_by_nama ? ` · ${esc(c.closed_by_nama)}` : ''}</span>
      </div>
      <ul class="clo-daftar">${(c.akun || []).map(rAkunClosing).join('')}</ul>
      ${c.catatan ? `<div class="clo-catatan-baca">Catatan: ${esc(c.catatan)}</div>` : ''}
      ${rBerubah(lap)}
      ${lama.length ? `<details class="clo-rincian"><summary>Revisi sebelumnya (${lama.length})</summary>
        ${lama.map((r) => `<div class="clo-revisi"><div class="clo-hasil-meta">Revisi ${r.revisi} · ${esc(r.jam || '')}${r.closed_by_nama ? ` · ${esc(r.closed_by_nama)}` : ''}</div>
          <ul class="clo-daftar">${(r.akun || []).map(rAkunClosing).join('')}</ul>
          ${r.catatan ? `<div class="clo-catatan-baca">Catatan: ${esc(r.catatan)}</div>` : ''}</div>`).join('')}
      </details>` : ''}
      ${bolehUlang ? `<div class="clo-aksi"><button class="btn ${lap.status === 'berubah' ? 'btn-acc' : 'btn-ghost'}" onclick="cloUlang()">Closing ulang</button></div>` : ''}
    </section>`;
  }

  // ── Uang per akun ─────────────────────────────────────────────────────────
  function selisihLive(a) {
    const f = fisikAkun(a);
    // Belum diisi: tanpa teks — labelnya sudah menyebut wajib/opsional (dulu teks tebal di bawah
    // kolom mengulangnya dan terbaca seperti judul).
    if (f === null) return { cls: '', teks: '' };
    if (Number.isNaN(f)) return { cls: 'clo-kurang', teks: 'Angka tidak valid' };
    const s = f - a.saldo_sistem;
    if (s === 0) return { cls: 'clo-cocok', teks: 'Cocok' };
    const arah = s < 0 ? 'Kurang' : 'Lebih';
    const ket = a.tipe === 'kas'
      ? ' — dibukukan ke Selisih Kas saat disimpan'
      : ' — hanya dicatat; catat penyebabnya (biaya admin, transfer) sebagai transaksi';
    return { cls: s < 0 ? 'clo-kurang' : 'clo-lebih', teks: `${arah} ${rupiah(s)}${ket}` };
  }

  function rMutasi(m) {
    const n = (Number(m.masuk) || 0) - (Number(m.keluar) || 0);
    const sub = [m.sumber_label, m.akun_lawan, m.oleh].filter(Boolean).map(esc).join(' · ');
    return `<li class="clo-mut">
      <span class="clo-mut-jam">${esc(m.jam || '')}</span>
      <span class="clo-mut-isi"><span class="clo-mut-ket">${esc(m.keterangan || m.sumber_label || '—')}</span><span class="clo-mut-sub">${sub}</span></span>
      <span class="clo-mut-nom ${n < 0 ? 'clo-kurang' : 'clo-masuk'}">${bertanda(n)}</span>
    </li>`;
  }

  const labelUang = (a, otomatis) => (a.tipe !== 'kas'
    ? 'Saldo m-banking (opsional)'
    : otomatis ? 'Uang dihitung — jumlah lembar di atas' : 'Uang dihitung (wajib)');

  // Petak uang: ketuk gambar = +1 lembar; − / jumlah / + di bawahnya. Yang nol dipudarkan, yang
  // lebih dari satu tampil bertumpuk — angka hanya jumlah lembar, total muncul sekali di bawah.
  function rHitung(a) {
    const P = PC();
    const id = esc(a.account_id);
    const h = st.pecahan[a.account_id] || {};
    const petak = (p) => {
      const n = Math.floor(Number(h[p.key]) || 0);
      const sat = p.jenis === 'koin' ? 'keping' : 'lembar';
      return `<div class="clo-pc clo-pc--${p.key} is-${p.jenis}${!n ? ' is-nol' : n > 1 ? ' is-tumpuk' : ''}" data-pc="${p.key}">
        <button type="button" class="clo-pc-uang" onclick="cloPecahan('${id}','${p.key}',1)" aria-label="Tambah 1 ${sat} ${p.nama}">${P.gambar(p)}</button>
        <div class="clo-pc-step">
          <button type="button" class="clo-pc-btn" onclick="cloPecahan('${id}','${p.key}',-1)" aria-label="Kurangi 1 ${sat} ${p.nama}">−</button>
          <input class="clo-pc-n" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="0" value="${n || ''}"
            aria-label="Jumlah ${sat} ${p.nama}" oninput="cloPecahanIsi('${id}','${p.key}',this)">
          <button type="button" class="clo-pc-btn" onclick="cloPecahan('${id}','${p.key}',1)" aria-label="Tambah 1 ${sat} ${p.nama}">+</button>
        </div>
      </div>`;
    };
    return `<div class="clo-hitung">
      <div class="clo-hitung-judul"><span>Hitung uang di laci — ketuk gambarnya</span>
        <button type="button" class="clo-link" id="clo-pc-hapus-${id}" onclick="cloPecahanHapus('${id}')"${P.ada(h) ? '' : ' hidden'}>Kosongkan</button></div>
      <div class="clo-pc-grid">${P.DAFTAR.filter((p) => p.jenis === 'kertas').map(petak).join('')}</div>
      <div class="clo-pc-grid is-koin">${P.DAFTAR.filter((p) => p.jenis === 'koin').map(petak).join('')}</div>
    </div>`;
  }

  // Modal laci = uang kembalian yang selalu disisakan. Hanya hari ini; "bisa disetor" tampil
  // selama form closing terbuka dan uangnya sudah diisi. Setoran dicatat manual sebagai Transfer.
  function rModal(a) {
    const id = esc(a.account_id);
    const admin = typeof isAdmin === 'function' && isAdmin();
    const modal = Number(a.modal_laci) || 0;
    if (admin && st.ubahModal === a.account_id) {
      return `<div class="clo-modal" id="clo-modal-${id}">
        <label class="clo-field"><span>Modal laci — uang kembalian yang selalu disisakan (kosongkan untuk menghapus)</span>
          <input class="inp clo-modal-inp" id="clo-modal-inp" type="text" inputmode="numeric" autocomplete="off" placeholder="Rp, mis. 300.000"
            value="${modal ? modal.toLocaleString('id-ID') : ''}"></label>
        <div class="clo-aksi">
          <button class="btn btn-ghost btn-sm" onclick="cloUbahModal(null)">Batal</button>
          <button class="btn btn-acc btn-sm" id="clo-modal-simpan" onclick="cloSimpanModal('${id}')">Simpan</button>
        </div>
      </div>`;
    }
    if (!modal) {
      return admin
        ? `<div class="clo-modal is-kosong" id="clo-modal-${id}"><button class="clo-link" onclick="cloUbahModal('${id}')">Atur modal laci</button>
            <span class="clo-modal-ket">uang kembalian yang selalu disisakan — closing menghitung yang bisa disetor</span></div>`
        : `<div id="clo-modal-${id}"></div>`;
    }
    const f = isiForm(st.lap) ? fisikAkun(a) : null;
    let isi = '';
    if (f !== null && !Number.isNaN(f)) {
      const setor = f - modal;
      if (setor > 0) {
        const P = PC();
        const h = st.pecahan[a.account_id];
        const saran = P && P.ada(h) ? P.saranSetor(h, setor) : null;
        isi = `<div class="clo-modal-baris is-setor"><span>Bisa disetor</span> <b>${rupiah(setor)}</b></div>
          ${saran?.jumlah ? `<div class="clo-modal-ket">Ambil dari laci:</div>${P.deret(saran.ambil, 'Lembar yang diambil untuk disetor')}` : ''}
          ${saran?.kurang ? `<div class="clo-modal-ket">Lembarnya tidak pas — yang bisa diambil ${rupiah(saran.jumlah)}, sisa ${rupiah(f - saran.jumlah)} tetap di laci.</div>` : ''}
          <div class="clo-modal-ket">Catat sebagai Transfer ke rekening saat uangnya disetor.</div>`;
      } else if (setor < 0) {
        isi = `<div class="clo-modal-baris clo-lebih"><span>Uang laci kurang dari modal</span> <b>${rupiah(setor)}</b></div>`;
      } else {
        isi = '<div class="clo-modal-ket">Pas sebesar modal — tidak ada yang disetor.</div>';
      }
    }
    return `<div class="clo-modal" id="clo-modal-${id}">
      <div class="clo-modal-baris"><span>Modal laci (tetap di laci)</span>
        <span><b>${rupiah(modal)}</b>${admin ? ` <button class="clo-link" onclick="cloUbahModal('${id}')">ubah</button>` : ''}</span></div>
      ${isi}
    </div>`;
  }

  function rAkun(a, form) {
    const mutasi = a.mutasi || [];
    const live = form ? selisihLive(a) : null;
    const id = esc(a.account_id);
    const hitung = form && a.tipe === 'kas' && !!PC();
    const otomatis = hitung && adaHitungan(a.account_id);
    return `<div class="clo-akun${hitung ? ' is-hitung' : ''}" data-akun-kartu="${id}">
      <div class="clo-akun-top"><span class="clo-akun-nama">${esc(a.nama)}</span><span class="badge bb">${a.tipe === 'kas' ? 'Kas' : 'Bank'}</span></div>
      <dl class="clo-angka">
        <div><dt>Saldo awal hari</dt><dd>${nilai(a.saldo_awal)}</dd></div>
        <div><dt>Masuk</dt><dd${a.masuk ? ' class="clo-masuk"' : ''}>${bertanda(a.masuk)}</dd></div>
        <div><dt>Keluar</dt><dd${a.keluar ? ' class="clo-kurang"' : ''}>${bertanda(-a.keluar)}</dd></div>
        <div class="is-total"><dt>Saldo seharusnya</dt><dd>${nilai(a.saldo_sistem)}</dd></div>
      </dl>
      ${hitung ? rHitung(a) : ''}
      ${form ? `<label class="clo-field"><span id="clo-uang-lbl-${id}">${labelUang(a, otomatis)}</span>
        <input class="inp clo-uang${otomatis ? ' is-otomatis' : ''}" type="text" inputmode="numeric" autocomplete="off" placeholder="Rp"
          data-akun="${id}" value="${esc(st.input[a.account_id] || '')}"${otomatis ? ' readonly' : ''}
          aria-label="${a.tipe === 'kas' ? 'Uang dihitung' : 'Saldo m-banking'} ${esc(a.nama)}"
          oninput="cloInput('${id}', this)" onblur="cloRapikan('${id}', this)"></label>
        <div class="clo-selisih ${live.cls}" id="clo-sel-${id}">${esc(live.teks)}</div>` : ''}
      ${a.tipe === 'kas' && st.lap?.bisa_closing ? rModal(a) : ''}
      ${mutasi.length ? `<details class="clo-rincian"><summary>Rincian · ${mutasi.length} transaksi</summary>
        <ul class="clo-mut-list">${mutasi.map(rMutasi).join('')}</ul></details>`
        : '<div class="clo-sepi">Tidak ada mutasi di tanggal ini.</div>'}
    </div>`;
  }

  function rUang(lap) {
    const form = isiForm(lap);
    const akun = lap.akun || [];
    return `<section class="clo-sec">
      <div class="clo-sec-judul">Uang</div>
      ${form ? '<div class="clo-info">Hitung uang di laci untuk tiap akun kas; saldo bank boleh dicek dari m-banking. Selisih langsung terlihat.</div>' : ''}
      <div class="clo-akun-list">${akun.map((a) => rAkun(a, form)).join('') || '<div class="clo-sepi">Belum ada akun kas/bank yang tertaut ke COA.</div>'}</div>
    </section>`;
  }

  // ── Rekap ─────────────────────────────────────────────────────────────────
  const daftarOrder = (list) => list.map((o) => `<li class="clo-baris">
      <button class="clo-link" onclick="cloBukaOrder('${esc(o.id)}')">${esc(o.nomor || 'Order')}</button>
      <span class="clo-baris-isi">${esc(o.customer || '')}</span><span class="clo-baris-nom">${rupiah(o.nilai)}</span></li>`).join('');

  function rDetail(judul, isi) {
    return isi ? `<details class="clo-rincian"><summary>${judul}</summary><ul class="clo-baris-list">${isi}</ul></details>` : '';
  }

  function rPembayaran(p) {
    const refund = p.tipe === 'refund' || p.nominal < 0;
    return `<li class="clo-baris">
      <span class="clo-baris-jam">${esc(p.jam || '')}</span>
      ${p.order_id ? `<button class="clo-link" onclick="cloBukaOrder('${esc(p.order_id)}')">${esc(p.nomor || 'Order')}</button>` : '<span>—</span>'}
      <span class="clo-baris-isi">${esc(p.customer || '')} · ${esc(p.akun || '')}${refund ? ' <span class="badge bl">Refund</span>' : ''}${p.tunai && !refund ? ' <span class="badge bp">Tunai</span>' : ''}</span>
      <span class="clo-baris-nom ${p.nominal < 0 ? 'clo-kurang' : ''}">${bertanda(p.nominal)}</span></li>`;
  }

  function rPenjualan(p) {
    if (!p) return '';
    const bayar = p.pembayaran || [];
    const total = bayar.reduce((t, x) => t + (Number(x.nominal) || 0), 0);
    const perAkun = (p.per_akun || []).filter((x) => x.nominal);
    const tunai = bayar.filter((x) => x.tunai && x.nominal > 0);
    return `<section class="clo-sec">
      <div class="clo-sec-judul">Penjualan</div>
      <div class="clo-stat">
        <div><span>Order baru</span><b>${p.order_baru.jumlah}</b><small>${p.order_baru.jumlah ? `${idrK(p.order_baru.nilai)} sebelum pajak` : '&nbsp;'}</small></div>
        <div><span>Order selesai</span><b>${p.order_selesai.jumlah}</b><small>&nbsp;</small></div>
        <div><span>Dibatalkan</span><b>${p.order_batal.jumlah}</b><small>&nbsp;</small></div>
        <div><span>Pembayaran</span><b>${idrK(total)}</b><small>${bayar.length} transaksi</small></div>
      </div>
      ${perAkun.length ? `<div class="clo-per-akun">${perAkun.map((x) => `<span>${esc(x.nama)} <b>${bertanda(x.nominal)}</b></span>`).join('')}</div>` : ''}
      ${tunai.length ? `<div class="clo-sub-judul">Pembayaran tunai — pastikan uangnya masuk laci</div>
        <ul class="clo-baris-list">${tunai.map(rPembayaran).join('')}</ul>` : ''}
      ${rDetail(`Semua pembayaran (${bayar.length})`, bayar.map(rPembayaran).join(''))}
      ${rDetail(`Order baru (${p.order_baru.jumlah})`, daftarOrder(p.order_baru.daftar || []))}
      ${rDetail(`Order selesai (${p.order_selesai.jumlah})`, daftarOrder(p.order_selesai.daftar || []))}
      ${rDetail(`Order dibatalkan (${p.order_batal.jumlah})`, daftarOrder(p.order_batal.daftar || []))}
    </section>`;
  }

  const barisPo = (x, ket = '') => `<li class="clo-baris">
      <span class="clo-baris-ref">${esc(x.nomor || 'PO')}</span>
      <span class="clo-baris-isi">${esc(x.supplier || '')}${x.tipe ? ` · ${x.tipe === 'credit' ? 'Kredit' : 'Tunai'}` : ''}${ket}</span>
      <span class="clo-baris-nom">${rupiah(x.nilai)}</span></li>`;

  // Kas/bank yang keluar-masuk lewat PO dan bayar hutang sudah tampil di Pengadaan — dulu
  // "Pengeluaran & lainnya → Lainnya" mengulangnya ("Pembelian (PO)", "Bayar hutang").
  const SUMBER_PENGADAAN = ['purchase', 'hutang_payment'];

  function rPengadaan(p, lainnya) {
    if (!p) return '';
    const kasPo = (lainnya?.per_sumber || []).find((x) => x.sumber === 'purchase');
    const kelompok = [
      ['PO dikonfirmasi', (p.po_dikonfirmasi || []).map((x) => barisPo(x))],
      ['PO dibatalkan', (p.po_dibatalkan || []).map((x) => barisPo(x))],
      ['Barang diterima', (p.barang_diterima || []).map((x) => barisPo(x, x.batal ? ' · <span class="badge bb">dibatalkan</span>' : ''))],
      ['Bayar hutang', (p.bayar_hutang || []).map((x) => `<li class="clo-baris">
        <span class="clo-baris-jam">${esc(x.jam || '')}</span>
        <span class="clo-baris-isi">${esc(x.keterangan || 'Bayar hutang')} · ${esc(x.akun || '')}</span>
        <span class="clo-baris-nom clo-kurang">−${rupiah(x.nominal)}</span></li>`)],
    ].filter(([, isi]) => isi.length);
    const kasPoBaris = kasPo && (kasPo.masuk || kasPo.keluar)
      ? `<div class="clo-per-akun"><span>Kas/bank untuk PO ${kasPo.keluar ? `<b class="clo-kurang">−${rupiah(kasPo.keluar)}</b>` : ''}${kasPo.masuk ? ` <b class="clo-masuk">+${rupiah(kasPo.masuk)}</b>` : ''}</span></div>`
      : '';
    return `<section class="clo-sec">
      <div class="clo-sec-judul">Pengadaan</div>
      ${kelompok.map(([judul, isi]) => `<div class="clo-sub-judul">${judul} (${isi.length})</div><ul class="clo-baris-list">${isi.join('')}</ul>`).join('')
        || '<div class="clo-sepi">Tidak ada pembelian, penerimaan barang, atau bayar hutang.</div>'}
      ${kasPoBaris}
    </section>`;
  }

  function rLainnya(l) {
    if (!l) return '';
    const manual = (l.kas_manual || []).map((x) => {
      const n = (Number(x.masuk) || 0) - (Number(x.keluar) || 0);
      return `<li class="clo-baris">
        <span class="clo-baris-jam">${esc(x.jam || '')}</span>
        <span class="clo-baris-isi">${esc(x.keterangan || '—')}<small>${esc(x.akun || '')}${x.akun_lawan ? ` · ${esc(x.akun_lawan)}` : ''}</small></span>
        <span class="clo-baris-nom ${n < 0 ? 'clo-kurang' : 'clo-masuk'}">${bertanda(n)}</span></li>`;
    });
    const transfer = (l.transfer || []).map((x) => `<li class="clo-baris">
        <span class="clo-baris-jam">${esc(x.jam || '')}</span>
        <span class="clo-baris-isi">${esc(x.dari || '?')} → ${esc(x.ke || '?')}</span>
        <span class="clo-baris-nom">${rupiah(x.nominal)}</span></li>`);
    const sumber = (l.per_sumber || []).filter((x) => !SUMBER_PENGADAAN.includes(x.sumber)).map((x) => `<li class="clo-baris">
        <span class="clo-baris-isi">${esc(x.label || x.sumber)}</span>
        <span class="clo-baris-nom">${x.masuk ? `<span class="clo-masuk">+${rupiah(x.masuk)}</span> ` : ''}${x.keluar ? `<span class="clo-kurang">−${rupiah(x.keluar)}</span>` : ''}</span></li>`);
    const kelompok = [['Kas masuk/keluar', manual], ['Transfer & setoran', transfer], ['Lainnya', sumber]]
      .filter(([, isi]) => isi.length);
    return `<section class="clo-sec">
      <div class="clo-sec-judul">Pengeluaran &amp; lainnya</div>
      ${kelompok.map(([judul, isi]) => `<div class="clo-sub-judul">${judul} (${isi.length})</div><ul class="clo-baris-list">${isi.join('')}</ul>`).join('')
        || '<div class="clo-sepi">Tidak ada kas masuk/keluar manual, transfer, atau mutasi lain.</div>'}
    </section>`;
  }

  function rPerluDicek(lap) {
    // "Berubah sesudah closing" sudah dirinci di kartu closing.
    const list = (lap.perlu_dicek || []).filter((x) => x.jenis !== 'berubah_sesudah_closing');
    if (!list.length) return '';
    return `<section class="clo-sec clo-cek">
      <div class="clo-sec-judul">Perlu dicek</div>
      <ul class="clo-cek-list">${list.map((x) => `<li>${esc(x.pesan)}</li>`).join('')}</ul>
    </section>`;
  }

  // Rekap hari itu dalam satu lipatan: terbuka dari tablet, terlipat di HP (yang utama di HP:
  // hitung uang lalu simpan). Pilihan buka/tutup pengguna diingat selama halaman terbuka.
  function rRekap(lap) {
    const buka = st.rekapBuka ?? (typeof matchMedia === 'function' && matchMedia('(min-width: 768px)').matches);
    const p = lap.penjualan;
    const ringkas = p
      ? [`${p.order_baru.jumlah} order baru`, `${(p.pembayaran || []).length} pembayaran`, `${(lap.lainnya?.kas_manual || []).length} kas masuk/keluar`].join(' · ')
      : '';
    return `<details class="clo-rekap" id="clo-rekap"${buka ? ' open' : ''} ontoggle="cloRekap(this)">
      <summary class="clo-rekap-head"><span class="clo-sec-judul">Rekap hari ini</span><span class="clo-rekap-ring">${esc(ringkas)}</span></summary>
      ${rPenjualan(p)}
      ${rPengadaan(lap.pengadaan, lap.lainnya)}
      ${rLainnya(lap.lainnya)}
    </details>`;
  }

  function cloRekap(el) {
    st.rekapBuka = !!el.open;
  }

  // ── Simpan ────────────────────────────────────────────────────────────────
  const adaSelisih = (lap) => (lap.akun || []).some((a) => {
    const f = fisikAkun(a);
    return f !== null && !Number.isNaN(f) && f !== a.saldo_sistem;
  });
  const labelCatatan = (lap) => (adaSelisih(lap) ? 'Catatan (wajib — ada selisih)' : 'Catatan (opsional)');

  function rCatatan(lap) {
    return `<section class="clo-sec clo-simpan">
      <label class="clo-field"><span id="clo-catatan-label">${labelCatatan(lap)}</span>
        <textarea class="inp clo-catatan" id="clo-catatan" rows="2" maxlength="1000"
          placeholder="Mis. kurang Rp20.000 untuk parkir yang belum dicatat — boleh &quot;belum diketahui&quot;"
          oninput="cloCatatan(this)">${esc(st.catatan)}</textarea></label>
    </section>`;
  }

  /** Ringkasan bilah simpan: hasil hitungan tiap akun (kas wajib, bank kalau diisi). */
  function ringkasBar(lap) {
    const bagian = [];
    for (const a of lap.akun || []) {
      const f = fisikAkun(a);
      const nama = esc(a.nama);
      if (f === null) {
        if (a.tipe === 'kas') bagian.push(`<span>${nama} <b class="clo-bar-belum">belum dihitung</b></span>`);
        continue;
      }
      if (Number.isNaN(f)) { bagian.push(`<span>${nama} <b class="clo-kurang">angka tidak valid</b></span>`); continue; }
      const s = f - a.saldo_sistem;
      bagian.push(s === 0
        ? `<span>${nama} <b class="clo-cocok">cocok</b></span>`
        : `<span>${nama} <b class="${s < 0 ? 'clo-kurang' : 'clo-lebih'}">${s < 0 ? 'kurang' : 'lebih'} ${rupiah(s)}</b></span>`);
    }
    return bagian.join('');
  }

  // Bilah simpan menempel di bawah layar selama form terbuka — dulu tombolnya di dasar halaman,
  // di bawah seluruh rekap (HP: ±2.700px dari atas).
  function rBar(lap) {
    return `<div class="clo-bar" id="clo-bar">
      <div class="clo-bar-ring" id="clo-bar-ring">${ringkasBar(lap)}</div>
      <div class="clo-aksi">
        ${st.ulang ? '<button class="btn btn-ghost" onclick="cloBatalUlang()">Batal</button>' : ''}
        <button class="btn btn-acc" id="clo-simpan" onclick="cloSimpan()">${st.ulang ? 'Simpan closing ulang' : 'Simpan closing'}</button>
      </div>
    </div>`;
  }

  /** Selisih, label catatan, dan blok modal laci satu akun mengikuti uang yang diisi. */
  function segarkanAkun(accountId) {
    const a = akunById(accountId);
    if (!a) return;
    const live = selisihLive(a);
    const sel = document.getElementById(`clo-sel-${accountId}`);
    if (sel) {
      sel.textContent = live.teks;
      sel.className = `clo-selisih ${live.cls}`;
    }
    const lbl = document.getElementById('clo-catatan-label');
    if (lbl) lbl.textContent = labelCatatan(st.lap);
    const ring = document.getElementById('clo-bar-ring');
    if (ring) ring.innerHTML = ringkasBar(st.lap);
    const modal = document.getElementById(`clo-modal-${accountId}`);
    if (modal && st.ubahModal !== accountId && a.tipe === 'kas' && st.lap?.bisa_closing) modal.outerHTML = rModal(a);
  }

  function cloInput(accountId, el) {
    st.input[accountId] = el.value;
    segarkanAkun(accountId);
  }

  // ── Hitung per lembar ─────────────────────────────────────────────────────
  /** Petak yang berubah + kolom "Uang dihitung" (otomatis = jumlah lembar, terkunci) + selisih. */
  function perbaruiHitung(accountId, keys, dariKetik = null) {
    const P = PC();
    const kartu = document.querySelector(`#clo-root [data-akun-kartu="${accountId}"]`);
    if (!P || !kartu) return;
    const h = st.pecahan[accountId] || {};
    for (const k of keys) {
      const petak = kartu.querySelector(`.clo-pc[data-pc="${k}"]`);
      if (!petak) continue;
      const n = h[k] || 0;
      petak.classList.toggle('is-nol', !n);
      petak.classList.toggle('is-tumpuk', n > 1);
      const inp = petak.querySelector('.clo-pc-n');
      if (inp && k !== dariKetik) inp.value = n ? String(n) : '';
    }
    const ada = P.ada(h);
    const uang = kartu.querySelector('.clo-uang');
    if (ada) st.input[accountId] = P.total(h).toLocaleString('id-ID');
    else if (uang?.readOnly) st.input[accountId] = '';
    if (uang) {
      uang.value = st.input[accountId] || '';
      uang.readOnly = ada;
      uang.classList.toggle('is-otomatis', ada);
    }
    const a = akunById(accountId);
    const lbl = document.getElementById(`clo-uang-lbl-${accountId}`);
    if (lbl && a) lbl.textContent = labelUang(a, ada);
    const hapus = document.getElementById(`clo-pc-hapus-${accountId}`);
    if (hapus) hapus.hidden = !ada;
    segarkanAkun(accountId);
  }

  function cloPecahan(accountId, key, delta) {
    const P = PC();
    if (!P?.PER_KEY.has(key)) return;
    const h = { ...(st.pecahan[accountId] || {}) };
    h[key] = Math.max(0, Math.min(99999, (Number(h[key]) || 0) + delta));
    st.pecahan[accountId] = P.bersih(h);
    perbaruiHitung(accountId, [key]);
  }

  function cloPecahanIsi(accountId, key, el) {
    const P = PC();
    if (!P?.PER_KEY.has(key)) return;
    const digit = el.value.replace(/\D/g, '').slice(0, 5);
    if (digit !== el.value) el.value = digit;
    st.pecahan[accountId] = P.bersih({ ...(st.pecahan[accountId] || {}), [key]: Number(digit) || 0 });
    perbaruiHitung(accountId, [key], key);
  }

  function cloPecahanHapus(accountId) {
    const P = PC();
    if (!P) return;
    st.pecahan[accountId] = {};
    perbaruiHitung(accountId, P.DAFTAR.map((p) => p.key));
  }

  // ── Modal laci (Admin) ────────────────────────────────────────────────────
  function cloUbahModal(accountId) {
    const lama = st.ubahModal;
    st.ubahModal = accountId || null;
    for (const id of [lama, accountId]) {
      const a = id ? akunById(id) : null;
      const el = a ? document.getElementById(`clo-modal-${id}`) : null;
      if (el) el.outerHTML = rModal(a);
    }
    if (accountId) document.getElementById('clo-modal-inp')?.focus();
  }

  async function cloSimpanModal(accountId) {
    const n = bacaRupiah(document.getElementById('clo-modal-inp')?.value);
    if (Number.isNaN(n) || (n !== null && n < 0)) { toast('Isi modal laci dalam rupiah, mis. 300.000', 'warn'); return; }
    await sekaliJalan('closing-modal', async () => {
      try {
        const r = await api('PUT', '/closing-harian/pengaturan', { modal_laci: { [accountId]: n || 0 } });
        const a = akunById(accountId);
        if (a) a.modal_laci = Number(r?.modal_laci?.[accountId]) || null;
        st.ubahModal = null;
        toast(a?.modal_laci ? `Modal laci ${a.nama} ${rupiah(a.modal_laci)}` : 'Modal laci dihapus');
        const el = document.getElementById(`clo-modal-${accountId}`);
        if (el && a) el.outerHTML = rModal(a);
      } catch { /* api() sudah menampilkan pesannya */ }
    }, 'clo-modal-simpan');
  }

  // Ketikan "1250000" dirapikan jadi "1.250.000" saat kolom ditinggalkan.
  function cloRapikan(accountId, el) {
    const f = bacaRupiah(el.value);
    if (f === null || Number.isNaN(f)) return;
    el.value = f.toLocaleString('id-ID');
    st.input[accountId] = el.value;
  }

  function cloCatatan(el) {
    st.catatan = el.value;
  }

  function cloUlang() {
    st.ulang = true;
    render();
    document.querySelector('#clo-root .clo-uang')?.focus();
  }

  function cloBatalUlang() {
    st.ulang = false;
    render();
  }

  function cloSimpan() {
    const lap = st.lap;
    if (!isiForm(lap)) return;
    const akun = [];
    const kosong = [];
    const tidakValid = [];
    const selisih = [];
    for (const a of lap.akun || []) {
      const f = fisikAkun(a);
      if (Number.isNaN(f)) tidakValid.push(a);
      else if (f === null && a.tipe === 'kas') kosong.push(a);
      else if (f !== null && f !== a.saldo_sistem) selisih.push({ a, s: f - a.saldo_sistem });
      const item = { account_id: a.account_id, saldo_sistem: a.saldo_sistem, saldo_fisik: Number.isNaN(f) ? null : f };
      if (a.tipe === 'kas' && adaHitungan(a.account_id)) item.pecahan = PC().bersih(st.pecahan[a.account_id]);
      akun.push(item);
    }
    const fokus = (a) => document.querySelector(`#clo-root .clo-uang[data-akun="${a.account_id}"]`)?.focus();
    if (tidakValid.length) { toast(`Angka ${tidakValid.map((a) => a.nama).join(', ')} tidak valid`, 'warn'); fokus(tidakValid[0]); return; }
    if (kosong.length) { toast(`Isi uang yang dihitung untuk ${kosong.map((a) => a.nama).join(', ')}`, 'warn'); fokus(kosong[0]); return; }
    const catatan = st.catatan.trim();
    if (selisih.length && !catatan) {
      toast('Ada selisih — tulis catatan penyebabnya (boleh "belum diketahui")', 'warn');
      document.getElementById('clo-catatan')?.focus();
      return;
    }
    const sebut = (list) => list.map(({ a, s }) => `${a.nama} ${s < 0 ? 'kurang' : 'lebih'} ${rupiah(s)}`).join(', ');
    const kas = selisih.filter((x) => x.a.tipe === 'kas');
    const bank = selisih.filter((x) => x.a.tipe !== 'kas');
    const pesan = [];
    if (kas.length) pesan.push(`Selisih kas dibukukan ke 5-3014 Selisih Kas: ${sebut(kas)}. Admin diberi tahu.`);
    if (bank.length) pesan.push(`Selisih bank hanya dicatat: ${sebut(bank)}.`);
    if (!pesan.length) pesan.push('Semua cocok — tidak ada jurnal yang dibuat.');
    const revisi = lap.closing ? lap.closing.revisi : 0;
    const body = { tanggal: lap.tanggal, revisi_dasar: revisi, akun, catatan };
    showConfirm(revisi ? `Simpan closing ulang (revisi ${revisi + 1})?` : 'Simpan closing hari ini?', pesan.join(' '), () => kirim(body), 'Simpan closing');
  }

  async function kirim(body) {
    await sekaliJalan('closing-harian', async () => {
      let r;
      try {
        r = await api('POST', '/closing-harian', body);
      } catch {
        // api() sudah menampilkan pesannya (409: saldo berubah / tekan dobel / closing orang
        // lain). Angka terbaru dimuat ulang; uang yang sudah diketik tetap di kolomnya.
        await muat();
        return;
      }
      if (!r) return;
      st.lap = r;
      st.input = {};
      st.pecahan = {};
      st.catatan = '';
      st.ulang = false;
      toast(r.closing?.revisi > 1 ? `Closing ulang tersimpan (revisi ${r.closing.revisi})` : 'Closing tersimpan');
      render();
      muatRiwayat(true);
    }, 'clo-simpan');
  }

  // ── Riwayat ───────────────────────────────────────────────────────────────
  function rHariRiwayat(h) {
    const aktif = h.tanggal === st.tanggal ? ' is-aktif' : '';
    if (h.status !== 'sudah') {
      return `<li><button class="clo-hari${aktif}" onclick="cloGanti('${esc(h.tanggal)}')">
        <span class="clo-hari-tgl">${tglPendek(h.tanggal)}</span>
        <span class="clo-hari-isi">${h.tanggal === hariIni() ? '<span class="badge bp">Belum closing</span>' : '<span class="badge bb">Tidak di-closing</span>'}</span></button></li>`;
    }
    const kas = Number(h.selisih_kas_dibukukan) || 0;
    const bank = (h.selisih_bank || []).filter((b) => b.selisih);
    const ket = [
      kas ? `<span class="${kas < 0 ? 'clo-kurang' : 'clo-lebih'}">kas ${bertanda(kas)}</span>` : 'kas cocok',
      ...bank.map((b) => `${esc(b.nama)} ${bertanda(b.selisih)}`),
    ].join(' · ');
    return `<li><button class="clo-hari${aktif}" onclick="cloGanti('${esc(h.tanggal)}')">
      <span class="clo-hari-tgl">${tglPendek(h.tanggal)}</span>
      <span class="clo-hari-isi"><span class="badge ba">${esc(h.jam || '')}${h.revisi > 1 ? ` · rev ${h.revisi}` : ''}</span>
        ${esc(h.closed_by_nama || '')}<small>${ket}</small></span></button></li>`;
  }

  function rRiwayat() {
    const bulan = (st.tanggal || hariIniPerangkat()).slice(0, 7);
    const r = st.riwayatBulan === bulan ? st.riwayat : null;
    let isi;
    if (r) {
      const ring = r.ringkasan || {};
      isi = `<div class="clo-riwayat-ring">${ring.hari_closing || 0} hari di-closing · ${ring.hari_terlewat || 0} terlewat
          · selisih kas dibukukan ${bertanda(Number(ring.selisih_kas_dibukukan) || 0)}</div>
        <ul class="clo-hari-list">${(r.hari || []).map(rHariRiwayat).join('') || '<li class="clo-sepi">Belum ada aktivitas di bulan ini.</li>'}</ul>`;
    } else {
      isi = st.riwayatGagal ? '<div class="clo-sepi">Riwayat gagal dimuat.</div>' : '<div class="clo-sepi">Memuat riwayat…</div>';
    }
    return `<section class="clo-sec clo-riwayat" id="clo-riwayat">
      <div class="clo-sec-judul">Riwayat ${namaBulan(bulan)}</div>
      ${isi}
    </section>`;
  }

  // ── Lain-lain ─────────────────────────────────────────────────────────────
  function cloBukaOrder(id) {
    if (typeof openOrderFromNotif === 'function') openOrderFromNotif(id);
  }

  function cloUbahJam(buka) {
    st.ubahJam = !!buka;
    const el = document.getElementById('clo-pengingat');
    if (el) el.outerHTML = rPengingat();
    if (buka) document.getElementById('clo-jam')?.focus();
  }

  async function cloSimpanJam() {
    const jam = document.getElementById('clo-jam')?.value || '';
    if (!/^\d{2}:\d{2}$/.test(jam)) { toast('Isi jam pengingat, mis. 16:30', 'warn'); return; }
    await sekaliJalan('closing-jam', async () => {
      try {
        const r = await api('PUT', '/closing-harian/pengaturan', { jam_pengingat: jam });
        st.jam = r?.jam_pengingat || jam;
        st.ubahJam = false;
        toast(`Pengingat closing jam ${st.jam.replace(':', '.')} WIB`);
        const el = document.getElementById('clo-pengingat');
        if (el) el.outerHTML = rPengingat();
      } catch { /* api() sudah menampilkan pesannya */ }
    }, 'clo-jam-simpan');
  }

  globalScope.initClosingHarian = initClosingHarian;
  globalScope.cloGanti = cloGanti;
  globalScope.cloGeser = cloGeser;
  globalScope.cloMuatUlang = cloMuatUlang;
  globalScope.cloInput = cloInput;
  globalScope.cloPecahan = cloPecahan;
  globalScope.cloPecahanIsi = cloPecahanIsi;
  globalScope.cloPecahanHapus = cloPecahanHapus;
  globalScope.cloUbahModal = cloUbahModal;
  globalScope.cloSimpanModal = cloSimpanModal;
  globalScope.cloRapikan = cloRapikan;
  globalScope.cloCatatan = cloCatatan;
  globalScope.cloUlang = cloUlang;
  globalScope.cloBatalUlang = cloBatalUlang;
  globalScope.cloSimpan = cloSimpan;
  globalScope.cloBukaOrder = cloBukaOrder;
  globalScope.cloRekap = cloRekap;
  globalScope.cloUbahJam = cloUbahJam;
  globalScope.cloSimpanJam = cloSimpanJam;
})(window);
