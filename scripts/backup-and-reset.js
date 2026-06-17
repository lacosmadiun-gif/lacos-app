/**
 * backup-and-reset.js
 *
 * Export semua data transaksi ke JSON, lalu truncate untuk fresh start.
 *
 * Usage:
 *   node scripts/backup-and-reset.js backup   <- export data ke backup/
 *   node scripts/backup-and-reset.js reset    <- truncate tables (perlu backup dulu)
 *   node scripts/backup-and-reset.js both     <- backup lalu langsung reset
 *
 * Untuk production, ganti URL dan KEY di bawah (atau set env var).
 */

const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');

// ── CONFIG ─────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_KEY = process.env.SUPABASE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const BACKUP_DIR = path.join(__dirname, '..', 'backup', 'april-mei-2026');

// Tables yang di-backup & reset (data transaksi — bukan master data)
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

// ── HTTP HELPER ────────────────────────────────────────────────────────────
function sbGet(path) {
  return new Promise((resolve, reject) => {
    const url   = new URL(SUPABASE_URL + path);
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

function sbDelete(table) {
  return new Promise((resolve, reject) => {
    const url  = new URL(SUPABASE_URL + '/rest/v1/' + table + '?id=neq.00000000-0000-0000-0000-000000000000');
    const lib  = url.protocol === 'https:' ? https : http;
    const opts = {
      hostname : url.hostname,
      port     : url.port || (url.protocol === 'https:' ? 443 : 80),
      path     : url.pathname + url.search,
      method   : 'DELETE',
      headers  : {
        'apikey'       : SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY,
        'Prefer'       : 'return=minimal',
      },
    };
    const req = lib.request(opts, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

// ── FETCH ALL ROWS (paginated) ─────────────────────────────────────────────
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

// ── BACKUP ─────────────────────────────────────────────────────────────────
async function runBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  const manifest = { created_at: new Date().toISOString(), tables: {} };
  console.log(`\nBackup → ${BACKUP_DIR}\n`);

  for (const table of TRANSACTION_TABLES) {
    process.stdout.write(`  ${table.padEnd(30)} `);
    try {
      const rows = await fetchAll(table);
      const file = path.join(BACKUP_DIR, table + '.json');
      fs.writeFileSync(file, JSON.stringify(rows, null, 2));
      manifest.tables[table] = rows.length;
      console.log(`${rows.length} rows`);
    } catch (e) {
      console.log(`ERROR: ${e.message}`);
      manifest.tables[table] = 'ERROR';
    }
  }

  fs.writeFileSync(path.join(BACKUP_DIR, '_manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\n✓ Manifest: ${path.join(BACKUP_DIR, '_manifest.json')}`);
}

// ── RESET ──────────────────────────────────────────────────────────────────
async function runReset() {
  const manifestPath = path.join(BACKUP_DIR, '_manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error('\n✗ Backup manifest tidak ditemukan. Jalankan backup dulu!\n');
    process.exit(1);
  }

  console.log('\nReset tables (delete all rows)...\n');
  console.log('Menghapus dalam urutan yang aman (child tables dulu)...\n');

  // Urutan penting: hapus child tables dulu, baru parent
  const deleteOrder = [
    'journal_lines',
    'journal_entries',
    'order_payments',
    'order_items',
    'order_attachments',
    'order_stage_deadlines',
    'orders',
    'goods_receipt_items',
    'goods_receipts',
    'purchase_items',
    'hutang_payments',
    'hutang',
    'purchases',
    'inflow',
    'outflow',
    'account_transfers',
    'stok_mutasi',
    'closed_periods',
    'staff_tasks',
  ];

  for (const table of deleteOrder) {
    process.stdout.write(`  DELETE ${table.padEnd(28)} `);
    try {
      const { status } = await sbDelete(table);
      if (status === 204 || status === 200) {
        console.log('✓');
      } else {
        console.log(`HTTP ${status}`);
      }
    } catch (e) {
      console.log(`ERROR: ${e.message}`);
    }
  }

  // Reset saldo_awal semua akun ke 0 (biar neraca mulai dari nol)
  console.log('\n  Reset account saldo_awal ke 0...');
  await new Promise((resolve, reject) => {
    const url = new URL(SUPABASE_URL + '/rest/v1/accounts?id=neq.00000000-0000-0000-0000-000000000000');
    const lib = url.protocol === 'https:' ? https : http;
    const body = JSON.stringify({ saldo_awal: 0 });
    const req  = lib.request({
      hostname: url.hostname,
      port    : url.port || (url.protocol === 'https:' ? 443 : 80),
      path    : url.pathname + url.search,
      method  : 'PATCH',
      headers : {
        'apikey'        : SUPABASE_KEY,
        'Authorization' : 'Bearer ' + SUPABASE_KEY,
        'Content-Type'  : 'application/json',
        'Prefer'        : 'return=minimal',
      },
    }, res => {
      res.resume();
      res.on('end', resolve);
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
  console.log('  ✓ saldo_awal semua akun → 0');

  console.log('\n✓ Reset selesai. Database siap untuk data demo.\n');
}

// ── MAIN ───────────────────────────────────────────────────────────────────
(async () => {
  const cmd = process.argv[2];
  if (!cmd || !['backup', 'reset', 'both'].includes(cmd)) {
    console.log('\nUsage:');
    console.log('  node scripts/backup-and-reset.js backup');
    console.log('  node scripts/backup-and-reset.js reset');
    console.log('  node scripts/backup-and-reset.js both\n');
    process.exit(0);
  }

  console.log(`Supabase: ${SUPABASE_URL}`);

  if (cmd === 'backup' || cmd === 'both') await runBackup();
  if (cmd === 'reset'  || cmd === 'both') await runReset();
})();
