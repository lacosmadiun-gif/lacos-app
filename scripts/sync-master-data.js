/**
 * sync-master-data.js
 *
 * Salin master data dari production Supabase ke local Supabase.
 * Tables: suppliers, customers, materials, products, accounts
 *
 * Usage:
 *   PROD_KEY=<service_role_key> node scripts/sync-master-data.js
 *
 * PROD_KEY bisa dilihat di:
 *   Supabase Dashboard → Project Settings → API → service_role (secret)
 */

const http  = require('http');
const https = require('https');

const PROD_URL  = 'https://bliujbwzqyhiedqmcdnl.supabase.co';
const PROD_KEY  = process.env.PROD_KEY;
const LOCAL_URL = process.env.LOCAL_URL || 'http://127.0.0.1:54321';
const LOCAL_KEY = process.env.LOCAL_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

if (!PROD_KEY) {
  console.error('\n✗ PROD_KEY belum di-set.');
  console.error('  Jalankan dengan:');
  console.error('  $env:PROD_KEY="<service_role_key>"; node scripts/sync-master-data.js\n');
  console.error('  PROD_KEY ada di: Supabase Dashboard → Project Settings → API → service_role\n');
  process.exit(1);
}

const TABLES = ['suppliers', 'customers', 'materials', 'products', 'accounts'];

function request(baseUrl, apiKey, path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const url  = new URL(baseUrl + path);
    const lib  = url.protocol === 'https:' ? https : http;
    const opts = {
      hostname: url.hostname,
      port    : url.port || (url.protocol === 'https:' ? 443 : 80),
      path    : url.pathname + url.search,
      method,
      headers : {
        'apikey'       : apiKey,
        'Authorization': 'Bearer ' + apiKey,
        'Content-Type' : 'application/json',
        'Prefer'       : method === 'GET' ? 'count=exact' : 'resolution=merge-duplicates,return=minimal',
      },
    };
    const req = lib.request(opts, res => {
      let b = '';
      res.on('data', d => b += d);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, range: res.headers['content-range'], data: JSON.parse(b) }); }
        catch { resolve({ status: res.statusCode, range: res.headers['content-range'], data: b }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function fetchAll(baseUrl, apiKey, table) {
  const rows  = [];
  const limit = 500;
  let   offset = 0;
  while (true) {
    const { status, data } = await request(baseUrl, apiKey,
      `/rest/v1/${table}?select=*&limit=${limit}&offset=${offset}&order=created_at`);
    if (status !== 200 && status !== 206) throw new Error(`HTTP ${status} on ${table}`);
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < limit) break;
    offset += limit;
  }
  return rows;
}

async function deleteAll(table) {
  // suppliers has FK from purchases — clear dependents first
  if (table === 'suppliers') {
    const deps = ['goods_receipt_items','goods_receipts','purchase_items','hutang_payments','hutang','purchases'];
    for (const dep of deps) {
      await request(LOCAL_URL, LOCAL_KEY,
        `/rest/v1/${dep}?id=neq.00000000-0000-0000-0000-000000000000`, 'DELETE');
    }
  }
  const { status } = await request(LOCAL_URL, LOCAL_KEY,
    `/rest/v1/${table}?id=neq.00000000-0000-0000-0000-000000000000`, 'DELETE');
  if (status !== 204 && status !== 200) throw new Error(`DELETE HTTP ${status} on ${table}`);
}

async function insertBatch(table, rows, batchSize = 100) {
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const { status, data } = await request(LOCAL_URL, LOCAL_KEY,
      `/rest/v1/${table}`, 'POST', batch);
    if (status !== 201 && status !== 204) {
      const msg = typeof data === 'string' ? data : JSON.stringify(data);
      throw new Error(`INSERT HTTP ${status}: ${msg.substring(0, 200)}`);
    }
  }
}

(async () => {
  console.log(`\nProduction: ${PROD_URL}`);
  console.log(`Local:      ${LOCAL_URL}\n`);

  for (const table of TABLES) {
    process.stdout.write(`  ${table.padEnd(15)} fetch... `);
    let rows;
    try {
      rows = await fetchAll(PROD_URL, PROD_KEY, table);
      process.stdout.write(`${rows.length} rows → clear... `);
    } catch (e) {
      console.log(`✗ fetch error: ${e.message}`); continue;
    }

    try {
      await deleteAll(table);
      process.stdout.write(`insert... `);
    } catch (e) {
      console.log(`✗ clear error: ${e.message}`); continue;
    }

    try {
      await insertBatch(table, rows);
      console.log('✓');
    } catch (e) {
      console.log(`✗ insert error: ${e.message}`);
    }
  }

  console.log('\n✓ Sync selesai.\n');
})();
