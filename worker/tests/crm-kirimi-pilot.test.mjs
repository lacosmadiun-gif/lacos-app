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
  const sent=await sendKirimiMessage(config,'628222222222','Halo uji',{clientMsgId:'55555555-5555-4555-8555-555555555555',fetchImpl:async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.kirimi.id/v1/send-message');
    assert.deepEqual(JSON.parse(options.body),{
      user_code:'test-user',secret:'test-secret',device_id:'D-TEST',receiver:'628222222222',message:'Halo uji',
      clientMsgId:'55555555-5555-4555-8555-555555555555',
    });
    return new Response(JSON.stringify({success:true,data:{message_id:'msg-1',status:'sent'}}),{status:200});
  }});
  assert.deepEqual(sent,{provider_message_id:'msg-1',status:'sent'});
  assert.equal(calls,1);
  await assert.rejects(sendKirimiMessage(config,'628999999999','Halo',{fetchImpl:async()=>{ calls++; }}),/Bukan nomor uji/);
  await assert.rejects(sendKirimiMessage(config,'628222222222','x'.repeat(1201),{fetchImpl:async()=>{ calls++; }}),/1–1200/);
  assert.equal(calls,1);
});

test('Kirimi failures say whether the message may already be out',async()=>{
  const outcome=async(fetchImpl)=>{ try { await sendKirimiMessage(config,'628222222222','Halo',{fetchImpl}); return 'sent'; } catch(e) { assert.ok(e instanceof KirimiSendError); return e.uncertain?'uncertain':'rejected'; } };
  assert.equal(await outcome(async()=>new Response(JSON.stringify({success:false,message:'device offline'}),{status:200})),'rejected');
  assert.equal(await outcome(async()=>new Response('Unauthorized',{status:401})),'rejected');
  assert.equal(await outcome(async()=>new Response('{}',{status:429})),'rejected');
  assert.equal(await outcome(async()=>new Response('Bad gateway',{status:502})),'uncertain');
  assert.equal(await outcome(async()=>new Response('<html>',{status:200})),'uncertain');
  assert.equal(await outcome(async()=>{ throw new TypeError('network down'); }),'uncertain');
});

