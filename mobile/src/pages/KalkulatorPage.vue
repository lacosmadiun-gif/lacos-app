<template>
  <q-page class="kalk-page">

    <!-- Sticky header -->
    <div class="detail-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="detail-header-center">
        <div class="detail-title">{{ editingProdId ? 'Edit Produk' : 'Kalkulator HPP' }}</div>
        <div class="detail-sub">Hitung HPP & Harga Jual</div>
      </div>
      <button class="header-icon-btn" @click="openTemplateSheet">
        <q-icon name="folder_open" size="20px" />
      </button>
    </div>

    <div class="kalk-body">

      <!-- ① Info Produk -->
      <div class="section-block">
        <div class="section-title">Info Produk</div>
        <div class="section-content">

          <div class="kfield">
            <label class="kfield-label">Nama Produk</label>
            <input v-model="calcNama" class="kfield-input" placeholder="Contoh: Neonbox Akrilik 1 Sisi" />
          </div>

          <div class="kfield">
            <label class="kfield-label">Satuan Hitung</label>
            <div class="sat-pills">
              <button
                v-for="s in ['cm²', 'm²']"
                :key="s"
                :class="['sat-pill', { active: calcSatuan === s }]"
                @click="setSatuan(s)"
              >{{ s }}</button>
              <button
                :class="['sat-pill', { active: !isAreaBased }]"
                @click="satPickerOpen = true"
              >{{ isAreaBased ? 'Per Pcs ▾' : calcSatuan + ' ▾' }}</button>
            </div>
          </div>

          <div v-if="isAreaBased" class="dim-row">
            <div class="kfield dim-field">
              <label class="kfield-label">Lebar ({{ dimLabel }})</label>
              <input v-model="calcLebar" class="kfield-input" type="number" inputmode="decimal" placeholder="0" @input="onDimChange" />
            </div>
            <span class="dim-x">×</span>
            <div class="kfield dim-field">
              <label class="kfield-label">Tinggi ({{ dimLabel }})</label>
              <input v-model="calcTinggi" class="kfield-input" type="number" inputmode="decimal" placeholder="0" @input="onDimChange" />
            </div>
          </div>

          <div v-if="isAreaBased && luasCm2 > 0" class="luas-tag">
            {{ luasCm2.toFixed(2) }} cm² &nbsp;=&nbsp; {{ luasM2.toFixed(4) }} m²
          </div>

        </div>
      </div>

      <!-- ② Daftar Bahan -->
      <div class="section-block">
        <div class="section-title-row">
          <span>Daftar Bahan</span>
          <div style="margin-left:auto;display:flex;gap:6px;">
            <button v-if="calcRows.length" class="refresh-prices-btn" :class="{ spinning: refreshing }" @click="doRefreshPrices">
              <q-icon name="sync" size="15px" />
            </button>
            <button class="add-item-btn" @click="openBahanSheet(null)">
              <q-icon name="add" size="15px" />
              Tambah Bahan
            </button>
          </div>
        </div>

        <div v-if="calcRows.length === 0" class="mini-empty">
          <q-icon name="category" size="28px" style="color:var(--text3);opacity:0.5;" />
          <span>Belum ada bahan — tap Tambah Bahan</span>
        </div>

        <div v-else>
          <div
            v-for="(row, idx) in calcRows"
            :key="row._id"
            class="bahan-row"
            @click="openBahanSheet(idx)"
          >
            <div class="bahan-body">
              <div class="bahan-nama">{{ row.nama || '—' }}</div>
              <div class="bahan-meta">
                <span :class="['mode-badge', row.mode === 'auto' ? 'mode-badge--auto' : 'mode-badge--manual']">
                  {{ row.mode === 'auto' ? 'Auto' : 'Manual' }}
                </span>
                <span>{{ formatQty(rowQty(row)) }} {{ row.satuan }}</span>
                <span class="dot" style="background:var(--border2);" />
                <span>{{ formatRupiah(row.harga) }}</span>
              </div>
            </div>
            <div class="bahan-right">
              <div class="bahan-hpp">{{ formatRupiah(rowHpp(row)) }}</div>
              <button class="bahan-del" @click.stop="deleteRow(idx)">
                <q-icon name="delete_outline" size="16px" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ③ HPP Summary -->
      <div v-if="calcRows.length" class="hpp-card">
        <div class="hpp-main-row">
          <span class="hpp-main-label">HPP Total</span>
          <span class="hpp-main-val">{{ formatRupiah(hpp) }}</span>
        </div>
        <template v-if="isAreaBased && luasM2 > 0">
          <div class="hpp-sub-row">
            <span>HPP per m²</span>
            <span>{{ formatRupiah(Math.round(hppPerM2)) }}</span>
          </div>
          <div class="hpp-sub-row">
            <span>HPP per cm²</span>
            <span>{{ formatRupiah(Math.round(hpp / luasCm2)) }}</span>
          </div>
        </template>
      </div>

    </div>

    <!-- Action bar -->
    <div v-if="calcRows.length" class="action-bar">
      <button class="action-btn action-btn--save" :disabled="saving" @click="openProdSheet">
        <q-icon name="save" size="18px" />
        {{ editingProdId ? 'Update Produk' : 'Simpan Produk' }}
      </button>
    </div>

    <!-- ══════════════════════════════════════════════════════════════
         SHEET: EDIT BAHAN
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="bahanSheet" position="bottom">
      <div class="sheet-wrap item-form-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">{{ editRowIdx === null ? 'Tambah Bahan' : 'Edit Bahan' }}</div>

        <!-- Nama -->
        <div class="field">
          <label class="field-label">Nama Bahan <span class="req">*</span></label>
          <div v-if="draftBahan._manual" class="manual-wrap">
            <input v-model="draftBahan.nama" class="field-input" placeholder="Ketik nama bahan…" style="flex:1;" />
            <button class="repick-btn" @click="openMatPicker"><q-icon name="list" size="16px" /></button>
          </div>
          <button v-else class="picker-btn" @click="openMatPicker">
            <span :class="draftBahan.nama ? 'picker-val' : 'picker-placeholder'">{{ draftBahan.nama || 'Pilih bahan baku…' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Mode -->
        <div class="field">
          <label class="field-label">Mode Qty</label>
          <div class="mode-pills">
            <button
              v-if="isAreaBased"
              :class="['mode-pill', { active: draftBahan.mode === 'auto' }]"
              @click="draftBahan.mode = 'auto'"
            >
              Auto <span style="font-weight:400;font-size:10px;">({{ luasCm2 > 0 ? luasCm2.toFixed(0) + ' cm²' : '—' }})</span>
            </button>
            <button
              :class="['mode-pill', { active: draftBahan.mode === 'manual' }]"
              @click="draftBahan.mode = 'manual'"
            >Manual</button>
          </div>
        </div>

        <!-- Qty (only for manual) -->
        <div v-if="draftBahan.mode === 'manual'" class="field">
          <label class="field-label">Qty <span class="req">*</span></label>
          <input v-model.number="draftBahan.qty" class="field-input" type="number" inputmode="decimal" min="0" placeholder="0" />
        </div>

        <!-- Satuan -->
        <div class="field">
          <label class="field-label">Satuan</label>
          <!-- Manual: bebas pilih -->
          <button v-if="draftBahan._manual" class="picker-btn" @click="bahanSatOpen = true">
            <span class="picker-val">{{ draftBahan.satuan || 'pcs' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
          <!-- Catalog + punya konversi: tampilkan pill options -->
          <div v-else-if="pickedSatuanOptions.length > 1" class="konv-sat-pills">
            <button
              v-for="opt in pickedSatuanOptions"
              :key="opt.satuan"
              :class="['konv-sat-pill', { active: draftBahan.satuan === opt.satuan }]"
              @click="pickKonvSatuan(opt)"
            >
              {{ opt.satuan }}
              <span class="konv-sat-harga">{{ formatRupiah(Math.round(opt.harga)) }}</span>
            </button>
          </div>
          <!-- Catalog tanpa konversi: locked -->
          <div v-else class="picker-btn picker-btn--locked">
            <span class="picker-val">{{ draftBahan.satuan || 'pcs' }}</span>
            <q-icon name="lock_outline" size="14px" style="color:var(--text3)" />
          </div>
        </div>

        <!-- Harga -->
        <div class="field">
          <label class="field-label">Harga / Satuan (Rp)</label>
          <div class="nominal-wrap">
            <span class="nominal-prefix">Rp</span>
            <input v-model.number="draftBahan.harga" class="nominal-input" type="number" inputmode="numeric" min="0" placeholder="0" />
          </div>
          <div v-if="draftBahanHpp > 0" class="item-subtotal">
            HPP baris: {{ formatRupiah(draftBahanHpp) }}
          </div>
        </div>

        <div class="sheet-actions">
          <button class="sheet-cancel" @click="bahanSheet = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--blue"
            :disabled="!draftBahan.nama?.trim() || (draftBahan.mode === 'manual' && !draftBahan.qty)"
            @click="confirmBahan"
          >
            <q-icon name="check" size="16px" style="margin-right:6px;" />
            {{ editRowIdx === null ? 'Tambah' : 'Simpan' }}
          </button>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════════
         SHEET: MATERIAL PICKER
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="matPickerOpen" position="bottom">
      <div class="sheet-wrap picker-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Bahan</div>

        <div class="picker-search-wrap">
          <q-icon name="search" size="18px" class="picker-search-icon" />
          <input v-model="pickerQuery" class="picker-search-input" placeholder="Cari bahan baku…" />
          <button v-if="pickerQuery" class="picker-search-clear" @click="pickerQuery = ''">
            <q-icon name="close" size="16px" />
          </button>
        </div>

        <div class="picker-list">
          <div class="picker-group-label">Manual</div>
          <button class="picker-item" @click="pickManual">
            <div class="picker-item-icon" style="background:var(--surface2);">
              <q-icon name="edit" size="18px" style="color:var(--text3);" />
            </div>
            <div class="picker-item-info">
              <div class="picker-item-name">Ketik nama sendiri</div>
              <div class="picker-item-sub">Input manual bebas</div>
            </div>
          </button>

          <template v-if="filteredMaterials.length">
            <div class="picker-group-label">Bahan Baku</div>
            <button
              v-for="m in filteredMaterials"
              :key="m.id"
              class="picker-item"
              @click="pickMaterial(m)"
            >
              <div class="picker-item-icon" style="background:var(--orange-dim);">
                <q-icon name="category" size="18px" style="color:var(--orange);" />
              </div>
              <div class="picker-item-info">
                <div class="picker-item-name">{{ m.nama }}</div>
                <div class="picker-item-sub">{{ m.unit || m.satuan || '—' }} · {{ formatRupiah(m.harga_beli || 0) }}</div>
              </div>
            </button>
          </template>

          <div v-if="pickerQuery && !filteredMaterials.length" class="picker-empty">
            <q-icon name="search_off" size="24px" style="color:var(--text3);" />
            <span>Tidak ditemukan — pilih "Ketik nama sendiri"</span>
          </div>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════════
         SHEET: SATUAN BAHAN
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="bahanSatOpen" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Satuan Bahan</div>
        <div class="satuan-grid">
          <button
            v-for="s in SATUAN_LIST"
            :key="s"
            :class="['satuan-pill', { active: draftBahan?.satuan === s }]"
            @click="draftBahan.satuan = s; bahanSatOpen = false"
          >{{ s }}</button>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════════
         SHEET: SATUAN PRODUK (non-area)
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="satPickerOpen" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Satuan Per Pcs</div>
        <div class="satuan-grid">
          <button
            v-for="s in SATUAN_LIST_PCS"
            :key="s"
            :class="['satuan-pill', { active: calcSatuan === s }]"
            @click="setSatuan(s); satPickerOpen = false"
          >{{ s }}</button>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════════
         SHEET: TEMPLATE
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="templateSheet" position="bottom">
      <div class="sheet-wrap item-form-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">Template</div>

        <!-- Simpan -->
        <div class="tmpl-save-block">
          <div class="field" style="margin-bottom:8px;">
            <label class="field-label">Simpan kalkulasi ini sebagai template</label>
            <input v-model="tmplNama" class="field-input" placeholder="Nama template…" />
          </div>
          <button
            class="tmpl-save-btn"
            :disabled="!tmplNama.trim() || savingTemplate"
            @click="doSaveTemplate"
          >
            <q-spinner v-if="savingTemplate" size="14px" />
            <q-icon v-else name="save" size="15px" />
            {{ savingTemplate ? 'Menyimpan…' : 'Simpan Template' }}
          </button>
        </div>

        <!-- List -->
        <div class="tmpl-list-header">Template Tersimpan</div>

        <div v-if="loadingTemplates" class="mini-empty">
          <q-spinner size="20px" style="color:var(--text3);" />
        </div>
        <div v-else-if="templates.length === 0" class="mini-empty">
          <q-icon name="folder_open" size="28px" style="color:var(--text3);opacity:0.5;" />
          <span>Belum ada template</span>
        </div>
        <div v-else>
          <div v-for="t in templates" :key="t.id" class="tmpl-item">
            <div class="tmpl-info">
              <div class="tmpl-nama">{{ t.nama }}</div>
              <div class="tmpl-meta">
                {{ (t.items || []).length }} bahan
                <template v-if="t.lebar && t.tinggi"> · {{ t.lebar }}×{{ t.tinggi }}</template>
              </div>
            </div>
            <div class="tmpl-btns">
              <button class="tmpl-btn" @click="loadTemplate(t)">Load</button>
              <button class="tmpl-btn tmpl-btn--del" @click="deleteTemplate(t.id)">Hapus</button>
            </div>
          </div>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════════
         SHEET: SIMPAN PRODUK
    ═══════════════════════════════════════════════════════════════ -->
    <q-dialog v-model="prodSheet" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">{{ editingProdId ? 'Update Produk' : 'Simpan sebagai Produk' }}</div>

        <div class="field">
          <label class="field-label">Nama Produk <span class="req">*</span></label>
          <input v-model="prodNama" class="field-input" placeholder="Nama produk…" />
        </div>

        <div class="hpp-info-box">
          <span class="hpp-info-label">HPP Terhitung</span>
          <span class="hpp-info-val">{{ formatRupiah(hpp) }}</span>
        </div>

        <div class="field">
          <label class="field-label">
            Harga Jual <span style="font-weight:400;text-transform:none;color:var(--text3);">(min. di atas HPP)</span>
          </label>
          <div class="nominal-wrap" :class="{ 'nominal-err': hjInvalid && prodHj }">
            <span class="nominal-prefix">Rp</span>
            <input v-model="prodHj" class="nominal-input" type="number" inputmode="numeric" placeholder="0" />
          </div>
          <div v-if="prodHj && !hjInvalid" class="margin-info">
            Margin {{ marginPct }}%
          </div>
          <div v-if="prodHj && hjInvalid" class="hj-warn">
            Harga jual harus lebih dari HPP ({{ formatRupiah(hpp) }})
          </div>
        </div>

        <div class="sheet-actions">
          <button class="sheet-cancel" @click="prodSheet = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--green"
            :disabled="!prodNama.trim() || !prodHj || hjInvalid || saving"
            @click="doSaveProduct"
          >
            <q-spinner v-if="saving" size="16px" />
            <span v-else>{{ editingProdId ? 'Update' : 'Simpan' }}</span>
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
import { formatRupiah } from 'src/composables/useOrderStatus';
import { useSettingsStore } from 'src/stores/settings';

const route    = useRoute();
const router   = useRouter();
const $q       = useQuasar();
const { api }  = useApi();
const settings = useSettingsStore();

// ── Constants ─────────────────────────────────────────────────────────────────
const SATUAN_LIST     = ['pcs','cm²','m²','meter','cm','lembar','lbr','set','unit','kg','roll','buah','lot','eks','box','paket'];
const SATUAN_LIST_PCS = ['pcs','meter','cm','lembar','lbr','set','unit','kg','roll','buah','lot','eks','box','paket'];

// ── Calculator state ──────────────────────────────────────────────────────────
const calcNama    = ref('');
const calcSatuan  = ref('cm²');
const calcLebar   = ref('');
const calcTinggi  = ref('');
const calcRows    = ref([]);
const editingProdId = ref(null);
let _rowId = 0;

// ── Computed ──────────────────────────────────────────────────────────────────
const isAreaBased = computed(() => ['cm²', 'm²'].includes(calcSatuan.value));
const dimLabel    = computed(() => calcSatuan.value === 'm²' ? 'm' : 'cm');

const luasCm2 = computed(() => {
  if (!isAreaBased.value) return 0;
  const f = calcSatuan.value === 'm²' ? 10000 : 1;
  return (Number(calcLebar.value) || 0) * (Number(calcTinggi.value) || 0) * f;
});
const luasM2 = computed(() => luasCm2.value / 10000);

function rowQty(row) {
  return row.mode === 'auto' ? luasCm2.value : (Number(row.qty) || 0);
}
function rowHpp(row) {
  return rowQty(row) * (Number(row.harga) || 0);
}
function formatQty(n) {
  return Number.isInteger(n) ? n : parseFloat(n.toFixed(4));
}

const hpp       = computed(() => calcRows.value.reduce((s, r) => s + rowHpp(r), 0));
const hppPerM2  = computed(() => luasM2.value > 0 ? hpp.value / luasM2.value : 0);

function setSatuan(s) {
  calcSatuan.value = s;
  if (!['cm²', 'm²'].includes(s)) {
    calcRows.value.forEach(r => { if (r.mode === 'auto') r.mode = 'manual'; });
  }
}

function onDimChange() { /* reactivity handles auto rows */ }

// ── Materials ─────────────────────────────────────────────────────────────────
const materials      = ref([]);
const catalogLoaded  = ref(false);
const pickedMaterial = ref(null); // material yg sedang dipilih di bahan form

// Opsi satuan dari material yang dipilih (base unit + konversi)
const pickedSatuanOptions = computed(() => {
  const m = pickedMaterial.value;
  if (!m || draftBahan.value._manual) return [];
  const hb = Number(m.harga_beli) || 0;
  const opts = [{ satuan: m.unit || 'pcs', harga: hb }];
  if (m.vol_1 && m.unit_1) opts.push({ satuan: m.unit_1, harga: hb / Number(m.vol_1) });
  if (m.vol_2 && m.unit_2) opts.push({ satuan: m.unit_2, harga: hb / Number(m.vol_2) });
  return opts;
});

async function ensureMaterials() {
  if (catalogLoaded.value) return;
  try {
    const res = await api('GET', '/materials');
    materials.value = Array.isArray(res) ? res : [];
    catalogLoaded.value = true;
  } catch { /**/ }
}

// ── Auto-sync harga dari data bahan terkini ──────────────────────────────────
const refreshing = ref(false);

async function refreshPricesFromMaterials(silent = false) {
  await ensureMaterials();
  let updated = 0;
  calcRows.value = calcRows.value.map(row => {
    const mat = materials.value.find(m => m.nama === row.nama);
    if (!mat) return row;
    const newHarga = Number(mat.harga_beli) || 0;
    if (newHarga > 0 && newHarga !== row.harga) {
      updated++;
      return { ...row, harga: newHarga };
    }
    return row;
  });
  if (!silent && updated > 0) {
    $q.notify({ type: 'info', message: `${updated} harga diperbarui dari data bahan`, position: 'top', timeout: 2000 });
  }
  return updated;
}

async function doRefreshPrices() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    // force re-fetch materials (harga bisa berubah sejak terakhir buka)
    catalogLoaded.value = false;
    const updated = await refreshPricesFromMaterials(false);
    if (updated === 0) {
      $q.notify({ type: 'info', message: 'Semua harga sudah terkini', position: 'top', timeout: 1500 });
    }
  } finally {
    refreshing.value = false;
  }
}

// ── Templates ─────────────────────────────────────────────────────────────────
const templates       = ref([]);
const loadingTemplates = ref(false);
const savingTemplate  = ref(false);
const tmplNama        = ref('');
const tmplEditId      = ref(null);

async function loadTemplates() {
  loadingTemplates.value = true;
  try {
    const res = await api('GET', '/templates');
    templates.value = Array.isArray(res) ? res : [];
  } catch { /**/ } finally {
    loadingTemplates.value = false;
  }
}

// ── Sheet state ───────────────────────────────────────────────────────────────
const bahanSheet   = ref(false);
const matPickerOpen = ref(false);
const bahanSatOpen = ref(false);
const satPickerOpen = ref(false);
const templateSheet = ref(false);
const prodSheet    = ref(false);
const saving       = ref(false);

const editRowIdx = ref(null);
const pickerQuery = ref('');

function freshDraftBahan() {
  return { nama: '', qty: 1, satuan: 'pcs', harga: 0, mode: isAreaBased.value ? 'auto' : 'manual', _manual: false };
}
const draftBahan = ref(freshDraftBahan());

const draftBahanHpp = computed(() => {
  const qty = draftBahan.value.mode === 'auto' ? luasCm2.value : (Number(draftBahan.value.qty) || 0);
  return qty * (Number(draftBahan.value.harga) || 0);
});

const filteredMaterials = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase();
  if (!q) return materials.value.slice(0, 30);
  return materials.value.filter(m => (m.nama || '').toLowerCase().includes(q)).slice(0, 20);
});

