// ── ABSEN SELFIE (pemilik 26 Nov 2026) ────────────────────────────────────
// Pengganti tap sidik jari yang sering tidak merespons. Karyawan absen dari HP-nya: foto selfie +
// lokasi, lewat Wi-Fi kantor (diperiksa Worker dari alamat internet permintaan — worker/modules/
// absen-selfie.js). Tapnya masuk buku absensi yang sama dengan mesin, jadi telat, tunjangan absensi,
// lembur, dan payroll tidak berubah.
//
// Dimuat di halaman HR (kartu "Absen Hari Ini" untuk karyawan yang profilnya tertaut) dan Absensi
// (tab Selfie + modal aturan untuk pengelola absensi). Foto dibaca lewat Worker (bucket privat).

let _selfieMe = null;
let _selfieCam = null;           // { jenis, stream, blob, lokasi, ref, observer }
const _selfieFotoUrl = new Map(); // id absen → object URL (cache sesi)

const SELFIE_JENIS_LABEL = { masuk: 'Masuk', pulang: 'Pulang', lembur: 'Selesai Lembur' };
const SELFIE_MAKS_SISI = 720;

function selfieArg(v) {
  return String(v ?? '').replace(/[^0-9A-Za-z_.:-]/g, '');
}
function selfieJam(v) {
  if (!v) return '—';
  return new Date(v).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
}
function selfieTanggal(iso) {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!y) return '';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function selfieJamWib() {
  return new Date(Date.now() + 7 * 3600000).getUTCHours();
}
function selfieUuid() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const b = window.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function selfieIcon(name, size = 14) {
  const p = {
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  }[name] || '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/** Overlay + modal seperti modal lain di aplikasi (oModal/cModal) */
function selfieModal(id, html, kelas = '') {
  let m = document.getElementById(id);
  if (!m) {
    m = document.createElement('div');
    m.id = id;
    m.className = 'overlay';
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="modal selfie-modal ${kelas}">${html}</div>`;
  oModal(id);
  return m;
}
function selfieTutupBtn(id) {
  return `<button class="btn-icon" type="button" onclick="cModal('${selfieArg(id)}')" title="Tutup" aria-label="Tutup">${selfieIcon('x', 16)}</button>`;
}

/** Kirim multipart dengan sesi yang sama dengan api() — kesalahan ditampilkan di modal, bukan toast */
async function selfieKirimForm(path, fd) {
  const kirim = () => fetch(WORKER_URL + path, { method: 'POST', credentials: 'include', headers: authHeaders(), body: fd });
  let res = await kirim();
  if (res.status === 401 && typeof doRefresh === 'function') {
    const r = await doRefresh();
    if (r === 'expired') { showLogin(); throw new Error('Sesi berakhir — silakan login lagi'); }
    res = await kirim();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Gagal (${res.status})`);
  return data;
}

/** Foto absen lewat Worker (butuh sesi) → object URL */
async function selfieFoto(id) {
  if (_selfieFotoUrl.has(id)) return _selfieFotoUrl.get(id);
  const ambil = () => fetch(`${WORKER_URL}/attendance/selfie/${encodeURIComponent(id)}/foto`, { credentials: 'include', headers: authHeaders() });
  let res = await ambil();
  if (res.status === 401 && typeof doRefresh === 'function' && (await doRefresh()) !== 'expired') res = await ambil();
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Foto tidak bisa dimuat');
  }
  const url = URL.createObjectURL(await res.blob());
  _selfieFotoUrl.set(id, url);
  return url;
}

// ── KARTU "ABSEN HARI INI" (halaman HR) ───────────────────────────────────

