import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const KOREKSI = await readFile(new URL('../../supabase/migrations/20261009150100_keuangan_koreksi_saldo.sql', import.meta.url), 'utf8');
const REFUND = await readFile(new URL('../../supabase/migrations/20261009150000_order_payments_refund.sql', import.meta.url), 'utf8');

const KODE = ['1-1102', '1-1200', '2-1001', '3-3001', '4-1003'];
const coa = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;

// Bentuk data produksi per 9 Okt 2026 (angka asli, id sintetis).
// (a) 13 pembayaran di 12 order, dibayar sebelum order selesai, dijurnal ulang
//     20 Agt dengan Cr Piutang. INV-20260818-003 dibayar SESUDAH selesai — benar.
const BAYAR_DULU = [
  ['INV-20260806-008', [['lunas', 54000, '2026-08-18 06:07:41+00']], '2026-08-18 06:07:45+00'],
  ['INV-20260813-002', [['pelunasan', 1000000, '2026-08-18 04:35:33+00']], '2026-08-18 04:35:42+00'],
  ['INV-20260818-001', [['lunas', 216000, '2026-08-18 03:48:50+00']], '2026-08-18 09:47:26+00'],
  ['INV-20260818-004', [['lunas', 150000, '2026-08-18 07:48:38+00']], '2026-08-18 09:47:12+00'],
  ['INV-20260818-005', [['dp', 100000, '2026-08-18 06:46:10+00'], ['pelunasan', 320000, '2026-08-20 02:22:57+00']], '2026-08-20 03:07:46+00'],
  ['INV-20260818-006', [['lunas', 30000, '2026-08-18 07:56:48+00']], '2026-08-20 03:07:49+00'],
  ['INV-20260818-007', [['lunas', 46000, '2026-08-20 04:37:22+00']], '2026-08-20 04:37:26+00'],
  ['INV-20260819-002', [['lunas', 25000, '2026-08-19 03:35:50+00']], '2026-08-19 03:35:54+00'],
  ['INV-20260819-005', [['lunas', 67000, '2026-08-19 06:45:59+00']], '2026-08-20 02:28:20+00'],
  ['INV-20260820-001', [['lunas', 62000, '2026-08-20 03:54:35+00']], '2026-08-20 03:55:26+00'],
  ['INV-20260820-002', [['lunas', 15000, '2026-08-20 02:39:38+00']], '2026-08-20 02:39:43+00'],
  ['INV-20260820-003', [['lunas', 25000, '2026-08-20 06:14:24+00']], '2026-08-20 06:14:32+00'],
];
// (b) Jurnal Agustus milik 13 order Juli yang sudah dihapus: [inv, done{um,pu}, bayar{um,pu}]
const ORDER_JULI = [
  ['INV-20260707-005', { um: 150000 }, { um: 150000 }],
  ['INV-20260709-004', { um: 240000 }, { um: 240000 }],
  ['INV-20260721-005', { um: 13050000 }, { um: 3150000 }],
  ['INV-20260721-007', { um: 1724927, pu: 35203 }, { um: 844927 }],
  ['INV-20260723-003', { um: 13500 }, { um: 13500 }],
  ['INV-20260727-001', { um: 2000000 }, { um: 1000000 }],
  ['INV-20260728-004', null, { pu: 625000 }],
  ['INV-20260729-003', { um: 288000 }, { um: 288000 }],
  ['INV-20260729-005', { um: 4200000 }, null],
  ['INV-20260730-005', { um: 162000 }, { pu: 162000 }],
  ['INV-20260731-001', { um: 525000 }, { um: 25000 }],
  ['INV-20260731-002', { um: 129063 }, null],
  ['INV-20260731-004', { um: 80000 }, null],
];

