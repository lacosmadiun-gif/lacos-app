// Kanal resmi: nomor kantor sebagai WABA Coexistence lewat Kirimi. Data sintetis;
// bentuk event = "Contoh Payload" dashboard Kirimi (WABA → Webhook).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wabaReady, sendWabaReply, wabaMessageId, signedMediaUrl, mediaLinkValid, handleCrmMediaLink, replyRoute,
  MEDIA_LINK_SECONDS } from '../modules/crm/kirimi-waba.js';
import { handleCrmShortFile, createFileLink, fileCode, FILE_CODE, FILE_LINK_DAYS } from '../modules/crm/file-links.js';
import { handleCrmKirimiWabaWebhook, KIRIMI_SAMPLE_WAMID, wabaAccountEvent } from '../modules/crm/kirimi-waba-webhook.js';
import { KirimiSendError } from '../modules/crm/kirimi-pilot.js';
import { createCrmHandler } from '../modules/crm/handler.js';

const OFFICE='628333333333';
const env={
  CRM_KIRIMI_WABA_ENABLED:'true', CRM_KIRIMI_USER_CODE:'test-user', CRM_KIRIMI_SECRET:'test-secret',
  CRM_KIRIMI_WABA_ID:'2600000000000001', CRM_KIRIMI_WABA_PHONE_ID:'2600000000000002',
  CRM_WHATSAPP_PRODUCTION_NUMBER:OFFICE, APP_SECRET:'app-secret-for-tests',
};
const WAMID='wamid.HBgMNjI4NTU1NTU1NTU1NRUCABIYFjNFQjBBQkNERUYxMjM0NTY3ODkwAA==';
const WAMID2='wamid.HBgMNjI4NTU1NTU1NTU1NRUCABIYFjNFQjBGRkZGRkZGRkZGRkZGRkZGAA==';
const CUSTOMER='628555555555';

test('WABA channel is off until flag, credentials, Meta ids, office number and APP_SECRET are all set',()=>{
  assert.equal(wabaReady(env),true);
  for (const key of Object.keys(env)) assert.equal(wabaReady({...env,[key]:''}),false,key);
  assert.equal(wabaReady({...env,CRM_KIRIMI_WABA_ENABLED:'1'}),false);
  assert.equal(wabaReady({...env,CRM_KIRIMI_WABA_ID:'D-JAG2A'}),false);
  assert.equal(wabaReady({...env,CRM_WHATSAPP_PRODUCTION_NUMBER:'0818033'}),false);
});

test('WABA reply posts text to /v1/waba/messages/reply with waba_id and reads the wamid back',async()=>{
  const calls=[];
  const res=await sendWabaReply(env,CUSTOMER,{text:'  Halo kak  '},{fetchImpl:async(url,options)=>{
    calls.push({url,body:JSON.parse(options.body)});
    return new Response(JSON.stringify({success:true,data:{message_id:WAMID,status:'sent'}}),{status:200});
  }});
  assert.deepEqual(calls,[{url:'https://api.kirimi.id/v1/waba/messages/reply',body:{user_code:'test-user',secret:'test-secret',
    waba_id:'2600000000000001',to:CUSTOMER,message:{type:'text',text:'Halo kak'}}}]);
  assert.equal(res.wamid,WAMID);
  assert.deepEqual(res.data_keys,['message_id','status']);
  // Jawaban tanpa wamid: tidak ditebak (webhook message.sent yang menempelkannya).
  assert.equal(wabaMessageId({message_id:'msg_123456'}),null);
  assert.equal(wabaMessageId({messages:[{id:WAMID2}]}),WAMID2);
});

test('WABA reply sends media as a link, never to the office number, within Cloud API limits',async()=>{
  const bodies=[];
  const fetchImpl=async(_url,options)=>{ bodies.push(JSON.parse(options.body).message); return new Response(JSON.stringify({success:true,data:{}}),{status:200}); };
  await sendWabaReply(env,CUSTOMER,{text:'Desainnya',media:{url:'https://api.example/crm/media/x?exp=1&sig=2',type:'image',filename:'a.png'}},{fetchImpl});
  await sendWabaReply(env,CUSTOMER,{media:{url:'https://api.example/crm/media/y?exp=1&sig=2',type:'document',filename:'SPH.pdf'}},{fetchImpl});
  assert.deepEqual(bodies,[{type:'image',media_url:'https://api.example/crm/media/x?exp=1&sig=2',caption:'Desainnya'},
    {type:'document',media_url:'https://api.example/crm/media/y?exp=1&sig=2',filename:'SPH.pdf'}]);
  const never=async()=>{ throw new Error('must not call Kirimi'); };
  await assert.rejects(sendWabaReply(env,OFFICE,{text:'Halo'},{fetchImpl:never}),/tidak valid/);
  await assert.rejects(sendWabaReply(env,'0812',{text:'Halo'},{fetchImpl:never}),/tidak valid/);
  await assert.rejects(sendWabaReply(env,CUSTOMER,{text:'x'.repeat(4097)},{fetchImpl:never}),/1–4096/);
  await assert.rejects(sendWabaReply(env,CUSTOMER,{text:'x'.repeat(1025),media:{url:'https://a/b',type:'image'}},{fetchImpl:never}),/1024/);
  await assert.rejects(sendWabaReply(env,CUSTOMER,{media:{url:'http://a/b',type:'image'}},{fetchImpl:never}),/Lampiran/);
  await assert.rejects(sendWabaReply({...env,CRM_KIRIMI_WABA_ENABLED:'false'},CUSTOMER,{text:'Halo'},{fetchImpl:never}),/belum siap/);
});

