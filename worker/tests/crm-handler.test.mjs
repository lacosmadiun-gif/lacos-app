import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrmHandler, mergeCrmContacts, normalizeCrmPhone, threadPage } from '../modules/crm/handler.js';

const USER_ID='11111111-1111-4111-8111-111111111111';
const ADMIN_ID='22222222-2222-4222-8222-222222222222';
const CAMPAIGN_ID='33333333-3333-4333-8333-333333333333';
const CONVERSATION_ID='44444444-4444-4444-8444-444444444444';
const user=(permissions=['crm:view'])=>({userId:USER_ID,role:'cs',permissions,nama:'CS'});
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
// route() boleh mengembalikan fail('pesan') untuk mensimulasikan objek DB yang belum ada.
const FAIL=Symbol('fail'); const fail=(message)=>({[FAIL]:message});
const TRIAGE_MISSING=(path)=>path.startsWith('/crm_assignment')||path==='/rpc/crm_inbox_list_v2'?fail('Could not find the table public.crm_assignment in the schema cache'):null;
// Bawaan = CS sungguhan: CRM + modul penjualan (angka uang terlihat). Tanpa penjualan/keuangan
// angka uang disembunyikan — diuji di crm-uang.test.mjs.
function setup(route, auth={permissions:['crm:view','penjualan'],kind:'cs'}) {
  const writes=[];
  const sbFetch=async(_env,path,options={})=>{
    if(options.method && options.method!=='GET') writes.push({path,options});
    // Cek sesi selalu user tes; query app_users lain boleh dijawab route.users.
    const session=[{id:USER_ID,active:true,role:auth.kind,roles:{kind:auth.kind,nama:auth.kind,permissions:auth.permissions}}];
    const data=path.startsWith(`/app_users?id=eq.${USER_ID}&select=id,active,role,`)?session
      :path.startsWith('/app_users?')?(route.users?route.users(path):session):route(path,options);
    return data&&data[FAIL]?{ok:false,data:{message:data[FAIL]}}:{ok:true,data};
  };
  return { handler:createCrmHandler({sbFetch,...helpers}),writes };
}
const request=(path,method='GET',body)=>new Request(`https://api.lacosindonesia.com${path}`,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});

test('normalization never merges invalid numbers; flags ambiguous identity',()=>{
  assert.equal(normalizeCrmPhone('0818-0339-0888'),'6281803390888');
  assert.equal(normalizeCrmPhone('+62 818-0339-0888'),'6281803390888');
  assert.equal(normalizeCrmPhone('abc'),null);
  const result=mergeCrmContacts(
    [{id:'c1',nama:'PT A',telepon:'0818-0339-0888'}],
    [{id:'l1',nama:'Orang B',whatsapp:'+62 818-0339-0888'}],
    [{phone_norm:'6281803390888',status:'opted_in'}],
  );
  assert.equal(result.length,1);
  assert.equal(result[0].ambiguous,true);
  assert.equal(result[0].marketing_consent,'opted_in');
});

test('ERP contacts without valid WhatsApp stay visible but never become campaign recipients',async()=>{
  const rows=mergeCrmContacts(
    [{id:USER_ID,nama:'Pelanggan tanpa nomor',telepon:null}],
    [{id:ADMIN_ID,nama:'Lead nomor salah',whatsapp:'belum ada',status:'new'}],
  );
  assert.equal(rows.length,2);
  assert.ok(rows.every(c=>c.phone_norm===null && c.marketing_consent==='unknown'));
  assert.ok(rows.some(c=>c.contact_key===`customer-${USER_ID}`));
  const {handler}=setup(path=>{
    if(path.startsWith('/customers?')) return [{id:USER_ID,nama:'Pelanggan tanpa nomor',telepon:null}];
    if(path.startsWith('/leads?') || path.startsWith('/crm_marketing_consents?') || path.startsWith('/orders?')) return [];
    return [];
  });
  const list=await handler(request('/crm/contacts'),{},'',user());
  assert.equal(list.body.length,1);
  const detail=await handler(request(`/crm/contacts/customer-${USER_ID}`),{},'',user());
  assert.equal(detail.status,200);
  assert.equal(detail.body.name,'Pelanggan tanpa nomor');
  assert.equal(detail.body.orders.length,0);
});

test('CRM access requires exact CRM permission',async()=>{
  const {handler,writes}=setup(()=>[],{permissions:['marketing:view'],kind:'cs'});
  const result=await handler(request('/crm/health'),{},'',user(['crm:view']));
  assert.equal(result.status,403);
  assert.equal(writes.length,0);
});

test('disconnected send never writes a message or recipient queue',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_conversations?')?[{id:CONVERSATION_ID}]:[],{permissions:['crm:view','crm:inbox_manage'],kind:'cs'});
  const result=await handler(request(`/crm/conversations/${CONVERSATION_ID}/send`,'POST',{body:'halo'}),{},'',user(['crm:view','crm:inbox_manage']));
  assert.equal(result.status,503);
  assert.match(result.body.error,/belum terhubung/);
  assert.equal(writes.length,0);
});

test('Kirimi pilot send is unavailable without configuration and is not a campaign bypass',async()=>{
  const {handler,writes}=setup(()=>[],{permissions:['all'],kind:'admin'});
  const result=await handler(request('/crm/pilot/send','POST',{message:'Halo'}),{},'',user(['all']));
  assert.equal(result.status,503);
  assert.equal(writes.length,0);
});

test('non-admin cannot send via Kirimi pilot even with CRM permissions',async()=>{
  const {handler,writes}=setup(()=>[],{permissions:['crm:view','crm:campaign_approve'],kind:'cs'});
  const result=await handler(request('/crm/pilot/send','POST',{message:'Halo'}),{},'',user());
  assert.equal(result.status,403);
  assert.equal(writes.length,0);
});

test('campaign preview includes only explicit opt-in and applies segment',async()=>{
  const {handler,writes}=setup(path=>{
    if(path.startsWith('/crm_campaigns?')) return [{id:CAMPAIGN_ID,audience_filter:{source:['lead'],lead_status:'new'}}];
    if(path.startsWith('/customers?')) return [{id:'c1',nama:'Pelanggan',telepon:'081800000001'}];
    if(path.startsWith('/leads?')) return [
      {id:'l1',nama:'Lead Baru',whatsapp:'081800000002',status:'new'},
      {id:'l2',nama:'Lead Lama',whatsapp:'081800000003',status:'contacted'},
    ];
    if(path.startsWith('/crm_marketing_consents?')) return [
      {phone_norm:'6281800000001',status:'opted_in'},
      {phone_norm:'6281800000002',status:'opted_in'},
    ];
    return [];
  });
  const result=await handler(request(`/crm/campaigns/${CAMPAIGN_ID}/preview`),{},'',user());
  assert.equal(result.status,200);
  assert.equal(result.body.count,1);
  assert.equal(result.body.recipients[0].name,'Lead Baru');
  assert.equal(result.body.estimated_cost,null);
  assert.equal(writes.length,0);
});

test('campaign creator cannot approve own draft even as admin',async()=>{
  const {handler,writes}=setup(path=>{
    if(path.startsWith('/crm_campaigns?')) return [{id:CAMPAIGN_ID,created_by:USER_ID,status:'pending_approval'}];
    return [];
  },{permissions:['all'],kind:'admin'});
  const result=await handler(request(`/crm/campaigns/${CAMPAIGN_ID}/approve`,'POST'),{},'',user(['all']));
  assert.equal(result.status,403);
  assert.equal(writes.length,0);
});

test('recipient status can be read without creating a send queue',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_campaigns?')
    ? [{id:CAMPAIGN_ID,status:'approved'}]
    : path.startsWith('/crm_campaign_recipients?') ? [] : []);
  const result=await handler(request(`/crm/campaigns/${CAMPAIGN_ID}/recipients`),{},'',user());
  assert.equal(result.status,200);
  assert.deepEqual(result.body,[]);
  assert.equal(writes.length,0);
});

test('non-admin cannot approve another creator campaign',async()=>{
  const {handler,writes}=setup(path=>{
    if(path.startsWith('/crm_campaigns?')) return [{id:CAMPAIGN_ID,created_by:ADMIN_ID,status:'pending_approval'}];
    return [];
  },{permissions:['crm:view','crm:campaign_approve'],kind:'cs'});
  const result=await handler(request(`/crm/campaigns/${CAMPAIGN_ID}/approve`,'POST'),{},'',user(['crm:view','crm:campaign_approve']));
  assert.equal(result.status,403);
  assert.equal(writes.length,0);
});

test('unexpected database errors do not leak SQL details to CRM clients',async()=>{
  const sbFetch=async(_env,path)=>path.startsWith('/app_users?')
    ? {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view']}}]}
    : {ok:false,data:{message:'relation public.secret_table does not exist'}};
  const handler=createCrmHandler({sbFetch,...helpers});
  const originalError=console.error;
  let result;
  try { console.error=()=>{}; result=await handler(request('/crm/contacts'),{},'',user()); }
  finally { console.error=originalError; }
  assert.equal(result.status,500);
  assert.doesNotMatch(result.body.error,/secret_table|relation/i);
});

test('known order-conversion conflict is returned without creating a deal',async()=>{
  const sbFetch=async(_env,path)=>path.startsWith('/app_users?')
    ? {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view','crm:pipeline_manage']}}]}
    : path==='/rpc/crm_convert_opportunity'
      ? {ok:false,data:{message:'Nomor cocok ke beberapa pelanggan; tautkan pelanggan secara manual'}}
      : {ok:true,data:[]};
  const handler=createCrmHandler({sbFetch,...helpers});
  const result=await handler(request(`/crm/opportunities/${CAMPAIGN_ID}/convert`,'POST'),{},'',user());
  assert.equal(result.status,409);
  assert.match(result.body.error,/beberapa pelanggan/);
});

const OPP_ID='55555555-5555-4555-8555-555555555555';
const TEMPLATE_ID='66666666-6666-4666-8666-666666666666';
const pipelineUser=user(['crm:view','crm:pipeline_manage']);

test('opportunity list embeds contact, owner and ERP order names',async()=>{
  let seen='';
  const {handler}=setup(path=>{ if(path.startsWith('/crm_opportunities?')) seen=path; return []; });
  const result=await handler(request('/crm/opportunities'),{},'',user());
  assert.equal(result.status,200);
  assert.match(seen,/customer:customers\(nama\)/);
  assert.match(seen,/owner:app_users!crm_opportunities_owner_id_fkey\(nama\)/);
  assert.match(seen,/erp_order:orders\(nomor_order,status\)/);
});

test('opportunity edit accepts title and amount, rejects invalid values and converted deals',async()=>{
  const opp={id:OPP_ID,stage:'prospect',order_id:null};
  const {handler,writes}=setup(path=>path.startsWith('/crm_opportunities?')?[opp]:[],{permissions:['crm:view','crm:pipeline_manage','penjualan'],kind:'cs'});
  const ok1=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{title:'  Neon box  ',amount_estimate:'1500000'}),{},'',pipelineUser);
  assert.equal(ok1.status,200);
  const body=JSON.parse(writes.find(w=>w.path.startsWith('/crm_opportunities?')).options.body);
  assert.equal(body.title,'Neon box');
  assert.equal(body.amount_estimate,1500000);
  assert.equal(body.stage,undefined);
  for (const bad of [{title:'  '},{amount_estimate:-1},{amount_estimate:'abc'},{stage:'deal'},{}]) {
    const r=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',bad),{},'',pipelineUser);
    assert.equal(r.status,422,JSON.stringify(bad));
  }
  opp.order_id=CAMPAIGN_ID;
  const converted=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{title:'Baru'}),{},'',pipelineUser);
  assert.equal(converted.status,409);
});

test('conversion returns the ERP order number',async()=>{
  const {handler}=setup(path=>path==='/rpc/crm_convert_opportunity'?CAMPAIGN_ID:path.startsWith('/orders?')?[{nomor_order:'LCS-0042'}]:[],{permissions:['crm:view','crm:pipeline_manage'],kind:'cs'});
  const result=await handler(request(`/crm/opportunities/${OPP_ID}/convert`,'POST'),{},'',pipelineUser);
  assert.equal(result.status,200);
  assert.deepEqual(result.body,{order_id:CAMPAIGN_ID,nomor_order:'LCS-0042'});
});

test('template edit requires permission and only touches unsubmitted templates',async()=>{
  const denied=setup(()=>[]);
  const r1=await denied.handler(request(`/crm/templates/${TEMPLATE_ID}`,'PATCH',{name:'X'}),{},'',user());
  assert.equal(r1.status,403);
  assert.equal(denied.writes.length,0);
  const manage={permissions:['crm:view','crm:campaign_manage'],kind:'cs'};
  const ok1=setup(path=>path.startsWith('/crm_templates?')?[{id:TEMPLATE_ID,name:'Promo'}]:[],manage);
  const r2=await ok1.handler(request(`/crm/templates/${TEMPLATE_ID}`,'PATCH',{name:'Promo',body:'Halo {{nama}}'}),{},'',user());
  assert.equal(r2.status,200);
  assert.match(ok1.writes[0].path,/provider_status=eq\.not_submitted/);
  const frozen=setup(()=>[],manage);
  const r3=await frozen.handler(request(`/crm/templates/${TEMPLATE_ID}`,'PATCH',{body:'Baru'}),{},'',user());
  assert.equal(r3.status,409);
  const empty=setup(()=>[],manage);
  const r4=await empty.handler(request(`/crm/templates/${TEMPLATE_ID}`,'PATCH',{name:' '}),{},'',user());
  assert.equal(r4.status,422);
});

