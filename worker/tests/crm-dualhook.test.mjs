// Nomor kantor lewat Dualhook: webhook Meta asli (Webhook Override) → Inbox, kirim lewat
// Runtime API Dualhook. Payload mengikuti format Cloud API Meta; semua data sintetis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dualhookReady, dualhookInboundReady, metaContent, processMetaPayload, sendDualhookReply, applyMetaStatus,
  historyRows, contactNames, importWaHistory } from '../modules/crm/dualhook.js';
import { handleCrmDualhookWebhook, drainQuarantine, replayStored, channelStatus } from '../modules/crm/dualhook-webhook.js';
import { createCrmHandler } from '../modules/crm/handler.js';

const WABA='2600000000000001', PHONE_ID='2600000000000002', OFFICE='628333333333', CUSTOMER='628555555555';
const WAMID=(n)=>`wamid.HBgMNjI4NTU1NTU1NTU1NRUCABIYFjNFQjB${String(n).padStart(4,'0')}QUJDREVGMTIzNDU2Nzg5MAA=`;
const TS=1792900800;   // 2026-10-13T07:20:00Z
const env={ CRM_DUALHOOK_ENABLED:'true', CRM_WABA_ID:WABA, CRM_PHONE_NUMBER_ID:PHONE_ID, CRM_WHATSAPP_PRODUCTION_NUMBER:OFFICE,
  CRM_DUALHOOK_API_KEY:'dh_live_test_key_0123456789', APP_SECRET:'app-secret-for-tests' };
const envelope=(field,value)=>({ object:'whatsapp_business_account', entry:[{ id:WABA, changes:[{ field, value:{ messaging_product:'whatsapp',
  metadata:{ display_phone_number:OFFICE, phone_number_id:PHONE_ID }, ...value } }] }] });
const inbound=(n,extra)=>({ from:CUSTOMER, id:WAMID(n), timestamp:String(TS+n), type:'text', text:{ body:`Halo ${n}` }, ...extra });

// DB palsu: percakapan + pesan dengan UNIQUE(provider_message_id), cukup untuk alur webhook.
function fakeDb({ fail=false }={}) {
  const conversations=[], messages=[], patches=[], attachments=[], gets=[], imports=[], audits=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET', p=decodeURIComponent(path), body=options.body?JSON.parse(options.body):null;
    if (method==='GET') gets.push(p);
    if (fail) return { ok:false, status:503, data:{ message:'down' } };
    if (p.startsWith('/crm_conversations?on_conflict=phone_norm')) {
      if (!conversations.some(c=>c.phone_norm===body.phone_norm)) conversations.push({ id:`c${conversations.length+1}`, phone_norm:body.phone_norm, updated_at:'2026-10-01T00:00:00Z', last_message_at:null });
      return { ok:true, data:[] };
    }
    if (p.startsWith('/crm_conversations?phone_norm=eq.')) { const phone=p.match(/eq\.(\d+)/)[1]; return { ok:true, data:conversations.filter(c=>c.phone_norm===phone) }; }
    if (p.startsWith('/crm_conversations?id=eq.') && method==='PATCH') { patches.push({ path:p, body }); const c=conversations.find(x=>p.includes(`id=eq.${x.id}`)); if (c) Object.assign(c,body); return { ok:true, data:c?[c]:[] }; }
    if (p==='/crm_messages?on_conflict=provider_message_id') {
      if (messages.some(m=>m.provider_message_id===body.provider_message_id)) return { ok:true, data:[] };
      const row={ id:`m${messages.length+1}`, created_at:body.created_at||'2026-10-13T07:30:00.000Z', ...body }; messages.push(row); return { ok:true, data:[row] };
    }
    if (p.startsWith('/crm_messages?provider_message_id=eq.') && method==='GET') {
      const id=p.match(/provider_message_id=eq\.([^&]+)/)[1]; return { ok:true, data:messages.filter(m=>m.provider_message_id===id && m.direction==='outbound') };
    }
    if (p.startsWith('/crm_messages?') && method==='PATCH') {
      patches.push({ path:p, body });
      const by=(k,v)=>new RegExp(`[?&]${k}=eq\\.${v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(&|$)`).test(p);
      const hits=messages.filter(m=>(by('id',m.id) || (m.provider_message_id && by('provider_message_id',m.provider_message_id)))
        && (!p.includes('status=in.(') || p.match(/status=in\.\(([^)]*)\)/)[1].split(',').includes(m.status)));
      hits.forEach(m=>Object.assign(m,body)); return { ok:true, data:hits };
    }
    if (p==='/crm_attachments' && method==='POST') { const row={ id:'a1', ...body }; attachments.push(row); return { ok:true, data:[row] }; }
    if (p==='/rpc/crm_import_wa_history') { imports.push(body); return { ok:true, data:{ rows:body.p_messages.length, conversations_new:1, messages_inserted:body.p_messages.length, names_set:Object.keys(body.p_names).length } }; }
    if (p.startsWith('/app_users?active=eq.true')) return { ok:true, data:[{ id:'u-cs', roles:{ permissions:['crm:view','crm:inbox_manage'] } },
      { id:'u-admin', roles:{ permissions:['all'] } }, { id:'u-prod', roles:{ permissions:['produksi'] } }] };
    if (p==='/crm_audit' && method==='POST') { audits.push(body); return { ok:true, data:[] }; }
    return { ok:true, data:[] };   // onInbound & lainnya: tidak relevan di sini
  };
  return { sbFetch, conversations, messages, patches, attachments, gets, imports, audits };
}
let clock=Date.parse('2026-10-13T06:00:00Z');
const uploaded=new Map();
function bucket(initial={}) {
  const objects=new Map(Object.entries(initial));
  return { objects,
    put:async(key,body)=>{ uploaded.set(key,clock+=1000); objects.set(key,body instanceof Uint8Array?body:new TextEncoder().encode(String(body))); },
    get:async(key)=>objects.has(key)?{ arrayBuffer:async()=>objects.get(key).buffer.slice(0) }:null,
    delete:async(key)=>{ objects.delete(key); },
    list:async({ prefix, limit })=>{ const keys=[...objects.keys()].filter(k=>k.startsWith(prefix)).sort();
      return { objects:keys.slice(0,limit).map(key=>({ key, uploaded:new Date(uploaded.get(key)||0) })), truncated:keys.length>limit }; } };
}
const run=async(payload,db,{ fetchImpl=async()=>new Response('x',{status:404}) }={})=>{
  const jobs=[]; const r=await processMetaPayload(env, db.sbFetch, payload, { later:(j)=>{ if (j) jobs.push(j); }, fetchImpl });
  await Promise.all(jobs.map(j=>Promise.resolve(j).catch(()=>{}))); return r;
};

