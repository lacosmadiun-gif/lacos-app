(function attachOrdersCreate(globalScope) {
  // ── Buat Order Baru (Form Modal Dialog) ──
  function openAddOrder() {
    const custInp = document.getElementById('new-ord-cust-inp');
    const custId = document.getElementById('new-ord-cust-id');
    const list = document.getElementById('new-ord-cust-list');
    const deadline = document.getElementById('new-ord-deadline');
    const catatan = document.getElementById('new-ord-catatan');

    if (custInp) custInp.value = '';
    if (custId) custId.value = '';
    if (list) list.style.display = 'none';

    // Default deadline 3 hari ke depan untuk produksi
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + 3);
    if (deadline) deadline.value = targetDate.toISOString().slice(0, 10);
    if (catatan) catatan.value = '';

    setNewOrdType('design_prod');
    oModal('mo-add-order');

    setTimeout(() => {
      if (custInp) custInp.focus();
    }, 120);
  }

  function setNewOrdType(type) {
    const valInp = document.getElementById('new-ord-type');
    if (valInp) valInp.value = type;

    const btnProd = document.getElementById('btn-type-prod');
    const btnDirect = document.getElementById('btn-type-direct');
    if (btnProd) btnProd.classList.toggle('on', type === 'design_prod');
    if (btnDirect) btnDirect.classList.toggle('on', type === 'direct');

    // Sesuaikan default deadline jika beralih tipe
    const deadline = document.getElementById('new-ord-deadline');
    if (deadline && !deadline.value) {
      const d = new Date();
      if (type === 'design_prod') d.setDate(d.getDate() + 3);
      deadline.value = d.toISOString().slice(0, 10);
    }
  }

  function newOrdCustSearch(q) {
    const list = document.getElementById('new-ord-cust-list');
    if (!list) return;

    q = (q || '').trim().toLowerCase();
    const custs = (Array.isArray(CUSTOMERS) ? CUSTOMERS : []).filter(c =>
      !q || (c.nama && c.nama.toLowerCase().includes(q))
    ).slice(0, 15);

    const addBtn = q && !custs.some(c => c.nama.toLowerCase() === q)
      ? `<div class="order-cust-item order-cust-item-new" onmousedown="newOrdAddQuickCust('${esc(q)}')">+ Tambah "${esc(q)}" sebagai pelanggan baru</div>`
      : '';

    if (!custs.length && !addBtn) {
      list.innerHTML = '<div class="u-p8-12 u-t12 u-text3">Belum ada data pelanggan</div>';
      list.style.display = 'block';
      return;
    }

    list.innerHTML = custs.map(c =>
      `<div class="order-cust-item" onmousedown="newOrdCustPick('${esc(c.nama)}', '${c.id}')">${esc(c.nama)}${c.telepon ? ` <span class="u-t10 u-text3">(${esc(c.telepon)})</span>` : ''}</div>`
    ).join('') + addBtn;

    list.style.display = 'block';
  }

  function newOrdCustPick(nama, id) {
    const custInp = document.getElementById('new-ord-cust-inp');
    const custId = document.getElementById('new-ord-cust-id');
    const list = document.getElementById('new-ord-cust-list');

    if (custInp) custInp.value = nama;
    if (custId) custId.value = id || '';
    if (list) list.style.display = 'none';
  }

  async function newOrdAddQuickCust(nama) {
    if (!nama || !nama.trim()) return;
    const list = document.getElementById('new-ord-cust-list');
    if (list) list.style.display = 'none';

    try {
      const newCust = await api('POST', '/customers', { nama: nama.trim() });
      if (newCust?.id) {
        if (Array.isArray(CUSTOMERS)) CUSTOMERS.unshift(newCust);
        newOrdCustPick(newCust.nama, newCust.id);
        toast('Pelanggan baru ditambahkan');
      } else {
        toast('Gagal menambah pelanggan baru', 'error');
      }
    } catch {
      toast('Gagal menambah pelanggan baru', 'error');
    }
  }

  async function submitNewOrder() {
    const custInp = document.getElementById('new-ord-cust-inp');
    const custIdInp = document.getElementById('new-ord-cust-id');
    const typeInp = document.getElementById('new-ord-type');
    const deadlineInp = document.getElementById('new-ord-deadline');
    const catatanInp = document.getElementById('new-ord-catatan');
    const btn = document.getElementById('new-ord-submit-btn');

    const customer_nama = custInp ? custInp.value.trim() : '';
    const customer_id = custIdInp && custIdInp.value ? custIdInp.value : null;
    const order_type = typeInp ? typeInp.value : 'design_prod';
    const deadline = deadlineInp && deadlineInp.value ? deadlineInp.value : new Date().toISOString().slice(0, 10);
    const catatan = catatanInp ? catatanInp.value.trim() : '';

    if (!customer_nama) {
      toast('Nama pelanggan wajib diisi', 'error');
      if (custInp) custInp.focus();
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Membuat Order...';
    }

    try {
      const saved = await api('POST', '/orders', {
        status: 'draft',
        order_type,
        diskon: 0,
        customer_id,
        customer_nama,
        catatan: catatan || null,
        deadline,
      });

      if (Array.isArray(ORDERS)) ORDERS.unshift(saved);
      cModal('mo-add-order');
      await loadAndRenderOrders();
      await openOrd(saved.id);
      toast('Order baru dibuat: ' + saved.nomor_order);
    } catch (e) {
      toast('Gagal membuat order: ' + (e.message || ''), 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Buat & Buka Order';
      }
    }
  }

  // Global bindings
  globalScope.openAddOrder = openAddOrder;
  globalScope.setNewOrdType = setNewOrdType;
  globalScope.newOrdCustSearch = newOrdCustSearch;
  globalScope.newOrdCustPick = newOrdCustPick;
  globalScope.newOrdAddQuickCust = newOrdAddQuickCust;
  globalScope.submitNewOrder = submitNewOrder;
})(window);
