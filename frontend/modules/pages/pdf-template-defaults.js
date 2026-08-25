          // ─── PDF TEMPLATE ENGINE ─────────────────────────────────────────────────
          const _PDF_DEFAULT_TEMPLATES = {
            brief: `<div style="background:#070707;color:#fff;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding-bottom:40px;"><div style="background:#121212;padding:40px 40px 80px 40px;border-bottom-left-radius:40px;border-bottom-right-radius:40px;border-bottom:1px solid #333;"><div style="display:flex;justify-content:space-between;align-items:flex-start;"><div><h1 style="color:#fff;font-size:46px;margin:0;line-height:1;font-family:'Oswald',Arial,sans-serif;text-transform:uppercase;">Production<br>Blueprint</h1><p style="color:#aaa;font-size:14px;margin-top:12px;max-width:300px;line-height:1.5;">LACOS — Premium Manufacturing Platform.</p></div><div><img src="https://i.imgur.com/Rshbnt1.png" style="height: var(--control-h);object-fit:contain;"></div></div></div><div style="margin:-50px 40px 0 40px;background:#c02428;border-radius:20px;padding:30px;display:flex;justify-content:space-between;color:#fff;position:relative;z-index:2;box-shadow: var(--shadow-lg);"><div><h3 style="margin:0;font-size:14px;opacity:.9;text-transform:uppercase;letter-spacing:1px;">Document To</h3><h2 style="margin:8px 0 0 0;font-size:26px;">LACOS Client</h2><p style="margin:5px 0 0 0;font-size:13px;opacity:.9;">Estimasi Biaya &amp; Spesifikasi Produksi</p></div><div style="text-align:right;"><div style="font-size:13px;opacity:.9;margin-bottom:5px;">Date: <strong>{{tanggal}}</strong></div><div style="font-size:13px;opacity:.9;margin-bottom:15px;">No: <strong>{{nomor}}</strong></div><div style="background:#fff;padding:6px 20px;border-radius:20px;display:inline-block;font-weight:bold;font-size:22px;color:#c02428;">{{total}}</div></div></div><div style="padding:28px 40px;"><table style="width:100%;border-collapse:collapse;margin-bottom:30px;"><tr style="background:#1a1a1a;color:#fff;font-size:13px;text-transform:uppercase;letter-spacing:1px;"><th style="padding:16px 20px;text-align:left;border-top-left-radius:10px;border-bottom-left-radius:10px;">Item Description</th><th style="padding:16px 20px;text-align:right;border-top-right-radius:10px;border-bottom-right-radius:10px;">Specification</th></tr>{{#each rows}}<tr style="border-bottom:1px solid #333;"><td style="padding:10px 20px;font-weight:bold;color:#e2e8f0;">{{label}}</td><td style="padding:10px 20px;text-align:right;color:#aaa;">{{value}}</td></tr>{{/each}}</table><div style="text-align:right;font-weight:bold;font-size:18px;margin-bottom:40px;padding-right:15px;color:#fff;">ESTIMASI TOTAL: <span style="border:2px solid #c02428;padding:6px 20px;border-radius:30px;margin-left:15px;display:inline-block;">{{total}}</span></div><div style="display:flex;gap:20px;margin-bottom:40px;"><div style="background:#121212;border-radius: var(--r);padding:24px;border:1px solid #333;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;">{{#if qr_dataurl}}<img src="{{qr_dataurl}}" width="120" height="120" style="display:block;">{{else}}<div style="width:120px;height:120px;background:#222;border-radius: var(--r-sm);"></div>{{/if}}<div style="font-size:11px;color:#888;text-transform:uppercase;letter-spacing:.5px;text-align:center;">Scan untuk lihat estimasi</div></div><div style="flex:1;background:#121212;border-radius: var(--r);padding:24px;border:1px solid #333;display:flex;flex-direction:column;justify-content:center;"><div style="font-size:11px;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;">Informasi Estimasi</div><p style="font-size:13px;color:#ccc;line-height:1.8;margin:0;">{{catatan}}</p></div></div><div style="display:flex;gap:20px;"><div style="flex:1.2;background:#1a1a1a;color:#e2e8f0;border:1px solid #333;border-radius:16px;padding:25px;"><h4 style="margin:0 0 12px 0;font-size:14px;text-transform:uppercase;letter-spacing:1px;color:#fff;">Terms &amp; Conditions</h4><ul style="margin:0;padding-left:18px;font-size:12px;opacity:.95;line-height:1.6;color:#aaa;"><li style="margin-bottom:6px;">Estimasi bersifat tidak mengikat.</li><li style="margin-bottom:6px;">Harga final dapat disesuaikan setelah cek file desain.</li><li>Berlaku toleransi akurasi warna dan ukuran aktual.</li></ul></div><div style="flex:1;background:#c02428;color:#fff;border-radius:16px;padding:25px;"><h4 style="margin:0 0 12px 0;font-size:14px;text-transform:uppercase;letter-spacing:1px;">Find Us</h4><div style="font-size:12px;line-height:1.8;"><strong>WA:</strong> +62 818-0339-0888<br><strong>Email:</strong> hello@lacos.id<br><strong>Web:</strong> www.lacos.id<br><strong>Location:</strong> Madiun, Jawa Timur</div></div><div style="flex:.8;text-align:center;display:flex;flex-direction:column;justify-content:center;"><div style="font-family:'Brush Script MT',cursive,sans-serif;font-size:42px;color:#fff;line-height:1;">Lacos</div><div style="font-size:13px;font-weight:bold;margin-top:8px;color:#ddd;">System Generated</div><div style="font-size:11px;background:#fff;color:#c02428;padding:4px 12px;border-radius: var(--r);display:inline-block;margin:8px auto 0;font-weight:bold;">VALID ESTIMATE</div></div></div></div></div>`,

            invoice: `<div style="background:#fff;color:#111;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:48px;"><div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:28px;border-bottom:2px solid #111;margin-bottom:28px;"><div><div style="font-size:32px;font-weight:900;letter-spacing:-1px;">NOTA</div><div style="font-size:12px;color:#888;margin-top:6px;text-transform:uppercase;letter-spacing:1px;">LACOS Premium Manufacturing</div></div><div style="text-align:right;font-size:13px;color:#555;"><div style="margin-bottom:4px;">No. Order: <strong style="color:#111;">{{nomor_order}}</strong></div><div style="margin-bottom:4px;">Tanggal: <strong style="color:#111;">{{tanggal_order}}</strong></div><div>Operator: {{operator}}</div></div></div><div style="background:#f5f5f5;border-radius: var(--r-sm);padding:18px 22px;margin-bottom:28px;"><div style="font-size:11px;color:#999;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Kepada</div><div style="font-size:20px;font-weight:700;">{{customer_nama}}</div>{{#if customer_telp}}<div style="font-size:13px;color:#666;margin-top:4px;">{{customer_telp}}</div>{{/if}}</div><table style="width:100%;border-collapse:collapse;margin-bottom:24px;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;letter-spacing:.5px;"><th style="padding:10px 14px;text-align:left;border-radius:6px 0 0 6px;">Item</th><th style="padding:10px 14px;text-align:center;">Qty</th><th style="padding:10px 14px;text-align:right;">Harga Sat.</th><th style="padding:10px 14px;text-align:right;border-radius:0 6px 6px 0;">Subtotal</th></tr></thead><tbody>{{#each items}}<tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;font-weight:500;">{{nama}}</td><td style="padding:10px 14px;text-align:center;color:#666;">{{qty}} {{satuan}}</td><td style="padding:10px 14px;text-align:right;color:#666;">{{harga}}</td><td style="padding:10px 14px;text-align:right;font-weight:600;">{{subtotal}}</td></tr>{{/each}}</tbody></table><div style="display:flex;justify-content:flex-end;margin-bottom:28px;"><div style="width:260px;"><div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee;font-size:13px;color:#555;"><span>Subtotal</span><span>{{subtotal}}</span></div>{{#if dp}}<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee;font-size:13px;color:#555;"><span>DP Dibayar</span><span>- {{dp}}</span></div>{{/if}}<div style="display:flex;justify-content:space-between;padding:10px 0;font-size:15px;font-weight:700;"><span>Sisa Bayar</span><span>{{sisa}}</span></div><div style="text-align:center;margin-top:6px;">{{#ifEq status "Lunas"}}<div style="background:#16a34a;color:#fff;padding:6px 20px;border-radius:20px;font-size:11px;font-weight:700;display:inline-block;letter-spacing:1px;">LUNAS</div>{{/ifEq}}{{#ifEq status "Belum Bayar"}}<div style="background:#dc2626;color:#fff;padding:6px 20px;border-radius:20px;font-size:11px;font-weight:700;display:inline-block;letter-spacing:1px;">BELUM LUNAS</div>{{/ifEq}}</div></div></div>{{#if catatan}}<div style="padding:14px 18px;background:#fffbeb;border-radius: var(--r-sm);border-left:3px solid var(--warning);font-size:13px;color:#666;margin-bottom:28px;"><strong>Catatan:</strong> {{catatan}}</div>{{/if}}<div style="padding-top:20px;border-top:1px solid #eee;display:flex;justify-content:space-between;align-items:center;"><div style="font-size:12px;color:#aaa;">Terima kasih atas kepercayaan Anda.</div><div style="font-size:22px;font-weight:900;color:#111;letter-spacing:-.5px;">LACOS</div></div></div>`,

            sph: `<div style="background:#fff;color:#111;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:46px;"><div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:22px;border-bottom:3px solid #111;margin-bottom:26px;"><div><div style="font-size:11px;color:#777;text-transform:uppercase;letter-spacing:1.4px;margin-bottom:8px;">Surat Penawaran Harga</div><div style="font-size:34px;font-weight:900;letter-spacing:-.8px;">SPH</div><div style="font-size:13px;color:#555;margin-top:6px;">LACOS Indonesia</div></div><div style="text-align:right;font-size:12px;color:#555;line-height:1.7;"><div>No. SPH: <strong style="color:#111;">{{nomor_sph}}</strong></div><div>No. Order: <strong style="color:#111;">{{nomor_order}}</strong></div><div>Tanggal: <strong style="color:#111;">{{tanggal_sph}}</strong></div><div>Berlaku sampai: <strong style="color:#111;">{{berlaku_sampai}}</strong></div></div></div><div style="display:flex;gap:18px;margin-bottom:26px;"><div style="flex:1;background:#f6f7f9;border-radius:10px;padding:16px 18px;"><div style="font-size:10px;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Kepada</div><div style="font-size:19px;font-weight:800;">{{customer_nama}}</div>{{#if customer_telp}}<div style="font-size:13px;color:#666;margin-top:4px;">{{customer_telp}}</div>{{/if}}</div><div style="width:230px;background:#111;color:#fff;border-radius:10px;padding:16px 18px;"><div style="font-size:10px;color:#bbb;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Total Penawaran</div><div style="font-size:22px;font-weight:900;">{{total}}</div></div></div><table style="width:100%;border-collapse:collapse;margin-bottom:24px;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;letter-spacing:.5px;"><th style="padding:10px 12px;text-align:center;border-radius:7px 0 0 7px;width:38px;">No</th><th style="padding:10px 12px;text-align:left;">Deskripsi</th><th style="padding:10px 12px;text-align:center;">Qty</th><th style="padding:10px 12px;text-align:right;">Harga</th><th style="padding:10px 12px;text-align:right;border-radius:0 7px 7px 0;">Subtotal</th></tr></thead><tbody>{{#each items}}<tr style="border-bottom:1px solid #eee;"><td style="padding:10px 12px;text-align:center;color:#777;">{{no}}</td><td style="padding:10px 12px;font-weight:600;">{{deskripsi}}</td><td style="padding:10px 12px;text-align:center;color:#666;">{{qty}} {{satuan}}</td><td style="padding:10px 12px;text-align:right;color:#666;">{{harga}}</td><td style="padding:10px 12px;text-align:right;font-weight:700;">{{subtotal}}</td></tr>{{/each}}</tbody></table><div style="display:flex;justify-content:flex-end;margin-bottom:24px;"><div style="width:280px;"><div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee;font-size:13px;color:#555;"><span>Subtotal</span><span>{{subtotal}}</span></div>{{#if diskon_nom}}<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee;font-size:13px;color:#555;"><span>Diskon {{diskon_pct}}%</span><span>- {{diskon_nom}}</span></div>{{/if}}<div style="display:flex;justify-content:space-between;padding:11px 0;font-size:16px;font-weight:900;"><span>Total</span><span>{{total}}</span></div></div></div>{{#if catatan}}<div style="padding:13px 16px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:8px;font-size:13px;color:#555;margin-bottom:22px;"><strong>Catatan:</strong> {{catatan}}</div>{{/if}}<div style="display:flex;gap:22px;margin-top:24px;"><div style="flex:1;"><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;margin-bottom:8px;">Syarat dan Ketentuan</div><ul style="margin:0;padding-left:17px;font-size:12px;color:#555;line-height:1.7;">{{#each terms}}<li>{{this}}</li>{{/each}}</ul></div><div style="width:190px;text-align:center;"><div style="font-size:12px;color:#777;margin-bottom:46px;">Hormat kami,</div><div style="font-size:18px;font-weight:900;">LACOS</div><div style="font-size:11px;color:#777;margin-top:4px;">{{created_by}}</div></div></div></div>`,

            laporan_produk: `<div style="background:#fff;color:#111;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;"><div style="background:#c02428;padding:26px 32px 20px;display:flex;justify-content:space-between;align-items:flex-start;"><div><div style="font-size:10px;text-transform:uppercase;letter-spacing:1.5px;color:rgba(255,255,255,.7);margin-bottom:6px;">Laporan Produk</div><div style="font-size:22px;font-weight:800;color:#fff;letter-spacing:-.3px;">{{produk_nama}}</div><div style="font-size:11px;color:rgba(255,255,255,.65);margin-top:6px;">Dicetak: {{tanggal_cetak}}</div></div><div style="text-align:right;"><div style="font-size:20px;font-weight:900;color:#fff;letter-spacing:-.5px;">LACOS</div><div style="font-size:10px;color:rgba(255,255,255,.55);margin-top:3px;text-transform:uppercase;letter-spacing:1px;">Database App</div></div></div><div style="display:grid;grid-template-columns:{{#if dimensi}}1fr 1fr 1fr{{else}}1fr 1fr{{/if}};border-bottom:1px solid #e8e8e8;"><div style="padding:16px 22px;border-right:1px solid #e8e8e8;"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:5px;">HPP / pcs</div><div style="font-size:17px;font-weight:700;">{{hpp}}</div><div style="font-size:10px;color:#999;margin-top:3px;">biaya produksi</div></div><div style="padding:16px 22px;{{#if dimensi}}border-right:1px solid #e8e8e8;{{/if}}"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:5px;">Harga Jual / pcs</div><div style="font-size:17px;font-weight:700;color:#c02428;">{{harga_jual}}</div><div style="font-size:10px;color:#999;margin-top:3px;">{{#if is_kustom}}<span style="background:#f0f0f0;color:#666;padding:1px 6px;border-radius:10px;font-size:9px;margin-right:3px;">kustom</span>{{/if}}{{margin_aktual_str}}</div></div>{{#if dimensi}}<div style="padding:16px 22px;"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:5px;">Dimensi</div><div style="font-size:17px;font-weight:700;">{{dimensi}}</div><div style="font-size:10px;color:#999;margin-top:3px;">{{jumlah_pcs}} pcs</div></div>{{/if}}</div><div style="padding:22px 32px 0;"><div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#999;margin-bottom:10px;">Opsi harga per margin{{#if is_kustom}} <span style="font-weight:400;text-transform:none;letter-spacing:0;color:#bbb;margin-left:4px;">(referensi)</span>{{/if}}</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:22px;">{{#each margin_rows}}<div style="border:{{#if aktif}}1.5px solid #c02428{{else}}0.5px solid #e0e0e0{{/if}};border-radius:8px;padding:12px 14px;"><div style="font-size:10px;color:#999;margin-bottom:4px;">{{label}}{{#if aktif}} <span style="font-size:9px;font-weight:700;background:#c02428;color:#fff;padding:1px 6px;border-radius:10px;">aktif</span>{{/if}}</div><div style="display:inline-block;font-size:11px;font-weight:700;padding:2px 9px;border-radius:20px;background:#fff0f0;color:#a32d2d;margin-bottom:6px;">{{persen}}</div><div style="font-size:14px;font-weight:700;color:{{#if aktif}}#c02428{{else}}#111{{/if}};">{{harga}}</div></div>{{/each}}</div></div>{{#if bahan_rows}}<div style="padding:0 32px;"><hr style="border:none;border-top:0.5px solid #eee;margin:0 0 20px;"><div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#999;margin-bottom:10px;">Breakdown bahan</div><table style="width:100%;border-collapse:collapse;"><thead><tr style="background:#111;"><th style="padding:8px 11px;font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:600;color:#fff;text-align:left;">Bahan</th><th style="padding:8px 11px;font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:600;color:#fff;text-align:right;">Qty Beli</th><th style="padding:8px 11px;font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:600;color:#fff;text-align:right;">Qty Pakai</th><th style="padding:8px 11px;font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:600;color:#fff;text-align:right;">Cost Prop</th><th style="padding:8px 11px;font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:600;color:#fff;text-align:right;">Cost Beli</th></tr></thead><tbody>{{#each bahan_rows}}{{#if is_grup}}<tr style="background:#faf3f3;"><td colspan="3" style="padding:9px 11px;border-top:1.5px solid #c02428;border-bottom:0.5px solid #eadada;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#c02428;">{{nama}}</td><td style="padding:9px 11px;border-top:1.5px solid #c02428;border-bottom:0.5px solid #eadada;font-size:11px;text-align:right;font-weight:800;color:#c02428;">{{cost_prop}}</td><td style="padding:9px 11px;border-top:1.5px solid #c02428;border-bottom:0.5px solid #eadada;"></td></tr>{{else}}<tr><td style="padding:9px 11px;border-bottom:0.5px solid #f0f0f0;font-size:12px;font-weight:600;color:#111;">{{nama}}</td><td style="padding:9px 11px;border-bottom:0.5px solid #f0f0f0;font-size:12px;text-align:right;color:#666;">{{qty_beli}}</td><td style="padding:9px 11px;border-bottom:0.5px solid #f0f0f0;font-size:12px;text-align:right;color:#666;">{{qty_pakai}}</td><td style="padding:9px 11px;border-bottom:0.5px solid #f0f0f0;font-size:12px;text-align:right;color:#444;">{{cost_prop}}</td><td style="padding:9px 11px;border-bottom:0.5px solid #f0f0f0;font-size:12px;text-align:right;font-weight:600;color:#111;">{{cost_beli}}</td></tr>{{/if}}{{/each}}</tbody><tfoot><tr style="background:#f7f7f7;"><td colspan="3" style="padding:10px 11px;font-size:11px;color:#888;">Total HPP</td><td style="padding:10px 11px;font-size:12px;font-weight:700;color:#111;text-align:right;border-top:0.5px solid #ddd;">{{total_cost_prop}}</td><td style="padding:10px 11px;font-size:12px;font-weight:700;color:#111;text-align:right;border-top:0.5px solid #ddd;">{{total_cost_beli}}</td></tr></tfoot></table></div>{{/if}}<div style="display:flex;justify-content:space-between;align-items:center;padding:13px 32px;background:#f8f8f8;border-top:0.5px solid #eee;margin-top:22px;"><div style="font-size:11px;color:#aaa;">Database App — Lacos</div><div style="font-size:14px;font-weight:900;color:#c02428;letter-spacing:-.3px;">LACOS</div></div></div>`,

            laporan_keuangan: `<div style="background:#fff;color:#111;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:48px;"><div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:24px;border-bottom:2px solid #111;margin-bottom:28px;"><div><div style="font-size:11px;color:#999;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Laporan Keuangan</div><div style="font-size:24px;font-weight:800;">{{#ifEq laporan_type "pl"}}Laba / Rugi{{/ifEq}}{{#ifEq laporan_type "pl-orders"}}P&amp;L per Order{{/ifEq}}{{#ifEq laporan_type "cashflow"}}Arus Kas{{/ifEq}}{{#ifEq laporan_type "neraca"}}Neraca{{/ifEq}}</div><div style="font-size:14px;color:#666;margin-top:4px;">Periode: {{periode}}</div></div><div style="text-align:right;"><div style="font-size:22px;font-weight:900;color:#111;">LACOS</div><div style="font-size:12px;color:#888;margin-top:4px;">Dicetak: {{tanggal_cetak}}</div></div></div>{{#ifEq laporan_type "pl"}}<table style="width:100%;border-collapse:collapse;"><tr style="background:#f5f5f5;"><th colspan="2" style="padding:10px 14px;text-align:left;font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;">Pendapatan</th></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">Total Pendapatan</td><td style="padding:10px 14px;text-align:right;font-weight:600;">{{pendapatan}}</td></tr><tr style="background:#f5f5f5;"><th colspan="2" style="padding:10px 14px;text-align:left;font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;">Beban</th></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">HPP Penjualan</td><td style="padding:10px 14px;text-align:right;">{{beban_hpp}}</td></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">Pembelian Bahan Baku</td><td style="padding:10px 14px;text-align:right;">{{beban_pembelian}}</td></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">Pembayaran Hutang</td><td style="padding:10px 14px;text-align:right;">{{beban_hutang}}</td></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">Beban Lain-lain</td><td style="padding:10px 14px;text-align:right;">{{beban_lain}}</td></tr><tr style="border-top:2px solid #111;"><td style="padding:10px 14px;font-weight:700;">Total Beban</td><td style="padding:10px 14px;text-align:right;font-weight:700;">{{total_beban}}</td></tr><tr style="background:#111;color:#fff;"><td style="padding:12px 14px;font-weight:700;font-size:15px;">Laba Bersih</td><td style="padding:12px 14px;text-align:right;font-weight:700;font-size:15px;">{{laba_bersih}}</td></tr></table>{{/ifEq}}{{#ifEq laporan_type "pl-orders"}}<table style="width:100%;border-collapse:collapse;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;"><th style="padding:9px 10px;text-align:left;">No. Order</th><th style="padding:9px 10px;text-align:left;">Customer</th><th style="padding:9px 10px;text-align:left;">Tanggal</th><th style="padding:9px 10px;text-align:right;">Pendapatan</th><th style="padding:9px 10px;text-align:right;">HPP</th><th style="padding:9px 10px;text-align:right;">Laba</th><th style="padding:9px 10px;text-align:right;">Margin</th></tr></thead><tbody>{{#each orders}}<tr style="border-bottom:1px solid #eee;font-size:12px;"><td style="padding:8px 10px;font-weight:600;">{{nomor}}</td><td style="padding:8px 10px;">{{customer}}</td><td style="padding:8px 10px;color:#888;">{{tanggal}}</td><td style="padding:8px 10px;text-align:right;">{{pendapatan}}</td><td style="padding:8px 10px;text-align:right;color:#888;">{{hpp}}</td><td style="padding:8px 10px;text-align:right;font-weight:600;">{{laba}}</td><td style="padding:8px 10px;text-align:right;color:#888;">{{margin_pct}}</td></tr>{{/each}}</tbody><tfoot><tr style="background:#f5f5f5;font-weight:700;"><td colspan="3" style="padding:10px;">Total</td><td style="padding:10px;text-align:right;">{{total_omzet}}</td><td style="padding:10px;text-align:right;">{{total_hpp}}</td><td style="padding:10px;text-align:right;">{{total_laba}}</td><td></td></tr></tfoot></table>{{/ifEq}}{{#ifEq laporan_type "cashflow"}}<table style="width:100%;border-collapse:collapse;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;"><th style="padding:9px 14px;text-align:left;">Bulan</th><th style="padding:9px 14px;text-align:right;">Inflow</th><th style="padding:9px 14px;text-align:right;">Outflow</th><th style="padding:9px 14px;text-align:right;">Net</th><th style="padding:9px 14px;text-align:right;">Saldo Kumulatif</th></tr></thead><tbody>{{#each months}}<tr style="border-bottom:1px solid #eee;"><td style="padding:9px 14px;font-weight:500;">{{label}}</td><td style="padding:9px 14px;text-align:right;color:#16a34a;">{{inflow}}</td><td style="padding:9px 14px;text-align:right;color:#dc2626;">{{outflow}}</td><td style="padding:9px 14px;text-align:right;font-weight:600;">{{net}}</td><td style="padding:9px 14px;text-align:right;">{{saldo}}</td></tr>{{/each}}</tbody><tfoot><tr style="background:#f5f5f5;font-weight:700;"><td style="padding:10px 14px;">Total</td><td style="padding:10px 14px;text-align:right;color:#16a34a;">{{total_inflow}}</td><td style="padding:10px 14px;text-align:right;color:#dc2626;">{{total_outflow}}</td><td style="padding:10px 14px;text-align:right;">{{net_total}}</td><td></td></tr></tfoot></table>{{/ifEq}}{{#ifEq laporan_type "neraca"}}<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;"><div><div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#888;margin-bottom:12px;">Aset</div><table style="width:100%;border-collapse:collapse;"><tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">Kas &amp; Bank</td><td style="padding:8px 0;text-align:right;font-weight:600;">{{kas}}</td></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">Piutang Usaha</td><td style="padding:8px 0;text-align:right;">{{piutang}}</td></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">Persediaan Bahan</td><td style="padding:8px 0;text-align:right;">{{persediaan}}</td></tr><tr style="border-top:2px solid #111;"><td style="padding:10px 0;font-weight:700;">Total Aset</td><td style="padding:10px 0;text-align:right;font-weight:700;">{{total_aset}}</td></tr></table></div><div><div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#888;margin-bottom:12px;">Liabilitas &amp; Ekuitas</div><table style="width:100%;border-collapse:collapse;"><tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">Hutang Dagang</td><td style="padding:8px 0;text-align:right;">{{hutang_dagang}}</td></tr><tr style="border-bottom:2px solid #111;"><td style="padding:8px 0;font-weight:700;">Total Liabilitas</td><td style="padding:8px 0;text-align:right;font-weight:700;">{{total_liabilitas}}</td></tr><tr><td style="padding:12px 0 8px;">Ekuitas / Modal</td><td style="padding:12px 0 8px;text-align:right;font-weight:700;">{{ekuitas}}</td></tr></table></div></div>{{/ifEq}}</div>`,
          };

          const _TPL_SAMPLE_DATA = {
            brief: { produk: 'Neon Sign LED', varian: 'Flex LED', finishing: 'Tanpa Finishing', dimensi: '60 cm \xd7 30 cm', panjang_led: '1.50 m', backboard: 'Kotak', total: 'Rp 1.500.000', tanggal: 'Senin, 19 Mei 2026', nomor: 'LCS-123456', qr_dataurl: '', catatan: 'Estimasi otomatis berdasarkan konfigurasi produk yang dipilih.', rows: [{ label: 'Kategori Produk', value: 'Neon Sign LED' }, { label: 'Dimensi', value: '60 cm \xd7 30 cm' }, { label: 'Panjang LED', value: '1.50 m' }] },
            invoice: { nomor_order: 'ORD-001', customer_nama: 'PT. Maju Jaya', customer_telp: '081234567890', tanggal_order: '19 Mei 2026', status: 'Lunas', operator: 'Admin', items: [{ nama: 'Neon Sign LED', qty: 1, satuan: 'pcs', harga: 'Rp 1.500.000', subtotal: 'Rp 1.500.000' }, { nama: 'Channel Letter', qty: 1, satuan: 'pcs', harga: 'Rp 2.000.000', subtotal: 'Rp 2.000.000' }], subtotal: 'Rp 3.500.000', dp: 'Rp 1.000.000', sisa: 'Rp 2.500.000', catatan: 'Pengerjaan 7-10 hari kerja.' },
            sph: { nomor_sph: 'SPH-ORD-001-V1', nomor_order: 'ORD-001', perihal: 'Penawaran Harga Pekerjaan Neon Box', company_tagline: 'Langgeng Cipto Sejahtera', company_address: 'Jl. Panti Karya No. 11, Taman, Mojorejo Madiun 63139', company_contact: 'WA 081803390888   ·   lacosmadiun@gmail.com', tempat_tanggal: 'Madiun, 19 Mei 2026', customer_nama: 'PT. Maju Jaya', customer_telp: '081234567890', recipient_title: 'Yth. Bapak/Ibu', recipient_role: 'Direktur', recipient_place: 'di - tempat', tanggal_sph: '19 Mei 2026', berlaku_sampai: '02 Juni 2026', created_by: 'Aswin Rakhmansyah', intro_text: 'Bersama ini kami sampaikan Surat Penawaran Harga sesuai permintaan yang kami terima. Berikut kami sampaikan penawaran harga beserta spesifikasi pekerjaan tersebut:', items: [{ no: 1, nama_item: 'Neon Box 120 x 120 - 2 Sisi', deskripsi: 'Neon Box 120 x 120 - 2 Sisi', spec_bullets: '·  Backlite\n·  Rangka Hollow\n·  Lampu LED TL', qty: 1, satuan: 'SET', harga: 'Rp 4.320.000', subtotal: 'Rp 4.320.000' }, { no: 2, nama_item: 'Tiang Pipa', deskripsi: 'Tiang Pipa', spec_bullets: '·  Pipa besi 4 inch', qty: 1, satuan: 'SET', harga: 'Rp 600.000', subtotal: 'Rp 600.000' }], subtotal: 'Rp 4.920.000', diskon_pct: 0, diskon_nom: null, total: 'Rp 4.920.000', summary_rows: [{ label: 'TOTAL', value: 'Rp 4.920.000' }], terbilang_total: 'Empat juta sembilan ratus dua puluh ribu rupiah', closing_text: 'Demikian Surat Penawaran ini kami sampaikan. Besar harapan kami agar penawaran ini disetujui dan terjalin kerja sama yang saling menguntungkan untuk ke depannya. Atas kesempatan dan kepercayaan yang diberikan, kami ucapkan terima kasih.', catatan: 'Pengerjaan 7-10 hari kerja.', terms: ['Harga berlaku sampai tanggal yang tercantum.', 'Produksi dimulai setelah desain dan DP disetujui.'] },
            laporan_produk: { produk_nama: 'Neon Sign LED', tanggal_cetak: '19 Juni 2026', dimensi: '60 × 30 m', jumlah_pcs: 1, hpp: 'Rp 800.000', harga_jual: 'Rp 1.334.000', margin_aktual_str: '40% margin', is_kustom: false, margin_rows: [{ label: 'Margin #1', persen: '30%', harga: 'Rp 1.143.000', aktif: false }, { label: 'Margin #2', persen: '35%', harga: 'Rp 1.231.000', aktif: false }, { label: 'Margin #3', persen: '40%', harga: 'Rp 1.334.000', aktif: true }], bahan_rows: [{ nama: 'Flex LED 5050', qty_beli: '1 roll', qty_pakai: '1.50 m', cost_prop: 'Rp 400.000', cost_beli: 'Rp 350.000' }], total_cost_prop: 'Rp 400.000', total_cost_beli: 'Rp 350.000' },
            laporan_keuangan: { laporan_type: 'pl', periode: 'Mei 2026', tanggal_cetak: '19 Mei 2026', operator: 'Admin', pendapatan: 'Rp 15.000.000', beban_hpp: 'Rp 6.000.000', beban_pembelian: 'Rp 1.500.000', beban_hutang: 'Rp 500.000', beban_lain: 'Rp 200.000', total_beban: 'Rp 8.200.000', laba_bersih: 'Rp 6.800.000', orders: [], months: [], kas: 'Rp 10.000.000', piutang: 'Rp 2.000.000', persediaan: 'Rp 3.000.000', hutang_dagang: 'Rp 1.500.000', total_aset: 'Rp 15.000.000', total_liabilitas: 'Rp 1.500.000', ekuitas: 'Rp 13.500.000' },
          };

          const _TPL_VARS = {
            brief: [['produk','Kategori produk'],['varian','Varian material'],['finishing','Finishing'],['dimensi','Dimensi'],['panjang_led','Panjang LED (neon)'],['backboard','Backboard (neon)'],['total','Total harga'],['tanggal','Tanggal cetak'],['nomor','No. dokumen'],['qr_dataurl','QR image dataurl'],['catatan','Catatan'],['rows','Array {label,value}']],
            invoice: [['nomor_order','No. order'],['customer_nama','Nama customer'],['customer_telp','Telepon'],['tanggal_order','Tanggal'],['status','Lunas / Belum Bayar'],['items','Array {nama,qty,satuan,harga,subtotal}'],['subtotal','Subtotal'],['dp','DP dibayar'],['sisa','Sisa bayar'],['catatan','Catatan'],['operator','Operator']],
            sph: [['nomor_sph','No. Surat'],['nomor_order','No. order'],['perihal','Hal / perihal'],['company_tagline','Tagline perusahaan'],['company_address','Alamat perusahaan'],['company_contact','Kontak perusahaan'],['tempat_tanggal','Tempat, tanggal'],['customer_nama','Nama customer'],['customer_telp','Telepon'],['recipient_title','Sapaan penerima'],['recipient_role','Jabatan penerima'],['recipient_place','Tempat penerima'],['tanggal_sph','Tanggal SPH'],['berlaku_sampai','Berlaku sampai'],['intro_text','Paragraf pembuka'],['closing_text','Paragraf penutup'],['items','Array {no,nama_item,spec_bullets,qty,satuan,harga,subtotal}'],['summary_rows','Array ringkasan {label,value}'],['subtotal','Subtotal'],['diskon_pct','Diskon %'],['diskon_nom','Diskon nominal'],['total','Total penawaran'],['terbilang_total','Terbilang'],['catatan','Catatan'],['terms','Array syarat'],['created_by','Dibuat oleh']],
            laporan_produk: [['produk_nama','Nama produk'],['tanggal_cetak','Tanggal cetak'],['dimensi','Dimensi (null jika kosong)'],['jumlah_pcs','Jumlah PCS'],['hpp','HPP per pcs'],['harga_jual','Harga jual per pcs'],['margin_aktual_str','% margin aktual (string)'],['is_kustom','Boolean: harga kustom'],['margin_rows','Array {label,persen,harga,aktif}'],['bahan_rows','Array {nama,qty_beli,qty_pakai,cost_prop,cost_beli}'],['total_cost_prop','Total cost prop'],['total_cost_beli','Total cost beli']],
            laporan_keuangan: [['laporan_type','pl/pl-orders/cashflow/neraca'],['periode','Periode'],['tanggal_cetak','Tanggal cetak'],['pendapatan','Pendapatan (pl)'],['beban_hpp','Beban HPP (pl)'],['beban_pembelian','Beban pembelian (pl)'],['beban_hutang','Beban hutang (pl)'],['beban_lain','Beban lain (pl)'],['total_beban','Total beban (pl)'],['laba_bersih','Laba bersih (pl)'],['orders','Array orders (pl-orders)'],['months','Array bulan (cashflow)'],['kas','Kas (neraca)'],['piutang','Piutang (neraca)'],['persediaan','Persediaan (neraca)'],['hutang_dagang','Hutang dagang (neraca)'],['ekuitas','Ekuitas (neraca)']],
          };

          _PDF_DEFAULT_TEMPLATES.laporan_keuangan = `<div style="background:#fff;color:#111;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:44px;box-sizing:border-box;"><div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:22px;border-bottom:2px solid #111;margin-bottom:24px;"><div><div style="font-size:11px;color:#999;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Laporan Keuangan</div><div style="font-size:24px;font-weight:800;">{{#ifEq laporan_type "pl"}}Laba Rugi{{/ifEq}}{{#ifEq laporan_type "rekap"}}Rekap Keuangan{{/ifEq}}{{#ifEq laporan_type "rekap-pos-akun"}}Rekap Pos Akun{{/ifEq}}{{#ifEq laporan_type "pl-orders"}}P&amp;L per Order{{/ifEq}}{{#ifEq laporan_type "cashflow"}}Arus Kas{{/ifEq}}{{#ifEq laporan_type "neraca"}}Neraca{{/ifEq}}</div><div style="font-size:13px;color:#666;margin-top:5px;">{{periode}}</div></div><div style="text-align:right;"><div style="font-size:22px;font-weight:900;color:#111;">LACOS</div><div style="font-size:12px;color:#888;margin-top:4px;">Dicetak: {{tanggal_cetak}}</div>{{#if operator}}<div style="font-size:11px;color:#999;margin-top:4px;">{{operator}}</div>{{/if}}</div></div>{{#ifEq laporan_type "pl"}}<table style="width:100%;border-collapse:collapse;"><tr style="background:#f5f5f5;"><th colspan="2" style="padding:10px 14px;text-align:left;font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;">Pendapatan</th></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">Total Pendapatan</td><td style="padding:10px 14px;text-align:right;font-weight:600;">{{pendapatan}}</td></tr><tr style="background:#f5f5f5;"><th colspan="2" style="padding:10px 14px;text-align:left;font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;">Beban</th></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">HPP Penjualan</td><td style="padding:10px 14px;text-align:right;">{{beban_hpp}}</td></tr><tr style="border-bottom:1px solid #eee;"><td style="padding:10px 14px;">Beban Lain-lain</td><td style="padding:10px 14px;text-align:right;">{{beban_lain}}</td></tr><tr style="border-top:2px solid #111;"><td style="padding:10px 14px;font-weight:700;">Total Beban</td><td style="padding:10px 14px;text-align:right;font-weight:700;">{{total_beban}}</td></tr><tr style="background:#111;color:#fff;"><td style="padding:12px 14px;font-weight:700;font-size:15px;">Laba Bersih</td><td style="padding:12px 14px;text-align:right;font-weight:700;font-size:15px;">{{laba_bersih}}</td></tr></table>{{/ifEq}}{{#ifEq laporan_type "rekap"}}<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:24px;"><div style="background:#f8fafc;padding:14px;border-radius:8px;"><div style="font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.7px;">Total Masuk</div><div style="font-size:18px;font-weight:800;color:#16a34a;margin-top:5px;">{{total_masuk}}</div></div><div style="background:#f8fafc;padding:14px;border-radius:8px;"><div style="font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.7px;">Total Keluar</div><div style="font-size:18px;font-weight:800;color:#dc2626;margin-top:5px;">{{total_keluar}}</div></div><div style="background:#111;color:#fff;padding:14px;border-radius:8px;"><div style="font-size:10px;color:#bbb;text-transform:uppercase;letter-spacing:.7px;">Net</div><div style="font-size:18px;font-weight:800;margin-top:5px;">{{net}}</div></div></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;"><div><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:9px;">Pengeluaran per Kategori</div><table style="width:100%;border-collapse:collapse;">{{#each rekap_kategori}}<tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">{{kategori}}</td><td style="padding:8px 0;text-align:right;font-weight:600;">{{nominal}}</td><td style="padding:8px 0;text-align:right;color:#888;width:50px;">{{pct}}</td></tr>{{/each}}</table></div><div><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:9px;">Penerimaan per Akun</div><table style="width:100%;border-collapse:collapse;">{{#each rekap_akun}}<tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">{{akun}}</td><td style="padding:8px 0;text-align:right;font-weight:600;">{{nominal}}</td><td style="padding:8px 0;text-align:right;color:#888;width:50px;">{{pct}}</td></tr>{{/each}}</table></div></div>{{/ifEq}}{{#ifEq laporan_type "rekap-pos-akun"}}{{#each pos_akun_groups}}<div style="margin-bottom:20px;"><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:8px;">{{tipe}}</div><table style="width:100%;border-collapse:collapse;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;"><th style="padding:8px 10px;text-align:left;">Kode</th><th style="padding:8px 10px;text-align:left;">Akun</th><th style="padding:8px 10px;text-align:right;">Debit</th><th style="padding:8px 10px;text-align:right;">Kredit</th><th style="padding:8px 10px;text-align:right;">Saldo</th></tr></thead><tbody>{{#each rows}}<tr style="border-bottom:1px solid #eee;font-size:12px;"><td style="padding:7px 10px;color:#777;">{{kode}}</td><td style="padding:7px 10px;">{{nama}}</td><td style="padding:7px 10px;text-align:right;">{{debit}}</td><td style="padding:7px 10px;text-align:right;">{{kredit}}</td><td style="padding:7px 10px;text-align:right;font-weight:600;">{{saldo}}</td></tr>{{/each}}</tbody><tfoot><tr style="background:#f5f5f5;font-weight:700;"><td colspan="2" style="padding:8px 10px;">Total {{tipe}}</td><td style="padding:8px 10px;text-align:right;">{{total_debit}}</td><td style="padding:8px 10px;text-align:right;">{{total_kredit}}</td><td style="padding:8px 10px;text-align:right;">{{total_saldo}}</td></tr></tfoot></table></div>{{/each}}{{/ifEq}}{{#ifEq laporan_type "pl-orders"}}<table style="width:100%;border-collapse:collapse;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;"><th style="padding:9px 10px;text-align:left;">No. Order</th><th style="padding:9px 10px;text-align:left;">Customer</th><th style="padding:9px 10px;text-align:left;">Tanggal</th><th style="padding:9px 10px;text-align:right;">Pendapatan</th><th style="padding:9px 10px;text-align:right;">HPP</th><th style="padding:9px 10px;text-align:right;">Laba</th><th style="padding:9px 10px;text-align:right;">Margin</th></tr></thead><tbody>{{#each orders}}<tr style="border-bottom:1px solid #eee;font-size:12px;"><td style="padding:8px 10px;font-weight:600;">{{nomor}}</td><td style="padding:8px 10px;">{{customer}}</td><td style="padding:8px 10px;color:#888;">{{tanggal}}</td><td style="padding:8px 10px;text-align:right;">{{pendapatan}}</td><td style="padding:8px 10px;text-align:right;color:#888;">{{hpp}}</td><td style="padding:8px 10px;text-align:right;font-weight:600;">{{laba}}</td><td style="padding:8px 10px;text-align:right;color:#888;">{{margin_pct}}</td></tr>{{/each}}</tbody><tfoot><tr style="background:#f5f5f5;font-weight:700;"><td colspan="3" style="padding:10px;">Total</td><td style="padding:10px;text-align:right;">{{total_omzet}}</td><td style="padding:10px;text-align:right;">{{total_hpp}}</td><td style="padding:10px;text-align:right;">{{total_laba}}</td><td style="padding:10px;text-align:right;">{{avg_margin}}</td></tr></tfoot></table>{{/ifEq}}{{#ifEq laporan_type "cashflow"}}<table style="width:100%;border-collapse:collapse;"><thead><tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;"><th style="padding:9px 14px;text-align:left;">Bulan</th><th style="padding:9px 14px;text-align:right;">Inflow</th><th style="padding:9px 14px;text-align:right;">Outflow</th><th style="padding:9px 14px;text-align:right;">Net</th><th style="padding:9px 14px;text-align:right;">Saldo Kumulatif</th></tr></thead><tbody>{{#each months}}<tr style="border-bottom:1px solid #eee;"><td style="padding:9px 14px;font-weight:500;">{{label}}</td><td style="padding:9px 14px;text-align:right;color:#16a34a;">{{inflow}}</td><td style="padding:9px 14px;text-align:right;color:#dc2626;">{{outflow}}</td><td style="padding:9px 14px;text-align:right;font-weight:600;">{{net}}</td><td style="padding:9px 14px;text-align:right;">{{saldo}}</td></tr>{{/each}}</tbody><tfoot><tr style="background:#f5f5f5;font-weight:700;"><td style="padding:10px 14px;">Total</td><td style="padding:10px 14px;text-align:right;color:#16a34a;">{{total_inflow}}</td><td style="padding:10px 14px;text-align:right;color:#dc2626;">{{total_outflow}}</td><td style="padding:10px 14px;text-align:right;">{{net_total}}</td><td></td></tr></tfoot></table>{{/ifEq}}{{#ifEq laporan_type "neraca"}}<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;"><div><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:10px;">Aset</div><table style="width:100%;border-collapse:collapse;">{{#each aset_rows}}<tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">{{nama}}</td><td style="padding:8px 0;text-align:right;">{{saldo}}</td></tr>{{/each}}<tr style="border-top:2px solid #111;"><td style="padding:10px 0;font-weight:700;">Total Aset</td><td style="padding:10px 0;text-align:right;font-weight:700;">{{total_aset}}</td></tr></table></div><div><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:10px;">Liabilitas</div><table style="width:100%;border-collapse:collapse;margin-bottom:22px;">{{#each liabilitas_rows}}<tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">{{nama}}</td><td style="padding:8px 0;text-align:right;">{{saldo}}</td></tr>{{/each}}<tr style="border-top:2px solid #111;"><td style="padding:10px 0;font-weight:700;">Total Liabilitas</td><td style="padding:10px 0;text-align:right;font-weight:700;">{{total_liabilitas}}</td></tr></table><div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:10px;">Ekuitas</div><table style="width:100%;border-collapse:collapse;">{{#each ekuitas_rows}}<tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;">{{nama}}</td><td style="padding:8px 0;text-align:right;">{{saldo}}</td></tr>{{/each}}<tr style="border-top:2px solid #111;"><td style="padding:10px 0;font-weight:700;">Laba Periode</td><td style="padding:10px 0;text-align:right;font-weight:700;">{{laba_periode}}</td></tr><tr style="background:#f5f5f5;"><td style="padding:10px 0;font-weight:700;">Total Liabilitas + Ekuitas</td><td style="padding:10px 0;text-align:right;font-weight:700;">{{total_liabilitas_ekuitas}}</td></tr></table>{{#if balance_note}}<div style="margin-top:10px;font-size:12px;color:#666;">{{balance_note}}</div>{{/if}}</div></div>{{/ifEq}}</div>`;
          _TPL_SAMPLE_DATA.laporan_keuangan = {
            laporan_type: 'pl',
            finTab: 'pl',
            judul: 'Laporan Laba Rugi',
            periode: 'Mei 2026',
            tanggal_cetak: '19 Mei 2026',
            operator: 'Admin',
            pendapatan: 'Rp 15.000.000',
            beban_hpp: 'Rp 6.000.000',
            beban_pembelian: 'Rp 0',
            beban_hutang: 'Rp 0',
            beban_lain: 'Rp 200.000',
            total_beban: 'Rp 6.200.000',
            laba_bersih: 'Rp 8.800.000',
            total_masuk: 'Rp 15.000.000',
            total_keluar: 'Rp 6.200.000',
            net: 'Rp 8.800.000',
            rekap_kategori: [
              { kategori: 'HPP Penjualan', nominal: 'Rp 6.000.000', pct: '96.8%' },
              { kategori: 'Beban Lain-lain', nominal: 'Rp 200.000', pct: '3.2%' },
            ],
            rekap_akun: [
              { akun: 'Kas Utama', nominal: 'Rp 10.000.000', pct: '66.7%' },
              { akun: 'Bank BCA', nominal: 'Rp 5.000.000', pct: '33.3%' },
            ],
            pos_akun_rows: [
              { tipe: 'Pendapatan', kode: '4-1001', nama: 'Pendapatan Penjualan', debit: 'Rp 0', kredit: 'Rp 15.000.000', saldo: 'Rp 15.000.000' },
              { tipe: 'Beban', kode: '5-1001', nama: 'HPP Penjualan', debit: 'Rp 6.000.000', kredit: 'Rp 0', saldo: 'Rp 6.000.000' },
            ],
            pos_akun_groups: [
              { tipe: 'Pendapatan', total_debit: 'Rp 0', total_kredit: 'Rp 15.000.000', total_saldo: 'Rp 15.000.000', rows: [{ kode: '4-1001', nama: 'Pendapatan Penjualan', debit: 'Rp 0', kredit: 'Rp 15.000.000', saldo: 'Rp 15.000.000' }] },
              { tipe: 'Beban', total_debit: 'Rp 6.000.000', total_kredit: 'Rp 0', total_saldo: 'Rp 6.000.000', rows: [{ kode: '5-1001', nama: 'HPP Penjualan', debit: 'Rp 6.000.000', kredit: 'Rp 0', saldo: 'Rp 6.000.000' }] },
            ],
            orders: [{ nomor: 'ORD-001', customer: 'PT. Maju Jaya', tanggal: '2026-05-19', pendapatan: 'Rp 3.500.000', hpp: 'Rp 1.800.000', laba: 'Rp 1.700.000', laba_kotor: 'Rp 1.700.000', margin: '48.6%', margin_pct: '48.6%' }],
            pl_orders: [{ nomor: 'ORD-001', customer: 'PT. Maju Jaya', selesai: '2026-05-19', tanggal: '2026-05-19', pendapatan: 'Rp 3.500.000', hpp: 'Rp 1.800.000', laba: 'Rp 1.700.000', laba_kotor: 'Rp 1.700.000', margin: '48.6%', margin_pct: '48.6%' }],
            total_pendapatan: 'Rp 15.000.000',
            total_omzet: 'Rp 15.000.000',
            total_hpp: 'Rp 6.000.000',
            total_laba: 'Rp 9.000.000',
            total_laba_kotor: 'Rp 9.000.000',
            avg_margin: '60.0%',
            months: [{ label: 'Mei 2026', periode: 'Mei 2026', inflow: 'Rp 15.000.000', outflow: 'Rp 6.200.000', net: 'Rp 8.800.000', saldo: 'Rp 8.800.000' }],
            cashflow_months: [{ label: 'Mei 2026', periode: 'Mei 2026', inflow: 'Rp 15.000.000', outflow: 'Rp 6.200.000', net: 'Rp 8.800.000', saldo: 'Rp 8.800.000' }],
            total_inflow: 'Rp 15.000.000',
            total_outflow: 'Rp 6.200.000',
            total_net: 'Rp 8.800.000',
            net_total: 'Rp 8.800.000',
            kas: 'Rp 10.000.000',
            aset_kas: 'Rp 10.000.000',
            piutang: 'Rp 2.000.000',
            aset_piutang: 'Rp 2.000.000',
            persediaan: 'Rp 3.000.000',
            aset_persediaan: 'Rp 3.000.000',
            total_aset: 'Rp 15.000.000',
            hutang_dagang: 'Rp 1.500.000',
            total_liabilitas: 'Rp 1.500.000',
            modal: 'Rp 13.500.000',
            ekuitas: 'Rp 13.500.000',
            total_ekuitas: 'Rp 13.500.000',
            laba_periode: 'Rp 8.800.000',
            total_liabilitas_ekuitas: 'Rp 23.800.000',
            balance_note: 'Contoh data preview.',
            aset_rows: [{ kode: '1-1101', nama: 'Kas Utama', saldo: 'Rp 10.000.000' }, { kode: '1-1201', nama: 'Piutang Usaha', saldo: 'Rp 2.000.000' }, { kode: '1-1301', nama: 'Persediaan Bahan', saldo: 'Rp 3.000.000' }],
            liabilitas_rows: [{ kode: '2-1001', nama: 'Hutang Dagang', saldo: 'Rp 1.500.000' }],
            ekuitas_rows: [{ kode: '3-1001', nama: 'Modal Pemilik', saldo: 'Rp 13.500.000' }],
          };
          _TPL_VARS.laporan_keuangan = [
            ['laporan_type','pl / rekap / rekap-pos-akun / pl-orders / cashflow / neraca'],
            ['finTab','Alias tipe laporan aktif'],
            ['judul','Judul laporan'],
            ['periode','Periode laporan'],
            ['tanggal_cetak','Tanggal cetak'],
            ['operator','Operator'],
            ['pendapatan','Pendapatan (PL)'],
            ['beban_hpp','HPP Penjualan (PL)'],
            ['beban_pembelian','Alias lama pembelian bahan baku (legacy)'],
            ['beban_hutang','Alias lama bayar hutang (legacy)'],
            ['beban_lain','Beban lain (PL)'],
            ['total_beban','Total beban (PL)'],
            ['laba_bersih','Laba bersih (PL)'],
            ['total_masuk','Total masuk (Rekap)'],
            ['total_keluar','Total keluar (Rekap)'],
            ['net','Net masuk-keluar (Rekap)'],
            ['rekap_kategori','Array {kategori,nominal,pct}'],
            ['rekap_akun','Array {akun,nominal,pct}'],
            ['pos_akun_rows','Array flat Pos Akun'],
            ['pos_akun_groups','Array grouped Pos Akun'],
            ['orders','Array orders (alias lama Per Order)'],
            ['pl_orders','Array orders (alias baru Per Order)'],
            ['total_pendapatan','Total pendapatan Per Order'],
            ['total_omzet','Alias total pendapatan Per Order'],
            ['total_hpp','Total HPP Per Order'],
            ['total_laba','Total laba Per Order'],
            ['total_laba_kotor','Total laba kotor Per Order'],
            ['avg_margin','Margin rata-rata Per Order'],
            ['months','Array bulan (alias lama Arus Kas)'],
            ['cashflow_months','Array bulan (alias baru Arus Kas)'],
            ['total_inflow','Total inflow Arus Kas'],
            ['total_outflow','Total outflow Arus Kas'],
            ['net_total','Net total Arus Kas'],
            ['total_net','Alias net total Arus Kas'],
            ['kas','Kas (alias lama Neraca)'],
            ['aset_kas','Kas (alias baru Neraca)'],
            ['piutang','Piutang (alias lama Neraca)'],
            ['aset_piutang','Piutang (alias baru Neraca)'],
            ['persediaan','Persediaan (alias lama Neraca)'],
            ['aset_persediaan','Persediaan (alias baru Neraca)'],
            ['total_aset','Total aset Neraca'],
            ['aset_rows','Array aset Neraca'],
            ['hutang_dagang','Hutang dagang Neraca'],
            ['total_liabilitas','Total liabilitas Neraca'],
            ['liabilitas_rows','Array liabilitas Neraca'],
            ['ekuitas','Ekuitas (alias lama Neraca)'],
            ['modal','Modal Neraca'],
            ['total_ekuitas','Total ekuitas Neraca'],
            ['ekuitas_rows','Array ekuitas Neraca'],
            ['laba_periode','Laba periode Neraca'],
            ['total_liabilitas_ekuitas','Total liabilitas + ekuitas Neraca'],
            ['balance_note','Catatan balance Neraca'],
          ];

          const _FIN_PDF_TEMPLATE_TYPES = [
            { key: 'laporan_keuangan_laba_rugi', finTab: 'pl', label: 'Laporan Laba Rugi', short: 'Laba Rugi', sub: 'Template PDF khusus sub-tab Laba Rugi', usage: 'Keuangan' },
            { key: 'laporan_keuangan_per_order', finTab: 'pl-orders', label: 'Laba Rugi per Order', short: 'Per Order', sub: 'Template PDF khusus sub-tab Per Order', usage: 'Keuangan' },
            { key: 'laporan_keuangan_arus_kas', finTab: 'cashflow', label: 'Laporan Arus Kas', short: 'Arus Kas', sub: 'Template PDF khusus sub-tab Arus Kas', usage: 'Keuangan' },
            { key: 'laporan_keuangan_neraca', finTab: 'neraca', label: 'Neraca', short: 'Neraca', sub: 'Template PDF khusus sub-tab Neraca', usage: 'Keuangan' },
            { key: 'laporan_keuangan_per_kategori', finTab: 'pendapatan-kategori', label: 'Pendapatan per Kategori', short: 'Per Kategori', sub: 'Template PDF khusus sub-tab Per Kategori', usage: 'Keuangan' },
          ];
          const _FIN_PDF_TEMPLATE_BY_TAB = Object.fromEntries(_FIN_PDF_TEMPLATE_TYPES.map(t => [t.finTab, t.key]));
          const _FIN_PDF_COMMON_VARS = [
            ['laporan_type','Tipe laporan aktif'],
            ['finTab','Alias tipe laporan aktif'],
            ['judul','Judul laporan'],
            ['periode','Periode laporan'],
            ['tanggal_cetak','Tanggal cetak'],
            ['operator','Operator'],
          ];
          const _FIN_PDF_TYPE_VARS = {
            laporan_keuangan_laba_rugi: [
              ..._FIN_PDF_COMMON_VARS,
              ['pendapatan','Pendapatan'],
              ['beban_hpp','HPP Penjualan'],
              ['beban_lain','Beban lain'],
              ['total_beban','Total beban'],
              ['laba_bersih','Laba bersih'],
              ['beban_pembelian','Alias lama pembelian bahan baku (legacy)'],
              ['beban_hutang','Alias lama bayar hutang (legacy)'],
            ],
            laporan_keuangan_rekap: [
              ..._FIN_PDF_COMMON_VARS,
              ['total_masuk','Total masuk'],
              ['total_keluar','Total keluar'],
              ['net','Net masuk-keluar'],
              ['rekap_kategori','Array {kategori,nominal,pct}'],
              ['rekap_akun','Array {akun,nominal,pct}'],
            ],
            laporan_keuangan_pos_akun: [
              ..._FIN_PDF_COMMON_VARS,
              ['rows','Alias flat Pos Akun'],
              ['pos_akun_rows','Array flat Pos Akun'],
              ['pos_akun_groups','Array grouped Pos Akun'],
            ],
            laporan_keuangan_per_order: [
              ..._FIN_PDF_COMMON_VARS,
              ['orders','Array orders'],
              ['pl_orders','Alias array orders'],
              ['total_pendapatan','Total pendapatan'],
              ['total_omzet','Alias total pendapatan'],
              ['total_hpp','Total HPP'],
              ['total_laba','Total laba'],
              ['total_laba_kotor','Total laba kotor'],
              ['avg_margin','Margin rata-rata'],
            ],
            laporan_keuangan_arus_kas: [
              ..._FIN_PDF_COMMON_VARS,
              ['months','Array bulan'],
              ['cashflow_months','Alias array bulan'],
              ['total_inflow','Total inflow'],
              ['total_outflow','Total outflow'],
              ['net_total','Net total'],
              ['total_net','Alias net total'],
            ],
            laporan_keuangan_neraca: [
              ..._FIN_PDF_COMMON_VARS,
              ['kas','Kas (alias lama)'],
              ['aset_kas','Kas'],
              ['piutang','Piutang (alias lama)'],
              ['aset_piutang','Piutang'],
              ['persediaan','Persediaan (alias lama)'],
              ['aset_persediaan','Persediaan'],
              ['aset_rows','Array aset'],
              ['total_aset','Total aset'],
              ['hutang_dagang','Hutang dagang'],
              ['liabilitas_rows','Array liabilitas'],
              ['total_liabilitas','Total liabilitas'],
              ['ekuitas','Ekuitas (alias lama)'],
              ['modal','Modal'],
              ['ekuitas_rows','Array ekuitas'],
              ['total_ekuitas','Total ekuitas'],
              ['laba_periode','Laba periode'],
              ['total_liabilitas_ekuitas','Total liabilitas + ekuitas'],
              ['balance_note','Catatan balance'],
            ],
          };
          for (const meta of _FIN_PDF_TEMPLATE_TYPES) {
            const sample = JSON.parse(JSON.stringify(_TPL_SAMPLE_DATA.laporan_keuangan));
            sample.laporan_type = meta.finTab;
            sample.finTab = meta.finTab;
            sample.judul = meta.label;
            if (!sample.rows) sample.rows = sample.pos_akun_rows || [];
            _PDF_DEFAULT_TEMPLATES[meta.key] = _PDF_DEFAULT_TEMPLATES.laporan_keuangan;
            _TPL_SAMPLE_DATA[meta.key] = sample;
            _TPL_VARS[meta.key] = _FIN_PDF_TYPE_VARS[meta.key] || _TPL_VARS.laporan_keuangan;
          }

          _PDF_DEFAULT_TEMPLATES.sph = `<div style="background:#fff;color:#070707;width:800px;min-height:1131px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:28px 34px 36px;box-sizing:border-box;position:relative;font-size:11px;">
            <div style="height:122px;background:#d40000;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 18px 0 52px;box-sizing:border-box;margin-bottom:22px;">
              <div style="display:flex;align-items:center;gap:28px;">
                <div style="position:relative;width:46px;height:38px;flex-shrink:0;">
                  <div style="position:absolute;left:3px;bottom:0;width:32px;height:12px;background:#fff;transform:skewX(-28deg);"></div>
                  <div style="position:absolute;left:17px;top:0;width:11px;height:38px;background:#e5e5e5;transform:skewX(28deg);"></div>
                  <div style="position:absolute;left:0;bottom:0;width:20px;height:12px;background:#2b2b2b;clip-path:polygon(50% 0,100% 100%,0 100%);"></div>
                </div>
                <div>
                  <div style="font-size:27px;line-height:1;font-weight:800;letter-spacing:.2px;">{{company_name}}</div>
                  <div style="font-size:15px;margin-top:7px;">{{company_tagline}}</div>
                </div>
              </div>
              <div style="font-size:108px;font-weight:900;line-height:.8;color:#fff;letter-spacing:-9px;padding-right:2px;">A</div>
            </div>

            <div style="display:grid;grid-template-columns:168px 1fr;gap:18px;margin:0 24px 16px 54px;">
              <div style="font-size:11px;line-height:1.75;">
                <div style="font-weight:800;text-transform:uppercase;margin-bottom:2px;">NOMOR</div>
                <div style="margin-bottom:14px;">{{nomor_sph}}</div>
                <div style="font-weight:800;margin-bottom:2px;">Perihal</div>
                <div>{{perihal}}</div>
                {{#if project_name}}<div style="margin-top:2px;">{{project_name}}</div>{{/if}}
                <div style="margin-top:28px;">{{tanggal_sph}}</div>
              </div>
              <div style="font-size:11px;line-height:1.7;">
                <div style="font-weight:800;">{{recipient_title}}</div>
                <div style="font-weight:800;">{{recipient_role}}</div>
                <div>{{recipient_place}}</div>
                <div style="margin-top:46px;">Dengan Hormat,</div>
                <div style="margin-top:24px;max-width:360px;">
                  {{#each intro_lines}}<div>{{this}}</div>{{/each}}
                </div>
              </div>
            </div>

            <table style="width:calc(100% - 108px);margin:0 54px;border-collapse:collapse;table-layout:fixed;font-size:10px;">
              <thead>
                <tr style="background:#d40000;color:#fff;">
                  <th style="width:34px;padding:5px 6px;text-align:center;font-weight:700;">No.</th>
                  <th style="width:128px;padding:5px 6px;text-align:center;font-weight:700;">Nama Item</th>
                  <th style="padding:5px 6px;text-align:center;font-weight:700;">Spesifikasi</th>
                  <th style="width:35px;padding:5px 6px;text-align:center;font-weight:700;">Qty</th>
                  <th style="width:42px;padding:5px 6px;text-align:center;font-weight:700;">Unit</th>
                  <th style="width:92px;padding:5px 6px;text-align:right;font-weight:700;">Unit Price</th>
                  <th style="width:92px;padding:5px 6px;text-align:right;font-weight:700;">Total</th>
                </tr>
              </thead>
              <tbody>
                {{#each items}}
                <tr style="vertical-align:top;border-bottom:1px solid #bfbfbf;">
                  <td style="padding:7px 6px;text-align:center;">{{no}}</td>
                  <td style="padding:7px 6px;">{{nama_item}}</td>
                  <td style="padding:7px 6px;line-height:1.55;">
                    {{#each specification}}<div>- {{this}}</div>{{/each}}
                  </td>
                  <td style="padding:7px 6px;text-align:center;">{{qty}}</td>
                  <td style="padding:7px 6px;text-align:center;">{{satuan}}</td>
                  <td style="padding:7px 6px;text-align:right;white-space:nowrap;">{{harga}}</td>
                  <td style="padding:7px 6px;text-align:right;white-space:nowrap;">{{subtotal}}</td>
                </tr>
                {{/each}}
              </tbody>
            </table>

            {{#if is_alternatif}}
            <div style="margin:24px 54px 0 54px;padding:9px 12px;border-left:3px solid #d40000;background:#fff5f5;font-size:10.5px;color:#444;line-height:1.6;">
              Harga di atas merupakan penawaran per opsi. Silakan pilih satu opsi yang sesuai dengan kebutuhan Anda.
            </div>
            {{else}}
            <div style="display:flex;justify-content:flex-end;margin:148px 54px 0 54px;">
              <div style="display:grid;grid-template-columns:78px 120px;align-items:center;font-size:11px;">
                <div style="text-align:right;padding-right:8px;">Grand Total</div>
                <div style="background:#d40000;color:#fff;font-weight:800;text-align:right;padding:6px 8px;">{{total}}</div>
              </div>
            </div>
            {{/if}}

            {{#if catatan}}
            <div style="margin:12px 54px 0 54px;padding:8px 10px;border-left:3px solid #d40000;background:#fff5f5;font-size:10.5px;line-height:1.5;">
              {{catatan}}
            </div>
            {{/if}}

            <div style="display:grid;grid-template-columns:132px 1fr;gap:74px;margin:38px 54px 0 54px;align-items:start;">
              <div style="font-size:11px;line-height:1.7;">
                <div>Hormat kami,</div>
                <div style="height:48px;font-family:'Brush Script MT',cursive;font-size:27px;color:#555;margin:8px 0 -4px 8px;transform:rotate(-12deg);">Aswin</div>
                <div>Aswin Rakhmansyah</div>
                <div>Direktur</div>
              </div>
              <div style="font-size:11px;line-height:1.75;max-width:380px;">
                {{#each closing_lines}}<div style="margin-bottom:2px;">{{this}}</div>{{/each}}
              </div>
            </div>

            <div style="position:absolute;left:88px;right:70px;bottom:78px;border-top:1px solid #bfbfbf;padding-top:16px;display:grid;grid-template-columns:1fr 1.45fr 1fr;gap:24px;font-size:10px;line-height:1.6;">
              <div>{{company_email}}</div>
              <div style="text-align:center;">{{#each company_address_lines}}<div>{{this}}</div>{{/each}}</div>
              <div style="text-align:right;">Telp: {{company_phone}}</div>
            </div>
            <div style="position:absolute;right:70px;bottom:102px;font-size:10px;">Page 1/1</div>
          </div>`;
          _TPL_SAMPLE_DATA.sph = { nomor_sph: '002/LCS-ANZ/02/2025', nomor_order: 'ORD-001', perihal: 'Penawaran Harga Pekerjaan Neonbox', company_name: 'Lacos Advertising', company_tagline: 'Langgeng Cipto Sejahtera', company_address: 'Jl. Panti Karya No. 11, Taman, Mojorejo Madiun 63139', company_contact: 'WA 081803390888   ·   lacosmadiun@gmail.com', company_email: 'lacosmadiun@gmail.com', company_phone: '081803390888', tempat_tanggal: 'Madiun, 6 Februari 2025', recipient_title: 'Yth. Bapak/Ibu', recipient_role: 'Pimpinan ANZIA MART', recipient_place: 'di - tempat', customer_nama: 'ANZIA MART', tanggal_sph: '6 Feb 2025', created_by: 'Aswin Rakhmansyah', intro_text: 'Bersama ini kami sampaikan Surat Penawaran Harga sesuai permintaan yang kami terima. Berikut kami sampaikan penawaran harga beserta spesifikasi pekerjaan tersebut:', items: [{ no: 1, nama_item: 'Neonbox Akrilik', deskripsi: 'Neonbox Akrilik', spec_bullets: '·  Dimensi 120cm x 90cm\n·  Akrilik Susu\n·  Finishing Sticker UV Print\n·  Satu Sisi\n·  Penebalan return Stainless Steel', qty: 1, satuan: 'pcs', harga: 'Rp 3.240.000', subtotal: 'Rp 3.240.000' }], subtotal: 'Rp 3.240.000', diskon_pct: 0, diskon_nom: null, total: 'Rp 3.240.000', summary_rows: [{ label: 'TOTAL', value: 'Rp 3.240.000' }], terbilang_total: 'Tiga juta dua ratus empat puluh ribu rupiah', closing_text: 'Demikian Surat Penawaran ini kami sampaikan. Besar harapan kami agar penawaran ini disetujui dan terjalin kerja sama yang saling menguntungkan untuk ke depannya. Atas kesempatan dan kepercayaan yang diberikan, kami ucapkan terima kasih.', catatan: '', terms: [] };
          _TPL_VARS.sph = [['nomor_sph','No. Surat'],['nomor_order','No. order'],['perihal','Hal / perihal'],['company_tagline','Tagline perusahaan'],['company_address','Alamat perusahaan'],['company_contact','Kontak perusahaan'],['tempat_tanggal','Tempat, tanggal'],['customer_nama','Nama customer'],['recipient_title','Sapaan penerima'],['recipient_role','Jabatan penerima'],['recipient_place','Tempat penerima'],['tanggal_sph','Tanggal SPH'],['intro_text','Paragraf pembuka'],['closing_text','Paragraf penutup'],['items','Array {no,nama_item,spec_bullets,qty,satuan,harga,subtotal}'],['summary_rows','Array ringkasan {label,value}'],['subtotal','Subtotal'],['diskon_pct','Diskon %'],['diskon_nom','Diskon nominal'],['total','Grand total'],['terbilang_total','Terbilang'],['catatan','Catatan'],['created_by','Dibuat oleh']];

          _PDF_DEFAULT_TEMPLATES.spk = `<div style="background:#fff;color:#111;width:800px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:48px;box-sizing:border-box;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:22px;border-bottom:3px solid #111;margin-bottom:28px;">
              <div>
                <div style="font-size:11px;color:#777;text-transform:uppercase;letter-spacing:1.4px;margin-bottom:8px;">Surat Perintah Kerja</div>
                <div style="font-size:34px;font-weight:900;letter-spacing:-.8px;">SPK</div>
                <div style="font-size:13px;color:#555;margin-top:6px;">LACOS Indonesia</div>
              </div>
              <div style="text-align:right;font-size:12px;color:#555;line-height:1.9;">
                <div>No. SPK: <strong style="color:#111;">{{nomor_spk}}</strong></div>
                <div>No. Order: <strong style="color:#111;">{{nomor_order}}</strong></div>
                <div>Tanggal: <strong style="color:#111;">{{tanggal_spk}}</strong></div>
              </div>
            </div>
            <div style="display:flex;gap:18px;margin-bottom:26px;">
              <div style="flex:1;background:#f6f7f9;border-radius:10px;padding:16px 18px;">
                <div style="font-size:10px;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Customer</div>
                <div style="font-size:19px;font-weight:800;">{{customer_nama}}</div>
              </div>
              <div style="width:210px;background:#111;color:#fff;border-radius:10px;padding:16px 18px;">
                <div style="font-size:10px;color:#bbb;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Deadline</div>
                <div style="font-size:18px;font-weight:900;">{{deadline}}</div>
              </div>
            </div>
            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:8px;">Spesifikasi Produksi</div>
            <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
              <thead>
                <tr style="background:#111;color:#fff;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">
                  <th style="padding:10px 12px;text-align:center;width:36px;border-radius:7px 0 0 7px;">No</th>
                  <th style="padding:10px 12px;text-align:left;">Deskripsi</th>
                  <th style="padding:10px 12px;text-align:center;white-space:nowrap;">Dimensi</th>
                  <th style="padding:10px 12px;text-align:center;">Qty</th>
                  <th style="padding:10px 12px;text-align:left;border-radius:0 7px 7px 0;">Spesifikasi</th>
                </tr>
              </thead>
              <tbody>
                {{#each items}}<tr style="border-bottom:1px solid #eee;vertical-align:top;">
                  <td style="padding:10px 12px;text-align:center;color:#777;">{{no}}</td>
                  <td style="padding:10px 12px;font-weight:600;">{{deskripsi}}</td>
                  <td style="padding:10px 12px;text-align:center;color:#555;white-space:nowrap;">{{dimensi}}</td>
                  <td style="padding:10px 12px;text-align:center;color:#666;">{{qty}} {{satuan}}</td>
                  <td style="padding:10px 12px;font-size:11px;color:#555;line-height:1.7;">{{#each specification}}<div>— {{this}}</div>{{/each}}</td>
                </tr>{{/each}}
              </tbody>
            </table>
            {{#if kebutuhan_material}}<div style="margin-bottom:24px;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:8px;">Kebutuhan Material</div>
              <table style="width:100%;border-collapse:collapse;">
                <thead>
                  <tr style="background:#f6f7f9;font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#555;">
                    <th style="padding:8px 12px;text-align:center;width:36px;">No</th>
                    <th style="padding:8px 12px;text-align:left;">Material / Bahan</th>
                    <th style="padding:8px 12px;text-align:center;width:60px;">Qty</th>
                    <th style="padding:8px 12px;text-align:left;width:70px;">Satuan</th>
                  </tr>
                </thead>
                <tbody>
                  {{#each kebutuhan_material}}<tr style="border-bottom:1px solid #eee;">
                    <td style="padding:8px 12px;text-align:center;color:#777;">{{no}}</td>
                    <td style="padding:8px 12px;">{{nama}}</td>
                    <td style="padding:8px 12px;text-align:center;">{{qty}}</td>
                    <td style="padding:8px 12px;color:#555;">{{satuan}}</td>
                  </tr>{{/each}}
                </tbody>
              </table>
            </div>{{/if}}
            {{#if catatan_produksi}}<div style="padding:14px 18px;background:#fff8f0;border-radius:8px;border-left:3px solid #f59e0b;font-size:13px;color:#555;margin-bottom:24px;"><strong>Catatan Produksi:</strong> {{catatan_produksi}}</div>{{/if}}
            <div style="margin-bottom:26px;padding:18px;border:1.5px solid #e5e7eb;border-radius:10px;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:12px;">Checklist Produksi</div>
              <div style="font-size:10px;font-weight:700;color:#444;margin-bottom:8px;">Produksi</div>
              <div style="display:flex;gap:20px;flex-wrap:wrap;margin-bottom:16px;">
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">Desain</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">CNC / Cutting</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">Fabrikasi / Rakit</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">QC</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
              </div>
              <div style="font-size:10px;font-weight:700;color:#444;margin-bottom:8px;">Penyelesaian <span style="font-weight:400;color:#aaa;font-size:9px">(centang yang sesuai)</span></div>
              <div style="display:flex;gap:20px;flex-wrap:wrap;">
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">Packing</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">Instalasi (Fabricator)</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">Pengiriman</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
                <div style="display:flex;align-items:flex-start;gap:8px"><div style="width:16px;height:16px;border:1.5px solid #333;border-radius:2px;flex-shrink:0;margin-top:1px;background:#fff"></div><div><div style="font-size:12px;font-weight:600">Serah Terima Langsung</div><div style="font-size:9px;color:#aaa;margin-top:3px">Tgl: _____________ &nbsp; Paraf: ___________</div></div></div>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;padding-top:20px;border-top:1px solid #eee;">
              <div style="text-align:center;width:190px;">
                <div style="font-size:12px;color:#777;margin-bottom:46px;">Disiapkan oleh,</div>
                <div style="font-size:18px;font-weight:900;">LACOS</div>
                <div style="font-size:11px;color:#777;margin-top:4px;">{{created_by}}</div>
              </div>
            </div>
          </div>`;
          _TPL_SAMPLE_DATA.spk = { nomor_spk: 'SPK-ORD-001-V1', nomor_order: 'ORD-001', customer_nama: 'PT. Maju Jaya', customer_telp: '08123456789', tanggal_spk: '19 Mei 2026', tanggal_order: '1 Mei 2026', deadline: '26 Mei 2026', created_by: 'Admin', operator: 'admin@lacosmadiun.com', catatan_produksi: 'Warna sesuai referensi. Cek proof sebelum produksi.', status: 'DP', dp: 'Rp 500.000', sisa: 'Rp 1.500.000', company_name: 'Lacos Advertising', company_phone: '081803390888', company_email: 'lacosmadiun@gmail.com', company_address_lines: ['Jl. Panti Karya No. 11, Taman', 'Mojorejo Madiun, 63139'], items: [{ no: 1, deskripsi: 'Neon Sign LED', dimensi: '60×30 cm', qty: 1, satuan: 'pcs', panjang: 60, lebar: 30, specification: ['Akrilik Susu 3mm', 'LED Strip 5050 Putih', 'Rangka Besi 1.5mm'], spesifikasi: 'Akrilik Susu 3mm\nLED Strip 5050 Putih\nRangka Besi 1.5mm' }], kebutuhan_material: [{ no: 1, nama: 'Akrilik Susu 3mm', qty: 2, satuan: 'lembar' }, { no: 2, nama: 'LED Strip 5050 Putih', qty: 3, satuan: 'meter' }, { no: 3, nama: 'Rangka Besi Hollow 2cm', qty: 1.5, satuan: 'meter' }] };
          _TPL_VARS.spk = [['nomor_spk','No. SPK'],['nomor_order','No. order'],['customer_nama','Nama customer'],['customer_telp','No. telp customer'],['tanggal_spk','Tanggal SPK'],['tanggal_order','Tanggal order dibuat'],['deadline','Deadline produksi'],['items','Array {no,deskripsi,dimensi,qty,satuan,specification,spesifikasi,panjang,lebar}'],['kebutuhan_material','Array {no,nama,qty,satuan} — daftar material dibutuhkan'],['catatan_produksi','Catatan / instruksi produksi'],['status','Status bayar: Lunas / DP / Belum Bayar'],['dp','Nominal DP (formatted)'],['sisa','Sisa tagihan (formatted)'],['created_by','Dibuat oleh'],['operator','Email operator yang generate'],['company_name','Nama perusahaan'],['company_phone','No. HP perusahaan'],['company_email','Email perusahaan'],['company_address_lines','Array alamat 2 baris']];

          // ─── DESIGN JSON STARTERS ─────────────────────────────────────────────────
          // Fast vector-PDF starters via renderDesignToPdf — replaces html2canvas for SPH/SPK.
          // Used by generatePdf() as Path 2b when no DB template & no fallbackFn is provided.
          // Create a DB template via the visual designer to override these defaults.

          // Logo Lacos (3 poligon dari frontend/favicon.svg) sebagai PNG data-URI —
          // jsPDF tidak bisa embed SVG, jadi di-raster agar tampil sama di designer & PDF.
          const _LACOS_LOGO_PNG = 'data:image/png;base64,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';

          const _DESIGN_JSON_STARTERS = {

            // ── SPH ── Surat Penawaran Harga (mengacu format formal Lacos) ────────────
            sph: {
              version: 1, pageWidth: 210, pageHeight: 297,
              marginTop: 13, marginBottom: 13, marginLeft: 18, marginRight: 18,
              bands: [
                // HEADER — kop surat (logo + company) + meta surat + penerima + salam + pembuka
                { id: 'hdr', type: 'header', height: 85, elements: [
                  // Kop: logo + identitas perusahaan
                  { id: 'h00', type: 'image',    x: 0,   y: 0,   w: 15,  h: 15.8, src: _LACOS_LOGO_PNG },
                  { id: 'h01', type: 'label',    x: 19,  y: 0.5, w: 110, h: 7,  value: 'Lacos Advertising', fontSize: 13.5, bold: true, color: '#111111' },
                  { id: 'h02', type: 'variable', x: 19,  y: 8.4, w: 110, h: 4.5, expression: 'company_tagline', fontSize: 8, italic: true, color: '#c0242c' },
                  { id: 'h03', type: 'variable', x: 19,  y: 12.7, w: 135, h: 4, expression: 'company_address', fontSize: 7.5, color: '#666666' },
                  { id: 'h04', type: 'variable', x: 19,  y: 16.4, w: 135, h: 4, expression: 'company_contact', fontSize: 7.5, color: '#666666' },
                  { id: 'h05', type: 'label',    x: 120, y: 1,   w: 54,  h: 6,  value: 'MADIUN', fontSize: 12, bold: true, color: '#c0242c', align: 'right' },
                  { id: 'h06', type: 'line',     x: 0,   y: 22,  w: 174, h: 1,  color: '#111111', thickness: 0.6, horizontal: true },
                  // Judul surat
                  { id: 'h07', type: 'label',    x: 0,   y: 26,  w: 174, h: 7,  value: 'SURAT PENAWARAN HARGA', fontSize: 13, bold: true, color: '#111111', align: 'center', underline: true },
                  // Meta surat kiri + tempat/tanggal kanan
                  { id: 'h08', type: 'label',    x: 0,   y: 37.5, w: 26, h: 4.5, value: 'No. Surat  :', fontSize: 8, color: '#555555' },
                  { id: 'h09', type: 'variable', x: 27,  y: 37.5, w: 81, h: 4.5, expression: 'nomor_sph', fontSize: 8, bold: true, color: '#111111' },
                  { id: 'h10', type: 'label',    x: 0,   y: 42.5, w: 26, h: 4.5, value: 'Hal        :', fontSize: 8, color: '#555555' },
                  { id: 'h11', type: 'variable', x: 27,  y: 42.5, w: 81, h: 4.5, expression: 'perihal', fontSize: 8, color: '#111111' },
                  { id: 'h12', type: 'variable', x: 110, y: 37.5, w: 64, h: 4.5, expression: 'tempat_tanggal', fontSize: 8, color: '#333333', align: 'right' },
                  // Penerima
                  { id: 'h13', type: 'label',    x: 0,   y: 50,  w: 60,  h: 4.5, value: 'Kepada Yth,', fontSize: 8.5, color: '#333333' },
                  { id: 'h14', type: 'variable', x: 0,   y: 54.6, w: 120, h: 5, expression: 'customer_nama', fontSize: 9.5, bold: true, color: '#111111' },
                  { id: 'h15', type: 'variable', x: 0,   y: 59.4, w: 120, h: 4.5, expression: 'recipient_role', fontSize: 8, color: '#555555' },
                  { id: 'h16', type: 'variable', x: 0,   y: 63.6, w: 60,  h: 4.5, expression: 'recipient_place', fontSize: 8, italic: true, color: '#555555' },
                  // Salam + pembuka
                  { id: 'h17', type: 'label',    x: 0,   y: 70,  w: 60,  h: 4.5, value: 'Dengan Hormat,', fontSize: 8.5, color: '#333333' },
                  { id: 'h18', type: 'variable', x: 0,   y: 74.6, w: 174, h: 9, expression: 'intro_text', fontSize: 8, color: '#333333' },
                ]},
                // TABLE HEADER — No(9) | Deskripsi(83) | Qty(13) | Unit(14) | Harga(27.5) | Jumlah(27.5) = 174
                { id: 'tbl', type: 'table_header', height: 8.5, repeatOnNewPage: true, elements: [
                  { id: 'th0', type: 'rectangle', x: 0,  y: 0, w: 174, h: 8.5, fillColor: '#111111' },
                  { id: 'th1', type: 'label', x: 2,   y: 1.9, w: 7,  h: 5, value: 'NO',        fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th2', type: 'label', x: 11,  y: 1.9, w: 70, h: 5, value: 'DESKRIPSI', fontSize: 7, bold: true, color: '#ffffff' },
                  { id: 'th3', type: 'label', x: 92,  y: 1.9, w: 13, h: 5, value: 'QTY',       fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th4', type: 'label', x: 105, y: 1.9, w: 14, h: 5, value: 'UNIT',      fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th5', type: 'label', x: 119, y: 1.9, w: 25, h: 5, value: 'HARGA',     fontSize: 7, bold: true, color: '#ffffff', align: 'right' },
                  { id: 'th6', type: 'label', x: 146.5, y: 1.9, w: 25, h: 5, value: 'JUMLAH',  fontSize: 7, bold: true, color: '#ffffff', align: 'right' },
                ]},
                // DETAIL — satu blok per item: nama (bold) + bullet spesifikasi.
                // Tinggi 20mm menampung s/d ~4 baris spesifikasi supaya garis pembatas
                // selalu jatuh di bawah teks (tidak memotong spesifikasi).
                { id: 'dtl', type: 'detail', height: 20, dataSource: 'items', elements: [
                  { id: 'd1', type: 'variable', x: 0,   y: 2,   w: 9,  h: 5, expression: 'no',        fontSize: 8, color: '#555555', align: 'center' },
                  { id: 'd2', type: 'variable', x: 11,  y: 2,   w: 79, h: 5, expression: 'nama_item', fontSize: 8.5, bold: true, color: '#111111' },
                  { id: 'd3', type: 'variable', x: 12,  y: 6.5, w: 80, h: 13, expression: 'spec_bullets', fontSize: 6.8, color: '#555555' },
                  { id: 'd4', type: 'variable', x: 92,  y: 2,   w: 13, h: 5, expression: 'qty',       fontSize: 8, color: '#444444', align: 'center' },
                  { id: 'd5', type: 'variable', x: 105, y: 2,   w: 14, h: 5, expression: 'satuan',    fontSize: 8, color: '#444444', align: 'center' },
                  { id: 'd6', type: 'variable', x: 117, y: 2,   w: 27, h: 5, expression: 'harga',     fontSize: 8, color: '#444444', align: 'right' },
                  { id: 'd7', type: 'variable', x: 146.5, y: 2, w: 25, h: 5, expression: 'subtotal',  fontSize: 8, bold: true, color: '#111111', align: 'right' },
                  { id: 'd0', type: 'line',     x: 0,   y: 19.5, w: 174, h: 1, color: '#dddddd', thickness: 0.2, horizontal: true },
                ]},
                // SUMMARY — ringkasan total (Sub Total, Diskon, PPN/PPh, TOTAL) rata kanan
                { id: 'sum', type: 'detail', height: 6, dataSource: 'summary_rows', elements: [
                  { id: 's1', type: 'variable', x: 100,   y: 1, w: 44, h: 4, expression: 'label', fontSize: 8.5, color: '#333333', align: 'right' },
                  { id: 's2', type: 'variable', x: 146.5, y: 1, w: 25, h: 4, expression: 'value', fontSize: 8.5, bold: true, color: '#111111', align: 'right' },
                ]},
                // FOOTER — terbilang + penutup + tanda tangan + tagline
                { id: 'ftr', type: 'footer', height: 86, elements: [
                  { id: 'f0', type: 'line',     x: 0,   y: 1,  w: 174, h: 1, color: '#333333', thickness: 0.5, horizontal: true },
                  { id: 'f1', type: 'label',    x: 0,   y: 4,  w: 24,  h: 5, value: 'Terbilang :', fontSize: 8, color: '#555555' },
                  { id: 'f2', type: 'variable', x: 24,  y: 4,  w: 150, h: 5, expression: 'terbilang_total', fontSize: 8.5, italic: true, color: '#333333' },
                  { id: 'f3', type: 'variable', x: 0,   y: 13, w: 174, h: 18, expression: 'closing_text', fontSize: 8, color: '#333333' },
                  { id: 'f4', type: 'label',    x: 114, y: 36, w: 60,  h: 5, value: 'Hormat Kami,', fontSize: 8.5, color: '#333333', align: 'center' },
                  { id: 'f5', type: 'variable', x: 114, y: 56, w: 60,  h: 5, expression: 'created_by', fontSize: 9, bold: true, color: '#111111', align: 'center' },
                  { id: 'f6', type: 'label',    x: 114, y: 61, w: 60,  h: 4, value: 'Lacos Advertising', fontSize: 8, color: '#555555', align: 'center' },
                  { id: 'f7', type: 'line',     x: 0,   y: 74, w: 174, h: 1, color: '#dddddd', thickness: 0.3, horizontal: true },
                  { id: 'f8', type: 'label',    x: 0,   y: 78, w: 174, h: 5, value: 'THANK YOU FOR HAVING US INTO YOUR BUSINESS', fontSize: 8, bold: true, color: '#c0242c', align: 'center' },
                ]},
              ],
            },

            // ── SPK ──────────────────────────────────────────────────────────────────
            spk: {
              version: 1, pageWidth: 210, pageHeight: 297,
              marginTop: 12, marginBottom: 15, marginLeft: 20, marginRight: 15,
              bands: [
                // HEADER — company info (left) + SPK details (right) + customer
                { id: 'hdr', type: 'header', height: 47, elements: [
                  { id: 'h01', type: 'label',    x: 0,   y: 0,  w: 88, h: 7, value: 'Lacos Advertising', fontSize: 12, bold: true, color: '#000000' },
                  { id: 'h02', type: 'variable', x: 0,   y: 8,  w: 88, h: 5, expression: 'company_tagline', fontSize: 8, color: '#555555' },
                  { id: 'h03', type: 'label',    x: 0,   y: 14, w: 88, h: 4, value: 'Jl. Panti Karya No. 11, Mojorejo Madiun  63139', fontSize: 7, color: '#888888' },
                  { id: 'h04', type: 'label',    x: 0,   y: 19, w: 88, h: 4, value: 'WA: 081803390888  |  lacosmadiun@gmail.com', fontSize: 7, color: '#888888' },
                  { id: 'h05', type: 'label',    x: 90,  y: 0,  w: 85, h: 8, value: 'SURAT PERINTAH KERJA', fontSize: 10.5, bold: true, color: '#000000', align: 'right' },
                  { id: 'h06', type: 'label',    x: 90,  y: 10, w: 55, h: 4, value: 'No. SPK :', fontSize: 7, color: '#555555', align: 'right' },
                  { id: 'h07', type: 'variable', x: 147, y: 10, w: 28, h: 4, expression: 'nomor_spk', fontSize: 7, bold: true, color: '#000000', align: 'right' },
                  { id: 'h08', type: 'label',    x: 90,  y: 15, w: 55, h: 4, value: 'No. Order :', fontSize: 7, color: '#555555', align: 'right' },
                  { id: 'h09', type: 'variable', x: 147, y: 15, w: 28, h: 4, expression: 'nomor_order', fontSize: 7, color: '#333333', align: 'right' },
                  { id: 'h10', type: 'label',    x: 90,  y: 20, w: 55, h: 4, value: 'Tanggal :', fontSize: 7, color: '#555555', align: 'right' },
                  { id: 'h11', type: 'variable', x: 147, y: 20, w: 28, h: 4, expression: 'tanggal_spk', fontSize: 7, color: '#333333', align: 'right' },
                  { id: 'h12', type: 'label',    x: 90,  y: 25, w: 55, h: 4, value: 'Deadline :', fontSize: 7, color: '#555555', align: 'right' },
                  { id: 'h13', type: 'variable', x: 147, y: 25, w: 28, h: 4, expression: 'deadline', fontSize: 7, bold: true, color: '#000000', align: 'right' },
                  { id: 'h14', type: 'line',     x: 0,   y: 31, w: 175, h: 1, color: '#333333', thickness: 0.4, horizontal: true },
                  { id: 'h15', type: 'label',    x: 0,   y: 34, w: 22,  h: 4, value: 'Customer :', fontSize: 7.5, color: '#555555' },
                  { id: 'h16', type: 'variable', x: 23,  y: 34, w: 80,  h: 4, expression: 'customer_nama', fontSize: 7.5, bold: true, color: '#000000' },
                  { id: 'h17', type: 'label',    x: 0,   y: 40, w: 22,  h: 4, value: 'Catatan :', fontSize: 7, color: '#555555' },
                  { id: 'h18', type: 'variable', x: 23,  y: 40, w: 152, h: 4, expression: 'catatan_produksi', fontSize: 7, color: '#000000' },
                  { id: 'h19', type: 'line',     x: 0,   y: 46, w: 175, h: 1, color: '#cccccc', thickness: 0.2, horizontal: true },
                ]},
                // TABLE HEADER — No(12) | Deskripsi(54) | Dimensi(22) | Qty(15) | Unit(14) | Spesifikasi(58) = 175
                { id: 'tbl', type: 'table_header', height: 9, repeatOnNewPage: true, elements: [
                  { id: 'th0', type: 'rectangle', x: 0,   y: 0, w: 175, h: 9, fillColor: '#111111' },
                  { id: 'th1', type: 'label', x: 2,   y: 2, w: 8,  h: 5, value: 'No',          fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th2', type: 'label', x: 14,  y: 2, w: 50, h: 5, value: 'Deskripsi',   fontSize: 7, bold: true, color: '#ffffff' },
                  { id: 'th3', type: 'label', x: 66,  y: 2, w: 20, h: 5, value: 'Dimensi',     fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th4', type: 'label', x: 88,  y: 2, w: 13, h: 5, value: 'Qty',         fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th5', type: 'label', x: 103, y: 2, w: 12, h: 5, value: 'Unit',        fontSize: 7, bold: true, color: '#ffffff', align: 'center' },
                  { id: 'th6', type: 'label', x: 117, y: 2, w: 56, h: 5, value: 'Spesifikasi', fontSize: 7, bold: true, color: '#ffffff' },
                ]},
                // DETAIL — one row per item (taller to allow spec text)
                { id: 'dtl', type: 'detail', height: 10, dataSource: 'items', elements: [
                  { id: 'd0', type: 'line',     x: 0,   y: 9.5, w: 175, h: 1, color: '#cccccc', thickness: 0.2, horizontal: true },
                  { id: 'd1', type: 'variable', x: 2,   y: 2,   w: 8,  h: 6, expression: 'no',         fontSize: 7, color: '#555555', align: 'center' },
                  { id: 'd2', type: 'variable', x: 14,  y: 2,   w: 50, h: 6, expression: 'deskripsi',  fontSize: 7, color: '#111111' },
                  { id: 'd3', type: 'variable', x: 66,  y: 2,   w: 20, h: 6, expression: 'dimensi',    fontSize: 7, color: '#444444', align: 'center' },
                  { id: 'd4', type: 'variable', x: 88,  y: 2,   w: 13, h: 6, expression: 'qty',        fontSize: 7, color: '#444444', align: 'center' },
                  { id: 'd5', type: 'variable', x: 103, y: 2,   w: 12, h: 6, expression: 'satuan',     fontSize: 7, color: '#444444', align: 'center' },
                  { id: 'd6', type: 'variable', x: 117, y: 2,   w: 56, h: 6, expression: 'spesifikasi', fontSize: 6.5, color: '#555555' },
                ]},
                // FOOTER — catatan produksi + checklist reminder + signature
                { id: 'ftr', type: 'footer', height: 38, elements: [
                  { id: 'f0', type: 'line',     x: 0,   y: 0,  w: 175, h: 1, color: '#333333', thickness: 0.4, horizontal: true },
                  { id: 'f1', type: 'label',    x: 0,   y: 4,  w: 22,  h: 4, value: 'Catatan :', fontSize: 7.5, color: '#555555' },
                  { id: 'f2', type: 'variable', x: 23,  y: 4,  w: 152, h: 4, expression: 'catatan_produksi', fontSize: 7.5, color: '#000000' },
                  { id: 'f3', type: 'label',    x: 0,   y: 12, w: 175, h: 4, value: 'Checklist Produksi:  [ ] Desain  [ ] CNC/Cutting  [ ] Fabrikasi  [ ] QC  [ ] Packing  [ ] Pengiriman', fontSize: 6.5, color: '#aaaaaa' },
                  { id: 'f4', type: 'label',    x: 0,   y: 22, w: 50,  h: 4, value: 'Disiapkan oleh,', fontSize: 8, color: '#555555' },
                  { id: 'f5', type: 'label',    x: 0,   y: 32, w: 60,  h: 4, value: 'Lacos Advertising', fontSize: 8, bold: true, color: '#000000' },
                  { id: 'f6', type: 'label',    x: 115, y: 33, w: 60,  h: 4, value: 'LACOS WebApp - auto-generated', fontSize: 6, color: '#cccccc', align: 'right' },
                ]},
              ],
            },

          };