async function db({ ekstra = '' } = {}) {
  const d = new PGlite();
  const q = (s) => s.replace(/'/g, "''");
  const sql = [`
    CREATE TABLE public.chart_of_accounts(id uuid PRIMARY KEY, kode text UNIQUE NOT NULL);
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor text, tanggal date NOT NULL,
      memo text, source_type text, source_id uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.journal_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
      coa_id uuid NOT NULL REFERENCES public.chart_of_accounts(id),
      debit numeric NOT NULL DEFAULT 0 CHECK (debit >= 0), kredit numeric NOT NULL DEFAULT 0 CHECK (kredit >= 0),
      keterangan text, kategori text);
    CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nomor_order text, status text);
    CREATE TABLE public.order_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
      tipe text NOT NULL CHECK (tipe IN ('dp','pelunasan','lunas')), nominal numeric NOT NULL DEFAULT 0,
      catatan text, created_at timestamptz DEFAULT now(), tanggal timestamptz DEFAULT now(), nomor_seq int);
    CREATE TABLE public.order_timeline(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status_to text, created_at timestamptz);
    CREATE TABLE public.closed_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_start date, period_end date, je_id uuid);
    INSERT INTO public.closed_periods(period_start, period_end) VALUES ('2026-07-01', '2026-07-31');
    ${KODE.map(k => `INSERT INTO public.chart_of_accounts VALUES ('${coa(k)}', '${k}');`).join('\n')}
    CREATE FUNCTION pg_temp.je(p_tgl date, p_memo text, p_tipe text, p_src uuid, p_dibuat timestamptz, p_baris jsonb) RETURNS void AS $f$
    DECLARE v uuid;
    BEGIN
      INSERT INTO public.journal_entries(tanggal, memo, source_type, source_id, created_at) VALUES (p_tgl, p_memo, p_tipe, p_src, p_dibuat) RETURNING id INTO v;
      INSERT INTO public.journal_lines(journal_entry_id, coa_id, debit, kredit)
      SELECT v, c.id, (b->>1)::numeric, (b->>2)::numeric FROM jsonb_array_elements(p_baris) b JOIN public.chart_of_accounts c ON c.kode = b->>0;
    END $f$ LANGUAGE plpgsql;
  `];
  // Order yang masih ada + pembayaran yang dijurnal ulang 20 Agt ke Piutang
  for (const [inv, pays, doneAt] of [...BAYAR_DULU, ['INV-20260818-003', [['lunas', 500000, '2026-08-20 04:36:42+00']], '2026-08-18 03:15:19+00']]) {
    const sesudah = inv === 'INV-20260818-003';
    const total = pays.reduce((s, p) => s + p[1], 0);
    sql.push(`DO $x$ DECLARE o uuid; p uuid; BEGIN
      INSERT INTO public.orders(nomor_order, status) VALUES ('${inv}', 'done') RETURNING id INTO o;
      INSERT INTO public.order_timeline(order_id, status_to, created_at) VALUES (o, 'done', '${doneAt}');
      PERFORM pg_temp.je(('${doneAt}'::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, 'Pengakuan Pendapatan — ${inv}', 'order_done', o, '${sesudah ? doneAt : '2026-08-20 07:57:58+00'}',
        '${sesudah ? `[["1-1200",${total},0],["4-1003",0,${total}]]` : `[["2-1001",${total},0],["4-1003",0,${total}]]`}');
      ${pays.map(([tipe, nominal, at]) => `
      INSERT INTO public.order_payments(order_id, tipe, nominal, created_at, tanggal) VALUES (o, '${tipe}', ${nominal}, '${at}', '${at}') RETURNING id INTO p;
      PERFORM pg_temp.je(('${at}'::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, '${q(tipe)} - ${inv}', 'order_payment', p, '2026-08-20 07:57:59+00',
        '[["1-1102",${nominal},0],["1-1200",0,${nominal}]]');`).join('')}
    END $x$;`);
  }
  // Order Juli yang sudah dihapus — jurnal Agustusnya tertinggal
  for (const [inv, done, bayar] of ORDER_JULI) {
    if (done) {
      const baris = [];
      if (done.um) baris.push(['2-1001', done.um, 0]);
      if (done.pu) baris.push(['1-1200', done.pu, 0]);
      baris.push(['4-1003', 0, (done.um || 0) + (done.pu || 0)]);
      sql.push(`SELECT pg_temp.je('2026-08-05', 'Pengakuan Pendapatan — ${inv}', 'order_done', gen_random_uuid(), '2026-08-05 03:00:00+00', '${JSON.stringify(baris)}');`);
    }
    if (bayar) {
      const n = (bayar.um || 0) + (bayar.pu || 0);
      sql.push(`SELECT pg_temp.je('2026-08-05', 'Lunas - ${inv}', 'order_payment', gen_random_uuid(), '2026-08-05 03:00:00+00', '[["1-1102",${n},0],["${bayar.um ? '2-1001' : '1-1200'}",0,${n}]]');`);
    }
  }
  sql.push(ekstra);
  await d.exec(sql.join('\n'));
  return d;
}

const rows = async (d, s) => (await d.query(s)).rows;
const one = async (d, s) => (await rows(d, s))[0];
const saldoPerInv = (d) => rows(d, `
  SELECT substring(je.memo FROM 'INV-[0-9]{8}-[0-9]{3}') AS inv,
         sum(CASE WHEN c.kode = '2-1001' THEN l.kredit - l.debit ELSE 0 END)::bigint AS um,
         sum(CASE WHEN c.kode = '1-1200' THEN l.debit - l.kredit ELSE 0 END)::bigint AS pu
  FROM public.journal_lines l JOIN public.journal_entries je ON je.id = l.journal_entry_id
  JOIN public.chart_of_accounts c ON c.id = l.coa_id
  WHERE c.kode IN ('2-1001','1-1200') GROUP BY 1 ORDER BY 1`);

test('koreksi saldo: reklas 13 pembayaran + nolkan saldo order Juli, buku tetap berimbang', async () => {
  const d = await db();
  try {
    // Sebelum: persis angka audit
    const sebelum = await saldoPerInv(d);
    const juli = sebelum.filter(r => r.inv < 'INV-20260801');
    assert.equal(juli.reduce((s, r) => s + Number(r.um), 0), -16851063);
    assert.equal(juli.reduce((s, r) => s + Number(r.pu), 0), -751797);

    await d.exec(KOREKSI);

    const a = await rows(d, `SELECT memo, tanggal::text, source_type FROM public.journal_entries WHERE memo LIKE 'Koreksi akun pembayaran%' ORDER BY memo`);
    assert.equal(a.length, 12, 'satu jurnal per order');
    assert.ok(a.every(j => j.tanggal === '2026-08-20' && j.source_type === 'manual'));
    assert.ok(!a.some(j => j.memo.includes('INV-20260818-003')), 'pembayaran sesudah selesai tidak disentuh');
    const b = await rows(d, `SELECT memo, tanggal::text, source_type FROM public.journal_entries WHERE memo LIKE 'Penyesuaian saldo awal Agustus%'`);
    assert.equal(b.length, 9, 'order Juli bersaldo bukan nol');
    assert.ok(b.every(j => j.tanggal === '2026-08-01' && j.source_type === 'opening_balance'));

    const sesudah = await saldoPerInv(d);
    assert.deepEqual(sesudah.filter(r => Number(r.um) !== 0 || Number(r.pu) !== 0), [], 'tidak ada saldo uang muka/piutang tersisa');
    const ld = await one(d, `SELECT sum(l.debit - l.kredit)::bigint AS n FROM public.journal_lines l WHERE l.coa_id = '${coa('3-3001')}'`);
    assert.equal(Number(ld.n), 16851063 - 751797, 'Laba Ditahan: −16.851.063 uang muka Juli, +751.797 piutang Juli');
    assert.equal(Number((await one(d, 'SELECT sum(debit - kredit) AS n FROM public.journal_lines')).n), 0);

    // Dijalankan ulang: tidak ada jurnal baru
    const n = Number((await one(d, 'SELECT count(*) AS n FROM public.journal_entries')).n);
    await d.exec(KOREKSI);
    assert.equal(Number((await one(d, 'SELECT count(*) AS n FROM public.journal_entries')).n), n);
  } finally {
    await d.close();
  }
});

test('koreksi saldo: data berbeda dari audit → seluruh migrasi batal', async () => {
  const d = await db({ ekstra: `
    DO $x$ DECLARE o uuid; p uuid; BEGIN
      INSERT INTO public.orders(nomor_order, status) VALUES ('INV-20260820-009', 'done') RETURNING id INTO o;
      INSERT INTO public.order_timeline(order_id, status_to, created_at) VALUES (o, 'done', '2026-08-20 06:00:00+00');
      INSERT INTO public.order_payments(order_id, tipe, nominal, created_at) VALUES (o, 'lunas', 10000, '2026-08-20 05:00:00+00') RETURNING id INTO p;
      PERFORM pg_temp.je('2026-08-20', 'lunas - INV-20260820-009', 'order_payment', p, '2026-08-20 07:58:00+00', '[["1-1102",10000,0],["1-1200",0,10000]]');
    END $x$;` });
  try {
    const n = Number((await one(d, 'SELECT count(*) AS n FROM public.journal_entries')).n);
    await assert.rejects(d.exec(KOREKSI), /diharapkan 13 pembayaran/);
    assert.equal(Number((await one(d, 'SELECT count(*) AS n FROM public.journal_entries')).n), n, 'tidak ada jurnal setengah jadi');
  } finally {
    await d.close();
  }
});

test('koreksi saldo: Agustus sudah ditutup → ditolak', async () => {
  const d = await db({ ekstra: `INSERT INTO public.closed_periods(period_start, period_end) VALUES ('2026-08-01', '2026-08-31');` });
  try {
    await assert.rejects(d.exec(KOREKSI), /Agustus 2026 sudah ditutup/);
  } finally {
    await d.close();
  }
});

test('migrasi refund: tipe refund wajib negatif, tipe lain tidak boleh negatif', async () => {
  const d = await db();
  try {
    const o = (await one(d, `SELECT id FROM public.orders LIMIT 1`)).id;
    await assert.rejects(d.query(`INSERT INTO public.order_payments(order_id, tipe, nominal) VALUES ('${o}', 'refund', -1000)`), /order_payments_tipe_check/);
    await d.exec(REFUND);
    await d.query(`INSERT INTO public.order_payments(order_id, tipe, nominal) VALUES ('${o}', 'refund', -1000)`);
    await assert.rejects(d.query(`INSERT INTO public.order_payments(order_id, tipe, nominal) VALUES ('${o}', 'refund', 1000)`), /order_payments_nominal_tanda_check/);
    await assert.rejects(d.query(`INSERT INTO public.order_payments(order_id, tipe, nominal) VALUES ('${o}', 'dp', -1000)`), /order_payments_nominal_tanda_check/);
    await d.query(`INSERT INTO public.order_payments(order_id, tipe, nominal) VALUES ('${o}', 'dp', 5000)`);
    await d.exec(REFUND); // dijalankan ulang: tetap lolos verifikasi
  } finally {
    await d.close();
  }
});
