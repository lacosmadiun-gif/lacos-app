<template>
  <div class="login-wrap">
    <div class="login-card">

      <!-- Header -->
      <div class="login-head">
        <div class="login-title">Lacos</div>
        <div class="login-sub">Masuk ke akun Anda</div>
      </div>

      <!-- Form -->
      <form class="login-form" @submit.prevent="doLogin">

        <div class="field-group">
          <label class="field-label">Email</label>
          <input
            v-model="email"
            class="field-inp"
            type="email"
            placeholder="nama@lacos.id"
            autocomplete="username"
            required
            :disabled="loading"
          />
        </div>

        <div class="field-group">
          <label class="field-label">Password</label>
          <input
            v-model="password"
            class="field-inp"
            type="password"
            placeholder="••••••••"
            autocomplete="current-password"
            required
            :disabled="loading"
          />
        </div>

        <p v-if="errorMsg" class="error-msg">{{ errorMsg }}</p>

        <button
          class="login-btn"
          type="submit"
          :disabled="loading"
        >
          <span v-if="!loading">Masuk</span>
          <span v-else class="spinner"></span>
        </button>

      </form>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from 'src/stores/auth';

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

const router   = useRouter();
const auth     = useAuthStore();
const email    = ref('');
const password = ref('');
const loading  = ref(false);
const errorMsg = ref('');

async function doLogin() {
  errorMsg.value = '';
  loading.value  = true;
  try {
    const res = await fetch(WORKER_URL + '/auth/login', {
      method:      'POST',
      credentials: 'include',
      headers:     { 'Content-Type': 'application/json' },
      body:        JSON.stringify({ email: email.value, password: password.value }),
    });
    const data = await res.json();
    if (!res.ok) {
      errorMsg.value = data.error || 'Login gagal';
      return;
    }
    // Fetch /auth/me to get full user object (login response may differ)
    const meRes = await fetch(WORKER_URL + '/auth/me', { credentials: 'include' });
    if (!meRes.ok) {
      errorMsg.value = 'Login berhasil tapi gagal memuat data user';
      return;
    }
    auth.setUser(await meRes.json());
    router.replace('/beranda');
  } catch {
    errorMsg.value = 'Tidak dapat terhubung ke server';
  } finally {
    loading.value = false;
  }
}
</script>

<style lang="scss" scoped>
.login-wrap {
  width: 100%;
  max-width: 380px;
  margin: 0 auto;
}

.login-card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r2);
  padding: 28px 24px;
}

.login-head {
  text-align: center;
  margin-bottom: 28px;
}

.login-title {
  font-size: 26px;
  font-weight: 800;
  color: var(--acc);
  letter-spacing: -0.5px;
}

.login-sub {
  font-size: 13px;
  color: var(--text3);
  margin-top: 4px;
}

.login-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text2);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.field-inp {
  background: var(--surface);
  border: 1px solid var(--border2);
  border-radius: var(--r-sm);
  color: var(--text);
  font-family: var(--font);
  font-size: 14px;
  padding: 10px 12px;
  width: 100%;
  outline: none;
  transition: border-color 0.15s;

  &::placeholder { color: var(--text3); }
  &:focus { border-color: var(--acc); }
  &:disabled { opacity: 0.5; }
}

.error-msg {
  font-size: 12px;
  color: var(--err);
  margin: 0;
  padding: 8px 10px;
  background: var(--acc-dim);
  border-radius: var(--r-sm);
}

.login-btn {
  background: var(--acc);
  color: #fff;
  border: none;
  border-radius: var(--r-sm);
  font-family: var(--font);
  font-size: 14px;
  font-weight: 700;
  padding: 12px;
  cursor: pointer;
  margin-top: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  transition: opacity 0.15s;

  &:disabled { opacity: 0.6; cursor: default; }
  &:active:not(:disabled) { opacity: 0.85; }
}

.spinner {
  width: 18px;
  height: 18px;
  border: 2px solid rgba(255,255,255,0.3);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }
</style>
