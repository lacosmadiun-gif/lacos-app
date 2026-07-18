          // ══════════════════════════════════════════════════
          // SATU-SATUNYA CONFIG DI FILE INI
          // Tidak ada key Supabase, tidak ada password
          // ══════════════════════════════════════════════════
          const WORKER_URL = ['localhost', '127.0.0.1'].includes(location.hostname)
            ? 'http://localhost:8787'
            : 'https://db-app-worker.lacosmadiun.workers.dev';
          const SUPABASE_URL = 'https://bliujbwzqyhiedqmcdnl.supabase.co';
          const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJsaXVqYnd6cXloaWVkcW1jZG5sIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MzA3NjYsImV4cCI6MjA5MzMwNjc2Nn0.SXCph8SLLTxEef_4B42JLaZWGZQP_bPkEJ2AejstoLo';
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
