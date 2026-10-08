# CRM Lacos — arsitektur dan batas rilis pertama

CRM berjalan di `crm.lacosindonesia.com` sebagai Cloudflare Pages `lacos-crm` dan memakai Worker ERP yang sama pada `api.lacosindonesia.com`. Alamat Worker lama `db-app-worker.lacosmadiun.workers.dev` tetap aktif selama klien lama masih menggunakannya. Cookie host-only di domain API memakai `Secure; SameSite=Lax`, sehingga ERP dan CRM dapat memakai sesi yang sama; sesi lama di `workers.dev` tidak otomatis pindah.

Frontend statis berada di `crm/`. `crm/tokens.css` dihasilkan dari `frontend/styles/_core.css` lewat `node crm/tools/sync-erp-tokens.mjs`; aturan komponen CRM berada di `crm/styles.css`. CI memeriksa sinkronisasi token dan sintaks JS sebelum deploy Pages.

Backend di `worker/modules/crm/handler.js` mengecek permission CRM dari role ERP saat setiap request, bukan hanya menu/JWT lama. Tabel baru di migrasi `20261007021037_crm_core.sql` diberi RLS dan tidak mengizinkan akses langsung `anon`/`authenticated`. Lampiran berada di private R2 `lacos-crm-private` dan diunduh lewat Worker setelah auth. Semua CS dapat melihat Inbox; satu assignee disimpan per percakapan.

Kontak ditampilkan dari `customers` dan `leads` berdasarkan nomor ter-normalisasi, tanpa menyalin order. Nomor yang mengarah ke identitas ambigu ditandai dan tidak bisa dijadikan peluang sampai diperbaiki. Konversi peluang memakai RPC transaksi agar draft order ERP berhasil sebelum tahap berubah menjadi Deal. Tahap desain/produksi tetap di Timeline ERP.

Landing mengirim `brief` dengan benar dan memiliki checkbox opt-in promosi terpisah. Leads lama tidak diberi opt-in otomatis. Campaign hanya dapat diajukan jika audiens memiliki opt-in aktif; admin ERP lain (bukan pembuat) wajib menyetujui. Pratinjau biaya belum dapat memberikan angka sampai provider dan tarif dipilih.

Tidak ada provider WhatsApp pada rilis ini. Adapter `worker/modules/crm/provider.js` berstatus disconnected; endpoint kirim membalas 503 tanpa membuat pesan atau antrean penerima, webhook menolak request. Jadwal campaign yang tersimpan adalah rencana, bukan job pengiriman. Riwayat WhatsApp lama tidak tersedia sampai provider Coexistence diuji. Pengaktifan nantinya memerlukan adapter provider, secret Worker, verifikasi signature webhook, uji nomor nyata, revalidasi consent tepat sebelum mengantre, dan penanganan status/biaya per penerima.

Pilot Kirimi QR disiapkan **hanya untuk nomor uji** dan tidak mengubah status channel disconnected di CRM. Jalur QR ini unofficial. Admin CRM dapat mengirim satu pesan ke penerima uji yang di-allowlist setelah flag serta secrets Worker lengkap; Inbox/campaign tetap tidak bisa mengirim. Webhook Kirimi memakai callback path acak dan menyimpan semua event di R2 privat. Berdasarkan contoh payload `message` yang diberikan pengguna, hanya pesan teks dari perangkat dan pengirim uji yang persis cocok yang dapat disalin ke Inbox dengan deduplikasi `msgId`; event lain tetap diarsipkan. Format contoh belum dibuktikan oleh event nyata, dan signature callback belum terdokumentasi. Jangan memasangkan nomor operasional pada pilot ini. Detail konfigurasi ada di `crm/README.md`.

Urutan rilis: migrasi produksi → Worker + `api` domain → ERP/landing → CRM Pages. CRM Pages di-deploy oleh `.github/workflows/crm.yml`; Worker oleh `.github/workflows/worker.yml`. Jangan mematikan `workers_dev` saat klien lama masih ada.
