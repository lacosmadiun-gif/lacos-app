(function attachApiCore(globalScope) {
  function createApiClient({ workerUrl, onSaving, onSaved, onError, doRefresh, showLogin }) {
    async function request(method, path, body = null) {
      onSaving?.();
      try {
        const opts = {
          method,
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        };
        if (body) opts.body = JSON.stringify(body);
        const res = await fetch(workerUrl + path, opts);

        if (res.status === 401 && path !== '/auth/login' && path !== '/auth/refresh') {
          const refreshed = await doRefresh();
          if (refreshed) {
            const retry = await fetch(workerUrl + path, opts);
            if (!retry.ok) {
              const d = await retry.json().catch(() => ({}));
              throw new Error(d.error || 'Request gagal');
            }
            const data = await retry.json();
            onSaved?.();
            return data;
          }
          showLogin?.();
          throw new Error('Sesi berakhir, silakan login ulang');
        }

        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || `Error ${res.status}`);
        }

        const data = await res.json();
        onSaved?.();
        return data;
      } catch (e) {
        onError?.(e);
        throw e;
      }
    }

    return { request };
  }

  globalScope.AppCore = {
    ...(globalScope.AppCore || {}),
    createApiClient,
  };
})(window);

