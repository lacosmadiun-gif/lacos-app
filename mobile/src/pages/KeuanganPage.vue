<template>
  <q-page class="keuangan-page">
    <q-pull-to-refresh @refresh="onRefresh" color="red-7">

    <!-- Header -->
    <div class="simple-header">
      <div class="simple-title">Keuangan</div>
      <div class="simple-sub">{{ bulanLabel }}</div>
    </div>

    <!-- Loading -->
    <template v-if="loading">
      <div class="balance-banner" style="margin-top:16px;">
        <div class="sk-line skeleton" style="height:13px; width:60%; margin-bottom:10px;" />
        <div class="sk-line skeleton" style="height:34px; width:75%; margin-bottom:16px;" />
        <div style="display:flex; gap:10px;">
          <div class="sk-line skeleton" style="flex:1; height:40px; border-radius:10px;" />
          <div class="sk-line skeleton" style="flex:1; height:40px; border-radius:10px;" />
        </div>
      </div>
    </template>

    <!-- Balance banner -->
    <div v-else class="balance-banner">
      <div class="balance-label">Total Saldo</div>
      <div class="balance-val">{{ formatRupiah(totalSaldo) }}</div>
      <div class="balance-row">
        <div class="balance-item">
          <q-icon name="trending_up" size="14px" style="color:var(--green);" />
          <div class="balance-item-info">
            <span class="balance-item-label">Pemasukan bulan ini</span>
            <span class="balance-item-val" style="color:var(--green);">{{ formatRupiah(inflowBulan) }}</span>
          </div>
        </div>
        <div class="balance-divider" />
        <div class="balance-item">
          <q-icon name="trending_down" size="14px" style="color:var(--err);" />
          <div class="balance-item-info">
            <span class="balance-item-label">Pengeluaran bulan ini</span>
            <span class="balance-item-val" style="color:var(--err);">{{ formatRupiah(outflowBulan) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Accounts -->
    <div v-if="!loading && accounts.length" class="section-block">
      <div class="section-label">Akun Kas & Bank</div>
      <div
        v-for="acc in accounts"
        :key="acc.id"
        class="account-row"
      >
        <div class="account-icon" :style="{ background: acc.tipe === 'bank' ? 'var(--blue-dim)' : 'var(--green-dim)' }">
          <q-icon
            :name="acc.tipe === 'bank' ? 'account_balance' : 'account_balance_wallet'"
            size="18px"
            :style="{ color: acc.tipe === 'bank' ? 'var(--blue)' : 'var(--green)' }"
          />
        </div>
        <div class="account-info">
          <div class="account-name">{{ acc.nama }}</div>
          <div class="account-type">{{ acc.tipe === 'bank' ? 'Bank' : 'Kas' }}</div>
        </div>
        <div class="account-saldo">{{ formatRupiah(acc.saldo) }}</div>
      </div>
    </div>

    <!-- Recent transactions -->
    <div class="section-block" style="margin-bottom:100px;">
      <div class="section-label">Transaksi Terakhir</div>

      <div v-if="loading" class="list-inner">
        <div v-for="i in 5" :key="i" class="skeleton-card" style="border-radius:0; border:none; border-bottom:1px solid var(--border);">
          <div class="sk-icon skeleton" />
          <div style="flex:1; min-width:0;">
            <div class="sk-line sk-long skeleton" />
            <div class="sk-line sk-tiny skeleton" />
          </div>
          <div style="width:80px; text-align:right;">
            <div class="sk-line skeleton" style="width:100%; height:11px;" />
          </div>
        </div>
      </div>

      <div v-else-if="transactions.length === 0" class="mini-empty">
        <q-icon name="receipt_long" size="28px" style="color:var(--text3); opacity:0.5;" />
        <span>Belum ada transaksi</span>
      </div>

      <div v-else>
        <div
          v-for="tx in transactions"
          :key="tx.id + tx.tipe"
          class="tx-row"
        >
          <div class="tx-icon" :style="{ background: tx.tipe === 'inflow' ? 'var(--green-dim)' : 'var(--acc-dim)' }">
            <q-icon
              :name="tx.tipe === 'inflow' ? 'south_west' : 'north_east'"
              size="16px"
              :style="{ color: tx.tipe === 'inflow' ? 'var(--green)' : 'var(--err)' }"
            />
          </div>
          <div class="tx-body">
            <div class="tx-desc">{{ tx.keterangan || tx.kategori || (tx.tipe === 'inflow' ? 'Pemasukan' : 'Pengeluaran') }}</div>
            <div class="tx-date">{{ formatDate(tx.tanggal) }}</div>
          </div>
          <div
            class="tx-nominal"
            :style="{ color: tx.tipe === 'inflow' ? 'var(--green)' : 'var(--err)' }"
          >
            {{ tx.tipe === 'inflow' ? '+' : '−' }}{{ formatRupiah(tx.nominal) }}
          </div>
        </div>
      </div>
    </div>

    </q-pull-to-refresh>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useApi } from 'src/composables/useApi';
import { formatRupiah } from 'src/composables/useOrderStatus';

const { api } = useApi();

const accounts     = ref([]);
const transactions = ref([]);
const inflowBulan  = ref(0);
const outflowBulan = ref(0);
const loading      = ref(true);

const totalSaldo = computed(() => accounts.value.reduce((s, a) => s + (Number(a.saldo) || 0), 0));

// Bulan ini
const now  = new Date();
const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
const to   = now.toISOString().slice(0, 10);

const bulanLabel = computed(() => now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }));

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

