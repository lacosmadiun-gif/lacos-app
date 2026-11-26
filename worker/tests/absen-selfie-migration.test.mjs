import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261126080000_absen_selfie.sql', import.meta.url), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const one = async (d, s) => (await d.query(s)).rows[0];

async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.app_users(id uuid PRIMARY KEY, nama text);
    CREATE TABLE public.employee_profiles(id uuid PRIMARY KEY, nama text);
    CREATE TABLE public.attendance_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), agent_device_id text NOT NULL,
      device_user_id text NOT NULL, punch_time timestamptz NOT NULL, employee_id uuid);
    CREATE TABLE public.settings(id int PRIMARY KEY, margin int);
    INSERT INTO public.settings VALUES (1, 20);
    INSERT INTO public.app_users VALUES ('${uid(1)}', 'Akun');
    INSERT INTO public.employee_profiles VALUES ('${uid(2)}', 'Karyawan Sintetis');
  `);
  return d;
}

test('migrasi absen selfie: tabel privat, FK, CHECK jenis, client_ref unik, aturan bawaan nonaktif, idempoten', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal

    assert.deepEqual((await one(d, 'SELECT attendance_selfie FROM public.settings WHERE id = 1')).attendance_selfie, { aktif: false });
    // Worker lama: insert settings tanpa kolom baru tetap jalan
    await d.query('INSERT INTO public.settings(id, margin) VALUES (2, 10)');

    const log = await one(d, `INSERT INTO public.attendance_logs(agent_device_id, device_user_id, punch_time, employee_id)
      VALUES ('selfie', '${uid(2)}', now(), '${uid(2)}') RETURNING id`);
    const ref = uid(9);
    await d.query(`INSERT INTO public.attendance_selfies(employee_id, app_user_id, log_id, jenis, foto_key, client_ref)
      VALUES ('${uid(2)}', '${uid(1)}', '${log.id}', 'masuk', 'absensi-selfie/2026-11/a.jpg', '${ref}')`);
    await assert.rejects(d.query(`INSERT INTO public.attendance_selfies(employee_id, jenis, client_ref) VALUES ('${uid(2)}', 'pulang', '${ref}')`), /unique|duplicate/i);
    await assert.rejects(d.query(`INSERT INTO public.attendance_selfies(employee_id, jenis) VALUES ('${uid(2)}', 'istirahat')`), /attendance_selfies_jenis_check/);

    // Log dihapus → tautan dikosongkan; akun dihapus → app_user_id kosong; profil dihapus → jejaknya ikut
    await d.query(`DELETE FROM public.attendance_logs WHERE id = '${log.id}'`);
    await d.query(`DELETE FROM public.app_users WHERE id = '${uid(1)}'`);
    const s = await one(d, 'SELECT log_id, app_user_id, wifi_ok, peringatan FROM public.attendance_selfies');
    assert.equal(s.log_id, null);
    assert.equal(s.app_user_id, null);
    assert.equal(s.wifi_ok, false);
    assert.deepEqual(s.peringatan, []);

    await d.query(`INSERT INTO public.attendance_office_networks(jaringan, agent_seen_at) VALUES ('203.0.113.7', now())`);
    await d.query(`INSERT INTO public.attendance_office_networks(jaringan, admin_at) VALUES ('203.0.113.7', now())
      ON CONFLICT (jaringan) DO UPDATE SET admin_at = EXCLUDED.admin_at`);
    const n = await one(d, 'SELECT count(*)::int AS n, bool_and(agent_seen_at IS NOT NULL AND admin_at IS NOT NULL) AS dua FROM public.attendance_office_networks');
    assert.deepEqual(n, { n: 1, dua: true });

    for (const t of ['attendance_selfies', 'attendance_office_networks']) {
      const rls = await one(d, `SELECT relrowsecurity FROM pg_class WHERE relname = '${t}'`);
      assert.equal(rls.relrowsecurity, true, `${t} ber-RLS`);
      const anon = await one(d, `SELECT has_table_privilege('anon', 'public.${t}', 'SELECT') AS boleh`);
      assert.equal(anon.boleh, false, `${t} tidak terbaca anon`);
    }

    await d.query(`DELETE FROM public.employee_profiles WHERE id = '${uid(2)}'`);
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.attendance_selfies')).n, 0);
  } finally {
    await d.close();
  }
});

test('migrasi absen selfie batal kalau ada aturan yang sudah aktif (blok verifikasi)', async () => {
  const d = await db();
  try {
    await d.exec(`ALTER TABLE public.settings ADD COLUMN attendance_selfie jsonb NOT NULL DEFAULT '{"aktif": true}'::jsonb;`);
    await assert.rejects(d.exec(SQL), /tidak boleh aktif/);
  } finally {
    await d.close();
  }
});