test('a rejected send carries Kirimi\'s own reason so CRM can show it',async()=>{
  const reason=async(fetchImpl)=>{ try { await sendKirimiMessage(config,'628222222222','Halo',{fetchImpl}); } catch(e) { return e.reason; } };
  assert.equal(await reason(async()=>new Response(JSON.stringify({success:false,data:null,message:'User not found'}),{status:404})),'User not found · HTTP 404');
  assert.equal(await reason(async()=>new Response(JSON.stringify({success:false,message:'Device\nnot connected'}),{status:200})),'Device not connected · HTTP 200');
  assert.equal(await reason(async()=>new Response('Bad gateway',{status:502})),'HTTP 502');
  assert.equal(await reason(async()=>{ throw new TypeError('network down'); }),'jaringan ke Kirimi gagal');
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

test('Kirimi group, self, wrong device, wrong sender and media without an https URL never enter Inbox',async()=>{
  const token='kirimi-test-webhook-token-long-enough-12345';
  const env={...config,CRM_KIRIMI_WEBHOOK_PATH_TOKEN:token,CRM_PRIVATE_BUCKET:{put:async()=>{}}};
  const base={event:'message',deviceId:'D-TEST',msgId:'3EB0A1B2C3D4E5F60718',from:config.CRM_KIRIMI_TEST_RECIPIENT,
    name:'Budi',message:'Halo',isFromGroup:false,isFromMe:false,messageType:'text',mediaUrl:''};
  let dbCalls=0;
  const sbFetch=async()=>{dbCalls++;throw new Error('must not write');};
  for (const patch of [{isFromGroup:true},{isFromMe:true},{deviceId:'D-OTHER'},
    {from:config.CRM_WHATSAPP_PRODUCTION_NUMBER},{messageType:'image',mediaUrl:''},{messageType:'image',mediaUrl:'http://example.com/a.png'},
    {messageType:'reaction',mediaUrl:'',message:'👍'},{event:'message.ack'},{event:'message.ack',status:'unknown'},
    {event:'message.sent',deviceId:'D-OTHER'},{event:'connection.disconnected',status:'disconnected'},{msgId:'bad'}]) {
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
// webhook: status yang dipasang webhook Kirimi SEBELUM jawaban API tiba (balapan).
function crm({permissions=['crm:view','crm:inbox_manage'],kind='cs',phone='628222222222',kirimi,webhook=null,attachment=null}={}) {
  const calls=[], sent=[]; let msg=null;
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET';
    if (method!=='GET') calls.push({path,method,body:options.body?JSON.parse(options.body):null});
    if (path==='/crm_messages'&&method==='POST') { msg={id:'m1',...JSON.parse(options.body),created_at:'2026-10-12T03:00:00Z'}; return {ok:true,data:[msg]}; }
    if (path==='/crm_messages?id=eq.m1&status=eq.queued') {
      if (!msg || msg.status!=='queued') return {ok:true,data:[]};
      if (method==='DELETE') { msg=null; return {ok:true,data:[]}; }
      Object.assign(msg,JSON.parse(options.body)); return {ok:true,data:[{...msg}]};
    }
    if (path.startsWith('/crm_messages?id=eq.m1&select=')) return {ok:true,data:msg?[{...msg}]:[]};
    if (path.startsWith('/crm_attachments?id=eq.')) return {ok:true,data:attachment&&path.includes(`id=eq.${attachment.id}&conversation_id=eq.${CONV}`)?[attachment]:[]};
    const data=path.startsWith(`/app_users?id=eq.${USER_ID}`)?[{id:USER_ID,active:true,role:kind,roles:{kind,nama:kind,permissions}}]
      :path===`/crm_conversations?id=eq.${CONV}&limit=1`?[{id:CONV,phone_norm:phone,status:'open'}]
      :path.startsWith('/crm_conversations?phone_norm=eq.')?[{id:CONV}]
      :[];
    return {ok:true,data};
  };
  const send=async(env,to,message,opts)=>{ sent.push({to,message,clientMsgId:opts?.clientMsgId,...(opts?.file?{file:opts.file}:{})}); if (webhook) Object.assign(msg,webhook); return kirimi(env,to,message); };
  return { handler:createCrmHandler({sbFetch,...helpers,kirimi:send}), calls, sent, row:()=>msg };
}
const accept=async()=>({provider_message_id:'3EB0SENT',status:'sent'});

test('Inbox reply to a test number goes out via Kirimi and is recorded queued → sent',async()=>{
  const {handler,calls,sent}=crm({kirimi:accept});
  const res=await handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'  Halo dari CRM  '}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(res.status,201);
  assert.deepEqual(sent,[{to:'628222222222',message:'Halo dari CRM',clientMsgId:'m1'}]);
  const ins=calls.find(c=>c.path==='/crm_messages'&&c.method==='POST');
  assert.equal(ins.body.status,'queued');
  assert.equal(ins.body.direction,'outbound');
  assert.equal(ins.body.conversation_id,CONV);
  const upd=calls.find(c=>c.path==='/crm_messages?id=eq.m1&status=eq.queued'&&c.method==='PATCH');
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
  const rejected=crm({kirimi:async()=>{ throw new KirimiSendError(false,'User not found · HTTP 404'); }});
  const r1=await rejected.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r1.status,502);
  assert.match(r1.body.error,/tidak ada yang terkirim/);
  assert.match(r1.body.error,/\(User not found · HTTP 404\)/);
  assert.ok(rejected.calls.some(c=>c.path==='/crm_messages?id=eq.m1&status=eq.queued'&&c.method==='DELETE'));
  assert.equal(rejected.row(),null);
  assert.ok(!rejected.calls.some(c=>c.path===`/crm_conversations?id=eq.${CONV}`));
  const unsure=crm({kirimi:async()=>{ throw new KirimiSendError(true); }});
  const r2=await unsure.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r2.status,502);
  assert.match(r2.body.error,/belum pasti/);
  assert.equal(unsure.row().status,'failed');
  assert.ok(!unsure.calls.some(c=>c.method==='DELETE'));
  assert.ok(unsure.calls.some(c=>c.path===`/crm_conversations?id=eq.${CONV}`&&c.method==='PATCH'));
});

test('a webhook status that arrives before the API answer is never overwritten',async()=>{
  const read=crm({kirimi:accept,webhook:{status:'read',provider_message_id:'kirimi:D-TEST:3EB0WEBHOOK'}});
  const r1=await read.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r1.status,201);
  assert.equal(read.row().status,'read');
  assert.equal(read.row().provider_message_id,'kirimi:D-TEST:3EB0WEBHOOK');
  assert.equal(r1.body.status,'read');
  // Kirim "belum pasti" padahal webhook sudah melaporkan terkirim → tetap terkirim.
  const late=crm({kirimi:async()=>{ throw new KirimiSendError(true); },webhook:{status:'sent'}});
  await late.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}),config,'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(late.row().status,'sent');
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
  assert.deepEqual(admin.sent,[{to:'628444444444',message:'Mulai tes',clientMsgId:'m1'}]);
  assert.deepEqual(admin.calls.find(c=>c.path==='/crm_conversations?on_conflict=phone_norm').body,{phone_norm:'628444444444'});
  assert.equal(admin.calls.find(c=>c.path==='/crm_messages').body.status,'queued');
  const other=await admin.handler(crmRequest('/crm/pilot/send','POST',{message:'Halo',to:'628999999999'}),env,'',crmUser(['all']));
  assert.equal(other.status,422);
  const cs=crm({kirimi:accept});
  assert.equal((await cs.handler(crmRequest('/crm/pilot/send','POST',{message:'Halo'}),env,'',crmUser(['crm:view','crm:inbox_manage']))).status,403);
  assert.equal(admin.sent.length+cs.sent.length,1);
});

