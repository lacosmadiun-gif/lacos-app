// Template WhatsApp yang disetujui Meta: sinkron dari WABA (Runtime API Dualhook), kirim ke satu
// chat di luar jendela 24 jam, status dari webhook. Semua data sintetis; tidak ada request keluar —
// Dualhook dipalsukan lewat fetchImpl / fungsi yang diinjeksi ke handler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { templateMode, templateTestNumbers, templateAllowedFor, templateSpec, buildTemplateMessage, listWaTemplates, templateRows,
  syncWaTemplates, cleanComponents, TemplateSyncError, TEMPLATE_COST } from '../modules/crm/wa-templates.js';
import { sendDualhookTemplate, processMetaPayload, templateEvent, templateStatus } from '../modules/crm/dualhook.js';
import { createCrmHandler } from '../modules/crm/handler.js';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';

const WABA='2600000000000001', PHONE_ID='2600000000000002', OFFICE='628333333333', CUSTOMER='628555555555', TESTER='628777777777';
const WAMID=(n)=>`wamid.HBgMNjI4NTU1NTU1NTU1NRUCABIYFjNFQjB${String(n).padStart(4,'0')}QUJDREVGMTIzNDU2Nzg5MAA=`;
const env={ CRM_DUALHOOK_ENABLED:'true', CRM_WABA_ID:WABA, CRM_PHONE_NUMBER_ID:PHONE_ID, CRM_WHATSAPP_PRODUCTION_NUMBER:OFFICE,
  CRM_DUALHOOK_API_KEY:'dh_live_test_key_0123456789', APP_SECRET:'app-secret-for-tests', CRM_KIRIMI_TEST_RECIPIENT:TESTER,
  CRM_TEMPLATES_ENABLED:'true' };

// Template persis seperti jawaban GET /<WABA>/message_templates (Cloud API).
const META = {
  lanjut:{ id:'1200000000000001', name:'lanjut_pesanan', language:'id', status:'APPROVED', category:'UTILITY', rejected_reason:'NONE',
    components:[
      { type:'HEADER', format:'TEXT', text:'Pesanan {{1}}', example:{ header_text:['INV-20261113-001'] } },
      { type:'BODY', text:'Halo {{1}}, pesanan {{2}} sudah siap diambil di toko.', example:{ body_text:[['Budi','INV-20261113-001']] } },
      { type:'FOOTER', text:'Lacos Indonesia' },
      { type:'BUTTONS', buttons:[{ type:'URL', text:'Lihat order', url:'https://lacosindonesia.com/o/{{1}}', example:['https://lacosindonesia.com/o/abc123'] },
        { type:'QUICK_REPLY', text:'Terima kasih' }] }] },
  sapa:{ id:'1200000000000002', name:'sapa_kembali', language:'id', status:'APPROVED', category:'UTILITY', parameter_format:'NAMED',
    components:[{ type:'BODY', text:'Halo {{nama}}, kami lanjutkan pertanyaan Anda soal {{produk}} ya.',
      example:{ body_text_named_params:[{ param_name:'nama', example:'Budi' }, { param_name:'produk', example:'neon box' }] } }] },
  promo:{ id:'1200000000000003', name:'promo_akhir_tahun', language:'id', status:'APPROVED', category:'MARKETING',
    components:[{ type:'BODY', text:'Diskon akhir tahun 10% untuk neon box.' }] },
  gambar:{ id:'1200000000000004', name:'katalog_baru', language:'id', status:'APPROVED', category:'MARKETING',
    components:[{ type:'HEADER', format:'IMAGE', example:{ header_handle:['https://x'] } }, { type:'BODY', text:'Katalog baru.' }] },
  ditolak:{ id:'1200000000000005', name:'ajakan', language:'en_US', status:'REJECTED', category:'MARKETING', rejected_reason:'PROMOTIONAL',
    components:[{ type:'BODY', text:'Hi' }] },
};
const ROW = (t) => templateRows([t])[0];

