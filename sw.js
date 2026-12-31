// Cada instalación administra solo los recursos de su propia ruta.
const PREFIX = 'saniturn-shell:' + self.registration.scope + ':';
const CACHE = PREFIX + 'madrid-2027:2.0.0-rc.1';
const FILES = ['./', 'index.html', 'app.js', 'style.css', 'manifest.json', 'icon.png', 'icon-512.png'];
const ASSETS = new Set(FILES.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE)
    .then(cache => cache.addAll([...ASSETS].map(url => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting())
));

self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim())
));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  // Los fragmentos de navegación comparten el mismo recurso HTML.
  const url = new URL(request.url);
  url.hash = '';
  if (!ASSETS.has(url.href)) return;
  event.respondWith(caches.match(url.href, { cacheName: CACHE }).then(hit => hit || fetch(request)));
});
