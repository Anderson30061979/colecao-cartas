// Deixa o aplicativo abrir sem internet. Com internet, busca sempre a versão mais nova.
const CACHE = 'app-v11';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'catalog.js', 'value.js', 'ui.js', 'trade.js', 'lists.js', 'stock.js', 'japan30.js', 'friends.js', 'approve.js', 'profile.js', 'cities.js', 'cidades.json', 'photo.js', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return res;
  }).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