// ── Saklar & mode ──
test('template sending needs Dualhook ready AND CRM_TEMPLATES_ENABLED; "test" limits it to the team test numbers',()=>{
  assert.equal(templateMode(env),'on');
  assert.equal(templateMode({ ...env, CRM_TEMPLATES_ENABLED:'' }),null,'off by default');
  assert.equal(templateMode({ ...env, CRM_TEMPLATES_ENABLED:'1' }),null);
  assert.equal(templateMode({ ...env, CRM_DUALHOOK_API_KEY:'' }),null,'no dh_live_ key = no sending');
  const t={ ...env, CRM_TEMPLATES_ENABLED:'test' };
  assert.equal(templateMode(t),'test');
  assert.deepEqual(templateTestNumbers(t),[TESTER]);
  assert.equal(templateAllowedFor(t,TESTER),true);
  assert.equal(templateAllowedFor(t,CUSTOMER),false,'a real customer is never reached in test mode');
  assert.equal(templateMode({ ...t, CRM_KIRIMI_TEST_RECIPIENT:OFFICE }),null,'the office number is not a test number');
  assert.ok(TEMPLATE_COST.marketing>TEMPLATE_COST.utility && TEMPLATE_COST.currency==='IDR');
});

// ── Struktur & payload ──
test('variables are read from header/body/URL button, positional or named, with Meta\'s examples',()=>{
  const lanjut=templateSpec(ROW(META.lanjut));
  assert.equal(lanjut.sendable,true);
  assert.deepEqual(lanjut.params.map(p=>[p.key,p.example]),[['header.1','INV-20261113-001'],['body.1','Budi'],['body.2','INV-20261113-001'],['button.0','abc123']]);
  assert.deepEqual([lanjut.footer,lanjut.buttons],['Lacos Indonesia',['Lihat order','Terima kasih']]);
  assert.deepEqual(templateSpec(ROW(META.sapa)).params.map(p=>[p.key,p.label,p.example]),[['body.nama','nama','Budi'],['body.produk','produk','neon box']]);
  assert.deepEqual(templateSpec(ROW(META.promo)).params,[]);
  assert.match(templateSpec(ROW(META.gambar)).why,/Header gambar belum didukung/);
  assert.match(templateSpec({ ...ROW(META.promo), category:'authentication' }).why,/autentikasi/);
  assert.match(templateSpec({ ...ROW(META.promo), components:[...ROW(META.promo).components, { type:'BUTTONS', buttons:[{ type:'COPY_CODE', text:'Salin' }] }] }).why,/copy code/);
});

test('the send payload follows Cloud API: header/body parameters, named parameter_name, URL button suffix; text = what the customer sees',()=>{
  const lanjut=buildTemplateMessage(ROW(META.lanjut),{ 'header.1':'INV-7', 'body.1':'Sari', 'body.2':'INV-7', 'button.0':'x9' });
  assert.deepEqual(lanjut.message,{ name:'lanjut_pesanan', language:{ code:'id' }, components:[
    { type:'header', parameters:[{ type:'text', text:'INV-7' }] },
    { type:'body', parameters:[{ type:'text', text:'Sari' },{ type:'text', text:'INV-7' }] },
    { type:'button', sub_type:'url', index:'0', parameters:[{ type:'text', text:'x9' }] }] });
  assert.equal(lanjut.text,'Pesanan INV-7\n\nHalo Sari, pesanan INV-7 sudah siap diambil di toko.\n\nLacos Indonesia');
  const sapa=buildTemplateMessage(ROW(META.sapa),{ 'body.nama':' Budi ', 'body.produk':'huruf timbul' });
  assert.deepEqual(sapa.message.components,[{ type:'body', parameters:[{ type:'text', parameter_name:'nama', text:'Budi' },{ type:'text', parameter_name:'produk', text:'huruf timbul' }] }]);
  assert.deepEqual(buildTemplateMessage(ROW(META.promo),{}).message,{ name:'promo_akhir_tahun', language:{ code:'id' } },'no variables = no components');
});

test('variable values are checked before anything is sent',()=>{
  const row=ROW(META.sapa), ok={ 'body.nama':'Budi', 'body.produk':'neon' };
  assert.match(buildTemplateMessage(row,{ 'body.nama':'Budi' }).error,/produk wajib diisi/);
  assert.match(buildTemplateMessage(row,{ ...ok, 'body.nama':'Bu\ndi' }).error,/baris baru/);
  assert.match(buildTemplateMessage(row,{ ...ok, 'body.nama':'a     b' }).error,/4 spasi/);
  assert.match(buildTemplateMessage(row,{ ...ok, 'body.lain':'x' }).error,/tidak dikenal/);
  assert.match(buildTemplateMessage(row,{ ...ok, 'body.produk':'x'.repeat(1025) }).error,/maksimal 1024/);
  const lanjut=ROW(META.lanjut), base={ 'header.1':'INV-7', 'body.1':'Sari', 'body.2':'INV-7', 'button.0':'x9' };
  assert.match(buildTemplateMessage(lanjut,{ ...base, 'button.0':'a b' }).error,/spasi/);
  assert.match(buildTemplateMessage(lanjut,{ ...base, 'header.1':'x'.repeat(55) }).error,/60 karakter/);
  assert.match(buildTemplateMessage(ROW(META.gambar),{}).error,/belum didukung/);
});

