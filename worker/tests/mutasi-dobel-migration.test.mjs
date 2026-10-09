import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261009020000_hapus_mutasi_stok_dobel.sql', import.meta.url), 'utf8');
const ORDER = '42ee6650-f3bb-43af-ab69-78287b7a57e0';
const PEN = '4b513b44-0ead-43d3-9f1a-5c4dba7ec7a0', A3 = '94299f3e-cd34-4c94-a14d-0498230f0407', A2 = '9109b510-3641-4a10-997b-8baf4348edf9';

// Baris persis seperti di produksi (12 Sep 2026), plus mutasi lain yang tidak boleh tersentuh.
async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.stok_mutasi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), material_id uuid NOT NULL, tipe text NOT NULL,
      qty_delta numeric NOT NULL, keterangan text, ref_id uuid, created_at timestamptz DEFAULT now(), stok_qty_baru numeric);
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    INSERT INTO public.stok_mutasi(id, material_id, tipe, qty_delta, keterangan, ref_id, created_at, stok_qty_baru) VALUES
      ('d8f235f6-e3f1-48d9-b13f-37cf60d0b948','${A2}','penjualan',-0.056057142857142854,'Order INV-20260827-002','${ORDER}','2026-09-12 04:01:35.462575+00',-1.7041873486682804),
      ('e59bbbf2-60a4-457b-a34c-8e16de8822de','${A3}','penjualan',-0.1402,'Order INV-20260827-002','${ORDER}','2026-09-12 04:01:35.586493+00',-6.182780720338986),
      ('5974102a-b1ae-464a-9223-74780aa4243e','${PEN}','penjualan',-8,'Order INV-20260827-002','${ORDER}','2026-09-12 04:01:35.691951+00',-34),
      ('0b777fa7-8304-4d55-bae5-e3512f78ecf4','${A2}','penjualan',-0.056057142857142854,'Order INV-20260827-002','${ORDER}','2026-09-12 04:01:35.722568+00',-1.7041873486682804),
      ('f2d0dbce-5dbd-401c-ae06-afe98999cc59','${A3}','penjualan',-0.1402,'Order INV-20260827-002','${ORDER}','2026-09-12 04:01:35.827732+00',-6.182780720338986),
      ('09b5933e-b299-4f3f-ae48-287d9168a5f1','${PEN}','penjualan',-8,'Order INV-20260827-002','${ORDER}','2026-09-12 04:01:35.925871+00',-34),
      -- order lain dengan bahan & qty sama, berselang lama: bukan dobel
      ('11111111-1111-4111-8111-111111111111','${PEN}','penjualan',-8,'Order lain','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','2026-09-20 02:00:00+00',-42),
      ('22222222-2222-4222-8222-222222222222','${PEN}','pembelian',50,'Beli','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','2026-09-21 02:00:00+00',8);
  `);
  return d;
}
const ids = async (d, t) => (await d.query(`SELECT id::text FROM public.${t} ORDER BY id`)).rows.map(r => r.id);

test('migrasi mutasi dobel: hapus salinan kedua, arsip, sisanya utuh', async () => {
  const d = await db();
  try {
    await d.exec(SQL);
    assert.deepEqual(await ids(d, 'stok_mutasi_dobel_arsip_20261009'),
      ['09b5933e-b299-4f3f-ae48-287d9168a5f1', '0b777fa7-8304-4d55-bae5-e3512f78ecf4', 'f2d0dbce-5dbd-401c-ae06-afe98999cc59']);
    assert.deepEqual(await ids(d, 'stok_mutasi'), [
      '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
      '5974102a-b1ae-464a-9223-74780aa4243e', 'd8f235f6-e3f1-48d9-b13f-37cf60d0b948', 'e59bbbf2-60a4-457b-a34c-8e16de8822de']);
    const pen = await d.query(`SELECT sum(qty_delta)::text s FROM public.stok_mutasi WHERE material_id = '${PEN}'`);
    assert.equal(pen.rows[0].s, '34'); // -8 + -8 + 50 (dulu -8 tercatat dua kali)
    const akses = await d.query(`SELECT has_table_privilege('anon','public.stok_mutasi_dobel_arsip_20261009','SELECT') a`);
    assert.equal(akses.rows[0].a, false);
    // Dijalankan ulang → tidak ada lagi yang dobel → verifikasi menolak, data tidak berubah
    await assert.rejects(d.exec(SQL), /diharapkan 3 baris dobel, ketemu 0/);
  } finally {
    await d.close();
  }
});

test('migrasi mutasi dobel: data tak sesuai harapan → batal utuh', async () => {
  const d = await db();
  try {
    await d.exec(`DELETE FROM public.stok_mutasi WHERE id = '09b5933e-b299-4f3f-ae48-287d9168a5f1'`);
    await d.exec('BEGIN');
    await assert.rejects(d.exec(SQL), /diharapkan 3 baris dobel, ketemu 2/);
    await d.exec('ROLLBACK');
    assert.equal((await ids(d, 'stok_mutasi')).length, 7);
  } finally {
    await d.close();
  }
});
