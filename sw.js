const CACHE_NAME = 'mipatrimonio-v2-cache-v45';
const NETWORK_TIMEOUT_MS = 1500;
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json?v=45',
  './icono.png?v=45',
  './css/styles.css?v=45',
  './js/boot.js?v=45',
  './js/utils.js?v=45',
  './js/logos.js?v=45',
  './js/storage.js?v=45',
  './js/auth.js?v=45',
  './js/charts.js?v=45',
  './js/lists.js?v=45',
  './js/comparator.js?v=45',
  './js/item-modal.js?v=45',
  './js/lock-ui.js?v=45',
  './js/demo.js?v=45',
  './js/app.js?v=45'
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

function isVersionedStaticRequest(request, reqUrl) {
  if (request.mode === 'navigate') return false;
  if (!ALLOWED_CACHE_PATHS.has(reqUrl.pathname)) return false;
  return reqUrl.searchParams.has('v');
}

// Cache-First para activos versionados (?v=XX) y Network-First con timeout corto para HTML
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  if (isVersionedStaticRequest(event.request, reqUrl)) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetchWithTimeout(event.request, NETWORK_TIMEOUT_MS).then((response) => {
          if (isValidResponseType(event.request, response)) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME)
                .then((cache) => cache.put(event.request, copy))
                .catch(() => {})
            );
          }
          return response;
        });
      }).catch(() => new Response('', { status: 503, statusText: 'Offline' }))
    );
    return;
  }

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
