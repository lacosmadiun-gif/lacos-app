<template>
  <q-page class="detail-page">

    <!-- Sticky back header -->
    <div class="detail-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="detail-header-center">
        <div class="detail-title">{{ order?.nomor_order || '…' }}</div>
        <div class="detail-sub">Detail Order</div>
      </div>
      <div style="width:36px;" />
    </div>

    <!-- Loading skeleton -->
    <template v-if="loading">
      <div class="skeleton-hero" />
      <div class="section-block" style="margin-top:14px;">
        <div class="sk-line sk-long skeleton" style="height:14px; margin:16px; margin-bottom:10px;" />
        <div class="sk-line sk-short skeleton" style="height:11px; margin:0 16px 6px;" />
        <div class="sk-line sk-long skeleton" style="height:11px; margin:0 16px 16px;" />
      </div>
    </template>

    <!-- Error -->
    <div v-else-if="error" class="empty-state" style="padding-top:60px;">
      <q-icon name="wifi_off" size="40px" class="empty-icon" />
      <div class="empty-title">Gagal memuat</div>
      <div class="empty-sub">{{ error }}</div>
      <button class="retry-btn" @click="load">Coba Lagi</button>
    </div>

    <!-- Content -->
    <template v-else-if="order">

      <!-- Status hero strip -->
      <div class="status-strip" :style="{ background: statusCfg.dim }">
        <div class="status-icon-wrap" :style="{ background: statusCfg.color + '22' }">
          <q-icon :name="statusCfg.icon" size="24px" :style="{ color: statusCfg.color }" />
        </div>
        <div style="flex:1; min-width:0;">
          <div class="status-label" :style="{ color: statusCfg.color }">{{ statusCfg.label }}</div>
          <div class="status-meta">Terakhir diperbarui {{ formatDate(order.updated_at) }}</div>
        </div>
        <span class="type-chip">{{ typeCfg.short }}</span>
      </div>

      <!-- Info card -->
      <div class="section-block">
        <div class="section-title">Informasi Order</div>
        <div class="info-grid">
          <div class="info-row">
            <span class="info-key">Pelanggan</span>
            <span class="info-val">{{ order.customer_nama || '—' }}</span>
          </div>
          <div class="info-row" v-if="order.customer_telp">
            <span class="info-key">Telepon</span>
            <a :href="'tel:' + order.customer_telp" class="info-val link">{{ order.customer_telp }}</a>
          </div>
          <div class="info-row">
            <span class="info-key">Nomor</span>
            <span class="info-val mono">{{ order.nomor_order }}</span>
          </div>
          <div class="info-row">
            <span class="info-key">Deadline</span>
            <span class="info-val" :style="deadlineStyle">
              {{ order.deadline ? formatDeadlineFull(order.deadline) : '—' }}
            </span>
          </div>
          <div class="info-row">
            <span class="info-key">Dibuat</span>
            <span class="info-val">{{ formatDate(order.created_at) }}</span>
          </div>
          <div class="info-row" v-if="order.catatan">
            <span class="info-key">Catatan</span>
            <span class="info-val">{{ order.catatan }}</span>
          </div>
        </div>
      </div>

      <!-- Items -->
      <div class="section-block">
        <div class="section-title-row">
          <span>Item Pesanan</span>
          <button class="add-item-btn" @click="openAddItem" :disabled="saving">
            <q-icon name="add" size="15px" />
            Tambah Item
          </button>
        </div>

        <div v-if="loadingItems" class="skeleton-list">
          <div v-for="i in 3" :key="i" style="padding:12px 14px; border-bottom:1px solid var(--border);">
            <div class="sk-line sk-long skeleton" style="height:13px; margin-bottom:8px;" />
            <div class="sk-line sk-short skeleton" style="height:11px;" />
          </div>
        </div>

        <div v-else-if="items.length === 0" class="mini-empty">
          <q-icon name="inbox" size="28px" style="color:var(--text3); opacity:0.5;" />
          <span>Belum ada item</span>
        </div>

        <div v-else class="items-list">
          <div v-for="item in items" :key="item.id" class="item-row">
            <div class="item-name">{{ item.nama || item.deskripsi || '—' }}</div>
            <div class="item-detail">
              <span class="item-qty">{{ item.qty }} {{ item.satuan || 'pcs' }}</span>
              <span class="dot" style="background:var(--border2);" />
              <span class="item-price">{{ formatRupiah(item.harga_satuan) }}</span>
              <span class="dot" style="background:var(--border2);" />
              <span class="item-total">= {{ formatRupiah((item.qty || 0) * (item.harga_satuan || 0)) }}</span>
            </div>
            <div v-if="item.keterangan" class="item-note">{{ item.keterangan }}</div>
          </div>
        </div>

        <!-- Subtotal / total -->
        <div v-if="items.length" class="total-box">
          <div v-if="order.diskon" class="total-row">
            <span>Subtotal</span>
            <span>{{ formatRupiah(subtotal) }}</span>
          </div>
          <div v-if="order.diskon" class="total-row discount">
            <span>Diskon {{ order.diskon }}%</span>
            <span>- {{ formatRupiah(Math.round(subtotal * order.diskon / 100)) }}</span>
          </div>
          <div class="total-row grand">
            <span>Total</span>
            <span>{{ formatRupiah(order.total_harga ?? grandTotal) }}</span>
          </div>
        </div>
      </div>

      <!-- Payments -->
      <div class="section-block">
        <div class="section-title">Pembayaran</div>

        <div v-if="loadingPayments" class="skeleton-list">
          <div v-for="i in 2" :key="i" style="padding:12px 14px; border-bottom:1px solid var(--border);">
            <div class="sk-line sk-long skeleton" style="height:13px;" />
          </div>
        </div>

        <div v-else-if="payments.length === 0" class="mini-empty">
          <q-icon name="payments" size="28px" style="color:var(--text3); opacity:0.5;" />
          <span>Belum ada pembayaran</span>
        </div>

        <div v-else class="payments-list">
          <div v-for="pay in payments" :key="pay.id" class="pay-row">
            <div class="pay-left">
              <div class="pay-type-badge">{{ payTypeLabel(pay.tipe) }}</div>
              <div class="pay-date">{{ formatDate(pay.tanggal || pay.created_at) }}</div>
            </div>
            <div class="pay-nominal">{{ formatRupiah(pay.nominal) }}</div>
          </div>
        </div>

        <!-- Sisa / lunas -->
        <div v-if="payments.length" class="sisa-row">
          <span class="sisa-label">Terbayar</span>
          <span class="sisa-paid">{{ formatRupiah(totalPaid) }}</span>
        </div>
        <div v-if="payments.length && sisa > 0" class="sisa-row">
          <span class="sisa-label">Sisa</span>
          <span class="sisa-unpaid">{{ formatRupiah(sisa) }}</span>
        </div>
        <div v-if="payments.length && sisa <= 0" class="lunas-badge">
          <q-icon name="check_circle" size="14px" />
          LUNAS
        </div>
      </div>

      <!-- Banner upload foto produksi — muncul hanya saat in_production -->
      <div
        v-if="order?.status === 'in_production'"
        class="prod-foto-banner"
        @click="attachEditMode = true; $nextTick(() => attachFileRef?.click())"
      >
        <q-icon name="photo_camera" size="22px" style="color:#f97316" />
        <div style="flex:1">
          <div style="font-weight:700;font-size:13px;color:#f97316">Upload Foto Dokumentasi</div>
          <div style="font-size:11px;color:var(--text3);margin-top:2px">
            {{ attachments.length ? attachments.length + ' foto terupload — tap untuk tambah' : 'Wajib upload sebelum selesaikan produksi' }}
          </div>
        </div>
        <q-icon name="chevron_right" size="18px" style="color:var(--text3)" />
      </div>

      <!-- Lampiran -->
      <div class="section-block">
        <div class="section-title-row">
          <span>Lampiran</span>
          <button class="edit-toggle" @click="attachEditMode = !attachEditMode" :disabled="savingAttach">
            <q-icon :name="attachEditMode ? 'done' : 'edit'" size="15px" />
          </button>
        </div>

        <!-- Hidden file input -->
        <input
          ref="attachFileRef"
          type="file"
          multiple
          style="display:none;"
          @change="onAttachFiles"
        />

        <div v-if="loadingAttachments" class="skeleton-list">
          <div style="padding:12px 16px;">
            <div class="sk-line sk-long skeleton" style="height:12px;" />
          </div>
        </div>

        <div v-else-if="attachments.length === 0 && !attachEditMode" class="mini-empty">
          <q-icon name="attach_file" size="28px" style="color:var(--text3); opacity:0.5;" />
          <span>Belum ada lampiran</span>
        </div>

        <div v-else>
          <div v-for="att in attachments" :key="att.id" class="att-row">
            <q-icon name="insert_drive_file" size="16px" class="att-icon" />
            <a
              :href="att.url || att.file_url || '#'"
              target="_blank"
              rel="noopener"
              class="att-name"
            >{{ att.filename || att.original_name || att.nama || 'File' }}</a>
            <button
              v-if="attachEditMode"
              class="att-delete"
              :disabled="savingAttach"
              @click="doDeleteAttach(att.id)"
            >
              <q-icon name="delete_outline" size="16px" />
            </button>
          </div>

          <!-- Upload button in edit mode -->
          <div v-if="attachEditMode" class="att-upload-row">
            <button
              class="att-upload-btn"
              :disabled="savingAttach"
              @click="attachFileRef?.click()"
            >
              <q-spinner v-if="savingAttach" size="15px" />
              <q-icon v-else name="upload" size="15px" />
              {{ savingAttach ? 'Mengupload…' : 'Upload File' }}
            </button>
          </div>
        </div>

        <!-- Upload button when list is empty but edit mode on -->
        <div v-if="attachEditMode && attachments.length === 0" class="att-upload-row">
          <button
            class="att-upload-btn"
            :disabled="savingAttach"
            @click="attachFileRef?.click()"
          >
            <q-spinner v-if="savingAttach" size="15px" />
            <q-icon v-else name="upload" size="15px" />
            {{ savingAttach ? 'Mengupload…' : 'Upload File' }}
          </button>
        </div>
      </div>

      <!-- Timeline / riwayat -->
      <div class="section-block" style="margin-bottom:100px;">
        <div class="section-title">Riwayat Status</div>

        <div v-if="loadingTimeline" class="skeleton-list">
          <div v-for="i in 3" :key="i" style="padding:12px 14px; border-bottom:1px solid var(--border);">
            <div class="sk-line sk-long skeleton" style="height:12px;" />
          </div>
        </div>

        <div v-else-if="timeline.length === 0" class="mini-empty">
          <q-icon name="history" size="28px" style="color:var(--text3); opacity:0.5;" />
          <span>Belum ada riwayat</span>
        </div>

        <div v-else class="timeline-list">
          <div v-for="(evt, idx) in timeline" :key="evt.id" class="tl-item">
            <div class="tl-dot-col">
              <div class="tl-dot" :style="{ background: idx === 0 ? 'var(--acc)' : 'var(--border2)' }" />
              <div v-if="idx < timeline.length - 1" class="tl-line" />
            </div>
            <div class="tl-body">
              <div class="tl-action">{{ evt.action }}</div>
              <div class="tl-meta">
                <span>{{ evt.user_nama || 'Sistem' }}</span>
                <span class="dot" style="background:var(--text3);" />
                <span>{{ formatDate(evt.created_at) }}</span>
              </div>
              <div v-if="evt.catatan" class="tl-note">{{ evt.catatan }}</div>
            </div>
          </div>
        </div>
      </div>

    </template>

    <!-- ── Action bar (fixed bottom, above bottom nav) ─────────────────────── -->
    <div v-if="order && !loading && !error" class="action-bar">
      <button
        class="action-btn action-btn--pay"
        :disabled="saving"
        @click="openPaySheet"
      >
        <q-icon name="payments" size="18px" />
        Catat Bayar
      </button>
      <button
        v-if="nextStatuses.length"
        class="action-btn action-btn--status"
        :disabled="saving"
        @click="statusSheet = true"
      >
        <q-icon name="swap_horiz" size="18px" />
        Update Status
      </button>
    </div>

    <!-- ═══════════════════════════════════════════════════════════════════════
         BOTTOM SHEET: UPDATE STATUS
    ════════════════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="statusSheet" position="bottom" :maximized="false">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Update Status Order</div>
        <div class="sheet-current">
          Status saat ini:
          <span :style="{ color: statusCfg.color, fontWeight: 700 }">{{ statusCfg.label }}</span>
        </div>

        <!-- Next status options -->
        <div class="sheet-options">
          <button
            v-for="ns in nextStatuses"
            :key="ns.status"
            :class="['status-option', { selected: selectedStatus === ns.status }]"
            @click="selectedStatus = ns.status"
          >
            <div class="status-option-icon" :style="{ background: ns.cfg.dim }">
              <q-icon :name="ns.cfg.icon" size="20px" :style="{ color: ns.cfg.color }" />
            </div>
            <div class="status-option-info">
              <div class="status-option-label">{{ ns.cfg.label }}</div>
              <div class="status-option-desc">{{ ns.desc }}</div>
            </div>
            <div class="status-option-check">
              <q-icon
                v-if="selectedStatus === ns.status"
                name="check_circle"
                size="20px"
                style="color:var(--acc);"
              />
            </div>
          </button>
        </div>

        <!-- Catatan -->
        <div class="sheet-field">
          <label class="sheet-label">Catatan (opsional)</label>
          <textarea
            v-model="statusCatatan"
            class="sheet-textarea"
            placeholder="Tambah catatan untuk riwayat…"
            rows="2"
          />
        </div>

        <!-- Buttons -->
        <div class="sheet-actions">
          <button class="sheet-cancel" @click="statusSheet = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--blue"
            :disabled="!selectedStatus || saving"
            @click="doUpdateStatus"
          >
            <q-spinner v-if="saving" size="16px" />
            <span v-else>Simpan</span>
          </button>
        </div>
      </div>
    </q-dialog>

    <!-- ═══════════════════════════════════════════════════════════════════════
         BOTTOM SHEET: CATAT PEMBAYARAN
    ════════════════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="paySheet" position="bottom" :maximized="false">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Catat Pembayaran</div>

        <!-- Sisa info -->
        <div v-if="sisa > 0" class="sheet-sisa-info">
          <div class="sheet-sisa-row">
            <span>Total order</span>
            <span>{{ formatRupiah(order.total_harga ?? grandTotal) }}</span>
          </div>
          <div class="sheet-sisa-row">
            <span>Terbayar</span>
            <span style="color:var(--green);">{{ formatRupiah(totalPaid) }}</span>
          </div>
          <div class="sheet-sisa-row sheet-sisa-row--bold">
            <span>Sisa</span>
            <span style="color:var(--warn);">{{ formatRupiah(sisa) }}</span>
          </div>
        </div>
        <div v-else class="lunas-badge" style="margin:0 0 16px;">
          <q-icon name="check_circle" size="14px" />
          Order sudah lunas
        </div>

        <!-- Tipe pembayaran -->
        <div class="sheet-field">
          <label class="sheet-label">Tipe Pembayaran</label>
          <div class="tipe-pills">
            <button
              v-for="t in tipePembayaran"
              :key="t.id"
              :class="['tipe-pill', { active: payForm.tipe === t.id }]"
              @click="payForm.tipe = t.id"
            >{{ t.label }}</button>
          </div>
        </div>

        <!-- Nominal -->
        <div class="sheet-field">
          <label class="sheet-label">Nominal</label>
          <div class="nominal-wrap">
            <span class="nominal-prefix">Rp</span>
            <input
              v-model="nominalRaw"
              type="number"
              inputmode="numeric"
              class="nominal-input"
              placeholder="0"
              min="0"
              @input="onNominalInput"
            />
          </div>
          <div v-if="nominalFormatted" class="nominal-preview">{{ nominalFormatted }}</div>
          <!-- Shortcut: isi sisa -->
          <button v-if="sisa > 0" class="sisa-shortcut" @click="fillSisa">
            Isi sisa ({{ formatRupiah(sisa) }})
          </button>
        </div>

        <!-- Keterangan -->
        <div class="sheet-field">
          <label class="sheet-label">Keterangan (opsional)</label>
          <input
            v-model="payForm.keterangan"
            class="sheet-input"
            placeholder="Catatan pembayaran…"
          />
        </div>

        <!-- Buttons -->
        <div class="sheet-actions">
          <button class="sheet-cancel" @click="paySheet = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--green"
            :disabled="!payForm.tipe || !nominalRaw || Number(nominalRaw) <= 0 || saving"
            @click="doAddPayment"
          >
            <q-spinner v-if="saving" size="16px" />
            <span v-else>Simpan</span>
          </button>
        </div>
      </div>
    </q-dialog>

    <!-- ═══════════════════════════════════════════════════════════════════════
         BOTTOM SHEET: TAMBAH ITEM
    ════════════════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="addItemOpen" position="bottom" :maximized="false">
      <div class="sheet-wrap item-form-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">Tambah Item</div>

        <!-- Nama / Produk -->
        <div class="field">
          <label class="field-label">Nama / Produk <span class="req">*</span></label>
          <div v-if="draftItem._manual" class="manual-wrap">
            <input v-model="draftItem.nama" class="field-input" placeholder="Ketik nama item…" style="flex:1;" />
            <button class="repick-btn" @click="openPickerForDraft">
              <q-icon name="list" size="16px" />
            </button>
          </div>
          <button v-else class="picker-btn" @click="openPickerForDraft">
            <span :class="draftItem.nama ? 'picker-val' : 'picker-placeholder'">
              {{ draftItem.nama || 'Pilih produk atau bahan…' }}
            </span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Satuan -->
        <div class="field">
          <label class="field-label">Satuan</label>
          <button class="picker-btn" @click="openSatuanForDraft">
            <span class="picker-val">{{ draftItem.satuan || 'pcs' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Dimensi P×L (satuan m²) -->
        <div v-if="isDimSatuan(draftItem.satuan)" class="dim-row">
          <div class="field" style="flex:1;">
            <label class="field-label">Panjang</label>
            <input v-model.number="draftItem.panjang" class="field-input" type="number" inputmode="decimal" placeholder="0" @input="recalcDimQty(draftItem)" />
          </div>
          <span class="dim-times">×</span>
          <div class="field" style="flex:1;">
            <label class="field-label">Lebar</label>
            <input v-model.number="draftItem.lebar" class="field-input" type="number" inputmode="decimal" placeholder="0" @input="recalcDimQty(draftItem)" />
          </div>
          <span class="dim-times">×</span>
          <div class="field" style="width:56px;">
            <label class="field-label">Jml</label>
            <input v-model.number="draftItem.jumlah" class="field-input" type="number" inputmode="numeric" min="1" placeholder="1" @input="recalcDimQty(draftItem)" />
          </div>
        </div>
        <div v-if="isDimSatuan(draftItem.satuan) && draftItem.qty > 0" class="dim-qty-preview">
          Total: {{ draftItem.qty }} {{ draftItem.satuan }}
        </div>

        <!-- Qty (non-dimensi) -->
        <div v-else class="field">
          <label class="field-label">Qty <span class="req">*</span></label>
          <input v-model.number="draftItem.qty" class="field-input" type="number" inputmode="decimal" min="0" placeholder="1" />
        </div>

        <!-- Harga satuan -->
        <div class="field">
          <label class="field-label">Harga Satuan (Rp) <span class="req">*</span></label>
          <div class="nominal-wrap">
            <span class="nominal-prefix">Rp</span>
            <input v-model.number="draftItem.harga_satuan" class="nominal-input" type="number" inputmode="numeric" min="0" placeholder="0" />
          </div>
          <div v-if="draftItem.qty && draftItem.harga_satuan" class="item-subtotal">
            Subtotal: {{ formatRupiah(draftItem.qty * draftItem.harga_satuan) }}
          </div>
        </div>

        <!-- Actions -->
        <div class="sheet-actions">
          <button class="sheet-cancel" @click="addItemOpen = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--blue"
            :disabled="!draftItemValid || saving"
            @click="confirmAddItem"
          >
            <q-spinner v-if="saving" size="16px" />
            <template v-else>
              <q-icon name="check" size="16px" style="margin-right:6px;" />
              Tambah ke Order
            </template>
          </button>
        </div>
      </div>
    </q-dialog>

    <!-- ═══════════════════════════════════════════════════════════════════════
         BOTTOM SHEET: ITEM PICKER
    ════════════════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="itemPickerOpen" position="bottom">
      <div class="sheet-wrap picker-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Item</div>

        <div class="picker-search-wrap">
          <q-icon name="search" size="18px" class="picker-search-icon" />
          <input v-model="pickerQuery" class="picker-search-input" placeholder="Cari produk atau bahan baku…" />
          <button v-if="pickerQuery" class="picker-search-clear" @click="pickerQuery = ''">
            <q-icon name="close" size="16px" />
          </button>
        </div>

        <div class="picker-list">
          <div class="picker-group-label">Manual</div>
          <button class="picker-item" @click="pickCustomItem">
            <div class="picker-item-icon" style="background:var(--surface2);">
              <q-icon name="edit" size="18px" style="color:var(--text3);" />
            </div>
            <div class="picker-item-info">
              <div class="picker-item-name">Ketik nama sendiri</div>
              <div class="picker-item-sub">Input manual bebas</div>
            </div>
          </button>

          <template v-if="filteredProducts.length">
            <div class="picker-group-label">Produk</div>
            <button
              v-for="p in filteredProducts"
              :key="'prod-' + p.id"
              class="picker-item"
              @click="pickProduct(p)"
            >
              <div class="picker-item-icon" style="background:var(--blue-dim);">
                <q-icon name="inventory_2" size="18px" style="color:var(--blue);" />
              </div>
              <div class="picker-item-info">
                <div class="picker-item-name">{{ p.nama }}</div>
                <div class="picker-item-sub">{{ p.satuan || 'pcs' }} · {{ formatRupiah(p.harga_jual || 0) }}</div>
              </div>
            </button>
          </template>

          <template v-if="filteredMaterials.length">
            <div class="picker-group-label">Bahan Baku</div>
            <button
              v-for="m in filteredMaterials"
              :key="'mat-' + m.id"
              class="picker-item"
              @click="pickMaterial(m)"
            >
              <div class="picker-item-icon" style="background:var(--orange-dim);">
                <q-icon name="category" size="18px" style="color:var(--orange);" />
              </div>
              <div class="picker-item-info">
                <div class="picker-item-name">{{ m.nama }}</div>
                <div class="picker-item-sub">{{ m.satuan || '—' }} · Harga manual</div>
              </div>
            </button>
          </template>

          <div
            v-if="pickerQuery && !filteredProducts.length && !filteredMaterials.length"
            class="picker-empty"
          >
            <q-icon name="search_off" size="24px" style="color:var(--text3);" />
            <span>Tidak ditemukan — pilih "Ketik nama sendiri"</span>
          </div>
        </div>
      </div>
    </q-dialog>

    <!-- ═══════════════════════════════════════════════════════════════════════
         BOTTOM SHEET: SATUAN PICKER
    ════════════════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="satuanPickerOpen" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Satuan</div>

        <template v-if="activeSatuanOpts">
          <div class="picker-group-label" style="margin-bottom:8px;">Satuan tersedia</div>
          <div class="satuan-mat-list">
            <button
              v-for="opt in activeSatuanOpts"
              :key="opt.satuan"
              :class="['satuan-mat-item', { active: activeItemSatuan === opt.satuan }]"
              @click="pickSatuan(opt.satuan, opt.harga)"
            >
              <span class="satuan-mat-name">{{ opt.satuan }}</span>
              <span class="satuan-mat-harga">{{ opt.harga > 0 ? formatRupiah(opt.harga) + ' / ' + opt.satuan : 'Manual' }}</span>
            </button>
          </div>
        </template>

        <template v-else>
          <div class="satuan-grid">
            <button
              v-for="s in SATUAN_LIST"
              :key="s"
              :class="['satuan-pill', { active: activeItemSatuan === s }]"
              @click="pickSatuan(s)"
            >{{ s }}</button>
          </div>
        </template>
      </div>
    </q-dialog>

  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { useApi } from 'src/composables/useApi';
import { getStatus, getType, formatRupiah } from 'src/composables/useOrderStatus';

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

const route  = useRoute();
const router = useRouter();
const $q     = useQuasar();
const { api } = useApi();

const orderId = route.params.id;

// ── Data state ────────────────────────────────────────────────────────────────
const order              = ref(null);
const items              = ref([]);
const payments           = ref([]);
const timeline           = ref([]);
const attachments        = ref([]);
const loading            = ref(true);
const loadingItems       = ref(true);
const loadingPayments    = ref(true);
const loadingTimeline    = ref(true);
const loadingAttachments = ref(true);
const error              = ref('');
const saving             = ref(false);
const savingAttach       = ref(false);
const attachEditMode     = ref(false);
const attachFileRef      = ref(null);

// ── Sheet state ───────────────────────────────────────────────────────────────
const statusSheet    = ref(false);
const paySheet       = ref(false);
const selectedStatus = ref('');
const statusCatatan  = ref('');
const nominalRaw     = ref('');
const payForm        = ref({ tipe: 'dp', keterangan: '' });

// ── Computed ──────────────────────────────────────────────────────────────────
const statusCfg = computed(() => getStatus(order.value?.status));
const typeCfg   = computed(() => getType(order.value?.order_type));

const subtotal   = computed(() => items.value.reduce((s, it) => s + (it.qty || 0) * (it.harga_satuan || 0), 0));
const grandTotal = computed(() => {
  const disc = order.value?.diskon || 0;
  return Math.round(subtotal.value * (1 - disc / 100));
});
const totalPaid = computed(() => payments.value.reduce((s, p) => s + (Number(p.nominal) || 0), 0));
const sisa      = computed(() => (order.value?.total_harga ?? grandTotal.value) - totalPaid.value);

const deadlineStyle = computed(() => {
  if (!order.value?.deadline) return {};
  const days = Math.ceil((new Date(order.value.deadline) - new Date()) / 864e5);
  if (days < 0) return { color: 'var(--err)', fontWeight: 600 };
  if (days <= 1) return { color: 'var(--warn)', fontWeight: 600 };
  return {};
});

const nominalFormatted = computed(() => {
  const n = Number(nominalRaw.value);
  if (!n) return '';
  return 'Rp ' + n.toLocaleString('id-ID');
});

// ── Status workflow ───────────────────────────────────────────────────────────
const WORKFLOW = {
  draft:                [{ status: 'confirmed',           desc: 'Order dikonfirmasi & siap diproses' }],
  confirmed:            [{ status: 'design_in_progress',  desc: 'Mulai proses desain' }],
  design_in_progress:   [{ status: 'design_review',       desc: 'Desain selesai, kirim ke customer' }],
  design_review:        [
    { status: 'design_approved',    desc: 'Customer sudah setuju desain' },
    { status: 'revision_requested', desc: 'Customer minta revisi' },
  ],
  revision_requested:   [{ status: 'design_in_progress',  desc: 'Mulai revisi desain' }],
  design_approved:      [{ status: 'ready_for_production', desc: 'File dikirim ke bagian produksi' }],
  ready_for_production: [{ status: 'in_production',        desc: 'Mulai proses produksi' }],
  in_production:        [{ status: 'production_done',      desc: 'Produksi selesai, siap dikirim' }],
  production_done:      [{ status: 'done',                 desc: 'Order selesai & diserahkan' }],
  done:                 [],
  cancelled:            [],
};

const nextStatuses = computed(() => {
  const current = order.value?.status;
  const options = WORKFLOW[current] || [];
  return options.map(o => ({ ...o, cfg: getStatus(o.status) }));
});

// ── Tipe pembayaran ───────────────────────────────────────────────────────────
const tipePembayaran = [
  { id: 'dp',        label: 'DP' },
  { id: 'cicilan',   label: 'Cicilan' },
  { id: 'pelunasan', label: 'Pelunasan' },
  { id: 'lunas',     label: 'Lunas' },
];

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function formatDeadlineFull(dateStr) {
  if (!dateStr) return '—';
  const d     = new Date(dateStr);
  const days  = Math.ceil((d - new Date()) / 864e5);
  const label = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  if (days < 0)   return `${label} (terlambat ${Math.abs(days)} hari)`;
  if (days === 0) return `${label} (hari ini!)`;
  if (days === 1) return `${label} (besok)`;
  return `${label} (${days} hari lagi)`;
}

function payTypeLabel(tipe) {
  const map = { dp: 'DP', lunas: 'Lunas', cicilan: 'Cicilan', pelunasan: 'Pelunasan' };
  return map[tipe] || (tipe ? tipe.charAt(0).toUpperCase() + tipe.slice(1) : 'Bayar');
}

function onNominalInput() { /* nominalRaw is v-model, just reactive */ }

function fillSisa() {
  nominalRaw.value = String(sisa.value > 0 ? sisa.value : 0);
}

function openPaySheet() {
  nominalRaw.value = '';
  payForm.value = { tipe: 'dp', keterangan: '' };
  paySheet.value = true;
}

// ── API actions ───────────────────────────────────────────────────────────────
async function doUpdateStatus() {
  if (!selectedStatus.value || saving.value) return;
  // Validasi: wajib foto sebelum production_done
  if (selectedStatus.value === 'production_done' && attachments.value.length === 0) {
    statusSheet.value = false;
    $q.notify({ type: 'negative', message: 'Upload minimal 1 foto dokumentasi produksi dulu', position: 'top', timeout: 3500 });
    attachEditMode.value = true;
    return;
  }
  saving.value = true;
  try {
    const updated = await api('PUT', `/orders/${orderId}`, {
      status: selectedStatus.value,
      catatan_timeline: statusCatatan.value.trim() || null,
    });
    order.value = updated;
    // Refresh timeline
    loadingTimeline.value = true;
    const tlData = await api('GET', `/orders/${orderId}/timeline`);
    timeline.value = Array.isArray(tlData) ? [...tlData].reverse() : [];
    loadingTimeline.value = false;

    statusSheet.value   = false;
    selectedStatus.value = '';
    statusCatatan.value  = '';

    $q.notify({ type: 'positive', message: 'Status berhasil diperbarui', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal update status', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

async function doAddPayment() {
  const nominal = Number(nominalRaw.value);
  if (!payForm.value.tipe || !nominal || nominal <= 0 || saving.value) return;
  saving.value = true;
  try {
    const newPay = await api('POST', `/orders/${orderId}/payments`, {
      nominal,
      tipe:       payForm.value.tipe,
      keterangan: payForm.value.keterangan.trim() || null,
      tanggal:    new Date().toISOString().slice(0, 10),
    });
    payments.value = [...payments.value, newPay].filter(Boolean);
    paySheet.value  = false;
    nominalRaw.value = '';

    $q.notify({ type: 'positive', message: 'Pembayaran berhasil dicatat', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal catat pembayaran', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

// ── Load ──────────────────────────────────────────────────────────────────────
async function load() {
  loading.value = true;
  error.value   = '';
  try {
    order.value = await api('GET', `/orders/${orderId}`);
  } catch (e) {
    error.value = e.message || 'Tidak dapat memuat order';
  } finally {
    loading.value = false;
  }
  loadSub();
}

async function loadSub() {
  loadingItems.value       = true;
  loadingPayments.value    = true;
  loadingTimeline.value    = true;
  loadingAttachments.value = true;

  const [itemsRes, paymentsRes, tlRes, attRes] = await Promise.allSettled([
    api('GET', `/orders/${orderId}/items`),
    api('GET', `/orders/${orderId}/payments`),
    api('GET', `/orders/${orderId}/timeline`),
    api('GET', `/orders/${orderId}/attachments`),
  ]);

  items.value       = itemsRes.status    === 'fulfilled' && Array.isArray(itemsRes.value)    ? itemsRes.value    : [];
  payments.value    = paymentsRes.status === 'fulfilled' && Array.isArray(paymentsRes.value) ? paymentsRes.value : [];
  const rawTl       = tlRes.status       === 'fulfilled' && Array.isArray(tlRes.value)       ? tlRes.value       : [];
  timeline.value    = [...rawTl].reverse();
  attachments.value = attRes.status      === 'fulfilled' && Array.isArray(attRes.value)      ? attRes.value      : [];

  loadingItems.value       = false;
  loadingPayments.value    = false;
  loadingTimeline.value    = false;
  loadingAttachments.value = false;
}

// ── Attachment actions ────────────────────────────────────────────────────────
async function onAttachFiles(e) {
  const files = [...(e.target.files || [])];
  if (!files.length) return;
  savingAttach.value = true;
  let successCount = 0;
  try {
    for (const file of files) {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${WORKER_URL}/orders/${orderId}/attachments`, {
        method: 'POST',
        credentials: 'include',
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Gagal upload ${file.name}`);
      }
      const att = await res.json();
      if (att) attachments.value.push(att);
      successCount++;
    }
    $q.notify({ type: 'positive', message: `${successCount} file berhasil diupload`, position: 'top', timeout: 2000 });
  } catch (err) {
    $q.notify({ type: 'negative', message: err.message || 'Gagal upload file', position: 'top', timeout: 3000 });
  } finally {
    savingAttach.value = false;
    if (attachFileRef.value) attachFileRef.value.value = '';
  }
}

async function doDeleteAttach(attId) {
  savingAttach.value = true;
  try {
    await api('DELETE', `/orders/${orderId}/attachments/${attId}`);
    attachments.value = attachments.value.filter(a => a.id !== attId);
    $q.notify({ type: 'positive', message: 'Lampiran dihapus', position: 'top', timeout: 1500 });
  } catch (err) {
    $q.notify({ type: 'negative', message: err.message || 'Gagal hapus lampiran', position: 'top', timeout: 3000 });
  } finally {
    savingAttach.value = false;
  }
}

// ── SATUAN_LIST ───────────────────────────────────────────────────────────────
const SATUAN_LIST = [
  'pcs', 'meter', 'm²', 'cm', 'lembar', 'lbr', 'set', 'unit',
  'kg', 'roll', 'buah', 'lot', 'eks', 'box', 'paket',
];

// ── Catalog (lazy loaded saat sheet buka pertama kali) ────────────────────────
const products       = ref([]);
const materials      = ref([]);
const catalogLoaded  = ref(false);
const loadingCatalog = ref(false);

async function ensureCatalog() {
  if (catalogLoaded.value || loadingCatalog.value) return;
  loadingCatalog.value = true;
  const [prodsRes, matsRes] = await Promise.allSettled([
    api('GET', '/products'),
    api('GET', '/materials'),
  ]);
  products.value  = prodsRes.status === 'fulfilled' && Array.isArray(prodsRes.value)  ? prodsRes.value  : [];
  materials.value = matsRes.status  === 'fulfilled' && Array.isArray(matsRes.value)   ? matsRes.value   : [];
  catalogLoaded.value  = true;
  loadingCatalog.value = false;
}

// ── Add item sheet state ──────────────────────────────────────────────────────
const addItemOpen     = ref(false);
const activePickerIdx = ref(null);  // null | '__draft__'
const satuanPickerIdx = ref(null);  // null | '__draft__'
const pickerQuery     = ref('');

const itemPickerOpen = computed({
  get: () => activePickerIdx.value !== null,
  set: (v) => { if (!v) { activePickerIdx.value = null; pickerQuery.value = ''; } },
});

const satuanPickerOpen = computed({
  get: () => satuanPickerIdx.value !== null,
  set: (v) => { if (!v) satuanPickerIdx.value = null; },
});

function freshDraft() {
  return { nama: '', qty: 1, satuan: 'pcs', harga_satuan: 0, _manual: false, _matRef: null, _satuanOpts: null, panjang: null, lebar: null, jumlah: 1 };
}

const draftItem = ref(freshDraft());

const draftItemValid = computed(() =>
  draftItem.value.nama.trim() && draftItem.value.qty > 0 && draftItem.value.harga_satuan >= 0
);

const activeItemSatuan = computed(() =>
  satuanPickerIdx.value === '__draft__' ? (draftItem.value.satuan || '') : ''
);

const activeSatuanOpts = computed(() =>
  satuanPickerIdx.value === '__draft__' ? (draftItem.value._satuanOpts || null) : null
);

const filteredProducts = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase();
  if (!q) return products.value.slice(0, 20);
  return products.value.filter(p => (p.nama || '').toLowerCase().includes(q)).slice(0, 15);
});

const filteredMaterials = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase();
  if (!q) return materials.value.slice(0, 20);
  return materials.value.filter(m => (m.nama || '').toLowerCase().includes(q)).slice(0, 15);
});

async function openAddItem() {
  draftItem.value = freshDraft();
  addItemOpen.value = true;
  await ensureCatalog();
}

function openPickerForDraft() {
  activePickerIdx.value = '__draft__';
  pickerQuery.value = '';
}

function openSatuanForDraft() {
  satuanPickerIdx.value = '__draft__';
}

function isDimSatuan(satuan) {
  return typeof satuan === 'string' && satuan.endsWith('²');
}

function recalcDimQty(item) {
  if (isDimSatuan(item.satuan) && item.panjang > 0 && item.lebar > 0) {
    item.qty = parseFloat((item.panjang * item.lebar * (item.jumlah || 1)).toFixed(4));
  }
}

function getMatHargaBySatuan(m, satuan) {
  if (!m) return 0;
  const baseHarga = Number(m.harga_jual) || Number(m.hj) || 0;
  if (satuan === m.unit_1 && (m.harga_jual_1 || m.hj1)) return Number(m.harga_jual_1 || m.hj1);
  if (satuan === m.unit_2 && (m.harga_jual_2 || m.hj2)) return Number(m.harga_jual_2 || m.hj2);
  if (satuan === m.unit_1 && m.vol_1) return parseFloat((baseHarga / Number(m.vol_1)).toFixed(2));
  if (satuan === m.unit_2 && m.vol_2) return parseFloat((baseHarga / Number(m.vol_2)).toFixed(2));
  return baseHarga;
}

function buildMatSatuanOpts(m) {
  if (!m) return null;
  const opts = [{ satuan: m.satuan || m.unit || 'pcs', harga: Number(m.harga_jual) || Number(m.hj) || 0 }];
  if (m.unit_1) opts.push({ satuan: m.unit_1, harga: getMatHargaBySatuan(m, m.unit_1) });
  if (m.unit_2) opts.push({ satuan: m.unit_2, harga: getMatHargaBySatuan(m, m.unit_2) });
  return opts;
}

function pickProduct(p) {
  draftItem.value.nama         = p.nama;
  draftItem.value.satuan       = p.satuan || 'pcs';
  draftItem.value.harga_satuan = Number(p.harga_jual) || 0;
  draftItem.value._manual      = false;
  draftItem.value._matRef      = null;
  draftItem.value._satuanOpts  = null;
  activePickerIdx.value = null;
  pickerQuery.value     = '';
}

function pickMaterial(m) {
  const satuanOpts = buildMatSatuanOpts(m);
  const baseSatuan = m.satuan || m.unit || 'pcs';
  draftItem.value.nama         = m.nama;
  draftItem.value.satuan       = baseSatuan;
  draftItem.value.harga_satuan = Number(m.harga_jual) || Number(m.hj) || 0;
  draftItem.value._manual      = false;
  draftItem.value._matRef      = m;
  draftItem.value._satuanOpts  = satuanOpts;
  draftItem.value.panjang      = null;
  draftItem.value.lebar        = null;
  draftItem.value.jumlah       = 1;
  activePickerIdx.value = null;
  pickerQuery.value     = '';
}

function pickCustomItem() {
  draftItem.value._manual     = true;
  draftItem.value.nama        = '';
  draftItem.value._matRef     = null;
  draftItem.value._satuanOpts = null;
  activePickerIdx.value = null;
  pickerQuery.value     = '';
}

function pickSatuan(s, harga) {
  draftItem.value.satuan = s;
  if (harga != null && harga >= 0) draftItem.value.harga_satuan = harga;
  else if (draftItem.value._matRef) draftItem.value.harga_satuan = getMatHargaBySatuan(draftItem.value._matRef, s);
  draftItem.value.panjang = null;
  draftItem.value.lebar   = null;
  draftItem.value.jumlah  = 1;
  if (!isDimSatuan(s)) draftItem.value.qty = 1;
  satuanPickerIdx.value = null;
}

async function confirmAddItem() {
  if (!draftItemValid.value || saving.value) return;
  saving.value = true;
  try {
    const payload = {
      nama:         draftItem.value.nama.trim(),
      qty:          Number(draftItem.value.qty),
      satuan:       draftItem.value.satuan || 'pcs',
      harga_satuan: Number(draftItem.value.harga_satuan),
    };
    if (isDimSatuan(draftItem.value.satuan)) {
      if (draftItem.value.panjang) payload.panjang = Number(draftItem.value.panjang);
      if (draftItem.value.lebar)   payload.lebar   = Number(draftItem.value.lebar);
      if (draftItem.value.jumlah)  payload.jumlah  = Number(draftItem.value.jumlah);
    }
    const newItem = await api('POST', `/orders/${orderId}/items`, payload);
    if (newItem) items.value = [...items.value, newItem];
    addItemOpen.value = false;
    $q.notify({ type: 'positive', message: 'Item berhasil ditambahkan', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal tambah item', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<style lang="scss" scoped>
.detail-page {
  min-height: 100vh;
  background: var(--bg);
}

// ── Header ────────────────────────────────────────────────────────────────────
.detail-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: calc(var(--safe-top) + 14px) 16px 14px;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 20;
}

.back-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  background: var(--surface);
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s;
  &:active { background: var(--surface2); }
}

.detail-header-center { flex: 1; text-align: center; }
.detail-title { font-size: 14px; font-weight: 700; color: var(--text); }
.detail-sub   { font-size: 11px; color: var(--text3); }

// ── Status strip ──────────────────────────────────────────────────────────────
.status-strip {
  margin: 14px 16px 0;
  border-radius: var(--r2);
  padding: 14px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.status-icon-wrap {
  width: 44px;
  height: 44px;
  border-radius: var(--r);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.status-label  { font-size: 15px; font-weight: 700; }
.status-meta   { font-size: 11px; color: var(--text3); margin-top: 2px; }
.type-chip {
  font-size: 10px; font-weight: 700;
  background: var(--surface); color: var(--text2);
  border-radius: 6px; padding: 3px 8px; flex-shrink: 0;
}

// ── Prod foto banner ──────────────────────────────────────────────────────────
.prod-foto-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 16px 0;
  padding: 12px 14px;
  background: rgba(249, 115, 22, 0.08);
  border: 1.5px solid rgba(249, 115, 22, 0.35);
  border-radius: 10px;
  cursor: pointer;
  active-opacity: 0.7;
}

// ── Section block ─────────────────────────────────────────────────────────────
.section-block {
  margin: 14px 16px 0;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  overflow: hidden;
}

.section-title {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--border);
}

// ── Info grid ─────────────────────────────────────────────────────────────────
.info-grid { padding: 4px 0; }

.info-row {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 9px 16px;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}
.info-key { font-size: 12px; color: var(--text3); width: 80px; flex-shrink: 0; }
.info-val {
  font-size: 12px; color: var(--text); font-weight: 500; flex: 1; word-break: break-word;
  &.link { color: var(--blue); text-decoration: none; }
  &.mono { font-family: monospace; letter-spacing: 0.3px; }
}

// ── Items ─────────────────────────────────────────────────────────────────────
.items-list { padding: 4px 0; }

.item-row {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}
.item-name   { font-size: 13px; font-weight: 600; color: var(--text); margin-bottom: 4px; }
.item-detail { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text3); flex-wrap: wrap; }
.item-qty    { color: var(--text2); font-weight: 500; }
.item-price  { color: var(--text2); }
.item-total  { color: var(--text); font-weight: 700; font-size: 12px; }
.item-note   { font-size: 11px; color: var(--text3); margin-top: 4px; font-style: italic; }

.total-box { border-top: 1px solid var(--border2); padding: 8px 16px 12px; }
.total-row {
  display: flex; justify-content: space-between;
  font-size: 12px; color: var(--text2); padding: 4px 0;
  &.discount { color: var(--err); }
  &.grand    { font-size: 14px; font-weight: 800; color: var(--text); padding-top: 8px; border-top: 1px solid var(--border); margin-top: 4px; }
}

// ── Payments ──────────────────────────────────────────────────────────────────
.payments-list { padding: 4px 0; }

.pay-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}
.pay-left { display: flex; flex-direction: column; gap: 3px; }
.pay-type-badge {
  font-size: 11px; font-weight: 700; color: var(--green);
  background: var(--green-dim); border-radius: 4px; padding: 1px 6px; width: fit-content;
}
.pay-date    { font-size: 11px; color: var(--text3); }
.pay-nominal { font-size: 13px; font-weight: 700; color: var(--text); }

.sisa-row {
  display: flex; justify-content: space-between;
  padding: 8px 16px; border-top: 1px solid var(--border);
}
.sisa-label  { font-size: 12px; color: var(--text3); }
.sisa-paid   { font-size: 12px; font-weight: 700; color: var(--green); }
.sisa-unpaid { font-size: 12px; font-weight: 700; color: var(--warn); }

.lunas-badge {
  display: flex; align-items: center; justify-content: center;
  gap: 6px; padding: 10px;
  color: var(--green); font-size: 12px; font-weight: 700;
  border-top: 1px solid var(--border);
}

// ── Timeline ──────────────────────────────────────────────────────────────────
.timeline-list { padding: 12px 16px; }

.tl-item { display: flex; gap: 12px; padding-bottom: 16px; &:last-child { padding-bottom: 0; } }
.tl-dot-col { display: flex; flex-direction: column; align-items: center; width: 12px; flex-shrink: 0; padding-top: 3px; }
.tl-dot  { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.tl-line { flex: 1; width: 2px; background: var(--border2); margin-top: 6px; min-height: 16px; }
.tl-body { flex: 1; min-width: 0; }
.tl-action { font-size: 13px; font-weight: 600; color: var(--text); }
.tl-meta   { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text3); margin-top: 2px; }
.tl-note   { font-size: 11px; color: var(--text2); margin-top: 4px; font-style: italic; background: var(--surface); border-radius: var(--r-sm); padding: 5px 8px; }

// ── Attachments ───────────────────────────────────────────────────────────────
.section-title-row {
  display: flex;
  align-items: center;
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--border);
  gap: 8px;
}

.edit-toggle {
  margin-left: auto;
  width: 28px; height: 28px;
  background: var(--surface);
  border: 1px solid var(--border2);
  border-radius: var(--r-sm);
  color: var(--text3);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0;
  &:disabled { opacity: 0.5; }
  &:active:not(:disabled) { background: var(--surface2); }
}

.att-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}

.att-icon { color: var(--text3); flex-shrink: 0; }

.att-name {
  flex: 1;
  font-size: 13px; font-weight: 500; color: var(--blue);
  text-decoration: none;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

.att-delete {
  width: 30px; height: 30px; flex-shrink: 0;
  background: transparent;
  border: none; border-radius: var(--r-sm);
  color: var(--err);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
  &:disabled { opacity: 0.5; }
  &:active:not(:disabled) { background: var(--acc-dim); }
}

.att-upload-row {
  padding: 10px 16px;
}

.att-upload-btn {
  display: flex; align-items: center; justify-content: center; gap: 7px;
  width: 100%;
  background: var(--acc-dim);
  border: 1px solid var(--acc);
  color: var(--acc);
  border-radius: var(--r);
  font-family: var(--font);
  font-size: 13px; font-weight: 700;
  padding: 11px;
  cursor: pointer;
  &:disabled { opacity: 0.5; cursor: default; }
  &:active:not(:disabled) { opacity: 0.8; }
}

// ── Add item button ───────────────────────────────────────────────────────────
.add-item-btn {
  margin-left: auto;
  display: flex; align-items: center; gap: 5px;
  background: var(--acc-dim);
  border: 1px solid var(--acc);
  color: var(--acc);
  border-radius: var(--r-sm);
  font-family: var(--font);
  font-size: 12px; font-weight: 700;
  padding: 5px 11px;
  cursor: pointer;
  text-transform: none;
  &:disabled { opacity: 0.5; }
  &:active:not(:disabled) { opacity: 0.75; }
}

// ── Item form fields ──────────────────────────────────────────────────────────
.field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }

.field-label {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px;
}

.req { color: var(--acc); }

.field-input {
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 11px 13px;
  font-family: var(--font);
  font-size: 14px; color: var(--text);
  outline: none; width: 100%;
  &:focus { border-color: var(--acc); }
  &::placeholder { color: var(--text3); }
}

.item-form-sheet {
  max-height: 92vh;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.item-subtotal {
  font-size: 11px; color: var(--green); font-weight: 600;
  text-align: right; margin-top: 4px;
}

.dim-row { display: flex; align-items: flex-end; gap: 6px; }
.dim-times { font-size: 16px; font-weight: 700; color: var(--text3); padding-bottom: 11px; flex-shrink: 0; }
.dim-qty-preview { font-size: 12px; color: var(--green); font-weight: 600; text-align: right; margin-bottom: 12px; }

// ── Picker button ─────────────────────────────────────────────────────────────
.picker-btn {
  display: flex; align-items: center; justify-content: space-between;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 10px 12px;
  font-family: var(--font);
  width: 100%; cursor: pointer; min-height: 44px; gap: 6px;
  &:active { border-color: var(--acc); }
}

.picker-val         { font-size: 14px; color: var(--text); text-align: left; flex: 1; }
.picker-placeholder { font-size: 14px; color: var(--text3); text-align: left; flex: 1; }
.picker-chevron     { color: var(--text3); flex-shrink: 0; }

.manual-wrap { display: flex; gap: 6px; align-items: center; }
.repick-btn {
  width: 44px; height: 44px; flex-shrink: 0;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); color: var(--text3);
  display: flex; align-items: center; justify-content: center; cursor: pointer;
  &:active { border-color: var(--acc); color: var(--acc); }
}

// ── Picker sheet ──────────────────────────────────────────────────────────────
.picker-sheet { padding-bottom: calc(16px + var(--safe-bottom)); }

.picker-search-wrap {
  display: flex; align-items: center; gap: 8px;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 8px 12px; margin-bottom: 12px;
  &:focus-within { border-color: var(--acc); }
}
.picker-search-icon  { color: var(--text3); flex-shrink: 0; }
.picker-search-clear { background: none; border: none; color: var(--text3); cursor: pointer; padding: 0; display: flex; }
.picker-search-input {
  flex: 1; background: transparent; border: none; outline: none;
  font-family: var(--font); font-size: 14px; color: var(--text);
  &::placeholder { color: var(--text3); }
}

.picker-list { max-height: 48vh; overflow-y: auto; -webkit-overflow-scrolling: touch; }

.picker-group-label {
  font-size: 10px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  padding: 10px 2px 4px;
}

.picker-item {
  display: flex; align-items: center; gap: 12px;
  width: 100%; padding: 10px 2px;
  background: transparent; border: none;
  border-bottom: 1px solid var(--border);
  cursor: pointer; text-align: left; font-family: var(--font);
  &:last-child { border-bottom: none; }
  &:active { background: var(--surface); border-radius: var(--r-sm); }
}

.picker-item-icon {
  width: 38px; height: 38px; border-radius: var(--r-sm);
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.picker-item-info { flex: 1; min-width: 0; }
.picker-item-name { font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.picker-item-sub  { font-size: 11px; color: var(--text3); margin-top: 2px; }

.picker-empty {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  text-align: center; font-size: 12px; color: var(--text3); padding: 24px 0;
}

// ── Satuan picker ─────────────────────────────────────────────────────────────
.satuan-grid { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; }

.satuan-pill {
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: 99px; font-family: var(--font);
  font-size: 13px; font-weight: 600; color: var(--text2);
  padding: 8px 18px; cursor: pointer; transition: all 0.15s;
  &.active { background: var(--acc-dim); border-color: var(--acc); color: var(--acc); }
  &:active { transform: scale(0.95); }
}

.satuan-mat-list { display: flex; flex-direction: column; gap: 8px; padding-bottom: 8px; }

.satuan-mat-item {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 14px;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); font-family: var(--font);
  cursor: pointer; text-align: left; transition: all 0.15s;
  &.active { background: var(--acc-dim); border-color: var(--acc); }
  &:active { opacity: 0.75; }
}
.satuan-mat-name {
  font-size: 14px; font-weight: 700; color: var(--text);
  .satuan-mat-item.active & { color: var(--acc); }
}
.satuan-mat-harga {
  font-size: 12px; color: var(--text3);
  .satuan-mat-item.active & { color: var(--acc); }
}

// ── Misc ──────────────────────────────────────────────────────────────────────
.mini-empty {
  display: flex; align-items: center; justify-content: center;
  gap: 8px; padding: 24px;
  font-size: 12px; color: var(--text3);
}

.skeleton-list { display: flex; flex-direction: column; }
.skeleton-hero { height: 80px; background: var(--card); margin: 14px 16px 0; border-radius: var(--r2); }

.retry-btn {
  margin-top: 10px;
  background: var(--acc-dim); border: 1px solid var(--acc); color: var(--acc);
  border-radius: var(--r-sm); font-family: var(--font); font-size: 13px; font-weight: 600;
  padding: 8px 20px; cursor: pointer;
  &:active { opacity: 0.7; }
}

// ── Action bar ────────────────────────────────────────────────────────────────
.action-bar {
  position: fixed;
  bottom: calc(58px + var(--safe-bottom));
  left: 0; right: 0;
  display: flex;
  gap: 10px;
  padding: 10px 16px;
  background: linear-gradient(to top, var(--bg2) 60%, transparent);
  z-index: 15;
}

.action-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border: none;
  border-radius: var(--r);
  font-family: var(--font);
  font-size: 13px;
  font-weight: 700;
  padding: 13px;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.1s;
  &:active { transform: scale(0.97); opacity: 0.85; }
  &:disabled { opacity: 0.5; cursor: default; transform: none; }

  &--pay {
    background: var(--green-dim);
    color: var(--green);
    border: 1px solid var(--green);
  }
  &--status {
    background: var(--acc);
    color: #fff;
  }
}

// ── Bottom sheet ──────────────────────────────────────────────────────────────
.sheet-wrap {
  background: var(--bg2);
  border-radius: var(--r2) var(--r2) 0 0;
  padding: 12px 20px calc(24px + var(--safe-bottom));
  width: 100%;
}

.sheet-handle {
  width: 40px; height: 4px;
  background: var(--border2);
  border-radius: 99px;
  margin: 0 auto 20px;
}

.sheet-title {
  font-size: 16px; font-weight: 800; color: var(--text);
  margin-bottom: 6px;
}

.sheet-current {
  font-size: 12px; color: var(--text3);
  margin-bottom: 16px;
}

// Status options
.sheet-options { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }

.status-option {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--card);
  border: 1.5px solid var(--border);
  border-radius: var(--r2);
  padding: 12px 14px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
  text-align: left;
  width: 100%;

  &.selected {
    border-color: var(--acc);
    background: var(--acc-dim);
  }
  &:active { transform: scale(0.98); }
}

.status-option-icon {
  width: 40px; height: 40px;
  border-radius: var(--r);
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
}

.status-option-info { flex: 1; }
.status-option-label { font-size: 13px; font-weight: 700; color: var(--text); }
.status-option-desc  { font-size: 11px; color: var(--text3); margin-top: 2px; }
.status-option-check { width: 24px; flex-shrink: 0; }

// Sisa info (payment sheet)
.sheet-sisa-info {
  background: var(--surface);
  border-radius: var(--r);
  padding: 10px 14px;
  margin-bottom: 16px;
}

.sheet-sisa-row {
  display: flex; justify-content: space-between;
  font-size: 12px; color: var(--text3); padding: 3px 0;
  &--bold { font-weight: 700; color: var(--text); border-top: 1px solid var(--border); margin-top: 4px; padding-top: 7px; }
}

// Tipe pembayaran pills
.tipe-pills {
  display: flex; gap: 8px; flex-wrap: wrap;
}

.tipe-pill {
  font-family: var(--font);
  font-size: 12px; font-weight: 600;
  background: var(--card);
  border: 1.5px solid var(--border);
  border-radius: 99px;
  padding: 6px 16px;
  color: var(--text2);
  cursor: pointer;
  transition: all 0.15s;

  &.active {
    background: var(--green-dim);
    border-color: var(--green);
    color: var(--green);
  }
  &:active { transform: scale(0.95); }
}

// Nominal input
.nominal-wrap {
  display: flex;
  align-items: center;
  background: var(--card);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 0 14px;
  gap: 8px;
  margin-top: 8px;

  &:focus-within { border-color: var(--acc); }
}

.nominal-prefix {
  font-size: 14px; font-weight: 700; color: var(--text3); flex-shrink: 0;
}

.nominal-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  font-family: var(--font);
  font-size: 20px;
  font-weight: 800;
  color: var(--text);
  padding: 14px 0;
  width: 100%;
  /* Remove number spinners */
  &::-webkit-outer-spin-button,
  &::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
  -moz-appearance: textfield;
}