test('inbox needs the switch, both Meta ids and the office number; sending also needs a dh_live_ key and APP_SECRET',()=>{
  assert.equal(dualhookInboundReady(env),true);
  assert.equal(dualhookReady(env),true);
  for (const key of ['CRM_DUALHOOK_ENABLED','CRM_WABA_ID','CRM_PHONE_NUMBER_ID','CRM_WHATSAPP_PRODUCTION_NUMBER'])
    assert.equal(dualhookInboundReady({...env,[key]:''}),false,key);
  assert.equal(dualhookInboundReady({...env,CRM_DUALHOOK_ENABLED:'1'}),false);
  assert.equal(dualhookInboundReady({...env,CRM_DUALHOOK_API_KEY:''}),true,'receiving does not need the key');
  assert.equal(dualhookReady({...env,CRM_DUALHOOK_API_KEY:''}),false);
  assert.equal(dualhookReady({...env,CRM_DUALHOOK_API_KEY:'EAAG-meta-token'}),false,'a Meta token is never sent to Dualhook');
  assert.equal(dualhookReady({...env,APP_SECRET:''}),false);
});

test('every Cloud API message type becomes text, media, or a readable marker — nothing is dropped silently',()=>{
  assert.deepEqual(metaContent({type:'text',text:{body:' Halo kak '}}),{kind:'text',body:'Halo kak',payload:{}});
  assert.deepEqual(metaContent({type:'image',image:{id:'1234567890',mime_type:'image/jpeg',caption:'Logo'}}),
    {kind:'media',body:'Logo',payload:{media_type:'image'},media:{id:'1234567890',type:'image',fileName:'whatsapp-1234567890'}});
  assert.equal(metaContent({type:'audio',audio:{id:'1234567890',voice:true}}).payload.media_type,'voice');
  assert.equal(metaContent({type:'document',document:{id:'1234567890',filename:'desain.cdr'}}).media.fileName,'desain.cdr');
  assert.equal(metaContent({type:'location',location:{latitude:-7.6,longitude:111.5,name:'Toko'}}).body,'[Lokasi] Toko · https://maps.google.com/?q=-7.6,111.5');
  assert.equal(metaContent({type:'interactive',interactive:{type:'button_reply',button_reply:{id:'a',title:'Ya, lanjut'}}}).body,'[Jawaban tombol] Ya, lanjut');
  assert.equal(metaContent({type:'reaction',reaction:{message_id:'x',emoji:'👍'}}).body,'[Reaksi] 👍');
  assert.equal(metaContent({type:'unsupported'}).body,'[Pesan jenis baru — buka WhatsApp di HP untuk melihat]');
  assert.equal(metaContent({type:'image',image:{}}).media,null,'media without an id stays a marker');
});

test('customer message → Inbox at WhatsApp time, with the profile name; retries are idempotent',async()=>{
  const db=fakeDb();
  const payload=envelope('messages',{ contacts:[{ profile:{ name:'Toko Senja' }, wa_id:CUSTOMER }], messages:[inbound(1)] });
  assert.deepEqual(await run(payload,db),{pending:[]});
  assert.equal(db.messages.length,1);
  assert.deepEqual({...db.messages[0],id:undefined},{ id:undefined, conversation_id:'c1', provider_message_id:`wa:${WAMID(1)}`, direction:'inbound', kind:'text',
    body:'Halo 1', status:'received', provider_payload:{ provider:'dualhook' }, created_at:new Date((TS+1)*1000).toISOString() });
  assert.equal(db.conversations[0].wa_name,'Toko Senja');
  assert.equal(db.conversations[0].last_message_at,new Date((TS+1)*1000).toISOString());
  const opened=()=>db.gets.filter(p=>p==='/crm_conversations?id=eq.c1&select=*&limit=1').length;   // onInbound: buka lagi, tugaskan, beri tahu
  assert.equal(opened(),1);
  await run(payload,db);
  assert.equal(db.messages.length,1,'Meta retry does not duplicate');
  assert.equal(opened(),1,'nor notify twice');
});

