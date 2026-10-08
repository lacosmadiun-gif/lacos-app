// Service worker CRM — hanya push notification (tanpa handler fetch / cache),
// pola yang sama dengan frontend/sw.js milik ERP.
self.addEventListener('push', function (event) {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* abaikan payload rusak */ }
  const title = data.title || 'Lacos CRM';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: data.icon || '/pwa-icon.svg',
    badge: data.badge || '/favicon.svg',
    tag: data.tag || 'lacos-crm',
    renotify: true,
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (const client of list) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        client.focus();
        client.postMessage({ type: 'PUSH_CLICK', url: targetUrl });
        return;
      }
    }
    if (clients.openWindow) return clients.openWindow(targetUrl);
  }));
});
