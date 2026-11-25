import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261125055554_tagihan_ganti_rugi_karyawan.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi tagihan ganti rugi: kasbon lama tetap kasbon, jenis lain ditolak, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.employee_loans(
        id int PRIMARY KEY, total_amount numeric NOT NULL, monthly_deduction numeric NOT NULL,
        remaining_amount numeric NOT NULL, status text NOT NULL DEFAULT 'active', notes text);
      INSERT INTO public.employee_loans(id, total_amount, monthly_deduction, remaining_amount)
        VALUES (1, 100000, 100000, 100000), (2, 50000, 50000, 0);
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    assert.equal((await one(d, `SELECT count(*)::int n FROM public.employee_loans WHERE jenis = 'kasbon'`)).n, 2, 'kasbon lama tetap kasbon');
    // Worker lama: insert tanpa kolom jenis → kasbon
    await d.query(`INSERT INTO public.employee_loans(id, total_amount, monthly_deduction, remaining_amount) VALUES (3, 10000, 10000, 10000)`);
    assert.equal((await one(d, 'SELECT jenis FROM public.employee_loans WHERE id = 3')).jenis, 'kasbon');
    await d.query(`INSERT INTO public.employee_loans(id, total_amount, monthly_deduction, remaining_amount, jenis) VALUES (4, 178500, 178500, 178500, 'ganti_rugi')`);
    assert.equal((await one(d, 'SELECT jenis FROM public.employee_loans WHERE id = 4')).jenis, 'ganti_rugi');
    await assert.rejects(d.query(`UPDATE public.employee_loans SET jenis = 'denda' WHERE id = 1`), /employee_loans_jenis_check/);
    await assert.rejects(d.query('UPDATE public.employee_loans SET jenis = NULL WHERE id = 1'), /null/i);
  } finally {
    await d.close();
  }
});
