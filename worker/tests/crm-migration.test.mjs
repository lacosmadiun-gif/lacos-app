import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('CRM migration applies and preserves consent, conversion, and database access invariants', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
      INSERT INTO public.roles VALUES ('cs','cs','["dashboard"]');
    `);
    const migration = await readFile(new URL('../../supabase/migrations/20261007021037_crm_core.sql', import.meta.url), 'utf8');
    await db.exec(migration);

    const grants = await db.query("SELECT has_table_privilege('anon','public.crm_messages','SELECT') AS anon_read, has_table_privilege('authenticated','public.crm_campaigns','INSERT') AS user_write");
    assert.equal(grants.rows[0].anon_read, false);
    assert.equal(grants.rows[0].user_write, false);
    const role = await db.query("SELECT permissions FROM public.roles WHERE kind='cs'");
    assert.ok(role.rows[0].permissions.includes('crm:view'));
    assert.equal(role.rows[0].permissions.includes('crm:campaign_approve'), false);

    await db.exec("INSERT INTO public.leads(nama,whatsapp,marketing_opt_in) VALUES ('Tanpa izin','081800000001',false)");
    const noConsent = await db.query('SELECT count(*)::integer AS total FROM public.crm_marketing_consents');
    assert.equal(noConsent.rows[0].total,0);

    const lead = await db.query("INSERT INTO public.leads(nama,whatsapp,brief,marketing_opt_in) VALUES ('Test Lead','081803390888','Neon box',true) RETURNING id");
    const consent = await db.query('SELECT phone_norm,status,source FROM public.crm_marketing_consents');
    assert.equal(consent.rows.length,1);
    assert.equal(consent.rows[0].phone_norm,'6281803390888');
    assert.equal(consent.rows[0].status,'opted_in');
    assert.match(consent.rows[0].source,/landing_order_form_v1/);

    const opp = await db.query("INSERT INTO public.crm_opportunities(phone_norm,lead_id,title) VALUES ('6281803390888',$1,'Neon box') RETURNING id",[lead.rows[0].id]);
    const order = await db.query('SELECT public.crm_convert_opportunity($1,null) AS id',[opp.rows[0].id]);
    const converted = await db.query('SELECT stage,order_id FROM public.crm_opportunities WHERE id=$1',[opp.rows[0].id]);
    assert.equal(converted.rows[0].stage,'deal');
    assert.equal(converted.rows[0].order_id,order.rows[0].id);
    const leadAfter = await db.query('SELECT status FROM public.leads WHERE id=$1',[lead.rows[0].id]);
    assert.equal(leadAfter.rows[0].status,'converted');
    const orderAgain = await db.query('SELECT public.crm_convert_opportunity($1,null) AS id',[opp.rows[0].id]);
    assert.equal(orderAgain.rows[0].id,order.rows[0].id);

    await db.exec("INSERT INTO public.customers(nama,telepon) VALUES ('A','081800000009'),('B','+62 81800000009')");
    const ambiguous = await db.query("INSERT INTO public.crm_opportunities(phone_norm,title) VALUES ('6281800000009','Ambigu') RETURNING id");
    await assert.rejects(db.query('SELECT public.crm_convert_opportunity($1,null)',[ambiguous.rows[0].id]),/beberapa pelanggan/);
    const afterFailure = await db.query('SELECT order_id,stage FROM public.crm_opportunities WHERE id=$1',[ambiguous.rows[0].id]);
    assert.equal(afterFailure.rows[0].order_id,null);
    assert.equal(afterFailure.rows[0].stage,'prospect');
  } finally {
    await db.close();
  }
});

test('Inbox read markers: unread counts only inbound messages after the reader marker',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
    `);
    for (const file of ['20261007021037_crm_core.sql','20261008103950_crm_conversation_reads.sql'])
      await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));

    const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
    await db.exec(`INSERT INTO public.app_users(id,role,active) VALUES ('${A}','cs',true),('${B}','cs',true)`);
    const conv=(await db.query("INSERT INTO public.crm_conversations(phone_norm) VALUES ('6281800000001') RETURNING id")).rows[0].id;
    const quiet=(await db.query("INSERT INTO public.crm_conversations(phone_norm,updated_at) VALUES ('6281800000002',now()-interval '3 days') RETURNING id")).rows[0].id;
    await db.query(`INSERT INTO public.crm_messages(conversation_id,direction,body,status,created_at) VALUES
      ($1,'inbound','halo','received',now()-interval '3 hours'),
      ($1,'outbound','siap kak','sent',now()-interval '2 hours'),
      ($1,'inbound','harga?','received',now()-interval '1 hour')`,[conv]);
    await db.query(`INSERT INTO public.crm_conversation_reads(conversation_id,user_id,last_read_at) VALUES ($1,$2,now()-interval '150 minutes')`,[conv,A]);

    const forA=(await db.query('SELECT * FROM public.crm_inbox_list($1)',[A])).rows;
    assert.deepEqual(forA.map(r=>r.id),[conv,quiet],'latest message first, empty conversation last');
    assert.equal(forA[0].unread,1);
    assert.equal(forA[0].last_body,'harga?');
    assert.equal(forA[0].last_direction,'inbound');
    assert.equal(forA[1].unread,0);
    assert.equal(forA[1].last_body,null);
    const forB=(await db.query('SELECT unread FROM public.crm_inbox_list($1) WHERE id=$2',[B,conv])).rows;
    assert.equal(forB[0].unread,2,'no marker: every inbound message is unread');

    const access=await db.query("SELECT has_table_privilege('authenticated','public.crm_conversation_reads','SELECT') AS t, has_function_privilege('anon','public.crm_inbox_list(uuid,integer)','EXECUTE') AS f");
    assert.equal(access.rows[0].t,false);
    assert.equal(access.rows[0].f,false);
    await db.query(`DELETE FROM public.crm_conversations WHERE id=$1`,[conv]);
    const left=await db.query('SELECT count(*)::integer AS n FROM public.crm_conversation_reads');
    assert.equal(left.rows[0].n,0,'markers cascade with their conversation');
  } finally {
    await db.close();
  }
});

