const CACHE = 'finance-hub-v6-alencar-icons';
const APP_ROOT = '/FINANCE-HUB/';

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      cache.addAll([
        APP_ROOT,
        APP_ROOT + 'manifest.webmanifest',
        APP_ROOT + 'icon.svg',
        APP_ROOT + 'alencar-favicon.ico',
        APP_ROOT + 'alencar-favicon-32.png',
        APP_ROOT + 'alencar-touch-icon-180.png',
        APP_ROOT + 'alencar-icon-192.png',
        APP_ROOT + 'alencar-icon-512.png',
        APP_ROOT + 'alencar-icon-maskable-512.png',
      ])
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      caches.keys().then(keys =>
        Promise.all(keys.filter(key => key.startsWith('finance-hub-') && key !== CACHE).map(key => caches.delete(key)))
      ),
      self.clients.claim(),
    ])
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(new Request(event.request, { cache: 'no-store' }))
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;

        if (event.request.mode === 'navigate') {
          return caches.match(APP_ROOT);
        }

        return Response.error();
      })
  );
});
