-- Cicilan & aset tetap (pemilik 29 Okt 2026): cicilan pickup Rp6 jt/bulan sampai Nov 2027,
-- dibayar dari BCA.
--
-- KENAPA: angsuran kendaraan bukan beban. Sebagian membayar POKOK hutang (mengurangi
-- 2-2003 Hutang Leasing), sebagian BUNGA (beban). Kendaraannya sendiri aset yang disusutkan
-- tiap bulan. Mencatat angsuran penuh sebagai beban membuat laba bulanan lebih kecil sebesar
-- pokoknya, dan neraca tidak memuat kendaraan maupun sisa hutangnya. Per 29 Okt 2026 buku
-- belum punya akun aset tetap sama sekali; 2-2003 sudah ada tapi kosong.
--
-- Isi — semuanya penambahan; Worker yang sedang online tidak membaca kolom/tabel baru:
--   1. COA: 1-2000 Aset Tetap (header), 1-2001 Kendaraan, 1-2091 Akumulasi Penyusutan
--      Kendaraan (aset bersaldo normal KREDIT — neraca mengurangkannya dari aset),
--      5-7004 Beban Bunga Pinjaman, 5-8000 Beban Penyusutan (header), 5-8001 Beban Penyusutan
--      Kendaraan. Laporan sudah memisah aset lancar (1-1) dari aset tetap dan hutang lancar
--      (2-1) dari jangka panjang; beban dikelompokkan per induknya.
--   2. subscriptions.jenis 'biaya' | 'cicilan' (bawaan 'biaya' = perilaku lama), `berakhir`
--      (tagihan terakhir; NULL = tanpa akhir), `hutang_coa_kode`, `pokok_awal` (sisa pokok
--      saat mulai dicatat di aplikasi). Cicilan memakai `coa_kode` sebagai akun BUNGA.
--      subscription_charges.pokok/bunga: pecahan tiap pembayaran cicilan (pokok + bunga =
--      nominal). Sisa pokok = pokok_awal − Σ pokok tagihan lunas — tidak disimpan dobel.
--   3. subscription_generate_due: tidak membuat tagihan sesudah `berakhir`.
--   4. fixed_assets + fixed_asset_depreciations. Penyusutan garis lurus per bulan
--      (fixed_asset_susut; sisa pembulatan di bulan terakhir). fixed_asset_depreciate_due
--      (dipanggil cron Worker) membuat satu jurnal Dr beban penyusutan / Cr akumulasi untuk
--      tiap bulan yang SUDAH berakhir sejak `jurnal_mulai`, bertanggal akhir bulan,
--      source_type 'penyusutan', idempoten lewat UNIQUE(asset_id, bulan). Penyusutan sebelum
--      `jurnal_mulai` masuk saldo awal akumulasi (fixed_asset_akumulasi).
--
-- source_type 'penyusutan' butuh CHECK yang diperluas — 20261029063000_penyusutan_source_type.sql,
-- dijalankan pemilik di SQL Editor (mengganti CHECK butuh DROP CONSTRAINT). Sebelum itu fungsi
-- penyusutan gagal begitu ada aset; per migrasi ini belum ada aset.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. COA
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, parent_id, urutan, is_system, is_header)
SELECT v.kode, v.nama, v.tipe, v.nb, p.id, v.urutan, false, true
FROM (VALUES
  ('1-2000', 'Aset Tetap',       'asset',   'debit', '1-0000', 150),
  ('5-8000', 'Beban Penyusutan', 'expense', 'debit', '5-0000', 590)
) v(kode, nama, tipe, nb, induk, urutan)
JOIN public.chart_of_accounts p ON p.kode = v.induk
ON CONFLICT (kode) DO NOTHING;

INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, parent_id, urutan, is_system, is_header)
SELECT v.kode, v.nama, v.tipe, v.nb, p.id, v.urutan, false, false
FROM (VALUES
  ('1-2001', 'Kendaraan',                         'asset',   'debit',  '1-2000', 151),
  ('1-2091', 'Akumulasi Penyusutan Kendaraan',    'asset',   'kredit', '1-2000', 159),
  ('5-7004', 'Beban Bunga Pinjaman',              'expense', 'debit',  '5-7000', 584),
  ('5-8001', 'Beban Penyusutan Kendaraan',        'expense', 'debit',  '5-8000', 591)
) v(kode, nama, tipe, nb, induk, urutan)
JOIN public.chart_of_accounts p ON p.kode = v.induk
ON CONFLICT (kode) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Langganan jenis cicilan
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS jenis           text NOT NULL DEFAULT 'biaya',
  ADD COLUMN IF NOT EXISTS berakhir        date,
  ADD COLUMN IF NOT EXISTS hutang_coa_kode text REFERENCES public.chart_of_accounts(kode) ON UPDATE CASCADE,
  ADD COLUMN IF NOT EXISTS pokok_awal      numeric(14,2);

ALTER TABLE public.subscription_charges
  ADD COLUMN IF NOT EXISTS pokok numeric(14,2),
  ADD COLUMN IF NOT EXISTS bunga numeric(14,2);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_jenis_check') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_jenis_check
      CHECK (jenis IN ('biaya', 'cicilan'));
  END IF;
  -- Cicilan: rupiah, bulanan, punya akun hutang, sisa pokok, dan angsuran terakhir.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_cicilan_check') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_cicilan_check
      CHECK (jenis <> 'cicilan' OR (
        hutang_coa_kode IS NOT NULL AND pokok_awal > 0 AND berakhir IS NOT NULL
        AND siklus = 'monthly' AND mata_uang = 'IDR'
      ));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_charges_pokok_bunga_check') THEN
    ALTER TABLE public.subscription_charges ADD CONSTRAINT subscription_charges_pokok_bunga_check
      CHECK ((pokok IS NULL AND bunga IS NULL)
             OR (pokok >= 0 AND bunga >= 0 AND nominal IS NOT NULL AND pokok + bunga = nominal));
  END IF;
END $$;

-- Sama dengan versi 20261008140852_langganan.sql, ditambah: berhenti di `berakhir`.
-- next_due tetap maju melewati `berakhir` — itu tanda jadwalnya sudah habis.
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
    SELECT id, next_due, tanggal_tagih, siklus, berakhir
    FROM public.subscriptions
    WHERE aktif AND next_due <= p_hari_ini AND (berakhir IS NULL OR next_due <= berakhir)
    FOR UPDATE SKIP LOCKED
  LOOP
    v_due := s.next_due;
    v_putar := 0;
    WHILE v_due <= p_hari_ini AND (s.berakhir IS NULL OR v_due <= s.berakhir) AND v_putar < 24 LOOP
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
-- 3. Aset tetap & penyusutan
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.fixed_assets (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama              text NOT NULL CHECK (btrim(nama) <> ''),
  coa_aset          text NOT NULL REFERENCES public.chart_of_accounts(kode) ON UPDATE CASCADE,
  coa_akumulasi     text NOT NULL REFERENCES public.chart_of_accounts(kode) ON UPDATE CASCADE,
  coa_beban         text NOT NULL REFERENCES public.chart_of_accounts(kode) ON UPDATE CASCADE,
  tanggal_perolehan date NOT NULL,
  harga_perolehan   numeric(14,2) NOT NULL CHECK (harga_perolehan > 0),
  nilai_sisa        numeric(14,2) NOT NULL DEFAULT 0 CHECK (nilai_sisa >= 0),
  umur_bulan        integer NOT NULL CHECK (umur_bulan BETWEEN 1 AND 600),
  -- Bulan pertama yang disusutkan (tanggal 1).
  mulai_susut       date NOT NULL,
  -- Bulan pertama yang DIJURNAL aplikasi. Penyusutan sebelumnya sudah masuk saldo awal
  -- akumulasi (jurnal opening_balance) — lihat fixed_asset_akumulasi.
  jurnal_mulai      date NOT NULL,
  aktif             boolean NOT NULL DEFAULT true,
  catatan           text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fixed_assets_sisa_check CHECK (nilai_sisa < harga_perolehan),
  CONSTRAINT fixed_assets_bulan_check CHECK (
    mulai_susut = date_trunc('month', mulai_susut)::date
    AND jurnal_mulai = date_trunc('month', jurnal_mulai)::date
    AND jurnal_mulai >= mulai_susut
  )
);

