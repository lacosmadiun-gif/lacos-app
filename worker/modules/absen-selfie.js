// Absen selfie (pemilik 26 Nov 2026) — pengganti tap sidik jari yang sering tidak merespons.
//
// Karyawan absen dari HP-nya: foto selfie + lokasi, lewat Wi-Fi kantor. Tapnya ditulis ke
// attendance_logs (agent_device_id 'selfie', device_user_id = id profil, employee_id terisi), jadi
// buku absensi, telat, tunjangan absensi, lembur, dan payroll membacanya seperti tap mesin.
//
// Lapisan pemeriksaan:
//  1. Wi-Fi kantor (wajib bawaan) — alamat internet permintaan harus jaringan kantor. Fake GPS tidak
//     bisa memalsukannya. Jaringan kantor dipelajari otomatis dari PC agent absensi yang melapor ke
//     Worker tiap jam (IP publik IndiHome bisa berubah), atau didaftarkan admin dari HP di kantor.
//  2. Lokasi GPS — dicatat & ditandai; memblokir hanya kalau `lokasi_wajib`. Di dalam gedung GPS
//     sering meleset, dan iPhone dengan "Lokasi Tepat" mati melenceng berkilo-kilometer.
//  3. Foto — mencegah titip absen; disimpan di bucket R2 PRIVAT (CRM_PRIVATE_BUCKET, awalan
//     absensi-selfie/), hanya bisa dibaca lewat Worker oleh pengelola absensi atau pemiliknya,
//     dihapus sesudah RETENSI_HARI.
//
// Jam tap = jam SERVER saat foto diterima, bukan jam HP.

import {
  asArray, isUuid, isIsoDate, cleanText, todayWib, wibDayStartUtc, addDays, sbFetchAll, sbErrorMessage,
  logHrAudit, findPayrollsCovering, markPayrollsStale, payrollPeriodLabel,
} from './hr-common.js';
import { wibDay } from './attendance-policy.js';

export const SELFIE_DEVICE_ID = 'selfie';
/** Kode tombol ZKTeco: 0 masuk, 1 pulang, 5 lembur keluar (lembur mesin membaca 4/5). */
export const SELFIE_JENIS = { masuk: '0', pulang: '1', lembur: '5' };
export const FOTO_MAKS_BYTES = 2 * 1024 * 1024;
export const FOTO_MIN_BYTES = 3 * 1024;
export const RETENSI_HARI = 60;
export const AGENT_BERLAKU_MS = 3 * 86400000;
export const ADMIN_BERLAKU_MS = 30 * 86400000;
/** Absen dengan jenis sama dalam jendela ini = tekan dobel, bukan absen baru. */
export const DOBEL_MS = 2 * 60 * 1000;
/** Akurasi GPS di atas ini dianggap "lokasi tidak tepat" (iPhone: Lokasi Tepat mati = 3–9 km). */
export const AKURASI_MAKS_M = 1000;
export const SELFIE_DEFAULTS = Object.freeze({
  aktif: false, lat: null, lng: null, radius_m: 150, wifi_wajib: true, lokasi_wajib: false,
});

const FOTO_PREFIX = 'absensi-selfie/';
const SELFIE_SELECT = 'id,employee_id,jenis,waktu,wifi_ok,lokasi_ok,jarak_m,akurasi_m,peringatan,foto_key';

// ── Jaringan ─────────────────────────────────────────────────────────────

/**
 * IP permintaan → kunci jaringan: IPv4 utuh, IPv6 → prefiks /64 (tiap perangkat di satu Wi-Fi punya
 * alamat IPv6 sendiri, prefiksnya sama). IPv4 terpetakan (::ffff:a.b.c.d) → IPv4. Tidak valid → null.
 */
