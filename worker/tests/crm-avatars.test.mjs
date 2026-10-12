// Foto profil WhatsApp pelanggan lewat Whapi.Cloud (avatars.js) + rute avatar CRM.
// Data & gambar sintetis; tidak ada request ke Whapi/WhatsApp sungguhan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { whapiReady, avatarDailyLimit, avatarDue, sniffImage, fetchWhapiAvatar, runCrmAvatars, avatarKey,
  AVATAR_MAX_BYTES } from '../modules/crm/avatars.js';
import { createCrmHandler } from '../modules/crm/handler.js';

const TOKEN='whapi-test-token-0123456789';
const A='6281200000001', B='6281200000002', C='6281200000003', D='6281200000004';
const JPEG=new Uint8Array([0xff,0xd8,0xff,0xe0,1,2,3,4,5,6]);
const JPEG2=new Uint8Array([0xff,0xd8,0xff,0xe0,9,9,9,9,9,9]);
const PNG=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0]);
const WEBP=new Uint8Array([...'RIFF'].map(c=>c.charCodeAt(0)).concat([0,0,0,0],[...'WEBPVP8 '].map(c=>c.charCodeAt(0))));
const NOW=new Date('2026-10-12T05:00:00Z');   // 12.00 WIB
const ago=(ms)=>new Date(NOW.getTime()-ms).toISOString();
const DAY=864e5;
const env={ CRM_WHAPI_TOKEN:TOKEN };

