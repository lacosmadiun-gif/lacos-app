# -*- coding: utf-8 -*-
"""
Diagnosa mesin absensi ZKTeco lewat port 4370 — HANYA MEMBACA.

Mengapa ada: pyzk get_attendance() mengembalikan 0 baris padahal ekspor USB mesin berisi
data. get_attendance() berhenti di `if self.records == 0`, jadi skrip ini memanggil
read_with_buffer(CMD_ATTLOG_RRQ) langsung, lalu membaca ulang buffer yang sama dengan
pembaca chunk sendiri (read_full) dan mengurai record-nya.

Perintah yang dikirim ke mesin hanya perintah baca (CONNECT/AUTH, GET_VERSION, GET_TIME,
GET_FREE_SIZES, OPTIONS_RRQ, buffered read ATTLOG/USER, FREE_DATA untuk melepas buffer baca,
EXIT). TIDAK ADA clear/delete/disable/enable/restart/set.

    python scripts/absensi/diagnosa-mesin.py [IP] [--port 4370] [--key 0] [--hanya tcp|udp]

Hasil: data/absensi-mesin/diagnosa-<YYYY-MM-DD-HHMM>.json (+ .bin buffer mentah). Folder itu
di-.gitignore — isinya nama dan jam kerja karyawan.
"""

import argparse
import binascii
import collections
import json
import os
import sys
import time
import traceback
from datetime import datetime, timedelta, timezone
from struct import pack, unpack

from zk import ZK, const

WIB = timezone(timedelta(hours=7))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(REPO, 'data', 'absensi-mesin')

# Kunci CMD_OPTIONS_RRQ yang dikenal di firmware ZK; yang tidak dikenal mesin dijawab error.
OPTION_KEYS = [
    '~SerialNumber', '~Platform', '~DeviceName', '~OEMVendor', '~ProductTime', '~OS',
    '~ZKFPVersion', 'ZKFaceVersion', '~ExtendFmt', '~UserExtFmt', 'FaceFunOn',
    'CompatOldFirmware', '~IsOnlyRFMachine', '~MaxAttLogCount', '~MaxUserCount',
    '~MaxUserFingerCount', '~PIN2Width', '~SSR', 'WorkCode', 'AttLogExtendFormat',
    'IPAddress', 'NetMask', 'GATEIPAddress', 'MAC', 'DeviceID',
]

# Nama kolom CMD_GET_FREE_SIZES (20 int pertama) menurut pyzk read_sizes().
FREE_SIZE_NAMES = {4: 'users', 6: 'fingers', 8: 'records', 10: 'dummy', 12: 'cards',
                   14: 'fingers_cap', 15: 'users_cap', 16: 'rec_cap', 17: 'fingers_av',
                   18: 'users_av', 19: 'rec_av'}

# Pembacaan chunk diminta sebesar ini; mesin boleh menjawab lebih pendek (mesin kantor: 4096).
CHUNK_REQUEST = 0xFFC0


def log(msg):
    print(f'  {msg}', flush=True)


def hx(b, n=64):
    return binascii.hexlify(bytes(b[:n])).decode() if b else ''


def err(e):
    return f'{type(e).__name__}: {e}'


def step(out, name, fn):
    """Jalankan satu langkah baca; kegagalannya dicatat, langkah berikutnya tetap jalan."""
    log(f'{name} …')
    t0 = time.monotonic()
    try:
        out[name] = fn()
    except Exception as e:
        out[name] = {'error': err(e), 'trace': traceback.format_exc(limit=3)}
        log(f'{name} GAGAL: {err(e)}')
    out.setdefault('_ms', {})[name] = round((time.monotonic() - t0) * 1000)


def raw(conn, command, command_string=b'', size=1024):
    """__send_command pyzk tanpa efek samping (_clear_error dsb.) → (status, kode, data)."""
    res = conn._ZK__send_command(command, command_string, size)
    return res.get('status'), res.get('code'), bytes(conn._ZK__data or b'')


def read_option(conn, key):
    ok, code, data = raw(conn, const.CMD_OPTIONS_RRQ, key.encode() + b'\x00')
    if not ok:
        return {'ok': False, 'code': code}
    return data.split(b'\x00')[0].decode(errors='replace')


def free_sizes(conn):
    ok, code, data = raw(conn, const.CMD_GET_FREE_SIZES)
    out = {'ok': ok, 'code': code, 'len': len(data), 'hex': hx(data, 256)}
    if len(data) >= 80:
        ints = list(unpack('<20i', data[:80]))
        out['ints'] = ints
        out['named'] = {name: ints[i] for i, name in FREE_SIZE_NAMES.items()}
    return out


def save(data, path):
    with open(path, 'wb') as fh:
        fh.write(data)
    return os.path.relpath(path, REPO)