test('Quick replies: shortcut format and uniqueness are enforced by the database',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
    `);
    for (const file of ['20261007021037_crm_core.sql','20261008104009_crm_quick_replies.sql'])
      await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    await db.exec("INSERT INTO public.crm_quick_replies(shortcut,body) VALUES ('harga','Mulai Rp 1.450.000')");
    await assert.rejects(db.exec("INSERT INTO public.crm_quick_replies(shortcut,body) VALUES ('harga','lagi')"),/duplicate key/);
    await assert.rejects(db.exec("INSERT INTO public.crm_quick_replies(shortcut,body) VALUES ('Ada Spasi','x')"),/check constraint/);
    await assert.rejects(db.exec("INSERT INTO public.crm_quick_replies(shortcut,body) VALUES ('kosong','   ')"),/check constraint/);
    const access=await db.query("SELECT has_table_privilege('authenticated','public.crm_quick_replies','SELECT') AS t");
    assert.equal(access.rows[0].t,false);
  } finally {
    await db.close();
  }
});

test('Opportunity details: nullable columns, source whitelist, idempotent re-run',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261007021037_crm_core.sql', import.meta.url), 'utf8'));
    await db.exec("INSERT INTO public.crm_opportunities(phone_norm,title) VALUES ('6281800000001','Lama')");
    const details = await readFile(new URL('../../supabase/migrations/20261008104036_crm_opportunity_details.sql', import.meta.url), 'utf8');
    await db.exec(details);
    const old = await db.query("SELECT source,lost_reason,expected_close_date FROM public.crm_opportunities WHERE title='Lama'");
    assert.deepEqual(old.rows[0],{source:null,lost_reason:null,expected_close_date:null});
    await db.exec("INSERT INTO public.crm_opportunities(phone_norm,title,source,expected_close_date) VALUES ('6281800000002','Baru','instagram','2026-11-01')");
    await assert.rejects(db.exec("INSERT INTO public.crm_opportunities(phone_norm,title,source) VALUES ('6281800000003','X','koran')"),/check constraint/);
    await db.exec(details); // a second apply must be a no-op, not an error
  } finally {
    await db.close();
  }
});

test('Inbox triage: waiting_since, derived-state columns, closed cap, idempotent re-run',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
      CREATE TABLE public.settings(id integer PRIMARY KEY DEFAULT 1, payroll_workdays_per_week integer NOT NULL DEFAULT 6);
      INSERT INTO public.settings(id) VALUES (1);
    `);
    for (const file of ['20261007021037_crm_core.sql','20261008103950_crm_conversation_reads.sql'])
      await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    const triage = await readFile(new URL('../../supabase/migrations/20261008174245_crm_inbox_triase.sql', import.meta.url), 'utf8');
    await db.exec(triage);
    const since1 = (await db.query("SELECT crm_policy->>'sla_since' AS s FROM public.settings")).rows[0].s;
    await db.exec(triage);
    assert.equal((await db.query("SELECT crm_policy->>'sla_since' AS s FROM public.settings")).rows[0].s, since1, 're-run keeps the original sla_since');

    const A='11111111-1111-4111-8111-111111111111';
    await db.exec(`INSERT INTO public.app_users(id,role,active) VALUES ('${A}','cs',true)`);
    const conv=(await db.query("INSERT INTO public.crm_conversations(phone_norm) VALUES ('6281800000001') RETURNING id")).rows[0].id;
    const at=(m)=>`now()-interval '${m} minutes'`;
    await db.query(`INSERT INTO public.crm_messages(conversation_id,direction,body,status,created_at) VALUES
      ($1,'inbound','halo','received',${at(50)}),($1,'outbound','siap','sent',${at(40)}),
      ($1,'inbound','harga?','received',${at(30)}),($1,'inbound','kak?','received',${at(20)})`,[conv]);
    const list=async(closed=100)=>(await db.query('SELECT public.crm_inbox_list_v2($1,$2) AS j',[A,closed])).rows[0].j;
    const minutesAgo=(iso)=>Math.round((Date.now()-Date.parse(iso))/60e3);
    let row=(await list())[0];
    assert.equal(minutesAgo(row.waiting_since),30,'oldest unanswered inbound after the last outbound');
    assert.equal(minutesAgo(row.last_inbound_at),20);
    assert.equal(minutesAgo(row.last_outbound_at),40);
    assert.equal(row.unread,3);
    for (const k of ['handled_at','waiting_customer_at','snoozed_until','snoozed_at','assigned_at']) assert.ok(k in row,`${k} rides along via to_jsonb`);

    await db.query(`UPDATE public.crm_conversations SET handled_at=${at(10)} WHERE id=$1`,[conv]);
    row=(await list())[0];
    assert.equal(row.waiting_since,null,'"sudah dibalas di HP" closes the turn without an outbound message');
    await db.query(`INSERT INTO public.crm_messages(conversation_id,direction,body,status,created_at) VALUES ($1,'inbound','lagi','received',${at(5)})`,[conv]);
    assert.equal(minutesAgo((await list())[0].waiting_since),5,'a new inbound opens a new turn');

    const closed=(await db.query("INSERT INTO public.crm_conversations(phone_norm,status) VALUES ('6281800000002','closed') RETURNING id")).rows[0].id;
    assert.deepEqual((await list()).map(r=>r.id).sort(),[conv,closed].sort());
    assert.deepEqual((await list(0)).map(r=>r.id),[conv],'open chats are never capped; closed ones are');

    const access=await db.query("SELECT has_table_privilege('authenticated','public.crm_assignment','SELECT') AS t, has_function_privilege('anon','public.crm_inbox_list_v2(uuid,integer)','EXECUTE') AS f");
    assert.equal(access.rows[0].t,false);
    assert.equal(access.rows[0].f,false);
    assert.equal((await db.query("SELECT to_regclass('public.crm_notes_conversation_idx') AS i")).rows[0].i,'crm_notes_conversation_idx');
  } finally {
    await db.close();
  }
});

