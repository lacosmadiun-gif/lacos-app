<template>
  <q-page class="order-page">
    <q-pull-to-refresh @refresh="onRefresh" color="red-7">

      <!-- Hero -->
      <div class="hero">
        <div class="hero-top">
          <div>
            <div class="hero-title">Order</div>
            <div class="hero-sub">{{ today }}</div>
          </div>
        </div>

        <div class="hero-stats">
          <div class="stat-glass">
            <div class="stat-val">{{ counts.aktif }}</div>
            <div class="stat-label">Aktif</div>
          </div>
          <div class="stat-glass">
            <div class="stat-val">{{ counts.draft }}</div>
            <div class="stat-label">Draft</div>
          </div>
          <div class="stat-glass">
            <div class="stat-val">{{ counts.selesai }}</div>
            <div class="stat-label">Selesai</div>
          </div>
          <div class="stat-glass">
            <div class="stat-val">{{ counts.total }}</div>
            <div class="stat-label">Total</div>
          </div>
        </div>
      </div>

      <!-- Search bar -->
      <div class="order-search">
        <q-icon name="search" size="18px" style="color:var(--text3); flex-shrink:0;" />
        <input
          v-model="query"
          class="search-input"
          placeholder="Cari pelanggan / nomor order…"
          type="search"
        />
        <button v-if="query" class="search-clear" @click="query = ''">
          <q-icon name="close" size="16px" />
        </button>
      </div>

      <!-- Filter -->
      <div class="filter-bar">
        <button
          v-for="f in filters"
          :key="f.id"
          :class="['filter-pill', { active: activeFilter === f.id }]"
          @click="activeFilter = f.id"
        >
          {{ f.label }}
          <span v-if="f.count > 0" class="pill-count">{{ f.count }}</span>
        </button>
      </div>

      <!-- List -->
      <div class="list-body">

        <!-- Skeleton -->
        <template v-if="loading">
          <div v-for="i in 5" :key="i" class="skeleton-card">
            <div class="sk-icon skeleton" />
            <div style="flex:1; min-width:0;">
              <div class="sk-line sk-long skeleton" />
              <div class="sk-line sk-tiny skeleton" />
            </div>
            <div style="text-align:right; flex-shrink:0; width:80px;">
              <div class="sk-line skeleton" style="width:100%; height:11px;" />
              <div class="sk-line sk-tiny skeleton" style="margin-left:auto; width:55%;" />
            </div>
          </div>
        </template>

        <!-- Error -->
        <div v-else-if="error" class="empty-state">
          <q-icon name="wifi_off" size="40px" class="empty-icon" />
          <div class="empty-title">Gagal memuat data</div>
          <div class="empty-sub">{{ error }}</div>
          <button class="retry-btn" @click="load">Coba Lagi</button>
        </div>

        <!-- Empty -->
        <div v-else-if="filtered.length === 0" class="empty-state">
          <q-icon name="assignment" size="40px" class="empty-icon" />
          <div class="empty-title">{{ query ? 'Tidak ditemukan' : 'Tidak ada order' }}</div>
          <div class="empty-sub">{{ query ? 'Coba kata kunci lain' : 'Belum ada order di kategori ini' }}</div>
        </div>

        <!-- Cards -->
        <div
          v-else
          v-for="order in filtered"
          :key="order.id"
          class="card-item"
          @click="openOrder(order)"
        >
          <div class="card-icon" :style="{ background: getStatus(order.status).dim }">
            <q-icon
              :name="getStatus(order.status).icon"
              size="20px"
              :style="{ color: getStatus(order.status).color }"
            />
          </div>

          <div class="card-body">
            <div class="card-title">{{ order.customer_nama || '—' }}</div>
            <div class="card-meta">
              <span class="type-badge">{{ getType(order.order_type).short }}</span>
              <span class="dot" :style="{ background: getStatus(order.status).color }" />
              <span :style="{ color: getStatus(order.status).color, fontSize: '11px', fontWeight: 600 }">
                {{ getStatus(order.status).label }}
              </span>
            </div>
          </div>

          <div class="card-right">
            <div class="card-val">{{ formatRupiah(order.total_harga) }}</div>
            <div
              v-if="order.deadline"
              :class="['deadline-tag', { urgent: deadlineInfo(order.deadline).urgent }]"
            >
              {{ deadlineInfo(order.deadline).text }}
            </div>
          </div>
        </div>

      </div>

    </q-pull-to-refresh>

    <!-- FAB: Buat Order Baru -->
    <q-btn
      fab
      icon="add"
      color="red-8"
      class="order-fab"
      @click="router.push('/order/baru')"
    />

  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useApi } from 'src/composables/useApi';
