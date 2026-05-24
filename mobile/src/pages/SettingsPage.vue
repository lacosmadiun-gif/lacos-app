<template>
  <q-page class="settings-page">

    <!-- Header -->
    <div class="page-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back" size="20px" />
      </button>
      <div class="header-title">Settings</div>
    </div>

    <!-- Loading skeleton -->
    <div v-if="loading" class="loading-wrap">
      <q-spinner color="var(--acc)" size="28px" />
    </div>

    <template v-else>

      <!-- Pengaturan Harga -->
      <div class="section-block">
        <div class="section-title">Pengaturan Harga</div>

        <div class="set-group-label">Harga Beli ke Harga Jual</div>

        <div class="set-row">
          <div class="set-row-info">
            <div class="set-row-label">Price Margin</div>
            <div class="set-row-desc">% markup harga beli ke harga jual</div>
          </div>
          <div class="set-row-input">
            <input
              v-model.number="form.margin"
              type="number"
              class="set-input"
              min="0"
              max="100"
              @change="autoSave"
            />
            <span class="set-unit">%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <div class="set-row-label">Pembulatan</div>
            <div class="set-row-desc">Pembulatan harga jual ke kelipatan</div>
          </div>
          <input
            v-model.number="form.pembulatan"
            type="number"
            class="set-input"
            min="1"
            @change="autoSave"
          />
        </div>

        <div class="set-group-label" style="margin-top: 18px">Margin Jual Produk</div>

        <div class="set-row">
          <div class="set-row-info">
            <div class="set-row-label">Margin #1</div>
            <div class="set-row-desc">Margin terendah</div>
          </div>
          <div class="set-row-input">
            <input
              v-model.number="form.margin1"
              type="number"
              class="set-input"
              min="0"
              max="99"
              @change="autoSave"
            />
            <span class="set-unit">%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <div class="set-row-label">Margin #2</div>
            <div class="set-row-desc">Margin standar</div>
          </div>
          <div class="set-row-input">
            <input
              v-model.number="form.margin2"
              type="number"
              class="set-input"
              min="0"
              max="99"
              @change="autoSave"
            />
            <span class="set-unit">%</span>
          </div>
        </div>

        <div class="set-row set-row--last">
          <div class="set-row-info">
            <div class="set-row-label">Margin #3</div>
            <div class="set-row-desc">Margin tertinggi — default harga produk</div>
          </div>
          <div class="set-row-input">
            <input
              v-model.number="form.margin3"
              type="number"
              class="set-input"
              min="0"
              max="99"
              @change="autoSave"
            />
            <span class="set-unit set-unit--acc">%</span>
          </div>
        </div>

        <!-- Save feedback -->
        <div class="save-feedback" :class="{ 'save-feedback--show': saveMsg }">
          <q-icon name="check_circle" size="14px" style="color: var(--green)" />
          {{ saveMsg }}
        </div>
      </div>

      <!-- Preview kalkulasi -->
      <div class="section-block">
        <div class="section-title">Preview</div>
        <div class="preview-desc">Contoh harga jual dari harga beli Rp 10.000</div>
        <div class="preview-row">
          <span class="preview-label">Harga beli</span>
          <span class="preview-val">{{ _fmt(10000) }}</span>
        </div>
        <div class="preview-row">
          <span class="preview-label">Harga jual (margin {{ form.margin }}%)</span>
          <span class="preview-val preview-val--acc">{{ _fmt(previewHJ) }}</span>
        </div>
        <div class="preview-divider" />
        <div class="preview-desc" style="margin-top: 4px">Contoh harga jual produk dari HPP Rp 50.000</div>
        <div class="preview-row">
          <span class="preview-label">Margin #1 ({{ form.margin1 }}%)</span>
          <span class="preview-val">{{ _fmt(previewM1) }}</span>
        </div>
        <div class="preview-row">
          <span class="preview-label">Margin #2 ({{ form.margin2 }}%)</span>
          <span class="preview-val">{{ _fmt(previewM2) }}</span>
        </div>
        <div class="preview-row">
          <span class="preview-label">Margin #3 ({{ form.margin3 }}%) — default</span>
          <span class="preview-val preview-val--acc">{{ _fmt(previewM3) }}</span>
        </div>
      </div>

      <!-- Info Akun -->
      <div class="section-block">
        <div class="section-title">Akun</div>
        <div class="info-row">
          <span class="info-label">Email</span>
          <span class="info-val">{{ auth.email || '—' }}</span>
        </div>
        <div class="info-row">
          <span class="info-label">Nama</span>
          <span class="info-val">{{ auth.nama || '—' }}</span>
        </div>
        <div class="info-row">
          <span class="info-label">Role</span>
          <span class="info-val">{{ roleLabel }}</span>
        </div>
        <div class="info-row info-row--last">
          <span class="info-label">Auth</span>
          <span class="info-chip">httpOnly Cookie</span>
        </div>
      </div>

      <!-- App info -->
      <div class="app-info">
        <span class="app-version-text">Lacos Mobile v0.1.0</span>
      </div>

    </template>

  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from 'src/stores/auth';