test('WABA failures say whether the message may already be out, with Kirimi\'s reason',async()=>{
  const outcome=async(fetchImpl)=>{ try { await sendWabaReply(env,CUSTOMER,{text:'Halo'},{fetchImpl}); return 'sent'; }
    catch(e) { assert.ok(e instanceof KirimiSendError); return `${e.uncertain?'uncertain':'rejected'}|${e.reason}`; } };
  assert.equal(await outcome(async()=>new Response(JSON.stringify({success:false,message:'Outside 24h window'}),{status:400})),'rejected|Outside 24h window · HTTP 400');
  assert.equal(await outcome(async()=>new Response(JSON.stringify({success:false,message:'Invalid secret key'}),{status:401})),'rejected|Invalid secret key · HTTP 401');
  assert.equal(await outcome(async()=>new Response('Bad gateway',{status:502})),'uncertain|HTTP 502');
  assert.equal(await outcome(async()=>new Response('<html>',{status:200})),'uncertain|HTTP 200');
  assert.equal(await outcome(async()=>{ throw new TypeError('down'); }),'uncertain|jaringan ke Kirimi gagal');
});

// ── Link media bertanda tangan ──
const ATT='77777777-7777-4777-8777-777777777777';
test('media links expire after an hour and are bound to one attachment',async()=>{
  const now=Date.parse('2026-10-12T10:00:00Z');
  const link=new URL(await signedMediaUrl(env,'https://api.lacosindonesia.com',ATT,now));
  assert.equal(link.pathname,`/crm/media/${ATT}`);
  const exp=link.searchParams.get('exp'), sig=link.searchParams.get('sig');
  assert.equal(Number(exp),now/1000+MEDIA_LINK_SECONDS);
  assert.equal(await mediaLinkValid(env,ATT,exp,sig,now+59*60e3),true);
  assert.equal(await mediaLinkValid(env,ATT,exp,sig,now+61*60e3),false);                        // kedaluwarsa
  assert.equal(await mediaLinkValid(env,'88888888-8888-4888-8888-888888888888',exp,sig,now),false); // lampiran lain
  assert.equal(await mediaLinkValid(env,ATT,String(Number(exp)+1),sig,now),false);              // exp diubah
  assert.equal(await mediaLinkValid({...env,APP_SECRET:'other'},ATT,exp,sig,now),false);
  assert.equal(await mediaLinkValid(env,ATT,exp,'0'.repeat(64),now),false);
});

test('the public media route serves only signed, sendable attachments and says nothing else',async()=>{
  const now=Date.now();
  const objects={ 'crm/c/png':{ body:'PNG', size:3 } };
  const rows={ [ATT]:{object_key:'crm/c/png',filename:'logo final.png',mime_type:'image/png'},
    '99999999-9999-4999-8999-999999999999':{object_key:'crm/c/webp',filename:'x.webp',mime_type:'image/webp'} };
  const e={...env,CRM_PRIVATE_BUCKET:{get:async(key)=>objects[key]||null}};
  const sbFetch=async(_env,path)=>{ const id=path.match(/id=eq\.([0-9a-f-]+)/)[1]; return {ok:true,data:rows[id]?[rows[id]]:[]}; };
  const get=async(id,{tamper=false,method='GET'}={})=>{ let u=await signedMediaUrl(e,'https://api.lacosindonesia.com',id,now); if(tamper) u=u.replace(/sig=(.)/,(_m,c)=>`sig=${c==='f'?'0':'f'}`);   // selalu beda dari aslinya (dulu 1/16 tetap sama)
    return handleCrmMediaLink(new Request(u,{method}),e,sbFetch,now); };
  const ok=await get(ATT);
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('Content-Type'),'image/png');
  assert.match(ok.headers.get('Content-Disposition'),/^inline; filename="logo final.png"/);
  assert.equal(ok.headers.get('Cache-Control'),'private, no-store');
  assert.equal(await ok.text(),'PNG');
  assert.equal((await get(ATT,{tamper:true})).status,404);
  assert.equal((await get('99999999-9999-4999-8999-999999999999')).status,404);  // WebP tidak dikirim lewat WABA
  assert.equal((await get('12345678-1234-4234-8234-123456789012')).status,404);
  assert.equal((await handleCrmMediaLink(new Request(`https://api.lacosindonesia.com/crm/media/${ATT}`),e,sbFetch,now)).status,404);
  assert.equal((await get(ATT,{method:'POST'})).status,405);
});

test('reply route: test numbers stay on QR unless they wrote to the office number; WABA follows the 24h window',()=>{
  const now=Date.parse('2026-10-12T10:00:00Z'), at=(h)=>new Date(now-h*3600e3).toISOString();
  assert.deepEqual(replyRoute({wabaOn:false,qrTest:false}),{via:null,open:false,until:null,reason:'Kanal WhatsApp belum terhubung'});
  assert.equal(replyRoute({wabaOn:false,qrTest:true}).via,'kirimi_qr');
  assert.equal(replyRoute({wabaOn:true,qrTest:true,latestInbound:{created_at:at(1),provider:null}}).via,'kirimi_qr');
  assert.equal(replyRoute({wabaOn:true,qrTest:true}).via,'kirimi_qr');                              // chat dibuka pesan uji
  const viaWaba={created_at:at(2),provider:'kirimi_waba'};
  assert.deepEqual(replyRoute({wabaOn:true,qrTest:true,latestInbound:viaWaba,latestWaba:viaWaba,nowMs:now}),
    {via:'kirimi_waba',open:true,until:new Date(now+22*3600e3).toISOString(),reason:null});
  const old={created_at:at(25),provider:'kirimi_waba'};
  const closed=replyRoute({wabaOn:true,qrTest:false,latestInbound:old,latestWaba:old,nowMs:now});
  assert.equal(closed.open,false);
  assert.match(closed.reason,/lewat 24 jam/);
  const never=replyRoute({wabaOn:true,qrTest:false,latestInbound:{created_at:at(1),provider:null},latestWaba:null,nowMs:now});
  assert.equal(never.via,'kirimi_waba');
  assert.equal(never.open,false);
  assert.match(never.reason,/belum pernah menulis/);
});

