// Kirim slip gaji ke WhatsApp (pemilik 26 Nov 2026): PDF slip di Worker, template Meta lewat
// Dualhook, link PDF bertanda tangan, status webhook, nomor WA di profil HR. Data sintetis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { slipParts, slipSummary, slipPdf, slipFilename, slipIdr, slipWaktu, winAnsi, textWidth, wrapText } from '../modules/slip-gaji.js';
import { slipWaConfig, slipWaList, sendSlips, slipMediaUrl, slipLinkValid, handleSlipMediaLink, slipErrorText } from '../modules/slip-wa.js';
import { sendDualhookTemplate, applyMetaStatus } from '../modules/crm/dualhook.js';
import { buildEmployeePatch } from '../modules/hr-handler.js';

const OFFICE = '628333333333';
const ENV_BASE = { CRM_DUALHOOK_ENABLED: 'true', CRM_WABA_ID: '2600000000000001', CRM_PHONE_NUMBER_ID: '2600000000000002',
  CRM_WHATSAPP_PRODUCTION_NUMBER: OFFICE, CRM_DUALHOOK_API_KEY: 'dh_live_test_key_0123456789', APP_SECRET: 'app-secret-for-tests' };
const WAMID = (n) => `wamid.HBgMNjI4NTU1NTU1NTU1NRUCABIYFjNFQjB${String(n).padStart(4, '0')}QUJDREVGMTIzNDU2Nzg5MAA=`;
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = Date.parse('2026-11-26T11:00:00Z');