test('template used by a submitted campaign cannot be edited',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_campaigns?')?[{id:CAMPAIGN_ID}]:[{id:TEMPLATE_ID}],{permissions:['crm:view','crm:campaign_manage'],kind:'cs'});
  const result=await handler(request(`/crm/templates/${TEMPLATE_ID}`,'PATCH',{body:'Isi baru'}),{},'',user());
  assert.equal(result.status,409);
  assert.equal(writes.length,0);
});

test('inbox list uses the read-aware RPC for the current user',async()=>{
  let rpcBody=null;
  const {handler}=setup((path,options)=>{ if(path==='/rpc/crm_inbox_list'){ rpcBody=JSON.parse(options.body); return [{id:CONVERSATION_ID,unread:2}]; } return TRIAGE_MISSING(path)||[]; });
  const originalWarn=console.warn; let result;
  try { console.warn=()=>{}; result=await handler(request('/crm/conversations'),{},'',user()); } finally { console.warn=originalWarn; }
  assert.equal(result.status,200);
  assert.deepEqual(rpcBody,{p_user:USER_ID});
  assert.equal(result.body[0].unread,2);
});

test('inbox list falls back to the plain list while the read migration is missing',async()=>{
  const sbFetch=async(_env,path)=>path.startsWith('/app_users?')
    ? {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view']}}]}
    : path==='/rpc/crm_inbox_list'
      ? {ok:false,data:{message:'Could not find the function public.crm_inbox_list'}}
      : {ok:true,data:[{id:CONVERSATION_ID,status:'open'}]};
  const handler=createCrmHandler({sbFetch,...helpers});
  const originalWarn=console.warn; let result;
  try { console.warn=()=>{}; result=await handler(request('/crm/conversations'),{},'',user()); }
  finally { console.warn=originalWarn; }
  assert.equal(result.status,200);
  assert.equal(result.body[0].id,CONVERSATION_ID);
});

test('marking a conversation read upserts only the caller marker',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_conversations?')?[{id:CONVERSATION_ID}]:[]);
  const result=await handler(request(`/crm/conversations/${CONVERSATION_ID}/read`,'POST'),{},'',user());
  assert.equal(result.status,200);
  assert.equal(writes.length,1);
  assert.match(writes[0].path,/^\/crm_conversation_reads\?on_conflict=conversation_id,user_id$/);
  const body=JSON.parse(writes[0].options.body);
  assert.equal(body.user_id,USER_ID);
  assert.equal(body.conversation_id,CONVERSATION_ID);
});

// ── Linimasa chat: halaman terbaru + kursor ─────────────────────────────────
const at=(n)=>`2026-10-08T03:${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}.${String(n).padStart(6,'0')}+00:00`;
test('threadPage: newest items across messages and notes, ascending, cursor at the oldest',()=>{
  const messages=Array.from({length:6},(_,i)=>({id:`m${i}`,created_at:at(i*2)})).reverse();   // 0,2,4,6,8,10
  const notes=Array.from({length:6},(_,i)=>({id:`n${i}`,created_at:at(i*2+1)})).reverse();     // 1,3,5,7,9,11
  const p=threadPage(messages,notes,5);
  assert.deepEqual(p.messages.map(m=>m.id),['m4','m5'],'8, 10');
  assert.deepEqual(p.notes.map(n=>n.id),['n3','n4','n5'],'7, 9, 11');
  assert.equal(p.has_more,true);
  assert.equal(p.before,at(7));
  const last=threadPage([{id:'m0',created_at:at(0)}],[],5);
  assert.equal(last.has_more,false); assert.equal(last.before,null);
});

test('threadPage: items sharing the boundary timestamp move to the next page, never skipped',()=>{
  const same='2026-10-08T03:00:00.5+00:00';
  const messages=[{id:'new',created_at:'2026-10-08T03:00:01+00:00'},{id:'a',created_at:same},{id:'b',created_at:'2026-10-08T03:00:00.500000+00:00'}];
  const p=threadPage(messages,[],2);
  assert.deepEqual(p.messages.map(m=>m.id),['new'],'a (in page) and b (beyond) share a timestamp');
  assert.equal(p.before,'2026-10-08T03:00:01+00:00');
  const micro=threadPage([{id:'x',created_at:'2026-10-08T03:00:00.0005+00:00'},{id:'y',created_at:'2026-10-08T03:00:00.0004+00:00'}],[],1);
  assert.deepEqual(micro.messages.map(m=>m.id),['x'],'sub-millisecond order kept');
});

test('conversation detail: newest page first, before cursor, no attachments on older pages',async()=>{
  const seen=[];
  const {handler}=setup(path=>{
    seen.push(path);
    if(path.startsWith('/crm_conversations?')) return [{id:CONVERSATION_ID,phone_norm:'6281200000001'}];
    if(path.startsWith('/crm_messages?')) return [{id:'m2',direction:'inbound',created_at:at(2)},{id:'m1',direction:'inbound',created_at:at(1)}];
    if(path.startsWith('/crm_notes?')) return [];
    if(path.startsWith('/crm_attachments?')) return [{id:'f1'}];
    return [];
  });
  const first=await handler(request(`/crm/conversations/${CONVERSATION_ID}`),{},'',user());
  assert.equal(first.status,200);
  assert.deepEqual(first.body.messages.map(m=>m.id),['m1','m2']);
  assert.equal(first.body.has_more,false);
  assert.deepEqual(first.body.attachments,[{id:'f1'}]);
  const msgQuery=seen.find(p=>p.startsWith('/crm_messages?'));
  assert.match(msgQuery,/order=created_at\.desc,id\.desc&limit=201$/);
  assert.doesNotMatch(msgQuery,/created_at=lt\./);

  seen.length=0;
  const cursor=at(1);
  const older=await handler(request(`/crm/conversations/${CONVERSATION_ID}?before=${encodeURIComponent(cursor)}`),{},'',user());
  assert.equal(older.status,200);
  assert.equal(older.body.attachments,undefined);
  assert.ok(!seen.some(p=>p.startsWith('/crm_attachments?')));
  for(const table of ['crm_messages','crm_notes'])
    assert.ok(seen.find(p=>p.startsWith(`/${table}?`)).includes(`created_at=lt.${encodeURIComponent(cursor)}`),`${table} filtered with an encoded cursor (+ must not become a space)`);

  for(const bad of ['kemarin','2026-10-08','2026-10-08T03:00:00+00:00)&id=gt.0'])
    assert.equal((await handler(request(`/crm/conversations/${CONVERSATION_ID}?before=${encodeURIComponent(bad)}`),{},'',user())).status,422,bad);
});

const CTX_CUSTOMER='abababab-abab-4bab-8bab-abababababab', CTX_LEAD='bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc';
test('contact detail lists open opportunities by phone, customer or lead without syncing ERP',async()=>{
  const seen=[];
  const {handler,writes}=setup(path=>{
    seen.push(path);
    if(path.startsWith('/customers?')) return [{id:CTX_CUSTOMER,nama:'PT Kontak',telepon:'081200000001'}];
    if(path.startsWith('/leads?')) return [{id:CTX_LEAD,nama:'PT Kontak',whatsapp:'081200000001',status:'new'}];
    if(path.startsWith('/crm_opportunities?')) return [{id:OPP_ID,title:'Neon',stage:'quote'}];
    return [];
  });
  const r=await handler(request('/crm/contacts/6281200000001'),{},'',user());
  assert.equal(r.status,200);
  assert.deepEqual(r.body.opportunities.map(o=>o.id),[OPP_ID]);
  const q=seen.find(p=>p.startsWith('/crm_opportunities?'));
  assert.ok(q.includes(`or=(phone_norm.eq.6281200000001,customer_id.in.(${CTX_CUSTOMER}),lead_id.in.(${CTX_LEAD}))`));
  assert.ok(q.includes('stage=not.in.(deal,lost)'));
  assert.ok(q.includes('owner:app_users!crm_opportunities_owner_id_fkey(nama)'),'same shape as the pipeline, so the detail dialog works');
  assert.equal(writes.length,0,'no ERP status sync from a read');
});

const QR_ID='77777777-7777-4777-8777-777777777777';
const inboxManager={permissions:['crm:view','crm:inbox_manage'],kind:'cs'};

test('quick replies report unavailable instead of failing while the migration is missing',async()=>{
  const sbFetch=async(_env,path)=>path.startsWith('/app_users?')
    ? {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view','crm:inbox_manage']}}]}
    : {ok:false,data:{code:'PGRST205',message:"Could not find the table 'public.crm_quick_replies' in the schema cache"}};
  const handler=createCrmHandler({sbFetch,...helpers});
  const list=await handler(request('/crm/quick-replies'),{},'',user());
  assert.equal(list.status,200);
  assert.deepEqual(list.body,{available:false,items:[]});
  const create=await handler(request('/crm/quick-replies','POST',{shortcut:'harga',body:'Mulai Rp 1 jt'}),{},'',user());
  assert.equal(create.status,503);
});

test('quick reply create normalizes the shortcut and validates input',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_quick_replies')?[{id:QR_ID,shortcut:'harga'}]:[],inboxManager);
  const ok1=await handler(request('/crm/quick-replies','POST',{shortcut:' /Harga ',body:'Neon flex mulai Rp 1.450.000'}),{},'',user());
  assert.equal(ok1.status,201);
  assert.equal(JSON.parse(writes[0].options.body).shortcut,'harga');
  for (const bad of [{shortcut:'ada spasi',body:'x'},{shortcut:'',body:'x'},{shortcut:'ok',body:'   '},{shortcut:'x'.repeat(33),body:'x'}]) {
    const r=await handler(request('/crm/quick-replies','POST',bad),{},'',user());
    assert.equal(r.status,422,JSON.stringify(bad));
  }
});

test('quick reply writes need inbox permission; duplicate shortcut is a 409',async()=>{
  const viewer=setup(()=>[]);
  const denied=await viewer.handler(request('/crm/quick-replies','POST',{shortcut:'a',body:'b'}),{},'',user());
  assert.equal(denied.status,403);
  assert.equal(viewer.writes.length,0);
  const sbFetch=async(_env,path)=>path.startsWith('/app_users?')
    ? {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view','crm:inbox_manage']}}]}
    : {ok:false,data:{code:'23505',message:'duplicate key value violates unique constraint "crm_quick_replies_shortcut_key"'}};
  const dup=await createCrmHandler({sbFetch,...helpers})(request('/crm/quick-replies','POST',{shortcut:'harga',body:'x'}),{},'',user());
  assert.equal(dup.status,409);
});

test('quick reply delete removes one row and audits it',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_quick_replies?')?[{id:QR_ID,shortcut:'harga'}]:[],inboxManager);
  const result=await handler(request(`/crm/quick-replies/${QR_ID}`,'DELETE'),{},'',user());
  assert.equal(result.status,200);
  assert.equal(writes[0].options.method,'DELETE');
  assert.match(writes[0].path,new RegExp(`id=eq\\.${QR_ID}`));
  assert.ok(writes.some(w=>w.path==='/crm_audit'));
});

const TASK_ID='88888888-8888-4888-8888-888888888888';
const LEAD_ID='99999999-9999-4999-8999-999999999999';
const worker={permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],kind:'cs'};