test('Meta rows map to crm_templates: status/category lowercase, "NONE" is no reason, name stays unique next to local templates',()=>{
  const rows=templateRows([META.lanjut,META.ditolak,{ id:'x', name:'Bad Name', language:'id' }],new Set(['lanjut_pesanan']),'2026-11-13T09:00:00.000Z');
  assert.equal(rows.length,2,'invalid ids/names are skipped');
  assert.deepEqual(rows.map(r=>[r.name,r.wa_name,r.language,r.category,r.provider_status,r.provider_reason]),[
    ['lanjut_pesanan · WA','lanjut_pesanan','id','utility','approved',null],
    ['ajakan (en_US)','ajakan','en_US','marketing','rejected','PROMOTIONAL']]);
  assert.equal(rows[0].body,'Halo {{1}}, pesanan {{2}} sudah siap diambil di toko.');
  assert.deepEqual(cleanComponents([{ type:'body', text:'Hi', junk:'x', example:{ body_text:[['a']] } }]),[{ type:'BODY', text:'Hi', example:{ body_text:[['a']] } }]);
  assert.deepEqual(['APPROVED','IN_APPEAL','PAUSED','PENDING_DELETION','WHATEVER_NEW'].map(templateStatus),['approved','pending','paused','deleted','whatever_new']);
});

// ── Runtime API Dualhook ──
test('listing pages through /<WABA>/message_templates with the dh_live_ key; errors are reported, not swallowed',async()=>{
  const calls=[];
  const pages=[{ data:Array.from({ length:100 },(_,i)=>({ ...META.promo, id:String(1300000000000000+i), name:`t_${i}` })), paging:{ cursors:{ after:'QVFI' } } },
    { data:[META.lanjut], paging:{ cursors:{ after:'QVFJ' } } }];
  const fetchImpl=async(url,options)=>{ calls.push({ url, auth:options.headers.Authorization }); return new Response(JSON.stringify(pages[calls.length-1]),{ status:200 }); };
  const r=await listWaTemplates(env,{ fetchImpl });
  assert.deepEqual([r.templates.length,r.complete],[101,true]);
  assert.equal(calls[0].url,`https://api.dualhook.com/v25.0/${WABA}/message_templates?fields=id%2Cname%2Clanguage%2Cstatus%2Ccategory%2Ccomponents%2Crejected_reason&limit=100`);
  assert.match(calls[1].url,/&after=QVFI$/);
  assert.equal(calls[0].auth,'Bearer dh_live_test_key_0123456789');
  await assert.rejects(listWaTemplates(env,{ fetchImpl:async()=>new Response(JSON.stringify({ error:{ message:'Invalid WABA', code:100 } }),{ status:400 }) }),
    e=>e instanceof TemplateSyncError && /Invalid WABA · HTTP 400/.test(e.message));
  await assert.rejects(listWaTemplates({ ...env, CRM_DUALHOOK_API_KEY:'' },{ fetchImpl:async()=>{ throw new Error('must not call'); } }),TemplateSyncError);
});

test('sending a template posts type:"template" to /<PHONE_ID>/messages; 4xx = rejected with Meta\'s reason, 5xx = uncertain',async()=>{
  const calls=[];
  const template={ name:'lanjut_pesanan', language:{ code:'id' }, components:[{ type:'body', parameters:[{ type:'text', text:'Sari' }] }] };
  const ok=async(url,options)=>{ calls.push({ url, body:JSON.parse(options.body) }); return new Response(JSON.stringify({ messages:[{ id:WAMID(1) }] }),{ status:200 }); };
  assert.deepEqual(await sendDualhookTemplate(env,CUSTOMER,template,{ fetchImpl:ok }),{ wamid:WAMID(1) });
  assert.deepEqual(calls,[{ url:`https://api.dualhook.com/v25.0/${PHONE_ID}/messages`,
    body:{ messaging_product:'whatsapp', recipient_type:'individual', to:CUSTOMER, type:'template', template } }]);
  await assert.rejects(sendDualhookTemplate(env,CUSTOMER,template,{ fetchImpl:async()=>new Response(JSON.stringify({ error:{ message:'Template not found', code:132001,
    error_data:{ details:'template name does not exist in id' } } }),{ status:404 }) }),e=>e.uncertain===false && /132001/.test(e.reason));
  await assert.rejects(sendDualhookTemplate(env,CUSTOMER,template,{ fetchImpl:async()=>new Response('{}',{ status:503 }) }),e=>e.uncertain===true);
  const never=async()=>{ throw new Error('must not call'); };
  await assert.rejects(sendDualhookTemplate(env,OFFICE,template,{ fetchImpl:never }),/tidak valid/);
  await assert.rejects(sendDualhookTemplate(env,CUSTOMER,{ ...template, name:'Bad Name' },{ fetchImpl:never }),/Template tidak valid/);
});

