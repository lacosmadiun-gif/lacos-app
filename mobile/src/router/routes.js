const routes = [
  // ── Auth layout (unauthenticated) ──────────────────────────────────────
  {
    path: '/login',
    component: () => import('layouts/AuthLayout.vue'),
    children: [
      { path: '', component: () => import('pages/LoginPage.vue') },
    ],
  },

  // ── Main layout (authenticated, bottom nav) ───────────────────────────
  {
    path: '/',
    component: () => import('layouts/MainLayout.vue'),
    meta: { requiresAuth: true },
    children: [
      { path: '',         redirect: '/beranda' },
      { path: 'beranda',  component: () => import('pages/BerandaPage.vue'),  name: 'beranda' },
      { path: 'order',    component: () => import('pages/OrderPage.vue'),    name: 'order' },
      { path: 'order/baru', component: () => import('pages/OrderBaruPage.vue'), name: 'order-baru' },
      { path: 'order/:id', component: () => import('pages/OrderDetailPage.vue'), name: 'order-detail' },
      { path: 'timeline', component: () => import('pages/TimelinePage.vue'), name: 'timeline' },
      { path: 'keuangan', component: () => import('pages/KeuanganPage.vue'), name: 'keuangan' },
      { path: 'lebih',    component: () => import('pages/LebihPage.vue'),    name: 'lebih' },
      // ── Lebih sub-pages ────────────────────────────────────────────────
      { path: 'pelanggan',  component: () => import('pages/PelangganPage.vue'),  name: 'pelanggan' },
      { path: 'bahan-baku', component: () => import('pages/BahanBakuPage.vue'),  name: 'bahan-baku' },
      { path: 'pengadaan',  component: () => import('pages/PengadaanPage.vue'),  name: 'pengadaan' },
      { path: 'produk',     component: () => import('pages/ProdukPage.vue'),     name: 'produk' },
      { path: 'kalkulator', component: () => import('pages/KalkulatorPage.vue'), name: 'kalkulator' },
      { path: 'settings',   component: () => import('pages/SettingsPage.vue'),   name: 'settings' },
    ],
  },

  // ── 404 ───────────────────────────────────────────────────────────────
  {
    path: '/:catchAll(.*)*',
    redirect: '/',
  },
];

export default routes;