test('health reports which optional migrations are live',async()=>{
  const sbFetch=async(_env,path)=>path.startsWith('/app_users?')
    ? {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view']}}]}
    : path.startsWith('/crm_quick_replies') ? {ok:false,data:{message:"Could not find the table 'public.crm_quick_replies' in the schema cache"}} : {ok:true,data:[]};
  const result=await createCrmHandler({sbFetch,...helpers})(request('/crm/health'),{},'',user());
  assert.deepEqual(result.body.features,{inbox_reads:true,quick_replies:false,opportunity_details:true,inbox_triage:true,inbox_collab:true,inbox_search:true,ai:false,ai_key:false,wa_templates:true});
  assert.equal(result.body.channel,'disconnected');
  assert.deepEqual(result.body.templates?.mode,null,'no template sending without the Dualhook channel');
});

test('follow-up list only reads CRM entity types and attaches contact info',async()=>{
  let listPath='';
  const {handler}=setup(path=>{
    if(path.startsWith('/staff_tasks?')){ listPath=path; return [{id:TASK_ID,entity_type:'crm_lead',entity_id:LEAD_ID,title:'Telepon balik',status:'todo'}]; }
    if(path.startsWith('/leads?')) return [{id:LEAD_ID,nama:'Budi',whatsapp:'0812-3456-7002'}];
    return [];
  });
  const result=await handler(request('/crm/tasks?scope=mine'),{},'',user());
  assert.equal(result.status,200);
  assert.match(listPath,/entity_type=in\.\(crm_opportunity,crm_conversation,crm_lead,crm_customer\)/);
  assert.match(listPath,new RegExp(`assigned_user_id=eq\\.${USER_ID}`));
  assert.deepEqual(result.body[0].entity,{type:'crm_lead',id:LEAD_ID,phone_norm:'6281234567002',title:null,name:'Budi'});
});

test('follow-up create validates entity and defaults the assignee to the creator',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/crm_opportunities?')||path.startsWith('/staff_tasks')?[{id:CAMPAIGN_ID}]:[],worker);
  const bad=await handler(request('/crm/tasks','POST',{entity_type:'order',entity_id:CAMPAIGN_ID,title:'x'}),{},'',user());
  assert.equal(bad.status,422);
  const ok1=await handler(request('/crm/tasks','POST',{entity_type:'crm_opportunity',entity_id:CAMPAIGN_ID,title:'Kirim penawaran',due_at:'2026-10-09T02:00:00.000Z'}),{},'',user());
  assert.equal(ok1.status,201);
  const body=JSON.parse(writes.find(w=>w.path==='/staff_tasks').options.body);
  assert.equal(body.assigned_user_id,USER_ID);
  assert.equal(body.status,'todo');
  const auditRow=JSON.parse(writes.find(w=>w.path==='/crm_audit').options.body);
  assert.equal(auditRow.entity_type,'opportunity','follow-up shows on the opportunity timeline');
  const viewer=setup(()=>[]);
  const denied=await viewer.handler(request('/crm/tasks','POST',{entity_type:'crm_opportunity',entity_id:CAMPAIGN_ID,title:'x'}),{},'',user());
  assert.equal(denied.status,403);
});

test('CRM cannot edit ERP order tasks through the follow-up endpoint',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/staff_tasks?')?[{id:TASK_ID,entity_type:'order',entity_id:CAMPAIGN_ID}]:[],worker);
  const result=await handler(request(`/crm/tasks/${TASK_ID}`,'PATCH',{status:'done'}),{},'',user());
  assert.equal(result.status,404);
  assert.equal(writes.length,0);
});

test('completing a follow-up stamps completed_at',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/staff_tasks?')?[{id:TASK_ID,entity_type:'crm_conversation',entity_id:CONVERSATION_ID,title:'x'}]:[],worker);
  const result=await handler(request(`/crm/tasks/${TASK_ID}`,'PATCH',{status:'done'}),{},'',user());
  assert.equal(result.status,200);
  const body=JSON.parse(writes.find(w=>w.path.startsWith('/staff_tasks?')).options.body);
  assert.equal(body.status,'done');
  assert.ok(body.completed_at);
});

test('lead from CRM: normalized number, no implied opt-in, duplicates rejected',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/leads')&&!path.includes('select=')?[{id:LEAD_ID}]:[],worker);
  const created=await handler(request('/crm/leads','POST',{nama:'Rina',whatsapp:'0813-1111-2222',brief:'Neon box'}),{},'',user());
  assert.equal(created.status,201);
  const body=JSON.parse(writes.find(w=>w.path==='/leads').options.body);
  assert.equal(body.whatsapp,'6281311112222');
  assert.equal(body.marketing_opt_in,false);
  assert.equal(created.body.contact_key,'6281311112222');
  const dupe=setup(path=>path.startsWith('/customers?')?[{id:'c1',nama:'Toko Rina',telepon:'081311112222'}]:[],worker);
  const r=await dupe.handler(request('/crm/leads','POST',{nama:'Rina',whatsapp:'081311112222'}),{},'',user());
  assert.equal(r.status,409);
  assert.match(r.body.error,/Toko Rina/);
  const bad=await dupe.handler(request('/crm/leads','POST',{nama:'Rina',whatsapp:'123'}),{},'',user());
  assert.equal(bad.status,422);
});

test('moving to Gagal needs a reason once the details migration is live',async()=>{
  const opp={id:OPP_ID,stage:'negotiation',order_id:null,lost_reason:null};
  const {handler,writes}=setup(path=>path.startsWith('/crm_opportunities?')?[opp]:[],worker);
  const missing=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{stage:'lost'}),{},'',user());
  assert.equal(missing.status,422);
  assert.equal(writes.length,0);
  const ok1=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{stage:'lost',lost_reason:'Harga terlalu mahal'}),{},'',user());
  assert.equal(ok1.status,200);
  const body=JSON.parse(writes.find(w=>w.path.startsWith('/crm_opportunities?')).options.body);
  assert.equal(body.lost_reason,'Harga terlalu mahal');
  const badSource=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{source:'koran'}),{},'',user());
  assert.equal(badSource.status,422);
});

test('details without the migration: stage still works, detail fields report 503',async()=>{
  const sbFetch=async(_env,path,options={})=>{
    if(path.startsWith('/app_users?')) return {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:['crm:view','crm:pipeline_manage']}}]};
    if(path.includes('expected_close_date')) return {ok:false,data:{message:'column crm_opportunities.expected_close_date does not exist'}};
    if(options.method==='PATCH' && options.body.includes('source')) return {ok:false,data:{message:"Could not find the 'source' column of 'crm_opportunities' in the schema cache"}};
    if(path.startsWith('/crm_opportunities?')) return {ok:true,data:[{id:OPP_ID,stage:'quote',order_id:null}]};
    return {ok:true,data:[]};
  };
  const handler=createCrmHandler({sbFetch,...helpers});
  const lost=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{stage:'lost'}),{},'',user());
  assert.equal(lost.status,200,'no reason required before the migration');
  const src=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{source:'instagram'}),{},'',user());
  assert.equal(src.status,503);
});

test('reports: win rate from conversions vs losses in the period',async()=>{
  const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', C='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  // Di tengah minggu berjalan (Senin 00.00 UTC → sekarang, sama dengan ember handler), bukan
  // "2 hari lalu": tiap Senin–Selasa itu jatuh ke minggu sebelumnya dan tes ini gagal.
  const senin=new Date(); senin.setUTCHours(0,0,0,0); senin.setUTCDate(senin.getUTCDate()-((senin.getUTCDay()+6)%7));
  const recent=new Date((senin.getTime()+Date.now())/2).toISOString();
  const {handler}=setup(path=>{
    if(path.startsWith('/crm_opportunities?')) return path.includes('limit=1&')||path.endsWith('limit=1')?[]:[
      {id:A,stage:'deal',amount_estimate:5000000,owner_id:USER_ID,owner:{nama:'Sari'},created_at:recent},
      {id:B,stage:'lost',amount_estimate:2000000,owner_id:USER_ID,owner:{nama:'Sari'},created_at:recent,lost_reason:'Harga'},
      {id:C,stage:'quote',amount_estimate:3000000,owner_id:null,created_at:recent,updated_at:new Date(Date.now()-10*864e5).toISOString()},
    ];
    if(path.startsWith('/crm_audit?')&&path.includes('action=in.')) return [
      {action:'convert_to_order',entity_id:A,details:{},created_at:recent},
      {action:'opportunity_stage_changed',entity_id:B,details:{stage:'lost'},created_at:recent},
    ];
    if(path.startsWith('/crm_audit?')) return [{entity_id:A,action:'convert_to_order',created_at:recent}];
    if(path==='/rpc/crm_inbox_list') return [{status:'open',assignee_id:null,last_direction:'inbound'},{status:'open',assignee_id:USER_ID,last_direction:'outbound'}];
    if(path.startsWith('/staff_tasks?')) return [{id:TASK_ID,due_at:'2020-01-01T00:00:00Z',assignee:{nama:'Sari'}}];
    return TRIAGE_MISSING(path)||[];
  });
  const r=await handler(request('/crm/reports?days=30'),{},'',user());
  assert.equal(r.status,200);
  assert.equal(r.body.period.won,1);
  assert.equal(r.body.period.won_value,5000000);
  assert.equal(r.body.period.lost,1);
  assert.equal(r.body.period.win_rate,0.5);
  assert.equal(r.body.pipeline.open_count,1);
  assert.equal(r.body.pipeline.open_value,3000000);
  assert.deepEqual(r.body.lost_reasons,[{key:'Harga',count:1,value:2000000}]);
  assert.equal(r.body.inbox.awaiting_reply,1);
  assert.equal(r.body.inbox.unassigned,1);
  assert.equal(r.body.tasks.overdue,1);
  assert.equal(r.body.weeks.length,8);
  assert.equal(r.body.weeks.at(-1).won,1);
  assert.equal(r.body.pipeline.quiet_count,1,'quote idle 10 days without follow-up');
});

test('lead summary counts new leads and those waiting more than 24 hours',async()=>{
  const old=new Date(Date.now()-30*3600e3).toISOString(), fresh=new Date(Date.now()-2*3600e3).toISOString();
  const {handler}=setup(path=>path.startsWith('/leads?')?[{id:'a',created_at:old},{id:'b',created_at:fresh}]:[]);
  const r=await handler(request('/crm/leads/summary'),{},'',user());
  assert.deepEqual(r.body,{new_count:2,oldest_new_at:old,stale_count:1});
});

test('lead status: converted only via conversion, notes are appended with a stamp',async()=>{
  const {handler,writes}=setup(path=>path.startsWith('/leads?')?[{id:LEAD_ID,status:'new',catatan:'dari website'}]:[],worker);
  const conv=await handler(request(`/crm/leads/${LEAD_ID}`,'PATCH',{status:'converted'}),{},'',user());
  assert.equal(conv.status,422);
  const bad=await handler(request(`/crm/leads/${LEAD_ID}`,'PATCH',{status:'hilang'}),{},'',user());
  assert.equal(bad.status,422);
  assert.equal(writes.length,0);
  const ok1=await handler(request(`/crm/leads/${LEAD_ID}`,'PATCH',{status:'closed',catatan:'Sudah beli di tempat lain'}),{},'',{...user(),nama:'Sari'});
  assert.equal(ok1.status,200);
  const body=JSON.parse(writes.find(w=>w.path.startsWith('/leads?')).options.body);
  assert.equal(body.status,'closed');
  assert.match(body.catatan,/^dari website\n\[.+ · Sari\] Sudah beli di tempat lain$/);
  const auditRow=JSON.parse(writes.find(w=>w.path==='/crm_audit').options.body);
  assert.deepEqual(auditRow.details,{from:'new',to:'closed'});
});

test('lead status needs work permission and an existing lead',async()=>{
  const viewer=setup(()=>[]);
  const denied=await viewer.handler(request(`/crm/leads/${LEAD_ID}`,'PATCH',{status:'contacted'}),{},'',user());
  assert.equal(denied.status,403);
  const missing=setup(()=>[],worker);
  const r=await missing.handler(request(`/crm/leads/${LEAD_ID}`,'PATCH',{status:'contacted'}),{},'',user());
  assert.equal(r.status,404);
  assert.equal(missing.writes.length,0);
});

// ── Penawaran = draft order ERP (lewat handler ERP yang di-inject) ──
const ORDER_ID='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PRODUCT_ID='cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
const pipeUser={permissions:['crm:view','crm:pipeline_manage','penjualan'],kind:'cs'};
function setupErp(route,{orderFail=false,itemFail=false,orderStatusFail=null}={}) {
  const writes=[], erpCalls=[];
  const sbFetch=async(_env,path,options={})=>{
    if(options.method && options.method!=='GET') writes.push({path,options});
    if(path.startsWith('/app_users?')) return {ok:true,data:[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',permissions:pipeUser.permissions}}]};
    return {ok:true,data:route(path,options)};
  };
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  const erp={
    orders:async(req,_env,id)=>{ const body=await req.json().catch(()=>null); erpCalls.push({fn:'orders',method:req.method,id,body});
      if(req.method==='POST') return orderFail?json({error:'Gagal buat order'},500):json({id:ORDER_ID,nomor_order:'INV-20261009-004',...body},201);
      if(orderStatusFail) return json({error:orderStatusFail},422);
      return json({id,...body}); },
    orderItems:async(req,_env,orderId)=>{ const body=await req.json(); erpCalls.push({fn:'items',orderId,body}); return itemFail?json({error:'Gagal tambah item'},500):json({id:'i',...body},201); },
  };
  return { handler:createCrmHandler({sbFetch,...helpers,erp}), writes, erpCalls };
}
const items=[{product_id:PRODUCT_ID,name:'Neon box',qty:2,unit:'m²',unit_price:1200000,panjang:200,lebar:100},{name:'Pemasangan',qty:1,unit:'paket',unit_price:250000}];
const oppRoute=(extra={})=>path=>{
  if(path.startsWith('/crm_opportunities?')) return [{id:OPP_ID,title:'Neon toko',stage:'prospect',order_id:null,customer_id:null,lead_id:LEAD_ID,phone_norm:'6281311112222',...extra}];
  if(path.startsWith('/products?')) return [{id:PRODUCT_ID,hpp:350000}];
  if(path.startsWith('/customers?')) return [];
  if(path.startsWith('/leads?')) return [{nama:'Rina',whatsapp:'081311112222'}];
  if(path==='/customers') return [{id:'cust-1',nama:'Rina',telepon:'081311112222'}];
  return [];
};

test('penawaran creates the ERP draft order and items through the ERP handlers, then links it',async()=>{
  const {handler,writes,erpCalls}=setupErp(oppRoute());
  const r=await handler(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items,discount_pct:5,ppn:true}),{},'',user());
  assert.equal(r.status,201);
  assert.deepEqual(r.body,{order_id:ORDER_ID,nomor_order:'INV-20261009-004',total:2517500});
  const order=erpCalls.find(c=>c.fn==='orders');
  assert.equal(order.method,'POST'); assert.equal(order.body.status,'draft'); assert.equal(order.body.diskon,5); assert.equal(order.body.tax_ppn,true);
  assert.equal(order.body.customer_id,'cust-1','customer created from the lead');
  const its=erpCalls.filter(c=>c.fn==='items');
  assert.equal(its.length,2);
  assert.deepEqual(its[0].body,{tipe:'produk',ref_id:PRODUCT_ID,hpp:350000,nama:'Neon box (200×100 cm)',qty:2,harga_satuan:1200000,satuan:'m²'});
  assert.equal(its[1].body.tipe,'custom'); assert.equal(its[1].body.hpp,0);
  const link=writes.find(w=>w.path.includes('order_id=is.null'));
  assert.ok(link,'linking is guarded against a concurrent link');
  const linkBody=JSON.parse(link.options.body);
  assert.equal(linkBody.stage,'quote'); assert.equal(linkBody.order_id,ORDER_ID); assert.equal(linkBody.amount_estimate,2517500);
  assert.ok(writes.some(w=>w.path.startsWith('/leads?')&&w.path.includes('status=eq.new')),'new lead becomes contacted');
});

