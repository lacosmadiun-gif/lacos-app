(function attachModuleManifest(globalScope) {
  globalScope.APP_MODULE_VERSION = '20261222-custom-payroll-3';

  globalScope.APP_CDN_LIBS = {
    XLSX:       'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
    // SheetJS community TIDAK bisa menulis style (bold/border/fill/merge) — itu
    // fitur berbayar. Untuk export laporan keuangan yang harus terlihat seperti
    // dokumen akuntansi, dipakai ExcelJS (MIT) yang mendukungnya penuh.
    // SheetJS tetap dipakai untuk IMPOR karena parser-nya lebih toleran.
    EXCELJS:    'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
    JSPDF:      'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    JSPDF_AUTO: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js',
    OPENTYPE:   'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.min.js',
    HANDLEBARS: 'https://cdnjs.cloudflare.com/ajax/libs/handlebars.js/4.7.8/handlebars.min.js',
    CM:         'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/codemirror.min.js',
    CM_XML:     'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/xml/xml.min.js',
    CM_CSS_M:   'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/css/css.min.js',
    CM_HTML:    'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/htmlmixed/htmlmixed.min.js',
    CM_STYLE:   'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/codemirror.min.css',
    H2C:        'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    QR:         'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
    SUPABASE:   'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js',
    QUILL_JS:   'https://cdnjs.cloudflare.com/ajax/libs/quill/1.3.7/quill.min.js',
    QUILL_CSS:  'https://cdnjs.cloudflare.com/ajax/libs/quill/1.3.7/quill.snow.min.css',
    APEXCHARTS: 'https://cdnjs.cloudflare.com/ajax/libs/apexcharts/5.5.0/apexcharts.min.js',
    THREE:      'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    // pdf.js 3.x = UMD (window.pdfjsLib), cocok dengan ensureLib; 4.x hanya ESM.
    // Dipakai untuk mengubah PDF nota jadi PNG yang SAMA PERSIS dengan cetakan A4.
    PDFJS:        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    PDFJS_WORKER: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  };

  globalScope.APP_MODULE_SCRIPTS = [
    'core/runtime-config.js',
    'core/shell-ui.js',
    'core/legacy-state.js',
    'pages/timeline.js',
    'pages/orders-state.js',
    'core/app-runtime.js',
    'core/data-loader.js',
    'core/navigation.js',
    'pages/tasks-checklist.js',
    'pages/dashboard.js',
    'core/global-search.js',
    'pages/database.js',
    'pages/masters-leads.js',
    'pages/orders-list.js',
    'pages/orders-create.js',
    'pages/orders-detail-modal.js',
    'pages/orders-item-customer.js',
    'pages/orders-items-payments.js',
    'pages/orders-meta.js',
    'pages/orders-attachments.js',
    'pages/orders-actions.js',
    'pages/orders-finalisasi.js',
    'pages/order-documents.js',
    'core/header-search.js',
    'pages/data-dump.js',
    'pages/pdf-template-defaults.js',
    'pages/pdf-render-engine.js',
    'pages/public-catalog.js',
    'core/media-utils.js',
    'core/chart-theme.js', // ApexCharts (MIT) theme bootstrap — lihat modules/core/chart-theme.js
    'pages/media.js',
    'pages/product-photos.js',
    'core/ui-controls.js',
    'pages/material-supplier-forms.js',
    'pages/products.js',
    'core/app-bootstrap.js',
    'pages/calculator.js',
    'pages/user-manager.js',
    'core/beranda-hp.js',
    'core/mobile-shell.js',
    'core/app-init.js',
  ];

  globalScope.APP_PAGE_MODULES = {
    template: [
      'pages/pdf-template-manager.js',
      'pages/pdf-visual-designer.js',
    ],
    database: [
      'pages/material-import-export.js',
    ],
    katalog: [
      'pages/neon-fonts.js',
    ],
    absensi: [
      'pages/attendance.js',
      'pages/absen-selfie.js',
    ],
    tools: [
      'pages/tools.js',
    ],
    opname: [
      'pages/stock-count.js',
    ],
    closing: [
      'pages/closing-pecahan.js',
      'pages/closing-harian.js',
    ],
    hr: [
      'pages/absen-selfie.js',
      'pages/hr.js',
    ],
    keuangan: [
      'pages/finance-transactions.js',
      'pages/finance-langganan.js',
      'pages/finance-trial-balance.js',
      'pages/finance-pl-aggregate.js',
      'pages/finance-general-ledger.js',
      'pages/finance-pl-comparative.js',
      'pages/finance-period-closing.js',
      'pages/finance-inventory-reconciliation.js',
      'pages/finance-pendapatan-kategori.js',
      'pages/finance-export-excel.js',
      'pages/finance-sales-expenses.js',
      'pages/finance-keuangan.js',
      'pages/finance-jurnal-coa.js',
      'pages/finance-laporan.js',
      'pages/finance-modals.js',
    ],
    pengadaan: [
      'pages/procurement.js',
      'pages/payables.js',
    ],
    settings: [
      'pages/calculator-configs.js', // dipakai section admin "Konfigurasi Kalkulator" di bawah
      'pages/settings.js',
    ],
    calc: [
      'pages/calculator-configs.js',
      'pages/calculator-channel-letter.js',
      'pages/calculator-neonbox.js',
      'pages/calculator-box.js',
    ],
  };
})(window);