// ── Webhook manajemen (diteruskan Dualhook dalam envelope Meta) ──
const envelope=(field,value)=>({ object:'whatsapp_business_account', entry:[{ id:WABA, time:1794560400, changes:[{ field, value }] }] });
test('template status & category webhooks update crm_templates; approval/rejection rings the admins',async()=>{
  const T={ crm_templates:[{ id:'t1', ...ROW({ ...META.lanjut, status:'PENDING' }) }], crm_audit:[], notifications:[],
    app_users:[{ id:'u-admin', active:true, roles:{ permissions:['all'] } },{ id:'u-cs', active:true, roles:{ permissions:['crm:view'] } }], push_subscriptions:[] };
  const emu=createPostgrestEmulator({ tables:T });
  // Sematan roles(permissions) dijawab langsung: emulator tidak perlu tabel roles untuk tes ini.
  const sbFetch=async(e,path,o)=>path.startsWith('/app_users?')?{ ok:true, data:T.app_users }:emu.sbFetch(e,path,o);
  const run=async(p)=>{ const jobs=[]; const r=await processMetaPayload(env,sbFetch,p,{ later:(j)=>j&&jobs.push(j) }); await Promise.all(jobs); return r; };
  assert.deepEqual(await run(envelope('message_template_status_update',{ event:'APPROVED', message_template_id:1200000000000001,
    message_template_name:'lanjut_pesanan', message_template_language:'id', reason:'NONE' })),{ pending:[] });
  assert.deepEqual([T.crm_templates[0].provider_status,T.crm_templates[0].provider_reason],['approved',null]);
  assert.deepEqual(T.notifications.map(n=>[n.user_id,n.type,n.title]),[['u-admin','crm_channel','Template WhatsApp disetujui Meta — sudah bisa dikirim dari Inbox']]);
  await run(envelope('message_template_status_update',{ event:'APPROVED', message_template_id:1200000000000001, message_template_name:'lanjut_pesanan' }));
  assert.equal(T.notifications.length,1,'the same event (same time) is not announced twice');
  await run(envelope('template_category_update',{ message_template_id:1200000000000001, message_template_name:'lanjut_pesanan',
    previous_category:'UTILITY', new_category:'MARKETING' }));
  assert.equal(T.crm_templates[0].category,'marketing','Meta re-categorised it: marketing rules (opt-in, price) apply from now on');
  await run(envelope('message_template_status_update',{ event:'PAUSED', message_template_id:1200000000000001, reason:'LOW_QUALITY' }));
  assert.deepEqual([T.crm_templates[0].provider_status,T.crm_templates[0].provider_reason],['paused','LOW_QUALITY']);
  assert.deepEqual(T.crm_audit.map(a=>[a.action,a.details.status||a.details.category]),[['wa_template_event','approved'],['wa_template_event','approved'],
    ['wa_template_event','marketing'],['wa_template_event','paused']]);
  assert.deepEqual(await run(envelope('message_template_quality_update',{ message_template_id:1200000000000001, new_quality_score:'RED' })),
    { pending:['message_template_quality_update'] },'fields not handled yet stay in R2 pending/');
  assert.equal(templateEvent('message_template_status_update',{ event:'APPROVED', message_template_id:'abc' }),null);
  // Migrasi belum diterapkan / DB gagal: tidak dilempar (karantina akan mengulangnya tiap webhook), tapi ke pending/.
  const down=async(e,path,o)=>path.startsWith('/crm_templates?')?{ ok:false, status:400, data:{ message:'column provider_reason does not exist' } }:sbFetch(e,path,o);
  assert.deepEqual(await processMetaPayload(env,down,envelope('message_template_status_update',{ event:'REJECTED', message_template_id:1200000000000001 }),{ later:()=>{} }),
    { pending:['message_template_status_update'] });
});