// ── Webhook: media masuk & status pesan keluar (format "Contoh Payload" dashboard Kirimi) ──
const WEBHOOK_TOKEN='kirimi-test-webhook-token-long-enough-12345';
const hook=(payload)=>new Request(`https://api.lacosindonesia.com/crm/kirimi-webhook/${WEBHOOK_TOKEN}`,
  {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
const MSG_ROW='66666666-6666-4666-8666-666666666666';
function statusDb(row) {
  const calls=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET';
    calls.push({path,method,body:options.body?JSON.parse(options.body):null});
    if (method==='GET' && path.startsWith('/crm_messages?direction=eq.outbound&provider_payload->>provider=eq.kirimi_qr')) {
      const hit=row && (path.includes(`&id=eq.${row.id}`) || (row.provider_message_id && path.includes(`provider_message_id=eq.${encodeURIComponent(row.provider_message_id)}`)));
      return {ok:true,data:hit?[row]:[]};
    }
    if (method==='PATCH' && path.startsWith(`/crm_messages?id=eq.${row?.id}`)) {
      const allowed=decodeURIComponent(path).match(/status=in\.\(([^)]+)\)/)[1].split(',');
      if (!allowed.includes(row.status)) return {ok:true,data:[]};
      Object.assign(row,JSON.parse(options.body)); return {ok:true,data:[row]};
    }
    throw new Error(`Unexpected DB call ${method} ${path}`);
  };
  return {sbFetch,calls};
}
const hookEnv={...config,CRM_KIRIMI_WEBHOOK_PATH_TOKEN:WEBHOOK_TOKEN,CRM_PRIVATE_BUCKET:{put:async()=>{}}};