test('penawaran rejects >10% discount and never touches the ERP',async()=>{
  const {handler,erpCalls}=setupErp(oppRoute());
  const r=await handler(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items,discount_pct:12}),{},'',user());
  assert.equal(r.status,422); assert.match(r.body.error,/maksimal 10%/);
  assert.equal(erpCalls.length,0);
});

test('a failed item insert removes the half-made draft order',async()=>{
  const {handler,writes}=setupErp(oppRoute(),{itemFail:true});
  const r=await handler(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items}),{},'',user());
  assert.equal(r.status,409);
  const del=writes.find(w=>w.options.method==='DELETE');
  assert.match(del.path,new RegExp(`/orders\\?id=eq\\.${ORDER_ID}&status=eq\\.draft`));
  assert.ok(!writes.some(w=>w.path.includes('order_id=is.null')),'opportunity stays unlinked');
});

test('penawaran refuses linked, lost or ambiguous opportunities',async()=>{
  assert.equal((await setupErp(oppRoute({order_id:ORDER_ID})).handler(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items}),{},'',user())).status,409);
  assert.equal((await setupErp(oppRoute({stage:'lost'})).handler(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items}),{},'',user())).status,409);
  const twoCustomers=setupErp(path=>path.startsWith('/customers?')?[{id:'c1',nama:'A',telepon:'081311112222'},{id:'c2',nama:'B',telepon:'+6281311112222'}]:oppRoute()(path));
  const amb=await twoCustomers.handler(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items}),{},'',user());
  assert.equal(amb.status,409); assert.match(amb.body.error,/beberapa pelanggan/);
  assert.equal(twoCustomers.erpCalls.length,0);
});

test('confirm moves the ERP order to confirmed via the ERP handler and marks the deal',async()=>{
  const {handler,writes,erpCalls}=setupErp(path=>path.startsWith('/crm_opportunities?')?[{id:OPP_ID,stage:'quote',order_id:ORDER_ID,lead_id:LEAD_ID,erp_order:{status:'negotiation',nomor_order:'INV-1'}}]:[]);
  const r=await handler(request(`/crm/opportunities/${OPP_ID}/confirm`,'POST'),{},'',user());
  assert.equal(r.status,200);
  assert.deepEqual(erpCalls[0],{fn:'orders',method:'PUT',id:ORDER_ID,body:{status:'confirmed'}});
  assert.equal(JSON.parse(writes.find(w=>w.path===`/crm_opportunities?id=eq.${OPP_ID}`).options.body).stage,'deal');
  assert.equal(JSON.parse(writes.find(w=>w.path==='/crm_audit').options.body).action,'deal_confirmed');
});

test('ERP refusal on confirm is shown and nothing changes in the CRM',async()=>{
  const {handler,writes}=setupErp(path=>path.startsWith('/crm_opportunities?')?[{id:OPP_ID,stage:'quote',order_id:ORDER_ID,erp_order:{status:'draft'}}]:[],{orderStatusFail:'Order harus memiliki minimal 1 item sebelum dikonfirmasi.'});
  const r=await handler(request(`/crm/opportunities/${OPP_ID}/confirm`,'POST'),{},'',user());
  assert.equal(r.status,422); assert.match(r.body.error,/minimal 1 item/);
  assert.equal(writes.length,0);
});

test('marking a quoted opportunity lost cancels its ERP draft order first',async()=>{
  const {handler,erpCalls,writes}=setupErp(path=>path.startsWith('/crm_opportunities?')?[{id:OPP_ID,stage:'quote',order_id:ORDER_ID,erp_order:{status:'draft',nomor_order:'INV-9'}}]:[]);
  const r=await handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{stage:'lost',lost_reason:'Harga'}),{},'',user());
  assert.equal(r.status,200);
  assert.deepEqual(erpCalls[0],{fn:'orders',method:'PUT',id:ORDER_ID,body:{status:'cancelled'}});
  assert.equal(JSON.parse(writes.find(w=>w.path==='/crm_audit').options.body).details.erp_order_cancelled,'INV-9');
  const confirmed=setupErp(path=>path.startsWith('/crm_opportunities?')?[{id:OPP_ID,stage:'deal',order_id:ORDER_ID,erp_order:{status:'confirmed'}}]:[]);
  assert.equal((await confirmed.handler(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{title:'x'}),{},'',user())).status,409,'confirmed orders are no longer editable from the CRM');
});

test('ERP status flows back: confirmed -> deal, cancelled -> lost (with audit, no actor)',async()=>{
  const {handler,writes}=setupErp(path=>{
    if(path.includes('order_id=not.is.null')) return [
      {id:'o1',stage:'quote',lead_id:LEAD_ID,order_id:'x1',erp_order:{status:'design_in_progress',nomor_order:'INV-1'}},
      {id:'o2',stage:'negotiation',lead_id:null,order_id:'x2',erp_order:{status:'cancelled',nomor_order:'INV-2'}},
      {id:'o3',stage:'quote',lead_id:null,order_id:'x3',erp_order:{status:'negotiation',nomor_order:'INV-3'}},
      {id:'o4',stage:'deal',lead_id:null,order_id:'x4',erp_order:{status:'done',nomor_order:'INV-4'}},
    ];
    if(path.startsWith('/crm_opportunities?id=eq.')) return [{id:'ok'}];
    return [];
  });
  await handler(request('/crm/opportunities'),{},'',user());
  const stageWrites=writes.filter(w=>/crm_opportunities\?id=eq\.o\d&stage=eq\./.test(w.path));
  assert.equal(stageWrites.length,3,'o1, o2 and o3 change; o4 is already a deal');
  assert.equal(JSON.parse(stageWrites.find(w=>w.path.includes('o1')).options.body).stage,'deal');
  const lost=JSON.parse(stageWrites.find(w=>w.path.includes('o2')).options.body);
  assert.equal(lost.stage,'lost'); assert.equal(lost.lost_reason,'Order dibatalkan di ERP');
  const nego=stageWrites.find(w=>w.path.includes('o3'));
  assert.match(nego.path,/stage=eq\.quote$/,'only moves forward from quote');
  assert.equal(JSON.parse(nego.options.body).stage,'negotiation');
  const audits=writes.filter(w=>w.path==='/crm_audit').map(w=>JSON.parse(w.options.body));
  assert.deepEqual(audits.map(a=>[a.action,a.actor_id]),[['opportunity_stage_changed',null],['deal_from_erp',null],['lost_from_erp',null]]);
});

test('erp-order detail returns ERP totals, items and SPH versions',async()=>{
  const {handler}=setupErp(path=>{
    if(path.startsWith('/crm_opportunities?')) return [{order_id:ORDER_ID}];
    if(path.startsWith('/orders?')) return [{id:ORDER_ID,nomor_order:'INV-1',status:'negotiation',diskon:10,tax_ppn:false}];
    if(path.startsWith('/order_items?')&&path.includes('select=order_id')) return [{order_id:ORDER_ID,qty:2,harga_satuan:1000000}];
    if(path.startsWith('/order_items?')) return [{id:'i1',tipe:'produk',nama:'Neon',qty:2,harga_satuan:1000000}];
    if(path.startsWith('/order_payments?')) return [{order_id:ORDER_ID,nominal:500000}];
    if(path.startsWith('/order_documents?')) return [{doc_number:'SPH-INV-1-V2',version:2},{doc_number:'SPH-INV-1-V1',version:1}];
    return [];
  });
  const r=await handler(request(`/crm/opportunities/${OPP_ID}/erp-order`),{},'',user());
  assert.equal(r.status,200);
  assert.equal(r.body.order.total,1800000); assert.equal(r.body.order.paid,500000);
  assert.equal(r.body.documents[0].doc_number,'SPH-INV-1-V2');
  assert.equal(r.body.items.length,1);
});

test('catalog exposes only whitelisted product columns plus PPN and discount cap',async()=>{
  let seen='';
  const {handler}=setup(path=>{ if(path.startsWith('/products?')) seen=path; return path.startsWith('/settings?')?[{ppn_rate:11}]:[]; });
  const r=await handler(request('/crm/catalog'),{},'',user());
  assert.match(seen,/select=id,nama,kode_produk,harga_jual,satuan,pricing_model,kategori,is_service&/);
  assert.doesNotMatch(seen,/hpp/,'cost price never leaves the server');
  assert.equal(r.body.ppn_rate,0.11); assert.equal(r.body.max_discount_pct,10);
});

test('open quote value follows the ERP order total',async()=>{
  const {handler,writes}=setupErp(path=>{
    if(path.includes('order_id=not.is.null')) return [{id:'o5',stage:'quote',lead_id:null,order_id:'x5',amount_estimate:12750000,erp_order:{id:'x5',status:'negotiation',nomor_order:'INV-5',diskon:5}}];
    if(path.startsWith('/order_items?')) return [{order_id:'x5',qty:12,harga_satuan:850000},{order_id:'x5',qty:1,harga_satuan:750000}];
    return [];
  });
  await handler(request('/crm/opportunities'),{},'',user());
  const w=writes.find(x=>x.path==='/crm_opportunities?id=eq.o5');
  assert.ok(w,'estimate updated');
  assert.equal(JSON.parse(w.options.body).amount_estimate,10402500);
});

const CUST_A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CUST_B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const daysAgo=(n)=>new Date(Date.now()-n*864e5).toISOString();
function valueRoute(seen=[]){
  return path=>{
    seen.push(path);
    if(path.startsWith('/customers?')) return [{id:CUST_A,nama:'PT Repeat',telepon:'081200000001'},{id:CUST_B,nama:'Toko Lama',telepon:'081200000002'}];
    if(path.startsWith('/leads?')||path.startsWith('/crm_marketing_consents?')) return [];
    if(path.startsWith('/orders?')) {
      const all=[
        {id:'r1',customer_id:CUST_A,status:'done',created_at:daysAgo(40),diskon:10},
        {id:'r2',customer_id:CUST_A,status:'in_production',created_at:daysAgo(3),diskon:0},
        {id:'r3',customer_id:CUST_A,status:'cancelled',created_at:daysAgo(20),diskon:0},
        {id:'r4',customer_id:CUST_A,status:'negotiation',created_at:daysAgo(1),diskon:0},
        {id:'d1',customer_id:CUST_B,status:'done',created_at:daysAgo(400),diskon:0,diskon_flat:50000},
      ];
      return path.includes('customer_id=in.')?all.filter(o=>path.includes(o.customer_id)):all;
    }
    if(path.startsWith('/order_items?')) return [
      {order_id:'r1',qty:2,harga_satuan:1000000},{order_id:'r2',qty:1,harga_satuan:500000},
      {order_id:'r3',qty:1,harga_satuan:9000000},{order_id:'r4',qty:1,harga_satuan:7000000},{order_id:'d1',qty:1,harga_satuan:300000},
    ];
    if(path.startsWith('/order_payments?')) return [
      {order_id:'r1',nominal:2000000},{order_id:'r2',nominal:100000},{order_id:'r3',nominal:1000000},{order_id:'d1',nominal:250000},
    ];
    return [];
  };
}

