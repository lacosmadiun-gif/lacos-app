/**
 * useApi — fetch wrapper identik dengan desktop webapp's api()
 * Pakai credentials:'include' agar httpOnly cookie otomatis terkirim.
 * Auto-refresh token satu kali jika dapat 401.
 */

const WORKER_URL = 'https://db-app-worker.lacosmadiun.workers.dev';

export function useApi() {
  async function api(method, path, body = null, _retry = true) {
    const opts = {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : {},
    };
    if (body) opts.body = JSON.stringify(body);

    const res = await fetch(WORKER_URL + path, opts);

    // Auto-refresh on 401 — satu kali
    if (res.status === 401 && _retry) {
      await fetch(WORKER_URL + '/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      return api(method, path, body, false);
    }

    if (!res.ok) {
      let msg = 'Error';
      try { const e = await res.json(); msg = e.error || msg; } catch { /**/ }
      throw new Error(msg);
    }

    // 204 No Content
    if (res.status === 204) return null;
    return res.json();
  }

  return { api, WORKER_URL };
}
