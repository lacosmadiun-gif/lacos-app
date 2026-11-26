# HR, Absensi & Payroll

Ditulis ulang setelah audit gap 30 Sep 2026 (branch `fix/hr-audit-gaps`). Kode
utama: `worker/modules/{hr-common,hr-handler,payroll-handler,payroll-compute,payroll-helper,attendance-handler,attendance-policy}.js`,
`frontend/modules/pages/{hr,attendance}.js`.

## Model izin (eksak)

- HR, payroll, dan absensi TIDAK memakai `hasPermission` Worker. Pengecekan ada di
  `hrCaps` / `attendanceCaps` (`hr-common.js`), dan cerminnya di frontend (`hrCaps` di hr.js, `attCaps` di attendance.js).
- Aturan: `all` = admin; kunci persis = boleh; kunci modul polos (`hr`, `absensi`) = akses penuh warisan.
  Izin induk TIDAK memberi izin anak. `CHILD_IMPLIES_PARENT` untuk `hr:*` / `absensi:*` hanya memetakan ke modul polos (supaya menu tampil).
- Kunci: `absensi:view` (absensi diri), `absensi:manage_all`, `absensi:edit_clock` (⇒ manage),
  `hr:view`, `hr:employee_manage` (⇒ view, satu-satunya yang melihat KTP/alamat/rekening/gaji),
  `hr:payroll_view`, `hr:payroll_process` (⇒ payroll_view), `hr:leave_manage`, `hr:overtime_manage`, `hr:loan_manage`.
- Nama role BUKAN izin. Bypass `user.role === 'cs'` dihapus; migrasi `20260930100100` memberi role `cs` izin `absensi:manage_all` secara eksplisit.
- Menu HR terbuka untuk semua user login (`self_service`). Tanpa izin HR, user hanya melihat profil, slip, cuti, SPKL, dan kasbon miliknya.
- Pengelola dengan izin selain `employee_manage` melihat direktori nama tanpa data sensitif.

## Pemisahan tugas

Non-admin tidak bisa: memutuskan cuti/SPKL sendiri, mengoreksi absensi sendiri, memindahkan mapping PIN ke/dari profil sendiri,
mengubah gaji/rekening/kuota/status/masa kerja/akun profil sendiri, atau mencairkan/mengubah/melunasi/membatalkan kasbon sendiri.
Bootstrap profil dari nama mesin butuh `hr:employee_manage`; tanpa itu hanya mapping ke profil yang sudah ada.
Perubahan yang menggerakkan uang/kuota tercatat di `hr_audit_log` (tab Riwayat di form karyawan).

## Alur data absensi

- `attendance_logs` = data mentah; koreksi HR ada di `attendance_day_adjustments` (log tidak diedit).
- Hari dikelompokkan per tanggal WIB. String waktu tanpa zona dari mesin/agent dibaca WIB.
- Tap ≤ 5 menit digabung. Masuk+pulang butuh jarak ≥ 60 menit. Satu tap hanya dianggap tap masuk bila ≤ 4 jam setelah batas telat; tap sore = tap pulang (tidak dihitung telat).
- Status turunan: `untracked` (profil belum dimapping ke PIN — bukan mangkir), `upcoming` (hari ini/ke depan), `unpaid` (cuti di luar tanggungan).
- Masa kerja memakai `join_date` … `exit_date`; hari di luar masa kerja bukan mangkir.
- Mapping PIN: tanpa tanggal hanya log yang belum dimapping yang ikut; dengan `backfill_from` log sejak tanggal itu dipindah (untuk koreksi PIN yang dipakai ulang).

## Ingestion

