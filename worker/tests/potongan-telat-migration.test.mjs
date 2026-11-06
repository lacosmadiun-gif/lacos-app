import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261105011809_potongan_telat_gaji_pokok.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi dasar potongan telat: bawaan per_menit (perilaku lama), CHECK, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.settings(id int PRIMARY KEY, attendance_late_deduction_per_minute int DEFAULT 300);
      INSERT INTO public.settings(id) VALUES (1);
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    const s = await one(d, 'SELECT attendance_late_deduction_basis AS b FROM public.settings WHERE id = 1');
    assert.equal(s.b, 'per_menit', 'Worker lama & baris yang ada tetap menit × tarif');
    await d.query("UPDATE public.settings SET attendance_late_deduction_basis = 'gaji_pokok' WHERE id = 1");
    await assert.rejects(d.query("UPDATE public.settings SET attendance_late_deduction_basis = 'gaji' WHERE id = 1"), /settings_late_deduction_basis_check/);
    await assert.rejects(d.query('UPDATE public.settings SET attendance_late_deduction_basis = NULL WHERE id = 1'), /null/i);
  } finally {
    await d.close();
  }
});
