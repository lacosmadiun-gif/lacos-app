// Template WhatsApp yang disetujui Meta — dikirim dari Inbox untuk chat yang sudah lewat jendela
// 24 jam (di luar jendela, Meta hanya menerima template). Nomor kantor = WABA Coexistence lewat
// Dualhook (dualhook.js); template dibuat & diajukan di dashboard Dualhook atau WhatsApp Manager,
// lalu disinkron ke crm_templates lewat Runtime API:
//   GET  /v25.0/<WABA_ID>/message_templates   (daftar, maks 100 per halaman, kursor `after`)
//   POST /v25.0/<PHONE_NUMBER_ID>/messages    (type:'template')
// Status template berikutnya datang lewat webhook (dualhook.js templateEvent).
//
// Saklar Secret CRM_TEMPLATES_ENABLED: 'test' = hanya ke nomor uji tim (CRM_KIRIMI_TEST_RECIPIENT),
// 'true' = semua chat. Selain itu mati. Tiap template terkirim DITAGIH Meta.
import { DUALHOOK_API, dualhookReady, dualhookKey, templateStatus, templateCategory } from './dualhook.js';
import { kirimiTestNumbers } from './kirimi-pilot.js';

const PHONE = /^62\d{8,13}$/;
// Perkiraan tarif Meta untuk penerima Indonesia per pesan template TERKIRIM (belum PPN 11%),
// berlaku Juli 2026 menurut daftar tarif yang dipublikasikan mitra Meta (Qontak, Gupshup).
// Bukan tagihan resmi — tagihan ada di Meta Business Suite. Diganti di satu tempat ini.
export const TEMPLATE_COST = Object.freeze({ currency:'IDR', marketing:586, utility:357, as_of:'2026-07',
  note:'Perkiraan tarif Meta per pesan terkirim, belum PPN. Tagihan resmi di Meta Business Suite.' });

export function templateTestNumbers(env) {
  const office = String(env?.CRM_WHATSAPP_PRODUCTION_NUMBER || '');
  return kirimiTestNumbers(env || {}).filter(n => PHONE.test(n) && n !== office).slice(0, 5);
}
// 'on' | 'test' | null. Butuh kanal Dualhook siap kirim (kunci dh_live_).
export function templateMode(env) {
  if (!dualhookReady(env)) return null;
  const flag = String(env.CRM_TEMPLATES_ENABLED || '').trim().toLowerCase();
  if (flag === 'true') return 'on';
  if (flag === 'test') return templateTestNumbers(env).length ? 'test' : null;
  return null;
}
export const templateAllowedFor = (env, phone) => {
  const mode = templateMode(env);
  return mode === 'on' || (mode === 'test' && templateTestNumbers(env).includes(phone));
};

// ── Struktur template → variabel yang harus diisi ────────────────────────
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const VAR = /\{\{\s*([a-z_][a-z0-9_]*|\d{1,2})\s*\}\}/g;
const HAS_VAR = /\{\{\s*(?:[a-z_][a-z0-9_]*|\d{1,2})\s*\}\}/;
const varsOf = (text) => {
  const names = [];
  for (const m of String(text || '').matchAll(VAR)) if (!names.includes(m[1])) names.push(m[1]);
  return names.every(n => /^\d+$/.test(n)) ? names.sort((a, b) => Number(a) - Number(b)) : names;
};
const fill = (text, values) => String(text || '').replace(VAR, (_, n) => values[n] ?? `{{${n}}}`);
const SIMPLE_BUTTONS = new Set(['QUICK_REPLY', 'PHONE_NUMBER', 'URL', 'VOICE_CALL']);
const MEDIA_HEADERS = { IMAGE:'gambar', VIDEO:'video', DOCUMENT:'dokumen', LOCATION:'lokasi', PRODUCT:'produk' };