- ADMS (`/iclock/*`): SN baru otomatis terdaftar `pending` dan ditolak 403 sampai disetujui di tab Device; `blocked` selalu 403. Antrean pending maks 20.
- Agent (`/attendance/agent/*`): wajib secret Worker `ATTENDANCE_AGENT_TOKEN` (≥ 16 karakter); tanpa itu 503. Tidak ada lagi secret default di repo.
- Agent hanya `frontend/agent/attendance-agent.py` (dipindah dari `scripts/` 29 Okt 2026 supaya bisa diunduh pemasang `pasang-agent-absensi.ps1`) sejak 10 Okt 2026 — `.js` dihentikan (exit + pesan). Mesin dibaca di menit :20 & :50 tiap jam (`menit_baca`; dulu tiap 30 detik lalu 5 menit — tiap baca menahan mesin ±2 detik dengan layar "Bekerja", karyawan tidak bisa tap), `STALE_MS` tab Device 70 menit, daftar user dibaca maks sejam sekali, arsip lokal 12.35 & 18.35, env `AGENT_SECRET`, sync inkremental via `.attendance-agent-state.json` di samping agent (gitignored, `attlogSize`/`attlogTail`), kirim per 5.000 log, hanya tap sejak `kirim_sejak` (bawaan 2026-09-26).
- **IP mesin bisa pindah (DHCP):** 23–26 Nov 2026 agent putus karena mesin pindah dari 192.168.1.10 ke .20 (alamat lamanya dipakai HP; PC kantor juga ganti .37 → .32). Sejak 26 Nov agent mencari sendiri lewat nomor seri (`OID7034056081301283`, WL20) kalau alamat terakhir tidak menjawab — alamat terakhir di `.lokasi-mesin.json`. Kalau ERP menulis "actively refused" / "tidak ditemukan", cek dulu mesin menyala & tersambung Wi-Fi. Disarankan DHCP binding MAC Wi-Fi mesin `60:01:94:0D:51:21` → .20 di ruter (MAC `00:17:61:…` dari opsi mesin bukan MAC Wi-Fi-nya).
- **Bukan pyzk lagi (29 Okt 2026):** mesin kantor ZKTeco WL20 (fw 6.60, TCP saja) menyimpan 17.449 tap sejak 2021, tapi pyzk 0.9 membaca 0 — balasan ukuran 4 byte nol, chunk dibatasi 4.096 byte, record ATTLOG 22 byte. Agent membaca protokolnya sendiri (`ZKMesin`); `--arsip data/absensi-mesin` mengisi arsip lokal per bulan/minggu (Task Scheduler "Lacos - Arsip Absensi Mesin" tiap jam, folder di-.gitignore). Temuan: `docs/ABSENSI_MESIN_DIAGNOSA.md`.
- Mapping PIN per `agent_device_id`: 7 PIN yang dipetakan lewat impor XLS (`zkteco-xls-import`) TIDAK berlaku untuk log agent `ZKT-LOCAL-01` — perlu dipetakan lagi di tab Mapping perangkat agent.
- Gagal membaca mapping PIN → batch ditolak (500) supaya dikirim ulang; log tanpa `employee_id` tidak pernah diperbaiki oleh kiriman ulang.

## Payroll

- Parameter di `settings.id = 1` (`payroll-helper.js` `mapPayrollSettings`), diubah lewat `PUT /hr/payroll/settings` (butuh `hr:payroll_process`). `PUT /attendance/policy` memakai gate yang sama.
  Termasuk `payroll_max_deduction_pct` (default 50) dan `overtime_max_hours_per_day` (default 4).
- Hitung (`POST /hr/payroll/calculate`) tidak menulis apa pun. Finalisasi menghitung ulang di server.
- Finalisasi: status `draft` dipakai sebagai kunci proses (basi setelah 5 menit). Potongan kuota/kasbon hanya lewat RPC atomik:
  `hr_payroll_apply_leave_deduction`, `hr_payroll_apply_loan_deduction`, `hr_payroll_restore_deductions`.
  Jurnal beban (Dr 5-4001 / Cr 1-1500 / Cr 2-1004) WAJIB; gagal = rollback penuh. Finalisasi ulang memulihkan potongan run lama dulu; kegagalan di tengah tidak memutus tautan jurnal lama.
