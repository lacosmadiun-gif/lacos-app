import test from 'node:test';
import assert from 'node:assert/strict';
import { onInbound, canInbox, FRESH_MS } from '../modules/crm/inbound.js';
import { runCrmReminders } from '../modules/crm/reminders.js';
import { handleCrmKirimiWebhook } from '../modules/crm/kirimi-webhook.js';

const CONV='44444444-4444-4444-8444-444444444444';
const SARI='11111111-1111-4111-8111-111111111111', DEWI='22222222-2222-4222-8222-222222222222', ADMIN='33333333-3333-4333-8333-333333333333';
const NOW=new Date('2026-10-05T03:00:00Z');                    // Senin 10.00 WIB
const ago=(m)=>new Date(NOW.getTime()-m*60e3).toISOString();
const users=[
  {id:SARI,nama:'Sari',roles:{permissions:['crm:view','crm:inbox_manage']}},
  {id:DEWI,nama:'Dewi',roles:{permissions:['crm:view','crm:inbox_manage']}},
  {id:ADMIN,nama:'Admin',roles:{permissions:['all']}},
];

// DB tiruan: tiap prefix path → data. Semua tulisan dicatat.
function fakeDb(routes={}) {
  const writes=[], reads=[];
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET';
    if(method!=='GET' && !path.startsWith('/rpc/')) writes.push({path,method,body:options.body?JSON.parse(options.body):null});
    else reads.push(path);
    for(const [prefix,value] of Object.entries(routes)) if(path.startsWith(prefix)) {
      const v=typeof value==='function'?value(path,options):value;
      return v&&v.fail?{ok:false,data:{message:v.fail}}:{ok:true,data:v};
    }
    if(method==='PATCH') return {ok:true,data:[{}]};
    return {ok:true,data:[]};
  };
  return {sbFetch,writes,reads};
}
const base=(conv={},extra={})=>({
  '/crm_conversations?id=eq.':(path,o)=>o.method==='PATCH'?[{id:CONV}]:[{id:CONV,phone_norm:'6281200000001',status:'open',assignee_id:null,handled_at:null,...conv}],
  '/settings?':[{crm_policy:{sla_since:ago(24*60)}}],
  '/app_users?':users,
  '/crm_messages?':(path)=>path.includes('direction=eq.inbound')?[{created_at:ago(1),body:'Halo kak, mau tanya harga'}]:[],
  ...extra,
});
const pushes=[]; const push=async(subs,payload)=>{ pushes.push({subs,payload}); };

test('inbox users: crm:view + inbox manage, or all',()=>{
  assert.equal(canInbox(['crm:view','crm:inbox_manage']),true);
  assert.equal(canInbox(['crm:inbox_manage']),false,'crm:view is required for every CRM permission');
  assert.equal(canInbox(['all']),true);
  assert.equal(canInbox(null),false);
});

test('stale or pre-sla_since messages never reopen, assign, or notify (history import)',async()=>{
  for(const messageAt of [ago(FRESH_MS/60e3+1),ago(25*60)]) {
    const {sbFetch,writes}=fakeDb(base({status:'closed'}));
    const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt,now:NOW,push});
    assert.equal(r.skipped,'stale'); assert.equal(writes.length,0);
  }
});

test('before the triage migration: skipped quietly',async()=>{
  const {sbFetch,writes}=fakeDb({'/crm_conversations?':[{id:CONV,phone_norm:'6281200000001',status:'open'}]});
  const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push});
  assert.equal(r.skipped,'migration'); assert.equal(writes.length,0);
});

test('closed chat reopens; owner of an open opportunity gets it; one notification per turn',async()=>{
  pushes.length=0;
  const {sbFetch,writes}=fakeDb(base({status:'closed'},{
    '/crm_opportunities?':[{owner_id:DEWI}],
    '/push_subscriptions?':[{id:'s1',user_id:DEWI,endpoint:'https://push.example/1'}],
  }));
  const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push});
  assert.equal(r.reopened,true);
  assert.deepEqual(r.assigned,{user_id:DEWI,reason:'owner'});
  assert.ok(writes.some(w=>w.path===`/crm_conversations?id=eq.${CONV}&status=neq.open`&&w.body.status==='open'));
  const assign=writes.find(w=>w.path===`/crm_conversations?id=eq.${CONV}&assignee_id=is.null`);
  assert.equal(assign.body.assignee_id,DEWI,'conditional: a manual claim wins');
  const notes=writes.find(w=>w.path==='/notifications').body;
  assert.deepEqual(notes.map(n=>n.user_id),[DEWI],'assigned chat → only its owner');
  assert.equal(notes[0].type,'crm_message'); assert.equal(notes[0].ref_id,`${CONV}@${ago(1)}`);
  assert.equal(pushes[0].payload.url,`https://crm.lacosindonesia.com/#inbox?c=${CONV}`);
  assert.equal(pushes[0].payload.body,'Halo kak, mau tanya harga');
});

