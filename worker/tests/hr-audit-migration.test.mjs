import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261010130000_hr_audit_okt.sql', import.meta.url), 'utf8');
// Versi 7 argumen yang sudah ada di produksi (worker lama memanggilnya selama jendela deploy).
const FITUR = await readFile(new URL('../../supabase/migrations/20260930100200_hr_payroll_fitur.sql', import.meta.url), 'utf8');
const OLD_REPAY = FITUR.slice(FITUR.indexOf('CREATE OR REPLACE FUNCTION public.hr_loan_apply_repayment('),
  FITUR.indexOf('$$;', FITUR.indexOf('CREATE OR REPLACE FUNCTION public.hr_loan_apply_repayment(')) + 3);
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Skema minimum tabel yang disentuh migrasi audit HR 10 Okt 2026 (data sintetis).
async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.settings(id int PRIMARY KEY, overtime_rate_per_hour int DEFAULT 25000);
    INSERT INTO public.settings(id) VALUES (1);
    CREATE TABLE public.payrolls(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date,
      pay_cycle text NOT NULL DEFAULT 'monthly', status text NOT NULL DEFAULT 'draft');
    CREATE TABLE public.employee_loans(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid, total_amount numeric NOT NULL,
      remaining_amount numeric NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'active', updated_at timestamptz);
    CREATE TABLE public.employee_loan_repayments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), loan_id uuid, amount numeric NOT NULL,
      tanggal date, account_id uuid, je_id uuid, note text, created_by uuid);
    CREATE TABLE public.hr_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity text NOT NULL, entity_id uuid,
      employee_id uuid, action text NOT NULL, actor_id uuid, before jsonb, after jsonb);
    CREATE TABLE public.attendance_device_users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), agent_device_id text NOT NULL,
      device_user_id text NOT NULL, employee_id uuid, UNIQUE(agent_device_id, device_user_id));
    CREATE TABLE public.attendance_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid, app_user_id uuid,
      punch_time timestamptz NOT NULL);
    -- Akun ${uid(9)} dulu milik karyawan ${uid(21)} (log bertaut ke profil), kini dipakai karyawan baru.
    INSERT INTO public.attendance_logs(employee_id, app_user_id, punch_time) VALUES
      ('${uid(21)}', '${uid(9)}', '2026-09-01 00:50:00+00'),
      (NULL,         '${uid(8)}', '2026-09-03 00:50:00+00'),
      (NULL,         '${uid(8)}', '2026-09-02 17:30:00+00');  -- 3 Sep 00:30 WIB
  `);
  return d;
}
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi audit HR: kolom, cutoff tgl 25, CHECK, client_ref unik, tap pertama per akun', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    assert.equal((await one(d, 'SELECT payroll_cutoff_day AS c FROM public.settings WHERE id = 1')).c, 25);
    await assert.rejects(d.query('UPDATE public.settings SET payroll_cutoff_day = 31 WHERE id = 1'), /payroll_cutoff_day_check/);
    await d.query('UPDATE public.settings SET payroll_cutoff_day = NULL WHERE id = 1'); // NULL = akhir bulan

    await d.query(`INSERT INTO public.payrolls(period_start, period_end, att_start, att_end)
                   VALUES ('2026-10-01', '2026-10-31', '2026-09-26', '2026-10-25')`);
    await assert.rejects(d.query(`INSERT INTO public.payrolls(period_start, period_end, att_start, att_end)
                   VALUES ('2026-11-01', '2026-11-30', '2026-11-25', '2026-10-26')`), /payrolls_att_range_check/);
    await assert.rejects(d.query(`INSERT INTO public.payrolls(period_start, period_end, att_start)
                   VALUES ('2026-12-01', '2026-12-31', '2026-11-26')`), /payrolls_att_range_check/);

    const ref = uid(77);
    await d.query(`INSERT INTO public.employee_loans(total_amount, client_ref) VALUES (500000, '${ref}')`);
    await assert.rejects(d.query(`INSERT INTO public.employee_loans(total_amount, client_ref) VALUES (500000, '${ref}')`), /client_ref_key/);
    await d.query('INSERT INTO public.employee_loans(total_amount) VALUES (1), (2)'); // tanpa client_ref boleh banyak
    await d.query(`INSERT INTO public.employee_loan_repayments(amount, client_ref) VALUES (1000, '${ref}')`);
    await assert.rejects(d.query(`INSERT INTO public.employee_loan_repayments(amount, client_ref) VALUES (1000, '${ref}')`), /client_ref_key/);

    await d.query(`INSERT INTO public.attendance_device_users(agent_device_id, device_user_id, valid_from) VALUES ('agent', '7', '2026-10-01')`);

    const tap = (await one(d, 'SELECT public.hr_attendance_first_tap() AS t')).t;
    assert.deepEqual(tap.employees, { [uid(21)]: '2026-09-01' });
    assert.deepEqual(tap.users, { [uid(8)]: '2026-09-03' }, 'log yang sudah bertaut ke profil tidak masuk peta akun');
    assert.equal((await one(d, `SELECT has_function_privilege('anon', 'public.hr_attendance_first_tap()', 'EXECUTE') AS a`)).a, false);
    assert.equal((await one(d, `SELECT has_function_privilege('service_role', 'public.hr_attendance_first_tap()', 'EXECUTE') AS a`)).a, true);

    await d.exec(SQL); // dijalankan ulang: aman, nilai cutoff yang sudah diubah tidak ditimpa
    assert.equal((await one(d, 'SELECT payroll_cutoff_day AS c FROM public.settings WHERE id = 1')).c, 25,
      'NULL → diisi 25 lagi saat dijalankan ulang (UPDATE hanya mengisi yang kosong)');
    await d.query('UPDATE public.settings SET payroll_cutoff_day = 20 WHERE id = 1');
    await d.exec(SQL);
    assert.equal((await one(d, 'SELECT payroll_cutoff_day AS c FROM public.settings WHERE id = 1')).c, 20);
  } finally {
    await d.close();
  }
});

test('pelunasan kasbon: overload client_ref menolak kiriman ulang tanpa memotong sisa dua kali', async () => {
  const d = await db();
  try {
    await d.exec(OLD_REPAY);
    await d.exec(SQL);
    const loan = uid(55);
    await d.query(`INSERT INTO public.employee_loans(id, employee_id, total_amount, remaining_amount) VALUES ('${loan}', '${uid(21)}', 1000000, 1000000)`);
    const ref = uid(66);
    const call = (amount, extra = '') => d.query(`SELECT public.hr_loan_apply_repayment(p_loan_id => '${loan}', p_amount => ${amount},
      p_tanggal => '2026-10-10', p_account_id => NULL, p_je_id => NULL, p_note => NULL, p_actor => NULL${extra}) AS sisa`);

    assert.equal(Number((await call(300000, `, p_client_ref => '${ref}'`)).rows[0].sisa), 700000);
    await assert.rejects(call(300000, `, p_client_ref => '${ref}'`), (e) => e.code === '23505' && /sudah tercatat/.test(e.message));
    // Nominal > sisa tetap terbaca sebagai kiriman ulang (dicek sebelum nominal), bukan "nominal salah"
    await assert.rejects(call(900000, `, p_client_ref => '${ref}'`), (e) => e.code === '23505');
    assert.equal(Number((await one(d, `SELECT remaining_amount AS r FROM public.employee_loans WHERE id = '${loan}'`)).r), 700000);
    assert.equal(Number((await one(d, 'SELECT count(*) AS n FROM public.employee_loan_repayments')).n), 1);

    // Versi lama (7 argumen, tanpa client_ref) tetap terpanggil — worker lama selama jendela deploy
    assert.equal(Number((await call(100000)).rows[0].sisa), 600000);
    assert.equal(Number((await one(d, 'SELECT count(*) AS n FROM public.employee_loan_repayments WHERE client_ref IS NULL')).n), 1);
    assert.equal((await one(d, `SELECT has_function_privilege('anon',
      'public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid, uuid)', 'EXECUTE') AS a`)).a, false);
  } finally {
    await d.close();
  }
});
