-- Profil karyawan dari keterangan Gaji Manual lama + tautkan (2026-10-10) — DATA.
--
-- Rincian Gaji Manual hasil migrasi `…_gaji_manual_ke_hr.sql` (sumber 'migrasi', Agt–3 Okt 2026)
-- hanya berisi teks bebas "untuk siapa" dan belum tertaut ke profil karyawan; produksi belum punya
-- profil sama sekali. Keputusan pemilik: buat profilnya dari keterangan itu dan tautkan sekalian.
--
-- File ini sengaja TIDAK memuat nama atau angka gaji: hanya aturan & invarian.
-- - Nama = keterangan dikurangi kata baku (GAJI/KASBON, MINGGUAN/BULANAN, sapaan MAS/MBAH, bagian
--   PRODUKSI/OPERATOR/DESIGN/CS/PROJECT), dicocokkan per KATA UTUH — nama yang memuat nama lain
--   tetap dua orang. Tiap baris wajib menyisakan tepat satu kata, kalau tidak seluruhnya batal.
-- - Siklus: MINGGUAN → weekly, BULANAN → monthly; satu nama dengan keduanya → batal.
-- - Profil bernama sama (tanpa beda huruf besar/kecil) yang sudah ada dipakai ulang, tidak diubah.
-- - Profil baru hanya nama + siklus. Sisanya bawaan form HR: gaji pokok 0 (payroll melewatinya
--   dengan peringatan sampai diisi), status kontrak, kuota cuti 12, tanpa tanggal masuk & akun.
-- - Baris KASBON ikut ditautkan sebagai bagian gaji (memang dibukukan ke 5-4001) — tidak dibuat
--   menjadi kasbon HR, supaya tidak terpotong dua kali. Jurnal & nominal tidak disentuh.
--
-- INSERT/UPDATE saja (alat apply_migration aman). Dijalankan kedua kali: gagal di CREATE TABLE
-- arsip, tanpa mengubah apa pun. Membatalkan (satu transaksi):
--   UPDATE public.payroll_manual_entries SET employee_id = NULL
--    WHERE id IN (SELECT entry_id FROM public.gaji_manual_tautan_arsip_20261010);
--   DELETE FROM public.employee_profiles
--    WHERE id IN (SELECT employee_id FROM public.gaji_manual_tautan_arsip_20261010 WHERE profil_baru);

SET LOCAL lock_timeout = '10s';

-- 1. Baris yang diproses, dipecah per kata (huruf besar, selain huruf jadi spasi).
CREATE TEMP TABLE gm_baris ON COMMIT DROP AS
SELECT p.id AS entry_id, p.tanggal, p.nominal,
       array_remove(regexp_split_to_array(
         upper(regexp_replace(coalesce(p.keterangan, ''), '[^[:alpha:]]+', ' ', 'g')), '\s+'), '') AS kata
FROM public.payroll_manual_entries p
WHERE p.sumber = 'migrasi' AND p.coa_kode = '5-4001' AND p.employee_id IS NULL;

CREATE TEMP TABLE gm_nama ON COMMIT DROP AS
SELECT b.entry_id, b.tanggal, b.nominal,
       (SELECT array_agg(k) FROM unnest(b.kata) AS k
         WHERE k NOT IN ('GAJI', 'KASBON', 'MINGGUAN', 'BULANAN', 'MAS', 'MBAH',
                         'PRODUKSI', 'OPERATOR', 'DESIGN', 'CS', 'PROJECT')) AS sisa,
       'MINGGUAN' = ANY (b.kata) AS mingguan,
       'BULANAN'  = ANY (b.kata) AS bulanan
FROM gm_baris b;

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM gm_nama WHERE coalesce(array_length(sisa, 1), 0) <> 1;
  IF n > 0 THEN
    RAISE EXCEPTION '% baris Gaji Manual tidak menyisakan tepat satu nama — tautkan manual lewat HR', n;
  END IF;
END $$;

-- 2. Satu baris per nama; siklus dari kata MINGGUAN/BULANAN.
CREATE TEMP TABLE gm_orang ON COMMIT DROP AS
SELECT initcap(lower(sisa[1])) AS nama,
       bool_or(mingguan)       AS mingguan,
       bool_or(bulanan)        AS bulanan,
       NULL::uuid              AS employee_id,
       false                   AS profil_baru
FROM gm_nama
GROUP BY sisa[1];

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM gm_orang WHERE mingguan AND bulanan;
  IF n > 0 THEN
    RAISE EXCEPTION '% nama punya catatan MINGGUAN dan BULANAN sekaligus — siklusnya tidak bisa ditebak', n;
  END IF;
  SELECT count(*) INTO n FROM gm_orang o
   WHERE (SELECT count(*) FROM public.employee_profiles e WHERE lower(btrim(e.nama)) = lower(o.nama)) > 1;
  IF n > 0 THEN
    RAISE EXCEPTION '% nama cocok dengan lebih dari satu profil karyawan — tautkan manual lewat HR', n;
  END IF;
END $$;

-- 3. Pakai profil yang sudah ada (nama sama), sisanya dibuat.
UPDATE gm_orang o SET employee_id = e.id
FROM public.employee_profiles e
WHERE lower(btrim(e.nama)) = lower(o.nama);

WITH baru AS (
  INSERT INTO public.employee_profiles (nama, pay_cycle)
  SELECT nama, CASE WHEN mingguan THEN 'weekly' ELSE 'monthly' END
  FROM gm_orang WHERE employee_id IS NULL
  RETURNING id, nama
)
UPDATE gm_orang o SET employee_id = baru.id, profil_baru = true
FROM baru WHERE baru.nama = o.nama;

