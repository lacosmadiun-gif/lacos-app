<template>
  <q-page class="sub-page">

    <!-- Header -->
    <div class="sub-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="sub-header-center">
        <div class="sub-title">Bahan Baku</div>
        <div class="sub-sub">{{ total }} item</div>
      </div>
      <button class="header-action-btn" @click="openForm(null)">
        <q-icon name="add" size="22px" />
      </button>
    </div>

    <!-- Stats mini -->
    <div v-if="!loading && materials.length" class="stats-mini">
      <div class="stat-mini-item">
        <div class="stat-mini-val">{{ materials.length }}</div>
        <div class="stat-mini-label">Total</div>
      </div>
      <div class="stat-mini-divider" />
      <div class="stat-mini-item">
        <div class="stat-mini-val" :style="tanpaHarga ? 'color:var(--err)' : ''">{{ tanpaHarga }}</div>
        <div class="stat-mini-label">Tanpa Harga</div>
      </div>
      <div class="stat-mini-divider" />
      <div class="stat-mini-item">
        <div class="stat-mini-val stat-mini-val--sm">{{ formatRupiah(nilaiStok) }}</div>
        <div class="stat-mini-label">Nilai Stok</div>
      </div>
    </div>

    <!-- Search -->
    <div class="search-bar">
      <q-icon name="search" size="18px" style="color:var(--text3); flex-shrink:0;" />
      <input
        v-model="query"
        class="search-input"
        placeholder="Cari nama, supplier…"
        type="search"
      />
    </div>

    <!-- Filter pills (jenis + stok) -->
    <div class="filter-bar">
      <button
        v-for="f in jenisFilters"
        :key="f"
        :class="['filter-pill', { active: activeJenis === f && !activeStok }]"
        @click="activeJenis = f; activeStok = ''"
      >{{ f === 'semua' ? 'Semua' : f }}</button>
      <div class="filter-divider" />
      <button :class="['filter-pill', { active: activeStok === 'rendah' }]" @click="toggleStok('rendah')">Stok Rendah</button>
      <button :class="['filter-pill', { active: activeStok === 'habis' }]" @click="toggleStok('habis')">Habis</button>
    </div>

    <!-- Skeleton -->
    <div v-if="loading" class="list-body">
      <div v-for="i in 7" :key="i" class="skeleton-card">
        <div class="sk-icon skeleton" />
        <div style="flex:1; min-width:0;">
          <div class="sk-line sk-long skeleton" />
          <div class="sk-line sk-tiny skeleton" />
        </div>
        <div style="width:56px; text-align:right;">
          <div class="sk-line skeleton" style="height:13px; width:100%;" />
        </div>
      </div>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="empty-state" style="padding-top:60px;">
      <q-icon name="wifi_off" size="40px" class="empty-icon" />
      <div class="empty-title">Gagal memuat</div>
      <div class="empty-sub">{{ error }}</div>
      <button class="retry-btn" @click="load">Coba Lagi</button>
    </div>

    <!-- Empty -->
    <div v-else-if="filtered.length === 0" class="empty-state" style="padding-top:60px;">
      <q-icon name="inventory_2" size="44px" class="empty-icon" />
      <div class="empty-title">{{ query ? 'Tidak ditemukan' : 'Belum ada bahan' }}</div>
      <div v-if="!query && !materials.length" class="empty-sub">Tap + untuk menambah bahan baku</div>
    </div>

    <!-- List -->
    <div v-else class="list-body">
      <div
        v-for="m in filtered"
        :key="m.id"
        class="card-item"
        @click="openForm(m)"
      >
        <div class="card-icon" :style="{ background: stockColor(m.stok_qty, m.stok_min).dim }">
          <q-icon
            :name="jenisIcon(m.jenis)"
            size="20px"
            :style="{ color: stockColor(m.stok_qty, m.stok_min).color }"
          />
        </div>
        <div class="card-body">
          <div class="card-title">{{ m.nama }}</div>
          <div class="card-meta">
            <span v-if="m.jenis" class="jenis-chip" :class="jenisBadgeClass(m.jenis)">{{ m.jenis }}</span>
            <span class="dot" style="background:var(--text3);" />
            <span>{{ formatQty(m.stok_qty) }} {{ m.unit || 'pcs' }}</span>
            <template v-if="m.harga_beli">
              <span class="dot" style="background:var(--text3);" />
              <span>{{ formatRupiah(m.harga_beli) }}</span>
            </template>
          </div>
        </div>
        <div class="card-right">
          <div class="stok-badge" :style="{ background: stockColor(m.stok_qty, m.stok_min).dim, color: stockColor(m.stok_qty, m.stok_min).color }">
            {{ stockLabel(m.stok_qty, m.stok_min) }}
          </div>
          <div v-if="m.harga_jual" class="hj-text">HJ {{ formatRupiah(m.harga_jual) }}</div>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════
         SHEET: Add / Edit Material
    ═══════════════════════════════════════════════════════════ -->
    <q-dialog v-model="formOpen" position="bottom">
      <div class="sheet-wrap item-form-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">{{ editId ? 'Edit Bahan' : 'Tambah Bahan' }}</div>

        <!-- Nama -->
        <div class="field">
          <label class="field-label">Nama <span class="req">*</span></label>
          <input v-model="form.nama" class="field-input" placeholder="Nama bahan baku…" />
        </div>

        <!-- Jenis -->
        <div class="field">
          <label class="field-label">Jenis <span class="req">*</span></label>
          <button class="picker-btn" @click="jenisPicker = true">
            <span :class="form.jenis ? 'picker-val' : 'picker-placeholder'">{{ form.jenis || 'Pilih jenis…' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Satuan -->
        <div class="field">
          <label class="field-label">Satuan <span class="req">*</span></label>
          <button class="picker-btn" @click="satuanPicker = true">
            <span :class="form.unit ? 'picker-val' : 'picker-placeholder'">{{ form.unit || 'Pilih satuan…' }}</span>
            <q-icon name="chevron_right" size="18px" class="picker-chevron" />
          </button>
        </div>

        <!-- Harga Beli -->
        <div class="field">
          <label class="field-label">Harga Beli (Rp)</label>
          <div class="nominal-wrap">
            <span class="nominal-prefix">Rp</span>
            <input
              v-model.number="form.harga_beli"
              class="nominal-input"
              type="number"
              inputmode="numeric"
              placeholder="0"
              @input="onHargaBeliInput"
            />
          </div>
        </div>

        <!-- Harga Jual -->
        <div class="field">
          <label class="field-label">Harga Jual (Rp)</label>
          <div class="nominal-wrap">
            <span class="nominal-prefix">Rp</span>
            <input
              v-model.number="form.harga_jual"
              class="nominal-input"
              type="number"
              inputmode="numeric"
              placeholder="0"
              @input="onHargaJualInput"
            />
          </div>
          <div v-if="hjSuggest > 0 && hjLocked && hjSuggest !== form.harga_jual" class="field-hint" @click="form.harga_jual = hjSuggest; hjLocked = false">
            Reset ke saran: {{ formatRupiah(hjSuggest) }} (margin {{ settings.margin }}%)
          </div>
        </div>

        <!-- Supplier -->
        <div class="field">
          <label class="field-label">Supplier</label>
          <input v-model="form.supplier" class="field-input" placeholder="Nama supplier (opsional)…" />
        </div>

        <!-- Konversi Satuan (opsional) -->
        <div class="konv-section">
          <div class="konv-label">Konversi Satuan <span class="konv-hint">opsional</span></div>
          <div class="konv-row">
            <span class="konv-eq">1 {{ form.unit || '?' }} =</span>
            <input v-model.number="form.vol_1" class="konv-vol" type="number" inputmode="decimal" placeholder="0" />
            <button class="konv-unit-btn" @click="konv1Picker = true">
              {{ form.unit_1 || 'satuan' }}<q-icon name="expand_more" size="14px" />
            </button>
            <button v-if="form.vol_1 || form.unit_1" class="konv-clear" @click="form.vol_1 = ''; form.unit_1 = ''; form.vol_2 = ''; form.unit_2 = ''">
              <q-icon name="close" size="14px" />
            </button>
          </div>
          <div v-if="form.vol_1 && form.unit_1" class="konv-row">
            <span class="konv-eq">1 {{ form.unit || '?' }} =</span>
            <input v-model.number="form.vol_2" class="konv-vol" type="number" inputmode="decimal" placeholder="0" />
            <button class="konv-unit-btn" @click="konv2Picker = true">
              {{ form.unit_2 || 'satuan' }}<q-icon name="expand_more" size="14px" />
            </button>
            <button v-if="form.vol_2 || form.unit_2" class="konv-clear" @click="form.vol_2 = ''; form.unit_2 = ''">
              <q-icon name="close" size="14px" />
            </button>
          </div>
        </div>

        <!-- Stok actions (edit only) -->
        <div v-if="editId" class="stok-action-row">
          <button class="stok-action-btn" @click="opnameOpen = true">
            <q-icon name="inventory" size="15px" />
            Stok Opname
          </button>
          <button class="stok-action-btn" @click="openRiwayat">
            <q-icon name="history" size="15px" />
            Riwayat
          </button>
        </div>

        <!-- Stok info (edit only) -->
        <div v-if="editId && editMat" class="stok-info-row">
          <div class="stok-info-item">
            <div class="stok-info-label">Stok Saat Ini</div>
            <div class="stok-info-val" :style="{ color: stockColor(editMat.stok_qty, editMat.stok_min).color }">
              {{ formatQty(editMat.stok_qty) }} {{ editMat.unit }}
            </div>
          </div>
          <div class="stok-info-item">
            <div class="stok-info-label">Stok Min</div>
            <div class="stok-info-val">{{ editMat.stok_min ?? '—' }}</div>
          </div>
          <div class="stok-info-item">
            <div class="stok-info-label">Status</div>
            <div class="stok-info-val" :style="{ color: stockColor(editMat.stok_qty, editMat.stok_min).color }">
              {{ stockLabel(editMat.stok_qty, editMat.stok_min) }}
            </div>
          </div>
        </div>

        <!-- Actions -->
        <div class="sheet-actions">
          <button
            v-if="editId"
            class="sheet-cancel del-btn"
            :disabled="saving"
            @click="doDelete"
          >Hapus</button>
          <button class="sheet-cancel" :disabled="saving" @click="formOpen = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--blue"
            :disabled="!form.nama?.trim() || !form.jenis || !form.unit || saving"
            @click="doSave"
          >
            <q-spinner v-if="saving" size="15px" style="margin-right:6px;" />
            {{ editId ? 'Simpan' : 'Tambah' }}
          </button>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════
         SHEET: Jenis Picker
    ═══════════════════════════════════════════════════════════ -->
    <q-dialog v-model="jenisPicker" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Jenis</div>
        <div class="satuan-grid">
          <button
            v-for="j in JENIS_LIST"
            :key="j"
            :class="['satuan-pill', { active: form.jenis === j }]"
            @click="form.jenis = j; jenisPicker = false"
          >{{ j }}</button>
        </div>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════
         SHEET: Satuan Picker
    ═══════════════════════════════════════════════════════════ -->
    <q-dialog v-model="satuanPicker" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Pilih Satuan</div>
        <div class="satuan-grid">
          <button
            v-for="s in SATUAN_LIST"
            :key="s"
            :class="['satuan-pill', { active: form.unit === s }]"
            @click="form.unit = s; satuanPicker = false"
          >{{ s }}</button>
        </div>
      </div>
    </q-dialog>

    <!-- SHEET: Konversi #1 satuan picker -->
    <q-dialog v-model="konv1Picker" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Satuan Konversi #1</div>
        <div class="satuan-grid">
          <button v-for="s in SATUAN_LIST" :key="s"
            :class="['satuan-pill', { active: form.unit_1 === s }]"
            @click="form.unit_1 = s; konv1Picker = false">{{ s }}</button>
        </div>
      </div>
    </q-dialog>

    <!-- SHEET: Konversi #2 satuan picker -->
    <q-dialog v-model="konv2Picker" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Satuan Konversi #2</div>
        <div class="satuan-grid">
          <button v-for="s in SATUAN_LIST" :key="s"
            :class="['satuan-pill', { active: form.unit_2 === s }]"
            @click="form.unit_2 = s; konv2Picker = false">{{ s }}</button>
        </div>
      </div>
    </q-dialog>

    <!-- SHEET: Stok Opname -->
    <q-dialog v-model="opnameOpen" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Stok Opname</div>
        <div v-if="editMat" class="opname-current">
          Stok saat ini:
          <strong :style="{ color: stockColor(editMat.stok_qty, editMat.stok_min).color }">
            {{ formatQty(editMat.stok_qty) }} {{ editMat.unit }}
          </strong>
        </div>

        <div class="field">
          <label class="field-label">Qty Aktual ({{ editMat?.unit || 'satuan' }})</label>
          <input v-model.number="opnameForm.qty" class="field-input" type="number" inputmode="decimal" placeholder="0" />
        </div>
        <div class="field">
          <label class="field-label">Stok Minimum</label>
          <input v-model.number="opnameForm.stok_min" class="field-input" type="number" inputmode="decimal" placeholder="0" />
        </div>
        <div class="field">
          <label class="field-label">Keterangan</label>
          <input v-model="opnameForm.keterangan" class="field-input" placeholder="Opname bulanan, koreksi, dll" />
        </div>

        <div class="sheet-actions">
          <button class="sheet-cancel" @click="opnameOpen = false">Batal</button>
          <button class="sheet-confirm sheet-confirm--blue" :disabled="opnameSaving" @click="doStokOpname">
            <q-spinner v-if="opnameSaving" size="14px" />
            <template v-else>Simpan</template>
          </button>
        </div>
      </div>
    </q-dialog>

    <!-- SHEET: Riwayat Mutasi -->
    <q-dialog v-model="riwayatOpen" position="bottom">
      <div class="sheet-wrap riwayat-sheet">
        <div class="sheet-handle" />
        <div class="sheet-title">Riwayat Mutasi Stok</div>

        <div v-if="riwayatLoading" style="text-align:center;padding:24px;">
          <q-spinner size="24px" color="var(--acc)" />
        </div>
        <div v-else-if="!riwayatList.length" class="riwayat-empty">
          Belum ada mutasi stok
        </div>
        <template v-else>
          <div class="riwayat-summary">
            <div class="riwayat-sum-item">
              <div class="riwayat-sum-label">Total Masuk</div>
              <div class="riwayat-sum-val" style="color:var(--green)">
                +{{ riwayatList.filter(r=>r.qty_delta>0).reduce((s,r)=>s+r.qty_delta,0).toFixed(2) }}
              </div>
            </div>
            <div class="riwayat-sum-item">
              <div class="riwayat-sum-label">Total Keluar</div>
              <div class="riwayat-sum-val" style="color:var(--orange)">
                -{{ riwayatList.filter(r=>r.qty_delta<0).reduce((s,r)=>s+Math.abs(r.qty_delta),0).toFixed(2) }}
              </div>
            </div>
          </div>
          <div class="riwayat-list">
            <div v-for="r in riwayatList" :key="r.id" class="riwayat-row">
              <div class="riwayat-row-left">
                <span class="riwayat-tipe" :style="{ color: tipeColor(r.tipe) }">{{ tipeLabel(r.tipe) }}</span>
                <span class="riwayat-ket">{{ r.keterangan || '—' }}</span>
              </div>
              <div class="riwayat-row-right">
                <span class="riwayat-delta" :style="{ color: r.qty_delta >= 0 ? 'var(--green)' : 'var(--orange)' }">
                  {{ r.qty_delta >= 0 ? '+' : '' }}{{ r.qty_delta }}
                </span>
                <span class="riwayat-tgl">
                  {{ new Date(r.created_at).toLocaleDateString('id-ID', { day:'2-digit', month:'short' }) }}
                </span>
              </div>
            </div>
          </div>
        </template>
      </div>
    </q-dialog>

  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { useApi } from 'src/composables/useApi';
import { formatRupiah } from 'src/composables/useOrderStatus';
import { useSettingsStore } from 'src/stores/settings';

const router   = useRouter();
const $q       = useQuasar();
const { api }  = useApi();
const settings = useSettingsStore();

// ── Constants ────────────────────────────────────────────────────────────────
const JENIS_LIST = ['bahan', 'jasa', 'bahan bakar', 'perlengkapan', 'spare part', 'lainnya'];
const SATUAN_LIST = [
  'pcs', 'cm²', 'm²', 'meter', 'cm', 'lembar', 'lbr',
  'set', 'unit', 'kg', 'gram', 'roll', 'buah', 'lot',
  'eks', 'box', 'paket', 'liter', 'ml',
];

// ── Data ──────────────────────────────────────────────────────────────────────
const materials    = ref([]);
const loading      = ref(true);
const error        = ref('');
const query        = ref('');
const activeJenis  = ref('semua');
const activeStok   = ref('');

// ── Computed ──────────────────────────────────────────────────────────────────
const total = computed(() => materials.value.length);

const tanpaHarga = computed(() =>
  materials.value.filter(m => !m.harga_beli).length
);

const nilaiStok = computed(() =>
  materials.value.reduce(
    (s, m) => m.jenis === 'jasa' ? s : s + (m.stok_qty || 0) * (m.harga_beli || 0),
    0,
  )
);

const jenisFilters = computed(() => {
  const jenis = [...new Set(materials.value.map(m => m.jenis).filter(Boolean))];
  return ['semua', ...jenis];
});

const filtered = computed(() => {
  let list = materials.value;
  // jenis filter
  if (activeJenis.value !== 'semua') {
    list = list.filter(m => m.jenis === activeJenis.value);
  }
  // stok filter
  if (activeStok.value === 'habis') {
    list = list.filter(m => m.jenis !== 'jasa' && (Number(m.stok_qty) || 0) <= 0);
  } else if (activeStok.value === 'rendah') {
    list = list.filter(m => {
      const qty = Number(m.stok_qty) || 0;
      const min = Number(m.stok_min) || 0;
      return qty > 0 && min > 0 && qty <= min;
    });
  }
  // search
  const q = query.value.trim().toLowerCase();
  if (q) {
    list = list.filter(m =>
      (m.nama     || '').toLowerCase().includes(q) ||
      (m.supplier || '').toLowerCase().includes(q),
    );
  }
  return list;
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatQty(n) {
  if (n == null) return 0;
  const num = Number(n);
  return Number.isInteger(num) ? num : parseFloat(num.toFixed(2));
}

function stockColor(qty, min) {
  const q = Number(qty) || 0;
  const m = Number(min) || 0;
  if (q <= 0)      return { color: 'var(--err)',    dim: 'rgba(220,38,38,0.1)' };
  if (m && q <= m) return { color: 'var(--orange)', dim: 'var(--orange-dim)' };
  return             { color: 'var(--green)',  dim: 'var(--green-dim)' };
}

function stockLabel(qty, min) {
  const q = Number(qty) || 0;
  const m = Number(min) || 0;
  if (q <= 0)      return 'Habis';
  if (m && q <= m) return 'Rendah';
  return 'Aman';
}

function jenisBadgeClass(j) {
  if (j === 'jasa') return 'jenis-chip--jasa';
  return 'jenis-chip--bahan';
}

function toggleStok(f) {
  activeStok.value = activeStok.value === f ? '' : f;
  if (activeStok.value) activeJenis.value = 'semua';
}

// ── Form state ────────────────────────────────────────────────────────────────
const formOpen     = ref(false);
const jenisPicker  = ref(false);
const satuanPicker = ref(false);
const konv1Picker  = ref(false);
const konv2Picker  = ref(false);
const saving       = ref(false);
const editId       = ref(null);
const editMat      = ref(null);

const form = ref({
  nama: '', jenis: '', unit: '',
  harga_beli: '', harga_jual: '', supplier: '',
  vol_1: '', unit_1: '', vol_2: '', unit_2: '',
});

// ── Stok Opname state ─────────────────────────────────────────────────────────
const opnameOpen    = ref(false);
const opnameSaving  = ref(false);
const opnameForm    = reactive({ qty: '', stok_min: '', keterangan: '' });

// ── Riwayat Mutasi state ──────────────────────────────────────────────────────
const riwayatOpen    = ref(false);
const riwayatLoading = ref(false);
const riwayatList    = ref([]);

// Saran harga jual — pakai margin + pembulatan dari settings
const hjSuggest = computed(() => {
  const hb = Number(form.value.harga_beli) || 0;
  if (!hb) return 0;
  return settings.suggestHJ(hb);
});

// hjLocked = true kalau user sudah isi harga_jual manual (bukan dari auto-fill)
const hjLocked = ref(false);

function onHargaBeliInput() {
  // Auto-fill harga_jual dari margin settings, kecuali user sudah isi manual
  if (!hjLocked.value) {
    form.value.harga_jual = hjSuggest.value || 0;
  }
}

function onHargaJualInput() {
  // Tandai bahwa user sudah mengedit harga_jual secara manual
  hjLocked.value = true;
}

function jenisIcon(jenis) {
  const map = {
    'bahan':        'category',
    'jasa':         'handyman',
    'bahan bakar':  'local_gas_station',
    'perlengkapan': 'home_repair_service',
    'spare part':   'build_circle',
    'listrik':      'bolt',
    'lainnya':      'more_horiz',
  };
  return map[(jenis || '').toLowerCase()] || 'inventory_2';
}

function openForm(mat) {
  editId.value  = mat ? mat.id   : null;
  editMat.value = mat || null;
  // Lock HJ jika edit material yang sudah punya harga_jual; unlock jika baru atau belum ada HJ
  hjLocked.value = mat ? (Number(mat.harga_jual) > 0) : false;
  if (mat) {
    form.value = {
      nama:       mat.nama       || '',
      jenis:      mat.jenis      || '',
      unit:       mat.unit       || '',
      harga_beli: mat.harga_beli || '',
      harga_jual: mat.harga_jual || '',
      supplier:   mat.supplier   || '',
      vol_1:      mat.vol_1  != null ? mat.vol_1  : '',
      unit_1:     mat.unit_1 || '',
      vol_2:      mat.vol_2  != null ? mat.vol_2  : '',
      unit_2:     mat.unit_2 || '',
    };
    // Pre-fill opname form dari data saat ini
    opnameForm.qty      = mat.stok_qty ?? '';
    opnameForm.stok_min = mat.stok_min ?? '';
    opnameForm.keterangan = '';
  } else {
    form.value = { nama: '', jenis: '', unit: '', harga_beli: '', harga_jual: '', supplier: '', vol_1: '', unit_1: '', vol_2: '', unit_2: '' };
  }
  formOpen.value = true;
}

async function doSave() {
  if (!form.value.nama.trim() || !form.value.jenis || !form.value.unit || saving.value) return;
  saving.value = true;
  try {
    const payload = {
      nama:       form.value.nama.trim(),
      jenis:      form.value.jenis,
      unit:       form.value.unit,
      harga_beli: Number(form.value.harga_beli) || null,
      harga_jual: Number(form.value.harga_jual) || null,
      supplier:   form.value.supplier.trim() || null,
      vol_1:      form.value.vol_1  !== '' ? Number(form.value.vol_1)  : null,
      unit_1:     form.value.unit_1 || null,
      vol_2:      form.value.vol_2  !== '' ? Number(form.value.vol_2)  : null,
      unit_2:     form.value.unit_2 || null,
    };
    if (editId.value) {
      const saved = await api('PUT', `/materials/${editId.value}`, payload);
      const idx = materials.value.findIndex(m => m.id === editId.value);
      if (idx >= 0) materials.value[idx] = { ...materials.value[idx], ...saved };
      $q.notify({ type: 'positive', message: 'Bahan diperbarui', position: 'top', timeout: 2000 });
    } else {
      const saved = await api('POST', '/materials', payload);
      materials.value.unshift(saved);
      $q.notify({ type: 'positive', message: 'Bahan ditambahkan', position: 'top', timeout: 2000 });
    }
    formOpen.value = false;
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal menyimpan', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

async function doDelete() {
  if (!editId.value || saving.value) return;
  saving.value = true;
  try {
    await api('DELETE', `/materials/${editId.value}`);
    materials.value = materials.value.filter(m => m.id !== editId.value);
    formOpen.value = false;
    $q.notify({ type: 'positive', message: 'Bahan dihapus', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal menghapus', position: 'top', timeout: 3000 });
  } finally {
    saving.value = false;
  }
}

// ── Stok Opname ───────────────────────────────────────────────────────────────
async function doStokOpname() {
  if (!editId.value || opnameSaving.value) return;
  const qtyBaru  = parseFloat(opnameForm.qty)      || 0;
  const minBaru  = parseFloat(opnameForm.stok_min)  || 0;
  const ket      = opnameForm.keterangan.trim()     || 'Stok Opname';
  const mat      = materials.value.find(m => m.id === editId.value);
  if (!mat) return;
  const delta    = qtyBaru - (Number(mat.stok_qty) || 0);
  opnameSaving.value = true;
  try {
    await Promise.all([
      api('PUT',  `/materials/${editId.value}`, { stok_min: minBaru }),
      api('POST', '/stok-mutasi', { material_id: editId.value, qty_delta: delta, keterangan: ket, tipe: 'opname' }),
    ]);
    // Update lokal
    const idx = materials.value.findIndex(m => m.id === editId.value);
    if (idx !== -1) {
      materials.value[idx] = { ...materials.value[idx], stok_qty: qtyBaru, stok_min: minBaru };
      editMat.value = materials.value[idx];
    }
    opnameOpen.value = false;
    $q.notify({ type: 'positive', message: 'Stok diperbarui', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal opname', position: 'top', timeout: 3000 });
  } finally {
    opnameSaving.value = false;
  }
}

// ── Riwayat Mutasi ────────────────────────────────────────────────────────────
async function openRiwayat() {
  riwayatOpen.value    = true;
  riwayatLoading.value = true;
  riwayatList.value    = [];
  try {
    const data = await api('GET', `/stok-mutasi?material_id=${editId.value}`);
    riwayatList.value = Array.isArray(data) ? data : [];
  } catch { /**/ } finally {
    riwayatLoading.value = false;
  }
}

function tipeLabel(t) {
  return { opname: 'Opname', penjualan: 'Jual', pembelian: 'Beli', koreksi: 'Koreksi' }[t] || t;
}
function tipeColor(t) {
  return { opname: 'var(--text3)', penjualan: 'var(--orange)', pembelian: 'var(--green)', koreksi: 'var(--blue)' }[t] || 'var(--text3)';
}

async function load() {
  loading.value = true;
  error.value   = '';
  try {
    const data = await api('GET', '/materials');
    materials.value = Array.isArray(data) ? data : [];
  } catch (e) {
    error.value = e.message || 'Tidak dapat terhubung ke server';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  settings.load(); // lazy load — skip kalau sudah loaded sebelumnya
  load();
});
</script>

<style lang="scss" scoped>
@import '../css/_subpage.scss';

// ── Header action ──────────────────────────────────────────────────────────
.header-action-btn {
  width: 36px; height: 36px; border-radius: 50%; border: none;
  background: var(--acc-dim); color: var(--acc);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0;
  &:active { opacity: 0.7; }
}

// ── Stats mini ─────────────────────────────────────────────────────────────
.stats-mini {
  display: flex; align-items: center;
  margin: 10px 16px 0;
  background: var(--card); border: 1px solid var(--border);
  border-radius: var(--r); padding: 10px 16px;
  gap: 0;
}
.stat-mini-item {
  flex: 1; text-align: center;
}
.stat-mini-val {
  font-size: 16px; font-weight: 800; color: var(--text);
  &--sm { font-size: 12px; }
}
.stat-mini-label {
  font-size: 10px; color: var(--text3); font-weight: 500; margin-top: 2px;
}
.stat-mini-divider {
  width: 1px; height: 30px; background: var(--border); flex-shrink: 0;
}

// ── Filter divider ─────────────────────────────────────────────────────────
.filter-divider {
  width: 1px; height: 20px; background: var(--border2); flex-shrink: 0; margin: 0 2px;
  align-self: center;
}

// ── Card extras ────────────────────────────────────────────────────────────
.stok-badge {
  font-size: 10px; font-weight: 700; border-radius: 6px; padding: 3px 8px;
}
.hj-text {
  font-size: 10px; color: var(--text3); margin-top: 4px; text-align: right;
}

.jenis-chip {
  font-size: 9px; font-weight: 700; border-radius: 4px; padding: 1px 5px;
  &--bahan { background: var(--surface2); color: var(--text3); }
  &--jasa  { background: var(--blue-dim); color: var(--blue); }
}

// ── Sheet ──────────────────────────────────────────────────────────────────
.sheet-wrap {
  background: var(--bg2); border-radius: var(--r2) var(--r2) 0 0;
  padding: 12px 20px calc(24px + var(--safe-bottom)); width: 100%;
}
.item-form-sheet {
  max-height: 90vh; overflow-y: auto; -webkit-overflow-scrolling: touch;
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
  &:disabled { opacity: 0.45; }
}
.del-btn { color: var(--err) !important; border-color: var(--err) !important; background: transparent !important; }
.sheet-confirm {
  flex: 2; border: none; border-radius: var(--r); font-family: var(--font);
  font-size: 14px; font-weight: 700; padding: 14px; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  &:disabled { opacity: 0.45; }
  &:active:not(:disabled) { opacity: 0.82; }
  &--blue  { background: var(--blue);  color: #fff; }
  &--green { background: var(--green); color: #fff; }
}

// ── Form fields ────────────────────────────────────────────────────────────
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
.field-hint {
  font-size: 11px; color: var(--acc); font-weight: 600;
  cursor: pointer; padding: 4px 0;
}

// ── Picker btn ─────────────────────────────────────────────────────────────
.picker-btn {
  display: flex; align-items: center; justify-content: space-between;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 10px 12px;
  font-family: var(--font); width: 100%; cursor: pointer; min-height: 44px; gap: 6px;
  &:active { border-color: var(--acc); }
}
.picker-val         { font-size: 14px; color: var(--text); text-align: left; flex: 1; }
.picker-placeholder { font-size: 14px; color: var(--text3); text-align: left; flex: 1; }
.picker-chevron     { color: var(--text3); flex-shrink: 0; }

// ── Nominal input ──────────────────────────────────────────────────────────
.nominal-wrap {
  display: flex; align-items: center;
  background: var(--surface); border: 1.5px solid var(--border);
  border-radius: var(--r); padding: 0 13px; gap: 8px;
  &:focus-within { border-color: var(--acc); }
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

// ── Stok info (edit only) ──────────────────────────────────────────────────
.stok-info-row {
  display: flex; gap: 8px;
  background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r); padding: 12px 14px; margin-bottom: 14px;
}
.stok-info-item { flex: 1; }
.stok-info-label { font-size: 10px; font-weight: 700; color: var(--text3); text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 3px; }
.stok-info-val   { font-size: 14px; font-weight: 700; color: var(--text); }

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

// ── Konversi Satuan ────────────────────────────────────────────────────────
.konv-section { margin-bottom: 14px; }
.konv-label {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 8px;
}
.konv-hint { font-weight: 400; font-style: italic; text-transform: none; letter-spacing: 0; }
.konv-row {
  display: flex; align-items: center; gap: 6px; margin-bottom: 6px;
}
.konv-eq { font-size: 12px; color: var(--text3); flex-shrink: 0; white-space: nowrap; }
.konv-vol {
  width: 72px; height: 36px; background: var(--surface); border: 1px solid var(--border2);
  border-radius: 8px; color: var(--text); font-family: var(--font);
  font-size: 14px; font-weight: 600; text-align: center; padding: 0 6px; outline: none;
  -moz-appearance: textfield;
  &::-webkit-outer-spin-button, &::-webkit-inner-spin-button { -webkit-appearance: none; }
  &:focus { border-color: var(--acc); }
}
.konv-unit-btn {
  flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 4px;
  background: var(--surface); border: 1px solid var(--border2); border-radius: 8px;
  padding: 8px 10px; font-family: var(--font); font-size: 13px; font-weight: 600;
  color: var(--text); cursor: pointer; height: 36px;
  &:active { border-color: var(--acc); }
}
.konv-clear {
  width: 28px; height: 28px; display: flex; align-items: center; justify-content: center;
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  color: var(--text3); cursor: pointer; flex-shrink: 0;
  &:active { background: var(--surface2); }
}

// ── Stok Action Row ────────────────────────────────────────────────────────
.stok-action-row {
  display: flex; gap: 8px; margin-bottom: 14px;
}
.stok-action-btn {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;
  background: var(--surface); border: 1px solid var(--border2); border-radius: var(--r);
  color: var(--blue); font-family: var(--font); font-size: 13px; font-weight: 600;
  padding: 10px 8px; cursor: pointer;
  &:active { background: var(--surface2); }
}

// ── Opname sheet fields ────────────────────────────────────────────────────
.opname-current {
  font-size: 13px; color: var(--text2);
  background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r); padding: 10px 14px; margin-bottom: 14px;
}

// ── Riwayat sheet ──────────────────────────────────────────────────────────
.riwayat-sheet { max-height: 80vh; overflow-y: auto; }
.riwayat-empty {
  text-align: center; padding: 24px; font-size: 13px; color: var(--text3);
}
.riwayat-summary {
  display: flex; gap: 8px; margin-bottom: 12px;
}
.riwayat-sum-item {
  flex: 1; background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r); padding: 10px 12px;
}
.riwayat-sum-label { font-size: 10px; font-weight: 700; color: var(--text3); text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 3px; }
.riwayat-sum-val   { font-size: 15px; font-weight: 800; }
.riwayat-list { border: 1px solid var(--border); border-radius: var(--r); overflow: hidden; }
.riwayat-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 13px; border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}
.riwayat-row-left { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.riwayat-tipe { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
.riwayat-ket  { font-size: 12px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.riwayat-row-right { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0; }
.riwayat-delta { font-size: 14px; font-weight: 800; }
.riwayat-tgl   { font-size: 11px; color: var(--text3); }
</style>