test('the office number, other countries and malformed ids never become chats',async()=>{
  const db=fakeDb();
  await run(envelope('messages',{ messages:[inbound(1,{from:OFFICE}),inbound(2,{from:'14155550123'}),inbound(3,{id:'not-a-wamid'})] }),db);
  assert.equal(db.messages.length,0);
  assert.equal(db.conversations.length,0);
});

test('media is fetched through the Dualhook runtime with the dh_live_ key, never a raw Meta CDN URL',async()=>{
  const db=fakeDb(), calls=[];
  const R2=bucket();
  const fetchImpl=async(url,options={})=>{ calls.push({ url, auth:options.headers?.Authorization }); return new Response(new Uint8Array([0xff,0xd8,0xff,0xe0,1,2]),{status:200,headers:{'Content-Type':'image/jpeg'}}); };
  const jobs=[];
  await processMetaPayload({...env,CRM_PRIVATE_BUCKET:R2}, db.sbFetch, envelope('messages',{ messages:[inbound(1,{type:'image',image:{id:'987654321012',mime_type:'image/jpeg',caption:'Contoh'}})] }),
    { later:(j)=>{ if (j) jobs.push(j); }, fetchImpl });
  await Promise.all(jobs);
  assert.deepEqual(calls,[{ url:'https://api.dualhook.com/v25.0/987654321012/content', auth:'Bearer dh_live_test_key_0123456789' }]);
  assert.equal(db.attachments.length,1);
  assert.equal(db.messages[0].provider_payload.attachment_id,'a1');
  assert.equal(db.messages[0].body,'Contoh');
});

test('statuses advance CRM messages by wamid; a failure keeps Meta\'s code for the tooltip',async()=>{
  const db=fakeDb();
  db.messages.push({ id:'m9', provider_message_id:`wa:${WAMID(9)}`, direction:'outbound', status:'sent', provider_payload:{ provider:'dualhook' } });
  await run(envelope('messages',{ statuses:[{ id:WAMID(9), status:'delivered', timestamp:String(TS), recipient_id:CUSTOMER }] }),db);
  assert.equal(db.messages[0].status,'delivered');
  await run(envelope('messages',{ statuses:[{ id:WAMID(9), status:'sent', timestamp:String(TS) }] }),db);
  assert.equal(db.messages[0].status,'delivered','never moves backwards');
  db.messages.push({ id:'m10', provider_message_id:`wa:${WAMID(10)}`, direction:'outbound', status:'sent', provider_payload:{ provider:'dualhook' } });
  await run(envelope('messages',{ statuses:[{ id:WAMID(10), status:'failed', errors:[{ code:131047, title:'Re-engagement message', error_data:{ details:'More than 24 hours have passed' } }] }] }),db);
  assert.equal(db.messages[1].status,'failed');
  assert.deepEqual(db.messages[1].provider_payload,{ provider:'dualhook', error:'More than 24 hours have passed', error_code:'131047' });
  assert.equal(await applyMetaStatus(env, db.sbFetch, { id:WAMID(77), status:'read' }),false,'unknown wamid is ignored');
});

test('a reply typed on the office phone (smb_message_echoes) is an outbound message, so the chat leaves "Perlu dibalas"',async()=>{
  const db=fakeDb();
  await run(envelope('messages',{ messages:[inbound(1)] }),db);
  await run(envelope('smb_message_echoes',{ message_echoes:[{ from:OFFICE, to:CUSTOMER, id:WAMID(2), timestamp:String(TS+60), type:'text', text:{ body:'Siap kak, kami kirim desainnya' } }] }),db);
  const out=db.messages.find(m=>m.direction==='outbound');
  assert.deepEqual([out.body,out.status,out.provider_payload,out.conversation_id,out.created_at],
    ['Siap kak, kami kirim desainnya','sent',{ provider:'wa_app' },'c1',new Date((TS+60)*1000).toISOString()]);
  // Edit & hapus dari HP memperbarui pesan aslinya, tidak membuat baris baru.
  await run(envelope('smb_message_echoes',{ message_echoes:[{ from:OFFICE, to:CUSTOMER, id:WAMID(3), timestamp:String(TS+70), type:'edit',
    edit:{ original_message_id:WAMID(2), message:{ type:'text', text:{ body:'Siap kak, desain dikirim sore ini' } } } }] }),db);
  assert.equal(out.body,'Siap kak, desain dikirim sore ini');
  await run(envelope('smb_message_echoes',{ message_echoes:[{ from:OFFICE, to:CUSTOMER, id:WAMID(4), timestamp:String(TS+80), type:'revoke', revoke:{ original_message_id:WAMID(2) } }] }),db);
  assert.equal(out.body,'(pesan dihapus di HP)');
  assert.equal(db.messages.length,2);
});

