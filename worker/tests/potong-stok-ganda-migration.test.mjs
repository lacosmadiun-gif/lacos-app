import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Migrasi koreksi potong stok ganda order direct (production_done + done), di PGlite.
// Data sintetis: dua order direct berpotong ganda, satu bahan terserap opname manual, satu
// bahan dengan opname stock count yang dibatalkan, plus pengganggu yang tidak boleh tersentuh.
const SQL = await readFile(new URL('../../supabase/migrations/20261011000000_koreksi_potong_stok_ganda.sql', import.meta.url), 'utf8');
const ARSIP = 'public.stok_potong_ganda_arsip_20261011';
const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [MA, MB, MC, MD, ME] = [u(1), u(2), u(3), u(4), u(5)];           // bahan
const [D1, D2, D3, D4, P1] = [u(11), u(12), u(13), u(14), u(15)];      // order
const SC_BATAL = u(21);

/** Ganti konstanta hasil pengukuran produksi dengan angka data sintetis. */
function denganKonstanta(k) {
  let s = SQL;
  for (const [nama, nilai] of Object.entries(k)) {
    const re = new RegExp(`(c_${nama}\\s+CONSTANT \\w+\\s+:= )[^;]+;`);
    assert.ok(re.test(s), `konstanta c_${nama} ada di migrasi`);
    s = s.replace(re, `$1${nilai};`);
  }
  return s;
}
const SINTETIS = { baris: 5, order: 2, bahan: 4, diserap: 1, qty: -11 };

