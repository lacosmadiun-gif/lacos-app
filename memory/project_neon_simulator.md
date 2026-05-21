# Neon Sign LED Simulator

## Kalkulasi panjang LED dipindah ke Worker (server-side)

Alasan: IP protection — algoritma opentype path tracing + divisor kalibrasi per font adalah competitive advantage.

**How to apply:**
- Jangan pindahkan logika kalkulasi ke client side lagi
- Endpoint: `POST /public/neon/calc` — body `{fontKey, text, heightCm}`, returns `{ledCm, wCm, hCm}`
- Landing page hanya UI + fetch call, tidak ada math
- Worker bundling: wajib `npm install` di `worker/` sebelum deploy karena pakai `opentype.js` npm package

## Kalibrasi divisor per font
- Divisor = 2 untuk semua font (script dan sans) — dikalibrasi dari pengukuran fisik neon
- Divisor disimpan di `settings.neon_font_divisors` (Supabase), bisa diubah dari webapp tanpa redeploy
- Worker baca divisor tiap request dari settings

## SVG dimension annotation di dalam preview box
- SVG `position:absolute; inset:0; overflow:visible` di dalam `.neon-preview-box`
- `updateNeonPreview()` menggunakan `box.innerHTML = ...` yang wipe SVG → harus `box.appendChild(svg)` setelah set innerHTML
- Ukur posisi teks dari `getBoundingClientRect()` pada semua `<span>` untuk presisi
