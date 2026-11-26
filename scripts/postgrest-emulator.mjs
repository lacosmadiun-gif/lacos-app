// Emulator PostgREST minimal di memori — dipakai generator fixture ERP
// (scripts/gen-erp-fixtures.mjs) dan tes Worker (worker/tests/*). Cukup untuk
// jalur yang Worker pakai:
//
//   select dengan sematan (termasuk `rel!inner(...)` dan `rel!hint(...)`),
//   filter eq/neq/gt/gte/lt/lte/like/ilike/in/is + `not.`, `or=(...)`,
//   filter sematan `rel.kolom=...`, order (asc/desc/nullslast), limit/offset,
//   `Prefer: count=exact` → header content-range, dan POST/PATCH/DELETE.
//   POST `?on_conflict=kolom` + `Prefer: resolution=merge-duplicates|ignore-duplicates` = upsert
//   (tanpa resolution = insert biasa, seperti sebelumnya). Kolom JSON `kolom->>kunci` di select
//   (boleh beralias `a:kolom->>kunci`) dan di filter.
//
// `maxRows` meniru max_rows PostgREST (Supabase: 1000): hasil top-level dipotong
// DIAM-DIAM berapa pun `limit` yang diminta — persis kegagalan yang membuat
// laporan keuangan kehilangan jurnal ke-1001 dan seterusnya (Okt 2026).
//
// TANPA jaringan, TANPA database.

const isNumLike = (v) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v));
function cmp(a, b) {
  if (isNumLike(a) && isNumLike(b)) return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}

function splitTop(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

// `kolom->>kunci` → nilai teks dari kolom JSON (PostgREST: NULL kalau tidak ada).
const jsonPath = (key) => { const i = key.indexOf('->>'); return i < 0 ? null : { col: key.slice(0, i), key: key.slice(i + 3) }; };
const fieldOf = (row, key) => {
  const j = jsonPath(key);
  if (!j) return row[key];
  const v = row[j.col]?.[j.key];
  return v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);
};

function parseSelect(s) {
  return splitTop(s).map(tok => {
    const m = tok.match(/^([^()]+)\((.*)\)$/);
    if (!m) {
      const [alias, col] = tok.includes(':') ? tok.split(':') : [null, tok];
      const j = jsonPath(col);
      return j ? { name: col, out: alias || j.key, json: true } : { name: tok };
    }
    // alias:rel!hint(...) — alias diabaikan kecuali dipakai sebagai nama keluaran
    let head = m[1];
    let alias = null;
    if (head.includes(':')) [alias, head] = head.split(':');
    const [name, hint] = head.split('!');
    return { name, out: alias || name, inner: hint === 'inner', children: parseSelect(m[2]) };
  });
}

