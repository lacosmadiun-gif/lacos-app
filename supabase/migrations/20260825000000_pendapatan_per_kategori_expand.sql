-- Pendapatan per kategori — LANGKAH EXPAND
--
-- Memisahkan pendapatan dari 4-1001/4-1002 (retail/project) menjadi tiga akun
-- bucket + satu dimensi kategori di baris jurnal.
--
-- Kenapa dimensi, bukan satu COA per kategori: kategori produk adalah konsep
-- produk, bukan konsep akuntansi. Kalau tiap kategori jadi COA, tiap kategori
-- baru menuntut migrasi DB, akun lama tidak pernah bisa dihapus karena memegang
-- histori, dan laba-rugi tumbuh tanpa batas. Dengan dimensi, kategori baru cukup
-- diisi di master produk — nol migrasi.
--
-- EXPAND-ONLY. Semua yang ditambahkan di sini ditoleransi worker yang SEDANG
-- online: kolom baru nullable tanpa constraint, baris COA baru yang belum
-- dirujuk siapa pun, dan pengisian products.kategori yang hanya dibaca UI.
--
-- "Kalau kode yang sekarang online menabrak aturan ini, apa yang terjadi?"
--   -> Tidak ada. Worker lama tidak menulis journal_lines.kategori (tetap NULL,
--      diizinkan), tidak memakai 4-1003/1004/1005 (tetap bersaldo nol), dan
--      products.kategori sudah lama ada — hanya diisi, bukan diubah bentuknya.
--
-- Langkah CONTRACT (menghentikan penulisan ke 4-1001, mungkin NOT NULL pada
-- kategori) TIDAK dilakukan di sini. Menunggu worker baru online.

-- Dijalankan dalam satu transaksi oleh runner migrasi: kalau blok verifikasi
-- di bawah RAISE EXCEPTION, seluruh perubahan di file ini dibatalkan.

-- ── 1. Arsip sebelum menyentuh data ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS products_kategori_arsip_20260825 AS
SELECT id, nama, kategori, now() AS diarsipkan_pada
FROM products;

-- ── 2. Akun pendapatan per bucket ────────────────────────────────────────────
-- 4-1001/4-1002 sengaja DIBIARKAN hidup: keduanya memegang jurnal Agustus
-- 1-25 dan periode sebelumnya. Menghapusnya memutus histori.
-- normal_balance NOT NULL tanpa default, dan parent_id/urutan menentukan
-- penempatan di laporan — semuanya mengikuti pola 4-1001.
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, parent_id, urutan, is_system, is_header)
SELECT v.kode, v.nama, 'revenue', 'kredit', h.id, v.urutan, true, false
FROM (VALUES
  ('4-1003', 'Penjualan Produk', 430),
  ('4-1004', 'Penjualan Bahan',  440),
  ('4-1005', 'Pendapatan Jasa',  450)
) AS v(kode, nama, urutan)
CROSS JOIN (SELECT id FROM chart_of_accounts WHERE kode = '4-0000') h
ON CONFLICT (kode) DO NOTHING;

-- ── 3. Dimensi kategori di baris jurnal ──────────────────────────────────────
-- Nullable tanpa default: baris jurnal non-pendapatan memang tidak punya
-- kategori, dan worker lama yang tidak mengisinya tetap sah.
ALTER TABLE journal_lines
  ADD COLUMN IF NOT EXISTS kategori text;

COMMENT ON COLUMN journal_lines.kategori IS
  'Dimensi pelaporan untuk baris pendapatan (4-1003/1004/1005). Berisi '
  'products.kategori untuk bucket produk; NULL untuk baris non-pendapatan.';

-- Laporan per kategori selalu menyaring per periode + akun lebih dulu.
CREATE INDEX IF NOT EXISTS idx_journal_lines_kategori
  ON journal_lines (kategori)
  WHERE kategori IS NOT NULL;

