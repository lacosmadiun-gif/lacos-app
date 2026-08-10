# SDM, Kontrak Kerja & Kepatuhan Ketenagakerjaan

> Status per 2026-08-11. Konteks kerja penyusunan dokumen kepegawaian Lacos menjelang
> transisi manager. Baca bersama [[project_manager_transition_finreset]].
>
> ⚠️ **File ini sengaja hanya memuat konteks perusahaan.** Dokumen kontrak, angka gaji,
> dan catatan pribadi TIDAK disimpan di repo — lihat bagian "Lokasi dokumen" di bawah.

## Kondisi awal (temuan 2026-08-10/11)

Perusahaan belum memenuhi sebagian besar kewajiban ketenagakerjaan dasar:

- **Tidak ada perjanjian kerja tertulis untuk siapa pun**, termasuk karyawan dengan masa
  kerja 5+ tahun. Konsekuensi hukum: PKWT wajib tertulis; tanpa itu hubungan kerja demi
  hukum menjadi **PKWTT (karyawan tetap)**. Jadi seluruh karyawan berstatus tetap, dan
  kewajiban pesangonnya dihitung dari masa kerja penuh — kewajiban tersembunyi yang tidak
  muncul di neraca manapun.
- **Status BPJS Ketenagakerjaan & Kesehatan perlu diverifikasi.** Pendaftaran pekerja
  diwajibkan UU 24/2011 bagi semua pemberi kerja tanpa batas minimum jumlah karyawan.
  Risiko praktis terdekat: kecelakaan kerja tanpa JKK di bengkel dengan laser, CNC, dan
  pemasangan di ketinggian — seluruh biaya pengobatan dan santunan jadi tanggungan
  perusahaan. **Prioritas pertama untuk diselesaikan.**
- **Tidak ada Peraturan Perusahaan** → tidak ada dasar hukum untuk sistem SP/sanksi.
- **Tidak ada sistem reward & punishment.** Kesalahan tidak ditegur langsung; berujung
  saling diam. Ini gejala tidak adanya standar tertulis, bukan masalah karakter orang —
  karena itu urutan perbaikannya **SOP dulu, reward, baru sanksi.**
- WLKP (wajib lapor ketenagakerjaan tahunan) perlu dicek sudah/belum.

**Estimasi biaya kepatuhan: ±Rp7,5jt/bulan** (BPJS ±2,5 + cadangan THR 2,0 + penyesuaian
lembur 1,0 + dana reward 1,5 + pelatihan/K3 0,5). Bandingkan dengan eksposur pidana dan
kewajiban pesangon tersembunyi yang tumbuh tiap bulan.

## Peta jabatan

**7 orang termasuk manager, satu orang per peran, tanpa cadangan di peran manapun.**

| Peran | Jumlah | Masa kerja pemegang |
|---|---|---|
| Design Grafis | 1 | ±2 th |
| Customer Service | 1 | ±4 bln |
| Operator Mesin (CNC router **+** laser, rangkap) | 1 | ±6 bln |
| Digital Marketing Retail | 1 | 1 th 6 bln |
| Tukang / Fabricator | 1 | 3 th |
| Office Boy | 1 | 3–4 th |

> 📄 **Data per orang (nama, tanggal mulai, gaji, NIK, status BPJS) sengaja TIDAK
> disimpan di repo.** Ada di `Lacos-SDM` — lihat "Lokasi dokumen".
>
> ⛔ **Jangan menuliskan penilaian kinerja individu di file ini.** Repo ini akan
> diserahkan ke perusahaan dan bisa dibaca siapa saja yang memegangnya. Penilaian orang
> tempatnya di dokumen evaluasi tertutup, bukan di memory repo.

### Risiko struktural (soal peran, bukan soal orangnya)

- 🔴 **Peran Operator Mesin memegang 2 mesin sekaligus tanpa pendamping.** Peran ini
  absen = seluruh produksi berhenti. Ini risiko rancangan organisasi, bukan soal siapa
  yang mengisinya. **Operator kedua layak dipertimbangkan untuk ketahanan** — terpisah
  dari pertanyaan kapasitas.
- Peran **Customer Service** menjaga gerbang penawaran (SPH) tetapi baru terisi ±4 bulan.
  Perlu program product knowledge terstruktur — ini kewajiban perusahaan menyediakan
  pelatihan, bukan kekurangan pemegangnya.
- Peran **Digital Marketing Retail** belum punya ukuran hasil sama sekali (berapa lead
  yang dihasilkan, berapa yang jadi order). **Ukur dulu sebelum menyimpulkan apa pun.**
- Peran **Office Boy** di bengkel fabrikasi umumnya dapat dikembangkan menjadi asisten
  fabrikasi — opsi penambahan kapasitas termurah, **dengan persetujuan yang bersangkutan
  dan penyesuaian upah.**

Peran fungsional di ERP (`worker/index.js` — `ROLE_KINDS`): `admin`, `cs`, `design`,
`production`, plus preset **Kasir** di User Manager. **Kontrak kerja dan hak akses sistem
sebaiknya memakai peta jabatan yang sama** — jangan bikin dua taksonomi.

