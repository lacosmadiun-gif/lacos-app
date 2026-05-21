<template>
  <q-page class="baru-page">

    <!-- Header -->
    <div class="detail-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="detail-header-center">
        <div class="detail-title">Order Baru</div>
        <div class="detail-sub">Isi detail order</div>
      </div>
      <div style="width:36px;" />
    </div>

    <div class="form-body">

      <!-- ① Pelanggan -->
      <div class="form-section">
        <div class="form-section-title">Pelanggan</div>

        <div class="field">
          <label class="field-label">Nama Pelanggan <span class="req">*</span></label>
          <div class="autocomplete-wrap">
            <input
              v-model="form.customer_nama"
              class="field-input"
              placeholder="Ketik nama pelanggan…"
              autocomplete="off"
              @input="onCustInput"
              @focus="showSuggestions = true"
              @blur="hideSuggestions"
            />
            <div v-if="showSuggestions && custSuggestions.length" class="suggestions">
              <div
                v-for="c in custSuggestions"
                :key="c.id"
                class="suggestion-item"
                @mousedown.prevent="pickCustomer(c)"
              >
                <div class="sug-name">{{ c.nama }}</div>
                <div v-if="c.telp" class="sug-telp">{{ c.telp }}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="field">
          <label class="field-label">No. Telepon</label>
          <input
            v-model="form.customer_telp"
            class="field-input"
            placeholder="08xx…"
            type="tel"
            inputmode="numeric"
          />
        </div>
      </div>

      <!-- ② Tipe & Deadline -->
      <div class="form-section">
        <div class="form-section-title">Detail Order</div>

        <div class="field">
          <label class="field-label">Tipe Order <span class="req">*</span></label>
          <div class="type-pills">
            <button
              v-for="t in ORDER_TYPES"
              :key="t.id"
              :class="['type-pill', { active: form.order_type === t.id }]"
              @click="form.order_type = t.id"
            >
              <span class="type-short">{{ t.short }}</span>
              <span class="type-full">{{ t.label }}</span>
              <span class="type-desc">{{ t.desc }}</span>
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field-label">Deadline</label>
          <input
            v-model="form.deadline"
            class="field-input"
            type="date"
            :min="todayStr"
          />
        </div>

        <div class="field">
          <label class="field-label">Catatan</label>
          <textarea
            v-model="form.catatan"
            class="field-textarea"
            placeholder="Catatan tambahan (opsional)…"
            rows="2"
          />
        </div>
      </div>

      <!-- ③ Item Pesanan -->
      <div class="form-section">
        <div class="form-section-header">
          <div class="form-section-title" style="margin-bottom:0;">Item Pesanan</div>
          <button class="add-item-btn" @click="openItemForm(null)">
            <q-icon name="add" size="16px" />
            Tambah Item
          </button>
        </div>

        <div v-if="items.length === 0" class="items-empty">
          Belum ada item — tap tombol di atas
        </div>

        <div v-else class="items-list">
          <div v-for="(item, idx) in items" :key="idx" class="item-summary-row" @click="openItemForm(idx)">
            <div class="item-summary-info">
              <div class="item-summary-name">{{ item.nama }}</div>
              <div class="item-summary-meta">
                <span v-if="isDimSatuan(item.satuan) && item.panjang && item.lebar">
                  {{ item.panjang }}×{{ item.lebar }}{{ item.jumlah > 1 ? '×'+item.jumlah : '' }} = {{ item.qty }} {{ item.satuan }}
                </span>
                <span v-else>{{ item.qty }} {{ item.satuan }}</span>
                · {{ formatRupiah(item.harga_satuan) }}
              </div>
            </div>
            <div class="item-summary-right">
              <div class="item-summary-total">{{ formatRupiah(item.qty * item.harga_satuan) }}</div>
              <button class="item-delete" @click.stop="removeItem(idx)">
                <q-icon name="close" size="14px" />
              </button>
            </div>
          </div>
        </div>

        <div v-if="items.length" class="total-preview">
          <div class="total-preview-row">
            <span>Total Estimasi</span>
            <span class="total-preview-val">{{ formatRupiah(totalEstimasi) }}</span>
          </div>
        </div>
      </div>

      <!-- ④ Lampiran -->
      <div class="form-section">
        <div class="form-section-header">
          <div class="form-section-title" style="margin-bottom:0;">Lampiran</div>
          <button class="add-item-btn" @click="triggerFileInput" :disabled="saving">
            <q-icon name="attach_file" size="16px" />
            Tambah File
          </button>
        </div>

        <!-- Hidden file input -->
        <input
          ref="fileInputRef"
          type="file"
          multiple
          style="display:none;"
          @change="onFilesSelected"
        />

        <div v-if="pendingFiles.length === 0" class="items-empty">
          Belum ada lampiran
        </div>
        <div v-else class="attach-list">
          <div v-for="(f, i) in pendingFiles" :key="i" class="attach-row">
            <q-icon name="insert_drive_file" size="16px" class="attach-file-icon" />
            <span class="attach-filename">{{ f.name }}</span>
            <button class="attach-remove" @click="pendingFiles.splice(i, 1)">
              <q-icon name="close" size="14px" />
            </button>
          </div>
        </div>
      </div>

    </div>

    <!-- Fixed bottom submit -->
    <div class="submit-bar">
      <div class="submit-summary">
        <div class="submit-label">
          {{ items.length }} item{{ pendingFiles.length ? ` · ${pendingFiles.length} file` : '' }}
        </div>
        <div class="submit-total">{{ formatRupiah(totalEstimasi) }}</div>
      </div>
      <button
        class="submit-btn"
        :disabled="!canSubmit || saving"
        @click="doSubmit"
      >
        <q-spinner v-if="saving" size="18px" color="white" />
        <template v-else>
          <q-icon name="check" size="18px" />
          Buat Order
        </template>
      </button>
    </div>

    <!-- ══════════════════════════════════════════════════════════════
         BOTTOM SHEET: ITEM PICKER
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="itemPickerOpen" position="bottom">
      <div class="sheet-wrap picker-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Item</div>

        <!-- Search -->
        <div class="picker-search-wrap">
          <q-icon name="search" size="18px" class="picker-search-icon" />
          <input
            v-model="pickerQuery"
            class="picker-search-input"
            placeholder="Cari produk atau bahan baku…"
          />
          <button v-if="pickerQuery" class="picker-search-clear" @click="pickerQuery = ''">
            <q-icon name="close" size="16px" />
          </button>
        </div>

        <!-- Results list -->
        <div class="picker-list">

          <!-- Ketik Manual — always first -->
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

          <!-- Produk -->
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

          <!-- Bahan Baku -->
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

          <!-- No results -->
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

    <!-- ══════════════════════════════════════════════════════════════
         BOTTOM SHEET: SATUAN PICKER
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="satuanPickerOpen" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Satuan</div>

        <!-- Material satuan options (konversi-aware) -->
        <template v-if="activeSatuanOpts">
          <div class="picker-group-label" style="margin-bottom:8px">Satuan tersedia</div>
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

        <!-- Generic satuan list -->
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

    <!-- ══════════════════════════════════════════════════════════════
         BOTTOM SHEET: ITEM FORM
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="itemFormOpen" position="bottom" :maximized="false">
      <div class="sheet-wrap item-form-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">{{ editItemIdx === null ? 'Tambah Item' : 'Edit Item' }}</div>

        <!-- Pilih nama -->
        <div class="field" style="margin-bottom:12px">
          <label class="field-label">Nama / Produk <span class="req">*</span></label>
          <div v-if="draftItem._manual" class="manual-wrap">
            <input v-model="draftItem.nama" class="field-input" placeholder="Ketik nama item…" style="flex:1;" />
            <button class="repick-btn" @click="openPickerForDraft"><q-icon name="list" size="16px" /></button>
          </div>
          <button v-else class="picker-btn" @click="openPickerForDraft">
            <span :class="draftItem.nama ? 'picker-val' : 'picker-placeholder'">{{ draftItem.nama || 'Pilih produk atau bahan…' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Satuan -->
        <div class="field" style="margin-bottom:12px">
          <label class="field-label">Satuan</label>
          <button class="picker-btn" @click="openSatuanForDraft">
            <span class="picker-val">{{ draftItem.satuan || 'pcs' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Dimensi P×L -->
        <div v-if="isDimSatuan(draftItem.satuan)" class="dim-row" style="margin-bottom:12px">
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

        <!-- Qty (non-dimensi) -->
        <div v-else class="field" style="margin-bottom:12px">
          <label class="field-label">Qty <span class="req">*</span></label>
          <input v-model.number="draftItem.qty" class="field-input" type="number" inputmode="decimal" min="0" placeholder="1" />
        </div>

        <!-- Qty preview untuk dimensi -->
        <div v-if="isDimSatuan(draftItem.satuan) && draftItem.qty > 0" style="font-size:12px;color:var(--green);font-weight:600;margin-bottom:12px;text-align:right">
          Total: {{ draftItem.qty }} {{ draftItem.satuan }}
        </div>

        <!-- Harga -->
        <div class="field" style="margin-bottom:16px">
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
          <button class="sheet-cancel" @click="itemFormOpen = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--blue"
            :disabled="!draftItemValid"
            @click="confirmDraftItem"
          >
            <q-icon name="check" size="16px" style="margin-right:6px" />
            {{ editItemIdx === null ? 'Tambah ke Order' : 'Simpan Perubahan' }}
          </button>
        </div>
      </div>
    </q-dialog>

  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { useApi } from 'src/composables/useApi';
import { formatRupiah } from 'src/composables/useOrderStatus';
import { useCountStore } from 'src/stores/counts';

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

const router     = useRouter();
const $q         = useQuasar();
const { api }    = useApi();
const countStore = useCountStore();

// ── Form state ────────────────────────────────────────────────────────────────
const form = ref({
  customer_nama: '',
  customer_telp: '',
  order_type:    '',
  deadline:      new Date().toISOString().slice(0, 10),
  catatan:       '',
});

const items = ref([]);
const saving = ref(false);

// ── Customer autocomplete ─────────────────────────────────────────────────────
const customers       = ref([]);
const showSuggestions = ref(false);

const custSuggestions = computed(() => {
  const q = form.value.customer_nama.trim().toLowerCase();
  if (!q || q.length < 2) return [];
  return customers.value
    .filter(c => (c.nama || '').toLowerCase().includes(q))
    .slice(0, 5);
});

function onCustInput() { showSuggestions.value = true; }
function hideSuggestions() { setTimeout(() => { showSuggestions.value = false; }, 150); }

function pickCustomer(c) {
  form.value.customer_nama = c.nama;
  form.value.customer_telp = c.telp || form.value.customer_telp;
  showSuggestions.value    = false;
}

// ── Constants ─────────────────────────────────────────────────────────────────
const ORDER_TYPES = [
  { id: 'produksi', short: 'PROD', label: 'Produksi', desc: 'Full timeline desain & produksi' },
  { id: 'direct',   short: 'LGS',  label: 'Direct',   desc: 'Langsung selesai tanpa alur desain' },
];

const SATUAN_LIST = [
  'pcs', 'meter', 'm²', 'cm', 'lembar', 'lbr', 'set', 'unit',
  'kg', 'roll', 'buah', 'lot', 'eks', 'box', 'paket',
];

const todayStr = new Date().toISOString().slice(0, 10);

// ── Catalog data ──────────────────────────────────────────────────────────────
const products  = ref([]);
const materials = ref([]); // full material objects including hj, unit_1, hj1, vol_1, etc.

// ── Item picker state ──────────────────────────────────────────────────────────
const activePickerIdx  = ref(null);
const satuanPickerIdx  = ref(null);
const pickerQuery      = ref('');

const itemPickerOpen = computed({
  get: () => activePickerIdx.value !== null,
  set: (v) => { if (!v) { activePickerIdx.value = null; pickerQuery.value = ''; } },
});

const satuanPickerOpen = computed({
  get: () => satuanPickerIdx.value !== null,
  set: (v) => { if (!v) satuanPickerIdx.value = null; },
});

const activeItemSatuan = computed(() => {
  if (satuanPickerIdx.value === null) return '';
  if (satuanPickerIdx.value === '__draft__') return draftItem.value.satuan || '';
  return items.value[satuanPickerIdx.value]?.satuan || '';
});

// Satuan options for active item — material-aware
const activeSatuanOpts = computed(() => {
  if (satuanPickerIdx.value === null) return null;
  if (satuanPickerIdx.value === '__draft__') return draftItem.value._satuanOpts || null;
  return items.value[satuanPickerIdx.value]?._satuanOpts || null;
});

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

// ── File upload state ─────────────────────────────────────────────────────────
const pendingFiles = ref([]);
const fileInputRef = ref(null);

// ── Computed ──────────────────────────────────────────────────────────────────
const totalEstimasi = computed(() =>
  items.value.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0)
);

const canSubmit = computed(() =>
  form.value.customer_nama.trim() &&
  form.value.order_type &&
  items.value.length > 0 &&
  items.value.every(it => it.nama.trim() && it.qty > 0 && it.harga_satuan >= 0)
);

// ── Item form sheet ───────────────────────────────────────────────────────────
const itemFormOpen = ref(false);
const editItemIdx  = ref(null); // null = tambah baru, number = edit existing

function freshDraft() {
  return { nama: '', qty: 1, satuan: 'pcs', harga_satuan: 0, _manual: false, _matRef: null, _satuanOpts: null, panjang: null, lebar: null, jumlah: 1 };
}

const draftItem = ref(freshDraft());

const draftItemValid = computed(() =>
  draftItem.value.nama.trim() &&
  (draftItem.value.qty > 0) &&
  draftItem.value.harga_satuan >= 0
);

function openItemForm(idx) {
  editItemIdx.value = idx;
  if (idx === null) {
    draftItem.value = freshDraft();
  } else {
    draftItem.value = { ...items.value[idx] };
  }
  itemFormOpen.value = true;
}

function confirmDraftItem() {
  if (!draftItemValid.value) return;
  const d = { ...draftItem.value };
  if (editItemIdx.value === null) {
    items.value.push(d);
  } else {
    items.value[editItemIdx.value] = d;
  }
  itemFormOpen.value = false;
}

// ── Items ─────────────────────────────────────────────────────────────────────
function addItem() {
  // kept for compat — now unused, openItemForm(null) is used instead
}

function isDimSatuan(satuan) {
  return typeof satuan === 'string' && satuan.endsWith('²');
}

function recalcDimQty(item) {
  if (isDimSatuan(item.satuan) && item.panjang > 0 && item.lebar > 0) {
    item.qty = parseFloat((item.panjang * item.lebar * (item.jumlah || 1)).toFixed(4));
  }
}

function removeItem(idx) {
  items.value.splice(idx, 1);
}

// ── Item picker actions ───────────────────────────────────────────────────────
function openItemPicker(idx) {
  activePickerIdx.value = idx;
  pickerQuery.value     = '';
}

function openSatuanPicker(idx) {
  satuanPickerIdx.value = idx;
}

// Draft-specific pickers (item form sheet)
function openPickerForDraft() {
  activePickerIdx.value = '__draft__';
  pickerQuery.value = '';
}

function openSatuanForDraft() {
  satuanPickerIdx.value = '__draft__';
}

function getTargetItem() {
  if (activePickerIdx.value === '__draft__') return draftItem.value;
  return items.value[activePickerIdx.value] || null;
}

function pickProduct(p) {
  const item = getTargetItem();
  if (!item) return;
  item.nama         = p.nama;
  item.satuan       = p.satuan || 'pcs';
  item.harga_satuan = Number(p.harga_jual) || 0;
  item._manual      = false;
  item._matRef      = null;
  item._satuanOpts  = null;
  activePickerIdx.value = null;
  pickerQuery.value     = '';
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

function pickMaterial(m) {
  const item = getTargetItem();
  if (!item) return;
  const satuanOpts = buildMatSatuanOpts(m);
  const baseSatuan = m.satuan || m.unit || 'pcs';
  item.nama         = m.nama;
  item.satuan       = baseSatuan;
  item.harga_satuan = Number(m.harga_jual) || Number(m.hj) || 0;
  item._manual      = false;
  item._matRef      = m;
  item._satuanOpts  = satuanOpts;
  item.panjang      = null;
  item.lebar        = null;
  item.jumlah       = 1;
  activePickerIdx.value = null;
  pickerQuery.value     = '';
}

function pickCustomItem() {
  const item = getTargetItem();
  if (!item) return;
  item._manual      = true;
  item.nama         = '';
  item._matRef      = null;
  item._satuanOpts  = null;
  activePickerIdx.value = null;
  pickerQuery.value     = '';
}

function pickSatuan(s, harga) {
  const item = satuanPickerIdx.value === '__draft__' ? draftItem.value : items.value[satuanPickerIdx.value];
  if (item) {
    item.satuan = s;
    // Auto-update harga if material has known price for this satuan
    if (harga != null && harga >= 0) item.harga_satuan = harga;
    else if (item._matRef) item.harga_satuan = getMatHargaBySatuan(item._matRef, s);
    // Reset dimensions when satuan changes
    item.panjang = null;
    item.lebar   = null;
    item.jumlah  = 1;
    if (!isDimSatuan(s)) item.qty = 1;
  }
  satuanPickerIdx.value = null;
}

// ── File upload helpers ───────────────────────────────────────────────────────
function triggerFileInput() {
  fileInputRef.value?.click();
}

function onFilesSelected(e) {
  const files = [...(e.target.files || [])];
  pendingFiles.value.push(...files);
  // Reset input so same file can be re-added if needed
  e.target.value = '';
}

// ── Submit ────────────────────────────────────────────────────────────────────
async function doSubmit() {
  if (!canSubmit.value || saving.value) return;
  saving.value = true;

  try {
    // 1. Buat order
    const orderPayload = {
      customer_nama: form.value.customer_nama.trim(),
      customer_telp: form.value.customer_telp.trim() || null,
      order_type:    form.value.order_type || 'produksi',
      deadline:      form.value.deadline || null,
      catatan:       form.value.catatan.trim() || null,
      status:        'draft',
      total_harga:   totalEstimasi.value,
    };

    const created = await api('POST', '/orders', orderPayload);
    const orderId = created?.id;
    if (!orderId) throw new Error('Order berhasil dibuat tapi ID tidak diterima');

    // 2. Post items satu per satu
    for (const it of items.value) {
      const itemPayload = {
        nama:         it.nama.trim(),
        qty:          Number(it.qty),
        satuan:       it.satuan || 'pcs',
        harga_satuan: Number(it.harga_satuan),
      };
      if (it._matRef?.id) itemPayload.ref_id = it._matRef.id;
      if (isDimSatuan(it.satuan)) {
        if (it.panjang) itemPayload.panjang = Number(it.panjang);
        if (it.lebar)   itemPayload.lebar   = Number(it.lebar);
        if (it.jumlah)  itemPayload.jumlah  = Number(it.jumlah);
      }
      await api('POST', `/orders/${orderId}/items`, itemPayload);
    }

    // 3. Upload files (non-blocking — order tetap berhasil meski file gagal)
    if (pendingFiles.value.length > 0) {
      for (const file of pendingFiles.value) {
        try {
          const fd = new FormData();
          fd.append('file', file);
          await fetch(`${WORKER_URL}/orders/${orderId}/attachments`, {
            method: 'POST',
            credentials: 'include',
            body: fd,
          });
        } catch { /* skip failed uploads */ }
      }
    }

    // 4. Refresh badge
    countStore.refresh();

    $q.notify({ type: 'positive', message: `Order ${created.nomor_order} berhasil dibuat!`, position: 'top', timeout: 2500 });

    // 5. Navigate ke detail order yang baru
    router.replace('/order/' + orderId);

  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal membuat order', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

// ── Mount ─────────────────────────────────────────────────────────────────────
onMounted(async () => {
  const [custsRes, prodsRes, matsRes] = await Promise.allSettled([
    api('GET', '/customers'),
    api('GET', '/products'),
    api('GET', '/materials'),
  ]);
  customers.value = custsRes.status === 'fulfilled' && Array.isArray(custsRes.value) ? custsRes.value : [];
  products.value  = prodsRes.status === 'fulfilled' && Array.isArray(prodsRes.value) ? prodsRes.value : [];
  materials.value = matsRes.status  === 'fulfilled' && Array.isArray(matsRes.value)  ? matsRes.value  : [];
});
</script>

<style lang="scss" scoped>
.baru-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 90px;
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
  width: 36px; height: 36px;
  border-radius: 50%; border: none;
  background: var(--surface); color: var(--text);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0;
  &:active { background: var(--surface2); }
}

.detail-header-center { flex: 1; text-align: center; }
.detail-title { font-size: 14px; font-weight: 700; color: var(--text); }
.detail-sub   { font-size: 11px; color: var(--text3); }

// ── Form body ─────────────────────────────────────────────────────────────────
.form-body {
  padding: 12px 16px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.form-section {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.form-section-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: 2px;
}

.form-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.add-item-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  background: var(--acc-dim);
  border: 1px solid var(--acc);
  color: var(--acc);
  border-radius: var(--r-sm);
  font-family: var(--font);
  font-size: 12px;
  font-weight: 700;
  padding: 6px 12px;
  cursor: pointer;
  &:disabled { opacity: 0.5; }
  &:active:not(:disabled) { opacity: 0.75; }
}

// ── Field ─────────────────────────────────────────────────────────────────────
.field { display: flex; flex-direction: column; gap: 6px; }

.field-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.4px;
}

.req { color: var(--acc); }

.field-input, .field-textarea {
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 11px 13px;
  font-family: var(--font);
  font-size: 14px;
  color: var(--text);
  outline: none;
  width: 100%;
  &:focus { border-color: var(--acc); }
  &::placeholder { color: var(--text3); }
}

.field-textarea { resize: none; }

// ── Autocomplete ──────────────────────────────────────────────────────────────
.autocomplete-wrap { position: relative; }

.suggestions {
  position: absolute;
  top: calc(100% + 4px);
  left: 0; right: 0;
  background: var(--card2);
  border: 1px solid var(--border2);
  border-radius: var(--r);
  z-index: 50;
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(0,0,0,0.4);
}

.suggestion-item {
  padding: 11px 14px;
  cursor: pointer;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
  &:active { background: var(--surface); }
}

.sug-name { font-size: 13px; font-weight: 600; color: var(--text); }
.sug-telp { font-size: 11px; color: var(--text3); margin-top: 2px; }

// ── Order type pills ──────────────────────────────────────────────────────────
.type-pills {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.type-pill {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 12px 8px;
  cursor: pointer;
  transition: all 0.15s;
  font-family: var(--font);

  &.active {
    background: var(--acc-dim);
    border-color: var(--acc);
  }
  &:active { transform: scale(0.97); }
}

.type-short {
  font-size: 15px;
  font-weight: 800;
  color: var(--text);
  .type-pill.active & { color: var(--acc); }
}

.type-full {
  font-size: 12px;
  color: var(--text2);
  font-weight: 700;
  .type-pill.active & { color: var(--acc); }
}

.type-desc {
  font-size: 10px;
  color: var(--text3);
  font-weight: 400;
  text-align: center;
  line-height: 1.3;
}

// ── Picker button (chevron trigger) ──────────────────────────────────────────
.picker-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 10px 12px;
  font-family: var(--font);
  width: 100%;
  cursor: pointer;
  min-height: 44px;
  gap: 6px;
  &:active { border-color: var(--acc); }
}

.picker-val         { font-size: 14px; color: var(--text); text-align: left; flex: 1; }
.picker-placeholder { font-size: 14px; color: var(--text3); text-align: left; flex: 1; }
.picker-chevron     { color: var(--text3); flex-shrink: 0; }

// Manual input wrap
.manual-wrap {
  display: flex;
  gap: 6px;
  align-items: center;
}

.repick-btn {
  width: 44px; height: 44px; flex-shrink: 0;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  color: var(--text3);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
  &:active { border-color: var(--acc); color: var(--acc); }
}

// ── Item summary rows ─────────────────────────────────────────────────────────
.item-summary-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  &:last-child { border-bottom: none; }
  &:active { background: var(--surface); margin: 0 -4px; padding: 10px 4px; border-radius: var(--r-sm); }
}

.item-summary-info { flex: 1; min-width: 0; }
.item-summary-name { font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item-summary-meta { font-size: 11px; color: var(--text3); margin-top: 2px; }
.item-summary-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.item-summary-total { font-size: 13px; font-weight: 700; color: var(--text); }

// ── Item form sheet ───────────────────────────────────────────────────────────
.item-form-sheet {
  max-height: 92vh;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

// ── Sheet action row + buttons (sama persis dengan OrderDetailPage) ───────────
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

// ── Items ─────────────────────────────────────────────────────────────────────
.items-empty {
  text-align: center;
  font-size: 12px;
  color: var(--text3);
  padding: 16px 0 4px;
}

.items-list { display: flex; flex-direction: column; gap: 10px; }

.item-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.item-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.item-num { font-size: 11px; font-weight: 700; color: var(--acc); text-transform: uppercase; }

.item-delete {
  width: 28px; height: 28px;
  background: var(--acc-dim);
  border: none;
  border-radius: 50%;
  color: var(--err);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
  &:active { background: rgba(232,41,58,0.25); }
}

.item-row-3 { display: flex; gap: 10px; }

.nominal-wrap {
  display: flex; align-items: center;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 0 13px; gap: 8px;
  &:focus-within { border-color: var(--acc); }
}

.nominal-prefix { font-size: 13px; font-weight: 700; color: var(--text3); flex-shrink: 0; }

.nominal-input {
  flex: 1; background: transparent; border: none; outline: none;
  font-family: var(--font); font-size: 14px; color: var(--text);
  padding: 11px 0; width: 100%;
  &::-webkit-outer-spin-button,
  &::-webkit-inner-spin-button { -webkit-appearance: none; }
  -moz-appearance: textfield;
}

.item-subtotal {
  font-size: 11px;
  color: var(--green);
  font-weight: 600;
  text-align: right;
}

// ── Total preview ─────────────────────────────────────────────────────────────
.total-preview {
  background: var(--surface);
  border-radius: var(--r);
  padding: 12px;
  margin-top: 4px;
}

.total-preview-row {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: var(--text2);
}

.total-preview-val {
  font-size: 16px;
  font-weight: 800;
  color: var(--text);
}

// ── Lampiran list ─────────────────────────────────────────────────────────────
.attach-list { display: flex; flex-direction: column; }

.attach-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}

.attach-file-icon { color: var(--text3); flex-shrink: 0; }
.attach-filename {
  flex: 1; font-size: 13px; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.attach-remove {
  width: 28px; height: 28px;
  background: var(--acc-dim); border: none; border-radius: 50%;
  color: var(--err);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0;
  &:active { background: rgba(232,41,58,0.25); }
}

// ── Submit bar ────────────────────────────────────────────────────────────────
.submit-bar {
  position: fixed;
  bottom: calc(58px + var(--safe-bottom));
  left: 0; right: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  background: var(--bg2);
  border-top: 1px solid var(--border);
  z-index: 15;
}

.submit-summary { flex: 1; }
.submit-label   { font-size: 11px; color: var(--text3); }
.submit-total   { font-size: 16px; font-weight: 800; color: var(--text); }

.submit-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--acc);
  color: #fff;
  border: none;
  border-radius: var(--r);
  font-family: var(--font);
  font-size: 14px;
  font-weight: 700;
  padding: 13px 24px;
  cursor: pointer;
  transition: opacity 0.15s;
  white-space: nowrap;

  &:disabled { opacity: 0.45; cursor: default; }
  &:active:not(:disabled) { opacity: 0.85; }
}

// ── Bottom sheet shared ───────────────────────────────────────────────────────
.sheet-wrap {
  background: var(--bg2);
  border-radius: var(--r2) var(--r2) 0 0;
  padding: 12px 20px calc(24px + var(--safe-bottom));
  width: 100%;
}

.picker-sheet {
  padding-bottom: calc(16px + var(--safe-bottom));
}

.sheet-handle {
  width: 40px; height: 4px;
  background: var(--border2);
  border-radius: 99px;
  margin: 0 auto 16px;
}

.sheet-title {
  font-size: 16px; font-weight: 800; color: var(--text);
  margin-bottom: 14px;
}

// ── Item picker sheet internals ───────────────────────────────────────────────
.picker-search-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  padding: 8px 12px;
  margin-bottom: 12px;
  &:focus-within { border-color: var(--acc); }
}

.picker-search-icon  { color: var(--text3); flex-shrink: 0; }
.picker-search-clear { background: none; border: none; color: var(--text3); cursor: pointer; padding: 0; display: flex; }

.picker-search-input {
  flex: 1; background: transparent; border: none; outline: none;
  font-family: var(--font); font-size: 14px; color: var(--text);
  &::placeholder { color: var(--text3); }
}

.picker-list {
  max-height: 48vh;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.picker-group-label {
  font-size: 10px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  padding: 10px 2px 4px;
}

.picker-item {
  display: flex; align-items: center; gap: 12px;
  width: 100%;
  padding: 10px 2px;
  background: transparent; border: none;
  border-bottom: 1px solid var(--border);
  cursor: pointer; text-align: left;
  font-family: var(--font);
  transition: background 0.1s;
  &:last-child { border-bottom: none; }
  &:active { background: var(--surface); border-radius: var(--r-sm); }
}

.picker-item-icon {
  width: 38px; height: 38px; border-radius: var(--r-sm);
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
}

.picker-item-info { flex: 1; min-width: 0; }
.picker-item-name { font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.picker-item-sub  { font-size: 11px; color: var(--text3); margin-top: 2px; }

.picker-empty {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  text-align: center; font-size: 12px; color: var(--text3);
  padding: 24px 0;
}

// ── Dimension row ─────────────────────────────────────────────────────────────
.dim-row {
  display: flex;
  align-items: flex-end;
  gap: 6px;
}

.dim-times {
  font-size: 16px;
  font-weight: 700;
  color: var(--text3);
  padding-bottom: 11px;
  flex-shrink: 0;
}

// ── Material satuan options ───────────────────────────────────────────────────
.satuan-mat-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 8px;
}

.satuan-mat-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r);
  font-family: var(--font);
  cursor: pointer;
  text-align: left;
  transition: all 0.15s;
  &.active {
    background: var(--acc-dim);
    border-color: var(--acc);
  }
  &:active { opacity: 0.75; }
}

.satuan-mat-name {
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
  .satuan-mat-item.active & { color: var(--acc); }
}

.satuan-mat-harga {
  font-size: 12px;
  color: var(--text3);
  .satuan-mat-item.active & { color: var(--acc); }
}

// ── Satuan picker sheet internals ─────────────────────────────────────────────
.satuan-grid {
  display: flex; flex-wrap: wrap; gap: 8px;
  padding-top: 4px;
}

.satuan-pill {
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: 99px;
  font-family: var(--font);
  font-size: 13px; font-weight: 600;
  color: var(--text2);
  padding: 8px 18px;
  cursor: pointer;
  transition: all 0.15s;

  &.active {
    background: var(--acc-dim);
    border-color: var(--acc);
    color: var(--acc);
  }
  &:active { transform: scale(0.95); }
}
</style>