// ── Bahan CRUD ────────────────────────────────────────────────────────────────
function openBahanSheet(idx) {
  editRowIdx.value    = idx;
  pickedMaterial.value = null;
  draftBahan.value    = idx === null
    ? freshDraftBahan()
    : { ...calcRows.value[idx] };
  bahanSheet.value    = true;
  ensureMaterials();
}

function openMatPicker() {
  pickerQuery.value = '';
  matPickerOpen.value = true;
}

function pickMaterial(m) {
  const sat = m.unit || m.satuan || 'pcs';
  pickedMaterial.value     = m;
  draftBahan.value.nama    = m.nama;
  draftBahan.value.satuan  = sat;
  draftBahan.value.harga   = Number(m.harga_beli) || 0;
  draftBahan.value._manual = false;
  // Auto-set mode: satuan area → auto (kalau halaman area-based), selain itu manual
  const areaSat = ['cm²', 'm²'];
  draftBahan.value.mode = (areaSat.includes(sat) && isAreaBased.value) ? 'auto' : 'manual';
  matPickerOpen.value = false;
}

function pickKonvSatuan(opt) {
  draftBahan.value.satuan = opt.satuan;
  draftBahan.value.harga  = opt.harga;
  const areaSat = ['cm²', 'm²'];
  draftBahan.value.mode = (areaSat.includes(opt.satuan) && isAreaBased.value) ? 'auto' : 'manual';
}

