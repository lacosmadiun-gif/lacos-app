import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261126054427_bayar_gaji_sebagian.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

test('migrasi bayar gaji sebagian: kolom nullable, FK jurnal SET NULL, idempoten', async () => {
  const d = new PGlite();
  try {
    await d.exec(`
      CREATE TABLE public.journal_entries(id uuid PRIMARY KEY);
      CREATE TABLE public.payrolls(id int PRIMARY KEY, status text NOT NULL DEFAULT 'draft');
      CREATE TABLE public.payroll_items(id int PRIMARY KEY, payroll_id int REFERENCES public.payrolls(id), net_salary numeric);
      INSERT INTO public.payrolls VALUES (1, 'paid'), (2, 'finalized');
      INSERT INTO public.payroll_items VALUES (1, 1, 100), (2, 2, 200);
    `);
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    assert.equal((await one(d, 'SELECT count(*)::int n FROM public.payroll_items WHERE paid_at IS NULL AND paid_je_id IS NULL')).n, 2);
    assert.equal((await one(d, 'SELECT count(*)::int n FROM public.payrolls WHERE mulai_dibayar_at IS NULL')).n, 2);
    // Worker lama: insert tanpa kolom baru
    await d.query('INSERT INTO public.payroll_items(id, payroll_id, net_salary) VALUES (3, 2, 300)');
    const je = '11111111-1111-4111-8111-111111111111';
    await d.query(`INSERT INTO public.journal_entries VALUES ('${je}')`);
    await d.query(`UPDATE public.payroll_items SET paid_at = now(), paid_je_id = '${je}' WHERE id = 2`);
    await d.query(`DELETE FROM public.journal_entries WHERE id = '${je}'`);
    const it = await one(d, 'SELECT paid_at, paid_je_id FROM public.payroll_items WHERE id = 2');
    assert.ok(it.paid_at, 'paid_at tetap');
    assert.equal(it.paid_je_id, null, 'jurnal terhapus → tautan dikosongkan, bukan gagal');
  } finally {
    await d.close();
  }
});
