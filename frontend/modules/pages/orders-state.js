
          // ── PENJUALAN ──
          let _ordTab = 'aktif', _ordTipe = '', _ordPeriod = 'bulan_ini', _ordQ = '', _ordPage = 1, _ordTotal = 0;
          const ORD_PER_PAGE = 25;
          let _ordRows = [], _ordCounts = {};
          let _ojTimeline = [], _ojAttachments = [], _ojPurchases = [], _ordViewOverride = null;
          let dbF = 'semua',
            txF = 'all',
            dbSrch = '',
            dbSortCol = '',
            dbSortDir = 1;
          let ctxType = '',
            ctxIdx = -1;
          let currentEmail = '';
          let _currentUserId = '';
          let _userRole = 'cs';
          let _userRoleCategory = null;
          let _userNama = '';
          let _userAvatarUrl = null;
          let _userPermissions = [];   // array of permission strings, ['all'] untuk admin
          // Token refresh timer
          let refreshTimer = null;

          // App runtime module is loaded here to preserve the original global dependency order.
