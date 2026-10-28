          // ── NOTA / FAKTUR PDF ──
          // Rekening tujuan transfer di Nota/Faktur — satu sumber untuk PDF dan cetak Dot Matrix.
          // Rekening perusahaan sejak 22 Okt 2026 (dulu rekening pribadi).
          const _ORDER_DOC_REKENING = { nomor: 'BCA 1773 115 757', atasNama: 'CV. Langgeng Cipto Sejahtera' };
          function _orderDocMoney(n) {
            return n == null ? '-' : 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID', {minimumFractionDigits:0,maximumFractionDigits:0});
          }
          function _orderDocDate(d) {
            const date = d ? new Date(d) : new Date();
            if (Number.isNaN(date.getTime())) return '-';
            return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
          }
          function _orderDocTerbilang(n) {
            const s = ['','satu','dua','tiga','empat','lima','enam','tujuh','delapan','sembilan','sepuluh','sebelas'];
            const r = (x) => {
              x = Math.round(Math.abs(x));
              if (x === 0) return 'nol';
              if (x < 12) return s[x];
              if (x < 20) return s[x - 10] + ' belas';
              if (x < 100) return s[Math.floor(x / 10)] + ' puluh' + (x % 10 ? ' ' + s[x % 10] : '');
              if (x < 200) return 'seratus' + (x % 100 ? ' ' + r(x % 100) : '');
              if (x < 1000) return s[Math.floor(x / 100)] + ' ratus' + (x % 100 ? ' ' + r(x % 100) : '');
              if (x < 2000) return 'seribu' + (x % 1000 ? ' ' + r(x % 1000) : '');
              if (x < 1e6) return r(Math.floor(x / 1000)) + ' ribu' + (x % 1000 ? ' ' + r(x % 1000) : '');
              if (x < 1e9) return r(Math.floor(x / 1e6)) + ' juta' + (x % 1e6 ? ' ' + r(x % 1e6) : '');
              return r(Math.floor(x / 1e9)) + ' miliar' + (x % 1e9 ? ' ' + r(x % 1e9) : '');
            };
            const t = r(n); return t.charAt(0).toUpperCase() + t.slice(1) + ' rupiah';
          }
          function _orderDocFileName(name) {
            return String(name || 'LACOS-Dokumen').replace(/[\\/:*?"<>|]/g, '-');
          }
          function _sphDefaultSpecLines(item = {}) {
            const lines = [];
            if (item.panjang && item.lebar) lines.push(`Dimensi ${item.panjang}cm * ${item.lebar}cm`);
            if (item.tipe === 'material') lines.push('Material utama');
            return lines;
          }
          function _sphLatestData() {
            const doc = Array.isArray(_ojDocs) ? _ojDocs.find(d => d.doc_type === 'sph') : null;
            return doc && doc.data && typeof doc.data === 'object' ? doc.data : null;
          }
          function _sphLinesToText(value) {
            if (Array.isArray(value)) return value.filter(Boolean).join('\n');
            return String(value || '');
          }
          function _sphTextToLines(value) {
            return String(value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          }
          function _sphSpecBullets(value) {
            // Marker pakai middot "·" — jsPDF standard font (WinAnsi) tidak merender "•" (U+2022).
            // Strip marker yang mungkin sudah diketik user (-, •, ·, *) biar tidak dobel.
            const lines = Array.isArray(value) ? value : _sphTextToLines(value);
            return lines
              .map(s => String(s).replace(/^\s*[-•·*▪]\s*/, '').trim())
              .filter(Boolean)
              .map(s => '·  ' + s)
              .join('\n');
          }
          let _docPpnRate = 0.12; // cached PPN rate

          async function buildOrderPdfData(docType = 'invoice') {
            if (!_oj) return null;
            if (window.getGlobalPpnRate) _docPpnRate = await window.getGlobalPpnRate({ segar: true });
            const sub = _ojItems.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0);
            const discFlat = Number(_oj.diskon_flat) || 0;
            const discPct  = Number(_oj.diskon) || 0;
            const discNom  = discFlat > 0 ? Math.min(discFlat, sub) : Math.round(sub * discPct / 100);
            const dppPdf = sub - discNom;
            const ppnPdf = !!_oj.tax_ppn, pphPdf = !!_oj.tax_pph;
            const ppnAmtPdf = ppnPdf ? Math.round(dppPdf * _docPpnRate) : 0;
            const pphAmtPdf = pphPdf ? Math.round(dppPdf * 0.02) : 0;
            const total = dppPdf + ppnAmtPdf - pphAmtPdf;
            const paid = _ojPays.reduce((a, p) => a + (Number(p.nominal) || 0), 0);
            const sisa = total - paid;
            const validUntil = _oj.deadline ? new Date(_oj.deadline) : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
            const items = _ojItems.map((it, idx) => {
              const qty = Number(it.qty) || 0;
              const harga = Number(it.harga_satuan) || 0;
              const specLines = _sphDefaultSpecLines(it);
              const dimensi = it.panjang && it.lebar
                ? [it.panjang, it.lebar, it.jumlah].filter(v => v !== null && v !== undefined && v !== '').join(' x ')
                : '';
              // Enrich with product service-type for document labeling
              const _itProdDoc = it.tipe !== 'material' && it.ref_id
                ? (PRODUCTS || []).find(p => p.id === it.ref_id)
                : null;
              const _isJasaDoc = _itProdDoc?.is_service === true;
              const _jasaTypeDoc = _itProdDoc?.service_type || null;
              return {
                no: idx + 1,
                nama: it.nama || '',
                nama_item: it.nama || '',
                deskripsi: it.nama || '',
                specification: specLines,
                spesifikasi: specLines.join('\n'),
                spec_bullets: _sphSpecBullets(specLines),
                qty,
                satuan: it.satuan || 'pcs',
                harga: _orderDocMoney(harga),
                harga_satuan: _orderDocMoney(harga),
                subtotal: _orderDocMoney(qty * harga),
                dimensi,
                panjang: it.panjang || '',
                lebar: it.lebar || '',
                jumlah: it.jumlah || '',
                // For invoice/nota: indicate vendor-jasa items so AP knows cost is separate
                is_jasa_vendor: _isJasaDoc && _jasaTypeDoc === 'vendor',
                is_jasa_inhouse: _isJasaDoc && _jasaTypeDoc === 'in-house',
              };
            });
            const introLines = [
              'Bersama ini kami sampaikan Surat Penawaran Harga sesuai permintaan yang kami terima.',
              'Berikut kami sampaikan penawaran harga beserta spesifikasi pekerjaan tersebut:'
            ];
            const closingLines = [
              'Demikian Surat Penawaran ini kami sampaikan. Besar harapan kami agar penawaran ini disetujui dan terjalin kerja sama yang saling menguntungkan untuk ke depannya.',
              'Atas kesempatan dan kepercayaan yang diberikan, kami ucapkan terima kasih.'
            ];
            const termsLines = [
              'Harga berlaku sampai tanggal yang tercantum pada dokumen.',
              'Harga dapat berubah jika spesifikasi, material, atau quantity berubah.',
              'Produksi dimulai setelah desain, spesifikasi, dan pembayaran awal disetujui.',
            ];
            // Sub Total + breakdown hanya muncul kalau ada diskon/PPN/PPh; kalau tidak, cukup TOTAL.
            const hasAdjust = discNom > 0 || ppnPdf || pphPdf;
            const summaryRows = [];
            if (hasAdjust) {
              summaryRows.push({ label: 'Sub Total', value: _orderDocMoney(sub) });
              if (discNom > 0) summaryRows.push({ label: discFlat > 0 ? 'Diskon' : ('Diskon (' + discPct + '%)'), value: '- ' + _orderDocMoney(discNom) });
              if (ppnPdf || pphPdf) summaryRows.push({ label: 'DPP', value: _orderDocMoney(dppPdf) });
              if (ppnPdf) summaryRows.push({ label: 'PPN ' + (_docPpnRate * 100) + '%', value: '+ ' + _orderDocMoney(ppnAmtPdf) });
              if (pphPdf) summaryRows.push({ label: 'PPh 23 (2%)', value: '- ' + _orderDocMoney(pphAmtPdf) });
            }
            summaryRows.push({ label: 'TOTAL', value: _orderDocMoney(total) });
            const signerCity = 'Madiun';
            return {
              doc_type: docType,
              company_name: 'Lacos Advertising',
              company_tagline: 'Langgeng Cipto Sejahtera',
              company_email: 'lacosmadiun@gmail.com',
              company_address_lines: ['Jl. Panti Karya No. 11, Taman', 'Mojorejo Madiun, 63139'],
              company_phone: '081803390888',
              nomor_order: _oj.nomor_order || '',
              nomor_sph: '',
              perihal: 'Penawaran Harga',
              project_name: _ojItems[0]?.nama || '',
              recipient_title: 'Yth. Bapak/Ibu',
              recipient_role: _oj.customer_nama ? 'Pimpinan ' + _oj.customer_nama : 'Pimpinan',
              recipient_place: 'di-tempat',
              customer_nama: _oj.customer_nama || 'Walk-in',
              customer_telp: _oj.customer_telp || '',
              tanggal_order: _orderDocDate(_oj.created_at),
              tanggal_sph: _orderDocDate(new Date()),
              berlaku_sampai: _orderDocDate(validUntil),
              status: sisa <= 0 ? 'Lunas' : paid > 0 ? 'DP' : 'Belum Bayar',
              items,
              subtotal: _orderDocMoney(sub),
              diskon_pct: discPct,
              diskon_nom: discNom > 0 ? _orderDocMoney(discNom) : null,
              diskon_label: discFlat > 0 ? 'Diskon' : (discPct > 0 ? 'Diskon (' + discPct + '%)' : null),
              dpp: (ppnPdf || pphPdf) ? _orderDocMoney(dppPdf) : null,
              tax_ppn: ppnPdf,
              tax_pph: pphPdf,
              ppn_amount: ppnPdf ? _orderDocMoney(ppnAmtPdf) : null,
              pph_amount: pphPdf ? _orderDocMoney(pphAmtPdf) : null,
              total: _orderDocMoney(total),
              dp: _orderDocMoney(paid),
              sisa: _orderDocMoney(sisa),
              has_dp: paid > 0,
              has_sisa: sisa > 0,
              is_lunas: sisa <= 0 && paid > 0,
              sisa_bayar: sisa > 0 ? _orderDocMoney(sisa) : null,
              terbilang_total: _orderDocTerbilang(total),
              has_dimensi: _ojItems.some(it => (it.panjang && it.lebar) || it.dimensi),
              tanggal_cetak: _orderDocDate(new Date()),
              // Catatan dokumen (SPH) TERPISAH dari catatan internal order (_oj.catatan).
              // Default kosong — SPH punya catatan sendiri yang diketik & disimpan lewat
              // _sphLatestData() (di-load di openSPHReview). Invoice tidak pakai catatan.
              catatan: '',
              operator: currentEmail || '',
              created_by: (typeof _userNama !== 'undefined' && _userNama) ? _userNama : (_oj?.created_by_user?.nama || 'Admin'),
              payments: _ojPays.map(p => ({ tipe: p.tipe, nominal: _orderDocMoney(p.nominal) })),
              intro_lines: introLines,
              intro_text: introLines.join(' '),
              closing_lines: closingLines,
              closing_text: closingLines.join(' '),
              terms: termsLines,
              summary_rows: summaryRows,
              company_address: 'Jl. Panti Karya No. 11, Taman, Mojorejo Madiun 63139',
              company_contact: 'WA 081803390888   ·   lacosmadiun@gmail.com',
              signer_city: signerCity,
              tempat_tanggal: signerCity + ', ' + _orderDocDate(new Date()),
            };
          }
          // Nota untuk pelanggan retail: pratinjau PDF + tombol kirim/salin sebagai PNG
          // (gambar = halaman PDF yang sama). Cetak fisik saat pengambilan: Dot Matrix.
          const _notaImage = () => ({ name: 'Nota-' + _oj.nomor_order + '.png', text: 'Nota ' + _oj.nomor_order + ' — Lacos Indonesia' });
          async function printNota() {
            if (!_oj) return;
            const data = await buildOrderPdfData('invoice');
            await generatePdf('invoice', data, 'Nota-' + _oj.nomor_order + '.pdf', _printNotaLegacy, { image: _notaImage() });
          }

          async function printNotaDotMatrixHTML() {
            if (!_oj) return;
            const data = await buildOrderPdfData('invoice');
            if (!data) return;

            const win = window.open('', '_blank', 'width=980,height=650');
            if (!win) { toast('Gagal membuka jendela cetak, periksa pop-up blocker browser', 'error'); return; }

            const itemsRows = data.items.map((it, idx) => `
              <tr>
                <td style="text-align:center;vertical-align:top;">${it.no}</td>
                <td style="vertical-align:top;">
                  <strong>${esc(it.nama_item || it.nama || '')}</strong>
                  ${it.dimensi ? `<div style="font-size:9pt;color:#333;">Ukuran: ${esc(it.dimensi)}</div>` : ''}
                  ${it.spesifikasi ? `<div style="font-size:8.5pt;color:#444;white-space:pre-line;">${esc(it.spesifikasi)}</div>` : ''}
                </td>
                <td style="text-align:center;vertical-align:top;">${it.qty} ${esc(it.satuan || 'pcs')}</td>
                <td style="text-align:right;vertical-align:top;">${it.harga_satuan}</td>
                <td style="text-align:right;vertical-align:top;">${it.subtotal}</td>
              </tr>
            `).join('');

            const sumRowsHtml = data.summary_rows.map(r => `
              <div style="display:flex;justify-content:space-between;padding:2px 0;font-size:9.5pt;">
                <span>${esc(r.label)}:</span>
                <span style="font-weight:${r.label.toUpperCase().includes('TOTAL') ? 'bold' : 'normal'}">${esc(r.value)}</span>
              </div>
            `).join('');

            win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Nota Dot Matrix - ${esc(data.nomor_order)}</title>
  <style>
    @page {
      size: 297mm 140mm;
      margin: 4mm 8mm;
    }
    *, *:before, *:after { box-sizing: border-box; }
    body {
      font-family: "Courier New", Courier, monospace;
      font-size: 10pt;
      color: #000;
      background: #fff;
      margin: 0;
      padding: 8px 12px;
      line-height: 1.35;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #000;
      padding-bottom: 6px;
      margin-bottom: 6px;
    }
    .brand-section {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand-title {
      font-size: 14pt;
      font-weight: bold;
      letter-spacing: 0.5px;
    }
    .brand-sub {
      font-size: 8.5pt;
    }
    .doc-title-box {
      text-align: right;
    }
    .doc-title {
      font-size: 13pt;
      font-weight: bold;
      text-transform: uppercase;
    }
    .meta-grid {
      display: flex;
      justify-content: space-between;
      margin-bottom: 6px;
      font-size: 9.5pt;
      border-bottom: 1px dashed #000;
      padding-bottom: 4px;
    }
    table.items-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 6px;
    }
    table.items-table th, table.items-table td {
      border: 1px solid #000;
      padding: 4px 6px;
      font-size: 9.5pt;
    }
    table.items-table th {
      background: #fff;
      text-transform: uppercase;
      font-weight: bold;
    }
    .footer-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-top: 6px;
      gap: 15px;
    }
    .footer-left {
      flex: 1;
      font-size: 8.5pt;
    }
    .terbilang-box {
      font-style: italic;
      font-size: 9pt;
      margin-bottom: 4px;
      font-weight: bold;
    }
    .bank-box {
      border: 1px solid #000;
      padding: 4px 8px;
      display: inline-block;
      margin-top: 4px;
    }
    .summary-box {
      width: 280px;
      border: 1px solid #000;
      padding: 6px 8px;
      background: #fff;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-section">
      <svg width="36" height="38" viewBox="0 0 138.4 146.1" fill="none">
        <polygon points="73.2,35.3 40.5,35.3 -0.3,119 32.4,119" fill="#000000"/>
        <polygon points="57.2,1.3 90,1.3 138.7,101.7 106,101.7" fill="#000000"/>
        <polygon points="32.8,119 98.2,119 83.9,89.6 18.5,89.6" fill="#000000"/>
      </svg>
      <div>
        <div class="brand-title">LACOS ADVERTISING</div>
        <div class="brand-sub">Langgeng Cipto Sejahtera</div>
        <div class="brand-sub">Jl. Panti Karya No. 11, Taman, Mojorejo Madiun 63139 | WA: 081803390888</div>
      </div>
    </div>
    <div class="doc-title-box">
      <div class="doc-title">FAKTUR PENJUALAN</div>
      <div style="font-size:9.5pt;">No: <strong>${esc(data.nomor_order)}</strong></div>
      <div style="font-size:9pt;">Tgl: ${esc(data.tanggal_order)}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div>Pelanggan: <strong>${esc(data.customer_nama)}</strong> ${data.customer_telp ? '(' + esc(data.customer_telp) + ')' : ''}</div>
    <div>Status Bayar: <strong>${esc(data.status)}</strong></div>
  </div>

  <table class="items-table">
    <thead>
      <tr>
        <th style="width:30px;">NO</th>
        <th>NAMA ITEM & SPESIFIKASI</th>
        <th style="width:85px;text-align:center;">QTY</th>
        <th style="width:115px;text-align:right;">HARGA SAT.</th>
        <th style="width:125px;text-align:right;">SUBTOTAL</th>
      </tr>
    </thead>
    <tbody>
      ${itemsRows}
    </tbody>
  </table>

  <div class="footer-grid">
    <div class="footer-left">
      <div class="terbilang-box">Terbilang: ${esc(data.terbilang_total)}</div>
      <div class="bank-box">
        <strong>Pembayaran Transfer:</strong> ${esc(_ORDER_DOC_REKENING.nomor)} a/n ${esc(_ORDER_DOC_REKENING.atasNama)}
      </div>
      ${data.catatan ? `<div style="margin-top:4px;">Catatan: ${esc(data.catatan)}</div>` : ''}
    </div>
    <div class="summary-box">
      ${sumRowsHtml}
    </div>
  </div>

  <script>
    window.onload = function() {
      window.print();
    };
  </script>
</body>
</html>`);
            win.document.close();
          }
          window.printNotaDotMatrixHTML = printNotaDotMatrixHTML;
          function printSPH() {
            openSPHReview();
          }
          async function openSPHReview() {
            if (!_oj) return;
            if (!_ojItems.length) {
              toast('Tambahkan item dulu sebelum membuat SPH', 'error');
              return;
            }
            const data = await buildOrderPdfData('sph');
            const last = _sphLatestData();
            if (last) {
              ['perihal', 'project_name', 'recipient_title', 'recipient_role', 'recipient_place', 'catatan', 'created_by'].forEach(k => {
                if (last[k]) data[k] = last[k];
              });
            }
            data.items = data.items.map((item, idx) => {
              const prev = last?.items?.[idx] || {};
              const specText = _sphLinesToText(prev.specification || prev.spesifikasi || item.specification);
              const cleanSpecText = specText.trim() || _sphLinesToText(item.specification);
              const name = prev.nama_item || prev.nama || prev.deskripsi || item.nama_item || item.nama || '';
              return {
                ...item,
                nama: name,
                nama_item: name,
                deskripsi: name,
                satuan: prev.satuan || item.satuan || 'pcs',
                specification: _sphTextToLines(cleanSpecText),
                spesifikasi: cleanSpecText,
              };
            });
            _sphDraftData = data;
            const old = document.getElementById('mo-sph-review');
            if (old) old.remove();
            const itemsHtml = data.items.map((item, idx) => `
              <div style="border:1px solid var(--border);border-radius: var(--r-sm);padding:10px;background:var(--card2)">
                <div style="display:grid;grid-template-columns:minmax(0,1.4fr) 90px 90px;gap:8px;margin-bottom:8px">
                  <div class="fld" style="margin:0">
                    <label>Nama Item</label>
                    <input class="inp" id="sph-item-name-${idx}" value="${esc(item.nama_item || item.nama || item.deskripsi || '')}" style="width:100%;box-sizing:border-box">
                  </div>
                  <div class="fld" style="margin:0">
                    <label>Qty</label>
                    <input class="inp" value="${esc(item.qty)}" disabled style="width:100%;box-sizing:border-box;opacity:.75">
                  </div>
                  <div class="fld" style="margin:0">
                    <label>Unit</label>
                    <input class="inp" id="sph-item-unit-${idx}" value="${esc(item.satuan || 'pcs')}" style="width:100%;box-sizing:border-box">
                  </div>
                </div>
                <div class="fld" style="margin:0">
                  <label>Spesifikasi</label>
                  <textarea class="inp" id="sph-item-spec-${idx}" rows="5" style="width:100%;box-sizing:border-box;resize:vertical;line-height:1.45" placeholder="Tulis satu spesifikasi per baris">${esc(item.spesifikasi || _sphLinesToText(item.specification))}</textarea>
                </div>
              </div>`).join('');
            const overlay = document.createElement('div');
            overlay.className = 'overlay';
            overlay.id = 'mo-sph-review';
            overlay.innerHTML = `
              <div class="modal" style="width:min(780px,94vw);max-height:92vh;overflow:hidden;display:flex;flex-direction:column">
                <div class="mhd">
                  <span class="mtitle">Review SPH</span>
                  <button aria-label="Tutup" class="btn-icon" onclick="closeSPHReview()"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
                </div>
                <div class="mbd" style="overflow-y:auto;flex:1">
                  <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:10px">
                    <div class="fld" style="margin:0">
                      <label>Perihal</label>
                      <input class="inp" id="sph-perihal" value="${esc(data.perihal || 'Penawaran Harga')}" style="width:100%;box-sizing:border-box">
                    </div>
                    <div class="fld" style="margin:0">
                      <label>Nama Proyek / Subjek</label>
                      <input class="inp" id="sph-project" value="${esc(data.project_name || '')}" placeholder="Contoh: Neonbox" style="width:100%;box-sizing:border-box">
                    </div>
                    <div class="fld" style="margin:0">
                      <label>Kepada</label>
                      <input class="inp" id="sph-recipient-title" value="${esc(data.recipient_title || 'Yth. Bapak/Ibu')}" style="width:100%;box-sizing:border-box">
                    </div>
                    <div class="fld" style="margin:0">
                      <label>Jabatan / Perusahaan</label>
                      <input class="inp" id="sph-recipient-role" value="${esc(data.recipient_role || '')}" style="width:100%;box-sizing:border-box">
                    </div>
                    <div class="fld" style="margin:0;grid-column:span 2">
                      <label>Penanda Tangan (Hormat Kami)</label>
                      <input class="inp" id="sph-created-by" value="${esc(data.created_by || (typeof _userNama !== 'undefined' ? _userNama : '') || '')}" placeholder="Nama penanda tangan" style="width:100%;box-sizing:border-box">
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding:8px 10px;background:var(--card2);border-radius:6px;">
                    <input type="checkbox" id="sph-mode-alternatif" style="width:14px;height:14px;cursor:pointer;accent-color:var(--accent);flex-shrink:0;" ${last?.is_alternatif ? 'checked' : ''}>
                    <label for="sph-mode-alternatif" style="font-size:12px;color:var(--text2);cursor:pointer;user-select:none;">Mode Opsi Alternatif — customer pilih satu dari beberapa opsi</label>
                  </div>
                  <div style="font-size:11px;color:var(--text3);margin-bottom:7px">Spesifikasi disimpan di snapshot SPH, bukan di tabel order utama.</div>
                  <div style="display:grid;gap:9px;margin-bottom:10px">${itemsHtml}</div>
                  <div class="fld" style="margin:0">
                    <label>Catatan tambahan</label>
                    <textarea class="inp" id="sph-catatan" rows="2" style="width:100%;box-sizing:border-box;resize:vertical">${esc(data.catatan || '')}</textarea>
                  </div>
                </div>
                <div class="mft">
                  <button class="btn btn-ghost" onclick="closeSPHReview()">Batal</button>
                  <button class="btn btn-acc" id="sph-save-btn" onclick="saveSPHReview()">Simpan & Cetak SPH</button>
                </div>
              </div>`;
            document.body.appendChild(overlay);
            oModal('mo-sph-review');
          }
          function closeSPHReview() {
            cModal('mo-sph-review');
            setTimeout(() => document.getElementById('mo-sph-review')?.remove(), 120);
          }
          async function collectSPHReviewData() {
            const data = JSON.parse(JSON.stringify(_sphDraftData || (await buildOrderPdfData('sph')) || {}));
            data.perihal = document.getElementById('sph-perihal')?.value.trim() || 'Penawaran Harga';
            data.project_name = document.getElementById('sph-project')?.value.trim() || data.items?.[0]?.nama_item || data.items?.[0]?.nama || '';
            data.recipient_title = document.getElementById('sph-recipient-title')?.value.trim() || 'Yth. Bapak/Ibu';
            data.recipient_role = document.getElementById('sph-recipient-role')?.value.trim() || data.recipient_role || '';
            data.recipient_place = data.recipient_place || 'di-tempat';
            data.created_by = document.getElementById('sph-created-by')?.value.trim() || data.created_by || (typeof _userNama !== 'undefined' ? _userNama : '') || '';
            data.catatan = document.getElementById('sph-catatan')?.value.trim() || '';
            data.items = (data.items || []).map((item, idx) => {
              const name = document.getElementById(`sph-item-name-${idx}`)?.value.trim() || item.nama_item || item.nama || item.deskripsi || '';
              const unit = document.getElementById(`sph-item-unit-${idx}`)?.value.trim() || item.satuan || 'pcs';
              const specText = document.getElementById(`sph-item-spec-${idx}`)?.value || '';
              return {
                ...item,
                nama: name,
                nama_item: name,
                deskripsi: name,
                satuan: unit,
                specification: _sphTextToLines(specText),
                spesifikasi: specText.trim(),
                spec_bullets: _sphSpecBullets(specText),
              };
            });
            const isAlternatif = document.getElementById('sph-mode-alternatif')?.checked || false;
            data.is_alternatif = isAlternatif;
            if (isAlternatif) {
              data.items = data.items.map((item, idx) => ({ ...item, no: 'Opsi ' + (idx + 1) }));
            }
            return data;
          }
          async function saveSPHReview() {
            const btn = document.getElementById('sph-save-btn');
            if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
            try {
              const saved = await saveSPHDocument(await collectSPHReviewData());
              if (saved) closeSPHReview();
            } finally {
              if (btn) { btn.disabled = false; btn.textContent = 'Simpan & Cetak SPH'; }
            }
          }
          async function saveSPHDocument(data) {
            let saved;
            try {
              saved = await api('POST', `/orders/${_oj.id}/documents`, {
                doc_type: 'sph',
                title: 'Surat Penawaran Harga',
                data,
              });
            } catch {
              return;
            }
            if (!saved) return;
            _ojDocs = [saved, ...(_ojDocs || []).filter(d => d.id !== saved.id)];
            // SPH pertama kali dibuat dari draft → order dianggap sudah diajukan ke
            // customer, pindah ke status 'negotiation' (Pengajuan).
            if (_oj.status === 'draft') {
              await advOrdStatus('negotiation');
            } else {
              renderOrdModal();
            }
            const pdfData = saved.data || data;
            const docNumber = saved.doc_number || pdfData.doc_number || pdfData.nomor_sph || ('SPH-' + (_oj.nomor_order || 'ORDER'));
            toast(`${docNumber} disimpan`);
            await generatePdf('sph', pdfData, _orderDocFileName(docNumber) + '.pdf');
            return saved;
          }
          function printSPK() { openSPKReview(); }
          async function openSPKReview() {
            if (!_oj) return;
            if (!_ojItems.length) { toast('Tambahkan item dulu sebelum membuat SPK', 'error'); return; }
            const base = await buildOrderPdfData('spk');
            const deadline = _oj.deadline
              ? new Date(_oj.deadline + 'T00:00:00').toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })
              : 'Belum ditetapkan';
            _spkDraftData = {
              ...base,
              deadline,
              tanggal_spk: _orderDocDate(new Date()),
              nomor_spk: '',
              catatan_produksi: _oj.catatan || '',
              kebutuhan_material: [],
              items: base.items.map(it => ({
                ...it,
                dimensi: (it.panjang && it.lebar) ? `${it.panjang}×${it.lebar} cm` : '—',
                specification: it.specification || [],
                spesifikasi: it.spesifikasi || '',
              })),
            };
            // Auto-populate kebutuhan material dari BOM produk
            if (!PRODUCTS?.length) { try { await loadProducts(); } catch (_) {} }
            const matMap = new Map();
            for (const ojItem of _ojItems) {
              if (ojItem.tipe !== 'produk' || !ojItem.ref_id) continue;
              const prod = (PRODUCTS || []).find(p => p.id === ojItem.ref_id);
              if (!prod?.items?.length) continue;
              const orderQty = Number(ojItem.qty) || 1;
              for (const bahan of prod.items) {
                const nama = (bahan.nama || '').trim();
                if (!nama) continue;
                const qtyBeli = (Number(bahan.snap_qty_beli) || Number(bahan.qty) || 0) * orderQty;
                const satuan = bahan.satuan || 'pcs';
                if (matMap.has(nama)) { matMap.get(nama).qty += qtyBeli; }
                else { matMap.set(nama, { nama, qty: qtyBeli, satuan }); }
              }
            }
            if (matMap.size) {
              _spkDraftData.kebutuhan_material = [...matMap.values()].map((m, i) => ({ ...m, no: i + 1 }));
            }
            const lastSpk = (_ojDocs || []).find(d => d.doc_type === 'spk');
            if (lastSpk?.data) {
              const prev = lastSpk.data;
              if (prev.catatan_produksi) _spkDraftData.catatan_produksi = prev.catatan_produksi;
              if (prev.kebutuhan_material?.length) _spkDraftData.kebutuhan_material = prev.kebutuhan_material;
              _spkDraftData.items = _spkDraftData.items.map((it, idx) => {
                const pi = prev.items?.[idx] || {};
                const prevSpec = pi.spesifikasi || (Array.isArray(pi.specification) ? pi.specification.join('\n') : '');
                return prevSpec ? { ...it, spesifikasi: prevSpec, specification: prevSpec.split('\n').filter(Boolean) } : it;
              });
            }
            const old = document.getElementById('mo-spk-review');
            if (old) old.remove();
            const matRowsHtml = _spkDraftData.kebutuhan_material.length
              ? _spkDraftData.kebutuhan_material.map(m => `<div class="spk-mat-row" style="display:grid;grid-template-columns:minmax(0,1fr) 70px 70px auto;gap:6px;align-items:center"><input class="inp spk-mat-nama-input" value="${esc(m.nama || '')}" placeholder="Nama material..." style="width:100%;box-sizing:border-box"><input class="inp spk-mat-qty-input" type="number" min="0" step="any" value="${esc(String(m.qty ?? ''))}" placeholder="Qty" style="width:100%;box-sizing:border-box"><input class="inp spk-mat-satuan-input" value="${esc(m.satuan || 'pcs')}" placeholder="pcs" style="width:100%;box-sizing:border-box"><button class="btn-icon" onclick="removeSpkMatRow(this)" style="flex-shrink:0;color:var(--danger)" title="Hapus"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button></div>`).join('')
              : `<div class="spk-mat-empty" style="font-size:11px;color:var(--text3);padding:4px 0">Belum ada material. Klik "+ Tambah" untuk menambahkan.</div>`;
            const itemsHtml = _spkDraftData.items.map((item, idx) => `
              <div style="border:1px solid var(--border);border-radius:var(--r-sm);padding:10px;background:var(--card2)">
                <div style="display:grid;grid-template-columns:minmax(0,1fr) 80px;gap:8px;margin-bottom:8px">
                  <div class="fld" style="margin:0">
                    <label>Nama Item</label>
                    <input class="inp" value="${esc(item.nama || item.deskripsi || '')}" disabled style="width:100%;box-sizing:border-box;opacity:.75">
                  </div>
                  <div class="fld" style="margin:0">
                    <label>Qty</label>
                    <input class="inp" value="${esc(String(item.qty) + ' ' + (item.satuan || 'pcs'))}" disabled style="width:100%;box-sizing:border-box;opacity:.75">
                  </div>
                </div>
                <div class="fld" style="margin:0">
                  <label>Spesifikasi</label>
                  <textarea class="inp" id="spk-item-spec-${idx}" rows="4" style="width:100%;box-sizing:border-box;resize:vertical;line-height:1.5" placeholder="Tulis satu spesifikasi per baris">${esc(item.spesifikasi || (Array.isArray(item.specification) ? item.specification.join('\n') : ''))}</textarea>
                </div>
              </div>`).join('');
            const overlay = document.createElement('div');
            overlay.className = 'overlay';
            overlay.id = 'mo-spk-review';
            overlay.innerHTML = `
              <div class="modal" style="width:min(720px,94vw);max-height:92vh;overflow:hidden;display:flex;flex-direction:column">
                <div class="mhd">
                  <span class="mtitle">Generate SPK</span>
                  <button aria-label="Tutup" class="btn-icon" onclick="closeSPKReview()"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
                </div>
                <div class="mbd" style="overflow-y:auto;flex:1">
                  <div style="font-size:12px;color:var(--text3);margin-bottom:12px">Deadline diambil dari tanggal deadline order. Spec disimpan di snapshot SPK, tidak mengubah data order.</div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">
                    <div class="fld" style="margin:0">
                      <label>Deadline</label>
                      <input class="inp" value="${esc(deadline)}" readonly style="color:var(--text3);background:var(--card2);width:100%;box-sizing:border-box">
                    </div>
                    <div class="fld" style="margin:0">
                      <label>No. Order</label>
                      <input class="inp" value="${esc(_oj.nomor_order || '')}" readonly style="color:var(--text3);background:var(--card2);width:100%;box-sizing:border-box">
                    </div>
                  </div>
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:8px">Spesifikasi per Item</div>
                  <div style="display:grid;gap:8px;margin-bottom:14px">${itemsHtml}</div>
                  <div style="margin-bottom:14px">
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                      <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3)">Kebutuhan Material</span>
                      <button class="btn btn-sm btn-ghost" type="button" onclick="addSpkMatRow()">+ Tambah</button>
                    </div>
                    <div id="spk-mat-list" style="display:grid;gap:6px">
                      ${matRowsHtml}
                    </div>
                  </div>
                  <div class="fld" style="margin:0">
                    <label>Catatan Produksi <span style="font-weight:400;color:var(--text3)">(opsional)</span></label>
                    <textarea class="inp" id="spk-catatan" rows="2" style="width:100%;box-sizing:border-box;resize:vertical" placeholder="Instruksi khusus untuk tim produksi...">${esc(_spkDraftData.catatan_produksi)}</textarea>
                  </div>
                </div>
                <div class="mft">
                  <button class="btn btn-ghost" onclick="closeSPKReview()">Batal</button>
                  <button class="btn btn-acc" id="spk-save-btn" onclick="saveSPKReview()">Buat &amp; Cetak SPK</button>
                </div>
              </div>`;
            document.body.appendChild(overlay);
            oModal('mo-spk-review');
          }
          function closeSPKReview() {
            cModal('mo-spk-review');
            setTimeout(() => document.getElementById('mo-spk-review')?.remove(), 120);
          }
          function addSpkMatRow() {
            const list = document.getElementById('spk-mat-list');
            if (!list) return;
            list.querySelector('.spk-mat-empty')?.remove();
            const row = document.createElement('div');
            row.className = 'spk-mat-row';
            row.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) 70px 70px auto;gap:6px;align-items:center';
            row.innerHTML = `<input class="inp spk-mat-nama-input" placeholder="Nama material..." style="width:100%;box-sizing:border-box"><input class="inp spk-mat-qty-input" type="number" min="0" step="any" placeholder="Qty" style="width:100%;box-sizing:border-box"><input class="inp spk-mat-satuan-input" placeholder="pcs" style="width:100%;box-sizing:border-box"><button class="btn-icon" onclick="removeSpkMatRow(this)" style="flex-shrink:0;color:var(--danger)" title="Hapus"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>`;
            list.appendChild(row);
          }
          function removeSpkMatRow(btn) {
            const row = btn.closest('.spk-mat-row');
            const list = document.getElementById('spk-mat-list');
            if (!row || !list) return;
            row.remove();
            if (!list.querySelectorAll('.spk-mat-row').length) {
              const hint = document.createElement('div');
              hint.className = 'spk-mat-empty';
              hint.style.cssText = 'font-size:11px;color:var(--text3);padding:4px 0';
              hint.textContent = 'Belum ada material. Klik "+ Tambah" untuk menambahkan.';
              list.appendChild(hint);
            }
          }
          function _collectSpkMat() {
            const result = [];
            let no = 1;
            document.querySelectorAll('#spk-mat-list .spk-mat-row').forEach(row => {
              const nama = row.querySelector('.spk-mat-nama-input')?.value.trim() || '';
              const qty = parseFloat(row.querySelector('.spk-mat-qty-input')?.value) || 0;
              const satuan = row.querySelector('.spk-mat-satuan-input')?.value.trim() || 'pcs';
              if (nama) result.push({ no: no++, nama, qty, satuan });
            });
            return result;
          }
          async function saveSPKReview() {
            const btn = document.getElementById('spk-save-btn');
            if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
            try {
              const data = JSON.parse(JSON.stringify(_spkDraftData || {}));
              data.items = data.items.map((it, idx) => {
                const specText = document.getElementById(`spk-item-spec-${idx}`)?.value || '';
                const lines = specText.split('\n').map(s => s.trim()).filter(Boolean);
                return { ...it, specification: lines, spesifikasi: lines.join('\n') };
              });
              data.kebutuhan_material = _collectSpkMat();
              data.catatan_produksi = document.getElementById('spk-catatan')?.value.trim() || '';
              const saved = await saveSPKDocument(data);
              if (saved) closeSPKReview();
            } finally {
              if (btn) { btn.disabled = false; btn.textContent = 'Buat & Cetak SPK'; }
            }
          }
          async function saveSPKDocument(data) {
            let saved;
            try {
              saved = await api('POST', `/orders/${_oj.id}/documents`, { doc_type: 'spk', title: 'Surat Perintah Kerja', data });
            } catch { return; }
            if (!saved) return;
            _ojDocs = [saved, ...(_ojDocs || []).filter(d => d.id !== saved.id)];
            renderOrdModal();
            const pdfData = saved.data || data;
            const docNumber = saved.doc_number || pdfData.nomor_spk || ('SPK-' + (_oj.nomor_order || 'ORDER'));
            toast(`${docNumber} disimpan`);
            const imageAtts = (_ojAttachments || []).filter(a =>
              a.id && a.trello_url && (/\.(png|jpe?g|webp|gif)$/i.test(a.file_name || '') || /^image\//i.test(a.mime_type || ''))
            );
            await generatePdf('spk', pdfData, _orderDocFileName(docNumber) + '.pdf', null,
              imageAtts.length ? { extraImages: imageAtts.map(a => ({ url: a.url || `${WORKER_URL}/orders/${_oj.id}/attachments/${a.id}/image`, name: a.file_name })) } : {}
            );
            return saved;
          }

          async function _printNotaLegacy() {
            if (!_oj) return;
            await AppModuleLoader.ensureJsPdfWithAutoTable();
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
            const W = 210, mL = 12, mR = 198;
            let y = 12;

            const money = n => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
            const fmtDate = d => { const dt = d ? new Date(d) : new Date(); return dt.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }); };
            const hr = (yy, c = 180) => { doc.setDrawColor(c); doc.setLineWidth(0.3); doc.line(mL, yy, mR, yy); };

            // ── Terbilang ──
            function _terb(n) {
              const s = ['','satu','dua','tiga','empat','lima','enam','tujuh','delapan','sembilan','sepuluh','sebelas'];
              n = Math.round(Math.abs(n));
              if (n === 0) return 'nol';
              if (n < 12) return s[n];
              if (n < 20) return s[n - 10] + ' belas';
              if (n < 100) return s[Math.floor(n / 10)] + ' puluh' + (n % 10 ? ' ' + s[n % 10] : '');
              if (n < 200) return 'seratus' + (n % 100 ? ' ' + _terb(n % 100) : '');
              if (n < 1000) return s[Math.floor(n / 100)] + ' ratus' + (n % 100 ? ' ' + _terb(n % 100) : '');
              if (n < 2000) return 'seribu' + (n % 1000 ? ' ' + _terb(n % 1000) : '');
              if (n < 1e6) return _terb(Math.floor(n / 1000)) + ' ribu' + (n % 1000 ? ' ' + _terb(n % 1000) : '');
              if (n < 1e9) return _terb(Math.floor(n / 1e6)) + ' juta' + (n % 1e6 ? ' ' + _terb(n % 1e6) : '');
              return _terb(Math.floor(n / 1e9)) + ' miliar' + (n % 1e9 ? ' ' + _terb(n % 1e9) : '');
            }
            const terbilang = n => { const t = _terb(n); return t.charAt(0).toUpperCase() + t.slice(1) + ' rupiah'; };

            // ── Totals ──
            const sub = _ojItems.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0);
            const discFlat = Number(_oj.diskon_flat) || 0;
            const discPct  = Number(_oj.diskon) || 0;
            const discNom  = discFlat > 0 ? Math.min(discFlat, sub) : Math.round(sub * discPct / 100);
            const dpp  = sub - discNom;
            const ppn  = _oj.tax_ppn ? Math.round(dpp * _docPpnRate) : 0;
            const pph  = _oj.tax_pph ? Math.round(dpp * 0.02) : 0;
            const total = dpp + ppn - pph;
            const paid = _ojPays.reduce((a, p) => a + (Number(p.nominal) || 0), 0);
            const sisa = total - paid;

            // ── HEADER ──
            // Logo SVG — scale viewBox 138.4×146.1 → 20mm lebar
            // Polygon 1 — hitam (kiri)
            doc.setFillColor(0, 0, 0);
            doc.lines([[-4.71, 0], [-5.88, 12.05], [4.71, 0]], mL + 10.59, y + 4.83, [1, 1], 'F', true);
            // Polygon 2 — merah #cd232c (kanan)
            doc.setFillColor(205, 35, 44);
            doc.lines([[4.71, 0], [7.05, 14.46], [-4.71, 0]], mL + 8.24, y, [1, 1], 'F', true);
            // Polygon 3 — hitam (bawah)
            doc.setFillColor(0, 0, 0);
            doc.lines([[2.05, 4.23], [9.42, 0], [-2.06, -4.23]], mL + 4.71, y + 16.88, [1, 1], 'F', true);

            // Company info
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(15);
            doc.setTextColor(20, 20, 20);
            doc.text('Lacos Advertising', mL + 24, y + 8);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(80, 80, 80);
            doc.text('Jl. Panti Karya No. 11, Taman, Mojorejo Madiun 63139', mL + 24, y + 14);
            doc.text('Telp: 081803390888  |  lacosmadiun@gmail.com', mL + 24, y + 19);

            // Title kanan
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(18);
            doc.setTextColor(20, 20, 20);
            doc.text('Faktur Penjualan', mR, y + 8, { align: 'right' });
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(60, 60, 60);
            doc.text('No: ' + (_oj.nomor_order || '-'), mR, y + 14, { align: 'right' });
            doc.text('Tanggal: ' + fmtDate(_oj.created_at), mR, y + 19, { align: 'right' });

            y += 24;
            hr(y); y += 5;

            // ── CUSTOMER + PAYMENT INFO ──
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(0);
            doc.text(_oj.customer_nama || 'Walk-in Customer', mL, y);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(80, 80, 80);
            // Catatan order (_oj.catatan) SENGAJA tidak ditampilkan di Faktur —
            // itu catatan internal tim produksi (spesifikasi bahan/ukuran dll),
            // bukan untuk customer. Faktur cukup nama + telp.
            if (_oj.customer_telp) doc.text('Telp: ' + _oj.customer_telp, mL, y + 5);

            // Payment info kanan
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(60, 60, 60);
            doc.text('Transfer Payment  :  ' + _ORDER_DOC_REKENING.nomor, mR, y, { align: 'right' });
            doc.text('a/n ' + _ORDER_DOC_REKENING.atasNama, mR, y + 5, { align: 'right' });

            y += 12;
            hr(y); y += 3;

            // ── ITEMS TABLE ──
            const hasDim = _ojItems.some(it => (it.panjang && it.lebar) || it.dimensi);
            const tableHead = hasDim
              ? ['No', 'Item', 'Dimensi', 'Qty', 'Unit', 'Harga', 'Total Harga']
              : ['No', 'Item', 'Qty', 'Unit', 'Harga', 'Total Harga'];
            const tableBody = _ojItems.map((it, i) => {
              const row = [
                i + 1,
                it.nama || '-',
                Number(it.qty) || 0,
                it.satuan || 'pcs',
                money(it.harga_satuan),
                money((Number(it.qty) || 0) * (Number(it.harga_satuan) || 0)),
              ];
              if (hasDim) {
                const dim = (it.panjang && it.lebar)
                  ? it.panjang + ' x ' + it.lebar + (it.jumlah && it.jumlah > 1 ? ' x ' + it.jumlah : '')
                  : (it.dimensi || '');
                row.splice(2, 0, dim);
              }
              return row;
            });
            const colStylesWithDim = {
              0: { cellWidth: 12, halign: 'center' },
              1: { cellWidth: 'auto' },
              2: { cellWidth: 30, halign: 'center' },
              3: { cellWidth: 12, halign: 'center' },
              4: { cellWidth: 14, halign: 'center' },
              5: { cellWidth: 30, halign: 'right' },
              6: { cellWidth: 32, halign: 'right' },
            };
            const colStylesNoDim = {
              0: { cellWidth: 12, halign: 'center' },
              1: { cellWidth: 'auto' },
              2: { cellWidth: 12, halign: 'center' },
              3: { cellWidth: 14, halign: 'center' },
              4: { cellWidth: 30, halign: 'right' },
              5: { cellWidth: 32, halign: 'right' },
            };
            hr(y);
            doc.autoTable({
              startY: y,
              margin: { left: mL, right: W - mR },
              head: [tableHead],
              body: tableBody,
              theme: 'plain',
              headStyles: { textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8.5, cellPadding: { top: 3, bottom: 3, left: 1, right: 1 }, halign: 'center' },
              bodyStyles: { fontSize: 8.5, cellPadding: { top: 2, bottom: 2, left: 1, right: 1 }, textColor: [30, 30, 30] },
              columnStyles: hasDim ? colStylesWithDim : colStylesNoDim,
              didDrawRow: (data) => {
                if (data.row.section === 'head') {
                  doc.setDrawColor(0, 0, 0);
                  doc.setLineWidth(0.3);
                  doc.line(mL, data.row.y + data.row.height, mR, data.row.y + data.row.height);
                }
              },
            });
            hr(doc.lastAutoTable.finalY);

            y = doc.lastAutoTable.finalY + 7;

            // ── FOOTER: Terbilang (kiri) + Summary (kanan) ──
            const sumX = 118;

            // Terbilang
            doc.setFont('helvetica', 'bolditalic');
            doc.setFontSize(8.5);
            doc.setTextColor(30, 30, 30);
            const terbLines = doc.splitTextToSize(terbilang(total), sumX - mL - 4);
            doc.text(terbLines, mL, y);

            // Terms
            const terms = [
              'Barang yang sudah dibeli tidak dapat dikembalikan',
              'tanpa adanya perjanjian sebelumnya.',
              'Terima kasih atas kepercayaan Anda.',
              'Kami berharap untuk pesanan berikutnya.',
            ];
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(110, 110, 110);
            doc.text(terms, mL, y + terbLines.length * 4.5 + 3);

            // Summary rows (kanan)
            const sumRows = [['Sub Total', money(sub)]];
            if (discNom > 0) sumRows.push(['Diskon' + (discPct > 0 ? ' (' + discPct + '%)' : ''), '- ' + money(discNom)]);
            if (_oj.tax_ppn || _oj.tax_pph) sumRows.push(['DPP', money(dpp)]);
            if (paid > 0) sumRows.push(['DP', money(paid)]);
            if (ppn > 0) sumRows.push(['PPN (' + (_docPpnRate * 100) + '%)', '+ ' + money(ppn)]);
            if (pph > 0) sumRows.push(['PPh 23 (2%)', '- ' + money(pph)]);

            const rowH = 6;
            let sy = y;
            doc.setFontSize(8.5);
            for (const [label, val] of sumRows) {
              doc.setFont('helvetica', 'normal');
              doc.setTextColor(60, 60, 60);
              doc.text(label, sumX + 2, sy);
              doc.text(val, mR, sy, { align: 'right' });
              sy += rowH;
            }

            // Total (bold, background)
            doc.setFillColor(235, 235, 235);
            doc.rect(sumX, sy - 4, mR - sumX, rowH, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(0);
            doc.text('Total', sumX + 2, sy + 0.5);
            doc.text(money(total), mR, sy + 0.5, { align: 'right' });
            sy += rowH + 3;

            // Status lunas / sisa
            if (sisa <= 0) {
              doc.setFillColor(34, 197, 94);
              doc.roundedRect(mR - 32, sy - 4, 34, 7, 2, 2, 'F');
              doc.setTextColor(255, 255, 255);
              doc.setFontSize(9);
              doc.text('LUNAS', mR - 15, sy + 0.5, { align: 'center' });
              doc.setTextColor(0);
            } else if (paid > 0) {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(8.5);
              doc.setTextColor(60, 60, 60);
              doc.text('Sisa Bayar', sumX + 2, sy);
              doc.setFont('helvetica', 'bold');
              doc.setTextColor(180, 20, 20);
              doc.text(money(sisa), mR, sy, { align: 'right' });
              doc.setTextColor(0);
            }

            // Bottom line + operator
            const botY = Math.max(sy + 15, y + 45);
            hr(botY, 210);
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(7.5);
            doc.setTextColor(160, 160, 160);
            doc.text('Dicetak: ' + new Date().toLocaleDateString('id-ID') + '  |  ' + (currentEmail || ''), mL, botY + 5);

            const blobUrl = URL.createObjectURL(doc.output('blob'));
            showPdfPreviewModal(blobUrl, 'Nota-' + _oj.nomor_order + '.pdf', { image: _notaImage() });
          }

          // ── GLOBAL SEARCH ──
