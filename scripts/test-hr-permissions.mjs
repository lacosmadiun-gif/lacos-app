// Uji model izin HR/absensi, validator, tanggal WIB, paginasi PostgREST,
// dan parser data mesin absensi.
//   node scripts/test-hr-permissions.mjs
import assert from 'node:assert/strict';
import {
  attendanceCaps,
  cleanText,
  hasExactPerm,
  hrCaps,
  isIsoDate,
  isMonth,
  isUuid,
  monthBounds,
  parseWibTimestamp,
  sbFetchAll,
  toAmount,
  todayWib,
  wibDayStartUtc,
} from '../worker/modules/hr-common.js';
import { parseAttlog, parseDeviceTime, plausiblePunch } from '../worker/modules/attendance-handler.js';

const u = (permissions, extra = {}) => ({ userId: '11111111-1111-4111-8111-111111111111', permissions, ...extra });

// ── Izin HR: eksak, tidak berjenjang ─────────────────────────────────────
{
  const view = hrCaps(u(['hr:payroll_view']));
  assert.equal(view.payrollView, true);
  assert.equal(view.payrollProcess, false, 'lihat rekap gaji TIDAK berarti boleh kunci & bayar gaji');
  assert.equal(view.sensitive, false);
  assert.equal(view.directory, true);

  const proc = hrCaps(u(['hr:payroll_process']));
  assert.equal(proc.payrollView, true, 'memproses payroll tentu boleh melihatnya');
  assert.equal(proc.employeeManage, false);

  const hrView = hrCaps(u(['hr:view']));
  assert.equal(hrView.view, true);
  assert.equal(hrView.sensitive, false, 'hr:view tidak melihat gaji, KTP, rekening');
  assert.equal(hrView.loanManage, false);

  const legacy = hrCaps(u(['hr']));
  assert.ok(legacy.employeeManage && legacy.payrollProcess && legacy.loanManage, 'kunci modul polos = akses penuh model lama');

  const admin = hrCaps(u(['all']));
  assert.ok(admin.admin && admin.payrollProcess && admin.sensitive);

  const none = hrCaps(u(['dashboard', 'penjualan']));
  assert.equal(none.directory, false);
  assert.equal(none.view, false);
}

// ── Izin absensi: nama role tidak pernah dipakai ─────────────────────────
{
  assert.equal(attendanceCaps(u([], { role: 'cs' })).manage, false, 'role bernama cs tanpa izin tidak lagi jadi admin absensi');
  assert.equal(attendanceCaps(u([], { role: 'cs' })).self, false);
  assert.equal(attendanceCaps(null).manage, false);

  const self = attendanceCaps(u(['absensi:view']));
  assert.equal(self.self, true);
  assert.equal(self.manage, false, 'lihat absensi diri TIDAK berarti kelola absensi semua orang');

  const manage = attendanceCaps(u(['absensi:manage_all']));
  assert.equal(manage.manage, true);
  assert.equal(manage.editClock, false);
  assert.equal(manage.self, true);

  const clock = attendanceCaps(u(['absensi:edit_clock']));
  assert.equal(clock.editClock, true);
  assert.equal(clock.manage, true);

  assert.equal(hasExactPerm(u(['absensi:view']), 'absensi:manage_all'), false);
  assert.equal(hasExactPerm(u(['absensi']), 'absensi:manage_all'), true);

  // absensi:import (CS): impor XLS saja — bukan kelola, bukan absensi diri
  const importer = attendanceCaps(u(['absensi:import']));
  assert.equal(importer.import, true);
  assert.equal(importer.manage, false);
  assert.equal(importer.self, false);
  assert.equal(attendanceCaps(u(['absensi:manage_all'])).import, true, 'pengelola tetap boleh impor');
  assert.equal(attendanceCaps(u(['absensi:view'])).import, false);
  assert.equal(attendanceCaps(u([], { role: 'cs' })).import, false);
}

// ── Validator ────────────────────────────────────────────────────────────
assert.equal(isUuid('11111111-1111-4111-8111-111111111111'), true);
assert.equal(isUuid('1; drop table'), false);
assert.equal(isUuid('eq.1'), false);
assert.equal(isIsoDate('2026-02-28'), true);
assert.equal(isIsoDate('2026-02-31'), false, 'tanggal yang tidak ada di kalender ditolak');
assert.equal(isIsoDate('2026-9-1'), false);
assert.equal(isMonth('2026-09'), true);
assert.equal(isMonth('2026-13'), false);
assert.equal(cleanText('   '), null);
assert.equal(cleanText(' a '), 'a');
assert.equal(cleanText('abcdef', 3), 'abc');
assert.equal(toAmount('-1'), null);
assert.equal(toAmount('abc'), null);
assert.equal(toAmount('0', { allowZero: false }), null);
assert.equal(toAmount('2500000'), 2500000);

