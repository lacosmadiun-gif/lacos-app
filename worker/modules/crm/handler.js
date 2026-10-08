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
  const allRows = async (env, table, fields) => {
    const rows = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
      const page = await api(env, `/${table}?select=${fields}&limit=1000&offset=${offset}`);
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
    throw new Error(`Data ${table} terlalu besar untuk pratinjau aman`);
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
        const health = await provider.health();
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
        const rows = await insert(env,'crm_opportunities',{ phone_norm:phone, lead_id:contact.leads[0]?.id || null, customer_id:contact.customers[0]?.id || null, title, amount_estimate:Number(body?.amount_estimate)||0, owner_id:user.userId, created_by:user.userId });
        await audit(env,user,'opportunity_created','opportunity',rows[0].id);
        return respond(rows[0],201,origin);
      }
      const oppMatch = path.match(/^\/crm\/opportunities\/([0-9a-f-]+)(?:\/(convert))?$/i);
      if (oppMatch) {
        const [,id,sub] = oppMatch;
        if (!uuid(id)) return err('ID tidak valid',422,origin);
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
          if (!Object.keys(update).length) return err('Tidak ada perubahan',422,origin);
          const current = await api(env,`/crm_opportunities?id=eq.${id}&limit=1`);
          if (!current.length) return err('Peluang tidak ditemukan',404,origin);
          if (current[0].order_id) return err('Peluang sudah menjadi order',409,origin);
          const rows = await patch(env,'crm_opportunities',id,{ ...update,updated_at:new Date().toISOString() });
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
