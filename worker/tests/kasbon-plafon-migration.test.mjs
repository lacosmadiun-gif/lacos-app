import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261031083229_kasbon_plafon.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi kasbon plafon: kolom nullable/berdefault, CHECK, idempoten, data lama utuh', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.settings(id int PRIMARY KEY, payroll_max_deduction_pct int NOT NULL DEFAULT 50);
      INSERT INTO public.settings(id) VALUES (1);
      CREATE TABLE public.employee_loans(
        id int PRIMARY KEY, total_amount numeric(15,2) NOT NULL, monthly_deduction numeric(15,2) NOT NULL,
        remaining_amount numeric(15,2) NOT NULL, status text NOT NULL DEFAULT 'active'
      );
      INSERT INTO public.employee_loans VALUES (1, 400000, 400000, 100000, 'active'), (2, 1000000, 250000, 750000, 'active');
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal

    assert.equal(Number((await one(d, 'SELECT payroll_kasbon_plafon_pct p FROM public.settings')).p), 50, 'bawaan 50%');
    const lama = (await d.query('SELECT id, potongan_per_gajian, monthly_deduction, remaining_amount FROM public.employee_loans ORDER BY id')).rows;
    assert.deepEqual(lama.map(r => r.potongan_per_gajian), [null, null], 'kasbon lama = perilaku lama');
    assert.equal(Number(lama[0].remaining_amount), 100000);

    await d.query('UPDATE public.employee_loans SET potongan_per_gajian = 100000 WHERE id = 2');
    await assert.rejects(d.query('UPDATE public.employee_loans SET potongan_per_gajian = 0 WHERE id = 2'), /employee_loans_potongan_per_gajian_check/);
    await assert.rejects(d.query('UPDATE public.employee_loans SET potongan_per_gajian = 1000001 WHERE id = 2'), /employee_loans_potongan_per_gajian_check/, 'tidak melebihi total kasbon');
    // Form lama tanpa kolom baru tetap bisa menyimpan kasbon.
    await d.query(`INSERT INTO public.employee_loans(id, total_amount, monthly_deduction, remaining_amount) VALUES (3, 200000, 200000, 200000)`);

    await d.query('UPDATE public.settings SET payroll_kasbon_plafon_pct = 40');
    await assert.rejects(d.query('UPDATE public.settings SET payroll_kasbon_plafon_pct = 0'), /settings_payroll_kasbon_plafon_pct_check/);
    await assert.rejects(d.query('UPDATE public.settings SET payroll_kasbon_plafon_pct = 101'), /settings_payroll_kasbon_plafon_pct_check/);
  } finally {
    await d.close();
  }
});
