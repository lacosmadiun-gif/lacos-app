-- ═══════════════════════════════════════════════════════════════════════════
-- Rekonsiliasi: modul Perkakas (20260825150000) tidak pernah benar-benar jalan
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Migrasi aslinya TERCATAT sukses tapi tabelnya tidak ada. Penyebabnya: ia
-- merujuk public.employees dan public.users — dua tabel yang tidak pernah ada
-- di proyek ini. Nama yang benar: employee_profiles dan app_users.
-- Route /tools sudah live di worker, jadi modulnya rusak diam-diam.
--
-- app_users.id ber-FK ke auth.users(id), sehingga created_by konsisten dengan
-- user.userId yang dibawa JWT.

CREATE TABLE IF NOT EXISTS public.tools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode_alat TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL CHECK (kategori IN ('hand_tools', 'power_tools', 'mesin', 'alat_lapangan', 'safety_lainnya')),
  merk_model TEXT,
  serial_number TEXT,
  lokasi_penyimpanan TEXT,
  kondisi TEXT NOT NULL DEFAULT 'baik' CHECK (kondisi IN ('baik', 'perlu_servis', 'rusak', 'hilang')),
  status TEXT NOT NULL DEFAULT 'tersedia' CHECK (status IN ('tersedia', 'dipinjam', 'dalam_perawatan', 'afkir')),
  harga_beli NUMERIC,
  tanggal_beli DATE,
  purchase_id UUID REFERENCES public.purchases(id) ON DELETE SET NULL,
  foto_url TEXT,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tool_loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_id UUID NOT NULL REFERENCES public.tools(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  tanggal_pinjam TIMESTAMPTZ NOT NULL DEFAULT now(),
  rencana_kembali DATE,
  tanggal_kembali TIMESTAMPTZ,
  kondisi_sebelum TEXT NOT NULL DEFAULT 'baik',
  kondisi_sesudah TEXT,
  status TEXT NOT NULL DEFAULT 'dipinjam' CHECK (status IN ('dipinjam', 'kembali', 'hilang')),
  catatan_pinjam TEXT,
  catatan_kembali TEXT,
  created_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tool_maintenances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_id UUID NOT NULL REFERENCES public.tools(id) ON DELETE CASCADE,
  tanggal_servis DATE NOT NULL DEFAULT CURRENT_DATE,
  jenis TEXT NOT NULL CHECK (jenis IN ('rutin', 'perbaikan', 'ganti_part')),
  deskripsi TEXT NOT NULL,
  biaya NUMERIC NOT NULL DEFAULT 0,
  teknisi_vendor TEXT,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tools_kategori ON public.tools(kategori);
CREATE INDEX IF NOT EXISTS idx_tools_status ON public.tools(status);
CREATE INDEX IF NOT EXISTS idx_tools_kondisi ON public.tools(kondisi);
CREATE INDEX IF NOT EXISTS idx_tool_loans_tool_id ON public.tool_loans(tool_id);
CREATE INDEX IF NOT EXISTS idx_tool_loans_employee_id ON public.tool_loans(employee_id);
CREATE INDEX IF NOT EXISTS idx_tool_loans_order_id ON public.tool_loans(order_id);
CREATE INDEX IF NOT EXISTS idx_tool_loans_status ON public.tool_loans(status);
CREATE INDEX IF NOT EXISTS idx_tool_maintenances_tool_id ON public.tool_maintenances(tool_id);

ALTER TABLE public.tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tool_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tool_maintenances ENABLE ROW LEVEL SECURITY;

DO $blk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'tools' AND policyname = 'service_role_all_tools') THEN
    CREATE POLICY service_role_all_tools ON public.tools FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'tool_loans' AND policyname = 'service_role_all_tool_loans') THEN
    CREATE POLICY service_role_all_tool_loans ON public.tool_loans FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'tool_maintenances' AND policyname = 'service_role_all_tool_maintenances') THEN
    CREATE POLICY service_role_all_tool_maintenances ON public.tool_maintenances FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $blk$;

-- Verifikasi
DO $blk$
DECLARE v_tbl int; v_pol int;
BEGIN
  SELECT count(*) INTO v_tbl FROM information_schema.tables
  WHERE table_schema='public' AND table_name IN ('tools','tool_loans','tool_maintenances');
  SELECT count(*) INTO v_pol FROM pg_policies
  WHERE tablename IN ('tools','tool_loans','tool_maintenances');
  IF v_tbl <> 3 THEN RAISE EXCEPTION 'Migrasi dibatalkan: hanya % dari 3 tabel terbentuk', v_tbl; END IF;
  IF v_pol < 3 THEN RAISE EXCEPTION 'Migrasi dibatalkan: policy RLS kurang (%)', v_pol; END IF;
END $blk$;;
