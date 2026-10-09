-- Koreksi saldo Uang Muka (2-1001) & Piutang Usaha (1-1200) — audit keuangan 9 Okt 2026.
--
-- (a) Repost 20 Agt 2026 membentuk ulang 13 jurnal pembayaran (12 order) dengan
--     status order SAAT ITU ('done'), padahal pembayarannya masuk sebelum order
--     selesai. Hasilnya Cr Piutang, bukan Cr Uang Muka, Rp2.110.000. Jurnal
--     pendapatannya sudah mendebit Uang Muka sebesar uang yang diterima, jadi per
--     order Uang Muka minus dan Piutang minus dengan angka yang sama.
--     Koreksi: satu jurnal 'manual' per order, 20 Agt: Dr 1-1200 / Cr 2-1001.
--     Penyebabnya ditutup di worker/modules/journal-repost.js (waktu selesai dari
--     order_timeline, bukan status sekarang).
--
-- (b) Cutover akrual: 13 order Juli sudah dihapus, tapi jurnal Agustusnya tetap
--     ada. Pembayaran Juli tidak pernah dijurnal ke Uang Muka (sudah masuk saldo
--     awal kas), sementara jurnal pendapatan Agustus memakai Uang Muka sebesar
--     seluruh uang yang diterima → Uang Muka −Rp16.851.063 dan Piutang
--     −Rp751.797 (pelunasan order Juli yang selesai di Juli).
--     Koreksi: satu jurnal 'opening_balance' per order, 1 Agt (sesudah Juli
--     ditutup): nolkan saldo 2-1001 & 1-1200 order itu, lawannya Laba Ditahan
--     3-3001.
--
-- Hanya MENAMBAH jurnal; tidak ada jurnal lama yang diubah. Tiap jurnal memuat
-- nomor INV di memonya supaya saldo per order tetap bisa ditelusuri. Idempoten:
-- bagian yang memonya sudah ada dilewati. Blok verifikasi membatalkan seluruh
-- migrasi kalau angkanya meleset.

SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
  c_memo_a constant text := 'Koreksi akun pembayaran (bug repost 20 Agt)';
  c_memo_b constant text := 'Penyesuaian saldo awal Agustus (cutover akrual)';
  v_ar uuid;
  v_um uuid;
  v_ld uuid;
  r record;
  v_je uuid;
  v_n int := 0;
  v_total numeric := 0;
  v_sum_um numeric := 0;
  v_sum_pu numeric := 0;
  v_selisih numeric;
  v_salah int;
