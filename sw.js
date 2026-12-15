const CACHE_NAME = 'mipatrimonio-v2-cache-v40';
const NETWORK_TIMEOUT_MS = 3000;
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json?v=40',
  './icono.png?v=40',
  './css/styles.css?v=40',
  './js/boot.js?v=40',
  './js/utils.js?v=40',
  './js/logos.js?v=40',
  './js/storage.js?v=40',
  './js/auth.js?v=40',
  './js/charts.js?v=40',
  './js/app.js?v=40'
];

const ALLOWED_CACHE_PATHS = new Set(
  ASSETS_TO_CACHE.map((asset) => new URL(asset, self.location.href).pathname)
);

function isValidResponseType(request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic' || response.redirected) {
    return false;
  }
  const reqUrl = new URL(request.url);
  if (!ALLOWED_CACHE_PATHS.has(reqUrl.pathname)) return false;

  const ct = (response.headers.get('content-type') || '').toLowerCase();
  const pathname = reqUrl.pathname.toLowerCase();
  if (pathname.endsWith('.js')) return ct.includes('javascript') || ct.includes('ecmascript');
  if (pathname.endsWith('.css')) return ct.includes('text/css');
  if (pathname.endsWith('.json')) return ct.includes('json');
  if (pathname.endsWith('.png')) return ct.includes('image/png');
  if (request.mode === 'navigate' || pathname.endsWith('.html') || pathname.endsWith('/')) {
    return ct.includes('text/html');
  }
  return false;
}

function fetchWithTimeout(request, timeoutMs) {
  if (typeof AbortController === 'undefined') {
    return fetch(request, { cache: 'no-cache' });
  }
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { cache: 'no-cache', signal: controller.signal })
    .finally(() => clearTimeout(timerId));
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

// Network-first con timeout corto solo para recursos propios (deja logos externos usar caché HTTP nativa)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  event.respondWith(
    fetchWithTimeout(event.request, NETWORK_TIMEOUT_MS)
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