// ── Handler: rute Inbox, lewat emulator PostgREST ──
const USER='11111111-1111-4111-8111-111111111111', CONV='22222222-2222-4222-8222-222222222222', TCONV='33333333-3333-4333-8333-333333333333';
const helpers={ ok:(body)=>({ status:200, body }), err:(message,status)=>({ status, body:{ error:message } }), respond:(body,status)=>({ status, body }) };
const hoursAgo=(h)=>new Date(Date.now()-h*3600e3).toISOString();
function crm({ permissions=['crm:view','crm:inbox_manage'], lastIn=25, consent=false, migrated=true, templates=[META.lanjut,META.sapa,META.promo,META.gambar,META.ditolak],
  send=null, listFail=false }={}) {
  const T={
    app_users:[{ id:USER, active:true, role:'cs', roles:{ kind:'cs', nama:'CS', permissions } }],
    crm_conversations:[{ id:CONV, phone_norm:CUSTOMER, status:'open' },{ id:TCONV, phone_norm:TESTER, status:'open' }],
    crm_messages:[
      ...(lastIn===null ? [] : [{ id:'in1', conversation_id:CONV, direction:'inbound', kind:'text', body:'Halo', status:'received', created_at:hoursAgo(lastIn), provider_payload:{ provider:'dualhook' } }]),
      { id:'in2', conversation_id:TCONV, direction:'inbound', kind:'text', body:'Tes', status:'received', created_at:hoursAgo(1), provider_payload:{ provider:'dualhook' } }],
    crm_templates:[{ id:'local-1', name:'catatan lama', language:'id', body:'Isi lokal', provider_status:'not_submitted', provider_template_id:null }],
    crm_marketing_consents:consent ? [{ phone_norm:CUSTOMER, status:'opted_in' }] : [],
    crm_audit:[], crm_conversation_reads:[], crm_quick_replies:[], crm_opportunities:[], crm_assignment:[], crm_notes:[], crm_ai_runs:[], settings:[{ id:1, crm_policy:{} }],
  };
  const emu=createPostgrestEmulator({ tables:T, beforeWrite:({ table, row })=>{
    // CHECK & UNIQUE dari migrasi yang relevan untuk alur ini.
    if (table==='crm_messages' && !['text','media','template'].includes(row.kind)) throw { code:'23514', message:'crm_messages_kind_check' };
    if (table==='crm_templates' && row.category && !['utility','marketing','authentication'].includes(row.category)) throw { code:'23514', message:'crm_templates_category_check' };
    if (table==='crm_templates' && T.crm_templates.some(t=>t!==row && t.id!==row.id && t.name===row.name)) throw { code:'23505', message:'crm_templates_name_key' };
  } });
  const sbFetch=async(e,path,o={})=>{
    if (!migrated && path.startsWith('/crm_templates?select=wa_name')) return { ok:false, status:400, data:{ message:'column crm_templates.wa_name does not exist' } };
    // Sesi CRM: app_users + sematan roles(...) dijawab langsung.
    if (path.startsWith('/app_users?')) return { ok:true, data:T.app_users };
    return emu.sbFetch(e,path,o);
  };
  const sent=[], lists=[];
  const handler=createCrmHandler({ sbFetch, ...helpers,
    dualhookTemplate:async(e,to,message)=>{ sent.push({ to, message }); if (send) return send(); return { wamid:WAMID(sent.length) }; },
    dualhook:async()=>{ throw new Error('free-form must not be used here'); },
    waTemplateList:async()=>{ lists.push(1); if (listFail) throw new TemplateSyncError('Daftar template gagal dibaca · HTTP 500'); return { templates, complete:true }; } });
  const req=(path,method='GET',body)=>new Request(`https://api.lacosindonesia.com${path}`,{ method, ...(body?{ headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) }:{}) });
  return { T, sent, lists, sbFetch, run:(path,method,body,envOver=env)=>handler(req(path,method,body),envOver,'',{ userId:USER, role:'cs', permissions, nama:'CS' }) };
}
const idOf=(T,wa)=>T.crm_templates.find(t=>t.wa_name===wa).id;

test('health tells the UI the template mode, the cost estimate, and (test mode) which numbers may receive',async()=>{
  const c=crm();
  const on=(await c.run('/crm/health')).body;
  assert.deepEqual([on.features.wa_templates,on.templates.mode,on.templates.numbers],[true,'on',undefined]);
  assert.deepEqual(on.templates.cost,TEMPLATE_COST);
  const test=(await c.run('/crm/health','GET',null,{ ...env, CRM_TEMPLATES_ENABLED:'test' })).body;
  assert.deepEqual([test.templates.mode,test.templates.numbers],['test',[TESTER]]);
  assert.equal((await crm({ migrated:false }).run('/crm/health')).body.templates.mode,null,'no migration = no button');
});