test('history is imported in one RPC per chunk; phone contacts name chats; account events stay pending; API echoes ignored',async()=>{
  const db=fakeDb();
  const hist=envelope('history',{ history:[{ metadata:{ phase:0, chunk_order:1, progress:100 }, threads:[{ id:CUSTOMER, messages:[
    { from:CUSTOMER, id:WAMID(11), timestamp:String(TS-86400*30), type:'text', text:{ body:'Mau tanya harga neon' }, history_context:{ status:'READ' } },
    { from:OFFICE, id:WAMID(12), timestamp:String(TS-86400*30+60), type:'text', text:{ body:'Siap kak' }, history_context:{ status:'READ' } }] }] }] });
  assert.deepEqual(await run(hist,db),{pending:[]});
  assert.equal(db.imports.length,1);
  assert.deepEqual(db.imports[0].p_readers,['u-cs','u-admin'],'CRM users get read markers; others do not');
  assert.deepEqual(db.imports[0].p_messages.map(r=>[r.direction,r.status,r.payload.provider,r.body]),
    [['inbound','received','wa_history','Mau tanya harga neon'],['outbound','read','wa_app','Siap kak']]);
  assert.equal(db.gets.filter(p=>p.startsWith('/crm_conversations?id=eq.')).length,0,'no onInbound: no reopen, assignment or notification');
  await run(envelope('smb_app_state_sync',{ state_sync:[{ type:'contact', contact:{ full_name:'Pak Budi Neon', phone_number:'+62 855-5555-555' }, action:'add', metadata:{ timestamp:String(TS) } }] }),db);
  assert.deepEqual(db.imports[1],{ p_messages:[], p_readers:[], p_names:{ [CUSTOMER]:'Pak Budi Neon' } });
  assert.deepEqual(await run(envelope('account_update',{ event:'VERIFIED_ACCOUNT' }),db),{pending:['account_update']});
  assert.deepEqual(await run(envelope('message_echoes',{ message_echoes:[{ from:OFFICE, to:CUSTOMER, id:WAMID(5), type:'text', text:{ body:'x' } }] }),db),{pending:[]});
  assert.equal(db.messages.length,0);
});

test('history rows: direction from the sender, statuses mapped, media placeholders kept as markers, bad rows skipped',()=>{
  const { rows, declined }=historyRows({ history:[
    { threads:[{ id:CUSTOMER, messages:[
      { from:OFFICE, id:WAMID(21), timestamp:String(TS), type:'text', text:{ body:'a' }, history_context:{ status:'DELIVERED' } },
      { from:OFFICE, id:WAMID(22), timestamp:String(TS), type:'text', text:{ body:'b' }, history_context:{ status:'ERROR' } },
      { from:CUSTOMER, id:WAMID(23), timestamp:String(TS), type:'media_placeholder' },
      { from:CUSTOMER, id:'bukan-wamid', timestamp:String(TS), type:'text', text:{ body:'x' } },
      { from:CUSTOMER, id:WAMID(24), type:'text', text:{ body:'tanpa waktu' } }] },
      { id:OFFICE, messages:[{ from:OFFICE, id:WAMID(25), timestamp:String(TS), type:'text', text:{ body:'catatan sendiri' } }] },
      { id:'14155550123', messages:[{ from:'14155550123', id:WAMID(26), timestamp:String(TS), type:'text', text:{ body:'luar negeri' } }] }] },
    { errors:[{ code:2593109, title:'History sync is turned off' }] }] }, OFFICE);
  assert.deepEqual(rows.map(r=>[r.wamid,r.direction,r.status,r.kind,r.body]),[
    [WAMID(21),'outbound','delivered','text','a'],[WAMID(22),'outbound','failed','text','b'],
    [WAMID(23),'inbound','received','text','[Media — buka WhatsApp di HP untuk melihat]']]);
  assert.ok(rows.every(r=>r.payload.history===true && r.created_at===new Date(TS*1000).toISOString()));
  assert.deepEqual(declined,['2593109']);
});

test('phone contacts: numbers normalised, removals and nameless entries ignored',()=>{
  assert.deepEqual(contactNames({ state_sync:[
    { type:'contact', contact:{ full_name:'  Toko   Senja ', phone_number:'0855-5555-555' }, action:'add' },
    { type:'contact', contact:{ first_name:'Dewi', phone_number:'6281200000001' }, action:'add' },
    { type:'contact', contact:{ phone_number:'6281200000002' }, action:'add' },
    { type:'contact', contact:{ full_name:'Hapus', phone_number:'6281200000003' }, action:'remove' },
    { type:'other', contact:{ full_name:'X', phone_number:'6281200000004' } }] }),
    { [CUSTOMER]:'Toko Senja', '6281200000001':'Dewi' });
});

test('large history is imported in batches of 500; a declined share is audited',async()=>{
  const db=fakeDb();
  const many=Array.from({length:1201},(_,i)=>({ from:CUSTOMER, id:WAMID(1000+i), timestamp:String(TS-i), type:'text', text:{ body:`m${i}` } }));
  await run(envelope('history',{ history:[{ metadata:{ phase:1, chunk_order:2, progress:40 }, threads:[{ id:CUSTOMER, messages:many }] }] }),db);
  assert.deepEqual(db.imports.map(c=>c.p_messages.length),[500,500,201]);
  assert.deepEqual(await importWaHistory(env, db.sbFetch, [], {}),{ rows:0, conversations_new:0, messages_inserted:0, names_set:0 });
  await run(envelope('history',{ history:[{ errors:[{ code:2593109, title:'History sync is turned off' }] }] }),db);
  assert.deepEqual(db.audits.at(-1),{ actor_id:null, action:'wa_history_declined', entity_type:'channel', entity_id:null, details:{ codes:['2593109'] } });
});