async function selfieRenderCard(el) {
  if (!el) return;
  let me;
  try {
    me = await api('GET', '/attendance/selfie/me', null, { silent: true });
  } catch {
    el.innerHTML = '';
    return;
  }
  _selfieMe = me;
  if (!me?.aktif || (!me.karyawan && !me.masalah)) { el.innerHTML = ''; return; }
  if (me.masalah) {
    el.innerHTML = `<div class="card selfie-card stagger"><div class="selfie-hd"><div class="selfie-title">Absen Hari Ini</div></div>
      <div class="selfie-note">${esc(me.masalah)}</div></div>`;
    return;
  }
  const taps = Array.isArray(me.hari_ini) ? me.hari_ini : [];
  const terakhir = jenis => taps.filter(t => t.jenis === jenis).at(-1) || null;
  const masuk = terakhir('masuk');
  const pulang = terakhir('pulang');
  const lembur = terakhir('lembur');
  const baris = (label, t) => `
    <div class="selfie-tap ${t ? 'is-done' : ''}">
      <span class="selfie-tap-lbl">${label}</span>
      <span class="selfie-tap-val">${t ? `${selfieIcon('check', 12)} ${esc(selfieJam(t.waktu))}` : '—'}</span>
      ${t && t.peringatan?.length ? `<span class="selfie-tap-warn" title="${esc(t.peringatan.join(' · '))}">${selfieIcon('alert', 12)}</span>` : ''}
    </div>`;
  const wifi = me.wifi_kantor
    ? `<span class="selfie-net is-ok">${selfieIcon('wifi', 12)} Wi-Fi kantor</span>`
    : (me.aturan?.wifi_wajib && me.jaringan_dikenal
      ? `<span class="selfie-net is-off">${selfieIcon('wifi', 12)} Bukan Wi-Fi kantor</span>`
      : '');
  const tampilLembur = selfieJamWib() >= 17 || Boolean(lembur);
  const utama = masuk ? 'pulang' : 'masuk';
  const tombol = (jenis, label) => `<button type="button" class="btn ${jenis === utama ? 'btn-acc' : 'btn-ghost'}" data-selfie-jenis="${jenis}" onclick="openSelfieCamera('${jenis}')">${selfieIcon('camera')} ${label}</button>`;
  el.innerHTML = `
    <div class="card selfie-card stagger">
      <div class="selfie-hd">
        <div class="u-min0">
          <div class="selfie-title">Absen Hari Ini</div>
          <div class="selfie-sub">${esc(selfieTanggal(me.tanggal))}</div>
        </div>
        ${wifi}
      </div>
      <div class="selfie-taps">
        ${baris('Masuk', masuk)}
        ${baris('Pulang', pulang)}
        ${tampilLembur ? baris('Lembur', lembur) : ''}
      </div>
      <div class="selfie-actions">
        ${tombol('masuk', 'Absen Masuk')}
        ${tombol('pulang', 'Absen Pulang')}
        ${tampilLembur ? tombol('lembur', 'Selesai Lembur') : ''}
      </div>
      ${me.aturan?.wifi_wajib && !me.wifi_kantor && me.jaringan_dikenal
        ? '<div class="selfie-note">Sambungkan HP ke Wi-Fi kantor dan matikan data seluler sebelum absen.</div>'
        : ''}
    </div>`;
}

// ── KAMERA ────────────────────────────────────────────────────────────────

function selfieStopKamera() {
  const cam = _selfieCam;
  if (!cam) return;
  cam.stream?.getTracks?.().forEach(t => { try { t.stop(); } catch { /* sudah berhenti */ } });
  cam.stream = null;
  cam.observer?.disconnect?.();
  cam.observer = null;
}

function openSelfieCamera(jenis) {
  if (!SELFIE_JENIS_LABEL[jenis]) return;
  selfieStopKamera();
  _selfieCam = { jenis, stream: null, blob: null, lokasi: null, lokasiError: null, ref: selfieUuid(), observer: null };
  const m = selfieModal('mo-selfie', `
    <div class="mhd">
      <div class="mtitle">Absen ${esc(SELFIE_JENIS_LABEL[jenis])}</div>
      ${selfieTutupBtn('mo-selfie')}
    </div>
    <div class="selfie-cam" id="selfie-cam">
      <div class="selfie-frame">
        <video id="selfie-video" class="selfie-video" autoplay playsinline muted></video>
        <img id="selfie-preview" class="selfie-preview" alt="Foto selfie" hidden>
        <div id="selfie-cam-msg" class="selfie-cam-msg">Menyalakan kamera…</div>
      </div>
      <div class="selfie-status">
        <div id="selfie-lokasi" class="selfie-stat">${selfieIcon('pin', 12)} Mencari lokasi…</div>
      </div>
      <div id="selfie-result" class="selfie-result" hidden></div>
      <div class="selfie-cam-actions" id="selfie-cam-actions">
        <button type="button" class="btn btn-acc" id="selfie-ambil" onclick="selfieAmbil()" disabled>${selfieIcon('camera')} Ambil Foto</button>
      </div>
    </div>`);
  // Kamera wajib mati saat modal ditutup lewat jalur apa pun (tombol, klik latar, tombol kembali).
  const observer = new MutationObserver(() => { if (!m.classList.contains('on')) selfieStopKamera(); });
  observer.observe(m, { attributes: true, attributeFilter: ['class'] });
  _selfieCam.observer = observer;
  selfieMulaiKamera();
  selfieCariLokasi();
}

