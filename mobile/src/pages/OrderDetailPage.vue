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
        <div class="section-title">Item Order</div>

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
    $q.notify({ type: 'negative', message: '📷 Upload minimal 1 foto dokumentasi produksi dulu!', position: 'top', timeout: 3500 });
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
