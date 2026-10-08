import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SKEMA = await readFile(new URL('../../supabase/migrations/20261008154500_notification_reads.sql', import.meta.url), 'utf8');

const R = { admin: 'a0000000-0000-4000-8000-000000000001', design: 'a0000000-0000-4000-8000-000000000002', production: 'a0000000-0000-4000-8000-000000000003', mkt: 'a0000000-0000-4000-8000-000000000004' };
const U = {
  admin: 'b0000000-0000-4000-8000-000000000001',
  designer: 'b0000000-0000-4000-8000-000000000002',
  designerOff: 'b0000000-0000-4000-8000-000000000003',
  prod: 'b0000000-0000-4000-8000-000000000004',
  mkt: 'b0000000-0000-4000-8000-000000000005',
};

// Bentuk produksi: roles.nama bebas ("Designer"), kind = kunci stabil; permissions jsonb.
async function dbDasar() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.roles(id uuid PRIMARY KEY, nama text, permissions jsonb, kind text);
    CREATE TABLE public.app_users(id uuid PRIMARY KEY, nama text, role text, role_id uuid REFERENCES public.roles(id), active boolean DEFAULT true);
    CREATE TABLE public.notifications(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid REFERENCES public.app_users(id) ON DELETE CASCADE,
      role_tag text, title text NOT NULL, body text NOT NULL, type text NOT NULL DEFAULT 'order', ref_id text, read boolean DEFAULT false, created_at timestamptz DEFAULT now());
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    INSERT INTO public.roles VALUES
      ('${R.admin}','Admin','["all"]','admin'),
      ('${R.design}','Designer','["timeline:view"]','design'),
      ('${R.production}','Production','["timeline"]','production'),
      ('${R.mkt}','Digital Marketing','["marketing:view"]',NULL);
    INSERT INTO public.app_users VALUES
      ('${U.admin}','Admin','Admin','${R.admin}',true),
      ('${U.designer}','Desi','design','${R.design}',true),
      ('${U.designerOff}','Lama','design','${R.design}',false),
      ('${U.prod}','Pras','Production','${R.production}',true),
      ('${U.mkt}','Mita','dgmarketing','${R.mkt}',true);
  `);
  return db;
}

const notif = async (db, { roleTag = null, userId = null, hariLalu, read = false, type = 'order' }) =>
  (await db.query(
    `INSERT INTO public.notifications(user_id, role_tag, title, body, type, read, created_at)
     VALUES ($1,$2,'t','b',$3,$4, now() - make_interval(days => $5)) RETURNING id`,
    [userId, roleTag, type, read, hariLalu],
  )).rows[0].id;

const pembaca = async (db, id) =>
  (await db.query('SELECT user_id FROM public.notification_reads WHERE notification_id = $1 ORDER BY user_id', [id])).rows.map(r => r.user_id);

test('migrasi notification_reads: seed > 7 hari per user yang melihat, sisanya belum dibaca', async () => {
  const db = await dbDasar();
  try {
    const lamaDesign = await notif(db, { roleTag: 'design', hariLalu: 30 });
    const baruDesign = await notif(db, { roleTag: 'design', hariLalu: 2 });
    const baruDibacaAdmin = await notif(db, { roleTag: 'production', hariLalu: 1, read: true });
    const lamaProduksi = await notif(db, { roleTag: 'production', hariLalu: 10 });
    const pribadi = await notif(db, { userId: U.designer, hariLalu: 40, type: 'crm_followup' });

    await db.exec(SKEMA);

    // Lama → dibaca oleh peran yang dituju + admin; user nonaktif & peran lain tidak.
    assert.deepEqual(await pembaca(db, lamaDesign), [U.admin, U.designer]);
    assert.deepEqual(await pembaca(db, lamaProduksi), [U.admin, U.prod]);
    // 7 hari terakhir tetap belum dibaca bagi peran yang dituju.
    assert.deepEqual(await pembaca(db, baruDesign), []);
    // Flag lama read=true adalah bacaan Admin — hanya Admin yang mewarisinya.
    assert.deepEqual(await pembaca(db, baruDibacaAdmin), [U.admin]);
    // Baris pribadi tetap memakai kolom read, tidak di-seed.
    assert.deepEqual(await pembaca(db, pribadi), []);

    const akses = await db.query(`SELECT has_table_privilege('anon','public.notification_reads','SELECT') a,
      has_table_privilege('authenticated','public.notification_reads','INSERT') b,
      has_table_privilege('service_role','public.notification_reads','INSERT') c,
      (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.notification_reads'::regclass) rls`);
    assert.deepEqual(akses.rows[0], { a: false, b: false, c: true, rls: true });

    // Hapus notifikasi / user → bacaannya ikut terhapus.
    await db.query('DELETE FROM public.notifications WHERE id = $1', [lamaDesign]);
    assert.deepEqual(await pembaca(db, lamaDesign), []);
    await db.query('DELETE FROM public.app_users WHERE id = $1', [U.prod]);
    assert.deepEqual(await pembaca(db, lamaProduksi), [U.admin]);
  } finally {
    await db.close();
  }
});

test('migrasi notification_reads: tabel notifikasi kosong tetap jalan', async () => {
  const db = await dbDasar();
  try {
    await db.exec(SKEMA);
    const n = await db.query('SELECT count(*)::int n FROM public.notification_reads');
    assert.equal(n.rows[0].n, 0);
  } finally {
    await db.close();
  }
});
