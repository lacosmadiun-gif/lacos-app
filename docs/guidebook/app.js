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
})();