// Komponen dari Meta disimpan seperlunya (crm_templates.components), tanpa field lain.
export function cleanComponents(list) {
  return (Array.isArray(list) ? list : []).slice(0, 10).map(c => {
    const out = { type:clean(c?.type, 20).toUpperCase() };
    if (c?.format) out.format = clean(c.format, 20).toUpperCase();
    if (typeof c?.text === 'string') out.text = clean(c.text, 1100);
    if (c?.example && typeof c.example === 'object') {
      const ex = {};
      if (Array.isArray(c.example.header_text)) ex.header_text = c.example.header_text.slice(0, 5).map(x => clean(String(x), 200));
      if (Array.isArray(c.example.body_text?.[0])) ex.body_text = [c.example.body_text[0].slice(0, 30).map(x => clean(String(x), 200))];
      for (const k of ['header_text_named_params', 'body_text_named_params'])
        if (Array.isArray(c.example[k])) ex[k] = c.example[k].slice(0, 30).map(p => ({ param_name:clean(p?.param_name, 60), example:clean(String(p?.example ?? ''), 200) }));
      if (Object.keys(ex).length) out.example = ex;
    }
    if (Array.isArray(c?.buttons)) out.buttons = c.buttons.slice(0, 10).map(b => ({ type:clean(b?.type, 30).toUpperCase(), text:clean(b?.text, 40),
      ...(b?.url ? { url:clean(b.url, 2000) } : {}), ...(b?.phone_number ? { phone_number:clean(b.phone_number, 30) } : {}),
      ...(Array.isArray(b?.example) ? { example:b.example.slice(0, 1).map(x => clean(String(x), 2000)) } : {}) }));
    return out;
  }).filter(c => c.type);
}

