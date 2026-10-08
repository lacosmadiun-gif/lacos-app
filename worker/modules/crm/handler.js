// Worker-only CRM API. No WhatsApp provider is configured in this release.
import { disconnectedCrmProvider } from './provider.js';
import { kirimiPilotReady, sendKirimiPilotMessage } from './kirimi-pilot.js';
export function normalizeCrmPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  return /^62\d{8,13}$/.test(digits) ? digits : null;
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
const LEAD_STALE_MS = 24 * 3600e3;   // lead "belum dihubungi" dianggap telat
const QUIET_DAYS = 7;                 // peluang tanpa perubahan & follow-up = terbengkalai
const OPPORTUNITY_SELECT = '*,customer:customers(nama),lead:leads(nama),erp_order:orders(nomor_order,status),owner:app_users!crm_opportunities_owner_id_fkey(nama)';

export function createCrmHandler({ sbFetch, ok, err, respond, provider = disconnectedCrmProvider }) {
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
    const [inbox_reads, quick_replies, opportunity_details] = await Promise.all([
      probe(env,'/crm_conversation_reads?select=user_id&limit=1'),
      probe(env,'/crm_quick_replies?select=id&limit=1'),
      probe(env,'/crm_opportunities?select=expected_close_date,source,lost_reason&limit=1'),
    ]);
    return { inbox_reads, quick_replies, opportunity_details };
  };
  const detailsMissing = (e) => { const m = String(e?.message || ''); return /expected_close_date|lost_reason|'source'/.test(m) && /schema cache|does not exist/i.test(m); };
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

  return async function handleCrm(request, env, origin, user) {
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
        const health = { ...(await provider.health()), features:await features(env) };
        if (user.role === 'admin' && can(user,'crm:campaign_approve'))
          health.pilot = { provider:'kirimi_qr', ready:kirimiPilotReady(env), recipient:kirimiPilotReady(env) ? env.CRM_KIRIMI_TEST_RECIPIENT : null };
        return ok(health, origin);
      }
      if (path === '/crm/session' && method === 'GET') return ok({ user: { id: user.userId, name: user.nama || user.email, role: user.role, permissions: user.permissions || [] } }, origin);
      if (path === '/crm/pilot/send' && method === 'POST') {
        if (user.role !== 'admin' || !can(user,'crm:campaign_approve')) return err('Hanya admin CRM dapat mengirim pesan uji',403,origin);
        if (!kirimiPilotReady(env)) return err('Pilot Kirimi belum siap',503,origin);
        const body = await read(request);
        const message = typeof body?.message === 'string' ? body.message.trim() : '';
        if (!message || message.length > 1000) return err('Pesan uji wajib 1–1000 karakter',422,origin);
        await audit(env,user,'kirimi_pilot_send_attempt','channel',null,{ recipient:env.CRM_KIRIMI_TEST_RECIPIENT });
        try {
          const result = await sendKirimiPilotMessage(env,message);
          await audit(env,user,'kirimi_pilot_send_accepted','channel',null,{ provider_message_id:result.provider_message_id }).catch(() => {});
          return ok(result,origin);
        } catch {
          return err('Kirimi menolak pesan uji atau hasilnya belum pasti. Periksa dashboard sebelum mencoba lagi.',502,origin);
        }
      }
      if (path === '/crm/users' && method === 'GET') {
        const rows = await api(env,'/app_users?select=id,nama,active,roles(kind)&active=eq.true&order=nama.asc');
        return ok(rows.filter(r => r.roles?.kind === 'cs' || r.id === user.userId).map(r => ({ id:r.id,nama:r.nama })),origin);
      }
      if (path === '/crm/contacts' && method === 'GET') {
        const search = text(url.searchParams.get('search'),80).toLowerCase();
        const rows = await contacts(env);
        return ok(rows.filter(c => !search || c.name.toLowerCase().includes(search) ||
          c.phone_norm?.includes(search) || String(c.customers[0]?.telepon || c.leads[0]?.whatsapp || '').toLowerCase().includes(search)).slice(0,300), origin);
      }
      const contactMatch = path.match(/^\/crm\/contacts\/([0-9a-z-]+)$/i);
      if (contactMatch && method === 'GET') {
        const key = contactMatch[1];
        if (!/^62\d{8,13}$/.test(key) && !/^(?:customer|lead)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return err('Kontak tidak valid',422,origin);
        const contact = (await contacts(env)).find(c => c.contact_key === key);
        if (!contact) return err('Kontak tidak ditemukan',404,origin);
        const ids = contact.customers.map(c => c.id);
        const orders = ids.length ? await api(env, `/orders?customer_id=in.(${ids.join(',')})&select=id,nomor_order,status,created_at,customer_nama&order=created_at.desc&limit=50`) : [];
        return ok({ ...contact, orders }, origin);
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
      if (path === '/crm/conversations' && method === 'GET') {
        // Last message + per-user unread count. Falls back to the plain list while the
        // 20261008060000 migration is not applied, so the Inbox never goes dark over it.
        try {
          const rows = await api(env, '/rpc/crm_inbox_list', { method:'POST', body:JSON.stringify({ p_user:user.userId }) });
          return ok(rows,origin);
        } catch (e) {
          console.warn('[crm] crm_inbox_list unavailable, using plain list', String(e?.message || e).slice(0,200));
        }
        const rows = await api(env, '/crm_conversations?select=*&order=updated_at.desc&limit=200');
        return ok(rows,origin);
      }
      const convMatch = path.match(/^\/crm\/conversations\/([0-9a-f-]+)(?:\/(notes|attachments|send|read))?$/i);
      if (convMatch) {
        const [, id, sub] = convMatch;
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        const found = await api(env, `/crm_conversations?id=eq.${id}&limit=1`);
        if (!found.length) return err('Percakapan tidak ditemukan',404,origin);
        if (sub === 'send' && method === 'POST') return disconnected(origin);
        if (sub === 'read' && method === 'POST') {
          // Personal marker, so viewing is enough; no audit row for every chat opened.
          await api(env, '/crm_conversation_reads?on_conflict=conversation_id,user_id', { method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=minimal' }, body:JSON.stringify({ conversation_id:id, user_id:user.userId, last_read_at:new Date().toISOString() }) });
          return ok({ read:true },origin);
        }
        if (sub === 'attachments' && method === 'POST') {
          if (!can(user,'crm:inbox_manage')) return err('Akses ditolak',403,origin);
          if (!env.CRM_PRIVATE_BUCKET) return err('Penyimpanan privat belum dikonfigurasi',503,origin);
          const form = await request.formData();
          const file = form.get('file');
          if (!file || typeof file.arrayBuffer !== 'function' || file.size < 1 || file.size > 10485760) return err('Lampiran harus 1–10 MB',422,origin);
          const mime = String(file.type || 'application/octet-stream');
          const allowed = /^(image\/(png|jpeg|webp)|application\/pdf|text\/plain)$/.test(mime);
          if (!allowed) return err('Jenis lampiran tidak diizinkan',422,origin);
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
          const rows = await insert(env,'crm_notes',{ conversation_id:id, body:note, created_by:user.userId });
          await audit(env,user,'note_added','conversation',id);
          return respond(rows[0],201,origin);
        }
        if (!sub && method === 'GET') {
          const [messages, notes, attachments] = await Promise.all([
            api(env,`/crm_messages?conversation_id=eq.${id}&select=id,direction,kind,body,status,created_at&order=created_at.asc&limit=200`),
            api(env,`/crm_notes?conversation_id=eq.${id}&select=id,body,created_by,created_at,author:app_users!crm_notes_created_by_fkey(nama)&order=created_at.asc&limit=200`),
            api(env,`/crm_attachments?conversation_id=eq.${id}&select=id,filename,mime_type,byte_size,created_at&order=created_at.asc&limit=200`),
          ]);
          return ok({ conversation:found[0],messages,notes,attachments },origin);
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
          if (body?.labels !== undefined) {
            if (!Array.isArray(body.labels) || body.labels.length > 12) return err('Label tidak valid',422,origin);
            update.labels = [...new Set(body.labels.map(v => text(v,32)).filter(Boolean))];
          }
          if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
          update.updated_at = new Date().toISOString();
          const rows = await patch(env,'crm_conversations',id,update);
          await audit(env,user,'conversation_updated','conversation',id,update);
          return ok(rows[0],origin);
        }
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
        return new Response(object.body,{ headers:{ 'Content-Type':rows[0].mime_type, 'Content-Disposition':`attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`, 'Cache-Control':'private, no-store', ...{ 'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true' } } });
      }
      if (path === '/crm/opportunities' && method === 'GET') return ok(await api(env,`/crm_opportunities?select=${OPPORTUNITY_SELECT}&order=updated_at.desc&limit=300`),origin);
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
        try { rows = await insert(env,'crm_opportunities',{ phone_norm:phone, lead_id:contact.leads[0]?.id || null, customer_id:contact.customers[0]?.id || null, title, amount_estimate:Number(body?.amount_estimate)||0, owner_id:user.userId, created_by:user.userId, ...details.out }); }
        catch (e) { if (detailsMissing(e)) return err('Detail peluang belum tersedia: migrasi database belum diterapkan',503,origin); throw e; }
        await audit(env,user,'opportunity_created','opportunity',rows[0].id);
        return respond(rows[0],201,origin);
      }
      const oppMatch = path.match(/^\/crm\/opportunities\/([0-9a-f-]+)(?:\/(convert|activity))?$/i);
      if (oppMatch) {
        const [,id,sub] = oppMatch;
        if (!uuid(id)) return err('ID tidak valid',422,origin);
        if (sub === 'activity' && method === 'GET') {
          return ok(await api(env,`/crm_audit?entity_type=eq.opportunity&entity_id=eq.${id}&select=id,action,details,created_at,actor:app_users!crm_audit_actor_id_fkey(nama)&order=created_at.desc&limit=100`),origin);
        }
        if (!can(user,'crm:pipeline_manage')) return err('Akses ditolak',403,origin);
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
          if (body?.amount_estimate !== undefined) {
            const amount = Number(body.amount_estimate);
            if (!Number.isFinite(amount) || amount < 0) return err('Estimasi nilai tidak valid',422,origin);
            update.amount_estimate = amount;
          }
          const details = opportunityDetails(body);
          if (details.error) return err(details.error,422,origin);
          Object.assign(update, details.out);
          if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
          const current = await api(env,`/crm_opportunities?id=eq.${id}&limit=1`);
          if (!current.length) return err('Peluang tidak ditemukan',404,origin);
          if (current[0].order_id) return err('Peluang sudah menjadi order',409,origin);
          // With the details migration live, "Gagal" needs a reason and leaving it clears the reason.
          if (update.stage && (await features(env)).opportunity_details) {
            if (update.stage === 'lost' && !(update.lost_reason ?? current[0].lost_reason)) return err('Alasan gagal wajib diisi',422,origin);
            if (update.stage !== 'lost') update.lost_reason = null;
          }
          let rows;
          try { rows = await patch(env,'crm_opportunities',id,{ ...update,updated_at:new Date().toISOString() }); }
          catch (e) { if (detailsMissing(e)) return err('Detail peluang belum tersedia: migrasi database belum diterapkan',503,origin); throw e; }
          await audit(env,user,update.stage && Object.keys(update).length === 1 ? 'opportunity_stage_changed' : 'opportunity_updated','opportunity',id,update);
          return ok(rows[0],origin);
        }
      }
      if (path === '/crm/templates' && method === 'GET') return ok(await api(env,'/crm_templates?select=*&order=created_at.desc'),origin);
      if (path === '/crm/templates' && method === 'POST') {
        if (!can(user,'crm:campaign_manage')) return err('Akses ditolak',403,origin);
        const body = await read(request); const name = text(body?.name,120); const content = text(body?.body,4096);
        if (!name || !content) return err('Nama dan isi template wajib diisi',422,origin);
        const rows = await insert(env,'crm_templates',{ name,body:content,language:'id',created_by:user.userId });
        await audit(env,user,'template_created','template',rows[0].id);
        return respond(rows[0],201,origin);
      }
      if (path === '/crm/quick-replies' || path.startsWith('/crm/quick-replies/')) {
        // Shared team snippets. Until 20261008070000 is applied the table is missing;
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
        const days = Math.min(Math.max(parseInt(url.searchParams.get('days'),10) || 30,7),365);
        const now = Date.now(), since = new Date(now - days*864e5).toISOString();
        const feat = await features(env);
        const [opps, events, convs, tasks] = await Promise.all([
          allRows(env,'crm_opportunities',`id,stage,amount_estimate,owner_id,created_at,updated_at,order_id${feat.opportunity_details?',source,lost_reason,expected_close_date':''},owner:app_users!crm_opportunities_owner_id_fkey(nama)`),
          allRows(env,'crm_audit','action,entity_id,details,created_at',`&entity_type=eq.opportunity&created_at=gte.${since}&action=in.(convert_to_order,opportunity_stage_changed,opportunity_updated)&order=created_at.asc`),
          feat.inbox_reads ? api(env,'/rpc/crm_inbox_list',{ method:'POST', body:JSON.stringify({ p_user:user.userId, p_limit:500 }) }) : api(env,'/crm_conversations?select=id,status,assignee_id&limit=500'),
          api(env,`/staff_tasks?entity_type=in.(${Object.keys(TASK_ENTITIES).join(',')})&status=neq.done&select=id,due_at,assigned_user_id,entity_type,entity_id,assignee:app_users!staff_tasks_assigned_user_id_fkey(nama)&limit=1000`),
        ]);
        const amount = (o) => Number(o?.amount_estimate) || 0;
        const byId = new Map(opps.map(o => [o.id,o]));
        const won = new Map(), lost = new Map();
        for (const e of events) {
          if (e.action === 'convert_to_order') won.set(e.entity_id,e.created_at);
          else if (e.details?.stage === 'lost') lost.set(e.entity_id,e.created_at);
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
        const allWon = await api(env,`/crm_audit?entity_type=eq.opportunity&action=eq.convert_to_order&created_at=gte.${weeks[0].week_start}T00:00:00Z&select=entity_id,created_at&limit=1000`);
        allWon.forEach(e => { const b = bucket(e.created_at); if (b) { b.won++; b.won_value += amount(byId.get(e.entity_id)); } });
        const nowIso = new Date(now).toISOString();
        const overdue = tasks.filter(t => t.due_at && t.due_at < nowIso);
        const overdueBy = new Map(); overdue.forEach(t => { const k = t.assignee?.nama || 'Belum ditugaskan'; overdueBy.set(k,(overdueBy.get(k) || 0) + 1); });
        const openConvs = convs.filter(c => c.status === 'open');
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
            awaiting_reply:feat.inbox_reads ? openConvs.filter(c => c.last_direction === 'inbound').length : null },
          tasks:{ open:tasks.length, overdue:overdue.length, overdue_by:[...overdueBy].map(([name,count]) => ({ name,count })).sort((a,b) => b.count - a.count) },
        },origin);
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
}
