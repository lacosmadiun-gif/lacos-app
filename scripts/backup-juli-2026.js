/**
 * backup-juli-2026.js
 *
 * Export seluruh data transaksi ke folder backup/juli-2026/ (JSON format).
 *
 * Usage:
 *   node scripts/backup-juli-2026.js
 *
 * Untuk production, set env var:
 *   SUPABASE_URL="https://xxx.supabase.co" SUPABASE_KEY="service_role_key" node scripts/backup-juli-2026.js
 */

const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_KEY = process.env.SUPABASE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const BACKUP_DIR = path.join(__dirname, '..', 'backup', 'juli-2026');

const TRANSACTION_TABLES = [
  'journal_entries',
  'journal_lines',
  'orders',
  'order_items',
  'order_payments',
  'order_attachments',
  'order_stage_deadlines',
  'purchases',
  'purchase_items',
  'goods_receipts',
  'goods_receipt_items',
  'hutang',
  'hutang_payments',
  'inflow',
  'outflow',
  'account_transfers',
  'stok_mutasi',
  'closed_periods',
  'staff_tasks',
];

function sbGet(apiPath) {
  return new Promise((resolve, reject) => {
    const url   = new URL(SUPABASE_URL + apiPath);
    const lib   = url.protocol === 'https:' ? https : http;
    const opts  = {
      hostname : url.hostname,
      port     : url.port || (url.protocol === 'https:' ? 443 : 80),
      path     : url.pathname + url.search,
      method   : 'GET',
      headers  : {
        'apikey'       : SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY,
        'Prefer'       : 'count=exact',
      },
    };
    const req = lib.request(opts, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(body) }); }
        catch (e) { resolve({ status: res.statusCode, data: body }); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function fetchAll(table) {
  const rows  = [];
  const limit = 1000;
  let   offset = 0;

  while (true) {
    const { status, data } = await sbGet(
      `/rest/v1/${table}?select=*&limit=${limit}&offset=${offset}&order=id`
    );
    if (status !== 200 && status !== 206) {
      console.warn(`  ⚠ ${table}: HTTP ${status}`);
      break;
    }
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < limit) break;
    offset += limit;
  }
  return rows;
}

(async () => {
  console.log(`==================================================`);
  console.log(`BACKUP DATA TRANSAKSI JULI 2026`);
  console.log(`Supabase Target: ${SUPABASE_URL}`);
  console.log(`Folder Tujuan  : ${BACKUP_DIR}`);
  console.log(`==================================================\n`);

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const manifest = { created_at: new Date().toISOString(), supabase_url: SUPABASE_URL, tables: {} };

  for (const table of TRANSACTION_TABLES) {
    process.stdout.write(`  Exporting ${table.padEnd(25)} ... `);
    try {
      const rows = await fetchAll(table);
      const file = path.join(BACKUP_DIR, table + '.json');
      fs.writeFileSync(file, JSON.stringify(rows, null, 2));
      manifest.tables[table] = rows.length;
      console.log(`${rows.length} baris`);
    } catch (e) {
      console.log(`ERROR: ${e.message}`);
      manifest.tables[table] = 'ERROR';
    }
  }

  fs.writeFileSync(path.join(BACKUP_DIR, '_manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\n✓ Backup selesai! File tersimpan di: ${BACKUP_DIR}`);
  console.log(`✓ Manifest file: ${path.join(BACKUP_DIR, '_manifest.json')}\n`);
})();