test('message.sent with our clientMsgId confirms the message and stores the WhatsApp msgId',async()=>{
  const row={id:MSG_ROW,status:'failed',provider_message_id:null,provider_payload:{provider:'kirimi_qr',error:'uncertain'}};
  const {sbFetch}=statusDb(row);
  const res=await handleCrmKirimiWebhook(hook({event:'message.sent',deviceId:'D-TEST',msgId:'3EB0AAAABBBBCCCC0001',to:'628222222222',
    messageType:'text',body:'Halo',mediaUrl:'',caption:null,fileName:null,timestamp:1745208000,queueTime:1250,clientMsgId:MSG_ROW,message:'Message sent successfully'}),hookEnv,sbFetch);
  assert.equal(res.status,200);
  assert.equal(row.status,'sent'); // hasil "belum pasti" ternyata terkirim
  assert.equal(row.provider_message_id,'kirimi:D-TEST:3EB0AAAABBBBCCCC0001');
});

test('message.ack moves status up by msgId, never down',async()=>{
  const row={id:MSG_ROW,status:'sent',provider_message_id:'kirimi:D-TEST:3EB0AAAABBBBCCCC0001',provider_payload:{provider:'kirimi_qr'}};
  const {sbFetch}=statusDb(row);
  const ack=(status)=>hook({event:'message.ack',deviceId:'D-TEST',msgId:'3EB0AAAABBBBCCCC0001',from:'6287887842128@s.whatsapp.net',
    to:'628222222222@s.whatsapp.net',status,timestamp:1745208000});
  assert.equal((await handleCrmKirimiWebhook(ack('delivered'),hookEnv,sbFetch)).status,200);
  assert.equal(row.status,'delivered');
  assert.equal((await handleCrmKirimiWebhook(ack('read'),hookEnv,sbFetch)).status,200);
  assert.equal(row.status,'read');
  assert.equal((await handleCrmKirimiWebhook(ack('delivered'),hookEnv,sbFetch)).status,200);
  assert.equal(row.status,'read');
});

test('message.failed marks a sent message failed with the error code, but not one already read',async()=>{
  const row={id:MSG_ROW,status:'sent',provider_message_id:null,provider_payload:{provider:'kirimi_qr',sent_by:'u1'}};
  const {sbFetch}=statusDb(row);
  const failed=()=>hook({event:'message.failed',deviceId:'D-TEST',to:'628222222222',messageType:'text',body:'Halo',mediaUrl:'',caption:null,fileName:null,
    error:'session is not connected',errorCode:'SEND_FAILED',timestamp:1745208000,queueTime:850,clientMsgId:MSG_ROW,message:'Message failed'});
  assert.equal((await handleCrmKirimiWebhook(failed(),hookEnv,sbFetch)).status,200);
  assert.equal(row.status,'failed');
  assert.deepEqual(row.provider_payload,{provider:'kirimi_qr',sent_by:'u1',error:'SEND_FAILED'});
  const read={id:MSG_ROW,status:'read',provider_message_id:null,provider_payload:{provider:'kirimi_qr'}};
  const second=statusDb(read);
  assert.equal((await handleCrmKirimiWebhook(failed(),hookEnv,second.sbFetch)).status,200);
  assert.equal(read.status,'read');
});

test('status for an unknown message changes nothing; a database outage asks Kirimi to retry',async()=>{
  const {sbFetch,calls}=statusDb(null);
  const sent=hook({event:'message.sent',deviceId:'D-TEST',msgId:'3EB0AAAABBBBCCCC0009',to:'628222222222',clientMsgId:MSG_ROW});
  assert.equal((await handleCrmKirimiWebhook(sent,hookEnv,sbFetch)).status,200);
  assert.ok(calls.every(c=>c.method==='GET'));
  const down=async()=>({ok:false,data:{message:'down'}});
  assert.equal((await handleCrmKirimiWebhook(hook({event:'message.sent',deviceId:'D-TEST',msgId:'3EB0AAAABBBBCCCC0009',clientMsgId:MSG_ROW}),hookEnv,down)).status,503);
});