export function normalisasiJaringan(ip) {
  let s = String(ip || '').trim().toLowerCase();
  if (!s) return null;
  const mapped = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) s = mapped[1];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
    return s.split('.').every(o => Number(o) <= 255 && String(Number(o)) === o) ? s : null;
  }
  if (!s.includes(':') || !/^[0-9a-f:]+$/.test(s)) return null;
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const kiri = parts[0] ? parts[0].split(':') : [];
  const kanan = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const kosong = 8 - kiri.length - kanan.length;
  if (parts.length === 1 ? kiri.length !== 8 : kosong < 1) return null;
  const penuh = [...kiri, ...Array(parts.length === 2 ? kosong : 0).fill('0'), ...kanan];
  if (penuh.length !== 8 || penuh.some(h => !/^[0-9a-f]{1,4}$/.test(h))) return null;
  return `${penuh.slice(0, 4).map(h => parseInt(h, 16).toString(16)).join(':')}::/64`;
}

/** Jaringan kantor yang masih berlaku (agent ≤ 3 hari, admin ≤ 30 hari) */
export function jaringanBerlaku(rows, now = Date.now()) {
  const set = new Set();
  for (const r of asArray(rows)) {
    const agent = r.agent_seen_at ? new Date(r.agent_seen_at).getTime() : 0;
    const admin = r.admin_at ? new Date(r.admin_at).getTime() : 0;
    if ((agent && now - agent <= AGENT_BERLAKU_MS) || (admin && now - admin <= ADMIN_BERLAKU_MS)) set.add(r.jaringan);
  }
  return set;
}

/** IP klien dari Cloudflare */
export function ipPermintaan(request) {
  return String(request.headers.get('CF-Connecting-IP') || '').trim().slice(0, 64);
}

/**
 * PC agent absensi ada di jaringan kantor: tiap laporannya menyegarkan jaringan itu. Best effort —
 * kegagalan tidak boleh menggagalkan sinkron log mesin.
 */
export async function catatJaringanAgent(sbFetch, env, request) {
  const jaringan = normalisasiJaringan(ipPermintaan(request));
  if (!jaringan) return false;
  const res = await sbFetch(env, '/attendance_office_networks?on_conflict=jaringan', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ jaringan, agent_seen_at: new Date().toISOString() }),
  }).catch(() => ({ ok: false }));
  return Boolean(res?.ok);
}

// ── Lokasi ───────────────────────────────────────────────────────────────

export function jarakMeter(lat1, lng1, lat2, lng2) {
  const rad = d => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const angka = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : NaN));

/** settings.attendance_selfie → aturan lengkap (nilai rusak → bawaan) */
export function bacaAturan(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const lat = angka(r.lat);
  const lng = angka(r.lng);
  const radius = angka(r.radius_m);
  const koordinatOk = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return {
    aktif: r.aktif === true,
    lat: koordinatOk ? lat : null,
    lng: koordinatOk ? lng : null,
    radius_m: Number.isFinite(radius) && radius >= 30 && radius <= 2000 ? Math.round(radius) : SELFIE_DEFAULTS.radius_m,
    wifi_wajib: r.wifi_wajib !== false,
    lokasi_wajib: r.lokasi_wajib === true,
  };
}

/** Validasi PUT config → { aturan } | { error } */
export function aturanDariInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const lat = angka(b.lat);
  const lng = angka(b.lng);
  const radius = angka(b.radius_m);
  if ((lat === null) !== (lng === null)) return { error: 'Isi garis lintang dan bujur kantor, atau kosongkan keduanya' };
  if (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) {
    return { error: 'Koordinat kantor tidak valid' };
  }
  if (radius !== null && (!Number.isFinite(radius) || radius < 30 || radius > 2000)) return { error: 'Radius area 30–2000 meter' };
  const aturan = {
    aktif: b.aktif === true,
    lat, lng,
    radius_m: radius === null ? SELFIE_DEFAULTS.radius_m : Math.round(radius),
    wifi_wajib: b.wifi_wajib !== false,
    lokasi_wajib: b.lokasi_wajib === true,
  };
  if (aturan.lokasi_wajib && aturan.lat === null) return { error: 'Lokasi wajib butuh titik lokasi kantor' };
  if (aturan.aktif && !aturan.wifi_wajib && !aturan.lokasi_wajib) {
    return { error: 'Absen selfie aktif butuh minimal satu pemeriksaan: Wi-Fi kantor atau lokasi' };
  }
  return { aturan };
}

