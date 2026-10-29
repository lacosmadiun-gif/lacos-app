import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261028113000_koreksi_gaji_bukan_retail.sql', import.meta.url), 'utf8');
const TARGET = '5d7a9c2e-82bb-4d74-8a1c-5c8d0550e977';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows = async (d, s) => (await d.query(s)).rows;
const one = async (d, s) => (await rows(d, s))[0];

// Data sintetis: dua jurnal gaji gabungan (Dr 5-4001 / Cr 1-1102) berisi rincian orang lain + target.
async function db({ tutupBuku = false, adaPayroll = false } = {}) {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.employee_profiles(id uuid PRIMARY KEY, nama text, basic_salary numeric DEFAULT 0);
    CREATE TABLE public.chart_of_accounts(id uuid PRIMARY KEY, kode text UNIQUE, nama text);
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY, nomor text, tanggal date, memo text);
    CREATE TABLE public.journal_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE CASCADE, coa_id uuid REFERENCES public.chart_of_accounts(id),
      debit numeric NOT NULL DEFAULT 0 CHECK (debit >= 0), kredit numeric NOT NULL DEFAULT 0 CHECK (kredit >= 0));
    CREATE TABLE public.payroll_manual_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      je_id uuid REFERENCES public.journal_entries(id) ON DELETE CASCADE, tanggal date, coa_kode text, nominal numeric CHECK (nominal <> 0),
      kas_kode text, keterangan text, sumber text,
      employee_id uuid REFERENCES public.employee_profiles(id) ON DELETE SET NULL);
    CREATE TABLE public.closed_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date);
    CREATE TABLE public.hr_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity text NOT NULL, entity_id uuid,
      employee_id uuid REFERENCES public.employee_profiles(id) ON DELETE SET NULL, action text NOT NULL, actor_id uuid,
      before jsonb, after jsonb, note text);
    CREATE TABLE public.payroll_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid REFERENCES public.employee_profiles(id) ON DELETE RESTRICT);
    CREATE TABLE public.leave_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid);
    CREATE TABLE public.overtime_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid);
    CREATE TABLE public.employee_loans(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid);
    CREATE TABLE public.attendance_day_adjustments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid);
    CREATE TABLE public.payroll_attendance_leave_deductions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid);

    INSERT INTO public.chart_of_accounts VALUES ('${uid(1)}', '5-4001', 'Biaya Gaji'), ('${uid(2)}', '1-1102', 'Bank');
    INSERT INTO public.employee_profiles(id, nama) VALUES ('${TARGET}', 'Bukan retail'), ('${uid(11)}', 'A'), ('${uid(12)}', 'B');
    INSERT INTO public.journal_entries VALUES
      ('${uid(21)}', 'JE-1', '2026-08-25', 'Gaji karyawan — 3 pembayaran (rincian di HR)'),
      ('${uid(22)}', 'JE-2', '2026-09-25', 'Gaji karyawan — 2 pembayaran (rincian di HR)'),
      ('${uid(23)}', 'JE-3', '2026-09-25', 'Jurnal lain');
    INSERT INTO public.journal_lines(journal_entry_id, coa_id, debit, kredit) VALUES
      ('${uid(21)}', '${uid(1)}', 3500000, 0), ('${uid(21)}', '${uid(2)}', 0, 3500000),
      ('${uid(22)}', '${uid(1)}', 2300000, 0), ('${uid(22)}', '${uid(2)}', 0, 2300000),
      ('${uid(23)}', '${uid(1)}', 400000, 0),  ('${uid(23)}', '${uid(2)}', 0, 400000);
    INSERT INTO public.payroll_manual_entries(je_id, tanggal, coa_kode, nominal, kas_kode, sumber, employee_id) VALUES
      ('${uid(21)}', '2026-08-25', '5-4001', 2000000, '1-1102', 'migrasi', '${TARGET}'),
      ('${uid(21)}', '2026-08-25', '5-4001', 1000000, '1-1102', 'migrasi', '${uid(11)}'),
      ('${uid(21)}', '2026-08-25', '5-4001',  500000, '1-1102', 'migrasi', '${uid(12)}'),
      ('${uid(22)}', '2026-09-25', '5-4001', 1500000, '1-1102', 'migrasi', '${TARGET}'),
      ('${uid(22)}', '2026-09-25', '5-4001',  800000, '1-1102', 'migrasi', '${uid(11)}'),
      ('${uid(23)}', '2026-09-25', '5-4001',  400000, '1-1102', 'kas_keluar', '${uid(12)}');
    INSERT INTO public.hr_audit_log(entity, entity_id, employee_id, action) VALUES ('employee', '${TARGET}', '${TARGET}', 'create');
  `);
  if (tutupBuku) await d.exec(`INSERT INTO public.closed_periods(period_start, period_end) VALUES ('2026-08-01', '2026-08-31')`);
  if (adaPayroll) await d.exec(`INSERT INTO public.payroll_items(employee_id) VALUES ('${TARGET}')`);
  return d;
}
const baris = d => rows(d, `SELECT je.nomor, c.kode, l.debit::float AS debit, l.kredit::float AS kredit
  FROM public.journal_lines l JOIN public.journal_entries je ON je.id = l.journal_entry_id JOIN public.chart_of_accounts c ON c.id = l.coa_id
  ORDER BY je.nomor, c.kode`);

test('koreksi gaji bukan retail: jurnal dikurangi, tetap seimbang, rincian & profil dihapus, arsip lengkap', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    assert.deepEqual(await baris(d), [
      { nomor: 'JE-1', kode: '1-1102', debit: 0, kredit: 1500000 },
      { nomor: 'JE-1', kode: '5-4001', debit: 1500000, kredit: 0 },
      { nomor: 'JE-2', kode: '1-1102', debit: 0, kredit: 800000 },
      { nomor: 'JE-2', kode: '5-4001', debit: 800000, kredit: 0 },
      { nomor: 'JE-3', kode: '1-1102', debit: 0, kredit: 400000 },   // jurnal lain tidak tersentuh
      { nomor: 'JE-3', kode: '5-4001', debit: 400000, kredit: 0 },
    ]);
    const memo = Object.fromEntries((await rows(d, 'SELECT nomor, memo FROM public.journal_entries')).map(r => [r.nomor, r.memo]));
    assert.equal(memo['JE-1'], 'Gaji karyawan — 2 pembayaran (rincian di HR)');
    assert.equal(memo['JE-2'], 'Gaji karyawan — 1 pembayaran (rincian di HR)');
    assert.equal(memo['JE-3'], 'Jurnal lain');

    assert.equal((await one(d, `SELECT count(*)::int AS n FROM public.employee_profiles WHERE id = '${TARGET}'`)).n, 0);
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.payroll_manual_entries')).n, 4, 'rincian orang lain utuh');
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.payroll_manual_entries WHERE employee_id IS NULL')).n, 0);

    const arsip = Object.fromEntries((await rows(d, 'SELECT jenis, count(*)::int AS n FROM public.koreksi_gaji_bukan_retail_arsip_20261028 GROUP BY jenis')).map(r => [r.jenis, r.n]));
    assert.deepEqual(arsip, { profil: 1, rincian: 2, jurnal: 2, jurnal_baris: 4 });
    const asal = await one(d, `SELECT data FROM public.koreksi_gaji_bukan_retail_arsip_20261028 WHERE jenis = 'jurnal_baris' AND (data->>'debit')::numeric = 3500000`);
    assert.ok(asal, 'baris jurnal SEBELUM dikoreksi yang diarsip');

    const hapus = await one(d, `SELECT entity_id, employee_id, before->>'nama' AS nama FROM public.hr_audit_log WHERE action = 'delete'`);
    assert.deepEqual(hapus, { entity_id: TARGET, employee_id: null, nama: 'Bukan retail' });

    await d.exec(SQL); // dijalankan ulang: profil sudah tidak ada → dilewati
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.koreksi_gaji_bukan_retail_arsip_20261028')).n, 9);
    assert.equal((await baris(d))[1].debit, 1500000);
  } finally {
    await d.close();
  }
});

for (const [nama, opsi, pesan] of [
  ['periode tutup buku', { tutupBuku: true }, /tutup buku/],
  ['masih dipakai payroll', { adaPayroll: true }, /masih dipakai/],
]) {
  test(`koreksi gaji bukan retail: ${nama} → batal seluruhnya`, async () => {
    const d = await db(opsi);
    try {
      await assert.rejects(d.exec(SQL), pesan);
      assert.equal((await baris(d))[1].debit, 3500000, 'jurnal tidak berubah');
      assert.equal((await one(d, `SELECT count(*)::int AS n FROM public.employee_profiles WHERE id = '${TARGET}'`)).n, 1);
    } finally {
      await d.close();
    }
  });
}