test('image from a test number enters Inbox as media with its caption; the file lands in private attachments',async()=>{
  const puts=new Map(), inserted=[], attachments=[], waits=[], patches=[];
  const env={...hookEnv,CRM_PRIVATE_BUCKET:{put:async(key,value,opts)=>puts.set(key,{value,opts}),delete:async(key)=>puts.delete(key)}};
  const sbFetch=async(_env,path,options={})=>{
    if (path.startsWith('/crm_conversations?on_conflict=')) return {ok:true,data:[]};
    if (path.startsWith('/crm_conversations?phone_norm=')) return {ok:true,data:[{id:CONV}]};
    if (path.startsWith('/crm_messages?on_conflict=')) { inserted.push(JSON.parse(options.body)); return {ok:true,data:[{id:'m9',created_at:'2026-10-12T03:00:00Z'}]}; }
    if (path.startsWith('/crm_messages?conversation_id=')) return {ok:true,data:[{created_at:'2026-10-12T03:00:00Z'}]};
    if (path.startsWith('/crm_conversations?id=')) { patches.push({path,body:JSON.parse(options.body)}); return {ok:true,data:[{id:CONV}]}; }
    if (path==='/crm_attachments') { attachments.push(JSON.parse(options.body)); return {ok:true,data:[{id:'a1'}]}; }
    if (path==='/crm_messages?id=eq.m9') { patches.push({path,body:JSON.parse(options.body)}); return {ok:true,data:[{id:'m9'}]}; }
    return {ok:true,data:[]}; // onInbound: kebijakan, pengguna, notifikasi
  };
  const jpeg=new Uint8Array([0xff,0xd8,0xff,0xe0,1,2,3,4]);
  const fetched=[];
  const fetchImpl=async(url)=>{ fetched.push(url); return new Response(jpeg,{status:200,headers:{'Content-Type':'application/octet-stream'}}); };
  const res=await handleCrmKirimiWebhook(hook({event:'message',deviceId:'D-TEST',msgId:'3EB0IMAGE000000000001',from:'628222222222',name:'Tim',
    message:'Ini contoh logonya',isFromGroup:false,isFromMe:false,messageType:'image',mediaUrl:'https://media.kirimi.id/abc.jpg'}),
    env,sbFetch,{waitUntil:(p)=>waits.push(p)},fetchImpl);
  assert.equal(res.status,200);
  await Promise.all(waits);
  assert.deepEqual(inserted[0],{conversation_id:CONV,provider_message_id:'kirimi:D-TEST:3EB0IMAGE000000000001',
    direction:'inbound',kind:'media',body:'Ini contoh logonya',status:'received',provider_payload:{provider:'kirimi_qr',media_type:'image'}});
  assert.deepEqual(fetched,['https://media.kirimi.id/abc.jpg']);
  assert.equal(attachments.length,1);
  assert.equal(attachments[0].conversation_id,CONV);
  assert.equal(attachments[0].mime_type,'image/jpeg'); // dikenali dari byte, header-nya umum
  assert.equal(attachments[0].filename,'whatsapp-3EB0IMAGE000000000001.jpg');
  assert.equal(attachments[0].byte_size,jpeg.byteLength);
  assert.equal(attachments[0].uploaded_by,null);
  assert.ok(puts.has(attachments[0].object_key) && attachments[0].object_key.startsWith(`crm/${CONV}/`));
  // Lampiran ditautkan ke pesannya (tampil di gelembung); nama WA pengirim diingat.
  assert.deepEqual(patches.find(x=>x.path==='/crm_messages?id=eq.m9').body,{provider_payload:{provider:'kirimi_qr',media_type:'image',attachment_id:'a1'}});
  assert.deepEqual(patches.find(x=>x.body.wa_name).body,{wa_name:'Tim'});
});

