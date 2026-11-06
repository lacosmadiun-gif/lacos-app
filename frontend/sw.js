// Service Worker — Lacos Push Notifications
// Terima push event dan tampilkan notifikasi browser

self.addEventListener('push', function (event) {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* ignore */ }

  const title   = data.title || 'Lacos';
  const options = {
    body:      data.body || '',
    icon:      data.icon || '/pwa-icon.svg',
    badge:     data.badge || '/favicon.svg',
    tag:       data.tag || 'lacos',
    renotify:  true,
    data:      { url: data.url || '/' },
  };

  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    // Tab aplikasi yang sedang terbuka langsung mengambil notifikasi baru, supaya kartu
    // melayang di dekat lonceng muncul sekarang — bukan di polling berikutnya (≤ 60 detik).
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(list => list.forEach(c => c.postMessage({ type: 'PUSH_RECEIVED' })))
      .catch(() => {}),
  ]));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || '/', self.location.origin);
  event.waitUntil((async function () {
    // Push CRM (crm.lacosindonesia.com) juga sampai ke langganan ERP milik user yang sama.
    // Tab ERP tidak tahu cara membukanya — buka CRM langsung.
    if (targetUrl.origin !== self.location.origin) {
      if (clients.openWindow) return clients.openWindow(targetUrl.href);
      return;
    }
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Hanya tab aplikasi (path "/"), bukan design-system.html / trello-archive.html.
    const app = list.find(c => { const u = new URL(c.url); return u.origin === self.location.origin && (u.pathname === '/' || u.pathname === '/index.html'); });
    if (app && 'focus' in app) {
      await app.focus();
      app.postMessage({ type: 'PUSH_CLICK', url: targetUrl.pathname + targetUrl.search });
      return;
    }
    if (clients.openWindow) return clients.openWindow(targetUrl.href);
  })());
});
