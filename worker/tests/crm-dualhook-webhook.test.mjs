import test from 'node:test';
import assert from 'node:assert/strict';
import { handleCrmDualhookWebhook } from '../modules/crm/dualhook-webhook.js';

const pathToken = 'callback-path-token-long-enough-for-tests';
const verifyToken = 'verification-token-long-enough';
const base = `https://api.lacosindonesia.com/crm/webhook/${pathToken}`;
const saved = new Map();
const env = {
  CRM_WEBHOOK_PATH_TOKEN: pathToken,
  CRM_WEBHOOK_VERIFY_TOKEN: verifyToken,
  CRM_PRIVATE_BUCKET: {
    put: async (key, body, options) => { saved.set(key, { body, options }); },
  },
};
const envelope = (waba='123456789012345', phone='987654321098765') => ({
  object: 'whatsapp_business_account',
  entry: [{ id:waba, changes:[{ field:'history', value:{ messaging_product:'whatsapp', metadata:{phone_number_id:phone}, history:[] } }] }],
});
const post = (body, url=base) => new Request(url, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

test('Meta GET verification returns raw challenge only for both secrets',async()=>{
  const query=`?hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=1903260781`;
  const good=await handleCrmDualhookWebhook(new Request(base+query),env);
  assert.equal(good.status,200);
  assert.equal(await good.text(),'1903260781');
  const wrongToken=await handleCrmDualhookWebhook(new Request(base+query.replace(verifyToken,'wrong')),env);
  assert.equal(wrongToken.status,403);
  const wrongPath=await handleCrmDualhookWebhook(new Request(base.replace(pathToken,'wrong')+query),env);
  assert.equal(wrongPath.status,404);
});

test('valid Meta webhook is durably quarantined before 200 and retry is idempotent',async()=>{
  saved.clear();
  const strict={...env,CRM_WABA_ID:'123456789012345',CRM_PHONE_NUMBER_ID:'987654321098765'};
  const first=await handleCrmDualhookWebhook(post(envelope()),strict);
  assert.equal(first.status,200);
  assert.equal(saved.size,1);
  const key=[...saved.keys()][0];
  assert.match(key,/^crm-webhooks\/quarantine\/[0-9a-f]{64}\.json$/);
  assert.equal(JSON.parse(new TextDecoder().decode(saved.get(key).body)).entry[0].changes[0].field,'history');
  assert.equal((await handleCrmDualhookWebhook(post(envelope()),strict)).status,200);
  assert.equal(saved.size,1);
});

test('unknown WABA or phone ID is never ingested, but kept aside instead of being lost',async()=>{
  saved.clear();
  const strict={...env,CRM_WABA_ID:'123456789012345',CRM_PHONE_NUMBER_ID:'987654321098765'};
  assert.equal((await handleCrmDualhookWebhook(post(envelope('999999999999999')),strict)).status,200);
  assert.equal((await handleCrmDualhookWebhook(post(envelope(undefined,'999999999999999')),strict)).status,200);
  assert.equal(saved.size,2);
  assert.ok([...saved.keys()].every(k=>/^crm-webhooks\/meta\/pending\/invalid\/[0-9a-f]{64}\.json$/.test(k)),'never in the quarantine that feeds the Inbox');
  // Bukan envelope Meta sama sekali tetap ditolak.
  assert.equal((await handleCrmDualhookWebhook(post({object:'page',entry:[]}),strict)).status,403);
});

test('storage failure is retryable and no customer payload is acknowledged',async()=>{
  const broken={...env,CRM_PRIVATE_BUCKET:{put:async()=>{throw Error('offline');}}};
  const response=await handleCrmDualhookWebhook(post(envelope()),broken);
  assert.equal(response.status,503);
});

test('synthetic ping is accepted but never stored as a conversation',async()=>{
  saved.clear();
  const ping=new Request(base,{method:'POST',headers:{'Content-Type':'application/json','X-Dualhook-Event':'test_ping'},body:JSON.stringify({event:'dualhook.test_ping',source:'dualhook.com'})});
  assert.equal((await handleCrmDualhookWebhook(ping,env)).status,200);
  assert.equal(saved.size,0);
});