async function selfieMulaiKamera() {
  const cam = _selfieCam;
  const msg = document.getElementById('selfie-cam-msg');
  const video = document.getElementById('selfie-video');
  if (!navigator.mediaDevices?.getUserMedia) return selfieKameraCadangan('Browser ini tidak bisa membuka kamera langsung.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } }, audio: false,
    });
    if (_selfieCam !== cam) { stream.getTracks().forEach(t => t.stop()); return; }
    cam.stream = stream;
    video.srcObject = stream;
    await video.play().catch(() => {});
    if (msg) msg.hidden = true;
    const btn = document.getElementById('selfie-ambil');
    if (btn) btn.disabled = false;
  } catch (e) {
    const ditolak = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
    selfieKameraCadangan(ditolak
      ? 'Akses kamera ditolak. Izinkan kamera untuk situs ini di pengaturan browser, atau pakai tombol di bawah.'
      : 'Kamera tidak bisa dibuka.');
  }
}

/** Tanpa getUserMedia: kamera bawaan HP lewat input file (capture="user") */
function selfieKameraCadangan(pesan) {
  const msg = document.getElementById('selfie-cam-msg');
  if (msg) { msg.hidden = false; msg.textContent = pesan; }
  const actions = document.getElementById('selfie-cam-actions');
  if (actions) {
    actions.innerHTML = `<label class="btn btn-acc">${selfieIcon('camera')} Buka Kamera
      <input type="file" accept="image/*" capture="user" class="selfie-file" onchange="selfieDariFile(this)"></label>`;
  }
}

