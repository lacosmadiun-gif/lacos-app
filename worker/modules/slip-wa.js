// Kirim slip gaji ke WhatsApp karyawan (pemilik 26 Nov 2026).
//
// Jalur: nomor kantor lewat Dualhook (Meta Cloud API) sebagai pesan TEMPLATE — satu-satunya
// pesan yang boleh dikirim di luar jendela 24 jam. Template-nya dibuat sekali oleh pemilik di
// WhatsApp Manager (lihat docs/SLIP_GAJI_WA.md):
//   nama  HR_SLIP_WA_TEMPLATE (bawaan 'slip_gaji'), bahasa HR_SLIP_WA_LANG (bawaan 'id'),
//   header DOKUMEN, isi dengan dua variabel: {{1}} = nama karyawan, {{2}} = periode gaji.
// Nominal gaji TIDAK ada di isi pesan — hanya di PDF.
//
// Alur per slip:
//   1. baris payroll_slip_sends 'queued' (indeks unik per item = kunci anti-klik-ganda)
//   2. PDF (slip-gaji.js) → CRM_PRIVATE_BUCKET hr-slip/<payroll>/<kirim>.pdf
//   3. Meta mengunduh PDF lewat GET /hr/slip-media/<kirim>?exp&sig (HMAC APP_SECRET, 1 jam)
//   4. jawaban Meta → 'sent' + wamid / 'failed' (pasti ditolak) / 'uncertain' (belum pasti)
//   5. webhook status → delivered / read / failed (slip-wa-status.js)
// Slip TIDAK masuk crm_messages: Inbox CRM dibaca CS & Desainer, slip berisi gaji.

import { dualhookReady, sendDualhookTemplate } from './crm/dualhook.js';
import { slipPdf, slipFilename, slipPeriode } from './slip-gaji.js';
import { asArray, isUuid, logHrAudit, sbErrorMessage } from './hr-common.js';

export const SLIP_LINK_SECONDS = 3600;
const MAKS_PER_KIRIM = 50;
const TERKIRIM = ['sent', 'delivered', 'read'];

/** Template & kesiapan kanal. ready=false → tombol kirim mati dengan alasan. */
export function slipWaConfig(env) {
  const template = String(env?.HR_SLIP_WA_TEMPLATE || 'slip_gaji').trim();
  const language = String(env?.HR_SLIP_WA_LANG || 'id').trim();
  let reason = null;
  if (!dualhookReady(env)) reason = 'WhatsApp kantor (Dualhook) belum tersambung ke ERP';
  else if (!env?.CRM_PRIVATE_BUCKET) reason = 'Penyimpanan privat untuk PDF slip belum dikonfigurasi';
  return { ready: !reason, reason, template, language };
}

