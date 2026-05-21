<template>
  <q-page class="sub-page">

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
        placeholder="Cari produk…"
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
      <q-icon name="storefront" size="44px" class="empty-icon" />
      <div class="empty-title">{{ query ? 'Tidak ditemukan' : 'Belum ada produk' }}</div>
    </div>

    <!-- Grid list -->
    <div v-else class="list-body">
      <div
        v-for="p in filtered"
        :key="p.id"
        class="card-item"
      >
        <div class="card-icon" style="background:var(--purple-dim);">
          <q-icon name="storefront" size="20px" style="color:var(--purple);" />
        </div>
        <div class="card-body">
          <div class="card-title">{{ p.nama }}</div>
          <div class="card-meta">
            <span v-if="p.kategori" class="kategori-chip">{{ p.kategori }}</span>
            <span v-if="p.satuan" class="dot" style="background:var(--text3);" />
            <span v-if="p.satuan">per {{ p.satuan }}</span>
          </div>
        </div>
        <div class="card-right">
          <div class="card-val">{{ formatRupiah(p.harga_jual ?? p.harga) }}</div>
          <div v-if="p.harga_hpp" class="hpp-text">HPP: {{ formatRupiah(p.harga_hpp) }}</div>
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

const products  = ref([]);
const loading   = ref(true);
const error     = ref('');
const query     = ref('');

const total    = computed(() => products.value.length);
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return products.value;
  return products.value.filter(p =>
    (p.nama      || '').toLowerCase().includes(q) ||
    (p.kategori  || '').toLowerCase().includes(q)
  );
});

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

.kategori-chip {
  font-size: 10px;
  font-weight: 600;
  background: var(--purple-dim);
  color: var(--purple);
  border-radius: 4px;
  padding: 1px 5px;
}

.hpp-text {
  font-size: 10px;
  color: var(--text3);
  margin-top: 3px;
}
</style>
