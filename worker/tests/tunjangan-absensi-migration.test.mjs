import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261107111933_tunjangan_absensi_per_karyawan.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi tunjangan absensi per karyawan: kolom NOT NULL bawaan true, karyawan lama tetap dapat, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.employee_profiles(id int PRIMARY KEY, nama text, basic_salary numeric(14,2) DEFAULT 0);
      INSERT INTO public.employee_profiles(id, nama, basic_salary) VALUES (1, 'Lama', 1800000), (2, 'Lama 2', 1700000);
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    assert.equal((await one(d, 'SELECT count(*)::int n FROM public.employee_profiles WHERE tunjangan_absensi')).n, 2, 'karyawan yang sudah ada tetap dapat');
    await d.query(`INSERT INTO public.employee_profiles(id, nama) VALUES (3, 'Baru')`);
    assert.equal((await one(d, 'SELECT tunjangan_absensi FROM public.employee_profiles WHERE id = 3')).tunjangan_absensi, true, 'profil baru bawaan dapat');
    await d.query('UPDATE public.employee_profiles SET tunjangan_absensi = false WHERE id = 3');
    assert.equal((await one(d, 'SELECT tunjangan_absensi FROM public.employee_profiles WHERE id = 3')).tunjangan_absensi, false);
    await assert.rejects(d.query('UPDATE public.employee_profiles SET tunjangan_absensi = NULL WHERE id = 1'), /null/i);
  } finally {
    await d.close();
  }
});
