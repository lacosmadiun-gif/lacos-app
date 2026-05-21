import { route } from 'quasar/wrappers';
import { createRouter, createMemoryHistory, createWebHistory, createWebHashHistory } from 'vue-router';
import { useAuthStore } from 'src/stores/auth';
import routes from './routes';

export default route(function (/* { store, ssrContext } */) {
  const createHistory = process.env.SERVER
    ? createMemoryHistory
    : process.env.VUE_ROUTER_MODE === 'history'
      ? createWebHistory
      : createWebHashHistory;

  const router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,
    history: createHistory(process.env.VUE_ROUTER_BASE),
  });

  // Auth guard
  router.beforeEach((to) => {
    if (to.meta.requiresAuth) {
      const auth = useAuthStore();
      if (!auth.isLoggedIn) {
        return { path: '/login' };
      }
    }
    // Redirect logged-in user away from /login
    if (to.path === '/login') {
      const auth = useAuthStore();
      if (auth.isLoggedIn) {
        return { path: '/beranda' };
      }
    }
  });

  return router;
});
