/**
 * restore-backup.js
 *
 * Restore data dari folder backup ke Supabase (local atau production).
 *
 * Usage:
 *   node scripts/restore-backup.js <backup-folder-name>
 *
 * Contoh:
 *   node scripts/restore-backup.js april-mei-2026
 *
 * Untuk production:
 *   SUPABASE_URL=https://xxx.supabase.co SUPABASE_KEY=<service_role_key> \
 *   node scripts/restore-backup.js april-mei-2026
 */

const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_KEY = process.env.SUPABASE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const backupName = process.argv[2];
if (!backupName) {
  console.error('\nUsage: node scripts/restore-backup.js <backup-folder-name>');
  console.error('Contoh: node scripts/restore-backup.js april-mei-2026\n');
  process.exit(1);
}

const BACKUP_DIR = path.join(__dirname, '..', 'backup', backupName);
if (!fs.existsSync(BACKUP_DIR)) {
  console.error(`\n✗ Folder backup tidak ditemukan: ${BACKUP_DIR}\n`);
  process.exit(1);
}

const manifestPath = path.join(BACKUP_DIR, '_manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error(`\n✗ _manifest.json tidak ditemukan di ${BACKUP_DIR}\n`);
  process.exit(1);
}

function sbPost(tablePath, rows) {
  return new Promise((resolve, reject) => {
    if (!rows.length) { resolve({ status: 204 }); return; }
    const url  = new URL(SUPABASE_URL + '/rest/v1/' + tablePath);
    const lib  = url.protocol === 'https:' ? https : http;
    const body = JSON.stringify(rows);
    const req  = lib.request({
      hostname: url.hostname,
      port    : url.port || (url.protocol === 'https:' ? 443 : 80),
      path    : url.pathname,
      method  : 'POST',
      headers : {
        'apikey'        : SUPABASE_KEY,
        'Authorization' : 'Bearer ' + SUPABASE_KEY,
        'Content-Type'  : 'application/json',
        'Prefer'        : 'resolution=merge-duplicates,return=minimal',
      },
    }, res => {
      let b = '';
      res.on('data', d => b += d);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function insertBatch(table, rows, batchSize = 200) {
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const { status, body } = await sbPost(table, batch);
    if (status !== 201 && status !== 204) {
      throw new Error(`HTTP ${status}: ${body?.substring(0, 200)}`);
    }
  }
}

// Urutan insert: parent tables dulu, lalu child
const RESTORE_ORDER = [
  'journal_entries',
  'journal_lines',
  'orders',
  'order_items',
  'order_payments',
  'order_attachments',
  'order_stage_deadlines',
  'purchases',
  'purchase_items',
  'hutang',
  'hutang_payments',
  'goods_receipts',
  'goods_receipt_items',
  'inflow',
  'outflow',
  'account_transfers',
  'stok_mutasi',
  'closed_periods',
  'staff_tasks',
];

(async () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  console.log(`\nRestore dari: ${BACKUP_DIR}`);
  console.log(`Dibuat: ${manifest.created_at}`);
  console.log(`Supabase: ${SUPABASE_URL}\n`);

  for (const table of RESTORE_ORDER) {
    const file = path.join(BACKUP_DIR, table + '.json');
    if (!fs.existsSync(file)) {
      console.log(`  ${table.padEnd(30)} SKIP (file tidak ada)`);
      continue;
    }
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    process.stdout.write(`  ${table.padEnd(30)} ${rows.length} rows... `);
    if (rows.length === 0) { console.log('skip (kosong)'); continue; }
    try {
      await insertBatch(table, rows);
      console.log('✓');
    } catch (e) {
      console.log(`✗ ERROR: ${e.message}`);
    }
  }

  console.log('\n✓ Restore selesai.\n');
})();