function pickManual() {
  pickedMaterial.value     = null;
  draftBahan.value._manual = true;
  draftBahan.value.nama    = '';
  matPickerOpen.value = false;
}

function confirmBahan() {
  if (!draftBahan.value.nama?.trim()) return;
  const row = {
    _id:    editRowIdx.value !== null ? calcRows.value[editRowIdx.value]._id : _rowId++,
    nama:   draftBahan.value.nama.trim(),
    satuan: draftBahan.value.satuan || 'pcs',
    qty:    Number(draftBahan.value.qty) || 1,
    harga:  Number(draftBahan.value.harga) || 0,
    mode:   draftBahan.value.mode || 'manual',
  };
  if (editRowIdx.value === null) {
    calcRows.value.push(row);
  } else {
    calcRows.value[editRowIdx.value] = row;
  }
  bahanSheet.value = false;
}

function deleteRow(idx) {
  calcRows.value.splice(idx, 1);
}

// ── Template actions ──────────────────────────────────────────────────────────
async function openTemplateSheet() {
  tmplNama.value = calcNama.value;
  templateSheet.value = true;
  await loadTemplates();
}

function loadTemplate(t) {
  tmplEditId.value  = t.id;
  calcNama.value    = t.nama || '';
  calcLebar.value   = t.lebar || '';
  calcTinggi.value  = t.tinggi || '';
  if (t.satuan) setSatuan(t.satuan);
  calcRows.value = (t.items || []).map(it => ({ ...it, _id: _rowId++ }));
  tmplNama.value    = t.nama || '';
  templateSheet.value = false;
  $q.notify({ type: 'positive', message: 'Template dimuat', position: 'top', timeout: 1500 });
  // Sync harga ke data bahan terkini (background)
  refreshPricesFromMaterials();
}

