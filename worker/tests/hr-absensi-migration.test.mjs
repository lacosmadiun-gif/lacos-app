import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261009130000_hr_absensi_celah.sql', import.meta.url), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Bentuk produksi per 9 Okt 2026: 3 perangkat agent (2 punya riwayat sync), 1 pendaftaran ADMS
// pending, 1 namespace impor XLS; role "Customer Service" (kind cs) tanpa izin absensi.
async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE TABLE public.roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL UNIQUE,
      permissions jsonb NOT NULL DEFAULT '[]', is_system boolean DEFAULT false, created_at timestamptz DEFAULT now(), kind text);
    CREATE TABLE public.settings(id int PRIMARY KEY, attendance_start_time time DEFAULT '08:00');
    INSERT INTO public.settings(id) VALUES (1);
    CREATE TABLE public.attendance_devices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, agent_device_id text UNIQUE NOT NULL,
      connection_type text NOT NULL DEFAULT 'lan', ip text NOT NULL DEFAULT '', port int DEFAULT 4370, status text, created_at timestamptz DEFAULT now());
    CREATE TABLE public.attendance_sync_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), device_id uuid, agent_device_id text, log_count int);
    CREATE TABLE public.attendance_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), agent_device_id text, device_user_id text,
      app_user_id uuid, employee_id uuid, punch_time timestamptz, punch text, status text);
    INSERT INTO public.roles(id, nama, permissions, kind) VALUES
      ('${uid(1)}', 'Admin', '["all"]', 'admin'),
      ('${uid(2)}', 'Customer Service', '["crm:view","penjualan"]', 'cs'),
      ('${uid(3)}', 'Designer', '["timeline:view"]', 'design'),
      ('${uid(4)}', 'CS Senior', '["absensi"]', 'cs');
    INSERT INTO public.attendance_devices(id, name, agent_device_id, status) VALUES
      ('${uid(11)}', 'ZKTeco Kantor', 'zkteco-a60b', 'online'),
      ('${uid(12)}', 'ZKTeco Wi-Fi Kantor', 'ZKT-LOCAL-01', 'online'),
      ('${uid(13)}', 'ZKTeco TEST123', 'TEST123', 'online'),
      ('${uid(14)}', 'ZKTeco PROBE', 'PROBE-NONEXIST', 'pending'),
      ('${uid(15)}', 'ZKTeco XLS Import', 'zkteco-xls-import', 'online');
    INSERT INTO public.attendance_sync_runs(device_id, agent_device_id, log_count) VALUES
      ('${uid(11)}', 'zkteco-a60b', 0), (NULL, 'ZKT-LOCAL-01', 0);
    INSERT INTO public.attendance_logs(employee_id, app_user_id, punch_time) VALUES
      ('${uid(21)}', NULL, '2026-10-01 00:30:00+00'),
      ('${uid(21)}', NULL, '2026-09-30 17:30:00+00'),   -- 1 Okt 00:30 WIB → tetap 1 Okt
      ('${uid(21)}', NULL, '2026-09-29 16:59:00+00'),   -- 29 Sep 23:59 WIB
      ('${uid(22)}', NULL, '2026-10-05 01:00:00+00'),
      (NULL, '${uid(31)}', '2026-09-15 01:00:00+00');
  `);
  return d;
}
const one = async (d, sql) => (await d.query(sql)).rows[0];

test('migrasi HR absensi: sumber perangkat, jam pulang, tap pertama, izin impor CS', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    const src = Object.fromEntries((await d.query('SELECT agent_device_id, source FROM public.attendance_devices')).rows.map(r => [r.agent_device_id, r.source]));
    assert.deepEqual(src, { 'zkteco-a60b': 'agent', 'ZKT-LOCAL-01': 'agent', TEST123: null, 'PROBE-NONEXIST': 'adms', 'zkteco-xls-import': 'xls' });
    await assert.rejects(d.query(`UPDATE public.attendance_devices SET source = 'lain' WHERE agent_device_id = 'TEST123'`), /attendance_devices_source_check/);

    assert.equal((await one(d, 'SELECT attendance_end_time FROM public.settings WHERE id = 1')).attendance_end_time, null);

    const first = (await one(d, 'SELECT public.hr_attendance_first_tap() AS f')).f;
    assert.deepEqual(first, {
      employees: { [uid(21)]: '2026-09-29', [uid(22)]: '2026-10-05' },
      users: { [uid(31)]: '2026-09-15' },
    });
    assert.equal((await one(d, `SELECT has_function_privilege('anon', 'public.hr_attendance_first_tap()', 'EXECUTE') AS a`)).a, false);

    const perms = Object.fromEntries((await d.query('SELECT nama, permissions FROM public.roles')).rows.map(r => [r.nama, r.permissions]));
    assert.deepEqual(perms['Customer Service'], ['crm:view', 'penjualan', 'absensi:import']);
    assert.deepEqual(perms['CS Senior'], ['absensi'], 'izin modul penuh tidak ditambah');
    assert.deepEqual(perms.Designer, ['timeline:view']);
    const arsip = (await d.query('SELECT nama, permissions FROM public.roles_izin_arsip_20261009')).rows;
    assert.deepEqual(arsip, [{ nama: 'Customer Service', permissions: ['crm:view', 'penjualan'] }]);
    assert.equal((await one(d, `SELECT has_table_privilege('anon', 'public.roles_izin_arsip_20261009', 'SELECT') AS a`)).a, false);

    // Dijalankan ulang: tidak ada yang berubah, verifikasi tetap lolos
    await d.exec(SQL);
    assert.equal((await one(d, 'SELECT count(*)::int n FROM public.roles_izin_arsip_20261009')).n, 1);
    assert.deepEqual((await one(d, `SELECT permissions FROM public.roles WHERE nama = 'Customer Service'`)).permissions, ['crm:view', 'penjualan', 'absensi:import']);
  } finally {
    await d.close();
  }
});

test('migrasi HR absensi: tanpa log absensi → fungsi mengembalikan objek kosong', async () => {
  const d = await db();
  try {
    await d.exec('TRUNCATE public.attendance_logs');
    await d.exec(SQL);
    assert.deepEqual((await one(d, 'SELECT public.hr_attendance_first_tap() AS f')).f, { employees: {}, users: {} });
  } finally {
    await d.close();
  }
});
