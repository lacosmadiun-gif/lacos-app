import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

const AKTIF_STATUSES = [
  'confirmed', 'design_in_progress', 'design_review', 'revision_requested',
  'design_approved', 'ready_for_production', 'in_production', 'production_done',
];

export const useCountStore = defineStore('counts', () => {
  const orders  = ref([]);
  const loaded  = ref(false);
  const todayStr = new Date().toISOString().slice(0, 10);

  const aktifCount = computed(() =>
    orders.value.filter(o => AKTIF_STATUSES.includes(o.status)).length
  );

  const deadlineCount = computed(() =>
    orders.value.filter(o =>
      o.deadline === todayStr && !['done', 'cancelled'].includes(o.status)
    ).length
  );

  async function refresh() {
    try {
      const res = await fetch(WORKER_URL + '/orders', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        orders.value = Array.isArray(data) ? data : [];
        loaded.value = true;
      }
    } catch { /* silent fail — badge tidak kritis */ }
  }

  return { aktifCount, deadlineCount, loaded, refresh };
});
