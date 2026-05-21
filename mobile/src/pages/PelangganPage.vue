<template>
  <q-page class="sub-page">

    <div class="sub-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="sub-header-center">
        <div class="sub-title">Pelanggan</div>
        <div class="sub-sub">{{ total }} pelanggan</div>
      </div>
      <div style="width:36px;" />
    </div>

    <!-- Search -->
    <div class="search-bar">
      <q-icon name="search" size="18px" style="color:var(--text3); flex-shrink:0;" />
      <input
        v-model="query"
        class="search-input"
        placeholder="Cari nama / telepon…"
        type="search"
      />
    </div>

    <!-- Skeleton -->
    <div v-if="loading" class="list-body">
      <div v-for="i in 8" :key="i" class="skeleton-card">
        <div class="sk-icon skeleton" />
        <div style="flex:1; min-width:0;">
          <div class="sk-line sk-long skeleton" />
          <div class="sk-line sk-tiny skeleton" />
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
      <q-icon name="people" size="44px" class="empty-icon" />
      <div class="empty-title">{{ query ? 'Tidak ditemukan' : 'Belum ada pelanggan' }}</div>
      <div class="empty-sub">{{ query ? 'Coba kata kunci lain' : '' }}</div>
    </div>

    <!-- List -->
    <div v-else class="list-body">
      <div
        v-for="c in filtered"
        :key="c.id"
        class="card-item"
      >
        <div class="card-icon" style="background:var(--blue-dim);">
          <span class="cust-initial">{{ (c.nama || '?').charAt(0).toUpperCase() }}</span>
        </div>
        <div class="card-body">
          <div class="card-title">{{ c.nama }}</div>
          <div class="card-meta">
            <span v-if="c.telp">
              <q-icon name="phone" size="11px" />
              {{ c.telp }}
            </span>
            <span v-if="c.kota" class="dot" style="background:var(--text3);" />
            <span v-if="c.kota">{{ c.kota }}</span>
          </div>
        </div>
        <a
          v-if="c.telp"
          :href="'https://wa.me/62' + c.telp.replace(/^0/, '').replace(/\D/g, '')"
          class="wa-btn"
          target="_blank"
          @click.stop
        >
          <q-icon name="whatsapp" size="18px" />
        </a>
      </div>
    </div>

  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useApi } from 'src/composables/useApi';

const router = useRouter();
const { api } = useApi();

const customers = ref([]);
const loading   = ref(true);
const error     = ref('');
const query     = ref('');

const total    = computed(() => customers.value.length);
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return customers.value;
  return customers.value.filter(c =>
    (c.nama  || '').toLowerCase().includes(q) ||
    (c.telp  || '').includes(q) ||
    (c.kota  || '').toLowerCase().includes(q)
  );
});

async function load() {
  loading.value = true;
  error.value   = '';
  try {
    const data = await api('GET', '/customers');
    customers.value = Array.isArray(data) ? data : [];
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

.cust-initial {
  font-size: 16px;
  font-weight: 800;
  color: var(--blue);
}

.wa-btn {
  width: 36px;
  height: 36px;
  border-radius: var(--r-sm);
  background: var(--green-dim);
  color: var(--green);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  text-decoration: none;
  transition: background 0.15s;
  &:active { background: var(--green); color: #fff; }
}
</style>
