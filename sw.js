const CACHE_NAME = 'training-os-v2.1.49';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icon-192.png?v=2',
  './icon-512.png?v=2',
  './js/store.js',
  './js/bodymap.js',
  './js/warmup.js',
  './js/timers.js',
  './js/modals.js',
  './js/workout.js',
  './js/big3.js',
  './js/analytics.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS.map(function (u) {
        return new Request(u, { cache: 'reload' });
      }));
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) { return k !== CACHE_NAME; })
          .map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // API volání (script.google.com apod.) nikdy necachovat v SW
  if (url.origin !== self.location.origin) return;
  // Samotný sw.js nikdy neobsluhovat z cache-first větve
  if (url.pathname.endsWith('/sw.js')) return;

  // Cache-First pro kód (HTML/JS/CSS): bleskový <50ms start i na slabém LTE v posilovně;
  // aktualizace zajištěny zvedáním CACHE_NAME a periodickým reg.update() v index.html
  const isCodeAsset = req.mode === 'navigate' || /\.(html|js|css|json)$/i.test(url.pathname);
  if (isCodeAsset) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        const hasAbort = typeof AbortController === 'function';
        const ctrl = hasAbort ? new AbortController() : null;
        const timer = setTimeout(function () {
          if (ctrl) ctrl.abort();
        }, 4000);

        return fetch(req, ctrl ? { signal: ctrl.signal } : undefined).then(function (res) {
          clearTimeout(timer);
          if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
          if (res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) { return cache.put(req, copy); }).catch(function () {});
          }
          return res;
        }).catch(function () {
          clearTimeout(timer);
          if (req.mode === 'navigate') {
            return caches.match('./index.html').then(function (html) {
              return html || new Response('Offline', { status: 503, statusText: 'Offline' });
            });
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      })
    );
    return;
  }

  // Cache-First pro statické ikony / obrázky
  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) { return cache.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