def pyzk_rwb(conn, command, fct, path):
    """read_with_buffer pyzk apa adanya — dipanggil walau records == 0."""
    data, size = conn.read_with_buffer(command, fct)
    data = bytes(data or b'')
    out = {'size_reported': size, 'len': len(data), 'first64_hex': hx(data, 64)}
    if len(data) >= 4:
        out['header_total_size'] = unpack('<I', data[:4])[0]
    if data:
        out['saved'] = save(data, path)
    return out


def read_full(conn, command, fct=0):
    """
    Buffered read (1503 + 1504) yang maju sebesar data yang BENAR-BENAR diterima.
    pyzk maju sebesar yang DIMINTA, jadi kalau mesin menjawab chunk lebih pendek,
    sisanya hilang tanpa error.
    """
    ok, code, d = raw(conn, 1503, pack('<bhii', 1, command, fct, 0))
    if not ok:
        raise RuntimeError(f'1503 ditolak (kode {code})')
    if code == const.CMD_DATA:
        return d, {'mode': 'inline', 'len': len(d)}
    size = unpack('<I', d[1:5])[0]
    buf = bytearray()
    lens = collections.Counter()
    while len(buf) < size:
        part = conn._ZK__read_chunk(len(buf), min(CHUNK_REQUEST, size - len(buf))) or b''
        if not part:
            raise RuntimeError(f'chunk kosong di offset {len(buf)} dari {size}')
        lens[len(part)] += 1
        buf += part
    conn.free_data()
    return bytes(buf), {'mode': 'chunked', 'announced': size, 'len': len(buf),
                        'chunk_lens': {str(k): v for k, v in sorted(lens.items())}}


def decode_time(t):
    """Sama dengan zkemsdk DecodeTime / pyzk __decode_time."""
    second = t % 60; t //= 60
    minute = t % 60; t //= 60
    hour = t % 24; t //= 24
    day = t % 31 + 1; t //= 31
    month = t % 12 + 1; t //= 12
    return datetime(t + 2000, month, day, hour, minute, second)


def parse_attlog_22(data):
    """
    Record 22 byte (tidak dikenal pyzk 0.9 — ia hanya mengenal 8, 16, 40):
      uid u16 | PIN ascii 10 | verify u8 | waktu u32 (DecodeTime) | status tombol u8 | workcode u32
    """
    total = unpack('<I', data[:4])[0]
    body = data[4:4 + total]
    if total % 22:
        raise ValueError(f'total {total} bukan kelipatan 22')
    rows = []
    for i in range(0, total, 22):
        uid, pin, verify, ts, punch, workcode = unpack('<H10sBIBI', body[i:i + 22])
        rows.append({'uid': uid, 'pin': pin.split(b'\x00')[0].decode('ascii', 'replace'),
                     'verify': verify, 'time': decode_time(ts), 'punch': punch, 'workcode': workcode})
    return rows


def parse_users_72(data):
    total = unpack('<I', data[:4])[0]
    body = data[4:4 + total]
    users = []
    for i in range(0, total - 71, 72):
        uid, priv, _pw, name, card, _grp, user_id = unpack('<HB8s24sIx7sx24s', body[i:i + 72])
        user_id = user_id.split(b'\x00')[0].decode('ascii', 'replace')
        if not uid and not user_id:
            continue  # slot kosong
        users.append({'uid': uid, 'user_id': user_id, 'privilege': priv, 'card': card,
                      'name': name.split(b'\x00')[0].decode('latin-1').strip()})
    return users


def summarize(rows, users):
    if not rows:
        return {'count': 0}
    times = [r['time'] for r in rows]
    pins = collections.Counter(r['pin'] for r in rows)
    pairs = collections.Counter((r['uid'], r['pin']) for r in rows)
    return {
        'count': len(rows),
        'first': min(times).isoformat(), 'last': max(times).isoformat(),
        'chronological': all(a <= b for a, b in zip(times, times[1:])),
        'per_month': dict(sorted(collections.Counter(t.strftime('%Y-%m') for t in times).items())),
        'per_hour': {str(k): v for k, v in sorted(collections.Counter(t.hour for t in times).items())},
        'verify': {str(k): v for k, v in sorted(collections.Counter(r['verify'] for r in rows).items())},
        'punch': {str(k): v for k, v in sorted(collections.Counter(r['punch'] for r in rows).items())},
        'workcode_nonzero': sum(1 for r in rows if r['workcode']),
        'per_pin': dict(sorted(pins.items(), key=lambda x: (len(x[0]), x[0]))),
        # uid internal mesin dengan lebih dari satu PIN = PIN pernah diganti/dipakai ulang.
        'uid_pin_pairs': [{'uid': u, 'pin': p, 'n': n} for (u, p), n in sorted(pairs.items())],
        'pins_not_in_user_table': sorted(set(pins) - {u['user_id'] for u in users}),
        'last_10': [{'pin': r['pin'], 'time': r['time'].isoformat(), 'punch': r['punch']} for r in rows[-10:]],
    }