async function doSaveTemplate() {
  if (!tmplNama.value.trim() || savingTemplate.value) return;
  savingTemplate.value = true;
  try {
    const payload = {
      nama:   tmplNama.value.trim(),
      satuan: calcSatuan.value,
      lebar:  Number(calcLebar.value) || null,
      tinggi: Number(calcTinggi.value) || null,
      items:  calcRows.value.map(({ _id, _manual, ...r }) => r),
    };
    if (tmplEditId.value) {
      await api('PUT', '/templates/' + tmplEditId.value, payload);
    } else {
      const saved = await api('POST', '/templates', payload);
      tmplEditId.value = saved?.id || null;
    }
    await loadTemplates();
    $q.notify({ type: 'positive', message: 'Template disimpan', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal simpan template', position: 'top', timeout: 3000 });
  } finally {
    savingTemplate.value = false;
  }
}

async function deleteTemplate(id) {
  try {
    await api('DELETE', '/templates/' + id);
    templates.value = templates.value.filter(t => t.id !== id);
    if (tmplEditId.value === id) tmplEditId.value = null;
    $q.notify({ type: 'positive', message: 'Template dihapus', position: 'top', timeout: 1500 });
  } catch {
    $q.notify({ type: 'negative', message: 'Gagal hapus template', position: 'top', timeout: 2500 });
  }
}

// ── Save product ──────────────────────────────────────────────────────────────
const prodNama = ref('');
const prodHj   = ref('');

const hjInvalid = computed(() => {
  const hj = Number(prodHj.value);
  return !hj || hj <= 0 || hj <= hpp.value;
});

const marginPct = computed(() => {
  const hj = Number(prodHj.value);
  if (!hj || hjInvalid.value) return '0';
  return ((hj - hpp.value) / hj * 100).toFixed(1);
});

function openProdSheet() {
  prodNama.value = calcNama.value;
  // Pakai margin3 dari settings (default tertinggi, sama seperti webapp)
  const m3 = settings.margin3 < 100 ? 1 - settings.margin3 / 100 : 1;
  const raw = m3 > 0 ? hpp.value / m3 : hpp.value;
  const pb  = settings.pembulatan > 1 ? settings.pembulatan : 500;
  const suggested = Math.ceil(raw / pb) * pb;
  prodHj.value = suggested > 0 ? suggested : '';
  prodSheet.value = true;
}

async function doSaveProduct() {
  if (!prodNama.value.trim() || hjInvalid.value || saving.value) return;
  saving.value = true;
  try {
    const payload = {
      nama:        prodNama.value.trim(),
      satuan:      calcSatuan.value,
      lebar:       Number(calcLebar.value) || null,
      tinggi:      Number(calcTinggi.value) || null,
      hpp:         hpp.value,
      harga_jual:  Number(prodHj.value),
      jumlah_pcs:  1,
      items:       calcRows.value.map(r => ({
        nama:      r.nama,
        satuan:    r.satuan,
        qty:       rowQty(r),
        harga:     r.harga,
        mode:      r.mode,
        snap_prop: rowHpp(r),
      })),
    };
    if (editingProdId.value) {
      await api('PUT', '/products/' + editingProdId.value, payload);
      $q.notify({ type: 'positive', message: 'Produk diperbarui', position: 'top', timeout: 2500 });
    } else {
      await api('POST', '/products', payload);
      $q.notify({ type: 'positive', message: 'Produk disimpan', position: 'top', timeout: 2500 });
    }
    prodSheet.value = false;
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal simpan produk', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

// ── Mount ─────────────────────────────────────────────────────────────────────
onMounted(async () => {
  // Load settings (agar margin suggestion tersedia, lazy — skip kalau sudah loaded)
  settings.load();

  // Edit mode: prodId dari query param atau history state
  const prodId = route.query.prodId || window.history.state?.prodId;
  if (prodId) {
    try {
      const list = await api('GET', '/products');
      const p = Array.isArray(list) ? list.find(x => x.id === prodId) : null;
      if (p) {
        editingProdId.value = p.id;
        calcNama.value      = p.nama || '';
        calcLebar.value     = p.lebar || '';
        calcTinggi.value    = p.tinggi || '';
        if (p.satuan) setSatuan(p.satuan);
        calcRows.value = (p.items || []).map(it => ({ ...it, _id: _rowId++ }));
        // Sync harga ke data bahan terkini (silent — user tidak perlu notif di edit mode)
        refreshPricesFromMaterials(true);
      }
    } catch { /**/ }
  }
});
</script>

<style lang="scss" scoped>
.kalk-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 90px;
}

// ── Header ─────────────────────────────────────────────────────────────────
.detail-header {
  display: flex; align-items: center; gap: 10px;
  padding: calc(var(--safe-top) + 14px) 16px 14px;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  position: sticky; top: 0; z-index: 20;
}
.back-btn {
  width: 36px; height: 36px; border-radius: 50%; border: none;
  background: var(--surface); color: var(--text);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0;
  &:active { background: var(--surface2); }
}
.detail-header-center { flex: 1; text-align: center; }
.detail-title { font-size: 14px; font-weight: 700; color: var(--text); }
.detail-sub   { font-size: 11px; color: var(--text3); }

.header-icon-btn {
  width: 36px; height: 36px;
  background: var(--surface); border: none; border-radius: var(--r-sm);
  color: var(--text2);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0;
  &:active { background: var(--surface2); }
}

// ── Body ───────────────────────────────────────────────────────────────────
.kalk-body {
  padding: 12px 16px 0;
  display: flex; flex-direction: column; gap: 12px;
}

// ── Section block ──────────────────────────────────────────────────────────
.section-block {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  overflow: hidden;
}

.section-title {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  padding: 12px 16px 10px;
  border-bottom: 1px solid var(--border);
}

.section-title-row {
  display: flex; align-items: center;
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px;
  padding: 12px 16px 10px;
  border-bottom: 1px solid var(--border);
  gap: 8px;
}

.refresh-prices-btn {
  display: flex; align-items: center; justify-content: center;
  background: var(--surface); border: 1px solid var(--border2);
  color: var(--text3); border-radius: var(--r-sm);
  width: 30px; height: 30px; cursor: pointer;
  &:active { color: var(--acc); border-color: var(--acc); }
  &.spinning .q-icon { animation: spin 0.7s linear infinite; }
}

@keyframes spin { to { transform: rotate(360deg); } }

.add-item-btn {
  display: flex; align-items: center; gap: 5px;
  background: var(--acc-dim); border: 1px solid var(--acc); color: var(--acc);
  border-radius: var(--r-sm); font-family: var(--font);
  font-size: 12px; font-weight: 700; text-transform: none;
  padding: 5px 11px; cursor: pointer;
  &:active { opacity: 0.75; }
}

.section-content { padding: 14px 16px; display: flex; flex-direction: column; gap: 14px; }

// ── Form fields ────────────────────────────────────────────────────────────
.kfield { display: flex; flex-direction: column; gap: 6px; }

.kfield-label {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px;
}

.kfield-input {
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 11px 13px;
  font-family: var(--font); font-size: 14px; color: var(--text);
  outline: none; width: 100%;
  &:focus { border-color: var(--acc); }
  &::placeholder { color: var(--text3); }
}

// ── Satuan pills ───────────────────────────────────────────────────────────
.sat-pills { display: flex; gap: 8px; flex-wrap: wrap; }

.sat-pill {
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: 99px; font-family: var(--font);
  font-size: 13px; font-weight: 600; color: var(--text2);
  padding: 6px 16px; cursor: pointer; transition: all 0.15s;
  &.active { background: var(--acc-dim); border-color: var(--acc); color: var(--acc); }
  &:active { transform: scale(0.95); }
}

// ── Dimensi ────────────────────────────────────────────────────────────────
.dim-row { display: flex; align-items: flex-end; gap: 6px; }
.dim-field { flex: 1; }
.dim-x { font-size: 18px; font-weight: 700; color: var(--text3); padding-bottom: 11px; flex-shrink: 0; }

.luas-tag {
  font-size: 11px; font-weight: 600; color: var(--green);
  background: var(--green-dim); border-radius: var(--r-sm);
  padding: 5px 10px; width: fit-content;
}

// ── Bahan rows ─────────────────────────────────────────────────────────────
.bahan-row {
  display: flex; align-items: center; gap: 10px;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  &:last-child { border-bottom: none; }
  &:active { background: var(--surface); }
}

.bahan-body { flex: 1; min-width: 0; }
.bahan-nama { font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bahan-meta { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text3); margin-top: 3px; flex-wrap: wrap; }

.mode-badge {
  font-size: 10px; font-weight: 700; border-radius: 4px; padding: 1px 6px;
  &--auto   { background: var(--blue-dim); color: var(--blue); }
  &--manual { background: var(--surface); color: var(--text3); }
}

.bahan-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.bahan-hpp   { font-size: 13px; font-weight: 700; color: var(--text); }
.bahan-del {
  width: 30px; height: 30px; background: transparent; border: none;
  border-radius: var(--r-sm); color: var(--err);
  display: flex; align-items: center; justify-content: center; cursor: pointer;
  &:active { background: var(--acc-dim); }
}

// ── HPP summary card ───────────────────────────────────────────────────────
.hpp-card {
  background: var(--card); border: 1px solid var(--border);
  border-radius: var(--r2); padding: 14px 16px;
  display: flex; flex-direction: column; gap: 8px;
}

.hpp-main-row {
  display: flex; justify-content: space-between; align-items: center;
}
.hpp-main-label { font-size: 13px; font-weight: 600; color: var(--text2); }
.hpp-main-val   { font-size: 22px; font-weight: 800; color: var(--text); }

.hpp-sub-row {
  display: flex; justify-content: space-between;
  font-size: 12px; color: var(--text3);
  border-top: 1px solid var(--border); padding-top: 6px;
}

// ── Action bar ─────────────────────────────────────────────────────────────
.action-bar {
  position: fixed;
  bottom: calc(58px + var(--safe-bottom));
  left: 0; right: 0;
  padding: 10px 16px;
  background: linear-gradient(to top, var(--bg2) 60%, transparent);
  z-index: 15;
}

.action-btn {
  width: 100%;
  display: flex; align-items: center; justify-content: center; gap: 8px;
  border: none; border-radius: var(--r);
  font-family: var(--font); font-size: 14px; font-weight: 700;
  padding: 14px; cursor: pointer;
  &:disabled { opacity: 0.45; }
  &:active:not(:disabled) { opacity: 0.85; }
  &--save { background: var(--acc); color: #fff; }
}

// ── Mini empty ─────────────────────────────────────────────────────────────
.mini-empty {
  display: flex; align-items: center; justify-content: center;
  gap: 8px; padding: 24px;
  font-size: 12px; color: var(--text3);
}

// ── Sheet shared ───────────────────────────────────────────────────────────
.sheet-wrap {
  background: var(--bg2);
  border-radius: var(--r2) var(--r2) 0 0;
  padding: 12px 20px calc(24px + var(--safe-bottom));
  width: 100%;
}

.picker-sheet { padding-bottom: calc(16px + var(--safe-bottom)); }

.item-form-sheet {
  max-height: 90vh; overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.sheet-handle {
  width: 40px; height: 4px; background: var(--border2);
  border-radius: 99px; margin: 0 auto 20px;
}

.sheet-title { font-size: 16px; font-weight: 800; color: var(--text); margin-bottom: 16px; }

.sheet-actions { display: flex; gap: 10px; margin-top: 8px; }

.sheet-cancel {
  flex: 1; background: var(--surface); border: 1px solid var(--border2);
  color: var(--text2); border-radius: var(--r); font-family: var(--font);
  font-size: 14px; font-weight: 600; padding: 14px; cursor: pointer;
  &:active { opacity: 0.7; }
}

.sheet-confirm {
  flex: 2; border: none; border-radius: var(--r); font-family: var(--font);
  font-size: 14px; font-weight: 700; padding: 14px; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  &:disabled { opacity: 0.45; }
  &:active:not(:disabled) { opacity: 0.82; }
  &--blue  { background: var(--blue);  color: #fff; }
  &--green { background: var(--green); color: #fff; }
}

// ── Field (in sheets) ──────────────────────────────────────────────────────
.field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }

.field-label {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px;
}

.req { color: var(--acc); }

.field-input {
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 11px 13px;
  font-family: var(--font); font-size: 14px; color: var(--text);
  outline: none; width: 100%;
  &:focus { border-color: var(--acc); }
  &::placeholder { color: var(--text3); }
}

// ── Mode pills (bahan sheet) ───────────────────────────────────────────────
.mode-pills { display: flex; gap: 8px; }

.mode-pill {
  flex: 1; background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); font-family: var(--font);
  font-size: 12px; font-weight: 600; color: var(--text2);
  padding: 10px 8px; cursor: pointer; text-align: center;
  &.active { background: var(--blue-dim); border-color: var(--blue); color: var(--blue); }
  &:active { transform: scale(0.97); }
}

// ── Nominal input ──────────────────────────────────────────────────────────
.nominal-wrap {
  display: flex; align-items: center;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 0 13px; gap: 8px;
  &:focus-within { border-color: var(--acc); }
  &.nominal-err { border-color: var(--err); }
}
.nominal-prefix { font-size: 14px; font-weight: 700; color: var(--text3); flex-shrink: 0; }
.nominal-input {
  flex: 1; background: transparent; border: none; outline: none;
  font-family: var(--font); font-size: 18px; font-weight: 700; color: var(--text);
  padding: 12px 0; width: 100%;
  &::-webkit-outer-spin-button,
  &::-webkit-inner-spin-button { -webkit-appearance: none; }
  -moz-appearance: textfield;
}

.item-subtotal { font-size: 11px; color: var(--green); font-weight: 600; text-align: right; }

// ── Picker internals ───────────────────────────────────────────────────────
.picker-btn {
  display: flex; align-items: center; justify-content: space-between;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 10px 12px;
  font-family: var(--font); width: 100%; cursor: pointer; min-height: 44px; gap: 6px;
  &:active { border-color: var(--acc); }
  &--locked { cursor: default; opacity: 0.7; &:active { border-color: var(--border); } }
}
.picker-val         { font-size: 14px; color: var(--text); text-align: left; flex: 1; }
.picker-placeholder { font-size: 14px; color: var(--text3); text-align: left; flex: 1; }
.picker-chevron     { color: var(--text3); flex-shrink: 0; }

.manual-wrap { display: flex; gap: 6px; align-items: center; }

// Konversi satuan pills (di bahan form)
.konv-sat-pills { display: flex; gap: 6px; flex-wrap: wrap; }
.konv-sat-pill {
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 8px 14px;
  font-family: var(--font); font-size: 13px; font-weight: 700;
  color: var(--text2); cursor: pointer; transition: all 0.15s;
  &.active { background: var(--acc-dim); border-color: var(--acc); color: var(--acc); }
  &:active { transform: scale(0.96); }
}
.konv-sat-harga { font-size: 10px; font-weight: 500; color: var(--text3); }
.repick-btn {
  width: 44px; height: 44px; flex-shrink: 0;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); color: var(--text3);
  display: flex; align-items: center; justify-content: center; cursor: pointer;
  &:active { border-color: var(--acc); }
}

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

.picker-list { max-height: 46vh; overflow-y: auto; -webkit-overflow-scrolling: touch; }

.picker-group-label {
  font-size: 10px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px; padding: 10px 2px 4px;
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

// ── Satuan grid ────────────────────────────────────────────────────────────
.satuan-grid { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; }

.satuan-pill {
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: 99px; font-family: var(--font);
  font-size: 13px; font-weight: 600; color: var(--text2);
  padding: 8px 18px; cursor: pointer; transition: all 0.15s;
  &.active { background: var(--acc-dim); border-color: var(--acc); color: var(--acc); }
  &:active { transform: scale(0.95); }
}

// ── Template sheet ─────────────────────────────────────────────────────────
.tmpl-save-block {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r2); padding: 14px; margin-bottom: 20px;
}

.tmpl-save-btn {
  display: flex; align-items: center; justify-content: center; gap: 7px;
  width: 100%; background: var(--acc-dim); border: 1px solid var(--acc);
  color: var(--acc); border-radius: var(--r); font-family: var(--font);
  font-size: 13px; font-weight: 700; padding: 11px; cursor: pointer;
  &:disabled { opacity: 0.5; }
  &:active:not(:disabled) { opacity: 0.75; }
}

.tmpl-list-header {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 10px;
}

.tmpl-item {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 0; border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}

.tmpl-info { flex: 1; min-width: 0; }
.tmpl-nama { font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tmpl-meta { font-size: 11px; color: var(--text3); margin-top: 2px; }

.tmpl-btns { display: flex; gap: 6px; flex-shrink: 0; }

.tmpl-btn {
  font-family: var(--font); font-size: 12px; font-weight: 600;
  background: var(--surface); border: 1px solid var(--border2); color: var(--text2);
  border-radius: var(--r-sm); padding: 5px 12px; cursor: pointer;
  &:active { background: var(--surface2); }
  &--del { color: var(--err); border-color: var(--err); background: transparent; }
}

// ── Save product sheet ─────────────────────────────────────────────────────
.hpp-info-box {
  display: flex; align-items: center; justify-content: space-between;
  background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r); padding: 12px 14px; margin-bottom: 14px;
}
.hpp-info-label { font-size: 12px; color: var(--text3); }
.hpp-info-val   { font-size: 15px; font-weight: 800; color: var(--text); }

.margin-info { font-size: 11px; color: var(--green); font-weight: 600; text-align: right; margin-top: 4px; }
.hj-warn     { font-size: 11px; color: var(--err); margin-top: 4px; }

// ── dot ────────────────────────────────────────────────────────────────────
.dot { width: 4px; height: 4px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
</style>
