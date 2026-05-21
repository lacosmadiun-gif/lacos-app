<template>
  <q-page class="sub-page">

    <div class="sub-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="sub-header-center">
        <div class="sub-title">Bahan Baku</div>
        <div class="sub-sub">{{ total }} item</div>
      </div>
      <div style="width:36px;" />
    </div>

    <!-- Search -->
    <div class="search-bar">
      <q-icon name="search" size="18px" style="color:var(--text3); flex-shrink:0;" />
      <input
        v-model="query"
        class="search-input"
        placeholder="Cari nama bahan…"
        type="search"
      />
    </div>

    <!-- Filter pills -->
    <div class="filter-bar">
      <button
        v-for="f in stockFilters"
        :key="f.id"
        :class="['filter-pill', { active: activeFilter === f.id }]"
        @click="activeFilter = f.id"
      >{{ f.label }}</button>
    </div>

    <!-- Skeleton -->
    <div v-if="loading" class="list-body">
      <div v-for="i in 6" :key="i" class="skeleton-card">
        <div class="sk-icon skeleton" />
        <div style="flex:1; min-width:0;">
          <div class="sk-line sk-long skeleton" />
          <div class="sk-line sk-tiny skeleton" />
        </div>
        <div style="width:70px; text-align:right;">
          <div class="sk-line skeleton" style="height:13px;" />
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
      <div class="empty-title">{{ query ? 'Tidak ditemukan' : 'Stok kosong' }}</div>
    </div>

    <!-- List -->
    <div v-else class="list-body">
      <div
        v-for="m in filtered"
        :key="m.id"
        class="card-item"
      >
        <div class="card-icon" :style="{ background: stockColor(m.stok_qty, m.stok_min).dim }">
          <q-icon
            name="inventory_2"
            size="20px"
            :style="{ color: stockColor(m.stok_qty, m.stok_min).color }"
          />
        </div>
        <div class="card-body">
          <div class="card-title">{{ m.nama }}</div>
          <div class="card-meta">
            <span>{{ m.stok_qty ?? 0 }} {{ m.satuan || 'pcs' }}</span>
            <span class="dot" style="background:var(--text3);" />
            <span>{{ formatRupiah(m.harga_beli) }}/{{ m.satuan || 'pcs' }}</span>
          </div>
        </div>
        <div class="card-right">
          <div
            class="stok-badge"
            :style="{ background: stockColor(m.stok_qty, m.stok_min).dim, color: stockColor(m.stok_qty, m.stok_min).color }"
          >
            {{ stockLabel(m.stok_qty, m.stok_min) }}
          </div>
        </div>
      </div>
    </div>

  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useApi } from 'src/composables/useApi';
import { formatRupiah } from 'src/composables/useOrderStatus';

const router = useRouter();
const { api } = useApi();

const materials    = ref([]);
const loading      = ref(true);
const error        = ref('');
const query        = ref('');
const activeFilter = ref('semua');

const stockFilters = [
  { id: 'semua',  label: 'Semua' },
  { id: 'rendah', label: '⚠ Stok Rendah' },
  { id: 'habis',  label: '✕ Habis' },
];

const total = computed(() => materials.value.length);

function stockColor(qty, min) {
  const q = Number(qty) || 0;
  const m = Number(min) || 0;
  if (q <= 0)    return { color: 'var(--err)',    dim: 'var(--acc-dim)' };
  if (m && q <= m) return { color: 'var(--warn)', dim: 'var(--warn-dim)' };
  return                { color: 'var(--green)',  dim: 'var(--green-dim)' };
}

function stockLabel(qty, min) {
  const q = Number(qty) || 0;
  const m = Number(min) || 0;
  if (q <= 0)    return 'Habis';
  if (m && q <= m) return 'Rendah';
  return 'Aman';
}

const filtered = computed(() => {
  let list = materials.value;
  const q = query.value.trim().toLowerCase();
  if (q) list = list.filter(m => (m.nama || '').toLowerCase().includes(q));
  if (activeFilter.value === 'habis')  list = list.filter(m => (Number(m.stok_qty) || 0) <= 0);
  if (activeFilter.value === 'rendah') list = list.filter(m => {
    const qty = Number(m.stok_qty) || 0;
    const min = Number(m.stok_min) || 0;
    return qty > 0 && min > 0 && qty <= min;
  });
  return list;
});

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

onMounted(load);
</script>

<style lang="scss" scoped>
@import '../css/_subpage.scss';

.stok-badge {
  font-size: 10px;
  font-weight: 700;
  border-radius: 6px;
  padding: 3px 8px;
}
</style>
