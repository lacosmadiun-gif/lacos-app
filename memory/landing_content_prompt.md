---
name: landing-content-prompt
description: Prompt penulisan artikel blog LACOS hasil ekstraksi voice & topik dari chat WhatsApp customer asli — cegah artikel generic
metadata:
  type: project
---

Prompt/brief penulisan artikel untuk `/media` (blog landing page) ada di [landing/CONTENT_PROMPT.md](../landing/CONTENT_PROMPT.md). Dibuat 2026-07-01 dengan menganalisa 21 file chat WhatsApp customer service LACOS asli (Mei 2022–Juni 2026) via subagent, untuk ekstrak: gaya bahasa otentik, topik/FAQ yang benar-benar sering ditanyakan, keberatan customer + jawaban yang efektif closing, jargon industri asli (bibir huruf, lis, akrilik santan/susu, frontlight/backlight, dll), dan bank angle artikel dari skenario nyata (klinik cabang baru, reparasi neon box, reseller kecamatan, signage instansi, dll).

**Why:** User eksplisit minta prompt artikel yang "ga generic" — baik gaya penulisan maupun isi konten — karena artikel generic AI-blog jadi salah satu kontributor thin-content di GSC (lihat [[landing_seo_indexing]]).

**How to apply:** Sebelum menulis/generate artikel baru untuk blog LACOS, baca `landing/CONTENT_PROMPT.md` dulu — jangan re-derive voice/topik dari nol. Dua file chat WhatsApp ("bu Ayu bos lacos", "LACOS ADVERTISING") dikeluarkan dari analisa karena isinya chat internal tim/operasional, bukan customer. Catatan etika penting: bank angle di file tersebut terinspirasi dari klien nyata (ZAP Clinic, Bulog, PLN, Dinas Lingkungan Hidup Kota Madiun, dll) — artikel publik TIDAK boleh menyebut nama klien/instansi asli tanpa izin tertulis, harus pakai deskriptor generik.

Data mentah chat WhatsApp (hasil extract 23 zip dari Downloads) tersimpan sementara di scratchpad session — tidak persisten, tidak masuk repo.
