<template>
  <q-page class="sub-page">

    <!-- Header -->
    <div class="sub-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="sub-header-center">
        <div class="sub-title">Produk</div>
        <div class="sub-sub">{{ total }} produk</div>
      </div>
      <div style="width:36px;" />
    </div>

    <!-- Search -->
    <div class="search-bar">
      <q-icon name="search" size="18px" style="color:var(--text3); flex-shrink:0;" />
      <input
        v-model="query"
        class="search-input"
        placeholder="Cari produk, kategori…"
        type="search"
      />
    </div>

    <!-- Skeleton -->
    <div v-if="loading" class="list-body">
      <div v-for="i in 6" :key="i" class="skeleton-card">
        <div class="sk-icon skeleton" />
        <div style="flex:1; min-width:0;">
          <div class="sk-line sk-long skeleton" />
          <div class="sk-line sk-tiny skeleton" />
        </div>
        <div style="width:80px; text-align:right;">
          <div class="sk-line skeleton" style="height:13px; width:100%;" />
          <div class="sk-line skeleton" style="height:10px; width:70%; margin-top:6px;" />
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
      <q-icon name="storefront" size="44px" class="empty-icon" />
      <div class="empty-title">{{ query ? 'Tidak ditemukan' : 'Belum ada produk' }}</div>
      <div v-if="!query" class="empty-sub">Hitung HPP di Kalkulator lalu simpan sebagai produk</div>
    </div>

    <!-- List -->
    <div v-else class="list-body">
      <div
        v-for="p in filtered"
        :key="p.id"
        class="card-item"
        @click="openDetail(p)"
      >
        <div class="card-icon" style="background:var(--purple-dim);">
          <q-icon name="storefront" size="20px" style="color:var(--purple);" />
        </div>
        <div class="card-body">
          <div class="card-title">{{ p.nama }}</div>
          <div class="card-meta">
            <span v-if="p.kategori" class="kategori-chip">{{ p.kategori }}</span>
            <span v-if="p.kategori" class="dot" style="background:var(--text3);" />
            <span>{{ (p.items || []).length }} bahan</span>
            <template v-if="p.lebar && p.tinggi">
              <span class="dot" style="background:var(--text3);" />
              <span>{{ p.lebar }}×{{ p.tinggi }}m</span>
            </template>
          </div>
        </div>
        <div class="card-right">
          <div class="card-val" style="color:var(--acc)">{{ formatRupiah(p.harga_jual) }}</div>
          <div class="hpp-text">HPP {{ formatRupiah(Math.round(p.hpp)) }}</div>
        </div>
      </div>
    </div>

    <!-- ══════════════════════════════════════════════════════════
         SHEET: Detail Produk
    ═══════════════════════════════════════════════════════════ -->
    <q-dialog v-model="detailOpen" position="bottom">
      <div class="sheet-wrap detail-sheet" v-if="selectedProd">
        <div class="sheet-handle" />

        <!-- Nama + kategori -->
        <div class="prod-header">
          <div class="prod-nama">{{ selectedProd.nama }}</div>
          <span v-if="selectedProd.kategori" class="kategori-chip kategori-chip--lg">{{ selectedProd.kategori }}</span>
        </div>

        <!-- Foto (kalau ada) -->
        <div v-if="parseFotos(selectedProd.foto_url).length" class="prod-fotos">
          <img
            v-for="(url, i) in parseFotos(selectedProd.foto_url)"
            :key="i"
            :src="url"
            class="prod-foto-img"
          />
        </div>

        <!-- Stats tiles -->
        <div class="prod-stats">
          <div class="prod-stat-tile">
            <div class="prod-stat-label">HPP</div>
            <div class="prod-stat-val">{{ formatRupiah(Math.round(selectedProd.hpp)) }}</div>
          </div>
          <div class="prod-stat-tile prod-stat-tile--acc">
            <div class="prod-stat-label">Harga Jual</div>
            <div class="prod-stat-val" style="color:var(--acc)">{{ formatRupiah(selectedProd.harga_jual) }}</div>
          </div>
          <div class="prod-stat-tile">
            <div class="prod-stat-label">Margin</div>
            <div class="prod-stat-val" style="color:var(--green)">{{ marginPct(selectedProd) }}%</div>
          </div>
        </div>

        <!-- Info row -->
        <div class="prod-info-row">
          <template v-if="selectedProd.lebar && selectedProd.tinggi">
            <div class="prod-info-item">
              <div class="prod-info-label">Dimensi</div>
              <div class="prod-info-val">{{ selectedProd.lebar }}×{{ selectedProd.tinggi }} m</div>
            </div>
          </template>
          <div class="prod-info-item">
            <div class="prod-info-label">Satuan</div>
            <div class="prod-info-val">{{ selectedProd.satuan || 'pcs' }}</div>
          </div>
          <div class="prod-info-item">
            <div class="prod-info-label">Jml Bahan</div>
            <div class="prod-info-val">{{ (selectedProd.items || []).length }}</div>
          </div>
          <div class="prod-info-item">
            <div class="prod-info-label">Diperbarui</div>
            <div class="prod-info-val">{{ fmtDate(selectedProd.updated_at || selectedProd.created_at) }}</div>
          </div>
        </div>

        <!-- Bahan list (collapsible) -->
        <button class="bahan-toggle" @click="bahanOpen = !bahanOpen">
          <span>Daftar Bahan ({{ (selectedProd.items || []).length }})</span>
          <q-icon :name="bahanOpen ? 'expand_less' : 'expand_more'" size="18px" />
        </button>
        <div v-if="bahanOpen && selectedProd.items?.length" class="bahan-list">
          <div v-for="(it, i) in selectedProd.items" :key="i" class="bahan-row-item">
            <div class="bahan-row-nama">{{ it.nama || '—' }}</div>
            <div class="bahan-row-right">
              <span class="bahan-row-qty">{{ formatQty(it.qty) }} {{ it.satuan }}</span>
              <span class="bahan-row-cost">{{ formatRupiah(it.snap_prop ?? (it.qty * it.harga)) }}</span>
            </div>
          </div>
        </div>
        <div v-if="bahanOpen && !(selectedProd.items?.length)" class="bahan-empty">
          Tidak ada data bahan
        </div>

        <!-- Actions -->
        <div class="prod-actions">
          <button class="prod-btn prod-btn--info" @click="openEdit(selectedProd)">
            <q-icon name="edit_note" size="16px" />
            Edit Info
          </button>
          <button class="prod-btn prod-btn--edit" @click="goEditBahan(selectedProd)">
            <q-icon name="edit" size="16px" />
            Edit Bahan
          </button>
        </div>
        <button class="prod-del-btn" :disabled="deleting" @click="doDelete(selectedProd)">
          <q-spinner v-if="deleting" size="14px" />
          <q-icon v-else name="delete_outline" size="16px" />
          Hapus Produk
        </button>
      </div>
    </q-dialog>

    <!-- ══════════════════════════════════════════════════════════
         SHEET: Edit Info Produk
    ═══════════════════════════════════════════════════════════ -->
    <q-dialog v-model="editOpen" position="bottom">
      <div class="sheet-wrap">
        <div class="sheet-handle" />
        <div class="sheet-title">Edit Info Produk</div>

        <div class="field">
          <label class="field-label">Nama Produk <span class="req">*</span></label>
          <input v-model="editForm.nama" class="field-input" placeholder="Nama produk…" />
        </div>

        <div class="field">
          <label class="field-label">Kategori</label>
          <input v-model="editForm.kategori" class="field-input" placeholder="Misal: Banner, Neon Box…" />
        </div>

        <div class="field">
          <label class="field-label">Harga Jual (Rp)</label>
          <div class="nominal-wrap">
            <span class="nominal-prefix">Rp</span>
            <input
              v-model.number="editForm.harga_jual"
              class="nominal-input"
              type="number"
              inputmode="numeric"
              placeholder="0"
            />
          </div>
        </div>

        <!-- Foto -->
        <div class="field">
          <label class="field-label">Foto Produk</label>
          <div v-if="editForm.foto_urls.length" class="foto-list">
            <div v-for="(url, i) in editForm.foto_urls" :key="i" class="foto-item">
              <img :src="url" class="foto-thumb" />
              <button class="foto-del" @click="removeFoto(i)">
                <q-icon name="close" size="14px" />
              </button>
            </div>
          </div>
          <label class="foto-add-btn">
            <q-spinner v-if="editUploading" size="16px" color="var(--acc)" />
            <template v-else>
              <q-icon name="add_photo_alternate" size="18px" />
              Tambah Foto
            </template>
            <input type="file" accept="image/*" style="display:none" :disabled="editUploading" @change="pickFoto" />
          </label>
        </div>

        <div class="sheet-actions">
          <button class="sheet-cancel" @click="editOpen = false">Batal</button>
          <button
            class="sheet-confirm sheet-confirm--blue"
            :disabled="!editForm.nama.trim() || editSaving || editUploading"
            @click="doSaveEdit"
          >
            <q-spinner v-if="editSaving" size="14px" />
            <template v-else>Simpan</template>
          </button>
        </div>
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

