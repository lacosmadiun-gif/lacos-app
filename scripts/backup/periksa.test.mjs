import test from 'node:test';
import assert from 'node:assert/strict';
import { bacaCopy, sqlHitung, bacaHasil, bandingkan, bandingkanHasil, cekTabel, saringPublic, saringPeran, ringkas } from './periksa.mjs';

// Potongan data.sql sintetis dengan bentuk keluaran `supabase db dump --data-only --use-copy`.
const DATA = [
  '\\restrict abc123',
  'SET session_replication_role = replica;',
  'SELECT pg_catalog.set_config(\'search_path\', \'\', false);',
  'COPY "auth"."users" ("instance_id", "id", "email") FROM stdin;',
  '00000000-0000-0000-0000-000000000000\tu-1\ta@contoh.test',
  '00000000-0000-0000-0000-000000000000\tu-2\tb@contoh.test',
  '\\.',
  'COPY "public"."orders" ("id", "catatan") FROM stdin;',
  'o-1\tbaris satu\\nbaris dua',
  'o-2\t\\\\.',            // nilai "\." di data — bukan penutup blok
  'o-3\t',
  '\\.',
  'COPY public.kosong (id) FROM stdin;',
  '\\.',
  'COPY "public"."journal_lines" ("id", "debit", "kredit") FROM stdin;',
  'j-1\t1000\t0',
  'j-2\t0\t1000',
  '\\.',
  'COPY "public"."Tabel ""Aneh""" ("id") FROM stdin;',
  'x-1',
  '\\.',
  'SELECT pg_catalog.setval(\'"auth"."refresh_tokens_id_seq"\', 9, true);',
  'SELECT pg_catalog.setval(\'"public"."nomor_seq"\', 42, true);',
  '\\unrestrict abc123',
  '',
].join('\n');

test('bacaCopy: hitung baris per blok, termasuk nilai "\\." dan tabel kosong', () => {
  const d = bacaCopy(DATA);
  assert.deepEqual([...d.keys()], ['auth.users', 'public.orders', 'public.kosong', 'public.journal_lines', 'public.Tabel "Aneh"']);
  assert.equal(d.get('auth.users').baris, 2);
  assert.equal(d.get('public.orders').baris, 3);
  assert.equal(d.get('public.kosong').baris, 0);
  assert.equal(d.get('public.kosong').ident, '"public"."kosong"');
  assert.equal(d.get('public.Tabel "Aneh"').ident, '"public"."Tabel ""Aneh"""');
});

test('bacaCopy: dump terpotong di tengah blok → error, bukan hitungan separuh', () => {
  const terpotong = DATA.slice(0, DATA.indexOf('o-3'));
  assert.throws(() => bacaCopy(terpotong), /public\.orders tidak ditutup/);
});

test('sqlHitung: satu kueri per tabel + cek jurnal seimbang, identifier dikutip', () => {
  const sql = sqlHitung(bacaCopy(DATA));
  assert.match(sql, /select 'public\.orders', count\(\*\)::text from "public"\."orders"/);
  assert.match(sql, /select 'public\.Tabel "Aneh"', count\(\*\)::text from "public"\."Tabel ""Aneh"""/);
  assert.match(sql, /'cek:jurnal_seimbang'/);
  assert.equal(sql.match(/union all/g).length, 5);
  assert.match(sqlHitung(bacaCopy(DATA), { checksum: true }), /md5\(coalesce\(string_agg\(x::text, E'\\n' order by x::text\), ''\)\) from "public"\."orders" x/);
});

test('bandingkan: cocok, selisih baris, tabel hilang, cek gagal', () => {
  const d = bacaCopy(DATA);
  const cocok = bacaHasil('auth.users|2\npublic.orders|3\npublic.kosong|0\npublic.journal_lines|2\npublic.Tabel "Aneh"|1\ncek:jurnal_seimbang|1\n');
  assert.deepEqual(bandingkan(d, cocok), []);
  const rusak = bacaHasil('auth.users|2\npublic.orders|2\npublic.journal_lines|2\npublic.Tabel "Aneh"|1\ncek:jurnal_seimbang|0\n');
  assert.deepEqual(bandingkan(d, rusak), [
    'public.orders: dump 3 baris, DB pulihan 2',
    'public.kosong: tidak terhitung di DB pulihan',
    'jurnal_seimbang gagal',
  ]);
});