-- ── 4. Kategori untuk 37 produk yang terjual Agustus 2026 ────────────────────
-- Hanya mengisi yang masih NULL — kategori yang sudah diisi manusia menang.
UPDATE products p SET kategori = v.kategori
FROM (VALUES
  ('a49ef0b4-6e4a-43d1-b694-f1f0ffc1282b'::uuid, 'Vandel & Trophy'),
  ('20347ba0-0091-4fdd-9495-87585383a2d8'::uuid, 'Vandel & Trophy'),
  ('321bc0a3-2726-4877-8fd5-ac6e1a9a7030'::uuid, 'Vandel & Trophy'),
  ('795302c7-eb43-406e-af65-9469a9abf762'::uuid, 'Vandel & Trophy'),
  ('081af6eb-67d3-46aa-b54c-0a7b2c619be3'::uuid, 'Neon Box'),
  ('3c03bc31-564e-4825-8e5c-473fae68b9a8'::uuid, 'Neon Box'),
  ('d0675b2f-3d79-4e18-a030-fd749bce7075'::uuid, 'Neon Box'),
  ('32c5ab2f-b530-4775-a172-7d6f05a2e98e'::uuid, 'Akrilik Custom'),
  ('f426dcaa-8442-46b9-b8e0-a19c3acc1bc7'::uuid, 'Akrilik Custom'),
  ('c93026d3-19b9-4745-84c5-c1ad5d457065'::uuid, 'Akrilik Custom'),
  ('dd29bbdd-c5a8-4839-a690-3eec3f4e07b3'::uuid, 'Akrilik Custom'),
  ('67c448c6-f2c8-4cdb-9e0d-9137f3d00b7a'::uuid, 'Akrilik Custom'),
  ('ae09e496-4be3-496a-9ebc-c0b99f27c775'::uuid, 'Akrilik Custom'),
  ('2b0d29ca-a2be-4c65-88e0-f16efc6c8c13'::uuid, 'Akrilik Custom'),
  ('6378a622-d33a-45c8-957e-7f7ae355aea2'::uuid, 'Akrilik Custom'),
  ('1e396fea-de74-4dfa-9b97-c6acfa8a2add'::uuid, 'Akrilik Custom'),
  ('412f8018-cd85-4046-9ae1-eb9457f10d6d'::uuid, 'Akrilik Custom'),
  ('484d1421-ff67-4f5b-be58-b44f0127bbd5'::uuid, 'Akrilik Custom'),
  ('8a27e911-130f-4c06-8e01-f7d5b2c29659'::uuid, 'Akrilik Custom'),
  ('0fd01fef-0074-4cbf-bd1e-b59a53435fd6'::uuid, 'Digital Printing'),
  ('6c3e7290-ff28-40a5-a081-31574468cd6a'::uuid, 'Digital Printing'),
  ('0fa342b5-55c0-43bb-9aaa-108c0d22dc82'::uuid, 'Digital Printing'),
  ('2941afec-9e04-442e-9850-82c1307c1b03'::uuid, 'Digital Printing'),
  ('33827cee-de69-45d5-839b-b4cd62ae3847'::uuid, 'Signage'),
  ('f9f6e9d0-de28-4e39-bddb-b22b25e2a87b'::uuid, 'Signage'),
  ('90d7639d-0175-4601-ae7e-59bc8270c905'::uuid, 'Signage'),
  ('9202c617-b785-409a-9473-c7de1cb89b14'::uuid, 'Signage'),
  ('d0f8d10f-db9c-495e-ac02-63b2c773a0fe'::uuid, 'Signage'),
  ('c69eae5f-0846-44d2-8424-fa8ac145197d'::uuid, 'Signage'),
  ('d971bd5d-a2d1-44c6-b55c-ec31f4867ba4'::uuid, 'Signage'),
  ('62ffeb1d-42ed-484a-be9d-40c4aba6550e'::uuid, 'Nametag'),
  ('f5e852f1-f8fe-46cd-8b39-935df34e2925'::uuid, 'Nametag'),
  ('30b452f0-e460-4746-8e5d-001a5005a263'::uuid, 'Jasa'),
  ('093bd011-0134-4f1a-a3c7-ab30fba6d6c4'::uuid, 'Jasa'),
  ('cd99827c-f512-4dce-b550-8a40b81301d0'::uuid, 'Huruf Timbul'),
  ('a2118ffe-7850-40c4-9fe1-148031f27ffa'::uuid, 'Huruf Timbul'),
  ('8bf951ca-56bb-4ff5-bf13-bf77797283df'::uuid, 'Lain-lain')
) AS v(id, kategori)
WHERE p.id = v.id AND p.kategori IS NULL;

-- ── 5. Verifikasi — kalau meleset, SELURUH migrasi dibatalkan ────────────────
DO $$
DECLARE
  n_coa      int;
  n_kolom    int;
  n_kategori int;
  n_jual_agt numeric;
BEGIN
  SELECT count(*) INTO n_coa
  FROM chart_of_accounts WHERE kode IN ('4-1003', '4-1004', '4-1005');
  IF n_coa <> 3 THEN
    RAISE EXCEPTION 'Akun pendapatan bucket tidak lengkap: % dari 3', n_coa;
  END IF;

  SELECT count(*) INTO n_kolom
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'journal_lines'
    AND column_name = 'kategori';
  IF n_kolom <> 1 THEN
    RAISE EXCEPTION 'Kolom journal_lines.kategori gagal dibuat';
  END IF;

  -- Kolom wajib tetap nullable — worker yang online belum mengisinya.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'journal_lines'
      AND column_name = 'kategori' AND is_nullable = 'NO'
  ) THEN
    RAISE EXCEPTION 'journal_lines.kategori tidak boleh NOT NULL di langkah expand';
  END IF;

  -- Seluruh produk yang terjual Agustus 2026 harus punya kategori, kalau tidak
  -- hitung ulang Agustus akan menghasilkan bucket tanpa nama.
  SELECT count(DISTINCT p.id), coalesce(sum(oi.qty * oi.harga_satuan), 0)
    INTO n_kategori, n_jual_agt
  FROM order_items oi
  JOIN orders o   ON o.id = oi.order_id
  JOIN products p ON p.id = oi.ref_id
  WHERE oi.tipe = 'produk'
    AND o.status = 'done'
    AND o.updated_at >= '2026-08-01' AND o.updated_at < '2026-09-01'
    AND p.kategori IS NULL;
  IF n_kategori > 0 THEN
    RAISE EXCEPTION
      'Masih ada % produk terjual Agustus tanpa kategori (nilai %)',
      n_kategori, n_jual_agt;
  END IF;

  RAISE NOTICE 'Expand pendapatan per kategori OK — 3 akun, kolom dimensi, 37 produk berkategori';
END $$;