export function match(val, opExpr) {
  let neg = false;
  if (opExpr.startsWith('not.')) { neg = true; opExpr = opExpr.slice(4); }
  const dot = opExpr.indexOf('.');
  const op = opExpr.slice(0, dot);
  const arg = decodeURIComponent(opExpr.slice(dot + 1));
  let r;
  if (op === 'is') {
    if (arg === 'null') r = val === null || val === undefined;
    else if (arg === 'true') r = val === true;
    else if (arg === 'false') r = val === false;
    else r = String(val) === arg;
  } else if (val === null || val === undefined) {
    return false; // SQL: perbandingan dengan NULL tidak pernah benar, juga di bawah `not.`
  } else if (op === 'eq') r = String(val) === arg;
  else if (op === 'neq') r = String(val) !== arg;
  else if (op === 'gt') r = cmp(val, arg) > 0;
  else if (op === 'gte') r = cmp(val, arg) >= 0;
  else if (op === 'lt') r = cmp(val, arg) < 0;
  else if (op === 'lte') r = cmp(val, arg) <= 0;
  else if (op === 'like' || op === 'ilike') {
    const re = new RegExp('^' + arg.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$', op === 'ilike' ? 'i' : '');
    r = re.test(String(val));
  } else if (op === 'in') {
    r = splitTop(arg.replace(/^\(|\)$/g, '')).map(x => x.replace(/^"|"$/g, '')).includes(String(val));
  } else throw new Error(`op ${op} tidak didukung emulator`);
  return neg ? !r : r;
}

/** `or=(a.op.v,b.op.v)` → fungsi baris → boolean */
function orFilter(expr) {
  const parts = splitTop(decodeURIComponent(expr).replace(/^\(|\)$/g, ''));
  return (row) => parts.some(p => {
    const dot = p.indexOf('.');
    return match(row[p.slice(0, dot)], p.slice(dot + 1));
  });
}

let seq = 0;
const genId = () => `e0000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

/**
 * @param {object} o
 * @param {Record<string, object[]>} o.tables      tabel → baris (dimutasi oleh tulis)
 * @param {object} [o.relations]  { tabel: { rel: { table, many: true, fk } | { table, many: false, local } } }
 * @param {number} [o.maxRows]    batas baris top-level per request (Supabase: 1000)
 * @param {boolean} [o.readOnly]  tulis = error (generator fixture)
 * @param {object} [o.cascades]   { tabel: [[tabelAnak, kolomFk], ...] } untuk DELETE
 * @param {Function} [o.beforeWrite] ({ method, table, row }) → lempar { code, message } untuk meniru CHECK
 * @param {Function} [o.failOn]   (method, path) → true untuk memaksa respons gagal
 */
export function createPostgrestEmulator({
  tables, relations = {}, maxRows = Infinity, readOnly = false, cascades = {}, beforeWrite, failOn,
} = {}) {
  const DB = tables;
  const calls = [];

  function project(table, row, sel, embFilters, prefix = '') {
    const out = {};
    for (const f of sel) {
      if (f.name === '*') { for (const [k, v] of Object.entries(row)) if (!k.startsWith('_')) out[k] = v; continue; }
      if (f.children) {
        const rel = relations[table]?.[f.name];
        if (!rel) throw new Error(`relasi ${table}.${f.name} tidak dikenal emulator`);
        const path = prefix ? `${prefix}.${f.name}` : f.name;
        if (rel.many) {
          let kids = (DB[rel.table] || []).filter(k => k[rel.fk] === row.id);
          for (const [col, expr] of embFilters.filter(x => x.path === path)) kids = kids.filter(k => match(k[col], expr));
          const proj = kids.map(k => project(rel.table, k, f.children, embFilters, path));
          // !inner pada level yang lebih dalam: buang anak yang sematannya kosong
          out[f.out] = proj.filter(p => p !== INNER_KOSONG);
          if (f.inner && !out[f.out].length) return INNER_KOSONG;
        } else {
          let tgt = (DB[rel.table] || []).find(k => k.id === row[rel.local]) || null;
          if (tgt) for (const [col, expr] of embFilters.filter(x => x.path === path)) if (!match(tgt[col], expr)) tgt = null;
          const proj = tgt ? project(rel.table, tgt, f.children, embFilters, path) : null;
          out[f.out] = proj === INNER_KOSONG ? null : proj;
          if (f.inner && !out[f.out]) return INNER_KOSONG;
        }
        continue;
      }
      if (f.json) { out[f.out] = fieldOf(row, f.name); continue; }
      out[f.name] = row[f.name] ?? null;
    }
    return out;
  }

  function parse(path) {
    const [tpath, qs = ''] = path.split('?');
    const table = tpath.replace(/^\//, '');
    let select = [{ name: '*' }], order = null, limit = Infinity, offset = 0, onConflict = null;
    const filters = [], emb = [], ors = [];
    for (const part of qs ? qs.split('&') : []) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const k = part.slice(0, eq), v = part.slice(eq + 1);
      if (k === 'select') select = parseSelect(decodeURIComponent(v));
      else if (k === 'order') {
        order = v.split(',').map(x => {
          const [c, d, n] = x.split('.');
          return { c, d: d === 'desc' ? -1 : 1, nullsLast: n === 'nullslast' };
        });
      }
      else if (k === 'limit') limit = Number(v);
      else if (k === 'offset') offset = Number(v);
      else if (k === 'or') ors.push(orFilter(v));
      else if (k === 'on_conflict') onConflict = decodeURIComponent(v).split(',');
      else if (jsonPath(k)) filters.push([k, v]);
      else if (k.includes('.')) { const i = k.lastIndexOf('.'); emb.push(Object.assign([k.slice(i + 1), v], { path: k.slice(0, i) })); }
      else filters.push([k, v]);
    }
    return { table, select, order, limit, offset, filters, emb, ors, onConflict };
  }

  const where = (q) => (r) => q.filters.every(([c, expr]) => match(fieldOf(r, c), expr)) && q.ors.every(f => f(r));
  const resp = (status, data, extraHeaders = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    data,
    headers: { get: (n) => extraHeaders[String(n).toLowerCase()] ?? null },
  });

  async function sbFetch(_env, path, opts = {}) {
    const method = (opts.method || 'GET').toUpperCase();
    calls.push({ method, path, body: opts.body });
    if (failOn && failOn(method, path)) return resp(500, { message: 'gagal (disengaja oleh tes)' });
    const q = parse(path);
    if (!DB[q.table]) return resp(404, { message: `tabel ${q.table} tidak ada` });
    const rows = DB[q.table];
    const prefer = String(opts.headers?.Prefer || opts.headers?.prefer || '');
    const minimal = prefer.includes('return=minimal');

    if (method === 'GET') {
      let hasil = rows.filter(where(q));
      if (q.order) {
        hasil = hasil.slice().sort((a, b) => {
          for (const { c, d, nullsLast } of q.order) {
            const x = a[c], y = b[c];
            if (x == null || y == null) {
              if (x == null && y == null) continue;
              // PostgREST: asc → NULL terakhir, desc → NULL pertama, kecuali nullslast
              const nullDulu = d === -1 && !nullsLast;
              return (x == null ? 1 : -1) * (nullDulu ? -1 : 1);
            }
            const r = cmp(x, y);
            if (r) return r * d;
          }
          return 0;
        });
      }
      const embFilters = q.emb.map(e => Object.assign([e[0], e[1]], { path: e.path }));
      const proj = hasil.map(r => project(q.table, r, q.select, embFilters)).filter(p => p !== INNER_KOSONG);
      const total = proj.length;
      const halaman = proj.slice(q.offset, q.offset + Math.min(q.limit, maxRows));
      const headers = {};
      if (prefer.includes('count=exact')) {
        headers['content-range'] = halaman.length
          ? `${q.offset}-${q.offset + halaman.length - 1}/${total}`
          : `*/${total}`;
      }
      return resp(200, JSON.parse(JSON.stringify(halaman)), headers);
    }

    if (readOnly) throw new Error(`emulator read-only, tulis ditolak: ${method} ${path}`);

    try {
      if (method === 'POST') {
        const body = JSON.parse(opts.body || '[]');
        const masuk = Array.isArray(body) ? body : [body];
        const resolution = /resolution=(merge|ignore)-duplicates/.exec(prefer)?.[1];
        if (q.onConflict && resolution) {
          // Upsert: baris yang kunci konfliknya sudah ada digabung (merge) atau dilewati (ignore).
          const sama = (a, b) => q.onConflict.every(c => a[c] !== null && a[c] !== undefined && String(a[c]) === String(b[c]));
          const hasil = [];
          for (const r of masuk) {
            const lama = rows.find(x => sama(x, r));
            if (lama && resolution === 'ignore') continue;
            if (lama) { beforeWrite?.({ method, table: q.table, row: { ...lama, ...r } }); Object.assign(lama, r); hasil.push(lama); continue; }
            const row = { id: genId(), created_at: new Date().toISOString(), ...r };
            beforeWrite?.({ method, table: q.table, row });
            rows.push(row); hasil.push(row);
          }
          return resp(201, minimal ? null : JSON.parse(JSON.stringify(hasil)));
        }
        const baru = masuk.map(r => ({ id: genId(), created_at: new Date().toISOString(), ...r }));
        for (const row of baru) beforeWrite?.({ method, table: q.table, row });
        rows.push(...baru);
        return resp(201, minimal ? null : JSON.parse(JSON.stringify(baru)));
      }
      if (method === 'PATCH') {
        const patch = JSON.parse(opts.body || '{}');
        const kena = rows.filter(where(q));
        for (const row of kena) beforeWrite?.({ method, table: q.table, row: { ...row, ...patch } });
        for (const row of kena) Object.assign(row, patch);
        return resp(200, minimal ? null : JSON.parse(JSON.stringify(kena)));
      }
      if (method === 'DELETE') {
        const kena = rows.filter(where(q));
        if (!q.filters.length && !q.ors.length) return resp(400, { message: 'DELETE tanpa filter ditolak (pg-safeupdate)' });
        for (const row of kena) {
          rows.splice(rows.indexOf(row), 1);
          // ON DELETE CASCADE — dimutasi di tempat supaya referensi luar ke array tetap valid
          for (const [anak, fk] of cascades[q.table] || []) {
            const arr = DB[anak] || [];
            for (let i = arr.length - 1; i >= 0; i--) if (arr[i][fk] === row.id) arr.splice(i, 1);
          }
        }
        return resp(200, minimal ? null : JSON.parse(JSON.stringify(kena)));
      }
    } catch (e) {
      return resp(400, { code: e?.code || 'P0001', message: e?.message || String(e) });
    }
    return resp(405, { message: `method ${method} tidak didukung` });
  }

  return { sbFetch, calls, DB };
}

const INNER_KOSONG = Symbol('inner-kosong');
