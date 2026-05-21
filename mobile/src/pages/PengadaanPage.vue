<template>
  <q-page class="sub-page">

    <div class="sub-header">
      <button class="back-btn" @click="router.back()">
        <q-icon name="arrow_back_ios_new" size="16px" />
      </button>
      <div class="sub-header-center">
        <div class="sub-title">Pengadaan</div>
        <div class="sub-sub">{{ total }} purchase order</div>
      </div>
      <div style="width:36px;" />
    </div>

    <!-- Filter pills -->
    <div class="filter-bar" style="padding-top:12px;">
      <button
        v-for="f in filters"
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
        <div style="width:80px; text-align:right;">
          <div class="sk-line skeleton" style="height:13px;" />
          <div class="sk-line sk-tiny skeleton" style="margin-left:auto; width:60%;" />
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
      <q-icon name="shopping_cart" size="44px" class="empty-icon" />
      <div class="empty-title">Belum ada pengadaan</div>
    </div>

    <!-- List -->
    <div v-else class="list-body">
      <div
        v-for="p in filtered"
        :key="p.id"
        class="card-item"
      >
        <div class="card-icon" :style="{ background: poColor(p.status).dim }">
          <q-icon
            :name="poIcon(p.status)"
            size="20px"
            :style="{ color: poColor(p.status).color }"
          />
        </div>
        <div class="card-body">
          <div class="card-title">{{ p.suppliers?.nama || p.nomor_purchase || '—' }}</div>
          <div class="card-meta">
            <span class="nomor-chip">{{ p.nomor_purchase }}</span>
            <span class="dot" style="background:var(--text3);" />
            <span>{{ formatDate(p.created_at) }}</span>
          </div>
        </div>
        <div class="card-right">
          <div class="card-val">{{ formatRupiah(p.total_amount) }}</div>
          <div class="po-status-badge" :style="{ color: poColor(p.status).color, background: poColor(p.status).dim }">
            {{ poLabel(p.status) }}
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

const purchases    = ref([]);
const loading      = ref(true);
const error        = ref('');
const activeFilter = ref('semua');

const filters = [
  { id: 'semua',    label: 'Semua' },
  { id: 'draft',    label: 'Draft' },
  { id: 'confirmed',label: 'Confirmed' },
  { id: 'partial',  label: 'Partial' },
  { id: 'closed',   label: 'Closed' },
];

const STATUS_MAP = {
  draft:     { color: 'var(--warn)',   dim: 'var(--warn-dim)',   label: 'Draft',     icon: 'edit_note' },
  confirmed: { color: 'var(--blue)',   dim: 'var(--blue-dim)',   label: 'Confirmed', icon: 'check_circle_outline' },
  partial:   { color: 'var(--orange)', dim: 'var(--orange-dim)', label: 'Partial',   icon: 'hourglass_empty' },
  closed:    { color: 'var(--green)',  dim: 'var(--green-dim)',  label: 'Closed',    icon: 'check_circle' },
};

const total    = computed(() => purchases.value.length);
const filtered = computed(() => {
  if (activeFilter.value === 'semua') return purchases.value;
  return purchases.value.filter(p => p.status === activeFilter.value);
});

function poColor(status) {
  return STATUS_MAP[status] ?? { color: 'var(--text3)', dim: 'var(--surface)' };
}
function poLabel(status) { return STATUS_MAP[status]?.label ?? status; }
function poIcon(status)  { return STATUS_MAP[status]?.icon  ?? 'receipt'; }

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

async function load() {
  loading.value = true;
  error.value   = '';
  try {
    const data = await api('GET', '/purchases');
    purchases.value = Array.isArray(data) ? data : [];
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

.nomor-chip {
  font-size: 10px;
  font-family: monospace;
  background: var(--surface);
  border-radius: 4px;
  padding: 1px 5px;
  color: var(--text3);
}

.po-status-badge {
  font-size: 10px;
  font-weight: 700;
  border-radius: 6px;
  padding: 2px 6px;
  margin-top: 4px;
  text-align: center;
}
</style>
