          // ══════════════════════════════════════════════════
          // SATU-SATUNYA CONFIG DI FILE INI
          // Tidak ada key Supabase, tidak ada password
          // ══════════════════════════════════════════════════
          const WORKER_URL = ['localhost', '127.0.0.1'].includes(location.hostname)
            ? 'http://localhost:8787'
            : 'https://db-app-worker.lacosmadiun.workers.dev';
          const logUiHardening = (...args) => console.warn('[ui-hardening]', ...args);
          const APP_STATE = window.AppState?.createStore?.({
            ORDERS: [],
            TIMELINE_ORDERS: [],
            _oj: null,
            _ojItems: [],
            _ojPays: [],
            _ordSnapshot: false,
            _ordModalSource: 'penjualan',

          }) || null;
          const setState = (key, value) => {
            if (!APP_STATE) {
              logUiHardening('APP_STATE unavailable, fallback local write for key:', key);
              return value;
            }
            return APP_STATE.set(key, value);
          };
          const getUiModule = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), window);
          const diagWarn = (kind, details) => logUiHardening(kind, details);
          // ══════════════════════════════════════════════════

          // Shell UI module is loaded here to preserve the original global dependency order.
