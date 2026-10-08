-- Migration: Langganan — pengeluaran berulang (software, cloud, AI)
--
-- KENAPA: biaya langganan (Google Drive, ChatGPT, Claude, CapCut) selama ini
-- dicatat manual satu per satu lewat "Catat Pengeluaran". Tidak ada daftar
-- langganan aktif, tidak ada pengingat, dan akunnya berbeda-beda (5-3002
-- Keperluan Kantor, 5-3007 Biaya Internet) — total biaya langganan tidak
-- terlihat di laba rugi, dan bulan yang terlewat tidak ketahuan.
--
-- Isi:
--   1. COA 5-3013 Biaya Langganan Software (di bawah 5-3000 Beban Overhead).
--      Laporan mengelompokkan beban per awalan kode ('5-3'), jadi akun ini
--      otomatis ikut di laba rugi, neraca saldo, dan export.
--   2. subscriptions          — daftar langganan + tanggal tagih berikutnya.
--   3. subscription_charges   — satu baris per tagihan yang jatuh tempo.
--      Tagihan TIDAK dijurnal otomatis: ChatGPT/Claude ditagih dalam dolar,
--      jadi rupiah yang benar-benar terpotong baru diketahui saat dibayar.
--      Jurnal (Dr coa langganan / Cr kas-bank) dibentuk worker ketika tagihan
--      dikonfirmasi dengan nominal sebenarnya.
--   4. source_type jurnal 'subscription'. Jurnal ini tidak bisa dihapus dari
--      menu Jurnal (hanya 'manual' yang bisa) — pembatalannya lewat tagihannya,
--      supaya status tagihan dan jurnal tidak berpisah.
--   5. subscription_generate_due(): membuat tagihan yang sudah jatuh tempo.
--      Dipanggil cron worker (tiap 5 menit) dan saat halaman dibuka. Idempoten
--      lewat UNIQUE(subscription_id, jatuh_tempo).
--
-- Backward-compatible dengan worker yang sedang online: semuanya penambahan
-- (tabel baru, COA baru, CHECK diperluas). Kode lama tidak menyentuh apa pun
-- di sini.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. COA
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, parent_id, urutan, is_system, is_header)
SELECT '5-3013', 'Biaya Langganan Software', 'expense', 'debit', p.id, 543, false, false
FROM public.chart_of_accounts p
WHERE p.kode = '5-3000'
ON CONFLICT (kode) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. subscriptions
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama          text NOT NULL CHECK (btrim(nama) <> ''),
  siklus        text NOT NULL DEFAULT 'monthly' CHECK (siklus IN ('monthly', 'yearly')),
  -- Tanggal tagih jangkar (1–31). Disimpan terpisah dari next_due supaya
  -- tagihan tanggal 31 kembali ke 31 setelah Februari, tidak tertahan di 28.
  tanggal_tagih smallint NOT NULL CHECK (tanggal_tagih BETWEEN 1 AND 31),
  next_due      date NOT NULL,
  -- Perkiraan dalam rupiah. Untuk langganan berdolar ini hanya perkiraan;
  -- nominal sebenarnya diisi saat tagihan dibayar.
  nominal       numeric(14,2) NOT NULL CHECK (nominal > 0),
  mata_uang     text NOT NULL DEFAULT 'IDR' CHECK (mata_uang IN ('IDR', 'USD')),
  harga_valas   numeric(12,2) CHECK (harga_valas IS NULL OR harga_valas > 0),
  account_id    uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  coa_kode      text NOT NULL DEFAULT '5-3013'
                REFERENCES public.chart_of_accounts(kode) ON UPDATE CASCADE,
  aktif         boolean NOT NULL DEFAULT true,
  catatan       text,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS subscriptions_due_idx
  ON public.subscriptions (next_due) WHERE aktif;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. subscription_charges
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.subscription_charges (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT, bukan CASCADE: tagihan yang sudah dibayar punya jurnal. Worker
  -- hanya menghapus langganan yang belum pernah dibayar; sisanya dinonaktifkan.
  subscription_id  uuid NOT NULL REFERENCES public.subscriptions(id) ON DELETE RESTRICT,
  jatuh_tempo      date NOT NULL,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'skipped')),
  nominal          numeric(14,2) CHECK (nominal IS NULL OR nominal > 0),
  tanggal_bayar    date,
  account_id       uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  catatan          text,
  dibayar_oleh     uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, jatuh_tempo),
  CONSTRAINT subscription_charges_paid_lengkap
    CHECK (status <> 'paid' OR (nominal IS NOT NULL AND tanggal_bayar IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS subscription_charges_pending_idx
  ON public.subscription_charges (jatuh_tempo) WHERE status = 'pending';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. source_type jurnal
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment',
    'purchase',
    'hutang_payment',
    'transfer',
    'manual',
    'order_done',
    'order_ppn',
    'order_pph',
    'closing',
    'order_vendor_jasa',
    'opening_balance',
    'payroll',
    'employee_loan',
    'subscription'
  ));

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Jadwal tagihan
-- ─────────────────────────────────────────────────────────────────────────────

