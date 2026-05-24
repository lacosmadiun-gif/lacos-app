import { defineStore } from 'pinia';

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    margin:     20,   // % markup harga beli → harga jual bahan baku
    pembulatan: 1,    // kelipatan pembulatan harga jual
    margin1:    30,   // margin jual produk #1 (terendah)
    margin2:    40,   // margin jual produk #2 (standar)
    margin3:    50,   // margin jual produk #3 (tertinggi, default)
    loaded:     false,
  }),

  getters: {
    // Hitung harga jual dari harga beli, pakai margin + pembulatan
    suggestHJ: (s) => (hargaBeli) => {
      if (!hargaBeli || hargaBeli <= 0) return 0;
      const raw = hargaBeli / (1 - s.margin / 100);
      if (s.pembulatan <= 1) return Math.ceil(raw);
      return Math.ceil(raw / s.pembulatan) * s.pembulatan;
    },

    // Hitung harga jual produk dari HPP dengan margin tertentu
    suggestProdHJ: () => (hpp, marginPct) => {
      if (!hpp || hpp <= 0 || marginPct >= 100) return 0;
      return hpp / (1 - marginPct / 100);
    },
  },

  actions: {
    setFromApi(data) {
      if (!data) return;
      this.margin     = data.margin     ?? 20;
      this.pembulatan = data.pembulatan ?? 1;
      this.margin1    = data.margin1    ?? 30;
      this.margin2    = data.margin2    ?? 40;
      this.margin3    = data.margin3    ?? 50;
      this.loaded     = true;
    },

    async load() {
      if (this.loaded) return;
      try {
        const res = await fetch(WORKER_URL + '/settings', { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json();
        this.setFromApi(data);
      } catch { /**/ }
    },

    async save(patch) {
      Object.assign(this, patch);
      try {
        await fetch(WORKER_URL + '/settings', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            margin:     this.margin,
            pembulatan: this.pembulatan,
            margin1:    this.margin1,
            margin2:    this.margin2,
            margin3:    this.margin3,
          }),
        });
      } catch { /**/ }
    },
  },
});
