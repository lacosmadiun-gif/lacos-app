import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { VALID_TRANSITIONS } from '../modules/workflow.js';

const MIGRASI = await readFile(new URL('../../supabase/migrations/20261022061719_produksi_cetak_cutting.sql', import.meta.url), 'utf8');

// Bentuk CHECK produksi per 22 Okt 2026 (pg_get_constraintdef), termasuk 'paid' lama.
async function dbDasar({ peranProduksi = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text,
      CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'negotiation'::text, 'confirmed'::text, 'design_in_progress'::text, 'design_review'::text, 'revision_requested'::text, 'design_approved'::text, 'ready_for_production'::text, 'in_production'::text, 'production_done'::text, 'handover_pending'::text, 'picked_up'::text, 'installation_scheduled'::text, 'installation_done'::text, 'done'::text, 'paid'::text, 'cancelled'::text]))));
    CREATE TABLE public.roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nama text NOT NULL, permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
      is_system boolean DEFAULT false, created_at timestamptz DEFAULT now(), kind text,
      CONSTRAINT roles_kind_check CHECK ((kind = ANY (ARRAY['admin'::text, 'cs'::text, 'design'::text, 'production'::text]))));
    INSERT INTO public.orders(status) VALUES ('paid'), ('in_production'), ('ready_for_production');
    INSERT INTO public.roles(nama, kind, permissions, is_system) VALUES ('Admin', 'admin', '["all"]', true), ('Digital Marketing', NULL, '["marketing:view"]', false);
  `);
  if (peranProduksi) await db.exec(`INSERT INTO public.roles(nama, kind, permissions, is_system) VALUES ('Production', 'production', '["dashboard","timeline","timeline_production_actions","database"]', true)`);
  return db;
}

test('migrasi: status Siap Dirakit & kategori cutting diterima, data lama tetap sah', async () => {
  const db = await dbDasar();
  try {
    await db.exec(MIGRASI);
    await db.exec(`INSERT INTO public.orders(status) VALUES ('ready_for_assembly')`);
    await assert.rejects(db.exec(`INSERT INTO public.orders(status) VALUES ('cutting')`), /orders_status_check/);
    // Setiap status yang dikenal Worker diterima database — tidak ada transisi yang mentok CHECK.
    for (const s of Object.keys(VALID_TRANSITIONS)) await db.query('INSERT INTO public.orders(status) VALUES ($1)', [s]);
    const lama = await db.query(`SELECT count(*)::int AS n FROM public.orders WHERE status IN ('paid','in_production','ready_for_production')`);
    assert.ok(lama.rows[0].n >= 3);

    const peran = await db.query(`SELECT nama, permissions, is_system FROM public.roles WHERE kind = 'cutting'`);
    assert.deepEqual(peran.rows, [{ nama: 'Cetak & Cutting', permissions: ['dashboard', 'timeline', 'timeline_production_actions', 'database'], is_system: false }]);
    await assert.rejects(db.exec(`INSERT INTO public.roles(nama, kind) VALUES ('X', 'gudang')`), /roles_kind_check/);
  } finally {
    await db.close();
  }
});

test('migrasi: dijalankan ulang tidak membuat peran kembar; tanpa peran Production pakai izin bawaan', async () => {
  const db = await dbDasar({ peranProduksi: false });
  try {
    await db.exec(MIGRASI);
    await db.exec(MIGRASI);
    const peran = await db.query(`SELECT permissions FROM public.roles WHERE kind = 'cutting'`);
    assert.equal(peran.rows.length, 1);
    assert.deepEqual(peran.rows[0].permissions, ['dashboard', 'timeline', 'timeline_production_actions']);
  } finally {
    await db.close();
  }
});