test('Inbox collaboration: mentions default, set-based label RPC, idempotent re-run',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261007021037_crm_core.sql', import.meta.url), 'utf8'));
    const collab = await readFile(new URL('../../supabase/migrations/20261009000018_crm_inbox_kolaborasi.sql', import.meta.url), 'utf8');
    await db.exec(collab);
    await db.exec(collab);

    const a=(await db.query("INSERT INTO public.crm_conversations(phone_norm,labels) VALUES ('6281800000001','{neon,prioritas}') RETURNING id")).rows[0].id;
    const b=(await db.query("INSERT INTO public.crm_conversations(phone_norm,labels) VALUES ('6281800000002','{}') RETURNING id")).rows[0].id;
    const c=(await db.query("INSERT INTO public.crm_conversations(phone_norm,labels) VALUES ('6281800000003','{lain}') RETURNING id")).rows[0].id;
    const note=(await db.query("INSERT INTO public.crm_notes(conversation_id,body) VALUES ($1,'tanpa mention') RETURNING mentions",[a])).rows[0];
    assert.deepEqual(note.mentions,[],'old inserts without the column get an empty list');

    const labels=async(id)=>(await db.query('SELECT labels FROM public.crm_conversations WHERE id=$1',[id])).rows[0].labels;
    const n=(await db.query("SELECT public.crm_conversation_labels($1::uuid[],'{vip,neon}','{prioritas}') AS n",[[a,b]])).rows[0].n;
    assert.equal(n,2);
    assert.deepEqual(await labels(a),['neon','vip'],'existing order kept, duplicate dropped, removal applied');
    assert.deepEqual(await labels(b),['vip','neon']);
    assert.deepEqual(await labels(c),['lain'],'chats outside p_ids untouched');

    const many=Array.from({length:15},(_,i)=>`l${i}`);
    await db.query("SELECT public.crm_conversation_labels($1::uuid[],$2::text[],'{}')",[[c],many]);
    assert.equal((await labels(c)).length,12,'capped at 12 like a single-chat PATCH');
    assert.equal((await labels(c))[0],'lain');

    const access=await db.query("SELECT has_function_privilege('authenticated','public.crm_conversation_labels(uuid[],text[],text[])','EXECUTE') AS f");
    assert.equal(access.rows[0].f,false);
  } finally {
    await db.close();
  }
});