test('a message typed on the dummy phone logs only its shape, never its content or numbers',async()=>{
  const rows=[], waits=[];
  const sbFetch=async(_env,path,options={})=>{ if(path==='/crm_audit') { rows.push(JSON.parse(options.body)); return {ok:true,data:[{}]}; } throw new Error(`Unexpected DB call ${path}`); };
  const res=await handleCrmKirimiWebhook(hook({event:'message',deviceId:'D-TEST',msgId:'3EB0FROMME0000000001',from:'628111111111@s.whatsapp.net',
    to:'628222222222@s.whatsapp.net',name:'Admin',message:'Rahasia pelanggan',isFromGroup:false,isFromMe:true,messageType:'text',mediaUrl:''}),
    hookEnv,sbFetch,{waitUntil:(p)=>waits.push(p)});
  assert.equal(res.status,200);
  await Promise.all(waits);
  assert.equal(rows.length,1);
  assert.equal(rows[0].action,'kirimi_event_shape');
  assert.deepEqual(rows[0].details.numbers,{from:'perangkat',to:'nomor_uji'});
  assert.equal(rows[0].details.fields.message,'string');
  const text=JSON.stringify(rows[0]);
  assert.ok(!text.includes('Rahasia') && !text.includes('628111111111') && !text.includes('628222222222') && !text.includes('Admin'));
});

test('unknown or oversized media is not stored, and the message still shows',async()=>{
  const puts=new Map(), attachments=[];
  const env={...hookEnv,CRM_PRIVATE_BUCKET:{put:async(key,value)=>puts.set(key,value),delete:async(key)=>puts.delete(key)}};
  const sbFetch=async(_env,path,options={})=>path==='/crm_attachments'?(attachments.push(1),{ok:true,data:[{}]}):{ok:true,data:[]};
  const media={url:'https://media.kirimi.id/x',type:'document',fileName:'x'};
  const { saveKirimiMedia } = await import('../modules/crm/kirimi-webhook.js');
  assert.equal(await saveKirimiMedia(env,sbFetch,CONV,media,async()=>new Response('MZ\x90\x00binary',{status:200,headers:{'Content-Type':'application/x-msdownload'}})),null);
  assert.equal(await saveKirimiMedia(env,sbFetch,CONV,media,async()=>new Response('x',{status:200,headers:{'Content-Type':'image/png','Content-Length':String(11*1024*1024)}})),null);
  assert.equal(await saveKirimiMedia(env,sbFetch,CONV,media,async()=>new Response('nope',{status:404})),null);
  assert.equal(await saveKirimiMedia(env,sbFetch,CONV,media,async()=>{ throw new TypeError('network down'); }),null);
  assert.equal(puts.size,0);
  assert.equal(attachments.length,0);
});

const ATT='77777777-7777-4777-8777-777777777777';
const bucketEnv=(bytes)=>({...config,CRM_PRIVATE_BUCKET:{get:async(key)=>key==='crm/obj-1'?{arrayBuffer:async()=>bytes.buffer}:null}});

test('Inbox can send an uploaded image with a caption; it is recorded as media linked to its attachment',async()=>{
  const bytes=new Uint8Array([0xff,0xd8,0xff,0xe0,9,9]);
  const c=crm({kirimi:accept,attachment:{id:ATT,object_key:'crm/obj-1',filename:'mockup.jpg',mime_type:'image/jpeg'}});
  const res=await c.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Ini mockupnya',attachment_id:ATT}),bucketEnv(bytes),'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(res.status,201);
  assert.equal(c.sent.length,1);
  assert.equal(c.sent[0].message,'Ini mockupnya');
  assert.equal(c.sent[0].file.mime,'image/jpeg');
  assert.equal(c.sent[0].file.filename,'mockup.jpg');
  assert.deepEqual([...c.sent[0].file.bytes],[...bytes]);
  const ins=c.calls.find(x=>x.path==='/crm_messages'&&x.method==='POST').body;
  assert.equal(ins.kind,'media');
  assert.deepEqual(ins.provider_payload,{provider:'kirimi_qr',sent_by:USER_ID,attachment_id:ATT,media_type:'image'});
  assert.equal(res.body.attachment_id,ATT);
  assert.equal(res.body.media_type,'image');
  // Tanpa caption juga boleh.
  const bare=crm({kirimi:accept,attachment:{id:ATT,object_key:'crm/obj-1',filename:'harga.pdf',mime_type:'application/pdf'}});
  const r2=await bare.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'',attachment_id:ATT}),bucketEnv(bytes),'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r2.status,201);
  assert.equal(r2.body.media_type,'document');
  assert.equal(bare.calls.find(x=>x.path==='/crm_messages').body.body,null);
});