-- Tanggal tagih setelah p_dari: bulan berikutnya (atau tahun berikutnya), pada
-- tanggal jangkar — dipotong ke akhir bulan kalau bulannya lebih pendek.
CREATE OR REPLACE FUNCTION public.subscription_next_due(p_dari date, p_tanggal integer, p_siklus text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_awal  date := (date_trunc('month', p_dari)
                   + make_interval(months => CASE WHEN p_siklus = 'yearly' THEN 12 ELSE 1 END))::date;
  v_akhir integer := EXTRACT(day FROM (v_awal + interval '1 month' - interval '1 day'))::integer;
BEGIN
  RETURN v_awal + (LEAST(p_tanggal, v_akhir) - 1);
END;
$$;

-- Buat tagihan untuk setiap langganan aktif yang next_due-nya sudah lewat,
-- lalu majukan next_due. Langganan yang tertinggal beberapa siklus mendapat
-- satu tagihan per siklus (dibatasi 24 per panggilan; sisanya di panggilan
-- berikutnya). Mengembalikan jumlah tagihan baru.
CREATE OR REPLACE FUNCTION public.subscription_generate_due(p_hari_ini date)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  s       record;
  v_due   date;
  v_putar integer;
  v_baru  integer;
  v_total integer := 0;
BEGIN
  FOR s IN
    SELECT id, next_due, tanggal_tagih, siklus
    FROM public.subscriptions
    WHERE aktif AND next_due <= p_hari_ini
    FOR UPDATE SKIP LOCKED
  LOOP
    v_due := s.next_due;
    v_putar := 0;
    WHILE v_due <= p_hari_ini AND v_putar < 24 LOOP
      INSERT INTO public.subscription_charges (subscription_id, jatuh_tempo)
      VALUES (s.id, v_due)
      ON CONFLICT (subscription_id, jatuh_tempo) DO NOTHING;
      GET DIAGNOSTICS v_baru = ROW_COUNT;
      v_total := v_total + v_baru;
      v_due := public.subscription_next_due(v_due, s.tanggal_tagih, s.siklus);
      v_putar := v_putar + 1;
    END LOOP;
    UPDATE public.subscriptions SET next_due = v_due, updated_at = now() WHERE id = s.id;
  END LOOP;
  RETURN v_total;
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Akses — hanya worker (service_role). Anon key ada di browser.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.subscriptions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscriptions        FROM anon, authenticated;
REVOKE ALL ON public.subscription_charges FROM anon, authenticated;
GRANT ALL ON public.subscriptions        TO service_role;
GRANT ALL ON public.subscription_charges TO service_role;

REVOKE ALL ON FUNCTION public.subscription_next_due(date, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.subscription_generate_due(date)           FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.subscription_next_due(date, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.subscription_generate_due(date)           TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Verifikasi — batalkan seluruh migrasi kalau ada yang meleset
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  v_parent text;
BEGIN
  SELECT p.kode INTO v_parent
  FROM public.chart_of_accounts c
  JOIN public.chart_of_accounts p ON p.id = c.parent_id
  WHERE c.kode = '5-3013' AND c.tipe = 'expense';
  IF v_parent IS DISTINCT FROM '5-3000' THEN
    RAISE EXCEPTION 'COA 5-3013 tidak terbentuk di bawah 5-3000 (parent: %)', v_parent;
  END IF;

  IF public.subscription_next_due('2026-01-31', 31, 'monthly') <> '2026-02-28'
     OR public.subscription_next_due('2026-02-28', 31, 'monthly') <> '2026-03-31'
     OR public.subscription_next_due('2026-12-15', 15, 'monthly') <> '2027-01-15'
     OR public.subscription_next_due('2024-02-29', 29, 'yearly')  <> '2025-02-28' THEN
    RAISE EXCEPTION 'subscription_next_due menghitung tanggal yang salah';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.subscriptions'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.subscription_charges'::regclass) THEN
    RAISE EXCEPTION 'RLS tabel langganan tidak aktif';
  END IF;
END $$;
