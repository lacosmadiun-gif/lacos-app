import test from 'node:test';
import assert from 'node:assert/strict';
import { runCrmReminders } from '../modules/crm/reminders.js';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const T1='33333333-3333-4333-8333-333333333333', L1='44444444-4444-4444-8444-444444444444';
// 2026-10-09 01:03Z = 08:03 WIB: inside the morning digest window.
const MORNING=new Date('2026-10-09T01:03:00Z');
const AFTERNOON=new Date('2026-10-09T07:00:00Z');

function harness(route) {
  const inserted=[], pushes=[], reads=[];
  const sbFetch=async(_env,path,options={})=>{
    if(options.method==='POST' && path==='/notifications'){ inserted.push(...JSON.parse(options.body)); return {ok:true,data:''}; }
    reads.push(path);
    const data=route(path);
    return data instanceof Error ? {ok:false,data:{message:data.message}} : {ok:true,data:data??[]};
  };
  const push=async(subs,payload)=>{ pushes.push({subs:subs.map(s=>s.user_id),payload}); };
  return { sbFetch, push, inserted, pushes, reads };
}

test('due follow-up: one notification + push, never twice',async()=>{
  const h=harness(path=>{
    if(path.startsWith('/staff_tasks?')&&path.includes('due_at=gte.')) return [{id:T1,title:'Telepon Budi',assigned_user_id:A,due_at:new Date(AFTERNOON.getTime()+5*60e3).toISOString()}];
    if(path.startsWith('/push_subscriptions?')) return [{id:'s1',user_id:A,endpoint:'e',p256dh:'p',auth:'a'}];
    return [];
  });
  const r=await runCrmReminders({sbFetch:h.sbFetch,env:{},now:AFTERNOON,push:h.push});
  assert.equal(r.due_sent,1);
  assert.deepEqual(h.inserted,[{user_id:A,title:'Follow-up jatuh tempo',body:'Telepon Budi',type:'crm_followup',ref_id:T1,read:false}]);
  assert.equal(h.pushes[0].payload.url,'https://crm.lacosindonesia.com/#tasks');
  const again=harness(path=>{
    if(path.startsWith('/staff_tasks?')&&path.includes('due_at=gte.')) return [{id:T1,title:'Telepon Budi',assigned_user_id:A,due_at:AFTERNOON.toISOString()}];
    if(path.startsWith('/notifications?')) return [{ref_id:T1}];
    return [];
  });
  const r2=await runCrmReminders({sbFetch:again.sbFetch,env:{},now:AFTERNOON,push:again.push});
  assert.equal(r2.due_sent,0); assert.equal(again.inserted.length,0); assert.equal(again.pushes.length,0);
});

test('morning digest only between 08:00 and 08:09 WIB, once per person per day',async()=>{
  const route=(sent=[])=>path=>{
    if(path.startsWith('/staff_tasks?')&&path.includes('due_at=lt.')) return [
      {assigned_user_id:A,due_at:'2026-10-08T03:00:00Z'},{assigned_user_id:A,due_at:'2026-10-09T05:00:00Z'},{assigned_user_id:B,due_at:'2026-10-09T09:00:00Z'}];
    if(path.startsWith('/notifications?type=eq.crm_digest')) return sent;
    return [];
  };
  const h=harness(route());
  const r=await runCrmReminders({sbFetch:h.sbFetch,env:{},now:MORNING,push:h.push});
  assert.equal(r.digests_sent,2);
  const a=h.inserted.find(n=>n.user_id===A);
  assert.equal(a.body,'1 terlambat, 1 jatuh tempo hari ini'); assert.equal(a.ref_id,`${A}:2026-10-09`);
  const digestRead=h.reads.find(p=>p.includes('due_at=lt.'));
  assert.match(digestRead,/due_at=lt\.2026-10-09T17:00:00\.000Z/,'end of the WIB day');
  const noon=harness(route());
  assert.equal((await runCrmReminders({sbFetch:noon.sbFetch,env:{},now:AFTERNOON,push:noon.push})).digests_sent,0);
  const dup=harness(route([{ref_id:`${A}:2026-10-09`},{ref_id:`${B}:2026-10-09`}]));
  assert.equal((await runCrmReminders({sbFetch:dup.sbFetch,env:{},now:MORNING,push:dup.push})).digests_sent,0);
});

test('new website lead notifies CS users (per user rows), not other roles',async()=>{
  const h=harness(path=>{
    if(path.startsWith('/leads?')) return [{id:L1,nama:'Rina',whatsapp:'081311112222',brief:'Neon box 2x1 m untuk toko'}];
    if(path.startsWith('/app_users?')) return [{id:A,roles:{kind:'cs',permissions:[]}},{id:B,roles:{kind:'designer',permissions:['timeline']}},{id:'c',roles:{kind:'admin',permissions:['crm:inbox_manage']}}];
    if(path.startsWith('/push_subscriptions?')) return [{id:'s',user_id:A}];
    return [];
  });
  const r=await runCrmReminders({sbFetch:h.sbFetch,env:{},now:AFTERNOON,push:h.push});
  assert.equal(r.leads_sent,1);
  assert.deepEqual(h.inserted.map(n=>n.user_id).sort(),[A,'c'].sort());
  assert.ok(h.inserted.every(n=>n.type==='crm_lead'&&n.ref_id===L1&&n.body.startsWith('Rina · 081311112222')));
  assert.equal(h.pushes[0].payload.url,'https://crm.lacosindonesia.com/#contacts?filter=new');
});

test('one failing step does not stop the others, and nothing is thrown',async()=>{
  const h=harness(path=>{
    if(path.startsWith('/staff_tasks?')&&path.includes('due_at=gte.')) return new Error('boom');
    if(path.startsWith('/leads?')) return [{id:L1,nama:'Rina',whatsapp:'0813'}];
    if(path.startsWith('/app_users?')) return [{id:A,roles:{kind:'cs'}}];
    return [];
  });
  let synced=false;
  const r=await runCrmReminders({sbFetch:h.sbFetch,env:{},now:AFTERNOON,push:h.push,sync:async()=>{ synced=true; return 2; }});
  assert.equal(synced,true); assert.equal(r.synced,2);
  assert.equal(r.leads_sent,1);
  assert.match(r.errors.join(' '),/due: boom/);
  const sync=harness(()=>[]);
  const r2=await runCrmReminders({sbFetch:sync.sbFetch,env:{},now:AFTERNOON,push:sync.push,sync:async()=>{ throw new Error('db down'); }});
  assert.match(r2.errors.join(' '),/sync: db down/);
});