const router  = useRouter();
const $q      = useQuasar();
const { api } = useApi();

// ── Data ──────────────────────────────────────────────────────────────────────
const products  = ref([]);
const loading   = ref(true);
const error     = ref('');
const query     = ref('');

// ── Computed ──────────────────────────────────────────────────────────────────
const total = computed(() => products.value.length);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return products.value;
  return products.value.filter(p =>
    (p.nama     || '').toLowerCase().includes(q) ||
    (p.kategori || '').toLowerCase().includes(q),
  );
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function marginPct(p) {
  const hpp = Number(p.hpp) || 0;
  const hj  = Number(p.harga_jual) || 0;
  if (!hj || hj <= hpp) return '0';
  return ((hj - hpp) / hj * 100).toFixed(1);
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' });
}

function formatQty(n) {
  if (n == null) return 0;
  const num = Number(n);
  return Number.isInteger(num) ? num : parseFloat(num.toFixed(4));
}

// ── Detail sheet ──────────────────────────────────────────────────────────────
const detailOpen    = ref(false);
const selectedProd  = ref(null);
const bahanOpen     = ref(false);
const deleting      = ref(false);

function openDetail(p) {
  selectedProd.value = p;
  bahanOpen.value    = false;
  detailOpen.value   = true;
}

function goEditBahan(p) {
  detailOpen.value = false;
  // Pass prodId via route state (history.state) — diambil di KalkulatorPage onMounted
  router.push({ path: '/kalkulator', state: { prodId: p.id } });
}

