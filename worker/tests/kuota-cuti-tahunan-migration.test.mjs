import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261028104220_kuota_cuti_tahunan.sql', import.meta.url), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows = async (d, s) => (await d.query(s)).rows;

// Data sintetis: karyawan lama bersisa kuota, masuk Maret, masuk tahun depan, pekerja harian,
// sudah keluar, keluar tengah tahun.
async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.employee_profiles(id uuid PRIMARY KEY, nama text, leave_quota int, join_date date, exit_date date,
      daily_rate numeric(14,2), updated_at timestamptz);
    CREATE TABLE public.hr_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity text NOT NULL, entity_id uuid,
      employee_id uuid, action text NOT NULL, actor_id uuid, before jsonb, after jsonb, note text);
    INSERT INTO public.employee_profiles(id, nama, leave_quota, join_date, exit_date, daily_rate) VALUES
      ('${uid(1)}', 'Lama, sisa 2',        2, '2024-01-02', NULL,         NULL),
      ('${uid(2)}', 'Masuk Maret',         3, '2027-03-15', NULL,         NULL),
      ('${uid(3)}', 'Masuk tahun depan',   1, '2028-02-01', NULL,         NULL),
      ('${uid(4)}', 'Harian',              3, '2025-06-01', NULL,         75000),
      ('${uid(5)}', 'Keluar Desember',     1, '2023-01-01', '2026-12-20', NULL),
      ('${uid(6)}', 'Keluar Mei',          0, '2023-01-01', '2027-05-31', NULL),
      ('${uid(7)}', 'Tanpa tanggal masuk', NULL, NULL,      NULL,         NULL),
      ('${uid(8)}', 'Sudah 12',           12, '2020-01-01', NULL,         NULL);
  `);
  return d;
}

test('reset kuota cuti tahunan: 12, sisa hangus, masuk tengah tahun proporsional, harian 0, sekali per tahun', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal

    await assert.rejects(d.query('SELECT public.hr_leave_quota_annual_reset(2026)'), /mulai 2027/);

    const hasil = (await rows(d, 'SELECT public.hr_leave_quota_annual_reset(2027) AS r'))[0].r;
    assert.deepEqual(hasil, { year: 2027, quota: 12, changed: 5 });
    const kuota = Object.fromEntries((await rows(d, 'SELECT nama, leave_quota FROM public.employee_profiles')).map(r => [r.nama, r.leave_quota]));
    assert.deepEqual(kuota, {
      'Lama, sisa 2': 12,            // sisa 2026 hangus, bukan 14
      'Masuk Maret': 10,             // Maret–Desember
      'Masuk tahun depan': 1,        // belum mulai bekerja — tidak disentuh
      Harian: 0,                     // no work no pay
      'Keluar Desember': 1,          // sudah keluar sebelum 2027 — tidak disentuh
      'Keluar Mei': 12,              // masih bekerja di 2027
      'Tanpa tanggal masuk': 12,
      'Sudah 12': 12,                // tidak berubah → tanpa audit
    });

    const audit = await rows(d, "SELECT employee_id, action, before, after, note FROM public.hr_audit_log ORDER BY employee_id");
    assert.equal(audit.length, 5);
    assert.ok(audit.every(a => a.action === 'annual_reset'));
    const lama = audit.find(a => a.employee_id === uid(1));
    assert.deepEqual([lama.before, lama.after], [{ leave_quota: 2 }, { leave_quota: 12, delta: 10 }]);
    assert.match(lama.note, /Kuota cuti 2027: 12 hari — sisa tahun lalu hangus/);

    // Panggilan kedua (cron tiap 5 menit sepanjang Januari) dilewati — kuota yang sudah dipakai tidak dipulihkan
    await d.query(`UPDATE public.employee_profiles SET leave_quota = 9 WHERE id = '${uid(1)}'`);
    assert.deepEqual((await rows(d, 'SELECT public.hr_leave_quota_annual_reset(2027) AS r'))[0].r, { year: 2027, skipped: true });
    assert.equal((await rows(d, `SELECT leave_quota FROM public.employee_profiles WHERE id = '${uid(1)}'`))[0].leave_quota, 9);
    assert.equal((await rows(d, 'SELECT employees FROM public.hr_leave_quota_resets WHERE year = 2027'))[0].employees, 5);

    const hak = await rows(d, "SELECT has_function_privilege('anon', 'public.hr_leave_quota_annual_reset(integer, integer)', 'EXECUTE') AS anon, has_function_privilege('service_role', 'public.hr_leave_quota_annual_reset(integer, integer)', 'EXECUTE') AS svc");
    assert.deepEqual(hak[0], { anon: false, svc: true });
  } finally {
    await d.close();
  }
});