function selfieCariLokasi() {
  const cam = _selfieCam;
  const el = () => document.getElementById('selfie-lokasi');
  if (!navigator.geolocation) {
    cam.lokasiError = 'HP ini tidak memberi lokasi';
    if (el()) el().innerHTML = `${selfieIcon('pin', 12)} Lokasi tidak tersedia`;
    return;
  }
  navigator.geolocation.getCurrentPosition(pos => {
    if (_selfieCam !== cam) return;
    cam.lokasi = { lat: pos.coords.latitude, lng: pos.coords.longitude, akurasi: pos.coords.accuracy };
    const ak = Math.round(pos.coords.accuracy || 0);
    if (el()) el().innerHTML = `${selfieIcon('pin', 12)} Lokasi didapat${ak ? ` (±${ak > 1000 ? `${(ak / 1000).toFixed(1)} km` : `${ak} m`})` : ''}`;
  }, err => {
    if (_selfieCam !== cam) return;
    cam.lokasiError = err?.code === 1 ? 'Akses lokasi ditolak' : 'Lokasi tidak didapat';
    if (el()) el().innerHTML = `${selfieIcon('pin', 12)} ${esc(cam.lokasiError)} — absen tetap bisa lewat Wi-Fi kantor`;
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
}

/** Gambar (video/foto) → JPEG maks 720 px sisi terpanjang */
function selfieKeJpeg(sumber, w, h) {
  const skala = Math.min(1, SELFIE_MAKS_SISI / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * skala));
  canvas.height = Math.max(1, Math.round(h * skala));
  canvas.getContext('2d').drawImage(sumber, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/jpeg', 0.8));
}

async function selfieAmbil() {
  const video = document.getElementById('selfie-video');
  if (!video || !video.videoWidth) return toast('Kamera belum siap', 'warn');
  const blob = await selfieKeJpeg(video, video.videoWidth, video.videoHeight);
  selfieTampilPratinjau(blob);
}

async function selfieDariFile(input) {
  const file = input?.files?.[0];
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    selfieTampilPratinjau(await selfieKeJpeg(bmp, bmp.width, bmp.height));
  } catch {
    selfieTampilPratinjau(file);
  }
}

function selfieTampilPratinjau(blob) {
  const cam = _selfieCam;
  if (!cam || !blob) return;
  cam.blob = blob;
  const img = document.getElementById('selfie-preview');
  const video = document.getElementById('selfie-video');
  if (img) {
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    img.dataset.url = URL.createObjectURL(blob);
    img.src = img.dataset.url;
    img.hidden = false;
  }
  if (video) video.hidden = true;
  const msg = document.getElementById('selfie-cam-msg');
  if (msg) msg.hidden = true;
  document.getElementById('selfie-cam-actions').innerHTML = `
    <button type="button" class="btn btn-ghost" onclick="selfieUlangi()">Ulangi</button>
    <button type="button" class="btn btn-acc" id="selfie-kirim" onclick="selfieKirim(this)">${selfieIcon('check')} Kirim Absen ${esc(SELFIE_JENIS_LABEL[cam.jenis])}</button>`;
}

function selfieUlangi() {
  const cam = _selfieCam;
  if (!cam) return;
  cam.blob = null;
  const img = document.getElementById('selfie-preview');
  if (img) img.hidden = true;
  const video = document.getElementById('selfie-video');
  const result = document.getElementById('selfie-result');
  if (result) result.hidden = true;
  const actions = document.getElementById('selfie-cam-actions');
  if (cam.stream && video) {
    video.hidden = false;
    actions.innerHTML = `<button type="button" class="btn btn-acc" id="selfie-ambil" onclick="selfieAmbil()">${selfieIcon('camera')} Ambil Foto</button>`;
  } else {
    selfieKameraCadangan('Ambil foto lagi.');
  }
}

async function selfieKirim(btn) {
  const cam = _selfieCam;
  if (!cam?.blob) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Mengirim…'; }
  const fd = new FormData();
  fd.set('jenis', cam.jenis);
  fd.set('client_ref', cam.ref);
  fd.set('foto', cam.blob, 'selfie.jpg');
  if (cam.lokasi) {
    fd.set('lat', String(cam.lokasi.lat));
    fd.set('lng', String(cam.lokasi.lng));
    fd.set('akurasi', String(cam.lokasi.akurasi ?? ''));
  }
  const result = document.getElementById('selfie-result');
  try {
    const res = await selfieKirimForm('/attendance/selfie', fd);
    selfieStopKamera();
    const s = res.selfie || {};
    const cek = [
      s.wifi_ok ? `<li class="is-ok">${selfieIcon('wifi', 12)} Wi-Fi kantor</li>` : '',
      s.lokasi_ok === true ? `<li class="is-ok">${selfieIcon('pin', 12)} Di area kantor${s.jarak_m != null ? ` (${Math.round(s.jarak_m)} m)` : ''}</li>` : '',
      ...(res.peringatan || []).map(p => `<li class="is-warn">${selfieIcon('alert', 12)} ${esc(p)}</li>`),
    ].filter(Boolean).join('');
    result.innerHTML = `
      <div class="selfie-ok">${selfieIcon('check', 18)} ${esc(SELFIE_JENIS_LABEL[cam.jenis])} ${res.duplicate ? 'sudah tercatat' : 'tercatat'} ${esc(selfieJam(s.waktu))}</div>
      ${cek ? `<ul class="selfie-cek">${cek}</ul>` : ''}`;
    result.hidden = false;
    document.getElementById('selfie-cam-actions').innerHTML = `<button type="button" class="btn btn-acc" onclick="cModal('mo-selfie')">Selesai</button>`;
    if (Array.isArray(res.warnings) && res.warnings.length) toast(res.warnings[0], 'warn');
    selfieRenderCard(document.getElementById('hr-selfie'));
  } catch (e) {
    result.innerHTML = `<div class="selfie-err">${selfieIcon('alert', 14)} ${esc(e.message || 'Absen gagal')}</div>`;
    result.hidden = false;
    if (btn) { btn.disabled = false; btn.innerHTML = `${selfieIcon('check')} Coba Kirim Lagi`; }
  }
}

// ── PENGELOLA: TAB SELFIE DI ABSENSI ──────────────────────────────────────

function renderSelfieList(rows, query = '') {
  const body = document.getElementById('att-body');
  if (!body) return;
  const q = String(query || '').trim().toLowerCase();
  const list = (Array.isArray(rows) ? rows : []).filter(r => !q || String(r.nama || '').toLowerCase().includes(q));
  // Aturan di dalam tab (bukan di kepala halaman — tombol kepala Absensi sudah penuh)
  const kepala = `
    <div class="selfie-list-hd">
      <span>Absen dari HP karyawan: foto, Wi-Fi kantor, dan lokasi per tap. Foto disimpan 60 hari.</span>
      <button type="button" class="btn btn-sm btn-ghost" onclick="openSelfieConfigModal()">${selfieIcon('camera', 12)} Atur Absen Selfie</button>
    </div>`;
  if (!list.length) {
    body.innerHTML = `${kepala}<div class="att-loading">${q ? 'Tidak ada yang cocok.' : 'Belum ada absen selfie di tanggal ini.'}</div>`;
    return;
  }
  body.innerHTML = `${kepala}<div class="selfie-list">${list.map(r => {
    const tanda = [
      r.wifi_ok ? `<span class="selfie-badge is-ok">${selfieIcon('wifi', 11)} Wi-Fi kantor</span>` : `<span class="selfie-badge is-off">${selfieIcon('wifi', 11)} Bukan Wi-Fi kantor</span>`,
      r.lokasi_ok === true ? `<span class="selfie-badge is-ok">${selfieIcon('pin', 11)} ${r.jarak_m != null ? `${Math.round(r.jarak_m)} m` : 'Di area'}</span>` : '',
      r.lokasi_ok === false ? `<span class="selfie-badge is-off">${selfieIcon('pin', 11)} ${r.jarak_m != null ? `${Math.round(r.jarak_m)} m` : 'Tanpa lokasi'}</span>` : '',
    ].join('');
    return `
      <div class="selfie-row">
        <button type="button" class="selfie-thumb" ${r.ada_foto ? `data-selfie-foto="${selfieArg(r.id)}" onclick="openSelfieFoto('${selfieArg(r.id)}')"` : 'disabled'} aria-label="Lihat foto ${esc(r.nama || '')}">
          ${r.ada_foto ? '' : '<span class="selfie-thumb-none">Foto dihapus</span>'}
        </button>
        <div class="selfie-row-main">
          <div class="selfie-row-hd"><b>${esc(r.nama || 'Karyawan')}</b> <span class="selfie-row-jenis">${esc(SELFIE_JENIS_LABEL[r.jenis] || r.jenis)} ${esc(selfieJam(r.waktu))}</span></div>
          <div class="selfie-badges">${tanda}</div>
          ${r.peringatan?.length ? `<div class="selfie-row-warn">${r.peringatan.map(p => esc(p)).join(' · ')}</div>` : ''}
        </div>
      </div>`;
  }).join('')}</div>`;
  // Muat thumbnail satu per satu (foto privat, lewat Worker)
  body.querySelectorAll('[data-selfie-foto]').forEach(async btn => {
    try {
      const url = await selfieFoto(btn.dataset.selfieFoto);
      btn.innerHTML = `<img src="${url}" alt="">`;
    } catch {
      btn.innerHTML = '<span class="selfie-thumb-none">Foto gagal dimuat</span>';
    }
  });
}

async function openSelfieFoto(id) {
  selfieModal('mo-selfie-foto', `
    <div class="mhd"><div class="mtitle">Foto Absen</div>${selfieTutupBtn('mo-selfie-foto')}</div>
    <div class="selfie-foto-wrap"><div class="att-loading">Memuat foto…</div></div>`);
  const wrap = document.querySelector('#mo-selfie-foto .selfie-foto-wrap');
  try {
    const url = await selfieFoto(id);
    wrap.innerHTML = `<img class="selfie-foto-besar" src="${url}" alt="Foto absen">`;
  } catch (e) {
    wrap.innerHTML = `<div class="att-loading u-danger">${esc(e.message)}</div>`;
  }
}

// ── PENGELOLA: ATURAN ABSEN SELFIE ────────────────────────────────────────

let _selfieConfig = null;

async function openSelfieConfigModal() {
  selfieModal('mo-selfie-config', `
    <div class="mhd"><div class="mtitle">Absen Selfie</div>${selfieTutupBtn('mo-selfie-config')}</div>
    <div id="selfie-config-body"><div class="att-loading">Memuat aturan…</div></div>`, 'selfie-modal--lebar');
  try {
    _selfieConfig = await api('GET', '/attendance/selfie/config');
  } catch {
    document.getElementById('selfie-config-body').innerHTML = '<div class="att-loading u-danger">Aturan absen selfie gagal dimuat.</div>';
    return;
  }
  selfieRenderConfig();
}

function selfieRenderConfig() {
  const c = _selfieConfig;
  const a = c?.aturan || {};
  const body = document.getElementById('selfie-config-body');
  if (!body) return;
  const tgl = v => (v ? new Date(v).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) : null);
  const jaringan = Array.isArray(c?.jaringan) ? c.jaringan : [];
  const ini = c?.jaringan_ini || null;
  const terdaftar = ini && jaringan.some(j => j.jaringan === ini && j.berlaku);
  const baris = jaringan.length ? jaringan.map(j => {
    const sumber = [
      j.agent_seen_at ? `PC agent absensi, terakhir ${esc(tgl(j.agent_seen_at))}` : '',
      j.admin_at ? `didaftarkan ${esc(tgl(j.admin_at))}${j.catatan ? ` — ${esc(j.catatan)}` : ''}` : '',
    ].filter(Boolean).join(' · ');
    return `
      <div class="selfie-net-row ${j.berlaku ? '' : 'is-old'}">
        <div class="u-min0">
          <div class="selfie-net-addr">${esc(j.jaringan)} ${j.jaringan === ini ? '<span class="selfie-badge is-ok">perangkat ini</span>' : ''} ${j.berlaku ? '' : '<span class="selfie-badge is-off">kedaluwarsa</span>'}</div>
          <div class="selfie-net-sub">${sumber}</div>
        </div>
        <button type="button" class="btn btn-sm btn-ghost" onclick="selfieHapusJaringan('${esc(String(j.jaringan).replace(/'/g, ''))}')">Hapus</button>
      </div>`;
  }).join('') : '<div class="selfie-net-sub">Belum ada. Jaringan kantor muncul sendiri begitu PC agent absensi melapor, atau daftarkan dari HP yang tersambung Wi-Fi kantor.</div>';

  body.innerHTML = `
    <form class="hr-form" onsubmit="selfieSimpanConfig(event)">
      <label class="selfie-check"><input type="checkbox" id="sc-aktif" ${a.aktif ? 'checked' : ''}> <span><b>Aktifkan absen selfie</b> — karyawan bisa absen dari HP di halaman HR</span></label>
      <label class="selfie-check"><input type="checkbox" id="sc-wifi" ${a.wifi_wajib !== false ? 'checked' : ''}> <span><b>Wajib Wi-Fi kantor</b> — absen dari data seluler atau jaringan lain ditolak (disarankan; fake GPS tidak bisa menembus ini)</span></label>
      <label class="selfie-check"><input type="checkbox" id="sc-lokasi" ${a.lokasi_wajib ? 'checked' : ''}> <span><b>Wajib di area kantor</b> — kalau tidak dicentang, absen di luar radius tetap diterima tapi ditandai</span></label>

      <div class="hr-section">Lokasi kantor</div>
      <div class="selfie-grid">
        <div class="hr-form-row"><label class="lbl" for="sc-lat">Garis lintang</label><input class="inp" id="sc-lat" inputmode="decimal" value="${a.lat ?? ''}" placeholder="-7.6298"></div>
        <div class="hr-form-row"><label class="lbl" for="sc-lng">Garis bujur</label><input class="inp" id="sc-lng" inputmode="decimal" value="${a.lng ?? ''}" placeholder="111.5239"></div>
        <div class="hr-form-row"><label class="lbl" for="sc-radius">Radius (meter)</label><input class="inp" id="sc-radius" type="number" min="30" max="2000" value="${a.radius_m ?? 150}"></div>
      </div>
      <div class="selfie-inline">
        <button type="button" class="btn btn-sm btn-ghost" onclick="selfiePakaiLokasiSaya(this)">${selfieIcon('pin', 12)} Pakai lokasi saya sekarang</button>
        ${a.lat != null ? `<a class="btn btn-sm btn-ghost" href="https://www.google.com/maps?q=${encodeURIComponent(`${a.lat},${a.lng}`)}" target="_blank" rel="noopener">Lihat di peta</a>` : ''}
      </div>
      <div class="hr-hint">Tekan saat berada di kantor. GPS di dalam gedung bisa meleset puluhan meter — radius 150 m cukup untuk satu gedung.</div>

      <div class="hr-section">Wi-Fi kantor</div>
      <div class="selfie-nets">${baris}</div>
      <div class="selfie-inline">
        <button type="button" class="btn btn-sm btn-ghost" onclick="selfieDaftarJaringan(this)" ${terdaftar ? 'disabled' : ''}>${selfieIcon('wifi', 12)} ${terdaftar ? 'Jaringan perangkat ini sudah terdaftar' : 'Daftarkan jaringan perangkat ini'}</button>
      </div>
      <div class="hr-hint">Buka dari HP/laptop yang tersambung <b>Wi-Fi kantor</b> (bukan data seluler) lalu tekan tombol di atas. Alamat internet kantor bisa berubah; PC agent absensi memperbaruinya sendiri tiap jam. Foto disimpan ${Number(c?.retensi_hari) || 60} hari.</div>

      <div class="hr-foot">
        <button type="button" class="btn btn-ghost" onclick="cModal('mo-selfie-config')">Batal</button>
        <button type="submit" class="btn btn-acc">Simpan</button>
      </div>
    </form>`;
}

