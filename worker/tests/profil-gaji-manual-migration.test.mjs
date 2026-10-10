import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const mig = (f) => readFile(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8');
const M1 = await mig('20261010041527_gaji_manual_hr.sql');
const M4 = await mig('20261010084545_gaji_manual_karyawan.sql');
const PROFIL = await mig('20261010130000_profil_dari_gaji_manual.sql');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JE = uid(900);

// Skema minimum (kolom & bawaan sama dengan produksi) + rincian Gaji Manual sintetis.
async function db({ profil = [], baris = [] } = {}) {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.employee_profiles(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE, nama text,
      employment_status text DEFAULT 'contract' CHECK (employment_status IN ('permanent','contract','freelance','intern')),
      join_date date, leave_quota integer DEFAULT 12, basic_salary numeric DEFAULT 0, allowance numeric DEFAULT 0,
      pay_cycle text NOT NULL DEFAULT 'monthly' CHECK (pay_cycle IN ('monthly','weekly')),
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE public.hr_audit_log(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity text NOT NULL, entity_id uuid,
      employee_id uuid REFERENCES public.employee_profiles(id) ON DELETE SET NULL, action text NOT NULL,
      actor_id uuid, before jsonb, after jsonb, note text, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.journal_entries(id uuid PRIMARY KEY, tanggal date NOT NULL, memo text);
    INSERT INTO public.journal_entries VALUES ('${JE}', '2026-10-03', 'Gaji karyawan — rincian di HR');
  `);
  await d.exec(M1);
  await d.exec(M4);
  for (const [id, nama, pay] of profil) {
    await d.query('INSERT INTO public.employee_profiles(id, nama, pay_cycle) VALUES ($1, $2, $3)', [id, nama, pay]);
  }
  for (const [n, keterangan, nominal, { sumber = 'migrasi', coa = '5-4001', emp = null, tgl = '2026-08-25' } = {}] of baris) {
    await d.query(`INSERT INTO public.payroll_manual_entries(id, je_id, tanggal, coa_kode, nominal, keterangan, sumber, employee_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [uid(n), JE, tgl, coa, nominal, keterangan, sumber, emp]);
  }
  return d;
}
const rows = async (d, s, p) => (await d.query(s, p)).rows;
const one = async (d, s, p) => (await rows(d, s, p))[0];
const OSCAR = uid(50);

// Nama sintetis yang saling memuat (KILO ⊂ KILOS, ECHO ⊂ BECHO) — harus tetap orang berbeda.
const BARIS = [
  [1, 'KASBON MAS KILO', 200000, { tgl: '2026-08-13' }],
  [2, 'GAJI MINGGUAN MAS KILO PRODUKSI', 500000, { tgl: '2026-08-15' }],
  [3, 'GAJI KILO MINGGUAN (PRODUKSI)', 480000, { tgl: '2026-09-05' }],
  [4, 'GAJI BULANAN KILOS PROJECT', 2000000],
  [5, 'GAJI MINGGUAN ECHO OPERATOR', 300000, { tgl: '2026-08-22' }],
  [6, 'KASBON MBAH BECHO', 100000, { tgl: '2026-08-19' }],
  [7, 'GAJI BULANAN MBAH BECHO', 400000],
  [8, 'GAJI BULANAN OSCAR CS', 1500000, { tgl: '2026-09-25' }],
  // Tidak diproses: bukan hasil migrasi / sudah tertaut / bukan akun 5-4001
  [9, 'GAJI BULANAN ZULU', 700000, { sumber: 'kas_keluar' }],
  [10, 'GAJI BULANAN OSCAR', 1400000, { emp: OSCAR }],
  [11, 'GAJI BULANAN KILO', 50000, { coa: '2-1004' }],
];

test('profil dari keterangan Gaji Manual: nama per kata utuh, siklus, profil lama dipakai ulang, arsip & audit', async () => {
  const d = await db({ profil: [[OSCAR, 'oscar ', 'weekly']], baris: BARIS });
  try {
    const totalAwal = (await one(d, 'SELECT sum(nominal)::text AS s FROM public.payroll_manual_entries')).s;
    await d.exec(PROFIL);

    const profil = await rows(d, `SELECT nama, pay_cycle, basic_salary::int AS gaji, employment_status AS status, leave_quota, user_id
                                  FROM public.employee_profiles ORDER BY nama`);
    assert.deepEqual(profil.map(p => [p.nama, p.pay_cycle]), [
      ['Becho', 'monthly'], ['Echo', 'weekly'], ['Kilo', 'weekly'], ['Kilos', 'monthly'], ['oscar ', 'weekly'],
    ], 'Oscar dipakai ulang tanpa diubah, tidak dibuat dobel');
    for (const p of profil.filter(x => x.nama !== 'oscar ')) {
      assert.deepEqual([p.gaji, p.status, p.leave_quota, p.user_id], [0, 'contract', 12, null], 'bawaan form HR');
    }

    const tautan = await rows(d, `SELECT right(m.id::text, 2)::int AS n, e.nama FROM public.payroll_manual_entries m
                                  LEFT JOIN public.employee_profiles e ON e.id = m.employee_id ORDER BY 1`);
    assert.deepEqual(tautan.map(t => [t.n, t.nama]), [
      [1, 'Kilo'], [2, 'Kilo'], [3, 'Kilo'], [4, 'Kilos'], [5, 'Echo'], [6, 'Becho'], [7, 'Becho'], [8, 'oscar '],
      [9, null], [10, 'oscar '], [11, null],
    ]);
    assert.equal((await one(d, 'SELECT sum(nominal)::text AS s FROM public.payroll_manual_entries')).s, totalAwal, 'nominal tidak berubah');

    const arsip = await rows(d, `SELECT right(entry_id::text, 2)::int AS n, profil_baru FROM public.gaji_manual_tautan_arsip_20261010 ORDER BY 1`);
    assert.deepEqual(arsip.map(a => [a.n, a.profil_baru]), [[1, true], [2, true], [3, true], [4, true], [5, true], [6, true], [7, true], [8, false]]);
    assert.equal((await one(d, `SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'gaji_manual_tautan_arsip_20261010'`)).r, true);

    const audit = await rows(d, 'SELECT entity, action, note, after FROM public.hr_audit_log');
    assert.equal(audit.filter(a => a.entity === 'employee' && a.action === 'create').length, 4);
    const link = audit.filter(a => a.entity === 'payroll_manual' && a.action === 'link');
    assert.equal(link.length, 8);
    assert.ok(link.some(a => a.note.startsWith('Gaji manual 2026-09-25 Rp1.500.000')), link.map(a => a.note).join(' | '));
    assert.ok(audit.every(a => !/kilo|echo|oscar/i.test(a.note)), 'catatan audit tanpa nama');

    // Jalan kedua kali: gagal di arsip, tidak ada yang berubah
    await assert.rejects(d.exec(PROFIL), /already exists/);
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.employee_profiles')).n, 5);
    assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.hr_audit_log')).n, 12);
  } finally {
    await d.close();
  }
});

test('keterangan yang tidak bisa dibaca → seluruh migrasi batal, tidak ada profil/arsip', async () => {
  const kasus = [
    [{ baris: [[1, 'GAJI KILO DAN ECHO', 100000], [2, 'GAJI BULANAN BRAVO', 100000]] }, /tepat satu nama/],
    [{ baris: [[1, 'GAJI MINGGUAN KILO', 100000], [2, 'GAJI BULANAN KILO PRODUKSI', 100000]] }, /MINGGUAN dan BULANAN/],
    [{ baris: [[1, 'GAJI BULANAN', 100000]] }, /tepat satu nama/],
    [{ profil: [[uid(51), 'Kilo', 'weekly'], [uid(52), 'KILO', 'weekly']], baris: [[1, 'GAJI MINGGUAN KILO', 100000]] }, /lebih dari satu profil/],
  ];
  for (const [isi, pesan] of kasus) {
    const d = await db(isi);
    try {
      const sebelum = (await one(d, 'SELECT count(*)::int AS n FROM public.employee_profiles')).n;
      await assert.rejects(d.exec(PROFIL), pesan);
      assert.equal((await one(d, 'SELECT count(*)::int AS n FROM public.employee_profiles')).n, sebelum);
      assert.equal((await one(d, 'SELECT count(employee_id)::int AS n FROM public.payroll_manual_entries')).n, 0);
      assert.equal((await one(d, `SELECT to_regclass('public.gaji_manual_tautan_arsip_20261010') AS t`)).t, null);
    } finally {
      await d.close();
    }
  }
});
