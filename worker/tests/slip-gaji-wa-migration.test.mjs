import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261126121839_slip_gaji_wa.sql', import.meta.url), 'utf8');
const one = async (d, s) => (await d.query(s)).rows[0];

async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.employee_profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text);
    CREATE TABLE public.payrolls(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text);
    CREATE TABLE public.payroll_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      payroll_id uuid NOT NULL REFERENCES public.payrolls(id) ON DELETE CASCADE, nama text);
    INSERT INTO public.employee_profiles(id, nama) VALUES
      ('00000000-0000-4000-8000-000000000001', 'Karyawan Sintetis A'),
      ('00000000-0000-4000-8000-000000000002', 'Karyawan Sintetis B');
    INSERT INTO public.payrolls(id, status) VALUES ('00000000-0000-4000-8000-0000000000a1', 'finalized');
    INSERT INTO public.payroll_items(id, payroll_id, nama) VALUES
      ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', 'Karyawan Sintetis A');
  `);
  return d;
}

test('migrasi slip WA: kolom whatsapp kosong untuk semua, format 62… dijaga, idempoten', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    await d.exec(SQL); // dijalankan ulang tidak gagal
    assert.equal((await one(d, 'SELECT count(*)::int n FROM public.employee_profiles WHERE whatsapp IS NOT NULL')).n, 0);
    await d.query(`UPDATE public.employee_profiles SET whatsapp = '6281234567890' WHERE nama = 'Karyawan Sintetis A'`);
    await assert.rejects(d.query(`UPDATE public.employee_profiles SET whatsapp = '081234567890' WHERE nama = 'Karyawan Sintetis B'`), /whatsapp_check/);
    await assert.rejects(d.query(`UPDATE public.employee_profiles SET whatsapp = '62 812' WHERE nama = 'Karyawan Sintetis B'`), /whatsapp_check/);
    assert.equal((await one(d, `SELECT count(*)::int n FROM pg_policies WHERE tablename = 'payroll_slip_sends'`)).n, 1, 'policy tidak dobel saat diulang');
  } finally {
    await d.close();
  }
});

test('migrasi slip WA: satu slip hanya boleh "queued" sekali, item dihapus → riwayat tetap, payroll dihapus → ikut hilang', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    const ins = (status) => d.query(`INSERT INTO public.payroll_slip_sends(payroll_id, payroll_item_id, employee_id, phone, status)
      VALUES ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', '6281234567890', '${status}')`);
    await ins('queued');
    await assert.rejects(ins('queued'), /payroll_slip_sends_queued_uniq|duplicate/, 'klik ganda ditolak DB');
    await ins('sent'); await ins('failed'); // riwayat lain boleh banyak
    await assert.rejects(ins('terkirim'), /check/i, 'status di luar daftar ditolak');
    await assert.rejects(d.query(`INSERT INTO public.payroll_slip_sends(payroll_id, phone) VALUES ('00000000-0000-4000-8000-0000000000a1', '0812')`), /check/i);
    await d.query(`DELETE FROM public.payroll_items WHERE id = '00000000-0000-4000-8000-0000000000b1'`);
    const sisa = await one(d, 'SELECT count(*)::int n, count(payroll_item_id)::int tertaut FROM public.payroll_slip_sends');
    assert.deepEqual(sisa, { n: 3, tertaut: 0 }, 'finalisasi ulang (item baru) tidak menghapus riwayat kirim');
    await d.query(`DELETE FROM public.payrolls WHERE id = '00000000-0000-4000-8000-0000000000a1'`);
    assert.equal((await one(d, 'SELECT count(*)::int n FROM public.payroll_slip_sends')).n, 0);
  } finally {
    await d.close();
  }
});

test('migrasi slip WA: gagal kalau ada nomor WA yang terisi sebelum migrasi (verifikasi menjaga)', async () => {
  const d = await db();
  try {
    await d.exec(`ALTER TABLE public.employee_profiles ADD COLUMN whatsapp text; UPDATE public.employee_profiles SET whatsapp = '6281234567890'`);
    await assert.rejects(d.exec(SQL), /tidak boleh mengisi nomor/);
  } finally {
    await d.close();
  }
});
