import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrmHandler, mergeCrmContacts, normalizeCrmPhone } from '../modules/crm/handler.js';

const USER_ID='11111111-1111-4111-8111-111111111111';
const ADMIN_ID='22222222-2222-4222-8222-222222222222';
const CAMPAIGN_ID='33333333-3333-4333-8333-333333333333';
const CONVERSATION_ID='44444444-4444-4444-8444-444444444444';
const user=(permissions=['crm:view'])=>({userId:USER_ID,role:'cs',permissions,nama:'CS'});
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
function setup(route, auth={permissions:['crm:view'],kind:'cs'}) {
  const writes=[];
  const sbFetch=async(_env,path,options={})=>{
    if(options.method && options.method!=='GET') writes.push({path,options});
    return {ok:true,data:path.startsWith('/app_users?')?[{id:USER_ID,active:true,role:auth.kind,roles:{kind:auth.kind,nama:auth.kind,permissions:auth.permissions}}]:route(path,options)};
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
  const {handler,writes}=setup(path=>path.startsWith('/crm_opportunities?')?[opp]:[],{permissions:['crm:view','crm:pipeline_manage'],kind:'cs'});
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
  const {handler}=setup((path,options)=>{ if(path==='/rpc/crm_inbox_list'){ rpcBody=JSON.parse(options.body); return [{id:CONVERSATION_ID,unread:2}]; } return []; });
  const result=await handler(request('/crm/conversations'),{},'',user());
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