async function load() {
  loading.value = true;
  try {
    const [accs, txs, inflows, outflows] = await Promise.allSettled([
      api('GET', '/finance/accounts'),
      api('GET', '/pembukuan?limit=30'),
      api('GET', `/pembukuan?tipe=inflow&from=${from}&to=${to}&limit=1000`),
      api('GET', `/pembukuan?tipe=outflow&from=${from}&to=${to}&limit=1000`),
    ]);

    accounts.value     = accs.status === 'fulfilled' && Array.isArray(accs.value) ? accs.value : [];
    transactions.value = txs.status  === 'fulfilled' && Array.isArray(txs.value)  ? txs.value  : [];

    inflowBulan.value = inflows.status === 'fulfilled' && Array.isArray(inflows.value)
      ? inflows.value.reduce((s, r) => s + (Number(r.nominal) || 0), 0)
      : 0;
    outflowBulan.value = outflows.status === 'fulfilled' && Array.isArray(outflows.value)
      ? outflows.value.reduce((s, r) => s + (Number(r.nominal) || 0), 0)
      : 0;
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
.keuangan-page {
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


// ── Balance banner ────────────────────────────────────────────────────────────
.balance-banner {
  margin: 16px 16px 0;
  background: var(--card);
  border: 1px solid var(--border2);
  border-radius: var(--r2);
  padding: 20px;
}

.balance-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.balance-val {
  font-size: 30px;
  font-weight: 800;
  color: var(--text);
  letter-spacing: -1px;
  margin: 6px 0 16px;
}

.balance-row {
  display: flex;
  align-items: stretch;
  gap: 0;
}

.balance-item {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
}

.balance-item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.balance-item-label {
  font-size: 10px;
  color: var(--text3);
}

.balance-item-val {
  font-size: 12px;
  font-weight: 700;
}

.balance-divider {
  width: 1px;
  background: var(--border);
  margin: 0 14px;
  align-self: stretch;
}

// ── Section block ─────────────────────────────────────────────────────────────
.section-block {
  margin: 12px 16px 0;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  overflow: hidden;
}

.section-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text3);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--border);
}

// ── Accounts ──────────────────────────────────────────────────────────────────
.account-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}

.account-icon {
  width: 38px;
  height: 38px;
  border-radius: var(--r-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.account-info { flex: 1; min-width: 0; }
.account-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.account-type {
  font-size: 11px;
  color: var(--text3);
  margin-top: 2px;
  text-transform: capitalize;
}

.account-saldo {
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
  flex-shrink: 0;
}

// ── Transactions ──────────────────────────────────────────────────────────────
.tx-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  &:last-child { border-bottom: none; }
}

.tx-icon {
  width: 36px;
  height: 36px;
  border-radius: var(--r-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.tx-body { flex: 1; min-width: 0; }
.tx-desc {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tx-date {
  font-size: 11px;
  color: var(--text3);
  margin-top: 2px;
}

.tx-nominal {
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}

.mini-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  font-size: 12px;
  color: var(--text3);
}
</style>