CREATE TABLE IF NOT EXISTS public.fixed_asset_depreciations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id         uuid NOT NULL REFERENCES public.fixed_assets(id) ON DELETE RESTRICT,
  bulan            date NOT NULL CHECK (bulan = date_trunc('month', bulan)::date),
  nominal          numeric(14,2) NOT NULL CHECK (nominal > 0),
  journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, bulan)
);

-- Penyusutan garis lurus bulan ke-k (0 = bulan mulai_susut), dibulatkan ke bawah per rupiah;
-- sisa pembulatan masuk bulan terakhir, jadi totalnya tepat harga − nilai sisa.
CREATE OR REPLACE FUNCTION public.fixed_asset_susut(p_harga numeric, p_sisa numeric, p_umur integer, p_k integer)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_k < 0 OR p_k >= p_umur THEN 0
    WHEN p_k < p_umur - 1 THEN floor((p_harga - p_sisa) / p_umur)
    ELSE (p_harga - p_sisa) - floor((p_harga - p_sisa) / p_umur) * (p_umur - 1)
  END
$$;

-- Akumulasi penyusutan sesudah p_bulan bulan pertama (dipakai saldo awal akumulasi).
CREATE OR REPLACE FUNCTION public.fixed_asset_akumulasi(p_harga numeric, p_sisa numeric, p_umur integer, p_bulan integer)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_bulan <= 0 THEN 0
    WHEN p_bulan >= p_umur THEN p_harga - p_sisa
    ELSE p_bulan * floor((p_harga - p_sisa) / p_umur)
  END
$$;

-- Jurnal penyusutan tiap bulan yang sudah berakhir (≤ p_hari_ini). Bulan di periode tutup buku
-- tidak dijurnal (berhenti di situ, dilaporkan di `tertahan`). Paling banyak 24 bulan per aset
-- per panggilan.
CREATE OR REPLACE FUNCTION public.fixed_asset_depreciate_due(p_hari_ini date)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  a          record;
  v_bulan    date;
  v_akhir    date;
  v_k        integer;
  v_nom      numeric;
  v_dep      uuid;
  v_je       uuid;
  v_beban    uuid;
  v_akum     uuid;
  v_putar    integer;
  v_total    integer := 0;
  v_tertahan jsonb := '[]'::jsonb;
  v_nama_bln text[] := ARRAY['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
BEGIN
  FOR a IN
    SELECT * FROM public.fixed_assets WHERE aktif ORDER BY created_at FOR UPDATE SKIP LOCKED
  LOOP
    SELECT id INTO v_beban FROM public.chart_of_accounts WHERE kode = a.coa_beban;
    SELECT id INTO v_akum  FROM public.chart_of_accounts WHERE kode = a.coa_akumulasi;

    SELECT GREATEST(coalesce((max(bulan) + interval '1 month')::date, a.jurnal_mulai), a.jurnal_mulai)
      INTO v_bulan
    FROM public.fixed_asset_depreciations WHERE asset_id = a.id;

    v_putar := 0;
    LOOP
      v_akhir := (v_bulan + interval '1 month' - interval '1 day')::date;
      EXIT WHEN v_akhir > p_hari_ini OR v_putar >= 24;
      v_k := (EXTRACT(year FROM v_bulan)::int * 12 + EXTRACT(month FROM v_bulan)::int)
           - (EXTRACT(year FROM a.mulai_susut)::int * 12 + EXTRACT(month FROM a.mulai_susut)::int);
      EXIT WHEN v_k >= a.umur_bulan;
      IF EXISTS (SELECT 1 FROM public.closed_periods WHERE v_akhir BETWEEN period_start AND period_end) THEN
        v_tertahan := v_tertahan || jsonb_build_object('aset', a.nama, 'bulan', v_bulan, 'alasan', 'periode sudah tutup buku');
        EXIT;
      END IF;

      v_nom := public.fixed_asset_susut(a.harga_perolehan, a.nilai_sisa, a.umur_bulan, v_k);
      IF v_nom > 0 THEN
        INSERT INTO public.fixed_asset_depreciations (asset_id, bulan, nominal)
        VALUES (a.id, v_bulan, v_nom)
        ON CONFLICT (asset_id, bulan) DO NOTHING
        RETURNING id INTO v_dep;
        IF v_dep IS NOT NULL THEN
          INSERT INTO public.journal_entries (tanggal, memo, source_type, source_id)
          VALUES (v_akhir,
                  'Penyusutan ' || a.nama || ' — ' || v_nama_bln[EXTRACT(month FROM v_bulan)::int] || ' ' || EXTRACT(year FROM v_bulan)::int,
                  'penyusutan', v_dep)
          RETURNING id INTO v_je;
          INSERT INTO public.journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan) VALUES
            (v_je, v_beban, v_nom, 0, 'Penyusutan'),
            (v_je, v_akum,  0, v_nom, 'Penyusutan');
          UPDATE public.fixed_asset_depreciations SET journal_entry_id = v_je WHERE id = v_dep;
          v_total := v_total + 1;
        END IF;
      END IF;

      v_bulan := (v_bulan + interval '1 month')::date;
      v_putar := v_putar + 1;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('jurnal', v_total, 'tertahan', v_tertahan);
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Akses — hanya Worker (service_role)
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.fixed_assets              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_asset_depreciations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fixed_assets              FROM anon, authenticated;
REVOKE ALL ON public.fixed_asset_depreciations FROM anon, authenticated;
GRANT ALL ON public.fixed_assets              TO service_role;
GRANT ALL ON public.fixed_asset_depreciations TO service_role;