def diagnose(ip, port, key, udp, stamp):
    tag = 'udp' if udp else 'tcp'
    out = {'transport': tag}
    zk = ZK(ip, port=port, timeout=15, password=key, force_udp=udp, ommit_ping=True)
    t0 = time.monotonic()
    try:
        conn = zk.connect()
    except Exception as e:
        out['connect'] = {'error': err(e)}
        log(f'connect GAGAL: {err(e)}')
        return out
    out['connect'] = {'ok': True, 'ms': round((time.monotonic() - t0) * 1000),
                      'session_id': conn._ZK__session_id}
    base = os.path.join(OUT_DIR, f'diagnosa-{stamp}-{tag}')
    try:
        step(out, 'firmware', conn.get_firmware_version)
        step(out, 'device_time', lambda: {
            'device': conn.get_time().isoformat(),
            'pc_wib': datetime.now(WIB).replace(tzinfo=None).isoformat(timespec='seconds'),
        })
        step(out, 'free_sizes_raw', lambda: free_sizes(conn))

        def sizes():
            conn.read_sizes()
            return {k: getattr(conn, k, None) for k in
                    ('users', 'fingers', 'records', 'cards', 'faces', 'users_cap',
                     'fingers_cap', 'rec_cap', 'faces_cap', 'users_av', 'rec_av')}
        step(out, 'read_sizes', sizes)
        step(out, 'pyzk_get_users_count', lambda: len(conn.get_users()))
        step(out, 'pyzk_get_attendance_count', lambda: len(conn.get_attendance()))
        step(out, 'pyzk_rwb_attlog', lambda: pyzk_rwb(conn, const.CMD_ATTLOG_RRQ, 0, base + '-attlog-pyzk.bin'))

        bufs = {}

        def full(command, fct, name):
            data, info = read_full(conn, command, fct)
            bufs[name] = data
            info.update({'first64_hex': hx(data, 64), 'saved': save(data, f'{base}-{name}.bin')})
            if len(data) >= 4:
                info['header_total_size'] = unpack('<I', data[:4])[0]
            return info
        step(out, 'full_attlog', lambda: full(const.CMD_ATTLOG_RRQ, 0, 'attlog'))
        step(out, 'full_user', lambda: full(const.CMD_USERTEMP_RRQ, const.FCT_USER, 'user'))

        users = []
        if 'user' in bufs:
            step(out, 'users', lambda: parse_users_72(bufs['user']))
            users = out['users'] if isinstance(out['users'], list) else []
        if 'attlog' in bufs:
            step(out, 'attlog', lambda: summarize(parse_attlog_22(bufs['attlog']), users))

        log('options …')
        opts = {}
        for k in OPTION_KEYS:
            try:
                opts[k] = read_option(conn, k)
            except Exception as e:
                opts[k] = {'error': err(e)}
        out['options'] = opts
    finally:
        try:
            conn.disconnect()
            out['disconnect'] = 'ok'
        except Exception as e:
            out['disconnect'] = err(e)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('ip', nargs='?', default='192.168.1.10')
    ap.add_argument('--port', type=int, default=4370)
    ap.add_argument('--key', type=int, default=0, help='Comm Key mesin (0 = tanpa kunci)')
    ap.add_argument('--hanya', choices=['tcp', 'udp'], help='satu transport saja')
    a = ap.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    stamp = datetime.now(WIB).strftime('%Y-%m-%d-%H%M')
    report = {
        'generated_at': datetime.now(WIB).isoformat(timespec='seconds'),
        'target': f'{a.ip}:{a.port}',
        'comm_key_set': a.key != 0,
        'python': sys.version.split()[0],
        'runs': [],
    }
    for udp in ([False, True] if not a.hanya else [a.hanya == 'udp']):
        print(f"→ {'UDP' if udp else 'TCP'}", flush=True)
        report['runs'].append(diagnose(a.ip, a.port, a.key, udp, stamp))
        time.sleep(1)

    path = os.path.join(OUT_DIR, f'diagnosa-{stamp}.json')
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2, default=str)
    print(f'Tersimpan: {os.path.relpath(path, REPO)}')
    for r in report['runs']:
        att = r.get('attlog') if isinstance(r.get('attlog'), dict) else {}
        print(f"[{r['transport']}] records(pyzk)={(r.get('read_sizes') or {}).get('records')} "
              f"pyzk_get_attendance={r.get('pyzk_get_attendance_count')} "
              f"terbaca={att.get('count')} ({att.get('first')} … {att.get('last')})")


if __name__ == '__main__':
    main()
