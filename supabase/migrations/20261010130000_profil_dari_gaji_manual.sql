-- Profil karyawan dari keterangan Gaji Manual lama + tautkan (2026-10-10) — DATA, dijalankan pemilik.
-- Tanpa nama/angka di file. Nama = keterangan dikurangi kata baku, per KATA UTUH; tiap baris wajib
-- sisa tepat satu kata. MINGGUAN → weekly, BULANAN → monthly. Profil bernama sama dipakai ulang.
-- Profil baru: nama + siklus saja (gaji pokok 0 → payroll melewatinya sampai diisi). Baris KASBON
-- ditautkan sebagai bagian gaji (dibukukan ke 5-4001), bukan kasbon HR. Jurnal & nominal tetap.
-- Satu query: gagal di mana pun → seluruhnya batal. Jalan kedua kali: gagal di CREATE TABLE arsip.
-- Batal: UPDATE payroll_manual_entries SET employee_id = NULL WHERE id IN (SELECT entry_id FROM <arsip>);
--        DELETE FROM employee_profiles WHERE id IN (SELECT employee_id FROM <arsip> WHERE profil_baru);

CREATE TEMP TABLE gm_nama ON COMMIT DROP AS
SELECT b.entry_id, b.tanggal, b.nominal,
       ARRAY(SELECT k FROM unnest(b.kata) AS k WHERE k <> ALL (ARRAY['GAJI', 'KASBON', 'MINGGUAN', 'BULANAN',
             'MAS', 'MBAH', 'PRODUKSI', 'OPERATOR', 'DESIGN', 'CS', 'PROJECT'])) AS sisa,
       'MINGGUAN' = ANY (b.kata) AS mingguan,
       'BULANAN' = ANY (b.kata) AS bulanan
FROM (SELECT id AS entry_id, tanggal, nominal,
             array_remove(string_to_array(upper(regexp_replace(coalesce(keterangan, ''), '[^[:alpha:]]+', ' ', 'g')), ' '), '') AS kata
      FROM public.payroll_manual_entries
      WHERE sumber = 'migrasi' AND coa_kode = '5-4001' AND employee_id IS NULL) AS b;

CREATE TEMP TABLE gm_orang ON COMMIT DROP AS
SELECT initcap(lower(sisa[1])) AS nama, bool_or(mingguan) AS mingguan, bool_or(bulanan) AS bulanan,
       NULL::uuid AS employee_id, false AS profil_baru
FROM gm_nama WHERE cardinality(sisa) = 1
GROUP BY sisa[1];

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM gm_nama WHERE cardinality(sisa) <> 1) THEN
    RAISE EXCEPTION 'Ada keterangan Gaji Manual yang tidak menyisakan tepat satu nama — tautkan manual lewat HR';
  END IF;
  IF EXISTS (SELECT 1 FROM gm_orang WHERE mingguan AND bulanan) THEN
    RAISE EXCEPTION 'Ada nama dengan catatan MINGGUAN dan BULANAN sekaligus — siklusnya tidak bisa ditebak';
  END IF;
  IF EXISTS (SELECT 1 FROM gm_orang o
             WHERE (SELECT count(*) FROM public.employee_profiles e WHERE lower(btrim(e.nama)) = lower(o.nama)) > 1) THEN
    RAISE EXCEPTION 'Ada nama yang cocok dengan lebih dari satu profil karyawan — tautkan manual lewat HR';
  END IF;
END $$;

-- Profil yang sudah ada dipakai ulang (tidak diubah), sisanya dibuat.
UPDATE gm_orang o SET employee_id = e.id
FROM public.employee_profiles e WHERE lower(btrim(e.nama)) = lower(o.nama);

WITH baru AS (
  INSERT INTO public.employee_profiles (nama, pay_cycle)
  SELECT nama, CASE WHEN mingguan THEN 'weekly' ELSE 'monthly' END FROM gm_orang WHERE employee_id IS NULL
  RETURNING id, nama
)
UPDATE gm_orang o SET employee_id = baru.id, profil_baru = true FROM baru WHERE baru.nama = o.nama;

