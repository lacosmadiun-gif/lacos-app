import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SQL = await readFile(new URL('../../supabase/migrations/20261009030000_hapus_riwayat_notif_kembar.sql', import.meta.url), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USERS = [1, 2, 3, 4].map(n => uid(900 + n));
const DESAIN = USERS[0];

// Bentuk data meniru produksi: 8 riwayat kembar, 6 notifikasi kembar, 24 bacaan di kembar.
async function db() {
  const d = new PGlite();
  await d.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.app_users(id uuid PRIMARY KEY, nama text);
    CREATE TABLE public.order_timeline(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, user_id uuid, user_nama text,
      action text, status_from text, status_to text, catatan text, created_at timestamptz DEFAULT now());
    CREATE TABLE public.notifications(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid REFERENCES public.app_users(id) ON DELETE CASCADE,
      role_tag text, title text NOT NULL, body text NOT NULL, type text NOT NULL DEFAULT 'order', ref_id text, read boolean DEFAULT false, created_at timestamptz DEFAULT now());
    CREATE TABLE public.notification_reads(notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE, read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (notification_id, user_id));
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    INSERT INTO public.app_users(id) VALUES ${USERS.map(u => `('${u}')`).join(',')};
  `);
  // Riwayat: rantai (order, aksi, jumlah salinan) — 2×3 salinan + 4×2 salinan = 8 kembar
  const rantai = [[1, 3], [2, 3], [3, 2], [4, 2], [5, 2], [6, 2]];
  for (const [o, n] of rantai) {
    for (let i = 0; i < n; i++) {
      await d.query(`INSERT INTO public.order_timeline(order_id,user_id,action,status_from,status_to,created_at)
        VALUES ($1,$2,'File dikirim ke produksi','design_approved','ready_for_production', '2026-09-21 08:10:25.393'::timestamptz + make_interval(secs => $3))`,
        [uid(o), DESAIN, i * 0.001]);
    }
  }
  // Revisi sungguhan berjeda 8 menit, dan lampiran (status tidak berubah) yang berdekatan: tidak disentuh
  await d.query(`INSERT INTO public.order_timeline(order_id,user_id,action,status_from,status_to,created_at) VALUES
    ($1,$2,'Revisi diminta','design_review','revision_requested','2026-08-20 06:28:32+00'),
    ($1,$2,'Revisi diminta','design_review','revision_requested','2026-08-20 06:36:35+00'),
    ($1,$2,'Lampiran diupload','design_approved','design_approved','2026-08-20 07:00:00+00'),
    ($1,$2,'Lampiran diupload','design_approved','design_approved','2026-08-20 07:00:00.5+00')`, [uid(7), DESAIN]);
  // Notifikasi: 2 rantai 3 salinan + 2 rantai 2 salinan = 6 kembar; semua user membaca semuanya,
  // kecuali USERS[3] yang hanya membaca salinan kembarnya (bacaan harus pindah ke baris tersisa).
  const notif = [[1, 3], [2, 3], [3, 2], [4, 2]];
  const kept = [];
  for (const [o, n] of notif) {
    for (let i = 0; i < n; i++) {
      const { rows: [r] } = await d.query(`INSERT INTO public.notifications(role_tag,title,body,type,ref_id,created_at)
        VALUES ('production','File Siap Diproduksi',$1,'order',$2,'2026-09-21 08:10:25.466'::timestamptz + make_interval(secs => $3)) RETURNING id`,
        [`INV-${o}`, uid(o), i * 0.001]);
      if (i === 0) kept.push(r.id);
      for (const u of USERS) if (i > 0 || u !== USERS[3]) await d.query('INSERT INTO public.notification_reads(notification_id,user_id) VALUES ($1,$2)', [r.id, u]);
    }
  }
  await d.query(`INSERT INTO public.notifications(role_tag,title,body,type,ref_id,created_at) VALUES
    ('design','Revisi Diminta','INV-7','order',$1,'2026-08-20 06:28:32+00'),
    ('design','Revisi Diminta','INV-7','order',$1,'2026-08-20 06:36:35+00')`, [uid(7)]);
  return { d, kept };
}
const count = async (d, sql, p = []) => (await d.query(sql, p)).rows[0].n;

test('migrasi riwayat & notifikasi kembar: salinan pertama tersisa, bacaan terbawa, sisanya utuh', async () => {
  const { d, kept } = await db();
  try {
    await d.exec(SQL);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.order_timeline_kembar_arsip_20261009'), 8);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.notifications_kembar_arsip_20261009'), 6);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.notification_reads_kembar_arsip_20261009'), 24);
    // Satu riwayat per rantai + revisi sungguhan & lampiran tetap ada
    assert.equal(await count(d, `SELECT count(*)::int n FROM public.order_timeline WHERE action = 'File dikirim ke produksi'`), 6);
    assert.equal(await count(d, `SELECT count(*)::int n FROM public.order_timeline WHERE order_id = $1`, [uid(7)]), 4);
    // Notifikasi: baris pertama tiap rantai yang tersisa; revisi sungguhan utuh
    const sisa = (await d.query(`SELECT id::text FROM public.notifications WHERE title = 'File Siap Diproduksi' ORDER BY ref_id`)).rows.map(r => r.id);
    assert.deepEqual(sisa, kept);
    assert.equal(await count(d, `SELECT count(*)::int n FROM public.notifications WHERE title = 'Revisi Diminta'`), 2);
    // USERS[3] dulu hanya membaca salinan kembar → kini tercatat membaca baris yang tersisa
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.notification_reads WHERE user_id = $1 AND notification_id = ANY($2::uuid[])', [USERS[3], kept]), 4);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.notification_reads WHERE notification_id = ANY($1::uuid[])', [kept]), 16);
    const akses = await d.query(`SELECT has_table_privilege('anon','public.order_timeline_kembar_arsip_20261009','SELECT') a,
      has_table_privilege('anon','public.notifications_kembar_arsip_20261009','SELECT') b`);
    assert.deepEqual(akses.rows[0], { a: false, b: false });

    // Dijalankan ulang: tidak ada yang berubah, verifikasi tetap lolos
    await d.exec(SQL);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.order_timeline'), 10);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.notifications'), 6);
  } finally {
    await d.close();
  }
});

test('migrasi riwayat & notifikasi kembar: jumlah meleset → batal utuh', async () => {
  const { d } = await db();
  try {
    await d.exec(`DELETE FROM public.order_timeline WHERE ctid = (SELECT max(ctid) FROM public.order_timeline WHERE order_id = '${uid(6)}')`);
    const sebelum = await count(d, 'SELECT count(*)::int n FROM public.order_timeline');
    await d.exec('BEGIN');
    await assert.rejects(d.exec(SQL), /riwayat kembar: 7 terarsip, diharapkan 8/);
    await d.exec('ROLLBACK');
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.order_timeline'), sebelum);
    assert.equal(await count(d, 'SELECT count(*)::int n FROM public.notifications'), 12);
  } finally {
    await d.close();
  }
});
