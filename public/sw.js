// Secret Swap service worker: shows push notifications (sent through Firebase Cloud Messaging)
// and opens the right group when one is tapped. No Firebase SDK is loaded here, which keeps it tiny.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { data: { body: event.data && event.data.text() } };
  }
  // FCM wraps our fields in `data`; fall back to `notification` just in case.
  const d = payload.data || {};
  const n = payload.notification || {};

  event.waitUntil(
    self.registration.showNotification(d.title || n.title || 'Secret Swap', {
      body: d.body || n.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: d.tag || undefined, // same tag replaces an older notification instead of stacking
      renotify: Boolean(d.tag),
      data: { url: d.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;

  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          // navigate() only works on pages this worker controls; otherwise open a fresh window.
          if ('navigate' in w) return w.navigate(url).catch(() => self.clients.openWindow(url));
          return;
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
