# LACOS WebApp Interactive Guidebook

Status: HTML skeleton v0.1
Last updated: 2026-06-09

Folder ini adalah source awal untuk guidebook interaktif WebApp LACOS.

## File

- `index.html` - struktur guidebook dan mock module.
- `styles.css` - design token, layout, komponen, responsive, dan print style dasar.
- `app.js` - state demo Penjualan, Calculator, active nav, print action, dan checklist lokal.

## Cakupan Prototype

- Gambaran Sistem.
- Alur Bisnis Utama.
- Penjualan dan Order.
- Calculator.
- Timeline Produksi.
- Produk.
- Bahan Baku dan Stok.
- Pengadaan dan Hutang.
- Keuangan.
- Training Curriculum.
- Troubleshooting.

## Cara Buka

Buka langsung:

```text
docs/guidebook/index.html
```

Atau jalankan static server dari root repo:

```powershell
python3 -m http.server 8899
```

Lalu buka:

```text
http://localhost:8899/docs/guidebook/
```

## Prinsip

- HTML adalah source utama untuk visual dan latihan interaktif.
- PDF nanti dibuat dari HTML dengan print/export flow.
- Demo memakai dummy data, tidak connect ke backend.
- Tidak memakai data customer asli.
- Visual mengikuti arah WebApp LACOS secukupnya, tanpa menjadi aplikasi penuh.