test('Inbox search: prefix AND match over messages + notes, marked snippets, special characters stay data',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261007021037_crm_core.sql', import.meta.url), 'utf8'));
    const search = await readFile(new URL('../../supabase/migrations/20261009001932_crm_inbox_cari.sql', import.meta.url), 'utf8');
    await db.exec(search);
    await db.exec(search);

    const conv=(await db.query("INSERT INTO public.crm_conversations(phone_norm) VALUES ('6281800000001') RETURNING id")).rows[0].id;
    await db.query(`INSERT INTO public.crm_messages(conversation_id,direction,body,status,created_at) VALUES
      ($1,'inbound','Kak, harga neon box akrilik 2 sisi berapa?','received',now()-interval '2 hours'),
      ($1,'inbound','Oke ditunggu ya','received',now()-interval '1 hour'),
      ($1,'inbound','<img src=x onerror=alert(1)> akrilik','received',now()-interval '30 minutes')`,[conv]);
    await db.query(`INSERT INTO public.crm_notes(conversation_id,body) VALUES ($1,'Customer minta Neon flex, cek stok akrilik bening')`,[conv]);
    const run=async(terms,limit=30)=>(await db.query('SELECT public.crm_search($1::text[],$2) AS j',[terms,limit])).rows[0].j;

    const hits=await run(['akri']);
    assert.equal(hits.length,3,'prefix match across messages and notes');
    assert.deepEqual(hits.map(h=>h.kind),['note','message','message'],'newest first');
    assert.equal(hits[0].phone_norm,'6281800000001');
    assert.ok(hits.every(h=>/\u0002akrilik\u0003/i.test(h.snippet)),'match marked with control characters, not HTML');
    assert.ok(hits.some(h=>h.snippet.includes('onerror=alert(1)>')),'message text comes back as plain, unescaped data (rendered via textContent)');
    assert.equal((await run(['neon','box'])).length,1,'all terms required');
    assert.equal((await run(['NEON'])).length,2,'case-insensitive');
    assert.equal((await run(['akrilik'],1)).length,1,'limit honoured');
    assert.deepEqual(await run([]),[]);
    assert.deepEqual((await db.query('SELECT public.crm_search(p_limit => 1) AS j')).rows[0].j,[],'feature probe: no terms → []');
    assert.ok(Array.isArray(await run(["o'neil & | ! :* (x)"])),'operators inside a term never break the query');

    await db.exec('SET enable_seqscan = off');
    const plan=(await db.query(`EXPLAIN SELECT id FROM public.crm_messages WHERE to_tsvector('simple', coalesce(body,'')) @@ to_tsquery('simple','akri:*')`)).rows.map(r=>Object.values(r)[0]).join('\n');
    assert.match(plan,/crm_messages_body_fts/,'GIN index usable');
    const access=await db.query("SELECT has_function_privilege('anon','public.crm_search(text[],integer)','EXECUTE') AS f");
    assert.equal(access.rows[0].f,false);
  } finally {
    await db.close();
  }
});

