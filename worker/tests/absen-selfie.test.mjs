import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalisasiJaringan, jaringanBerlaku, nilaiLokasi, putuskanAbsen, bacaAturan, aturanDariInput, jenisFoto,
  createSelfieRoutes, catatJaringanAgent, runSelfieRetensi, SELFIE_DEVICE_ID, AGENT_BERLAKU_MS, ADMIN_BERLAKU_MS,
} from '../modules/absen-selfie.js';

// Data sintetis: koordinat kantor karangan, IP dari rentang dokumentasi (RFC 5737 / 3849).
const KANTOR = { lat: -7.6298, lng: 111.5239 };
const IP_KANTOR = '203.0.113.7';
const IP_LUAR = '198.51.100.20';
const ORIGIN = 'https://erp.test';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = uid(1);
const EMP = uid(2);
const LAIN = uid(3);

// ── fungsi murni ────────────────────────────────────────────────────────

test('normalisasiJaringan: IPv4 utuh, IPv6 → /64, IPv4 terpetakan, sampah → null', () => {
  assert.equal(normalisasiJaringan('203.0.113.7'), '203.0.113.7');
  assert.equal(normalisasiJaringan(' 203.0.113.7 '), '203.0.113.7');
  assert.equal(normalisasiJaringan('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(normalisasiJaringan('2001:db8:abcd:12:1:2:3:4'), '2001:db8:abcd:12::/64');
  assert.equal(normalisasiJaringan('2001:0DB8:ABCD:0012::9'), '2001:db8:abcd:12::/64');
  assert.equal(normalisasiJaringan('2001:db8::1'), '2001:db8:0:0::/64');
  // Dua HP di Wi-Fi yang sama → jaringan sama
  assert.equal(normalisasiJaringan('2001:db8:abcd:12:aaaa::1'), normalisasiJaringan('2001:db8:abcd:12:bbbb:cccc:dddd:eeee'));
  for (const bad of ['', null, '256.1.1.1', '01.2.3.4', '1.2.3', 'abc', '2001:db8::1::2', '2001:db8:zz::1', '1:2:3:4:5:6:7:8:9']) {
    assert.equal(normalisasiJaringan(bad), null, String(bad));
  }
});

test('jaringanBerlaku: agent 3 hari, admin 30 hari', () => {
  const now = Date.parse('2026-11-26T05:00:00Z');
  const t = ms => new Date(now - ms).toISOString();
  const set = jaringanBerlaku([
    { jaringan: 'a', agent_seen_at: t(AGENT_BERLAKU_MS - 1000) },
    { jaringan: 'b', agent_seen_at: t(AGENT_BERLAKU_MS + 1000) },
    { jaringan: 'c', admin_at: t(ADMIN_BERLAKU_MS - 1000) },
    { jaringan: 'd', admin_at: t(ADMIN_BERLAKU_MS + 1000) },
    { jaringan: 'e', agent_seen_at: t(AGENT_BERLAKU_MS + 1000), admin_at: t(1000) },
  ], now);
  assert.deepEqual([...set].sort(), ['a', 'c', 'e']);
});

test('bacaAturan & aturanDariInput: bawaan aman, validasi', () => {
  assert.deepEqual(bacaAturan(null), { aktif: false, lat: null, lng: null, radius_m: 150, wifi_wajib: true, lokasi_wajib: false });
  assert.equal(bacaAturan({ radius_m: 5 }).radius_m, 150, 'radius rusak → bawaan');
  assert.equal(bacaAturan({ lat: 'x', lng: 1 }).lat, null);
  assert.ok(aturanDariInput({ lat: 1 }).error, 'lintang tanpa bujur');
  assert.ok(aturanDariInput({ lat: 91, lng: 1 }).error);
  assert.ok(aturanDariInput({ radius_m: 10 }).error);
  assert.ok(aturanDariInput({ lokasi_wajib: true }).error, 'lokasi wajib tanpa titik kantor');
  assert.ok(aturanDariInput({ aktif: true, wifi_wajib: false, lokasi_wajib: false }).error, 'aktif tanpa pemeriksaan');
  assert.deepEqual(aturanDariInput({ aktif: true, ...KANTOR, radius_m: '120' }).aturan,
    { aktif: true, ...KANTOR, radius_m: 120, wifi_wajib: true, lokasi_wajib: false });
});

test('nilaiLokasi: di area, toleransi akurasi ≤ 200 m, di luar, lokasi kasar, tanpa lokasi', () => {
  const aturan = bacaAturan({ ...KANTOR, radius_m: 100 });
  assert.equal(nilaiLokasi(bacaAturan({}), 1, 1, 5).lokasi_ok, null, 'kantor belum diatur');
  const dekat = nilaiLokasi(aturan, KANTOR.lat + 0.0003, KANTOR.lng, 15); // ±33 m
  assert.equal(dekat.lokasi_ok, true);
  assert.ok(dekat.jarak_m > 25 && dekat.jarak_m < 40, String(dekat.jarak_m));
  // ±220 m tapi akurasi 150 m → masih dianggap di area (220 − 150 ≤ 100)
  assert.equal(nilaiLokasi(aturan, KANTOR.lat + 0.002, KANTOR.lng, 150).lokasi_ok, true);
  // Akurasi besar tidak boleh menutup jarak jauh: toleransi maks 200 m
  const jauh = nilaiLokasi(aturan, KANTOR.lat + 0.01, KANTOR.lng, 900); // ±1,1 km
  assert.equal(jauh.lokasi_ok, false);
  assert.match(jauh.alasan, /Di luar area kantor/);
  const kasar = nilaiLokasi(aturan, KANTOR.lat, KANTOR.lng, 5000);
  assert.equal(kasar.lokasi_ok, false);
  assert.match(kasar.alasan, /Lokasi Tepat/);
  assert.match(nilaiLokasi(aturan, null, null, null).alasan, /izinkan akses lokasi/);
});

test('putuskanAbsen: Wi-Fi wajib, cadangan lokasi, lokasi wajib, peringatan', () => {
  const aturan = bacaAturan({ ...KANTOR });
  const diArea = { lokasi_ok: true, alasan: null };
  const luar = { lokasi_ok: false, alasan: 'Di luar area kantor (900 m, batas 150 m)' };
  let k = putuskanAbsen(aturan, { wifiOk: false, adaJaringan: true, lokasi: diArea });
  assert.equal(k.boleh, false); assert.equal(k.status, 403); assert.match(k.pesan, /Wi-Fi kantor/);
  k = putuskanAbsen(aturan, { wifiOk: true, adaJaringan: true, lokasi: luar });
  assert.equal(k.boleh, true, 'lokasi tidak wajib → hanya ditandai');
  assert.deepEqual(k.peringatan, [luar.alasan]);
  k = putuskanAbsen(aturan, { wifiOk: false, adaJaringan: false, lokasi: diArea });
  assert.equal(k.boleh, true);
  assert.match(k.peringatan[0], /belum dikenali/);
  k = putuskanAbsen(aturan, { wifiOk: false, adaJaringan: false, lokasi: luar });
  assert.equal(k.boleh, false); assert.equal(k.status, 503);
  k = putuskanAbsen({ ...aturan, lokasi_wajib: true }, { wifiOk: true, adaJaringan: true, lokasi: luar });
  assert.equal(k.boleh, false); assert.equal(k.pesan, luar.alasan);
  k = putuskanAbsen({ ...aturan, wifi_wajib: false, lokasi_wajib: true }, { wifiOk: false, adaJaringan: true, lokasi: diArea });
  assert.equal(k.boleh, true); assert.deepEqual(k.peringatan, ['Bukan dari Wi-Fi kantor']);
});

test('jenisFoto: dari byte awal, bukan nama/Content-Type', () => {
  assert.equal(jenisFoto(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg');
  assert.equal(jenisFoto(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).ext, 'png');
  assert.equal(jenisFoto(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')).ext, 'webp');
  assert.equal(jenisFoto(new TextEncoder().encode('<svg onload=alert(1)>')), null);
});

// ── rute (sbFetch & bucket palsu) ───────────────────────────────────────

const ok = (data, origin, headers = {}) => ({ status: 200, data, origin, headers });
const err = (message, status, origin) => ({ status, message, origin });
const respond = (body, status, origin, extra = {}) => new Response(body, { status, headers: { 'access-control-allow-origin': origin, ...extra } });

function jpeg(size = 8000) {
  const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff, 0xe0]); return b;
}

function dunia({ aturan = { aktif: true, ...KANTOR, radius_m: 150 }, jaringan = [{ jaringan: IP_KANTOR, agent_seen_at: new Date().toISOString() }], profil = { id: EMP, nama: 'Karyawan Sintetis', join_date: '2025-01-01', exit_date: null }, gagal = {} } = {}) {
  const db = { selfies: [], logs: [], audit: [], networks: [...jaringan], payrolls: [], patches: [] };
  const calls = [];
  const bucket = new Map();
  const env = {
    CRM_PRIVATE_BUCKET: {
      async put(k, v, o) { bucket.set(k, { v, o }); },
      async get(k) { const x = bucket.get(k); return x ? { body: x.v, httpMetadata: x.o?.httpMetadata } : null; },
      async delete(k) { bucket.delete(k); },
    },
  };
  const json = (data, status = 200) => ({ ok: status < 300, status, data });
  async function sbFetch(_env, path, opts = {}) {
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method, path, body });
    if (path.startsWith('/settings?id=eq.1&select=attendance_selfie')) return json([{ attendance_selfie: aturan }]);
    if (path.startsWith('/settings?id=eq.1') && method === 'PATCH') { aturan = body.attendance_selfie; return json(null); }
    if (path.startsWith('/attendance_office_networks?select=')) return json(db.networks);
    if (path.startsWith('/attendance_office_networks?on_conflict') && method === 'POST') {
      const i = db.networks.findIndex(n => n.jaringan === body.jaringan);
      const row = { ...(i >= 0 ? db.networks[i] : {}), ...body };
      if (i >= 0) db.networks[i] = row; else db.networks.push(row);
      return json([row]);
    }
    if (path.startsWith('/attendance_office_networks?jaringan=eq.') && method === 'DELETE') {
      const j = decodeURIComponent(path.split('eq.')[1]);
      const hit = db.networks.filter(n => n.jaringan === j);
      db.networks = db.networks.filter(n => n.jaringan !== j);
      return json(hit);
    }
    if (path.startsWith('/employee_profiles?user_id=eq.')) return json(path.includes(USER) && profil ? [profil] : []);
    if (path.startsWith('/attendance_selfies?client_ref=eq.')) {
      const ref = path.split('eq.')[1].split('&')[0];
      return json(db.selfies.filter(s => s.client_ref === ref));
    }
    if (path.startsWith('/attendance_selfies?employee_id=eq.') && path.includes('&jenis=eq.')) {
      const jenis = path.split('jenis=eq.')[1].split('&')[0];
      const sejak = decodeURIComponent(path.split('waktu=gte.')[1].split('&')[0]);
      return json(db.selfies.filter(s => s.employee_id === EMP && s.jenis === jenis && s.waktu >= sejak).slice(-1));
    }
    if (path.startsWith('/attendance_selfies?employee_id=eq.')) return json(db.selfies.filter(s => s.employee_id === EMP));
    if (path.startsWith('/attendance_selfies?id=eq.') && method === 'GET') {
      const id = path.split('eq.')[1].split('&')[0];
      return json(db.selfies.filter(s => s.id === id));
    }
    if (path.startsWith('/attendance_selfies?id=eq.') && method === 'PATCH') {
      const id = path.split('eq.')[1].split('&')[0];
      db.selfies.filter(s => s.id === id).forEach(s => Object.assign(s, body));
      return json(null);
    }
    if (path.startsWith('/attendance_selfies?foto_key=not.is.null')) {
      const batas = decodeURIComponent(path.split('waktu=lt.')[1].split('&')[0]);
      return json(db.selfies.filter(s => s.foto_key && s.waktu < batas));
    }
    if (path.startsWith('/attendance_selfies?waktu=gte.')) return json(db.selfies.map(s => ({ ...s, employee_profiles: { nama: 'Karyawan Sintetis' } })));
    if (path.startsWith('/attendance_selfies?select=') && method === 'POST') {
      if (gagal.selfie) return json({ message: gagal.selfie }, gagal.selfieStatus || 500);
      db.selfies.push(body); return json([body]);
    }
    if (path.startsWith('/attendance_logs?select=') && method === 'POST') {
      if (gagal.log) return json({ message: 'gagal' }, 500);
      const row = { id: uid(900 + db.logs.length), ...body }; db.logs.push(row); return json([row]);
    }
    if (path.startsWith('/attendance_logs?id=eq.') && method === 'DELETE') {
      const id = path.split('eq.')[1]; db.logs = db.logs.filter(l => l.id !== id); return json(null);
    }
    if (path.startsWith('/payrolls?status=in.')) return json(db.payrolls);
    if (path.startsWith('/payrolls?id=in.') && method === 'PATCH') { db.patches.push(body); return json(db.payrolls); }
    if (path === '/hr_audit_log') { db.audit.push(body); return json(null); }
    throw new Error(`rute palsu tidak dikenal: ${method} ${path}`);
  }
  const handle = createSelfieRoutes({ sbFetch, ok, err, respond });
  const caps = (extra = {}) => ({ selfId: USER, manage: false, ...extra });
  return { db, calls, bucket, env, sbFetch, handle, caps, get aturan() { return aturan; } };
}

function absenReq({ jenis = 'masuk', ip = IP_KANTOR, lat = KANTOR.lat, lng = KANTOR.lng, akurasi = 20, foto = jpeg(), ref } = {}) {
  const fd = new FormData();
  fd.set('jenis', jenis);
  if (foto) fd.set('foto', new Blob([foto], { type: 'image/jpeg' }), 'selfie.jpg');
  if (lat !== null) { fd.set('lat', String(lat)); fd.set('lng', String(lng)); fd.set('akurasi', String(akurasi)); }
  if (ref) fd.set('client_ref', ref);
  return new Request('https://api.test/attendance/selfie', { method: 'POST', body: fd, headers: { 'CF-Connecting-IP': ip, 'User-Agent': 'UjiHP/1.0' } });
}

test('absen masuk dari Wi-Fi kantor: foto privat, log selfie berstatus 0 tertaut ke karyawan, payroll final dibasikan', async () => {
  const w = dunia();
  w.db.payrolls = [{ id: uid(50), status: 'finalized', pay_cycle: 'monthly', period_start: '2026-10-26', period_end: '2026-11-25', att_start: '2026-10-26', att_end: '2026-11-25', stale_since: null }];
  const res = await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(res.status, 200, res.message);
  assert.equal(res.data.duplicate, false);
  assert.equal(res.data.selfie.wifi_ok, true);
  assert.equal(res.data.selfie.lokasi_ok, true);
  assert.deepEqual(res.data.peringatan, []);
  const [log] = w.db.logs;
  assert.equal(log.agent_device_id, SELFIE_DEVICE_ID);
  assert.equal(log.device_user_id, EMP);
  assert.equal(log.employee_id, EMP);
  assert.equal(log.app_user_id, USER);
  assert.equal(log.status, '0');
  assert.equal(log.verify_type, 'selfie');
  assert.equal(log.device_id, null);
  const [s] = w.db.selfies;
  assert.equal(s.log_id, log.id);
  assert.equal(s.jaringan, IP_KANTOR);
  assert.match(s.foto_key, /^absensi-selfie\/\d{4}-\d{2}\/[0-9a-f-]{36}\.jpg$/);
  assert.ok(w.bucket.has(s.foto_key), 'foto di bucket privat');
  assert.equal(w.bucket.get(s.foto_key).o.httpMetadata.contentType, 'image/jpeg');
  assert.equal(s.user_agent, 'UjiHP/1.0');
  assert.ok(Math.abs(Date.parse(log.punch_time) - Date.now()) < 5000, 'jam tap = jam server');
  assert.equal(w.db.patches.length, 1, 'payroll final ditandai basi');
  assert.match(res.data.warnings[0], /hitung ulang/);
});

test('lembur = kode 5 (dibaca aturan lembur mesin); pulang = 1', async () => {
  const w = dunia();
  await w.handle(absenReq({ jenis: 'lembur' }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  await w.handle(absenReq({ jenis: 'pulang' }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.deepEqual(w.db.logs.map(l => l.status), ['5', '1']);
});

test('bukan Wi-Fi kantor → 403, tanpa foto/log, percobaan tercatat di audit', async () => {
  const w = dunia();
  const res = await w.handle(absenReq({ ip: IP_LUAR }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(res.status, 403);
  assert.match(res.message, /Wi-Fi kantor/);
  assert.equal(w.bucket.size, 0);
  assert.equal(w.db.logs.length, 0);
  assert.equal(w.db.audit[0].action, 'ditolak');
  assert.equal(w.db.audit[0].employee_id, EMP);
});

test('di luar area tapi Wi-Fi kantor → diterima dengan peringatan (lokasi tidak wajib)', async () => {
  const w = dunia();
  const res = await w.handle(absenReq({ lat: KANTOR.lat + 0.02 }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(res.status, 200);
  assert.equal(res.data.selfie.lokasi_ok, false);
  assert.match(res.data.peringatan[0], /Di luar area kantor/);
  assert.deepEqual(w.db.selfies[0].peringatan, res.data.peringatan);
});

test('tekan dobel: client_ref sama / jenis sama < 2 menit → absen yang sama, tanpa log kedua', async () => {
  const w = dunia();
  const ref = uid(77);
  const a = await w.handle(absenReq({ ref }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  const b = await w.handle(absenReq({ ref }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  const c = await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(b.data.duplicate, true);
  assert.equal(b.data.selfie.id, a.data.selfie.id);
  assert.equal(c.data.duplicate, true);
  assert.equal(w.db.logs.length, 1);
  assert.equal(w.bucket.size, 1);
});

test('penyimpanan baris selfie gagal → log & foto dibatalkan', async () => {
  const w = dunia({ gagal: { selfie: 'rusak' } });
  const res = await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(res.status, 500);
  assert.equal(w.db.logs.length, 0, 'log dihapus');
  assert.equal(w.bucket.size, 0, 'foto dihapus');
});

test('log gagal → foto dihapus, tanpa baris selfie', async () => {
  const w = dunia({ gagal: { log: true } });
  const res = await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(res.status, 500);
  assert.equal(w.bucket.size, 0);
  assert.equal(w.db.selfies.length, 0);
});

test('penolakan: belum aktif, tanpa profil, profil keluar, foto bukan gambar/kecil/tanpa foto, jenis aneh', async () => {
  let w = dunia({ aturan: { aktif: false } });
  assert.equal((await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps())).status, 403);
  w = dunia({ profil: null });
  const tanpa = await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  assert.equal(tanpa.status, 404); assert.match(tanpa.message, /belum terhubung/);
  w = dunia({ profil: { id: EMP, nama: 'X', exit_date: '2026-01-31' } });
  assert.equal((await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps())).status, 403);
  w = dunia();
  assert.equal((await w.handle(absenReq({ foto: new TextEncoder().encode('x'.repeat(5000)) }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps())).status, 400);
  assert.equal((await w.handle(absenReq({ foto: jpeg(500) }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps())).status, 400);
  assert.equal((await w.handle(absenReq({ foto: null }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps())).status, 400);
  assert.equal((await w.handle(absenReq({ jenis: 'istirahat' }), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps())).status, 400);
  assert.equal(w.db.logs.length, 0);
});

test('GET selfie/me: status Wi-Fi permintaan ini + absen hari ini', async () => {
  const w = dunia();
  await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  const req = ip => new Request('https://api.test/attendance/selfie/me', { headers: { 'CF-Connecting-IP': ip } });
  const di = await w.handle(req(IP_KANTOR), w.env, ORIGIN, 'selfie/me', { userId: USER }, w.caps());
  assert.equal(di.status, 200);
  assert.equal(di.data.aktif, true);
  assert.equal(di.data.wifi_kantor, true);
  assert.equal(di.data.karyawan.id, EMP);
  assert.equal(di.data.hari_ini.length, 1);
  assert.equal(di.data.hari_ini[0].jenis, 'masuk');
  assert.equal('foto_key' in di.data.hari_ini[0], false, 'kunci foto tidak dikirim');
  const luar = await w.handle(req(IP_LUAR), w.env, ORIGIN, 'selfie/me', { userId: USER }, w.caps());
  assert.equal(luar.data.wifi_kantor, false);
  const w2 = dunia({ profil: null });
  const tanpa = await w2.handle(req(IP_KANTOR), w2.env, ORIGIN, 'selfie/me', { userId: USER }, w2.caps());
  assert.equal(tanpa.data.karyawan, null);
  assert.match(tanpa.data.masalah, /belum terhubung/);
});

test('foto: pengelola & pemilik boleh, orang lain 403, foto terhapus 410; respons gambar ber-CORS', async () => {
  const w = dunia();
  const a = await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  const id = a.data.selfie.id;
  const get = () => new Request(`https://api.test/attendance/selfie/${id}/foto`);
  const milik = await w.handle(get(), w.env, ORIGIN, `selfie/${id}/foto`, { userId: USER }, w.caps());
  assert.ok(milik instanceof Response);
  assert.equal(milik.headers.get('content-type'), 'image/jpeg');
  assert.equal(milik.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(milik.headers.get('cache-control'), 'private, max-age=600');
  const pengelola = await w.handle(get(), w.env, ORIGIN, `selfie/${id}/foto`, { userId: LAIN }, { selfId: LAIN, manage: true });
  assert.ok(pengelola instanceof Response);
  const orangLain = await w.handle(get(), w.env, ORIGIN, `selfie/${id}/foto`, { userId: LAIN }, { selfId: LAIN, manage: false });
  assert.equal(orangLain.status, 403);
  w.db.selfies[0].foto_key = null;
  assert.equal((await w.handle(get(), w.env, ORIGIN, `selfie/${id}/foto`, { userId: USER }, w.caps())).status, 410);
});

test('pengelolaan: daftar, aturan, jaringan — hanya absensi:manage_all', async () => {
  const w = dunia();
  const req = (method, path, body, ip = IP_LUAR) => new Request(`https://api.test/attendance/${path}`, {
    method, headers: { 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  for (const [m, p] of [['GET', 'selfie/list'], ['GET', 'selfie/config'], ['PUT', 'selfie/config'], ['POST', 'selfie/networks']]) {
    assert.equal((await w.handle(req(m, p, m === 'GET' ? null : {}), w.env, ORIGIN, p.split('?')[0], { userId: USER }, w.caps())).status, 403, `${m} ${p}`);
  }
  const mgr = { selfId: LAIN, manage: true };
  await w.handle(absenReq(), w.env, ORIGIN, 'selfie', { userId: USER }, w.caps());
  const list = await w.handle(req('GET', 'selfie/list?date=2026-11-26'), w.env, ORIGIN, 'selfie/list', { userId: LAIN }, mgr);
  assert.equal(list.status, 200);
  assert.equal(list.data.rows[0].nama, 'Karyawan Sintetis');
  assert.equal(list.data.rows[0].ada_foto, true);
  assert.equal('foto_key' in list.data.rows[0], false);

  const salah = await w.handle(req('PUT', 'selfie/config', { aktif: true, wifi_wajib: false, lokasi_wajib: false }), w.env, ORIGIN, 'selfie/config', { userId: LAIN }, mgr);
  assert.equal(salah.status, 422);
  const simpan = await w.handle(req('PUT', 'selfie/config', { aktif: true, ...KANTOR, radius_m: 200, wifi_wajib: true }), w.env, ORIGIN, 'selfie/config', { userId: LAIN }, mgr);
  assert.equal(simpan.status, 200);
  assert.equal(w.aturan.radius_m, 200);
  assert.equal(w.db.audit.at(-1).entity, 'attendance_selfie_config');

  const daftar = await w.handle(req('POST', 'selfie/networks', { catatan: 'Wi-Fi bengkel' }, '2001:db8:abcd:12::99'), w.env, ORIGIN, 'selfie/networks', { userId: LAIN }, mgr);
  assert.equal(daftar.status, 200);
  assert.equal(daftar.data.jaringan, '2001:db8:abcd:12::/64');
  const cfg = await w.handle(req('GET', 'selfie/config', null, '2001:db8:abcd:12::5'), w.env, ORIGIN, 'selfie/config', { userId: LAIN }, mgr);
  assert.equal(cfg.data.jaringan_ini, '2001:db8:abcd:12::/64');
  assert.deepEqual(cfg.data.jaringan.filter(j => j.berlaku).map(j => j.jaringan).sort(), ['2001:db8:abcd:12::/64', IP_KANTOR]);
  const hapus = await w.handle(req('DELETE', `selfie/networks?jaringan=${encodeURIComponent('2001:db8:abcd:12::/64')}`), w.env, ORIGIN, 'selfie/networks', { userId: LAIN }, mgr);
  assert.equal(hapus.status, 200);
  assert.equal(w.db.networks.length, 1);
});

test('catatJaringanAgent: laporan agent menyegarkan jaringan kantor (agent_seen_at)', async () => {
  const w = dunia({ jaringan: [] });
  const done = await catatJaringanAgent(w.sbFetch, w.env, new Request('https://api.test/attendance/agent/sync', { headers: { 'CF-Connecting-IP': IP_KANTOR } }));
  assert.equal(done, true);
  assert.equal(w.db.networks[0].jaringan, IP_KANTOR);
  assert.ok(w.db.networks[0].agent_seen_at);
  assert.equal(await catatJaringanAgent(w.sbFetch, w.env, new Request('https://api.test/x')), false, 'tanpa IP → dilewati');
});

test('retensi foto: hanya jam 03.00 WIB, foto > 60 hari dihapus, baris absen tetap', async () => {
  const w = dunia();
  const lama = { id: uid(60), employee_id: EMP, jenis: 'masuk', waktu: '2026-08-01T01:00:00.000Z', foto_key: 'absensi-selfie/2026-08/a.jpg' };
  const baru = { id: uid(61), employee_id: EMP, jenis: 'masuk', waktu: '2026-11-20T01:00:00.000Z', foto_key: 'absensi-selfie/2026-11/b.jpg' };
  w.db.selfies.push(lama, baru);
  w.bucket.set(lama.foto_key, { v: jpeg() }); w.bucket.set(baru.foto_key, { v: jpeg() });
  const siang = await runSelfieRetensi({ sbFetch: w.sbFetch, env: w.env, now: new Date('2026-11-26T05:00:00Z') });
  assert.equal(siang.skipped, 'jam');
  const r = await runSelfieRetensi({ sbFetch: w.sbFetch, env: w.env, now: new Date('2026-11-26T20:02:00Z') }); // 03.02 WIB
  assert.equal(r.dihapus, 1);
  assert.equal(lama.foto_key, null);
  assert.equal(w.bucket.has('absensi-selfie/2026-08/a.jpg'), false);
  assert.ok(w.bucket.has(baru.foto_key));
  assert.equal(w.db.selfies.length, 2);
});