// ── Webhook ──
const TOKEN='kirimi-waba-test-webhook-token-long-enough-1';
const hookEnv=(extra={})=>({...env,CRM_KIRIMI_WABA_WEBHOOK_PATH_TOKEN:TOKEN,CRM_PRIVATE_BUCKET:{put:async()=>{}},...extra});
const hook=(payload,token=TOKEN)=>new Request(`https://api.lacosindonesia.com/crm/kirimi-waba-webhook/${token}`,
  {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
const CONV='44444444-4444-4444-8444-444444444444';
const inbound=(extra={})=>({event:'message',deviceId:env.CRM_KIRIMI_WABA_PHONE_ID,msgId:WAMID,from:CUSTOMER,name:'Bu Rina',
  message:'Halo, mau tanya neon box',isFromGroup:false,isFromMe:false,messageType:'text',mediaUrl:'',datetime_wib:'2026-10-12 10:00:00',...extra});

function inboxDb() {
  const inserted=[], patches=[], audits=[], attachments=[];
  const sbFetch=async(_env,path,options={})=>{
    if (path.startsWith('/crm_conversations?on_conflict=')) return {ok:true,data:[]};
    if (path.startsWith('/crm_conversations?phone_norm=')) return {ok:true,data:[{id:CONV}]};
    if (path.startsWith('/crm_messages?on_conflict=')) { inserted.push(JSON.parse(options.body)); return {ok:true,data:[{id:'m9',created_at:'2026-10-12T03:00:00Z'}]}; }
    if (path.startsWith('/crm_messages?conversation_id=')) return {ok:true,data:[{created_at:'2026-10-12T03:00:00Z'}]};
    if (path.startsWith('/crm_conversations?id=') || path==='/crm_messages?id=eq.m9') { patches.push({path,body:JSON.parse(options.body)}); return {ok:true,data:[{id:CONV}]}; }
    if (path==='/crm_audit') { audits.push(JSON.parse(options.body)); return {ok:true,data:[{}]}; }
    if (path==='/crm_attachments') { attachments.push(JSON.parse(options.body)); return {ok:true,data:[{id:'a1'}]}; }
    return {ok:true,data:[]}; // onInbound: kebijakan, pengguna, notifikasi
  };
  return {sbFetch,inserted,patches,audits,attachments};
}

test('WABA webhook is closed until the channel is ready, and hides behind its path token',async()=>{
  const db=inboxDb();
  assert.equal((await handleCrmKirimiWabaWebhook(hook(inbound()),{...hookEnv(),CRM_KIRIMI_WABA_ENABLED:'false'},db.sbFetch)).status,503);
  assert.equal((await handleCrmKirimiWabaWebhook(hook(inbound()),{...hookEnv(),CRM_KIRIMI_WABA_WEBHOOK_PATH_TOKEN:'short'},db.sbFetch)).status,503);
  assert.equal((await handleCrmKirimiWabaWebhook(hook(inbound(),`${TOKEN}x`),hookEnv(),db.sbFetch)).status,404);
  assert.equal(db.inserted.length,0);
});

test('a customer text to the office number enters Inbox once, keyed by wamid, with the WhatsApp name',async()=>{
  const db=inboxDb(), waits=[];
  const res=await handleCrmKirimiWabaWebhook(hook(inbound()),hookEnv(),db.sbFetch,{waitUntil:(p)=>waits.push(p)});
  assert.equal(res.status,200);
  await Promise.all(waits);
  assert.deepEqual(db.inserted,[{conversation_id:CONV,provider_message_id:`kirimi-waba:${WAMID}`,direction:'inbound',kind:'text',
    body:'Halo, mau tanya neon box',status:'received',provider_payload:{provider:'kirimi_waba'}}]);
  assert.deepEqual(db.patches.find(p=>p.body.wa_name).body,{wa_name:'Bu Rina'});
});

test('the dashboard Test sample is acknowledged but never becomes a chat',async()=>{
  const db=inboxDb(), waits=[];
  const res=await handleCrmKirimiWabaWebhook(hook(inbound({msgId:KIRIMI_SAMPLE_WAMID,from:'6281234567890',name:'Budi (Test)'})),hookEnv(),db.sbFetch,{waitUntil:(p)=>waits.push(p)});
  assert.equal(res.status,200);
  assert.match(await res.text(),/contoh Kirimi/);
  await Promise.all(waits);
  assert.equal(db.inserted.length,0);
  assert.deepEqual(db.audits.map(a=>a.action),['kirimi_waba_webhook_test']);
});

test('wrong phone id, group, the office number itself and a bad wamid never enter Inbox',async()=>{
  for (const extra of [{deviceId:'D-JAG2A'},{isFromGroup:true},{from:OFFICE},{msgId:'3EB0ABCDEF0123456789'},{from:'0818'}]) {
    const db=inboxDb();
    const res=await handleCrmKirimiWabaWebhook(hook(inbound(extra)),hookEnv(),db.sbFetch);
    assert.equal(res.status,200,JSON.stringify(extra));
    assert.equal(db.inserted.length,0,JSON.stringify(extra));
  }
});

test('a message typed on the office phone is archived and logs only its shape',async()=>{
  const db=inboxDb(), waits=[], puts=[];
  const e=hookEnv({CRM_PRIVATE_BUCKET:{put:async(key)=>puts.push(key)}});
  const res=await handleCrmKirimiWabaWebhook(hook(inbound({isFromMe:true,from:OFFICE,to:CUSTOMER,message:'Harga 2 juta ya kak',name:'Lacos'})),e,db.sbFetch,{waitUntil:(p)=>waits.push(p)});
  assert.equal(res.status,200);
  await Promise.all(waits);
  assert.equal(db.inserted.length,0);
  assert.equal(puts.length,1);
  assert.ok(puts[0].startsWith('crm-webhooks/kirimi-waba/lain/'));
  assert.equal(db.audits[0].action,'kirimi_waba_event_shape');
  assert.deepEqual(db.audits[0].details.numbers,{deviceId:'phone_number_id',from:'kantor',to:'lain'});
  const text=JSON.stringify(db.audits[0]);
  assert.ok(!text.includes('Harga') && !text.includes(CUSTOMER) && !text.includes(OFFICE) && !text.includes('Lacos'));
});

test('customer images become media with the file saved privately; unknown documents download as plain files',async()=>{
  const db=inboxDb(), waits=[];
  const fetchImpl=async()=>new Response(new Uint8Array([0x89,0x50,0x4e,0x47,1,2,3]),{status:200,headers:{'Content-Type':'image/png'}});
  await handleCrmKirimiWabaWebhook(hook(inbound({messageType:'image',message:'Contoh logo',mediaUrl:'https://files.kirimi.id/a.png'})),hookEnv(),db.sbFetch,{waitUntil:(p)=>waits.push(p)},{fetchImpl});
  await Promise.all(waits);
  assert.deepEqual(db.inserted[0].provider_payload,{provider:'kirimi_waba',media_type:'image'});
  assert.equal(db.inserted[0].kind,'media');
  assert.equal(db.inserted[0].body,'Contoh logo');
  assert.equal(db.attachments[0].mime_type,'image/png');
  assert.deepEqual(db.patches.find(p=>p.path==='/crm_messages?id=eq.m9').body,{provider_payload:{provider:'kirimi_waba',media_type:'image',attachment_id:'a1'}});
  const doc=inboxDb(), w2=[];
  await handleCrmKirimiWabaWebhook(hook(inbound({messageType:'document',message:'',fileName:'desain.cdr',mediaUrl:'https://files.kirimi.id/b'})),hookEnv(),doc.sbFetch,{waitUntil:(p)=>w2.push(p)},
    {fetchImpl:async()=>new Response('CDRXvrsn',{status:200,headers:{'Content-Type':'application/x-coreldraw'}})});
  await Promise.all(w2);
  assert.equal(doc.inserted[0].body,null);
  assert.equal(doc.attachments[0].mime_type,'application/octet-stream');
  assert.equal(doc.attachments[0].filename,'desain.cdr');
});

test('locations, contact cards and button replies are never dropped: they show as a marker',async()=>{
  const db=inboxDb();
  await handleCrmKirimiWabaWebhook(hook(inbound({messageType:'location',message:''})),hookEnv(),db.sbFetch);
  await handleCrmKirimiWabaWebhook(hook(inbound({msgId:WAMID2,messageType:'interactive',message:'Ya, lanjut'})),hookEnv(),db.sbFetch);
  assert.deepEqual(db.inserted.map(r=>[r.kind,r.body,r.provider_payload]),[
    ['text','[Lokasi — buka WhatsApp di HP untuk melihat]',{provider:'kirimi_waba',wa_type:'location'}],
    ['text','[Jawaban tombol] Ya, lanjut',{provider:'kirimi_waba',wa_type:'interactive'}]]);
});

test('a database outage on an incoming message answers 503 and keeps a private copy',async()=>{
  const puts=[];
  const res=await handleCrmKirimiWabaWebhook(hook(inbound()),hookEnv({CRM_PRIVATE_BUCKET:{put:async(key)=>puts.push(key)}}),async()=>({ok:false,data:{message:'down'}}));
  assert.equal(res.status,503);
  assert.equal(puts.length,1);
  assert.ok(puts[0].startsWith('crm-webhooks/kirimi-waba/gagal/'));
});

// ── Status pesan keluar ──
function statusDb(rows) {
  const calls=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET', p=decodeURIComponent(path);
    calls.push({path:p,method});
    if (method==='GET' && p.startsWith('/crm_conversations?phone_norm=eq.')) return {ok:true,data:p.includes(CUSTOMER)?[{id:CONV}]:[]};
    if (method==='GET' && p.startsWith('/crm_messages?direction=eq.outbound&provider_payload->>provider=eq.kirimi_waba')) {
      const byId=p.match(/provider_message_id=eq\.([^&]+)/);
      if (byId) return {ok:true,data:rows.filter(r=>r.provider_message_id===byId[1]).slice(0,1)};
      const statuses=p.match(/status=in\.\(([^)]+)\)/)[1].split(','), noId=p.includes('provider_message_id=is.null');
      const list=rows.filter(r=>statuses.includes(r.status) && (!noId || !r.provider_message_id))
        .sort((a,b)=>p.includes('order=created_at.desc')?b.created_at.localeCompare(a.created_at):a.created_at.localeCompare(b.created_at));
      return {ok:true,data:list.slice(0,1)};
    }
    if (method==='PATCH' && p.startsWith('/crm_messages?id=eq.')) {
      const row=rows.find(r=>p.startsWith(`/crm_messages?id=eq.${r.id}&`));
      const st=p.match(/status=in\.\(([^)]+)\)/), allowed=st?st[1].split(','):null;
      if (!row || (allowed && !allowed.includes(row.status)) || (p.includes('provider_message_id=is.null') && row.provider_message_id)) return {ok:true,data:[]};
      Object.assign(row,JSON.parse(options.body)); return {ok:true,data:[row]};
    }
    throw new Error(`Unexpected DB call ${method} ${p}`);
  };
  return {sbFetch,calls};
}
const recent=(min)=>new Date(Date.now()-min*60e3).toISOString();
const status=(event,extra)=>hook({event,deviceId:env.CRM_KIRIMI_WABA_PHONE_ID,timestamp:1745208000,datetime_wib:'2026-10-12 10:00:00',...extra});

