import fs from 'node:fs/promises';

const root = 'd:/Lacos WebApp - Codex';
const html = await fs.readFile(`${root}/frontend/index.html`, 'utf8');

const requiredSignatures = [
  'async function api(',
  'async function loadTimelineOrders(',
  'function rTimeline(',
  'function renderOrdModal(',
];

const missing = requiredSignatures.filter((s) => !html.includes(s));
if (missing.length) {
  console.error(`Runtime sanity failed, missing signatures: ${missing.join(', ')}`);
  process.exit(1);
}

console.log('smoke-runtime-sanity: OK');