test('media that cannot be fetched says why in provider_payload.media_error',async()=>{
  const image=envelope('messages',{ messages:[inbound(1,{type:'image',image:{id:'987654321012',mime_type:'image/jpeg'}})] });
  const jobs=[]; const db=fakeDb();
  await processMetaPayload({...env,CRM_DUALHOOK_API_KEY:''}, db.sbFetch, image, { later:(j)=>{ if (j) jobs.push(j); } });
  await Promise.all(jobs);
  assert.equal(db.messages[0].provider_payload.media_error,'no_api_key');
  const denied=fakeDb(), jobs2=[];
  await processMetaPayload({...env,CRM_PRIVATE_BUCKET:bucket()}, denied.sbFetch, image, { later:(j)=>{ if (j) jobs2.push(j); },
    fetchImpl:async()=>new Response('{"error":"unauthorized"}',{status:401}) });
  await Promise.all(jobs2);
  assert.deepEqual(denied.messages[0].provider_payload,{ provider:'dualhook', media_type:'image', media_error:'http_401' });
  assert.equal(denied.attachments.length,0);
});

// ── Webhook: karantina dulu, lalu Inbox sesudah respons ──
const PATH='callback-path-token-long-enough-for-tests', VERIFY='verification-token-long-enough';
const hookEnv=(R2)=>({...env,CRM_WEBHOOK_PATH_TOKEN:PATH,CRM_WEBHOOK_VERIFY_TOKEN:VERIFY,CRM_PRIVATE_BUCKET:R2});
const post=(payload)=>new Request(`https://api.lacosindonesia.com/crm/webhook/${PATH}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
const ctx=()=>{ const jobs=[]; return { jobs, waitUntil:(p)=>jobs.push(p), settle:()=>Promise.all(jobs) }; };

test('webhook answers 200 once the raw payload is safe, then files it into the Inbox and clears the quarantine copy',async()=>{
  const R2=bucket(), db=fakeDb(), c=ctx();
  const res=await handleCrmDualhookWebhook(post(envelope('messages',{ messages:[inbound(1)] })),hookEnv(R2),db.sbFetch,c);
  assert.equal(res.status,200);
  await c.settle();
  assert.equal(db.messages.length,1);
  assert.deepEqual([...R2.objects.keys()],[],'processed → no copy kept (content is in crm_messages)');
});

test('one-time history sync goes straight into the Inbox; nothing is left behind in storage',async()=>{
  const R2=bucket(), db=fakeDb(), c=ctx();
  await handleCrmDualhookWebhook(post(envelope('history',{ history:[{ metadata:{ phase:0, chunk_order:1, progress:55 }, threads:[{ id:CUSTOMER, messages:[inbound(31)] }] }] })),hookEnv(R2),db.sbFetch,c);
  await c.settle();
  assert.equal(db.imports.length,1);
  assert.deepEqual([...R2.objects.keys()],[]);
});

test('history that waited in pending/ before the importer existed is drained by later webhooks; big chunks wait for the admin replay',async()=>{
  const old=envelope('history',{ history:[{ threads:[{ id:CUSTOMER, messages:[inbound(41)] }] }] });
  const R2=bucket({ 'crm-webhooks/meta/pending/history/aa.json':new TextEncoder().encode(JSON.stringify(old)),
    'crm-webhooks/meta/pending/large/bb.json':new TextEncoder().encode(JSON.stringify(old)+' '.repeat(600*1024)),
    'crm-webhooks/meta/pending/account_update/cc.json':new TextEncoder().encode('{}') });
  const db=fakeDb(), c=ctx();
  await handleCrmDualhookWebhook(post(envelope('messages',{ messages:[inbound(42)] })),hookEnv(R2),db.sbFetch,c);
  await c.settle();
  assert.equal(db.imports.length,1,'pending history imported');
  assert.deepEqual([...R2.objects.keys()].sort(),['crm-webhooks/meta/pending/account_update/cc.json','crm-webhooks/meta/pending/large/bb.json'],
    'large chunk not parsed in the webhook; unsupported fields untouched');
  const r=await replayStored(hookEnv(R2), db.sbFetch);
  assert.equal(r.done,1);
  assert.equal(db.imports.length,2,'admin replay imports the large chunk');
  assert.deepEqual([...R2.objects.keys()],['crm-webhooks/meta/pending/account_update/cc.json']);
});

test('admin replay handles one large chunk per call (CPU limit) and says there is more',async()=>{
  const big=(n)=>new TextEncoder().encode(JSON.stringify(envelope('history',{ history:[{ threads:[{ id:CUSTOMER, messages:[inbound(n)] }] }] }))+' '.repeat(600*1024));
  const R2=bucket({ 'crm-webhooks/meta/pending/large/a.json':big(61), 'crm-webhooks/meta/pending/large/b.json':big(62),
    'crm-webhooks/meta/pending/invalid/c.json':new TextEncoder().encode('{}') });
  const db=fakeDb();
  assert.deepEqual(await replayStored(hookEnv(R2), db.sbFetch),{ done:1, failed:0, invalid:0, more:true });
  assert.deepEqual(await replayStored(hookEnv(R2), db.sbFetch),{ done:1, failed:0, invalid:0, more:true },'stops before the next prefix too');
  assert.deepEqual(await replayStored(hookEnv(R2), db.sbFetch),{ done:0, failed:0, invalid:1, more:false });
  assert.equal(db.imports.length,2);
  assert.deepEqual([...R2.objects.keys()],['crm-webhooks/meta/pending/invalid/c.json']);
});

test('an envelope that is still pending after reprocessing stays where it is — never deleted or duplicated',async()=>{
  const acct=new TextEncoder().encode(JSON.stringify(envelope('account_update',{ event:'VERIFIED_ACCOUNT' })));
  const R2=bucket({ 'crm-webhooks/meta/pending/account_update/cc.json':acct, 'crm-webhooks/meta/pending/large/bb.json':new Uint8Array(2000).fill(32) });
  const db=fakeDb();
  assert.deepEqual(await drainQuarantine(hookEnv(R2), db.sbFetch, { prefixes:['crm-webhooks/meta/pending/'], maxBytes:1000 }),
    { done:1, failed:0, invalid:1, more:false });
  assert.deepEqual([...R2.objects.keys()].sort(),['crm-webhooks/meta/pending/account_update/cc.json','crm-webhooks/meta/pending/large/bb.json']);
});

test('admin replay re-checks events once stored as invalid: fixed ids → imported, still wrong → left where they are',async()=>{
  const good=envelope('messages',{ messages:[inbound(51)] }), bad=envelope('messages',{ messages:[inbound(52)] }); bad.entry[0].id='2611111111111111';
  const R2=bucket({ 'crm-webhooks/meta/pending/invalid/good.json':new TextEncoder().encode(JSON.stringify(good)),
    'crm-webhooks/meta/pending/invalid/bad.json':new TextEncoder().encode(JSON.stringify(bad)) });
  const db=fakeDb();
  assert.deepEqual(await replayStored(hookEnv(R2), db.sbFetch),{ done:1, failed:0, invalid:1, more:false });
  assert.deepEqual(db.messages.map(m=>m.body),['Halo 51']);
  assert.deepEqual([...R2.objects.keys()],['crm-webhooks/meta/pending/invalid/bad.json']);
});

test('database down: payload stays quarantined; a later webhook drains it into the Inbox',async()=>{
  const R2=bucket(), down=fakeDb({ fail:true }), c1=ctx();
  assert.equal((await handleCrmDualhookWebhook(post(envelope('messages',{ messages:[inbound(1)] })),hookEnv(R2),down.sbFetch,c1)).status,200);
  await c1.settle();
  assert.equal([...R2.objects.keys()].filter(k=>k.startsWith('crm-webhooks/quarantine/')).length,1);
  const db=fakeDb(), c2=ctx();
  await handleCrmDualhookWebhook(post(envelope('messages',{ messages:[inbound(2)] })),hookEnv(R2),db.sbFetch,c2);
  await c2.settle();
  assert.deepEqual(db.messages.map(m=>m.body).sort(),['Halo 1','Halo 2']);
  assert.deepEqual([...R2.objects.keys()],[]);
});

test('switch off: still quarantined only (as before); drain moves envelopes of another WABA aside',async()=>{
  const R2=bucket(), db=fakeDb(), c=ctx();
  await handleCrmDualhookWebhook(post(envelope('messages',{ messages:[inbound(1)] })),{...hookEnv(R2),CRM_DUALHOOK_ENABLED:'false'},db.sbFetch,c);
  await c.settle();
  assert.equal(db.messages.length,0);
  assert.equal(R2.objects.size,1);
  const other=envelope('messages',{ messages:[inbound(2)] }); other.entry[0].id='2699999999999999';
  await R2.put('crm-webhooks/quarantine/zz.json',new TextEncoder().encode(JSON.stringify(other)));
  const r=await drainQuarantine({...hookEnv(R2)}, db.sbFetch, { limit:10 });
  assert.deepEqual(r,{ done:1, failed:0, invalid:1, more:false });
  assert.deepEqual(db.messages.map(m=>m.body),['Halo 1']);
  assert.deepEqual([...R2.objects.keys()],['crm-webhooks/meta/pending/invalid/zz.json']);
  // Potongan riwayat megabyte tidak di-parse saat menguras (batas CPU paket gratis).
  await R2.put('crm-webhooks/quarantine/big.json',new Uint8Array(600*1024).fill(32));
  assert.deepEqual(await drainQuarantine({...hookEnv(R2)}, db.sbFetch, { limit:10 }),{ done:0, failed:0, invalid:1, more:false });
  assert.ok(R2.objects.has('crm-webhooks/meta/pending/large/big.json') && !R2.objects.has('crm-webhooks/quarantine/big.json'));
});

test('channel status names missing secrets, counts what arrived, and shows the ids Meta actually sends',async()=>{
  const R2=bucket(), c=ctx();
  const wrong={...hookEnv(R2),CRM_WABA_ID:'2611111111111111',CRM_DUALHOOK_API_KEY:''};
  await handleCrmDualhookWebhook(post(envelope('messages',{ messages:[inbound(1)] })),wrong,fakeDb().sbFetch,c);
  await c.settle();
  const s=await channelStatus(wrong);
  assert.deepEqual(s.missing,['CRM_DUALHOOK_API_KEY']);
  assert.deepEqual([s.inbound_ready,s.send_ready],[true,false]);
  assert.equal(s.storage['pending/invalid'].count,1);
  assert.deepEqual({...s.seen,at:undefined},{ at:undefined, field:'messages', waba_id:WABA, phone_number_id:PHONE_ID });
  assert.equal(s.ids_match,false,'admin sees the WABA id to copy into CRM_WABA_ID');
  const ok=await channelStatus(hookEnv(bucket()));
  assert.deepEqual([ok.missing,ok.storage,ok.seen,ok.ids_match],[[],{},null,null]);
});

// ── Kirim lewat Runtime API ──
test('reply goes to the Dualhook runtime (Graph-compatible) with the dh_live_ key and returns the wamid',async()=>{
  const calls=[];
  const ok=async(url,options)=>{ calls.push({ url, auth:options.headers.Authorization, body:JSON.parse(options.body) });
    return new Response(JSON.stringify({ messaging_product:'whatsapp', contacts:[{ input:CUSTOMER, wa_id:CUSTOMER }], messages:[{ id:WAMID(7) }] }),{status:200}); };
  assert.deepEqual(await sendDualhookReply(env,CUSTOMER,{ text:'  Siap kak  ' },{ fetchImpl:ok }),{ wamid:WAMID(7) });
  await sendDualhookReply(env,CUSTOMER,{ text:'Desainnya', media:{ url:'https://api.example/crm/media/x?exp=1&sig=2', type:'image' } },{ fetchImpl:ok });
  await sendDualhookReply(env,CUSTOMER,{ media:{ url:'https://api.example/crm/media/y?exp=1&sig=2', type:'document', filename:'SPH.pdf' } },{ fetchImpl:ok });
  assert.deepEqual(calls.map(c=>[c.url,c.auth]),Array(3).fill([`https://api.dualhook.com/v25.0/${PHONE_ID}/messages`,'Bearer dh_live_test_key_0123456789']));
  assert.deepEqual(calls.map(c=>c.body),[
    { messaging_product:'whatsapp', recipient_type:'individual', to:CUSTOMER, type:'text', text:{ body:'Siap kak', preview_url:false } },
    { messaging_product:'whatsapp', recipient_type:'individual', to:CUSTOMER, type:'image', image:{ link:'https://api.example/crm/media/x?exp=1&sig=2', caption:'Desainnya' } },
    { messaging_product:'whatsapp', recipient_type:'individual', to:CUSTOMER, type:'document', document:{ link:'https://api.example/crm/media/y?exp=1&sig=2', filename:'SPH.pdf' } }]);
});

