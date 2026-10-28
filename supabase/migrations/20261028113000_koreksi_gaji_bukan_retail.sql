-- Koreksi data (keputusan pemilik 28 Okt 2026): satu profil karyawan yang dibuat migrasi
-- 20261010130000_profil_dari_gaji_manual BUKAN karyawan retail — "salah input dari awal". Gaji
-- manualnya (rincian HR hasil migrasi gaji manual → HR, Agt & Sep 2026) ikut dibukukan sebagai
-- Biaya Gaji retail yang dibayar dari rekening retail, padahal menurut mutasi rekening yang
-- diperiksa pemilik uang itu tidak pernah keluar dari rekening retail.
--
-- Koreksi, dalam satu transaksi:
--   1. arsip `koreksi_gaji_bukan_retail_arsip_20261028`: profil, rinciannya, dan jurnal + baris jurnal
--      yang tersentuh, sebelum diubah;
--   2. tiap jurnal gaji gabungan: baris 5-4001 (debit) dan baris kas/bank (kredit, `kas_kode` rincian)
--      dikurangi sebesar rincian orang ini; memo "N pembayaran" disesuaikan;
--   3. rincian gaji manualnya dihapus, profilnya dihapus (PIN mesin sudah dilepas lewat audit
--      `attendance_mapping`/`unmap`), satu baris hr_audit_log entity `employee` action `delete`;
--   4. verifikasi: tiap jurnal tetap seimbang, Σ rincian 5-4001 = baris 5-4001, total baris turun
--      PERSIS sebesar rincian yang dihapus — kalau meleset, seluruh koreksi batal.
-- Profil sudah tidak ada (DB baru / sudah dikoreksi) → dilewati tanpa error.
-- Nama dan angka sengaja tidak ditulis di sini (repo ini tidak memuat nama/angka gaji).

