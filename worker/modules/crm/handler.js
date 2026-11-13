// Worker-only CRM API. Kanal resmi = nomor kantor (WABA Coexistence lewat Kirimi,
// kirimi-waba.js) bila diaktifkan; nomor uji tetap lewat pilot Kirimi QR.
import { disconnectedCrmProvider } from './provider.js';
import { kirimiPilotReady, kirimiTestNumbers, isKirimiTestNumber, kirimiProviderId, sendKirimiMessage, KIRIMI_MAX_TEXT, KIRIMI_SEND_MIME } from './kirimi-pilot.js';
import { wabaReady, sendWabaReply, wabaProviderId, replyRoute, signedMediaUrl, WABA_MAX_TEXT, WABA_MAX_CAPTION, WABA_SEND_MIME,
  WABA_IMAGE_MAX_BYTES } from './kirimi-waba.js';
import { createFileLink, FILE_LINK_DAYS } from './file-links.js';
import { getPpnRate } from '../tax-settings-helper.js';
import { enrichOrdersWithTotals } from '../orders-core-handler.js';
import { normalizeWhatsapp } from '../whatsapp-phone.js';
import { crmPolicy, policyPatch, slaFor, calendarRange, workMinutesBetween, triageState } from './sla.js';
import { canInbox, waitingSince } from './inbound.js';
import { avatarKey, runCrmAvatars, AVATAR_MIME } from './avatars.js';
import { dualhookReady, dualhookInboundReady, sendDualhookReply, sendDualhookTemplate, dualhookProviderId } from './dualhook.js';
import { templateMode, templateAllowedFor, templateTestNumbers, templateSpec, buildTemplateMessage, listWaTemplates, syncWaTemplates,
  TemplateSyncError, TEMPLATE_COST } from './wa-templates.js';
import { replayStored, channelStatus } from './dualhook-webhook.js';
import { sendPushToMany } from '../web-push.js';
import { AI_TASKS, AI_PROMPT_VERSION, AI_MAX_CHARS, AI_MIN_PASTE, AI_USER_HOURLY, chatTranscript, userMessage, catalogReference,
  quickReplyReference, inputHash, shapeResult, wibDayStart, wibMonthStart } from './ai-tasks.js';
export function normalizeCrmPhone(raw) {
  return normalizeWhatsapp(raw);
}

export function mergeCrmContacts(customers = [], leads = [], consents = []) {
  const byPhone = new Map();
  const withoutPhone = [];
  const consentByPhone = new Map(consents.map(c => [c.phone_norm, c.status]));
  for (const [type, rows] of [['customer', customers], ['lead', leads]]) {
    for (const row of rows) {
      const phone = normalizeCrmPhone(type === 'customer' ? row.telepon : row.whatsapp);
      if (!phone) {
        const contact = { contact_key:`${type}-${row.id}`, phone_norm:null, customers:[], leads:[], marketing_consent:'unknown' };
        contact[type === 'customer' ? 'customers' : 'leads'].push(row);
        withoutPhone.push(contact);
        continue;
      }
      if (!byPhone.has(phone)) byPhone.set(phone, { contact_key:phone, phone_norm: phone, customers: [], leads: [], marketing_consent: consentByPhone.get(phone) || 'unknown' });
      byPhone.get(phone)[type === 'customer' ? 'customers' : 'leads'].push(row);
    }
  }
  return [...byPhone.values(),...withoutPhone].map(c => ({
    ...c,
    name: c.customers[0]?.nama || c.leads[0]?.nama || c.phone_norm,
    ambiguous: c.customers.length > 1 || c.leads.length > 1 ||
      (c.customers.length && c.leads.length && c.customers[0].nama.trim().toLowerCase() !== c.leads[0].nama.trim().toLowerCase()),
  })).sort((a,b) => a.name.localeCompare(b.name, 'id'));
}

const OPPORTUNITY_SOURCES = ['whatsapp','instagram','facebook','tiktok','google','website','referral','walk_in','repeat','other'];
const TASK_ENTITIES = {
  crm_opportunity:{ table:'crm_opportunities', fields:'id,title,phone_norm' },
  crm_conversation:{ table:'crm_conversations', fields:'id,phone_norm' },
  crm_lead:{ table:'leads', fields:'id,nama,whatsapp' },
  crm_customer:{ table:'customers', fields:'id,nama,telepon' },
};
// Penawaran = draft order ERP + SPH ERP (satu sumber). CRM hanya menyiapkan
// draft order dari peluang dan mengikuti statusnya.
const MAX_DISCOUNT_PCT = 10;          // kebijakan diskon dari CRM; ERP tetap bisa mengubah order
const SPH_STALE_DAYS = 14;
const ERP_OPEN = ['draft','negotiation'];              // order ERP yang masih "penawaran"
const WON_ACTIONS = ['convert_to_order','deal_confirmed','deal_from_erp'];
const DORMANT_DAYS = 180;             // pelanggan "tidak order > 6 bulan"
const LEAD_STALE_MS = 24 * 3600e3;   // lead "belum dihubungi" dianggap telat
const QUIET_DAYS = 7;                 // peluang tanpa perubahan & follow-up = terbengkalai
const OPPORTUNITY_SELECT = '*,customer:customers(nama),lead:leads(nama),erp_order:orders(nomor_order,status),owner:app_users!crm_opportunities_owner_id_fkey(nama)';

// Linimasa chat = pesan + catatan digabung, dibuka dari yang terbaru. Kursor
// `before` = created_at item tertua di halaman (string apa adanya dari PostgREST).
export const THREAD_PAGE = 200;
// Daftar template WhatsApp dibaca ulang dari WABA paling sering sekali per 10 menit (saat
// pemilih template dibuka); status di antaranya datang lewat webhook.
const TEMPLATE_SYNC_MS = 10 * 60e3;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;
// Kunci urut berpresisi mikrodetik; Date.parse memotong ke milidetik. Supabase
// selalu mengirim UTC, jadi offset boleh diabaikan.
const tsKey = (v) => { const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?/.exec(String(v || ''));
  return m ? `${m[1]}T${m[2]}.${(m[3] || '').padEnd(6,'0')}` : String(v || ''); };
