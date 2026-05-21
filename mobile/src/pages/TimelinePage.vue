<template>
  <q-page class="timeline-page">
    <q-pull-to-refresh @refresh="onRefresh" color="red-7">

      <!-- Sticky header -->
      <div class="simple-header">
        <div class="simple-title">Timeline</div>
        <div class="simple-sub">Antrian produksi aktif</div>
      </div>

      <!-- Loading -->
      <div v-if="loading" class="list-body">
        <div v-for="i in 5" :key="i" class="skeleton-card">
          <div class="sk-icon skeleton" />
          <div style="flex:1; min-width:0;">
            <div class="sk-line sk-long skeleton" />
            <div class="sk-line sk-tiny skeleton" />
          </div>
        </div>
      </div>

      <!-- Error -->
      <div v-else-if="error" class="empty-state" style="padding-top:48px;">
        <q-icon name="wifi_off" size="40px" class="empty-icon" />
        <div class="empty-title">Gagal memuat</div>
        <div class="empty-sub">{{ error }}</div>
        <button class="retry-btn" @click="load">Coba Lagi</button>
      </div>

      <!-- Empty -->
      <div v-else-if="grouped.length === 0" class="empty-state" style="padding-top:60px;">
        <q-icon name="schedule" size="44px" class="empty-icon" />
        <div class="empty-title">Antrian kosong</div>
        <div class="empty-sub">Semua order sudah selesai atau belum dikonfirmasi</div>
      </div>

      <!-- Grouped list -->
      <div v-else class="tl-body">
        <div v-for="group in grouped" :key="group.status" class="tl-group">
          <div class="group-header">
            <div class="group-dot" :style="{ background: group.color }" />
            <div class="group-label" :style="{ color: group.color }">{{ group.label }}</div>
            <div class="group-count">{{ group.orders.length }}</div>
          </div>

          <div
            v-for="order in group.orders"
            :key="order.id"
            class="tl-card"
            @click="router.push('/order/' + order.id)"
          >
            <div class="tl-card-left">
              <div class="tl-card-name">{{ order.customer_nama || '—' }}</div>
              <div class="tl-card-meta">
                <span class="tl-type">{{ getType(order.order_type).short }}</span>
                <span class="dot" style="background:var(--text3);" />
                <span class="tl-nomor">{{ order.nomor_order }}</span>
              </div>
            </div>
            <div class="tl-card-right">
              <div
                v-if="order.deadline"
                :class="['tl-deadline', { urgent: deadlineInfo(order.deadline).urgent }]"
              >
                <q-icon name="event" size="11px" />
                {{ deadlineInfo(order.deadline).text }}
              </div>
              <div class="tl-nominal">{{ formatRupiah(order.total_harga) }}</div>
            </div>
          </div>
        </div>
      </div>

    </q-pull-to-refresh>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useApi } from 'src/composables/useApi';
import { getStatus, getType, formatRupiah, formatDeadline } from 'src/composables/useOrderStatus';

const router = useRouter();
const { api } = useApi();

const orders  = ref([]);
const loading = ref(true);
const error   = ref('');

const STAGE_ORDER = [
  'production_done',
  'in_production',
  'ready_for_production',
  'design_approved',
  'design_review',
  'revision_requested',
  'design_in_progress',
  'confirmed',
];

const grouped = computed(() => {
  const map = new Map();
  for (const o of orders.value) {
    if (!map.has(o.status)) map.set(o.status, []);
    map.get(o.status).push(o);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => {
      if (!a.deadline && !b.deadline) return 0;
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return new Date(a.deadline) - new Date(b.deadline);
    });
  }
  return STAGE_ORDER.filter(s => map.has(s)).map(s => {
    const cfg = getStatus(s);
    return { status: s, label: cfg.label, color: cfg.color, orders: map.get(s) };
  });
});

function deadlineInfo(dateStr) {
  return formatDeadline(dateStr) ?? { urgent: false, text: '' };
}

async function load() {
  loading.value = true;
  error.value   = '';
  try {
    const data = await api('GET', '/timeline-orders');
    orders.value = Array.isArray(data) ? data : [];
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

onMounted(load);
</script>

<style lang="scss" scoped>
.timeline-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 80px;
}

.simple-header {
  padding: calc(var(--safe-top) + 20px) 20px 16px;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 10;
}

.simple-title {
  font-size: 24px;
  font-weight: 800;
  color: var(--text);
  letter-spacing: -0.4px;
}

.simple-sub {
  font-size: 12px;
  color: var(--text3);
  margin-top: 2px;
}

.tl-body {
  padding: 12px 16px 100px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.tl-group {}

.group-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  padding: 0 2px;
}

.group-dot  { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.group-label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; flex: 1; }
.group-count {
  font-size: 11px; font-weight: 600; color: var(--text3);
  background: var(--surface); border-radius: 99px; padding: 1px 8px;
}

.tl-card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  margin-bottom: 6px;
  transition: transform 0.15s, background 0.15s;
  &:last-child { margin-bottom: 0; }
  &:active { transform: scale(0.98); background: var(--card2); }
}

.tl-card-left { flex: 1; min-width: 0; }
.tl-card-name {
  font-size: 14px; font-weight: 700; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.tl-card-meta {
  display: flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 11px; color: var(--text3);
}
.tl-type { font-size: 10px; font-weight: 700; background: var(--surface); border-radius: 4px; padding: 1px 5px; color: var(--text3); }
.tl-nomor { font-family: monospace; font-size: 10px; }

.tl-card-right { flex-shrink: 0; text-align: right; }
.tl-deadline {
  display: flex; align-items: center; gap: 3px;
  font-size: 10px; font-weight: 600; color: var(--text3);
  margin-bottom: 4px; justify-content: flex-end;
  &.urgent { color: var(--warn); }
}
.tl-nominal { font-size: 12px; font-weight: 700; color: var(--text); }

.retry-btn {
  margin-top: 10px;
  background: var(--acc-dim); border: 1px solid var(--acc); color: var(--acc);
  border-radius: var(--r-sm); font-family: var(--font); font-size: 13px; font-weight: 600;
  padding: 8px 20px; cursor: pointer;
  &:active { opacity: 0.7; }
}
</style>
