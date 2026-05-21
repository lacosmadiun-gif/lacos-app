<template>
  <q-layout view="lHh lpr fFf">

    <q-page-container>
      <router-view v-slot="{ Component, route }">
        <transition name="fade" mode="out-in">
          <component :is="Component" :key="route.path" />
        </transition>
      </router-view>
    </q-page-container>

    <q-footer class="bottom-nav">
      <q-tabs
        v-model="activeTab"
        dense
        no-caps
        align="justify"
        active-color="acc"
        indicator-color="transparent"
      >
        <q-tab
          v-for="tab in tabs"
          :key="tab.name"
          :name="tab.name"
          :icon="tab.icon"
          :label="tab.label"
          @click="goTo(tab.to)"
        >
          <q-badge
            v-if="tab.badge > 0"
            color="red-7"
            floating
            rounded
            style="font-size:9px; min-width:16px; padding:2px 4px;"
          >{{ tab.badge > 99 ? '99+' : tab.badge }}</q-badge>
        </q-tab>
      </q-tabs>
    </q-footer>

  </q-layout>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useCountStore } from 'src/stores/counts';

const route  = useRoute();
const router = useRouter();
const counts = useCountStore();

onMounted(() => counts.refresh());

const tabs = computed(() => [
  { name: 'beranda',  icon: 'home',                  label: 'Beranda',  to: '/beranda',  badge: 0 },
  { name: 'order',    icon: 'assignment',             label: 'Order',    to: '/order',    badge: counts.aktifCount },
  { name: 'timeline', icon: 'schedule',               label: 'Timeline', to: '/timeline', badge: 0 },
  { name: 'keuangan', icon: 'account_balance_wallet', label: 'Keuangan', to: '/keuangan', badge: 0 },
  { name: 'lebih',    icon: 'apps',                   label: 'Lebih',    to: '/lebih',    badge: counts.deadlineCount },
]);

const activeTab = ref(route.name || 'beranda');

watch(() => route.name, (name) => {
  if (name) activeTab.value = name;
  // Refresh badge counts saat balik ke tab utama
  if (['beranda', 'order', 'timeline'].includes(name)) counts.refresh();
});

function goTo(path) {
  router.push(path);
}
</script>