import {
  getStatus, getType, filterByGroup,
  formatRupiah, formatDeadline,
  isAktif, isDraft, isSelesai,
} from 'src/composables/useOrderStatus';
import { useCountStore } from 'src/stores/counts';

const { api } = useApi();
const router      = useRouter();
const countStore  = useCountStore();

const orders       = ref([]);
const loading      = ref(true);
const error        = ref('');
const activeFilter = ref('semua');
const query        = ref('');

const today = new Date().toLocaleDateString('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long',
});

const counts = computed(() => ({
  total:   orders.value.length,
  aktif:   orders.value.filter(o => isAktif(o.status)).length,
  draft:   orders.value.filter(o => isDraft(o.status)).length,
  selesai: orders.value.filter(o => isSelesai(o.status)).length,
}));

const filters = computed(() => [
  { id: 'semua',   label: 'Semua',   count: 0 },
  { id: 'aktif',   label: 'Aktif',   count: counts.value.aktif },
  { id: 'draft',   label: 'Draft',   count: counts.value.draft },
  { id: 'selesai', label: 'Selesai', count: counts.value.selesai },
  { id: 'batal',   label: 'Batal',   count: 0 },
]);

const byFilter  = computed(() => filterByGroup(orders.value, activeFilter.value));
const filtered  = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return byFilter.value;
  return byFilter.value.filter(o =>
    (o.customer_nama  || '').toLowerCase().includes(q) ||
    (o.nomor_order    || '').toLowerCase().includes(q)
  );
});

function deadlineInfo(dateStr) {
  return formatDeadline(dateStr) ?? { urgent: false, text: '' };
}

async function load() {
  loading.value = true;
  error.value   = '';
  try {
    const data = await api('GET', '/orders');
    orders.value = Array.isArray(data) ? data : [];
    countStore.refresh(); // sinkron badge
  } catch (e) {
    error.value = e.message || 'Tidak dapat terhubung ke server';
  } finally {
    loading.value = false;
  }
}

async function onRefresh(done) {
  await load();
  done();
}

function openOrder(order) {
  router.push('/order/' + order.id);
}

onMounted(load);
</script>

<style lang="scss" scoped>
.order-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 80px;
}

// ── Search ────────────────────────────────────────────────────────────────────
.order-search {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 12px 16px 0;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: 10px 14px;
}

.search-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  font-family: var(--font);
  font-size: 13px;
  color: var(--text);
  &::placeholder { color: var(--text3); }
}

.search-clear {
  background: none;
  border: none;
  color: var(--text3);
  cursor: pointer;
  display: flex;
  align-items: center;
  padding: 2px;
  &:active { color: var(--text); }
}

// ── Pills / badge ─────────────────────────────────────────────────────────────
.pill-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  background: var(--acc);
  color: #fff;
  border-radius: 99px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  margin-left: 4px;
}

.type-badge {
  font-size: 10px;
  font-weight: 700;
  color: var(--text3);
  background: var(--surface);
  border-radius: 4px;
  padding: 1px 5px;
  letter-spacing: 0.2px;
}

.deadline-tag {
  font-size: 10px;
  font-weight: 600;
  color: var(--text3);
  margin-top: 4px;
  &.urgent { color: var(--warn); }
}

.retry-btn {
  margin-top: 10px;
  background: var(--acc-dim);
  border: 1px solid var(--acc);
  color: var(--acc);
  border-radius: var(--r-sm);
  font-family: var(--font);
  font-size: 13px;
  font-weight: 600;
  padding: 8px 20px;
  cursor: pointer;
  &:active { opacity: 0.7; }
}

// ── FAB ───────────────────────────────────────────────────────────────────────
.order-fab {
  position: fixed !important;
  bottom: calc(72px + var(--safe-bottom)) !important;
  right: 18px !important;
  box-shadow: 0 4px 20px rgba(232, 41, 58, 0.4) !important;
}
</style>