REVOKE ALL ON FUNCTION public.fixed_asset_susut(numeric, numeric, integer, integer)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fixed_asset_akumulasi(numeric, numeric, integer, integer)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fixed_asset_depreciate_due(date)                           FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fixed_asset_susut(numeric, numeric, integer, integer)     TO service_role;
GRANT EXECUTE ON FUNCTION public.fixed_asset_akumulasi(numeric, numeric, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fixed_asset_depreciate_due(date)                          TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Verifikasi — batalkan seluruh migrasi kalau ada yang meleset
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  v_salah text;
BEGIN
  SELECT string_agg(v.kode, ', ') INTO v_salah
  FROM (VALUES ('1-2000', '1-0000', 'asset', 'debit'),  ('1-2001', '1-2000', 'asset', 'debit'),
               ('1-2091', '1-2000', 'asset', 'kredit'), ('5-7004', '5-7000', 'expense', 'debit'),
               ('5-8000', '5-0000', 'expense', 'debit'), ('5-8001', '5-8000', 'expense', 'debit')) v(kode, induk, tipe, nb)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts c JOIN public.chart_of_accounts p ON p.id = c.parent_id
    WHERE c.kode = v.kode AND p.kode = v.induk AND c.tipe = v.tipe AND c.normal_balance = v.nb
  );
  IF v_salah IS NOT NULL THEN
    RAISE EXCEPTION 'COA aset tetap/penyusutan/bunga tidak terbentuk dengan benar: %', v_salah;
  END IF;

  IF public.fixed_asset_susut(100000, 0, 3, 0) <> 33333
     OR public.fixed_asset_susut(100000, 0, 3, 2) <> 33334
     OR public.fixed_asset_susut(100000, 0, 3, 3) <> 0
     OR public.fixed_asset_akumulasi(100000, 0, 3, 2) <> 66666
     OR public.fixed_asset_akumulasi(100000, 0, 3, 7) <> 100000
     OR public.fixed_asset_akumulasi(100000, 0, 3, 2) + public.fixed_asset_susut(100000, 0, 3, 2) <> 100000 THEN
    RAISE EXCEPTION 'fixed_asset_susut/akumulasi menghitung salah';
  END IF;

  IF position('berakhir' IN pg_get_functiondef('public.subscription_generate_due(date)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'subscription_generate_due belum berhenti di tanggal berakhir';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.fixed_assets'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.fixed_asset_depreciations'::regclass) THEN
    RAISE EXCEPTION 'RLS tabel aset tetap tidak aktif';
  END IF;
END $$;
