// Service Worker with Push Notification and offline app-shell support
// Bump CACHE_NAME whenever you publish a new version of index.html.
const CACHE_NAME = 'airtasks-shell-1.3.1';
const APP_SHELL = [
  './', './index.html', './app.js?v=1.3.1', './tailwind.css?v=1.3.1', './styles.css?v=1.3.1',
  './manifest.json', './icon-192.png?v=2', './icon-512.png?v=2'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Firebase, fonts and CDNs go straight to the network (real-time sync must not be cached)
  if (new URL(req.url).origin !== self.location.origin) return;

  // Network first, so users always get the newest version; cached copy when offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) =>
          cached || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())
        )
      )
  );
});

// Handle incoming Web Push notifications sent from your push server
self.addEventListener('push', (event) => {
  let data = { title: 'AirTasks', body: 'יש לך עדכון חדש בצוות', url: './' };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: './icon-192.png?v=2',
    badge: './icon-192.png?v=2',
    dir: 'rtl',
    lang: 'he',
    vibrate: [200, 100, 200],
    tag: 'airtasks-status',   // a new reminder replaces the old one instead of piling up
    renotify: true,
    data: { url: data.url || './' }
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// Handle notification click (focuses an open app window, or opens one)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  const targetUrl = new URL((event.notification.data && event.notification.data.url) || './', scope).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(scope) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
