# Mesin absensi kantor — kenapa tersambung tapi 0 log (diagnosa 29 Okt 2026)

Ringkasan tanpa data pribadi. Hasil mentah (nama, jam tap) ada di `data/absensi-mesin/`
di PC kantor dan sengaja di-.gitignore. Alat: `scripts/absensi/diagnosa-mesin.py` (hanya
perintah baca).

## Mesin

| | |
|---|---|
| Model | ZKTeco **WL20** (`~Platform=AK3750WIFI_TFT`, `~SSR=1`) |
| Firmware | `Ver 6.60 Feb 04 2017` |
| Jaringan | 192.168.1.10:4370 (sejak 23 Nov 2026 pindah ke **192.168.1.20** — agent kini mencarinya lewat nomor seri), **TCP saja** — UDP tidak menjawab (timeout) |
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

## Penyelesaian

`frontend/agent/attendance-agent.py` kini membaca protokol ZK sendiri lewat TCP (`ZKMesin`) —
pyzk tidak dipakai lagi, pemasang hanya memasang `requests`.

- Baca inkremental: buffer disiapkan → ukurannya dibandingkan dengan pembacaan lalu → hanya byte
  sesudahnya yang dibaca; record terakhir yang sudah diketahui dibaca ulang sebagai bukti isi mesin
  tidak dihapus/diganti (tidak cocok = baca penuh). Teruji: potong 5 record dari salinan lokal →
  5 record dibaca ulang, hasil identik byte-per-byte dengan buffer penuh; ekor dirusak → baca
  penuh + salinan lama diarsipkan.
- Kiriman ERP: `status` = kode tombol, `verify_type` = cara verifikasi, hanya tap sejak
  `kirim_sejak` (bawaan 2026-09-26; 305 tap per 29 Okt). Diuji terhadap server tiruan lokal:
  siklus pertama 305 tap + 15 user mesin, siklus kedua hanya detak "online".
- Arsip lokal: `--arsip data/absensi-mesin`, Task Scheduler "Lacos - Arsip Absensi Mesin" tiap jam
  di PC kantor. Isi per tap: ID mesin, nama, waktu ISO +07:00, status (+ label, verifikasi, uid).

## Catatan untuk ERP

- **PIN pernah dipindah antar slot mesin.** PIN `13` dipakai dua slot berbeda (s/d Agu 2025 dan
  sejak Sep 2026); PIN `15` juga (2024–2025 dan sejak 28 Okt 2026). Log membawa PIN-nya sendiri,
  jadi riwayat lama PIN itu akan ikut tertaut ke pemegang sekarang kecuali mapping memakai
  `valid_from`. Mengirim seluruh riwayat sejak 2021 ke ERP perlu diputuskan dulu.
- `attendance_logs` di ERP masih 0 baris walau impor XLS 28 Okt membuat 8 user mesin.
- Agent di branch `claude/upbeat-archimedes-y0ffbv` (`frontend/agent/`) sempat mengirim `rec.status`
  (cara verifikasi, selalu 1) sebagai status/punch — regresi dari `scripts/attendance-agent.py` di
  main. Kalau terkirim, SEMUA tap akan tercatat pulang. Sudah dibetulkan di agent baru.
- **Mapping PIN per perangkat.** 7 PIN yang dipetakan lewat impor XLS berada di namespace
  `zkteco-xls-import`; log agent masuk ke `ZKT-LOCAL-01` dan perlu dipetakan lagi di tab Mapping.
- Sejak 26 Sep, 273 dari 305 tap memakai tombol Masuk (0) dan hanya 31 Pulang (1) — tap sore
  kebanyakan tetap "Masuk". `attendance-policy.js` menilai pulang dari jam, bukan tombol, jadi ini
  aman untuk jam kerja; lembur tetap butuh tombol 4/5.
