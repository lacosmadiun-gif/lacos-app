
          // State
          let M = [],
            S = [],
            DD_JENIS = [],
            DD_SATUAN = [],
            cfg = { mg: 20, pb: 1, m1: 30, m2: 40, m3: 50 },
            PRODUCTS = [];
          let CUSTOMERS = [],
            ORDERS = APP_STATE?.get('ORDERS', []) || [];
          let _supQ = '',
            _custQ = '';
          let _oj = APP_STATE?.get('_oj', null),
            _ojItems = APP_STATE?.get('_ojItems', []),
            _ojPays = APP_STATE?.get('_ojPays', []),
            _ordSnapshot = APP_STATE?.get('_ordSnapshot', false); // true saat buka dari buku besar (read-only)
          let _ordModalSource = APP_STATE?.get('_ordModalSource', 'penjualan'); // penjualan | timeline | pembukuan
          let _ojDocs = [];
          let _ordAssignUsers = []; // lazy-loaded saat order modal dibuka (untuk dropdown assign)
          let LABELS = [];          // semua label global — lazy-loaded, cached
          let _ojLabels = [];       // labels yang assigned ke order yang sedang dibuka
          let _sphDraftData = null;
          let _spkDraftData = null;
          let _ojTasks = [];
          let _ordOverdueSet = new Set();
          // Finance transactions module is loaded here to preserve the original global dependency order.

          // ACCOUNTS + loadAkun must be eager — referenced by orders-detail-modal, procurement, payables
          // (finance-transactions.js is lazy-loaded, so these cannot live there)
          let ACCOUNTS = [];
          async function loadAkun() {
            try {
              const data = await api('GET', '/finance/accounts');
              ACCOUNTS = Array.isArray(data) ? data : [];
            } catch { ACCOUNTS = []; }
          }
