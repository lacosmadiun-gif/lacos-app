import test from 'node:test';
import assert from 'node:assert/strict';
import { kirimiPilotReady, kirimiTestNumbers, sendKirimiMessage, KirimiSendError } from '../modules/crm/kirimi-pilot.js';
import { handleCrmKirimiWebhook } from '../modules/crm/kirimi-webhook.js';
import { createCrmHandler } from '../modules/crm/handler.js';

const config = {
  CRM_KIRIMI_PILOT_ENABLED:'true',
  CRM_KIRIMI_USER_CODE:'test-user',
  CRM_KIRIMI_SECRET:'test-secret',
  CRM_KIRIMI_DEVICE_ID:'D-TEST',
  CRM_KIRIMI_TEST_SENDER:'628111111111',
  CRM_KIRIMI_TEST_RECIPIENT:'628222222222',
  CRM_WHATSAPP_PRODUCTION_NUMBER:'628333333333',
};

test('QR pilot defaults off and rejects the production number on either side',async()=>{
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_PILOT_ENABLED:'false'}),false);
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_TEST_SENDER:config.CRM_WHATSAPP_PRODUCTION_NUMBER}),false);
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_TEST_RECIPIENT:config.CRM_WHATSAPP_PRODUCTION_NUMBER}),false);
  assert.equal(kirimiPilotReady({...config,CRM_WHATSAPP_PRODUCTION_NUMBER:''}),false);
});

test('test list accepts several numbers but every one must be valid and distinct from sender and production',()=>{
  const many={...config,CRM_KIRIMI_TEST_RECIPIENT:'628222222222, 628444444444'};
  assert.deepEqual(kirimiTestNumbers(many),['628222222222','628444444444']);
  assert.equal(kirimiPilotReady(many),true);
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_TEST_RECIPIENT:'628222222222,0812345'}),false);
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_TEST_RECIPIENT:`628222222222,${config.CRM_KIRIMI_TEST_SENDER}`}),false);
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_TEST_RECIPIENT:`628222222222,${config.CRM_WHATSAPP_PRODUCTION_NUMBER}`}),false);
  assert.equal(kirimiPilotReady({...config,CRM_KIRIMI_TEST_RECIPIENT:''}),false);
});

test('Kirimi send goes only to a listed test number, checks response body, never retries',async()=>{
  let calls=0;
  const sent=await sendKirimiMessage(config,'628222222222','Halo uji',async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.kirimi.id/v1/send-message');
    assert.deepEqual(JSON.parse(options.body),{
      user_code:'test-user',secret:'test-secret',device_id:'D-TEST',receiver:'628222222222',message:'Halo uji',
    });
    return new Response(JSON.stringify({success:true,data:{message_id:'msg-1',status:'sent'}}),{status:200});
  });
  assert.deepEqual(sent,{provider_message_id:'msg-1',status:'sent'});
  assert.equal(calls,1);
  await assert.rejects(sendKirimiMessage(config,'628999999999','Halo',async()=>{ calls++; }),/Bukan nomor uji/);
  await assert.rejects(sendKirimiMessage(config,'628222222222','x'.repeat(1201),async()=>{ calls++; }),/1–1200/);
  assert.equal(calls,1);
});

test('Kirimi failures say whether the message may already be out',async()=>{
  const outcome=async(fetchImpl)=>{ try { await sendKirimiMessage(config,'628222222222','Halo',fetchImpl); return 'sent'; } catch(e) { assert.ok(e instanceof KirimiSendError); return e.uncertain?'uncertain':'rejected'; } };
  assert.equal(await outcome(async()=>new Response(JSON.stringify({success:false,message:'device offline'}),{status:200})),'rejected');
  assert.equal(await outcome(async()=>new Response('Unauthorized',{status:401})),'rejected');
  assert.equal(await outcome(async()=>new Response('{}',{status:429})),'rejected');
  assert.equal(await outcome(async()=>new Response('Bad gateway',{status:502})),'uncertain');
  assert.equal(await outcome(async()=>new Response('<html>',{status:200})),'uncertain');
  assert.equal(await outcome(async()=>{ throw new TypeError('network down'); }),'uncertain');
});