test('send failures: 4xx = certainly not sent (with Meta\'s reason), 5xx/timeout/odd 200 = uncertain; bad input never calls out',async()=>{
  const reply=(status,body)=>async()=>new Response(JSON.stringify(body),{status});
  await assert.rejects(sendDualhookReply(env,CUSTOMER,{ text:'Halo' },{ fetchImpl:reply(400,{ error:{ message:'(#131047) Re-engagement message', code:131047, error_data:{ details:'More than 24 hours have passed' } } }) }),
    e=>e.uncertain===false && /More than 24 hours have passed · kode 131047 · HTTP 400/.test(e.reason));
  await assert.rejects(sendDualhookReply(env,CUSTOMER,{ text:'Halo' },{ fetchImpl:reply(502,{}) }),e=>e.uncertain===true);
  await assert.rejects(sendDualhookReply(env,CUSTOMER,{ text:'Halo' },{ fetchImpl:reply(200,{ messages:[] }) }),e=>e.uncertain===true);
  await assert.rejects(sendDualhookReply(env,CUSTOMER,{ text:'Halo' },{ fetchImpl:async()=>{ throw new TypeError('fetch failed'); } }),e=>e.uncertain===true);
  const never=async()=>{ throw new Error('must not call'); };
  await assert.rejects(sendDualhookReply(env,OFFICE,{ text:'Halo' },{ fetchImpl:never }),/tidak valid/);
  await assert.rejects(sendDualhookReply(env,CUSTOMER,{ text:'x'.repeat(4097) },{ fetchImpl:never }),/4096/);
  await assert.rejects(sendDualhookReply({...env,CRM_DUALHOOK_API_KEY:''},CUSTOMER,{ text:'Halo' },{ fetchImpl:never }),/belum siap/);
});