test('customer value: ERP total formula, quotes and cancelled excluded, overpay never negative',async()=>{
  const {handler}=setup(valueRoute());
  const r=await handler(request(`/crm/contacts/628120000000${1}`),{},'',user());
  assert.equal(r.status,200);
  const v=r.body.value;
  assert.equal(v.orders,2,'done + in production');
  assert.equal(v.quotes_in_erp,1); assert.equal(v.cancelled,1);
  assert.equal(v.lifetime_total,2300000,'2 jt x 90% + 500 rb');
  assert.equal(v.paid,1900000,'overpaid r1 capped at its total');
  assert.equal(v.outstanding,400000);
  assert.equal(v.repeat,true);
  assert.equal(v.days_since_last_order,3);
  const r4=r.body.orders.find(o=>o.id==='r4');
  assert.equal(r4.total,7000000,'quote rows still show their own total');
});

test('contact list: value only on request; dormant and repeat segments',async()=>{
  const seen=[];
  const {handler}=setup(valueRoute(seen));
  const plain=await handler(request('/crm/contacts'),{},'',user());
  assert.equal(plain.body.length,2);
  assert.ok(plain.body.every(c=>c.value===undefined));
  assert.ok(!seen.some(p=>p.startsWith('/orders?')||p.startsWith('/order_items?')),'default list stays cheap');

  const dormant=await handler(request('/crm/contacts?with=value&segment=dormant'),{},'',user());
  assert.deepEqual(dormant.body.map(c=>c.name),['Toko Lama']);
  assert.equal(dormant.body[0].value.lifetime_total,250000,'flat discount wins over %');
  assert.equal(dormant.body[0].value.outstanding,0);

  const repeat=await handler(request('/crm/contacts?with=value&segment=repeat'),{},'',user());
  assert.deepEqual(repeat.body.map(c=>c.name),['PT Repeat']);

  const all=await handler(request('/crm/contacts?with=value'),{},'',user());
  assert.equal(all.body.length,2);
  assert.ok(all.body.every(c=>c.value));
});

test('contact without ERP customer has no value block',async()=>{
  const {handler}=setup(path=>path.startsWith('/leads?')?[{id:'l1',nama:'Lead',whatsapp:'081299999999',status:'new'}]:[]);
  const r=await handler(request('/crm/contacts/6281299999999'),{},'',user());
  assert.equal(r.status,200);
  assert.equal(r.body.value,null);
  assert.deepEqual(r.body.orders,[]);
});

// ── Nomor WA pelanggan ───────────────────────────────────────────────────────
const C_NONUM='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const C_OTHER='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function phoneRoute(extra={}){
  return (path,options)=>{
    if(path.startsWith('/customers?id=eq.')&&(!options.method||options.method==='GET')){
      const id=path.slice('/customers?id=eq.'.length,'/customers?id=eq.'.length+36);
      return ({[C_NONUM]:[{id:C_NONUM,nama:'Toko Lama',telepon:null}],[C_OTHER]:[{id:C_OTHER,nama:'CV Lain',telepon:'081211112222'}]})[id]||[];
    }
    if(path.startsWith('/customers?id=eq.')&&options.method==='PATCH') return [{id:path.split('eq.')[1],nama:'Toko Lama',telepon:JSON.parse(options.body).telepon}];
    if(path.startsWith('/customers?')) return [{id:C_NONUM,nama:'Toko Lama',telepon:null},{id:C_OTHER,nama:'CV Lain',telepon:'081211112222'}];
    if(path.startsWith('/leads?')) return extra.leads||[];
    if(path.startsWith('/orders?')&&options.method==='PATCH') return [{id:'o1'},{id:'o2'}];
    return [];
  };
}
const work=['crm:view','crm:inbox_manage'];

test('phone: invalid 422, unknown customer 404, needs work permission',async()=>{
  const {handler}=setup(phoneRoute(),{permissions:work,kind:'cs'});
  assert.equal((await handler(request(`/crm/customers/${C_NONUM}/phone`,'PATCH',{phone:'123'}),{},'',user(work))).status,422);
  assert.equal((await handler(request(`/crm/customers/${USER_ID}/phone`,'PATCH',{phone:'081299990000'}),{},'',user(work))).status,404);
  const view=setup(phoneRoute());
  assert.equal((await view.handler(request(`/crm/customers/${C_NONUM}/phone`,'PATCH',{phone:'081299990000'}),{},'',user())).status,403);
  assert.equal(view.writes.length,0);
});

test('phone: saves normalized number, fills only running orders with blank snapshot, audits source',async()=>{
  const {handler,writes}=setup(phoneRoute(),{permissions:work,kind:'cs'});
  const r=await handler(request(`/crm/customers/${C_NONUM}/phone`,'PATCH',{phone:'0812-9999-0000',source:'chat'}),{},'',user(work));
  assert.equal(r.status,200);
  assert.equal(r.body.contact_key,'6281299990000'); assert.equal(r.body.orders_filled,2);
  const cust=writes.find(w=>w.path===`/customers?id=eq.${C_NONUM}`);
  assert.equal(JSON.parse(cust.options.body).telepon,'6281299990000');
  const ord=writes.find(w=>w.path.startsWith('/orders?'));
  assert.match(ord.path,/customer_id=eq\.cccccccc/); assert.match(ord.path,/status=not\.in\.\(done,cancelled\)/); assert.match(ord.path,/customer_telp\.is\.null/);
  const a=JSON.parse(writes.find(w=>w.path==='/crm_audit').options.body);
  assert.equal(a.action,'customer_phone_set'); assert.equal(a.details.source,'chat'); assert.equal(a.details.previous,null);
});

test('phone: never overwrites silently or gives one number to two people',async()=>{
  const {handler,writes}=setup(phoneRoute(),{permissions:work,kind:'cs'});
  const keep=await handler(request(`/crm/customers/${C_OTHER}/phone`,'PATCH',{phone:'081299990000'}),{},'',user(work));
  assert.equal(keep.status,409); assert.match(keep.body.error,/sudah punya nomor 6281211112222/);
  const taken=await handler(request(`/crm/customers/${C_NONUM}/phone`,'PATCH',{phone:'081211112222'}),{},'',user(work));
  assert.equal(taken.status,409); assert.match(taken.body.error,/pelanggan CV Lain/);
  assert.equal(writes.length,0);
  const lead=setup(phoneRoute({leads:[{id:'l1',nama:'Orang Lain',whatsapp:'081277776666',status:'new'}]}),{permissions:work,kind:'cs'});
  const r=await lead.handler(request(`/crm/customers/${C_NONUM}/phone`,'PATCH',{phone:'081277776666'}),{},'',user(work));
  assert.equal(r.status,409); assert.match(r.body.error,/lead Orang Lain/);
  const same=setup(phoneRoute({leads:[{id:'l2',nama:'toko lama ',whatsapp:'081277776666',status:'contacted'}]}),{permissions:work,kind:'cs'});
  assert.equal((await same.handler(request(`/crm/customers/${C_NONUM}/phone`,'PATCH',{phone:'081277776666'}),{},'',user(work))).status,200,'lead with the same name is the same person');
});

test('phone import: per-row results, limit, same number twice in one file',async()=>{
  const {handler}=setup(phoneRoute(),{permissions:work,kind:'cs'});
  assert.equal((await handler(request('/crm/customers/phones','POST',{items:[]}),{},'',user(work))).status,422);
  assert.equal((await handler(request('/crm/customers/phones','POST',{items:Array.from({length:101},()=>({customer_id:C_NONUM,phone:'081299990000'}))}),{},'',user(work))).status,422);
  const r=await handler(request('/crm/customers/phones','POST',{items:[
    {customer_id:C_NONUM,phone:'081299990000'},
    {customer_id:C_OTHER,phone:'081299990000'},
    {customer_id:C_OTHER,phone:'nope'},
  ]}),{},'',user(work));
  assert.equal(r.status,200);
  assert.equal(r.body.saved,1); assert.equal(r.body.failed,2);
  assert.match(r.body.results[1].error,/baris lain/);
  assert.match(r.body.results[2].error,/tidak valid/);
});

// ── Impor penawaran ERP ke Pipeline ──────────────────────────────────────────
const CU={ ok:'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1', nophone:'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2', amb:'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3', amb2:'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4', snap:'e5e5e5e5-e5e5-4e5e-8e5e-e5e5e5e5e5e5' };
function importRoute({ linked=[], inserted=true, snapPhoneSaved={ v:false } }={}){
  return (path,options={})=>{
    const m=options.method||'GET';
    if(path.startsWith('/orders?status=in.')) return [
      {id:'q1',nomor_order:'INV-Q1',status:'draft',customer_id:CU.ok,customer_nama:'Kopi Senja',created_at:'2026-09-01T00:00:00Z',updated_at:'2026-09-02T00:00:00Z',assigned_user_id:ADMIN_ID,diskon:0},
      {id:'q2',nomor_order:'INV-Q2',status:'negotiation',customer_id:CU.nophone,customer_nama:'Tanpa Nomor',created_at:'2026-09-03T00:00:00Z',diskon:0},
      {id:'q3',nomor_order:'INV-Q3',status:'draft',customer_id:CU.ok,customer_nama:'Kopi Senja',created_at:'2026-09-04T00:00:00Z',diskon:0},
      {id:'q4',nomor_order:'INV-Q4',status:'draft',customer_id:null,customer_nama:null,created_at:'2026-09-05T00:00:00Z',diskon:0},
      {id:'q5',nomor_order:'INV-Q5',status:'draft',customer_id:CU.amb,customer_nama:'Dobel A',created_at:'2026-09-06T00:00:00Z',diskon:0},
      {id:'q6',nomor_order:'INV-Q6',status:'negotiation',customer_id:CU.snap,customer_nama:'Snapshot',customer_telp:'0813-5555-6666',created_at:'2026-09-07T00:00:00Z',diskon:10},
    ];
    if(path.startsWith('/crm_opportunities?order_id=in.')) return linked.map(order_id=>({order_id}));
    if(path.startsWith('/customers?id=eq.')&&m==='GET') return path.includes(CU.snap)?[{id:CU.snap,nama:'Snapshot',telepon:snapPhoneSaved.v?'6281355556666':null}]:[];
    if(path.startsWith('/customers?id=eq.')&&m==='PATCH'){ snapPhoneSaved.v=true; return [{id:CU.snap,nama:'Snapshot',telepon:'6281355556666'}]; }
    if(path.startsWith('/customers?')) return [
      {id:CU.ok,nama:'Kopi Senja',telepon:'081211110000'},{id:CU.nophone,nama:'Tanpa Nomor',telepon:null},
      {id:CU.amb,nama:'Dobel A',telepon:'081222220000'},{id:CU.amb2,nama:'Dobel B',telepon:'081222220000'},
      {id:CU.snap,nama:'Snapshot',telepon:snapPhoneSaved.v?'6281355556666':null},
    ];
    if(path.startsWith('/leads?')) return [{id:LEAD_ID,nama:'Kopi Senja',whatsapp:'081211110000',status:'contacted'}];
    if(path.startsWith('/order_items?')&&path.includes('select=order_id,qty')) return [{order_id:'q1',qty:2,harga_satuan:500000},{order_id:'q6',qty:1,harga_satuan:1000000}];
    if(path.startsWith('/order_items?')) return [{order_id:'q1',nama:'Neon box 2 sisi'},{order_id:'q1',nama:'Pasang'}];
    if(path.startsWith('/order_payments?')) return [];
    if(path==='/crm_opportunities?on_conflict=order_id') return inserted?[{id:`opp-${JSON.parse(options.body).order_id}`}]:[];
    return [];
  };
}

test('ERP quotes become Pipeline cards: phone required, ambiguous skipped, age kept, no duplicates',async()=>{
  const {handler,writes}=setup(importRoute({ linked:['q3'] }));
  const r=await handler(request('/crm/erp-quotes/pending'),{},'',user());
  assert.equal(r.status,200);
  const inserts=writes.filter(w=>w.path==='/crm_opportunities?on_conflict=order_id');
  assert.deepEqual(inserts.map(w=>JSON.parse(w.options.body).order_id),['q1','q6'],'q3 already linked, q2/q4/q5 skipped');
  assert.ok(inserts.every(w=>/ignore-duplicates/.test(w.options.headers.Prefer)));
  const q1=JSON.parse(inserts[0].options.body);
  assert.equal(q1.stage,'quote'); assert.equal(q1.phone_norm,'6281211110000'); assert.equal(q1.owner_id,ADMIN_ID);
  assert.equal(q1.title,'Kopi Senja · Neon box 2 sisi'); assert.equal(q1.amount_estimate,1000000); assert.equal(q1.lead_id,LEAD_ID);
  assert.equal(q1.created_at,'2026-09-01T00:00:00Z'); assert.equal(q1.updated_at,'2026-09-02T00:00:00Z');
  const q6=JSON.parse(inserts[1].options.body);
  assert.equal(q6.stage,'negotiation'); assert.equal(q6.phone_norm,'6281355556666'); assert.equal(q6.amount_estimate,900000);
  assert.ok(writes.some(w=>w.path===`/customers?id=eq.${CU.snap}`),'snapshot number filled the blank customer master first');
  assert.deepEqual(r.body.items.map(i=>[i.order_id,i.reason]),[['q2','no_phone'],['q4','no_customer'],['q5','ambiguous']]);
  const audits=writes.filter(w=>w.path==='/crm_audit').map(w=>JSON.parse(w.options.body));
  assert.equal(audits.filter(a=>a.action==='imported_from_erp').length,2);
  assert.ok(audits.every(a=>a.actor_id===null),'system actions have no actor');
});