test('same turn already notified → no second notification; kept assignee is not re-assigned',async()=>{
  const {sbFetch,writes}=fakeDb(base({assignee_id:SARI},{'/notifications?':[{id:'n1'}]}));
  const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push});
  assert.equal(r.notified,0); assert.deepEqual(r.assigned,{user_id:SARI,reason:'kept'});
  assert.equal(writes.length,0);
});

test('round robin: oldest turn among enabled inbox users; unassigned → every inbox user notified',async()=>{
  const {sbFetch,writes}=fakeDb(base({},{'/crm_assignment?':[{user_id:'99999999-9999-4999-8999-999999999999',last_assigned_at:null},{user_id:SARI,last_assigned_at:ago(5)}]}));
  const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push});
  assert.deepEqual(r.assigned,{user_id:SARI,reason:'round_robin'},'inactive/unknown members are skipped');
  assert.ok(writes.some(w=>w.path===`/crm_assignment?user_id=eq.${SARI}`&&w.body.last_assigned_at===NOW.toISOString()));

  const none=fakeDb(base({},{'/crm_assignment?':[]}));
  const r2=await onInbound({env:{},sbFetch:none.sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push});
  assert.equal(r2.assigned,null);
  assert.deepEqual(none.writes.find(w=>w.path==='/notifications').body.map(n=>n.user_id).sort(),[SARI,DEWI,ADMIN].sort());
});

test('auto-assign off: nobody is assigned, inbox users are still told',async()=>{
  const {sbFetch,writes}=fakeDb(base({},{'/settings?':[{crm_policy:{auto_assign:false}}],'/crm_opportunities?':[{owner_id:DEWI}]}));
  const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push});
  assert.equal(r.assigned,null);
  assert.ok(!writes.some(w=>w.path.includes('assignee_id=')));
  assert.equal(writes.find(w=>w.path==='/notifications').body.length,3);
});

test('a database failure never throws out of onInbound',async()=>{
  const {sbFetch}=fakeDb({'/crm_conversations?':{fail:'down'}});
  const warn=console.warn; console.warn=()=>{};
  try { const r=await onInbound({env:{},sbFetch,conversationId:CONV,messageAt:ago(1),now:NOW,push}); assert.match(r.error,/down/); }
  finally { console.warn=warn; }
});

