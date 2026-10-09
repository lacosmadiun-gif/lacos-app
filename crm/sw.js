// Service worker CRM — hanya push notification (tanpa handler fetch / cache),
// pola yang sama dengan frontend/sw.js milik ERP.
const ERP_ORIGIN = 'https://app.lacosindonesia.com';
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
    // Push ERP (app 'erp') jatuh ke langganan CRM kalau user hanya mengaktifkan notifikasi
    // di CRM; URL-nya relatif terhadap ERP, bukan CRM.
    data: { url: new URL(data.url || '/', data.app === 'erp' ? ERP_ORIGIN : self.location.origin).href },
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  if (new URL(targetUrl, self.location.origin).origin !== self.location.origin) {
    if (clients.openWindow) event.waitUntil(clients.openWindow(targetUrl));
    return;
  }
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
