const CACHE_NAME = "maia-nutrition-standalone-v6";
// Only retire names this project used in previous service workers.
const ASSETS = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "tracking.js",
  "manifest.json",
  "data/recipes.json",
  "data/ingredients.json",
  "icons/icon-192.png",
  "icons/icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS.map(asset => new Request(asset, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME && keys.startsWith("maia-nutrition-standalone-"))
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  event.respondWith(
    caches.match(event.request, { cacheName: CACHE_NAME }).then(cached => cached || fetch(event.request))
  );
});
