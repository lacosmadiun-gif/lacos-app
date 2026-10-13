// Foto profil WhatsApp pelanggan untuk avatar CRM, lewat Whapi.Cloud.
//
// API resmi (WABA lewat Kirimi) tidak memberi foto profil pelanggan sama sekali. Whapi
// menautkan nomor WhatsApp PRIBADI pemilik sebagai perangkat (bukan nomor kantor — risiko
// blokir ditanggung nomor itu, keputusan pemilik) dan hanya bisa membaca foto yang
// privasinya "Semua orang"; sisanya tetap inisial.
// - Dijalankan di latar belakang oleh `GET /crm/avatars` (CRM memintanya saat dibuka dan tiap
//   10 menit) — foto hanya perlu selama CRM dipakai. Sengaja BUKAN cron: paket gratis Cloudflare
//   membatasi 5 cron trigger per akun (Worker lain sudah memakainya), dan menumpang cron 5 menit
//   berarti ikut memakan batas 50 subrequest milik pengingat. Request sendiri = batas sendiri.
// - Pelan: putaran berikutnya paling cepat AVATAR_COOLDOWN_MS sesudah cek terakhir (berapa pun
//   tab yang terbuka), maks. AVATAR_PER_RUN nomor per putaran, CRM_WHAPI_DAILY_LIMIT per hari WIB
//   (bawaan 30 — Sandbox Whapi 1.000 request/bulan). Pemakaian = baris yang dicek hari ini.
// - Hanya chat yang aktif 30 hari terakhir, terbaru dulu. Cek ulang: ada foto 7 hari,
//   tanpa foto 14 hari, gagal 1 hari.
// - Foto disalin ke R2 privat (URL WhatsApp kedaluwarsa 1–2 hari). Versi = 16 hex sha-256,
//   bagian URL avatar di browser, jadi gambarnya boleh di-cache permanen.
// - Token ditolak (401/403) → jeda sejam; kuota Whapi habis (402) → berhenti sampai besok.
import { wibDayStart } from './ai-tasks.js';

export const WHAPI_URL = 'https://gate.whapi.cloud';
export const AVATAR_PREFIX = 'crm-avatars/';
export const AVATAR_MAX_BYTES = 1048576;
export const AVATAR_MIME = ['image/jpeg','image/png','image/webp'];
export const AVATAR_PER_RUN = 3;
export const AVATAR_DAILY_DEFAULT = 30;
export const AVATAR_COOLDOWN_MS = 5 * 60e3;
const ACTIVE_DAYS = 30;
const RECHECK_DAYS = { ok:7, none:14 };
const RETRY_DAYS = 1;
const AUTH_PAUSE_MS = 3600e3;
const TIMEOUT_MS = 10000;
const PHONE = /^62[0-9]{8,13}$/;
const AVATAR_ROW = 'phone_norm,status,version,mime_type,byte_size,error,checked_at';

export const whapiReady = (env) => String(env?.CRM_WHAPI_TOKEN || '').trim().length >= 16;
export const avatarKey = (phone) => `${AVATAR_PREFIX}${phone}`;

export function avatarDailyLimit(env) {
  const raw = String(env?.CRM_WHAPI_DAILY_LIMIT ?? '').trim();
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 0 && n <= 2000 ? n : AVATAR_DAILY_DEFAULT;
}

// Sudah waktunya dicek lagi? Belum pernah dicek = ya.
export function avatarDue(row, now = Date.now()) {
  if (!row) return true;
  const days = row.error ? RETRY_DAYS : (RECHECK_DAYS[row.status] ?? RETRY_DAYS);
  const at = Date.parse(row.checked_at);
  return !Number.isFinite(at) || now - at >= days * 864e5;
}

// Jenis gambar dari isi berkas, bukan dari Content-Type server asal.
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b.length > 12 && ascii(0,4) === 'RIFF' && ascii(8,12) === 'WEBP') return 'image/webp';
  return null;
}

async function download(url, fetchImpl) {
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const res = await fetchImpl(u.href, { signal:AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok || Number(res.headers.get('Content-Length')) > AVATAR_MAX_BYTES) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > AVATAR_MAX_BYTES) return null;
  const mime = sniffImage(bytes);
  return mime ? { bytes, mime } : null;
}

// Satu nomor → { status:'ok', bytes, mime } | { status:'none' } | { status:'error', error, stop }.
// `stop` = jangan lanjut ke nomor berikutnya di putaran ini (masalahnya di Whapi, bukan nomornya).
export async function fetchWhapiAvatar(env, phone, { fetchImpl = fetch } = {}) {
  if (!PHONE.test(phone || '')) return { status:'error', error:'phone', stop:false };
  let res;
  try {
    res = await fetchImpl(`${WHAPI_URL}/contacts/${phone}/profile`, {
      headers:{ Authorization:`Bearer ${String(env.CRM_WHAPI_TOKEN).trim()}`, Accept:'application/json' },
      signal:AbortSignal.timeout(TIMEOUT_MS) });
  } catch { return { status:'error', error:'network', stop:true }; }
  if (res.status === 404) return { status:'none' };
  if (res.status === 401 || res.status === 403) return { status:'error', error:'auth', stop:true };
  if (res.status === 402) return { status:'error', error:'limit', stop:true };
  if (res.status === 429) return { status:'error', error:'rate', stop:true };
  if (!res.ok) return { status:'error', error:`http_${res.status}`, stop:res.status >= 500 };
  let profile; try { profile = await res.json(); } catch { return { status:'error', error:'json', stop:false }; }
  const urls = [profile?.icon_full, profile?.icon].filter(v => typeof v === 'string' && v);
  if (!urls.length) return { status:'none' };
  for (const url of urls) {
    try { const image = await download(url, fetchImpl); if (image) return { status:'ok', ...image }; } catch { /* coba URL berikutnya */ }
  }
  return { status:'error', error:'image', stop:false };
}