async function doDelete(p) {
  if (deleting.value) return;
  deleting.value = true;
  try {
    await api('DELETE', `/products/${p.id}`);
    products.value  = products.value.filter(x => x.id !== p.id);
    detailOpen.value = false;
    $q.notify({ type: 'positive', message: 'Produk dihapus', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal menghapus', position: 'top', timeout: 3000 });
  } finally {
    deleting.value = false;
  }
}

// ── Edit Info sheet ───────────────────────────────────────────────────────────
const editOpen      = ref(false);
const editSaving    = ref(false);
const editUploading = ref(false);
const editForm      = reactive({ nama: '', kategori: '', harga_jual: '', foto_urls: [] });

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

function parseFotos(fotoUrl) {
  if (!fotoUrl) return [];
  try { const a = JSON.parse(fotoUrl); return Array.isArray(a) ? a : [fotoUrl]; }
  catch { return [fotoUrl]; }
}

function openEdit(p) {
  editForm.nama      = p.nama       || '';
  editForm.kategori  = p.kategori   || '';
  editForm.harga_jual = p.harga_jual || '';
  editForm.foto_urls  = parseFotos(p.foto_url);
  editOpen.value = true;
}

async function pickFoto(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  editUploading.value = true;
  try {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', 'products');
    const res  = await fetch(WORKER_URL + '/media/upload', { method: 'POST', credentials: 'include', body: fd });
    const data = await res.json();
    if (data?.url) editForm.foto_urls.push(data.url);
  } catch (e) {
    $q.notify({ type: 'negative', message: 'Gagal upload foto', position: 'top', timeout: 3000 });
  } finally {
    editUploading.value = false;
    event.target.value = '';
  }
}

function removeFoto(idx) {
  editForm.foto_urls.splice(idx, 1);
}

async function doSaveEdit() {
  if (!editForm.nama.trim() || editSaving.value) return;
  editSaving.value = true;
  try {
    const fotos     = editForm.foto_urls;
    const foto_url  = fotos.length === 0 ? null
      : fotos.length === 1 ? fotos[0]
      : JSON.stringify(fotos);
    const payload = {
      nama:       editForm.nama.trim(),
      kategori:   editForm.kategori.trim() || null,
      harga_jual: Number(editForm.harga_jual) || 0,
      foto_url,
    };
    await api('PUT', `/products/${selectedProd.value.id}`, payload);
    // Update data lokal
    const idx = products.value.findIndex(p => p.id === selectedProd.value.id);
    if (idx !== -1) Object.assign(products.value[idx], payload);
    Object.assign(selectedProd.value, payload);
    editOpen.value = false;
    $q.notify({ type: 'positive', message: 'Produk diperbarui', position: 'top', timeout: 2000 });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message || 'Gagal menyimpan', position: 'top', timeout: 3000 });
  } finally {
    editSaving.value = false;
  }
}