test('Kirimi webhook remains private quarantine and rejects unknown path',async()=>{
  const stored=new Map();
  const token='kirimi-test-webhook-token-long-enough-12345';
  const env={CRM_KIRIMI_PILOT_ENABLED:'true',CRM_KIRIMI_WEBHOOK_PATH_TOKEN:token,CRM_PRIVATE_BUCKET:{put:async(key,value)=>stored.set(key,value)}};
  const base=`https://api.lacosindonesia.com/crm/kirimi-webhook/${token}`;
  const payload={event:'message',from:'628222222222',body:'Private test'};
  const request=(url)=>new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await handleCrmKirimiWebhook(request(base.replace(token,'bad')),env)).status,404);
  assert.equal((await handleCrmKirimiWebhook(request(base),{...env,CRM_KIRIMI_PILOT_ENABLED:'false'})).status,503);
  assert.equal((await handleCrmKirimiWebhook(request(base),env)).status,200);
  assert.equal(stored.size,1);
  assert.match([...stored.keys()][0],/^crm-webhooks\/kirimi-quarantine\/[0-9a-f]{64}\.json$/);
  assert.equal((await handleCrmKirimiWebhook(request(base),env)).status,200);
  assert.equal(stored.size,1);
});

test('allowlisted Kirimi text event enters Inbox once and a retry repairs conversation activity',async()=>{
  const token='kirimi-test-webhook-token-long-enough-12345';
  const calls=[];
  const env={...config,CRM_KIRIMI_WEBHOOK_PATH_TOKEN:token,CRM_PRIVATE_BUCKET:{put:async()=>{}}};
  const endpoint=`https://api.lacosindonesia.com/crm/kirimi-webhook/${token}`;
  const payload={event:'message',deviceId:'D-TEST',msgId:'3EB0A1B2C3D4E5F60718',from:config.CRM_KIRIMI_TEST_RECIPIENT,
    name:'Budi',message:'Halo, saya mau tanya produk X',isFromGroup:false,isFromMe:false,messageType:'text',mediaUrl:''};
  const request=()=>new Request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  let messageSaved=false, activitySaved=false, failActivity=true;
  const sbFetch=async(_env,path,options={})=>{
    calls.push({path,options});
    if (path.startsWith('/crm_conversations?on_conflict=')) return {ok:true,data:[]};
    if (path.startsWith('/crm_conversations?phone_norm=')) return {ok:true,data:[{id:'conversation-1'}]};
    if (path.startsWith('/crm_messages?on_conflict=')) {
      if (messageSaved) return {ok:true,data:[]};
      messageSaved=true;
      return {ok:true,data:[{id:'message-1'}]};
    }
    if (path.startsWith('/crm_messages?conversation_id=')) return {ok:true,data:[{created_at:'2026-10-07T10:00:00Z'}]};
    if (path.startsWith('/crm_conversations?id=')) {
      if (failActivity) { failActivity=false; return {ok:false,data:{message:'temporary failure'}}; }
      activitySaved=true;
      return {ok:true,data:[{id:'conversation-1'}]};
    }
    throw new Error(`Unexpected DB call ${path}`);
  };
  assert.equal((await handleCrmKirimiWebhook(request(),env,sbFetch)).status,503);
  assert.equal(messageSaved,true);
  assert.equal(activitySaved,false);
  assert.equal((await handleCrmKirimiWebhook(request(),env,sbFetch)).status,200);
  assert.equal(activitySaved,true);
  assert.equal(calls.filter(c=>c.path.startsWith('/crm_messages?on_conflict=')).length,2);
  assert.deepEqual(JSON.parse(calls.find(c=>c.path.startsWith('/crm_messages?on_conflict=')).options.body),{
    conversation_id:'conversation-1',provider_message_id:'kirimi:D-TEST:3EB0A1B2C3D4E5F60718',
    direction:'inbound',kind:'text',body:'Halo, saya mau tanya produk X',status:'received',
  });
});

test('Kirimi group, self, wrong device, wrong sender and media never enter Inbox',async()=>{
  const token='kirimi-test-webhook-token-long-enough-12345';
  const env={...config,CRM_KIRIMI_WEBHOOK_PATH_TOKEN:token,CRM_PRIVATE_BUCKET:{put:async()=>{}}};
  const base={event:'message',deviceId:'D-TEST',msgId:'3EB0A1B2C3D4E5F60718',from:config.CRM_KIRIMI_TEST_RECIPIENT,
    name:'Budi',message:'Halo',isFromGroup:false,isFromMe:false,messageType:'text',mediaUrl:''};
  let dbCalls=0;
  const sbFetch=async()=>{dbCalls++;throw new Error('must not write');};
  for (const patch of [{isFromGroup:true},{isFromMe:true},{deviceId:'D-OTHER'},
    {from:config.CRM_WHATSAPP_PRODUCTION_NUMBER},{messageType:'image',mediaUrl:'https://example.com/a.png'},
    {event:'message.ack'},{msgId:'bad'}]) {
    const request=new Request(`https://api.lacosindonesia.com/crm/kirimi-webhook/${token}`,
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...base,...patch})});
    assert.equal((await handleCrmKirimiWebhook(request,env,sbFetch)).status,200);
  }
  assert.equal(dbCalls,0);
});