test('ERP quote import only reads open quotes and stays quiet when the row already exists',async()=>{
  const seen=[];
  const {handler,writes}=setup((path,o)=>{ seen.push(path); return importRoute({ inserted:false })(path,o); });
  await handler(request('/crm/opportunities'),{},'',user());
  assert.ok(seen.some(p=>p.startsWith('/orders?status=in.(draft,negotiation)&')),'confirmed orders are never imported');
  assert.equal(writes.filter(w=>w.path==='/crm_audit'&&JSON.parse(w.options.body).action==='imported_from_erp').length,0,'ignored duplicate is not audited');
});

// ── Fase 1: triase, SLA, ambil, pengaturan Inbox ────────────────────────────
const ALWAYS={work_start:'00:00',work_end:'23:59',workdays_per_week:7,sla_minutes:15,warn_minutes:10};
const minsAgo=(m)=>new Date(Date.now()-m*60e3).toISOString();
function triageRoute(extra={}){
  const calls=[];
  const route=(path,options={})=>{
    calls.push({path,method:options.method||'GET',body:options.body?JSON.parse(options.body):null});
    for(const [prefix,value] of Object.entries(extra)) if(path.startsWith(prefix)) return typeof value==='function'?value(path,options):value;
    if(path.startsWith('/settings?')) return [{crm_policy:ALWAYS}];
    if(path.startsWith('/crm_conversations?id=eq.')&&!options.method) return [{id:CONVERSATION_ID,phone_norm:'6281200000001',status:'open',assignee_id:null,handled_at:null}];
    if(path.startsWith('/crm_conversations?')&&options.method==='PATCH') return [{id:CONVERSATION_ID,...JSON.parse(options.body)}];
    return [];
  };
  return {route,calls};
}
const manager=['crm:view','crm:inbox_manage'];
// Audit bisa satu baris atau banyak baris dalam satu insert.
const auditRows=(calls)=>calls.filter(c=>c.path==='/crm_audit').flatMap(c=>[].concat(c.body));

test('inbox list v2 carries absolute SLA deadlines; closed chats get none',async()=>{
  const {route,calls}=triageRoute({'/rpc/crm_inbox_list_v2':[
    {id:'a',status:'open',waiting_since:minsAgo(20)},{id:'b',status:'open',waiting_since:null},{id:'c',status:'closed',waiting_since:minsAgo(20)}]});
  const {handler}=setup(route);
  const r=await handler(request('/crm/conversations'),{},'',user());
  assert.equal(r.status,200);
  const [a,b,c]=r.body;
  assert.ok(Date.parse(a.sla_due_at)-Date.parse(a.waiting_since)>=15*60e3);
  assert.ok(Date.parse(a.sla_warn_at)<Date.parse(a.sla_due_at));
  assert.equal(b.sla_due_at,null); assert.equal(c.sla_due_at,null,'closed chats have no deadline');
  assert.ok(calls.some(x=>x.path.startsWith('/attendance_calendar?')),'company calendar consulted');
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find(x=>x.path==='/rpc/crm_inbox_list_v2').body)),{p_user:USER_ID,p_closed:100});
});

test('snooze: future and ≤ 30 days only; null clears both columns',async()=>{
  const {route,calls}=triageRoute();
  const {handler}=setup(route,{permissions:manager,kind:'cs'});
  const later=new Date(Date.now()+3600e3).toISOString();
  const ok1=await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{snoozed_until:later}),{},'',user(manager));
  assert.equal(ok1.status,200);
  const patched=calls.filter(c=>c.method==='PATCH'&&c.path===`/crm_conversations?id=eq.${CONVERSATION_ID}`).at(-1).body;
  assert.equal(patched.snoozed_until,later); assert.ok(patched.snoozed_at);
  for(const bad of [minsAgo(1),new Date(Date.now()+31*864e5).toISOString(),'besok'])
    assert.equal((await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{snoozed_until:bad}),{},'',user(manager))).status,422,bad);
  await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{snoozed_until:null}),{},'',user(manager));
  const cleared=calls.filter(c=>c.method==='PATCH'&&c.path===`/crm_conversations?id=eq.${CONVERSATION_ID}`).at(-1).body;
  assert.equal(cleared.snoozed_until,null); assert.equal(cleared.snoozed_at,null);
});

test('"sudah dibalas di HP" closes the turn and audits working minutes against the SLA',async()=>{
  const {route,calls}=triageRoute({'/crm_messages?':(path)=>path.includes('direction=eq.inbound')?[{created_at:minsAgo(20)}]:[]});
  const {handler}=setup(route,{permissions:manager,kind:'cs'});
  const r=await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{handled:true}),{},'',user(manager));
  assert.equal(r.status,200);
  assert.ok(calls.find(c=>c.method==='PATCH'&&c.path===`/crm_conversations?id=eq.${CONVERSATION_ID}`).body.handled_at);
  const a=auditRows(calls).find(b=>b.action==='conversation_handled').details;
  assert.equal(a.via,'handled'); assert.equal(a.sla,15); assert.equal(a.within,false);
  assert.ok(a.minutes>=18&&a.minutes<=21,`${a.minutes} working minutes`);
  assert.equal((await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{handled:false}),{},'',user(manager))).status,422);
});

test('waiting for customer and closing both close the turn; nothing awaiting → no handle audit',async()=>{
  const {route,calls}=triageRoute();
  const {handler}=setup(route,{permissions:manager,kind:'cs'});
  await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{waiting_customer:true}),{},'',user(manager));
  let p=calls.filter(c=>c.method==='PATCH').at(-1).body;
  assert.ok(p.waiting_customer_at&&p.handled_at);
  await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{status:'closed'}),{},'',user(manager));
  p=calls.filter(c=>c.method==='PATCH').at(-1).body;
  assert.equal(p.status,'closed'); assert.ok(p.handled_at,'reopening later must not resurrect the old turn');
  await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{waiting_customer:false}),{},'',user(manager));
  assert.equal(calls.filter(c=>c.method==='PATCH').at(-1).body.waiting_customer_at,null);
  assert.ok(!auditRows(calls).some(b=>b.action==='conversation_handled'));
  assert.equal((await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{waiting_customer:'ya'}),{},'',user(manager))).status,422);
});

test('assigning stamps assigned_at; triage keys before the migration → 503, old keys still work',async()=>{
  const {route,calls}=triageRoute();
  const {handler}=setup(route,{permissions:manager,kind:'cs'});
  await handler(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{assignee_id:USER_ID}),{},'',user(manager));
  assert.ok(calls.filter(c=>c.method==='PATCH').at(-1).body.assigned_at);
  const old=triageRoute({'/crm_assignment':fail('missing')});
  const legacy=setup(old.route,{permissions:manager,kind:'cs'}).handler;
  assert.equal((await legacy(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{handled:true}),{},'',user(manager))).status,503);
  assert.equal((await legacy(request(`/crm/conversations/${CONVERSATION_ID}`,'PATCH',{assignee_id:USER_ID}),{},'',user(manager))).status,200);
  assert.equal(old.calls.filter(c=>c.method==='PATCH').at(-1).body.assigned_at,undefined);
});

test('claim: conditional on unassigned, 409 names who got it first, own chat is a no-op',async()=>{
  const {route,calls}=triageRoute();
  const {handler}=setup(route,{permissions:manager,kind:'cs'});
  const r=await handler(request(`/crm/conversations/${CONVERSATION_ID}/claim`,'POST'),{},'',user(manager));
  assert.equal(r.status,200);
  const claim=calls.find(c=>c.method==='PATCH');
  assert.equal(claim.path,`/crm_conversations?id=eq.${CONVERSATION_ID}&assignee_id=is.null`);
  assert.equal(claim.body.assignee_id,USER_ID); assert.ok(claim.body.assigned_at);

  const taken=triageRoute({'/crm_conversations?id=eq.':(path,o)=>o.method==='PATCH'?[]:path.includes('assignee:app_users')?[{assignee:{nama:'Dewi'}}]:[{id:CONVERSATION_ID,assignee_id:null,handled_at:null}]});
  const lost=await setup(taken.route,{permissions:manager,kind:'cs'}).handler(request(`/crm/conversations/${CONVERSATION_ID}/claim`,'POST'),{},'',user(manager));
  assert.equal(lost.status,409); assert.match(lost.body.error,/Dewi/);

  const mine=triageRoute({'/crm_conversations?id=eq.':[{id:CONVERSATION_ID,assignee_id:USER_ID,handled_at:null}]});
  assert.equal((await setup(mine.route,{permissions:manager,kind:'cs'}).handler(request(`/crm/conversations/${CONVERSATION_ID}/claim`,'POST'),{},'',user(manager))).status,200);
  assert.ok(!mine.calls.some(c=>c.method==='PATCH'));
  assert.equal((await setup(route).handler(request(`/crm/conversations/${CONVERSATION_ID}/claim`,'POST'),{},'',user())).status,403);
});

test('CRM users scope: admins and CRM users, with an inbox flag; others left out',async()=>{
  const r=(path)=>[];
  r.users=()=>[
    {id:ADMIN_ID,nama:'Admin',roles:{permissions:['all']}},
    {id:USER_ID,nama:'Sari',roles:{permissions:['crm:view','crm:inbox_manage']}},
    {id:CAMPAIGN_ID,nama:'Viewer',roles:{permissions:['crm:view']}},
    {id:LEAD_X,nama:'Gudang',roles:{permissions:['inventory']}},
  ];
  const {handler}=setup(r);
  const res=await handler(request('/crm/users?scope=crm'),{},'',user());
  assert.deepEqual(res.body,[{id:ADMIN_ID,nama:'Admin',can_inbox:true},{id:USER_ID,nama:'Sari',can_inbox:true},{id:CAMPAIGN_ID,nama:'Viewer',can_inbox:false}]);
});
const LEAD_X='12121212-1212-4212-8212-121212121212';

test('inbox settings: admin-only PATCH, validated, set-based membership, sla_since reset',async()=>{
  const {route,calls}=triageRoute();
  route.users=(path)=>path.includes('id=in.')?[{id:USER_ID,roles:{permissions:['crm:view','crm:inbox_manage']}}]:[{id:USER_ID,nama:'Sari',roles:{permissions:['crm:view','crm:inbox_manage']}}];
  const cs=setup(route,{permissions:manager,kind:'cs'}).handler;
  const got=await cs(request('/crm/settings'),{},'',user(manager));
  assert.equal(got.body.available,true); assert.equal(got.body.policy.sla_minutes,15); assert.deepEqual(got.body.users,[{id:USER_ID,nama:'Sari'}]);
  assert.equal((await cs(request('/crm/settings','PATCH',{sla_minutes:30}),{},'',user(manager))).status,403);

  const admin=setup(route,{permissions:['all'],kind:'admin'}).handler;
  const asAdmin={...user(['all']),role:'admin'};
  assert.equal((await admin(request('/crm/settings','PATCH',{work_start:'17:00',work_end:'08:00'}),{},'',asAdmin)).status,422);
  assert.equal((await admin(request('/crm/settings','PATCH',{warn_minutes:20}),{},'',asAdmin)).status,422,'warning after a 15-minute SLA');
  assert.equal((await admin(request('/crm/settings','PATCH',{members:[ADMIN_ID]}),{},'',asAdmin)).status,422,'not an inbox user');
  const ok2=await admin(request('/crm/settings','PATCH',{sla_minutes:30,members:[USER_ID],reset_sla_since:true}),{},'',asAdmin);
  assert.equal(ok2.status,200);
  const saved=calls.filter(c=>c.path==='/settings?id=eq.1'&&c.method==='PATCH').at(-1).body.crm_policy;
  assert.equal(saved.sla_minutes,30); assert.equal(saved.work_start,'00:00','stored keys kept'); assert.ok(Date.now()-Date.parse(saved.sla_since)<5000);
  assert.ok(calls.some(c=>c.path==='/crm_assignment?on_conflict=user_id'&&c.body.length===1&&c.body[0].user_id===USER_ID));
  assert.ok(calls.some(c=>c.method==='PATCH'&&c.path===`/crm_assignment?user_id=not.in.(${USER_ID})&enabled=eq.true`&&c.body.enabled===false));

  const missing=triageRoute({'/crm_assignment':fail('missing')});
  assert.deepEqual((await setup(missing.route).handler(request('/crm/settings'),{},'',user())).body,{available:false});
});