import { useSettingsStore } from 'src/stores/settings';

const router   = useRouter();
const auth     = useAuthStore();
const settings = useSettingsStore();

const loading = ref(true);
const saveMsg = ref('');
let   saveTimer  = null;
let   msgTimer   = null;

const form = reactive({
  margin:     20,
  pembulatan: 1,
  margin1:    30,
  margin2:    40,
  margin3:    50,
});

const roleLabel = computed(() => {
  const map = {
    admin:    'Administrator',
    owner:    'Owner',
    cs:       'Customer Service',
    produksi: 'Produksi',
    design:   'Designer',
    keuangan: 'Keuangan',
  };
  return map[auth.role] || auth.role || 'Staff';
});

// Preview harga jual bahan baku (dari harga beli 10.000)
const previewHJ = computed(() => {
  const mg = form.margin;
  const pb = form.pembulatan;
  if (mg >= 100) return 0;
  const raw = 10000 / (1 - mg / 100);
  return pb <= 1 ? Math.ceil(raw) : Math.ceil(raw / pb) * pb;
});

// Preview harga jual produk dari HPP 50.000
const previewM1 = computed(() => _calcMargin(50000, form.margin1));
const previewM2 = computed(() => _calcMargin(50000, form.margin2));
const previewM3 = computed(() => _calcMargin(50000, form.margin3));

function _calcMargin(hpp, pct) {
  if (pct >= 100) return hpp;
  return Math.ceil(hpp / (1 - pct / 100));
}

function _fmt(n) {
  if (!n || isNaN(n)) return 'Rp 0';
  return 'Rp ' + Math.round(n).toLocaleString('id-ID');
}

function autoSave() {
  // Debounce: tunggu 600ms setelah terakhir diubah
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await settings.save({ ...form });
    clearTimeout(msgTimer);
    saveMsg.value = 'Tersimpan';
    msgTimer = setTimeout(() => { saveMsg.value = ''; }, 2000);
  }, 600);
}

onMounted(async () => {
  // Force reload dari API tiap buka halaman ini
  settings.loaded = false;
  await settings.load();
  form.margin     = settings.margin;
  form.pembulatan = settings.pembulatan;
  form.margin1    = settings.margin1;
  form.margin2    = settings.margin2;
  form.margin3    = settings.margin3;
  loading.value   = false;
});
</script>

<style lang="scss" scoped>
.settings-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 80px;
}

// Header
.page-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: calc(var(--safe-top) + 16px) 16px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
  position: sticky;
  top: 0;
  z-index: 10;
}

.back-btn {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--text2);
  flex-shrink: 0;
  &:active { background: var(--card2); }
}

.header-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--text);
}

// Loading
.loading-wrap {
  display: flex;
  justify-content: center;
  padding-top: 60px;
}

// Section blocks
.section-block {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  margin: 16px 16px 0;
  padding: 16px;
}

.section-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.6px;
  margin-bottom: 14px;
}

// Setting group label
.set-group-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text3);
  margin-bottom: 10px;
}

// Setting rows
.set-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid var(--border);
  &--last { border-bottom: none; }
}

.set-row-info {
  flex: 1;
  min-width: 0;
}

.set-row-label {
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
}

.set-row-desc {
  font-size: 11px;
  color: var(--text3);
  margin-top: 2px;
}

.set-row-input {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.set-input {
  width: 64px;
  height: 36px;
  background: var(--surface);
  border: 1px solid var(--border2);
  border-radius: 8px;
  color: var(--text);
  font-family: var(--font);
  font-size: 14px;
  font-weight: 600;
  text-align: center;
  padding: 0 6px;
  outline: none;
  -moz-appearance: textfield;
  &::-webkit-outer-spin-button,
  &::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
  &:focus { border-color: var(--acc); }
}

.set-unit {
  font-size: 13px;
  font-weight: 600;
  color: var(--text3);
  &--acc { color: var(--acc); }
}

// Save feedback
.save-feedback {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--green);
  font-weight: 500;
  margin-top: 10px;
  opacity: 0;
  transition: opacity 0.2s;
  &--show { opacity: 1; }
}

// Preview
.preview-desc {
  font-size: 11px;
  color: var(--text3);
  margin-bottom: 8px;
}

.preview-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 0;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}

.preview-label {
  font-size: 13px;
  color: var(--text2);
}

.preview-val {
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
  &--acc { color: var(--acc); }
}

.preview-divider {
  height: 1px;
  background: var(--border);
  margin: 12px 0;
}

// Info akun
.info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  &--last { border-bottom: none; }
}

.info-label {
  font-size: 13px;
  color: var(--text2);
}

.info-val {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  text-align: right;
  max-width: 60%;
  word-break: break-all;
}

.info-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--text3);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 3px 8px;
}

// App info
.app-info {
  display: flex;
  justify-content: center;
  padding: 20px 16px 0;
}

.app-version-text {
  font-size: 11px;
  color: var(--text3);
}
</style>