test('message.sent attaches the wamid to the CRM message that lacked one, so later acks match',async()=>{
  const older={id:'m1',status:'sent',provider_message_id:null,provider_payload:{provider:'kirimi_waba'},created_at:recent(3)};
  const newer={id:'m2',status:'queued',provider_message_id:null,provider_payload:{provider:'kirimi_waba'},created_at:recent(1)};
  const {sbFetch}=statusDb([older,newer]);
  assert.equal((await handleCrmKirimiWabaWebhook(status('message.sent',{msgId:WAMID,to:CUSTOMER,message:'Message sent successfully'}),hookEnv(),sbFetch)).status,200);
  assert.equal(older.provider_message_id,`kirimi-waba:${WAMID}`);   // terlama dulu
  assert.equal(older.status,'sent');
  assert.equal(newer.provider_message_id,null);
  await handleCrmKirimiWabaWebhook(status('message.sent',{msgId:WAMID2,to:CUSTOMER}),hookEnv(),sbFetch);
  assert.equal(newer.provider_message_id,`kirimi-waba:${WAMID2}`);
  assert.equal(newer.status,'sent');
  for (const [s,expect] of [['delivered','delivered'],['read','read'],['delivered','read']]) {
    await handleCrmKirimiWabaWebhook(status('message.ack',{msgId:WAMID,from:OFFICE,to:CUSTOMER,status:s}),hookEnv(),sbFetch);
    assert.equal(older.status,expect);
  }
});

