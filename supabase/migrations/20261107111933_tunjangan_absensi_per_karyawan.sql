-- Tunjangan absensi bisa dimatikan per karyawan (pemilik 7 Nov 2026: karyawan training tidak
-- mendapat tunjangan absensi).
--
-- Tunjangan absensi (settings.attendance_punctual_reward, mingguan ¼) berlaku untuk semua
-- karyawan. Kolom ini = saklar per profil: false → payroll memberi Rp0 + catatan. Bawaan true,
-- jadi perilaku semua karyawan yang ada tidak berubah. Snapshot finalisasi menyimpan nilainya;
-- snapshot lama tanpa kolom ini = true.
--
-- Expand saja (kolom baru ber-default): Worker lama memakai select=* dan tidak membacanya.

ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS tunjangan_absensi boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.employee_profiles.tunjangan_absensi IS
  'Dapat tunjangan absensi (reward kehadiran) — false: payroll memberi Rp0 (mis. masa training)';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'employee_profiles' AND column_name = 'tunjangan_absensi'
       AND is_nullable = 'NO' AND column_default = 'true'
  ) THEN
    RAISE EXCEPTION 'Kolom employee_profiles.tunjangan_absensi tidak terbentuk sesuai rencana';
  END IF;
  IF EXISTS (SELECT 1 FROM public.employee_profiles WHERE tunjangan_absensi IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Karyawan yang sudah ada wajib tetap mendapat tunjangan absensi';
  END IF;
END $$;