## SOP produksi

Lokasi: **`G:\SOP`** (⚠️ **di luar repo, tidak ikut ter-sync git**). Isi: Ketentuan Umum
Produksi (PROD/000), SOP Operator Laser CO2 (001), SOP Operator CNC Router (002), Panduan
Teknik per mesin, + PDF hasil build (`tools/build_pdf.py`).

Kualitasnya sudah baik: pemisahan dokumen umum vs per-mesin, aturan "setiap aturan hanya
punya satu rumah", batas kewenangan operator vs teknisi, prinsip *"Ragu = berhenti dan
bertanya."*

**Dua hal yang memblokir:**
1. ⛔ **Jabatan "Penanggung Jawab Produksi" belum terisi** — dokumennya sendiri menyatakan
   SOP tidak dapat disahkan sebelum ada orangnya. Terpenuhi begitu manager menjabat.
2. **SOP/PROD/003 Plotter Cutting belum disusun** padahal plotter sudah dipakai.

## Temuan operasional dari ERP (168 order, 7 Juli–10 Agustus 2026)

- **`draft` = tahap SPH/penawaran**, bukan order tertahan. Dikonfirmasi saat customer deal
  — itu cara membuka kartu di modul Timeline.
- **Corong SPH:** 76% menang per jumlah, tapi hanya **53% per nilai**. Penawaran kecil
  hampir selalu deal, penawaran besar tidak. Rp44jt SPH terbuka, Rp43,8jt di antaranya
  tidak tersentuh 6–33 hari; dua SPH senilai Rp11,8jt tidak pernah dibuka lagi setelah
  diterbitkan.
- **Sistem tidak bisa membedakan** SPH *masih ditimbang* / *ditolak* / *terlupakan* —
  ketiganya berstatus `draft` identik. Win rate tidak terukur, follow-up tidak bisa
  ditegakkan. Usulan: kolom `followup_at`, status `lost` + alasan kalah, penanda SPH >14 hari.
- **WIP nyata cuma 16 order / Rp7,7jt**; `in_production` hanya 3 order / Rp500rb.
  **Fabrikasi tidak kekurangan orang — kekurangan pekerjaan.** Ambang balik modal 1
  fabricator = Rp4,45jt omzet tambahan/bulan (biaya all-in ±Rp2,85jt ÷ marjin kontribusi 64%).
- **46,4% order selesai lewat deadline** (rata-rata telat 3,5 hari) padahal siklus median
  hanya 2 hari dan antrian kosong → **pola beban bergelombang**, bukan kekurangan
  kapasitas. Menambah orang tidak memperbaiki gelombang; aliran masuk yang lebih rata
  (kontrak maintenance) yang memperbaiki.
- **Rp7,1jt order berstatus `production_done`** sampai 34 hari — barang jadi, jurnal
  pendapatan belum terbit karena status belum `done`.
- **`order_stage_deadlines` masih 0 baris** — fitur sudah dibangun, belum pernah dipakai.
  Ini penyebab utama "tidak punya data" untuk keputusan kapasitas.
- **22,5% order kena revisi** (`orders.revision_count`), tapi **biaya rework tidak pernah
  dibebankan ke HPP order** — bahan terpakai 2×, tercatat 1×. Ini menjelaskan margin
  30–50% yang tidak jadi laba, **dan diduga kuat penyumbang saldo Persediaan yang negatif**
  (lihat [[project_manager_transition_finreset]]).
- **18% isi tabel `orders` adalah sampah** — ERP dipakai sebagai kalkulator hitung-bahan
  ("hitung habis bahan", "untuk pembuatan SPH"), entri kosong, dan dobel input. Modul
  Calculator kemungkinan belum bisa menghitung habis-bahan, atau tim belum tahu ada.
  ⚠️ Ini ancaman langsung ke KPI disiplin entry cutover 25 Agustus.

## Urutan kerja yang disepakati

1. Berita acara kondisi awal (belum dibuat — **Lampiran C**)
2. Kontrak kerja Manager + surat kuasa (**draft selesai**)
3. Peta jabatan + uraian tugas
4. Kontrak kerja 6 karyawan (**belum dibuat — pekerjaan berikutnya**)
5. Peraturan Perusahaan → daftarkan ke Disnaker
6. Isi jabatan Penanggung Jawab Produksi → SOP berlaku

## Lokasi dokumen

- **`C:\Users\kalon\Documents\Lacos-SDM\`** — seluruh draft kontrak & catatan.
  ⚠️ **Di luar repo dan di luar OneDrive — tidak ter-sync ke device lain.** Sengaja:
  isinya akan memuat gaji dan data pribadi karyawan, tidak layak masuk repo yang
  di-push ke GitHub dan akan diserahkan ke perusahaan.
- **`G:\SOP\`** — SOP produksi, juga di luar repo.

## Catatan verifikasi

Angka UMK, tarif iuran BPJS, dan rujukan peraturan **wajib dicek ulang ke Disnaker Kota/Kab.
Madiun** (konsultasi gratis) sebelum dokumen ditandatangani. Semua rujukan hukum di draft
adalah kerangka kerja, bukan opini hukum.
