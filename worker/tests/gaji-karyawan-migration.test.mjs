import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const M1 = await readFile(new URL('../../supabase/migrations/20261010041527_gaji_manual_hr.sql', import.meta.url), 'utf8');
const M4 = await readFile(new URL('../../supabase/migrations/20261010084545_gaji_manual_karyawan.sql', import.meta.url), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Skema minimum: profil karyawan, jurnal, tabel rincian gaji manual (M1). Data sintetis.
async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.employee_profiles(id uuid PRIMARY KEY, nama text);
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tanggal date NOT NULL, memo text);
    INSERT INTO public.employee_profiles VALUES ('${uid(1)}', 'Karyawan Sintetis A'), ('${uid(2)}', 'Karyawan Sintetis B');
    INSERT INTO public.journal_entries(id, tanggal, memo) VALUES ('${uid(10)}', '2026-10-10', 'Gaji karyawan — rincian di HR');
  `);
  await d.exec(M1);
  // Baris lama (hasil migrasi teks bebas) — tidak tersentuh, tetap belum ditautkan
  await d.exec(`INSERT INTO public.payroll_manual_entries(je_id, tanggal, coa_kode, nominal, keterangan, sumber)
                VALUES ('${uid(10)}', '2026-10-03', '5-4001', 500000, 'Gaji Karyawan Sintetis A minggu 4', 'migrasi')`);
  return d;
}
const one = async (d, s) => (await d.query(s)).rows[0];

test('M4: employee_id nullable + FK ON DELETE SET NULL + indeks, idempoten', async () => {
  const d = await db();
  try {
    await d.exec(M4);
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.payroll_manual_entries WHERE employee_id IS NULL')).n, 1, 'baris lama tetap, belum ditautkan');

    await d.query(`INSERT INTO public.payroll_manual_entries(je_id, tanggal, coa_kode, nominal, sumber, employee_id)
                   VALUES ('${uid(10)}', '2026-10-10', '5-4001', 300000, 'kas_keluar', '${uid(1)}'),
                          ('${uid(10)}', '2026-10-10', '5-4001', 200000, 'kas_keluar', '${uid(2)}')`);
    await assert.rejects(d.query(`INSERT INTO public.payroll_manual_entries(je_id, tanggal, coa_kode, nominal, sumber, employee_id)
                   VALUES ('${uid(10)}', '2026-10-10', '5-4001', 1, 'kas_keluar', '${uid(99)}')`), /foreign key/i, 'karyawan harus ada');

    // Profil dihapus → catatan gajinya tetap, kembali "belum ditautkan"
    await d.query(`DELETE FROM public.employee_profiles WHERE id = '${uid(2)}'`);
    const sisa = await one(d, `SELECT count(*)::int AS n, count(employee_id)::int AS tertaut FROM public.payroll_manual_entries WHERE tanggal = '2026-10-10'`);
    assert.deepEqual(sisa, { n: 2, tertaut: 1 });

    assert.ok((await one(d, `SELECT to_regclass('public.payroll_manual_entries_employee_idx') AS i`)).i);
    await d.exec(M4); // dijalankan ulang: aman
    assert.equal((await one(d, `SELECT count(*)::int AS n FROM pg_constraint
      WHERE conrelid = 'public.payroll_manual_entries'::regclass AND contype = 'f' AND confrelid = 'public.employee_profiles'::regclass`)).n, 1,
      'FK tidak dobel saat dijalankan ulang');
  } finally {
    await d.close();
  }
});
