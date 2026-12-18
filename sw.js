// Bump this version when changing the offline shell.
const cachePrefix = `taiwan-trip:${self.registration.scope}:`;
const cacheName = `${cachePrefix}v2.4-xhs-board-2`;
const shellFiles = [
  'index.html', 'app.js', 'live-data.js', 'transit.js', 'plan-tools.js', 'travel-board.js', 'hero.js', 'diy.js',
  'spots.json', 'board.json', 'transit.json', 'assets/site.css',
  'assets/leaflet/leaflet.css', 'assets/leaflet/leaflet.js', 'assets/leaflet/images/layers.png',
  'assets/leaflet/images/layers-2x.png',
  'assets/hero/credits.json', 'assets/hero/taipei.jpg', 'assets/hero/jiufen.jpg',
  'assets/hero/lake.jpg', 'assets/hero/alishan.jpg',
];
const shellUrls = new Set(shellFiles.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...shellUrls].map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const base = self.registration.scope;
  if (request.method !== 'GET' || !request.url.startsWith(base)) return;
  const relative = request.url.slice(base.length).split('?')[0];
  const path = !relative && request.mode === 'navigate' ? 'index.html' : relative;
  const cacheUrl = new URL(path, base).href;
  const isPhoto = /^assets\/photos\/[\w-]+\.jpg$/.test(path);
  if (!shellUrls.has(cacheUrl) && !isPhoto) return;

  // Reserve offline storage for this site's public files and previously viewed photos.
  // Live APIs, external map tiles and any private local files bypass the worker.
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    let response;
    try {
      response = await fetch(request);
    } catch {
      return await cache.match(cacheUrl) || Response.error();
    }
    if (response.ok && isPhoto) {
      try {
        await cache.put(cacheUrl, response.clone());
      } catch {
        // The original response is usable even when offline storage is full.
      }
    }
    return response;
  })());
});