test('message.failed without a msgId fails the newest pending message to that number, with Meta\'s code',async()=>{
  const read={id:'m1',status:'read',provider_message_id:`kirimi-waba:${WAMID}`,provider_payload:{provider:'kirimi_waba'},created_at:recent(5)};
  const earlier={id:'m0',status:'sent',provider_message_id:null,provider_payload:{provider:'kirimi_waba'},created_at:recent(20)};
  const sent={id:'m2',status:'sent',provider_message_id:`kirimi-waba:${WAMID2}`,provider_payload:{provider:'kirimi_waba',sent_by:'u1'},created_at:recent(1)};
  const {sbFetch}=statusDb([earlier,read,sent]);
  const res=await handleCrmKirimiWabaWebhook(status('message.failed',{to:CUSTOMER,errorCode:'131047',error:'Re-engagement message',message:'Message failed: Re-engagement message'}),hookEnv(),sbFetch);
  assert.equal(res.status,200);
  assert.equal(sent.status,'failed');
  assert.deepEqual(sent.provider_payload,{provider:'kirimi_waba',sent_by:'u1',error:'Re-engagement message',error_code:'131047'});
  assert.equal(read.status,'read');
  assert.equal(earlier.status,'sent');   // hanya yang terbaru
  // Nomor tanpa chat di CRM: tidak ada yang berubah.
  const other=statusDb([]);
  assert.equal((await handleCrmKirimiWabaWebhook(status('message.failed',{to:'628999999999',errorCode:'131026'}),hookEnv(),other.sbFetch)).status,200);
  assert.ok(other.calls.every(c=>c.method==='GET'));
});

// ── Event akun ──
test('account bans and alerts reach admins once; healthy updates are only audited',async()=>{
  const audits=[], notes=[], pushes=[];
  const sbFetch=async(_env,path,options={})=>{
    if (path==='/crm_audit') { audits.push(JSON.parse(options.body)); return {ok:true,data:[{}]}; }
    if (path.startsWith('/notifications?type=eq.crm_channel')) return {ok:true,data:notes.length?[{id:'n'}]:[]};
    if (path.startsWith('/app_users?active=eq.true')) return {ok:true,data:[{id:'admin-1',roles:{permissions:['all']}},{id:'cs-1',roles:{permissions:['crm:view','crm:inbox_manage']}}]};
    if (path==='/notifications') { notes.push(...JSON.parse(options.body)); return {ok:true,data:[{}]}; }
    if (path.startsWith('/push_subscriptions')) return {ok:true,data:[{id:'s1',user_id:'admin-1'}]};
    throw new Error(`Unexpected DB call ${path}`);
  };
  const banned={event:'account.banned',wabaAccountId:'e701f44d-efa9-4e2c-af57-aeb7fbfa0a79',wabaId:env.CRM_KIRIMI_WABA_ID,banState:'DISABLE',restrictionType:null,
    appealUrl:`https://business.facebook.com/wa/manage/account-quality/?waba_id=${env.CRM_KIRIMI_WABA_ID}`,datetime_wib:'2026-10-12 10:00:00'};
  for (let i=0;i<2;i++) {
    const waits=[];
    const res=await handleCrmKirimiWabaWebhook(hook(banned),hookEnv(),sbFetch,{waitUntil:(p)=>waits.push(p)},{push:async(subs,msg)=>pushes.push({subs,msg})});
    assert.equal(res.status,200);
    await Promise.all(waits);
  }
  assert.equal(audits.length,2);
  assert.equal(audits[0].action,'waba_account_event');
  assert.equal(audits[0].details.banState,'DISABLE');
  assert.deepEqual(notes.map(n=>[n.user_id,n.type,n.ref_id]),[['admin-1','crm_channel','account.banned@2026-10-12 10:00:00']]);
  assert.equal(pushes.length,1);
  assert.match(pushes[0].msg.title,/dibatasi Meta/);
  const green=wabaAccountEvent({event:'phone_number.quality_update',wabaId:env.CRM_KIRIMI_WABA_ID,qualityRating:'GREEN',messagingLimitTier:'TIER_1K'},env);
  assert.equal(green.alert,null);
  assert.match(wabaAccountEvent({event:'phone_number.quality_update',wabaId:env.CRM_KIRIMI_WABA_ID,qualityRating:'YELLOW'},env).alert.title,/YELLOW/);
  assert.equal(wabaAccountEvent({...banned,wabaId:'999'},env),null);
});