test('every listed test number can reach Inbox, not only the first',async()=>{
  const token='kirimi-test-webhook-token-long-enough-12345';
  const env={...config,CRM_KIRIMI_TEST_RECIPIENT:'628222222222,628444444444',CRM_KIRIMI_WEBHOOK_PATH_TOKEN:token,CRM_PRIVATE_BUCKET:{put:async()=>{}}};
  const inserted=[];
  const sbFetch=async(_env,path,options={})=>{
    if (path.startsWith('/crm_conversations?on_conflict=')) return {ok:true,data:[]};
    if (path.startsWith('/crm_conversations?phone_norm=')) return {ok:true,data:[{id:'conversation-2'}]};
    if (path.startsWith('/crm_messages?on_conflict=')) { inserted.push(JSON.parse(options.body)); return {ok:true,data:[{id:'message-2'}]}; }
    if (path.startsWith('/crm_messages?conversation_id=')) return {ok:true,data:[{created_at:'2026-10-12T03:00:00Z'}]};
    if (path.startsWith('/crm_conversations?id=')) return {ok:true,data:[{id:'conversation-2'}]};
    throw new Error(`Unexpected DB call ${path}`);
  };
  const payload={event:'message',deviceId:'D-TEST',msgId:'3EB0FFEEDDCCBBAA0011',from:'628444444444',name:'Tim',message:'Tes nomor kedua',
    isFromGroup:false,isFromMe:false,messageType:'text',mediaUrl:''};
  const res=await handleCrmKirimiWebhook(new Request(`https://api.lacosindonesia.com/crm/kirimi-webhook/${token}`,
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),env,sbFetch);
  assert.equal(res.status,200);
  assert.equal(inserted.length,1);
  assert.equal(inserted[0].provider_message_id,'kirimi:D-TEST:3EB0FFEEDDCCBBAA0011');
});

// ── Inbox → Kirimi (rute Worker) ──
const USER_ID='11111111-1111-4111-8111-111111111111';
const CONV='44444444-4444-4444-8444-444444444444';
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
const crmUser=(permissions)=>({userId:USER_ID,role:'cs',permissions,nama:'CS'});
const crmRequest=(path,method='GET',body)=>new Request(`https://api.lacosindonesia.com${path}`,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
function crm({permissions=['crm:view','crm:inbox_manage'],kind='cs',phone='628222222222',kirimi}={}) {
  const calls=[], sent=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET';
    if (method!=='GET') calls.push({path,method,body:options.body?JSON.parse(options.body):null});
    const data=path.startsWith(`/app_users?id=eq.${USER_ID}`)?[{id:USER_ID,active:true,role:kind,roles:{kind,nama:kind,permissions}}]
      :path===`/crm_conversations?id=eq.${CONV}&limit=1`?[{id:CONV,phone_norm:phone,status:'open'}]
      :path.startsWith('/crm_conversations?phone_norm=eq.')?[{id:CONV}]
      :path==='/crm_messages'&&method==='POST'?[{id:'m1',...JSON.parse(options.body),created_at:'2026-10-12T03:00:00Z'}]
      :path==='/crm_messages?id=eq.m1'&&method==='PATCH'?[{id:'m1',...JSON.parse(options.body)}]
      :[];
    return {ok:true,data};
  };
  const send=async(env,to,message)=>{ sent.push({to,message}); return kirimi(env,to,message); };
  return { handler:createCrmHandler({sbFetch,...helpers,kirimi:send}), calls, sent };
}
const accept=async()=>({provider_message_id:'3EB0SENT',status:'sent'});

test('Inbox reply to a test number goes out via Kirimi and is recorded queued → sent',async()=>{
  const {handler,calls,sent}=crm({kirimi:accept});
  const res=await handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'  Halo dari CRM  '}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(res.status,201);
  assert.deepEqual(sent,[{to:'628222222222',message:'Halo dari CRM'}]);
  const ins=calls.find(c=>c.path==='/crm_messages'&&c.method==='POST');
  assert.equal(ins.body.status,'queued');
  assert.equal(ins.body.direction,'outbound');
  assert.equal(ins.body.conversation_id,CONV);
  const upd=calls.find(c=>c.path==='/crm_messages?id=eq.m1'&&c.method==='PATCH');
  assert.deepEqual(upd.body,{status:'sent',provider_message_id:'kirimi:D-TEST:3EB0SENT'});
  const touch=calls.find(c=>c.path===`/crm_conversations?id=eq.${CONV}`&&c.method==='PATCH');
  assert.equal(touch.body.last_message_at,'2026-10-12T03:00:00Z');
  assert.equal(res.body.status,'sent');
});