CREATE TABLE IF NOT EXISTS public.koreksi_gaji_bukan_retail_arsip_20261028 (
  jenis      TEXT NOT NULL CHECK (jenis IN ('profil', 'rincian', 'jurnal', 'jurnal_baris')),
  data       JSONB NOT NULL,
  diarsip_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.koreksi_gaji_bukan_retail_arsip_20261028 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.koreksi_gaji_bukan_retail_arsip_20261028 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.koreksi_gaji_bukan_retail_arsip_20261028 TO service_role;

DO $$
DECLARE
  v_emp   CONSTANT uuid := '5d7a9c2e-82bb-4d74-8a1c-5c8d0550e977';
  v_je    uuid[];
  r       RECORD;
  v_n     INTEGER;
  v_sisa  INTEGER;
  v_hapus NUMERIC;
  v_debit_lama NUMERIC;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM employee_profiles WHERE id = v_emp) THEN
    RAISE NOTICE 'Profil % tidak ada — koreksi dilewati', v_emp;
    RETURN;
  END IF;

  -- Penjaga: data lain yang menunjuk profil ini (FK RESTRICT) atau periode tutup buku.
  IF EXISTS (SELECT 1 FROM payroll_items WHERE employee_id = v_emp)
     OR EXISTS (SELECT 1 FROM leave_requests WHERE employee_id = v_emp)
     OR EXISTS (SELECT 1 FROM overtime_requests WHERE employee_id = v_emp)
     OR EXISTS (SELECT 1 FROM employee_loans WHERE employee_id = v_emp)
     OR EXISTS (SELECT 1 FROM attendance_day_adjustments WHERE employee_id = v_emp)
     OR EXISTS (SELECT 1 FROM payroll_attendance_leave_deductions WHERE employee_id = v_emp) THEN
    RAISE EXCEPTION 'Profil masih dipakai payroll/cuti/SPKL/kasbon/koreksi absensi — koreksi dibatalkan';
  END IF;
  IF EXISTS (
    SELECT 1 FROM payroll_manual_entries m
    JOIN closed_periods c ON m.tanggal BETWEEN c.period_start AND c.period_end
    WHERE m.employee_id = v_emp
  ) THEN
    RAISE EXCEPTION 'Rincian gaji ada di periode yang sudah tutup buku — koreksi dibatalkan';
  END IF;
  IF EXISTS (SELECT 1 FROM payroll_manual_entries WHERE employee_id = v_emp AND (coa_kode <> '5-4001' OR nominal <= 0 OR kas_kode IS NULL)) THEN
    RAISE EXCEPTION 'Rincian bukan beban gaji 5-4001 bernominal positif dengan akun kas — koreksi dibatalkan';
  END IF;

  SELECT array_agg(DISTINCT je_id) INTO v_je FROM payroll_manual_entries WHERE employee_id = v_emp;
  SELECT coalesce(sum(nominal), 0) INTO v_hapus FROM payroll_manual_entries WHERE employee_id = v_emp;
  SELECT coalesce(sum(debit), 0) INTO v_debit_lama FROM journal_lines WHERE journal_entry_id = ANY (coalesce(v_je, '{}'));

  -- 1. Arsip
  INSERT INTO koreksi_gaji_bukan_retail_arsip_20261028 (jenis, data)
    SELECT 'profil', to_jsonb(e) FROM employee_profiles e WHERE e.id = v_emp;
  INSERT INTO koreksi_gaji_bukan_retail_arsip_20261028 (jenis, data)
    SELECT 'rincian', to_jsonb(m) FROM payroll_manual_entries m WHERE m.employee_id = v_emp;
  INSERT INTO koreksi_gaji_bukan_retail_arsip_20261028 (jenis, data)
    SELECT 'jurnal', to_jsonb(je) FROM journal_entries je WHERE je.id = ANY (coalesce(v_je, '{}'));
  INSERT INTO koreksi_gaji_bukan_retail_arsip_20261028 (jenis, data)
    SELECT 'jurnal_baris', to_jsonb(l) FROM journal_lines l WHERE l.journal_entry_id = ANY (coalesce(v_je, '{}'));

  -- 2. Kurangi baris beban & kas tiap jurnal gabungan
  FOR r IN
    SELECT je_id, kas_kode, sum(nominal) AS jumlah, count(*) AS n
    FROM payroll_manual_entries WHERE employee_id = v_emp
    GROUP BY je_id, kas_kode
  LOOP
    UPDATE journal_lines l SET debit = l.debit - r.jumlah
    FROM chart_of_accounts c
    WHERE c.id = l.coa_id AND c.kode = '5-4001' AND l.journal_entry_id = r.je_id AND l.debit >= r.jumlah;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'Jurnal %: baris 5-4001 tidak tepat satu (%)', r.je_id, v_n; END IF;

    UPDATE journal_lines l SET kredit = l.kredit - r.jumlah
    FROM chart_of_accounts c
    WHERE c.id = l.coa_id AND c.kode = r.kas_kode AND l.journal_entry_id = r.je_id AND l.kredit >= r.jumlah;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'Jurnal %: baris kas % tidak tepat satu (%)', r.je_id, r.kas_kode, v_n; END IF;

    SELECT count(*) - r.n INTO v_sisa FROM payroll_manual_entries WHERE je_id = r.je_id;
    UPDATE journal_entries
    SET memo = regexp_replace(memo, '\d+ pembayaran', v_sisa || ' pembayaran')
    WHERE id = r.je_id;
  END LOOP;

  -- 3. Rincian & profil
  DELETE FROM payroll_manual_entries WHERE employee_id = v_emp;
  INSERT INTO hr_audit_log (entity, entity_id, employee_id, action, actor_id, before, after, note)
  VALUES ('employee', v_emp, NULL, 'delete', NULL,
    (SELECT data FROM koreksi_gaji_bukan_retail_arsip_20261028 WHERE jenis = 'profil' AND data->>'id' = v_emp::text ORDER BY diarsip_at DESC LIMIT 1),
    NULL,
    'Bukan karyawan retail, salah input sejak awal — profil & gaji manualnya dihapus (pemilik 28 Okt 2026). Arsip: koreksi_gaji_bukan_retail_arsip_20261028');
  DELETE FROM employee_profiles WHERE id = v_emp;

  -- 4. Verifikasi
  IF EXISTS (SELECT 1 FROM employee_profiles WHERE id = v_emp) THEN
    RAISE EXCEPTION 'Profil masih ada';
  END IF;
  FOR r IN SELECT unnest(coalesce(v_je, '{}')) AS je LOOP
    IF (SELECT coalesce(sum(debit) - sum(kredit), 0) FROM journal_lines WHERE journal_entry_id = r.je) <> 0 THEN
      RAISE EXCEPTION 'Jurnal % tidak seimbang sesudah koreksi', r.je;
    END IF;
    IF (SELECT coalesce(sum(nominal), 0) FROM payroll_manual_entries WHERE je_id = r.je AND coa_kode = '5-4001')
       <> (SELECT coalesce(sum(l.debit - l.kredit), 0) FROM journal_lines l JOIN chart_of_accounts c ON c.id = l.coa_id
           WHERE l.journal_entry_id = r.je AND c.kode = '5-4001') THEN
      RAISE EXCEPTION 'Jurnal %: rincian HR ≠ baris 5-4001 sesudah koreksi', r.je;
    END IF;
  END LOOP;
  IF v_debit_lama - (SELECT coalesce(sum(debit), 0) FROM journal_lines WHERE journal_entry_id = ANY (coalesce(v_je, '{}'))) <> v_hapus THEN
    RAISE EXCEPTION 'Total debit tidak turun persis sebesar rincian yang dihapus';
  END IF;
END $$;
