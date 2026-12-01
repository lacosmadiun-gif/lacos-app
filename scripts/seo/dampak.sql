-- Dampak SEO ke bisnis: corong mingguan dari situs sampai closing, 4 minggu (WIB) yang berakhir :'akhir'.
-- HANYA MEMBACA (transaksi READ ONLY) dan hanya angka agregat — tanpa nama/nomor pelanggan.
-- Dijalankan .github/workflows/dampak-seo.yml:  psql "$SUPABASE_DB_URL" -v akhir=YYYY-MM-DD -At -f scripts/seo/dampak.sql
--   lead_web           isian form di situs (tabel leads)
--   chat_baru          percakapan WhatsApp baru di CRM
--   peluang/_sumber    peluang CRM baru, per sumber (google/website = dari pencarian & situs)
--   order_baru         order ERP baru (tanpa yang batal)
--   order_selesai      order yang berpindah ke status done (closing) minggu itu
--   omzet_selesai      pendapatan yang diakui saat closing (jurnal Pengakuan Pendapatan, akun 4-xxxx)
--   *_web              bagian yang peluang CRM-nya bersumber google/website
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '60s';
WITH minggu AS (
  SELECT g AS ke, (DATE :'akhir' - (g * 7 + 6)) AS mulai, (DATE :'akhir' - g * 7) AS akhir
  FROM generate_series(0, 3) AS g
), batas AS (
  SELECT ke, mulai, akhir,
         (mulai::timestamp AT TIME ZONE 'Asia/Jakarta') AS t0,
         ((akhir + 1)::timestamp AT TIME ZONE 'Asia/Jakarta') AS t1
  FROM minggu
), omzet AS (
  SELECT je.source_id AS order_id, je.tanggal, sum(jl.kredit - jl.debit) AS nilai
  FROM public.journal_entries je
  JOIN public.journal_lines jl ON jl.journal_entry_id = je.id
  JOIN public.chart_of_accounts a ON a.id = jl.coa_id
  WHERE je.source_type = 'order_done' AND je.memo LIKE 'Pengakuan Pendapatan%' AND a.kode LIKE '4-%'
  GROUP BY je.source_id, je.tanggal
), selesai AS (
  SELECT DISTINCT ON (t.order_id) t.order_id, t.created_at
  FROM public.order_timeline t
  WHERE t.status_to = 'done'
  ORDER BY t.order_id, t.created_at
)
SELECT json_agg(json_build_object(
  'mulai', b.mulai, 'akhir', b.akhir,
  'lead_web', (SELECT count(*) FROM public.leads l WHERE l.created_at >= b.t0 AND l.created_at < b.t1),
  'chat_baru', (SELECT count(*) FROM public.crm_conversations c WHERE c.created_at >= b.t0 AND c.created_at < b.t1),
  'peluang', (SELECT count(*) FROM public.crm_opportunities o WHERE o.created_at >= b.t0 AND o.created_at < b.t1),
  'peluang_sumber', (SELECT coalesce(json_object_agg(x.s, x.n), '{}'::json) FROM (
      SELECT coalesce(o.source, 'belum diisi') AS s, count(*) AS n FROM public.crm_opportunities o
      WHERE o.created_at >= b.t0 AND o.created_at < b.t1 GROUP BY 1) x),
  'peluang_web', (SELECT count(*) FROM public.crm_opportunities o WHERE o.source IN ('google', 'website') AND o.created_at >= b.t0 AND o.created_at < b.t1),
  'order_baru', (SELECT count(*) FROM public.orders o WHERE o.created_at >= b.t0 AND o.created_at < b.t1 AND o.status <> 'cancelled'),
  'order_selesai', (SELECT count(*) FROM selesai s WHERE s.created_at >= b.t0 AND s.created_at < b.t1),
  'omzet_selesai', (SELECT coalesce(round(sum(m.nilai)), 0) FROM omzet m WHERE m.tanggal BETWEEN b.mulai AND b.akhir),
  'selesai_web', (SELECT count(*) FROM selesai s JOIN public.crm_opportunities o ON o.order_id = s.order_id
      WHERE o.source IN ('google', 'website') AND s.created_at >= b.t0 AND s.created_at < b.t1),
  'omzet_web', (SELECT coalesce(round(sum(m.nilai)), 0) FROM omzet m JOIN public.crm_opportunities o ON o.order_id = m.order_id
      WHERE o.source IN ('google', 'website') AND m.tanggal BETWEEN b.mulai AND b.akhir),
  'peluang_total_bersumber', (SELECT count(*) FILTER (WHERE o.source IS NOT NULL) FROM public.crm_opportunities o),
  'peluang_total', (SELECT count(*) FROM public.crm_opportunities o)
) ORDER BY b.ke) AS corong
FROM batas b;
ROLLBACK;