// ── Cron: penampung penugasan, peringatan SLA, tunda habis ──────────────────
test('cron: unassigned waiting chats get assigned; SLA warning once per turn; expired snooze wakes',async()=>{
  pushes.length=0;
  const rows=[
    {id:'late',phone_norm:'6281200000001',status:'open',assignee_id:null,waiting_since:ago(16),last_inbound_at:ago(16)},
    {id:'warn',phone_norm:'6281200000002',status:'open',assignee_id:SARI,waiting_since:ago(11),last_inbound_at:ago(11)},
    {id:'fresh',phone_norm:'6281200000003',status:'open',assignee_id:SARI,waiting_since:ago(2),last_inbound_at:ago(2)},
    {id:'old',phone_norm:'6281200000004',status:'open',assignee_id:SARI,waiting_since:ago(48*60),last_inbound_at:ago(48*60)},
    {id:'woke',phone_norm:'6281200000005',status:'open',assignee_id:DEWI,waiting_since:null,snoozed_until:ago(3),snoozed_at:ago(120),last_inbound_at:ago(300)},
    {id:'snoozed',phone_norm:'6281200000006',status:'open',assignee_id:DEWI,waiting_since:ago(30),snoozed_until:new Date(NOW.getTime()+3600e3).toISOString(),snoozed_at:ago(29),last_inbound_at:ago(30)},
  ];
  const {sbFetch,writes}=fakeDb({
    '/crm_assignment?':(path)=>path.endsWith('limit=1')?[]:[{user_id:DEWI,last_assigned_at:null}],
    '/rpc/crm_inbox_list_v2':rows,
    '/settings?':[{crm_policy:{sla_since:ago(24*60)}}],
    '/app_users?':users,
    '/crm_conversations?id=eq.late':[{id:'late'}],
    '/notifications?type=eq.crm_sla&ref_id=eq.warn':[{id:'already'}],
  });
  const r=await runCrmReminders({sbFetch,env:{},now:NOW,push});
  assert.deepEqual(r.errors,[]);
  assert.equal(r.assigned,1,'only the unassigned waiting chat');
  assert.equal(writes.find(w=>w.path.startsWith('/crm_conversations?id=eq.late&assignee_id=is.null')).body.assignee_id,DEWI);
  const sla=writes.filter(w=>w.path==='/notifications'&&w.body[0].type==='crm_sla');
  assert.equal(sla.length,1,'"warn" was already notified this turn; "fresh" is not due; "old" predates sla_since; "snoozed" is snoozed');
  assert.equal(sla[0].body[0].title,'Chat lewat SLA'); assert.equal(sla[0].body[0].ref_id,`late@${ago(16)}`);
  assert.match(sla[0].body[0].body,/sejak 09\.44 WIB/);
  const wake=writes.filter(w=>w.path==='/notifications'&&w.body[0].type==='crm_snooze');
  assert.deepEqual(wake.map(w=>w.body.map(n=>n.user_id)),[[DEWI]]);
  assert.equal(r.snooze_sent,1);
});

test('cron before the triage migration: inbox steps are silent no-ops',async()=>{
  const {sbFetch,reads}=fakeDb({'/crm_assignment?':{fail:'missing'}});
  const r=await runCrmReminders({sbFetch,env:{},now:NOW,push});
  assert.deepEqual(r.errors,[]);
  assert.ok(!reads.includes('/rpc/crm_inbox_list_v2'));
});

// ── Webhook Kirimi → onInbound lewat ctx.waitUntil ──────────────────────────
test('Kirimi: a new message schedules onInbound after the response; a duplicate does not',async()=>{
  const config={CRM_KIRIMI_PILOT_ENABLED:'true',CRM_KIRIMI_USER_CODE:'U',CRM_KIRIMI_SECRET:'S',CRM_KIRIMI_DEVICE_ID:'D-TEST',
    CRM_KIRIMI_TEST_SENDER:'6281200000009',CRM_KIRIMI_TEST_RECIPIENT:'6281200000008',CRM_WHATSAPP_PRODUCTION_NUMBER:'6281200000007'};
  const token='kirimi-test-webhook-token-long-enough-12345';
  const env={...config,CRM_KIRIMI_WEBHOOK_PATH_TOKEN:token,CRM_PRIVATE_BUCKET:{put:async()=>{}}};
  const body=(msgId)=>JSON.stringify({event:'message',deviceId:'D-TEST',msgId,from:config.CRM_KIRIMI_TEST_RECIPIENT,name:'Budi',message:'Halo',isFromGroup:false,isFromMe:false,messageType:'text',mediaUrl:''});
  let fresh=true;
  const {sbFetch}=fakeDb({
    '/crm_conversations?phone_norm=':[{id:CONV,updated_at:ago(10)}],
    '/crm_messages?on_conflict=':()=>fresh?[{id:'m1',created_at:ago(0)}]:[],
    '/crm_messages?conversation_id=':[{created_at:ago(0)}],
  });
  const jobs=[]; const ctx={waitUntil:(p)=>jobs.push(p)};
  const send=(id)=>handleCrmKirimiWebhook(new Request(`https://api.lacosindonesia.com/crm/kirimi-webhook/${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:body(id)}),env,sbFetch,ctx);
  const warn=console.warn; console.warn=()=>{};
  try {
    assert.equal((await send('3EB0A1B2C3D4E5F60718')).status,200);
    assert.equal(jobs.length,2);          // onInbound + simpan nama WA pengirim
    await Promise.all(jobs);              // tidak pernah menolak
    fresh=false;
    assert.equal((await send('3EB0A1B2C3D4E5F60718')).status,200);
    assert.equal(jobs.length,2,'retry of a stored message: nothing new to announce');
  } finally { console.warn=warn; }
});