test('the picker syncs from the WABA when stale and lists approved templates with who-may-receive per category',async()=>{
  const c=crm();
  const r=await c.run(`/crm/conversations/${CONV}/templates`);
  assert.equal(r.status,200);
  assert.equal(c.lists.length,1);
  assert.deepEqual(r.body.templates.map(t=>[t.wa_name,t.category,t.sendable,t.why]),[
    ['katalog_baru','marketing',false,'Header gambar belum didukung CRM'],
    ['lanjut_pesanan','utility',true,null],
    ['promo_akhir_tahun','marketing',false,'Template marketing hanya untuk kontak yang setuju menerima promosi (opt-in).'],
    ['sapa_kembali','utility',true,null]],'rejected template is not offered; local CRM template untouched');
  assert.deepEqual([r.body.allow,r.body.window.open,r.body.window.blocks,r.body.mode],[{ marketing:false, utility:true },false,false,'on']);
  assert.equal(c.T.crm_templates.find(t=>t.wa_name==='ajakan').provider_status,'rejected');
  assert.ok(c.T.crm_templates.some(t=>t.id==='local-1' && t.provider_status==='not_submitted'));
  await c.run(`/crm/conversations/${CONV}/templates`);
  assert.equal(c.lists.length,1,'fresh within 10 minutes: no second call to Dualhook');
  await c.run(`/crm/conversations/${CONV}/templates?refresh=1`);
  assert.equal(c.lists.length,2);
  // Template dihapus di WhatsApp Manager → tidak ditawarkan lagi.
  const gone=crm({ templates:[META.sapa] });
  gone.T.crm_templates.push({ id:'old', ...ROW(META.lanjut), provider_synced_at:hoursAgo(1) });
  const after=await gone.run(`/crm/conversations/${CONV}/templates`);
  assert.deepEqual(after.body.templates.map(t=>t.wa_name),['sapa_kembali']);
  assert.equal(gone.T.crm_templates.find(t=>t.id==='old').provider_status,'deleted');
  // Dualhook gagal → daftar lama tetap tampil + alasannya.
  const down=crm({ listFail:true });
  down.T.crm_templates.push({ id:'old', ...ROW(META.sapa), provider_synced_at:hoursAgo(1) });
  const d=await down.run(`/crm/conversations/${CONV}/templates`);
  assert.deepEqual([d.status,d.body.sync_error,d.body.templates.map(t=>t.wa_name)],[200,'Daftar template gagal dibaca · HTTP 500',['sapa_kembali']]);
});

test('sending a utility template outside the window: recorded as outbound kind "template" with the wamid, Meta gets the components',async()=>{
  const c=crm();
  await c.run(`/crm/conversations/${CONV}/templates`);
  const r=await c.run(`/crm/conversations/${CONV}/template`,'POST',{ template_id:idOf(c.T,'sapa_kembali'), params:{ 'body.nama':'Budi', 'body.produk':'neon box' } });
  assert.equal(r.status,201);
  assert.deepEqual(c.sent,[{ to:CUSTOMER, message:{ name:'sapa_kembali', language:{ code:'id' }, components:[{ type:'body', parameters:[
    { type:'text', parameter_name:'nama', text:'Budi' },{ type:'text', parameter_name:'produk', text:'neon box' }] }] } }]);
  const row=c.T.crm_messages.find(m=>m.id===r.body.id);
  assert.deepEqual([row.direction,row.kind,row.status,row.body,row.provider_message_id],
    ['outbound','template','sent','Halo Budi, kami lanjutkan pertanyaan Anda soal neon box ya.',`wa:${WAMID(1)}`]);
  assert.deepEqual(row.provider_payload,{ provider:'dualhook', sent_by:USER, template:{ id:idOf(c.T,'sapa_kembali'), name:'sapa_kembali', language:'id',
    category:'utility', values:{ 'body.nama':'Budi', 'body.produk':'neon box' } } });
  assert.deepEqual(c.T.crm_audit.at(-1).details,{ message_id:r.body.id, template:'sapa_kembali', category:'utility' });
  assert.equal(c.T.crm_audit.at(-1).action,'dualhook_message_sent');
  // Status centang berikutnya dari webhook `messages.statuses` (wamid sama dengan pesan biasa).
  await processMetaPayload(env,c.sbFetch,
    { object:'whatsapp_business_account', entry:[{ id:WABA, changes:[{ field:'messages', value:{ metadata:{ phone_number_id:PHONE_ID }, statuses:[{ id:WAMID(1), status:'delivered' }] } }] }] });
  assert.equal(row.status,'delivered');
});

