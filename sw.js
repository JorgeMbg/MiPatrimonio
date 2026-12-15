const CACHE_NAME = 'mipatrimonio-v2-cache-v39';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json?v=39',
  './icono.png?v=39',
  './css/styles.css?v=39',
  './js/boot.js?v=39',
  './js/utils.js?v=39',
  './js/logos.js?v=39',
  './js/storage.js?v=39',
  './js/auth.js?v=39',
  './js/charts.js?v=39',
  './js/app.js?v=39'
];

function isValidResponseType(request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return false;
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  const pathname = new URL(request.url).pathname.toLowerCase();
  if (pathname.endsWith('.js')) return ct.includes('javascript') || ct.includes('ecmascript');
  if (pathname.endsWith('.css')) return ct.includes('text/css');
  if (pathname.endsWith('.json')) return ct.includes('json');
  if (pathname.endsWith('.png')) return ct.includes('image/png');
  return true;
}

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

// Network-first solo para recursos propios (deja logos externos usar caché HTTP nativa)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((response) => {
        if (isValidResponseType(event.request, response)) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(event.request, copy))
              .catch(() => {})
          );
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') return caches.match('./index.html');
          return new Response('', { status: 503, statusText: 'Offline' });
        })
      )
  );
});