- Bayar: `account_id` wajib (tanpa fallback COA), tanggal antara awal periode dan hari ini; klaim `finalized → paid` bersyarat. Batal bayar menghapus jurnal pembayaran.
- Total potongan dibatasi persen gaji (PP 36/2021); potongan telat diambil dulu, kelebihannya dihapuskan; cicilan kasbon yang tidak muat ditunda.
  Lembur dibatasi per hari kerja (PP 35/2021). Keduanya kerangka hukum — konfirmasi ke Disnaker.
- Mingguan: gaji dan cicilan kasbon bulanan diprorata per hari kerja.
- Cek tutup buku (`findClosedPeriod`) fail-closed: gagal membaca = aksi ditolak.

## Audit 9 Okt 2026 (branch `claude/hr-celah`)

Status produksi saat audit: modul belum dipakai (0 profil, 0 payroll, 0 log absensi; tidak ada role
ber-izin `hr:*`/`absensi:*` selain admin). Agent pernah sinkron 278× (Mei & Agu) dengan 0 log.
- ADMS menerima hanya `attendance_devices.source = 'adms'` (tap palsu lewat ID agent/XLS ditutup).
- Dilacak mulai tap pertama (`hr_attendance_first_tap`) — hari sebelumnya `untracked`.
- Pulang cepat: `settings.attendance_end_time`, penanda + gugurkan reward, tanpa potongan.
- Izin `absensi:import` (impor XLS saja) — diberikan ke role ber-`kind = 'cs'`. Migrasi 30 Sep yang
  memberi `absensi:manage_all` ke `roles.nama = 'cs'` tidak mengenai apa pun (nama di produksi
  "Customer Service").
- Agent melapor `offline` + `last_error`; `GET /hr/loans` tanpa `hr:loan_manage` = kasbon sendiri.
- UI: date picker tidak lagi membawa tanggal modal sebelumnya (`dpInitFromEl`, global), tanggal
  kasbon dari jurnal, peringatan payroll di dialog.

## Audit 10 Okt 2026 (branch `claude/hr-audit-okt`, migrasi `20261010070157_hr_audit_okt`)

Status produksi saat audit: 0 profil karyawan, 0 payroll, 0 log; gaji masih dicatat manual
(Keuangan → Kas Keluar, rinciannya di HR → Gaji Manual: 31 baris dari 14 jurnal, Agt–3 Okt).
Pemilik memutuskan: perbaiki semua temuan; gaji bulanan = bulan kalender, **dibayar di muka tgl 25**
(absensi 26 bulan lalu – 25 bulan ini, `settings.payroll_cutoff_day`); mingguan tetap.
**Diganti 31 Okt 2026:** "1 bulan awal–akhir tidak valid untuk sistem perusahaan" — periode GAJI
bulanan kini juga 26 bulan lalu – 25 (`monthlyPeriod`), absensi = periodenya (lihat CLAUDE.md).
- Payroll menyimpan `att_start/att_end` + `snapshot` gaji/setelan; jurnal beban bertanggal hari
  finalisasi (≤ akhir periode). Payroll basi (`stale_since`) → bayar 409 sampai dihitung ulang.
- Ledger: `no_data` (hari tanpa tap dari siapa pun), hari ini berjalan, dua tap sore = incomplete,
  tap 00–04 ikut hari sebelumnya, baris koreksi libur `excluded`.
- HR: pengelola non-admin wajib profil tertaut; scope milik sendiri per `employee_id`; hr:view
  tidak melihat alasan/lampiran cuti orang lain; kunci optimistis edit karyawan; peringatan
  tanggal keluar; SPKL ≤ 24 jam/hari; kasbon `client_ref`; pelunasan ≥ tanggal pencairan.