test('guards: permission, switch, test mode, open window, opt-in, approval, bad variables — none of them reaches Dualhook',async()=>{
  const c=crm();
  await c.run(`/crm/conversations/${CONV}/templates`);
  const send=(body,over)=>c.run(`/crm/conversations/${CONV}/template`,'POST',body,over);
  const sapa={ template_id:idOf(c.T,'sapa_kembali'), params:{ 'body.nama':'Budi', 'body.produk':'neon' } };
  assert.equal((await crm({ permissions:['crm:view'] }).run(`/crm/conversations/${CONV}/template`,'POST',sapa)).status,403);
  assert.equal((await send(sapa,{ ...env, CRM_TEMPLATES_ENABLED:'' })).status,503);
  assert.equal((await crm({ migrated:false }).run(`/crm/conversations/${CONV}/templates`)).status,503);
  const t=await send(sapa,{ ...env, CRM_TEMPLATES_ENABLED:'test' });
  assert.deepEqual([t.status,t.body.error],[403,'Mode uji: template hanya boleh dikirim ke nomor uji tim']);
  const promo=await send({ template_id:idOf(c.T,'promo_akhir_tahun') });
  assert.deepEqual([promo.status,promo.body.error],[422,'Template marketing hanya untuk kontak yang setuju menerima promosi (opt-in).']);
  assert.equal((await send({ template_id:idOf(c.T,'ajakan') })).status,409,'rejected by Meta');
  assert.match((await send({ template_id:idOf(c.T,'sapa_kembali'), params:{ 'body.nama':'Budi' } })).body.error,/produk wajib diisi/);
  assert.equal((await send({ template_id:'local-1' })).status,422,'local-only template ids are not uuids here; and never sendable');
  const open=crm({ lastIn:2 });
  await open.run(`/crm/conversations/${CONV}/templates`);
  const o=await open.run(`/crm/conversations/${CONV}/template`,'POST',{ template_id:idOf(open.T,'sapa_kembali'), params:{ 'body.nama':'a', 'body.produk':'b' } });
  assert.deepEqual([o.status,/masih terbuka/.test(o.body.error)],[409,true],'inside 24h a normal reply is free');
  const never=crm({ lastIn:null });
  const n=await never.run(`/crm/conversations/${CONV}/templates`);
  assert.deepEqual(n.body.allow,{ marketing:false, utility:false },'no customer message at all: nothing to follow up on');
  assert.equal(c.sent.length+open.sent.length+never.sent.length,0);
  assert.equal(c.T.crm_messages.filter(m=>m.direction==='outbound').length,0);
});

test('opt-in contacts may get marketing templates; test mode reaches the team number even inside the window',async()=>{
  const c=crm({ consent:true });
  await c.run(`/crm/conversations/${CONV}/templates`);
  assert.equal((await c.run(`/crm/conversations/${CONV}/template`,'POST',{ template_id:idOf(c.T,'promo_akhir_tahun') })).status,201);
  assert.deepEqual(c.sent[0].message,{ name:'promo_akhir_tahun', language:{ code:'id' } });
  const testEnv={ ...env, CRM_TEMPLATES_ENABLED:'test' };
  const list=await c.run(`/crm/conversations/${TCONV}/templates`,'GET',null,testEnv);
  assert.deepEqual([list.status,list.body.window.open,list.body.window.blocks],[200,true,false]);
  const r=await c.run(`/crm/conversations/${TCONV}/template`,'POST',{ template_id:idOf(c.T,'sapa_kembali'), params:{ 'body.nama':'Tim', 'body.produk':'uji' } },testEnv);
  assert.equal(r.status,201);
  assert.equal(c.sent[1].to,TESTER);
});

