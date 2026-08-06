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

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (const client of list) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.focus();
          client.postMessage({ type: 'PUSH_CLICK', url: targetUrl });
          return;
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});