function selfiePakaiLokasiSaya(btn) {
  if (!navigator.geolocation) return toast('Perangkat ini tidak memberi lokasi', 'error');
  btn.disabled = true;
  navigator.geolocation.getCurrentPosition(pos => {
    btn.disabled = false;
    document.getElementById('sc-lat').value = pos.coords.latitude.toFixed(6);
    document.getElementById('sc-lng').value = pos.coords.longitude.toFixed(6);
    toast(`Lokasi diisi (±${Math.round(pos.coords.accuracy)} m) — tekan Simpan`, 'success');
  }, () => {
    btn.disabled = false;
    toast('Lokasi tidak didapat — izinkan akses lokasi', 'error');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

async function selfieSimpanConfig(ev) {
  ev.preventDefault();
  const num = id => { const v = String(document.getElementById(id)?.value || '').trim().replace(',', '.'); return v === '' ? null : Number(v); };
  const body = {
    aktif: document.getElementById('sc-aktif').checked,
    wifi_wajib: document.getElementById('sc-wifi').checked,
    lokasi_wajib: document.getElementById('sc-lokasi').checked,
    lat: num('sc-lat'), lng: num('sc-lng'), radius_m: num('sc-radius'),
  };
  const btn = ev.submitter;
  if (btn) btn.disabled = true;
  try {
    await api('PUT', '/attendance/selfie/config', body);
    toast(body.aktif ? 'Absen selfie aktif' : 'Aturan absen selfie disimpan', 'success');
    cModal('mo-selfie-config');
  } catch { /* toast dari api() */ } finally {
    if (btn) btn.disabled = false;
  }
}

async function selfieDaftarJaringan(btn) {
  btn.disabled = true;
  try {
    await api('POST', '/attendance/selfie/networks', { catatan: 'didaftarkan dari halaman Absensi' });
    _selfieConfig = await api('GET', '/attendance/selfie/config');
    selfieRenderConfig();
    toast('Jaringan ini terdaftar sebagai Wi-Fi kantor', 'success');
  } catch {
    btn.disabled = false;
  }
}

function selfieHapusJaringan(jaringan) {
  showConfirm('Hapus jaringan kantor',
    `${jaringan} tidak lagi diterima untuk absen selfie. Kalau jaringan ini masih dipakai PC agent absensi, ia akan muncul lagi saat agent melapor.`,
    async () => {
      try {
        await api('DELETE', `/attendance/selfie/networks?jaringan=${encodeURIComponent(jaringan)}`);
        _selfieConfig = await api('GET', '/attendance/selfie/config');
        selfieRenderConfig();
      } catch { /* toast dari api() */ }
    }, 'Hapus');
}

Object.assign(window, {
  selfieRenderCard, openSelfieCamera, selfieAmbil, selfieDariFile, selfieUlangi, selfieKirim,
  renderSelfieList, openSelfieFoto, openSelfieConfigModal, selfiePakaiLokasiSaya, selfieSimpanConfig,
  selfieDaftarJaringan, selfieHapusJaringan,
});