// ── Inbox → WABA (rute Worker) ──
const USER_ID='11111111-1111-4111-8111-111111111111';
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
const crmUser=(permissions)=>({userId:USER_ID,role:'cs',permissions,nama:'CS'});
const crmRequest=(path,method='GET',body)=>new Request(`https://api.lacosindonesia.com${path}`,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
// lastIn: pesan masuk terakhir { created_at, provider }.
function crm({permissions=['crm:view','crm:inbox_manage'],phone=CUSTOMER,lastIn={created_at:recent(60),provider:'kirimi_waba'},waba,kirimi=null,attachment=null,objects={},linkStatus=201}={}) {
  const calls=[], sent=[], links=[]; let msg=null;
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET', p=decodeURIComponent(path);
    if (method!=='GET') calls.push({path:p,method,body:options.body?JSON.parse(options.body):null});
    if (method==='GET') calls.push({path:p,method});
    if (p==='/crm_messages'&&method==='POST') { msg={id:'m1',...JSON.parse(options.body),created_at:'2026-10-12T03:00:00Z'}; return {ok:true,data:[msg]}; }
    if (p==='/crm_messages?id=eq.m1&status=eq.queued') {
      if (!msg || msg.status!=='queued') return {ok:true,data:[]};
      if (method==='DELETE') { msg=null; return {ok:true,data:[]}; }
      Object.assign(msg,JSON.parse(options.body)); return {ok:true,data:[{...msg}]};
    }
    if (p.startsWith('/crm_messages?id=eq.m1&select=')) return {ok:true,data:msg?[{...msg}]:[]};
    if (p.startsWith(`/crm_messages?conversation_id=eq.${CONV}&direction=eq.inbound`)) {
      // Kanal resmi = Kirimi WABA atau Dualhook (jendela 24 jam milik nomor kantor).
      const only=p.match(/provider_payload->>provider=in\.\(([^)]*)\)/);
      return {ok:true,data:lastIn && (!only || only[1].split(',').includes(lastIn.provider))?[lastIn]:[]};
    }
    if (p.startsWith('/crm_attachments?id=eq.')) return {ok:true,data:attachment&&p.includes(`id=eq.${attachment.id}&conversation_id=eq.${CONV}`)?[attachment]:[]};
    if (p==='/crm_attachments'&&method==='POST') return {ok:true,data:[{id:'99999999-9999-4999-8999-999999999999',...JSON.parse(options.body)}]};
    if (p==='/crm_file_links'&&method==='POST') { if (linkStatus>=300) return {ok:false,status:linkStatus,data:{message:'x'}}; links.push(JSON.parse(options.body)); return {ok:true,status:201,data:''}; }
    const data=p.startsWith(`/app_users?id=eq.${USER_ID}`)?[{id:USER_ID,active:true,role:'cs',roles:{kind:'cs',nama:'CS',permissions}}]
      :p===`/crm_conversations?id=eq.${CONV}&limit=1`?[{id:CONV,phone_norm:phone,status:'open'}]
      :[];
    return {ok:true,data};
  };
  const send=async(e,to,message)=>{ sent.push({to,message}); return waba(e,to,message); };
  const handler=createCrmHandler({sbFetch,...helpers,waba:send,...(kirimi?{kirimi}:{})});
  const e={...env,CRM_PRIVATE_BUCKET:{get:async(k)=>objects[k]||null,head:async(k)=>objects[k]?{size:1}:null,put:async(k,v,o)=>{ objects[k]={v,o}; }}};
  return { run:(req,user=crmUser(permissions),envOverride=e)=>handler(req,envOverride,'',user), calls, sent, links, row:()=>msg, env:e };
}
const accept=async()=>({wamid:WAMID,data_keys:['message_id']});

test('health reports the office channel as connected while campaigns stay off',async()=>{
  const {run}=crm({waba:accept});
  const res=await run(crmRequest('/crm/health'));
  assert.equal(res.body.channel,'connected');
  assert.equal(res.body.provider,'kirimi_waba');
  assert.equal(res.body.campaigns,false);
  assert.deepEqual(res.body.reply,{max_text:4096,max_caption:1024,window_hours:24});
  const off=await run(crmRequest('/crm/health'),undefined,{...env,CRM_KIRIMI_WABA_ENABLED:'false'});
  assert.equal(off.body.channel,'disconnected');
  assert.equal(off.body.campaigns,false);
});

test('Inbox reply inside the 24h window goes out through WABA and is recorded queued → sent with the wamid',async()=>{
  const {run,calls,sent}=crm({waba:accept});
  const res=await run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'  Siap kak, kami cek dulu  '}));
  assert.equal(res.status,201);
  assert.deepEqual(sent,[{to:CUSTOMER,message:{text:'Siap kak, kami cek dulu',media:null}}]);
  const ins=calls.find(c=>c.path==='/crm_messages'&&c.method==='POST');
  assert.equal(ins.body.status,'queued');
  assert.deepEqual(ins.body.provider_payload,{provider:'kirimi_waba',sent_by:USER_ID});
  assert.deepEqual(calls.find(c=>c.path==='/crm_messages?id=eq.m1&status=eq.queued'&&c.method==='PATCH').body,{status:'sent',provider_message_id:`kirimi-waba:${WAMID}`});
  const audit=calls.find(c=>c.path==='/crm_audit');
  assert.equal(audit.body.action,'waba_message_sent');
  assert.deepEqual([audit.body.details.wamid_found,audit.body.details.data_keys],[true,['message_id']]);
  // Tanpa wamid di jawaban: status tetap 'sent', wamid menyusul dari webhook.
  const bare=crm({waba:async()=>({wamid:null,data_keys:['status']})});
  await bare.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}));
  assert.deepEqual(bare.calls.find(c=>c.path==='/crm_messages?id=eq.m1&status=eq.queued'&&c.method==='PATCH').body,{status:'sent'});
});

test('outside the 24h window, or before the customer ever wrote, nothing is written or sent',async()=>{
  for (const lastIn of [{created_at:recent(25*60),provider:'kirimi_waba'},null,{created_at:recent(5),provider:null}]) {
    const {run,calls,sent}=crm({waba:accept,lastIn});
    const res=await run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}));
    assert.equal(res.status,422,JSON.stringify(lastIn));
    assert.match(res.body.error,/24 jam|belum pernah menulis/);
    assert.equal(sent.length,0);
    assert.ok(calls.every(c=>c.method==='GET'));
  }
});

test('a test number that wrote to the office number is answered from the office number, not the QR device',async()=>{
  const qrEnv={CRM_KIRIMI_PILOT_ENABLED:'true',CRM_KIRIMI_DEVICE_ID:'D-TEST',CRM_KIRIMI_TEST_SENDER:'628111111111',CRM_KIRIMI_TEST_RECIPIENT:'628222222222'};
  const qrCalls=[];
  const kirimi=async(_e,to,message)=>{ qrCalls.push({to,message}); return {provider_message_id:'3EB0SENT',status:'sent'}; };
  const viaWaba=crm({waba:accept,kirimi,phone:'628222222222'});
  await viaWaba.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Dari kantor'}),undefined,{...viaWaba.env,...qrEnv});
  assert.equal(viaWaba.sent.length,1);
  assert.equal(qrCalls.length,0);
  const viaQr=crm({waba:accept,kirimi,phone:'628222222222',lastIn:{created_at:recent(5),provider:null}});
  await viaQr.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Dari dummy'}),undefined,{...viaQr.env,...qrEnv});
  assert.equal(viaQr.sent.length,0);
  assert.deepEqual(qrCalls,[{to:'628222222222',message:'Dari dummy'}]);
});