// ── Handler CRM: health, jendela 24 jam, kirim, replay ──
const USER_ID='11111111-1111-4111-8111-111111111111', CONV='22222222-2222-4222-8222-222222222222';
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
function crm({ lastIn={ created_at:new Date(Date.now()-3600e3).toISOString(), provider:'dualhook' }, role='cs', permissions=['crm:view','crm:inbox_manage'], send }={}) {
  const writes=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET', p=decodeURIComponent(path);
    if (method!=='GET') writes.push({ path:p, method, body:options.body?JSON.parse(options.body):null });
    if (p.startsWith(`/app_users?id=eq.${USER_ID}`)) return { ok:true, data:[{ id:USER_ID, active:true, role, roles:{ kind:role, nama:role, permissions } }] };
    if (p===`/crm_conversations?id=eq.${CONV}&limit=1`) return { ok:true, data:[{ id:CONV, phone_norm:CUSTOMER, status:'open' }] };
    if (p.startsWith(`/crm_messages?conversation_id=eq.${CONV}&direction=eq.inbound`)) {
      const only=p.match(/provider_payload->>provider=in\.\(([^)]*)\)/);
      return { ok:true, data:lastIn && (!only || only[1].split(',').includes(lastIn.provider)) ? [lastIn] : [] };
    }
    if (p==='/crm_messages' && method==='POST') return { ok:true, data:[{ id:'m1', ...JSON.parse(options.body), created_at:'2026-10-13T07:00:00Z' }] };
    if (p.startsWith('/crm_messages?id=eq.m1&status=eq.queued')) return { ok:true, data:[{ id:'m1', status:'sent' }] };
    return { ok:true, data:[] };
  };
  const sent=[];
  const handler=createCrmHandler({ sbFetch, ...helpers, dualhook:async(e,to,m)=>{ sent.push({ to, m }); return send ? send() : { wamid:WAMID(8) }; },
    waba:async()=>{ throw new Error('Kirimi must not be used'); } });
  const e={ ...env, CRM_PRIVATE_BUCKET:bucket(), CRM_KIRIMI_WABA_ENABLED:'true', CRM_KIRIMI_USER_CODE:'u', CRM_KIRIMI_SECRET:'s',
    CRM_KIRIMI_WABA_ID:'2600000000000009', CRM_KIRIMI_WABA_PHONE_ID:'2600000000000008' };
  const req=(path,method='GET',body)=>new Request(`https://api.lacosindonesia.com${path}`,{ method, ...(body?{ headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }:{}) });
  return { run:(path,method,body,envOver=e)=>handler(req(path,method,body),envOver,'',{ userId:USER_ID, role, permissions, nama:'CS' }), writes, sent, env:e };
}