.nominal-preview {
  font-size: 12px; color: var(--text3);
  margin-top: 4px; text-align: right;
}

.sisa-shortcut {
  margin-top: 8px;
  width: 100%;
  background: var(--warn-dim);
  border: 1px solid var(--warn);
  color: var(--warn);
  border-radius: var(--r-sm);
  font-family: var(--font);
  font-size: 12px; font-weight: 600;
  padding: 8px;
  cursor: pointer;
  &:active { opacity: 0.75; }
}

// Common sheet fields
.sheet-field { margin-bottom: 16px; }

.sheet-label {
  display: block;
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  margin-bottom: 8px;
}

.sheet-input {
  width: 100%;
  background: var(--card);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 12px 14px;
  font-family: var(--font);
  font-size: 13px; color: var(--text);
  outline: none;
  &:focus { border-color: var(--acc); }
  &::placeholder { color: var(--text3); }
}

.sheet-textarea {
  width: 100%;
  background: var(--card);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 12px 14px;
  font-family: var(--font);
  font-size: 13px; color: var(--text);
  outline: none;
  resize: none;
  &:focus { border-color: var(--acc); }
  &::placeholder { color: var(--text3); }
}

// Sheet action row
.sheet-actions {
  display: flex; gap: 10px; margin-top: 8px;
}

.sheet-cancel {
  flex: 1;
  background: var(--surface);
  border: 1px solid var(--border2);
  color: var(--text2);
  border-radius: var(--r);
  font-family: var(--font);
  font-size: 14px; font-weight: 600;
  padding: 14px;
  cursor: pointer;
  &:active { opacity: 0.7; }
}

.sheet-confirm {
  flex: 2;
  border: none;
  border-radius: var(--r);
  font-family: var(--font);
  font-size: 14px; font-weight: 700;
  padding: 14px;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: opacity 0.15s;
  &:disabled { opacity: 0.45; cursor: default; }
  &:active:not(:disabled) { opacity: 0.82; }

  &--blue  { background: var(--blue);  color: #fff; }
  &--green { background: var(--green); color: #fff; }
}
</style>