test('Inbox reply to a non-test number stays disconnected and writes nothing',async()=>{
  const {handler,calls,sent}=crm({phone:'628999999999',kirimi:accept});
  const res=await handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(res.status,503);
  assert.equal(sent.length,0);
  assert.equal(calls.length,0);
  const off=await crm({kirimi:accept}).handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),{...config,CRM_KIRIMI_PILOT_ENABLED:'false'},'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(off.status,503);
});

test('Inbox reply needs inbox permission and a 1–1200 character body',async()=>{
  const viewer=crm({permissions:['crm:view'],kirimi:accept});
  assert.equal((await viewer.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view']))).status,403);
  const agent=crm({kirimi:accept});
  assert.equal((await agent.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'   '}),config,'',crmUser(['crm:view','crm:inbox_manage']))).status,422);
  assert.equal((await agent.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x'.repeat(1201)}),config,'',crmUser(['crm:view','crm:inbox_manage']))).status,422);
  assert.equal(viewer.sent.length+agent.sent.length,0);
});

test('rejected send leaves no message; uncertain send stays visible as failed',async()=>{
  const rejected=crm({kirimi:async()=>{ throw new KirimiSendError(false); }});
  const r1=await rejected.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r1.status,502);
  assert.match(r1.body.error,/tidak ada yang terkirim/);
  assert.ok(rejected.calls.some(c=>c.path==='/crm_messages?id=eq.m1'&&c.method==='DELETE'));
  assert.ok(!rejected.calls.some(c=>c.path===`/crm_conversations?id=eq.${CONV}`));
  const unsure=crm({kirimi:async()=>{ throw new KirimiSendError(true); }});
  const r2=await unsure.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r2.status,502);
  assert.match(r2.body.error,/belum pasti/);
  assert.equal(unsure.calls.find(c=>c.path==='/crm_messages?id=eq.m1'&&c.method==='PATCH').body.status,'failed');
  assert.ok(!unsure.calls.some(c=>c.method==='DELETE'));
  assert.ok(unsure.calls.some(c=>c.path===`/crm_conversations?id=eq.${CONV}`&&c.method==='PATCH'));
});

test('health lists test numbers only for Inbox agents, and only when the pilot is ready',async()=>{
  const agent=await crm({kirimi:accept}).handler(crmRequest('/crm/health'),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.deepEqual(agent.body.test_channel,{provider:'kirimi_qr',numbers:['628222222222'],max_text:1200});
  assert.equal(agent.body.channel,'disconnected');
  assert.equal(agent.body.pilot,undefined);
  const viewer=await crm({permissions:['crm:view'],kirimi:accept}).handler(crmRequest('/crm/health'),config,'',crmUser(['crm:view']));
  assert.equal(viewer.body.test_channel,undefined);
  const off=await crm({kirimi:accept}).handler(crmRequest('/crm/health'),{...config,CRM_KIRIMI_PILOT_ENABLED:'false'},'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(off.body.test_channel,undefined);
  const admin=await crm({permissions:['all'],kind:'admin',kirimi:accept}).handler(crmRequest('/crm/health'),config,'',crmUser(['all']));
  assert.deepEqual(admin.body.pilot,{provider:'kirimi_qr',ready:true,recipients:['628222222222'],recipient:'628222222222'});
});

test('pilot message starts a conversation with the chosen test number and is recorded in Inbox',async()=>{
  const env={...config,CRM_KIRIMI_TEST_RECIPIENT:'628222222222,628444444444'};
  const admin=crm({permissions:['all'],kind:'admin',kirimi:accept});
  const res=await admin.handler(crmRequest('/crm/pilot/send','POST',{message:'Mulai tes',to:'628444444444'}),env,'',crmUser(['all']));
  assert.equal(res.status,201);
  assert.equal(res.body.conversation_id,CONV);
  assert.deepEqual(admin.sent,[{to:'628444444444',message:'Mulai tes'}]);
  assert.deepEqual(admin.calls.find(c=>c.path==='/crm_conversations?on_conflict=phone_norm').body,{phone_norm:'628444444444'});
  assert.equal(admin.calls.find(c=>c.path==='/crm_messages').body.status,'queued');
  const other=await admin.handler(crmRequest('/crm/pilot/send','POST',{message:'Halo',to:'628999999999'}),env,'',crmUser(['all']));
  assert.equal(other.status,422);
  const cs=crm({kirimi:accept});
  assert.equal((await cs.handler(crmRequest('/crm/pilot/send','POST',{message:'Halo'}),env,'',crmUser(['crm:view','crm:inbox_manage']))).status,403);
  assert.equal(admin.sent.length+cs.sent.length,1);
});