/** Hasil pemeriksaan lokasi: lokasi_ok true/false/null (null = kantor belum diatur) */
export function nilaiLokasi(aturan, lat, lng, akurasi) {
  if (aturan.lat === null || aturan.lng === null) return { lokasi_ok: null, jarak_m: null, akurasi_m: null, alasan: null };
  const la = angka(lat);
  const ln = angka(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
    return { lokasi_ok: false, jarak_m: null, akurasi_m: null, alasan: 'Lokasi HP tidak tersedia — izinkan akses lokasi' };
  }
  const ak = Number.isFinite(angka(akurasi)) && angka(akurasi) >= 0 ? angka(akurasi) : null;
  const jarak = Math.round(jarakMeter(aturan.lat, aturan.lng, la, ln));
  if (ak !== null && ak > AKURASI_MAKS_M) {
    return { lokasi_ok: false, jarak_m: jarak, akurasi_m: Math.round(ak), alasan: `Lokasi HP tidak tepat (±${(ak / 1000).toFixed(1)} km) — nyalakan "Lokasi Tepat"` };
  }
  // Toleransi sebesar ketidakpastian GPS, paling banyak 200 m (di dalam gedung GPS sering meleset).
  const masuk = jarak - Math.min(ak ?? 0, 200) <= aturan.radius_m;
  return {
    lokasi_ok: masuk, jarak_m: jarak, akurasi_m: ak === null ? null : Math.round(ak),
    alasan: masuk ? null : `Di luar area kantor (${jarak} m, batas ${aturan.radius_m} m)`,
  };
}

/**
 * Keputusan absen: { boleh, status, pesan, peringatan[] }.
 * Wi-Fi wajib: jaringan kantor sudah dikenal → harus cocok. Belum ada jaringan yang dikenal sama
 * sekali (PC agent mati > 3 hari dan admin belum mendaftarkan) → diterima hanya kalau lokasinya di
 * area kantor, dengan peringatan.
 */
export function putuskanAbsen(aturan, { wifiOk, adaJaringan, lokasi }) {
  const peringatan = [];
  if (aturan.wifi_wajib) {
    if (adaJaringan && !wifiOk) {
      return { boleh: false, status: 403, pesan: 'Absen harus lewat Wi-Fi kantor — sambungkan HP ke Wi-Fi kantor (matikan data seluler) lalu coba lagi', peringatan };
    }
    if (!adaJaringan) {
      if (lokasi.lokasi_ok !== true) {
        return { boleh: false, status: 503, pesan: 'Wi-Fi kantor belum dikenali sistem — minta admin mendaftarkannya di Absensi → Selfie → Atur Absen Selfie', peringatan };
      }
      peringatan.push('Wi-Fi kantor belum dikenali — diterima dari lokasi');
    }
  } else if (!wifiOk) {
    peringatan.push('Bukan dari Wi-Fi kantor');
  }
  if (aturan.lokasi_wajib && lokasi.lokasi_ok !== true) {
    return { boleh: false, status: 403, pesan: lokasi.alasan || 'Lokasi di luar area kantor', peringatan };
  }
  if (lokasi.lokasi_ok === false && lokasi.alasan) peringatan.push(lokasi.alasan);
  return { boleh: true, status: 200, pesan: null, peringatan };
}

// ── Foto ─────────────────────────────────────────────────────────────────

/** Jenis gambar dari byte awal — bukan dari Content-Type kiriman klien */
export function jenisFoto(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: 'image/png', ext: 'png' };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

// ── Retensi foto ─────────────────────────────────────────────────────────