test('Meta rejects the send: the queued row disappears and the reason is shown; uncertain = kept as failed',async()=>{
  const rejected=crm({ send:()=>{ const e=new Error('x'); e.uncertain=false; e.reason='Template paused · kode 132015 · HTTP 400'; throw e; } });
  await rejected.run(`/crm/conversations/${CONV}/templates`);
  const r=await rejected.run(`/crm/conversations/${CONV}/template`,'POST',{ template_id:idOf(rejected.T,'sapa_kembali'), params:{ 'body.nama':'a', 'body.produk':'b' } });
  assert.deepEqual([r.status,/132015/.test(r.body.error)],[502,true]);
  assert.equal(rejected.T.crm_messages.filter(m=>m.direction==='outbound').length,0);
  assert.deepEqual(rejected.T.crm_audit.at(-1).details,{ reason:'Template paused · kode 132015 · HTTP 400', template:'sapa_kembali' });
  const unsure=crm({ send:()=>{ const e=new Error('x'); e.uncertain=true; e.reason='tidak ada jawaban'; throw e; } });
  await unsure.run(`/crm/conversations/${CONV}/templates`);
  await unsure.run(`/crm/conversations/${CONV}/template`,'POST',{ template_id:idOf(unsure.T,'sapa_kembali'), params:{ 'body.nama':'a', 'body.produk':'b' } });
  assert.deepEqual(unsure.T.crm_messages.filter(m=>m.direction==='outbound').map(m=>[m.kind,m.status]),[['template','failed']]);
});

test('POST /crm/templates/sync: Inbox or campaign managers, Dualhook only',async()=>{
  const c=crm();
  const r=await c.run('/crm/templates/sync','POST');
  assert.deepEqual([r.status,r.body],[200,{ synced:5, approved:4, removed:0 }]);
  assert.equal(c.T.crm_audit.at(-1).action,'wa_templates_synced');
  assert.equal((await crm({ permissions:['crm:view'] }).run('/crm/templates/sync','POST')).status,403);
  assert.equal((await c.run('/crm/templates/sync','POST',null,{ ...env, CRM_DUALHOOK_API_KEY:'' })).status,503);
  assert.equal((await crm({ listFail:true }).run('/crm/templates/sync','POST')).status,502);
  const again=await c.run('/crm/templates/sync','POST');
  assert.equal(c.T.crm_templates.filter(t=>t.wa_name==='lanjut_pesanan').length,1,'upsert by Meta template id, never a duplicate');
  assert.equal(again.body.synced,5);
});

// ── Migrasi di PGlite ──
test('migration is expand-only: old rows stay, NULL template ids coexist, Meta ids are unique, category is checked',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);`);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261007021037_crm_core.sql', import.meta.url),'utf8'));
    // Data seperti produksi sebelum migrasi: template lokal tanpa id provider.
    await db.exec(`INSERT INTO public.crm_templates(name,body) VALUES ('lokal a','Isi a'),('lokal b','Isi b');`);
    const migration=await readFile(new URL('../../supabase/migrations/20261113093012_crm_template_whatsapp.sql', import.meta.url),'utf8');
    await db.exec(migration);
    await db.exec(migration);   // idempoten (IF NOT EXISTS)
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.crm_templates WHERE provider_status='not_submitted' AND provider_template_id IS NULL`)).rows[0].n,2);
    // Kode lama (insert tanpa kolom baru) tetap jalan.
    await db.exec(`INSERT INTO public.crm_templates(name,body,language) VALUES ('lokal c','Isi c','id')`);
    const upsert=`INSERT INTO public.crm_templates(name,wa_name,language,body,category,components,provider_template_id,provider_status,provider_synced_at)
      VALUES ('sapa_kembali','sapa_kembali','id','Halo {{nama}}','utility','[{"type":"BODY","text":"Halo {{nama}}"}]','1200000000000002',$1,now())
      ON CONFLICT (provider_template_id) DO UPDATE SET provider_status=EXCLUDED.provider_status`;
    await db.query(upsert,['pending']);
    await db.query(upsert,['approved']);
    assert.deepEqual((await db.query(`SELECT provider_status FROM public.crm_templates WHERE provider_template_id='1200000000000002'`)).rows,[{ provider_status:'approved' }]);
    await assert.rejects(db.exec(`INSERT INTO public.crm_templates(name,body,category) VALUES ('x','x','promo')`),/crm_templates_category_check/);
    await assert.rejects(db.exec(`INSERT INTO public.crm_templates(name,body,wa_name) VALUES ('y','y','Bad Name')`),/crm_templates_wa_name_check/);
    await db.exec(`WITH c AS (INSERT INTO public.crm_conversations(phone_norm) VALUES ('628555555555') RETURNING id)
      INSERT INTO public.crm_messages(conversation_id,direction,kind,body,status) SELECT id,'outbound','template','Halo','queued' FROM c`);
    assert.equal((await db.query(`SELECT has_table_privilege('authenticated','public.crm_templates','SELECT') r`)).rows[0].r,false,'still Worker-only');
  } finally { await db.close(); }
});