- Absensi: ADMS urutan kolom resmi; `valid_from` mapping PIN; impor XLS lewati PIN pengimpor +
  jumlah per PIN di audit log; bootstrap lewati nama dobel; koreksi tanpa `leave`, sakit/izin
  butuh `hr:leave_manage`; XLS jam angka Excel & AM/PM; CSV injection `- tab CR`.
- Lanjutan (PR terpisah `claude/gaji-manual-karyawan`): gaji manual per karyawan — pilih
  karyawan + nominal di Kas Keluar/Masuk akun gaji (wajib, kecuali "belum punya profil"),
  tombol Tautkan/pecah untuk baris lama, "Riwayat gaji" di riwayat karyawan, peringatan bayar
  dobel saat hitung/finalisasi payroll. Detail: CLAUDE.md "Gaji manual → HR".
- Per 10 Okt (sore): 9 profil karyawan pertama dibuat dari keterangan Gaji Manual lama
  (`…_profil_dari_gaji_manual.sql`) — gaji pokok, status kerja, tanggal masuk, akun login, dan
  mapping PIN belum diisi; payroll melewati profil bergaji pokok 0 sampai diisi.

## Aturan pemilik 28 Okt 2026 (telat 08.15, tunjangan, lembur mesin)

- Ringkasan aturan & parameter: CLAUDE.md "Aturan telat, tunjangan absensi & lembur mesin".
- 5 Nov 2026: potongan telat diganti dari Rp300/menit ke porsi gaji pokok per menit
  (`attendance_late_deduction_basis = 'gaji_pokok'`); tunjangan absensi −25rb/hari telat tetap.
- Status produksi 28 Okt: 0 log absensi, 0 PIN dimapping, agent terakhir terlihat 13 Agu; semua profil
  bergaji pokok 0 kecuali dua profil baru yang dibuat hari itu atas permintaan pemilik (satu bergaji
  dibagi dua dengan usaha project — ERP mencatat bagian retail saja; satu masa training s/d akhir Nov
  yang gajinya naik mulai Desember — pengingat `send_later` 1 Des di sesi Claude; HR belum punya
  perubahan gaji terjadwal). Rinciannya di hr_audit_log, bukan di repo.
  Payroll belum bisa menghitung apa pun sampai gaji pokok diisi dan log mesin masuk.
- Keputusan pemilik saat ditanya: pembulatan lembur = terdekat; tarif = gaji ÷ (hari kerja × 8),
  semua jam sama; tunjangan hilang hanya karena mangkir (plus lupa tap/pulang cepat — dipertahankan
  supaya telat tidak bisa disiasati); tunjangan penuh untuk karyawan bergaji dibagi dua.
- Karyawan mingguan: tunjangan ¼ per minggu ("dibagi 4 kesempatan", keputusan pemilik 28 Okt).
  Roma & Anang tidak lagi di retail (pemilik, 28 Okt) → tanggal keluar diisi di produksi.
- PIN mesin ditautkan 28 Okt untuk perangkat impor XLS (`zkteco-xls-import`): delapan karyawan,
  termasuk Danang (office boy — pemilik memutuskan wajib absen; dilacak mulai tap pertamanya).
  **Ali (manager) sengaja TIDAK ditautkan** — tidak tap mesin; kalau ditautkan, hari tanpa tap
  sesudah tap pertama = mangkir (gaji terpotong). Akibatnya Ali `untracked`: tanpa potongan absen,
  tanpa tunjangan absensi, tanpa lembur mesin. Ulangi aturan ini saat menautkan perangkat
  ADMS/agent (mapping per perangkat); jangan pakai "Buat & Mapping Otomatis" (mencocokkan nama →
  Ali ikut tertaut).
- Mapping agent `ZKT-LOCAL-01` (29 Okt, pemilik): PIN 4/6/7/8/9/13/15 → karyawan retail; 5 & 12 →
  profil yang sudah keluar (tanpa log). **Sengaja tidak ditautkan:** PIN 10 (Ali — sempat tertaut,
  dilepas beserta 2 tap) dan **PIN 110 (karyawan usaha lain, bukan retail** — sempat salah tertaut ke
  Ali, 37 tap dilepas). Melepas lewat UI tidak melepas log lama, jadi keduanya dikoreksi lewat SQL +
  `hr_audit_log` (`after.log_ids`). PIN lama di mesin (1, 3, 11, 16) dibiarkan kosong.
