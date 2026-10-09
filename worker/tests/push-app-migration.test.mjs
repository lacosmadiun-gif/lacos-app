import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const mig = name => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const CREATE = await mig('20260707110000_create_push_subscriptions.sql');
const SQL = await mig('20261009094938_push_subscriptions_app.sql');
const USER = '00000000-0000-4000-8000-000000000901';

test('migrasi push_subscriptions.app: kolom nullable, hanya erp/crm, baris lama utuh, bisa diulang', async () => {
  const d = new PGlite();
  try {
    await d.exec(`CREATE TABLE public.app_users(id uuid PRIMARY KEY); INSERT INTO public.app_users VALUES ('${USER}');`);
    await d.exec(CREATE);
    // Baris dari klien lama — sudah ada sebelum migrasi
    await d.query(`INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES ($1,'https://push.test/lama','p','a')`, [USER]);
    await d.exec(SQL);
    await d.exec(SQL);
    const { rows: [lama] } = await d.query(`SELECT app FROM push_subscriptions WHERE endpoint = 'https://push.test/lama'`);
    assert.equal(lama.app, null);
    // Insert klien lama (tanpa kolom app) tetap diterima — worker yang sedang online tidak terganggu
    await d.query(`INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES ($1,'https://push.test/2','p','a')`, [USER]);
    await d.query(`INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,app) VALUES ($1,'https://push.test/3','p','a','crm')`, [USER]);
    // Upsert per endpoint yang tidak mengirim app → tanda yang sudah ada tidak terhapus
    await d.query(`INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES ($1,'https://push.test/3','p2','a2')
      ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`, [USER]);
    const { rows: [tiga] } = await d.query(`SELECT app, p256dh FROM push_subscriptions WHERE endpoint = 'https://push.test/3'`);
    assert.deepEqual(tiga, { app: 'crm', p256dh: 'p2' });
    await assert.rejects(d.query(`INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,app) VALUES ($1,'https://push.test/4','p','a','cms')`, [USER]),
      /push_subscriptions_app_check/);
  } finally {
    await d.close();
  }
});
