# Mesin absensi kantor — kenapa tersambung tapi 0 log (diagnosa 29 Okt 2026)

Ringkasan tanpa data pribadi. Hasil mentah (nama, jam tap) ada di `data/absensi-mesin/`
di PC kantor dan sengaja di-.gitignore. Alat: `scripts/absensi/diagnosa-mesin.py` (hanya
perintah baca).

## Mesin

| | |
|---|---|
| Model | ZKTeco **WL20** (`~Platform=AK3750WIFI_TFT`, `~SSR=1`) |
| Firmware | `Ver 6.60 Feb 04 2017` |
| Jaringan | 192.168.1.10:4370, **TCP saja** — UDP tidak menjawab (timeout) |
| Comm Key | tidak diminta (connect tanpa AUTH) |
| Jam mesin | WIB, selisih +4 detik dari PC |
| Isi | 15 user, **17.449 tap** (10 Agu 2021 → hari diagnosa), kapasitas `~MaxAttLogCount=5` (×10.000) |

## Penyebab — tiga lapis, semuanya di pyzk 0.9

1. **`CMD_GET_FREE_SIZES` hanya dijawab 4 byte nol.** pyzk `read_sizes()` butuh ≥ 80 byte untuk
   mengisi `users`/`records`, jadi keduanya tetap 0 — lalu `get_attendance()` berhenti di
   `if self.records == 0` dan `get_users()` di `if self.users == 0`. Tidak ada satu byte log
   pun yang diminta. Inilah "connect berhasil, 0 baris", dan inilah 278 sinkron "sukses" agent
   Agustus.
2. **Mesin membatasi tiap chunk 4.096 byte.** Buffer ATTLOG diumumkan 383.882 byte;
   `read_with_buffer()` pyzk meminta chunk 65.472 byte dan maju sebesar yang DIMINTA, bukan
   yang diterima → hanya 24.576 byte (6 × 4.096) yang terkumpul, tanpa error.
3. **Format record 22 byte tidak dikenal pyzk** (ia hanya mengenal 8, 16, 40). Terbukti:
   383.878 = 22 × 17.449, tanpa sisa.

   ```
   uid u16 | PIN ascii[10] | verify u8 | waktu u32 (DecodeTime) | status tombol u8 | workcode u32
   ```

   `verify` selalu 1 (sidik jari). `status tombol`: 0 masuk, 1 pulang, 4 lembur masuk,
   5 lembur pulang — kode yang dipakai `attendance-policy.js`. Workcode selalu 0.
   Record urut kronologis; buffer = `[u32 total][record…]`.

Data user (`CMD_USERTEMP_RRQ`, FCT_USER) memakai record 72 byte biasa dan terurai benar —
yang menghalangi hanya lapis 1.

Bukan penyebab: Comm Key, firewall/jaringan (TCP 4370 terjangkau, sesi 103 ms), zona waktu
(jam tap memuncak 07–08 dan 17 WIB — tidak bergeser 7 jam), maupun "mesin tidak menyimpan
log".

## Cara baca yang terbukti

`1503` (prepare buffered read ATTLOG) → ukuran yang diumumkan → `1504` berulang dengan offset =
byte yang **sudah diterima** → `FREE_DATA`. Seluruh isi mesin: 94 chunk, ±25 detik.

Karena ukuran buffer diumumkan di langkah pertama, perubahan bisa dideteksi murah: ukuran sama
= tidak ada tap baru; ukuran bertambah = baca dari offset lama saja (record ditambahkan di akhir).

## Catatan untuk ERP

- **PIN pernah dipindah antar slot mesin.** PIN `13` dipakai dua slot berbeda (s/d Agu 2025 dan
  sejak Sep 2026); PIN `15` juga (2024–2025 dan sejak 28 Okt 2026). Log membawa PIN-nya sendiri,
  jadi riwayat lama PIN itu akan ikut tertaut ke pemegang sekarang kecuali mapping memakai
  `valid_from`. Mengirim seluruh riwayat sejak 2021 ke ERP perlu diputuskan dulu.
- `attendance_logs` di ERP masih 0 baris walau impor XLS 28 Okt membuat 8 user mesin.
- Agent di branch `claude/upbeat-archimedes-y0ffbv` (`frontend/agent/`) mengirim `rec.status` sebagai
  status/punch — regresi dari `scripts/attendance-agent.py` di main, yang sejak 28 Okt mengirim
  `rec.punch` (tombol) + `verify_type`. Untuk format ini tombol ada di byte `status tombol`;
  `verify` selalu 1, jadi versi branch akan mencatat SEMUA tap sebagai pulang.