// ── Tanggal WIB ──────────────────────────────────────────────────────────
assert.equal(todayWib(Date.parse('2026-09-30T18:00:00Z')), '2026-10-01', '01.00 WIB sudah tanggal baru');
assert.equal(todayWib(Date.parse('2026-09-30T16:59:00Z')), '2026-09-30');
assert.equal(wibDayStartUtc('2026-09-21'), '2026-09-20T17:00:00.000Z');
assert.deepEqual(monthBounds('2026-02'), { from: '2026-02-01', to: '2026-02-28', toExclusive: '2026-03-01' });
assert.equal(parseWibTimestamp('08:15', '2026-09-21'), '2026-09-21T01:15:00.000Z');
assert.equal(parseWibTimestamp('2026-09-21 08:15', null), '2026-09-21T01:15:00.000Z');
assert.equal(parseWibTimestamp('2026-09-21T08:15:00Z', null), '2026-09-21T08:15:00.000Z');
assert.equal(parseWibTimestamp('25:00', '2026-09-21'), null);
assert.equal(parseWibTimestamp('08:15', 'bukan-tanggal'), null);

// ── Waktu dari mesin: tanpa zona dibaca WIB ──────────────────────────────
assert.equal(parseDeviceTime('2026-09-21 07:55:00'), '2026-09-21T00:55:00.000Z');
assert.equal(parseDeviceTime('2026-09-21  07:55:00'), '2026-09-21T00:55:00.000Z', 'spasi ganda tidak merusak');
assert.equal(parseDeviceTime('2026-09-21T07:55:00'), '2026-09-21T00:55:00.000Z', 'isoformat() Python tanpa zona');
assert.equal(parseDeviceTime('2026-09-21T07:55:00+07:00'), '2026-09-21T00:55:00.000Z');
assert.equal(parseDeviceTime('2026-09-21T00:55:00Z'), '2026-09-21T00:55:00.000Z');
assert.equal(parseDeviceTime('bukan waktu'), null);
assert.equal(parseDeviceTime(''), null);

{
  const now = Date.parse('2026-09-30T05:00:00Z');
  assert.equal(plausiblePunch('2026-09-30T05:05:00Z', now), true);
  assert.equal(plausiblePunch('2026-09-30T06:00:00Z', now), false, 'tap di masa depan ditolak');
  assert.equal(plausiblePunch('2025-06-01T00:00:00Z', now), false, 'tap lebih dari ±13 bulan lalu ditolak');

  // Satu baris rusak tidak lagi menggagalkan seluruh batch ADMS
  const body = [
    'ATTLOG\tTotal:4',
    '12\t1\t2026-09-30 07:55:00\t0\t0',
    '13\t1\tbukan-tanggal\t0\t0',
    '14\t1\t2026-10-05 07:55:00\t0\t0',
    'baris-pendek',
    '',
  ].join('\n');
  const { records, rejected, samples } = parseAttlog(body, now);
  assert.equal(records.length, 1);
  assert.equal(records[0].pin, '12');
  assert.equal(records[0].punchTime, '2026-09-30T00:55:00.000Z');
  assert.equal(rejected, 3);
  assert.deepEqual(samples, ['13\t1\tbukan-tanggal\t0\t0', '14\t1\t2026-10-05 07:55:00\t0\t0', 'baris-pendek']);

  // Urutan resmi protokol PUSH: PIN, waktu, status, verify, workcode (+ 2 kolom cadangan)
  const official = parseAttlog('15\t2026-09-30 11:02:11\t1\t15\t0\t0\t0\r\n16\t2026-09-30 07:58\r\n', now);
  assert.equal(official.rejected, 0);
  assert.deepEqual(official.records.map(r => [r.pin, r.punchTime, r.status, r.verify]), [
    ['15', '2026-09-30T04:02:11.000Z', '1', '15'],
    ['16', '2026-09-30T00:58:00.000Z', '0', ''],
  ]);
}

// ── Paginasi PostgREST melewati max_rows ─────────────────────────────────
{
  const all = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
  const calls = [];
  const fake = async (_env, path) => {
    calls.push(path);
    const q = new URL(`http://x${path}`).searchParams;
    const offset = Number(q.get('offset'));
    const page = all.slice(offset, offset + 1000);
    return {
      ok: true,
      data: page,
      headers: new Headers({ 'content-range': `${offset}-${offset + page.length - 1}/${all.length}` }),
    };
  };
  const res = await sbFetchAll(fake, {}, '/attendance_logs?select=id&order=id.asc');
  assert.equal(res.ok, true);
  assert.equal(res.data.length, 2345);
  assert.equal(calls.length, 3);

  // Server membatasi 500 baris per halaman — offset tetap maju sesuai yang diterima
  const small = async (_env, path) => {
    const q = new URL(`http://x${path}`).searchParams;
    const offset = Number(q.get('offset'));
    return { ok: true, data: all.slice(offset, offset + 500), headers: new Headers() };
  };
  const res2 = await sbFetchAll(small, {}, '/attendance_logs?select=id&order=id.asc', { pageSize: 500 });
  assert.equal(res2.data.length, 2345);

  await assert.rejects(() => sbFetchAll(fake, {}, '/attendance_logs?select=id'), /order=/);

  const failing = async () => ({ ok: false, status: 500, data: { message: 'db down' } });
  const res3 = await sbFetchAll(failing, {}, '/x?order=id.asc');
  assert.equal(res3.ok, false);
  assert.equal(res3.error, 'db down');
}

console.log('HR permission, validator, and device parser tests passed.');
