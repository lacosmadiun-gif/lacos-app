# Lacos CRM

Frontend statis untuk `crm.lacosindonesia.com`. Semua data dan sesi berasal dari Worker ERP di `api.lacosindonesia.com`; aplikasi ini tidak memiliki database atau kanal WhatsApp tersendiri. Sampai adapter provider resmi dikonfigurasi, Inbox hanya menampilkan data nyata dan semua aksi kirim ditolak oleh Worker.

## Design system ERP

`tokens.css` dihasilkan dari blok `:root` dan `body.light` dalam `frontend/styles/_core.css`. `styles.css` memakai token itu untuk tipografi, warna, spasi, permukaan, status, dan kontrol. Tema memakai preferensi `theme` di `localStorage`, sama seperti ERP.

Sesudah token ERP berubah, jalankan:

```sh
node crm/tools/sync-erp-tokens.mjs
node crm/tools/sync-erp-tokens.mjs --check
```

Jangan mengedit `tokens.css` secara langsung. Tambahkan aturan layout dan komponen CRM di `styles.css` secara mobile-first.

## Pengembangan lokal

Jalankan Worker pada `localhost:8787`, lalu layani folder `crm/` secara statis, misalnya `python -m http.server 8789 --directory crm`. URL API lokal dipilih otomatis jika hostname CRM `localhost` atau `127.0.0.1`.

## Rilis

Urutan aman: migrasi Supabase → Worker pada domain API → penyesuaian ERP/landing → Pages CRM. Jangan mempublikasikan frontend CRM sebelum skema dan Worker yang cocok aktif. Kredensial dan webhook WhatsApp hanya boleh berada di Worker setelah provider dan nomor tervalidasi.

## Pilot Kirimi QR (nomor uji saja)

Jalur QR Kirimi adalah **unofficial**, terpisah dari WABA resmi. Pilot ini tidak mengaktifkan Inbox, campaign, broadcast, maupun pengiriman ke kontak ERP. Hanya admin ERP dengan izin approval campaign CRM yang dapat mengirim **satu pesan** ke satu penerima uji yang ditentukan di Worker. Respons yang tidak pasti tidak diulang otomatis. Aktifkan hanya setelah nomor uji (bukan nomor operasional) dipasangkan lewat QR di dashboard Kirimi dan `device_id`-nya dicocokkan manual.

Konfigurasi Worker (semua nilai sensitif lewat Cloudflare secrets, jangan masuk repo): `CRM_KIRIMI_USER_CODE`, `CRM_KIRIMI_SECRET`, `CRM_KIRIMI_DEVICE_ID`, `CRM_KIRIMI_TEST_SENDER`, `CRM_KIRIMI_TEST_RECIPIENT`, `CRM_WHATSAPP_PRODUCTION_NUMBER`, lalu `CRM_KIRIMI_PILOT_ENABLED=true` terakhir. Ketiga nomor memakai format `62...`; sender dan recipient harus berbeda satu sama lain dan dari nomor operasional. Flag mati secara default. Endpoint Kirimi terdokumentasi di [kirimi.id/docs](https://kirimi.id/docs).

Webhook opsional memakai `CRM_KIRIMI_WEBHOOK_PATH_TOKEN` acak minimal 32 karakter pada `https://api.lacosindonesia.com/crm/kirimi-webhook/<token>`. Dokumentasi publik Kirimi belum menyebut skema payload atau signature; event hanya masuk karantina R2 privat, **belum** membentuk percakapan. Jangan mengaktifkan pemrosesan Inbox sebelum contoh event nomor uji, identitas device, serta cara autentikasi callback diverifikasi. Jangan menyalin payload pelanggan ke log atau tiket.