// row: baris crm_templates. → { sendable, why, header, body, footer, buttons, params:[{key, label, example, max}] }
export function templateSpec(row) {
  const comps = Array.isArray(row?.components) ? row.components : [];
  const get = (t) => comps.find(c => c.type === t);
  const header = get('HEADER'), bodyC = get('BODY'), footer = get('FOOTER'), buttons = get('BUTTONS')?.buttons || [];
  const params = [];
  let why = null;
  if (row?.category === 'authentication') why = 'Template autentikasi (kode OTP) tidak dikirim dari Inbox';
  else if (!row?.category) why = 'Kategori template belum diketahui; sinkron ulang';
  else if (!bodyC?.text) why = 'Template tanpa isi';
  else if (comps.some(c => !['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(c.type))) why = 'Template karosel/khusus belum didukung CRM';
  else if (header && header.format && header.format !== 'TEXT') why = `Header ${MEDIA_HEADERS[header.format] || header.format.toLowerCase()} belum didukung CRM`;
  const named = (c, kind) => Object.fromEntries((c?.example?.[`${kind}_text_named_params`] || []).map(p => [p.param_name, p.example]));
  if (header?.text) {
    const ex = named(header, 'header');
    varsOf(header.text).forEach((n, i) => params.push({ key:`header.${n}`, label:/^\d+$/.test(n) ? `Judul {{${n}}}` : `Judul: ${n}`,
      example:ex[n] ?? header.example?.header_text?.[i] ?? '', max:60 }));
  }
  if (bodyC?.text) {
    const ex = named(bodyC, 'body');
    varsOf(bodyC.text).forEach((n, i) => params.push({ key:`body.${n}`, label:/^\d+$/.test(n) ? `Isi {{${n}}}` : n,
      example:ex[n] ?? bodyC.example?.body_text?.[0]?.[i] ?? '', max:1024 }));
  }
  buttons.forEach((b, i) => {
    if (!SIMPLE_BUTTONS.has(b.type)) { why ||= `Tombol ${b.type.toLowerCase().replace(/_/g, ' ')} belum didukung CRM`; return; }
    if (b.type === 'URL' && HAS_VAR.test(b.url || '')) {
      const prefix = String(b.url).split('{{')[0], full = b.example?.[0] || '';
      params.push({ key:`button.${i}`, label:`Akhiran link tombol “${b.text}”`, example:full.startsWith(prefix) ? full.slice(prefix.length) : '', max:2000, prefix });
    }
  });
  return { sendable:!why, why, header:header?.format === 'TEXT' || (header && !header.format) ? header.text || '' : '',
    body:bodyC?.text || '', footer:footer?.text || '', buttons:buttons.map(b => b.text).filter(Boolean), params };
}

// Aturan Meta untuk nilai variabel: tanpa baris baru/tab dan tanpa > 4 spasi berturut-turut.
const badParam = (v) => /[\n\r\t]/.test(v) || / {5,}/.test(v);

// values: { 'body.1':'Budi', 'button.0':'INV-001', … } → { message, text } | { error }.
export function buildTemplateMessage(row, values = {}) {
  const spec = templateSpec(row);
  if (!spec.sendable) return { error:spec.why };
  if (!row.wa_name || !row.language) return { error:'Template belum tersinkron dari WhatsApp' };
  const given = values && typeof values === 'object' && !Array.isArray(values) ? values : {};
  const extra = Object.keys(given).filter(k => !spec.params.some(p => p.key === k));
  if (extra.length) return { error:`Variabel tidak dikenal: ${extra.slice(0, 3).join(', ')}` };
  const v = {};
  for (const p of spec.params) {
    const raw = typeof given[p.key] === 'string' ? given[p.key].trim() : '';
    if (!raw) return { error:`${p.label} wajib diisi` };
    if (raw.length > p.max) return { error:`${p.label} maksimal ${p.max} karakter` };
    if (badParam(raw)) return { error:`${p.label} tidak boleh berisi baris baru, tab, atau lebih dari 4 spasi berturut-turut` };
    if (p.key.startsWith('button.') && /\s/.test(raw)) return { error:`${p.label} tidak boleh berisi spasi` };
    v[p.key] = raw;
  }
  const part = (kind) => Object.fromEntries(spec.params.filter(p => p.key.startsWith(`${kind}.`)).map(p => [p.key.slice(kind.length + 1), v[p.key]]));
  const headerText = fill(spec.header, part('header')), bodyText = fill(spec.body, part('body'));
  if (headerText.length > 60) return { error:'Judul template melebihi 60 karakter sesudah diisi' };
  if (bodyText.length > 1024) return { error:'Isi template melebihi 1024 karakter sesudah diisi' };
  const parameters = (kind) => spec.params.filter(p => p.key.startsWith(`${kind}.`)).map(p => {
    const name = p.key.slice(kind.length + 1);
    return { type:'text', ...(/^\d+$/.test(name) ? {} : { parameter_name:name }), text:v[p.key] };
  });
  const components = [];
  if (parameters('header').length) components.push({ type:'header', parameters:parameters('header') });
  if (parameters('body').length) components.push({ type:'body', parameters:parameters('body') });
  for (const p of spec.params.filter(x => x.key.startsWith('button.')))
    components.push({ type:'button', sub_type:'url', index:p.key.slice(7), parameters:[{ type:'text', text:v[p.key] }] });
  const text = [headerText, bodyText, spec.footer].map(s => s.trim()).filter(Boolean).join('\n\n');
  return { message:{ name:row.wa_name, language:{ code:row.language }, ...(components.length ? { components } : {}) }, text, values:v };
}

// ── Sinkron dari WABA ─────────────────────────────────────────────────────
export class TemplateSyncError extends Error {}
const LIST_FIELDS = 'id,name,language,status,category,components,rejected_reason';
const PAGE = 100, MAX_PAGES = 10;

// → { templates, complete }. complete=false: berhenti di MAX_PAGES (1.000 template) — sinkron
// tidak menandai template lain sebagai terhapus.
export async function listWaTemplates(env, { fetchImpl = fetch } = {}) {
  if (!dualhookReady(env)) throw new TemplateSyncError('Kanal WhatsApp belum siap');
  const all = [];
  let after = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ fields:LIST_FIELDS, limit:String(PAGE), ...(after ? { after } : {}) });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let res, data;
    try {
      res = await fetchImpl(`${DUALHOOK_API}/${env.CRM_WABA_ID}/message_templates?${q}`, { signal:controller.signal,
        headers:{ Authorization:`Bearer ${dualhookKey(env)}` } });
      data = await res.json().catch(() => null);
    } catch (e) {
      throw new TemplateSyncError(e?.name === 'AbortError' ? 'Dualhook tidak menjawab dalam 15 detik' : 'Jaringan ke Dualhook gagal');
    } finally { clearTimeout(timer); }
    if (!res.ok || !Array.isArray(data?.data)) {
      const e = data?.error;
      throw new TemplateSyncError(['Daftar template gagal dibaca', clean(e?.message || e?.code || '', 160), `HTTP ${res.status}`].filter(Boolean).join(' · '));
    }
    all.push(...data.data);
    after = typeof data.paging?.cursors?.after === 'string' ? data.paging.cursors.after : null;
    if (data.data.length < PAGE || !after) return { templates:all, complete:true };
  }
  return { templates:all, complete:false };
}

