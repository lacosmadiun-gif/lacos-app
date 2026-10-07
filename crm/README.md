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