test('AI runs: append-only for the Worker, constrained values, idempotent re-run',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; -- seperti Supabase
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
      -- Supabase memberi service_role semua hak pada tabel baru; migrasi harus mencabutnya.
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
      GRANT USAGE ON SCHEMA public TO service_role;
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261007021037_crm_core.sql', import.meta.url), 'utf8'));
    const ai = await readFile(new URL('../../supabase/migrations/20261009091022_crm_inbox_ai.sql', import.meta.url), 'utf8');
    await db.exec(ai);
    await db.exec(ai);

    const user='11111111-1111-4111-8111-111111111111', hash='a'.repeat(64);
    await db.query("INSERT INTO public.app_users(id,role,active) VALUES ($1,'cs',true)",[user]);
    const conv=(await db.query("INSERT INTO public.crm_conversations(phone_norm) VALUES ('6281800000001') RETURNING id")).rows[0].id;

    await db.exec('SET ROLE service_role');
    const row=(await db.query(`INSERT INTO public.crm_ai_runs(user_id,conversation_id,task,source,input_hash,status,result,model,input_tokens,output_tokens,cost_usd)
      VALUES ($1,$2,'ringkas','conversation',$3,'ok','{"ringkasan":"x"}','claude-opus-5-5',1200,300,0.0108) RETURNING id,fallback,cache_read_tokens`,[user,conv,hash])).rows[0];
    assert.equal(row.fallback,false); assert.equal(row.cache_read_tokens,0);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.crm_ai_runs')).rows[0].n,1,'Worker can read its runs (cache + limits)');
    await assert.rejects(db.query("UPDATE public.crm_ai_runs SET cost_usd=0"),/permission denied/,'cost/audit rows cannot be rewritten');
    await assert.rejects(db.query('DELETE FROM public.crm_ai_runs'),/permission denied/);
    await db.exec('RESET ROLE');

    await assert.rejects(db.query(`INSERT INTO public.crm_ai_runs(user_id,task,source,input_hash,status,model) VALUES ($1,'puisi','paste',$2,'ok','m')`,[user,hash]),/check/i);
    await assert.rejects(db.query(`INSERT INTO public.crm_ai_runs(user_id,task,source,input_hash,status,model) VALUES ($1,'balas','paste','pendek','ok','m')`,[user]),/check/i);
    await db.query(`INSERT INTO public.crm_ai_runs(user_id,task,source,input_hash,status,model) VALUES ($1,'ekstrak','paste',$2,'refusal','m')`,[user,hash]);
    await db.query('DELETE FROM public.crm_conversations WHERE id=$1',[conv]);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.crm_ai_runs WHERE conversation_id IS NULL")).rows[0].n,2,'deleting a chat keeps its cost rows');

    const access=await db.query("SELECT has_table_privilege('anon','public.crm_ai_runs','SELECT') AS a, has_table_privilege('authenticated','public.crm_ai_runs','INSERT') AS b");
    assert.deepEqual(access.rows[0],{a:false,b:false});
  } finally {
    await db.close();
  }
});

