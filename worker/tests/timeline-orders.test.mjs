import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimelineHandlers } from '../modules/timeline-handlers.js';
import { TIMELINE_ACTIVE_STATUSES } from '../modules/workflow.js';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';

// GET /timeline-orders → `status_sejak`: sejak kapan order berada di status sekarang
// (penanda "diam N hari" di kartu Timeline). Sumbernya baris riwayat terbaru yang MASUK
// ke status sekarang — bukan orders.updated_at, yang ikut bergeser tiap catatan diedit.
const helpers = { ok: (body) => ({ status: 200, body }), err: (message, status) => ({ status, body: { error: message } }) };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function setup({ orders, timeline, failOn }) {
  const T = {
    orders,
    order_timeline: timeline.map((r, i) => ({ id: id(5000 + i), catatan: null, ...r })),
    staff_tasks: [],
    order_attachments: [],
    order_labels: [],
    labels: [],
  };
  const emu = createPostgrestEmulator({
    tables: T,
    maxRows: 1000, // max_rows Supabase — hasil top-level dipotong diam-diam
    relations: { order_labels: { labels: { table: 'labels', many: false, local: 'label_id' } } },
    failOn,
  });
  const { handleTimelineOrders } = createTimelineHandlers({ sbFetch: emu.sbFetch, ...helpers, timelineStatuses: TIMELINE_ACTIVE_STATUSES });
  const get = async () => {
    const r = await handleTimelineOrders(new Request('https://api.test/timeline-orders'), {}, '');
    return { status: r.status, byId: new Map((r.body || []).map(o => [o.id, o])), rows: r.body };
  };
  return { get, emu };
}

const order = (n, status, created_at = '2026-08-01T02:00:00Z') => ({
  id: id(n), status, nomor_order: `INV-${n}`, created_at, updated_at: '2026-10-10T01:00:00Z', catatan: null,
});

test('status_sejak = riwayat terbaru yang masuk ke status sekarang; tanpa riwayat → created_at', async () => {
  const s = setup({
    orders: [order(1, 'design_in_progress'), order(2, 'production_done'), order(3, 'confirmed', '2026-10-01T03:00:00Z'), order(4, 'done')],
    timeline: [
      { order_id: id(1), status_to: 'confirmed', created_at: '2026-09-01T02:00:00Z' },
      { order_id: id(1), status_to: 'design_in_progress', created_at: '2026-09-02T02:00:00Z' },
      { order_id: id(1), status_to: 'design_review', created_at: '2026-09-03T02:00:00Z' },
      { order_id: id(1), status_to: 'revision_requested', created_at: '2026-09-04T02:00:00Z', catatan: 'logo lebih besar' },
      { order_id: id(1), status_to: 'design_in_progress', created_at: '2026-09-05T02:00:00Z' }, // putaran revisi
      { order_id: id(2), status_to: 'in_production', created_at: '2026-09-20T02:00:00Z' },
      { order_id: id(2), status_to: 'production_done', created_at: '2026-09-21T09:30:00Z' },
    ],
  });
  const r = await s.get();
  assert.equal(r.status, 200);
  assert.equal(r.byId.get(id(1)).status_sejak, '2026-09-05T02:00:00Z', 'masuk lagi sesudah revisi');
  assert.equal(r.byId.get(id(2)).status_sejak, '2026-09-21T09:30:00Z');
  assert.equal(r.byId.get(id(3)).status_sejak, '2026-10-01T03:00:00Z', 'order langsung terkonfirmasi');
  assert.ok(!r.byId.has(id(4)), 'order selesai tidak ikut Timeline');
  assert.equal(r.byId.get(id(1)).latest_revision_brief.text, 'logo lebih besar');
});

test('status_sejak tetap benar saat riwayat > 1000 baris (dipaging)', async () => {
  const timeline = [{ order_id: id(1), status_to: 'in_production', created_at: '2026-09-01T02:00:00Z' }];
  // 1.100 baris riwayat order lain yang lebih baru mendorong baris order 1 ke halaman kedua.
  for (let i = 0; i < 1100; i++) {
    const t = new Date(Date.UTC(2026, 8, 2) + i * 60_000).toISOString();
    timeline.push({ order_id: id(2), status_to: i % 2 ? 'design_review' : 'design_in_progress', created_at: t });
  }
  const s = setup({ orders: [order(1, 'in_production'), order(2, 'design_review')], timeline });
  const r = await s.get();
  assert.equal(r.byId.get(id(1)).status_sejak, '2026-09-01T02:00:00Z');
  assert.equal(r.byId.get(id(2)).status_sejak, new Date(Date.UTC(2026, 8, 2) + 1099 * 60_000).toISOString());
  assert.ok(s.emu.calls.some(c => /\/order_timeline\?.*status_to=in\..*offset=1000/.test(c.path)), 'halaman kedua dibaca');
});

test('riwayat gagal dibaca → status_sejak null (penanda tidak tampil), daftar tetap tampil', async () => {
  const s = setup({
    orders: [order(1, 'in_production')],
    timeline: [{ order_id: id(1), status_to: 'in_production', created_at: '2026-09-01T02:00:00Z' }],
    failOn: (method, path) => method === 'GET' && path.startsWith('/order_timeline?') && path.includes('status_to=in.'),
  });
  const r = await s.get();
  assert.equal(r.status, 200);
  assert.equal(r.byId.get(id(1)).status_sejak, null);
});

test('respons Timeline tanpa angka keuangan order', async () => {
  const s = setup({ orders: [order(1, 'confirmed')], timeline: [] });
  const r = await s.get();
  for (const row of r.rows) {
    assert.ok(!('_total' in row) && !('_paid' in row), 'Timeline juga dipakai desain & produksi');
  }
});