test('reports: inbox triage — awaiting, late, per agent, handle time from audit',async()=>{
  const {route}=triageRoute({
    '/rpc/crm_inbox_list_v2':[{id:'a',status:'open',assignee_id:USER_ID,waiting_since:minsAgo(30)},{id:'b',status:'open',assignee_id:null,waiting_since:minsAgo(2)},{id:'c',status:'open',waiting_since:null}],
    '/crm_audit?action=eq.conversation_handled':[{actor_id:USER_ID,actor:{nama:'Sari'},details:{minutes:10,within:true}},{actor_id:USER_ID,actor:{nama:'Sari'},details:{minutes:30,within:false}}],
  });
  route.users=()=>[{id:USER_ID,nama:'Sari'}];
  const r=await setup(route).handler(request('/crm/reports?days=30'),{},'',user());
  const t=r.body.inbox.triage;
  assert.equal(t.awaiting,2); assert.equal(t.late,1); assert.equal(r.body.inbox.awaiting_reply,2);
  assert.deepEqual(t.handled,{count:2,avg_minutes:20,within_sla:0.5});
  const sari=t.by_agent.find(a=>a.name==='Sari');
  assert.deepEqual({awaiting:sari.awaiting,late:sari.late,handled:sari.handled,avg:sari.avg_minutes},{awaiting:1,late:1,handled:2,avg:20});
  assert.equal(t.by_agent.find(a=>a.name==='Belum ditugaskan').awaiting,1);
});

// ── Fase 2: mention & aksi massal ───────────────────────────────────────────
const DEWI='66666666-6666-4666-8666-666666666666', GONE='77777777-7777-4777-8777-777777777778';
function collabSetup(extra={},auth={permissions:manager,kind:'cs'}){
  // extra lebih dulu: prefix yang lebih spesifik (mis. probe kolom mentions) menang.
  const {route,calls}=triageRoute({
    ...extra,
    '/crm_notes':(path,o)=>o.method==='POST'?[{id:'99999999-9999-4999-8999-999999999990',...JSON.parse(o.body)}]:[],
  });
  const people=[{id:DEWI,active:true,roles:{permissions:['crm:view']}},{id:USER_ID,active:true,roles:{permissions:['crm:view','crm:inbox_manage']}}];
  route.users=(path)=>people.filter(u=>path.includes(u.id));
  const pushes=[];
  const writes=[];
  const sbFetch=async(_env,path,options={})=>{
    if(options.method && options.method!=='GET') writes.push({path,options});
    const session=[{id:USER_ID,active:true,role:auth.kind,roles:{kind:auth.kind,nama:auth.kind,permissions:auth.permissions}}];
    const data=path.startsWith(`/app_users?id=eq.${USER_ID}&select=id,active,role,`)?session:path.startsWith('/app_users?')?route.users(path):route(path,options);
    return data&&data[FAIL]?{ok:false,data:{message:data[FAIL]}}:{ok:true,data};
  };
  const handler=createCrmHandler({sbFetch,...helpers,push:async(subs,payload)=>{ pushes.push({subs,payload}); }});
  return {handler,calls,pushes};
}

test('note mentions: validated, stored, one notification per mentioned person (not the author)',async()=>{
  const {handler,calls,pushes}=collabSetup({'/push_subscriptions?':[{id:'s1',user_id:DEWI,endpoint:'https://push.example/1'}]});
  const r=await handler(request(`/crm/conversations/${CONVERSATION_ID}/notes`,'POST',{body:'@Dewi tolong cek harga',mentions:[DEWI,USER_ID,DEWI]}),{},'',{...user(manager),nama:'Sari'});
  assert.equal(r.status,201);
  const note=calls.find(c=>c.path==='/crm_notes'&&c.method==='POST').body;
  assert.deepEqual(note.mentions,[DEWI,USER_ID],'deduplicated');
  const notes=calls.find(c=>c.path==='/notifications').body;
  assert.deepEqual(notes.map(n=>n.user_id),[DEWI],'the author is not notified');
  assert.equal(notes[0].type,'crm_mention'); assert.equal(notes[0].title,'Sari menyebut Anda');
  assert.equal(notes[0].ref_id,`${CONVERSATION_ID}@note:99999999-9999-4999-8999-999999999990`);
  assert.equal(pushes[0].payload.url,`https://crm.lacosindonesia.com/#inbox?c=${CONVERSATION_ID}`);

  for(const bad of [[GONE],['bukan-uuid'],Array.from({length:11},()=>DEWI)])
    assert.equal((await handler(request(`/crm/conversations/${CONVERSATION_ID}/notes`,'POST',{body:'x',mentions:bad}),{},'',user(manager))).status,422);
});

test('note mentions before the collaboration migration: note saved, mentions ignored',async()=>{
  const {handler,calls}=collabSetup({'/crm_notes?select=mentions':fail('column crm_notes.mentions does not exist')});
  const r=await handler(request(`/crm/conversations/${CONVERSATION_ID}/notes`,'POST',{body:'catatan',mentions:[DEWI]}),{},'',user(manager));
  assert.equal(r.status,201);
  assert.equal(calls.find(c=>c.path==='/crm_notes'&&c.method==='POST').body.mentions,undefined);
  assert.ok(!calls.some(c=>c.path==='/notifications'));
});

test('bulk: set-based — one PATCH with id=in.(…) and one audit insert for many chats',async()=>{
  const ids=[CONVERSATION_ID,'45454545-4545-4545-8545-454545454545'];
  const {handler,calls}=collabSetup({'/crm_conversations?id=in.':(path,o)=>o.method==='PATCH'?ids.map(id=>({id})):[],
    '/rpc/crm_inbox_list_v2':[{id:CONVERSATION_ID,status:'open',waiting_since:minsAgo(20)},{id:ids[1],status:'open',waiting_since:null}]});
  const r=await handler(request('/crm/conversations/bulk','POST',{ids,action:'close'}),{},'',user(manager));
  assert.equal(r.status,200); assert.equal(r.body.updated,2);
  const patches=calls.filter(c=>c.method==='PATCH'&&c.path.startsWith('/crm_conversations'));
  assert.equal(patches.length,1); assert.equal(patches[0].path,`/crm_conversations?id=in.(${ids.join(',')})`);
  assert.equal(patches[0].body.status,'closed'); assert.ok(patches[0].body.handled_at);
  const audits=calls.filter(c=>c.path==='/crm_audit');
  assert.equal(audits.length,1,'one insert');
  assert.equal(audits[0].body.filter(b=>b.action==='conversation_updated').length,2);
  assert.equal(audits[0].body.filter(b=>b.action==='conversation_handled').length,1,'only the chat that was awaiting a reply');
});

test('bulk: labels via one RPC; assign stamps assigned_at; validation and permissions',async()=>{
  const ids=[CONVERSATION_ID];
  const {handler,calls}=collabSetup({'/rpc/crm_conversation_labels':3,'/crm_conversations?id=in.':(p,o)=>o.method==='PATCH'?[{id:CONVERSATION_ID}]:[]});
  const r=await handler(request('/crm/conversations/bulk','POST',{ids,action:'labels',add:[' vip ','vip'],remove:['lama']}),{},'',user(manager));
  assert.equal(r.status,200); assert.equal(r.body.updated,3);
  assert.deepEqual(calls.find(c=>c.path==='/rpc/crm_conversation_labels').body,{p_ids:ids,p_add:['vip'],p_remove:['lama']});
  await handler(request('/crm/conversations/bulk','POST',{ids,action:'assign',assignee_id:USER_ID}),{},'',user(manager));
  const assign=calls.filter(c=>c.method==='PATCH').at(-1).body;
  assert.equal(assign.assignee_id,USER_ID); assert.ok(assign.assigned_at);

  const status=async(body,u=user(manager))=>(await handler(request('/crm/conversations/bulk','POST',body),{},'',u)).status;
  assert.equal(await status({ids:[],action:'close'}),422);
  assert.equal(await status({ids:Array.from({length:101},(_,i)=>`45454545-4545-4545-8545-${String(i).padStart(12,'0')}`),action:'close'}),422);
  assert.equal(await status({ids:['x'],action:'close'}),422);
  assert.equal(await status({ids,action:'hapus'}),422);
  assert.equal(await status({ids,action:'labels',add:[],remove:[]}),422);
  assert.equal(await status({ids,action:'snooze',snoozed_until:minsAgo(5)}),422);
  assert.equal(await status({ids,action:'snooze'}),422);
  const viewer=collabSetup({}, {permissions:['crm:view'],kind:'cs'});
  assert.equal((await viewer.handler(request('/crm/conversations/bulk','POST',{ids,action:'close'}),{},'',user())).status,403);
  const old=collabSetup({'/crm_assignment':fail('missing')});
  assert.equal((await old.handler(request('/crm/conversations/bulk','POST',{ids,action:'snooze',snoozed_until:new Date(Date.now()+36e5).toISOString()}),{},'',user(manager))).status,503);
});

// ── Fase 3: cari isi pesan ──────────────────────────────────────────────────
test('search: query cleaned to word tokens, sent as one RPC, results passed through',async()=>{
  const hit={kind:'message',id:'88888888-8888-4888-8888-888888888888',conversation_id:CONVERSATION_ID,phone_norm:'6281234567001',created_at:minsAgo(5),direction:'inbound',snippet:'harga \u0002neon\u0003 box'};
  const rpc=[];
  const {handler,writes}=setup((path,o={})=>{ if(path==='/rpc/crm_search'){ rpc.push(JSON.parse(o.body)); return [hit]; } return []; });
  const r=await handler(request(`/crm/search?q=${encodeURIComponent('Neon <b>BOX!! akrilik\' OR 1=1 :* 2')}`),{},'',user());
  assert.equal(r.status,200);
  assert.deepEqual(r.body.terms,['neon','box','akrilik','or','1','2'],'letters/digits only, deduplicated; single letters dropped, digits kept');
  assert.deepEqual(rpc,[{p_terms:['neon','box','akrilik','or','1','2'],p_limit:30}]);
  assert.deepEqual(r.body.results,[hit]);
  assert.equal(r.body.available,true);
  assert.deepEqual(writes.map(w=>w.path),['/rpc/crm_search'],'search is the only POST');

  const long=await handler(request(`/crm/search?q=${'x'.repeat(60)}+a1+b2+c3+d4+e5+f6+g7`),{},'',user());
  assert.equal(long.body.terms.length,6,'at most 6 terms');
  assert.equal(long.body.terms[0].length,40,'each term at most 40 characters');
});

test('search: under 3 letters skips the database; missing function reports unavailable',async()=>{
  const {handler,writes}=setup(()=>[]);
  for (const q of ['','ab','a b c','!!!','<b>']) {
    const r=await handler(request(`/crm/search?q=${encodeURIComponent(q)}`),{},'',user());
    assert.equal(r.status,200); assert.deepEqual(r.body.results,[]);
  }
  assert.equal(writes.length,0);

  const old=setup(path=>path.startsWith('/rpc/crm_search')?fail('Could not find the function public.crm_search(p_limit, p_terms) in the schema cache'):[]);
  const r=await old.handler(request('/crm/search?q=akrilik'),{},'',user());
  assert.equal(r.status,200); assert.equal(r.body.available,false); assert.deepEqual(r.body.results,[]);
  const health=await old.handler(request('/crm/health'),{},'',user());
  assert.equal(health.body.features.inbox_search,false);

  const broken=setup(path=>path.startsWith('/rpc/crm_search')?fail('canceling statement due to statement timeout'):[]);
  assert.notEqual((await broken.handler(request('/crm/search?q=akrilik'),{},'',user())).status,200,'real errors are not hidden as "unavailable"');
});

test('search needs crm:view',async()=>{
  const {handler,writes}=setup(()=>[], {permissions:['orders:view'],kind:'cs'});
  assert.equal((await handler(request('/crm/search?q=akrilik'),{},'',user(['orders:view']))).status,403);
  assert.equal(writes.length,0);
});

// ── Fase 4: asisten AI ───────────────────────────────────────────────────────
const okOut=(data,extra={})=>({ kind:'ok', data, stop_reason:'end_turn', served_model:'claude-opus-5-5', fallback:false,
  usage:{ input_tokens:900, output_tokens:150, cache_read_tokens:0, cache_write_tokens:0 }, cost_usd:0.0066, duration_ms:1200, ...extra });
