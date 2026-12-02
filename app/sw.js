// Prima la rete, poi la copia salvata. Solo i file dell'app e l'elenco stazioni:
// mai risposte di openrouteservice né immagini della mappa.
const CACHE = 'viaggi-elettrici-v1';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/main.js', 'js/ui.js', 'js/map.js', 'js/store.js', 'js/trip.js', 'js/ors.js', 'js/planner.js',
  'js/geo.js', 'js/energy.js', 'js/models.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'data/superchargers.json', 'data/LICENSE.txt',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('viaggi-elettrici-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch (err) {
      const saved = await cache.match(request, { ignoreSearch: true });
      if (saved) return saved;
      throw err;
    }
  })());
});