/**
 * Hapus foto selfie yang lebih tua dari RETENSI_HARI (sekali sehari, 03.00–03.04 WIB). Baris
 * absennya tetap; foto_key dikosongkan.
 */
export async function runSelfieRetensi({ sbFetch, env, now = new Date(), paksa = false }) {
  try {
    const wib = new Date(now.getTime() + 7 * 3600000);
    if (!paksa && !(wib.getUTCHours() === 3 && wib.getUTCMinutes() < 5)) return { skipped: 'jam' };
    if (!env?.CRM_PRIVATE_BUCKET) return { skipped: 'bucket' };
    const batas = new Date(now.getTime() - RETENSI_HARI * 86400000).toISOString();
    const res = await sbFetch(env, `/attendance_selfies?foto_key=not.is.null&waktu=lt.${encodeURIComponent(batas)}&select=id,foto_key&order=waktu.asc&limit=200`);
    if (!res.ok) return { error: 'baca' };
    let dihapus = 0;
    for (const r of asArray(res.data)) {
      if (String(r.foto_key || '').startsWith(FOTO_PREFIX)) await env.CRM_PRIVATE_BUCKET.delete(r.foto_key);
      const u = await sbFetch(env, `/attendance_selfies?id=eq.${r.id}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ foto_key: null }),
      });
      if (u.ok) dihapus += 1;
    }
    return { dihapus };
  } catch (e) {
    console.warn('[absen-selfie] retensi', e?.message || e);
    return { error: e?.message || 'gagal' };
  }
}

// ── Rute ─────────────────────────────────────────────────────────────────

export function createSelfieRoutes({ sbFetch, ok, err, respond }) {
  const deny = (origin, what) => err(`Forbidden — butuh izin ${what}`, 403, origin);

  async function bacaSetelan(env) {
    const res = await sbFetch(env, '/settings?id=eq.1&select=attendance_selfie&limit=1');
    if (!res.ok) return null;
    return bacaAturan(asArray(res.data)[0]?.attendance_selfie);
  }

  async function bacaJaringan(env) {
    const res = await sbFetch(env, '/attendance_office_networks?select=*&order=jaringan.asc');
    return res.ok ? asArray(res.data) : null;
  }

  async function profilSaya(env, selfId) {
    if (!isUuid(selfId)) return { ok: false };
    const res = await sbFetch(env, `/employee_profiles?user_id=eq.${selfId}&select=id,nama,join_date,exit_date&limit=1`);
    if (!res.ok) return { ok: false };
    return { ok: true, profile: asArray(res.data)[0] || null };
  }

  function statusProfil(profile, today) {
    if (!profile) return 'Akun kamu belum terhubung ke profil karyawan. Hubungi HR.';
    if (profile.exit_date && String(profile.exit_date).slice(0, 10) < today) return 'Profil karyawan kamu sudah tidak aktif.';
    if (profile.join_date && String(profile.join_date).slice(0, 10) > today) return 'Tanggal masuk kerja kamu belum tiba.';
    return null;
  }

  async function selfieHari(env, employeeId, day) {
    const from = wibDayStartUtc(day);
    const to = wibDayStartUtc(addDays(day, 1));
    const res = await sbFetch(env, `/attendance_selfies?employee_id=eq.${employeeId}&waktu=gte.${encodeURIComponent(from)}&waktu=lt.${encodeURIComponent(to)}&select=${SELFIE_SELECT}&order=waktu.asc`);
    return res.ok ? asArray(res.data) : null;
  }

  const publik = (s) => ({
    id: s.id, jenis: s.jenis, waktu: s.waktu, wifi_ok: s.wifi_ok, lokasi_ok: s.lokasi_ok,
    jarak_m: s.jarak_m === null || s.jarak_m === undefined ? null : Number(s.jarak_m),
    peringatan: asArray(s.peringatan), ada_foto: Boolean(s.foto_key),
  });

  /** Payroll final yang rentang absensinya memuat hari ini → basi (seperti log mesin baru). */
  async function tandaiPayroll(env, day) {
    const found = await findPayrollsCovering(sbFetch, env, { from: day, to: day, statuses: ['finalized'] });
    if (!found.ok) return ['Gagal memeriksa payroll yang sudah final — periksa payroll periode ini.'];
    if (!found.rows.length) return [];
    const marked = await markPayrollsStale(sbFetch, env, found.rows, 'Absen selfie masuk sesudah finalisasi');
    if (!marked.ok) return ['Absen masuk ke payroll yang sudah final, tetapi penandanya gagal — hitung ulang payroll periode ini.'];
    return found.rows.map(p => `Absen masuk ke payroll ${payrollPeriodLabel(p)} yang sudah final — hitung ulang sebelum dibayar.`);
  }

  async function hapusFoto(env, key) {
    try { await env.CRM_PRIVATE_BUCKET.delete(key); } catch { /* jejak tertinggal tidak menggagalkan pembatalan */ }
  }

  return async function handleSelfie(request, env, origin, sub, user, caps) {
    const method = request.method;
    const url = new URL(request.url);
    const today = todayWib();

    // ── Status absen saya hari ini ───────────────────────────────────────────
    if (sub === 'selfie/me') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const [aturan, jaringanRows, prof] = await Promise.all([bacaSetelan(env), bacaJaringan(env), profilSaya(env, caps.selfId)]);
      if (!aturan || !jaringanRows || !prof.ok) return err('Gagal memuat absen selfie — coba lagi', 503, origin);
      const berlaku = jaringanBerlaku(jaringanRows);
      const jaringan = normalisasiJaringan(ipPermintaan(request));
      const masalah = statusProfil(prof.profile, today);
      let hariIni = [];
      if (!masalah) {
        const rows = await selfieHari(env, prof.profile.id, today);
        if (!rows) return err('Gagal memuat absen hari ini — coba lagi', 503, origin);
        hariIni = rows.map(publik);
      }
      return ok({
        aktif: aturan.aktif,
        aturan: { wifi_wajib: aturan.wifi_wajib, lokasi_wajib: aturan.lokasi_wajib, radius_m: aturan.radius_m, lokasi_diatur: aturan.lat !== null },
        karyawan: prof.profile ? { id: prof.profile.id, nama: prof.profile.nama } : null,
        masalah,
        tanggal: today,
        wifi_kantor: Boolean(jaringan && berlaku.has(jaringan)),
        jaringan_dikenal: berlaku.size > 0,
        hari_ini: hariIni,
      }, origin);
    }

    // ── Absen ────────────────────────────────────────────────────────────────
    if (sub === 'selfie' && method === 'POST') {
      if (!env?.CRM_PRIVATE_BUCKET) return err('Penyimpanan foto belum dikonfigurasi di server', 503, origin);
      let form;
      try { form = await request.formData(); } catch { return err('Kiriman harus multipart/form-data (foto + data absen)', 400, origin); }
      const jenis = String(form.get('jenis') || '');
      if (!SELFIE_JENIS[jenis]) return err('Jenis absen tidak dikenal (masuk / pulang / lembur)', 400, origin);
      const clientRef = String(form.get('client_ref') || '');
      if (clientRef && !isUuid(clientRef)) return err('client_ref tidak valid', 400, origin);
      const foto = form.get('foto');
      if (!foto || typeof foto.arrayBuffer !== 'function') return err('Foto selfie wajib dilampirkan', 400, origin);
      if (foto.size > FOTO_MAKS_BYTES) return err('Foto terlalu besar (maksimal 2 MB)', 413, origin);
      if (foto.size < FOTO_MIN_BYTES) return err('Foto tidak terbaca — ambil ulang', 400, origin);
      const bytes = new Uint8Array(await foto.arrayBuffer());
      const tipe = jenisFoto(bytes);
      if (!tipe) return err('File bukan foto (JPEG/PNG/WebP)', 400, origin);

      const [aturan, jaringanRows, prof] = await Promise.all([bacaSetelan(env), bacaJaringan(env), profilSaya(env, caps.selfId)]);
      if (!aturan || !jaringanRows || !prof.ok) return err('Gagal memeriksa aturan absen — coba lagi', 503, origin);
      if (!aturan.aktif) return err('Absen selfie belum diaktifkan HR', 403, origin);
      const masalah = statusProfil(prof.profile, today);
      if (masalah) return err(masalah, prof.profile ? 403 : 404, origin);
      const profile = prof.profile;

      // Tekan dobel / kirim ulang: kembalikan absen yang sudah tercatat, tanpa efek baru.
      if (clientRef) {
        const ada = await sbFetch(env, `/attendance_selfies?client_ref=eq.${clientRef}&select=${SELFIE_SELECT}&limit=1`);
        if (!ada.ok) return err('Gagal memeriksa absen — coba lagi', 503, origin);
        const row = asArray(ada.data)[0];
        if (row) {
          if (row.employee_id !== profile.id) return err('client_ref dipakai absen lain', 409, origin);
          return ok({ selfie: publik(row), duplicate: true, peringatan: asArray(row.peringatan), warnings: [] }, origin);
        }
      }
      const sejak = new Date(Date.now() - DOBEL_MS).toISOString();
      const baru = await sbFetch(env, `/attendance_selfies?employee_id=eq.${profile.id}&jenis=eq.${jenis}&waktu=gte.${encodeURIComponent(sejak)}&select=${SELFIE_SELECT}&order=waktu.desc&limit=1`);
      if (!baru.ok) return err('Gagal memeriksa absen — coba lagi', 503, origin);
      if (asArray(baru.data)[0]) {
        const row = asArray(baru.data)[0];
        return ok({ selfie: publik(row), duplicate: true, peringatan: asArray(row.peringatan), warnings: [] }, origin);
      }

      const ip = ipPermintaan(request);
      const jaringan = normalisasiJaringan(ip);
      const berlaku = jaringanBerlaku(jaringanRows);
      const wifiOk = Boolean(jaringan && berlaku.has(jaringan));
      const lokasi = nilaiLokasi(aturan, form.get('lat'), form.get('lng'), form.get('akurasi'));
      const keputusan = putuskanAbsen(aturan, { wifiOk, adaJaringan: berlaku.size > 0, lokasi });
      const la = angka(form.get('lat'));
      const ln = angka(form.get('lng'));
      if (!keputusan.boleh) {
        await logHrAudit(sbFetch, env, {
          entity: 'attendance_selfie', employeeId: profile.id, action: 'ditolak', actorId: caps.selfId,
          after: { jenis, jaringan, wifi_ok: wifiOk, lokasi_ok: lokasi.lokasi_ok, jarak_m: lokasi.jarak_m, akurasi_m: lokasi.akurasi_m },
          note: keputusan.pesan,
        });
        return err(keputusan.pesan, keputusan.status, origin);
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const key = `${FOTO_PREFIX}${today.slice(0, 7)}/${id}.${tipe.ext}`;
      try {
        await env.CRM_PRIVATE_BUCKET.put(key, bytes, { httpMetadata: { contentType: tipe.mime } });
      } catch {
        return err('Foto gagal disimpan — coba lagi', 500, origin);
      }

      const kode = SELFIE_JENIS[jenis];
      const logRes = await sbFetch(env, '/attendance_logs?select=id,punch_time', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          device_id: null, agent_device_id: SELFIE_DEVICE_ID, device_user_id: profile.id,
          app_user_id: caps.selfId, employee_id: profile.id, punch_time: nowIso,
          punch: kode, status: kode, verify_type: 'selfie', raw: { selfie_id: id, jenis },
        }),
      });
      const log = logRes.ok ? asArray(logRes.data)[0] : null;
      if (!log) {
        await hapusFoto(env, key);
        return err(sbErrorMessage(logRes, 'Absen gagal disimpan — coba lagi'), 500, origin);
      }

      const selfieRes = await sbFetch(env, `/attendance_selfies?select=${SELFIE_SELECT}`, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          id, employee_id: profile.id, app_user_id: caps.selfId, log_id: log.id, jenis, waktu: nowIso,
          foto_key: key, foto_bytes: bytes.length, ip: ip || null, jaringan, wifi_ok: wifiOk,
          lat: Number.isFinite(la) ? la : null, lng: Number.isFinite(ln) ? ln : null,
          akurasi_m: lokasi.akurasi_m, jarak_m: lokasi.jarak_m, lokasi_ok: lokasi.lokasi_ok,
          peringatan: keputusan.peringatan, client_ref: clientRef || null,
          user_agent: cleanText(request.headers.get('User-Agent'), 300),
        }),
      });
      const selfie = selfieRes.ok ? asArray(selfieRes.data)[0] : null;
      if (!selfie) {
        await sbFetch(env, `/attendance_logs?id=eq.${log.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        await hapusFoto(env, key);
        // client_ref bentrok = request kembar yang tiba bersamaan dan menang lebih dulu.
        if (selfieRes.status === 409 && clientRef) {
          const ada = await sbFetch(env, `/attendance_selfies?client_ref=eq.${clientRef}&select=${SELFIE_SELECT}&limit=1`);
          const row = ada.ok ? asArray(ada.data)[0] : null;
          if (row && row.employee_id === profile.id) return ok({ selfie: publik(row), duplicate: true, peringatan: asArray(row.peringatan), warnings: [] }, origin);
        }
        return err(sbErrorMessage(selfieRes, 'Absen gagal disimpan — coba lagi'), 500, origin);
      }
      const warnings = await tandaiPayroll(env, wibDay(nowIso));
      return ok({ selfie: publik(selfie), duplicate: false, peringatan: keputusan.peringatan, warnings }, origin);
    }

    // ── Foto (pengelola absensi, atau pemilik foto) ──────────────────────────
    const fotoMatch = sub.match(/^selfie\/([^/]+)\/foto$/);
    if (fotoMatch) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      if (!isUuid(fotoMatch[1])) return err('ID absen tidak valid', 400, origin);
      if (!env?.CRM_PRIVATE_BUCKET) return err('Penyimpanan foto belum dikonfigurasi di server', 503, origin);
      const res = await sbFetch(env, `/attendance_selfies?id=eq.${fotoMatch[1]}&select=id,employee_id,foto_key&limit=1`);
      if (!res.ok) return err('Gagal memuat foto — coba lagi', 503, origin);
      const row = asArray(res.data)[0];
      if (!row) return err('Absen tidak ditemukan', 404, origin);
      if (!caps.manage) {
        const prof = await profilSaya(env, caps.selfId);
        if (!prof.ok) return err('Gagal memeriksa profil — coba lagi', 503, origin);
        if (!prof.profile || prof.profile.id !== row.employee_id) return deny(origin, 'absensi:manage_all');
      }
      if (!row.foto_key) return err(`Foto sudah dihapus (disimpan ${RETENSI_HARI} hari)`, 410, origin);
      const obj = await env.CRM_PRIVATE_BUCKET.get(row.foto_key);
      if (!obj) return err('Foto tidak ditemukan di penyimpanan', 404, origin);
      const base = respond('', 200, origin, {
        'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
        'Cache-Control': 'private, max-age=600',
      });
      return new Response(obj.body, { status: 200, headers: base.headers });
    }

    // ── Pengelolaan (absensi:manage_all) ─────────────────────────────────────
    if (!caps.manage) return deny(origin, 'absensi:manage_all');

    if (sub === 'selfie/list') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const date = url.searchParams.get('date') || today;
      if (!isIsoDate(date)) return err('Tanggal tidak valid', 400, origin);
      const from = wibDayStartUtc(date);
      const to = wibDayStartUtc(addDays(date, 1));
      const res = await sbFetchAll(sbFetch, env,
        `/attendance_selfies?waktu=gte.${encodeURIComponent(from)}&waktu=lt.${encodeURIComponent(to)}&select=${SELFIE_SELECT},jaringan,employee_profiles(nama)&order=waktu.asc,id.asc`);
      if (!res.ok) return err(res.error || 'Gagal memuat absen selfie', 500, origin);
      return ok({
        date,
        rows: asArray(res.data).map(s => ({
          ...publik(s), employee_id: s.employee_id, nama: s.employee_profiles?.nama || 'Karyawan',
          akurasi_m: s.akurasi_m === null || s.akurasi_m === undefined ? null : Number(s.akurasi_m), jaringan: s.jaringan || null,
        })),
      }, origin);
    }

    if (sub === 'selfie/config') {
      if (method === 'GET') {
        const [aturan, jaringanRows] = await Promise.all([bacaSetelan(env), bacaJaringan(env)]);
        if (!aturan || !jaringanRows) return err('Gagal memuat aturan absen selfie — coba lagi', 503, origin);
        const berlaku = jaringanBerlaku(jaringanRows);
        return ok({
          aturan,
          retensi_hari: RETENSI_HARI,
          jaringan_ini: normalisasiJaringan(ipPermintaan(request)),
          jaringan: jaringanRows.map(r => ({ ...r, berlaku: berlaku.has(r.jaringan) })),
        }, origin);
      }
      if (method === 'PUT') {
        let body;
        try { body = await request.json(); } catch { body = {}; }
        const hasil = aturanDariInput(body);
        if (hasil.error) return err(hasil.error, 422, origin);
        const before = await bacaSetelan(env);
        const res = await sbFetch(env, '/settings?id=eq.1', {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ attendance_selfie: hasil.aturan }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal menyimpan aturan absen selfie'), 500, origin);
        await logHrAudit(sbFetch, env, { entity: 'attendance_selfie_config', action: 'update', actorId: caps.selfId, before, after: hasil.aturan });
        return ok({ aturan: hasil.aturan }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (sub === 'selfie/networks') {
      if (method === 'POST') {
        let body;
        try { body = await request.json(); } catch { body = {}; }
        const jaringan = normalisasiJaringan(ipPermintaan(request));
        if (!jaringan) return err('Alamat jaringan perangkat ini tidak terbaca', 422, origin);
        const res = await sbFetch(env, '/attendance_office_networks?on_conflict=jaringan', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify({ jaringan, admin_at: new Date().toISOString(), admin_by: isUuid(caps.selfId) ? caps.selfId : null, catatan: cleanText(body.catatan, 120) }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal mendaftarkan jaringan'), 500, origin);
        await logHrAudit(sbFetch, env, { entity: 'attendance_office_network', action: 'register', actorId: caps.selfId, after: { jaringan } });
        return ok({ jaringan, row: asArray(res.data)[0] || null }, origin);
      }
      if (method === 'DELETE') {
        const jaringan = String(url.searchParams.get('jaringan') || '');
        if (!jaringan || jaringan.length > 64) return err('Jaringan tidak valid', 400, origin);
        const res = await sbFetch(env, `/attendance_office_networks?jaringan=eq.${encodeURIComponent(jaringan)}`, {
          method: 'DELETE', headers: { Prefer: 'return=representation' },
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal menghapus jaringan'), 500, origin);
        if (!asArray(res.data).length) return err('Jaringan tidak ditemukan', 404, origin);
        await logHrAudit(sbFetch, env, { entity: 'attendance_office_network', action: 'delete', actorId: caps.selfId, before: asArray(res.data)[0] });
        return ok({ deleted: jaringan }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    return err('Not found', 404, origin);
  };
}
