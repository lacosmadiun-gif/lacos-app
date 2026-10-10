-- Closing Harian — tutup kas & rekap harian (Keuangan → Closing Harian, 2026-10-10).
--
-- Tiap hari Admin/CS menghitung uang kas (dan opsional saldo m-banking), aplikasi
-- membandingkannya dengan saldo kas/bank menurut jurnal, dan menyimpan hasilnya.
-- Selisih KAS dibukukan Worker (worker/modules/closing-harian-handler.js) sebagai
-- jurnal source_type 'selisih_kas': kurang → Dr 5-3014 / Cr kas, lebih → Dr kas /
-- Cr 5-3014. Selisih bank hanya dicatat — penyebabnya harus dicatat sebagai transaksi.
--
-- 1. COA 5-3014 Selisih Kas (beban, saldo normal debit; selisih lebih mengkreditnya).
-- 2. closing_harian: satu baris per REVISI (append-only). Closing ulang di hari yang
--    sama = revisi berikutnya; revisi terbesar yang berlaku. UNIQUE(tanggal, revisi)
--    sekaligus penjaga tekan-dobel (insert kembar → 23505 → Worker membatalkan jurnalnya).
-- 3. settings.closing_reminder_time — jam pengingat (keputusan pemilik: 16.30 WIB).
--
-- Backward-compatible dengan worker yang sedang online: semuanya penambahan (tabel
-- baru, COA baru, kolom bernilai bawaan). Kode lama tidak menyentuh apa pun di sini.
-- CHECK source_type yang menerima 'selisih_kas' ada di migrasi berikutnya
-- (…_closing_harian_selisih_kas.sql, SQL Editor) dan wajib jalan sebelum Worker
-- baru online.

-- ── 1. COA ──────────────────────────────────────────────────────────────────
INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, parent_id, urutan, is_system, is_header)
SELECT '5-3014', 'Selisih Kas', 'expense', 'debit', p.id, 544, true, false
FROM public.chart_of_accounts p
WHERE p.kode = '5-3000'
ON CONFLICT (kode) DO NOTHING;

-- ── 2. closing_harian ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.closing_harian (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal        date NOT NULL,
  revisi         integer NOT NULL DEFAULT 1 CHECK (revisi >= 1),
  -- Per akun kas/bank: {account_id, nama, tipe, coa_kode, saldo_awal, masuk, keluar,
  -- saldo_sistem, saldo_fisik, selisih, je_id}. saldo_fisik null = bank tidak dicek.
  akun           jsonb NOT NULL CHECK (jsonb_typeof(akun) = 'array'),
  -- Angka ringkasan + id & nominal baris kas hari itu (pembanding "berubah sesudah
  -- closing"). Tanpa teks memo — keterangan gaji tidak boleh tersalin ke sini.
  ringkasan      jsonb NOT NULL DEFAULT '{}'::jsonb,
  catatan        text,
  closed_by      uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  closed_by_nama text,
  closed_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tanggal, revisi)
);

CREATE INDEX IF NOT EXISTS closing_harian_tanggal_idx ON public.closing_harian (tanggal DESC, revisi DESC);

COMMENT ON TABLE public.closing_harian IS
  'Closing harian kas/bank: satu baris per revisi (closing ulang = revisi baru). Jurnal selisih kas: journal_entries source_type selisih_kas, source_id = id baris ini. Akses: Worker, izin keuangan:closing_harian.';

-- RLS: hanya service_role (Worker), pola tabel keuangan/HR terbaru.
ALTER TABLE public.closing_harian ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.closing_harian FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.closing_harian TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'closing_harian' AND policyname = 'service_role_all') THEN
    CREATE POLICY "service_role_all" ON public.closing_harian FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

-- ── 3. Jam pengingat ────────────────────────────────────────────────────────
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS closing_reminder_time time DEFAULT '16:30';
UPDATE public.settings SET closing_reminder_time = '16:30' WHERE closing_reminder_time IS NULL;

-- ── Verifikasi — meleset → seluruh migrasi batal ────────────────────────────
DO $$
DECLARE
  coa record;
BEGIN
  SELECT kode, tipe, normal_balance, is_header INTO coa FROM public.chart_of_accounts WHERE kode = '5-3014';
  IF coa.kode IS NULL THEN
    RAISE EXCEPTION 'COA 5-3014 tidak terbentuk (induk 5-3000 tidak ada?)';
  END IF;
  IF coa.tipe <> 'expense' OR coa.normal_balance <> 'debit' OR coa.is_header THEN
    RAISE EXCEPTION 'COA 5-3014 sudah ada tapi bukan akun beban bersaldo normal debit — periksa dulu, jangan dipakai sebagai Selisih Kas';
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.closing_harian'::regclass) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RLS closing_harian belum aktif';
  END IF;
  IF has_table_privilege('anon', 'public.closing_harian', 'SELECT') OR has_table_privilege('authenticated', 'public.closing_harian', 'SELECT') THEN
    RAISE EXCEPTION 'closing_harian masih terbaca anon/authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM public.settings WHERE closing_reminder_time IS NULL) THEN
    RAISE EXCEPTION 'settings.closing_reminder_time masih kosong';
  END IF;
END $$;
