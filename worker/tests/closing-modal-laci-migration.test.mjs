import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261029022053_closing_modal_laci.sql', import.meta.url), 'utf8');

test('migrasi modal laci: kolom objek berdefault {}, CHECK objek, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`CREATE TABLE public.settings(id int PRIMARY KEY, closing_reminder_time time); INSERT INTO public.settings(id) VALUES (1);`);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    assert.deepEqual((await d.query('SELECT closing_modal_laci AS m FROM public.settings WHERE id = 1')).rows[0].m, {});
    await d.query(`UPDATE public.settings SET closing_modal_laci = '{"a0000000-0000-4000-8000-000000000001": 300000}' WHERE id = 1`);
    await assert.rejects(d.query(`UPDATE public.settings SET closing_modal_laci = '[]' WHERE id = 1`), /settings_closing_modal_laci_check/);
    await assert.rejects(d.query('UPDATE public.settings SET closing_modal_laci = NULL WHERE id = 1'), /not-null|null value/);
  } finally {
    await d.close();
  }
});
