import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await fs.readFile(path.join(root, 'frontend', 'index.html'), 'utf8');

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

