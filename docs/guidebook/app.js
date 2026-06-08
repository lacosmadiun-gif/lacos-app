(function () {
  const rupiah = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  });

  const fmt = (value) => rupiah.format(value).replace(/\s/g, "");

  const orderDemo = document.querySelector("[data-order-demo]");
  const orderModal = document.querySelector("[data-order-modal]");
  const orderStatus = document.querySelector("[data-order-status]");
  const paidTotal = document.querySelector("[data-paid-total]");
  const remainingTotal = document.querySelector("[data-remaining-total]");

  function setOrderState(state) {
    if (!orderDemo) return;

    if (state === "payment") {
      orderModal.hidden = false;
      orderStatus.textContent = "Draft";
      orderStatus.classList.remove("success");
      paidTotal.textContent = fmt(0);
      remainingTotal.textContent = fmt(2100000);
      return;
    }

    orderModal.hidden = true;

    if (state === "confirmed") {
      orderStatus.textContent = "Confirmed";
      orderStatus.classList.add("success");
      paidTotal.textContent = fmt(500000);
      remainingTotal.textContent = fmt(1600000);
      return;
    }

    orderStatus.textContent = "Draft";
    orderStatus.classList.remove("success");
    paidTotal.textContent = fmt(0);
    remainingTotal.textContent = fmt(2100000);
  }

  document.querySelectorAll("[data-order-state]").forEach((button) => {
    button.addEventListener("click", () => setOrderState(button.dataset.orderState));
  });

  const calcRows = document.querySelector("[data-calc-lines]");
  const calcStateLabel = document.querySelector("[data-calc-state-label]");
  const kpiMaterial = document.querySelector("[data-kpi-material]");
  const kpiService = document.querySelector("[data-kpi-service]");
  const kpiTotal = document.querySelector("[data-kpi-total]");
  const kpiPrice = document.querySelector("[data-kpi-price]");
  const calcOutput = document.querySelector("[data-calc-output] p");

  const calcStates = {
    material: {
      label: "In-house",
      material: 262500,
      service: 0,
      price: 365000,
      output: "Dua bahan internal terbaca di Daftar Bahan dan HPP bahan naik sesuai qty.",
      rows: [
        ["MAG Acrylic Transparan 4 x 8", "Manual", "0.5 lbr", 187500],
        ["Vinyl Translucent", "Manual", "1 m2", 75000]
      ]
    },
    service: {
      label: "Hybrid",
      material: 262500,
      service: 250000,
      price: 715000,
      output: "Jasa luar masuk ke HPP Jasa, tetapi tidak ikut mengurangi stok bahan internal.",
      rows: [
        ["MAG Acrylic Transparan 4 x 8", "Manual", "0.5 lbr", 187500],
        ["Vinyl Translucent", "Manual", "1 m2", 75000],
        ["Jasa Pasang Vendor", "Jasa Luar", "1 jasa", 250000]
      ]
    },
    margin: {
      label: "Margin 35%",
      material: 262500,
      service: 250000,
      price: 790000,
      output: "Harga jual sudah lebih besar dari HPP total dan margin bisa dijelaskan ke owner/admin.",
      rows: [
        ["MAG Acrylic Transparan 4 x 8", "Manual", "0.5 lbr", 187500],
        ["Vinyl Translucent", "Manual", "1 m2", 75000],
        ["Jasa Pasang Vendor", "Jasa Luar", "1 jasa", 250000]
      ]
    },
    order: {
      label: "Order Draft",
      material: 262500,
      service: 250000,
      price: 790000,
      output: "Kalkulasi siap dibawa menjadi order draft. Customer, deadline, dan pembayaran dilengkapi di Penjualan.",
      rows: [
        ["Item Jual: Neon Box Akrilik", "Order", "1 pcs", 790000],
        ["Bahan internal", "BOM", "2 baris", 262500],
        ["Jasa vendor", "Jasa Luar", "1 baris", 250000]
      ]
    }
  };

  function renderCalcRows(rows) {
    if (!calcRows) return;
    calcRows.innerHTML = rows.map((row) => (
      `<tr><td>${row[0]}</td><td>${row[1]}</td><td>${row[2]}</td><td>${fmt(row[3])}</td></tr>`
    )).join("");
  }

  function setCalcState(step) {
    const state = calcStates[step] || calcStates.material;
    const total = state.material + state.service;

    calcStateLabel.textContent = state.label;
    kpiMaterial.textContent = fmt(state.material);
    kpiService.textContent = fmt(state.service);
    kpiTotal.textContent = fmt(total);
    kpiPrice.textContent = fmt(state.price);
    calcOutput.textContent = state.output;
    renderCalcRows(state.rows);
  }

  document.querySelectorAll("[data-calc-step]").forEach((button) => {
    button.addEventListener("click", () => setCalcState(button.dataset.calcStep));
  });

  const timelineStatus = document.querySelector("[data-timeline-status]");
  const timelineTitle = document.querySelector("[data-timeline-title]");
  const timelineCopy = document.querySelector("[data-timeline-copy]");
  const timelineOwner = document.querySelector("[data-timeline-owner]");
  const timelineNext = document.querySelector("[data-timeline-next]");
  const timelineChecks = document.querySelectorAll("[data-timeline-check]");
  const timelineNodes = [...document.querySelectorAll("[data-timeline-step]")];
  const timelineOrder = ["design", "review", "production", "handover", "done"];

  const timelineStates = {
    design: {
      status: "Design",
      title: "Design in Progress",
      copy: "Tim design mengerjakan file sesuai catatan order dan lampiran customer.",
      owner: "Owner: Design",
      next: "Next: kirim review",
      checks: [false, false]
    },
    review: {
      status: "Review",
      title: "Design Review",
      copy: "CS/Admin mengecek file dan meminta revisi jika masih ada detail yang belum sesuai.",
      owner: "Owner: CS/Admin",
      next: "Next: approved atau revisi",
      checks: [true, false]
    },
    production: {
      status: "Produksi",
      title: "In Production",
      copy: "Production mulai kerja setelah design approved dan kebutuhan bahan sudah aman.",
      owner: "Owner: Production",
      next: "Next: finalisasi",
      checks: [true, true]
    },
    handover: {
      status: "Finalisasi",
      title: "Handover Pending",
      copy: "Order siap pickup, pemasangan, atau pengiriman. Tim memastikan output fisik sudah selesai.",
      owner: "Owner: CS/Admin",
      next: "Next: pickup/pasang",
      checks: [true, true]
    },
    done: {
      status: "Done",
      title: "Operational Close",
      copy: "Pekerjaan operasional selesai. Finance tetap follow-up jika masih ada sisa pembayaran.",
      owner: "Owner: Finance",
      next: "Next: laporan dan piutang",
      checks: [true, true]
    }
  };

  function setTimelineState(step) {
    if (!timelineStatus) return;
    const state = timelineStates[step] || timelineStates.design;
    const activeIndex = timelineOrder.indexOf(step);

    timelineStatus.textContent = state.status;
    timelineStatus.classList.toggle("success", step === "done");
    timelineTitle.textContent = state.title;
    timelineCopy.textContent = state.copy;
    timelineOwner.textContent = state.owner;
    timelineNext.textContent = state.next;

    timelineNodes.forEach((node) => {
      const index = timelineOrder.indexOf(node.dataset.timelineStep);
      node.classList.toggle("active", index === activeIndex);
      node.classList.toggle("done", index < activeIndex);
    });

    timelineChecks.forEach((row, index) => {
      row.classList.toggle("done", Boolean(state.checks[index]));
    });
  }

  timelineNodes.forEach((button) => {
    button.addEventListener("click", () => setTimelineState(button.dataset.timelineStep));
  });

  const productPanel = document.querySelector("[data-product-view-panel]");
  const productOutput = document.querySelector("[data-product-output] p");
  const shopCount = document.querySelector("[data-shop-count]");

  function setProductView(view) {
    if (!productPanel) return;
    productPanel.classList.toggle("grid", view === "grid");
    productPanel.classList.toggle("list", view === "list");
    document.querySelectorAll("[data-product-view]").forEach((button) => {
      button.classList.toggle("active", button.dataset.productView === view);
    });
  }

  function setProductState(state) {
    if (!productOutput) return;
    if (state === "shop") {
      shopCount.textContent = "43 aktif";
      productOutput.textContent = "Produk sudah siap tampil di Shop. Pastikan foto, harga, dan deskripsi sudah dicek.";
      return;
    }

    if (state === "saved") {
      shopCount.textContent = "42 aktif";
      productOutput.textContent = "Produk tersimpan membawa SKU, HPP, harga jual, margin, dan item bahan dari Calculator.";
      return;
    }

    shopCount.textContent = "42 aktif";
    productOutput.textContent = "Draft produk belum boleh dipakai publik sebelum SKU, harga, dan status publikasi dicek.";
  }

  document.querySelectorAll("[data-product-view]").forEach((button) => {
    button.addEventListener("click", () => setProductView(button.dataset.productView));
  });

  document.querySelectorAll("[data-product-state]").forEach((button) => {
    button.addEventListener("click", () => setProductState(button.dataset.productState));
  });

  const materialLines = document.querySelector("[data-material-lines]");
  const materialAlert = document.querySelector("[data-material-alert]");
  const materialOutput = document.querySelector("[data-material-output] p");

  const materialStates = {
    safe: {
      alert: "Stok Aman",
      alertClass: "",
      output: "Material punya satuan pakai, harga beli, stok, dan minimum yang bisa dipakai Calculator dan produksi.",
      rows: [
        ["MAG Acrylic Transparan 4 x 8", "lbr", 375000, 12, 4, ""],
        ["Vinyl Translucent", "m2", 75000, 18, 8, ""]
      ]
    },
    low: {
      alert: "Stok Rendah",
      alertClass: "warning",
      output: "Stok rendah harus difollow-up sebelum order masuk produksi agar tidak menghambat Timeline.",
      rows: [
        ["MAG Acrylic Transparan 4 x 8", "lbr", 375000, 3, 4, "low-stock"],
        ["Vinyl Translucent", "m2", 75000, 18, 8, ""]
      ]
    },
    price: {
      alert: "Harga Update",
      alertClass: "warning",
      output: "Harga beli terbaru akan mempengaruhi HPP Calculator dan margin produk berikutnya.",
      rows: [
        ["MAG Acrylic Transparan 4 x 8", "lbr", 395000, 12, 4, "price-updated"],
        ["Vinyl Translucent", "m2", 82000, 18, 8, "price-updated"]
      ]
    }
  };

  function setMaterialState(stateKey) {
    if (!materialLines) return;
    const state = materialStates[stateKey] || materialStates.safe;
    materialAlert.textContent = state.alert;
    materialAlert.classList.toggle("warning", state.alertClass === "warning");
    materialOutput.textContent = state.output;
    materialLines.innerHTML = state.rows.map((row) => (
      `<tr class="${row[5]}"><td>${row[0]}</td><td>${row[1]}</td><td>${fmt(row[2])}</td><td>${row[3]}</td><td>${row[4]}</td></tr>`
    )).join("");
  }

  document.querySelectorAll("[data-material-state]").forEach((button) => {
    button.addEventListener("click", () => setMaterialState(button.dataset.materialState));
  });

  const procurementStatus = document.querySelector("[data-procurement-status]");
  const procurementNodes = [...document.querySelectorAll("[data-procurement-state]")].filter((el) => el.classList.contains("po-node"));
  const procurementLines = document.querySelector("[data-procurement-lines]");
  const procurementOutput = document.querySelector("[data-procurement-output] p");
  const poType = document.querySelector("[data-po-type]");
  const poReceived = document.querySelector("[data-po-received]");
  const poDebt = document.querySelector("[data-po-debt]");
  const procurementOrder = ["draft", "confirmed", "received", "payable", "paid"];

  const procurementStates = {
    draft: {
      status: "Draft PO",
      type: "Credit",
      received: "0 item",
      debt: fmt(0),
      output: "PO masih draft. Supplier, item, qty, dan tipe cash/credit harus dicek sebelum confirm.",
      rows: [["MAG Acrylic Transparan 4 x 8", "10 lbr", "0 lbr", "Draft", ""]]
    },
    confirmed: {
      status: "Confirmed",
      type: "Credit",
      received: "0 item",
      debt: fmt(4350000),
      output: "PO credit yang sudah confirmed membuat hutang supplier dan menunggu goods receipt.",
      rows: [["MAG Acrylic Transparan 4 x 8", "10 lbr", "0 lbr", "Menunggu barang", "payable"]]
    },
    received: {
      status: "Partial",
      type: "Credit",
      received: "6 item",
      debt: fmt(4350000),
      output: "Goods receipt menambah stok sesuai qty diterima. PO tetap partial jika belum semua barang masuk.",
      rows: [["MAG Acrylic Transparan 4 x 8", "10 lbr", "6 lbr", "Partial receipt", "received"]]
    },
    payable: {
      status: "Hutang Aktif",
      type: "Credit",
      received: "10 item",
      debt: fmt(4350000),
      output: "Barang sudah diterima dan hutang aktif harus masuk daftar follow-up Finance.",
      rows: [["MAG Acrylic Transparan 4 x 8", "10 lbr", "10 lbr", "Closed / unpaid", "payable"]]
    },
    paid: {
      status: "Paid",
      type: "Credit",
      received: "10 item",
      debt: fmt(0),
      output: "Pembayaran hutang menurunkan saldo akun dan menutup sisa hutang, bukan menjadi beban Laba Rugi.",
      rows: [["MAG Acrylic Transparan 4 x 8", "10 lbr", "10 lbr", "Closed / paid", "received"]]
    }
  };

  function setProcurementState(stateKey) {
    if (!procurementStatus) return;
    const state = procurementStates[stateKey] || procurementStates.draft;
    const activeIndex = procurementOrder.indexOf(stateKey);

    procurementStatus.textContent = state.status;
    procurementStatus.classList.toggle("success", stateKey === "paid");
    procurementStatus.classList.toggle("warning", stateKey === "payable" || stateKey === "received");
    poType.textContent = state.type;
    poReceived.textContent = state.received;
    poDebt.textContent = state.debt;
    procurementOutput.textContent = state.output;

    procurementNodes.forEach((node) => {
      const index = procurementOrder.indexOf(node.dataset.procurementState);
      node.classList.toggle("active", index === activeIndex);
      node.classList.toggle("done", index < activeIndex);
    });

    procurementLines.innerHTML = state.rows.map((row) => (
      `<tr class="${row[4]}"><td>${row[0]}</td><td>${row[1]}</td><td>${row[2]}</td><td>${row[3]}</td></tr>`
    )).join("");
  }

  document.querySelectorAll("[data-procurement-state]").forEach((button) => {
    button.addEventListener("click", () => setProcurementState(button.dataset.procurementState));
  });

  const financePanel = document.querySelector("[data-finance-panel]");
  const financeOutput = document.querySelector("[data-finance-output] p");
  const financeIncome = document.querySelector("[data-finance-income]");
  const financeExpense = document.querySelector("[data-finance-expense]");
  const financeNet = document.querySelector("[data-finance-net]");
  const financeBalance = document.querySelector("[data-finance-balance]");

  const financeTabs = {
    transactions: {
      html: `
        <div class="ledger-list">
          <div class="ledger-row inflow"><span>DP ORD-260609-014</span><strong>+${fmt(500000)}</strong></div>
          <div class="ledger-row outflow"><span>Bayar hutang Supplier Akrilik</span><strong>-${fmt(2000000)}</strong></div>
          <div class="ledger-row outflow"><span>HPP penjualan order done</span><strong>-${fmt(512500)}</strong></div>
        </div>
      `,
      output: "Tab Transaksi dipakai untuk audit uang masuk/keluar dan sumber auto-entry."
    },
    accounts: {
      html: `
        <div class="ledger-list">
          <div class="ledger-row"><span>Bank BCA</span><strong>${fmt(24700000)}</strong></div>
          <div class="ledger-row"><span>Kas Utama</span><strong>${fmt(4200000)}</strong></div>
          <div class="ledger-row"><span>Bank Mandiri</span><strong>${fmt(2800000)}</strong></div>
        </div>
      `,
      output: "Tab Akun dipakai untuk cek saldo kas/bank dan transfer antar akun."
    },
    reports: {
      html: `
        <div class="report-card">
          <span class="mini-label">Laba Bersih Bulan Ini</span>
          <strong>${fmt(9350000)}</strong>
          <p>Omzet dikurangi HPP penjualan dan beban lain. Pembelian bahan baku dan bayar hutang tidak dihitung sebagai beban langsung.</p>
        </div>
      `,
      output: "Tab Laporan dipakai owner/admin untuk membaca Laba Rugi, P&L order, Arus Kas, dan Neraca."
    }
  };

  const financeStates = {
    payment: {
      income: 19100000,
      expense: 9250000,
      balance: 32200000,
      output: "Pembayaran order menambah inflow dan mengurangi sisa tagihan customer."
    },
    cashflow: {
      income: 18600000,
      expense: 9250000,
      balance: 31700000,
      output: "Arus Kas membaca uang masuk dan keluar berdasarkan tanggal transaksi."
    },
    pl: {
      income: 18600000,
      expense: 9250000,
      balance: 31700000,
      output: "Laba Rugi hanya memasukkan HPP penjualan dan beban operasional, bukan pembelian bahan baku sebagai asset purchase."
    },
    orderpl: {
      income: 2100000,
      expense: 512500,
      balance: 31700000,
      output: "P&L Order membaca pendapatan, HPP, laba, dan margin untuk satu order."
    }
  };

  function setFinanceTab(tabKey) {
    if (!financePanel) return;
    const tab = financeTabs[tabKey] || financeTabs.transactions;
    financePanel.innerHTML = tab.html;
    financeOutput.textContent = tab.output;
    document.querySelectorAll("[data-finance-tab]").forEach((button) => {
      button.classList.toggle("active", button.dataset.financeTab === tabKey);
    });
  }

  function setFinanceState(stateKey) {
    if (!financeOutput) return;
    const state = financeStates[stateKey] || financeStates.cashflow;
    const net = state.income - state.expense;
    financeIncome.textContent = fmt(state.income);
    financeExpense.textContent = fmt(state.expense);
    financeNet.textContent = fmt(net);
    financeBalance.textContent = fmt(state.balance);
    financeOutput.textContent = state.output;
  }

  document.querySelectorAll("[data-finance-tab]").forEach((button) => {
    button.addEventListener("click", () => setFinanceTab(button.dataset.financeTab));
  });

  document.querySelectorAll("[data-finance-state]").forEach((button) => {
    button.addEventListener("click", () => setFinanceState(button.dataset.financeState));
  });

  const trainingTitle = document.querySelector("[data-training-title]");
  const trainingDuration = document.querySelector("[data-training-duration]");
  const trainingFocus = document.querySelector("[data-training-focus]");
  const trainingOutput = document.querySelector("[data-training-output]");
  const trainingPath = document.querySelector("[data-training-path]");

  const trainingRoles = {
    cs: {
      title: "CS/Admin Penjualan",
      duration: "2 hari",
      focus: "Order dan pembayaran",
      output: "Order aktif siap produksi",
      steps: [
        ["Kenali alur bisnis", "Baca Gambaran Sistem dan Alur Bisnis Utama."],
        ["Buat order draft", "Isi customer, item, deadline, dan catatan."],
        ["Catat pembayaran", "Masukkan DP dan cek sisa tagihan."]
      ]
    },
    design: {
      title: "Design",
      duration: "1 hari",
      focus: "Timeline design",
      output: "File review/approved rapi",
      steps: [
        ["Baca order dari Timeline", "Cek catatan, lampiran, dan deadline."],
        ["Update status design", "Pindahkan progress ke review/revisi/approved."],
        ["Siapkan handoff", "Pastikan file final jelas untuk produksi."]
      ]
    },
    production: {
      title: "Production",
      duration: "1 hari",
      focus: "Produksi dan finalisasi",
      output: "Order selesai operasional",
      steps: [
        ["Cek ready for production", "Mulai hanya ketika design/kebutuhan sudah aman."],
        ["Update progress produksi", "Pindahkan status sesuai pekerjaan fisik."],
        ["Finalisasi", "Pastikan pickup/pasang/done sesuai kondisi order."]
      ]
    },
    finance: {
      title: "Finance",
      duration: "2 hari",
      focus: "Pembayaran dan laporan",
      output: "Piutang, hutang, dan laporan terbaca",
      steps: [
        ["Audit pembayaran order", "Cek DP, pelunasan, dan sisa tagihan."],
        ["Kelola hutang", "Bayar hutang sesuai sisa dan akun benar."],
        ["Baca laporan", "Validasi Laba Rugi, Arus Kas, Neraca, dan P&L Order."]
      ]
    },
    owner: {
      title: "Owner/Admin",
      duration: "1 hari",
      focus: "Monitoring dan audit",
      output: "Keputusan bisnis berbasis data",
      steps: [
        ["Baca Dashboard", "Cek order aktif, deadline, piutang, dan hutang."],
        ["Audit margin/HPP", "Lihat produk, calculator, dan P&L order."],
        ["Review laporan", "Cek laporan bulanan dan masalah operasional."]
      ]
    }
  };

  function renderTraining(roleKey) {
    if (!trainingTitle) return;
    const role = trainingRoles[roleKey] || trainingRoles.cs;
    trainingTitle.textContent = role.title;
    trainingDuration.textContent = role.duration;
    trainingFocus.textContent = role.focus;
    trainingOutput.textContent = role.output;
    trainingPath.innerHTML = role.steps.map((step, index) => (
      `<article class="training-step"><span>${index + 1}</span><div><strong>${step[0]}</strong><p>${step[1]}</p></div></article>`
    )).join("");
    document.querySelectorAll("[data-training-role]").forEach((button) => {
      button.classList.toggle("active", button.dataset.trainingRole === roleKey);
    });
  }

  document.querySelectorAll("[data-training-role]").forEach((button) => {
    button.addEventListener("click", () => renderTraining(button.dataset.trainingRole));
  });

  const helpSelect = document.querySelector("[data-help-select]");
  const helpTitle = document.querySelector("[data-help-title]");
  const helpSymptom = document.querySelector("[data-help-symptom]");
  const helpCheck = document.querySelector("[data-help-check]");
  const helpEscalate = document.querySelector("[data-help-escalate]");
  const helpSteps = document.querySelector("[data-help-steps]");

  const helpTopics = {
    data: {
      title: "Data tidak muncul",
      symptom: "Halaman terbuka, tetapi tabel/card masih kosong atau loading terlalu lama.",
      check: "Refresh halaman, cek koneksi, lalu login ulang jika session habis.",
      escalate: "Hubungi admin jika data tetap kosong setelah login ulang dan modul lain normal.",
      steps: ["Refresh halaman.", "Cek apakah modul lain bisa memuat data.", "Logout dan login ulang."]
    },
    confirm: {
      title: "Order tidak bisa dikonfirmasi",
      symptom: "Tombol confirm gagal atau order tetap berada di draft.",
      check: "Cek customer, item, deadline, harga, dan pembayaran minimum jika diwajibkan.",
      escalate: "Laporkan nomor order dan pesan error jika semua data minimum sudah lengkap.",
      steps: ["Lengkapi customer dan kontak.", "Pastikan minimal satu item valid.", "Isi deadline dan ulangi confirm."]
    },
    hpp: {
      title: "HPP tidak muncul",
      symptom: "Baris bahan atau ringkasan Calculator tidak menampilkan HPP.",
      check: "Cek bahan, qty, satuan pakai, harga beli material, dan mode Manual/Auto.",
      escalate: "Laporkan nama bahan dan satuan jika harga beli sudah ada tetapi HPP tetap kosong.",
      steps: ["Pilih bahan dari database material.", "Isi qty dan satuan pakai.", "Cek harga beli material di Bahan Baku."]
    },
    upload: {
      title: "Upload gagal",
      symptom: "File tidak masuk, progress berhenti, atau muncul error upload.",
      check: "Cek ukuran file, koneksi, dan format file yang dipakai.",
      escalate: "Kirim nama file, ukuran file, modul upload, dan waktu kejadian ke admin.",
      steps: ["Coba file lebih kecil.", "Ganti nama file agar jelas.", "Refresh lalu upload ulang."]
    },
    pdf: {
      title: "PDF tidak sesuai",
      symptom: "Preview atau hasil PDF tidak mengikuti template yang diharapkan.",
      check: "Cek template aktif, variable, dan data order/customer yang masuk.",
      escalate: "Laporkan nama template dan contoh order yang hasil PDF-nya salah.",
      steps: ["Preview ulang template.", "Cek variable wajib.", "Simpan template setelah revisi."]
    }
  };

  function renderHelp(topicKey) {
    if (!helpTitle) return;
    const topic = helpTopics[topicKey] || helpTopics.data;
    helpTitle.textContent = topic.title;
    helpSymptom.textContent = topic.symptom;
    helpCheck.textContent = topic.check;
    helpEscalate.textContent = topic.escalate;
    helpSteps.innerHTML = topic.steps.map((step, index) => (
      `<div class="resolution-step">${index + 1}. ${step}</div>`
    )).join("");
  }

  if (helpSelect) {
    helpSelect.addEventListener("change", () => renderHelp(helpSelect.value));
  }

  document.querySelectorAll(".learning-panel input[type='checkbox']").forEach((input, index) => {
    const key = `lacos-guide-check-${index}`;
    input.checked = localStorage.getItem(key) === "1";
    input.addEventListener("change", () => {
      localStorage.setItem(key, input.checked ? "1" : "0");
    });
  });

  const navLinks = [...document.querySelectorAll(".nav-link")];
  const sections = navLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);

  const observer = new IntersectionObserver((entries) => {
    const active = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

    if (!active) return;

    navLinks.forEach((link) => {
      link.classList.toggle("active", link.getAttribute("href") === `#${active.target.id}`);
    });
  }, {
    rootMargin: "-20% 0px -65% 0px",
    threshold: [0.1, 0.25, 0.5]
  });

  sections.forEach((section) => observer.observe(section));

  const printButton = document.querySelector("[data-print]");
  if (printButton) {
    printButton.addEventListener("click", () => window.print());
  }

  setOrderState("draft");
  setCalcState("material");
  setTimelineState("design");
  setProductView("grid");
  setProductState("saved");
  setMaterialState("safe");
  setProcurementState("draft");
  setFinanceTab("transactions");
  setFinanceState("cashflow");
  renderTraining("cs");
  renderHelp("data");
})();