test('WABA attachments go as a signed link; WebP and long captions are refused before anything is written',async()=>{
  const png={id:ATT,object_key:'crm/c/png',filename:'mockup.png',mime_type:'image/png',byte_size:2048};
  const {run,sent,calls}=crm({waba:accept,attachment:png,objects:{'crm/c/png':{}}});
  const res=await run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Mockupnya kak',attachment_id:ATT}));
  assert.equal(res.status,201);
  assert.equal(sent[0].message.text,'Mockupnya kak');
  assert.equal(sent[0].message.media.type,'image');
  const link=new URL(sent[0].message.media.url);
  assert.equal(`${link.origin}${link.pathname}`,`https://api.lacosindonesia.com/crm/media/${ATT}`);
  assert.equal(await mediaLinkValid(env,ATT,link.searchParams.get('exp'),link.searchParams.get('sig')),true);
  assert.deepEqual(calls.find(c=>c.path==='/crm_messages'&&c.method==='POST').body.provider_payload,{provider:'kirimi_waba',sent_by:USER_ID,attachment_id:ATT,media_type:'image'});
  // Word/Excel/PowerPoint ada di daftar dokumen Meta → dikirim sebagai dokumen asli.
  const docx=crm({waba:accept,attachment:{...png,filename:'penawaran.docx',mime_type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'},objects:{'crm/c/png':{}}});
  assert.equal((await docx.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{attachment_id:ATT}))).status,201);
  assert.deepEqual([docx.sent[0].message.media.type,docx.sent[0].message.media.filename],['document','penawaran.docx']);
  const long=crm({waba:accept,attachment:png,objects:{'crm/c/png':{}}});
  assert.equal((await long.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x'.repeat(1025),attachment_id:ATT}))).status,422);
  assert.equal(long.sent.length,0);
});

test('files WhatsApp does not accept (CorelDraw, WebP, images > 5 MB) go as a short 7-day download link; the CRM still shows the file',async()=>{
  const cdr={id:ATT,object_key:'crm/c/cdr',filename:'desain neon.cdr',mime_type:'application/octet-stream',byte_size:4194304};
  const c=crm({waba:accept,attachment:cdr,objects:{'crm/c/cdr':{}}});
  const now=Date.now();
  const res=await c.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Ini file desainnya kak',attachment_id:ATT}));
  assert.equal(res.status,201);
  assert.equal(c.sent[0].message.media,null,'Meta only gets text — never a .cdr it would reject');
  const m=c.sent[0].message.text.match(/^Ini file desainnya kak\n\n📎 desain neon\.cdr \(4,0 MB\)\nUnduh: https:\/\/api\.lacosindonesia\.com\/f\/([A-Za-z0-9]{10})\nLink berlaku 7 hari\.$/);
  assert.ok(m,c.sent[0].message.text);
  assert.equal(c.links.length,1);
  assert.deepEqual([c.links[0].code,c.links[0].attachment_id,c.links[0].created_by],[m[1],ATT,USER_ID]);
  assert.ok(Math.abs(Date.parse(c.links[0].expires_at)-(now+FILE_LINK_DAYS*86400e3))<5000);
  const ins=c.calls.find(x=>x.path==='/crm_messages'&&x.method==='POST').body;
  assert.deepEqual([ins.kind,ins.body,ins.provider_payload.media_type,ins.provider_payload.attachment_id],['media','Ini file desainnya kak','link',ATT]);
  for (const att of [{...cdr,mime_type:'image/webp',filename:'stiker.webp'},{...cdr,mime_type:'image/png',filename:'besar.png',byte_size:6*1024*1024}]) {
    const x=crm({waba:accept,attachment:att,objects:{'crm/c/cdr':{}}});
    assert.equal((await x.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{attachment_id:ATT}))).status,201);
    assert.equal(x.sent[0].message.media,null);
    assert.match(x.sent[0].message.text,new RegExp(`^📎 ${att.filename.replace('.','\\.')} .*\\/f\\/[A-Za-z0-9]{10}\\n`,'s'));
  }
  const gone=crm({waba:accept,attachment:cdr,objects:{}});
  assert.equal((await gone.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{attachment_id:ATT}))).status,404);
  const long=crm({waba:accept,attachment:cdr,objects:{'crm/c/cdr':{}}});
  assert.equal((await long.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'x'.repeat(1025),attachment_id:ATT}))).status,422);
  // Link gagal disimpan → tidak ada yang dikirim, tidak ada pesan tercatat.
  const noLink=crm({waba:accept,attachment:cdr,objects:{'crm/c/cdr':{}},linkStatus:500});
  assert.equal((await noLink.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{attachment_id:ATT}))).status,503);
  assert.equal(noLink.calls.filter(x=>x.path==='/crm_messages'&&x.method==='POST').length,0);
  assert.equal(gone.sent.length+long.sent.length+noLink.sent.length,0);
});

test('short codes: 10 base62 characters, random; a clash (23505) gets one new code, other failures stop',async()=>{
  const codes=new Set(Array.from({length:200},fileCode));
  assert.equal(codes.size,200);
  assert.ok([...codes].every(c=>FILE_CODE.test(c)));
  const tries=[];
  const clashOnce=async(_e,_p,o)=>{ tries.push(JSON.parse(o.body).code); return tries.length===1?{ok:false,status:409,data:{code:'23505'}}:{ok:true,status:201,data:''}; };
  const url=await createFileLink({},clashOnce,'https://api.lacosindonesia.com',ATT,USER_ID);
  assert.equal(url,`https://api.lacosindonesia.com/f/${tries[1]}`);
  assert.notEqual(tries[0],tries[1]);
  let n=0;
  await assert.rejects(createFileLink({},async()=>{ n++; return {ok:false,status:409,data:{code:'23505'}}; },'o',ATT,USER_ID));
  assert.equal(n,2);
  n=0;
  await assert.rejects(createFileLink({},async()=>{ n++; return {ok:false,status:500,data:{}}; },'o',ATT,USER_ID));
  assert.equal(n,1);
});

