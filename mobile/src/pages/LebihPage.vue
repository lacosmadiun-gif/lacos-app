<template>
  <q-page class="lebih-page">

    <!-- Profile section — langsung konten, tanpa header -->
    <div class="profile-section">
      <div class="avatar">{{ initial }}</div>
      <div class="profile-info">
        <div class="profile-name">{{ auth.nama || auth.email }}</div>
        <div class="profile-role">{{ roleLabel }}</div>
      </div>
    </div>

    <!-- Menu grid -->
    <div class="menu-section">
      <div class="menu-label">Menu</div>
      <div class="menu-grid">
        <div
          v-for="item in menuItems"
          :key="item.label"
          class="menu-item"
          :class="{ 'menu-item--soon': !item.to }"
          @click="item.to ? router.push(item.to) : null"
        >
          <div class="menu-icon" :style="item.to ? { background: 'var(--acc-dim)' } : {}">
            <q-icon
              :name="item.icon"
              size="22px"
              :style="{ color: item.to ? 'var(--acc)' : 'var(--text2)' }"
            />
          </div>
          <span class="menu-label-text">{{ item.label }}</span>
          <span v-if="!item.to" class="menu-badge">Soon</span>
        </div>
      </div>
    </div>

    <!-- Actions -->
    <div class="action-section">
      <button class="logout-btn" @click="doLogout">
        <q-icon name="logout" size="16px" />
        Keluar dari akun
      </button>
      <p class="app-version">Lacos Mobile v0.1.0</p>
    </div>

  </q-page>
</template>

<script setup>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from 'src/stores/auth';

const router = useRouter();
const auth   = useAuthStore();

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

const initial = computed(() => {
  const n = auth.nama || auth.email || '?';
  return n.charAt(0).toUpperCase();
});

const roleLabel = computed(() => {
  const map = {
    admin: 'Administrator',
    owner: 'Owner',
    cs:    'Customer Service',
    produksi: 'Produksi',
    design: 'Designer',
    keuangan: 'Keuangan',
  };
  return map[auth.role] || auth.role || 'Staff';
});

const menuItems = [
  { icon: 'shopping_cart',   label: 'Pengadaan',  to: '/pengadaan' },
  { icon: 'people',          label: 'Pelanggan',  to: '/pelanggan' },
  { icon: 'inventory_2',     label: 'Bahan Baku', to: '/bahan-baku' },
  { icon: 'storefront',      label: 'Produk',     to: '/produk' },
  { icon: 'calculate',       label: 'Kalkulator', to: '/kalkulator' },
  { icon: 'settings',        label: 'Settings',   to: '/settings' },
];

async function doLogout() {
  try {
    await fetch(WORKER_URL + '/auth/logout', { method: 'POST', credentials: 'include' });
  } catch { /**/ }
  auth.clear();
  router.replace('/login');
}
</script>

<style lang="scss" scoped>
.lebih-page {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 80px;
}

// Profile
.profile-section {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: calc(var(--safe-top) + 28px) 20px 20px;
  border-bottom: 1px solid var(--border);
}

.avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--acc-dim);
  border: 2px solid var(--acc);
  color: var(--acc);
  font-size: 20px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.profile-name {
  font-size: 16px;
  font-weight: 700;
  color: var(--text);
}

.profile-role {
  font-size: 12px;
  color: var(--text3);
  margin-top: 2px;
}

// Menu
.menu-section {
  padding: 20px 20px 0;
}

.menu-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.6px;
  margin-bottom: 12px;
}

.menu-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.menu-item {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  padding: 16px 8px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  position: relative;
  transition: transform 0.15s, background 0.15s;
  cursor: pointer;
  &:active { transform: scale(0.96); background: var(--card2); }
  &--soon { cursor: default; opacity: 0.65; }
  &--soon:active { transform: none; background: var(--card); }
}

.menu-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--r);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: center;
}

.menu-label-text {
  font-size: 11px;
  color: var(--text2);
  font-weight: 500;
  text-align: center;
}

.menu-badge {
  font-size: 9px;
  color: var(--text3);
  background: var(--surface);
  border-radius: 4px;
  padding: 1px 5px;
}

// Actions
.action-section {
  margin: 28px 20px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.logout-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: transparent;
  border: 1px solid var(--border2);
  border-radius: var(--r);
  color: var(--err);
  font-family: var(--font);
  font-size: 14px;
  font-weight: 600;
  padding: 13px;
  cursor: pointer;
  transition: background 0.15s;
  &:active { background: var(--acc-dim); }
}

.app-version {
  font-size: 11px;
  color: var(--text3);
  margin: 0;
}
</style>