// Template Meta → baris crm_templates. Nama CRM unik (kolom lama `name UNIQUE`): nama Meta,
// ditambah bahasa kalau bukan Indonesia. Bentrok dengan template lokal CRM → akhiran " · WA".
export function templateRows(list, taken = new Set(), nowIso = new Date().toISOString()) {
  const rows = [];
  for (const t of Array.isArray(list) ? list : []) {
    const id = String(t?.id ?? ''), waName = String(t?.name || ''), language = clean(t?.language, 10);
    if (!/^\d{5,30}$/.test(id) || !/^[a-z0-9_]{1,512}$/.test(waName) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) continue;
    const components = cleanComponents(t.components);
    const reason = clean(t.rejected_reason, 200);
    let name = (language === 'id' ? waName : `${waName} (${language})`).slice(0, 120);
    if (taken.has(name)) name = `${name.slice(0, 115)} · WA`;
    rows.push({ provider_template_id:id, wa_name:waName, name, language, category:templateCategory(t.category),
      body:components.find(c => c.type === 'BODY')?.text || '', components, provider_status:templateStatus(t.status),
      provider_reason:reason && reason.toUpperCase() !== 'NONE' ? reason : null, provider_synced_at:nowIso, updated_at:nowIso });
  }
  return rows;
}

// Sinkron penuh: upsert per provider_template_id; template yang hilang dari WABA → 'deleted'
// (baris tidak dihapus — campaign lama bisa merujuknya).
export async function syncWaTemplates(env, api, { list = listWaTemplates } = {}) {
  const { templates:fetched, complete } = await list(env);
  const existing = await api(env, '/crm_templates?select=id,name,provider_template_id,provider_status&order=created_at.asc&limit=1000');
  const taken = new Set(existing.filter(r => !r.provider_template_id).map(r => r.name));
  const rows = templateRows(fetched, taken);
  if (rows.length) await api(env, '/crm_templates?on_conflict=provider_template_id', { method:'POST',
    headers:{ Prefer:'resolution=merge-duplicates,return=minimal' }, body:JSON.stringify(rows) });
  const seen = new Set(rows.map(r => r.provider_template_id));
  const gone = !complete ? [] : existing.filter(r => r.provider_template_id && !seen.has(r.provider_template_id) && r.provider_status !== 'deleted').map(r => r.id);
  if (gone.length) await api(env, `/crm_templates?id=in.(${gone.join(',')})`, { method:'PATCH',
    body:JSON.stringify({ provider_status:'deleted', updated_at:new Date().toISOString() }) });
  return { synced:rows.length, approved:rows.filter(r => r.provider_status === 'approved').length, removed:gone.length };
}
