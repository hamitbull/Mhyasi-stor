const CACHE_NAME = "mhyasi-store-cache-v1";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

// Install: cache core assets
self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS).catch(err => {
        // ignore individual failures but still finish install
        console.warn("Some assets failed to cache:", err);
      });
    })
  );
  self.skipWaiting();
});

// Activate: cleanup old caches
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(k => (k !== CACHE_NAME) ? caches.delete(k) : Promise.resolve())
    ))
  );
  self.clients.claim();
});

// Fetch: try cache first, then network, fallback to cache
self.addEventListener("fetch", e => {
  const req = e.request;
  // Don't handle non-GET
  if (req.method !== "GET") return;

  e.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(resp => {
        // put a copy in cache for future
        return caches.open(CACHE_NAME).then(cache => {
          // only cache same-origin GET requests
          try {
            if (req.url.startsWith(self.location.origin)) {
              cache.put(req, resp.clone());
            }
          } catch (err) {}
          return resp;
        });
      }).catch(() => {
        // final fallback: return cached root / offline shell
        return caches.match('./') || caches.match('index.html');
      });
    })
  );
});
