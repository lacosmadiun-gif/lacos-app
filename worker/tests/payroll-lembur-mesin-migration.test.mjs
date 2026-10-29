import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261028052628_payroll_lembur_mesin_tunjangan.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi aturan payroll 28 Okt: kolom berdefault perilaku lama, CHECK, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.settings(id int PRIMARY KEY, overtime_rate_per_hour int DEFAULT 25000);
      INSERT INTO public.settings(id) VALUES (1);
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    const s = await one(d, 'SELECT overtime_start_time, payroll_hours_per_day::float AS h, attendance_punctual_late_cut::float AS cut FROM public.settings WHERE id = 1');
    assert.equal(s.overtime_start_time, null, 'NULL = lembur tetap dari SPKL');
    assert.equal(s.h, 8);
    assert.equal(s.cut, 0, '0 = telat sekali tetap menggugurkan reward');
    await d.query("UPDATE public.settings SET overtime_start_time = '17:00', payroll_hours_per_day = 8, attendance_punctual_late_cut = 25000 WHERE id = 1");
    await assert.rejects(d.query('UPDATE public.settings SET payroll_hours_per_day = 0 WHERE id = 1'), /settings_payroll_hours_per_day_check/);
    await assert.rejects(d.query('UPDATE public.settings SET attendance_punctual_late_cut = -1 WHERE id = 1'), /settings_punctual_late_cut_check/);
  } finally {
    await d.close();
  }
});
