// Newest version when online, saved copy when offline. Change CACHE whenever a file changes.
const CACHE = 'eclipse-v10';
const FILES = ['./', 'style.css', 'app.js', 'engine.js', 'plan.js', 'sound.js', 'data/eclipses.js', 'lib/leaflet.js', 'lib/leaflet.css', 'lib/tz.js', 'voice/voice.mp3', 'voice/voice.json', 'fonts/sofia-sans.woff2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('eclipse-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.searchParams.has('clock')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then((r) => { if (r.ok && r.status === 200) cache.put(e.request, r.clone()); return r; });
    if (!saved) return fresh;
    fresh.catch(() => {});
    // Eclipse sites have crowded networks: do not wait more than 1.5 seconds.
    return Promise.race([fresh.then((r) => (r.ok ? r : saved)), new Promise((ok) => setTimeout(() => ok(saved), 1500))]).catch(() => saved);
  })());
});
