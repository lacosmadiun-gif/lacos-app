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
})();