// ── Load ──────────────────────────────────────────────────────────────────────
async function load() {
  loading.value = true;
  error.value   = '';
  try {
    const data = await api('GET', '/products');
    products.value = Array.isArray(data) ? data : [];
  } catch (e) {
    error.value = e.message || 'Tidak dapat terhubung ke server';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style lang="scss" scoped>
@import '../css/_subpage.scss';

// ── Card ───────────────────────────────────────────────────────────────────
.kategori-chip {
  font-size: 10px; font-weight: 600;
  background: var(--purple-dim); color: var(--purple);
  border-radius: 4px; padding: 1px 5px;
}
.hpp-text {
  font-size: 10px; color: var(--text3); margin-top: 4px; text-align: right;
}

// ── Sheet ──────────────────────────────────────────────────────────────────
.sheet-wrap {
  background: var(--bg2); border-radius: var(--r2) var(--r2) 0 0;
  padding: 12px 20px calc(24px + var(--safe-bottom)); width: 100%;
}
.detail-sheet {
  max-height: 88vh; overflow-y: auto; -webkit-overflow-scrolling: touch;
}
.sheet-handle {
  width: 40px; height: 4px; background: var(--border2);
  border-radius: 99px; margin: 0 auto 20px;
}

// ── Prod header ────────────────────────────────────────────────────────────
.prod-header {
  display: flex; align-items: flex-start; gap: 8px; margin-bottom: 14px; flex-wrap: wrap;
}
.prod-nama {
  font-size: 18px; font-weight: 800; color: var(--text); flex: 1; line-height: 1.3;
}
.kategori-chip--lg {
  font-size: 11px; padding: 3px 9px; border-radius: 6px; flex-shrink: 0; margin-top: 3px;
}

// ── Foto produk (detail view) ──────────────────────────────────────────────
.prod-fotos {
  display: flex; gap: 8px; overflow-x: auto; margin-bottom: 12px;
  padding-bottom: 2px; -webkit-overflow-scrolling: touch;
}
.prod-foto-img {
  height: 120px; min-width: 120px; object-fit: cover;
  border-radius: var(--r); border: 1px solid var(--border); flex-shrink: 0;
}

// ── Stats tiles ────────────────────────────────────────────────────────────
.prod-stats {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px;
}
.prod-stat-tile {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r); padding: 10px 12px;
}
.prod-stat-label {
  font-size: 10px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 4px;
}
.prod-stat-val { font-size: 13px; font-weight: 800; color: var(--text); }

// ── Info row ───────────────────────────────────────────────────────────────
.prod-info-row {
  display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px;
}
.prod-info-item {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r-sm); padding: 8px 12px;
  flex: 1; min-width: 80px;
}
.prod-info-label {
  font-size: 10px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 2px;
}
.prod-info-val { font-size: 12px; font-weight: 600; color: var(--text); }

// ── Bahan list ─────────────────────────────────────────────────────────────
.bahan-toggle {
  display: flex; align-items: center; justify-content: space-between;
  width: 100%; background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--r-sm); padding: 10px 14px;
  font-family: var(--font); font-size: 12px; font-weight: 700;
  color: var(--text2); cursor: pointer; margin-bottom: 6px;
  text-transform: uppercase; letter-spacing: 0.4px;
  &:active { background: var(--surface2); }
}

.bahan-list {
  border: 1px solid var(--border); border-radius: var(--r);
  overflow: hidden; margin-bottom: 14px;
}
.bahan-row-item {
  display: flex; align-items: center; justify-content: space-between;
  padding: 9px 13px; border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}