// ── Kesamaan dengan Cetak Slip di HR (frontend/modules/pages/hr.js) ─────────
const HR_JS = await readFile(new URL('../../frontend/modules/pages/hr.js', import.meta.url), 'utf8');
function grab(name) {
  const i = HR_JS.indexOf(`function ${name}(`);
  assert.ok(i >= 0, `hr.js tidak lagi punya ${name}`);
  let d = 0, k = HR_JS.indexOf('{', i), q = null;
  for (; k < HR_JS.length; k++) {
    const c = HR_JS[k];
    if (q) { if (c === '\\') { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '{') d++; else if (c === '}' && --d === 0) break;
  }
  return HR_JS.slice(i, k + 1);
}
const hr = new Function(`${grab('hrSlipParts')}\n${grab('hrSlipSummary')}\nreturn { hrSlipParts, hrSlipSummary };`)();

const ITEMS = [
  { nama: 'Sintetis A', basic_salary: 1700000, allowance: 50000, overtime_pay: 125000, overtime_hours: 5, spk_incentives: 20000,
    attendance_reward: 75000, late_deduction: 62842, late_minutes: 453, absence_deduction: 120000, unpaid_absent_days: 1, unpaid_leave_days: 1,
    loan_deduction: 300000, expected_workdays: 27, present_days: 24, leave_quota_used: 1, prorate_ratio: 0.85, net_salary: 1487158 },
  { nama: 'Sintetis Lama', basic_salary: 1200000, attendance_deduction: 90000, late_deduction: 30000, late_minutes: 100, expected_workdays: 26, present_days: 25, net_salary: 1110000 },
  { nama: 'Sintetis Kosong', basic_salary: 0, net_salary: 0 },
];

test('slipParts & slipSummary sama persis dengan hrSlipParts & hrSlipSummary (Cetak Slip HR)', () => {
  for (const it of ITEMS) {
    assert.deepEqual(slipParts(it), hr.hrSlipParts(it), it.nama);
    assert.equal(slipSummary(it), hr.hrSlipSummary(it), it.nama);
  }
});

test('format angka & waktu sama dengan ERP (Rp 1.600.000, 26 Nov 2026, 18.35 WIB)', () => {
  assert.equal(slipIdr(1600000), 'Rp 1.600.000');
  assert.equal(slipIdr(0), 'Rp 0');
  assert.equal(slipIdr(999.6), 'Rp 1.000');
  assert.equal(slipIdr(-62842), 'Rp -62.842');
  assert.equal(slipWaktu('2026-11-26T11:35:00Z'), '26 Nov 2026, 18.35');
  assert.equal(slipFilename({ nama: 'Defly' }, { period_start: '2026-10-26', period_end: '2026-11-25' }), 'Slip Gaji Defly 26 Okt-25 Nov 2026.pdf');
  assert.equal(slipFilename({ nama: 'A/B<x>' }, { period_start: '2025-12-26', period_end: '2026-01-25' }), 'Slip Gaji A B x 26 Des 2025-25 Jan 2026.pdf');
});

test('teks PDF: WinAnsi untuk – • × ÷, karakter lain diganti; lebar & bungkus baris', () => {
  assert.equal(winAnsi('a – b • c × d ÷ e'), 'a \x96 b \x95 c \xd7 d \xf7 e');
  assert.equal(winAnsi('x → y ≤ z 😀'), 'x -> y <= z ?');
  assert.equal(winAnsi('baris\nbaru'), 'baris baru');
  // AFM Helvetica: R 722, p 556, spasi 278, angka 556, titik 278
  assert.ok(Math.abs(textWidth('Rp 1.600.000', 9) - 9 * (722 + 556 + 278 + 556 * 7 + 278 * 2) / 1000) < 1e-9);
  assert.ok(textWidth('Total', 9, true) > textWidth('Total', 9));
  const lines = wrapText('kata '.repeat(60).trim(), 8.5, 200);
  assert.ok(lines.length > 1 && lines.every(l => textWidth(l, 8.5) <= 200));
  assert.deepEqual(wrapText('a\nb', 9, 100), ['a', 'b']);
});

/** Ambil teks dari operator Tj (cukup untuk PDF tanpa kompresi buatan slipPdf) */
const pdfText = (bytes) => [...String.fromCharCode(...bytes).matchAll(/\((.*?)\) Tj/g)].map(m => m[1].replace(/\\([\\()])/g, '$1')).join('\n');

test('slipPdf: PDF 1.4 valid (xref menunjuk tiap objek), isi = slip ERP', () => {
  const payroll = { status: 'finalized', pay_cycle: 'monthly', period_start: '2026-10-26', period_end: '2026-11-25', att_start: '2026-10-26', att_end: '2026-11-25' };
  const emp = { nama: 'Sintetis A', nik: '3577000000000001', bank_name: 'BCA (a.n. SINTETIS)', bank_account: '1234567890' };
  const bytes = slipPdf({ item: { ...ITEMS[0], notes: 'Catatan payroll sintetis' }, payroll, employee: emp, generatedAt: '2026-11-26T11:35:00Z' });
  const s = String.fromCharCode(...bytes);
  assert.ok(s.startsWith('%PDF-1.4\n'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  const startxref = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.ok(s.slice(startxref).startsWith('xref\n'));
  const offsets = [...s.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  offsets.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj\n`), `objek ${i + 1}`));
  for (const m of s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length;
    assert.equal(s.slice(start + Number(m[1]), start + Number(m[1]) + 10), '\nendstream', 'panjang stream tepat');
  }
  const t = pdfText(bytes);
  for (const want of ['Lacos Advertising', 'Slip Gaji Bulanan', '26 Okt 2026 \x96 25 Nov 2026', 'Belum dibayar', 'Sintetis A', '3577000000000001',
    'BCA (a.n. SINTETIS) \x95\x95\x95\x95 7890', 'Hadir 24 dari 27 hari kerja', 'Gaji Pokok', 'Rp 1.700.000', 'Lembur (5 jam)', 'Insentif SPK Produksi',
    'Reward Kehadiran', 'Total penghasilan', 'Rp 1.970.000', 'Terlambat (453 menit)', '-Rp 62.842', 'Cicilan Kasbon', 'Total potongan', '-Rp 482.842',
    'Diterima', 'Rp 1.487.158', 'Catatan payroll sintetis', 'Dibuat dari sistem pada 26 Nov 2026, 18.35']) {
    assert.ok(t.includes(want), `PDF memuat "${want}"`);
  }
  assert.ok(!t.includes('Periode absensi'), 'rentang absensi = periode → tidak ditulis');
  const lunas = pdfText(slipPdf({ item: { nama: 'X', basic_salary: 1, net_salary: 1, paid_at: '2026-11-26T05:00:00Z' }, payroll }));
  assert.ok(lunas.includes('Dibayar 26 Nov 2026') && lunas.includes('Tidak ada potongan'));
  const mingguan = pdfText(slipPdf({ item: { nama: 'X' }, payroll: { ...payroll, pay_cycle: 'weekly', status: 'paid', paid_at: '2026-11-07T05:00:00Z' } }));
  assert.ok(mingguan.includes('Slip Gaji Mingguan') && mingguan.includes('Dibayar 7 Nov 2026'));
});

test('slipPdf: catatan sangat panjang pindah ke halaman berikutnya, tidak keluar halaman', () => {
  const notes = Array.from({ length: 40 }, (_, i) => `Catatan sintetis ke-${i + 1} yang cukup panjang untuk dibungkus ke beberapa baris pada slip`).join('\n');
  const s = String.fromCharCode(...slipPdf({ item: { ...ITEMS[0], notes }, payroll: { status: 'finalized', period_start: '2026-10-26', period_end: '2026-11-25' } }));
  assert.ok(Number(s.match(/\/Count (\d+)/)[1]) >= 2);
  for (const m of s.matchAll(/ (-?[\d.]+) Td/g)) assert.ok(Number(m[1]) >= 35, 'tidak ada teks di bawah margin');
});

// ── Template Dualhook ───────────────────────────────────────────────────────
function fakeFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), auth: opts.headers.Authorization });
    const r = responses.shift() || { status: 200, json: { messages: [{ id: WAMID(calls.length) }] } };
    if (r.throw) throw r.throw;
    return { ok: r.status < 400, status: r.status, json: async () => r.json };
  };
  return { fetchImpl, calls };
}

test('sendDualhookTemplate: payload Cloud API template (header dokumen + parameter isi), validasi', async () => {
  const { fetchImpl, calls } = fakeFetch([]);
  const res = await sendDualhookTemplate(ENV_BASE, '6281234567890', {
    name: 'slip_gaji', language: 'id', document: { url: 'https://api.example.test/hr/slip-media/x', filename: 'Slip Gaji A.pdf' }, bodyParams: ['Sintetis\nA', 'x    y'],
  }, { fetchImpl });
  assert.equal(res.wamid, WAMID(1));
  assert.equal(calls[0].url, 'https://api.dualhook.com/v25.0/2600000000000002/messages');
  assert.equal(calls[0].auth, 'Bearer dh_live_test_key_0123456789');
  assert.deepEqual(calls[0].body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: '6281234567890', type: 'template',
    template: { name: 'slip_gaji', language: { code: 'id' }, components: [
      { type: 'header', parameters: [{ type: 'document', document: { link: 'https://api.example.test/hr/slip-media/x', filename: 'Slip Gaji A.pdf' } }] },
      { type: 'body', parameters: [{ type: 'text', text: 'Sintetis A' }, { type: 'text', text: 'x   y' }] },
    ] } });
  await assert.rejects(sendDualhookTemplate(ENV_BASE, OFFICE, { name: 'slip_gaji' }, { fetchImpl }), /Nomor tujuan/);
  await assert.rejects(sendDualhookTemplate(ENV_BASE, '6281234567890', { name: 'Slip Gaji' }, { fetchImpl }), /Nama template/);
  await assert.rejects(sendDualhookTemplate(ENV_BASE, '6281234567890', { name: 'slip_gaji', bodyParams: [' '] }, { fetchImpl }), /tidak boleh kosong/);
  await assert.rejects(sendDualhookTemplate({ ...ENV_BASE, CRM_DUALHOOK_ENABLED: 'false' }, '6281234567890', { name: 'slip_gaji' }, { fetchImpl }), /belum siap/);
  assert.equal(calls.length, 1, 'yang tidak valid tidak dikirim');
});

// ── Alur kirim ──────────────────────────────────────────────────────────────
function world({ sends = [], whatsapp = { [ID(11)]: '6281111111111', [ID(12)]: '6281222222222' }, insertFail = null } = {}) {
  const items = [
    { id: ID(21), payroll_id: ID(1), employee_id: ID(11), nama: 'Sintetis A', basic_salary: 1700000, net_salary: 1700000, expected_workdays: 27, present_days: 27 },
    { id: ID(22), payroll_id: ID(1), employee_id: ID(12), nama: 'Sintetis B', basic_salary: 1600000, late_deduction: 8484, late_minutes: 64, net_salary: 1591516, expected_workdays: 27, present_days: 25 },
    { id: ID(23), payroll_id: ID(1), employee_id: ID(13), nama: 'Sintetis C', basic_salary: 1200000, net_salary: 1200000 },
  ];
  const employees = [ID(11), ID(12), ID(13)].map((id, i) => ({ id, nama: `Sintetis ${'ABC'[i]}`, nik: null, bank_name: 'BCA', bank_account: `12345678${i}`, whatsapp: whatsapp[id] || null }));
  const rows = sends.map(s => ({ ...s }));
  const audits = [], writes = [];
  let seq = 0;
  const sbFetch = async (_env, path, options = {}) => {
    const method = options.method || 'GET';
    const p = decodeURIComponent(path);
    const body = options.body ? JSON.parse(options.body) : null;
    if (method !== 'GET') writes.push(`${method} ${p.split('?')[0]}`);
    if (p.startsWith('/payroll_items?payroll_id=eq.')) return { ok: true, data: items };
    if (p.startsWith('/employee_profiles?id=in.')) return { ok: true, data: employees };
    if (p.startsWith('/payroll_slip_sends?payroll_id=eq.')) return { ok: true, data: [...rows].reverse() };
    if (p === '/payroll_slip_sends' && method === 'POST') {
      if (insertFail) return insertFail;
      if (rows.some(r => r.payroll_item_id === body.payroll_item_id && r.status === 'queued')) return { ok: false, status: 409, data: { code: '23505', message: 'duplicate key value violates unique constraint "payroll_slip_sends_queued_uniq"' } };
      const row = { id: ID(900 + ++seq), created_at: new Date(NOW + seq).toISOString(), updated_at: null, ...body };
      rows.push(row);
      return { ok: true, data: [row] };
    }
    if (p.startsWith('/payroll_slip_sends?id=eq.') && method === 'PATCH') {
      const id = p.match(/id=eq\.([0-9a-f-]+)/)[1];
      const r = rows.find(x => x.id === id && (!p.includes('status=eq.queued') || x.status === 'queued'));
      if (r) Object.assign(r, body);
      return { ok: true, data: r ? [r] : [] };
    }
    if (p.startsWith('/payroll_slip_sends?wamid=eq.') && method === 'PATCH') {
      const wamid = p.match(/wamid=eq\.([^&]+)/)[1];
      const allowed = p.match(/status=in\.\(([^)]+)\)/)[1].split(',');
      const r = rows.find(x => x.wamid === wamid && allowed.includes(x.status));
      if (r) Object.assign(r, body);
      return { ok: true, data: r ? [r] : [] };
    }
    if (p.startsWith('/payroll_slip_sends?id=eq.')) return { ok: true, data: rows.filter(r => p.includes(r.id)) };
    if (p === '/hr_audit_log') { audits.push(body); return { ok: true, data: [] }; }
    if (p.startsWith('/crm_messages?provider_message_id=eq.')) return { ok: true, data: [] };
    throw new Error(`rute DB tidak terduga: ${method} ${p}`);
  };
  const objects = new Map();
  const bucket = {
    put: async (key, bytes, opts) => { objects.set(key, { bytes, opts }); },
    get: async (key) => {
      const o = objects.get(key);
      return o ? { body: o.bytes, size: o.bytes.length, customMetadata: o.opts.customMetadata } : null;
    },
  };
  const env = { ...ENV_BASE, CRM_PRIVATE_BUCKET: bucket };
  const payroll = { id: ID(1), status: 'finalized', pay_cycle: 'monthly', period_start: '2026-10-26', period_end: '2026-11-25', att_start: '2026-10-26', att_end: '2026-11-25', stale_since: null };
  return { env, sbFetch, payroll, rows, audits, writes, objects, items };
}

test('slipWaConfig: kesiapan kanal & template bawaan', () => {
  assert.deepEqual(slipWaConfig({ ...ENV_BASE, CRM_PRIVATE_BUCKET: {} }), { ready: true, reason: null, template: 'slip_gaji', language: 'id' });
  assert.match(slipWaConfig({ ...ENV_BASE }).reason, /Penyimpanan privat/);
  assert.match(slipWaConfig({ ...ENV_BASE, CRM_DUALHOOK_API_KEY: '' }).reason, /Dualhook/);
  assert.equal(slipWaConfig({ ...ENV_BASE, CRM_PRIVATE_BUCKET: {}, HR_SLIP_WA_TEMPLATE: 'slip_gaji_v2', HR_SLIP_WA_LANG: 'en_US' }).template, 'slip_gaji_v2');
});

test('kirim slip: PDF ke bucket privat, template berisi nama & periode (tanpa nominal), status sent + wamid, tanpa Inbox CRM', async () => {
  const w = world();
  const { fetchImpl, calls } = fakeFetch([]);
  const out = await sendSlips({ ...w, itemIds: [ID(21), ID(22), ID(23)], actor: ID(99), origin: 'https://api.example.test', nowMs: NOW, fetchImpl });
  assert.deepEqual(out.results.map(r => [r.nama, r.status]), [['Sintetis A', 'sent'], ['Sintetis B', 'sent'], ['Sintetis C', 'no_number']]);
  assert.deepEqual([out.terkirim, out.gagal, out.dilewati], [2, 0, 1]);
  assert.equal(calls.length, 2);
  const [a] = calls;
  assert.equal(a.body.to, '6281111111111');
  assert.equal(a.body.template.name, 'slip_gaji');
  assert.deepEqual(a.body.template.components[1].parameters.map(x => x.text), ['Sintetis A', '26 Okt 2026 – 25 Nov 2026']);
  assert.ok(!JSON.stringify(a.body).includes('1.700.000') && !JSON.stringify(a.body).includes('1700000'), 'nominal gaji tidak ada di isi pesan');
  const doc = a.body.template.components[0].parameters[0].document;
  assert.equal(doc.filename, 'Slip Gaji Sintetis A 26 Okt-25 Nov 2026.pdf');
  const link = new URL(doc.link);
  const sendId = link.pathname.split('/').pop();
  assert.equal(link.origin + link.pathname.replace(sendId, ''), 'https://api.example.test/hr/slip-media/');
  assert.ok(await slipLinkValid(w.env, sendId, link.searchParams.get('exp'), link.searchParams.get('sig'), NOW));
  const row = w.rows.find(r => r.id === sendId);
  assert.equal(row.status, 'sent');
  assert.equal(row.wamid, WAMID(1));
  assert.equal(row.object_key, `hr-slip/${ID(1)}/${sendId}.pdf`);
  assert.equal(row.phone, '6281111111111');
  assert.equal(row.sent_by, ID(99));
  const obj = w.objects.get(row.object_key);
  assert.equal(obj.opts.httpMetadata.contentType, 'application/pdf');
  assert.ok(String.fromCharCode(...obj.bytes.slice(0, 8)).startsWith('%PDF-1.4'));
  assert.ok(!w.writes.some(x => x.includes('crm_')), 'slip tidak ditulis ke tabel CRM');
  assert.equal(w.audits.length, 1);
  assert.deepEqual(w.audits[0].after.terkirim, ['Sintetis A', 'Sintetis B']);
  assert.deepEqual(w.audits[0].after.tanpa_nomor, ['Sintetis C']);
  assert.equal(w.audits[0].action, 'slip_wa');
});

test('kirim slip: yang sudah terkirim dilewati kecuali "kirim ulang"; klik ganda (queued) ditolak', async () => {
  const w = world({ sends: [
    { id: ID(801), payroll_id: ID(1), payroll_item_id: ID(21), status: 'read', created_at: '2026-11-26T10:00:00Z' },
    { id: ID(802), payroll_id: ID(1), payroll_item_id: ID(22), status: 'queued', created_at: '2026-11-26T10:59:00Z' },
  ] });
  const { fetchImpl, calls } = fakeFetch([]);
  const out = await sendSlips({ ...w, itemIds: [ID(21), ID(22)], origin: 'https://api.example.test', nowMs: NOW, fetchImpl });
  assert.deepEqual(out.results.map(r => r.status), ['already_sent', 'busy']);
  assert.equal(calls.length, 0);
  const ulang = await sendSlips({ ...w, itemIds: [ID(21)], ulang: true, origin: 'https://api.example.test', nowMs: NOW, fetchImpl });
  assert.equal(ulang.results[0].status, 'sent');
  assert.equal(calls.length, 1);
});

test('kirim slip: ditolak Meta → failed + alasan yang bisa dipahami; tidak ada jawaban → uncertain', async () => {
  const w = world();
  const { fetchImpl } = fakeFetch([
    { status: 404, json: { error: { message: '(#132001) Template name does not exist in the translation', code: 132001 } } },
    { throw: Object.assign(new Error('aborted'), { name: 'AbortError' }) },
  ]);
  const out = await sendSlips({ ...w, itemIds: [ID(21), ID(22)], origin: 'https://api.example.test', nowMs: NOW, fetchImpl });
  assert.equal(out.results[0].status, 'failed');
  assert.match(out.results[0].error, /Template "slip_gaji" \(bahasa id\) belum ada atau belum disetujui Meta/);
  assert.equal(out.results[1].status, 'uncertain');
  assert.match(out.results[1].error, /belum pasti/);
  const [r1, r2] = w.rows;
  assert.deepEqual([r1.status, r1.error_code, r2.status], ['failed', '132001', 'uncertain']);
  assert.equal(out.gagal, 2);
});

test('kirim slip: syarat payroll & permintaan', async () => {
  const w = world();
  const call = (over = {}) => sendSlips({ ...w, itemIds: [ID(21)], origin: 'https://x.test', nowMs: NOW, fetchImpl: fakeFetch([]).fetchImpl, ...over });
  await assert.rejects(call({ payroll: { ...w.payroll, status: 'draft' } }), (e) => e.status === 422);
  await assert.rejects(call({ payroll: { ...w.payroll, stale_since: '2026-11-26T09:00:00Z' } }), (e) => e.status === 409 && /hitung ulang/.test(e.message));
  await assert.rejects(call({ itemIds: [] }), (e) => e.status === 400);
  await assert.rejects(call({ itemIds: [ID(21), ID(21)] }), (e) => e.status === 400);
  await assert.rejects(call({ itemIds: ['bukan-uuid'] }), (e) => e.status === 400);
  await assert.rejects(call({ itemIds: [ID(77)] }), (e) => e.status === 409);
  await assert.rejects(call({ env: { ...w.env, CRM_PRIVATE_BUCKET: undefined } }), (e) => e.status === 503);
  assert.equal(w.rows.length, 0, 'tidak ada yang tercatat');
});

test('daftar slip WA: nomor & kiriman terakhir per slip', async () => {
  const w = world({ sends: [
    { id: ID(801), payroll_id: ID(1), payroll_item_id: ID(21), status: 'failed', error: 'x', phone: '6281111111111', created_at: '2026-11-26T09:00:00Z' },
    { id: ID(802), payroll_id: ID(1), payroll_item_id: ID(21), status: 'delivered', phone: '6281111111111', created_at: '2026-11-26T10:00:00Z', updated_at: '2026-11-26T10:01:00Z' },
  ] });
  const out = await slipWaList(w);
  assert.equal(out.ready, true);
  assert.deepEqual(out.items.map(i => [i.nama, i.whatsapp, i.last?.status || null]), [
    ['Sintetis A', '6281111111111', 'delivered'], ['Sintetis B', '6281222222222', null], ['Sintetis C', null, null],
  ]);
  assert.equal(out.items[0].last.at, '2026-11-26T10:01:00Z');
});

test('link PDF slip: hanya tanda tangan yang benar & belum kedaluwarsa; awalan berbeda dengan link CRM', async () => {
  const w = world();
  const { fetchImpl, calls } = fakeFetch([]);
  await sendSlips({ ...w, itemIds: [ID(21)], origin: 'https://api.example.test', nowMs: NOW, fetchImpl });
  const link = calls[0].body.template.components[0].parameters[0].document.link;
  const ok = await handleSlipMediaLink(new Request(link), w.env, w.sbFetch, NOW);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Content-Type'), 'application/pdf');
  assert.match(ok.headers.get('Content-Disposition'), /filename\*=UTF-8''Slip%20Gaji%20Sintetis%20A/);
  assert.ok((await ok.text()).startsWith('%PDF-1.4'));
  assert.equal((await handleSlipMediaLink(new Request(link, { method: 'HEAD' }), w.env, w.sbFetch, NOW)).status, 200);
  assert.equal((await handleSlipMediaLink(new Request(link), w.env, w.sbFetch, NOW + 3700 * 1000)).status, 404, 'kedaluwarsa');
  assert.equal((await handleSlipMediaLink(new Request(link.replace(/sig=./, 'sig=0')), w.env, w.sbFetch, NOW)).status, 404, 'tanda tangan diubah');
  assert.equal((await handleSlipMediaLink(new Request(link), { ...w.env, APP_SECRET: 'lain' }, w.sbFetch, NOW)).status, 404);
  const other = await slipMediaUrl(w.env, 'https://api.example.test', ID(555), NOW);
  assert.equal((await handleSlipMediaLink(new Request(other), w.env, w.sbFetch, NOW)).status, 404, 'id tanpa PDF');
  assert.equal((await handleSlipMediaLink(new Request(link, { method: 'POST' }), w.env, w.sbFetch, NOW)).status, 405);
});

test('webhook status Meta: wamid slip (bukan pesan CRM) → delivered → read, gagal tercatat; status tidak mundur', async () => {
  const w = world();
  const { fetchImpl } = fakeFetch([]);
  await sendSlips({ ...w, itemIds: [ID(21), ID(22)], origin: 'https://api.example.test', nowMs: NOW, fetchImpl });
  const st = (n, status, extra = {}) => applyMetaStatus(w.env, w.sbFetch, { id: WAMID(n), status, ...extra });
  assert.equal(await st(1, 'delivered'), true);
  assert.equal(await st(1, 'read'), true);
  assert.equal(await st(1, 'delivered'), false, 'tidak mundur dari read');
  assert.equal(w.rows[0].status, 'read');
  assert.equal(await st(2, 'failed', { errors: [{ code: 131026, title: 'Message undeliverable' }] }), true);
  assert.deepEqual([w.rows[1].status, w.rows[1].error, w.rows[1].error_code], ['failed', 'Message undeliverable', '131026']);
  assert.equal(await st(9, 'read'), false, 'wamid tak dikenal diabaikan');
});

test('slipErrorText: kode Meta umum diterjemahkan', () => {
  const cfg = { template: 'slip_gaji', language: 'id' };
  assert.match(slipErrorText('x · kode 132000 · HTTP 400', cfg), /header Dokumen \+ 2 variabel/);
  assert.match(slipErrorText('kode 131026', cfg), /tidak bisa menerima/);
  assert.equal(slipErrorText('lain · HTTP 400', cfg), 'lain · HTTP 400');
});

test('profil HR: nomor WhatsApp dinormalkan 62…, kosong = hapus, salah = ditolak', () => {
  assert.equal(buildEmployeePatch({ whatsapp: '0812-3456-7890' }, { partial: true }).patch.whatsapp, '6281234567890');
  assert.equal(buildEmployeePatch({ whatsapp: '+62 812 3456 7890' }, { partial: true }).patch.whatsapp, '6281234567890');
  assert.equal(buildEmployeePatch({ whatsapp: '' }, { partial: true }).patch.whatsapp, null);
  assert.match(buildEmployeePatch({ whatsapp: '12345' }, { partial: true }).error, /WhatsApp tidak valid/);
  assert.ok(!('whatsapp' in buildEmployeePatch({ nama: 'X' }, { partial: true }).patch), 'tidak dikirim = tidak diubah');
});