test('short link /f/<code>: always a download, says so when expired, 404 for anything else',async()=>{
  const now=Date.parse('2026-10-13T10:00:00Z');
  // WebP lewat nomor kantor = link: tetap diunduh sebagai berkas, tidak pernah ditampilkan browser.
  const rows={ k7Qx2mPa9Z:{expires_at:new Date(now+86400e3).toISOString(),attachment:{object_key:'crm/c/cdr',filename:'desain neon.cdr'}},
    OLDold0000:{expires_at:new Date(now-1000).toISOString(),attachment:{object_key:'crm/c/cdr',filename:'lama.cdr'}},
    GoneGone00:{expires_at:new Date(now+86400e3).toISOString(),attachment:{object_key:'crm/c/hilang',filename:'x.cdr'}} };
  const e={...env,CRM_PRIVATE_BUCKET:{get:async(k)=>k==='crm/c/cdr'?{body:'CDR',size:3}:null}};
  const seen=[];
  const sbFetch=async(_env,path)=>{ seen.push(path); const code=path.match(/code=eq\.([A-Za-z0-9]+)/)[1]; return {ok:true,data:rows[code]?[rows[code]]:[]}; };
  const get=(code,method='GET')=>handleCrmShortFile(new Request(`https://api.lacosindonesia.com/f/${code}`,{method}),e,sbFetch,now);
  const ok=await get('k7Qx2mPa9Z');
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('Content-Type'),'application/octet-stream');
  assert.match(ok.headers.get('Content-Disposition'),/^attachment; filename="desain neon.cdr"/);
  assert.equal(ok.headers.get('X-Content-Type-Options'),'nosniff');
  assert.equal(await ok.text(),'CDR');
  const late=await get('OLDold0000');
  assert.equal(late.status,410);
  assert.match(await late.text(),/kedaluwarsa/);
  assert.equal((await get('Tidakada00')).status,404);
  assert.equal((await get('GoneGone00')).status,404,'file missing from storage');
  const lookups=seen.length;
  for (const bad of ['short','k7Qx2mPa9Z0','k7Qx2mPa9%','k7Qx2mPa9Z/x']) assert.equal((await get(bad)).status,404,bad);
  assert.equal(seen.length,lookups,'malformed codes never reach the database');
  assert.equal((await get('k7Qx2mPa9Z','POST')).status,405);
  assert.equal((await get('k7Qx2mPa9Z','HEAD')).status,200);
});

test('upload: any file type; unknown types are stored as application/octet-stream, never as what the browser claims',async()=>{
  const upload=async(name,type,size=3)=>{
    const c=crm({waba:accept});
    const form=new FormData(); form.append('file',new File([new Uint8Array(size)],name,{type}));
    const res=await c.run(new Request(`https://api.lacosindonesia.com/crm/conversations/${CONV}/attachments`,{method:'POST',body:form}));
    return { status:res.status, row:c.calls.find(x=>x.path==='/crm_attachments'&&x.method==='POST')?.body };
  };
  for (const [name,type,stored] of [['desain.cdr','image/x-cdr','application/octet-stream'],['desain.cdr','','application/octet-stream'],
    ['logo.ai','application/postscript','application/octet-stream'],['halaman.html','text/html','application/octet-stream'],
    ['foto.png','image/png','image/png'],['harga.pdf','application/pdf','application/pdf'],
    ['rab.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']]) {
    const r=await upload(name,type);
    assert.equal(r.status,201,name);
    assert.deepEqual([r.row.filename,r.row.mime_type],[name,stored],`${name} ${type}`);
  }
  assert.equal((await upload('besar.cdr','',10485761)).status,422);
});

test('a rejected WABA send leaves nothing; an uncertain one stays visible as failed',async()=>{
  const rejected=crm({waba:async()=>{ throw new KirimiSendError(false,'Invalid secret key · HTTP 401'); }});
  const r1=await rejected.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}));
  assert.equal(r1.status,502);
  assert.equal(r1.body.error,'WhatsApp kantor menolak pesan (Invalid secret key · HTTP 401), tidak ada yang terkirim.');
  assert.equal(rejected.row(),null);
  const unsure=crm({waba:async()=>{ throw new KirimiSendError(true,'HTTP 502'); }});
  const r2=await unsure.run(crmRequest(`/crm/conversations/${CONV}/send`,'POST',{body:'Halo'}));
  assert.equal(r2.status,502);
  assert.match(r2.body.error,/WA Business HP kantor/);
  assert.equal(unsure.row().status,'failed');
  assert.equal(unsure.row().provider_payload.error,'uncertain');
});

test('thread view tells the composer how and until when it can reply, with failure reasons',async()=>{
  const {run,calls}=crm({waba:accept});
  const res=await run(crmRequest(`/crm/conversations/${CONV}`));
  assert.equal(res.body.reply.via,'kirimi_waba');
  assert.equal(res.body.reply.open,true);
  assert.ok(Date.parse(res.body.reply.until)>Date.now());
  assert.ok(calls.some(c=>c.path.includes('error:provider_payload->>error,error_code:provider_payload->>error_code')));
});

test('campaign sending stays disconnected even with the office channel live',async()=>{
  const {run}=crm({waba:accept});
  const id='55555555-5555-4555-8555-555555555555';
  const handler=createCrmHandler({sbFetch:async(_e,path)=>({ok:true,data:path.startsWith(`/app_users?id=eq.${USER_ID}`)?[{id:USER_ID,active:true,role:'admin',roles:{kind:'admin',nama:'Admin',permissions:['all']}}]
    :path.startsWith(`/crm_campaigns?id=eq.${id}`)?[{id,status:'approved',created_by:'x'}]:[]}),...helpers,waba:accept});
  const res=await handler(crmRequest(`/crm/campaigns/${id}/send`,'POST'),env,'',crmUser(['all']));
  assert.equal(res.status,503);
  assert.ok(run);
});