async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE TABLE public.materials(id uuid PRIMARY KEY, nama text, stok_qty numeric DEFAULT 0, updated_at timestamptz);
    CREATE TABLE public.orders(id uuid PRIMARY KEY, nomor_order text, order_type text, status text);
    CREATE TABLE public.order_timeline(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL,
      status_from text, status_to text, created_at timestamptz DEFAULT now());
    CREATE TABLE public.stock_counts(id uuid PRIMARY KEY, status text NOT NULL);
    CREATE TABLE public.stok_mutasi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      material_id uuid NOT NULL REFERENCES public.materials(id),
      tipe text NOT NULL CHECK (tipe IN ('opname','penjualan','pembelian','koreksi')),
      qty_delta numeric NOT NULL, keterangan text, ref_id uuid, created_at timestamptz DEFAULT now(), stok_qty_baru numeric);

    INSERT INTO public.materials(id, nama, stok_qty) VALUES
      ('${MA}','Akrilik 3mm',10), ('${MB}','Stiker vinyl',-2), ('${MC}','Lampu LED',5), ('${MD}','Kabel',3), ('${ME}','Cat',7);
    INSERT INTO public.orders VALUES
      ('${D1}','INV-1','direct','done'),          -- lewat produksi, diambil
      ('${D2}','INV-2','direct','done'),          -- lewat produksi, dipasang
      ('${D3}','INV-3','direct','done'),          -- penjualan langsung (confirmed → done): sekali
      ('${D4}','INV-4','direct','production_done'),
      ('${P1}','INV-5','design_prod','done');
    INSERT INTO public.order_timeline(order_id, status_from, status_to, created_at) VALUES
      ('${D1}','in_production','production_done','2026-08-07 02:00:00+00'),
      ('${D1}','production_done','handover_pending','2026-08-07 04:00:00+00'),
      ('${D1}','handover_pending','picked_up','2026-08-07 04:00:30+00'),
      ('${D1}','picked_up','done','2026-08-07 04:01:00+00'),
      ('${D2}','in_production','production_done','2026-09-01 02:00:00+00'),
      ('${D2}','installation_done','done','2026-09-02 03:00:00+00'),
      ('${D3}','confirmed','done','2026-09-03 03:00:00+00'),
      ('${D4}','in_production','production_done','2026-10-01 02:00:00+00'),
      ('${P1}','in_production','production_done','2026-09-04 02:00:00+00'),
      ('${P1}','picked_up','done','2026-09-05 02:00:00+00');
    INSERT INTO public.stock_counts VALUES ('${SC_BATAL}','void');
    INSERT INTO public.stok_mutasi(material_id, tipe, qty_delta, keterangan, ref_id, created_at, stok_qty_baru) VALUES
      ('${MA}','penjualan',-4,'Order INV-1','${D1}','2026-08-07 02:00:01+00',null),
      ('${MB}','penjualan',-1,'Order INV-1','${D1}','2026-08-07 02:00:01+00',null),
      ('${MA}','penjualan',-4,'Order INV-1','${D1}','2026-08-07 04:01:01+00',null),  -- ganda
      ('${MB}','penjualan',-1,'Order INV-1','${D1}','2026-08-07 04:01:01+00',null),  -- ganda
      ('${MA}','penjualan',-2,'Order INV-2','${D2}','2026-09-01 02:00:01+00',null),
      ('${MC}','penjualan',-3,'Order INV-2','${D2}','2026-09-01 02:00:01+00',null),
      ('${MD}','penjualan',-1,'Order INV-2','${D2}','2026-09-01 02:00:01+00',null),
      ('${MA}','penjualan',-2,'Order INV-2','${D2}','2026-09-02 03:00:01+00',null),  -- ganda
      ('${MC}','penjualan',-3,'Order INV-2','${D2}','2026-09-02 03:00:01+00',null),  -- ganda, terserap opname
      ('${MD}','penjualan',-1,'Order INV-2','${D2}','2026-09-02 03:00:01+00',null),  -- ganda, opname-nya batal
      ('${MA}','penjualan',-1,'Order INV-3','${D3}','2026-09-03 03:00:01+00',null),
      ('${MA}','penjualan',-1,'Order INV-4','${D4}','2026-10-01 02:00:01+00',null),
      ('${ME}','penjualan',-5,'Order INV-5','${P1}','2026-09-04 02:00:01+00',null),
      ('${MA}','pembelian',20,'PO-1','${u(31)}','2026-09-10 02:00:00+00',null),
      ('${MC}','opname',3,'Stok opname',null,'2026-09-05 02:00:00+00',5),
      ('${MD}','opname',1,'Opname 2026-09-05','${SC_BATAL}','2026-09-05 02:00:00+00',4),
      ('${MD}','koreksi',-1,'Batal opname 2026-09-05','${SC_BATAL}','2026-09-06 02:00:00+00',3);
  `);
  return d;
}
const stok = async (d) => Object.fromEntries((await d.query(`SELECT id::text, stok_qty::text s FROM public.materials`)).rows.map(r => [r.id, r.s]));
const hitung = async (d, sql) => Number((await d.query(sql)).rows[0].n);

test('file migrasi tanpa perintah hapus/buang (apply_migration menggantung)', () => {
  assert.ok(!/\b(drop|delete)\b/i.test(SQL));
});

test('koreksi potong ganda: arsip, kompensasi koreksi, stok naik; terserap opname dilewati', async () => {
  const d = await db();
  try {
    const mutasiAwal = await hitung(d, `SELECT count(*) n FROM public.stok_mutasi`);
    await d.exec(denganKonstanta(SINTETIS));

    const arsip = (await d.query(`SELECT material_id::text m, order_id::text o, qty_delta::text q, diserap_opname s,
      stok_sebelum::text sb, koreksi_id IS NOT NULL k FROM ${ARSIP} ORDER BY mutasi_at, material_id`)).rows;
    assert.deepEqual(arsip.map(r => [r.o, r.m, r.q, r.s, r.k]), [
      [D1, MA, '-4', false, true], [D1, MB, '-1', false, true],
      [D2, MA, '-2', false, true], [D2, MC, '-3', true, false], [D2, MD, '-1', false, true],
    ]);
    assert.deepEqual(await stok(d), { [MA]: '16', [MB]: '-1', [MC]: '5', [MD]: '4', [ME]: '7' });

    const koreksi = (await d.query(`SELECT material_id::text m, ref_id::text o, qty_delta::text q, keterangan, stok_qty_baru::text sb
      FROM public.stok_mutasi WHERE tipe = 'koreksi' AND keterangan LIKE 'Koreksi potong%' ORDER BY material_id, stok_qty_baru`)).rows;
    assert.deepEqual(koreksi.map(r => [r.m, r.o, r.q, r.keterangan, r.sb]), [
      [MA, D1, '4', 'Koreksi potong stok ganda — INV-1', '14'],
      [MA, D2, '2', 'Koreksi potong stok ganda — INV-2', '16'],
      [MB, D1, '1', 'Koreksi potong stok ganda — INV-1', '-1'],
      [MD, D2, '1', 'Koreksi potong stok ganda — INV-2', '4'],
    ]);
    // baris asal utuh: hanya bertambah 4 baris koreksi
    assert.equal(await hitung(d, `SELECT count(*) n FROM public.stok_mutasi`), mutasiAwal + 4);
    assert.equal(await hitung(d, `SELECT count(*) n FROM public.stok_mutasi WHERE tipe = 'penjualan'`), 13);

    const akses = await d.query(`SELECT has_table_privilege('anon','${ARSIP}','SELECT') a, has_table_privilege('authenticated','${ARSIP}','SELECT') b`);
    assert.deepEqual(akses.rows[0], { a: false, b: false });

    // Dijalankan ulang → arsip sudah lengkap → verifikasi menolak, tidak ada yang berubah
    await d.exec('BEGIN');
    await assert.rejects(d.exec(denganKonstanta(SINTETIS)), /diharapkan 5 baris \/ 2 order \/ 4 bahan potong ganda, ketemu 0 \/ 0 \/ 0/);
    await d.exec('ROLLBACK');
    assert.deepEqual(await stok(d), { [MA]: '16', [MB]: '-1', [MC]: '5', [MD]: '4', [ME]: '7' });
    assert.equal(await hitung(d, `SELECT count(*) n FROM ${ARSIP}`), 5);
  } finally {
    await d.close();
  }
});

/** Jalankan dengan data tambahan; harus batal utuh dengan pesan tertentu. */
async function harusBatal(tambahan, konstanta, pesan) {
  const d = await db();
  try {
    if (tambahan) await d.exec(tambahan);
    const sebelum = await stok(d);
    const nMutasi = await hitung(d, `SELECT count(*) n FROM public.stok_mutasi`);
    await d.exec('BEGIN');
    await assert.rejects(d.exec(denganKonstanta(konstanta)), pesan);
    await d.exec('ROLLBACK');
    assert.deepEqual(await stok(d), sebelum);
    assert.equal(await hitung(d, `SELECT count(*) n FROM public.stok_mutasi`), nMutasi);
    assert.equal(await hitung(d, `SELECT count(*) n FROM pg_tables WHERE tablename = 'stok_potong_ganda_arsip_20261011'`), 0);
  } finally {
    await d.close();
  }
}

test('angka meleset dari pengukuran (ada potong ganda baru) → batal utuh', async () => {
  await harusBatal(
    `INSERT INTO public.stok_mutasi(material_id, tipe, qty_delta, ref_id, created_at) VALUES ('${MA}','penjualan',-1,'${D3}','2026-10-09 03:00:00+00')`,
    SINTETIS,
    /diharapkan 5 baris \/ 2 order \/ 4 bahan potong ganda, ketemu 6 \/ 3 \/ 4/,
  );
  await harusBatal(null, { ...SINTETIS, qty: -12 }, /jumlah qty potongan ganda diharapkan -12, ketemu -11/);
  await harusBatal(null, { ...SINTETIS, diserap: 0 }, /diharapkan 0 potongan terserap opname, ketemu 1/);
});

test('potongan ketiga → batal', async () => {
  await harusBatal(
    `INSERT INTO public.stok_mutasi(material_id, tipe, qty_delta, ref_id, created_at) VALUES ('${MA}','penjualan',-4,'${D1}','2026-08-07 04:02:00+00')`,
    { ...SINTETIS, baris: 6, qty: -15 },
    /1 pasangan \(order, bahan\) terpotong lebih dari dua kali/,
  );
});

test('pola kembar ≤ 5 detik → batal (bukan potong ganda done)', async () => {
  await harusBatal(
    `INSERT INTO public.orders VALUES ('${u(16)}','INV-6','direct','done');
     INSERT INTO public.order_timeline(order_id, status_to, created_at) VALUES
       ('${u(16)}','production_done','2026-09-20 02:00:00+00'), ('${u(16)}','done','2026-09-20 02:00:03+00');
     INSERT INTO public.stok_mutasi(material_id, tipe, qty_delta, ref_id, created_at) VALUES
       ('${ME}','penjualan',-1,'${u(16)}','2026-09-20 02:00:01+00'), ('${ME}','penjualan',-1,'${u(16)}','2026-09-20 02:00:03+00')`,
    { ...SINTETIS, baris: 6, order: 3, bahan: 5, qty: -12 },
    /1 potongan berjarak ≤ 5 detik dari potongan pertama/,
  );
});

test('riwayat tidak cocok (tanpa produksi selesai) → batal', async () => {
  await harusBatal(
    `INSERT INTO public.orders VALUES ('${u(17)}','INV-7','direct','done');
     INSERT INTO public.order_timeline(order_id, status_to, created_at) VALUES ('${u(17)}','done','2026-09-21 05:00:00+00');
     INSERT INTO public.stok_mutasi(material_id, tipe, qty_delta, ref_id, created_at) VALUES
       ('${ME}','penjualan',-1,'${u(17)}','2026-09-21 02:00:00+00'), ('${ME}','penjualan',-1,'${u(17)}','2026-09-21 05:00:01+00')`,
    { ...SINTETIS, baris: 6, order: 3, bahan: 5, qty: -12 },
    /1 potongan tidak cocok dengan riwayat/,
  );
});

test('potong ganda di order non-direct → batal, periksa manual', async () => {
  await harusBatal(
    `INSERT INTO public.stok_mutasi(material_id, tipe, qty_delta, ref_id, created_at) VALUES ('${ME}','penjualan',-5,'${P1}','2026-09-05 02:00:01+00')`,
    SINTETIS,
    /1 potongan ganda di luar order direct selesai/,
  );
});
