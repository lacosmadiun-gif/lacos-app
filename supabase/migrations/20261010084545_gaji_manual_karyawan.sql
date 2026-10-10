-- Gaji manual per karyawan (2026-10-10) — EXPAND saja.
--
-- Rincian gaji manual (payroll_manual_entries: Kas Keluar/Masuk & Jurnal Manual yang menyentuh
-- akun gaji) sampai sekarang hanya teks bebas "untuk siapa". Keputusan pemilik: penerima dipilih
-- dari profil karyawan — wajib, kecuali ditandai "penerima belum punya profil" — dan baris lama
-- ditautkan lewat tombol Tautkan di HR → Gaji Manual. Kolom ini menautkan baris ke profilnya.
--
-- ON DELETE SET NULL: profil yang dihapus tidak menghapus catatan gajinya — barisnya kembali
-- "belum ditautkan", jurnalnya tetap utuh.
--
-- Worker yang sedang online tidak menulis kolom ini (nullable, tanpa default) — aman.
-- Tanpa perintah hapus apa pun: alat apply_migration menggantung pada perintah destruktif.

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.payroll_manual_entries
  ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES public.employee_profiles(id) ON DELETE SET NULL;

-- Riwayat gaji per karyawan & peringatan bayar dobel di payroll membaca per karyawan per tanggal.
CREATE INDEX IF NOT EXISTS payroll_manual_entries_employee_idx
  ON public.payroll_manual_entries (employee_id, tanggal DESC) WHERE employee_id IS NOT NULL;

COMMENT ON COLUMN public.payroll_manual_entries.employee_id IS
  'Penerima (profil karyawan). NULL = belum ditautkan (data lama, atau penerima belum punya profil).';

-- ── Verifikasi ─────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'payroll_manual_entries' AND column_name = 'employee_id') THEN
    RAISE EXCEPTION 'kolom payroll_manual_entries.employee_id tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.payroll_manual_entries'::regclass AND contype = 'f'
                   AND confrelid = 'public.employee_profiles'::regclass AND confdeltype = 'n') THEN
    RAISE EXCEPTION 'FK payroll_manual_entries.employee_id → employee_profiles (ON DELETE SET NULL) tidak terbentuk';
  END IF;
  IF to_regclass('public.payroll_manual_entries_employee_idx') IS NULL THEN
    RAISE EXCEPTION 'indeks payroll_manual_entries_employee_idx tidak terbentuk';
  END IF;
END $$;