const hex = (buffer) => [...new Uint8Array(buffer)].map(x => x.toString(16).padStart(2,'0')).join('');

// Satu putaran (latar belakang GET /crm/avatars). Tidak pernah membuat request pengguna menunggu.
export async function runCrmAvatars({ sbFetch, env, now = new Date(), fetchImpl = fetch, perRun = AVATAR_PER_RUN }) {
  if (!whapiReady(env) || !env?.CRM_PRIVATE_BUCKET || typeof sbFetch !== 'function') return { skipped:'not_ready' };
  const limit = avatarDailyLimit(env);
  if (!limit) return { skipped:'daily_limit' };
  const read = async (path) => {
    const res = await sbFetch(env, path);
    if (!res.ok) throw new Error(`crm_avatars: ${res.status}`);
    return Array.isArray(res.data) ? res.data : [];
  };
  const nowMs = now.getTime(), stamp = now.toISOString();
  let today;
  try {
    today = await read(`/crm_avatars?checked_at=gte.${encodeURIComponent(wibDayStart(now))}&select=error,checked_at&order=checked_at.desc&limit=${limit + 1}`);
  } catch { return { skipped:'table_missing' }; } // migrasi crm_avatars belum diterapkan
  const last = today[0];
  if (last?.error === 'limit') return { skipped:'whapi_limit' };
  if (last?.error === 'auth' && nowMs - Date.parse(last.checked_at) < AUTH_PAUSE_MS) return { skipped:'whapi_auth' };
  if (last && nowMs - Date.parse(last.checked_at) < AVATAR_COOLDOWN_MS) return { skipped:'cooldown' };
  const room = Math.min(perRun, limit - today.length);
  if (room <= 0) return { skipped:'daily_limit' };

  const since = new Date(nowMs - ACTIVE_DAYS * 864e5).toISOString();
  const chats = await read(`/crm_conversations?select=phone_norm&last_message_at=gte.${encodeURIComponent(since)}&order=last_message_at.desc&limit=200`);
  const phones = [...new Set(chats.map(c => c.phone_norm).filter(p => PHONE.test(p || '')))];
  if (!phones.length) return { checked:0 };
  const known = new Map((await read(`/crm_avatars?phone_norm=in.(${phones.join(',')})&select=${AVATAR_ROW}`)).map(r => [r.phone_norm, r]));
  const due = phones.filter(p => avatarDue(known.get(p), nowMs)).slice(0, room);

  const result = { checked:0, ok:0, none:0, error:0 };
  for (const phone of due) {
    const prev = known.get(phone);
    let got = await fetchWhapiAvatar(env, phone, { fetchImpl });
    let row;
    try {
      if (got.status === 'ok') {
        const version = hex(await crypto.subtle.digest('SHA-256', got.bytes)).slice(0,16);
        const changed = prev?.status !== 'ok' || prev.version !== version;
        if (changed) await env.CRM_PRIVATE_BUCKET.put(avatarKey(phone), got.bytes, { httpMetadata:{ contentType:got.mime } });
        row = { status:'ok', version, mime_type:got.mime, byte_size:got.bytes.length, error:null, ...(changed ? { updated_at:stamp } : {}) };
      } else if (got.status === 'none') {
        if (prev?.status === 'ok') await env.CRM_PRIVATE_BUCKET.delete(avatarKey(phone));
        row = { status:'none', version:null, mime_type:null, byte_size:null, error:null, ...(prev?.status !== 'none' ? { updated_at:stamp } : {}) };
      }
    } catch { got = { status:'error', error:'storage', stop:true }; }
    if (got.status === 'error') row = prev && prev.status !== 'error'
      ? { status:prev.status, version:prev.version ?? null, mime_type:prev.mime_type ?? null, byte_size:prev.byte_size ?? null, error:got.error }
      : { status:'error', version:null, mime_type:null, byte_size:null, error:got.error };
    const saved = await sbFetch(env, '/crm_avatars?on_conflict=phone_norm', { method:'POST',
      headers:{ Prefer:'resolution=merge-duplicates,return=minimal' }, body:JSON.stringify({ phone_norm:phone, ...row, checked_at:stamp }) });
    if (!saved.ok) throw new Error(`crm_avatars upsert: ${saved.status}`);
    result.checked += 1; result[got.status] += 1;
    if (got.status === 'error' && got.stop) {
      if (got.error === 'auth' || got.error === 'limit')
        await sbFetch(env, '/crm_audit', { method:'POST', headers:{ Prefer:'return=minimal' },
          body:JSON.stringify({ actor_id:null, action:'whapi_avatar_paused', entity_type:'whapi', entity_id:null, details:{ error:got.error } }) }).catch(() => {});
      result.stopped = got.error;
      break;
    }
  }
  return result;
}