- Gaji pokok diisi pemilik 28 Okt untuk semua karyawan aktif. Satu profil hasil migrasi gaji manual
  ternyata bukan karyawan retail (salah input sejak awal) — dihapus 29 Okt lewat migrasi
  `20261028113000_koreksi_gaji_bukan_retail` (dijalankan pemilik di SQL Editor): gaji manualnya
  Agt & Sep tidak pernah keluar dari rekening retail, jadi baris 5-4001 & BCA dua jurnal gaji
  gabungan dikurangi; arsip `koreksi_gaji_bukan_retail_arsip_20261028`, PIN mesinnya dilepas. Satu karyawan mingguan dibayar **tarif harian** (`daily_rate`,
  fitur dibuat hari itu: pemilik ingin pas tarif × hari kerja, bukan gaji bulanan ÷ hari kerja
  bulan itu). Angkanya di profil HR & hr_audit_log, bukan di repo.
- **Kuota cuti = 1 hari per bulan** (pemilik 28 Okt; aturan mulai Okt 2026 → kuota 2026 = 3 untuk
  semua, dulu 12; belum ada cuti terpakai). Profil baru: otomatis sisa bulan tahun itu; tiap Januari
  mulai 2027 cron mengisi ulang 12, sisa hangus (CLAUDE.md "Kuota cuti"). Cek awal Januari 2027:
  `select * from hr_leave_quota_resets` harus memuat 2027.
- Pekerja harian = **no work no pay** (pemilik 28 Okt, saat sadar pekerja hariannya tidak dibayar
  kalau tidak masuk): cuti/sakit/izin tidak dibayar, kuota 0, hari tidak masuk apa pun menghapus
  tunjangan minggu itu. Sebelumnya pemilik sempat bilang "tetap ada cuti" — keputusan 28 Okt
  menggantikannya.
- Terbuka: lembur hari Minggu/libur,
  parser XLS laporan mesin yang memuat tombol Lembur (butuh contoh file dari mesin).

## Belum diimplementasikan

BPJS, THR, PPh21, rumus pengali lembur PP 35/2021 (1/173), KPI, shift / setengah hari Sabtu / jadwal per karyawan,
race overlap cuti/lembur tanpa constraint DB, reset & carry-over kuota tahunan, riwayat kontrak PKWT,
approval payroll dua orang, penagihan kelebihan gaji dibayar di muka saat karyawan keluar sesudah tgl 25.

## Uji

```powershell
node scripts/test-attendance-policy.mjs
node scripts/test-payroll-compute.mjs
node scripts/test-hr-permissions.mjs
node scripts/test-hr-handlers.mjs     # handler vs PostgREST palsu: izin, klaim, kompensasi
node scripts/migration-gate.js
cd worker; npx wrangler@4.87.0 deploy --dry-run --outdir $env:TEMP\wb
```

CI: `.github/workflows/hr-tests.yml`, dan langkah tes di job `gate` `worker.yml` (deploy Worker terhenti kalau tes gagal).

## Urutan deploy perubahan ini

1. `npx.cmd supabase migration list --linked` dan `npx.cmd supabase db push --linked --dry-run`, lalu terapkan
   `20260930100000_rls_tabel_arsip`, `20260930100100_hr_integritas_data`, `20260930100200_hr_payroll_fitur`. Jalankan ulang advisor.
2. Set secret Worker `ATTENDANCE_AGENT_TOKEN` dan `AGENT_SECRET` yang sama di mesin agent.
3. Baru merge ke `main` (Worker + Pages auto-deploy). Smoke test HR, Absensi, payroll.
