import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { selectAttachmentPreview, serveAttachmentThumbnail } from '../worker/modules/attachment-thumbnail.js';

const small = { width: 640, height: 480, url: 'https://trello.com/preview.png' };
assert.equal(selectAttachmentPreview([small, { ...small, width: 19880 }]), small);
assert.equal(selectAttachmentPreview([{ ...small, url: 'https://evil.example/preview.png' }]), null);
assert.equal(selectAttachmentPreview([{ ...small, width: 19880, height: 14561 }]), null);
const oldFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = async () => { fetches++; return Response.json({ previews: [] }); };
const response = await serveAttachmentThumbnail(new Request('https://worker.test/orders/o/attachments/a/image?thumbnail=1'),
  { TRELLO_API_KEY: 'key', TRELLO_API_TOKEN: 'token' }, 'o', 'a', async (_, path) =>
    ({ ok: true, data: [path.startsWith('/orders?') ? { trello_card_id: 'card' } : { trello_attachment_id: 'att' }] }));
assert.equal(response.status, 200);
assert.equal(response.headers.get('X-Attachment-Preview'), 'unavailable');
assert.match(await response.text(), /Pratinjau tidak tersedia/);
assert.equal(fetches, 1, 'No original download fallback');
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.trello.com/')) return Response.json({ previews: [small] });
  assert.equal(String(url), small.url);
  assert.match(init.headers.Authorization, /^OAuth /);
  return new Response('small thumbnail', { headers: { 'Content-Type': 'image/png' } });
};
const success = await serveAttachmentThumbnail(new Request('https://worker.test/orders/o/attachments/a/image?thumbnail=preview'),
  { TRELLO_API_KEY: 'key', TRELLO_API_TOKEN: 'token' }, 'o', 'a', async (_, path) =>
    ({ ok: true, data: [path.startsWith('/orders?') ? { trello_card_id: 'card' } : { trello_attachment_id: 'att' }] }));
assert.equal(success.status, 200);
assert.equal(await success.text(), 'small thumbnail');
globalThis.fetch = oldFetch;

let options, closed = false, renders = 0;
const elements = new Map();
const context = vm.createContext({
  File, FormData, DataView, Date, Promise, console,
  window: {}, WORKER_URL: 'https://worker.test', _oj: { id: 'order' }, _ojAttachments: [], _ojTimeline: [],
  document: { addEventListener() {}, getElementById: id => elements.get(id), createElement: () => ({
    width: 0, height: 0, getContext: () => ({ drawImage() {} }), toBlob: cb => cb(new Blob(['small'], { type: 'image/png' }))
  }) },
  createImageBitmap: async (_, opt) => { options = opt; return { width: opt.resizeWidth, height: opt.resizeHeight, close() { closed = true; } }; },
  apiForm: async () => {}, api: async () => [], syncTimelineOrderSideData() {}, toast() {},
  renderOrdModal() { renders++; }, _renderOrdActivityLog: () => '',
});
vm.runInContext(fs.readFileSync('frontend/modules/pages/orders-attachments.js', 'utf8'), context);
// Run the actual activity renderer with a status transition, not an empty log stub.
vm.runInContext(fs.readFileSync('frontend/modules/pages/orders-detail-modal.js', 'utf8'), context);
assert.equal(vm.runInContext('canEditOrdBrief(false, false)', context), true, 'Sales brief stays editable after confirmation');
assert.equal(vm.runInContext('canEditOrdBrief(true, true)', context), true, 'Timeline brief is editable');
assert.equal(vm.runInContext('canEditOrdBrief(true, false)', context), false, 'Ledger snapshot stays read-only');
context.esc = value => String(value ?? '');
context.ORD_ST = { confirmed: { label: 'Terkonfirmasi' }, design_in_progress: { label: 'Mulai Desain' } };
context._ojTimeline = [{ status_from: 'confirmed', status_to: 'design_in_progress', user_nama: 'CS', created_at: '2026-09-18T00:00:00Z' }];
const activityHtml = vm.runInContext('_renderOrdActivityLog()', context);
assert.match(activityHtml, /Terkonfirmasi/);
assert.match(activityHtml, /Mulai Desain/);
context._ojTimeline = [{ status_from: 'unknown', status_to: 'revision_requested', catatan: 'Brief revisi', created_at: '2026-09-18T00:00:00Z' }];
assert.match(vm.runInContext('_renderOrdActivityLog()', context), /Brief revisi/);
context._ojTimeline = [];
const bytes = new Uint8Array(24), header = new DataView(bytes.buffer);
header.setUint32(0, 0x89504e47); header.setUint32(4, 0x0d0a1a0a);
header.setUint32(16, 19880); header.setUint32(20, 14561);
context.file = new File([bytes], 'paste.png', { type: 'image/png' });
await vm.runInContext('prepareOrdPastedImage(file, file.name)', context);
assert.equal(options.resizeWidth, 2560);
assert.equal(options.resizeHeight, 1875);
assert.equal(closed, true);
await vm.runInContext('_uploadOrdFiles([file])', context);
assert.equal(renders, 0, 'Uploading must preserve the editor/modal');
context._ojAttachments = [{ id: 'other-order' }];
context.apiForm = async () => { context._oj = { id: 'other' }; };
context.api = async () => [{ id: 'uploaded-to-old' }];
await vm.runInContext('_uploadOrdFiles([file], "order")', context);
assert.equal(context._ojAttachments[0].id, 'other-order', 'Never overwrite a different order after upload');
context._oj = { id: 'order' };
assert.equal(vm.runInContext('orderAttachmentThumbnailUrl({id:"a"})', context), 'https://worker.test/orders/order/attachments/a/image?thumbnail=1');
console.log('Attachment performance checks passed');
