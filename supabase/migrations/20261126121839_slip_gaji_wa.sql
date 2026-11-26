-- Kirim slip gaji ke WhatsApp karyawan (pemilik 26 Nov 2026) — langkah EXPAND.
--
-- Slip dikirim dari nomor kantor (Dualhook / Meta Cloud API) sebagai pesan TEMPLATE
-- (header dokumen PDF) supaya tidak terikat jendela 24 jam. PDF dibuat Worker dari
-- payroll_items, disimpan di bucket privat, dan diunduh Meta lewat link bertanda tangan.
--
-- 1. employee_profiles.whatsapp — nomor WA karyawan, sudah dinormalkan Worker (62…,
--    whatsapp-phone.js). NULL = belum diisi → slip tidak bisa dikirim ke orang itu.
-- 2. payroll_slip_sends — satu baris per pengiriman slip (riwayat + status dari webhook
--    Meta: sent → delivered → read / failed). SENGAJA terpisah dari crm_messages: isi
--    slip (gaji) tidak boleh masuk Inbox CRM yang dibaca CS & Desainer.
--
-- Aman untuk Worker yang sedang online: kolom nullable baru (Worker lama memakai
-- select=* / daftar kolom eksplisit dan tidak menulisnya) dan tabel baru yang belum
-- dipakai siapa pun.

ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS whatsapp text;

-- Tanpa DROP (alat apply_migration menggantung pada DROP): tambah hanya kalau belum ada.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_profiles_whatsapp_check') THEN
    ALTER TABLE public.employee_profiles
      ADD CONSTRAINT employee_profiles_whatsapp_check CHECK (whatsapp IS NULL OR whatsapp ~ '^62[0-9]{8,13}$');
  END IF;
END $$;

COMMENT ON COLUMN public.employee_profiles.whatsapp IS
  'Nomor WhatsApp karyawan (62…, dinormalkan Worker) — tujuan kirim slip gaji. NULL = belum diisi';

CREATE TABLE IF NOT EXISTS public.payroll_slip_sends (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Payroll dihapus → riwayat kirimnya ikut hilang (slipnya sudah tidak ada).
  payroll_id      uuid NOT NULL REFERENCES public.payrolls(id) ON DELETE CASCADE,
  -- Finalisasi ulang membentuk baris item baru; riwayat lama tetap ada tanpa tautan item.
  payroll_item_id uuid REFERENCES public.payroll_items(id) ON DELETE SET NULL,
  employee_id     uuid REFERENCES public.employee_profiles(id) ON DELETE SET NULL,
  nama            text,
  phone           text NOT NULL CHECK (phone ~ '^62[0-9]{8,13}$'),
  -- queued = sedang dikirim (kunci anti-klik-ganda); sent = diterima Meta; uncertain = Meta
  -- tidak menjawab jelas (cek HP sebelum kirim ulang); failed = ditolak / gagal sampai.
  status          text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed', 'uncertain')),
  wamid           text UNIQUE,
  error           text,
  error_code      text,
  -- PDF di CRM_PRIVATE_BUCKET; link unduhnya bertanda tangan & berumur pendek.
  object_key      text,
  net_salary      numeric,
  sent_by         uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_slip_sends_payroll_idx ON public.payroll_slip_sends (payroll_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payroll_slip_sends_item_idx ON public.payroll_slip_sends (payroll_item_id);
-- Satu slip hanya boleh sedang dikirim sekali: tekan dua kali / dua tab → yang kedua ditolak (23505).
CREATE UNIQUE INDEX IF NOT EXISTS payroll_slip_sends_queued_uniq
  ON public.payroll_slip_sends (payroll_item_id) WHERE status = 'queued';

COMMENT ON TABLE public.payroll_slip_sends IS
  'Riwayat kirim slip gaji ke WhatsApp karyawan (template Meta lewat Dualhook). Akses: Worker, izin hr:payroll_process.';

-- RLS pola tabel HR: hanya service_role (Worker).
ALTER TABLE public.payroll_slip_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.payroll_slip_sends FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.payroll_slip_sends TO service_role;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payroll_slip_sends' AND policyname = 'service_role_all') THEN
    CREATE POLICY "service_role_all" ON public.payroll_slip_sends
      FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'employee_profiles' AND column_name = 'whatsapp' AND is_nullable = 'YES'
  ) THEN
    RAISE EXCEPTION 'Kolom employee_profiles.whatsapp tidak terbentuk sesuai rencana';
  END IF;
  IF EXISTS (SELECT 1 FROM public.employee_profiles WHERE whatsapp IS NOT NULL) THEN
    RAISE EXCEPTION 'Migrasi ini tidak boleh mengisi nomor WhatsApp siapa pun';
  END IF;
  IF to_regclass('public.payroll_slip_sends') IS NULL THEN
    RAISE EXCEPTION 'Tabel payroll_slip_sends tidak terbentuk';
  END IF;
END $$;