// Masukan: maksimal size+1 baris terbaru dari tiap tabel. Keluaran tetap urut naik
// seperti respons lama. Item yang ber-timestamp sama dengan item pertama di luar
// halaman ditahan ke halaman berikutnya, supaya filter `lt` tidak melompatinya.
export function threadPage(messages, notes, size = THREAD_PAGE) {
  const all = [...messages.map(row => ({ kind:'m', at:tsKey(row.created_at), row })), ...notes.map(row => ({ kind:'n', at:tsKey(row.created_at), row }))]
    .sort((a,b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
  const has_more = all.length > size;
  let page = all.slice(0, size);
  if (has_more) { const kept = page.filter(x => x.at !== all[size].at); if (kept.length) page = kept; }
  const pick = (kind) => page.filter(x => x.kind === kind).map(x => x.row).reverse();
  return { messages:pick('m'), notes:pick('n'), has_more, before:has_more ? page.at(-1).row.created_at : null };
}

class CrmConflict extends Error {}

// ai: klien Claude dari ai.js (createCrmAi), diinjeksi seperti erp — tes handler
// memakai AI palsu dan tidak memuat SDK. null = asisten AI tidak tersedia.
export function createCrmHandler({ sbFetch, ok, err, respond, provider = disconnectedCrmProvider, erp = null, push = sendPushToMany, ai = null, kirimi = sendKirimiMessage, waba = sendWabaReply, dualhook = sendDualhookReply, dualhookTemplate = sendDualhookTemplate, waTemplateList = listWaTemplates, avatars = runCrmAvatars }) {
  const can = (user, permission) => Array.isArray(user?.permissions) &&
    (user.permissions.includes('all') || user.permissions.includes(permission));
  const api = async (env, path, options) => {
    const result = await sbFetch(env, path, options);
    if (!result.ok) throw new Error(typeof result.data === 'object' ? (result.data?.message || result.data?.error || JSON.stringify(result.data)) : String(result.data));
    return result.data;
  };
  const read = async (request) => {
    try { return await request.json(); } catch { return null; }
  };
  const text = (value, max = 500) => String(value || '').trim().slice(0,max);
  // Lampiran CRM: jenis yang disimpan apa adanya; selebihnya application/octet-stream.
  const storeMime = (type) => WABA_SEND_MIME.test(type) || type === 'image/webp' ? type : 'application/octet-stream';
  const sizeLabel = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.ceil(n / 1024))} KB`;
  const fileLinkText = (caption, att, link) => `${caption ? `${caption}\n\n` : ''}📎 ${att.filename} (${sizeLabel(Number(att.byte_size) || 0)})\n` +
    `Unduh: ${link}\nLink berlaku ${FILE_LINK_DAYS} hari.`;
  const uuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || '');
  const query = (table, filters = '') => `/${table}?${filters}`;
  const insert = (env, table, body) => api(env, `/${table}`, { method: 'POST', body: JSON.stringify(body) });
  const patch = (env, table, id, body) => api(env, `/${table}?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const patchStatus = (env, table, id, expected, body) => api(env, `/${table}?id=eq.${id}&status=eq.${expected}`, { method:'PATCH', body:JSON.stringify(body) });
  const audit = (env, user, action, entityType, entityId, details = {}) => insert(env, 'crm_audit', {
    actor_id: user.userId, action, entity_type: entityType, entity_id: entityId || null, details,
  });
  const allRows = async (env, table, fields, filters = '') => {
    const rows = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
      const page = await api(env, `/${table}?select=${fields}${filters}&limit=1000&offset=${offset}`);
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
    throw new Error(`Data ${table} terlalu besar untuk pratinjau aman`);
  };
  // Which optional migrations are live. A probe is a 0-row read of a new object.
  const probe = async (env, path) => { try { await api(env, path); return true; } catch { return false; } };
  const features = async (env) => {
    const ai_key = Boolean(ai?.keyOf(env));
    const [inbox_reads, quick_replies, opportunity_details, triage_cols, triage_table, inbox_collab, inbox_search, ai_table, ai_policy, wa_templates] = await Promise.all([
      probe(env,'/crm_conversation_reads?select=user_id&limit=1'),
      probe(env,'/crm_quick_replies?select=id&limit=1'),
      probe(env,'/crm_opportunities?select=expected_close_date,source,lost_reason&limit=1'),
      probe(env,'/crm_conversations?select=handled_at,waiting_customer_at,snoozed_until,snoozed_at,assigned_at&limit=1'),
      probe(env,'/crm_assignment?select=user_id&limit=1'),
      probe(env,'/crm_notes?select=mentions&limit=1'),
      searchReady(env),
      ai_key ? aiReady(env) : false,
      ai_key ? loadCrmPolicy(env).catch(() => null) : null,
      waTemplatesReady(env),
    ]);
    return { inbox_reads, quick_replies, opportunity_details, inbox_triage:triage_cols && triage_table, inbox_collab, inbox_search,
      ai:ai_key && ai_table && Boolean(ai_policy?.ai_enabled), ai_key, wa_templates };
  };
  const collabReady = (env) => probe(env,'/crm_notes?select=mentions&limit=1');
  // Migrasi 20261113093012_crm_template_whatsapp (kolom template WhatsApp di crm_templates).
  const waTemplatesReady = (env) => probe(env,'/crm_templates?select=wa_name,category,components,provider_synced_at&limit=1');
  const aiReady = (env) => probe(env,'/crm_ai_runs?select=id&limit=1');
  // Pemakaian AI bulan ini (WIB) untuk Pengaturan Inbox. null = tabel belum ada.
  const aiUsage = async (env, now = new Date()) => {
    try {
      const rows = await api(env,`/crm_ai_runs?created_at=gte.${encodeURIComponent(wibMonthStart(now))}&select=cost_usd,status,created_at&limit=10000`);
      const day = Date.parse(wibDayStart(now)), usd = (list) => Math.round(list.reduce((n, r) => n + (Number(r.cost_usd) || 0), 0) * 100) / 100;
      const calls = rows.filter(r => r.status !== 'error'), today = calls.filter(r => Date.parse(r.created_at) >= day);
      return { today_calls:today.length, today_cost_usd:usd(today), month_calls:calls.length, month_cost_usd:usd(calls) };
    } catch { return null; }
  };
  // Probe = GET RPC tanpa kata kunci (p_terms default '{}' → selalu [], fungsi STABLE).
  // GET supaya pemeriksaan fitur tetap hanya-baca; pencarian sungguhan memakai POST.
  const searchCall = (env, terms, limit) => api(env,'/rpc/crm_search',{ method:'POST', body:JSON.stringify({ p_terms:terms, p_limit:limit }) });
  const searchReady = (env) => probe(env,'/rpc/crm_search?p_limit=1');
  // Kata kunci → token huruf/angka saja (maks 6, masing-masing ≤ 40). Fungsi DB tetap
  // mengutip tiap token, jadi ini lapis kedua, bukan satu-satunya penjaga sintaks tsquery.
  // Huruf tunggal dibuang (sisa tag/tanda baca seperti "<b>" jadi awalan "b" yang cocok ke mana-mana).
  const searchTerms = (q) => [...new Set((String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter(t => t.length > 1 || /\p{N}/u.test(t)).map(t => t.slice(0,40)))].slice(0,6);
  const canView = (perms) => Array.isArray(perms) && (perms.includes('all') || perms.includes('crm:view'));
  // Waktu tunda: masa depan, paling lama 30 hari. null = batal tunda.
  const snoozeValue = (v) => {
    if (v === null) return { until:null };
    const t = Date.parse(v);
    if (typeof v !== 'string' || !Number.isFinite(t) || t <= Date.now() || t > Date.now() + 30*864e5) return { error:'Waktu tunda harus di masa depan, paling lama 30 hari' };
    return { until:new Date(t).toISOString() };
  };
  const labelList = (v) => Array.isArray(v) && v.length <= 12 ? [...new Set(v.map(x => text(x,32)).filter(Boolean))] : null;
  // Giliran yang ditutup (sudah dibalas / menunggu pelanggan / selesai) → baris audit
  // conversation_handled dengan menit kerja. Satu kebijakan + satu kalender untuk semua.
  const handledAudits = async (env, user, rows, at, via) => {
    const turns = rows.filter(c => c.waiting_since);
    if (!turns.length) return [];
    const policy = await loadCrmPolicy(env);
    const calendar = await calendarFor(env, turns.map(c => c.waiting_since));
    return turns.filter(c => slaFor(c.waiting_since, policy, calendar)).map(c => {
      const minutes = workMinutesBetween(c.waiting_since, at, policy, calendar);
      return { actor_id:user.userId, action:'conversation_handled', entity_type:'conversation', entity_id:c.id,
        details:{ waiting_since:c.waiting_since, minutes, sla:policy.sla_minutes, within:minutes <= policy.sla_minutes, via } };
    });
  };
  const triageReady = async (env) => (await Promise.all([
    probe(env,'/crm_conversations?select=handled_at,waiting_customer_at,snoozed_until,snoozed_at,assigned_at&limit=1'),
    probe(env,'/crm_assignment?select=user_id&limit=1'),
  ])).every(Boolean);
  // Kebijakan Inbox + kalender kerja untuk tenggat SLA (lihat sla.js).
  const loadCrmPolicy = async (env) => crmPolicy((await api(env,'/settings?id=eq.1&select=crm_policy'))[0]?.crm_policy);
  const calendarFor = async (env, sinces) => {
    if (!sinces.length) return [];
    const r = calendarRange(sinces);
    return api(env,`/attendance_calendar?calendar_date=gte.${r.from}&calendar_date=lte.${r.to}&select=calendar_date,day_type`);
  };
  const withSla = (rows, policy, calendar) => rows.map(c => ({ ...c, sla_warn_at:null, sla_due_at:null,
    ...(c.status === 'open' ? slaFor(c.waiting_since, policy, calendar) : null) }));
  const inboxRows = async (env, userId, closed = 100) => {
    const rows = await api(env,'/rpc/crm_inbox_list_v2',{ method:'POST', body:JSON.stringify({ p_user:userId, p_closed:closed }) });
    const policy = await loadCrmPolicy(env);
    const calendar = await calendarFor(env, rows.filter(c => c.status === 'open').map(c => c.waiting_since).filter(Boolean));
    return { rows:withSla(rows, policy, calendar), policy, calendar };
  };
  const detailsMissing = (e) => { const m = String(e?.message || ''); return /expected_close_date|lost_reason|'source'/.test(m) && /schema cache|does not exist/i.test(m); };
  // Panggil handler ERP dengan request sintetis; error ERP diteruskan apa adanya.
  const erpCall = async (fn, path, method, body, ...args) => {
    if (!erp?.[fn]) throw new CrmConflict('Integrasi order ERP belum tersedia');
    const request = new Request(`https://erp.internal${path}`, { method, headers:{ 'Content-Type':'application/json' }, ...(body ? { body:JSON.stringify(body) } : {}) });
    const res = await erp[fn](request, ...args);
    let data = null; try { data = await res.json(); } catch {}
    if (!res.ok) { const e = new CrmConflict(data?.error || `ERP menolak permintaan (${res.status})`); e.status = res.status; throw e; }
    return data;
  };
  const nowIso = () => new Date().toISOString();
  // Item penawaran -> payload order_items ERP. Harga dihitung ulang di server.
  const orderInput = async (env, body) => {
    const raw = body?.items;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 30) return { error:'Penawaran butuh 1–30 item' };
    const num = (v) => (v === null || v === undefined || v === '') ? null : Number(v);
    const rows = [];
    for (const [i, it] of raw.entries()) {
      const name = text(it?.name,200), qty = num(it?.qty), price = num(it?.unit_price);
      if (!name) return { error:`Item ${i+1}: nama wajib diisi` };
      if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6) return { error:`Item ${i+1}: qty tidak valid` };
      if (!Number.isFinite(price) || price < 0 || price > 1e10) return { error:`Item ${i+1}: harga tidak valid` };
      if (it?.product_id && !uuid(it.product_id)) return { error:`Item ${i+1}: produk tidak valid` };
      const dims = [];
      for (const k of ['panjang','lebar']) {
        const v = num(it?.[k]);
        if (v !== null && (!Number.isFinite(v) || v <= 0 || v > 100000)) return { error:`Item ${i+1}: ukuran tidak valid` };
        dims.push(v);
      }
      // Ukuran masuk ke nama item, bukan kolom panjang/lebar (dipakai ERP untuk item material).
      const label = dims[0] && dims[1] ? `${name} (${dims[0]}×${dims[1]} cm)` : name;
      rows.push({ product_id:it?.product_id || null, nama:label.slice(0,250), qty:Math.round(qty*100)/100, harga_satuan:Math.round(price), satuan:text(it?.unit,20) || 'pcs' });
    }
    const ids = [...new Set(rows.map(r => r.product_id).filter(Boolean))];
    const hpp = new Map();
    if (ids.length) {
      const found = await api(env,`/products?id=in.(${ids.join(',')})&select=id,hpp`);
      if (found.length !== ids.length) return { error:'Ada produk katalog yang sudah tidak ada' };
      found.forEach(p => hpp.set(p.id, Number(p.hpp) || 0));
    }
    const discount_pct = num(body?.discount_pct) ?? 0;
    if (!Number.isFinite(discount_pct) || discount_pct < 0) return { error:'Diskon tidak valid' };
    if (discount_pct > MAX_DISCOUNT_PCT) return { error:`Diskon maksimal ${MAX_DISCOUNT_PCT}%` };
    const items = rows.map(({ product_id, ...r }) => ({ tipe:product_id ? 'produk' : 'custom', ref_id:product_id, hpp:product_id ? hpp.get(product_id) : 0, ...r }));
    const subtotal = items.reduce((s,i) => s + Math.round(i.qty * i.harga_satuan), 0);
    // Sama dengan _total ERP (enrichOrdersWithTotals): subtotal x (1 - diskon%), tanpa PPN.
    return { out:{ items, discount_pct, ppn:Boolean(body?.ppn), total:Math.round(subtotal * (1 - discount_pct/100)) } };
  };
  // Pelanggan untuk order: sama dengan aturan crm_convert_opportunity.
  const resolveCustomer = async (env, opp) => {
    if (opp.customer_id) {
      const c = await api(env,`/customers?id=eq.${opp.customer_id}&select=id,nama,telepon&limit=1`);
      if (c[0] && normalizeCrmPhone(c[0].telepon) === opp.phone_norm) return c[0];
      throw new CrmConflict('Nomor pelanggan berubah; periksa tautan kontak');
    }
    const contact = (await contacts(env)).find(c => c.phone_norm === opp.phone_norm);
    if ((contact?.customers.length || 0) > 1) throw new CrmConflict('Nomor cocok ke beberapa pelanggan; tautkan pelanggan secara manual');
    if (contact?.customers.length === 1) return contact.customers[0];
    if (opp.lead_id) {
      const lead = await api(env,`/leads?id=eq.${opp.lead_id}&select=nama,whatsapp&limit=1`);
      if (lead[0]) return (await insert(env,'customers',{ nama:lead[0].nama, telepon:lead[0].whatsapp }))[0];
    }
    throw new CrmConflict('Pelanggan atau lead diperlukan');
  };
  const markLead = (env, leadId, from, to) => leadId
    ? api(env,`/leads?id=eq.${leadId}${from ? `&status=eq.${from}` : ''}`,{ method:'PATCH', body:JSON.stringify({ status:to, updated_at:nowIso() }) }).catch(() => [])
    : Promise.resolve([]);
  // Status order ERP -> tahap peluang. Order dikonfirmasi (atau lebih jauh) = Deal,
  // dibatalkan = Gagal. Dipanggil saat membaca pipeline/laporan dan dari cron.
  // Penawaran yang dibuat langsung di ERP (draft/negosiasi) masuk Pipeline otomatis:
  // CS bekerja di ERP, dan tanpa ini Pipeline kosong padahal penawaran berjalan.
  // Hanya untuk pelanggan bernomor WA yang tidak ambigu; sisanya dikembalikan
  // sebagai `skipped` supaya UI bisa menyuruh melengkapi nomornya. Order yang
  // langsung dikonfirmasi tanpa tahap penawaran tidak diimpor (win rate tetap jujur).
  // Aman dari dobel: index unik crm_opportunities.order_id + ignore-duplicates.
  const SYSTEM = { userId:null };
  const importErpQuotes = async (env) => {
    const open = await api(env,`/orders?status=in.(${ERP_OPEN.join(',')})&select=*&order=created_at.asc&limit=500`);
    if (!open.length) return { imported:0, skipped:[] };
    const linked = new Set((await api(env,`/crm_opportunities?order_id=in.(${open.map(o => o.id).join(',')})&select=order_id`)).map(o => o.order_id));
    const pending = open.filter(o => !linked.has(o.id));
    if (!pending.length) return { imported:0, skipped:[] };
    let rows = await contacts(env);
    const ids = pending.map(o => o.id).join(',');
    const [withTotals, items] = await Promise.all([
      enrichOrdersWithTotals(sbFetch, env, pending),
      api(env,`/order_items?order_id=in.(${ids})&select=order_id,nama&order=id.asc`).catch(() => []),
    ]);
    const firstItem = new Map();
    items.forEach(i => { if (!firstItem.has(i.order_id) && i.nama) firstItem.set(i.order_id, i.nama); });
    const contactOf = (customerId) => rows.find(c => c.customers.some(x => x.id === customerId));
    let imported = 0; const skipped = [];
    for (const o of withTotals) {
      const skip = (reason) => skipped.push({ order_id:o.id, nomor_order:o.nomor_order, status:o.status, customer_id:o.customer_id || null,
        customer_nama:o.customer_nama || null, created_at:o.created_at, total:Math.round(o._total || 0), reason });
      if (!o.customer_id) { skip('no_customer'); continue; }
      let contact = contactOf(o.customer_id);
      // Nomor hanya ada di snapshot order: isi master pelanggan dulu (aturan yang sama
      // dengan pengisian manual — tidak menimpa, tidak mengambil nomor orang lain).
      if (!contact?.phone_norm && normalizeCrmPhone(o.customer_telp)) {
        const r = await setCustomerPhone(env,SYSTEM,o.customer_id,o.customer_telp,{ source:'erp_order', rows });
        if (!r.error) { rows = await contacts(env); contact = contactOf(o.customer_id); }
      }
      if (!contact?.phone_norm) { skip('no_phone'); continue; }
      if (contact.ambiguous) { skip('ambiguous'); continue; }
      const name = o.customer_nama || contact.name;
      const title = `${name}${firstItem.get(o.id) ? ` · ${firstItem.get(o.id)}` : ''}`.slice(0,200);
      const created = await api(env,'/crm_opportunities?on_conflict=order_id',{ method:'POST', headers:{ Prefer:'resolution=ignore-duplicates,return=representation' },
        body:JSON.stringify({ phone_norm:contact.phone_norm, customer_id:o.customer_id, lead_id:contact.leads.find(l => l.status !== 'converted')?.id || null,
          title, stage:o.status === 'negotiation' ? 'negotiation' : 'quote', order_id:o.id, amount_estimate:Math.max(0,Math.round(o._total || 0)),
          owner_id:o.assigned_user_id || null, created_by:null,
          // Umur penawaran ikut ERP, supaya penanda "Diam N hari" jujur untuk SPH lama.
          created_at:o.created_at, updated_at:o.updated_at || o.created_at }) });
      if (!created.length) continue;
      imported++;
      await audit(env,SYSTEM,'imported_from_erp','opportunity',created[0].id,{ nomor_order:o.nomor_order, order_status:o.status }).catch(() => {});
    }
    return { imported, skipped };
  };
  const syncFromErp = async (env) => {
    let changed = 0;
    try { changed += (await importErpQuotes(env)).imported; }
    catch (e) { console.warn('[crm] impor penawaran ERP gagal', String(e?.message || e).slice(0,200)); }
    const rows = await api(env,'/crm_opportunities?order_id=not.is.null&stage=neq.lost&select=id,stage,lead_id,order_id,amount_estimate,erp_order:orders(*)&limit=1000');
    // Nilai peluang yang masih penawaran mengikuti total order ERP (harga diubah di ERP).
    const open = rows.filter(o => ERP_OPEN.includes(o.erp_order?.status));
    if (open.length) {
      const totals = await enrichOrdersWithTotals(sbFetch, env, open.map(o => o.erp_order));
      const byOrder = new Map(totals.map(t => [t.id, Math.round(t._total || 0)]));
      for (const o of open) {
        const total = byOrder.get(o.order_id);
        if (total === undefined || total === Math.round(Number(o.amount_estimate) || 0)) continue;
        await api(env,`/crm_opportunities?id=eq.${o.id}`,{ method:'PATCH', body:JSON.stringify({ amount_estimate:total }) }).catch(() => {});
        changed++;
      }
    }
    // ERP draft -> negosiasi menggeser tahap peluang ke Negosiasi (hanya maju).
    for (const o of rows.filter(x => x.stage === 'quote' && x.erp_order?.status === 'negotiation')) {
      const done = await api(env,`/crm_opportunities?id=eq.${o.id}&stage=eq.quote`,{ method:'PATCH', body:JSON.stringify({ stage:'negotiation', updated_at:nowIso() }) }).catch(() => []);
      if (!done.length) continue;
      o.stage = 'negotiation'; changed++;
      await audit(env,SYSTEM,'opportunity_stage_changed','opportunity',o.id,{ stage:'negotiation', source:'erp' }).catch(() => {});
    }
    for (const o of rows) {
      const status = o.erp_order?.status;
      if (!status) continue;
      const target = status === 'cancelled' ? 'lost' : (!ERP_OPEN.includes(status) && o.stage !== 'deal' ? 'deal' : null);
      if (!target) continue;
      const base = `/crm_opportunities?id=eq.${o.id}&stage=eq.${o.stage}`;
      const update = { stage:target, updated_at:nowIso() };
      let done;
      try { done = await api(env,base,{ method:'PATCH', body:JSON.stringify(target === 'lost' ? { ...update, lost_reason:'Order dibatalkan di ERP' } : update) }); }
      catch (e) { if (!detailsMissing(e)) throw e; done = await api(env,base,{ method:'PATCH', body:JSON.stringify(update) }); }
      if (!done.length) continue;
      changed++;
      if (target === 'deal') await markLead(env,o.lead_id,null,'converted');
      await insert(env,'crm_audit',{ actor_id:null, action:target === 'deal' ? 'deal_from_erp' : 'lost_from_erp', entity_type:'opportunity', entity_id:o.id,
        details:{ order_status:status, nomor_order:o.erp_order.nomor_order } }).catch(() => {});
    }
    return changed;
  };
  // Nilai pelanggan dari order ERP. Draft/negosiasi = penawaran (bukan penjualan),
  // dibatalkan tidak dihitung. Total per order = rumus enrichOrdersWithTotals ERP.
  const customerValue = (orders) => {
    const real = orders.filter(o => !ERP_OPEN.includes(o.status) && o.status !== 'cancelled');
    const sum = (f) => Math.round(real.reduce((s,o) => s + f(o),0));
    const dates = real.map(o => o.created_at).filter(Boolean).sort();
    const last = dates.at(-1) || null;
    return { orders:real.length, quotes_in_erp:orders.filter(o => ERP_OPEN.includes(o.status)).length, cancelled:orders.filter(o => o.status === 'cancelled').length,
      lifetime_total:sum(o => o.total), paid:sum(o => Math.min(o.paid, o.total)), outstanding:sum(o => Math.max(0, o.total - o.paid)),
      first_order_at:dates[0] || null, last_order_at:last, days_since_last_order:last ? Math.floor((Date.now() - Date.parse(last))/864e5) : null, repeat:real.length >= 2 };
  };
  // Agregasi seluruh order sekaligus (untuk daftar kontak); rumus sama dengan enrichOrdersWithTotals.
  const allOrderTotals = async (env) => {
    const [orders, items, pays] = await Promise.all([
      allRows(env,'orders','*','&order=id.asc'),
      allRows(env,'order_items','order_id,qty,harga_satuan','&order=id.asc'),
      allRows(env,'order_payments','order_id,nominal','&order=id.asc'),
    ]);
    const sub = new Map(), paid = new Map();
    items.forEach(i => sub.set(i.order_id, (sub.get(i.order_id) || 0) + (Number(i.qty) || 0) * (Number(i.harga_satuan) || 0)));
    pays.forEach(p => paid.set(p.order_id, (paid.get(p.order_id) || 0) + (Number(p.nominal) || 0)));
    return orders.map(o => { const st = sub.get(o.id) || 0, flat = Number(o.diskon_flat) || 0;
      return { id:o.id, customer_id:o.customer_id, status:o.status, created_at:o.created_at, total:flat > 0 ? Math.max(0, st - flat) : st * (1 - (Number(o.diskon) || 0)/100), paid:paid.get(o.id) || 0 }; });
  };
  const erpFail = (e, origin) => e instanceof CrmConflict ? err(e.message, e.status === 422 ? 422 : 409, origin) : null;
  // Uang penjualan (nilai order & pembayaran pelanggan, estimasi peluang, harga item order,
  // SPH, laporan) hanya untuk izin penjualan/keuangan — aturan yang sama dengan uang order
  // ERP (order-money.js). Peran lain (mis. Desainer yang membantu di Inbox) tetap menerima
  // kontak, peluang, dan order tanpa angkanya. 'payables:view' ikut karena di ERP ia
  // menyiratkan 'keuangan' (CHILD_IMPLIES_PARENT di index.js).
  const moneyOk = (user) => Array.isArray(user?.permissions) && user.permissions.some(p =>
    p === 'all' || p === 'penjualan' || p === 'keuangan' || p === 'payables:view' || p.startsWith('penjualan:') || p.startsWith('keuangan:'));
  const without = (obj, keys) => { if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj; const out = { ...obj }; keys.forEach(k => delete out[k]); return out; };
  const VALUE_MONEY = ['lifetime_total','paid','outstanding'];
  const noAmount = (o) => without(o, ['amount_estimate']);
  const canWork = (user) => can(user,'crm:inbox_manage') || can(user,'crm:pipeline_manage');
  const isoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
  // Optional opportunity details; only keys the client sent, so old databases keep working.
  const opportunityDetails = (body) => {
    const out = {};
    if (body?.expected_close_date !== undefined) {
      if (body.expected_close_date && !isoDate(body.expected_close_date)) return { error:'Target closing tidak valid' };
      out.expected_close_date = body.expected_close_date || null;
    }
    if (body?.source !== undefined) {
      if (body.source && !OPPORTUNITY_SOURCES.includes(body.source)) return { error:'Sumber tidak valid' };
      out.source = body.source || null;
    }
    if (body?.lost_reason !== undefined) out.lost_reason = text(body.lost_reason,500) || null;
    return { out };
  };
  const contacts = async (env) => {
    const [customers, leads, consents] = await Promise.all([
      allRows(env, 'customers', 'id,nama,telepon,email,created_at'),
      allRows(env, 'leads', 'id,nama,whatsapp,brief,status,created_at'),
      allRows(env, 'crm_marketing_consents', 'phone_norm,status'),
    ]);
    return mergeCrmContacts(customers, leads, consents);
  };
  // Satu jalur untuk mengisi nomor WA pelanggan ERP: manual, dari chat, atau impor
  // kontak HP. Tidak pernah menimpa nomor lain diam-diam, dan tidak membiarkan satu
  // nomor dipakai dua orang (kontak CRM digabung per nomor). Disimpan "62…", sama
  // seperti nomor yang ditulis CRM saat membuat pelanggan dari lead.
  const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const setCustomerPhone = async (env, user, customerId, rawPhone, { source = 'manual', replace = false, rows = null } = {}) => {
    if (!uuid(customerId)) return { status:422, error:'Pelanggan tidak valid' };
    const phone = normalizeCrmPhone(rawPhone);
    if (!phone) return { status:422, error:'Nomor WhatsApp tidak valid (contoh 0812xxxxxxx)' };
    const customer = (await api(env,`/customers?id=eq.${customerId}&select=id,nama,telepon&limit=1`))[0];
    if (!customer) return { status:404, error:'Pelanggan tidak ditemukan' };
    const current = normalizeCrmPhone(customer.telepon);
    if (current === phone) return { status:200, customer, phone, orders_filled:0 };
    if (current && !replace) return { status:409, error:`${customer.nama} sudah punya nomor ${current}` };
    const owner = (rows || await contacts(env)).find(c => c.phone_norm === phone);
    const otherCustomer = owner?.customers.find(c => c.id !== customerId);
    if (otherCustomer) return { status:409, error:`Nomor ini sudah dipakai pelanggan ${otherCustomer.nama}` };
    const otherLead = owner?.leads.find(l => !sameName(l.nama, customer.nama));
    if (otherLead) return { status:409, error:`Nomor ini milik lead ${otherLead.nama}. Samakan namanya di ERP dulu supaya tidak tercampur.` };
    const updated = await api(env,`/customers?id=eq.${customerId}`,{ method:'PATCH', body:JSON.stringify({ telepon:phone }) });
    // Snapshot nomor di order yang masih berjalan (SPH/invoice membacanya). Order
    // selesai/batal tidak diubah supaya dokumen lama tetap seperti saat dicetak.
    const filled = await api(env,`/orders?customer_id=eq.${customerId}&status=not.in.(done,cancelled)&or=(customer_telp.is.null,customer_telp.eq.)`,
      { method:'PATCH', body:JSON.stringify({ customer_telp:phone }) }).catch(() => []);
    const ordersFilled = Array.isArray(filled) ? filled.length : 0;
    await audit(env,user,'customer_phone_set','customer',customerId,{ phone, previous:current, source, orders_filled:ordersFilled }).catch(() => {});
    return { status:200, customer:updated?.[0] || { ...customer, telepon:phone }, phone, orders_filled:ordersFilled };
  };
  const audienceFilter = (input) => {
    const source = Array.isArray(input?.source) ? [...new Set(input.source.filter(v => ['customer','lead'].includes(v)))] : ['customer','lead'];
    const leadStatus = ['new','contacted','converted','closed'].includes(input?.lead_status) ? input.lead_status : null;
    return { source:source.length ? source : ['customer','lead'], ...(leadStatus ? { lead_status:leadStatus } : {}) };
  };
  const eligibleAudience = (rows, filter) => {
    const f = audienceFilter(filter);
    return rows.filter(c => c.marketing_consent === 'opted_in' &&
      (f.source.includes('customer') && c.customers.length > 0 ||
       f.source.includes('lead') && c.leads.some(l => !f.lead_status || l.status === f.lead_status)));
  };
  const disconnected = (origin) => err('Channel WhatsApp belum terhubung. Pesan tidak dibuat atau dijadwalkan.', 503, origin);
  // Pilot Kirimi: percakapan nomor uji dibuat kalau belum ada (sama dengan webhook).
  const ensureConversation = async (env, phone) => {
    await api(env,'/crm_conversations?on_conflict=phone_norm',{ method:'POST', headers:{ Prefer:'resolution=ignore-duplicates,return=representation' }, body:JSON.stringify({ phone_norm:phone }) });
    const rows = await api(env,`/crm_conversations?phone_norm=eq.${phone}&select=id&limit=1`);
    if (!rows[0]) throw new Error('Percakapan nomor uji gagal dibuat');
    return rows[0].id;
  };
  // Jalur balas chat ini: pilot QR (nomor uji yang menulis ke perangkat dummy),
  // WABA kantor (jendela 24 jam sejak pesan masuk terakhir lewat WABA), atau tidak ada.
  // Kanal resmi nomor kantor: Dualhook (sejak 2026-10-13) mendahului Kirimi WABA.
  const officialVia = (env) => dualhookReady(env) ? 'dualhook' : wabaReady(env) ? 'kirimi_waba' : null;
  // Jendela 24 jam Meta milik nomor kantor, bukan milik provider: pesan masuk lewat
  // Kirimi WABA maupun Dualhook sama-sama membukanya.
  const OFFICIAL_INBOUND = ['kirimi_waba','dualhook'];
  // qr:false = jendela kanal resmi saja (kirim template selalu lewat nomor kantor, juga ke nomor uji).
  const replyFor = async (env, conv, nowMs = Date.now(), { qr = true } = {}) => {
    const official = officialVia(env), wabaOn = Boolean(official), qrTest = qr && isKirimiTestNumber(env, conv.phone_norm);
    if (!wabaOn && !qrTest) return replyRoute({ wabaOn, qrTest });
    const inbound = `/crm_messages?conversation_id=eq.${conv.id}&direction=eq.inbound&select=created_at,provider:provider_payload->>provider&order=created_at.desc&limit=1`;
    const [latestInbound] = await api(env, inbound);
    let latestWaba = OFFICIAL_INBOUND.includes(latestInbound?.provider) ? latestInbound : null;
    if (wabaOn && latestInbound && !latestWaba) [latestWaba] = await api(env, `${inbound}&provider_payload->>provider=in.(${OFFICIAL_INBOUND.join(',')})`);
    return replyRoute({ wabaOn, qrTest, latestInbound, latestWaba, nowMs, via:official || 'kirimi_waba' });
  };
  const CHANNELS = {
    kirimi_qr: {
      call:(env, phone, message, rowId, media) => kirimi(env, phone, message, { clientMsgId:rowId, ...(media ? { file:media.file } : {}) }),
      providerId:(env, result) => kirimiProviderId(env, result.provider_message_id),
      audit:'kirimi_message',
      rejected:(reason) => `Kirimi menolak pesan${reason}, tidak ada yang terkirim. Periksa kredensial API dan perangkat di dashboard Kirimi.`,
      uncertain:(reason) => `Hasil kirim Kirimi belum pasti${reason}. Cek HP nomor uji sebelum mengirim ulang.`,
    },
    kirimi_waba: {
      call:(env, phone, message, rowId, media) => waba(env, phone, { text:message, media:media ? { url:media.url, type:media.type, filename:media.filename } : null }),
      providerId:(env, result) => wabaProviderId(result.wamid),
      audit:'waba_message',
      rejected:(reason) => `WhatsApp kantor menolak pesan${reason}, tidak ada yang terkirim.`,
      uncertain:(reason) => `Hasil kirim belum pasti${reason}. Cek chat ini di WA Business HP kantor sebelum mengirim ulang.`,
    },    dualhook: {
      call:(env, phone, message, rowId, media) => dualhook(env, phone, { text:message, media:media ? { url:media.url, type:media.type, filename:media.filename } : null }),
      template:(env, phone, message) => dualhookTemplate(env, phone, message),
      providerId:(env, result) => dualhookProviderId(result.wamid),
      audit:'dualhook_message',
      rejected:(reason) => `WhatsApp kantor menolak pesan${reason}, tidak ada yang terkirim.`,
      uncertain:(reason) => `Hasil kirim belum pasti${reason}. Cek chat ini di WA Business HP kantor sebelum mengirim ulang.`,
    },
  };
  // Baris dicatat 'queued' DULU, supaya pesan yang mungkin sudah terkirim tidak pernah
  // hilang dari Inbox:
  //   diterima → 'sent'; ditolak pasti → baris dihapus (tidak ada yang terkirim,
  //   teks tetap di composer); belum pasti → 'failed' + cek HP sebelum kirim ulang.
  // Tidak ada kirim ulang otomatis. Webhook (message.sent/ack/failed) bisa tiba SEBELUM
  // jawaban API: semua perubahan di sini bersyarat status masih 'queued', supaya tidak
  // menimpa status yang sudah dimajukan webhook.
  // media: { id, type, file:{bytes,mime,filename} } (QR) atau { id, type, url, filename } (WABA).
  // template: { row, message, values } (wa-templates.js) — message = teks yang dilihat pelanggan.
  const sendRecorded = async (env, user, conversationId, phone, message, origin, media = null, via = 'kirimi_qr', template = null) => {
    const ch = CHANNELS[via];
    const payload = { provider:via, sent_by:user.userId, ...(media ? { attachment_id:media.id, media_type:media.type } : {}),
      ...(template ? { template:{ id:template.row.id, name:template.row.wa_name, language:template.row.language, category:template.row.category,
        values:template.values } } : {}) };
    const [row] = await insert(env,'crm_messages',{ conversation_id:conversationId, direction:'outbound', kind:template ? 'template' : media ? 'media' : 'text',
      body:message || null, status:'queued', provider_payload:payload });
    const touch = () => api(env,`/crm_conversations?id=eq.${conversationId}`,{ method:'PATCH', body:JSON.stringify({ last_message_at:row.created_at, updated_at:nowIso() }) });
    let result;
    // Link unduhan: yang dikirim pesan teks berisi link; di CRM tetap tercatat sebagai lampiran.
    const link = media?.type === 'link';
    try { result = template ? await ch.template(env, phone, template.message) : await ch.call(env, phone, link ? media.text : message, row.id, link ? null : media); }
    catch (e) {
      // KirimiSendError membawa alasan Kirimi; Error biasa = ditolak validasi klien sebelum dikirim.
      const why = e?.reason || (e?.uncertain === undefined ? String(e?.message || '').slice(0,160) : '');
      const reason = why ? ` (${why})` : '';
      if (!e?.uncertain) {
        await api(env,`/crm_messages?id=eq.${row.id}&status=eq.queued`,{ method:'DELETE' }).catch(() => {});
        await audit(env,user,`${ch.audit}_rejected`,'conversation',conversationId,{ reason:why || null, ...(template ? { template:template.row.wa_name } : {}) }).catch(() => {});
        return err(ch.rejected(reason),502,origin);
      }
      await patchStatus(env,'crm_messages',row.id,'queued',{ status:'failed', provider_payload:{ ...payload, error:'uncertain' } }).catch(() => {});
      await touch().catch(() => {});
      await audit(env,user,`${ch.audit}_uncertain`,'conversation',conversationId,{ message_id:row.id, reason:e?.reason || null }).catch(() => {});
      return err(ch.uncertain(reason),502,origin);
    }
    // Pesan SUDAH terkirim: gagal mencatat sesudahnya tidak boleh dijawab error, karena
    // pengguna akan mengirim ulang. Id provider yang bentrok → simpan status saja.
    const providerId = ch.providerId(env, result);
    const confirmed = await patchStatus(env,'crm_messages',row.id,'queued',{ status:'sent', ...(providerId ? { provider_message_id:providerId } : {}) })
      .catch(() => patchStatus(env,'crm_messages',row.id,'queued',{ status:'sent' }))
      .catch(() => null);
    // [] = webhook sudah lebih dulu memajukan statusnya; kembalikan baris terbaru.
    const saved = confirmed?.[0] || (await api(env,`/crm_messages?id=eq.${row.id}&select=id,status&limit=1`).catch(() => []))[0] || row;
    await touch().catch(() => {});
    // WABA: bentuk jawaban Kirimi belum terdokumentasi — catat apakah wamid ketemu.
    await audit(env,user,`${ch.audit}_sent`,'conversation',conversationId,{ message_id:row.id,
      ...(via === 'kirimi_waba' ? { wamid_found:Boolean(providerId), data_keys:result.data_keys || [] } : {}),
      ...(template ? { template:template.row.wa_name, category:template.row.category } : {}) }).catch(() => {});
    return respond({ id:row.id, direction:'outbound', kind:row.kind, body:row.body, status:saved.status, created_at:row.created_at,
      attachment_id:media?.id || null, media_type:media?.type || null, conversation_id:conversationId },201,origin);
  };
  const sendViaKirimi = (env, user, conversationId, phone, message, origin, media = null) =>
    sendRecorded(env, user, conversationId, phone, message, origin, media, 'kirimi_qr');

  const handleCrm = async function handleCrm(request, env, origin, user, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    try {
      // CRM checks the current ERP role on every request. A stale JWT must not
      // retain access after an admin revokes a permission or disables a user.
      const currentUser = await api(env,`/app_users?id=eq.${user.userId}&select=id,active,role,roles(kind,nama,permissions)&limit=1`);
      if (!currentUser[0] || currentUser[0].active === false || !Array.isArray(currentUser[0].roles?.permissions))
        return err('Akses CRM ditolak',403,origin);
      user = { ...user, role:currentUser[0].roles.kind || currentUser[0].role, permissions:currentUser[0].roles.permissions };
      if (!can(user, 'crm:view')) return err('Akses CRM ditolak',403,origin);
      if (path === '/crm/health' && method === 'GET') {
        // Kanal resmi aktif = nomor kantor lewat WABA. Campaign tetap mati: belum ada
        // pengiriman template massal (rute /send campaign menjawab 503).
        const official = officialVia(env), wabaOn = Boolean(official);
        const health = { ...(wabaOn ? { channel:'connected', provider:official, can_send:true, estimated_cost_available:false } : await provider.health()),
          campaigns:false, features:await features(env) };
        if (wabaOn) health.reply = { max_text:WABA_MAX_TEXT, max_caption:WABA_MAX_CAPTION, window_hours:24 };
        // Template di luar jendela 24 jam: mode 'on' (semua chat) / 'test' (nomor uji tim saja) / null.
        const tMode = health.features.wa_templates ? templateMode(env) : null;
        health.templates = { mode:tMode, cost:TEMPLATE_COST,
          ...(tMode === 'test' && can(user,'crm:inbox_manage') ? { numbers:templateTestNumbers(env) } : {}) };
        const pilotReady = kirimiPilotReady(env);
        if (user.role === 'admin' && can(user,'crm:campaign_approve'))
          health.pilot = { provider:'kirimi_qr', ready:pilotReady, recipients:pilotReady ? kirimiTestNumbers(env) : [],
            recipient:pilotReady ? kirimiTestNumbers(env)[0] : null }; // `recipient`: klien CRM lama
        // Yang boleh membalas Inbox perlu tahu chat mana yang bisa dibalas lewat Kirimi.
        if (pilotReady && can(user,'crm:inbox_manage'))
          health.test_channel = { provider:'kirimi_qr', numbers:kirimiTestNumbers(env), max_text:KIRIMI_MAX_TEXT };
        return ok(health, origin);
      }
      if (path === '/crm/channel/status' && method === 'GET') {
        // Admin: apakah nomor kantor (Dualhook) siap, dan apa yang sudah diterima dari Meta.
        if (user.role !== 'admin' || !can(user,'crm:campaign_approve')) return err('Hanya admin CRM',403,origin);
        if (!env.CRM_PRIVATE_BUCKET) return err('Penyimpanan privat belum dikonfigurasi',503,origin);
        return ok(await channelStatus(env),origin);
      }
      if (path === '/crm/channel/replay' && method === 'POST') {
        // Admin: proses event Meta yang tersimpan — karantina, riwayat 6 bulan (termasuk potongan
        // besar yang dilewati penguras webhook), dan event yang dulu id-nya tidak cocok.
        if (user.role !== 'admin' || !can(user,'crm:campaign_approve')) return err('Hanya admin CRM',403,origin);
        if (!dualhookInboundReady(env) || !env.CRM_PRIVATE_BUCKET) return err('Kanal Dualhook belum siap',503,origin);
        return ok(await replayStored(env, sbFetch),origin);
      }
      if (path === '/crm/session' && method === 'GET') return ok({ user: { id: user.userId, name: user.nama || user.email, role: user.role, permissions: user.permissions || [] } }, origin);
      if (path === '/crm/pilot/send' && method === 'POST') {
        // Memulai chat ke nomor uji; balasan berikutnya lewat Inbox biasa.
        if (user.role !== 'admin' || !can(user,'crm:campaign_approve')) return err('Hanya admin CRM dapat mengirim pesan uji',403,origin);
        if (!kirimiPilotReady(env)) return err('Pilot Kirimi belum siap',503,origin);
        const body = await read(request);
        const message = typeof body?.message === 'string' ? body.message.trim() : '';
        if (!message || message.length > KIRIMI_MAX_TEXT) return err(`Pesan uji wajib 1–${KIRIMI_MAX_TEXT} karakter`,422,origin);
        const to = body?.to === undefined ? kirimiTestNumbers(env)[0] : body.to;
        if (!isKirimiTestNumber(env,to)) return err('Penerima bukan nomor uji Kirimi',422,origin);
        return sendViaKirimi(env,user,await ensureConversation(env,to),to,message,origin);
      }
      if (path === '/crm/users' && method === 'GET' && url.searchParams.get('scope') === 'crm') {
        // Semua user aktif ber-crm:view (admin ikut), dengan tanda boleh menangani Inbox.
        const rows = await api(env,'/app_users?select=id,nama,roles(permissions)&active=eq.true&order=nama.asc');
        return ok(rows.filter(r => Array.isArray(r.roles?.permissions) && (r.roles.permissions.includes('all') || r.roles.permissions.includes('crm:view')))
          .map(r => ({ id:r.id, nama:r.nama, can_inbox:canInbox(r.roles.permissions) })),origin);
      }
      if (path === '/crm/users' && method === 'GET') {
        const rows = await api(env,'/app_users?select=id,nama,active,roles(kind)&active=eq.true&order=nama.asc');
        return ok(rows.filter(r => r.roles?.kind === 'cs' || r.id === user.userId).map(r => ({ id:r.id,nama:r.nama })),origin);
      }
      if (path === '/crm/contacts' && method === 'GET') {
        const search = text(url.searchParams.get('search'),80).toLowerCase();
        let rows = await contacts(env);
        if (url.searchParams.get('with') === 'value') {
          const byCustomer = new Map();
          (await allOrderTotals(env)).forEach(o => { if (o.customer_id) { if (!byCustomer.has(o.customer_id)) byCustomer.set(o.customer_id, []); byCustomer.get(o.customer_id).push(o); } });
          rows = rows.map(c => c.customers.length ? { ...c, value:customerValue(c.customers.flatMap(x => byCustomer.get(x.id) || [])) } : c);
          const segment = url.searchParams.get('segment');
          // Tanpa izin uang: diurutkan per jumlah order, supaya urutannya tidak membocorkan nilai belanja.
          const rank = moneyOk(user) ? (c) => c.value.lifetime_total : (c) => c.value.orders;
          if (segment === 'repeat') rows = rows.filter(c => c.value?.repeat).sort((a,b) => rank(b) - rank(a));
          if (segment === 'dormant') rows = rows.filter(c => c.value?.orders > 0 && c.value.days_since_last_order >= DORMANT_DAYS).sort((a,b) => rank(b) - rank(a));
          if (!moneyOk(user)) rows = rows.map(c => c.value ? { ...c, value:without(c.value, VALUE_MONEY) } : c);
        }
        return ok(rows.filter(c => !search || c.name.toLowerCase().includes(search) ||
          c.phone_norm?.includes(search) || String(c.customers[0]?.telepon || c.leads[0]?.whatsapp || '').toLowerCase().includes(search)).slice(0,300), origin);
      }
      const contactMatch = path.match(/^\/crm\/contacts\/([0-9a-z-]+)$/i);
      if (contactMatch && method === 'GET') {
        const key = contactMatch[1];
        if (!/^62\d{8,13}$/.test(key) && !/^(?:customer|lead)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return err('Kontak tidak valid',422,origin);
        const contact = (await contacts(env)).find(c => c.contact_key === key);
        if (!contact) return err('Kontak tidak ditemukan',404,origin);
        const ids = contact.customers.map(c => c.id), leadIds = contact.leads.map(l => l.id);
        // Peluang terbuka untuk panel konteks Inbox. Sengaja bukan /crm/opportunities:
        // endpoint itu menjalankan sinkron status ERP tiap dibuka.
        const owns = [contact.phone_norm ? `phone_norm.eq.${contact.phone_norm}` : null, ids.length ? `customer_id.in.(${ids.join(',')})` : null,
          leadIds.length ? `lead_id.in.(${leadIds.join(',')})` : null].filter(Boolean);
        const [raw, opportunities] = await Promise.all([
          ids.length ? api(env, `/orders?customer_id=in.(${ids.join(',')})&select=*&order=created_at.desc&limit=500`) : [],
          api(env, `/crm_opportunities?or=(${owns.join(',')})&stage=not.in.(deal,lost)&select=${OPPORTUNITY_SELECT}&order=updated_at.desc&limit=20`),
        ]);
        const orders = (await enrichOrdersWithTotals(sbFetch, env, raw)).map(o => ({ id:o.id, nomor_order:o.nomor_order, status:o.status, created_at:o.created_at,
          customer_nama:o.customer_nama, total:Math.round(o._total || 0), paid:Math.round(o._paid || 0) }));
        const value = ids.length ? customerValue(orders) : null;
        if (!moneyOk(user)) return ok({ ...contact, orders:orders.slice(0,50).map(o => without(o, ['total','paid'])),
          value:value && without(value, VALUE_MONEY), opportunities:opportunities.map(noAmount) }, origin);
        return ok({ ...contact, orders:orders.slice(0,50), value, opportunities }, origin);
      }
      if (path === '/crm/settings' && ['GET','PATCH'].includes(method)) {
        if (!(await triageReady(env))) return method === 'GET' ? ok({ available:false },origin) : err('Pengaturan Inbox belum tersedia: migrasi database belum diterapkan',503,origin);
        const payload = async () => {
          const [policy, members, users, ai_usage] = await Promise.all([
            loadCrmPolicy(env),
            api(env,'/crm_assignment?select=user_id,enabled,last_assigned_at&order=last_assigned_at.asc.nullsfirst'),
            api(env,'/app_users?select=id,nama,roles(permissions)&active=eq.true&order=nama.asc'),
            aiUsage(env),
          ]);
          return { available:true, policy, members, users:users.filter(u => canInbox(u.roles?.permissions)).map(u => ({ id:u.id, nama:u.nama })),
            ai_key:Boolean(ai?.keyOf(env)), ai_usage };
        };
        if (method === 'GET') return ok(await payload(),origin);
        if (user.role !== 'admin') return err('Hanya admin yang dapat mengubah pengaturan Inbox',403,origin);
        const body = await read(request) || {};
        const { out, error } = policyPatch(body);
        if (error) return err(error,422,origin);
        const stored = (await api(env,'/settings?id=eq.1&select=crm_policy'))[0]?.crm_policy || {};
        const next = { ...stored, ...out };
        if (body.reset_sla_since === true) next.sla_since = nowIso();
        const eff = { ...crmPolicy({}), ...next };
        if (eff.work_end <= eff.work_start) return err('Jam selesai harus setelah jam mulai',422,origin);
        if (eff.warn_minutes > eff.sla_minutes) return err('Peringatan tidak boleh lebih lambat dari target SLA',422,origin);
        let members = null;
        if (body.members !== undefined) {
          if (!Array.isArray(body.members) || body.members.length > 100 || !body.members.every(uuid)) return err('Daftar pembagian tidak valid',422,origin);
          members = [...new Set(body.members)];
          if (members.length) {
            const found = await api(env,`/app_users?id=in.(${members.join(',')})&active=eq.true&select=id,roles(permissions)`);
            const eligible = new Set(found.filter(u => canInbox(u.roles?.permissions)).map(u => u.id));
            if (!members.every(id => eligible.has(id))) return err('Ada pengguna yang tidak aktif atau tidak punya izin kelola Inbox',422,origin);
          }
        }
        await api(env,'/settings?id=eq.1',{ method:'PATCH', body:JSON.stringify({ crm_policy:next }) });
        if (members) {
          // Satu upsert untuk yang ikut, satu PATCH untuk sisanya — tanpa loop per baris.
          if (members.length) await api(env,'/crm_assignment?on_conflict=user_id',{ method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=minimal' },
            body:JSON.stringify(members.map(user_id => ({ user_id, enabled:true, updated_at:nowIso() }))) });
          await api(env,`/crm_assignment?${members.length ? `user_id=not.in.(${members.join(',')})` : 'user_id=not.is.null'}&enabled=eq.true`,{ method:'PATCH', body:JSON.stringify({ enabled:false, updated_at:nowIso() }) });
        }
        await audit(env,user,'inbox_settings_updated','settings',null,{ policy:out, ...(members ? { members } : {}), ...(body.reset_sla_since === true ? { sla_since:next.sla_since } : {}) }).catch(() => {});
        return ok(await payload(),origin);
      }
      if (path === '/crm/consents/opt-out' && method === 'POST') {
        if (!can(user, 'crm:inbox_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request);
        const phone = normalizeCrmPhone(body?.phone);
        if (!phone) return err('Nomor tidak valid',422,origin);
        await api(env, '/crm_marketing_consents?on_conflict=phone_norm', { method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=representation' }, body:JSON.stringify({ phone_norm:phone, status:'opted_out', source:'crm_customer_request', evidence:text(body?.reason,500), recorded_at:new Date().toISOString(), updated_at:new Date().toISOString() }) });
        await audit(env,user,'opt_out','consent',null,{ phone });
        return ok({ status:'opted_out' },origin);
      }
      if (path === '/crm/search' && method === 'GET') {
        const terms = searchTerms(url.searchParams.get('q'));
        if (terms.join('').length < 3) return ok({ available:true, terms, results:[] },origin);
        try { return ok({ available:true, terms, results:await searchCall(env, terms, 30) },origin); }
        catch (e) {
          if (/crm_search/.test(String(e?.message)) && /schema cache|does not exist|Could not find/i.test(String(e?.message))) return ok({ available:false, terms, results:[] },origin);
          throw e;
        }
      }
      if (path === '/crm/ai' && method === 'POST') {
        // Asisten AI (Claude Opus 5.5): ringkas / draf balasan / ekstrak pesanan, dari
        // chat atau dari percakapan yang ditempel. Hasil hanya ditampilkan — aksi apa
        // pun (simpan catatan, buat peluang) tetap diklik CS.
        if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request) || {};
        const task = Object.hasOwn(AI_TASKS, body.task) ? body.task : null;
        if (!task) return err('Tugas AI tidak dikenal',422,origin);
        const paste = typeof body.text === 'string';
        if (paste === Boolean(body.conversation_id)) return err('Kirim conversation_id atau text (tempel percakapan)',422,origin);
        const pasted = paste ? body.text.trim() : '';
        if (paste && pasted.length < AI_MIN_PASTE) return err(`Tempel percakapan minimal ${AI_MIN_PASTE} karakter`,422,origin);
        if (paste && pasted.length > AI_MAX_CHARS) return err(`Percakapan terlalu panjang (maks ${AI_MAX_CHARS.toLocaleString('id-ID')} karakter). Tempel bagian terakhirnya saja.`,422,origin);
        if (!paste && !uuid(body.conversation_id)) return err('ID percakapan tidak valid',422,origin);
        if (!ai?.keyOf(env)) return err('Asisten AI belum dikonfigurasi: kunci API belum dipasang di Worker.',503,origin);
        const [policy, table] = await Promise.all([loadCrmPolicy(env).catch(() => crmPolicy({})), aiReady(env)]);
        if (!table) return err('Asisten AI belum tersedia: migrasi database belum diterapkan',503,origin);
        if (!policy.ai_enabled) return err('Asisten AI dimatikan. Admin bisa menyalakannya di Pengaturan Inbox.',503,origin);

        const def = AI_TASKS[task];
        let transcript = pasted, truncated = false, conversationId = null;
        if (!paste) {
          const found = await api(env,`/crm_conversations?id=eq.${body.conversation_id}&select=id&limit=1`);
          if (!found.length) return err('Percakapan tidak ditemukan',404,origin);
          conversationId = found[0].id;
          const [messages, notes] = await Promise.all([
            api(env,`/crm_messages?conversation_id=eq.${conversationId}&select=direction,kind,body,created_at&order=created_at.desc&limit=${THREAD_PAGE}`),
            def.notes ? api(env,`/crm_notes?conversation_id=eq.${conversationId}&select=body,created_at,author:app_users!crm_notes_created_by_fkey(nama)&order=created_at.desc&limit=${THREAD_PAGE}`) : [],
          ]);
          if (!messages.length && !notes.length) return err('Belum ada pesan di chat ini. Pakai "Tempel percakapan".',422,origin);
          ({ text:transcript, truncated } = chatTranscript(messages, notes, { withNotes:def.notes, more:messages.length >= THREAD_PAGE }));
        }
        // Referensi yang sama untuk banyak panggilan (di-cache di sisi Anthropic).
        // Katalog dikirim TANPA harga; harga dipasang lagi dari baris yang sama di bawah.
        const [catalog, quick] = await Promise.all([
          task === 'ekstrak' ? api(env,'/products?select=id,nama,kode_produk,harga_jual,satuan,pricing_model,kategori&order=nama.asc&limit=500') : [],
          task === 'balas' ? api(env,'/crm_quick_replies?select=shortcut,body&order=shortcut.asc&limit=200').catch(() => []) : [],
        ]);
        const reference = task === 'ekstrak' ? catalogReference(catalog) : task === 'balas' ? quickReplyReference(quick) : '';
        const userText = userMessage(transcript, { truncated });
        const hash = await inputHash([ai.model, AI_PROMPT_VERSION, task, def.system, reference, userText]);
        const reply = (row, extra) => ok({ task, result:shapeResult(task, row.result, { catalog, quickReplies:quick }), fallback:Boolean(row.fallback),
          served_model:row.served_model, truncated, run_id:row.id, created_at:row.created_at, ...extra },origin);

        // Cache: input yang sama (termasuk katalog/balasan cepat dan tanggal) tidak dibayar lagi.
        const scope = paste ? `user_id=eq.${user.userId}&conversation_id=is.null` : `conversation_id=eq.${conversationId}`;
        const [hit] = await api(env,`/crm_ai_runs?input_hash=eq.${hash}&task=eq.${task}&status=eq.ok&${scope}&select=id,result,served_model,fallback,created_at&order=created_at.desc&limit=1`);
        if (hit) return reply(hit,{ cached:true });

        // Batas pakai dihitung dari crm_ai_runs (galat sebelum model menjawab tidak dihitung).
        const now = new Date();
        const [mine, today] = await Promise.all([
          api(env,`/crm_ai_runs?user_id=eq.${user.userId}&status=neq.error&created_at=gte.${encodeURIComponent(new Date(now.getTime() - 3600e3).toISOString())}&select=id&limit=${AI_USER_HOURLY}`),
          api(env,`/crm_ai_runs?status=neq.error&created_at=gte.${encodeURIComponent(wibDayStart(now))}&select=id&limit=${policy.ai_daily_limit}`),
        ]);
        if (mine.length >= AI_USER_HOURLY) return err(`Batas ${AI_USER_HOURLY} panggilan AI per jam tercapai. Coba lagi nanti.`,429,origin);
        if (today.length >= policy.ai_daily_limit) return err(`Batas harian asisten AI (${policy.ai_daily_limit} panggilan) tercapai. Admin bisa menaikkannya di Pengaturan Inbox.`,429,origin);

        const run = { user_id:user.userId, conversation_id:conversationId, task, source:paste ? 'paste' : 'conversation', input_hash:hash, model:ai.model };
        let out;
        try { out = await ai.complete(env,{ system:def.system, reference, user:userText, schema:def.schema }); }
        catch (e) {
          if (!e?.kind) throw e;
          await insert(env,'crm_ai_runs',{ ...run, status:'error', error:String(e.kind).slice(0,40) }).catch(() => {});
          return err(e.message, e.status || 502, origin);
        }
        const [saved] = await insert(env,'crm_ai_runs',{ ...run, status:out.kind, result:out.kind === 'ok' ? out.data : null,
          stop_reason:out.stop_reason || null, refusal_category:out.category || null, served_model:out.served_model || null, fallback:Boolean(out.fallback),
          input_tokens:out.usage.input_tokens, output_tokens:out.usage.output_tokens, cache_read_tokens:out.usage.cache_read_tokens,
          cache_write_tokens:out.usage.cache_write_tokens, cost_usd:out.cost_usd, duration_ms:out.duration_ms });
        if (out.kind === 'refusal') return err(`AI menolak memproses percakapan ini${out.category ? ` (kategori: ${out.category})` : ''}. Kerjakan secara manual.`,422,origin);
        if (out.kind === 'max_tokens') return err('Jawaban AI terpotong. Coba lagi.',502,origin);
        if (out.kind !== 'ok') return err('Jawaban AI tidak terbaca. Coba lagi.',502,origin);
        return reply({ ...saved, result:out.data },{ cached:false });
      }
      if (path === '/crm/conversations/bulk' && method === 'POST') {
        // Aksi massal berbasis himpunan: satu PATCH id=in.(…) atau satu RPC label, lalu
        // satu insert audit berisi banyak baris. Loop per chat kena batas subrequest Workers.
        if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request) || {};
        const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : [];
        if (!ids.length || ids.length > 100 || !ids.every(uuid)) return err('Pilih 1–100 chat',422,origin);
        const at = nowIso(), action = body.action, inIds = `id=in.(${ids.join(',')})`;
        const needsTriage = ['snooze','waiting_customer'].includes(action);
        const triage = needsTriage || ['assign','close'].includes(action) ? await triageReady(env) : false;
        if (needsTriage && !triage) return err('Fitur triase belum tersedia: migrasi database belum diterapkan',503,origin);
        let update = null, via = null, details = { bulk:true, action };
        if (action === 'assign') {
          if (body.assignee_id && !uuid(body.assignee_id)) return err('Penanggung jawab tidak valid',422,origin);
          if (body.assignee_id) {
            const users = await api(env,`/app_users?id=eq.${body.assignee_id}&select=id,active&limit=1`);
            if (!users[0] || users[0].active === false) return err('Pengguna tidak aktif',422,origin);
          }
          update = { assignee_id:body.assignee_id || null, ...(triage ? { assigned_at:body.assignee_id ? at : null } : {}) };
          details.assignee_id = update.assignee_id;
        } else if (action === 'labels') {
          const add = labelList(body.add ?? []), remove = labelList(body.remove ?? []);
          if (!add || !remove || (!add.length && !remove.length)) return err('Label tidak valid',422,origin);
          if (!(await collabReady(env))) return err('Label massal belum tersedia: migrasi database belum diterapkan',503,origin);
          const count = await api(env,'/rpc/crm_conversation_labels',{ method:'POST', body:JSON.stringify({ p_ids:ids, p_add:add, p_remove:remove }) });
          await insert(env,'crm_audit',ids.map(entity_id => ({ actor_id:user.userId, action:'conversation_updated', entity_type:'conversation', entity_id, details:{ ...details, add, remove } }))).catch(() => {});
          return ok({ updated:Number(count) || 0 },origin);
        } else if (action === 'close') { update = { status:'closed' }; via = 'closed'; }
        else if (action === 'reopen') update = { status:'open' };
        else if (action === 'snooze') {
          const snooze = snoozeValue(body.snoozed_until ?? undefined);
          if (snooze.error || !snooze.until) return err(snooze.error || 'Waktu tunda wajib diisi',422,origin);
          update = { snoozed_until:snooze.until, snoozed_at:at }; details.snoozed_until = snooze.until;
        } else if (action === 'waiting_customer') { update = { waiting_customer_at:at }; via = 'waiting_customer'; }
        else return err('Aksi tidak dikenal',422,origin);
        // Menutup giliran: satu bacaan daftar v2 untuk waiting_since semua chat terpilih.
        let handled = [];
        if (via && triage) {
          update.handled_at = at;
          const open = (await inboxRows(env, user.userId, 0)).rows.filter(c => ids.includes(c.id));
          handled = await handledAudits(env, user, open, at, via);
        }
        const rows = await api(env,`/crm_conversations?${inIds}`,{ method:'PATCH', body:JSON.stringify({ ...update, updated_at:at }) });
        await insert(env,'crm_audit',[...rows.map(r => ({ actor_id:user.userId, action:'conversation_updated', entity_type:'conversation', entity_id:r.id, details })), ...handled]).catch(() => {});
        return ok({ updated:rows.length },origin);
      }
      if (path === '/crm/conversations' && method === 'GET') {
        // v2 (triase + tenggat SLA) → v1 (belum dibaca) → daftar polos: Inbox tidak
        // pernah gelap hanya karena migrasi belum diterapkan.
        try { return ok((await inboxRows(env, user.userId)).rows,origin); }
        catch (e) { console.warn('[crm] crm_inbox_list_v2 unavailable', String(e?.message || e).slice(0,200)); }
        try {
          const rows = await api(env, '/rpc/crm_inbox_list', { method:'POST', body:JSON.stringify({ p_user:user.userId }) });
          return ok(rows,origin);
        } catch (e) {
          console.warn('[crm] crm_inbox_list unavailable, using plain list', String(e?.message || e).slice(0,200));
        }
        const rows = await api(env, '/crm_conversations?select=*&order=updated_at.desc&limit=200');
        return ok(rows,origin);
      }
      const convMatch = path.match(/^\/crm\/conversations\/([0-9a-f-]+)(?:\/(notes|attachments|send|read|claim|templates|template))?$/i);
      if (convMatch) {
        const [, id, sub] = convMatch;
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        const found = await api(env, `/crm_conversations?id=eq.${id}&limit=1`);
        if (!found.length) return err('Percakapan tidak ditemukan',404,origin);
        if (sub === 'send' && method === 'POST') {
          const route = await replyFor(env, found[0]);
          if (!route.via) return disconnected(origin);
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          if (!route.open) return err(route.reason,422,origin);
          const viaWaba = route.via === 'kirimi_waba' || route.via === 'dualhook';   // Cloud API: aturan media sama
          const body = await read(request);
          const message = typeof body?.body === 'string' ? body.body.trim() : '';
          // Lampiran: diunggah dulu ke /attachments chat ini, lalu dikirim dengan caption opsional.
          let media = null;
          if (body?.attachment_id !== undefined) {
            if (!uuid(body.attachment_id)) return err('Lampiran tidak valid',422,origin);
            if (!env.CRM_PRIVATE_BUCKET) return err('Penyimpanan privat belum dikonfigurasi',503,origin);
            const [att] = await api(env,`/crm_attachments?id=eq.${body.attachment_id}&conversation_id=eq.${id}&select=id,object_key,filename,mime_type,byte_size&limit=1`);
            if (!att) return err('Lampiran tidak ditemukan di percakapan ini',404,origin);
            const type = att.mime_type.startsWith('image/') ? 'image' : 'document';
            // Jenis yang tidak diterima WhatsApp (CorelDraw, AI, PSD, ZIP…, atau gambar > 5 MB di
            // jalur resmi) → pesan teks berisi link unduhan pendek <origin>/f/<kode>, berlaku 7 hari.
            const native = (viaWaba ? WABA_SEND_MIME : KIRIMI_SEND_MIME).test(att.mime_type) &&
              !(viaWaba && type === 'image' && Number(att.byte_size) > WABA_IMAGE_MAX_BYTES);
            if (!native) {
              const exists = typeof env.CRM_PRIVATE_BUCKET.head === 'function' ? await env.CRM_PRIVATE_BUCKET.head(att.object_key) : await env.CRM_PRIVATE_BUCKET.get(att.object_key);
              if (!exists) return err('Berkas lampiran tidak ditemukan',404,origin);
              let link;
              try { link = await createFileLink(env, sbFetch, url.origin, att.id, user.userId); }
              catch { return err('Link unduhan gagal dibuat, tidak ada yang terkirim. Coba lagi.',503,origin); }
              media = { id:att.id, type:'link', filename:att.filename, text:fileLinkText(message, att, link) };
            } else if (viaWaba) {
              // Meta mengunduh berkasnya sendiri dari link bertanda tangan (berlaku 1 jam).
              const exists = typeof env.CRM_PRIVATE_BUCKET.head === 'function' ? await env.CRM_PRIVATE_BUCKET.head(att.object_key) : await env.CRM_PRIVATE_BUCKET.get(att.object_key);
              if (!exists) return err('Berkas lampiran tidak ditemukan',404,origin);
              media = { id:att.id, type, filename:att.filename, url:await signedMediaUrl(env, url.origin, att.id) };
            } else {
              const object = await env.CRM_PRIVATE_BUCKET.get(att.object_key);
              if (!object) return err('Berkas lampiran tidak ditemukan',404,origin);
              media = { id:att.id, type, file:{ bytes:new Uint8Array(await object.arrayBuffer()), mime:att.mime_type, filename:att.filename } };
            }
          }
          const max = media?.type === 'link' ? Math.min(WABA_MAX_CAPTION, KIRIMI_MAX_TEXT - 400)
            : viaWaba ? (media ? WABA_MAX_CAPTION : WABA_MAX_TEXT) : KIRIMI_MAX_TEXT;
          if ((!message && !media) || message.length > max)
            return err(media ? `Keterangan lampiran maksimal ${max} karakter` : `Pesan wajib 1–${max} karakter`,422,origin);
          return sendRecorded(env,user,id,found[0].phone_norm,message,origin,media,route.via);
        }
        // Template WhatsApp yang disetujui Meta — untuk chat di luar jendela 24 jam (wa-templates.js).
        // GET …/templates = daftar yang bisa dipakai di chat ini (+ sinkron dari WABA kalau basi);
        // POST …/template {template_id, params} = kirim. Berbayar per pesan terkirim (tarif Meta).
        if ((sub === 'templates' && method === 'GET') || (sub === 'template' && method === 'POST')) {
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          if (!(await waTemplatesReady(env))) return err('Template WhatsApp belum tersedia: migrasi database belum diterapkan',503,origin);
          const mode = templateMode(env), phone = found[0].phone_norm;
          if (!mode) return err('Kirim template WhatsApp belum diaktifkan',503,origin);
          if (!templateAllowedFor(env, phone)) return err('Mode uji: template hanya boleh dikirim ke nomor uji tim',403,origin);
          const route = await replyFor(env, found[0], Date.now(), { qr:false });
          // Di dalam jendela 24 jam balasan biasa gratis; template di sana hanya menambah biaya.
          // Mode uji tetap boleh, supaya bisa dicoba tanpa menunggu 24 jam.
          const windowBlocks = route.open && mode === 'on';
          const [consent, inbound] = await Promise.all([
            api(env,`/crm_marketing_consents?phone_norm=eq.${phone}&status=eq.opted_in&select=phone_norm&limit=1`),
            api(env,`/crm_messages?conversation_id=eq.${id}&direction=eq.inbound&select=id&limit=1`),
          ]);
          // Marketing = promosi: hanya kontak ber-opt-in. Utilitas = lanjutan percakapan/pesanan:
          // pelanggan pernah menulis ke nomor kantor (termasuk riwayat HP).
          const allow = { marketing:consent.length > 0, utility:inbound.length > 0 };
          const blocked = { marketing:'Template marketing hanya untuk kontak yang setuju menerima promosi (opt-in).',
            utility:'Template utilitas hanya untuk melanjutkan percakapan/pesanan pelanggan yang pernah menghubungi nomor kantor.' };
          const TEMPLATE_FIELDS = 'id,name,wa_name,language,category,body,components,provider_status,provider_template_id,provider_synced_at';
          if (sub === 'templates') {
            let syncError = null;
            const [last] = await api(env,'/crm_templates?provider_synced_at=not.is.null&select=provider_synced_at&order=provider_synced_at.desc&limit=1');
            if (url.searchParams.get('refresh') === '1' || !last || Date.parse(last.provider_synced_at) < Date.now() - TEMPLATE_SYNC_MS) {
              try { await syncWaTemplates(env, api, { list:waTemplateList }); }
              catch (e) {
                syncError = e instanceof TemplateSyncError ? e.message : 'Sinkron template gagal';
                if (!(e instanceof TemplateSyncError)) console.warn('[crm] sinkron template gagal', String(e?.message || e).slice(0,200));
              }
            }
            const rows = await api(env,`/crm_templates?provider_template_id=not.is.null&provider_status=eq.approved&select=${TEMPLATE_FIELDS}&order=name.asc&limit=200`);
            const syncedAt = rows.map(r => r.provider_synced_at).filter(Boolean).sort().at(-1) || last?.provider_synced_at || null;
            return ok({ mode, cost:TEMPLATE_COST, synced_at:syncedAt, sync_error:syncError, allow,
              window:{ open:route.open, until:route.until, blocks:windowBlocks },
              templates:rows.map(r => {
                const spec = templateSpec(r);
                const why = !spec.sendable ? spec.why : allow[r.category] === false ? blocked[r.category] : null;
                return { id:r.id, name:r.name, wa_name:r.wa_name, language:r.language, category:r.category, sendable:!why, why,
                  header:spec.header, body:spec.body, footer:spec.footer, buttons:spec.buttons, params:spec.params };
              }) },origin);
          }
          if (windowBlocks) return err('Jendela balas 24 jam masih terbuka — balas biasa saja (gratis). Template hanya untuk chat yang sudah lewat 24 jam.',409,origin);
          const body = await read(request);
          if (!uuid(body?.template_id)) return err('Template tidak valid',422,origin);
          const [row] = await api(env,`/crm_templates?id=eq.${body.template_id}&select=${TEMPLATE_FIELDS}&limit=1`);
          if (!row?.provider_template_id) return err('Template tidak ditemukan',404,origin);
          if (row.provider_status !== 'approved') return err('Template belum (atau tidak lagi) disetujui Meta',409,origin);
          if (allow[row.category] === false) return err(blocked[row.category],422,origin);
          const built = buildTemplateMessage(row, body?.params);
          if (built.error) return err(built.error,422,origin);
          return sendRecorded(env,user,id,phone,built.text,origin,null,'dualhook',{ row, message:built.message, values:built.values });
        }
        if (sub === 'read' && method === 'POST') {
          // Personal marker, so viewing is enough; no audit row for every chat opened.
          await api(env, '/crm_conversation_reads?on_conflict=conversation_id,user_id', { method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=minimal' }, body:JSON.stringify({ conversation_id:id, user_id:user.userId, last_read_at:new Date().toISOString() }) });
          return ok({ read:true },origin);
        }
        if (sub === 'claim' && method === 'POST') {
          // "Ambil": PATCH bersyarat, jadi dua orang yang menekan bersamaan tidak saling timpa.
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          if (!(await triageReady(env))) return err('Fitur ambil chat belum tersedia: migrasi database belum diterapkan',503,origin);
          if (found[0].assignee_id === user.userId) return ok(found[0],origin);
          const rows = await api(env,`/crm_conversations?id=eq.${id}&assignee_id=is.null`,{ method:'PATCH', body:JSON.stringify({ assignee_id:user.userId, assigned_at:nowIso(), updated_at:nowIso() }) });
          if (!rows.length) {
            const [cur] = await api(env,`/crm_conversations?id=eq.${id}&select=assignee:app_users!crm_conversations_assignee_id_fkey(nama)&limit=1`);
            return err(`Chat ini sudah diambil ${cur?.assignee?.nama || 'orang lain'}`,409,origin);
          }
          await audit(env,user,'conversation_claimed','conversation',id).catch(() => {});
          return ok(rows[0],origin);
        }
        if (sub === 'attachments' && method === 'POST') {
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          if (!env.CRM_PRIVATE_BUCKET) return err('Penyimpanan privat belum dikonfigurasi',503,origin);
          const form = await request.formData();
          const file = form.get('file');
          if (!file || typeof file.arrayBuffer !== 'function' || file.size < 1 || file.size > 10485760) return err('Lampiran harus 1–10 MB',422,origin);
          // Jenis apa pun boleh (CorelDraw, AI, ZIP… dikirim ke pelanggan sebagai link unduhan).
          // Jenis yang tidak dikenal disimpan sebagai application/octet-stream: tidak pernah
          // dibuka browser sebagai halaman, termasuk "image/x-cdr" yang bukan gambar.
          const mime = storeMime(String(file.type || ''));
          const key = `crm/${id}/${crypto.randomUUID()}`;
          await env.CRM_PRIVATE_BUCKET.put(key, await file.arrayBuffer(), { httpMetadata:{ contentType:mime } });
          let attachmentId = null;
          try {
            const rows = await insert(env,'crm_attachments',{ conversation_id:id, object_key:key, filename:text(file.name,180), mime_type:mime, byte_size:file.size, uploaded_by:user.userId });
            attachmentId = rows[0].id;
            await audit(env,user,'attachment_added','conversation',id,{ attachment_id:attachmentId });
            return respond(rows[0],201,origin);
          } catch(e) {
            if (attachmentId) await api(env,`/crm_attachments?id=eq.${attachmentId}`,{ method:'DELETE' }).catch(() => {});
            await env.CRM_PRIVATE_BUCKET.delete(key).catch(() => {});
            throw e;
          }
        }
        if (sub === 'notes' && method === 'POST') {
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          const body = await read(request); const note = text(body?.body,4000);
          if (!note) return err('Catatan wajib diisi',422,origin);
          // @mention: id dipilih di UI, divalidasi di sini. Sebelum migrasi kolaborasi
          // kolom mentions belum ada — catatan tetap tersimpan, mention diabaikan.
          let mentions = [];
          if (body?.mentions !== undefined && await collabReady(env)) {
            if (!Array.isArray(body.mentions) || body.mentions.length > 10 || !body.mentions.every(uuid)) return err('Mention tidak valid (maksimal 10 orang)',422,origin);
            mentions = [...new Set(body.mentions)];
            if (mentions.length) {
              const found = await api(env,`/app_users?id=in.(${mentions.join(',')})&active=eq.true&select=id,roles(permissions)`);
              const reachable = new Set(found.filter(u => canView(u.roles?.permissions)).map(u => u.id));
              if (!mentions.every(m => reachable.has(m))) return err('Ada orang yang disebut tidak aktif atau tidak punya akses CRM',422,origin);
            }
          }
          const rows = await insert(env,'crm_notes',{ conversation_id:id, body:note, created_by:user.userId, ...(mentions.length ? { mentions } : {}) });
          await audit(env,user,'note_added','conversation',id,mentions.length ? { mentions } : {});
          const notify = mentions.filter(m => m !== user.userId);
          if (notify.length) {
            const title = `${user.nama || 'Rekan'} menyebut Anda`, preview = note.slice(0,120);
            await insert(env,'notifications',notify.map(user_id => ({ user_id, title, body:preview, type:'crm_mention', ref_id:`${id}@note:${rows[0].id}`, read:false }))).catch(() => {});
            const subs = await api(env,`/push_subscriptions?user_id=in.(${notify.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`).catch(() => []);
            if (subs.length) await push(subs,{ title, body:preview, tag:`crm-mention-${rows[0].id}`, url:`https://crm.lacosindonesia.com/#inbox?c=${id}` },env,sbFetch,{ app:'crm' }).catch(() => {});
          }
          return respond(rows[0],201,origin);
        }
        if (!sub && method === 'GET') {
          // Halaman terbaru dulu. Dulu urut naik + limit 200 = chat panjang hanya
          // menampilkan 200 pesan TERTUA dan pesan baru tidak pernah muncul.
          const before = url.searchParams.get('before');
          if (before !== null && (!TIMESTAMP.test(before) || !Number.isFinite(Date.parse(before)))) return err('Kursor tidak valid',422,origin);
          const older = before ? `&created_at=lt.${encodeURIComponent(before)}` : '';
          const [messages, notes, attachments] = await Promise.all([
            // attachment_id/media_type: lampiran pesan media (provider_payload), untuk ditampilkan di gelembung.
            api(env,`/crm_messages?conversation_id=eq.${id}${older}&select=id,direction,kind,body,status,created_at,via:provider_payload->>provider,attachment_id:provider_payload->>attachment_id,media_type:provider_payload->>media_type,error:provider_payload->>error,error_code:provider_payload->>error_code&order=created_at.desc,id.desc&limit=${THREAD_PAGE+1}`),
            api(env,`/crm_notes?conversation_id=eq.${id}${older}&select=*,author:app_users!crm_notes_created_by_fkey(nama)&order=created_at.desc,id.desc&limit=${THREAD_PAGE+1}`),
            before ? null : api(env,`/crm_attachments?conversation_id=eq.${id}&select=id,filename,mime_type,byte_size,created_at&order=created_at.asc&limit=200`),
          ]);
          // reply: jalur balas + jendela 24 jam, dinilai sama dengan rute kirim (halaman terbaru saja).
          const reply = before ? null : await replyFor(env, found[0]).catch(() => null);
          return ok({ conversation:found[0], ...threadPage(messages, notes), ...(attachments ? { attachments } : {}), ...(reply ? { reply } : {}) },origin);
        }
        if (!sub && method === 'PATCH') {
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          const body = await read(request); const update = {};
          if (body?.status !== undefined) {
            if (!['open','closed'].includes(body.status)) return err('Status tidak valid',422,origin);
            update.status = body.status;
          }
          if (body?.assignee_id !== undefined) {
            if (body.assignee_id && !uuid(body.assignee_id)) return err('Penanggung jawab tidak valid',422,origin);
            if (body.assignee_id) {
              const users = await api(env,`/app_users?id=eq.${body.assignee_id}&select=id,active&limit=1`);
              if (!users[0] || users[0].active === false) return err('Pengguna tidak aktif',422,origin);
            }
            update.assignee_id = body.assignee_id || null;
          }
          // Triase (migrasi crm_inbox_triase). "Sudah dibalas", "menunggu pelanggan",
          // dan "selesai" menutup giliran pelanggan (handled_at); pesan masuk berikutnya
          // membuka giliran baru dengan sendirinya.
          const triageKeys = ['snoozed_until','waiting_customer','handled'].filter(k => body?.[k] !== undefined);
          const triage = triageKeys.length || update.assignee_id !== undefined || update.status === 'closed' ? await triageReady(env) : false;
          if (triageKeys.length && !triage) return err('Fitur triase belum tersedia: migrasi database belum diterapkan',503,origin);
          let handledVia = null;
          if (body?.snoozed_until !== undefined) {
            const snooze = snoozeValue(body.snoozed_until);
            if (snooze.error) return err(snooze.error,422,origin);
            update.snoozed_until = snooze.until; update.snoozed_at = snooze.until ? nowIso() : null;
          }
          if (body?.waiting_customer !== undefined) {
            if (typeof body.waiting_customer !== 'boolean') return err('waiting_customer harus true/false',422,origin);
            update.waiting_customer_at = body.waiting_customer ? nowIso() : null;
            if (body.waiting_customer) handledVia = 'waiting_customer';
          }
          if (body?.handled !== undefined) {
            if (body.handled !== true) return err('handled hanya bisa true',422,origin);
            handledVia = 'handled';
          }
          if (triage && update.status === 'closed') handledVia = handledVia || 'closed';
          if (triage && update.assignee_id !== undefined) update.assigned_at = update.assignee_id ? nowIso() : null;
          let handled = [];
          if (handledVia) {
            const since = await waitingSince({ get:(p) => api(env,p) }, found[0]);
            update.handled_at = nowIso();
            handled = await handledAudits(env, user, [{ id, waiting_since:since }], update.handled_at, handledVia);
          }
          if (body?.labels !== undefined) {
            if (!Array.isArray(body.labels) || body.labels.length > 12) return err('Label tidak valid',422,origin);
            update.labels = [...new Set(body.labels.map(v => text(v,32)).filter(Boolean))];
          }
          if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
          update.updated_at = new Date().toISOString();
          const rows = await patch(env,'crm_conversations',id,update);
          await audit(env,user,'conversation_updated','conversation',id,update);
          if (handled.length) await insert(env,'crm_audit',handled).catch(() => {});
          return ok(rows[0],origin);
        }
      }
      // Foto profil WhatsApp (avatars.js, lewat Whapi). Peta nomor → versi; versi ikut di URL
      // gambar, jadi gambarnya di-cache permanen oleh browser. Tabel belum ada = {}. Permintaan ini
      // sekaligus menjalankan satu putaran pengambilan di latar belakang (jeda & kuota di avatars.js).
      if (path === '/crm/avatars' && method === 'GET') {
        ctx?.waitUntil?.(avatars({ sbFetch, env }).catch(e => console.warn('[crm-avatars]', String(e?.message || e).slice(0,200))));
        const rows = await api(env,'/crm_avatars?status=eq.ok&select=phone_norm,version&limit=10000').catch(() => []);
        return ok({ avatars:Object.fromEntries(rows.map(r => [r.phone_norm, r.version])) },origin);
      }
      const avatarMatch = path.match(/^\/crm\/avatars\/(62[0-9]{8,13})$/);
      if (avatarMatch && method === 'GET') {
        const object = env.CRM_PRIVATE_BUCKET ? await env.CRM_PRIVATE_BUCKET.get(avatarKey(avatarMatch[1])) : null;
        if (!object) return err('Foto profil tidak ada',404,origin);
        const type = object.httpMetadata?.contentType;
        return new Response(object.body,{ headers:{ 'Content-Type':AVATAR_MIME.includes(type) ? type : 'application/octet-stream',
          'Cache-Control':'private, max-age=31536000, immutable', 'X-Content-Type-Options':'nosniff',
          'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Credentials':'true' } });
      }
      const attMatch = path.match(/^\/crm\/attachments\/([0-9a-f-]+)$/i);
      if (attMatch && method === 'GET') {
        if (!uuid(attMatch[1])) return err('ID tidak valid',422,origin);
        if (!env.CRM_PRIVATE_BUCKET) return err('Penyimpanan privat belum dikonfigurasi',503,origin);
        const rows = await api(env,`/crm_attachments?id=eq.${attMatch[1]}&limit=1`);
        if (!rows.length) return err('Lampiran tidak ditemukan',404,origin);
        const object = await env.CRM_PRIVATE_BUCKET.get(rows[0].object_key);
        if (!object) return err('Berkas tidak ditemukan',404,origin);
        const filename = rows[0].filename || 'lampiran';
        const asciiName = filename.replace(/[^\x20-\x7e]|["\\]/g,'_');
        return new Response(object.body,{ headers:{ 'Content-Type':rows[0].mime_type, 'Content-Disposition':`attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`, 'Cache-Control':'private, no-store', ...{ 'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true',
          // CRM mengambil lampiran sebagai blob (gelembung media) dan butuh nama berkasnya.
          'Access-Control-Expose-Headers':'Content-Disposition' } } });
      }
      if (path === '/crm/erp-quotes/pending' && method === 'GET') {
        const { skipped } = await importErpQuotes(env);
        const items = moneyOk(user) ? skipped : skipped.map(x => without(x, ['total']));
        return ok({ items, count:skipped.length },origin);
      }
      if (path === '/crm/opportunities' && method === 'GET') {
        await syncFromErp(env).catch(e => console.warn('[crm] sync ERP gagal', String(e?.message || e).slice(0,200)));
        const rows = await api(env,`/crm_opportunities?select=${OPPORTUNITY_SELECT}&order=updated_at.desc&limit=300`);
        return ok(moneyOk(user) ? rows : rows.map(noAmount),origin);
      }
      if (path === '/crm/opportunities' && method === 'POST') {
        if (!can(user,'crm:pipeline_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request); const phone = normalizeCrmPhone(body?.phone);
        const title = text(body?.title,200);
        if (!phone || !title) return err('Nomor dan judul wajib valid',422,origin);
        const contact = (await contacts(env)).find(c => c.phone_norm === phone);
        if (!contact) return err('Kontak ERP tidak ditemukan',422,origin);
        if (contact.ambiguous) return err('Kontak ambigu; perbaiki data pelanggan/lead sebelum membuat peluang',409,origin);
        const details = opportunityDetails(body);
        if (details.error) return err(details.error,422,origin);
        delete details.out.lost_reason;
        let rows;
        try { rows = await insert(env,'crm_opportunities',{ phone_norm:phone, lead_id:contact.leads[0]?.id || null, customer_id:contact.customers[0]?.id || null, title,
          amount_estimate:moneyOk(user) ? Number(body?.amount_estimate)||0 : 0, owner_id:user.userId, created_by:user.userId, ...details.out }); }
        catch (e) { if (detailsMissing(e)) return err('Detail peluang belum tersedia: migrasi database belum diterapkan',503,origin); throw e; }
        await audit(env,user,'opportunity_created','opportunity',rows[0].id);
        return respond(moneyOk(user) ? rows[0] : noAmount(rows[0]),201,origin);
      }
      const oppMatch = path.match(/^\/crm\/opportunities\/([0-9a-f-]+)(?:\/(convert|activity|erp-order|confirm))?$/i);
      if (oppMatch) {
        const [,id,sub] = oppMatch;
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        if (sub === 'activity' && method === 'GET') {
          const rows = await api(env,`/crm_audit?entity_type=eq.opportunity&entity_id=eq.${id}&select=id,action,details,created_at,actor:app_users!crm_audit_actor_id_fkey(nama)&order=created_at.desc&limit=100`);
          return ok(moneyOk(user) ? rows : rows.map(r => ({ ...r, details:without(r.details, ['amount_estimate','total']) })),origin);
        }
        if (sub === 'erp-order' && method === 'GET') {
          const opp = await api(env,`/crm_opportunities?id=eq.${id}&select=order_id&limit=1`);
          if (!opp[0]?.order_id) return err('Belum ada order ERP untuk peluang ini',404,origin);
          const oid = opp[0].order_id;
          const [orders, items, documents] = await Promise.all([
            api(env,`/orders?id=eq.${oid}&select=*&limit=1`),
            api(env,`/order_items?order_id=eq.${oid}&select=id,tipe,nama,qty,harga_satuan,satuan&order=created_at.asc`),
            api(env,`/order_documents?order_id=eq.${oid}&doc_type=eq.sph&select=id,doc_number,version,status,created_at,sent_at,created_by_name&order=version.desc`),
          ]);
          if (!orders.length) return err('Order ERP tidak ditemukan',404,origin);
          const [order] = await enrichOrdersWithTotals(sbFetch, env, orders);
          const summary = { id:order.id, nomor_order:order.nomor_order, status:order.status, diskon:order.diskon, tax_ppn:order.tax_ppn, deadline:order.deadline,
            created_at:order.created_at, total:order._total, paid:order._paid };
          // Tanpa izin uang: item tanpa harga, tanpa SPH (dokumen harga) — sama dengan ERP.
          if (!moneyOk(user)) return ok({ order:without(summary, ['diskon','total','paid']), items:items.map(i => without(i, ['harga_satuan'])), documents:[] },origin);
          return ok({ order:summary, items, documents },origin);
        }
        if (!can(user,'crm:pipeline_manage')) return err('Akses ditolak',403,origin);
        if (sub === 'erp-order' && method === 'POST') {
          if (!moneyOk(user)) return err('Membuat penawaran butuh izin penjualan (harga & diskon)',403,origin);
          const found = await api(env,`/crm_opportunities?id=eq.${id}&select=id,title,stage,order_id,customer_id,lead_id,phone_norm&limit=1`);
          if (!found.length) return err('Peluang tidak ditemukan',404,origin);
          const opp = found[0];
          if (opp.order_id) return err('Peluang ini sudah punya order ERP',409,origin);
          if (opp.stage === 'lost') return err('Peluang gagal tidak bisa diberi penawaran',409,origin);
          const { out, error } = await orderInput(env, await read(request));
          if (error) return err(error,422,origin);
          try {
            const customer = await resolveCustomer(env, opp);
            const order = await erpCall('orders','/orders','POST',{ customer_id:customer.id, customer_nama:customer.nama, customer_telp:customer.telepon || opp.phone_norm,
              status:'draft', order_type:'design_prod', catatan:opp.title, diskon:out.discount_pct, tax_ppn:out.ppn }, env, undefined, user, ctx);
            const dropOrder = () => api(env,`/orders?id=eq.${order.id}&status=eq.draft`,{ method:'DELETE' }).catch(() => {});
            try { for (const item of out.items) await erpCall('orderItems',`/orders/${order.id}/items`,'POST',item, env, order.id); }
            catch (e) { await dropOrder(); throw e; }
            // Tautkan hanya kalau belum ada yang menautkan duluan (dua CS bersamaan).
            const linked = await api(env,`/crm_opportunities?id=eq.${id}&order_id=is.null`,{ method:'PATCH', body:JSON.stringify({ order_id:order.id, customer_id:customer.id,
              stage:opp.stage === 'prospect' ? 'quote' : opp.stage, amount_estimate:out.total, updated_at:nowIso() }) });
            if (!linked.length) { await dropOrder(); return err('Peluang ini baru saja ditautkan ke order lain; muat ulang',409,origin); }
            await markLead(env,opp.lead_id,'new','contacted');
            await audit(env,user,'erp_order_created','opportunity',id,{ order_id:order.id, nomor_order:order.nomor_order, total:out.total, items:out.items.length });
            return respond({ order_id:order.id, nomor_order:order.nomor_order, total:out.total },201,origin);
          } catch (e) { const r = erpFail(e, origin); if (r) return r; throw e; }
        }
        if (sub === 'confirm' && method === 'POST') {
          const found = await api(env,`/crm_opportunities?id=eq.${id}&select=id,stage,order_id,lead_id,erp_order:orders(status,nomor_order)&limit=1`);
          if (!found.length) return err('Peluang tidak ditemukan',404,origin);
          const opp = found[0];
          if (!opp.order_id) return err('Buat penawaran (draft order ERP) dulu',409,origin);
          if (!ERP_OPEN.includes(opp.erp_order?.status)) return err('Order ERP sudah tidak di tahap penawaran',409,origin);
          try { await erpCall('orders',`/orders/${opp.order_id}`,'PUT',{ status:'confirmed' }, env, opp.order_id, user, ctx); }
          catch (e) { const r = erpFail(e, origin); if (r) return r; throw e; }
          await api(env,`/crm_opportunities?id=eq.${id}`,{ method:'PATCH', body:JSON.stringify({ stage:'deal', updated_at:nowIso() }) });
          await markLead(env,opp.lead_id,null,'converted');
          await audit(env,user,'deal_confirmed','opportunity',id,{ order_id:opp.order_id, nomor_order:opp.erp_order?.nomor_order });
          return ok({ order_id:opp.order_id, nomor_order:opp.erp_order?.nomor_order, stage:'deal' },origin);
        }
        if (sub === 'convert' && method === 'POST') {
          try {
            const result = await api(env,'/rpc/crm_convert_opportunity',{ method:'POST',body:JSON.stringify({ p_id:id,p_actor:user.userId }) });
            // The order already exists at this point; a failed lookup must not turn into a 500.
            const order = uuid(result) ? await api(env,`/orders?id=eq.${result}&select=nomor_order&limit=1`).catch(() => []) : [];
            return ok({ order_id:result, nomor_order:order[0]?.nomor_order || null },origin);
          } catch (e) {
            const expected = ['Peluang tidak ditemukan','Peluang gagal tidak dapat dijadikan order',
              'Nomor pelanggan berubah; periksa tautan kontak',
              'Nomor cocok ke beberapa pelanggan; tautkan pelanggan secara manual',
              'Pelanggan atau lead diperlukan'];
            const message = expected.find(value => String(e.message).includes(value));
            if (message) return err(message,409,origin);
            throw e;
          }
        }
        if (!sub && method === 'PATCH') {
          const body = await read(request); const update = {};
          if (body?.stage !== undefined) {
            if (!['prospect','quote','negotiation','lost'].includes(body.stage)) return err('Tahap tidak valid',422,origin);
            update.stage = body.stage;
          }
          if (body?.title !== undefined) {
            update.title = text(body.title,200);
            if (!update.title) return err('Judul wajib diisi',422,origin);
          }
          // Tanpa izin uang, estimasi nilai tidak terlihat — kiriman klien diabaikan, bukan menimpa nilai lama.
          if (body?.amount_estimate !== undefined && moneyOk(user)) {
            const amount = Number(body.amount_estimate);
            if (!Number.isFinite(amount) || amount < 0) return err('Estimasi nilai tidak valid',422,origin);
            update.amount_estimate = amount;
          }
          const details = opportunityDetails(body);
          if (details.error) return err(details.error,422,origin);
          Object.assign(update, details.out);
          if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
          const current = await api(env,`/crm_opportunities?id=eq.${id}&select=*,erp_order:orders(status,nomor_order)&limit=1`);
          if (!current.length) return err('Peluang tidak ditemukan',404,origin);
          const linkedOpen = current[0].order_id && ERP_OPEN.includes(current[0].erp_order?.status);
          if (current[0].order_id && !linkedOpen) return err('Peluang sudah menjadi order',409,origin);
          // With the details migration live, "Gagal" needs a reason and leaving it clears the reason.
          if (update.stage && (await features(env)).opportunity_details) {
            if (update.stage === 'lost' && !(update.lost_reason ?? current[0].lost_reason)) return err('Alasan gagal wajib diisi',422,origin);
            if (update.stage !== 'lost') update.lost_reason = null;
          }
          // Gagal = draft order ERP-nya ikut dibatalkan, lewat jalur status ERP.
          if (linkedOpen && update.stage === 'lost') {
            try { await erpCall('orders',`/orders/${current[0].order_id}`,'PUT',{ status:'cancelled' }, env, current[0].order_id, user, ctx); }
            catch (e) { const r = erpFail(e, origin); if (r) return r; throw e; }
            update.erp_order_cancelled = current[0].erp_order.nomor_order;
          }
          const cancelled = update.erp_order_cancelled; delete update.erp_order_cancelled;
          let rows;
          try { rows = await patch(env,'crm_opportunities',id,{ ...update,updated_at:new Date().toISOString() }); }
          catch (e) { if (detailsMissing(e)) return err('Detail peluang belum tersedia: migrasi database belum diterapkan',503,origin); throw e; }
          await audit(env,user,update.stage && Object.keys(update).length === 1 ? 'opportunity_stage_changed' : 'opportunity_updated','opportunity',id,{ ...update, ...(cancelled ? { erp_order_cancelled:cancelled } : {}) });
          return ok(moneyOk(user) ? rows[0] : noAmount(rows[0]),origin);
        }
      }
      if (path === '/crm/templates' && method === 'GET') return ok(await api(env,'/crm_templates?select=*&order=created_at.desc'),origin);
      if (path === '/crm/templates/sync' && method === 'POST') {
        // Baca template dari WABA nomor kantor (hanya-baca di sisi Meta; tidak mengirim apa pun).
        if (!can(user,'crm:inbox_manage') && !can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
        if (!(await waTemplatesReady(env))) return err('Template WhatsApp belum tersedia: migrasi database belum diterapkan',503,origin);
        if (!dualhookReady(env)) return err('Kanal WhatsApp kantor (Dualhook) belum siap',503,origin);
        try {
          const result = await syncWaTemplates(env, api, { list:waTemplateList });
          await audit(env,user,'wa_templates_synced','template',null,result).catch(() => {});
          return ok(result,origin);
        } catch (e) {
          if (e instanceof TemplateSyncError) return err(e.message,502,origin);
          throw e;
        }
      }
      if (path === '/crm/templates' && method === 'POST') {
        if (!can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request); const name = text(body?.name,120); const content = text(body?.body,4096);
        if (!name || !content) return err('Nama dan isi template wajib diisi',422,origin);
        const rows = await insert(env,'crm_templates',{ name,body:content,language:'id',created_by:user.userId });
        await audit(env,user,'template_created','template',rows[0].id);
        return respond(rows[0],201,origin);
      }
      if (path === '/crm/quick-replies' || path.startsWith('/crm/quick-replies/')) {
        // Shared team snippets. Until 20261008104009 is applied the table is missing;
        // reads report "unavailable" instead of failing the Inbox.
        const missing = (e) => { const m = String(e?.message || ''); return /crm_quick_replies/.test(m) && /could not find the table|does not exist/i.test(m); };
        const unavailable = () => err('Balasan cepat belum tersedia: migrasi database belum diterapkan',503,origin);
        const fields = (body, partial) => {
          const out = {};
          if (body?.shortcut !== undefined || !partial) {
            out.shortcut = text(body?.shortcut,40).toLowerCase().replace(/^\/+/,'');
            if (!/^[a-z0-9_-]{1,32}$/.test(out.shortcut)) return { error:'Pintasan 1–32 karakter: huruf kecil, angka, - atau _' };
          }
          if (body?.body !== undefined || !partial) {
            out.body = text(body?.body,4096);
            if (!out.body) return { error:'Isi balasan wajib diisi' };
          }
          if (!Object.keys(out).length) return { error:'Tidak ada perubahan' };
          return { out };
        };
        const write = async (task) => {
          try { return await task(); }
          catch (e) {
            if (missing(e)) return unavailable();
            if (/duplicate key|23505/.test(String(e?.message || ''))) return err('Pintasan sudah dipakai balasan lain',409,origin);
            throw e;
          }
        };
        if (path === '/crm/quick-replies' && method === 'GET') {
          try { return ok({ available:true, items:await api(env,'/crm_quick_replies?select=id,shortcut,body,updated_at&order=shortcut.asc&limit=500') },origin); }
          catch (e) { if (missing(e)) return ok({ available:false, items:[] },origin); throw e; }
        }
        if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
        if (path === '/crm/quick-replies' && method === 'POST') {
          const { out, error } = fields(await read(request), false);
          if (error) return err(error,422,origin);
          return write(async () => {
            const rows = await insert(env,'crm_quick_replies',{ ...out, created_by:user.userId });
            await audit(env,user,'quick_reply_created','quick_reply',rows[0].id,{ shortcut:out.shortcut });
            return respond(rows[0],201,origin);
          });
        }
        const qrId = path.slice('/crm/quick-replies/'.length);
        if (!uuid(qrId)) return err('ID tidak valid',422,origin);
        if (method === 'PATCH') {
          const { out, error } = fields(await read(request), true);
          if (error) return err(error,422,origin);
          return write(async () => {
            const rows = await patch(env,'crm_quick_replies',qrId,{ ...out, updated_at:new Date().toISOString() });
            if (!rows.length) return err('Balasan cepat tidak ditemukan',404,origin);
            await audit(env,user,'quick_reply_updated','quick_reply',qrId,out.shortcut ? { shortcut:out.shortcut } : {});
            return ok(rows[0],origin);
          });
        }
        if (method === 'DELETE') {
          return write(async () => {
            const rows = await api(env,`/crm_quick_replies?id=eq.${qrId}`,{ method:'DELETE' });
            if (!rows.length) return err('Balasan cepat tidak ditemukan',404,origin);
            await audit(env,user,'quick_reply_deleted','quick_reply',qrId,{ shortcut:rows[0].shortcut });
            return ok({ deleted:true },origin);
          });
        }
      }
      // ── Follow-up: baris staff_tasks ERP dengan entity CRM ──────────────
      if (path === '/crm/tasks' && method === 'GET') {
        const scope = url.searchParams.get('scope'), status = url.searchParams.get('status') || 'open';
        let q = `/staff_tasks?entity_type=in.(${Object.keys(TASK_ENTITIES).join(',')})&select=*,assignee:app_users!staff_tasks_assigned_user_id_fkey(nama)`;
        q += status === 'done' ? '&status=eq.done&order=completed_at.desc.nullslast&limit=100' : '&status=neq.done&order=due_at.asc.nullslast,created_at.desc&limit=500';
        if (scope === 'mine') q += `&assigned_user_id=eq.${user.userId}`;
        const tasks = await api(env,q);
        const byType = {};
        tasks.forEach(t => (byType[t.entity_type] ||= new Set()).add(t.entity_id));
        const lookup = {};
        await Promise.all(Object.entries(byType).map(async ([type, ids]) => {
          const meta = TASK_ENTITIES[type];
          const rows = await api(env,`/${meta.table}?id=in.(${[...ids].filter(uuid).join(',')})&select=${meta.fields}`);
          rows.forEach(r => { lookup[`${type}:${r.id}`] = r; });
        }));
        return ok(tasks.map(t => {
          const r = lookup[`${t.entity_type}:${t.entity_id}`];
          const phone = r ? (r.phone_norm || normalizeCrmPhone(r.whatsapp || r.telepon)) : null;
          return { ...t, entity:r ? { type:t.entity_type, id:t.entity_id, phone_norm:phone, title:r.title || null, name:r.nama || null } : null };
        }),origin);
      }
      if (path === '/crm/tasks' && method === 'POST') {
        if (!canWork(user)) return err('Akses ditolak',403,origin);
        const body = await read(request);
        const meta = TASK_ENTITIES[body?.entity_type];
        if (!meta || !uuid(body?.entity_id)) return err('Follow-up harus terkait chat, peluang, atau kontak',422,origin);
        const title = text(body?.title,200);
        if (!title) return err('Judul follow-up wajib diisi',422,origin);
        if (body?.due_at && !Number.isFinite(Date.parse(body.due_at))) return err('Waktu follow-up tidak valid',422,origin);
        const exists = await api(env,`/${meta.table}?id=eq.${body.entity_id}&select=id&limit=1`);
        if (!exists.length) return err('Data terkait tidak ditemukan',404,origin);
        const assignee = body?.assigned_user_id || user.userId;
        if (!uuid(assignee)) return err('Penanggung jawab tidak valid',422,origin);
        if (assignee !== user.userId) {
          const u = await api(env,`/app_users?id=eq.${assignee}&select=id,active&limit=1`);
          if (!u[0] || u[0].active === false) return err('Pengguna tidak aktif',422,origin);
        }
        const rows = await insert(env,'staff_tasks',{ entity_type:body.entity_type, entity_id:body.entity_id, title, description:text(body?.description,2000) || null,
          assigned_user_id:assignee, priority:['low','normal','high'].includes(body?.priority) ? body.priority : 'normal', status:'todo', due_at:body?.due_at || null, created_by:user.userId });
        await audit(env,user,'task_created',body.entity_type === 'crm_opportunity' ? 'opportunity' : 'task',body.entity_type === 'crm_opportunity' ? body.entity_id : rows[0].id,{ task_id:rows[0].id, title, due_at:body?.due_at || null });
        return respond(rows[0],201,origin);
      }
      const taskMatch = path.match(/^\/crm\/tasks\/([0-9a-f-]+)$/i);
      if (taskMatch && method === 'PATCH') {
        if (!canWork(user)) return err('Akses ditolak',403,origin);
        const id = taskMatch[1];
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        const current = await api(env,`/staff_tasks?id=eq.${id}&limit=1`);
        // ERP order tasks stay in the ERP: CRM only edits its own follow-ups.
        if (!current.length || !TASK_ENTITIES[current[0].entity_type]) return err('Follow-up tidak ditemukan',404,origin);
        const body = await read(request); const update = {};
        if (body?.status !== undefined) {
          if (!['todo','done'].includes(body.status)) return err('Status tidak valid',422,origin);
          update.status = body.status; update.completed_at = body.status === 'done' ? new Date().toISOString() : null;
        }
        if (body?.title !== undefined) { update.title = text(body.title,200); if (!update.title) return err('Judul follow-up wajib diisi',422,origin); }
        if (body?.description !== undefined) update.description = text(body.description,2000) || null;
        if (body?.due_at !== undefined) {
          if (body.due_at && !Number.isFinite(Date.parse(body.due_at))) return err('Waktu follow-up tidak valid',422,origin);
          update.due_at = body.due_at || null;
        }
        if (body?.assigned_user_id !== undefined) {
          if (!uuid(body.assigned_user_id)) return err('Penanggung jawab tidak valid',422,origin);
          const u = await api(env,`/app_users?id=eq.${body.assigned_user_id}&select=id,active&limit=1`);
          if (!u[0] || u[0].active === false) return err('Pengguna tidak aktif',422,origin);
          update.assigned_user_id = body.assigned_user_id;
        }
        if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
        const rows = await patch(env,'staff_tasks',id,{ ...update,updated_at:new Date().toISOString() });
        const t = current[0];
        if (update.status) await audit(env,user,update.status === 'done' ? 'task_done' : 'task_reopened',t.entity_type === 'crm_opportunity' ? 'opportunity' : 'task',t.entity_type === 'crm_opportunity' ? t.entity_id : id,{ task_id:id, title:t.title });
        return ok(rows[0],origin);
      }

      // ── Lead baru dari CRM, langsung ke tabel leads ERP ──────────────────
      if (path === '/crm/leads/summary' && method === 'GET') {
        const rows = await api(env,'/leads?status=eq.new&select=id,created_at&order=created_at.asc&limit=1000');
        const staleBefore = new Date(Date.now() - LEAD_STALE_MS).toISOString();
        return ok({ new_count:rows.length, oldest_new_at:rows[0]?.created_at || null, stale_count:rows.filter(r => r.created_at && r.created_at < staleBefore).length },origin);
      }
      const leadMatch = path.match(/^\/crm\/leads\/([0-9a-f-]+)$/i);
      if (leadMatch && method === 'PATCH') {
        if (!canWork(user)) return err('Akses ditolak',403,origin);
        const id = leadMatch[1];
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        const body = await read(request);
        if (body?.status === 'converted') return err('Status "jadi pelanggan" hanya lewat konversi peluang',422,origin);
        if (!['new','contacted','closed'].includes(body?.status)) return err('Status lead tidak valid',422,origin);
        const current = await api(env,`/leads?id=eq.${id}&select=id,status,catatan&limit=1`);
        if (!current.length) return err('Lead tidak ditemukan',404,origin);
        const update = { status:body.status, updated_at:new Date().toISOString() };
        const note = text(body?.catatan,2000);
        if (note) {
          const stamp = new Intl.DateTimeFormat('id-ID',{ timeZone:'Asia/Jakarta', dateStyle:'short', timeStyle:'short' }).format(new Date());
          update.catatan = `${current[0].catatan ? `${current[0].catatan}\n` : ''}[${stamp} · ${text(user.nama || user.email,60) || 'CRM'}] ${note}`.slice(-8000);
        }
        const rows = await patch(env,'leads',id,update);
        await audit(env,user,'lead_status_changed','lead',id,{ from:current[0].status, to:body.status });
        return ok(rows[0],origin);
      }
      const phoneMatch = path.match(/^\/crm\/customers\/([^/]+)\/phone$/);
      if (phoneMatch && method === 'PATCH') {
        if (!canWork(user)) return err('Akses ditolak',403,origin);
        const body = await read(request);
        const source = ['manual','chat'].includes(body?.source) ? body.source : 'manual';
        const r = await setCustomerPhone(env,user,phoneMatch[1],body?.phone,{ source, replace:body?.replace === true });
        if (r.error) return err(r.error,r.status,origin);
        return ok({ customer:r.customer, phone:r.phone, contact_key:r.phone, orders_filled:r.orders_filled },origin);
      }
      // Impor kontak HP: CS sudah meninjau tiap pasangan di browser; file aslinya tidak pernah dikirim.
      if (path === '/crm/customers/phones' && method === 'POST') {
        if (!canWork(user)) return err('Akses ditolak',403,origin);
        const body = await read(request);
        const items = Array.isArray(body?.items) ? body.items : [];
        if (!items.length || items.length > 100) return err('Kirim 1–100 pasangan pelanggan dan nomor',422,origin);
        const rows = await contacts(env), claimed = new Map(), results = [];
        for (const item of items) {
          const phone = normalizeCrmPhone(item?.phone);
          if (phone && claimed.has(phone) && claimed.get(phone) !== item?.customer_id) {
            results.push({ customer_id:item?.customer_id ?? null, ok:false, error:'Nomor ini dipakai baris lain di impor yang sama' });
            continue;
          }
          const r = await setCustomerPhone(env,user,item?.customer_id,item?.phone,{ source:'import', rows });
          if (r.error) { results.push({ customer_id:item?.customer_id ?? null, ok:false, error:r.error }); continue; }
          claimed.set(r.phone, item.customer_id);
          results.push({ customer_id:item.customer_id, ok:true, phone:r.phone, orders_filled:r.orders_filled });
        }
        return ok({ saved:results.filter(r => r.ok).length, failed:results.filter(r => !r.ok).length, results },origin);
      }
      if (path === '/crm/leads' && method === 'POST') {
        if (!canWork(user)) return err('Akses ditolak',403,origin);
        const body = await read(request);
        const nama = text(body?.nama,120), phone = normalizeCrmPhone(body?.whatsapp);
        if (!nama) return err('Nama wajib diisi',422,origin);
        if (!phone) return err('Nomor WhatsApp tidak valid (contoh 0812xxxxxxx)',422,origin);
        const existing = (await contacts(env)).find(c => c.phone_norm === phone);
        if (existing) return err(`Nomor sudah terdaftar atas nama ${existing.name}`,409,origin);
        // Consent is never implied by a CS entry; opt-in still comes from the customer's own form.
        const rows = await insert(env,'leads',{ nama, whatsapp:phone, brief:text(body?.brief,2000) || null, catatan:text(body?.catatan,2000) || null, status:'new', marketing_opt_in:false });
        await audit(env,user,'lead_created','lead',rows[0].id,{ phone });
        return respond({ ...rows[0], contact_key:phone },201,origin);
      }

      // ── Laporan ──────────────────────────────────────────────────────────
      if (path === '/crm/reports' && method === 'GET') {
        if (!moneyOk(user)) return err('Laporan CRM berisi angka penjualan; butuh izin penjualan atau keuangan',403,origin);
        const days = Math.min(Math.max(parseInt(url.searchParams.get('days'),10) || 30,7),365);
        const now = Date.now(), since = new Date(now - days*864e5).toISOString();
        const feat = await features(env);
        await syncFromErp(env).catch(e => console.warn('[crm] sync ERP gagal', String(e?.message || e).slice(0,200)));
        const [opps, events, convs, tasks] = await Promise.all([
          allRows(env,'crm_opportunities',`id,title,stage,amount_estimate,owner_id,created_at,updated_at,order_id,erp_order:orders(status,nomor_order)${feat.opportunity_details?',source,lost_reason,expected_close_date':''},owner:app_users!crm_opportunities_owner_id_fkey(nama)`),
          allRows(env,'crm_audit','action,entity_id,details,created_at',`&entity_type=eq.opportunity&created_at=gte.${since}&action=in.(${[...WON_ACTIONS,'lost_from_erp','opportunity_stage_changed','opportunity_updated'].join(',')})&order=created_at.asc`),
          feat.inbox_triage ? inboxRows(env, user.userId, 0).then(r => r.rows)
            : feat.inbox_reads ? api(env,'/rpc/crm_inbox_list',{ method:'POST', body:JSON.stringify({ p_user:user.userId, p_limit:500 }) }) : api(env,'/crm_conversations?select=id,status,assignee_id&limit=500'),
          api(env,`/staff_tasks?entity_type=in.(${Object.keys(TASK_ENTITIES).join(',')})&status=neq.done&select=id,due_at,assigned_user_id,entity_type,entity_id,assignee:app_users!staff_tasks_assigned_user_id_fkey(nama)&limit=1000`),
        ]);
        const amount = (o) => Number(o?.amount_estimate) || 0;
        const byId = new Map(opps.map(o => [o.id,o]));
        const won = new Map(), lost = new Map();
        for (const e of events) {
          if (WON_ACTIONS.includes(e.action)) won.set(e.entity_id,e.created_at);
          else if (e.action === 'lost_from_erp' || e.details?.stage === 'lost') lost.set(e.entity_id,e.created_at);
          else if (e.details?.stage) lost.delete(e.entity_id); // reopened within the period
        }
        for (const id of won.keys()) lost.delete(id);
        const open = opps.filter(o => ['prospect','quote','negotiation'].includes(o.stage));
        const stagesOut = ['prospect','quote','negotiation','deal','lost'].map(stage => {
          const rows = opps.filter(o => o.stage === stage);
          return { stage, count:rows.length, value:rows.reduce((s,o) => s + amount(o),0) };
        });
        const wonRows = [...won.keys()].map(id => byId.get(id)).filter(Boolean);
        const lostRows = [...lost.keys()].map(id => byId.get(id)).filter(Boolean).filter(o => o.stage === 'lost');
        const tally = (rows, key, fallback) => {
          const m = new Map();
          rows.forEach(o => { const k = o[key] || fallback; const cur = m.get(k) || { key:k, count:0, value:0 }; cur.count++; cur.value += amount(o); m.set(k,cur); });
          return [...m.values()].sort((a,b) => b.count - a.count || b.value - a.value);
        };
        const owners = new Map();
        const ownerRow = (o) => { const k = o.owner_id || 'none'; if (!owners.has(k)) owners.set(k,{ owner_id:o.owner_id || null, name:o.owner?.nama || (o.owner_id ? 'Pengguna lain' : 'Tanpa owner'), open:0, open_value:0, won:0, won_value:0, lost:0 }); return owners.get(k); };
        open.forEach(o => { const r = ownerRow(o); r.open++; r.open_value += amount(o); });
        wonRows.forEach(o => { const r = ownerRow(o); r.won++; r.won_value += amount(o); });
        lostRows.forEach(o => { ownerRow(o).lost++; });
        // Weekly trend, oldest first, 8 buckets ending this week (Monday start).
        const monday = new Date(now); monday.setUTCHours(0,0,0,0); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
        const weeks = Array.from({ length:8 },(_,i) => { const start = new Date(monday.getTime() - (7-i)*7*864e5); return { week_start:start.toISOString().slice(0,10), created:0, won:0, won_value:0 }; });
        const bucket = (iso) => { const t = Date.parse(iso); for (let i = weeks.length - 1; i >= 0; i--) if (t >= Date.parse(`${weeks[i].week_start}T00:00:00Z`)) return t < Date.parse(`${weeks[i].week_start}T00:00:00Z`) + 7*864e5 ? weeks[i] : null; return null; };
        opps.forEach(o => { const b = bucket(o.created_at); if (b) b.created++; });
        const allWon = await api(env,`/crm_audit?entity_type=eq.opportunity&action=in.(${WON_ACTIONS.join(',')})&created_at=gte.${weeks[0].week_start}T00:00:00Z&select=entity_id,action,created_at&order=created_at.asc&limit=2000`);
        const wonOnce = new Set();
        allWon.forEach(e => { if (!WON_ACTIONS.includes(e.action) || wonOnce.has(e.entity_id)) return; wonOnce.add(e.entity_id); const b = bucket(e.created_at); if (b) { b.won++; b.won_value += amount(byId.get(e.entity_id)); } });
        // Penawaran = draft order ERP (+ SPH). Nilai pakai rumus total ERP.
        const quoteOpps = opps.filter(o => o.order_id && ERP_OPEN.includes(o.erp_order?.status) && o.stage !== 'lost');
        let quotes = { drafted:{ count:0, value:0 }, waiting:{ count:0, value:0 }, stale:{ count:0, value:0, days:SPH_STALE_DAYS }, top_waiting:[] };
        if (quoteOpps.length) {
          const ids = quoteOpps.map(o => o.order_id).join(',');
          const [orderRows, docs] = await Promise.all([
            api(env,`/orders?id=in.(${ids})&select=*`).then(rows => enrichOrdersWithTotals(sbFetch, env, rows)),
            api(env,`/order_documents?order_id=in.(${ids})&doc_type=eq.sph&select=order_id,doc_number,created_at&order=created_at.desc`),
          ]);
          const totalBy = new Map(orderRows.map(r => [r.id, r]));
          const lastSph = new Map(); docs.forEach(d => { if (!lastSph.has(d.order_id)) lastSph.set(d.order_id, d); });
          const staleCut = new Date(now - SPH_STALE_DAYS*864e5).toISOString();
          const rows = quoteOpps.map(o => { const ord = totalBy.get(o.order_id), sph = lastSph.get(o.order_id);
            return { opportunity_id:o.id, order_id:o.order_id, nomor_order:o.erp_order.nomor_order, status:o.erp_order.status, title:o.title, total:Math.round(ord?._total || 0),
              sph_number:sph?.doc_number || null, sph_at:sph?.created_at || null, days_waiting:sph ? Math.floor((now - Date.parse(sph.created_at))/864e5) : null }; });
          const sum = (list) => list.reduce((s,r) => s + r.total,0);
          const drafted = rows.filter(r => !r.sph_at), waiting = rows.filter(r => r.sph_at), stale = waiting.filter(r => r.sph_at < staleCut);
          quotes = { drafted:{ count:drafted.length, value:sum(drafted) }, waiting:{ count:waiting.length, value:sum(waiting) },
            stale:{ count:stale.length, value:sum(stale), days:SPH_STALE_DAYS }, top_waiting:[...waiting].sort((a,b) => b.total - a.total).slice(0,8) };
        }
        const nowIso = new Date(now).toISOString();
        const overdue = tasks.filter(t => t.due_at && t.due_at < nowIso);
        const overdueBy = new Map(); overdue.forEach(t => { const k = t.assignee?.nama || 'Belum ditugaskan'; overdueBy.set(k,(overdueBy.get(k) || 0) + 1); });
        const openConvs = convs.filter(c => c.status === 'open');
        // Triase: yang menunggu sekarang (dari daftar v2 + tenggat) dan waktu tangani
        // per giliran dari audit conversation_handled (sumber laporan SLA selama belum
        // ada pesan keluar dari CRM).
        let triage = null;
        if (feat.inbox_triage) {
          const waiting = openConvs.filter(c => triageState(c, now).awaiting);
          const late = waiting.filter(c => c.sla_due_at && Date.parse(c.sla_due_at) <= now);
          const handled = await api(env,`/crm_audit?action=eq.conversation_handled&created_at=gte.${since}&select=details,actor_id,actor:app_users!crm_audit_actor_id_fkey(nama)&limit=5000`);
          const userNames = new Map();
          if (waiting.some(c => c.assignee_id)) (await api(env,`/app_users?id=in.(${[...new Set(waiting.map(c => c.assignee_id).filter(Boolean))].join(',')})&select=id,nama`)).forEach(u => userNames.set(u.id,u.nama));
          const agents = new Map();
          const agent = (key, name) => { if (!agents.has(key)) agents.set(key,{ name, awaiting:0, late:0, handled:0, minutes:0, within:0 }); return agents.get(key); };
          waiting.forEach(c => { const a = agent(c.assignee_id || 'none', c.assignee_id ? userNames.get(c.assignee_id) || 'Pengguna lain' : 'Belum ditugaskan'); a.awaiting++; if (late.includes(c)) a.late++; });
          handled.forEach(h => { const a = agent(h.actor_id || 'none', h.actor?.nama || 'Sistem'); a.handled++; a.minutes += Number(h.details?.minutes) || 0; if (h.details?.within) a.within++; });
          const totalMin = handled.reduce((s,h) => s + (Number(h.details?.minutes) || 0),0), within = handled.filter(h => h.details?.within).length;
          triage = { awaiting:waiting.length, late:late.length,
            handled:{ count:handled.length, avg_minutes:handled.length ? Math.round(totalMin/handled.length) : null, within_sla:handled.length ? within/handled.length : null },
            by_agent:[...agents.values()].map(({ minutes, within:w, ...a }) => ({ ...a, avg_minutes:a.handled ? Math.round(minutes/a.handled) : null, within_sla:a.handled ? w/a.handled : null }))
              .sort((a,b) => b.late - a.late || b.awaiting - a.awaiting || b.handled - a.handled) };
        }
        return ok({
          days, since, generated_at:nowIso, features:feat,
          pipeline:{ open_count:open.length, open_value:open.reduce((s,o) => s + amount(o),0), stages:stagesOut,
            quiet_count:open.filter(o => Date.parse(o.updated_at) < now - QUIET_DAYS*864e5 && !tasks.some(t => t.entity_type === 'crm_opportunity' && t.entity_id === o.id)).length },
          period:{
            created:opps.filter(o => o.created_at >= since).length,
            won:wonRows.length, won_value:wonRows.reduce((s,o) => s + amount(o),0),
            lost:lostRows.length, win_rate:wonRows.length + lostRows.length ? wonRows.length / (wonRows.length + lostRows.length) : null,
          },
          lost_reasons:feat.opportunity_details ? tally(lostRows,'lost_reason','Tanpa alasan') : null,
          sources:feat.opportunity_details ? tally(opps.filter(o => o.created_at >= since),'source','Belum diisi') : null,
          owners:[...owners.values()].sort((a,b) => b.open_value + b.won_value - a.open_value - a.won_value),
          weeks,
          inbox:{ open:openConvs.length, unassigned:openConvs.filter(c => !c.assignee_id).length,
            awaiting_reply:feat.inbox_triage ? triage.awaiting : feat.inbox_reads ? openConvs.filter(c => c.last_direction === 'inbound').length : null,
            ...(triage ? { triage } : {}) },
          quotes,
          tasks:{ open:tasks.length, overdue:overdue.length, overdue_by:[...overdueBy].map(([name,count]) => ({ name,count })).sort((a,b) => b.count - a.count) },
        },origin);
      }
      if (path === '/crm/catalog' && method === 'GET') {
        const [items, ppn_rate] = await Promise.all([
          api(env,'/products?select=id,nama,kode_produk,harga_jual,satuan,pricing_model,kategori,is_service&order=nama.asc&limit=500'),
          getPpnRate(sbFetch, env),
        ]);
        return ok({ items, ppn_rate, max_discount_pct:MAX_DISCOUNT_PCT },origin);
      }
      const tmplMatch = path.match(/^\/crm\/templates\/([0-9a-f-]+)$/i);
      if (tmplMatch && method === 'PATCH') {
        if (!can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
        const id = tmplMatch[1];
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        const body = await read(request); const update = {};
        if (body?.name !== undefined) { update.name = text(body.name,120); if (!update.name) return err('Nama template wajib diisi',422,origin); }
        if (body?.body !== undefined) { update.body = text(body.body,4096); if (!update.body) return err('Isi template wajib diisi',422,origin); }
        if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
        // Approval covers the message text: once a campaign using this template left draft,
        // editing it would change an approved message without a second approval.
        const locked = await api(env,`/crm_campaigns?template_id=eq.${id}&status=not.in.(draft,cancelled)&select=id&limit=1`);
        if (locked.length) return err('Template dipakai campaign yang sudah diajukan; buat template baru',409,origin);
        // A template already submitted to a provider is frozen; edits must go through a new template.
        const rows = await api(env,`/crm_templates?id=eq.${id}&provider_status=eq.not_submitted`,{ method:'PATCH', body:JSON.stringify({ ...update,updated_at:new Date().toISOString() }) });
        if (!rows.length) return err('Template tidak ditemukan atau sudah diajukan ke provider',409,origin);
        await audit(env,user,'template_updated','template',id);
        return ok(rows[0],origin);
      }
      if (path === '/crm/campaigns' && method === 'GET') return ok(await api(env,'/crm_campaigns?select=*&order=created_at.desc&limit=200'),origin);
      if (path === '/crm/campaigns' && method === 'POST') {
        if (!can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request); const name = text(body?.name,160);
        if (!name || !uuid(body?.template_id)) return err('Nama dan template wajib valid',422,origin);
        const template = await api(env,`/crm_templates?id=eq.${body.template_id}&limit=1`);
        if (!template.length) return err('Template tidak ditemukan',422,origin);
        const rows = await insert(env,'crm_campaigns',{ name,template_id:body.template_id,created_by:user.userId,audience_filter:audienceFilter(body?.audience_filter), scheduled_at:body?.scheduled_at || null });
        await audit(env,user,'campaign_created','campaign',rows[0].id);
        return respond(rows[0],201,origin);
      }
      const campMatch = path.match(/^\/crm\/campaigns\/([0-9a-f-]+)(?:\/(preview|recipients|submit|approve|cancel|send))?$/i);
      if (campMatch) {
        const [,id,sub] = campMatch;
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        const rows = await api(env,`/crm_campaigns?id=eq.${id}&limit=1`);
        if (!rows.length) return err('Campaign tidak ditemukan',404,origin);
        const campaign = rows[0];
        if (!sub && method === 'PATCH') {
          if (!can(user,'crm:campaign_manage') || campaign.created_by !== user.userId) return err('Akses ditolak',403,origin);
          if (campaign.status !== 'draft') return err('Hanya draft dapat diedit',409,origin);
          const body = await read(request); const update = { updated_at:new Date().toISOString() };
          if (body?.name !== undefined) { update.name=text(body.name,160); if (!update.name) return err('Nama wajib diisi',422,origin); }
          if (body?.audience_filter !== undefined) update.audience_filter=audienceFilter(body.audience_filter);
          if (body?.scheduled_at !== undefined) {
            if (body.scheduled_at && !Number.isFinite(Date.parse(body.scheduled_at))) return err('Jadwal tidak valid',422,origin);
            update.scheduled_at=body.scheduled_at || null;
          }
          const updated=await patch(env,'crm_campaigns',id,update);
          await audit(env,user,'campaign_updated','campaign',id);
          return ok(updated[0],origin);
        }
        if (sub === 'preview' && method === 'GET') {
          const audience = eligibleAudience(await contacts(env),campaign.audience_filter);
          return ok({ count:audience.length, estimated_cost:null, cost_note:'Tarif belum tersedia sebelum provider terhubung', recipients:audience.slice(0,50).map(c => ({ name:c.name,phone_norm:c.phone_norm })) },origin);
        }
        if (sub === 'recipients' && method === 'GET') {
          return ok(await api(env,`/crm_campaign_recipients?campaign_id=eq.${id}&select=phone_norm,status,error,updated_at&order=updated_at.desc&limit=500`),origin);
        }
        if (sub === 'send' && method === 'POST') return disconnected(origin);
        if (sub === 'submit' && method === 'POST') {
          if (!can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
          if (campaign.created_by !== user.userId || campaign.status !== 'draft') return err('Hanya pembuat dapat mengajukan draft',409,origin);
          const audience = eligibleAudience(await contacts(env),campaign.audience_filter);
          if (!audience.length) return err('Tidak ada kontak dengan opt-in promosi',422,origin);
          const updated = await patchStatus(env,'crm_campaigns',id,'draft',{ status:'pending_approval', audience_count:audience.length, updated_at:new Date().toISOString() });
          if (!updated.length) return err('Campaign berubah; muat ulang halaman',409,origin);
          await audit(env,user,'campaign_submitted','campaign',id,{ audience_count:audience.length });
          return ok(updated[0],origin);
        }
        if (sub === 'approve' && method === 'POST') {
          if (!can(user,'crm:campaign_approve')) return err('Izin approval CRM diperlukan',403,origin);
          const admin = user.role === 'admin';
          if (!admin) return err('Hanya admin ERP aktif dapat menyetujui',403,origin);
          if (campaign.created_by === user.userId) return err('Pembuat tidak boleh menyetujui campaign sendiri',403,origin);
          if (campaign.status !== 'pending_approval') return err('Status campaign tidak dapat disetujui',409,origin);
          const updated = await patchStatus(env,'crm_campaigns',id,'pending_approval',{ status:'approved',approved_by:user.userId,approved_at:new Date().toISOString(),updated_at:new Date().toISOString() });
          if (!updated.length) return err('Campaign berubah; muat ulang halaman',409,origin);
          await audit(env,user,'campaign_approved','campaign',id);
          return ok(updated[0],origin);
        }
        if (sub === 'cancel' && method === 'POST') {
          if (!can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
          if (!['draft','pending_approval','approved'].includes(campaign.status)) return err('Campaign tidak dapat dibatalkan',409,origin);
          const updated = await patchStatus(env,'crm_campaigns',id,campaign.status,{ status:'cancelled',updated_at:new Date().toISOString() });
          if (!updated.length) return err('Campaign berubah; muat ulang halaman',409,origin);
          await audit(env,user,'campaign_cancelled','campaign',id);
          return ok(updated[0],origin);
        }
      }
      return err('Rute CRM tidak ditemukan',404,origin);
    } catch (e) {
      console.error('[crm] request failed',path,e);
      return err('Operasi CRM gagal. Coba lagi atau hubungi admin.',500,origin);
    }
  };
  handleCrm.syncFromErp = syncFromErp;   // dipakai cron
  return handleCrm;
}
