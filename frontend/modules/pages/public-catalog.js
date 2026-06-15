          // ── KATALOG PUBLIK ──
          let FINISHING_OPTIONS = {}, _finishingEditId = null, _finishingProductId = null; // keyed by product_id
          let PRODUCT_VARIANTS = {}, _variantEditId = null, _variantProductId = null;

          async function loadPublicCatalogSettings() {
            try {
              const [finishing, variants] = await Promise.all([
                api('GET', '/finishing-options'),
                api('GET', '/product-variants'),
              ]);
              FINISHING_OPTIONS = {};
              (Array.isArray(finishing) ? finishing : []).forEach(f => {
                const pid = f.product_id;
                if (!pid) return;
                if (!FINISHING_OPTIONS[pid]) FINISHING_OPTIONS[pid] = [];
                FINISHING_OPTIONS[pid].push(f);
              });
              PRODUCT_VARIANTS = {};
              (Array.isArray(variants) ? variants : []).forEach(v => {
                if (!PRODUCT_VARIANTS[v.product_id]) PRODUCT_VARIANTS[v.product_id] = [];
                PRODUCT_VARIANTS[v.product_id].push(v);
              });
            } catch { FINISHING_OPTIONS = {}; PRODUCT_VARIANTS = {}; }
            rPubProducts();
          }

          function rFinishingForProduct(productId) {
            const list = FINISHING_OPTIONS[productId] || [];
            if (!list.length) return `<div style="font-size:12px;color:var(--text3);padding:10px;text-align:center;border:1px dashed var(--border);border-radius: var(--r-sm)">Belum ada finishing</div>`;
            return `<div style="display:flex;flex-direction:column;gap:0">
        ${list.map((f, i) => `
          <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-bottom:${i < list.length - 1 ? '0' : ''};border-radius:${i === 0 ? '8px 8px 0 0' : i === list.length - 1 ? '0 0 8px 8px' : '0'}">
            <div style="flex:1">
              <div style="font-size:13px;font-weight:600">${esc(f.nama)}</div>
              <div style="font-size:11px;color:var(--text3)">+Rp ${Number(f.harga_per_m2).toLocaleString('id-ID')}/m²</div>
            </div>
          </div>`).join('')}
      </div>`;
          }

          let _katalogQ = '', _katalogProdId = null;

          function rPubProducts() {
            const el = document.getElementById('pubprod-list');
            if (!el) return;
            const shopAktif = PRODUCTS.filter(p => p.shop_enabled).length;
            const simAktif = PRODUCTS.filter(p => p.public_enabled).length;
            const filtered = PRODUCTS.filter(p => !_katalogQ || p.nama.toLowerCase().includes(_katalogQ.toLowerCase()));
            if (!PRODUCTS.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text3)">Belum ada produk.</div>'; return; }
            el.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <div style="position:relative;flex:1;min-width:120px">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text3);pointer-events:none"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input class="inp" placeholder="Cari produk..." oninput="_katalogQ=this.value;rPubProducts()" value="${esc(_katalogQ)}" style="width:100%;font-size:12px;padding:6px 10px 6px 28px;box-sizing:border-box">
          </div>
          <span style="font-size:11px;color:var(--text3);white-space:nowrap">Shop <b>${shopAktif}</b> · Sim <b>${simAktif}</b> / ${PRODUCTS.length}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 72px 72px;gap:0;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);padding:4px 10px;margin-bottom:2px">
          <div>Produk</div><div style="text-align:center">Shop</div><div style="text-align:center">Simulator</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:0">
          ${filtered.map((p, i) => {
              const shop = !!p.shop_enabled;
              const sim = !!p.public_enabled;
              const variants = PRODUCT_VARIANTS[p.id] || [];
              const dot = shop || sim ? '#16a34a' : 'var(--border)';
              return `<div style="display:grid;grid-template-columns:1fr 72px 72px;align-items:center;padding:9px 10px;border:1px solid var(--border);border-bottom:${i < filtered.length - 1 ? '0' : '1px solid var(--border)'};border-radius:${i === 0 ? '8px 8px 0 0' : i === filtered.length - 1 ? '0 0 8px 8px' : '0'}">
              <div onclick="openKatalogProd('${p.id}')" style="display:flex;align-items:center;gap:8px;cursor:pointer;min-width:0">
                <div style="width:7px;height:7px;border-radius:50%;flex-shrink:0;background:${dot}"></div>
                <div style="min-width:0">
                  <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.nama)}</div>
                  <div style="font-size:11px;color:var(--text3)">${idr(p.harga_jual || 0)}${variants.length ? ' · ' + variants.length + ' var' : ''}</div>
                </div>
              </div>
              <label class="tog-wrap" style="justify-content:center" onclick="event.stopPropagation()">
                <input type="checkbox" ${shop ? 'checked' : ''} onchange="toggleProdFlag('${p.id}','shop_enabled',this.checked)">
                <span class="tog-slider"></span>
              </label>
              <label class="tog-wrap" style="justify-content:center" onclick="event.stopPropagation()">
                <input type="checkbox" ${sim ? 'checked' : ''} onchange="toggleProdFlag('${p.id}','public_enabled',this.checked)">
                <span class="tog-slider"></span>
              </label>
            </div>`;
            }).join('')}
        </div>`;
          }

          function openKatalogProd(id) {
            _katalogProdId = id;
            rKatalogProdModal();
            oModal('mo-katalog-prod');
          }

          function rKatalogProdModal() {
            const p = PRODUCTS.find(x => x.id === _katalogProdId);
            if (!p) return;
            const shop = !!p.shop_enabled;
            const sim = !!p.public_enabled;
            const variants = PRODUCT_VARIANTS[p.id] || [];
            document.getElementById('mo-katalog-prod-title').textContent = p.nama;
            document.getElementById('mo-katalog-prod-body').innerHTML = `
        <div style="display:flex;flex-direction:column;gap:20px">

          <!-- Toggles -->
          <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px">
            <div style="background:var(--card2);border-radius:10px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px">
              <div>
                <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:4px">Shop</div>
                <div style="font-size:12px;font-weight:600;color:${shop ? 'var(--success)' : 'var(--text3)'}">${shop ? 'Tampil' : 'Tersembunyi'}</div>
              </div>
              <label class="tog-wrap">
                <input type="checkbox" ${shop ? 'checked' : ''} onchange="toggleProdFlag('${p.id}','shop_enabled',this.checked)">
                <span class="tog-slider"></span>
              </label>
            </div>
            <div style="background:var(--card2);border-radius:10px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px">
              <div>
                <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:4px">Simulator</div>
                <div style="font-size:12px;font-weight:600;color:${sim ? 'var(--success)' : 'var(--text3)'}">${sim ? 'Aktif' : 'Nonaktif'}</div>
              </div>
              <label class="tog-wrap">
                <input type="checkbox" ${sim ? 'checked' : ''} onchange="toggleProdFlag('${p.id}','public_enabled',this.checked)">
                <span class="tog-slider"></span>
              </label>
            </div>
          </div>

          <!-- Diskon -->
          <div style="background:var(--card2);border-radius:10px;padding:14px 16px">
            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3);margin-bottom:10px">Diskon Toko</div>
            <div style="display:flex;align-items:center;gap:8px">
              <input class="inp spn" id="katalog-diskon-input" type="number" inputmode="numeric" min="0" max="100" value="${p.diskon ?? ''}" placeholder="—" style="max-width:80px;font-size:13px;-moz-appearance:textfield" oninput="this.value=this.value.replace(/[^0-9]/g,'')">
              <span style="font-size:13px;color:var(--text3)">%</span>
              <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="saveKatalogDiskon('${p.id}')">Simpan</button>
            </div>
            <div style="font-size:11px;color:var(--text3);margin-top:6px">Label diskon akan muncul di kartu produk shop. Kosongkan untuk hapus diskon.</div>
          </div>

          <!-- Model Harga -->
          <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--card2);border-radius: var(--r-sm)">
            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text3)">Model Harga</div>
            <div style="font-size:12px;font-weight:600;color:var(--text)">${(p.pricing_model || 'area') === 'pcs' ? 'Per Pcs (satuan)' : 'Area (per m²)'}</div>
            <div style="font-size:10px;color:var(--text3);margin-left:auto">ubah di Edit Produk</div>
          </div>

          <!-- Variants (read-only, kelola di modul Produk) -->
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
              <div style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">Varian (${variants.length})</div>
              <span style="font-size:11px;color:var(--text3)">Kelola di Produk</span>
            </div>
            ${variants.length ? `<div style="display:flex;flex-direction:column">
              ${variants.map((v, i) => {
              const isPcs = (p.pricing_model || 'area') === 'pcs';
              const hargaLabel = isPcs
                ? `Rp ${Number(v.harga_per_pcs || 0).toLocaleString('id-ID')}/pcs · min. ${v.min_order || 1} pcs`
                : `Rp ${Number(v.harga_per_m2 || 0).toLocaleString('id-ID')}/m²`;
              return `<div style="display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid var(--border);border-bottom:${i < variants.length - 1 ? '0' : ''};border-radius:${i === 0 ? '8px 8px 0 0' : i === variants.length - 1 ? '0 0 8px 8px' : '0'}">
                  <div style="flex:1">
                    <div style="font-size:13px;font-weight:600">${esc(v.nama)}</div>
                    <div style="font-size:11px;color:var(--text3)">${hargaLabel}</div>
                  </div>
                </div>`;
            }).join('')}
            </div>` : `<div style="font-size:12px;color:var(--text3);padding:12px;text-align:center;border:1px dashed var(--border);border-radius: var(--r-sm)">Belum ada varian</div>`}
          </div>

          ${(p.pricing_model || 'area') === 'area' ? `
          <!-- Finishing (read-only, kelola di modul Produk) -->
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
              <div style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">Finishing (${(FINISHING_OPTIONS[p.id] || []).length})</div>
              <span style="font-size:11px;color:var(--text3)">Kelola di Produk</span>
            </div>
            ${rFinishingForProduct(p.id)}
          </div>` : ''}

        </div>`;
          }

          async function toggleProductPublic(id, enabled) {
            await toggleProdFlag(id, 'public_enabled', enabled);
          }

          async function toggleProdFlag(id, field, enabled) {
            try {
              await api('PUT', `/products/${id}`, { [field]: enabled });
              const p = PRODUCTS.find(x => x.id === id);
              if (p) p[field] = enabled;
              rPubProducts();
              rKatalogProdModal();
              _renderProdModal(); // refresh detail view toggles
              const labels = { shop_enabled: enabled ? 'Tampil di Shop' : 'Disembunyikan dari Shop', public_enabled: enabled ? 'Aktif di Simulator' : 'Nonaktif di Simulator' };
              toast(labels[field] || (enabled ? 'Diaktifkan' : 'Dinonaktifkan'));
            } catch { toast('Gagal update', 'error'); }
          }

          async function saveKatalogDiskon(id) {
            const raw = parseInt(document.getElementById('katalog-diskon-input')?.value) || null;
            const diskon = (raw !== null && raw >= 0 && raw <= 100) ? raw : null;
            try {
              await api('PUT', `/products/${id}`, { diskon });
              const p = PRODUCTS.find(x => x.id === id);
              if (p) p.diskon = diskon;
              rPubProducts();
              rKatalogProdModal();
              toast(diskon ? `Diskon ${diskon}% disimpan` : 'Diskon dihapus');
            } catch { toast('Gagal simpan diskon', 'error'); }
          }

          function openAddFinishing(productId) {
            _finishingEditId = null;
            _finishingProductId = productId;
            const p = PRODUCTS.find(x => x.id === productId);
            document.getElementById('mo-finishing-title').textContent = `Tambah Finishing — ${p?.nama || ''}`;
            document.getElementById('finishing-nama').value = '';
            document.getElementById('finishing-harga').value = '';
            document.getElementById('finishing-price-flat').value = '';
            document.getElementById('finishing-group-name').value = '';
            document.getElementById('finishing-group-order').value = '0';
            document.getElementById('finishing-display-type').value = 'cards';
            document.getElementById('finishing-color-hex').value = '';
            document.getElementById('finishing-color-row').style.display = 'none';
            document.getElementById('finishing-thumbnail-url').value = '';
            document.getElementById('finishing-description').value = '';
            document.getElementById('finishing-thumb-preview').style.display = 'none';
            document.getElementById('finishing-layer-url').value = '';
            document.getElementById('finishing-layer-preview').style.display = 'none';
            document.getElementById('finishing-active').checked = true;
            document.getElementById('finishing-is-none').checked = false;
            document.getElementById('mo-finishing-library').style.display = 'none';
            document.getElementById('btn-finishing-library').classList.remove('btn-primary');
            document.getElementById('btn-finishing-layer-library').classList.remove('btn-primary');
            oModal('mo-finishing');
          }
          function openEditFinishing(id, productId) {
            const f = (FINISHING_OPTIONS[productId] || []).find(x => x.id === id);
            if (!f) return;
            _finishingEditId = id;
            _finishingProductId = productId;
            const p = PRODUCTS.find(x => x.id === productId);
            document.getElementById('mo-finishing-title').textContent = `Edit Finishing — ${p?.nama || ''}`;
            document.getElementById('finishing-nama').value = f.nama;
            document.getElementById('finishing-harga').value = f.harga_per_m2;
            document.getElementById('finishing-price-flat').value = f.price_flat || 0;
            document.getElementById('finishing-group-name').value = f.group_name || '';
            document.getElementById('finishing-group-order').value = f.group_order ?? 0;
            document.getElementById('finishing-display-type').value = f.display_type || 'cards';
            document.getElementById('finishing-color-hex').value = f.color_hex || '';
            document.getElementById('finishing-color-row').style.display = f.display_type === 'swatches' ? '' : 'none';
            document.getElementById('finishing-thumbnail-url').value = f.thumbnail_url || '';
            document.getElementById('finishing-description').value = f.description || '';
            const prevEl = document.getElementById('finishing-thumb-preview');
            const imgEl = document.getElementById('finishing-thumb-img');
            if (f.thumbnail_url) { imgEl.src = f.thumbnail_url; prevEl.style.display = ''; }
            else { prevEl.style.display = 'none'; }
            document.getElementById('finishing-layer-url').value = f.layer_url || '';
            const layerPrev = document.getElementById('finishing-layer-preview');
            const layerImg = document.getElementById('finishing-layer-img');
            if (f.layer_url) { layerImg.src = f.layer_url; layerPrev.style.display = ''; }
            else { layerPrev.style.display = 'none'; }
            document.getElementById('finishing-active').checked = !!f.active;
            document.getElementById('finishing-is-none').checked = !!f.is_none_option;
            document.getElementById('mo-finishing-library').style.display = 'none';
            document.getElementById('btn-finishing-library').classList.remove('btn-primary');
            document.getElementById('btn-finishing-layer-library').classList.remove('btn-primary');
            oModal('mo-finishing');
          }
          async function saveFinishing() {
            const nama = document.getElementById('finishing-nama').value.trim();
            const harga = parseFloat(document.getElementById('finishing-harga').value) || 0;
            const price_flat = parseFloat(document.getElementById('finishing-price-flat').value) || 0;
            const group_name = document.getElementById('finishing-group-name').value.trim() || 'Finishing';
            const group_order = parseInt(document.getElementById('finishing-group-order').value) || 0;
            const display_type = document.getElementById('finishing-display-type').value || 'cards';
            const color_hex = document.getElementById('finishing-color-hex').value.trim() || null;
            const active = document.getElementById('finishing-active').checked;
            const is_none_option = document.getElementById('finishing-is-none').checked;
            if (!nama) { toast('Nama wajib diisi', 'error'); return; }
            const btn = document.getElementById('mo-finishing-btn');
            btn.disabled = true;
            const thumbnail_url = document.getElementById('finishing-thumbnail-url').value.trim() || null;
            const description = document.getElementById('finishing-description').value.trim() || null;
            const layer_url = document.getElementById('finishing-layer-url').value.trim() || null;
            const payload = { nama, harga_per_m2: harga, price_flat, group_name, group_order, display_type, color_hex, active, is_none_option, thumbnail_url, description, layer_url };
            try {
              if (_finishingEditId) {
                const s = await api('PUT', `/finishing-options/${_finishingEditId}`, payload);
                const list = FINISHING_OPTIONS[_finishingProductId] || [];
                const i = list.findIndex(x => x.id === _finishingEditId);
                if (i >= 0) list[i] = { ...list[i], ...s };
              } else {
                const s = await api('POST', '/finishing-options', { ...payload, product_id: _finishingProductId });
                if (!FINISHING_OPTIONS[_finishingProductId]) FINISHING_OPTIONS[_finishingProductId] = [];
                FINISHING_OPTIONS[_finishingProductId].push(s);
              }
              cModal('mo-finishing');
              rKatalogProdModal();
              if (_prodDetailId === _finishingProductId) _renderProdModal();
              toast('Finishing disimpan');
            } catch { toast('Gagal simpan', 'error'); }
            btn.disabled = false;
          }
          async function deleteFinishing(id, productId) {
            const f = (FINISHING_OPTIONS[productId] || []).find(x => x.id === id);
            showConfirm('Hapus Finishing?', `"${f?.nama || ''}" akan dihapus.`, async () => {
              await api('DELETE', `/finishing-options/${id}`);
              if (FINISHING_OPTIONS[productId]) FINISHING_OPTIONS[productId] = FINISHING_OPTIONS[productId].filter(x => x.id !== id);
              rKatalogProdModal();
              if (_prodDetailId === productId) _renderProdModal();
              toast('Finishing dihapus');
            });
          }

          function _setVariantModalMode(model) {
            const isPcs = model === 'pcs';
            document.getElementById('variant-field-m2').style.display = isPcs ? 'none' : '';
            document.getElementById('variant-field-pcs').style.display = isPcs ? 'flex' : 'none';
          }
          function openAddVariant(productId) {
            _variantEditId = null;
            _variantProductId = productId;
            const p = PRODUCTS.find(x => x.id === productId);
            document.getElementById('mo-variant-title').textContent = `Tambah Variant — ${p?.nama || ''}`;
            document.getElementById('variant-nama').value = '';
            document.getElementById('variant-harga-m2').value = '';
            document.getElementById('variant-harga-pcs').value = '';
            document.getElementById('variant-min-order').value = '1';
            document.getElementById('variant-active').checked = true;
            _setVariantModalMode(p?.pricing_model || 'area');
            oModal('mo-variant');
          }
          function openEditVariant(id, productId) {
            const v = (PRODUCT_VARIANTS[productId] || []).find(x => x.id === id);
            if (!v) return;
            _variantEditId = id;
            _variantProductId = productId;
            const p = PRODUCTS.find(x => x.id === productId);
            document.getElementById('mo-variant-title').textContent = `Edit Variant — ${p?.nama || ''}`;
            document.getElementById('variant-nama').value = v.nama;
            document.getElementById('variant-harga-m2').value = v.harga_per_m2 || 0;
            document.getElementById('variant-harga-pcs').value = v.harga_per_pcs || 0;
            document.getElementById('variant-min-order').value = v.min_order || 1;
            document.getElementById('variant-active').checked = !!v.active;
            _setVariantModalMode(p?.pricing_model || 'area');
            oModal('mo-variant');
          }
          async function saveVariant() {
            const nama = document.getElementById('variant-nama').value.trim();
            const active = document.getElementById('variant-active').checked;
            if (!nama) { toast('Nama wajib diisi', 'error'); return; }
            const p = PRODUCTS.find(x => x.id === _variantProductId);
            const model = p?.pricing_model || 'area';
            const isPcs = model === 'pcs';
            const payload = isPcs
              ? { nama, harga_per_m2: 0, harga_per_pcs: parseFloat(document.getElementById('variant-harga-pcs').value) || 0, min_order: parseInt(document.getElementById('variant-min-order').value) || 1, active }
              : { nama, harga_per_m2: parseFloat(document.getElementById('variant-harga-m2').value) || 0, harga_per_pcs: 0, min_order: 1, active };
            const btn = document.getElementById('mo-variant-btn');
            btn.disabled = true;
            try {
              if (_variantEditId) {
                const s = await api('PUT', `/product-variants/${_variantEditId}`, payload);
                const list = PRODUCT_VARIANTS[_variantProductId] || [];
                const i = list.findIndex(x => x.id === _variantEditId);
                if (i >= 0) list[i] = { ...list[i], ...s };
              } else {
                const s = await api('POST', '/product-variants', { product_id: _variantProductId, ...payload });
                if (!PRODUCT_VARIANTS[_variantProductId]) PRODUCT_VARIANTS[_variantProductId] = [];
                PRODUCT_VARIANTS[_variantProductId].push(s);
              }
              cModal('mo-variant');
              rPubProducts();
              rKatalogProdModal();
              if (_prodDetailId === _variantProductId) _renderProdModal();
              toast('Variant disimpan');
            } catch { toast('Gagal simpan', 'error'); }
            btn.disabled = false;
          }
          async function deleteVariant(id, productId) {
            showConfirm('Hapus Variant?', 'Variant akan dihapus.', async () => {
              await api('DELETE', `/product-variants/${id}`);
              if (PRODUCT_VARIANTS[productId]) PRODUCT_VARIANTS[productId] = PRODUCT_VARIANTS[productId].filter(x => x.id !== id);
              rPubProducts();
              rKatalogProdModal();
              if (_prodDetailId === productId) _renderProdModal();
              toast('Variant dihapus');
            });
          }


    // =========================================================================
    // KATALOG TAB
    // =========================================================================
    let _katalogTab = 'produk';
    function switchKatalogTab(tab) {
      _katalogTab = tab;
      ['produk','neonfont'].forEach(t => {
        const btn = document.getElementById('katalog-tab-' + t);
        const content = document.getElementById('katalog-tab-content-' + t);
        if (!btn || !content) return;
        const active = t === tab;
        btn.style.borderBottomColor = active ? 'var(--accent)' : 'transparent';
        btn.style.color = active ? 'var(--accent)' : 'var(--text3)';
        content.style.display = active ? '' : 'none';
      });
      if (tab === 'neonfont') lNeonFonts();
    }
