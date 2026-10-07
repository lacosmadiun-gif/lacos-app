import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const source = await readFile(resolve(root, 'frontend/styles/_core.css'), 'utf8');
const output = resolve(root, 'crm/tokens.css');

function block(selector) {
  const start = source.indexOf(selector);
  if (start < 0) throw new Error(`${selector} not found in ERP stylesheet`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unclosed ${selector} block`);
}

const css = `/* Generated from frontend/styles/_core.css by crm/tools/sync-erp-tokens.mjs. */\n${block(':root {')}\n${block('body.light {')}\n`;
if (process.argv.includes('--check')) {
  const current = await readFile(output, 'utf8').catch(() => '');
  if (current !== css) { console.error('CRM ERP tokens are out of sync. Run: node crm/tools/sync-erp-tokens.mjs'); process.exitCode = 1; }
  else console.log('CRM ERP tokens match frontend/styles/_core.css');
} else {
  await writeFile(output, css);
  console.log('CRM ERP tokens synchronized');
}