-- Arsip (hanya service_role). Sengaja tanpa IF NOT EXISTS.
CREATE TABLE public.gaji_manual_tautan_arsip_20261010 AS
SELECT n.entry_id, o.employee_id, o.profil_baru, now() AS diarsipkan_at
FROM gm_nama n JOIN gm_orang o ON o.nama = initcap(lower(n.sisa[1]));
ALTER TABLE public.gaji_manual_tautan_arsip_20261010 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gaji_manual_tautan_arsip_20261010 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.gaji_manual_tautan_arsip_20261010 TO service_role;
CREATE POLICY "service_role_all" ON public.gaji_manual_tautan_arsip_20261010
  FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMENT ON TABLE public.gaji_manual_tautan_arsip_20261010 IS
  'Arsip audit — Gaji Manual lama yang ditautkan dari keterangannya (migrasi profil_dari_gaji_manual). Jangan dihapus.';

UPDATE public.payroll_manual_entries p SET employee_id = a.employee_id
FROM public.gaji_manual_tautan_arsip_20261010 a
WHERE p.id = a.entry_id AND p.employee_id IS NULL;

-- Audit HR, tanpa nama di catatan (format sama dengan Worker).
INSERT INTO public.hr_audit_log (entity, entity_id, employee_id, action, after, note)
SELECT 'employee', employee_id, employee_id, 'create',
       jsonb_build_object('nama', nama, 'pay_cycle', CASE WHEN mingguan THEN 'weekly' ELSE 'monthly' END),
       'Dibuat dari keterangan Gaji Manual (migrasi 10 Okt 2026) — lengkapi gaji pokok, status kerja, tanggal masuk'
FROM gm_orang WHERE profil_baru;

INSERT INTO public.hr_audit_log (entity, entity_id, employee_id, action, before, after, note)
SELECT 'payroll_manual', a.entry_id, a.employee_id, 'link',
       jsonb_build_object('employee_id', NULL, 'nominal', n.nominal),
       jsonb_build_object('employee_id', a.employee_id, 'nominal', n.nominal),
       format('Gaji manual %s Rp%s — ditautkan otomatis dari keterangannya; jurnal tidak berubah',
              n.tanggal, replace(to_char(round(n.nominal), 'FM999,999,999,990'), ',', '.'))
FROM public.gaji_manual_tautan_arsip_20261010 a JOIN gm_nama n USING (entry_id);

-- Verifikasi — meleset → seluruhnya batal.
DO $$ BEGIN
  IF (SELECT count(*) FROM public.gaji_manual_tautan_arsip_20261010) <> (SELECT count(*) FROM gm_nama) THEN
    RAISE EXCEPTION 'Arsip tidak lengkap';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_manual_entries
             WHERE sumber = 'migrasi' AND coa_kode = '5-4001' AND employee_id IS NULL) THEN
    RAISE EXCEPTION 'Masih ada rincian Gaji Manual hasil migrasi yang belum tertaut';
  END IF;
  IF EXISTS (SELECT 1 FROM gm_nama n
             JOIN public.payroll_manual_entries p ON p.id = n.entry_id
             LEFT JOIN public.employee_profiles e ON e.id = p.employee_id
             WHERE e.id IS NULL OR lower(btrim(e.nama)) <> lower(n.sisa[1]) OR p.nominal <> n.nominal) THEN
    RAISE EXCEPTION 'Ada rincian yang tertaut ke nama lain atau nominalnya berubah';
  END IF;
  IF EXISTS (SELECT 1 FROM gm_orang o
             WHERE (SELECT count(*) FROM public.employee_profiles e WHERE lower(btrim(e.nama)) = lower(o.nama)) <> 1) THEN
    RAISE EXCEPTION 'Ada nama dengan profil ganda sesudah migrasi';
  END IF;
  -- now() = awal transaksi ini: hanya catatan yang ditulis query ini yang terhitung
  IF (SELECT count(*) FROM public.hr_audit_log WHERE entity = 'payroll_manual' AND action = 'link' AND created_at = now())
     <> (SELECT count(*) FROM gm_nama) THEN
    RAISE EXCEPTION 'Catatan audit tautan tidak lengkap';
  END IF;
END $$;