// ── Link PDF bertanda tangan (diunduh Meta) ─────────────────────────────────
const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
const linkKey = (env) => crypto.subtle.importKey('raw', enc.encode(String(env.APP_SECRET || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
// Awalan berbeda dengan link lampiran CRM (crm-media-link:v1) — tanda tangan satu tidak berlaku di yang lain.
const linkMessage = (id, exp) => enc.encode(`hr-slip-link:v1:${String(id).toLowerCase()}:${exp}`);

export async function slipMediaUrl(env, origin, sendId, nowMs = Date.now()) {
  const exp = Math.floor(nowMs / 1000) + SLIP_LINK_SECONDS;
  const sig = hex(await crypto.subtle.sign('HMAC', await linkKey(env), linkMessage(sendId, exp)));
  return `${origin}/hr/slip-media/${sendId}?exp=${exp}&sig=${sig}`;
}

export async function slipLinkValid(env, sendId, exp, sig, nowMs = Date.now()) {
  if (!env?.APP_SECRET || !/^\d{9,12}$/.test(String(exp || '')) || !/^[0-9a-f]{64}$/.test(String(sig || ''))) return false;
  const now = Math.floor(nowMs / 1000);
  const e = Number(exp);
  if (e < now || e > now + SLIP_LINK_SECONDS + 60) return false;
  const expected = hex(await crypto.subtle.sign('HMAC', await linkKey(env), linkMessage(sendId, exp)));
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

// GET /hr/slip-media/:id?exp&sig — publik (dipanggil Meta), tanpa cookie/CORS. Semua kegagalan
// = 404 polos, tidak membedakan "kedaluwarsa" dari "tidak ada".
export async function handleSlipMediaLink(request, env, sbFetch, nowMs = Date.now()) {
  const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
  const url = new URL(request.url);
  const id = url.pathname.slice('/hr/slip-media/'.length);
  if (!isUuid(id) || !env?.CRM_PRIVATE_BUCKET || typeof sbFetch !== 'function') return notFound();
  if (!(await slipLinkValid(env, id, url.searchParams.get('exp'), url.searchParams.get('sig'), nowMs))) return notFound();
  const found = await sbFetch(env, `/payroll_slip_sends?id=eq.${id}&select=object_key,nama,payroll_id&limit=1`).catch(() => null);
  const row = found?.ok ? asArray(found.data)[0] : null;
  if (!row?.object_key) return notFound();
  const object = await env.CRM_PRIVATE_BUCKET.get(row.object_key);
  if (!object) return notFound();
  const filename = String(object.customMetadata?.filename || 'Slip Gaji.pdf');
  const asciiName = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return new Response(request.method === 'HEAD' ? null : object.body, { headers: {
    'Content-Type': 'application/pdf',
    ...(object.size ? { 'Content-Length': String(object.size) } : {}),
    'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' } });
}

// ── Pesan kesalahan Meta → bahasa pemilik ───────────────────────────────────
export function slipErrorText(reason, cfg) {
  const r = String(reason || '');
  if (/kode 132001\b/.test(r)) return `Template "${cfg.template}" (bahasa ${cfg.language}) belum ada atau belum disetujui Meta`;
  if (/kode 1320(00|12|18)\b/.test(r)) return `Isi template "${cfg.template}" tidak cocok — harus header Dokumen + 2 variabel isi ({{1}} nama, {{2}} periode)`;
  if (/kode 132015\b/.test(r)) return `Template "${cfg.template}" sedang dijeda Meta (kualitas rendah)`;
  if (/kode 132016\b/.test(r)) return `Template "${cfg.template}" dinonaktifkan Meta`;
  if (/kode 131026\b/.test(r)) return 'Nomor ini tidak bisa menerima pesan (bukan akun WhatsApp?)';
  if (/kode 131049\b/.test(r)) return 'Ditahan Meta untuk menjaga kualitas — coba lagi nanti';
  if (/kode 131056\b/.test(r)) return 'Terlalu banyak pesan ke nomor ini — coba lagi nanti';
  return r || 'Ditolak WhatsApp';
}

/** Riwayat terakhir per item, terbaru dulu */
function lastByItem(sends) {
  const map = new Map();
  for (const s of [...sends].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) {
    if (s.payroll_item_id && !map.has(s.payroll_item_id)) map.set(s.payroll_item_id, s);
  }
  return map;
}

async function loadContext(env, sbFetch, payrollId) {
  const [itemRes, sendRes] = await Promise.all([
    sbFetch(env, `/payroll_items?payroll_id=eq.${payrollId}&select=*&order=nama.asc,id.asc`),
    sbFetch(env, `/payroll_slip_sends?payroll_id=eq.${payrollId}&select=id,payroll_item_id,status,error,error_code,phone,created_at,updated_at&order=created_at.desc`),
  ]);
  if (!itemRes.ok) throw Object.assign(new Error('Gagal memuat slip payroll — coba lagi'), { status: 503 });
  if (!sendRes.ok) throw Object.assign(new Error('Riwayat kirim slip belum tersedia — migrasi slip_gaji_wa belum diterapkan?'), { status: 503 });
  const items = asArray(itemRes.data);
  const empIds = [...new Set(items.map(i => i.employee_id).filter(isUuid))];
  let employees = [];
  if (empIds.length) {
    const empRes = await sbFetch(env, `/employee_profiles?id=in.(${empIds.join(',')})&select=id,nama,nik,bank_name,bank_account,whatsapp`);
    if (!empRes.ok) throw Object.assign(new Error('Gagal memuat nomor WhatsApp karyawan — coba lagi'), { status: 503 });
    employees = asArray(empRes.data);
  }
  return { items, employees: new Map(employees.map(e => [e.id, e])), sends: asArray(sendRes.data) };
}

const itemView = (it, emp, last) => ({
  item_id: it.id,
  employee_id: it.employee_id || null,
  nama: it.nama || emp?.nama || 'Karyawan',
  net_salary: Number(it.net_salary) || 0,
  whatsapp: emp?.whatsapp || null,
  last: last ? { id: last.id, status: last.status, at: last.updated_at || last.created_at, error: last.error || null, phone: last.phone } : null,
});

/** GET /hr/payroll/:id/slip-wa — daftar slip + nomor + kiriman terakhir */
export async function slipWaList({ env, sbFetch, payroll }) {
  const cfg = slipWaConfig(env);
  const { items, employees, sends } = await loadContext(env, sbFetch, payroll.id);
  const last = lastByItem(sends);
  return {
    ready: cfg.ready, reason: cfg.reason, template: cfg.template, language: cfg.language,
    items: items.map(it => itemView(it, employees.get(it.employee_id), last.get(it.id))),
  };
}

/**
 * POST /hr/payroll/:id/slip-wa {item_ids, ulang?} — kirim slip terpilih satu per satu.
 * ulang=false: slip yang sudah terkirim (sent/delivered/read) dilewati.
 * @returns {Promise<{results: object[], terkirim: number, gagal: number, dilewati: number}>}
 */
export async function sendSlips({ env, sbFetch, payroll, itemIds, ulang = false, actor = null, origin, nowMs = Date.now(), fetchImpl = fetch, generatedAt = new Date(nowMs) }) {
  const cfg = slipWaConfig(env);
  if (!cfg.ready) throw Object.assign(new Error(cfg.reason), { status: 503 });
  if (!['finalized', 'paid'].includes(payroll.status)) throw Object.assign(new Error('Slip baru bisa dikirim sesudah payroll difinalisasi'), { status: 422 });
  if (payroll.stale_since) throw Object.assign(new Error('Ada perubahan sesudah finalisasi — hitung ulang payroll dulu supaya slip yang dikirim benar'), { status: 409 });
  if (!Array.isArray(itemIds) || !itemIds.length) throw Object.assign(new Error('Pilih minimal satu slip'), { status: 400 });
  if (itemIds.length > MAKS_PER_KIRIM) throw Object.assign(new Error(`Maksimal ${MAKS_PER_KIRIM} slip sekali kirim`), { status: 400 });
  if (itemIds.some(id => !isUuid(id)) || new Set(itemIds).size !== itemIds.length) throw Object.assign(new Error('Daftar slip tidak valid'), { status: 400 });

  const { items, employees, sends } = await loadContext(env, sbFetch, payroll.id);
  const byId = new Map(items.map(i => [i.id, i]));
  if (itemIds.some(id => !byId.has(id))) throw Object.assign(new Error('Sebagian slip bukan milik payroll ini — muat ulang halaman'), { status: 409 });
  const last = lastByItem(sends);
  const periode = slipPeriode(payroll);
  const results = [];

  for (const id of itemIds) {
    const it = byId.get(id);
    const emp = employees.get(it.employee_id) || null;
    const nama = it.nama || emp?.nama || 'Karyawan';
    const base = { item_id: id, nama };
    const phone = emp?.whatsapp || null;
    if (!phone) { results.push({ ...base, status: 'no_number', error: 'Nomor WhatsApp belum diisi di profil HR' }); continue; }
    const prev = last.get(id);
    if (!ulang && prev && TERKIRIM.includes(prev.status)) { results.push({ ...base, status: 'already_sent', error: null }); continue; }

    // 1. Kunci: satu slip hanya boleh sedang dikirim sekali (indeks unik status='queued').
    const ins = await sbFetch(env, '/payroll_slip_sends', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ payroll_id: payroll.id, payroll_item_id: id, employee_id: emp?.id || null, nama, phone,
        status: 'queued', net_salary: Number(it.net_salary) || 0, sent_by: actor }),
    });
    const row = ins.ok ? asArray(ins.data)[0] : null;
    if (!row) {
      const busy = ins.status === 409 || /duplicate|23505|queued_uniq/i.test(sbErrorMessage(ins, ''));
      results.push({ ...base, status: busy ? 'busy' : 'failed', error: busy ? 'Slip ini sedang dikirim dari tab/perangkat lain' : 'Gagal mencatat pengiriman' });
      continue;
    }
    const finish = (patch) => sbFetch(env, `/payroll_slip_sends?id=eq.${row.id}&status=eq.queued`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
    }).catch(() => null);

    // 2. PDF → bucket privat
    const filename = slipFilename(it, payroll);
    const key = `hr-slip/${payroll.id}/${row.id}.pdf`;
    try {
      const bytes = slipPdf({ item: it, payroll, employee: emp, generatedAt });
      await env.CRM_PRIVATE_BUCKET.put(key, bytes, { httpMetadata: { contentType: 'application/pdf' }, customMetadata: { filename } });
    } catch {
      await finish({ status: 'failed', error: 'Gagal menyimpan PDF slip' });
      results.push({ ...base, status: 'failed', error: 'Gagal menyimpan PDF slip' });
      continue;
    }
    await sbFetch(env, `/payroll_slip_sends?id=eq.${row.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ object_key: key }) }).catch(() => null);

    // 3–4. Template Meta: header dokumen (diunduh Meta lewat link bertanda tangan) + nama & periode
    try {
      const url = await slipMediaUrl(env, origin, row.id, nowMs);
      const res = await sendDualhookTemplate(env, phone, {
        name: cfg.template, language: cfg.language, document: { url, filename }, bodyParams: [nama, periode],
      }, { fetchImpl });
      await finish({ status: 'sent', wamid: res.wamid, error: null });
      results.push({ ...base, status: 'sent', error: null });
    } catch (e) {
      const reason = e?.reason || String(e?.message || '');
      const code = (reason.match(/kode (\d+)/) || [])[1] || null;
      const error = slipErrorText(reason, cfg).slice(0, 200);
      const status = e?.uncertain ? 'uncertain' : 'failed';
      await finish({ status, error, error_code: code });
      results.push({ ...base, status, error: status === 'uncertain' ? `Hasil kirim belum pasti (${error}) — cek WA Business kantor sebelum kirim ulang` : error });
    }
  }

  const count = (s) => results.filter(r => r.status === s).length;
  await logHrAudit(sbFetch, env, {
    entity: 'payroll', entityId: payroll.id, action: 'slip_wa', actorId: actor,
    after: {
      template: cfg.template, ulang: Boolean(ulang),
      terkirim: results.filter(r => r.status === 'sent').map(r => r.nama),
      gagal: results.filter(r => ['failed', 'uncertain', 'busy'].includes(r.status)).map(r => `${r.nama}: ${r.error}`),
      tanpa_nomor: results.filter(r => r.status === 'no_number').map(r => r.nama),
    },
    note: `Kirim slip gaji ke WhatsApp — ${count('sent')} terkirim`,
  }).catch(() => {});

  return {
    results,
    terkirim: count('sent'),
    gagal: count('failed') + count('uncertain') + count('busy'),
    dilewati: count('no_number') + count('already_sent'),
  };
}
