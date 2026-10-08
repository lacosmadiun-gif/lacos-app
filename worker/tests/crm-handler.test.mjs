import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrmHandler, mergeCrmContacts, normalizeCrmPhone } from '../modules/crm-handler.js';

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