function fakeAi(impl=()=>okOut({ ringkasan:'Minta neon box', kebutuhan:['120x40'], langkah_berikut:['Kirim mockup'] }),key='sk-test'){
  const calls=[];
  return { calls, model:'claude-opus-5-5', keyOf:()=>key, complete:async(_env,job)=>{ calls.push(job); return impl(job); } };
}
// Satu mock untuk semua tes AI: kebijakan, chat, katalog, balasan cepat, dan crm_ai_runs
// (insert disimpan; pencarian cache membaca baris yang tersimpan).
function aiSetup({ ai=fakeAi(), policy={ ai_enabled:true, ai_daily_limit:100 }, extra={}, auth={ permissions:manager, kind:'cs' }, hourly=0, daily=0 }={}){
  const calls=[], runs=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET', body=options.body?JSON.parse(options.body):null;
    calls.push({ path, method, body });
    const data=(()=>{
      if(path.startsWith(`/app_users?id=eq.${USER_ID}&select=id,active,role,`)) return [{ id:USER_ID, active:true, role:auth.kind, roles:{ kind:auth.kind, nama:auth.kind, permissions:auth.permissions } }];
      for(const [prefix,v] of Object.entries(extra)) if(path.startsWith(prefix)) return typeof v==='function'?v(path,options):v;
      if(path==='/settings?id=eq.1&select=crm_policy') return [{ crm_policy:policy }];
      if(path==='/crm_ai_runs'&&method==='POST'){ const row={ id:`99999999-9999-4999-8999-${String(runs.length+1).padStart(12,'0')}`, created_at:new Date().toISOString(), ...body }; runs.push(row); return [row]; }
      if(path.startsWith('/crm_ai_runs?input_hash=eq.')){ const h=path.match(/input_hash=eq\.([0-9a-f]+)/)[1]; return runs.filter(r=>r.input_hash===h&&r.status==='ok').slice(-1); }
      if(path.startsWith('/crm_ai_runs?user_id=eq.')) return Array.from({length:hourly},(_,i)=>({ id:i }));
      if(path.startsWith('/crm_ai_runs?status=neq.error')) return Array.from({length:daily},(_,i)=>({ id:i }));
      if(path.startsWith('/crm_ai_runs?created_at=gte.')) return runs;
      if(path.startsWith(`/crm_conversations?id=eq.${CONVERSATION_ID}`)) return [{ id:CONVERSATION_ID }];
      if(path.startsWith('/crm_messages?')) return [
        { direction:'inbound', body:'Kalau 150x50 bisa kak?', created_at:minsAgo(5) },
        { direction:'outbound', body:'Bisa kak', created_at:minsAgo(10) },
        { direction:'inbound', body:'Halo, neon box 120x40 berapa?', created_at:minsAgo(20) },
      ];
      if(path.startsWith('/crm_notes?')) return [{ body:'Pelanggan sensitif harga', author:{ nama:'Sari' }, created_at:minsAgo(8) }];
      if(path.startsWith('/crm_quick_replies?')) return [{ shortcut:'harga', body:'Neon flex mulai Rp 1.450.000' },{ shortcut:'alamat', body:'Jl. Contoh 1' }];
      if(path.startsWith('/products?')) return [
        { id:'p-neon', nama:'Neon box 2 sisi', kode_produk:'NB-02', harga_jual:1200000, satuan:'m²', pricing_model:'area', kategori:'Neon' },
        { id:'p-huruf', nama:'Huruf timbul akrilik', kode_produk:'HT-01', harga_jual:850000, satuan:'huruf', pricing_model:'letter', kategori:'Huruf' },
      ];
      return [];
    })();
    return data&&data[FAIL]?{ ok:false, data:{ message:data[FAIL] } }:{ ok:true, data };
  };
  return { handler:createCrmHandler({ sbFetch, ...helpers, ai }), calls, runs, ai };
}
const aiPost=(handler,body,u=user(manager))=>handler(request('/crm/ai','POST',body),{},'',u);

test('AI: permission, validation, and every switch is checked before the model is called',async()=>{
  const { handler, ai } = aiSetup();
  const viewer = aiSetup({ auth:{ permissions:['crm:view'], kind:'cs' } });
  assert.equal((await aiPost(viewer.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID },user(['crm:view']))).status,403);
  assert.equal((await aiPost(handler,{ task:'puisi', conversation_id:CONVERSATION_ID })).status,422);
  assert.equal((await aiPost(handler,{ task:'ringkas' })).status,422,'needs a chat or pasted text');
  assert.equal((await aiPost(handler,{ task:'ringkas', conversation_id:CONVERSATION_ID, text:'x'.repeat(50) })).status,422,'not both');
  assert.equal((await aiPost(handler,{ task:'ringkas', text:'halo' })).status,422,'too short');
  const long = await aiPost(handler,{ task:'ringkas', text:'x'.repeat(20001) });
  assert.equal(long.status,422); assert.match(long.body.error,/20\.000/,'too long is refused, never silently cut');
  assert.equal((await aiPost(handler,{ task:'ringkas', conversation_id:'bukan-uuid' })).status,422);

  const noKey = aiSetup({ ai:fakeAi(undefined,null) });
  const r1 = await aiPost(noKey.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r1.status,503); assert.match(r1.body.error,/kunci API/);
  const off = aiSetup({ policy:{ ai_enabled:false } });
  const r2 = await aiPost(off.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r2.status,503); assert.match(r2.body.error,/dimatikan/);
  const noTable = aiSetup({ extra:{ '/crm_ai_runs?select=id&limit=1':fail("Could not find the table 'public.crm_ai_runs'") } });
  const r3 = await aiPost(noTable.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r3.status,503); assert.match(r3.body.error,/migrasi/);
  const empty = aiSetup({ extra:{ '/crm_messages?':[], '/crm_notes?':[] } });
  assert.equal((await aiPost(empty.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID })).status,422,'empty chat → paste instead');
  for (const s of [{ ai }, noKey, off, noTable, empty]) assert.equal(s.ai.calls.length,0,'no paid call on any refusal path');
});

test('AI summary from a chat: transcript oldest-first with notes, run recorded with usage, repeat is served from cache',async()=>{
  const { handler, ai, runs } = aiSetup();
  const r = await aiPost(handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r.status,200);
  assert.deepEqual(r.body.result,{ ringkasan:'Minta neon box', kebutuhan:['120x40'], langkah_berikut:['Kirim mockup'] });
  assert.equal(r.body.cached,false); assert.equal(r.body.truncated,false);
  const job = ai.calls[0];
  assert.match(job.user,/<transkrip>\n\[[^\]]+\] Pelanggan: Halo, neon box 120x40 berapa\?\n[^\n]+Tim: Bisa kak\n[^\n]+Catatan internal \(Sari\)[^\n]+\n[^\n]+Pelanggan: Kalau 150x50/);
  assert.equal(job.reference,'');
  assert.equal(runs.length,1);
  assert.deepEqual({ ...runs[0], id:undefined, created_at:undefined, input_hash:undefined, duration_ms:undefined },{
    id:undefined, created_at:undefined, input_hash:undefined, duration_ms:undefined,
    user_id:USER_ID, conversation_id:CONVERSATION_ID, task:'ringkas', source:'conversation', model:'claude-opus-5-5', status:'ok',
    result:{ ringkasan:'Minta neon box', kebutuhan:['120x40'], langkah_berikut:['Kirim mockup'] }, stop_reason:'end_turn', refusal_category:null,
    served_model:'claude-opus-5-5', fallback:false, input_tokens:900, output_tokens:150, cache_read_tokens:0, cache_write_tokens:0, cost_usd:0.0066 });
  assert.match(runs[0].input_hash,/^[0-9a-f]{64}$/);

  const again = await aiPost(handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(again.body.cached,true); assert.equal(again.body.run_id,runs[0].id);
  assert.equal(ai.calls.length,1,'same input is not paid twice'); assert.equal(runs.length,1);
});

test('AI reply draft: internal notes never sent, only approved quick replies as reference',async()=>{
  const ai = fakeAi(()=>okOut({ balasan:'Bisa kak, untuk 150x50 [harga].', dipakai:['harga','ngarang'], perlu_dicek:['harga 150x50'] }));
  const { handler, calls } = aiSetup({ ai });
  const r = await aiPost(handler,{ task:'balas', conversation_id:CONVERSATION_ID });
  assert.equal(r.status,200);
  assert.deepEqual(r.body.result,{ balasan:'Bisa kak, untuk 150x50 [harga].', dipakai:['harga'], perlu_dicek:['harga 150x50'] });
  assert.ok(!calls.some(c=>c.path.startsWith('/crm_notes?')),'notes are not even read');
  assert.ok(!ai.calls[0].user.includes('Catatan internal'));
  assert.equal(ai.calls[0].reference,'<balasan_cepat>\n/harga: Neon flex mulai Rp 1.450.000\n/alamat: Jl. Contoh 1\n</balasan_cepat>');
});

test('AI order extraction from pasted text: prices come from the catalog, never from the model',async()=>{
  const ai = fakeAi(()=>okOut({ judul:'Neon box Senja', tenggat:'2026-10-20', lokasi:'Madiun', items:[
    { katalog_no:1, nama:'neon box', jumlah:1, panjang_cm:120, lebar_cm:40, bahan:'', catatan:'' },
    { katalog_no:7, nama:'Pasang', jumlah:1, panjang_cm:0, lebar_cm:0, bahan:'', catatan:'' },
  ] }));
  const { handler, runs } = aiSetup({ ai });
  const r = await aiPost(handler,{ task:'ekstrak', text:'Pelanggan: mau neon box 120x40 buat toko, dipasang di Madiun ya kak' });
  assert.equal(r.status,200);
  const [neon, custom] = r.body.result.items;
  assert.deepEqual([neon.product_id,neon.unit_price,neon.qty,neon.unit],['p-neon',1200000,0.48,'m²']);
  assert.deepEqual([custom.product_id,custom.unit_price],[null,0]);
  assert.equal(r.body.result.total,Math.round(0.48*1200000));
  assert.match(ai.calls[0].reference,/^<katalog>\n1\. Neon box 2 sisi \[NB-02\] — per m², Neon\n2\. Huruf timbul akrilik/);
  assert.ok(!/1200000|850000/.test(ai.calls[0].reference),'catalog prices are never sent to the model');
  assert.deepEqual([runs[0].source,runs[0].conversation_id],['paste',null]);
});

test('AI limits: 30 calls per user per hour and the organisation daily cap; nothing is called past them',async()=>{
  const hour = aiSetup({ hourly:30 });
  const r1 = await aiPost(hour.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r1.status,429); assert.match(r1.body.error,/per jam/);
  const day = aiSetup({ daily:5, policy:{ ai_enabled:true, ai_daily_limit:5 } });
  const r2 = await aiPost(day.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r2.status,429); assert.match(r2.body.error,/harian/);
  assert.equal(hour.ai.calls.length+day.ai.calls.length,0);
  assert.ok(day.calls.some(c=>c.path.startsWith('/crm_ai_runs?status=neq.error&created_at=gte.')&&c.path.endsWith('limit=5')));
});

test('AI refusals and API errors are recorded and reported; unexpected errors are not disguised',async()=>{
  const refused = aiSetup({ ai:fakeAi(()=>({ ...okOut(null), kind:'refusal', data:undefined, category:'cyber', stop_reason:'refusal' })) });
  const r1 = await aiPost(refused.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r1.status,422); assert.match(r1.body.error,/menolak.*cyber/);
  assert.deepEqual([refused.runs[0].status,refused.runs[0].refusal_category,refused.runs[0].result],['refusal','cyber',null]);
  const cut = aiSetup({ ai:fakeAi(()=>({ ...okOut(null), kind:'max_tokens' })) });
  assert.equal((await aiPost(cut.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID })).status,502);
  const busy = aiSetup({ ai:fakeAi(()=>{ throw Object.assign(new Error('Layanan AI sedang sibuk.'),{ kind:'busy', status:429 }); }) });
  const r3 = await aiPost(busy.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID });
  assert.equal(r3.status,429); assert.equal(busy.runs[0].status,'error'); assert.equal(busy.runs[0].error,'busy');
  const bug = aiSetup({ ai:fakeAi(()=>{ throw new TypeError('bug'); }) });
  assert.equal((await aiPost(bug.handler,{ task:'ringkas', conversation_id:CONVERSATION_ID })).status,500);
  assert.equal(bug.runs.length,0);
});

test('AI health + settings: feature needs key, table and the switch; usage summed for the settings dialog',async()=>{
  const on = aiSetup();
  const h = await on.handler(request('/crm/health'),{},'',user(manager));
  assert.equal(h.body.features.ai,true); assert.equal(h.body.features.ai_key,true);
  const off = aiSetup({ policy:{ ai_enabled:false } });
  assert.equal((await off.handler(request('/crm/health'),{},'',user(manager))).body.features.ai,false);
  const noKey = aiSetup({ ai:fakeAi(undefined,null) });
  const nk = (await noKey.handler(request('/crm/health'),{},'',user(manager))).body.features;
  assert.deepEqual([nk.ai,nk.ai_key],[false,false]);
  assert.ok(!noKey.calls.some(c=>c.path.startsWith('/crm_ai_runs')),'no probe without a key');

  const today = new Date().toISOString();
  const used = aiSetup({ extra:{ '/crm_ai_runs?created_at=gte.':[
    { cost_usd:'0.0500', status:'ok', created_at:today },{ cost_usd:'0.0300', status:'refusal', created_at:today },
    { cost_usd:'0', status:'error', created_at:today },{ cost_usd:'0.1000', status:'ok', created_at:'2000-01-01T00:00:00Z' } ] } });
  const s = await used.handler(request('/crm/settings'),{},'',user(manager));
  assert.equal(s.body.ai_key,true);
  assert.deepEqual(s.body.ai_usage,{ today_calls:2, today_cost_usd:0.08, month_calls:3, month_cost_usd:0.18 });
});
