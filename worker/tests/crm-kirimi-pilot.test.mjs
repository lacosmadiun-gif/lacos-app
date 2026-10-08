import test from 'node:test';
import assert from 'node:assert/strict';
import { kirimiPilotReady, sendKirimiPilotMessage } from '../modules/crm-kirimi-pilot.js';
import { handleCrmKirimiWebhook } from '../modules/crm-kirimi-webhook.js';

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

test('pilot sends only to configured recipient, checks response body, never retries',async()=>{
  let calls=0;
  const sent=await sendKirimiPilotMessage(config,'Halo uji',async(url,options)=>{
    calls++;
    assert.equal(url,'https://api.kirimi.id/v1/send-message');
    assert.deepEqual(JSON.parse(options.body),{
      user_code:'test-user',secret:'test-secret',device_id:'D-TEST',receiver:'628222222222',message:'Halo uji',
    });
    return new Response(JSON.stringify({success:true,data:{message_id:'msg-1',status:'sent'}}),{status:200});
  });
  assert.deepEqual(sent,{provider_message_id:'msg-1',status:'sent'});
  assert.equal(calls,1);
  await assert.rejects(sendKirimiPilotMessage(config,'Halo',async()=>{
    calls++;
    return new Response(JSON.stringify({success:false}),{status:200});
  }),/menolak/);
  assert.equal(calls,2);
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