test('images and PDFs go as files; other types go as a download link; other conversations\' attachments never',async()=>{
  const bytes=new Uint8Array([1,2,3]);
  const text=crm({kirimi:accept,attachment:{id:ATT,object_key:'crm/obj-1',filename:'catatan.txt',mime_type:'text/plain',byte_size:3}});
  const r1=await text.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x',attachment_id:ATT}),{...bucketEnv(bytes),APP_SECRET:'s'},'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r1.status,201);
  assert.equal(text.sent[0].file,undefined,'no file upload to Kirimi — only text with the link');
  assert.match(text.sent[0].message,new RegExp(`^x\\n\\n📎 catatan\\.txt \\(1 KB\\)\\nUnduh: https://api\\.lacosindonesia\\.com/crm/file/${ATT}\\?exp=\\d+&sig=[0-9a-f]{64}\\nLink berlaku 7 hari\\.$`));
  const noSecret=crm({kirimi:accept,attachment:{id:ATT,object_key:'crm/obj-1',filename:'catatan.txt',mime_type:'text/plain',byte_size:3}});
  assert.equal((await noSecret.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x',attachment_id:ATT}),bucketEnv(bytes),'',crmUser(['crm:view','crm:inbox_manage']))).status,503);
  const other=crm({kirimi:accept,attachment:null});
  const r2=await other.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x',attachment_id:ATT}),bucketEnv(bytes),'',crmUser(['crm:view','crm:inbox_manage']));
  assert.equal(r2.status,404);
  const bad=crm({kirimi:accept});
  assert.equal((await bad.handler(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x',attachment_id:'bukan-uuid'}),bucketEnv(bytes),'',crmUser(['crm:view','crm:inbox_manage']))).status,422);
  assert.equal(noSecret.sent.length+other.sent.length+bad.sent.length,0);
});

test('Kirimi file send is multipart with the file, caption and clientMsgId',async()=>{
  let seen;
  await sendKirimiMessage(config,'628222222222','Caption',{clientMsgId:'55555555-5555-4555-8555-555555555555',
    file:{bytes:new Uint8Array([37,80,68,70]),mime:'application/pdf',filename:'harga.pdf'},
    fetchImpl:async(url,init)=>{ seen={url,form:init.body}; return new Response(JSON.stringify({success:true,data:{message_id:'f1'}}),{status:200}); }});
  assert.equal(seen.url,'https://api.kirimi.id/v1/send-message-file');
  assert.ok(seen.form instanceof FormData);
  assert.equal(seen.form.get('receiver'),'628222222222');
  assert.equal(seen.form.get('message'),'Caption');
  assert.equal(seen.form.get('fileName'),'harga.pdf');
  assert.equal(seen.form.get('clientMsgId'),'55555555-5555-4555-8555-555555555555');
  const file=seen.form.get('file');
  assert.equal(file.type,'application/pdf');
  assert.equal(file.size,4);
  await assert.rejects(sendKirimiMessage(config,'628222222222','',{file:{bytes:new Uint8Array([1]),mime:'text/plain',filename:'a.txt'},fetchImpl:async()=>{ throw new Error('must not call'); }}),/tidak bisa dikirim/);
});
