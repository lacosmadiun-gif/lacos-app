import test from 'node:test';
import assert from 'node:assert/strict';
import { bacaTokenRclone } from './token-rclone.mjs';

// Token sintetis — bukan token sungguhan.
const TOKEN = { access_token: 'ya29.uji', token_type: 'Bearer', refresh_token: '1//0g-uji', expiry: '2026-10-28T15:20:00.1234567+07:00', expires_in: 3599 };
// Format rclone baru: base64 tanpa padding dari configmap {"token": "<JSON token>"}.
const BARU = Buffer.from(JSON.stringify({ token: JSON.stringify(TOKEN) })).toString('base64').replace(/=+$/, '');

test('format baru (base64) — persis seperti tampil di PowerShell', () => {
  assert.deepEqual(bacaTokenRclone(BARU), TOKEN);
});

test('format baru dengan teks pembungkus dan baris patah', () => {
  const tempel = `Paste the following into your remote machine --->\n${BARU.slice(0, 60)}\n${BARU.slice(60)}\n<---End paste`;
  assert.deepEqual(bacaTokenRclone(tempel), TOKEN);
});

test('format lama (JSON) termasuk yang patah barisnya', () => {
  const json = JSON.stringify(TOKEN);
  assert.deepEqual(bacaTokenRclone(json), TOKEN);
  assert.deepEqual(bacaTokenRclone(`--->${json.slice(0, 30)}\r\n${json.slice(30)}<---End paste`), TOKEN);
});

test('isian salah ditolak dengan alasan yang jelas', () => {
  assert.throws(() => bacaTokenRclone(''), /kosong/);
  assert.throws(() => bacaTokenRclone('postgresql://postgres.x:y@host:5432/postgres'), /bukan JSON dan bukan kode base64/);
  assert.throws(() => bacaTokenRclone('{"access_token":"x"}'), /tidak ada refresh_token \(kunci yang terbaca: access_token\)/);
  assert.throws(() => bacaTokenRclone('{"access_token":"x",'), /bukan JSON utuh/);
  const tanpaToken = Buffer.from(JSON.stringify({ scope: 'drive.file' })).toString('base64');
  assert.throws(() => bacaTokenRclone(tanpaToken), /kunci yang terbaca: scope/);
});