// Whapi palsu: profil per nomor + berkas per URL.
function whapi({ profiles={}, files={}, status={} }={}) {
  const calls=[];
  const fetchImpl=async(url,options={})=>{
    calls.push({ url, auth:options.headers?.Authorization });
    const m=String(url).match(/\/contacts\/(\d+)\/profile$/);
    if(m) {
      if(status[m[1]]) return new Response(JSON.stringify({error:{code:status[m[1]],message:'x'}}),{status:status[m[1]]});
      return new Response(JSON.stringify(profiles[m[1]]||{name:'Pelanggan'}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    const f=files[url];
    if(!f) return new Response('nope',{status:403});
    return new Response(f,{status:200,headers:{'Content-Type':'image/jpeg'}});
  };
  return { fetchImpl, calls };
}

// Supabase + R2 palsu untuk satu putaran cron.
function store({ chats=[A,B,C], rows=[], todayRows=null, missingTable=false }={}) {
  const db=new Map(rows.map(r=>[r.phone_norm,{...r}]));
  const writes=[], audits=[], r2=new Map(), r2ops=[];
  const sbFetch=async(_env,path,options={})=>{
    if(path.startsWith('/crm_avatars?checked_at=gte.')) {
      if(missingTable) return {ok:false,status:404,data:{message:'relation does not exist'}};
      const since=decodeURIComponent(path.match(/gte\.([^&]+)/)[1]);
      const list=todayRows ?? [...db.values()].filter(r=>r.checked_at>=since).sort((a,b)=>a.checked_at<b.checked_at?1:-1);
      return {ok:true,data:list};
    }
    if(path.startsWith('/crm_conversations?')) return {ok:true,data:chats.map(p=>({phone_norm:p}))};
    if(path.startsWith('/crm_avatars?phone_norm=in.')) {
      const phones=path.match(/in\.\(([^)]*)\)/)[1].split(',');
      return {ok:true,data:phones.filter(p=>db.has(p)).map(p=>db.get(p))};
    }
    if(path==='/crm_avatars?on_conflict=phone_norm' && options.method==='POST') {
      const body=JSON.parse(options.body); writes.push(body);
      db.set(body.phone_norm,{...(db.get(body.phone_norm)||{}),...body}); return {ok:true,data:null};
    }
    if(path==='/crm_audit' && options.method==='POST') { audits.push(JSON.parse(options.body)); return {ok:true,data:null}; }
    throw new Error(`unexpected ${options.method||'GET'} ${path}`);
  };
  const bucket={
    put:async(key,bytes,opts)=>{ r2ops.push(['put',key]); r2.set(key,{bytes,type:opts?.httpMetadata?.contentType}); },
    delete:async(key)=>{ r2ops.push(['delete',key]); r2.delete(key); },
  };
  return { sbFetch, db, writes, audits, r2, r2ops, env:{...env,CRM_PRIVATE_BUCKET:bucket} };
}

test('Whapi is off without a token; the daily cap defaults to the Sandbox-safe 30 and is bounded',()=>{
  assert.equal(whapiReady(env),true);
  assert.equal(whapiReady({}),false);
  assert.equal(whapiReady({CRM_WHAPI_TOKEN:'short'}),false);
  assert.equal(avatarDailyLimit({}),30);
  assert.equal(avatarDailyLimit({CRM_WHAPI_DAILY_LIMIT:'500'}),500);
  assert.equal(avatarDailyLimit({CRM_WHAPI_DAILY_LIMIT:'0'}),0);
  for (const bad of ['-1','2.5','abc','999999']) assert.equal(avatarDailyLimit({CRM_WHAPI_DAILY_LIMIT:bad}),30,bad);
});

test('recheck: never checked now, photo after 7 days, no photo after 14, failures after 1',()=>{
  const at=(status,days,error=null)=>({status,error,checked_at:ago(days*DAY)});
  assert.equal(avatarDue(undefined,NOW.getTime()),true);
  assert.equal(avatarDue(at('ok',6.9),NOW.getTime()),false);
  assert.equal(avatarDue(at('ok',7),NOW.getTime()),true);
  assert.equal(avatarDue(at('none',13),NOW.getTime()),false);
  assert.equal(avatarDue(at('none',14),NOW.getTime()),true);
  assert.equal(avatarDue(at('ok',1,'image'),NOW.getTime()),true,'a failed refresh of a known photo retries tomorrow');
  assert.equal(avatarDue(at('error',0.5,'network'),NOW.getTime()),false);
});

test('image type comes from the bytes, not from the server header',()=>{
  assert.equal(sniffImage(JPEG),'image/jpeg');
  assert.equal(sniffImage(PNG),'image/png');
  assert.equal(sniffImage(WEBP),'image/webp');
  assert.equal(sniffImage(new TextEncoder().encode('<html>nope</html>')),null);
  assert.equal(sniffImage(new Uint8Array()),null);
});

test('profile fetch: bearer token, full photo first, thumbnail when the full one fails',async()=>{
  const w=whapi({ profiles:{ [A]:{icon_full:'https://pps.whatsapp.net/full-a',icon:'https://pps.whatsapp.net/thumb-a'},
    [B]:{icon_full:'https://pps.whatsapp.net/expired',icon:'https://pps.whatsapp.net/thumb-b'} },
    files:{ 'https://pps.whatsapp.net/full-a':JPEG, 'https://pps.whatsapp.net/thumb-b':PNG } });
  const a=await fetchWhapiAvatar(env,A,w);
  assert.equal(a.status,'ok'); assert.equal(a.mime,'image/jpeg'); assert.deepEqual([...a.bytes],[...JPEG]);
  assert.deepEqual(w.calls[0],{url:`https://gate.whapi.cloud/contacts/${A}/profile`,auth:`Bearer ${TOKEN}`});
  assert.equal(w.calls.length,2,'thumbnail not fetched when the full photo works');
  const b=await fetchWhapiAvatar(env,B,w);
  assert.equal(b.status,'ok'); assert.equal(b.mime,'image/png');
});

test('profile fetch: no photo, unknown number, junk or oversized files, and Whapi refusals',async()=>{
  const big=new Uint8Array(AVATAR_MAX_BYTES+1); big.set(JPEG);
  const w=whapi({ profiles:{ [A]:{name:'Tanpa foto',icon:''}, [C]:{icon:'https://pps.whatsapp.net/html'}, [D]:{icon_full:'https://pps.whatsapp.net/big',icon:'http://pps.whatsapp.net/insecure'} },
    files:{ 'https://pps.whatsapp.net/html':new TextEncoder().encode('<html>'), 'https://pps.whatsapp.net/big':big, 'http://pps.whatsapp.net/insecure':JPEG },
    status:{ [B]:404 } });
  assert.deepEqual(await fetchWhapiAvatar(env,A,w),{status:'none'});
  assert.deepEqual(await fetchWhapiAvatar(env,B,w),{status:'none'});
  assert.deepEqual(await fetchWhapiAvatar(env,C,w),{status:'error',error:'image',stop:false});
  assert.deepEqual(await fetchWhapiAvatar(env,D,w),{status:'error',error:'image',stop:false});
  assert.equal(w.calls.some(c=>c.url.startsWith('http:')),false,'plain http photo URLs are never fetched');
  for (const [code,error,stop] of [[401,'auth',true],[403,'auth',true],[402,'limit',true],[429,'rate',true],[500,'http_500',true],[400,'http_400',false]])
    assert.deepEqual(await fetchWhapiAvatar(env,A,whapi({status:{[A]:code}})),{status:'error',error,stop},String(code));
  assert.deepEqual(await fetchWhapiAvatar(env,A,{fetchImpl:async()=>{ throw new TypeError('fetch failed'); }}),{status:'error',error:'network',stop:true});
  assert.deepEqual(await fetchWhapiAvatar(env,'0812',w),{status:'error',error:'phone',stop:false});
});

test('cron run: newest active chats first, a few per run, photo copied to R2 with a content version',async()=>{
  const s=store({ chats:[A,B,C,D] });
  const w=whapi({ profiles:{ [A]:{icon_full:'https://pps.whatsapp.net/a'}, [B]:{name:'x'}, [C]:{icon:'https://pps.whatsapp.net/c'} },
    files:{ 'https://pps.whatsapp.net/a':JPEG, 'https://pps.whatsapp.net/c':PNG } });
  const result=await runCrmAvatars({ sbFetch:s.sbFetch, env:s.env, now:NOW, fetchImpl:w.fetchImpl });
  assert.deepEqual(result,{checked:3,ok:2,none:1,error:0});
  assert.deepEqual(s.writes.map(r=>r.phone_norm),[A,B,C],'D waits for the next run');
  const a=s.db.get(A);
  assert.equal(a.status,'ok'); assert.match(a.version,/^[0-9a-f]{16}$/); assert.equal(a.mime_type,'image/jpeg'); assert.equal(a.byte_size,JPEG.length);
  assert.equal(a.checked_at,NOW.toISOString()); assert.equal(a.updated_at,NOW.toISOString()); assert.equal(a.error,null);
  assert.deepEqual(s.db.get(B),{phone_norm:B,status:'none',version:null,mime_type:null,byte_size:null,error:null,updated_at:NOW.toISOString(),checked_at:NOW.toISOString()});
  assert.deepEqual([...s.r2.keys()].sort(),[avatarKey(A),avatarKey(C)]);
  assert.equal(s.r2.get(avatarKey(A)).type,'image/jpeg');
  assert.equal(avatarKey(A),`crm-avatars/${A}`);
});

test('cron run: unchanged photo is not re-uploaded; removed photo is deleted; a failed refresh keeps the photo',async()=>{
  const old=ago(8*DAY);
  const first=store({ chats:[A] });
  const w1=whapi({ profiles:{ [A]:{icon:'https://pps.whatsapp.net/a'} }, files:{ 'https://pps.whatsapp.net/a':JPEG } });
  await runCrmAvatars({ sbFetch:first.sbFetch, env:first.env, now:NOW, fetchImpl:w1.fetchImpl });
  const version=first.db.get(A).version;
  const known={ phone_norm:A, status:'ok', version, mime_type:'image/jpeg', byte_size:JPEG.length, error:null, checked_at:old };
  const s=store({ chats:[A,B,C], rows:[known,
    { ...known, phone_norm:B, version:'0000000000000000', checked_at:old },
    { ...known, phone_norm:C, checked_at:old }] });
  const w=whapi({ profiles:{ [A]:{icon:'https://pps.whatsapp.net/a'}, [B]:{name:'privasi diubah'}, [C]:{icon:'https://pps.whatsapp.net/hilang'} },
    files:{ 'https://pps.whatsapp.net/a':JPEG } });
  const result=await runCrmAvatars({ sbFetch:s.sbFetch, env:s.env, now:NOW, fetchImpl:w.fetchImpl });
  assert.deepEqual(result,{checked:3,ok:1,none:1,error:1});
  assert.deepEqual(s.r2ops,[['delete',avatarKey(B)]],'same bytes = no upload; only the removed photo is deleted');
  assert.equal('updated_at' in s.writes[0],false,'unchanged photo keeps its updated_at');
  assert.equal(s.db.get(B).status,'none');
  assert.deepEqual({...s.db.get(C),checked_at:undefined},{...known,phone_norm:C,error:'image',checked_at:undefined},'photo kept, error noted');
  assert.equal(avatarDue(s.db.get(C),NOW.getTime()+DAY),true);
});

test('cron run: changed photo replaces the file and bumps the version',async()=>{
  const s=store({ chats:[A], rows:[{ phone_norm:A, status:'ok', version:'0123456789abcdef', mime_type:'image/jpeg', byte_size:10, error:null, checked_at:ago(8*DAY) }] });
  const w=whapi({ profiles:{ [A]:{icon:'https://pps.whatsapp.net/a2'} }, files:{ 'https://pps.whatsapp.net/a2':JPEG2 } });
  await runCrmAvatars({ sbFetch:s.sbFetch, env:s.env, now:NOW, fetchImpl:w.fetchImpl });
  assert.deepEqual(s.r2ops,[['put',avatarKey(A)]]);
  assert.notEqual(s.db.get(A).version,'0123456789abcdef');
  assert.equal(s.db.get(A).updated_at,NOW.toISOString());
});

test('cron run: daily cap counts today\'s checks; a run never exceeds what is left',async()=>{
  const today=(n)=>Array.from({length:n},(_,i)=>({error:null,checked_at:ago((10+i)*60e3)}));
  const w=whapi();
  const full=store({ todayRows:today(30) });
  assert.deepEqual(await runCrmAvatars({ sbFetch:full.sbFetch, env:full.env, now:NOW, fetchImpl:w.fetchImpl }),{skipped:'daily_limit'});
  const almost=store({ todayRows:today(29) });
  assert.equal((await runCrmAvatars({ sbFetch:almost.sbFetch, env:almost.env, now:NOW, fetchImpl:w.fetchImpl })).checked,1);
  const custom=store({ todayRows:today(30) });
  assert.equal((await runCrmAvatars({ sbFetch:custom.sbFetch, env:{...custom.env,CRM_WHAPI_DAILY_LIMIT:'100'}, now:NOW, fetchImpl:w.fetchImpl })).checked,3);
  const off=store();
  assert.deepEqual(await runCrmAvatars({ sbFetch:off.sbFetch, env:{...off.env,CRM_WHAPI_DAILY_LIMIT:'0'}, now:NOW, fetchImpl:w.fetchImpl }),{skipped:'daily_limit'});
  assert.equal(w.calls.length,4);
});

test('cron run: rejected token pauses for an hour, exhausted Whapi quota until tomorrow, both audited',async()=>{
  const s=store({ chats:[A,B,C] });
  const w=whapi({ status:{ [A]:401 } });
  const r=await runCrmAvatars({ sbFetch:s.sbFetch, env:s.env, now:NOW, fetchImpl:w.fetchImpl });
  assert.deepEqual(r,{checked:1,ok:0,none:0,error:1,stopped:'auth'});
  assert.equal(w.calls.length,1,'stops at the first refusal');
  assert.deepEqual(s.audits,[{actor_id:null,action:'whapi_avatar_paused',entity_type:'whapi',entity_id:null,details:{error:'auth'}}]);
  const later=(ms)=>runCrmAvatars({ sbFetch:s.sbFetch, env:s.env, now:new Date(NOW.getTime()+ms), fetchImpl:w.fetchImpl });
  assert.deepEqual(await later(30*60e3),{skipped:'whapi_auth'});
  assert.equal((await later(61*60e3)).stopped,undefined,'retries after an hour (B, C)');

  const q=store({ chats:[A,B] });
  const wq=whapi({ status:{ [A]:402 } });
  assert.equal((await runCrmAvatars({ sbFetch:q.sbFetch, env:q.env, now:NOW, fetchImpl:wq.fetchImpl })).stopped,'limit');
  assert.deepEqual(await runCrmAvatars({ sbFetch:q.sbFetch, env:q.env, now:new Date(NOW.getTime()+11*3600e3), fetchImpl:wq.fetchImpl }),{skipped:'whapi_limit'}, '23.00 WIB: still paused');
  assert.equal((await runCrmAvatars({ sbFetch:q.sbFetch, env:q.env, now:new Date(NOW.getTime()+12*3600e3), fetchImpl:wq.fetchImpl })).checked,1,'00.00 WIB: a new day');
});

test('cron run: off without token or bucket, and silent until the migration is applied',async()=>{
  const never=async()=>{ throw new Error('must not call Whapi'); };
  const s=store();
  assert.deepEqual(await runCrmAvatars({ sbFetch:s.sbFetch, env:{CRM_PRIVATE_BUCKET:s.env.CRM_PRIVATE_BUCKET}, now:NOW, fetchImpl:never }),{skipped:'not_ready'});
  assert.deepEqual(await runCrmAvatars({ sbFetch:s.sbFetch, env, now:NOW, fetchImpl:never }),{skipped:'not_ready'});
  const m=store({ missingTable:true });
  assert.deepEqual(await runCrmAvatars({ sbFetch:m.sbFetch, env:m.env, now:NOW, fetchImpl:never }),{skipped:'table_missing'});
});

test('cron run: at most one round per 5 minutes, however many CRM tabs ask',async()=>{
  const w=whapi();
  const at=(min)=>store({ todayRows:[{error:null,checked_at:ago(min*60e3)}] });
  const recent=at(4.9);
  assert.deepEqual(await runCrmAvatars({ sbFetch:recent.sbFetch, env:recent.env, now:NOW, fetchImpl:w.fetchImpl }),{skipped:'cooldown'});
  const due=at(5);
  assert.equal((await runCrmAvatars({ sbFetch:due.sbFetch, env:due.env, now:NOW, fetchImpl:w.fetchImpl })).checked,3);
  assert.equal(w.calls.length,3);
});

test('no new cron trigger: the free plan allows 5 per account and other Workers use them',async()=>{
  const toml=await readFile(new URL('../wrangler.toml',import.meta.url),'utf8');
  assert.deepEqual(JSON.parse(toml.match(/^crons\s*=\s*(\[.*\])$/m)[1]),['*/5 * * * *']);
  assert.doesNotMatch(await readFile(new URL('../index.js',import.meta.url),'utf8'),/runCrmAvatars/);
});

// ── Rute CRM ──
const USER_ID='11111111-1111-4111-8111-111111111111';
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
function crm(permissions,{ rows=[{phone_norm:A,version:'0123456789abcdef'}], fail=false, avatars=async()=>({skipped:'not_ready'}), waitUntil=()=>{} }={}) {
  const sbFetch=async(_env,path)=>{
    if(path.startsWith(`/app_users?id=eq.${USER_ID}`)) return {ok:true,data:[{id:USER_ID,active:true,role:'design',roles:{kind:'design',nama:'Designer',permissions}}]};
    if(path.startsWith('/crm_avatars?status=eq.ok')) return fail?{ok:false,status:404,data:{message:'relation "crm_avatars" does not exist'}}:{ok:true,data:rows};
    return {ok:true,data:[]};
  };
  const handler=createCrmHandler({sbFetch,...helpers,avatars});
  const objects=new Map([[avatarKey(A),{body:'JPEGBYTES',httpMetadata:{contentType:'image/jpeg'}}],[avatarKey(B),{body:'<svg/>',httpMetadata:{contentType:'image/svg+xml'}}]]);
  const env={ CRM_PRIVATE_BUCKET:{ get:async(key)=>objects.get(key)||null } };
  return (path)=>handler(new Request(`https://api.lacosindonesia.com${path}`),env,'https://crm.lacosindonesia.com',{userId:USER_ID,role:'design',permissions,nama:'D'},{waitUntil});
}

test('GET /crm/avatars: number → version for every CRM viewer; empty before the migration',async()=>{
  const r=await crm(['crm:view'])('/crm/avatars');
  assert.deepEqual(r,{status:200,body:{avatars:{[A]:'0123456789abcdef'}}});
  assert.deepEqual((await crm(['crm:view'],{fail:true})('/crm/avatars')).body,{avatars:{}});
  assert.equal((await crm(['penjualan'])('/crm/avatars')).status,403);
});

test('GET /crm/avatars starts one background round and answers without waiting for Whapi',async()=>{
  const started=[], pending=[];
  let release; const slow=new Promise(r=>{ release=r; });
  const get=crm(['crm:view'],{ avatars:async(args)=>{ started.push(Object.keys(args).sort()); await slow; throw new Error('Whapi lambat'); },
    waitUntil:(p)=>pending.push(p) });
  const r=await get('/crm/avatars');
  assert.equal(r.status,200,'answered while the round is still running');
  assert.deepEqual(started,[['env','sbFetch']]);
  assert.equal(pending.length,1);
  release(); await pending[0];   // galat putaran ditelan (dicatat), tidak sampai ke pengguna
  await get(`/crm/avatars/${A}`);
  assert.equal(started.length,1,'only the map request starts a round, never the image');
  assert.equal((await crm(['penjualan'],{ avatars:async()=>{ started.push('x'); } })('/crm/avatars')).status,403);
  assert.equal(started.length,1,'no round for users without CRM access');
});

test('GET /crm/avatars/:phone serves the private copy as an immutable image, never as active content',async()=>{
  const get=crm(['crm:view']);
  const r=await get(`/crm/avatars/${A}`);
  assert.equal(r.status,200);
  assert.equal(await r.text(),'JPEGBYTES');
  assert.equal(r.headers.get('Content-Type'),'image/jpeg');
  assert.equal(r.headers.get('Cache-Control'),'private, max-age=31536000, immutable');
  assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://crm.lacosindonesia.com');
  assert.equal((await get(`/crm/avatars/${B}`)).headers.get('Content-Type'),'application/octet-stream');
  assert.equal((await get(`/crm/avatars/${C}`)).status,404);
  assert.equal((await crm(['penjualan'])(`/crm/avatars/${A}`)).status,403);
});

test('crm_avatars migration: service-role only, a photo row must carry its file, a non-photo row must not',async()=>{
  const db=new PGlite();
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
    await db.exec(await readFile(new URL('../../supabase/migrations/20261012190132_crm_avatars.sql',import.meta.url),'utf8'));
    const access=await db.query("SELECT has_table_privilege('anon','public.crm_avatars','SELECT') AS anon, has_table_privilege('authenticated','public.crm_avatars','SELECT') AS auth, has_table_privilege('service_role','public.crm_avatars','INSERT') AS svc");
    assert.deepEqual(access.rows[0],{anon:false,auth:false,svc:true});
    await db.query("INSERT INTO public.crm_avatars(phone_norm,status,version,mime_type,byte_size) VALUES ($1,'ok','0123456789abcdef','image/jpeg',120)",[A]);
    await db.query("INSERT INTO public.crm_avatars(phone_norm,status,error) VALUES ($1,'error','network')",[B]);
    for (const [sql,why] of [
      ["INSERT INTO public.crm_avatars(phone_norm,status) VALUES ('6281200000009','ok')",'ok without file'],
      ["INSERT INTO public.crm_avatars(phone_norm,status,version,mime_type,byte_size) VALUES ('6281200000009','none','0123456789abcdef','image/jpeg',1)",'none with file'],
      ["INSERT INTO public.crm_avatars(phone_norm,status,version,mime_type,byte_size) VALUES ('6281200000009','ok','0123456789abcdef','image/svg+xml',1)",'svg'],
      ["INSERT INTO public.crm_avatars(phone_norm,status,version,mime_type,byte_size) VALUES ('6281200000009','ok','0123456789abcdef','image/jpeg',2000000)",'too big'],
      ["INSERT INTO public.crm_avatars(phone_norm,status) VALUES ('081200000009','none')",'not normalized'],
    ]) await assert.rejects(db.query(sql),undefined,why);
    // Diterapkan dua kali (IF NOT EXISTS) tetap lolos.
    await db.exec(await readFile(new URL('../../supabase/migrations/20261012190132_crm_avatars.sql',import.meta.url),'utf8'));
  } finally { await db.close(); }
});
