// Penjaga input di depan router (audit 26 Nov 2026).
//
// Worker merangkai id dan filter dari path, query string, dan body JSON langsung ke URL PostgREST
// (±750 tempat, mis. `/staff_tasks?status=eq.${status}`), lalu memanggilnya dengan kunci
// service_role. Beberapa karakter mengubah arti URL itu:
//   &      memulai parameter baru — `select=…,app_users(employee_profiles(*))` membaca tabel lain
//          lewat relasi (gaji, KTP, rekening, uang order) dari rute yang hanya butuh login;
//   #      memotong sisa URL, termasuk filter penjaga sesudahnya (mis. public_enabled=eq.true);
//   ( ) , *  struktur or=()/in.()/select dan pola like.
// Menambal 750 tempat satu per satu mudah terlewat; penjaga ini menolaknya sekali, untuk semua rute,
// sebelum handler mana pun berjalan (400). Tujuan yang memang menerima teks bebas (`search`, `q`)
// meng-encode nilainya sendiri.

const UNSAFE = /[&#(),*\u0000-\u001f\u007f]/;
const AMP_HASH = /[&#\u0000-\u001f\u007f]/;
const CONTROL = /[\u0000-\u001f\u007f]/;
// Path di-encode browser; yang tersisa literal hanya karakter ini. `%xx` aman: PostgREST membacanya
// sebagai bagian nilai, bukan pemisah (dan tidak ada handler yang men-decode path).
const PATH_OK = /^[A-Za-z0-9/_.~%:@+-]*$/;

// Teks bebas: tujuannya meng-encode (orders: encodeURIComponent; CRM: disaring di JS / body RPC).
const FREE_TEXT = new Set(['search', 'q']);
// Boleh koma/kurung (daftar Trello, kursor R2, label jaringan), tetap tanpa & dan #.
const LOOSE = new Set(['filter', 'with', 'cursor', 'url', 'jaringan', 'folder']);

// Body JSON: kunci yang nilainya dirangkai ke URL sebagai id, tanggal, atau kode akun.
// Nilai sah di kunci ini tidak pernah berisi & # ( ) , * (uuid, YYYY-MM-DD, ISO waktu, 1-1101).
const BODY_KEY = /^(id|ids|[a-z0-9_]+_ids?|tanggal|date|[a-z0-9_]+_date|start|end|from|to|period_start|period_end|jatuh_tempo|as_of|kode|coa_kode)$/;
const BODY_MAX_BYTES = 256 * 1024;   // lebih besar (impor XLS): handler memvalidasi sendiri
const BODY_MAX_DEPTH = 6;

// Pengirimnya Meta/Kirimi/Dualhook dengan format sendiri; masing-masing memvalidasi secret & bentuknya.
const EXEMPT = ['/crm/webhook/', '/crm/kirimi-webhook/', '/crm/kirimi-waba-webhook/'];

export function unsafePath(pathname) {
  return !PATH_OK.test(pathname);
}

/** → nama parameter pertama yang tidak aman, atau null. */
export function unsafeQuery(searchParams, { loose = false } = {}) {
  for (const [key, value] of searchParams) {
    if (FREE_TEXT.has(key) ? CONTROL.test(value) : (loose || LOOSE.has(key)) ? AMP_HASH.test(value) : UNSAFE.test(value)) return key;
  }
  return null;
}

/** → jalur kunci pertama yang tidak aman (mis. "items.0.material_id"), atau null. */
export function unsafeBody(value, path = '', depth = 0, key = '') {
  if (depth > BODY_MAX_DEPTH || value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = unsafeBody(value[i], `${path}.${i}`, depth + 1, key);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const hit = unsafeBody(v, path ? `${path}.${k}` : k, depth + 1, k);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'string' && BODY_KEY.test(key) && UNSAFE.test(value)) return path;
  return null;
}

/** null = aman; selain itu pesan untuk 400. Tidak memakan body request asli. */
export async function guardRequest(request, url) {
  const path = url.pathname;
  if (EXEMPT.some(p => path.startsWith(p))) return null;
  if (unsafePath(path)) return 'Alamat tidak valid';
  // Mesin absensi ADMS mengirim versi firmware dll. — cukup tanpa & dan #.
  const badParam = unsafeQuery(url.searchParams, { loose: path.startsWith('/iclock/') });
  if (badParam) return `Parameter ${badParam} tidak valid`;
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return null;
  if (!/^application\/json/i.test(request.headers.get('Content-Type') || '')) return null;
  const size = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(size) && size > BODY_MAX_BYTES) return null;
  let body;
  try {
    const text = await request.clone().text();
    if (text.length > BODY_MAX_BYTES || !text.trim()) return null;
    body = JSON.parse(text);
  } catch {
    return null;   // JSON rusak: handler yang menjawab, seperti sebelumnya
  }
  const badKey = unsafeBody(body);
  return badKey ? `Isian ${badKey} tidak valid` : null;
}
