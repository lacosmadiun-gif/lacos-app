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
    for (const file of ['20261007021037_crm_core.sql','20261008060000_crm_conversation_reads.sql'])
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
    for (const file of ['20261007021037_crm_core.sql','20261008070000_crm_quick_replies.sql'])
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
    const details = await readFile(new URL('../../supabase/migrations/20261008080000_crm_opportunity_details.sql', import.meta.url), 'utf8');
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