test('bandingkanHasil: checksum sumber vs pulihan harus identik', () => {
  const a = bacaHasil('public.orders|aaa\npublic.kosong|d41d\n');
  assert.deepEqual(bandingkanHasil(a, bacaHasil('public.orders|aaa\npublic.kosong|d41d\n')), []);
  assert.deepEqual(bandingkanHasil(a, bacaHasil('public.orders|bbb\n')), ['public.orders: aaa ≠ bbb', 'public.kosong: d41d ≠ (tidak ada)']);
});

test('cekTabel: tabel produksi yang tidak ikut di dump ditandai', () => {
  const d = bacaCopy(DATA);
  assert.deepEqual(cekTabel(d, 'public.orders\npublic.kosong\npublic.hutang\n\n'), ['public.hutang']);
});

test('saringPublic: data auth & setval non-public dibuang, sisanya utuh', () => {
  const s = saringPublic(DATA);
  assert.ok(!s.includes('auth"."users'));
  assert.ok(!s.includes('refresh_tokens_id_seq'));
  assert.ok(s.includes('"public"."nomor_seq"'));
  assert.ok(s.includes('\\restrict abc123') && s.includes('\\unrestrict abc123'));
  assert.deepEqual([...bacaCopy(s).keys()], ['public.orders', 'public.kosong', 'public.journal_lines', 'public.Tabel "Aneh"']);
  assert.equal(bacaCopy(s).get('public.orders').baris, 3);
});

test('saringPeran: hanya peran buatan sendiri yang dipulihkan', () => {
  // Bentuk keluaran `supabase db dump --role-only` (pg_dumpall --roles-only --quote-all-identifiers).
  const roles = [
    'SET default_transaction_read_only = off;',
    '-- CREATE ROLE "authenticated";',
    'CREATE ROLE "anon";',
    'ALTER ROLE "anon" WITH INHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOBYPASSRLS;',
    'CREATE ROLE "pembaca_laporan";',
    'ALTER ROLE "pembaca_laporan" WITH INHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOBYPASSRLS;',
    'ALTER ROLE "supabase_admin" SET "log_min_messages" TO \'fatal\';',
    'ALTER ROLE "supabase_etl_admin" WITH REPLICATION;',
    'ALTER ROLE "peran_lama" SET "statement_timeout" TO \'1min\';',
    'GRANT "anon" TO "authenticator" WITH INHERIT TRUE GRANTED BY "supabase_admin";',
    'GRANT "postgres" TO "cli_login_postgres" WITH INHERIT FALSE GRANTED BY "supabase_admin";',
    'GRANT "pembaca_laporan" TO "authenticator" WITH INHERIT TRUE GRANTED BY "postgres";',
    'GRANT SET ON PARAMETER "log_min_messages" TO "postgres";',
    'GRANT SET ON PARAMETER "app.cabang" TO "pembaca_laporan", "anon";',
  ].join('\n');
  assert.deepEqual(saringPeran(roles, new Set(['peran_lama'])).split('\n'), [
    'SET default_transaction_read_only = off;',
    '-- CREATE ROLE "authenticated";',
    'CREATE ROLE "pembaca_laporan";',
    'ALTER ROLE "pembaca_laporan" WITH INHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOBYPASSRLS;',
    'GRANT "pembaca_laporan" TO "authenticator" WITH INHERIT TRUE;',
    'GRANT SET ON PARAMETER "app.cabang" TO "pembaca_laporan", "anon";',
  ]);
});

test('ringkas: total, per skema, akun login', () => {
  assert.equal(ringkas(bacaCopy(DATA)), '5 tabel, 8 baris\n  auth: 1 tabel, 2 baris\n  public: 4 tabel, 6 baris\nakun login (auth.users): 2');
});