.bahan-row-nama { font-size: 13px; font-weight: 500; color: var(--text); flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bahan-row-right { display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; gap: 2px; }
.bahan-row-qty  { font-size: 11px; color: var(--text3); }
.bahan-row-cost { font-size: 12px; font-weight: 700; color: var(--text); }

.bahan-empty {
  font-size: 12px; color: var(--text3); text-align: center;
  padding: 16px; margin-bottom: 14px;
}

// ── Prod actions ───────────────────────────────────────────────────────────
.prod-actions { display: flex; gap: 10px; margin-top: 4px; }
.prod-btn {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 7px;
  border-radius: var(--r); font-family: var(--font); font-size: 14px; font-weight: 700;
  padding: 14px; cursor: pointer; border: none;
  &:disabled { opacity: 0.45; }
  &:active:not(:disabled) { opacity: 0.82; }
  &--info { background: var(--surface); border: 1px solid var(--border2); color: var(--blue); flex: 1; }
  &--edit { background: var(--acc); color: #fff; flex: 1; }
}
.prod-del-btn {
  width: 100%; display: flex; align-items: center; justify-content: center; gap: 7px;
  margin-top: 8px; background: transparent; border: 1px solid var(--border2);
  border-radius: var(--r); color: var(--err); font-family: var(--font);
  font-size: 13px; font-weight: 600; padding: 12px; cursor: pointer;
  &:disabled { opacity: 0.45; }
  &:active:not(:disabled) { background: var(--surface); }
}

// ── Edit Info sheet fields ──────────────────────────────────────────────────
.field { margin-bottom: 14px; display: flex; flex-direction: column; gap: 6px; }
.field-label {
  font-size: 11px; font-weight: 700; color: var(--text3);
  text-transform: uppercase; letter-spacing: 0.4px;
}
.req { color: var(--err); }
.field-input {
  background: var(--surface); border: 1px solid var(--border2);
  border-radius: var(--r); padding: 12px 14px;
  font-family: var(--font); font-size: 14px; color: var(--text); outline: none;
  &::placeholder { color: var(--text3); }
  &:focus { border-color: var(--acc); }
}
.nominal-wrap {
  display: flex; align-items: center; background: var(--surface);
  border: 1px solid var(--border2); border-radius: var(--r); overflow: hidden;
}
.nominal-prefix {
  padding: 0 12px; font-size: 14px; font-weight: 700; color: var(--text3);
  border-right: 1px solid var(--border);
  align-self: stretch; display: flex; align-items: center;
}
.nominal-input {
  flex: 1; background: transparent; border: none; outline: none;
  font-family: var(--font); font-size: 14px; font-weight: 600;
  color: var(--text); padding: 12px 14px;
  -moz-appearance: textfield;
  &::-webkit-outer-spin-button, &::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
}
.sheet-actions { display: flex; gap: 10px; margin-top: 8px; }
.sheet-cancel {
  background: var(--surface); border: 1px solid var(--border2); color: var(--text2);
  border-radius: var(--r); font-family: var(--font); font-size: 14px; font-weight: 700;
  padding: 14px; flex: 1; cursor: pointer;
  &:active { background: var(--surface2); }
}
// Foto produk
.foto-list {
  display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;
}
.foto-item {
  position: relative; width: 80px; height: 80px;
}
.foto-thumb {
  width: 80px; height: 80px; object-fit: cover;
  border-radius: var(--r); border: 1px solid var(--border);
}
.foto-del {
  position: absolute; top: -6px; right: -6px;
  width: 20px; height: 20px; border-radius: 50%;
  background: var(--err); border: none; color: #fff;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
}
.foto-add-btn {
  display: flex; align-items: center; gap: 8px;
  background: var(--surface); border: 1.5px dashed var(--border2);
  border-radius: var(--r); padding: 12px 16px;
  font-family: var(--font); font-size: 13px; font-weight: 600;
  color: var(--acc); cursor: pointer; width: 100%;
  &:active { background: var(--acc-dim); }
}
.sheet-confirm {
  border: none; border-radius: var(--r); font-family: var(--font);
  font-size: 14px; font-weight: 700; padding: 14px; flex: 2; cursor: pointer;
  display: flex; align-items: center; justify-content: center; gap: 8px;
  &:disabled { opacity: 0.45; cursor: not-allowed; }
  &--blue { background: var(--blue); color: #fff; }
}
</style>
