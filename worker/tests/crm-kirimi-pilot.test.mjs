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
