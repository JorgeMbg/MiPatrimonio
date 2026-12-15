const CACHE_NAME = 'mipatrimonio-v2-cache-v18';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icono.png',
  './css/styles.css?v=18',
  './js/utils.js?v=18',
  './js/logos.js?v=18',
  './js/storage.js?v=18',
  './js/auth.js?v=18',
  './js/charts.js?v=18',
  './js/app.js?v=18'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS_TO_CACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// Network-first sin caché HTTP intermedia (evita retraso de 10 min en GitHub Pages) con respaldo offline
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
  );
});