-- 4. Arsip: baris mana ditautkan ke siapa, profil mana yang baru dibuat. Hanya service_role.
--    Sengaja tanpa IF NOT EXISTS: arsip yang sudah ada berarti migrasi ini sudah jalan.
CREATE TABLE public.gaji_manual_tautan_arsip_20261010 AS
SELECT n.entry_id, o.employee_id, o.profil_baru, now() AS diarsipkan_at
FROM gm_nama n
JOIN gm_orang o ON o.nama = initcap(lower(n.sisa[1]));

ALTER TABLE public.gaji_manual_tautan_arsip_20261010 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gaji_manual_tautan_arsip_20261010 FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.gaji_manual_tautan_arsip_20261010 TO service_role;
CREATE POLICY "service_role_all" ON public.gaji_manual_tautan_arsip_20261010
  FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMENT ON TABLE public.gaji_manual_tautan_arsip_20261010 IS
  'Arsip audit — rincian Gaji Manual lama yang ditautkan otomatis dari keterangannya (migrasi profil_dari_gaji_manual). Jangan dihapus.';

-- 5. Tautkan. Jurnal & nominal tidak disentuh.
UPDATE public.payroll_manual_entries p SET employee_id = a.employee_id
FROM public.gaji_manual_tautan_arsip_20261010 a
WHERE p.id = a.entry_id AND p.employee_id IS NULL;

-- 6. Audit HR — catatan tanpa nama, formatnya sama dengan Worker (PUT /hr/payroll/manual/:id).
INSERT INTO public.hr_audit_log (entity, entity_id, employee_id, action, after, note)
SELECT 'employee', o.employee_id, o.employee_id, 'create',
       jsonb_build_object('nama', o.nama, 'pay_cycle', CASE WHEN o.mingguan THEN 'weekly' ELSE 'monthly' END),
       'Dibuat dari keterangan Gaji Manual (migrasi 10 Okt 2026) — lengkapi gaji pokok, status kerja, tanggal masuk'
FROM gm_orang o
WHERE o.profil_baru;

INSERT INTO public.hr_audit_log (entity, entity_id, employee_id, action, before, after, note)
SELECT 'payroll_manual', a.entry_id, a.employee_id, 'link',
       jsonb_build_object('employee_id', NULL, 'nominal', n.nominal),
       jsonb_build_object('employee_id', a.employee_id, 'nominal', n.nominal),
       format('Gaji manual %s Rp%s — ditautkan otomatis dari keterangannya; jurnal tidak berubah',
              n.tanggal, replace(to_char(round(n.nominal), 'FM999,999,999,990'), ',', '.'))
FROM public.gaji_manual_tautan_arsip_20261010 a
JOIN gm_nama n ON n.entry_id = a.entry_id;

-- 7. Verifikasi — meleset → seluruh migrasi batal.
DO $$
DECLARE
  v_baris int;
  v_arsip int;
BEGIN
  SELECT count(*) INTO v_baris FROM gm_nama;
  SELECT count(*) INTO v_arsip FROM public.gaji_manual_tautan_arsip_20261010;
  IF v_arsip <> v_baris THEN
    RAISE EXCEPTION 'Arsip % baris, seharusnya %', v_arsip, v_baris;
  END IF;

  IF EXISTS (SELECT 1 FROM public.payroll_manual_entries
             WHERE sumber = 'migrasi' AND coa_kode = '5-4001' AND employee_id IS NULL) THEN
    RAISE EXCEPTION 'Masih ada rincian Gaji Manual hasil migrasi yang belum tertaut';
  END IF;

  -- Tiap baris tertaut ke profil yang namanya = nama dari keterangannya sendiri
  IF EXISTS (
    SELECT 1
    FROM public.gaji_manual_tautan_arsip_20261010 a
    JOIN gm_nama n ON n.entry_id = a.entry_id
    JOIN public.payroll_manual_entries p ON p.id = a.entry_id
    LEFT JOIN public.employee_profiles e ON e.id = p.employee_id
    WHERE p.employee_id IS DISTINCT FROM a.employee_id
       OR e.id IS NULL
       OR lower(btrim(e.nama)) <> lower(n.sisa[1])
  ) THEN
    RAISE EXCEPTION 'Ada rincian yang tertaut ke profil dengan nama berbeda dari keterangannya';
  END IF;

  -- Tiap nama → tepat satu profil
  IF EXISTS (SELECT 1 FROM gm_orang o
             WHERE (SELECT count(*) FROM public.employee_profiles e WHERE lower(btrim(e.nama)) = lower(o.nama)) <> 1) THEN
    RAISE EXCEPTION 'Ada nama dengan profil ganda sesudah migrasi';
  END IF;

  -- Nominal tidak berubah
  IF (SELECT coalesce(sum(p.nominal), 0) FROM public.payroll_manual_entries p WHERE p.id IN (SELECT entry_id FROM gm_nama))
     <> (SELECT coalesce(sum(nominal), 0) FROM gm_nama) THEN
    RAISE EXCEPTION 'Total nominal rincian Gaji Manual berubah';
  END IF;

  -- now() = awal transaksi ini, jadi hanya catatan yang ditulis migrasi ini yang terhitung
  IF (SELECT count(*) FROM public.hr_audit_log
      WHERE entity = 'payroll_manual' AND action = 'link' AND created_at = now()
        AND entity_id IN (SELECT entry_id FROM public.gaji_manual_tautan_arsip_20261010)) <> v_arsip THEN
    RAISE EXCEPTION 'Catatan audit tautan tidak lengkap';
  END IF;
END $$;
