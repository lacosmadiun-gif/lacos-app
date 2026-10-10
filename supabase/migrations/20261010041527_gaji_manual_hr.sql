-- Rincian gaji manual pindah ke HR (2026-10-10) — langkah EXPAND.
--
-- Pembayaran gaji selama ini dicatat lewat Keuangan → Kas Keluar (Dr 5-4001 /
-- Cr kas-bank) dengan nama penerima di memo jurnal. Memo jurnal terbaca oleh
-- setiap akun yang login (Mutasi Kas, Jurnal, Buku Besar, ekspor Excel).
--
-- Mulai sekarang Worker menulis memo GENERIK untuk jurnal yang menyentuh akun
-- gaji (5-4001), piutang kasbon (1-1500), atau hutang gaji (2-1004), dan teks
-- aslinya — untuk siapa, periode apa — disimpan di tabel ini. Tabel ini hanya
-- untuk service_role (Worker); dibaca lewat GET /hr/payroll/manual dengan izin
-- hr:payroll_view.
--
-- Aman untuk worker yang sedang online: tabelnya baru dan belum dipakai siapa
-- pun. Pemindahan jurnal lama ada di migrasi terpisah (…_gaji_manual_ke_hr.sql)
-- yang dijalankan SESUDAH worker baru online.

CREATE TABLE public.payroll_manual_entries (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Jurnal yang mencatat uangnya. Jurnal dihapus → rinciannya ikut hilang,
  -- jadi HR tidak pernah menampilkan pembayaran yang sudah tidak ada di buku.
  je_id        uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  tanggal      date NOT NULL,
  coa_kode     text NOT NULL CHECK (coa_kode IN ('5-4001', '1-1500', '2-1004')),
  -- debit − kredit di akun itu: gaji dibayar = positif, gaji dikembalikan = negatif
  nominal      numeric NOT NULL CHECK (nominal <> 0),
  kas_kode     text,
  keterangan   text,
  sumber       text NOT NULL CHECK (sumber IN ('kas_keluar', 'kas_masuk', 'jurnal_manual', 'migrasi')),
  -- Jurnal per orang sebelum digabung per tanggal (sumber 'migrasi'). Sengaja
  -- tanpa FK: jurnal itu sudah tidak ada, salinannya di tabel arsip.
  sumber_je_id uuid,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payroll_manual_entries_tanggal_idx ON public.payroll_manual_entries (tanggal DESC, created_at DESC);
CREATE INDEX payroll_manual_entries_je_idx      ON public.payroll_manual_entries (je_id);

COMMENT ON TABLE public.payroll_manual_entries IS
  'Rincian gaji/kasbon yang dicatat manual (Kas Keluar, Kas Masuk, Jurnal Manual). Jurnalnya bermemo generik; teks asli hanya di sini. Akses: Worker, izin hr:payroll_view.';

-- RLS pola tabel HR: hanya service_role (Worker). Tabelnya baru, jadi belum
-- ada policy lama yang perlu disingkirkan.
ALTER TABLE public.payroll_manual_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.payroll_manual_entries FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.payroll_manual_entries TO service_role;
CREATE POLICY "service_role_all" ON public.payroll_manual_entries
  FOR ALL TO service_role USING (true) WITH CHECK (true);
