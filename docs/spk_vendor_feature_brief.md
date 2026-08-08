# Brief Spesifikasi & Hand-Off Fitur: Modal SPK Vendor & Integrasi Google Drive

**Project**: Lacos App (ERP Website & Timeline Kanban)  
**Target Module**: Production & Vendor SPK Dispatch  
**Dokumen**: Technical Hand-Off Brief  
**Tanggal**: 8 Agustus 2026  

---

## 1. Latar Belakang & Tujuan (Background & Objectives)

Pada alur kerja manufaktur & percetakan di Lacos, ketika fase Desain selesai (Status: `design_approved`), file cetak resolusi tinggi (*high-res artwork* seperti PSD, TIFF, CDR, PDF) seringkali berukuran besar (>10 MB) sehingga tidak ideal jika diunggah via lampiran lokal/Trello.

**Tujuan Utama Fitur**:
1. Menyediakan **Modal SPK Cetak Vendor** khusus saat Desainer mengirim pekerjaan ke fase Produksi (`ready_for_production`).
2. Mengintegrasikan **Link Google Drive / Cloud Storage** untuk file cetak tanpa batasan ukuran file (*unlimited file size*).
3. Menyediakan **Direct WhatsApp Dispatch** ke vendor cetak/subkon pilihan (menggunakan WhatsApp Web / Desktop deep-link `wa.me/62...`) yang memuat rincian SPK & Link File Google Drive secara otomatis.

---

## 2. User Story & Alur Kerja (Workflow)

```mermaid
flowchart TD
    A["Desainer klik 'Approve Desain & Kirim ke Produksi' / Drag ke Kolom Produksi"] --> B["Buka Modal SPK Vendor (#mo-spk-vendor)"]
    B --> C["Desainer Isi/Verifikasi Data SPK & Link Google Drive"]
    C --> D["Sistem Auto-Generate Teks WA Pratinjau (Real-Time)"]
    D --> E1["Klik '📱 Kirim SPK ke Vendor via WA'"]
    D --> E2["Klik '✅ Simpan (Tanpa WA)'"]
    E1 --> F1["Buka Link WA Deep-Link wa.me/62... + Update Status ERP ke ready_for_production"]
    E2 --> F2["Update Status ERP ke ready_for_production"]
```

### Langkah-Langkah Detil:
1. **Trigger Modal**:
   - Di-trigger saat tombol *"Approve Desain & Kirim ke Produksi"* di modal Penjualan diklik, ATAU saat kartu order di Kanban Timeline di-drag ke kolom *Siap Produksi*.
2. **Form SPK Vendor**:
   - **Vendor Select**: Dropdown data vendor/supplier yang diambil dari API GET `/suppliers` (memuat nama & nomor HP vendor). Menyediakan juga opsi *Internal In-House*.
   - **Bahan / Sticker**: Terisi otomatis dari item order (misal: `Vinyl Ritrama Glossy`).
   - **Ukuran Cetak**: Terisi otomatis dari ukuran item (misal: `200 x 100 cm`).
   - **Jumlah (Qty)** & **Finishing**: Terisi otomatis dari spesifikasi order.
   - **Link Google Drive**: Input URL Google Drive (misal: `https://drive.google.com/file/d/...`) file cetak asli. Terdeteksi otomatis jika link sudah ada di catatan order.
   - **Pratinjau Teks WA**: Textarea read-only yang menampilkan draf pesan WA secara *real-time*.
3. **Eksekusi & Status Advancement**:
   - Membuka URL `https://wa.me/{formattedPhone}?text={encodedMessage}` pada jendela baru.
   - Mengubah status order di ERP ke `ready_for_production` via API PUT `/orders/{orderId}`.

---

## 3. Prasyarat Arsitektur & Isolasi Modul (Decoupled Requirement)

> [!IMPORTANT]
> **ATURAN ISOLASI MODUL (SANGAT KRITIS)**:  
> Untuk mencegah kesalahan yang mengganggu modul live Penjualan & Timeline yang sedang dipakai operasional kantor, pengembangan wajib mengikuti aturan berikut:

1. **Modul Mandiri Terisolasi**:
   - Buat berkas JS tersendiri: `frontend/modules/pages/spk-vendor-modal.js`.
   - **Dilarang** menyisipkan/mengedit fungsi internal inti di `orders-detail-modal.js` atau `timeline.js` secara langsung tanpa *protective boundary*.
2. **Global Export & Safe Access**:
   - Daftarkan fungsi ke `window` secara eksplisit: `window.openSpkVendorModal`, `window.sendSpkVendorViaWa`, dll.
   - Selalu periksa ketersediaan fungsi sebelum dipanggil (`if (typeof window.openSpkVendorModal === 'function')`).
3. **Defensive Fallback & Safety Guard**:
   - Pembacaan variabel alur status wajib menggunakan pembacaan aman agar jika modul gagal dimuat, modal Penjualan dan Timeline **tetap 100% bisa dibuka dan berfungsi tanpa runtime error**.

---

## 4. Format Pesan WhatsApp & Data Payload

### Format Pesan WhatsApp Standard:
```text
*SPK CETAK & PRODUKSI VENDOR*
📋 *No. Order*: {nomor_order}
👤 *Customer*: {customer_nama}
🏷️ *Bahan/Sticker*: {bahan}
📐 *Ukuran Cetak*: {ukuran}
📦 *Jumlah*: {qty}
✂️ *Finishing*: {finishing}

🔗 *Link File Cetak (Google Drive)*:
{gdrive_url}

_Mohon diproses kak, Terima kasih!_
```

### Payload API PUT `/orders/{orderId}`:
```json
{
  "status": "ready_for_production",
  "catatan_spk": "*SPK CETAK & PRODUKSI VENDOR*..."
}
```

---

## 5. Komponen UI (HTML & CSS Standard)

### Markup Modal (`frontend/index.html`):
Modal ditempatkan sebelum penutup `</body>` menggunakan struktur standard ERP:
- Sub-container `.modal.spk-vendor-modal`
- Kelas CSS khusus di `frontend/styles/_core.css`:
  - `.spk-vendor-modal`
  - `.spk-vendor-body`
  - `.spk-vendor-summary`
  - `.spk-vendor-label`
  - `.spk-vendor-grid`
  - `.spk-vendor-hint`
  - `.spk-vendor-wa-preview`
  - `.spk-vendor-foot`

> [!NOTE]
> Jangan gunakan inline attribute `style="..."` pada elemen HTML baru agar memenuhi aturan *CSS debt ratchet* repo (`node frontend/tools/css-debt.js`).

---

## 6. Prosedur Branching, Testing & Deploy

1. **Branching**:
   ```bash
   git checkout -b feat/spk-vendor-modal
   ```
2. **Local Testing**:
   - Jalankan local frontend di `http://localhost:8788`.
   - Uji coba skenario: login sebagai Desainer, buka modal Penjualan, klik *"Approve Desain & Kirim ke Produksi"*, isi link Drive, dan uji tombol kirim WA & simpan tanpa WA.
3. **Build & Asset Versioning**:
   ```bash
   cd frontend
   npm run css                          # Rebuild assets/app.css via PostCSS
   node tools/css-debt.js               # Verifikasi utang CSS
   node tools/asset-version.js --set YYYYMMDD-spk-vendor # Bump 2-tier cache token
   ```
4. **Pull Request & Code Review**:
   - Ajukan PR ke `main` setelah seluruh pengujian lokal berhasil.
