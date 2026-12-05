// Service worker : met en cache l'application pour un démarrage rapide.
// Stratégie « réseau d'abord » : toujours la dernière version en ligne, le cache sert de secours.
const CACHE = 'crx-contrats-v1';
const ASSETS = ['./', 'index.html', 'sign.html', 'config.js', 'css/style.css', 'js/admin.js', 'js/sign.js', 'js/store.js',
  'js/contract.js', 'js/render.js', 'js/util.js', 'img/logo.png', 'img/signature.png', 'img/icon-192.png',
  'vendor/pdfmake.min.js', 'vendor/vfs_fonts.js', 'vendor/supabase.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase : jamais en cache
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
