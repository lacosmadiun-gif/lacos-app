# Kirim slip gaji ke WhatsApp

HR → Payroll → kartu payroll → **Kirim Slip WA**. Slip dikirim dari nomor WhatsApp kantor
(Dualhook / Meta Cloud API) sebagai **pesan template** berisi PDF slip. Template boleh dikirim
kapan saja, jadi aturan 24 jam WhatsApp tidak berlaku. Pesan biasa hanya boleh dikirim dalam
24 jam sesudah karyawan terakhir chat ke nomor kantor.

## Sekali saja: buat template di WhatsApp Manager

Buka WhatsApp Manager (Meta Business Suite → WhatsApp → Templat pesan), atau menu template di
dashboard Dualhook, untuk nomor kantor. Buat template baru:

| Isian | Nilai |
|---|---|
| Kategori | **Utility** (Utilitas) |
| Nama | `slip_gaji` |
| Bahasa | **Indonesian** (`id`) |
| Header | **Document** (Dokumen). Contoh: unggah PDF slip apa saja |
| Isi (body) | `Halo {{1}}, slip gaji Anda untuk periode {{2}} terlampir. Simpan slip ini sebagai bukti pembayaran upah. Hubungi admin bila ada yang perlu ditanyakan.` |
| Contoh {{1}} | `Budi` |
| Contoh {{2}} | `26 Okt 2026 – 25 Nov 2026` |
| Footer (opsional) | `Lacos Advertising` |
| Tombol | tidak ada |

Kirim untuk ditinjau. Persetujuan Meta biasanya beberapa menit sampai 24 jam. Sebelum disetujui,
pengiriman akan gagal dengan alasan "Template "slip_gaji" (bahasa id) belum ada atau belum
disetujui Meta". Tidak ada yang terkirim.

Strukturnya wajib persis seperti di atas: **header Dokumen + 2 variabel isi** (urutannya
`{{1}}` nama, `{{2}}` periode). Kalimat isinya boleh diubah. Nominal gaji sengaja tidak ada di isi
pesan, hanya di PDF.

Nama atau bahasa lain? Set variabel Worker `HR_SLIP_WA_TEMPLATE` (bawaan `slip_gaji`) dan
`HR_SLIP_WA_LANG` (bawaan `id`) di dashboard Cloudflare → Workers → db-app-worker → Settings →
Variables.

Biaya: Meta menagih tiap percakapan **utility** ke nomor Indonesia sesuai tarif WhatsApp Business
Platform yang berlaku (lewat Dualhook).

## Sebelum mengirim

1. **Nomor WA karyawan**: HR → Karyawan → edit profil → **No. WhatsApp** (08… atau 62…).
   Karyawan tanpa nomor tampil nonaktif di modal kirim.
2. **Payroll harus final** (Menunggu Pembayaran / Dibayar sebagian / Sudah Dibayar) dan tidak
   bertanda "Perlu dihitung ulang". Slip dari angka yang basi ditolak.

## Cara kerjanya

- Worker membuat PDF slip (format sama dengan **Cetak Slip**, A5 melintang) → bucket privat
  `lacos-crm-private` di `hr-slip/<payroll>/<kirim>.pdf`.
- Meta mengunduh PDF lewat `GET /hr/slip-media/<kirim>?exp&sig`: tautan bertanda tangan HMAC
  (`APP_SECRET`) yang berlaku 1 jam. Tanpa tanda tangan yang benar, jawabannya 404.
- Riwayat & status ada di tabel `payroll_slip_sends`: `sent` (diterima WhatsApp) → `delivered` →
  `read` dari webhook Meta, atau `failed`/`uncertain`. Status terakhir tampil di tiap slip di kartu
  payroll.
- Slip **tidak** masuk Inbox CRM, karena isinya gaji dan Inbox dibaca CS & Desainer. Pesan yang
  dikirim lewat API tetap terlihat di aplikasi WhatsApp Business HP kantor (coexistence).
- Slip yang sudah terkirim tidak dicentang lagi. Centang manual untuk mengirim ulang
  (`ulang: true`). Satu slip tidak bisa dikirim dua kali bersamaan (indeks unik `queued`).
- Semua kiriman tercatat di riwayat HR (`hr_audit_log`, action `slip_wa`).

## Rute

| Rute | Izin | Fungsi |
|---|---|---|
| `GET /hr/payroll/:id/slip-wa` | `hr:payroll_process` | slip + nomor WA + kiriman terakhir + kesiapan kanal |
| `POST /hr/payroll/:id/slip-wa` `{item_ids, ulang?}` | `hr:payroll_process` | kirim (maks 50 sekali kirim) |
| `GET /hr/slip-media/:id?exp&sig` | publik, bertanda tangan | PDF untuk Meta |

Kode: `worker/modules/slip-wa.js` (alur), `slip-gaji.js` (PDF), `slip-wa-status.js` (webhook),
`crm/dualhook.js` (`sendDualhookTemplate`). Migrasi `20261126114414_slip_gaji_wa`.
Tes: `npm --prefix worker run test:hr` (`slip-gaji-wa*.test.mjs`), check-erp §12b2b.
