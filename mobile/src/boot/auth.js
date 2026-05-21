/**
 * Boot: auth check saat app start.
 * Mirror desktop boot sequence: /auth/me → gagal → /auth/refresh → /auth/me lagi.
 * Gagal refresh → redirect ke /login.
 */

import { useAuthStore } from 'src/stores/auth';

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

export default async ({ router }) => {
  const auth = useAuthStore();

  async function tryMe() {
    const res = await fetch(WORKER_URL + '/auth/me', { credentials: 'include' });
    if (!res.ok) return null;
    return res.json();
  }

  async function tryRefresh() {
    const res = await fetch(WORKER_URL + '/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });
    return res.ok;
  }

  try {
    let user = await tryMe();

    if (!user) {
      const refreshed = await tryRefresh();
      if (refreshed) user = await tryMe();
    }

    if (user?.userId) {
      auth.setUser(user);
    } else {
      router.replace('/login');
    }
  } catch {
    router.replace('/login');
  }
};