test('Dualhook takes over from Kirimi: health says dualhook, replies go out through it and are recorded with the wamid',async()=>{
  const c=crm();
  const health=await c.run('/crm/health');
  assert.deepEqual([health.body.channel,health.body.provider],['connected','dualhook']);
  const res=await c.run(`/crm/conversations/${CONV}/send`,'POST',{ body:'Siap kak' });
  assert.equal(res.status,201);
  assert.deepEqual(c.sent,[{ to:CUSTOMER, m:{ text:'Siap kak', media:null } }]);
  assert.deepEqual(c.writes.find(w=>w.path==='/crm_messages').body.provider_payload,{ provider:'dualhook', sent_by:USER_ID });
  assert.deepEqual(c.writes.find(w=>w.path==='/crm_messages?id=eq.m1&status=eq.queued').body,{ status:'sent', provider_message_id:`wa:${WAMID(8)}` });
  const thread=await c.run(`/crm/conversations/${CONV}`);
  assert.deepEqual([thread.body.reply.via,thread.body.reply.open],['dualhook',true]);
});

test('the 24h window counts customer messages that came in through Kirimi before the switch',async()=>{
  const viaKirimi=crm({ lastIn:{ created_at:new Date(Date.now()-3600e3).toISOString(), provider:'kirimi_waba' } });
  assert.equal((await viaKirimi.run(`/crm/conversations/${CONV}/send`,'POST',{ body:'Halo' })).status,201);
  const stale=crm({ lastIn:{ created_at:new Date(Date.now()-25*3600e3).toISOString(), provider:'dualhook' } });
  const res=await stale.run(`/crm/conversations/${CONV}/send`,'POST',{ body:'Halo' });
  assert.equal(res.status,422);
  assert.match(res.body.error,/24 jam/);
  assert.equal(stale.sent.length,0);
});

test('channel status is for CRM admins only',async()=>{
  assert.equal((await crm().run('/crm/channel/status')).status,403);
  const admin=crm({ role:'admin', permissions:['all'] });
  const s=await admin.run('/crm/channel/status');
  assert.equal(s.status,200);
  assert.deepEqual([s.body.inbound_ready,s.body.send_ready,s.body.missing.includes('CRM_WEBHOOK_PATH_TOKEN')],[true,true,true]);
});

test('replay of the quarantine is for CRM admins only, and only when the inbox side is configured',async()=>{
  assert.equal((await crm().run('/crm/channel/replay','POST')).status,403);
  const admin=crm({ role:'admin', permissions:['all'] });
  assert.deepEqual((await admin.run('/crm/channel/replay','POST')).body,{ done:0, failed:0, invalid:0, more:false });
  assert.equal((await admin.run('/crm/channel/replay','POST',undefined,{ ...admin.env, CRM_DUALHOOK_ENABLED:'false' })).status,503);
});
