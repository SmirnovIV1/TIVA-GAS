const CACHE = 'tiva-sim-v11-startup1';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './assets/icon-192.png', './assets/icon-512.png', './assets/apple-touch-icon.png'];
const scope = self.registration.scope;
const known = new Set(ASSETS.map(path => new URL(path, scope).href));
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(path => new Request(new URL(path, scope), {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => /^tiva-sim-v\d+(?:-startup\d+)?$/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), index = new URL('./index.html', scope).href;
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const isAppPage = e.request.mode === 'navigate' && (url.pathname === new URL(scope).pathname || url.pathname === new URL(index).pathname);
  if (!isAppPage && !known.has(url.href)) return;
  e.respondWith(fetch(e.request).catch(async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(isAppPage ? index : e.request)) || Response.error();
  }));
});