test('WhatsApp history import: new chats arrive handled and read, Kirimi duplicates skipped, re-run is a no-op',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
      CREATE TABLE public.settings(id integer PRIMARY KEY DEFAULT 1, payroll_workdays_per_week integer NOT NULL DEFAULT 6);
      INSERT INTO public.settings(id) VALUES (1);
    `);
    for (const file of ['20261007021037_crm_core.sql','20261008103950_crm_conversation_reads.sql','20261008174245_crm_inbox_triase.sql',
      '20261012100336_crm_wa_name.sql','20261013081330_crm_import_wa_history.sql'])
      await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    const A='11111111-1111-4111-8111-111111111111', GHOST='99999999-9999-4999-8999-999999999999';
    await db.exec(`INSERT INTO public.app_users(id,role,active) VALUES ('${A}','cs',true)`);
    const W=(n)=>`wamid.HBgMNjI4NTU1NTU1NTU1NRUCABIYFjNFQjB${String(n).padStart(4,'0')}QUJDREVGMTIzNDU2Nzg5MAA=`;
    const P1='6281200000001', P2='6281200000002', P3='6281200000003';
    // Chat yang sudah ada (masuk lewat Kirimi kemarin), sudah bernama dan sudah dibaca A.
    const x=(await db.query(`INSERT INTO public.crm_conversations(phone_norm,wa_name,last_message_at) VALUES ($1,'Nama WA',now()-interval '1 hour') RETURNING id`,[P1])).rows[0].id;
    await db.query(`INSERT INTO public.crm_messages(conversation_id,provider_message_id,direction,kind,body,status,created_at) VALUES ($1,$2,'inbound','text','halo','received',now()-interval '1 hour')`,[x,`kirimi-waba:${W(1)}`]);
    const ago=(h)=>new Date(Date.now()-h*3600e3).toISOString();
    const row=(phone,n,direction,h,extra={})=>({ phone, wamid:W(n), direction, kind:'text', body:`m${n}`, status:direction==='inbound'?'received':'read', created_at:ago(h), payload:{ provider:direction==='inbound'?'wa_history':'wa_app', history:true }, ...extra });
    const rows=[row(P1,1,'inbound',1), row(P1,2,'outbound',30),
      row(P2,3,'inbound',240), row(P2,4,'outbound',239),
      row(P3,5,'inbound',2),
      row('0812000',6,'inbound',2), row(P3,7,'sideways',2)];
    const run=async(args)=>(await db.query('SELECT public.crm_import_wa_history($1::jsonb,$2::uuid[],$3::jsonb) AS r',args)).rows[0].r;
    const first=await run([JSON.stringify(rows),[A,GHOST],JSON.stringify({[P1]:'Kontak HP',[P2]:'Toko Lama'})]);
    assert.deepEqual(first,{ rows:5, conversations_new:2, messages_inserted:4, names_set:1 });
    const conv=async(phone)=>(await db.query('SELECT status,wa_name,handled_at,last_message_at FROM public.crm_conversations WHERE phone_norm=$1',[phone])).rows[0];
    const p2=await conv(P2), p3=await conv(P3), p1=await conv(P1);
    assert.equal(p2.status,'closed','> 3 days quiet → Selesai');
    assert.equal(p3.status,'open');
    assert.equal(new Date(p2.handled_at).getTime(),new Date(p2.last_message_at).getTime(),'handled at its last message → never "Perlu dibalas"');
    assert.ok(Math.abs(new Date(p2.last_message_at).getTime()-(Date.now()-239*3600e3))<5000,'last_message_at = newest imported message');
    assert.equal(p2.wa_name,'Toko Lama');
    assert.equal(p1.wa_name,'Nama WA','existing name kept');
    const reads=(await db.query('SELECT user_id FROM public.crm_conversation_reads ORDER BY user_id')).rows.map(r=>r.user_id);
    assert.deepEqual(reads,[A,A],'read markers only for real users, only on chats the import created');
    const list=(await db.query('SELECT public.crm_inbox_list_v2($1,100) AS j',[A])).rows[0].j;
    const imported=list.find(r=>r.phone_norm===P3);
    assert.deepEqual([imported.waiting_since,imported.unread],[null,0],'not "Perlu dibalas", nothing unread');
    assert.equal((await db.query(`SELECT count(*)::integer AS n FROM public.crm_messages WHERE provider_message_id LIKE '%${W(1)}'`)).rows[0].n,1,'Kirimi copy not duplicated');
    assert.deepEqual(await run([JSON.stringify(rows),[A],'{}']),{ rows:5, conversations_new:0, messages_inserted:0, names_set:0 });
    const access=await db.query("SELECT has_function_privilege('anon','public.crm_import_wa_history(jsonb,uuid[],jsonb)','EXECUTE') AS a, has_function_privilege('authenticated','public.crm_import_wa_history(jsonb,uuid[],jsonb)','EXECUTE') AS b");
    assert.deepEqual(access.rows[0],{a:false,b:false});
  } finally {
    await db.close();
  }
});

test('Short download links: 10-character codes only, gone with their attachment, invisible to anon',async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, telepon text, email text, created_at timestamptz DEFAULT now());
      CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, whatsapp text NOT NULL, brief text, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text UNIQUE NOT NULL, customer_id uuid, customer_nama text, status text, order_type text, catatan text);
      CREATE TABLE public.app_users(id uuid PRIMARY KEY, role text, active boolean);
      CREATE TABLE public.roles(nama text, kind text, permissions jsonb);
    `);
    for (const file of ['20261007021037_crm_core.sql','20261013135330_crm_file_links.sql'])
      await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    const conv=(await db.query(`INSERT INTO public.crm_conversations(phone_norm) VALUES ('6281200000001') RETURNING id`)).rows[0].id;
    const att=(await db.query(`INSERT INTO public.crm_attachments(conversation_id,object_key,filename,mime_type,byte_size) VALUES ($1,'crm/x','desain.cdr','application/octet-stream',4194304) RETURNING id`,[conv])).rows[0].id;
    const add=(code)=>db.query(`INSERT INTO public.crm_file_links(code,attachment_id,expires_at) VALUES ($1,$2,now()+interval '7 days')`,[code,att]);
    await add('k7Qx2mPa9Z');
    for (const bad of ['short','k7Qx2mPa9Z0','k7Qx2mPa9-','k7Qx2mPa9 ']) await assert.rejects(add(bad),/check/i,bad);
    await assert.rejects(add('k7Qx2mPa9Z'),/duplicate|unique/i);
    await db.query('DELETE FROM public.crm_attachments WHERE id=$1',[att]);
    assert.equal((await db.query('SELECT count(*)::integer AS n FROM public.crm_file_links')).rows[0].n,0,'link removed with its attachment');
    const access=await db.query("SELECT has_table_privilege('anon','public.crm_file_links','SELECT') AS a, has_table_privilege('authenticated','public.crm_file_links','INSERT') AS b");
    assert.deepEqual(access.rows[0],{a:false,b:false});
    await db.exec(await readFile(new URL('../../supabase/migrations/20261013135330_crm_file_links.sql', import.meta.url), 'utf8')); // ulang = aman
  } finally {
    await db.close();
  }
});
