import { defineStore } from 'pinia';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    userId:      null,
    email:       null,
    role:        null,
    nama:        null,
    permissions: [],
  }),

  getters: {
    isLoggedIn: (s) => !!s.userId,

    // Mirror desktop hasPermission() logic
    hasPermission: (s) => (perm) =>
      s.permissions.includes('all') || s.permissions.includes(perm),

    // Mirror desktop cs_direct logic
    roleKey: (s) => (orderType) =>
      s.role === 'cs' && orderType === 'direct' ? 'cs_direct' : s.role,

    displayName: (s) => s.nama || s.email || 'User',
  },

  actions: {
    setUser(data) {
      this.userId      = data.userId      ?? null;
      this.email       = data.email       ?? null;
      this.role        = data.role        ?? null;
      this.nama        = data.nama        ?? null;
      this.permissions = data.permissions ?? [];
    },
    clear() {
      this.$reset();
    },
  },
});