BEGIN
  SELECT id INTO v_ar FROM public.chart_of_accounts WHERE kode = '1-1200';
  SELECT id INTO v_um FROM public.chart_of_accounts WHERE kode = '2-1001';
  SELECT id INTO v_ld FROM public.chart_of_accounts WHERE kode = '3-3001';
  IF v_ar IS NULL OR v_um IS NULL OR v_ld IS NULL THEN
    RAISE EXCEPTION 'COA 1-1200 / 2-1001 / 3-3001 tidak lengkap';
  END IF;
  IF EXISTS (SELECT 1 FROM public.closed_periods
              WHERE period_start <= DATE '2026-08-20' AND period_end >= DATE '2026-08-01') THEN
    RAISE EXCEPTION 'Agustus 2026 sudah ditutup — buka periodenya dulu sebelum koreksi saldo';
  END IF;

  -- ── (a) Reklas pembayaran yang masuk sebelum order selesai ─────────────────
  IF NOT EXISTS (SELECT 1 FROM public.journal_entries WHERE memo LIKE c_memo_a || '%') THEN
    FOR r IN
      SELECT o.nomor_order AS inv,
             sum(p.nominal) AS nominal,
             count(*) AS n,
             string_agg(p.tipe || ' ' || to_char(p.created_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM HH24:MI'),
                        ', ' ORDER BY p.created_at) AS rincian
      FROM public.journal_entries je
      JOIN public.order_payments p ON p.id = je.source_id
      JOIN public.orders o ON o.id = p.order_id
      JOIN LATERAL (
        SELECT min(t.created_at) AS done_at
        FROM public.order_timeline t
        WHERE t.order_id = p.order_id AND t.status_to = 'done'
      ) d ON true
      WHERE je.source_type = 'order_payment'
        AND (je.created_at AT TIME ZONE 'Asia/Jakarta')::date = DATE '2026-08-20'
        AND EXISTS (SELECT 1 FROM public.journal_lines jl
                     WHERE jl.journal_entry_id = je.id AND jl.coa_id = v_ar AND jl.kredit > 0)
        AND d.done_at IS NOT NULL
        AND p.created_at < d.done_at
      GROUP BY o.nomor_order
      ORDER BY o.nomor_order
    LOOP
      INSERT INTO public.journal_entries (tanggal, memo, source_type)
      VALUES (DATE '2026-08-20', c_memo_a || ' — ' || r.inv, 'manual')
      RETURNING id INTO v_je;
      INSERT INTO public.journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan) VALUES
        (v_je, v_ar, r.nominal, 0, 'Dibayar sebelum order selesai: ' || r.rincian),
        (v_je, v_um, 0, r.nominal, 'Uang muka ' || r.inv);
      v_n := v_n + r.n;
      v_total := v_total + r.nominal;
    END LOOP;
    IF v_n <> 13 OR v_total <> 2110000 THEN
      RAISE EXCEPTION '(a) diharapkan 13 pembayaran / Rp2.110.000, ketemu % / %', v_n, v_total;
    END IF;
  END IF;

  -- ── (b) Saldo order Juli yang sudah dihapus ────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM public.journal_entries WHERE memo LIKE c_memo_b || '%') THEN
    FOR r IN
      WITH l AS (
        SELECT substring(je.memo FROM 'INV-[0-9]{8}-[0-9]{3}') AS inv, jl.coa_id, jl.debit, jl.kredit
        FROM public.journal_lines jl
        JOIN public.journal_entries je ON je.id = jl.journal_entry_id
        WHERE jl.coa_id IN (v_ar, v_um)
      )
      SELECT inv,
             sum(CASE WHEN coa_id = v_um THEN kredit - debit ELSE 0 END) AS um,
             sum(CASE WHEN coa_id = v_ar THEN debit - kredit ELSE 0 END) AS pu
      FROM l
      WHERE inv IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.nomor_order = l.inv)
      GROUP BY inv
      HAVING sum(CASE WHEN coa_id = v_um THEN kredit - debit ELSE 0 END) <> 0
          OR sum(CASE WHEN coa_id = v_ar THEN debit - kredit ELSE 0 END) <> 0
      ORDER BY inv
    LOOP
      INSERT INTO public.journal_entries (tanggal, memo, source_type)
      VALUES (DATE '2026-08-01', c_memo_b || ' — ' || r.inv, 'opening_balance')
      RETURNING id INTO v_je;
      -- Uang Muka order ini → nol
      IF r.um <> 0 THEN
        INSERT INTO public.journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
        VALUES (v_je, v_um, greatest(r.um, 0), greatest(-r.um, 0), 'Uang muka order Juli (dibayar sebelum cutover) — ' || r.inv);
      END IF;
      -- Piutang order ini → nol
      IF r.pu <> 0 THEN
        INSERT INTO public.journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
        VALUES (v_je, v_ar, greatest(-r.pu, 0), greatest(r.pu, 0), 'Piutang order Juli — ' || r.inv);
      END IF;
      -- Lawan: Laba Ditahan (saldo pembuka). Debit − kredit dua baris di atas = um − pu.
      IF r.um - r.pu <> 0 THEN
        INSERT INTO public.journal_lines (journal_entry_id, coa_id, debit, kredit, keterangan)
        VALUES (v_je, v_ld, greatest(r.pu - r.um, 0), greatest(r.um - r.pu, 0), 'Saldo pembuka cutover akrual — ' || r.inv);
      END IF;
      v_sum_um := v_sum_um + r.um;
      v_sum_pu := v_sum_pu + r.pu;
    END LOOP;
    IF v_sum_um <> -16851063 OR v_sum_pu <> -751797 THEN
      RAISE EXCEPTION '(b) diharapkan Uang Muka -16.851.063 / Piutang -751.797, ketemu % / %', v_sum_um, v_sum_pu;
    END IF;
  END IF;

  -- ── Verifikasi ─────────────────────────────────────────────────────────────
  -- Tiap jurnal koreksi berimbang
  SELECT count(*) INTO v_salah
  FROM public.journal_entries je
  WHERE (je.memo LIKE c_memo_a || '%' OR je.memo LIKE c_memo_b || '%')
    AND (SELECT coalesce(sum(debit - kredit), 0) FROM public.journal_lines WHERE journal_entry_id = je.id) <> 0;
  IF v_salah > 0 THEN RAISE EXCEPTION '% jurnal koreksi tidak seimbang', v_salah; END IF;

  -- Seluruh buku besar tetap berimbang
  SELECT coalesce(sum(debit - kredit), 0) INTO v_selisih FROM public.journal_lines;
  IF v_selisih <> 0 THEN RAISE EXCEPTION 'buku besar tidak seimbang: selisih %', v_selisih; END IF;

  -- Tidak ada order (ada maupun terhapus) dengan Uang Muka atau Piutang minus
  SELECT count(*) INTO v_salah FROM (
    SELECT substring(je.memo FROM 'INV-[0-9]{8}-[0-9]{3}') AS inv,
           sum(CASE WHEN jl.coa_id = v_um THEN jl.kredit - jl.debit ELSE 0 END) AS um,
           sum(CASE WHEN jl.coa_id = v_ar THEN jl.debit - jl.kredit ELSE 0 END) AS pu
    FROM public.journal_lines jl
    JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    WHERE jl.coa_id IN (v_ar, v_um)
    GROUP BY 1
  ) x
  WHERE inv IS NOT NULL AND (um < -1 OR pu < -1);
  IF v_salah > 0 THEN RAISE EXCEPTION '% order masih bersaldo Uang Muka/Piutang minus', v_salah; END IF;
END $$;
