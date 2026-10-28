import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261028095452_tarif_harian_karyawan.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi tarif harian: kolom nullable, gaji bulanan XOR tarif harian, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.employee_profiles(
        id int PRIMARY KEY, nama text, basic_salary numeric(14,2) DEFAULT 0, allowance numeric(14,2) DEFAULT 0
      );
      INSERT INTO public.employee_profiles(id, nama, basic_salary) VALUES (1, 'Bulanan', 1800000), (2, 'Harian', 0), (3, 'Lama', NULL);
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    assert.equal((await one(d, 'SELECT daily_rate FROM public.employee_profiles WHERE id = 1')).daily_rate, null, 'profil lama tetap gaji bulanan');

    await d.query('UPDATE public.employee_profiles SET daily_rate = 75000 WHERE id = 2');
    await d.query('UPDATE public.employee_profiles SET daily_rate = 75000 WHERE id = 3'); // basic_salary NULL = 0
    assert.equal(Number((await one(d, 'SELECT daily_rate FROM public.employee_profiles WHERE id = 2')).daily_rate), 75000);

    await assert.rejects(d.query('UPDATE public.employee_profiles SET daily_rate = 75000 WHERE id = 1'), /employee_profiles_daily_rate_check/, 'gaji bulanan + tarif harian sekaligus');
    await assert.rejects(d.query('UPDATE public.employee_profiles SET basic_salary = 2210000 WHERE id = 2'), /employee_profiles_daily_rate_check/, 'form lama mengisi gaji pokok pada profil harian');
    await assert.rejects(d.query('UPDATE public.employee_profiles SET daily_rate = 0 WHERE id = 2'), /employee_profiles_daily_rate_check/, '0 = pakai NULL');

    // Kembali ke bulanan: kosongkan tarif dulu (Worker menulis keduanya dalam satu PATCH).
    await d.query('UPDATE public.employee_profiles SET daily_rate = NULL, basic_salary = 2210000 WHERE id = 2');
  } finally {
    await d.close();
  }
});
