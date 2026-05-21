<template>
  <q-page class="beranda-page">
    <q-pull-to-refresh @refresh="onRefresh" color="red-7">

    <!-- Hero -->
    <div class="hero">
      <div class="hero-top">
        <div>
          <div class="hero-title">Halo, {{ firstName }} 👋</div>
          <div class="hero-sub">{{ today }}</div>
        </div>
      </div>

      <div class="hero-stats">
        <div class="stat-glass">
          <div class="stat-val">{{ counts.aktif }}</div>
          <div class="stat-label">Aktif</div>
        </div>
        <div class="stat-glass">
          <div class="stat-val">{{ counts.deadlineHariIni }}</div>
          <div class="stat-label">Deadline</div>
        </div>
        <div class="stat-glass">
          <div class="stat-val">{{ counts.selesaiHariIni }}</div>
          <div class="stat-label">Selesai Hari Ini</div>
        </div>
      </div>
    </div>

    <div class="list-body">

      <!-- Section: Deadline hari ini -->
      <template v-if="!loading && deadlineToday.length > 0">
        <div class="section-label">
          <q-icon name="alarm" size="14px" style="color:var(--warn); margin-right:5px;" />
          Deadline Hari Ini
        </div>
        <div
          v-for="order in deadlineToday"
          :key="'dl-' + order.id"
          class="card-item"
          @click="router.push('/order/' + order.id)"
        >
          <div class="card-icon" :style="{ background: 'var(--warn-dim)' }">
            <q-icon name="schedule" size="20px" style="color:var(--warn);" />
          </div>
          <div class="card-body">
            <div class="card-title">{{ order.customer_nama || '—' }}</div>
            <div class="card-meta">
              <span class="dot" :style="{ background: getStatus(order.status).color }" />
              <span :style="{ color: getStatus(order.status).color, fontSize:'11px', fontWeight:600 }">
                {{ getStatus(order.status).label }}
              </span>
            </div>
          </div>
          <div class="card-right">
            <div class="card-val">{{ formatRupiah(order.total_harga) }}</div>
          </div>
        </div>
      </template>

      <!-- Section: Order terbaru -->
      <div class="section-label" v-if="!loading">
        <q-icon name="history" size="14px" style="color:var(--text3); margin-right:5px;" />
        Order Terbaru
      </div>

      <!-- Skeleton -->
      <template v-if="loading">
        <div v-for="i in 4" :key="i" class="skeleton-card">
          <div class="sk-icon skeleton" />
          <div style="flex:1; min-width:0;">
            <div class="sk-line sk-long skeleton" />
            <div class="sk-line sk-tiny skeleton" />
          </div>
        </div>
      </template>

      <!-- Empty -->
      <div v-else-if="recentOrders.length === 0" class="empty-state">
        <q-icon name="inbox" size="36px" class="empty-icon" />
        <div class="empty-title">Belum ada order</div>
      </div>

      <!-- Recent orders -->
      <div
        v-else
        v-for="order in recentOrders"
        :key="order.id"
        class="card-item"
        @click="router.push('/order/' + order.id)"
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
            <span :style="{ color: getStatus(order.status).color, fontSize:'11px', fontWeight:600 }">
              {{ getStatus(order.status).label }}
            </span>
          </div>
        </div>
        <div class="card-right">
          <div class="card-val" style="font-size:12px;">{{ formatRupiah(order.total_harga) }}</div>
          <div class="deadline-tag" v-if="order.deadline">
            {{ formatDeadline(order.deadline)?.text }}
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
import { useAuthStore } from 'src/stores/auth';
import { useApi } from 'src/composables/useApi';
import { getStatus, getType, formatRupiah, formatDeadline, isAktif, isSelesai } from 'src/composables/useOrderStatus';

const router  = useRouter();
const auth    = useAuthStore();
const { api } = useApi();

const orders  = ref([]);
const loading = ref(true);

const firstName = computed(() => {
  const nama = auth.nama || auth.email || 'Kamu';
  return nama.split(' ')[0];
});

const today = new Date().toLocaleDateString('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});

const todayStr = new Date().toISOString().slice(0, 10);

const counts = computed(() => {
  const all = orders.value;
  return {
    aktif:         all.filter(o => isAktif(o.status)).length,
    deadlineHariIni: all.filter(o => o.deadline === todayStr && !isSelesai(o.status)).length,
    selesaiHariIni:  all.filter(o => isSelesai(o.status) && o.updated_at?.slice(0, 10) === todayStr).length,
  };
});

const deadlineToday = computed(() =>
  orders.value.filter(o => o.deadline === todayStr && !isSelesai(o.status))
);

const recentOrders = computed(() =>
  [...orders.value]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 8)
);

async function load() {
  loading.value = true;
  try {
    const data = await api('GET', '/orders');
    orders.value = Array.isArray(data) ? data : [];
  } catch { /**/ } finally {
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
.beranda-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 80px;
}


.section-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.6px;
  display: flex;
  align-items: center;
  padding: 4px 0 2px;
}

.type-badge {
  font-size: 10px;
  font-weight: 700;
  color: var(--text3);
  background: var(--surface);
  border-radius: 4px;
  padding: 1px 5px;
}

.deadline-tag {
  font-size: 10px;
  font-weight: 600;
  color: var(--text3);
  margin-top: 4px;
}
</style>
